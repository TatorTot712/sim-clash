'use strict';
// v5:rival How a rival thinks (lib/rival-plan.js): plans weighed by imagined swings through
// the game's own shot path, what a result is worth, the styles, the time it may take.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/rival-plan');
const SW = require('../lib/rival-swing');
const { rivalById, RIVALS } = require('../lib/rivals');
const { ASSIST_DEFAULTS, modifiersFor } = require('../lib/arcade');
const { pondGame, stageGame } = require('./helpers/rival-bay');

const ENV = { assist: { ...ASSIST_DEFAULTS, putting: 'assist' }, putting: 'assist', curses: [] };
const NO_BALLS = { available: [], allowed: false, threshold: 1 };
const vs = (opp) => P.objectiveFor({ kind: 'match', par: 4, opps: [opp] });
const TEE = { strokes: 0, holed: false, done: false, distYd: 300, lie: 'tee' };
const sitOf = (game, id, o = {}) => P.situation({ game, rival: typeof id === 'string' ? rivalById(id) : id, objective: o.objective || vs(o.opp || TEE), seed: o.seed ?? 5, env: o.env || ENV, balls: o.balls || NO_BALLS, risk: o.risk || 0, expired: o.expired });
const rate = (list, f) => list.filter(f).length / list.length;
const wet = (o) => o.penalty > 0;

test('a plan is weighed on the game\'s own shot path, and planning touches nothing of the round', () => {
  const g = stageGame('pharaohs-gate');
  g.setConditions({ windMph: 9, windFromDeg: 120, gustMph: 6 });
  const before = JSON.stringify([g.ball, g.strokes, g.lie, g.holed, g.over, g.aimOffset, g.scores, g.pickedUp, g.shotLog, g.conditions, g.shotMods]);
  const sit = sitOf(g, 'gale');
  const plan = P.planSync(sit);
  assert.equal(JSON.stringify([g.ball, g.strokes, g.lie, g.holed, g.over, g.aimOffset, g.scores, g.pickedUp, g.shotLog, g.conditions, g.shotMods]), before, 'the real game is as it was');
  assert.ok(plan.kind === 'swing' && SW.CLUBS.includes(plan.club) && plan.sims > 20);
  // what it knows of the wind is the steady wind, never the gust the shot will meet
  assert.deepEqual([sit.shadow.conditions.windMph, sit.shadow.conditions.gustMph, g.conditions.gustMph], [9, 0, 6]);
  assert.equal(sitOf(g, 'mo').shadow.conditions.windMph, 0, 'a rival that does not read the wind plans in still air');
  // the imagined swing of a plan is the real shot: the same launch through Game.handleShot,
  // in the steady wind, finishes where the plan said it would
  const zero = { zs: 0, zd: 0, za: 0, zv: 0, um: 1, uk: 1, ub: 1 };   // no error at all: the plan's own nominal ball
  const real = stageGame('pharaohs-gate');
  real.setConditions({ windMph: 9, windFromDeg: 120, gustMph: 0 });
  real.setAimOffset(plan.aim);
  real.shotMods = modifiersFor(null, ENV.assist, {});
  const r = real.handleShot(SW.ballData(P.swingFor(sit, plan, zero).launch), null);
  assert.ok(Math.abs(r.distToPinYd - plan.nominal.distYd) < 0.2, `the real ball finished ${r.distToPinYd} yd out, the plan said ${plan.nominal.distYd}`);
  // the same seed and the same state: the same plan (another game object, the same stage)
  const other = stageGame('pharaohs-gate');
  other.setConditions({ windMph: 9, windFromDeg: 120, gustMph: 6 });
  const p2 = P.planSync(sitOf(other, 'gale'));
  assert.deepEqual([p2.club, p2.power, p2.aim, p2.score], [plan.club, plan.power, plan.aim, plan.score]);
});

test('water in the way: a rival that sees it goes round, and finds it far less often than the straight ball does', () => {
  const g = stageGame('pharaohs-gate');   // straight at the flag: a long carry over sand and the Gate Pool; the fairway goes round to the left
  g.setConditions({ windMph: 0 });
  const sit = sitOf(g, 'prudence');
  const plan = P.planSync(sit);
  const naive = P.safePlan(sit);
  assert.deepEqual([naive.aim, naive.fallback], [0, true], 'the naive ball: the club for the distance, straight at the pin');
  const mine = P.rollout(sitOf(g, 'prudence'), plan, 120, SW.seeded('w')), straight = P.rollout(sitOf(g, 'prudence'), naive, 120, SW.seeded('w'));
  assert.ok(plan.aim < -8 && plan.tags.has('line'), `she aims left, along the hole's own line (${plan.aim} degrees)`);
  assert.ok(rate(straight, wet) >= 0.12, `straight at the pin is wet ${rate(straight, wet)} of the time`);
  assert.ok(rate(mine, wet) <= rate(straight, wet) - 0.1, `her plan: ${rate(mine, wet)}`);
  assert.ok(rate(mine, wet) <= 0.03);
  // level 1 does not look: straight at the flag, whatever is there
  const buzz = P.planSync(sitOf(stageGame('lagoon-island'), 'buzz'));
  assert.deepEqual([buzz.aim, buzz.club], [0, 'DR']);
});

test('it reads the match: behind it takes the carry on, ahead it lays up', () => {
  const g = pondGame({ pinYd: 215, pondFromYd: 150, pondToYd: 200 });   // lying one, 215 yd out, a pond up to the front of the green
  const behind = P.planSync(sitOf(g, 'gale', { opp: { strokes: 3, holed: true } }));   // the other ball is in for 3: only the green will do
  const ahead = P.planSync(sitOf(g, 'gale', { opp: { strokes: 6, holed: true } }));    // in for 6: anything dry wins
  assert.ok(behind.tags.has('carry') && !behind.tags.has('layup'), `behind: ${P.describe(behind)}`);
  assert.ok(ahead.tags.has('layup'), `ahead: ${P.describe(ahead)}`);
  const a = P.rollout(sitOf(g, 'gale'), behind, 150, SW.seeded('p')), b = P.rollout(sitOf(g, 'gale'), ahead, 150, SW.seeded('p'));
  assert.ok(rate(a, wet) > rate(b, wet) + 0.08, `wet ${rate(a, wet)} going for it, ${rate(b, wet)} laying up`);
  assert.ok(b.every((o) => o.distYd > 40) && rate(a, (o) => o.distYd < 30) > 0.5, 'the lay-up leaves a wedge, the carry is at the green');
  // the state of the match leans on it the same way: must win the hole -> more of a gamble
  const near = pondGame({ pinYd: 190, pondFromYd: 130, pondToYd: 176 });
  const level = { strokes: 1, holed: false, done: false, distYd: 190, lie: 'fairway' };
  const safe = P.situation({ game: near, rival: rivalById('lin'), objective: vs(level), seed: 5, env: ENV, balls: NO_BALLS, risk: -0.5 });
  const bold = P.situation({ game: near, rival: rivalById('lin'), objective: vs(level), seed: 5, env: ENV, balls: NO_BALLS, risk: 0.6 });
  assert.ok(bold.risk > safe.risk);
  assert.deepEqual([safe.risk, bold.risk], [rivalById('lin').plan.risk - 0.5, rivalById('lin').plan.risk + 0.6].map((v) => Math.max(-1, Math.min(1, v))));
});

test('styles: the gambler goes for it where the plodder lays up, and takes the shortcut where she goes round', () => {
  // ahead on the hole, a pond in front: nothing to gain by the carry
  const g = pondGame({ pinYd: 190, pondFromYd: 130, pondToYd: 176 });
  const opp = { strokes: 6, holed: true };
  const dice = P.planSync(sitOf(g, 'dice', { opp })), prudence = P.planSync(sitOf(g, 'prudence', { opp }));
  assert.ok(dice.tags.has('carry') && !dice.tags.has('layup'), `the gambler: ${P.describe(dice)}`);
  assert.ok(prudence.tags.has('layup'), `the plodder: ${P.describe(prudence)}`);
  const d = P.rollout(sitOf(g, 'dice'), dice, 120, SW.seeded('s')), p = P.rollout(sitOf(g, 'prudence'), prudence, 120, SW.seeded('s'));
  assert.ok(rate(d, wet) > rate(p, wet) + 0.08, `wet: the gambler ${rate(d, wet)}, the plodder ${rate(p, wet)}`);
  // off the tee of five stages that have a way round: how often each takes the gamble on
  // instead (a carry over water, an aim at a gadget that sends the ball on)
  const stages = ['pharaohs-gate', 'lighthouse-point', 'frostbite-ridge', 'midnight-mile', 'canyon-run'];
  const plans = (id) => stages.map((st) => { const game = stageGame(st); game.setConditions({ windMph: 0 }); return P.planSync(sitOf(game, id, { seed: 1 })); });
  const gamble = (p) => p.tags.has('carry') || p.tags.has('shortcut');
  const pd = plans('dice'), pp = plans('prudence');
  assert.ok(pd.filter(gamble).length >= 4, `the gambler takes it on at ${pd.filter(gamble).length} of 5`);
  assert.equal(pp.filter(gamble).length, 0, 'the plodder at none');
  assert.ok(pp.filter((p) => p.tags.has('line')).length >= 4, 'she follows the line the hole was routed on');
  assert.ok(pp.every((p) => Math.abs(p.aim) >= 10) && pd.filter((p) => Math.abs(p.aim) < 10).length >= 3, 'so they aim at different places: a player can see it');
});

test('the wind reader aims off for a crosswind; a rival that does not read it aims at the flag', () => {
  const g = pondGame({ pinYd: 170, pondFromYd: 400, pondToYd: 401 });   // no pond in play: an open 170 yd
  g.setConditions({ windMph: 18, windFromDeg: 270 });   // the hole runs north: from the west, it pushes the ball right
  const gale = P.planSync(sitOf(g, 'gale')), mo = P.planSync(sitOf(g, 'mo'));
  assert.ok(gale.aim <= -4, `the weathervane aims left of the flag, into it (${gale.aim})`);
  assert.equal(mo.aim, 0);
  const a = P.rollout(sitOf(g, 'gale'), gale, 100, SW.seeded('c'));
  const b = P.rollout(sitOf(g, 'gale'), { ...gale, aim: 0 }, 100, SW.seeded('c'));
  const mean = (list) => list.reduce((s, o) => s + o.distYd, 0) / list.length;
  assert.ok(mean(a) < mean(b) - 2, `aimed off it finishes ${mean(a).toFixed(1)} yd out, at the flag ${mean(b).toFixed(1)}`);
});

test('weak rivals plan worse as well as swing worse: fewer plans, fewer imagined swings, a flattering idea of themselves', () => {
  const g = stageGame('canyon-run');
  const plans = ['buzz', 'tilly', 'prudence', 'sly', 'isolde'].map((id) => P.planSync(sitOf(g, id)));
  for (let i = 1; i < plans.length; i++) assert.ok(plans[i].sims > plans[i - 1].sims, `sims ${plans.map((p) => p.sims)}`);
  assert.ok(plans[0].sims <= 25 && plans[4].sims >= 150);
  assert.equal(plans[0].aim, 0, 'level 1 looks only straight at the flag');
  // what it thinks of a plan against what the plan is worth: the beginner is far too hopeful
  const lagoon = stageGame('lagoon-island');
  const hope = (id) => {
    const sit = sitOf(lagoon, id);
    const plan = P.planSync(sit);
    const real = P.rollout(sitOf(lagoon, id), plan, 150, SW.seeded('h'));
    return { thought: plan.score, wet: rate(real, wet) };
  };
  const buzz = hope('buzz'), isolde = hope('isolde');
  assert.ok(buzz.thought > 0.7 && buzz.wet > 0.35, `level 1 rates its plan ${buzz.thought.toFixed(2)} and is wet ${buzz.wet}`);
  assert.ok(isolde.wet < 0.05);
});

test('what is left from a spot: farther is more, a worse lie is more, a better rival needs fewer', () => {
  const k = (id, o = {}) => P.skillOf(rivalById(id), { putting: 'assist', dispersion: 0.6, gimmeFt: 8, ...o });
  const top = k('isolde'), low = k('buzz');
  for (const s of [top, low]) {
    let last = 0;
    for (const d of [20, 60, 120, 180, 260, 400, 550]) { const e = P.strokesToGo(d, 'fairway', s); assert.ok(e > last, `${d} yd: ${e}`); last = e; }
    assert.ok(P.strokesToGo(150, 'rough', s) > P.strokesToGo(150, 'fairway', s) && P.strokesToGo(150, 'bunker', s) > P.strokesToGo(150, 'rough', s));
    assert.equal(P.strokesToGo(2, 'green', s), 1, 'inside the tap-in: one more');
    assert.ok(P.strokesToGo(10, 'green', s) > 1 && P.strokesToGo(10, 'green', s) < 2);
    assert.equal(P.strokesToGo(0, 'green', s), 0);
  }
  for (const d of [30, 150, 300, 500]) assert.ok(P.strokesToGo(d, 'fairway', low) > P.strokesToGo(d, 'fairway', top) + 0.4, `from ${d} yd`);
  assert.ok(top.pMake > 0.8 && low.pMake < 0.3 && k('lin').pMake > top.pMake, 'the putting assist\'s window against each rival\'s stroke');
  assert.ok(k('isolde', { putting: 'easy' }).pMake > top.pMake && k('isolde', { putting: 'off' }).pMake < 0.5);
  assert.ok(top.reachYd > 290 && low.reachYd < 170, `a driver: ${Math.round(top.reachYd)} yd against ${Math.round(low.reachYd)}`);
});

test('what a result is worth depends on the game: a hole, a sudden death, a stroke race', () => {
  const g = pondGame();
  const sit = sitOf(g, 'sly');
  const o = (x) => ({ strokes: 2, holed: false, distYd: 20, lie: 'green', penalty: 0, x: 0, y: 150, ...x });
  // a hole against a score that is in: beating it is nearly everything, missing it nearly nothing
  const need3 = vs({ strokes: 3, holed: true });
  assert.ok(need3(o({ holed: true, strokes: 2 }), sit) > 0.95);
  assert.ok(need3(o({ holed: true, strokes: 3 }), sit) > 0.4 && need3(o({ holed: true, strokes: 3 }), sit) < 0.6, 'a tie is worth half');
  assert.ok(need3(o({ holed: true, strokes: 4 }), sit) < 0.05);
  assert.ok(need3(o({ strokes: 6 }), sit) < 0.01, 'out of strokes');
  // against a ball still out it is a matter of degree
  const open = vs({ strokes: 2, holed: false, done: false, distYd: 20, lie: 'green' });
  assert.ok(open(o({ distYd: 2 }), sit) > open(o({ distYd: 25 }), sit) && open(o({ distYd: 25 }), sit) > open(o({ distYd: 25, lie: 'bunker' }), sit));
  assert.equal(P.objectiveFor({ kind: 'match', par: 4, hazardLosesHole: true, opps: [TEE] })(o({ penalty: 1 }), sit), 0, 'where a hazard loses the hole, a wet ball is worth nothing');
  // a sudden death: nearest the pin, a lost ball loses to any ball on land
  const tb = (t) => P.objectiveFor({ kind: 'tiebreak', par: 3, tiebreak: t });
  const first = tb({ best: null, misses: 0, toCome: 1 });
  assert.ok(first(o({ distYd: 2 }), sit) > first(o({ distYd: 12 }), sit) && first(o({ distYd: 12 }), sit) > first(o({ penalty: 1 }), sit));
  const chase = tb({ best: 30, misses: 0, toCome: 0 });
  assert.ok(chase(o({ distYd: 5 }), sit) > 0.9 && chase(o({ distYd: 20 }), sit) < 0.1 && chase(o({ penalty: 1 }), sit) === 0, 'inside 30 ft wins it');
  const gift = tb({ best: null, misses: 1, toCome: 0 });
  assert.deepEqual([gift(o({ distYd: 40 }), sit), gift(o({ penalty: 1 }), sit)], [1, 0.5], 'the other ball is lost: anything on land wins, another lost ball goes again');
  const stay = tb({ goal: 'worst', worst: 60, best: 20, misses: 0, toCome: 0 });
  assert.ok(stay(o({ distYd: 10 }), sit) > 0.8 && stay(o({ distYd: 40 }), sit) < 0.1, 'an elimination: only the farthest goes');
  // a stroke race: every stroke the same, no cliff
  const race = P.objectiveFor({ kind: 'stroke', par: 4 });
  const a = race(o({ holed: true, strokes: 3 }), sit), b = race(o({ holed: true, strokes: 4 }), sit), c = race(o({ holed: true, strokes: 5 }), sit);
  assert.ok(Math.abs((a - b) - (b - c)) < 1e-9 && a > b);
  // a party hole: skins beat the best of the others, an elimination only has to beat the worst
  const field = [{ strokes: 3, holed: true }, { strokes: 5, holed: true }];
  const four = o({ holed: true, strokes: 4 });
  assert.ok(P.objectiveFor({ kind: 'skins', par: 4, opps: field })(four, sit) < 0.05);
  assert.ok(P.objectiveFor({ kind: 'elim', par: 4, opps: field })(four, sit) > 0.95);
});

test('power-up balls: only when it may spend one, only when it is worth it, and a stage\'s free ball rides whatever is planned', () => {
  const g = stageGame('temple-run');   // a par 5: nobody reaches it from the tee
  g.setConditions({ windMph: 0 });
  const have = { available: ['rocket', 'sticky', 'magnet', 'homing'], allowed: true, threshold: 0.02 };
  const spend = P.planSync(sitOf(g, 'sly', { balls: have }));
  assert.equal(spend.ball, 'rocket', 'a long hole, a ball that flies: worth it');
  assert.ok(spend.gain >= 0.02);
  assert.equal(P.planSync(sitOf(g, 'sly', { balls: { ...have, allowed: false } })).ball, null, 'not when it may not');
  assert.equal(P.planSync(sitOf(g, 'sly', { balls: { ...have, threshold: 2 } })).ball, null, 'not when nothing is worth that much');
  assert.equal(P.planSync(sitOf(g, 'sly', { balls: { available: ['gold'], allowed: true, threshold: 0 } })).ball, null, 'a ball that does nothing for the shot is not weighed');
  // a rocket hole: the free ball is on the stroke already, so the plan is made with it and arms nothing
  const free = P.planSync(sitOf(g, 'sly', { balls: have, env: { ...ENV, freeBall: 'rocket' } }));
  const plain = P.planSync(sitOf(g, 'sly'));
  assert.equal(free.ball, null);
  assert.ok(free.nominal.distYd < plain.nominal.distYd - 40, `with the free rocket it expects to be ${Math.round(free.nominal.distYd)} yd out, without ${Math.round(plain.nominal.distYd)}`);
  // a Magnet on a putt that matters
  const green = pondGame({ pinYd: 12, pondFromYd: 400, pondToYd: 401, greenYd: 20 });
  green.lie = 'green';
  const mustHole = { balls: { available: ['magnet'], allowed: true, threshold: 0.02 }, opp: { strokes: 2, holed: true } };
  const putt = P.planSync(sitOf(green, 'prudence', mustHole));
  assert.deepEqual([putt.kind, putt.club, putt.ball], ['putt', 'PT', 'magnet']);
  assert.ok(putt.gain > 0.1);
  assert.equal(P.planSync(sitOf(green, 'prudence', { opp: mustHole.opp })).ball, null);
  assert.equal(P.planSync(sitOf(green, 'buzz', mustHole)).ball, null, 'level 1 is sure he will hole it anyway: he does not think he needs one');
});

test('on a green it putts: the game\'s read, the rival\'s stroke; with the assist off it aims along the break itself', () => {
  const green = pondGame({ pinYd: 10, pondFromYd: 400, pondToYd: 401, greenYd: 20 });
  green.lie = 'green';
  const sit = sitOf(green, 'lin');
  const putt = P.planSync(sit);
  assert.deepEqual([putt.kind, putt.assisted, putt.aim], ['putt', true, 0]);
  assert.equal(P.describe(putt), 'PUTTER');
  const stroke = P.swingFor(sit, putt, { zs: 0, zd: 1, za: 0, zv: 0, um: 1, uk: 1, ub: 1 }).launch;
  assert.ok(stroke.vla === 0 && Math.abs(stroke.hla - rivalById('lin').swing.puttLine) < 1e-9 && Math.abs(stroke.speedMph / putt.ideal.speedMph - SW.PUTT_TARGET) < 1e-9);
  const real = P.planSync(sitOf(green, 'lin', { env: { ...ENV, putting: 'off' } }));
  assert.equal(real.assisted, false);
  const none = P.planSync(sitOf(green, 'lin', { env: { assist: null, putting: null, curses: [] } }));
  assert.equal(none.assisted, false, 'the arcade layer off: the real stroke at the real cup');
});

test('a plan in words', () => {
  assert.equal(P.describe({ kind: 'swing', club: 'I7', power: 1, aim: 0 }), '7 IRON');
  assert.equal(P.describe({ kind: 'swing', club: 'DR', power: 1, aim: -6.4 }), 'DRIVER · AIMING 6° LEFT');
  assert.equal(P.describe({ kind: 'swing', club: 'SW', power: 0.52, aim: 3 }), 'SAND WEDGE · 50% · AIMING 3° RIGHT');
  assert.equal(P.describe({ kind: 'drop', free: true }), 'TAKES A FREE DROP');
  assert.equal(P.describe({ kind: 'drop', free: false }), 'TAKES A DROP');
  assert.equal(P.describe(null), '');
});

test('time: a plan is found well inside the budget, a search that is out of time still answers, and no search at all is always there', () => {
  // the heaviest thinker, off the tee of the stages that cost most to imagine (measured:
  // about 0.2 to 0.6 s here; the bay's budget is 1.5 s; the margin is for a loaded machine)
  let worst = 0;
  for (const id of ['canyon-run', 'temple-run', 'summit-express']) {
    const g = stageGame(id);
    const t0 = Date.now();
    const plan = P.planSync(sitOf(g, 'isolde', { balls: { available: ['rocket', 'homing', 'sticky'], allowed: true, threshold: 0.02 } }));
    worst = Math.max(worst, Date.now() - t0);
    assert.ok(plan.sims < 450, `${id}: ${plan.sims} imagined swings`);
  }
  assert.ok(worst < 6000, `the slowest plan took ${worst} ms`);
  // out of time from the start: the scan and one look, then an answer
  const g = stageGame('canyon-run');
  const full = P.planSync(sitOf(g, 'isolde'));
  let asked = 0;
  const rushed = P.planSync(sitOf(g, 'isolde', { expired: () => { asked++; return true; } }));
  assert.ok(asked > 0 && rushed.kind === 'swing' && SW.CLUBS.includes(rushed.club));
  assert.ok(rushed.sims < full.sims / 3, `${rushed.sims} imagined swings against ${full.sims}`);
  // the plan as a generator: it yields often, so a slice of it never holds the server long
  const it = P.plan(sitOf(g, 'isolde'));
  let steps = 0, r;
  do { r = it.next(); steps++; } while (!r.done);
  assert.ok(steps > 20, `${steps} slices`);
  assert.deepEqual([r.value.club, r.value.power, r.value.aim], [full.club, full.power, full.aim], 'sliced or not, the same plan');
  // no search at all
  const safe = P.safePlan(sitOf(g, 'buzz'));
  assert.deepEqual([safe.kind, safe.club, safe.aim, safe.fallback], ['swing', 'DR', 0, true]);
  const chip = P.safePlan(sitOf(pondGame({ pinYd: 40, pondFromYd: 400, pondToYd: 401 }), 'isolde'));
  assert.ok(chip.club === 'LW' && chip.power < 0.7);
});
