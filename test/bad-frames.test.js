'use strict';
// A launch monitor's garbage never throws past its handler: lib/openconnect.js over a real
// socket (a frame cut off mid-way, objects of the wrong shape, nulls where objects go), and
// lib/nova.js's framer (bytes that are no JSON at all). The shot after the garbage is played.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { OpenConnectServer } = require('../lib/openconnect');
const { createJsonFramer } = require('../lib/nova');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => JSON.stringify({
  DeviceID: 'Test LM', Units: 'Yards', ShotNumber: n, APIversion: '1',
  BallData: { Speed: 140, SpinAxis: 0, TotalSpin: 2800, HLA: 0, VLA: 13 },
  ShotDataOptions: { ContainsBallData: true, ContainsClubData: false, LaunchMonitorIsReady: true, IsHeartBeat: false },
});

test('Open Connect: cut-off frames and wrongly shaped objects are answered, never thrown; the next shot plays', async (t) => {
  const oc = new OpenConnectServer(0);
  const shots = [], faults = [];
  oc.on('shot', (s) => shots.push(s));
  oc.on('fault', (e) => faults.push(e));
  oc.start();
  await new Promise((r) => oc.server.once('listening', r));
  const sock = net.connect(oc.server.address().port, '127.0.0.1');
  sock.on('error', () => {});
  t.after(() => { sock.destroy(); oc.server.close(); });
  await new Promise((r) => sock.once('connect', r));
  const garbage = [
    '{"DeviceID": "x", "BallData": {"Speed": 1',          // cut off mid-way ...
    '\n',
    '{"BallData": null, "ShotDataOptions": 7}',          // ... shapes that are not the protocol's
    '{"BallData": "fast", "ShotDataOptions": {"ContainsBallData": true}}',
    '{"BallData": {"Speed": "NaN", "VLA": null}, "ShotDataOptions": {"ContainsBallData": true, "IsHeartBeat": "yes"}}',
    '{"ClubData": [1, 2], "ShotDataOptions": null}',
    '{"\\u0000": {"\\"": "}"}}',
  ];
  for (const g of garbage) sock.write(`${g}\n`);
  sock.write(`${shot(9)}\n`);
  const end = Date.now() + 3000;
  while (Date.now() < end && !shots.some((s) => s.shotNumber === 9)) await sleep(10);
  assert.deepEqual(faults.map((e) => e.message), [], 'no handler threw');
  assert.ok(shots.some((s) => s.shotNumber === 9), 'the shot after the garbage is played');
});

test('NOVA framer: any bytes at all, never a throw, only whole objects out', () => {
  const f = createJsonFramer();
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < 2000; i++) {
    const n = Math.floor(rnd() * 40);
    const bytes = Buffer.from(Array.from({ length: n }, () => '{}[]":,\\ \nab1'.charCodeAt(Math.floor(rnd() * 14)) || 0));
    const out = f.push(rnd() < 0.5 ? bytes : bytes.toString('latin1'));
    for (const o of out) assert.ok(o && typeof o === 'object' && !Array.isArray(o));
  }
  const tail = f.push(`\n${shot(3)}\n`);
  assert.ok(tail.some((o) => o.ShotNumber === 3) || f.push(`\n${shot(4)}\n`).some((o) => o.ShotNumber === 4), 'it still reads a shot after all that');
});
