'use strict';
// v5:display Which display the game is shown on: the choice kept in window.json and found
// again (lib/app-shell.js), main.js opening and moving the window against a fake Electron
// with two displays (test/helpers/main-harness.cjs), the Shift+F11 shortcut, a display going
// away, and the way the settings screen asks (lib/display-bridge.js). Nothing here opens a
// window; no real second monitor was involved.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { readWindowPrefs, writeWindowPrefs, pickDisplay, displayList, nextDisplay, windowBoundsOn } = require('../lib/app-shell.js');

const D1 = { id: 11, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const D2 = { id: 22, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1440 } };
const D3 = { id: 5, bounds: { x: -1280, y: 200, width: 1280, height: 720 } };   // left of the primary, no work area given

test('window.json: the display choice is kept beside full screen, and a file without one reads as before', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'display-prefs-'));
  const file = path.join(dir, 'window.json');
  assert.equal(writeWindowPrefs(file, { fullscreen: true }), true);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"fullscreen":true}\n', 'no choice: the file is what it always was');
  assert.deepEqual(readWindowPrefs(file), { fullscreen: true });
  writeWindowPrefs(file, { fullscreen: false, display: { id: 22, bounds: D2.bounds, extra: 'dropped' } });
  assert.deepEqual(readWindowPrefs(file), { fullscreen: false, display: { id: 22, bounds: D2.bounds } });
  // a choice that is not one is not read
  for (const bad of ['"x"', '{}', '{"id":"22"}', 'null', '[1]']) {
    fs.writeFileSync(file, `{"fullscreen":true,"display":${bad}}`);
    assert.deepEqual(readWindowPrefs(file), { fullscreen: true }, bad);
  }
  fs.writeFileSync(file, '{"fullscreen":true,"display":{"id":7,"bounds":{"x":"left"}}}');
  assert.deepEqual(readWindowPrefs(file), { fullscreen: true, display: { id: 7, bounds: null } }, 'an id alone still names a display');
});

test('pickDisplay: by id, else by the same bounds, else nothing (the caller opens as before)', () => {
  const all = [D1, D2, D3];
  assert.equal(pickDisplay(all, null), null);
  assert.equal(pickDisplay(all, undefined), null);
  assert.equal(pickDisplay(all, { id: 22, bounds: D2.bounds }), D2);
  assert.equal(pickDisplay(all, { id: 22, bounds: D1.bounds }), D2, 'the id wins over the bounds');
  assert.equal(pickDisplay(all, { id: 99, bounds: { ...D2.bounds } }), D2, 'a display plugged in again under a new id');
  assert.equal(pickDisplay(all, { id: 99, bounds: { ...D2.bounds, width: 1920 } }), null, 'another size is another display');
  assert.equal(pickDisplay(all, { id: 99, bounds: null }), null);
  assert.equal(pickDisplay([D1], { id: 22, bounds: D2.bounds }), null, 'unplugged');
  assert.equal(pickDisplay([], { id: 22 }), null);
  assert.equal(pickDisplay(null, { id: 22 }), null);
  assert.equal(pickDisplay([{ id: 22 }, { bounds: D2.bounds }, null], { id: 22, bounds: D2.bounds }), null, 'a display without a place or an id is not one');
});

test('displayList and nextDisplay: left to right, numbered from 1, round and round', () => {
  assert.deepEqual(displayList([D2, D1, D3], { primaryId: 11, currentId: 22 }), [
    { n: 1, id: 5, width: 1280, height: 720, primary: false, current: false },
    { n: 2, id: 11, width: 1920, height: 1080, primary: true, current: false },
    { n: 3, id: 22, width: 2560, height: 1440, primary: false, current: true },
  ]);
  assert.deepEqual(displayList(undefined), []);
  assert.equal(nextDisplay([D2, D1, D3], 5), D1);
  assert.equal(nextDisplay([D2, D1, D3], 11), D2);
  assert.equal(nextDisplay([D2, D1, D3], 22), D3, 'after the last comes the first');
  assert.equal(nextDisplay([D2, D1], 404), D1, 'from a display that is gone: the first');
  assert.equal(nextDisplay([D1], 11), null, 'one display: nowhere to go');
  assert.equal(nextDisplay([], 11), null);
  // stacked displays: top first
  const up = { id: 3, bounds: { x: 0, y: -1080, width: 1920, height: 1080 } };
  assert.deepEqual(displayList([D1, up]).map((d) => d.id), [3, 11]);
});

test('windowBoundsOn: inside the display, centred, never larger than it', () => {
  assert.deepEqual(windowBoundsOn(D2, { width: 1600, height: 900 }), { x: 2400, y: 270, width: 1600, height: 900 });
  assert.deepEqual(windowBoundsOn(D1, { width: 1600, height: 900 }), { x: 160, y: 70, width: 1600, height: 900 }, 'in the work area (above the taskbar)');
  const small = windowBoundsOn(D3, { width: 1600, height: 900 });
  assert.deepEqual(small, { x: -1280, y: 200, width: 1280, height: 720 }, 'a display smaller than the window: the window is the display');
  for (const d of [D1, D2, D3]) {
    const b = windowBoundsOn(d);
    const a = d.workArea || d.bounds;
    assert.ok(b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height, `on display ${d.id}`);
  }
});

// ---- main.js, against a fake Electron with two displays (11: the primary, left; 22: right)
function run(scenario) {
  const out = spawnSync(process.execPath, [path.join(__dirname, 'helpers', 'main-harness.cjs'), scenario], { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  return JSON.parse(out.stdout.trim().split('\n').pop());
}
const onD2 = { x: 2400, y: 270, width: 1600, height: 900 };
const onD1 = { x: 160, y: 70, width: 1600, height: 900 };
const move = (to) => [['setFullScreen', false], ['setBounds', to], ['setFullScreen', true]];
const choice = (d) => ({ id: d.id, bounds: d.bounds });

test('main.js: with no saved choice the window is opened exactly as before, and window.json keeps its old shape', () => {
  for (const scenario of ['ok', 'windowed']) {
    const r = run(scenario);
    assert.equal(r.windowAt, null, `${scenario}: no position is asked for`);
    assert.equal('display' in r.prefs, false, `${scenario}: nothing about a display is written`);
  }
  assert.deepEqual(run('ok').prefs, { fullscreen: true });
  assert.deepEqual(run('ok').security, {}, 'no preload script and no node in the page: the page asks over the game server');
  assert.equal(run('ok').log.find((l) => l[0] === 'window')[1].contextIsolation, true);
});

test('main.js: the game opens on the remembered display, full screen there', () => {
  const r = run('display-saved');
  assert.deepEqual(r.windowAt, onD2);
  assert.equal(r.log.find((l) => l[0] === 'window')[1].fullscreen, true);
  assert.deepEqual(r.display.list.displays.map((d) => [d.n, d.id, d.primary, d.current]), [[1, 11, true, false], [2, 22, false, true]]);
  assert.deepEqual(r.prefs, { fullscreen: true, display: choice(D2) });
});

test('main.js: a display that came back under another id is found by its bounds', () => {
  const r = run('display-bounds');
  assert.deepEqual(r.windowAt, onD2);
  assert.equal(r.display.list.displays.find((d) => d.current).id, 22);
});

test('main.js: a remembered display that is gone: the window opens as before (the primary), nothing off screen, and the choice is kept', () => {
  const r = run('display-gone');
  assert.equal(r.windowAt, null);
  assert.equal(r.display.list.displays.find((d) => d.current).id, 11);
  assert.equal(r.prefs.display.id, 99, 'still remembered for when it is plugged in again');
  assert.ok(r.log.some((l) => l[0] === 'loadURL' && String(l[1]).startsWith('http')), 'the game still loads');
});

test('main.js: Shift+F11 moves the game to the next display, keeps full screen, and the choice is saved', () => {
  const r = run('display-cycle');
  const d = r.display;
  assert.deepEqual(d.shortcuts, ['F11', 'Shift+F11']);
  assert.deepEqual(d.first.moves, move(onD2));
  assert.deepEqual(d.first.prefs, { fullscreen: true, display: choice(D2) }, 'saved, and full screen is still the player\'s setting');
  assert.equal(d.first.list.find((x) => x.current).id, 22);
  assert.deepEqual(d.second.moves, move(onD1), 'and round to the first again');
  assert.deepEqual(d.second.prefs, { fullscreen: true, display: choice(D1) });
  assert.deepEqual(d.windowKey, { eaten: false, moves: [] }, 'the key is not handled twice when the global shortcut has it');
});

test('main.js: the settings screen lists the displays and moves the game at once, through the game server', () => {
  const d = run('display-cycle').display;
  assert.equal(d.list.available, true);
  assert.equal(d.list.shortcut, 'SHIFT+F11');
  assert.deepEqual(d.list.displays, [
    { n: 1, id: 11, width: 1920, height: 1080, primary: true, current: true },
    { n: 2, id: 22, width: 2560, height: 1440, primary: false, current: false },
  ]);
  assert.equal(d.chosen.ok, true);
  assert.equal(d.chosen.displays.find((x) => x.current).id, 22);
  assert.deepEqual(d.afterChosen.moves, move(onD2));
  assert.deepEqual(d.afterChosen.prefs, { fullscreen: true, display: choice(D2) });
  assert.equal(d.next.displays.find((x) => x.current).id, 11);
  assert.deepEqual(d.afterNext.moves, move(onD1));
  assert.equal(d.unknown.ok, false);
  assert.match(d.unknown.error, /not connected/);
});

test('main.js: only the game\'s own window can move it (the nonce, and the loopback address)', () => {
  const d = run('display-cycle').display;
  for (const refused of [d.noNonce, d.wrongNonce]) {
    assert.equal(refused.ok, false);
    assert.doesNotMatch(JSON.stringify(refused), /NONCE/, 'the nonce is never sent back');
  }
  assert.deepEqual(d.afterRefused.moves, [], 'nothing moved');
  assert.deepEqual(d.lan, { code: 200, ok: true, available: false, displays: [] }, 'a tablet mirroring the game is not offered the setting');
  assert.equal(d.lanMove.ok, false);
  assert.equal(d.lanMove.code, 403);
});

test('main.js: the display the game is on is unplugged: it moves to one that exists; plugged in again: it goes back', () => {
  const d = run('display-unplug').display;
  assert.deepEqual(d.removed.moves, move(onD1), 'onto the primary, full screen kept');
  assert.deepEqual(d.removed.prefs, { fullscreen: true, display: choice(D2) }, 'the choice is kept');
  assert.deepEqual(d.removed.list.map((x) => [x.id, x.current]), [[11, true]]);
  assert.deepEqual(d.other, [], 'another display going away moves nothing');
  assert.deepEqual(d.added.moves, move(onD2));
  assert.deepEqual(d.added.prefs, { fullscreen: true, display: choice(D2) });
});

test('the DISPLAY setting names a display in plain words: its number, its size, and which is the main one', async () => {
  const { displayLabel } = await import('../public/arcade/shell-core.js');
  const rows = displayList([D2, D1], { primaryId: 11, currentId: 22 });
  assert.deepEqual(rows.map(displayLabel), ['1 · 1920×1080 · MAIN', '2 · 2560×1440']);
});

test('the display bridge: no desktop window (node server.js): the setting is not available, and nothing throws', async () => {
  const bridge = require('../lib/display-bridge.js');
  bridge.register(null);
  const ask = async (method, body) => {
    let out = null;
    await bridge.handle({ method }, {}, { loopback: true, json: (_res, obj, code = 200) => { out = { code, ...obj }; }, readBody: async () => body });
    return out;
  };
  assert.deepEqual(await ask('GET'), { code: 200, ok: true, available: false, displays: [] });
  assert.equal((await ask('POST', { id: 1 })).ok, false);
  // a handler that fails is an answer, not a crash
  bridge.register({ nonce: 'n', list: () => { throw new Error('no screen'); }, choose: () => { throw new Error('boom'); }, next: () => false });
  assert.deepEqual(await ask('GET'), { code: 200, ok: true, available: false, displays: [], shortcut: 'SHIFT+F11' });
  assert.equal((await ask('POST', { id: 1, nonce: 'n' })).code, 500);
  assert.equal((await ask('POST', { id: 'left', nonce: 'n' })).code, 400);
  assert.equal((await ask('POST', { next: true, nonce: 'n' })).code, 404);
  bridge.register(null);
});
