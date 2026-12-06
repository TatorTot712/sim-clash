'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Game } = require('../lib/game');
const { YD } = require('../lib/physics');
const { DEFAULT_REFERENCE_SPEED_MPH, normalizeReferenceSpeedMph, applyKidAssist } = require('../lib/kid-assist');

const targetYd = 250;
const pinY = targetYd * YD;
const makeGame = () => {
  const game = new Game({ surfaceLookupFactory: () => (x, y) => (Math.hypot(x, y - pinY) < 12 ? 'green' : 'fairway') });
  game.setCourse({
    name: 'Flat',
    surfaces: [],
    boundary: null,
    elevation: null,
    holes: [{ ref: 1, par: 4, tee: [0, 0], pin: [0, pinY], line: [[0, 0], [0, pinY]], lengthYd: targetYd }],
  });
  return game;
};
const ball = (Speed, VLA = 14, HLA = 8, TotalSpin = 3000, SpinAxis = -4) => ({ Speed, VLA, HLA, TotalSpin, SpinAxis });
const shoot = (speed, referenceSpeedMph, aimPointYd = null) => {
  const game = makeGame();
  if (aimPointYd != null) game.setAimPointM(aimPointYd * YD);
  game.shotMods = { kidAssist: true, ...(referenceSpeedMph == null ? {} : { kidAssistMph: referenceSpeedMph }) };
  return game.handleShot(ball(speed));
};

test('45 mph carries 95% of the current target while preserving launch angles and spin', () => {
  const result = shoot(45);
  assert.ok(Math.abs(result.sim.carryYd - targetYd * 0.95) < 2, `carry was ${result.sim.carryYd} yd`);
  assert.deepEqual(result.launch, { speedMph: result.launch.speedMph, vla: 14, hla: 8, totalSpin: 3000, spinAxis: -4 });
  assert.deepEqual(result.help.real, { speedMph: 45, vla: 14, hla: 8, totalSpin: 3000, spinAxis: -4 });
  assert.equal(result.help.kidAssist, true);
  assert.equal(result.help.tag, 'KID ASSIST');
  assert.equal(result.help.referenceSpeedMph, DEFAULT_REFERENCE_SPEED_MPH);
});

test('a custom reference speed sets the 95% carry point and scales other swings from it', () => {
  const atReference = shoot(60, 60), slower = shoot(45, 60);
  assert.ok(Math.abs(atReference.sim.carryYd - targetYd * 0.95) < 2);
  assert.ok(Math.abs(slower.sim.carryYd - targetYd * 0.95 * 45 / 60) < 2);
  assert.equal(atReference.help.referenceSpeedMph, 60);
});

test('Kid Assist uses the aim mark yardage instead of pin yardage when a mark is set', () => {
  const result = shoot(45, null, 100);
  assert.ok(Math.abs(result.sim.carryYd - 95) < 2, `carry was ${result.sim.carryYd} yd`);
  assert.ok(Math.abs(result.help.targetCarryYd - 95) < 1e-9);
});

test('reference speeds default to 45 mph and stay within the supported input range', () => {
  assert.equal(normalizeReferenceSpeedMph(undefined), 45);
  assert.equal(normalizeReferenceSpeedMph(7), 10);
  assert.equal(normalizeReferenceSpeedMph(160), 150);
  assert.equal(normalizeReferenceSpeedMph('not a speed'), 45);
});

test('very high proportional targets cap at the supported shot speed', () => {
  const result = applyKidAssist({ speedMph: 45, hla: 9 }, 1000, 150, (speedMph) => speedMph, 10);
  assert.equal(result.launch.speedMph, 250);
  assert.equal(result.launch.hla, 9);
  assert.equal(result.applied.capped, true);
});

test('softer and harder swings carry proportionally to their actual speed', () => {
  const soft = shoot(30), average = shoot(45), hard = shoot(60);
  const expected = (speed) => targetYd * 0.95 * speed / 45;
  for (const [speed, result] of [[30, soft], [45, average], [60, hard]]) {
    assert.ok(Math.abs(result.sim.carryYd - expected(speed)) < 2, `${speed} mph carried ${result.sim.carryYd} yd; expected ${expected(speed)} yd`);
    assert.equal(result.launch.hla, 8);
  }
});

test('Kid Assist leaves ordinary shots and putts unchanged', () => {
  const plain = makeGame(), enabled = makeGame();
  const input = ball(100, 14, 8);
  plain.shotMods = null;
  enabled.shotMods = {};
  assert.deepEqual(enabled.handleShot(input).sim.points, plain.handleShot(input).sim.points);

  const putt = makeGame();
  putt.ball = { x: 0, y: pinY - 5 };
  putt.lie = 'green';
  putt.shotMods = { kidAssist: true };
  const result = putt.handleShot(ball(10, 0.5, 6, 0, 0));
  assert.equal(result.launch.speedMph, 10);
  assert.equal(result.help, undefined);
});
