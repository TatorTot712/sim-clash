// v5:units Yards, feet and mph, or metres and km/h (public/units.mjs; SETTINGS > UNITS).
// The formatter in both systems; the default writing exactly what the screens wrote before
// it existed (against the old expressions over a sweep of values, and against a sample of
// real screen text taken from the unchanged code: test/fixtures/units-default-text.json);
// the server's sentences read in metres; the setting kept across restarts; and the screens'
// own helpers switching live.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as U from '../public/units.mjs';
import { sample } from './helpers/units-sample.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const M = 'metric';
const metric = async (fn) => { U.setUnits(M); try { return await fn(); } finally { U.setUnits('yd'); } };

const SWEEP = [];
for (let v = 0; v <= 12; v += 0.01) SWEEP.push(+v.toFixed(2));
for (let v = 12; v <= 130; v += 0.37) SWEEP.push(+v.toFixed(2));
for (let v = 130; v <= 1600; v += 7.3) SWEEP.push(+v.toFixed(1));
SWEEP.push(0.049, 0.5, 0.95, 0.99, 9.95, 9.949, 29.999, 30, 99.94, 99.95, 99.96, 100, 2.5, 3.5, 1e6);

test('the default is yards, and only "metric" is anything else', () => {
  assert.equal(U.getUnits(), 'yd');
  assert.equal(U.isMetric(), false);
  assert.deepEqual([...U.UNIT_SYSTEMS], ['yd', 'metric']);
  for (const junk of ['m', 'metres', 'YD', '', null, undefined, 3, {}]) { U.setUnits(junk); assert.equal(U.getUnits(), 'yd', String(junk)); }
});

test('yards: the converters hand their number back untouched, and the unit words are the old ones', () => {
  for (const v of [0, 0.4, 12.34, 164.4, -7.6, NaN, Infinity, undefined, null, '150']) {
    assert.ok(Object.is(U.yd(v), v) && Object.is(U.ft(v), v) && Object.is(U.mph(v), v), String(v));
    assert.ok(Object.is(U.yd(v, 2), v) && Object.is(U.ft(v, 0), v) && Object.is(U.mph(v, 1), v), String(v));
  }
  assert.deepEqual([U.ydWord(), U.ydWord(true), U.ftWord(), U.ftWord(true), U.mphWord(), U.mphWord(true), U.inWord(), U.inWord(true), U.yShort()],
    ['yd', 'YD', 'ft', 'FT', 'mph', 'MPH', 'in', 'IN', 'y']);
});

test('yards: every ready-made text is exactly the expression the screens used before', () => {
  // the old code, as it stood in the files named
  const old = {
    toGoText: (yd) => (yd < 30 ? `${Math.max(1, Math.round(yd * 3))} FT` : `${Math.round(yd)} YD`),                                   // arcade/match.js
    ftTextFine: (ft) => (ft < 1 ? `${Math.max(1, Math.round(ft * 12))} IN` : `${ft < 100 ? (Math.round(ft * 10) / 10).toFixed(1) : Math.round(ft)} FT`),   // arcade/match.js, arcade/bullseye.js
    ft1: (v) => (v < 1 ? `${Math.max(1, Math.round(v * 12))} in` : `${v < 10 ? Math.round(v * 10) / 10 : Math.round(v)} ft`),           // app.js
    yards: (v) => `${Math.round(v)} yd`, YARDS: (v) => `${Math.round(v)} YD`,
    feet: (v) => `${Math.round(v)} ft`, FEET: (v) => `${Math.round(v)} FT`,
    speed: (v) => `${Math.round(v)} mph`, SPEED: (v) => `${Math.round(v)} MPH`,
    fixed0: (v) => v.toFixed(0), fixed1: (v) => v.toFixed(1),
  };
  for (const v of SWEEP) {
    assert.equal(U.toGo(v, { up: true }), old.toGoText(v), `toGo ${v}`);
    assert.equal(U.near(v, { up: true, fine: true }), old.ftTextFine(v), `near fine ${v}`);
    assert.equal(U.near(v), old.ft1(v), `near ${v}`);
    assert.equal(U.yards(v), old.yards(v)); assert.equal(U.yards(v, { up: true }), old.YARDS(v));
    assert.equal(U.feet(v), old.feet(v)); assert.equal(U.feet(v, { up: true }), old.FEET(v));
    assert.equal(U.feetN(v), String(Math.round(v)));
    assert.equal(U.height(v), old.feet(v)); assert.equal(U.height(v, { up: true }), old.FEET(v));
    assert.equal(U.speed(v), old.speed(v)); assert.equal(U.speed(v, { up: true }), old.SPEED(v));
    assert.equal(U.yd(v).toFixed(0), old.fixed0(v)); assert.equal(U.mph(v, 1).toFixed(1), old.fixed1(v));
  }
});

test('yards: a sample of real screen text is byte for byte what it was before the setting existed', async () => {
  const before = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'units-default-text.json'), 'utf8'));
  const now = await sample();
  assert.ok(Object.keys(before).length >= 20);
  for (const key of Object.keys(before)) assert.deepEqual(now[key], before[key], key);
  assert.deepEqual(Object.keys(now).sort(), Object.keys(before).sort());
});

test('metric: long distances in whole metres, short ones with a decimal, heights whole, speeds in km/h', () => {
  assert.equal(U.yards(164.4, {}, M), '150 m');
  assert.equal(U.yards(60, { up: true }, M), '55 M');
  assert.equal(U.yards(0, {}, M), '0 m');
  assert.equal(U.feet(23, { up: true }, M), '7.0 M');         // the player's own example
  assert.equal(U.feet(8, {}, M), '2.4 m');
  assert.equal(U.feet(400, {}, M), '122 m', 'no decimals on a hundred metres');
  assert.equal(U.feetN(23, M), '7.0');
  assert.equal(U.height(96, {}, M), '29 m');
  assert.equal(U.height(100, { up: true }, M), '30 M');
  assert.equal(U.speed(152, {}, M), '245 km/h');
  assert.equal(U.speed(8, { up: true }, M), '13 KM/H');
  assert.equal(U.yd(100, 0, M), 91);
  assert.equal(U.yd(7.5, 1, M), 6.9);
  assert.equal(U.ft(10, 1, M), 3);
  assert.equal(U.ft(100, 0, M), 30);
  assert.equal(U.mph(106.3, 1, M), 171.1);
  assert.deepEqual([U.ydWord(false, M), U.ydWord(true, M), U.ftWord(false, M), U.ftWord(true, M), U.mphWord(false, M), U.mphWord(true, M), U.inWord(false, M), U.inWord(true, M), U.yShort(M)],
    ['m', 'M', 'm', 'M', 'km/h', 'KM/H', 'cm', 'CM', 'm']);
});

test('metric: how close a ball finished: centimetres under a metre, the centimetre kept where a duel is decided', () => {
  assert.equal(U.near(0.5, { up: true, fine: true }, M), '15 CM');
  assert.equal(U.near(0.04, {}, M), '1 cm', 'never 0');
  assert.equal(U.near(3.2, {}, M), '98 cm');
  assert.equal(U.near(3.3, {}, M), '1.0 m');
  assert.equal(U.near(6.84, { up: true, fine: true }, M), '2.08 M');
  assert.equal(U.near(14.2, { up: true, fine: true }, M), '4.33 M');
  assert.notEqual(U.near(14.2, { fine: true }, M), U.near(14.3, { fine: true }, M), 'a tenth of a foot apart still reads apart');
  assert.equal(U.near(60, { fine: true }, M), '18.3 m');
  assert.equal(U.near(14.2, {}, M), '4.3 m');
  assert.equal(U.near(400, { up: true, fine: true }, M), '122 M');
  // what is left to the hole: a short distance inside 30 yd (the same line as in yards), else whole metres
  assert.equal(U.toGo(8, { up: true }, M), '7.3 M');
  assert.equal(U.toGo(29.9, { up: true }, M), '27.3 M');
  assert.equal(U.toGo(30, { up: true }, M), '27 M');
  assert.equal(U.toGo(164.4, {}, M), '150 m');
  assert.equal(U.toGo(0, {}, M), '0.1 m', 'never 0.0');
});

test('metric: the rounding never drifts (a sweep against the plain conversion)', () => {
  for (const v of SWEEP) {
    assert.equal(U.yards(v, {}, M), `${Math.round(v * 0.9144)} m`, `yards ${v}`);
    assert.equal(U.speed(v, {}, M), `${Math.round(v * 1.609344)} km/h`, `speed ${v}`);
    const m = v * 0.3048;
    assert.equal(U.feet(v, {}, M), `${m < 100 ? m.toFixed(1) : Math.round(m)} m`, `feet ${v}`);
    assert.match(U.near(v, { fine: true }, M), /^\d+(\.\d{1,2})? (cm|m)$/, `near ${v}`);
    assert.match(U.toGo(v, { up: true }, M), /^\d+(\.\d)? M$/, `toGo ${v}`);
  }
});

test('sentences from the server: untouched in yards, rewritten in metric', () => {
  const lines = {
    'Chipped in from 42 yd': 'Chipped in from 38 m',
    'Holed out from 142 yd!': 'Holed out from 130 m!',
    'Inside 10 ft': 'Inside 3.0 m',
    'Alex: 8.5 ft from the pin.': 'Alex: 2.6 m from the pin.',
    'Dave: 3 in from the pin.': 'Dave: 8 cm from the pin.',
    'Holed from 8 in': 'Holed from 20 cm',
    '6 IN': '15 CM',
    'CARRY 150 TO 170 YD': 'CARRY 137 TO 155 M',
    'FINISH INSIDE 40 FT': 'FINISH INSIDE 12.2 M',
    'FLY IT 100 FT HIGH OR MORE': 'FLY IT 30 M HIGH OR MORE',
    'A STINGER: 28 FT HIGH': 'A STINGER: 9 M HIGH',
    'BENT LEFT 12 YD': 'BENT LEFT 11 M',
    '152 YD CARRY · INSIDE 40 FT · BENDS LEFT': '139 M CARRY · INSIDE 12.2 M · BENDS LEFT',
    'A 25 mph crosswind hits their next shot.': 'A 40 km/h crosswind hits their next shot.',
    '25 MPH CROSSWIND ON THIS SHOT': '40 KM/H CROSSWIND ON THIS SHOT',
    '12 MPH · LEFT TO RIGHT · HELPING': '19 KM/H · LEFT TO RIGHT · HELPING',
    '5 TO 12 MPH': '8 TO 19 KM/H',
    'Piped it: +12 yd over your Driver': 'Piped it: +11 m over your Driver',
    'Alex drives 287 yd, 96 to go.': 'Alex drives 262 m, 88 to go.',
    'Alex is in the sand, 14 yd out.': 'Alex is in the sand, 13 m out.',
    'SUDDEN DEATH at Bullseye Bay: closest to the pin from 150 yd.': 'SUDDEN DEATH at Bullseye Bay: closest to the pin from 137 m.',
    'Gimme inside 8 ft (+1)': 'Gimme inside 2.4 m (+1)',
    '148 yd in the grid': '135 m in the grid',
    'Out of the grid (22 yd right)': 'Out of the grid (20 m right)',
    '7 yd from the 100 yd flag: 5 points': '6 m from the 91 m flag: 5 points',
    '2.3 yd from the 75 yd flag: get inside 7 yd to climb': '2 m from the 69 m flag: get inside 6 m to climb',
    'HOLED FROM 120 YD': 'HOLED FROM 110 M',
    '34 FT PUTT': '10.4 M PUTT',
    '287 yd': '262 m',
    // challenges: the text shows a rounded metric figure, the threshold itself stays what it was
    'Carry a drive 200 yards': 'Carry a drive 183 metres',
    'Rack up 1,500 yards of carry': 'Rack up 1,372 metres of carry',
    'Stick one inside 10 feet': 'Stick one inside 3.0 metres',
    'Hole a putt from 10 feet or more': 'Hole a putt from 3.0 metres or more',
    'Hit 3 greens from 100 yards or more': 'Hit 3 greens from 91 metres or more',
    '9 PUTTS · 3 TO 40 FEET': '9 PUTTS · 0.9 TO 12.2 METRES',
    'Sudden death under the lights. Out of the tunnel, 140 yards, a full house.': 'Sudden death under the lights. Out of the tunnel, 128 metres, a full house.',
    'Wall 150 mph': 'Wall 241 km/h',
    '245 YD': '224 M',
  };
  for (const [yards, metres] of Object.entries(lines)) {
    assert.equal(U.text(yards), yards, 'the default never touches a sentence');
    assert.equal(U.text(yards, M), metres);
  }
  // what is not a distance stays as it is
  for (const same of ['3 IN A ROW', 'HIT 5 GREAT SHOTS', 'PAR 3', 'x2 ZONE', 'In the water', 'ROUND 2 OF 3', 'Score 5,000 points', '11 degrees left', '45 m up to the rim', 'an inside line', 'ft', '']) {
    assert.equal(U.text(same, M), same, same);
  }
  assert.equal(U.text(null, M), null);
  assert.equal(U.text(undefined), undefined);
});

test('the setting is live: a listener hears a change once, and can stop listening', () => {
  const heard = [];
  const stop = U.onUnits((u) => heard.push(u));
  assert.equal(U.setUnits('metric'), true);
  assert.equal(U.setUnits('metric'), false, 'the same again is no change');
  assert.equal(U.yards(100), '91 m');
  assert.equal(U.setUnits('yd'), true);
  stop();
  U.setUnits('metric'); U.setUnits('yd');
  assert.deepEqual(heard, ['metric', 'yd']);
  // one listener that throws does not stop the next
  const stopBad = U.onUnits(() => { throw new Error('a screen that is gone'); });
  let after = 0;
  const stopGood = U.onUnits(() => { after++; });
  U.setUnits('metric'); U.setUnits('yd');
  assert.equal(after, 2);
  stopBad(); stopGood();
});

test('the screens follow it: a match header, a duel, a dart, a highlight, the aim, the markers', async () => {
  const yards = await sample();
  const metres = await metric(() => sample());
  assert.equal(U.getUnits(), 'yd');
  // the match HUD: what is left to the pin, the tee shot's length, the sudden-death number to beat
  assert.deepEqual(yards['match.shotNeed'].map((x) => x.text).slice(0, 4), ['TEE SHOT · 150 YD · PAR 3', 'FORWARD TEE · 96 YD · PAR 3', 'ROCKET LOADED · 389 YD', 'SHOT 2 · 164 YD TO THE PIN']);
  assert.deepEqual(metres['match.shotNeed'].map((x) => x.text).slice(0, 4), ['TEE SHOT · 137 M · PAR 3', 'FORWARD TEE · 88 M · PAR 3', 'ROCKET LOADED · 355 M', 'SHOT 2 · 150 M TO THE PIN']);
  assert.equal(yards['match.shotNeed'][6].text, 'BEAT 14.2 FT');
  assert.equal(metres['match.shotNeed'][6].text, 'BEAT 4.33 M');
  assert.equal(metres['match.shotNeed'][7].text, 'BEAT 12 CM');
  assert.equal(metres['match.toGoText'][6], '7.3 M');
  // the wind: the number and its unit; the tone and the words stay on the real speed
  const [wy, wm] = [yards['match.windView'][0], metres['match.windView'][0]];
  assert.deepEqual([wy.num, wy.text, wy.tone], ['8', '8 MPH LEFT TO RIGHT', 'moderate']);
  assert.deepEqual([wm.num, wm.text, wm.tone], ['13', '13 KM/H LEFT TO RIGHT', 'moderate']);
  assert.equal(metres['match.windView'][3].num, '6–19');
  assert.match(metres['match.kit'][3], /<b>14<\/b><em>KM\/H<\/em>/);
  assert.match(yards['match.kit'][3], /<b>9<\/b><em>MPH<\/em>/);
  assert.deepEqual(metres['match.kit'].slice(0, 2), ['PAR 3 · 137 M', '377 M']);
  assert.match(metres['match.menuItems'][0].find((x) => x.id === 'drop').sub, /121 M OUT$/);
  assert.equal(metres['match.holeResultView'].how, 'CLOSEST TO THE PIN: 2.08 M BEATS 4.33 M');
  // the other modes
  assert.equal(metres['party.partyNeed'][2].text, 'SHOT 2 · 150 M TO THE PIN');
  assert.equal(metres['bullseye.ballWords'][1].sub, 'INNER ×2 · 2.08 M');
  assert.equal(metres['duel.shotWords'][0], '139 M · LEFT 11 M · 29 M HIGH · 5.6 M FROM THE PIN');
  assert.equal(yards['duel.shotWords'][0], '152 YD · LEFT 12 YD · 96 FT HIGH · 18 FT FROM THE PIN');
  assert.equal(metres['duel.historyLine'].call, '139 M CARRY · INSIDE 12.2 M · BENDS LEFT');
  assert.deepEqual(metres['highlights.highlightLine'].map((p) => p[p.length - 1]), ['10.4 M PUTT', '263 M CARRY']);
  // the simulator's pieces that the game shows too
  assert.equal(metres['connect.shotText'][0].headline, 'WE SEE YOU: 229 KM/H');
  assert.deepEqual(metres['connect.shotText'][0].stats[0], { label: 'BALL SPEED', value: '229.1', unit: 'KM/H' });
  assert.equal(metres['connect.shotText'][1].headline, 'WE SEE YOU: -- KM/H');
  assert.deepEqual(metres['yardages.aimWords'].map((a) => a.text), ['On the pin', '5 m R', '17 m L']);
  assert.deepEqual(metres['yardages.aimWords'].map((a) => a.yd), yards['yardages.aimWords'].map((a) => a.yd), 'the number kept is still yards');
  assert.deepEqual(metres['yardages.hazardText'], ['121–139', '192+']);
  assert.deepEqual(metres['see-over.markerText'], ['PIN 130 M · +4 M ↑', 'PIN 201 M · −12 M ↓', 'LANDING 88 M · LEVEL']);
  assert.match(metres['gadget-core.summary'][1], /^2 Walls 241 km\/h · /);
  assert.match(yards['gadget-core.summary'][1], /^2 Walls 150 mph · /);
  // and back in yards nothing has stuck
  assert.deepEqual(await sample(), yards);
});

test('the setting itself: yards or metric, refused otherwise, and kept across restarts', () => {
  const S = require('../lib/settings.js');
  assert.deepEqual([...S.UNIT_SYSTEMS], [...U.UNIT_SYSTEMS], 'the server and the page name the same systems');
  assert.equal(S.DEFAULTS.units, 'yd');
  assert.equal(S.normalizeSettings({ units: 'metric' }).units, 'metric');
  assert.deepEqual(S.normalizeSettings({ gimmeFt: 3 }, { gimmeFt: 8, units: 'metric' }), { gimmeFt: 3, units: 'metric' }, 'another setting does not reset it');
  assert.equal(S.normalizeSettings({ units: 'yd' }, { gimmeFt: 8, units: 'metric' }).units, 'yd');
  for (const bad of ['m', 'metres', 'METRIC', 'yards', '', null, 1]) {
    assert.throws(() => S.normalizeSettings({ units: bad }), (e) => e.code === 'BAD_SETTING', String(bad));
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'units-settings-'));
  try {
    const file = path.join(dir, 'settings.json');
    S.saveSettingsFile(file, { gimmeFt: 5, units: 'metric' });
    assert.deepEqual(S.loadSettingsFile(file, { warn() {} }), { gimmeFt: 5, units: 'metric' });
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).settings.units, 'metric');
    // a file from before the setting, and one with a value that is not one
    fs.writeFileSync(file, JSON.stringify({ version: 1, settings: { gimmeFt: 5 } }));
    assert.equal(S.loadSettingsFile(file, { warn() {} }).units, 'yd');
    fs.writeFileSync(file, JSON.stringify({ version: 1, settings: { gimmeFt: 5, units: 'furlongs' } }));
    assert.equal(S.loadSettingsFile(file, { warn() {} }), null, 'a broken file falls back to the defaults');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- v6: the leaks the metric setting used to have ----
test('metric: a hyphen range converts both ends; a minus sign and a "12-footer" are left alone', () => {
  const lines = {
    '12-18 MPH': '19-29 KM/H',
    'Gusts 5-12 mph from the left': 'Gusts 8-19 km/h from the left',
    'Carry it 163-198 yd': 'Carry it 149-181 m',
    '163 - 198 yd': '149 - 181 m',
    '9 PUTTS · 3-40 FEET': '9 PUTTS · 0.9-12.2 METRES',
    '-5 yd': '-5 m',
    'BENT LEFT -12 YD': 'BENT LEFT -11 M',
    'Hole a 12-footer': 'Hole a 12-footer',
    'a 12-foot putt': 'a 12-foot putt',
    'PAR-3 HOLE': 'PAR-3 HOLE',
  };
  for (const [yards, metres] of Object.entries(lines)) {
    assert.equal(U.text(yards), yards, `yards: ${yards}`);
    assert.equal(U.text(yards, M), metres, yards);
  }
});

test('metric: the hole notes and the ball taglines have no distance U.text cannot convert', () => {
  const A = require('../lib/arcade.js');
  // a distance in words ("twenty yards", "one hundred and five yards"): U.text converts digits only
  const spelled = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)(\s+and\s+\w+)?\s+(yards?|feet|foot|metres?|meters?)\b/i;
  for (const p of A.POWERUPS) {
    assert.ok(!spelled.test(p.tagline), `${p.id}: a spelled-out distance (${p.tagline})`);
    assert.ok(!/\b(metres?|meters?)\b/i.test(p.tagline), `${p.id}: metres in a yards sentence`);
  }
  assert.ok(!/yards?/i.test(A.POWERUPS.find((p) => p.id === 'yoyo').tagline), 'the Yo-Yo: its number is in the effect line, which converts');
  // every stage note, green note, route note and blurb: yards and feet in digits, never metres
  const dir = path.join(here, '..', 'tools', 'arcade-holes', 'holes');
  let notes = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/\b(?:note|greenNote|blurb):\s*'((?:[^'\\]|\\.)*)'/g)) {
      notes++;
      const s = m[1];
      assert.ok(!/\b(metres?|meters?)\b/i.test(s), `${f}: metres in "${s}"`);
      assert.ok(!spelled.test(s), `${f}: a spelled-out distance in "${s}"`);
    }
  }
  assert.ok(notes > 20, `read ${notes} notes`);
  // the Ice Pick note both ways
  const ice = '105 yards and 131 feet straight down to a green on a frozen tarn. It plays 25 yards short: a soft wedge.';
  assert.equal(U.text(ice, M), '96 metres and 39.9 metres straight down to a green on a frozen tarn. It plays 23 metres short: a soft wedge.');
  assert.equal(U.text('From the headland, 43 feet down and 151 yards over the lagoon', M), 'From the headland, 13.1 metres down and 138 metres over the lagoon');
});

test('metric: the see-over marker, the connect card and the ball lines follow the setting', async () => {
  const S = await import('../public/render/see-over.js');
  assert.equal(S.markerText('PIN', 130, 50.2), 'PIN 142 YD · +165 FT ↑');
  assert.equal(await metric(() => S.markerText('PIN', 130, 50.2)), 'PIN 130 M · +50 M ↑');
  assert.equal(await metric(() => S.markerText('PIN', 130, 0.3)), 'PIN 130 M · LEVEL');
  // "THAT LOOKS WRONG": lib/connect.js writes mph; the card under a km/h headline says km/h
  const W = await import('../public/arcade/connect.js');
  const C = require('../lib/connect.js');
  const shot = { speedMph: 350, vla: 12, hla: 0, totalSpin: 2500 };
  const { issues } = C.checkShot(shot);
  assert.equal(issues[0].id, 'speed-high');
  const t = await metric(() => W.shotText({ ...shot, check: { issues } }));
  assert.match(t.headline, /KM\/H/);
  assert.ok(t.issues.length > 0 && t.issues.every((i) => !/\bmph\b/i.test(i.text)), JSON.stringify(t.issues));
  assert.equal(W.shotText({ ...shot, check: { issues } }).issues[0].text, issues[0].text, 'yards: as written');
  // a line with no number for its distance: a few of the player's own units
  const B = await import('../public/arcade/ball-effects.js');
  assert.equal(B.effectLine({ id: 'x', effect: 'IN FROM {d}' }, 'metric'), 'IN FROM A FEW METRES');
  assert.equal(B.effectLine({ id: 'x', effect: 'IN FROM {d}' }, 'yd'), 'IN FROM A FEW YARDS');
  // the TEST SWING (practice) slider's speed label is written again when the units change
  const app = fs.readFileSync(path.join(here, '..', 'public', 'app.js'), 'utf8');
  assert.match(app, /U\.onUnits\(\(\) => \{ \$\('ps-speed-v'\)\.textContent = psSpeedText\(\$\('ps-speed'\)\.value\); \}\)/);
});
