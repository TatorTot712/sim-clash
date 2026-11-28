'use strict';
// v5:rival Swing help, the part of a player's handicap that changes their own ball
// (lib/handicap.js; lib/match.js HELP_LEVELS `swing`; lib/game.js applies it):
//   the maths (a boost that fades with speed, a floor under a topped ball, a straightener),
//   the shot card's honesty (the real numbers ride on the result, with a tag),
//   what a helped shot does not count for (the longest drive, the carry challenges, a BOMB),
//   and that nothing changes for a player without help.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const H = require('../lib/handicap');
const { Game } = require('../lib/game');
const { createMatch, HELP_LEVELS, normalizeHelp } = require('../lib/match');
const { gradeShot, ArcadeState } = require('../lib/arcade');

const L = (speedMph, vla = 14, hla = 0, spinAxis = 0, totalSpin = 3000) => ({ speedMph, vla, hla, totalSpin, spinAxis });
const BALL = (l) => ({ Speed: l.speedMph, VLA: l.vla, HLA: l.hla, TotalSpin: l.totalSpin, SpinAxis: l.spinAxis });
const flatGame = (pinY = 320) => {
  const g = new Game({ surfaceLookupFactory: () => (x, y) => (Math.hypot(x, y - pinY) < 12 ? 'green' : 'fairway') });
  g.setCourse({ name: 'Flat', surfaces: [], boundary: null, elevation: null, holes: [{ ref: 1, par: 4, tee: [0, 0], pin: [0, pinY], line: [[0, 0], [0, pinY]], lengthYd: Math.round(pinY / 0.9144) }] });
  return g;
};

test('the levels: OFF and three steps, each longer, straighter and higher than the last', () => {
  assert.deepEqual(H.SWING_HELP.map((s) => [s.level, s.boost, s.straight, s.floorDeg]), [[0, 0, 0, 0], [1, 0.2, 0.3, 8], [2, 0.35, 0.5, 10], [3, 0.5, 0.7, 12]]);
  assert.equal(H.swingHelp(2), H.SWING_HELP[2]);
  assert.equal(H.swingHelp(9), H.SWING_HELP[0], 'no such level: no help');
  assert.equal(H.swingHelp('x'), H.SWING_HELP[0]);
  assert.deepEqual(H.swingHelp({ boost: 2, straight: 0.4, floorDeg: 99 }), { level: null, boost: 0.5, straight: 0.4, floorDeg: 15 }, 'the levers themselves, clamped');
  // every help level of a match carries the swing help of its own number
  assert.deepEqual(HELP_LEVELS.map((l) => l.swing), [0, 1, 2, 3]);
  assert.equal(normalizeHelp(2).swing, 2);
  assert.equal(normalizeHelp({ charges: 1, tee: 0, putting: 'easy' }).level, 1, 'the old three levers still name their level');
  assert.equal(normalizeHelp({ charges: 0, tee: 0, putting: null, swing: 3 }).swing, 3, 'the swing lever on its own');
});

test('the boost: whole for a slow ball, fading to nothing by 160 mph, and a harder swing always goes farther', () => {
  assert.equal(H.boostAt(40, 0.5), 0.5);
  assert.equal(H.boostAt(60, 0.5), 0.5);
  assert.ok(Math.abs(H.boostAt(110, 0.5) - 0.25) < 1e-9);
  assert.equal(H.boostAt(160, 0.5), 0);
  assert.equal(H.boostAt(175, 0.5), 0);
  for (const level of [1, 2, 3]) {
    let last = 0;
    for (let mph = 20; mph <= 200; mph += 1) {
      const out = H.applySwingHelp(L(mph), level, { distYd: 300 }).launch.speedMph;
      assert.ok(out > last, `level ${level}: ${mph} mph plays ${out}, not more than ${last}`);
      assert.ok(out >= mph - 1e-9, 'never slower than the real ball');
      last = out;
    }
  }
  // not a flat multiplier: a weak hit gets the most, a strong one little
  const weak = H.applySwingHelp(L(70), 3, { distYd: 300 }), strong = H.applySwingHelp(L(150), 3, { distYd: 300 });
  assert.deepEqual([weak.applied.boostPct, strong.applied.boostPct], [45, 5]);
});

test('the lift: a topped ball is raised to the floor and given the spin to fly; a normal launch is left alone', () => {
  const top = H.applySwingHelp(L(90, 2, 0, 0, 800), 3, { distYd: 250 });
  assert.equal(top.launch.vla, 12);
  assert.equal(top.launch.totalSpin, H.FLOOR_SPIN);
  assert.deepEqual([top.applied.liftDeg, top.applied.tag], [10, 'HELP +35% · LIFTED']);
  const fine = H.applySwingHelp(L(90, 16, 0, 0, 5000), 3, { distYd: 250 });
  assert.deepEqual([fine.launch.vla, fine.launch.totalSpin, fine.applied.liftDeg], [16, 5000, 0]);
});

test('the straightener: launch direction and spin axis pulled toward the aim line by the level\'s share', () => {
  const r = H.applySwingHelp(L(165, 12, 10, -20), 2, { distYd: 300 });
  assert.deepEqual([r.launch.hla, r.launch.spinAxis, r.launch.speedMph], [5, -10, 165]);
  assert.deepEqual([r.applied.boostPct, r.applied.straightPct, r.applied.tag], [0, 50, 'HELP · STRAIGHTER']);
});

test('help is for full swings: a chip is the chip that was hit, a putt and a tap get nothing', () => {
  assert.equal(H.reachShare(40), 0);
  assert.equal(H.reachShare(60), 0);
  assert.equal(H.reachShare(90), 0.5);
  assert.equal(H.reachShare(120), 1);
  assert.equal(H.reachShare(null), 1);
  const chip = H.applySwingHelp(L(35, 3, 0, 0), 3, { distYd: 30 });
  assert.equal(chip.applied, null, 'a straight chip from 30 yd: nothing to do');
  assert.deepEqual(chip.launch, L(35, 3, 0, 0));
  const bent = H.applySwingHelp(L(35, 20, 8, 0), 3, { distYd: 30 });
  assert.deepEqual([bent.launch.speedMph, bent.launch.vla, bent.launch.hla], [35, 20, 8 * (1 - 0.7)], 'a chip is still straightened, never lengthened');
  assert.equal(H.applySwingHelp(L(90), 3, { putt: true, distYd: 200 }).applied, null);
  assert.equal(H.applySwingHelp(L(8, 10, 5), 3, { distYd: 200 }).applied, null, 'slower than 20 mph is no swing');
  assert.equal(H.applySwingHelp(L(90), 0, { distYd: 200 }).applied, null);
});

test('in the game: the helped ball flies farther, and the result keeps the launch monitor\'s own numbers with a tag', () => {
  const plain = flatGame(), helped = flatGame();
  const ball = BALL(L(80, 3, 9, 6, 900));   // a beginner's top, pushed right
  helped.shotMods = { help: 3 };
  const a = plain.handleShot(ball, null), b = helped.handleShot(ball, null);
  assert.equal(a.help, undefined, 'no help: nothing on the result');
  assert.ok(b.sim.carryYd > a.sim.carryYd + 40, `helped ${b.sim.carryYd} yd against ${a.sim.carryYd} yd`);
  assert.ok(Math.abs(b.sim.offlineYd) / b.sim.totalYd < Math.abs(a.sim.offlineYd) / a.sim.totalYd, 'and straighter for its length');
  assert.deepEqual(b.help.real, { speedMph: 80, vla: 3, hla: 9, totalSpin: 900, spinAxis: 6 }, 'the card shows what was measured');
  assert.equal(b.help.tag, 'HELP +40% · LIFTED');
  assert.deepEqual([b.help.level, b.help.boostPct, b.help.liftDeg, b.help.straightPct], [3, 40, 9, 70]);
  assert.ok(b.launch.speedMph > 111 && b.launch.vla === 12, 'the launch that was played is on the result too');
  // a player with no help in the same game: to the last bit as before
  const again = flatGame();
  again.shotMods = { help: 0 };
  assert.deepEqual(again.handleShot(ball, null).sim.points, a.sim.points);
});

test('records: a helped drive is no longest drive, no carry challenge and no BOMB; its points and its score count', () => {
  // a 150 mph drive, pushed: help 1 only straightens it (no boost at that speed worth the name)
  const g = flatGame(420);
  const before = g.state();
  g.shotMods = { help: 3 };
  const r = g.handleShot(BALL(L(118, 4, 0, 0, 1800)), 'DR');
  assert.ok(r.help.boostPct > 0 && r.help.liftDeg > 0);
  const grade = gradeShot({ result: r, before, streak: 0 });
  assert.equal(grade.facts.boosted, true, 'the carry challenges and the BOMB read this');
  assert.ok(grade.points > 0, 'it is graded and paid like any shot');
  const arcade = new ArcadeState({ dataDir: null, log: { warn() {} } });
  arcade.challenges = [{ id: 'carry-200', progress: 0 }];
  arcade.applyShot(grade, {});
  assert.ok(arcade.challenges.some((c) => c.id === 'carry-200' && c.progress === 0), 'no progress on "carry a drive 200 yards"');
  // the same swing without help does count (when it carries)
  const g2 = flatGame(420);
  const r2 = g2.handleShot(BALL(L(150, 13, 0, 0, 2600)), 'DR');
  assert.equal(gradeShot({ result: r2, before: g2.state(), streak: 0 }).facts.boosted, false);

  // the match: the helped player's longest drive is not kept, the other's is
  const mg = flatGame(420);
  const match = createMatch({ game: mg, players: [{ id: 'a', name: 'Ann', help: 3 }, { id: 'b', name: 'Bob' }], options: { stage: 'current', format: 'quick' }, random: () => 0.1 });
  match.stageReady(mg, match.waiting.token);
  match.ready(mg);
  for (let i = 0; i < 2; i++) {
    const s = match.beforeShot(mg);
    assert.equal(s.help, s.playerId === 'a' ? 3 : undefined, 'beforeShot hands the swing help of whoever is up to the server');
    mg.shotMods = s.help ? { help: s.help } : null;
    const res = mg.handleShot(BALL(L(118, 4, 0, 0, 1800)), 'DR');
    mg.shotMods = null;
    match.afterShot(mg, res);
  }
  const st = match.state();
  const ann = st.players.find((p) => p.id === 'a'), bob = st.players.find((p) => p.id === 'b');
  assert.equal(ann.stats.longestDriveYd, null, 'a drive a handicap lengthened is not the longest drive');
  assert.ok(bob.stats.longestDriveYd > 0);
  assert.ok(ann.strokes === 1 && bob.strokes === 1, 'the stroke counts all the same');
  assert.equal(ann.help.swing, 3);
});
