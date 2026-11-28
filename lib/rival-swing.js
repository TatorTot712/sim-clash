'use strict';
// v5:rival A rival's swing (docs/rival.md): its bag, and one swing of it as launch numbers.
// Pure. The numbers a rival produces here are what a launch monitor would send for a
// player: they go to Game.handleShot like any other ball, and the game does the rest.
//
//   seeded(seed)              a repeatable random source (the same seed, the same match)
//   bagOf(rival)              the clubs: a full swing of each as launch conditions
//   nominal(bag, club, power) the swing it means to make
//   draw(random)              one swing's errors, as plain numbers (so a planner can reuse
//                             the same errors for every plan it compares)
//   swing(rival, shot, e)     the swing it actually makes: the nominal one with its scatter,
//                             or a real mishit (a top, a fat one, a shank)
//   putt(rival, ideal, e)     a putt: the pace and the start line with their own scatter

const { CLUB_FULL } = require('./game');

const CLUBS = Object.freeze(['DR', 'W3', 'H3', 'I4', 'I5', 'I6', 'I7', 'I8', 'I9', 'PW', 'SW', 'LW']);
const CLUB_WORDS = Object.freeze({
  DR: 'DRIVER', W3: '3 WOOD', H3: 'HYBRID', I4: '4 IRON', I5: '5 IRON', I6: '6 IRON', I7: '7 IRON', I8: '8 IRON', I9: '9 IRON',
  PW: 'PITCHING WEDGE', SW: 'SAND WEDGE', LW: 'LOB WEDGE', PT: 'PUTTER',
});
const BASE_DRIVER_MPH = CLUB_FULL.DR.speedMph;
const PUTT_TARGET = 1.08;      // an assisted putt is struck for a little past the right pace (the window is 0.85 to 1.4)
const FOG_SPEED = 1.6;         // under a Fog trick (no yardages) the ball speed scatters this much more

// mulberry32: small, fast, repeatable. seed: a number or a string.
function seeded(seed) {
  let a = 0;
  const s = String(seed == null ? 1 : seed);
  for (let i = 0; i < s.length; i++) a = (Math.imul(a, 31) + s.charCodeAt(i)) >>> 0;
  if (typeof seed === 'number' && Number.isFinite(seed)) a = (seed >>> 0) ^ 0x9e3779b9;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// a standard normal from a uniform source (Box-Muller, one value per call)
function gauss(random) {
  let u = 0;
  while (u <= 1e-12) u = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

// The bag: every club's full swing. The game's own typical bag (lib/game.js CLUB_FULL, a
// 152 mph driver) scaled to this rival's driver: slower players lose speed through the
// whole bag, launch a little higher and spin it a little less.
function bagOf(rival) {
  const k = rival.swing.driverMph / BASE_DRIVER_MPH;
  const bag = {};
  for (const key of CLUBS) {
    const c = CLUB_FULL[key];
    bag[key] = {
      key,
      speedMph: +(c.speedMph * k).toFixed(1),
      vla: +(c.vla + Math.max(-2, Math.min(4, (1 - k) * 6))).toFixed(1),
      totalSpin: Math.round(c.spin * (0.6 + 0.4 * k)),
    };
  }
  return bag;
}

// The swing a rival means to make: a club at a share of its full speed (power 0.08 to 1).
// A partial swing launches a touch higher and spins less.
function nominal(bag, club, power = 1) {
  const c = bag[club] || bag.I7;
  const p = Math.max(0.08, Math.min(1, +power || 1));
  return {
    speedMph: c.speedMph * p,
    vla: Math.min(45, c.vla + (1 - p) * 4),
    hla: 0,
    totalSpin: c.totalSpin * (0.45 + 0.55 * p),
    spinAxis: 0,
  };
}

// One swing's errors: four standard normals (speed, direction, spin axis, launch angle)
// and three uniforms (is it a mishit, which kind, how bad).
function draw(random) {
  return { zs: gauss(random), zd: gauss(random), za: gauss(random), zv: gauss(random), um: random(), uk: random(), ub: random() };
}

/**
 * The swing a rival makes.
 * @param {object} rival  lib/rivals.js
 * @param {object} shot   { launch: nominal(...), chip: a partial swing from close in, fog: under a Fog trick }
 * @param {object} e      draw(random)
 * @param {number} self   1: its real scatter (the swing that is played). Less: the scatter it
 *                        believes it has (a planner's imagined swing); mishits shrink with it.
 * @returns {{ launch, mishit: null | 'top' | 'fat' | 'shank' }}
 */
function swing(rival, shot, e, self = 1) {
  const s = rival.swing, n = shot.launch;
  const k = Math.max(0, Math.min(1, self));
  const speedSd = s.speedSd * (shot.fog ? FOG_SPEED : 1) * (shot.chip ? 1.5 : 1);
  let speedMph = n.speedMph * Math.max(0.3, 1 + speedSd * k * e.zs);
  let vla = Math.max(0, n.vla + s.vlaSd * k * e.zv);
  let hla = s.dirSd * k * e.zd;
  let spinAxis = s.axisSd * k * e.za;
  let totalSpin = n.totalSpin * Math.max(0.5, 1 + 0.12 * k * e.zv);
  let mishit = null;
  if (e.um < s.mishit * k * (shot.chip ? 0.5 : 1)) {
    const bad = 0.5 + 0.5 * e.ub;   // 0.5 (a bad one) to 1 (a mild one)
    if (e.uk < 0.4) {               // a top: fast enough, no height, no spin
      mishit = 'top';
      speedMph = n.speedMph * (0.5 + 0.3 * bad);
      vla = 1 + 4 * e.ub;
      totalSpin = 1200 + 800 * e.ub;
    } else if (e.uk < 0.8) {        // fat: the ground first
      mishit = 'fat';
      speedMph = n.speedMph * (0.4 + 0.4 * bad);
      vla = n.vla + 3;
      totalSpin = n.totalSpin * 0.8;
    } else {                        // a shank: off the hosel, well right or left
      mishit = 'shank';
      const side = e.zd < 0 ? -1 : 1;
      speedMph = n.speedMph * (0.6 + 0.2 * bad);
      hla = side * (16 + 14 * (1 - e.ub));
      spinAxis = side * (8 + 8 * (1 - e.ub));
    }
  }
  return {
    launch: {
      speedMph: Math.max(1, Math.min(240, speedMph)), vla: Math.max(0, Math.min(55, vla)),
      hla: Math.max(-44, Math.min(44, hla)), totalSpin: Math.max(300, Math.min(14000, totalSpin)),
      spinAxis: Math.max(-60, Math.min(60, spinAxis)),
    },
    mishit,
  };
}

/**
 * A putt. `ideal` is lib/putt-assist.js solvePutt (the pace that dies just past the cup,
 * and the read). assisted: the putting assist judges the stroke against the game's aim, so
 * the rival putts along it and the start line error is all there is; not assisted: the
 * rival has aimed along the read itself (the caller sets the aim) and strikes the right pace.
 * Longer putts are harder to pace.
 */
function putt(rival, ideal, e, { assisted = true, self = 1 } = {}) {
  const s = rival.swing;
  const k = Math.max(0, Math.min(1, self));
  const grow = 1 + Math.min(1, (ideal.distM || 0) / 30);
  const pace = (assisted ? PUTT_TARGET : 1) * Math.max(0.3, 1 + s.puttPace * grow * k * e.zs);
  return {
    launch: { speedMph: Math.max(0.5, ideal.speedMph * pace), vla: 0, hla: Math.max(-30, Math.min(30, s.puttLine * k * e.zd)), totalSpin: 0, spinAxis: 0 },
    mishit: null,
  };
}

// The launch as the message a launch monitor sends (Open Connect's BallData).
const ballData = (l) => ({ Speed: +l.speedMph.toFixed(1), VLA: +l.vla.toFixed(1), HLA: +l.hla.toFixed(1), TotalSpin: Math.round(l.totalSpin), SpinAxis: +l.spinAxis.toFixed(1) });

module.exports = { CLUBS, CLUB_WORDS, PUTT_TARGET, seeded, gauss, bagOf, nominal, draw, swing, putt, ballData };
