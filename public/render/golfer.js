// v6:golfer A rival drawn at its ball: a rigged character that takes its address, swings, and
// holds its finish while the ball flies. The player is never drawn (the player is the one
// standing in the bay): this is only for a seat played by the game.
//
// The model is one GLB a character (public/arcade/rivals/<id>/golfer.glb): a skinned mesh in
// an A-pose with ONE clip, a full golf swing that starts in the address position. Nothing
// about the clip is taken on trust; the file is measured when it loads (measure()):
//   - where the hands are at address, and when they come back there after the top of the
//     backswing: that moment is IMPACT, the frame the ball leaves on
//   - which way the hands are travelling at impact: that is the TARGET LINE, so the figure
//     can be turned to face any aim
//   - which way the body faces at address: the ball lies that way from the hands, a club's
//     length off, on the ground
// The club is not part of the model. It is built here and held by the lead hand, pointed so
// that at address its head sits behind the ball; the hand's own motion swings it.
//
// Shorter shots use the same clip, turned down (shorterSwing): every joint is taken only part
// of the way from its address position, so a chip is a short back and through and a putt is a
// rock of the shoulders, with the same rhythm and the same impact frame.
//
//   const g = new Golfer({ scene, groundAt });
//   await g.show('/arcade/rivals/buzz/golfer.glb', { x, y, aimDeg, kind: 'full' });   // sim metres, aim clockwise from north
//   g.swing(1400);      // impact 1.4 s from now (the backswing starts when it has to)
//   g.strike();         // the ball has left NOW: the clip is put on its impact frame if it is not there yet
//   g.update(dt);       // every frame
//   g.hide();

import * as THREE from 'three';

let gltfModule = null;
const assets = new Map();   // url -> Promise of { root, clip, m } | null

// kind of shot -> the club in hand, how much of the swing, and its pace
export const SWINGS = Object.freeze({
  full: { club: 'driver', length: 1.12, amount: 1, pace: 1 },
  iron: { club: 'iron', length: 0.96, amount: 1, pace: 1 },
  pitch: { club: 'iron', length: 0.93, amount: 0.6, pace: 0.92 },
  chip: { club: 'iron', length: 0.91, amount: 0.34, pace: 0.85 },
  putt: { club: 'putter', length: 0.87, amount: 0.13, pace: 0.72 },
});

/** The kind of swing for a shot: by the club the rival took, and how far it has to go. */
export function swingKind({ club = '', isPutt = false, distM = Infinity } = {}) {
  const c = String(club || '').toUpperCase();
  if (isPutt || c === 'PT' || c === 'PUTTER') return 'putt';
  if (distM < 28) return 'chip';
  if (distM < 75) return 'pitch';
  if (/^(DR|D|[1-9]W|W[1-9]|[1-9]H|H[1-9])$/.test(c)) return 'full';
  return 'iron';
}

/**
 * v6.2 How much of the swing a short shot takes, by how far it has to go (metres): a 3 ft putt
 * is a little rock, a 40 ft putt a real stroke; a chip and a pitch grow with their length too.
 * Full swings are the whole clip. (The pace of the stroke is the clip's own: a longer putt is
 * a longer stroke at the same tempo, as a real one is.)
 */
export function strokeAmount(kind, distM = NaN) {
  const sw = SWINGS[kind] || SWINGS.iron;
  if (!Number.isFinite(distM) || distM < 0) return sw.amount;
  const f = (a, b) => Math.max(0, Math.min(1, (distM - a) / (b - a)));
  const ease = (x) => Math.sqrt(x);   // the stroke grows fast for the short ones, then levels off
  // (a putt's share of the clip carries the clip's wrist hinge with it: at 0.18 a 40 ft putt's
  // backstroke lifted the putter to the hip, so the longest is 0.13, the old one-size stroke)
  if (kind === 'putt') return +(0.045 + 0.085 * ease(f(0.5, 16))).toFixed(3);     // 0.045 (a tap-in) .. 0.13 (50 ft and more)
  if (kind === 'chip') return +(0.24 + 0.2 * ease(f(3, 28))).toFixed(3);          // 0.24 .. 0.44
  if (kind === 'pitch') return +(0.46 + 0.28 * ease(f(28, 75))).toFixed(3);       // 0.46 .. 0.74
  return sw.amount;
}

// ---------------------------------------------------------------- v6.2 the figure's life
// Before it swings the figure is not frozen: it settles into its stance, breathes, looks down
// the line at its target and back, waggles the club, shifts its weight, then swings. After
// it swings it holds the finish, lets it go a little and watches the ball; when its result
// is known while it is still on screen it reacts with its body. All of it is procedural, laid
// over the clip's own pose on the existing skeleton, each part ONE-SHOT (planned once, never
// repeated on a loop), and every layer is back to exactly nothing when the backswing starts.
//
// MANNER: how each character goes about it (cheap, and it sells who they are).
//   looks: how many looks at the target   waggles: club waggles   amp: size of every move
//   tempo: speed of every move (>1 quicker)   still: how still it stands (0 restless .. 1)
//   snap: moves in hard steps (the robot)   glance: one look at the camera (the streamer)
//   shift: the weight shift toward the target before the takeaway (a forward press)
export const MANNER = Object.freeze({
  default: { looks: 1, waggles: 1, amp: 1, tempo: 1, still: 0.5, snap: false, glance: false, shift: 1 },
  buzz: { looks: 2, waggles: 3, amp: 1.3, tempo: 1.35, still: 0, snap: false, glance: false, shift: 1.3 },        // the loudmouth fidgets
  mo: { looks: 1, waggles: 2, amp: 1.1, tempo: 1.3, still: 0.2, snap: false, glance: false, shift: 1 },          // the range rat: just hit it
  tilly: { looks: 1, waggles: 1, amp: 1.1, tempo: 1.15, still: 0.3, snap: false, glance: true, shift: 1 },       // the streamer checks the camera
  rosko: { looks: 1, waggles: 1, amp: 1.25, tempo: 0.85, still: 0.4, snap: false, glance: false, shift: 1.5 },   // the bomber: big and heavy
  prudence: { looks: 1, waggles: 1, amp: 0.6, tempo: 0.9, still: 1, snap: false, glance: false, shift: 0.5 },    // the metronome: nothing wasted
  dice: { looks: 1, waggles: 2, amp: 1.05, tempo: 1.2, still: 0.25, snap: false, glance: false, shift: 1 },
  gale: { looks: 2, waggles: 1, amp: 0.75, tempo: 0.85, still: 0.85, snap: false, glance: false, shift: 0.6 },   // the old sea captain reads it, twice, and is still
  sly: { looks: 1, waggles: 1, amp: 0.85, tempo: 1, still: 0.6, snap: false, glance: false, shift: 0.8 },
  lin: { looks: 2, waggles: 1, amp: 0.85, tempo: 0.9, still: 0.7, snap: false, glance: false, shift: 0.7 },      // the green reader looks long
  magnus: { looks: 1, waggles: 2, amp: 0.9, tempo: 1, still: 0.6, snap: false, glance: false, shift: 0.8 },
  caddie9: { looks: 1, waggles: 1, amp: 0.9, tempo: 1.1, still: 0.95, snap: true, glance: false, shift: 0.7 },   // the machine snaps
  isolde: { looks: 1, waggles: 1, amp: 0.7, tempo: 0.95, still: 0.95, snap: false, glance: false, shift: 0.6 },  // the champion: calm
});
export const mannerOf = (id) => MANNER[id] || MANNER.default;

const SETTLE_S = 0.9;            // the settle into the stance, from the moment the figure is shown
const STILL_BEFORE_S = 0.32;     // the last moment before the takeaway: dead still, exactly at address
const smooth = (x) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };

/**
 * The pre-shot routine, planned ONCE for the time there is: segments in absolute seconds of
 * the figure's clock, all inside [from, to - STILL_BEFORE_S]. A segment is
 * { type: 'look' | 'waggle' | 'glance' | 'shift', t0, t1 }. What does not fit is left out
 * (extra waggles first, then early looks, the forward press, the last waggle; the last look goes last), and
 * the routine is put as late as it can go, so that it flows into the swing.
 */
export function routinePlan(from, to, manner = MANNER.default, phase = 'late') {
  const m = { ...MANNER.default, ...manner };
  const k = 1 / Math.max(0.5, m.tempo);
  const LOOK = 1.2 * k, WAG = 0.55 * k, GLANCE = 1.0 * k, SHIFT = 0.45 * k, GAP = 0.15 * k;
  // the order a golfer goes through it. 'early' (while it waits its turn, from `from` on, as
  // soon as it can): a glance at the camera for the one who does that, and a first look at the
  // target. 'late' (the run into the swing, placed as late as it can go): the waggles, the
  // last look (two for the ones who look twice), the forward press.
  const want = [];
  if (phase === 'early') {
    if (m.glance) want.push(['glance', GLANCE]);
    want.push(['look', LOOK]);
    const out = [];
    let t = from;
    for (const [type, d] of want) { if (t + d > to - STILL_BEFORE_S) break; out.push({ type, t0: +t.toFixed(4), t1: +(t + d).toFixed(4) }); t += d + GAP * 3; }
    return out;
  }
  for (let w = 0; w < m.waggles; w++) want.push(['waggle', WAG]);
  for (let i = 1; i < Math.max(2, m.looks); i++) want.push(['look', LOOK]);
  if (m.shift > 0) want.push(['shift', SHIFT]);
  const end = to - STILL_BEFORE_S;
  const fits = (list) => list.reduce((s, [, d]) => s + d + GAP, 0) <= end - from + 1e-9;
  const list = want.slice();
  // drop from the middle (never the last look, never the press, never the first look while there is room for it)
  while (list.length && !fits(list)) {
    const lastLook = list.map((x) => x[0]).lastIndexOf('look');
    let i = list.findIndex((x, j) => x[0] === 'waggle' && j > 0 && list.slice(j + 1).some((y) => y[0] === 'waggle'));
    if (i < 0) i = list.findIndex((x) => x[0] === 'glance');
    if (i < 0) i = list.findIndex((x, j) => x[0] === 'look' && j !== lastLook);
    if (i < 0) i = list.findIndex((x) => x[0] === 'shift');
    if (i < 0) i = list.findIndex((x) => x[0] === 'waggle');
    if (i < 0) i = 0;
    list.splice(i, 1);
  }
  const out = [];
  let t = end;
  for (let i = list.length - 1; i >= 0; i--) {
    const [type, d] = list[i];
    out.unshift({ type, t0: +(t - d).toFixed(4), t1: +t.toFixed(4) });
    t -= d + GAP;
  }
  return out;
}

// the shape of one segment over its own time u (0..1): up, held, and back to exactly 0
const bump = (u, a = 0.28, r = 0.3) => (u <= 0 || u >= 1 ? 0 : u < a ? smooth(u / a) : u > 1 - r ? smooth((1 - u) / r) : 1);

/**
 * What the routine asks of the body at time t (seconds of the figure's clock): each a
 * fraction of its move, 0 = the clip's own address pose.
 *   settle   1 at the moment it is shown (standing a little taller, club up) .. 0 once settled
 *   look     0 .. 1 (head and shoulders turned to the target)   glance 0 .. 1 (to the camera)
 *   waggle   -0.25 .. 1 (the club's head back from the ball)     shift 0 .. 1 (weight toward the target)
 *   breath   a slow, small rise and fall while it waits (only before the routine starts and
 *            never in the last STILL_BEFORE_S)
 * With `snap` the moves go in hard steps (the robot).
 */
export function routineAt(plan, t, { shownAt = 0, startAt = Infinity, manner = MANNER.default } = {}) {
  const m = { ...MANNER.default, ...manner };
  const o = { settle: 0, look: 0, glance: 0, waggle: 0, shift: 0, breath: 0 };
  const since = t - shownAt;
  o.settle = since < 0 ? 1 : 1 - smooth(since / SETTLE_S);
  for (const s of plan || []) {
    if (t <= s.t0 || t >= s.t1) continue;
    const u = (t - s.t0) / (s.t1 - s.t0);
    if (s.type === 'look') o.look = bump(u, 0.25, 0.28);
    else if (s.type === 'glance') o.glance = bump(u, 0.3, 0.3);
    else if (s.type === 'shift') o.shift = bump(u, 0.45, 0.4);
    // a waggle: back, a touch through, and home
    else if (s.type === 'waggle') o.waggle = u < 0.42 ? smooth(u / 0.42) : u < 0.78 ? 1 - 1.25 * smooth((u - 0.42) / 0.36) : -0.25 * (1 - smooth((u - 0.78) / 0.22));
  }
  // breathing: only while nothing else is going on, never near the takeaway
  const quiet = !(plan || []).some((s) => t > s.t0 - 0.4 && t < s.t1 + 0.4) && t < startAt - STILL_BEFORE_S - 0.6 && since > SETTLE_S;
  if (quiet) {
    const fade = Math.min(1, (since - SETTLE_S) / 0.8) * (Number.isFinite(startAt) ? Math.min(1, Math.max(0, (startAt - STILL_BEFORE_S - 0.6 - t) / 0.6)) : 1);
    o.breath = Math.sin((since - SETTLE_S) * 2 * Math.PI / 3.6) * fade * (1 - 0.6 * m.still);
  }
  if (t >= startAt - STILL_BEFORE_S) for (const key of Object.keys(o)) o[key] = 0;   // dead still at the takeaway
  if (m.snap) for (const key of ['look', 'glance', 'waggle', 'shift']) o[key] = Math.round(o[key] * 3) / 3;
  return o;
}

/**
 * The figure's body reaction to its own result, while it is on screen: by the expression the
 * rival's box shows (rival-core.js EXPRESSIONS). One-shot; returns the amounts at time u
 * (seconds since it began): { pump, slump, recoil } each 0 .. 1, all 0 once it is over.
 */
export const REACTION_OF = Object.freeze({ smug: 'pump', laugh: 'pump', shock: 'recoil', sulk: 'slump', focus: null, idle: null });
export const REACTION_S = Object.freeze({ pump: 1.5, slump: 2.4, recoil: 1.3 });
export function reactionAt(kind, u) {
  const o = { pump: 0, slump: 0, recoil: 0 };
  const d = REACTION_S[kind];
  if (!d || !(u > 0) || u >= d) return o;
  const x = u / d;
  if (kind === 'pump') o.pump = x < 0.18 ? smooth(x / 0.18) : x < 0.3 ? 1 - 0.35 * Math.sin(((x - 0.18) / 0.12) * Math.PI) : x < 0.42 ? 1 - 0.35 * Math.sin(((x - 0.3) / 0.12) * Math.PI) : x < 0.75 ? 1 : 1 - smooth((x - 0.75) / 0.25);
  else if (kind === 'slump') o.slump = x < 0.2 ? smooth(x / 0.2) : x < 0.78 ? 1 : 1 - smooth((x - 0.78) / 0.22);
  else if (kind === 'recoil') o.recoil = x < 0.12 ? smooth(x / 0.12) : 1 - smooth((x - 0.12) / 0.88);
  return o;
}

// ---------------------------------------------------------------- v6.2 the camera on a rival's turn
// Close behind the figure and a step to the ball's side of it (the figure is the subject: about
// half the frame's height), framed per shot so that what it is hitting at can be read: a full
// shot looks out over the figure's shoulder down the hole; a chip and a putt stand a touch
// higher and look further down the line, so the green and the hole are in the frame with it.
// Metres: back along the aim, to the right of it (the side away from a right-handed figure),
// up from the ball's ground; the look point is ahead of the ball by lookAhead (a short shot:
// a share of its distance), toward the figure by lookSide, at lookUp.
export const GOLFER_CAM = Object.freeze({
  full: { back: 2.95, side: 1.05, up: 1.4, lookAhead: 1.1, lookSide: 0.5, lookUp: 0.95, push: 0.16 },
  short: { back: 3.7, side: 1.05, up: 1.6, lookAhead: 1.2, aheadShare: 0.22, aheadMax: 4, lookSide: 0.42, lookUp: 0.62, push: 0.12 },
  putt: { back: 3.5, side: 0.95, up: 1.65, lookAhead: 1.0, aheadShare: 0.3, aheadMax: 4.5, lookSide: 0.35, lookUp: 0.42, push: 0.1 },
});
export const camKindOf = (kind) => (kind === 'putt' ? 'putt' : kind === 'chip' || kind === 'pitch' ? 'short' : 'full');
// the other places it may stand when that one is blocked (a tree, a rock, a gadget, the ground): scales of back, side, up
const CAM_TRIES = [[1, 1, 1], [1, 0.55, 1.1], [1, 1.5, 1], [0.82, 0.8, 1.25], [1.25, 1, 1.4], [1, 0.3, 1.9], [0.9, 1.2, 2.4]];

/**
 * Where the camera stands on a rival's turn and where it looks (sim metres: x east, y north,
 * z up). ball { x, y, z }; aimDeg clockwise from north; kind (SWINGS); distM to the target;
 * push 0 .. 1 (1: the start of the line-up, a little further back; 0: settled in);
 * hand: 1 right-handed, -1 left. groundAt(x, y); blocked(from, to) -> true when something
 * stands in that sight line (optional). The first pose from which the figure, the ball and
 * the look point are all in clear sight is taken; with none clear, the first.
 */
export function golferCamera({ ball, aimDeg = 0, kind = 'full', distM = NaN, push = 0, hand = 1, groundAt = () => -Infinity, blocked = null }) {
  const g = GOLFER_CAM[camKindOf(kind)];
  const rad = aimDeg * Math.PI / 180, dx = Math.sin(rad), dy = Math.cos(rad);
  const rx = dy, ry = -dx;   // to the right of the aim
  const ahead = g.aheadShare && Number.isFinite(distM) ? Math.min(g.aheadMax, Math.max(g.lookAhead, distM * g.aheadShare)) : g.lookAhead;
  const look = { x: ball.x + dx * ahead - rx * g.lookSide * hand, y: ball.y + dy * ahead - ry * g.lookSide * hand, z: ball.z + g.lookUp };
  // the figure's chest: it stands across the ball from the camera's side
  const chest = { x: ball.x - rx * 0.75 * hand, y: ball.y - ry * 0.75 * hand, z: ball.z + 1.25 };
  const pose = ([kb, ks, ku]) => {
    const back = g.back * kb * (1 + g.push * Math.max(0, Math.min(1, push)));
    const x = ball.x - dx * back + rx * g.side * ks * hand, y = ball.y - dy * back + ry * g.side * ks * hand;
    const gz = groundAt(x, y);
    return { cam: { x, y, z: Math.max(Number.isFinite(gz) ? gz + 0.6 : -Infinity, ball.z + g.up * ku) }, look, kind: camKindOf(kind) };
  };
  const seen = (from, to) => {
    const n = 10;
    for (let i = 1; i < n; i++) {
      const u = i / n, x = from.x + (to.x - from.x) * u, y = from.y + (to.y - from.y) * u, z = from.z + (to.z - from.z) * u;
      const gz = groundAt(x, y);
      if (Number.isFinite(gz) && gz + 0.12 > z) return false;
    }
    return !(blocked && blocked(from, to));
  };
  for (let i = 0; i < CAM_TRIES.length; i++) {
    const p = pose(CAM_TRIES[i]);
    if (seen(p.cam, chest) && seen(p.cam, { ...ball, z: ball.z + 0.1 }) && seen(p.cam, look)) return { ...p, tries: i };
  }
  return { ...pose(CAM_TRIES[0]), tries: -1 };
}

// v6.2 THE GLIDE (scene.js uses it in a match with a rival): when the picture moves to another
// ball without a flight, one eased move whose length grows with the distance, lifted over the
// ground in the middle. jumpM: a move of the camera's target bigger than this is a glide.
export const GLIDE = Object.freeze({ jumpM: 4, minS: 1.5, maxS: 2.5, perM: 1 / 120, liftPerM: 0.08, liftMaxM: 16, clearM: 1.4 });
export function glideAt(u) { const x = Math.max(0, Math.min(1, u)); return x * x * x * (x * (x * 6 - 15) + 10); }   // smootherstep: no jolt at either end
export function glideSeconds(distM) { return Math.min(GLIDE.maxS, Math.max(GLIDE.minS, GLIDE.minS + (Math.max(0, distM) - 10) * GLIDE.perM)); }
export function glideLift(distM) { return Math.min(GLIDE.liftMaxM, Math.max(0, distM) * GLIDE.liftPerM); }

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function findBone(root, ...names) {
  let hit = null;
  root.traverse((o) => {
    if (hit || !o.isBone) return;
    const n = norm(o.name);
    if (names.some((w) => n === w || n.endsWith(w))) hit = o;
  });
  return hit;
}

/**
 * A clip turned down to `amount` of itself around its first frame: rotations are slerped and
 * positions lerped from the address value. amount 1 is the clip itself.
 */
export function shorterSwing(clip, amount) {
  if (amount >= 0.999) return clip;
  const tracks = clip.tracks.map((tr) => {
    const out = tr.clone();
    const v = out.values, n = tr.getValueSize();
    if (/\.quaternion$/.test(tr.name) && n === 4) {
      const q0 = new THREE.Quaternion(v[0], v[1], v[2], v[3]), q1 = new THREE.Quaternion(), q = new THREE.Quaternion();
      for (let i = 0; i < v.length; i += 4) {
        q1.set(v[i], v[i + 1], v[i + 2], v[i + 3]);
        q.slerpQuaternions(q0, q1, amount);   // (never into one of its own arguments: it copies the first before it reads the second)
        v[i] = q.x; v[i + 1] = q.y; v[i + 2] = q.z; v[i + 3] = q.w;
      }
    } else {
      for (let i = n; i < v.length; i++) v[i] = v[i % n] + (v[i] - v[i % n]) * amount;
    }
    return out;
  });
  return new THREE.AnimationClip(`${clip.name}@${amount}`, clip.duration, tracks);
}

/**
 * What the swing clip does, measured on the model itself (the model at the origin, unturned).
 * Lengths in the model's own units (metres), directions as unit vectors on the ground plane.
 */
export function measure(root, clip) {
  const L = findBone(root, 'lefthand', 'handl', 'lhand'), R = findBone(root, 'righthand', 'handr', 'rhand');
  const hips = findBone(root, 'hips', 'pelvis', 'root');
  const head = findBone(root, 'head');
  if (!L || !R || !hips) return null;
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.play();
  const dur = clip.duration, N = Math.max(30, Math.ceil(dur * 90));
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const at = (t) => {
    mixer.setTime(Math.min(t, dur - 1e-4));
    root.updateMatrixWorld(true);
    L.getWorldPosition(a); R.getWorldPosition(b);
    return a.clone().add(b).multiplyScalar(0.5);
  };
  const hands = [];
  for (let i = 0; i <= N; i++) hands.push(at((i / N) * dur));
  const h0 = hands[0];
  // the top of the backswing: the hands' first high point, well above where they started
  let top = -1;
  for (let i = 2; i < N - 2; i++) {
    if (hands[i].y > h0.y + 0.25 && hands[i].y >= hands[i - 1].y && hands[i].y > hands[i + 2].y) { top = i; break; }
  }
  if (top < 0) top = Math.round(N * 0.4);
  // impact: after the top, the frame at which the hands are nearest where they were at address
  let imp = top, best = Infinity;
  for (let i = top + 1; i <= Math.min(N - 1, top + Math.ceil(90 * 1.2)); i++) {
    const d = hands[i].distanceTo(h0);
    if (d < best) { best = d; imp = i; }
    else if (d > best + 0.35) break;   // well past it: the follow-through
  }
  // the target line: the way the hands travel through impact, flat on the ground
  const k = Math.max(1, Math.round(N * 0.012));
  const target = hands[Math.min(N, imp + k)].clone().sub(hands[Math.max(0, imp - k)]);
  target.y = 0;
  if (target.lengthSq() < 1e-8) target.set(-1, 0, 0);
  target.normalize();
  // address again, for the rest
  at(0);
  const hip0 = hips.getWorldPosition(new THREE.Vector3());
  const up = new THREE.Vector3(0, 1, 0);
  // the body faces across the target line, on the side the hands are on
  const facing = new THREE.Vector3().crossVectors(up, target).normalize();
  const toHands = h0.clone().sub(hip0); toHands.y = 0;
  if (facing.dot(toHands) < 0) facing.negate();
  // right-handed: the target is to the golfer's left (left = up x facing)
  const left = new THREE.Vector3().crossVectors(up, facing);
  const rightHanded = left.dot(target) > 0;
  // the ground under the figure at address
  let floor = Infinity;
  root.traverse((o) => { if (o.isBone) { o.getWorldPosition(a); if (a.y < floor) floor = a.y; } });
  const box = new THREE.Box3();
  root.traverse((o) => { if (o.isSkinnedMesh) { o.computeBoundingBox(); box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld)); } });
  if (Number.isFinite(box.min.y)) floor = Math.min(floor, box.min.y);
  const headY = head ? head.getWorldPosition(new THREE.Vector3()).y : h0.y * 2;
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  return {
    duration: dur, tTop: (top / N) * dur, tImpact: (imp / N) * dur, impactMiss: best,
    hands0: h0, target, facing, rightHanded, floor, headY,
    lead: rightHanded ? L : R, trail: rightHanded ? R : L,
  };
}

// v6.2 the bones the figure's life moves (null where the skeleton has none): the spine from
// the hips up, the neck and head (and the head's front, for which way the face points), the
// arms. Only bones the clip animates are moved (the clip puts them back every frame).
function rigBones(root, clip, m) {
  const animated = new Set(clip.tracks.map((t) => t.name.split('.')[0]));
  const ok = (b) => (b && animated.has(b.name) ? b : null);
  const head = findBone(root, 'head');
  const neck = findBone(root, 'neck');
  const front = findBone(root, 'headfront');
  const hips = findBone(root, 'hips', 'pelvis');
  const spine = [];   // from the top down to just above the hips
  for (let b = neck ? neck.parent : null; b && b.isBone && b !== hips; b = b.parent) spine.push(b);
  const arm = (hand) => { const fore = hand && hand.parent; const upper = fore && fore.parent; return { hand: ok(hand), fore: ok(fore), upper: ok(upper) }; };
  return {
    head: ok(head), neck: ok(neck), front: front || null, hips,
    spine: spine.filter((b) => animated.has(b.name)).reverse(),   // bottom up
    lead: arm(m.lead), trail: arm(m.trail),
  };
}
const _UP = new THREE.Vector3(0, 1, 0);
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();
// turn a bone about an axis given in WORLD space (its parent's world matrix must be current)
function turnBone(bone, axis, angle) {
  if (!bone || !bone.parent || !(Math.abs(angle) > 1e-6) || !(axis.lengthSq() > 1e-10)) return;
  _qa.setFromAxisAngle(_v0.copy(axis).normalize(), angle);
  bone.getWorldQuaternion(_qb);
  bone.parent.getWorldQuaternion(_qc).invert();
  bone.quaternion.copy(_qc.multiply(_qa).multiply(_qb));
  bone.updateMatrixWorld(true);
}
// turn a bone so that the line to its child points `amount` of the way toward a world direction
function aimBone(bone, child, dir, amount) {
  if (!bone || !child || !(amount > 1e-4)) return;
  const a = child.getWorldPosition(_v1).sub(bone.getWorldPosition(_v2)).normalize();
  const d = _v3.copy(dir).normalize();
  const ang = Math.acos(THREE.MathUtils.clamp(a.dot(d), -1, 1));
  turnBone(bone, _v4.crossVectors(a, d), ang * Math.min(1, amount));
}
const _v0 = new THREE.Vector3(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
// the signed angle about `axis` that takes direction a onto direction b (both flattened across the axis)
function angleAbout(axis, a, b) {
  const n = axis.clone().normalize();
  const pa = a.clone().addScaledVector(n, -a.dot(n)), pb = b.clone().addScaledVector(n, -b.dot(n));
  if (pa.lengthSq() < 1e-8 || pb.lengthSq() < 1e-8) return 0;
  pa.normalize(); pb.normalize();
  return Math.atan2(n.dot(new THREE.Vector3().crossVectors(pa, pb)), pa.dot(pb));
}

function load(url) {
  if (assets.has(url)) return assets.get(url);
  const p = (async () => {
    gltfModule ||= import('three/addons/loaders/GLTFLoader.js');
    const { GLTFLoader } = await gltfModule;
    const gltf = await new GLTFLoader().loadAsync(url);
    const clip = gltf.animations && gltf.animations[0];
    if (!clip) return null;
    const root = gltf.scene;
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = false;
      o.frustumCulled = false;   // a skinned mesh's box is its bind pose's: the swing leaves it
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m) continue;
        if ('metalness' in m) m.metalness = 0;
        if ('roughness' in m) m.roughness = 0.82;
        if (m.map) { m.map.anisotropy = 4; }
      }
    });
    const m = measure(root, clip);
    return m ? { root, clip, m, clips: new Map(), bones: rigBones(root, clip, m) } : null;
  })().catch((err) => { console.warn(`[golfer] ${url} did not load: ${err && err.message}`); return null; });
  assets.set(url, p);
  return p;
}

// v6.2 the contact shadow: a soft dark disc on the ground under the figure (a texture made
// once; none where there is no canvas, as in the tests)
let shadowTex = null;
function makeContactShadow() {
  if (typeof document === 'undefined') return null;
  if (!shadowTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.62)');
    grad.addColorStop(0.45, 'rgba(0,0,0,0.38)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
    shadowTex.colorSpace = THREE.SRGBColorSpace;
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), new THREE.MeshBasicMaterial({
    map: shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false, fog: true,
  }));
  mesh.name = 'golfer-contact-shadow';
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  return mesh;
}

/** v6.2 Load a character's model ahead of its first turn (the match has started): no stall when it first appears. */
export function preloadGolfer(url) { return load(url).then((a) => Boolean(a)); }

const TRAIL_GRIP = 0.2;   // metres from the butt of the club to where the trail hand holds it

const STEEL = new THREE.MeshStandardMaterial({ color: 0xc9ced4, metalness: 0.85, roughness: 0.3 });
const GRIP = new THREE.MeshStandardMaterial({ color: 0x1b1b1f, metalness: 0, roughness: 0.9 });
const WOOD = new THREE.MeshStandardMaterial({ color: 0x16181d, metalness: 0.35, roughness: 0.35 });
const FACE = new THREE.MeshStandardMaterial({ color: 0xe8eaee, metalness: 0.7, roughness: 0.35 });

/** A club along +Y from the butt (origin) to the head; the head reaches out along +Z (its toe). */
export function buildClub(kind, length) {
  const g = new THREE.Group();
  const gripLen = 0.26;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.011, gripLen, 10), GRIP);
  grip.position.y = gripLen / 2;
  const shaftLen = length - gripLen;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0048, shaftLen, 8), STEEL);
  shaft.position.y = gripLen + shaftLen / 2;
  g.add(grip, shaft);
  let head;
  if (kind === 'driver') {
    head = new THREE.Mesh(new THREE.SphereGeometry(0.058, 18, 12), WOOD);
    head.scale.set(0.95, 0.62, 1.12);
    head.position.set(0, length - 0.012, 0.045);
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.004, 18), FACE);
    face.rotation.z = Math.PI / 2;
    face.scale.set(1, 1, 0.62);
    face.position.set(-0.052, length - 0.012, 0.045);
    g.add(face);
  } else if (kind === 'putter') {
    head = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.026, 0.105), STEEL);
    head.position.set(0, length - 0.006, 0.03);
  } else {
    head = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.082), STEEL);
    head.rotation.x = -0.32;   // the blade leans away from the shaft
    head.position.set(0, length - 0.014, 0.034);
  }
  g.add(head);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  return g;
}

export class Golfer {
  /** scene: the THREE.Scene. groundAt(simX, simY) -> height (sim z). */
  constructor({ scene, groundAt }) {
    this.scene = scene;
    this.groundAt = groundAt;
    this.rig = new THREE.Group();
    this.rig.name = 'golfer';
    this.rig.visible = false;
    scene.add(this.rig);
    this.asset = null;
    this.url = null;
    this.mixer = null;
    this.action = null;
    this.club = null;
    this.state = 'hidden';   // 'hidden' | 'address' | 'swing' | 'finish'
    this.kind = 'full';
    this._startIn = null;    // seconds until the backswing starts
    this.tImpact = 0;        // clip time at which the club meets the ball (show() measures it)
    this._clock = 0;
    this._token = 0;
    // v6.2 the figure's life (routinePlan / routineAt, reactionAt) and what it looks at
    this.manner = MANNER.default;
    this.amount = 1;         // how much of the clip this stroke takes (strokeAmount)
    this._plan = [];         // the pre-shot routine, in seconds of _clock
    this._startAt = null;    // _clock at which the backswing starts (null: not known yet)
    this._finishAt = null;   // _clock at which the finish was reached
    this._react = null;      // { kind, at }
    this._watch = null;      // a world point the figure watches after its swing (the ball)
    this._watchAng = 0;
    this.viewer = null;      // the camera (a glance at it)
    this.lifeOn = true;      // false: the clip alone (reduced motion keeps the swing, not the fidgets)
    this._shadow = makeContactShadow();
    if (this._shadow) { this._shadow.visible = false; scene.add(this._shadow); }
  }

  get visible() { return this.rig.visible; }
  /** Seconds from the start of the swing to impact, at this swing's pace. */
  get impactAfter() { return this.asset ? this.tImpact / SWINGS[this.kind].pace : 0; }

  /**
   * Stand the figure at its ball, in its address position. Resolves true when it is standing
   * there, false when the character has no model, and null when another show() or a hide()
   * was asked for while this one was loading (that one decides what is on screen).
   */
  async show(url, { x, y, aimDeg = 0, kind = 'full', distM = NaN, manner = null } = {}) {
    const token = ++this._token;
    const asset = await load(url);
    if (token !== this._token) return null;   // asked for something else meanwhile
    if (!asset) { this.hide(); return false; }
    if (this.asset !== asset) {
      if (this.asset) this.rig.remove(this.asset.root);
      this.asset = asset;
      this.url = url;
      this.rig.add(asset.root);
      this.mixer = new THREE.AnimationMixer(asset.root);
    }
    this.kind = SWINGS[kind] ? kind : 'full';
    const sw = SWINGS[this.kind], m = asset.m;
    // v6.2 the character's manner: named, or by the folder of its model (/arcade/rivals/<id>/golfer.glb)
    this.manner = manner && typeof manner === 'object' ? { ...MANNER.default, ...manner } : mannerOf(manner || (/rivals\/([^/]+)\//.exec(url) || [])[1]);
    // the clip of this kind of shot, as much of it as this distance calls for (v6.2: a 3 ft putt is not a 40 ft one)
    const amount = strokeAmount(this.kind, distM);
    this.amount = amount;
    if (!asset.clips.has(amount)) asset.clips.set(amount, shorterSwing(asset.clip, amount));
    this._unlayer();   // v6.2 (nothing laid over the last turn's pose is carried into this one)
    this.mixer.stopAllAction();
    this.action = this.mixer.clipAction(asset.clips.get(amount));
    this.action.setLoop(THREE.LoopOnce, 1);
    this.action.clampWhenFinished = true;
    this.action.timeScale = sw.pace;
    this.action.reset().play();
    this.action.paused = true;
    this.mixer.setTime(0);
    this._saveClipPose();
    // at address, unturned, at the origin: where the hands are, and so where the ball is
    this.rig.position.set(0, 0, 0);
    this.rig.rotation.set(0, 0, 0);
    this.rig.updateMatrixWorld(true);
    const hand = m.lead.getWorldPosition(new THREE.Vector3());
    const mid = hand.clone().add(m.trail.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
    const drop = Math.max(0.05, mid.y - m.floor);
    const length = Math.max(sw.length, drop * 1.06);
    const reach = Math.sqrt(Math.max(0.01, length * length - drop * drop));
    // the ball: on the ground, out in front of the hands; a driver's is played off the lead foot
    const ball = new THREE.Vector3(mid.x, m.floor, mid.z).addScaledVector(m.facing, reach)
      .addScaledVector(m.target, this.kind === 'full' ? 0.1 : 0.02);
    this._ballLocal = ball;
    // v6.2 the club is made exactly long enough to SOLE its head just behind the ball, on the
    // ground (it was made `length` from a butt 0.1 m above the hands, so its head hovered about
    // 8 cm over the turf at address and was stretched 11 to 18 % through impact to reach it)
    const sole = this.kind === 'full' ? 0.03 : this.kind === 'putt' ? 0.014 : 0.022;   // the head's middle above the ground
    const rest = ball.clone().addScaledVector(m.target, this.kind === 'putt' ? -0.03 : -0.04);
    rest.y += sole;
    const hit = ball.clone(); hit.y += sole;
    // (legacy: the club as it was before v6.2, for the lab's comparisons only)
    const clubLen = this.legacy ? this._holdClub(sw, length, hand, mid, ball, length) : this._holdClub(sw, length, hand, mid, rest);
    this._findImpact(clubLen, this.legacy ? ball : hit);
    this.place({ x, y, aimDeg });
    // (the address pose of the bones a relaxed finish goes back toward)
    const B = asset.bones;
    this._addrQ = new Map();
    for (const b of [...B.spine, B.neck, B.head, B.lead.upper, B.lead.fore, B.lead.hand, B.trail.upper, B.trail.fore, B.trail.hand]) if (b) this._addrQ.set(b, b.quaternion.clone());
    this._pose(0);
    this.rig.visible = true;
    this.state = 'address';
    this._startIn = null;
    this._startAt = null;
    this._finishAt = null;
    this._react = null;
    this._watch = null;
    this._watchAng = 0;
    this._clock = 0;
    this._last = null;
    // the first part of the routine (a look at the target) while it waits its turn
    this._plan = routinePlan(SETTLE_S + 0.5, Infinity, this.manner, 'early');
    this._alpha = 0.5; this._setAlpha(1);   // (solid again, whatever a camera passing through it last did)
    this._placeShadow();
    return true;
  }

  /** Stand the figure (as show() posed it) at a ball and an aim: sim metres, degrees clockwise from north. */
  place({ x, y, aimDeg = 0 }) {
    if (!this.asset || !this._ballLocal) return;
    const m = this.asset.m, ball = this._ballLocal;
    // turn the target line onto the aim and put the ball's spot on the ball
    const rad = aimDeg * Math.PI / 180;
    const aim = new THREE.Vector3(Math.sin(rad), 0, -Math.cos(rad));   // sim (x east, y north) -> three (x, -z)
    const turn = Math.atan2(aim.x, aim.z) - Math.atan2(m.target.x, m.target.z);
    this.rig.rotation.set(0, turn, 0);
    const b = ball.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
    const gz = this.groundAt(x, y);
    // the feet stand on their own ground, not the ball's (a slope), within reason
    const feet = this.groundAt(x - b.x, y + b.z);
    const standOn = Number.isFinite(feet) ? THREE.MathUtils.clamp(feet, gz - 0.35, gz + 0.35) : gz;
    this.rig.position.set(x - b.x, standOn - m.floor, -y - b.z);
    this.at = { x, y, aimDeg };
    if (this.rig.visible) { this.rig.updateMatrixWorld(true); this._placeShadow(); }
  }

  // The club in the lead hand, pointed from the hands at the ball as the figure stands now (at address).
  _holdClub(sw, length, hand, mid, ball, fixedLength = null) {
    const m = this.asset.m;
    if (this.club) this.club.removeFromParent();
    // world frame of the club at address: +Y down the shaft to the ball, +Z (the toe) away from the golfer
    const butt = mid.clone().addScaledVector(ball.clone().sub(mid).normalize(), -0.1);   // the butt pokes out above the hands
    length = fixedLength != null ? fixedLength : butt.distanceTo(ball);   // v6.2 from the butt to where its head rests
    this.club = buildClub(sw.club, length);
    const yAxis = ball.clone().sub(butt).normalize();
    const zAxis = m.facing.clone().addScaledVector(yAxis, -m.facing.dot(yAxis)).normalize();
    const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
    const world = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis).setPosition(butt);
    // the same, as the hand bone sees it
    const local = new THREE.Matrix4().copy(m.lead.matrixWorld).invert().multiply(world);
    local.decompose(this.club.position, this.club.quaternion, this.club.scale);
    m.lead.add(this.club);
    return length;
  }

  // IMPACT, by the club: after the top of the backswing, the instant the club's head is nearest
  // the ball (the figure at the origin, unturned, as show() has it). The clip was made without
  // a club, so its hands come through a little high and the head would pass over the ball:
  // the club is tipped down and let out by what is missing, for a few hundredths of a second
  // either side of impact (_impactFix), so the head goes THROUGH the ball.
  _findImpact(length, ball) {
    const m = this.asset.m, a = this.action, club = this.club;
    const tip = new THREE.Vector3(), butt = new THREE.Vector3();
    let best = Infinity, tI = m.tImpact;
    const from = Math.max(0, m.tTop), to = Math.min(m.duration - 1e-3, m.tTop + 0.9);
    for (let t = from; t <= to; t += 1 / 480) {
      a.time = t; this.mixer.update(0); this.rig.updateMatrixWorld(true);
      tip.set(0, length, 0); club.localToWorld(tip);
      const d = tip.distanceTo(ball);
      if (d < best) { best = d; tI = t; }
    }
    this.tImpact = tI;
    // the club as it would have to lie at that instant: from its butt to the ball
    a.time = tI; this.mixer.update(0); this.rig.updateMatrixWorld(true);
    club.localToWorld(butt.set(0, 0, 0));
    tip.set(0, length, 0); club.localToWorld(tip);
    const have = tip.clone().sub(butt).normalize(), want = ball.clone().sub(butt);
    const reach = want.length();
    const turnWorld = new THREE.Quaternion().setFromUnitVectors(have, want.normalize());
    const handQ = m.lead.getWorldQuaternion(new THREE.Quaternion());
    this._clubRest = club.quaternion.clone();
    this._clubAtImpact = handQ.clone().invert().multiply(turnWorld).multiply(handQ).multiply(this._clubRest);
    this._clubStretch = THREE.MathUtils.clamp(reach / length, 0.85, 1.3);
    this._clubScale = club.scale.clone();
    this.impactMiss = best;
    a.time = 0; this.mixer.update(0);
  }

  // After the clip has posed the figure: the club's impact correction, then the trail hand
  // is brought onto the grip.
  _pose(t) {
    this._impactFix(t);
    this._grip();
  }

  // The trail hand on the grip, below the lead hand. The clip was made without a club, and a
  // turned-down clip (shorterSwing) takes each arm only part of the way, so the hands drift
  // apart; the trail arm is re-posed by its shoulder and elbow to reach the grip (two-bone
  // IK: the elbow keeps the plane it was bending in).
  _grip() {
    const hand = this.asset.m.trail, fore = hand.parent, upper = fore && fore.parent;
    if (!upper || !upper.isBone || !fore.isBone || !this.club) return;
    this.rig.updateMatrixWorld(true);
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), T = new THREE.Vector3();
    const read = () => { upper.getWorldPosition(A); fore.getWorldPosition(B); hand.getWorldPosition(C); };
    const turn = (bone, axis, angle) => {
      if (!(Math.abs(angle) > 1e-5) || !(axis.lengthSq() > 1e-10)) return;
      const q = new THREE.Quaternion().setFromAxisAngle(axis.normalize(), angle);
      const wq = bone.getWorldQuaternion(new THREE.Quaternion()), pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
      bone.quaternion.copy(pq.invert().multiply(q).multiply(wq));
      bone.updateMatrixWorld(true);
    };
    // where the trail hand belongs: on the shaft, a hand's width below the lead hand
    this.club.localToWorld(T.set(0, TRAIL_GRIP / Math.max(1e-6, this.club.scale.y / this._clubScale.y), 0));
    read();
    const ab = A.distanceTo(B), bc = B.distanceTo(C);
    const at = THREE.MathUtils.clamp(A.distanceTo(T), Math.abs(ab - bc) + 1e-3, ab + bc - 1e-3);
    const ang = (x) => Math.acos(THREE.MathUtils.clamp(x, -1, 1));
    const ac = C.clone().sub(A), abv = B.clone().sub(A), ba = A.clone().sub(B), bcv = C.clone().sub(B);
    const a0 = ang(ac.clone().normalize().dot(abv.clone().normalize())), b0 = ang(ba.clone().normalize().dot(bcv.clone().normalize()));
    const a1 = ang((bc * bc - ab * ab - at * at) / (-2 * ab * at)), b1 = ang((at * at - ab * ab - bc * bc) / (-2 * ab * bc));
    const plane = new THREE.Vector3().crossVectors(ac, abv);
    turn(upper, plane.clone(), a1 - a0);
    turn(fore, plane.clone(), b1 - b0);
    read();
    const toC = C.clone().sub(A).normalize(), toT = T.clone().sub(A).normalize();
    turn(upper, new THREE.Vector3().crossVectors(toC, toT), ang(toC.dot(toT)));
  }

  // how much of the impact correction applies at clip time t: all of it at impact, none 0.14 s
  // away (v6.2: was 0.09 s, a visible snap of the head over five frames; with the club now long
  // enough to reach the ball there is less to correct, and it is spread wider)
  _impactFix(t) {
    const w = 1 - Math.min(1, Math.abs(t - this.tImpact) / (this.legacy ? 0.09 : 0.14));
    const k = w * w * (3 - 2 * w);
    this.club.quaternion.slerpQuaternions(this._clubRest, this._clubAtImpact, k);
    this.club.scale.set(this._clubScale.x, this._clubScale.y * (1 + (this._clubStretch - 1) * k), this._clubScale.z);
  }

  /**
   * Swing so that impact comes `msToImpact` from now. With time in hand the figure stays at
   * address until the backswing has to start; short of time, the swing is hurried to make it.
   */
  swing(msToImpact = 0) {
    if (!this.asset || this.state === 'hidden' || this.state === 'swing') return;
    const need = this.impactAfter, have = Math.max(0, msToImpact / 1000);
    const sw = SWINGS[this.kind];
    this._last = null;   // (the wait starts now, not at the last frame drawn)
    if (have >= need) { this._startIn = have - need; this.action.timeScale = sw.pace; }
    else { this._startIn = 0; this.action.timeScale = Math.min(3, this.tImpact / Math.max(0.12, have)); }
    // v6.2 the run into the swing, fitted to the time there is: what of the early routine has
    // begun is let finish, the rest is planned from then to the takeaway
    this.planRun(this._clock + this._startIn);
    if (this._startIn <= 0) this._go();
  }

  /** v6.2 The run into the swing, fitted to the time until the takeaway (_clock seconds). */
  planRun(startAt) {
    const now = this._clock;
    this._startAt = startAt;
    const kept = this._plan.filter((s) => s.t0 < now && s.t1 > now);
    const from = kept.reduce((t, s) => Math.max(t, s.t1 + 0.15), now + 0.05);
    this._plan = [...kept, ...routinePlan(from, startAt, this.manner, 'late')];
    return this._plan;
  }

  /** v6.2 (the lab, tests) The pose of the figure at a moment of its life, drawn at once: state 'address' | 'finish'. */
  poseAt({ clock = 0, state = 'address', clipTime = null } = {}) {
    if (!this.asset) return;
    this._clock = clock;
    this.state = state;
    this.action.paused = true;
    this.action.time = clipTime != null ? clipTime : state === 'finish' ? this.action.getClip().duration - 1e-3 : 0;
    this._unlayer();
    this.mixer.update(0);
    this._saveClipPose();
    if (this.lifeOn) this._life(0);
    this._pose(this.action.time);
    if (this.lifeOn) this._lifeAfter(1);
    this._placeShadow();
  }

  /**
   * v6.2 The figure takes the look of the world it stands in, as the stage's set pieces do
   * (props.js with arcade-look.js `props`: matte, the sky's light at the same strength, a little
   * of its own colour given back so it still reads on a night stage). st: lookProps(scene), or
   * null for the model's own materials.
   */
  dress(st) {
    if (!this.asset) return;
    const key = st ? `${st.roughness}|${st.metalness}|${st.envMapIntensity}|${st.glow}|${st.self}` : '';
    if (this.asset.dressed === key) return;
    this.asset.dressed = key;
    this.asset.root.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m || !m.isMeshStandardMaterial) continue;
        const own = (m.userData.golferOwn ||= { roughness: m.roughness, metalness: m.metalness, envMapIntensity: m.envMapIntensity, emissive: m.emissive.clone(), emissiveMap: m.emissiveMap, emissiveIntensity: m.emissiveIntensity });
        if (st) {
          m.roughness = st.roughness ?? own.roughness;
          m.metalness = st.metalness ?? own.metalness;
          m.envMapIntensity = st.envMapIntensity ?? own.envMapIntensity;
          const lift = (st.glow ?? 0) + (st.self ?? 0) * 0.8;
          if (lift > 0) { m.emissive.set(m.map ? 0xffffff : m.color); m.emissiveMap = m.map || null; m.emissiveIntensity = lift; }
        } else {
          m.roughness = own.roughness; m.metalness = own.metalness; m.envMapIntensity = own.envMapIntensity;
          m.emissive.copy(own.emissive); m.emissiveMap = own.emissiveMap; m.emissiveIntensity = own.emissiveIntensity;
        }
        m.needsUpdate = true;
      }
    });
  }

  /**
   * v6.2 The camera is about to pass through the figure (a putt's ball camera sets off from
   * beside it, down the line, through its hands and legs): it fades out as the camera comes
   * within 1.8 m of its body (gone by 0.9 m), and back as the camera leaves. p: the camera's position.
   */
  nearCamera(p) {
    if (!this.asset || this.state === 'hidden' || !p) return;
    const B = this.asset.bones;
    let a = 1;
    if (B && B.hips && B.head) {
      const h = B.hips.getWorldPosition(new THREE.Vector3()), t = B.head.getWorldPosition(new THREE.Vector3());
      // (down to the feet, and out to the hands and the club)
      h.y -= 0.8;
      const d = Math.min(new THREE.Line3(h, t).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p),
        this.asset.m.lead.getWorldPosition(new THREE.Vector3()).distanceTo(p) + 0.25);
      a = smooth((d - 0.9) / 0.9);
    }
    // (and it fades in when it is put at a ball in plain view, as at a rival's next shot: no pop)
    a = Math.min(a, smooth(this._clock / 0.45));
    this._setAlpha(a);
  }
  _setAlpha(a) {
    if (this._alpha === undefined) this._alpha = 1;
    if (Math.abs(a - this._alpha) < 0.01 && !(a === 1 && this._alpha !== 1)) return;
    this._alpha = a;
    const see = a > 0.03;
    this.asset.root.visible = see;
    if (this.club) this.club.visible = see;
    const fade = (m) => { const tr = a < 0.999; if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; } m.opacity = a; m.depthWrite = a > 0.6; };
    this.asset.root.traverse((o) => { if (o.isMesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m) fade(m); });
    if (this.club) this.club.traverse((o) => { if (o.isMesh && o.material) fade(o.material); });
    if (this._shadow) this._shadow.material.opacity = a;
  }

  /** v6.2 Its result is known while it is on screen: a body reaction by the box's expression (REACTION_OF). */
  react(expression) {
    const kind = REACTION_OF[expression] || null;
    if (!kind || !this.asset || this.state === 'hidden' || this.state === 'swing') return false;
    this._react = { kind, at: this._clock };
    return true;
  }

  /** v6.2 A world point (THREE.Vector3) the figure watches after its swing (the ball), or null. */
  watch(p) { this._watch = p ? (this._watch || new THREE.Vector3()).copy(p) : null; }

  _go() {
    this._startIn = null;
    this.action.paused = false;
    this.state = 'swing';
  }

  /** The ball has left: the clip is at impact from this instant (it is put there if it was not). */
  strike() {
    if (!this.asset || this.state === 'hidden' || this.state === 'finish') return;
    const sw = SWINGS[this.kind], tI = this.tImpact;
    if (this.state !== 'swing') this._go();
    if (this.action.time < tI) this.action.time = tI;
    this.action.timeScale = sw.pace;
    this._struck = true;
  }

  hide() {
    this._token++;
    this.rig.visible = false;
    this.state = 'hidden';
    this._startIn = null;
    this._react = null;
    this._watch = null;
    if (this._shadow) this._shadow.visible = false;
    if (this.action) this.action.paused = true;
  }

  // The swing keeps the wall clock, not the frame count: it is timed against a shot that
  // arrives from the server at a real moment, and the scene's own frame step is capped (a
  // slow frame would otherwise put the whole swing late). `dt` is used only when there is no
  // clock to read.
  update(dt) {
    if (!this.asset || this.state === 'hidden') { this._last = null; return; }
    const now = typeof performance !== 'undefined' && performance.now ? performance.now() : null;
    if (now !== null) { dt = this._last == null ? 0 : Math.min(0.25, Math.max(0, (now - this._last) / 1000)); this._last = now; }
    this._clock += dt;
    if (this._startIn != null) {
      this._startIn -= dt;
      if (this._startIn <= 0) this._go();
    }
    // past impact the clip keeps its own pace whatever hurried the backswing
    if (this.state === 'swing' && this.action.time >= this.tImpact) this.action.timeScale = SWINGS[this.kind].pace;
    // v6.2 the bones the layers below move are put back to the clip's own pose first: the
    // mixer only writes a bone whose clip value CHANGED since the last frame, so on a held
    // (paused) clip whatever was laid on last frame would otherwise stay, and pile up
    this._unlayer();
    this.mixer.update(dt);
    this._saveClipPose();
    if (this.state === 'swing' && this.action.time >= this.action.getClip().duration - 1e-3) { this.state = 'finish'; this._finishAt = this._clock; }
    if (this.lifeOn) this._life(dt);
    this._pose(this.action.time);
    if (this.lifeOn) this._lifeAfter(dt);
    this._placeShadow();
  }

  // the clip's pose of the bones that are laid over (the life layers, the trail hand's grip)
  _layered() {
    const a = this.asset;
    if (!a) return [];
    if (!a.layered) {
      const B = a.bones, m = a.m;
      const set = new Set([...(B ? [...B.spine, B.neck, B.head, B.lead.upper, B.lead.fore, B.lead.hand, B.trail.upper, B.trail.fore, B.trail.hand] : []), m.trail, m.trail.parent, m.trail.parent && m.trail.parent.parent]);
      a.layered = [...set].filter((b) => b && b.isBone);
    }
    return a.layered;
  }
  _saveClipPose() {
    const list = this._layered();
    if (!this._clipPose || this._clipPoseOf !== this.asset) { this._clipPose = list.map(() => new THREE.Quaternion()); this._clipPoseOf = this.asset; }
    list.forEach((b, i) => this._clipPose[i].copy(b.quaternion));
  }
  _unlayer() {
    if (!this._clipPose || this._clipPoseOf !== this.asset) return;
    this._layered().forEach((b, i) => b.quaternion.copy(this._clipPose[i]));
  }

  // ---- v6.2 the life layers (see routineAt / reactionAt), on the clip's pose of this frame ----
  _frame() {
    // the figure's own directions in the world as it stands: up, toward the target, the way it faces at address
    const q = this.rig.quaternion, m = this.asset.m;
    return { tgt: m.target.clone().applyQuaternion(q), fac: m.facing.clone().applyQuaternion(q) };
  }
  _faceDir(B) { return B.front && B.head ? B.front.getWorldPosition(new THREE.Vector3()).sub(B.head.getWorldPosition(new THREE.Vector3())) : null; }
  // turn the head chain about an axis toward a direction, `amount` of the way (shared out down the spine)
  _turnHead(B, axis, dir, amount, maxRad = 1.35) {
    const f = this._faceDir(B);
    if (!f || !(Math.abs(amount) > 1e-3)) return;
    const ang = THREE.MathUtils.clamp(angleAbout(axis, f, dir), -maxRad, maxRad) * amount;
    // (the neck and the head only: a turn of the spine would carry the shoulders, the arms and the club off the ball)
    const share = [[B.neck, 0.42], [B.head, 0.58]];
    for (const [b, w] of share) turnBone(b, axis, ang * w);
  }
  _life() {
    const B = this.asset.bones;
    if (!B || !B.head) return;
    this.rig.updateMatrixWorld(true);
    const { tgt, fac } = this._frame();
    const side = new THREE.Vector3().crossVectors(_UP, tgt);   // across the target line
    const A = this.manner.amp || 1;
    const spineAxis = B.neck && B.hips ? B.neck.getWorldPosition(new THREE.Vector3()).sub(B.hips.getWorldPosition(new THREE.Vector3())).normalize() : _UP.clone();
    if (this.state === 'address') {
      const r = routineAt(this._plan, this._clock, { shownAt: 0, startAt: this._startAt ?? Infinity, manner: this.manner });
      // settle: from a little taller (the chest up, the club lifted) down into the stance
      const straighten = new THREE.Vector3().crossVectors(fac, _UP);
      const sp = B.spine;
      const bend = -0.16 * r.settle + 0.012 * r.breath * A;
      for (const b of sp) turnBone(b, straighten, -bend / Math.max(1, sp.length));
      // the weight toward the target (the upper body leans that way: a forward press)
      const lean = new THREE.Vector3().crossVectors(_UP, tgt);
      if (sp[0]) turnBone(sp[0], lean, 0.045 * r.shift * (this.manner.shift || 1));
      // the club: waggled back from the ball, or held up while it settles
      const club = this.club;
      if (club && B.lead.hand) {
        const butt = club.getWorldPosition(new THREE.Vector3());
        const head = club.localToWorld(new THREE.Vector3(0, 1, 0)).sub(butt).normalize();
        const hinge = new THREE.Vector3().crossVectors(head, tgt.clone().negate());
        turnBone(B.lead.fore, hinge, 0.06 * r.waggle * A);
        turnBone(B.lead.hand, hinge, 0.3 * r.waggle * A + 0.35 * r.settle);
      }
      // the looks: at the target down the line, and (the streamer) at the camera
      if (r.look > 0) this._turnHead(B, spineAxis, tgt, r.look);
      if (r.glance > 0 && this.viewer) this._turnHead(B, spineAxis, this.viewer.position.clone().sub(B.head.getWorldPosition(new THREE.Vector3())), r.glance * 0.85);
    } else if (this.state === 'finish' && this._finishAt != null) {
      // the finish is held, then let go a little: the arms come down some, the body unwinds a touch
      const relax = 0.42 * smooth((this._clock - this._finishAt - 0.85) / 1.1);
      if (relax > 0 && this._addrQ) {
        for (const [b, q0] of this._addrQ) {
          const w = b === B.head || b === B.neck ? 0 : B.spine.includes(b) ? 0.35 : 1;
          if (w) b.quaternion.slerp(q0, relax * w);
        }
        this.rig.updateMatrixWorld(true);
      }
    }
    // a reaction that bends the body (the slump, the recoil)
    if (this._react && this.state !== 'swing') {
      const a = reactionAt(this._react.kind, this._clock - this._react.at);
      if (a.slump > 0 || a.recoil > 0) {
        const f = this._faceDir(B) || fac.clone();
        f.y = 0; f.normalize();
        const fwd = new THREE.Vector3().crossVectors(_UP, f);   // tips the top toward the face
        for (const b of B.spine) turnBone(b, fwd, (0.24 * a.slump - 0.14 * a.recoil) / Math.max(1, B.spine.length));
        turnBone(B.neck, fwd, 0.38 * a.slump - 0.3 * a.recoil);
        turnBone(B.head, fwd, 0.3 * a.slump - 0.2 * a.recoil);
      }
      if (this._clock - this._react.at > (REACTION_S[this._react.kind] || 0)) this._react = null;
    }
  }
  _lifeAfter(dt) {
    const B = this.asset.bones;
    if (!B || !B.head) return;
    // after the swing: the head follows the ball (about the vertical, within what a neck can do)
    if ((this.state === 'finish' || (this.state === 'swing' && this.action.time > this.tImpact + 0.25)) && this._watch) {
      const f = this._faceDir(B);
      if (f) {
        const to = this._watch.clone().sub(B.head.getWorldPosition(new THREE.Vector3()));
        const want = THREE.MathUtils.clamp(angleAbout(_UP, f, to), -1.1, 1.1);
        this._watchAng += (want - this._watchAng) * (1 - Math.exp(-6 * (dt || 0.016)));
        turnBone(B.neck, _UP, this._watchAng * 0.4);
        turnBone(B.head, _UP, this._watchAng * 0.6);
      }
    } else this._watchAng *= 0.9;
    // the fist pump: the trail hand leaves the club and goes up, twice
    if (this._react && this._react.kind === 'pump') {
      const a = reactionAt('pump', this._clock - this._react.at);
      if (a.pump > 0 && B.trail.upper && B.trail.fore && B.trail.hand) {
        const f = this._faceDir(B) || this._frame().tgt;
        f.y = 0; f.normalize();
        const right = new THREE.Vector3().crossVectors(f, _UP).multiplyScalar(this.asset.m.rightHanded === false ? -1 : 1);
        // the elbow out to the side at the shoulder's height, the forearm up: the fist above the shoulder, clear of the head
        aimBone(B.trail.upper, B.trail.fore, right.clone().multiplyScalar(0.85).add(new THREE.Vector3(0, 0.08, 0)).addScaledVector(f, 0.3), a.pump);
        aimBone(B.trail.fore, B.trail.hand, new THREE.Vector3(0, 1, 0).addScaledVector(f, 0.12).addScaledVector(right, 0.05), Math.min(1, a.pump * 1.15));
      }
    }
  }

  // ---- v6.2 a soft contact shadow under the feet: on every graphics level, whatever the shadow map does ----
  _placeShadow() {
    const s = this._shadow;
    if (!s) return;
    if (!this.rig.visible || !this.asset) { s.visible = false; return; }
    const B = this.asset.bones;
    const at = B && B.hips ? B.hips.getWorldPosition(new THREE.Vector3()) : this.rig.position.clone();
    const gz = this.groundAt(at.x, -at.z);
    s.position.set(at.x, (Number.isFinite(gz) ? gz : this.rig.position.y + this.asset.m.floor) + 0.03, at.z);
    s.rotation.set(-Math.PI / 2, 0, -this.rig.rotation.y);
    s.visible = true;
  }

  dispose() {
    this.hide();
    this.rig.removeFromParent();
    if (this._shadow) this._shadow.removeFromParent();
  }
}

export default Golfer;
