'use strict';
// A saved number that is null stays null when it is read back (+null is 0): the rival ladder's
// best margin of a rival never beaten (its card read "0 WON · 1 LOST · BEST +0" after a
// restart), and a recorded loss with a null margin.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRivalStore } = require('../lib/rival-store');
const { RIVALS } = require('../lib/rivals');

test('rival ladder: a rival lost to and never beaten has no best margin, before and after a restart', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-nulls-'));
  try {
    const quiet = { warn() {}, log() {}, error() {} };
    const rid = RIVALS[0].id;
    const a = createRivalStore({ dataDir, log: quiet });
    a.record('p1', rid, { won: false, margin: -2, holesLost: 2, help: 0 });
    a.record('p1', rid, { won: false, margin: null, holesLost: 1, help: 0 });
    const before = a.ladder('p1').find((x) => x.id === rid);
    assert.equal(before.bestMargin, null);
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'rivals.json'), 'utf8'));
    assert.equal(saved.players.p1.rivals[rid].bestMargin, null, 'kept as null on disk');
    const b = createRivalStore({ dataDir, log: quiet });   // the restart
    const after = b.ladder('p1').find((x) => x.id === rid);
    assert.deepEqual(after, before);
    // a win sets it; read back it is the number it was
    b.record('p1', rid, { won: true, margin: 3, holesLost: 0, help: 0 });
    assert.equal(createRivalStore({ dataDir, log: quiet }).ladder('p1').find((x) => x.id === rid).bestMargin, 3);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('rival ladder: whatever was saved for a best margin, only a number is a number', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-nulls-'));
  try {
    const rid = RIVALS[0].id;
    for (const [v, want] of [[null, null], ['', null], [true, null], ['x', null], [0, 0], ['2', 2], [-1, -1]]) {
      fs.writeFileSync(path.join(dataDir, 'rivals.json'), JSON.stringify({ version: 1, players: { p: { rivals: { [rid]: { losses: 1, bestMargin: v } } } } }));
      const got = createRivalStore({ dataDir, log: { warn() {} } }).ladder('p').find((x) => x.id === rid).bestMargin;
      assert.equal(got, want, JSON.stringify(v));
    }
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});
