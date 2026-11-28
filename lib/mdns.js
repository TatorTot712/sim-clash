'use strict';
// v4:nova A minimal DNS-SD browser (multicast DNS, RFC 6762 and 6763) on Node's own dgram.
//
// It answers one question: which devices on this network offer a given service type, and
// at which address and port? The NOVA client (lib/nova.js) asks it for the Open Launch
// NOVA's `_openapi-nova._tcp.local.`. IPv4 only. It never answers a question itself and
// announces nothing.
//
//   const b = browse('_openapi-nova._tcp.local.', { onFound: (service) => {} });
//   b.services()   [{ name, fullname, type, host, addresses, port, txt }]
//   b.state()      { sockets, listening, reasons: ['plain words'], queries, packets, heard: { group, own } }
//   b.stop()
//
// Two kinds of socket ask the same question, because they fail in different ways:
//   - one bound to the mDNS port (5353) on every address, a member of 224.0.0.251 on every
//     network interface: it hears answers sent to the whole group. The port may be held by
//     another program, and a firewall may drop what is sent to the group.
//   - one per network interface on a port of its own: a responder answers such a question
//     straight back to that port (RFC 6762, 6.7), which a firewall treats as a reply.
// When neither can be opened, state().reasons says why and nothing is thrown.
//
// What arrives is not trusted: a packet is parsed with every length checked, a name's
// compression pointers are followed a bounded number of times, a packet that is not from
// the mDNS port of an address on one of this PC's own networks is dropped, and nothing in
// the socket handlers throws.
//
// Pure parts (encodeName, encodePacket, buildQuery, parsePacket) are exported for the tests.

const os = require('os');

const MDNS_GROUP = '224.0.0.251';
const MDNS_PORT = 5353;
const TYPE = Object.freeze({ A: 1, PTR: 12, TXT: 16, SRV: 33 });
const CLASS_IN = 1;
const TOP_BIT = 0x8000;          // a question's "answer me directly" bit, a record's "cache flush" bit
const MAX_PACKET = 9000;         // RFC 6762, 17: no mDNS message is larger
const MAX_RECORDS = 400;         // per packet
const MAX_JUMPS = 32;            // compression pointers followed for one name
const MAX_SERVICES = 32;         // of one type, remembered at once
const QUERY_AT_MS = [0, 1000, 2000, 4000, 8000];   // then every QUERY_EVERY_MS
const QUERY_EVERY_MS = 15000;
const ASK_AGAIN_MS = 1000;       // a follow-up question (SRV, TXT, A) for one name, at most this often

const norm = (name) => String(name || '').toLowerCase().replace(/\.$/, '');

// ------------------------------------------------------------------ packets

/** A domain name as it goes on the wire (no compression): labels of at most 63 bytes, 255 in all. */
function encodeName(name) {
  const labels = Array.isArray(name) ? name : String(name || '').replace(/\.$/, '').split('.').filter((l) => l !== '');
  const parts = [];
  let total = 1;
  for (const label of labels) {
    const b = Buffer.from(String(label), 'utf8');
    if (!b.length || b.length > 63) throw new Error('a label must be 1 to 63 bytes');
    total += b.length + 1;
    parts.push(Buffer.from([b.length]), b);
  }
  if (total > 255) throw new Error('a name must be at most 255 bytes');
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

function encodeData(r) {
  const d = r.data;
  if (Buffer.isBuffer(d)) return d;
  if (r.type === TYPE.A) return Buffer.from(String(d).split('.').map((n) => Number(n) & 255));
  if (r.type === TYPE.PTR) return encodeName(d);
  if (r.type === TYPE.SRV) {
    const head = Buffer.alloc(6);
    head.writeUInt16BE(d.priority || 0, 0);
    head.writeUInt16BE(d.weight || 0, 2);
    head.writeUInt16BE(d.port || 0, 4);
    return Buffer.concat([head, encodeName(d.target)]);
  }
  if (r.type === TYPE.TXT) {
    const parts = [];
    for (const [k, v] of Object.entries(d || {})) {
      const b = Buffer.from(v === true ? String(k) : `${k}=${v}`, 'utf8').subarray(0, 255);
      parts.push(Buffer.from([b.length]), b);
    }
    return parts.length ? Buffer.concat(parts) : Buffer.from([0]);
  }
  return Buffer.alloc(0);
}

/**
 * A DNS message. questions: [{ name, type, unicast }]; answers and additionals:
 * [{ name, type, ttl, flush, data }] where data is an address (A), a name (PTR),
 * { priority, weight, port, target } (SRV) or { key: value } (TXT).
 */
function encodePacket({ id = 0, response = false, questions = [], answers = [], additionals = [] } = {}) {
  const head = Buffer.alloc(12);
  head.writeUInt16BE(id & 0xffff, 0);
  head.writeUInt16BE(response ? 0x8400 : 0, 2);   // a response is authoritative; a query asks plainly
  head.writeUInt16BE(questions.length, 4);
  head.writeUInt16BE(answers.length, 6);
  head.writeUInt16BE(0, 8);
  head.writeUInt16BE(additionals.length, 10);
  const parts = [head];
  for (const q of questions) {
    const tail = Buffer.alloc(4);
    tail.writeUInt16BE(q.type, 0);
    tail.writeUInt16BE(CLASS_IN | (q.unicast ? TOP_BIT : 0), 2);
    parts.push(encodeName(q.name), tail);
  }
  for (const r of [...answers, ...additionals]) {
    const data = encodeData(r);
    const mid = Buffer.alloc(10);
    mid.writeUInt16BE(r.type, 0);
    mid.writeUInt16BE(CLASS_IN | (r.flush ? TOP_BIT : 0), 2);
    mid.writeUInt32BE((r.ttl === undefined ? 120 : r.ttl) >>> 0, 4);
    mid.writeUInt16BE(data.length, 8);
    parts.push(encodeName(r.name), mid, data);
  }
  return Buffer.concat(parts);
}

/** The question a browser asks: "who offers `type`?" (and any follow-up question). */
function buildQuery(name, { type = TYPE.PTR, unicast = false, id = 0 } = {}) {
  const questions = Array.isArray(name) ? name : [{ name, type, unicast }];
  return encodePacket({ id, questions });
}

// A name at `offset`: -> { labels, next } (next: the offset after the name where it stood),
// or null when it runs off the packet, loops, or is longer than a name may be.
function readName(buf, offset) {
  const labels = [];
  let at = offset, next = -1, jumps = 0, total = 0;
  for (;;) {
    if (at >= buf.length) return null;
    const len = buf[at];
    if (len === 0) { if (next < 0) next = at + 1; break; }
    if ((len & 0xc0) === 0xc0) {
      if (at + 1 >= buf.length) return null;
      if (next < 0) next = at + 2;
      if (++jumps > MAX_JUMPS) return null;
      at = ((len & 0x3f) << 8) | buf[at + 1];
      continue;
    }
    if (len & 0xc0) return null;                    // 0x40 and 0x80 are not label lengths
    if (at + 1 + len > buf.length) return null;
    total += len + 1;
    if (total > 255) return null;
    labels.push(buf.toString('utf8', at + 1, at + 1 + len));
    at += 1 + len;
  }
  return { labels, next };
}

const TXT_KEY = /^[\x20-\x3c\x3e-\x7e]{1,63}$/;   // printable ASCII without '='

function readTxt(buf, start, end) {
  const out = {};
  let at = start, n = 0;
  while (at < end && n < 64) {
    const len = buf[at];
    if (at + 1 + len > end) break;
    const text = buf.toString('utf8', at + 1, at + 1 + len);
    at += 1 + len;
    if (!text) continue;
    const eq = text.indexOf('=');
    const key = (eq < 0 ? text : text.slice(0, eq)).toLowerCase();
    if (!TXT_KEY.test(key) || key === '__proto__' || key in out) continue;   // the first of a repeated key counts (RFC 6763, 6.4)
    out[key] = eq < 0 ? true : text.slice(eq + 1);
    n++;
  }
  return out;
}

/**
 * A DNS message read with every length checked. Never throws.
 * -> null (too short or too long to be one) or
 *    { id, response, truncated, questions: [{ name, labels, type, unicast }],
 *      answers, authorities, additionals: [{ name, labels, type, ttl, flush, data }] }
 * data: 'a.b.c.d' (A), { name, labels } (PTR), { priority, weight, port, target } (SRV),
 * { key: value } (TXT), null (a type this browser has no use for). A packet cut short
 * gives what was whole before the cut, with truncated: true.
 */
function parsePacket(buf) {
  try {
    if (!Buffer.isBuffer(buf) || buf.length < 12 || buf.length > MAX_PACKET) return null;
    const flags = buf.readUInt16BE(2);
    const counts = [buf.readUInt16BE(4), buf.readUInt16BE(6), buf.readUInt16BE(8), buf.readUInt16BE(10)];
    const out = { id: buf.readUInt16BE(0), response: !!(flags & 0x8000), truncated: !!(flags & 0x0200), questions: [], answers: [], authorities: [], additionals: [] };
    let at = 12, budget = MAX_RECORDS;
    for (let i = 0; i < counts[0]; i++) {
      if (--budget < 0) { out.truncated = true; return out; }
      const n = readName(buf, at);
      if (!n || n.next + 4 > buf.length) { out.truncated = true; return out; }
      const cls = buf.readUInt16BE(n.next + 2);
      out.questions.push({ name: n.labels.join('.'), labels: n.labels, type: buf.readUInt16BE(n.next), unicast: !!(cls & TOP_BIT) });
      at = n.next + 4;
    }
    const sections = [out.answers, out.authorities, out.additionals];
    for (let s = 0; s < 3; s++) {
      for (let i = 0; i < counts[s + 1]; i++) {
        if (--budget < 0) { out.truncated = true; return out; }
        const n = readName(buf, at);
        if (!n || n.next + 10 > buf.length) { out.truncated = true; return out; }
        const type = buf.readUInt16BE(n.next);
        const cls = buf.readUInt16BE(n.next + 2);
        const ttl = buf.readUInt32BE(n.next + 4);
        const len = buf.readUInt16BE(n.next + 8);
        const start = n.next + 10, end = start + len;
        if (end > buf.length) { out.truncated = true; return out; }
        at = end;
        if ((cls & 0x7fff) !== CLASS_IN) continue;
        let data = null;
        if (type === TYPE.A) {
          if (len !== 4) continue;
          data = `${buf[start]}.${buf[start + 1]}.${buf[start + 2]}.${buf[start + 3]}`;
        } else if (type === TYPE.PTR) {
          const t = readName(buf, start);
          if (!t || t.next > end) continue;
          data = { name: t.labels.join('.'), labels: t.labels };
        } else if (type === TYPE.SRV) {
          if (len < 7) continue;
          const t = readName(buf, start + 6);
          if (!t || t.next > end) continue;
          data = { priority: buf.readUInt16BE(start), weight: buf.readUInt16BE(start + 2), port: buf.readUInt16BE(start + 4), target: t.labels.join('.') };
        } else if (type === TYPE.TXT) {
          data = readTxt(buf, start, end);
        }
        sections[s].push({ name: n.labels.join('.'), labels: n.labels, type, ttl, flush: !!(cls & TOP_BIT), data });
      }
    }
    return out;
  } catch (_) { return null; }
}

// ------------------------------------------------------------------ this PC's networks

const toInt = (a) => { const p = String(a).split('.'); return p.length === 4 ? (((+p[0] << 24) | (+p[1] << 16) | (+p[2] << 8) | +p[3]) >>> 0) : null; };

/** This PC's IPv4 interfaces that a device can be on: [{ address, netmask }], never an internal one. */
function networks(interfaces = os.networkInterfaces()) {
  const out = [];
  for (const list of Object.values(interfaces || {})) {
    for (const i of list || []) {
      const v4 = i && (i.family === 'IPv4' || i.family === 4);
      if (!v4 || i.internal || !i.address || toInt(i.address) === null) continue;
      if (!out.some((x) => x.address === i.address)) out.push({ address: i.address, netmask: i.netmask || '255.255.255.0' });
    }
  }
  return out.slice(0, 8);
}

/** Is `address` on one of these networks (the same subnet as one of this PC's own addresses)? */
function onLink(address, nets) {
  const a = toInt(address);
  if (a === null) return false;
  return (nets || []).some((n) => {
    const own = toInt(n.address), mask = toInt(n.netmask);
    return own !== null && mask !== null && mask !== 0 && ((a & mask) >>> 0) === ((own & mask) >>> 0);
  });
}

const isLoopback = (a) => /^127\./.test(String(a || ''));

// ------------------------------------------------------------------ the browser

const SOCKET_WORDS = {
  EADDRINUSE: 'another program holds the network discovery port (5353) for itself',
  EACCES: 'Windows did not let the game open the network discovery port (5353)',
  EADDRNOTAVAIL: 'this PC has no usable network address',
  ENETUNREACH: 'this PC is not on a network',
  ENODEV: 'this network adapter does not do multicast',
};
const socketWords = (e) => SOCKET_WORDS[e && e.code] || `the network said: ${String((e && (e.code || e.message)) || 'unknown error').slice(0, 80)}`;

/**
 * Look for a service type on this PC's networks until stop() (or for `ms`, when given).
 *   onFound(service)   a service resolved for the first time, or its host, addresses, port
 *                      or TXT changed: { name, fullname, type, host, addresses, port, txt }
 *   onLost(service)    it said goodbye
 *   onState(state)     a socket opened or failed
 * Injectable for the tests: interfaces (os.networkInterfaces()-shaped, or a function
 * returning it), dgram, port, group, queryAtMs, queryEveryMs, loopback (accept packets from
 * this PC's loopback address).
 * -> { stop(), services(), state(), done } where done resolves with services() when it stops.
 */
function browse(type, {
  ms = 0, onFound = null, onLost = null, onState = null,
  interfaces = undefined, dgram = require('dgram'),
  port = MDNS_PORT, group = MDNS_GROUP,
  queryAtMs = QUERY_AT_MS, queryEveryMs = QUERY_EVERY_MS, loopback = false,
} = {}) {
  const want = norm(type);
  const nets = networks(typeof interfaces === 'function' ? interfaces() : interfaces);
  const sockets = [];             // { sock, kind: 'group' | 'own', address, open }
  const reasons = [];
  const timers = new Set();
  const ptr = new Map();          // instance fullname (lower case) -> { name, fullname }
  const srv = new Map();          // instance fullname -> { target, port }
  const txt = new Map();          // instance fullname -> { key: value }
  const hosts = new Map();        // host name (lower case) -> [address]
  const told = new Map();         // instance fullname -> what onFound was last given, as JSON
  const asked = new Map();        // a follow-up question -> when it was last asked
  let stopped = false, queries = 0, packets = 0, listening = false, resolveDone = null;
  const heard = { group: 0, own: 0 };   // answers by the kind of socket they came in on
  const done = new Promise((resolve) => { resolveDone = resolve; });

  const call = (fn, ...args) => { if (typeof fn === 'function') { try { fn(...args); } catch (_) { /* the caller's problem */ } } };
  const later = (fn, wait) => {
    const t = setTimeout(() => { timers.delete(t); if (!stopped) { try { fn(); } catch (_) { /* never out of a timer */ } } }, wait);
    if (t.unref) t.unref();
    timers.add(t);
    return t;
  };
  const say = (reason) => { if (!reasons.includes(reason)) reasons.push(reason); call(onState, state()); };

  function state() {
    return { sockets: sockets.filter((s) => s.open).length, listening, reasons: [...reasons], queries, packets, heard: { ...heard }, networks: nets.length };
  }

  function service(key) {
    const p = ptr.get(key), s = srv.get(key);
    if (!p || !s) return null;
    const addresses = hosts.get(norm(s.target)) || [];
    if (!addresses.length) return null;
    return { name: p.name, fullname: p.fullname, type: want, host: s.target, addresses: [...addresses], port: s.port, txt: { ...(txt.get(key) || {}) } };
  }
  const services = () => [...ptr.keys()].map(service).filter(Boolean);

  // one packet to the group from one socket; a group socket sends it once per interface
  function send(entry, packet) {
    if (stopped || !entry.open) return;
    const out = (address, then) => {
      try {
        if (address) entry.sock.setMulticastInterface(address);
        entry.sock.send(packet, 0, packet.length, port, group, () => { if (then) then(); });   // a send that fails is a packet lost, like any other
      } catch (_) { if (then) then(); }
    };
    if (entry.kind === 'own') { out(entry.address, null); return; }
    // the interface is a setting of the socket: each send waits for the one before it
    const list = nets.map((n) => n.address);
    const step = (i) => { if (!stopped && entry.open && i < list.length) out(list[i], () => step(i + 1)); };
    if (list.length) step(0); else out(null, null);
  }
  // to the group socket the answer comes by multicast; to a socket on its own port it comes straight back
  function askFrom(entry, questions) {
    let packet;
    try { packet = encodePacket({ questions: questions.map((q) => ({ ...q, unicast: entry.kind === 'own' })) }); } catch (_) { return; }
    send(entry, packet);
  }
  function ask(questions) {
    if (stopped) return;
    queries++;
    for (const entry of sockets) askFrom(entry, questions);
  }
  function followUp(name, types) {
    const key = `${types.join(',')}:${norm(name)}`;
    const t = Date.now();
    if (asked.has(key) && t - asked.get(key) < ASK_AGAIN_MS) return;
    if (asked.size > 256) asked.clear();
    asked.set(key, t);
    ask(types.map((type) => ({ name, type })));
  }

  function onMessage(buf, rinfo, kind) {
    if (stopped || !rinfo || rinfo.port !== port) return;                 // answers come from the mDNS port (RFC 6762, 6)
    if (!(onLink(rinfo.address, nets) || (loopback && isLoopback(rinfo.address)))) return;   // and from this link (RFC 6762, 11)
    const msg = parsePacket(buf);
    if (!msg || !msg.response) return;
    packets++;
    heard[kind]++;
    const records = [...msg.answers, ...msg.additionals].filter((r) => r.data);
    const gone = [];
    // the instances of this type first, then what is said about them, then their hosts'
    // addresses: other services' chatter (most of what a network carries) is not kept
    for (const r of records) {
      if (r.type !== TYPE.PTR || norm(r.name) !== want) continue;
      const key = norm(r.data.name);
      if (!key.endsWith(`.${want}`)) continue;                            // an instance of another type
      if (r.ttl === 0) { gone.push(key); continue; }
      if (!ptr.has(key) && ptr.size >= MAX_SERVICES) continue;
      const labels = r.data.labels;
      const tail = want.split('.').length;
      ptr.set(key, { name: labels.slice(0, Math.max(1, labels.length - tail)).join('.').slice(0, 80), fullname: r.data.name });
    }
    for (const r of records) {
      const name = norm(r.name);
      if (r.ttl === 0 || !ptr.has(name)) continue;
      if (r.type === TYPE.SRV && r.data.port && r.data.target) srv.set(name, { target: r.data.target, port: r.data.port });
      else if (r.type === TYPE.TXT) txt.set(name, r.data);
    }
    const targets = new Set([...srv.values()].map((s) => norm(s.target)));
    const fresh = new Set();   // a host whose addresses this packet replaces (its cache-flush bit)
    for (const r of records) {
      const name = norm(r.name);
      if (r.type !== TYPE.A || r.ttl === 0 || !targets.has(name)) continue;
      const list = r.flush && !fresh.has(name) ? [] : (hosts.get(name) || []);
      fresh.add(name);
      if (!list.includes(r.data) && list.length < 8) list.push(r.data);
      hosts.set(name, list);
    }
    for (const name of hosts.keys()) if (!targets.has(name)) hosts.delete(name);
    for (const key of gone) {
      const was = service(key) || (ptr.has(key) ? { name: ptr.get(key).name, fullname: ptr.get(key).fullname, type: want } : null);
      ptr.delete(key); srv.delete(key); txt.delete(key); told.delete(key);
      if (was) call(onLost, was);
    }
    for (const key of ptr.keys()) {
      const s = srv.get(key);
      if (!s) { followUp(ptr.get(key).fullname, [TYPE.SRV, TYPE.TXT]); continue; }
      if (!(hosts.get(norm(s.target)) || []).length) { followUp(s.target, [TYPE.A]); continue; }
      const found = service(key);
      const sig = JSON.stringify(found);
      if (told.get(key) === sig) continue;
      told.set(key, sig);
      call(onFound, found);
    }
  }

  function open(kind, address) {
    let sock;
    const entry = { sock: null, kind, address, open: false };
    try { sock = dgram.createSocket(kind === 'group' ? { type: 'udp4', reuseAddr: true } : { type: 'udp4' }); }
    catch (e) { say(socketWords(e)); return; }
    entry.sock = sock;
    sockets.push(entry);
    sock.on('error', (e) => {
      // a socket that fails is closed and named; the others carry on
      const was = entry.open;
      entry.open = false;
      if (kind === 'group') { listening = false; say(socketWords(e)); } else if (!was) say(socketWords(e));
      try { sock.close(); } catch (_) { /* already closed */ }
    });
    sock.on('message', (buf, rinfo) => { try { onMessage(buf, rinfo, kind); } catch (_) { /* a bad packet is dropped */ } });
    const ready = () => {
      if (stopped) { try { sock.close(); } catch (_) { /* already closed */ } return; }
      entry.open = true;
      try { sock.setMulticastTTL(255); } catch (_) { /* the default will do */ }
      if (kind === 'group') {
        let joined = 0;
        for (const n of nets) { try { sock.addMembership(group, n.address); joined++; } catch (_) { /* that interface does no multicast */ } }
        if (!nets.length) { try { sock.addMembership(group); joined++; } catch (_) { /* no multicast at all */ } }
        try { sock.setMulticastLoopback(true); } catch (_) { /* the default will do */ }
        listening = joined > 0;
        if (!joined) say('this PC could not join the network discovery group on any network adapter');
      }
      call(onState, state());
      queries++;
      askFrom(entry, [{ name: want, type: TYPE.PTR }]);   // each socket asks as soon as it is open
    };
    try {
      if (kind === 'group') sock.bind(port, ready);
      else sock.bind(0, address, ready);
    } catch (e) { entry.open = false; say(socketWords(e)); }
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    for (const entry of sockets) {
      entry.open = false;
      try { entry.sock.close(); } catch (_) { /* never opened, or already closed */ }
    }
    listening = false;
    resolveDone(services());
  }

  // ---- go
  if (!want) { say('no service type to look for'); stopped = true; resolveDone([]); return { stop() {}, services, state, done }; }
  open('group', null);
  for (const n of nets) open('own', n.address);
  if (!nets.length) say('this PC is not on a network');
  const round = () => ask([{ name: want, type: TYPE.PTR }]);
  for (const at of queryAtMs) if (at > 0) later(round, at);
  const last = queryAtMs.length ? Math.max(...queryAtMs) : 0;
  const again = () => { round(); later(again, queryEveryMs); };
  if (queryEveryMs > 0) later(again, last + queryEveryMs);
  if (ms > 0) later(stop, ms);

  return { stop, services, state, done };
}

module.exports = { browse, encodeName, encodePacket, buildQuery, parsePacket, networks, onLink, norm, TYPE, MDNS_GROUP, MDNS_PORT, MAX_PACKET };
