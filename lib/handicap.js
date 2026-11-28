'use strict';
// v5:rival Swing help: the part of a player's handicap (lib/match.js HELP_LEVELS, the
// `swing` lever) that changes the launch of that player's own ball, so somebody who barely
// gets the ball going can share a match with a golfer. Pure: no I/O, no state.
//
// Three things, each one visible on the shot card as a tag (HELP +35%):
//
//   boost      more ball speed. Not a flat multiplier: it is whole for a slow ball (up to
//              FADE_FROM_MPH) and fades to nothing by FADE_TO_MPH, so the one swing a
//              beginner really catches is not thrown 300 yards, and a faster swing still
//              always goes farther than a slower one (the played speed never falls as the
//              real speed rises: see boostAt).
//   lift       a floor under the launch angle. A topped ball leaves fast and low: more
//              speed only makes it run into the ground sooner, so for somebody topping it
//              the angle matters more than the speed. A ball raised to the floor is given
//              enough backspin to fly.
//   straight   launch direction and spin axis pulled toward the aim line by a share.
//
// The boost and the lift are for full swings: they fade in between NEAR_YD and FAR_YD from
// the pin, so a chip is the chip that was hit (help that flies the green is no help). A
// putt gets nothing here (a helped player's putting level is the putting lever). A ball
// slower than TAP_MPH off the mat is a tap or a stray ball, not a swing: nothing.
//
// The numbers are a judgement, not data: nobody has played with them yet.

const SWING_HELP = Object.freeze([
  Object.freeze({ level: 0, boost: 0, straight: 0, floorDeg: 0 }),
  Object.freeze({ level: 1, boost: 0.20, straight: 0.30, floorDeg: 8 }),
  Object.freeze({ level: 2, boost: 0.35, straight: 0.50, floorDeg: 10 }),
  Object.freeze({ level: 3, boost: 0.50, straight: 0.70, floorDeg: 12 }),
]);
const TAP_MPH = 20;          // slower than this: not a swing
const FADE_FROM_MPH = 60;    // the boost is whole up to this ball speed ...
const FADE_TO_MPH = 160;     // ... and gone by this one
const NEAR_YD = 60;          // inside this distance from the pin: no boost, no lift
const FAR_YD = 120;          // beyond this one: all of both
const FLOOR_SPIN = 2500;     // rpm of backspin a lifted ball has at least

const clamp01 = (v) => Math.max(0, Math.min(1, v));

// The swing help of a level (0 to 3; anything else: none), or the levers themselves
// ({ boost, straight, floorDeg }, clamped).
function swingHelp(level) {
  if (level && typeof level === 'object') {
    const boost = Math.max(0, Math.min(0.5, +level.boost || 0));
    const straight = Math.max(0, Math.min(0.9, +level.straight || 0));
    const floorDeg = Math.max(0, Math.min(15, +level.floorDeg || 0));
    const same = SWING_HELP.find((s) => s.boost === boost && s.straight === straight && s.floorDeg === floorDeg);
    return same || { level: null, boost, straight, floorDeg };
  }
  const n = Math.floor(+level);
  return SWING_HELP[Number.isFinite(n) && n >= 0 && n < SWING_HELP.length ? n : 0];
}

// The share of ball speed added to a ball that left at `speedMph` (0 .. boost). With a
// boost of 0.5 or less the played speed, speed * (1 + boostAt), rises with the real speed
// all the way (its slope at FADE_TO_MPH is 1 - 1.6 * boost, 0.2 at the most help).
function boostAt(speedMph, boost) {
  if (!(boost > 0) || !(speedMph > 0)) return 0;
  return boost * clamp01((FADE_TO_MPH - speedMph) / (FADE_TO_MPH - FADE_FROM_MPH));
}

// How much of the boost and the lift a shot from `distYd` gets (0 .. 1; unknown: all of it).
function reachShare(distYd) {
  if (!Number.isFinite(distYd)) return 1;
  return clamp01((distYd - NEAR_YD) / (FAR_YD - NEAR_YD));
}

/**
 * A launch with a player's swing help applied.
 * @param {object} launch  { speedMph, vla, hla, totalSpin, spinAxis } (the monitor's, validated)
 * @param {number|object} help  a level 0 to 3, or the levers
 * @param {object} ctx     { putt: the stroke is a putt, distYd: yards to the pin }
 * @returns {{ launch, applied }} applied: null when nothing changed, else
 *   { level, boostPct, liftDeg, straightPct, tag } (whole numbers; tag: the shot card's words)
 */
function applySwingHelp(launch, help, { putt = false, distYd = null } = {}) {
  const h = swingHelp(help);
  if (!launch || putt || !(launch.speedMph >= TAP_MPH) || !(h.boost > 0 || h.straight > 0 || h.floorDeg > 0)) return { launch, applied: null };
  const reach = reachShare(distYd);
  const add = boostAt(launch.speedMph, h.boost) * reach;
  let vla = launch.vla, totalSpin = launch.totalSpin;
  if (h.floorDeg > 0 && reach > 0 && vla < h.floorDeg) {
    vla += (h.floorDeg - vla) * reach;
    totalSpin = Math.max(totalSpin, FLOOR_SPIN * reach);
  }
  const keep = 1 - h.straight;
  const out = {
    ...launch,
    speedMph: launch.speedMph * (1 + add),
    vla, totalSpin,
    hla: launch.hla * keep,
    spinAxis: launch.spinAxis * keep,
  };
  // (any boost at all is applied and shown, as 1 % at the least: dropping the last fraction
  // of one would make a 159 mph ball play shorter than a 158 mph one)
  const boostPct = add > 0 ? Math.max(1, Math.round(add * 100)) : 0;
  const liftDeg = Math.round((vla - launch.vla) * 10) / 10;
  const bent = Math.abs(launch.hla) >= 0.05 || Math.abs(launch.spinAxis) >= 0.05;
  const straightPct = h.straight > 0 && bent ? Math.round(h.straight * 100) : 0;
  if (!boostPct && !(liftDeg > 0) && !straightPct) return { launch, applied: null };
  const tag = ['HELP', boostPct ? `+${boostPct}%` : null].filter(Boolean).join(' ')
    + (liftDeg > 0 ? ' · LIFTED' : '') + (!boostPct && !(liftDeg > 0) ? ' · STRAIGHTER' : '');
  return { launch: out, applied: { level: h.level, boostPct, liftDeg: liftDeg > 0 ? liftDeg : 0, straightPct, tag } };
}

// A helped shot does not count for anything that is about raw distance (the longest drive
// of a match, the carry challenges, the ABSOLUTE BOMB callout): its length was not the
// swing's own. Straightening alone does not take a shot out (every arcade shot is
// straightened by the bay's own assist already).
const lengthHelped = (applied) => Boolean(applied && (applied.boostPct > 0 || applied.liftDeg > 0));

module.exports = {
  SWING_HELP, TAP_MPH, FADE_FROM_MPH, FADE_TO_MPH, NEAR_YD, FAR_YD, FLOOR_SPIN,
  swingHelp, boostAt, reachShare, applySwingHelp, lengthHelped,
};
