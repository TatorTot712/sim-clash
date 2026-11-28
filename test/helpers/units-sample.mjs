// v5:units A broad sample of the text the screens write, from the pure helpers they are
// built from, on fixed inputs. test/fixtures/units-default-text.json is this sample as it
// was BEFORE the units setting existed (taken from the unchanged code); test/units.test.mjs
// takes it again and compares: with the default (yards) nothing reads differently.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (rel) => import(pathToFileURL(path.join(root, rel)).href);

const YDS = [0, 0.2, 0.4, 1, 2.6, 7.5, 8, 12.34, 29.4, 29.99, 30, 30.5, 45, 46, 99.5, 100, 150, 164.4, 245, 312.7, 500, 1234.5];
const FTS = [0, 0.04, 0.2, 0.5, 0.99, 1, 1.25, 3, 6.84, 9.94, 9.96, 10, 14.2, 23, 25, 60, 99.94, 99.96, 100, 132.4, 300];

const A = 'p_a', B = 'p_b';
const player = (id, name, slot, over = {}) => ({ id, name, slot, strokes: 0, lie: 'tee', holed: false, distToPinYd: 150, holesWon: 0, holeScores: [], mustHole: false, tiebreakFt: null, ...over });
const match = (over = {}) => ({
  id: 'm1', seq: 1, format: 'bo3', target: 2, maxHoles: 3, phase: 'play', currentPlayerId: A, holeNumber: 1,
  stage: { id: 'lagoon-island', name: 'Lagoon Island', par: 3, lengthYd: 150, theme: 'tropical', kind: 'match' }, nextStage: null,
  players: [player(A, 'Alex', 1), player(B, 'Dave', 2)],
  holeResults: [], lastResult: null, tiebreak: null, matchPoint: null, winnerId: null, events: [], ...over,
});

/** { 'match.toGoText': [...], ... }: every group is plain JSON. */
export async function sample() {
  const out = {};
  const rec = (key, fn) => { try { out[key] = fn(); } catch (e) { out[key] = `THROW ${e && e.message}`; } };

  {
    const M = await imp('public/arcade/match.js');
    rec('match.toGoText', () => YDS.map((v) => M.toGoText(v)).concat(M.toGoText(null)));
    rec('match.ftText', () => FTS.map((v) => M.ftText(v)).concat(M.ftText(null)));
    rec('match.windView', () => [
      M.windView({ mph: 8, relDeg: 90, cross: 'R', along: 'tail', strength: 'moderate', label: '8 MPH LEFT TO RIGHT' }),
      M.windView({ mph: 14.4, relDeg: 10 }), M.windView({ mph: 0 }), M.windView({ min: 4, max: 12 }), M.windView({ min: 6, max: 6 }), M.windView(null),
    ]);
    rec('match.shotNeed', () => [
      M.shotNeed(match(), player(A, 'Alex', 1)),
      M.shotNeed(match(), player(A, 'Alex', 1, { teeYd: 96.4 })),
      M.shotNeed(match({ stage: { par: 4, lengthYd: 388.6, freeBall: 'rocket' } }), player(A, 'Alex', 1)),
      M.shotNeed(match(), player(A, 'Alex', 1, { strokes: 1, distToPinYd: 164.4, lie: 'fairway' })),
      M.shotNeed(match(), player(A, 'Alex', 1, { strokes: 1, distToPinYd: 45, lie: 'rough' })),
      M.shotNeed(match({ stage: { lengthYd: 150 } }), player(A, 'Alex', 1, { strokes: 2, distToPinYd: 8, lie: 'rough' })),
      M.shotNeed(match({ phase: 'tiebreak', tiebreak: { round: 1, results: [{ round: 1, playerId: B, ft: 14.2 }] } }), player(A, 'Alex', 1)),
      M.shotNeed(match({ phase: 'tiebreak', tiebreak: { round: 1, results: [{ round: 1, playerId: B, ft: 0.4 }] } }), player(A, 'Alex', 1)),
      M.shotNeed(match({ phase: 'tiebreak', tiebreak: { round: 1, results: [{ round: 1, playerId: B, ft: 132.4 }] } }), player(A, 'Alex', 1)),
    ]);
    rec('match.menuItems', () => [
      M.menuItems(match(), { canDrop: true, drop: { free: true, distToPinYd: 132.4 } }),
      M.menuItems(match(), { canDrop: true, drop: { free: false, distToPinYd: 88.5 } }, { shell: true }),
    ]);
    rec('match.holeResultView', () => {
      const m = match({ phase: 'hole-result', lastResult: { reason: 'tiebreak', winnerId: A, holeNumber: 1, tiebreak: { rounds: [{ [A]: 6.84, [B]: 14.2 }] } } });
      const v = M.holeResultView(m);
      return { how: v.how, rows: v.rows.map((r) => [r.big, r.label]) };
    });
    rec('match.kit', () => [M.kit.stageFacts({ par: 3, lengthYd: 149.6 }), M.kit.stageFacts({ lengthYd: 412 }), M.kit.windChip({ mph: 9, relDeg: 180, along: 'head' }), M.kit.windBadge({ mph: 9, relDeg: 180, along: 'head' }), M.kit.windChip({ min: 3, max: 9 })]);
  }
  {
    const P = await imp('public/arcade/party.js');
    const pm = (over = {}) => match({ party: { format: 'skins' }, players: [player(A, 'Alex', 1), player(B, 'Dave', 2), player('p_c', 'Cy', 3)], ...over });
    rec('party.partyNeed', () => [
      P.partyNeed(pm(), player(A, 'Alex', 1)),
      P.partyNeed(pm(), player(A, 'Alex', 1, { teeYd: 96.4 })),
      P.partyNeed(pm(), player(A, 'Alex', 1, { strokes: 1, distToPinYd: 164.4, lie: 'fairway' })),
      P.partyNeed(pm({ phase: 'tiebreak', tiebreak: { round: 1, results: [{ round: 1, playerId: B, ft: 14.2 }] } }), player(A, 'Alex', 1)),
    ]);
  }
  {
    const Bu = await imp('public/arcade/bullseye.js');
    rec('bullseye.ftWords', () => FTS.map((v) => Bu.ftWords(v)).concat(Bu.ftWords(null)));
    rec('bullseye.ballWords', () => [
      Bu.ballWords({ value: 0, ft: 46.2 }), Bu.ballWords({ value: 25, mult: 2, score: 50, ring: 1, name: 'INNER', ft: 6.84 }),
      Bu.ballWords({ value: 50, mult: 1, score: 50, ring: 0, name: 'BULL', ft: 0.5 }), Bu.ballWords({ miss: 'water' }),
    ]);
  }
  {
    const D = await imp('public/arcade/duel.js');
    rec('duel.shotWords', () => [
      D.shotWords({ clean: true, carryYd: 152.4, curveYd: -12.3, apexFt: 96, finishFt: 18.4 }),
      D.shotWords({ clean: true, carryYd: 88, curveYd: 0.4, apexFt: 28, finishFt: 3.2, holed: false }),
      D.shotWords({ clean: true, carryYd: 240, curveYd: 14, apexFt: 110, finishFt: null }),
      D.shotWords({ clean: false, miss: 'water' }),
    ]);
    rec('duel.historyLine', () => D.historyLine({ players: [{ id: A, name: 'Alex' }, { id: B, name: 'Dave' }] }, { round: 1, call: 'MATCH IT: 152 YD CARRY · INSIDE 40 FT · BENDS LEFT', result: 'matched', matcherId: B, challengerId: A }));
  }
  {
    const H = await imp('public/arcade/highlights.js');
    rec('highlights.highlightLine', () => [
      H.highlightLine({ stage: { name: 'Lagoon Island' }, holeNumber: 2, game: { kind: 'match' }, why: ['ace'], isPutt: true, fromYd: 11.4, title: 'ACE' }),
      H.highlightLine({ stage: { name: 'Canyon Run' }, why: ['epic'], isPutt: false, carryYd: 287.6, title: 'EPIC' }),
    ]);
  }
  {
    const C = await imp('public/arcade/shell-core.js');
    rec('shell-core.TEST_SWINGS', () => C.TEST_SWINGS.map((s) => [s.id, s.label, s.sub]));
    rec('shell-core.PRACTICE_GAMES', () => C.PRACTICE_GAMES.map((g) => [g.id, g.label, g.sub]));
    rec('shell-core.soloHeaderView', () => [
      C.soloHeaderView({ kind: 'stage', index: 0, stages: [{ id: 's', name: 'Lagoon', par: 3, lengthYd: 150 }], strokes: 1, toPar: 0, phase: 'play' }, { distToPinYd: 132.4, lie: 'fairway', strokes: 1, par: 3 }),
      C.soloHeaderView({ kind: 'stage', index: 0, stages: [{ id: 's', name: 'Lagoon', par: 3, lengthYd: 150 }], strokes: 2, toPar: 0, phase: 'play' }, { distToPinYd: 6.2, lie: 'green', strokes: 2, par: 3 }),
    ]);
  }
  {
    const W = await imp('public/arcade/connect.js');
    rec('connect.shotText', () => [W.shotText({ speedMph: 142.36, vla: 12.4, hla: -1.2, totalSpin: 2840 }), W.shotText({ speedMph: null, vla: null, hla: null, totalSpin: null })]);
  }
  {
    const Y = await imp('public/yardages.mjs');
    rec('yardages.aimWords', () => [Y.aimWords(0, 150), Y.aimWords(2.4, 150), Y.aimWords(-5, 212)]);
    rec('yardages.hazardText', () => [Y.hazardText({ frontYd: 132.4, backYd: 151.6 }), Y.hazardText({ frontYd: 210.2, open: true })]);
  }
  {
    const S = await imp('public/render/see-over.js');
    rec('see-over.markerText', () => [S.markerText('PIN', 130, 4.4), S.markerText('PIN', 201.2, -12), S.markerText('LANDING', 88, 0.2)]);
  }
  {
    const G = await imp('public/render/gadget-core.js');
    const gs = [{ kind: 'breakable', style: 'wall', breakMph: 150 }, { kind: 'breakable', style: 'wall', breakMph: 150 }, { kind: 'ring' }, { kind: 'zone', mult: 3 }];
    rec('gadget-core.summary', () => [G.gadgetSummary(gs), G.gadgetSummaryText(gs)]);
  }
  {
    const Ar = await imp('public/arcade/arcade.js');
    rec('arcade.calloutOf', () => [
      Ar.calloutOf({ grade: 'PERFECT', reasons: ['Inside 10 ft', 'Piped it: +12 yd over your Driver'], callout: 'STUCK IT' }),
      Ar.calloutOf({ grade: 'MISS', reasons: ['46 yd from the pin'] }),
    ]);
    rec('arcade.recordOf', () => [Ar.recordOf({ record: { kind: 'longest-drive', value: 287.4 } }), Ar.recordOf({ records: [{ id: 'closest', ft: 3.2 }] })]);
  }
  return JSON.parse(JSON.stringify(out));
}
