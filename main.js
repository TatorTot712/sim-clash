'use strict';
// Electron shell: runs the sim server in the main process and opens the
// game fullscreen. `npm start` launches this; `npm run start:server`
// runs the same server headless for browser/tablet use.
const { app, BrowserWindow, globalShortcut } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const HTTP_PORT = +(process.env.BIRDIE_PORT || 8222);

// Auto-start the free Uneekor VIEW feed bridge so the launch monitor connects
// on its own — no separate `npm run watch`, no paywalled GSPconnect. Only runs
// when the VIEW ShotData folder is present, so non-Uneekor setups are untouched.
// Set BIRDIE_NO_WATCH=1 to opt out (e.g. when using GSPconnect instead).
let watcher = null;
function startWatcher() {
  if (process.env.BIRDIE_NO_WATCH) return;
  const shotDir = process.env.UNEEKOR_SHOTDATA || (process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, '..', 'LocalLow', 'Uneekor', 'VIEW', 'ShotData')
    : null);
  if (!shotDir || !fs.existsSync(shotDir)) return;
  const script = path.join(__dirname, 'tools', 'uneekor-watch.js');
  // process.execPath is the Electron binary; ELECTRON_RUN_AS_NODE makes it run
  // the bridge as a plain Node script (no separate Node install needed).
  watcher = spawn(process.execPath, [script, '--speed-scale', '2.23694'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'inherit',
  });
  watcher.on('exit', () => { watcher = null; });
}
function stopWatcher() {
  if (!watcher) return;
  try { watcher.kill(); } catch (_) { /* already gone */ }
  watcher = null;
}

// v2:release The product's name (public/product.json via lib/product.js): the window title
// and the user-data folder, so the game keeps its own settings, its own data and its own
// single-instance lock beside an Open-Birdie install. BIRDIE_PRODUCT=open-birdie: the
// original simulator, under its own name.
const product = require('./lib/product');
const asGame = process.env.BIRDIE_PRODUCT !== 'open-birdie';
if (asGame) app.setName(product.userDataDir);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Packaged builds run from a read-only app.asar; redirect the writable data
  // dir (course cache) to per-user AppData. Dev + headless (node server.js)
  // keep the repo's data/ via the env-var default in lib/course.js.
  // v6:units the PC's own region, for the units a first run starts in (lib/settings.js regionUnits:
  // metres outside the few countries that play golf in yards). Read from Windows, sent nowhere.
  if (!process.env.BIRDIE_COUNTRY) {
    try { const c = app.getLocaleCountryCode(); if (/^[A-Za-z]{2}$/.test(c || '')) process.env.BIRDIE_COUNTRY = c.toUpperCase(); } catch (_) { /* unknown: yards */ }
  }
  if (app.isPackaged) {
    // v2:release an installed app has no terminal: keep what it prints in <user data>/logs/game.log
    require('./lib/app-log').installFileLog({ dir: path.join(app.getPath('userData'), 'logs') });
    process.env.BIRDIE_DATA_DIR = path.join(app.getPath('userData'), 'data');
    process.env.BIRDIE_ART_DIR = path.join(process.resourcesPath, 'course-art');
    // v2:release the game's installer ships no real-course art packs: the folder is only named when it is there
    if (!fs.existsSync(process.env.BIRDIE_ART_DIR)) delete process.env.BIRDIE_ART_DIR;
  }
  // v2:release The arcade stages ship as a bundle (npm run prepare:arcade-data); the server
  // installs them into the data dir on boot (lib/arcade-bundle.js). Packaged: beside the
  // app in resources; from source: build/arcade-data.
  if (!process.env.BIRDIE_ARCADE_DIR) {
    process.env.BIRDIE_ARCADE_DIR = app.isPackaged ? path.join(process.resourcesPath, 'arcade-data') : path.join(__dirname, 'build', 'arcade-data');
  }
  let win = null;
  const srv = require('./server');
  srv.ready.catch(() => { /* v2:release reported on the splash below, not as an unhandled rejection */ });

  // a second launch (the shortcut clicked twice) brings the running game to the front
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      if (!win.isVisible()) win.show();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    // v2:release The window opens AT ONCE, dark, on a splash with the wordmark (lib/app-shell.js),
    // and the game replaces it when the server is up: no white flash, no blank wait, and a
    // server that cannot start (a busy port) says so on screen. Full screen on the primary
    // display by default; F11 or Alt+Enter toggles it and the choice is remembered.
    const shell = require('./lib/app-shell');
    const title = asGame ? product.name : 'Open-Birdie';
    const splashOf = (opts) => shell.splashUrl(asGame ? product : { ...product, name: title, wordmark: ['OPEN', 'BIRDIE'], tagline: '' }, opts);
    const prefsFile = path.join(app.getPath('userData'), 'window.json');
    const prefs = shell.readWindowPrefs(prefsFile);
    // v5:display The display the game is shown on (SETTINGS > DISPLAY, or Shift+F11 for the next
    // one). The choice is kept in window.json as { display: { id, bounds } } and found again by
    // its id, else by its exact bounds (lib/app-shell.js pickDisplay). No choice, or a display
    // that is not connected now: the window is opened exactly as before (the primary display),
    // and the choice is kept for when that display is back.
    const scr = require('electron').screen || null;
    const displays = () => { try { return scr ? scr.getAllDisplays() : []; } catch (_) { return []; } };
    const primaryId = () => { try { return scr ? scr.getPrimaryDisplay().id : null; } catch (_) { return null; } };
    const WINDOW = { width: 1600, height: 900 };
    const startOn = shell.pickDisplay(displays(), prefs.display);
    const startAt = startOn ? shell.windowBoundsOn(startOn, WINDOW) : null;
    win = new BrowserWindow({
      fullscreen: prefs.fullscreen,
      width: 1600,
      height: 900,
      ...(startAt || {}),   // v5:display on the chosen display (full screen there); nothing added when none is chosen
      show: false,
      autoHideMenuBar: true,
      backgroundColor: asGame ? product.colors.ink : '#0a160e',
      title,   // (the page sets its own <title> too)
      webPreferences: { contextIsolation: true },
    });
    win.on('closed', () => { win = null; });
    // A link that asks for a new window (the connection wizard's download button, a
    // connector's page) opens in the player's own browser, never as a second game window.
    // Only https addresses are handed over; anything else goes nowhere.
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//i.test(String(url || ''))) require('electron').shell.openExternal(url).catch(() => {});
      return { action: 'deny' };
    });
    // v2:final SIMCLASH_MUTE=1: the window makes no sound at all, whatever the page's own sound
    // setting says (for looking at a build on a PC somebody is using; docs/dev/packaging.md).
    // On the window itself, before anything is loaded into it, so it holds for every page.
    if (process.env.SIMCLASH_MUTE === '1' && win.webContents && typeof win.webContents.setAudioMuted === 'function') {
      win.webContents.setAudioMuted(true);
      console.log('[window] SIMCLASH_MUTE=1: the game window is muted');
    }
    const reveal = () => { if (win && !win.isDestroyed() && !win.isVisible()) win.show(); };
    win.once('ready-to-show', reveal);
    setTimeout(reveal, 2000);   // whatever happens to the splash, the window appears
    win.loadURL(splashOf()).catch(() => { /* the game page follows anyway */ });
    const toggleFullScreen = () => { if (win && !win.isDestroyed()) win.setFullScreen(!win.isFullScreen()); };
    let moving = false;   // v5:display a move between displays leaves and enters full screen itself: not the player's choice
    win.on('enter-full-screen', () => { if (moving) return; prefs.fullscreen = true; shell.writeWindowPrefs(prefsFile, prefs); });
    win.on('leave-full-screen', () => { if (moving) return; prefs.fullscreen = false; shell.writeWindowPrefs(prefsFile, prefs); });

    // v5:display ---- which display the game is on
    let onDisplay = startOn ? startOn.id : primaryId();   // the display the window is on, as last seen (it opens on the primary when none is chosen)
    win.on('moved', () => { currentId(); });               // dragged to another display while windowed
    const currentId = () => {
      try { if (scr && win && !win.isDestroyed()) onDisplay = scr.getDisplayMatching(win.getBounds()).id; } catch (_) { /* the last one known */ }
      return onDisplay != null ? onDisplay : primaryId();
    };
    // Put the window on a display, keeping full screen. remember: this is the player's choice
    // (the setting, the shortcut); not when the game only steps aside for a display that went away.
    const moveTo = (display, { remember = false } = {}) => {
      if (!display || !win || win.isDestroyed()) return false;
      const full = win.isFullScreen();
      const place = () => {
        try {
          if (win && !win.isDestroyed()) { win.setBounds(shell.windowBoundsOn(display, WINDOW)); if (full) win.setFullScreen(true); }
        } catch (error) { console.error(`[window] could not move to display ${display.id}: ${error && error.message}`); }
        moving = false;
      };
      moving = true;
      onDisplay = display.id;
      if (remember) {
        prefs.display = { id: display.id, bounds: { x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height } };
        prefs.fullscreen = full;
        shell.writeWindowPrefs(prefsFile, prefs);
      }
      try {
        if (full) {
          win.setFullScreen(false);
          // where leaving full screen takes a moment (macOS), the window is placed when it has left
          if (win.isFullScreen()) { win.once('leave-full-screen', place); return true; }
        }
      } catch (_) { /* placed anyway */ }
      place();
      return true;
    };
    const chooseDisplay = (id) => moveTo(displays().find((d) => d.id === id) || null, { remember: true });
    const nextDisplay = () => {
      const next = shell.nextDisplay(displays(), currentId());
      if (!next) { console.log('[window] Shift+F11: there is no other display to move to'); return false; }
      return moveTo(next, { remember: true });
    };
    // the settings screen asks through the game server (lib/display-bridge.js): the page has no other way in
    require('./lib/display-bridge').register({
      nonce: srv.primaryNonce,
      list: () => shell.displayList(displays(), { primaryId: primaryId(), currentId: currentId() }),
      choose: chooseDisplay,
      next: nextDisplay,
    });
    if (scr && typeof scr.on === 'function') {
      // the display the game is on was unplugged or switched off: onto the chosen one if it is
      // still there, else the primary. The choice itself is kept.
      scr.on('display-removed', (_event, gone) => {
        if (!win || win.isDestroyed() || !gone || gone.id !== onDisplay) return;
        const list = displays();
        const to = shell.pickDisplay(list, prefs.display) || list.find((d) => d.id === primaryId()) || list[0] || null;
        console.log(`[window] display ${gone.id} is gone: the game moves to display ${to ? to.id : 'none'}`);
        moveTo(to);
      });
      // the chosen display is back (a projector switched on after the game): the game returns to it
      scr.on('display-added', (_event, added) => {
        if (!win || win.isDestroyed() || !added || !prefs.display) return;
        const want = shell.pickDisplay(displays(), prefs.display);
        if (want && want.id === added.id && want.id !== currentId()) { console.log(`[window] display ${added.id} is back: the game returns to it`); moveTo(want); }
      });
    }
    let displayKeyGlobal = false;   // Shift+F11 is a global shortcut once the game is up; until then, and if another program holds it, the window reads the key itself
    win.webContents.on('before-input-event', (event, input) => {
      if (input && input.type === 'keyDown' && input.key === 'Enter' && input.alt && !input.control && !input.meta) { event.preventDefault(); toggleFullScreen(); }
      if (input && input.type === 'keyDown' && input.key === 'F11' && input.shift && !input.alt && !input.control && !input.meta && !displayKeyGlobal) { event.preventDefault(); nextDisplay(); }   // v5:display
    });

    try {
      await srv.ready;
    } catch (error) {
      console.error(`[window] the game server did not start: ${error && error.message}`);
      if (win && !win.isDestroyed()) win.loadURL(splashOf({ error: shell.startErrorText(error, { httpPort: HTTP_PORT, name: title }) })).catch(() => {});
      return;
    }
    startWatcher();
    if (!win || win.isDestroyed()) return;   // closed during the splash: the app is quitting
    // Hand the readiness nonce ONLY to the loopback Electron primary client, so
    // LAN/SSE mirrors can render but cannot activate an HD course revision.
    win.loadURL(`http://localhost:${HTTP_PORT}?primaryNonce=${srv.primaryNonce}`);
    // What goes wrong inside the window, written to the terminal's log (a frozen or blank
    // game leaves no other trace); and a window whose renderer dies comes back by itself.
    win.webContents.on('console-message', (e) => {   // the event carries level, message, lineNumber, sourceId
      if (e && e.level === 'error') console.error(`[window] ${e.message} (${e.sourceId}:${e.lineNumber})`);
    });
    win.webContents.on('render-process-gone', (_e, details) => {
      console.error(`[window] the game window stopped: ${details && details.reason} (exit ${details && details.exitCode}); reloading it`);
      if (win && !win.isDestroyed()) setTimeout(() => { if (win && !win.isDestroyed()) win.reload(); }, 500);
    });
    win.on('unresponsive', () => console.error('[window] the game window is not responding'));
    win.on('responsive', () => console.error('[window] the game window is responding again'));
    app.on('child-process-gone', (_e, details) => console.error(`[window] ${details && details.type} process gone: ${details && details.reason}`));

    globalShortcut.register('F11', toggleFullScreen);
    displayKeyGlobal = globalShortcut.register('Shift+F11', nextDisplay) !== false;   // v5:display the game to the next display, also when it opened on a screen nobody can see
  });

  app.on('will-quit', () => { globalShortcut.unregisterAll(); stopWatcher(); });
  app.on('window-all-closed', () => {
    stopWatcher();
    srv.close();
    app.quit();
  });
}
