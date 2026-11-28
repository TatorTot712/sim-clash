'use strict';
// v5:rival What is kept about the rival ladder, per player (docs/rival.md "Levels and
// progress"), in <dataDir>/rivals.json:
//
//   { version: 1, trashTalk: 'on' | 'off',
//     players: { <playerId>: { help: 0..3,                       // the help level they last played with
//                              rivals: { <rivalId>: { beaten, wins, losses, bestMargin, stars,
//                                                     last: 'won' | 'lost', firstWinAt, at } } } } }
//
// This is the one record a rival is in, and it is the PLAYER's: which rivals they have
// beaten, by how much, with how many stars. A rival has no profile, no coins, no bests and
// is on no leaderboard. A player who is removed from the roster takes their ladder with them.
//
// Stars, for a win:
//   1  beat the rival
//   2  beat them by two holes or more
//   3  beat them without losing a hole, with HELP off

const fs = require('fs');
const path = require('path');
const { RIVALS, rivalById } = require('./rivals');

const VERSION = 1;
const whole = (v) => (Number.isFinite(+v) && +v > 0 ? Math.floor(+v) : 0);
// a saved number that may be absent: null stays null (+null is 0, and a rival never beaten has no best margin)
const numOrNull = (v) => (v == null || v === '' || typeof v === 'boolean' || !Number.isFinite(+v) ? null : +v);

// The stars of one result: { won, margin (holes won minus holes lost), holesLost, help (level 0..3) }.
function starsFor({ won = false, margin = 0, holesLost = 0, help = 0 } = {}) {
  if (!won) return 0;
  if (holesLost === 0 && margin >= 2 && !(+help > 0)) return 3;
  return margin >= 2 ? 2 : 1;
}

// openAll: every rival may be played (the developer switch SIMCLASH_RIVALS=all, read in
// lib/rival-mode.js). It changes what is open, never what is kept: the file records only
// real results, and the next rival a win opens is still worked out from the real ladder.
function createRivalStore({ dataDir = null, file = null, now = Date.now, log = console, openAll = false } = {}) {
  const where = file || (dataDir ? path.join(dataDir, 'rivals.json') : null);
  let data = { version: VERSION, trashTalk: 'on', players: {} };
  const clean = (raw) => {
    const out = { version: VERSION, trashTalk: raw && raw.trashTalk === 'off' ? 'off' : 'on', players: {} };
    for (const [id, p] of Object.entries(raw && raw.players && typeof raw.players === 'object' ? raw.players : {})) {
      const rec = { help: Math.min(3, whole(p && p.help)), rivals: {} };
      for (const [rid, r] of Object.entries(p && p.rivals && typeof p.rivals === 'object' ? p.rivals : {})) {
        if (!rivalById(rid) || !r || typeof r !== 'object') continue;
        rec.rivals[rid] = {
          beaten: r.beaten === true, wins: whole(r.wins), losses: whole(r.losses),
          bestMargin: numOrNull(r.bestMargin), stars: Math.min(3, whole(r.stars)),
          last: r.last === 'won' || r.last === 'lost' ? r.last : null, firstWinAt: r.firstWinAt || null, at: r.at || null,
        };
      }
      out.players[String(id)] = rec;
    }
    return out;
  };
  if (where) {
    try { data = clean(JSON.parse(fs.readFileSync(where, 'utf8'))); } catch (err) {
      if (err.code !== 'ENOENT') log.warn(`[rival] ignoring ${path.basename(where)}: ${err.message}`);
    }
  }
  const save = () => {
    if (!where) return;
    try {
      fs.mkdirSync(path.dirname(where), { recursive: true });
      const tmp = `${where}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, where);
    } catch (err) { log.warn(`[rival] progress not saved: ${err.message}`); }
  };
  const of = (playerId) => (data.players[String(playerId)] ||= { help: 0, rivals: {} });
  const peek = (playerId) => data.players[String(playerId)] || { help: 0, rivals: {} };

  // The highest level a player may play: 1, and one more for every rival beaten in order.
  const earned = (playerId) => {
    const p = peek(playerId);
    let level = 1;
    for (const r of RIVALS) { if (p.rivals[r.id] && p.rivals[r.id].beaten && r.level === level) level++; else if (r.level >= level) break; }
    return Math.min(level, RIVALS.length);
  };
  const unlocked = (playerId) => (openAll ? RIVALS.length : earned(playerId));

  return {
    file: where,
    openAll: Boolean(openAll),
    get trashTalk() { return data.trashTalk; },
    setTrashTalk(v) { data.trashTalk = v === 'off' ? 'off' : 'on'; save(); return data.trashTalk; },
    helpOf: (playerId) => peek(playerId).help,
    setHelp(playerId, level) { of(playerId).help = Math.min(3, whole(level)); save(); return of(playerId).help; },
    unlocked,
    // The ladder as a player sees it: [{ id, level, locked, beaten, wins, losses, bestMargin, stars, last }].
    ladder(playerId) {
      const p = peek(playerId), top = unlocked(playerId);
      return RIVALS.map((r) => {
        const x = p.rivals[r.id] || {};
        return { id: r.id, level: r.level, locked: r.level > top, beaten: x.beaten === true, wins: x.wins || 0, losses: x.losses || 0, bestMargin: x.bestMargin ?? null, stars: x.stars || 0, last: x.last || null };
      });
    },
    // How the rival fared against this player last time: 'won' | 'lost' | null (never met).
    lastOf(playerId, rivalId) {
      const x = peek(playerId).rivals[rivalId];
      return x && x.last ? (x.last === 'won' ? 'lost' : 'won') : null;
    },
    /**
     * A finished match against a rival. r: { won, margin, holesLost, help }.
     * -> { firstWin, stars (of this result), best (stars kept), coins (the first win's, else 0),
     *      unlocked: the next rival's id when this win opened it, else null }
     */
    record(playerId, rivalId, r = {}) {
      const rival = rivalById(rivalId);
      if (!rival) return null;
      const p = of(playerId);
      const before = earned(playerId);
      const x = (p.rivals[rival.id] ||= { beaten: false, wins: 0, losses: 0, bestMargin: null, stars: 0, last: null, firstWinAt: null, at: null });
      const stars = starsFor(r);
      const firstWin = Boolean(r.won) && !x.beaten;
      if (r.won) { x.wins++; x.beaten = true; x.last = 'won'; if (firstWin) x.firstWinAt = now(); } else { x.losses++; x.last = 'lost'; }
      if (r.won && numOrNull(r.margin) != null) x.bestMargin = x.bestMargin == null ? +r.margin : Math.max(x.bestMargin, +r.margin);
      x.stars = Math.max(x.stars, stars);
      x.at = now();
      save();
      const after = earned(playerId);
      const next = after > before ? RIVALS.find((q) => q.level === after && q.level > rival.level) : null;
      return { firstWin, stars, best: x.stars, coins: firstWin ? rival.match.coins : 0, unlocked: next ? next.id : null };
    },
    forget(playerId) { if (data.players[String(playerId)]) { delete data.players[String(playerId)]; save(); } },
    // (for taking back the swing that decided a match: the store as it stood, put back)
    snapshot: () => JSON.parse(JSON.stringify(data)),
    restore(snap) { data = clean(snap); save(); },
  };
}

module.exports = { createRivalStore, starsFor };
