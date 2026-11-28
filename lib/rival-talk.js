'use strict';
// v5:rival What a rival says and how it looks, picked from what the game already knows
// about a shot and a match (docs/rival.md "Trash talk"). Pure: no I/O, no timers.
//
//   shotEvent(result, by)        a shot as one of the events of lib/rival-lines.js, read from
//                                the shot's own result and its arcade grade (no judgement of
//                                its own): 'water', 'duff', 'great', 'ownPoor' ... or null
//   matchEvents(prev, next, id)  what changed between two states of a match, as events:
//                                'intro', 'lastHole', 'leadChange', 'ahead', 'behind',
//                                'tricked', 'win', 'lose'
//   createTalk({ rival, ... })   the picker of one match: react(event) -> { event,
//                                expression, line: { id, text } | null }. It never says a
//                                line twice in a match, does not talk after every shot
//                                (more often at the moments that matter), and says nothing
//                                with TRASH TALK off (the face still reacts).

const { EVENTS } = require('./rival-lines');
const { linesOf, lineText } = require('./rivals');
const { seeded } = require('./rival-swing');

const SETTINGS = Object.freeze(['on', 'off']);
// How loud an event is: 'must' and 'big' are always said; 'small' needs one quiet shot
// since the last line and is said three times in four (RULE below).
const CLASS = Object.freeze({
  intro: 'must', rematchWon: 'must', rematchLost: 'must', win: 'must', lose: 'must', tricked: 'must', lastHole: 'must', leadChange: 'must',
  great: 'big', duff: 'big', water: 'big', ob: 'big', holed: 'big', missedShort: 'big', ownGreat: 'big', ownPoor: 'big', ahead: 'big', behind: 'big',
  good: 'small', poor: 'small', trees: 'small',
});
// v6: they talk more (the owner: "they hardly ever say anything"): a big moment is always
// answered, a small one after one quiet shot and three times in four.
const RULE = Object.freeze({ must: { quiet: 0, chance: 1 }, big: { quiet: 0, chance: 1 }, small: { quiet: 1, chance: 0.75 } });
// When an event's own lines are used up, the lines of a plainer one serve (never a repeat).
const FALLBACK = Object.freeze({ duff: 'poor', water: 'poor', ob: 'poor', trees: 'poor', missedShort: 'poor', holed: 'great', rematchWon: 'intro', rematchLost: 'intro' });
// The face that goes with an event (leadChange depends on who leads: see react()).
const FACE = Object.freeze({
  intro: 'smug', rematchWon: 'smug', rematchLost: 'sulk',
  great: 'shock', good: 'idle', poor: 'smug', duff: 'laugh', water: 'laugh', ob: 'laugh', trees: 'laugh', holed: 'shock', missedShort: 'laugh',
  ownGreat: 'smug', ownPoor: 'sulk', leadChange: 'shock', ahead: 'smug', behind: 'sulk', lastHole: 'focus', tricked: 'shock', win: 'laugh', lose: 'sulk',
});
const GREAT = new Set(['GREAT', 'PERFECT', 'JACKPOT']);
const BAD = new Set(['MISS', 'DISASTER']);
const SHORT_PUTT_FT = 10;

/**
 * A shot as an event. by: 'player' | 'rival' (whose ball it was).
 * Reads result.penalty / note / stray / sim and result.arcade (grade, tags, facts): the
 * grade the game gave, nothing judged again here. Null: nothing worth a word.
 */
function shotEvent(result, by = 'player') {
  if (!result) return null;
  const a = result.arcade || null;
  const tags = a && Array.isArray(a.tags) ? a.tags : [];
  const grade = a ? a.grade : null;
  const sim = result.sim || {};
  const wet = result.penalty > 0 && /water/i.test(result.note || '');
  const ob = result.penalty > 0 && !wet;
  if (by === 'rival') {
    if (wet || ob || BAD.has(grade)) return 'ownPoor';
    return GREAT.has(grade) ? 'ownGreat' : null;
  }
  if (wet || tags.includes('water')) return 'water';
  if (ob || tags.includes('ob')) return 'ob';
  if (sim.isPutt) {
    const fromFt = a && a.facts && Number.isFinite(a.facts.fromFt) ? a.facts.fromFt : null;
    const dropped = Array.isArray(sim.events) && sim.events.some((e) => e.type === 'holed' && !e.conceded);   // v6:holed (a given tap-in is no holed putt)
    if (dropped) return 'holed';
    if (fromFt !== null && fromFt <= SHORT_PUTT_FT) return 'missedShort';
    return BAD.has(grade) ? 'poor' : null;
  }
  if (result.stray || tags.includes('mishit') || tags.includes('chunk')) return 'duff';
  if (Array.isArray(sim.events) && sim.events.some((e) => e.type === 'tree') && !GREAT.has(grade) && grade !== 'GOOD') return 'trees';
  if (GREAT.has(grade)) return 'great';
  if (grade === 'GOOD') return 'good';
  return BAD.has(grade) ? 'poor' : null;
}

const holesOf = (s, id) => { const p = s && s.players.find((x) => x.id === id); return p ? p.holesWon || 0 : 0; };
// rival's holes minus the best of the others
function leadOf(s, rivalSeat) {
  if (!s) return 0;
  const others = s.players.filter((p) => p.id !== rivalSeat && !p.out);
  return holesOf(s, rivalSeat) - Math.max(0, ...others.map((p) => p.holesWon || 0));
}

/**
 * The events between two states of a match, for the rival in seat `rivalSeat`.
 * prev: the state before (null: the match has just begun). -> [{ event, leads? }], the
 * loudest first. 'intro' is the first stage's intro (the caller swaps it for a rematch line).
 */
function matchEvents(prev, next, rivalSeat) {
  const out = [];
  if (!next || !next.players.some((p) => p.id === rivalSeat)) return out;
  if (next.phase === 'done' && (!prev || prev.phase !== 'done')) {
    if (!next.aborted && next.winnerId) out.push({ event: next.winnerId === rivalSeat ? 'win' : 'lose' });
    return out;
  }
  // a trick cast on the rival since the last state
  const seen = prev ? Math.max(0, ...prev.events.map((e) => e.seq)) : 0;
  if (next.events.some((e) => e.seq > seen && e.type === 'trick-cast' && e.targetId === rivalSeat)) out.push({ event: 'tricked' });
  const intoIntro = next.phase === 'intro' && (!prev || prev.phase !== 'intro');
  if (intoIntro && next.stage && next.stage.kind !== 'tiebreak') {
    if (next.holesPlayed === 0 && next.holeNumber === 1) out.push({ event: 'intro' });
    else if (next.matchPoint || (next.maxHoles > 1 && next.holeNumber >= next.maxHoles)) out.push({ event: 'lastHole' });
  }
  // a hole has just been closed: who leads now
  if (prev && next.holeResults.length > prev.holeResults.length) {
    const was = leadOf(prev, rivalSeat), is = leadOf(next, rivalSeat);
    // (the leadChange lines are the rival's when the PLAYER goes in front; when the rival
    // itself takes the lead, or goes two up, it is 'ahead')
    if (is < 0 && was >= 0) out.push({ event: 'leadChange', leads: false });
    else if ((is > 0 && was <= 0) || (is >= 2 && was < 2)) out.push({ event: 'ahead' });
    else if (is <= -2 && was > -2) out.push({ event: 'behind' });
  }
  return out;
}

/**
 * The talk of one match.
 * @param {object} a  { rival (lib/rivals.js), seed, setting: 'on' | 'off',
 *                      last: 'won' | 'lost' | null (how the rival fared against this player last time) }
 */
function createTalk({ rival, seed = 1, setting = 'on', last = null } = {}) {
  const random = seeded(`${seed}:talk:${rival.id}`);
  const used = new Set();
  let quiet = 9;   // shots since the last line (a match opens with room to talk)
  let mode = SETTINGS.includes(setting) ? setting : 'on';

  const take = (event) => {
    for (let e = event; e; e = FALLBACK[e]) {
      const free = linesOf(rival.id, e).filter((id) => !used.has(id));
      if (free.length) return free[Math.min(free.length - 1, Math.floor(random() * free.length))];
    }
    return null;
  };

  return {
    get setting() { return mode; },
    set setting(v) { mode = SETTINGS.includes(v) ? v : mode; },
    get used() { return [...used]; },
    /**
     * React to an event. opts.leads: for 'leadChange', the rival now leads. opts.shot: the
     * event is a shot's (it counts toward the quiet between lines; a match event does not).
     * -> { event, expression, line: { id, text } | null }, or null for no event.
     */
    react(event, { leads = false, shot = false } = {}) {
      if (!event || !EVENTS.includes(event)) { if (shot) quiet++; return null; }
      let ev = event;
      if (ev === 'intro' && last === 'won') ev = 'rematchWon';
      if (ev === 'intro' && last === 'lost') ev = 'rematchLost';
      const expression = ev === 'leadChange' ? (leads ? 'smug' : 'shock') : FACE[ev];
      const rule = RULE[CLASS[ev] || 'small'];
      // the roll is drawn whether or not the line is said, so the setting never changes what comes next
      const roll = random();
      let line = null;
      if (quiet >= rule.quiet && roll < rule.chance) {
        const id = take(ev);
        if (id) { used.add(id); line = { id, text: lineText(id) }; }
      }
      // (a line about the match itself leaves room for one about the very next shot, if it is a loud one)
      if (line) quiet = CLASS[ev] === 'must' ? 1 : 0; else if (shot) quiet++;
      return { event: ev, expression, line: mode === 'off' ? null : line };
    },
  };
}

module.exports = { SETTINGS, CLASS, RULE, FALLBACK, FACE, SHORT_PUTT_FT, shotEvent, matchEvents, leadOf, createTalk };
