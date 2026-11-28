'use strict';
// v4:nova The game's own connection to an Open Launch NOVA, by the NOVA's published local
// API (https://github.com/OpenLaunchLabs/nova-developer-guide, Apache-2.0; read for its
// facts, none of its code is here).
//
// UNTESTED ON A REAL NOVA. This was written from the developer guide and its simulator.
// Nobody has hit a ball with a NOVA into this game yet.
//
// What the guide says, and what this file does with it:
//   - the NOVA is the server. It announces `_openapi-nova._tcp.local.` by mDNS (TXT: model,
//     manufacturer, serial, hostname, version; its instance name is "NOVA <serial>") and
//     listens on TCP 2921. The game finds it (lib/mdns.js) and connects OUT to it.
//   - to every client it pushes each shot as one JSON object in GSPro Open Connect shape
//     (DeviceID, Units, ShotNumber, APIversion, BallData, ShotDataOptions). Objects usually
//     end with a newline, which is not promised: they are framed by JSON boundaries.
//   - the API is receive-only: this client never writes a byte to the NOVA.
//   - the WebSocket API (`_openlaunch-ws._tcp.local.`, port 2920) is not used.
//
// Each object is handed to onObject as it came. The caller (lib/connect.js) gives it to the
// Open Connect server's own reader, so a NOVA's shot goes through the same checks and down
// the same path as a connector's.
//
// The NOVA is not trusted: the stream is capped (1 MiB held, 64 KiB an object), an object
// is only ever JSON.parse'd, and the client connects to nothing except an address that came
// from discovery of that service type on one of this PC's own networks, or one the player
// typed.
//
//   const nova = createNovaClient({ onObject, onChange });
//   nova.start(); nova.status(); nova.pick(key); nova.setManual('192.168.1.50:2921'); nova.stop();
//
// Pure parts (createJsonFramer, parseAddress, deviceFrom, usableAddress, errorWords) are
// exported for the tests.

const net = require('net');
const os = require('os');
const { StringDecoder } = require('string_decoder');
const mdns = require('./mdns');

const SERVICE_TYPE = '_openapi-nova._tcp.local.';
const DEFAULT_PORT = 2921;
const MAX_BUFFER = 1024 * 1024;     // of unfinished stream held; more than that is thrown away
const MAX_OBJECT = 64 * 1024;       // a shot is a few hundred bytes
const MAX_ROUNDS = 32;              // times one chunk may make the framer start over
const BACKOFF_MS = [1000, 2000, 5000, 10000];
const CONNECT_TIMEOUT_MS = 5000;
const NOT_FOUND_MS = 12000;         // searching this long with nothing found: say what to check
const SETTLE_MS = 1200;             // after the first answer, wait this long for a second NOVA to answer
const REDISCOVER_AFTER = 2;         // failed connections in a row before the network is searched again
const STEADY_MS = 3000;             // a connection that lasted this long was a good one
const KEEPALIVE_MS = 15000;
const WATCH_MS = 5000;              // while searching: has this PC's network changed?
const MAX_DEVICES = 8;

// ------------------------------------------------------------------ framing

/**
 * JSON objects out of a byte stream. push(chunk) -> the objects that are now whole.
 * A line that is one object is taken as it is (the usual case). Anything else goes
 * through a scan by brace depth that knows about strings, so objects may be back to back,
 * split across chunks, spread over lines or sit between noise; only what a chunk brings
 * is scanned, so a byte is looked at once. When an object never closes and a later line
 * is a whole object by itself, what came before it was not JSON and is dropped. More than
 * `max` held without a whole object: everything held is thrown away. Never throws.
 */
function createJsonFramer({ max = MAX_BUFFER, maxObject = MAX_OBJECT } = {}) {
  const decoder = new StringDecoder('utf8');
  const stats = { objects: 0, dropped: 0, overflows: 0 };
  let buf = '';                   // an object that is still open, from its opening brace; '' when none is
  let depth = 0, inStr = false, esc = false;
  let lineAt = 0;                 // in buf: lines before this were already looked at for a fresh start
  const idle = () => { buf = ''; depth = 0; inStr = false; esc = false; lineAt = 0; };

  const asObject = (text) => {
    if (text.length > maxObject) return null;
    try {
      const v = JSON.parse(text);
      return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
    } catch (_) { return null; }
  };

  function push(chunk) {
    const out = [];
    const take = (obj) => { stats.objects++; out.push(obj); };
    try {
      let text = typeof chunk === 'string' ? chunk : decoder.write(chunk);   // what is still to be looked at
      let rounds = 0;
      for (;;) {
        if (depth === 0) {
          // whole lines that are one object each
          for (;;) {
            const nl = text.indexOf('\n');
            if (nl < 0) break;
            const line = text.slice(0, nl).trim();
            if (line) {
              const obj = line[0] === '{' ? asObject(line) : null;
              if (!obj) break;                     // not a clean line: the scan below has it
              take(obj);
            }
            text = text.slice(nl + 1);
          }
        }
        // by brace depth, strings respected
        let from = 0;                              // where in text the open object's part begins
        for (let i = 0; i < text.length; i++) {
          const c = text[i];
          if (esc) { esc = false; continue; }
          if (inStr) {
            if (c === '\\') esc = true;
            else if (c === '"') inStr = false;
            continue;
          }
          if (depth === 0 && c !== '{') continue;   // between objects: white space, or noise
          if (c === '"') { inStr = true; continue; }
          if (c === '{') { if (depth === 0) from = i; depth++; }
          else if (c === '}') {
            depth--;
            if (depth === 0) {
              const obj = asObject(buf + text.slice(from, i + 1));
              if (obj) take(obj); else stats.dropped++;
              text = text.slice(i + 1);
              idle();
              i = -1; from = 0;
            }
          }
        }
        if (depth === 0) { idle(); break; }           // nothing open: only white space or noise was left
        const piece = text.slice(from);
        buf += piece;
        text = '';
        if (!piece.includes('\n')) break;             // no line ended: it may yet close
        // An object is open. A later line that is a whole object by itself: start afresh there.
        let fresh = false;
        for (;;) {
          const nl = buf.indexOf('\n', lineAt);
          if (nl < 0) break;
          if (lineAt > 0) {
            const line = buf.slice(lineAt, nl).trim();
            const obj = line[0] === '{' && line[line.length - 1] === '}' ? asObject(line) : null;
            if (obj) { stats.dropped++; take(obj); text = buf.slice(nl + 1); idle(); fresh = true; break; }
          }
          lineAt = nl + 1;
        }
        if (!fresh) break;
        if (++rounds > MAX_ROUNDS) { idle(); stats.overflows++; break; }   // noise without end
      }
      if (buf.length > max) { idle(); stats.overflows++; }
    } catch (_) { idle(); stats.dropped++; }
    return out;
  }

  return { push, reset() { idle(); }, get pending() { return buf.length; }, stats };
}

// ------------------------------------------------------------------ addresses

const clean = (v, max = 60) => String(v === undefined || v === null || v === true ? '' : v).replace(/[^\x20-\x7e]/g, '').trim().slice(0, max);
const isV4 = (a) => /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(String(a)) && String(a).split('.').every((n) => +n <= 255);
const HOSTNAME = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const isPrivate = (a) => /^10\./.test(a) || /^192\.168\./.test(a) || /^172\.(1[6-9]|2\d|3[01])\./.test(a) || /^169\.254\./.test(a);

/**
 * An address a player typed: "192.168.1.50", "192.168.1.50:2921", "nova.local:2921".
 * -> { host, port, text } or null. IPv4 addresses and host names only; no port means 2921.
 */
function parseAddress(text) {
  const s = String(text === undefined || text === null ? '' : text).trim();
  if (!s || s.length > 260) return null;
  const m = /^([^:\s/]+)(?::(\d{1,5}))?$/.exec(s);
  if (!m) return null;
  const host = m[1].replace(/\.$/, '').toLowerCase();
  const port = m[2] === undefined ? DEFAULT_PORT : Number(m[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (/^[\d.]+$/.test(host)) {
    if (!isV4(host)) return null;
    const first = +host.split('.')[0];
    if (first === 0 || first >= 224) return null;   // not an address a device has
  } else if (!HOSTNAME.test(host)) return null;
  return { host, port, text: `${host}:${port}` };
}

/**
 * May the game connect to this address because discovery named it? Only an IPv4 address on
 * one of this PC's own networks or in a private range. Never a loopback, multicast or
 * public address: mDNS is a protocol of the local link, and anybody on it can answer.
 */
function usableAddress(address, nets = [], { loopback = false } = {}) {
  if (!isV4(address)) return false;
  const first = +String(address).split('.')[0];
  if (first === 0 || first >= 224) return false;
  if (first === 127) return !!loopback;
  return isPrivate(address) || mdns.onLink(address, nets);
}

/** What discovery found, as the game keeps it: null when it names no address the game may use. */
function deviceFrom(service, nets = [], opts = {}) {
  if (!service || !Number.isInteger(service.port) || service.port < 1 || service.port > 65535) return null;
  const addresses = (service.addresses || []).filter((a) => usableAddress(a, nets, opts));
  if (!addresses.length) return null;
  // an address on one of this PC's own networks first
  addresses.sort((a, b) => Number(mdns.onLink(b, nets)) - Number(mdns.onLink(a, nets)));
  const txt = service.txt || {};
  const name = clean(service.name) || 'NOVA';
  const serial = clean(txt.serial, 40) || null;
  return {
    key: (serial || name).toLowerCase(),
    name, serial,
    model: clean(txt.model, 40) || null, maker: clean(txt.manufacturer, 40) || null, version: clean(txt.version, 40) || null,
    host: clean(service.host, 80) || null,
    address: addresses[0], addresses, port: service.port,
  };
}

/** A socket error in plain words. */
function errorWords(code, where) {
  switch (code) {
    case 'ECONNREFUSED': return `${where} is there but did not accept the connection. Is that the NOVA, and has it finished starting?`;
    case 'ETIMEDOUT':
    case 'TIMEOUT': return `No answer from ${where}. Is the NOVA on, and on the same network as this PC?`;
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
    case 'EADDRNOTAVAIL': return `This PC cannot reach ${where}. Are both on the same network?`;
    case 'ENOTFOUND':
    case 'EAI_AGAIN': return `This PC could not find ${where} by that name. Try its IP address.`;
    case 'ECONNRESET':
    case 'EPIPE':
    case 'CLOSED': return `${where} closed the connection.`;
    default: return `The connection to ${where} failed (${clean(code, 30) || 'unknown error'}).`;
  }
}

// ------------------------------------------------------------------ the client

/**
 * Find a NOVA, connect to it, hand over every JSON object it sends, and keep at it.
 *   onObject(obj, device)   one object from the stream, as it came
 *   onChange()              status() would answer something else now
 *   manual, pick            what the player set before (a typed address; the key of the NOVA to use)
 * Injectable for the tests: browse (lib/mdns.js browse), connect (net.connect), interfaces,
 * now, the timings, loopback (accept a NOVA on this PC's loopback address from discovery).
 */
function createNovaClient({
  onObject = () => {}, onChange = () => {}, log = console, now = Date.now,
  browse = mdns.browse, connect = (opts) => net.connect(opts), interfaces = () => os.networkInterfaces(),
  type = SERVICE_TYPE, backoffMs = BACKOFF_MS, connectTimeoutMs = CONNECT_TIMEOUT_MS, notFoundMs = NOT_FOUND_MS,
  settleMs = SETTLE_MS, rediscoverAfter = REDISCOVER_AFTER, steadyMs = STEADY_MS, watchMs = WATCH_MS, loopback = false,
  manual: manualAtStart = null, pick: pickAtStart = null,
} = {}) {
  let on = false;
  let browser = null, searchingSince = null, discovery = { ok: true, reason: null };
  let nets = [], netsKey = '';
  const devices = new Map();      // key -> device (deviceFrom)
  let picked = pickAtStart ? String(pickAtStart).toLowerCase().slice(0, 60) : null;
  let manual = parseAddress(manualAtStart);
  let target = null;              // { key, name, serial, address, port, manual, text }
  let sock = null, link = null;   // link: { connectedAt, objects } while connected
  let failures = 0, everConnected = false, lastError = null, lastConnectedAt = null, lastDropAt = null;
  let retryTimer = null, settleTimer = null, quietTimer = null, dialTimer = null, watchTimer = null;
  const totals = { objects: 0, dropped: 0, overflows: 0, connections: 0 };

  const timer = (fn, ms) => { const t = setTimeout(() => { try { fn(); } catch (e) { log.warn(`[nova] ${e.message}`); } }, ms); if (t.unref) t.unref(); return t; };
  const changed = () => { try { onChange(); } catch (_) { /* the caller's problem */ } };
  const where = (t) => (t.manual ? t.text : `${t.name} (${t.address})`);
  const sameTarget = (a, b) => !!a && !!b && a.address === b.address && a.port === b.port && !!a.manual === !!b.manual;
  const readNets = () => { try { return mdns.networks(interfaces()); } catch (_) { return []; } };

  // ---- discovery
  function startBrowse({ keepClock = false } = {}) {
    if (browser || !on || manual) return;
    nets = readNets();
    netsKey = JSON.stringify(nets);
    if (!keepClock || searchingSince === null) searchingSince = now();
    discovery = { ok: true, reason: null };
    let handle = null;
    try {
      handle = browse(type, {
        interfaces: interfaces(), loopback,
        onFound: (service) => { if (browser === handle || !handle) found(service); },
        onLost: (service) => { if (browser === handle) lost(service); },
        onState: (s) => { if (browser === handle || !handle) discoveryState(s); },
      });
    } catch (e) { discovery = { ok: false, reason: clean(e && e.message, 120) || 'the search could not start' }; }
    browser = handle || null;
    if (browser && browser.state) discoveryState(browser.state());
    clearTimeout(quietTimer);
    const left = Math.max(0, notFoundMs - (now() - searchingSince));
    quietTimer = timer(() => { quietTimer = null; if (on && !link) changed(); }, left + 20);   // "nothing found yet" is news too
    clearInterval(watchTimer);
    // a PC that joins a network (or changes it) while the search is on: search on the new one
    watchTimer = setInterval(() => {
      if (!browser || JSON.stringify(readNets()) === netsKey) return;
      const since = searchingSince;
      stopBrowse();
      searchingSince = since;
      startBrowse({ keepClock: true });
    }, watchMs);
    if (watchTimer.unref) watchTimer.unref();
    changed();
  }
  function stopBrowse() {
    clearTimeout(quietTimer); quietTimer = null;
    clearTimeout(settleTimer); settleTimer = null;
    clearInterval(watchTimer); watchTimer = null;
    const b = browser;
    browser = null;
    searchingSince = null;
    if (b) { try { b.stop(); } catch (_) { /* already stopped */ } }
  }
  function discoveryState(s) {
    // the search works as long as one socket is open; with none, the reasons say why
    const ok = !s || s.sockets > 0 || !(s.reasons || []).length;
    const reason = ok ? null : clean((s.reasons || []).join('; '), 200);
    if (ok === discovery.ok && reason === discovery.reason) return;
    discovery = { ok, reason };
    if (!ok) log.warn(`[nova] this PC cannot search the network: ${reason}`);
    changed();
  }
  function found(service) {
    if (!on || manual) return;
    const d = deviceFrom(service, nets, { loopback });
    if (!d) return;
    const was = devices.get(d.key);
    if (!was && devices.size >= MAX_DEVICES) return;
    devices.set(d.key, d);
    if (!was) log.log(`[nova] found ${d.name} at ${d.address}:${d.port}`);
    if (target && !target.manual && target.key === d.key && !link) {
      // the NOVA the game is trying to reach has just answered the search: go to where it is now
      if (target.address !== d.address || target.port !== d.port) { log.log(`[nova] ${d.name} is now at ${d.address}:${d.port}`); aim(d); }
      else if (!sock) { clearTimeout(retryTimer); retryTimer = null; dial(); }
    } else if (!target && !settleTimer) {
      // a second NOVA may be about to answer: decide once the answers are in
      settleTimer = timer(() => { settleTimer = null; decide(); }, settleMs);
    }
    changed();
  }
  function lost(service) {
    const d = deviceFrom(service, nets, { loopback }) || { key: clean(service && service.name).toLowerCase() };
    for (const [key, dev] of devices) {
      if (key !== d.key && dev.name.toLowerCase() !== d.key) continue;
      if (target && target.key === key) continue;   // the game is on it: the socket says when it is gone
      devices.delete(key);
      changed();
    }
  }
  // which NOVA to connect to: the only one, or the one the player picked
  function decide() {
    if (!on || manual || target) return;
    const list = [...devices.values()];
    const d = list.length === 1 ? list[0] : (picked && devices.get(picked)) || null;
    if (d) aim(d);
    changed();
  }

  // ---- the connection
  function aim(to) {
    const next = to.manual ? { key: null, name: to.text, serial: null, address: to.host, port: to.port, manual: true, text: to.text }
      : { key: to.key, name: to.name, serial: to.serial, address: to.address, port: to.port, manual: false, text: `${to.address}:${to.port}` };
    if (sameTarget(target, next) && (link || sock)) return;
    drop();
    target = next;
    failures = 0;
    dial();
  }
  function drop() {
    clearTimeout(retryTimer); retryTimer = null;
    clearTimeout(dialTimer); dialTimer = null;
    const s = sock;
    sock = null;
    if (link) { link = null; lastDropAt = now(); }
    if (s) { try { s.removeAllListeners(); s.on('error', () => {}); s.destroy(); } catch (_) { /* gone */ } }
  }
  function retry() {
    clearTimeout(retryTimer); retryTimer = null;
    if (!on || !target) return;
    const wait = backoffMs[Math.max(0, Math.min(failures - 1, backoffMs.length - 1))];
    retryTimer = timer(() => { retryTimer = null; dial(); }, wait);
  }
  // a connection that did not open, or one that was open and is not any more
  function failed(code, wasUp) {
    const t = target;
    if (!t) return;
    failures++;
    lastError = { id: wasUp ? 'closed' : String(code || 'error').toLowerCase(), text: errorWords(code, where(t)), at: now() };
    if (wasUp) log.warn(`[nova] the connection to ${where(t)} was lost: trying again`);
    else if (failures === 1 || failures === rediscoverAfter) log.warn(`[nova] ${lastError.text}`);
    // an address that stopped answering may be an old one: look on the network again
    if (!t.manual && failures >= rediscoverAfter) startBrowse();
    retry();
    changed();
  }
  function dial() {
    if (!on || !target || sock) return;
    const t = target;
    const framer = createJsonFramer();
    let s, settled = false, openedAt = null;
    try { s = connect({ host: t.address, port: t.port, family: 4 }); }
    catch (e) { failed((e && e.code) || 'ERROR', false); return; }
    sock = s;
    const mine = () => sock === s;
    const end = (code) => {
      if (settled) return;
      settled = true;
      totals.dropped += framer.stats.dropped; totals.overflows += framer.stats.overflows;
      if (!mine()) return;
      clearTimeout(dialTimer); dialTimer = null;
      sock = null;
      try { s.destroy(); } catch (_) { /* gone */ }
      const wasUp = !!link;
      if (wasUp) {
        link = null; lastDropAt = now();
        if (now() - openedAt >= steadyMs) failures = 0;   // it was a good connection: start the waits over
      }
      failed(code || 'CLOSED', wasUp);
    };
    clearTimeout(dialTimer);
    dialTimer = timer(() => { dialTimer = null; if (mine() && !link) end('TIMEOUT'); }, connectTimeoutMs);
    s.on('connect', () => {
      if (!mine() || settled) return;
      clearTimeout(dialTimer); dialTimer = null;
      try { s.setKeepAlive(true, KEEPALIVE_MS); } catch (_) { /* not every socket has it */ }
      openedAt = now();
      link = { connectedAt: openedAt, objects: 0 };
      everConnected = true; lastConnectedAt = openedAt; lastError = null;
      totals.connections++;
      log.log(`[nova] connected to ${t.manual ? t.text : `${t.name} at ${t.address}:${t.port}`}`);
      stopBrowse();   // found and connected: nothing more to ask the network
      changed();
    });
    s.on('data', (chunk) => {
      if (!mine() || settled) return;
      const before = framer.stats.overflows;
      for (const obj of framer.push(chunk)) {
        totals.objects++;
        if (link) link.objects++;
        try { onObject(obj, { ...t }); } catch (e) { log.warn(`[nova] a message could not be read: ${e.message}`); }
      }
      if (framer.stats.overflows > before) log.warn('[nova] too much arrived without a whole message: thrown away');
    });
    s.on('error', (e) => end((e && e.code) || 'ERROR'));
    s.on('close', () => end('CLOSED'));
  }

  // ---- what the outside sees
  function state() {
    if (!on) return 'off';
    if (link) return 'connected';
    if (target) return failures > 0 ? 'unreachable' : 'connecting';
    if (devices.size > 1) return 'choose';
    if (devices.size === 1) return 'connecting';
    if (!discovery.ok) return 'no-discovery';
    return searchingSince !== null && now() - searchingSince >= notFoundMs ? 'not-found' : 'searching';
  }
  function status() {
    const t = now();
    return {
      on, state: state(), untested: true,
      searching: !!browser, searchingForMs: browser && searchingSince !== null ? t - searchingSince : 0,
      devices: [...devices.values()].map((d) => ({ key: d.key, name: d.name, serial: d.serial, model: d.model, maker: d.maker, version: d.version, address: d.address, port: d.port })),
      picked, manual: manual ? manual.text : null,
      device: target ? { key: target.key, name: target.name, serial: target.serial, address: target.address, port: target.port, manual: !!target.manual } : null,
      connected: !!link, connectedAt: link ? link.connectedAt : null, messages: link ? link.objects : 0,
      everConnected, lastConnectedAt, lastDropAt, attempts: failures,
      lastError: lastError ? { ...lastError } : null,
      discovery: { ...discovery },
      totals: { ...totals },
    };
  }

  return {
    start() {
      if (on) return;
      on = true;
      lastError = null; failures = 0;
      if (manual) aim({ ...manual, manual: true });
      else startBrowse();
      changed();
    },
    stop() {
      if (!on) return;
      on = false;
      stopBrowse();
      drop();
      target = null;
      devices.clear();
      failures = 0;
      changed();
    },
    status,
    get on() { return on; },
    get connected() { return !!link; },
    get picked() { return picked; },
    get manual() { return manual ? manual.text : null; },
    /** Use this one of the NOVAs that answered (a key from status().devices). -> false when it is not one of them. */
    pick(key) {
      const k = String(key || '').toLowerCase();
      const d = devices.get(k);
      if (!d) return false;
      picked = k;
      if (on && !manual) aim(d);
      changed();
      return true;
    },
    /** Connect to a typed address instead of searching; null or '' goes back to searching. -> false when it is not an address. */
    setManual(text) {
      if (text === null || text === undefined || String(text).trim() === '') {
        if (!manual) return true;
        manual = null;
        if (on) { drop(); target = null; failures = 0; lastError = null; startBrowse(); }
        changed();
        return true;
      }
      const a = parseAddress(text);
      if (!a) return false;
      manual = a;
      if (on) { stopBrowse(); devices.clear(); lastError = null; aim({ ...a, manual: true }); }
      changed();
      return true;
    },
    /**
     * v6 Search the network again from the start, when the player asks: after "THIS PC
     * CANNOT SEARCH THE NETWORK" (the search is started afresh, so a network that has come
     * up since is seen), or when the NOVA it found stopped answering or dropped. A typed
     * address in force is let go, as SEARCH AGAIN always did. -> false while the client is off.
     */
    searchAgain() {
      if (!on) return false;
      manual = null;
      stopBrowse();
      drop();
      target = null;
      devices.clear();
      failures = 0;
      lastError = null;
      discovery = { ok: true, reason: null };
      startBrowse();
      changed();
      return true;
    },
  };
}

module.exports = {
  createNovaClient, createJsonFramer, parseAddress, usableAddress, deviceFrom, errorWords,
  SERVICE_TYPE, DEFAULT_PORT, MAX_BUFFER, MAX_OBJECT, BACKOFF_MS, NOT_FOUND_MS,
};
