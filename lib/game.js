'use strict';
// Round state: current hole, ball position, strokes, scoring, penalties, mulligans.

const { simulateShot, YD } = require('./physics');
const { groundSwitch } = require('./ground-spin');   // v4:ground
const { assistPutt } = require('./putt-assist');
const { makeSurfaceLookup, courseSolids } = require('./course');
const { solidTerrain, isHard } = require('./hard-surfaces');   // hard: the set pieces stand on the ground the ball meets
const { makeTerrain, flatTerrain } = require('./elevation');
const { buildTreeObstacles } = require('./tree-obstacles');
const { PracticeSession } = require('./practice');
const { conditionsState, normalizeConditions, physicsOptions, resolveConditions, shotWind } = require('./conditions');
const { normalizeSettings } = require('./settings');
const { PLAIN_AIM_LIMIT_DEG, isDeadLie, dropOnLineSpot } = require('./playability');   // v2:playability
const { gadgetField } = require('./gadgets');   // v3:gadgets
const { applySwingHelp } = require('./handicap');   // v5:rival
const { applyKidAssist } = require('./kid-assist');

const PREPARED_COURSE_FIELDS = Object.freeze([
  'course',
  'surfaceAt',
  'terrain',
  'treeObstacles',
  'gadgets',   // v3:gadgets
  'runtimeReady',
  'practice',
  'holeIndex',
  'over',
  'scores',
  'pickedUp',
  'shotLog',
  'ball',
  'strokes',
  'lie',
  'holed',
  'aimOffset',
  'aimPointYd',
  'mulligans',
  '_undo',
]);

// v5:clarity a bank steeper than this (rise over run: 27 degrees) is no place to set a ball
// down after a penalty: with the arcade's play assists it goes to the drop-on-the-line spot (_play)
const PENALTY_BANK_SLOPE = 0.5;

// v6:holed A conceded tap-in (the gimme setting, or the arcade's tap-in distance) is holed
// for one more stroke, and it is played out on screen: the ball sits where the putt left it
// for waitS, then it is tapped in, rolling to the cup at about paceMps (never quicker than
// minS, never slower than maxS) and into it. The path carries it: a 'holed' event marked
// conceded where the cup takes it (within rimM of the middle) and a last point on the pin,
// exactly as lib/physics.js ends a ball that drops by itself, so every screen that plays a
// holed ball (arcade/feel.js's drop, the cup sound, the crowd) plays this one, and the
// scoring, the drawn ball and the sound always agree. Where the putt itself finished is
// left as it was (result.conceded.leftFt).
const TAP_IN = Object.freeze({ waitS: 0.6, paceMps: 1.1, minS: 0.35, maxS: 1.3, stepS: 0.02, rimM: 0.08 });

function tapInPath(points, from, pin, terrain, rule) {
  const last = points[points.length - 1];
  const zAt = (x, y) => (terrain && typeof terrain.h === 'function' ? terrain.h(x, y) : last.z);
  const D = Math.hypot(pin.x - from.x, pin.y - from.y);
  const T = Math.min(TAP_IN.maxS, Math.max(TAP_IN.minS, D / TAP_IN.paceMps));
  const t0 = last.t + TAP_IN.waitS;
  const out = [{ t: t0, x: from.x, y: from.y, z: zAt(from.x, from.y) }];   // at rest, then the tap
  let at = out[0];
  for (let s = TAP_IN.stepS; s < T && D > TAP_IN.rimM; s += TAP_IN.stepS) {
    const u = s / T, e = u * (1.5 - 0.5 * u);   // struck, and still rolling as it gets there
    const x = from.x + (pin.x - from.x) * e, y = from.y + (pin.y - from.y) * e;
    at = { t: t0 + s, x, y, z: zAt(x, y) };
    out.push(at);
    if (Math.hypot(pin.x - x, pin.y - y) < TAP_IN.rimM) break;
  }
  const event = { type: 'holed', x: at.x, y: at.y, t: at.t, conceded: true, rule };
  out.push({ t: at.t + 0.002, x: pin.x, y: pin.y, z: zAt(pin.x, pin.y) });
  return { points: out, event };
}

const CLUB_FULL = { // typical full-shot launch presets, used by the practice panel
  DR: { speedMph: 152, vla: 13.0, spin: 2600 },
  W3: { speedMph: 142, vla: 13.5, spin: 3400 },
  H3: { speedMph: 133, vla: 14.5, spin: 4200 },
  I4: { speedMph: 127, vla: 15.0, spin: 4800 },
  I5: { speedMph: 122, vla: 16.5, spin: 5300 },
  I6: { speedMph: 117, vla: 17.5, spin: 6000 },
  I7: { speedMph: 111, vla: 19.0, spin: 7000 },
  I8: { speedMph: 105, vla: 21.0, spin: 7900 },
  I9: { speedMph: 99, vla: 23.0, spin: 8600 },
  PW: { speedMph: 91, vla: 25.5, spin: 9300 },
  SW: { speedMph: 78, vla: 29.0, spin: 10000 },
  LW: { speedMph: 68, vla: 32.0, spin: 10500 },
  PT: { speedMph: 8, vla: 0.5, spin: 100 },
};

// A hole's own name ("Road", "Lone Fir"), not a mapper's "Hole 17" or "Bandon Dunes Hole 7".
function holeName(hole) {
  const name = hole && hole.name ? String(hole.name).trim() : '';
  return name && !/^#?\d+$/.test(name) && !/\bhole\s*(no\.?\s*)?#?\d+\b/i.test(name) ? name : null;
}

// The CLUB_FULL key for whatever a launch monitor, its bridge or the UI calls a club:
// 'DRIVER', '1W', 'WOOD3', '3W', 'HYBRID3', '3H', 'U3', 'IRON7', '7I', 'I7', '7 Iron',
// 'PW', 'Sand Wedge', 'PUTTER', a wedge loft ('52', '56°')... Clubs without a key of
// their own go to the nearest one: 2- and 4-woods to the 3-wood, 5- to 11-woods and
// 1- to 3-irons to the 3-hybrid, 4+ hybrids to their iron, gap / approach wedges
// (~50°) to the pitching wedge. Null when the name is no club we know.
const CLUB_ALIASES = Object.freeze({
  DR: 'DR', D: 'DR', DRV: 'DR', DRIVER: 'DR', MINIDRIVER: 'W3',
  PW: 'PW', PITCHING: 'PW', PITCHINGWEDGE: 'PW', WEDGEPITCHING: 'PW',
  GW: 'PW', AW: 'PW', UW: 'PW', GAP: 'PW', GAPWEDGE: 'PW', APPROACH: 'PW', APPROACHWEDGE: 'PW',
  SW: 'SW', SAND: 'SW', SANDWEDGE: 'SW', WEDGESAND: 'SW',
  LW: 'LW', LOB: 'LW', LOBWEDGE: 'LW', WEDGELOB: 'LW',
  PT: 'PT', PUTT: 'PT', PUTTER: 'PT',
});
const WOOD = 'W|WOOD|FW|FAIRWAY|FAIRWAYWOOD';
const HYBRID = 'H|HY|HYB|HYBRID|U|UT|UTILITY|RESCUE';
const IRON = 'I|IR|IRON';
const numbered = (kinds) => [new RegExp(`^(?:${kinds})(\\d{1,2})$`), new RegExp(`^(\\d{1,2})(?:${kinds})$`)];
const WOOD_RE = numbered(WOOD), HYBRID_RE = numbered(HYBRID), IRON_RE = numbered(IRON);
const LOFT_RE = [/^(?:WEDGE|W)?(\d{2})(?:DEG|D)?$/, /^(\d{2})(?:DEG|D)?(?:WEDGE|W)$/];
const matchNumber = (res, s) => {
  for (const re of res) { const m = re.exec(s); if (m) return +m[1]; }
  return null;
};
const wedgeByLoft = (loft) => (loft >= 40 && loft <= 64 ? (loft <= 50 ? 'PW' : loft <= 57 ? 'SW' : 'LW') : null);

function clubKey(name) {
  if (name === null || name === undefined) return null;
  const s = String(name).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!s) return null;
  if (CLUB_ALIASES[s]) return CLUB_ALIASES[s];
  let n = matchNumber(WOOD_RE, s);
  if (n !== null) return n === 1 ? 'DR' : n >= 2 && n <= 4 ? 'W3' : n >= 5 && n <= 11 ? 'H3' : wedgeByLoft(n);
  n = matchNumber(HYBRID_RE, s);
  if (n !== null) return n >= 1 && n <= 3 ? 'H3' : n >= 4 && n <= 9 ? `I${n}` : null;
  n = matchNumber(IRON_RE, s);
  if (n !== null) return n >= 1 && n <= 3 ? 'H3' : n >= 4 && n <= 9 ? `I${n}` : null;
  n = matchNumber(LOFT_RE, s);
  return n !== null ? wedgeByLoft(n) : null;
}

// The club a shot was hit with: the monitor's club when it names one (null when that
// name is no club we know: never guess), else the club the player picked.
function shotClubKey(clubName, selectedClub = null) {
  if (clubName !== null && clubName !== undefined && String(clubName).trim() !== '') return clubKey(clubName);
  return clubKey(selectedClub);
}

// Launch-monitor ball data -> a sanitized launch, or null when the ball speed is
// missing or implausible. Launch monitors stream partial/garbage frames (mid-write
// reads, sensor glitches); one bad packet must not push NaN into the physics.
function launchFromBall(ball) {
  ball = ball || {};
  const fin = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const speedMph = fin(ball.Speed);
  if (speedMph === null || speedMph <= 0 || speedMph > 250) return null;
  const clampN = (v, lo, hi, dflt) => { const n = fin(v); return n === null ? dflt : Math.max(lo, Math.min(hi, n)); };
  const back = fin(ball.BackSpin) ?? 0, side = fin(ball.SideSpin) ?? 0;
  const spinAxis = fin(ball.SpinAxis);
  return {
    speedMph,
    vla: clampN(ball.VLA, 0, 60, 0),
    hla: clampN(ball.HLA, -45, 45, 0),
    totalSpin: clampN(ball.TotalSpin, 0, 15000, Math.min(15000, Math.hypot(back, side))),
    spinAxis: spinAxis !== null ? spinAxis : (back ? Math.atan2(-side, back) * 180 / Math.PI : 0),
  };
}

// hard: an arcade stage's hard set pieces (lib/course.js courseSolids) stood on its terrain, so
// the ball meets the roofs, walls and decks the surface lookup names (none: the terrain as it was)
function withSolids(course, terrain) {
  const hard = terrain && courseSolids(course);
  return hard && hard.field ? solidTerrain(terrain, hard.field) : terrain;
}

class Game {
  constructor({
    surfaceLookupFactory = makeSurfaceLookup,
    terrainFactory = makeTerrain,
    flatTerrainFactory = flatTerrain,
  } = {}) {
    this._courseFactories = Object.freeze({
      surfaceLookupFactory,
      terrainFactory,
      flatTerrainFactory,
    });
    this.course = null;
    this.surfaceAt = null;
    this.treeObstacles = null; // the course's real trees as ball obstacles (null: none)
    this.gadgets = null;       // v3:gadgets the course's gadgets as the physics meets them (lib/gadgets.js gadgetField; null: none)
    this.settings = normalizeSettings(null); // lib/settings.js: the gimme (feet), units
    this.runtimeReady = true; // HD flow flips this false until the matching scene is ready
    this.practice = null;     // a driving range / mini game session (lib/practice.js), or null
    // Playing conditions (lib/conditions.js): wind, air, firmness, green speed. They
    // belong to the day, not the course, so a new course keeps them.
    this.conditions = normalizeConditions(null);
    this.selectedClub = null; // CLUB_FULL key the player picked (POST /api/club), or null
    // The arcade layer's modifiers for the next shot (lib/arcade.js modifiersFor):
    // {launch(l, ctx), physics: {...simulateShot scales}, post(sim), gimmeFt, assist,
    // curses, gust, cupCurse}, or null for a plain ball under the round's own settings.
    this.shotMods = null;
    this.aimPointYd = null; // the lineup's current aim mark, or null when none is set
    // v2:playability The arcade layer's play assists (lib/playability.js PLAY_ASSIST), or
    // null for the plain simulator: { physics: simulateShot's launch clearance and soft
    // trees, aimLimitDeg, drop }. They stand for the round, not for one shot: every swing
    // is played with them (handleShot), the aim reaches aimLimitDeg, and the rescue drop
    // (dropOnLine, state().canDrop / rescue / drop) is offered. The server sets it with
    // the arcade layer; a league round's card is played without them.
    this.playAssist = Game.defaultPlayAssist || null;   // (the default is a test hook: null in the app)
    this._dropCache = [];     // dropInfo() for the last few ball positions
    this.dropLocked = false;  // a match's sudden death: no drop (lib/match.js sets and clears it)
    // Who is playing ({id, name, initials}, from lib/leagues.js; null: nobody named) and,
    // when the round was started from a league, which one ({leagueId, leagueName, week,
    // playerId, playerName, course}). The server sets both; the state carries them.
    this.player = null;
    this.leagueRound = null;
    this.reset();
  }

  // Conditions from a preset id ('windy'), {preset, ...fields} or a partial change.
  // Throws on an unknown preset. Returns the new conditions as the state shows them.
  setConditions(patchOrPresetId) {
    this.conditions = resolveConditions(patchOrPresetId, this.conditions);
    return conditionsState(this.conditions);
  }

  // Remember the club the player picked (UI label or any monitor name); an unknown
  // name leaves the selection as it was. Returns the selected club key.
  setSelectedClub(club) {
    const key = clubKey(club);
    if (key) this.selectedClub = key;
    return this.selectedClub;
  }

  prepareCourse(course, { terrainPatches = [], ready = true } = {}) {
    if (!course || !Array.isArray(course.holes) || course.holes.length === 0) {
      throw new Error('Course has no playable holes');
    }
    for (const hole of course.holes) {
      if (!hole || !Array.isArray(hole.tee) || hole.tee.length !== 2 ||
          !hole.tee.every(Number.isFinite) ||
          !Array.isArray(hole.pin) || hole.pin.length !== 2 ||
          !hole.pin.every(Number.isFinite)) {
        throw new Error('Course has invalid playable hole geometry');
      }
    }
    if (!Array.isArray(terrainPatches)) throw new Error('Terrain patches must be an array');

    const surfaceAt = this._courseFactories.surfaceLookupFactory(course);
    if (typeof surfaceAt !== 'function') throw new Error('Course surface lookup is invalid');
    // Physics samples a lightly-smoothed terrain (per D3): real green borrow
    // survives, sub-metre LIDAR scan noise that would jitter putts does not.
    // Injected HD terrain patches take precedence over the coarse green patches.
    const terrain = withSolids(course, course.elevation
      ? this._courseFactories.terrainFactory(
        course.elevation,
        [...terrainPatches, ...(course.elevation.patches || [])],
        { smooth: true },
      )
      : this._courseFactories.flatTerrainFactory());
    if (!terrain || typeof terrain.h !== 'function' || typeof terrain.grad !== 'function') {
      throw new Error('Course terrain sampler is invalid');
    }
    // The trees the renderer draws (canopy + OSM points), indexed once per course.
    // Tied to no terrain: trunk ground heights are sampled per sampler, on demand.
    const treeObstacles = buildTreeObstacles(course);

    const firstHole = course.holes[0];
    return Object.freeze({
      course,
      surfaceAt,
      terrain,
      treeObstacles,
      gadgets: gadgetField(course.gadgets, terrain),   // v3:gadgets (null on a course with none)
      runtimeReady: Boolean(ready),
      practice: null,   // a new course ends any practice session
      holeIndex: 0,
      over: false,
      scores: course.holes.map(() => null),
      pickedUp: course.holes.map(() => false),
      shotLog: [],
      ball: { x: firstHole.tee[0], y: firstHole.tee[1] },
      strokes: 0,
      lie: 'tee',
      holed: false,
      aimOffset: 0,
      aimPointYd: null,
      mulligans: course.holes.map(() => 0),
      _undo: null,
    });
  }

  commitPreparedCourse(preparedCourse) {
    for (const field of PREPARED_COURSE_FIELDS) this[field] = preparedCourse[field];
  }

  setCourse(course, options = {}) {
    const preparedCourse = this.prepareCourse(course, options);
    this.commitPreparedCourse(preparedCourse);
  }

  // Rebuild ONLY the terrain sampler from the already-loaded course (e.g. once a
  // coherent HD scene is ready). Never touches hole/scores/ball/aim/round state;
  // unlocks shots.
  activateRuntimeTerrain(terrainPatches = []) {
    if (!this.course) return;
    this.terrain = withSolids(this.course, this.course.elevation
      ? this._courseFactories.terrainFactory(
        this.course.elevation,
        [...terrainPatches, ...(this.course.elevation.patches || [])],
        { smooth: true },
      )
      : this._courseFactories.flatTerrainFactory());
    this.gadgets = gadgetField(this.course.gadgets, this.terrain);   // v3:gadgets they stand on the new ground
    this.runtimeReady = true;
  }

  reset() {
    this.holeIndex = 0;
    this.over = false;
    this.scores = this.course ? this.course.holes.map(() => null) : [];
    this.pickedUp = this.course ? this.course.holes.map(() => false) : [];
    this.mulligans = this.course ? this.course.holes.map(() => 0) : [];
    this.shotLog = [];
    this._setupHole();
  }

  _setupHole() {
    if (!this.course || !this.course.holes.length) return;
    const h = this.hole;
    this.ball = { x: h.tee[0], y: h.tee[1] };
    this.strokes = 0;
    this.lie = 'tee';
    this.holed = false;
    this.aimOffset = 0; // deg, user adjustment relative to straight-at-pin
    this.aimPointYd = null;
    this._undo = null;  // the round as it stood before the hole's latest shot (mulligan)
  }

  get hole() { return this.course ? this.course.holes[this.holeIndex] : null; }

  get aimDeg() {
    const h = this.hole;
    if (!h) return 0;
    const dx = h.pin[0] - this.ball.x, dy = h.pin[1] - this.ball.y;
    return (Math.atan2(dx, dy) * 180 / Math.PI) + this.aimOffset;
  }

  get distToPinYd() {
    const h = this.hole;
    if (!h) return 0;
    return Math.hypot(h.pin[0] - this.ball.x, h.pin[1] - this.ball.y) / YD;
  }

  // ---------- practice (driving range, mini games) ----------
  // A session plays on this course's physics but leaves the round untouched. Putting
  // and chipping play on the green of the hole the round is on, unless told otherwise.
  startPractice(mode, options = {}) {
    if (!this.course) throw new Error('Load a course first');
    const hole = options.hole ?? (mode === 'putting' || mode === 'chipping' ? this.holeIndex : null);
    this.practice = new PracticeSession({
      course: this.course, surfaceAt: this.surfaceAt, terrain: this.terrain, treeObstacles: this.treeObstacles,
      conditions: this.conditions,
      gadgets: this.gadgets,   // v3:gadgets a practice ball meets the stage's gadgets as a match ball does
    }, { ...options, hole, mode });
    return this.practice;
  }

  endPractice() { this.practice = null; }

  setAimOffset(offset) {
    // v2:playability 45 degrees either side of the flag; 90 with the arcade's play assists,
    // so a player can turn away from an obstacle (a practice session keeps its own 45)
    const lim = this.aimLimitDeg;
    const v = Math.max(-lim, Math.min(lim, +offset || 0));
    if (this.practice) this.practice.setAim(v);
    else this.aimOffset = v;
  }

  setAimPointM(distanceM) {
    const m = Number(distanceM);
    this.aimPointYd = Number.isFinite(m) && m > 0 ? m / YD : null;
  }

  // ---------- v2:playability: the arcade's play assists, the rescue drop ----------
  // The play assists in force (null: the plain simulator; never on a league round's card).
  get assist() {
    return this.playAssist && !(this.leagueRound && !this.practice) ? this.playAssist : null;
  }

  get aimLimitDeg() {
    const a = this.assist;
    return a && a.aimLimitDeg > 0 ? a.aimLimitDeg : PLAIN_AIM_LIMIT_DEG;
  }

  // The rescue drop as it stands for the ball where it lies, or null when there is none
  // to take (no play assists, practice, the hole is over, the ball is on the green or
  // still on the tee, or already where the drop would put it):
  //   { rescue: the game judges this lie DEAD (lib/playability.js: no realistic swing gets
  //             out of it), so the drop is free,
  //     cost: strokes the drop adds (0 when rescue, else 1),
  //     spot: { x, y, lie } where the ball would go: back on the hole's line, on fairway
  //           or tee turf, no nearer the hole, with a clear lie }
  // Worked out once per ball position (a dead lie takes a few dozen simulated swings).
  dropInfo() {
    const a = this.assist;
    if (!a || !a.drop || this.dropLocked || !this.course || this.practice || this.holed || this.over || !this.runtimeReady) return null;
    if (this.lie === 'green' || (this.lie === 'tee' && this.strokes === 0)) return null;
    const h = this.hole;
    const key = `${this.holeIndex}|${this.ball.x}|${this.ball.y}`;
    let hit = this._dropCache.find((c) => c.key === key && c.course === this.course && c.terrain === this.terrain && c.assist === a);
    if (!hit) {
      const ctx = { surfaceAt: this.surfaceAt, terrain: this.terrain, trees: this.treeObstacles, gadgets: this.gadgets /* v3:gadgets */, pin: { x: h.pin[0], y: h.pin[1] } };
      const rescue = isDeadLie(ctx, this.ball, a);
      const spot = dropOnLineSpot(ctx, h, this.ball, { assist: a });
      const moved = Math.hypot(spot.x - this.ball.x, spot.y - this.ball.y) >= 1;
      hit = { key, course: this.course, terrain: this.terrain, assist: a, info: moved ? { rescue, cost: rescue ? 0 : 1, spot: { x: spot.x, y: spot.y, lie: spot.lie } } : null };
      this._dropCache.push(hit);
      if (this._dropCache.length > 6) this._dropCache.shift();
    }
    return hit.info;
  }

  // DROP ON THE LINE: take the rescue drop. The ball goes to dropInfo().spot for its cost
  // (a stroke; free out of a dead lie), the aim back to the flag. It can be taken back
  // like a shot (mulligan(): no mulligan is counted for it). Returns the drop as a result
  // ({ drop: true, free, rescue, penalty, from, end, lie, strokes, distToPinYd, note }), or
  // null when there is no drop to take.
  dropOnLine() {
    const d = this.dropInfo();
    if (!d) return null;
    const from = { ...this.ball };
    this._undo = {
      holeIndex: this.holeIndex, ball: from, strokes: this.strokes, lie: this.lie, holed: this.holed,
      aimOffset: this.aimOffset, score: this.scores[this.holeIndex], pickedUp: this.pickedUp[this.holeIndex],
      over: this.over, shotLogLength: this.shotLog.length, drop: true,
    };
    this.strokes += d.cost;
    this.ball = { x: d.spot.x, y: d.spot.y };
    this.lie = d.spot.lie;
    this.aimOffset = 0;
    return {
      hole: this.holeIndex + 1, drop: true, free: d.cost === 0, rescue: d.rescue, penalty: d.cost,
      from, end: { ...this.ball }, lie: this.lie, strokes: this.strokes,
      distToPinYd: +this.distToPinYd.toFixed(1),
      note: d.cost === 0 ? 'Free drop on the line' : 'Drop on the line (+1)',
    };
  }

  /** Handle launch monitor ball data. Returns a shot result for broadcasting. */
  handleShot(ball, clubName) {
    if (!this.course || !this.runtimeReady) return null;
    if (!this.practice && (this.holed || this.over)) return null;
    // Validate + sanitize so one bad packet can't brick the round.
    let launch = launchFromBall(ball);
    if (!launch) {
      console.warn(`[game] ignoring shot — invalid ball speed: ${JSON.stringify((ball || {}).Speed)}`);
      return null;
    }
    const aimPointYd = this.aimPointYd;
    this.aimPointYd = null;
    let mods = this.shotMods;     // the arcade layer's, or null (then nothing below runs)
    // v2:playability the play assists' physics (launch clearance, soft trees) ride on every
    // swing while they are on; a ball's own options go on top of them
    const playAssist = this.assist;
    if (playAssist && playAssist.physics) mods = { ...(mods || {}), physics: { ...playAssist.physics, ...((mods && mods.physics) || {}) } };
    const realLaunch = launch;    // the monitor's own ball, before the arcade layer changes it
    let puttAssist = null;        // what the putting assist made of this stroke, for the result
    let helped = null;            // v5:rival what the player's swing help did to this ball (lib/handicap.js), for the result
    let kidAssisted = null;
    if (mods) {
      // a putt, by the test simulateShot makes: off a green, rolled, slow
      const at = this.practice ? this.practice.spot : [this.ball.x, this.ball.y];
      const onGreen = this.surfaceAt(at[0], at[1]) === 'green';
      let putt = onGreen && launch.vla < 2 && launch.speedMph < 40;
      // PUTT-ASSIST HOOK: `launch` is validated and not yet modified, `putt` says whether
      // it is one, and mods.assist is the arcade's {putting: 'off'|'assist'|'easy',
      // dispersion, tapInFt} (null: no assists). At hand for the round: this.ball,
      // this.hole.pin, this.aimDeg, this.terrain, this.surfaceAt, this.conditions (in
      // practice: this.practice.spot / .cup / .aimDeg). Wire lib/putt-assist.js here:
      //   if (putt && mods.assist && mods.assist.putting !== 'off') {
      //     launch = assistPutt(launch, { ball, pin, aimDeg, terrain, surfaceAt, conditions }, mods.assist.putting);
      //   }
      // Arcade putting (lib/putt-assist.js): on a green the game reads the putt and the
      // stroke is pulled toward the one that goes in. Anything struck from a green is a
      // putt here, popped up or not: a mat and a launch monitor read slow rolls poorly.
      const level = mods.assist && mods.assist.putting;
      const cup = this.practice ? this.practice.cup : { x: this.hole.pin[0], y: this.hole.pin[1] };
      if (onGreen && cup && level && level !== 'off') {
        const a = assistPutt(launch, {
          from: { x: at[0], y: at[1] }, pin: cup,
          aimDeg: this.practice ? this.practice.aimDeg : this.aimDeg,
          terrain: this.terrain, surfaceAt: this.surfaceAt, physics: physicsOptions(this.conditions),
        }, level, { tight: mods.cupCurse ? Math.sqrt(mods.cupCurse.cupRadiusScale) : 1 });   // a Tiny Cup asks for a better putt
        if (a) {
          launch = a.launch;
          putt = true;
          const p = mods.physics || {};   // a Magnet's cup is bigger still: keep the bigger
          // A Tiny Cup trick (mods.cupCurse) shrinks whatever cup the shot ends up with:
          // the assist's bigger cup stands in for the ball's own, then the curse applies
          // on top, so the assist never cancels it.
          const curse = mods.cupCurse || null;
          const own = curse ? curse.own : p;
          mods = { ...mods, physics: {
            ...p, ...a.physics,
            // (the ball's own cup when it has a bigger one, a Magnet's; else the assist's: a
            // decent putt's big cup, or the half cup a putt outside the window is steered past)
            cupRadiusScale: (own.cupRadiusScale > 1 ? Math.max(own.cupRadiusScale, a.physics.cupRadiusScale) : a.physics.cupRadiusScale) * (curse ? curse.cupRadiusScale : 1),
            cupMaxSpeedScale: (own.cupMaxSpeedScale > 1 ? Math.max(own.cupMaxSpeedScale, a.physics.cupMaxSpeedScale) : a.physics.cupMaxSpeedScale) * (curse ? curse.cupMaxSpeedScale : 1),
          } };
          puttAssist = { level, ...a.quality, breakDeg: +a.ideal.breakDeg.toFixed(1), distFt: +(a.ideal.distM * 3.28084).toFixed(1) };
        }
      }
      // v5:rival a helped player's swing help (mods.help: a level 1 to 3, lib/handicap.js): more
      // speed for a slow ball, a floor under a topped one, a straighter start. Never a putt.
      if (mods.help) {
        const h = applySwingHelp(launch, mods.help, { putt, distYd: this.practice ? null : this.distToPinYd });
        launch = h.launch;
        helped = h.applied;
      }
      // an arcade ball changes the launch after validation (a Rocket may exceed the 250
      // mph cap); the dispersion assist straightens every shot but a putt
      if (typeof mods.launch === 'function') launch = mods.launch(launch, { putt }) || launch;
      if (mods.kidAssist && !putt && !this.practice) {
        const from = { ...this.ball };
        const h = this.hole;
        const opts = {
          terrain: this.terrain,
          pin: { x: h.pin[0], y: h.pin[1] },
          trees: this.treeObstacles,
          ...physicsOptions(this.conditions, { gust: true }),
          ...(mods.physics || {}),
          ...(this.gadgets ? { gadgets: this.gadgets, ...(mods.id === 'rocket' ? { gadgetSmash: true } : {}) } : {}),
          ...groundSwitch(),
          carryOnly: true,
        };
        const adjusted = applyKidAssist(launch, aimPointYd || this.distToPinYd, realLaunch.speedMph, (speedMph) =>
          simulateShot({ ...launch, speedMph }, from, this.aimDeg, this.surfaceAt, opts).carryYd, mods.kidAssistMph);
        launch = adjusted.launch;
        kidAssisted = adjusted.applied;
      }
    }
    let result;
    const armedMods = this.shotMods;
    this.shotMods = mods;   // _play reads it: this shot's, the putting assist's physics included
    try {
    if (this.practice) {
      // the terrain (HD) and the conditions may have changed since the session began
      this.practice.ctx.terrain = this.terrain;
      this.practice.ctx.conditions = this.conditions;
      this.practice.ctx.gadgets = this.gadgets;   // v3:gadgets (they stand on the terrain: rebuilt with it)
      result = this.practice.play(launch, clubName || null, mods);
    } else {
      result = this._play(launch);
      if (result) result.club = clubName || null;   // real club type from the monitor, if known
    }
    } finally { this.shotMods = armedMods; }
    if (result && puttAssist) result.puttAssist = puttAssist;
    // v5:rival the shot card stays honest: what help was applied, and the monitor's own numbers
    if (result && (helped || kidAssisted)) {
      result.help = {
        ...(helped || {}),
        ...(kidAssisted ? { kidAssist: true, ...kidAssisted } : {}),
        tag: [helped && helped.tag, kidAssisted ? 'KID ASSIST' : null].filter(Boolean).join(' · '),
        real: { ...realLaunch },
      };
    }
    // What the arcade layer did to this shot, for the grading (lib/arcade.js gradeShot)
    // and the HUD: the ball, the tricks played against it, the monitor's own launch (a
    // callout is about the real swing) and the cup the shot was played at.
    if (result && mods && (mods.id || mods.assist || (mods.curses && mods.curses.length))) {
      const p = mods.physics || {};
      result.arcadeShot = {
        ball: mods.id || null,
        curses: mods.curses ? [...mods.curses] : [],
        gust: mods.gust || null,
        realLaunch,
        cup: { radiusScale: p.cupRadiusScale ?? 1, maxSpeedScale: p.cupMaxSpeedScale ?? 1 },
      };
    }
    // the club as a CLUB_FULL key: the monitor's, else the player's pick (null: unknown)
    if (result) result.clubKey = shotClubKey(clubName, this.selectedClub);
    return result;
  }

  _play(launch) {
    const h = this.hole;
    const from = { ...this.ball };
    this._undo = {
      holeIndex: this.holeIndex, ball: from, strokes: this.strokes, lie: this.lie, holed: this.holed,
      aimOffset: this.aimOffset, score: this.scores[this.holeIndex], pickedUp: this.pickedUp[this.holeIndex],
      over: this.over, shotLogLength: this.shotLog.length,
    };
    const mods = this.shotMods;
    // v3:gadgets the course's gadgets (lib/gadgets.js; none: nothing is passed and the shot is
    // the shot it was). A Rocket smashes any breakable; a Ghost passes through solids (the
    // physics reads that from its ignoreTrees).
    const gadgetOpts = this.gadgets ? { gadgets: this.gadgets, ...(mods && mods.id === 'rocket' ? { gadgetSmash: true } : {}) } : null;
    const sim = simulateShot(launch, from, this.aimDeg, this.surfaceAt, {
      terrain: this.terrain,
      pin: { x: h.pin[0], y: h.pin[1] },
      trees: this.treeObstacles,
      ...physicsOptions(this.conditions, { gust: true }),   // standard conditions: the standard physics
      ...(mods && mods.physics ? mods.physics : {}),        // an arcade ball's scales (none: as above)
      ...(gadgetOpts || {}),
      ...groundSwitch(),                                    // v4:ground SIMCLASH_GROUND=spin (off: nothing is passed)
    });
    if (mods && typeof mods.post === 'function') mods.post(sim, { game: this, launch });
    // v2:qa arcade grading judges the SWING: how far off the aim line the day's wind carried
    // this ball (the same swing flown again in still air) rides on the sim as windDriftYd, so
    // a drive aimed 40 yd left to ride a 22 mph crosswind onto the fairway is not graded
    // "way right". Only with the arcade's mods on a full shot in wind: nothing otherwise.
    if (mods && !mods.planning /* v5:rival a rival's imagined swing is not graded */ && !sim.isPutt && sim.windMps > 0 && Number.isFinite(sim.offlineYd)) {
      try {
        const still = simulateShot(launch, from, this.aimDeg, this.surfaceAt, {
          terrain: this.terrain,
          pin: { x: h.pin[0], y: h.pin[1] },
          ...physicsOptions(this.conditions, { gust: true }),
          ...(mods.physics ? mods.physics : {}),
          ...(gadgetOpts || {}),   // v3:gadgets
          ...groundSwitch(),       // v4:ground
          wind: null,
        });
        if (Number.isFinite(still.offlineYd)) sim.windDriftYd = +(sim.offlineYd - still.offlineYd).toFixed(1);
      } catch (_) { /* no reference: the shot is graded as flown */ }
    }
    // v3:gadgets arcade grading judges the SWING: when a gadget moved this ball (a ring, a pad, a
    // geyser, a cannon ...), how far the same swing carries on the bare ground rides on the sim as
    // swingCarryYd, so a drive that was thrown on by a ring is not called a 300 yd bomb.
    if (mods && !mods.planning /* v5:rival */ && Array.isArray(sim.gadgets) && sim.gadgets.some((h) => h.kind !== 'coins' && h.kind !== 'zone')) {
      try {
        const bare = simulateShot(launch, from, this.aimDeg, this.surfaceAt, {
          terrain: this.terrain, pin: { x: h.pin[0], y: h.pin[1] }, trees: this.treeObstacles,
          ...physicsOptions(this.conditions, { gust: true }), ...(mods.physics ? mods.physics : {}), carryOnly: true,
          ...groundSwitch(),       // v4:ground
        });
        if (Number.isFinite(bare.carryYd)) sim.swingCarryYd = +bare.carryYd.toFixed(1);
      } catch (_) { /* no reference: the shot is graded as flown */ }
    }
    this.strokes++;

    let penalty = 0;
    let note = '';
    let end = sim.end;
    let endSurface = sim.endSurface;

    const water = sim.events.find((e) => e.type === 'water');
    if (water || endSurface === 'water') {
      penalty = 1;
      // red/lateral relief: drop near where the ball last crossed the edge, the last
      // point of its path over playable ground, not where it came down (which can be
      // far out in a lake)
      const cross = this._lastPlayable(sim.points) || water || end;
      end = this._lateralDrop(cross.x, cross.y, h.pin, from);
      endSurface = this.surfaceAt(end.x, end.y);
      note = end === from ? 'Water — replay from where you hit (+1)' : 'Water — lateral drop (+1)';
    } else if (endSurface === 'ob') {
      penalty = 1;
      // drop-and-go: drop where the ball last left the playable area
      let drop = from;
      for (const p of sim.points) {
        if (this.surfaceAt(p.x, p.y) === 'ob') break;
        drop = { x: p.x, y: p.y };
      }
      end = drop;
      endSurface = this.surfaceAt(end.x, end.y);
      note = 'Out of bounds — drop where it left (+1)';
    }
    // v5:clarity With the arcade's play assists on, a ball that paid a penalty is never left
    // somewhere it cannot be played from. The relief above puts it within a couple of
    // club-lengths of where it crossed, which on these stages can be a rock face (65 degrees
    // on Midnight Mile, 55 on Sky Fortress) or a lie no swing leaves. Then the ball goes to
    // the hitting spot itself, the DROP ON THE LINE spot (lib/playability.js: the hole's
    // line, mown ground, no nearer the hole, a clear lie), for the stroke already paid: one
    // spot, the ball on it. A bank a ball can stand and be struck on keeps the relief above
    // (the stages are built on it: back in the sand, short of the pond). Not in a sudden
    // death (dropLocked), and not without the assists: the plain simulator is unchanged.
    if (penalty && this.assist && this.assist.drop && !this.dropLocked && h.tee) {
      try {
        const ctx = { surfaceAt: this.surfaceAt, terrain: this.terrain, trees: this.treeObstacles, gadgets: this.gadgets, pin: { x: h.pin[0], y: h.pin[1] } };
        const bank = this.terrain.grad(end.x, end.y);
        const unplayable = Math.hypot(bank.dx, bank.dy) >= PENALTY_BANK_SLOPE || isDeadLie(ctx, end, this.assist);
        const spot = unplayable ? dropOnLineSpot(ctx, h, end, { assist: this.assist }) : null;
        if (spot && Number.isFinite(spot.x) && Number.isFinite(spot.y)) {
          end = { x: spot.x, y: spot.y };
          endSurface = spot.lie;
          note = `${water || sim.endSurface === 'water' ? 'Water' : 'Out of bounds'}: drop on the line (+1)`;
        }
      } catch (_) { /* no spot worked out: the relief above stands */ }
    }

    this.strokes += penalty;
    this.ball = { x: end.x, y: end.y };
    // hard: a ball at rest on a set piece (a bridge's deck, a roof) or under one (beneath a
    // deck) lies at a height the ground alone does not say: z goes with it, so the next shot
    // is played from there (lib/physics.js start.z) and the page draws it there
    if (!penalty && !sim.holed && this.terrain && typeof this.terrain.solidAt === 'function' && Number.isFinite(sim.endZ) &&
        this.terrain.solidAt(end.x, end.y)) this.ball.z = Math.round(sim.endZ * 1000) / 1000;
    this.lie = endSurface;

    // holed out? real cup capture during the roll, or gimme when stopped close (the
    // arcade layer's tap-in distance stands in for the gimme setting while it is on)
    const tapIn = Boolean(mods && Number.isFinite(mods.gimmeFt));
    // v6:holed never in a closest-to-the-pin contest (a match's sudden death, a duel, a
    // bullseye: dropLocked): there the ball is measured where it lies, so a tap-in given
    // there would be drawn going in while the contest calls it some feet away
    const gimmeFt = this.dropLocked ? 0 : tapIn ? mods.gimmeFt : this.settings.gimmeFt;
    const distPinYd = Math.hypot(h.pin[0] - end.x, h.pin[1] - end.y) / YD;
    let points = sim.points, events = sim.events, conceded = null;
    if (sim.holed && !penalty) {
      this.holed = true;
      this.ball = { x: h.pin[0], y: h.pin[1] };
      note = 'In the hole!';
      this._scoreHole(this.strokes, false);
    } else if (!penalty && gimmeFt > 0 && distPinYd * 3 <= gimmeFt &&
               (sim.isPutt || endSurface === 'green')) {
      this.strokes++; // concede the tap-in
      note = note || `${tapIn ? 'Tap-in' : 'Gimme'} inside ${gimmeFt} ft (+1)`;
      this.holed = true;
      // v6:holed the tap-in is played out: the path runs on into the cup (tapInPath), the
      // ball is in the hole like any holed ball, and the result says it was given
      const rule = tapIn ? 'tap-in' : 'gimme';
      const tap = tapInPath(sim.points, end, { x: h.pin[0], y: h.pin[1] }, this.terrain, rule);
      points = sim.points.concat(tap.points);
      events = sim.events.concat([tap.event]);
      conceded = { rule, withinFt: gimmeFt, leftFt: +(distPinYd * 3).toFixed(2) };
      this.ball = { x: h.pin[0], y: h.pin[1] };
      this._scoreHole(this.strokes, false);
    }

    const result = {
      hole: this.holeIndex + 1,
      strokes: this.strokes,
      launch,
      sim: {
        points,
        carryYd: +sim.carryYd.toFixed(1),
        totalYd: +sim.totalYd.toFixed(1),
        offlineYd: +sim.offlineYd.toFixed(1),
        ...(Number.isFinite(sim.windDriftYd) ? { windDriftYd: sim.windDriftYd } : {}),   // v2:qa the wind's share of offlineYd (arcade shots in wind only)
        ...(Number.isFinite(sim.swingCarryYd) ? { swingCarryYd: sim.swingCarryYd } : {}),   // v3:gadgets the swing's own carry, when a gadget moved the ball
        apexFt: +sim.apexFt.toFixed(0),
        flightTime: +sim.flightTime.toFixed(2),
        isPutt: sim.isPutt,
        events,
      },
      from,
      end: this.ball,
      lie: this.lie,
      distToPinYd: +this.distToPinYd.toFixed(1),
      penalty,
      holed: this.holed,
      ...(conceded ? { conceded } : {}),   // v6:holed { rule: 'tap-in' | 'gimme', withinFt, leftFt }: given, not dropped
      note,
      wind: shotWind(sim, this.conditions),   // the wind this ball met, gust included
    };
    // v3:gadgets every gadget the ball met, in order: [{ id, kind, t, x, y, z, effect, ... }]
    // (only on a course with gadgets; the same contacts are 'gadget' events in sim.events)
    if (Array.isArray(sim.gadgets)) result.gadgets = sim.gadgets;
    this.shotLog.push({ hole: result.hole, strokes: this.strokes, carry: result.sim.carryYd });
    return result;
  }

  // Dry and in bounds: somewhere a ball can be played from.
  _playable(x, y) {
    const s = this.surfaceAt(x, y);
    // hard: a drop is never made on a rock face, a roof or a deck (a ball the relief put on
    // Skull Rock's face could not be stood there); a ball that comes to rest on one is played
    return s !== 'water' && s !== 'ob' && !isHard(s);
  }

  // Where a ball that finished in the water last crossed its edge: the last point of
  // its path over playable ground (the path is sampled every 0.02 s, about a metre
  // at full speed). Null when none of the path was.
  _lastPlayable(points) {
    for (let i = points.length - 1; i >= 0; i--) {
      if (this._playable(points[i].x, points[i].y)) return points[i];
    }
    return null;
  }

  // Red penalty-area relief: nearest dry, in-bounds spot within ~2 club-lengths
  // of where the ball crossed the edge, no nearer the hole. Falls back to
  // back-on-the-line (straight away from the pin), then to replaying from the
  // previous spot — so the ball is never stranded in water/OB.
  _lateralDrop(cx, cy, pin, from) {
    const TWO_CL = 2.3; // ~2 club-lengths, m
    const dPin = Math.hypot(pin[0] - cx, pin[1] - cy) || 1;
    const playable = (x, y) => this._playable(x, y);
    for (let r = 0.6; r <= TWO_CL; r += 0.6) {
      for (let a = 0; a < 360; a += 30) {
        const x = cx + Math.cos(a * Math.PI / 180) * r;
        const y = cy + Math.sin(a * Math.PI / 180) * r;
        if (Math.hypot(pin[0] - x, pin[1] - y) >= dPin && playable(x, y)) return { x, y };
      }
    }
    const ux = (cx - pin[0]) / dPin, uy = (cy - pin[1]) / dPin;
    for (let d = 0.6; d <= 60; d += 0.6) {
      const x = cx + ux * d, y = cy + uy * d;
      if (playable(x, y)) return { x, y };
    }
    return from; // last resort: replay from the previous spot (always playable)
  }

  // Record the current hole's score, flag a concession, and end the round if it
  // was the final hole. Single place round-over is decided from a score write —
  // shared by the holed/gimme path in _play and the pick-up/skip path below.
  _scoreHole(strokes, pickedUp) {
    this.scores[this.holeIndex] = strokes;
    this.pickedUp[this.holeIndex] = pickedUp;
    if (this.holeIndex === this.course.holes.length - 1) this.over = true;
  }

  // A mulligan: take the hole's latest shot back. The ball, strokes, aim and score go
  // back to how they stood before it and the hole counts one mulligan, so the card
  // stays honest. Only that one shot, only while its hole is being played, never in
  // practice and never in a league round (its card is a competition's). Returns false
  // when there is nothing to take back.
  mulligan() {
    const u = this._undo;
    if (!u || this.practice || this.leagueRound || u.holeIndex !== this.holeIndex) return false;
    this._undo = null;
    this.ball = { ...u.ball };
    this.strokes = u.strokes;
    this.lie = u.lie;
    this.holed = u.holed;
    this.aimOffset = u.aimOffset;
    this.scores[this.holeIndex] = u.score;
    this.pickedUp[this.holeIndex] = u.pickedUp;
    this.over = u.over;
    this.shotLog.length = u.shotLogLength;
    if (!u.drop) this.mulligans[this.holeIndex] = (this.mulligans[this.holeIndex] || 0) + 1;   // v2:playability a drop taken back is no mulligan
    return true;
  }

  nextHole() {
    if (!this.course || this.over || this.practice) return; // round finished / paused for practice
    this._undo = null;                             // moving on: no taking the last shot back
    if (!this.holed) {
      // pick up (hacked it around) -> honest count; skip (never swung) -> "did not play"
      const s = this.strokes > 0 ? this.strokes + 1 : this.hole.par + 2;
      this._scoreHole(s, true);
    }
    if (this.over) return;                         // that was the last hole — don't advance
    this.holeIndex++;
    this._setupHole();
  }

  state() {
    if (!this.course) return { loaded: false, conditions: conditionsState(this.conditions), selectedClub: this.selectedClub };
    const round = this._roundState();
    if (!this.practice) return round;
    // Practice: the scene follows the session's spot and target; the round's
    // own numbers stay in the state for the scorecard.
    const p = this.practice;
    const toTargetYd = Math.hypot(p.target.x - p.spot[0], p.target.y - p.spot[1]) / YD;
    return {
      ...round,
      ball: { x: p.spot[0], y: p.spot[1] },
      tee: p.greenGame ? null : p.spot,   // no tee markers on or round a green
      pin: [p.target.x, p.target.y],
      lie: p.lie,
      holed: false,
      aimDeg: +p.aimDeg.toFixed(1),
      aimOffset: p.aimOffset,
      distToPinYd: +toTargetYd.toFixed(1),
      canMulligan: false,
      aimLimitDeg: PLAIN_AIM_LIMIT_DEG,   // v2:playability a practice session keeps its own 45
      practice: p.state(),
    };
  }

  _roundState() {
    const h = this.hole;
    const holes = this.course.holes;
    const drop = this.dropInfo();   // v2:playability
    const reference = this.course.reference || null; // researched scorecard (lib/course-reference.js)
    return {
      loaded: true,
      courseName: this.course.name,
      holeCount: holes.length,
      hole: this.holeIndex + 1, // play position (1..N) — drives pills/nav/scores
      holeRef: h.ref,           // the REAL course hole number (1,9,10,18…) — what the player should see
      holeRefs: holes.map((x) => x.ref),
      holeName: holeName(h),
      holeNames: holes.map(holeName),
      handicap: h.handicap ?? null,
      handicaps: holes.map((x) => x.handicap ?? null),
      holeNote: h.note || null,
      greenNote: h.greenNote || null,
      scorecardYd: h.scorecardYd ?? null, // the play tee's scorecard yardage
      playTee: reference ? reference.playTee : null,
      // scorecard rows: per tee, its yardage for each hole in play order
      tees: reference
        ? reference.tees.map((t) => ({ name: t.name, total: t.total, yards: holes.map((x) => (x.yards ? x.yards[t.name] ?? null : null)) }))
        : [],
      par: h.par,
      lengthYd: h.lengthYd,
      ball: this.ball,
      lie: this.lie,
      strokes: this.strokes,
      holed: this.holed,
      aimDeg: +this.aimDeg.toFixed(1),
      aimOffset: this.aimOffset,
      distToPinYd: +this.distToPinYd.toFixed(1),
      pin: h.pin,
      tee: h.tee,
      scores: this.scores,
      pickedUp: this.pickedUp,
      mulligans: this.mulligans,
      // (mulliganHold: the server's say, () => true while a solo run takes no mulligan)
      canMulligan: Boolean(this._undo && this._undo.holeIndex === this.holeIndex && !this.leagueRound && !(typeof this.mulliganHold === 'function' && this.mulliganHold())),
      // v2:playability the rescue drop (dropOnLine): whether there is one to take, whether
      // the lie is dead (then it is free), and where the ball would go (a ghost marker)
      canDrop: Boolean(drop),
      rescue: Boolean(drop && drop.rescue),
      drop: drop ? { x: drop.spot.x, y: drop.spot.y, lie: drop.spot.lie, free: drop.cost === 0, cost: drop.cost, distToPinYd: +(Math.hypot(h.pin[0] - drop.spot.x, h.pin[1] - drop.spot.y) / YD).toFixed(1) } : null,
      aimLimitDeg: this.aimLimitDeg,
      playAssist: Boolean(this.assist),
      over: this.over,
      pars: this.course.holes.map((x) => x.par),
      settings: this.settings,
      runtimeReady: this.runtimeReady,
      conditions: conditionsState(this.conditions),   // values + presetId + airDensity
      selectedClub: this.selectedClub,
      player: this.player,
      leagueRound: this.leagueRound,
    };
  }
}

// v2:playability what a new Game's playAssist starts as. Null: the plain simulator. Only
// test/helpers/play-assist-on.cjs sets it, to run whole suites with the assists on.
Game.defaultPlayAssist = null;

module.exports = { Game, CLUB_FULL, clubKey, shotClubKey, launchFromBall };
