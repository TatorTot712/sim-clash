'use strict';
// Round settings the player picks in the menu, kept across restarts in
// BIRDIE_DATA_DIR/settings.json (a bad or missing file: the defaults).
//
//   gimmeFt   0..10   a ball that stops on the green this close to the cup is given
//                     (holed, +1 stroke); 0 = every putt is holed out
//   units     'yd' | 'metric'   v5:units how distances and speeds are WRITTEN on screen: yards,
//                     feet and mph, or metres and km/h (public/units.mjs). Nothing else follows
//                     it: every number the game keeps, sends or compares stays in yards, feet
//                     and mph. ('m' is not a value: the metric system is named, not one unit.)
//
// gimmeYd is the old name of gimmeFt: it always held feet, and a body or file that
// still uses it is read as gimmeFt.

const fs = require('fs');
const path = require('path');

const GIMME_MAX_FT = 10;
const UNIT_SYSTEMS = Object.freeze(['yd', 'metric']);   // v5:units (public/units.mjs UNIT_SYSTEMS)
const DEFAULTS = Object.freeze({ gimmeFt: 3, units: 'yd' });   // (8 ft until v6)
// v6:units Where golf is played in yards. Everywhere else a first run starts in METRES, so a
// player in Europe or Australia does not have to find the setting first (they asked: "is there
// a metric version?"). The country is the PC's own region (main.js: Electron's
// app.getLocaleCountryCode, passed as BIRDIE_COUNTRY); unknown: yards, as before. It only
// decides the units until the player picks: the pick is saved and is never changed again.
const YARD_COUNTRIES = new Set(['US', 'GB', 'IE', 'CA', 'JP', 'PR']);
function regionUnits(country) {
  const c = String(country == null ? '' : country).trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return DEFAULTS.units;
  return YARD_COUNTRIES.has(c) ? 'yd' : 'metric';
}
// The settings of a first run (no file yet) for a PC in `country`.
function firstRunSettings(country) {
  return { ...DEFAULTS, units: regionUnits(country) };
}
// 1: before the 3 ft default (a saved gimmeFt of exactly 8 is read once as 3). 2: now.
const FILE_VERSION = 2;
const OLD_GIMME_DEFAULT_FT = 8;

function badSetting(message) {
  const err = new Error(message);
  err.code = 'BAD_SETTING';
  return err;
}

// The settings after applying `patch` on top of `current`; throws BAD_SETTING on a
// value it can't use. Unknown keys are ignored.
function normalizeSettings(patch, current = DEFAULTS) {
  const out = { ...DEFAULTS, ...current };
  delete out.gimmeYd;
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return out;
  const g = 'gimmeFt' in patch ? patch.gimmeFt : patch.gimmeYd;
  if (g !== undefined) {
    const n = typeof g === 'string' && g.trim() !== '' ? Number(g) : g;
    if (typeof n !== 'number' || !Number.isFinite(n)) throw badSetting('gimmeFt must be a number of feet');
    out.gimmeFt = Math.round(Math.max(0, Math.min(GIMME_MAX_FT, n)) * 2) / 2;
  }
  if (patch.units !== undefined) {
    if (!UNIT_SYSTEMS.includes(patch.units)) throw badSetting('units must be yd or metric');   // v5:units
    out.units = patch.units;
  }
  return out;
}

function loadSettingsFile(file, log = console, { country } = {}) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (err) {
    if (err.code !== 'ENOENT') log.warn(`[settings] cannot read ${path.basename(file)}: ${err.message}`);
    return null;
  }
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object');
    const saved = data.settings && typeof data.settings === 'object' ? data.settings : data;
    const out = normalizeSettings(saved);
    // v6:units a file from before UNITS existed says nothing about them: the country decides, once
    if (!('units' in saved)) out.units = regionUnits(country);
    // once: a file from before the 3 ft default (version 1, or none) that still has the old
    // default of 8 ft is read as 3; anything else the player chose is kept. It is written
    // back in the new version at once, so this never runs twice.
    const version = data.settings && Number.isFinite(data.version) ? data.version : 1;
    const g = 'gimmeFt' in saved ? saved.gimmeFt : saved.gimmeYd;
    if (version < FILE_VERSION && Number(g) === OLD_GIMME_DEFAULT_FT) {
      out.gimmeFt = DEFAULTS.gimmeFt;
      try { saveSettingsFile(file, out); } catch (e) { log.warn(`[settings] could not save ${path.basename(file)}: ${e.message}`); }
    }
    return out;
  } catch (err) {
    log.warn(`[settings] ignoring ${path.basename(file)}: ${err.message}`);
    return null;
  }
}

function saveSettingsFile(file, s) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: FILE_VERSION, settings: normalizeSettings(s) }, null, 2));
  fs.renameSync(tmp, file);
}

module.exports = { DEFAULTS, GIMME_MAX_FT, UNIT_SYSTEMS, YARD_COUNTRIES, regionUnits, firstRunSettings, normalizeSettings, loadSettingsFile, saveSettingsFile };
