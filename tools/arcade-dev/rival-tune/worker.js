'use strict';
// node worker.js <sit|match> <rivalId> <n> [seed] -> JSON on stdout (the last line)
const L = require('./harness');
const [mode, id, nArg, seedArg] = process.argv.slice(2);
const n = +nArg || 1;
const seed = +seedArg || (mode === 'sit' ? 1 : 7000);
const log = console.log; console.log = () => {}; console.warn = () => {};
const t0 = Date.now();
let out;
const patched = (r) => (process.env.TUNE_SWING ? { ...r, swing: { ...r.swing, ...JSON.parse(process.env.TUNE_SWING) } } : r);
if (mode === 'sit') out = { id, sit: L.summarizeSit(L.situations(patched(L.rivalOf(id)), { n, seed })) };
else {
  const m = L.matches(id, { n, seed });
  // own p90 carry from the match's own tee shots
  const carries = m.shots.filter((s) => s.lie === 'tee' && s.from > 280).map((s) => s.carry);
  const p90 = L.q(carries, 0.9);
  const am = L.amazingOf(m.shots, p90);
  const oc = m.oppShots.filter((s) => s.lie === 'tee' && s.from > 280).map((s) => s.carry);
  const amO = L.amazingOf(m.oppShots, L.q(oc, 0.9));
  const kinds = {}; for (const k of am) kinds[k] = (kinds[k] || 0) + 1;
  const kindsO = {}; for (const k of amO) kindsO[k] = (kindsO[k] || 0) + 1;
  const rivalHoles = new Set(m.shots.map((s) => s.hole)).size;
  out = { id, n, wins: m.wins, losses: m.losses, holes: m.holes, oppHoles: m.oppHoles, played: rivalHoles, amazing: am.length, kinds, oppAmazing: amO.length, kindsO, balls: m.balls, oppBalls: m.oppBalls, ballShots: m.shots.filter((s) => s.ball).length, shots: m.shots.length };
}
out.ms = Date.now() - t0;
log(JSON.stringify(out));
