'use strict';
// v5:rival-tune The rival tuning harness (not part of the game, not a test; docs/rival.md "How well they play"). Plays a rival through fixed-seed
// situations on the game's real stages, through the code path the driver uses:
// P.situation -> P.planSync -> P.swingFor -> Game.handleShot with arcade.shotMods.
// Also plays whole matches (the bay of test/helpers/rival-bay.js) against a modelled player.
//
// Ground model: set SIMCLASH_GROUND=spin in the environment before requiring this.

const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..', '..');
const P = require(path.join(ROOT, 'lib/rival-plan'));
const SW = require(path.join(ROOT, 'lib/rival-swing'));
const { ArcadeState } = require(path.join(ROOT, 'lib/arcade'));
const { YD } = require(path.join(ROOT, 'lib/physics'));
const { solvePutt } = require(path.join(ROOT, 'lib/putt-assist'));
const { RIVALS, rivalById } = require(path.join(ROOT, 'lib/rivals'));
const { stageGame, createBay } = require(path.join(ROOT, 'test/helpers/rival-bay'));

const STAGES = ['lagoon-island', 'canyon-run', 'lighthouse-point', 'volcano-drop', 'frostbite-ridge', 'sakura-garden', 'temple-run', 'pharaohs-gate', 'midnight-mile', 'sky-fortress', 'dragons-spine', 'summit-express'];
// a rival putts at the real cup (lib/rivals.js RIVAL_PUTTING; 'assist' before the tune); the modelled player with the match's assist
const RP = require(path.join(ROOT, 'lib/rivals')).RIVAL_PUTTING;
const puttingOf = (rival) => (rival.id === 'human15' ? 'assist' : process.env.TUNE_PUTTING || RP || 'assist');
const TROUBLE = new Set(['water', 'ob', 'bunker', 'sand']);
const SHORT_GRASS = new Set(['fairway', 'tee', 'green', 'fringe']);

// A modelled club golfer of about 15 handicap, no HELP, as a swing model the bay can seat
// (the same swing and planner code as a rival; a sensible but plain plan, no tricks).
const HUMAN15 = {
  id: 'human15', level: 0, name: 'Club golfer', title: 'HCP 15', color: '#888888',
  swing: { driverMph: 138, speedSd: 0.05, dirSd: 4.2, axisSd: 6, vlaSd: 2.0, mishit: 0.08, puttLine: 2.6, puttPace: 0.2 },
  plan: { aims: 2, samples: 8, keep: 3, self: 0.8, wind: 0.5, trouble: 0.6, layups: true, shortcuts: 1, risk: 0, teeClub: 'fit', read: 0.3 },
  balls: { use: 'even', likes: ['sticky', 'laser', 'rocket'], tricks: 'never', trickLikes: [] },
};
const rivalOf = (id) => (id === 'human15' ? HUMAN15 : rivalById(id));

function stageGames() {
  const warn = console.warn; console.warn = () => {};
  try { return Object.fromEntries(STAGES.map((id) => [id, stageGame(id)])); } finally { console.warn = warn; }
}

// ---------- spots ----------
// a point `yd` back from the pin along the hole's line (pin -> tee)
function alongLine(hole, yd) {
  const pts = [...hole.line].reverse();
  pts[0] = hole.pin;
  let left = yd * YD;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const seg = Math.hypot(bx - ax, by - ay);
    if (left <= seg) return { x: ax + (bx - ax) * left / seg, y: ay + (by - ay) * left / seg, dx: (bx - ax) / seg, dy: (by - ay) / seg };
    left -= seg;
  }
  return null;
}
function approachSpot(g, yd, rnd) {
  const h = g.hole, pin = { x: h.pin[0], y: h.pin[1] };
  for (const want of [['fairway', 'tee'], ['rough']]) {
    for (let k = 0; k < 40; k++) {
      const d = yd + (rnd() - 0.5) * 10;
      const a = alongLine(h, d);
      let x, y;
      if (a) { const lat = (rnd() - 0.5) * 60; x = a.x - a.dy * lat; y = a.y + a.dx * lat; }
      else { const th = rnd() * 2 * Math.PI; x = pin.x + Math.sin(th) * d * YD; y = pin.y + Math.cos(th) * d * YD; }
      // keep the distance to the pin what was asked
      const r = Math.hypot(x - pin.x, y - pin.y) || 1;
      x = pin.x + (x - pin.x) * d * YD / r; y = pin.y + (y - pin.y) * d * YD / r;
      const s = g.surfaceAt(x, y);
      if (want.includes(s)) return { x, y, lie: s };
    }
  }
  return null;
}
function aroundGreenSpot(g, yd, rnd) {
  const h = g.hole, pin = { x: h.pin[0], y: h.pin[1] };
  for (let k = 0; k < 120; k++) {
    const th = rnd() * 2 * Math.PI, d = yd + (rnd() - 0.5) * 4;
    const x = pin.x + Math.sin(th) * d * YD, y = pin.y + Math.cos(th) * d * YD;
    const s = g.surfaceAt(x, y);
    if (s === 'green' || s === 'water' || s === 'ob') continue;
    return { x, y, lie: s };
  }
  return null;
}
function puttSpot(g, ft, rnd) {
  const h = g.hole, pin = { x: h.pin[0], y: h.pin[1] };
  for (let k = 0; k < 80; k++) {
    const th = rnd() * 2 * Math.PI, m = ft / 3.28084;
    const x = pin.x + Math.sin(th) * m, y = pin.y + Math.cos(th) * m;
    if (g.surfaceAt(x, y) !== 'green' || g.surfaceAt(pin.x + Math.sin(th) * m / 2, pin.y + Math.cos(th) * m / 2) !== 'green') continue;
    const ideal = solvePutt({ from: { x, y }, pin, surfaceAt: g.surfaceAt, terrain: g.terrain, physics: {} });
    if (ideal && ideal.converged) return { x, y, lie: 'green' };
  }
  return null;
}

// ---------- one shot through the driver's path ----------
const arcade = new ArcadeState({ dataDir: null, random: SW.seeded('tune:arcade'), log: { warn() {} } });
arcade.enabled = true;
const ALL_BALLS = require(path.join(ROOT, 'lib/arcade')).POWERUPS.filter((b) => b.kind === 'ball' || !b.kind).filter((b) => b.kind !== 'trick').map((b) => b.id).filter((id) => id !== 'gold');

function place(g, spot, strokes, wind) {
  const hi = g.holeIndex;
  g.ball = { x: spot.x, y: spot.y }; g.lie = spot.lie; g.strokes = strokes; g.holed = false; g.over = false;
  g.scores[hi] = null; g.pickedUp[hi] = false; g.shotLog.length = 0; g._undo = null; g.aimOffset = 0;
  g.setConditions({ windMph: wind.mph, windFromDeg: wind.from, gustMph: wind.gust });
}
// balls: null (none) or { threshold } (every ball available, allowed now)
function shoot(g, rival, seed, swingRandom, balls = null) {
  const sit = P.situation({
    game: g, rival, seed, objective: P.objectiveFor({ kind: 'stroke', par: g.hole.par }),
    env: { assist: { ...arcade.assist }, putting: puttingOf(rival), curses: [], freeBall: null },
    balls: balls ? { available: ALL_BALLS, allowed: true, threshold: balls.threshold } : null, risk: 0,
  });
  const plan = P.planSync(sit);
  const before = { x: g.ball.x, y: g.ball.y, lie: g.lie, distYd: g.distToPinYd, strokes: g.strokes };
  if (plan.kind === 'drop') {
    const d = g.dropOnLine();
    return { drop: true, plan, before, r: d };
  }
  const e = SW.draw(swingRandom);
  const sw = P.swingFor(sit, plan, e);
  g.setAimOffset(plan.aim || 0);
  g.shotMods = arcade.shotMods(plan.ball || null, { putting: puttingOf(rival) });
  let r;
  try { r = g.handleShot(SW.ballData(sw.launch), plan.kind === 'putt' ? 'PT' : plan.club); } finally { g.shotMods = null; }
  const inCup = r && r.holed && Math.hypot(r.end.x - g.hole.pin[0], r.end.y - g.hole.pin[1]) < 0.01 && /hole!/i.test(r.note || '');
  let stopFt = r ? r.distToPinYd * 3 : NaN;
  if (r && r.conceded) stopFt = r.conceded.leftFt;
  else if (r && inCup) stopFt = 0;
  else if (r && !r.penalty && Array.isArray(r.sim.points) && r.sim.points.length) {
    const last = r.sim.points[r.sim.points.length - 1];
    stopFt = Math.hypot(last.x - g.hole.pin[0], last.y - g.hole.pin[1]) * 3.28084;
  }
  return { plan, before, r, mishit: sw.mishit, inCup, tapIn: r && r.holed && !inCup, stopFt };
}

const q = (arr, p) => { if (!arr.length) return NaN; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1) + 0.5)))]; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) * (x - m)))); };

// ---------- the situations ----------
function situations(rival, { n = 1, seed = 1 } = {}) {
  const games = stageGames();
  const rnd = SW.seeded(`${seed}:spots:${rival.id}`);
  const swings = SW.seeded(`${seed}:swings:${rival.id}`);
  const windOf = () => { const mph = Math.round(rnd() * 12); return { mph, from: Math.round(rnd() * 360), gust: Math.round(mph * 0.3) }; };
  const out = { tee: [], app: {}, chip: {}, putt: {}, appBall: {} };
  let k = 0;
  // tee shots: par 4 and 5 (and the par 3s as approaches below)
  const only = (process.env.TUNE_ONLY || 'tee,app,ball,chip,putt').split(',');
  const on = (part) => only.includes(part);
  for (let rep = 0; on('tee') && rep < n * 10; rep++) {
    for (const id of STAGES) {
      const g = games[id];
      if (g.hole.par < 4) continue;
      const h = g.hole;
      place(g, { x: h.tee[0], y: h.tee[1], lie: 'tee' }, 0, windOf());
      const s = shoot(g, rival, `${seed}:t${k++}`, swings);
      if (s.drop || !s.r) continue;
      const r = s.r;
      const tree = (r.sim.events || []).some((e) => e.type === 'tree');
      out.tee.push({ carry: r.sim.carryYd, total: r.sim.totalYd, lie: r.lie, penalty: r.penalty, tree, mishit: s.mishit, club: s.plan.club, short: SHORT_GRASS.has(r.lie) && !r.penalty, trouble: r.penalty > 0 || TROUBLE.has(r.lie) || tree });
    }
  }
  // approaches
  for (const yd of [60, 100, 150, 200]) {
    out.app[yd] = []; out.appBall[yd] = [];
    for (let rep = 0; on('app') && rep < n * 10; rep++) {
      for (const id of STAGES) {
        const g = games[id];
        if (g.hole.lengthYd < yd + 10) continue;
        const spot = approachSpot(g, yd, rnd);
        if (!spot) continue;
        const wind = windOf();
        const sd0 = `${seed}:a${k++}`;
        place(g, spot, 1, wind);
        const s = shoot(g, rival, sd0, swings);
        if (s.drop || !s.r) continue;
        out.app[yd].push({ green: s.r.lie === 'green' || s.r.holed, ft: s.stopFt, holed: s.inCup, penalty: s.r.penalty, mishit: s.mishit });
        // the same spot with every ball open (threshold 0): what it would arm and what it gains
        if (on('ball') && rep < n * 4) {
          place(g, spot, 1, wind);
          const sb = shoot(g, rival, sd0, SW.seeded(`${sd0}:same`), { threshold: 0 });
          place(g, spot, 1, wind);
          const sp = shoot(g, rival, sd0, SW.seeded(`${sd0}:same`));
          if (!sb.drop && !sp.drop && sb.r && sp.r) out.appBall[yd].push({ ball: sb.plan.ball || null, ftBall: sb.stopFt, ftPlain: sp.stopFt, greenBall: sb.r.lie === 'green' || sb.r.holed, greenPlain: sp.r.lie === 'green' || sp.r.holed });
        }
      }
    }
  }
  // short game
  for (const yd of [10, 20, 30]) {
    out.chip[yd] = [];
    for (let rep = 0; on('chip') && rep < n * 8; rep++) {
      for (const id of STAGES) {
        const g = games[id];
        const spot = aroundGreenSpot(g, yd, rnd);
        if (!spot) continue;
        place(g, spot, 2, windOf());
        const s = shoot(g, rival, `${seed}:c${k++}`, swings);
        if (s.drop || !s.r) continue;
        out.chip[yd].push({ ft: s.stopFt, holed: s.inCup, tapIn: s.tapIn, lie: spot.lie, green: s.r.lie === 'green' || s.r.holed });
      }
    }
  }
  // putts, holed out (the tap-in included)
  for (const ft of [10, 15, 20, 40]) {
    out.putt[ft] = [];
    for (let rep = 0; on('putt') && rep < n * 12; rep++) {
      for (const id of STAGES) {
        const g = games[id];
        const spot = puttSpot(g, ft, rnd);
        if (!spot) continue;
        place(g, spot, 2, { mph: 0, from: 0, gust: 0 });
        let putts = 0, first = null, firstLeftFt = null, stoppedShort = false;
        while (!g.holed && putts < 6) {
          const s = shoot(g, rival, `${seed}:p${k++}`, swings);
          if (!s.r) break;
          putts++;
          if (first === null) {
            first = s.inCup; firstLeftFt = s.stopFt;
            if (s.inCup && s.r.sim && Array.isArray(s.r.sim.points)) {
              const last = s.r.sim.points[s.r.sim.points.length - 1];
              stoppedShort = last && Math.hypot(last.x - g.hole.pin[0], last.y - g.hole.pin[1]) > 0.3;
            }
          }
          if (s.r.lie !== 'green' && !s.r.holed) break;
        }
        out.putt[ft].push({ holed: Boolean(first), putts: g.strokes - 2, leftFt: firstLeftFt, stoppedShort });
      }
    }
  }
  return out;
}

function summarizeSit(o) {
  const t = o.tee;
  const carries = t.map((x) => x.carry);
  const res = {
    teeN: t.length,
    carryMean: mean(carries), carrySd: sd(carries), carryP90: q(carries, 0.9),
    teeShort: mean(t.map((x) => (x.short ? 1 : 0))), teeTrouble: mean(t.map((x) => (x.trouble ? 1 : 0))),
    teeMishit: mean(t.map((x) => (x.mishit ? 1 : 0))),
    app: {}, chip: {}, putt: {}, ball: {},
  };
  for (const [yd, a] of Object.entries(o.app)) {
    const ft = a.map((x) => x.ft);
    res.app[yd] = { n: a.length, green: mean(a.map((x) => (x.green ? 1 : 0))), med: q(ft, 0.5), p10: q(ft, 0.1), in8: mean(ft.map((f) => (f <= 8 ? 1 : 0))), holed: mean(a.map((x) => (x.holed ? 1 : 0))), trouble: mean(a.map((x) => (x.penalty ? 1 : 0))) };
  }
  for (const [yd, a] of Object.entries(o.appBall)) {
    const armed = a.filter((x) => x.ball);
    const counts = {};
    for (const x of armed) counts[x.ball] = (counts[x.ball] || 0) + 1;
    res.ball[yd] = { n: a.length, armed: armed.length / (a.length || 1), counts, medBall: q(armed.map((x) => x.ftBall), 0.5), medPlain: q(armed.map((x) => x.ftPlain), 0.5) };
  }
  for (const [yd, a] of Object.entries(o.chip)) {
    const ft = a.map((x) => x.ft);
    res.chip[yd] = { n: a.length, med: q(ft, 0.5), in6: mean(ft.map((f) => (f <= 6 ? 1 : 0))), holed: mean(a.map((x) => (x.holed ? 1 : 0))), tapIn: mean(a.map((x) => (x.tapIn ? 1 : 0))) };
  }
  for (const [ft, a] of Object.entries(o.putt)) {
    res.putt[ft] = { n: a.length, holed: mean(a.map((x) => (x.holed ? 1 : 0))), three: mean(a.map((x) => (x.putts >= 3 ? 1 : 0))), leftMed: q(a.filter((x) => !x.holed).map((x) => x.leftFt), 0.5), stoppedShortHoled: a.filter((x) => x.stoppedShort).length };
  }
  return res;
}

// ---------- whole matches against the modelled club golfer ----------
// amazing: an approach from over 100 yd inside 8 ft, a shot holed from off the green, a putt
// over 25 ft holed, a drive past the level's own 90th-percentile carry that finds short grass.
// every real shot of the bay in play (a shadow the planner imagines on is another object)
let realGame = null, realResults = [];
{
  const { Game } = require(path.join(ROOT, 'lib/game'));
  const orig = Game.prototype.handleShot;
  Game.prototype.handleShot = function (...a) { const r = orig.apply(this, a); if (this === realGame && r) realResults.push(r); return r; };
}
function matches(rivalId, { n = 20, seed = 7000, opp = 'human15', options = {}, stages = null, format = null } = {}) {
  const rival = rivalOf(rivalId);
  const out = { wins: 0, losses: 0, holes: 0, oppHoles: 0, played: 0, shots: [], oppShots: [], balls: {}, oppBalls: {}, tricks: 0 };
  const st = stages || rival.match.stages;
  for (let i = 0; i < n; i++) {
    const order = st.map((_, k) => st[(k + i) % st.length]);
    const bay = createBay({ players: i % 2 ? [opp, rivalId] : [rivalId, opp].map((x) => x), stages: order, format: format || rival.match.format, seed: seed + i, options, rivalOf });
    realGame = bay.game; realResults = [];
    { const bs = bay.match.beforeShot.bind(bay.match); bay.match.beforeShot = (g) => { const r = bs(g); if (r && r.playerId === 'rival:human15') r.putting = 'assist'; return r; }; }
    const s = bay.finish();
    // what each real shot was: in the cup, or given (a tap-in rolls in now: the bay's own record cannot tell)
    let ri = 0;
    for (const sh of bay.shots) { if (sh.drop) continue; const r = realResults[ri++]; if (r) { sh.inCup = Boolean(r.holed && !r.conceded); sh.leftFt = r.conceded ? r.conceded.leftFt : r.distToPinYd * 3; } }
    const me = s.players.find((p) => p.id === `rival:${rivalId}`), them = s.players.find((p) => p.id === `rival:${opp}`);
    out.holes += me.holesWon; out.oppHoles += them.holesWon;
    if (s.winnerId === me.id) out.wins++; else if (s.winnerId === them.id) out.losses++;
    const holesSeen = new Set();
    const list = bay.shots.filter((sh) => !sh.drop && sh.phase === 'play');
    list.forEach((sh, j) => {   // where it ended: the lie of that player's next ball on the hole
      const nx = list.slice(j + 1).find((x) => x.playerId === sh.playerId && x.hole === sh.hole);
      sh.endLie = sh.holed ? 'holed' : nx ? nx.lie : null;
    });
    for (const sh of list) {
      holesSeen.add(`${sh.hole}`);
      const rec = { from: sh.from, lie: sh.lie, left: sh.leftFt / 3, inCup: sh.inCup, holed: sh.holed, isPutt: sh.isPutt, carry: sh.carryYd, ball: sh.ball, strokes: sh.strokes, penalty: sh.penalty, endLie: sh.endLie, stage: sh.stage, hole: `${i}:${sh.hole}` };
      if (sh.playerId === me.id) { out.shots.push(rec); if (sh.ball) out.balls[sh.ball] = (out.balls[sh.ball] || 0) + 1; }
      else { out.oppShots.push(rec); if (sh.ball) out.oppBalls[sh.ball] = (out.oppBalls[sh.ball] || 0) + 1; }
    }
    out.played += holesSeen.size;
  }
  return out;
}
function amazingOf(shots, p90) {
  const list = [];
  for (const s of shots) {
    const inCup = s.inCup;
    if (s.lie !== 'green' && !s.isPutt && s.from > 100 && (s.left * 3 <= 8 || inCup)) list.push('app');
    else if (inCup && s.lie !== 'green' && !s.isPutt) list.push('holeout');
    else if (inCup && (s.lie === 'green' || s.isPutt) && s.from * 3 > 25) list.push('longputt');
    if (s.lie === 'tee' && p90 && s.carry > p90 && s.from > 280 && !s.penalty && ['fairway', 'green', 'holed'].includes(s.endLie)) list.push('drive');
  }
  return list;
}

module.exports = { ROOT, STAGES, HUMAN15, rivalOf, situations, summarizeSit, matches, amazingOf, q, mean, RIVALS };
