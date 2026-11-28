// The scenes 1.0.0-beta.4 adds to the trailer: RIVALS (the ladder, a rival over its ball, a
// boss match), hard surfaces (a Rocket into the sheer back walls of Pharaoh's Gate and
// Frostbite Ridge, a ball off Skull Rock), the YARDS / METRES switch on the main menu.
// scenes.mjs lists them after its own; the rest of the trailer (the match, the gadgets, the
// flyovers, party, Bullseye, sudden death) is filmed again by the scenes that were there.
//
// A take's save is staged on the private server (recorder.cjs restartServer({ files })): one
// made-up player (Alex) whose ladder has eleven rivals beaten, so the ladder shows all twelve
// faces with the last boss open, and nothing reads "ALL OPEN FOR TESTING".
//
// The 1.0.0-beta.4 trailer was filmed with (BIRDIE_RIVAL_SEED=trailer-b4 in the environment):
//   shoot.mjs --port 8441 --oc 9441 --scratch .scratch/trailer-b4 --only rv-boss,rv-buzz,rv-clean,wall-pharaoh,wall-frost,...
import { forDistance, putt } from './lib.mjs';

export const PLAYER_ID = 'p_trailer0alex';
const BEATEN = ['buzz', 'mo', 'tilly', 'rosko', 'prudence', 'dice', 'gale', 'sly', 'lin', 'magnus', 'caddie9'];
const STARS = { buzz: 3, mo: 3, tilly: 2, rosko: 2, prudence: 3, dice: 1, gale: 2, sly: 1, lin: 2, magnus: 3, caddie9: 1 };

/** The save files of a take: the roster (Alex, and more when asked) and Alex's ladder. */
export function stagedSave({ names = ['Alex'], beaten = BEATEN } = {}) {
  const t0 = 1795800000000;
  const ids = names.map((n, i) => (i === 0 ? PLAYER_ID : `p_trailer${i}${n.toLowerCase()}`));
  return {
    'leagues.json': { version: 1, players: names.map((name, i) => ({ id: ids[i], name, handicap: 0 })), activePlayerId: ids[0], leagues: [] },
    'rivals.json': {
      version: 1, trashTalk: 'on',
      players: { [PLAYER_ID]: { help: 0, rivals: Object.fromEntries(beaten.map((id, i) => [id, { beaten: true, wins: 1, losses: i % 3 === 1 ? 1 : 0, bestMargin: 2, stars: STARS[id] || 1, last: 'won', firstWinAt: t0 + i * 1e6, at: t0 + i * 1e6 }])) } },
    },
  };
}

// The rival's figure and its box, marked in the clip as they change: 'golfer:address',
// 'golfer:swing', 'golfer:finish', 'golfer:hidden'; 'talk' (with the line) when its bubble speaks.
export const GOLFER_WATCH = `(() => { if (window.__trailerGolfer) return true; window.__trailerGolfer = true;
  let st = null, talk = '';
  const tick = () => {
    try {
      const g = window.__birdie && window.__birdie.scene && window.__birdie.scene.golfer;
      const s = g ? g.state : 'none';
      if (s !== st) { st = s; window.__trailer && window.__trailer.mark('golfer:' + s); }
      const b = document.querySelector('.rv-bubble');
      const t = b ? (b.innerText || '').replace(/\\s+/g, ' ').trim() : '';
      if (t !== talk) { talk = t; if (t && window.__trailer) window.__trailer.mark('talk', { text: t }); }
    } catch (_) { /* the page is changing */ }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return true; })()`;

// only the 3D picture (as the flyovers): every layer of the page but the canvas is hidden
const HUD_OFF = 'body > *:not(#scene), #scene > *:not(canvas) { visibility: hidden !important; }';
export const hud = (c, on) => c.evaluate(`(() => { let st = document.getElementById('trailer-hud'); if (!st) { st = document.createElement('style'); st.id = 'trailer-hud'; document.head.appendChild(st); } st.textContent = ${on ? "''" : JSON.stringify(HUD_OFF)}; return true; })()`);

const ROCKET = { speed: 150, vla: 12, hla: 0, spin: 2500, spinAxis: 0 };   // into the sheer back wall, down onto the shelf (CHANGELOG 1.0.0-beta.4)
const WALLS = {
  'pharaohs-gate': { name: "Pharaoh's Gate" },
  'frostbite-ridge': { name: 'Frostbite Ridge' },
};

export function beta4Scenes({ fresh, who, line, untilPlay, turnBanner, WATCH_REPLAY }) {
  // a rival's turn, filmed as it comes: the glide to its ball, its routine, the swing, the
  // finish, the ball; then whatever it says
  async function rivalTurn(c, n) {
    await c.mark(`rival-up`, { n });
    const ok = await c.waitFor("window.__birdie.scene.golfer && window.__birdie.scene.golfer.state === 'address'", { timeoutMs: 45000, everyMs: 40 });
    if (!ok) { c.say('   (no figure at address)'); return null; }
    const since = Date.now();
    const shot = await c.waitEvent((x) => x.event === 'shot', { since, timeoutMs: 45000 });
    if (shot) await c.mark('rival-shot', { n, lie: shot.data && shot.data.lie, ft: shot.data && shot.data.match && shot.data.match.ft });
    await c.waitFor("!window.__birdie.scene.golfer || window.__birdie.scene.golfer.state === 'hidden'", { timeoutMs: 45000 });
    c.say(`   rival ${n}: ${shot && shot.data ? `${shot.data.lie}, ${shot.data.distToPinYd} yd left` : '?'}  [${line(c.matchNow())}]`);
    return shot;
  }
  // the player's swing in a rival match: the turn banner, a beat, the swing (aimed at the pin)
  async function playerTurn(c, me, swingFor, n) {
    await turnBanner(c, { timeoutMs: 20000 });
    await c.sleep(1200);
    if (me.lie !== 'green') { await c.key('0'); await c.sleep(700); }
    const launch = swingFor(me, n);
    const shot = await c.swing(launch, `alex-${n}`);
    c.say(`   alex ${n}: ${JSON.stringify(launch)} -> ${shot ? `${shot.lie}, ${shot.distToPinYd} yd left${shot.arcade && shot.arcade.callout ? ` "${shot.arcade.callout.text}"` : ''}` : 'not played'}`);
    return shot;
  }
  // a whole rival match, as far as `until` says, recorded as one clip
  async function rivalMatch(c, { name, until, swingFor, holdMs = 5000, clean = false }) {
    let rivalN = 0, alexN = 0;
    for (let guard = 0; guard < 40; guard++) {
      const m = c.matchNow();
      if (until(m, { rivalN, alexN })) break;
      if (!m || !['play', 'tiebreak'].includes(m.phase)) { await c.realSleep(300); continue; }
      const me = who(m);
      if (!me) { await c.realSleep(300); continue; }
      if (me.rival) {
        if (clean === 'first-rival' && rivalN === 0) { await hud(c, false); await c.rec.start(name, { info: { clean: true } }); }
        await rivalTurn(c, rivalN++);
        if (clean === 'first-rival') { await c.sleep(1500); await c.rec.stop(); return; }
      } else {
        await playerTurn(c, me, swingFor, alexN++);
        const before = Date.now();
        await c.waitEvent((x) => x.event === 'match' && x.data && x.t > before + 2500, { since: before, timeoutMs: 30000 });
      }
    }
    await c.sleep(holdMs);
  }
  // Alex: a good drive, an approach for the distance, a putt at the right pace
  const alexSwings = (drives = []) => (me, n) => {
    if (me.lie === 'green') return putt(me.distToPinYd);
    if (me.lie === 'tee' && drives.length) return drives.shift();
    return { ...forDistance(me.distToPinYd), hla: 0 };
  };

  async function toLadder(c, files) {
    await c.goto('/?menu=main', { settleMs: 9000 });
    await c.mouseAway();
    await c.evaluate(WATCH_REPLAY);
    await c.evaluate(GOLFER_WATCH);
    await c.evaluate('window.__birdie.matchUI.openRivalLobby(); true');
    await c.waitFor("document.querySelectorAll('.rv-ladder .rv-card-b').length >= 12", { timeoutMs: 20000 });
    await c.realSleep(1500);
  }

  // a solo run of one stage, the wind calm, the ball on the tee
  async function soloStage(c, id) {
    await c.api('/api/solo/abort', {}).catch(() => {});
    await c.realSleep(400);
    const r = await c.api('/api/solo/start', { kind: 'stage', stage: id, playerId: PLAYER_ID });
    if (!r || !r.ok) throw new Error(`solo/start ${id}: ${r && r.error}`);
    for (let i = 0; i < 120; i++) { const s = await c.get('/api/solo'); if (s && s.run && s.run.phase === 'play') break; await c.realSleep(250); }
    const name = WALLS[id] ? WALLS[id].name : null;
    await c.waitFor(`(() => { const st = window.__birdie.state, s = window.__birdie.scene; return st && ${name ? `st.courseName === ${JSON.stringify(name)} &&` : ''} s.geo && s.pinSim && !s.anim; })()`, { timeoutMs: 60000 });
    await c.api('/api/conditions', { windMph: 0, gustMph: 0, windFromDeg: 0 });
  }

  function wallScene(id, { clean = false } = {}) {
    const tag = id === 'pharaohs-gate' ? 'pharaoh' : 'frost';
    return {
      id: `wall-${tag}${clean ? '-clean' : ''}`,
      title: `${WALLS[id].name}: a 150 mph Rocket from the tee into the sheer back wall, down onto the shelf${clean ? ' (the picture only)' : ''}`,
      async run(c) {
        await fresh(c, `b4-wall-${tag}`, { names: ['Alex'], files: stagedSave() });
        await c.api('/api/arcade/settings', { enabled: true, unlimited: true });
        await c.goto('/?menu=0', { settleMs: 8000 });
        await c.mouseAway();
        await c.evaluate(WATCH_REPLAY);
        await soloStage(c, id);
        await c.sleep(7000);   // the hole intro is over, the address view
        if (clean) await hud(c, false);
        const arm = await c.api('/api/arcade/arm', { id: 'rocket' });
        c.say(`   armed: ${JSON.stringify(arm && (arm.armed || arm.state && arm.state.armed || arm.ok))}`);
        await c.sleep(1200);
        await c.rec.start(`wall-${tag}${clean ? '-clean' : ''}`, { info: { stage: id } });
        await c.sleep(2500);
        const shot = await c.swing(ROCKET, 'rocket');
        const hard = ((shot && shot.sim && shot.sim.events) || []).filter((e) => e.hard).map((e) => `${e.surface}@${e.t}`);
        c.say(`   ${id}: ${shot ? `${shot.lie}, ${shot.distToPinYd} yd left, hard: ${hard.join(' ') || '-'}` : 'not played'}`);
        for (const e of ((shot && shot.sim && shot.sim.events) || []).filter((x) => x.hard)) await c.mark(`hit:${e.surface}`, { at: e.t });
        const pts = shot && shot.sim && shot.sim.points;
        await c.sleep(Math.min(30000, ((pts && pts.length ? pts[pts.length - 1].t : 10) + 7) * 1000));
        await c.rec.stop();
        await c.api('/api/solo/abort', {}).catch(() => {});
      },
    };
  }

  return [
    // ------------------------------------------------------------------------------------
    {
      id: 'rv-boss',
      title: 'title > main menu (YARDS / METRES, U) > RIVALS: the ladder, twelve faces, the last boss > VS > a boss match on Frostbite Ridge, the rival at its ball',
      async run(c) {
        await fresh(c, 'b4-boss', { tapInFt: 3, names: ['Alex'], files: stagedSave() });
        await c.goto('/', { settleMs: 10000 });
        await c.mouseAway();
        await c.evaluate(WATCH_REPLAY);
        await c.evaluate(GOLFER_WATCH);
        await c.rec.start('rv-boss');
        await c.sleep(3600);                                  // the title and its wordmark
        await c.key('Enter'); await c.mark('menu');           // the main menu
        await c.sleep(2600);
        await c.key('U'); await c.mark('metres');             // YARDS / METRES (top right)
        await c.sleep(1700);
        await c.key('U'); await c.mark('yards');
        await c.sleep(1400);
        await c.key('2'); await c.mark('ladder');             // RIVALS: the ladder
        await c.sleep(4500);
        await c.click('[data-rv="play"]').catch(async () => { await c.key('Enter'); });
        await c.mark('start');
        await c.mouseAway();
        await untilPlay(c, Date.now() - 1000);
        await c.mark('play');
        await rivalMatch(c, {
          name: 'rv-boss',
          swingFor: alexSwings([{ speed: 150, vla: 13, hla: 0, spin: 2700, spinAxis: 0 }]),
          until: (m) => Boolean(m && m.holeNumber >= 2 && m.phase === 'play' && m.players.some((p) => p.rival && p.strokes >= 1)),
          holdMs: 6000,
        });
        await c.rec.stop();
        await c.api('/api/match/abort', {});
      },
    },
    // ------------------------------------------------------------------------------------
    {
      id: 'rv-buzz',
      title: 'RIVALS: Buzz Tanner, the loudmouth (level 1), on Sakura Garden: his routine, his swing, his reactions and his lines',
      async run(c) {
        await fresh(c, 'b4-buzz', { tapInFt: 3, names: ['Alex'], files: stagedSave() });
        await toLadder(c);
        await c.click('[data-rv="card"][data-i="0"]');
        await c.mouseAway();
        await c.realSleep(900);
        await c.rec.start('rv-buzz');
        await c.sleep(1500);
        await c.click('[data-rv="play"]').catch(async () => { await c.key('Enter'); });
        await c.mark('start');
        await c.mouseAway();
        await untilPlay(c, Date.now() - 1000);
        await c.mark('play');
        await rivalMatch(c, {
          name: 'rv-buzz',
          swingFor: alexSwings(),
          until: (m) => Boolean(m && (m.phase === 'done' || m.holeNumber >= 2)),
          holdMs: 3000,
        });
        await c.rec.stop();
        await c.api('/api/match/abort', {});
      },
    },
    // ------------------------------------------------------------------------------------
    {
      id: 'rv-clean',
      title: "RIVALS: the rival's first turn with the picture only (for the loop): the glide, the routine, the swing",
      async run(c) {
        await fresh(c, 'b4-buzz', { tapInFt: 3, names: ['Alex'], files: stagedSave() });
        await toLadder(c);
        await c.click('[data-rv="card"][data-i="0"]');
        await c.mouseAway();
        await c.realSleep(900);
        await c.click('[data-rv="play"]').catch(async () => { await c.key('Enter'); });
        await c.mouseAway();
        await untilPlay(c, Date.now() - 1000);
        await rivalMatch(c, { name: 'rv-clean', swingFor: alexSwings(), until: () => false, clean: 'first-rival' });
        await hud(c, true);
        await c.api('/api/match/abort', {});
      },
    },
    // ------------------------------------------------------------------------------------
    wallScene('pharaohs-gate'),
    wallScene('frostbite-ridge'),
    wallScene('pharaohs-gate', { clean: true }),
    wallScene('frostbite-ridge', { clean: true }),
    // ------------------------------------------------------------------------------------
    {
      id: 'g-rock',
      title: 'hard surfaces: a ball that meets rock kicks off it (free play; the swing is found off camera, as the gadget clips are)',
      async run(c) {
        const tries = [
          // Lagoon Island: Skull Rock, the stack in the lagoon's mouth left of the line
          { stage: 'lagoon-island', seed: 31, at: { x: -29, y: 84 }, speeds: [74, 70, 78, 66], vla: [11, 8, 14], spread: [0, 1, -1] },
          // Canyon Run: the gorge's walls
          { stage: 'canyon-run', seed: 32, at: null, speeds: [90, 100, 110, 120, 130, 140], vla: [9, 12, 15], spread: [-30, -24, -18, -12, 12, 18, 24, 30] },
        ];
        let found = null;
        for (const t of tries) {
          await fresh(c, t.seed, { names: ['Alex'], files: stagedSave() });
          const tour = (await c.get('/api/match')).tour;
          const s = [...tour.stages, ...tour.tiebreaks].find((x) => x.id === t.stage);
          await c.api('/api/load-course', { cached: s.file });
          await c.realSleep(300);
          const st = await c.get('/api/state');
          let base = 0;
          if (t.at) {
            const pin = Array.isArray(st.pin) ? { x: st.pin[0], y: st.pin[1] } : st.pin;
            const brg = (a, b) => Math.atan2(b.x - a.x, b.y - a.y) * 180 / Math.PI;
            base = brg(st.ball, t.at) - brg(st.ball, pin);
          }
          const cands = [];
          for (const sp of t.spread) for (const speed of t.speeds) for (const vla of t.vla) cands.push({ speed, vla, hla: 0, spin: Math.round(9000 - speed * 40), spinAxis: 0, aim: Math.round((base + sp) * 2) / 2 });
          c.say(`   ${t.stage}: ${cands.length} swings to try (base aim ${base.toFixed(1)})`);
          for (const cand of cands) {
            await c.api('/api/arcade/reset', {}); await c.api('/api/arcade/settings', { enabled: true });
            await c.api('/api/aim', { offset: cand.aim });
            const since = Date.now();
            await c.api('/api/test-shot', cand);
            const e = await c.waitEvent((x) => x.event === 'shot', { since, timeoutMs: 3000 });
            await c.realSleep(50);
            const shot = e && e.data;
            await c.api('/api/mulligan', {});
            const ev = (shot && shot.sim && shot.sim.events) || [];
            const hard = ev.filter((x) => x.hard && (x.surface === 'rock' || x.surface === 'stone'));
            const first = ev.find((x) => x.type === 'bounce' || x.hard);
            // the first thing the ball meets is the rock, it kicks off it hard, and it ends dry
            const ok = hard.length && first && first.hard && !['water', 'hazard', 'ob', 'lava'].includes(shot.lie) && !(shot.penalty && shot.penalty.strokes);
            if (process.env.TRAILER_DEBUG) c.say(`      ${JSON.stringify(cand)} -> ${shot ? shot.lie : '-'} hard ${hard.map((h) => `${h.surface}@${h.t}`).join(' ')} first ${first ? `${first.type}${first.hard ? ':hard' : ''}` : '-'} penalty ${JSON.stringify(shot && shot.penalty)} ${shot ? shot.distToPinYd : ''} yd`);
            if (ok) { found = { ...t, cand, hard, shot }; break; }
          }
          if (found) break;
        }
        if (!found) throw new Error('g-rock: no swing met rock first and stayed dry');
        c.say(`   g-rock: ${found.stage} ${JSON.stringify(found.cand)} -> ${found.shot.lie}, ${found.shot.distToPinYd} yd left, rock at ${found.hard.map((h) => h.t).join(', ')} s`);
        if (c.fast) return;
        await c.goto('/?menu=0', { settleMs: 9000 });
        await c.mouseAway();
        await c.evaluate(WATCH_REPLAY);
        const aim = found.cand.aim;
        await c.evaluate(`(window.__birdie.lineup.setAim(${aim}), true)`); await c.realSleep(700);
        await c.rec.start('g-rock', { info: { stage: found.stage } });
        await c.sleep(2600);
        const now = ((await c.get('/api/state')) || {}).aimOffset;
        if (Math.abs((now || 0) - aim) > 0.01) { await c.evaluate(`(window.__birdie.lineup.setAim(${aim}), true)`); await c.realSleep(700); }
        const shot = await c.swing(found.cand, 'swing');
        for (const e of ((shot && shot.sim && shot.sim.events) || []).filter((x) => x.hard)) await c.mark(`hit:${e.surface}`, { at: e.t });
        c.say(`   filmed: ${shot ? `${shot.lie}, ${shot.distToPinYd} yd left` : 'not played'}`);
        const pts = shot && shot.sim && shot.sim.points;
        await c.sleep(Math.min(25000, ((pts && pts.length ? pts[pts.length - 1].t : 8) + 6) * 1000));
        await c.rec.stop();
      },
    },
  ];
}
