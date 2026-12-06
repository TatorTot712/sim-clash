// Open-Birdie UI glue: SSE <-> HUD <-> 3D scene.
import { GolfScene } from './render/scene.js';
import { swingKind } from './render/golfer.js';   // v6:golfer which swing a rival's club and distance call for
import { restBallLook, shotBallSkin } from './render/ball-skins.js';   // v2:look the ball takes the look of the armed power-up ball
import { loadHdBundle } from './render/hd-bundle.js';
import { buildHdAckEvidence, validateHdPolicy, waitForCaptureReady } from './render/capture-readiness.js';
import { toPar, forwardLabel, verdict } from './scoring.mjs';
import * as U from './units.mjs';   // v5:units yards, feet and mph, or metres and km/h (SETTINGS > UNITS)
import { FlightView } from './flight-view.js';
import { AimMap } from './aim-map.js';
import { ConditionsUI } from './conditions-ui.js';
import { Lineup, CLUBS, clubByLabel, writeAutoClub } from './lineup.js';
import { LeaguesUI } from './leagues-ui.js';
import { renderClubPanel } from './club-panel.js';
import { parseQualitySetting, qualityLabel } from './render/quality.js';
import { parseSkySetting, SKY_ORDER, SKY_PRESETS } from './render/sky-presets.js';
// The arcade layer (public/arcade): shot grading banners, crowd, power-up balls, slow motion.
import { ArcadeUI } from './arcade/arcade.js';
import { ArcadeAudio } from './arcade/audio.js';
import { planAnticipation } from './arcade/voice/anticipation.js';   // v2:voice the crowd's swell and its payoff
import { arcadeShot } from './arcade/feel.js';
import { cueGate, cueIntensity, gadgetSummary } from './render/gadget-core.js';   // v3:gadgets the sound a gadget contact asks for; the stage intro's list
import { worldClockTime, WORLD_CLOCK_KEY, PLAYER_COLORS } from './render/world-life.js';   // v3:living the living world's settings and colours (docs/living-world.md)
import { setLookThemeOverride } from './render/arcade-look.js';   // v3:living the world clock lays a time of day over a stage
// v3:modes instant replay: a notable shot again, from another camera (docs/modes.md). Imported before the shell and the
// match UI on purpose: while a replay plays, its own key listener must be the first to hear a key (any key skips it).
import { ReplayDirector, jobOfShot, jobOfHighlight } from './arcade/replay.js';
import { replayOffer, replayBeatMs } from './arcade/replay-core.js';
// Match mode (public/arcade/match.js, docs/match.md): a head-to-head on this bay.
import { MatchUI } from './arcade/match.js';
import { PartyUI } from './arcade/party.js';   // v3:modes PARTY: the match UI for two to four players (it IS the match UI; a head-to-head is drawn as before)
import { RivalUI } from './arcade/rival.js';   // v5:rival RIVALS: the same match UI again, with the ladder and the rival's box (a match without a rival is drawn as before)
import { initShell } from './arcade/shell.js';   // v2:shell the game product's front end: title screen, main menu, solo, the in-game chrome
import { mountForesightPanel } from './arcade/foresight-panel.js';   // v2:bridge the Foresight bridge's status and switch (docs/foresight-bridge.md)
import { mountSeeOver } from './arcade/seeover.js';   // v2:seeover the see-over address camera's button and key (V)

const $ = (id) => document.getElementById(id);
// Readiness nonce handed only to the loopback Electron primary client (absent on LAN mirrors).
const query = new URLSearchParams(location.search);
const primaryNonce = query.get('primaryNonce') || '';
const visualCaptureEnabled = query.get('visualCapture') === '1';
// Graphics quality: ?gfx=auto|ultra|high|low overrides the saved choice (Auto by default).
// Visual-capture runs pin High and never auto-downshift, so frames stay comparable.
const GFX_KEY = 'open-birdie.graphics';
const readGfx = () => { try { return localStorage.getItem(GFX_KEY); } catch { return null; } };
let gfxSetting = parseQualitySetting(query.get('gfx') || (visualCaptureEnabled ? 'high' : readGfx()) || 'auto');
// Time of day: ?sky=morning|midday|golden overrides the saved choice (Midday by default;
// visual capture pins Midday unless asked).
const SKY_KEY = 'open-birdie.sky';
const readSky = () => { try { return localStorage.getItem(SKY_KEY); } catch { return null; } };
let skySetting = parseSkySetting(query.get('sky') || (visualCaptureEnabled ? 'midday' : readSky()));
// The shot camera: 'follow' flies with the ball (the default), 'tv' covers it from the
// tee and the landing area (render/flight-camera.js); ?shotcam= overrides the saved one.
// v2:camera 'ball' is the ball cam (behind and above the ball all the way, the pin cam for a
// close finish): the arcade game's default. Its choice is saved under its own key, so a
// 'follow' saved before the ball cam existed does not hide it.
const SHOTCAM_KEY = query.get('arcade') !== '0' && !visualCaptureEnabled ? 'open-birdie.shotcam.arcade' : 'open-birdie.shotcam';
const SHOTCAM_DEFAULT = query.get('arcade') !== '0' && !visualCaptureEnabled ? 'ball' : 'follow';
const readShotCam = () => { try { return localStorage.getItem(SHOTCAM_KEY); } catch { return null; } };
const parseShotCam = (v) => (v === 'tv' || v === 'follow' || v === 'ball' ? v : SHOTCAM_DEFAULT);
let shotCam = parseShotCam(query.get('shotcam') || readShotCam());
// The look: ?look=real|arcade. The arcade game (on unless ?arcade=0) plays in the arcade look
// (render/arcade-look.js): saturated turf, turquoise water, a glowing trail; visual capture stays real.
const lookSetting = query.get('look') || (query.get('arcade') !== '0' && !visualCaptureEnabled ? 'arcade' : 'real');
const scene = new GolfScene($('scene'), { quality: gfxSetting, autoQuality: !visualCaptureEnabled, sky: skySetting, shotCam, look: lookSetting });
const flightView = new FlightView($('flightview'));
const leaguesUI = new LeaguesUI({
  toast: (main, sub) => showToast(main, sub),
  clearStage: () => {
    for (const id of ['scorecard', 'games-menu']) $(id).classList.add('hidden');
    $('btn-score').classList.remove('active');
    $('btn-games').classList.remove('active');
  },
});

// ---------- HUD scale: one layout, zoomed to the window (laptop .. 4K TV) ----------
function fitHud() {
  const w = window.innerWidth, h = window.innerHeight;
  const z = w <= 700 ? 1 : Math.max(0.72, Math.min(1.45, Math.min(w / 1680, h / 945)));
  $('hud').style.zoom = z.toFixed(3);
}
fitHud();
window.addEventListener('resize', fitHud);

// segmented control in the menu: [[value, label]], the current value, pick(value)
function segmented(el, options, current, pick) {
  el.innerHTML = '';
  for (const [value, label] of options) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.dataset.value = value;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', value === current ? 'true' : 'false');
    b.onclick = () => pick(value);
    el.appendChild(b);
  }
}
const markSeg = (el, value) => el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', b.dataset.value === value ? 'true' : 'false'));
function showGfx(q) {
  markSeg($('seg-gfx'), gfxSetting);
  $('seg-gfx').title = `Graphics: ${qualityLabel(q.setting, q.level)} (${q.reason})`;
}
segmented($('seg-gfx'), [['auto', 'Auto'], ['ultra', 'Ultra'], ['high', 'High'], ['low', 'Low']], gfxSetting, (v) => {
  gfxSetting = parseQualitySetting(v);
  try { localStorage.setItem(GFX_KEY, gfxSetting); } catch { /* private mode */ }
  scene.setQuality(gfxSetting);
  showGfx(scene.quality);
});
scene.onQualityChange = showGfx;
showGfx(scene.quality);
segmented($('seg-shotcam'), [['ball', 'Ball cam'], ['follow', 'Follow the ball'], ['tv', 'TV']], shotCam, (v) => {   // v2:camera 'Ball cam'
  shotCam = parseShotCam(v);
  try { localStorage.setItem(SHOTCAM_KEY, shotCam); } catch { /* private mode */ }
  scene.setShotCam(shotCam);
  markSeg($('seg-shotcam'), shotCam);
});
// v3:living WORLD LIFE: how much moves through a stage and answers the game (render/world-events.js).
// Full; Calm (the slow and the far, and only the hole's and the match's own beats); Off (the
// stage is the set it was). ?life=full|calm|off overrides the saved choice for this window.
if (query.get('life')) scene.worldEvents.setMode(query.get('life'), { save: false });
if ($('seg-life')) segmented($('seg-life'), [['full', 'Full'], ['calm', 'Calm'], ['off', 'Off']], scene.worldEvents.mode, (v) => { markSeg($('seg-life'), scene.worldEvents.setMode(v)); });
// v3:living THE WORLD CLOCK, an option, off by default (?worldclock=1 for this window): in a match of
// three holes or more the day moves on, every hole a little later than the last, from day through
// the golden hour and dusk to a floodlit night on the last (render/world-life.js worldClockTime).
// It lays that time of day over the stage's own through the look's override
// (render/arcade-look.js setLookThemeOverride): the stage keeps its ground, trees and props and
// takes the sky and the light of the hour. Off, every stage is as its file says.
let worldClockOn = query.get('worldclock') ? query.get('worldclock') === '1' : (() => { try { return localStorage.getItem(WORLD_CLOCK_KEY) === '1'; } catch { return false; } })();
if ($('seg-worldclock')) segmented($('seg-worldclock'), [['off', 'Off'], ['on', 'On']], worldClockOn ? 'on' : 'off', (v) => {
  worldClockOn = v === 'on';
  try { localStorage.setItem(WORLD_CLOCK_KEY, worldClockOn ? '1' : '0'); } catch { /* private mode */ }
  markSeg($('seg-worldclock'), worldClockOn ? 'on' : 'off');
});
const devLookOverride = !!(query.get('theme') || query.get('tod') || query.get('timeOfDay'));
function worldClock(m) {
  if (devLookOverride) return;                          // ?theme= / ?tod= is someone looking at a look: left alone
  const of = m && !m.aborted && m.phase !== 'done' ? (m.maxHoles || { bo9: 9, bo3: 3 }[(m.format && m.format.id) || m.format] || 1) : 1;
  const st = m && ((m.phase === 'loading' && m.nextStage) || m.stage || m.nextStage);
  const index = st && st.kind === 'tiebreak' ? of - 1 : m ? (m.holesPlayed || 0) : 0;
  setLookThemeOverride(null, of >= 3 ? worldClockTime(index, of, worldClockOn) : null);
}
segmented($('seg-sky'), SKY_ORDER.map((k) => [k, k === 'golden' ? 'Golden' : k === 'fog' ? 'Fog' : SKY_PRESETS[k].label]), skySetting, (v) => {
  skySetting = parseSkySetting(v);
  try { localStorage.setItem(SKY_KEY, skySetting); } catch { /* private mode */ }
  markSeg($('seg-sky'), skySetting);
  // a sky that can't be fetched falls back to midday: show what actually loaded
  scene.setSky(skySetting).then(() => { skySetting = scene.skySetting; markSeg($('seg-sky'), skySetting); });
});

// ---------- lining up: conditions, aim map, prediction ----------
const conditions = new ConditionsUI({ onOpen: () => closeMenu() });
const aimMap = new AimMap($('aim-canvas'), {
  onAim: (v, mark) => { lineup.setMark(mark, { commit: false }); lineup.setAim(v, { commit: false }); },   // v5:clarity the map also says how far out the pointer is: the aim mark
  onAimEnd: (v, mark) => { lineup.setMark(mark, { commit: false }); lineup.setAim(v); },
  onPlan: (pt) => lineup.setLayup(pt),
});
const lineup = new Lineup({
  scene, flightView, aimMap, conditions,
  onClubChange: (key) => { const p = clubPresets[key]; if (p) setPractice(p.speedMph, p.vla, p.spin); },
});
window.__birdie = { scene, lineup, get state() { return state; } };
// the gimme (lib/settings.js): the server keeps it; the state shows what it is
segmented($('seg-gimme'), [['0', 'Off'], ['2', '2 ft'], ['3', '3 ft'], ['5', '5 ft'], ['8', '8 ft'], ['10', '10 ft']], '', (v) => {
  markSeg($('seg-gimme'), v);
  fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gimmeFt: +v }) }).catch(() => {});
});
// v5:units the gimme's choices read in the player's units (the value stays feet)
U.onUnits(() => { for (const b of $('seg-gimme').querySelectorAll('button')) if (+b.dataset.value) b.textContent = U.feet(+b.dataset.value); });
segmented($('seg-autoclub'), [['on', 'On'], ['off', 'Off']], lineup.autoClub ? 'on' : 'off', (v) => {
  lineup.autoClub = v === 'on';
  writeAutoClub(lineup.autoClub);
  markSeg($('seg-autoclub'), v);
});
segmented($('seg-details'), [['off', 'Off'], ['on', 'On']], lineup.details ? 'on' : 'off', (v) => {
  lineup.setDetails(v === 'on');
  markSeg($('seg-details'), v);
});
// the club delivery card beside the last shot (club-panel.js): on unless turned off
const CLUBCARD_KEY = 'open-birdie.clubcard';
let clubCardOn = (() => { try { return localStorage.getItem(CLUBCARD_KEY) !== 'off'; } catch { return true; } })();
let clubCardShot = null;   // the shot whose club data the card shows
segmented($('seg-clubcard'), [['on', 'On'], ['off', 'Off']], clubCardOn ? 'on' : 'off', (v) => {
  clubCardOn = v === 'on';
  try { localStorage.setItem(CLUBCARD_KEY, v); } catch { /* private window */ }
  markSeg($('seg-clubcard'), v);
  showClubCard(clubCardShot);
});
function showClubCard(shot) {
  clubCardShot = shot;
  const el = $('clubpanel');
  const d = clubCardOn && shot && !$('shotpanel').classList.contains('hidden') && !$('shotpanel').classList.contains('no-room') ? shot.clubData : null;
  const label = $('sp-club').textContent;
  renderClubPanel(el, d || null, { clubName: label });
  el.style.top = $('shotpanel').style.top;
}

let state = null;
let pendingState = null;
let animating = false;
let lastHoleKey = '';
let lastIntroKey = '';  // the hole whose name/note toast was shown (once per hole)
let clubPresets = {};
let prevOver = false;   // round-over auto-open latch (open the card once, not every state event)
let reviewHole = null;  // index of a played hole being reviewed on the scorecard
let captureCourse = null;
let captureHd = {
  advertisedIds: [], loadedIds: [], ackRequestIds: [], acknowledgedIds: [], failures: [], ack: null,
};
let captureFonts = { state: visualCaptureEnabled ? 'loading' : 'not-requested' };
if (visualCaptureEnabled) {
  if (!document.fonts?.ready) {
    captureFonts = { state: 'unsupported' };
  } else {
    Promise.resolve(document.fonts.ready).then(
      () => { captureFonts = { state: 'ready' }; },
      (error) => {
        captureFonts = { state: 'failed', error: error?.message || String(error) };
        console.error('[visual-capture] font settlement failed', error);
      },
    );
  }
}

// ---------- state application ----------
// The HUD stat tiles: the round's labels, or a practice session's.
function setStat(id, label, value) {
  $(id).previousElementSibling.textContent = label;
  $(id).textContent = value;
}
const PRACTICE_SHORT = { range: 'RANGE', closest: 'CTP', longdrive: 'LONG', targets: 'TARGET', putting: 'PUTTS', chipping: 'CHIPS', ladder: 'LADDER' };
// putting and chipping: games at a real hole's cup, from a new spot round it every ball
const greenGame = (pr) => pr.mode === 'putting' || pr.mode === 'chipping';

function applyState(s) {
  state = s;
  if (!s.loaded) { openCourseModal(); return; }
  const pr = s.practice || null;   // driving range / mini game session (the round is paused)
  $('course-name').textContent = s.courseName.split(',')[0];
  $('player-name').textContent = s.player ? s.player.name : 'Player 1';
  $('player-avatar').textContent = s.player ? s.player.initials : 'P1';
  leaguesUI.setGameState(s);
  if (pr) {
    const closest = pr.mode === 'closest' && pr.holeRef != null;
    const green = greenGame(pr);
    setStat('hud-hole', closest ? 'HOLE' : 'MODE', closest ? `${pr.holeRef}` : PRACTICE_SHORT[pr.mode]);
    setStat('hud-par', green ? 'HOLE' : 'PAR', green ? `${pr.holeRef}` : closest ? '3' : '–');
    setStat('hud-len', green ? 'TO CUP' : 'FLAG', !green ? `${U.yd(pr.target.yd)}${U.yShort()}`   // v5:units
      : pr.mode === 'putting' ? U.feet(s.distToPinYd * 3) : `${Math.round(U.yd(s.distToPinYd))}${U.yShort()}`);
    setStat('hud-strokes', 'BALLS', pr.ballsTotal ? `${pr.ballsHit}/${pr.ballsTotal}` : `${pr.ballsHit}`);
  } else {
    setStat('hud-hole', 'HOLE', `${s.holeRef ?? s.hole}`); // real course hole number (1,9,10,18…), not play index
    setStat('hud-par', 'PAR', s.par);
    setStat('hud-len', 'LENGTH', `${U.yd(s.scorecardYd ?? s.lengthYd)}${U.yShort()}`);   // v5:units // the play tee's scorecard yardage when researched
    setStat('hud-strokes', 'STROKES', s.strokes);
    const introKey = `${s.courseName}#${s.hole}`;
    if (introKey !== lastIntroKey && !s.over) { lastIntroKey = introKey; showHoleIntro(s); }
  }
  updateForward(s);
  if (!lineup._dragging) {
    lineup.showAim(s.aimOffset);
  }
  updateScoreChip(s);
  markSeg($('seg-gimme'), String(s.settings?.gimmeFt ?? ''));

  // a practice target is its own "hole": a new flag, or a new ball round the green,
  // re-frames the shot from behind the ball
  const key = pr
    ? `${s.courseName}#${pr.mode}@${s.pin[0].toFixed(1)},${s.pin[1].toFixed(1)}<${s.ball.x.toFixed(1)},${s.ball.y.toFixed(1)}`
    : `${s.courseName}#${s.hole}`;
  if (scene.geo) {
    if (key !== lastHoleKey) {
      lastHoleKey = key;
      flightView.newHole(key);
      // the flag reads its yardage on the range, its hole number at a real cup
      scene.setHole({ pin: s.pin, tee: s.tee, ref: pr ? (pr.target.yd != null ? U.yd(pr.target.yd) : pr.holeRef) : (s.holeRef ?? s.hole) }, { x: s.ball.x, y: s.ball.y }, s.aimDeg);
    } else if (!animating) {
      scene.setBall(s.ball);
      scene.setAim(s.aimDeg);
    }
    scene.setPracticeFlags(pr ? pr.flags.filter((f) => f.yd !== pr.target.yd) : []);
    scene.setPracticeGrid(pr && pr.grid
      ? { from: pr.spot, to: s.pin, halfWidth: pr.grid.halfWidthYd * 0.9144, lengthM: 360 }
      : null);
  }
  if (scene.geo) lineup.setState(s);
  buildScorecard(s);
  renderPracticeBoard(s);
  stackShotPanel();

  // round-over: auto-open the card exactly once (latched on the false->true edge), and
  // lock out further play. Lives here so the pendingState/animation path triggers it too.
  if (s.over && !prevOver && !pr) {
    // in the arcade the last shot's grade, points and coins play out first, then the card
    const showCard = () => { if (simClash) return; /* v2:shell the game has its own result cards */ if (state?.over) { $('scorecard').classList.remove('hidden'); $('practice').classList.add('hidden'); } };
    if (arcadeOn) setTimeout(showCard, 5500); else showCard();
  }
  prevOver = s.over;
  $('btn-practice').classList.toggle('hidden', !!s.over && !pr);
  updateMulligan();
  try { rivalGolfer.sync(); } catch (_) { /* v6:golfer before the page is set up */ }
}

// v6:golfer The rival drawn at its ball (render/golfer.js, scene.showGolfer). It is there while
// the ball on screen is the rival's and its turn is on (the server's 'rival' event); it takes
// its swing so that the club meets the ball as the rival's shot arrives (the event says how
// long the lining up lasts), and it is gone when the picture moves to the next ball. Only
// rivals that have a model are drawn (GET /api/rival assets.golfer); the rest play as before.
const RIVAL_SWING_LATE_MS = 120;   // about the server's own time from "swing" to the shot reaching the page (measured: 60 to 190 ms)
// v6.2 the system's reduced-motion setting: the figure still swings, without the fidgets
const reducedMotion = () => { try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } };
const rivalGolfer = {
  phase: null, key: '', ready: null, swingKey: '', lineupAt: 0, committed: false,
  // the rival's turn as the match UI last had it from the server (also on a page that loaded mid-turn)
  get turn() { return matchUI.rvState && matchUI.rvState.turn ? matchUI.rvState.turn : null; },
  onRival(st) {
    const turn = st && st.turn ? st.turn : null;
    if (turn && turn.phase === 'lineup' && this.phase !== 'lineup') {
      this.lineupAt = performance.now();
      // v6.2 a page that first hears of the line-up when it is already under way (it was
      // reloaded mid-turn): the time already gone is taken off, so the swing is not late
      // (the server's clock; on another machine at worst the swing is hurried, never stuck)
      if (this.phase == null && Number.isFinite(turn.since) && Number.isFinite(turn.swingInMs)) this.lineupAt -= Math.max(0, Math.min(turn.swingInMs, Date.now() - turn.since));
    }
    this.phase = turn ? turn.phase : null;
    this.sync();
  },
  // which rival's ball is on screen, if any
  _seat() {
    const m = matchUI.match;
    if (!m || !m.vsRival && !(m.players || []).some((p) => p.rival)) return null;
    if (m.phase !== 'play' && m.phase !== 'tiebreak') return null;
    const seat = (m.players || []).find((p) => p.id === m.currentPlayerId);
    if (!seat || !seat.rival || !state || !state.loaded || !state.player || state.player.id !== seat.id) return null;
    const have = matchUI.rv && matchUI.rv.assets && Array.isArray(matchUI.rv.assets.golfer) ? matchUI.rv.assets.golfer : [];
    return have.includes(seat.rival.id) ? seat.rival : null;
  },
  sync() {
    if (!arcadeOn || visualCaptureEnabled || !scene.golfer || !scene.geo) return;
    this._match();
    // a ball is in the air: the figure stays as it is until the picture moves on. v6.2: the
    // player's own HUD stays aside while the RIVAL's ball flies (it came back at impact, over the
    // figure's follow-through and the flight); it comes back with the player's own ball
    if (animating) { document.documentElement.classList.toggle('rv-turn', this.flying); return; }
    const rival = this._seat();
    // the player's own controls (the ball dock, the aim and club row) step aside while a rival is over its ball
    document.documentElement.classList.toggle('rv-turn', Boolean(rival && (this.turn || this.key)));
    if (!rival) { this.leave(); return; }
    // its swing is under way: nothing about the NEXT turn (which the server may announce before
    // this shot has even arrived) touches the figure until this shot is over (leave())
    if (this.committed) return;
    // (the server ends the turn just before it plays the shot: the figure stays for the shot that is on its way)
    if (!this.turn) return;
    const distM = Math.hypot(state.pin[0] - state.ball.x, state.pin[1] - state.ball.y);
    const club = this.turn.club || (state.lie === 'green' ? 'PT' : distM > 175 ? 'DR' : 'I7');
    const kind = swingKind({ club, isPutt: club === 'PT', distM });
    // v6.2 how far this shot is meant to go (where it aims to finish, else the pin): the size of a chip or a putt
    const tg = this.turn.target;
    const goM = tg && Number.isFinite(tg.x) && Number.isFinite(tg.y) ? Math.hypot(tg.x - state.ball.x, tg.y - state.ball.y) : distM;
    const key = `${rival.id}|${state.hole}|${state.strokes}|${state.ball.x.toFixed(1)},${state.ball.y.toFixed(1)}|${kind}`;
    if (key !== this.key) {
      this.key = key;
      this.ready = scene.showGolfer(`/arcade/rivals/${rival.id}/golfer.glb`, { kind, distM: goM, reduced: reducedMotion() }).catch(() => false);
    }
    if (this.turn.phase === 'lineup' && Number.isFinite(this.turn.swingInMs) && this.swingKey !== key) {
      this.swingKey = key;
      // The club is timed to arrive a little AFTER the shot is due: the shot's own arrival puts
      // the clip on its impact frame (strike()), so the ball always leaves off the club face; a
      // club that got there first would have swung through a ball that then sat a moment longer.
      const due = this.lineupAt + this.turn.swingInMs + RIVAL_SWING_LATE_MS;
      this.committed = true;
      // (a shot that never comes, e.g. one the server could not play, does not leave the figure stuck in its finish)
      clearTimeout(this.giveUp);
      this.giveUp = setTimeout(() => { if (this.key === key && !animating) { this.leave(); this.sync(); } }, this.turn.swingInMs + 6000);
      this.ready.then((ok) => { if (ok && this.key === key) scene.golfer.swing(Math.max(0, due - performance.now())); else if (this.key === key) this.committed = false; });
    }
  },
  strike() { clearTimeout(this.giveUp); if (scene.golfer && scene.golfer.visible) scene.golfer.strike(); },
  // the figure goes (its shot is over, or the ball on screen is no longer its own). v6.2 soft:
  // it stays while the picture glides away from it (scene.hideGolfer), never vanishing in view
  leave({ soft = false } = {}) { this.committed = false; clearTimeout(this.giveUp); if (this.key) { this.key = ''; this.swingKey = ''; this.ready = null; scene.hideGolfer({ soft }); } },
  flying: false,   // v6.2 the ball in the air is the rival's (the 'shot' handler)
  // v6.2 its ball has stopped while it is still on screen (a putt, a short chip: the picture has
  // not gone far): its body reacts as its box does (the box's expression, just applied)
  react(seqBefore) {
    const box = matchUI.box;
    if (!box || !scene.golfer || !scene.golfer.visible || box.animSeq === seqBefore) return;
    scene.golfer.react(box.expression);
  },
  // v6.2 a match with a rival in it: the camera glides between balls, and the models of its
  // rivals are loaded now (not on their first turn: no stall, no pop when the figure first shows)
  _match() {
    const m = matchUI.match;
    const live = Boolean(m && (m.phase === 'play' || m.phase === 'tiebreak' || m.phase === 'intro' || m.phase === 'hole-result') && (m.players || []).some((p) => p.rival));
    scene.glideOn = live;
    if (!live) return;
    const have = matchUI.rv && matchUI.rv.assets && Array.isArray(matchUI.rv.assets.golfer) ? matchUI.rv.assets.golfer : [];
    this.preloaded ||= new Set();
    for (const p of m.players) {
      if (!p.rival || !have.includes(p.rival.id) || this.preloaded.has(p.rival.id)) continue;
      this.preloaded.add(p.rival.id);
      scene.preloadGolfer(`/arcade/rivals/${p.rival.id}/golfer.glb`);
    }
  },
};

async function loadGeometry() {
  const geo = await (await fetch('/api/course-geometry')).json();
  if (!geo || !geo.name) return;
  captureCourse = { name: geo.name, revision: geo.courseRevision };
  // geo.hd is an ARRAY of bundle metadata (one per built hole) or null. Load each;
  // a single failed bundle just drops that one hole's HD relief, not the rest.
  const metas = Array.isArray(geo.hd) ? geo.hd : (geo.hd ? [geo.hd] : []);
  captureHd = {
    advertisedIds: metas.map((meta) => meta.bundleId),
    loadedIds: [],
    ackRequestIds: [],
    acknowledgedIds: [],
    failures: [],
    ack: null,
  };
  let hdAssets = [];
  if (metas.length) {
    const loaded = await Promise.all(metas.map(async (meta) => {
      try {
        return {
          asset: await loadHdBundle(meta, {
            imageDecoder: (bytes, opts) => createImageBitmap(new Blob([bytes]), opts),
            expectedRevision: geo.courseRevision,
          }),
          meta,
          error: null,
        };
      } catch (error) {
        console.warn('[hd] bundle load failed — skipping hole', meta && meta.hole, error && error.message);
        return { asset: null, meta, error: error?.message || String(error) };
      }
    }));
    hdAssets = loaded.map((entry) => entry.asset).filter(Boolean);
    captureHd.loadedIds = loaded.filter((entry) => entry.asset).map((entry) => entry.meta.bundleId);
    captureHd.failures = loaded.filter((entry) => entry.error).map((entry) => ({
      bundleId: entry.meta?.bundleId || null,
      hole: entry.meta?.hole || null,
      message: entry.error,
    }));
  }
  const mode = hdAssets.length ? 'hd' : 'procedural';
  worldClock(pendingMatch !== undefined ? pendingMatch : matchUI.match);   // v3:living the hour this hole is played at (an option, off by default)
  scene.loadCourse(geo, { hdAssets });
  aimMap.setCourse(geo);
  matchUI.setStageGadgets?.(geo.arcade?.id || null, gadgetSummary(geo.gadgets));   // v3:gadgets the stage intro's GADGETS row
  if (visualCaptureEnabled) await scene.compileVisualCaptureShaders();
  lastHoleKey = '';
  if (state) applyState(state);
  if (arcadeOn) syncBallSkin();   // v2:qa the new course's free ball (a rocket hole) reaches the ball and the dock
  // Acknowledge readiness so the server activates the matching physics. HD courses are
  // held at runtimeReady:false until this; plain courses are already ready. The ack
  // names the FULL advertised bundle set (the server requires the exact active set);
  // physics is server-side, so it stays HD even if a client texture decode failed.
  if (metas.length) {
    const requestedBundleIds = metas.map((meta) => meta.bundleId);
    captureHd.ackRequestIds = [...requestedBundleIds];
    try {
      const response = await fetch('/api/course-runtime-ready', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courseRevision: geo.courseRevision, bundleIds: requestedBundleIds, mode, primaryNonce }),
      });
      captureHd.ack = await response.json();
      Object.assign(captureHd, buildHdAckEvidence(requestedBundleIds, captureHd.ack));
    } catch (e) {
      captureHd.ack = { ok: false, error: e?.message || String(e) };
      Object.assign(captureHd, buildHdAckEvidence(requestedBundleIds, captureHd.ack));
      /* LAN mirror / transient — the server's readiness timeout covers it */
    }
  }
}

if (query.get('visualCapture') === '1') {
  window.__birdie.visualCapture = Object.freeze({
    status() {
      const render = scene.visualCaptureStatus();
      return {
        course: captureCourse,
        runtimeReady: !!state?.runtimeReady,
        environment: render.environment,
        loader: render.loader,
        hd: JSON.parse(JSON.stringify(captureHd)),
        fonts: { ...captureFonts },
        shaderCompile: render.shaderCompile,
        postfx: render.postfx,
      };
    },
    waitUntilReady(options = {}) {
      return waitForCaptureReady({
        ...options,
        status: () => this.status(),
        nextFrame: () => new Promise((resolve) => requestAnimationFrame(resolve)),
      });
    },
    applyFrame(frame) {
      return scene.renderVisualCaptureStill(frame);
    },
    canvasPng() {
      return scene.renderer.domElement.toDataURL('image/png');
    },
    diagnostics(options = {}) {
      return { ...this.status(), scene: scene.visualCaptureDiagnostics(options) };
    },
    samplePerformance(options = {}) {
      return scene.sampleVisualCapturePerformance(options);
    },
    vegetationTextureChecksums() {
      return scene.visualCaptureVegetationChecksums();
    },
    validateHdPolicy(policy) {
      return validateHdPolicy(captureHd, policy);
    },
  });
}

// ---------- arcade layer ----------
// ?arcade=0 plays the plain simulator. The server grades every shot either way; this only
// decides whether the client shows it (and re-times the ball for slow motion).
const arcadeOn = query.get('arcade') !== '0' && !visualCaptureEnabled;
// ?sound=0 plays the arcade silently (the banners and effects stay)
const arcadeAudio = arcadeOn && query.get('sound') !== '0' ? new ArcadeAudio() : null;   // unlocks itself on the first click or key
scene.worldEvents.audio = arcadeAudio;   // v3:living a beat's one cue, through the guarded cue() (the names: render/world-life.js LIVING_CUES)
// v3:gadgets each gadget contact of a shot, as the ball reaches it (render/gadgets.js onHit): its
// one-shot through the guarded cue API. The cue files are the sound stream's (gadget-ring, -pad,
// -bumper, -break, -coin, -warp, -geyser, -strip, -fan, -zone, -thud); a name the engine does not
// know is silent. Coins are let through at most once every 80 ms. Nothing loops.
{
  const gadgetCue = cueGate();
  scene.gadgets.onHit = (ev) => {
    if (!arcadeAudio) return;
    const name = gadgetCue(ev, performance.now());
    if (name) { try { arcadeAudio.cue?.(name, { intensity: cueIntensity(ev) }); } catch { /* a cue never breaks a shot */ } }
  };
}
const arcade = arcadeOn ? new ArcadeUI({
  hud: $('hud'), audio: arcadeAudio,
  fetchJson: (url, opts) => fetch(url, opts).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  // v2:qa where the ball is on screen (client px): the dock's armed tab lifts clear of it
  ballScreen: () => {
    if (animating || !scene.ball || !scene.ball.visible || !scene.geo) return null;
    const v = scene.ball.position.clone().project(scene.camera);
    if (!(v.z < 1)) return null;
    const r = scene.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  },
  // v2:playability a spot of the course on screen (client px): the rescue drop's ghost marker
  worldScreen: (x, y) => {
    if (animating || !scene.geo || !scene.ball || typeof scene.hAt !== 'function') return null;
    const v = scene.ball.position.clone().set(x, scene.hAt(x, y) + 0.05, -y).project(scene.camera);
    if (!(v.z < 1) || v.z < -1) return null;
    const r = scene.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  },
}) : null;
// v2:seeover the arcade's address camera sees over what hides the target, fades what stands in
// the way, and flies up to a view from above (by itself when nothing else will do; on the V key
// and the VIEW FROM ABOVE button any time). ?seeover=0 keeps the plain address camera.
if (arcadeOn && query.get('seeover') !== '0') {
  mountSeeOver({
    scene, host: $('hud'),
    blocked: () => $('course-modal').style.display !== 'none' || !!$('hud').querySelector('.mt-menu:not(.hidden), .mt-stray:not(.hidden), .mt-screen:not(.hidden)'),
  });
}
// ---------- match mode ----------
// The server owns the match (lib/match.js); this is its lobby, VS header, ticker and
// result screen. ?match=1 opens the lobby on load.
const matchUI = new (RivalUI || PartyUI || MatchUI)({   // v3:modes (v5:rival)
  hud: $('hud'),
  // error answers carry their reason in the body ({ok: false, error}), so no r.ok test
  fetchJson: (url, opts) => fetch(url, opts).then((r) => r.json()).catch(() => null),
  toast: (main, sub) => { showToast(main, sub); $('toast').dataset.from = 'match'; /* v2:qa a match error stays visible over a match screen */ }, audio: arcadeAudio,   // v2:match-ui the announcer and SFX (null with ?sound=0)
  shotClock: 0,   // no shot clock: nobody wants a countdown while setting up to hit a real ball (was 45)
});
window.__birdie.matchUI = matchUI;   // v6:golfer v6.2 (tools that film a match: the RIVALS ladder, the box)
// A match state that arrived while a ball was in the air waits for it to stop, so the
// header never gives the result away (undefined: none waiting; null is "no match").
let pendingMatch;
// v2:qa How long the finished shot keeps the screen before the match moves on to the other
// player's ball (ms; 0: at once). Only when the turn really passes to the other player in
// the same hole: a decided hole brings its own result screen, the same player's next shot
// stays on the same ball anyway.
let resultHold = null;
const RESULT_HOLD_MS = 2000;
function matchResultHoldMs(shot, next) {
  const by = shot && shot.match ? shot.match.playerId : null;
  if (!arcadeOn || !by || !next || next.aborted) return 0;
  if (next.phase !== 'play' && next.phase !== 'tiebreak') return 0;
  if (!next.currentPlayerId) return 0;
  // v6.2 a rival that plays again (two shots in a row) is held on its result too: the figure
  // stood at its next ball the instant the last one stopped, under that shot's own banner
  const rivalAgain = next.currentPlayerId === by && (next.players || []).some((p) => p.id === by && p.rival);
  if (next.currentPlayerId === by && !rivalAgain) return 0;
  // an epic banner (DRAINED IT!, HOLE IN ONE!!!) runs longer than the rest
  return shot.arcade && shot.arcade.callout && shot.arcade.callout.tone === 'epic' ? RESULT_HOLD_MS + 1300 : RESULT_HOLD_MS;
}
function flushMatch() {
  if (pendingMatch === undefined) return;
  const m = pendingMatch;
  pendingMatch = undefined;
  matchUI.onMatch(m);
  arcade?.setMatch(matchUI.dockState ? matchUI.dockState(m) : m);   // v2:arcade-hud the ball dock becomes the loadout of whoever is up (null: back to solo) (v3:modes with who a trick goes to, in a party)
  if (arcadeOn) crowdOnMatch(m);   // v3:stadium a wave on the sudden-death intro, the works on a win
  if (arcadeOn) scene.worldEvents.matchUpdate(m);   // v3:living the match's beats: the leader's colours, SUDDEN DEATH, a knockout, the winner's sky
  rivalGolfer.sync();   // v6:golfer whose ball is up may have changed
}
if (query.get('match') === '1') matchUI.openLobby();
if (query.get('party') === '1') matchUI.openPartyLobby?.();   // v3:modes
matchUI.onDockChange = () => arcade?.setMatch(matchUI.dockState(matchUI.match));   // v3:modes the player who is up picked another target for their trick
// Sound on or off, remembered (key S). Off silences every arcade sound; the banners stay.
const SOUND_KEY = 'open-birdie.arcade.sound';
let arcadeSound = (() => { try { return localStorage.getItem(SOUND_KEY) !== '0'; } catch { return true; } })();
arcadeAudio?.setEnabled(arcadeSound);
function toggleArcadeSound() {
  if (!arcadeAudio) return;
  arcadeSound = !arcadeSound;
  arcadeAudio.setEnabled(arcadeSound);
  try { localStorage.setItem(SOUND_KEY, arcadeSound ? '1' : '0'); } catch { /* private mode */ }
  showToast(arcadeSound ? 'Sound on' : 'Sound off', 'Press S to switch it back');
}
// Unlimited power-up balls (key U): party mode. Every ball is always available and none
// runs out. A shot still spends the armed ball: arm one again for the next shot.
async function toggleUnlimitedBalls() {
  if (!arcadeOn) return;
  try {
    const now = await (await fetch('/api/arcade')).json();
    const r = await postJson('/api/arcade/settings', { unlimited: !now.unlimited });
    showToast(r.unlimited ? '∞ Unlimited power-ups ON' : 'Unlimited power-ups off',
      r.unlimited ? 'Every ball, never runs out. Arm one before each shot' : 'Back to the balls you have earned');
  } catch { showToast('Power-ups', 'The game is not answering'); }
}
let slowmoTimers = [];
// the sound of time slowing, at each slow-motion window of the shot about to play (feel.js)
function scheduleSlowmoAudio(sim, shot) {
  slowmoTimers.forEach(clearTimeout);
  slowmoTimers = [];
  if (!arcadeAudio) return;
  // v2:voice anticipation, then payoff: the gallery rises as the ball tracks at the hole and peaks on
  // the frame the outcome is known (the roar on the drop, the groan on a lip-out, applause for close)
  for (const step of planAnticipation(sim, shot || {})) {
    slowmoTimers.push(setTimeout(() => {
      if (step.do === 'anticipate') arcadeAudio.anticipate?.({ seconds: step.seconds, intensity: 0.9 });
      else arcadeAudio.resolve?.(step.outcome, { intensity: 1 });
    }, Math.max(0, step.at * 1000)));
  }
  for (const w of sim.slowmo || []) {
    if (w.reason === 'close') continue;   // too gentle to announce
    slowmoTimers.push(setTimeout(() => { arcadeAudio.cue('slowmo-in'); arcadeAudio.duck?.(0.5, w.t1 - w.t0); }, w.t0 * 1000));
    slowmoTimers.push(setTimeout(() => arcadeAudio.cue('slowmo-out'), w.t1 * 1000));
  }
}

// v3:stadium The stands react in step with what the game already knows (scene.props.crowdReact:
// the crowd, the big screens, and on a win the confetti, flame jets and fireworks). No sound of
// its own: these are the moments the gallery's voice and the callouts land on.
//   tense   through the slow-motion approach to the pin (feel.js windows 'holing', 'lip', 'close')
//   cheer   as the ball drops, when it stops stone dead, on a good or an epic callout
//   groan   on a lip-out, a ball in the water, a bad callout
//   wave    on the sudden-death intro          win    when the match is decided
let crowdTimers = [];
function scheduleCrowd(shot) {
  crowdTimers.forEach(clearTimeout);
  crowdTimers = [];
  const sim = shot && shot.sim;
  if (!sim || !scene.props || !scene.props.crowdReact) return;
  const react = (kind, opts) => scene.props.crowdReact(kind, opts);
  const later = (sec, fn) => crowdTimers.push(setTimeout(fn, Math.max(0, sec * 1000)));
  const pin = scene.pinSim ? { x: scene.pinSim.x, y: scene.pinSim.y } : null;
  const pts = sim.points || [], endS = Number.isFinite(sim.playS) ? sim.playS : pts.length ? pts[pts.length - 1].t : 0;
  for (const w of sim.slowmo || []) if (w.reason === 'holing' || w.reason === 'lip' || w.reason === 'close') later(w.t0, () => react('tense', { at: pin }));
  let told = false;
  for (const step of planAnticipation(sim, shot)) {
    if (step.do !== 'resolve') continue;
    told = true;
    later(step.at, () => react(step.outcome === 'out' ? 'groan' : 'cheer', { at: pin, intensity: step.outcome === 'in' ? 2 : 1, label: step.outcome === 'in' ? 'IN THE HOLE!' : step.outcome === 'out' ? 'SO CLOSE' : 'STONE DEAD' }));
  }
  const wet = (sim.events || []).find((ev) => ev.type === 'water');
  const c = shot.arcade && shot.arcade.callout;
  if (wet && !told) later(Number.isFinite(wet.t) ? wet.t : endS, () => react('groan', { at: { x: wet.x, y: wet.y }, label: (c && c.text) || 'SPLASH!' }));
  else if (c && !told) later(endS + 0.25, () => { if (c.tone === 'epic' || c.tone === 'good') react('cheer', { intensity: c.tone === 'epic' ? 1.6 : 1, label: c.text }); else if (c.tone === 'bad') react('groan', { label: c.text }); });
  else if (!told) later(endS, () => react('calm'));
}
let crowdMatchKey = '';
function crowdOnMatch(m) {
  const key = m && !m.aborted ? `${m.id}|${m.phase}|${(m.holeResults || []).length}` : '';
  if (key === crowdMatchKey) return;
  crowdMatchKey = key;
  if (!key || !scene.props || !scene.props.crowdReact) return;
  const stage = m.stage || m.nextStage;
  const wave = () => scene.props.crowdReact('wave', { intensity: 2, label: 'SUDDEN DEATH' });
  if (m.phase === 'tiebreak') wave();
  else if (m.phase === 'intro' && stage && stage.kind === 'tiebreak') setTimeout(wave, 2500);   // the arena's models are still arriving
  else if (m.phase === 'done' && m.winnerId) {
    const who = (m.players || []).find((p) => p.id === m.winnerId);
    scene.props.crowdReact('win', { label: who && who.name ? `${String(who.name).toUpperCase().slice(0, 10)} WINS!` : 'WINNER!' });
  } else if (m.phase === 'hole-result') scene.props.crowdReact('cheer', { intensity: 1.2, label: '' });
}

// v3:living THE WORLD ANSWERS (render/world-events.js, docs/living-world.md): a shot's beats go on the
// world's reaction bus, each for the frame its cause is on screen (the bus plays ONE at a time):
// a Rocket leaving, a splash, a snowman hit, and at the stop the hole's celebration, a great
// shot's flare or a bad one's laugh. Seen, and at most one cue each; nothing here waits for it.
function worldShot(shot) {
  const m = matchUI.match && !matchUI.match.aborted ? matchUI.match : null;
  const by = shot.match && m ? (m.players || []).findIndex((p) => p.id === shot.match.playerId) : -1;
  const who = by >= 0 ? m.players[by] : null;
  const slot = who ? (who.slot === 1 || who.slot === 2 ? who.slot : by + 1) : 0;
  let screen = null;
  if (shot.holed) {
    // what the big screens say once the roar has had its moment: who, and what it was for
    const diff = (shot.strokes || 0) - (state?.par ?? 4);
    const names = { '-3': 'ALBATROSS', '-2': 'EAGLE', '-1': 'BIRDIE', 0: 'PAR', 1: 'BOGEY', 2: 'DOUBLE BOGEY' };
    screen = { title: who && who.name ? String(who.name).toUpperCase().slice(0, 18) : 'IN THE HOLE', big: shot.strokes === 1 ? 'HOLE IN ONE' : (names[diff] ?? `${shot.strokes} STROKES`), sub: `HOLED IN ${shot.strokes}`, color: slot ? PLAYER_COLORS[slot] : '#ffd21f' };
  }
  scene.worldEvents.shotStart(shot, { playerSlot: slot, screen });
}

// ---------- SSE ----------
const es = new EventSource('/events');
// v2:shell The game product (the default; docs/sim-clash-shell.md): a title screen and a main
// menu in front of everything, solo play, and none of the simulator's chrome. In the
// simulator (BIRDIE_PRODUCT=open-birdie on the server, or ?sim=1) initShell() returns null
// and nothing below changes.
const shell = initShell({
  query, scene, matchUI, arcade, audio: arcadeAudio, events: es, toast: (main, sub) => showToast(main, sub),
  getState: () => state, isAnimating: () => animating,
  sound: { get: () => arcadeSound, toggle: () => toggleArcadeSound() },
  openSliders: () => $('practice').classList.remove('hidden'),
});
const simClash = !!shell;
// v2:connect the launch-monitor wizard (docs/launch-monitors.md). The game's shell mounts it itself (first run, SETTINGS > LAUNCH MONITOR, ?connect=1); in the simulator ?connect=1 opens it as an overlay
if (!simClash && query.get('connect') === '1') import('./arcade/connect.js').then((m) => m.ConnectWizard.overlay({ audio: arcadeAudio, events: es })).catch((err) => console.warn('[connect] the wizard did not load', err));
es.addEventListener('state', (e) => {
  const s = JSON.parse(e.data);
  if (s.settings?.units) U.setUnits(s.settings.units);   // v5:units the setting travels with the state (a state with no course loaded carries none: the units stay); a change redraws what is on screen (U.onUnits)
  arcade?.setGameState(s);
  matchUI.setGameState?.(s);   // v2:playability the match menu's DROP ON THE LINE
  if (animating) pendingState = s;
  else applyState(s);
});
// v5:units the units were switched: what is on screen is written again (the screens with their own listeners redraw themselves)
U.onUnits(() => {
  if (state) { arcade?.setGameState(state); matchUI.setGameState?.(state); }
  try { if (arcade && arcade.snap) arcade.onState({}); } catch { /* the next snapshot draws it */ }   // the dock's effect lines, the challenges
  if (state && state.loaded && !animating) applyState(state);
  if (lastShot && lastShot.shot && !$('shotpanel').classList.contains('hidden')) showShotData(lastShot.shot, lastShot.plan, 'restore');
});
es.addEventListener('course', () => {
  loadGeometry(); closeCourseModal(); loadLibrary();
  $('scorecard').classList.add('hidden');   // the last course's card does not follow onto the new one
  $('btn-score').classList.remove('active');
});
// Scenery (buildings, real trees, the aerial photo) can arrive after the course is
// playable. Same activation, so the HD assets and the round stay: re-read the
// geometry and rebuild the scene in place (deferred by the scene while a shot flies).
let sceneryTimer = null;
es.addEventListener('scenery', (e) => {
  const info = JSON.parse(e.data);
  clearTimeout(sceneryTimer);
  sceneryTimer = setTimeout(() => { refreshScenery(info).catch((err) => console.warn('[scenery] refresh failed', err)); }, 400);
});
async function refreshScenery(info) {
  if (!scene.geo || !captureCourse || info.courseRevision !== captureCourse.revision) return;
  const geo = await (await fetch('/api/course-geometry')).json();
  if (!geo || geo.courseRevision !== captureCourse.revision) return; // a newer course took over
  if (typeof scene._rebuildScenery !== 'function') { await loadGeometry(); return; }
  scene.geo = geo;
  scene._rebuildScenery();
}
// Progress of a cloud download/build (shown in the course picker while a pick is in
// flight) and of background scenery (a small status line over the course).
let pickInFlight = false;
let statusHide = null;
es.addEventListener('course-progress', (e) => {
  const p = JSON.parse(e.data);
  const text = p.message ? `${p.message}${Number.isFinite(p.pct) ? ` ${Math.round(p.pct)}%` : ''}` : '';
  if (pickInFlight && p.stage !== 'scenery') {
    if (!text) return;
    const msg = $('course-msg');
    msg.className = 'muted';
    msg.innerHTML = '<span class="loading-spin"></span>';
    msg.append(text); // text node: never markup from the server
    return;
  }
  const el = $('course-status');
  clearTimeout(statusHide);
  if (p.done || !text) { statusHide = setTimeout(() => el.classList.add('hidden'), 1200); return; }
  el.textContent = text;
  el.classList.remove('hidden');
});
es.addEventListener('leagues', (e) => {
  const d = JSON.parse(e.data);
  leaguesUI.setData(d);
  matchUI.setPlayers(d.players);   // the match lobby follows the roster
});
es.addEventListener('league-card', (e) => leaguesUI.cardPosted(JSON.parse(e.data)));
es.addEventListener('lm', (e) => {
  const lm = JSON.parse(e.data);
  $('lm-status').classList.toggle('connected', lm.connected);
  $('lm-text').textContent = lm.connected ? 'Monitor connected' : 'Monitor offline';
  if (lm.connected && lm.source === 'foresight') $('lm-text').textContent = 'Monitor connected · Foresight';   // v2:bridge which way the shots come
});
// v2:bridge the simulator's menu drawer: Launch monitor (the game's own screens mount the same panel in SETTINGS > LAUNCH MONITOR)
if ($('foresight-panel')) mountForesightPanel($('foresight-panel'), { events: es });
let lineupBack = null;   // after a shot lands: back to lining up the next one
let lastShot = null;     // { shot, plan, savedId, mulled }: the round's latest shot (Save, mulligan)
let replay = null;       // a saved shot replaying (the round is not touched), or null
es.addEventListener('arcade', (e) => arcade?.onArcade(JSON.parse(e.data)));
es.addEventListener('arcade-state', (e) => arcade?.onState(JSON.parse(e.data)));
// v2:playability a rescue drop was taken (POST /api/drop, /api/match/drop): the last shot's
// trace goes, the banner says FREE DROP or DROP +1, and the state that follows puts the ball
// on its new spot and frames it there
es.addEventListener('drop', (e) => {
  clearTimeout(lineupBack);
  scene.clearShot();
  aimMap.setShot([]);
  flightView.lineup();
  lastHoleKey = '';
  arcade?.onDrop(JSON.parse(e.data));
});
// v2:look BALL SKINS: the ball on the grass IS the ball that is armed (render/ball-skins.js).
// In a match it is the ball of whoever is up (their armed ball, or the stage's free ball on
// their first stroke; a gust cast on them swirls round it); in solo play the bay's armed
// ball, or the course's free ball on the hole's first stroke; else plain white. The ball in
// flight is the one the server says was hit (playShot's ballSkin, below), whatever is armed
// meanwhile: these listeners only ever change the ball at rest.
const ballLook = { arcade: null, match: null, game: null };
function syncBallSkin() {
  const g = ballLook.game;
  const r = restBallLook({
    match: ballLook.match, arcade: ballLook.arcade, courseArcade: scene.geo?.arcade || null,
    strokes: g?.strokes, practice: !!g?.practice, holed: !!g?.holed,
  });
  scene.setBallSkin(r.skin, { curse: r.curse });
  // v2:qa solo play on a rocket hole: the dock says FREE <BALL> before the tee shot (the
  // course geometry carries arcade.freeBall; the server plays the first stroke with it)
  const ca = scene.geo?.arcade || null;
  arcade?.setFreeBall?.(ca && ca.freeBall && g && g.loaded && !g.practice && !g.holed && !g.over && Number(g.strokes) === 0 ? String(ca.freeBall) : null);
}
if (arcadeOn) {
  es.addEventListener('arcade-state', (e) => { ballLook.arcade = JSON.parse(e.data); syncBallSkin(); });
  es.addEventListener('arcade', (e) => { const a = JSON.parse(e.data); if (a && a.state) { ballLook.arcade = a.state; syncBallSkin(); } });
  es.addEventListener('match', (e) => { ballLook.match = JSON.parse(e.data); syncBallSkin(); });
  es.addEventListener('state', (e) => { ballLook.game = JSON.parse(e.data); syncBallSkin(); });
  fetch('/api/arcade').then((r) => r.json()).then((a) => { ballLook.arcade = a; syncBallSkin(); }).catch(() => {});
  fetch('/api/match').then((r) => r.json()).then((m) => { ballLook.match = (m && m.match) || null; syncBallSkin(); }).catch(() => {});
}
es.addEventListener('rival', (e) => { try { const st = JSON.parse(e.data); matchUI.onRival?.(st); rivalGolfer.onRival(st); } catch (_) { /* the next one */ } });   // v5:rival the rival's turn, its face and its line (v6:golfer and its figure at the ball)
// 'match' follows 'shot' at once, before the ball has flown: held until it stops
es.addEventListener('match', (e) => {
  pendingMatch = JSON.parse(e.data);
  if (!animating) flushMatch();
});
es.addEventListener('shot', (e) => {
  const raw = JSON.parse(e.data);
  // the shot as it plays: re-timed for slow motion at the moments that matter (arcade/feel.js).
  // Where the ball goes is the server's; only the clock is the arcade's.
  const shot = arcadeOn ? arcadeShot(raw, state, { powerup: raw.arcade?.powerup || null }) : raw;
  if (replay) endReplay();    // a live ball mid-replay: back to the round's hole first
  cancelInstantReplay();      // v3:modes ... and an instant replay never delays a player who is ready: the live shot is played now
  matchUI.onShotStart?.();    // v5:rival a ball is in the air: the rival's box holds its reaction until it stops
  if (raw.source === 'bot') rivalGolfer.strike();   // v6:golfer the rival's club meets the ball on this very frame
  rivalGolfer.flying = raw.source === 'bot';        // v6:golfer v6.2 (the player's HUD stays aside while it flies)
  const plan = lineup.pred;   // what this club was predicted to do, for the comparison
  lastShot = { shot, plan, savedId: null, mulled: false };
  showShotData(shot, plan);
  setSaveButton();
  animating = true;
  updateMulligan();
  clearTimeout(lineupBack);
  lineup.setFlying(true);
  flightView.startShot(shot);
  if (arcadeOn) { arcade.onShot(shot, state); scheduleSlowmoAudio(shot.sim, shot); /* v2:voice the result too: holed, distance to the pin */ scheduleCrowd(shot); /* v3:stadium the stands react too */ worldShot(shot); /* v3:living and the world */ }
  const treeCallout = treeCalloutFor(shot);
  const pts = shot.sim.points || [];
  let shown = 0;
  clearTimeout(resultHold);   // v2:qa a new ball: the last shot's held result is history
  const settle = () => {
    animating = false;
    rivalGolfer.flying = false;
    rivalGolfer.leave({ soft: true }); rivalGolfer.sync();   // v6:golfer the figure leaves with its shot (v6.2 once the picture has glided off it), and comes back for its next
    flightView.finish();
    aimMap.setShot(pts);
    lineup.setFlying(false);
    if (pendingState) { applyState(pendingState); pendingState = null; }
    flushMatch();
    updateMulligan();
    lineupBack = setTimeout(() => flightView.lineup(), 4200);
  };
  scene.playShot(shot.sim.points, shot.sim.flightTime, function shotEnded() {
    // v3:modes a notable shot of a match (the server marks it: shot.highlight) is played again, once, from
    // another camera, before anything moves on: the game's state stays held back as it is while a ball is
    // in the air, and this very function runs again when the replay is over, skipped or not. In solo play
    // the replay is only offered (a chip, key P) and nothing waits.
    if (!shot.replayed) { const seq = matchUI.box ? matchUI.box.animSeq : null; matchUI.onBallStopped?.(); if (raw.source === 'bot') rivalGolfer.react(seq); }   // v5:rival the result is known: the rival reacts (once: not again after the replay); v6.2 its figure too, when it is on screen
    if (!shot.replayed && instantReplay(shot, () => { shot.replayed = true; shotEnded(); })) return;
    // v2:qa In a match the next state belongs to the OTHER player: the camera would cut to
    // their ball the moment this one stops, with this shot's callout banner landing over
    // it. Hold the picture on the ball that was just hit while its banner plays; a swing
    // that arrives meanwhile cuts in as always (the 'shot' handler clears the hold).
    // (a match shot gets no toast: the header has the strokes and the distance, the last-shot
    // panel the numbers, the callout banner the story, and the toast's line is the banner's)
    const inMatch = !!(shot.match && shot.match.playerId);
    const holdMs = shot.replayed ? 0 /* v3:modes its replay was the hold */ : matchResultHoldMs(shot, pendingMatch);
    // the shot that decided the hole (or the sudden death): the match UI gets its state now
    // and runs its own banner and result screen; the picture stays on that shot behind them
    const decided = inMatch && arcadeOn && pendingMatch && !pendingMatch.aborted && (pendingMatch.phase === 'hole-result' || pendingMatch.phase === 'done');
    if (decided) { flushMatch(); resultHold = setTimeout(settle, RESULT_HOLD_MS + 600); return; }
    if (!holdMs) { settle(); if (!inMatch) shotToast(shot); return; }
    resultHold = setTimeout(settle, holdMs);
  }, {
    onProgress: (t) => {
      flightView.setTime(t);
      scene.worldEvents.shotProgress(t);   // v3:living the world's beats ride the shot's own clock
      treeCallout(t);
      // the map traces the ball, a few times a second
      let i = shown;
      while (i < pts.length && pts[i].t <= t) i++;
      if (i - shown >= 6 || (i === pts.length && shown !== i)) { shown = i; aimMap.setShot(pts.slice(0, i)); }
    },
    isPutt: !!shot.sim.isPutt,
    spinRpm: shot.launch?.totalSpin, spinAxisDeg: shot.launch?.spinAxis,
    events: shot.sim.events,   // bounces, water, trees: what the landing throws up (render/impact-fx.js)
    toPlayTime: shot.sim.toPlayTime || null,   // v3:gadgets shot time -> the picture's clock (a geyser fires on the shot's own time)
    ballSkin: arcadeOn ? shotBallSkin(raw) : null,   // v2:look the ball that was hit (the server's word), its look kept to the end of the shot
    // a good shot, or a power-up ball, flies with a burning trail in its own colour (arcade/feel.js shotTrail)
    ...(shot.trail ? { trail: true, trailColor: shot.trail.color, trailHeat: shot.trail.heat } : {}),
  });
});

// ---------- v3:modes instant replay and highlights (arcade/replay.js, replay-core.js; docs/modes.md) ----------
// The director films a shot again from an alternate camera; this is WHEN it does, and how the
// picture and the game's held state are put back. Three ways in:
//   inline   after a notable shot of a match, by itself, once: a beat for the shot's own callout,
//            then the replay, then the shot's usual ending (instantReplay, from the 'shot' handler)
//   offered  in solo play: a chip (key P) for a few seconds; a press plays it (playReplayAlone)
//   the reel a highlight asked for from the HIGHLIGHTS screen or the winner screen's SHOT OF THE
//            MATCH: the server puts its stage in the bay and sends 'replay' (below)
// A live ball ends any of them at once (cancelInstantReplay, first thing in the 'shot' handler);
// any key, a click, or a swing the server dropped ('swing-ignored', 'shell-swing') skips one.
// ?replay=0: no replay plays by itself (tools that drive a match over HTTP).
const director = arcadeOn && !visualCaptureEnabled ? new ReplayDirector({ scene, audio: arcadeAudio }) : null;
const replayAuto = query.get('replay') !== '0';
let rp = null;          // the replay that has the picture, or is about to: { kind: 'inline' | 'alone', timer, then }
let rpAutoId = null;    // the highlight that last played by itself (the winner screen does not play it twice)
let reel = null;        // the reel as the server has it (the 'highlights' event)
let chipJob = null;
let chipTimer = null;
const chipEl = director ? document.body.appendChild(Object.assign(document.createElement('button'), { type: 'button', className: 'rp-chip rp-hidden' })) : null;
if (chipEl) chipEl.addEventListener('click', () => playOffered());
function replayPlayerOf(shot) {
  const id = shot.match ? shot.match.playerId : null;
  const list = (pendingMatch && pendingMatch.players) || (matchUI.match && matchUI.match.players) || [];
  const p = id != null ? list.find((x) => String(x.id) === String(id)) : null;
  if (p) return { name: p.name, slot: p.slot };
  return state && state.player ? { name: state.player.name, slot: null } : null;
}
function showReplayChip(job, offer) {
  if (!chipEl) return;
  chipJob = job;
  chipEl.innerHTML = '<kbd>P</kbd>▶ REPLAY<span></span>';
  chipEl.querySelector('span').textContent = U.text(offer.title || '');   // v5:units
  chipEl.classList.remove('rp-hidden');
  try { arcadeAudio?.cue?.('replay-offer'); } catch { /* a cue never breaks a shot */ }   // a soft pluck as the chip appears
  clearTimeout(chipTimer);
  chipTimer = setTimeout(hideReplayChip, 9000);
}
function hideReplayChip() {
  clearTimeout(chipTimer);
  chipJob = null;
  if (chipEl) chipEl.classList.add('rp-hidden');
}
function playOffered() {
  const job = chipJob;
  hideReplayChip();
  if (job) playReplayAlone(job);
}
// The ball of a live shot has stopped. True: its replay is on its way (after a beat) and `then` runs when it is over.
function instantReplay(shot, then) {
  if (!director) return false;
  hideReplayChip();
  const offer = replayOffer(shot);
  if (!offer) return false;
  const job = jobOfShot(shot, { title: offer.title, player: replayPlayerOf(shot), pin: scene.pinSim ? { ...scene.pinSim } : null, ballSkin: shotBallSkin(shot) });
  if (!job) return false;
  if (!offer.auto) { showReplayChip(job, offer); return false; }   // solo play: offered, never forced
  if (!replayAuto) return false;
  const mine = { kind: 'inline', timer: null, then };
  rp = mine;
  mine.timer = setTimeout(() => {
    mine.timer = null;
    if (rp !== mine) return;
    rpAutoId = offer.id;
    const ok = director.play(job, { onEnd: (why) => {
      if (rp !== mine) return;   // a live ball took over: its own handler runs the show
      rp = null;
      then();
      requestAnimationFrame(() => { if (!scene.anim && scene.camMode === 'idle') scene._snapIdleCam?.(); });   // a cut back, not a swoop
    } });
    if (!ok) { rp = null; then(); }
  }, replayBeatMs(shot));
  return true;
}
// A replay that is not part of a live shot's ending: the offered one, and the reel's.
function playReplayAlone(job) {
  if (!director || !job || animating || replay || rp) return false;
  hideReplayChip();
  const mine = { kind: 'alone', timer: null };
  rp = mine;
  animating = true;
  clearTimeout(lineupBack);
  lineup.setFlying(true);
  updateMulligan();
  const ok = director.play(job, { onEnd: () => { if (rp !== mine) return; rp = null; endReplayAlone(); } });
  if (!ok) { rp = null; endReplayAlone(); }
  return ok;
}
// Back to the game as it stands: its hole, its ball, whatever state arrived meanwhile.
function endReplayAlone() {
  animating = false;
  lineup.setFlying(false);
  scene.clearShot();
  lastHoleKey = '';
  const s = pendingState || state;
  pendingState = null;
  if (s) applyState(s);
  flushMatch();
  updateMulligan();
  if (!scene.anim && scene.camMode === 'idle') scene._snapIdleCam?.();
}
// A live ball is here: whatever replay there is lets go now, with nothing left waiting.
function cancelInstantReplay() {
  hideReplayChip();
  const cur = rp;
  if (!cur) return;
  rp = null;
  clearTimeout(cur.timer);
  director.cancel();
  scene.stopShot?.();   // the replay's picture goes; the camera is the address camera again
  if (cur.kind === 'alone') endReplayAlone();   // (it may have taken the scene to another hole)
  else {
    // the shot that was being shown again is finished business: what its ending would have done is done now
    // (the state that was held back for it: the next player's ball is where this live ball is hit from, and
    // the match header says whose it is), so the live shot starts from the address camera like any other
    animating = false;
    if (pendingState) { applyState(pendingState); pendingState = null; }
    flushMatch();
  }
  if (!scene.anim && scene.camMode === 'idle') scene._snapIdleCam?.();
}
// Somebody is ready to move on: a swing the server dropped (a result screen is up, the menus are).
function skipReplay(by) {
  const cur = rp;
  if (!cur) return;
  if (cur.timer) { clearTimeout(cur.timer); rp = null; cur.then?.(); return; }   // still in the beat before it: straight on
  director.skip(by);
}
if (director) {
  es.addEventListener('swing-ignored', () => skipReplay('swing'));
  es.addEventListener('shell-swing', () => skipReplay('swing'));
  es.addEventListener('course', () => hideReplayChip());
  es.addEventListener('highlights', (e) => { try { reel = JSON.parse(e.data); } catch { /* keep the last one */ } });
  window.addEventListener('keydown', (e) => {
    if (!chipJob || e.repeat || e.ctrlKey || e.metaKey || e.altKey || String(e.key).toLowerCase() !== 'p') return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
    e.preventDefault();
    playOffered();
  });
  // The reel plays one: its stage is in the bay (the server saw to that), the scene goes to that hole
  // and that spot, and the shot is filmed again. Waits for the stage's ground when it was only just loaded.
  es.addEventListener('replay', (e) => {
    let d = null;
    try { d = JSON.parse(e.data); } catch { return; }
    const h = d && d.highlight;
    const sotm = !!(h && reel && reel.shotOfMatch && reel.shotOfMatch.id === h.id && matchUI.match && matchUI.match.phase === 'done');
    const job = h ? jobOfHighlight(h, { camera: d.camera || null, kind: sotm ? 'sotm' : 'reel' }) : null;
    if (!job) return;
    const want = h.stage && h.stage.courseName;
    const t0 = Date.now();
    const go = () => {
      if (Date.now() - t0 > 25000) return;
      const there = scene.geo && state && state.loaded && (!want || (state.courseName === want && scene.geo.name === want));
      if (!there || animating || replay || rp) { setTimeout(go, 200); return; }
      if (h.hole && h.hole.pin) {
        scene.setHole({ pin: h.hole.pin, tee: h.hole.tee || null, ref: h.hole.ref ?? null },
          h.from || { x: job.raw.points[0].x, y: job.raw.points[0].y }, Number.isFinite(h.aimDeg) ? h.aimDeg : (state.aimDeg || 0));
      }
      if (sotm) rpAutoId = h.id;
      playReplayAlone(job);
    };
    go();
  });
  // SHOT OF THE MATCH on the winner screen (match.js calls this when it is up; the party's winner screen too):
  // its award row gets a REPLAY button, and it plays once by itself when the winner's own entrance is over,
  // unless it was the deciding shot (just shown), its stage is not the one in the bay (a press loads it),
  // or somebody has touched the screen meanwhile.
  let sotmTimer = null;
  matchUI.onWinnerScreen = (m, el) => {
    clearTimeout(sotmTimer);
    const row = el && el.querySelector ? el.querySelector('[data-award="shot-of-the-match"]') : null;
    if (!m || !row || row.querySelector('.rp-sotm-btn')) return;
    const idNow = () => (reel && reel.shotOfMatch && reel.shotOfMatch.matchId === m.id ? reel.shotOfMatch.id : null);
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'rp-sotm-btn', textContent: '▶ REPLAY', title: 'Watch the shot of the match again' });
    let touched = false;
    const play = async (byItself) => {
      const id = idNow();
      if (!id || animating || rp) return;
      if (!byItself) touched = true;
      let out = null;
      try { out = await (await fetch('/api/highlights/play', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })).json(); } catch { /* offline */ }
      if (!byItself && (!out || out.ok === false)) showToast('Replay', (out && out.error) || 'The game is not answering');
    };
    btn.addEventListener('click', (ev) => { ev.stopPropagation(); play(false); });
    row.classList.add('rp-sotm-row');
    (row.querySelector('.mt-award-p') || row.querySelector('.mt-award-l') || row).appendChild(btn);
    const touch = () => { touched = true; };
    el.addEventListener('pointerdown', touch, { once: true });
    window.addEventListener('keydown', touch, { once: true });
    sotmTimer = setTimeout(() => {
      const id = idNow();
      const still = matchUI.match && matchUI.match.id === m.id && matchUI.match.phase === 'done' && document.body.contains(row);
      const h = id && reel ? [...reel.last.shots, ...reel.night.shots].find((x) => x.id === id) : null;
      const here = !!(h && state && h.stage && h.stage.courseName === state.courseName);
      if (!id || !still || touched || !replayAuto || id === rpAutoId || !here) return;
      play(true);
    }, 7000);
  };
}

function setVal(id, num, unit) {
  $(id).innerHTML = unit ? `${num}<small>${unit}</small>` : `${num}`;
}
// Infer the club from ball speed so the HUD reflects what was actually hit
// (launch monitors report ball data, not club; auto-play uses this too).
function clubFromShot(speedMph, isPutt) {
  if (isPutt) return 'PT';
  const t = [[158, 'DR'], [147, '3W'], [138, '3H'], [130, '4i'], [123, '5i'],
            [115, '6i'], [107, '7i'], [99, '8i'], [88, '9i'], [70, 'PW'], [50, 'SW']];
  for (const [min, c] of t) if (speedMph >= min) return c;
  return 'LW';
}
// Map a launch-monitor club name (e.g. "DRIVER", "WOOD5", "IRON7") to a short HUD label.
function prettyClub(name) {
  const s = String(name).toUpperCase().replace(/[\s_]/g, '');
  if (/DRIVER|^1W$/.test(s)) return 'DR';
  if (/PUTTER|^PUTT$/.test(s)) return 'PT';
  let m;
  if ((m = s.match(/(?:WOOD|^W)(\d+)/))) return m[1] + 'W';
  if ((m = s.match(/(?:HYBRID|UTILITY|^H|^U)(\d+)/))) return m[1] + 'H';
  if ((m = s.match(/(?:IRON|^I)(\d+)/))) return m[1] + 'i';
  if (/PITCH|^PW$|WEDGEP/.test(s)) return 'PW';
  if (/SAND|^SW$|WEDGES/.test(s)) return 'SW';
  if (/LOB|^LW$|WEDGEL/.test(s)) return 'LW';
  if (/GAP|APPROACH|^GW$|^AW$|WEDGEA|WEDGEG/.test(s)) return 'GW';
  return name;   // unknown — show the monitor's label as-is
}
// view: 'live' (a shot just hit: the dock follows its club), 'restore' (the round's last
// shot shown again, e.g. after a replay) or 'replay' (a saved shot replaying)
function showShotData(shot, plan = null, view = 'live') {
  $('shotpanel').classList.remove('hidden');
  const mulled = view === 'restore' && !!lastShot?.mulled;
  $('shotpanel').classList.toggle('replaying', view === 'replay');
  $('shotpanel').classList.toggle('mulled', mulled);
  // v5:rival a helped shot (a handicap's swing help, lib/handicap.js): the numbers on the card are the
  // launch monitor's own, as measured, and the label says that help was applied and how much
  $('sp-label').textContent = (view === 'replay' ? 'SAVED SHOT' : mulled ? 'MULLIGAN' : 'LAST SHOT') + (shot.help && shot.help.tag ? ` · ${shot.help.tag}` : '');
  $('shotpanel').classList.toggle('helped', !!(shot.help && shot.help.tag));
  const l = (shot.help && shot.help.real) || shot.launch, sim = shot.sim;
  // the club the server put the shot down to (the monitor's, else the one in hand, as the
  // bag records it); a guess from ball speed only when neither is known. The guess alone
  // read the game's own typical driver (152 mph) as a 3 wood, and moved the club dock to it.
  const keyed = shot.clubKey ? CLUBS.find((c) => c.key === shot.clubKey)?.label : null;
  const club = shot.club ? prettyClub(shot.club) : (keyed || clubFromShot(l.speedMph, sim.isPutt));
  if (view === 'live' && (shot.club || keyed)) lineup.markClubLabel(club);   // never move the dock to a guess
  $('sp-club').textContent = clubByLabel(club)?.name || club;
  setVal('sd-speed', U.mph(l.speedMph, 1).toFixed(1), U.mphWord());   // v5:units
  setVal('sd-launch', `${l.vla.toFixed(1)}° ${l.hla > 0 ? 'R' : l.hla < 0 ? 'L' : ''}${Math.abs(l.hla).toFixed(1)}°`, '');
  setVal('sd-spin', Math.round(l.totalSpin), 'rpm');
  setVal('sd-axis', `${l.spinAxis > 0 ? 'R' : l.spinAxis < 0 ? 'L' : ''}${Math.abs(l.spinAxis).toFixed(1)}°`, '');
  setVal('sd-carry', sim.isPutt ? '—' : U.yd(sim.carryYd).toFixed(0), sim.isPutt ? '' : U.ydWord());
  setVal('sd-total', sim.isPutt ? U.ft(sim.totalYd * 3).toFixed(U.isMetric() ? 1 : 0) : U.yd(sim.totalYd).toFixed(0), sim.isPutt ? U.ftWord() : U.ydWord());
  setVal('sd-offline', `${sim.offlineYd > 0 ? 'R' : sim.offlineYd < 0 ? 'L' : ''}${Math.abs(U.yd(sim.offlineYd)).toFixed(0)}`, U.ydWord());
  setVal('sd-apex', sim.isPutt ? '—' : U.ft(sim.apexFt, 0).toFixed(0), sim.isPutt ? '' : U.ftWord());
  // against the plan: how far past / short of the predicted carry, and which side
  const vs = $('sd-vs');
  if (plan && !plan.isPutt && !sim.isPutt && Number.isFinite(plan.carryYd)) {
    const dc = Math.round(sim.carryYd - plan.carryYd);
    const off = Math.round(sim.offlineYd - plan.offlineYd);
    vs.innerHTML = `vs plan: <b class="${dc >= 0 ? 'up' : 'down'}">${dc >= 0 ? '+' : '−'}${U.yards(Math.abs(dc))}</b> carry`
      + (Math.abs(off) >= 1 ? `, <b>${U.yards(Math.abs(off))} ${off > 0 ? 'right' : 'left'}</b> of the line` : ', on line');
  } else vs.innerHTML = '';
  stackShotPanel();
  showClubCard(shot);
}

// While a game is on, the last shot's numbers stack under its board in the left column,
// and step aside when the board leaves them no room above the shot card.
function stackShotPanel() {
  const panel = $('shotpanel'), board = $('practice-board');
  const on = !board.classList.contains('hidden');
  panel.classList.remove('no-room');
  panel.style.top = on ? `${board.offsetTop + board.offsetHeight + 8}px` : '';
  if (on && panel.offsetTop + panel.offsetHeight > $('shot-card').offsetTop - 8) panel.classList.add('no-room');
}

function shotToast(shot) {
  if (shot.practice) { practiceToast(shot); return; }
  let main, sub = U.text(shot.note || '');   // v5:units (the note is the server's sentence)
  if (shot.holed) {
    const par = state?.par ?? 4;
    const diff = shot.strokes - par;
    const names = { '-3': 'ALBATROSS!', '-2': 'EAGLE!', '-1': 'BIRDIE!', 0: 'Par', 1: 'Bogey', 2: 'Double bogey' };
    main = `⛳ ${names[diff] ?? (diff > 0 ? `+${diff}` : 'Holed!')} — ${shot.strokes} strokes`;
  } else if (shot.sim.isPutt) {
    main = `${U.ft(shot.sim.totalYd * 3).toFixed(U.isMetric() ? 1 : 0)} ${U.ftWord()} putt`;
  } else {
    main = `Carry ${U.yd(shot.sim.carryYd).toFixed(0)} · Total ${U.yd(shot.sim.totalYd).toFixed(0)} ${U.ydWord()}`;
    if (!sub) sub = `${shot.sim.offlineYd > 0 ? 'R' : 'L'}${Math.abs(U.yd(shot.sim.offlineYd)).toFixed(0)} ${U.ydWord()} ${shot.lie === 'ob' ? '' : '· lie: ' + shot.lie}`;
  }
  showToast(main, sub);
}

function showToast(main, sub = '', ms = 4200) {
  const t = $('toast');
  t.innerHTML = `${esc(main)}${sub ? `<div class="sub">${esc(sub)}</div>` : ''}`;
  t.removeAttribute('data-from');   // v2:qa match.css hides the game's own toasts under a full-bleed match screen
  t.classList.remove('hidden');
  t.style.opacity = 1;
  document.body.classList.add('toast-live');   // v2:qa the match ticker steps aside for it (match.css)
  clearTimeout(t._h);
  t._h = setTimeout(() => { t.style.opacity = 0; document.body.classList.remove('toast-live'); }, ms);
}

// A hole with a researched name or note introduces itself as it starts.
function showHoleIntro(s) {
  const note = U.text(s.holeNote || s.greenNote);   // v5:units (a stage's note: "140 yards", "about 118 mph")
  if (!s.holeName && !note) return;
  const title = simClash ? String(s.holeName || s.courseName || '').split(',')[0]   // v2:shell a stage has a name, not a hole number
    : `Hole ${s.holeRef ?? s.hole}${s.holeName ? ` · ${s.holeName}` : ''}`;
  const facts = [`Par ${s.par}`, `${U.yd(s.scorecardYd ?? s.lengthYd)} ${U.ydWord()}${s.playTee ? ` (${s.playTee})` : ''}`,   // v5:units
    s.handicap != null ? `HCP ${s.handicap}` : null].filter(Boolean).join(' · ');
  // v2:qa a match stage introduces itself on its own screen: no toast then. Decided a moment
  // later, because on a page load the 'match' event follows the first 'state' event.
  setTimeout(() => {
    if ((matchUI.match && !matchUI.match.aborted) || (pendingMatch && !pendingMatch.aborted)) return;
    showToast(esc(title), esc(note ? `${facts} — ${note}` : facts), 7000);
  }, 300);
}

// "Tree!" the moment the replay reaches the ball's first tree contact (a `tree` sim
// event: part 'trunk' or 'crown'). Returns the per-frame replay-time hook.
function treeCalloutFor(shot) {
  const hit = (shot.sim.events || []).find((ev) => ev.type === 'tree');
  let shown = !hit;
  return (t) => {
    if (shown || t < hit.t) return;
    shown = true;
    showToast('🌳 Tree!', hit.part === 'trunk' ? 'Off the trunk' : 'Into the branches');
  };
}

// ---------- HUD chips ----------
const FWD_ARIA = {
  'Pick up': 'Pick up this hole and go to the next',
  Skip: 'Skip this hole and go to the next',
  'Next hole': 'Go to the next hole',
  'Finish round': 'Finish the round and see the scorecard',
};
function updateForward(s) {
  const f = forwardLabel(s);
  const btn = $('btn-next');
  btn.classList.toggle('hidden', !!f.hidden || !!s.practice);
  if (f.label) { btn.textContent = `${f.label} ▶`; btn.setAttribute('aria-label', FWD_ARIA[f.label] || f.label); }
}
function updateScoreChip(s) {
  const t = toPar(s.scores, s.pars);
  const chip = $('score-chip');
  chip.textContent = t === 0 ? 'E' : t > 0 ? `+${t}` : `${t}`;
  chip.classList.toggle('under', t < 0);
  chip.classList.toggle('over', t > 0);
}

// Review a played hole: highlight that hole's column on the scorecard (a click on its
// number there). (E1 — review is the scorecard, not a shot replay or a camera move.)
function reviewHoleOnCard(h) {
  if (!state || state.scores[h - 1] == null) return;
  reviewHole = h - 1;
  $('scorecard').classList.remove('hidden');
  buildScorecard(state);
}

// ---------- scorecard ----------
function buildScorecard(s) {
  const n = s.pars.length;
  // researched scorecards add a row per tee (the play tee first) and the hole handicaps
  const tees = s.tees || [];
  const hcps = (s.handicaps || []).some((x) => x != null) ? s.handicaps : null;
  let h1 = '<tr><th></th>', p1 = '<tr><th>Par</th>', s1 = '<tr><th>Score</th>', hc = '<tr class="hcp"><th>Hcp</th>';
  const teeRows = tees.map((t) => `<tr class="tee${t.name === s.playTee ? ' play' : ''}"><th>${esc(t.name)}</th>`);
  for (let i = 0; i < n; i++) {
    const hl = i === reviewHole ? ' review' : '';
    const name = s.holeNames && s.holeNames[i];
    h1 += `<th class="${hl.trim()}" data-h="${i + 1}"${name ? ` title="${esc(name)}"` : ''}>${(s.holeRefs && s.holeRefs[i]) ?? i + 1}</th>`;
    tees.forEach((t, k) => { teeRows[k] += `<td class="${hl.trim()}">${t.yards[i] ?? ''}</td>`; });
    p1 += `<td class="${hl.trim()}">${s.pars[i]}</td>`;
    if (hcps) hc += `<td class="${hl.trim()}">${hcps[i] ?? ''}</td>`;
    const sc = s.scores[i];
    const cls = sc == null ? '' : sc < s.pars[i] ? 'under' : sc > s.pars[i] ? 'over' : '';
    const dot = (s.pickedUp && s.pickedUp[i]) ? '<i class="pu" title="picked up"></i>' : '';
    s1 += `<td class="${(cls + hl).trim()}">${sc ?? ''}${dot}</td>`;
  }
  const totPar = s.pars.reduce((a, b) => a + b, 0);
  const totScore = s.scores.reduce((a, b) => a + (b || 0), 0);
  const teeHtml = tees.map((t, k) => `${teeRows[k]}<td>${t.yards.reduce((a, b) => a + (b || 0), 0) || ''}</td></tr>`).join('');
  // mulligans, per hole, only once any have been taken: the card stays honest
  const mull = s.mulligans || [];
  const totMull = mull.reduce((a, b) => a + (b || 0), 0);
  let m1 = '';
  if (totMull) {
    m1 = '<tr class="mull"><th title="Mulligans taken">Mull.</th>';
    for (let i = 0; i < n; i++) m1 += `<td class="${i === reviewHole ? 'review' : ''}">${mull[i] || ''}</td>`;
    m1 += `<td>${totMull}</td></tr>`;
  }
  $('score-table').innerHTML =
    `<table>${h1}<th>Σ</th></tr>${teeHtml}${p1}<td>${totPar}</td></tr>${hcps ? `${hc}<td></td></tr>` : ''}` +
    `${s1}<td>${totScore || ''}</td></tr>${m1}</table>`;
  $('scorecard').classList.toggle('with-tees', tees.length > 0);
  buildSummary(s);
}
$('score-table').onclick = (e) => {
  const th = e.target.closest('th[data-h]');
  if (th) reviewHoleOnCard(+th.dataset.h);
};

function nineRel(s, a, b) {
  let sc = 0, pr = 0;
  for (let i = a; i < b; i++) { pr += s.pars[i]; if (s.scores[i] != null) sc += s.scores[i]; }
  return { sc, rel: sc - pr };
}
function relTxt(rel) { return rel === 0 ? 'E' : rel > 0 ? `+${rel}` : `${rel}`; }

function highlights(s) {
  let eagles = 0, birdies = 0, best = null, bestRel = 99;
  for (let i = 0; i < s.scores.length; i++) {
    const sc = s.scores[i]; if (sc == null) continue;
    const rel = sc - s.pars[i];
    if (rel <= -2) eagles++; else if (rel === -1) birdies++;
    if (rel < bestRel) { bestRel = rel; best = i + 1; }
  }
  const chips = [];
  if (eagles) chips.push(`<span class="sum-chip good">${eagles} eagle${eagles > 1 ? 's' : ''}+</span>`);
  if (birdies) chips.push(`<span class="sum-chip good">${birdies} birdie${birdies > 1 ? 's' : ''}</span>`);
  if (!eagles && !birdies) chips.push('<span class="sum-chip">No birdies this round</span>');
  if (best != null) chips.push(`<span class="sum-chip">Best: hole ${best}</span>`);
  const mull = (s.mulligans || []).reduce((a, b) => a + (b || 0), 0);
  if (mull) chips.push(`<span class="sum-chip">${mull} mulligan${mull > 1 ? 's' : ''}</span>`);
  return `<div class="sum-hi">${chips.join('')}</div>`;
}

// Round-complete header (D4 calm payoff): hero to-par + verdict, nines (18 only),
// highlights. Reuses the same #scorecard panel (D5), shown only when the round is over.
function buildSummary(s) {
  const el = $('score-summary');
  $('btn-restart').textContent = s.over ? 'New round' : 'Restart round';
  $('btn-changecourse').classList.toggle('hidden', !s.over);
  $('score-title').classList.toggle('hidden', !!s.over);
  if (!s.over) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const t = toPar(s.scores, s.pars);
  const totPar = s.pars.reduce((a, b) => a + b, 0);
  const totScore = s.scores.reduce((a, b) => a + (b || 0), 0);
  const tTxt = t === 0 ? 'E' : t > 0 ? `+${t}` : `${t}`;
  let nines = '';
  if (s.pars.length === 18) {
    const o = nineRel(s, 0, 9), i = nineRel(s, 9, 18);
    nines = '<div class="sum-nines">'
      + `<div class="sum-tile"><span>Out</span><b>${o.sc || '–'} <em>${relTxt(o.rel)}</em></b></div>`
      + `<div class="sum-tile"><span>In</span><b>${i.sc || '–'} <em>${relTxt(i.rel)}</em></b></div>`
      + '</div>';
  }
  el.innerHTML = '<div class="sum-eyebrow">⛳ Round complete</div>'
    + '<div class="sum-hero">'
    + `<div class="sum-topar ${t < 0 ? 'under' : t > 0 ? 'over' : ''}">${tTxt}</div>`
    + `<div class="sum-meta"><b>${verdict(t)}</b><span>${totScore} strokes · par ${totPar}</span></div>`
    + `</div>${nines}${highlights(s)}`;
}

// ---------- range & games ----------
const postPractice = (body) => fetch('/api/practice', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}).then((r) => r.json()).then((r) => { if (!r.ok) showToast('Range & games', r.error || 'not available'); });

function practiceToast(shot) {
  const p = shot.practice;
  const note = U.text(p.shot.note);   // v5:units
  let main = !p.shot.holed ? note : p.mode === 'closest' ? '⛳ HOLE IN ONE!' : `⛳ ${note}!`;
  // a putt's carry says nothing: the putts made so far instead
  let sub = p.mode === 'putting' ? `${p.score.label} ${p.score.value}`
    : `Carry ${U.yd(shot.sim.carryYd).toFixed(0)} · Total ${U.yd(shot.sim.totalYd).toFixed(0)} ${U.ydWord()}`;
  if (p.over && p.score) { sub = main; main = `${p.score.label}: ${U.text(p.score.value)}`; }
  showToast(main, sub);
}

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const yd0 = (v) => (Number.isFinite(v) ? Math.round(U.yd(v)) : '–');   // v5:units
const lr = (v) => (Number.isFinite(v) ? `${v > 0 ? 'R' : v < 0 ? 'L' : ''}${Math.abs(Math.round(U.yd(v)))}` : '–');
// feet as lib/practice.js words them: '5 in', '2.3 ft', '12 ft'; a chip's to the tenth
// it is scored on, under 20 ft ('10.4 ft')
const ft1 = (v) => (!Number.isFinite(v) ? '–' : U.near(v));   // v5:units
const chipFt = (v) => (v >= 1 && v < 20 ? (U.isMetric() ? U.near(v, { fine: true }) : `${v} ft`) : ft1(v));

// Shot columns per game: [heading, cell(shot)].
const PB_COLUMNS = {
  range: [['#', (s) => s.n], ['CLUB', (s) => esc(s.club ? prettyClub(s.club) : '–')], ['CARRY', (s) => yd0(s.carryYd)], ['TOTAL', (s) => yd0(s.totalYd)], ['OFF', (s) => lr(s.offlineYd)]],
  closest: [['#', (s) => s.n], ['CLUB', (s) => esc(s.club ? prettyClub(s.club) : '–')], ['CARRY', (s) => yd0(s.carryYd)],
    ['TO PIN', (s) => (s.holed ? 'ACE' : s.counted === false ? (s.lie === 'water' ? 'water' : 'OB') : U.feet(s.toTargetYd * 3))]],
  longdrive: [['#', (s) => s.n], ['DIST', (s) => yd0(s.distanceYd)], ['CARRY', (s) => yd0(s.carryYd)], ['OFF', (s) => lr(s.offlineYd)], ['', (s) => (s.counted ? '✓' : '✗')]],
  targets: [['#', (s) => s.n], ['FLAG', (s) => `${U.yd(s.targetYd)}${U.yShort()}`], ['TO FLAG', (s) => `${yd0(s.toTargetYd)}${U.yShort()}`], ['PTS', (s) => s.points ?? 0]],
  putting: [['#', (s) => s.n], ['PUTT', (s) => ft1(s.puttFt)], ['LEFT', (s) => (s.holed ? 'holed' : ft1(s.leftFt))]],
  chipping: [['#', (s) => s.n], ['CLUB', (s) => esc(s.club ? prettyClub(s.club) : '–')], ['FROM', (s) => `${yd0(s.chipYd)}${U.yShort()}`],
    ['TO CUP', (s) => (s.holed ? 'holed' : s.counted === false ? (s.lie === 'water' ? 'water' : 'OB') : chipFt(s.leftFt))], ['PTS', (s) => s.points ?? 0]],
  ladder: [['#', (s) => s.n], ['FLAG', (s) => `${U.yd(s.targetYd)}${U.yShort()}`], ['TO FLAG', (s) => `${s.toTargetYd < 10 ? U.yd(s.toTargetYd, 1) : yd0(s.toTargetYd)}${U.yShort()}`],
    ['', (s) => (s.climbed ? '✓' : '✗')]],
};

// Where a game stands when its next ball changes (the green games' spot, the ladder's
// rung): the second half of the board's subtitle.
const PB_PROGRESS = {
  putting: (pr, s) => (pr.over ? `game over, ${ft1(pr.score.feetLeft)} left in all`
    : `putt ${pr.ballsHit + 1} of ${pr.ballsTotal} · ${U.feet(s.distToPinYd * 3)}`),
  chipping: (pr, s) => (pr.over ? 'game over' : `chip ${pr.ballsHit + 1} of ${pr.ballsTotal} · ${U.yards(s.distToPinYd)}`),
  ladder: (pr) => (pr.score.cleared === pr.flags.length ? `all ${pr.flags.length} rungs in ${pr.ballsHit} balls`
    : pr.over ? 'game over' : `rung ${pr.score.cleared + 1} of ${pr.flags.length} · ${U.yd(pr.target.yd)} ${U.ydWord()}`),
};

function renderPracticeBoard(s) {
  const pr = s.practice;
  $('practice-board').classList.toggle('hidden', !pr);
  document.querySelectorAll('#games-menu .game-card').forEach((c) => c.classList.toggle('active', !!pr && c.dataset.mode === pr.mode));
  if (!pr) return;
  $('pb-mode').textContent = pr.label.toUpperCase();
  const where = pr.mode === 'closest' && pr.holeRef != null ? `Hole ${pr.holeRef}, ${U.yd(pr.target.yd)} ${U.ydWord()}`
    : greenGame(pr) ? `Hole ${pr.holeRef} green`
      : pr.ground === 'range' ? "On the course's driving range" : "From hole 1's tee (no range mapped)";
  const left = PB_PROGRESS[pr.mode] ? PB_PROGRESS[pr.mode](pr, s)
    : pr.ballsTotal ? (pr.over ? 'game over' : `ball ${pr.ballsHit + 1} of ${pr.ballsTotal}`) : `${pr.ballsHit} balls`;
  $('pb-sub').textContent = `${where} · ${left}`;
  $('pb-score-label').textContent = pr.score ? pr.score.label.toUpperCase() : 'BALLS';
  $('pb-score').textContent = pr.score ? U.text(pr.score.value) : `${pr.ballsHit}`;   // v5:units

  // flag picker (range, long drive) or par-3 picker (closest to the pin)
  const chips = $('pb-targets');
  chips.innerHTML = '';
  const chip = (label, active, onclick) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = `chip${active ? ' active' : ''}`; b.textContent = label; b.onclick = onclick;
    chips.appendChild(b);
  };
  if (pr.mode === 'range' || pr.mode === 'longdrive') {
    for (const f of pr.flags) chip(`${U.yd(f.yd)}${U.yShort()}`, f.yd === pr.target.yd, () => postPractice({ action: 'target', targetYd: f.yd }));
  } else if (pr.mode === 'closest' && pr.par3s && pr.par3s.length > 1) {
    for (const h of pr.par3s) {
      chip(`#${h.ref} · ${U.yd(h.lengthYd)}${U.yShort()}`, h.ref === pr.holeRef, () => postPractice({ mode: 'closest', hole: h.index }));
    }
  }

  const cols = PB_COLUMNS[pr.mode];
  const best = pr.score && pr.score.shot;
  const rows = pr.shots.slice(-8).reverse().map((sh) => {
    const cls = sh.n === best || sh.holed || sh.climbed ? 'best' : sh.counted === false ? 'miss' : '';
    return `<tr class="${cls}">${cols.map(([, cell]) => `<td>${cell(sh)}</td>`).join('')}</tr>`;
  });
  $('pb-shots').innerHTML = rows.length
    ? `<tr>${cols.map(([h]) => `<th>${h}</th>`).join('')}</tr>${rows.join('')}`
    : `<tr><td class="muted">${simClash ? 'Hit a ball: your launch monitor, or TEST SWING (key T).' : 'Hit a ball: launch monitor or the Practice shot panel.'}</td></tr>`;   // v2:final the game has no Practice shot panel: its button is TEST SWING

  const clubs = pr.clubStats || [];
  $('pb-clubs').innerHTML = clubs.length
    ? '<div class="panel-eyebrow">CLUB AVERAGES</div><table class="pb-table"><tr><th>CLUB</th><th>BALLS</th><th>CARRY</th><th>TOTAL</th><th>±OFF</th></tr>'
      + clubs.map((c) => `<tr><td>${esc(c.club === '—' ? '–' : prettyClub(c.club))}</td><td>${c.n}</td><td>${yd0(c.carryYd)}</td><td>${yd0(c.totalYd)}</td><td>${yd0(c.offlineYd)}</td></tr>`).join('')
      + '</table>'
    : '';
  $('pb-again').textContent = pr.mode === 'range' ? 'New bucket' : 'Play again';
}

$('btn-games').onclick = () => {
  if (!state?.loaded) { openCourseModal(); return; }
  const open = $('games-menu').classList.contains('hidden');
  if (open) {   // one screen mid-stage at a time
    leaguesUI.toggle(false);
    $('scorecard').classList.add('hidden');
    $('btn-score').classList.remove('active');
  }
  $('games-menu').classList.toggle('hidden', !open);
  $('btn-games').classList.toggle('active', open);
};
document.querySelectorAll('#games-menu .game-card').forEach((card) => {
  card.onclick = () => { $('games-menu').classList.add('hidden'); postPractice({ mode: card.dataset.mode }); };
});
// Match mode leads the menu. Its card is added after the loop above, which binds every
// card it finds to a practice mode.
{
  const card = document.createElement('button');
  card.type = 'button';
  card.id = 'btn-match';
  card.className = 'game-card hero';
  card.innerHTML = '<span class="gc-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 4.5h8v5a4 4 0 0 1-8 0z"/><path d="M8 6.5H4.5a3 3 0 0 0 3.6 3.4M16 6.5h3.5a3 3 0 0 1-3.6 3.4"/><path d="M12 13.5V17M8.5 19.5h7M10 17h4"/></svg></span>'
    + '<span class="gc-text"><b>Clash Match: head-to-head</b><span>Two players, real swings, a new world every hole: a quick match, best of 3 or the nine-stage tournament. Knockouts, power balls, and a tied hole goes straight to sudden death, closest to the pin.</span></span>'
    + '<span class="gc-go">Set up a match ▶</span>';
  card.onclick = () => {
    $('games-menu').classList.add('hidden');
    $('btn-games').classList.remove('active');
    matchUI.openLobby();
  };
  $('games-menu').querySelector('.hub-body').prepend(card);
}
$('pb-again').onclick = () => {
  const pr = state?.practice;
  if (!pr) return;
  // the same par 3, or the same green
  const hole = pr.mode === 'closest' ? (pr.par3s || []).find((h) => h.ref === pr.holeRef)?.index : pr.holeIndex;
  postPractice({ mode: pr.mode, ...(hole != null ? { hole } : {}), ...(pr.mode !== 'targets' ? { targetYd: pr.target.yd } : {}) });
};
$('pb-end').onclick = () => postPractice({ action: 'end' });

// ---------- controls ----------
let fwdBusy = false; // debounce the forward POST so a double-press can't skip a hole (F6)
$('btn-next').onclick = async () => {
  if (fwdBusy) return;
  fwdBusy = true;
  try { await fetch('/api/next-hole', { method: 'POST' }); }
  finally { setTimeout(() => { fwdBusy = false; }, 250); }
};
function toggleScorecard() {
  reviewHole = null;
  if ($('scorecard').classList.contains('hidden')) {   // one panel mid-screen at a time
    leaguesUI.toggle(false);
    $('games-menu').classList.add('hidden');
    $('btn-games').classList.remove('active');
  }
  $('scorecard').classList.toggle('hidden');
  $('btn-score').classList.toggle('active', !$('scorecard').classList.contains('hidden'));
  if (state) buildScorecard(state);
}
$('btn-score').onclick = toggleScorecard;
$('btn-score-tile').onclick = toggleScorecard;
$('btn-league').onclick = () => leaguesUI.toggle();
$('stat-hole').onclick = toggleScorecard;   // the HOLE badge opens the scorecard (phone hole-nav)
$('stat-hole').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleScorecard(); } };
$('btn-restart').onclick = () => { reviewHole = null; fetch('/api/reset', { method: 'POST' }); $('scorecard').classList.add('hidden'); };
$('btn-changecourse').onclick = () => { $('scorecard').classList.add('hidden'); openCourseModal(); };
$('btn-practice').onclick = () => $('practice').classList.toggle('hidden');
$('btn-course').onclick = () => { closeMenu(); openCourseModal(); };

// the menu (top right): a settings drawer from the right edge; the panels' close buttons
function setMenu(open) {
  $('main-menu').classList.toggle('open', open);
  $('main-menu').setAttribute('aria-hidden', open ? 'false' : 'true');
  $('menu-scrim').classList.toggle('open', open);
  $('btn-menu').setAttribute('aria-expanded', open ? 'true' : 'false');
}
function closeMenu() { setMenu(false); }
$('btn-menu').onclick = (e) => {
  e.stopPropagation();
  setMenu(!$('main-menu').classList.contains('open'));
};
$('menu-close').onclick = closeMenu;
// a tile in the menu opens its screen in place of the menu
document.querySelectorAll('#main-menu .hub-tile').forEach((t) => t.addEventListener('click', closeMenu));

// ---------- one panel at a time ----------
// The mid-screen panels and the buttons that open them. An observer watches the panels'
// class lists, so however one opens (its button, a menu tile, a key, the league flow)
// the one opened last stays and the others close, every button shows what is open, and
// body.stage-open puts the dimmed backdrop behind it and steps the play HUD aside
// (style.css). A click on the backdrop closes it.
// [panel, its buttons, dims the stage]: the practice-shot panel stays open while its
// shots fly, so it keeps the course and the HUD in view
const STAGE = [
  ['scorecard', ['btn-score', 'btn-score-tile'], true],
  ['saved-panel', ['btn-saved'], true],
  ['games-menu', ['btn-games'], true],
  ['league-panel', ['btn-league'], true],
  ['conditions', ['cond-widget'], true],
  ['practice', ['btn-practice'], false],
];
const stageOpen = (id) => !$(id).classList.contains('hidden');
function syncStage() {
  let dim = false;
  for (const [id, btns, dims] of STAGE) {
    const open = stageOpen(id);
    dim = dim || (open && dims);
    for (const b of btns) $(b)?.classList.toggle('active', open);
  }
  document.body.classList.toggle('stage-open', dim);
}
function closeStage() {
  for (const [id] of STAGE) $(id).classList.add('hidden');
  reviewHole = null;
}
const stageObserver = new MutationObserver((records) => {
  const opened = records.filter((r) => /\bhidden\b/.test(r.oldValue || '') && stageOpen(r.target.id)).map((r) => r.target.id);
  const keep = opened[opened.length - 1];
  if (keep) for (const [id] of STAGE) if (id !== keep && stageOpen(id)) $(id).classList.add('hidden');
  syncStage();
});
for (const [id] of STAGE) stageObserver.observe($(id), { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
$('stage-scrim').onclick = closeStage;
syncStage();
document.addEventListener('pointerdown', (e) => {
  if (!$('main-menu').contains(e.target) && !$('btn-menu').contains(e.target)) closeMenu();
});
document.querySelectorAll('[data-close]').forEach((b) => {
  b.onclick = () => {
    $(b.dataset.close).classList.add('hidden');
    if (b.dataset.close === 'scorecard') $('btn-score').classList.remove('active');
    if (b.dataset.close === 'league-panel') $('btn-league').classList.remove('active');
    if (b.dataset.close === 'games-menu') $('btn-games').classList.remove('active');
  };
});
$('btn-conditions-menu').onclick = () => { closeMenu(); conditions.toggle(true); };
$('btn-bag-reset').onclick = async () => {
  closeMenu();
  if (!window.confirm('Forget every shot this player has hit with each club? Predictions go back to typical numbers until you hit a few again.')) return;
  try { await fetch('/api/bag/reset', { method: 'POST' }); } catch { /* offline */ }
  lineup.refreshCarries(false);
  showToast('Club averages cleared', 'Predictions use typical numbers until you hit a few');
};

// ---------- mulligans ----------
// After a round shot lands, Mulligan (or M) takes it back: the server restores the ball,
// strokes and score and counts the mulligan on the card (lib/game.js mulligan).
function updateMulligan() {
  const can = !!(state && state.loaded && state.canMulligan && !state.practice && !animating && !replay);
  $('btn-mulligan').classList.toggle('hidden', !can);
}
async function takeMulligan() {
  if (animating || replay || !state?.canMulligan) return;
  const b = $('btn-mulligan');
  b.disabled = true;
  try {
    const r = await fetch('/api/mulligan', { method: 'POST' }).then((x) => x.json());
    if (!r.ok) showToast('Mulligan', r.error || 'Nothing to take back');
  } catch { showToast('Mulligan', 'The game is not answering'); }
  finally { b.disabled = false; }
}
$('btn-mulligan').onclick = takeMulligan;
es.addEventListener('mulligan', (e) => {
  const m = JSON.parse(e.data);
  clearTimeout(lineupBack);
  scene.clearShot();
  aimMap.setShot([]);
  flightView.lineup();
  if (lastShot) lastShot.mulled = true;
  $('shotpanel').classList.add('mulled');
  $('sp-label').textContent = 'MULLIGAN';
  lastHoleKey = '';   // the state that follows puts the ball back: re-frame it there at once
  showToast('↺ Mulligan, hit it again', m.mulligans > 1 ? `${m.mulligans} mulligans on this hole` : 'The scorecard counts it');
});

// ---------- saved shots ----------
// ★ on the last-shot panel (or in the Saved panel) keeps a shot with its flight; the
// Saved panel lists them and replays one on the course it was hit on. A replay only
// moves the camera and the ball on screen: the round is never touched.
const postJson = (url, body) => fetch(url, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}).then((r) => r.json());
let serverLastShotId = null;   // the server's last shot, when this screen missed its event

function setSavedCount(n) {
  const c = $('saved-count');
  c.textContent = n > 99 ? '99+' : `${n}`;
  c.classList.toggle('hidden', !n);
}
function setSaveButton() {
  const b = $('sp-save');
  const saved = !!lastShot?.savedId;
  b.setAttribute('aria-pressed', saved ? 'true' : 'false');
  b.querySelector('span').textContent = saved ? 'Saved' : 'Save';
  b.title = saved ? 'Saved; press again to remove it from your saved shots' : 'Save this shot to your saved shots';
  b.disabled = !lastShot || !!replay;
  const add = $('saved-add');
  add.disabled = saved || replay || !(lastShot || serverLastShotId != null);
  add.textContent = saved ? '★ Last shot saved' : '★ Save the last shot';
}
async function saveLastShot() {
  const shotId = lastShot ? lastShot.shot.shotId : serverLastShotId;
  if (shotId == null) return;
  try {
    const r = await postJson('/api/saved-shots', { shotId });
    if (!r.ok) { showToast('Save shot', r.error || 'Could not save it'); return; }
    if (lastShot && lastShot.shot.shotId === shotId) lastShot.savedId = r.shot.id;
    setSaveButton();
    showToast('★ Shot saved', 'Replay it any time from Saved');
  } catch { showToast('Save shot', 'The game is not answering'); }
}
async function removeSaved(id) {
  try { await postJson('/api/saved-shots/remove', { id }); } catch { showToast('Saved shots', 'The game is not answering'); }
}
$('sp-save').onclick = () => (lastShot?.savedId ? removeSaved(lastShot.savedId) : saveLastShot());
$('saved-add').onclick = saveLastShot;
es.addEventListener('saved-shots', (e) => {
  const ev = JSON.parse(e.data);
  setSavedCount(ev.count);
  if (ev.saved && lastShot && ev.shotId === lastShot.shot.shotId) lastShot.savedId = ev.saved;
  if (ev.removed && lastShot && lastShot.savedId === ev.removed) lastShot.savedId = null;
  setSaveButton();
  if (!$('saved-panel').classList.contains('hidden')) renderSaved();
});

const courseShort = (name) => String(name || '').split(',')[0];
const PRACTICE_NAMES = { range: 'Driving range', closest: 'Closest to the pin', longdrive: 'Long drive', targets: 'Target challenge' };
// the club a saved shot was hit with: the monitor's or the player's pick, else the one
// its ball speed suggests (as the last-shot panel shows it)
function savedClubName(s) {
  const label = s.club ? prettyClub(s.club) : clubFromShot(s.launch.speedMph, s.result.isPutt);
  return clubByLabel(label)?.name || label;
}
function savedRowHtml(s, here) {
  const club = savedClubName(s);
  const r = s.result, l = s.launch;
  const main = r.isPutt
    ? `<b>${U.feetN(r.totalYd * 3)}<small>${U.ftWord()}</small></b> putt`   // v5:units
    : `<b>${Math.round(U.yd(r.carryYd))}<small>${U.ydWord()}</small></b> carry · <b>${Math.round(U.yd(r.totalYd))}<small>${U.ydWord()}</small></b>`;
  const when = new Date(s.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const where = [when, s.practice ? PRACTICE_NAMES[s.practice] || 'Practice' : `Hole ${s.holeRef ?? s.hole ?? '?'}`, courseShort(s.course)].join(' · ');
  const launch = `${U.mph(l.speedMph, 1).toFixed(1)} ${U.mphWord()} · ${l.vla.toFixed(1)}° · ${Math.round(l.totalSpin)} rpm${r.isPutt ? '' : ` · apex ${U.height(r.apexFt)}`}`;
  const tip = here ? 'Replay the flight' : `Load ${courseShort(s.course)} to replay it`;
  return `<div class="saved-row" data-id="${esc(s.id)}">`
    + `<div class="saved-main"><span class="saved-club">${esc(club)}</span>${main}</div>`
    + `<div class="saved-where">${esc(where)}</div>`
    + `<div class="saved-launch">${esc(launch)}</div>`
    + `<div class="saved-acts"><button class="btn" data-act="replay"${here ? '' : ' disabled'} title="${esc(tip)}">▶ Replay</button>`
    + '<button class="btn x" data-act="remove" title="Remove from saved shots" aria-label="Remove from saved shots">✕</button></div>'
    + '</div>';
}
async function renderSaved() {
  let data;
  try { data = await (await fetch('/api/saved-shots')).json(); } catch { data = null; }
  const list = $('saved-list');
  if (!data || !Array.isArray(data.shots)) { list.innerHTML = '<div class="saved-empty">Saved shots are not available right now.</div>'; return; }
  setSavedCount(data.shots.length);
  serverLastShotId = data.lastShotId ?? null;
  if (lastShot && lastShot.shot.shotId === serverLastShotId) {
    lastShot.savedId = data.shots.find((x) => x.shotId === serverLastShotId && x.at >= Date.now() - 6 * 3600e3)?.id ?? lastShot.savedId;
  }
  setSaveButton();
  if (!data.shots.length) {
    list.innerHTML = '<div class="saved-empty">No saved shots yet. Hit one you love, then press ★ Save on the last-shot panel, or the button above.</div>';
    return;
  }
  const course = state?.loaded ? state.courseName : null;
  list.innerHTML = data.shots.map((x) => savedRowHtml(x, x.course === course)).join('');
  list.querySelectorAll('.saved-row').forEach((row) => {
    row.querySelector('[data-act="replay"]').onclick = () => replaySaved(row.dataset.id);
    row.querySelector('[data-act="remove"]').onclick = () => removeSaved(row.dataset.id);
  });
}
function openSaved(open) {
  $('saved-panel').classList.toggle('hidden', !open);
  $('btn-saved').classList.toggle('active', open);
  if (open) renderSaved();
}
$('btn-saved').onclick = () => openSaved($('saved-panel').classList.contains('hidden'));
fetch('/api/saved-shots').then((r) => r.json()).then((d) => {
  if (Array.isArray(d.shots)) setSavedCount(d.shots.length);
  serverLastShotId = d.lastShotId ?? null;
  setSaveButton();
}).catch(() => {});

// Replay a saved shot where it was hit: the scene goes to that spot and aim, flies the
// stored trajectory with the side view, then comes back to the round as it stands.
async function replaySaved(id) {
  if (animating || replay || !scene.geo || !state?.loaded) return;
  let rec = null;
  try { rec = await (await fetch(`/api/saved-shots/${encodeURIComponent(id)}`)).json(); } catch { /* offline */ }
  if (!rec || !Array.isArray(rec.points) || rec.points.length < 2) { showToast('Replay', 'That saved shot could not be loaded'); return; }
  if (rec.course !== state.courseName) { showToast('Replay', `Load ${courseShort(rec.course)} to replay it`); return; }
  if (animating || replay) return;   // a live ball came in while it loaded
  openSaved(false);
  const pts = rec.points.map(([t, x, y, z]) => ({ t, x, y, z }));
  const r = rec.result;
  const shot = {
    launch: rec.launch, club: rec.club, clubData: rec.clubData ?? null, strokes: null, note: r.note, lie: r.lie,
    sim: { points: pts, carryYd: r.carryYd, totalYd: r.totalYd, offlineYd: r.offlineYd, apexFt: r.apexFt, flightTime: r.flightTime, isPutt: r.isPutt, events: Array.isArray(rec.events) ? rec.events : [] },
  };
  const token = { id, doneTimer: null };
  replay = token;
  animating = true;
  clearTimeout(lineupBack);
  lineup.setFlying(true);
  showShotData(shot, null, 'replay');
  setSaveButton();
  updateMulligan();
  const label = savedClubName(rec);
  const where = rec.practice ? PRACTICE_NAMES[rec.practice] || 'Practice' : `Hole ${rec.holeRef ?? rec.hole ?? '?'}`;
  const toast = $('toast');   // the last shot's toast would sit over the banner
  clearTimeout(toast._h);
  toast.style.opacity = 0;
  const banner = $('replay-banner');
  banner.innerHTML = `<span class="lbl">REPLAY</span>${esc([where, label, r.isPutt ? `${U.feet(r.totalYd * 3)} putt` : `${U.yards(r.carryYd)} carry`].filter(Boolean).join(' · '))}`;
  banner.classList.remove('hidden');
  const rp = rec.replay || {};
  const end = pts[pts.length - 1];
  scene.setHole(
    { pin: rp.pin || [end.x, end.y], tee: rp.tee || null, ref: rec.practice ? null : (rec.holeRef ?? rec.hole ?? null) },
    rp.from || { x: pts[0].x, y: pts[0].y },
    Number.isFinite(rp.aimDeg) ? rp.aimDeg : state.aimDeg,
  );
  await new Promise((res) => setTimeout(res, 700));   // the camera settles behind the ball
  if (replay !== token) return;
  flightView.startShot(shot);
  scene.playShot(pts, r.flightTime, () => {
    if (replay !== token) return;
    flightView.finish();
    token.doneTimer = setTimeout(() => { if (replay === token) endReplay(); }, 1600);
  }, { onProgress: (t) => flightView.setTime(t), isPutt: !!r.isPutt, spinRpm: rec.launch?.totalSpin, spinAxisDeg: rec.launch?.spinAxis, events: rec.events });
}
function endReplay() {
  const r = replay;
  if (!r) return;
  clearTimeout(r.doneTimer);
  replay = null;
  $('replay-banner').classList.add('hidden');
  animating = false;
  lineup.setFlying(false);
  flightView.lineup();
  scene.clearShot();
  // back to the round: its hole and ball (the camera re-frames there) and its last shot
  lastHoleKey = '';
  const s = pendingState || state;
  pendingState = null;
  if (s) applyState(s);
  if (lastShot) showShotData(lastShot.shot, lastShot.plan, 'restore');
  else { $('shotpanel').classList.add('hidden'); showClubCard(null); }
  setSaveButton();
  updateMulligan();
}

// Free course-creator camera: fly/orbit the hole to inspect surfaces against the aerial.
scene.setFreeCamCallback((on) => {
  $('btn-free').classList.toggle('active', on);
  $('btn-free-label').textContent = on ? 'Exit free look' : 'Free look camera';
  $('freecam-hint').classList.toggle('hidden', !on);
});
$('btn-free').onclick = () => { closeMenu(); scene.enterFreeCam(scene.camMode !== 'free'); };

// Performance check (perf-check.mjs): times this computer's frame, and each part of it,
// shows the numbers and keeps a copy on the game computer (data/perf-reports), so the
// sim PC's own GPU says what to make cheaper. A page opened with ?perfcheck runs it once
// the course is in.
let perfRunning = false;
async function perfCheck() {
  if (perfRunning) return;
  closeMenu();
  const msg = $('perf-msg'), out = $('perf-out');
  $('perf-modal').classList.remove('hidden');
  out.innerHTML = '';
  if (!state?.loaded || !scene.geo || animating) {
    msg.textContent = animating ? 'Wait for the ball to stop, then run it again.' : 'Load a course first: the check measures the hole on screen.';
    return;
  }
  perfRunning = true;
  msg.textContent = 'Measuring. The picture flickers while parts are hidden in turn (about half a minute).';
  try {
    const { runPerfCheck, summarizePerf } = await import('./perf-check.mjs');
    const report = await runPerfCheck(scene, {
      state, onProgress: (n, total, label) => { msg.textContent = `Measuring ${n} of ${total}: ${label}`; },
    });
    const fps = (ms) => (ms > 0 ? Math.round(1000 / ms) : 0);
    const full = report.frames[0]?.canvas;
    const row = (a, b) => `<div class="perf-row"><span>${esc(a)}</span><b>${esc(b)}</b></div>`;
    msg.textContent = `${report.gpu || 'Unknown GPU'} · ${qualityLabel(report.level || 'high', report.level || 'high')} graphics · ${String(report.course || '').split(',')[0]}${report.hole != null ? `, hole ${report.hole}` : ''}`;
    out.innerHTML = '<div class="perf-sec">THE WHOLE FRAME</div>'
      + report.frames.map((f) => row(`${f.canvas}${f.scale < 1 ? ' (dynamic resolution\'s floor)' : ''}`, `${f.ms.toFixed(1)} ms · up to ${fps(f.ms)} fps`)).join('')
      + `<div class="perf-sec">WHAT EACH PART COSTS AT ${esc(full || '')}</div>`
      + report.parts.filter((p) => p.canvas === full).sort((a, b) => b.savedMs - a.savedMs)
        .map((p) => row(p.part, `${Math.max(0, p.savedMs).toFixed(1)} ms · ${Math.round(Math.max(0, p.savedMs) / p.ofMs * 100)}%`)).join('')
      + '<div class="perf-note" id="perf-saved">Saving a copy…</div>';
    console.log('[perf]', summarizePerf(report));
    try {
      const r = await fetch('/api/perf-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) });
      const j = await r.json().catch(() => ({}));
      $('perf-saved').textContent = r.ok && j.ok ? `A copy is saved on the game computer (${j.file}).` : `No copy saved (${j.error || `HTTP ${r.status}`}).`;
    } catch {
      $('perf-saved').textContent = 'No copy saved: the game computer did not answer.';
    }
  } catch (e) {
    msg.textContent = `The check stopped: ${e.message}`;
  } finally {
    perfRunning = false;
  }
}
$('btn-perfcheck').onclick = perfCheck;
$('perf-close').onclick = () => { if (!perfRunning) $('perf-modal').classList.add('hidden'); };
if (query.has('perfcheck')) {
  const wait = setInterval(() => {
    if (state?.loaded && state.runtimeReady && scene.geo && !animating) { clearInterval(wait); setTimeout(perfCheck, 4000); }
  }, 500);
}

// Hole flyover (render/flyover.js): the Flyover button or F; any key or click skips it.
$('btn-flyover').onclick = () => { if (!animating) scene.flyover.start(); };
// keys: F flyover, W conditions, arrows aim (shift: 2°), A auto-aim, 0 straight, Esc closes
window.addEventListener('keydown', (e) => {
  if (e.repeat && !/^Arrow/.test(e.key)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range') return;
  if ($('course-modal').style.display !== 'none') return;
  const k = String(e.key || '');
  if (k === 'Escape') {
    closeMenu();
    lineup.openDock(false);
    for (const id of ['conditions', 'practice', 'games-menu', 'scorecard', 'league-panel', 'saved-panel', 'player-menu']) $(id).classList.add('hidden');
    if (!perfRunning) $('perf-modal').classList.add('hidden');
    leaguesUI.closeResult();
    $('btn-score').classList.remove('active');
    $('btn-league').classList.remove('active');
    $('btn-games').classList.remove('active');
    return;
  }
  if (k.toLowerCase() === 'f') { if (!animating && scene.flyover.start()) e.preventDefault(); return; }
  if (k.toLowerCase() === 'w') { conditions.toggle(); return; }
  if (k.toLowerCase() === 'l') { leaguesUI.toggle(); return; }
  if (animating) return;
  if (k === 'ArrowLeft' || k === 'ArrowRight') {
    e.preventDefault();
    lineup.setAim(lineup.aim + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 2 : 0.5));
  } else if (k.toLowerCase() === 'a') {
    autoAim();
  } else if ((k === 'ArrowUp' || k === 'ArrowDown') && !e.defaultPrevented) {   // v5:clarity the aim mark, farther or nearer (5 yd; shift: 25)
    e.preventDefault();
    lineup.nudgeMark((k === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 5 : 1));
  } else if (k === '0') lineup.aimAtPin();
  else if (k.toLowerCase() === 'm' && scene.camMode !== 'free') takeMulligan();
  else if (k.toLowerCase() === 's' && scene.camMode !== 'free') toggleArcadeSound();
  else if (k.toLowerCase() === 'u' && scene.camMode !== 'free' && !(matchUI.match && !matchUI.match.aborted)) toggleUnlimitedBalls();   // v2:qa not in a match: U is UNDO on its stray-ball prompt, and the bay's solo shelf is not the match's
});

$('aim-slider').oninput = (e) => lineup.setAim(+e.target.value);
$('aim-left').onclick = () => lineup.setAim(lineup.aim - 0.5);
$('aim-right').onclick = () => lineup.setAim(lineup.aim + 0.5);
$('aim-reset').onclick = () => lineup.aimAtPin();   // v5:clarity (the aim mark goes too)
$('aim-auto').onclick = () => autoAim();
// AUTO: the safe spot, with where it aims said out loud
function autoAim() {
  const where = lineup.autoAim();
  if (!where) showToast('Auto aim', 'Needs a prediction for this club');
  else showToast(`Aiming at ${where}`, 'Allowing for the wind and your shape');
}
fetch('/api/clubs').then((r) => r.json()).then((p) => { clubPresets = p; });

// practice panel
const PS = ['speed', 'vla', 'hla', 'spin', 'axis'];
const psUnits = { speed: ' mph', vla: '°', hla: '°', spin: ' rpm', axis: '°' };
for (const k of PS) {
  $(`ps-${k}`).oninput = (e) => { $(`ps-${k}-v`).textContent = k === 'speed' && U.isMetric() ? U.speed(+e.target.value) : e.target.value + psUnits[k]; };   // v5:units
}
const psSpeedText = (v) => (U.isMetric() ? U.speed(+v) : `${v} mph`);   // v5:units
U.onUnits(() => { $('ps-speed-v').textContent = psSpeedText($('ps-speed').value); });   // v6:units the slider's label follows a change of units
function setPractice(speed, vla, spin) {
  $('ps-speed').value = speed; $('ps-speed-v').textContent = psSpeedText(speed);
  $('ps-vla').value = vla; $('ps-vla-v').textContent = `${vla}°`;
  $('ps-spin').value = spin; $('ps-spin-v').textContent = `${spin} rpm`;
}
$('ps-hit').onclick = () => {
  if (animating || (state?.over && !state?.practice)) return;
  fetch('/api/test-shot', {
    method: 'POST',
    body: JSON.stringify({
      speed: +$('ps-speed').value, vla: +$('ps-vla').value, hla: +$('ps-hla').value,
      spin: +$('ps-spin').value, spinAxis: +$('ps-axis').value,
    }),
  });
};

// ---------- course picker ----------
// Every course at a glance (/api/courses, lib/course-library.js): the downloaded ones,
// last played first, then the featured ones not downloaded yet. Typing filters the cards
// at once; Up / Down pick one and Enter plays it; with nothing matching, Enter searches
// the map (OpenStreetMap) for any course in the world. A click on a card plays it.
let library = null;   // the last /api/courses
let libSel = -1;      // the card picked with the keys (index among the visible ones)
const libCards = () => [...document.querySelectorAll('#course-lib .cm-card:not(.hidden)')];

function openCourseModal() {
  if (simClash) return;   // v2:shell the game has no course picker
  $('course-modal').classList.remove('hidden');
  $('course-modal').style.display = 'flex';
  $('course-close').classList.toggle('hidden', !state?.loaded);
  $('course-q').value = '';
  $('course-results').innerHTML = '';
  $('course-msg').textContent = '';
  renderLibrary();
  loadLibrary();
  setTimeout(() => $('course-q').focus(), 0);
}
function closeCourseModal() {
  $('course-modal').style.display = 'none';
}
async function loadLibrary() {
  try {
    const r = await fetch('/api/courses');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    library = await r.json();
  } catch (_) { return; }   // the server is starting: keep what is shown
  if ($('course-modal').style.display !== 'none') renderLibrary();
}

// the holes as a little map: each hole's line of play, its green a dot
function sketchSvg(sk) {
  if (!sk) return '<svg viewBox="0 0 24 24" class="cm-flag" aria-hidden="true"><path d="M7 20.5V4l9 3.6-9 3.6"/><path d="M4 20.5h16"/></svg>';
  const pad = 0.06, w = sk.w + 2 * pad, h = sk.h + 2 * pad;
  const lines = sk.holes.map((l) => `<polyline points="${l.map(([x, y]) => `${(x + pad).toFixed(3)},${(y + pad).toFixed(3)}`).join(' ')}"/>`).join('');
  const greens = sk.holes.map((l) => { const [x, y] = l[l.length - 1]; return `<circle cx="${(x + pad).toFixed(3)}" cy="${(y + pad).toFixed(3)}" r="0.022"/>`; }).join('');
  return `<svg viewBox="0 0 ${w.toFixed(3)} ${h.toFixed(3)}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g class="cm-lines">${lines}</g><g class="cm-greens">${greens}</g></svg>`;
}
function playedAgo(ms) {
  if (!ms) return '';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 2) return 'played just now';
  if (m < 60) return `played ${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `played ${h} h ago`;
  const d = Math.round(h / 24);
  return d < 45 ? `played ${d} days ago` : 'played a while ago';
}
function cardHtml(c, kind, i) {
  const stats = [c.holes ? `${c.holes} holes` : null, c.par ? `Par ${c.par}` : null,
    c.yards ? `${Math.round(c.yards).toLocaleString('en-US')} yd` : null].filter(Boolean).join(' · ');
  const tags = kind === 'featured'
    ? '<i class="tag get">Download</i>' + (c.researched ? '<i class="tag">Scorecard</i>' : '')
    : (c.current ? '<i class="tag now">Playing</i>' : '') + (c.hd ? '<i class="tag">HD</i>' : '') +
      (c.researched ? '<i class="tag">Scorecard</i>' : '') + (playedAgo(c.lastUsed) ? `<i class="tag dim">${playedAgo(c.lastUsed)}</i>` : '');
  const words = `${c.name} ${c.place || ''}`.toLowerCase();
  return `<button type="button" class="cm-card${c.current ? ' current' : ''}" data-kind="${kind}" data-i="${i}" data-words="${esc(words)}">
    <span class="cm-map">${kind === 'featured' ? sketchSvg(null) : sketchSvg(c.sketch)}</span>
    <span class="cm-body"><b class="cm-name">${esc(c.name.split(',')[0])}</b>${c.place ? `<span class="cm-place">${esc(c.place)}</span>` : ''}
      ${stats ? `<span class="cm-stats">${stats}</span>` : ''}<span class="cm-tags">${tags}</span></span>
  </button>`;
}
function renderLibrary() {
  const el = $('course-lib');
  if (!library) { el.innerHTML = '<div class="cm-empty"><span class="loading-spin"></span>Loading your courses…</div>'; return; }
  const yours = library.courses || [], feat = library.featured || [];
  el.innerHTML =
    (yours.length ? `<div class="cm-sec"><span class="lbl">YOUR COURSES · <b data-count="yours">${yours.length}</b></span><span class="cm-sub">Downloaded, so they load in seconds</span></div>
      <div class="cm-grid" data-sec="yours">${yours.map((c, i) => cardHtml(c, 'yours', i)).join('')}</div>` : '') +
    (feat.length ? `<div class="cm-sec"><span class="lbl">FEATURED · <b data-count="featured">${feat.length}</b></span><span class="cm-sub">A click downloads one: about a minute the first time</span></div>
      <div class="cm-grid" data-sec="featured">${feat.map((c, i) => cardHtml(c, 'featured', i)).join('')}</div>` : '') +
    '<div id="cm-none" class="cm-empty hidden"></div>';
  el.querySelectorAll('.cm-card').forEach((card) => { card.onclick = () => playCard(card); });
  applyFilter();
}
// show the cards with a word starting with each word typed (name or place); pick the first
const wordsOf = (text) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
function applyFilter() {
  const q = $('course-q').value.trim().toLowerCase();
  const words = wordsOf(q);
  for (const card of document.querySelectorAll('#course-lib .cm-card')) {
    const have = wordsOf(card.dataset.words);
    card.classList.toggle('hidden', !words.every((w) => have.some((h) => h.startsWith(w))));
  }
  for (const sec of ['yours', 'featured']) {
    const n = document.querySelectorAll(`#course-lib .cm-grid[data-sec="${sec}"] .cm-card:not(.hidden)`).length;
    const b = document.querySelector(`#course-lib [data-count="${sec}"]`);
    if (b) b.textContent = n;
    const grid = document.querySelector(`#course-lib .cm-grid[data-sec="${sec}"]`);
    if (grid) { grid.classList.toggle('hidden', !n); grid.previousElementSibling.classList.toggle('hidden', !n); }
  }
  const none = $('cm-none');
  const shown = libCards().length;
  if (none) {
    none.classList.toggle('hidden', !!shown || !q);
    none.innerHTML = q ? `Nothing here called “${esc(q)}”. Press <kbd>Enter</kbd> to search the map for it.` : '';
  }
  markLibSel(words.length && shown ? 0 : -1);
}
function markLibSel(i) {
  const cards = libCards();
  libSel = cards.length ? Math.max(-1, Math.min(cards.length - 1, i)) : -1;
  document.querySelectorAll('#course-lib .cm-card.sel').forEach((c) => c.classList.remove('sel'));
  if (libSel >= 0) cards[libSel].classList.add('sel');
  if (libSel >= 0) cards[libSel].scrollIntoView({ block: 'nearest' });
}
async function playCard(card) {
  const c = card.dataset.kind === 'featured' ? library.featured[+card.dataset.i] : library.courses[+card.dataset.i];
  if (!c) return;
  if (c.current && state?.loaded) { closeCourseModal(); return; }
  document.querySelectorAll('#course-lib .cm-card.loading').forEach((x) => x.classList.remove('loading'));
  card.classList.add('loading');
  await pickCourse(c.file ? { cached: c.file, name: c.name } : { osmType: c.osmType, osmId: c.osmId, name: c.name, lat: c.lat, lon: c.lon });
  card.classList.remove('loading');
}

async function doSearch(q) {
  if (!q.trim()) return;
  const msg = $('course-msg');
  msg.className = 'muted';
  msg.innerHTML = '<span class="loading-spin"></span>searching the map (OpenStreetMap)…';
  $('course-results').innerHTML = '';
  try {
    const rows = await (await fetch(`/api/search?q=${encodeURIComponent(q)}`)).json();
    if (rows.error) throw new Error(rows.error);
    msg.textContent = rows.length ? '' : 'No golf course found on the map: try the course name plus its town.';
    if (rows.length) $('course-results').innerHTML = '<div class="cm-sec"><span class="lbl">ON THE MAP</span><span class="cm-sub">A click downloads it: 10 to 90 s the first time</span></div>';
    for (const r of rows) {
      const d = document.createElement('div');
      d.className = 'result';
      const isCourse = r.type === 'golf_course';
      d.innerHTML = `<span class="badge ${isCourse ? '' : 'other'}">${isCourse ? 'golf course' : esc(r.type)}</span> ${esc(r.name)}`;
      d.onclick = () => pickCourse({ name: r.name, bbox: r.bbox, osmType: r.osmType, osmId: r.osmId });
      $('course-results').appendChild(d);
    }
  } catch (err) {
    msg.className = 'muted error';
    msg.textContent = 'Search failed: ' + err.message;
  }
}

async function pickCourse(body) {
  const msg = $('course-msg');
  msg.className = 'muted';
  const name = esc((body.name || 'the course').split(',')[0]);
  msg.innerHTML = body.cached ? `<span class="loading-spin"></span>Loading ${name}…`
    : `<span class="loading-spin"></span>Downloading ${name}: course and terrain from open data, 10 to 90 s the first time…`;
  pickInFlight = true;
  try {
    const r = await (await fetch('/api/load-course', { method: 'POST', body: JSON.stringify(body) })).json();
    if (r.error) throw new Error([r.error, r.diagnostic && r.diagnostic.recovery].filter(Boolean).join(' '));
    msg.textContent = '';
    // course SSE event closes the modal & loads geometry
  } catch (err) {
    msg.className = 'muted error';
    msg.textContent = err.message;
  } finally {
    pickInFlight = false;
  }
}

$('course-search').onclick = () => doSearch($('course-q').value);
$('course-q').addEventListener('input', applyFilter);
$('course-q').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    markLibSel(libSel + (e.key === 'ArrowDown' ? 1 : -1));
  } else if (e.key === 'Enter') {
    const card = libCards()[libSel];
    if (card) playCard(card);
    else doSearch($('course-q').value);
  }
});
$('course-close').onclick = closeCourseModal;
$('course-modal').addEventListener('keydown', (e) => { if (e.key === 'Escape' && state?.loaded) closeCourseModal(); });
// a click on the dimmed course behind closes it (once a course is loaded)
$('course-modal').addEventListener('pointerdown', (e) => { if (e.target === $('course-modal') && state?.loaded) closeCourseModal(); });
// the course name, top left, switches course
$('course-name').onclick = () => openCourseModal();

// ---------- boot ----------
(async () => {
  try {
    await loadGeometry();
    const s = await (await fetch('/api/state')).json();
    applyState(s);
    loadLibrary();
    if (!s.loaded) openCourseModal();
    else closeCourseModal();
    if (simClash) closeCourseModal();   // v2:shell never the picker, also with no stage installed (the menu says so)
  } catch (err) {
    console.error('boot failed', err);
  }
})();
