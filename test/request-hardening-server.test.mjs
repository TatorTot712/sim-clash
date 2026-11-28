// The server's request handling, over HTTP on a throwaway data dir (server.js readBody,
// lib/http-body.js, the mulligan route):
//   - a POST body that is not JSON (cut off mid-way, as a launch-monitor bridge or a page can
//     send it) is a 400 with what was wrong, never a 500, on every route, and nothing is logged
//     as a server error; JSON that is not an object (null, a number, an array) is no body (null)
//     or a 400, never a 500;
//   - a mulligan is refused once a solo run takes no swing (a stage's result card, a finished
//     run), in free play too, and the state says canMulligan false there: the ball is never
//     taken back out of the cup with nothing left to hit it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseJsonBody, BadRequest } = require('../lib/http-body.js');

test('parseJsonBody: an object, or {} for no body; not JSON or not an object is a BadRequest (400)', () => {
  assert.deepEqual(parseJsonBody('{"a":1}'), { a: 1 });
  for (const none of ['', '  \n', 'null']) assert.deepEqual(parseJsonBody(none), {});
  for (const bad of ['{"speed": 100, "vla": ', '{', 'nope', '7', '"x"', '[1,2]', 'true']) {
    assert.throws(() => parseJsonBody(bad), (e) => e instanceof BadRequest && e.status === 400 && e.message.length > 10, bad);
  }
});

const PIN = [0, 109.7];   // 120 yd
const greenRing = (c, r) => Array.from({ length: 24 }, (_, i) => [c[0] + r * Math.cos(i * Math.PI / 12), c[1] + r * Math.sin(i * Math.PI / 12)]);
const course = {
  version: 4, name: 'Stage One',
  source: { courseId: 'osm:way:931', osmType: 'way', osmId: 931 },
  origin: { lat: 47, lon: -122 },
  surfaces: [{ kind: 'green', poly: greenRing(PIN, 14) }], boundary: null, elevation: null,
  holes: [{ ref: 1, par: 3, tee: [0, 0], pin: PIN, line: [[0, 0], PIN], lengthYd: 120 }],
  props: [], arcade: { theme: 'links', formatVersion: 2, wind: { min: 0, max: 0 } },
};

test('over HTTP: bad bodies are 400s, never 500s; no mulligan over a result card', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-hardening-'));
  fs.mkdirSync(path.join(dataDir, 'courses'));
  fs.writeFileSync(path.join(dataDir, 'courses', 'osm-way-931.json'), JSON.stringify(course));
  fs.writeFileSync(path.join(dataDir, 'arcade-tour.json'), JSON.stringify({
    version: 1, stages: [{ id: 's1', order: 1, file: 'osm-way-931.json', name: 'Stage One', par: 3, lengthYd: 120, theme: 'links' }], tiebreaks: [],
  }));
  Object.assign(process.env, {
    BIRDIE_PORT: '0', BIRDIE_OC_PORT: '0', BIRDIE_NO_AUTOLOAD: '1', BIRDIE_NO_WATCH: '1', BIRDIE_ENRICH: '0', BIRDIE_SKY_PREFETCH: '0',
    BIRDIE_DATA_DIR: dataDir, BIRDIE_ART_DIR: path.join(dataDir, 'missing-art'),
    BIRDIE_MATCH_READY_MS: '0', BIRDIE_MATCH_CONTINUE_MS: '0', BIRDIE_MATCH_DONE_MS: '0',
  });
  const errors = [];
  const logErr = console.error;
  console.error = (...a) => { errors.push(a.join(' ')); logErr(...a); };
  const server = require('../server.js');
  const { httpPort } = await server.ready;
  const base = `http://127.0.0.1:${httpPort}`;
  const raw = async (p, body) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) { /* not json */ }
    return { status: r.status, json, text };
  };
  const post = (p, body = {}) => raw(p, JSON.stringify(body)).then((r) => ({ status: r.status, ...(r.json || {}) }));
  const get = (p) => fetch(base + p).then((r) => r.json());
  const settle = () => new Promise((r) => setTimeout(r, 60));
  try {
    // (a) cut-off JSON: a 400 that says so, on every kind of route
    for (const p of ['/api/test-shot', '/api/match/start', '/api/settings', '/api/players', '/api/solo/start', '/api/rival/start', '/api/mulligan', '/api/bullseye/start']) {
      const r = await raw(p, '{"speed": 100, "vla": ');
      assert.equal(r.status, 400, `${p}: ${r.status} ${r.text.slice(0, 80)}`);
      assert.match(r.json.error, /not valid JSON/);
    }
    // (b) JSON that is not an object: null is no body (the route's own answer), the rest a 400
    for (const p of ['/api/test-shot', '/api/match/start', '/api/solo/start', '/api/players', '/api/rival/start', '/api/settings']) {
      const r = await raw(p, 'null');
      assert.ok(r.status < 500, `${p} null: ${r.status} ${r.text.slice(0, 80)}`);
      for (const body of ['7', '[1]', '"x"']) {
        const q = await raw(p, body);
        assert.equal(q.status, 400, `${p} ${body}: ${q.status}`);
      }
    }
    assert.deepEqual(errors.filter((l) => /\[HTTP\]/.test(l)), [], 'nothing logged as a server error');
    await post('/api/solo/abort');
    await settle();

    // (c) free play: hole out, the result card is up: no mulligan, and the state says so
    const me = (await post('/api/players', { name: 'Ann' })).player;
    let r = await post('/api/solo/start', { kind: 'free', stage: 's1', playerId: me.id });
    assert.equal(r.ok, true, JSON.stringify(r));
    for (let i = 0; i < 50; i++) { const so = await get('/api/solo'); if (so.run && so.run.phase === 'play') break; await settle(); }
    await post('/api/settings', { gimmeFt: 3 });
    let st;
    for (let i = 0; i < 25; i++) {
      st = await get('/api/state');
      const run = (await get('/api/solo')).run;
      if (st.holed || run.phase !== 'play') break;
      const d = st.distToPinYd;
      const swing = st.lie === 'green' || d < 8 ? { speed: Math.max(1.5, 1.8 + d * 3 * 0.17), vla: 0.5, hla: 0, spin: 0, spinAxis: 0 }
        : d < 45 ? { speed: 14 + d * 0.75, vla: 30, hla: 0, spin: 5000, spinAxis: 0 } : { speed: Math.min(170, d / 1.45 + 12), vla: 16, hla: 0, spin: 5000, spinAxis: 0 };
      await post('/api/test-shot', swing);
      await settle();
    }
    st = await get('/api/state');
    const run = (await get('/api/solo')).run;
    assert.equal(st.holed, true, 'holed out');
    assert.notEqual(run.phase, 'play', 'the stage is on its result card');
    assert.equal(st.canMulligan, false, 'the state offers no mulligan there');
    const mu = await post('/api/mulligan');
    assert.equal(mu.status, 409);
    assert.equal((await get('/api/state')).holed, true, 'the ball stays in the cup');
  } finally {
    console.error = logErr;
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
