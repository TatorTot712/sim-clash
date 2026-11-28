// v5:rival The rivals on the page, the parts with no DOM (public/arcade/rival-core.js): the
// rival box as a state machine, the ladder as the RIVALS screen draws it, the portraits and
// the voice. And the announcer's queue (public/arcade/voice/queue.js) playing a rival's
// recording below the announcer: never over it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBox, boxReduce, boxView, voiceFor, nextChangeAt, portraitOf, ladderView, ladderCursor, starsText, formatWords,
  EXPRESSIONS, ANIM, REACT_MS, BUBBLE_MS, NOTE_MS, HELD_GRACE_MS, HELD_LIMIT_MS, VOICE_WAIT_MS,
} from '../public/arcade/rival-core.js';
import { VoiceQueue, normaliseLine } from '../public/arcade/voice/queue.js';
import { mainItems } from '../public/arcade/shell-core.js';

const RIVAL = { id: 'sly', name: 'Sly Finnegan', short: 'Sly Finnegan', level: 8, boss: true, title: 'THE HUSTLER', color: '#8e44d6', initial: 'S' };
const start = (t = 0) => boxReduce(createBox(), { type: 'session', rival: RIVAL }, t);
const box = (seq, o = {}) => ({ type: 'box', box: { seq, rivalId: 'sly', event: 'duff', expression: 'laugh', line: { id: `sly.duff.${seq}`, text: `line ${seq}`, voice: null }, hold: 'shot', ...o } });
const run = (s, steps) => steps.reduce((acc, [ev, t]) => boxReduce(acc, ev, t), s);

test('the box: nothing without a rival; a rival in the seat shows, watching', () => {
  assert.equal(boxView(createBox()), null);
  const s = start();
  assert.deepEqual(boxView(s), { rivalId: 'sly', name: 'Sly Finnegan', level: 8, boss: true, color: '#8e44d6', expression: 'idle', anim: '', animSeq: 0, bubble: null, status: 'WATCHING', ball: null, canSkip: false });
  assert.equal(nextChangeAt(s), null);
  assert.equal(boxReduce(s, { type: 'session', rival: RIVAL }, 5), s, 'the same rival again: nothing changes');
  assert.equal(boxView(boxReduce(s, { type: 'session', rival: null }, 5)), null);
  assert.deepEqual(Object.keys(ANIM).sort(), [...EXPRESSIONS].sort());
});

test('a reaction waits for its ball to stop: the box never gives a result away while the ball is in the air', () => {
  let s = start();
  s = boxReduce(s, box(1), 1000);              // the server's reaction arrives with the shot ...
  assert.deepEqual([boxView(s).expression, boxView(s).bubble], ['idle', null], '... and is held');
  s = boxReduce(s, { type: 'shot' }, 1010);    // the ball is in the air
  s = boxReduce(s, { type: 'tick' }, 5000);
  assert.deepEqual([boxView(s).expression, boxView(s).bubble], ['idle', null], 'still held, however long the flight');
  s = boxReduce(s, { type: 'stop' }, 7000);    // it has stopped: now
  assert.deepEqual([boxView(s).expression, boxView(s).bubble, boxView(s).anim, boxView(s).animSeq], ['laugh', 'line 1', 'rv-bounce', 1]);
  // a line about the match itself that arrives while that ball flies waits too, and the newest one wins
  s = run(start(), [[box(1), 0], [{ type: 'shot' }, 10], [box(2, { hold: 'now', event: 'lose', expression: 'sulk' }), 20], [{ type: 'stop' }, 6000]]);
  assert.deepEqual([boxView(s).expression, boxView(s).bubble], ['sulk', 'line 2']);
  // an older reaction never replaces a newer one
  assert.equal(boxReduce(s, box(1), 6100), s);
  // a line that is for now, with no ball in the air (the intro): at once
  s = boxReduce(start(), box(1, { hold: 'now', event: 'intro', expression: 'smug' }), 50);
  assert.deepEqual([boxView(s).expression, boxView(s).bubble], ['smug', 'line 1']);
  // a page that never sees the shot start (it joined late) shows a held reaction after a moment, not never
  s = boxReduce(start(), box(3), 0);
  assert.equal(boxView(boxReduce(s, { type: 'tick' }, HELD_GRACE_MS - 1)).bubble, null);
  assert.equal(boxView(boxReduce(s, { type: 'tick' }, HELD_GRACE_MS)).bubble, 'line 3');
  // ... and one that never sees it stop
  s = run(start(), [[box(4), 0], [{ type: 'shot' }, 5]]);
  assert.equal(boxView(boxReduce(s, { type: 'tick' }, HELD_LIMIT_MS - 1)).bubble, null);
  assert.equal(boxView(boxReduce(s, { type: 'tick' }, HELD_LIMIT_MS)).bubble, 'line 4');
});

test('one short reaction, then the box is still: nothing moves while a player is over the ball', () => {
  let s = run(start(), [[box(1), 0], [{ type: 'shot' }, 5], [{ type: 'stop' }, 4000]]);
  assert.equal(nextChangeAt(s), 4000 + REACT_MS, 'the face goes back to rest once');
  s = boxReduce(s, { type: 'tick' }, 4000 + REACT_MS - 1);
  assert.equal(boxView(s).expression, 'laugh');
  s = boxReduce(s, { type: 'tick' }, 4000 + REACT_MS);
  assert.deepEqual([boxView(s).expression, boxView(s).anim, boxView(s).bubble], ['idle', '', 'line 1'], 'the face rests, the words stay a little longer');
  assert.equal(nextChangeAt(s), 4000 + BUBBLE_MS);
  s = boxReduce(s, { type: 'tick' }, 4000 + BUBBLE_MS);
  assert.equal(boxView(s).bubble, null);
  // from here on, for as long as the player takes over the ball: no change is scheduled, and time alone changes nothing
  assert.equal(nextChangeAt(s), null);
  const view = JSON.stringify(boxView(s));
  for (const t of [20000, 60000, 600000]) { s = boxReduce(s, { type: 'tick' }, t); assert.equal(JSON.stringify(boxView(s)), view); assert.equal(nextChangeAt(s), null); }
  assert.ok(REACT_MS <= 3000 && BUBBLE_MS <= 8000, 'a reaction is short');
  // every animation is one-shot: it is named once per reaction (animSeq), never again by a tick
  let a = run(start(), [[box(1), 0], [{ type: 'stop' }, 10]]);
  const seq = boxView(a).animSeq;
  a = boxReduce(a, { type: 'tick' }, 500);
  assert.equal(boxView(a).animSeq, seq);
  // a reaction with no words (the rate limit, TRASH TALK off on the server): the face only
  const quiet = run(start(), [[box(1, { line: null }), 0], [{ type: 'stop' }, 10]]);
  assert.deepEqual([boxView(quiet).expression, boxView(quiet).bubble], ['laugh', null]);
});

test('its own turn: up next, thinking, lining up (concentrating), then the reaction to its own shot', () => {
  let s = start();
  s = boxReduce(s, { type: 'turn', turn: { phase: 'wait' } }, 0);
  assert.deepEqual([boxView(s).status, boxView(s).expression, boxView(s).canSkip], ['UP NEXT', 'idle', true]);
  s = boxReduce(s, { type: 'turn', turn: { phase: 'think' } }, 1200);
  assert.deepEqual([boxView(s).status, boxView(s).expression, boxView(s).anim], ['THINKING', 'focus', 'rv-lean']);
  s = boxReduce(s, { type: 'turn', turn: { phase: 'lineup', text: '7 IRON · AIMING 6° LEFT', ball: 'sticky' } }, 1900);
  assert.deepEqual([boxView(s).status, boxView(s).ball, boxView(s).expression], ['LINING UP · 7 IRON · AIMING 6° LEFT', 'sticky', 'focus']);
  // it swings: the turn is over, its reaction is held for its own ball like any other
  s = run(s, [[box(1, { event: 'ownGreat', expression: 'smug' }), 4500], [{ type: 'shot' }, 4510], [{ type: 'turn', turn: null }, 4520]]);
  assert.deepEqual([boxView(s).status, boxView(s).canSkip, boxView(s).bubble], ['WATCHING', false, null]);
  s = boxReduce(s, { type: 'stop' }, 9000);
  assert.deepEqual([boxView(s).expression, boxView(s).bubble], ['smug', 'line 1']);
  // a reaction that is still showing is not cut short by the next turn beginning
  s = boxReduce(s, { type: 'turn', turn: { phase: 'think' } }, 9100);
  assert.equal(boxView(s).expression, 'smug');
  s = boxReduce(s, { type: 'tick' }, 9000 + REACT_MS);
  assert.equal(boxView(s).expression, 'focus', 'then it rests where its turn puts it');
});

test('a swing that did not count is said, briefly; TRASH TALK off hides the words and keeps the box', () => {
  let s = boxReduce(start(), { type: 'note', text: 'YOUR SWING DID NOT COUNT · RIVAL\'S TURN' }, 100);
  assert.equal(boxView(s).status, 'YOUR SWING DID NOT COUNT · RIVAL\'S TURN');
  assert.equal(nextChangeAt(s), 100 + NOTE_MS);
  s = boxReduce(s, { type: 'tick' }, 100 + NOTE_MS);
  assert.equal(boxView(s).status, 'WATCHING');
  const said = run(start(), [[box(1, { hold: 'now' }), 0]]);
  const off = boxView(said, { trashTalk: 'off' });
  assert.deepEqual([off.bubble, off.expression, off.name], [null, 'laugh', 'Sly Finnegan'], 'the face still reacts');
  assert.equal(boxView(said, { trashTalk: 'on' }).bubble, 'line 1');
});

test('a line\'s recording: only when its file exists, once, and never with TRASH TALK off', () => {
  const url = '/arcade/rivals/sly/voice/sly.duff.1.mp3';
  let s = boxReduce(start(), box(1, { hold: 'now', line: { id: 'sly.duff.1', text: 'Did I put you off?', voice: url } }), 0);
  assert.deepEqual(voiceFor(s), { seq: 1, url });
  assert.equal(voiceFor(s, { trashTalk: 'off' }), null);
  s = boxReduce(s, { type: 'spoken' }, 1);
  assert.equal(voiceFor(s), null, 'once: a redraw does not play it again');
  s = boxReduce(s, { type: 'tick' }, 500);
  assert.equal(voiceFor(s), null);
  // no file for the line: text only, exactly as with no recordings at all
  const silent = boxReduce(start(), box(2, { hold: 'now' }), 0);
  assert.equal(voiceFor(silent), null);
  assert.equal(boxView(silent).bubble, 'line 2');
  // a held line speaks when it is shown, not when it arrives
  let held = boxReduce(start(), box(3, { line: { id: 'sly.duff.2', text: 'x', voice: url } }), 0);
  assert.equal(voiceFor(held), null);
  held = boxReduce(held, { type: 'stop' }, 4000);
  assert.deepEqual(voiceFor(held), { seq: 3, url });
});

test('a rival never talks over the announcer: its recording waits below it, is dropped when the wait is too long, and is cut when the announcer speaks', async () => {
  assert.deepEqual(normaliseLine({ clip: '/arcade/rivals/sly/voice/sly.duff.1.mp3' }), [{ kind: 'clip', url: '/arcade/rivals/sly/voice/sly.duff.1.mp3' }]);
  assert.deepEqual(normaliseLine('m-youre-up'), [{ kind: 'line', id: 'm-youre-up' }], 'the announcer\'s lines are what they were');
  let now = 0;
  const timers = [];
  const playing = [];   // what is sounding: { what, done, stopped }
  const log = [];
  const q = new VoiceQueue({
    load: async (item) => (item.kind === 'clip' ? `rival:${item.url.split('/').pop()}` : `announcer:${item.id}`),
    play: (clip, done) => { const p = { what: clip, done, stopped: false }; playing.push(p); log.push(`start ${clip}`); return () => { p.stopped = true; log.push(`cut ${clip}`); }; },
    now: () => now,
    setTimer: (fn, ms) => { const t = { fn, at: now + ms }; timers.push(t); return t; },
    clearTimer: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
  });
  const settle = () => new Promise((r) => setImmediate(r));
  const sounding = () => playing.filter((p) => !p.stopped && !p.over);
  const finish = async (p) => { p.over = true; p.done(); await settle(); for (const t of timers.splice(0)) { now = Math.max(now, t.at); t.fn(); } await settle(); };

  // the announcer is speaking: the rival's line waits, and plays after it, never with it
  q.say('m-for-the-win', { priority: 1 });
  await settle();
  const RIVAL = { priority: 0, gapMs: 0, maxWaitMs: VOICE_WAIT_MS, hold: true };   // what ArcadeAudio.sayClip passes
  q.say({ clip: '/arcade/rivals/sly/voice/sly.duff.1.mp3' }, RIVAL);
  await settle();
  assert.deepEqual(sounding().map((p) => p.what), ['announcer:m-for-the-win'], 'one voice at a time');
  now = 1200;
  await finish(sounding()[0]);
  assert.deepEqual(sounding().map((p) => p.what), ['rival:sly.duff.1.mp3'], 'the rival speaks once the announcer has finished');
  // the announcer speaks while the rival is talking: the rival finishes its line, then the
  // announcer speaks; the two are never heard together and the rival is not cut off
  q.say('m-youre-up', { priority: 1 });
  await settle();
  assert.deepEqual(sounding().map((p) => p.what), ['rival:sly.duff.1.mp3'], 'the rival is let finish');
  // a bigger moment that arrives meanwhile takes the place of the line that was waiting
  q.say('m-knockout', { priority: 2 });
  await settle();
  assert.deepEqual(sounding().map((p) => p.what), ['rival:sly.duff.1.mp3'], 'still not cut off, whatever the priority');
  assert.equal(log.filter((l) => l.startsWith('cut rival')).length, 0);
  await finish(sounding()[0]);
  assert.deepEqual(sounding().map((p) => p.what), ['announcer:m-knockout'], 'the announcer speaks straight after');
  assert.equal(log.filter((l) => l === 'start announcer:m-youre-up').length, 0, 'the smaller line gave way to the bigger one');
  // the announcer goes on too long: the rival's line is dropped, not played late
  q.say({ clip: '/arcade/rivals/sly/voice/sly.poor.0.mp3' }, RIVAL);
  await settle();
  now += VOICE_WAIT_MS + 500;
  await finish(sounding()[0]);
  assert.deepEqual(sounding(), [], 'too late: nothing is said');
  assert.equal(log.filter((l) => l === 'start rival:sly.poor.0.mp3').length, 0);
  // a rival's line never cuts the announcer, and never another rival's line that is ahead of it
  q.say('m-youre-up', { priority: 1 });
  await settle();
  q.say({ clip: '/arcade/rivals/sly/voice/sly.good.0.mp3' }, RIVAL);
  await settle();
  assert.deepEqual(sounding().map((p) => p.what), ['announcer:m-youre-up']);
  assert.equal(log.filter((l) => l.startsWith('cut announcer')).length, 0);
  // silence (mute, leaving the match) still stops a rival mid-line
  await finish(sounding()[0]);
  assert.deepEqual(sounding().map((p) => p.what), ['rival:sly.good.0.mp3']);
  q.stop();
  assert.deepEqual(sounding(), []);
  assert.ok(log.includes('cut rival:sly.good.0.mp3'));
  assert.ok(VOICE_WAIT_MS <= 6000);
});

test('the portrait of an expression: its image when the file is there, else the badge', () => {
  const assets = { portraits: { buzz: ['idle', 'laugh'], mo: ['smug'] }, voice: {} };
  assert.equal(portraitOf(assets, 'buzz', 'laugh'), '/arcade/rivals/buzz/laugh.webp');
  assert.equal(portraitOf(assets, 'buzz', 'sulk'), '/arcade/rivals/buzz/idle.webp', 'an expression with no file of its own: the resting face');
  assert.equal(portraitOf(assets, 'mo', 'sulk'), null, 'no resting face either: the badge');
  assert.equal(portraitOf(assets, 'tilly', 'idle'), null);
  assert.equal(portraitOf(null, 'buzz', 'idle'), null);
});

test('the ladder: twelve cards, the ones not reached shown locked with nothing of the rival but its level', () => {
  const rivals = Array.from({ length: 12 }, (_, i) => ({ id: `r${i + 1}`, level: i + 1, boss: [4, 8, 12].includes(i + 1), name: `Rival ${i + 1}`, short: `R${i + 1}`, title: `TITLE ${i + 1}`, bio: 'Bio.', style: 'Style.', color: '#123456', emoji: 'x', initial: 'R', format: [4, 8, 12].includes(i + 1) ? 'bo5' : 'bo3', coins: 100 * (i + 1), stages: ['a'] }));
  const fresh = ladderView(rivals, rivals.map((r) => ({ id: r.id, level: r.level, locked: r.level > 1, beaten: false, wins: 0, losses: 0, bestMargin: null, stars: 0 })));
  assert.equal(fresh.length, 12);
  assert.deepEqual(fresh.map((c) => c.locked), [false, ...Array(11).fill(true)]);
  assert.deepEqual([fresh[0].name, fresh[0].title, fresh[0].record, fresh[0].format, fresh[0].next, fresh[0].starsText], ['RIVAL 1', 'TITLE 1', 'NOT PLAYED YET', 'BEST OF 3', true, '☆☆☆']);
  for (const c of fresh.slice(1)) {
    assert.deepEqual([c.name, c.bio, c.style, c.short], ['???', undefined, undefined, undefined], 'a locked rival gives nothing away');
    assert.equal(c.title, c.boss ? 'BOSS' : 'LOCKED');
    assert.match(c.teaser, new RegExp(`^BEAT LEVEL ${c.level - 1} TO MEET`));
  }
  assert.equal(ladderCursor(fresh), 0);
  // three beaten: four open, the cursor on the next rung, the stars and the record on the cards
  const mid = ladderView(rivals, rivals.map((r) => ({ id: r.id, level: r.level, locked: r.level > 4, beaten: r.level <= 3, wins: r.level <= 3 ? 2 : 0, losses: r.level === 4 ? 1 : 0, bestMargin: r.level <= 3 ? 2 : null, stars: r.level <= 3 ? r.level : 0 })));
  assert.deepEqual(mid.map((c) => c.locked), [false, false, false, false, ...Array(8).fill(true)]);
  assert.deepEqual(mid.slice(0, 4).map((c) => c.starsText), ['★☆☆', '★★☆', '★★★', '☆☆☆']);
  assert.deepEqual([mid[0].record, mid[3].record, mid[3].format, mid[3].next, mid[0].next], ['2 WON · 0 LOST · BEST +2', '0 WON · 1 LOST', 'BEST OF 5', true, false]);
  assert.equal(ladderCursor(mid), 3);
  // everything beaten: the cursor rests on the last
  const done = ladderView(rivals, rivals.map((r) => ({ id: r.id, level: r.level, locked: false, beaten: true, wins: 1, losses: 0, bestMargin: 1, stars: 1 })));
  assert.equal(ladderCursor(done), 11);
  // no ladder yet (the page is still loading it): level 1 is open
  assert.deepEqual(ladderView(rivals, null).map((c) => c.locked), [false, ...Array(11).fill(true)]);
  assert.deepEqual([starsText(0), starsText(2), starsText(9)], ['☆☆☆', '★★☆', '★★★']);
  assert.deepEqual([formatWords('bo3'), formatWords('bo5'), formatWords('quick')], ['BEST OF 3', 'BEST OF 5', 'ONE HOLE']);
});

test('the main menu offers RIVALS when the match UI has the ladder, and is what it was without it', () => {
  assert.deepEqual(mainItems({ modes: ['party', 'rivals'] }).slice(0, 3).map((x) => [x.id, x.to]), [['versus', 'versus'], ['rivals', 'versus'], ['party', 'versus']]);
  assert.equal(mainItems({ modes: ['party'] }).some((x) => x.id === 'rivals'), false);
  assert.equal(mainItems().some((x) => x.id === 'rivals'), false);
});

test('the modules load without a DOM (their helpers are importable by node tooling)', async () => {
  const mod = await import('../public/arcade/rival.js');
  assert.equal(typeof mod.RivalUI, 'function');
  assert.equal(mod.default, mod.RivalUI);
});

test('a rival in a seat of the PARTY lobby: only one PLAYER 1 has opened, never in slot 1', async () => {
  const { RivalUI } = await import('../public/arcade/rival.js');
  const { PartyUI } = await import('../public/arcade/party.js');
  const R = (id, level) => ({ id, seat: `rival:${id}`, level, name: id.toUpperCase(), short: id, color: '#123456' });
  const ui = Object.create(RivalUI.prototype);
  ui.players = [{ id: 'p1', name: 'Hana' }, { id: 'p2', name: 'Omar' }];
  ui.rv = {
    rivals: [R('buzz', 1), R('mo', 2), R('tilly', 3)],
    ladders: { p1: [{ id: 'buzz', locked: false }, { id: 'mo', locked: false }, { id: 'tilly', locked: true }], p2: [{ id: 'buzz', locked: false }, { id: 'mo', locked: true }, { id: 'tilly', locked: true }] },
  };
  ui.ppick = { ids: ['p1', 'rival:mo', 'rival:tilly', 'p2'], count: 4, format: 'skins', holes: 3 };
  assert.deepEqual(ui._partyRival('rival:mo'), { id: 'rival:mo', name: 'mo', rival: ui.rv.rivals[1] });
  assert.equal(ui._partyRival('rival:tilly'), null, 'locked for PLAYER 1');
  assert.equal(ui._partyRival('p2'), null, 'not a rival');
  const picks = ui._partyRivalPicks(1, 'rival:mo');
  assert.deepEqual([...picks.matchAll(/data-id="([^"]+)"/g)].map((x) => x[1]), ['rival:buzz', 'rival:mo']);
  assert.match(picks, /class="mt-roster-b rv-seat-b on"[^>]*data-id="rival:mo"/);
  // the party lobby's own tidy-up keeps the open rival and moves the locked one out
  PartyUI.prototype._fixParty.call(ui);
  assert.deepEqual(ui.ppick.ids, ['p1', 'rival:mo', 'p2', null]);
  // a rival is never PLAYER 1; and with another PLAYER 1 the rival they have not opened goes
  ui.ppick.ids = ['rival:buzz', 'p1', 'rival:mo', null]; ui.ppick.count = 3;
  PartyUI.prototype._fixParty.call(ui);
  assert.equal(ui.ppick.ids[0], 'p2');
  assert.deepEqual(ui.ppick.ids.slice(1, 3), ['p1', null], 'Omar has not opened Mo');
  // without the rivals (a plain PartyUI) nothing of this exists
  assert.equal(typeof PartyUI.prototype._partyRival, 'undefined');
});
