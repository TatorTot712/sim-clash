'use strict';
// node putt-probe.js "line,pace;line,pace;..." [reps]  -> real-cup putting per stroke model
const { spawn } = require('child_process');
const path = require('path');
const pairs = process.argv[2].split(';').map((p) => p.split(',').map(Number));
const reps = process.argv[3] || '4';
if (process.argv[4] === '--child') {
  const [line, pace] = pairs[0];
  process.env.TUNE_ONLY = 'putt';
  const L = require('./harness');
  console.log = () => {}; console.warn = () => {};
  const base = L.rivalOf('prudence');
  const r = { ...base, id: `probe-${line}-${pace}`, swing: { ...base.swing, puttLine: line, puttPace: pace } };
  const s = L.summarizeSit(L.situations(r, { n: +reps, seed: 11 }));
  process.stdout.write(JSON.stringify({ line, pace, putt: s.putt }) + '\n');
  process.exit(0);
}
Promise.all(pairs.map((p) => new Promise((res) => {
  const c = spawn(process.execPath, [__filename, p.join(','), reps, '--child'], { env: process.env });
  let o = ''; c.stdout.on('data', (d) => { o += d; }); c.stderr.on('data', () => {});
  c.on('close', () => { try { res(JSON.parse(o.trim().split('\n').pop())); } catch (_) { res({ line: p[0], pace: p[1], err: o.slice(-200) }); } });
}))).then((rs) => {
  for (const r of rs) {
    if (r.err) { console.log(r.line, r.pace, 'ERR', r.err); continue; }
    const f = (ft) => { const x = r.putt[ft]; return `${(x.holed * 100).toFixed(0).padStart(3)}/${(x.three * 100).toFixed(0).padStart(2)}`; };
    console.log(`line ${String(r.line).padEnd(5)} pace ${String(r.pace).padEnd(5)} | 10 ${f(10)} | 15 ${f(15)} | 20 ${f(20)} | 40 ${f(40)}  (n ${r.putt[10].n})`);
  }
});
