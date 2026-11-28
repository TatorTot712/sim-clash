// The edit: which stretch of which raw clip goes where, the captions, the loop, the
// thumbnails. build.mjs renders it. Times are marks left by the scene scripts plus or minus
// seconds ('drive+3.6': 3.6 s after the drive was struck; 'golfer:address#2+0.4': 0.4 s after
// the rival stood over its ball the second time), so a re-shoot cuts in the same places.
//
// This is the cut of 1.0.0-beta.4: RIVALS first and longest (the ladder, a rival over its ball,
// its lines, a boss match), the hard surfaces (a Rocket into Frostbite Ridge's sheer headwall,
// down onto the cirque), YARDS / METRES on the main menu; then what the beta.2 cut sold, shorter.
// Every caption is checked against CHANGELOG.md and the game's data:
//   TWELVE COMPUTER-CONTROLLED RIVALS.     1.0.0-beta.4: "one player against twelve computer-controlled characters"
//   BOSSES PLAY BEST OF FIVE.              "Levels 4, 8 and 12 are bosses with a best of five" (the VS screen: BEST OF 5)
//   THEY STEP UP AND SWING.                "a rival now stands over its ball as a 3D figure ... swings"
//   TRASH TALK ON OR OFF. EVERY LINE CLEAN. "TRASH TALK: ON / OFF; every line is clean"
//   ROCK PLAYS HARD.                       "Hard surfaces ... a high, lively bounce"; the walls are sheer rock
//   YARDS OR METRES.                       "a YARDS / METRES switch in its top right corner (key U)"
//   76 GADGETS A REAL SWING CAN HIT.       the stage files: 76 (site/index.html gen:n-gadgets)
//   TWO PLAYERS. ONE BAY. REAL SWINGS.     the game's own lobby line
//   BULLSEYE. DARTS WITH A GOLF BALL.      the game's own line for the mode
//   FREE. OPEN SOURCE.                     MIT, as the title screen says
// The end card says where to get it and that the swings in the video were sent by a script.
// No other game, no company and no launch monitor is named anywhere. The site's address is
// written {{SITE}} here: build.mjs holds it (SITE_ADDRESS), in one place.

const cap = (id, html, y = 742, cls = '') => ({ id, width: 1920, height: 1080, html: `<div class="cap ${cls}" style="top:${y}px"><div><span>${html}</span></div></div>` });
const WM = '<span class="wm"><b class="p1">SIM</b><i></i><b class="p2">CLASH</b></span>';

export const cardText = {
  'cap-rivals': 'TWELVE COMPUTER-CONTROLLED RIVALS.',
  'cap-boss': 'BOSSES PLAY BEST OF FIVE.',
  'cap-swing': 'THEY STEP UP AND SWING.',
  'cap-talk': 'TRASH TALK ON OR OFF. EVERY LINE CLEAN.',
  'cap-hard': 'ROCK PLAYS HARD.',
  'cap-units': 'YARDS OR METRES.',
  'cap-gadgets': '76 GADGETS A REAL SWING CAN HIT.',
  'cap-two': 'TWO PLAYERS. ONE BAY. REAL SWINGS.',
  'cap-bullseye': 'BULLSEYE. DARTS WITH A GOLF BALL.',
  'cap-free': 'FREE. OPEN SOURCE.',
  'thumb-rivals': 'TWELVE RIVALS. REAL SWINGS.',
  'thumb-main': 'REAL BALLS. ARCADE GOLF.',
  'thumb-two': 'TWO PLAYERS. ONE BAY.',
  'thumb-wm': 'SIM CLASH',
  'thumb-free': 'FREE ARCADE GOLF FOR YOUR SIM',
};

export const cards = [
  cap('cap-rivals', '<b class="gold">TWELVE</b> COMPUTER-CONTROLLED <b class="gold">RIVALS.</b>', 838),
  cap('cap-boss', 'BOSSES PLAY <b class="gold">BEST OF FIVE.</b>', 842),
  cap('cap-swing', 'THEY <b class="gold">STEP UP</b> AND SWING.', 330),
  cap('cap-talk', '<b class="gold">TRASH TALK</b> ON OR OFF. EVERY LINE CLEAN.', 140),
  cap('cap-hard', 'ROCK <b class="gold">PLAYS HARD.</b>', 110),
  cap('cap-units', '<b class="gold">YARDS</b> OR <b class="gold">METRES.</b>', 900),
  cap('cap-gadgets', '<b class="gold">76 GADGETS</b> A REAL SWING CAN HIT.', 150),
  cap('cap-two', '<b class="p1">TWO PLAYERS.</b> ONE BAY. <b class="p2">REAL SWINGS.</b>', 150),
  cap('cap-bullseye', '<b class="gold">BULLSEYE.</b> DARTS WITH A GOLF BALL.', 150),
  cap('cap-free', '<b class="gold">FREE.</b> OPEN SOURCE.', 300),
  {
    id: 'end', width: 1920, height: 1080, html: `<div class="end">${WM}
      <div class="tag">Free and open source</div>
      <div class="dl"><span>Download for Windows</span></div>
      <div class="url"><span>{{SITE}}</span></div>
      <div class="fine">1.0.0-beta.4 · Windows 10 and 11 · arcade golf for real launch monitors<br>Gameplay capture. The swings in this video were sent by a script through the game's launch-monitor port.</div></div>`,
  },
  { id: 'thumb-rivals', width: 1920, height: 1080, html: '<div class="thumb-shade"></div><div class="thumb mid"><div class="gold">TWELVE RIVALS.</div><div>REAL SWINGS.</div></div>' },
  { id: 'thumb-main', width: 1920, height: 1080, html: '<div class="thumb-shade"></div><div class="thumb"><div>REAL BALLS.</div><div class="gold">ARCADE GOLF.</div></div>' },
  { id: 'thumb-two', width: 1920, height: 1080, html: '<div class="thumb-shade"></div><div class="thumb mid"><div class="p1">TWO PLAYERS.</div><div class="p2">ONE BAY.</div></div>' },
  { id: 'thumb-wm', width: 1920, height: 1080, html: `<div class="thumb-wm">${WM}</div>` },
  { id: 'thumb-free', width: 1920, height: 1080, html: `<div class="thumb-shade"></div><div class="thumb-wm">${WM}</div><div class="thumb mid"><div>FREE ARCADE GOLF</div><div class="gold">FOR YOUR SIM.</div></div>` },
  {
    id: 'vertical', width: 1080, height: 1920, html: `<div class="v-top">${WM}<div class="tag">Arcade golf for real launch monitors</div></div>
      <div class="v-bot"><div class="tag">Free and open source</div><div class="dl">Download for Windows</div><br><div class="url">{{SITE}}</div></div>`,
  },
];

// ---------- the pieces the cuts are made of ----------
const fly = (id, stage, at, len, note) => ({ id, clip: `fly-${stage}`, from: `fly+${at}`, to: `fly+${(at + len).toFixed(2)}`, sound: 'none', note });
const rel = (mark, v) => `${mark}${v < 0 ? '' : '+'}${v}`;
const gadget = (id, clip, a, b, note, extra = {}) => ({ id, clip, from: rel('swing', a), to: rel('swing', b), tail: 0.35, note, ...extra });

// ---------- the 60 to 90 second trailer ----------
export const timelines = {
  trailer: {
    segments: [
      // cold open: a Rocket into Frostbite Ridge's sheer headwall, down onto the cirque
      { id: 'open', clip: 'wall-frost', from: 'rocket+1.0', to: 'rocket+3.2', tail: 0.3, note: 'cold open: Frostbite Ridge, a 150 mph Rocket leaves the tee, BLAST OFF!' },
      { id: 'wall', clip: 'wall-frost', from: 'rocket+6.3', to: 'rocket+9.8', tail: 0.2, note: '... straight at the sheer headwall, the ball runs down the rock face' },
      { id: 'wall-land', clip: 'wall-frost', from: 'rocket+11.2', to: 'rocket+15.0', lead: 0.2, tail: 1.2, note: '... and drops onto the cirque floor: GREAT SHOT!' },
      { id: 'rock', clip: 'g-rock', from: 'swing+3.1', to: 'swing+5.7', tail: 0.8, note: 'Lagoon Island: a ball into Skull Rock meets solid rock and drops off it into the lagoon: IN THE DRINK!' },
      { id: 'title', clip: 'rv-boss', from: 'menu-2.3', to: 'menu+0.05', tail: 0.6, note: 'the title screen and the wordmark (VERSION 1.0.0-BETA.4)' },
      { id: 'menu', clip: 'rv-boss', from: 'menu+0.9', to: 'metres-0.1', tail: 0.2, note: 'the main menu: VERSUS, RIVALS, PARTY, BULLSEYE, TRICK SHOT DUEL, SOLO, PRACTICE' },
      { id: 'units', clip: 'rv-boss', from: 'metres-0.2', to: 'yards+0.5', zoom: 1.9, zx: 1, zy: 0, tail: 0.2, note: 'the UNITS switch, top right: YARDS, METRES (key U), YARDS' },
      // RIVALS
      { id: 'ladder', clip: 'rv-boss', from: 'ladder+0.9', to: 'start-0.05', tail: 0.3, note: 'RIVALS: the ladder, all twelve faces, eleven beaten, the last boss open' },
      { id: 'vs', clip: 'rv-boss', from: 'start+1.4', to: 'start+4.4', tail: 0.4, note: 'ALEX VS ISOLDE: BEST OF 5, the coin flip' },
      { id: 'iso-tee', clip: 'rv-boss', from: 'golfer:address#1+0.2', to: 'golfer:swing#1+2.2', tail: 0.4, note: 'Isolde Winter (boss, level 12) over her ball: the routine, the swing, the finish' },
      { id: 'iso-bomb', clip: 'rv-boss', from: 'golfer:swing#1+12.2', to: 'golfer:swing#1+15.4', tail: 0.6, note: 'her drive: ABSOLUTE BOMB!, and her line in the box' },
      { id: 'buzz-tee', clip: 'rv-buzz', from: 'golfer:swing#1-3.0', to: 'golfer:swing#1+1.35', tail: 0.3, note: 'Buzz Tanner (the loudmouth, level 1) fidgets over his ball and swings' },
      { id: 'buzz-chunk', clip: 'rv-buzz', from: 'golfer:swing#1+5.6', to: 'golfer:swing#1+6.4', tail: 0.2, note: 'CHUNK CITY!' },
      { id: 'buzz-talk', clip: 'rv-buzz', from: 'talk~crooked+0.1', to: 'talk~crooked+1.9', zoom: 1.6, zx: 0, zy: 1, tail: 0.5, note: 'his box: "The mat is crooked. Somebody check the mat."' },
      { id: 'iso-putt', clip: 'rv-boss', from: 'rival-shot#2-1.8', to: 'rival-shot#2+1.4', tail: 0.3, note: 'Isolde over a putt (TINY CUP: she sabotages Alex)' },
      { id: 'iso-drop', clip: 'rv-boss', from: 'rival-shot#2+3.6', to: 'rival-shot#2+7.4', tail: 1.0, note: 'slow motion by the pin, her putt drops: DRAINED IT!' },
      { id: 'iso-ko', clip: 'rv-boss', from: 'golfer:hidden#2+0.3', to: 'golfer:hidden#2+2.6', tail: 1.0, note: 'KNOCKOUT! ISOLDE WINS THE HOLE' },
      // the match, the gadgets, the world: shorter than in the beta.2 cut
      { id: 'drive', clip: 'match', from: 'drive-0.3', to: 'drive+2.6', tail: 0.4, note: 'VERSUS: Canyon Run, 158 mph at the flag, through the 150 MPH wall and the boost ring behind it' },
      { id: 'drive-call', clip: 'match', from: 'drive+9.7', to: 'drive+11.4', lead: 0.3, tail: 1.0, note: 'SMASHED IT!' },
      { id: 'two', clip: 'match', from: 'start+1.1', to: 'start+3.0', tail: 0.3, note: 'the VS screen slams: ALEX VS SAM' },
      gadget('strip', 'g-strip', 5.9, 8.1, 'Midnight Mile: the speed strip up the Boulevard', { tail: 0.4 }),
      gadget('pad', 'g-pad', 5.6, 7.75, 'Lagoon Island: onto the bounce pad, thrown to the green'),
      gadget('warp', 'g-warp', 3.7, 6.15, 'Temple Run: into the serpent pipe, fired out onto the green', { tail: 0.4 }),
      gadget('warp-call', 'g-warp', 7.75, 8.6, 'WARP SPEED!', { tail: 1.0 }),
      { id: 'dragon', clip: 'dragon', from: 'rocket-1-0.2', to: 'rocket-1+2.6', tail: 0.5, note: "Dragon's Spine: the free Rocket leaves the tee, the shock ring runs out, the cones erupt" },
      fly('fly-dome', 'thunder-dome', 2.4, 1.9, 'Thunder Dome: the bowl, the crowd, the screens (hole flyover)'),
      { id: 'sudden', clip: 'sudden', from: 'sudden+1.5', to: 'sudden+3.6', note: 'SUDDEN DEATH, closest to the pin, in the stadium' },
      { id: 'sd-call', tail: 1.0, clip: 'sudden', from: 'sd-2+9.9', to: 'sd-2+11.1', note: 'PIN SEEKER! 1.7 ft' },
      { id: 'party', clip: 'party-lobby', from: 'start-2.05', to: 'start-0.06', tail: 0.2, note: 'PARTY: four players, SKINS, three holes' },
      { id: 'bullseye', clip: 'bullseye', from: 'ball-1+4.8', to: 'ball-1+7.3', tail: 0.3, note: 'BULLSEYE in the stadium: a ball down onto the target' },
      { id: 'bullseye-call', clip: 'bullseye', from: 'ball-1+9.05', to: 'ball-1+10.4', tail: 0.8, note: 'BULLSEYE! +50' },
      { id: 'drop', tail: 1.4, clip: 'match', from: 'putt-hero+7.0', to: 'putt-hero+10.9', note: 'slow motion by the pin, it drops, DRAINED IT!' },
      { id: 'winner', tail: 0, clip: 'sudden', from: 'winner+0.9', to: 'winner+3.4', note: 'the winner screen: SAM WINS!, the awards, the fireworks' },
      { id: 'end', card: 'end', dur: 4.6, fadeIn: 0.25, sound: { clip: 'sudden', from: 'winner+3.4' }, joinSound: true, note: 'end card (the crowd and the fanfare run on under it)' },
    ],
    captions: [
      { card: 'cap-hard', on: 'wall', offset: 0.2, until: 'wall', early: 0.2 },
      { card: 'cap-units', on: 'units', offset: 0.15, early: 0.1 },
      { card: 'cap-rivals', on: 'ladder', offset: 0.3, early: 0.15 },
      { card: 'cap-boss', on: 'vs', offset: 0.8, early: 0.15 },
      { card: 'cap-swing', on: 'iso-tee', offset: 0.4, dur: 2.3 },
      { card: 'cap-talk', on: 'buzz-talk', offset: 0.15, early: 0.15 },
      { card: 'cap-two', on: 'two', offset: 0.5, early: 0.1 },
      { card: 'cap-gadgets', on: 'strip', offset: 0.15, until: 'pad', early: 0.2 },
      { card: 'cap-free', on: 'drop', offset: 0.3, dur: 2.2 },
    ],
    // single sounds of the game, each once, where a picture has none of its own: the title and
    // the menus are silent until a key is pressed, the flyover is the picture only
    sfx: [
      { file: 'whoosh-3', on: 'wall', offset: -0.05, gain: 0.45 },
      { file: 'vs-slam', on: 'title', offset: 0.04, gain: 0.45 },
      { file: 'ui-confirm', on: 'menu', offset: 0.0, gain: 0.6 },
      { file: 'ui-tick', on: 'units', offset: 0.2, gain: 0.7 },
      { file: 'ui-tick', on: 'units', offset: 1.95, gain: 0.7 },
      { file: 'lobby-open', on: 'ladder', offset: 0.02, gain: 0.5 },
      { file: 'whoosh-2', on: 'bullseye', offset: -0.05, gain: 0.45 },
      { file: 'whoosh', on: 'fly-dome', offset: -0.1, gain: 0.55 },
      { file: 'stage-thunder-dome-1', dir: 'voice/announcer', on: 'fly-dome', offset: 0.14, gain: 0.8, fadeOut: 0.12 },
      { file: 'crowd-roar-2', on: 'end', offset: 1.7, gain: 0.5, dur: 2.9, fadeOut: 1.2 },
    ],
    fadeOut: 0.5,
  },

  // ---------- the 25 to 30 second cut ----------
  short: {
    segments: [
      { id: 'wall', clip: 'wall-frost', from: 'rocket+7.0', to: 'rocket+9.8', tail: 0.2, note: 'cold open: a Rocket into the sheer headwall of Frostbite Ridge' },
      { id: 'wall-land', clip: 'wall-frost', from: 'rocket+12.0', to: 'rocket+14.5', lead: 0.2, tail: 0.9, note: '... down onto the cirque: GREAT SHOT!' },
      { id: 'title', clip: 'rv-boss', from: 'menu-1.3', to: 'menu+0.05', tail: 0.6, note: 'the title screen and the wordmark' },
      { id: 'ladder', clip: 'rv-boss', from: 'ladder+1.3', to: 'start-0.05', tail: 0.3, note: 'RIVALS: the ladder, twelve faces' },
      { id: 'iso-tee', clip: 'rv-boss', from: 'golfer:swing#1-1.7', to: 'golfer:swing#1+1.5', tail: 0.4, note: 'Isolde Winter over her ball, the swing' },
      { id: 'buzz-talk', clip: 'rv-buzz', from: 'talk~crooked+0.1', to: 'talk~crooked+1.9', zoom: 1.6, zx: 0, zy: 1, tail: 0.5, note: 'his line' },
      { id: 'iso-drop', clip: 'rv-boss', from: 'rival-shot#2+4.2', to: 'rival-shot#2+7.2', tail: 0.8, note: 'Isolde drains it' },
      { id: 'drive', clip: 'match', from: 'drive-0.1', to: 'drive+2.3', tail: 0.4, note: 'through the 150 MPH wall and the boost ring' },
      gadget('warp', 'g-warp', 4.0, 6.15, 'the warp pipe', { tail: 0.4 }),
      { id: 'dragon', clip: 'dragon', from: 'rocket-1-0.15', to: 'rocket-1+1.85', tail: 0.5, note: "Dragon's Spine: the Rocket, the cones erupt" },
      { id: 'winner', tail: 0, clip: 'sudden', from: 'winner+0.9', to: 'winner+2.9', note: 'the winner screen' },
      { id: 'end', card: 'end', dur: 3.2, fadeIn: 0.2, sound: { clip: 'sudden', from: 'winner+2.9' }, joinSound: true, note: 'end card' },
    ],
    captions: [
      { card: 'cap-hard', on: 'wall', offset: 0.2, early: 0.2 },
      { card: 'cap-rivals', on: 'ladder', offset: 0.2, early: 0.15 },
      { card: 'cap-swing', on: 'iso-tee', offset: 0.3, dur: 2.2 },
    ],
    sfx: [
      { file: 'vs-slam', on: 'title', offset: 0.04, gain: 0.45 },
      { file: 'lobby-open', on: 'ladder', offset: 0.02, gain: 0.5 },
      { file: 'crowd-roar-2', on: 'end', offset: 1.2, gain: 0.5, dur: 2.2, fadeOut: 1.0 },
    ],
    fadeOut: 0.4,
  },
};

// ---------- the silent loop (the site's hero, README, forum posts): no interface ----------
// the stadium, a rival over his ball and his swing, a Rocket into the headwall, the lagoon
const part = (clip, from, to) => ({ clip, from, to });
export const loop = {
  segments: [
    part('fly-thunder-dome', 'fly+2.0', 'fly+4.40'),
    part('rv-clean', 'golfer:swing#2-2.8', 'golfer:swing#2+1.3'),
    part('wall-frost-clean', 'rocket+6.6', 'rocket+9.8'),
    part('fly-lagoon-island', 'fly+1.9', 'fly+4.10'),
  ],
  cross: 0.5,
};

// ---------- the website's copies (build.mjs --only site) ----------
export const site = {
  posterAt: 'iso-tee+1.2',   // the frame the lightbox shows while the video loads: a rival over her ball (a segment id + seconds)
  loop,
};

// ---------- thumbnails (1280 x 720) ----------
export const thumbnails = [
  { id: 'main', file: 'thumbnail.jpg', clip: 'rv-boss', at: 'golfer:address#1+1.0', card: 'thumb-rivals' },
  { id: 'alt-1', file: 'thumbnail-alt-1-two-players.jpg', clip: 'match', at: 'start+1.9', card: 'thumb-two' },
  { id: 'alt-2', file: 'thumbnail-alt-2-smashed-it.jpg', clip: 'match', at: 'drive+10.9', zoom: 1.12, zx: 0.25, zy: 0.1, card: 'thumb-wm' },
  { id: 'alt-3', file: 'thumbnail-alt-3-stadium.jpg', clip: 'fly-thunder-dome', at: 'fly+3.4', card: 'thumb-free' },
];
