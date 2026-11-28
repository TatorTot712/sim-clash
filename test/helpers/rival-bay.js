'use strict';
// v5:rival A bay with no server, for the rival tests: a Game on the real stages
// (tools/arcade-holes/courses.js), the match engine, the arcade layer in memory, the
// stage wind and the rival driver, with a virtual clock in place of timers. Its playShot is
// server.js's match shot, step for step (beforeShot, the mods, Game.handleShot, the grade,
// afterShot), so a rival here plays through the same path as on the bay.

const { Game } = require('../../lib/game');
const { PLAY_ASSIST } = require('../../lib/playability');
const { ArcadeState, gradeShot } = require('../../lib/arcade');
const { createMatch } = require('../../lib/match');
const { createStageWind } = require('../../lib/arcade-wind');
const { createRivalDriver } = require('../../lib/rival-driver');
const { rivalById, seatId, shortName } = require('../../lib/rivals');
const { seeded } = require('../../lib/rival-swing');
const { COURSES, buildCourse } = require('../../tools/arcade-holes/courses.js');

const prepared = new Map();   // stage id -> { course, prepared } (building a stage takes a moment: once per process)
function stage(id) {
  let s = prepared.get(id);
  if (!s) {
    const { course } = buildCourse(id);
    const warn = console.warn;
    console.warn = () => {};
    try { s = { course, prepared: new Game().prepareCourse(course) }; } finally { console.warn = warn; }
    prepared.set(id, s);
  }
  return s;
}
function putStage(game, id) {
  const s = stage(id);
  const h = s.course.holes[0];
  game.commitPreparedCourse({ ...s.prepared, scores: s.course.holes.map(() => null), pickedUp: s.course.holes.map(() => false), mulligans: s.course.holes.map(() => 0), shotLog: [], ball: { x: h.tee[0], y: h.tee[1] } });
}
const metaOf = (id) => { const c = COURSES.find((x) => x.id === id); const { course } = stage(id); const h = course.holes[0]; return { id, file: `${id}.json`, name: course.name || id, par: h.par, lengthYd: h.lengthYd, theme: (course.arcade || {}).theme || 'links', arena: Boolean(c && c.arena) }; };

// A rival as a player of a match.
const seat = (r) => ({ id: seatId(r), name: shortName(r), rival: { id: r.id, level: r.level, name: r.name, title: r.title, color: r.color } });

/**
 * @param {object} a
 *   players   [a rival (lib/rivals.js object or id) | { id, name, help? } (a human seat)]
 *   stages    stage ids of the tour (in order), arenas: ids of the tiebreak arenas
 *   format    'quick' | 'bo3' | 'bo5' | ..., options: more match options
 *   seed      everything random comes from it (the coin flip, the wind, the swings, the plans)
 *   rivalOf   (id) => rival, for seats that are not on the roster
 *   wind      false: still air on every hole
 */
function createBay({ players, stages = ['sakura-garden'], arenas = ['thunder-dome'], format = 'quick', options = {}, seed = 1, rivalOf = null, wind = true, arcadeOn = true, budgetMs = Infinity, beats = null, now = null, log = null } = {}) {
  const random = seeded(`${seed}:bay`);
  let clock = 1000, order = 0;   // the virtual clock
  const game = new Game();
  game.playAssist = PLAY_ASSIST;
  const arcade = new ArcadeState({ dataDir: null, random: seeded(`${seed}:arcade`), log: { warn() {} } });
  arcade.enabled = arcadeOn;
  const resolve = (id) => (rivalOf && rivalOf(id)) || rivalById(id);
  const list = players.map((p) => (typeof p === 'string' ? seat(resolve(p)) : p.swing ? seat(p) : p));
  const tour = { version: 1, stages: stages.map((id, i) => ({ ...metaOf(id), order: i + 1 })), tiebreaks: arenas.map((id, i) => ({ ...metaOf(id), order: i + 1 })) };
  const match = createMatch({ game, tour, players: list, random, now: () => clock, options: { format, stages, ...options } });
  const stageWind = createStageWind({ game, random: seeded(`${seed}:wind`) });

  // (the virtual clock: timers are a queue, run in order of their time)
  const queue = [];
  const setTimer = (fn, ms = 0) => { const t = { at: clock + Math.max(0, ms), n: order++, fn }; queue.push(t); return t; };
  const clearTimer = (t) => { const i = queue.indexOf(t); if (i >= 0) queue.splice(i, 1); };

  const shots = [];
  const ignored = [];
  let last = null;
  function playShot(ball, club, _clubData, source = null) {
    if (!match.active) return null;
    const rivalUp = Boolean(driver.owns);
    if (rivalUp !== (source === 'bot')) { if (rivalUp) ignored.push({ ball, at: clock }); return null; }
    const shooter = match.beforeShot(game);
    if (!shooter) return null;
    const before = game.state();
    const pre = match.state();
    const pu = shooter.armed;
    game.shotMods = arcade.enabled || pu || shooter.curses.length ? arcade.shotMods(pu, { curses: shooter.curses, putting: shooter.putting || match.putting }) : null;
    if (shooter.help) game.shotMods = { ...(game.shotMods || {}), help: shooter.help };
    let result;
    try { result = game.handleShot(ball, club); } finally { game.shotMods = null; }
    if (!result) return null;
    if (source) result.source = source;
    if (arcade.enabled) {
      const g = gradeShot({ result, before, streak: 0, powerup: pu, theme: game.course.arcade ? game.course.arcade.theme : null });
      result.arcade = { ...g, powerup: pu };
    }
    const ev = match.afterShot(game, result);
    result.match = { playerId: shooter.playerId, powerup: shooter.armed, free: shooter.free === true, curses: shooter.curses, ...ev };
    last = result;
    shots.push({
      playerId: shooter.playerId, source, hole: pre.holeNumber, stage: pre.stage.id, phase: pre.phase,
      decider: pre.maxHoles === 1 || Boolean(pre.matchPoint) || pre.holeNumber >= pre.maxHoles, aim: before.aimOffset, from: before.distToPinYd, lie: before.lie, strokes: result.strokes,
      launch: result.launch, carryYd: result.sim.carryYd, totalYd: result.sim.totalYd, left: result.distToPinYd, penalty: result.penalty, holed: result.holed,
      water: result.penalty > 0 && /water/i.test(result.note || ''), isPutt: result.sim.isPutt, ball: pu, free: shooter.free === true, curses: shooter.curses,
      plan: source === 'bot' ? lastPlan : null, grade: result.arcade ? result.arcade.grade : null, event: ev ? ev.event : null,
      moved: Array.isArray(result.gadgets) && result.gadgets.some((h) => ['ring', 'pad', 'strip', 'warp', 'cannon'].includes(h.kind)),
    });
    driver.onShot(result);
    return result;
  }
  let lastPlan = null;
  const driver = createRivalDriver({
    game, arcade,
    match: () => (match.active ? match : null),
    playShot,
    changed() {},
    takeDrop: (playerId) => { const ev = match.drop(game, playerId); shots.push({ playerId, source: 'bot', drop: true, event: ev.event }); return ev; },
    emit: (v) => { if (v && v.phase === 'lineup') lastPlan = { text: v.text, aim: v.aim, ball: v.ball }; },
    seedFor: () => `${seed}:rival`,
    rivalOf: resolve,
    now: now || (() => clock), setTimer, clearTimer, defer: (fn) => setTimer(fn, 0),
    beats: beats || { turnMs: 10, holdMs: 10, pageMs: 0, thinkMinMs: 0, lineUpMs: 10, maxWaitMs: 100, retryMs: 50 },
    budgetMs, sliceMs: Infinity,
    log: log || { warn() {}, error(m) { throw new Error(m); } },
  });

  // the match's own driver: stages into the bay, the screens answered at once
  function drive() {
    for (let guard = 0; guard < 50; guard++) {
      const w = match.waiting;
      if (!w) return;
      if (w.for === 'stage') {
        if (w.file) putStage(game, w.stageId);
        const rolled = wind ? stageWind.roll({ progress: match.progress }) : (game.setConditions({ windMph: 0, gustMph: 0 }), null);
        match.stageReady(game, w.token, { wind: rolled });
      } else if (w.for === 'ready') match.ready(game);
      else if (w.for === 'continue') match.continue();
      else return;
    }
  }

  return {
    game, arcade, match, driver, shots, ignored, playShot, drive, queue,
    get up() { return match.currentPlayerId; },
    get clock() { return clock; },
    get last() { return last; },
    tick(ms) { clock += ms; },
    // Run timers until `until()` says so (or nothing is left to run). -> how many ran.
    run(until = () => false, max = 200000) {
      let n = 0;
      drive();
      driver.poke();
      while (n < max && !until()) {
        if (!queue.length) { drive(); driver.poke(); if (!queue.length) break; }
        queue.sort((a, b) => a.at - b.at || a.n - b.n);
        const t = queue.shift();
        clock = Math.max(clock, t.at);
        t.fn();
        n++;
        drive();
        driver.poke();
      }
      return n;
    },
    // Play the match to its end (rivals only). -> the final state.
    finish(max = 200000) { this.run(() => !match.active, max); return match.state(); },
  };
}

// A made-up hole for the planner's tests: level ground, a pond across the fairway short of the
// green, the ball in the fairway with one stroke played. Yards from the ball: the pin, where
// the pond begins and ends. Anybody going for the green has to carry the pond; a ball short
// of it has a wedge left over the water.
const YD = 0.9144;
function pondGame({ pinYd = 215, pondFromYd = 150, pondToYd = 200, greenYd = 13, strokes = 1 } = {}) {
  const pinY = pinYd * YD;
  const surfaceAt = (x, y) => (Math.hypot(x, y - pinY) <= greenYd * YD ? 'green'
    : y >= pondFromYd * YD && y <= pondToYd * YD && Math.abs(x) < 70 ? 'water' : Math.abs(x) > 45 ? 'rough' : 'fairway');
  const g = new Game({ surfaceLookupFactory: () => surfaceAt });
  g.playAssist = PLAY_ASSIST;
  g.setCourse({ name: 'Pond', surfaces: [], boundary: null, elevation: null, arcade: { theme: 'links' }, holes: [{ ref: 1, par: 4, tee: [0, -150], pin: [0, pinY], line: [[0, -150], [0, pinY]], lengthYd: pinYd + 164 }] });
  g.ball = { x: 0, y: 0 }; g.lie = 'fairway'; g.strokes = strokes;
  return g;
}
// A stage of the tour in a Game of its own, the arcade's play assists on (as on the bay).
function stageGame(id) {
  const g = new Game();
  g.playAssist = PLAY_ASSIST;
  putStage(g, id);
  return g;
}

module.exports = { createBay, seat, stage, putStage, pondGame, stageGame };
