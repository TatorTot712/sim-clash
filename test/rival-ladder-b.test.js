'use strict';
// v5:rival The ladder, levels 6 to 8 (see rival-ladder-a.test.js and test/helpers/rival-ladder.js).

const { test } = require('node:test');
const { rung, laddersHold } = require('./helpers/rival-ladder');

test('levels 6 to 8: every match finishes, and the higher level wins clearly more often than not', () => {
  laddersHold([6, 7, 8].map((level) => rung(level)));
});
