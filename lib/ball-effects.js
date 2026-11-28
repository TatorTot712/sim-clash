'use strict';
// v5:clarity What each power-up ball and trick does to YOUR shot, in one line a player reads
// at a glance from the hitting mat, in relative terms ("2X TO 2.5X YOUR DRIVE", "STOPS
// WHERE IT LANDS"), never in absolute yardages: a player knows how far they hit it.
//
//   EFFECTS            id -> { text, dist, claims }: the line (capitals; `{d}` where a
//                      distance goes), the distance it names ({ yd, m }: the same simulated
//                      figure rounded to a friendly number in each system, or null), and the
//                      claims the line makes, each tied to a measurement below
//   effectOf(id)       { effect, effectDist } for the catalogue (lib/arcade.js catalogue())
//   effectText(id, units)   the finished line: 'yd' (default) or 'metric'
//   REFERENCE_SWINGS   the swings every figure is measured on: six drivers from 80 to 175 mph
//                      of ball speed, a 7-iron and a pitching wedge, on a flat fairway in
//                      still, standard air
//   GROUND_MODELS      'table' (the default bounces) and 'spin' (SIMCLASH_GROUND=spin)
//   measure(id, ground)    the ball's (or the trick's) own figures from simulateShot, played
//                      the way the game plays it (modifiersFor: the launch change and the
//                      physics), in that ground model
//   checkEffect(id, ground)  every claim of the line against measure(id, ground): [{ what,
//                      shows, value, measured, tol, ok }]. test/ball-effects.test.js fails, in
//                      either ground model, when a line no longer says what the simulation gives.
//
// The numbers in a line are written by hand, rounded to something friendly (2X, 1.5X, 25%,
// 20 yards), and held to the simulation by a tolerance: a multiplier within 0.25, a
// percentage within 5 points, a distance within 15 %. A line must be true for EVERY
// reference swing, a gentle 80 mph drive as much as a 175 mph one: where one number cannot
// be, the line gives a range ("2X TO 2.5X") or drops the number. Change a ball's physics
// and its line fails the test until it is rewritten.
//
// Distances: a line never carries a unit in its stored text. `{d}` stands for the distance
// and `dist` holds its number for each system, so a screen writes yards or metres
// (public/arcade/ball-effects.mjs effectLine, which follows public/units.mjs).

const { simulateShot, MPH, YD } = require('./physics');

// ---------- the lines ----------
// A claim: { what: a key of measure(id), value: the number the line shows, tol, shows: the
// text of it in the line (checked to be there), each: how far any ONE reference swing may
// sit from the value (default 2 x tol; false: not checked) }. kind 'max' / 'min': the
// measurement must not exceed / fall below it. kind 'range': { what: a per-swing series
// (SERIES below), range: [lo, hi], tol, tight }: every swing within [lo - tol, hi + tol],
// and with tight the lowest and the highest of them reach each end within tol (so
// "2X TO 2.5X" is no wider than true).
const X = 0.25, PCT = 5, DIST = 0.15;
const EFFECTS = Object.freeze({
  rocket: {
    // 2.5X on a gentle 80 mph drive, 1.9X on a 175 mph one (it was "ABOUT 2X": true only
    // from about 130 mph up)
    text: '2X TO 2.5X YOUR DRIVE. A SLICE GROWS TOO',
    claims: [
      { what: 'driveTotalX', range: [2, 2.5], tol: 0.2, tight: true, shows: '2X TO 2.5X' },
      { what: 'missX', min: 2 },                          // "a slice grows too": it finishes at least twice as far off line
    ],
  },
  sticky: {
    text: 'STOPS WHERE IT LANDS',
    claims: [{ what: 'rollYd', max: 1 }, { what: 'carryX', value: 1, tol: 0.001 }],
  },
  magnet: {
    text: 'A ROLLING BALL DROPS IN FROM {d} AWAY',
    dist: { yd: 3, m: 2.5 },
    claims: [{ what: 'cupReachM', dist: true, tol: DIST }],
  },
  windcutter: {
    text: 'IGNORES ALL WIND, EVEN A GUST',
    claims: [{ what: 'windDriftYd', max: 0.01 }, { what: 'windCarryLossYd', max: 0.01 }, { what: 'gustYd', max: 0.01 }],
  },
  laser: {
    text: 'TAKES 85% OFF YOUR SLICE OR HOOK',
    claims: [{ what: 'missCutPct', value: 85, tol: PCT, shows: '85%' }, { what: 'carryX', value: 1, tol: 0.001 }],
  },
  moonball: {
    // it was "ABOUT 10% SHORTER": 16% LONGER on an 80 mph drive, 15% shorter with a 7-iron
    text: 'FLIES 2X TO 3X HIGHER, ABOUT AS FAR',
    claims: [
      { what: 'apexX', range: [2, 3], tol: X, tight: true, shows: '2X TO 3X' },
      { what: 'totalX', range: [0.8, 1.2], tol: 0, shows: 'ABOUT AS FAR' },   // within a fifth, every swing
    ],
  },
  bouncy: {
    // 17% on a gentle drive, 9% with an iron on the table bounces; 2 to 6% in the spin
    // model (it was "ABOUT 10%")
    text: 'BOUNCES ON: UP TO 15% FARTHER',
    claims: [
      // "up to 15%": every swing goes farther, and none by more than 15% (+ the 5 point tolerance)
      { what: 'totalPctEach', range: [0.5, 15 + PCT], tol: 0, shows: 'UP TO 15%' },
      { what: 'carryX', value: 1, tol: 0.001 },
    ],
  },
  fireball: {
    // it was "ABOUT 1.5X YOUR DISTANCE": 2X on an 80 mph drive, and the roll (most of the
    // gain) depends on the ground. The carry does not: a third farther, every swing.
    text: 'FLIES A THIRD FARTHER, THEN A LONG ROLL',
    claims: [
      { what: 'carryX', range: [1.25, 1.42], tol: 0, shows: 'A THIRD FARTHER' },
      { what: 'rollXMin', min: 3 },                        // "a long roll": every swing rolls at least three times a plain ball's
    ],
  },
  ghost: {
    text: 'FLIES THROUGH TREES AND WALLS',
    claims: [{ what: 'treeHits', max: 0 }, { what: 'wallHits', max: 0 }, { what: 'plainTreeHits', min: 1 }, { what: 'plainWallHits', min: 1 }],
  },
  skipper: {
    text: 'SKIPS OFF WATER UP TO 5 TIMES, ABOUT {d} IN ALL',
    dist: { yd: 80, m: 70 },
    claims: [{ what: 'skips', value: 5, tol: 0, shows: '5 TIMES' }, { what: 'skipYd', dist: true, tol: DIST, each: 0.3 }],
  },
  yoyo: {
    text: 'ROLLS STRAIGHT BACK UP TO {d}',
    dist: { yd: 20, m: 18 },
    claims: [{ what: 'ripBackYd', dist: true, tol: 0.05 }, { what: 'carryX', value: 1, tol: 0.001 }],
  },
  homing: {
    // 75% on a gentle 80 mph drive, 97% on a fast one (it was "ABOUT 90%")
    text: 'STEERS BACK TO YOUR AIM: 75% TO 95% STRAIGHTER',
    claims: [{ what: 'missCutPctEach', range: [75, 95], tol: PCT, tight: true, shows: '75% TO 95%' }, { what: 'carryX', value: 1, tol: 0.02 }],
  },
  titan: {
    // 47% on a gentle drive, 26% on a 175 mph one or an iron (it was "ABOUT 30%")
    text: '25% TO 45% FARTHER AND IT CANNOT CURVE',
    claims: [{ what: 'totalPctEach', range: [25, 45], tol: PCT, tight: true, shows: '25% TO 45%' }, { what: 'curveYd', max: 0.01 }],
  },
  feather: {
    // 54% more carry on a gentle drive, 16% on a 175 mph one (it was "ABOUT 25%")
    text: 'FLOATS: 15% TO 50% MORE CARRY, THEN STOPS DEAD',
    claims: [{ what: 'carryPctEach', range: [15, 50], tol: PCT, tight: true, shows: '15% TO 50%' }, { what: 'rollYd', max: 1 }],
  },
  gold: {
    text: 'DOUBLE POINTS AND COINS. FLIES LIKE A NORMAL BALL',
    claims: [{ what: 'payout', value: 2, tol: 0 }, { what: 'carryX', value: 1, tol: 0 }, { what: 'totalX', value: 1, tol: 0 }],
  },
  gust: {
    // 13 yards off a gentle drive, 52 off a 175 mph one (it was "ABOUT 35 YARDS")
    text: 'BLOWS THEIR NEXT SHOT UP TO {d} SIDEWAYS',
    dist: { yd: 50, m: 45 },
    claims: [{ what: 'gustYdMax', dist: true, tol: DIST }],
  },
  'tiny-cup': {
    text: 'THEIR CUP IS 4X SMALLER FOR ONE SHOT',
    claims: [{ what: 'cupShrinkX', value: 4, tol: X, shows: '4X' }],
  },
  fog: {
    // no physics: the HUD hides the yardage readouts of the player it is cast on
    // (public/arcade/arcade.css #hud.arc-fog; the test reads that rule)
    text: 'HIDES THEIR DISTANCES FOR ONE SHOT',
    claims: [],
  },
});

function effectOf(id) {
  const e = EFFECTS[String(id)];
  return e ? { effect: e.text, effectDist: e.dist ? { ...e.dist } : null } : { effect: '', effectDist: null };
}

// The finished line. units: 'yd' (yards) or 'metric' (metres), as lib/settings.js names them.
function effectText(id, units = 'yd') {
  const e = EFFECTS[String(id)];
  if (!e) return '';
  const metric = units === 'metric';
  if (!e.dist) return e.text.replace('{d}', metric ? 'A FEW METRES' : 'A FEW YARDS');
  const n = metric ? e.dist.m : e.dist.yd;
  return e.text.replace('{d}', `${n} ${metric ? 'METRES' : 'YARDS'}`);
}

// ---------- the reference swings ----------
// Ball speed (mph), launch angle (deg) and backspin (rpm). The drivers span a slow swing to
// a fast one; the irons are the game's own full-shot presets (lib/game.js CLUB_FULL.I7, PW).
// v6: down to 80 mph, the swing most players make (the set used to start at 115, and the
// lines were wrong for everyone slower), and up to 175.
const REFERENCE_SWINGS = Object.freeze([
  Object.freeze({ id: 'driver-80', name: 'gentle driver', driver: true, speedMph: 80, vla: 16, totalSpin: 3400 }),
  Object.freeze({ id: 'driver-100', name: 'easy driver', driver: true, speedMph: 100, vla: 15, totalSpin: 3200 }),
  Object.freeze({ id: 'driver-slow', name: 'slow driver', driver: true, speedMph: 115, vla: 14.5, totalSpin: 3000 }),
  Object.freeze({ id: 'driver-medium', name: 'medium driver', driver: true, speedMph: 135, vla: 13.5, totalSpin: 2800 }),
  Object.freeze({ id: 'driver-fast', name: 'fast driver', driver: true, speedMph: 155, vla: 12.5, totalSpin: 2600 }),
  Object.freeze({ id: 'driver-175', name: 'long-drive driver', driver: true, speedMph: 175, vla: 11.5, totalSpin: 2400 }),
  Object.freeze({ id: 'iron', name: '7-iron', driver: false, speedMph: 111, vla: 19, totalSpin: 7000 }),
  Object.freeze({ id: 'wedge', name: 'pitching wedge', driver: false, speedMph: 91, vla: 25.5, totalSpin: 9300 }),
]);
// The ground models every figure is measured in: the table bounces (the default) and the
// opt-in spin model (SIMCLASH_GROUND=spin). A line must be true in both.
const GROUND_MODELS = Object.freeze({ table: Object.freeze({}), spin: Object.freeze({ groundModel: 'spin' }) });
let GROUND = GROUND_MODELS.table;   // the model measure() is working in (it is synchronous)
// the miss a straightening ball is measured on: pushed 3 degrees and slicing
const SLICE = Object.freeze({ hla: 3, spinAxis: 12 });
const FLAT = Object.freeze({ flat: true, h: () => 0, grad: () => ({ dx: 0, dy: 0 }) });
const fairway = () => 'fairway';
const green = () => 'green';
const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;

// The game's modifiers for a ball, or for a trick played against a plain ball (a Gust
// from the left: the side is random in play and the push is the same either way).
function modsFor(id) {
  const A = require('./arcade');   // lazily: lib/arcade.js requires this file for its catalogue
  const p = A.POWERUPS.find((x) => x.id === id) || null;
  if (p && p.kind === 'trick') return A.modifiersFor(null, null, { curses: [id], random: () => 0.9 });
  return A.modifiersFor(p ? id : null);
}

function fly(mods, swing, { miss = null, surface = fairway, opts = {} } = {}) {
  const launch = mods.launch({ speedMph: swing.speedMph, vla: swing.vla, totalSpin: swing.totalSpin, hla: 0, spinAxis: 0, ...(miss || {}) }, { putt: false });
  return simulateShot(launch, { x: 0, y: 0 }, 0, surface, { ...GROUND, ...mods.physics, ...opts });
}

// How far to the side of the cup a ball rolling slowly past it still drops (metres).
function cupReachM(mods) {
  const holed = (off) => simulateShot({ speedMph: 4.1, vla: 0, hla: 0, totalSpin: 0, spinAxis: 0 }, { x: 0, y: 0 }, 0, green,
    { ...GROUND, ...mods.physics, pin: { x: off, y: 2 }, putt: true }).holed;
  if (!holed(0)) return 0;
  let lo = 0, hi = 6;
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (holed(mid)) lo = mid; else hi = mid; }
  return lo;
}

// A line of trees 40 m out and a wall 60 m out, and a low drive at them: how many of each
// the ball meets ({ trees, walls }).
function obstacleHits(mods) {
  const { buildTreeObstacles } = require('./tree-obstacles');
  const { gadgetField } = require('./gadgets');
  const low = { speedMph: 150, vla: 9, totalSpin: 2600 };
  const spots = [];
  for (let x = -24; x <= 24; x += 4) spots.push([x, 40], [x + 2, 46]);
  const trees = fly(mods, low, { opts: { terrain: FLAT, trees: buildTreeObstacles({ name: 'ball-effects', trees: spots }) } });
  const field = gadgetField([{ id: 'wall', kind: 'backboard', x: 0, y: 60, size: [30, 20], heading: 180 }], FLAT);
  const walls = fly(mods, low, { opts: { terrain: FLAT, gadgets: field, gadgetGhost: mods.physics.ignoreTrees === true } });
  return {
    trees: trees.events.filter((e) => e.type === 'tree').length,
    walls: (walls.gadgets || []).filter((h) => h.kind === 'backboard').length,
  };
}

// What a shot hit with the ball pays against a plain ball (lib/arcade.js gradeShot).
function payoutOf(id) {
  const A = require('./arcade');
  const swing = REFERENCE_SWINGS.find((s) => s.id === 'driver-medium');
  const sim = fly(modsFor(null), swing);
  const result = {
    sim: { ...sim, carryYd: +sim.carryYd.toFixed(1), totalYd: +sim.totalYd.toFixed(1), offlineYd: 0 },
    launch: { speedMph: swing.speedMph, vla: swing.vla, hla: 0, totalSpin: swing.totalSpin, spinAxis: 0 },
    lie: 'fairway', penalty: 0, holed: false, strokes: 1, distToPinYd: 150, clubKey: 'DR',
  };
  const before = { distToPinYd: 400, strokes: 0, par: 4, pin: null };
  const plain = A.gradeShot({ result, before });
  const paid = A.gradeShot({ result, before, powerup: id });
  return plain.points > 0 ? paid.points / plain.points : 1;
}

const cache = new Map();

/**
 * The figures of one ball or trick on the reference swings, against a plain ball.
 * Ratios are ball / plain; `each` holds the per-swing values of the means.
 */
function measure(id, ground = 'table') {
  const model = GROUND_MODELS[ground] ? ground : 'table';
  const ck = `${String(id)}|${model}`;
  if (cache.has(ck)) return cache.get(ck);
  const was = GROUND;
  GROUND = GROUND_MODELS[model];
  try {
    const m = measureNow(String(id));
    if (m) { m.ground = model; cache.set(ck, m); }
    return m;
  } finally { GROUND = was; }
}

function measureNow(key) {
  const A = require('./arcade');
  const p = A.POWERUPS.find((x) => x.id === key);
  if (!p) return null;
  const mods = modsFor(key), none = modsFor(null);
  const trick = p.kind === 'trick';
  const rows = REFERENCE_SWINGS.map((swing) => {
    const plain = fly(none, swing), ball = fly(mods, swing);
    const plainMiss = fly(none, swing, { miss: SLICE }), ballMiss = fly(mods, swing, { miss: SLICE });
    return { swing, plain, ball, plainMiss, ballMiss };
  });
  const each = {
    carryX: rows.map((r) => r.ball.carryYd / r.plain.carryYd),
    totalX: rows.map((r) => r.ball.totalYd / r.plain.totalYd),
    apexX: rows.map((r) => r.ball.apexFt / r.plain.apexFt),
    missX: rows.map((r) => Math.abs(r.ballMiss.offlineYd / r.plainMiss.offlineYd)),
    rollYd: rows.map((r) => Math.abs(r.ball.totalYd - r.ball.carryYd)),
    rollX: rows.map((r) => (r.ball.totalYd - r.ball.carryYd) / (r.plain.totalYd - r.plain.carryYd)),
    backYd: rows.map((r) => r.ball.carryYd - r.ball.totalYd),
  };
  const drivers = rows.map((r, i) => (r.swing.driver ? i : -1)).filter((i) => i >= 0);
  const m = {
    id: key,
    each,
    drivers,
    driveX: mean(drivers.map((i) => each.totalX[i])),
    driveCarryX: mean(drivers.map((i) => each.carryX[i])),
    carryX: mean(each.carryX),
    totalX: mean(each.totalX),
    carryPct: (mean(each.carryX) - 1) * 100,
    totalPct: (mean(each.totalX) - 1) * 100,
    apexXMin: Math.min(...each.apexX),
    apexXMax: Math.max(...each.apexX),
    missX: mean(each.missX),
    missCutPct: (1 - mean(each.missX)) * 100,
    rollYd: Math.max(...each.rollYd),
    rollX: mean(drivers.map((i) => each.rollX[i])),
    ripBackYd: Math.max(...each.backYd),
    totalPctMax: (Math.max(...each.totalX) - 1) * 100,
    rollXMin: Math.min(...each.rollX),
  };
  // a pure curve (no push): what is left of it
  m.curveYd = Math.max(...REFERENCE_SWINGS.map((s) => Math.abs(fly(mods, s, { miss: { hla: 0, spinAxis: 12 } }).offlineYd)));
  // wind: a 20 mph wind across and then against (a ball is measured under the day's wind; a
  // trick is itself the wind)
  const cross = { wind: { speedMps: 20 * MPH, fromDeg: 270 } }, head = { wind: { speedMps: 20 * MPH, fromDeg: 0 } };
  m.windDriftYd = trick ? null : Math.max(...REFERENCE_SWINGS.map((s) => Math.abs(fly(mods, s, { opts: cross }).offlineYd)));
  m.windCarryLossYd = trick ? null : Math.max(...rows.map((r) => Math.abs(r.ball.carryYd - fly(mods, r.swing, { opts: head }).carryYd)));
  // a Gust: how far it blows the shot off line (a trick: its own push on a plain ball; a
  // ball: what a Gust played against it still does)
  const gusted = trick ? mods : A.modifiersFor(key, null, { curses: ['gust'], random: () => 0.9 });
  each.gustYd = REFERENCE_SWINGS.map((s) => Math.abs(fly(gusted, s).offlineYd));
  m.gustYd = mean(each.gustYd);
  m.gustYdMax = Math.max(...each.gustYd);
  // water: a lake from just short of where the plain ball comes down, with no far bank
  each.skips = [];
  each.skipYd = [];
  for (const r of rows) {
    const from = (r.plain.carryYd - 10) * YD;
    const lake = (x, y) => (y > from ? 'water' : 'fairway');
    const wet = fly(mods, r.swing, { surface: lake });
    each.skips.push(wet.events.filter((e) => e.type === 'skip').length);
    each.skipYd.push(wet.totalYd - wet.carryYd);
  }
  m.skips = Math.max(...each.skips);
  m.skipYd = mean(each.skipYd);
  // the cup
  m.cupReachM = cupReachM(mods);
  const plainReach = cupReachM(none);
  m.cupX = plainReach > 0 ? m.cupReachM / plainReach : null;
  m.cupShrinkX = m.cupReachM > 0 ? plainReach / m.cupReachM : null;
  // trees and walls
  const hits = obstacleHits(mods), plainHits = obstacleHits(none);
  m.treeHits = hits.trees; m.wallHits = hits.walls;
  m.plainTreeHits = plainHits.trees; m.plainWallHits = plainHits.walls;
  m.payout = trick ? null : payoutOf(key);
  return m;
}

// The per-swing series a 'range' claim (and the each-swing check of a value claim) reads.
const pct = (v) => (v - 1) * 100;
const SERIES = Object.freeze({
  carryX: (m) => m.each.carryX,
  totalX: (m) => m.each.totalX,
  apexX: (m) => m.each.apexX,
  driveTotalX: (m) => m.drivers.map((i) => m.each.totalX[i]),
  carryPctEach: (m) => m.each.carryX.map(pct),
  totalPctEach: (m) => m.each.totalX.map(pct),
  missCutPctEach: (m) => m.each.missX.map((v) => (1 - v) * 100),
});
// a value claim on a mean, and the series of the same thing swing by swing
const SERIES_OF = Object.freeze({ carryX: 'carryX', totalX: 'totalX', driveX: 'driveTotalX', carryPct: 'carryPctEach', totalPct: 'totalPctEach', missCutPct: 'missCutPctEach' });

// Every claim of a line against the simulation, in one ground model ('table' or 'spin').
function checkEffect(id, ground = 'table') {
  const e = EFFECTS[String(id)];
  const m = measure(id, ground);
  if (!e || !m) return null;
  const out = [];
  for (const c of e.claims) {
    if (c.range) {
      const series = SERIES[c.what] ? SERIES[c.what](m) : null;
      const [lo, hi] = c.range, tol = c.tol || 0;
      const low = series ? Math.min(...series) : NaN, high = series ? Math.max(...series) : NaN;
      const inside = !!series && series.every((v) => Number.isFinite(v) && v >= lo - tol - 1e-9 && v <= hi + tol + 1e-9);
      const ends = !c.tight || (Math.abs(low - lo) <= tol + 1e-9 && Math.abs(high - hi) <= tol + 1e-9);
      out.push({ what: `${c.what} (every swing, ${ground})`, shows: c.shows || null, value: `${lo}..${hi}`, measured: `${low.toFixed(3)}..${high.toFixed(3)}`, tol,
        ok: inside && ends && (!c.shows || e.text.includes(c.shows)) });
      continue;
    }
    const measured = m[c.what];
    if (c.dist) {
      // the distance the line names, in both systems, against the same measurement
      const inYd = c.what.endsWith('M') ? measured / YD : measured;
      const perSwing = m.each[c.what] || null;
      for (const [unit, shown, got] of [['yd', e.dist.yd, inYd], ['m', e.dist.m, inYd * YD]]) {
        const ok = Number.isFinite(got) && Math.abs(got - shown) <= c.tol * shown;
        out.push({ what: `${c.what} (${unit})`, shows: `${shown} ${unit}`, value: shown, measured: got, tol: c.tol * shown, ok });
      }
      if (perSwing && c.each) {
        const worst = Math.max(...perSwing.map((v) => Math.abs(v - e.dist.yd)));
        out.push({ what: `${c.what} (each swing)`, shows: null, value: e.dist.yd, measured: worst, tol: c.each * e.dist.yd, ok: worst <= c.each * e.dist.yd });
      }
      if (!e.text.includes('{d}')) out.push({ what: `${c.what} (text)`, shows: '{d}', ok: false });
      continue;
    }
    if (c.max != null) { out.push({ what: c.what, shows: null, value: c.max, measured, tol: 0, ok: Number.isFinite(measured) && measured <= c.max }); continue; }
    if (c.min != null) { out.push({ what: c.what, shows: null, value: c.min, measured, tol: 0, ok: Number.isFinite(measured) && measured >= c.min }); continue; }
    const ok = Number.isFinite(measured) && Math.abs(measured - c.value) <= c.tol + 1e-9 && (!c.shows || e.text.includes(c.shows));
    out.push({ what: c.what, shows: c.shows || null, value: c.value, measured, tol: c.tol, ok });
    // no single reference swing far from what the line says
    const key = SERIES_OF[c.what] || null;
    if (key && c.each !== false) {
      const each = c.each ?? 2 * c.tol;
      const worst = Math.max(...SERIES[key](m).map((v) => Math.abs(v - c.value)));
      out.push({ what: `${c.what} (each swing)`, shows: null, value: c.value, measured: worst, tol: each, ok: worst <= each + 1e-9 });
    }
  }
  return out;
}

module.exports = { EFFECTS, REFERENCE_SWINGS, GROUND_MODELS, effectOf, effectText, measure, checkEffect };
