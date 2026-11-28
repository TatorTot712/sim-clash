'use strict';
// v5:rival How a rival thinks before it swings (docs/rival.md). Pure: no I/O, no timers.
//
// For each shot the rival lists plans (a club, how hard, where to aim, which ball to
// spend), imagines each one many times with its own scatter THROUGH THE GAME'S OWN SHOT
// PATH (Game.handleShot on a shadow of the game: the same physics, ground, trees, gadgets,
// cup, putting assist and tap-in as a real ball), and takes the plan whose results are
// worth most for the game being played. Then it swings once, for real, with its real
// scatter (lib/rival-swing.js); that ball is not known to the plan.
//
// What it knows is what a player could know: where the balls lie, the score, the steady
// wind (never the gust a shot will meet), a trick that sits on it (a Gust's side is not
// known: half the imagined swings get it from the left, half from the right).
//
// Weak rivals plan worse as well as swing worse (lib/rivals.js `plan`): fewer aims, fewer
// imagined swings, a flattering idea of their own scatter, no eye for the wind or for the
// trouble beyond the ball.
//
//   situation(...)      what a plan is made from
//   objectiveFor(view)  what a result is worth in the game being played
//   plan(sit)           a generator: runs the search in small steps (the caller decides how
//                       long each slice is and when time is up: sit.expired())
//   planSync(sit)       the same, run to the end
//   safePlan(sit)       no search at all: the club for the distance, straight at the flag
//   swingFor(sit, p, e) the real swing of a plan, as launch numbers

const { simulateShot, YD } = require('./physics');
const { modifiersFor } = require('./arcade');
const { solvePutt, PUTT_ASSIST_LEVELS } = require('./putt-assist');
const SW = require('./rival-swing');

const AIM_STEPS = Object.freeze([4, 8, 13, 19, 26, 35, 46]);   // degrees either side of the flag, nearest first
const MOVERS = new Set(['ring', 'pad', 'strip', 'warp', 'cannon']);   // gadgets that send a ball on: a shortcut
// v5:rival-tune the hard lies (lib/hard-surfaces.js): a ball there is graded as the rough, and costed so
const HARD_LIES = new Set(['rock', 'stone', 'path', 'wood', 'metal']);
const roughish = (lie) => lie === 'rough' || HARD_LIES.has(lie);
const GREEN_R_YD = 11;         // a green, for the "what is left" estimate
const RISK_WEIGHT = 0.3;       // how much a taste for a gamble moves a plan's worth (per unit of spread)
const SHORTCUT_BONUS = 0.05;   // what a rival who LIKES shortcuts adds to one
const BALL_SHORTLIST = 2;      // power-up balls weighed for one shot
const YIELD_EVERY = 6;         // imagined swings between two yields

const wrap = (d) => ((d + 540) % 360) - 180;
const bearing = (from, to) => Math.atan2(to.x - from.x, to.y - from.y) * 180 / Math.PI;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// the normal distribution's share below z
function phi(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

// ---------- what a rival can do on level ground (once per rival) ----------
const flatCache = new Map();
function flatTable(rival) {
  const key = `${rival.id}:${rival.swing.driverMph}`;
  let t = flatCache.get(key);
  if (!t) {
    const bag = SW.bagOf(rival);
    t = { bag, clubs: {} };
    for (const c of SW.CLUBS) {
      const sim = simulateShot(SW.nominal(bag, c, 1), { x: 0, y: 0 }, 0, () => 'fairway', {});
      t.clubs[c] = { carryYd: sim.carryYd, totalYd: sim.totalYd };
    }
    t.reachYd = t.clubs.DR.totalYd;
    flatCache.set(key, t);
  }
  return t;
}

// ---------- how many strokes are left from a spot (an estimate, for what a plan leaves) ----------
// The first stroke of every plan is simulated; what comes after it is estimated here from
// the rival's own numbers and the rules of this game (a putt inside the assist's window
// drops, a ball that stops inside the tap-in distance is holed for one more stroke).
function skillOf(rival, { putting = 'assist', dispersion = 1, gimmeFt = 0 } = {}) {
  const s = rival.swing;
  const win = PUTT_ASSIST_LEVELS[putting] || null;
  let pMake;
  if (win) {
    const line = 2 * phi(win.lineDeg / s.puttLine) - 1;
    const sd = s.puttPace * 1.3;
    pMake = line * (phi((win.paceHi - SW.PUTT_TARGET) / sd) - phi((win.paceLo - SW.PUTT_TARGET) / sd));
  } else pMake = clamp(0.5 - s.puttLine * 0.09, 0.08, 0.4);
  const d = clamp(dispersion, 0, 1);
  const lat = Math.hypot(Math.tan(s.dirSd * d * Math.PI / 180), 0.007 * s.axisSd * d);
  const flat = flatTable(rival);
  return {
    pMake, lat, dist: s.speedSd * 1.7, mishit: s.mishit, reachYd: flat.reachYd,
    gimmeYd: Math.max(0, gimmeFt) / 3, chipSdYd: 2.2 + 30 * s.speedSd,
  };
}
function strokesToGo(distYd, lie, k, depth = 0) {
  if (!(distYd > 0)) return 0;
  const eGreen = 1 + (1 - k.pMake);
  if (lie === 'green') return distYd <= k.gimmeYd ? 1 : (distYd > 15 ? 1 + (1 - k.pMake * 0.9) : eGreen);
  const lieK = roughish(lie) ? 1.25 : lie === 'bunker' || lie === 'sand' ? 1.6 : 1;
  const reach = k.reachYd * (roughish(lie) ? 0.9 : lie === 'bunker' || lie === 'sand' ? 0.7 : 1);
  if (distYd > reach * 0.95 && depth < 6) return 1 + k.mishit * 0.7 + strokesToGo(Math.max(distYd - reach * 0.93, 30), 'fairway', k, depth + 1);
  const sd = Math.max(1.2, distYd * Math.hypot(k.lat, k.dist)) * lieK;
  const within = (r) => 1 - Math.exp(-(r * r) / (2 * sd * sd));
  const pTap = k.gimmeYd > 0 ? within(k.gimmeYd) : 0;
  const pGreen = Math.max(pTap, within(GREEN_R_YD));
  const pChipTap = k.gimmeYd > 0 ? 1 - Math.exp(-(k.gimmeYd * k.gimmeYd) / (2 * k.chipSdYd * k.chipSdYd)) : 0;
  const eChip = 1 + pChipTap + (1 - pChipTap) * eGreen;
  return 1 + k.mishit * 0.7 + pTap + (pGreen - pTap) * eGreen + (1 - pGreen) * eChip;
}

// ---------- a shadow of the game: the same shot path, nothing of the real round touched ----------
function shadowOf(game, windShare = 1) {
  const s = Object.create(game);
  s.scores = [...game.scores];
  s.pickedUp = [...game.pickedUp];
  s.mulligans = [...game.mulligans];
  s.shotLog = [];
  s._undo = null;
  s.practice = null;
  s.shotMods = null;
  // the steady wind (no gust), or the share of it this rival allows for
  s.conditions = { ...game.conditions, gustMph: 0, windMph: (game.conditions.windMph || 0) * clamp(windShare, 0, 1) };
  return s;
}

// One imagined (or nominal) swing from the rival's spot. -> an outcome.
function imagine(sit, launch, aimOffset, mods) {
  const g = sit.shadow, b = sit.base, hi = g.holeIndex;
  g.ball = { x: b.ball.x, y: b.ball.y }; g.strokes = b.strokes; g.lie = b.lie; g.holed = false; g.over = false;
  g.aimOffset = aimOffset; g.scores[hi] = null; g.pickedUp[hi] = false; g.shotLog.length = 0; g._undo = null;
  g.shotMods = mods;
  let r;
  try { r = g.handleShot(SW.ballData(launch), null); } finally { g.shotMods = null; }
  sit.sims++;
  if (!r) return { strokes: b.strokes + 1, holed: false, x: b.ball.x, y: b.ball.y, lie: b.lie, distYd: sit.distYd, penalty: 0, void: true };
  const ev = r.sim.events || [];
  return {
    strokes: r.strokes, holed: r.holed, x: r.end.x, y: r.end.y, lie: r.lie, distYd: r.distToPinYd,
    penalty: r.penalty, water: r.penalty > 0 && /water/i.test(r.note || ''), ob: r.penalty > 0 && !/water/i.test(r.note || ''),
    carryYd: r.sim.carryYd, totalYd: r.sim.totalYd, isPutt: r.sim.isPutt,
    tree: ev.some((e) => e.type === 'tree'),
    solid: ev.some((e) => e.hard && (e.wall || e.prop)),   // v5:rival-tune a set piece or a rock face met in the air or on the way
    moved: Array.isArray(r.gadgets) && r.gadgets.some((h) => MOVERS.has(h.kind)),
    points: r.sim.points,
  };
}

// The shot modifiers a ball would be played with, as the server builds them (arcade.shotMods):
// one variant, or two when a Gust sits on the rival (its side is not known).
function modsOf(sit, ballId) {
  const key = ballId || '';
  let v = sit.modsCache.get(key);
  if (!v) {
    const e = sit.env;
    const assist = e.assist ? { ...e.assist, ...(e.putting ? { putting: e.putting } : {}) } : null;
    const make = (r) => ({ ...modifiersFor(ballId, assist, { curses: e.curses, random: () => r }), planning: true });
    v = e.curses && e.curses.includes('gust') ? [make(0.25), make(0.75)] : [make(0.25)];
    sit.modsCache.set(key, v);
  }
  return v;
}

// Trouble between a spot and the flag (water or out of bounds on the straight line), as the
// extra strokes a rival of this skill should expect from there. Cached on a 5 m grid.
function troubleAt(sit, o) {
  if (!(sit.rival.plan.trouble > 0) || o.holed || o.lie === 'green' || !(o.distYd > 25)) return 0;
  const key = `${Math.round(o.x / 5)},${Math.round(o.y / 5)}`;
  let t = sit.troubleCache.get(key);
  if (t === undefined) {
    const pin = sit.pin, dM = o.distYd * YD;
    const n = Math.max(2, Math.ceil(dM / 5));
    let far = -1;
    for (let i = 1; i < n; i++) {
      const s = sit.game.surfaceAt(o.x + (pin.x - o.x) * i / n, o.y + (pin.y - o.y) * i / n);
      if (s === 'water' || s === 'ob') far = i;
    }
    if (far < 0) t = 0;
    else {
      const carryYd = (far + 1) / n * o.distYd;
      const k = sit.skill;
      if (carryYd > k.reachYd * 0.88) t = 0.9;   // a carry it does not have: it has to go round
      else {
        const marginYd = Math.max(1, o.distYd - carryYd);
        const sd = Math.max(1, o.distYd * k.dist) * (roughish(o.lie) ? 1.25 : o.lie === 'bunker' ? 1.6 : 1);
        t = 1.3 * (phi(-marginYd / sd) + k.mishit * 0.6);
      }
    }
    sit.troubleCache.set(key, t);
  }
  return t * sit.rival.plan.trouble;
}

// ---------- what a result is worth ----------
/**
 * view: { kind: 'match' | 'skins' | 'elim' | 'stroke' | 'tiebreak', par, cap (strokes at which a
 *         player stops), hazardLosesHole, tieWorth (0..1: what a tied hole is worth, 0.5),
 *         opps: [{ strokes, holed, done (capped / picked up), distYd, lie }],
 *         tiebreak: { best: feet of the best ball in so far | null, misses: balls lost so far,
 *                     toCome: how many still hit after this one, goal: 'best' | 'worst' } }
 * -> (outcome, sit) => a worth in 0..1 (the chance of coming out on top, near enough).
 */
function objectiveFor(view) {
  const par = view.par || 4, cap = view.cap || par + 3;
  const sig = (x) => 1 / (1 + Math.exp(-x));
  const est = (o, sit) => (o.holed ? o.strokes : o.strokes >= cap ? par + 5 : o.strokes + strokesToGo(o.distYd, o.lie, sit.skill) + troubleAt(sit, o));
  if (view.kind === 'tiebreak') {
    const tb = view.tiebreak || {};
    return (o) => {
      const miss = o.penalty > 0 && !o.holed;
      const ft = o.holed ? 0 : o.distYd * 3;
      if (tb.goal === 'worst') {   // the farthest ball goes: be nearer than somebody
        if (tb.worst != null) return miss ? (tb.misses ? 0.5 : 0.05) : sig((tb.worst - ft) / (0.15 * tb.worst + 3));
        return miss ? 0.1 : Math.exp(-ft / 150);
      }
      if (tb.best != null) return miss ? 0 : sig((tb.best - ft) / (0.12 * tb.best + 1.5));
      if (tb.misses && !tb.toCome) return miss ? 0.5 : 1;   // the others are all lost: any ball on land wins
      return miss ? 0.07 : 0.1 + 0.9 * Math.exp(-ft / 45);   // first to hit: against a ball that is still to come
    };
  }
  if (view.kind === 'stroke') return (o, sit) => clamp(0.5 - 0.12 * (est(o, sit) - par), 0, 1);
  const opps = (view.opps || []).filter((p) => !p.out);
  return (o, sit) => {
    if (view.hazardLosesHole && o.penalty > 0 && !o.holed) return 0;
    const target = (p) => (p.holed ? p.strokes : p.done ? par + 4.5 : p.strokes + strokesToGo(p.distYd, p.lie, sit.skill));
    const list = opps.map(target);
    if (!list.length) return clamp(0.5 - 0.12 * (est(o, sit) - par), 0, 1);
    // a head-to-head or skins: beat the best of the others; an elimination: do not be the worst
    const t = view.kind === 'elim' ? Math.max(...list) : Math.min(...list);
    const known = opps.every((p) => p.holed || p.done);
    return sig((t - est(o, sit) + ((view.tieWorth ?? 0.5) - 0.5) * 0.5) / (known ? 0.3 : 0.75));
  };
}

// ---------- the situation ----------
/**
 * @param {object} a  { game (with the rival's ball in it), rival, objective, seed,
 *   env: { assist: the bay's assists or null (arcade off), putting: the level this swing is
 *          played with, curses: [trick ids on the rival], freeBall: the stage's free ball for
 *          this stroke or null },
 *   balls: { available: [ball ids it may still arm], allowed: may it spend one now, threshold },
 *   risk: what the state of the match adds to its taste for a gamble (-1..1),
 *   expired: () => boolean (time is up: finish with what there is) }
 */
function situation({ game, rival, objective, seed = 1, env = {}, balls = null, risk = 0, expired = null }) {
  const h = game.hole;
  const pin = { x: h.pin[0], y: h.pin[1] };
  const e = { assist: env.assist || null, putting: env.putting || null, curses: Array.isArray(env.curses) ? env.curses : [], freeBall: env.freeBall || null };
  const level = e.assist ? (e.putting || e.assist.putting) : 'off';
  return {
    game, rival, objective, pin, hole: h, env: e, puttLevel: level,
    base: { ball: { ...game.ball }, strokes: game.strokes, lie: game.lie },
    distYd: game.distToPinYd,
    aimLimit: game.aimLimitDeg,
    shadow: shadowOf(game, rival.plan.wind),
    skill: skillOf(rival, { putting: level, dispersion: e.assist ? e.assist.dispersion : 1, gimmeFt: e.assist ? e.assist.tapInFt : game.settings.gimmeFt }),
    flat: flatTable(rival),
    balls: balls || { available: [], allowed: false, threshold: 1 },
    risk: clamp(rival.plan.risk + (+risk || 0), -1, 1),
    random: SW.seeded(`${seed}:plan`),
    expired: typeof expired === 'function' ? expired : () => false,
    modsCache: new Map(), troubleCache: new Map(), sims: 0,
  };
}

const worth = (sit, o) => sit.objective(o, sit);
const chipOf = (sit, power) => power < 0.6 && sit.distYd < 70;

// A plan's worth from its imagined results: the mean, moved by the rival's taste for a gamble.
function scoreOf(sit, us, tags) {
  const n = us.length;
  const mean = us.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(us.reduce((a, b) => a + (b - mean) * (b - mean), 0) / n) : 0;
  return mean + sit.risk * RISK_WEIGHT * sd + (sit.rival.plan.shortcuts === 2 && (tags.has('shortcut') || tags.has('gadget')) ? SHORTCUT_BONUS : 0);
}

// The aims a rival weighs, as offsets from the flag (degrees), each with its tags.
function aimsFor(sit, { goPenalty = false } = {}) {
  const p = sit.rival.plan, lim = sit.aimLimit;
  const out = new Map([[0, new Set()]]);
  for (const step of AIM_STEPS.slice(0, clamp(p.aims, 0, AIM_STEPS.length))) for (const s of [-1, 1]) if (step <= lim) out.set(s * step, new Set());
  const from = sit.base.ball, toPin = bearing(from, sit.pin), dPin = sit.distYd * YD;
  // along the hole's own line (the way round): anybody looks there once the straight ball is wet
  const line = Array.isArray(sit.hole.line) ? sit.hole.line : [];
  if (line.length > 2 && (p.trouble >= 0.3 || goPenalty)) {
    const v = line.slice(1, -1).map((q) => ({ x: q[0], y: q[1] }))
      .find((q) => Math.hypot(sit.pin.x - q.x, sit.pin.y - q.y) < dPin - 20 && Math.hypot(q.x - from.x, q.y - from.y) > 40);
    if (v) {
      const off = clamp(Math.round(wrap(bearing(from, v) - toPin)), -lim, lim);
      if (Math.abs(off) >= 2) out.set(off, new Set([...(out.get(off) || []), 'line']));
    }
  }
  // at a gadget that sends a ball on
  if (p.shortcuts >= 1) {
    const reachM = sit.flat.reachYd * YD * 1.1;
    const list = (sit.game.course.gadgets || []).filter((g) => MOVERS.has(g.kind) && Number.isFinite(g.x) && Number.isFinite(g.y))
      .map((g) => ({ g, d: Math.hypot(g.x - from.x, g.y - from.y), off: wrap(bearing(from, g) - toPin) }))
      .filter((q) => q.d > 20 && q.d < reachM && Math.abs(q.off) <= Math.min(60, lim) && Math.hypot(sit.pin.x - q.g.x, sit.pin.y - q.g.y) < dPin)
      .sort((a, b) => Math.abs(a.off) - Math.abs(b.off)).slice(0, 3);
    for (const q of list) {
      const off = Math.round(q.off);
      out.set(off, new Set([...(out.get(off) || []), 'shortcut']));
    }
  }
  return [...out.entries()].map(([aim, tags]) => ({ aim, tags }));
}

// How far past the flag (+) or short of it (-) a ball finished, in yards along the line of play.
function pastYd(sit, o) {
  const b = sit.base.ball, d = sit.distYd * YD || 1;
  const ux = (sit.pin.x - b.x) / d, uy = (sit.pin.y - b.y) / d;
  return ((o.x - b.x) * ux + (o.y - b.y) * uy - d) / YD;
}
const crossesWater = (sit, o) => Array.isArray(o.points) && o.points.some((q, i) => i % 8 === 0 && q.z > 0.5 && sit.game.surfaceAt(q.x, q.y) === 'water');

// ---------- the search ----------
function* plan(sit) {
  const t0 = Date.now();
  const { rival } = sit;
  const p = rival.plan, bag = sit.flat.bag;
  const forced = sit.env.freeBall || null;        // a rocket hole's free ball rides on this stroke whatever is planned
  const finish = (best, extra = {}) => ({ ...best, sims: sit.sims, ms: Date.now() - t0, ...extra });

  // on a green: a putt (the read is the game's own; the stroke is the rival's)
  if (sit.base.lie === 'green') {
    const putt = puttPlan(sit);
    if (putt) { yield; return finish(yield* puttBall(sit, putt)); }
  }

  const nom = (club, power, aim, ball) => imagine(sit, SW.nominal(bag, club, power), aim, modsOf(sit, ball)[0]);
  let steps = 0;
  const tick = function* () { if (++steps % YIELD_EVERY === 0) yield; };

  // 1. every club, full, straight at the flag: what reaches, what is short, what is wet
  const scan = [];
  for (const club of SW.CLUBS) {
    const o = nom(club, 1, 0, forced);
    scan.push({ club, o, past: pastYd(sit, o) });
    yield* tick();
  }
  const teeDriver = sit.base.strokes === 0 && sit.hole.par >= 4 && p.teeClub === 'driver';
  const reaches = scan.filter((s) => s.past > -6 || s.o.holed);
  const shots = [];   // { club, power, tags }
  const add = (club, power, tags = []) => { if (!shots.some((s) => s.club === club && Math.abs(s.power - power) < 0.02)) shots.push({ club, power, tags: new Set(tags) }); };
  // the power at which a club's nominal ball finishes at the flag (bisection on the real ground)
  const fit = function* (club, ball) {
    let lo = 0.1, hi = 1;
    if (pastYd(sit, nom(club, lo, 0, ball)) > 0) return lo;
    for (let i = 0; i < 5 && !sit.expired(); i++) {
      const mid = (lo + hi) / 2;
      if (pastYd(sit, nom(club, mid, 0, ball)) > 0) hi = mid; else lo = mid;
      yield* tick();
    }
    return (lo + hi) / 2;
  };
  if (!reaches.length) {
    // out of reach: the long clubs; a lay-up for those who think of one
    add('DR', 1);
    if (!teeDriver) { add('W3', 1); add('H3', 1); }
    if (p.layups) {
      const short = scan.filter((s) => !s.o.penalty && s.o.distYd >= 60 && s.o.distYd <= 150).sort((a, b) => Math.abs(a.o.distYd - 95) - Math.abs(b.o.distYd - 95))[0];
      if (short) add(short.club, 1, ['layup']);
    }
  } else {
    const shortest = reaches[reaches.length - 1];
    const dr = scan[0];
    if (teeDriver && dr.past < 25) add('DR', 1);
    else {
      const power = shortest.past > 4 ? yield* fit(shortest.club, forced) : 1;
      add(shortest.club, power);
      // (a little long is often better than a little short: the full swing too, when it is not far past)
      if (power < 0.97 && shortest.past <= 30) add(shortest.club, 1);
      const i = SW.CLUBS.indexOf(shortest.club);
      if (i > 0 && p.aims >= 2 && !sit.expired()) add(SW.CLUBS[i - 1], yield* fit(SW.CLUBS[i - 1], forced));
    }
    if (p.layups) {
      // short of the flag on purpose: one that leaves a wedge, one that goes most of the way
      const dry = scan.filter((s) => !s.o.penalty && s.past < -35 && s.o.distYd <= sit.distYd - 30);
      const wedge = [...dry].sort((a, b) => Math.abs(a.o.distYd - 90) - Math.abs(b.o.distYd - 90))[0];
      const most = [...dry].sort((a, b) => a.o.distYd - b.o.distYd)[0];
      if (wedge) add(wedge.club, 1, ['layup']);
      if (most && most !== wedge) add(most.club, 1, ['layup']);
    }
  }
  if (!shots.length) add('I7', 1);

  // 2. every shot at every aim, sifted on its nominal ball (and two off-centre ones for those who look harder)
  const goPenalty = shots.some((s) => !s.tags.has('layup') && (scan.find((x) => x.club === s.club) || { o: {} }).o.penalty > 0);
  const aims = aimsFor(sit, { goPenalty });
  const errs = Array.from({ length: Math.max(1, p.samples) }, () => SW.draw(sit.random));
  const SIGMA = [{ zs: 1.1, zd: 1.1, za: 0.6, zv: 0, um: 1, uk: 1, ub: 1 }, { zs: -1.1, zd: -1.1, za: -0.6, zv: 0, um: 1, uk: 1, ub: 1 }];
  let cands = [];
  let fallback = null;
  for (const s of shots) {
    for (const a of aims) {
      if (sit.expired() && fallback) break;
      const launch = SW.nominal(bag, s.club, s.power);
      const o = imagine(sit, launch, a.aim, modsOf(sit, forced)[0]);
      const tags = new Set([...s.tags, ...a.tags]);
      if (o.moved) tags.add('gadget');   // a gadget sent the nominal ball on (aimed at or not)
      if (crossesWater(sit, o)) tags.add('carry');
      const c = { kind: 'swing', club: s.club, power: s.power, aim: a.aim, ball: null, tags, launch, target: { x: o.x, y: o.y }, us: [worth(sit, o)], nominal: { distYd: o.distYd, penalty: o.penalty, carryYd: o.carryYd } };
      c.sift = scoreOf(sit, c.us, tags);
      cands.push(c);
      if (!fallback || (a.aim === 0 && !s.tags.has('layup') && fallback.aim !== 0)) fallback = c;
      yield* tick();
    }
  }
  cands.sort((a, b) => b.sift - a.sift);
  // (those who look harder: the better half of the list is sifted again on two off-centre balls)
  if (p.samples >= 12 && cands.length > p.keep) {
    cands = cands.slice(0, Math.max(2, p.keep * 2));
    for (const c of cands) {
      if (sit.expired()) break;
      for (const e of SIGMA) c.us.push(worth(sit, imagine(sit, SW.swing(rival, { launch: c.launch, chip: chipOf(sit, c.power) }, e, p.self).launch, c.aim, modsOf(sit, forced)[0])));
      c.sift = scoreOf(sit, c.us, c.tags);
      yield* tick();
    }
    cands.sort((a, b) => b.sift - a.sift);
  }
  cands = cands.slice(0, Math.max(1, p.keep));

  // 3. the full look: every kept plan with the same imagined swings
  const look = function* (c, ball) {
    const variants = modsOf(sit, ball);
    const us = [];
    for (let i = 0; i < errs.length; i++) {
      if (sit.expired() && us.length >= 2) break;
      const sw = SW.swing(rival, { launch: c.launch, chip: chipOf(sit, c.power), fog: sit.env.curses.includes('fog') }, errs[i], p.self);
      us.push(worth(sit, imagine(sit, sw.launch, c.aim, variants[i % variants.length])));
      yield* tick();
    }
    return scoreOf(sit, us, c.tags);
  };
  let best = null;
  for (const c of cands) {
    if (sit.expired() && best) break;
    c.score = yield* look(c, forced);
    if (!best || c.score > best.score) best = c;
  }
  if (!best) best = { ...fallback, score: fallback.sift };

  // 4. a power-up ball, when it may spend one and one of them is worth it
  if (!forced && sit.balls.allowed && sit.balls.available.length && !sit.expired()) {
    let pick = null;
    for (const id of shortlist(sit, best)) {
      if (sit.expired()) break;
      // a ball that changes how far it flies needs the club fitted again
      const refit = BOOSTS.has(id) && reaches.length && !best.tags.has('layup') && !teeDriver;
      const c = refit ? { ...best, power: yield* fit(best.club, id) } : best;
      if (refit) c.launch = SW.nominal(bag, c.club, c.power);
      const score = yield* look(c, id);
      if (score - best.score >= sit.balls.threshold && (!pick || score > pick.score)) pick = { ...c, ball: id, score, gain: score - best.score };
    }
    if (pick) best = pick;
  }

  // 5. the rescue drop, when the game offers one and nothing it can hit is worth more
  const drop = sit.game.dropInfo();
  if (drop && (drop.rescue || p.trouble >= 0.5)) {
    const o = { strokes: sit.base.strokes + drop.cost, holed: false, x: drop.spot.x, y: drop.spot.y, lie: drop.spot.lie, penalty: 0, distYd: Math.hypot(sit.pin.x - drop.spot.x, sit.pin.y - drop.spot.y) / YD };
    const u = worth(sit, o);
    if (drop.rescue || u > best.score + 0.03) return finish({ kind: 'drop', tags: new Set(['drop']), score: u, free: drop.cost === 0, target: { x: o.x, y: o.y } });
  }
  return finish(best, { considered: shots.length * aims.length });
}

const BOOSTS = new Set(['rocket', 'fireball', 'titan']);
// The balls worth a look for this shot: what fits it, the rival's favourites first.
function shortlist(sit, best) {
  const have = new Set(sit.balls.available);
  const fits = [];
  const far = (best.nominal ? best.nominal.distYd : 0) > 45 && !best.tags.has('layup');   // it cannot get there
  const wind = (sit.game.conditions.windMph || 0) >= 8 || sit.env.curses.includes('gust');
  if (far) fits.push('rocket', 'fireball', 'titan');
  else if (sit.distYd >= 40) fits.push('sticky', 'homing', 'laser', 'magnet', 'feather', 'yoyo', 'moonball');
  else fits.push('magnet', 'sticky');
  if (wind) fits.push('windcutter');
  if (best.tags.has('carry')) fits.push('skipper');
  if (best.tags.has('shortcut') || best.tags.has('gadget')) fits.push('bouncy');
  const likes = sit.rival.balls.likes;
  // v5:rival-tune a rival whose roster says `only` reaches for its own favourites and nothing
  // else (the first four: a Homing or a Sticky in a weak golfer's hands made the shots that
  // looked like a tour player's)
  const only = sit.rival.balls.only === true;
  return [...new Set(fits)].filter((id) => have.has(id) && (!only || likes.includes(id)))
    .sort((a, b) => (likes.includes(a) ? likes.indexOf(a) : 99) - (likes.includes(b) ? likes.indexOf(b) : 99))
    .slice(0, BALL_SHORTLIST);
}

// ---------- putting ----------
function puttPlan(sit) {
  const g = sit.game;
  const ideal = solvePutt({ from: sit.base.ball, pin: sit.pin, surfaceAt: g.surfaceAt, terrain: g.terrain, physics: {} });
  if (!ideal || !ideal.converged) return null;
  const assisted = sit.puttLevel !== 'off';
  return {
    kind: 'putt', club: 'PT', power: 1, ball: null, tags: new Set(['putt']), ideal, assisted,
    aim: assisted ? 0 : clamp(+ideal.breakDeg.toFixed(1), -sit.aimLimit, sit.aimLimit),
    target: { x: sit.pin.x, y: sit.pin.y }, score: null,
  };
}
// A Magnet on a putt, when the rival may spend one and it is worth it.
function* puttBall(sit, putt) {
  const p = sit.rival.plan;
  if (sit.env.freeBall || !sit.balls.allowed || !sit.balls.available.includes('magnet') || sit.distYd * 3 < 6) return putt;
  if (sit.rival.balls.only === true && !sit.rival.balls.likes.includes('magnet')) return putt;   // v5:rival-tune (shortlist)
  const errs = Array.from({ length: clamp(p.samples, 4, 12) }, () => SW.draw(sit.random));
  const look = (ball) => {
    const v = modsOf(sit, ball);
    let sum = 0;
    errs.forEach((e, i) => { sum += worth(sit, imagine(sit, SW.putt(sit.rival, putt.ideal, e, { assisted: putt.assisted, self: p.self }).launch, putt.aim, v[i % v.length])); });
    return sum / errs.length;
  };
  const plain = look(null);
  yield;
  const magnet = look('magnet');
  return magnet - plain >= sit.balls.threshold ? { ...putt, ball: 'magnet', score: magnet, gain: magnet - plain } : { ...putt, score: plain };
}

function planSync(sit) {
  const it = plan(sit);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

// No search: the club whose level-ground distance fits, straight at the flag (a putt: the
// game's read). What a rival falls back on when its planning fails or runs out of time
// before it has anything.
function safePlan(sit) {
  try {
    if (sit.base.lie === 'green') { const putt = puttPlan(sit); if (putt) return { ...putt, fallback: true }; }
  } catch (_) { /* a chip instead */ }
  const d = sit.distYd;
  const clubs = SW.CLUBS.map((c) => ({ c, yd: sit.flat.clubs[c].totalYd }));
  const reach = clubs.filter((x) => x.yd >= d);
  const pick = reach.length ? reach[reach.length - 1] : clubs[0];
  const power = reach.length ? clamp(Math.pow(d / pick.yd, 0.6), 0.12, 1) : 1;
  return { kind: 'swing', club: pick.c, power, aim: 0, ball: null, tags: new Set(['safe']), launch: SW.nominal(sit.flat.bag, pick.c, power), target: { x: sit.pin.x, y: sit.pin.y }, fallback: true };
}

// The real swing of a plan: launch numbers with the rival's real scatter. e: SW.draw(random).
function swingFor(sit, p, e) {
  if (p.kind === 'putt') return SW.putt(sit.rival, p.ideal, e, { assisted: p.assisted });
  return SW.swing(sit.rival, { launch: p.launch, chip: chipOf(sit, p.power), fog: sit.env.curses.includes('fog') }, e, 1);
}

// A plan played n times with the rival's REAL scatter, on the shadow (nothing of the round
// is touched): the outcomes. For tests and tuning: what a plan is really worth, as against
// what the rival thought of it.
function rollout(sit, p, n, random) {
  const out = [];
  if (!p || p.kind === 'drop') return out;
  const variants = modsOf(sit, p.ball || sit.env.freeBall || null);
  for (let i = 0; i < n; i++) out.push(imagine(sit, swingFor(sit, p, SW.draw(random)).launch, p.aim || 0, variants[i % variants.length]));
  return out;
}

// A plan in words, for the screen (capitals: the HUD's own voice).
function describe(p) {
  if (!p) return '';
  if (p.kind === 'drop') return p.free ? 'TAKES A FREE DROP' : 'TAKES A DROP';
  const aim = Math.abs(p.aim) < 1 ? null : `AIMING ${Math.round(Math.abs(p.aim))}° ${p.aim < 0 ? 'LEFT' : 'RIGHT'}`;
  const club = p.kind === 'putt' ? 'PUTTER' : `${SW.CLUB_WORDS[p.club] || p.club}${p.power < 0.93 ? ` · ${Math.round(p.power * 20) * 5}%` : ''}`;
  return [club, aim].filter(Boolean).join(' · ');
}

module.exports = {
  AIM_STEPS, MOVERS, flatTable, skillOf, strokesToGo, shadowOf, objectiveFor, situation, plan, planSync, safePlan, swingFor, rollout, describe, phi,
};
