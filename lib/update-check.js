'use strict';
// Tells an installed player that a newer version is out (docs/sim-clash-shell.md "Updates").
//
// The game is an unsigned Windows installer on GitHub Releases, so the most it does is POINT
// at the download: the title screen shows a quiet chip, and pressing it opens the install
// page in the player's own browser. Nothing is ever downloaded or installed by the game.
//
// What is asked, and how often:
//   GET https://api.github.com/repos/<owner>/<repo>/releases/latest, with a generic User-Agent
//   and the GitHub Accept header and nothing else (no player name, no ids, no version, no
//   cookies). Once a few seconds after start, then at most once every 24 h while the game
//   runs. The last answer is kept in <data dir>/update-check.json, so a restart within 24 h
//   does not ask again. The owner and repo come from public/product.json (lib/product.js).
//
// The switch: SETTINGS > CHECK FOR UPDATES (kept in the same file, { settings: { updateCheck } }).
// Off: no request is ever made.
//
// Never in tests or private servers: BIRDIE_NO_UPDATE_CHECK=1, `node --test`
// (NODE_TEST_CONTEXT), or a server on its own data dir (BIRDIE_DATA_DIR) outside the desktop
// app. The installed app sets BIRDIE_DATA_DIR itself (main.js), which is why that guard only
// counts when this is not running inside Electron.
//
// Never throws, and any failure is one short log line and an "unknown" answer.

const https = require('https');
const fs = require('fs');
const path = require('path');

const FILE_NAME = 'update-check.json';
const FILE_VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_DELAY_MS = 5000;        // after start: never in the way of the game coming up
const TICK_MS = 60 * 60 * 1000;     // how often the timer looks whether a day has gone by
const TIMEOUT_MS = 8000;
const MAX_BYTES = 200 * 1024;       // a release answer is a few KB; anything far bigger is not one
const FORCE_GAP_MS = 60 * 1000;     // POST /api/update/check: at most once a minute
const USER_AGENT = 'sim-clash-update-check';
// The site's own domain (site/config.js `domain`). That file is the site's and is not in the
// installed app, so the name is repeated here; '' would point at the GitHub release instead.
const SITE_DOMAIN = 'simclashgolf.com';
const DEFAULTS = Object.freeze({ updateCheck: true });

function badSetting(message) {
  const err = new Error(message);
  err.code = 'BAD_SETTING';
  return err;
}

// The update settings after applying `patch` on top of `current` (lib/settings.js style):
// throws BAD_SETTING on a value it can't use; unknown keys are ignored.
function normalizeUpdateSettings(patch, current = DEFAULTS) {
  const out = { ...DEFAULTS, ...current };
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return out;
  if (patch.updateCheck !== undefined) {
    if (typeof patch.updateCheck !== 'boolean') throw badSetting('updateCheck must be true or false');
    out.updateCheck = patch.updateCheck;
  }
  return out;
}

// ------------------------------------------------------------ versions
// 1.0.0, 1.0.0-beta.3, v1.0.0-beta.10 (a leading v is ignored; +build is ignored). null: not a version.
function parseVersion(v) {
  if (typeof v !== 'string') return null;
  const m = /^[vV]?(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/.exec(v.trim());
  if (!m) return null;
  return { main: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] };
}

// -1, 0 or 1 the way semver orders them (1.0.0-beta.9 < 1.0.0-beta.10 < 1.0.0), or null when
// either is not a version.
function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.main[i] !== y.main[i]) return x.main[i] < y.main[i] ? -1 : 1;
  // a release is newer than any prerelease of the same number
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : (x.pre.length ? -1 : 1);
  const num = (s) => /^\d+$/.test(s);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    if (num(p) && num(q)) return +p < +q ? -1 : 1;
    if (num(p) !== num(q)) return num(p) ? -1 : 1;   // numbers sort before words
    return p < q ? -1 : 1;
  }
  return 0;
}

/** True only when `latest` is a version and is newer than `current`; garbage is never newer. */
function isNewer(latest, current) { return compareVersions(latest, current) === 1; }

// ------------------------------------------------------------ the page to open
function releasesPage(owner, repo) { return `https://github.com/${owner}/${repo}/releases/latest`; }

// Only an https address on github.com or the site's own domain is ever handed to the page
// (which opens it in the player's browser); anything else is the releases page.
function safeUrl(u, { owner, repo, site = SITE_DOMAIN } = {}) {
  const fallback = releasesPage(owner, repo);
  if (typeof u !== 'string' || u.length > 500) return fallback;
  let url;
  try { url = new URL(u); } catch (_) { return fallback; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return fallback;
  const host = url.hostname.toLowerCase();
  const ok = host === 'github.com' || (!!site && (host === site || host === `www.${site}`));
  return ok ? url.href : fallback;
}

/** The site's install page when the site is known, else the release's own page (checked). */
function pageFor(htmlUrl, { owner, repo, site = SITE_DOMAIN } = {}) {
  if (site) return `https://${site}/install.html`;
  return safeUrl(htmlUrl, { owner, repo, site });
}

// ------------------------------------------------------------ the request
// { status, body } (body: the text, at most maxBytes), or a rejection on a network error,
// a timeout or a body that is too big. Only Node's own https.
function httpsGetText(url, headers, { timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => { if (!done) { done = true; fn(v); } };
    const req = https.get(url, { headers, timeout: timeoutMs }, (res) => {
      const status = res.statusCode;
      if (status !== 200) { res.resume(); finish(resolve, { status, body: '' }); return; }
      let size = 0;
      const parts = [];
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) { req.destroy(new Error('answer too big')); return; }
        parts.push(c);
      });
      res.on('end', () => finish(resolve, { status, body: Buffer.concat(parts).toString('utf8') }));
      res.on('error', (e) => finish(reject, e));
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', (e) => finish(reject, e));
  });
}

// ------------------------------------------------------------ guards
/** Whether this process may ever ask: never in tests or on a private dev server. */
function checkAllowed(env = process.env, versions = process.versions) {
  if (env.BIRDIE_NO_UPDATE_CHECK === '1') return false;
  if (env.NODE_TEST_CONTEXT) return false;
  const inApp = !!(versions && versions.electron);
  if (env.BIRDIE_DATA_DIR && !inApp) return false;
  return true;
}

// ------------------------------------------------------------ the checker
/**
 * @param {object} o
 *   dataDir   where update-check.json is kept
 *   current   this build's version (package.json)
 *   owner, repo   the GitHub repository (public/product.json repo)
 *   site      the site's domain ('' : the release page is opened instead)
 *   fetch     (url, headers, {timeoutMs, maxBytes}) => Promise<{status, body}> (tests inject one)
 *   allowed   whether any request may be made at all (default: checkAllowed())
 *   now, log, onChange(result), timeoutMs
 */
function createUpdateChecker({
  dataDir, current, owner, repo, site = SITE_DOMAIN, fetch = httpsGetText, allowed = checkAllowed(),
  now = () => Date.now(), log = console, onChange = () => {}, timeoutMs = TIMEOUT_MS,
} = {}) {
  const file = dataDir ? path.join(dataDir, FILE_NAME) : null;
  let settings = { ...DEFAULTS };
  let last = { latest: null, publishedAt: null, htmlUrl: null, checkedAt: null };
  let forcedAt = -Infinity;
  let inflight = null;
  let timer = null;

  // a missing or broken file: the defaults (never a reason not to start)
  if (file) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        try { settings = normalizeUpdateSettings(data.settings); } catch (_) { settings = { ...DEFAULTS }; }
        const l = data.last && typeof data.last === 'object' ? data.last : {};
        last = {
          latest: parseVersion(l.latest) ? String(l.latest).trim() : null,
          publishedAt: typeof l.publishedAt === 'string' ? l.publishedAt.slice(0, 40) : null,
          htmlUrl: typeof l.htmlUrl === 'string' ? safeUrl(l.htmlUrl, { owner, repo, site }) : null,
          checkedAt: Number.isFinite(l.checkedAt) ? l.checkedAt : null,
        };
      }
    } catch (err) {
      if (err.code !== 'ENOENT') log.warn(`[update] ignoring ${FILE_NAME}: ${err.message}`);
    }
  }

  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: FILE_VERSION, settings, last }, null, 2));
      fs.renameSync(tmp, file);
    } catch (err) { log.warn(`[update] could not save ${FILE_NAME}: ${err.message}`); }
  }

  function state() {
    const newer = settings.updateCheck && !!last.latest && isNewer(last.latest, current);
    return {
      enabled: settings.updateCheck,
      current: current || null,
      latest: last.latest,
      newer,
      url: pageFor(last.htmlUrl, { owner, repo, site }),
      publishedAt: last.publishedAt,
      checkedAt: last.checkedAt ? new Date(last.checkedAt).toISOString() : null,
    };
  }

  const due = () => !last.checkedAt || now() - last.checkedAt >= DAY_MS || last.checkedAt > now() + DAY_MS;

  async function ask() {
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`;
    const headers = { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' };
    let got = null, why = '';
    let tm = null;
    try {
      const timeout = new Promise((_, reject) => { tm = setTimeout(() => reject(new Error('timed out')), timeoutMs); });
      const r = await Promise.race([Promise.resolve().then(() => fetch(url, headers, { timeoutMs, maxBytes: MAX_BYTES })), timeout]);
      if (!r || r.status !== 200) why = `answer ${r && r.status}`;
      else if (typeof r.body !== 'string' || r.body.length > MAX_BYTES) why = 'answer too big';
      else {
        const data = JSON.parse(r.body);
        const tag = data && typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
        if (!parseVersion(tag)) why = 'no version in the answer';
        else got = { latest: tag.replace(/^[vV]/, ''), publishedAt: typeof data.published_at === 'string' ? data.published_at.slice(0, 40) : null, htmlUrl: safeUrl(data.html_url, { owner, repo, site }) };
      }
    } catch (err) {
      why = err && err.message ? String(err.message).slice(0, 60) : 'failed';
    } finally { clearTimeout(tm); }
    // tried: the 24 h starts again either way, so an offline PC is not asked every hour
    last = got ? { ...got, checkedAt: now() } : { ...last, checkedAt: now() };
    save();
    if (got) { if (isNewer(got.latest, current)) log.log(`[update] a newer version is out: ${got.latest} (this is ${current})`); }
    else log.warn(`[update] could not check for a newer version (${why})`);
    const out = state();
    try { onChange(out); } catch (_) { /* the page asks again */ }
    return out;
  }

  /** Ask now if allowed, switched on and due (force: whatever the 24 h, once a minute). */
  function check({ force = false } = {}) {
    if (!allowed || !settings.updateCheck || !owner || !repo || owner === 'OWNER') return Promise.resolve(state());
    if (inflight) return inflight;
    if (force) {
      if (now() - forcedAt < FORCE_GAP_MS) return Promise.resolve(state());
      forcedAt = now();
    } else if (!due()) return Promise.resolve(state());
    inflight = ask().finally(() => { inflight = null; });
    return inflight;
  }

  /** True when a forced check would be turned away right now (the once-a-minute limit). */
  function forceLimited() { return now() - forcedAt < FORCE_GAP_MS; }

  function setSettings(patch) {
    const before = settings.updateCheck;
    settings = normalizeUpdateSettings(patch, settings);
    save();
    const out = state();
    if (before !== settings.updateCheck) { try { onChange(out); } catch (_) { /* fine */ } }
    if (!before && settings.updateCheck && timer) { clearTimeout(timer); timer = setTimeout(tick, FIRST_DELAY_MS); timer.unref?.(); }
    return out;
  }

  function tick() {
    timer = null;
    check().catch(() => {}).finally(() => {
      if (stopped) return;
      timer = setTimeout(tick, TICK_MS);
      timer.unref?.();   // never what keeps the process alive
    });
  }
  let stopped = true;
  function start() {
    if (!allowed || !stopped) return false;
    stopped = false;
    timer = setTimeout(tick, FIRST_DELAY_MS);
    timer.unref?.();
    return true;
  }
  function stop() { stopped = true; if (timer) clearTimeout(timer); timer = null; }

  return { state, check, forceLimited, setSettings, start, stop, get settings() { return { ...settings }; } };
}

module.exports = {
  createUpdateChecker, compareVersions, parseVersion, isNewer, safeUrl, pageFor, releasesPage, checkAllowed,
  normalizeUpdateSettings, httpsGetText, DEFAULTS, SITE_DOMAIN, USER_AGENT, FILE_NAME, DAY_MS, FORCE_GAP_MS, FIRST_DELAY_MS,
};
