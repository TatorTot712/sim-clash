// v5:clarity What the aim readout says, as numbers. Pure (no DOM, no three): unit-tested in
// test/aim-readout.test.mjs, drawn by aim-map.js and written by lineup.js.
//
// How aiming works in this game: the swing is real, so the game only ever takes a DIRECTION
// from the player (the aim offset, degrees left or right of the flag: POST /api/aim). The
// distance is the swing's. What a player can also do is put a MARK on the aim line, as far
// out as they like, and read how far away it is: a target they are choosing, never a power
// setting and never limited by the club in hand. The mark lives on this screen only.
//
//   markFromPoint(ball, baseAimDeg, point, limitDeg)   a click on the map -> { offsetDeg, distM }
//   markPoint(ball, baseAimDeg, offsetDeg, distM)      where the mark sits -> { x, y }
//   stepMark(distM, steps, opts)                       nearer or farther by 5 yd steps
//   aimReadout({...})                                  -> { pinYd, mark, club, gadgets }
//   gadgetLabel(g)                                     'BOOST RING', '150 MPH WALL', ...
//   followAuto(memo, {...})                            may the lineup follow AUTO once more?
//   freeDropKey(game)                                  the dead lie whose free drop is taken by itself
//
// Sim coordinates: metres, x east, y north. Headings: degrees clockwise from north.
// Every distance leaves here in yards (or feet), as the game keeps them; the screens write
// them through units.mjs.

export const YD = 0.9144;
export const FT = 0.3048;
const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const MARK = Object.freeze({
  minM: 5,            // nearer than this is the ball itself
  maxM: 700,          // farther than any stage is long
  stepYd: 5,          // one press of the keys moves it this far
  riseMinYd: 2,       // a height difference under this is not worth a second number
  playsMaxShare: 0.2, // "plays like" is said only while the height is under this share of the distance
  clubNoteYd: 15,     // the club in hand is mentioned when the mark is this far past or short of it
  gadgetNearM: 6,     // a gadget this close to the aim line (beyond its own size) is "on your line"
  gadgetMax: 3,
});

// A point on the map as an aim: the direction to it (snapped to stepDeg, held inside
// +/- limitDeg of the base line, as the aim itself is) and how far out it is.
export function markFromPoint(ball, baseAimDeg, point, limitDeg = 30, stepDeg = 0.5) {
  const dx = point.x - ball.x, dy = point.y - ball.y;
  const distM = Math.hypot(dx, dy);
  if (!(distM > 0)) return null;
  let turn = Math.atan2(dx, dy) / DEG - baseAimDeg;
  turn = ((turn + 540) % 360) - 180;
  const offsetDeg = clamp(Math.round(turn / stepDeg) * stepDeg, -limitDeg, limitDeg);
  return { offsetDeg, distM: clamp(distM, MARK.minM, MARK.maxM) };
}

// Where the mark is: distM out along the aim line.
export function markPoint(ball, baseAimDeg, offsetDeg, distM) {
  const a = (baseAimDeg + offsetDeg) * DEG;
  return { x: ball.x + Math.sin(a) * distM, y: ball.y + Math.cos(a) * distM };
}

// The mark moved by the keys: `steps` of MARK.stepYd (+ farther, - nearer), on whole steps.
export function stepMark(distM, steps, { stepYd = MARK.stepYd } = {}) {
  const yd = Math.round(distM / YD / stepYd) * stepYd + steps * stepYd;
  return clamp(yd * YD, MARK.minM, MARK.maxM);
}

const BREAK_WORDS = Object.freeze({ wall: 'WALL', crate: 'CRATES', 'ice-wall': 'ICE WALL', snowman: 'SNOWMAN', pinata: 'PINATA' });
const KIND_WORDS = Object.freeze({
  ring: 'BOOST RING', pad: 'BOUNCE PAD', strip: 'SPEED STRIP', fan: 'WIND TUNNEL', geyser: 'GEYSER', bumper: 'BUMPER',
  rail: 'RAIL', backboard: 'BACKBOARD', funnel: 'FUNNEL', ice: 'ICE', mud: 'MUD', warp: 'WARP PIPE', coins: 'COINS', zone: 'MULTIPLIER',
});

// A gadget by name, as the readout calls it: { name, mph } (mph: the ball speed a
// breakable asks for, kept apart from the words so a screen writes it in its own units).
export function gadgetLabel(g) {
  if (!g || !g.kind) return null;
  if (g.kind === 'breakable') return { name: BREAK_WORDS[g.style] || 'WALL', mph: Number.isFinite(g.breakMph) ? Math.round(g.breakMph) : null };
  if (g.kind === 'zone') return { name: Number.isFinite(g.mult) ? `X${g.mult} ZONE` : KIND_WORDS.zone, mph: null };
  if (g.kind === 'warp') return { name: g.style === 'cannon' ? 'CANNON' : KIND_WORDS.warp, mph: null };
  return KIND_WORDS[g.kind] ? { name: KIND_WORDS[g.kind], mph: null } : null;
}

// How far a gadget reaches from its middle, across the ground (m).
function gadgetReach(g) {
  if (Number.isFinite(g.radius)) return g.radius;
  if (Array.isArray(g.size)) return Math.max(g.size[0] || 0, g.kind === 'strip' || g.kind === 'fan' ? g.size[1] || 0 : 0) / 2;
  return 3;
}

// The gadgets the aim line passes through or near, nearest first:
// [{ id, kind, name, mph, yd (along the line), sideYd (+ right of it), on (the line crosses it) }].
// Not limited by the club in hand: the line is read as far as maxM.
export function gadgetsOnLine(gadgets, ball, aimDeg, { nearM = MARK.gadgetNearM, maxM = MARK.maxM, max = MARK.gadgetMax } = {}) {
  const out = [];
  if (!ball || !Number.isFinite(aimDeg)) return out;
  const fx = Math.sin(aimDeg * DEG), fy = Math.cos(aimDeg * DEG);
  for (const g of Array.isArray(gadgets) ? gadgets : []) {
    // (a coin trail is drawn on the map and changes nothing about the shot: not listed)
    if (!g || g.kind === 'warp-exit' || g.kind === 'coins' || !Number.isFinite(g.x) || !Number.isFinite(g.y)) continue;
    const label = gadgetLabel(g);
    if (!label) continue;
    const best = { along: (g.x - ball.x) * fx + (g.y - ball.y) * fy, side: (g.x - ball.x) * fy - (g.y - ball.y) * fx };
    const reach = gadgetReach(g);
    if (best.along < 2 || best.along > maxM || Math.abs(best.side) > reach + nearM) continue;
    out.push({ id: g.id, kind: g.kind, name: label.name, mph: label.mph, yd: Math.round(best.along / YD), sideYd: Math.round(best.side / YD), on: Math.abs(best.side) <= reach });
  }
  return out.sort((p, q) => p.yd - q.yd).slice(0, max);
}

/**
 * The readout for one lie and aim.
 * @param {object} o.ball        { x, y }
 * @param {number[]} o.pin       [x, y]
 * @param {number} o.baseAimDeg  the line to the flag
 * @param {number} o.offsetDeg   the aim, degrees right of it
 * @param {number|null} o.markM  how far out the player put the mark (m), or null: no mark
 * @param {function|null} o.hAt  (x, y) -> ground height (m), or null (then no "plays")
 * @param {object|null} o.club   the club in hand as information: { name, totalYd } (its usual
 *                               distance from this lie today), or null
 * @param {Array} o.gadgets      the stage's gadgets (geo.gadgets)
 * @returns {{ pinYd, mark, club, gadgets }}
 *   pinYd   to the hole, always there
 *   mark    null, or { x, y, yd, riseFt, playsYd (null when the height hardly differs) }
 *   club    null, or { name, totalYd, gapYd (mark - club, + the mark is farther), note:
 *           'beyond' | 'short' | null }: said only, never a limit on the mark
 *   gadgets gadgetsOnLine for this aim
 */
export function aimReadout({ ball, pin, baseAimDeg, offsetDeg = 0, markM = null, hAt = null, club = null, gadgets = [] } = {}) {
  if (!ball || !pin) return null;
  const pinYd = Math.hypot(pin[0] - ball.x, pin[1] - ball.y) / YD;
  let mark = null;
  if (Number.isFinite(markM) && markM > 0) {
    const p = markPoint(ball, baseAimDeg, offsetDeg, markM);
    const yd = markM / YD;
    let riseFt = null, playsYd = null;
    if (typeof hAt === 'function') {
      const rise = hAt(p.x, p.y) - hAt(ball.x, ball.y);
      if (Number.isFinite(rise)) {
        riseFt = rise / FT;
        // as the shot card's PLAYS LIKE does for the pin: a yard of height is a yard of carry.
        // Only on ground that rises or falls gently: over a gorge or under a cliff (more than
        // a fifth of the distance in height) that rule says nothing true, and the height is
        // given as it is instead (riseFt).
        const riseYd = rise / YD;
        if (Math.abs(riseYd) >= MARK.riseMinYd && Math.abs(riseYd) <= MARK.playsMaxShare * yd) playsYd = Math.max(1, yd + riseYd);
      }
    }
    mark = { x: p.x, y: p.y, yd, riseFt, playsYd };
  }
  let clubInfo = null;
  if (club && Number.isFinite(club.totalYd) && club.totalYd > 0) {
    const gapYd = mark ? (mark.playsYd ?? mark.yd) - club.totalYd : null;
    clubInfo = {
      name: club.name || '', totalYd: club.totalYd, gapYd,
      note: gapYd == null ? null : gapYd > MARK.clubNoteYd ? 'beyond' : gapYd < -MARK.clubNoteYd ? 'short' : null,
    };
  }
  return { pinYd, mark, club: clubInfo, gadgets: gadgetsOnLine(gadgets, ball, baseAimDeg + offsetDeg) };
}

// ---------------------------------------------------------------- following AUTO
// At a new lie the lineup aims a full shot where AUTO does and predicts again. AUTO's answer
// from its own aim is the same aim (lib/predict.js: the spot and the aim are the lie's and the
// club's), so that settles in one step. Should an answer ever keep moving all the same (an
// older server, two screens with two clubs), the line must not swing for ever: one lie and
// one club are followed FOLLOW.max times at most, then the aim stays where it is.
export const FOLLOW = Object.freeze({ max: 3, deadbandDeg: 0.3 });

/**
 * @param {object|null} memo  what the last call returned as `memo`
 * @param {string} o.key      the lie and the club ("course|hole|x,y|club")
 * @param {number} o.aim      the aim in effect (deg)
 * @param {number} o.autoDeg  where AUTO says to aim (deg)
 * @returns {{ aim: number|null, memo: object, gaveUp: boolean }}  aim: re-aim there, or null
 */
export function followAuto(memo, { key, aim, autoDeg }) {
  const m = memo && memo.key === key ? memo : { key, n: 0 };
  if (!Number.isFinite(autoDeg) || !Number.isFinite(aim) || Math.abs(autoDeg - aim) < FOLLOW.deadbandDeg) return { aim: null, memo: m, gaveUp: false };
  if (m.n >= FOLLOW.max) return { aim: null, memo: m, gaveUp: true };
  return { aim: autoDeg, memo: { key, n: m.n + 1 }, gaveUp: false };
}

// ---------------------------------------------------------------- the free drop
// A ball in rocks or on a bank no swing gets out of (lib/playability.js: a DEAD lie) is
// offered a FREE DROP on the hole's line, shown as a green spot. The players are at the mat,
// not at the keyboard: that drop is taken by itself. The key names the lie it is taken for
// (once: taken back, it is not taken again), or null when there is no free drop to take.
export function freeDropKey(game) {
  const g = game;
  if (!g || !g.loaded || !g.canDrop || !g.rescue || !g.drop || g.drop.free !== true || g.holed || g.over || g.practice) return null;
  if (!g.ball || !Number.isFinite(g.ball.x) || !Number.isFinite(g.ball.y)) return null;
  return `${g.courseName || ''}|${g.hole}|${g.strokes}|${g.ball.x.toFixed(2)},${g.ball.y.toFixed(2)}`;
}
