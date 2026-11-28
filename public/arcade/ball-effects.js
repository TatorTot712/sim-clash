// v5:clarity What each power-up ball and trick does to YOUR shot, in one line, for every
// screen where a player chooses, is handed or inspects one (the dock, the ball bag, the
// chests, the stage intro, HOW TO PLAY).
//
// The lines are the server's (lib/ball-effects.js EFFECTS, checked there against the game's
// own simulation); the catalogue carries them as `effect` and `effectDist`. BALL_EFFECTS is
// the same table for a page whose server does not send them yet (an older server, a demo
// page): test/ball-effects.test.js holds the two copies together.
//
// Distances: a line never stores a unit. `{d}` in the text stands for a distance and
// `dist` holds its number for each system ({ yd, m }: the same simulated figure rounded to
// a friendly number in yards and in metres). effectLine writes it in the player's units
// (public/units.mjs getUnits(): 'yd' | 'metric').
import { getUnits } from '../units.mjs';

export const BALL_EFFECTS = Object.freeze({
  rocket: { effect: '2X TO 2.5X YOUR DRIVE. A SLICE GROWS TOO', dist: null },
  sticky: { effect: 'STOPS WHERE IT LANDS', dist: null },
  magnet: { effect: 'A ROLLING BALL DROPS IN FROM {d} AWAY', dist: { yd: 3, m: 2.5 } },
  windcutter: { effect: 'IGNORES ALL WIND, EVEN A GUST', dist: null },
  laser: { effect: 'TAKES 85% OFF YOUR SLICE OR HOOK', dist: null },
  moonball: { effect: 'FLIES 2X TO 3X HIGHER, ABOUT AS FAR', dist: null },
  bouncy: { effect: 'BOUNCES ON: UP TO 15% FARTHER', dist: null },
  fireball: { effect: 'FLIES A THIRD FARTHER, THEN A LONG ROLL', dist: null },
  ghost: { effect: 'FLIES THROUGH TREES AND WALLS', dist: null },
  skipper: { effect: 'SKIPS OFF WATER UP TO 5 TIMES, ABOUT {d} IN ALL', dist: { yd: 80, m: 70 } },
  yoyo: { effect: 'ROLLS STRAIGHT BACK UP TO {d}', dist: { yd: 20, m: 18 } },
  homing: { effect: 'STEERS BACK TO YOUR AIM: 75% TO 95% STRAIGHTER', dist: null },
  titan: { effect: '25% TO 45% FARTHER AND IT CANNOT CURVE', dist: null },
  feather: { effect: 'FLOATS: 15% TO 50% MORE CARRY, THEN STOPS DEAD', dist: null },
  gold: { effect: 'DOUBLE POINTS AND COINS. FLIES LIKE A NORMAL BALL', dist: null },
  gust: { effect: 'BLOWS THEIR NEXT SHOT UP TO {d} SIDEWAYS', dist: { yd: 50, m: 45 } },
  'tiny-cup': { effect: 'THEIR CUP IS 4X SMALLER FOR ONE SHOT', dist: null },
  fog: { effect: 'HIDES THEIR DISTANCES FOR ONE SHOT', dist: null },
});

// The same tricks as the player they are cast on reads them (the warning chip).
export const CURSED = Object.freeze({
  gust: 'A CROSSWIND BLOWS THIS SHOT UP TO {d} SIDEWAYS',
  'tiny-cup': 'YOUR CUP IS 4X SMALLER THIS SHOT',
  fog: 'YOUR DISTANCES ARE HIDDEN THIS SHOT',
});

// a distance of a line in words: "20 YARDS" / "18 METRES"
export function distanceWords(dist, units = getUnits()) {
  if (!dist) return '';
  const metric = units === 'metric';
  const n = metric ? dist.m : dist.yd;
  return Number.isFinite(n) ? `${n} ${metric ? 'METRES' : 'YARDS'}` : '';
}

// The line's text and distance for a catalogue entry (or an id): the server's when the
// entry carries one, else this file's.
export function effectParts(pu) {
  const id = pu && typeof pu === 'object' ? pu.id : pu;
  const own = BALL_EFFECTS[String(id)] || null;
  if (pu && typeof pu === 'object' && typeof pu.effect === 'string' && pu.effect) {
    const d = pu.effectDist;
    return { text: pu.effect, dist: d && Number.isFinite(d.yd) && Number.isFinite(d.m) ? { yd: d.yd, m: d.m } : null };
  }
  return own ? { text: own.effect, dist: own.dist } : { text: '', dist: null };
}

// (no number for it: a few of the player's own units, never yards to a metric player)
const fill = (text, dist, units) => (text.includes('{d}') ? text.replace('{d}', distanceWords(dist, units) || (units === 'metric' ? 'A FEW METRES' : 'A FEW YARDS')) : text);

/** What a ball or trick does, in one line, in the player's units ('' for an unknown one). */
export function effectLine(pu, units = getUnits()) {
  const { text, dist } = effectParts(pu);
  return text ? fill(text, dist, units) : '';
}

/** A trick's line for the player it was cast on ('' for anything that is not a trick). */
export function cursedLine(id, units = getUnits()) {
  const text = CURSED[String(id)];
  return text ? fill(text, (BALL_EFFECTS[String(id)] || {}).dist, units) : '';
}
