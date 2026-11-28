'use strict';
// Telling a player a newer version is out (lib/update-check.js): the version order, the
// checker with a fake fetch (nothing here touches the network), the switch, the guards that
// keep tests and private servers quiet, the cache in the data dir, and the routes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('../lib/update-check');

const quiet = { log() {}, warn() {} };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ob-update-'));
const release = (tag, extra = {}) => ({ status: 200, body: JSON.stringify({ tag_name: tag, published_at: '2026-11-20T10:00:00Z', html_url: `https://github.com/acme/game/releases/tag/${tag}`, ...extra }) });
function fakeFetch(answer) {
  const calls = [];
  const fn = (url, headers, opts) => { calls.push({ url, headers, opts }); return typeof answer === 'function' ? answer() : Promise.resolve(answer); };
  fn.calls = calls;
  return fn;
}
const checker = (o = {}) => U.createUpdateChecker({ dataDir: tmp(), current: '1.0.0-beta.3', owner: 'acme', repo: 'game', allowed: true, log: quiet, ...o });

test('version order: prereleases by their numbers, a release above every prerelease, garbage never newer', () => {
  const table = [
    ['1.0.0-beta.10', '1.0.0-beta.9', 1],
    ['1.0.0-beta.9', '1.0.0-beta.3', 1],
    ['1.0.0-beta.3', '1.0.0-beta.10', -1],
    ['1.0.0', '1.0.0-beta.99', 1],
    ['1.0.0-beta.99', '1.0.0', -1],
    ['v1.0.0-beta.3', '1.0.0-beta.3', 0],
    ['V1.0.1', 'v1.0.0', 1],
    ['1.10.0', '1.9.9', 1],
    ['2.0.0', '1.99.99', 1],
    ['1.0.0-rc.1', '1.0.0-beta.12', 1],
    ['1.0.0-beta', '1.0.0-beta.1', -1],
    ['1.0.0-alpha.1', '1.0.0-alpha.beta', -1],   // numbers sort before words
    ['1.0.0+build.5', '1.0.0', 0],
  ];
  for (const [a, b, want] of table) assert.equal(U.compareVersions(a, b), want, `${a} vs ${b}`);
  for (const junk of ['', 'latest', '1.0', '1.0.0.0', 'v', '1.0.0-', '1.0.0-beta..1', null, undefined, 42, {}, ' 1.x.0 ']) {
    assert.equal(U.compareVersions(junk, '1.0.0'), null, String(junk));
    assert.equal(U.isNewer(junk, '1.0.0-beta.3'), false, String(junk));
  }
  assert.equal(U.isNewer('1.0.0-beta.4', 'garbage'), false);
  assert.equal(U.isNewer('1.0.0-beta.4', '1.0.0-beta.3'), true);
});

test('the request: the releases/latest address, a generic User-Agent and Accept, nothing else', async () => {
  const f = fakeFetch(release('v1.0.0-beta.5'));
  await checker({ fetch: f }).check();
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, 'https://api.github.com/repos/acme/game/releases/latest');
  assert.deepEqual(f.calls[0].headers, { 'User-Agent': 'sim-clash-update-check', Accept: 'application/vnd.github+json' });
  assert.ok(f.calls[0].opts.timeoutMs <= 8000 && f.calls[0].opts.maxBytes <= 200 * 1024);
});

test('newer, same and older answers; the result keeps its small shape', async () => {
  let r = await checker({ fetch: fakeFetch(release('v1.0.0-beta.5')) }).check();
  assert.deepEqual(Object.keys(r).sort(), ['checkedAt', 'current', 'enabled', 'latest', 'newer', 'publishedAt', 'url']);
  assert.equal(r.enabled, true);
  assert.equal(r.current, '1.0.0-beta.3');
  assert.equal(r.latest, '1.0.0-beta.5');
  assert.equal(r.newer, true);
  assert.equal(r.url, 'https://simclashgolf.com/install.html');
  assert.equal(r.publishedAt, '2026-11-20T10:00:00Z');
  assert.match(r.checkedAt, /^\d{4}-\d\d-\d\dT/);
  r = await checker({ fetch: fakeFetch(release('v1.0.0-beta.3')) }).check();
  assert.equal(r.newer, false);
  assert.equal(r.latest, '1.0.0-beta.3');
  r = await checker({ fetch: fakeFetch(release('v1.0.0-beta.2')) }).check();
  assert.equal(r.newer, false);
});

test('anything wrong is a quiet "unknown": malformed JSON, no tag, non-200, a throw, a timeout, too big', async () => {
  const lines = [];
  const log = { log: (s) => lines.push(s), warn: (s) => lines.push(s) };
  const cases = [
    { status: 200, body: '{"tag_name": "v1.0' },
    { status: 200, body: '"just a string"' },
    { status: 200, body: JSON.stringify({ tag_name: 'nightly' }) },
    { status: 404, body: '' },
    { status: 403, body: '{"message":"rate limited"}' },
    () => Promise.reject(new Error('getaddrinfo ENOTFOUND api.github.com')),
    () => { throw new Error('sync throw'); },
    () => new Promise(() => {}),   // never answers
    { status: 200, body: 'x'.repeat(201 * 1024) },
    null,
  ];
  for (const c of cases) {
    lines.length = 0;
    const r = await checker({ fetch: fakeFetch(c), log, timeoutMs: 30 }).check();
    assert.equal(r.latest, null);
    assert.equal(r.newer, false);
    assert.ok(r.checkedAt, 'tried, so the next try is a day away');
    assert.equal(lines.length, 1, 'one short line');
    assert.ok(lines[0].length < 120, lines[0]);
  }
});

test('the page to open: the site, or a checked github.com address; a hostile html_url is never handed over', async () => {
  const own = { owner: 'acme', repo: 'game', site: '' };
  const fallback = 'https://github.com/acme/game/releases/latest';
  for (const bad of ['http://github.com/acme/game', 'https://evil.example/x', 'javascript:alert(1)', 'https://github.com.evil.example/', 'https://user:pw@github.com/',
    'https://github.com:444/x', 'file:///C:/Windows', '//github.com/x', '', null, 42, `https://github.com/${'a'.repeat(600)}`]) {
    assert.equal(U.safeUrl(bad, own), fallback, String(bad));
  }
  assert.equal(U.safeUrl('https://github.com/acme/game/releases/tag/v2.0.0', own), 'https://github.com/acme/game/releases/tag/v2.0.0');
  assert.equal(U.safeUrl('https://simclashgolf.com/install.html', { owner: 'acme', repo: 'game' }), 'https://simclashgolf.com/install.html');
  // no site: the release's own page, checked
  let r = await checker({ site: '', fetch: fakeFetch(release('v1.0.0-beta.5', { html_url: 'https://evil.example/Sim-Clash-Setup.exe' })) }).check();
  assert.equal(r.newer, true);
  assert.equal(r.url, fallback);
  r = await checker({ site: '', fetch: fakeFetch(release('v1.0.0-beta.5')) }).check();
  assert.equal(r.url, 'https://github.com/acme/game/releases/tag/v1.0.0-beta.5');
});

test('switched off: no request at all, and no "newer"; the switch is kept in the data dir', async () => {
  const dataDir = tmp();
  const f = fakeFetch(release('v9.0.0'));
  const a = checker({ dataDir, fetch: f });
  assert.equal(a.settings.updateCheck, true, 'on by default');
  a.setSettings({ updateCheck: false });
  let r = await a.check();
  r = await a.check({ force: true });
  assert.equal(f.calls.length, 0);
  assert.equal(r.enabled, false);
  assert.equal(r.newer, false);
  assert.throws(() => a.setSettings({ updateCheck: 'yes' }), (e) => e.code === 'BAD_SETTING');
  assert.deepEqual(U.normalizeUpdateSettings({ other: 1 }), { updateCheck: true });
  const b = checker({ dataDir, fetch: f });
  assert.equal(b.state().enabled, false, 'still off after a restart');
  b.start();
  b.stop();
  assert.equal(f.calls.length, 0);
});

test('once a day: a restart within 24 h asks nothing, a day later it asks; a forced check once a minute', async () => {
  const dataDir = tmp();
  let t = Date.parse('2026-11-28T12:00:00Z');
  const now = () => t;
  const f = fakeFetch(release('v1.0.0-beta.5'));
  const a = checker({ dataDir, fetch: f, now });
  await a.check();
  await a.check();
  assert.equal(f.calls.length, 1);
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'update-check.json'), 'utf8'));
  assert.equal(saved.last.latest, '1.0.0-beta.5');
  assert.equal(fs.readdirSync(dataDir).filter((n) => n.endsWith('.tmp')).length, 0, 'written whole (tmp + rename)');
  t += 23 * 3600 * 1000;
  const b = checker({ dataDir, fetch: f, now });
  assert.equal(b.state().newer, true, 'the cached answer is there at once');
  await b.check();
  assert.equal(f.calls.length, 1, 'restart within the day: not asked again');
  t += 2 * 3600 * 1000;
  await b.check();
  assert.equal(f.calls.length, 2, 'a day on: asked');
  await b.check({ force: true });
  assert.equal(f.calls.length, 3, 'forced');
  assert.equal(b.forceLimited(), true);
  await b.check({ force: true });
  assert.equal(f.calls.length, 3, 'forced again within the minute: not asked');
  t += 61 * 1000;
  await b.check({ force: true });
  assert.equal(f.calls.length, 4);
  // installing the newer version: the same cache now says "not newer"
  const c = checker({ dataDir, fetch: f, now, current: '1.0.0-beta.5' });
  assert.equal(c.state().newer, false);
  // a broken cache file is the defaults, not a crash
  fs.writeFileSync(path.join(dataDir, 'update-check.json'), '{nope');
  assert.equal(checker({ dataDir, fetch: f, now }).state().latest, null);
});

test('the guards: never under node --test, with BIRDIE_NO_UPDATE_CHECK=1, or on a private data dir outside the app', async () => {
  assert.equal(U.checkAllowed({}, {}), true, 'a plain start');
  assert.equal(U.checkAllowed({ BIRDIE_NO_UPDATE_CHECK: '1' }, {}), false);
  assert.equal(U.checkAllowed({ NODE_TEST_CONTEXT: 'child-v8' }, {}), false);
  assert.equal(U.checkAllowed({ BIRDIE_DATA_DIR: '/x' }, {}), false, 'a private dev server');
  assert.equal(U.checkAllowed({ BIRDIE_DATA_DIR: '/x' }, { electron: '42.0.0' }), true, 'the installed app sets its own data dir (main.js)');
  assert.equal(U.checkAllowed({ BIRDIE_DATA_DIR: '/x', BIRDIE_NO_UPDATE_CHECK: '1' }, { electron: '42.0.0' }), false);
  assert.equal(U.checkAllowed(), false, 'this very test run');
  // the default checker in this process: no request whatever is asked of it
  const f = fakeFetch(release('v9.0.0'));
  const d = U.createUpdateChecker({ dataDir: tmp(), current: '1.0.0', owner: 'acme', repo: 'game', fetch: f, log: quiet });
  await d.check();
  await d.check({ force: true });
  assert.equal(d.start(), false);
  assert.equal(f.calls.length, 0);
  // no repository named yet (the OWNER placeholder): nothing to ask
  const g = fakeFetch(release('v9.0.0'));
  await checker({ owner: 'OWNER', fetch: g }).check();
  assert.equal(g.calls.length, 0);
});

test('start(): the first check a few seconds after start, never at once', async () => {
  const f = fakeFetch(release('v1.0.0-beta.5'));
  const a = checker({ fetch: f });
  assert.equal(a.start(), true);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(f.calls.length, 0, 'not during start-up');
  a.stop();
  assert.ok(U.FIRST_DELAY_MS >= 2000 && U.FIRST_DELAY_MS <= 15000);
});

test('over HTTP: GET /api/update has the shape, POST check and settings answer, and no request leaves the test', async () => {
  const dataDir = tmp();
  Object.assign(process.env, {
    BIRDIE_PORT: '0', BIRDIE_OC_PORT: '0', BIRDIE_NO_AUTOLOAD: '1', BIRDIE_NO_WATCH: '1', BIRDIE_ENRICH: '0', BIRDIE_SKY_PREFETCH: '0',
    BIRDIE_FORESIGHT: 'off', BIRDIE_DATA_DIR: dataDir, BIRDIE_ART_DIR: path.join(dataDir, 'missing-art'),
  });
  // any https request from this process would be a failure of the guards
  const https = require('https');
  const realGet = https.get, realRequest = https.request;
  const leaked = [];
  https.get = (...a) => { leaked.push(a[0]); return realGet(...a); };
  https.request = (...a) => { leaked.push(a[0]); return realRequest(...a); };
  const server = require('../server.js');
  try {
    const { httpPort } = await server.ready;
    const base = `http://127.0.0.1:${httpPort}`;
    const get = (p) => fetch(base + p).then(async (r) => ({ status: r.status, ...(await r.json()) }));
    const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
    let r = await get('/api/update');
    assert.equal(r.status, 200);
    for (const k of ['enabled', 'current', 'latest', 'newer', 'url', 'publishedAt', 'checkedAt']) assert.ok(k in r, k);
    assert.equal(r.enabled, true);
    assert.equal(r.current, require('../package.json').version);
    assert.equal(r.newer, false);
    assert.match(r.url, /^https:\/\//);
    r = await post('/api/update/check', '');
    assert.equal(r.status, 200);
    assert.equal(r.checkedAt, null, 'not asked: this is a test');
    r = await post('/api/update/check', '{"cut');
    assert.equal(r.status, 400, 'a broken body is the sender\'s 400');
    r = await post('/api/update/settings', JSON.stringify({ updateCheck: false }));
    assert.equal(r.status, 200);
    assert.equal(r.enabled, false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'update-check.json'), 'utf8')).settings.updateCheck, false);
    r = await post('/api/update/settings', JSON.stringify({ updateCheck: 'maybe' }));
    assert.equal(r.status, 400);
    assert.equal(r.code, 'BAD_SETTING');
    r = await post('/api/update/settings', '[1]');
    assert.equal(r.status, 400);
    r = await post('/api/update/settings', JSON.stringify({ updateCheck: true }));
    assert.equal(r.enabled, true);
    // the event stream carries it too (the title screen hears it without asking)
    const ctl = new AbortController();
    const es = await fetch(base + '/events', { signal: ctl.signal });
    const reader = es.body.getReader();
    let text = '';
    for (let i = 0; i < 20 && !/event: update\n/.test(text); i++) text += new TextDecoder().decode((await reader.read()).value || new Uint8Array());
    ctl.abort();
    assert.match(text, /event: update\ndata: \{"enabled":true/);
    assert.deepEqual(leaked, [], 'no request left the test');
  } finally {
    https.get = realGet; https.request = realRequest;
    server.close();
  }
});
