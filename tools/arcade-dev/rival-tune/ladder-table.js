'use strict';
// node ladder-table.js [n=30] : every rung, the higher level against the lower, n best-of-three
// matches each (test/helpers/rival-ladder.js playPair), one process per rung.
const { spawn } = require('child_process');
const path = require('path');
const n = +process.argv[2] || 30;
if (process.argv[3] === '--child') {
  const level = +process.argv[4];
  console.warn = () => {};
  const { RIVALS } = require('../../../lib/rivals');
  const { playPair } = require('../../../test/helpers/rival-ladder');
  const hi = RIVALS[level - 1], lo = RIVALS[level - 2];
  const r = playPair(hi.id, lo.id, { n, seed: 4000 });
  process.stdout.write(JSON.stringify({ level, hi: hi.id, lo: lo.id, ...r }) + '\n');
  process.exit(0);
}
const levels = Array.from({ length: 11 }, (_, i) => i + 2);
Promise.all(levels.map((level) => new Promise((res) => {
  const c = spawn(process.execPath, [__filename, String(n), '--child', String(level)]);
  let o = ''; c.stdout.on('data', (d) => { o += d; }); c.stderr.on('data', () => {});
  c.on('close', () => { try { res(JSON.parse(o.trim().split('\n').pop())); } catch (_) { res({ level, err: o.slice(-300) }); } });
}))).then((rs) => {
  let won = 0, all = 0;
  for (const r of rs) {
    if (r.err) { console.log(r.level, 'ERR', r.err); continue; }
    won += r.wins[0]; all += r.wins[0] + r.wins[1];
    console.log(`| ${r.level} over ${r.level - 1} | ${r.wins[0]} of ${n} | (${r.hi} ${r.wins[0]}-${r.wins[1]} ${r.lo}, holes ${r.holes[0]}-${r.holes[1]})`);
  }
  console.log(`higher level won ${won} of ${all}`);
});
