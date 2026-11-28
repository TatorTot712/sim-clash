'use strict';
// v5:rival The server's side of the rivals (docs/rival.md): a mode of the registry in
// server.js (registerMode). It owns no swing and no game of its own: a match against a
// rival is a match of the match engine with a rival in a seat. This file
//
//   starts one from the ladder (POST /api/rival/start: the rival's own format and stages),
//   runs the rival's turns (lib/rival-driver.js) and keeps a real swing from counting
//   while a rival is up (server.js asks `owns`),
//   says what the rival's box shows (the face, the line: lib/rival-talk.js),
//   keeps the ladder (lib/rival-store.js): the one record a rival is in, and it is the player's,
//   and lists the portraits and voice files that exist, so the page never asks for a missing one.
//
// State (GET /api/rival, the 'rival' event):
//   { trashTalk: 'on' | 'off',
//     session: null | { matchId, rival: { id, level, name, ... }, playerId, result: null | { won, stars, ... } },
//     turn: null | { playerId, rivalId, phase: 'wait' | 'think' | 'lineup', text, aim, ball, target },
//     box: null | { seq, rivalId, event, expression, line: null | { id, text, voice: url | null }, hold: 'now' | 'shot' },
//     ignored: null | { seq, name } }   // a real swing arrived while the rival was up: not counted

const fs = require('fs');
const path = require('path');
const { RIVALS, EXPRESSIONS, rivalById, isRivalId, seatId, publicRival } = require('./rivals');
const { createRivalStore } = require('./rival-store');
const { createRivalDriver } = require('./rival-driver');
const { shotEvent, matchEvents, createTalk } = require('./rival-talk');

// The portraits and voice files that are on disk under <dir> (public/arcade/rivals):
// { portraits: { <id>: [expressions] }, voice: { <id>: [line ids] }, golfer: [ids with a golfer.glb] }. Read fresh each time
// it is asked for: files dropped in while the game runs are found without a restart.
function rivalAssets(dir) {
  const out = { portraits: {}, voice: {}, golfer: [] };
  for (const r of RIVALS) {
    try { if (fs.statSync(path.join(dir, r.id, 'golfer.glb')).isFile()) out.golfer.push(r.id); } catch (_) { /* v6:golfer no 3D figure for this one: its turn is played without it */ }
    try {
      const have = new Set(fs.readdirSync(path.join(dir, r.id)));
      const list = EXPRESSIONS.filter((e) => have.has(`${e}.webp`));
      if (list.length) out.portraits[r.id] = list;
    } catch (_) { /* no portraits yet: the page draws its own badge */ }
    try {
      const ids = fs.readdirSync(path.join(dir, r.id, 'voice')).filter((f) => /^[a-z0-9]+\.[A-Za-z]+\.\d+\.mp3$/.test(f) && f.startsWith(`${r.id}.`)).map((f) => f.slice(0, -4));
      if (ids.length) out.voice[r.id] = ids;
    } catch (_) { /* no recordings yet: text only */ }
  }
  return out;
}
const voiceUrl = (assets, lineId) => {
  const who = String(lineId).split('.')[0];
  return assets.voice[who] && assets.voice[who].includes(lineId) ? `/arcade/rivals/${who}/voice/${lineId}.mp3` : null;
};

function create(ctx) {
  const { ModeError } = ctx;
  // SIMCLASH_RIVALS=all: a developer switch, all twelve open for this run of the server.
  // Nothing about it is written to rivals.json; any other value (or none) changes nothing.
  const store = createRivalStore({ dataDir: ctx.dataDir, openAll: String(process.env.SIMCLASH_RIVALS || '').trim().toLowerCase() === 'all' });
  const assetsDir = ctx.rivalAssetsDir || path.join(__dirname, '..', 'public', 'arcade', 'rivals');
  let session = null;    // the match against a rival that is in play (or on its result screen)
  let box = null;
  let boxSeq = 0;
  let ignored = null;
  let prev = null;       // the last match state seen (for what changed)

  const emit = () => { try { ctx.broadcast('rival', state()); } catch (_) { /* nobody listening */ } };
  const driver = createRivalDriver({
    game: ctx.game, arcade: ctx.arcade,
    match: () => ctx.liveMatch(),
    playShot: (...a) => ctx.playShot(...a),
    changed: () => ctx.matchChanged(),
    takeDrop: (playerId) => ctx.matchDrop(playerId),
    emit,
    pageHolds: () => ctx.pages() > 0,
    seedFor: process.env.BIRDIE_RIVAL_SEED ? (id) => `${process.env.BIRDIE_RIVAL_SEED}:${id}` : null,
    // BIRDIE_RIVAL_BEATS_MS: every wait of a rival's turn, in ms (tests and tools: a large
    // number holds each turn until POST /api/rival/skip, 0 plays it at once)
    ...(process.env.BIRDIE_RIVAL_BEATS_MS !== undefined && Number.isFinite(+process.env.BIRDIE_RIVAL_BEATS_MS)
      ? { beats: Object.fromEntries(['turnMs', 'holdMs', 'pageMs', 'thinkMinMs', 'lineUpMs', 'maxWaitMs', 'retryMs'].map((k) => [k, Math.max(0, +process.env.BIRDIE_RIVAL_BEATS_MS)])) } : {}),
  });

  function state() {
    return {
      trashTalk: store.trashTalk,
      session: session ? { matchId: session.matchId, rival: publicRival(session.rival), playerId: session.playerId, result: session.result } : null,
      turn: driver.state(),
      box, ignored,
    };
  }

  function show(r, hold) {
    if (!r || !session) return;
    const line = r.line ? { ...r.line, voice: voiceUrl(rivalAssets(assetsDir), r.line.id) } : null;
    box = { seq: ++boxSeq, rivalId: session.rival.id, event: r.event, expression: r.expression, line, hold };
  }

  // A match with a rival in a seat: the session it belongs to (made on first sight, so a
  // rematch or a restart of the match needs nothing of its own).
  function sessionFor(st) {
    if (!st || !st.vsRival) return null;
    if (session && session.matchId === st.id) return session;
    const seat = st.players.find((p) => p.rival);
    const human = st.players.find((p) => !p.rival);
    const rival = seat ? rivalById(seat.rival.id) : null;
    if (!rival || !human) return null;
    const last = store.lastOf(human.id, rival.id);
    session = {
      matchId: st.id, rival, seat: seat.id, playerId: human.id, result: null, undo: null,
      talk: createTalk({ rival, seed: process.env.BIRDIE_RIVAL_SEED ? `${process.env.BIRDIE_RIVAL_SEED}:${st.id}` : `${st.id}:${Date.now()}`, setting: store.trashTalk, last }),
      // only a one-on-one from the ladder counts for it (a rival in a seat of a party is company)
      ladder: st.players.length === 2 && !st.party,
    };
    box = null; ignored = null; prev = null;
    return session;
  }

  // The match is decided: the ladder keeps it, the first win pays. Taken back with the
  // swing that decided it (settle(null) from onMatch when the match is live again).
  function settle(st) {
    const s = session;
    if (!s || !s.ladder) return;
    if (st && st.phase === 'done' && !st.aborted && st.winnerId && !s.result) {
      const me = st.players.find((p) => p.id === s.playerId), it = st.players.find((p) => p.id === s.seat);
      const won = st.winnerId === s.playerId;
      const conceded = Boolean(st.concededBy);
      s.undo = { store: store.snapshot(), coins: 0 };
      const r = store.record(s.playerId, s.rival.id, {
        won, margin: (me.holesWon || 0) - (it.holesWon || 0), holesLost: it.holesWon || 0, help: me.help ? (me.help.level ?? 1) : 0,
      });
      if (r && r.coins > 0) { try { ctx.payCoins(s.playerId, r.coins); s.undo.coins = r.coins; } catch (e) { console.warn(`[rival] coins not paid: ${e.message}`); } }
      s.result = { won, conceded, ...r };
    } else if (st && st.phase !== 'done' && s.result) {
      if (s.undo) {
        store.restore(s.undo.store);
        if (s.undo.coins) { try { ctx.payCoins(s.playerId, -s.undo.coins); } catch (_) { /* best effort */ } }
      }
      s.result = null; s.undo = null;
    }
  }

  return {
    id: 'rival',
    label: 'Rivals',
    get active() { return false; },   // it never owns the bay: the match does
    state,
    info() {
      const players = ctx.leagues.state().players || [];
      return {
        rivals: RIVALS.map(publicRival),
        ladders: Object.fromEntries(players.map((p) => [p.id, store.ladder(p.id)])),
        help: Object.fromEntries(players.map((p) => [p.id, store.helpOf(p.id)])),
        assets: rivalAssets(assetsDir),
        stars: ['BEAT THEM', 'WIN BY TWO HOLES OR MORE', 'WIN WITHOUT LOSING A HOLE, HELP OFF'],
        ...(store.openAll ? { allOpen: true } : {}),   // SIMCLASH_RIVALS=all is on
      };
    },
    // startMatch() drops every mode before a match begins: the turn in hand goes, the
    // session is made again from the new match when it is first seen (onMatch).
    drop() { driver.stop(); session = null; box = null; ignored = null; prev = null; },
    beforeShot() { return null; },
    afterShot() { return null; },

    // A swing arrived while a match is in play: true when a rival is up (only its own
    // swing, source 'bot', is played then).
    get owns() { return driver.owns; },
    // A real swing was not counted because the rival is up: the page says so.
    swingIgnored() {
      if (!session) return;
      ignored = { seq: ++boxSeq, name: session.rival.name };
      emit();
    },

    // Every shot the bay plays. In a match against a rival: the face and the line that go
    // with it (shown when the ball has stopped: hold 'shot'), and the next turn.
    onShot(result, about) {
      const st = about && about.match;
      const s = sessionFor(st);
      if (s && result && result.match) {
        const by = result.match.playerId === s.seat ? 'rival' : 'player';
        show(s.talk.react(shotEvent(result, by), { shot: true }), 'shot');
        ignored = null;
      }
      driver.onShot(result);
      if (s) emit();
    },

    // Every change of the match (null: there is none any more).
    onMatch(st) {
      if (!st) { if (session) { driver.stop(); session = null; box = null; ignored = null; prev = null; emit(); } return; }
      const s = sessionFor(st);
      if (!s) { prev = null; driver.poke(); return; }
      s.talk.setting = store.trashTalk;
      const was = prev && prev.id === st.id ? prev : null;
      settle(st);
      const evs = matchEvents(was, st, s.seat);
      if (evs.length) {
        // the loudest one only; a result waits for the ball that brought it to stop
        const e = evs[0];
        const r = s.talk.react(e.event, { leads: e.leads });
        const afterShot = Boolean(was && (st.phase === 'done' || st.holeResults.length > was.holeResults.length));
        show(r, afterShot ? 'shot' : 'now');
      }
      prev = st;
      driver.poke();
      emit();
    },

    async handle(action, body = {}) {
      if (action === 'start') {
        const player = ctx.player(body.playerId);
        const rival = rivalById(body.rivalId);
        if (!player) throw new ModeError('Pick a player from the roster', 400);
        if (!rival) throw new ModeError('No such rival', 404);
        if (rival.level > store.unlocked(player.id)) throw new ModeError(`${rival.name} is locked: beat level ${rival.level - 1} first`, 409);
        const help = Math.max(0, Math.min(3, Math.floor(+body.help || 0)));
        const tour = ctx.tour();
        const built = new Set(((tour && tour.stages) || []).map((x) => x.id));
        const stages = rival.match.stages.filter((id) => built.has(id));
        try {
          ctx.startMatch({
            playerIds: [player.id, seatId(rival)], format: rival.match.format, stages,
            tieRule: 'shootout', powerups: 'loadout', putting: 'assist',
            help: help ? { [player.id]: help } : {},
          });
        } catch (error) {
          throw new ModeError(error.message, error.status || 400);
        }
        store.setHelp(player.id, help);
        const m = ctx.matchChanged();
        return { match: m };
      }
      if (action === 'skip') return { skipped: driver.skip() };
      if (action === 'free') return { freed: driver.free() };   // the page has the rival's ball on screen: the wait can end
      if (action === 'setting') {
        if (body.trashTalk !== 'on' && body.trashTalk !== 'off') throw new ModeError('trashTalk: on or off');
        store.setTrashTalk(body.trashTalk);
        if (session) session.talk.setting = store.trashTalk;
        if (store.trashTalk === 'off' && box && box.line) box = { ...box, seq: ++boxSeq, line: null, hold: 'now' };
        return {};
      }
      if (action === 'help') {
        const player = ctx.player(body.playerId);
        if (!player) throw new ModeError('No such player', 404);
        return { help: store.setHelp(player.id, body.level) };
      }
      throw new ModeError('No such rival route', 404);
    },

    _store: store,   // (server.js: a removed player's ladder goes with them; tests)
    _driver: driver,
    _bests: { forget: (id) => store.forget(id) },
  };
}

module.exports = { create, rivalAssets, voiceUrl };
