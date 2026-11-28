'use strict';
// v4:nova The NOVA client (lib/nova.js): the framing of its byte stream, the addresses it
// may connect to, and the client itself against a fake NOVA: a net server on this PC that
// pushes Open Connect JSON the way Open Launch's developer guide describes. Discovery is a
// function of the test's own, so those tests send no packet to the network. The last test
// is the exception: the real search (lib/mdns.js) on this PC's own multicast, on a port that
// is not the mDNS port, against a responder of the test; it is skipped where multicast does
// not work. No real NOVA was involved in any of this.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const nova = require('../lib/nova');
const mdns = require('../lib/mdns');
const { udpPort, responder, multicastOrSkip } = require('./helpers/mdns-responder');
const { fakeNova, fakeBrowse, service, shot } = require('./helpers/fake-nova');   // a NOVA as the developer guide describes it, and discovery as a function of the test

const { createJsonFramer, createNovaClient, parseAddress, usableAddress, deviceFrom, errorWords } = nova;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const quiet = { log() {}, warn() {}, error() {} };
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(10); }
  return false;
}

const numbers = (list) => list.map((o) => o.ShotNumber);

// ------------------------------------------------------------------ framing

test('framing: one object a line, two in one chunk, back to back, and no trailing newline', () => {
  const f = createJsonFramer();
  assert.deepEqual(numbers(f.push(`${shot(1)}\n`)), [1]);
  assert.deepEqual(numbers(f.push(`${shot(2)}\n${shot(3)}\n`)), [2, 3], 'two objects in one chunk');
  assert.deepEqual(numbers(f.push(`${shot(4)}${shot(5)}`)), [4, 5], 'back to back, no newline at all');
  assert.deepEqual(numbers(f.push(shot(6))), [6], 'no trailing newline: the closing brace ends it');
  assert.deepEqual(numbers(f.push(`\r\n\r\n  ${shot(7)}\r\n`)), [7], 'blank lines and carriage returns');
  assert.equal(f.pending, 0);
  assert.equal(f.stats.objects, 7);
  assert.equal(f.stats.dropped, 0);
});

test('framing: an object split across chunks, anywhere, also inside a string, an escape or a character', () => {
  const text = `${JSON.stringify({ DeviceID: 'NOVA "é" \\ {brace} }', ShotNumber: 9, BallData: { Speed: 101.5 } })}\n`;
  const bytes = Buffer.from(text, 'utf8');
  for (let cut = 1; cut < bytes.length; cut++) {
    const f = createJsonFramer();
    const first = f.push(bytes.subarray(0, cut));
    const second = f.push(bytes.subarray(cut));
    const all = [...first, ...second];
    assert.equal(all.length, 1, `cut at byte ${cut}`);
    assert.equal(all[0].DeviceID, 'NOVA "é" \\ {brace} }');
    assert.equal(all[0].BallData.Speed, 101.5);
  }
  // one byte at a time
  const f = createJsonFramer();
  const got = [];
  for (const b of Buffer.from(`${shot(1)}${shot(2)}\n${shot(3)}`)) got.push(...f.push(Buffer.from([b])));
  assert.deepEqual(numbers(got), [1, 2, 3]);
});

test('framing: an object spread over lines is one object', () => {
  const f = createJsonFramer();
  const pretty = JSON.stringify(JSON.parse(shot(4)), null, 2);
  assert.deepEqual(numbers(f.push(`${pretty}\n${pretty.replace('"ShotNumber": 4', '"ShotNumber": 5')}`)), [4, 5]);
  const half = Math.floor(pretty.length / 2);
  assert.deepEqual(f.push(pretty.slice(0, half)), []);
  assert.deepEqual(numbers(f.push(pretty.slice(half))), [4]);
});

test('framing: garbage is dropped and the shots around it are kept', () => {
  const f = createJsonFramer();
  assert.deepEqual(numbers(f.push(`hello\n${shot(1)}\nGET / HTTP/1.1\r\n\r\n${shot(2)}\n`)), [1, 2], 'noise between objects');
  assert.deepEqual(numbers(f.push(`\u0000\u0001�${shot(3)}trailing`)), [3], 'noise on the same line');
  assert.deepEqual(numbers(f.push(`{not json}\n${shot(4)}\n`)), [4], 'braces that hold no JSON');
  assert.deepEqual(f.push('[1, 2, 3]\n"text"\n42\nnull\n'), [], 'JSON that is not an object is not a message');
  assert.deepEqual(numbers(f.push(`[${shot(31)},${shot(32)}]\n`)), [31, 32], 'objects inside a list are taken one by one, as the Open Connect server reads them');
  assert.deepEqual(numbers(f.push(`{{{ an opening brace that never closes\n${shot(5)}\n`)), [5], 'a later whole line wins over an object that never closes');
  assert.deepEqual(numbers(f.push(`{"a": "an open string\n${shot(6)}\n${shot(7)}\n`)), [6, 7]);
  assert.deepEqual(numbers(f.push(`}}}}\n${shot(8)}\n`)), [8], 'closing braces with nothing open');
  assert.ok(f.stats.dropped >= 3);
  assert.equal(f.pending, 0);
});

test('framing: the stream is capped, a runaway is thrown away, and the next shot still arrives', () => {
  const f = createJsonFramer({ max: 4096, maxObject: 1024 });
  // an object that never closes, fed until it is over the cap
  assert.deepEqual(f.push('{"junk": "'), []);
  for (let i = 0; i < 50; i++) assert.deepEqual(f.push('x'.repeat(100)), []);
  assert.equal(f.stats.overflows, 1, 'over the cap: reset');
  assert.ok(f.pending < 4096);
  f.reset();
  assert.deepEqual(numbers(f.push(`${shot(1)}\n`)), [1]);
  // a whole object larger than any shot is not taken
  assert.deepEqual(f.push(`${JSON.stringify({ big: 'y'.repeat(2000) })}\n`), []);
  assert.deepEqual(numbers(f.push(`${shot(2)}\n`)), [2]);
  // the defaults
  assert.equal(nova.MAX_BUFFER, 1024 * 1024);
  const d = createJsonFramer();
  d.push('{"a":"');
  const block = 'z'.repeat(64 * 1024);
  for (let i = 0; i < 17; i++) d.push(block);
  assert.equal(d.stats.overflows, 1);
  assert.equal(d.pending, 0);
});

test('framing: noise never throws, and a long open object is not scanned again with every chunk', () => {
  let seed = 11;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
  const f = createJsonFramer();
  for (let i = 0; i < 2000; i++) {
    const b = Buffer.alloc(rnd() % 64);
    for (let j = 0; j < b.length; j++) b[j] = '{}"\\\n[]:,ax1 '.charCodeAt(rnd() % 14);
    assert.doesNotThrow(() => f.push(b));
  }
  assert.doesNotThrow(() => f.push(null));
  assert.doesNotThrow(() => f.push(undefined));
  f.reset();
  assert.deepEqual(numbers(f.push(`${shot(1)}\n`)), [1], 'and it still works afterwards');

  // 900 KB of one open object in 100-byte chunks: about 9000 pushes. Scanning from the start
  // each time would be billions of steps.
  const slow = createJsonFramer();
  const t0 = Date.now();
  slow.push('{"a":"');
  const piece = 'q'.repeat(100);
  for (let i = 0; i < 9000; i++) slow.push(piece);
  const out = slow.push('"}');
  assert.ok(Date.now() - t0 < 3000, `took ${Date.now() - t0} ms`);
  assert.deepEqual(out, [], 'larger than a message may be: closed, and not taken');
  // many false starts in one chunk: bounded work, then a clean slate
  const noisy = createJsonFramer();
  const t1 = Date.now();
  noisy.push('{\n{"a":1}\n'.repeat(6000));
  assert.ok(Date.now() - t1 < 3000, `took ${Date.now() - t1} ms`);
  assert.deepEqual(numbers(noisy.push(`${shot(2)}\n`)), [2]);
});

// ------------------------------------------------------------------ addresses

test('an address a player types: an IPv4 address or a host name, port 2921 unless one is given', () => {
  assert.deepEqual(parseAddress('192.168.1.50'), { host: '192.168.1.50', port: 2921, text: '192.168.1.50:2921' });
  assert.deepEqual(parseAddress('  192.168.1.50:3000 '), { host: '192.168.1.50', port: 3000, text: '192.168.1.50:3000' });
  assert.deepEqual(parseAddress('NOVA-0214.local'), { host: 'nova-0214.local', port: 2921, text: 'nova-0214.local:2921' });
  assert.equal(parseAddress('nova.local.:2921').host, 'nova.local');
  assert.equal(parseAddress('127.0.0.1').host, '127.0.0.1', 'a simulator on this PC is the player\'s own business');
  for (const bad of ['', '   ', null, undefined, '192.168.1', '192.168.1.256', '1.2.3.4.5', '0.0.0.0', '224.0.0.251', '255.255.255.255',
    '192.168.1.50:0', '192.168.1.50:70000', '192.168.1.50:abc', 'http://192.168.1.50', '192.168.1.50/x', 'a b', '-bad.local', 'bad-.local',
    'x'.repeat(300), '[::1]:2921', 'fe80::1', 'nova local', 'nova;rm -rf', '$(x)', 42, {}]) {
    assert.equal(parseAddress(bad), null, JSON.stringify(bad));
  }
});

test('an address from discovery: only one on this PC\'s networks or in a private range', () => {
  const nets = [{ address: '192.168.1.40', netmask: '255.255.255.0' }, { address: '203.0.113.5', netmask: '255.255.255.0' }];
  assert.equal(usableAddress('192.168.1.77', nets), true);
  assert.equal(usableAddress('10.0.0.9', nets), true, 'a private address on another subnet');
  assert.equal(usableAddress('169.254.10.2', nets), true, 'link-local');
  assert.equal(usableAddress('203.0.113.77', nets), true, 'public, but on this PC\'s own network');
  assert.equal(usableAddress('8.8.8.8', nets), false, 'a public address somewhere else: never');
  assert.equal(usableAddress('127.0.0.1', nets), false, 'loopback from the network: never');
  assert.equal(usableAddress('127.0.0.1', nets, { loopback: true }), true, 'unless the tests ask for it');
  for (const bad of ['0.0.0.0', '224.0.0.251', '255.255.255.255', 'nova.local', '', null, '1.2.3']) assert.equal(usableAddress(bad, nets), false, String(bad));

  const service = { name: 'NOVA B0100214', host: 'nova-0214.local', addresses: ['8.8.8.8', '10.0.0.9', '192.168.1.77'], port: 2921, txt: { serial: 'B0100214', model: 'NOVA', manufacturer: 'Open Launch', version: '1.2.3', hostname: 'nova-0214' } };
  const d = deviceFrom(service, nets);
  assert.deepEqual(d, {
    key: 'b0100214', name: 'NOVA B0100214', serial: 'B0100214', model: 'NOVA', maker: 'Open Launch', version: '1.2.3',
    host: 'nova-0214.local', address: '192.168.1.77', addresses: ['192.168.1.77', '10.0.0.9'], port: 2921,
  });
  assert.equal(deviceFrom({ ...service, addresses: ['8.8.8.8'] }, nets), null, 'no address the game may use: not a device');
  assert.equal(deviceFrom({ ...service, port: 0 }, nets), null);
  assert.equal(deviceFrom({ ...service, port: 70000 }, nets), null);
  assert.equal(deviceFrom(null, nets), null);
  // what a device says about itself is cut down to plain printable text
  const odd = deviceFrom({ name: `NOVA\u0000<script>${'x'.repeat(200)}`, addresses: ['192.168.1.77'], port: 2921, txt: { serial: true } }, nets);
  assert.equal(odd.name.length, 60);
  assert.ok(!/[^\x20-\x7e]/.test(odd.name));
  assert.equal(odd.serial, null);
  assert.equal(odd.key, odd.name.toLowerCase(), 'no serial: the name is the key');
  assert.match(errorWords('ECONNREFUSED', 'NOVA (192.168.1.77)'), /did not accept the connection/);
  assert.match(errorWords('TIMEOUT', '192.168.1.77:2921'), /^No answer from 192\.168\.1\.77:2921/);
  assert.match(errorWords('EWEIRD', 'x'), /failed \(EWEIRD\)/);
});

// ------------------------------------------------------------------ the client and a fake NOVA

const FAST = { log: quiet, loopback: true, settleMs: 20, backoffMs: [30, 30, 60], notFoundMs: 80, connectTimeoutMs: 400, steadyMs: 40, watchMs: 10000 };

function client(t, opts) {
  const objects = [], states = [];
  const c = createNovaClient({ ...FAST, ...opts, onObject: (obj, device) => objects.push({ obj, device }), onChange: () => { const s = c ? c.status().state : 'off'; if (states[states.length - 1] !== s) states.push(s); } });
  t.after(() => c.stop());
  return { c, objects, states };
}

test('the client finds the NOVA, connects out to it, and hands over every object however it is framed', async (t) => {
  const lm = await fakeNova(t);
  const browse = fakeBrowse([service(lm.port)]);
  const { c, objects, states } = client(t, { browse });
  assert.equal(c.status().state, 'off');
  c.start();
  assert.equal(c.status().state, 'searching');
  assert.equal(browse.calls[0].type, '_openapi-nova._tcp.local.', 'the service type the guide names');
  assert.ok(await until(() => c.connected));
  let st = c.status();
  assert.equal(st.state, 'connected');
  assert.equal(st.untested, true, 'it says so wherever it goes');
  assert.deepEqual(st.devices, [{ key: 'b0100sim', name: 'NOVA B0100SIM', serial: 'B0100SIM', model: 'NOVA', maker: 'Open Launch', version: 'simulator-2025-Dec-02', address: '127.0.0.1', port: lm.port }]);
  assert.deepEqual(st.device, { key: 'b0100sim', name: 'NOVA B0100SIM', serial: 'B0100SIM', address: '127.0.0.1', port: lm.port, manual: false });
  assert.equal(browse.live().length, 0, 'connected: the search is over');
  assert.deepEqual(states, ['searching', 'connecting', 'connected']);

  lm.send(`${shot(1)}\n`);                                   // the usual: one object, one newline
  assert.ok(await until(() => objects.length === 1));
  lm.send(`${shot(2)}\n${shot(3)}\n`);                       // two objects in one chunk
  assert.ok(await until(() => objects.length === 3));
  const four = shot(4);
  lm.send(four.slice(0, 57));                                // one object split across chunks
  await sleep(40);
  assert.equal(objects.length, 3, 'half an object is not an object');
  lm.send(`${four.slice(57)}\n`);
  assert.ok(await until(() => objects.length === 4));
  lm.send(shot(5));                                          // no trailing newline
  assert.ok(await until(() => objects.length === 5));
  lm.send(`\u0000garbage{{{ \n\n${shot(6)}\n[1,2]\n{broken}\n${shot(7)}`);   // garbage around two shots
  assert.ok(await until(() => objects.length === 7));
  assert.deepEqual(objects.map((o) => o.obj.ShotNumber), [1, 2, 3, 4, 5, 6, 7], 'in order, each once');
  assert.equal(objects[0].obj.BallData.Speed, 142.3);
  assert.equal(objects[0].device.name, 'NOVA B0100SIM');
  st = c.status();
  assert.equal(st.messages, 7);
  assert.ok(st.totals.objects === 7);

  await sleep(30);
  assert.equal(lm.received, 0, 'the API is receive-only: the game never writes to the NOVA');
  c.stop();
  assert.ok(await until(() => lm.clients.size === 0), 'stop closes the connection');
  assert.equal(c.status().state, 'off');
  assert.deepEqual(c.status().devices, []);
});

test('the client reconnects after the NOVA drops, and searches again when the address stops answering', async (t) => {
  let lm = await fakeNova(t);
  const first = lm.port;
  const browse = fakeBrowse([service(first)]);
  const { c, objects } = client(t, { browse });
  c.start();
  assert.ok(await until(() => c.connected));
  await sleep(60);   // a steady connection

  // the NOVA drops the connection and is still there: the same address is tried again
  lm.dropAll();
  assert.ok(await until(() => !c.connected));
  assert.equal(c.status().state, 'unreachable');
  assert.match(c.status().lastError.text, /NOVA B0100SIM \(127\.0\.0\.1\) closed the connection/);
  assert.equal(c.status().lastError.id, 'closed');
  assert.ok(await until(() => c.connected), 'back by itself');
  assert.equal(lm.connections, 2);
  assert.equal(c.status().lastError, null);
  lm.send(`${shot(1)}\n`);
  assert.ok(await until(() => objects.length === 1), 'and shots arrive on the new connection');

  // the NOVA goes away altogether: after two failed tries the network is searched again
  const searches = browse.calls.length;
  browse.auto = [];
  await sleep(60);
  await lm.close();
  assert.ok(await until(() => browse.live().length === 1), 'searching again');
  assert.ok(browse.calls.length > searches);
  assert.equal(c.status().state, 'unreachable');
  assert.ok(c.status().attempts >= 2);
  assert.match(c.status().lastError.text, /did not accept the connection|closed the connection/);

  // it comes back on another port (a new address, as far as the game can tell): the game follows it
  lm = await fakeNova(t);
  assert.notEqual(lm.port, first);
  browse.announce(service(lm.port));
  assert.ok(await until(() => c.connected && c.status().device.port === lm.port), 'connected at the new address');
  assert.equal(browse.live().length, 0);
  lm.send(`${shot(2)}\n`);
  assert.ok(await until(() => objects.length === 2));
  assert.equal(lm.received, 0);
});

test('several NOVAs: the game waits to be told which, and remembers', async (t) => {
  const a = await fakeNova(t), b = await fakeNova(t);
  const one = service(a.port, { name: 'NOVA B0100AAA', txt: { serial: 'B0100AAA' } });
  const two = service(b.port, { name: 'NOVA B0100BBB', txt: { serial: 'B0100BBB' } });
  const browse = fakeBrowse([one, two]);
  const { c } = client(t, { browse });
  c.start();
  assert.ok(await until(() => c.status().devices.length === 2));
  await sleep(80);
  assert.equal(c.status().state, 'choose');
  assert.equal(c.connected, false, 'it does not guess');
  assert.equal(a.connections + b.connections, 0);
  assert.equal(c.pick('no-such-key'), false);
  assert.equal(c.pick('B0100BBB'), true);
  assert.ok(await until(() => c.connected));
  assert.equal(c.status().device.serial, 'B0100BBB');
  assert.equal(c.picked, 'b0100bbb');
  assert.equal(b.connections, 1);
  assert.equal(a.connections, 0);
  // the other one, while connected: the game moves over
  assert.equal(c.pick('b0100aaa'), true);
  assert.ok(await until(() => c.connected && c.status().device.serial === 'B0100AAA'));
  assert.ok(await until(() => b.clients.size === 0), 'and lets go of the first');
  c.stop();

  // started again with the pick it was given before: no question asked
  const again = client(t, { browse: fakeBrowse([one, two]), pick: 'b0100bbb' });
  again.c.start();
  assert.ok(await until(() => again.c.connected));
  assert.equal(again.c.status().device.serial, 'B0100BBB');
});

test('a typed address: no search, straight to it; taking it back searches again', async (t) => {
  const lm = await fakeNova(t);
  const browse = fakeBrowse([]);
  const { c, objects } = client(t, { browse, manual: `127.0.0.1:${lm.port}` });
  c.start();
  assert.ok(await until(() => c.connected));
  assert.equal(browse.calls.length, 0, 'a typed address is not searched for');
  assert.deepEqual(c.status().device, { key: null, name: `127.0.0.1:${lm.port}`, serial: null, address: '127.0.0.1', port: lm.port, manual: true });
  assert.equal(c.manual, `127.0.0.1:${lm.port}`);
  lm.send(shot(1));
  assert.ok(await until(() => objects.length === 1));

  assert.equal(c.setManual('not an address'), false, 'not an address: nothing changes');
  assert.equal(c.connected, true);

  // an address where nothing answers: the game says so and keeps trying
  const gone = await fakeNova(t);
  const dead = gone.port;
  await gone.close();
  assert.equal(c.setManual(`127.0.0.1:${dead}`), true);
  assert.equal(c.connected, false);
  assert.ok(await until(() => c.status().state === 'unreachable'));
  assert.match(c.status().lastError.text, new RegExp(`127\\.0\\.0\\.1:${dead} is there but did not accept the connection`));
  assert.equal(browse.calls.length, 0, 'still no search: the player gave an address');
  assert.ok(await until(() => c.status().attempts >= 3), 'it keeps trying');

  // back to searching
  browse.auto = [service(lm.port)];
  assert.equal(c.setManual(null), true);
  assert.equal(c.manual, null);
  assert.ok(await until(() => c.connected && !c.status().device.manual));
  assert.equal(browse.calls.length, 1);
});

test('nothing found: searching, then "not found" after a while; no way to search is said in words', async (t) => {
  const browse = fakeBrowse([]);
  const { c, states } = client(t, { browse });
  c.start();
  assert.equal(c.status().state, 'searching');
  assert.equal(c.status().searching, true);
  assert.ok(await until(() => c.status().state === 'not-found'));
  assert.ok(await until(() => states.includes('not-found')), 'the change is announced, not only there when asked');
  assert.ok(c.status().searchingForMs >= 80);
  assert.equal(browse.live().length, 1, 'and it keeps searching');

  // a NOVA on an address the game will not use is not a NOVA to it
  browse.announce(service(2921, { addresses: ['8.8.8.8'] }));
  browse.announce(service(2921, { addresses: [] }));
  assert.deepEqual(c.status().devices, []);
  c.stop();
  assert.equal(browse.live().length, 0, 'stop ends the search');

  // discovery that cannot open a socket
  const blind = fakeBrowse([]);
  blind.state = { sockets: 0, reasons: ['another program holds the network discovery port (5353) for itself', 'this PC has no usable network address'] };
  const d = client(t, { browse: blind });
  d.c.start();
  assert.equal(d.c.status().state, 'no-discovery');
  assert.match(d.c.status().discovery.reason, /another program holds the network discovery port/);
  // and one that throws
  const e = client(t, { browse: () => { throw new Error('no dgram here'); } });
  assert.doesNotThrow(() => e.c.start());
  assert.equal(e.c.status().state, 'no-discovery');
  assert.equal(e.c.status().discovery.reason, 'no dgram here');
  // loopback is refused unless the test asks: a NOVA "found" at 127.0.0.1 is ignored by default
  const strict = fakeBrowse([service(2921)]);
  const s = client(t, { browse: strict, loopback: false });
  s.c.start();
  await sleep(60);
  assert.deepEqual(s.c.status().devices, []);
});

test('a connection that never opens times out, and stop() means no more tries', async (t) => {
  const sockets = [];
  const hang = () => { const s = new (require('node:events'))(); s.destroy = () => { s.destroyed = true; }; s.setKeepAlive = () => {}; sockets.push(s); return s; };
  const browse = fakeBrowse([service(2921)]);
  const { c } = client(t, { browse, connect: hang, connectTimeoutMs: 40 });
  c.start();
  assert.ok(await until(() => c.status().state === 'unreachable'));
  assert.match(c.status().lastError.text, /^No answer from NOVA B0100SIM \(127\.0\.0\.1\)/);
  assert.equal(sockets[0].destroyed, true);
  assert.ok(await until(() => sockets.length >= 3), 'tried again, with a wait in between');
  c.stop();
  const n = sockets.length;
  await sleep(150);
  assert.equal(sockets.length, n, 'stopped: nothing more is dialled');
  assert.ok(sockets.every((s) => s.destroyed));

  // a connect that throws is a failed try like any other
  const boom = client(t, { browse: fakeBrowse([service(2921)]), connect: () => { throw Object.assign(new Error('nope'), { code: 'EHOSTUNREACH' }); } });
  boom.c.start();
  assert.ok(await until(() => boom.c.status().state === 'unreachable'));
  assert.match(boom.c.status().lastError.text, /This PC cannot reach/);
});

test('the whole way with the real search: found on this PC\'s multicast, connected over the network address, a shot arrives', async (t) => {
  const net = await multicastOrSkip();
  if (net.skip) { t.skip(net.skip); return; }
  const { iface } = net;
  // a stand-in NOVA on this PC's network address (not loopback: the client refuses loopback
  // from discovery), announced by a responder on a port that is not the mDNS port and under
  // a service type of the test's own, so no real program takes it for a NOVA
  const lm = await fakeNova(t, 0, iface);
  const port = await udpPort();
  const type = '_simclash-nova-test._tcp.local.';
  const announced = { name: 'NOVA B0100E2E', host: 'nova-e2e.local', port: lm.port, txt: { serial: 'B0100E2E', model: 'NOVA', manufacturer: 'Open Launch', version: 'test' } };
  await responder(t, { port, iface, type, service: announced });
  const objects = [];
  const c = createNovaClient({
    log: quiet, type, settleMs: 100, backoffMs: [100, 200], notFoundMs: 5000,
    browse: (what, opts) => mdns.browse(what, { ...opts, port, queryAtMs: [0, 150, 400, 900], queryEveryMs: 1500 }),   // the real browser, on the test's port
    onObject: (obj) => objects.push(obj),
  });
  t.after(() => c.stop());
  c.start();
  assert.ok(await until(() => c.connected, 6000), `found and connected (${JSON.stringify(c.status())})`);
  const st = c.status();
  assert.deepEqual(st.device, { key: 'b0100e2e', name: 'NOVA B0100E2E', serial: 'B0100E2E', address: iface, port: lm.port, manual: false });
  assert.equal(st.devices[0].model, 'NOVA');
  assert.equal(st.devices[0].maker, 'Open Launch');
  assert.equal(st.discovery.ok, true);
  assert.equal(st.searching, false, 'connected: the sockets of the search are closed');
  lm.send(`${shot(1)}\n${shot(2)}`);
  assert.ok(await until(() => objects.length === 2));
  assert.equal(objects[0].BallData.Speed, 142.3);

  // the NOVA drops, and comes back on another port: the real search finds it again
  await lm.close();
  assert.ok(await until(() => !c.connected && c.status().searching, 4000), 'searching again after two failed tries');
  const back = await fakeNova(t, 0, iface);
  announced.port = back.port;
  assert.ok(await until(() => c.connected && c.status().device.port === back.port, 8000), 'followed to its new address');
  back.send(shot(3));
  assert.ok(await until(() => objects.length === 3));
  assert.equal(lm.received + back.received, 0);
});

test('v6: SEARCH AGAIN, when the player asks: after "this PC cannot search", and when the NOVA it found stops answering', async (t) => {
  // the search could not open a socket; the network comes up; the player asks again
  const blind = fakeBrowse([]);
  blind.state = { sockets: 0, reasons: ['this PC has no usable network address'] };
  const d = client(t, { browse: blind });
  d.c.start();
  assert.equal(d.c.status().state, 'no-discovery');
  blind.state = { sockets: 2, reasons: [] };
  assert.equal(d.c.searchAgain(), true);
  assert.equal(blind.calls.length, 2, 'a new search, not the dead one');
  assert.equal(blind.live().length, 1, 'and only one runs');
  assert.equal(d.c.status().state, 'searching');
  assert.equal(d.c.status().discovery.ok, true);

  // found, then it never answers: the player asks again and the game looks afresh
  const hang = () => { const s = new (require('node:events'))(); s.destroy = () => { s.destroyed = true; }; s.setKeepAlive = () => {}; return s; };
  const browse = fakeBrowse([service(2921)]);
  const u = client(t, { browse, connect: hang, connectTimeoutMs: 30 });
  u.c.start();
  assert.ok(await until(() => u.c.status().state === 'unreachable'));
  const before = browse.calls.length;
  assert.equal(u.c.searchAgain(), true);
  assert.ok(browse.calls.length > before, 'the network is asked again');
  assert.equal(u.c.status().attempts, 0, 'the waits start over');
  assert.equal(u.c.status().lastError, null);
  // a typed address in force is let go (SEARCH AGAIN always meant that)
  assert.equal(u.c.setManual('127.0.0.1:9'), true);
  assert.equal(u.c.searchAgain(), true);
  assert.equal(u.c.status().manual, null);
  // off: nothing to search with
  u.c.stop();
  assert.equal(u.c.searchAgain(), false);
});
