#!/usr/bin/env node
// Build the rivals' spoken lines from renders made in a Higgsfield account (ElevenLabs v4,
// one preset voice a character): public/arcade/rivals/<character>/voice/<line id>.mp3.
//
// A line is rendered one take to a job and saved as <from>/<character>/<line id>.a<n>.mp3
// (n = 1 for the first attempt, 2 and 3 for retakes). For every line this picks the first
// attempt that passes the checks below (or, if none does, the one with the fewest problems,
// and says so), then trims, fades, levels and encodes it exactly as the announcer's takes are
// (processVoice in generate.mjs: mono 44.1 kHz, 96 kbit/s, -15 LUFS, peaks at -2 dBFS), with
// three additions: a short click at the very end of a render is cut first (dropTailBurst), the
// levelling is repeated until within 0.25 LU of the target (level), and a file whose encoded
// peak overshoots -1.5 dBFS is turned down a little and encoded again (encodeUnderCeiling).
//
//   node tools/arcade-voice/import-rivals.mjs --from <dir of <character>/<id>.a<n>.mp3>
//        [--only <character,character>]   only these characters
//        [--pick <file.json>]             { "<line id>": <attempt> } to force a take
//        [--dry <dir>]                    keep the takes of a character with an effect as they were before it
//        [--samples <dir>]                <level>-<character>.mp3 (the intro of each) and cast-reel.mp3
//        [--report <file.json>]           every line's numbers and problems
//        [--cast <file>] [--lines <file.json>] [--out <dir>]   (defaults: rival-cast.json here, lib/rival-lines.js, public/arcade/rivals)
//
// The cast (which voice speaks whom, a delivery tag, an effect) is in rival-cast.json next to
// this file; the importer adds the words it recorded for each line there, so check-rivals.mjs
// can tell when a line's text has changed since it was recorded.
//
// What makes a take suspect (it is still written, and listed, so a human can listen):
//   it is silent, near silent or clipped as rendered · its spoken length is not sane for its
//   words · it is far from what this voice needs for that many syllables (stray speech, or a
//   delivery tag read aloud) · the render starts at its first sample or runs to its last (a
//   word cut in half) · a silence inside it that its punctuation does not explain

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { syllables } from './lines.mjs';
import {
  decodeAny, decodeMp3, toMono, resample, encodeMp3, activeRange, gaps, measure, normalise, fade, peak, db, lufs, spectrum, gain,
} from './dsp.mjs';
import { processVoice, VOICE_FORMAT } from './generate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const require = createRequire(import.meta.url);

/** The catalogue: [{ id, character, text }], from a JSON file or from the game (lib/rival-lines.js). */
export function rivalLines(file) {
  if (file) return JSON.parse(fs.readFileSync(file, 'utf8')).map((l) => ({ id: l.id, character: l.character, text: l.text }));
  return require(path.join(REPO, 'lib', 'rival-lines.js')).allLines().map((l) => ({ id: l.id, character: l.character, text: l.text }));
}

/** The characters in level order: [{ id, level }]. */
export function rivalRoster() {
  return require(path.join(REPO, 'lib', 'rivals.js')).RIVALS.map((r) => ({ id: r.id, level: r.level })).sort((a, b) => a.level - b.level);
}

/** Pauses a line's own punctuation explains: the breaks between its sentences and clauses. */
export function breaksIn(text) {
  return (text.trim().replace(/[.!?…]+$/, '').match(/[.!?…:;,]+(\s|$)|\s[-–—]\s/g) || []).length;
}

// ---- the robot ---------------------------------------------------------------------------------

/**
 * A flat human take made clearly synthetic, and still easy to follow: a ring modulator (the
 * voice multiplied by a low sine, mixed with itself), a short comb resonator that hums one
 * fixed note under every vowel (the vocoder-like part), a little bit-crushing, band-limited.
 * Consonants pass almost untouched, which is what keeps the words.
 */
// ringMix 0.35 / combMix 0.3: at 0.5 / 0.4 (the first settings) the levelled takes kept only
// 0.72 to 0.80 of the words' loudness contours on 11 of the 38 lines; at these every line keeps
// 0.81 or more (median 0.90). The gain still swings 0.30 to 1.0 at 58 Hz.
export function robotVoice(clip, { ringHz = 58, ringMix = 0.35, combHz = 116, combGain = 0.42, combMix = 0.3, bits = 9, hold = 3, crushMix = 0.28 } = {}) {
  const sr = clip.sr;
  const x = clip.ch[0];
  const n = x.length;
  const tail = Math.round(sr * 0.08);   // room for the resonator to ring out
  const y = new Float32Array(n + tail);
  // 1. ring modulation
  const w = (2 * Math.PI * ringHz) / sr;
  for (let i = 0; i < n; i++) y[i] = x[i] * ((1 - ringMix) + ringMix * Math.sin(w * i));
  // 2. a feedback comb at one pitch
  const D = Math.max(1, Math.round(sr / combHz));
  const c = new Float32Array(n + tail);
  for (let i = 0; i < n + tail; i++) c[i] = y[i] + (i >= D ? combGain * c[i - D] : 0);
  for (let i = 0; i < n + tail; i++) y[i] = (1 - combMix) * y[i] + combMix * (1 - combGain) * 1.6 * c[i];
  // 3. bit depth and sample rate reduced, mixed in under the clean signal
  const q = 2 ** (bits - 1);
  let held = 0;
  for (let i = 0; i < n + tail; i++) {
    if (i % hold === 0) held = Math.round(y[i] * q) / q;
    y[i] = (1 - crushMix) * y[i] + crushMix * held;
  }
  // 4. band-limit: no rumble from the modulator, no fizz from the crusher
  const hpA = Math.exp((-2 * Math.PI * 110) / sr);
  const lpA = Math.exp((-2 * Math.PI * 7200) / sr);
  let hx = 0; let hy = 0; let l1 = 0; let l2 = 0;
  for (let i = 0; i < n + tail; i++) {
    const h = hpA * (hy + y[i] - hx); hx = y[i]; hy = h;
    l1 = (1 - lpA) * h + lpA * l1;
    l2 = (1 - lpA) * l1 + lpA * l2;
    y[i] = l2;
  }
  return { ch: [y], sr };
}

/**
 * How much of a take's shape survives an effect, 0..1: the correlation between the two
 * clips' loudness contours in four speech bands (300 Hz to 4.8 kHz, 23 ms frames), averaged.
 * Words are carried by those contours, so a value near 1 means the effect left them alone.
 */
export function envelopeMatch(a, b) {
  const N = 1024;
  const bands = [[300, 600], [600, 1200], [1200, 2400], [2400, 4800]];
  const contour = (clip) => {
    const x = clip.ch[0];
    const rows = bands.map(() => []);
    const win = new Float64Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    for (let s = 0; s + N <= x.length; s += N / 2) {
      const frame = new Float64Array(N);
      for (let i = 0; i < N; i++) frame[i] = x[s + i] * win[i];
      const mag = spectrum(frame);
      bands.forEach(([lo, hi], k) => {
        let e = 0;
        for (let i = Math.ceil((lo * N) / clip.sr); i < (hi * N) / clip.sr; i++) e += mag[i] * mag[i];
        rows[k].push(Math.sqrt(e));
      });
    }
    return rows;
  };
  const ca = contour(a);
  const cb = contour(b);
  let sum = 0;
  for (let k = 0; k < bands.length; k++) {
    const m = Math.min(ca[k].length, cb[k].length);
    if (m < 4) return 0;
    let ma = 0; let mb = 0;
    for (let i = 0; i < m; i++) { ma += ca[k][i] / m; mb += cb[k][i] / m; }
    let sab = 0; let saa = 0; let sbb = 0;
    for (let i = 0; i < m; i++) { const da = ca[k][i] - ma; const d2 = cb[k][i] - mb; sab += da * d2; saa += da * da; sbb += d2 * d2; }
    sum += sab / Math.sqrt(saa * sbb + 1e-20);
  }
  return sum / bands.length;
}

/**
 * normalise() (three passes) leaves a take with a high crest factor short of the target, because
 * its limiter keeps taking loudness back: the robot, and a few spiky human takes, landed 1.5 to 3
 * LU under the announcer. Run it again until the clip is within 0.25 LU (at most 12 passes).
 */
export function level(clip) {
  let out = clip;
  for (let pass = 0; pass < 12; pass++) {
    const l = lufs(out);
    if (!Number.isFinite(l) || Math.abs(l - VOICE_FORMAT.lufs) <= 0.25) break;
    out = normalise(out, { targetLufs: VOICE_FORMAT.lufs, peakDb: VOICE_FORMAT.peakDb });
  }
  return out;
}

/**
 * mp3 bytes whose decoded peak stays at or under -1.5 dBFS. Encoding a bright take (the robot's
 * bit-crushing above all) overshoots the -2 dBFS the clip was limited to by up to 1 dB; when it
 * goes over -1.5, turn the clip down by the excess (plus 0.1 dB) and encode it again.
 */
export async function encodeUnderCeiling(clip, ceilingDb = -1.5) {
  const bytes = encodeMp3(clip, VOICE_FORMAT.kbps);
  const pk = db(peak(await decodeMp3(bytes)));
  if (pk <= ceilingDb) return bytes;
  return encodeMp3(gain(clip, 10 ** ((ceilingDb - 0.1 - pk) / 20)), VOICE_FORMAT.kbps);
}

const EFFECTS = {
  robot: (clip) => fade(level(robotVoice(clip)), { inMs: 2, outMs: 40 }),
};

// ---- one take --------------------------------------------------------------------------------

/**
 * Some renders end with a short burst (a decoder or encoder artefact, 10 to 30 ms) after the
 * speech has already gone quiet. Left in, it would be kept by the trim (it is above -40 dB) and
 * play as a click after the line. Cut it off when it is at most 30 ms long, reaches -45 dB re the
 * loudest 10 ms, and follows at least 30 ms below -50 dB. Returns { clip, cutMs }.
 */
export function dropTailBurst(clip) {
  const x = clip.ch[0];
  const F = Math.round(clip.sr * 0.01);
  const frames = Math.floor(x.length / F);
  if (frames < 12) return { clip, cutMs: 0 };
  const rms = new Float64Array(frames);
  for (let k = 0; k < frames; k++) { let e = 0; for (let i = k * F; i < (k + 1) * F; i++) e += x[i] * x[i]; rms[k] = Math.sqrt(e / F); }
  let top = 0; for (const v of rms) top = Math.max(top, v);
  const rel = (v) => 20 * Math.log10(v / (top || 1e-9) + 1e-12);
  let k = frames - 1;
  while (k >= 0 && rel(rms[k]) <= -60) k--;   // digital silence after the burst
  let burst = 0;
  let burstTop = -200;
  while (k >= 0 && rel(rms[k]) > -50 && burst < 4) { burstTop = Math.max(burstTop, rel(rms[k])); k--; burst++; }
  if (!burst || burst > 3 || burstTop < -45) return { clip, cutMs: 0 };
  let quiet = 0;
  for (let j = k; j >= 0 && rel(rms[j]) <= -50; j--) quiet++;
  if (quiet < 3) return { clip, cutMs: 0 };
  const keep = (k + 1) * F;
  return { clip: { ch: [x.slice(0, keep)], sr: clip.sr }, cutMs: ((x.length - keep) / clip.sr) * 1000 };
}

/** Decode a rendered take and judge it: { clip (processed), problems, numbers }. */
export async function readTake(bytes, text) {
  const { clip: raw, cutMs } = dropTailBurst(resample(toMono(await decodeAny(bytes)), VOICE_FORMAT.sampleRate));
  const n = raw.ch[0].length;
  const problems = [];
  const rr = activeRange(raw, { relDb: -40 });
  const rawPeakDb = db(peak(raw));
  const rawLufs = lufs(raw);
  let over = 0;
  for (let i = 0; i < n; i++) if (Math.abs(raw.ch[0][i]) >= 0.999) over++;
  if (rr.silent || rawPeakDb < -40) return { clip: null, problems: ['silent'], numbers: { rawPeakDb, rawLufs } };
  if (rawPeakDb < -26 || rawLufs < -42) problems.push(`near silent as rendered (peak ${rawPeakDb.toFixed(0)} dBFS)`);
  if (over > 2) problems.push(`clipped as rendered (${over} samples at full scale)`);
  const rawLeadMs = (rr.start / raw.sr) * 1000;
  const rawTailMs = ((n - rr.end) / raw.sr) * 1000;
  if (rawLeadMs < 4) problems.push('the render starts on its first sample (a word cut in?)');
  if (rawTailMs < 8) problems.push('the render runs to its last sample (a word cut off?)');
  const res = processVoice(raw, { text });
  res.clip = level(res.clip);
  problems.push(...res.problems);
  const holes = gaps(res.clip, { minMs: 450 });
  const allowed = breaksIn(text);
  if (holes.length > allowed) problems.push(`${holes.length} silence(s) of 0.45 s or more inside it, its words explain ${allowed}`);
  const longest = holes.reduce((m, h) => Math.max(m, h.lengthS), 0);
  if (longest > 1.6) problems.push(`a ${longest.toFixed(2)} s silence inside it`);
  const pauses = gaps(res.clip, { minMs: 200, relDb: -36 }).reduce((s, h) => s + h.lengthS, 0);
  const syl = syllables(text);
  return {
    clip: res.clip,
    problems,
    numbers: { tailBurstMs: Math.round(cutMs), rawPeakDb, rawLufs, rawLeadMs, rawTailMs, activeS: res.activeS, speechS: Math.max(0.05, res.activeS - pauses), pauseS: pauses, syllables: syl, minS: res.minS, maxS: res.maxS },
  };
}

/** Lines whose spoken time is far from what the same voice needs for that many syllables: [{ id, speechS, expectedS }]. */
export function lengthOutliers(rows) {
  const pts = rows.filter((r) => r.numbers && Number.isFinite(r.numbers.speechS));
  if (pts.length < 8) return [];
  const mx = pts.reduce((s, r) => s + r.numbers.syllables, 0) / pts.length;
  const my = pts.reduce((s, r) => s + r.numbers.speechS, 0) / pts.length;
  let sxy = 0; let sxx = 0;
  for (const r of pts) { sxy += (r.numbers.syllables - mx) * (r.numbers.speechS - my); sxx += (r.numbers.syllables - mx) ** 2; }
  const b = sxx ? sxy / sxx : 0;
  const a = my - b * mx;
  const resid = pts.map((r) => r.numbers.speechS - (a + b * r.numbers.syllables));
  const sorted = resid.map(Math.abs).sort((p, q) => p - q);
  const mad = sorted[sorted.length >> 1] * 1.4826;
  const limit = Math.max(0.55, 3.5 * mad);
  return pts.map((r, i) => ({ id: r.id, speechS: r.numbers.speechS, expectedS: a + b * r.numbers.syllables, off: resid[i] })).filter((o) => Math.abs(o.off) > limit);
}

// ---- the pack --------------------------------------------------------------------------------

export async function importRivals(opt) {
  const log = opt.log || console.log;
  const castFile = opt.cast || path.join(HERE, 'rival-cast.json');
  const castDoc = fs.existsSync(castFile) ? JSON.parse(fs.readFileSync(castFile, 'utf8')) : { cast: {}, recorded: {} };
  castDoc.recorded = castDoc.recorded || {};
  const lines = rivalLines(opt.lines);
  const outRoot = opt.out || path.join(REPO, 'public', 'arcade', 'rivals');
  const pick = opt.pick ? JSON.parse(fs.readFileSync(opt.pick, 'utf8')) : {};
  const characters = [...new Set(lines.map((l) => l.character))].filter((c) => !opt.only || opt.only.has(c));
  const report = { made: 0, missing: [], suspect: [], characters: {} };

  for (const c of characters) {
    const cast = castDoc.cast[c] || {};
    const effect = cast.effect ? EFFECTS[cast.effect] : null;
    if (cast.effect && !effect) throw new Error(`${c}: unknown effect "${cast.effect}"`);
    const srcDir = path.join(opt.from, c);
    const outDir = path.join(outRoot, c, 'voice');
    const rows = [];
    for (const line of lines.filter((l) => l.character === c)) {
      const attempts = [1, 2, 3].filter((n) => fs.existsSync(path.join(srcDir, `${line.id}.a${n}.mp3`)));
      if (!attempts.length) { report.missing.push(line.id); continue; }
      const takes = [];
      for (const n of attempts) {
        try { takes.push({ n, ...(await readTake(fs.readFileSync(path.join(srcDir, `${line.id}.a${n}.mp3`)), line.text)) }); }
        catch (err) { takes.push({ n, clip: null, problems: [`does not decode (${err.message})`], numbers: null }); }
      }
      rows.push({ id: line.id, text: line.text, takes });
    }
    // what this voice needs for a line of so many syllables, from every attempt's first clean look
    const firstPass = rows.map((r) => ({ id: r.id, numbers: (r.takes.find((t) => !t.problems.length) || r.takes[0]).numbers }));
    const fit = lengthOutliers(firstPass);
    const expected = (() => {
      const pts = firstPass.filter((r) => r.numbers && Number.isFinite(r.numbers.speechS) && !fit.some((o) => o.id === r.id));
      if (pts.length < 8) return null;
      const mx = pts.reduce((s, r) => s + r.numbers.syllables, 0) / pts.length;
      const my = pts.reduce((s, r) => s + r.numbers.speechS, 0) / pts.length;
      let sxy = 0; let sxx = 0;
      for (const r of pts) { sxy += (r.numbers.syllables - mx) * (r.numbers.speechS - my); sxx += (r.numbers.syllables - mx) ** 2; }
      const b = sxx ? sxy / sxx : 0;
      const resid = pts.map((r) => Math.abs(r.numbers.speechS - (my - b * mx + b * r.numbers.syllables))).sort((p, q) => p - q);
      return { a: my - b * mx, b, limit: Math.max(0.55, 3.5 * 1.4826 * resid[resid.length >> 1]) };
    })();
    let made = 0;
    const speech = [];
    for (const r of rows) {
      for (const t of r.takes) {
        if (!expected || !t.numbers || !Number.isFinite(t.numbers.speechS)) continue;
        const want = expected.a + expected.b * t.numbers.syllables;
        if (Math.abs(t.numbers.speechS - want) > expected.limit) t.problems.push(`${t.numbers.speechS.toFixed(2)} s of speech where this voice usually needs ${want.toFixed(2)} s for ${t.numbers.syllables} syllables`);
      }
      const usable = r.takes.filter((t) => t.clip);
      let chosen = pick[r.id] ? usable.find((t) => t.n === Number(pick[r.id])) : null;
      if (!chosen) chosen = usable.find((t) => !t.problems.length) || [...usable].sort((p, q) => p.problems.length - q.problems.length || q.n - p.n)[0];
      const row = { id: r.id, text: r.text, attempts: r.takes.map((t) => ({ n: t.n, problems: t.problems, numbers: t.numbers })), used: chosen ? chosen.n : null };
      report.characters[c] = report.characters[c] || { lines: [] };
      report.characters[c].lines.push(row);
      if (!chosen) { report.suspect.push(`${r.id}: no usable take (${r.takes.map((t) => t.problems.join(', ')).join(' | ')})`); continue; }
      let clip = chosen.clip;
      if (effect) {
        if (opt.dry) { fs.mkdirSync(path.join(opt.dry, c), { recursive: true }); fs.writeFileSync(path.join(opt.dry, c, `${r.id}.mp3`), encodeMp3(clip, VOICE_FORMAT.kbps)); }
        const wet = effect(clip);
        row.effectMatch = envelopeMatch(clip, wet);
        if (row.effectMatch < 0.8) chosen.problems.push(`the ${cast.effect} effect changed its shape a lot (match ${row.effectMatch.toFixed(2)})`);
        clip = wet;
      }
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, `${r.id}.mp3`), await encodeUnderCeiling(clip));
      castDoc.recorded[r.id] = r.text;
      made++;
      speech.push(chosen.numbers.speechS / chosen.numbers.syllables);
      if (chosen.problems.length) report.suspect.push(`${r.id} (take ${chosen.n} of ${r.takes.length}): ${chosen.problems.join('; ')}`);
    }
    report.made += made;
    report.characters[c].made = made;
    log(`${c.padEnd(9)} ${String(made).padStart(2)} lines written${cast.voice ? ` (voice ${cast.voice.name}${cast.effect ? `, ${cast.effect}` : ''})` : ''}`);
  }

  if (!opt.keepCast) fs.writeFileSync(castFile, `${JSON.stringify({ ...castDoc, format: VOICE_FORMAT, recorded: Object.fromEntries(Object.entries(castDoc.recorded).sort(([p], [q]) => p.localeCompare(q))) }, null, 2)}\n`);
  if (opt.samples) report.samples = await writeSamples(outRoot, opt.samples, log);
  if (report.missing.length) log(`no take yet for ${report.missing.length} line(s): ${report.missing.slice(0, 12).join(', ')}${report.missing.length > 12 ? ' ...' : ''}`);
  if (report.suspect.length) { log(`suspect by the numbers (${report.suspect.length}):`); for (const s of report.suspect) log(`  ${s}`); }
  log(`${report.made} lines written`);
  if (opt.report) fs.writeFileSync(opt.report, `${JSON.stringify(report, null, 1)}\n`);
  return report;
}

/** One finished line a character (the first intro), named by level, and all of them in one reel half a second apart. */
export async function writeSamples(outRoot, dir, log = console.log) {
  fs.mkdirSync(dir, { recursive: true });
  const parts = [];
  const written = [];
  const gap = new Float32Array(Math.round(VOICE_FORMAT.sampleRate * 0.5));
  for (const r of rivalRoster()) {
    const src = path.join(outRoot, r.id, 'voice', `${r.id}.intro.0.mp3`);
    if (!fs.existsSync(src)) { log(`  no intro for ${r.id}: left out of the samples`); continue; }
    const bytes = fs.readFileSync(src);
    const name = `${r.level}-${r.id}.mp3`;
    fs.writeFileSync(path.join(dir, name), bytes);
    written.push(name);
    const clip = resample(toMono(await decodeAny(bytes)), VOICE_FORMAT.sampleRate);
    if (parts.length) parts.push(gap);
    parts.push(clip.ch[0]);
  }
  if (parts.length) {
    const all = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    fs.writeFileSync(path.join(dir, 'cast-reel.mp3'), encodeMp3({ ch: [all], sr: VOICE_FORMAT.sampleRate }, VOICE_FORMAT.kbps));
    written.push('cast-reel.mp3');
    log(`samples: ${written.length - 1} intros and cast-reel.mp3 (${(all.length / VOICE_FORMAT.sampleRate).toFixed(1)} s) in ${dir}`);
  }
  return written;
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = { from: null, only: null, pick: null, dry: null, samples: null, report: null, cast: null, lines: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--from') opt.from = path.resolve(argv[++i]);
    else if (v === '--only') opt.only = new Set(argv[++i].split(','));
    else if (v === '--pick') opt.pick = path.resolve(argv[++i]);
    else if (v === '--dry') opt.dry = path.resolve(argv[++i]);
    else if (v === '--samples') opt.samples = path.resolve(argv[++i]);
    else if (v === '--report') opt.report = path.resolve(argv[++i]);
    else if (v === '--cast') opt.cast = path.resolve(argv[++i]);
    else if (v === '--lines') opt.lines = path.resolve(argv[++i]);
    else if (v === '--out') opt.out = path.resolve(argv[++i]);
    else throw new Error(`unknown option ${v}`);
  }
  if (!opt.from) throw new Error('--from <dir> is required');
  await importRivals(opt);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((err) => { console.error(err.message || err); process.exitCode = 1; });
