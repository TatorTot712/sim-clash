// v6:golfer The rival drawn at its ball (public/render/golfer.js): the parts that need no
// screen. Which swing a shot calls for, the turned-down clip of a short shot, and what is
// measured on a swing clip (impact, the target line, which way the figure faces), on a small
// skeleton built here.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { swingKind, shorterSwing, measure, buildClub, SWINGS, strokeAmount, routinePlan, routineAt, MANNER, mannerOf, reactionAt, REACTION_OF, REACTION_S, golferCamera, GOLFER_CAM, glideAt, glideSeconds, glideLift, GLIDE } from '../public/render/golfer.js';

test('the swing a shot calls for: by the club, and by how far it has to go', () => {
  assert.equal(swingKind({ club: 'PT', distM: 4 }), 'putt');
  assert.equal(swingKind({ club: 'I7', isPutt: true, distM: 4 }), 'putt');
  assert.equal(swingKind({ club: 'SW', distM: 12 }), 'chip');
  assert.equal(swingKind({ club: 'PW', distM: 50 }), 'pitch');
  assert.equal(swingKind({ club: 'I7', distM: 140 }), 'iron');
  assert.equal(swingKind({ club: 'DR', distM: 230 }), 'full');
  assert.equal(swingKind({ club: '3W', distM: 200 }), 'full');
  assert.equal(swingKind({ club: 'DR', distM: 20 }), 'chip', 'a driver from twenty metres is still a little shot');
  assert.equal(swingKind({}), 'iron', 'nothing known: a plain swing');
  for (const k of ['full', 'iron', 'pitch', 'chip', 'putt']) assert.ok(SWINGS[k].length > 0.8 && SWINGS[k].amount > 0 && SWINGS[k].amount <= 1 && SWINGS[k].pace > 0.5);
  assert.ok(SWINGS.putt.amount < SWINGS.chip.amount && SWINGS.chip.amount < SWINGS.pitch.amount && SWINGS.pitch.amount < SWINGS.iron.amount);
});

test('a short shot is the same clip turned down around its first frame', () => {
  const q = (deg) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg * Math.PI / 180);
  const rot = [q(10), q(90), q(10), q(-70)].flatMap((x) => [x.x, x.y, x.z, x.w]);
  const clip = new THREE.AnimationClip('swing', 3, [
    new THREE.QuaternionKeyframeTrack('Arm.quaternion', [0, 1, 2, 3], rot),
    new THREE.VectorKeyframeTrack('Hips.position', [0, 1, 2, 3], [0, 1, 0, 0.2, 1.1, 0, 0, 1, 0, -0.2, 0.9, 0]),
  ]);
  assert.equal(shorterSwing(clip, 1), clip, 'a full swing is the clip itself');
  const half = shorterSwing(clip, 0.5);
  assert.notEqual(half, clip);
  assert.equal(half.duration, 3);
  const angle = (v, i) => 2 * Math.atan2(v[i * 4 + 2], v[i * 4 + 3]) * 180 / Math.PI;
  const hv = half.tracks[0].values, pv = half.tracks[1].values;
  assert.ok(Math.abs(angle(hv, 0) - 10) < 1e-3, 'the address frame is untouched');
  assert.ok(Math.abs(angle(hv, 1) - 50) < 1e-3, 'half of the way from 10 to 90 degrees');
  assert.ok(Math.abs(angle(hv, 2) - 10) < 1e-3, 'back at address at impact');
  assert.ok(Math.abs(angle(hv, 3) + 30) < 1e-3, 'half of the follow-through');
  assert.deepEqual([...pv].map((n) => +n.toFixed(3)), [0, 1, 0, 0.1, 1.05, 0, 0, 1, 0, -0.1, 0.95, 0], 'positions too');
  // the clip it was made from is not changed
  assert.ok(Math.abs(angle(clip.tracks[0].values, 1) - 90) < 1e-3);
});

// A stick figure: hips, two arms of one bone each ending in a hand. The hands start low in
// front of the body (+z), go up and back (-x) to the top, come down through where they
// started travelling toward +x, and finish high on the +x side.
function stickFigure() {
  const root = new THREE.Group();
  const hips = new THREE.Bone(); hips.name = 'Hips'; hips.position.set(0, 1, 0);
  const L = new THREE.Bone(); L.name = 'LeftHand';
  const R = new THREE.Bone(); R.name = 'RightHand';
  hips.add(L, R); root.add(hips);
  const path = [[0, -0.3, 0.3], [-0.5, 0.2, 0.1], [-0.4, 0.7, -0.1], [-0.2, 0.1, 0.25], [0, -0.3, 0.3], [0.3, 0.0, 0.25], [0.5, 0.6, 0]];
  const times = [0, 0.5, 1.0, 1.15, 1.25, 1.4, 2.0];
  const track = (name, dx) => new THREE.VectorKeyframeTrack(`${name}.position`, times, path.flatMap(([x, y, z]) => [x + dx, y, z]));
  const clip = new THREE.AnimationClip('golf', 2, [track('LeftHand', 0.04), track('RightHand', -0.04)]);
  return { root, clip, L, R };
}

test('what is measured on a swing clip: impact, the target line, the way the figure faces', () => {
  const { root, clip, L, R } = stickFigure();
  const m = measure(root, clip);
  assert.ok(m, 'a figure with hips and two hands can be measured');
  assert.ok(Math.abs(m.tTop - 1.0) < 0.06, `the top of the backswing (${m.tTop.toFixed(2)})`);
  assert.ok(Math.abs(m.tImpact - 1.25) < 0.03, `impact is when the hands are back where they began (${m.tImpact.toFixed(3)})`);
  assert.ok(m.impactMiss < 0.03);
  assert.ok(m.target.x > 0.95 && Math.abs(m.target.z) < 0.3 && m.target.y === 0, 'the target line is the way the hands travel through impact, flat');
  assert.ok(m.facing.z > 0.95, 'the body faces the side its hands are on');
  assert.equal(m.rightHanded, true, 'the target on the left of a figure facing +z: right-handed');
  assert.equal(m.lead, L);
  assert.equal(m.trail, R);
  assert.ok(Math.abs(m.hands0.y - 0.7) < 1e-6 && Math.abs(m.hands0.z - 0.3) < 1e-6);
  // a figure with no hands is not drawn
  const bare = new THREE.Group(); const b = new THREE.Bone(); b.name = 'Hips'; bare.add(b);
  assert.equal(measure(bare, clip), null);
});

test('the club: from the butt along +Y to a head at its length, for each kind', () => {
  for (const kind of ['driver', 'iron', 'putter']) {
    const club = buildClub(kind, 1);
    const box = new THREE.Box3().setFromObject(club);
    assert.ok(box.min.y > -0.01 && box.max.y > 0.98 && box.max.y < 1.08, `${kind}: ${box.min.y.toFixed(2)} to ${box.max.y.toFixed(2)}`);
    assert.ok(box.max.z > 0.03, 'the head reaches out to its toe');
    let meshes = 0; club.traverse((o) => { if (o.isMesh) { meshes++; assert.equal(o.castShadow, true); } });
    assert.ok(meshes >= 3);
  }
});

// ---------------------------------------------------------------- v6.2
test('v6.2 the stroke grows with the distance: a 3 ft putt is not a 40 ft one', () => {
  const p3 = strokeAmount('putt', 0.9), p40 = strokeAmount('putt', 12.2), p80 = strokeAmount('putt', 24);
  assert.ok(p3 < p40 && p40 <= p80, `${p3} < ${p40} <= ${p80}`);
  assert.ok(p3 >= 0.04 && p3 < 0.07 && p40 > 0.11 && p80 <= 0.13, `a tap-in is a little rock, a long putt a real stroke, never a swing (${p3}, ${p40}, ${p80})`);
  assert.ok(p40 / p3 > 1.8, 'and they differ plainly');
  assert.ok(strokeAmount('chip', 4) < strokeAmount('chip', 25));
  assert.ok(strokeAmount('pitch', 30) < strokeAmount('pitch', 70));
  assert.ok(strokeAmount('chip', 28) <= strokeAmount('pitch', 28), 'a chip never takes more than a pitch of the same length');
  assert.ok(strokeAmount('putt', 1e6) < strokeAmount('chip', 0), 'the longest putt is smaller than the shortest chip');
  assert.equal(strokeAmount('full', 200), 1);
  assert.equal(strokeAmount('iron', 150), 1);
  assert.equal(strokeAmount('putt'), SWINGS.putt.amount, 'no distance known: the stroke of the kind, as before');
  assert.equal(strokeAmount('chip', NaN), SWINGS.chip.amount);
});

test('v6.2 the routine before the swing: one-shot, fitted to the time there is, dead still at the takeaway', () => {
  for (const id of Object.keys(MANNER)) {
    const m = MANNER[id];
    for (const room of [0.2, 1, 2.5, 3.5, 6]) {
      const plan = routinePlan(10, 10 + room, m);
      // inside the window, in order, never overlapping, and nothing in the last moment
      let t = 10;
      for (const s of plan) { assert.ok(s.t0 >= t - 1e-9 && s.t1 > s.t0, `${id} ${room}: ${JSON.stringify(plan)}`); t = s.t1; }
      assert.ok(!plan.length || t <= 10 + room - 0.3 + 1e-9, `${id} ${room}: ends before the takeaway`);
      if (room < 0.4) assert.equal(plan.length, 0, 'no time: nothing');
      // no loop: a few segments at most, whatever the time
      assert.ok(plan.length <= 1 + m.waggles + Math.max(2, m.looks), `${id}: ${plan.length} segments`);
      // exactly at address when the backswing starts, and for the moment before it
      for (const at of [10 + room - 0.3, 10 + room - 0.1, 10 + room]) {
        const o = routineAt(plan, at, { shownAt: 0, startAt: 10 + room, manner: m });
        for (const [k, v] of Object.entries(o)) assert.equal(v, 0, `${id} ${room}: ${k} at ${at}`);
      }
    }
    // with room, every character gets at least a waggle and a look
    const roomy = routinePlan(0, 4, m).map((s) => s.type);
    assert.ok(roomy.includes('waggle') && roomy.includes('look'), `${id}: ${roomy}`);
  }
  // when it must drop something, the last look is the last thing to go
  const tight = routinePlan(0, 1.9, MANNER.default).map((s) => s.type);
  assert.deepEqual(tight, ['look']);
  // the early part: a first look (and the streamer's glance at the camera), from the moment given
  const early = routinePlan(1.4, Infinity, mannerOf('tilly'), 'early');
  assert.deepEqual(early.map((s) => s.type), ['glance', 'look']);
  assert.equal(early[0].t0, 1.4);
  assert.deepEqual(routinePlan(1.4, Infinity, mannerOf('nobody'), 'early').map((s) => s.type), ['look']);
});

test('v6.2 the routine, moment by moment: a settle, the moves back to nothing, the robot in steps, characters differ', () => {
  const plan = routinePlan(0, 4, MANNER.default);
  assert.equal(routineAt([], 0, { shownAt: 0 }).settle, 1, 'shown standing a little tall');
  assert.equal(routineAt([], 2, { shownAt: 0 }).settle, 0, 'settled within a second');
  const look = plan.find((s) => s.type === 'look');
  const mid = routineAt(plan, (look.t0 + look.t1) / 2, { startAt: 4 });
  assert.equal(mid.look, 1);
  assert.equal(routineAt(plan, look.t1 + 1e-6, { startAt: 4 }).look, 0, 'and back');
  const wag = plan.find((s) => s.type === 'waggle');
  const ws = []; for (let t = wag.t0; t <= wag.t1; t += 0.01) ws.push(routineAt(plan, t, { startAt: 4 }).waggle);
  assert.ok(Math.max(...ws) > 0.95 && Math.min(...ws) < -0.15 && Math.abs(ws.at(-1)) < 0.02, 'a waggle goes back, a touch through, and home');
  // breathing only while nothing else happens, small, and never in the last moments
  const waitPlan = [];
  const br = []; for (let t = 1; t < 9; t += 0.05) br.push(routineAt(waitPlan, t, { shownAt: 0, startAt: 10 }).breath);
  assert.ok(Math.max(...br.map(Math.abs)) > 0.3 && Math.max(...br.map(Math.abs)) <= 1);
  assert.equal(routineAt(waitPlan, 9.5, { shownAt: 0, startAt: 10 }).breath, 0);
  // the machine moves in steps; the still ones breathe less
  const robot = routineAt(plan, (look.t0 * 0.9 + look.t1 * 0.1), { startAt: 4, manner: mannerOf('caddie9') });
  assert.ok([0, 1 / 3, 2 / 3, 1].some((v) => Math.abs(robot.look - v) < 1e-9), `the robot snaps (${robot.look})`);
  const b1 = routineAt([], 2.2, { shownAt: 0, manner: mannerOf('buzz') }).breath, b2 = routineAt([], 2.2, { shownAt: 0, manner: mannerOf('prudence') }).breath;
  assert.ok(Math.abs(b1) > Math.abs(b2), 'the loudmouth fidgets more than the metronome');
  assert.ok(routinePlan(0, 6, mannerOf('buzz')).filter((s) => s.type === 'waggle').length > routinePlan(0, 6, mannerOf('isolde')).filter((s) => s.type === 'waggle').length);
});

test('v6.2 the body reacts to its own result as its box does, once', () => {
  assert.equal(REACTION_OF.laugh, 'pump');
  assert.equal(REACTION_OF.sulk, 'slump');
  assert.equal(REACTION_OF.shock, 'recoil');
  assert.equal(REACTION_OF.idle, null);
  for (const kind of ['pump', 'slump', 'recoil']) {
    const d = REACTION_S[kind];
    let peak = 0;
    for (let u = 0; u <= d; u += 0.02) peak = Math.max(peak, reactionAt(kind, u)[kind]);
    assert.ok(peak > 0.95, `${kind} gets there`);
    assert.equal(reactionAt(kind, 0)[kind], 0);
    assert.equal(reactionAt(kind, d)[kind], 0, `${kind} is over`);
    assert.equal(reactionAt(kind, d + 5)[kind], 0, `${kind} does not come back`);
  }
});

test('v6.2 the camera on a rival\'s turn: per shot, behind the figure, and around what is in the way', () => {
  const ball = { x: 100, y: 200, z: 5 };
  const flat = () => 5;
  const full = golferCamera({ ball, aimDeg: 0, kind: 'full', groundAt: flat });
  assert.equal(full.kind, 'full');
  assert.equal(full.tries, 0);
  assert.ok(full.cam.y < ball.y - 2.5 && full.cam.x > ball.x, 'behind the ball and to its right (a right-handed figure stands on the left)');
  assert.ok(Math.abs(full.cam.z - ball.z - GOLFER_CAM.full.up) < 1e-9);
  const putt = golferCamera({ ball, aimDeg: 0, kind: 'putt', distM: 10, groundAt: flat });
  const chip = golferCamera({ ball, aimDeg: 0, kind: 'chip', distM: 15, groundAt: flat });
  assert.equal(putt.kind, 'putt'); assert.equal(chip.kind, 'short');
  assert.ok(putt.look.y - ball.y > full.look.y - ball.y && putt.look.z < full.look.z, 'a putt looks further down the line and lower: the hole is in the frame');
  assert.ok(golferCamera({ ball, kind: 'putt', distM: 2, groundAt: flat }).look.y < putt.look.y, 'a short putt looks less far');
  // the aim turns it: aimed east, the camera is west of the ball
  const east = golferCamera({ ball, aimDeg: 90, kind: 'full', groundAt: flat });
  assert.ok(east.cam.x < ball.x - 2.5);
  // a bank behind the ball: the camera stands above the ground and still sees the figure
  const bank = (x, y) => (y < 197.5 ? 7.4 : 5);
  const b = golferCamera({ ball, aimDeg: 0, kind: 'full', groundAt: bank });
  assert.ok(b.cam.z >= 7.4 + 0.6 - 1e-9, 'never in the ground');
  // something in the way of the first pose: another is taken
  const tree = { x: full.cam.x - 0.2, y: full.cam.y + 1.2, r: 0.6 };
  const blocked = (a, c) => { for (let i = 1; i < 10; i++) { const u = i / 10; if (Math.hypot(a.x + (c.x - a.x) * u - tree.x, a.y + (c.y - a.y) * u - tree.y) < tree.r) return true; } return false; };
  const around = golferCamera({ ball, aimDeg: 0, kind: 'full', groundAt: flat, blocked });
  assert.ok(around.tries > 0, 'it moves');
  assert.ok(!blocked(around.cam, { ...ball, z: ball.z + 1.25 }));
  // nothing clear anywhere: the first pose, said so
  assert.equal(golferCamera({ ball, kind: 'full', groundAt: flat, blocked: () => true }).tries, -1);
});

test('v6.2 the glide between balls: eased at both ends, longer and higher for a longer move', () => {
  assert.equal(glideAt(0), 0); assert.equal(glideAt(1), 1); assert.equal(glideAt(-1), 0); assert.equal(glideAt(2), 1);
  const eps = 1e-3;
  assert.ok((glideAt(eps) - glideAt(0)) / eps < 0.01 && (glideAt(1) - glideAt(1 - eps)) / eps < 0.01, 'no jolt at either end');
  for (let u = 0; u < 1; u += 0.05) assert.ok(glideAt(u + 0.05) >= glideAt(u));
  assert.ok(glideSeconds(5) >= GLIDE.minS && glideSeconds(300) <= GLIDE.maxS);
  assert.ok(glideSeconds(150) > glideSeconds(30));
  assert.ok(glideLift(200) > glideLift(20) && glideLift(1e4) === GLIDE.liftMaxM);
});
