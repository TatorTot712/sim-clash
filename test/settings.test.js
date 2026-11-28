'use strict';
// Round settings (lib/settings.js): the gimme distance the player picks, kept across
// restarts, and how the round concedes a short putt with it (lib/game.js).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Game } = require('../lib/game');
const S = require('../lib/settings');

const quiet = { warn() {} };

test('defaults: a 3 ft gimme in yards, whatever the patch is not', () => {
  assert.deepEqual(S.normalizeSettings(null), { gimmeFt: 3, units: 'yd' });
  assert.deepEqual(S.normalizeSettings([]), { gimmeFt: 3, units: 'yd' });
  assert.deepEqual(new Game().settings, { gimmeFt: 3, units: 'yd' });
});

test('the gimme: clamped to 0..10 ft, to the half foot, from a number or a numeric string', () => {
  assert.equal(S.normalizeSettings({ gimmeFt: 3 }).gimmeFt, 3);
  assert.equal(S.normalizeSettings({ gimmeFt: '5' }).gimmeFt, 5);
  assert.equal(S.normalizeSettings({ gimmeFt: 2.3 }).gimmeFt, 2.5);
  assert.equal(S.normalizeSettings({ gimmeFt: -4 }).gimmeFt, 0);
  assert.equal(S.normalizeSettings({ gimmeFt: 40 }).gimmeFt, S.GIMME_MAX_FT);
  // the old key held feet too
  assert.equal(S.normalizeSettings({ gimmeYd: 2 }).gimmeFt, 2);
  // a patch keeps what it doesn't name
  assert.deepEqual(S.normalizeSettings({}, { gimmeFt: 3, units: 'yd' }), { gimmeFt: 3, units: 'yd' });
  assert.equal('gimmeYd' in S.normalizeSettings({ gimmeYd: 2 }, { gimmeYd: 5, units: 'yd' }), false);
});

test('a value it cannot use is refused with BAD_SETTING', () => {
  for (const patch of [{ gimmeFt: 'close' }, { gimmeFt: null }, { gimmeFt: '' }, { gimmeFt: Infinity }, { units: 'm' }]) {
    assert.throws(() => S.normalizeSettings(patch), (e) => e.code === 'BAD_SETTING', JSON.stringify(patch));
  }
});

test('settings.json: saved and read back; a missing or broken file is ignored', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'birdie-settings-'));
  try {
    const file = path.join(dir, 'settings.json');
    assert.equal(S.loadSettingsFile(file, quiet), null);
    S.saveSettingsFile(file, { gimmeFt: 3, units: 'yd' });
    assert.deepEqual(S.loadSettingsFile(file, quiet), { gimmeFt: 3, units: 'yd' });
    fs.writeFileSync(file, '{ not json');
    assert.equal(S.loadSettingsFile(file, quiet), null);
    fs.writeFileSync(file, JSON.stringify({ settings: { gimmeFt: 'far' } }));
    assert.equal(S.loadSettingsFile(file, quiet), null);
    // a file written before the rename
    fs.writeFileSync(file, JSON.stringify({ gimmeYd: 5, units: 'yd' }));
    assert.deepEqual(S.loadSettingsFile(file, quiet), { gimmeFt: 5, units: 'yd' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// A green the size of the hole, the ball 2 m (6.6 ft) short of the cup, and a putt so
// soft it barely moves: whether it is conceded is the gimme setting's call.
function puttFromSixFeet(gimmeFt) {
  const g = new Game();
  g.setCourse({
    name: 'Gimme Green', boundary: null, elevation: null,
    surfaces: [{ kind: 'green', poly: [[-60, -20], [60, -20], [60, 160], [-60, 160]] }],
    holes: [{ par: 4, tee: [0, 0], pin: [0, 100], lengthYd: 110, line: [[0, 0], [0, 100]] }],
  });
  g.settings = S.normalizeSettings({ gimmeFt }, g.settings);
  g.ball = { x: 0, y: 98 };
  g.lie = 'green';
  const r = g.handleShot({ Speed: 0.2, VLA: 0, HLA: 0, TotalSpin: 0 });
  return { g, r };
}

test('the gimme setting decides whether a short putt is conceded', () => {
  const eight = puttFromSixFeet(8);
  assert.equal(eight.g.holed, true);
  assert.equal(eight.g.strokes, 2, 'the putt and the conceded tap-in');
  assert.match(eight.r.note, /Gimme inside 8 ft/);

  const three = puttFromSixFeet(3);
  assert.equal(three.g.holed, false);
  assert.equal(three.g.strokes, 1);

  const off = puttFromSixFeet(0);
  assert.equal(off.g.holed, false, 'gimme off: every putt is holed out');
});

test('gimme migration: a settings file from before the 3 ft default that still has the old 8 is read as 3, once; a chosen value is kept', () => {
  const load = (data) => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'birdie-settings-')), 'settings.json');
    fs.writeFileSync(file, JSON.stringify(data));
    return { got: S.loadSettingsFile(file, quiet), file };
  };
  const eight = load({ version: 1, settings: { gimmeFt: 8, units: 'metric' } });
  assert.deepEqual(eight.got, { gimmeFt: 3, units: 'metric' }, 'old file with 8: 3, the rest kept');
  const back = JSON.parse(fs.readFileSync(eight.file, 'utf8'));
  assert.equal(back.version, 2, 'written back in the new version');
  assert.equal(back.settings.gimmeFt, 3);
  assert.equal(load({ version: 1, settings: { gimmeFt: 5 } }).got.gimmeFt, 5, 'old file with 5: kept');
  assert.equal(load({ version: 1, settings: { gimmeFt: 0 } }).got.gimmeFt, 0, 'old file with 0: kept');
  assert.equal(load({ gimmeYd: 8 }).got.gimmeFt, 3, 'a bare old file under the old name too');
  // chosen after the change
  assert.equal(load({ version: 2, settings: { gimmeFt: 8 } }).got.gimmeFt, 8, 'new file with 8: kept');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'birdie-settings-')), 'settings.json');
  S.saveSettingsFile(file, { gimmeFt: 8 });
  assert.equal(S.loadSettingsFile(file, quiet).gimmeFt, 8, 'saved as 8 now: still 8 on the next start');
});

// v6:units a first run starts in the units of the PC's country; a choice is never touched
test('units: the country decides until the player picks', () => {
  for (const c of ['US', 'us', 'GB', 'IE', 'CA', 'JP']) assert.equal(S.regionUnits(c), 'yd', c);
  for (const c of ['DE', 'FR', 'AU', 'NZ', 'SE', 'ZA', 'KR', 'es']) assert.equal(S.regionUnits(c), 'metric', c);
  for (const c of ['', null, undefined, 'USA', '12', 'e', {}]) assert.equal(S.regionUnits(c), 'yd', `unknown (${String(c)}): yards, as before`);
  assert.deepEqual(S.firstRunSettings('DE'), { ...S.DEFAULTS, units: 'metric' });
  assert.deepEqual(S.firstRunSettings(undefined), { ...S.DEFAULTS });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'units-'));
  const file = path.join(dir, 'settings.json');
  // a file from before UNITS existed: the country decides
  fs.writeFileSync(file, JSON.stringify({ version: 2, settings: { gimmeFt: 5 } }));
  assert.equal(S.loadSettingsFile(file, quiet, { country: 'DE' }).units, 'metric');
  assert.equal(S.loadSettingsFile(file, quiet, { country: 'US' }).units, 'yd');
  assert.equal(S.loadSettingsFile(file, quiet).units, 'yd', 'no country known: yards');
  // a choice the player made stands, whatever the country
  fs.writeFileSync(file, JSON.stringify({ version: 2, settings: { gimmeFt: 5, units: 'yd' } }));
  assert.equal(S.loadSettingsFile(file, quiet, { country: 'DE' }).units, 'yd');
  fs.writeFileSync(file, JSON.stringify({ version: 2, settings: { gimmeFt: 5, units: 'metric' } }));
  assert.equal(S.loadSettingsFile(file, quiet, { country: 'US' }).units, 'metric');
  fs.rmSync(dir, { recursive: true, force: true });
});
