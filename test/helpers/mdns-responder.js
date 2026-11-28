'use strict';
// v4:nova A tiny mDNS responder for the tests (mdns.test.js, nova.test.js): one service, on
// this PC's own multicast, on a port that is NOT the mDNS port, so it neither hears nor
// disturbs the real devices on the network. And the checks that let a test skip cleanly
// where multicast does not work.

const dgram = require('node:dgram');
const os = require('node:os');
const mdns = require('../../lib/mdns');

const { TYPE } = mdns;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** This PC's first IPv4 address on a network (not loopback, not link-local), or null. */
function externalV4() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if ((i.family === 'IPv4' || i.family === 4) && !i.internal && !/^169\.254\./.test(i.address)) return i.address;
  }
  return null;
}

/** A UDP port that is free right now. */
async function udpPort() {
  const s = dgram.createSocket('udp4');
  await new Promise((resolve, reject) => { s.once('error', reject); s.bind(0, resolve); });
  const { port } = s.address();
  await new Promise((resolve) => s.close(resolve));
  return port;
}

/**
 * A responder for one service: it answers a PTR question for `type` with the whole service
 * ({ name, host, port, txt }, at the address `iface`).
 *   mode 'group'   only a question from the mDNS port (here: `port`), by multicast
 *   mode 'direct'  only a question from any other port, straight back to it
 *   mode 'both'    either, each in its own way
 * -> { heard: { group, direct }, close() }
 */
async function responder(t, { port, iface, type, mode = 'both', service }) {
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  sock.on('error', () => {});
  await new Promise((resolve, reject) => { sock.once('error', reject); sock.bind(port, resolve); });
  sock.addMembership(mdns.MDNS_GROUP, iface);
  sock.setMulticastInterface(iface);
  const heard = { group: 0, direct: 0 };
  sock.on('message', (buf, rinfo) => {
    const msg = mdns.parsePacket(buf);
    if (!msg || msg.response || !msg.questions.some((q) => q.type === TYPE.PTR && mdns.norm(q.name) === mdns.norm(type))) return;
    const fromGroupSocket = rinfo.port === port;
    heard[fromGroupSocket ? 'group' : 'direct']++;
    if (mode !== 'both' && (mode === 'group') !== fromGroupSocket) return;
    const instance = `${service.name}.${mdns.norm(type)}`;
    const reply = mdns.encodePacket({
      response: true,
      answers: [{ name: mdns.norm(type), type: TYPE.PTR, data: instance }],
      additionals: [
        { name: instance, type: TYPE.SRV, flush: true, data: { port: service.port, target: service.host } },
        { name: instance, type: TYPE.TXT, flush: true, data: service.txt || {} },
        { name: service.host, type: TYPE.A, flush: true, data: iface },
      ],
    });
    if (fromGroupSocket) sock.send(reply, port, mdns.MDNS_GROUP);
    else sock.send(reply, rinfo.port, rinfo.address);
  });
  const close = () => { try { sock.close(); } catch (_) { /* closed */ } };
  if (t && t.after) t.after(close);
  return { heard, close };
}

/** Does a datagram sent to the mDNS group on this PC come back to a member of it on this PC? */
async function multicastWorks(iface, port) {
  const a = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  const b = dgram.createSocket('udp4');
  try {
    a.on('error', () => {}); b.on('error', () => {});
    await new Promise((resolve, reject) => { a.once('error', reject); a.bind(port, resolve); });
    a.addMembership(mdns.MDNS_GROUP, iface);
    await new Promise((resolve, reject) => { b.once('error', reject); b.bind(0, iface, resolve); });
    b.setMulticastInterface(iface);
    let got = false;
    a.on('message', (buf) => { if (buf.toString() === 'sim-clash-multicast-check') got = true; });
    for (let i = 0; i < 3 && !got; i++) {
      b.send('sim-clash-multicast-check', port, mdns.MDNS_GROUP);
      for (let n = 0; n < 30 && !got; n++) await sleep(10);
    }
    return got;
  } catch (_) { return false; } finally {
    try { a.close(); } catch (_) { /* closed */ }
    try { b.close(); } catch (_) { /* closed */ }
  }
}

/**
 * What a test on real multicast needs, or why it cannot run: -> { iface } or { skip: 'reason' }.
 */
async function multicastOrSkip() {
  const iface = externalV4();
  if (!iface) return { skip: 'this PC is on no network: multicast cannot be tried' };
  let port;
  try { port = await udpPort(); } catch (_) { return { skip: 'no UDP socket could be opened' }; }
  if (!await multicastWorks(iface, port)) return { skip: 'multicast does not come back on this PC (a firewall, or an adapter without it)' };
  return { iface };
}

module.exports = { externalV4, udpPort, responder, multicastWorks, multicastOrSkip };
