// The UPDATE AVAILABLE chip (public/arcade/shell.js, lib/update-check.js): on the title screen
// only, beside the version, never during play or as a pop-up; pressing it opens the download
// page in the player's own browser and does not leave the title. And the SETTINGS switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Shell } from '../public/arcade/shell.js';

const S = Shell.prototype;
const src = fs.readFileSync(new URL('../public/arcade/shell.js', import.meta.url), 'utf8');
const newer = { enabled: true, current: '1.0.0-beta.3', latest: '1.0.0-beta.5', newer: true, url: 'https://simclashgolf.com/install.html', publishedAt: null, checkedAt: null };
const shellWith = (update, extra = {}) => Object.assign(Object.create(S), { update, ...extra });

test('the title shows the chip beside the version when a newer version is out, and nothing otherwise', () => {
  const html = shellWith(newer)._title();
  assert.match(html, /<footer class="sc-title-foot"><span class="sc-title-ver">[^]*<button type="button" class="sc-update" data-sc="update"[^>]*>UPDATE AVAILABLE: 1\.0\.0-beta\.5<i aria-hidden="true">·<\/i><b>GET IT<\/b><\/button><\/span>/);
  for (const u of [null, { ...newer, newer: false }, { ...newer, enabled: false }, { ...newer, url: 'http://evil.example/x' }, { ...newer, url: 'javascript:alert(1)' }, { ...newer, latest: null }]) {
    assert.doesNotMatch(shellWith(u)._title(), /sc-update/, JSON.stringify(u));
  }
  assert.doesNotMatch(shellWith({ ...newer, latest: '<img src=x>' })._title(), /<img/, 'escaped');
});

test('the chip is drawn from the title screen only: no other screen, the play header or an overlay calls it', () => {
  const calls = [...src.matchAll(/this\._(?:updateChip|titleVer)\(\)/g)].map((m) => m.index);
  assert.ok(calls.length >= 2);
  // every call sits in _title(), _titleVer() or the title branch of _onUpdate()
  const owner = (at) => {
    const before = src.slice(0, at);
    const m = [...before.matchAll(/^ {2}(?:async )?(_[A-Za-z]+)\(/gm)].pop();
    return m && m[1];
  };
  for (const at of calls) assert.ok(['_title', '_titleVer', '_onUpdate'].includes(owner(at)), `called from ${owner(at)}`);
  const onUpdate = src.slice(src.indexOf('  _onUpdate(d) {'), src.indexOf('  async _setUpdateCheck('));
  assert.match(onUpdate, /this\.m\.screen === 'title'/, 'only patched in while the title is up');
  assert.doesNotMatch(src, /toast\([^)]*[Uu]pdate/, 'never a pop-up');
  // the css: a quiet chip, no motion
  const css = fs.readFileSync(new URL('../public/arcade/shell.css', import.meta.url), 'utf8');
  const rules = css.split(/\r?\n/).filter((l) => /\.sc-update/.test(l)).join('\n');
  assert.ok(rules.length > 0);
  assert.doesNotMatch(rules, /animation/);
});

test('pressing the chip opens the page with noopener and stays on the title; anywhere else leaves it', () => {
  const opened = [];
  globalThis.window = { open: (...a) => { opened.push(a); return null; } };
  try {
    const done = [];
    const sh = shellWith(newer, { m: { screen: 'title' }, _do: (eff) => done.push(eff) });
    const chip = { closest: (sel) => (sel === '[data-sc="update"]' ? chip : null) };
    let prevented = false;
    sh._click({ target: chip, preventDefault: () => { prevented = true; } });
    assert.deepEqual(opened, [['https://simclashgolf.com/install.html', '_blank', 'noopener,noreferrer']]);
    assert.equal(prevented, true);
    assert.deepEqual(done, [], 'still on the title');
    sh._click({ target: { closest: () => null }, preventDefault() {} });
    assert.deepEqual(done, [{ type: 'leave-title' }]);
    // nothing newer, or not an https address: nothing is opened
    opened.length = 0;
    shellWith({ ...newer, newer: false })._openUpdate();
    shellWith({ ...newer, url: 'file:///C:/x.exe' })._openUpdate();
    assert.deepEqual(opened, []);
  } finally { delete globalThis.window; }
});

test('SETTINGS has CHECK FOR UPDATES: ON / OFF with its one line of help, and it tells the server', async () => {
  const sent = [];
  const sh = shellWith(newer, {
    doc: { getElementById: () => null }, snap: null, sound: null, audio: null, volume: 0.8, announcer: true, display: null, lm: { connected: false },
    m: { screen: 'settings' }, _render() {},
    fetchJson: async (url, init) => { sent.push([url, JSON.parse(init.body)]); return { ...newer, enabled: false, newer: false }; },
  });
  const row = sh._settingsRows().find((r) => r.id === 'updates');
  assert.ok(row);
  assert.equal(row.label, 'CHECK FOR UPDATES');
  assert.deepEqual(row.options, [['on', 'ON'], ['off', 'OFF']]);
  assert.equal(row.value, 'on');
  assert.equal(row.hint, 'Asks GitHub once a day whether a newer version is out. Nothing about you is sent.');
  await row.set('off');
  assert.deepEqual(sent, [['/api/update/settings', { updateCheck: false }]]);
  assert.equal(sh.update.enabled, false);
  assert.equal(sh._settingsRows().find((r) => r.id === 'updates').value, 'off');
});
