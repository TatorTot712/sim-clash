'use strict';
// Traffic streams along the parallel avenues while the plaza glows beneath the city sky.
module.exports = [
  { kind: 'airship', x: 0, y: 120, r: 54, lift: 105, speed: 4, sign: 'TIMES SQUARE' },
  { kind: 'cars', path: [[54, -90], [57, 20], [56, 150], [53, 285]], count: 6, speed: 11 },
  { kind: 'cars', path: [[-56, 290], [-58, 150], [-55, 20], [-52, -90]], count: 5, speed: 9 },
  { kind: 'traffic-light', at: [[52, 150], [-52, 150]], lift: 8 },
  { kind: 'shooting-stars', everyS: 18, count: 2 },
  { kind: 'signature', x: -110, y: 242, lift: 44 },
];
