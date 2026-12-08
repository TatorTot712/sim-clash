'use strict';
// Times Square Dash: a drivable city par 4 through a neon-lit Broadway canyon.
// The tee is on a low hotel roof; the fairway follows Broadway into the pedestrian
// plaza, with the green at the heart of the intersection.

const L = require('../lib');

const TEE = [0, 0];
const PIN = [-12, 206];
const LINE = [TEE, [7, 65], [12, 133], PIN];
const GREEN = [-12, 206];
const TEE_H = 20;
const GREEN_H = 4;

const tee = L.rect(-8, -6, 8, 6);
const fairway = L.capsule([[0, 12], [7, 65], [12, 133], [-12, 206]], [34, 42, 40, 35]);
const green = L.blob(GREEN[0], GREEN[1], 25, 21, { wobble: 0.04, seed: 1406, n: 72 });
const greenApron = L.offsetPolygon(green, 6);
const plaza = L.rect(-72, 152, 52, 254);
const roll = L.fbm({ seed: 1407, scaleM: 70, octaves: 2 });
const greenPlane = L.plane(GREEN_H, GREEN, 0.004, -0.003);

function height(x, y) {
  let h = 4 + TEE_H * (1 - L.smoothstep(-20, 145, y)) + 0.18 * roll(x, y);
  const streetEdge = Math.abs(x) - 38;
  h += 0.35 * L.smoothstep(0, 3, streetEdge);
  const onPlaza = L.plateauWeight(x, y, plaza, 8);
  if (onPlaza) h = L.lerp(h, 4.2, onPlaza);
  const onApron = L.plateauWeight(x, y, greenApron, 12);
  if (onApron) h = L.lerp(h, greenPlane(x, y), onApron);
  return h;
}

const surfaces = [
  { kind: 'tee', poly: tee },
  { kind: 'fairway', poly: fairway },
  { kind: 'green', poly: green },
];

const P = (kind, x, y, heightM, rotDeg = 0) => L.prop(kind, x, y, { heightM, rotDeg });
const face = (kind, x, y, heightM, target = [0, 130]) => P(kind, x, y, heightM, L.facing(x, y, target[0], target[1]));
const props = [];

// The towers rise in tiers around the narrow street canyon and the bright square.
for (const [x, firstY, step, low, high] of [
  [-126, -45, 58, 58, 105], [-174, -20, 84, 105, 190],
  [126, -25, 62, 62, 115], [174, -55, 88, 110, 205],
]) {
  for (let y = firstY; y <= 290; y += step) {
    const block = Math.round((y - firstY) / step);
    props.push(P('skyscraper', x + ((block % 3) - 1) * 4, y,
      Math.round(low + (((block * 7) % 11) / 10) * (high - low)), (block * 30) % 90));
  }
}

// Huge generic LED boards face Broadway; no real-world brand artwork is used.
for (const [x, y, h] of [
  [-122, 40, 24], [122, 58, 22], [-126, 103, 28], [126, 115, 26],
  [-126, 157, 30], [126, 168, 29], [-134, 207, 27], [134, 215, 25],
]) props.push(face('billboard', x, y, h));
for (const [x, y, h] of [[-116, 78, 13], [116, 92, 14], [-118, 142, 15], [118, 190, 14], [-120, 233, 12]]) {
  props.push(face('neon-sign', x, y, h));
}
props.push(
  face('jumbotron', -140, 174, 24), face('jumbotron', 140, 190, 23),
  face('grandstand', -118, 244, 10), face('grandstand', 118, 250, 10),
  P('floodlight', -116, 124, 19, 90), P('floodlight', 116, 132, 19, 270),
  P('floodlight', -120, 222, 16, 90), P('floodlight', 120, 228, 16, 270),
  P('crowd', -116, 184, 3.2, 90), P('crowd', 116, 194, 3.2, 270),
  P('crowd', -116, 238, 3, 90), P('crowd', 116, 242, 3, 270),
  P('neon-sign', 0, -25, 10, L.facing(0, -25, 0, 50)),
  P('flag-banner', -18, 3, 7, 20), P('flag-banner', 18, 3, 7, 340),
  P('torch', -13, -13, 3), P('torch', 13, -13, 3),
);

const avenueHeading = L.bearing([54, -90], [54, 280]);
const gadgets = [
  L.gadget('strip', 'broadway-boost', 7, 86, { size: [24, 42], heading: avenueHeading, strength: 4, maxMps: 12 }),
  L.gadget('zone', 'square-x2', -6, 167, { radius: 13, mult: 2 }),
  L.gadget('zone', 'crosswalk-x3', 12, 128, { radius: 9, mult: 3 }),
];

module.exports = {
  id: 'times-square-dash',
  stage: {
    number: 14, role: 'match', order: 14,
    name: 'Times Square Dash', theme: 'neon',
    origin: { lat: 40.758, lon: -73.9855 },
    conditions: 'calm',
    wind: { min: 0, max: 5 },
    timeOfDay: 'night',
    blurb: 'A drivable par 4 down Broadway into the bright heart of Times Square.',
    difficulty: 2,
  },
  extent: { minX: -220, minY: -110, maxX: 220, maxY: 320 },
  hole: {
    par: 4,
    name: 'Times Square Dash',
    line: LINE,
    lengthYd: 231,
    note: 'A short, drivable par 4 from a hotel rooftop down Broadway to the plaza. The avenue is wide; the square is tight.',
    greenNote: 'The cup sits in the middle of the neon-lit pedestrian plaza.',
    routes: [
      { id: 'safe', name: 'The Broadway Run', note: 'Follow the wide avenue and take an iron into the plaza.' },
      { id: 'risky', name: 'The Crosswalk', note: 'Drive straight at the square for a chance to reach the green.' },
      { id: 'rocket', name: 'The Marquee Line', note: 'Fly over the intersection and land beside the flag.' },
    ],
  },
  surfaces,
  trees: [[-112, 24], [112, 20], [-112, 90], [112, 110], [-112, 240], [112, 260]],
  woods: [],
  props,
  gadgets,
  obLine: L.rect(-90, -60, 90, 300),
  height,
};
