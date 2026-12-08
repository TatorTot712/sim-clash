'use strict';
// Lunar Landing: a rover moves along the crater rim, a searchlight sweeps the green,
// an airship circles overhead, flags answer the wind, and the night gives moving stars.
module.exports = [
  { kind: 'searchlight', x: -72, y: 210, lift: 32, lengthM: 280, periodS: 14 },
  { kind: 'airship', x: 0, y: 145, r: 125, lift: 90, speed: 4.5, sign: 'LUNAR LANDING' },
  { kind: 'windsock', x: 18, y: 18, scale: 1 },
  { kind: 'pennants', path: [[-38, 220], [-18, 220], [2, 220]], colors: ['#b9d7ff', '#eef5ff', '#91adff'] },
  { kind: 'shooting-stars', everyS: 26, lift: 240, count: 3 },
  { kind: 'weather', type: 'mist', amount: 0.6 },
];
