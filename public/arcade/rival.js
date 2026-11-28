// v5:rival The rivals on the page (docs/rival.md): the RIVALS ladder (a lobby of the match
// UI, as PARTY's is) and the rival box, bottom left of the play screen.
//
// RivalUI extends PartyUI and is the one match UI of the page (app.js). A match against a
// rival is a match of the match engine with a rival in a seat, so everything a match draws
// (the header, the stage card, the ticker, the menu, the winner screen) is the code it
// always was; a state without `vsRival` goes straight to PartyUI. What is added:
//
//   - the lobby kind 'rivals': twelve cards, the ones not reached yet shown locked; who is
//     playing, their HELP level, TRASH TALK on or off; PLAY starts the rival's own match
//     (POST /api/rival/start)
//   - the rival box: portrait (an image when its file exists, else a coloured badge with
//     the character's initial), name, level, what it is doing, a speech bubble. It is fed
//     the server's 'rival' event and the page's own "a ball is in the air / has stopped"
//     (public/arcade/rival-core.js boxReduce): a reaction never shows before its ball stops
//   - SKIP while the rival is up, and the note for a swing that was not counted
//   - a line's recording, when its file exists: once, through the announcer's own queue at a
//     lower priority, so the two never talk over each other: it waits for the announcer (a
//     line that would have to wait more than VOICE_WAIT_MS is dropped), and once it has
//     started the announcer waits for it to finish
//
// The pure parts are in rival-core.js (tested). Styles: rival.css (classes .rv-).

import { MatchUI } from './match.js';
const RIVAL_FREE_FALLBACK_MS = 6000;   // v6:golfer a rival whose turn banner never showed is let go after this
import { PartyUI } from './party.js';
import {
  createBox, boxReduce, boxView, voiceFor, nextChangeAt, portraitOf, ladderView, ladderCursor, VOICE_WAIT_MS,
} from './rival-core.js';

const LS_PLAYER = 'sim-clash.rival.player';
const COLS = 6;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shout = (s) => String(s ?? '').toUpperCase();
const HELP_WORDS = ['NO HELP · PLAYS IT STRAIGHT', 'EASY PUTTING · +1 POWER-UP · SWING HELP +20%', 'EASY PUTTING · +1 POWER-UP · FORWARD TEE · SWING HELP +35%', 'EASY PUTTING · +2 POWER-UPS · FORWARD TEE · SWING HELP +50%'];
const STAR_RULES = ['★ BEAT THEM', '★★ WIN BY TWO HOLES OR MORE', '★★★ WIN WITHOUT LOSING A HOLE, HELP OFF'];

if (typeof document !== 'undefined' && !document.querySelector('link[data-rv-css]')) {
  const link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = 'arcade/rival.css'; link.setAttribute('data-rv-css', '');
  document.head.appendChild(link);
}

// The portrait: the image of this expression when its file is on disk, else the badge.
function faceHtml(assets, r, expression) {
  const src = portraitOf(assets, r.id || r.rivalId, expression);
  return src
    ? `<img class="rv-img" src="${esc(src)}" alt="" draggable="false">`
    : `<span class="rv-badge" aria-hidden="true"><b>${esc(r.initial || (r.name || '?').charAt(0))}</b></span>`;
}

export class RivalUI extends PartyUI {
  constructor(o) {
    super(o);
    this.rv = { rivals: [], ladders: {}, help: {}, assets: { portraits: {}, voice: {} }, playerId: null, cursor: 0, busy: false, loaded: false };
    this.rvState = null;          // the server's 'rival' state
    this.trashTalk = 'on';
    this.box = createBox();
    this._rvNoteSeq = 0;
    this._rvKey = '';
    this._rvFreed = '';
    this.boxEl = Object.assign(document.createElement('div'), { className: 'rv-box hidden' });
    this.root.appendChild(this.boxEl);
    try { this.rv.playerId = localStorage.getItem(LS_PLAYER) || null; } catch (_) { /* private mode */ }
    this._loadRivals().catch(() => {});
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('resize', () => { this._rvKey = ''; this._paintBox(); });
    // the shot card changes height with what it shows (after a shot, never while a player is over the ball): the box keeps its place above it
    try {
      if (typeof document !== 'undefined' && typeof ResizeObserver === 'function') {
        this._rvWatch = new ResizeObserver(() => { if (this._rvKey) this._paintBox(); });
        this._rvWatched = new Set();
      }
    } catch (_) { /* placed at the next paint */ }
  }

  // ---------------------------------------------------------------- data
  async _loadRivals() {
    const out = await this.fetchJson('/api/rival');
    if (!out || out.ok === false) return;
    if (Array.isArray(out.rivals)) this.rv.rivals = out.rivals;
    if (out.ladders) this.rv.ladders = out.ladders;
    if (out.help) this.rv.help = out.help;
    if (out.assets) this.rv.assets = out.assets;
    this.rv.allOpen = out.allOpen === true;   // SIMCLASH_RIVALS=all on the server
    this.rv.loaded = true;
    if (out.rival) this.onRival(out.rival);
  }
  _rvPlayer() {
    const list = this.players || [];
    return list.find((p) => p.id === this.rv.playerId) || list.find((p) => p.id === this.pick.a) || list[0] || null;
  }
  _rvHelp(id) { return Math.max(0, Math.min(3, +this.rv.help[id] || 0)); }
  _rvCards() { const p = this._rvPlayer(); return ladderView(this.rv.rivals, p ? this.rv.ladders[p.id] : null); }

  // ---------------------------------------------------------------- a rival in a seat of a party
  // The PARTY lobby (party.js) offers, for slots 2 to 4, the rivals PLAYER 1 has opened on
  // their own ladder. Such a game is company: it pays nobody (server.js settleMatch) and the
  // ladder does not count it. null: not a rival, or not open to PLAYER 1.
  _partyRival(id) {
    const s = String(id || '');
    if (!s.startsWith('rival:')) return null;
    const r = this.rv.rivals.find((x) => x.seat === s || `rival:${x.id}` === s);
    const host = this.ppick && this.ppick.ids ? this.ppick.ids[0] : null;
    const rung = r && host ? (this.rv.ladders[host] || []).find((x) => x.id === r.id) : null;
    return r && rung && !rung.locked ? { id: s, name: r.short || r.name, rival: r } : null;
  }
  _partyRivalPicks(i, current) {
    const host = this.ppick && this.ppick.ids ? this.ppick.ids[0] : null;
    const open = (host ? this.rv.ladders[host] || [] : []).filter((x) => !x.locked).map((x) => this.rv.rivals.find((r) => r.id === x.id)).filter(Boolean);
    return open.map((r) => `<button type="button" class="mt-roster-b rv-seat-b ${`rival:${r.id}` === current ? 'on' : ''}" data-pt="pick" data-slot="${i}" data-id="rival:${esc(r.id)}" style="--c:${esc(r.color)}">${esc(shout(r.short || r.name))} · LV ${r.level}</button>`).join('');
  }
  async openPartyLobby() {
    this.audio?.stopClips?.();   // v6: a lobby is not play: no rival's line starts over it
    await this._loadRivals().catch(() => {});   // the ladders as they stand now
    return super.openPartyLobby();
  }

  // ---------------------------------------------------------------- the ladder
  async openRivalLobby() {
    this.audio?.stopClips?.();   // v6: a lobby is not play: no rival's line starts over it
    this.lobbyKind = 'rivals';
    await MatchUI.prototype.openLobby.call(this);   // the roster and the profiles, as any lobby
    await this._loadRivals().catch(() => {});
    if (!this._rvPlayer() && typeof this._ensurePlayer === 'function') { try { const p = await this._ensurePlayer('Player 1'); if (p) this.rv.playerId = p.id; await this._loadRivals(); } catch (_) { /* the screen says so */ } }
    this.rv.cursor = ladderCursor(this._rvCards());
    if (this.lobbyOpen && this.lobbyKind === 'rivals') this._renderLobby();
  }
  _renderLobby() {
    if (this.lobbyKind !== 'rivals') return super._renderLobby();
    const ui = this.lobbyUi;
    if (!ui.open || (this.match && this._screenKind && this._screenKind !== 'lobby')) return;
    const me = this._rvPlayer();
    const cards = this._rvCards();
    const cur = Math.max(0, Math.min(cards.length - 1, this.rv.cursor | 0));
    const sel = cards[cur] || null;
    const lv = me ? this._rvHelp(me.id) : 0;
    const done = cards.filter((c) => c.beaten).length;
    const card = (c, i) => `<button type="button" class="rv-card-b ${i === cur ? 'on' : ''} ${c.locked ? 'rv-locked' : ''} ${c.boss ? 'rv-boss' : ''} ${c.beaten ? 'rv-beaten' : ''} ${c.next ? 'rv-next' : ''}" data-rv="card" data-i="${i}" style="--c:${esc(c.color)}" aria-pressed="${i === cur}">
        <span class="rv-lv">${c.boss ? 'BOSS · ' : ''}LEVEL ${c.level}</span>
        <span class="rv-face rv-face-card">${c.locked ? '<span class="rv-badge rv-sil" aria-hidden="true"><b>?</b></span>' : faceHtml(this.rv.assets, c, c.beaten ? 'sulk' : 'idle')}</span>
        <b class="rv-nm" style="--n:${Math.max(6, (c.short || c.name).length)}">${esc(c.locked ? '???' : c.short)}</b>
        <span class="rv-tt">${esc(c.locked ? 'LOCKED' : c.title)}</span>
        <span class="rv-st">${c.locked ? '' : esc(c.starsText)}</span>
      </button>`;
    const detail = !sel ? '' : sel.locked
      ? `<div class="rv-detail rv-detail-locked"><span class="mt-x">LEVEL ${sel.level}${sel.boss ? ' · BOSS' : ''}</span><p>${esc(sel.teaser)}</p></div>`
      : `<div class="rv-detail" style="--c:${esc(sel.color)}">
          <div class="rv-detail-h"><span class="mt-x rv-detail-n">${esc(sel.name)}</span><em>${esc(sel.title)} · LEVEL ${sel.level}${sel.boss ? ' · BOSS' : ''}</em></div>
          <p class="rv-bio">${esc(sel.bio)}</p>
          <p class="rv-style">${esc(sel.style)}</p>
          <div class="rv-facts"><span>${esc(sel.format)}${sel.boss ? ' · FIRST TO 3' : ' · FIRST TO 2'}</span><span>${esc(sel.record)}</span><span>${sel.beaten ? 'BEATEN' : `FIRST WIN: ${sel.coins} COINS`}</span></div>
          <div class="rv-stars-rule">${STAR_RULES.map((t, i) => `<span class="${sel.stars > i ? 'on' : ''}">${t}</span>`).join('')}</div>
        </div>`;
    const html = `
      <div class="rv-lobby-bg"></div>
      <header class="mt-lobby-head rv-head">
        <div class="mt-logo"><span class="mt-x">RIVALS</span><em>ONE PLAYER · TWELVE RIVALS · ${done} OF ${cards.length} BEATEN${this.rv.allOpen ? ' · ALL OPEN FOR TESTING' : ''}</em></div>
        <button type="button" class="mt-x-btn" data-mt="close-lobby" aria-label="Close">×</button>
      </header>
      <div class="rv-top">
        <div class="rv-opt"><span>PLAYING AS</span><button type="button" class="mt-btn rv-who" data-rv="player" ${this.players.length > 1 ? '' : 'disabled'}><b>${esc(me ? shout(me.name) : 'NO PLAYER')}</b>${this.players.length > 1 ? '<kbd>P</kbd>' : ''}</button></div>
        <div class="rv-opt" title="${esc(HELP_WORDS[lv])}"><span>HELP <kbd>H</kbd></span><div class="mt-seg">${[0, 1, 2, 3].map((v) => `<button type="button" class="${v === lv ? 'on' : ''}" data-rv="help" data-val="${v}">${v ? v : 'OFF'}</button>`).join('')}</div><em class="rv-opt-t">${esc(HELP_WORDS[lv])}</em></div>
        <div class="rv-opt"><span>TRASH TALK <kbd>T</kbd></span><div class="mt-seg">${[['on', 'ON'], ['off', 'OFF']].map(([v, l]) => `<button type="button" class="${this.trashTalk === v ? 'on' : ''}" data-rv="talk" data-val="${v}">${l}</button>`).join('')}</div></div>
      </div>
      ${this.active ? this._lobbyLive() : ''}
      <div class="rv-ladder" style="--cols:${COLS}">${cards.map(card).join('') || '<p class="rv-none">LOADING THE LADDER…</p>'}</div>
      <footer class="rv-foot">
        ${detail}
        <div class="rv-go">
          ${ui.error ? `<p class="mt-error" role="alert">${esc(ui.error)}</p>` : ''}
          <button type="button" class="mt-btn mt-btn-go mt-start rv-play" data-rv="play" ${sel && !sel.locked && me && !this.active && !ui.busy ? '' : 'disabled'}>${ui.busy ? 'GET READY…' : this.active ? 'MATCH IN PLAY' : sel && sel.locked ? 'LOCKED' : sel && sel.beaten ? 'PLAY AGAIN' : 'PLAY'}</button>
        </div>
      </footer>`;
    this._show('lobby', html);
    this.screen.classList.add('rv-lobby');
    ui.fresh = false;
  }
  async _startRival() {
    const ui = this.lobbyUi;
    const me = this._rvPlayer();
    const sel = this._rvCards()[this.rv.cursor];
    if (ui.busy || !me || !sel || sel.locked) { this._cue('ui-error'); return; }
    this._cue('start-match');
    ui.busy = true; ui.error = '';
    this._renderLobby();
    const out = await this._post('/api/rival/start', { playerId: me.id, rivalId: sel.id, help: this._rvHelp(me.id) }, { lobby: true });
    ui.busy = false;
    if (out && out.rival) this.onRival(out.rival);
    if (out && out.match && (!this.match || this.match.id !== out.match.id)) this.onMatch(out.match);
    else if (this.lobbyOpen) { if (!out || !out.match) this._cue('ui-error'); this._renderLobby(); }
  }
  _rvMove(d) {
    const n = this._rvCards().length;
    if (!n) return;
    this.rv.cursor = Math.max(0, Math.min(n - 1, (this.rv.cursor | 0) + d));
    this._cue('ui-tick');
    this._renderLobby();
  }
  _rvCyclePlayer() {
    const list = this.players || [];
    if (list.length < 2) return;
    const me = this._rvPlayer();
    const next = list[(list.findIndex((p) => p.id === (me && me.id)) + 1) % list.length];
    this.rv.playerId = next.id;
    try { localStorage.setItem(LS_PLAYER, next.id); } catch (_) { /* private mode */ }
    this._cue('select-player');
    this.rv.cursor = ladderCursor(this._rvCards());
    this._renderLobby();
  }
  _rvSetHelp(v) {
    const me = this._rvPlayer();
    if (!me) return;
    const lv = Math.max(0, Math.min(3, +v || 0));
    this.rv.help = { ...this.rv.help, [me.id]: lv };
    this._cue(lv ? 'toggle-on' : 'toggle-off');
    this._post('/api/rival/help', { playerId: me.id, level: lv }, { quiet: true });
    this._renderLobby();
  }
  _rvSetTalk(v) {
    this.trashTalk = v === 'off' ? 'off' : 'on';
    this._cue(this.trashTalk === 'on' ? 'toggle-on' : 'toggle-off');
    this._post('/api/rival/setting', { trashTalk: this.trashTalk }, { quiet: true });
    if (this.lobbyOpen && this.lobbyKind === 'rivals') this._renderLobby();
    this._paintBox();
  }
  // The help a player last played with is the server's to remember (GET /api/match `help`).
  _savedHelp(h) {
    if (!h || typeof h !== 'object') return;
    this.rv.help = { ...this.rv.help, ...h };
    for (const p of this.players || []) {
      const v = Math.max(0, Math.min(3, +h[p.id] || 0));
      if (this.pick && this.pick.help) { if (v) this.pick.help[p.id] = v; else delete this.pick.help[p.id]; }
      if (this.ppick && this.ppick.help) { if (v) this.ppick.help[p.id] = v; else delete this.ppick.help[p.id]; }
    }
  }

  // ---------------------------------------------------------------- clicks and keys
  async _click(e) {
    const t = e.target;
    const b = t.closest ? t.closest('[data-rv]') : null;
    if (!b) {
      // a match against a rival goes back to the ladder, not to the versus lobby
      const nb = t.closest ? t.closest('[data-mt="new-match"]') : null;
      if (nb && this.match && this.match.vsRival) { this._cue('ui-confirm'); await this.abort(); this.onMatch(null); this.openRivalLobby(); return; }
      return super._click(e);
    }
    switch (b.dataset.rv) {
      case 'card': { const i = +b.dataset.i; if (i === this.rv.cursor) { this._startRival(); break; } this.rv.cursor = i; this._cue('ui-tick'); this._renderLobby(); break; }
      case 'play': this._startRival(); break;
      case 'player': this._rvCyclePlayer(); break;
      case 'help': this._rvSetHelp(b.dataset.val); break;
      case 'talk': this._rvSetTalk(b.dataset.val); break;
      case 'skip': this._skipRival(); break;
      case 'open': this._cue('ui-confirm'); this.openRivalLobby(); break;   // the versus lobby's 1 PLAYER button
      default: break;
    }
  }
  _key(e) {
    const k = String(e.key || '');
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target && e.target.closest && e.target.closest('input, textarea, select'));
    if (plain && this._screenKind === 'lobby' && this.lobbyKind === 'rivals' && this.lobbyOpen) {
      const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLS, ArrowDown: COLS }[k];
      if (move) { e.stopPropagation(); e.preventDefault(); this._rvMove(move); return; }
      if (k === 'Enter') { e.stopPropagation(); e.preventDefault(); if (!e.repeat) this._startRival(); return; }
      const low = k.toLowerCase();
      if (low === 'p') { e.stopPropagation(); this._rvCyclePlayer(); return; }
      if (low === 'h') { e.stopPropagation(); const me = this._rvPlayer(); if (me) this._rvSetHelp((this._rvHelp(me.id) + 1) % 4); return; }
      if (low === 't') { e.stopPropagation(); this._rvSetTalk(this.trashTalk === 'on' ? 'off' : 'on'); return; }
    }
    // the rival is up: Space or Enter skips the wait (never while a menu or a full screen has the keys)
    if (plain && !this._screenKind && !this.menuUi.open && this.box.turn && (k === ' ' || k === 'Enter')) {
      e.stopPropagation(); e.preventDefault();
      if (!e.repeat) this._skipRival();
      return;
    }
    return super._key(e);
  }
  _skipRival() { this._cue('ui-tick'); this._post('/api/rival/skip', {}, { quiet: true }); }

  // ---------------------------------------------------------------- the box
  // The server's 'rival' event (app.js hands it on): the session, the rival's turn, its reaction.
  onRival(st) {
    this.rvState = st || null;
    if (st && (st.trashTalk === 'on' || st.trashTalk === 'off')) this.trashTalk = st.trashTalk;
    this._step({ type: 'session', rival: st && st.session ? st.session.rival : this._seatRival() });
    if (st) {
      if (st.box) this._step({ type: 'box', box: st.box });
      this._step({ type: 'turn', turn: st.turn || null });
      if (st.ignored && st.ignored.seq > this._rvNoteSeq) { this._rvNoteSeq = st.ignored.seq; this._step({ type: 'note', text: 'YOUR SWING DID NOT COUNT · RIVAL\'S TURN' }); this._cue('ui-error'); }
    }
    this._paintResult();
    if (this.lobbyOpen && this.lobbyKind === 'rivals' && st && st.session && st.session.result) this._loadRivals().then(() => { if (this.lobbyOpen && this.lobbyKind === 'rivals') this._renderLobby(); }).catch(() => {});
  }
  // A ball is in the air / has stopped (app.js: the 'shot' handler and the shot's end).
  onShotStart() { this._step({ type: 'shot' }); }
  onBallStopped() { this._step({ type: 'stop' }); }
  // the rival of the match on screen, from the match itself (a page that joined late)
  _seatRival() {
    const m = this.match;
    const seat = m && m.vsRival ? m.players.find((p) => p.rival) : null;
    if (!seat) return null;
    const full = this.rv.rivals.find((r) => r.id === seat.rival.id);
    return full || { id: seat.rival.id, name: seat.rival.name, short: seat.name, level: seat.rival.level, title: seat.rival.title, color: seat.rival.color, initial: String(seat.name || '?').charAt(0) };
  }
  _step(ev) {
    const now = Date.now();
    this.box = boxReduce(this.box, ev, now);
    const v = voiceFor(this.box, { trashTalk: this.trashTalk });
    if (this.box.speak) {
      // through the announcer's own queue, below it: it never overlaps, and is never cut off mid-line
      if (v) { try { this.audio?.sayClip?.(v.url, { priority: 0, maxWaitMs: VOICE_WAIT_MS, onStart: () => this._step({ type: 'voiced' }) }); } catch (_) { /* text only */ } }
      this.box = boxReduce(this.box, { type: 'spoken' }, now);
    }
    this._paintBox();
    clearTimeout(this._rvTimer);
    const at = nextChangeAt(this.box);
    if (at !== null) this._rvTimer = setTimeout(() => this._step({ type: 'tick' }), Math.max(30, at - Date.now() + 15));
  }
  _paintBox() {
    const m = this.match;
    const on = Boolean(m && m.vsRival && this.box.rival && !(this.lobbyOpen && this._screenKind === 'lobby'));
    const el = this.boxEl;
    if (!on) { if (this._rvKey) { this._rvKey = ''; el.className = 'rv-box hidden'; el.innerHTML = ''; } return; }
    const v = boxView(this.box, { trashTalk: this.trashTalk });
    const face = faceHtml(this.rv.assets, this.box.rival, v.expression);
    this._placeBox();
    const key = JSON.stringify([v.rivalId, v.expression, v.bubble, v.status, v.ball, v.canSkip, face, this._screenKind || '', this._rvFit || '']);
    if (key !== this._rvKey) {
      this._rvKey = key;
      // v6: while it only watches (the player's own turn) the box is the face alone: its name and level are on the scoreboard
      const mini = !this._screenKind && !v.canSkip && v.status === 'WATCHING';
      el.className = `rv-box rv-e-${v.expression} ${v.boss ? 'rv-box-boss' : ''} ${this._screenKind ? `rv-over-screen rv-on-${this._screenKind}` : ''} ${this._rvFit || ''} ${mini ? 'rv-mini' : ''}`;   // v6.2 (which screen: rival.css places it clear of that screen's own corners)
      el.style.setProperty('--c', v.color || '#ffd21f');
      el.innerHTML = `
        ${v.bubble ? `<div class="rv-bubble" role="status" style="--n:${v.bubble.length}">${esc(v.bubble)}</div>` : ''}
        <div class="rv-plate">
          <div class="rv-face rv-face-box">${face}</div>
          <div class="rv-id"><b style="--n:${Math.max(6, v.name.length)}">${esc(shout(v.name))}</b><span>LEVEL ${v.level}${v.boss ? ' · BOSS' : ''}</span><em class="rv-status">${esc(v.status)}${v.ball ? ` · ${esc(shout(v.ball))} BALL` : ''}</em>
            ${v.canSkip ? '<button type="button" class="rv-skip" data-rv="skip">SKIP <kbd>SPACE</kbd></button>' : ''}</div>
        </div>`;
    }
    // the one-shot animation of a new reaction (never a loop)
    if (v.animSeq !== this._rvAnimSeq) {
      this._rvAnimSeq = v.animSeq;
      const f = el.querySelector('.rv-face-box');
      if (f && v.anim && !this.reduced) { f.classList.remove('rv-nod', 'rv-bounce', 'rv-jolt', 'rv-droop', 'rv-lean'); void f.offsetWidth; f.classList.add(v.anim); }
    }
  }
  // Where the box goes: directly above whatever stands highest in the HUD's left column (the
  // shot card, and the drop prompt when it is up: they and the club dock keep the corner and
  // are needed for the shot). Measured, because that column is laid out in pixels and its
  // heights follow what they show; and measured against the box's own frame, which is not
  // always the window (v6: it sat 60 px low, over the card). With little room between the
  // column and what is above it (VIEW FROM ABOVE) the plate is the small one.
  _placeBox() {
    if (typeof document === 'undefined' || typeof innerHeight !== 'number') return;
    // (each is watched from the first time it is found: the drop prompt comes and goes above the card)
    const rect = (sel) => {
      const e = document.querySelector(sel);
      if (!e) return null;
      if (this._rvWatch && !this._rvWatched.has(e)) { this._rvWatched.add(e); try { this._rvWatch.observe(e); } catch (_) { /* placed at the next paint */ } }
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    const column = ['#shot-card', '.arc-drop'].map(rect).filter((r) => r && r.left < innerWidth * 0.3);
    const card = column.length ? column.reduce((a, b) => (b.top < a.top ? b : a)) : rect('#bottombar');
    const above = rect('#so-above');
    const top = card ? card.top : innerHeight - 110;
    const room = top - 10 - (above ? above.bottom + 8 : 120);
    const u = Math.max(6, Math.min(innerWidth / 100, innerHeight * 1.7778 / 100));
    const frame = this.boxEl.offsetParent && typeof this.boxEl.offsetParent.getBoundingClientRect === 'function' ? this.boxEl.offsetParent.getBoundingClientRect() : null;
    const floor = frame && frame.height > 0 ? frame.bottom : innerHeight;
    // the frame is drawn scaled to the window (its own pixels are not the screen's)
    const scale = frame && frame.height > 0 && this.boxEl.offsetParent.clientHeight > 0 ? frame.height / this.boxEl.offsetParent.clientHeight : 1;
    this.boxEl.style.setProperty('--rv-bottom', `${Math.max(8, Math.round((floor - top) / scale + 10))}px`);
    this._rvFit = room < u * 7 ? 'rv-compact' : '';   // v6: the bubble is always beside the plate
  }
  // The winner screen of a match against a rival: what the ladder made of it, in place of the loot.
  _paintResult() {
    const m = this.match;
    if (!m || !m.vsRival || m.party || m.phase !== 'done' || this._screenKind !== 'winner') return;   // (a party with a rival in it keeps its own winner screen)
    const res = this.rvState && this.rvState.session && this.rvState.session.matchId === m.id ? this.rvState.session.result : null;
    const loot = this.screen.querySelector('.mt-loot');
    const nb = this.screen.querySelector('[data-mt="new-match"]');
    if (nb) nb.textContent = 'BACK TO RIVALS';
    if (!loot || !res) { if (loot) loot.innerHTML = ''; return; }
    const next = res.unlocked ? this.rv.rivals.find((r) => r.id === res.unlocked) : null;
    loot.classList.add('rv-loot');
    loot.innerHTML = res.won
      ? `<div class="mt-loot-i rv-loot-stars" style="--d:.4s"><b>${'★'.repeat(res.stars)}${'☆'.repeat(3 - res.stars)}</b><span>${res.stars === 3 ? 'A CLEAN SWEEP, NO HELP' : res.stars === 2 ? 'WON BY TWO OR MORE' : 'RIVAL BEATEN'}</span></div>
         ${res.coins ? `<div class="mt-loot-i mt-loot-coin" style="--d:.5s"><b>+${res.coins}</b><i class="mt-coin-ico"></i><span>FIRST WIN</span></div>` : ''}
         ${next ? `<div class="mt-loot-i rv-loot-next" style="--d:.6s"><b>LEVEL ${next.level} UNLOCKED</b><span>${esc(shout(next.name))} IS WAITING</span></div>` : ''}`
      : '<div class="mt-loot-i rv-loot-lost" style="--d:.4s"><b>NO STARS</b><span>BEAT THEM TO MOVE UP THE LADDER</span></div>';
  }
  _done(m, prev) {
    super._done(m, prev);
    this._paintResult();
    this._loadRivals().catch(() => {});   // the ladder as it stands now, for the way back
  }

  // ---------------------------------------------------------------- data in
  onMatch(state) {
    super.onMatch(state);
    const m = this.match;
    // v6: play has gone (the match ended, was aborted or left): the rival's waiting and playing lines go with it
    const inPlay = Boolean(m && m.vsRival && m.phase !== 'done');
    if (this._rvInPlay && !inPlay) this.audio?.stopClips?.();
    this._rvInPlay = inPlay;
    this.root.classList.toggle('rv-live', Boolean(m && m.vsRival));
    if (typeof document !== 'undefined') document.documentElement.classList.toggle('rv-on', Boolean(m && m.vsRival && m.phase !== 'done'));
    this._step({ type: 'session', rival: this.rvState && this.rvState.session ? this.rvState.session.rival : this._seatRival() });
    // the page has the rival's ball on screen: its turn need not wait any longer for this page
    if (m && m.vsRival && (m.phase === 'play' || m.phase === 'tiebreak')) {
      const up = m.players.find((p) => p.id === m.currentPlayerId);
      const key = `${m.id}|${m.seq}`;
      // v6:golfer ... once its turn banner has gone (_turnBannerGone): a swing behind the banner is
      // a swing nobody saw. Without a banner (a page that joined mid-turn) it is let go after a
      // moment anyway.
      if (up && up.rival && key !== this._rvFreed) {
        this._rvFreed = key; this._rvFreeDue = key;
        clearTimeout(this._rvFreeTimer);
        this._rvFreeTimer = setTimeout(() => this._freeRival(key), RIVAL_FREE_FALLBACK_MS);
      }
    }
    this._paintResult();
  }
  _turnBannerGone(m, up) { if (up && up.rival) this._freeRival(this._rvFreeDue); }
  _freeRival(key) {
    if (!key || this._rvFreeDue !== key) return;
    this._rvFreeDue = '';
    clearTimeout(this._rvFreeTimer);
    this._post('/api/rival/free', {}, { quiet: true });
  }
  _sync() { super._sync(); if (this.boxEl) this._paintBox(); }
}

export default RivalUI;
