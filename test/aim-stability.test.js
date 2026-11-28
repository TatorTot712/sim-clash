'use strict';
// v5:clarity Once a shot is set up, nothing moves: not the ball, not the spot it is offered a
// drop to, not the aim line. The owner's report from the bay: after a ball in the rocks or
// the water "the ball is not on the green spot to hit off of and the aim line jumps around
// constantly".
//
// What that was (found by replaying the lineup's AUTO loop against the predictor on every
// stage: 194 of 7,380 lie and club pairs never settled, none of them on a fairway):
//   - the aim line: at a new lie the lineup aims where AUTO does and predicts again
//     (public/lineup.js _followAuto). AUTO's spot was read off the flight at the CURRENT aim.
//     From rocks or a bank one aim is stopped short and the next one flies, so the spot
//     flipped between the green and the fairway with every answer, 13 to 26 degrees apart,
//     and the line swung to and fro for as long as the ball lay there. lib/predict.js now
//     works the spot and the aim out from the lie and the club alone (autoSpot).
//   - the green spot: a lie no swing leaves is offered a FREE DROP, drawn as a green spot on
//     the hole's line, and the ball stayed in the rocks until somebody pressed R at the
//     keyboard. The HUD now takes that drop by itself (public/arcade/arcade.js
//     _autoFreeDrop; its rule is aim-readout.mjs freeDropKey, tested in aim-readout.test.mjs).
// Here: the server's side of both, on the stages themselves.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildCourse } = require('../tools/arcade-holes/courses.js');
const { Game } = require('../lib/game');

// A stage in a Game (as tools/arcade-dev/playability-core.cjs stageGame), its course built once.
const built = new Map();
function stageGame(id, assist = null) {
  if (!built.has(id)) built.set(id, buildCourse(id).course);
  const g = new Game();
  const warn = console.warn;
  console.warn = () => {};    // the course loader's notes are not this suite's
  try { g.setCourse(built.get(id)); } finally { console.warn = warn; }
  g.playAssist = assist;
  return g;
}
const P = require('../lib/playability');
const { predictShot } = require('../lib/predict');

const CLUBS = ['DR', 'I5', 'I7', 'PW'];
const AIMS = [0, 9.5, -14, 25];
const NEAR_YD = 40;   // public/map-frame.mjs: round the green the lineup does not follow AUTO

// The lineup's loop (public/lineup.js): aim where AUTO says, on half degrees, and ask again.
function follow(g, club, max = 8) {
  let aim = 0;
  const seen = [];
  for (let i = 0; i < max; i++) {
    const pred = predictShot(g, { club, aimOffset: aim, bag: null });
    const a = pred.aimAssist, spot = a && a.spot;
    seen.push(`${aim} -> ${a ? a.offsetDeg : '-'} (${spot ? spot.kind : '-'})`);
    if (pred.isPutt || !spot || spot.kind === 'pin' || pred.distToPinYd < NEAR_YD) return { settled: true, turns: i, seen };
    if (Math.abs(a.offsetDeg - aim) < 0.3) return { settled: true, turns: i, seen };
    aim = Math.max(-90, Math.min(90, Math.round(a.offsetDeg * 2) / 2));
  }
  return { settled: false, turns: max, seen };
}

// Everything a status update says about where the shot is played from.
const setUp = (s) => ({ ball: s.ball, lie: s.lie, aimDeg: s.aimDeg, aimOffset: s.aimOffset, canDrop: s.canDrop, rescue: s.rescue, drop: s.drop, distToPinYd: s.distToPinYd });

function lieAt(g, x, y, strokes = 1) {
  g.ball = { x, y };
  g.lie = g.surfaceAt(x, y);
  g.strokes = strokes;
  g.holed = false;
  g.aimOffset = 0;
}

// The same set-up however often it is asked for, and an aim that settles at once and is
// the same whatever aim the lineup happened to ask with.
function assertSteady(g, name) {
  const first = setUp(g.state());
  for (let i = 0; i < 4; i++) assert.deepEqual(setUp(g.state()), first, `${name}: status update ${i + 2} says what the first said`);
  assert.ok(!['water', 'ob'].includes(g.surfaceAt(first.ball.x, first.ball.y)), `${name}: the ball is somewhere it can be played from`);
  if (first.drop) {
    assert.ok(['fairway', 'tee'].includes(g.surfaceAt(first.drop.x, first.drop.y)), `${name}: the drop spot is on mown ground`);
    assert.equal(first.drop.free, first.rescue, `${name}: a dead lie's drop is the free one`);
  }
  for (const club of CLUBS) {
    const answers = AIMS.map((aim) => {
      const a = predictShot(g, { club, aimOffset: aim, bag: null }).aimAssist;
      return a ? { offsetDeg: a.offsetDeg, spot: a.spot } : null;
    });
    for (const a of answers) assert.deepEqual(a, answers[0], `${name} ${club}: AUTO is the lie's and the club's, not the current aim's`);
    const f = follow(g, club);
    assert.ok(f.settled && f.turns <= 1, `${name} ${club}: the aim line moves once at most, then holds (${f.seen.join(' | ')})`);
  }
  return first;
}

// A swing from the tee that finds the water (the first of a few that does), played on a fresh game.
const SWINGS = [];
for (const speed of [70, 110, 150, 90, 130, 50]) for (const hla of [0, -25, 25, -12, 12]) SWINGS.push({ Speed: speed, VLA: 14, HLA: hla, TotalSpin: 4000, SpinAxis: 0 });
const wet = (r) => Boolean(r && r.penalty === 1 && /^water/i.test(r.note || ''));
const slopeAt = (g, p) => { const s = g.terrain.grad(p.x, p.y); return Math.hypot(s.dx, s.dy); };

// Stages whose banks are rock faces: before this the ball was left on them (Midnight Mile at
// 220 % of slope, Sky Fortress 140 %, Frostbite Ridge 65 to 85 %), with the drop marker drawn
// somewhere else on the fairway and a second stroke asked for getting to it.
for (const stage of ['midnight-mile', 'sky-fortress', 'frostbite-ridge']) {
  test(`${stage}: a ball in the water by a rock face is set up ON the hitting spot, once, and nothing moves after`, () => {
    let seen = 0;
    for (const swing of SWINGS) {
      if (seen >= 2) break;
      const g = stageGame(stage, P.PLAY_ASSIST);
      const r = g.handleShot(swing, 'I7');
      if (!wet(r) || r.note !== 'Water: drop on the line (+1)') continue;
      // what the plain relief would have been: the same swing with no assists (a bank too steep to stand a ball on)
      const plain = stageGame(stage, null);
      const pr = plain.handleShot(swing, 'I7');
      if (!wet(pr)) continue;   // (the assists changed the flight: another swing)
      seen++;
      assert.ok(slopeAt(plain, pr.end) >= 0.5, `the bank by the water is a rock face (${(slopeAt(plain, pr.end) * 100).toFixed(0)} % of slope)`);
      assert.equal(r.penalty, 1);
      assert.deepEqual(g.ball, r.end, 'the ball is where the result says it was dropped');
      assert.ok(['fairway', 'tee'].includes(r.lie) && g.surfaceAt(g.ball.x, g.ball.y) === r.lie, `on mown ground (${r.lie})`);
      assert.ok(slopeAt(g, g.ball) < 0.5, `somewhere a ball can stand (${(slopeAt(g, g.ball) * 100).toFixed(0)} % of slope)`);
      const s = assertSteady(g, `${stage} after the water`);
      // one spot, not two: the ball is on the hitting spot, so no other spot is drawn and no second stroke is asked
      assert.deepEqual([s.canDrop, s.rescue, s.drop], [false, false, null]);
      assert.equal(g.dropOnLine(), null);
    }
    assert.ok(seen >= 1, 'a swing that finds the water by a rock face');
  });
}

test('after the water on every stage of the tour: the ball is somewhere it can stand and be played from', () => {
  let balls = 0, moved = 0;
  for (const stage of ['lagoon-island', 'canyon-run', 'lighthouse-point', 'volcano-drop', 'frostbite-ridge', 'sakura-garden', 'pharaohs-gate', 'midnight-mile', 'sky-fortress', 'dragons-spine']) {
    for (const swing of SWINGS.slice(0, 6)) {
      const g = stageGame(stage, P.PLAY_ASSIST);
      const r = g.handleShot(swing, 'I7');
      if (!wet(r)) continue;
      balls++;
      if (r.note === 'Water: drop on the line (+1)') moved++;
      const name = `${stage} ${swing.Speed} mph ${swing.HLA} deg`;
      assert.ok(!['water', 'ob'].includes(g.surfaceAt(g.ball.x, g.ball.y)), `${name}: dry and in bounds`);
      assert.ok(slopeAt(g, g.ball) < 0.5, `${name}: not on a rock face (${(slopeAt(g, g.ball) * 100).toFixed(0)} % of slope at ${g.ball.x.toFixed(0)}, ${g.ball.y.toFixed(0)})`);
      const first = setUp(g.state());
      assert.equal(first.rescue, false, `${name}: not a lie no swing leaves`);
      for (let i = 0; i < 3; i++) assert.deepEqual(setUp(g.state()), first, `${name}: the same set-up at every status update`);
    }
  }
  // hard: the relief by the water is never taken on a rock face any more (lib/game.js _playable:
  // rock is not a drop spot), so the move to the line off one is seldom needed (it was 5 or more
  // of these balls when a face played as rough); what is held is where every ball ends up
  assert.ok(balls >= 20 && moved >= 0, `${balls} balls in the water, ${moved} of them moved off a rock face`);
});

test('a bank a ball can stand on keeps its relief by the water (the stages are built on it), and so does the plain simulator', () => {
  // Lagoon Island: the bank short of the lagoon is level ground
  const g = stageGame('lagoon-island', P.PLAY_ASSIST);
  const swing = SWINGS.find((s) => wet(stageGame('lagoon-island', P.PLAY_ASSIST).handleShot(s, 'I7')));
  const r = g.handleShot(swing, 'I7');
  assert.match(r.note, /^Water — (lateral drop|replay from where you hit) \(\+1\)$/);
  const s = assertSteady(g, 'lagoon-island after the water');
  assert.equal(s.rescue, false);
  // the drop on the line stays an offer there (a stroke), drawn where it would go, and taking it puts the ball exactly on it
  if (s.drop) {
    assert.equal(s.drop.free, false);
    const d = g.dropOnLine();
    assert.deepEqual(d.end, { x: s.drop.x, y: s.drop.y });
    assert.deepEqual(setUp(g.state()).drop, null, 'on the spot: no other spot is drawn');
  }
  const plain = stageGame('midnight-mile', null);
  let pr = null;
  for (const sw of SWINGS) { pr = stageGame('midnight-mile', null).handleShot(sw, 'I7'); if (wet(pr)) break; }
  assert.ok(pr && /^Water — /.test(pr.note), 'no assists: the relief by the water, as ever');
  assert.equal(plain.assist, null);
});

for (const [stage, lies, dead] of [
  // lies that swung the aim line before (found by the replay): banks and rocks off the fairway;
  // and lies the game judges DEAD (no swing leaves them): rocks behind and beside the tees
  // (hard: Lagoon Island's (-20, -14) and Dragon's Spine's (-12, -28) were dead too while the
  // rock faces round them played as rough; off rock that is hard a 5-iron (or a duffed driver)
  // now comes back off the face and out, so they are lies that are played, not given)
  ['lagoon-island', [[-80, -65], [-35, -65], [-170, -65], [-125, -65], [-20, -14]], [[-14, -20], [-8, -20]]],
  ['canyon-run', [[-35, -65], [130, -80]], []],
  ['volcano-drop', [], [[-23, 79], [19, 79]]],
  ['dragons-spine', [[-12, -28]], [[0, -28]]],
]) {
  test(`${stage}: a ball in the rocks is set up once, the free drop goes to a playable spot, the aim holds`, () => {
    const g = stageGame(stage, P.PLAY_ASSIST);
    for (const [x, y] of lies) {
      lieAt(g, x, y);
      assertSteady(g, `${stage} (${x}, ${y})`);
    }
    for (const [x, y] of dead) {
      lieAt(g, x, y);
      const name = `${stage} dead lie (${x}, ${y})`;
      const s = assertSteady(g, name);
      // the green spot: a free drop is offered, on mown ground
      assert.deepEqual([s.canDrop, s.rescue, s.drop && s.drop.free, s.drop && s.drop.cost], [true, true, true, 0], name);
      const strokes = g.strokes;
      const d = g.dropOnLine();
      assert.deepEqual([d.free, d.penalty, g.strokes], [true, 0, strokes], `${name}: the drop out of a dead lie is free`);
      assert.deepEqual(g.ball, { x: s.drop.x, y: s.drop.y }, `${name}: the ball is on the spot that was drawn`);
      const after = assertSteady(g, `${name} after its drop`);
      assert.deepEqual([after.rescue, after.drop], [false, null], `${name}: the spot is playable and there is no other`);
    }
  });
}

test('the fairway and the tee are as steady as before', () => {
  for (const stage of ['lagoon-island', 'canyon-run', 'frostbite-ridge']) {
    const g = stageGame(stage, P.PLAY_ASSIST);
    assertSteady(g, `${stage} tee`);
  }
});
