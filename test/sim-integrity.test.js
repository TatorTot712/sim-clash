'use strict';
// The simulation's integrity on the arcade stages (lib/physics.js, lib/hard-surfaces.js,
// lib/elevation.js), in both ground models. What QA found and what holds now:
//   (1) a ball that meets the face of a hard thing comes off it at the height it met it: it is
//       never lifted up the wall in one step to its top (it was, by 3 to 29 m, on six stages);
//       a solid on a slope rises from the ground beside it (no seam in the air at its feet);
//   (2) a bridge's deck is a deck: open air under it (a ball passes under where the picture
//       shows a gap), its piers and abutments solid, its underside a ceiling, its top a deck;
//   (3) the ground past the edge of the elevation grid is flat, and a ball out of bounds out
//       there ends the shot at once (it ran 2.7 km, speeding up, for the 60 s cap);
//   (4) the rest rule: no power-up ball rocks on a slope or creeps down a face for a minute; a
//       ball never rests clinging to a face; across every power-up ball on every stage, in
//       both models, every path is continuous (no point farther from the last than the ball's
//       speed allows: the QA harness's rule), times strictly increase, no path is longer than
//       SIM_PATH_MAX_S (45 s), no shot's event is absurdly large, and every ball ends at rest
//       on the ground;
//   (5) a ball can come to rest on a set piece (a bridge's deck, a spire's top): the game
//       carries the height it lies at (state.ball.z), and the next shot is played from there.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { simulateShot, SIM_PATH_MAX_S, SIM_CAP_S } = require('../lib/physics');
const H = require('../lib/hard-surfaces');
const { makeTerrain } = require('../lib/elevation');
const { Game, CLUB_FULL } = require('../lib/game');
const { PLAY_ASSIST } = require('../lib/playability');
const A = require('../lib/arcade');
const C = require('../tools/arcade-holes/courses.js');

const MODELS = [['table', null], ['spin', 'spin']];
const built = new Map();
const courseOf = (id) => { if (!built.has(id)) built.set(id, C.buildCourse(id).course); return built.get(id); };
function stageGame(id, assist = PLAY_ASSIST) {
  const g = new Game();
  const warn = console.warn;
  console.warn = () => {};
  try { g.setCourse(structuredClone(courseOf(id))); } finally { console.warn = warn; }
  g.playAssist = assist;
  return g;
}
function withGround(model, fn) {
  const prev = process.env.SIMCLASH_GROUND;
  if (model) process.env.SIMCLASH_GROUND = model; else delete process.env.SIMCLASH_GROUND;
  try { return fn(); } finally { if (prev === undefined) delete process.env.SIMCLASH_GROUND; else process.env.SIMCLASH_GROUND = prev; }
}
const STAGES = C.COURSES.map((c) => c.id).filter((id) => id !== 'arcade-classics');
// lifts: a step up of more than 2 m faster than any ball flies (the QA repro's rule)
const lifts = (pts) => pts.slice(1).filter((q, i) => q.z - pts[i].z > 2 && (q.z - pts[i].z) / (q.t - pts[i].t) > 150);
// the QA harness's continuity rule (.scratch/audit-play/play.js checkShot)
const allowedStep = (speedMph, dt) => Math.max(Math.max(10, speedMph * 0.44704) * 2.2, 140) * dt + 1.5;

// ---------------------------------------------------------------- (1) walls

test('(1) into the face of a pyramid, a bridge, a rock face: off it at the height it met it, never lifted up it', () => {
  const cases = [
    ['pharaohs-gate', { Speed: 175, VLA: 6, HLA: -16, TotalSpin: 4000, SpinAxis: 0 }, 'pyramid'],
    ['frostbite-ridge', { Speed: 120, VLA: 6, HLA: -40, TotalSpin: 4000, SpinAxis: 0 }, 'bridge'],
  ];
  for (const [model, gm] of MODELS) {
    withGround(gm, () => {
      for (const [id, swing, kind] of cases) {
        const g = stageGame(id);
        const r = g.handleShot(swing, null);
        const pts = r.sim.points;
        assert.deepEqual(lifts(pts), [], `${model} ${id}: lifted`);
        const walls = r.sim.events.filter((e) => e.hard && e.wall);
        if (kind === 'pyramid') assert.ok(walls.some((e) => e.propKind === kind), `${model} ${id}: it meets the ${kind} (${JSON.stringify(walls)})`);
        for (const e of walls) {
          const before = pts.filter((p) => p.t <= e.t - 1e-6).at(-1);
          assert.ok(Math.abs(e.z - before.z) < 1.5, `${model} ${id}: met the face at ${e.z} m, flying at ${before.z.toFixed(2)} m`);
        }
      }
    });
  }
});

test('(1) the launch clearance carries a climbing ball over a brow, never up the face of a set piece', () => {
  // an obelisk 20 m from the strike, inside the assists' 35 m of launch clearance (QA: Pharaoh's Gate)
  const field = H.solidField(H.buildPropSolids({ props: [{ id: 'o', kind: 'obelisk', x: 20, y: 0, rotDeg: 0, heightM: 18 }] }, { groundAt: () => 0 }));
  const terrain = H.solidTerrain({ h: () => 0, grad: () => ({ dx: 0, dy: 0 }) }, field);
  for (const [model, gm] of MODELS) {
    const r = simulateShot({ speedMph: 69, vla: 19, hla: 0, totalSpin: 5600, spinAxis: 0 }, { x: 0, y: 0 }, 90, (x, y) => (terrain.solidAt(x, y) ? 'stone' : 'fairway'),
      { terrain, ...PLAY_ASSIST.physics, ...(gm ? { groundModel: gm } : {}) });
    assert.deepEqual(lifts(r.points), [], `${model}: lifted up the obelisk`);
    assert.ok(r.events.some((e) => e.hard && e.wall), `${model}: it comes off its face`);
  }
});

test('(1) a set piece rises from the ground beside it: no seam in the air at its feet, on any stage', () => {
  let checked = 0;
  for (const id of STAGES) {
    const g = stageGame(id);
    if (!g.terrain.solids) continue;
    const bare = Object.getPrototypeOf(g.terrain);
    // (u, w) in a solid's own frame -> course (x, y) (lib/hard-surfaces.js local(), inverted)
    const at = (s, u, w) => ({ x: s.x + u * s.ca - w * s.sa, y: s.y - u * s.sa - w * s.ca });
    for (const s of g.terrain.solids.solids) {
      // just inside its footprint (1 mm in), all the way round: the ground there is the ground
      // beside it (its wall starts from it), whatever the ground does under the middle
      const rim = [];
      if (s.shape === 'cyl' || s.shape === 'cone') {
        for (let k = 0; k < 32; k++) { const a = (k / 32) * 2 * Math.PI; rim.push(at(s, (s.r - 0.0001) * Math.cos(a), (s.r - 0.0001) * Math.sin(a))); }
      } else {
        for (let k = 0; k <= 16; k++) {
          const f = -1 + (2 * k) / 16;
          rim.push(at(s, s.hu - 0.0001, f * (s.hw - 0.3)), at(s, -(s.hu - 0.0001), f * (s.hw - 0.3)), at(s, f * (s.hu - 0.3), s.hw - 0.0001), at(s, f * (s.hu - 0.3), -(s.hw - 0.0001)));
        }
      }
      for (const p of rim) {
        const on = g.terrain.solidAt(p.x, p.y);
        if (on && on !== s) continue;   // (another set piece stands there)
        const h = g.terrain.h(p.x, p.y), ground = bare.h(p.x, p.y);
        assert.ok(h - ground < 0.5, `${s.id}: ${(h - ground).toFixed(2)} m up in the air at its foot (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
        checked++;
      }
    }
  }
  assert.ok(checked > 5000, `${checked} samples`);
});

// ---------------------------------------------------------------- (2) a bridge

// A footbridge over a gully: banks 6 m up either side of it (beyond 8 m along the span), the floor at 3 (its piers reach it)
const gully = { h: (x, y) => (Math.abs(y) > 8 ? 6 : 3), grad: () => ({ dx: 0, dy: 0 }) };
const bridgeField = () => H.solidField(H.buildPropSolids({ props: [{ id: 'b', kind: 'bridge', x: 0, y: 0, rotDeg: 0, heightM: 20 }] }, { groundAt: gully.h }));

test('(2) a bridge: open air under its deck, a ceiling, piers and a deck to land on', () => {
  const field = bridgeField();
  const deck = field.solids[0];
  const terrain = H.solidTerrain(gully, field);
  // the course lookup's way: the deck's wood where it is the ground for a ball at that height
  const surf = (x, y, z = Infinity) => (terrain.solidAt(x, y, z) ? 'wood' : 'fairway');
  const opts = (o = {}) => ({ terrain, ...o });
  for (const [model, gm] of MODELS) {
    const o = gm ? { groundModel: gm } : {};
    // a low ball across the gully at y 1 (between the piers, 4.2 m out along the span): under the deck
    const under = simulateShot({ speedMph: 70, vla: 3, hla: 0, totalSpin: 2000, spinAxis: 0 }, { x: -20, y: 1 }, 90, surf, opts(o));
    assert.ok(under.end.x > 8, `${model}: it went on under the bridge to x ${under.end.x.toFixed(1)}`);
    assert.ok(under.points.every((p) => p.z < 6), `${model}: never up on the deck`);
    assert.ok(!under.events.some((e) => e.hard), `${model}: it touched nothing of the bridge`);
    // straight up from under the deck: off its underside, never through it
    const up = simulateShot({ speedMph: 40, vla: 89, hla: 0, totalSpin: 0, spinAxis: 0 }, { x: 0.3, y: 1, z: 3 }, 90, surf, opts(o));
    const ceiling = terrain.ceil(0.3, 1, 3);
    assert.ok(Number.isFinite(ceiling) && ceiling > 7, `the underside is at ${ceiling}`);
    assert.ok(up.points.every((p) => p.z < ceiling), `${model}: under the underside (${Math.max(...up.points.map((p) => p.z)).toFixed(2)} m)`);
    assert.ok(up.events.some((e) => e.hard && e.wall && e.surface === 'wood'), `${model}: it hit the underside`);
    // rolled along the floor into a pier (4.2 m out along the span): off it
    const pier = simulateShot({ speedMph: 20, vla: 0, hla: 0, totalSpin: 0, spinAxis: 0 }, { x: -8, y: 4.2 }, 90, surf, opts({ ...o, putt: true }));
    assert.ok(pier.events.some((e) => e.hard && e.wall), `${model}: it knocks into the pier`);
    assert.ok(pier.end.x < 0 && pier.points.every((p) => p.z < 3.5), `${model}: and comes back off it along the floor`);
    // dropped onto the deck from above: it lands on it
    const top = deck.top;
    const drop = simulateShot({ speedMph: 4, vla: 89, hla: 0, totalSpin: 0, spinAxis: 0 }, { x: 0.2, y: 1, z: top }, 90, surf, opts(o));
    assert.ok(drop.events.some((e) => e.hard && !e.wall && e.surface === 'wood'), `${model}: it lands on the deck`);
    assert.ok(Math.abs(drop.endZ - terrain.h(drop.end.x, drop.end.y)) < 0.05 && drop.endZ > 7, `${model}: and lies on it, ${drop.endZ.toFixed(2)} m up`);
  }
});

test('(2) the stages\' bridges: open under the deck where the picture shows a gap', () => {
  for (const id of ['canyon-run', 'lagoon-island', 'frostbite-ridge']) {
    const g = stageGame(id);
    const bridges = g.terrain.solids.solids.filter((s) => s.kind === 'bridge');
    assert.ok(bridges.length, id);
    for (const s of bridges) {
      const bare = Object.getPrototypeOf(g.terrain).h(s.x, s.y);
      const under = g.terrain.ceil(s.x, s.y, bare);
      if (under - bare > 0.5) {
        assert.equal(g.terrain.hz(s.x, s.y, bare + 0.05), bare, `${s.id}: a ball on the ground under it is on the ground`);
        assert.ok(g.terrain.h(s.x, s.y) > under, `${s.id}: and the deck is above it`);
      }
    }
  }
});

// ---------------------------------------------------------------- (3) off the grid

test('(3) past the edge of the grid the ground is flat, and a ball out of bounds out there is gone at once', () => {
  const grid = { minX: 0, minY: 0, cellM: 10, nx: 3, ny: 3, heights: [0, 10, 30, 0, 10, 30, 0, 10, 30] };
  const t = makeTerrain(grid);
  assert.equal(t.grad(100, 10).dx, 0, 'beyond the east edge: flat east-west');
  assert.equal(t.grad(-50, 10).dx, 0, 'beyond the west edge: flat east-west');
  assert.ok(t.grad(10, 10).dx > 0, 'on the grid: its slope');
  assert.equal(t.h(100, 10), t.h(140, 10));
  assert.equal(t.contains(10, 10), true);
  assert.equal(t.contains(30.01, 10), false);
  for (const [model, gm] of MODELS) {
    withGround(gm, () => {
      // Canyon Run, the QA's swing: out of bounds past the edge of the stage
      const g = stageGame('canyon-run', null);
      g.setConditions({ windMph: 5, windFromDeg: 40, gustMph: 0 });
      g.ball = { x: 40.006929633132565, y: 255.05980355545674 }; g.strokes = 2; g.lie = g.surfaceAt(g.ball.x, g.ball.y);
      const r = g.handleShot({ Speed: 166.45869904011488, VLA: 26.400002692826092, HLA: 37.078560534864664, TotalSpin: 1323.2715530321002, SpinAxis: 5.61368910362944 }, null);
      const last = r.sim.points.at(-1);
      assert.equal(r.penalty, 1, `${model}: out of bounds`);
      assert.ok(last.t < r.sim.flightTime + 4, `${model}: the path ends ${last.t.toFixed(1)} s in (it flew ${r.sim.flightTime} s)`);
    });
  }
});

// ---------------------------------------------------------------- (4) the rest rule

test('(4) a slick ball in a valley comes to rest; a sticky one against a wall rests at its foot', () => {
  // a V valley, 15 % sides: steeper than the Fireball's low rolling resistance (x0.25) holds,
  // gentler than the ground's own. Set off across it, it used to rock in it for the 60 s cap
  const valley = { h: (x) => 0.15 * Math.abs(x), grad: (x) => ({ dx: 0.15 * Math.sign(x), dy: 0 }) };
  const fire = A.modifiersFor('fireball').physics;
  for (const [model, gm] of MODELS) {
    const o = { terrain: valley, ...fire, ...(gm ? { groundModel: gm } : {}) };
    const r = simulateShot({ speedMph: 30, vla: 0, hla: 0, totalSpin: 0, spinAxis: 0 }, { x: -30, y: 0 }, 90, () => 'fairway', { ...o, putt: true });
    const last = r.points.at(-1);
    assert.ok(last.t < 15, `${model}: the Fireball rocks for ${last.t.toFixed(1)} s`);
    for (let i = 1; i < r.points.length; i++) assert.ok(r.points[i].t > r.points[i - 1].t, `${model}: time strictly increases (point ${i})`);
  }
  // a rock wall 30 m high, its face at x = 0: a Sticky ball into it, high up
  const field = H.solidField(H.buildPropSolids({ props: [{ id: 'w', kind: 'obelisk', x: 20, y: 0, rotDeg: 0, heightM: 40 }] }, { groundAt: () => 0 }));
  const wall = H.solidTerrain({ h: () => 0, grad: () => ({ dx: 0, dy: 0 }) }, field);
  const sticky = A.modifiersFor('sticky').physics;
  for (const [model, gm] of MODELS) {
    const r = simulateShot({ speedMph: 70, vla: 20, hla: 0, totalSpin: 4000, spinAxis: 0 }, { x: -40, y: 0 }, 90, (x, y) => (field.near(x, y) && wall.solidAt(x, y) ? 'stone' : 'fairway'),
      { terrain: wall, ...sticky, ...(gm ? { groundModel: gm } : {}) });
    const last = r.points.at(-1);
    assert.ok(r.events.some((e) => e.hard && e.wall), `${model}: it hits the wall`);
    assert.ok(last.t < 15, `${model}: and is at rest ${last.t.toFixed(1)} s in`);
    assert.ok(Math.abs(last.z - wall.h(last.x, last.y)) < 0.1 && wall.solidAt(last.x, last.y) === null, `${model}: at the wall's foot, not on its face (${last.x.toFixed(2)}, ${last.z.toFixed(2)})`);
  }
});

const SWINGS = [['DR', 0], ['I7', 20], ['PW', 0], ['DR', -30]];
const BALLS = [null, ...A.POWERUPS.filter((p) => p.kind !== 'trick').map((p) => p.id)];
const EVENT_MAX_BYTES = 250000;   // a 45 s path sampled every 20 ms is ~160 KB; the creeping Sticky's was 478 KB

test(`(4) every power-up ball on every stage, both models: continuous, at rest on the ground, ${SIM_PATH_MAX_S} s at most`, { timeout: 600000 }, () => {
  assert.ok(SIM_PATH_MAX_S < SIM_CAP_S);
  let shots = 0, longest = 0, biggest = 0;
  for (const [model, gm] of MODELS) {
    withGround(gm, () => {
      for (const id of STAGES) {
        const g = stageGame(id);
        for (const ball of BALLS) {
          for (const [club, aim] of SWINGS) {
            g.reset();
            g.setAimOffset(aim);
            g.shotMods = A.modifiersFor(ball, { dispersion: 1 });
            const c = CLUB_FULL[club];
            const r = g.handleShot({ Speed: c.speedMph, VLA: c.vla, HLA: 0, TotalSpin: c.spin, SpinAxis: 0 }, club);
            g.shotMods = null;
            if (!r) continue;
            shots++;
            const name = `${model} ${id} ${ball || 'plain'} ${club} aim ${aim}`;
            const pts = r.sim.points, last = pts.at(-1);
            const warp = Array.isArray(r.gadgets) && r.gadgets.some((h) => h.kind === 'warp');
            for (let i = 1; i < pts.length; i++) {
              const p = pts[i - 1], q = pts[i], dt = q.t - p.t;
              assert.ok(dt > 0, `${name}: time ${p.t} then ${q.t} at point ${i}`);
              const d = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
              if (d > allowedStep(r.launch.speedMph, dt) && !(r.holed && i === pts.length - 1) && !warp) {
                assert.fail(`${name}: a jump of ${d.toFixed(2)} m in ${dt.toFixed(3)} s at point ${i} of ${pts.length} (${JSON.stringify(p)} -> ${JSON.stringify(q)})`);
              }
            }
            longest = Math.max(longest, last.t);
            assert.ok(last.t <= SIM_PATH_MAX_S, `${name}: the path runs ${last.t.toFixed(1)} s`);
            const bytes = JSON.stringify(r).length;
            biggest = Math.max(biggest, bytes);
            assert.ok(bytes < EVENT_MAX_BYTES, `${name}: the shot is ${bytes} bytes`);
            if (!r.penalty && !r.holed) {
              const ground = g.terrain.hz(last.x, last.y, last.z + 0.05);
              assert.ok(last.z <= ground + 0.1, `${name}: at rest ${(last.z - ground).toFixed(2)} m above the ground at (${last.x.toFixed(1)}, ${last.y.toFixed(1)})`);
            }
          }
        }
      }
    });
  }
  assert.ok(shots >= 1500, `${shots} shots; the longest path ${longest.toFixed(1)} s, the biggest shot ${biggest} bytes`);
});

// ---------------------------------------------------------------- (5) at rest on a set piece

test('(5) a ball at rest on a bridge\'s deck lies there: state.ball.z, and the next shot is played from there', () => {
  const g = stageGame('lagoon-island');
  const deck = g.terrain.solids.solids.find((s) => s.kind === 'bridge');
  const top = g.terrain.h(deck.x, deck.y), ground = Object.getPrototypeOf(g.terrain).h(deck.x, deck.y);
  assert.ok(top > ground + 2, 'the deck stands over the water');
  g.ball = { x: deck.x, y: deck.y, z: top }; g.lie = g.surfaceAt(deck.x, deck.y); g.strokes = 1;
  const r = g.handleShot({ Speed: 3, VLA: 60, HLA: 0, TotalSpin: 0, SpinAxis: 0 }, null);
  assert.equal(r.penalty, 0);
  assert.ok(r.sim.points.every((p) => p.z > top - 0.5), 'played from the deck, not from under it');
  const s = g.state();
  assert.equal(r.lie, 'wood');
  assert.ok(Number.isFinite(s.ball.z) && Math.abs(s.ball.z - g.terrain.h(s.ball.x, s.ball.y)) < 0.05, `the state carries the height it lies at (${s.ball.z})`);
  assert.ok(s.ball.z > ground + 2, 'up on the deck, where the page must draw it');
});
