'use strict';
// v5:rival A rival's turn (lib/rival-driver.js), on a bay with no server
// (test/helpers/rival-bay.js: the real stages, the match engine, the same match-shot path
// as server.js, a virtual clock): one shot for the right player, a real swing that arrives
// meanwhile is not counted, skip, a planning failure falls back, a fixed seed repeats.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/rival-plan');
const { createBay } = require('./helpers/rival-bay');
const { screenMs, BEATS, BUDGET_MS } = require('../lib/rival-driver');
const { rivalById } = require('../lib/rivals');

const HANA = { id: 'h1', name: 'Hana' };
const IRON = { Speed: 100, VLA: 22, HLA: 0, TotalSpin: 7000, SpinAxis: 0 };
const DINK = { Speed: 30, VLA: 20, HLA: 0, TotalSpin: 3000, SpinAxis: 0 };
const strokesOf = (bay, id) => bay.match.state().players.find((p) => p.id === id).strokes;
// run until the player is up again (or the match is over)
const untilHuman = (bay) => bay.run(() => !bay.match.active || (bay.up === HANA.id && bay.match.phase !== 'intro'));
// A match in which the rival is up and has not swung yet: the player has the honour (the
// seed that gives it is looked for) and has dinked one off the tee.
function rivalOnTheTee(rival, o = {}) {
  for (let seed = 1; seed < 40; seed++) {
    const bay = createBay({ players: [HANA, rival], stages: ['sakura-garden'], seed, options: { powerups: 'off' }, ...o });
    bay.drive();
    if (bay.up !== HANA.id) continue;
    bay.playShot(DINK, null, null, null);
    bay.drive();
    bay.driver.poke();
    if (bay.up === `rival:${rival}`) return bay;
  }
  throw new Error('no seed gave the player the honour');
}
// the player dinks until the rival is up again (the stroke limit sees to it), or the match ends
function dinkUntilRival(bay, rival) {
  for (let guard = 0; guard < 12 && bay.match.active && bay.up !== `rival:${rival}`; guard++) {
    untilHuman(bay);
    if (bay.match.active && bay.up === HANA.id) bay.playShot(DINK, null, null, null);
    bay.drive();
    bay.driver.poke();
  }
  return bay.match.active && bay.up === `rival:${rival}`;
}

test('a rival\'s turn is one shot, for the rival, down the launch monitor\'s path', () => {
  const bay = createBay({ players: [HANA, 'gale'], stages: ['sakura-garden'], seed: 11, options: { powerups: 'off' } });
  untilHuman(bay);
  let rivalShots = 0;
  for (let guard = 0; guard < 30 && bay.match.active; guard++) {
    if (bay.up === HANA.id) {
      const n = bay.shots.length;
      const r = bay.playShot(IRON, null, null, null);
      assert.ok(r && r.match.playerId === HANA.id && r.source === undefined, 'the player\'s swing is the player\'s');
      assert.equal(bay.shots.length, n + 1);
    }
    // whoever is up now: when it is the rival, its turn is exactly one swing
    while (bay.match.active && bay.up === 'rival:gale') {
      const n = bay.shots.length, before = strokesOf(bay, 'rival:gale');
      assert.equal(bay.driver.owns, true);
      bay.run(() => bay.shots.length > n || !bay.match.active);
      assert.equal(bay.shots.length, n + 1, 'one shot');
      const s = bay.shots[n];
      assert.deepEqual([s.playerId, s.source], ['rival:gale', 'bot']);
      assert.ok(s.launch.speedMph > 0 && Number.isFinite(s.launch.hla) && Number.isFinite(s.launch.totalSpin), 'launch numbers, as a launch monitor sends them');
      assert.ok(bay.last.match.playerId === 'rival:gale' && bay.last.source === 'bot');
      if (bay.match.active && bay.match.phase === 'play' && !bay.last.holed) assert.ok(strokesOf(bay, 'rival:gale') >= before + 1);
      rivalShots++;
    }
    untilHuman(bay);
  }
  assert.ok(rivalShots >= 2, `the rival took ${rivalShots} turns`);
  assert.equal(bay.match.active, false, 'the match came to its end');
  assert.equal(bay.driver.turn, null);
  assert.equal(bay.driver.stats.fallbacks, 0);
  assert.equal(bay.driver.stats.turns, rivalShots);
});

test('a real swing that arrives while the rival is up is not counted for anybody', () => {
  const bay = rivalOnTheTee('prudence');
  assert.equal(bay.up, 'rival:prudence');
  const state = JSON.stringify(bay.match.state().players.map((p) => [p.id, p.strokes, p.ball, p.charges]));
  const n = bay.shots.length;
  assert.equal(bay.driver.turn.phase, 'wait');
  for (let i = 0; i < 3; i++) assert.equal(bay.playShot(IRON, null, null, null), null, 'the swing is dropped');
  assert.equal(bay.ignored.length, 3);
  assert.equal(bay.shots.length, n, 'nothing was played');
  assert.equal(JSON.stringify(bay.match.state().players.map((p) => [p.id, p.strokes, p.ball, p.charges])), state, 'nothing was counted or spent');
  // ... and the rival's turn goes on to its own one shot
  bay.run(() => bay.shots.length > n);
  assert.deepEqual([bay.shots[n].playerId, bay.shots[n].source], ['rival:prudence', 'bot']);
  // the other way round: a rival's swing when the rival is not up is dropped too
  untilHuman(bay);
  if (bay.match.active && bay.up === HANA.id) {
    const m = bay.shots.length;
    assert.equal(bay.playShot(IRON, null, null, 'bot'), null);
    assert.equal(bay.shots.length, m);
    assert.equal(bay.driver.owns, false);
  }
});

test('the beats of a turn, and skip: the wait and the lining up are cut short, the swing is still one swing', () => {
  const beats = { ...BEATS, pageMs: 0 };
  const bay = rivalOnTheTee('sly', { beats, format: 'bo3', stages: ['sakura-garden', 'lagoon-island', 'pharaohs-gate'] });
  assert.equal(bay.up, 'rival:sly');
  const t0 = bay.clock;
  const phases = [];
  const n = bay.shots.length;
  bay.run(() => { const t = bay.driver.turn; if (t && phases[phases.length - 1] !== t.phase) phases.push(t.phase); return bay.shots.length > n; });
  assert.deepEqual(phases, ['wait', 'think', 'lineup'], 'the shot before keeps the screen, it thinks, it lines up, it swings');
  const full = bay.clock - t0;
  assert.ok(full >= beats.turnMs + beats.thinkMinMs + beats.lineUpMs, `a turn takes ${full} ms of the clock`);
  assert.ok(bay.shots[n].plan && typeof bay.shots[n].plan.text === 'string' && bay.shots[n].plan.text.length > 3, 'while it lines up it says what it is doing');

  // the same again, skipped at every beat
  assert.equal(dinkUntilRival(bay, 'sly'), true, 'the rival comes up again');
  {
    const t1 = bay.clock, m = bay.shots.length;
    assert.equal(bay.driver.turn.phase, 'wait');
    assert.equal(bay.driver.skip(), true);
    assert.equal(bay.driver.turn.phase, 'think', 'skip ends the wait at once');
    bay.run(() => bay.shots.length > m);
    assert.equal(bay.shots.length, m + 1, 'still exactly one swing');
    assert.ok(bay.clock - t1 < 50, `skipped, the turn took ${bay.clock - t1} ms of the clock`);
  }
  assert.equal(bay.driver.skip(), bay.driver.turn !== null, 'nothing to skip when the rival is not up');
});

test('the page can end the wait early; without it the wait runs to its limit and the turn still comes', () => {
  const beats = { ...BEATS };
  const fresh = createBay({ players: [HANA, 'gale'], stages: ['sakura-garden'], seed: 4, beats, options: { powerups: 'off' } });
  untilHuman(fresh);
  assert.equal(fresh.driver.free(), false, 'nothing to free while the player is up');
  const bay = rivalOnTheTee('gale', { beats });
  const t0 = bay.clock, n = bay.shots.length;
  assert.equal(bay.driver.turn.phase, 'wait');
  assert.equal(bay.driver.free(), true);
  assert.equal(bay.driver.free(), false, 'once');
  bay.run(() => bay.shots.length > n);
  assert.ok(bay.clock - t0 <= beats.turnMs + beats.thinkMinMs + beats.lineUpMs + 50, `freed, the swing came after ${bay.clock - t0} ms`);
  // v6.2 the page frees it when its turn banner has gone: then only freeMs more (the banner was
  // the moment), and the line-up is long enough for the figure's run into its swing
  assert.ok(bay.clock - t0 >= beats.freeMs + beats.thinkMinMs + beats.lineUpMs && bay.clock - t0 <= beats.freeMs + BUDGET_MS + beats.lineUpMs + 50, `freed: ${bay.clock - t0} ms`);
  assert.ok(BEATS.freeMs < BEATS.turnMs && BEATS.freeMs <= 500);
  assert.ok(BEATS.lineUpMs >= 3800 && BEATS.lineUpMs <= 4500, 'the line-up has room for a waggle, a look and the press');
  {
    // beats given without freeMs (BIRDIE_RIVAL_BEATS_MS): the wait after free() is the turn banner's, as it was
    const held = rivalOnTheTee('gale', { beats: { turnMs: 900, holdMs: 0, pageMs: 0, thinkMinMs: 0, lineUpMs: 0, maxWaitMs: 0, retryMs: 0 } });
    const t2 = held.clock, k = held.shots.length;
    if (held.driver.turn && held.driver.turn.phase === 'wait') {
      held.driver.free();
      held.run(() => held.shots.length > k);
      assert.ok(held.clock - t2 >= 900, `${held.clock - t2} ms`);
    }
  }
  // how long a shot keeps the screen: its flight and roll, and the moment the result stays up
  assert.equal(screenMs({ sim: { points: [{ t: 0 }, { t: 6.5 }] } }), 6500 + BEATS.holdMs);
  assert.equal(screenMs({ sim: { points: [{ t: 60 }] } }), BEATS.maxWaitMs, 'never longer than the limit');
  assert.equal(screenMs(null), BEATS.holdMs);
  assert.equal(BUDGET_MS, 1500);
});

test('a planning error falls back to a plain safe shot; a search out of time plays what it has; the match never stalls', () => {
  const real = P.plan;
  const warned = [];
  const bay = createBay({ players: ['dice', 'gale'], stages: ['sakura-garden', 'pharaohs-gate', 'lagoon-island'], format: 'bo3', seed: 5, log: { warn: (m) => warned.push(m), error: (m) => { throw new Error(m); } } });
  let calls = 0;
  P.plan = function* broken(sit) { calls++; if (calls % 2) throw new Error('boom'); return yield* real(sit); };
  try {
    const s = bay.finish();
    assert.equal(s.phase, 'done');
    assert.ok(s.winnerId, 'the match was played to a winner');
  } finally { P.plan = real; }
  assert.ok(bay.driver.stats.fallbacks >= 3, `${bay.driver.stats.fallbacks} turns fell back`);
  assert.equal(warned.filter((m) => /planning failed \(boom\): a plain safe shot instead/.test(m)).length, bay.driver.stats.fallbacks);
  assert.equal(bay.shots.filter((x) => !x.drop).length + bay.shots.filter((x) => x.drop).length, bay.driver.stats.turns, 'every turn ended in one shot (or one drop)');
  // a budget of nothing, on the real clock: every search is out of time at once and still answers
  const rushed = createBay({ players: ['isolde', 'caddie9'], stages: ['canyon-run'], seed: 6, budgetMs: 0, now: Date.now });
  const t0 = Date.now();
  const end = rushed.finish();
  assert.equal(end.phase, 'done');
  assert.ok(rushed.driver.stats.expired >= 4 && rushed.driver.stats.fallbacks === 0, 'out of time is not an error');
  assert.ok(rushed.driver.stats.maxPlanMs < 1500, `the slowest plan took ${rushed.driver.stats.maxPlanMs} ms`);
  assert.ok(Date.now() - t0 < 30000);
});

test('the budget: a full search by the hardest thinker on a heavy stage, sliced as the bay slices it, stays inside it', () => {
  // the real clock, the bay's own budget (1.5 s). This PC plans in about a third of that;
  // the assertion is the budget itself plus a slice, and that no search had to be cut.
  const bay = createBay({ players: ['isolde', 'caddie9'], stages: ['temple-run'], seed: 8, budgetMs: BUDGET_MS, now: Date.now });
  bay.finish();
  const st = bay.driver.stats;
  assert.ok(st.turns >= 4);
  assert.ok(st.maxPlanMs <= BUDGET_MS + 400, `the slowest of ${st.turns} plans took ${st.maxPlanMs} ms`);
  assert.equal(st.fallbacks, 0);
});

test('a fixed seed repeats the whole match, shot for shot; another seed is another match', () => {
  const play = (seed) => { const bay = createBay({ players: ['tilly', 'rosko'], stages: ['pharaohs-gate', 'sakura-garden', 'canyon-run'], format: 'bo3', seed }); const s = bay.finish(); return { bay, s }; };
  const a = play(42), b = play(42), c = play(43);
  const key = (x) => JSON.stringify(x.bay.shots.map((q) => [q.playerId, q.drop || [q.launch.speedMph, q.launch.vla, q.launch.hla, q.launch.spinAxis, q.ball, q.aim, Math.round(q.left * 10)]]));
  assert.equal(key(a), key(b));
  assert.deepEqual([a.s.winnerId, a.s.holeResults.map((h) => h.scores)], [b.s.winnerId, b.s.holeResults.map((h) => h.scores)]);
  assert.notEqual(key(a), key(c));
  assert.ok(a.bay.shots.length >= 8);
});

test('it plays the same game: a rocket hole\'s free ball, a stroke for water, the stroke limit, a sudden death', () => {
  // a rocket hole: the first stroke is played with the stage's ball for free, nothing is spent
  const sky = createBay({ players: ['gale', 'lin'], stages: ['sky-fortress'], seed: 7 });
  sky.finish();
  const firsts = ['rival:gale', 'rival:lin'].map((id) => sky.shots.find((s) => s.playerId === id));
  for (const s of firsts) assert.deepEqual([s.free, s.ball], [true, 'rocket']);
  assert.ok(sky.shots.filter((s) => s.free).length >= 2);
  // the island green over many seeds: balls find the water, each costs a stroke and play goes on
  let wetShots = 0, ended = 0;
  for (let seed = 20; seed < 32; seed++) {
    const bay = createBay({ players: ['buzz', 'mo'], stages: ['lagoon-island'], seed, options: { powerups: 'off' } });
    const s = bay.finish();
    if (s.phase === 'done' && s.winnerId) ended++;
    wetShots += bay.shots.filter((x) => x.water).length;
    for (const x of bay.shots.filter((q) => q.water)) assert.equal(x.penalty, 1);
    assert.equal(bay.shots.length, bay.driver.stats.turns, 'no turn without its shot');
  }
  assert.equal(ended, 12, 'every match finished');
  assert.ok(wetShots >= 6, `${wetShots} balls in the lagoon`);
  // two good ones on a short hole tie it often: the sudden death on an arena is the rivals' to play too
  let sudden = 0;
  for (let seed = 40; seed < 48; seed++) {
    const bay = createBay({ players: ['isolde', 'caddie9'], stages: ['sakura-garden'], seed, options: { powerups: 'off' } });
    const s = bay.finish();
    assert.ok(s.phase === 'done' && s.winnerId);
    const tb = bay.shots.filter((x) => x.phase === 'tiebreak');
    if (tb.length) { sudden++; assert.ok(tb.length >= 2 && tb.length % 2 === 0 && tb.every((x) => x.source === 'bot' && x.stage === 'thunder-dome' && Math.round(x.from) === Math.round(tb[0].from)), 'one ball each a round, from the arena\'s tee'); assert.equal(s.reason, 'tiebreak'); }
  }
  assert.ok(sudden >= 1, 'a tied hole went to sudden death, and the rivals played it');
});

test('each spends its power-ups its own way: early, kept for the hole that decides it, a trick on the player', () => {
  const games = (id, n = 6) => Array.from({ length: n }, (_, i) => { const bay = createBay({ players: [id, 'prudence'], stages: ['pharaohs-gate', 'frostbite-ridge', 'canyon-run'], format: 'bo3', seed: 300 + i }); bay.finish(); return bay; });
  const mine = (bay, id) => bay.shots.filter((s) => s.playerId === `rival:${id}` && s.ball && !s.free);
  // the collector: plain balls until the hole that can end the match
  const magnus = games('magnus');
  const hoarded = magnus.flatMap((b) => mine(b, 'magnus'));
  assert.ok(hoarded.length >= 3, `the collector played ${hoarded.length} power-ups`);
  assert.ok(hoarded.every((s) => s.decider), 'every one of them on a hole that could decide the match');
  // the streamer: on the first hole, in most matches
  const tilly = games('tilly');
  assert.ok(tilly.filter((b) => mine(b, 'tilly').some((s) => s.hole === 1)).length >= 4, 'the streamer spends on the first hole');
  assert.ok(tilly.flatMap((b) => mine(b, 'tilly')).some((s) => !s.decider));
  // nobody spends more than the loadout holds, or the same ball twice
  for (const b of [...magnus, ...tilly]) for (const id of ['magnus', 'tilly', 'prudence']) {
    const balls = mine(b, id).map((s) => s.ball);
    assert.ok(balls.length <= 3 && new Set(balls).size === balls.length, `${id}: ${balls}`);
  }
  // the hustler plays a trick on the PLAYER early (never on another rival: it has no player to needle there)
  const bay = createBay({ players: [HANA, 'sly'], stages: ['pharaohs-gate'], seed: 9 });
  let cursed = false;
  for (let guard = 0; guard < 40 && bay.match.active; guard++) {
    untilHuman(bay);
    if (!bay.match.active) break;
    const me = bay.match.state().players.find((p) => p.id === HANA.id);
    if (me.cursedWith) cursed = true;
    bay.playShot(IRON, null, null, null);
  }
  assert.equal(cursed, true, 'the hustler cast a trick on the player');
  const sly = bay.match.state().players.find((p) => p.id === 'rival:sly');
  assert.ok(sly.usedPowerups.some((id) => rivalById('sly').balls.trickLikes.includes(id)));
  assert.ok(magnus.every((b) => b.match.state().players.every((p) => !p.cursedWith)));
});
