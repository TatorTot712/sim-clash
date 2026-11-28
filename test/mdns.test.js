'use strict';
// v4:nova The DNS-SD browser (lib/mdns.js): the packet builder and parser against hand-built
// buffers (compressed names, packets cut short, garbage), the browser against a dgram of
// the test's own, and once for real: a tiny responder on this PC's own multicast, on a port
// that is not the mDNS port. That last one is skipped where multicast does not work.

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const mdns = require('../lib/mdns');
const { udpPort, responder, multicastOrSkip } = require('./helpers/mdns-responder');

// browse() stops on a timer that does not keep Node alive (lib/mdns.js: the game must be able
// to quit while a search is running). With nothing else pending (Node 22 on a clean machine:
// GitHub's runner) the process ran out of work while a test was still waiting on that timer,
// and the test and every one after it in this file was cancelled. An ordinary timer holds the
// process open until the file is done.
const keepAlive = setInterval(() => {}, 250);
after(() => clearInterval(keepAlive));

const { TYPE } = mdns;
const NOVA = '_openapi-nova._tcp.local';
const NETS = { 'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.40', netmask: '255.255.255.0', internal: false }], Loopback: [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.0.0.0', internal: true }] };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(10); }
  return false;
}

// ---- a response written out by hand, with the name compression a real responder uses
function handBuilt() {
  const bytes = [];
  const at = () => bytes.length;
  const put = (...b) => bytes.push(...b);
  const u16 = (n) => put((n >> 8) & 255, n & 255);
  const u32 = (n) => put((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  const label = (s) => { const b = Buffer.from(s, 'utf8'); put(b.length, ...b); };
  const ptr = (offset) => put(0xc0 | (offset >> 8), offset & 255);
  // header: a response, 1 answer, 3 additionals
  u16(0); u16(0x8400); u16(0); u16(1); u16(0); u16(3);
  // answer: _openapi-nova._tcp.local PTR "NOVA B0100SIM".<that name>
  const typeAt = at();
  label('_openapi-nova'); label('_tcp'); const localAt = at(); label('local'); put(0);
  u16(TYPE.PTR); u16(1); u32(4500);
  const ptrLen = at(); u16(0);
  const instanceAt = at();
  label('NOVA B0100SIM'); ptr(typeAt);
  bytes[ptrLen] = ((at() - instanceAt) >> 8) & 255; bytes[ptrLen + 1] = (at() - instanceAt) & 255;
  // additional: <instance> SRV 0 0 2921 sim-host.local (the cache-flush bit set, as mDNS does)
  ptr(instanceAt); u16(TYPE.SRV); u16(0x8001); u32(120);
  const srvLen = at(); u16(0);
  const srvAt = at();
  u16(0); u16(0); u16(2921);
  const hostAt = at();
  label('sim-host'); ptr(localAt);
  bytes[srvLen + 1] = at() - srvAt;
  // additional: <instance> TXT
  ptr(instanceAt); u16(TYPE.TXT); u16(0x8001); u32(4500);
  const txtLen = at(); u16(0);
  const txtAt = at();
  for (const s of ['model=NOVA', 'manufacturer=Open Launch', 'serial=B0100SIM', 'hostname=sim-host', 'version=simulator-2025-Dec-02', 'flag', 'Serial=SECOND']) label(s);
  bytes[txtLen + 1] = at() - txtAt;
  // additional: sim-host.local A 192.168.1.77
  ptr(hostAt); u16(TYPE.A); u16(0x8001); u32(120); u16(4); put(192, 168, 1, 77);
  return Buffer.from(bytes);
}

test('a query is the bytes the RFC says: one PTR question, the "answer me directly" bit when asked for', () => {
  const q = mdns.buildQuery('_openapi-nova._tcp.local.');
  const want = Buffer.concat([
    Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]),
    Buffer.from([13]), Buffer.from('_openapi-nova'), Buffer.from([4]), Buffer.from('_tcp'), Buffer.from([5]), Buffer.from('local'), Buffer.from([0]),
    Buffer.from([0, 12, 0, 1]),
  ]);
  assert.deepEqual(q, want);
  const direct = mdns.buildQuery('_openapi-nova._tcp.local', { unicast: true });
  assert.equal(direct.readUInt16BE(direct.length - 2), 0x8001);
  const parsed = mdns.parsePacket(direct);
  assert.equal(parsed.response, false);
  assert.deepEqual(parsed.questions, [{ name: NOVA, labels: ['_openapi-nova', '_tcp', 'local'], type: TYPE.PTR, unicast: true }]);
  assert.throws(() => mdns.encodeName('x'.repeat(64) + '.local'), /63 bytes/);
  assert.throws(() => mdns.encodeName(Array(8).fill('y'.repeat(40)).join('.')), /255 bytes/);
});

test('a hand-built response with compressed names is read: PTR, SRV, TXT, A', () => {
  const msg = mdns.parsePacket(handBuilt());
  assert.equal(msg.response, true);
  assert.equal(msg.truncated, false);
  assert.equal(msg.answers.length, 1);
  assert.equal(msg.additionals.length, 3);
  const [p] = msg.answers;
  assert.equal(p.name, NOVA);
  assert.equal(p.type, TYPE.PTR);
  assert.equal(p.ttl, 4500);
  assert.equal(p.data.name, `NOVA B0100SIM.${NOVA}`);
  assert.deepEqual(p.data.labels, ['NOVA B0100SIM', '_openapi-nova', '_tcp', 'local'], 'the instance is one label, spaces and all');
  const [s, t, a] = msg.additionals;
  assert.equal(s.name, `NOVA B0100SIM.${NOVA}`, 'a name that is only a pointer');
  assert.equal(s.flush, true);
  assert.deepEqual(s.data, { priority: 0, weight: 0, port: 2921, target: 'sim-host.local' });
  assert.deepEqual(t.data, { model: 'NOVA', manufacturer: 'Open Launch', serial: 'B0100SIM', hostname: 'sim-host', version: 'simulator-2025-Dec-02', flag: true }, 'keys in lower case; the first of a repeated key counts');
  assert.equal(a.name, 'sim-host.local');
  assert.equal(a.data, '192.168.1.77');
});

test('what the builder writes, the parser reads back', () => {
  const packet = mdns.encodePacket({
    response: true,
    answers: [{ name: NOVA, type: TYPE.PTR, ttl: 10, data: `NOVA B0100214.${NOVA}` }],
    additionals: [
      { name: `NOVA B0100214.${NOVA}`, type: TYPE.SRV, flush: true, data: { port: 2921, target: 'nova-0214.local' } },
      { name: `NOVA B0100214.${NOVA}`, type: TYPE.TXT, data: { serial: 'B0100214', model: 'NOVA' } },
      { name: 'nova-0214.local', type: TYPE.A, data: '10.0.0.9' },
    ],
  });
  const msg = mdns.parsePacket(packet);
  assert.equal(msg.answers[0].data.name, `NOVA B0100214.${NOVA}`);
  assert.equal(msg.additionals[0].data.port, 2921);
  assert.deepEqual(msg.additionals[1].data, { serial: 'B0100214', model: 'NOVA' });
  assert.equal(msg.additionals[2].data, '10.0.0.9');
});

test('a packet cut short anywhere, a name that points at itself, and noise never throw', () => {
  const whole = handBuilt();
  for (let n = 0; n <= whole.length; n++) {
    const msg = mdns.parsePacket(whole.subarray(0, n));
    if (n < 12) assert.equal(msg, null, `${n} bytes is not a message`);
    else if (n < whole.length) {
      assert.equal(msg.truncated, true, `cut at ${n}`);
      assert.ok(msg.answers.length + msg.additionals.length < 4);
    }
  }
  assert.equal(mdns.parsePacket(whole.subarray(0, whole.length - 3)).additionals.length, 2, 'what was whole before the cut is kept');

  // a name whose pointer points at itself, and two that point at each other
  const loop = Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0xc0, 12, 0, 12, 0, 1, 0, 0, 0, 1, 0, 2, 0xc0, 12]);
  assert.deepEqual(mdns.parsePacket(loop).answers, []);
  const pair = Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0xc0, 14, 0xc0, 12, 0, 12, 0, 1, 0, 0, 0, 1, 0, 0]);
  assert.deepEqual(mdns.parsePacket(pair).answers, []);
  // a count that promises more records than there are bytes
  const greedy = Buffer.from([0, 0, 0x84, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0]);
  assert.equal(mdns.parsePacket(greedy).truncated, true);
  // a record whose length runs past the end
  const long = Buffer.concat([whole.subarray(0, whole.length - 6), Buffer.from([0xff, 0xff, 1, 2, 3, 4])]);
  assert.equal(mdns.parsePacket(long).additionals.length, 2);

  assert.equal(mdns.parsePacket(null), null);
  assert.equal(mdns.parsePacket('not a buffer'), null);
  assert.equal(mdns.parsePacket(Buffer.alloc(mdns.MAX_PACKET + 1)), null, 'larger than any mDNS message');
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
  for (let i = 0; i < 3000; i++) {
    const b = Buffer.alloc(rnd() % 200);
    for (let j = 0; j < b.length; j++) b[j] = rnd() & 255;
    if (b.length > 3 && i % 2) { b[2] = 0x84; b[3] = 0; }
    assert.doesNotThrow(() => mdns.parsePacket(b));
  }
});

test('this PC\'s networks, and what is on them', () => {
  const nets = mdns.networks(NETS);
  assert.deepEqual(nets, [{ address: '192.168.1.40', netmask: '255.255.255.0' }], 'never an internal interface');
  assert.equal(mdns.onLink('192.168.1.77', nets), true);
  assert.equal(mdns.onLink('192.168.2.77', nets), false);
  assert.equal(mdns.onLink('8.8.8.8', nets), false);
  assert.equal(mdns.onLink('not an address', nets), false);
  assert.deepEqual(mdns.networks({}), []);
});

// ---- the browser, on a dgram of the test's own
function fakeDgram({ failGroup = null, failOwn = null } = {}) {
  const sockets = [];
  return {
    sockets,
    createSocket(opts) {
      const s = new EventEmitter();
      Object.assign(s, {
        opts, sent: [], members: [], closed: false, bound: null, iface: null,
        bind(port, address, cb) {
          if (typeof address === 'function') { cb = address; address = undefined; }
          s.bound = { port, address };
          const fail = opts.reuseAddr ? failGroup : failOwn;
          setImmediate(() => { if (fail) s.emit('error', Object.assign(new Error(fail), { code: fail })); else cb(); });
        },
        addMembership(group, iface) { s.members.push(iface || 'default'); },
        setMulticastTTL() {}, setMulticastLoopback() {},
        setMulticastInterface(a) { s.iface = a; },
        send(buf, offset, length, port, address, cb) { s.sent.push({ msg: mdns.parsePacket(Buffer.from(buf)), port, address, iface: s.iface }); if (cb) setImmediate(cb); },
        close() { s.closed = true; },
      });
      sockets.push(s);
      return s;
    },
  };
}
const FROM = { address: '192.168.1.77', port: 5353 };
const asked = (sock, type) => sock.sent.some((x) => x.msg.questions.some((q) => q.type === type));

test('the browser asks on every socket, follows a PTR to its SRV, TXT and address, and reports the service once', async (t) => {
  const net = fakeDgram();
  const found = [], lost = [];
  const b = mdns.browse('_openapi-nova._tcp.local.', { dgram: net, interfaces: NETS, onFound: (s) => found.push(s), onLost: (s) => lost.push(s), queryAtMs: [], queryEveryMs: 0 });
  t.after(() => b.stop());
  await until(() => net.sockets.every((s) => s.sent.length));
  const [group, own] = net.sockets;
  assert.equal(net.sockets.length, 2, 'one socket for the group, one per network of this PC');
  assert.deepEqual(group.bound, { port: 5353, address: undefined });
  assert.equal(group.opts.reuseAddr, true);
  assert.deepEqual(group.members, ['192.168.1.40'], 'a member of the group on the network interface, not on loopback');
  assert.deepEqual(own.bound, { port: 0, address: '192.168.1.40' }, 'the second socket is bound to one address, on a port of its own');
  assert.deepEqual(group.sent[0].msg.questions, [{ name: NOVA, labels: NOVA.split('.'), type: TYPE.PTR, unicast: false }]);
  assert.equal(group.sent[0].address, '224.0.0.251');
  assert.equal(group.sent[0].port, 5353);
  assert.equal(own.sent[0].msg.questions[0].unicast, true, 'the socket on its own port asks to be answered directly');
  assert.equal(b.state().sockets, 2);
  assert.equal(b.state().listening, true);

  // a bare PTR: the browser asks for the rest
  const instance = `NOVA B0100214.${NOVA}`;
  own.emit('message', mdns.encodePacket({ response: true, answers: [{ name: NOVA, type: TYPE.PTR, data: instance }] }), FROM);
  assert.ok(await until(() => asked(own, TYPE.SRV) && asked(own, TYPE.TXT)), 'no SRV came with it: asked for');
  assert.equal(found.length, 0);
  own.emit('message', mdns.encodePacket({ response: true, answers: [
    { name: instance, type: TYPE.SRV, data: { port: 2921, target: 'nova-0214.local' } },
    { name: instance, type: TYPE.TXT, data: { serial: 'B0100214', model: 'NOVA', manufacturer: 'Open Launch' } },
  ] }), FROM);
  assert.ok(await until(() => asked(own, TYPE.A)), 'no address came with it: asked for');
  group.emit('message', mdns.encodePacket({ response: true, answers: [{ name: 'nova-0214.local', type: TYPE.A, flush: true, data: '192.168.1.77' }] }), FROM);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0], {
    name: 'NOVA B0100214', fullname: instance, type: NOVA, host: 'nova-0214.local',
    addresses: ['192.168.1.77'], port: 2921, txt: { serial: 'B0100214', model: 'NOVA', manufacturer: 'Open Launch' },
  });
  assert.deepEqual(b.services(), found);

  // the same answer again is not news; a new address is
  group.emit('message', mdns.encodePacket({ response: true, answers: [{ name: 'nova-0214.local', type: TYPE.A, flush: true, data: '192.168.1.77' }] }), FROM);
  assert.equal(found.length, 1);
  group.emit('message', mdns.encodePacket({ response: true, answers: [{ name: 'nova-0214.local', type: TYPE.A, flush: true, data: '192.168.1.78' }] }), FROM);
  assert.equal(found.length, 2);
  assert.deepEqual(found[1].addresses, ['192.168.1.78'], 'the cache-flush bit replaces the old address');

  // goodbye (a PTR with a time to live of zero)
  group.emit('message', mdns.encodePacket({ response: true, answers: [{ name: NOVA, type: TYPE.PTR, ttl: 0, data: instance }] }), FROM);
  assert.equal(lost.length, 1);
  assert.equal(lost[0].name, 'NOVA B0100214');
  assert.deepEqual(b.services(), []);

  b.stop();
  assert.ok(net.sockets.every((s) => s.closed), 'stop closes every socket');
  assert.deepEqual(await b.done, []);
});

test('the browser ignores other services, strangers, queries and broken packets', async (t) => {
  const net = fakeDgram();
  const found = [];
  const b = mdns.browse(NOVA, { dgram: net, interfaces: NETS, onFound: (s) => found.push(s), queryAtMs: [], queryEveryMs: 0 });
  t.after(() => b.stop());
  await until(() => net.sockets.every((s) => s.sent.length));
  const [group] = net.sockets;
  const instance = `NOVA B0100214.${NOVA}`;
  const whole = (extra = {}) => mdns.encodePacket({
    response: true,
    answers: [{ name: NOVA, type: TYPE.PTR, data: instance }],
    additionals: [{ name: instance, type: TYPE.SRV, data: { port: 2921, target: 'nova-0214.local' } }, { name: 'nova-0214.local', type: TYPE.A, data: '192.168.1.77' }],
    ...extra,
  });
  group.emit('message', whole(), { address: '192.168.1.77', port: 40000 });
  assert.equal(found.length, 0, 'not from the mDNS port: not an mDNS answer');
  group.emit('message', whole(), { address: '203.0.113.9', port: 5353 });
  assert.equal(found.length, 0, 'not from one of this PC\'s networks');
  group.emit('message', whole(), { address: '127.0.0.1', port: 5353 });
  assert.equal(found.length, 0, 'nor from loopback, unless asked for');
  group.emit('message', whole({ response: false }), FROM);
  assert.equal(found.length, 0, 'a query that carries records is not an answer');
  // a printer, a speaker and a NOVA of another service type: none of ours
  group.emit('message', mdns.encodePacket({ response: true,
    answers: [{ name: '_ipp._tcp.local', type: TYPE.PTR, data: 'Printer._ipp._tcp.local' }, { name: NOVA, type: TYPE.PTR, data: 'NOVA B0100214._openlaunch-ws._tcp.local' }],
    additionals: [{ name: 'Printer._ipp._tcp.local', type: TYPE.SRV, data: { port: 631, target: 'printer.local' } }, { name: 'printer.local', type: TYPE.A, data: '192.168.1.9' }],
  }), FROM);
  assert.equal(found.length, 0);
  assert.deepEqual(b.services(), []);
  for (const junk of [Buffer.alloc(0), Buffer.from('hello'), handBuilt().subarray(0, 40), Buffer.alloc(64, 0xff), null]) {
    assert.doesNotThrow(() => group.emit('message', junk, FROM));
  }
  assert.doesNotThrow(() => group.emit('message', whole(), null));
  assert.doesNotThrow(() => group.emit('message', whole(), {}));
  assert.equal(found.length, 0);
  // and then the real thing, whole in one packet: the hand-built one
  group.emit('message', handBuilt(), FROM);
  assert.equal(found.length, 1);
  assert.equal(found[0].name, 'NOVA B0100SIM');
  assert.equal(found[0].port, 2921);
  assert.equal(found[0].txt.serial, 'B0100SIM');
  // a callback that throws is the caller's problem, never the socket's
  const b2 = mdns.browse(NOVA, { dgram: net, interfaces: NETS, onFound: () => { throw new Error('boom'); }, queryAtMs: [], queryEveryMs: 0 });
  t.after(() => b2.stop());
  await until(() => net.sockets.length === 4 && net.sockets[2].sent.length);
  assert.doesNotThrow(() => net.sockets[2].emit('message', handBuilt(), FROM));
});

test('the mDNS port being taken is a reason, not a crash; the other sockets carry on', async (t) => {
  const net = fakeDgram({ failGroup: 'EADDRINUSE' });
  const states = [];
  const found = [];
  const b = mdns.browse(NOVA, { dgram: net, interfaces: NETS, onState: (s) => states.push(s), onFound: (s) => found.push(s), queryAtMs: [], queryEveryMs: 0 });
  t.after(() => b.stop());
  assert.ok(await until(() => b.state().reasons.length === 1 && b.state().sockets === 1));
  assert.match(b.state().reasons[0], /another program holds the network discovery port \(5353\)/);
  assert.equal(b.state().listening, false);
  assert.ok(states.length >= 1, 'the caller is told');
  net.sockets[1].emit('message', handBuilt(), FROM);
  assert.equal(found.length, 1, 'answers sent straight back still arrive');

  // nothing can be opened at all
  const dead = fakeDgram({ failGroup: 'EACCES', failOwn: 'EADDRNOTAVAIL' });
  const d = mdns.browse(NOVA, { dgram: dead, interfaces: NETS, queryAtMs: [], queryEveryMs: 0 });
  t.after(() => d.stop());
  assert.ok(await until(() => d.state().reasons.length === 2));
  assert.equal(d.state().sockets, 0);
  assert.match(d.state().reasons.join('; '), /Windows did not let the game open.*no usable network address/);

  // createSocket itself throwing, and a PC on no network
  const broken = { createSocket() { throw Object.assign(new Error('no sockets today'), { code: 'EMFILE' }); } };
  const x = mdns.browse(NOVA, { dgram: broken, interfaces: {}, queryAtMs: [], queryEveryMs: 0 });
  assert.equal(x.state().sockets, 0);
  assert.ok(x.state().reasons.some((r) => /not on a network/.test(r)));
  x.stop();
  assert.deepEqual(await x.done, []);
});

test('browse(type, { ms }) stops by itself and resolves with what it found', async () => {
  const net = fakeDgram();
  const b = mdns.browse(NOVA, { dgram: net, interfaces: NETS, ms: 60, queryAtMs: [0, 20], queryEveryMs: 0 });
  await until(() => net.sockets.every((s) => s.sent.length));
  net.sockets[0].emit('message', handBuilt(), FROM);
  const list = await b.done;
  assert.equal(list.length, 1);
  assert.ok(net.sockets.every((s) => s.closed));
  assert.ok(net.sockets[1].sent.length >= 2, 'it asked again while it waited');
});

// ---- for real: this PC's own multicast, a port that is not the mDNS port, a responder in the
// test (test/helpers/mdns-responder.js)

test('end to end on this PC\'s multicast: a responder is found, by the group and by a direct answer', async (t) => {
  const net = await multicastOrSkip();
  if (net.skip) { t.skip(net.skip); return; }
  const { iface } = net;

  for (const mode of ['group', 'direct']) {
    const port = await udpPort();
    const type = `_simclash-test-${mode}._tcp.local.`;
    const service = { name: `NOVA TEST ${mode.toUpperCase()}`, host: `test-${mode}.local`, port: 2921, txt: { serial: `B01TEST${mode === 'group' ? 1 : 2}`, model: 'NOVA' } };
    const { heard } = await responder(t, { port, iface, type, mode, service });
    const found = [];
    const b = mdns.browse(type, { port, onFound: (s) => found.push(s), queryAtMs: [0, 150, 400, 900], queryEveryMs: 0 });
    t.after(() => b.stop());
    assert.ok(await until(() => found.length > 0, 4000), `${mode}: the responder was found (it heard ${JSON.stringify(heard)}; ${JSON.stringify(b.state())})`);
    assert.equal(found[0].name, service.name);
    assert.equal(found[0].host, service.host);
    assert.equal(found[0].port, 2921);
    assert.ok(found[0].addresses.includes(iface));
    assert.deepEqual(found[0].txt, service.txt);
    assert.ok(b.state().heard[mode === 'group' ? 'group' : 'own'] > 0, `the answer came in on the ${mode === 'group' ? 'group' : 'own-port'} socket`);
    assert.deepEqual(b.state().reasons, []);
    b.stop();
  }
});
