'use strict';
// v5:rival The rivals: twelve computer-controlled characters, level 1 to level 12, that a
// single player takes on one after another (docs/rival.md). This file is the roster: who
// they are, how they swing, how they think, what they like to spend, where they play.
// What they say is lib/rival-lines.js. Pure data and small lookups, no I/O.
//
// Every number here is an estimate from general golf knowledge, tuned by playing the
// rivals against each other in tests (test/rival-ladder.test.js). None of it is measured
// data, and nobody has played them on a real bay yet. v5:rival-tune the putting and the
// swing numbers were retuned with tools/arcade-dev/rival-tune (docs/rival.md "How well they
// play"); puttLine and puttPace are for the real cup (RIVAL_PUTTING below).
//
// A rival plays the same game as a player: its turn produces launch numbers (ball speed,
// launch angle, direction, spin, spin axis) that go down the path a launch monitor's shot
// takes. Skill is a swing model, never a roll on the result:
//
//   swing    driverMph   ball speed of a full driver, mph (the rest of the bag scales from it)
//            speedSd     scatter of ball speed, a share of the speed (0.05: 5 %)
//            dirSd       scatter of launch direction, degrees
//            axisSd      scatter of spin axis, degrees (what bends the ball)
//            vlaSd       scatter of launch angle, degrees
//            mishit      chance that a full swing is a real mishit (a top, a fat one, a shank)
//            puttLine    scatter of a putt's start line, degrees
//            puttPace    scatter of a putt's pace, a share of the right pace
//
//   plan     aims        aim directions it weighs either side of the flag (0: only straight at it)
//            samples     imagined swings per plan (fewer: a noisier judgement)
//            keep        plans that get the full look after the first sift
//            self        how well it knows its own scatter (1: exactly; 0.3: thinks it is far
//                        straighter than it is, so it takes on shots it cannot hit)
//            wind        share of the steady wind it allows for (0: plays as if there were none)
//            trouble     how well it sees trouble beyond where the ball will lie (0 to 1)
//            layups      it considers laying up
//            shortcuts   0: never looks at a gadget or another route; 1: weighs them;
//                        2: weighs them and likes them
//            risk        its taste for a gamble, -1 (never) to 1 (always): how it values a
//                        plan whose results are spread wide
//            teeClub     'driver': on a par 4 or 5 it always takes the driver off the tee
//            read        how much it reads the match (0 to 1): more of a gamble when it must win
//                        the hole, safer when a half is enough
//
//   balls    use         when it spends power-up balls: 'early' (as soon as one helps at
//                        all), 'even' (spread over the match), 'hoard' (kept for the last
//                        hole), 'clutch' (kept for a swing that decides a hole)
//            likes       the balls it reaches for first
//            only        true: it reaches for those and no other (v5:rival-tune: levels 1, 2,
//                        3, 4 and 6; none of the first four likes a precision ball)
//            tricks     when it casts tricks on the player: 'early' | 'clutch' | 'never'
//            trickLikes  which tricks
//
//   match    format      'bo3' (first to 2 holes) or 'bo5' (first to 3: a boss)
//            stages      the stages of the match, the rival's home stage first (ids of the
//                        Clash Tour; one that is not built is skipped)
//            coins       paid to the player for the first win
//
// EXPRESSIONS: the portraits a character has (public/arcade/rivals/<id>/<expression>.webp;
// the page draws a badge of its own when a file is missing).

const { LINES, EVENTS, LINE_MAX, lineId, allLines } = require('./rival-lines');

const EXPRESSIONS = Object.freeze(['idle', 'smug', 'laugh', 'shock', 'sulk', 'focus']);
const RIVAL_PREFIX = 'rival:';
// v5:rival-tune A rival putts at the real cup (the putting level 'off'), whatever level the
// match gives its players. The putting assist is there because a launch monitor reads a
// putt badly; a rival's putt is clean numbers, and the assist's window (2.5 degrees of line,
// -15 % to +40 % of pace, at every length) made every rival's 40-footer drop as often as its
// 10-footer: level 3 holed about one in four from 40 ft. At the real cup a long putt is hard
// because it is long. (lib/match.js beforeShot and lib/rival-driver.js read this.)
const RIVAL_PUTTING = 'off';

const R = (o) => Object.freeze({
  ...o,
  swing: Object.freeze(o.swing), plan: Object.freeze(o.plan),
  balls: Object.freeze({ ...o.balls, likes: Object.freeze(o.balls.likes), trickLikes: Object.freeze(o.balls.trickLikes) }),
  match: Object.freeze({ ...o.match, stages: Object.freeze(o.match.stages) }),
});

const RIVALS = Object.freeze([
  R({
    id: 'buzz', level: 1, name: 'Buzz Tanner', title: 'THE LOUDMOUTH', color: '#ff7a1a', emoji: '📣',
    bio: 'Bought the whole shop yesterday. Already has opinions about your swing.',
    style: 'All driver, all the time, straight at the flag. Burns his power-ups at once.',
    swing: { driverMph: 92, speedSd: 0.095, dirSd: 7.8, axisSd: 10.5, vlaSd: 3.3, mishit: 0.38, puttLine: 6.5, puttPace: 0.13 },
    plan: { aims: 0, samples: 3, keep: 1, self: 0.3, wind: 0, trouble: 0, layups: false, shortcuts: 0, risk: 0.2, teeClub: 'driver', read: 0 },
    balls: { use: 'early', likes: ['rocket', 'fireball', 'titan'], only: true, tricks: 'never', trickLikes: [] },
    match: { format: 'bo3', stages: ['sakura-garden', 'pharaohs-gate', 'lagoon-island'], coins: 200 },
  }),
  R({
    id: 'mo', level: 2, name: 'Mo Bucket', title: 'THE RANGE RAT', color: '#9bd13c', emoji: '🧺',
    bio: 'A thousand balls a week. Has never seen a real fairway.',
    style: 'A tidy full swing and no course sense: never lays up, never reads the wind, cannot putt.',
    swing: { driverMph: 110, speedSd: 0.068, dirSd: 5.6, axisSd: 7.5, vlaSd: 2.6, mishit: 0.16, puttLine: 6.4, puttPace: 0.13 },
    plan: { aims: 0, samples: 4, keep: 1, self: 0.4, wind: 0, trouble: 0.1, layups: false, shortcuts: 0, risk: 0, teeClub: 'driver', read: 0 },
    balls: { use: 'even', likes: ['titan', 'rocket'], only: true, tricks: 'never', trickLikes: [] },
    match: { format: 'bo3', stages: ['lagoon-island', 'sakura-garden', 'pharaohs-gate'], coins: 250 },
  }),
  R({
    id: 'tilly', level: 3, name: 'Tilly Sparks', title: 'THE STREAMER', color: '#ff4fc3', emoji: '🎥',
    bio: 'Every shot is content. Yours is going in the blooper reel.',
    style: 'Plays for the clip: the showy ball on the first tee, the shortcut whenever there is one.',
    swing: { driverMph: 118, speedSd: 0.058, dirSd: 5, axisSd: 6.8, vlaSd: 2.4, mishit: 0.12, puttLine: 5, puttPace: 0.1 },
    plan: { aims: 1, samples: 6, keep: 2, self: 0.5, wind: 0.3, trouble: 0.3, layups: false, shortcuts: 2, risk: 0.5, teeClub: 'driver', read: 0.2 },
    balls: { use: 'early', likes: ['moonball', 'rocket', 'bouncy', 'fireball'], only: true, tricks: 'early', trickLikes: ['fog'] },
    match: { format: 'bo3', stages: ['sky-fortress', 'canyon-run', 'volcano-drop'], coins: 300 },
  }),
  R({
    id: 'rosko', level: 4, boss: true, name: 'Big Rig Rosko', title: 'THE LONG BOMBER', color: '#e2372b', emoji: '🚛',
    bio: 'Hits it a mile. Finds it sometimes.',
    style: 'The longest ball on the ladder and one of the wildest. Driver everywhere.',
    swing: { driverMph: 156, speedSd: 0.055, dirSd: 5, axisSd: 7, vlaSd: 2.3, mishit: 0.08, puttLine: 4.2, puttPace: 0.09 },
    plan: { aims: 1, samples: 8, keep: 2, self: 0.5, wind: 0.4, trouble: 0.3, layups: false, shortcuts: 1, risk: 0.3, teeClub: 'driver', read: 0.2 },
    balls: { use: 'even', likes: ['rocket', 'fireball', 'titan', 'ghost'], only: true, tricks: 'never', trickLikes: [] },
    match: { format: 'bo5', stages: ['midnight-mile', 'dragons-spine', 'temple-run', 'frostbite-ridge', 'summit-express'], coins: 700 },
  }),
  R({
    id: 'prudence', level: 5, name: 'Prudence Pinn', title: 'THE METRONOME', color: '#b59cff', emoji: '📏',
    bio: 'Fairway. Green. Two putts. Since 1987.',
    style: 'Short and dead straight. Lays up, goes round the water, never takes a shortcut.',
    swing: { driverMph: 120, speedSd: 0.035, dirSd: 2.1, axisSd: 3, vlaSd: 1.5, mishit: 0.03, puttLine: 3.6, puttPace: 0.085 },
    plan: { aims: 2, samples: 12, keep: 4, self: 0.95, wind: 0.6, trouble: 0.9, layups: true, shortcuts: 0, risk: -0.8, teeClub: 'fit', read: 0.4 },
    balls: { use: 'even', likes: ['sticky', 'laser', 'feather'], tricks: 'never', trickLikes: [] },
    match: { format: 'bo3', stages: ['frostbite-ridge', 'sakura-garden', 'temple-run'], coins: 400 },
  }),
  R({
    id: 'dice', level: 6, name: 'Dice Maddox', title: 'THE GAMBLER', color: '#19b56b', emoji: '🎲',
    bio: 'Never met a shortcut he did not take, or a lay-up he did.',
    style: 'Goes for everything: the carry, the gap, the gadget. Brilliant or wet.',
    swing: { driverMph: 142, speedSd: 0.037, dirSd: 3.25, axisSd: 4.6, vlaSd: 1.8, mishit: 0.045, puttLine: 3.2, puttPace: 0.08 },
    plan: { aims: 3, samples: 12, keep: 4, self: 0.7, wind: 0.6, trouble: 0.4, layups: false, shortcuts: 2, risk: 0.9, teeClub: 'driver', read: 0.5 },
    balls: { use: 'early', likes: ['skipper', 'ghost', 'rocket', 'bouncy'], only: true, tricks: 'clutch', trickLikes: ['gust'] },
    match: { format: 'bo3', stages: ['canyon-run', 'pharaohs-gate', 'volcano-drop'], coins: 450 },
  }),
  R({
    id: 'gale', level: 7, name: 'Captain Gale Hargreaves', short: 'Captain Gale', title: 'THE WEATHERVANE', color: '#20b8c9', emoji: '⚓',
    bio: 'Forty years at sea. Reads the wind like you read a menu.',
    style: 'Allows for every knot of wind and aims off for it. At her best when it blows.',
    swing: { driverMph: 146, speedSd: 0.037, dirSd: 2.5, axisSd: 3.4, vlaSd: 1.7, mishit: 0.03, puttLine: 2.3, puttPace: 0.06 },
    plan: { aims: 4, samples: 14, keep: 5, self: 0.85, wind: 1, trouble: 0.7, layups: true, shortcuts: 1, risk: 0, teeClub: 'fit', read: 0.6 },
    balls: { use: 'even', likes: ['windcutter', 'sticky', 'homing'], tricks: 'clutch', trickLikes: ['gust'] },
    match: { format: 'bo3', stages: ['lighthouse-point', 'lagoon-island', 'summit-express'], coins: 500 },
  }),
  R({
    id: 'sly', level: 8, boss: true, name: 'Sly Finnegan', title: 'THE HUSTLER', color: '#8e44d6', emoji: '🃏',
    bio: 'Swears he is a twelve handicap. He is not a twelve handicap.',
    style: 'Plays his tricks on you early and often, then plays the percentages.',
    swing: { driverMph: 152, speedSd: 0.03, dirSd: 2.15, axisSd: 3, vlaSd: 1.5, mishit: 0.022, puttLine: 1.7, puttPace: 0.05 },
    plan: { aims: 4, samples: 14, keep: 5, self: 0.9, wind: 0.8, trouble: 0.8, layups: true, shortcuts: 1, risk: 0.1, teeClub: 'fit', read: 0.9 },
    balls: { use: 'even', likes: ['magnet', 'sticky', 'laser'], tricks: 'early', trickLikes: ['tiny-cup', 'gust', 'fog'] },
    match: { format: 'bo5', stages: ['pharaohs-gate', 'canyon-run', 'lagoon-island', 'midnight-mile', 'lighthouse-point'], coins: 1100 },
  }),
  R({
    id: 'lin', level: 9, name: 'Lin Baize', title: 'THE GREEN READER', color: '#ffb020', emoji: '⛳',
    bio: 'Misses greens on purpose so the putt is more interesting.',
    style: 'An ordinary long game for this level and the best putter on the ladder.',
    swing: { driverMph: 150, speedSd: 0.028, dirSd: 2.25, axisSd: 3.3, vlaSd: 1.5, mishit: 0.028, puttLine: 0.8, puttPace: 0.035 },
    plan: { aims: 4, samples: 14, keep: 5, self: 0.9, wind: 0.8, trouble: 0.8, layups: true, shortcuts: 1, risk: -0.2, teeClub: 'fit', read: 0.7 },
    balls: { use: 'clutch', likes: ['magnet', 'sticky', 'yoyo'], tricks: 'clutch', trickLikes: ['tiny-cup'] },
    match: { format: 'bo3', stages: ['sakura-garden', 'frostbite-ridge', 'lagoon-island'], coins: 600 },
  }),
  R({
    id: 'magnus', level: 10, name: 'Magnus Pike', title: 'THE COLLECTOR', color: '#7d93b2', emoji: '🧳',
    bio: 'Saves every power-up for the last hole. Every single one.',
    style: 'Plays plain balls all match, then empties the bag on the hole that can end it.',
    swing: { driverMph: 160, speedSd: 0.022, dirSd: 2, axisSd: 2.8, vlaSd: 1.25, mishit: 0.015, puttLine: 1.5, puttPace: 0.05 },
    plan: { aims: 5, samples: 16, keep: 5, self: 0.95, wind: 0.9, trouble: 0.9, layups: true, shortcuts: 1, risk: -0.1, teeClub: 'fit', read: 0.8 },
    balls: { use: 'hoard', likes: ['homing', 'magnet', 'rocket', 'sticky', 'laser'], tricks: 'clutch', trickLikes: ['tiny-cup', 'gust'] },
    match: { format: 'bo3', stages: ['temple-run', 'volcano-drop', 'dragons-spine'], coins: 650 },
  }),
  R({
    id: 'caddie9', level: 11, name: 'CADDIE-9', title: 'THE MACHINE', color: '#5cf2ff', emoji: '🤖',
    bio: 'A caddie robot that got tired of carrying the bag.',
    style: 'Pure percentages: weighs more plans, more carefully, than anybody but the champion.',
    swing: { driverMph: 166, speedSd: 0.018, dirSd: 1.45, axisSd: 2.1, vlaSd: 1.05, mishit: 0.008, puttLine: 1.35, puttPace: 0.045 },
    plan: { aims: 6, samples: 18, keep: 5, self: 1, wind: 1, trouble: 1, layups: true, shortcuts: 1, risk: 0, teeClub: 'fit', read: 1 },
    balls: { use: 'even', likes: ['homing', 'sticky', 'windcutter', 'magnet'], tricks: 'clutch', trickLikes: ['tiny-cup'] },
    match: { format: 'bo3', stages: ['sky-fortress', 'lighthouse-point', 'midnight-mile'], coins: 700 },
  }),
  R({
    id: 'isolde', level: 12, boss: true, name: 'Isolde Winter', title: 'THE CHAMPION', color: '#cfe3ff', emoji: '❄️',
    bio: 'Has not lost here. Does not expect to start today.',
    style: 'Tour numbers and the best head on the ladder. Plays safe ahead, ruthless behind.',
    swing: { driverMph: 174, speedSd: 0.015, dirSd: 1.2, axisSd: 1.7, vlaSd: 0.9, mishit: 0.003, puttLine: 1.25, puttPace: 0.045 },
    plan: { aims: 7, samples: 18, keep: 5, self: 1, wind: 1, trouble: 1, layups: true, shortcuts: 1, risk: 0, teeClub: 'fit', read: 1 },
    balls: { use: 'clutch', likes: ['homing', 'magnet', 'sticky', 'rocket', 'windcutter'], tricks: 'clutch', trickLikes: ['tiny-cup', 'gust'] },
    match: { format: 'bo5', stages: ['frostbite-ridge', 'lighthouse-point', 'volcano-drop', 'midnight-mile', 'summit-express'], coins: 1500 },
  }),
]);

const BY_ID = new Map(RIVALS.map((r) => [r.id, r]));

// 'rival:buzz' or 'buzz' -> the rival, or null.
function rivalById(id) {
  const s = String(id == null ? '' : id);
  return BY_ID.get(s.startsWith(RIVAL_PREFIX) ? s.slice(RIVAL_PREFIX.length) : s) || null;
}
const isRivalId = (id) => typeof id === 'string' && id.startsWith(RIVAL_PREFIX) && BY_ID.has(id.slice(RIVAL_PREFIX.length));
// The id a rival has as a player of a match (never a roster id: those are random hex).
const seatId = (rival) => `${RIVAL_PREFIX}${typeof rival === 'string' ? rival : rival.id}`;
const shortName = (r) => r.short || r.name;
const initialOf = (r) => (r.id === 'caddie9' ? '9' : shortName(r).replace(/^(Captain|Big Rig)\s+/i, '').charAt(0).toUpperCase());

// A rival as the page sees it (no lines, no functions): the ladder, the box.
function publicRival(r) {
  return {
    id: r.id, seat: seatId(r), level: r.level, boss: Boolean(r.boss), name: r.name, short: shortName(r), title: r.title,
    bio: r.bio, style: r.style, color: r.color, emoji: r.emoji, initial: initialOf(r),
    driverMph: r.swing.driverMph, format: r.match.format, stages: [...r.match.stages], coins: r.match.coins,
  };
}

// The words of a line (its id: `<character>.<event>.<index>`), or null. A line's recording
// is filed under the same id.
function lineText(id) {
  const [who, event, n] = String(id).split('.');
  const text = LINES[who] && LINES[who][event] ? LINES[who][event][+n] : undefined;
  return typeof text === 'string' ? text : null;
}
const linesOf = (rivalId, event) => ((LINES[rivalId] || {})[event] || []).map((_, i) => lineId(rivalId, event, i));

module.exports = {
  RIVALS, EXPRESSIONS, RIVAL_PREFIX, RIVAL_PUTTING, EVENTS, LINE_MAX,
  rivalById, isRivalId, seatId, shortName, initialOf, publicRival,
  lineText, linesOf, allLines,
};
