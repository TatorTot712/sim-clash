'use strict';
// v4:nova A stand-in for an Open Launch NOVA, for the tests (nova.test.js, connect.test.js,
// nova-server.test.mjs). It does what the developer guide says a NOVA does: a TCP server
// that pushes Open Connect shaped JSON to every client and reads nothing. It listens on
// this PC's loopback address only, on a free port. It is written from the guide, not
// recorded from a real NOVA: passing against it says the game follows the guide, not that a
// real NOVA works.

const net = require('node:net');

/** The shot message of the guide's simulator. */
const shot = (n, ball = {}, extra = {}) => JSON.stringify({
  DeviceID: 'OpenLaunch NOVA v1.0', Units: 'Yards', ShotNumber: n, APIversion: '1',
  BallData: { Speed: 142.3, SpinAxis: -3.1, TotalSpin: 2850, HLA: 1.2, VLA: 13.4, ...ball },
  ShotDataOptions: { ContainsBallData: true, ContainsClubData: false },
  ...extra,
});

/**
 * -> { port, received (bytes clients sent: must stay 0), connections, clients, send(text), dropAll(), close() }
 * host: loopback unless a test needs it on this PC's network address (the real-search test).
 */
async function fakeNova(t, port = 0, host = '127.0.0.1') {
  const clients = new Set();
  const api = { port: 0, received: 0, connections: 0, clients };
  const server = net.createServer((sock) => {
    sock.setNoDelay(true);
    api.connections++;
    clients.add(sock);
    sock.on('data', (d) => { api.received += d.length; });
    sock.on('close', () => clients.delete(sock));
    sock.on('error', () => {});
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  api.port = server.address().port;
  api.send = (text) => { for (const c of clients) c.write(text); };
  api.dropAll = () => { for (const c of clients) c.destroy(); };
  api.close = () => new Promise((resolve) => { api.dropAll(); server.close(() => resolve()); });
  if (t && t.after) t.after(() => api.close());
  return api;
}

/**
 * Discovery as a function of the test (the shape of lib/mdns.js browse): what it "finds"
 * is what the test tells it to. fn.auto: found by every search as it starts; fn.announce(s):
 * found now by the searches that are running; fn.calls, fn.live(), fn.state.
 */
function fakeBrowse(auto = []) {
  const calls = [];
  const fn = (type, opts) => {
    const h = { type, opts, stopped: false, stop() { h.stopped = true; }, state: () => fn.state };
    calls.push(h);
    for (const s of fn.auto) setImmediate(() => { if (!h.stopped) opts.onFound(s); });
    return h;
  };
  fn.calls = calls;
  fn.auto = auto;
  fn.state = { sockets: 2, reasons: [] };
  fn.live = () => calls.filter((h) => !h.stopped);
  fn.announce = (s) => { for (const h of fn.live()) h.opts.onFound(s); };
  return fn;
}

/** What discovery says about a NOVA on this PC's loopback address at `port` (the TXT fields the guide's simulator announces). */
const service = (port, extra = {}) => ({
  name: 'NOVA B0100SIM', host: 'sim.local', addresses: ['127.0.0.1'], port,
  txt: { serial: 'B0100SIM', model: 'NOVA', manufacturer: 'Open Launch', version: 'simulator-2025-Dec-02' },
  ...extra,
});

module.exports = { fakeNova, fakeBrowse, service, shot };
