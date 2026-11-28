'use strict';
// v5:rival A rival's turn (docs/rival.md "A rival's turn"). When the player who is up in a
// match is a rival, this takes the swing for it, in four beats:
//
//   wait     the shot before it keeps the screen (and the turn banner gets its moment)
//   think    the plan is searched in small slices (lib/rival-plan.js) so the server stays
//            responsive, with a hard budget: when it runs out the best plan so far is
//            played, and a planning error falls back to a plain safe shot
//   lineup   the aim is on the game (the page draws it), the ball it chose is armed, the
//            box says what it is doing: a short beat a player can read
//   swing    one ball, with the rival's real scatter, down the path a launch monitor's
//            shot takes (playShot, source 'bot')
//
// skip() cuts the waits short (never the swing itself). A change to the match while a turn
// is under way (an undo, a restart, a concession) cancels it; poke() then starts over from
// what the match says now. Nothing here knows the result of a shot before it is played.
//
// It owns no rules: who is up, what a swing does and who won are the match engine's. Timers
// and the clock are injected, so tests run a whole turn without waiting.

const P = require('./rival-plan');
const SW = require('./rival-swing');
const { rivalById, RIVAL_PUTTING } = require('./rivals');

// turnMs: the turn banner's moment. holdMs: how long a result stays up after its ball
// stops. pageMs: with a page watching, how much longer the wait may run (a slow-motion
// finish, an instant replay): the page says when its screen is free (free()), so this is
// only the limit. thinkMinMs / lineUpMs: the least a rival is seen thinking, and lining up.
// v6.2 freeMs: once the page says its turn banner has gone (free()), the wait ends after this
// (the banner was the moment: the camera has glided to the figure and it is settling).
// lineUpMs 3400 -> 4000: the figure's run into its swing (a waggle, a look at the target, the
// forward press: public/render/golfer.js routinePlan) is played in it, and needs the room.
const BEATS = Object.freeze({ turnMs: 1200, freeMs: 350, holdMs: 2600, pageMs: 12000, thinkMinMs: 600, lineUpMs: 4000, maxWaitMs: 14000, retryMs: 3000 });
const BUDGET_MS = 1500;
const SLICE_MS = 12;

// How long a shot keeps the screen: its flight and roll as the page plays them, and the
// two seconds and a bit the result stays up.
function screenMs(result, beats = BEATS) {
  const pts = result && result.sim && Array.isArray(result.sim.points) ? result.sim.points : [];
  const t = pts.length ? +pts[pts.length - 1].t || 0 : 0;
  return Math.min(beats.maxWaitMs, Math.max(0, t * 1000) + beats.holdMs);
}

/**
 * @param {object} c
 *   game, arcade            the bay's
 *   match()                 the match in play, or null
 *   playShot(ball, club, clubData, source)   the server's shot intake
 *   changed()               after the driver changed the match or the game: tell every client
 *   takeDrop(playerId)      the rescue drop for whoever is up (the server's own route)
 *   emit(state)             the driver's state changed (the 'rival' event)
 *   seedFor(matchId)        the seed of a match's swings and plans (a number or a string)
 *   rivalOf(id)             the rival of an id (default: the roster's; tests seat other swing models)
 *   pageHolds()             a page is watching: the wait for the shot on screen may run longer (free() ends it)
 *   now, setTimer, clearTimer, defer   the clock and the timers
 *   budgetMs, sliceMs, beats           the planning budget, a slice, the waits (ms)
 */
function createRivalDriver(c) {
  const now = c.now || Date.now;
  const setTimer = c.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = c.clearTimer || ((t) => clearTimeout(t));
  const defer = c.defer || ((fn) => setImmediate(fn));
  const beats = { ...BEATS, ...(c.beats || {}) };
  // (beats given without freeMs, as BIRDIE_RIVAL_BEATS_MS gives them: the wait after free() is the turn banner's, as it was)
  if (c.beats && c.beats.turnMs !== undefined && c.beats.freeMs === undefined) beats.freeMs = c.beats.turnMs;
  const budgetMs = Number.isFinite(c.budgetMs) ? c.budgetMs : BUDGET_MS;
  const sliceMs = Number.isFinite(c.sliceMs) ? c.sliceMs : SLICE_MS;
  const log = c.log || console;
  const { game, arcade } = c;

  let turn = null;          // { key, playerId, rival, phase, timer, skip, plan, sit, since }
  let busyUntil = 0;        // the shot on screen keeps it until then
  let memo = null;          // per match: { id, swings: random, turns, ballsOnHole: { hole: n }, trickOnHole: {} }
  const stats = { turns: 0, fallbacks: 0, expired: 0, lastPlanMs: 0, maxPlanMs: 0 };

  const emit = () => { try { if (c.emit) c.emit(view()); } catch (_) { /* a listener must not stop a turn */ } };
  const view = () => (turn ? {
    playerId: turn.playerId, rivalId: turn.rival.id, phase: turn.phase, since: turn.since,
    text: turn.plan ? P.describe(turn.plan) : null,
    aim: turn.plan && Number.isFinite(turn.plan.aim) ? turn.plan.aim : null,
    ball: turn.plan ? turn.plan.ball || null : null,
    target: turn.plan && turn.plan.target ? { x: +turn.plan.target.x.toFixed(1), y: +turn.plan.target.y.toFixed(1) } : null,
    // v6:golfer for the figure the page draws at the rival's ball: the club in hand, and how
    // long from this event to the swing (the page starts the backswing so impact lands on it)
    club: turn.plan ? (turn.plan.kind === 'putt' ? 'PT' : turn.plan.club || null) : null,
    swingInMs: turn.phase === 'lineup' ? (turn.skip ? 0 : beats.lineUpMs) : null,
  } : null);

  function cancel() {
    if (!turn) return;
    if (turn.timer) clearTimer(turn.timer);
    turn.dead = true;
    turn = null;
    emit();
  }

  const memoOf = (m) => {
    if (!memo || memo.id !== m.id) {
      const seed = c.seedFor ? c.seedFor(m.id) : `${m.id}:${now()}`;
      memo = { id: m.id, seed, swings: SW.seeded(`${seed}:swing`), turns: 0, balls: {}, tricks: {} };
    }
    return memo;
  };

  // Who is up, when it is a rival and a swing is awaited: { m, st, p, rival, key } or null.
  function up() {
    const m = c.match();
    if (!m || !m.active || (m.phase !== 'play' && m.phase !== 'tiebreak') || m.waiting) return null;
    if (!game.course) return null;
    const st = m.state();
    const p = st.players.find((x) => x.id === st.currentPlayerId);
    const rival = p && p.rival ? (c.rivalOf ? c.rivalOf(p.rival.id) : rivalById(p.rival.id)) : null;
    if (!rival) return null;
    const round = st.tiebreak ? st.tiebreak.round : 0;
    // spot: where in the match this swing is (the plan's seed is made from it, not from the
    // match's id, which is random: the same seed must give the same match)
    const spot = `${st.holeNumber}|${st.phase}|${round}|${p.id}|${p.strokes}|${st.holeResults.length}`;
    return { m, st, p, rival, spot, key: `${st.id}|${spot}` };
  }

  // ---- what the rival may spend, how the match leans on it, what a result is worth ----
  const decider = (st) => st.maxHoles === 1 || Boolean(st.matchPoint) || st.holeNumber >= st.maxHoles;
  function ballPolicy(u) {
    const { st, p, rival } = u;
    const none = { available: [], allowed: false, threshold: 1 };
    if (st.options.powerups === 'off' || p.armedPowerup) return none;
    if (p.charges !== null && !(p.charges > 0)) return none;
    const all = (arcade && Array.isArray(arcade.catalogueBalls) ? arcade.catalogueBalls : require('./arcade').POWERUPS.filter((b) => b.kind === 'ball').map((b) => b.id));
    const available = all.filter((id) => st.options.powerups === 'unlimited' || !p.usedPowerups.includes(id));
    const spent = memoOf(u.m).balls[st.holeNumber] || 0;
    const clutch = p.shotFor === 'win' || p.shotFor === 'tie' || p.mustHole;
    const last = decider(st);
    const use = rival.balls.use;
    if (use === 'early') return { available, allowed: true, threshold: rival.level === 1 ? -0.03 : 0 };
    if (use === 'hoard') return { available, allowed: last, threshold: 0 };
    if (use === 'clutch') return { available, allowed: clutch || last, threshold: 0.02 };
    return { available, allowed: spent < 1, threshold: last ? 0.02 : 0.05 };
  }
  function matchRisk(u) {
    const { st, p, rival } = u;
    if (st.party || !st.target || !(rival.plan.read > 0)) return 0;
    const o = st.players.find((x) => x.id !== p.id);
    const meAt = p.holesWon + 1 >= st.target, oppAt = o.holesWon + 1 >= st.target;
    const r = oppAt && !meAt ? 0.6 : meAt && !oppAt ? -0.5 : Math.max(-0.4, Math.min(0.4, -0.2 * (p.holesWon - o.holesWon)));
    return r * rival.plan.read;
  }
  function viewOf(u) {
    const { st, p } = u;
    const others = st.players.filter((x) => x.id !== p.id && !x.out);
    if (st.phase === 'tiebreak' && st.tiebreak) {
      const tb = st.tiebreak;
      const mine = tb.results.filter((r) => r.round === tb.round && r.playerId !== p.id);
      const dry = mine.filter((r) => !r.miss).map((r) => r.ft);
      return { kind: 'tiebreak', par: st.par, tiebreak: {
        goal: tb.goal || 'best', best: dry.length ? Math.min(...dry) : null, worst: dry.length ? Math.max(...dry) : null,
        misses: mine.filter((r) => r.miss).length, toCome: Math.max(0, tb.pending.length - 1),
      } };
    }
    return {
      kind: st.party || 'match', par: st.par || 4, cap: (st.par || 4) + (st.options.strokeCap || 3), hazardLosesHole: st.options.hazardLosesHole === true,
      opps: others.map((x) => ({ strokes: x.strokes, holed: x.holed, done: Boolean(x.capped || x.pickedUp), distYd: x.distToPinYd || 0, lie: x.lie })),
    };
  }
  // The stage's free ball rides on this stroke (a rocket hole's first stroke; an arena's every ball).
  const freeBallOf = (u) => (u.st.stage && u.st.stage.freeBall && u.p.strokes === 0 ? u.st.stage.freeBall : null);

  function situationOf(u, expired) {
    const { m, st, p, rival } = u;
    const putting = RIVAL_PUTTING;   // v5:rival-tune a rival putts at the real cup, as the match plays it (lib/match.js beforeShot)
    return P.situation({
      game, rival, seed: `${memoOf(m).seed}:${u.spot}`,
      objective: P.objectiveFor(viewOf(u)),
      env: { assist: arcade && arcade.enabled ? { ...arcade.assist } : null, putting, curses: p.cursedWith ? [p.cursedWith] : [], freeBall: freeBallOf(u) },
      balls: ballPolicy(u), risk: matchRisk(u), expired,
    });
  }

  // A trick on the player, when this rival plays them and the moment suits it.
  function maybeTrick(u) {
    const { m, st, p, rival } = u;
    const how = rival.balls.tricks;
    if (how === 'never' || st.options.powerups === 'off' || st.phase !== 'play') return null;
    if (p.charges !== null && !(p.charges > (p.armedPowerup ? 1 : 0))) return null;
    const mm = memoOf(m);
    if (mm.tricks[st.holeNumber]) return null;
    const o = st.players.filter((x) => x.id !== p.id && !x.out && !x.rival && !x.cursedWith && !x.holed && !x.capped && !x.pickedUp)
      .sort((a, b) => a.strokes - b.strokes)[0];
    if (!o) return null;
    const fits = (id) => (id === 'tiny-cup' ? o.lie === 'green' : (o.distToPinYd || 0) > 60);
    const id = rival.balls.trickLikes.find((t) => (st.options.powerups === 'unlimited' || !p.usedPowerups.includes(t)) && fits(t));
    if (!id) return null;
    const close = o.strokes <= p.strokes + 1;
    if (how === 'clutch' && !((decider(st) || o.lie === 'green') && close)) return null;
    try { m.arm(p.id, id, o.id); mm.tricks[st.holeNumber] = id; return id; } catch (_) { return null; }
  }

  // ---- the beats ----
  function start(u) {
    const mm = memoOf(u.m);
    mm.turns++;
    stats.turns++;
    turn = { key: u.key, playerId: u.p.id, rival: u.rival, phase: 'wait', timer: null, skip: false, plan: null, sit: null, since: now() };
    emit();
    const shown = busyUntil - now();
    // v6:golfer with a page watching, the wait runs until the page says its turn banner has gone
    // (free()), at the start of a hole as after a shot: a swing behind the banner is one nobody saw
    const wait = Math.max(beats.turnMs, shown) + (c.pageHolds && c.pageHolds() ? beats.pageMs : 0);
    const t = turn;
    t.next = () => think(t);
    t.timer = setTimer(() => { t.timer = null; if (!t.dead) think(t); }, wait);
  }

  function think(t) {
    if (t.dead || turn !== t) return;
    const u = up();
    if (!u || u.key !== t.key) { cancel(); return poke(); }
    t.phase = 'think';
    t.since = now();
    t.next = null;
    emit();
    const t0 = now();
    let it = null;
    const done = (plan, how) => {
      if (t.dead || turn !== t) return;
      stats.lastPlanMs = now() - t0;
      stats.maxPlanMs = Math.max(stats.maxPlanMs, stats.lastPlanMs);
      if (how === 'fallback') stats.fallbacks++;
      t.plan = plan;
      const rest = t.skip ? 0 : Math.max(0, beats.thinkMinMs - (now() - t0));
      t.next = () => lineUp(t);
      t.timer = setTimer(() => { t.timer = null; if (!t.dead) lineUp(t); }, rest);
    };
    const fallback = (error) => {
      log.warn(`[rival] ${t.rival.name}: planning failed (${error && error.message}): a plain safe shot instead`);
      let plan = null;
      try { plan = P.safePlan(t.sit || situationOf(u, () => true)); } catch (e2) { log.warn(`[rival] no safe plan either: ${e2.message}`); }
      done(plan || { kind: 'swing', club: 'I7', power: 1, aim: 0, ball: null, tags: new Set(['safe']), launch: SW.nominal(SW.bagOf(t.rival), 'I7', 1), target: null, fallback: true }, 'fallback');
    };
    let expiredOnce = false;
    const expired = () => { const over = now() - t0 > budgetMs; if (over && !expiredOnce) { expiredOnce = true; stats.expired++; } return over; };
    try {
      t.sit = situationOf(u, expired);
      if (t.rival.plan.script) return done(P.safePlan(t.sit), 'plan');   // (a scripted swinger: no search at all; tests)
      it = P.plan(t.sit);
    } catch (error) { return fallback(error); }
    const slice = () => {
      if (t.dead || turn !== t) return;
      const s0 = now();
      try {
        for (;;) {
          const r = it.next();
          if (r.done) return done(r.value, 'plan');
          if (now() - s0 >= sliceMs) break;
        }
      } catch (error) { return fallback(error); }
      defer(slice);
    };
    defer(slice);
  }

  function lineUp(t) {
    if (t.dead || turn !== t) return;
    const u = up();
    if (!u || u.key !== t.key) { cancel(); return poke(); }
    const plan = t.plan;
    try {
      if (plan.kind === 'drop') {
        // the rescue drop is the turn (a stroke, or free out of a dead lie): no swing follows it
        turn = null; t.dead = true;
        emit();
        c.takeDrop(u.p.id);
        return poke();
      }
      maybeTrick(u);
      game.setAimOffset(plan.aim || 0);
      if (plan.ball) {
        try { u.m.arm(u.p.id, plan.ball); memoOf(u.m).balls[u.st.holeNumber] = (memoOf(u.m).balls[u.st.holeNumber] || 0) + 1; } catch (_) { plan.ball = null; }
      }
    } catch (error) {
      log.warn(`[rival] ${t.rival.name}: could not line up (${error.message})`);
    }
    t.phase = 'lineup';
    t.since = now();
    try { c.changed(); } catch (_) { /* the swing still goes */ }
    // (the match's own change count moved when a ball was armed: the turn is keyed on strokes, not on it)
    emit();
    t.next = () => swing(t);
    t.timer = setTimer(() => { t.timer = null; if (!t.dead) swing(t); }, t.skip ? 0 : beats.lineUpMs);
  }

  function swing(t) {
    if (t.dead || turn !== t) return;
    const u = up();
    if (!u || u.key !== t.key) { cancel(); return poke(); }
    const plan = t.plan;
    let launch;
    try {
      const e = SW.draw(memoOf(u.m).swings);
      const sit = t.sit || situationOf(u, () => true);
      launch = P.swingFor(sit, plan, e).launch;
      game.setAimOffset(plan.aim || 0);   // (a page may have moved it during the beat)
    } catch (error) {
      log.warn(`[rival] ${t.rival.name}: the swing failed (${error.message}): a plain one instead`);
      launch = SW.nominal(SW.bagOf(t.rival), 'I7', 1);
    }
    turn = null;
    t.dead = true;
    emit();
    let result = null;
    try {
      result = c.playShot(SW.ballData(launch), plan.kind === 'putt' ? 'PT' : plan.club || null, null, 'bot');
    } catch (error) {
      log.error(`[rival] ${t.rival.name}: the shot was not played (${error.stack || error.message})`);
    }
    // (a played shot pokes through onShot; one that was not played is tried again after a pause)
    if (!result) { busyUntil = now() + beats.retryMs; poke(); }
    return result;
  }

  // After any change: start, keep or cancel the rival's turn.
  function poke() {
    const u = up();
    if (!u) { if (turn) cancel(); return false; }
    if (turn && turn.key === u.key) return true;
    if (turn) cancel();
    start(u);
    return true;
  }

  return {
    poke,
    // A shot was played (anybody's): it keeps the screen for a while, then whoever is next.
    onShot(result) { busyUntil = now() + screenMs(result, beats); poke(); },
    // The player does not want to wait: the beat that is running ends now.
    skip() {
      if (!turn) return false;
      turn.skip = true;
      busyUntil = 0;
      if (turn.timer && turn.next) { clearTimer(turn.timer); turn.timer = null; const go = turn.next; turn.next = null; go(); }
      return true;
    },
    // The page has the rival's ball on screen (the shot before it has had its time): the
    // wait ends after the turn banner's moment, instead of running to its limit.
    free() {
      if (!turn || turn.phase !== 'wait' || !turn.timer || turn.freed) return false;
      const t = turn;
      t.freed = true;
      clearTimer(t.timer);
      busyUntil = 0;
      t.timer = setTimer(() => { t.timer = null; if (!t.dead) think(t); }, Number.isFinite(beats.freeMs) ? beats.freeMs : beats.turnMs);
      return true;
    },
    // A swing arrived: is it the rival's to take (so anybody else's is not counted)?
    get owns() { return Boolean(up()); },
    get turn() { return view(); },
    get stats() { return { ...stats }; },
    state: view,
    stop() { cancel(); memo = null; busyUntil = 0; },
  };
}

module.exports = { createRivalDriver, screenMs, BEATS, BUDGET_MS, SLICE_MS };
