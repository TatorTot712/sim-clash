'use strict';
// v5:rival The ladder, levels 9 and 10 (see rival-ladder-a.test.js and test/helpers/rival-ladder.js).

const { test } = require('node:test');
const { rung, laddersHold } = require('./helpers/rival-ladder');

test('levels 9 and 10: every match finishes, and the higher level wins clearly more often than not', () => {
  laddersHold([9, 10].map((level) => rung(level)));
});
