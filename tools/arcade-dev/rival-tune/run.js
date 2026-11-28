'use strict';
// node run.js <sit|match> <n> [ids comma list] [--spin] [--out file]
// Runs one worker per rival side by side and prints a table.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { RIVALS } = require(path.resolve(__dirname, '../../../lib/rivals'));
const args = process.argv.slice(2);
const mode = args[0] || 'sit', n = +args[1] || 1;
const ids = args[2] && !args[2].startsWith('--') ? args[2].split(',') : RIVALS.map((r) => r.id).concat(mode === 'sit' ? ['human15'] : []);
const spin = args.includes('--spin');
const outFile = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const seedArg = args.includes('--seed') ? args[args.indexOf('--seed') + 1] : '';
const env = { ...process.env };
if (spin) env.SIMCLASH_GROUND = 'spin'; else delete env.SIMCLASH_GROUND;

const run = (id) => new Promise((res) => {
  const p = spawn(process.execPath, [path.join(__dirname, 'worker.js'), mode, id, String(n), seedArg], { env });
  let s = '', e = '';
  p.stdout.on('data', (d) => { s += d; });
  p.stderr.on('data', (d) => { e += d; });
  p.on('close', () => { const line = s.trim().split('\n').pop(); try { res(JSON.parse(line)); } catch (_) { res({ id, error: e.slice(-800) || s.slice(-400) }); } });
});
(async () => {
  const t0 = Date.now();
  const res = await Promise.all(ids.map(run));
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(res, null, 1));
  const pct = (v) => (Number.isFinite(v) ? `${(v * 100).toFixed(0)}`.padStart(3) : '  -');
  const f = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  const lvl = (id) => { const r = RIVALS.find((x) => x.id === id); return r ? r.level : 'H'; };
  if (mode === 'sit') {
    console.log(`ground ${spin ? 'spin' : 'default'}  n=${n}`);
    console.log('L  id        tee: carry±sd p90  short trbl mis | app60 gr/med/p10/in8 | app100 | app150 | app200 | chip10 med/in6/hol | chip20 | chip30 | putt10 hol/3p | 15 | 20 | 40 | balls@100,150 armed% gain');
    for (const r of res) {
      if (r.error) { console.log(r.id, 'ERROR', r.error); continue; }
      const s = r.sit;
      const a = (yd) => { const x = s.app[yd]; return x ? `${pct(x.green)}/${f(x.med).padStart(3)}/${f(x.p10).padStart(3)}/${pct(x.in8)}` : '-'; };
      const c = (yd) => { const x = s.chip[yd]; return x ? `${f(x.med, 1).padStart(4)}/${pct(x.in6)}/${f(x.holed * 100, 1)}` : '-'; };
      const p = (ft) => { const x = s.putt[ft]; return x ? `${pct(x.holed)}/${pct(x.three)}${x.stoppedShortHoled ? `!${x.stoppedShortHoled}` : ''}` : '-'; };
      const b = (yd) => { const x = s.ball[yd]; return x ? `${pct(x.armed)} ${Object.entries(x.counts).map(([k, v]) => `${k}${v}`).join(',')} ${f(x.medPlain)}->${f(x.medBall)}` : '-'; };
      console.log(`${String(lvl(r.id)).padStart(2)} ${r.id.padEnd(9)} ${f(s.carryMean).padStart(4)}±${f(s.carrySd).padEnd(3)} ${f(s.carryP90).padStart(4)} ${pct(s.teeShort)} ${pct(s.teeTrouble)} ${pct(s.teeMishit)} | ${a(60)} | ${a(100)} | ${a(150)} | ${a(200)} | ${c(10)} | ${c(20)} | ${c(30)} | ${p(10)} | ${p(15)} | ${p(20)} | ${p(40)} | ${b(100)} ; ${b(150)}`);
    }
  } else {
    console.log(`ground ${spin ? 'spin' : 'default'}  matches=${n} each, rival vs human15 (rival's own stages and format, power-ups loadout)`);
    console.log('L  id        human wins  holes(r-h)  amazing/18 (kinds)   human amazing/18   rival balls armed');
    for (const r of res) {
      if (r.error) { console.log(r.id, 'ERROR', r.error); continue; }
      const per18 = (k) => (r.played ? (k * 18 / r.played).toFixed(2) : '-');
      console.log(`${String(lvl(r.id)).padStart(2)} ${r.id.padEnd(9)} ${String(r.losses).padStart(3)}/${r.n} ${String(r.holes).padStart(4)}-${r.oppHoles}  ${per18(r.amazing).padStart(5)} ${JSON.stringify(r.kinds)}  ${per18(r.oppAmazing)} ${JSON.stringify(r.kindsO)}  ${JSON.stringify(r.balls)} (${r.ballShots}/${r.shots} shots, ${r.played} holes)  ${(r.ms / 1000).toFixed(0)}s`);
    }
  }
  console.log(`(${((Date.now() - t0) / 1000).toFixed(0)} s)`);
})();
