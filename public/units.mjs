// v5:units Distances and speeds as the player reads them: yards, feet and mph (the default),
// or metres and km/h (SETTINGS > UNITS, lib/settings.js `units`: 'yd' | 'metric').
//
// Only the text changes. Every number in the game stays in the unit it always had (yards,
// feet, mph: the state, the records, the thresholds, the API); a screen hands its number to
// one of these functions at the moment it writes it. With the default, each function gives
// back exactly what the screens wrote before this file existed: the converters return
// their argument untouched and the unit words are the old literals.
//
// No DOM, no imports: loaded by the browser and by node (the tests; lib/ through require).
//
//   setUnits(u) / getUnits() / isMetric() / onUnits(fn)   the setting, live
//
//   yd(v, d = 0)   a long distance kept in yards -> the number to show (yards: v itself;
//                  metric: metres rounded to d decimals)
//   ft(v, d = 1)   a short distance or a height kept in feet -> feet (v itself) or metres
//   mph(v, d = 0)  a speed kept in mph -> mph (v itself) or km/h
//   ydWord(up) ftWord(up) mphWord(up) inWord(up)   'yd' | 'm', 'ft' | 'm', 'mph' | 'km/h',
//                  'in' | 'cm' (up: in capitals); yShort() 'y' | 'm' for a glued-on unit ("150y")
//
//   yards(v, { up })      "164 yd"      / "150 m"
//   feet(v, { up })       "23 ft"       / "7.0 m"        a short distance in whole feet
//   feetN(v)              "23"          / "7.0"          (the number alone)
//   near(v, { up, fine }) "8 in" "6.8 ft" "132 ft" / "20 cm" "2.08 m" "40.4 m"   how close a
//                         ball finished (fine: the tenths a duel is decided by)
//   toGo(ydLeft, { up })  "24 ft" "164 yd" / "7.3 m" "150 m"   what is left to the hole
//   height(v, { up })     "96 ft"       / "29 m"
//   speed(v, { up })      "152 mph"     / "245 km/h"     (ball speed and wind alike)
//   text(s)               a sentence the server wrote ("Chipped in from 42 yd", "INSIDE 40 FT",
//                         "A 25 mph crosswind", "Carry a drive 200 yards") with its distances
//                         and speeds rewritten; untouched in yards
//
// Every function takes the unit system as a last argument too (`u`), for the tests and for a
// caller that must not follow the setting.

export const YD_M = 0.9144;
export const FT_M = 0.3048;
export const MPH_KMH = 1.609344;
export const UNIT_SYSTEMS = Object.freeze(['yd', 'metric']);

let current = 'yd';
const listeners = new Set();

const norm = (u) => (u === 'metric' ? 'metric' : 'yd');
export const getUnits = () => current;
export const isMetric = (u = current) => u === 'metric';
/** Set the system ('yd' | 'metric'; anything else is yards). True when it changed. */
export function setUnits(u) {
  const next = norm(u);
  if (next === current) return false;
  current = next;
  for (const fn of [...listeners]) { try { fn(current); } catch (_) { /* one screen's redraw never stops the others */ } }
  return true;
}
/** Call fn(units) whenever the setting changes. Returns the function that stops it. */
export function onUnits(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const round = (v, d) => { const k = 10 ** d; return Math.round(v * k) / k; };

// ---- numbers: untouched in yards, converted and rounded in metric
export const yd = (v, d = 0, u = current) => (u === 'metric' ? round(v * YD_M, d) : v);
export const ft = (v, d = 1, u = current) => (u === 'metric' ? round(v * FT_M, d) : v);
export const mph = (v, d = 0, u = current) => (u === 'metric' ? round(v * MPH_KMH, d) : v);

// ---- unit words
export const yShort = (u = current) => (u === 'metric' ? 'm' : 'y');   // "150y" / "137m": a number with its unit glued on
export const ydWord = (up = false, u = current) => (u === 'metric' ? (up ? 'M' : 'm') : (up ? 'YD' : 'yd'));
export const ftWord = (up = false, u = current) => (u === 'metric' ? (up ? 'M' : 'm') : (up ? 'FT' : 'ft'));
export const mphWord = (up = false, u = current) => (u === 'metric' ? (up ? 'KM/H' : 'km/h') : (up ? 'MPH' : 'mph'));
export const inWord = (up = false, u = current) => (u === 'metric' ? (up ? 'CM' : 'cm') : (up ? 'IN' : 'in'));

// metres with the decimals a short distance needs: 7.0, 18.3, 104
const metres1 = (m) => (m < 100 ? m.toFixed(1) : String(Math.round(m)));

// ---- ready-made text
export const yards = (v, { up = false } = {}, u = current) => `${Math.round(yd(v, 0, u))} ${ydWord(up, u)}`;
export const feetN = (v, u = current) => (u === 'metric' ? metres1(v * FT_M) : String(Math.round(v)));
export const feet = (v, { up = false } = {}, u = current) => `${feetN(v, u)} ${ftWord(up, u)}`;
export const height = (v, { up = false } = {}, u = current) => `${Math.round(u === 'metric' ? v * FT_M : v)} ${ftWord(up, u)}`;
export const speed = (v, { up = false } = {}, u = current) => `${Math.round(mph(v, 0, u))} ${mphWord(up, u)}`;

/**
 * How close a ball finished, from feet. Yards: inches under a foot, then feet (fine: always
 * one decimal up to 100 ft; else one decimal under 10 ft with no trailing zero, whole feet
 * after). Metric: centimetres under a metre, then metres (fine: to the centimetre under
 * 10 m, so two balls a tenth of a foot apart still read apart).
 */
export function near(v, { up = false, fine = false } = {}, u = current) {
  if (u === 'metric') {
    const m = v * FT_M;
    if (m < 1) return `${Math.max(1, Math.round(m * 100))} ${inWord(up, u)}`;
    return `${fine && m < 10 ? m.toFixed(2) : metres1(m)} ${ftWord(up, u)}`;
  }
  if (v < 1) return `${Math.max(1, Math.round(v * 12))} ${inWord(up, u)}`;
  if (fine) return `${v < 100 ? (Math.round(v * 10) / 10).toFixed(1) : Math.round(v)} ${ftWord(up, u)}`;
  return `${v < 10 ? Math.round(v * 10) / 10 : Math.round(v)} ${ftWord(up, u)}`;
}

/** What is left to the hole, from yards: a short distance inside 30 yd, else a long one. */
export function toGo(ydLeft, { up = false } = {}, u = current) {
  if (ydLeft < 30) {
    return u === 'metric'
      ? `${Math.max(0.1, ydLeft * YD_M).toFixed(1)} ${ftWord(up, u)}`
      : `${Math.max(1, Math.round(ydLeft * 3))} ${ftWord(up, u)}`;
  }
  return yards(ydLeft, { up }, u);
}

// ---- sentences written elsewhere (the server's commentary, score reasons, challenges)
const NUM = '\\d[\\d,]*(?:\\.\\d+)?';
// "12 in" is inches only where a distance ends ("8 in from the pin", "8 IN"), never "3 IN A ROW"
const UNIT = '(yards?|yds?|feet|foot|ft|mph|in(?=\\s+(?:from|away|off|short|past)\\b|\\s*[.,!)]|\\s*$))';
// A range ("12 to 18 mph", "163–198 yd", "12-18 MPH") converts both ends. A hyphen is a range
// only between two numbers: "-5 yd" (a minus) has no number before it, and "12-footer" has
// no unit after it, so neither is touched.
const DIST_RE = new RegExp(`(?:(?<![\\w.])(${NUM})(\\s*(?:to|–|-)\\s*))?(${NUM})(\\s*)${UNIT}(?![\\w/])(\\s+high\\b)?`, 'gi');
const TO_GO_RE = new RegExp(`(${NUM}\\s*yds?,\\s+)(${NUM})(\\s+to go\\b)`, 'gi');
const isUp = (w) => w === w.toUpperCase();
const cased = (w, lower) => (isUp(w) ? lower.toUpperCase() : /^[A-Z]/.test(w) ? lower[0].toUpperCase() + lower.slice(1) : lower);
const toNum = (s) => Number(String(s).replace(/,/g, ''));
const grouped = (n, like) => (/,/.test(like) ? Math.round(n).toLocaleString('en-US') : String(Math.round(n)));

function convertOne(numText, word, high) {
  const w = word.toLowerCase(), n = toNum(numText);
  if (w === 'mph') return [String(Math.round(n * MPH_KMH)), cased(word, 'km/h')];
  if (w === 'in') return [String(Math.max(1, Math.round(n * 2.54))), cased(word, 'cm')];
  if (w === 'ft' || w === 'feet' || w === 'foot') {
    const m = n * FT_M;
    const out = high ? String(Math.round(m)) : metres1(m);
    return [out, w === 'ft' ? cased(word, 'm') : cased(word, out === '1' ? 'metre' : 'metres')];
  }
  const m = n * YD_M;   // yd, yds, yard, yards
  return [grouped(m, numText), w === 'yd' || w === 'yds' ? cased(word, 'm') : cased(word, Math.round(m) === 1 ? 'metre' : 'metres')];
}

/** A sentence with its distances and speeds in the player's units. Yards: the sentence itself. */
export function text(s, u = current) {
  if (u !== 'metric' || s == null) return s;
  // "drives 262 yd, 96 to go": the second number is yards too, with its unit left unsaid
  const said = String(s).replace(TO_GO_RE, (all, pre, n, post) => `${pre}${Math.round(toNum(n) * YD_M)}${post}`);
  return said.replace(DIST_RE, (all, lo, sep, num, gap, word, high) => {
    const [n, unit] = convertOne(num, word, !!high);
    const first = lo != null ? `${convertOne(lo, word, !!high)[0]}${sep}` : '';
    return `${first}${n}${gap}${unit}${high || ''}`;
  });
}
