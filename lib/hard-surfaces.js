'use strict';
// Hard surfaces: rock, stone, cart path, wood and metal, and the set pieces made of them.
//
// What it is for: a ball that lands on or flies into a hard thing behaves like it hit a hard
// thing (lib/physics.js simulateShot, both ground models): a high, lively bounce and a long
// run off the top of it, a real rebound off its face. Before this the simulation knew turf,
// sand and water only, so a ball that hit Skull Rock, a canyon wall or a harbour hut either
// checked up on "rough" or flew straight through a picture.
//
// Where the hard ground comes from (lib/course.js makeSurfaceLookup asks here):
//   - cliffs: on an arcade stage, unmown ground steeper than the arcade look draws as rock
//     (public/render/arcade-look.js turf.cliff: rock takes over between the cosines `to` 0.8
//     and `from` 0.6 of the slope; past half way, cosine ROCK_NZ, the sim calls it 'rock');
//   - sea rock: the cliff faces and rocks the sea's penalty area takes in (public/render/
//     sea.js shoreGround, its rock channel), where neither its sand nor its wet ground is;
//   - set pieces: course.props of a hard kind (PROP_SOLIDS below) become solids, their
//     footprint and height taken from the same numbers the page draws them with: the GLB
//     manifest (public/arcade/props/manifest.json widthM, depthM, heightM, the variant a prop
//     gets) scaled to the prop's heightM, turned by its rotDeg; a bridge from its procedural
//     deck (public/render/prop-models.js bridge, test/hard-surfaces.test.js holds the numbers).
//
// How a solid meets the ball: it is part of the ground the physics samples. solidTerrain()
// wraps the course terrain so that h(x, y) is the top of whatever stands there, its walls a
// steep ramp WALL_RAMP_M wide (so the ground's gradient there is a wall's normal) and its top
// a low roof (ROOF_SLOPE: nothing comes to rest up there, it rolls off). The game, the lineup,
// the rescue drop and the rivals all play the game's own terrain and surface lookup, so they
// all meet the same solids.
//
// Nothing here runs on a real course (no course.arcade): its ground is as it was.

const fs = require('node:fs');
const path = require('node:path');

// The hard kinds a surface lookup may answer, and what each is.
const HARD_KINDS = Object.freeze(['rock', 'stone', 'path', 'wood', 'metal']);
const HARD = new Set(HARD_KINDS);
const isHard = (kind) => HARD.has(kind);

// Rock where the ground's normal has an up component at or under this: half way between
// the arcade look's cliff `from` (0.6) and `to` (0.8), the slope the page paints as rock.
const ROCK_NZ = 0.7;

// A solid's wall: its height rises from the ground to its rim over this much (m).
const WALL_RAMP_M = 0.25;
// Its top falls from the middle to the rim at this slope: steeper than any hard surface's
// rolling resistance holds a ball on (lib/physics.js: 5/7 g * slope > roll).
const ROOF_SLOPE = 0.3;
// A cone (a spire) ends in a top this share of its base radius.
const CONE_TOP = 0.15;

// The prop kinds that are solid, what they are made of and the shape that stands for them.
//   box      the footprint box, walls straight up, a low roof
//   cyl      the circle inside the footprint, walls straight up, a low roof
//   cone     a spire, tapering from the circle inside the footprint to CONE_TOP of it
//   pyramid  the footprint box rising to a point
//   deck     a bridge: its procedural deck (an arch along its span)
// Every other kind is left a picture: living things (palms, pines, cacti, sakura, the giant
// tree, the dragon, the crowd), soft or loose things (snowmen, banners, torches), water and
// lava falls, what floats, and what a box would wrongly close: open frames (torii, gate,
// rock arch, tunnel), the launch ramp (a slope, not a block), the stadium bowl's bent wedges
// (stand-section, stand-corner), the floodlights' poles, and the horizon's backdrops (volcano,
// mesa: beyond the out-of-bounds line).
const PROP_SOLIDS = Object.freeze({
  'rock-spire': { material: 'rock', shape: 'cone' },
  'ice-spire': { material: 'rock', shape: 'cone' },
  crystal: { material: 'rock', shape: 'cone' },
  'lava-rock': { material: 'rock', shape: 'cone' },
  statue: { material: 'stone', shape: 'cyl' },
  idol: { material: 'stone', shape: 'box' },
  obelisk: { material: 'stone', shape: 'box' },
  ruins: { material: 'stone', shape: 'box' },
  temple: { material: 'stone', shape: 'box' },
  castle: { material: 'stone', shape: 'box' },
  sphinx: { material: 'stone', shape: 'box' },
  pyramid: { material: 'stone', shape: 'pyramid' },
  tower: { material: 'stone', shape: 'cyl' },
  lighthouse: { material: 'stone', shape: 'cyl' },
  fountain: { material: 'stone', shape: 'cyl' },
  'stone-lantern': { material: 'stone', shape: 'box' },
  podium: { material: 'stone', shape: 'box' },
  hut: { material: 'wood', shape: 'cyl' },
  cabin: { material: 'wood', shape: 'box' },
  tiki: { material: 'wood', shape: 'box' },
  pagoda: { material: 'wood', shape: 'box' },
  boat: { material: 'wood', shape: 'box' },
  shipwreck: { material: 'wood', shape: 'box' },
  bridge: { material: 'wood', shape: 'deck' },
  grandstand: { material: 'metal', shape: 'box' },
  // a screen up on two legs (public/render/prop-models.js jumbotron: the screen from 8 of its
  // 18 m up): open air under it, a ball flies or rolls under the screen (the legs are poles)
  jumbotron: { material: 'metal', shape: 'box', raised: 8 / 18 },
  billboard: { material: 'metal', shape: 'box' },
  'neon-sign': { material: 'metal', shape: 'box' },
  'camera-tower': { material: 'metal', shape: 'box' },
  'led-board': { material: 'metal', shape: 'box' },
  'ad-board': { material: 'metal', shape: 'box' },
  barrier: { material: 'metal', shape: 'box' },
  skyscraper: { material: 'metal', shape: 'box' },
});

// public/render/props.js: a prop is sunk this far into the ground unless it gives a z.
const PROP_SINK_M = 0.3;
// public/render/prop-models.js bridge (built 20 m long, spanning its model z): its deck is
// W wide and stands LIFT + RISE (1 - (z / (L/2))^2) above its feet, THICK thick; props.js
// stretches it to its length with bridgeScale and stands it on the higher bank, sunk 0.1 m.
// Under the deck is open air (a ball passes under it where the picture shows a gap), but for
// what holds it up: two piers PIER_W wide (across) and PIER_D deep (along the span) at
// +-PIER_Z, and the stone abutments in the banks from ABUT_Z out to its ends.
const BRIDGE = Object.freeze({ L: 20, RISE: 1.9, W: 3.2, LIFT: 0.35, THICK: 0.24, SINK: 0.1, PIER_Z: 4.2, PIER_W: 2.8, PIER_D: 0.7, ABUT_Z: 9.0 });
const bridgeScale = (lengthM) => { const k = lengthM / BRIDGE.L, w = Math.min(1.5, Math.max(0.8, Math.sqrt(k))); return [w, w, k]; };

// The GLB manifest the page draws the props from (null when it cannot be read: no solids).
let manifestCache;
function propManifest() {
  if (manifestCache !== undefined) return manifestCache;
  try {
    manifestCache = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'arcade', 'props', 'manifest.json'), 'utf8')).kinds || null;
  } catch (e) {
    console.warn(`[hard-surfaces] the props stay pictures: ${e && e.message}`);
    manifestCache = null;
  }
  return manifestCache;
}

// public/render/props.js propVariantIndex: which of a kind's GLB variants a prop is drawn with.
function variantIndex(prop, n) {
  if (!(n > 1)) return 0;
  const key = prop && prop.id != null ? String(prop.id) : `${prop ? prop.x : 0},${prop ? prop.y : 0}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) % n;
}

const fin = Number.isFinite;

/**
 * The solids standing on a course: one per prop of a hard kind (PROP_SOLIDS) with a model
 * to measure.
 * @param {object} course
 * @param {object} o { groundAt(x, y): the ground the page stands a prop on (the course's
 *   elevation), waterAt(x, y): the water's surface there or null }
 * @returns {Array<{ id, kind, material, shape, x, y, ca, sa, hu, hw, r, base, top }>}
 *   ca, sa: cos and sin of rotDeg; hu, hw: half the footprint along the model's x (across)
 *   and z (front to back); r: the radius of a round one; base, top: course z of its feet
 *   (as drawn, sunk) and of its top
 */
function buildPropSolids(course, { groundAt, waterAt = () => null } = {}) {
  const props = course && Array.isArray(course.props) ? course.props : [];
  if (!props.length || typeof groundAt !== 'function') return [];
  const kinds = propManifest();
  const out = [];
  const stand = (x, y) => { const h = groundAt(x, y), w = waterAt(x, y); return w != null && w > h ? w : h; };
  for (const p of props) {
    const def = p && PROP_SOLIDS[p.kind];
    if (!def || !fin(p.x) || !fin(p.y)) continue;
    const a = (fin(p.rotDeg) ? p.rotDeg : 0) * Math.PI / 180;
    const ca = Math.cos(a), sa = Math.sin(a);
    const sc = Array.isArray(p.scale) && p.scale.length === 3 ? p.scale : [fin(p.scale) && p.scale > 0 ? p.scale : 1, fin(p.scale) && p.scale > 0 ? p.scale : 1, fin(p.scale) && p.scale > 0 ? p.scale : 1];
    const id = p.id != null ? String(p.id) : `${p.kind}@${p.x},${p.y}`;
    if (def.shape === 'deck') {
      const lengthM = p.heightM > 0 ? p.heightM : BRIDGE.L;
      const s = bridgeScale(lengthM).map((v, i) => v * sc[i]);
      const half = (BRIDGE.L * s[2]) / 2, dx = sa * half, dy = ca * half;
      const ground = fin(p.z) ? p.z : Math.max(stand(p.x + dx, p.y + dy), stand(p.x - dx, p.y - dy));
      out.push({
        id, kind: p.kind, material: def.material, shape: 'deck', x: p.x, y: p.y, ca, sa,
        hu: (BRIDGE.W * s[0]) / 2, hw: half, r: 0, base: ground - BRIDGE.SINK, top: ground - BRIDGE.SINK + (BRIDGE.LIFT + BRIDGE.RISE + BRIDGE.THICK / 2) * s[1],
        sx: s[0], sy: s[1], sz: s[2],
      });
      continue;
    }
    if (!kinds) continue;
    const m = kinds[p.kind];
    if (!m) continue;
    const variants = Array.isArray(m.variants) && m.variants.length ? m.variants : null;
    let dims = m;
    if (variants) {
      const file = variants[variantIndex(p, variants.length)];
      dims = Object.values(kinds).find((k) => k && k.file === file) || m;
    }
    if (!(dims.heightM > 0 && dims.widthM > 0 && dims.depthM > 0)) continue;
    const heightM = p.heightM > 0 ? p.heightM : m.heightM;
    const k = heightM / dims.heightM;
    const hu = 0.5 * dims.widthM * k * sc[0], hw = 0.5 * dims.depthM * k * sc[2];
    const sink = fin(p.sinkM) ? p.sinkM : (fin(p.z) ? 0 : PROP_SINK_M);
    const base = (fin(p.z) ? p.z : stand(p.x, p.y)) - sink;
    const top = base + dims.heightM * k * sc[1];
    out.push({
      id, kind: p.kind, material: def.material, shape: def.shape, x: p.x, y: p.y, ca, sa,
      hu, hw, r: Math.min(hu, hw), base, top,
      // raised: the underside of what stands up on legs (a ball under it is in the open air)
      ...(def.raised > 0 ? { under: base + (top - base) * def.raised } : {}),
    });
  }
  return out;
}

// (x, y) in a solid's own frame: u along the model's x (east at rotDeg 0, turned clockwise),
// w along its z (south at rotDeg 0)
function local(s, x, y) {
  const dx = x - s.x, dy = y - s.y;
  return { u: dx * s.ca - dy * s.sa, w: -dx * s.sa - dy * s.ca };
}

// A bridge's deck at model metres zm along its span: its top and its underside (course z).
function deckAt(s, zm) {
  const y = BRIDGE.LIFT + BRIDGE.RISE * Math.max(0, 1 - (zm / (BRIDGE.L / 2)) ** 2);
  return { top: s.base + (y + BRIDGE.THICK / 2) * s.sy, under: s.base + (y - BRIDGE.THICK / 2) * s.sy };
}
// What holds a bridge's deck up at model point (um across, zm along), or null (the open
// deck): a pier (down to PIER_DROP below the deck) or an abutment (down to ABUT_FOOT below
// its feet), each as drawn; into: how far inside it the point is (m), bottom: its foot (course z).
const PIER_DROP = 5.5, ABUT_FOOT = 2.0;   // prop-models.js: box(W - 0.4, 5.4, 0.7, 0, yAt(z) - 5.5, z), box(W + 0.7, 2.4, 1.6, 0, -2.0, ...)
function deckColumn(s, um, zm) {
  const a = Math.abs(zm), sx = s.sx || 1;
  if (a >= BRIDGE.ABUT_Z) return { into: (a - BRIDGE.ABUT_Z) * s.sz, bottom: s.base - ABUT_FOOT * s.sy };
  const across = BRIDGE.PIER_W / 2 - Math.abs(um), along = BRIDGE.PIER_D / 2 - Math.abs(a - BRIDGE.PIER_Z);
  if (across < 0 || along < 0) return null;
  const y = BRIDGE.LIFT + BRIDGE.RISE * Math.max(0, 1 - (BRIDGE.PIER_Z / (BRIDGE.L / 2)) ** 2);
  return { into: Math.min(across * sx, along * s.sz), bottom: s.base + (y - PIER_DROP) * s.sy };
}

/**
 * The height of a solid's surface at (x, y), or -Infinity outside its footprint.
 * @param {number} g the ground at (x, y) (default: the solid's feet): a wall rises from the
 *   ground at its foot over WALL_RAMP_M, so a solid stood on a slope has no seam in the air
 *   where its feet are above the ground beside it
 * @param {number} z the height of a ball there (default Infinity: the solid as a whole): a
 *   ball under a bridge's deck (lower than its underside, away from its piers and abutments)
 *   is in the open air under it, and the deck is not its ground
 */
function solidHeight(s, x, y, g = s.base, z = Infinity) {
  const { u, w } = local(s, x, y);
  let e, emax;   // how far inside the footprint (m), and the most it can be
  if (s.shape === 'cyl' || s.shape === 'cone') {
    e = s.r - Math.hypot(u, w); emax = s.r;
  } else {
    e = Math.min(s.hu - Math.abs(u), s.hw - Math.abs(w)); emax = Math.min(s.hu, s.hw);
  }
  if (!(e >= 0)) return -Infinity;
  if (s.under != null && z < s.under) return -Infinity;   // under a raised one (a screen on its legs): open air
  const foot = Number.isFinite(g) ? g : s.base;
  // the wall: from the ground at its foot to `rim` at the end of the ramp
  const wall = (rim, into) => (rim > foot ? foot + (rim - foot) * (into / WALL_RAMP_M) : -Infinity);
  let surf;
  if (s.shape === 'cone') {
    const k = Math.min(1, e / (emax * (1 - CONE_TOP)));
    surf = s.base + (s.top - s.base) * k;
  } else if (s.shape === 'pyramid') {
    surf = s.base + (s.top - s.base) * (e / emax);
  } else if (s.shape === 'deck') {
    const zm = w / s.sz;                            // model metres along the span
    const d = deckAt(s, zm);
    if (z < d.under) {
      // under the deck: open air, but for a pier or an abutment it is beside (a wall from
      // the ground up), unless the ball is under that too
      const col = deckColumn(s, u / (s.sx || 1), zm);
      if (!col || z < col.bottom) return -Infinity;
      return col.into < WALL_RAMP_M ? wall(d.top, col.into) : d.top;
    }
    // the deck: its sides and its ends rise from the ground beside them
    const edge = Math.min(s.hu - Math.abs(u), s.hw - Math.abs(w));
    return edge < WALL_RAMP_M ? wall(d.top, edge) : d.top;
  } else {
    surf = s.top - ROOF_SLOPE * (emax - e);         // a low roof, highest in the middle
  }
  if (e < WALL_RAMP_M) {
    const rim = s.shape === 'cone' || s.shape === 'pyramid' ? surf : s.top - ROOF_SLOPE * (emax - WALL_RAMP_M);
    return wall(Math.max(rim, s.base), e);
  }
  return surf;
}

// The underside of a bridge's deck over a ball at (x, y, z) under it, or Infinity (not a
// deck, not over it there, or the ball is not under it).
function solidCeiling(s, x, y, z) {
  if (s.under != null) {   // a raised one: its underside, over a ball under its footprint
    if (!(z < s.under)) return Infinity;
    return solidHeight(s, x, y, -Infinity, Infinity) > -Infinity ? s.under : Infinity;
  }
  if (s.shape !== 'deck') return Infinity;
  const { u, w } = local(s, x, y);
  if (Math.abs(u) > s.hu || Math.abs(w) > s.hw) return Infinity;
  const zm = w / s.sz;
  const d = deckAt(s, zm);
  if (!(z < d.under)) return Infinity;
  const col = deckColumn(s, u / (s.sx || 1), zm);
  if (!col) return d.under;
  return z < col.bottom ? col.bottom : Infinity;
}

const BUCKET_M = 8;

// A spatial index of solids: the ones whose footprint can reach a point.
function indexSolids(solids) {
  const buckets = new Map();
  for (const s of solids) {
    const reach = (s.shape === 'cyl' || s.shape === 'cone' ? s.r : Math.hypot(s.hu, s.hw)) + 0.01;
    for (let i = Math.floor((s.x - reach) / BUCKET_M); i <= Math.floor((s.x + reach) / BUCKET_M); i++) {
      for (let j = Math.floor((s.y - reach) / BUCKET_M); j <= Math.floor((s.y + reach) / BUCKET_M); j++) {
        const key = i * 100003 + j;
        let b = buckets.get(key);
        if (!b) buckets.set(key, (b = []));
        b.push(s);
      }
    }
  }
  return (x, y) => buckets.get(Math.floor(x / BUCKET_M) * 100003 + Math.floor(y / BUCKET_M)) || null;
}

/**
 * The solid whose top is the ground at (x, y), or null.
 * @param {object} field solidField(...)
 */
function solidAt(field, x, y, groundZ = -Infinity, z = Infinity) {
  if (!field) return null;
  const near = field.near(x, y);
  if (!near) return null;
  let best = null, bestH = groundZ;
  for (const s of near) {
    const h = solidHeight(s, x, y, groundZ, z);
    if (h > bestH) { bestH = h; best = s; }
  }
  return best;
}

// The solids with their index (null when there are none).
function solidField(solids) {
  if (!Array.isArray(solids) || !solids.length) return null;
  return Object.freeze({ solids, near: indexSolids(solids) });
}

const GRAD_EPS = 0.03;

/**
 * The course terrain with its solids standing on it: h(x, y) is the top of whatever stands
 * there, grad(x, y) its slope (a wall's is steep: its normal is the wall's). Other methods
 * of the terrain are passed through. Without solids: the terrain itself.
 */
function solidTerrain(terrain, field) {
  if (!field || !terrain || typeof terrain.h !== 'function') return terrain;
  const base = terrain;
  // the ground a ball at height z meets at (x, y) (z Infinity: whatever stands there)
  const top = (x, y, z = Infinity) => {
    const g = base.h(x, y);
    const near = field.near(x, y);
    if (!near) return g;
    let h = g;
    for (const s of near) { const v = solidHeight(s, x, y, g, z); if (v > h) h = v; }
    return h;
  };
  const slope = (x, y, z = Infinity) => {
    const near = field.near(x, y);
    if (!near) return base.grad(x, y);
    let on = false;
    for (const s of near) {
      // within reach of a solid's footprint (a wall's ramp included): the slope of the whole
      for (const [qx, qy] of [[x, y], [x + GRAD_EPS, y], [x - GRAD_EPS, y], [x, y + GRAD_EPS], [x, y - GRAD_EPS]]) {
        if (solidHeight(s, qx, qy, base.h(qx, qy), z) > base.h(qx, qy)) { on = true; break; }
      }
      if (on) break;
    }
    if (!on) return base.grad(x, y);
    return { dx: (top(x + GRAD_EPS, y, z) - top(x - GRAD_EPS, y, z)) / (2 * GRAD_EPS), dy: (top(x, y + GRAD_EPS, z) - top(x, y - GRAD_EPS, z)) / (2 * GRAD_EPS) };
  };
  const wrapped = Object.create(base);
  wrapped.h = (x, y) => top(x, y);
  wrapped.grad = (x, y) => slope(x, y);
  // lib/physics.js: the ground and its slope for a ball at height z (under a bridge's deck it
  // is the ground below), and the underside of a deck over it (Infinity: open sky)
  wrapped.hz = top;
  wrapped.gradz = slope;
  wrapped.ceil = (x, y, z) => {
    const near = field.near(x, y);
    if (!near) return Infinity;
    let c = Infinity;
    for (const s of near) { const v = solidCeiling(s, x, y, z); if (v < c) c = v; }
    return c;
  };
  wrapped.solids = field;
  // the set piece whose surface the ground is at (x, y) (for a ball at height z), or null
  // (lib/physics.js names it in a hard event)
  wrapped.solidAt = (x, y, z = Infinity) => solidAt(field, x, y, base.h(x, y), z);
  return wrapped;
}

// A waterfall prop's falling water (public/render/prop-models.js waterfall: a sheet
// CURTAIN.W wide in a model CURTAIN.H tall, in front of its rock columns): the face behind the
// sheet is under falling water, not bare rock, and a ball goes into the curtain and drops out
// of it as it did before rock was hard. Across the sheet's width only; the rock beside it is rock.
const CURTAIN = Object.freeze({ W: 6.4, H: 30, BACK_M: 14, FRONT_M: 2 });
/**
 * The water curtains of a course's waterfalls: (x, y) -> true behind a fall's sheet (within
 * its width, from FRONT_M in front of the prop to BACK_M behind it), or null when there are none.
 * Each is also listed (.boxes: { x, y, ca, sa, hu, front, back }) for a quick overlap test.
 */
function waterCurtains(course) {
  const props = course && Array.isArray(course.props) ? course.props.filter((p) => p && p.kind === 'waterfall' && fin(p.x) && fin(p.y) && p.heightM > 0) : [];
  if (!props.length) return null;
  const boxes = props.map((p) => {
    const a = (fin(p.rotDeg) ? p.rotDeg : 0) * Math.PI / 180;
    return { x: p.x, y: p.y, ca: Math.cos(a), sa: Math.sin(a), hu: (CURTAIN.W / CURTAIN.H) * p.heightM / 2, front: CURTAIN.FRONT_M, back: CURTAIN.BACK_M };
  });
  // a model faces its +z, south at rotDeg 0 (tools/arcade-holes/lib.js facing: rotDeg is the
  // heading it looks along less 180), so ahead of it is -(sin, cos) and behind it the cliff
  const inside = (x, y) => boxes.some((b) => {
    const dx = x - b.x, dy = y - b.y;
    const u = dx * b.ca - dy * b.sa;                 // across its face
    const ahead = -(dx * b.sa + dy * b.ca);          // toward what it faces
    return Math.abs(u) <= b.hu && ahead <= b.front && ahead >= -b.back;
  });
  inside.boxes = boxes;
  return inside;
}

/**
 * Rock by steepness: a mask over the course's elevation grid of unmown ground the page paints
 * as rock (cosine of the slope at or under ROCK_NZ), from the grid's own heights.
 * -> (x, y) -> true where it is rock, or null when the course has no grid.
 */
function steepRock(elevation, nzMax = ROCK_NZ) {
  if (!elevation || !Array.isArray(elevation.heights) && !(elevation.heights && elevation.heights.length)) return null;
  const { nx, ny, cellM, minX, minY } = elevation;
  const H = elevation.heights;
  if (!(nx > 2 && ny > 2 && cellM > 0) || H.length < nx * ny) return null;
  const tanMin = Math.sqrt(1 / (nzMax * nzMax) - 1);
  const mask = new Uint8Array(nx * ny);
  let any = false;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const gx = (H[j * nx + Math.min(nx - 1, i + 1)] - H[j * nx + Math.max(0, i - 1)]) / ((Math.min(nx - 1, i + 1) - Math.max(0, i - 1)) * cellM);
      const gy = (H[Math.min(ny - 1, j + 1) * nx + i] - H[Math.max(0, j - 1) * nx + i]) / ((Math.min(ny - 1, j + 1) - Math.max(0, j - 1)) * cellM);
      if (Math.hypot(gx, gy) >= tanMin) { mask[j * nx + i] = 1; any = true; }
    }
  }
  if (!any) return null;
  return (x, y) => {
    const i = Math.round((x - minX) / cellM), j = Math.round((y - minY) / cellM);
    if (i < 0 || j < 0 || i >= nx || j >= ny) return false;
    return mask[j * nx + i] === 1;
  };
}

module.exports = {
  HARD_KINDS, isHard, ROCK_NZ, PROP_SOLIDS, BRIDGE, WALL_RAMP_M, ROOF_SLOPE,
  buildPropSolids, solidField, solidAt, solidHeight, solidCeiling, solidTerrain, steepRock, waterCurtains, CURTAIN, propManifest,
};
