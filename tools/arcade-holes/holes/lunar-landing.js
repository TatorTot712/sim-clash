'use strict';
// Lunar Landing: a low-gravity crater course under a starfield.

const L = require('../lib');

const TEE = [0, 0];
const PIN = [-55, 230];
const LINE = [TEE, [30, 75], [25, 145], [-55, 230], PIN];

const tee = L.ellipse(0, 0, 10, 8, { n: 48 });
const fairway = L.capsule([[0, 20], [30, 75], [25, 145], [15, 190], [-55, 220]], [30, 34, 34, 28, 24]);
const green = L.blob(PIN[0], PIN[1], 19, 16, { wobble: 0.06, seed: 13, n: 64 });
const crater = L.ellipse(-45, 145, 57, 45, { n: 96 });
const bunkers = [
  L.blob(-38, 72, 7, 12, { wobble: 0.12, seed: 31 }),
  L.blob(18, 118, 8, 13, { wobble: 0.12, seed: 32 }),
  L.blob(-82, 194, 7, 9, { wobble: 0.1, seed: 33 }),
  L.blob(-27, 202, 7, 10, { wobble: 0.1, seed: 34 }),
];

function height(x, y) {
  let h = 2.4;
  const craterX = (x + 45) / 57;
  const craterY = (y - 145) / 45;
  const craterR = Math.sqrt(craterX * craterX + craterY * craterY);
  if (x < -5 && craterR < 1.12 && !L.pointInPoly(x, y, fairway)) {
    const rim = L.smoothstep(1.12, 0.76, craterR);
    const bowl = L.smoothstep(0.76, 0.08, craterR);
    h += 3.2 * rim;
    h -= 22 * bowl;
  }
  for (const b of bunkers) {
    const sd = L.signedDistance(x, y, b);
    if (sd > 0) h -= 0.8 * L.smoothstep(0, 3, sd);
  }
  return h;
}

const surfaces = [
  { kind: 'tee', poly: tee },
  { kind: 'fairway', poly: fairway },
  { kind: 'green', poly: green },
  { kind: 'rough', poly: crater },
  ...bunkers.map((poly) => ({ kind: 'bunker', poly })),
];

const P = (kind, x, y, heightM, rotDeg = 0) => L.prop(kind, x, y, { heightM, rotDeg });
const props = [
  P('lunar-lander-placeholder', -38, -18, 8, 0),
];
// Use models already shipped with the arcade package for lunar set pieces.
props.splice(0, 1,
  P('rock-spire', -52, 38, 12, 20),
  P('rock-spire', 56, 86, 15, 140),
  P('crystal', -80, 112, 6, 30),
  P('crystal', 70, 140, 7, 210),
  P('rock-spire', 62, 220, 13, 70),
  P('floodlight', -18, 18, 9, 10),
  P('floodlight', 18, 18, 9, 350),
  P('flag-banner', -12, 4, 5, 160),
  P('flag-banner', 12, 4, 5, 200),
  P('balloon', -90, 140, 18, 0),
  P('balloon', 92, 170, 20, 0),
  P('cloud', -140, 220, 34, 0),
);

const flight = L.flight(height, TEE, PIN, { speedMph: 72, vla: 28, spin: 6000 });
const gadgets = [
  flight.coins('lunar-coins', 18, Math.floor(flight.carryM) - 8, 8, { reach: 4 }),
  L.gadget('ring', 'lunar-boost', -45, 145, { z: 20, radius: 14, heading: 322, strength: 1.5 }),
  L.gadget('zone', 'lunar-drive-x2', 32, 190, { radius: 10, mult: 2 }),
];

module.exports = {
  id: 'lunar-landing',
  stage: {
    number: 13, role: 'match', order: 13,
    name: 'Lunar Landing', theme: 'moon',
    origin: { lat: 18.0, lon: 12.0 },
    baseM: 1737,
    wind: { min: 0, max: 2 },
    timeOfDay: 'night',
    blurb: 'A deep left crater forces the hero carry; the right fairway is the safe route.',
    difficulty: 3,
    freeBall: 'moonball',
  },
  extent: { minX: -115, minY: -50, maxX: 115, maxY: 290 },
  hole: {
    par: 4,
    name: 'Lunar Landing',
    line: LINE,
    lengthYd: 293,
    note: 'A short low-gravity par 4 with a huge, deep crater on the left. The right fairway is safe; the left green needs a hero carry.',
    greenNote: 'A small, almost level green beyond the crater, behind the final bunkers.',
    routes: [
      { id: 'safe', name: 'The Service Road', note: 'Stay right of the crater and work left for a longer approach.' },
      { id: 'risky', name: 'The Crater Line', note: 'Carry the deep crater to reach the far landing near the green.' },
      { id: 'rocket', name: 'Low Orbit', note: 'Launch over the left crater and reach the green in one.' },
    ],
  },
  surfaces,
  trees: [
    [-48, -22], [48, -18], [-72, 70], [72, 92],
    [-82, 178], [84, 202],
  ],
  woods: [],
  props,
  gadgets,
  obLine: L.rect(-115, -50, 115, 290),
  height,
  sea: false,
  probes: [
    { at: [30, 75], kind: 'fairway', what: 'the safe right landing' },
    { at: [25, 145], kind: 'fairway', what: 'the safe right fairway' },
    { at: [-45, 145], kind: 'rough', what: 'the deep left moon crater' },
    { at: [-55, 230], kind: 'green', what: 'the lunar green' },
    { at: [-38, 72], kind: 'bunker', what: 'the left crater sand' },
    { at: [18, 118], kind: 'bunker', what: 'the right crater sand' },
  ],
};
