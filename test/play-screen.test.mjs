// v7:clean The game's play screen (public/arcade/shell.css section 4, docs/arcade-v2.md "The play
// screen"): one place for each fact, a few large things in fixed places, lanes for what comes and
// goes, every detail one key away (D), nothing but the header and the shot while a ball flies.
// The pictures are the real proof (.scratch/hud-clean, tools/release/trailer/recorder.cjs); this
// holds the rules that make them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const shell = read('arcade/shell.css');
const clean = shell.slice(shell.indexOf('4. the play screen, clean'));
const px = (re) => { const m = re.exec(clean); assert.ok(m, `not found: ${re}`); return Number(m[1]); };

test('the clean play screen is the game\'s only: every rule is scoped to it', () => {
  assert.ok(clean.length > 2000, 'the section is there');
  for (const line of clean.split(/\r?\n/)) {
    if (!/\{/.test(line) || /^\s*\/\*/.test(line) || /^\s*@/.test(line)) continue;
    // the selector list, split at its top-level commas (not the ones inside :is() / :not())
    const selectors = [];
    let depth = 0, cur = '';
    for (const ch of line.slice(0, line.indexOf('{'))) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { selectors.push(cur.trim()); cur = ''; } else cur += ch;
    }
    selectors.push(cur.trim());
    for (const s of selectors) assert.ok(s.startsWith('html[data-product="simclash"]') || !s, `not scoped to the game: ${s}`);
  }
});

test('in flight only the header and the shot stay', () => {
  assert.match(clean, /body\.flying :is\(#planner, #shot-card, #bottombar, #cond-widget, #lm-status\) \{ opacity: 0 !important; pointer-events: none !important; \}/);
  assert.match(read('arcade/replay.css'), /body\.flying \.rp-chip \{ display: none; \}/);
  // (the dock, the challenges, the drop prompt and VIEW FROM ABOVE already step aside: arcade.css, seeover.js)
  assert.match(read('arcade/arcade.css'), /#arcade\.arc-flying \.arc-dock, #arcade\.arc-dock-off \.arc-dock \{ opacity: 0;/);
});

test('one place for each fact', () => {
  // the wind: a match's header has it
  assert.match(clean, /#hud:has\(\.mt-hdr:not\(\.hidden\)\) #cond-widget \{ display: none; \}/);
  // the pin's distance: the strip's (the 3D view's pin and cup labels go)
  assert.match(clean, /:is\(\.dist-marker\.pin, \.dist-marker\.cup\) \{ display: none !important; \}/);
  // the map has no wind badge and no gadget chip of its own while it is the small one
  const map = read('aim-map.js');
  assert.match(map, /if \(!wd \|\| !\(wd\.mph > 0\.5\) \|\| this\.compact\) return;/);
  assert.match(map, /if \(rows\.length && !this\.compact\) \{/);
  // ... and it is the small one in the game until D
  assert.match(read('lineup.js'), /root\.dataset\.product === 'simclash' && !root\.classList\.contains\('sc-data'\)/);
});

test('details are one key away: D (SHOT DATA) shows the full planner and the full card', () => {
  assert.match(clean, /html\[data-product="simclash"\]:not\(\.sc-data\) #planner :is\(\.pl-head, \.pl-band, #flightview, \.pl-map-hint\) \{ display: none; \}/);
  assert.match(clean, /html\[data-product="simclash"\]:not\(\.sc-data\) #shot-card :is\(\.sc-fb, \.sc-why, \.sc-aim, \.sc-gad\) \{ display: none !important; \}/);
  assert.match(read('arcade/shell.js'), /\['D', 'SHOT DATA PANELS'\]/);
});

test('the lanes: the bottom row, then the drop prompt, the dock and the replay chip above it', () => {
  const row = px(/--cl-row: (\d+)px/);
  const cardBottom = px(/#shot-card \{ left: \d+px; bottom: (\d+)px;/);
  const dropBottom = px(/\.arc-drop\.arc-drop-free \{ left: 16px; bottom: (\d+)px;/);
  const dockBottom = px(/#arcade \.arc-dock \{ bottom: (\d+)px; \}/);
  assert.ok(cardBottom + row <= dropBottom - 8, 'the drop prompt stands clear above the strip');
  assert.ok(cardBottom + row <= dockBottom - 8, 'the dock stands clear above the bottom row');
  // the club and the strip side by side: the strip starts past the club
  const club = px(/\.club-current \{ width: (\d+)px;/);
  const cardLeft = px(/#shot-card \{ left: (\d+)px;/);
  assert.ok(16 + club <= cardLeft - 4, 'the strip starts past the club');
  // the chip is right, 92 design px up (one design px is about .0595u)
  const chip = /\.rp-chip \{ position: fixed; right: calc\(min\(1vw, 1\.7778vh\) \* ([\d.]+)\); bottom: calc\(min\(1vw, 1\.7778vh\) \* ([\d.]+)\);/.exec(read('arcade/replay.css'));
  assert.ok(chip, 'the replay chip has its own lane on the right');
  assert.ok(Math.abs(Number(chip[2]) / 0.0595 - dockBottom) < 3, 'level with the dock and the drop prompt');
  // a taller card lifts the drop prompt over it (arcade.js), the tricks show only when one can be played
  const hud = read('arcade/arcade.js');
  assert.match(hud, /_dropLane\(\) \{/);
  assert.match(hud, /root\.classList\.toggle\('arc-no-tricks', !barTricks\.some\(\(it\) => it\.state === 'ready' \|\| it\.state === 'armed'\)\);/);
});

test('one scale of type: nothing on the play screen under 14 design px', () => {
  for (const m of clean.matchAll(/font-size: (\d+(?:\.\d+)?)px/g)) assert.ok(Number(m[1]) >= 14, `${m[0]} is under the scale's smallest size`);
});
