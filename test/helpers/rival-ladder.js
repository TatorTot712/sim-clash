'use strict';
// v5:rival Rivals against each other, whole matches (test/rival-ladder-*.test.js): the order
// of the ladder is what the swing models and the planners make of it over many seeded
// matches, on the bay with no server (rival-bay.js: the real stages, the match engine, the
// same match-shot path as server.js). Every seed is fixed, so a run repeats exactly.
//
// What can be asserted honestly. Two levels next to each other are close on purpose: the
// higher one wins about six matches in ten (measured over thirty a rung while tuning:
// docs/rival.md). Ten matches cannot show that for one rung (the noise of ten is three
// matches), so a rung on its own is only held to "every match finishes, and the lower level
// does not run away with it"; the rungs of a file TOGETHER (twenty to forty matches) must
// go to the higher level clearly; and levels well apart must go to the higher one nearly
// every time (one match in four may go the other way: rival-ladder-e.test.js).

const assert = require('node:assert/strict');
const { createBay } = require('./rival-bay');
const { RIVALS, rivalById } = require('../../lib/rivals');

// five stages of the tour, a mix of lengths and trouble; each match starts one further on
const STAGES = Object.freeze(['sakura-garden', 'frostbite-ridge', 'lagoon-island', 'pharaohs-gate', 'temple-run']);

/**
 * n matches between two rivals (ids, or a swing model for a seat that is not on the
 * roster), a best of three each, the honour and the stages turning from match to match.
 * -> { wins: [a, b], holes: [a, b], finished: matches that came to a winner, shots }
 */
function playPair(a, b, { n = 10, seed = 1000, format = 'bo3', stages = STAGES, options = {} } = {}) {
  const idOf = (x) => (typeof x === 'string' ? x : x.id);
  const custom = [a, b].filter((x) => typeof x !== 'string');
  const out = { wins: [0, 0], holes: [0, 0], finished: 0, shots: 0 };
  for (let i = 0; i < n; i++) {
    const order = stages.map((_, k) => stages[(k + i) % stages.length]);
    const bay = createBay({
      players: i % 2 ? [idOf(a), idOf(b)] : [idOf(b), idOf(a)], stages: order, format, seed: seed + i, options,
      rivalOf: (id) => custom.find((x) => x.id === id) || rivalById(id),
    });
    const s = bay.finish();
    out.shots += bay.shots.length;
    if (s.phase === 'done' && s.winnerId && !s.aborted) out.finished++;
    const pa = s.players.find((p) => p.id === `rival:${idOf(a)}`), pb = s.players.find((p) => p.id === `rival:${idOf(b)}`);
    out.holes[0] += pa.holesWon; out.holes[1] += pb.holesWon;
    if (s.winnerId === pa.id) out.wins[0]++; else if (s.winnerId === pb.id) out.wins[1]++;
  }
  return out;
}

// The rung between two levels next to each other, the higher against the lower: every match
// finishes, and the lower level does not run away with it (ten matches: no more than this
// is safe to say of one rung).
function rung(level, n = 10, seed = 1000) {
  const hi = RIVALS[level - 1], lo = RIVALS[level - 2];
  const r = playPair(hi.id, lo.id, { n, seed });
  assert.equal(r.finished, n, `${hi.id} against ${lo.id}: every match came to a winner`);
  assert.ok(r.wins[0] >= r.wins[1] - 2, `level ${level} (${hi.id}) won ${r.wins[0]} of ${n} matches against level ${level - 1} (${lo.id})`);
  return { ...r, level, hi: hi.id, lo: lo.id };
}
// The rungs of a file together: the higher level won clearly more often than not (at least
// 55 matches in a hundred; measured, 63 to 80), and more holes.
function laddersHold(results) {
  const won = results.reduce((s, r) => s + r.wins[0], 0), all = results.reduce((s, r) => s + r.wins[0] + r.wins[1], 0);
  const holes = results.reduce((s, r) => s + r.holes[0], 0), lost = results.reduce((s, r) => s + r.holes[1], 0);
  const told = results.map((r) => `${r.hi} ${r.wins[0]}-${r.wins[1]} ${r.lo}`).join(', ');
  assert.ok(won >= 0.55 * all, `the higher level won ${won} of ${all} matches (${told})`);
  assert.ok(holes > lost, `and ${holes} holes to ${lost}`);
}

module.exports = { STAGES, playPair, rung, laddersHold };
