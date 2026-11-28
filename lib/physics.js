'use strict';
// Golf ball flight + ground physics over real terrain.
// Coordinates: x = east (m), y = north (m), z = up (m, same datum as the
// course elevation grid). Launch data follows GSPro Open Connect conventions:
//   speed (mph), VLA deg (up), HLA deg (+ = right of aim), totalSpin rpm,
//   spinAxis deg (- = draw / curves left for RH).

const { treeContacts, shotSeed } = require('./tree-obstacles');
const groundSpin = require('./ground-spin');   // v4:ground

const MPH = 0.44704;           // mph -> m/s
const YD = 0.9144;             // yards -> m
const M = 0.04593;             // ball mass kg
const R = 0.02135;             // ball radius m
const AREA = Math.PI * R * R;
const RHO = 1.225;             // air density kg/m^3
const G = 9.81;
const ROLL_INERTIA = 5 / 7;    // rolling sphere: effective slope acceleration factor
const V_STOP = 0.05;           // m/s — candidate rest speed
// The rest rule: a ball that has stayed slower than SETTLE_V for SETTLE_T on end is at rest
// where it is, whatever holds it there (a slope its rolling resistance does not quite hold,
// a wall it is pressed against, a crevice between two). A putt dying at the hole on a
// standard green spends ~0.3 s under this speed, so real rolls never meet it.
const SETTLE_V = 0.2;          // m/s
const SETTLE_T = 1.0;          // s
// An arcade ball's lower rolling resistance (rollScale < 1: a Fireball runs on) holds on its run
// out only: once it has turned back on itself (rolled back down a slope it ran up, come back
// off a wall), or is slower than ARCADE_RUN_V, the ground's own resistance takes over, so a
// slick ball comes to rest as a plain one does instead of rocking up and down a slope (or a
// valley) for a minute. Its run out itself is as long as ever.
const ARCADE_RUN_V = 0.5;      // m/s
const OB_GONE_S = 3;           // s on the ground out of bounds after which a ball is gone (it never comes back in)
// s: the simulation's hard stop. The rules above end every real shot long before it: the
// longest legitimate paths are a Rocket's (16-19 s in the air, then its run: 25-31 s in all),
// a Fireball's run out on hard ground (up to ~34 s) and a ball that runs all the way down a
// stage's 60 m terraced hills from their top (~41 s); test/sim-integrity.test.js holds every
// power-up ball on every stage, in both ground models, to SIM_PATH_MAX_S (45 s). A path the
// page plays is never longer than SIM_CAP_S.
const SIM_CAP_S = 50;
const SIM_PATH_MAX_S = 45;
const CUP_RADIUS = 0.22;       // m — generous cup capture for sim play
const CUP_MAX_SPEED = 3.0;     // m/s — faster than this lips out

// Air phase: the same flight model as OpenFlight (src/openflight/ballistics.py),
// the launch monitor that feeds us shots, so the carry it shows is where the
// ball lands here. Same constants, coefficients, spin decay and RK4 at 500 Hz;
// test/flight-model.test.js pins the two together.
//
// Cd = CD_POLY[0] + CD_POLY[1]*Sp + CD_POLY[2]*Sp^2
// Cl = CL_POLY[0] + CL_POLY[1]*Sp + CL_POLY[2]*Sp^2, clamped at >= 0
//   Second-order polynomials in the spin parameter Sp = r*omega/v, the form
//   Ferguson, McNally & McPhee (2022, ISEA 14, doi:10.5703/1288284317493)
//   fitted to N=1040 shots (GCQuad launch conditions, FlightScope X3
//   carry/apex/offline, Pro V1, Sp 0.02-0.75). The coefficients are their
//   published values, not re-fitted. Lift peaks near Sp ~ 0.52 and turns over,
//   as in Bearman & Harvey (1976) and Lyu, Kensrud & Smith (2018). Beyond
//   Sp = SP_FIT_MAX both curves are held at their end value rather than
//   extrapolating a parabola into a region the fit never saw.
//   OpenFlight validated this against TrackMan captures (measured launch in,
//   simulated flight out): carry RMSE ~2-3 yd, apex RMSE ~1 yd.
const CD_POLY = [0.1304, 0.9287, -0.8259];
const CL_POLY = [0.0504, 1.2031, -1.1490];
const SP_FIT_MAX = 0.75;
// Exponential spin decay: omega(t) = omega0 * exp(-rate * t).
// ~4%/s per Kiratidis & Leinweber (2018).
const SPIN_DECAY_RATE = 0.04;  // 1/s

function poly(c, sp) {
  return c[0] + c[1] * sp + c[2] * sp * sp;
}
function dragCoeff(S) {
  return poly(CD_POLY, Math.min(S, SP_FIT_MAX));
}
function liftCoeff(S) {
  if (S <= 0) return 0;
  return Math.max(0, poly(CL_POLY, Math.min(S, SP_FIT_MAX)));
}

// Air acceleration (drag + Magnus + gravity) at ball velocity (vx, vy, vz),
// relative to the wind, with spin rate omega (rad/s) about the launch-fixed
// unit axis. kqD / kqL = 0.5 * air density * AREA (the shot's air) for drag and
// lift: the same number unless an arcade ball scales one of them (dragScale,
// liftScale); g is gravity (G, unless an arcade ball floats: gravityScale). Writes into
// `out` to keep the RK4 loop allocation-free.
function airAccel(vx, vy, vz, wind, omega, axis, kqD, kqL, g, out) {
  const rvx = vx - wind.x, rvy = vy - wind.y, rvz = vz - wind.z;
  const v = Math.hypot(rvx, rvy, rvz) || 1e-6;
  const S = omega * R / v;
  const qd = kqD * v * v, q = kqL * v * v;
  const cd = dragCoeff(S), cl = liftCoeff(S);

  out.x = -qd * cd * (rvx / v) / M;
  out.y = -qd * cd * (rvy / v) / M;
  out.z = -qd * cd * (rvz / v) / M - g;

  const mx = axis.y * rvz - axis.z * rvy;
  const my = axis.z * rvx - axis.x * rvz;
  const mz = axis.x * rvy - axis.y * rvx;
  const mlen = Math.hypot(mx, my, mz);
  if (mlen > 1e-9) {
    out.x += q * cl * (mx / mlen) / M;
    out.y += q * cl * (my / mlen) / M;
    out.z += q * cl * (mz / mlen) / M;
  }
  return out;
}

const SURFACES = {
  green:   { e: 0.30, keep: 0.35, roll: 0.6,  spinBite: 1.0 },
  tee:     { e: 0.40, keep: 0.55, roll: 2.0,  spinBite: 0.5 },
  fairway: { e: 0.40, keep: 0.55, roll: 2.0,  spinBite: 0.6 },
  rough:   { e: 0.28, keep: 0.30, roll: 4.5,  spinBite: 0.2 },
  bunker:  { e: 0.10, keep: 0.12, roll: 9.0,  spinBite: 0.0 },
  water:   { e: 0,    keep: 0,    roll: 99,   spinBite: 0 },
  ob:      { e: 0.28, keep: 0.30, roll: 4.5,  spinBite: 0.2 },
  // hard: rock, stone (masonry), a cart path or road, wood (a deck, a pier, a roof) and metal
  // (lib/hard-surfaces.js says where they are). A golf ball off a hard face keeps most of
  // its pace: restitution 0.62 (wood, which gives a little) to 0.80 (rock), little speed
  // lost along the surface, no bite, and a low rolling resistance. Firmness does not move
  // them (they are not turf). A ball that lands on one bounces high and runs on.
  rock:    { e: 0.80, keep: 0.85, roll: 1.6,  spinBite: 0.05, hard: true },
  stone:   { e: 0.78, keep: 0.85, roll: 1.3,  spinBite: 0.05, hard: true },
  path:    { e: 0.72, keep: 0.82, roll: 1.1,  spinBite: 0.1,  hard: true },
  wood:    { e: 0.62, keep: 0.78, roll: 1.4,  spinBite: 0.1,  hard: true },
  metal:   { e: 0.70, keep: 0.85, roll: 1.0,  spinBite: 0.05, hard: true },
};
// hard: what a ball meets off a hard face, whatever the ground model
const HARD_WALL_NZ = 0.5;      // a contact whose normal is flatter than this (steeper than 60 deg) is a wall: the ball comes off it, never rolls on it
const HARD_WALL_RISE = 1.7;    // rolling: ground rising faster than this over a step (60 deg) is a wall the ball runs into
const HARD_EDGE_DROP = 1.7;    // rolling: ground falling faster than this is an edge the ball rolls off and falls from
const HARD_MAX_HITS = 12;      // hard contacts in one shot past which a wall takes all the pace into it (no endless ping-pong)
const HARD_GAP_M = 0.004;      // how far off a face the ball is set after it comes off
const HARD_SPIN_KEEP = 0.3;    // the share of its spin a ball keeps off a wall

const r2h = (v) => Math.round(v * 100) / 100;
// hard: the event a hard contact is ({ type: 'bounce', surface, hard: true, ... }: a bounce
// like any other to whatever reads bounces, with what was hit): t, x, y, z where it hit,
// speedMps into the face, wall (a face, not a landing), and the set piece when it was one
// (prop: its id, propKind: its kind; lib/hard-surfaces.js)
function hardEvent(t, pos, surface, speedIn, wall, terrain) {
  const solid = typeof terrain.solidAt === 'function' ? terrain.solidAt(pos.x, pos.y) : null;
  return {
    type: 'bounce', t: Math.round(t * 1000) / 1000, x: pos.x, y: pos.y, z: r2h(pos.z), surface, hard: true,
    speedMps: r2h(speedIn), ...(wall ? { wall: true } : {}), ...(solid ? { prop: solid.id, propKind: solid.kind } : {}),
  };
}
// The velocity off a hard face (unit normal n, vDotN < 0 the speed into it): the part into
// the face turned round at the material's restitution, the part along it kept as the
// material keeps it. Past HARD_MAX_HITS contacts in a shot the face takes all the pace into it.
// (Past HARD_MAX_HITS the ball slides on along the face, keeping its pace along it: it falls
// to the foot of the wall under its own weight, it never clings to the face and creeps.)
function hardRebound(vel, n, vDotN, sp, hits, bounceScale, keepScale) {
  const spent = hits > HARD_MAX_HITS;
  const e = spent ? 0 : Math.min(0.95, sp.e * bounceScale);
  const keep = spent ? 1 : Math.min(1, sp.keep * keepScale);
  const tx = vel.x - n.x * vDotN, ty = vel.y - n.y * vDotN, tz = vel.z - n.z * vDotN;
  return { x: tx * keep - n.x * vDotN * e, y: ty * keep - n.y * vDotN * e, z: tz * keep - n.z * vDotN * e };
}
// Set the ball just off the face it came off, at the height it met it: never inside the
// ground (raised, if at all, only to the ground just outside the face). groundAt(x, y, z):
// the ground a ball at height z meets there.
function offFace(pos, n, groundAt) {
  pos.x += n.x * HARD_GAP_M; pos.y += n.y * HARD_GAP_M; pos.z += n.z * HARD_GAP_M;
  const h = groundAt(pos.x, pos.y, pos.z);
  if (pos.z < h + 0.001) pos.z = h + 0.001;
}

const FLAT = { flat: true, h: () => 0, grad: () => ({ dx: 0, dy: 0 }) };

// Ground conditions (lib/conditions.js): firmness 0 (soft) .. 0.5 (normal) .. 1 (firm,
// links) and the green's Stimpmeter reading. 0.5 and 10.5 are the SURFACES table
// exactly, so a shot in standard conditions is the same shot to the last bit.
//   firmness: k = 2 * firmness - 1 in [-1, 1], scaling every surface but water by
//   (1 + c * k) with c from FIRM when firmer than normal, from SOFT when softer:
//     e        restitution: firm ground kicks the ball up, soft ground plugs it;
//     keep     tangential speed kept at a bounce: firm ground lets the ball release;
//     bite     spin bite (soft ground grabs a spinning ball, firm ground lets it skid);
//     roll     rolling resistance off the green (the green's is the Stimpmeter's);
//     zip      a high-spin ball zipping back on a green: -8 % of its speed when normal,
//              -20 % on a soft green, a dead check (+2 %) on a firm one.
//   Soft costs more than firm gains, as on a real course. A standard driver
//   (CLUB_FULL.DR) on a flat fairway rolls 21.5 yd at 0.5, 28.4 yd (+32 %) at 1 and
//   12.8 yd (-41 %) at 0; a 7-iron +39 % / -46 %; a pitching wedge +45 % / -49 %.
//   Stimpmeter: a ball rolled off the stimp ramp at ~1.83 m/s goes S feet on a flat
//   green, so the green's rolling deceleration is v^2 / 2S: proportional to 1/S. 0.6
//   m/s^2 is a 10.5 green; a 13 rolls putts 24 % farther, a 9 14 % shorter.
const FIRMNESS_STD = 0.5;
const STIMP_STD = 10.5;
const ZIP_STD = -0.08;
const FIRM = Object.freeze({ e: 0.15, keep: 0.08, bite: 0.15, roll: 0.22, zip: 0.10 });
const SOFT = Object.freeze({ e: 0.30, keep: 0.10, bite: 0.20, roll: 0.30, zip: 0.12 });
const GROUND_STD = Object.freeze({ s: SURFACES, zip: ZIP_STD });
const groundCache = new Map();

function groundModel(firmness, greenStimp) {
  const f = Number.isFinite(firmness) ? Math.min(1, Math.max(0, firmness)) : FIRMNESS_STD;
  const st = Number.isFinite(greenStimp) && greenStimp > 0 ? greenStimp : STIMP_STD;
  if (f === FIRMNESS_STD && st === STIMP_STD) return GROUND_STD;
  const key = `${f}|${st}`;
  let ground = groundCache.get(key);
  if (ground) return ground;
  const k = 2 * f - 1;
  const c = k > 0 ? FIRM : SOFT;
  const s = {};
  for (const [name, sp] of Object.entries(SURFACES)) {
    s[name] = name === 'water' || sp.hard ? sp : Object.freeze({   // (hard: not turf, firmness leaves it as it is)
      e: sp.e * (1 + c.e * k),
      keep: sp.keep * (1 + c.keep * k),
      roll: name === 'green' ? sp.roll * (STIMP_STD / st) : sp.roll * (1 - c.roll * k),
      spinBite: sp.spinBite * (1 - c.bite * k),
    });
  }
  ground = Object.freeze({ s: Object.freeze(s), zip: ZIP_STD + c.zip * k });
  if (groundCache.size >= 64) groundCache.clear();
  groundCache.set(key, ground);
  return ground;
}

// A shot's gust: a fraction in [0, 1) hashed from the shot's own seed (lowbias32 over
// shotSeed), so the same swing always meets the same gust and tests stay deterministic.
const GUST_SALT = 0x9e3779b9;
function gustFraction(seed) {
  let h = (seed ^ GUST_SALT) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Simulate one shot.
 * @param {object} launch {speedMph, vla, hla, totalSpin, spinAxis}
 * @param {object} start  {x, y} starting position (z from terrain)
 * @param {number} aimDeg compass heading of aim line, deg clockwise from north
 * @param {function} surfaceAt (x, y) => 'green'|'fairway'|...
 * @param {object} opts {terrain, pin: {x,y}, putt,
 *   wind: {speedMps, fromDeg (compass, where it blows FROM), gustMps}: gustMps > 0 adds
 *     a gust in [-gustMps, +gustMps] to the wind speed, seeded by the shot,
 *   airDensity: kg/m^3 (default 1.225) — scales drag and lift,
 *   firmness: 0 soft .. 0.5 normal .. 1 firm, greenStimp: green speed (feet, 10.5),
 *   carryOnly: stop at the first landing (end = where it lands),
 *   trees: the course's tree obstacles (lib/tree-obstacles.js), or null for none,
 *   arcade scales (lib/arcade.js power-up balls; each defaults to 1, and at 1 the shot
 *   is the same shot to the last bit): dragScale, liftScale (the air's drag / lift),
 *   windScale (the wind the ball feels; the wind reported is still the day's),
 *   bounceScale (restitution at a bounce), keepScale (tangential speed kept at a
 *   bounce), rollScale (rolling resistance; > 1 stops sooner), cupRadiusScale,
 *   cupMaxSpeedScale (how big and how forgiving the cup is), gravityScale (gravity in
 *   the air; < 1 floats),
 *   arcade extras (each absent, 0 or false by default, and then nothing changes):
 *   crossWindMps (a wind across the aim line on top of the day's: + blows from the left
 *     and pushes the ball right; it is scaled by windScale like any wind),
 *   ignoreTrees (true: the ball flies through trees),
 *   waterSkips (how many times a ball landing on water skips off it like a stone, while
 *     it comes in at waterSkipMaxDeg (default 55) or flatter and still has pace; each
 *     skip is a 'skip' event, and only the landing that sinks is a 'water' event),
 *   ripBackYd (the first landing bites and the ball rolls straight back toward where it
 *     came from, this many yards at most; not out of a bunker),
 *   homing (> 0: a sideways force in flight that pulls the ball back to the aim line,
 *     a critically damped spring of this strength, limited to HOMING_MAX_ACCEL),
 *   v2:playability arcade assists (lib/playability.js PLAY_ASSIST; absent, 0 or false:
 *   nothing changes):
 *   launchClearM (> 0: launch clearance. For this many metres of travel from the strike,
 *     ground that rises into a ball that is still climbing passes under it: the ball is
 *     carried over the lip, the bump or the brow in front of it instead of dying in it,
 *     up to launchClearRiseM (default 6) metres of rise in all; more than that is a wall
 *     and stops it as ever. A topped ball (launched under CLEAR_TOP_VLA degrees) is only
 *     helped over a lip: CLEAR_TOP_M metres, CLEAR_TOP_RISE_M of rise. A ball struck out
 *     of sand always comes out: the bank above the bunker is forgiven up to
 *     CLEAR_SAND_RISE_M, and inside the clearance distance the bunker it was hit from
 *     plays as rough, so even a topped one runs out of it),
 *   softTrees (true: leaves only brush the ball, a little speed and a little scatter,
 *     and only slim trunks stop it), treeFreeM (> 0: no tree touches the ball within this
 *     many metres of the strike): lib/tree-obstacles.js treeContacts,
 *   v3:gadgets course gadgets (lib/gadgets.js; absent or null: nothing changes):
 *   gadgets (the course's gadget field, gadgetField(course.gadgets, terrain): rings, pads,
 *     strips, fans, geysers, bumpers, walls, warps, coins ... Every contact is a 'gadget'
 *     event { type, id, kind, t, x, y, z, effect }, and the result carries them as
 *     `gadgets`. A putt is never touched),
 *   gadgetGhost (true: solids are air; a ball that ignores trees ignores them too),
 *   gadgetSmash (true: every breakable breaks, whatever the ball speed),
 *   v4:ground groundModel ('spin': bounces come from lib/ground-spin.js, a rigid ball
 *     with friction and its spin at the contact point, and the ball flies and rolls on
 *     with the spin each bounce leaves it. Anything else: the SURFACES table, as ever)}
 */
const scaleOpt = (v) => (Number.isFinite(v) && v >= 0 ? v : 1);

// A Skipper's skip off water: it keeps most of its pace and comes up at 62 % of the
// speed it came down with (never less than a hop), as long as it is moving forward.
const SKIP_MAX_DEG = 55;
const SKIP_MIN_SPEED = 6;      // m/s over the water; slower than this it sinks
const SKIP_KEEP = 0.9;         // horizontal speed kept
const SKIP_REBOUND = 0.62;     // vertical speed turned round
const SKIP_MIN_UP = 3.6;       // m/s
// A Yo-Yo's bite: it comes back at this share of the pace it landed with, but never
// with more than takes it ripBackYd on the ground it landed on.
const RIP_KEEP = 0.55;
// Homing: lateral acceleration = -(KP * error + KD * error rate) * strength, in m/s^2
// with the error in metres right of the aim line. KD = 2 sqrt(KP): no overshoot.
const HOMING_KP = 0.5;
const HOMING_KD = 2 * Math.sqrt(HOMING_KP);
const HOMING_MAX_ACCEL = 9;    // m/s^2: a hard bend, not a teleport
const HOMING_DELAY_S = 0.6;    // the ball leaves on its own line: the pull starts here ...
const HOMING_RAMP_S = 1.2;     // ... and is at full strength this much later
// v2:playability launch clearance (opts.launchClearM): the gap kept between the ball and
// the ground it is carried over, and what a topped ball gets instead of the full help.
const CLEAR_GAP_M = 0.02;
const CLEAR_RISE_M = 6;        // default for launchClearRiseM
const CLEAR_TOP_VLA = 4;       // launched lower than this (deg): a topped ball ...
const CLEAR_TOP_M = 10;        // ... is helped over a lip in its first metres only,
const CLEAR_TOP_RISE_M = 1.5;  // and over no more rise than a lip has
const CLEAR_SAND_RISE_M = 10;  // out of sand a ball always comes out: a raised green's whole bank is its lip

function simulateShot(launch, start, aimDeg, surfaceAt, opts = {}) {
  const terrain = opts.terrain || FLAT;
  const rho = Number.isFinite(opts.airDensity) && opts.airDensity > 0 ? opts.airDensity : RHO;
  const kq = 0.5 * rho * AREA;
  const kqD = kq * scaleOpt(opts.dragScale), kqL = kq * scaleOpt(opts.liftScale);
  const windScale = scaleOpt(opts.windScale);
  const bounceScale = scaleOpt(opts.bounceScale), keepScale = scaleOpt(opts.keepScale);
  const rollScale = scaleOpt(opts.rollScale);
  const cupRadius = CUP_RADIUS * scaleOpt(opts.cupRadiusScale);
  const cupMaxSpeed = CUP_MAX_SPEED * scaleOpt(opts.cupMaxSpeedScale);
  const grav = G * scaleOpt(opts.gravityScale);
  const crossWind = Number.isFinite(opts.crossWindMps) ? opts.crossWindMps : 0;
  let skipsLeft = Number.isFinite(opts.waterSkips) && opts.waterSkips > 0 ? Math.floor(opts.waterSkips) : 0;
  const skipMaxDeg = Number.isFinite(opts.waterSkipMaxDeg) && opts.waterSkipMaxDeg > 0 ? opts.waterSkipMaxDeg : SKIP_MAX_DEG;
  const ripBackM = Number.isFinite(opts.ripBackYd) && opts.ripBackYd > 0 ? opts.ripBackYd * YD : 0;
  const homing = Number.isFinite(opts.homing) && opts.homing > 0 ? opts.homing : 0;
  const turf = groundModel(opts.firmness, opts.greenStimp);
  const surfaces = turf.s;
  // v4:ground the spin model's constants for these surfaces (null: the table model below)
  const spinTurf = opts.groundModel === 'spin' ? groundSpin.turf(surfaces, opts.firmness) : null;
  const v0 = launch.speedMph * MPH;
  const headRad = (aimDeg + launch.hla) * Math.PI / 180;
  const dir = { x: Math.sin(headRad), y: Math.cos(headRad) };
  const aimRad = aimDeg * Math.PI / 180;
  const aimDir = { x: Math.sin(aimRad), y: Math.cos(aimRad) };

  // hard: the ground and its slope for a ball at height z, and the underside of a bridge's
  // deck over it (lib/hard-surfaces.js solidTerrain: under a deck the ground below it is the
  // ground, and the deck is a ceiling). Any other terrain: its own h and grad, no ceiling.
  const groundAt = typeof terrain.hz === 'function' ? (x, y, z) => terrain.hz(x, y, z) : (x, y) => terrain.h(x, y);
  const slopeAt = typeof terrain.gradz === 'function' ? (x, y, z) => terrain.gradz(x, y, z) : (x, y) => terrain.grad(x, y);
  const ceilAt = typeof terrain.ceil === 'function' ? (x, y, z) => terrain.ceil(x, y, z) : null;
  // the surface under a ball at height z (only a terrain with solids asks with a height)
  const surfAt = ceilAt ? (x, y, z) => surfaceAt(x, y, z) : (x, y) => surfaceAt(x, y);
  // the set piece whose surface is the ground for a ball at height z there (null: none)
  const solidOf = typeof terrain.solidAt === 'function' ? (x, y, z) => terrain.solidAt(x, y, z) : () => null;

  // a ball at rest under a deck (start.z: the height it lies at) is played from there
  const startZ = Number.isFinite(start.z) ? groundAt(start.x, start.y, start.z + 0.05) : terrain.h(start.x, start.y);
  const startSurface = surfAt(start.x, start.y, startZ);
  const isPutt = opts.putt || (startSurface === 'green' && launch.vla < 2 && launch.speedMph < 40);

  const events = [];
  const points = [];
  let t = 0;
  let pos = { x: start.x, y: start.y, z: startZ };
  let vel, omega, omegaAxis;

  if (isPutt) {
    vel = { x: dir.x * v0, y: dir.y * v0, z: 0 };
    omega = 0;
    omegaAxis = { x: 0, y: 0, z: 0 };
  } else {
    const vlaRad = launch.vla * Math.PI / 180;
    vel = {
      x: dir.x * v0 * Math.cos(vlaRad),
      y: dir.y * v0 * Math.cos(vlaRad),
      z: v0 * Math.sin(vlaRad),
    };
    omega = (launch.totalSpin || 0) * 2 * Math.PI / 60;
    // Pure backspin axis points RIGHT of travel; tilt by -spinAxis around the
    // travel direction so negative spinAxis (draw) curves the ball left.
    const right = { x: dir.y, y: -dir.x, z: 0 };
    const a = -(launch.spinAxis || 0) * Math.PI / 180;
    omegaAxis = {
      x: right.x * Math.cos(a),
      y: right.y * Math.cos(a),
      z: Math.sin(a),
    };
  }

  const wind = { x: 0, y: 0, z: 0 };
  let windMps = 0, gustMps = 0;
  if (opts.wind) {
    windMps = opts.wind.speedMps > 0 ? opts.wind.speedMps : 0;
    if (opts.wind.gustMps > 0) {
      gustMps = (2 * gustFraction(shotSeed(launch, start, aimDeg)) - 1) * opts.wind.gustMps;
      windMps = Math.max(0, windMps + gustMps);
    }
  }
  if (windMps > 0) {
    const wr = (opts.wind.fromDeg + 180) * Math.PI / 180;
    wind.x = Math.sin(wr) * windMps * windScale;
    wind.y = Math.cos(wr) * windMps * windScale;
  }
  if (crossWind !== 0) {   // an arcade gust across the aim line (+: toward the right of it)
    wind.x += aimDir.y * crossWind * windScale;
    wind.y -= aimDir.x * crossWind * windScale;
  }

  // Trees: trunks and crowns along the way. Branch hits are random, seeded by the
  // shot, so the same shot always plays out the same way.
  // v2:playability soft trees (the arcade's): a fourth argument only when one is asked for
  const softTrees = opts.softTrees === true || (Number.isFinite(opts.treeFreeM) && opts.treeFreeM > 0)
    ? { soft: opts.softTrees === true, freeM: Number.isFinite(opts.treeFreeM) && opts.treeFreeM > 0 ? opts.treeFreeM : 0, start }
    : null;
  const trees = opts.trees && opts.ignoreTrees !== true
    ? (softTrees ? treeContacts(opts.trees, terrain, shotSeed(launch, start, aimDeg), softTrees) : treeContacts(opts.trees, terrain, shotSeed(launch, start, aimDeg)))
    : null;
  // v2:playability launch clearance: how far from the strike it reaches (0: off, and then
  // none of this runs), how much rise is left to forgive, and the sand the ball was hit from
  const clearAsk = !isPutt && Number.isFinite(opts.launchClearM) && opts.launchClearM > 0 ? opts.launchClearM : 0;
  const topped = launch.vla < CLEAR_TOP_VLA;
  const clearM = topped ? Math.min(clearAsk, CLEAR_TOP_M) : clearAsk;
  const sandEscape = clearAsk > 0 && startSurface === 'bunker';
  const clearRise = Number.isFinite(opts.launchClearRiseM) && opts.launchClearRiseM > 0 ? opts.launchClearRiseM : CLEAR_RISE_M;
  let clearLeft = clearM > 0 ? (topped ? Math.min(CLEAR_TOP_RISE_M, clearRise) : sandEscape ? Math.max(CLEAR_SAND_RISE_M, clearRise) : clearRise) : 0;
  const nearStrike = (m) => { const ex = pos.x - start.x, ey = pos.y - start.y; return ex * ex + ey * ey < m * m; };
  // v3:gadgets this shot's run through the course's gadgets (null: none, or a putt, and
  // then none of the gadget lines below runs)
  const gad = opts.gadgets && !isPutt && typeof opts.gadgets.begin === 'function'
    ? opts.gadgets.begin({ events, start, speedMph: launch.speedMph, ghost: opts.gadgetGhost === true || opts.ignoreTrees === true, smash: opts.gadgetSmash === true })
    : null;
  // a gadget turned the ball onto a new heading: its spin is what the gadget left it
  const gadSpin = () => { omegaAxis = gad.spin.axis; omega *= gad.spin.keep; gad.spin = null; };
  // hard: off a face the ball keeps a little backspin about its new heading (the face scrubs the rest)
  const respinOff = (v) => {
    const vh = Math.hypot(v.x, v.y);
    if (vh > 1e-6) omegaAxis = { x: v.y / vh, y: -v.x / vh, z: 0 };
    omega *= HARD_SPIN_KEEP;
  };
  // a warp was taken: the ball is gone into the mouth for a moment, then it is at the exit
  const gadJump = () => {
    const j = gad.jump;
    // (a ball that flew into the mouth: its carry ends there, not where the exit throws it)
    if (!carryPos) { carryPos = { x: j.x, y: j.y }; carryZ = j.z; flightTime = t; }
    points.push({ t, x: j.x, y: j.y, z: j.z });
    t += j.delay;
    points.push({ t: t - 0.001, x: j.x, y: j.y, z: j.z });
    omega = j.omega; omegaAxis = j.axis;
    bounces = 0;
  };

  const dt = 0.002;
  const k1 = { x: 0, y: 0, z: 0 }, k2 = { x: 0, y: 0, z: 0 };
  const k3 = { x: 0, y: 0, z: 0 }, k4 = { x: 0, y: 0, z: 0 };
  let carryPos = null;
  let carryZ = startZ;
  let apex = 0;
  let flightTime = 0;
  let bounces = 0;
  let hardHits = 0;   // hard: contacts with hard faces this shot (HARD_MAX_HITS)
  let phase = isPutt ? 'roll' : 'air';
  let sampleAcc = 0;
  let lowSpeedT = 0;
  let slowT = 0;      // how long the ball has been slower than SETTLE_V (the rest rule)
  let runDir = null, turned = false;   // a slick ball's run out: the way it set off rolling, and whether it has turned back (ARCADE_RUN_V)
  let holed = false;
  // out of bounds past the edge of the elevation grid: nothing out there is the course, and a
  // ball that comes down there is gone (the game drops it back where it left)
  const offGrid = typeof terrain.contains === 'function' ? (x, y) => !terrain.contains(x, y) : () => false;
  // and one that has been on the ground out of bounds for OB_GONE_S on end (rolling and
  // bouncing about the hills out there) is gone too: it is out of bounds wherever it stops
  let obSince = -1;
  const goneOb = (surf) => {
    if (surf !== 'ob') { obSince = -1; return false; }
    if (obSince < 0) obSince = t;
    return t - obSince > OB_GONE_S;
  };

  points.push({ t, x: pos.x, y: pos.y, z: pos.z });

  sim:
  while (t < SIM_CAP_S - 1e-9) {
    // the rest rule (SETTLE_V, SETTLE_T): slow for long enough, and it is at rest where it is
    if (Math.hypot(vel.x, vel.y, phase === 'air' ? vel.z : 0) < SETTLE_V) {
      slowT += dt;
      if (slowT >= SETTLE_T && (phase !== 'air' || pos.z <= groundAt(pos.x, pos.y, pos.z) + 0.05)) {
        if (phase === 'air') pos.z = Math.max(pos.z, groundAt(pos.x, pos.y, pos.z));
        break;
      }
    } else slowT = 0;
    t += dt;

    if (phase === 'air') {
      // Classic RK4 on (pos, vel). Acceleration depends only on velocity
      // (uniform wind, launch-fixed spin axis), and omega is held over the step
      // then decayed, exactly as OpenFlight does.
      const vx = vel.x, vy = vel.y, vz = vel.z, h = dt / 2;
      const px = pos.x, py = pos.y, pz = pos.z;   // step start, for tree sweeps
      airAccel(vx, vy, vz, wind, omega, omegaAxis, kqD, kqL, grav, k1);
      airAccel(vx + h * k1.x, vy + h * k1.y, vz + h * k1.z, wind, omega, omegaAxis, kqD, kqL, grav, k2);
      airAccel(vx + h * k2.x, vy + h * k2.y, vz + h * k2.z, wind, omega, omegaAxis, kqD, kqL, grav, k3);
      airAccel(vx + dt * k3.x, vy + dt * k3.y, vz + dt * k3.z, wind, omega, omegaAxis, kqD, kqL, grav, k4);
      // position: dt/6 * (v + 2(v + h*k1) + 2(v + h*k2) + (v + dt*k3))
      pos.x += dt * (vx + dt * (k1.x + k2.x + k3.x) / 6);
      pos.y += dt * (vy + dt * (k1.y + k2.y + k3.y) / 6);
      pos.z += dt * (vz + dt * (k1.z + k2.z + k3.z) / 6);
      vel.x += dt * (k1.x + 2 * k2.x + 2 * k3.x + k4.x) / 6;
      vel.y += dt * (k1.y + 2 * k2.y + 2 * k3.y + k4.y) / 6;
      vel.z += dt * (k1.z + 2 * k2.z + 2 * k3.z + k4.z) / 6;
      omega *= Math.exp(-SPIN_DECAY_RATE * dt);
      if (homing > 0 && t > HOMING_DELAY_S) {
        const gain = homing * Math.min(1, (t - HOMING_DELAY_S) / HOMING_RAMP_S);
        // a Homing ball: a real sideways force, toward the aim line it was hit along
        const err = (pos.x - start.x) * aimDir.y - (pos.y - start.y) * aimDir.x;   // m right of the line
        const rate = vel.x * aimDir.y - vel.y * aimDir.x;
        const a = Math.max(-HOMING_MAX_ACCEL, Math.min(HOMING_MAX_ACCEL, -(HOMING_KP * err + HOMING_KD * rate) * gain));
        vel.x += aimDir.y * a * dt;
        vel.y -= aimDir.x * a * dt;
      }
      if (trees) {
        const hit = trees.air(px, py, pz, pos, vel);
        if (hit) {
          omega *= hit.spin;
          // v2:playability soft trees: a brush through the leaves is a 'leaves' event, not a tree hit
          events.push({ type: hit.part === 'leaves' ? 'leaves' : 'tree', t, x: pos.x, y: pos.y, z: pos.z, part: hit.part });
          points.push({ t, x: pos.x, y: pos.y, z: pos.z });   // keep the deflection crisp
          sampleAcc = 0;
        }
      }
      if (gad) {   // v3:gadgets a ring, a fan, a geyser, a bumper, a wall, a warp, coins
        const hit = gad.air(px, py, pz, pos, vel, t, dt);
        if (hit) {
          if (gad.spin) gadSpin();
          if (hit === 2) gadJump();
          points.push({ t, x: pos.x, y: pos.y, z: pos.z });   // keep the turn crisp
          sampleAcc = 0;
        }
      }
      if (pos.z - startZ > apex) apex = pos.z - startZ;

      if (ceilAt && vel.z > 0) {
        // hard: up into the underside of a bridge's deck from under it: off it, back down
        const c = ceilAt(pos.x, pos.y, pz);
        if (pos.z >= c) {
          let surf = surfAt(pos.x, pos.y, Infinity), sp = surfaces[surf];
          if (!(sp && sp.hard)) { const so = solidOf(pos.x, pos.y, Infinity); if (so && surfaces[so.material]) { surf = so.material; sp = surfaces[surf]; } }
          if (sp && sp.hard) {
            const n = { x: 0, y: 0, z: -1 }, vDotN = -vel.z;
            pos.z = c - HARD_GAP_M;
            hardHits++;
            events.push(hardEvent(t, pos, surf, -vDotN, true, terrain));
            vel = hardRebound(vel, n, vDotN, sp, hardHits, 1, 1);
            respinOff(vel);
            points.push({ t, x: pos.x, y: pos.y, z: pos.z });
            sampleAcc = 0;
            continue;
          }
        }
      }
      const ground = groundAt(pos.x, pos.y, pos.z);
      // (never a set piece: an obelisk's or a wall's face is not a brow, and the ball is never
      // lifted up it; it comes off it below)
      if (clearLeft > 0 && vel.z > 0 && pos.z <= ground && nearStrike(clearM) && !solidOf(pos.x, pos.y, pos.z)) {
        // v2:playability the ground rose into a ball that is still climbing: it passes under
        // the ball (the ball is carried over it, its velocity untouched) while there is
        // rise left to forgive; past that it is a wall, and the contact below is as ever
        const lift = ground + CLEAR_GAP_M - pos.z;
        if (lift <= clearLeft) {
          clearLeft -= lift;
          pos.z += lift;
          if (pos.z - startZ > apex) apex = pos.z - startZ;
        } else clearLeft = 0;
      }
      if (pos.z <= ground) {
        // hard: into a hard face (a cliff, a wall, a roof): where the step met it, at the
        // height the ball was when it met it, not the ground under the end of the step (which,
        // in a wall, is its top). Turf is as ever.
        let zc = null;   // the ball's own height where it met a hard face (null: turf)
        const sHard = surfaces[surfAt(pos.x, pos.y, pos.z)];
        // a set piece out of bounds plays as out of bounds, but it is still a solid thing: a wall
        // of it is met as a wall (its own material), never climbed
        const solidHit = solidOf(pos.x, pos.y, pos.z);
        if ((sHard && sHard.hard) || solidHit) {
          if (pz >= groundAt(px, py, pz) - 1e-6) {
            let lo = 0, hi = 1;
            for (let k = 0; k < 22; k++) {
              const m = (lo + hi) / 2;
              const qx = px + (pos.x - px) * m, qy = py + (pos.y - py) * m, qz = pz + (pos.z - pz) * m;
              if (qz > groundAt(qx, qy, qz)) lo = m; else hi = m;
            }
            zc = pz + (pos.z - pz) * hi;
            pos.x = px + (pos.x - px) * hi; pos.y = py + (pos.y - py) * hi;
          } else {
            // (the step began in the ground: the contact is where it began)
            zc = pz; pos.x = px; pos.y = py;
          }
        }
        const zq = zc != null ? zc : pos.z;
        pos.z = groundAt(pos.x, pos.y, zq);
        const g = slopeAt(pos.x, pos.y, zq);
        const nl = Math.hypot(g.dx, g.dy, 1);
        const n = { x: -g.dx / nl, y: -g.dy / nl, z: 1 / nl };
        // a hard wall: the ball stays at the height it met it (it is never lifted up the face)
        if (zc != null && n.z < HARD_WALL_NZ) pos.z = zc;
        const vDotN = vel.x * n.x + vel.y * n.y + vel.z * n.z;
        if (vDotN >= 0) {   // skimming away (off a hard wall: at the height it met it, just off its face)
          if (zc != null && n.z < HARD_WALL_NZ) offFace(pos, n, groundAt);
          else pos.z = (zc != null ? groundAt(pos.x, pos.y, zc) : ground) + 0.001;
          continue;
        }

        const surf = surfAt(pos.x, pos.y, zq);
        if (!carryPos) { carryPos = { x: pos.x, y: pos.y }; carryZ = pos.z; flightTime = t; }
        if ((surf === 'ob' && offGrid(pos.x, pos.y)) || goneOb(surf)) break;   // out of bounds beyond the course, or for good: gone
        if (surf === 'water') {
          const over = Math.hypot(vel.x, vel.y);
          if (skipsLeft > 0 && over >= SKIP_MIN_SPEED && Math.atan2(-vel.z, over) * 180 / Math.PI <= skipMaxDeg) {
            // a Skipper comes in flat enough: off the water like a stone, and on
            skipsLeft--;
            events.push({ type: 'skip', x: pos.x, y: pos.y });
            vel.x *= SKIP_KEEP; vel.y *= SKIP_KEEP;
            vel.z = Math.max(-vel.z * SKIP_REBOUND, SKIP_MIN_UP);
            pos.z = ground + 0.001;
            points.push({ t, x: pos.x, y: pos.y, z: pos.z });   // keep the skip crisp
            sampleAcc = 0;
            continue;
          }
          events.push({ type: 'water', x: pos.x, y: pos.y });
          break;
        }
        // v2:playability a ball struck out of sand skips out of it: that sand plays as rough
        let sp = (sandEscape && surf === 'bunker' && nearStrike(clearAsk) ? surfaces.rough : surfaces[surf]) || surfaces.rough;
        if (!sp.hard && zc != null && n.z < HARD_WALL_NZ && solidHit && surfaces[solidHit.material]) {
          // hard: the wall of a set piece out of bounds: off it like any wall (where the ball
          // then comes down is out of bounds, and the rules see to that)
          bounces++; hardHits++;
          events.push(hardEvent(t, pos, solidHit.material, -vDotN, true, terrain));
          if (opts.carryOnly) break;
          vel = hardRebound(vel, n, vDotN, surfaces[solidHit.material], hardHits, 1, 1);
          offFace(pos, n, groundAt);
          respinOff(vel);
          points.push({ t, x: pos.x, y: pos.y, z: pos.z });
          sampleAcc = 0;
          continue;
        }
        bounces++;
        if (sp.hard) {
          // hard: what it hit, for the page (a crack and chips), the callouts and the rivals
          hardHits++;
          events.push(hardEvent(t, pos, surf, -vDotN, n.z < HARD_WALL_NZ, terrain));
        } else events.push({ type: 'bounce', x: pos.x, y: pos.y, surface: surf });
        if (opts.carryOnly) break;
        if (sp.hard && n.z < HARD_WALL_NZ) {
          // hard: off a wall or a rock face, in either ground model: turned about the face's
          // normal with the material's restitution (the wall's own: an arcade ball's bounce
          // and keep scales are how it meets the ground, not how a wall throws it back), never
          // rolled up it
          vel = hardRebound(vel, n, vDotN, sp, hardHits, 1, 1);
          offFace(pos, n, groundAt);
          respinOff(vel);
          points.push({ t, x: pos.x, y: pos.y, z: pos.z });   // keep the rebound crisp
          sampleAcc = 0;
          continue;
        }
        if (gad) {   // v3:gadgets a pad, a geyser, a warp mouth, mud, a multiplier ring; ice changes the bounce
          const hit = gad.land(pos, vel, t);
          if (gad.spin) gadSpin();
          if (hit === 1 || hit === 2) {          // thrown back into the air, or fired from a warp's exit
            if (hit === 2) gadJump(); else { pos.z = ground + 0.02; bounces = 0; }
            points.push({ t, x: pos.x, y: pos.y, z: pos.z });
            sampleAcc = 0;
            continue;
          }
          if (hit === 3) { vel = { x: 0, y: 0, z: 0 }; phase = 'roll'; continue; }   // mud: it stops where it lands
          sp = gad.turf(pos.x, pos.y, sp);
        }
        if (spinTurf) {
          // v4:ground the spin model's bounce, in place of the table bounce below
          const b = groundSpin.land(vel, n, omega, omegaAxis, spinTurf.get(sp) || groundSpin.plate(sp), {
            bounceScale, keepScale, bounces, ripKeep: RIP_KEEP,
            ripMax: ripBackM > 0 && bounces === 1 && surf !== 'bunker' ? Math.sqrt(2 * sp.roll * rollScale * ripBackM) : 0,
          });
          vel = b.vel; omega = b.omega; omegaAxis = b.axis;
          if (b.roll) phase = 'roll';
          points.push({ t, x: pos.x, y: pos.y, z: pos.z });   // keep the bounce crisp
          sampleAcc = 0;
          continue;
        }

        // split velocity into normal + tangential parts
        const vn = { x: n.x * vDotN, y: n.y * vDotN, z: n.z * vDotN };
        const vt = { x: vel.x - vn.x, y: vel.y - vn.y, z: vel.z - vn.z };
        const bite = sp.spinBite * Math.min(1, omega / 900);
        let keep = sp.keep * (1 - 0.8 * bite);
        if (surf === 'green' && bite > 0.55 && bounces <= 2) keep = turf.zip; // zip back
        keep *= keepScale;
        const reboundV = -vDotN * sp.e * bounceScale;
        omega *= 0.55;

        const along = ripBackM > 0 && bounces === 1 && surf !== 'bunker' ? Math.hypot(vt.x, vt.y) : 0;
        if (along > 1e-6) {
          // a Yo-Yo: the first landing bites and the ball comes straight back along the ground
          const back = Math.min(along * RIP_KEEP, Math.sqrt(2 * sp.roll * rollScale * ripBackM));
          vel = { x: -vt.x / along * back, y: -vt.y / along * back, z: 0 };
          phase = 'roll';
        } else if (reboundV < 0.7 || bounces >= 6) {
          vel = { x: vt.x * keep, y: vt.y * keep, z: 0 };
          phase = 'roll';
        } else {
          vel = {
            x: vt.x * keep + n.x * reboundV,
            y: vt.y * keep + n.y * reboundV,
            z: vt.z * keep + n.z * reboundV,
          };
        }
      }
    } else { // roll — 2D velocity glued to the terrain surface
      const v = Math.hypot(vel.x, vel.y);
      const surf = surfAt(pos.x, pos.y, pos.z + 0.05);
      if (surf === 'water') { events.push({ type: 'water', x: pos.x, y: pos.y }); break; }
      if ((surf === 'ob' && offGrid(pos.x, pos.y)) || goneOb(surf)) break;   // rolled out of bounds beyond the course, or for good: gone
      let sp = (sandEscape && surf === 'bunker' && nearStrike(clearAsk) ? surfaces.rough : surfaces[surf]) || surfaces.rough;   // v2:playability
      if (gad) sp = gad.turf(pos.x, pos.y, sp);   // v3:gadgets ice, mud
      const push = gad ? gad.drive(pos, vel) : null;   // v3:gadgets a speed strip, a fan, a funnel: m/s^2 on the ball
      // (ARCADE_RUN_V) a slick ball keeps its low resistance on its run out only: slower than
      // that, or once it has turned back on itself, the ground's own resistance holds it
      if (rollScale < 1 && v > 1e-6) {
        if (!runDir) runDir = { x: vel.x / v, y: vel.y / v };
        else if (vel.x * runDir.x + vel.y * runDir.y < 0) turned = true;
      }
      const rollK = sp.roll * (rollScale < 1 && (v < ARCADE_RUN_V || turned) ? 1 : rollScale);
      const g = slopeAt(pos.x, pos.y, pos.z + 0.05);
      const gmag = Math.hypot(g.dx, g.dy);
      const gx = gmag > 1 ? g.dx / gmag : g.dx;   // clamp slope to 45 deg
      const gy = gmag > 1 ? g.dy / gmag : g.dy;

      if (gmag > HARD_WALL_RISE && v < 1 && !holed) {
        // a face too steep to roll on, or to rest on (steeper than 60 degrees: whatever its
        // resistance, a ball does not cling to it): it falls from it, down to its foot. (Only a
        // slow ball: one running into a wall comes off it, below.)
        phase = 'air';
        vel.z = 0;
        points.push({ t, x: pos.x, y: pos.y, z: pos.z });
        sampleAcc = 0;
        continue;
      }
      if (v < V_STOP) {
        lowSpeedT += dt;
        // static friction holds, or the ball has dithered long enough
        if (ROLL_INERTIA * G * Math.min(gmag, 1) + (push ? Math.hypot(push.x, push.y) : 0) <= rollK || lowSpeedT > 0.5) break;
      } else {
        lowSpeedT = 0;
      }

      let ax = -ROLL_INERTIA * G * gx;
      let ay = -ROLL_INERTIA * G * gy;
      if (v > 1e-6) {
        ax -= rollK * vel.x / v;
        ay -= rollK * vel.y / v;
      }
      if (push) { ax += push.x; ay += push.y; }   // v3:gadgets
      vel.x += ax * dt; vel.y += ay * dt;
      // friction can't reverse direction within a step
      if ((vel.x * (vel.x - ax * dt) + vel.y * (vel.y - ay * dt)) < 0 && gmag < 0.02) {
        vel.x = 0; vel.y = 0;
      }
      const rx = pos.x, ry = pos.y, rz = pos.z;
      pos.x += vel.x * dt; pos.y += vel.y * dt;
      const hit = trees && trees.roll(rx, ry, pos, vel);   // off a trunk, into a fir's skirt
      pos.z = groundAt(pos.x, pos.y, rz + 0.05);
      // hard: a rolling ball runs into a wall (it comes off it, from where it was: never up
      // it) or off an edge (it falls)
      const run = Math.hypot(pos.x - rx, pos.y - ry);
      if (run > 1e-9 && (pos.z - rz) > HARD_WALL_RISE * run) {
        let swName = surfAt(pos.x, pos.y, rz + 0.05), sw = surfaces[swName];
        if (!(sw && sw.hard)) {   // (a set piece out of bounds is a wall all the same)
          const so = solidOf(pos.x, pos.y, rz + 0.05);
          if (so && surfaces[so.material]) { swName = so.material; sw = surfaces[swName]; }
        }
        if (sw && sw.hard) {
          const gw = slopeAt(pos.x, pos.y, rz + 0.05), gl = Math.hypot(gw.dx, gw.dy) || 1;
          const nw = { x: -gw.dx / gl, y: -gw.dy / gl, z: 0 };
          const vIn = vel.x * nw.x + vel.y * nw.y;
          pos.x = rx; pos.y = ry; pos.z = rz;
          if (vIn < 0) {
            hardHits++;
            events.push(hardEvent(t, { x: rx + vel.x * dt, y: ry + vel.y * dt, z: rz }, swName, -vIn, true, terrain));
            vel = hardRebound(vel, nw, vIn, sw, hardHits, 1, 1);   // (the wall's own restitution, as in flight)
            vel.z = 0;
            points.push({ t, x: pos.x, y: pos.y, z: pos.z });
            sampleAcc = 0;
          } else {
            // (a corner the slope does not face it from: back the way it came)
            vel = { x: -vel.x * sw.e, y: -vel.y * sw.e, z: 0 };
          }
        }
      } else if (run > 1e-9 && (rz - pos.z) > HARD_EDGE_DROP * run && (sp.hard || (surfaces[surfAt(pos.x, pos.y, pos.z + 0.05)] || {}).hard)) {
        // off the edge of a roof, a deck, a ledge: it falls from where it left
        pos.z = rz; vel.z = 0; phase = 'air';
        points.push({ t, x: pos.x, y: pos.y, z: pos.z });
        sampleAcc = 0;
        continue;
      }
      if (hit) {
        events.push({ type: 'tree', t, x: pos.x, y: pos.y, z: pos.z, part: hit.part });
        points.push({ t, x: pos.x, y: pos.y, z: pos.z });
        sampleAcc = 0;
      }
      if (gad) {   // v3:gadgets a pad, a geyser, a bumper, a wall, a warp, coins on the ground
        const hit = gad.roll(rx, ry, pos, vel, t);
        if (hit) {
          if (gad.spin) gadSpin();
          if (hit === 2) gadJump();
          else if (hit === 4) { pos.z += 0.02; bounces = 0; }
          if (hit !== 1) phase = 'air';   // thrown up, or fired from a warp's exit
          points.push({ t, x: pos.x, y: pos.y, z: pos.z });
          sampleAcc = 0;
          if (hit !== 1) continue;
        }
      }

      // cup capture
      if (opts.pin) {
        const dp = Math.hypot(opts.pin.x - pos.x, opts.pin.y - pos.y);
        if (dp < cupRadius && Math.hypot(vel.x, vel.y) < cupMaxSpeed) {
          holed = true;
          events.push({ type: 'holed', x: pos.x, y: pos.y });
          pos.x = opts.pin.x; pos.y = opts.pin.y;
          break;
        }
      }
    }

    sampleAcc += dt;
    if (sampleAcc >= 0.02) {
      sampleAcc = 0;
      points.push({ t, x: pos.x, y: pos.y, z: pos.z });
    }
  }
  // where it came to rest (once: a point already written at this time is replaced, so no two
  // points share a time)
  const lastPt = points[points.length - 1];
  if (lastPt.t >= t - 1e-9 && points.length > 1) points[points.length - 1] = { t: lastPt.t, x: pos.x, y: pos.y, z: pos.z };
  else points.push({ t, x: pos.x, y: pos.y, z: pos.z });

  if (!carryPos) { carryPos = { x: pos.x, y: pos.y }; carryZ = pos.z; flightTime = t; }

  const dx = pos.x - start.x, dy = pos.y - start.y;
  const cdx = carryPos.x - start.x, cdy = carryPos.y - start.y;
  const offline = dx * -aimDir.y + dy * aimDir.x;   // + = left, flipped below

  return {
    points,
    carryYd: Math.hypot(cdx, cdy) / YD,
    totalYd: Math.hypot(dx, dy) / YD,
    offlineYd: -offline / YD,                       // + = right of aim line
    apexFt: apex * 3.28084,
    flightTime,
    end: { x: pos.x, y: pos.y },
    endZ: pos.z,
    endSurface: surfAt(pos.x, pos.y, pos.z + 0.05),
    events,
    isPutt,
    holed,
    startZ,
    land: { x: carryPos.x, y: carryPos.y, z: carryZ }, // first ground contact (putts: the end)
    windMps,                                        // the wind this ball flew in, gust included
    gustMps,                                        // its gust: + stronger, - weaker than steady
    ...(gad ? { gadgets: gad.hits } : {}),          // v3:gadgets every gadget contact, in order (only on a course with gadgets)
  };
}

module.exports = { simulateShot, groundModel, SURFACES, MPH, YD, RHO, STIMP_STD, FIRMNESS_STD, SIM_CAP_S, SIM_PATH_MAX_S, SETTLE_V, SETTLE_T, ARCADE_RUN_V };
