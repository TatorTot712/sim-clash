'use strict';
// v5:rival The ladder, levels 11 and 12 (see rival-ladder-a.test.js and test/helpers/rival-ladder.js).

const { test } = require('node:test');
const { rung, laddersHold } = require('./helpers/rival-ladder');

test('levels 11 and 12: every match finishes, and the higher level wins clearly more often than not', () => {
  laddersHold([11, 12].map((level) => rung(level)));
});
