'use strict';
// Runs main.js against a fake Electron and a fake server, and prints what it did as JSON
// (test/app-shell.test.js). argv[2]: 'ok' | 'busy' | 'second' | 'windowed' | 'muted', and
// v5:display 'display-saved' | 'display-bounds' | 'display-gone' | 'display-cycle' | 'display-unplug'
// (the fake Electron has a `screen` with two displays: 11, the primary, on the left, and 22).
const Module = require('module');
const path = require('path');
const fs = require('fs');
const os = require('os');

const scenario = process.argv[2] || 'ok';
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'main-harness-'));
if (scenario === 'windowed') fs.writeFileSync(path.join(userData, 'window.json'), '{"fullscreen":false}');
// v5:display the two displays, and what window.json remembers in each display scenario
const D1 = { id: 11, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const D2 = { id: 22, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1440 } };
const connected = [D1, D2];
const savedDisplay = {
  'display-saved': { id: 22, bounds: D2.bounds },
  'display-unplug': { id: 22, bounds: D2.bounds },
  'display-bounds': { id: 99, bounds: D2.bounds },                                  // the id changed, the place did not
  'display-gone': { id: 99, bounds: { x: 5000, y: 0, width: 1280, height: 720 } },   // not connected any more
}[scenario];
if (savedDisplay) fs.writeFileSync(path.join(userData, 'window.json'), JSON.stringify({ fullscreen: true, display: savedDisplay }));
const moves = [];           // what the window was told while being moved between displays
const screenHandlers = {};
const screen = {
  getAllDisplays: () => connected.slice(),
  getPrimaryDisplay: () => D1,
  getDisplayMatching: (b) => connected.find((d) => b.x + b.width / 2 >= d.bounds.x && b.x + b.width / 2 < d.bounds.x + d.bounds.width) || connected[0],
  on: (name, fn) => { screenHandlers[name] = fn; },
};
const log = [];
const handlers = {};
let lock = true;
let readyResolve, readyReject;
const serverReady = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
let appReady;
const whenReady = new Promise((resolve) => { appReady = resolve; });

class BrowserWindow {
  constructor(opts) {
    this.opts = opts; this.visible = opts.show !== false; this.full = !!opts.fullscreen; this.on_ = {}; this.once_ = {};
    this.webContents = {
      on: (name, fn) => { this.on_[`wc:${name}`] = fn; },
      setAudioMuted: (v) => { log.push(['setAudioMuted', v]); },
      setWindowOpenHandler: (fn) => { this.openHandler = fn; },
    };
    log.push(['window', { fullscreen: opts.fullscreen, show: opts.show, backgroundColor: opts.backgroundColor, title: opts.title, contextIsolation: opts.webPreferences.contextIsolation }]);
    BrowserWindow.last = this;
    // v5:display where it was asked to open (null: nowhere in particular, as before), and where it is
    this.at = 'x' in opts || 'y' in opts ? { x: opts.x, y: opts.y, width: opts.width, height: opts.height } : null;
    this.bounds = this.at || { x: 160, y: 70, width: opts.width, height: opts.height };
    this.security = { nodeIntegration: opts.webPreferences.nodeIntegration, preload: opts.webPreferences.preload };
  }
  getBounds() { return this.bounds; }
  setBounds(b) { this.bounds = b; moves.push(['setBounds', b]); }
  on(name, fn) { this.on_[name] = fn; }
  once(name, fn) { this.once_[name] = fn; }
  loadURL(url) { log.push(['loadURL', url.startsWith('data:') ? `data:${decodeURIComponent(url.slice(url.indexOf(',') + 1)).replace(/<style>[\s\S]*<\/style>/, '')}` : url]); return Promise.resolve(); }
  show() { this.visible = true; log.push(['show']); }
  focus() { log.push(['focus']); }
  restore() { log.push(['restore']); }
  isVisible() { return this.visible; }
  isMinimized() { return false; }
  isDestroyed() { return false; }
  isFullScreen() { return this.full; }
  setFullScreen(v) { this.full = v; log.push(['setFullScreen', v]); moves.push(['setFullScreen', v]); if (this.on_[v ? 'enter-full-screen' : 'leave-full-screen']) this.on_[v ? 'enter-full-screen' : 'leave-full-screen'](); }
  reload() {}
}
const electron = {
  app: {
    isPackaged: false,
    setName: (n) => log.push(['setName', n]),
    getPath: () => userData,
    requestSingleInstanceLock: () => lock,
    quit: () => log.push(['quit']),
    whenReady: () => whenReady,
    on: (name, fn) => { handlers[name] = fn; },
  },
  BrowserWindow,
  globalShortcut: { register: (key, fn) => { handlers[`key:${key}`] = fn; log.push(['shortcut', key]); }, unregisterAll() {} },
  shell: { openExternal: (url) => { log.push(['openExternal', url]); return Promise.resolve(); } },
  screen,   // v5:display
};
const fakeServer = { ready: serverReady, primaryNonce: 'NONCE', close() { log.push(['server.close']); } };

const realLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (request === 'electron') return electron;
  if (request === './server' && parent && /main\.js$/.test(parent.filename)) return fakeServer;
  return realLoad.call(this, request, parent, ...rest);
};
process.env.BIRDIE_NO_WATCH = '1';
process.env.BIRDIE_PORT = '8334';
delete process.env.BIRDIE_PRODUCT;
delete process.env.SIMCLASH_MUTE;
if (scenario === 'muted') process.env.SIMCLASH_MUTE = '1';
delete process.env.BIRDIE_ARCADE_DIR;

(async () => {
  if (scenario === 'second') lock = false;
  require(path.join(__dirname, '..', '..', 'main.js'));
  if (scenario === 'second') { console.log(JSON.stringify({ log })); return; }
  appReady();
  await new Promise((r) => setImmediate(r));
  log.push(['-- app ready, server not yet --']);
  const win = BrowserWindow.last;
  if (win && win.once_['ready-to-show']) win.once_['ready-to-show']();
  if (scenario === 'busy') readyReject(Object.assign(new Error('listen EADDRINUSE: address already in use 127.0.0.1:8334'), { code: 'EADDRINUSE', port: 8334 }));
  else readyResolve({ httpPort: 8334 });
  await new Promise((r) => setTimeout(r, 20));
  log.push(['-- after server --']);
  // v5:display ---- the display scenarios: what the settings screen and the shortcut do, and a display going away
  const display = {};
  const readPrefs = () => { try { return JSON.parse(fs.readFileSync(path.join(userData, 'window.json'), 'utf8')); } catch (_) { return null; } };
  if (scenario.startsWith('display-')) {
    const bridge = require(path.join(__dirname, '..', '..', 'lib', 'display-bridge.js'));
    const ask = async (method, body, loopback = true) => {
      let out = null;
      await bridge.handle({ method }, {}, { loopback, json: (_res, obj, code = 200) => { out = { code, ...obj }; }, readBody: async () => body });
      return out;
    };
    const take = () => moves.splice(0);
    display.list = await ask('GET');
    display.lan = await ask('GET', null, false);
    if (scenario === 'display-cycle') {
      take();
      handlers['key:Shift+F11']();
      display.first = { moves: take(), prefs: readPrefs(), list: (await ask('GET')).displays };
      handlers['key:Shift+F11']();
      display.second = { moves: take(), prefs: readPrefs() };
      display.noNonce = await ask('POST', { id: 22 });
      display.wrongNonce = await ask('POST', { id: 22, nonce: 'nope' });
      display.afterRefused = { moves: take(), prefs: readPrefs() };
      display.lanMove = await ask('POST', { id: 22, nonce: 'NONCE' }, false);
      display.chosen = await ask('POST', { id: '22', nonce: 'NONCE' });
      display.afterChosen = { moves: take(), prefs: readPrefs() };
      display.unknown = await ask('POST', { id: 77, nonce: 'NONCE' });
      display.next = await ask('POST', { next: true, nonce: 'NONCE' });
      display.afterNext = { moves: take(), prefs: readPrefs() };
      // the window itself reads Shift+F11 only when the global shortcut could not be had: here it could
      let eaten = false;
      win.on_['wc:before-input-event']({ preventDefault() { eaten = true; } }, { type: 'keyDown', key: 'F11', shift: true });
      display.windowKey = { eaten, moves: take() };
    }
    if (scenario === 'display-unplug') {
      take();
      connected.splice(connected.indexOf(D2), 1);
      screenHandlers['display-removed']({}, D2);
      display.removed = { moves: take(), prefs: readPrefs(), list: (await ask('GET')).displays };
      screenHandlers['display-removed']({}, { id: 55 });   // some other display going away moves nothing
      display.other = take();
      connected.push(D2);
      screenHandlers['display-added']({}, D2);
      display.added = { moves: take(), prefs: readPrefs() };
    }
    display.shortcuts = log.filter((l) => l[0] === 'shortcut').map((l) => l[1]);
  }
  if (scenario !== 'busy' && !scenario.startsWith('display-')) {
    // Alt+Enter, then F11, then a second launch
    let prevented = false;
    win.on_['wc:before-input-event']({ preventDefault() { prevented = true; } }, { type: 'keyDown', key: 'Enter', alt: true });
    log.push(['alt+enter prevented', prevented]);
    win.on_['wc:before-input-event']({ preventDefault() { log.push(['BUG: plain Enter was eaten']); } }, { type: 'keyDown', key: 'Enter', alt: false });
    handlers['key:F11']();
    handlers['second-instance']();
    // a page asks for a new window: an https link, then things that are not
    if (win.openHandler) {
      for (const url of ['https://example.com/download', 'file:///C:/Windows/notepad.exe', 'javascript:alert(1)', 'http://example.com/plain']) {
        log.push(['new window', url, win.openHandler({ url }).action]);
      }
    }
  }
  let prefs = null;
  try { prefs = JSON.parse(fs.readFileSync(path.join(userData, 'window.json'), 'utf8')); } catch (_) { /* none written */ }
  console.log(JSON.stringify({ log, prefs, arcadeDir: process.env.BIRDIE_ARCADE_DIR || null, windowAt: win ? win.at : null, security: win ? win.security : null, display }));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
