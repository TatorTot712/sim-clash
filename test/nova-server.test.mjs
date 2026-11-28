// v4:nova The NOVA route through the whole game server (server.js): a real server in this
// process on a throwaway data dir, and a stand-in NOVA on this PC's loopback address
// (test/helpers/fake-nova.js, written from Open Launch's developer guide; no real NOVA was
// involved). The address is given the way a player would type it, so nothing searches the
// network. A shot the stand-in pushes must land where a connector's shot lands: held by the
// connection wizard's test ball while that is up, played as a stroke when it is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { fakeNova, shot } = require('./helpers/fake-nova.js');

const PIN = [0, 137.2];   // 150 yd
const course = {
  version: 4, name: 'Nova Links',
  source: { courseId: 'osm:way:977', osmType: 'way', osmId: 977 },
  origin: { lat: 47, lon: -122 },
  surfaces: [], boundary: null, elevation: null,
  holes: [{ ref: 1, par: 3, tee: [0, 0], pin: PIN, line: [[0, 0], PIN], lengthYd: 150 }],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(20); }
  return false;
}

test('a NOVA\'s shot goes through the game like a connector\'s: the wizard\'s test ball, then a stroke', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-nova-'));
  fs.mkdirSync(path.join(dataDir, 'courses'));
  fs.writeFileSync(path.join(dataDir, 'courses', 'osm-way-977.json'), JSON.stringify(course));
  Object.assign(process.env, {
    BIRDIE_PORT: '0', BIRDIE_OC_PORT: '0', BIRDIE_NO_AUTOLOAD: '1', BIRDIE_NO_WATCH: '1', BIRDIE_ENRICH: '0', BIRDIE_SKY_PREFETCH: '0',
    BIRDIE_DATA_DIR: dataDir, BIRDIE_ART_DIR: path.join(dataDir, 'missing-art'), BIRDIE_FORESIGHT: 'off',
  });
  const lm = await fakeNova(t);
  const server = require('../server.js');
  const { httpPort } = await server.ready;
  const base = `http://127.0.0.1:${httpPort}`;
  const get = (p) => fetch(base + p).then((r) => r.json());
  const post = async (p, body = {}) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const seen = { lm: [], shot: [] };
  const sse = new AbortController();
  (async () => {
    try {
      const res = await fetch(`${base}/events`, { signal: sse.signal });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += decoder.decode(value, { stream: true });
        let at;
        while ((at = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, at);
          buf = buf.slice(at + 2);
          const event = (/^event: (.*)$/m.exec(chunk) || [])[1];
          if (seen[event]) seen[event].push(JSON.parse((/^data: (.*)$/m.exec(chunk) || [])[1]));
        }
      }
    } catch (_) { /* closed */ }
  })();

  try {
    assert.equal((await post('/api/load-course', { cached: 'osm-way-977.json' })).ok, true);

    // before the NOVA is the choice: nothing of it runs
    let st = await get('/api/connect/status');
    assert.equal(st.nova, null);
    assert.equal(st.connected, false);
    assert.equal(lm.connections, 0);
    assert.equal((await post('/api/connect/nova', { manual: `127.0.0.1:${lm.port}` })).status, 400, 'not while another launch monitor is the choice');

    // the NOVA is chosen, and its address typed: the game connects OUT to it
    st = await post('/api/connect/device', { id: 'openlaunch-nova' });
    assert.equal(st.device.route, 'nova');
    assert.equal(st.nova.untested, true);
    st = await post('/api/connect/nova', { manual: `127.0.0.1:${lm.port}` });
    assert.equal(st.ok, true);
    assert.ok(await until(async () => (await get('/api/connect/status')).connected), 'connected to the stand-in');
    st = await get('/api/connect/status');
    assert.equal(st.source, 'nova');
    assert.equal(st.state, 'connected');
    assert.equal(lm.connections, 1);
    assert.ok(await until(() => seen.lm.some((x) => x.connected && x.source === 'nova')), 'the launch monitor\'s light goes on, and names the NOVA');

    // the wizard is on HIT A BALL: the NOVA's shot is shown to it and played in no game
    assert.equal((await post('/api/connect/probe', { on: true })).probe.on, true);
    const before = await get('/api/state');
    lm.send(`${shot(1)}\n`);
    assert.ok(await until(async () => !!(await get('/api/connect/status')).probe.shot), 'the test ball arrived');
    st = await get('/api/connect/status');
    assert.equal(st.probe.shot.speedMph, 142.3);
    assert.equal(st.probe.shot.vla, 13.4);
    assert.equal(st.probe.shot.hla, 1.2);
    assert.equal(st.probe.shot.totalSpin, 2850);
    assert.equal(st.probe.shot.source, 'nova');
    assert.equal(st.probe.shot.check.ok, true);
    assert.equal(st.state, 'ready');
    const held = await get('/api/state');
    assert.equal(held.strokes, before.strokes, 'the test ball is nobody\'s stroke');
    assert.equal(seen.shot.length, 0);
    await post('/api/connect/probe', { on: false });

    // the game has it: the next shot from the NOVA is a stroke, like any connector's
    lm.send(shot(2, { Speed: 120, VLA: 18, HLA: 0, TotalSpin: 6500, SpinAxis: 0 }));   // no newline: framed by its closing brace
    assert.ok(await until(() => seen.shot.length === 1), 'the shot was played');
    const played = seen.shot[0];
    assert.equal(played.source, 'nova', 'the shot says which way it came');
    const after = await get('/api/state');
    assert.equal(after.strokes, before.strokes + 1);
    assert.equal(lm.received, 0, 'and through all of it the game wrote nothing to the NOVA');

    // the NOVA goes away: the light goes off, and the game says so in words
    await lm.close();
    assert.ok(await until(async () => !(await get('/api/connect/status')).connected));
    assert.ok(await until(() => seen.lm.some((x, i) => i > 0 && !x.connected)), 'the light goes off');
    assert.ok(await until(async () => ((await get('/api/connect/status')).cause || {}).id === 'nova-manual-failed'));

    // another launch monitor is chosen: the game stops dialling
    st = await post('/api/connect/device', { id: 'none' });
    assert.equal(st.nova, null);
    const dials = net.createServer(() => { dials.count = (dials.count || 0) + 1; });
    await new Promise((resolve) => dials.listen(lm.port, '127.0.0.1', resolve)).catch(() => {});
    await sleep(300);
    assert.equal(dials.count || 0, 0, 'nothing connects to the old address any more');
    await new Promise((resolve) => dials.close(resolve));
  } finally {
    sse.abort();
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
