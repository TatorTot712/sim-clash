'use strict';
// v2:connect The connection hub (lib/connect.js): the status endpoint, the diagnosis, the
// taken port and its recovery, the saved choice, and the wizard's test ball. Real sockets,
// free ports only: nothing here touches 921.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const http = require('node:http');
const path = require('node:path');
const { OpenConnectServer } = require('../lib/openconnect');
const { createConnectHub, diagnose, novaCause, checkShot, shotView, programName, programRunning, guideChecks } = require('../lib/connect');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const quiet = { log() {}, warn() {}, error() {} };
const NET = { 'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.40', internal: false }] };

async function freePort() {
  const s = net.createServer();
  await new Promise((resolve) => s.listen(0, resolve));
  const { port } = s.address();
  await new Promise((resolve) => s.close(resolve));
  return port;
}
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(15); }
  return false;
}

// A hub on a free port, with its HTTP routes on another, the way server.js wires them.
async function rig(t, opts = {}) {
  const port = opts.port || await freePort();
  const dataDir = opts.dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'connect-test-'));
  const oc = new OpenConnectServer(port);
  oc.on('error', () => {});
  const events = [];
  const hub = createConnectHub({
    oc, port, dataDir, log: quiet, interfaces: NET, retryMs: 60,
    broadcast: (name, data) => events.push({ name, data }),
    foresight: opts.foresight || (() => null),
    holder: opts.holder || (async () => null),
    programs: opts.programs || (async () => null), programsMs: opts.programsMs ?? 20,
    // v4:nova discovery is the test's own function and the timings are short: no rig searches the real network
    nova: { browse: opts.browse || (() => { throw new Error('this rig was given no discovery'); }), loopback: true, settleMs: 20, backoffMs: [30, 30, 60], notFoundMs: 80, connectTimeoutMs: 400, steadyMs: 40, ...(opts.nova || {}) },
    onLink: opts.onLink || (() => {}),
  });
  const web = http.createServer((req, res) => { hub.handle(req, res, new URL(req.url, 'http://x')); });
  await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${web.address().port}`;
  const get = (p) => fetch(base + p).then((r) => r.json());
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ ...(await r.json()), http: r.status }));
  t.after(() => {
    hub.stop();
    web.close();
    for (const s of oc.clients) s.destroy();
    try { oc.server.close(); } catch (_) { /* never listened */ }
  });
  const connector = async () => {
    const sock = net.connect(port, '127.0.0.1');
    sock.on('error', () => {});
    sock.on('data', () => {});
    await new Promise((resolve) => sock.once('connect', resolve));
    t.after(() => sock.destroy());
    return sock;
  };
  return { port, dataDir, oc, hub, events, get, post, connector };
}

const shot = (n, ball = {}) => JSON.stringify({
  DeviceID: 'Test LM', Units: 'Yards', ShotNumber: n, APIversion: '1',
  BallData: { Speed: 142.3, SpinAxis: -3.1, TotalSpin: 2850, HLA: 1.2, VLA: 13.4, ...ball },
  ShotDataOptions: { ContainsBallData: true, ContainsClubData: false },
});

test('GET /api/connect/status: waiting, then a connector from this PC, ready, its last shot', async (t) => {
  const r = await rig(t);
  await r.hub.start();
  assert.ok(await until(async () => (await r.get('/api/connect/status')).listener.state === 'listening'));
  let st = await r.get('/api/connect/status');
  assert.equal(st.ok, true);
  assert.equal(st.port, r.port);
  assert.equal(st.state, 'waiting');
  assert.equal(st.connected, false);
  assert.equal(st.chosen, false);
  assert.equal(st.device, null);
  assert.equal(st.cause.id, 'no-connector');
  assert.match(st.cause.help, new RegExp(`127\\.0\\.0\\.1, port ${r.port}`));
  assert.equal(st.lanAddress, '192.168.1.40');

  const sock = await r.connector();
  assert.ok(await until(async () => (await r.get('/api/connect/status')).connected));
  st = await r.get('/api/connect/status');
  assert.equal(st.state, 'connected');
  assert.equal(st.source, 'open-connect');
  assert.equal(st.clients.length, 1);
  assert.equal(st.clients[0].local, true, 'where the connector connects from');
  assert.equal(st.cause, null);

  sock.write(JSON.stringify({ DeviceID: 'Test LM', ShotNumber: 0, APIversion: '1', ShotDataOptions: { ContainsBallData: false, ContainsClubData: false, LaunchMonitorIsReady: true, IsHeartBeat: true } }));
  assert.ok(await until(async () => (await r.get('/api/connect/status')).state === 'ready'));
  st = await r.get('/api/connect/status');
  assert.equal(st.clients[0].deviceId, 'Test LM');
  assert.ok(st.lastMessageAt >= st.connectedAt);

  sock.write(shot(1));
  assert.ok(await until(async () => (await r.get('/api/connect/status')).shots === 1));
  st = await r.get('/api/connect/status');
  assert.equal(st.lastShot.speedMph, 142.3);
  assert.equal(st.lastShot.vla, 13.4);
  assert.equal(st.lastShot.totalSpin, 2850);
  assert.equal(st.lastShot.source, 'open-connect');
  assert.equal(st.lastShot.check.ok, true);
  assert.ok(r.events.some((e) => e.name === 'connect' && e.data.lastShot), 'the page is told on its event stream');

  sock.destroy();
  assert.ok(await until(async () => !(await r.get('/api/connect/status')).connected));
  st = await r.get('/api/connect/status');
  assert.equal(st.cause.id, 'dropped');
});

test('a port another program answers on is reported to the UI, named, and taken over when it is free', async (t) => {
  const port = await freePort();
  // the other program listens on 127.0.0.1 only, as GSPro's Open API does: a plain listen on
  // every address would succeed beside it on Windows and never see a connector
  const other = net.createServer(() => {});
  await new Promise((resolve) => other.listen(port, '127.0.0.1', resolve));
  const r = await rig(t, { port, holder: async () => 'GSPconnect' });
  await r.hub.start();
  assert.ok(await until(async () => (await r.get('/api/connect/status')).listener.holderName === 'GSPconnect'));
  const st = await r.get('/api/connect/status');
  assert.equal(st.state, 'blocked');
  assert.equal(st.listener.state, 'port-in-use');
  assert.equal(st.listener.listening, false);
  assert.equal(st.cause.id, 'port-in-use');
  assert.equal(st.cause.title, 'CLOSE GSPRO');
  assert.match(st.cause.help, new RegExp(`port ${port}`));
  assert.ok(r.events.some((e) => e.name === 'connect' && e.data.listener.state === 'port-in-use'), 'reported, not only logged');

  await new Promise((resolve) => other.close(resolve));
  assert.ok(await until(async () => (await r.get('/api/connect/status')).listener.state === 'listening'), 'no restart needed');
  await r.connector();
  assert.ok(await until(async () => (await r.get('/api/connect/status')).connected));
});

test('the chosen launch monitor is remembered, and steers the diagnosis', async (t) => {
  const r = await rig(t);
  await r.hub.start();
  let out = await r.post('/api/connect/device', { id: 'no-such-monitor' });
  assert.equal(out.http, 400);
  assert.equal(out.code, 'BAD_DEVICE');
  assert.equal(out.ok, false);
  out = await r.post('/api/connect/device', { id: 'pitrac' });
  assert.equal(out.chosen, true);
  assert.equal(out.device.id, 'pitrac');
  assert.equal(out.device.tier, 'expected');
  assert.equal(out.cause.id, 'firewall', 'a connector on another device: the firewall is the usual suspect');
  assert.match(out.cause.help, /192\.168\.1\.40/);
  assert.equal((await r.get('/api/launch-monitors')).chosen, 'pitrac');

  // a second hub on the same data dir (the game started again) still knows
  const again = await rig(t, { dataDir: r.dataDir });
  assert.equal((await again.get('/api/connect/status')).device.id, 'pitrac');
  for (const id of ['other', 'none']) assert.equal((await r.post('/api/connect/device', { id })).device.id, id);
  assert.equal((await r.post('/api/connect/device', { id: null })).chosen, false, 'null forgets: the wizard is due again');
});

test('the wizard\'s test ball: held swings are shown, not played; the hold lets go', async (t) => {
  const r = await rig(t);
  await r.hub.start();
  assert.equal(r.hub.gate({ Speed: 120 }, 'open-connect'), false, 'no hold: the swing is the game\'s');
  let st = await r.post('/api/connect/probe', { on: true });
  assert.equal(st.probe.on, true);
  assert.equal(r.hub.probing, true);
  assert.equal(r.hub.gate({ Speed: 142.3, VLA: 13.4, HLA: -2, BackSpin: 2800, SideSpin: 300 }, 'open-connect'), true);
  st = await r.get('/api/connect/status');
  assert.equal(st.probe.shot.speedMph, 142.3);
  assert.equal(st.probe.shot.totalSpin, 2816, 'total spin from back and side spin when the connector sends no total');
  assert.equal(r.hub.gate({ Speed: 90 }, null), true, 'a test shot is held too');
  assert.equal((await r.get('/api/connect/status')).probe.shot.source, 'test');
  st = await r.post('/api/connect/probe', { on: false });
  assert.equal(st.probe.on, false);
  assert.equal(r.hub.gate({ Speed: 120 }, 'open-connect'), false);
});

test('the Foresight route is diagnosed from the bridge', async (t) => {
  let fb = { state: 'listening', mode: 'auto', active: true, port: 9050, shots: 0, lastShotAt: null };
  const r = await rig(t, { foresight: () => fb });
  await r.hub.start();
  let st = await r.post('/api/connect/device', { id: 'foresight-gcquad' });
  assert.equal(st.device.route, 'foresight-bridge');
  assert.equal(st.state, 'waiting');
  assert.equal(st.cause.id, 'foresight-waiting');
  fb = { ...fb, state: 'port-in-use' };
  st = await r.get('/api/connect/status');
  assert.equal(st.state, 'blocked');
  assert.equal(st.cause.title, 'CLOSE GSPRO');
  fb = { ...fb, state: 'off', active: false, idleReason: 'no-connector' };
  assert.equal((await r.get('/api/connect/status')).cause.id, 'foresight-off');
  fb = { ...fb, state: 'connector-connected', active: true };
  st = await r.get('/api/connect/status');
  assert.equal(st.state, 'connected');
  assert.equal(st.source, 'foresight');
  fb = { ...fb, lastShotAt: Date.now(), shots: 1 };
  assert.equal((await r.get('/api/connect/status')).state, 'ready');
});

test('diagnose: connected with no shot for a while, a port error, a plain taken port', () => {
  const base = { port: 921, listener: { state: 'listening' }, connected: false, route: 'open-connect', addressKind: 'local', everConnected: false, connectedForMs: 0, shotsThisConnection: 0 };
  assert.equal(diagnose({ ...base, connected: true, connectedForMs: 5000 }), null);
  assert.equal(diagnose({ ...base, connected: true, connectedForMs: 25000 }).id, 'no-shots');
  assert.equal(diagnose({ ...base, connected: true, connectedForMs: 25000, shotsThisConnection: 2 }), null);
  assert.equal(diagnose({ ...base, listener: { state: 'error', error: 'EACCES' } }).id, 'port-error');
  const taken = diagnose({ ...base, listener: { state: 'port-in-use', holderName: null } });
  assert.equal(taken.title, 'ANOTHER PROGRAM IS USING PORT 921');
  assert.match(taken.help, /GSPro or another simulator/);
  assert.match(diagnose({ ...base, listener: { state: 'port-in-use', holderName: 'PurePlay' } }).help, /^PurePlay is using port 921/);
  assert.equal(programName('GSPconnect'), 'GSPro');
  assert.equal(programName('GSPro'), 'GSPro');
  assert.equal(programName('node'), 'node');
});

test('checkShot: a golf shot passes; wrong units and wrong mapping are called out', () => {
  const view = (ball) => shotView(ball);
  assert.equal(view({ Speed: 152, VLA: 12.5, HLA: -1.5, TotalSpin: 2500, SpinAxis: 2 }).check.ok, true);
  assert.equal(view({ Speed: 68, VLA: 31, HLA: 3, TotalSpin: 9800 }).check.ok, true, 'a wedge is not "wrong"');
  assert.equal(view({ Speed: 6, VLA: 0, HLA: 0.5, TotalSpin: 0 }).check.ok, true, 'nor is a putt');
  const ids = (ball) => view(ball).check.issues.map((i) => i.id);
  assert.deepEqual(ids({ Speed: 68, VLA: 12.5, HLA: 0, TotalSpin: 2500 }), ['maybe-mps'], 'a driver launch at 68: metres per second');
  assert.deepEqual(ids({ Speed: 245, VLA: 12.5, HLA: 0, TotalSpin: 2500 }), ['speed-high'], 'km/h');
  assert.ok(ids({ Speed: 140, VLA: 12, HLA: 62, TotalSpin: 2500 }).includes('direction-range'));
  assert.ok(ids({ Speed: 140, VLA: 85, HLA: 0, TotalSpin: 2500 }).includes('launch-range'));
  assert.ok(ids({ Speed: 140, VLA: 12, HLA: 0 }).includes('no-spin'));
  assert.ok(ids({ Speed: 140, HLA: 0, TotalSpin: 2500 }).includes('no-launch'));
  assert.ok(ids({ Speed: 140, VLA: 12, HLA: 0, TotalSpin: 40000 }).includes('spin-high'));
});

// ---- the wizard's guide: steps the game can tick by itself (a device's `guide.checks`)

test('programRunning: exact names, a trailing * for any ending, no answer without a list', () => {
  const names = ['System', 'GSPro', 'vx-connector', 'ProTee Labs', 'explorer'];
  assert.equal(programRunning(names, 'gspro'), true, 'case does not matter');
  assert.equal(programRunning(names, 'GSP'), false, 'not a prefix match unless asked for');
  assert.equal(programRunning(names, 'ProTee*'), true);
  assert.equal(programRunning(names, 'Uneekor*'), false);
  assert.equal(programRunning(null, 'GSPro'), null, 'the list could not be read: no answer');
  assert.equal(programRunning(names, ''), null);
});

test('guideChecks: running, closed and connected, and null when it cannot be told', () => {
  const dev = { guide: { checks: [
    { step: 0, want: 'closed', program: 'GSPro' },
    { step: 1, want: 'running', program: 'vx-connector' },
    { step: 3, want: 'running', program: 'ProTee*' },
    { step: 4, want: 'connected' },
  ] } };
  assert.deepEqual(guideChecks(dev, { programs: ['GSPro', 'explorer'], connected: false }).map((c) => c.ok), [false, false, false, false]);
  assert.deepEqual(guideChecks(dev, { programs: ['vx-connector', 'ProTeeLabs'], connected: true }).map((c) => c.ok), [true, true, true, true]);
  assert.deepEqual(guideChecks(dev, { programs: null, connected: false }).map((c) => c.ok), [null, null, null, false]);
  assert.deepEqual(guideChecks({ id: 'no-guide' }, {}), []);
});

test('the status carries a guided device\'s ticks, and looks at the running programs only when a wizard asks', async (t) => {
  let running = ['GSPro', 'explorer'], looked = 0;
  const r = await rig(t, { programs: async () => { looked++; return running; } });
  await r.hub.start();
  await r.post('/api/connect/device', { id: 'protee-vx' });

  let st = await r.get('/api/connect/status');
  assert.ok(st.guide && st.guide.checks.length === 4, 'the ProTee VX has four steps the game can see');
  assert.equal(looked, 0, 'nobody asked for the guide: the programs were not listed');
  assert.deepEqual(st.guide.checks.map((c) => c.ok), [null, null, null, false]);

  await r.get('/api/connect/status?guide=1');
  assert.ok(await until(async () => (await r.get('/api/connect/status?guide=1')).guide.checks[0].ok === false), 'GSPro is open: its step is not done');

  running = ['explorer', 'vx-connector'];
  assert.ok(await until(async () => {
    const c = (await r.get('/api/connect/status?guide=1')).guide.checks;
    return c[0].ok === true && c[1].ok === true && c[2].ok === false;
  }), 'GSPro closed and VX Connector started: two ticks');
  assert.ok(r.events.some((e) => e.name === 'connect' && e.data.guide && e.data.guide.checks[1].ok === true), 'a tick is broadcast, not only polled');

  await r.connector();
  assert.ok(await until(async () => (await r.get('/api/connect/status?guide=1')).guide.checks[3].ok === true), 'the connector connected: that step ticks');

  await r.post('/api/connect/device', { id: 'garmin-r10' });
  st = await r.get('/api/connect/status?guide=1');
  assert.equal(st.guide, null, 'a launch monitor without a guide has none');
});

// ---- v4:nova the 'nova' route: the game finds an Open Launch NOVA and connects out to it
// (lib/nova.js). The NOVA here is a stand-in written from Open Launch's developer guide
// (test/helpers/fake-nova.js) on this PC's loopback address; discovery is a function of the
// test. No real NOVA was involved.

const { fakeNova, fakeBrowse, service, shot: novaShot } = require('./helpers/fake-nova');
const NOVA_ID = 'openlaunch-nova';

test('nothing of the NOVA client runs for a launch monitor on another route, or before the hub starts', async (t) => {
  const browse = fakeBrowse([]);
  let dialled = 0;
  const r = await rig(t, { browse, nova: { connect: () => { dialled++; throw new Error('no dialling in this test'); } } });
  await r.post('/api/connect/device', { id: NOVA_ID });
  assert.equal(browse.calls.length, 0, 'the hub has not started: nothing searches');
  assert.equal((await r.get('/api/connect/status')).nova, null);
  await r.post('/api/connect/device', { id: null });
  await r.hub.start();
  for (const id of ['garmin-r10', 'foresight-gcquad', 'protee-vx', 'pitrac', 'other', 'none', null]) {
    const st = await r.post('/api/connect/device', { id });
    assert.equal(st.nova, null, `${id}: no NOVA status`);
    const no = await r.post('/api/connect/nova', { manual: '127.0.0.1:2921' });
    assert.equal(no.http, 400, `${id}: the NOVA's settings are not for this launch monitor`);
    assert.equal(no.code, 'NOT_NOVA');
  }
  await sleep(60);
  assert.equal(browse.calls.length, 0, 'no search was started');
  assert.equal(dialled, 0, 'and nothing was dialled');

  // the NOVA is chosen: the search starts; another choice: it stops
  let st = await r.post('/api/connect/device', { id: NOVA_ID });
  assert.equal(st.device.route, 'nova');
  assert.equal(st.device.tier, 'expected');
  assert.equal(browse.live().length, 1);
  assert.equal(st.nova.state, 'searching');
  assert.equal(st.nova.untested, true);
  st = await r.post('/api/connect/device', { id: 'garmin-r10' });
  assert.equal(browse.live().length, 0, 'the choice changed: the search is stopped');
  assert.equal(st.nova, null);
  await r.post('/api/connect/device', { id: NOVA_ID });
  assert.equal(browse.live().length, 1);
  r.hub.stop();
  assert.equal(browse.live().length, 0, 'the hub stopping stops it too');
});

test('a NOVA\'s shot arrives where a connector\'s shot does: same event, same checks, tagged with its source', async (t) => {
  const lm = await fakeNova(t);
  const links = [];
  const r = await rig(t, { browse: fakeBrowse([service(lm.port)]), onLink: (l) => links.push(l) });
  const shots = [], ignored = [], duplicates = [];
  r.oc.on('shot', (s) => shots.push(s));          // what server.js plays (oc.on('shot') there)
  r.oc.on('ignored', (s) => ignored.push(s));
  r.oc.on('duplicate', (s) => duplicates.push(s));
  await r.hub.start();
  assert.ok(await until(async () => (await r.get('/api/connect/status')).listener.state === 'listening'));

  // a connector's shot, the way it has always come in
  const sock = await r.connector();
  sock.write(novaShot(100));
  assert.ok(await until(() => shots.length === 1));

  // the same shot from a NOVA, which the game connects out to
  let st = await r.post('/api/connect/device', { id: NOVA_ID });
  assert.equal(st.nova.state, 'searching');
  assert.ok(await until(async () => (await r.get('/api/connect/status')).nova.connected));
  assert.deepEqual(links, [{ source: 'nova', connected: true }], 'the server is told the link is up');
  lm.send(`${novaShot(1)}\n`);
  assert.ok(await until(() => shots.length === 2));
  const [byConnector, byNova] = shots;
  assert.deepEqual({ ...byNova, source: undefined, shotNumber: 0 }, { ...byConnector, source: undefined, shotNumber: 0 }, 'the same event, field for field');
  assert.equal(byNova.shotNumber, 1);
  assert.equal(byConnector.source, undefined);
  assert.equal(byNova.source, 'nova');
  assert.deepEqual(byNova.ball, { Speed: 142.3, SpinAxis: -3.1, TotalSpin: 2850, HLA: 1.2, VLA: 13.4 });
  assert.equal(byNova.device, 'OpenLaunch NOVA v1.0');
  assert.equal(byNova.units, 'Yards');
  assert.equal(byNova.club, null);

  // however it is framed: two in one chunk, one split across chunks, one with no newline, garbage around one
  lm.send(`${novaShot(2)}\n${novaShot(3)}\n`);
  const four = novaShot(4);
  lm.send(four.slice(0, 40));
  await sleep(30);
  lm.send(four.slice(40));
  await sleep(30);
  lm.send(`\u0000noise {{{\n${novaShot(5)}\n{"not":"a shot"}\n`);
  assert.ok(await until(() => shots.length === 6));
  assert.deepEqual(shots.slice(1).map((s) => s.shotNumber), [1, 2, 3, 4, 5]);
  assert.ok(shots.slice(1).every((s) => s.source === 'nova'));

  // the same checks as a connector's message: other spellings, numbers as text, a misread, a resend, unknown fields
  lm.send(`${JSON.stringify({ deviceid: 'OpenLaunch NOVA v1.0', shotnumber: 6, balldata: { speed: '99.5', vla: '21', hla: 0, totalspin: 6100 }, shotdataoptions: { containsballdata: true }, Extra: { deep: [1, 2, 3] }, __proto__: null })}\n`);
  assert.ok(await until(() => shots.length === 7));
  assert.equal(shots[6].ball.Speed, 99.5, 'a number sent as text is a number');
  assert.equal(shots[6].ball.VLA, 21);
  lm.send(`${novaShot(7, { Speed: 0 })}\n`);
  assert.ok(await until(() => ignored.length === 1), 'a "shot" with no speed is a misread: not played');
  lm.send(`${novaShot(8)}\n${novaShot(8)}\n`);
  assert.ok(await until(() => duplicates.length === 1), 'the same numbered shot twice is played once');
  lm.send('[1, 2, 3]\n"text"\n{"BallData":"none"}\n{"ShotDataOptions":{"ContainsBallData":true}}\n{"BallData":{"Speed":"fast"}}\n');
  await sleep(60);
  assert.equal(shots.length, 8);
  assert.equal(lm.received, 0, 'nothing was written back to the NOVA: not even the reply a connector gets');

  // the status says where the shots come from
  sock.destroy();
  assert.ok(await until(async () => (await r.get('/api/connect/status')).source === 'nova'));
  st = await r.get('/api/connect/status');
  assert.equal(st.connected, true);
  assert.equal(st.state, 'ready', 'a NOVA sends no "ready": a shot from it is the proof');
  assert.equal(st.lastShot.source, 'nova');
  assert.equal(st.lastShot.speedMph, 142.3);
  assert.equal(st.lastShot.check.ok, true);
  assert.equal(st.nova.shots, 7);
  assert.equal(st.cause, null);
  assert.ok(r.events.some((e) => e.name === 'connect' && e.data.source === 'nova'), 'the page is told on its event stream');

  // a shot with numbers no golf ball produces is called out, like a connector's
  lm.send(`${novaShot(9, { Speed: 245 })}\n`);
  assert.ok(await until(async () => (await r.get('/api/connect/status')).lastShot.speedMph === 245));
  assert.deepEqual((await r.get('/api/connect/status')).lastShot.check.issues.map((i) => i.id), ['speed-high']);
});

test('the hub\'s status follows the NOVA: searching, found, connected, dropped, back, and the guide\'s ticks', async (t) => {
  const lm = await fakeNova(t);
  const browse = fakeBrowse([]);
  const links = [];
  const r = await rig(t, { browse, onLink: (l) => links.push(l.connected) });
  await r.hub.start();
  let st = await r.post('/api/connect/device', { id: NOVA_ID });
  assert.equal(st.state, 'waiting');
  assert.equal(st.connected, false);
  assert.equal(st.cause.id, 'nova-searching');
  assert.equal(st.cause.title, 'SEARCHING FOR YOUR NOVA...');
  assert.deepEqual(st.guide.checks, [{ step: 0, ok: false }, { step: 1, ok: false }]);

  // GSPro holding the Open Connect port is no business of this route
  assert.notEqual(st.state, 'blocked');

  // nothing answers for a while: say what to check, and keep searching
  assert.ok(await until(async () => (await r.get('/api/connect/status')).cause.id === 'nova-not-found'));
  st = await r.get('/api/connect/status');
  assert.equal(st.cause.title, 'NO NOVA FOUND YET');
  assert.match(st.cause.help, /same network/);
  assert.match(st.cause.help, /routers block discovery/);
  assert.match(st.cause.help, /type the NOVA's address/);
  assert.ok(await until(() => r.events.some((e) => e.name === 'connect' && e.data.cause && e.data.cause.id === 'nova-not-found')), 'broadcast when it turns, not only when asked');
  assert.equal(browse.live().length, 1);

  // the NOVA answers the search
  browse.announce(service(lm.port));
  st = await r.get('/api/connect/status');
  assert.equal(st.nova.devices.length, 1);
  assert.equal(st.nova.devices[0].name, 'NOVA B0100SIM');
  assert.equal(st.nova.devices[0].serial, 'B0100SIM');
  assert.equal(st.cause.id, 'nova-connecting');
  assert.equal(st.cause.title, 'FOUND: NOVA B0100SIM');
  assert.deepEqual(st.guide.checks, [{ step: 0, ok: true }, { step: 1, ok: false }], 'found: the first step ticks');

  assert.ok(await until(async () => (await r.get('/api/connect/status')).connected));
  st = await r.get('/api/connect/status');
  assert.equal(st.state, 'connected');
  assert.equal(st.source, 'nova');
  assert.equal(st.ready, false);
  assert.equal(st.cause, null);
  assert.deepEqual(st.nova.device, { key: 'b0100sim', name: 'NOVA B0100SIM', serial: 'B0100SIM', address: '127.0.0.1', port: lm.port, manual: false });
  assert.deepEqual(st.guide.checks, [{ step: 0, ok: true }, { step: 1, ok: true }]);
  assert.equal(st.clients.length, 0, 'no connector is involved');

  // the NOVA drops: said in words, and the game goes back by itself
  await sleep(60);
  lm.dropAll();
  assert.ok(await until(() => links.length === 2));
  st = await r.get('/api/connect/status');
  if (!st.connected) {
    assert.equal(st.cause.id, 'nova-dropped');
    assert.equal(st.cause.title, 'THE NOVA DISCONNECTED');
    assert.match(st.cause.help, /closed the connection.*trying to reach it again by itself/);
  }
  assert.ok(await until(async () => (await r.get('/api/connect/status')).connected), 'reconnected with no restart');
  assert.deepEqual(links, [true, false, true]);
  lm.send(`${novaShot(1)}\n`);
  assert.ok(await until(async () => (await r.get('/api/connect/status')).state === 'ready'));
  assert.equal((await r.get('/api/connect/status')).nova.shots, 1);
});

test('several NOVAs: the API picks one; a typed address works without discovery; both are remembered', async (t) => {
  const a = await fakeNova(t), b = await fakeNova(t);
  const one = service(a.port, { name: 'NOVA B0100AAA', txt: { serial: 'B0100AAA' } });
  const two = service(b.port, { name: 'NOVA B0100BBB', txt: { serial: 'B0100BBB' } });
  const browse = fakeBrowse([one, two]);
  const r = await rig(t, { browse });
  await r.hub.start();
  await r.post('/api/connect/device', { id: NOVA_ID });
  assert.ok(await until(async () => (await r.get('/api/connect/status')).nova.state === 'choose'));
  let st = await r.get('/api/connect/status');
  assert.deepEqual(st.nova.devices.map((d) => [d.key, d.name, d.serial]), [['b0100aaa', 'NOVA B0100AAA', 'B0100AAA'], ['b0100bbb', 'NOVA B0100BBB', 'B0100BBB']]);
  assert.equal(st.cause.id, 'nova-choose');
  assert.equal(st.cause.title, 'FOUND 2 NOVAS');
  assert.equal(st.connected, false);

  let out = await r.post('/api/connect/nova', { pick: 'nobody' });
  assert.equal(out.http, 400);
  assert.equal(out.code, 'BAD_PICK');
  out = await r.post('/api/connect/nova', { pick: 'b0100bbb' });
  assert.equal(out.ok, true);
  assert.ok(await until(async () => (await r.get('/api/connect/status')).connected));
  st = await r.get('/api/connect/status');
  assert.equal(st.nova.device.serial, 'B0100BBB');
  assert.equal(st.nova.picked, 'b0100bbb');
  assert.equal(b.connections, 1);
  assert.equal(a.connections, 0);

  // a typed address: validated, then used instead of the search
  for (const bad of ['', 'not an address', '999.1.1.1', 'http://x', 42, ['127.0.0.1']]) {
    out = await r.post('/api/connect/nova', { manual: bad });
    if (bad === '') { assert.equal(out.ok, true, 'nothing typed: nothing set'); continue; }
    assert.equal(out.http, 400, JSON.stringify(bad));
    assert.equal(out.code, 'BAD_ADDRESS');
  }
  out = await r.post('/api/connect/nova', { manual: `127.0.0.1:${a.port}` });
  assert.equal(out.ok, true);
  assert.equal(out.nova.manual, `127.0.0.1:${a.port}`);
  assert.equal(browse.live().length, 0, 'an address was typed: no search');
  assert.ok(await until(async () => { const s = await r.get('/api/connect/status'); return s.connected && s.nova.device.manual; }));
  assert.equal(a.connections, 1);
  assert.ok(await until(() => b.clients.size === 0), 'the picked one is let go');

  // the game started again: the same data dir, the same choices, no question asked
  const kept = JSON.parse(fs.readFileSync(path.join(r.dataDir, 'launch-monitor.json'), 'utf8'));
  assert.deepEqual(kept.nova, { manual: `127.0.0.1:${a.port}`, pick: 'b0100bbb' });
  r.hub.stop();
  assert.ok(await until(() => a.clients.size === 0));
  const again = await rig(t, { dataDir: r.dataDir, browse: fakeBrowse([one, two]) });
  await again.hub.start();
  assert.ok(await until(async () => (await again.get('/api/connect/status')).connected));
  st = await again.get('/api/connect/status');
  assert.equal(st.nova.manual, `127.0.0.1:${a.port}`);
  assert.equal(st.nova.device.manual, true);

  // the address is taken back: the search, and the pick from before
  out = await again.post('/api/connect/nova', { manual: null });
  assert.equal(out.nova.manual, null);
  assert.ok(await until(async () => { const s = await again.get('/api/connect/status'); return s.connected && s.nova.device.serial === 'B0100BBB'; }), 'the NOVA picked before, with no question');

  // an address where nothing answers
  const gone = await fakeNova(t);
  const dead = gone.port;
  await gone.close();
  await again.post('/api/connect/nova', { manual: `127.0.0.1:${dead}` });
  assert.ok(await until(async () => ((await again.get('/api/connect/status')).cause || {}).id === 'nova-manual-failed'));
  st = await again.get('/api/connect/status');
  assert.equal(st.cause.title, 'NO NOVA AT THAT ADDRESS YET');
  assert.match(st.cause.help, new RegExp(`127\\.0\\.0\\.1:${dead} is there but did not accept the connection`));
  assert.equal(st.connected, false);

  // v6 SEARCH AGAIN: from the start, the dead address let go, and the NOVA picked before found again
  out = await again.post('/api/connect/nova', { search: true });
  assert.equal(out.ok, true);
  assert.equal(out.nova.manual, null);
  assert.ok(await until(async () => { const s = await again.get('/api/connect/status'); return s.connected && s.nova.device.serial === 'B0100BBB'; }));
  assert.equal(JSON.parse(fs.readFileSync(path.join(again.dataDir, 'launch-monitor.json'), 'utf8')).nova.manual ?? null, null, 'and it is remembered');
});

test('novaCause and diagnose: every state of the NOVA route in plain words', () => {
  const base = { port: 921, listener: { state: 'port-in-use', holderName: 'GSPro' }, connected: false, source: null, route: 'nova' };
  const n = (state, extra = {}) => ({ on: true, state, devices: [], device: null, lastError: null, discovery: { ok: true, reason: null }, everConnected: false, ...extra });
  assert.equal(diagnose({ ...base, nova: null }).id, 'nova-off');
  assert.equal(diagnose({ ...base, nova: n('searching') }).id, 'nova-searching', 'GSPro on port 921 is not this route\'s problem');
  assert.equal(diagnose({ ...base, nova: n('not-found') }).id, 'nova-not-found');
  assert.match(diagnose({ ...base, nova: n('not-found') }).help, /Windows Firewall/);
  const blind = diagnose({ ...base, nova: n('no-discovery', { discovery: { ok: false, reason: 'another program holds the network discovery port (5353) for itself' } }) });
  assert.equal(blind.title, 'THIS PC CANNOT SEARCH THE NETWORK');
  assert.equal(blind.help, 'Another program holds the network discovery port (5353) for itself. Type the NOVA\'s address instead, or search again.');
  const two = [{ key: 'a', name: 'NOVA A', address: '192.168.1.50' }, { key: 'b', name: 'NOVA B', address: '192.168.1.51' }];
  assert.equal(diagnose({ ...base, nova: n('choose', { devices: two }) }).title, 'FOUND 2 NOVAS');
  const found = diagnose({ ...base, nova: n('connecting', { devices: [two[0]] }) });
  assert.deepEqual(found, { id: 'nova-connecting', title: 'FOUND: NOVA A', help: 'Connecting to it at 192.168.1.50.' });
  const typed = { key: null, name: '192.168.1.50:2921', address: '192.168.1.50', port: 2921, manual: true };
  assert.equal(diagnose({ ...base, nova: n('connecting', { device: typed }) }).title, 'CONNECTING');
  const err = { id: 'timeout', text: 'No answer from NOVA A (192.168.1.50). Is the NOVA on, and on the same network as this PC?', at: 1 };
  assert.equal(diagnose({ ...base, nova: n('unreachable', { device: two[0], lastError: err }) }).id, 'nova-unreachable');
  assert.match(diagnose({ ...base, nova: n('unreachable', { device: two[0], lastError: err }) }).help, /^No answer from NOVA A .* The game keeps trying\. You can also search again, or type its address\.$/);
  assert.equal(diagnose({ ...base, nova: n('unreachable', { device: two[0], lastError: err, everConnected: true }) }).id, 'nova-dropped');
  assert.equal(diagnose({ ...base, nova: n('unreachable', { device: typed, lastError: err }) }).id, 'nova-manual-failed');
  // connected: quiet for a while, then a hint that says it is untested
  const up = { ...base, connected: true, source: 'nova', nova: n('connected', { device: two[0] }) };
  assert.equal(diagnose({ ...up, novaConnectedForMs: 5000, novaShots: 0 }), null);
  const quietNova = diagnose({ ...up, novaConnectedForMs: 25000, novaShots: 0 });
  assert.equal(quietNova.id, 'nova-no-shots');
  assert.match(quietNova.help, /untested on a real NOVA/);
  assert.equal(diagnose({ ...up, novaConnectedForMs: 25000, novaShots: 3 }), null);
  // a connector connected while the NOVA is the choice: the connector's own diagnosis
  assert.equal(diagnose({ ...base, listener: { state: 'listening' }, connected: true, source: 'open-connect', connectedForMs: 25000, shotsThisConnection: 0, nova: n('searching') }).id, 'no-shots');
  assert.equal(novaCause(n('off')).id, 'nova-off');
  // the guide's new check
  const dev = { guide: { checks: [{ step: 0, want: 'found' }, { step: 1, want: 'connected' }] } };
  assert.deepEqual(guideChecks(dev, {}).map((c) => c.ok), [false, false]);
  assert.deepEqual(guideChecks(dev, { found: true }).map((c) => c.ok), [true, false]);
  assert.deepEqual(guideChecks(dev, { found: true, connected: true }).map((c) => c.ok), [true, true]);
});
