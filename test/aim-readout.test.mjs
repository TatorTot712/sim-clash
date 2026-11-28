// v5:clarity The aim readout (public/aim-readout.mjs): the aim mark a player puts on the aim
// line and how far it is, the club in hand as information only, the gadgets on the line by
// name, the guard on following AUTO, and the free drop that is taken by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  YD, MARK, FOLLOW, markFromPoint, markPoint, stepMark, aimReadout, gadgetsOnLine, gadgetLabel, followAuto, freeDropKey,
} from '../public/aim-readout.mjs';

const require = createRequire(import.meta.url);
const ball = { x: 0, y: 0 };
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

test('a click on the map is a direction AND a distance: the mark goes where the pointer is', () => {
  // the base line runs north; a point 100 m out, 10 degrees right
  const p = { x: Math.sin(10 * Math.PI / 180) * 100, y: Math.cos(10 * Math.PI / 180) * 100 };
  const first = markFromPoint(ball, 0, p);
  assert.ok(first.offsetDeg === 10 && near(first.distM, 100, 1e-9));
  // the direction is snapped to half degrees and held inside the aim's range; the distance is the pointer's
  const q = { x: Math.sin(10.2 * Math.PI / 180) * 263, y: Math.cos(10.2 * Math.PI / 180) * 263 };
  const m = markFromPoint(ball, 0, q);
  assert.equal(m.offsetDeg, 10);
  assert.ok(near(m.distM, 263, 1e-9));
  assert.equal(markFromPoint(ball, 0, { x: 200, y: 10 }).offsetDeg, 30, 'outside the range: the limit');
  assert.equal(markFromPoint(ball, 0, { x: 200, y: 10 }, 90).offsetDeg, 87, 'the arcade aims 90 degrees either side');
  // a base line that is not north, and a ball that is not at the origin
  const from = { x: 50, y: -20 };
  const at = markPoint(from, 20, -6.5, 180);
  const back = markFromPoint(from, 20, at);
  assert.ok(near(back.offsetDeg, -6.5) && near(back.distM, 180, 1e-9));
  assert.equal(markFromPoint(ball, 0, ball), null);
});

test('near or far, whatever club is in hand: the mark is not tied to the club\'s distance', () => {
  // a wedge that goes 110 yd in hand, and the mark 300 yd out: 300 it is
  const far = aimReadout({ ball, pin: [0, 400], baseAimDeg: 0, offsetDeg: 5, markM: 300 * YD, club: { name: 'Pitching wedge', totalYd: 110 } });
  assert.ok(near(far.mark.yd, 300, 1e-9));
  assert.equal(far.club.note, 'beyond');
  assert.ok(near(far.club.gapYd, 190, 1e-9));
  // a driver in hand and the mark 60 yd out
  const close = aimReadout({ ball, pin: [0, 400], baseAimDeg: 0, markM: 60 * YD, club: { name: 'Driver', totalYd: 265 } });
  assert.ok(near(close.mark.yd, 60, 1e-9));
  assert.equal(close.club.note, 'short');
  // about the club's distance: nothing to say
  assert.equal(aimReadout({ ball, pin: [0, 400], baseAimDeg: 0, markM: 270 * YD, club: { name: 'Driver', totalYd: 265 } }).club.note, null);
  // the keys: 5 yd a step, on whole steps, never past the ends
  assert.ok(near(stepMark(152 * YD, 1) / YD, 155, 1e-9));
  assert.ok(near(stepMark(152 * YD, -1) / YD, 145, 1e-9));
  assert.ok(near(stepMark(152 * YD, 5) / YD, 175, 1e-9));
  assert.equal(stepMark(6, -10), MARK.minM);
  assert.equal(stepMark(690, 100), MARK.maxM);
});

test('the two numbers cannot be confused: the pin\'s distance is always there, the mark\'s beside it', () => {
  const none = aimReadout({ ball, pin: [30, 400], baseAimDeg: 4.3, offsetDeg: 12 });
  assert.ok(near(none.pinYd, Math.hypot(30, 400) / YD, 1e-9));
  assert.equal(none.mark, null);
  assert.equal(none.club, null);
  const some = aimReadout({ ball, pin: [30, 400], baseAimDeg: 4.3, offsetDeg: 12, markM: 150 });
  assert.equal(some.pinYd, none.pinYd, 'moving the mark never moves the distance to the pin');
  assert.ok(near(some.mark.yd, 150 / YD, 1e-9));
  const p = markPoint(ball, 4.3, 12, 150);
  assert.ok(near(some.mark.x, p.x) && near(some.mark.y, p.y));
  assert.equal(aimReadout({ ball: null, pin: [0, 1] }), null);
});

test('a mark higher or lower than the ball: the carry it plays like, a yard for a yard', () => {
  const hill = (x, y) => (y > 100 ? 9.144 : 0);          // 10 yd up beyond 100 m
  const up = aimReadout({ ball, pin: [0, 300], baseAimDeg: 0, markM: 150, hAt: hill });
  assert.ok(near(up.mark.riseFt, 30, 1e-9));
  assert.ok(near(up.mark.playsYd, 150 / YD + 10, 1e-9));
  const down = aimReadout({ ball: { x: 0, y: 120 }, pin: [0, 300], baseAimDeg: 180, markM: 100, hAt: hill });
  assert.ok(near(down.mark.playsYd, 100 / YD - 10, 1e-9));
  // a cliff or a gorge (the height is more than a fifth of the distance): no "plays like", the height as it is
  const gorge = aimReadout({ ball, pin: [0, 300], baseAimDeg: 0, markM: 120, hAt: (x, y) => (y > 100 ? -56 : 0) });
  assert.equal(gorge.mark.playsYd, null);
  assert.ok(near(gorge.mark.riseFt, -56 / 0.3048, 1e-9));
  // level ground (under 2 yd of height): one number
  assert.equal(aimReadout({ ball, pin: [0, 300], baseAimDeg: 0, markM: 80, hAt: hill }).mark.playsYd, null);
  assert.equal(aimReadout({ ball, pin: [0, 300], baseAimDeg: 0, markM: 80 }).mark.riseFt, null, 'no terrain: no height');
  // the club's note is about what the mark plays like
  const note = aimReadout({ ball, pin: [0, 300], baseAimDeg: 0, markM: 150, hAt: hill, club: { name: '7 iron', totalYd: 165 } });
  assert.ok(near(note.club.gapYd, 150 / YD + 10 - 165, 1e-9));
});

test('gadgets on the aim line, by name, with their distance: Canyon Run, aimed at the flag', () => {
  const { buildCourse } = require('../tools/arcade-holes/courses.js');
  const { course } = buildCourse('canyon-run');
  const hole = course.holes[0];
  const tee = { x: hole.tee[0], y: hole.tee[1] };
  const toFlag = Math.atan2(hole.pin[0] - tee.x, hole.pin[1] - tee.y) * 180 / Math.PI;
  const rows = gadgetsOnLine(course.gadgets, tee, toFlag);
  // the 150 mph wall 45 m out and the boost ring behind it: the "speed-capped shortcut on the right"
  assert.deepEqual(rows.map((r) => [r.id, r.name, r.mph, r.on]), [['barricade', 'WALL', 150, true], ['mesa-ring', 'BOOST RING', null, true], ['mesa-wall', 'BACKBOARD', null, true]]);
  assert.ok(rows[0].yd >= 45 && rows[0].yd <= 53 && rows[1].yd >= 125 && rows[1].yd <= 137, `wall ${rows[0].yd} yd, ring ${rows[1].yd} yd`);
  // down the fairway (the hole's own line): the ramp runner, not the wall
  const fair = Math.atan2(hole.line[1][0] - tee.x, hole.line[1][1] - tee.y) * 180 / Math.PI;
  const left = gadgetsOnLine(course.gadgets, tee, fair).map((r) => r.id);
  assert.ok(!left.includes('barricade') && !left.includes('mesa-ring'), String(left));
  // not limited by the club in hand: the readout lists them whatever the club goes
  const r = aimReadout({ ball: tee, pin: hole.pin, baseAimDeg: toFlag, offsetDeg: 0, markM: 120, club: { name: 'Lob wedge', totalYd: 70 }, gadgets: course.gadgets });
  assert.deepEqual(r.gadgets.map((g) => g.id), ['barricade', 'mesa-ring', 'mesa-wall']);
  // names
  assert.deepEqual(gadgetLabel({ kind: 'strip' }), { name: 'SPEED STRIP', mph: null });
  assert.deepEqual(gadgetLabel({ kind: 'breakable', style: 'snowman', breakMph: 99.6 }), { name: 'SNOWMAN', mph: 100 });
  assert.deepEqual(gadgetLabel({ kind: 'zone', mult: 3 }), { name: 'X3 ZONE', mph: null });
  assert.equal(gadgetLabel({ kind: 'warp-exit' }), null);
  assert.deepEqual(gadgetsOnLine(null, tee, 0), []);
});

test('AUTO is followed until it settles, and never for ever', () => {
  const key = 'Lagoon Island|1|-80.00,-65.00|DR';
  // the usual case: one re-aim, then AUTO answers with the aim it was asked at
  let f = followAuto(null, { key, aim: 0, autoDeg: 12.97 });
  assert.deepEqual([f.aim, f.memo.n, f.gaveUp], [12.97, 1, false]);
  f = followAuto(f.memo, { key, aim: 13, autoDeg: 12.97 });
  assert.deepEqual([f.aim, f.gaveUp], [null, false], 'inside the dead band: settled');
  // an answer that keeps flipping (what an older server gave from rocks: 0 -> 13 -> 0 -> 13 ...)
  let memo = null, aim = 0, turns = 0;
  for (let i = 0; i < 50; i++) {
    const r = followAuto(memo, { key, aim, autoDeg: aim === 0 ? 13 : 0 });
    memo = r.memo;
    if (r.aim == null) { assert.equal(r.gaveUp, true); break; }
    aim = r.aim; turns++;
  }
  assert.equal(turns, FOLLOW.max, 'the line moves a few times at most, then holds still');
  assert.equal(followAuto(memo, { key, aim, autoDeg: 40 }).aim, null, 'and stays there for this lie and club');
  // another club, or another lie, starts again
  assert.equal(followAuto(memo, { key: key.replace('DR', 'I7'), aim: 0, autoDeg: 5 }).aim, 5);
  assert.equal(followAuto(memo, { key, aim: 0, autoDeg: NaN }).aim, null);
});

test('the free drop out of a dead lie is taken by itself, once per lie; a drop that costs a stroke never', () => {
  const g = { loaded: true, courseName: 'Lagoon Island', hole: 1, strokes: 1, ball: { x: -80.123, y: -65 }, canDrop: true, rescue: true, drop: { x: -6, y: 58, free: true, cost: 0 } };
  const key = freeDropKey(g);
  assert.equal(key, 'Lagoon Island|1|1|-80.12,-65.00');
  assert.equal(freeDropKey({ ...g }), key, 'the same lie: the same key, however often the state comes');
  assert.notEqual(freeDropKey({ ...g, ball: { x: -6, y: 58 } }), key);
  assert.equal(freeDropKey({ ...g, rescue: false, drop: { ...g.drop, free: false, cost: 1 } }), null, 'a playable lie: the drop stays the player\'s choice');
  assert.equal(freeDropKey({ ...g, canDrop: false, drop: null }), null);
  assert.equal(freeDropKey({ ...g, holed: true }), null);
  assert.equal(freeDropKey({ ...g, practice: { mode: 'range' } }), null);
  assert.equal(freeDropKey(null), null);
});
