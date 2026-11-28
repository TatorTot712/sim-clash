#!/usr/bin/env node
// Machine check of the rivals' spoken lines (public/arcade/rivals/<character>/voice/<line id>.mp3),
// in the spirit of check.mjs: nobody can listen from here, so this measures what can be measured.
//
//   every line of the catalogue (lib/rival-lines.js) has a file, and no file is left over ·
//   it decodes, mono 44.1 kHz at the pack bitrate · it does not clip and peaks near -2 dBFS ·
//   its loudness is at the announcer's level (-15 LUFS) · no long silence at either end ·
//   it starts and ends quiet (no word cut in half) · its spoken length is sane for its words,
//   and close to what the same voice needs for that many syllables (a delivery tag read aloud,
//   or stray speech, shows up here) · no long hole inside it · the words recorded for it
//   (rival-cast.json) are still the words the game shows
//
//   node tools/arcade-voice/check-rivals.mjs                 every character
//   node tools/arcade-voice/check-rivals.mjs --only buzz,mo  some of them
//   node tools/arcade-voice/check-rivals.mjs --all           print every file, not just the outliers
//   node tools/arcade-voice/check-rivals.mjs --json out.json the numbers, for a report
//   --dir <dir>  check a tree other than public/arcade/rivals
//
// Exit code 1 when a file FAILS (missing, undecodable, clipped, silent, wildly long or short,
// cut off, recorded from other words). A WARN is something a human should listen to.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { durationBounds, syllables } from './lines.mjs';
import { decodeMp3, mp3Info, measure, gaps, db } from './dsp.mjs';
import { VOICE_FORMAT } from './generate.mjs';
import { rivalLines, breaksIn } from './import-rivals.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');

const LIMITS = {
  leadMs: 60,       // silence before the voice (about 25 ms of it is the mp3 codec's own delay)
  tailMs: 260,      // silence after it
  endDb: -36,       // the last 10 ms must be this quiet: a clean tail, no cut-off
  startDb: -30,     // and the first 5 ms
  peakFailDb: -0.3, // true clipping guard
  peakWarnDb: -1.5, // the pack is limited to -2 dBFS; a little over is mp3 overshoot
  lufsWarn: 1.5,    // within this of the target
  lufsFail: 4,
  holeMs: 450,
};

const fmt = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : String(n));
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; } };

/** Peak of the first `ms` of a clip, dBFS. */
function headDb(clip, ms) {
  const n = Math.min(clip.ch[0].length, Math.round((clip.sr * ms) / 1000));
  let p = 0;
  for (let i = 0; i < n; i++) p = Math.max(p, Math.abs(clip.ch[0][i]));
  return db(p);
}

/** A line fit of spoken time against syllables for one voice, robust to a few outliers. */
function voiceFit(rows) {
  const pts = rows.filter((r) => Number.isFinite(r.speechS));
  if (pts.length < 8) return null;
  const fit = (set) => {
    const mx = set.reduce((s, r) => s + r.syllables, 0) / set.length;
    const my = set.reduce((s, r) => s + r.speechS, 0) / set.length;
    let sxy = 0; let sxx = 0;
    for (const r of set) { sxy += (r.syllables - mx) * (r.speechS - my); sxx += (r.syllables - mx) ** 2; }
    const b = sxx ? sxy / sxx : 0;
    return { a: my - b * mx, b };
  };
  let f = fit(pts);
  const res = pts.map((r) => Math.abs(r.speechS - (f.a + f.b * r.syllables))).sort((p, q) => p - q);
  const mad = 1.4826 * res[res.length >> 1];
  const inliers = pts.filter((r) => Math.abs(r.speechS - (f.a + f.b * r.syllables)) <= 3 * mad + 0.2);
  if (inliers.length >= 8) f = fit(inliers);
  const res2 = inliers.map((r) => Math.abs(r.speechS - (f.a + f.b * r.syllables))).sort((p, q) => p - q);
  return { ...f, limit: Math.max(0.6, 3.5 * 1.4826 * res2[res2.length >> 1]) };
}

export async function checkRivals({ dir = path.join(REPO, 'public', 'arcade', 'rivals'), only = null, lines = null, cast = path.join(HERE, 'rival-cast.json') } = {}) {
  const catalogue = rivalLines(lines);
  const castDoc = readJson(cast) || { cast: {}, recorded: {} };
  const characters = [...new Set(catalogue.map((l) => l.character))].filter((c) => !only || only.has(c));
  const results = [];
  for (const c of characters) {
    const out = { character: c, voice: castDoc.cast?.[c]?.voice || null, effect: castDoc.cast?.[c]?.effect || null, files: [], fails: [], warns: [], summary: null };
    const vdir = path.join(dir, c, 'voice');
    const onDisk = new Set(fs.existsSync(vdir) ? fs.readdirSync(vdir).filter((f) => f.endsWith('.mp3')) : []);
    const mine = catalogue.filter((l) => l.character === c);
    for (const l of mine) {
      const file = `${l.id}.mp3`;
      const row = { file, id: l.id, text: l.text, fail: [], warn: [] };
      out.files.push(row);
      if (!onDisk.has(file)) { row.fail.push('file is missing'); continue; }
      onDisk.delete(file);
      const rec = castDoc.recorded?.[l.id];
      if (rec == null) row.warn.push('no record of the words it was recorded from (rival-cast.json)');
      else if (rec !== l.text) row.fail.push(`recorded from "${rec}", the game now says "${l.text}"`);
      const bytes = fs.readFileSync(path.join(vdir, file));
      row.bytes = bytes.length;
      const info = mp3Info(bytes);
      let clip;
      try { clip = await decodeMp3(bytes); } catch (err) { row.fail.push(`does not decode (${err.message})`); continue; }
      const m = measure(clip);
      const holes = gaps(clip, { minMs: LIMITS.holeMs });
      const pauses = gaps(clip, { minMs: 200, relDb: -36 }).reduce((s, h) => s + h.lengthS, 0);
      Object.assign(row, {
        durationS: m.durationS, activeS: m.activeS, speechS: Math.max(0.05, m.activeS - pauses), syllables: syllables(l.text),
        lufs: m.lufs, peakDb: m.peakDb, leadMs: m.leadMs, tailMs: m.tailMs, endDb: m.endDb, startDb: headDb(clip, 5),
        channels: info.channels, sampleRate: info.sampleRate, kbps: info.kbps,
      });
      const { minS, maxS } = durationBounds(l);
      if (clip.errors) row.warn.push(`${clip.errors} decoder error(s)`);
      if (info.channels !== 1 || info.sampleRate !== VOICE_FORMAT.sampleRate || info.kbps !== VOICE_FORMAT.kbps) row.fail.push(`format ${info.channels} ch ${info.sampleRate} Hz ${info.kbps} kbit/s, the pack is mono ${VOICE_FORMAT.sampleRate} Hz ${VOICE_FORMAT.kbps} kbit/s`);
      if (m.silent) { row.fail.push('silent'); continue; }
      if (m.clipped || m.peakDb > LIMITS.peakFailDb) row.fail.push(`clips (peak ${fmt(m.peakDb, 1)} dBFS)`);
      else if (m.peakDb > LIMITS.peakWarnDb) row.warn.push(`peak ${fmt(m.peakDb, 1)} dBFS, above the pack's -2`);
      const off = Math.abs(m.lufs - VOICE_FORMAT.lufs);
      if (off > LIMITS.lufsFail) row.fail.push(`loudness ${fmt(m.lufs, 1)} LUFS, target ${VOICE_FORMAT.lufs}`);
      else if (off > LIMITS.lufsWarn) row.warn.push(`loudness ${fmt(m.lufs, 1)} LUFS, target ${VOICE_FORMAT.lufs}`);
      if (m.activeS < minS * 0.8) row.fail.push(`far too short: ${fmt(m.activeS)} s (sane ${fmt(minS)} to ${fmt(maxS)})`);
      else if (m.activeS < minS) row.warn.push(`short: ${fmt(m.activeS)} s (sane from ${fmt(minS)})`);
      if (m.activeS > maxS * 1.5) row.fail.push(`far too long: ${fmt(m.activeS)} s (sane ${fmt(minS)} to ${fmt(maxS)})`);
      else if (m.activeS > maxS) row.warn.push(`long: ${fmt(m.activeS)} s (sane up to ${fmt(maxS)}; ${breaksIn(l.text)} break(s) in its words)`);
      if (m.leadMs > LIMITS.leadMs) row.warn.push(`${fmt(m.leadMs, 0)} ms of silence before the voice`);
      if (m.tailMs > LIMITS.tailMs) row.warn.push(`${fmt(m.tailMs, 0)} ms of silence after it`);
      if (m.endDb > LIMITS.endDb) row.fail.push(`ends loud: last 10 ms at ${fmt(m.endDb, 0)} dBFS (a word cut off?)`);
      if (row.startDb > LIMITS.startDb) row.fail.push(`starts loud: first 5 ms at ${fmt(row.startDb, 0)} dBFS (a word cut in?)`);
      const allowed = breaksIn(l.text);
      if (holes.length > allowed) row.warn.push(`${holes.length} silence(s) of ${LIMITS.holeMs} ms or more inside it, its words explain ${allowed}`);
    }
    for (const f of onDisk) out.fails.push(`${f} is on disk but not in the catalogue`);

    const fit = voiceFit(out.files);
    if (fit) {
      for (const r of out.files) {
        if (!Number.isFinite(r.speechS)) continue;
        r.expectedS = fit.a + fit.b * r.syllables;
        if (Math.abs(r.speechS - r.expectedS) > fit.limit) r.warn.push(`${fmt(r.speechS)} s of speech where this voice needs about ${fmt(r.expectedS)} s for ${r.syllables} syllables`);
      }
    }
    const good = out.files.filter((r) => Number.isFinite(r.lufs));
    const num = (k) => good.map((r) => r[k]);
    out.summary = {
      lines: mine.length, files: good.length, bytes: out.files.reduce((s, r) => s + (r.bytes || 0), 0),
      seconds: good.reduce((s, r) => s + r.durationS, 0),
      activeS: { min: Math.min(...num('activeS')), median: median(num('activeS')), max: Math.max(...num('activeS')) },
      lufs: { min: Math.min(...num('lufs')), median: median(num('lufs')), max: Math.max(...num('lufs')), target: VOICE_FORMAT.lufs },
      peakDb: { max: Math.max(...num('peakDb')) },
      leadMs: { max: Math.max(...num('leadMs')) }, tailMs: { max: Math.max(...num('tailMs')) },
      endDb: { max: Math.max(...num('endDb')) }, startDb: { max: Math.max(...num('startDb')) },
      secondsPerSyllable: fit ? fit.b : null,
    };
    results.push(out);
  }
  return results;
}

function print(r, all) {
  const s = r.summary;
  console.log(`\n== ${r.character} == voice ${r.voice ? `${r.voice.name} (${r.voice.id})` : '?'}${r.effect ? `, ${r.effect}` : ''}: ${s.files} of ${s.lines} lines, ${fmt(s.bytes / 1024, 0)} KB, ${fmt(s.seconds, 1)} s`);
  console.log(`  spoken ${fmt(s.activeS.min)} to ${fmt(s.activeS.max)} s · ${fmt(s.lufs.min, 1)} to ${fmt(s.lufs.max, 1)} LUFS · peak ${fmt(s.peakDb.max, 1)} dBFS · lead up to ${fmt(s.leadMs.max, 0)} ms, tail up to ${fmt(s.tailMs.max, 0)} ms · edges at most ${fmt(s.startDb.max, 0)} / ${fmt(s.endDb.max, 0)} dBFS`);
  for (const f of r.fails) console.log(`  FAIL  ${f}`);
  for (const w of r.warns) console.log(`  WARN  ${w}`);
  for (const f of r.files) {
    if (!all && !f.fail.length && !f.warn.length) continue;
    const nums = Number.isFinite(f.lufs) ? `${fmt(f.activeS)}s ${fmt(f.lufs, 1)}LUFS pk${fmt(f.peakDb, 1)}` : '';
    console.log(`  ${f.fail.length ? 'FAIL' : f.warn.length ? 'WARN' : ' ok '}  ${f.file.padEnd(28)} ${nums}  ${[...f.fail, ...f.warn].join('; ')}`);
  }
  const fails = r.fails.length + r.files.filter((f) => f.fail.length).length;
  const warns = r.warns.length + r.files.filter((f) => !f.fail.length && f.warn.length).length;
  return { fails, warns, clean: r.files.filter((f) => !f.fail.length && !f.warn.length).length };
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = { dir: undefined, only: null, all: false, json: null };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--dir') opt.dir = path.resolve(argv[++i]);
    else if (v === '--only') opt.only = new Set(argv[++i].split(','));
    else if (v === '--all') opt.all = true;
    else if (v === '--json') opt.json = path.resolve(argv[++i]);
    else throw new Error(`unknown option ${v}`);
  }
  const results = await checkRivals(opt);
  const t = { fails: 0, warns: 0, clean: 0, files: 0, bytes: 0, seconds: 0 };
  for (const r of results) {
    const p = print(r, opt.all);
    t.fails += p.fails; t.warns += p.warns; t.clean += p.clean;
    t.files += r.summary.files; t.bytes += r.summary.bytes; t.seconds += r.summary.seconds;
  }
  console.log(`\n${results.length} characters, ${t.files} files, ${fmt(t.bytes / 1048576)} MB, ${fmt(t.seconds / 60, 1)} min of audio: ${t.fails} fail, ${t.warns} warn, ${t.clean} clean`);
  if (opt.json) fs.writeFileSync(opt.json, `${JSON.stringify({ totals: t, results }, null, 1)}\n`);
  console.log(t.fails ? `${t.fails} FAILED` : 'all rival lines pass the machine check');
  process.exitCode = t.fails ? 1 : 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((err) => { console.error(err.message || err); process.exitCode = 1; });
