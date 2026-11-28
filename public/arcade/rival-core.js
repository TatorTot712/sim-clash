// v5:rival The rivals on the page, the parts with no DOM in them (docs/rival.md): the rival
// box as a state machine, the ladder as the RIVALS screen draws it, which recording a line
// plays. Unit tested (test/rival-ui.test.mjs); public/arcade/rival.js draws from it.
//
// THE BOX. Bottom left of the play screen: the rival's portrait, name and level, and a
// speech bubble. It watches the player's swing and reacts when the shot's result is known;
// on its own turn it concentrates, then reacts to its own shot.
//
//   - A reaction the server sends with a shot (hold: 'shot') waits for that ball to stop:
//     the box never gives a result away while the ball is in the air.
//   - A reaction is one short, one-shot animation (REACT_MS), then the face goes back to
//     rest. A line stays up BUBBLE_MS and is then taken down, once.
//   - After that nothing in the box changes until the next shot or the next turn: no idle
//     loop, nothing that moves while a player is over the ball (nextChangeAt() is null).

export const EXPRESSIONS = Object.freeze(['idle', 'smug', 'laugh', 'shock', 'sulk', 'focus']);
export const REACT_MS = 2600;       // a reaction's face
export const BUBBLE_MS = 6500;      // a line on screen
export const NOTE_MS = 4000;        // "YOUR SWING DID NOT COUNT"
export const HELD_GRACE_MS = 1500;  // a reaction held for a shot the page never sees start is shown after this
export const HELD_LIMIT_MS = 20000; // a held reaction whose ball never reports a stop is shown anyway
export const VOICE_WAIT_MS = 6000;  // a rival's recording waits this long for the announcer, then is dropped (v6: 2.5 s lost most of them to the shot callouts)
export const VOICED_MS = 4800;      // v6: a bubble stays up at least this long from the moment its recording is heard

// The one-shot animation of an expression (a CSS class of rival.css), or '' for none.
export const ANIM = Object.freeze({ idle: '', smug: 'rv-nod', laugh: 'rv-bounce', shock: 'rv-jolt', sulk: 'rv-droop', focus: 'rv-lean' });

export function createBox() {
  return {
    rival: null,          // { id, name, short, level, title, color, emoji, initial, boss } while a match against one is on
    expression: 'idle', anim: '', animSeq: 0,
    line: null,           // { id, text, voice } while a bubble is up
    seq: 0,               // the newest reaction applied
    held: null,           // a reaction waiting for the ball to stop: { box, since }
    flying: false,        // a ball is in the air
    turn: null,           // the rival's own turn: { phase: 'wait' | 'think' | 'lineup', text, ball }
    note: null,           // { text } a swing that did not count
    faceUntil: null, lineUntil: null, noteUntil: null,
    speak: null,          // { seq, url } a recording to play once (the page clears it when it has)
  };
}

const rest = (s) => (s.turn && (s.turn.phase === 'think' || s.turn.phase === 'lineup') ? 'focus' : 'idle');

function apply(s, box, now) {
  const next = { ...s, seq: box.seq, held: null };
  next.expression = EXPRESSIONS.includes(box.expression) ? box.expression : 'idle';
  next.anim = ANIM[next.expression] || '';
  next.animSeq = s.animSeq + 1;
  next.faceUntil = now + REACT_MS;
  if (box.line && box.line.text) {
    next.line = { id: box.line.id, text: box.line.text, voice: box.line.voice || null };
    next.lineUntil = now + BUBBLE_MS;
    next.speak = box.line.voice ? { seq: box.seq, url: box.line.voice } : null;
  } else if (box.line === null && box.event) {
    // a reaction with no words leaves a line that is still up alone (it runs out by itself)
  }
  return next;
}

/**
 * One step of the box. Events:
 *   { type: 'session', rival }   a match against a rival is on (rival: null: it is over)
 *   { type: 'box', box }         the server's reaction { seq, expression, line, hold: 'now' | 'shot' }
 *   { type: 'shot' }             a ball is in the air        { type: 'stop' }  it has stopped
 *   { type: 'turn', turn }       the rival's own turn (null: not its turn)
 *   { type: 'note', text }       a note under the name (a swing that did not count)
 *   { type: 'spoken' }           the page has played (or dropped) the recording
 *   { type: 'voiced' }           the recording is being heard now (it may have waited for the announcer)
 *   { type: 'tick' }             time passed
 */
export function boxReduce(s, ev, now = 0) {
  switch (ev.type) {
    case 'session': {
      if (!ev.rival) return createBox();
      if (s.rival && s.rival.id === ev.rival.id) return s;
      return { ...createBox(), rival: { ...ev.rival } };
    }
    case 'box': {
      const box = ev.box;
      if (!box || !s.rival || !(box.seq > s.seq) || (s.held && s.held.box.seq >= box.seq)) return s;
      if (box.hold === 'shot' || s.flying) return { ...s, held: { box, since: now } };
      return apply(s, box, now);
    }
    case 'shot': return { ...s, flying: true, note: null, noteUntil: null };
    case 'stop': {
      const next = { ...s, flying: false };
      return next.held ? apply(next, next.held.box, now) : next;
    }
    case 'turn': {
      const turn = ev.turn ? { phase: ev.turn.phase, text: ev.turn.text || null, ball: ev.turn.ball || null } : null;
      const next = { ...s, turn };
      // concentrating is where the face rests on the rival's turn: no reaction is cut short for it
      if (!s.faceUntil) { const e = rest(next); if (e !== s.expression) { next.expression = e; next.anim = ANIM[e] || ''; next.animSeq = s.animSeq + (next.anim ? 1 : 0); } }
      return next;
    }
    case 'note': return { ...s, note: { text: String(ev.text || '') }, noteUntil: now + NOTE_MS };
    case 'spoken': return s.speak ? { ...s, speak: null } : s;
    case 'voiced': return s.line && s.lineUntil !== null ? { ...s, lineUntil: Math.max(s.lineUntil, now + VOICED_MS) } : s;
    case 'tick': {
      let next = s;
      // (a held reaction is let go by 'stop'; these two are for a ball the page never saw fly, or never saw stop)
      if (s.held && !s.flying && now - s.held.since >= HELD_GRACE_MS) next = apply(next, s.held.box, now);
      else if (s.held && now - s.held.since >= HELD_LIMIT_MS) next = apply({ ...next, flying: false }, s.held.box, now);
      if (next.faceUntil !== null && now >= next.faceUntil) { next = { ...next, faceUntil: null, expression: rest(next), anim: '' }; }
      if (next.lineUntil !== null && now >= next.lineUntil) next = { ...next, lineUntil: null, line: null, speak: null };
      if (next.noteUntil !== null && now >= next.noteUntil) next = { ...next, noteUntil: null, note: null };
      return next;
    }
    default: return s;
  }
}

// When the box will next change by itself (ms), or null: nothing is scheduled. Null while a
// player is over the ball, once the last reaction has run out.
export function nextChangeAt(s) {
  const t = [s.faceUntil, s.lineUntil, s.noteUntil, s.held && !s.flying ? s.held.since + HELD_GRACE_MS : null, s.held && s.flying ? s.held.since + HELD_LIMIT_MS : null].filter((v) => v !== null && v !== undefined);
  return t.length ? Math.min(...t) : null;
}

// What the box shows, as plain data for the page (and the tests).
export function boxView(s, { trashTalk = 'on' } = {}) {
  if (!s.rival) return null;
  const busy = s.turn && s.turn.phase;
  return {
    rivalId: s.rival.id, name: s.rival.short || s.rival.name, level: s.rival.level, boss: !!s.rival.boss, color: s.rival.color,
    expression: s.expression, anim: s.anim, animSeq: s.animSeq,
    bubble: trashTalk === 'off' || !s.line ? null : s.line.text,
    status: s.note ? s.note.text : busy === 'think' ? 'THINKING' : busy === 'lineup' ? (s.turn.text ? `LINING UP · ${s.turn.text}` : 'LINING UP') : busy === 'wait' ? 'UP NEXT' : 'WATCHING',
    ball: busy === 'lineup' ? s.turn.ball : null,
    canSkip: Boolean(busy),
  };
}

// The recording to play for the bubble that has just gone up, or null: none when TRASH TALK
// is off, none without a file, each one once.
export function voiceFor(s, { trashTalk = 'on' } = {}) {
  return trashTalk !== 'off' && s.speak && s.speak.url ? s.speak : null;
}

// The portrait of an expression: its image when the file is on disk (the server lists
// them), else null: the page draws the badge.
export function portraitOf(assets, rivalId, expression) {
  const have = assets && assets.portraits && assets.portraits[rivalId];
  if (!Array.isArray(have)) return null;
  const e = have.includes(expression) ? expression : have.includes('idle') ? 'idle' : null;
  return e ? `/arcade/rivals/${rivalId}/${e}.webp` : null;
}

// ---------- the ladder (the RIVALS screen) ----------
export const starsText = (n) => '★'.repeat(Math.max(0, Math.min(3, n | 0))) + '☆'.repeat(3 - Math.max(0, Math.min(3, n | 0)));
export const formatWords = (format) => (format === 'bo5' ? 'BEST OF 5' : format === 'bo3' ? 'BEST OF 3' : format === 'quick' ? 'ONE HOLE' : String(format || '').toUpperCase());

/**
 * The twelve cards. rivals: GET /api/rival `rivals`; ladder: that player's (`ladders[id]`).
 * A rival that is not reached yet shows its level and nothing else of it.
 */
export function ladderView(rivals = [], ladder = []) {
  const by = new Map((ladder || []).map((x) => [x.id, x]));
  const open = (ladder || []).filter((x) => !x.locked).length || 1;
  return rivals.map((r) => {
    const x = by.get(r.id) || { locked: r.level > 1, beaten: false, stars: 0, wins: 0, losses: 0, bestMargin: null };
    if (x.locked) {
      return { id: r.id, level: r.level, boss: !!r.boss, locked: true, name: '???', title: r.boss ? 'BOSS' : 'LOCKED', color: '#3a4250', teaser: `BEAT LEVEL ${r.level - 1} TO MEET ${r.boss ? 'THE BOSS' : 'THIS RIVAL'}`, stars: 0 };
    }
    return {
      id: r.id, level: r.level, boss: !!r.boss, locked: false, name: r.name.toUpperCase(), short: (r.short || r.name).toUpperCase(), title: r.title, color: r.color,
      emoji: r.emoji, initial: r.initial, bio: r.bio, style: r.style, format: formatWords(r.format), coins: r.coins, stages: r.stages || [],
      beaten: !!x.beaten, stars: x.stars || 0, starsText: starsText(x.stars || 0),
      record: x.wins || x.losses ? `${x.wins} WON · ${x.losses} LOST${x.bestMargin != null ? ` · BEST +${x.bestMargin}` : ''}` : 'NOT PLAYED YET',
      next: !x.beaten && r.level === open,
    };
  });
}
// Where the cursor starts: the first rival not beaten yet (the next rung), else the last.
export function ladderCursor(cards) {
  const i = cards.findIndex((c) => !c.locked && !c.beaten);
  return i >= 0 ? i : Math.max(0, cards.filter((c) => !c.locked).length - 1);
}
