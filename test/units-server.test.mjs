// v5:units The units setting end to end: a real server in this process on a throwaway data
// dir, a match in play, and the match HUD's own helpers (public/arcade/match.js) fed the way
// the page feeds them (the setting travels with the 'state' event; app.js hands it to
// public/units.mjs). POST /api/settings { units: 'metric' } switches the HUD's distances
// live, nothing the server keeps or sends changes its numbers, the choice is in
// settings.json, and a server started again on the same data dir comes up in metric.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as U from '../public/units.mjs';
import { shotNeed, toGoText, windView, kit } from '../public/arcade/match.js';

const require = createRequire(import.meta.url);
const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const course = (osmId, name, arcade, pin) => ({
  version: 4, name,
  source: { courseId: `osm:way:${osmId}`, osmType: 'way', osmId },
  origin: { lat: 47, lon: -122 },
  surfaces: [], boundary: null, elevation: null,
  holes: [{ ref: 1, par: 3, tee: [0, 0], pin, line: [[0, 0], pin], lengthYd: Math.round(pin[1] / 0.9144) }],
  arcade,
});
const fileOf = (osmId) => `osm-way-${osmId}.json`;

test('the units setting over HTTP: a match HUD switches to metres live, the numbers stay in yards, and it is remembered', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-units-'));
  fs.mkdirSync(path.join(dataDir, 'courses'));
  const stages = [['s1', 841, 'Units One'], ['s2', 842, 'Units Two'], ['s3', 843, 'Units Three']];
  for (const [, osmId, name] of stages) fs.writeFileSync(path.join(dataDir, 'courses', fileOf(osmId)), JSON.stringify(course(osmId, name, { theme: 'links', formatVersion: 2, wind: { min: 8, max: 8 } }, [0, 182.9])));
  fs.writeFileSync(path.join(dataDir, 'courses', fileOf(861)), JSON.stringify(course(861, 'Units Arena', { theme: 'stadium', formatVersion: 2, role: 'tiebreak', wind: { min: 0, max: 0 } }, [0, 137.2])));
  fs.writeFileSync(path.join(dataDir, 'arcade-tour.json'), JSON.stringify({
    version: 1,
    stages: stages.map(([id, osmId, name], i) => ({ id, order: i + 1, file: fileOf(osmId), name, par: 3, lengthYd: 200, theme: 'links' })),
    tiebreaks: [{ id: 'a1', order: 1, file: fileOf(861), name: 'Units Arena', par: 3, lengthYd: 150, theme: 'stadium' }],
  }));
  const env = {
    BIRDIE_PORT: '0', BIRDIE_OC_PORT: '0', BIRDIE_NO_AUTOLOAD: '1', BIRDIE_NO_WATCH: '1', BIRDIE_ENRICH: '0', BIRDIE_SKY_PREFETCH: '0',
    BIRDIE_DATA_DIR: dataDir, BIRDIE_ART_DIR: path.join(dataDir, 'missing-art'),
    BIRDIE_MATCH_READY_MS: '0', BIRDIE_MATCH_CONTINUE_MS: '0', BIRDIE_MATCH_DONE_MS: '0',
  };
  Object.assign(process.env, env);
  const server = require('../server.js');
  const { httpPort } = await server.ready;
  const base = `http://127.0.0.1:${httpPort}`;
  const get = (p) => fetch(base + p).then((r) => r.json());
  const post = async (p, body = {}) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  // the page's side of it: every 'state' event carries the setting, and the page hands it on (app.js)
  const heard = [];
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
          if ((/^event: (.*)$/m.exec(chunk) || [])[1] !== 'state') continue;
          const s = JSON.parse((/^data: (.*)$/m.exec(chunk) || [])[1]);
          if (!s.settings || !s.settings.units) continue;   // no course loaded yet: the state carries no settings, and the page keeps its units
          heard.push(s.settings.units);
          U.setUnits(s.settings.units);
        }
      }
    } catch (_) { /* closed */ }
  })();
  const until = async (what, fn) => {
    for (let i = 0; i < 400; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 10)); }
    throw new Error(`never: ${what}`);
  };
  const matchAt = async (...phases) => {
    let m = null;
    await until(`the match at ${phases.join(' / ')}`, async () => { m = (await get('/api/match')).match; return !!m && phases.includes(m.phase); });
    return m;
  };
  const hud = (m) => {
    const up = m.players.find((p) => p.id === m.currentPlayerId);
    const wind = windView(m.stage.wind);
    return { need: shotNeed(m, up).text, facts: kit.stageFacts(m.stage), toGo: m.players.map((p) => toGoText(p.distToPinYd)), wind: wind && `${wind.num} ${wind.text}`, badge: kit.windBadge(m.stage.wind) };
  };
  const numbers = (m) => JSON.stringify([m.stage.lengthYd, m.stage.wind && m.stage.wind.mph, m.players.map((p) => [p.distToPinYd, p.strokes, p.teeYd])]);

  try {
    const a = (await post('/api/players', { name: 'Alex' })).player, b = (await post('/api/players', { name: 'Dave' })).player;
    let r = await post('/api/match/start', { playerIds: [a.id, b.id], format: 'bo3' });
    assert.equal(r.ok, true, r.error);
    await matchAt('intro');
    let m = (await post('/api/match/ready')).match;
    assert.equal(m.phase, 'play');
    await until('the first state of the stage', () => heard.length > 0);
    assert.equal((await get('/api/state')).settings.units, 'yd', 'yards by default');
    assert.equal(U.getUnits(), 'yd');

    // ----- on the tee, in yards (today's text)
    const teeYards = hud(m);
    assert.equal(teeYards.need, 'TEE SHOT · 200 YD · PAR 3');
    assert.equal(teeYards.facts, 'PAR 3 · 200 YD');
    assert.deepEqual(teeYards.toGo, ['200 YD', '200 YD']);
    assert.match(teeYards.wind, /^8 8 MPH/);
    assert.match(teeYards.badge, /<b>8<\/b><em>MPH<\/em>/);

    // ----- a value that is not a unit system is refused, and nothing changes
    r = await post('/api/settings', { units: 'm' });
    assert.deepEqual([r.status, r.ok, r.code], [400, false, 'BAD_SETTING']);
    assert.equal((await get('/api/state')).settings.units, 'yd');

    // ----- METRES: the server keeps it and tells every page; the HUD reads in metres at once
    const before = numbers((await get('/api/match')).match);
    r = await post('/api/settings', { units: 'metric' });
    assert.deepEqual([r.status, r.ok, r.settings.units, r.settings.gimmeFt], [200, true, 'metric', 3]);
    await until('the page hears the change', () => U.getUnits() === 'metric');
    m = (await get('/api/match')).match;
    assert.equal(numbers(m), before, 'nothing the match keeps or sends changed: still yards and mph');
    const teeMetres = hud(m);
    assert.equal(teeMetres.need, 'TEE SHOT · 183 M · PAR 3');
    assert.equal(teeMetres.facts, 'PAR 3 · 183 M');
    assert.deepEqual(teeMetres.toGo, ['183 M', '183 M']);
    assert.match(teeMetres.wind, /^13 13 KM\/H/);
    assert.match(teeMetres.badge, /<b>13<\/b><em>KM\/H<\/em>/);

    // ----- a shot: what is left to the pin, and the server's own line about it, in metres
    const up = m.currentPlayerId;
    await post('/api/test-shot', { speed: 111, vla: 19, hla: 0, spin: 7000, spinAxis: 0 });
    await until('the shot is in the match', async () => { m = (await get('/api/match')).match; return m.players.find((p) => p.id === up).strokes === 1; });
    const shooter = m.players.find((p) => p.id === up);
    assert.ok(shooter.distToPinYd > 0 && shooter.distToPinYd < 200, `the engine still measures in yards (${shooter.distToPinYd})`);
    const left = toGoText(shooter.distToPinYd);
    assert.match(left, /^\d+(\.\d)? M$/);
    assert.equal(left, shooter.distToPinYd < 30 ? `${Math.max(0.1, shooter.distToPinYd * 0.9144).toFixed(1)} M` : `${Math.round(shooter.distToPinYd * 0.9144)} M`);
    const said = (m.log || []).map((l) => (typeof l === 'string' ? l : l.text)).filter((t) => /\d+ (yd|ft|in)\b/.test(t));
    assert.ok(said.length > 0, 'the server wrote a line with a distance in it');
    for (const line of said) {
      assert.doesNotMatch(U.text(line), /\d (yd|ft)\b/, `"${line}" reads in metres: "${U.text(line)}"`);
      assert.match(U.text(line), /\d (m|cm)\b/);
    }

    // ----- remembered: it is in settings.json, and a server started again on this data dir comes up in metric
    const onDisk = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));
    assert.equal(onDisk.settings.units, 'metric');
    const again = spawnSync(process.execPath, ['-e', `
      const s = require('./server.js');
      s.ready.then(async ({ httpPort }) => {
        const st = await fetch('http://127.0.0.1:' + httpPort + '/api/state').then((r) => r.json());
        console.log('SETTINGS ' + JSON.stringify(st.settings));
        s.close(); process.exit(0);
      }).catch((e) => { console.error(e); process.exit(1); });
    `], { cwd: repo, env: { ...process.env, ...env, BIRDIE_NO_AUTOLOAD: '' }, encoding: 'utf8', timeout: 60000 });   // (it loads a stage, so its state carries the settings)
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(JSON.parse((/^SETTINGS (.*)$/m.exec(again.stdout) || [])[1]), { gimmeFt: 3, units: 'metric' });

    // ----- and back to YARDS: exactly the text it was
    r = await post('/api/settings', { units: 'yd' });
    assert.equal(r.settings.units, 'yd');
    await until('the page hears yards again', () => U.getUnits() === 'yd');
    assert.equal(toGoText(shooter.distToPinYd), shooter.distToPinYd < 30 ? `${Math.max(1, Math.round(shooter.distToPinYd * 3))} FT` : `${Math.round(shooter.distToPinYd)} YD`);
    assert.deepEqual(heard.filter((u, i) => i === 0 || u !== heard[i - 1]), ['yd', 'metric', 'yd'], 'every page was told each change');
    // the display setting is not offered by a server with no desktop window
    assert.deepEqual(await get('/api/display'), { ok: true, available: false, displays: [] });
  } finally {
    U.setUnits('yd');
    sse.abort();
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
