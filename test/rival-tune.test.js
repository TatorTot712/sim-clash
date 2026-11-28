'use strict';
// v5:rival-tune How well each level plays, held with fixed seeds (docs/rival.md "How well
// they play"; the full measure, on whole stages and in whole matches against a modelled club
// golfer, is tools/arcade-dev/rival-tune/). The early levels must look like weak golfers:
// "even the third level is hitting sometimes amazing shots" was the complaint this answers.
// Its causes, and what each test here holds down:
//   - a Homing, Sticky or Magnet ball in a weak rival's hands (any ball that fitted the shot
//     was weighed, the rival's favourites only went first): the first four now reach for
//     their own favourites only, and none of those is a precision ball;
//   - the putting assist's window (2.5 degrees, -15 % to +40 % of pace, at every length):
//     level 3 holed one in four from 40 ft. A rival now putts at the real cup.
// Every number below was measured with these seeds; each bound leaves room for noise.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RIVALS, rivalById, RIVAL_PUTTING } = require('../lib/rivals');
const T = require('./helpers/rival-tune');

const pct = (v) => `${Math.round(v * 100)} %`;

test('the first four never play a precision ball: none among their favourites, and they reach for nothing else', () => {
  for (const r of RIVALS.slice(0, 4)) {
    assert.equal(r.balls.only, true, `${r.id} reaches for its favourites only`);
    assert.deepEqual(r.balls.likes.filter((id) => T.PRECISION.includes(id)), [], `${r.id} likes no precision ball`);
  }
  // every ball open to it, any gain at all worth one: an approach, a long par 3, a putt
  const spots = [];
  for (const id of ['pharaohs-gate', 'frostbite-ridge']) {
    const g = T.gameOf(id);
    const at = T.alongLine(g.hole, 120);
    spots.push(() => { g.setConditions({ windMph: 0, gustMph: 0 }); g.ball = { x: at.x, y: at.y }; g.lie = g.surfaceAt(at.x, at.y); g.strokes = 1; g.holed = false; g.over = false; return g; });
  }
  spots.push(() => { const g = T.flatGreen(); g.ball = { x: 0, y: 25 * 0.9144 - 6 }; g.lie = 'green'; g.strokes = 1; g.holed = false; g.over = false; return g; });
  for (const r of RIVALS.slice(0, 4)) {
    for (const spot of spots) {
      const ball = T.ballChoice(r, spot());
      assert.ok(ball === null || r.balls.likes.includes(ball), `${r.id} armed ${ball}`);
    }
  }
  // (a level that is not held to its favourites still weighs whatever fits: the hustler's Magnet)
  assert.equal(T.ballChoice(rivalById('sly'), spots[2]()), 'magnet');
});

test('putting: at the real cup, long putts are rare for the weak, and it gets better level by level', () => {
  assert.equal(RIVAL_PUTTING, 'off');
  const m = Object.fromEntries(RIVALS.map((r) => [r.id, T.putting(r, { n: 120 })]));
  const told = RIVALS.map((r) => `${r.level} ${pct(m[r.id][10].holed)}/${pct(m[r.id][20].holed)}/${pct(m[r.id][40].holed)}`).join(', ');
  for (const r of RIVALS.slice(0, 4)) {
    assert.ok(m[r.id][40].holed <= 0.1, `level ${r.level} holed ${pct(m[r.id][40].holed)} from 40 ft (${told})`);
    assert.ok(m[r.id][20].holed <= 0.35, `level ${r.level} holed ${pct(m[r.id][20].holed)} from 20 ft`);
    assert.ok(m[r.id][40].long >= 0.4, `level ${r.level} leaves a 40-footer more than 6 ft away ${pct(m[r.id][40].long)} of the time`);
  }
  for (const r of RIVALS.slice(8)) {
    assert.ok(m[r.id][20].holed >= 0.4 && m[r.id][40].holed >= 0.15, `level ${r.level}: ${pct(m[r.id][20].holed)} from 20 ft, ${pct(m[r.id][40].holed)} from 40 (${told})`);
  }
  // in order (the green reader is the best putter on the ladder, far ahead of her level)
  const plain = RIVALS.filter((r) => r.id !== 'lin');
  const score = (r) => m[r.id][10].holed + m[r.id][20].holed + m[r.id][40].holed;
  for (let i = 1; i < plain.length; i++) assert.ok(score(plain[i]) >= score(plain[i - 1]) - 0.15, `level ${plain[i].level} putts no worse than level ${plain[i - 1].level} (${told})`);
  for (let i = 3; i < plain.length; i++) assert.ok(score(plain[i]) > score(plain[i - 3]), `level ${plain[i].level} putts better than level ${plain[i - 3].level} (${told})`);
  assert.ok(RIVALS.every((r) => r.id === 'lin' || score(rivalById('lin')) > score(r)), `the green reader (${told})`);
});

test('chips from 20 and 30 yd: the first four leave them out there and almost never hole one; the champion gets up and down', () => {
  const c = Object.fromEntries(['buzz', 'mo', 'tilly', 'rosko', 'isolde'].map((id) => [id, T.chipping(rivalById(id))]));
  const told = Object.entries(c).map(([id, x]) => `${id} ${x.medFt.toFixed(1)} ft, ${pct(x.in6)} inside 6 ft, ${pct(x.holed)} holed`).join('; ');
  for (const id of ['buzz', 'mo', 'tilly', 'rosko']) assert.ok(c[id].holed <= 0.02 && c[id].medFt >= 6 && c[id].in6 <= 0.45, `${id}: ${told}`);
  assert.ok(c.buzz.medFt > c.tilly.medFt, told);
  assert.ok(c.isolde.in6 >= 0.7 && c.isolde.medFt < c.tilly.medFt / 2, told);
});

test('approaches from 100 and 150 yd: the first three rarely finish close, every level finds more greens, the champion often stiffs it', () => {
  const stages = ['pharaohs-gate', 'frostbite-ridge', 'midnight-mile'];
  const a = Object.fromEntries(['buzz', 'mo', 'tilly', 'rosko', 'isolde'].map((id) => [id, T.approaches(rivalById(id), { stages, n: 20 })]));
  const told = Object.entries(a).map(([id, x]) => `${id} ${pct(x.green)} green, ${pct(x.in8)} inside 8 ft`).join('; ');
  for (const id of ['buzz', 'mo', 'tilly']) assert.ok(a[id].in8 <= 0.1, `${id}: ${told}`);
  assert.ok(a.rosko.in8 <= 0.14, `rosko: ${told}`);
  assert.ok(a.buzz.green < a.mo.green && a.mo.green < a.tilly.green && a.tilly.green < a.rosko.green && a.rosko.green < a.isolde.green, told);
  assert.ok(a.isolde.in8 >= 0.25 && a.isolde.green >= 0.9, told);
});
