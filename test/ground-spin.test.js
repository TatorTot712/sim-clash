'use strict';
// v4:ground the spin ground model.
//   lib/ground-spin.js   the bounce (rigid ball, Coulomb friction, spin at the contact
//                        point, tilted turf), skid to roll, the surface constants
//   lib/physics.js       simulateShot's opts.groundModel === 'spin' (the hooks)
// Off (the option absent, or anything but 'spin'): the simulator it was, to the last bit.
//
//   lib/game.js, lib/practice.js, lib/predict.js, lib/playability.js
//                        the developer switch: SIMCLASH_GROUND=spin in the environment
// Off (the option absent, or anything but 'spin'): the simulator it was, to the last bit.
//
// The calibration bands below are general golf knowledge, not measured data, and
// nothing here is verified against real-world bounces.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { simulateShot, groundModel, SURFACES, YD } = require('../lib/physics');
const S = require('../lib/ground-spin');
const G = require('../lib/gadgets');
const { Game } = require('../lib/game');
const { predictShot } = require('../lib/predict');
const { physicsOptions } = require('../lib/conditions');
const P = require('../lib/playability');

const R = S.R;
const D = Math.PI / 180;
const RPM = 2 * Math.PI / 60;
const L = (speedMph, vla, totalSpin, spinAxis = 0, hla = 0) => ({ speedMph, vla, hla, totalSpin, spinAxis });
// the reference shots: ball speed mph, launch deg, spin rpm
const TOUR_DR = L(167, 10.9, 2686);
const AM_DR = L(145.6, 10.0, 2549);
const WOOD3 = L(158, 9.2, 3655);
const IRON5 = L(132, 12.1, 5361);
const IRON7 = L(120, 16.3, 7097);
const IRON9 = L(109, 20.4, 8647);
const PW = L(102, 24.2, 9304);
const SW = L(88, 30, 10500);
const RUNNER = L(80, 12, 2500);
const RUNNER_SPUN = L(80, 12, 6000);
const PUTT = L(6, 0, 0);

const flat = { h: () => 0, grad: () => ({ dx: 0, dy: 0 }) };
const on = (surface) => () => surface;
const fly = (launch, surface, opts = {}, aim = 0) => simulateShot(launch, { x: 0, y: 0 }, aim, typeof surface === 'function' ? surface : on(surface), opts);
const spin = (launch, surface, opts = {}, aim = 0) => fly(launch, surface, { groundModel: 'spin', ...opts }, aim);
const run = (r) => r.totalYd - r.carryYd;          // yd past the pitch mark; negative: it came back
const endT = (r) => r.points[r.points.length - 1].t;
const bounces = (r) => r.events.filter((e) => e.type === 'bounce').length;
const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: ${got} (expected ${want} +/- ${tol})`);
const within = (got, lo, hi, what) => assert.ok(got >= lo && got <= hi, `${what}: ${got.toFixed(2)} (band ${lo} to ${hi})`);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a) => Math.hypot(a.x, a.y, a.z);
// kinetic energy per unit mass, translation + rotation (I = 2/5 m R^2)
const energy = (v, w) => 0.5 * dot(v, v) + 0.2 * R * R * dot(w, w);
// a hard flat plate: no tilt, constant restitution e, friction mu, a rigid grip, no grass
const plateOf = (e, mu, more = {}) => ({ tilt: 0, e: 1, eFlat: e, mu, grip: 1, drag: 0, face: false, ...more });
const UP = { x: 0, y: 0, z: 1 };

// ---------------------------------------------------------------- off: nothing changes

test('without the option the hooks are inert: the table model, to the last bit', () => {
  const hill = { h: (x, y) => 0.03 * x + 0.02 * y, grad: () => ({ dx: 0.03, dy: 0.02 }) };
  const mixed = (x, y) => (y > 200 ? 'green' : y > 150 ? 'bunker' : x > 20 ? 'rough' : 'fairway');
  const shots = [
    [TOUR_DR, 'fairway', {}], [L(120, 16.3, 7097, -7, -2), 'fairway', {}], [PW, 'green', {}], [SW, 'green', { firmness: 0.2, greenStimp: 12 }],
    [RUNNER, 'rough', { firmness: 1 }], [IRON5, 'bunker', {}], [IRON7, mixed, { terrain: hill }], [AM_DR, mixed, { bounceScale: 2.2, keepScale: 1.5, rollScale: 0.25 }],
    [PW, 'green', { ripBackYd: 20 }], [PUTT, 'green', { pin: { x: 0, y: 3 } }],
  ];
  for (const [launch, surface, opts] of shots) {
    const plain = fly(launch, surface, opts);
    assert.ok(!('groundModel' in opts));
    for (const off of [undefined, null, '', 'table', 'SPIN', true, 1]) {
      assert.deepEqual(fly(launch, surface, { ...opts, groundModel: off }), plain, `groundModel: ${String(off)}`);
    }
  }
  // the table model's own numbers have not moved (lib/physics.js before the hooks)
  const dr = fly(TOUR_DR, 'fairway');
  near(dr.carryYd, 278.8, 0.05, 'tour driver carry');
  near(dr.totalYd, 300.7, 0.05, 'tour driver total');
  near(run(fly(IRON7, 'green')), -1.7, 0.05, 'the table model zips a 7-iron back');
  // and the option does something
  assert.notDeepEqual(spin(TOUR_DR, 'fairway'), dr);
});

test('the flight to the first landing is the same flight in both models', () => {
  for (const [launch, surface] of [[TOUR_DR, 'fairway'], [L(120, 16.3, 7097, 9, 3), 'green'], [SW, 'bunker'], [RUNNER, 'rough']]) {
    const a = fly(launch, surface), b = spin(launch, surface);
    assert.equal(b.carryYd, a.carryYd);
    assert.equal(b.flightTime, a.flightTime);
    assert.equal(b.apexFt, a.apexFt);
    assert.deepEqual(b.land, a.land);
    // carryOnly ends at that landing: nothing of the ground model is left in it
    assert.deepEqual(spin(launch, surface, { carryOnly: true }), fly(launch, surface, { carryOnly: true }));
  }
});

// ---------------------------------------------------------------- the bounce

test('restitution falls with impact speed (after Penner 2002, constants as commonly quoted)', () => {
  near(S.restitution(0), 0.510, 1e-12, 'e(0)');
  near(S.restitution(10), 0.510 - 0.375 + 0.0903, 1e-12, 'e(10)');
  near(S.restitution(20), 0.510 - 0.75 + 0.3612, 1e-12, 'e(20)');
  assert.equal(S.restitution(20.01), 0.120);
  assert.equal(S.restitution(60), 0.120);
  for (let v = 0.5; v <= 60; v += 0.5) assert.ok(S.restitution(v) <= S.restitution(v - 0.5) + 1e-12, `not rising at ${v} m/s`);
});

test('2D grip: the ball leaves rolling, vt\' = (5 vt - 2 R w) / 7', () => {
  const plate = plateOf(0.3, 0.4);
  // travelling +y, backspin w about +x (right of travel)
  for (const [vt, vn, rpm] of [[10, 12, 3000], [6, 15, 9000], [4, 10, 0], [8, 9, -2500], [2, 20, 11000]]) {
    const w = rpm * RPM;
    assert.ok(Math.abs(vt + R * w) <= 3.5 * 0.4 * 1.3 * vn, 'inside the grip limit');
    const b = S.bounce({ x: 0, y: vt, z: -vn }, { x: w, y: 0, z: 0 }, UP, plate);
    assert.equal(b.grip, true);
    assert.equal(b.beta, 0);
    near(b.v.y, (5 * vt - 2 * R * w) / 7, 1e-12, 'tangential speed out');
    near(b.v.z, 0.3 * vn, 1e-12, 'normal speed out');
    near(b.v.x, 0, 1e-12, 'no sideways speed');
    near(b.w.x, (2 * w - 5 * vt / R) / 7, 1e-9, 'spin out');
    // rolling: the contact point is at rest along the ground
    near(b.v.y + R * b.w.x, 0, 1e-12, 'contact point speed');
  }
  // enough backspin and it comes back; none and it keeps 5/7
  assert.ok(S.bounce({ x: 0, y: 6, z: -15 }, { x: 9000 * RPM, y: 0, z: 0 }, UP, plate).v.y < 0);
  near(S.bounce({ x: 0, y: 7, z: -15 }, { x: 0, y: 0, z: 0 }, UP, plate).v.y, 5, 1e-12, 'no spin: 5/7');
});

test('2D slide: past the friction limit the ball loses mu (1 + e) vn and keeps slipping', () => {
  const e = 0.3, mu = 0.4;
  const plate = plateOf(e, mu);
  for (const [vt, vn, rpm] of [[30, 3, 2000], [20, 2, 6000], [12, 1, 9000]]) {
    const w = rpm * RPM;
    assert.ok(vt + R * w > 3.5 * mu * (1 + e) * vn, 'outside the grip limit');
    const b = S.bounce({ x: 0, y: vt, z: -vn }, { x: w, y: 0, z: 0 }, UP, plate);
    assert.equal(b.grip, false);
    near(b.v.y, vt - mu * (1 + e) * vn, 1e-12, 'tangential speed out');
    near(b.v.z, e * vn, 1e-12, 'normal speed out');
    near(b.w.x, w - 2.5 / R * mu * (1 + e) * vn, 1e-9, 'spin out');
    assert.ok(b.v.y + R * b.w.x > 0, 'still slipping forward');
  }
  // topspin faster than rolling: friction drives the ball on
  const top = S.bounce({ x: 0, y: 5, z: -1 }, { x: -9000 * RPM, y: 0, z: 0 }, UP, plate);
  assert.equal(top.grip, false);
  near(top.v.y, 5 + mu * (1 + e) * 1, 1e-12, 'pushed forward');
  // the two cases meet at the limit |slip| = 7/2 mu (1 + e) vn
  const vn = 4, slip = 3.5 * mu * (1 + e) * vn;
  const a = S.bounce({ x: 0, y: slip - 1e-9, z: -vn }, { x: 0, y: 0, z: 0 }, UP, plate);
  const c = S.bounce({ x: 0, y: slip + 1e-9, z: -vn }, { x: 0, y: 0, z: 0 }, UP, plate);
  assert.deepEqual([a.grip, c.grip], [true, false]);
  near(a.v.y, c.v.y, 1e-8, 'continuous at the limit');
});

test('3D: the same bounce on any heading and any slope; spin about the normal alone does nothing on a plate', () => {
  const plate = plateOf(0.25, 0.5);
  const ref = S.bounce({ x: 0, y: 9, z: -14 }, { x: 5000 * RPM, y: 0, z: 0 }, UP, plate);
  // rotate the whole problem about z by a heading, then tip it onto a slope about x
  for (const head of [0, 37, 90, 211]) for (const tip of [0, 12, 20]) {
    const c = Math.cos(head * D), s = Math.sin(head * D), ct = Math.cos(tip * D), st = Math.sin(tip * D);
    const rot = (p) => {
      const x = p.x * c + p.y * s, y = -p.x * s + p.y * c, z = p.z;       // heading (clockwise from north)
      return { x, y: y * ct - z * st, z: y * st + z * ct };              // slope
    };
    const b = S.bounce(rot({ x: 0, y: 9, z: -14 }), rot({ x: 5000 * RPM, y: 0, z: 0 }), rot(UP), plate);
    const v = rot(ref.v), w = rot(ref.w);
    for (const k of ['x', 'y', 'z']) { near(b.v[k], v[k], 1e-9, `v.${k}`); near(b.w[k], w[k], 1e-7, `w.${k}`); }
  }
  // spin about the vertical does not move the contact point of a ball on level, untilted ground
  const side = S.bounce({ x: 0, y: 9, z: -14 }, { x: 5000 * RPM, y: 0, z: 3000 * RPM }, UP, plate);
  near(side.v.x, 0, 1e-12, 'no kick');
  near(side.v.y, ref.v.y, 1e-12, 'same forward speed');
  near(side.w.z, 3000 * RPM, 1e-9, 'the spin about the normal is kept');
  // a backspin axis that is not square to the landing direction is what kicks the ball
  // sideways: the ball below travels +y, its backspin is about an axis turned 20 deg
  const a = 20 * D;
  const skew = S.bounce({ x: 0, y: 9, z: -14 }, { x: 5000 * RPM * Math.cos(a), y: 5000 * RPM * Math.sin(a), z: 0 }, UP, plate);
  assert.ok(Math.abs(skew.v.x) > 0.5, `kicked ${skew.v.x.toFixed(2)} m/s sideways`);
});

test('grip fraction: compliant turf takes a share of the rigid grip, the ball leaves slipping, and the grass scrubs spin', () => {
  // travelling +y with backspin, well inside the friction limit
  const vt = 8, vn = 14, w = 6000 * RPM, slip = vt + R * w;
  const rigid = S.bounce({ x: 0, y: vt, z: -vn }, { x: w, y: 0, z: 0 }, UP, plateOf(0.3, 0.6));
  near(rigid.v.y, vt - 2 / 7 * slip, 1e-12, 'grip 1 is the rigid result');
  for (const g of [0.75, 0.5, 0.15]) {
    const b = S.bounce({ x: 0, y: vt, z: -vn }, { x: w, y: 0, z: 0 }, UP, plateOf(0.3, 0.6, { grip: g }));
    assert.equal(b.grip, true);
    near(b.v.y, vt - g * 2 / 7 * slip, 1e-12, `grip ${g}: tangential speed out`);
    near(b.v.z, 0.3 * vn, 1e-12, 'the normal bounce is the same');
    // the spin friction left, then the share the grass does not scrub off
    near(b.w.x, (w - 2.5 / R * g * 2 / 7 * slip) * g, 1e-9, `grip ${g}: spin out`);
    assert.ok(b.v.y > rigid.v.y, 'less of the backspin is turned into braking');
    assert.ok(energy(b.v, b.w) < energy({ x: 0, y: vt, z: -vn }, { x: w, y: 0, z: 0 }), 'and no energy is added');
  }
  // the friction limit still holds: past it the ball slides, whatever the grip
  const slide = S.bounce({ x: 0, y: 30, z: -1 }, { x: w, y: 0, z: 0 }, UP, plateOf(0.3, 0.4, { grip: 0.5 }));
  assert.equal(slide.grip, false);
  near(slide.v.y, 30 - 0.4 * 1.3 * 1, 1e-12, 'mu (1 + e) vn');
  // with a grip under 1 the limit is reached at a larger slip: grip * 2/7 * slip = mu (1 + e) vn
  const edge = 0.4 * 1.3 * 4 / (0.5 * 2 / 7);
  const a = S.bounce({ x: 0, y: edge - 1e-9, z: -4 }, { x: 0, y: 0, z: 0 }, UP, plateOf(0.3, 0.4, { grip: 0.5 }));
  const c = S.bounce({ x: 0, y: edge + 1e-9, z: -4 }, { x: 0, y: 0, z: 0 }, UP, plateOf(0.3, 0.4, { grip: 0.5 }));
  assert.deepEqual([a.grip, c.grip], [true, false]);
  near(a.v.y, c.v.y, 1e-8, 'continuous at the limit');
});

test('drag: the grass takes a share of the pace along the ground as the ball comes in, all of it only at pace', () => {
  const grass = plateOf(0.3, 0.6, { drag: 0.25 });
  // fast: the full share comes off the incoming pace, then the rigid bounce (no spin: 5/7)
  const fast = S.bounce({ x: 0, y: 20, z: -15 }, { x: 0, y: 0, z: 0 }, UP, grass);
  near(fast.v.y, 5 / 7 * 20 * 0.75, 1e-12, 'fast');
  near(fast.v.z, 0.3 * 15, 1e-12, 'the normal bounce is untouched');
  // slow: in proportion to pace over DRAG_V
  const slow = S.bounce({ x: 0, y: S.DRAG_V / 2, z: -3 }, { x: 0, y: 0, z: 0 }, UP, grass);
  near(slow.v.y, 5 / 7 * S.DRAG_V / 2 * (1 - 0.25 / 2), 1e-12, 'slow');
  // it does not touch the spin's pull: a wedge still comes back, and comes back sooner
  const wedge = S.bounce({ x: 0, y: 6, z: -15 }, { x: 9000 * RPM, y: 0, z: 0 }, UP, grass);
  near(wedge.v.y, (5 * 6 * 0.75 - 2 * R * 9000 * RPM) / 7, 1e-12, 'backspin against less pace');
  assert.equal(S.DRAG_V, 6);
});

test('tilt: a fixed tilt for a steep, hard landing, none for a skimming or a gentle one, never past facing the ball', () => {
  const turf = { tilt: 20, e: 1, eFlat: null, mu: 0.4, grip: 1, drag: 0, face: false };
  const at = (speed, deg, s = turf) => S.bounce({ x: 0, y: speed * Math.cos(deg * D), z: -speed * Math.sin(deg * D) }, { x: 0, y: 0, z: 0 }, UP, s);
  assert.deepEqual([S.TILT_LO, S.TILT_HI, S.TILT_VN], [8, 22, 4]);
  // by landing angle: nothing at TILT_LO or under, all of it from TILT_HI, a smooth step between
  for (const deg of [0.5, 2, 5, 8]) assert.equal(at(50, deg).beta, 0, `${deg} deg: flat ground`);
  for (const deg of [22, 30, 45, 60]) near(at(30, deg).beta / D, 20, 1e-9, `${deg} deg: all of it`);
  near(at(30, 15).beta / D, 20 * 0.5, 1e-9, 'half way up the step');
  let last = 0;
  for (let deg = 8; deg <= 22; deg += 0.5) { const b = at(40, deg).beta; assert.ok(b >= last, 'rising with angle'); last = b; }
  near(S.tiltShare(15, 10), 0.5, 1e-12, 'tiltShare');
  assert.equal(S.tiltShare(8, 10), 0);
  assert.equal(S.tiltShare(40, 10), 1);
  // by normal impact speed: in proportion under TILT_VN
  near(at(2 / Math.sin(45 * D), 45).beta / D, 20 * 2 / 4, 1e-9, '2 m/s into the ground: half of it');
  near(S.tiltShare(40, 1), 0.25, 1e-12, 'tiltShare');
  // never past the angle that faces the ball squarely
  near(at(60, 80).beta / D, 10, 1e-9, 'squarely facing a ball at 80 deg');
  assert.equal(at(25, 45, plateOf(0.3, 0.4)).beta, 0);
  // a ball dropping straight down has no direction to tilt toward
  const drop = S.bounce({ x: 0, y: 0, z: -20 }, { x: 0, y: 0, z: 0 }, UP, turf);
  assert.equal(drop.beta, 0);
  near(drop.v.z, 20 * S.restitution(20), 1e-12, 'straight back up');
  // the tilted surface faces the ball: more of the speed is normal to it, and a spinless
  // ball leaves slower along the ground than off flat ground (5/7 of 10 cos 45)
  const flatOut = at(10, 45, { ...turf, tilt: 0 }), tilted = at(10, 45);
  near(flatOut.v.y, 5 / 7 * 10 * Math.cos(45 * D), 1e-12, 'flat');
  assert.ok(tilted.v.y < flatOut.v.y - 0.5 && tilted.v.z > flatOut.v.z, 'tilted: slower forward, higher');
  // sand faces the ball squarely at any angle, and a spinless ball comes straight back along its path
  for (const deg of [0.5, 12, 40, 70]) {
    const faced = at(40, deg, { ...turf, tilt: 90, face: true });
    near(faced.beta / D, 90 - deg, 1e-9, 'faces the ball');
    near(faced.v.y * Math.sin(deg * D), -faced.v.z * Math.cos(deg * D), 1e-9, 'back along the way it came');
  }
});

test('energy never increases at a bounce, on any surface at any firmness', () => {
  let n = 0, grips = 0, worst = -Infinity;
  for (const firmness of [0, 0.5, 1]) {
    const table = groundModel(firmness, 10.5).s;
    const turf = S.turf(table, firmness);
    for (const name of ['green', 'tee', 'fairway', 'rough', 'bunker', 'ob']) {
      const s = turf.get(table[name]);
      assert.ok(s, `${name} has spin constants`);
      for (const speed of [2, 5, 10, 20, 30, 45, 60]) for (const ang of [10, 25, 40, 55, 70, 85])
        for (const rpm of [-4000, -1000, 0, 2500, 6000, 9000, 12000]) for (const axisTilt of [-45, -20, 0, 20, 45])
          for (const slope of [0, 8, 20]) for (const slopeDir of [0, 90, 180, 270]) {
            const n3 = { x: Math.sin(slope * D) * Math.cos(slopeDir * D), y: Math.sin(slope * D) * Math.sin(slopeDir * D), z: Math.cos(slope * D) };
            const v = { x: 0, y: speed * Math.cos(ang * D), z: -speed * Math.sin(ang * D) };
            if (dot(v, n3) >= 0) continue;              // moving away from this slope: no contact
            const om = rpm * RPM;
            const w = { x: Math.cos(axisTilt * D) * om, y: 0, z: Math.sin(axisTilt * D) * om };
            const b = S.bounce(v, w, n3, s);
            for (const q of [b.v.x, b.v.y, b.v.z, b.w.x, b.w.y, b.w.z, b.beta, b.e]) assert.ok(Number.isFinite(q), 'finite');
            const gain = energy(b.v, b.w) - energy(v, w);
            if (gain > worst) worst = gain;
            assert.ok(gain <= 1e-9, `${name} f=${firmness} ${speed} m/s ${ang} deg ${rpm} rpm axis ${axisTilt} slope ${slope}/${slopeDir}: energy +${gain}`);
            assert.ok(b.e >= 0 && b.e <= 1);
            if (b.grip) grips++;
            n++;
          }
    }
  }
  assert.ok(n > 100000 && grips > 1000 && n - grips > 1000, `${n} bounces, ${grips} gripped`);
  assert.ok(worst < 0, 'every bounce lost some');
  // skid to roll is a loss too
  for (const rpm of [-3000, 0, 4000, 11000]) for (const vt of [-3, 0.5, 4, 12]) {
    const v = { x: 0.4, y: vt, z: 0 }, w = { x: rpm * RPM, y: 30, z: 50 };
    const g = S.settle(v, w, UP);
    assert.ok(energy(g, S.rollingSpin(g, UP)) <= energy(v, { x: w.x, y: w.y, z: 0 }) + 1e-9);
  }
  // and so is a whole landing, whichever way it goes on: a bounce, a skip, a roll
  const turf = S.turf(SURFACES, 0.5);
  const kinds = { bounce: 0, skip: 0, roll: 0 };
  for (const name of ['green', 'fairway', 'rough', 'bunker']) for (const speed of [3, 12, 25, 45, 70]) for (const ang of [0.5, 3, 9, 20, 45, 80])
    for (const rpm of [0, 2500, 9000]) for (const bounces of [1, 3, S.MAX_BOUNCES]) {
      const v = { x: 0, y: speed * Math.cos(ang * D), z: -speed * Math.sin(ang * D) };
      const out = S.land(v, UP, rpm * RPM, { x: 1, y: 0, z: 0 }, turf.get(SURFACES[name]), { bounceScale: 1, keepScale: 1, bounces, ripMax: 0, ripKeep: 0.55 });
      const w = { x: out.axis.x * out.omega, y: out.axis.y * out.omega, z: out.axis.z * out.omega };
      assert.ok(energy(out.vel, w) <= energy(v, { x: rpm * RPM, y: 0, z: 0 }) + 1e-9, `${name} ${speed} m/s ${ang} deg ${rpm} rpm, landing ${bounces}`);
      kinds[out.roll ? 'roll' : out.vel.z === S.REBOUND_MIN ? 'skip' : 'bounce']++;
    }
  assert.ok(kinds.bounce > 50 && kinds.skip > 10 && kinds.roll > 50, JSON.stringify(kinds));
});

test('skid to roll in one step: v = (5 vt - 2 R w) / 7 along the ground, then the ball is rolling', () => {
  for (const [vt, rpm] of [[5, 0], [5, 3000], [2, 9000], [0, 6000], [3, -4000]]) {
    const w = rpm * RPM;
    const g = S.settle({ x: 0, y: vt, z: 1.2 }, { x: w, y: 0, z: 0 }, UP);
    near(g.y, (5 * vt - 2 * R * w) / 7, 1e-12, 'roll speed');
    near(g.z, 0, 1e-12, 'along the ground');
    const rw = S.rollingSpin(g, UP);
    near(g.y + R * rw.x, 0, 1e-12, 'no slip');
  }
  assert.ok(S.settle({ x: 0, y: 2, z: 0 }, { x: 9000 * RPM, y: 0, z: 0 }, UP).y < 0, 'a spinning wedge comes back');
});

test('land(): the spin handed on is a rate and a unit axis; topspin after a grip bounce; zero spin is safe', () => {
  const fairway = S.turf(SURFACES, 0.5).get(SURFACES.fairway);
  const o = { bounceScale: 1, keepScale: 1, bounces: 1, ripMax: 0, ripKeep: 0.55 };
  const right = { x: 1, y: 0, z: 0 };
  // a drive: backspin in, bounces on, topspin out (axis LEFT of travel), still going forward
  const d = S.land({ x: 0, y: 22.7, z: -17.9 }, UP, 2039 * RPM, right, fairway, o);
  assert.equal(d.roll, false);
  assert.ok(d.vel.y > 3 && d.vel.z >= S.REBOUND_MIN, `out (${d.vel.y.toFixed(1)}, ${d.vel.z.toFixed(1)})`);
  near(len(d.axis), 1, 1e-12, 'unit axis');
  assert.ok(d.omega > 0 && d.axis.x < -0.99, 'topspin');
  // no spin and no tangential speed: nothing to make an axis from
  const z = S.land({ x: 0, y: 0, z: -12 }, UP, 0, right, fairway, o);
  assert.equal(z.omega, 0);
  assert.deepEqual(z.axis, right);
  for (const q of [z.vel.x, z.vel.y, z.vel.z]) assert.ok(Number.isFinite(q));
  // too little rebound, or the last bounce: rolling along the ground, with the spin of a rolling ball
  for (const [vel, n] of [[{ x: 0, y: 3, z: -1 }, 1], [{ x: 0, y: 22.7, z: -17.9 }, S.MAX_BOUNCES]]) {
    const r = S.land(vel, UP, 1000 * RPM, right, fairway, { ...o, bounces: n });
    assert.equal(r.roll, true);
    assert.equal(r.vel.z, 0);
    near(r.omega, Math.hypot(r.vel.x, r.vel.y) / R, 1e-9, 'rolling spin');
    assert.ok(r.axis.x < -0.99, 'about the axis a rolling ball turns on');
  }
  assert.equal(S.REBOUND_MIN, 0.7);
  assert.equal(S.MAX_BOUNCES, 6);
});

test('land(): a ball too fast to roll skips on, a hop of REBOUND_MIN taken out of its pace', () => {
  const fairway = S.turf(SURFACES, 0.5).get(SURFACES.fairway);
  const o = { bounceScale: 1, keepScale: 1, bounces: 1, ripMax: 0, ripKeep: 0.55 };
  const right = { x: 1, y: 0, z: 0 };
  assert.equal(S.SKIP_PACE, 25);
  // a topped drive's first touch: 50 m/s at half a degree
  const vin = { x: 0, y: 50, z: -0.45 };
  const b = S.bounce(vin, { x: 0, y: 0, z: 0 }, UP, fairway);
  assert.ok(b.v.z < S.REBOUND_MIN && b.v.y > S.SKIP_PACE, 'no bounce in it, and too much pace to roll');
  near(b.v.y, 50 * (1 - fairway.drag), 0.5, 'the grass took its share');
  const skip = S.land(vin, UP, 0, right, fairway, o);
  assert.equal(skip.roll, false);
  assert.equal(skip.vel.z, S.REBOUND_MIN);
  near(Math.hypot(skip.vel.y, skip.vel.z), Math.hypot(b.v.y, b.v.z), 1e-9, 'the same speed: the hop is not free');
  // the same touch at a pace turf can hold, or on the last landing: it rolls
  assert.equal(S.land({ x: 0, y: 20, z: -0.45 }, UP, 0, right, fairway, o).roll, true);
  assert.equal(S.land(vin, UP, 0, right, fairway, { ...o, bounces: S.MAX_BOUNCES }).roll, true);
});

test('the surface constants: every table surface but water, scaled by firmness; gadget ground is a plate', () => {
  const std = S.turf(SURFACES, 0.5);
  // (hard: the hard kinds follow the turf, lib/hard-surfaces.js)
  assert.deepEqual([...std.keys()].map((k) => Object.keys(SURFACES).find((n) => SURFACES[n] === k)), ['green', 'tee', 'fairway', 'rough', 'bunker', 'ob', 'rock', 'stone', 'path', 'wood', 'metal']);
  for (const name of ['green', 'tee', 'fairway', 'rough', 'bunker', 'ob']) {
    assert.deepEqual(std.get(SURFACES[name]), { ...S.SPIN_SURFACES[name], eFlat: null, face: name === 'bunker' });
  }
  // hard: a rigid face, the table's own restitution, flat with speed
  for (const name of ['rock', 'stone', 'path', 'wood', 'metal']) {
    const h = S.SPIN_SURFACES[name];
    assert.deepEqual(std.get(SURFACES[name]), { tilt: 0, e: 1, eFlat: SURFACES[name].e, mu: h.mu, grip: h.grip, drag: 0, face: false });
  }
  assert.equal(S.turf(SURFACES, 0.5), std, 'cached');
  assert.equal(S.turf(SURFACES, undefined), std);
  // greens grip most, fairway less, rough least; only sand faces the ball
  const c = S.SPIN_SURFACES;
  assert.ok(c.green.grip === 1 && c.green.grip > c.fairway.grip && c.fairway.grip > c.rough.grip && c.rough.grip > 0);
  assert.deepEqual(c.tee, c.fairway);
  assert.deepEqual(c.ob, c.rough);
  assert.deepEqual(Object.keys(c).filter((k) => c[k].face), ['bunker']);
  const firmT = groundModel(1, 10.5).s, softT = groundModel(0, 10.5).s;
  const firm = S.turf(firmT, 1).get(firmT.fairway), soft = S.turf(softT, 0).get(softT.fairway), mid = std.get(SURFACES.fairway);
  // firm ground gives way less, kicks up more, grips and drags less; soft the other way
  assert.ok(firm.tilt < mid.tilt && mid.tilt < soft.tilt);
  assert.ok(firm.e > mid.e && mid.e > soft.e);
  assert.ok(firm.mu < mid.mu && mid.mu < soft.mu);
  assert.ok(firm.drag < mid.drag && mid.drag < soft.drag);
  assert.equal(firm.grip, mid.grip);
  near(firm.tilt, mid.tilt * (1 - S.FIRM.tilt), 1e-12, 'firm tilt');
  near(soft.e, mid.e * (1 - S.SOFT.e), 1e-12, 'soft restitution');
  near(soft.drag, mid.drag * (1 + S.SOFT.drag), 1e-12, 'soft drag');
  // the green's stimp changes the table (its rolling resistance), not the bounce
  const fast = groundModel(0.5, 13).s;
  assert.deepEqual(S.turf(fast, 0.5).get(fast.green), std.get(SURFACES.green));
  // ice: flat, rigid, its own restitution, slick, no grass
  assert.deepEqual(S.plate({ e: 0.45, keep: 0.85, roll: 0.3, spinBite: 0 }), { tilt: 0, e: 1, eFlat: 0.45, mu: 0.15000000000000002, grip: 1, drag: 0, face: false });
});

// ---------------------------------------------------------------- calibration bands
// General golf knowledge, not measured data. Flat ground, firmness 0.5, stimp 10.5.

test('band: drivers on fairway run 12 to 25 yd (tour) and 15 to 30 yd (amateur)', () => {
  within(run(spin(TOUR_DR, 'fairway')), 12, 25, 'tour driver 167 / 10.9 / 2686');
  within(run(spin(AM_DR, 'fairway')), 15, 30, 'amateur driver 145.6 / 10.0 / 2549');
});

test('band: a 7-iron on a green finishes 1 to 6 yd past its pitch mark', () => {
  within(run(spin(IRON7, 'green')), 1, 6, '7-iron 120 / 16.3 / 7097');
});

test('band: a pitching wedge on a green finishes between 3 yd back and 2 yd forward', () => {
  within(run(spin(PW, 'green')), -3, 2, 'PW 102 / 24.2 / 9304');
});

test('band: a full sand wedge on a green comes back 0 to 5 yd', () => {
  within(run(spin(SW, 'green')), -5, 0, 'SW 88 / 30 / 10500');
});

// With a rigid grip (grip 1) these three could not be met with the drivers in their bands:
// the 7-iron ran about 3 yd. Fairway turf that takes half the rigid grip lets them release.
test('band: irons on fairway release: 7-iron 5 to 12 yd, 9-iron 3 to 8, pitching wedge 2 to 6', () => {
  within(run(spin(IRON7, 'fairway')), 5, 12, '7-iron 120 / 16.3 / 7097');
  within(run(spin(IRON9, 'fairway')), 3, 8, '9-iron 109 / 20.4 / 8647');
  within(run(spin(PW, 'fairway')), 2, 6, 'PW 102 / 24.2 / 9304');
  // and each releases more on fairway than it does on a green
  for (const [name, launch] of Object.entries({ IRON7, IRON9, PW })) {
    const fw = run(spin(launch, 'fairway')), gr = run(spin(launch, 'green'));
    assert.ok(fw > gr + 2, `${name}: fairway ${fw.toFixed(1)} yd, green ${gr.toFixed(1)} yd`);
  }
});

test('band: the amateur driver has room under the top of its band', () => {
  within(run(spin(AM_DR, 'fairway')), 15, 27, 'amateur driver 145.6 / 10.0 / 2549');
});

test('band: a low-spin runner runs clearly farther than the same shot with spin', () => {
  const low = run(spin(RUNNER, 'fairway')), high = run(spin(RUNNER_SPUN, 'fairway'));
  assert.ok(low > 1.3 * high && low - high > 5, `2500 rpm runs ${low.toFixed(1)} yd, 6000 rpm ${high.toFixed(1)} yd`);
});

test('band: a low runner landing on a green runs 15 to 30 yd, and a drive landing on one no farther than that', () => {
  within(run(spin(RUNNER, 'green')), 15, 30, 'runner 80 / 12 / 2500');
  within(run(spin(TOUR_DR, 'green')), 8, 30, 'tour driver');
  within(run(spin(AM_DR, 'green')), 8, 30, 'amateur driver');
});

test('band: sand stops the ball within 2 yd of where it lands', () => {
  for (const [name, launch] of Object.entries({ TOUR_DR, AM_DR, WOOD3, IRON5, IRON7, PW, SW, RUNNER, RUNNER_SPUN })) {
    for (const firmness of [0, 0.5, 1]) {
      const r = spin(launch, 'bunker', { firmness });
      within(run(r), -2, 2, `${name} in sand at firmness ${firmness}`);
      assert.equal(bounces(r), 1, `${name}: it does not bounce out`);
    }
  }
});

test('band: rough gives about half the fairway run-out or less', () => {
  for (const [name, launch] of Object.entries({ TOUR_DR, AM_DR, WOOD3, IRON5, RUNNER })) {
    const fw = run(spin(launch, 'fairway')), ro = run(spin(launch, 'rough'));
    assert.ok(ro >= 0 && ro <= 0.5 * fw, `${name}: rough ${ro.toFixed(1)} yd, fairway ${fw.toFixed(1)} yd`);
  }
});

test('rough does not spin a ball back', () => {
  for (const [name, launch] of Object.entries({ IRON7, IRON9, PW, SW, LW: L(75, 34, 10800) })) {
    for (const firmness of [0, 0.5, 1]) {
      const ro = run(spin(launch, 'rough', { firmness })), fw = run(spin(launch, 'fairway', { firmness }));
      assert.ok(ro >= 0 && ro < fw, `${name} in rough at firmness ${firmness}: ${ro.toFixed(2)} yd (fairway ${fw.toFixed(2)})`);
    }
  }
});

// ---------------------------------------------------------------- topped and thin shots

test('a topped ball scuttles: it never hops, loses pace at every touch, and neither stops dead nor runs for ever', () => {
  const top = (r) => Math.max(0, ...r.points.filter((p) => p.t > r.flightTime + 0.01).map((p) => p.z));   // highest after the first touch, m
  let n = 0, highest = 0, skipped = 0;
  for (let mph = 60; mph <= 140; mph += 10) for (const vla of [0, 0.5, 1, 2, 3, 3.9]) for (const totalSpin of [0, 500, 1500, 3000]) {
    const launch = L(mph, vla, totalSpin);
    const what = `${mph} mph ${vla} deg ${totalSpin} rpm`;
    const r = spin(launch, 'fairway'), old = fly(launch, 'fairway');
    highest = Math.max(highest, top(r));
    assert.ok(top(r) <= 0.55, `${what}: ${top(r).toFixed(2)} m off the ground after its first touch`);
    // not dead, not away: it runs on, and its total is of the table model's order
    assert.ok(run(r) > 25, `${what}: runs ${run(r).toFixed(1)} yd`);
    assert.ok(r.totalYd > 0.28 * old.totalYd && r.totalYd < 2.5 * old.totalYd && r.totalYd < 230, `${what}: ${r.totalYd.toFixed(0)} yd (table ${old.totalYd.toFixed(0)})`);
    if (bounces(r) > 1) skipped++;
    n++;
  }
  assert.equal(n, 216);
  assert.ok(highest > 0.02, 'some of them do leave the ground');
  assert.ok(skipped > 150, `${skipped} of ${n} touch the ground more than once before they roll`);
  // one of them, touch by touch: every touch is slower than the last, and the hops stay ankle high
  const r = spin(L(120, 0.5, 1000), 'fairway');
  const touches = r.events.filter((e) => e.type === 'bounce');
  assert.ok(touches.length >= 3, `${touches.length} touches`);
  const at = touches.map((e) => r.points.findIndex((p) => p.x === e.x && p.y === e.y && p.z === 0));
  const pace = at.map((i) => (r.points[i + 1].y - r.points[i].y) / (r.points[i + 1].t - r.points[i].t));   // m/s leaving each touch
  for (let i = 1; i < pace.length; i++) assert.ok(pace[i] < 0.9 * pace[i - 1], `pace after each touch: ${pace.map((p) => p.toFixed(1)).join(', ')} m/s`);
  assert.ok(top(r) < 0.1, `${top(r).toFixed(3)} m`);
  // the tilt is what would have thrown it up: a skimming contact meets flat ground
  const fairway = S.turf(SURFACES, 0.5).get(SURFACES.fairway);
  for (const deg of [0.5, 2, 5, 8]) assert.equal(S.bounce({ x: 0, y: 50 * Math.cos(deg * D), z: -50 * Math.sin(deg * D) }, { x: 1500 * RPM, y: 0, z: 0 }, UP, fairway).beta, 0);
});

test('a low shot that flies is not a topped ball: with enough spin it climbs, lands steeper and bounces like any shot', () => {
  const top = (r) => Math.max(0, ...r.points.filter((p) => p.t > r.flightTime + 0.01).map((p) => p.z));
  // 140 mph at 3.9 deg with 4000 rpm climbs 10 m and carries 190 yd
  const stinger = spin(L(140, 3.9, 4000), 'fairway');
  assert.ok(stinger.apexFt > 25 && stinger.carryYd > 180);
  within(top(stinger), 0.5, 1.2, 'its first bounce');
  // across the same launches with more spin, nothing bounces head high
  for (const mph of [100, 120, 140]) for (const vla of [1, 3.9]) for (const totalSpin of [4000, 5000]) {
    assert.ok(top(spin(L(mph, vla, totalSpin), 'fairway')) < 1.2, `${mph} mph ${vla} deg ${totalSpin} rpm`);
  }
});

test('band: sidespin kicks a mid-iron a yard or two the way it was curving', () => {
  for (const surface of ['fairway', 'green']) {
    const straight = spin(IRON7, surface);
    near(straight.offlineYd, 0, 1e-9, 'no axis tilt, no kick');
    const draw = spin({ ...IRON7, spinAxis: -10 }, surface), fade = spin({ ...IRON7, spinAxis: 10 }, surface);
    const kick = (r) => r.offlineYd - r.land.x / YD;     // yd right of where it landed (aim is north)
    assert.ok(draw.land.x < -5 && fade.land.x > 5, 'the draw curved left, the fade right');
    within(-kick(draw), 0.5, 3, `${surface}: the draw kicks left`);
    within(kick(fade), 0.5, 3, `${surface}: the fade kicks right`);
    near(kick(draw), -kick(fade), 1e-6, 'mirror images');
    // more than the heading it landed on would carry it: the ground turned it further
    const head = (r) => { const q = r.points.filter((p) => p.t <= r.flightTime).slice(-2); return (q[1].x - q[0].x) / (q[1].y - q[0].y); };
    assert.ok(-kick(draw) > -head(draw) * run(draw), `${surface}: ${(-kick(draw)).toFixed(2)} yd, its landing heading alone gives ${(-head(draw) * run(draw)).toFixed(2)} yd`);
  }
});

// ---------------------------------------------------------------- conditions

test('firmness: firm runs clearly farther, soft clearly shorter, and a soft green lets a wedge come back more', () => {
  for (const [name, launch] of Object.entries({ TOUR_DR, AM_DR, IRON5 })) {
    const [soft, mid, firm] = [0, 0.5, 1].map((firmness) => run(spin(launch, 'fairway', { firmness })));
    assert.ok(firm > 1.25 * mid && soft < 0.85 * mid, `${name}: ${soft.toFixed(1)} / ${mid.toFixed(1)} / ${firm.toFixed(1)} yd`);
  }
  // in between is in between
  const steps = [0, 0.25, 0.5, 0.75, 1].map((firmness) => run(spin(TOUR_DR, 'fairway', { firmness })));
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] > steps[i - 1], `rising with firmness: ${steps.map((x) => x.toFixed(1)).join(', ')}`);
  for (const [name, launch] of Object.entries({ PW, SW })) {
    const [soft, mid, firm] = [0, 0.5, 1].map((firmness) => run(spin(launch, 'green', { firmness })));
    assert.ok(soft < mid - 0.5 && mid < firm - 0.5, `${name} on a green: ${soft.toFixed(1)} / ${mid.toFixed(1)} / ${firm.toFixed(1)} yd`);
    assert.ok(soft < 0, `${name} comes back on a soft green`);
  }
  // firmness 0.5 and stimp 10.5 passed in are the standard shot
  assert.deepEqual(spin(IRON7, 'green', { firmness: 0.5, greenStimp: 10.5 }), spin(IRON7, 'green'));
});

test('green speed still sets the roll on a green, and only there', () => {
  const chip = L(35, 28, 4500);
  const [slow, std, fast] = [8, 10.5, 13].map((greenStimp) => run(spin(chip, 'green', { greenStimp })));
  assert.ok(slow < std && std < fast, `chip on a green: ${slow.toFixed(1)} / ${std.toFixed(1)} / ${fast.toFixed(1)} yd`);
  assert.deepEqual(spin(TOUR_DR, 'fairway', { greenStimp: 13 }), spin(TOUR_DR, 'fairway'));
});

// ---------------------------------------------------------------- the arcade's options

test('arcade scales still act: bounce, keep, roll', () => {
  const base = spin(TOUR_DR, 'fairway');
  const top = (r) => Math.max(...r.points.filter((p) => p.t > r.flightTime + 0.01).map((p) => p.z));   // highest it gets after landing
  // 1 is the same shot; junk is 1
  assert.deepEqual(spin(TOUR_DR, 'fairway', { bounceScale: 1, keepScale: 1, rollScale: 1 }), base);
  assert.deepEqual(spin(TOUR_DR, 'fairway', { bounceScale: 'big', keepScale: -1, rollScale: Infinity }), base);
  // bounceScale: restitution
  const bouncy = spin(TOUR_DR, 'fairway', { bounceScale: 2.2 }), dead = spin(TOUR_DR, 'fairway', { bounceScale: 0.05 });
  assert.ok(top(bouncy) > 1.2 * top(base), `a Bouncer goes ${top(bouncy).toFixed(2)} m up off the turf, a plain ball ${top(base).toFixed(2)} m`);
  assert.ok(top(dead) < top(base));
  // keepScale: what the bounce leaves along the ground
  const keen = spin(TOUR_DR, 'fairway', { keepScale: 1.5 }), dull = spin(TOUR_DR, 'fairway', { keepScale: 0.1 });
  assert.ok(run(keen) > 1.3 * run(base) && run(dull) < 0.3 * run(base), `keep 1.5 / 1 / 0.1: ${run(keen).toFixed(1)} / ${run(base).toFixed(1)} / ${run(dull).toFixed(1)} yd`);
  // rollScale: rolling resistance
  const slick = spin(TOUR_DR, 'fairway', { rollScale: 0.25 }), sticky = spin(TOUR_DR, 'fairway', { rollScale: 6 });
  assert.ok(run(slick) > 1.15 * run(base) && run(sticky) < 0.95 * run(base), `roll 0.25 / 1 / 6: ${run(slick).toFixed(1)} / ${run(base).toFixed(1)} / ${run(sticky).toFixed(1)} yd`);
  // the arcade's own balls: a Sticky stops where it lands, a Runner runs on
  within(run(spin(TOUR_DR, 'fairway', { bounceScale: 0.05, keepScale: 0.1, rollScale: 6 })), -0.5, 1, 'Sticky');
  assert.ok(run(spin(TOUR_DR, 'fairway', { bounceScale: 1.2, keepScale: 1.5, rollScale: 0.25 })) > 2 * run(base), 'Runner');
});

test('a Yo-Yo rips back on its first landing, as far as it is allowed and not out of sand', () => {
  for (const [launch, surface] of [[IRON7, 'fairway'], [TOUR_DR, 'fairway'], [PW, 'green']]) {
    const r = spin(launch, surface, { ripBackYd: 20 });
    within(run(r), -20.2, -5, 'ripped back');
    assert.equal(bounces(r), 1);
    near(r.offlineYd, 0, 1e-6, 'straight back');
  }
  near(run(spin(IRON7, 'fairway', { ripBackYd: 6 })), -6, 0.2, 'no farther than ripBackYd');
  assert.deepEqual(spin(IRON7, 'bunker', { ripBackYd: 20 }), spin(IRON7, 'bunker'));
});

test('water: a Skipper skips on, a plain ball sinks, a rolling ball runs in', () => {
  const pond = (x, y) => (y > 60 && y < 110 ? 'water' : 'fairway');
  const low = L(110, 6, 2500);
  const sunk = spin(low, pond);
  assert.deepEqual(sunk.events.map((e) => e.type), ['water']);
  const skipped = spin(low, pond, { waterSkips: 5 });
  const types = skipped.events.map((e) => e.type);
  assert.ok(types[0] === 'skip' && types.includes('bounce') && !types.includes('water'), types.join(','));
  assert.ok(skipped.end.y > 110 && skipped.endSurface === 'fairway');
  // the skips are the table model's own: the same until the ball meets turf
  const old = fly(low, pond, { waterSkips: 5 });
  assert.deepEqual(skipped.events.filter((e) => e.type === 'skip'), old.events.filter((e) => e.type === 'skip'));
  // a ball that lands short and runs on rolls into it
  const lake = (x, y) => (y > 90 ? 'water' : 'green');
  const rolled = spin(RUNNER, lake);
  assert.equal(rolled.events[rolled.events.length - 1].type, 'water');
  assert.ok(rolled.land.y < 80 && rolled.end.y >= 90 && rolled.end.y < 90.1, 'it rolled to the edge and in');
  assert.equal(rolled.points[rolled.points.length - 2].z, 0);
});

test('gadgets: a pad throws the ball on, ice lets it slide, mud holds it', () => {
  const drive = L(150, 12, 2600);
  const landY = spin(drive, 'fairway', { terrain: flat }).land.y;
  const through = (gadgets, launch = drive) => {
    const n = G.normalizeGadgets(gadgets);
    assert.deepEqual(n.problems, []);
    return spin(launch, 'fairway', { terrain: flat, gadgets: G.gadgetField(gadgets, flat) });
  };
  const effects = (r) => r.gadgets.map((h) => `${h.id}:${h.effect}`);
  const plain = spin(drive, 'fairway', { terrain: flat });
  // no gadget in the way: the same shot, with an empty list of contacts
  const far = through([{ id: 'm', kind: 'mud', x: 300, y: 0, radius: 3 }]);
  assert.deepEqual({ ...far, gadgets: undefined }, { ...plain, gadgets: undefined });
  assert.deepEqual(far.gadgets, []);
  const pad = through([{ id: 'p', kind: 'pad', x: 0, y: landY, radius: 5, angle: 50 }]);
  assert.deepEqual(effects(pad), ['p:launch']);
  assert.ok(pad.totalYd > plain.totalYd + 20, `off the pad ${pad.totalYd.toFixed(0)} yd, without ${plain.totalYd.toFixed(0)} yd`);
  const ice = through([{ id: 'i', kind: 'ice', x: 0, y: landY + 20, radius: 30 }]);
  assert.deepEqual(effects(ice), ['i:slide']);
  assert.ok(ice.totalYd > plain.totalYd + 15, `on ice ${ice.totalYd.toFixed(0)} yd, on fairway ${plain.totalYd.toFixed(0)} yd`);
  const mud = through([{ id: 'm', kind: 'mud', x: 0, y: landY, radius: 8 }]);
  assert.deepEqual(effects(mud), ['m:stuck']);
  near(mud.totalYd, mud.carryYd, 0.01, 'total = carry');
  for (const r of [pad, ice, mud]) for (const p of r.points) assert.ok(Number.isFinite(p.x + p.y + p.z + p.t));
});

test('launch clearance and sand escape: the bunker a ball is struck from plays as rough', () => {
  const beach = (x, y) => (y < 60 ? 'bunker' : 'fairway');
  const skull = L(100, 0.5, 1500);
  const stays = spin(skull, beach);
  assert.ok(stays.totalYd < 12 && stays.endSurface === 'bunker', `plain: it dies in the sand after ${stays.totalYd.toFixed(1)} yd`);
  const out = spin(skull, beach, { launchClearM: 35, launchClearRiseM: 6 });
  assert.ok(out.totalYd > 3 * stays.totalYd && out.totalYd > 20, `with clearance it runs ${out.totalYd.toFixed(1)} yd`);
  assert.equal(out.events[0].surface, 'bunker', '(the bounce is still reported on sand)');
  // a bunker the ball lands in far from the strike is sand as ever
  const landing = (x, y) => (y > 150 ? 'bunker' : 'fairway');
  assert.deepEqual(spin(IRON5, landing, { launchClearM: 35 }), spin(IRON5, landing));
  // the clearance itself: a bank in front of the ball passes under it
  const bank = { h: (x, y) => (y < 2 ? 0 : y < 6 ? (y - 2) * 0.8 : 3.2), grad: (x, y) => ({ dx: 0, dy: y >= 2 && y < 6 ? 0.8 : 0 }) };
  const into = spin(IRON7, 'fairway', { terrain: bank }), over = spin(IRON7, 'fairway', { terrain: bank, launchClearM: 35 });
  assert.ok(into.carryYd < 5 && into.totalYd < 80, `into the bank: carry ${into.carryYd.toFixed(1)} yd, total ${into.totalYd.toFixed(1)} yd`);
  assert.ok(over.carryYd > 150, `over it: carry ${over.carryYd.toFixed(1)} yd`);
  assert.equal(over.carryYd, fly(IRON7, 'fairway', { terrain: bank, launchClearM: 35 }).carryYd);
});

test('events and the result keep their shape', () => {
  const r = spin(IRON7, (x, y) => (y > 140 ? 'green' : 'fairway'));
  assert.deepEqual(Object.keys(r), Object.keys(fly(IRON7, 'fairway')));
  assert.ok(r.events.length >= 2 && r.events.every((e) => e.type === 'bounce' && e.surface === 'green'));
  assert.equal(r.endSurface, 'green');
  assert.equal(r.isPutt, false);
  // every bounce is a point on the ground in the path, and time never runs backwards
  for (let i = 1; i < r.points.length; i++) assert.ok(r.points[i].t >= r.points[i - 1].t);
  for (const e of r.events) assert.ok(r.points.some((p) => p.x === e.x && p.y === e.y && p.z === 0), 'the bounce is in the path');
});

// ---------------------------------------------------------------- the developer switch

test('developer switch: SIMCLASH_GROUND=spin turns the model on for the shot, the practice ball, the preview and the lie; anything else changes nothing', () => {
  assert.equal(S.groundSwitch({}), null);
  for (const v of ['', '0', '1', 'true', 'table', 'SPIN', 'Spin', ' spin', 'spin ']) assert.equal(S.groundSwitch({ SIMCLASH_GROUND: v }), null, JSON.stringify(v));
  assert.deepEqual(S.groundSwitch({ SIMCLASH_GROUND: 'spin' }), { groundModel: 'spin' });
  assert.deepEqual({ a: 1, ...S.groundSwitch({}) }, { a: 1 }, 'off: nothing is passed');

  const had = Object.prototype.hasOwnProperty.call(process.env, 'SIMCLASH_GROUND'), was = process.env.SIMCLASH_GROUND;
  const withEnv = (value, fn) => {
    if (value === undefined) delete process.env.SIMCLASH_GROUND; else process.env.SIMCLASH_GROUND = value;
    try { return fn(); } finally { if (had) process.env.SIMCLASH_GROUND = was; else delete process.env.SIMCLASH_GROUND; }
  };
  const course = () => ({
    name: 'Switch Course', surfaces: [], boundary: null, elevation: null,
    holes: [{ ref: 1, par: 4, tee: [0, 0], pin: [0, 400], lengthYd: 437, line: [[0, 0], [0, 400]] }],
  });
  const game = () => { const g = new Game(); g.setCourse(course()); return g; };
  const ball = { Speed: 150, VLA: 12, HLA: 0, TotalSpin: 2600, SpinAxis: 0 };
  const launch = L(150, 12, 2600);
  const plain = JSON.parse.bind(JSON);
  // what the game does with a swing, four ways
  const shot = () => plain(JSON.stringify(game().handleShot(ball)));
  const practice = () => { const g = game(); g.startPractice('range'); return plain(JSON.stringify(g.handleShot(ball, 'DR'))); };
  const preview = () => plain(JSON.stringify(predictShot(game(), { club: 'I7' })));
  const lie = () => { const g = game(); return P.trySwing({ pin: { x: 0, y: 400 }, surfaceAt: g.surfaceAt, terrain: g.terrain, trees: g.treeObstacles }, { x: 0, y: 0 }, launch, 0, null).sim; };
  // straight from the simulator, for the same swing off the same tee
  const direct = (opts) => { const g = game(); return simulateShot(launch, g.ball, g.aimDeg, g.surfaceAt, { terrain: g.terrain, pin: { x: 0, y: 400 }, trees: g.treeObstacles, ...physicsOptions(g.conditions, { gust: true }), ...opts }); };

  const off = withEnv(undefined, () => ({ shot: shot(), practice: practice(), preview: preview(), lie: lie() }));
  // (the game rounds what it reports of a shot: totals to a tenth of a yard)
  const tenth = (x) => Math.round(x * 10) / 10;
  assert.equal(off.shot.sim.totalYd, tenth(direct({}).totalYd), 'absent: the table model');
  assert.equal(off.shot.sim.events.length, direct({}).events.length);
  for (const v of ['', '0', 'table', 'SPIN', 'true']) {
    const same = withEnv(v, () => ({ shot: shot(), practice: practice(), preview: preview(), lie: lie() }));
    assert.deepEqual(same, off, `SIMCLASH_GROUND=${JSON.stringify(v)} changes nothing`);
  }
  const on = withEnv('spin', () => ({ shot: shot(), practice: practice(), preview: preview(), lie: lie() }));
  assert.equal(on.shot.sim.totalYd, tenth(direct({ groundModel: 'spin' }).totalYd), 'spin: the spin model, for the real shot');
  assert.equal(on.shot.sim.events.length, direct({ groundModel: 'spin' }).events.length);
  assert.notEqual(tenth(direct({ groundModel: 'spin' }).totalYd), tenth(direct({}).totalYd));
  assert.deepEqual(on.lie, direct({ groundModel: 'spin' }), 'and for the lie');
  for (const k of ['shot', 'practice', 'preview', 'lie']) assert.notDeepEqual(on[k], off[k], `${k} is played on the other ground`);
  // the flight is the same flight, so the preview's carry does not move; where it finishes does
  assert.equal(on.preview.carryYd, off.preview.carryYd);
  assert.notEqual(on.preview.totalYd, off.preview.totalYd);
  assert.equal(on.shot.sim.carryYd, off.shot.sim.carryYd);
  assert.equal(on.practice.sim.totalYd, on.shot.sim.totalYd, 'the practice ball meets the same ground');
  // and the variable is as it was
  assert.equal(Object.prototype.hasOwnProperty.call(process.env, 'SIMCLASH_GROUND'), had);
});

// ---------------------------------------------------------------- putts

test('putts are the same putts', () => {
  const bowl = { h: (x, y) => 0.002 * (x * x + (y - 4) * (y - 4)), grad: (x, y) => ({ dx: 0.004 * x, dy: 0.004 * (y - 4) }) };
  const putts = [
    [PUTT, {}], [L(9, 0.5, 100, 0, 2), { pin: { x: 0.2, y: 5 } }], [L(4, 0, 0), { greenStimp: 13 }], [L(12, 1, 0, 0, -3), { terrain: bowl, firmness: 0.2 }],
    [L(30, 5, 500), { putt: true }], [L(7, 0, 0), { rollScale: 2, cupRadiusScale: 2, pin: { x: 0, y: 4 } }],
  ];
  for (const [launch, opts] of putts) {
    const a = fly(launch, 'green', opts), b = spin(launch, 'green', opts);
    assert.equal(a.isPutt, true);
    assert.deepEqual(b, a);
  }
});

// ---------------------------------------------------------------- it always ends

test('no NaN and no ball that never stops, across speeds, launches, spins, surfaces and firmness', () => {
  let n = 0, longest = 0;
  for (const surface of ['green', 'fairway', 'rough', 'bunker'])
    for (const firmness of [0, 0.5, 1])
      for (const speedMph of [5, 40, 100, 150, 190])
        for (const vla of [0.5, 8, 25, 60, 85])
          for (const [totalSpin, spinAxis] of [[0, 0], [2500, -45], [8000, 30], [12000, 0]]) {
            const r = spin(L(speedMph, vla, totalSpin, spinAxis), surface, { firmness, putt: false });
            const what = `${speedMph} mph ${vla} deg ${totalSpin} rpm axis ${spinAxis} on ${surface} at ${firmness}`;
            for (const q of [r.carryYd, r.totalYd, r.offlineYd, r.apexFt, r.flightTime, r.end.x, r.end.y, r.endZ]) assert.ok(Number.isFinite(q), what);
            for (const p of r.points) assert.ok(Number.isFinite(p.x + p.y + p.z + p.t), what);
            assert.ok(endT(r) < 59, `${what}: still moving after ${endT(r).toFixed(1)} s`);
            assert.ok(bounces(r) <= S.MAX_BOUNCES, what);
            longest = Math.max(longest, endT(r));
            n++;
          }
  assert.equal(n, 1200);
  assert.ok(longest < 45, `the longest took ${longest.toFixed(1)} s`);
  // on a hillside the numbers stay finite too (a ball on a steep enough slope rolls till the clock stops it, as ever)
  const hill = { h: (x, y) => 0.05 * x - 0.03 * y + Math.sin(x / 20) * Math.cos(y / 25), grad: (x, y) => ({ dx: 0.05 + Math.cos(x / 20) * Math.cos(y / 25) / 20, dy: -0.03 - Math.sin(x / 20) * Math.sin(y / 25) / 25 }) };
  for (const launch of [TOUR_DR, IRON7, SW, RUNNER, L(60, 45, 9000, 20)]) for (const aim of [0, 90, 200]) {
    const r = spin(launch, (x, y) => (Math.abs(x) % 60 < 30 ? 'fairway' : 'green'), { terrain: hill }, aim);
    for (const p of r.points) assert.ok(Number.isFinite(p.x + p.y + p.z + p.t));
    assert.ok(Number.isFinite(r.totalYd + r.offlineYd + r.endZ));
  }
});
