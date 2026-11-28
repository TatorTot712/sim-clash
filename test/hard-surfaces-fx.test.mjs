// Hard surfaces on the page: a strike on rock, stone, a path, wood or metal (lib/physics.js:
// { type: 'bounce', hard: true, surface, t, z, speedMps, wall }) gets its own one-shot burst
// (public/render/impact-fx.js: grit and dust, splinters, sparks, timed and placed by the
// server, a wall hit up its face) and its own knock or clank (public/arcade/arcade.js), not a
// divot in turf and the fairway thump.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { impactSchedule } from '../public/render/impact-fx.js';
import { buildCrowdScript } from '../public/arcade/arcade.js';

const require = createRequire(import.meta.url);
const { simulateShot } = require('../lib/physics.js');
const { CLUB_FULL } = require('../lib/game.js');

const shotOn = (kind) => {
  const c = CLUB_FULL.I7;
  return simulateShot({ speedMph: c.speedMph, vla: c.vla, hla: 0, totalSpin: c.spin, spinAxis: 0 }, { x: 0, y: 0 }, 0, () => kind);
};

test('a landing on each hard kind throws up its own burst, timed by the server, once a strike', () => {
  for (const [kind, fx] of [['rock', 'chips'], ['stone', 'chips'], ['path', 'chips'], ['wood', 'splinters'], ['metal', 'sparks']]) {
    const sim = shotOn(kind);
    const im = impactSchedule(sim.points, sim.events, sim.flightTime);
    const strikes = sim.events.filter((e) => e.hard && e.speedMps >= 3);
    assert.ok(im.length >= 2, `${kind}: ${im.length} bursts`);
    assert.equal(im.length, strikes.length, `${kind}: one burst a strike`);
    assert.ok(im.every((i) => i.kind === fx && i.hard), `${kind}: ${im.map((i) => i.kind)}`);
    assert.deepEqual(im.map((i) => i.t), strikes.map((e) => e.t), `${kind}: at the server's times`);
    assert.ok(im.every((i, k) => k === 0 || i.power <= im[k - 1].power), `${kind}: each strike softer`);
  }
  // turf is turf
  const fw = shotOn('fairway');
  assert.ok(impactSchedule(fw.points, fw.events, fw.flightTime).every((i) => i.kind === 'turf'));
});

test('a wall hit is drawn up the face where it happened, its chips thrown back off it', () => {
  const points = [{ t: 0, x: 0, y: 0, z: 0 }, { t: 1, x: 0, y: 30, z: 20 }, { t: 1.5, x: 0, y: 40, z: 22 }, { t: 1.6, x: 0, y: 38, z: 21 }, { t: 3, x: 0, y: 20, z: 0 }];
  const events = [{ type: 'bounce', hard: true, wall: true, surface: 'rock', t: 1.5, x: 0, y: 40, z: 22, speedMps: 18 }];
  const [im] = impactSchedule(points, events, 1.5);
  assert.deepEqual([im.kind, im.t, im.z], ['chips', 1.5, 22]);
  assert.ok(im.dirY < 0, 'thrown back the way the ball came');
});

test('the crowd script: a knock off rock, stone, a path or wood, a clank off metal, the fairway thump off grass', () => {
  for (const [kind, cue] of [['rock', 'tree-knock'], ['stone', 'tree-knock'], ['path', 'tree-knock'], ['wood', 'tree-knock'], ['metal', 'flag-clank'], ['fairway', 'fairway-bounce']]) {
    const sim = shotOn(kind);
    const s = buildCrowdScript({ sim, lie: kind }, null);
    const cues = s.items.filter((i) => i.kind === 'cue').map((i) => i.cue);
    assert.ok(cues.includes(cue), `${kind}: ${cues.join(', ')}`);
    if (kind !== 'fairway') assert.ok(!cues.includes('fairway-bounce'), `${kind}: not the fairway's thump`);
  }
});
