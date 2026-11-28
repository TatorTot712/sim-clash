'use strict';
// The Open Connect server (lib/openconnect.js) over a real local socket: replies stay
// GSPro-shaped and name Open-Birdie, so a launch monitor can show what it's connected to.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { OpenConnectServer, SIMULATOR_NAME } = require('../lib/openconnect');

// Every JSON reply the server sends, until `count` have arrived.
function collect(sock, count) {
  return new Promise((resolve) => {
    let buf = '';
    const replies = [];
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      // replies are bare objects back to back
      for (let end = buf.indexOf('}{'); end >= 0 || buf.endsWith('}'); end = buf.indexOf('}{')) {
        const cut = end >= 0 ? end + 1 : buf.length;
        replies.push(JSON.parse(buf.slice(0, cut)));
        buf = buf.slice(cut);
        if (end < 0) break;
      }
      if (replies.length >= count) resolve(replies);
    });
  });
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('Square gets Ready in addition to the usual player updates', { timeout: 5000 }, async (t) => {
  const oc = new OpenConnectServer(0);
  oc.start();
  await new Promise((resolve) => oc.server.once('listening', resolve));
  t.after(() => oc.server.close());
  const sock = net.connect(oc.server.address().port, '127.0.0.1');
  t.after(() => sock.destroy());
  const replies = collect(sock, 4);
  oc.once('shot', () => oc.setPlayer({ DistanceToTarget: 40 }));
  await new Promise((resolve) => sock.once('connect', resolve));
  sock.write(JSON.stringify({ DeviceID: 'SquareGolf', ShotNumber: 1, BallData: { Speed: 60 } }));
  const messages = await replies;
  const clubUpdate = collect(sock, 1);
  oc.setPlayer({ Club: 'PW' });
  assert.deepEqual(messages.map(({ Code }) => Code), [201, 200, 201, 202]);
  assert.deepEqual(messages[2].Player, { Handed: 'RH', Club: 'DR', DistanceToTarget: 40 });
  assert.deepEqual(messages[3], { Code: 202, Message: 'Ready' });
  assert.deepEqual((await clubUpdate)[0].Player, { Handed: 'RH', Club: 'PW', DistanceToTarget: 40 });
});

test('replies keep the GSPro shape and name the simulator', async (t) => {
  const oc = new OpenConnectServer(0);
  oc.start();
  await new Promise((resolve) => oc.server.once('listening', resolve));
  t.after(() => oc.server.close());
  const sock = net.connect(oc.server.address().port, '127.0.0.1');
  t.after(() => sock.destroy());
  const replies = collect(sock, 2);
  await new Promise((resolve) => sock.once('connect', resolve));
  sock.write(JSON.stringify({ DeviceID: 'test', ShotNumber: 1, ShotDataOptions: { IsHeartBeat: true } }));
  const [greeting, heartbeat] = await replies;
  assert.equal(SIMULATOR_NAME, 'Open-Birdie');
  assert.equal(greeting.Code, 201);
  assert.equal(greeting.Message, 'GSPro Player Information', 'GSPro clients key on the code and message');
  assert.equal(greeting.Player.Club, 'DR');
  assert.equal(greeting.Simulator, 'Open-Birdie');
  assert.deepEqual(heartbeat, { Code: 200, Message: 'Heartbeat OK', Simulator: 'Open-Birdie' });
});

// OpenFlight changes club on its own side and applies the Club of every 201: once it has
// said who it is, a distance update does not repeat our club, and a club pick is sent once.
test('OpenFlight: distance updates leave the club alone; a club pick is sent once', async (t) => {
  const oc = new OpenConnectServer(0);
  oc.start();
  await new Promise((resolve) => oc.server.once('listening', resolve));
  t.after(() => oc.server.close());
  const sock = net.connect(oc.server.address().port, '127.0.0.1');
  t.after(() => sock.destroy());
  const replies = collect(sock, 4);
  await new Promise((resolve) => sock.once('connect', resolve));
  sock.write(JSON.stringify({ DeviceID: 'OpenFlight', ShotNumber: 0, ShotDataOptions: { IsHeartBeat: true, LaunchMonitorIsReady: true } }));
  await sleep(200);                                            // the greeting and the heartbeat's reply first
  oc.setPlayer({ DistanceToTarget: 172 });                     // after a shot
  await sleep(120);
  oc.setPlayer({ Club: 'I7' });                                // picked in Open-Birdie
  const [greeting, , distance, club] = await replies;
  assert.equal(greeting.Player.Club, 'DR');
  assert.deepEqual(distance.Player, { Handed: 'RH', DistanceToTarget: 172 }, 'no Club: the monitor keeps its own');
  assert.deepEqual(club.Player, { Handed: 'RH', Club: 'I7' });
});

// Every other connector is sent what GSPro sends: the whole player in every 201 (one
// connector reads Player.Club of every 201 without checking that it is there).
test('any other connector gets the whole player in every 201', async (t) => {
  const oc = new OpenConnectServer(0);
  oc.start();
  await new Promise((resolve) => oc.server.once('listening', resolve));
  t.after(() => oc.server.close());
  const sock = net.connect(oc.server.address().port, '127.0.0.1');
  t.after(() => sock.destroy());
  const replies = collect(sock, 3);
  await new Promise((resolve) => sock.once('connect', resolve));
  await sleep(120);
  oc.setPlayer({ DistanceToTarget: 172 });
  await sleep(120);
  oc.setPlayer({ Club: '7i' });
  const [greeting, distance, club] = await replies;
  assert.deepEqual(greeting.Player, { Handed: 'RH', Club: 'DR', DistanceToTarget: 1 }, 'never a distance of 0: connectors read that as "do not arm"');
  assert.deepEqual(distance.Player, { Handed: 'RH', Club: 'DR', DistanceToTarget: 172 });
  assert.deepEqual(club.Player, { Handed: 'RH', Club: 'I7', DistanceToTarget: 172 });
});

test('Square gets Ready on the new socket after reconnecting and resending', { timeout: 5000 }, async (t) => {
  const oc = new OpenConnectServer(0);
  oc.start();
  await new Promise((resolve) => oc.server.once('listening', resolve));
  t.after(() => oc.server.close());
  const played = [];
  oc.on('shot', (shot) => played.push(shot.shotNumber));
  const shot = JSON.stringify({ DeviceID: 'SquareGolf', ShotNumber: 5, BallData: { Speed: 60 } });
  const port = oc.server.address().port;

  const first = net.connect(port, '127.0.0.1');
  t.after(() => first.destroy());
  const firstReplies = collect(first, 2);
  first.write(shot);
  assert.deepEqual((await firstReplies).map(({ Code }) => Code), [201, 200]);
  const disconnected = new Promise((resolve) => oc.once('disconnected', resolve));
  first.destroy();
  await disconnected;

  const second = net.connect(port, '127.0.0.1');
  t.after(() => second.destroy());
  const replies = collect(second, 3);
  second.write(shot);
  const messages = await replies;
  assert.deepEqual(messages.map(({ Code }) => Code), [201, 200, 202]);
  assert.deepEqual(messages[2], { Code: 202, Message: 'Ready' });
  assert.deepEqual(played, [5]);
});

// A launch monitor that resends a shot after a dropped link (OpenFlight, when the
// network switches) must not have it played twice; a new shot still plays.
test('a resent shot is acknowledged but played once', async (t) => {
  const oc = new OpenConnectServer(0);
  oc.start();
  await new Promise((resolve) => oc.server.once('listening', resolve));
  t.after(() => oc.server.close());
  const shots = [];
  const dupes = [];
  oc.on('shot', (s) => shots.push(s.shotNumber));
  oc.on('duplicate', (d) => dupes.push(d.shotNumber));
  const shot = (n, speed = 140) => JSON.stringify({
    DeviceID: 'OpenFlight', ShotNumber: n, Units: 'Yards',
    BallData: { Speed: speed, VLA: 12, HLA: 0, TotalSpin: 2500, SpinAxis: 0 },
    ShotDataOptions: { ContainsBallData: true },
  });
  // first link: the shot arrives, then the link dies
  const a = net.connect(oc.server.address().port, '127.0.0.1');
  t.after(() => a.destroy());
  const aReplies = collect(a, 2);
  await new Promise((resolve) => a.once('connect', resolve));
  a.write(shot(5));
  const [, ackA] = await aReplies;
  assert.equal(ackA.Message, 'Shot received successfully');
  a.destroy();
  // second link: the same shot again, then the next one
  const b = net.connect(oc.server.address().port, '127.0.0.1');
  t.after(() => b.destroy());
  const bReplies = collect(b, 3);
  await new Promise((resolve) => b.once('connect', resolve));
  b.write(shot(5));
  await new Promise((resolve) => setTimeout(resolve, 30));
  b.write(shot(6, 150));
  const [, ackB, ackNext] = await bReplies;
  assert.equal(ackB.Code, 200, 'the resend is still acknowledged, so it stops');
  assert.equal(ackNext.Code, 200);
  assert.deepEqual(shots, [5, 6]);
  assert.deepEqual(dupes, [5]);
});

test('resend check: same number with different data, unnumbered shots, and old shots all play', () => {
  const oc = new OpenConnectServer(0);
  const ball = { Speed: 140 };
  assert.equal(oc._isResend({ DeviceID: 'x', ShotNumber: 1, BallData: ball }, 0), false);
  assert.equal(oc._isResend({ DeviceID: 'x', ShotNumber: 1, BallData: { Speed: 141 } }, 10), false);
  assert.equal(oc._isResend({ DeviceID: 'x', ShotNumber: 0, BallData: ball }, 20), false);
  assert.equal(oc._isResend({ DeviceID: 'x', ShotNumber: 0, BallData: ball }, 30), false);
  assert.equal(oc._isResend({ DeviceID: 'x', ShotNumber: 2, BallData: ball }, 40), false);
  assert.equal(oc._isResend({ DeviceID: 'x', ShotNumber: 2, BallData: ball }, 40 + 61000), false);
});
