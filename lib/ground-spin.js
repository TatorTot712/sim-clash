'use strict';
// v4:ground the spin-coupled ground model: opts.groundModel === 'spin' in
// lib/physics.js simulateShot. Without that option none of this runs.
//
// A bounce is a rigid sphere meeting a plane with Coulomb friction, in 3D, with
// the ball's spin vector in the contact, on turf that gives way. What comes out
// of that instead of out of a table:
//   backspin checks the ball or pulls it back (friction at the contact point);
//   a fast or steep landing bounces less (restitution falls with impact speed,
//   and the turf tilts to face the ball);
//   a shallow, skimming ball does not dig in: it scuttles, losing pace at each touch;
//   the ball leaves with the spin the bounce left it, and flies and rolls on it.
//
// Sources, and how far to trust them. Nothing here is fitted to bounces we
// measured, and nothing is verified against real-world data.
//   Tilt: Penner's idea that a ball landing on turf digs a crater and leaves as
//   if off a rigid surface tilted to face it. His tilt grows with speed times
//   landing angle (15.4 deg at 18.6 m/s and 44.4 deg, as commonly quoted, not
//   re-checked against the paper); Biber et al. (2023, arXiv:2302.02758, 1,023
//   bounces) fitted a fixed tilt of 18.4 deg on a teeing area and 12.9 deg on
//   artificial turf. Here it is a fixed tilt per surface that fades to nothing
//   for shallow or gentle contacts (see TILT_LO, TILT_HI, TILT_VN).
//   Restitution: after Penner (2002), constants as commonly quoted, not
//   re-checked against the paper.
//   Grip and slide: the standard rigid-sphere result, the same as Biber et
//   al.'s equations for a ball that rolls or slips through the bounce. They
//   also found that a gripping ball usually leaves still slipping; the grip
//   fraction below is our stand-in for that, not their fit.
//   Drag (the share of pace the grass takes at each touch) has no source: it is
//   the table model's "keep" under another name, and is tuned. Nor has the rule
//   that a ball faster than SKIP_PACE skips on instead of rolling: without it a
//   topped ball would roll for hundreds of yards on a constant rolling resistance.
//   Surface constants (SPIN_SURFACES, FIRM, SOFT): tuned by hand so standard
//   shots finish in bands that are general golf knowledge, not measured data.
//   test/ground-spin.test.js holds the bands.
//
// Conventions are lib/physics.js's: x east, y north, z up, metres and seconds.
// Spin is a vector w (rad/s) by the right-hand rule, so backspin points RIGHT
// of travel. The contact point is at r = -R n from the centre and moves at
// v + w x r.

const R = 0.02135;             // ball radius m, as in lib/physics.js
const REBOUND_MIN = 0.7;       // m/s off the ground: less than this and the ball rolls (physics.js's threshold)
const MAX_BOUNCES = 6;         // the ball rolls after this many, whatever is left (physics.js's count)
const SKIP_PACE = 25;          // m/s along the ground: faster than this a ball does not settle into a roll, it skips on

// Restitution against normal impact speed (m/s) in the tilted frame.
const E_POLY = [0.510, -0.0375, 0.000903];
const E_FAST_SPEED = 20;       // m/s: above this ...
const E_FAST = 0.120;          // ... restitution is flat
function restitution(vn) {
  if (vn > E_FAST_SPEED) return E_FAST;
  return E_POLY[0] + E_POLY[1] * vn + E_POLY[2] * vn * vn;
}

// The turf only tilts under a ball that comes down into it. Landing angle (deg below
// the surface): no tilt at TILT_LO or shallower, all of it at TILT_HI or steeper, a
// smooth step between. Normal impact speed: all of it at TILT_VN m/s or more, in
// proportion below. A topped ball skimming in at a few degrees meets flat ground.
const TILT_LO = 8;
const TILT_HI = 22;
const TILT_VN = 4;
function tiltShare(landDeg, vn) {
  const t = Math.min(1, Math.max(0, (landDeg - TILT_LO) / (TILT_HI - TILT_LO)));
  return t * t * (3 - 2 * t) * Math.min(1, vn / TILT_VN);
}
// The grass takes all of its drag from a ball going DRAG_V m/s along the ground or
// faster, in proportion below: a ball dribbling to a stop is not ploughing through it.
const DRAG_V = 6;

// Per surface, at firmness 0.5:
//   tilt   deg the turf tilts to face a ball landing steeply and hard (tiltShare of it
//          otherwise); never past the angle that faces the ball squarely
//   e      scale on restitution(v)
//   mu     Coulomb friction between ball and surface
//   grip   in (0, 1]: the share of the contact slip that friction takes when the ball
//          grips (1: a rigid ball on a rigid surface, it leaves rolling). The same
//          share of the spin survives the touch; the grass scrubs off the rest.
//   drag   the share of its pace along the ground the ball loses to the grass as it
//          comes into each touch
//   face   true (sand): the surface always faces the ball squarely, and the ball plugs
// Rolling resistance is not here: it stays lib/physics.js SURFACES.roll.
const deepFreeze = (o) => { for (const v of Object.values(o)) Object.freeze(v); return Object.freeze(o); };
const SPIN_SURFACES = deepFreeze({
  green:   { tilt: 16.5, e: 0.80, mu: 0.50, grip: 1.00, drag: 0.20 },
  tee:     { tilt: 10,   e: 0.80, mu: 0.40, grip: 0.50, drag: 0.20 },
  fairway: { tilt: 10,   e: 0.80, mu: 0.40, grip: 0.50, drag: 0.20 },
  rough:   { tilt: 14,   e: 0.50, mu: 0.50, grip: 0.15, drag: 0.45 },
  bunker:  { tilt: 90,   e: 0.15, mu: 0.60, grip: 1.00, drag: 0,    face: true },
  ob:      { tilt: 14,   e: 0.50, mu: 0.50, grip: 0.15, drag: 0.45 },
  // hard: rigid faces. No crater (no tilt), no grass to drag through, and the restitution is
  // the material's own, flat with speed (lib/physics.js SURFACES e: the same number in both
  // models). Low friction: a spinning ball skids across them and keeps its spin, it does
  // not check. Firmness leaves them as they are.
  rock:    { tilt: 0, mu: 0.15, grip: 1.00, drag: 0, hard: true },
  stone:   { tilt: 0, mu: 0.15, grip: 1.00, drag: 0, hard: true },
  path:    { tilt: 0, mu: 0.20, grip: 1.00, drag: 0, hard: true },
  wood:    { tilt: 0, mu: 0.25, grip: 1.00, drag: 0, hard: true },
  metal:   { tilt: 0, mu: 0.12, grip: 1.00, drag: 0, hard: true },
});

// Firmness k = 2 * firmness - 1 in [-1, 1] scales tilt by (1 - c.tilt * k), restitution
// by (1 + c.e * k), friction by (1 - c.mu * k) and drag by (1 - c.drag * k), with c from
// FIRM when firmer than normal and from SOFT when softer: firm ground gives way less,
// kicks the ball up and lets it run; soft ground takes the ball in and holds it.
const FIRM = Object.freeze({ tilt: 0.18, e: 0.20, mu: 0.15, drag: 0.25 });
const SOFT = Object.freeze({ tilt: 0.15, e: 0.30, mu: 0.20, drag: 0.25 });

const turfCache = new WeakMap();

// The spin constants for physics.js's surface table `surfaces` (groundModel(...).s
// for this firmness and green speed), looked up by its entries.
function turf(surfaces, firmness) {
  let m = turfCache.get(surfaces);
  if (m) return m;
  const f = Number.isFinite(firmness) ? Math.min(1, Math.max(0, firmness)) : 0.5;
  const k = 2 * f - 1;
  const c = k > 0 ? FIRM : SOFT;
  m = new Map();
  for (const [name, legacy] of Object.entries(surfaces)) {
    const s = SPIN_SURFACES[name];
    if (!s) continue;
    if (s.hard) {   // hard: the table's restitution, flat; nothing scaled by firmness
      m.set(legacy, Object.freeze({ tilt: 0, e: 1, eFlat: legacy.e, mu: s.mu, grip: s.grip, drag: 0, face: false }));
      continue;
    }
    m.set(legacy, Object.freeze({
      tilt: s.tilt * (1 - c.tilt * k),
      e: s.e * (1 + c.e * k),
      eFlat: null,
      mu: s.mu * (1 - c.mu * k),
      grip: s.grip,
      drag: Math.min(1, s.drag * (1 - c.drag * k)),
      face: s.face === true,
    }));
  }
  turfCache.set(surfaces, m);
  return m;
}

// A surface that is not in the table is a gadget's (ice, mud): a flat, rigid plate with
// its own constant restitution, and friction from the tangential speed it keeps.
function plate(legacy) {
  return { tilt: 0, e: 1, eFlat: legacy.e, mu: Math.max(0, 1 - legacy.keep), grip: 1, drag: 0, face: false };
}

/**
 * One bounce.
 * @param {object} v {x, y, z} velocity in, m/s (into the ground: v . n < 0)
 * @param {object} w {x, y, z} spin vector in, rad/s
 * @param {object} n {x, y, z} unit ground normal
 * @param {object} s surface constants {tilt, e, eFlat, mu, grip, drag, face}
 * @param {number} eScale scale on restitution (arcade bounceScale)
 * @returns {object} {v, w} out, grip (true: friction held inside its limit; false: the
 *   ball slid all the way), beta (tilt, rad), e (restitution used)
 */
function bounce(v, w, n, s, eScale = 1) {
  const vDotN = v.x * n.x + v.y * n.y + v.z * n.z;
  const tx = v.x - n.x * vDotN, ty = v.y - n.y * vDotN, tz = v.z - n.z * vDotN;
  const along = Math.hypot(tx, ty, tz);

  // tilt the normal back toward where the ball came from
  let beta = 0;
  let nx = n.x, ny = n.y, nz = n.z;
  if (along > 1e-9 && s.tilt > 0) {
    const landDeg = Math.atan2(-vDotN, along) * 180 / Math.PI;
    const deg = s.face ? 90 - landDeg : Math.min(s.tilt * tiltShare(landDeg, -vDotN), 90 - landDeg);
    if (deg > 0) {
      beta = deg * Math.PI / 180;
      const c = Math.cos(beta), sn = Math.sin(beta) / along;
      nx = c * n.x - sn * tx; ny = c * n.y - sn * ty; nz = c * n.z - sn * tz;
    }
  }

  // the grass takes its share of the pace along the ground as the ball comes in
  const keep = 1 - s.drag * Math.min(1, along / DRAG_V);
  const ix = n.x * vDotN + tx * keep, iy = n.y * vDotN + ty * keep, iz = n.z * vDotN + tz * keep;

  // normal and tangential parts on the tilted surface
  const d = ix * nx + iy * ny + iz * nz;           // < 0
  const vn = -d;
  const ux = ix - nx * d, uy = iy - ny * d, uz = iz - nz * d;
  const e = Math.min(1, Math.max(0, (s.eFlat != null ? s.eFlat : restitution(vn) * s.e) * eScale));
  const jn = (1 + e) * vn;                         // normal impulse per unit mass

  // slip of the contact point: u + w x (-R n')
  const sx = ux - R * (w.y * nz - w.z * ny);
  const sy = uy - R * (w.z * nx - w.x * nz);
  const sz = uz - R * (w.x * ny - w.y * nx);
  const slip = Math.hypot(sx, sy, sz);

  // tangential impulse per unit mass. A rigid ball that grips loses 2/7 of the slip and
  // leaves rolling; compliant turf takes the share `grip` of that and the ball leaves
  // still slipping. Past the friction limit it slides throughout.
  let grip = true;
  let k = s.grip * 2 / 7;
  if (k * slip > s.mu * jn) {
    grip = false;
    k = slip > 1e-12 ? s.mu * jn / slip : 0;
  }
  const jx = -k * sx, jy = -k * sy, jz = -k * sz;

  // v' = v + (Jn n' + Jt) / m;  w' = w + (r x Jt) / I, r = -R n', I = 2/5 m R^2
  const q = 2.5 / R;
  // the grass scrubs off the spin the turf did not grip
  const keepSpin = s.grip;
  return {
    v: { x: ix + jn * nx + jx, y: iy + jn * ny + jy, z: iz + jn * nz + jz },
    w: {
      x: (w.x - q * (ny * jz - nz * jy)) * keepSpin,
      y: (w.y - q * (nz * jx - nx * jz)) * keepSpin,
      z: (w.z - q * (nx * jy - ny * jx)) * keepSpin,
    },
    grip, beta, e,
  };
}

// Skid to roll in one step on the ground itself (normal n): the contact point slips
// at vt + w x (-R n), friction takes 2/7 of that and the ball rolls. For a ball going
// straight this is v = (5 vt - 2 R w) / 7: backspin enough and it comes back.
function settle(v, w, n) {
  const d = v.x * n.x + v.y * n.y + v.z * n.z;
  const tx = v.x - n.x * d, ty = v.y - n.y * d, tz = v.z - n.z * d;
  const sx = tx - R * (w.y * n.z - w.z * n.y);
  const sy = ty - R * (w.z * n.x - w.x * n.z);
  const sz = tz - R * (w.x * n.y - w.y * n.x);
  return { x: tx - 2 / 7 * sx, y: ty - 2 / 7 * sy, z: tz - 2 / 7 * sz };
}

// The spin of a ball rolling at v on ground with normal n: w = (n x v) / R.
function rollingSpin(v, n) {
  return {
    x: (n.y * v.z - n.z * v.y) / R,
    y: (n.z * v.x - n.x * v.z) / R,
    z: (n.x * v.y - n.y * v.x) / R,
  };
}

/**
 * A landing, for simulateShot: the bounce, the arcade scales, and whether the ball
 * bounces again or rolls.
 * @param {object} vel velocity in
 * @param {object} n unit ground normal
 * @param {number} omega spin rate in, rad/s
 * @param {object} axis unit spin axis in
 * @param {object} s surface constants (turf(...).get(sp) or plate(sp))
 * @param {object} o {bounceScale, keepScale, bounces (this landing's number, from 1),
 *   ripMax (> 0: a Yo-Yo's first landing, the most speed it comes back with),
 *   ripKeep (the share of its landing pace it comes back with)}
 * @returns {object} {vel, omega, axis, roll (true: the ball is rolling, vel is along
 *   the ground with z = 0)}
 */
function land(vel, n, omega, axis, s, o) {
  const dn = vel.x * n.x + vel.y * n.y + vel.z * n.z;
  if (o.ripMax > 0) {
    // a Yo-Yo: the first landing bites and the ball comes straight back along the ground
    const tx = vel.x - n.x * dn, ty = vel.y - n.y * dn;
    const along = Math.hypot(tx, ty);
    if (along > 1e-6) {
      const back = Math.min(along * o.ripKeep, o.ripMax);
      return rolling({ x: -tx / along * back, y: -ty / along * back, z: 0 }, n, axis);
    }
  }
  const w = { x: axis.x * omega, y: axis.y * omega, z: axis.z * omega };
  const b = bounce(vel, w, n, s, o.bounceScale);
  let up = b.v.x * n.x + b.v.y * n.y + b.v.z * n.z;
  let tx = b.v.x - n.x * up, ty = b.v.y - n.y * up, tz = b.v.z - n.z * up;
  if (up < REBOUND_MIN || o.bounces >= MAX_BOUNCES) {
    const pace = Math.hypot(tx, ty, tz);
    if (pace <= SKIP_PACE || o.bounces >= MAX_BOUNCES) {
      const g = settle(b.v, b.w, n);
      return rolling({ x: g.x * o.keepScale, y: g.y * o.keepScale, z: 0 }, n, axis);
    }
    // too fast to settle into a roll: it skips on and meets the grass again. The hop
    // comes out of its pace, so the skip adds no energy.
    const left = Math.sqrt(pace * pace + up * up - REBOUND_MIN * REBOUND_MIN) / pace;
    tx *= left; ty *= left; tz *= left;
    up = REBOUND_MIN;
  }
  // keepScale acts on what the bounce left along the ground
  const k = o.keepScale;
  const out = { x: tx * k + n.x * up, y: ty * k + n.y * up, z: tz * k + n.z * up };
  const rate = Math.hypot(b.w.x, b.w.y, b.w.z);
  if (rate < 1e-9) return { vel: out, omega: 0, axis, roll: false };
  return { vel: out, omega: rate, axis: { x: b.w.x / rate, y: b.w.y / rate, z: b.w.z / rate }, roll: false };
}

function rolling(vel, n, axis) {
  const w = rollingSpin(vel, n);
  const rate = Math.hypot(w.x, w.y, w.z);
  if (rate < 1e-9) return { vel, omega: 0, axis, roll: true };
  return { vel, omega: rate, axis: { x: w.x / rate, y: w.y / rate, z: w.z / rate }, roll: true };
}

// The developer switch, off by default: with SIMCLASH_GROUND=spin in the environment the
// game passes groundModel: 'spin' for every real shot and for its preview (lib/game.js,
// lib/practice.js, lib/predict.js, lib/playability.js spread this into simulateShot's
// opts). Absent, or any other value: null, and nothing at all is passed.
const SWITCH_ON = Object.freeze({ groundModel: 'spin' });
function groundSwitch(env = process.env) {
  return env.SIMCLASH_GROUND === 'spin' ? SWITCH_ON : null;
}

module.exports = { groundSwitch, turf, plate, bounce, settle, rollingSpin, land, restitution, tiltShare, SPIN_SURFACES, FIRM, SOFT, R, REBOUND_MIN, MAX_BOUNCES, SKIP_PACE, TILT_LO, TILT_HI, TILT_VN, DRAG_V };
