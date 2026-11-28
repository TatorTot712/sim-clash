// v5:rival The rivals on a real server over HTTP (in-process, throwaway data dir, real
// stages of the tour written to it): the ladder, a match against a rival started from it,
// the rival's own swing arriving as a shot (source 'bot'), a real swing that is not counted
// while the rival is up, skip, and the records: a rival is in none of them, and the ladder
// is the player's. Every wait of a rival's turn is held (BIRDIE_RIVAL_BEATS_MS) until the
// test skips it, so nothing here depends on timing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// The throwaway data dir is named BEFORE anything loads lib/course.js, which reads
// BIRDIE_DATA_DIR once, when it is first required (the hole builder below requires it).
// Named later, the server looked for its stages in the repository's own data folder: there on
// a developer's PC, missing on a clean checkout, where no stage would load.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-rival-'));
process.env.BIRDIE_DATA_DIR = dataDir;
const { buildCourse } = require('../tools/arcade-holes/courses.js');

test('the rivals over HTTP: the ladder, a rival\'s turn, a stray swing, skip, the records, a rematch, a seat in a party', async () => {
  fs.mkdirSync(path.join(dataDir, 'courses'));
  const stages = ['sakura-garden', 'pharaohs-gate', 'lagoon-island'], arenas = ['thunder-dome'];
  const entry = (id, i) => {
    const { course } = buildCourse(id);
    const file = `osm-node-${9900000000001 + i}.json`;
    fs.writeFileSync(path.join(dataDir, 'courses', file), JSON.stringify(course));
    return { id, order: i + 1, file, name: course.name, par: course.holes[0].par, lengthYd: course.holes[0].lengthYd, theme: (course.arcade || {}).theme || 'links' };
  };
  fs.writeFileSync(path.join(dataDir, 'arcade-tour.json'), JSON.stringify({ version: 1, stages: stages.map(entry), tiebreaks: arenas.map((id, i) => entry(id, 20 + i)) }));
  Object.assign(process.env, {
    BIRDIE_PORT: '0', BIRDIE_OC_PORT: '0', BIRDIE_NO_AUTOLOAD: '1', BIRDIE_NO_WATCH: '1', BIRDIE_ENRICH: '0', BIRDIE_SKY_PREFETCH: '0',
    BIRDIE_DATA_DIR: dataDir, BIRDIE_ART_DIR: path.join(dataDir, 'missing-art'),
    BIRDIE_MATCH_READY_MS: '0', BIRDIE_MATCH_CONTINUE_MS: '0', BIRDIE_MATCH_DONE_MS: '0',
    BIRDIE_RIVAL_BEATS_MS: '3600000', BIRDIE_RIVAL_SEED: '5', BIRDIE_WIND_SEED: '3',
  });
  const server = require('../server.js');
  const { httpPort } = await server.ready;
  const base = `http://127.0.0.1:${httpPort}`;
  const get = (p) => fetch(base + p).then((r) => r.json());
  const post = async (p, body = {}) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const events = { shot: [], 'swing-ignored': [], rival: [] };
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
          const name = (/^event: (.*)$/m.exec(chunk) || [])[1];
          if (events[name]) events[name].push(JSON.parse((/^data: (.*)$/m.exec(chunk) || [])[1]));
        }
      }
    } catch (_) { /* closed */ }
  })();
  const until = async (what, fn) => {
    for (let i = 0; i < 1500; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 10)); }
    throw new Error(`never: ${what}`);
  };
  const matchAt = (...phases) => until(phases.join(' / '), async () => { const { match } = await get('/api/match'); return match && phases.includes(match.phase) ? match : null; });
  const who = (m, id) => m.players.find((p) => p.id === id);
  const toTee = async () => { await matchAt('intro'); return (await post('/api/match/ready')).match; };
  const IRON = { speed: 100, vla: 22, hla: 0, spin: 7000, spinAxis: 0 };
  const DINK = { speed: 30, vla: 20, hla: 0, spin: 3000, spinAxis: 0 };
  // the player's swing: played, and its 'shot' event has arrived
  const hit = async (ball) => { const n = events.shot.length; await post('/api/test-shot', ball); await until('the shot event', () => events.shot.length > n); return events.shot.at(-1); };
  // the rival's turn: skipped through its waits, and its own 'shot' has arrived
  const rivalSwings = async () => { const n = events.shot.length; const r = await post('/api/rival/skip'); assert.equal(r.ok, true); await until('the rival\'s shot', () => events.shot.length > n); return events.shot.at(-1); };
  const ledgerFile = path.join(dataDir, 'match-ledger.json'), ladderFile = path.join(dataDir, 'rivals.json');
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } };

  try {
    const me = (await post('/api/players', { name: 'Hana' })).player;
    const pal = (await post('/api/players', { name: 'Omar' })).player;

    // ----- the ladder as a new player sees it
    let info = await get('/api/rival');
    assert.equal(info.ok, true);
    assert.equal(info.rivals.length, 12);
    assert.deepEqual(info.rivals.map((r) => r.level), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.equal('swing' in info.rivals[0] || 'lines' in info.rivals[0], false, 'the page gets who they are, not how they are made');
    assert.deepEqual(info.ladders[me.id].map((x) => x.locked), [false, ...Array(11).fill(true)]);
    assert.deepEqual([info.rival.session, info.rival.turn, info.rival.trashTalk], [null, null, 'on']);
    assert.equal(info.stars.length, 3);
    assert.ok(info.assets && typeof info.assets.portraits === 'object' && typeof info.assets.voice === 'object');

    // ----- only an unlocked rival can be played
    let r = await post('/api/rival/start', { playerId: me.id, rivalId: 'mo' });
    assert.deepEqual([r.status, r.ok], [409, false]);
    assert.match(r.error, /locked: beat level 1 first/);
    assert.equal((await post('/api/rival/start', { playerId: 'nobody', rivalId: 'buzz' })).status, 400);
    assert.equal((await post('/api/rival/start', { playerId: me.id, rivalId: 'nobody' })).status, 404);
    assert.equal((await get('/api/match')).match, null);

    // ----- a match against level 1: its own format, its home stage, a friendly with no pot
    r = await post('/api/rival/start', { playerId: me.id, rivalId: 'buzz', help: 2 });
    assert.equal(r.ok, true, r.error);
    let m = r.match;
    assert.deepEqual([m.vsRival, m.format, m.stakes, m.players.length], [true, 'bo3', null, 2]);
    assert.deepEqual([m.players[0].id, m.players[1].id, m.players[1].name, m.players[1].rival.id, m.players[1].rival.level], [me.id, 'rival:buzz', 'Buzz Tanner', 'buzz', 1]);
    assert.equal('rival' in m.players[0], false, 'only the rival\'s seat says so');
    assert.deepEqual([who(m, me.id).help.level, who(m, me.id).help.swing, 'help' in who(m, 'rival:buzz')], [2, 2, false], 'the player\'s help, none for the rival');
    assert.equal(m.players[1].profile.rank, 'Level 1');
    assert.equal(m.stage.id, 'sakura-garden', 'the rival\'s home stage');
    assert.equal((await get('/api/match')).help[me.id], 2, 'the help level is kept with the player');
    m = await toTee();
    assert.equal(m.phase, 'play');
    let rv = (await get('/api/rival')).rival;
    assert.deepEqual([rv.session.rival.id, rv.session.playerId, rv.session.result], ['buzz', me.id, null]);
    assert.match(rv.box.line.id, /^buzz\.intro\.\d$/, 'it has something to say at the start');
    // the line's own recording when it is on disk, nothing when it is not
    const spoken = (info.assets.voice.buzz || []).includes(rv.box.line.id) ? `/arcade/rivals/buzz/voice/${rv.box.line.id}.mp3` : null;
    assert.deepEqual([rv.box.expression, rv.box.hold, rv.box.line.voice], ['smug', 'now', spoken]);

    // ----- the turns: the player's swings count, the rival's come by themselves (source 'bot'),
    // and a real swing while the rival is up is nobody's
    const walletBefore = await get('/api/arcade');
    let botShots = 0, strays = 0, mine = 0;
    for (let guard = 0; guard < 40; guard++) {
      m = (await get('/api/match')).match;
      if (m.phase !== 'play' && m.phase !== 'tiebreak') break;
      if (m.currentPlayerId === me.id) {
        const s = await hit(mine++ === 0 ? IRON : DINK);
        assert.deepEqual([s.match.playerId, s.source], [me.id, undefined]);
        if (s.help) assert.ok(s.help.real && typeof s.help.tag === 'string', 'a helped shot carries the real numbers and a tag');
        continue;
      }
      // the rival is up, waiting (its turn is held until it is skipped)
      await until('the rival\'s turn', async () => { const t = (await get('/api/rival')).rival.turn; return t && t.playerId === 'rival:buzz' ? t : null; });
      if (strays < 2) {
        const before = JSON.stringify(m.players.map((p) => [p.id, p.strokes, p.ball]));
        const n = events.shot.length, ig = events['swing-ignored'].length;
        await post('/api/test-shot', IRON);
        await until('the swing-ignored event', () => events['swing-ignored'].length > ig);
        assert.deepEqual(events['swing-ignored'].at(-1), { by: 'rival', phase: m.phase });
        assert.equal(events.shot.length, n, 'no shot was played');
        const after = (await get('/api/match')).match;
        assert.equal(JSON.stringify(after.players.map((p) => [p.id, p.strokes, p.ball])), before, 'nothing was counted');
        assert.equal(after.currentPlayerId, 'rival:buzz');
        assert.ok((await get('/api/rival')).rival.ignored.seq > 0, 'the page is told');
        strays++;
      }
      const s = await rivalSwings();
      assert.deepEqual([s.match.playerId, s.source], ['rival:buzz', 'bot']);
      assert.ok(s.launch.speedMph > 0 && s.sim.points.length > 1, 'a real shot: launch numbers through the physics');
      assert.deepEqual([s.arcade.bot, s.arcade.coins, s.arcade.award.awarded], [true, 0, { coins: 0, xp: 0, points: 0 }], 'graded, and nothing banked');
      botShots++;
    }
    assert.ok(botShots >= 1 && strays >= 1, `${botShots} rival shots, ${strays} strays`);
    // the bay's wallet moved only by the player's own shots: a rival's shot is not in the count of shots
    const walletAfter = await get('/api/arcade');
    assert.equal(walletAfter.shots - walletBefore.shots, mine, 'only the player\'s shots were banked');
    assert.equal(readJson(ledgerFile) === null || !('rival:buzz' in readJson(ledgerFile)), true, 'a rival is never in the ledger');
    const bag = await get('/api/bag').catch(() => null);
    assert.ok(!bag || !JSON.stringify(bag).includes('rival:'), 'nor in the bag');

    // ----- the match is decided (here: by a concession on the rival's side): the ladder keeps it, the first win pays, nothing else moves
    const coinsBefore = (await get('/api/match')).profiles[me.id].coins;
    r = await post('/api/match/concede', { playerId: 'rival:buzz' });
    assert.equal(r.ok, true, r.error);
    m = r.match;
    assert.deepEqual([m.phase, m.winnerId, m.rewards.rival, m.rewards.winner.coins, m.rewards.winner.chest, 'trophies' in m.rewards.winner], ['done', me.id, true, 0, [], false]);
    rv = (await get('/api/rival')).rival;
    assert.deepEqual([rv.session.result.won, rv.session.result.firstWin, rv.session.result.coins, rv.session.result.unlocked, rv.session.result.stars], [true, true, 200, 'mo', 1]);
    assert.match(rv.box.line.id, /^buzz\.lose\.\d$/, 'beaten, it eats its words');
    assert.equal(rv.box.expression, 'sulk');
    const ledger = readJson(ledgerFile);
    assert.deepEqual(Object.keys(ledger).filter((id) => id.startsWith('rival:')), []);
    assert.deepEqual([ledger[me.id].wins, ledger[me.id].losses, ledger[me.id].trophies, ledger[me.id].coins], [0, 0, 0, coinsBefore + 200], 'no trophies, no record of a match: the first win\'s coins only');
    const ladder = readJson(ladderFile);
    assert.deepEqual(Object.keys(ladder.players), [me.id]);
    assert.deepEqual([ladder.players[me.id].help, ladder.players[me.id].rivals.buzz.beaten, ladder.players[me.id].rivals.buzz.wins, ladder.players[me.id].rivals.buzz.stars], [2, true, 1, 1]);
    info = await get('/api/rival');
    assert.deepEqual(info.ladders[me.id].slice(0, 3).map((x) => [x.id, x.locked, x.beaten]), [['buzz', false, true], ['mo', false, false], ['tilly', true, false]]);
    assert.deepEqual(info.ladders[pal.id].map((x) => x.locked), [false, ...Array(11).fill(true)], 'the ladder is each player\'s own');

    // ----- a rematch: the same rival, and it remembers
    r = await post('/api/match/rematch');
    assert.equal(r.ok, true, r.error);
    await matchAt('intro');
    rv = (await get('/api/rival')).rival;
    assert.equal(rv.box.line.id, 'buzz.rematchLost.0');
    assert.equal(rv.session.result, null);
    // this time the player gives up: a loss on the ladder, no coins, nothing unlocked or lost
    r = await post('/api/match/concede', { playerId: me.id });
    assert.equal(r.match.winnerId, 'rival:buzz');
    rv = (await get('/api/rival')).rival;
    assert.deepEqual([rv.session.result.won, rv.session.result.coins, rv.session.result.stars, rv.session.result.best], [false, 0, 0, 1]);
    assert.match(rv.box.line.id, /^buzz\.win\.\d$/);
    assert.equal(readJson(ledgerFile)[me.id].coins, coinsBefore + 200);
    assert.deepEqual((await get('/api/rival')).ladders[me.id].slice(0, 2).map((x) => [x.wins, x.losses, x.locked]), [[1, 1, false], [0, 0, false]]);
    await post('/api/match/abort');
    assert.equal((await get('/api/rival')).rival.session, null);

    // ----- TRASH TALK off: the box keeps its face and says nothing
    r = await post('/api/rival/setting', { trashTalk: 'off' });
    assert.deepEqual([r.ok, r.rival.trashTalk], [true, 'off']);
    assert.equal((await post('/api/rival/setting', { trashTalk: 'loud' })).status, 400, 'on or off');
    r = await post('/api/rival/start', { playerId: me.id, rivalId: 'mo' });
    assert.equal(r.ok, true, r.error);
    await matchAt('intro');
    rv = (await get('/api/rival')).rival;
    assert.deepEqual([rv.box.event, rv.box.expression, rv.box.line], ['intro', 'smug', null]);
    assert.equal((await get('/api/match')).help[me.id], undefined, 'started with no help: that is what is remembered now');
    await post('/api/rival/setting', { trashTalk: 'on' });
    await post('/api/match/abort');

    // ----- a rival in a seat of a party: it plays, and the game pays nobody
    // (only a rival PLAYER 1 has opened on their ladder, and never in slot 1)
    r = await post('/api/match/start', { playerIds: [me.id, pal.id, 'rival:gale'], format: 'skins', holes: 3 });
    assert.deepEqual([r.status, r.error], [409, 'Captain Gale is locked: Hana has not reached level 7']);
    r = await post('/api/match/start', { playerIds: ['rival:mo', me.id], format: 'skins', holes: 3 });
    assert.deepEqual([r.status, r.error], [400, 'PLAYER 1 must be a player from the roster']);
    r = await post('/api/match/start', { playerIds: [me.id, pal.id, 'rival:mo'], format: 'skins', holes: 3 });
    assert.equal(r.ok, true, r.error);
    m = r.match;
    assert.deepEqual([m.party, m.vsRival, m.players.length, m.players[2].rival.id], ['skins', true, 3, 'mo']);
    r = await post('/api/match/start', { playerIds: ['rival:mo', 'rival:lin'], format: 'quick' });
    assert.equal(r.status, 409, 'a match is in play');
    await post('/api/match/abort');
    r = await post('/api/match/start', { playerIds: ['rival:gale', 'rival:lin'], format: 'quick' });
    assert.deepEqual([r.status, r.error], [400, 'A match needs a player from the roster']);
    // a match between two players is what it always was: no rival anywhere in its state
    r = await post('/api/match/start', { playerIds: [me.id, pal.id], format: 'quick' });
    assert.deepEqual(['vsRival' in r.match, r.match.players.some((p) => 'rival' in p)], [false, false]);
    assert.equal((await get('/api/rival')).rival.session, null);
    await post('/api/match/abort');
  } finally {
    sse.abort();
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
