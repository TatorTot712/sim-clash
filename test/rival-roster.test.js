'use strict';
// v5:rival The roster (lib/rivals.js), what the rivals say (lib/rival-lines.js), the swing
// model (lib/rival-swing.js), the talk (lib/rival-talk.js), the ladder (lib/rival-store.js)
// and the list of art and voice files (lib/rival-mode.js rivalAssets).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { RIVALS, EXPRESSIONS, EVENTS, LINE_MAX, rivalById, isRivalId, seatId, publicRival, lineText, linesOf, allLines } = require('../lib/rivals');
const { LINES } = require('../lib/rival-lines');
const SW = require('../lib/rival-swing');
const T = require('../lib/rival-talk');
const { createRivalStore, starsFor } = require('../lib/rival-store');
const { rivalAssets, voiceUrl } = require('../lib/rival-mode');
const { POWERUPS } = require('../lib/arcade');
const { COURSES } = require('../tools/arcade-holes/courses.js');
const { RIVAL_FORMATS, MATCH_FORMATS } = require('../lib/match');

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) * (v - m)))); };

// ---------------------------------------------------------------- the roster

test('twelve rivals, level 1 to 12, bosses at 4, 8 and 12, every one complete', () => {
  assert.equal(RIVALS.length, 12);
  assert.deepEqual(RIVALS.map((r) => r.level), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(RIVALS.filter((r) => r.boss).map((r) => r.level), [4, 8, 12]);
  assert.equal(new Set(RIVALS.map((r) => r.id)).size, 12);
  assert.equal(new Set(RIVALS.map((r) => r.name)).size, 12);
  assert.equal(new Set(RIVALS.map((r) => r.color)).size, 12, 'a colour of its own each');
  const balls = new Set(POWERUPS.filter((p) => p.kind === 'ball').map((p) => p.id));
  const tricks = new Set(POWERUPS.filter((p) => p.kind === 'trick').map((p) => p.id));
  const stages = new Set(COURSES.map((c) => c.id));
  for (const r of RIVALS) {
    assert.match(r.id, /^[a-z0-9]+$/, r.id);
    for (const k of ['name', 'title', 'bio', 'style']) assert.ok(typeof r[k] === 'string' && r[k].length > 2, `${r.id}.${k}`);
    assert.ok(typeof r.emoji === 'string' && r.emoji.length >= 1);
    assert.match(r.color, /^#[0-9a-f]{6}$/);
    for (const k of ['driverMph', 'speedSd', 'dirSd', 'axisSd', 'vlaSd', 'mishit', 'puttLine', 'puttPace']) assert.ok(r.swing[k] > 0, `${r.id}.swing.${k}`);
    for (const k of ['aims', 'samples', 'keep', 'self', 'wind', 'trouble', 'risk', 'read']) assert.ok(Number.isFinite(r.plan[k]), `${r.id}.plan.${k}`);
    assert.ok(['driver', 'fit'].includes(r.plan.teeClub) && [0, 1, 2].includes(r.plan.shortcuts) && typeof r.plan.layups === 'boolean');
    assert.ok(['early', 'even', 'hoard', 'clutch'].includes(r.balls.use) && ['early', 'clutch', 'never'].includes(r.balls.tricks));
    assert.ok(r.balls.likes.length && r.balls.likes.every((id) => balls.has(id)), `${r.id} likes balls of the catalogue`);
    assert.ok(r.balls.trickLikes.every((id) => tricks.has(id)));
    assert.equal(r.balls.tricks === 'never', r.balls.trickLikes.length === 0);
    assert.ok(RIVAL_FORMATS[r.match.format] || MATCH_FORMATS[r.match.format], `${r.id} plays a format the engine has`);
    assert.equal(r.match.format, r.boss ? 'bo5' : 'bo3', 'a boss plays the longer match');
    assert.ok(r.match.stages.length >= (r.boss ? 5 : 3) && r.match.stages.every((id) => stages.has(id)), `${r.id}'s stages are stages of the tour`);
    assert.ok(r.match.coins > 0);
    assert.ok(Object.isFrozen(r) && Object.isFrozen(r.swing) && Object.isFrozen(r.plan));
  }
  assert.deepEqual(EXPRESSIONS, ['idle', 'smug', 'laugh', 'shock', 'sulk', 'focus']);
  assert.equal(rivalById('rival:dice'), rivalById('dice'));
  assert.equal(rivalById('nobody'), null);
  assert.deepEqual([isRivalId('rival:dice'), isRivalId('dice'), isRivalId('rival:nobody'), isRivalId(null)], [true, false, false, false]);
  assert.equal(seatId(RIVALS[0]), 'rival:buzz');
  const pub = publicRival(RIVALS[3]);
  assert.deepEqual([pub.id, pub.level, pub.boss, pub.format, pub.seat, 'swing' in pub, 'plan' in pub], ['rosko', 4, true, 'bo5', 'rival:rosko', false, false]);
});

test('the ends are right and the curve is smooth: level 1 is a beginner, level 12 a tour player', () => {
  const [first, last] = [RIVALS[0], RIVALS[11]];
  assert.ok(first.swing.driverMph >= 88 && first.swing.driverMph <= 100, 'a beginner\'s driver: 90 to 100 mph of ball speed');
  assert.ok(first.swing.mishit >= 0.3 && first.plan.aims === 0 && first.plan.self <= 0.4 && first.plan.wind === 0, 'lots of mishits, poor decisions');
  assert.ok(last.swing.driverMph >= 168 && last.swing.dirSd <= 1.8 && last.swing.mishit < 0.01, 'tour numbers');
  assert.ok(last.plan.self === 1 && last.plan.wind === 1 && last.plan.trouble === 1 && last.plan.read === 1, 'and the best head on the ladder');
  // what a level is worth in a swing: the scatter of a full shot. It falls all the way up
  // the ladder, but for the three who are built round a style and make it up elsewhere: the
  // wild long hitter (4), the straight short one (5), the putter with an ordinary long game (9).
  const spread = (r) => r.swing.dirSd + 20 * r.swing.speedSd + 10 * r.swing.mishit;
  const plain = RIVALS.filter((r) => !['rosko', 'prudence', 'lin'].includes(r.id));
  for (let i = 1; i < plain.length; i++) assert.ok(spread(plain[i]) < spread(plain[i - 1]), `${plain[i].id} (${spread(plain[i]).toFixed(2)}) scatters less than ${plain[i - 1].id} (${spread(plain[i - 1]).toFixed(2)})`);
  // putting gets better all the way, the green reader far ahead of her level
  const putts = RIVALS.filter((r) => r.id !== 'lin').map((r) => r.swing.puttLine);
  for (let i = 2; i < putts.length; i++) assert.ok(putts[i] < putts[i - 1], `putting at ${i}`);
  // planning grows with the level too
  for (let i = 1; i < 12; i++) assert.ok(RIVALS[i].plan.samples >= RIVALS[i - 1].plan.samples && RIVALS[i].plan.read >= RIVALS[i - 1].plan.read - 0.25, `planning at level ${i + 1}`);
});

test('skill is not the only difference: the styles are in the numbers the planner and the swing use', () => {
  const by = (id) => rivalById(id);
  assert.equal(by('rosko').swing.driverMph, Math.max(...RIVALS.slice(0, 9).map((r) => r.swing.driverMph)), 'nobody below level 10 hits it as far as the bomber of level 4');
  assert.ok(by('rosko').swing.dirSd > by('prudence').swing.dirSd * 2, 'and wild');
  assert.equal(by('prudence').swing.dirSd, Math.min(...RIVALS.slice(0, 9).map((r) => r.swing.dirSd)), 'the plodder is the straightest of the first nine');
  assert.ok(by('prudence').plan.risk === Math.min(...RIVALS.map((r) => r.plan.risk)) && by('prudence').plan.shortcuts === 0 && by('prudence').plan.layups);
  assert.ok(by('dice').plan.risk === Math.max(...RIVALS.map((r) => r.plan.risk)) && by('dice').plan.shortcuts === 2 && !by('dice').plan.layups);
  assert.equal(by('lin').swing.puttLine, Math.min(...RIVALS.map((r) => r.swing.puttLine)), 'the best putter on the ladder');
  assert.ok(by('gale').plan.wind === 1 && RIVALS.slice(0, 6).every((r) => r.plan.wind < 1), 'the first to allow for all of the wind');
  assert.deepEqual(RIVALS.filter((r) => r.balls.use === 'hoard').map((r) => r.id), ['magnus']);
  assert.deepEqual(RIVALS.filter((r) => r.balls.tricks === 'early').map((r) => r.id), ['tilly', 'sly']);
});

// ---------------------------------------------------------------- the lines

test('the lines: every event for every character, stable ids, no duplicates, each one fits the bubble, all clean', () => {
  const all = allLines();
  assert.equal(new Set(all.map((l) => l.id)).size, all.length, 'no id twice');
  assert.equal(new Set(all.map((l) => l.text)).size, all.length, 'no line twice, anywhere');
  assert.deepEqual(Object.keys(LINES), RIVALS.map((r) => r.id));
  for (const r of RIVALS) {
    const mine = all.filter((l) => l.character === r.id);
    assert.ok(mine.length >= 30 && mine.length <= 60, `${r.id} has ${mine.length} lines`);
    for (const e of EVENTS) assert.ok(linesOf(r.id, e).length >= 1, `${r.id} has a line for ${e}`);
    for (const e of ['great', 'poor', 'duff', 'ownGreat', 'ownPoor']) assert.ok(linesOf(r.id, e).length >= 3, `${r.id}: the common event ${e} has three`);
    assert.deepEqual(Object.keys(LINES[r.id]).sort(), [...EVENTS].sort(), `${r.id}: no event that is not an event`);
  }
  for (const l of all) {
    assert.equal(l.id, `${l.character}.${l.event}.${l.index}`);
    assert.ok(typeof l.text === 'string' && l.text.length >= 3 && l.text.length <= LINE_MAX, `${l.id}: ${l.text.length} characters`);
    assert.equal(lineText(l.id), l.text);
    assert.doesNotMatch(l.text, /\b(damn|hell|crap|sucks?|sucked|shut up|stupid|idiot|loser|ass|piss|bloody)\b/i, `${l.id} is clean`);
    assert.doesNotMatch(l.text, /[—–]/, `${l.id}: no long dashes`);
  }
  assert.equal(lineText('buzz.intro.99'), null);
  assert.equal(lineText('nobody.intro.0'), null);
});

// ---------------------------------------------------------------- the swing model

test('a seeded source repeats; another seed does not', () => {
  const a = SW.seeded(7), b = SW.seeded(7), c = SW.seeded(8);
  const xs = Array.from({ length: 5 }, () => a());
  assert.deepEqual(xs, Array.from({ length: 5 }, () => b()));
  assert.notDeepEqual(xs, Array.from({ length: 5 }, () => c()));
  assert.ok(xs.every((v) => v >= 0 && v < 1));
  assert.deepEqual(SW.seeded('m1:swing')(), SW.seeded('m1:swing')());
});

test('the bag scales from the driver: slower through the whole bag, a touch higher, a little less spin', () => {
  const slow = SW.bagOf(RIVALS[0]), fast = SW.bagOf(RIVALS[11]);
  assert.equal(slow.DR.speedMph, RIVALS[0].swing.driverMph);
  assert.equal(fast.DR.speedMph, RIVALS[11].swing.driverMph);
  for (let i = 1; i < SW.CLUBS.length; i++) assert.ok(slow[SW.CLUBS[i]].speedMph < slow[SW.CLUBS[i - 1]].speedMph, 'each club shorter than the one before');
  assert.ok(slow.I7.speedMph < fast.I7.speedMph && slow.I7.vla > fast.I7.vla && slow.I7.totalSpin < fast.I7.totalSpin);
  const half = SW.nominal(fast, 'SW', 0.5);
  assert.ok(Math.abs(half.speedMph - fast.SW.speedMph * 0.5) < 1e-9 && half.vla > fast.SW.vla && half.totalSpin < fast.SW.totalSpin, 'a partial swing: slower, a touch higher, less spin');
});

test('the swing model: over many seeded swings the scatter is the rival\'s own, and mishits come as often as it says', () => {
  for (const r of [RIVALS[0], RIVALS[4], RIVALS[7], RIVALS[11]]) {
    const random = SW.seeded(`dist:${r.id}`);
    const bag = SW.bagOf(r);
    const n = 6000;
    const shots = Array.from({ length: n }, () => SW.swing(r, { launch: SW.nominal(bag, 'DR', 1) }, SW.draw(random)));
    const clean = shots.filter((s) => !s.mishit).map((s) => s.launch);
    const rate = (n - clean.length) / n;
    assert.ok(Math.abs(rate - r.swing.mishit) < 0.012 + r.swing.mishit * 0.12, `${r.id}: ${(rate * 100).toFixed(1)} % mishits for ${r.swing.mishit * 100} %`);
    assert.ok(Math.abs(mean(clean.map((l) => l.speedMph)) - r.swing.driverMph) < r.swing.driverMph * 0.006, `${r.id}: mean ball speed`);
    assert.ok(Math.abs(sd(clean.map((l) => l.speedMph)) / r.swing.driverMph - r.swing.speedSd) < r.swing.speedSd * 0.08, `${r.id}: speed scatter`);
    assert.ok(Math.abs(mean(clean.map((l) => l.hla))) < r.swing.dirSd * 0.06 && Math.abs(sd(clean.map((l) => l.hla)) - r.swing.dirSd) < r.swing.dirSd * 0.08, `${r.id}: direction scatter`);
    assert.ok(Math.abs(sd(clean.map((l) => l.spinAxis)) - r.swing.axisSd) < r.swing.axisSd * 0.08, `${r.id}: spin axis scatter`);
    assert.ok(Math.abs(sd(clean.map((l) => l.vla)) - r.swing.vlaSd) < r.swing.vlaSd * 0.1, `${r.id}: launch angle scatter`);
    // a mishit is a real one: a top (low and slow), a fat one (slow), a shank (well offline)
    for (const s of shots.filter((x) => x.mishit)) {
      if (s.mishit === 'top') assert.ok(s.launch.vla <= 5 && s.launch.speedMph < r.swing.driverMph * 0.82);
      if (s.mishit === 'fat') assert.ok(s.launch.speedMph < r.swing.driverMph * 0.82);
      if (s.mishit === 'shank') assert.ok(Math.abs(s.launch.hla) >= 16);
    }
    if (r.swing.mishit > 0.1) assert.deepEqual([...new Set(shots.map((s) => s.mishit).filter(Boolean))].sort(), ['fat', 'shank', 'top']);
  }
});

test('putts have a scatter of their own: the start line and the pace, per rival', () => {
  const ideal = { speedMph: 6, distM: 5 };
  for (const r of [RIVALS[0], RIVALS[8], RIVALS[11]]) {
    const random = SW.seeded(`putt:${r.id}`);
    const putts = Array.from({ length: 5000 }, () => SW.putt(r, ideal, SW.draw(random)).launch);
    assert.ok(Math.abs(sd(putts.map((l) => l.hla)) - r.swing.puttLine) < r.swing.puttLine * 0.08, `${r.id}: start line`);
    const grow = 1 + 5 / 30;
    assert.ok(Math.abs(sd(putts.map((l) => l.speedMph / (6 * SW.PUTT_TARGET))) - r.swing.puttPace * grow) < r.swing.puttPace * 0.1, `${r.id}: pace`);
    assert.ok(putts.every((l) => l.vla === 0 && l.totalSpin === 0));
  }
  // a longer putt is harder to pace; a rival that knows itself less imagines a better stroke
  const e = { zs: 1, zd: 1, za: 0, zv: 0, um: 1, uk: 1, ub: 1 };
  assert.ok(SW.putt(RIVALS[0], { speedMph: 6, distM: 20 }, e).launch.speedMph / 6 > SW.putt(RIVALS[0], { speedMph: 6, distM: 2 }, e).launch.speedMph / 6);
  assert.ok(Math.abs(SW.putt(RIVALS[0], ideal, e, { self: 0.3 }).launch.hla) < Math.abs(SW.putt(RIVALS[0], ideal, e).launch.hla));
});

test('the same errors give the same swing: a plan can be compared on swings it shares with the others', () => {
  const r = RIVALS[5], bag = SW.bagOf(r);
  const e = SW.draw(SW.seeded(3));
  assert.deepEqual(SW.swing(r, { launch: SW.nominal(bag, 'I7', 1) }, e), SW.swing(r, { launch: SW.nominal(bag, 'I7', 1) }, e));
  const believed = SW.swing(r, { launch: SW.nominal(bag, 'I7', 1) }, { ...e, um: 1 }, 0.5), real = SW.swing(r, { launch: SW.nominal(bag, 'I7', 1) }, { ...e, um: 1 }, 1);
  assert.ok(Math.abs(believed.launch.hla) < Math.abs(real.launch.hla), 'what it believes of itself is straighter than what it is');
  assert.deepEqual(SW.ballData({ speedMph: 101.26, vla: 12.34, hla: -1.26, totalSpin: 2999.6, spinAxis: 0.04 }), { Speed: 101.3, VLA: 12.3, HLA: -1.3, TotalSpin: 3000, SpinAxis: 0 });
});

// ---------------------------------------------------------------- the talk

const shot = (o = {}) => ({ penalty: 0, note: '', sim: { isPutt: false, events: [] }, arcade: { grade: 'GOOD', tags: [], facts: {} }, ...o });

test('a shot is read from the grade the game gave it, not judged again', () => {
  assert.equal(T.shotEvent(shot({ arcade: { grade: 'PERFECT', tags: [] } })), 'great');
  assert.equal(T.shotEvent(shot({ arcade: { grade: 'GOOD', tags: [] } })), 'good');
  assert.equal(T.shotEvent(shot({ arcade: { grade: 'OK', tags: [] } })), null);
  assert.equal(T.shotEvent(shot({ arcade: { grade: 'MISS', tags: [] } })), 'poor');
  assert.equal(T.shotEvent(shot({ arcade: { grade: 'MISS', tags: ['mishit'] } })), 'duff');
  assert.equal(T.shotEvent(shot({ arcade: { grade: 'OK', tags: [] }, stray: true })), 'duff');
  assert.equal(T.shotEvent(shot({ penalty: 1, note: 'Water — lateral drop (+1)', arcade: { grade: 'DISASTER', tags: ['water'] } })), 'water');
  assert.equal(T.shotEvent(shot({ penalty: 1, note: 'Out of bounds — drop where it left (+1)', arcade: { grade: 'DISASTER', tags: ['ob'] } })), 'ob');
  assert.equal(T.shotEvent(shot({ sim: { isPutt: false, events: [{ type: 'tree' }] }, arcade: { grade: 'OK', tags: [] } })), 'trees');
  assert.equal(T.shotEvent(shot({ sim: { isPutt: true, events: [{ type: 'holed' }] }, arcade: { grade: 'PERFECT', tags: ['holed'], facts: { fromFt: 12 } } })), 'holed');
  assert.equal(T.shotEvent(shot({ sim: { isPutt: true, events: [] }, arcade: { grade: 'OK', tags: ['putt', 'tap-in'], facts: { fromFt: 6 } } })), 'missedShort');
  assert.equal(T.shotEvent(shot({ sim: { isPutt: true, events: [] }, arcade: { grade: 'OK', tags: ['putt'], facts: { fromFt: 40 } } })), null, 'a long putt that misses is nothing to crow about');
  // the rival's own
  assert.equal(T.shotEvent(shot({ arcade: { grade: 'GREAT', tags: [] } }), 'rival'), 'ownGreat');
  assert.equal(T.shotEvent(shot({ penalty: 1, note: 'Water', arcade: { grade: 'DISASTER', tags: [] } }), 'rival'), 'ownPoor');
  assert.equal(T.shotEvent(shot({ arcade: { grade: 'OK', tags: [] } }), 'rival'), null);
  assert.equal(T.shotEvent(null), null);
});

const mstate = (o = {}) => ({ id: 'm1', phase: 'play', holeNumber: 1, holesPlayed: 0, maxHoles: 3, matchPoint: null, stage: { kind: 'stage' }, events: [], holeResults: [], winnerId: null, aborted: false,
  players: [{ id: 'p1', holesWon: 0 }, { id: 'rival:sly', holesWon: 0, rival: { id: 'sly' } }], ...o });

test('the match is read from its own state: the intro, the last hole, the lead, a trick, the end', () => {
  const ev = (a, b) => T.matchEvents(a, b, 'rival:sly').map((e) => e.event);
  assert.deepEqual(ev(null, mstate({ phase: 'intro' })), ['intro']);
  assert.deepEqual(ev(mstate({ phase: 'intro' }), mstate({ phase: 'play' })), []);
  assert.deepEqual(ev(mstate({ phase: 'loading', holesPlayed: 2, holeNumber: 3 }), mstate({ phase: 'intro', holesPlayed: 2, holeNumber: 3 })), ['lastHole']);
  assert.deepEqual(ev(mstate({ phase: 'loading', holesPlayed: 1, holeNumber: 2 }), mstate({ phase: 'intro', holesPlayed: 1, holeNumber: 2, matchPoint: 'p1' })), ['lastHole'], 'match point is a last hole too');
  assert.deepEqual(ev(mstate({ phase: 'loading', holesPlayed: 1, holeNumber: 2 }), mstate({ phase: 'intro', holesPlayed: 1, holeNumber: 2, stage: { kind: 'tiebreak' } })), [], 'a sudden death is no new hole');
  // the lead
  const won = (a, b) => mstate({ holeResults: Array.from({ length: a + b }, () => ({})), players: [{ id: 'p1', holesWon: a }, { id: 'rival:sly', holesWon: b, rival: { id: 'sly' } }] });
  assert.deepEqual(T.matchEvents(won(0, 0), won(1, 0), 'rival:sly'), [{ event: 'leadChange', leads: false }]);
  assert.deepEqual(T.matchEvents(won(1, 0), won(1, 1), 'rival:sly'), [], 'level again is no lead');
  assert.deepEqual(T.matchEvents(won(1, 1), won(1, 2), 'rival:sly'), [{ event: 'ahead' }], 'the rival in front: its "ahead" line (the leadChange lines are for the player going in front)');
  assert.deepEqual(T.matchEvents(won(1, 2), won(2, 2), 'rival:sly'), [], 'level again');
  assert.deepEqual(T.matchEvents(won(2, 2), won(3, 2), 'rival:sly'), [{ event: 'leadChange', leads: false }]);
  assert.deepEqual(ev(won(1, 2), won(1, 3)), ['ahead']);
  assert.deepEqual(ev(won(1, 0), won(2, 0)), ['behind']);
  assert.equal(T.leadOf(won(1, 3), 'rival:sly'), 2);
  // a trick on the rival, and only a new one
  const cast = mstate({ events: [{ seq: 5, type: 'trick-cast', playerId: 'p1', targetId: 'rival:sly', id: 'gust' }] });
  assert.deepEqual(ev(mstate({ events: [{ seq: 4, type: 'turn' }] }), cast), ['tricked']);
  assert.deepEqual(ev(cast, cast), []);
  assert.deepEqual(ev(mstate(), mstate({ events: [{ seq: 5, type: 'trick-cast', playerId: 'rival:sly', targetId: 'p1', id: 'gust' }] })), [], 'its own trick is not a trick on it');
  // the end
  assert.deepEqual(ev(mstate(), mstate({ phase: 'done', winnerId: 'rival:sly' })), ['win']);
  assert.deepEqual(ev(mstate(), mstate({ phase: 'done', winnerId: 'p1' })), ['lose']);
  assert.deepEqual(ev(mstate(), mstate({ phase: 'done', winnerId: null, aborted: true })), []);
  assert.deepEqual(ev(mstate({ phase: 'done', winnerId: 'p1' }), mstate({ phase: 'done', winnerId: 'p1' })), [], 'said once');
  assert.deepEqual(ev(null, mstate({ players: [{ id: 'p1', holesWon: 0 }, { id: 'p2', holesWon: 0 }] })), [], 'no rival in the match: nothing');
});

test('the picker never says a line twice in a match, and falls quiet rather than repeat', () => {
  for (const r of RIVALS) {
    const talk = T.createTalk({ rival: r, seed: `no-repeat:${r.id}` });
    const said = [];
    const events = ['intro', ...Array.from({ length: 150 }, (_, i) => ['duff', 'great', 'water', 'poor', 'ownGreat', 'ownPoor', 'holed', 'good', 'leadChange', 'trees'][i % 10]), 'lose'];
    for (const e of events) {
      const out = talk.react(e, { shot: T.CLASS[e] !== 'must' });
      if (out && out.line) said.push(out.line.id);
    }
    assert.equal(new Set(said).size, said.length, `${r.id} repeated itself`);
    assert.ok(said.length >= 15, `${r.id} said ${said.length} lines`);
    assert.ok(said.every((id) => id.startsWith(`${r.id}.`)), 'only its own lines');
    assert.equal(said[0].split('.')[1], 'intro');
    // every duff line has been used: the next duff borrows a poor line or says nothing, never a used one
    assert.ok(linesOf(r.id, 'duff').every((id) => said.includes(id)));
  }
});

test('it always answers the moments that matter, and a plain shot less often', () => {
  const count = (event, n = 400, seed = 1) => {
    let lines = 0, run = 0, longest = 0;
    // (a fresh talk every few shots, so running out of lines does not hide the rate)
    for (let i = 0; i < n; i++) {
      if (i % 3 === 0) { var talk = T.createTalk({ rival: RIVALS[1 + (i % 11)], seed: `${seed}:${i}` }); talk.react('intro'); talk.react('good', { shot: true }); run = 0; }   // eslint-disable-line no-var
      const out = talk.react(event, { shot: true });
      if (out && out.line) { lines++; run++; longest = Math.max(longest, run); } else run = 0;
    }
    return { rate: lines / n, longest };
  };
  // v6: the rivals talk more ("they hardly ever say anything"): a loud event is always spoken to
  const big = count('water'), small = count('good');
  assert.ok(big.rate > 0.9, `a loud event is spoken to (${big.rate.toFixed(2)})`);
  assert.ok(small.rate > 0.15 && small.rate < big.rate * 0.7, `a plain one less often (${small.rate.toFixed(2)})`);
  assert.equal(small.longest, 1, 'a plain shot is never spoken to twice running');
  // a line about the match itself is always said
  for (const e of ['intro', 'lastHole', 'tricked', 'win', 'lose', 'leadChange']) {
    const talk = T.createTalk({ rival: RIVALS[2], seed: e });
    talk.react('water', { shot: true });
    assert.ok(talk.react(e).line, `${e} is said`);
  }
  // the first shot after the intro is spoken to when it is a loud one; a plain shot straight after a line is not
  const talk = T.createTalk({ rival: RIVALS[2], seed: 4 });
  assert.ok(talk.react('intro').line);
  assert.ok(talk.react('water', { shot: true }).line, 'a loud shot right after the intro');
  assert.equal(talk.react('good', { shot: true }).line, null, 'a plain one straight after a line is let pass');
  // and no line is ever said twice in a match, however much there is to say
  const ids = [];
  for (let i = 0; i < 60; i++) { const out = talk.react(i % 2 ? 'water' : 'duff', { shot: true }); if (out && out.line) ids.push(out.line.id); }
  assert.equal(new Set(ids).size, ids.length, 'never a repeat');
});

test('the face always reacts; TRASH TALK off hides the words and changes nothing else', () => {
  const on = T.createTalk({ rival: RIVALS[7], seed: 9 }), off = T.createTalk({ rival: RIVALS[7], seed: 9, setting: 'off' });
  const seq = ['intro', 'great', 'duff', 'water', 'ownPoor', 'leadChange', 'lose'];
  const a = seq.map((e) => on.react(e, { shot: T.CLASS[e] !== 'must', leads: false }));
  const b = seq.map((e) => off.react(e, { shot: T.CLASS[e] !== 'must', leads: false }));
  assert.deepEqual(b.map((x) => x.line), seq.map(() => null), 'off: never a line');
  assert.deepEqual(b.map((x) => x.expression), a.map((x) => x.expression), 'the same faces');
  assert.deepEqual(a.map((x) => x.expression), ['smug', 'shock', 'laugh', 'laugh', 'sulk', 'shock', 'sulk']);
  assert.deepEqual(off.used, on.used, 'and the same lines are spent, so switching it back mid-match repeats nothing');
  assert.equal(on.react('leadChange', { leads: true }).expression, 'smug');
  assert.equal(on.react('nonsense'), null);
  off.setting = 'on';
  assert.equal(off.setting, 'on');
  off.setting = 'loud';
  assert.equal(off.setting, 'on', 'there is no other setting');
  assert.deepEqual(T.SETTINGS, ['on', 'off']);
  // a rematch opens with what happened last time
  assert.equal(T.createTalk({ rival: RIVALS[0], seed: 1, last: 'won' }).react('intro').line.id, 'buzz.rematchWon.0');
  assert.equal(T.createTalk({ rival: RIVALS[0], seed: 1, last: 'lost' }).react('intro').line.id, 'buzz.rematchLost.0');
  assert.match(T.createTalk({ rival: RIVALS[0], seed: 1 }).react('intro').line.id, /^buzz\.intro\.\d$/);
  // the same seed, the same talk
  const x = T.createTalk({ rival: RIVALS[4], seed: 'same' }), y = T.createTalk({ rival: RIVALS[4], seed: 'same' });
  for (const e of ['intro', 'duff', 'great', 'duff', 'water']) assert.deepEqual(x.react(e, { shot: true }), y.react(e, { shot: true }));
});

// ---------------------------------------------------------------- the ladder

test('stars: a win, a win by two, a clean sweep with HELP off', () => {
  assert.equal(starsFor({ won: false, margin: -2, holesLost: 2 }), 0);
  assert.equal(starsFor({ won: true, margin: 1, holesLost: 1, help: 0 }), 1);
  assert.equal(starsFor({ won: true, margin: 2, holesLost: 1, help: 0 }), 2);
  assert.equal(starsFor({ won: true, margin: 2, holesLost: 0, help: 2 }), 2, 'a clean sweep with help is two');
  assert.equal(starsFor({ won: true, margin: 2, holesLost: 0, help: 0 }), 3);
  assert.equal(starsFor({ won: true, margin: 3, holesLost: 0, help: 0 }), 3);
});

test('the ladder: one rival at a time, a win opens the next, the best result is kept, and it is saved', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-rival-'));
  try {
    let t = 1000;
    const store = createRivalStore({ dataDir: dir, now: () => t++ });
    assert.equal(store.unlocked('p1'), 1);
    assert.deepEqual(store.ladder('p1').map((x) => x.locked), [false, ...Array(11).fill(true)]);
    assert.equal(store.lastOf('p1', 'buzz'), null);
    // a loss: nothing opens
    let r = store.record('p1', 'buzz', { won: false, margin: -1, holesLost: 2, help: 0 });
    assert.deepEqual(r, { firstWin: false, stars: 0, best: 0, coins: 0, unlocked: null });
    assert.equal(store.lastOf('p1', 'buzz'), 'won', 'the rival won the last one: it will say so');
    // the first win: coins once, the next rival
    r = store.record('p1', 'buzz', { won: true, margin: 1, holesLost: 1, help: 1 });
    assert.deepEqual(r, { firstWin: true, stars: 1, best: 1, coins: rivalById('buzz').match.coins, unlocked: 'mo' });
    assert.equal(store.unlocked('p1'), 2);
    assert.equal(store.lastOf('p1', 'buzz'), 'lost');
    // again, better: no coins, the stars and the margin go up; then worse: they stay
    r = store.record('p1', 'buzz', { won: true, margin: 2, holesLost: 0, help: 0 });
    assert.deepEqual(r, { firstWin: false, stars: 3, best: 3, coins: 0, unlocked: null });
    r = store.record('p1', 'buzz', { won: true, margin: 1, holesLost: 1, help: 0 });
    assert.deepEqual([r.stars, r.best], [1, 3]);
    assert.deepEqual(store.ladder('p1')[0], { id: 'buzz', level: 1, locked: false, beaten: true, wins: 3, losses: 1, bestMargin: 2, stars: 3, last: 'won' });
    // beating a rival out of order (a seat in a party, say) does not jump the ladder
    store.record('p1', 'sly', { won: true, margin: 2, holesLost: 0, help: 0 });
    assert.equal(store.unlocked('p1'), 2);
    assert.equal(store.record('p1', 'nobody', { won: true }), null);
    // each player their own ladder; help and the setting are kept too
    assert.equal(store.unlocked('p2'), 1);
    assert.equal(store.setHelp('p2', 7), 3);
    assert.equal(store.setTrashTalk('off'), 'off');
    assert.equal(store.setTrashTalk('loud'), 'on', 'on or off');
    store.setTrashTalk('off');
    // saved: a new store reads the same ladder
    const again = createRivalStore({ dataDir: dir });
    assert.deepEqual(again.ladder('p1'), store.ladder('p1'));
    assert.deepEqual([again.helpOf('p2'), again.helpOf('p1'), again.trashTalk, again.unlocked('p1')], [3, 0, 'off', 2]);
    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'rivals.json'), 'utf8'));
    assert.deepEqual(Object.keys(onDisk.players).sort(), ['p1', 'p2']);
    assert.equal(Object.keys(onDisk.players).some((id) => id.startsWith('rival:')), false, 'no rival has a record of its own');
    // the swing that decided a match can be taken back, and the ladder with it
    const snap = again.snapshot();
    again.record('p1', 'mo', { won: true, margin: 2, holesLost: 0, help: 0 });
    assert.equal(again.unlocked('p1'), 3);
    again.restore(snap);
    assert.equal(again.unlocked('p1'), 2);
    // a player who is removed takes their ladder with them
    again.forget('p1');
    assert.equal(again.unlocked('p1'), 1);
    assert.equal(createRivalStore({ dataDir: dir }).ladder('p1')[0].beaten, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  // a broken file is no ladder, not a crash
  const bad = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-rival-'));
  try {
    fs.writeFileSync(path.join(bad, 'rivals.json'), '{ not json');
    assert.equal(createRivalStore({ dataDir: bad, log: { warn() {} } }).unlocked('p1'), 1);
  } finally { fs.rmSync(bad, { recursive: true, force: true }); }
});

test('SIMCLASH_RIVALS=all opens all twelve for the run and writes nothing of it; any other value is inert', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-rival-dev-'));
  const was = process.env.SIMCLASH_RIVALS;
  const modeWith = (value) => {
    if (value === undefined) delete process.env.SIMCLASH_RIVALS; else process.env.SIMCLASH_RIVALS = value;
    const mode = require('../lib/rival-mode').create({
      ModeError: Error, dataDir: dir, game: {}, arcade: {}, broadcast() {}, liveMatch: () => null, pages: () => 0,
      leagues: { state: () => ({ players: [{ id: 'p1' }] }) },
    });
    mode._driver.stop();
    return mode;
  };
  try {
    // the store on its own
    const open = createRivalStore({ dataDir: dir, openAll: true });
    assert.equal(open.unlocked('p1'), 12);
    assert.deepEqual(open.ladder('p1').map((x) => x.locked), Array(12).fill(false));
    // a win out of order is kept as a win, and opens nothing on the real ladder
    assert.equal(open.record('p1', 'sly', { won: true, margin: 2, holesLost: 0, help: 0 }).unlocked, null);
    assert.deepEqual(open.record('p1', 'buzz', { won: true, margin: 1, holesLost: 1, help: 0 }).unlocked, 'mo');
    const onDisk = fs.readFileSync(path.join(dir, 'rivals.json'), 'utf8');
    assert.equal(/open|all/i.test(onDisk.replace(/"(sly|buzz)"/g, '')), false, 'nothing of the switch is in the file');
    assert.equal(createRivalStore({ dataDir: dir }).unlocked('p1'), 2, 'without the switch: what was earned');
    // through the mode: the environment variable
    for (const v of [undefined, '', '1', 'yes', 'some']) {
      const info = modeWith(v).info();
      assert.deepEqual([info.ladders.p1.filter((x) => !x.locked).length, 'allOpen' in info], [2, false], `SIMCLASH_RIVALS=${v}: inert`);
    }
    for (const v of ['all', 'ALL', ' all ']) {
      const info = modeWith(v).info();
      assert.deepEqual([info.ladders.p1.filter((x) => !x.locked).length, info.allOpen], [12, true], `SIMCLASH_RIVALS=${v}`);
    }
    assert.equal(fs.readFileSync(path.join(dir, 'rivals.json'), 'utf8'), onDisk, 'and the profile is as it was');
  } finally {
    if (was === undefined) delete process.env.SIMCLASH_RIVALS; else process.env.SIMCLASH_RIVALS = was;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the art and the voice files: only what is on disk is listed, so nothing missing is ever asked for', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-rival-art-'));
  try {
    assert.deepEqual(rivalAssets(dir), { portraits: {}, voice: {}, golfer: [] }, 'no files: text and badges only, and no figure at the ball');
    fs.mkdirSync(path.join(dir, 'buzz', 'voice'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'nobody'), { recursive: true });
    for (const f of ['idle.webp', 'laugh.webp', 'wink.webp', 'notes.txt']) fs.writeFileSync(path.join(dir, 'buzz', f), 'x');
    for (const f of ['buzz.intro.0.mp3', 'buzz.duff.2.mp3', 'mo.intro.0.mp3', 'buzz.intro.0.wav', 'readme.md']) fs.writeFileSync(path.join(dir, 'buzz', 'voice', f), 'x');
    fs.writeFileSync(path.join(dir, 'nobody', 'idle.webp'), 'x');
    const a = rivalAssets(dir);
    assert.deepEqual(a, { portraits: { buzz: ['idle', 'laugh'] }, voice: { buzz: ['buzz.duff.2', 'buzz.intro.0'] }, golfer: [] });
    // v6:golfer a rival with a model is listed, so the page draws it at its ball (and asks for no other)
    fs.writeFileSync(path.join(dir, 'buzz', 'golfer.glb'), 'x');
    fs.mkdirSync(path.join(dir, 'mo', 'golfer.glb'), { recursive: true });   // (a folder of that name is not a model)
    assert.deepEqual(rivalAssets(dir).golfer, ['buzz']);
    assert.equal(voiceUrl(a, 'buzz.intro.0'), '/arcade/rivals/buzz/voice/buzz.intro.0.mp3');
    assert.equal(voiceUrl(a, 'buzz.intro.1'), null, 'no file: no address, the line is text only');
    assert.equal(voiceUrl(a, 'mo.intro.0'), null, 'a file in another character\'s folder is not that line');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
