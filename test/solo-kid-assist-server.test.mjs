import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const course = (osmId, name) => ({
  version: 4, name,
  source: { courseId: `osm:way:${osmId}`, osmType: 'way', osmId },
  origin: { lat: 47, lon: -122 },
  surfaces: [], boundary: null, elevation: null,
  holes: [{ ref: 1, par: 3, tee: [0, 0], pin: [0, 137.2], line: [[0, 0], [0, 137.2]], lengthYd: 150 }],
  arcade: { theme: 'links', formatVersion: 2, wind: { min: 0, max: 0 } },
});

test('solo Kid Assist settings apply to scored rounds, not free play', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-solo-kid-assist-'));
  fs.mkdirSync(path.join(dataDir, 'courses'));
  fs.writeFileSync(path.join(dataDir, 'courses', 'osm-way-901.json'), JSON.stringify(course(901, 'Solo Assist')));
  fs.writeFileSync(path.join(dataDir, 'arcade-tour.json'), JSON.stringify({
    version: 1,
    stages: [{ id: 's1', order: 1, file: 'osm-way-901.json', name: 'Solo Assist', par: 3, lengthYd: 150, theme: 'links' }],
    tiebreaks: [],
  }));
  Object.assign(process.env, {
    BIRDIE_PORT: '0', BIRDIE_OC_PORT: '0', BIRDIE_NO_AUTOLOAD: '1', BIRDIE_NO_WATCH: '1',
    BIRDIE_ENRICH: '0', BIRDIE_SKY_PREFETCH: '0', BIRDIE_FORESIGHT: 'off',
    BIRDIE_DATA_DIR: dataDir, BIRDIE_ART_DIR: path.join(dataDir, 'missing-art'),
  });
  const server = require('../server.js');
  const { httpPort } = await server.ready;
  const base = `http://127.0.0.1:${httpPort}`;
  const get = (p) => fetch(base + p).then((r) => r.json());
  const post = async (p, body = {}) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const shots = [];
  const controller = new AbortController();
  (async () => {
    try {
      const response = await fetch(`${base}/events`, { signal: controller.signal });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buffer += decoder.decode(value, { stream: true });
        let at;
        while ((at = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, at);
          buffer = buffer.slice(at + 2);
          if (/^event: shot$/m.test(block)) {
            const data = /^data: (.*)$/m.exec(block);
            if (data) shots.push(JSON.parse(data[1]));
          }
        }
      }
    } catch (_) { /* closed */ }
  })();
  const waitForShot = async () => {
    for (let i = 0; i < 100; i++) {
      if (shots.length) return shots.at(-1);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('the shot event did not arrive');
  };

  try {
    const settings = await post('/api/arcade/settings', { assist: { kidAssist: true, kidAssistMph: 45 } });
    assert.equal(settings.ok, true);
    assert.deepEqual([settings.assist.kidAssist, settings.assist.kidAssistMph], [true, 45]);

    assert.equal((await post('/api/solo/start', { kind: 'stage', stage: 's1' })).ok, true);
    for (let i = 0; i < 100 && (await get('/api/solo')).run?.phase !== 'play'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await post('/api/aim', { offset: 0, markM: 100 * 0.9144 });
    await post('/api/test-shot', { speed: 45, vla: 20, hla: 8, spin: 5000, spinAxis: 0 });
    let shot = await waitForShot();
    assert.equal(shot.help.kidAssist, true);
    assert.equal(shot.help.real.hla, 8);
    assert.ok(shot.help.speedMph > shot.help.real.speedMph);
    assert.ok(Math.abs(shot.help.targetCarryYd - 95) < 1e-9);

    await post('/api/solo/abort');
    shots.length = 0;
    assert.equal((await post('/api/solo/start', { kind: 'free', stage: 's1' })).ok, true);
    for (let i = 0; i < 100 && (await get('/api/solo')).run?.phase !== 'play'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await post('/api/test-shot', { speed: 45, vla: 20, hla: 8, spin: 5000, spinAxis: 0 });
    shot = await waitForShot();
    assert.notEqual(shot.help?.kidAssist, true);
  } finally {
    controller.abort();
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
