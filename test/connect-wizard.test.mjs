// v2:connect The connection wizard's flow (public/arcade/connect.js) as a state machine, under
// Node: no DOM. The catalogue is the real one, as GET /api/launch-monitors serves it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  reduce, initialState, buttonsOf, brandList, devicesOf, deviceOf, addressFor, lightOf, shotText, shotIn, fullName, fill, TIER_ORDER, guideOf, downloadFor, ticksIn, novaIn,
} from '../public/arcade/connect.js';

const require = createRequire(import.meta.url);
const lm = require('../lib/launch-monitors.js');
const cat = { ...lm.forClient({ port: 921, addresses: [{ address: '192.168.1.40', name: 'Wi-Fi', private: true }] }), chosen: null };

const start = () => reduce(initialState(), { type: 'loaded' }, cat);
const run = (state, ...actions) => actions.reduce((s, a) => reduce(s, a, cat), state);
const cues = (state) => state.effects.filter((e) => e.type === 'cue').map((e) => e.name);
const effect = (state, type) => state.effects.find((e) => e.type === type);
const brandIndex = (id) => brandList(cat).findIndex((b) => b.id === id);
const pick = (state, brandId) => reduce(state, { type: 'select', index: brandIndex(brandId) }, cat);
const shot = (seq, extra = {}) => ({ seq, at: seq, source: 'open-connect', speedMph: 142.3, vla: 13.4, hla: 1.2, totalSpin: 2850, spinAxis: -3.1, check: { ok: true, issues: [] }, ...extra });

test('the brand grid: best tier first, and the two wide tiles after it', () => {
  const brands = brandList(cat);
  assert.equal(brands[0].id, 'foresight', 'the tested one leads');
  assert.equal(brands[0].tier, 'tested');
  const order = brands.map((b) => TIER_ORDER.indexOf(b.tier));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.equal(brands.length, cat.brands.length);
  const s = start();
  assert.equal(s.screen, 'brands');
  assert.equal(s.cursor, 0);
});

test('moving the cursor: one tick per move, none at an edge, down from the grid lands on a wide tile', () => {
  let s = start();
  s = reduce(s, { type: 'move', dir: 'left' }, cat);
  assert.equal(s.cursor, 0);
  assert.deepEqual(cues(s), [], 'nothing moved: no sound');
  s = reduce(s, { type: 'move', dir: 'right' }, cat);
  assert.equal(s.cursor, 1);
  assert.deepEqual(cues(s), ['ui-tick']);
  s = reduce(s, { type: 'move', dir: 'down' }, cat);
  assert.equal(s.cursor, 8);
  for (let i = 0; i < 6; i++) s = reduce(s, { type: 'move', dir: 'down' }, cat);
  assert.equal(s.cursor, cat.brands.length, 'I DON\'T HAVE ONE, under the left half');
  s = reduce(s, { type: 'move', dir: 'right' }, cat);
  assert.equal(s.cursor, cat.brands.length + 1, 'MINE ISN\'T LISTED');
  s = reduce(s, { type: 'move', dir: 'right' }, cat);
  assert.equal(s.cursor, cat.brands.length + 1);
  s = reduce(s, { type: 'move', dir: 'up' }, cat);
  assert.ok(s.cursor < cat.brands.length, 'back up into the grid');
});

test('a brand with several models asks which one; a brand with one goes straight to GET CONNECTED', () => {
  let s = pick(start(), 'foresight');
  assert.equal(s.screen, 'models');
  assert.deepEqual(cues(s), ['ui-confirm']);
  const list = devicesOf(cat, 'foresight');
  assert.equal(list[0].id, 'foresight-gcquad', 'the tested model first');
  s = reduce(s, { type: 'select', index: 0 }, cat);
  assert.equal(s.screen, 'steps');
  assert.equal(s.deviceId, 'foresight-gcquad');
  assert.deepEqual(effect(s, 'save-device'), { type: 'save-device', id: 'foresight-gcquad' }, 'the choice is remembered at once');

  s = pick(start(), 'rapsodo');
  assert.equal(s.screen, 'steps');
  assert.equal(s.deviceId, 'rapsodo-mlm2pro');
});

test('GET CONNECTED: one step at a time, back steps back, the last step leads to HIT A BALL', () => {
  let s = pick(start(), 'pitrac');
  const dev = deviceOf(cat, 'pitrac');
  assert.deepEqual(buttonsOf(s, cat), ['back', 'next']);
  assert.equal(s.cursor, 1, 'the cursor is on NEXT');
  for (let i = 1; i < dev.steps.length; i++) {
    s = reduce(s, { type: 'select' }, cat);
    assert.equal(s.step, i);
    assert.deepEqual(cues(s), ['ui-tick']);
  }
  assert.deepEqual(buttonsOf(s, cat), ['back', 'to-hit']);
  const back = reduce(s, { type: 'back' }, cat);
  assert.equal(back.step, dev.steps.length - 2);
  assert.deepEqual(cues(back), ['ui-back']);
  s = reduce(s, { type: 'select', seq: 7 }, cat);
  assert.equal(s.screen, 'hit');
  assert.equal(s.sinceSeq, 7, 'only a ball hit from now on counts');
  assert.deepEqual(effect(s, 'probe'), { type: 'probe', on: true }, 'swings are held for the test ball');
});

test('the connector connecting while the steps are up offers HIT A BALL at once', () => {
  let s = pick(start(), 'garmin');
  s = reduce(s, { type: 'select', index: 0 }, cat);
  assert.equal(s.deviceId, 'garmin-r10');
  assert.deepEqual(buttonsOf(s, cat), ['back', 'next']);
  s = reduce(s, { type: 'status', status: { connected: true, state: 'connected' } }, cat);
  assert.equal(s.linked, true);
  assert.deepEqual(buttonsOf(s, cat), ['back', 'to-hit']);
  assert.deepEqual(cues(s), [], 'the status changing is not an action of the player: no sound');
  s = reduce(s, { type: 'status', status: { connected: false, state: 'waiting' } }, cat);
  assert.equal(s.linked, false);
});

test('HIT A BALL: an old shot is ignored, a new one is the confirmation, and it can be hit again', () => {
  let s = run(pick(start(), 'openflight'), { type: 'status', status: { connected: true } }, { type: 'select', seq: 3 });
  assert.equal(s.screen, 'hit');
  assert.deepEqual(buttonsOf(s, cat), ['back', 'skip-ball']);
  s = reduce(s, { type: 'status', status: { connected: true, lastShot: shot(3) } }, cat);
  assert.equal(s.shot, null, 'the shot from before the screen opened');
  s = reduce(s, { type: 'status', status: { connected: true, lastShot: shot(3), probe: { on: true, shot: shot(4) } } }, cat);
  assert.equal(s.shot.seq, 4);
  assert.deepEqual(cues(s), ['ui-confirm'], 'one sound for the ball that arrived');
  assert.deepEqual(buttonsOf(s, cat), ['again', 'looks-right']);
  assert.equal(s.cursor, 1, 'the cursor is on LOOKS RIGHT');
  const same = reduce(s, { type: 'status', status: { connected: true, probe: { on: true, shot: shot(4) } } }, cat);
  assert.deepEqual(cues(same), [], 'the same shot again is not a new one');

  const again = reduce(s, { type: 'press', id: 'again' }, cat);
  assert.equal(again.shot, null);
  assert.equal(again.sinceSeq, 4);
  const next = reduce(again, { type: 'status', status: { connected: true, probe: { on: true, shot: shot(5, { speedMph: 98 }) } } }, cat);
  assert.equal(next.shot.speedMph, 98);

  s = reduce(s, { type: 'select' }, cat);
  assert.equal(s.screen, 'done');
  assert.deepEqual(effect(s, 'probe'), { type: 'probe', on: false }, 'swings are the game\'s again');
  s = reduce(s, { type: 'select' }, cat);
  assert.deepEqual(effect(s, 'done'), { type: 'done' });
  assert.deepEqual(cues(s), ['ui-confirm']);
});

test('I DON\'T HAVE ONE goes straight to the last screen; back returns to the grid', () => {
  let s = reduce(start(), { type: 'select', index: cat.brands.length }, cat);
  assert.equal(s.screen, 'done');
  assert.equal(s.deviceId, 'none');
  assert.deepEqual(effect(s, 'save-device'), { type: 'save-device', id: 'none' });
  assert.equal(effect(s, 'probe'), undefined, 'no test ball without a launch monitor');
  s = reduce(s, { type: 'back' }, cat);
  assert.equal(s.screen, 'brands');
  assert.equal(s.cursor, cat.brands.length);
});

test('MINE ISN\'T LISTED shows the generic steps with both addresses', () => {
  const s = reduce(start(), { type: 'select', index: cat.brands.length + 1 }, cat);
  assert.equal(s.screen, 'steps');
  assert.equal(s.deviceId, 'other');
  const dev = deviceOf(cat, 'other');
  assert.ok(dev.steps.length >= 3);
  assert.equal(addressFor(cat, dev).address, '127.0.0.1');
  assert.equal(addressFor(cat, dev).lan, '192.168.1.40');
  const back = reduce(s, { type: 'back' }, cat);
  assert.equal(back.screen, 'brands');
  assert.equal(back.cursor, cat.brands.length + 1);
});

test('a launch monitor that is not supported says so and offers test swings', () => {
  let s = pick(start(), 'golfzon');
  assert.equal(s.screen, 'unsupported');
  assert.deepEqual(buttonsOf(s, cat), ['back', 'try']);
  assert.ok(deviceOf(cat, s.deviceId).why);
  s = reduce(s, { type: 'press', id: 'try' }, cat);
  assert.equal(s.screen, 'done');
  assert.equal(effect(s, 'probe'), undefined);
  assert.equal(reduce(s, { type: 'back' }, cat).screen, 'unsupported');
});

test('back out of every screen ends at the brand grid, on the brand that was open', () => {
  let s = pick(start(), 'foresight');
  s = reduce(s, { type: 'select', index: 2 }, cat);   // the third Foresight entry
  assert.equal(s.screen, 'steps');
  s = reduce(s, { type: 'back' }, cat);
  assert.equal(s.screen, 'models');
  assert.equal(s.cursor, 2);
  s = reduce(s, { type: 'press', id: 'back' }, cat);
  assert.equal(s.screen, 'brands');
  assert.equal(s.cursor, brandIndex('foresight'));
  const stay = reduce(s, { type: 'back' }, cat);
  assert.equal(stay.screen, 'brands');
  assert.deepEqual(cues(stay), [], 'nowhere to go back to: no sound');
});

test('never more than one sound for one action', () => {
  const actions = [{ type: 'move', dir: 'right' }, { type: 'select' }, { type: 'select' }, { type: 'back' }, { type: 'select' }, { type: 'select' }, { type: 'select' }, { type: 'select' }, { type: 'select', seq: 1 },
    { type: 'status', status: { connected: true, probe: { on: true, shot: shot(9) } } }, { type: 'select' }, { type: 'select' }];
  let s = start();
  for (const a of actions) {
    s = reduce(s, a, cat);
    assert.ok(cues(s).length <= 1, JSON.stringify(a));
    for (const name of cues(s)) assert.ok(['ui-tick', 'ui-confirm', 'ui-back'].includes(name));
  }
});

test('the address a connector is given: this PC for a local one, the network address for a remote one', () => {
  assert.equal(addressFor(cat, deviceOf(cat, 'garmin-r10')).address, '127.0.0.1');
  assert.equal(addressFor(cat, deviceOf(cat, 'pitrac')).address, '192.168.1.40');
  const offline = { ...cat, addresses: [], lanAddress: null };
  assert.equal(addressFor(offline, deviceOf(cat, 'pitrac')).missing, true);
  assert.equal(fill('{address}:{port}', { address: '127.0.0.1', port: 921 }), '127.0.0.1:921');
  assert.equal(fullName('PiTrac', 'PiTrac'), 'PiTrac');
  assert.equal(fullName('Foresight', 'GCQuad'), 'Foresight GCQuad');
});

test('the status light and the shot card say what the server said', () => {
  assert.equal(lightOf(null).tone, 'wait');
  const blocked = lightOf({ state: 'blocked', connected: false, cause: { id: 'port-in-use', title: 'CLOSE GSPRO', help: 'GSPro is open.' } });
  assert.deepEqual(blocked, { tone: 'warn', title: 'CLOSE GSPRO', help: 'GSPro is open.' });
  assert.equal(lightOf({ state: 'waiting', connected: false, cause: { id: 'no-connector', title: 'WAITING FOR YOUR CONNECTOR', help: 'Start it.' } }).tone, 'wait');
  assert.equal(lightOf({ state: 'connected', connected: true, source: 'open-connect' }).title, 'CONNECTOR CONNECTED');
  assert.equal(lightOf({ state: 'connected', connected: true, source: 'foresight' }).title, 'FORESIGHT CONNECTOR FOUND');
  assert.equal(lightOf({ state: 'ready', connected: true, ready: true }).title, 'READY');
  const quiet = lightOf({ state: 'connected', connected: true, cause: { id: 'no-shots', title: 'CONNECTED, BUT NO SHOT YET', help: 'Check the monitor.' } }, { screen: 'hit' });
  assert.equal(quiet.title, 'CONNECTED, BUT NO SHOT YET');

  const t = shotText(shot(1, { hla: -2.5, check: { ok: false, issues: [{ id: 'maybe-mps', text: 'Too slow.' }] } }));
  assert.equal(t.headline, 'WE SEE YOU: 142 MPH');
  assert.deepEqual(t.stats.map((x) => x.value), ['142.3', '13.4', '2.5', '2850']);
  assert.equal(t.stats[2].unit, 'DEG L');
  assert.equal(t.issues.length, 1);
  assert.equal(shotText(null), null);
  assert.equal(shotIn({ lastShot: shot(2), probe: { shot: shot(5) } }).seq, 5);
  assert.equal(shotIn({ lastShot: shot(2), probe: { shot: null } }).seq, 2);
});

// ---- a guided device (the ProTee VX): a download button, steps the game ticks by itself

const guided = (checks, extra = {}) => ({ connected: false, device: { id: 'protee-vx' }, guide: { checks }, ...extra });
const vxTicks = (a, b, c, d) => [{ step: 0, ok: a }, { step: 1, ok: b }, { step: 3, ok: c }, { step: 4, ok: d }];

test('the ProTee VX is guided: a download on its install step, four steps the game can see', () => {
  const dev = deviceOf(cat, 'protee-vx');
  assert.equal(dev.tier, 'community');
  assert.ok(guideOf(dev).warning.length > 20);
  const dl = downloadFor(dev, 1);
  assert.ok(dl && /^https:\/\/github\.com\//.test(dl.url) && dl.label);
  assert.equal(downloadFor(dev, 0), null);
  assert.equal(downloadFor(deviceOf(cat, 'garmin-r10'), 0), null, 'a launch monitor without a guide has no button');
  assert.deepEqual(guideOf(dev).checks.map((c) => c.step), [0, 1, 3, 4]);
});

test('a guided step: the game ticks it and moves on, the download button opens the page, nothing holds the player back', () => {
  let s = pick(start(), 'protee');
  assert.equal(s.screen, 'steps');
  assert.equal(s.deviceId, 'protee-vx');
  assert.deepEqual(buttonsOf(s, cat), ['back', 'next']);

  // nothing known yet: nothing moves
  s = reduce(s, { type: 'status', status: guided(vxTicks(null, null, null, false)) }, cat);
  assert.equal(s.step, 0);
  assert.deepEqual(cues(s), []);

  // GSPro is seen closed: step 1 ticks, the wizard is on the install step with its button under the cursor
  s = reduce(s, { type: 'status', status: guided(vxTicks(true, false, false, false)) }, cat);
  assert.equal(s.step, 1);
  assert.deepEqual(cues(s), ['ui-tick']);
  assert.equal(s.ticks[0], true);
  assert.deepEqual(buttonsOf(s, cat), ['back', 'get', 'next']);
  assert.equal(buttonsOf(s, cat)[s.cursor], 'get');

  // ENTER opens the download page and stays on the step
  s = reduce(s, { type: 'select' }, cat);
  assert.deepEqual(effect(s, 'open'), { type: 'open', url: downloadFor(deviceOf(cat, 'protee-vx'), 1).url });
  assert.equal(s.step, 1);
  assert.deepEqual(cues(s), ['ui-confirm']);

  // the same answer again changes nothing (no second sound, no jump)
  const again = reduce(s, { type: 'status', status: guided(vxTicks(true, false, false, false)) }, cat);
  assert.equal(again.step, 1);
  assert.deepEqual(cues(again), []);

  // VX Connector is seen running: on to the step the game cannot see, which the player passes with NEXT
  s = reduce(s, { type: 'status', status: guided(vxTicks(true, true, false, false)) }, cat);
  assert.equal(s.step, 2);
  assert.deepEqual(buttonsOf(s, cat), ['back', 'next']);
  s = reduce(s, { type: 'press', id: 'next' }, cat);
  assert.equal(s.step, 3);

  // going back to a ticked step is allowed: it is not thrown forward again
  let b = reduce(s, { type: 'back' }, cat);
  b = reduce(b, { type: 'back' }, cat);
  assert.equal(b.step, 1);
  b = reduce(b, { type: 'status', status: guided(vxTicks(true, true, false, false)) }, cat);
  assert.equal(b.step, 1, 'it was already ticked: no jump');
  assert.equal(buttonsOf(b, cat)[b.cursor], 'next', 'ticked: the cursor is on NEXT, not on the download');

  // a check never blocks: NEXT works on a step that is not ticked
  assert.equal(reduce(s, { type: 'press', id: 'next' }, cat).step, 4);

  // the connector connects: HIT A BALL is offered at once
  s = reduce(s, { type: 'status', status: guided(vxTicks(true, true, true, true), { connected: true }) }, cat);
  assert.equal(s.linked, true);
  assert.equal(buttonsOf(s, cat)[s.cursor], 'to-hit');
});

test('ticks about another launch monitor are ignored', () => {
  let s = pick(start(), 'protee');
  s = reduce(s, { type: 'status', status: { connected: false, device: { id: 'garmin-r10' }, guide: { checks: vxTicks(true, true, true, false) } } }, cat);
  assert.equal(s.step, 0);
  assert.deepEqual(s.ticks, {});
  assert.deepEqual(ticksIn(null, 'protee-vx'), {});
});

// ---- v4:nova a launch monitor the game connects to by itself (the OpenLaunch NOVA): the steps
// follow the hub's own search (status.nova), with the ticks of a guided device

const NOVA = 'openlaunch-nova';
const UNIT = { key: 'b0100214', name: 'NOVA B0100214', serial: 'B0100214', model: 'NOVA', address: '192.168.1.50', port: 2921 };
const UNIT2 = { key: 'b0100999', name: 'Garage', serial: 'B0100999', model: 'NOVA', address: '192.168.1.51', port: 2921 };
// a status as lib/connect.js answers it for the NOVA route
function novaStatus(nova = {}, extra = {}) {
  const n = { on: true, state: 'searching', devices: [], device: null, picked: null, manual: null, connected: false, ...nova };
  const found = n.connected || n.devices.length > 0;
  const causes = {
    searching: { id: 'nova-searching', title: 'SEARCHING FOR YOUR NOVA...', help: 'It must be on, and on the same network as this PC.' },
    'not-found': { id: 'nova-not-found', title: 'NO NOVA FOUND YET', help: 'Is the NOVA on? Some routers block discovery: you can type the NOVA\'s address instead.' },
    'no-discovery': { id: 'nova-no-discovery', title: 'THIS PC CANNOT SEARCH THE NETWORK', help: 'Type the NOVA\'s address instead.' },
    choose: { id: 'nova-choose', title: `FOUND ${n.devices.length} NOVAS`, help: 'Choose yours.' },
    connecting: { id: 'nova-connecting', title: n.device && n.device.manual ? 'CONNECTING' : `FOUND: ${(n.device || n.devices[0] || {}).name}`.toUpperCase(), help: 'Connecting.' },
    unreachable: { id: n.device && n.device.manual ? 'nova-manual-failed' : 'nova-unreachable', title: n.device && n.device.manual ? 'NO NOVA AT THAT ADDRESS YET' : 'FOUND IT, BUT IT DID NOT ANSWER', help: 'The game keeps trying.' },
  };
  return {
    ok: true, connected: n.connected, state: n.connected ? 'connected' : 'waiting', source: n.connected ? 'nova' : null, ready: false,
    device: { id: NOVA, route: 'nova' }, nova: n,
    guide: { checks: [{ step: 0, ok: found }, { step: 1, ok: n.connected }] },
    cause: n.connected ? null : causes[n.state] || null,
    ...extra,
  };
}

test('the NOVA is one brand, one model: straight to its three steps, with nothing to type', () => {
  const dev = deviceOf(cat, NOVA);
  assert.equal(dev.route, 'nova');
  assert.equal(dev.tier, 'expected');
  assert.equal(dev.steps.length, 3);
  assert.deepEqual(dev.settings, []);
  assert.match(guideOf(dev).warning, /untested on a real NOVA/i, 'the wizard says it beside the steps');
  assert.deepEqual(guideOf(dev).checks.map((c) => [c.step, c.want]), [[0, 'found'], [1, 'connected']]);
  const s = pick(start(), 'openlaunch');
  assert.equal(s.screen, 'steps');
  assert.equal(s.deviceId, NOVA);
  assert.deepEqual(effect(s, 'save-device'), { type: 'save-device', id: NOVA }, 'choosing it is what starts the game\'s search');
  assert.deepEqual(buttonsOf(s, cat), ['back', 'next']);
  assert.equal(s.nova, null);
});

test('the NOVA\'s steps follow the search: searching, found with a tick, connected, then the test ball', () => {
  let s = pick(start(), 'openlaunch');

  // searching: nothing moves, the light waits
  let st = novaStatus();
  s = reduce(s, { type: 'status', status: st }, cat);
  assert.equal(s.step, 0);
  assert.deepEqual(cues(s), []);
  assert.deepEqual(s.nova, { state: 'searching', devices: [], ask: false, search: false, manual: null });
  assert.deepEqual(buttonsOf(s, cat), ['back', 'next'], 'no list and no address field while it searches');
  assert.deepEqual(lightOf(st), { tone: 'wait', title: 'SEARCHING FOR YOUR NOVA...', help: 'It must be on, and on the same network as this PC.' });

  // found: the first step ticks and the wizard moves on by itself, like a guided step
  st = novaStatus({ state: 'connecting', devices: [UNIT], device: { ...UNIT, manual: false } });
  s = reduce(s, { type: 'status', status: st }, cat);
  assert.equal(s.ticks[0], true);
  assert.equal(s.step, 1, 'on to "the game finds it by itself"');
  assert.deepEqual(cues(s), ['ui-tick']);
  assert.deepEqual(buttonsOf(s, cat), ['back', 'next'], 'one NOVA: nothing to choose');
  assert.deepEqual(lightOf(st), { tone: 'ok', title: 'FOUND: NOVA B0100214 ✓', help: 'Connecting.' });
  const same = reduce(s, { type: 'status', status: st }, cat);
  assert.equal(same.step, 1);
  assert.deepEqual(cues(same), [], 'the same answer again: no second sound');

  // connected: HIT A BALL is offered at once
  st = novaStatus({ state: 'connected', connected: true, devices: [UNIT], device: { ...UNIT, manual: false } });
  s = reduce(s, { type: 'status', status: st }, cat);
  assert.equal(s.linked, true);
  assert.equal(s.ticks[1], true);
  assert.deepEqual(buttonsOf(s, cat), ['back', 'to-hit']);
  assert.equal(buttonsOf(s, cat)[s.cursor], 'to-hit');
  assert.deepEqual(lightOf(st), { tone: 'ok', title: 'CONNECTED: NOVA B0100214 ✓', help: 'Hit a test ball to check it.' });
  assert.equal(lightOf(st, { screen: 'hit' }).help, 'Hit a ball.');
  assert.equal(lightOf({ ...st, ready: true }).help, 'The game is reading its shots.');

  // the existing test-ball step, unchanged
  s = reduce(s, { type: 'select', seq: 2 }, cat);
  assert.equal(s.screen, 'hit');
  assert.deepEqual(effect(s, 'probe'), { type: 'probe', on: true });
  s = reduce(s, { type: 'status', status: { ...st, probe: { on: true, shot: shot(3, { source: 'nova' }) } } }, cat);
  assert.equal(s.shot.seq, 3);
  assert.equal(s.shot.source, 'nova');
  assert.deepEqual(cues(s), ['ui-confirm']);
  assert.equal(shotText(s.shot).headline, 'WE SEE YOU: 142 MPH');
  const quiet = lightOf({ ...st, cause: { id: 'nova-no-shots', title: 'CONNECTED, BUT NO SHOT YET', help: 'Check the NOVA is ready.' } }, { screen: 'hit' });
  assert.equal(quiet.title, 'CONNECTED, BUT NO SHOT YET');

  // it drops while the steps are up: HIT A BALL goes away again, the light says why
  let back = reduce(reduce(s, { type: 'back' }, cat), { type: 'status', status: st }, cat);
  assert.equal(back.linked, true);
  const dropped = novaStatus({ state: 'unreachable', devices: [UNIT], device: { ...UNIT, manual: false } }, { cause: { id: 'nova-dropped', title: 'THE NOVA DISCONNECTED', help: 'The game is trying to reach it again by itself.' } });
  back = reduce(back, { type: 'status', status: dropped }, cat);
  assert.equal(back.linked, false);
  assert.equal(lightOf(dropped).tone, 'warn');
  assert.equal(lightOf(dropped).title, 'THE NOVA DISCONNECTED');
});

test('several NOVAs answer: a list to choose from, under the cursor, and the choice goes to the hub', () => {
  let s = pick(start(), 'openlaunch');
  let st = novaStatus({ state: 'choose', devices: [UNIT, UNIT2] });
  s = reduce(s, { type: 'status', status: st }, cat);
  assert.deepEqual(s.nova.devices, [
    { key: 'b0100214', label: 'NOVA B0100214', where: '192.168.1.50', on: false },
    { key: 'b0100999', label: 'Garage (B0100999)', where: '192.168.1.51', on: false },
  ], 'a name that does not carry the serial number gets it added');
  assert.equal(s.step, 1, 'found: the first step is ticked');
  assert.deepEqual(buttonsOf(s, cat), ['back', 'pick-0', 'pick-1', 'next']);
  assert.equal(buttonsOf(s, cat)[s.cursor], 'pick-0', 'the cursor is on the first of them');
  assert.deepEqual(lightOf(st), { tone: 'ok', title: 'FOUND 2 NOVAS ✓', help: 'Choose yours.' });
  const silent = lightOf(novaStatus({ state: 'unreachable', devices: [UNIT], device: { ...UNIT, manual: false } }));
  assert.deepEqual([silent.tone, silent.title], ['warn', 'FOUND IT, BUT IT DID NOT ANSWER'], 'found and not answering is not a tick');

  s = reduce(s, { type: 'move', dir: 'right' }, cat);
  assert.equal(buttonsOf(s, cat)[s.cursor], 'pick-1');
  s = reduce(s, { type: 'select' }, cat);
  assert.deepEqual(effect(s, 'nova'), { type: 'nova', body: { pick: 'b0100999' } });
  assert.deepEqual(cues(s), ['ui-confirm']);
  assert.equal(s.screen, 'steps', 'it stays on the steps: the hub connects, the status says when');
  assert.deepEqual(effect(reduce(s, { type: 'press', id: 'pick-0' }, cat), 'nova'), { type: 'nova', body: { pick: 'b0100214' } }, 'a click works the same');
  assert.equal(effect(reduce(s, { type: 'press', id: 'pick-7' }, cat), 'nova'), undefined, 'a button that is not there does nothing');

  // the hub connects to it: it is marked, the list stays (to change one's mind), HIT A BALL is under the cursor
  st = novaStatus({ state: 'connected', connected: true, devices: [UNIT, UNIT2], device: { ...UNIT2, manual: false }, picked: 'b0100999' });
  s = reduce(s, { type: 'status', status: st }, cat);
  assert.deepEqual(s.nova.devices.map((d) => d.on), [false, true]);
  assert.deepEqual(buttonsOf(s, cat), ['back', 'pick-0', 'pick-1', 'to-hit']);
  assert.equal(buttonsOf(s, cat)[s.cursor], 'to-hit');
  assert.equal(lightOf(st).title, 'CONNECTED: GARAGE ✓');
});

test('no NOVA answers: the reason in plain words, and a field for its address', () => {
  let s = pick(start(), 'openlaunch');
  s = reduce(s, { type: 'status', status: novaStatus() }, cat);
  s = reduce(s, { type: 'move', dir: 'left' }, cat);   // the player is on BACK when the search gives up
  let st = novaStatus({ state: 'not-found' });
  s = reduce(s, { type: 'status', status: st }, cat);
  assert.deepEqual(s.nova, { state: 'not-found', devices: [], ask: true, search: false, manual: null });
  assert.deepEqual(buttonsOf(s, cat), ['back', 'address', 'next']);
  assert.equal(buttonsOf(s, cat)[s.cursor], 'address', 'the field is where the cursor goes');
  assert.deepEqual(cues(s), [], 'the search giving up is not the player\'s action: no sound');
  assert.equal(lightOf(st).tone, 'warn');
  assert.equal(lightOf(st).title, 'NO NOVA FOUND YET');
  assert.match(lightOf(st).help, /routers block discovery/);
  assert.equal(s.step, 0, 'and nothing is ticked');

  // ENTER on the field: the page puts the caret in it (the typing is the page's, not the flow's)
  const ask = reduce(s, { type: 'select' }, cat);
  assert.deepEqual(effect(ask, 'ask-address'), { type: 'ask-address' });
  assert.deepEqual(cues(ask), ['ui-tick']);
  assert.equal(ask.screen, 'steps');
  // NEXT still works: a check never holds the player back
  assert.equal(reduce(s, { type: 'press', id: 'next' }, cat).step, 1);

  // an address is in force and has not connected: the field stays, with SEARCH AGAIN
  st = novaStatus({ state: 'unreachable', manual: '192.168.1.50:2921', device: { key: null, name: '192.168.1.50:2921', address: '192.168.1.50', port: 2921, manual: true } });
  s = reduce(s, { type: 'status', status: st }, cat);
  assert.deepEqual(s.nova, { state: 'unreachable', devices: [], ask: true, search: true, manual: '192.168.1.50:2921' });
  assert.deepEqual(buttonsOf(s, cat), ['back', 'address', 'search', 'next']);
  assert.equal(lightOf(st).title, 'NO NOVA AT THAT ADDRESS YET');
  assert.equal(lightOf(st).tone, 'warn');
  const again = reduce(s, { type: 'press', id: 'search' }, cat);
  assert.deepEqual(effect(again, 'nova'), { type: 'nova', body: { search: true } }, 'a search from the start (the hub lets the typed address go)');
  assert.deepEqual(cues(again), ['ui-confirm']);

  // the typed address connects: the field goes, HIT A BALL comes
  st = novaStatus({ state: 'connected', connected: true, manual: '192.168.1.50:2921', device: { key: null, name: '192.168.1.50:2921', address: '192.168.1.50', port: 2921, manual: true } });
  s = reduce(s, { type: 'status', status: st }, cat);
  assert.equal(s.nova.ask, false);
  assert.deepEqual(buttonsOf(s, cat), ['back', 'search', 'to-hit'], 'SEARCH AGAIN stays while a typed address is in force');
  assert.equal(buttonsOf(s, cat)[s.cursor], 'to-hit');
  assert.equal(lightOf(st).title, 'CONNECTED: 192.168.1.50:2921 ✓');
  assert.deepEqual(s.ticks, { 0: true, 1: true });

  // a PC that cannot search at all gets the field at once, and (v6) SEARCH AGAIN
  const blind = reduce(pick(start(), 'openlaunch'), { type: 'status', status: novaStatus({ state: 'no-discovery' }) }, cat);
  assert.deepEqual(buttonsOf(blind, cat), ['back', 'address', 'search', 'next']);
  assert.deepEqual(effect(reduce(blind, { type: 'press', id: 'search' }, cat), 'nova'), { type: 'nova', body: { search: true } });
});

test('v6: a NOVA that was found and does not answer, or that dropped, is no dead end: its address and SEARCH AGAIN', () => {
  for (const [name, st] of [
    ['found, not answering', novaStatus({ state: 'unreachable', devices: [UNIT], device: { ...UNIT, manual: false } })],
    ['connected, then dropped', novaStatus({ state: 'unreachable', everConnected: true, devices: [UNIT], device: { ...UNIT, manual: false } },
      { cause: { id: 'nova-dropped', title: 'THE NOVA DISCONNECTED', help: 'The game is trying to reach it again by itself.' } })],
  ]) {
    const s = reduce(pick(start(), 'openlaunch'), { type: 'status', status: st }, cat);
    assert.equal(s.nova.ask, true, `${name}: the address field`);
    assert.equal(s.nova.search, true, `${name}: SEARCH AGAIN`);
    assert.deepEqual(buttonsOf(s, cat).filter((b) => b === 'address' || b === 'search'), ['address', 'search'], name);
    const again = reduce(s, { type: 'press', id: 'search' }, cat);
    assert.deepEqual(effect(again, 'nova'), { type: 'nova', body: { search: true } }, name);
    assert.deepEqual(effect(reduce(s, { type: 'press', id: 'address' }, cat), 'ask-address'), { type: 'ask-address' }, name);
  }
  // connected again: both go (nothing typed is in force)
  const ok = reduce(pick(start(), 'openlaunch'), { type: 'status', status: novaStatus({ state: 'connected', connected: true, devices: [UNIT], device: { ...UNIT, manual: false } }) }, cat);
  assert.deepEqual([ok.nova.ask, ok.nova.search], [false, false]);
});

test('a status about another launch monitor, or without the search, leaves the NOVA\'s steps alone', () => {
  assert.equal(novaIn(null, NOVA), null);
  assert.equal(novaIn({ device: { id: NOVA } }, NOVA), null, 'no search in the status');
  assert.equal(novaIn(novaStatus({ state: 'choose', devices: [UNIT, UNIT2] }), 'garmin-r10'), null);
  let s = pick(start(), 'openlaunch');
  s = reduce(s, { type: 'status', status: { ...novaStatus({ state: 'choose', devices: [UNIT, UNIT2] }), device: { id: 'garmin-r10' } } }, cat);
  assert.equal(s.nova, null);
  assert.deepEqual(buttonsOf(s, cat), ['back', 'next']);
  // another launch monitor's steps never grow the NOVA's buttons
  let g = pick(start(), 'pitrac');
  g = reduce(g, { type: 'status', status: novaStatus({ state: 'not-found' }) }, cat);
  assert.equal(g.nova, null);
  assert.deepEqual(buttonsOf(g, cat), ['back', 'next']);
  // choosing another launch monitor after the NOVA forgets what the search said
  s = reduce(pick(start(), 'openlaunch'), { type: 'status', status: novaStatus({ state: 'not-found' }) }, cat);
  s = pick(reduce(s, { type: 'back' }, cat), 'pitrac');
  assert.equal(s.nova, null);
  // never more than one sound for one action, the NOVA's included
  let n = pick(start(), 'openlaunch');
  for (const a of [{ type: 'status', status: novaStatus({ state: 'choose', devices: [UNIT, UNIT2] }) }, { type: 'select' }, { type: 'move', dir: 'right' }, { type: 'select' },
    { type: 'status', status: novaStatus({ state: 'connected', connected: true, devices: [UNIT, UNIT2], device: UNIT }) }, { type: 'select', seq: 0 }]) {
    n = reduce(n, a, cat);
    assert.ok(cues(n).length <= 1, JSON.stringify(a.type));
  }
  assert.equal(n.screen, 'hit');
});
