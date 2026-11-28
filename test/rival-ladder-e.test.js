'use strict';
// v5:rival The ladder, its two ends (see rival-ladder-a.test.js): level 1 against a scripted
// beginner, and levels well apart against each other.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { playPair } = require('./helpers/rival-ladder');

// A true beginner as a script: about 100 mph of ball speed with a driver, tops or chunks
// every second ball, and does not plan at all (the club for the distance, straight at the
// flag: plan.script). v5:rival-tune its putting is on the real cup's scale now that a rival
// putts at the real cup (lib/rivals.js RIVAL_PUTTING): a little worse than level 1's (6.5
// degrees, 13 %). The 40 % of pace it had was a number for the putting assist's wide window;
// at the real cup it three-putted from everywhere and level 1 won 31 of the 40.
const NOVICE = {
  id: 'novice', level: 0, name: 'Novice', title: 'A SCRIPTED BEGINNER', color: '#888888',
  swing: { driverMph: 100, speedSd: 0.1, dirSd: 8, axisSd: 10, vlaSd: 3.5, mishit: 0.5, puttLine: 7, puttPace: 0.15 },
  plan: { script: true, aims: 0, samples: 1, keep: 1, self: 1, wind: 0, trouble: 0, layups: false, shortcuts: 0, risk: 0, teeClub: 'driver', read: 0 },
  balls: { use: 'even', likes: [], tricks: 'never', trickLikes: [] },
};

test('level 1 is beatable by a true beginner: it wins about as often as it loses against one', () => {
  const r = playPair('buzz', NOVICE, { n: 40, seed: 500, stages: ['sakura-garden', 'pharaohs-gate', 'lagoon-island'], options: { powerups: 'off' } });
  assert.equal(r.finished, 40);
  assert.ok(r.wins[0] >= 14 && r.wins[0] <= 26, `level 1 won ${r.wins[0]} of 40 against the scripted beginner (${r.wins[1]} lost)`);
});

// Four or more levels apart the higher one should win nine matches in ten or so, not every
// one: a best of three is short and a lower rival does hole a long putt now and then. So
// each pair may drop one match of its four, and the sixteen together may drop two.
test('levels well apart: the higher one wins nearly every time', () => {
  const told = [];
  let won = 0;
  for (const [hi, lo] of [['isolde', 'prudence'], ['sly', 'tilly'], ['rosko', 'buzz'], ['caddie9', 'dice']]) {
    const r = playPair(hi, lo, { n: 4, seed: 2000 });
    assert.equal(r.finished, 4, `${hi} against ${lo}: every match came to a winner`);
    assert.ok(r.wins[0] >= 3, `${hi} won ${r.wins[0]} of 4 against ${lo}`);
    assert.ok(r.holes[0] > r.holes[1], `${hi} won more holes than ${lo} (${r.holes[0]} to ${r.holes[1]})`);
    won += r.wins[0];
    told.push(`${hi} ${r.wins[0]}-${r.wins[1]} ${lo}`);
  }
  assert.ok(won >= 14, `the higher level won ${won} of 16 (${told.join(', ')})`);
});
