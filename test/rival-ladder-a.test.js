'use strict';
// v5:rival The ladder, levels 1 to 5 (the rest: rival-ladder-b / -c / -d / -e, split so the
// files run side by side). Whole matches between rivals, a best of three each, on the bay
// with no server (test/helpers/rival-ladder.js says what is asserted, and why).

const { test } = require('node:test');
const { rung, laddersHold } = require('./helpers/rival-ladder');

test('levels 2 to 5: every match finishes, and the higher level wins clearly more often than not', () => {
  laddersHold([2, 3, 4, 5].map((level) => rung(level)));
});
