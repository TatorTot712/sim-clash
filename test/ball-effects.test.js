'use strict';
// v5:clarity What each power-up ball does to YOUR shot, in one line (lib/ball-effects.js):
// every line is held to the game's own simulation here. Change a ball's physics, or write a
// number the simulation does not give, and this fails until the line says what the ball does.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../lib/arcade');
const B = require('../lib/ball-effects');

const ids = A.POWERUPS.map((p) => p.id);
const show = (r) => `${r.what}: the line says ${r.shows ?? r.value}, the simulation gives ${typeof r.measured === 'number' ? r.measured.toFixed(3) : r.measured} (allowed ${r.value} +/- ${r.tol})`;

test('every ball and trick has one effect line: capitals, short, no unit in the stored text', () => {
  assert.deepEqual(Object.keys(B.EFFECTS).sort(), [...ids].sort(), 'one line per catalogue entry, no more');
  for (const id of ids) {
    const e = B.EFFECTS[id];
    assert.equal(e.text.replace('{d}', ''), e.text.replace('{d}', '').toUpperCase(), `${id}: capitals`);
    assert.ok(e.text.length >= 12 && e.text.length <= 52, `${id}: one line read from across a room (${e.text.length} characters)`);
    assert.ok(!/\b(YARDS?|YDS?|METRES?|METERS?|FEET|FT|MPH|KM\/H)\b/.test(e.text), `${id}: no unit in the stored text: ${e.text}`);
    assert.equal(e.text.includes('{d}'), Boolean(e.dist), `${id}: {d} stands for a distance, and only where there is one`);
    if (e.dist) assert.ok(e.dist.yd > 0 && e.dist.m > 0 && Math.abs(e.dist.m - e.dist.yd * 0.9144) <= 0.15 * e.dist.m + 0.5, `${id}: the same distance in yards and in metres`);
  }
});

test('the reference swings: drivers from a gentle 80 mph to 175 mph, a 7-iron and a wedge', () => {
  assert.deepEqual(B.REFERENCE_SWINGS.map((s) => [s.id, s.speedMph, s.driver]), [
    ['driver-80', 80, true], ['driver-100', 100, true], ['driver-slow', 115, true], ['driver-medium', 135, true], ['driver-fast', 155, true], ['driver-175', 175, true],
    ['iron', 111, false], ['wedge', 91, false],
  ]);
  assert.deepEqual(Object.keys(B.GROUND_MODELS), ['table', 'spin']);
});

// every line, every swing, in both ground models (the default bounces and SIMCLASH_GROUND=spin)
for (const ground of ['table', 'spin']) {
  for (const id of ids) {
    test(`${id} (${ground} ground): "${B.effectText(id)}" is what the simulation gives`, () => {
      const rows = B.checkEffect(id, ground);
      assert.ok(Array.isArray(rows), 'a line to check');
      if (id !== 'fog') assert.ok(rows.length > 0, 'at least one claim tied to a measurement');
      for (const r of rows) assert.ok(r.ok, show(r));
    });
  }
}

test('the lines that were wrong for ordinary swings now say what an 80 or 100 mph drive does', () => {
  const drives = (id, key) => { const m = B.measure(id); return m.drivers.map((i) => m.each[key][i]); };
  // Rocket: 2.5X at 80 mph, 1.9X at 175: the line gives the range
  assert.match(B.effectText('rocket'), /2X TO 2\.5X/);
  assert.ok(drives('rocket', 'totalX').every((v) => v >= 1.8 && v <= 2.7));
  // Moonball: longer off a gentle drive, shorter off a hard one, so no "shorter" in the line
  assert.ok(!/SHORTER/.test(B.effectText('moonball')));
  assert.ok(drives('moonball', 'totalX')[0] > 1 && drives('moonball', 'totalX').at(-1) < 1, 'it really does go both ways');
  // Fireball: no single number for the total; Feather: a range for the carry
  assert.ok(!/1\.5X/.test(B.effectText('fireball')));
  assert.match(B.effectText('feather'), /15% TO 50%/);
});

test('the figures behind the numbers (so a change in the physics shows up here by name)', () => {
  const near = (id, what, lo, hi) => { const v = B.measure(id)[what]; assert.ok(v >= lo && v <= hi, `${id} ${what} = ${v.toFixed(3)}, expected ${lo}..${hi}`); };
  near('rocket', 'driveX', 2.0, 2.3);          // 2.54 at 80 mph down to 1.91 at 175: "2X to 2.5X your drive"
  near('rocket', 'totalX', 1.85, 2.15);        // irons and wedges gain less (1.7X)
  near('rocket', 'missX', 3, 4.4);             // a slice finishes 3 to 4.6X as far off line
  near('fireball', 'totalX', 1.5, 1.8);
  near('fireball', 'carryPct', 28, 38);        // a third more carry, the rest is roll
  near('titan', 'totalPct', 28, 40);
  near('feather', 'carryPct', 22, 34);
  near('feather', 'totalPct', 12, 22);         // it gives the roll back: about half the gain in total
  near('bouncy', 'totalPct', 8, 16);
  near('moonball', 'carryPct', -9, 3);
  near('moonball', 'apexXMax', 2.8, 3.3);
  near('laser', 'missCutPct', 83, 87);
  near('homing', 'missCutPct', 86, 96);
  near('yoyo', 'ripBackYd', 19.5, 20.5);
  near('skipper', 'skipYd', 70, 86);
  near('magnet', 'cupReachM', 2.5, 2.8);
  near('magnet', 'cupX', 11.5, 12.5);
  near('gust', 'gustYd', 28, 40);
  near('gust', 'gustYdMax', 47, 56);           // off a 175 mph drive: "up to 50 yards"
  near('tiny-cup', 'cupShrinkX', 3.9, 4.1);
  assert.equal(B.measure('gold').payout, 2);
  assert.equal(B.measure('rocket').payout, 0.5, 'every other ball pays half: the ball bag says so');
  assert.equal(B.measure('banana'), null);
});

test('a line that drifts from the simulation is caught', () => {
  // the Feather's own measurements against a line that claims twice its carry
  const m = B.measure('feather');
  assert.ok(Math.abs(m.carryPct - 50) > 5, 'a "50% more carry" line would be outside the tolerance');
  const real = B.checkEffect('feather').find((r) => r.what.startsWith('carryPctEach'));
  assert.ok(real.ok && real.tol === 5 && real.value === '15..50');
  // and one swing alone would not pass for "about 25%": the slowest drive gains twice that
  assert.ok(m.each.carryX[0] - 1 > 0.45, 'the gentle drive carries half as far again');
});

test('the finished line in yards and in metres; the catalogue carries the line and its distance apart', () => {
  assert.equal(B.effectText('yoyo'), 'ROLLS STRAIGHT BACK UP TO 20 YARDS');
  assert.equal(B.effectText('yoyo', 'metric'), 'ROLLS STRAIGHT BACK UP TO 18 METRES');
  assert.equal(B.effectText('rocket', 'metric'), B.effectText('rocket'), 'no distance: the same line');
  assert.equal(B.effectText('banana'), '');
  for (const p of A.catalogue()) {
    assert.deepEqual({ effect: p.effect, effectDist: p.effectDist }, B.effectOf(p.id), p.id);
    assert.equal(p.effect, B.EFFECTS[p.id].text);
  }
  assert.deepEqual(A.catalogue().find((p) => p.id === 'yoyo').effectDist, { yd: 20, m: 18 });
  assert.equal(A.catalogue().find((p) => p.id === 'sticky').effectDist, null);
});

test('the page has the same lines (public/arcade/ball-effects.js) and writes them in the player\'s units', async () => {
  const C = await import('../public/arcade/ball-effects.js');
  const U = await import('../public/units.mjs');
  assert.deepEqual(Object.keys(C.BALL_EFFECTS), Object.keys(B.EFFECTS));
  for (const id of ids) {
    assert.deepEqual(C.BALL_EFFECTS[id], { effect: B.EFFECTS[id].text, dist: B.EFFECTS[id].dist || null }, id);
    assert.equal(C.effectLine(id, 'yd'), B.effectText(id, 'yd'), id);
    assert.equal(C.effectLine({ id }, 'metric'), B.effectText(id, 'metric'), id);
  }
  // the server's entry wins over the page's own table, field by field
  assert.equal(C.effectLine({ id: 'yoyo', effect: 'BACK {d}', effectDist: { yd: 9, m: 8 } }, 'yd'), 'BACK 9 YARDS');
  assert.equal(C.effectLine({ id: 'unknown-ball' }), '');
  // it follows the setting (SETTINGS > UNITS)
  const was = U.getUnits();
  try {
    U.setUnits('metric');
    assert.equal(C.effectLine('skipper'), 'SKIPS OFF WATER UP TO 5 TIMES, ABOUT 70 METRES IN ALL');
    assert.equal(C.cursedLine('gust'), 'A CROSSWIND BLOWS THIS SHOT UP TO 45 METRES SIDEWAYS');
    assert.equal(C.effectLine({ id: 'magnet', effect: 'IN FROM {d}', effectDist: null }), 'IN FROM A FEW METRES', 'no number: a few of your own units');
    U.setUnits('yd');
    assert.equal(C.effectLine('skipper'), 'SKIPS OFF WATER UP TO 5 TIMES, ABOUT 80 YARDS IN ALL');
  } finally { U.setUnits(was); }
  // a trick as the player it is cast on reads it: the same numbers
  assert.equal(C.cursedLine('tiny-cup'), 'YOUR CUP IS 4X SMALLER THIS SHOT');
  assert.ok(B.EFFECTS['tiny-cup'].text.includes('4X'));
  assert.equal(C.cursedLine('rocket'), '');
});

test('fog has no physics: the HUD hides the yardage readouts, the new ones too', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'arcade', 'arcade.css'), 'utf8');
  assert.match(css, /#hud\.arc-fog #lie-pin/);
  assert.match(css, /#hud\.arc-fog \[data-yardage\]/);
  const lineup = fs.readFileSync(path.join(__dirname, '..', 'public', 'lineup.js'), 'utf8');
  const readout = lineup.slice(lineup.indexOf('_renderAimReadout() {'));
  assert.ok((readout.match(/data-yardage/g) || []).length >= 4, 'the aim mark and the gadget distances are fogged with the rest');
});

test('every screen that shows a ball says what it does', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', 'arcade', f), 'utf8');
  const hud = read('arcade.js');
  for (const where of ['arc-dock-fx', 'arc-detail-text', 'arc-chest-prize', 'ARMED: ', 'cursedLine(id)']) assert.ok(hud.includes(where), where);
  assert.ok((hud.match(/effectLine\(/g) || []).length >= 6, 'the dock line, the slot, its label, the ball bag, the ARMED flash, the chest');
  assert.match(read('match.js'), /effect: effectLine\(/);                 // ballInfo: the stage's free ball, the winner's chest
  for (const f of ['match.js', 'party.js']) { assert.match(read(f), /free\.effect/); assert.match(read(f), /c\.effect/); }
  assert.match(read('shell.js'), /effectLine\(b\)/);                      // HOW TO PLAY
});
