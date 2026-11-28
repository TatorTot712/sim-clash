'use strict';
// v5:display How the game's page asks the desktop window which display it is on, and moves it.
//
// The page has no way into Electron's main process (contextIsolation is on and there is no
// preload script), and it already talks to the game server over HTTP. The server runs
// inside the main process (main.js requires it), so main.js registers a handler here and
// the server answers /api/display with it: no preload, no IPC, nothing new exposed to the
// page's JavaScript.
//
//   GET  /api/display             { ok, available, displays: [{ n, id, width, height, primary, current }], shortcut }
//   POST /api/display { id }      move the game to that display (and remember it)
//   POST /api/display { next }    move it to the next one
//
// Only the window of this PC is answered: a request that is not from the loopback address
// is told the setting is not available (a tablet mirroring the game cannot move the window),
// and a move must carry the nonce main.js hands to its own window only (as activating an HD
// course does). Under `node server.js` nothing is registered: available is false and the
// setting is not offered.

let handler = null;

/**
 * main.js: { nonce, list() -> [{ n, id, width, height, primary, current }], choose(id) -> boolean, next() -> boolean }.
 * null takes it away again.
 */
function register(h) {
  handler = h && typeof h.list === 'function' ? h : null;
}

const SHORTCUT = 'SHIFT+F11';

function answer() {
  let displays = [];
  try { displays = handler.list() || []; } catch (_) { displays = []; }
  return { ok: true, available: displays.length > 0, displays, shortcut: SHORTCUT };
}

/** Answers GET and POST /api/display. `json(res, obj, code)` and `readBody(req)` are the server's own. */
async function handle(req, res, { loopback = false, json, readBody }) {
  if (!handler || !loopback) {
    if (req.method === 'POST') return json(res, { ok: false, available: false, displays: [], error: 'The display is chosen on the game\'s own screen' }, 403);
    return json(res, { ok: true, available: false, displays: [] });
  }
  if (req.method !== 'POST') return json(res, answer());
  let body;
  try { body = await readBody(req); } catch (_) { return json(res, { ok: false, error: 'Not a JSON body' }, 400); }
  if (handler.nonce && (!body || body.nonce !== handler.nonce)) return json(res, { ok: false, error: 'Only the game window can move itself', code: 'NOT_PRIMARY' }, 403);   // the nonce is never echoed
  let moved = false;
  try {
    if (body && body.next === true) moved = !!handler.next();
    else {
      const id = Number(body && body.id);
      if (!Number.isFinite(id)) return json(res, { ok: false, error: 'id must be a display id' }, 400);
      moved = !!handler.choose(id);
    }
  } catch (error) {
    return json(res, { ok: false, error: `The window could not be moved: ${error && error.message}` }, 500);
  }
  if (!moved) return json(res, { ...answer(), ok: false, error: 'That display is not connected' }, 404);
  return json(res, answer());
}

module.exports = { register, handle, SHORTCUT };
