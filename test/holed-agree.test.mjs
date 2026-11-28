// v6:holed A putt that finishes by the hole: what is SCORED, what is DRAWN, what is HEARD
// and what is SAID always agree.
//
// The bug this guards (the owner, in a rival match with HELP on): "when I putt and it's
// close the screen says SO CLOSE, but then I hear the ball drop in the cup, and it counted
// without the ball even going in". A ball that stopped inside the tap-in distance (the
// arcade's tapInFt, 8 ft by default; the round's gimme setting, 8 ft by default, with the
// arcade off) was holed for a stroke by lib/game.js, but its path ended where it stopped
// and it had no 'holed' event: the grade called it SO CLOSE! / ROBBED! (a miss), the crowd
// script played the cup sound off result.holed, and the ball never went in on screen.
// A Magnet ball taken by the cup on its very first step (a path of two points) also sat on
// the pin with no drop.
//
// Every shot below goes through the same steps as on the bay: Game.handleShot, the grade
// (lib/arcade.js gradeShot), the re-timing and the drop (public/arcade/feel.js), the
// crowd/sound script (public/arcade/arcade.js buildCrowdScript), the gallery's
// anticipation (public/arcade/voice/anticipation.js) and the world's beat
// (public/render/world-life.js), and these must hold for every one of them:
//   a. scored holed <=> the path ends in the cup (its last point within the drawn cup of the
//      pin) and has a 'holed' event, and the drawn (re-timed) path has its drop into the cup,
//      running in from where the cup took it with no jump;
//   b. the cup sound and the holed celebration <=> scored holed;
//   c. no ROBBED! / SO CLOSE! for a ball scored holed, no holed callout for a miss;
//   d. a ball the rules hole (a conceded tap-in) is rolled into the cup on screen, its
//      'holed' event says conceded, and the screen says TAP-IN +1 / GIMME +1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { arcadeShot } from '../public/arcade/feel.js';
import { buildCrowdScript } from '../public/arcade/arcade.js';
import { planAnticipation } from '../public/arcade/voice/anticipation.js';
import { shotReactions } from '../public/render/world-life.js';

const require = createRequire(import.meta.url);
const { Game } = require('../lib/game.js');
const A = require('../lib/arcade.js');
const { createBay } = require('./helpers/rival-bay.js');

const DRAWN_CUP_M = 0.106;          // public/render/pin-flag.js: the hole as drawn (CircleGeometry 0.106)
const NEAR_MISS = new Set(['robbed', 'so-close']);
const HOLED_IDS = new Set(['hole-in-one', 'holed-out', 'chip-in', 'drained', 'in-the-hole']);
const FT = 0.3048;

const withGround = (model, fn) => {
  const was = process.env.SIMCLASH_GROUND;
  if (model === 'spin') process.env.SIMCLASH_GROUND = 'spin'; else delete process.env.SIMCLASH_GROUND;
  try { return fn(); } finally { if (was === undefined) delete process.env.SIMCLASH_GROUND; else process.env.SIMCLASH_GROUND = was; }
};

// Every invariant, for one played shot. `pin` [x, y]; `label` names the shot in a failure.
// Returns what the shot was: { holed, conceded, real }.
function checkShot(result, pin, label, { grade = result.arcade || null } = {}) {
  const P = { x: pin[0], y: pin[1] };
  const sim = result.sim;
  const pts = sim.points;
  const last = pts[pts.length - 1];
  const holedEvs = sim.events.filter((e) => e.type === 'holed');
  const holed = !!result.holed;
  const conceded = holed && holedEvs.some((e) => e.conceded);
  const at = (p) => Math.hypot(p.x - P.x, p.y - P.y);
  const why = `${label}: holed ${holed}, note "${result.note}", end ${at(last).toFixed(3)} m, events ${JSON.stringify(holedEvs)}`;

  // a. scored holed <=> the path ends in the cup, with its 'holed' event
  assert.equal(at(last) <= DRAWN_CUP_M, holed, `a. the path ends in the cup exactly when it is scored holed (${why})`);
  assert.equal(holedEvs.length, holed ? 1 : 0, `a. one 'holed' event for a holed ball, none for a miss (${why})`);
  assert.equal(!!result.conceded, conceded, `d. result.conceded and the conceded event agree (${why})`);
  if (holed) {
    const ev = holedEvs[0];
    // the cup took it within its capture radius of the middle (a Magnet's is metres), and a
    // tap-in at the rim; either way the drawn drop runs in from there
    if (conceded) assert.ok(Math.hypot(ev.x - P.x, ev.y - P.y) < 0.1, `d. a tap-in is taken at the rim (${why})`);
  }

  // the shot as the page plays it
  const shot = arcadeShot({ ...result, arcade: grade }, { pin }, {});
  const drawn = shot.sim.points;
  const dl = drawn[drawn.length - 1];
  const drop = shot.sim.events.find((e) => e.type === 'cup-drop') || null;
  assert.equal(!!drop, holed, `a. the drawn path drops into the cup exactly when it is scored holed (${why})`);
  if (holed) {
    assert.ok(at(dl) < 1e-6 && dl.z < drop.z - 0.1, `a. the drawn ball ends down in the cup (${why})`);
    // and gets there by rolling: no step of the drawn path near the cup jumps
    for (let i = 1; i < drawn.length; i++) {
      if (at(drawn[i]) > 3) continue;
      const step = Math.hypot(drawn[i].x - drawn[i - 1].x, drawn[i].y - drawn[i - 1].y);
      assert.ok(step < 0.5, `a. the drawn ball jumps ${step.toFixed(2)} m by the cup (${why})`);
    }
  }

  // b. the cup sound and the celebration
  const script = buildCrowdScript(shot, pin);
  const cues = script.items.filter((i) => i.kind === 'cue').map((i) => i.cue);
  assert.equal(cues.includes('cup-drop'), holed, `b. the cup sound plays exactly for a holed ball (${why})`);
  assert.equal(script.meta.holed, holed, `b. the crowd script's holed (${why})`);
  if (!holed || conceded) {
    assert.ok(!cues.includes('roar'), `b. no roar for a miss or a given tap-in (${why})`);
    assert.ok(!script.items.some((i) => i.kind === 'fx' && i.fx === 'holed'), `b. no IN THE HOLE flash and confetti (${why})`);
  }
  const outcomes = planAnticipation(shot.sim, shot).filter((s) => s.do === 'resolve').map((s) => s.outcome);
  assert.equal(outcomes.includes('in'), holed, `b. the gallery's payoff is 'in' exactly for a holed ball (${why})`);
  if (holed) assert.ok(!outcomes.includes('out'), `c. no groan (SO CLOSE on the big screens) for a holed ball (${why})`);
  const beats = shotReactions(shot, { pin: P });
  assert.equal(beats.some((b) => b.type === 'holed'), holed, `b. the world celebrates exactly a holed ball (${why})`);

  // c. / d. what is said
  if (grade) {
    const id = grade.callout ? grade.callout.id : null;
    if (holed) assert.ok(!NEAR_MISS.has(id), `c. ${id} called on a ball scored holed (${why})`);
    else assert.ok(!HOLED_IDS.has(id) && id !== 'tap-in' && id !== 'gimme', `c. ${id} called on a miss (${why})`);
    if (conceded) {
      assert.ok(!HOLED_IDS.has(id), `d. a given tap-in is not called as holed by itself: ${id} (${why})`);
      assert.ok(grade.reasons.some((r) => /^(Tap-in|Gimme) given \(\+1\)$/.test(r)), `d. the reason line says it was given (${why}: ${grade.reasons})`);
      assert.ok(grade.tags.includes('tap-in'));
    }
  }
  return { holed, conceded, real: holed && !conceded, calloutId: grade && grade.callout ? grade.callout.id : null, leftFt: result.conceded ? result.conceded.leftFt : null };
}

// ---------------------------------------------------------------- the sweep, on a test green
const PIN = [0, 400];
const green = () => ({
  name: 'Holed Agree', boundary: null, elevation: null,
  surfaces: [{ kind: 'green', poly: [[-30, 355], [30, 355], [30, 445], [-30, 445]] }],
  holes: [{ ref: 1, par: 4, tee: [0, 0], pin: PIN, lengthYd: 437, line: [[0, 0], PIN] }],
});
const tilted = (sx, sy) => ({ h: (x, y) => -sx * x - sy * (y - PIN[1]), grad: () => ({ dx: -sx, dy: -sy }) });
const ASSIST = { dispersion: 0.6, tapInFt: 8 };
// [name, mods for the shot, the round's gimme setting, launch angles to try]
const PLAYS = [
  ['plain, gimme 8 ft', () => null, 8, [0, 3]],
  ['plain, gimme off', () => null, 0, [0, 3]],
  ['arcade, putting off, tap-in 8 ft', () => A.modifiersFor(null, { ...ASSIST, putting: 'off' }), 0, [0, 3]],
  ['arcade, putting assist', () => A.modifiersFor(null, { ...ASSIST, putting: 'assist' }), 8, [0]],
  ['arcade, putting easy', () => A.modifiersFor(null, { ...ASSIST, putting: 'easy' }), 8, [0]],
  ['magnet ball', () => A.modifiersFor('magnet', { ...ASSIST, putting: 'easy' }), 8, [0]],
  ['tiny cup trick', () => A.modifiersFor(null, { ...ASSIST, putting: 'easy' }, { curses: ['tiny-cup'], random: () => 0.5 }), 8, [0]],
  ['HELP 3 (a rival match handicap)', () => ({ ...A.modifiersFor(null, { ...ASSIST, putting: 'easy' }), help: 3 }), 8, [0]],
];

test('every putt from 2 to 40 ft, both ground models, every assist: scored, drawn, heard and said agree', () => {
  const seen = { shots: 0, real: 0, conceded: 0, misses: 0, closeConceded: 0, magnetShort: 0 };
  for (const ground of ['table', 'spin']) {
    withGround(ground, () => {
      for (const [name, modsOf, gimmeFt, vlas] of PLAYS) {
        for (const slope of [null, [0.018, 0.012]]) {
          for (const ft of [2, 4, 8, 15, 25, 40]) {
            const right = Math.sqrt(2 * 0.6 * ft * FT + 0.5) / 0.44704;   // about the pace that gets there
            for (const pace of [0.5, 0.85, 1.05, 1.3, 2]) {
              for (const hla of [-3, 0, 2.5]) {
                for (const vla of vlas) {
                  const g = new Game();
                  g.setCourse(green());
                  g.settings = { ...g.settings, gimmeFt };
                  if (slope) g.terrain = tilted(...slope);
                  g.ball = { x: 0, y: PIN[1] - ft * FT }; g.lie = 'green'; g.strokes = 1;
                  g.shotMods = modsOf();
                  const before = g.state();
                  const result = g.handleShot({ Speed: right * pace, VLA: vla, HLA: hla, TotalSpin: vla ? 300 : 0, SpinAxis: 0 }, 'PT');
                  g.shotMods = null;
                  assert.ok(result, 'a shot was played');
                  const grade = A.gradeShot({ result, before });
                  const label = `${ground} ground, ${name}, ${slope ? 'sloped' : 'flat'} green, ${ft} ft at ${pace}x pace, ${hla} deg, vla ${vla}`;
                  const s = checkShot(result, PIN, label, { grade });
                  seen.shots++;
                  if (s.real) seen.real++; else if (s.conceded) seen.conceded++; else seen.misses++;
                  if (s.conceded && s.leftFt <= 1) {
                    seen.closeConceded++;
                    // the owner's shot: once SO CLOSE! (or ROBBED!), now said for what it is
                    assert.equal(s.calloutId, name.startsWith('plain') ? 'gimme' : 'tap-in', label);
                  }
                  if (name === 'magnet ball' && ft <= 8 && s.real) seen.magnetShort++;
                }
              }
            }
          }
        }
      }
    });
  }
  // the sweep met every kind of finish, the owner's among them
  assert.ok(seen.real > 500 && seen.conceded > 500 && seen.misses > 500, JSON.stringify(seen));
  assert.ok(seen.closeConceded > 20, `tap-ins given from a foot or less: ${JSON.stringify(seen)}`);
  assert.ok(seen.magnetShort > 20, `magnet balls taken on their first step: ${JSON.stringify(seen)}`);
});

// ---------------------------------------------------------------- the rule, made visible
const roundAt = (ftFromPin, { gimmeFt = 8, mods = null, terrain = null } = {}) => {
  const g = new Game();
  g.setCourse(green());
  g.settings = { ...g.settings, gimmeFt };
  if (terrain) g.terrain = terrain;
  g.ball = { x: 0, y: PIN[1] - ftFromPin * FT }; g.lie = 'green'; g.strokes = 2;
  g.shotMods = mods;
  return g;
};
const putt = (mph, hla = 0) => ({ Speed: mph, VLA: 0, HLA: hla, TotalSpin: 0, SpinAxis: 0 });

test('a conceded tap-in is played out: the ball waits, is tapped in, drops; the putt is judged where it stopped', () => {
  // a 6 ft putt struck to die a foot short (the plain gimme, 8 ft)
  const g = roundAt(6);
  const before = g.state();
  const r = g.handleShot(putt(3), 'PT');
  assert.equal(r.note, 'Gimme inside 8 ft (+1)');
  assert.equal(r.holed, true);
  assert.equal(r.strokes, 4, 'the putt and the tap-in');
  assert.equal(r.conceded.rule, 'gimme');
  assert.ok(r.conceded.leftFt > 0 && r.conceded.leftFt <= 8, `left ${r.conceded.leftFt} ft`);
  assert.deepEqual(r.end, { x: PIN[0], y: PIN[1] }, 'the ball is in the hole, like any holed ball');
  const pts = r.sim.points;
  const ev = r.sim.events.find((e) => e.type === 'holed');
  assert.equal(ev.conceded, true);
  assert.equal(ev.rule, 'gimme');
  // where the putt stopped, the wait, then the roll in, at a walking pace, to the pin
  const stopAt = pts.findIndex((p, i) => i > 0 && p.t > pts[i - 1].t + 0.5);
  assert.ok(stopAt > 0, 'the ball rests a moment before the tap');
  const rest = pts[stopAt - 1], tap = pts[stopAt];
  assert.ok(Math.hypot(rest.x - tap.x, rest.y - tap.y) < 1e-9, 'it is tapped from where it stopped');
  assert.ok(Math.abs(Math.hypot(rest.x - PIN[0], rest.y - PIN[1]) / FT - r.conceded.leftFt) < 0.05);
  const roll = pts.slice(stopAt);
  for (let i = 1; i < roll.length - 1; i++) {   // (the last step: the cup has it at the rim, as physics.js puts a holed ball on the pin)
    const v = Math.hypot(roll[i].x - roll[i - 1].x, roll[i].y - roll[i - 1].y) / (roll[i].t - roll[i - 1].t);
    assert.ok(v < 2.5, `the tap rolls at ${v.toFixed(2)} m/s`);
  }
  const last = pts[pts.length - 1];
  assert.deepEqual([last.x, last.y], PIN);
  // graded on the putt it was: a few feet left, a given tap-in, TAP-IN... GIMME +1 on the banner
  const grade = A.gradeShot({ result: r, before });
  assert.deepEqual(grade.callout, { id: 'gimme', text: 'GIMME +1', tone: 'neutral', voice: null });
  assert.equal(grade.facts.holed, false, 'not a holed putt for the challenges');
  assert.equal(grade.facts.leftFt, r.conceded.leftFt);
  assert.ok(grade.reasons.includes('Gimme given (+1)'));
  checkShot(r, PIN, 'the gimme', { grade });

  // the arcade's own tap-in distance says TAP-IN
  const t = roundAt(3, { gimmeFt: 0, mods: A.modifiersFor(null, { putting: 'off', dispersion: 1, tapInFt: 8 }) });
  const tb = t.state();
  const tr = t.handleShot(putt(2), 'PT');
  assert.match(tr.note, /^Tap-in inside 8 ft/);
  const tg = A.gradeShot({ result: tr, before: tb });
  assert.equal(tg.callout.id, 'tap-in');
  assert.equal(tg.callout.text, 'TAP-IN +1');
  checkShot(tr, PIN, 'the tap-in', { grade: tg });
});

test('no tap-in is given in a closest-to-the-pin contest (a sudden death, a duel, a bullseye)', () => {
  const g = roundAt(6);
  g.dropLocked = true;
  const r = g.handleShot(putt(3), 'PT');
  assert.equal(r.holed, false, 'measured where it lies');
  assert.equal(r.conceded, undefined);
  assert.ok(r.distToPinYd * 3 > 0.3 && r.distToPinYd * 3 < 8);
  checkShot(r, PIN, 'the sudden-death putt', { grade: A.gradeShot({ result: r, before: null }) });
});

test('the RULE_CALLOUTS are not the contract\'s and are not spoken', () => {
  for (const [id, c] of Object.entries(A.RULE_CALLOUTS)) {
    assert.equal(A.CALLOUTS[id], undefined, id);
    assert.ok(c.text && ['neutral'].includes(c.tone), id);
  }
});

// ---------------------------------------------------------------- the owner's match: a rival, HELP on
for (const ground of ['table', 'spin']) {
  test(`a whole rival match with HELP 3, ${ground} ground: every shot of both players agrees`, () => {
    withGround(ground, () => {
      const HUMAN = { id: 'h1', name: 'Hana', help: 3 };
      const counts = { human: 0, rival: 0, holed: 0, conceded: 0 };
      for (const [seed, rival] of [[7, 'gale'], [8, 'prudence'], [9, 'gale'], [10, 'prudence']]) {
      const bay = createBay({ players: [HUMAN, rival], stages: ['sakura-garden', 'lagoon-island'], format: 'bo3', seed, options: { powerups: 'off' } });
      // every ball of the match (the human's and the rival's), with the pin it was played at
      const played = [];
      // (the rival's planner imagines its swings on shadows of the game, Object.create(game):
      // they inherit this, and are not the match's balls)
      const real = bay.game;
      real.handleShot = function handleShot(b, c) {
        const mine = this === real;
        const pin = mine && this.hole ? [...this.hole.pin] : null;
        const course = mine && this.course ? this.course.name : '?';
        const r = Game.prototype.handleShot.call(this, b, c);
        if (r && mine) played.push({ r, pin, course });
        return r;
      };
      // the human: a real swing for the distance left, putts struck at a spread of paces
      const paces = [0.7, 1.0, 1.25, 0.9, 1.6, 1.1];
      let k = 0;
      const swingFor = (st) => {
        const d = st.distToPinYd;
        if (st.lie === 'green') {
          const m = d * 0.9144;
          return putt(Math.sqrt(2 * 0.6 * m + 0.5) / 0.44704 * paces[k++ % paces.length], (k % 3) - 1);
        }
        if (d > 170) return { Speed: 150, VLA: 12, HLA: 0, TotalSpin: 2600, SpinAxis: 0 };
        if (d > 60) return { Speed: Math.max(60, Math.min(120, 40 + d * 0.5)), VLA: 22, HLA: 0, TotalSpin: 7000, SpinAxis: 0 };
        return { Speed: Math.max(14, 12 + d * 0.9), VLA: 28, HLA: 0, TotalSpin: 4000, SpinAxis: 0 };
      };
      for (let guard = 0; guard < 400 && bay.match.active; guard++) {
        bay.drive();
        if (bay.up === HUMAN.id && bay.match.phase !== 'intro') bay.playShot(swingFor(bay.game.state()), null, null, null);
        else bay.run(() => !bay.match.active || (bay.up === HUMAN.id && bay.match.phase !== 'intro'));
      }
      assert.equal(bay.match.active, false, 'the match was played to its end');
      for (const { r, pin, course } of played) {
        const who = r.source === 'bot' ? 'rival' : 'human';
        const s = checkShot(r, pin, `${ground}, seed ${seed}: ${who} on ${course}, stroke ${r.strokes}`, { grade: r.arcade || null });
        counts[who]++;
        if (s.real) counts.holed++;
        if (s.conceded) counts.conceded++;
      }
      }
      assert.ok(counts.human >= 12 && counts.rival >= 12, JSON.stringify(counts));
      assert.ok(counts.holed >= 2 && counts.conceded >= 2, JSON.stringify(counts));
    });
  });
}
