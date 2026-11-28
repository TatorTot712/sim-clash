'use strict';
// Shrinks a rigged, animated golfer GLB for shipping without touching what the game needs.
//   node tools/arcade-art/golfer-glb.cjs <in.glb> <out.glb> [--size 1024] [--quality 86]
//
// What it changes:
//   - every embedded image (the base-colour texture) is re-encoded as a JPEG no larger than
//     --size px on its longest side (default 1024), quality --quality (default 86);
//   - the TANGENT attribute is dropped from every primitive (the material has no normal map,
//     so nothing reads it);
//   - accessors and bufferViews nothing refers to any more are removed and the remaining
//     indices renumbered;
//   - the binary chunk is rebuilt: each kept bufferView is copied whole, starting on a 4-byte
//     boundary, with byteOffset/byteLength rewritten and the buffer length updated.
// Everything else (nodes, skin, inverse bind matrices, animation samplers and channels,
// materials, samplers, extras) is carried over unchanged apart from the renumbered indices.
const fs = require('fs');
const sharp = require('sharp');

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

function readGlb(buf) {
  if (buf.readUInt32LE(0) !== GLB_MAGIC) throw new Error('not a GLB file');
  if (buf.readUInt32LE(4) !== 2) throw new Error('only glTF 2.0 GLB is supported');
  let off = 12, json = null, bin = null;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === CHUNK_JSON) json = JSON.parse(data.toString('utf8'));
    else if (type === CHUNK_BIN && !bin) bin = data;
    off += 8 + len;
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  if ((json.buffers || []).length > 1) throw new Error('only single-buffer GLBs are supported');
  if (json.buffers && json.buffers[0] && json.buffers[0].uri) throw new Error('buffer 0 must be the GLB binary chunk');
  return { json, bin: bin || Buffer.alloc(0) };
}

function writeGlb(json, bin) {
  let jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  const binPad = (4 - (bin.length % 4)) % 4;
  const binBuf = Buffer.concat([bin, Buffer.alloc(binPad, 0)]);
  const total = 12 + 8 + jsonBuf.length + (binBuf.length ? 8 + binBuf.length : 0);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(GLB_MAGIC, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(jsonBuf.length, 0); jh.writeUInt32LE(CHUNK_JSON, 4);
  const parts = [head, jh, jsonBuf];
  if (binBuf.length) {
    const bh = Buffer.alloc(8); bh.writeUInt32LE(binBuf.length, 0); bh.writeUInt32LE(CHUNK_BIN, 4);
    parts.push(bh, binBuf);
  }
  return Buffer.concat(parts);
}

// Calls fn(holder, key) for every place in the document that names an accessor.
function forEachAccessorRef(json, fn) {
  for (const m of json.meshes || []) {
    for (const p of m.primitives || []) {
      for (const k of Object.keys(p.attributes || {})) fn(p.attributes, k);
      if (p.indices != null) fn(p, 'indices');
      for (const t of p.targets || []) for (const k of Object.keys(t)) fn(t, k);
    }
  }
  for (const s of json.skins || []) if (s.inverseBindMatrices != null) fn(s, 'inverseBindMatrices');
  for (const a of json.animations || []) for (const s of a.samplers || []) { fn(s, 'input'); fn(s, 'output'); }
}

function forEachBufferViewRef(json, fn) {
  for (const a of json.accessors || []) {
    if (a.bufferView != null) fn(a, 'bufferView');
    if (a.sparse) { fn(a.sparse.indices, 'bufferView'); fn(a.sparse.values, 'bufferView'); }
  }
  for (const im of json.images || []) if (im.bufferView != null) fn(im, 'bufferView');
}

async function shrink(inBuf, opts = {}) {
  const size = opts.size || 1024;
  const quality = opts.quality || 86;
  const { json, bin } = readGlb(inBuf);
  const views = json.bufferViews || [];
  // Bytes of each bufferView, possibly replaced below.
  const viewBytes = views.map((v) => bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength));

  // 1. Textures: re-encode each embedded image as a small JPEG.
  for (const im of json.images || []) {
    if (im.bufferView == null) continue;
    const src = viewBytes[im.bufferView];
    const jpeg = await sharp(src)
      .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    // Give the image its own view so a view shared with anything else is left intact.
    views.push({ buffer: 0, byteLength: jpeg.length });
    viewBytes.push(jpeg);
    im.bufferView = views.length - 1;
    im.mimeType = 'image/jpeg';
  }

  // 2. Drop TANGENT (no normal map reads it).
  for (const m of json.meshes || []) for (const p of m.primitives || []) delete p.attributes.TANGENT;

  // 3. Keep only referenced accessors, renumbered.
  const accessors = json.accessors || [];
  const accUsed = new Set();
  forEachAccessorRef(json, (h, k) => accUsed.add(h[k]));
  const accMap = new Map();
  const newAccessors = [];
  accessors.forEach((a, i) => { if (accUsed.has(i)) { accMap.set(i, newAccessors.length); newAccessors.push(a); } });
  forEachAccessorRef(json, (h, k) => { h[k] = accMap.get(h[k]); });
  json.accessors = newAccessors;

  // 4. Keep only referenced bufferViews, renumbered, and rebuild the binary chunk.
  const viewUsed = new Set();
  forEachBufferViewRef(json, (h, k) => viewUsed.add(h[k]));
  const viewMap = new Map();
  const newViews = [];
  const chunks = [];
  let offset = 0;
  views.forEach((v, i) => {
    if (!viewUsed.has(i)) return;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
    const bytes = viewBytes[i];
    const nv = { ...v, buffer: 0, byteOffset: offset, byteLength: bytes.length };
    viewMap.set(i, newViews.length);
    newViews.push(nv);
    chunks.push(bytes);
    offset += bytes.length;
  });
  forEachBufferViewRef(json, (h, k) => { h[k] = viewMap.get(h[k]); });
  json.bufferViews = newViews;
  const newBin = Buffer.concat(chunks);
  json.buffers = [{ ...(json.buffers && json.buffers[0]), byteLength: newBin.length }];
  return writeGlb(json, newBin);
}

module.exports = { shrink, readGlb };

if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = Number(args[i + 1]); args.splice(i, 2); return v; };
  const size = opt('--size', 1024);
  const quality = opt('--quality', 86);
  const [src, out] = args;
  if (!src || !out) { console.error('usage: node tools/arcade-art/golfer-glb.cjs <in.glb> <out.glb> [--size 1024] [--quality 86]'); process.exit(2); }
  const inBuf = fs.readFileSync(src);
  shrink(inBuf, { size, quality }).then((outBuf) => {
    fs.writeFileSync(out, outBuf);
    const mb = (n) => (n / 1048576).toFixed(2) + ' MB';
    console.log(`${src}: ${mb(inBuf.length)} -> ${out}: ${mb(outBuf.length)}`);
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
