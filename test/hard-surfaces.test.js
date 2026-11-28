'use strict';
// Hard surfaces (lib/hard-surfaces.js, lib/physics.js, lib/ground-spin.js, lib/course.js).
// The owner's report: "if I hit a rock it should bounce off really far - hard surfaces are
// being treated like grass all over the course." A ball that lands on rock, stone, a path,
// wood or metal bounces high and runs on; one that flies into a rock face or a set piece's
// wall comes back off it; in both ground models. Here:
//   (a) the bounce and the run on every hard kind against fairway, both ground models;
//   (b) a rebound off Skull Rock's face on Lagoon Island, through the game: back off it,
//       with pace lost, and the ball comes to rest;
//   (c) across a sweep of shots on every stage no ball is ever inside a solid or the ground,
//       none comes to rest on top of a set piece, and every ball stops;
//   (d) the shot's events name what was hit.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { simulateShot, groundModel, SURFACES, YD } = require('../lib/physics');
const S = require('../lib/ground-spin');
const H = require('../lib/hard-surfaces');
const { Game, CLUB_FULL } = require('../lib/game');
const { cellSurfaceLookup, predictShot } = require('../lib/predict');
const C = require('../tools/arcade-holes/courses.js');

const HARD = ['rock', 'stone', 'path', 'wood', 'metal'];
const MODELS = [['table', {}], ['spin', { groundModel: 'spin' }]];
const launchOf = (club) => { const c = CLUB_FULL[club]; return { speedMph: c.speedMph, vla: c.vla, hla: 0, totalSpin: c.spin, spinAxis: 0 }; };
const flat = (kind, opts, club) => simulateShot(launchOf(club), { x: 0, y: 0 }, 0, () => kind, opts);
// the first hop: how high the ball goes between its first and second touch
function firstHop(sim) {
  let top = 0;
  for (const p of sim.points) {
    if (p.t <= sim.flightTime + 0.004) continue;
    if (p.z > top) top = p.z;
    if (top > 0.02 && p.z < 0.003) break;
  }
  return top;
}

const built = new Map();
function stageGame(id) {
  if (!built.has(id)) built.set(id, C.buildCourse(id).course);
  const g = new Game();
  const warn = console.warn;
  console.warn = () => {};
  try { g.setCourse(built.get(id)); } finally { console.warn = warn; }
  return g;
}
const swing = (club, o = {}) => { const c = CLUB_FULL[club]; return { Speed: o.speed ?? c.speedMph, VLA: o.vla ?? c.vla, HLA: o.hla ?? 0, TotalSpin: o.spin ?? c.spin, SpinAxis: 0 }; };

// ---------------------------------------------------------------- (a) the bounce and the run

test('hard kinds: restitution 0.62 (wood) to 0.80 (rock), rock and stone 0.75 to 0.85, little lost along them, unmoved by firmness', () => {
  for (const k of HARD) {
    assert.ok(SURFACES[k].hard, k);
    assert.ok(SURFACES[k].e >= 0.6 && SURFACES[k].e <= 0.85, `${k} e ${SURFACES[k].e}`);
    assert.ok(SURFACES[k].e > SURFACES.fairway.e && SURFACES[k].keep > SURFACES.fairway.keep && SURFACES[k].roll < SURFACES.fairway.roll, k);
    assert.ok(SURFACES[k].spinBite < SURFACES.fairway.spinBite, `${k}: no bite`);
  }
  for (const k of ['rock', 'stone']) assert.ok(SURFACES[k].e >= 0.75 && SURFACES[k].e <= 0.85, k);
  for (const f of [0, 1]) for (const k of HARD) assert.equal(groundModel(f, 10.5).s[k], SURFACES[k], `firmness ${f} leaves ${k} as it is`);
  // the spin model: the same restitution, flat with speed, nothing scaled by firmness
  for (const f of [0, 0.5, 1]) {
    const s = groundModel(f, 10.5).s, t = S.turf(s, f);
    for (const k of HARD) assert.deepEqual([t.get(s[k]).eFlat, t.get(s[k]).tilt, t.get(s[k]).drag], [SURFACES[k].e, 0, 0], `${k} at firmness ${f}`);
  }
});

for (const [name, opts] of MODELS) {
  test(`(a) ${name} model: on every hard kind a driver, a 7-iron and a wedge bounce high and run far, against fairway`, () => {
    for (const club of ['DR', 'I7', 'PW']) {
      const fw = flat('fairway', opts, club);
      const fwRun = fw.totalYd - fw.carryYd, fwHop = firstHop(fw);
      for (const k of HARD) {
        const sim = flat(k, opts, club);
        const run = sim.totalYd - sim.carryYd, hop = firstHop(sim);
        const label = `${name} ${club} on ${k}: run ${run.toFixed(1)} yd (fairway ${fwRun.toFixed(1)}), first hop ${(hop * 3.28).toFixed(1)} ft (fairway ${(fwHop * 3.28).toFixed(1)})`;
        // (the contact on a hard face is found within the last step, not at its end)
        assert.ok(Math.abs(sim.carryYd - fw.carryYd) < 0.1, `${label}: the flight is the flight`);
        assert.ok(run >= Math.max(30, 2.5 * fwRun), label);
        assert.ok(hop >= 2 * fwHop && hop * 3.28 >= 15, label);
        assert.equal(sim.endSurface, k);
        assert.ok(sim.points[sim.points.length - 1].t < 40, `${label}: it comes to rest`);
        const b = sim.events.filter((e) => e.type === 'bounce');
        assert.ok(b.length >= 3 && b.length <= 6, `${label}: ${b.length} bounces, never more than six`);
        assert.ok(b.every((e) => e.hard === true && e.surface === k && Number.isFinite(e.t) && e.speedMps > 0), `${label}: each bounce names the ${k}`);
        // each hop lower than the last: energy is lost every time
        for (let i = 1; i < b.length; i++) assert.ok(b[i].speedMps < b[i - 1].speedMps, `${label}: bounce ${i + 1} is softer`);
      }
      // rock against fairway on the same shot, the owner's numbers
      const rock = flat('rock', opts, club);
      assert.ok(rock.totalYd - rock.carryYd > 3 * fwRun, `${name} ${club}: rock runs ${(rock.totalYd - rock.carryYd).toFixed(1)} yd, fairway ${fwRun.toFixed(1)}`);
    }
  });
}

test('(a) a ball dropped on each hard kind comes back up at its restitution, in both models', () => {
  // straight down, no spin, at 9 m/s: the second touch comes in at e times the first (less a little drag)
  for (const [name, opts] of MODELS) {
    for (const k of HARD) {
      const sim = simulateShot({ speedMph: 20, vla: 89.9, hla: 0, totalSpin: 0, spinAxis: 0 }, { x: 0, y: 0 }, 0, () => k, opts);
      const b = sim.events.filter((e) => e.type === 'bounce');
      const ratio = b[1].speedMps / b[0].speedMps;
      assert.ok(ratio > SURFACES[k].e - 0.06 && ratio <= SURFACES[k].e + 0.005, `${name} ${k}: ${b[0].speedMps} m/s in, ${b[1].speedMps} m/s at the next touch (e ${SURFACES[k].e})`);
    }
  }
});

test('turf is the turf it was: a fairway, a green, rough and sand shot is the same shot to the last bit', () => {
  // the hard paths only run on a hard surface: nothing else calls them
  for (const kind of ['fairway', 'green', 'rough', 'bunker']) {
    for (const [, opts] of MODELS) {
      const a = flat(kind, opts, 'I7'), b = flat(kind, opts, 'I7');
      assert.deepEqual(a.points, b.points);
      assert.ok(a.events.every((e) => !e.hard), kind);
    }
  }
});

// ---------------------------------------------------------------- (b) off a rock face

for (const model of ['', 'spin']) {
  test(`(b) Lagoon Island${model ? ' (spin model)' : ''}: a 7-iron into the face of Skull Rock comes back off it, slower, and stops`, () => {
    const prev = process.env.SIMCLASH_GROUND;
    if (model) process.env.SIMCLASH_GROUND = model; else delete process.env.SIMCLASH_GROUND;
    try {
      const g = stageGame('lagoon-island');
      g.setAimOffset(-14);   // the flag is at -6 degrees, Skull Rock at -19: the left of it
      const r = g.handleShot(swing('I7'), 'I7');
      const ev = r.sim.events;
      const face = ev.find((e) => e.hard && e.wall);
      assert.ok(face, `a wall contact: ${JSON.stringify(ev)}`);
      assert.equal(face.surface, 'rock');
      assert.ok(face.z > 30, `up the face (${face.z} m), not at its foot`);
      const pts = r.sim.points;
      // the ball's speed over the 0.1 s before the face and the 0.1 s after it
      const at = (t) => pts.reduce((a, p) => (Math.abs(p.t - t) < Math.abs(a.t - t) ? p : a));
      const speed = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / (b.t - a.t);
      const hit = at(face.t), vIn = speed(at(face.t - 0.1), hit), vOut = speed(hit, at(face.t + 0.1));
      assert.ok(vOut < vIn && vOut > 0.4 * vIn, `off the face at ${vOut.toFixed(1)} m/s, in at ${vIn.toFixed(1)}: pace lost, but a real rebound`);
      // it came back: toward the tee, away from the rock
      const after = at(face.t + 0.1);
      assert.ok(Math.hypot(after.x - face.x, after.y - face.y) > 0.5 && after.y < face.y, 'back off the face');
      assert.ok(Math.hypot(r.end.x - face.x, r.end.y - face.y) > 15, 'it ends well away from the rock');
      assert.ok(pts[pts.length - 1].t < 40, 'it comes to rest');
      // where it ends the rules are the rules: in the lagoon it is a penalty drop on dry ground
      if (r.sim.events.some((e) => e.type === 'water')) {
        assert.equal(r.penalty, 1);
        assert.ok(!['water', 'ob', ...HARD].includes(g.surfaceAt(r.end.x, r.end.y)), `the drop is on dry turf (${g.surfaceAt(r.end.x, r.end.y)})`);
      }
      for (const p of pts) assert.ok(p.z >= g.terrain.h(p.x, p.y) - 0.02, `never inside the rock (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(2)})`);
    } finally {
      if (prev === undefined) delete process.env.SIMCLASH_GROUND; else process.env.SIMCLASH_GROUND = prev;
    }
  });
}

test('(b) the lineup sees the same rebound the game plays', () => {
  const g = stageGame('lagoon-island');
  const pred = predictShot(g, { club: 'I7', aimOffset: -14, bag: null });
  const r = stageGame('lagoon-island');
  r.setAimOffset(-14);
  const L = pred.launch;
  const shot = r.handleShot({ Speed: L.speedMph, VLA: L.vla, HLA: L.hla, TotalSpin: L.totalSpin, SpinAxis: L.spinAxis }, 'I7');
  const seen = (pred.events || []).find((e) => e.hard && e.wall && e.surface === 'rock');
  const played = shot.sim.events.find((e) => e.hard && e.wall);
  assert.ok(seen && played, `the preview names the face: ${JSON.stringify(pred.events)}`);
  assert.ok(Math.hypot(seen.x - played.x, seen.y - played.y, seen.z - played.z) < 1, 'where the game\'s ball meets it');
  assert.equal(pred.restSurface === 'water', shot.sim.events.some((e) => e.type === 'water'), 'and both go on into the lagoon, or neither');
});

// ---------------------------------------------------------------- (c) never inside, always at rest

test('(c) every stage: across a sweep of shots no ball is inside a solid or the ground, none rests on a set piece, every one stops', () => {
  const stages = [...C.STAGES.map((s) => s.id)];
  let shots = 0, hardHits = 0, propHits = 0;
  for (const id of stages) {
    for (const [club, o] of [['DR', {}], ['I7', {}], ['PW', {}], ['I7', { vla: 4, speed: 70 }]]) {
      for (const aim of [-35, -12, 0, 12, 35]) {
        const g = stageGame(id);
        g.setAimOffset(aim);
        const r = g.handleShot(swing(club, o), club);
        shots++;
        const name = `${id} ${club} aim ${aim}`;
        const pts = r.sim.points;
        assert.ok(pts[pts.length - 1].t < 59.9, `${name}: it stops`);
        for (const p of pts) {
          assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `${name}: finite`);
          // (the ground for a ball at that height: under a bridge's deck it is the ground below)
          const ground = g.terrain.hz ? g.terrain.hz(p.x, p.y, p.z + 0.05) : g.terrain.h(p.x, p.y);
          assert.ok(p.z >= ground - 0.05, `${name}: inside at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(2)}) under ${ground.toFixed(2)}`);
        }
        const last = pts[pts.length - 1];
        if (!r.penalty && !r.holed) {
          // (at its height: a ball under a raised screen or a bridge's deck is on the ground)
          assert.equal(g.terrain.solidAt ? g.terrain.solidAt(last.x, last.y, last.z + 0.05) : null, null, `${name}: at rest on a set piece (${r.lie})`);
        }
        const hard = r.sim.events.filter((e) => e.hard);
        hardHits += hard.length;
        propHits += hard.filter((e) => e.prop).length;
      }
    }
  }
  assert.ok(shots >= 280 && hardHits > 20, `${shots} shots, ${hardHits} hard contacts (${propHits} off set pieces)`);
});

// ---------------------------------------------------------------- (d) what was hit

test('(d) a ball into a harbour hut on Lagoon Island: its events name the wood and the hut, in flight and rolling', () => {
  const g = stageGame('lagoon-island');
  const hut = g.terrain.solids.solids.find((s) => s.kind === 'hut' && s.id === 'lagoon-island/hut-52');
  assert.ok(hut, 'the hut at the harbour is a solid');
  assert.equal(g.surfaceAt(hut.x, hut.y), 'wood');
  // flown into its wall from the west
  const from = { x: hut.x - 30, y: hut.y };
  const fly = simulateShot({ speedMph: 60, vla: 10, hla: 0, totalSpin: 2500, spinAxis: 0 }, from, 90, g.surfaceAt, { terrain: g.terrain });
  const wall = fly.events.find((e) => e.hard && e.wall);
  assert.ok(wall, JSON.stringify(fly.events));
  assert.deepEqual([wall.surface, wall.prop, wall.propKind], ['wood', hut.id, 'hut']);
  assert.ok(fly.end.x < hut.x - hut.r, 'it came back off the wall');
  // rolled into it
  const roll = simulateShot({ speedMph: 12, vla: 0, hla: 0, totalSpin: 0, spinAxis: 0 }, { x: hut.x - hut.r - 2, y: hut.y }, 90, g.surfaceAt, { terrain: g.terrain, putt: true });
  const knock = roll.events.find((e) => e.hard && e.wall);
  assert.ok(knock && knock.propKind === 'hut', JSON.stringify(roll.events));
  assert.ok(roll.end.x < hut.x - hut.r, 'a rolling ball comes off it too');
  // dropped on its roof: it bounces, rolls off and comes down beside it
  const drop = simulateShot({ speedMph: 30, vla: 55, hla: 0, totalSpin: 3000, spinAxis: 0 }, { x: hut.x - 13, y: hut.y }, 90, g.surfaceAt, { terrain: g.terrain });
  assert.ok(drop.events.some((e) => e.hard && e.propKind === 'hut' && !e.wall), `on the roof: ${JSON.stringify(drop.events)}`);
  assert.equal(g.terrain.solidAt(drop.end.x, drop.end.y), null, 'not left on the roof');
});

test('(d) the events say rock, and a ball at rest on rock lies on rock (graded as the rough)', () => {
  const sim = flat('rock', {}, 'PW');
  assert.ok(sim.events.filter((e) => e.type === 'bounce').every((e) => e.hard && e.surface === 'rock'));
  // a real shot's result, as if it had come to rest on rock: the grading reads it as the rough
  const { gradeShot } = require('../lib/arcade');
  const g = stageGame('lagoon-island');
  const r = g.handleShot(swing('PW'), 'PW');
  assert.equal(r.penalty, 0);
  const asRough = gradeShot({ result: { ...r, lie: 'rough' } }), asRock = gradeShot({ result: { ...r, lie: 'rock' } });
  assert.ok(asRock.reasons.includes('On the rocks'), JSON.stringify(asRock.reasons));
  assert.equal(asRock.grade, asRough.grade);
});

// ---------------------------------------------------------------- the data

test('the set pieces are measured from what the page draws: the GLB manifest, the bridge\'s deck', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'arcade', 'props', 'manifest.json'), 'utf8')).kinds;
  for (const [kind, def] of Object.entries(H.PROP_SOLIDS)) {
    assert.ok(def.shape === 'deck' || manifest[kind], `${kind}: a GLB to measure`);
    assert.ok(H.HARD_KINDS.includes(def.material), kind);
  }
  // a statue 11 m tall stands as its model does: the footprint scaled by heightM / the model's height
  const one = H.buildPropSolids({ props: [{ id: 's', kind: 'statue', x: 0, y: 0, rotDeg: 0, heightM: 11 }] }, { groundAt: () => 5 })[0];
  const k = 11 / manifest.statue.heightM;
  assert.ok(Math.abs(one.hu - manifest.statue.widthM * k / 2) < 1e-9 && Math.abs(one.top - (5 - 0.3 + 11)) < 1e-9);
  // prop-models.js builds the bridge with the deck this module stands for it
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'render', 'prop-models.js'), 'utf8');
  const B = H.BRIDGE;
  assert.ok(src.includes(`const L = ${B.L}, rise = ${B.RISE}, N = 10, W = ${B.W};`), 'the bridge is built L, RISE, W as lib/hard-surfaces.js says');
  assert.ok(src.includes(`const yAt = (z) => ${B.LIFT} + rise * (1 - (z / (L / 2)) ** 2);`) && src.includes(`new THREE.BoxGeometry(W, ${B.THICK}, len)`), 'and its deck so');
  // the rock line is the arcade look's: half way between where its cliff rock starts and is complete
  const look = fs.readFileSync(path.join(__dirname, '..', 'public', 'render', 'arcade-look.js'), 'utf8');
  const m = look.match(/cliff: \{[^}]*from: ([0-9.]+), to: ([0-9.]+)/);
  assert.ok(m && Math.abs((+m[1] + +m[2]) / 2 - H.ROCK_NZ) < 1e-9, 'ROCK_NZ is the look\'s');
});

test('the lineup\'s fast lookup answers as the course lookup does over the sea, the rock and the set pieces', () => {
  for (const id of ['lagoon-island', 'canyon-run', 'sky-fortress']) {
    const g = stageGame(id);
    const fast = cellSurfaceLookup(g.course, g.surfaceAt);
    const b = g.course.boundary;
    const xs = b.map((p) => p[0]), ys = b.map((p) => p[1]);
    let seed = 7, n = 0;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    for (let i = 0; i < 6000; i++) {
      const x = Math.min(...xs) + rnd() * (Math.max(...xs) - Math.min(...xs)), y = Math.min(...ys) + rnd() * (Math.max(...ys) - Math.min(...ys));
      const a = fast(x, y), r = g.surfaceAt(x, y);
      assert.equal(a, r, `${id} (${x.toFixed(2)}, ${y.toFixed(2)})`);
      if (H.isHard(r)) n++;
    }
    assert.ok(n > 10, `${id}: some of it is hard (${n})`);
  }
});

test('a drop is never made onto a hard face: the relief by the water goes to turf', () => {
  const g = stageGame('lagoon-island');
  assert.equal(g._playable(-17, 84), false, 'Skull Rock\'s face');
  assert.equal(g._playable(0, 0), true, 'the tee');
});
