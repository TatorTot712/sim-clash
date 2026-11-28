// v2:connect The launch-monitor connection wizard (docs/launch-monitors.md).
//
// A console game's controller-setup flow for a launch monitor, readable from the hitting
// mat: SELECT YOUR LAUNCH MONITOR -> GET CONNECTED -> HIT A BALL -> YOU'RE OFF TO THE RACES.
// Self-contained: give it an element.
//
//   import { ConnectWizard } from './arcade/connect.js';
//   const wizard = new ConnectWizard({ root, fetchJson, audio, events, onDone });
//   wizard.dispose();
//
//   root        an element the wizard fills (it draws inside it, absolutely positioned)
//   fetchJson   (url, opts) -> Promise<json | null>            default: fetch
//   audio       the ArcadeAudio or null: only audio.cue('ui-tick' | 'ui-confirm' | 'ui-back'),
//               one sound per action, never a loop
//   events      the page's EventSource on /events (optional): the wizard follows its
//               'connect' event; it also asks GET /api/connect/status every 1.5 s
//   onDone      ({ device, connected, tested }) once, when the player leaves the last screen
//   css         false: do not add arcade/connect.css (the shell links it itself)
//
//   ConnectWizard.overlay({ fetchJson, audio, events, onDone })   the same, full screen over
//               whatever page it is on (the simulator's ?connect=1)
//
// The server side is lib/connect.js: GET /api/launch-monitors (the catalogue and this PC's
// addresses), GET /api/connect/status (one call: is the port ours, who is connected, the
// last shot, the likely cause when nothing is connected), POST /api/connect/device {id}
// (the choice is remembered, so the wizard runs once) and POST /api/connect/probe {on}
// (while HIT A BALL is up every swing is shown here and played in no game).
//
// v4:nova A launch monitor on the 'nova' route (an Open Launch NOVA) has no connector: the
// game finds it on the network and connects to it. Its steps follow the hub's live state
// (status.nova, lib/connect.js): SEARCHING FOR YOUR NOVA..., FOUND: <name> with a tick, a
// list to choose from when several answer, and when none does, why that may be and a
// field to type its address (POST /api/connect/nova { pick } or { manual }).
//
// The flow is a pure state machine (reduce) so it runs under Node; the class draws it.
// Classes are prefixed cn-.

import * as U from '../units.mjs';   // v5:units yards, feet and mph, or metres and km/h (SETTINGS > UNITS)

export const TIER_ORDER = ['tested', 'expected', 'community', 'unsupported'];
const BRAND_COLS = 7;
const SPECIALS = ['none', 'other'];   // I DON'T HAVE ONE / MINE ISN'T LISTED

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A brand's best tier (the one its tile shows). */
export function brandTier(cat, brandId) {
  const tiers = cat.devices.filter((d) => d.brand === brandId).map((d) => TIER_ORDER.indexOf(d.tier)).filter((i) => i >= 0);
  return tiers.length ? TIER_ORDER[Math.min(...tiers)] : 'unsupported';
}

/** The brands as the grid shows them: best tier first, the catalogue's order inside a tier. */
export function brandList(cat) {
  return cat.brands
    .map((b, i) => ({ ...b, tier: brandTier(cat, b.id), i }))
    .sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) || a.i - b.i);
}

export function devicesOf(cat, brandId) {
  return cat.devices
    .filter((d) => d.brand === brandId)
    .sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier));
}

/** The device a state is about: a catalogue entry, the generic entry ('other') or null ('none'). */
export function deviceOf(cat, id) {
  if (id === 'other') return { ...cat.generic, id: 'other', tier: null, route: 'open-connect', address: 'either', models: [], connector: null, alternatives: [], needs: [] };
  return cat.devices.find((d) => d.id === id) || null;
}

/** The address a device's connector is given, and the others this PC has. */
export function addressFor(cat, dev) {
  const lan = cat.lanAddress || (cat.addresses && cat.addresses[0] && cat.addresses[0].address) || null;
  const wantsLan = dev && dev.address === 'lan';
  return {
    address: wantsLan && lan ? lan : '127.0.0.1',
    lan, wantsLan: !!wantsLan, missing: !!wantsLan && !lan,
    others: (cat.addresses || []).map((a) => a.address).filter((a) => a !== lan),
  };
}

/** "Foresight GCQuad", but "PiTrac", not "PiTrac PiTrac". */
export const fullName = (brand, name) => (!brand || String(name).toLowerCase().startsWith(String(brand).toLowerCase()) ? String(name) : `${brand} ${name}`);

export const fill = (text, { address, port }) => String(text).replace(/\{address\}/g, address).replace(/\{port\}/g, String(port));

/** The newest shot a status carries for the wizard: the held test ball, else the last shot. */
export function shotIn(status) {
  if (!status) return null;
  const a = status.probe && status.probe.shot, b = status.lastShot;
  if (a && b) return a.seq >= b.seq ? a : b;
  return a || b || null;
}

/** A device's guide (lib/launch-monitors.js): a download button, a warning, steps the game ticks itself. */
export function guideOf(dev) {
  const g = dev && dev.guide;
  return g && typeof g === 'object' ? g : null;
}

/** The download a step offers ({ step, label, url }), or null. */
export function downloadFor(dev, step) {
  const g = guideOf(dev);
  return g && g.download && g.download.step === step && /^https:\/\//.test(String(g.download.url || '')) ? g.download : null;
}

/** Which steps the game has seen done, from a status about this device: { [step]: true | false | null }. */
export function ticksIn(status, deviceId) {
  const out = {};
  if (!status || !status.guide || !status.device || status.device.id !== deviceId) return out;
  for (const c of status.guide.checks || []) if (c && Number.isInteger(c.step)) out[c.step] = c.ok === true ? true : c.ok === false ? false : null;
  return out;
}

/**
 * v4:nova What a status says about a device the game connects to by itself (the 'nova'
 * route), as the steps screen needs it, or null when the status is not about that device:
 *   { state, devices: [{ key, label, where, on }], ask, search, manual }
 * devices: the list to choose from (only when several answered; `on`: the one in use).
 * ask: show the field for typing its address (nothing was found, the search cannot run, the
 * NOVA it found does not answer or has dropped, or an address is in force and has not
 * connected). search: offer SEARCH AGAIN (an address is in force; or v6: the search cannot
 * run, or the NOVA found does not answer or has dropped). manual: the typed address, or null.
 */
const STUCK = new Set(['unreachable', 'no-discovery']);   // v6 the states that used to be a dead end
export function novaIn(status, deviceId) {
  const n = status && status.nova;
  if (!n || !status.device || status.device.id !== deviceId) return null;
  const list = Array.isArray(n.devices) ? n.devices : [];
  const using = n.device && !n.device.manual ? n.device.key : null;
  const manual = n.manual ? String(n.manual) : null;
  return {
    state: String(n.state || ''),
    devices: list.length > 1 ? list.map((d) => ({
      key: String(d.key),
      label: d.serial && !String(d.name).includes(d.serial) ? `${d.name} (${d.serial})` : String(d.name),
      where: String(d.address || ''),
      on: d.key === using,
    })) : [],
    ask: !n.connected && (!!manual || n.state === 'not-found' || STUCK.has(String(n.state))),
    search: !!manual || (!n.connected && STUCK.has(String(n.state))),
    manual,
  };
}

/** The buttons the NOVA box adds to a steps screen: one per device to choose from, the address field, SEARCH AGAIN. */
function novaButtons(state) {
  const n = state.nova;
  if (!n) return [];
  return [...n.devices.map((_, i) => `pick-${i}`), ...(n.ask ? ['address'] : []), ...(n.search ?? n.manual ? ['search'] : [])];   // SEARCH AGAIN as long as a typed address is in force, connected or not, and (v6) when the NOVA does not answer or the search cannot run

}
const inNovaBox = (id) => /^pick-\d+$/.test(id) || id === 'address' || id === 'search';

export function initialState() {
  return { screen: 'loading', brandId: null, deviceId: null, step: 0, cursor: 0, linked: false, sinceSeq: 0, shot: null, ticks: {}, nova: null, effects: [] };
}

/** The buttons of a screen, in order; the last one is where the cursor starts. */
export function buttonsOf(state, cat) {
  switch (state.screen) {
    case 'steps': {
      const dev = deviceOf(cat, state.deviceId);
      const last = !dev || state.step >= dev.steps.length - 1;
      return ['back', ...(downloadFor(dev, state.step) ? ['get'] : []), ...novaButtons(state), state.linked || last ? 'to-hit' : 'next'];
    }
    case 'unsupported': return ['back', 'try'];
    case 'hit': return state.shot ? ['again', 'looks-right'] : ['back', 'skip-ball'];
    case 'done': return ['play'];
    default: return [];
  }
}

function itemCount(state, cat) {
  if (state.screen === 'brands') return cat.brands.length + SPECIALS.length;
  if (state.screen === 'models') return devicesOf(cat, state.brandId).length;
  return buttonsOf(state, cat).length;
}

function moveCursor(state, cat, dir) {
  const n = itemCount(state, cat);
  if (!n) return state.cursor;
  const c = clamp(state.cursor, 0, n - 1);
  const step = dir === 'left' || dir === 'up' ? -1 : 1;
  if (state.screen !== 'brands') return clamp(c + step, 0, n - 1);
  const brands = cat.brands.length;
  if (dir === 'left' || dir === 'right') return clamp(c + step, 0, n - 1);
  const lastRow = Math.floor((brands - 1) / BRAND_COLS) * BRAND_COLS;
  if (c >= brands) return dir === 'up' ? Math.min(lastRow + (c === brands ? 1 : BRAND_COLS - 2), brands - 1) : c;   // from the two wide tiles: back up into the grid
  const next = c + step * BRAND_COLS;
  if (next < 0) return c;
  if (next < brands) return next;
  if (c < lastRow) return brands - 1;                                     // a short last row: its last tile
  return brands + ((c % BRAND_COLS) < BRAND_COLS / 2 ? 0 : 1);            // off the bottom: the wide tile under it
}

const goto = (state, screen, patch = {}) => ({ ...state, screen, cursor: 0, ...patch });

/**
 * Where the cursor rests on a step: on its download button while the game has not seen that
 * step done, else on the button that moves on (the last one).
 */
function settle(state, cat) {
  if (state.screen !== 'steps') return state;
  const buttons = buttonsOf(state, cat);
  const get = buttons.indexOf('get');
  const wantGet = get >= 0 && !state.linked && (state.ticks || {})[state.step] !== true;
  // v4:nova several devices answered and none is in use: on the first of them. Nothing found: on the address field.
  const n = !state.linked ? state.nova : null;
  const pick = n && n.devices.length && !n.devices.some((d) => d.on) ? buttons.indexOf('pick-0') : -1;
  const address = n && n.ask && !n.manual ? buttons.indexOf('address') : -1;
  return { ...state, cursor: wantGet ? get : pick >= 0 ? pick : address >= 0 ? address : buttons.length - 1 };
}

function openDevice(state, cat, id, effects) {
  const dev = deviceOf(cat, id);
  effects.push({ type: 'save-device', id });
  if (id !== 'other' && dev && dev.tier === 'unsupported') {
    return goto(state, 'unsupported', { deviceId: id, cursor: 1 });
  }
  return settle(goto(state, 'steps', { deviceId: id, step: 0, linked: false, shot: null, ticks: {}, nova: null }), cat);
}

/**
 * The flow. (state, action, catalogue) -> the next state; state.effects lists what the
 * caller must do: { type: 'cue', name } (at most one per action), { type: 'save-device', id },
 * { type: 'probe', on }, { type: 'done' }.
 *
 * Actions: { type: 'loaded' } the catalogue is in; { type: 'move', dir }; { type: 'hover', index };
 * { type: 'select', index? }; { type: 'press', id } a button by name; { type: 'back' };
 * { type: 'status', status } what GET /api/connect/status answered.
 */
export function reduce(state, action, cat) {
  const effects = [];
  const cue = (name) => { if (!effects.some((e) => e.type === 'cue')) effects.push({ type: 'cue', name }); };
  const out = (next) => ({ ...next, effects });
  const s = state;

  if (action.type === 'loaded') {
    return out(goto(s, 'brands', { cursor: 0 }));
  }
  if (!cat || s.screen === 'loading') return out(s);

  if (action.type === 'status') {
    const st = action.status || {};
    if (s.screen === 'steps') {
      const dev = deviceOf(cat, s.deviceId);
      const was = s.ticks || {};
      const ticks = ticksIn(st, s.deviceId);
      let n = JSON.stringify(ticks) === JSON.stringify(was) ? s : { ...s, ticks };
      // v4:nova what the game's own search found: the cursor moves only when the buttons do
      const nova = novaIn(st, s.deviceId);
      if (JSON.stringify(nova) !== JSON.stringify(s.nova || null)) {
        const had = buttonsOf(n, cat).join();
        n = { ...n, nova };
        if (buttonsOf(n, cat).join() !== had) n = settle(n, cat);
      }
      if (st.connected && !n.linked) n = settle({ ...n, linked: true }, cat);
      else if (!st.connected && n.linked) n = settle({ ...n, linked: false }, cat);
      // a step the game has just seen done: on to the next one it has not
      if (dev && !n.linked && ticks[n.step] === true && was[n.step] !== true && n.step < dev.steps.length - 1) {
        let step = n.step + 1;
        while (step < dev.steps.length - 1 && ticks[step] === true) step++;
        cue('ui-tick');
        n = settle({ ...n, step }, cat);
      }
      return out(n);
    }
    if (s.screen === 'hit') {
      const shot = shotIn(st);
      if (shot && shot.seq > s.sinceSeq && (!s.shot || shot.seq > s.shot.seq)) {
        cue('ui-confirm');
        return out({ ...s, shot, cursor: 1 });
      }
    }
    return out(s);
  }

  if (action.type === 'move') {
    const cursor = moveCursor(s, cat, action.dir);
    if (cursor !== s.cursor) cue('ui-tick');
    return out({ ...s, cursor });
  }
  if (action.type === 'hover') {
    const n = itemCount(s, cat);
    return out(n && Number.isInteger(action.index) ? { ...s, cursor: clamp(action.index, 0, n - 1) } : s);
  }

  if (action.type === 'back') {
    const multi = s.brandId && devicesOf(cat, s.brandId).length > 1;
    const brandCursor = () => Math.max(0, brandList(cat).findIndex((b) => b.id === s.brandId));
    switch (s.screen) {
      case 'brands': return out(s);
      case 'models': cue('ui-back'); return out(goto(s, 'brands', { cursor: brandCursor() }));
      case 'unsupported':
      case 'steps': {
        cue('ui-back');
        if (s.screen === 'steps' && s.step > 0) return out(settle({ ...s, step: s.step - 1 }, cat));
        if (multi) return out(goto(s, 'models', { cursor: Math.max(0, devicesOf(cat, s.brandId).findIndex((d) => d.id === s.deviceId)) }));
        return out(goto(s, 'brands', { cursor: s.deviceId === 'other' ? cat.brands.length + 1 : brandCursor() }));
      }
      case 'hit': {
        cue('ui-back');
        effects.push({ type: 'probe', on: false });
        const dev = deviceOf(cat, s.deviceId);
        return out(settle(goto(s, 'steps', { step: dev ? dev.steps.length - 1 : 0, shot: null }), cat));
      }
      case 'done': {
        cue('ui-back');
        if (s.deviceId === 'none' || !s.deviceId) return out(goto(s, 'brands', { cursor: cat.brands.length }));
        const dev = deviceOf(cat, s.deviceId);
        if (dev && dev.tier === 'unsupported') return out(goto(s, 'unsupported', { cursor: 1 }));
        effects.push({ type: 'probe', on: true });
        return out(goto(s, 'hit', { cursor: 1 }));
      }
      default: return out(s);
    }
  }

  if (action.type === 'press' && action.id === 'back') return reduce(s, { type: 'back' }, cat);
  if (action.type === 'select' || action.type === 'press') {
    const index = Number.isInteger(action.index) ? action.index : s.cursor;
    if (s.screen === 'brands') {
      const brands = brandList(cat);
      if (index >= brands.length) {
        const special = SPECIALS[index - brands.length];
        cue('ui-confirm');
        if (special === 'none') {
          effects.push({ type: 'save-device', id: 'none' });
          return out(goto(s, 'done', { brandId: null, deviceId: 'none', shot: null }));
        }
        return out(openDevice({ ...s, brandId: null }, cat, 'other', effects));
      }
      const brand = brands[clamp(index, 0, brands.length - 1)];
      const list = devicesOf(cat, brand.id);
      cue('ui-confirm');
      if (list.length === 1) return out(openDevice({ ...s, brandId: brand.id }, cat, list[0].id, effects));
      return out(goto(s, 'models', { brandId: brand.id, cursor: 0 }));
    }
    if (s.screen === 'models') {
      const list = devicesOf(cat, s.brandId);
      const dev = list[clamp(index, 0, list.length - 1)];
      if (!dev) return out(s);
      cue('ui-confirm');
      return out(openDevice(s, cat, dev.id, effects));
    }
    const buttons = buttonsOf(s, cat);
    const id = action.type === 'press' ? action.id : buttons[clamp(index, 0, buttons.length - 1)];
    if (!buttons.includes(id)) return out(s);
    // v4:nova the NOVA box: use one of the devices that answered, type an address, or search again
    if (/^pick-\d+$/.test(id)) {
      const d = s.nova && s.nova.devices[+id.slice(5)];
      if (!d) return out(s);
      cue('ui-confirm');
      effects.push({ type: 'nova', body: { pick: d.key } });
      return out(s);
    }
    if (id === 'address') { cue('ui-tick'); effects.push({ type: 'ask-address' }); return out(s); }
    if (id === 'search') { cue('ui-confirm'); effects.push({ type: 'nova', body: { search: true } }); return out(s); }   // v6: from the start (was { manual: null }, which did nothing without a typed address)
    switch (id) {
      case 'back': return reduce(s, { type: 'back' }, cat);
      case 'next': cue('ui-tick'); return out(settle({ ...s, step: s.step + 1 }, cat));
      case 'get': {
        const dl = downloadFor(deviceOf(cat, s.deviceId), s.step);
        if (!dl) return out(s);
        cue('ui-confirm');
        effects.push({ type: 'open', url: dl.url });
        return out(s);
      }
      case 'to-hit':
        cue('ui-confirm');
        effects.push({ type: 'probe', on: true });
        return out(goto(s, 'hit', { cursor: 1, shot: null, sinceSeq: action.seq || 0 }));
      case 'again': cue('ui-tick'); return out({ ...s, shot: null, sinceSeq: s.shot ? s.shot.seq : s.sinceSeq, cursor: 1 });
      case 'try':
        cue('ui-confirm');
        return out(goto(s, 'done', { shot: null }));
      case 'skip-ball':
      case 'looks-right':
        cue('ui-confirm');
        effects.push({ type: 'probe', on: false });
        return out(goto(s, 'done'));
      case 'play':
        cue('ui-confirm');
        effects.push({ type: 'done' });
        return out(s);
      default: return out(s);
    }
  }
  return out(s);
}

/** The status light: { tone: 'ok' | 'wait' | 'warn', title, help } for a status (and the device chosen). */
export function lightOf(status, { screen = 'steps' } = {}) {
  if (!status) return { tone: 'wait', title: 'CHECKING', help: '' };
  const cause = status.cause || null;
  // v4:nova the game's own connection to a NOVA: no connector, and no "ready" message to wait for
  if (status.connected && status.source === 'nova') {
    if (cause && cause.id === 'nova-no-shots' && screen === 'hit') return { tone: 'ok', title: cause.title, help: cause.help };
    const name = status.nova && status.nova.device && status.nova.device.name ? String(status.nova.device.name).toUpperCase() : 'YOUR NOVA';
    return { tone: 'ok', title: `CONNECTED: ${name} ✓`, help: screen === 'hit' ? 'Hit a ball.' : status.ready ? 'The game is reading its shots.' : 'Hit a test ball to check it.' };
  }
  if (!status.connected && cause && /^nova-/.test(cause.id)) {
    const tone = /^nova-(connecting|choose)$/.test(cause.id) ? 'ok' : /^nova-(searching|off)$/.test(cause.id) ? 'wait' : 'warn';
    return { tone, title: tone === 'ok' ? `${cause.title} ✓` : cause.title, help: cause.help };   // found: a tick
  }
  if (status.connected) {
    const from = status.source === 'foresight' ? 'FORESIGHT CONNECTOR FOUND' : 'CONNECTOR CONNECTED';
    if (cause && cause.id === 'no-shots' && screen === 'hit') return { tone: 'ok', title: cause.title, help: cause.help };
    if (status.ready) return { tone: 'ok', title: 'READY', help: screen === 'hit' ? 'Hit a ball.' : 'Your launch monitor is connected and ready.' };
    return { tone: 'ok', title: from, help: screen === 'hit' ? 'Hit a ball.' : 'Waiting for the launch monitor to say it is ready.' };
  }
  if (status.state === 'blocked') return { tone: 'warn', title: cause ? cause.title : 'BLOCKED', help: cause ? cause.help : '' };
  return { tone: 'wait', title: cause ? cause.title : 'WAITING FOR YOUR CONNECTOR', help: cause ? cause.help : '' };
}

/** "WE SEE YOU: 142 MPH" and the three numbers under it. */
export function shotText(shot) {
  if (!shot) return null;
  const n = (v, d = 0) => (v === null || v === undefined ? '--' : (d ? v.toFixed(d) : String(Math.round(v))));
  const kmh = (v, d = 0) => (v === null || v === undefined ? v : U.mph(v, d));   // v5:units the speed in the player's units (mph: the number itself)
  const side = shot.hla === null || shot.hla === undefined || Math.abs(shot.hla) < 0.05 ? '' : (shot.hla > 0 ? ' R' : ' L');
  return {
    headline: `WE SEE YOU: ${n(kmh(shot.speedMph))} ${U.mphWord(true)}`,
    stats: [
      { label: 'BALL SPEED', value: n(kmh(shot.speedMph, 1), 1), unit: U.mphWord(true) },
      { label: 'LAUNCH', value: n(shot.vla, 1), unit: 'DEG UP' },
      { label: 'DIRECTION', value: shot.hla === null || shot.hla === undefined ? '--' : Math.abs(shot.hla).toFixed(1), unit: `DEG${side}` },
      { label: 'SPIN', value: n(shot.totalSpin), unit: 'RPM' },
    ],
    // v6:units lib/connect.js writes these in mph: the card says them in the player's units too
    issues: ((shot.check && shot.check.issues) || []).map((i) => ({ ...i, text: U.text(i.text) })),
  };
}

// ------------------------------------------------------------------ drawing

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TIER_LABEL = { tested: 'TESTED', expected: 'EXPECTED TO WORK', community: 'COMMUNITY', unsupported: 'NOT SUPPORTED YET' };
const BUTTON_TEXT = {
  back: '‹ BACK', next: 'NEXT STEP ›', get: 'GET THE CONNECTOR ›', 'to-hit': 'HIT A BALL ›', try: 'TRY IT WITH TEST SWINGS ›',
  again: 'HIT ANOTHER', 'looks-right': 'LOOKS RIGHT ›', 'skip-ball': 'SKIP THE TEST BALL ›', play: 'PLAY ›',
  address: 'TYPE ITS ADDRESS ›', search: 'SEARCH AGAIN',   // v4:nova
};
const GO = new Set(['next', 'to-hit', 'try', 'looks-right', 'play']);
const tierChip = (tier) => (tier ? `<i class="cn-tier cn-tier-${esc(tier)}">${TIER_LABEL[tier] || ''}</i>` : '');

function addCss(doc) {
  if (doc.querySelector('link[data-cn-css], link[data-sc-connect]')) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./connect.css', import.meta.url).href;
  link.setAttribute('data-cn-css', '');
  doc.head.appendChild(link);
}

export class ConnectWizard {
  constructor({ root, fetchJson = null, audio = null, events = null, onDone = null, css = true, pollMs = 1500, doneMs = 3500 } = {}) {
    if (!root) throw new Error('ConnectWizard needs a root element');
    this.root = root;
    this.doc = root.ownerDocument;
    this.fetchJson = fetchJson || ((url, opts) => fetch(url, opts).then((r) => r.json()).catch(() => null));
    this.audio = audio;
    this.events = events;
    this.onDone = onDone;
    this.doneMs = doneMs;
    this.cat = null;
    this.status = null;
    this.state = initialState();
    this.finished = false;
    this.disposed = false;
    this.panel = null;
    this.novaDraft = null;   // v4:nova what is typed in the address field (kept across redraws)
    this.novaNote = '';      // ...and what the game answered when it was not an address
    if (css) addCss(this.doc);

    this.el = this.doc.createElement('div');
    this.el.className = 'cn-root';
    this.el.setAttribute('data-cn-screen', 'loading');
    root.appendChild(this.el);

    this._onKey = (e) => this._key(e);
    this._onClick = (e) => this._click(e);
    this._onOver = (e) => this._over(e);
    this._onEvent = (e) => { try { this._onStatus(JSON.parse(e.data)); } catch (_) { /* not ours */ } };
    this.doc.addEventListener('keydown', this._onKey, true);
    this.el.addEventListener('click', this._onClick);
    this.el.addEventListener('mouseover', this._onOver);
    // v4:nova the address field: what is typed is kept, Enter sends it, Esc leaves it, and no key typed there reaches the page
    this.el.addEventListener('input', (e) => { if (e.target && e.target.matches && e.target.matches('[data-cn-address]')) { this.novaDraft = e.target.value; this.novaNote = ''; } });
    for (const type of ['keydown', 'keyup', 'keypress']) {
      this.el.addEventListener(type, (e) => {
        if (!e.target || !e.target.matches || !e.target.matches('[data-cn-address]')) return;
        e.stopPropagation();
        if (type !== 'keydown') return;
        if (e.key === 'Enter') { e.preventDefault(); this._sendAddress(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.target.blur(); }
      });
    }
    if (events && events.addEventListener) events.addEventListener('connect', this._onEvent);
    this.poll = setInterval(() => this._refresh(), pollMs);
    this.renew = setInterval(() => { if (this.state.screen === 'hit') this._probe(true); }, 30000);

    this._render();
    this._load();
  }

  /** The same wizard, full screen over the page it is on. */
  static overlay(opts = {}) {
    const doc = opts.document || document;
    const host = doc.createElement('div');
    host.className = 'cn-overlay';
    doc.body.appendChild(host);
    const wizard = new ConnectWizard({
      ...opts, root: host,
      onDone: (result) => { wizard.dispose(); host.remove(); if (opts.onDone) opts.onDone(result); },
    });
    return wizard;
  }

  async _load() {
    const [cat, status] = await Promise.all([this.fetchJson('/api/launch-monitors'), this.fetchJson('/api/connect/status')]);
    if (this.disposed) return;
    if (!cat || !Array.isArray(cat.devices)) {
      this.el.innerHTML = '<div class="cn-wait"><h1>THE LAUNCH-MONITOR LIST DID NOT LOAD</h1><p>The game can still be played: press SKIP.</p></div>';
      return;
    }
    this.cat = cat;
    if (status) this.status = status;
    this.state = reduce(this.state, { type: 'loaded' }, cat);
    // a launch monitor chosen before: its brand is where the cursor starts
    const chosen = cat.chosen && cat.devices.find((d) => d.id === cat.chosen);
    if (chosen) this.state.cursor = Math.max(0, brandList(cat).findIndex((b) => b.id === chosen.brand));
    else if (cat.chosen === 'other') this.state.cursor = cat.brands.length + 1;
    else if (cat.chosen === 'none') this.state.cursor = cat.brands.length;
    this._render();
  }

  async _refresh() {
    if (this.disposed || !this.cat) return;
    // on a device's steps the game is asked which of them it can see done (its guide)
    const guided = this.state.screen === 'steps' && !!guideOf(deviceOf(this.cat, this.state.deviceId));
    const st = await this.fetchJson(guided ? '/api/connect/status?guide=1' : '/api/connect/status');
    if (st) this._onStatus(st);
  }

  _onStatus(st) {
    if (this.disposed || !st || st.ok === false) return;
    if (this.status && st.now && this.status.now && st.now < this.status.now) return;   // an older answer that arrived late
    this.status = st;
    if (!this.cat) return;
    const before = this.state;
    const next = reduce(before, { type: 'status', status: st }, this.cat);
    const moved = next.screen !== before.screen || next.linked !== before.linked || next.shot !== before.shot
      || next.step !== before.step || next.ticks !== before.ticks || next.nova !== before.nova;
    this._apply(next, { full: moved });
  }

  _post(url, body) {
    return this.fetchJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  _probe(on) { this._post('/api/connect/probe', { on }).then((st) => { if (st && st.ok) this._onStatus(st); }); }
  _cue(name) { try { this.audio?.cue?.(name); } catch (_) { /* silent */ } }
  /** A download page, in the player's own browser (the game's window hands new windows to it: main.js). */
  _open(url) {
    if (!/^https:\/\//.test(String(url || ''))) return;
    try { (this.doc.defaultView || globalThis).open(url, '_blank', 'noopener,noreferrer'); } catch (_) { /* nowhere to open it */ }
  }

  /** v4:nova Tell the hub which NOVA to use, an address to try, or (manual: null) to search again. */
  _nova(body) {
    this._post('/api/connect/nova', body).then((st) => {
      if (this.disposed) return;
      if (st && st.ok) {
        this.novaNote = '';
        if (body.manual === null) this.novaDraft = null;
        this._onStatus(st);
      } else {
        this.novaNote = (st && st.error) || 'The game did not answer. Try again.';
        this._render();
      }
    });
  }
  _sendAddress() {
    const input = this.el.querySelector('[data-cn-address]');
    const text = input ? String(input.value).trim() : '';
    if (!text) { this.novaNote = 'Type the address first, like 192.168.1.50'; this._render(); this._focusAddress(); return; }
    this.novaDraft = text;
    this._cue('ui-confirm');
    this._nova({ manual: text });
  }
  _focusAddress() {
    const input = this.el.querySelector('[data-cn-address]');
    if (!input || this.doc.activeElement === input) return;
    try { input.focus(); input.select(); } catch (_) { /* nothing to focus */ }
  }

  _dispatch(action) {
    if (this.disposed || !this.cat || this.finished) return;
    // entering HIT A BALL: only a ball hit from now on counts
    if (action.type !== 'status') {
      const shot = shotIn(this.status);
      action = { ...action, seq: shot ? shot.seq : 0 };
    }
    this._apply(reduce(this.state, action, this.cat), { full: true });
  }

  _apply(next, { full }) {
    const effects = next.effects || [];
    this.state = { ...next, effects: [] };
    for (const e of effects) {
      if (e.type === 'cue') this._cue(e.name);
      else if (e.type === 'save-device') this._post('/api/connect/device', { id: e.id }).then((st) => { if (st && st.ok) this._onStatus(st); });
      else if (e.type === 'probe') this._probe(e.on);
      else if (e.type === 'open') this._open(e.url);
      else if (e.type === 'nova') this._nova(e.body);   // v4:nova
      else if (e.type === 'done') this._finish();
    }
    if (this.finished) return;
    if (full) this._render(); else this._renderLive();
    if (effects.some((e) => e.type === 'ask-address')) this._focusAddress();   // v4:nova after the redraw: the field is new
  }

  _finish() {
    if (this.finished) return;
    this.finished = true;
    clearTimeout(this.doneTimer);
    this._probe(false);
    const st = this.status || {};
    const result = { device: this.state.deviceId, connected: !!st.connected, tested: !!this.state.shot };
    if (this.onDone) { try { this.onDone(result); } catch (e) { console.warn('[connect] onDone failed', e); } }
  }

  dispose() {
    if (this.disposed) return;
    const wasHit = this.state.screen === 'hit';
    this.disposed = true;
    clearInterval(this.poll);
    clearInterval(this.renew);
    clearTimeout(this.doneTimer);
    this.doc.removeEventListener('keydown', this._onKey, true);
    if (this.events && this.events.removeEventListener) this.events.removeEventListener('connect', this._onEvent);
    this._dropPanel();
    if (wasHit && !this.finished) this._post('/api/connect/probe', { on: false });
    this.el.remove();
  }

  // ---------------------------------------------------------------- input
  _key(e) {
    if (this.disposed || this.finished || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!this.el.isConnected) return;
    const t = e.target;
    if (t && t.closest && t.closest('input, textarea, select') ) return;
    const k = e.key;
    const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[k];
    let action = null;
    if (dir) action = { type: 'move', dir };
    else if (k === 'Enter' || k === ' ') action = { type: 'select' };
    else if (k === 'Escape' || k === 'Backspace') action = { type: 'back' };
    if (!action) return;
    if ((k === 'Enter' || k === ' ') && t && t.closest) {
      if (t.closest('a, [data-cn-free]')) return;                                  // a link or the bridge panel has the key
      if (t.closest('button') && !this.el.contains(t)) return;                     // so has a button of the page around us (the shell's SKIP)
    }
    e.preventDefault();
    e.stopPropagation();
    this._dispatch(action);
  }
  _click(e) {
    // v4:nova the address field takes its own clicks; CONNECT sends what is typed in it
    if (e.target.closest && e.target.closest('[data-cn-address]')) return;
    if (e.target.closest && e.target.closest('[data-cn-go]')) { this._sendAddress(); return; }
    const el = e.target.closest ? e.target.closest('[data-cn-item], [data-cn-btn]') : null;
    if (!el || !this.el.contains(el)) return;
    if (el.dataset.cnBtn) this._dispatch({ type: 'press', id: el.dataset.cnBtn });
    else this._dispatch({ type: 'select', index: +el.dataset.cnItem });
  }
  _over(e) {
    const el = e.target.closest ? e.target.closest('[data-cn-item]') : null;
    if (!el || !this.cat || +el.dataset.cnItem === this.state.cursor) return;
    this.state = { ...reduce(this.state, { type: 'hover', index: +el.dataset.cnItem }, this.cat), effects: [] };
    this._markCursor();
  }

  // ---------------------------------------------------------------- drawing
  _markCursor() {
    for (const el of this.el.querySelectorAll('[data-cn-item]')) el.classList.toggle('cn-on', +el.dataset.cnItem === this.state.cursor);
    const on = this.el.querySelector('[data-cn-item].cn-on');
    if (on && on.scrollIntoView && this.state.screen === 'brands') { try { on.scrollIntoView({ block: 'nearest' }); } catch (_) { /* old browser */ } }
  }

  _dropPanel() {
    const p = this.panel;
    this.panel = null;
    try { if (p && p.dispose) p.dispose(); } catch (_) { /* gone */ }
  }

  _render() {
    if (this.disposed) return;
    const s = this.state, cat = this.cat;
    this._dropPanel();
    clearTimeout(this.doneTimer);
    this.el.setAttribute('data-cn-screen', s.screen);
    if (!cat) { this.el.innerHTML = '<div class="cn-wait"><h1>LAUNCH MONITORS</h1><p>One moment.</p></div>'; return; }
    const html = {
      brands: () => this._brands(), models: () => this._models(), steps: () => this._steps(),
      unsupported: () => this._unsupported(), hit: () => this._hit(), done: () => this._done(),
    }[s.screen];
    // v4:nova a redraw while an address is being typed: the field keeps its text (novaDraft) and its caret
    const active = this.doc.activeElement;
    const caret = active && active.matches && active.matches('[data-cn-address]') ? active.selectionStart : null;
    this.el.innerHTML = html ? html() : '';
    if (caret !== null) {
      const input = this.el.querySelector('[data-cn-address]');
      if (input) { try { input.focus(); input.setSelectionRange(caret, caret); } catch (_) { /* no caret to restore */ } }
    }
    this._markCursor();
    this._renderLive();
    if (s.screen === 'steps') this._mountPanel();
    if (s.screen === 'done' && this.doneMs > 0) this.doneTimer = setTimeout(() => this._dispatch({ type: 'press', id: 'play' }), this.doneMs);
  }

  /** What follows the server without a redraw: the status light and what hangs off it. */
  _renderLive() {
    const box = this.el.querySelector('[data-cn-light]');
    if (!box) return;
    const light = lightOf(this.status, { screen: this.state.screen });
    const sig = JSON.stringify(light);
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    box.className = `cn-light cn-light-${light.tone}`;
    box.innerHTML = `<span class="cn-lamp"></span><div><b>${esc(light.title)}</b><p>${esc(light.help)}</p></div>`;
  }

  _head(step, title, sub = '') {
    const pips = [1, 2, 3].map((n) => `<i class="${n === step ? 'cn-now' : n < step ? 'cn-was' : ''}"></i>`).join('');
    return `<header class="cn-head"><div class="cn-pips">${step ? pips : ''}<span>${step ? `STEP ${step} OF 3` : ''}</span></div><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ''}</header>`;
  }

  _buttons() {
    const s = this.state;
    const list = buttonsOf(s, this.cat);
    // a step with a download: that is the button to press until the game has seen the step done
    const dl = list.includes('get') ? downloadFor(deviceOf(this.cat, s.deviceId), s.step) : null;
    const main = dl && !s.linked && (s.ticks || {})[s.step] !== true ? 'get' : null;
    const text = (id) => (id === 'get' && dl ? `${esc(dl.label)} ›` : BUTTON_TEXT[id]);
    // v4:nova the NOVA box draws its own buttons (_novaBox); each keeps its place in the list, so the arrows reach it
    return `<nav class="cn-btns">${list.map((id, i) => (inNovaBox(id) ? '' : `<button type="button" class="cn-btn${(main ? id === main : GO.has(id)) ? ' cn-go' : ''}" data-cn-btn="${id}" data-cn-item="${i}">${text(id)}</button>`)).join('')}</nav>`;
  }

  /** v4:nova Under a NOVA's steps: the devices to choose from when several answered, and the field for typing its address. */
  _novaBox() {
    const s = this.state, n = s.nova;
    if (!n || (!n.devices.length && !n.ask && !n.manual)) return '';
    const list = buttonsOf(s, this.cat);
    const search = (n.search ?? n.manual) ? `<button type="button" class="cn-btn" data-cn-btn="search" data-cn-item="${list.indexOf('search')}">${BUTTON_TEXT.search}</button>` : '';
    const picks = n.devices.length ? `<h3>WHICH ONE IS YOURS?</h3>
      <div class="cn-nova-list">${n.devices.map((d, i) => `<button type="button" class="cn-btn cn-pick${d.on ? ' cn-pick-on' : ''}" data-cn-btn="pick-${i}" data-cn-item="${list.indexOf(`pick-${i}`)}"><b>${esc(d.label)}</b><small>${d.on ? 'IN USE · ' : ''}${esc(d.where)}</small></button>`).join('')}</div>` : '';
    const draft = this.novaDraft !== null ? this.novaDraft : String(n.manual || '').replace(/:2921$/, '');
    const form = n.ask ? `<h3>${n.manual ? 'THE ADDRESS THE GAME IS TRYING' : 'OR TYPE THE NOVA\'S ADDRESS'}</h3>
      <div class="cn-nova-form" data-cn-free>
        <input type="text" data-cn-address data-cn-item="${list.indexOf('address')}" inputmode="url" spellcheck="false" autocomplete="off" maxlength="80" placeholder="192.168.1.50" value="${esc(draft)}" aria-label="The NOVA's address">
        <button type="button" class="cn-btn cn-go" data-cn-go>CONNECT ›</button>
        ${search}
      </div>
      <p${this.novaNote ? ' class="cn-warn"' : ''}>${this.novaNote ? esc(this.novaNote) : 'YOUR ROUTER\'S LIST OF DEVICES SHOWS IT. <kbd>ENTER</kbd> TO TYPE, <kbd>ENTER</kbd> AGAIN TO CONNECT.'}</p>`
      // connected to a typed address: say so, and offer the way back to the search
      : n.manual ? `<h3>USING THE ADDRESS YOU TYPED</h3><div class="cn-nova-form"><b class="cn-nova-at">${esc(n.manual)}</b>${search}</div>` : '';
    return `<section class="cn-nova">${picks}${form}</section>`;
  }

  _brands() {
    const cat = this.cat;
    const tiles = brandList(cat).map((b, i) => `<button type="button" class="cn-tile cn-brand" data-cn-item="${i}"><b>${esc(b.name)}</b>${tierChip(b.tier)}</button>`).join('');
    const n = cat.brands.length;
    return `${this._head(1, 'SELECT YOUR LAUNCH MONITOR')}
      <div class="cn-grid" style="--cn-cols:${BRAND_COLS}">${tiles}</div>
      <div class="cn-wide">
        <button type="button" class="cn-tile cn-special" data-cn-item="${n}"><b>I DON'T HAVE ONE</b><span>JUST LET ME TRY IT</span></button>
        <button type="button" class="cn-tile cn-special" data-cn-item="${n + 1}"><b>MINE ISN'T LISTED</b><span>I'LL POINT MY CONNECTOR AT THIS PC MYSELF</span></button>
      </div>
      <footer class="cn-keys"><span><kbd>←↑↓→</kbd> CHOOSE</span><span><kbd>ENTER</kbd> SELECT</span></footer>`;
  }

  _models() {
    const cat = this.cat, s = this.state;
    const brand = cat.brands.find((b) => b.id === s.brandId);
    const how = (d) => (d.route === 'foresight-bridge' ? 'THROUGH GSPCONNECT, BUILT IN' : d.route === 'nova' ? 'NO CONNECTOR: THE GAME FINDS IT ITSELF' : d.connector ? `WITH ${esc(d.connector.name.split(' (')[0]).toUpperCase()}` : 'NO WAY IN YET');
    const tiles = devicesOf(cat, s.brandId).map((d, i) => `<button type="button" class="cn-tile cn-model" data-cn-item="${i}">
        ${tierChip(d.tier)}<b>${esc(d.name)}</b><span>${how(d)}</span></button>`).join('');
    return `${this._head(1, `${brand ? brand.name : ''}: WHICH ONE?`)}
      <div class="cn-models">${tiles}</div>
      <nav class="cn-btns"><button type="button" class="cn-btn" data-cn-btn="back">‹ BACK</button></nav>
      <footer class="cn-keys"><span><kbd>←→</kbd> CHOOSE</span><span><kbd>ENTER</kbd> SELECT</span><span><kbd>ESC</kbd> BACK</span></footer>`;
  }

  _values(dev) {
    const cat = this.cat;
    const a = addressFor(cat, dev);
    const settings = (dev.settings || []).map((x) => ({ label: x.label, value: fill(x.value, { address: a.address, port: cat.port }) }));
    if (!settings.length) return '';
    const note = a.missing ? '<p class="cn-warn">THIS PC HAS NO NETWORK ADDRESS: CONNECT IT TO YOUR NETWORK FIRST.</p>'
      : dev.address === 'either' ? `<p>CONNECTOR ON THIS PC: 127.0.0.1${a.lan ? ` · ON ANOTHER DEVICE: ${esc(a.lan)}` : ''}</p>`
        : a.wantsLan ? `<p>THIS PC'S ADDRESS ON YOUR NETWORK${a.others.length ? ` (ALSO ${a.others.map(esc).join(', ')})` : ''}</p>`
          : '<p>THE CONNECTOR RUNS ON THIS PC</p>';
    return `<section class="cn-values"><h3>TYPE THIS IN YOUR CONNECTOR</h3>
      <dl>${settings.map((x) => `<div><dt>${esc(x.label)}</dt><dd>${esc(x.value)}</dd></div>`).join('')}</dl>${note}</section>`;
  }

  _steps() {
    const cat = this.cat, s = this.state;
    const dev = deviceOf(cat, s.deviceId);
    if (!dev) return '';
    const brand = cat.brands.find((b) => b.id === dev.brand);
    const name = dev.id === 'other' ? 'A CONNECTOR THAT IS NOT LISTED' : fullName(brand && brand.name, dev.name);
    const guide = guideOf(dev);
    const ticks = s.ticks || {};
    const checked = new Set(((guide && guide.checks) || []).map((c) => c.step));   // the steps the game can see for itself
    const seen = (i) => (i !== s.step || !checked.has(i) ? '' : ticks[i] === true ? '<small class="cn-auto cn-auto-ok">DONE: THE GAME CAN SEE IT</small>' : '<small class="cn-auto">THE GAME TICKS THIS WHEN IT SEES IT</small>');
    const steps = dev.steps.map((t, i) => `<li class="${i === s.step ? 'cn-now' : i < s.step ? 'cn-was' : ''}${ticks[i] === true ? ' cn-ok' : ''}"><i>${ticks[i] === true ? '✓' : i + 1}</i><span>${esc(t)}${seen(i)}</span></li>`).join('');
    const caution = guide && guide.warning ? `<p class="cn-caution"><b>GOOD TO KNOW</b>${esc(guide.warning)}</p>` : '';
    const connector = dev.connector ? `<p class="cn-connector"><span>${dev.route === 'nova' ? 'NO CONNECTOR NEEDED' : 'CONNECTOR'}</span><b>${esc(dev.connector.name)}</b>${/^https:/.test(dev.connector.url) ? `<a href="${esc(dev.connector.url)}" target="_blank" rel="noopener noreferrer">${esc(dev.connector.url.replace(/^https:\/\//, ''))}</a>` : ''}</p>` : '';
    const needs = (dev.needs || []).length ? `<div class="cn-needs"><span>YOU NEED</span><ul>${dev.needs.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : '';
    const notes = (dev.notes || []).slice(0, 2).map((n) => `<li>${esc(n)}</li>`).join('');
    return `${this._head(2, 'GET CONNECTED', `<b>${esc(name)}</b>${tierChip(dev.tier)}`)}
      <div class="cn-cols">
        <section class="cn-main">
          <ol class="cn-steps">${steps}</ol>
          ${this._values(dev)}
          ${dev.route === 'nova' ? this._novaBox() : ''}
        </section>
        <aside class="cn-side">
          <div data-cn-light class="cn-light"></div>
          ${dev.route === 'foresight-bridge' ? `${needs}<div class="cn-fb" data-cn-fb data-cn-free></div>` : `${caution}${connector}${needs}${notes ? `<ul class="cn-notes">${notes}</ul>` : ''}`}
        </aside>
      </div>
      ${this._buttons()}
      <footer class="cn-keys${buttonsOf(s, cat).includes('get') ? ' cn-keys-far' : ''}">${buttonsOf(s, cat).includes('get') || buttonsOf(s, cat).some(inNovaBox) ? '<span><kbd>←→</kbd> CHOOSE</span><span><kbd>ENTER</kbd> SELECT</span>' : `<span><kbd>ENTER</kbd> ${s.linked ? 'HIT A BALL' : 'NEXT'}</span>`}<span><kbd>ESC</kbd> BACK</span></footer>`;
  }

  _unsupported() {
    const cat = this.cat, s = this.state;
    const dev = deviceOf(cat, s.deviceId);
    if (!dev) return '';
    const brand = cat.brands.find((b) => b.id === dev.brand);
    return `${this._head(2, 'NOT SUPPORTED YET', `<b>${esc(fullName(brand && brand.name, dev.name))}</b>${tierChip(dev.tier)}`)}
      <div class="cn-why"><p>${esc(dev.why || '')}</p>
        <p class="cn-soft">YOU CAN STILL PLAY: THE GAME HAS TEST SWINGS, AND A LAUNCH MONITOR CAN BE CONNECTED LATER IN SETTINGS.</p></div>
      ${this._buttons()}
      <footer class="cn-keys"><span><kbd>ENTER</kbd> SELECT</span><span><kbd>ESC</kbd> BACK</span></footer>`;
  }

  _hit() {
    const s = this.state;
    const t = shotText(s.shot);
    const body = t ? `<div class="cn-seen"><h2>${esc(t.headline)}</h2>
        <div class="cn-stats">${t.stats.map((x) => `<div><span>${x.label}</span><b>${esc(x.value)}</b><i>${esc(x.unit)}</i></div>`).join('')}</div>
        ${t.issues.length ? `<div class="cn-wrong"><b>THAT LOOKS WRONG</b><ul>${t.issues.map((i) => `<li>${esc(i.text)}</li>`).join('')}</ul></div>`
    : '<p class="cn-soft">DO THOSE NUMBERS MATCH YOUR LAUNCH MONITOR? THIS BALL DID NOT COUNT IN ANY GAME.</p>'}
      </div>`
      : `<div class="cn-target"><div class="cn-ball"></div><h2>HIT A BALL</h2><p>ANY CLUB, A FULL SWING. IT WILL NOT COUNT IN ANY GAME.</p></div>
        <div data-cn-light class="cn-light cn-light-wide"></div>`;
    return `${this._head(3, t ? 'CONNECTED' : 'ONE BALL TO CHECK')}
      <div class="cn-hit">${body}</div>
      ${this._buttons()}
      <footer class="cn-keys"><span><kbd>ENTER</kbd> SELECT</span><span><kbd>ESC</kbd> BACK</span></footer>`;
  }

  _done() {
    const s = this.state, st = this.status || {};
    const dev = deviceOf(this.cat, s.deviceId);
    const line = s.deviceId === 'none' || (dev && dev.tier === 'unsupported') ? 'PLAYING WITH TEST SWINGS. CONNECT A LAUNCH MONITOR ANY TIME IN SETTINGS.'
      : s.shot ? 'YOUR LAUNCH MONITOR IS CONNECTED AND TESTED.'
        : st.connected ? 'YOUR LAUNCH MONITOR IS CONNECTED.'
          : 'NOT CONNECTED YET. THE GAME KEEPS LISTENING: FINISH IT ANY TIME IN SETTINGS.';
    return `<div class="cn-done"><h1>YOU'RE OFF TO THE RACES</h1><p>${line}</p></div>
      ${this._buttons()}`;
  }

  /** The Foresight bridge's own panel, when the build has it (public/arcade/foresight-panel.js). */
  async _mountPanel() {
    const box = this.el.querySelector('[data-cn-fb]');
    if (!box) return;
    let mod = null;
    try { mod = await import('./foresight-panel.js'); } catch (_) { mod = null; }
    if (this.disposed || !mod || !mod.mountForesightPanel || !box.isConnected) return;
    try { this.panel = mod.mountForesightPanel(box, { fetchJson: this.fetchJson, events: this.events }); } catch (_) { this.panel = null; }
  }
}

export default ConnectWizard;
