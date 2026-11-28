'use strict';
// v5:rival-tune Quick, seeded measures of how well a rival plays, for test/rival-tune.test.js
// (the full measuring tool is tools/arcade-dev/rival-tune/: whole stages, both ground models,
// whole matches against a modelled club golfer). Each measure plans once through the rival's
// own planner and then plays that plan many times with the rival's real scatter
// (lib/rival-plan.js rollout: Game.handleShot on a shadow of the game, the arcade's assists,
// the rival's own putting level). Still air, so what is measured is the swing and the plan.

const P = require('../../lib/rival-plan');
const SW = require('../../lib/rival-swing');
const { ASSIST_DEFAULTS, POWERUPS } = require('../../lib/arcade');
const { RIVAL_PUTTING } = require('../../lib/rivals');
const { YD } = require('../../lib/physics');
const { pondGame, stageGame } = require('./rival-bay');

const ENV = { assist: { ...ASSIST_DEFAULTS }, putting: RIVAL_PUTTING, curses: [], freeBall: null };
const BALLS = POWERUPS.filter((b) => b.kind !== 'trick' && b.id !== 'gold').map((b) => b.id);
const PRECISION = Object.freeze(['homing', 'magnet', 'sticky', 'laser', 'yoyo', 'feather']);
const STROKE = (par) => P.objectiveFor({ kind: 'stroke', par });

function sitOf(game, rival, { seed = 1, balls = null } = {}) {
  return P.situation({ game, rival, seed, objective: STROKE(game.hole.par), env: ENV, balls: balls || { available: [], allowed: false, threshold: 1 } });
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

// Putts on a flat green the size of a field: n strokes from each distance (feet).
// -> { [ft]: { holed: share in the cup first time, leaveFt: median leave of the misses, long: share left beyond 6 ft } }
const flatGreen = (() => { let g = null; return () => g || (g = pondGame({ pinYd: 25, pondFromYd: 900, pondToYd: 901, greenYd: 40 })); })();
function putting(rival, { feet = [10, 20, 40], n = 80, seed = 1 } = {}) {
  const g = flatGreen();
  const out = {};
  for (const ft of feet) {
    g.setConditions({ windMph: 0, gustMph: 0 });
    g.ball = { x: 0, y: 25 * YD - ft / 3.28084 }; g.lie = 'green'; g.strokes = 1; g.holed = false; g.over = false;
    const sit = sitOf(g, rival, { seed: `${seed}:${ft}` });
    const plan = P.planSync(sit);
    const os = P.rollout(sit, plan, n, SW.seeded(`${seed}:putts:${rival.id}:${ft}`));
    // in the cup with the stroke itself (a conceded tap-in is a stroke more, and its ball is on the pin too)
    const inCup = os.filter((o) => o.holed && o.strokes === 2);
    const left = os.filter((o) => !(o.holed && o.strokes === 2)).map((o) => (o.holed ? 2 : o.distYd * 3));
    out[ft] = { holed: inCup.length / os.length, leaveFt: median(left), long: left.filter((f) => f > 6).length / os.length };
  }
  return out;
}

// Approaches from the fairway of real stages, `yd` from the pin along the hole's line: the
// plan is made once per spot and played n times.
// -> { green: share on the green (or in), in8: share inside 8 ft (or in), medFt }
function alongLine(hole, yd) {
  const pts = [...hole.line].reverse();
  pts[0] = hole.pin;
  let left = yd * YD;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const seg = Math.hypot(bx - ax, by - ay);
    if (left <= seg) return { x: ax + (bx - ax) * left / seg, y: ay + (by - ay) * left / seg };
    left -= seg;
  }
  return null;
}
const games = new Map();
const gameOf = (id) => { let g = games.get(id); if (!g) { const warn = console.warn; console.warn = () => {}; try { g = stageGame(id); } finally { console.warn = warn; } games.set(id, g); } return g; };
function approaches(rival, { stages, yds = [100, 150], n = 30, seed = 1 } = {}) {
  const ft = [];
  let green = 0;
  for (const id of stages) {
    const g = gameOf(id);
    for (const yd of yds) {
      const at = alongLine(g.hole, yd);
      if (!at || g.surfaceAt(at.x, at.y) === 'water' || g.surfaceAt(at.x, at.y) === 'ob') continue;
      g.setConditions({ windMph: 0, gustMph: 0 });
      g.ball = { x: at.x, y: at.y }; g.lie = g.surfaceAt(at.x, at.y); g.strokes = 1; g.holed = false; g.over = false; g.aimOffset = 0;
      const sit = sitOf(g, rival, { seed: `${seed}:${id}:${yd}` });
      const plan = P.planSync(sit);
      for (const o of P.rollout(sit, plan, n, SW.seeded(`${seed}:app:${rival.id}:${id}:${yd}`))) {
        const f = o.holed ? 0 : o.penalty ? 999 : o.distYd * 3;
        ft.push(f);
        if (o.holed || o.lie === 'green') green++;
      }
    }
  }
  return { n: ft.length, green: green / ft.length, in8: ft.filter((f) => f <= 8).length / ft.length, medFt: median(ft) };
}

// Chips from the fairway short of a flat green (13 yd across its middle), `yd` from the pin.
// -> { holed: share in the cup, in6: share inside 6 ft (or in), medFt }
const chipGreen = (() => { let g = null; return () => g || (g = pondGame({ pinYd: 60, pondFromYd: 900, pondToYd: 901, greenYd: 13 })); })();
function chipping(rival, { yds = [20, 30], n = 60, seed = 1 } = {}) {
  const g = chipGreen();
  const ft = [];
  let holed = 0;
  for (const yd of yds) {
    g.setConditions({ windMph: 0, gustMph: 0 });
    g.ball = { x: 0, y: (60 - yd) * YD }; g.lie = 'fairway'; g.strokes = 1; g.holed = false; g.over = false; g.aimOffset = 0;
    const sit = sitOf(g, rival, { seed: `${seed}:chip:${yd}` });
    const plan = P.planSync(sit);
    for (const o of P.rollout(sit, plan, n, SW.seeded(`${seed}:chips:${rival.id}:${yd}`))) {
      const inCup = o.holed && o.strokes === 2;
      if (inCup) holed++;
      ft.push(o.holed ? (inCup ? 0 : 2) : o.distYd * 3);
    }
  }
  return { holed: holed / ft.length, in6: ft.filter((f) => f <= 6).length / ft.length, medFt: median(ft) };
}

// The ball a rival would arm with every ball open to it and any gain at all worth it.
function ballChoice(rival, game) {
  const sit = sitOf(game, rival, { balls: { available: BALLS, allowed: true, threshold: -1 } });
  return P.planSync(sit).ball || null;
}

module.exports = { ENV, BALLS, PRECISION, putting, approaches, chipping, ballChoice, gameOf, alongLine, flatGreen };
