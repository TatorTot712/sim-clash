# Changelog

All notable changes to Sim Clash are documented here. Sim Clash is a fork of Open-Birdie;
Open-Birdie's own changelog, as it stood when this fork was made, follows below the line.

## [1.0.0-beta.4] - 2026-11-28

### Rivals and handicaps
- **RIVALS: one player against twelve computer-controlled characters, level 1 to 12. Not
  yet played on a real bay.** A new entry in the main menu (and a 1 PLAYER button in the
  VERSUS lobby) opens a ladder: beat a rival to unlock the next, replay any you have
  reached, one to three stars each, coins for a first win. Levels 4, 8 and 12 are bosses
  with a best of five. A rival plays the same game as a player, with one difference: it
  putts at the real cup with no putting assist (a player has the arcade's putting help).
  Its turn produces launch numbers that go down the path a launch monitor's shot takes
  (same physics, wind, hazards, gadgets, power-ups, scoring), drawn from a swing model with its own scatter and
  mishits, after it has weighed its options by imagining each many times through the
  game's own shot code. It never knows a result in advance and nothing is fudged. Each has
  a style you can see (the long wild hitter, the plodder who lays up, the gambler, the
  wind reader, the putter, the one who hoards power-ups for the last hole, the one who
  plays tricks on you early). The rival sits in a box at the left of the play screen,
  watches your swing and has something to say about it (TRASH TALK: ON / OFF; every line
  is clean). A real swing that arrives during the rival's turn is not counted and the
  screen says so; SPACE skips the wait. Rivals have no profile, earn nothing and are in no
  record: the ladder is the player's. All skill numbers are estimates
  (`docs/rival.md`, `lib/rivals.js`, `lib/rival-*.js`, `public/arcade/rival*.js`).
- **You can watch a rival hit.** On its turn a rival now stands over its ball as a 3D figure
  with a club, takes its address, swings and holds its finish as the ball leaves; chips and
  putts are shorter strokes of the same swing. The camera comes closer for it and the
  player's own controls step aside, so the screen is the scoreboard, the rival and the shot.
  Not yet seen on a real bay (`docs/rival.md` "The figure at the ball").
- **A rival's turn, polished from recordings of the whole exchange.** The picture GLIDES to
  the rival's ball (one eased move lifted over the course; it used to lurch there low
  through the turf) with the rival's small banner riding along, and the figure is never
  frozen at address: it settles into its stance, breathes, looks down the line at its
  target, waggles, presses its weight forward and swings, each character in its own manner
  (the loudmouth fidgets, the champion is still, the robot moves in steps). It holds its
  finish, lets it go and watches its ball; a putt that drops gets a fist pump, a miss a
  slump. The camera frames each shot so its target can be read (a putt and a chip show the
  hole), pushes in slowly and steps round trees, props, gadgets and banks. The player's own
  HUD stays aside while the rival's ball flies instead of jumping back at impact; a rival
  playing twice in a row gets its result's moment before it walks to the next ball; the
  figure leaves once the camera has moved off it, never in plain view. The club now soles
  behind the ball (it hovered 8 cm over the turf) and a putt's stroke grows with its length.
  The figure is shaded like the stage's set pieces, has a contact shadow on every graphics
  level and is loaded when the match starts. The rival's line-up beat is 4 s (was 3.4 s).
  Measured before and after in `docs/rival.md` "The exchange, beat by beat". Not yet seen on
  a real bay.
- **The rival box is much smaller.** While a rival only watches it is the face alone, above
  the shot card (it used to sit partly on top of the card); its line appears beside it, not
  over it.
- **Rivals say more, and are heard.** A big moment (a great shot, a duff, water, a holed or a
  missed short putt, a change of lead) is always answered, a plain good or poor shot three
  times in four after one quiet shot. A rival's line is no longer cut off by the announcer:
  whoever is speaking finishes and the other speaks straight after, and a recording waits up
  to 6 s for its turn (2.5 s lost most of them to the shot callouts).
- **A rival can take a seat in PARTY.** Slots 2 to 4 of the party lobby list the rivals
  PLAYER 1 has opened on their ladder: every one they have beaten, and the next one, not
  beaten yet. A game with a rival in it pays nobody (RIVAL PLAYING · NO PRIZES) and does
  not count on the ladder.
- **A rival never speaks after you have left the match.** Its recorded line could wait up
  to 6 s for the announcer and start over the winner screen, the menu or a lobby; when the
  match ends, is left or a lobby opens, the rival's waiting and playing lines are dropped
  (the announcer's own carry on) (`public/arcade/voice/queue.js` `dropClips`,
  `ArcadeAudio.stopClips`).
- For testing: `SIMCLASH_RIVALS=all` opens all twelve rivals while the game runs, without
  writing anything to the saved ladder.
- **Help levels now help the swing too.** HELP 1 to 3 (per player, in both lobbies and on
  the RIVALS screen) already gave easier putting, extra power-ups and a forward tee. Each
  level now also lengthens a slow ball (up to +20 %, +35 %, +50 %, fading to nothing for a
  fast one, so a harder swing always goes farther), lifts a topped ball to a launch angle
  that flies, and starts every shot straighter. The boost and the lift are for full swings:
  they fade out between 120 and 60 yd from the pin and there are none inside 60 yd, and a
  putt gets none of the swing help (its help is the putting level). The shot card shows the launch monitor's
  own numbers with a tag such as HELP +35 %. A helped drive does not count for the longest
  drive of a match, the carry challenges or an ABSOLUTE BOMB; its points, coins and strokes
  count as played. The level a player last used is remembered with the player
  (`lib/handicap.js`, `docs/modes.md` "Handicaps").

### Play
- **The camera at the foot of a wall.** A ball lying within a few metres of a sheer face that
  is behind it (the back wall of the Upper Court or the Glacier Cirque after a long Rocket)
  put the address camera on top of the wall, looking at nothing but ground, and the view
  from above lost the ball behind the wall's top edge. Neither stands further behind the
  ball than the foot of such a wall now (`public/render/see-over.js` `roomBehind`). And the
  ball camera no longer dives to the ground and looks straight up the face when a ball
  flies into a wall: it stays in the air on the side the ball came from, a little above the
  ball, and comes down with it (`public/render/flight-camera.js`).
- **The Rocket routes on Pharaoh's Gate and Frostbite Ridge hold again.** With rock playing
  hard, the sloping city wall behind the Upper Court and the headwall behind the Glacier
  Cirque fired a Rocket straight back over the green: only about 40 % of Rocket swings
  finished on either shelf, and the usual 120 to 150 mph swing was exactly the one that
  failed. Both back walls and the two faces behind the greens are now sheer, so a ball
  that flies into one comes off it downward; the Upper Court is 96 m deep and the cirque's
  floor 90 m, and there is a mown snowfield on top of Frostbite's headwall for the longest
  swing of all. Measured over 480 Rocket swings a hole (105 to 172 mph, four launch
  angles, four degrees either side, calm and the hole's strongest wind from three
  quarters): Pharaoh's Gate 92 % on the court or the city roof (was 40 %), the rest down by
  the green; Frostbite Ridge holds every straight Rocket from 128 mph up, in the cirque or
  on top of the headwall, and most from 120; a slower one drops into the hollow behind the
  green, as it did before. Water penalties from a
  Rocket on these two holes went from 19 in 960 to 2. Not yet played on a real bay
  (`tools/arcade-holes/holes/pharaohs-gate.js`, `frostbite-ridge.js`).
- **Hard surfaces and solid set pieces.** The simulation knew turf, sand and water only, so a
  ball that hit Skull Rock, a canyon wall or a harbour hut checked up as if on rough or flew
  through a picture. Rock, stone, cart path, wood and metal are surfaces now (a high, lively
  bounce, little lost along them, no bite), in both ground models: the steep unmown ground an
  arcade stage draws as rock, the sea's rocks, and the hard set pieces (spires, statues,
  temples, castles, huts, boats, a bridge's deck, the stands...) stand as solids sized from
  the models the page draws. The tests hold that across a sweep of shots on every stage no
  ball ends inside a solid or the ground, none comes to rest on a set piece, a ball at rest
  on rock is graded as in the rough, a drop is never made onto a hard face, and the line-up
  sees the rebound the game plays. Each hard kind throws up its own burst and sound at the
  server's time (`lib/hard-surfaces.js`, `public/render/impact-fx.js`). Not yet played on a
  real bay.
- **A dead lie is left by itself.** When no realistic swing gets the ball out (a rock face,
  a bank no swing leaves), the free DROP ON THE LINE is taken a beat after it is offered, so
  the ball is on the green spot when the shot is set up: STUCK HERE: MOVING YOU TO THE GREEN
  SPOT · NO PENALTY. Once per lie; taken back, it is offered as before. A drop that costs a
  stroke is never taken for you (`public/arcade/arcade.js`, `public/aim-readout.mjs`).
- **The aim line holds still, and a mark on it reads its distance.** The aim follows AUTO's
  answer a few times at most per lie and club, so an answer that kept moving can no longer
  swing it to and fro. A click on the map puts a MARK on the aim line, as far out as you like,
  and the shot card reads TO AIM MARK beside the pin's distance, with what it plays like when
  it is above or below you and the gadgets on the line (`public/aim-readout.mjs`,
  `public/lineup.js`).
- **Tap-ins roll in, and are 3 ft.** A conceded tap-in (or gimme) is played out on screen:
  the ball runs on into the cup and drops. The default tap-in distance is now
  3 ft (was 8). A saved game or settings file from before that still has the old default of
  8 ft is read once as 3; any other distance a player chose is kept (`lib/arcade.js`,
  `lib/settings.js`).
- **Every power-up ball says what it does to your shot,** in one line on every screen that
  shows a ball (the dock, the ball bag, the chests, the stage intro, HOW TO PLAY). Each line is
  held by a test to the game's own simulation for drivers from 80 to 175 mph of ball speed,
  a 7-iron and a wedge, in both ground models; where one number is not true for everyone it
  gives a range: Rocket 2X TO 2.5X YOUR DRIVE, Titan 25% TO 45% FARTHER, Feather 15% TO 50%
  MORE CARRY, Homing 75% TO 95% STRAIGHTER, Moonball FLIES 2X TO 3X HIGHER, ABOUT AS FAR,
  Fireball FLIES A THIRD FARTHER, THEN A LONG ROLL, Bouncy UP TO 15% FARTHER, Gust UP TO 50
  YARDS SIDEWAYS. The taglines on the site and in the docs say the same
  (`lib/ball-effects.js`, `public/arcade/ball-effects.js`).
- **No slow motion at impact.** A shot of 95 mph or more, and every Rocket ball, used to get
  a 0.35x "strike" window over its first 0.08 s with the letterbox and a tag. It is gone:
  slow motion only ever comes by the pin, and a test sweeps drives, irons, wedges, chips and
  putts with every ball in both ground models to hold that every window stays within 3 m of
  the pin and none starts in the first second of a full shot (`public/arcade/feel.js`).
- **A wind for every hole of every course.** In the arcade each hole of the three-hole
  Arcade Classics now gets a roll of its own, from the range of the stage it is, and a real
  course's holes get one each too, within 3 mph of the day's wind, the rest of the day's
  conditions kept (they used to share the day's one wind) (`lib/arcade-wind.js`).
- **For developers: an opt-in ground model.** With `SIMCLASH_GROUND=spin` in the environment
  bounces come from the ball's spin meeting turf that gives way (backspin checks or pulls a
  ball back, a steep or fast landing bounces less, a skimming ball scuttles) instead of from
  the table, for every shot and its preview. Off by default; nothing is passed without it. Its
  constants are from the literature and tuning, not from measured bounces
  (`lib/ground-spin.js`).
- **No looping audio left in the code.** The continuous crowd bed (off by default, behind an
  `ambience` switch nothing turned on) and its whoop timer are removed; a test plays every
  cue on a fake Web Audio and finds no looping source left running.

### Connecting
- **Square Golf looks for the next ball again after every shot.** With the standalone Square
  connector, a Square Golf Home Edition could register a shot and then stop searching until
  the player changed clubs. The game now sends Square a Ready reply (code 202) about two
  seconds after it acknowledges a shot, and again on the new connection when Square drops
  the link and resends the shot (which is still played once). Only a connector that
  identifies itself as SquareGolf is sent it. Contributed by tedwash, who tested it on a
  physical Square Golf Home Edition (`lib/openconnect.js`, `test/openconnect.test.js`).
- **Rela is now the first choice for a SkyTrak.** A player reported that the game worked
  with Rela "out of the box"; which launch monitor they used was not stated, and it is
  still untested here. Rela is a free connector by a hobbyist that sends shots the way
  GSPro takes them. The wizard has a GET RELA button and ticks the steps it can see.
  OpenSkyPlus2 stays listed as the alternative. GolfJoy units move from "not supported" to
  "community / unofficial" on the strength of Rela's own device list, and Rela is named
  as an alternative for the GC2, Mevo+, Garmin R10, Full Swing KIT, Square and NOVA
  (`lib/launch-monitors.json`, `docs/launch-monitors.md`).
- **The OpenLaunch NOVA connects without a connector. Untested on a real NOVA.** It was
  listed as not supported; it is now "expected to work". OpenLaunch publishes a local
  interface for the NOVA, so the game finds the NOVA on the network by itself (mDNS,
  `_openapi-nova._tcp`) and connects out to it (TCP 2921). The NOVA pushes each shot in
  Open Connect shape; the game hands it to the same reader a connector's shot goes
  through, so the shot view, the wizard's test ball, the "that looks wrong" hints and the
  games are unchanged. The game only listens: it sends the NOVA nothing. This was written
  from OpenLaunch's developer guide and tried against a stand-in written from that guide.
  Nobody has hit a ball with a NOVA into this game yet (`lib/nova.js`, `lib/mdns.js`,
  `lib/connect.js`, `lib/launch-monitors.json`, `docs/launch-monitors.md`).
- **The wizard follows the search.** For a NOVA the steps read SEARCHING FOR YOUR NOVA...,
  then FOUND: and its name with a tick, then CONNECTED, then the usual test ball. When
  several NOVAs answer it lists them by name and serial number to choose from. When none
  answers it says what to check (is it on, is it on the same network, some routers block
  discovery) and takes the NOVA's address as typed instead. The choice and the address are
  remembered (`public/arcade/connect.js`, `POST /api/connect/nova`).
- The game looks for a NOVA only while the NOVA is the chosen launch monitor. It adds no
  dependency: discovery is a small DNS-SD browser on Node's own `dgram`.
- **No dead ends in the NOVA's steps.** When a NOVA that was found stops answering (FOUND IT,
  BUT IT DID NOT ANSWER), when one that was connected drops (THE NOVA DISCONNECTED) and when
  this PC cannot search the network, the steps offer the field for its address and SEARCH
  AGAIN, which starts the search afresh (`lib/nova.js` `searchAgain`, `POST /api/connect/nova
  { search: true }`).
- **The launch-monitor list agrees with itself.** The FlightScope X2 has its own entry,
  "community / unofficial" through Rela (Rela's documentation names the Xi/X2; untested
  here), instead of sitting with the units that have no way in; the roadmap no longer says a
  closed plug-in is the only way to a SkyTrak; Rela's notes give the game's own port; the
  Uneekor steps ask nothing of a player (the environment variables are a developer's note).

### Settings
- **Metres are easy to find.** Players kept asking for a metric version, and the UNITS
  setting was a row in SETTINGS nobody saw. The main menu now carries a YARDS / METRES
  switch in its top right corner (key U), and a first start picks by the PC's own country:
  yards in the United States, Canada, the United Kingdom, Ireland and Japan, metres
  everywhere else (Electron's `app.getLocaleCountryCode`, read on the PC and sent nowhere).
  A settings file from before UNITS existed is treated the same way, once; a choice the
  player made is never changed (`lib/settings.js` `regionUnits`, `public/arcade/shell.js`).
- **The main menu fits again.** RIVALS made seven games in the left column and the seventh
  (PRACTICE) ran down into the key hints at the foot of the screen. The rows are a little
  shorter when there are seven.
- **UNITS: YARDS or METRES** (SETTINGS). A player asked for it: "i have no clue how far 23 feet
  or 60 yards is". METRES writes long distances in whole metres (164 YD reads 150 M), short
  ones with a decimal (23 FT reads 7.0 M, under a metre in centimetres), heights in metres and
  ball speed and wind in km/h. It applies at once on every screen that is up and is
  remembered (`settings.json`, `units: 'yd' | 'metric'`). Only the text changes: every number
  the game keeps, compares or sends stays in yards, feet and mph, and with YARDS (the default)
  every screen reads exactly as before. One formatter does it for the page and for Node
  (`public/units.mjs`); sentences the server writes (commentary, score reasons, duel calls,
  challenges, highlight titles) are rewritten on the page as they are shown, so a challenge
  reads "Carry a drive 183 metres" while its threshold is still 200 yards. Not following the
  setting: the aim map's and the side view's grids keep their yard lines' places (metric
  labels), a breakable wall's painted speed changes with the next stage, the simulator's own menus (course scorecards, the conditions
  editor's sliders, the practice games menu), the site and the docs. Not checked at a bay.
  Since: a range written with a hyphen converts both ends ("12-18 MPH" reads 19-29 KM/H),
  the stage notes give heights in feet and widths in yards (they mixed in metres) so they
  convert, the view-over marker's height follows the setting (it always said metres), the
  connection wizard's THAT LOOKS WRONG lines follow it, and the TEST SWING panel's speed is
  written again when the setting changes.
- **DISPLAY: choose which screen the game is on** (SETTINGS, in the desktop app). A player
  with a projector and a control screen could not get the game off "Monitor 1". The setting
  lists the connected displays left to right (1, 2, 3, their size, which is the main one; the
  lit one is where the game is), moves the game at once, keeps full screen, and is
  remembered (`window.json`, by the display's id, else by its exact position and size).
  **Shift+F11** moves the game to the next display, for when it opened on a screen nobody
  can see. A remembered display that is not connected: the game opens on the main display
  as before and keeps the choice; a display unplugged while the game is on it: the game moves
  to one that exists, and returns when the chosen one is back. The page asks through the
  game server (`/api/display`, answered by `main.js` through `lib/display-bridge.js`): no
  preload script, `contextIsolation` stays on, and only the game's own window on this PC can
  move it. Tested against a fake Electron with two displays; not tried on real second-monitor
  hardware.

### Known issues
- The NOVA connection has not been tried on a real NOVA. If you have one, a report of what
  the wizard shows is the most useful thing you can send.
- Windows Firewall: no new question is expected, but if the question the game asked on its
  first start was not answered with Allow, Windows can drop the NOVA's answers to the
  search. Typing the NOVA's address in the wizard still works. This is reasoned from how
  Windows Firewall is documented to behave; it was not observed.

### Updates
- **The title screen says when a newer version is out.** A quiet chip beside the version,
  `UPDATE AVAILABLE: 1.0.0-beta.5 · GET IT`, opens the install page on simclashgolf.com in
  your own browser; the game never downloads or installs anything itself. It asks GitHub once
  a day at most (the latest release, with nothing about you or your PC in the request), keeps
  the answer in `update-check.json`, and never shows it during play. SETTINGS > CHECK FOR
  UPDATES turns it off, and then no request is made at all (docs/sim-clash-shell.md "Updates").

## [1.0.0-beta.3] - 2026-11-26

A small build about getting connected. The game, its stages and its rules are the ones of
1.0.0-beta.2.

### Connecting
- **The ProTee VX has a way in.** It was listed as not supported; it is now "community /
  unofficial", through VX Connector, a free program by a hobbyist that sends ProTee Labs
  shots to this PC the way the game listens for them. Untested here: nobody has hit a ball
  with it into this game yet (`lib/launch-monitors.json`, `docs/launch-monitors.md`).
- **Steps the game follows with you.** A launch monitor's entry can now carry a guide
  (`guide` in the catalogue): a button on the step that needs a download, a plain warning
  beside the steps, and steps the game ticks by itself when it sees them done (a program
  running or closed on this PC, a connector connected). A tick moves the wizard on to the
  next step; it never holds anyone back, and NEXT always works. The ProTee VX is the first
  entry with one: GET VX CONNECTOR opens its download page, and closing GSPro, starting VX
  Connector, starting ProTee Labs and connecting each tick themselves
  (`public/arcade/connect.js`, `lib/connect.js`). The game only looks at the list of
  running programs while that screen is open.
- **Links open in your own browser.** A link in the game that asks for a new window (a
  connector's page, the new download button) used to open inside a second game window; it
  now goes to the PC's browser (`main.js`).

### Website
- The site has its own address, [simclashgolf.com](https://simclashgolf.com); the old
  address forwards to it.
- The site counts visits with GoatCounter (no cookies, nothing stored in the browser); the
  FAQ says so. The game itself still sends nothing.

### Known issues
- The same as 1.0.0-beta.2, listed below: this build changes nothing in play.
- The name ProTee Labs runs under was not checked, so its step may not tick by itself:
  press NEXT.

## [1.0.0-beta.2] - 2026-11-24

The second public build. Same engine, same holes, same rules: every stage has been rebuilt
to look like the game it wanted to be, the stadium is full of people, the stages have
things on them a real swing can hit, the worlds are alive, and there are four new ways to
play.

### The look
- **A sky for every stage**: eleven panoramas (a tropical afternoon, a canyon sunset, a
  moonlit skyline, an ember-lit ash sky ...), each lighting its own hole: the light, the
  reflections, the sun's place and the haze all come from the picture
  (`public/render/far-world.js`, `public/arcade/env/sky`, `docs/arcade-look.md`).
- **A far world** of up to three layers of silhouettes from 1.5 to 11 km out (islands, snow
  peaks, mesas, dunes, a lit skyline) that slide past each other as the ball cam travels;
  an island stage runs down a beach into a sea that goes on all round.
- **Real ground**: eight tiling materials (grass, rough, sand, rock, snow, basalt, ice,
  earth) with nap on the mown cut, ripples in the sand and layered rock on the cliffs
  (`public/render/env-materials.js`, `public/arcade/env/tex`).
- **Water worth looking at**: caustics on a shallow bed, a foam line at the bank, sparkle on
  the sun's path, rings where a ball goes in; lava with a crust riding the flow; scratched,
  frosted ice.
- **Air and lens**: haze that takes its colour from the sky's own horizon, a grade for each
  theme, depth of field on the pin close-up, motion blur in the ball cam at speed
  (`public/render/postfx.js`).
- Graphics tiers follow the new work: SETTINGS > GRAPHICS has Low, and Auto drops to it by
  itself on a modest graphics card.

### The stadium and its crowd
- **Thunder Dome is a full bowl** built from a kit of stand sections: a pitch wall, two
  tiers, tunnels, a truss roof with floodlights, LED boards, big screens and a players'
  tunnel; Midnight Mile's finishing green has an arc of the same stands
  (`public/render/stadium-kit.js`, eight new models in `public/arcade/props`).
- **About 25,000 spectators, each one a figure**, dressed in a share of the players'
  colours, who follow the play: they tense in the slow motion by the pin, cheer a ball that
  drops, groan at a lip-out, do a wave on the sudden-death intro, and get confetti, flame
  jets and fireworks when the match is decided (`public/render/crowd.js`,
  `stadium-fx.js`). The big screens carry the word for each reaction.

### Trees
- **Every world has its own modelled species** (28 of them, each with a higher-detail hero
  for the trees by a tee or a green) with painted leaves and bark and an understory at
  their feet: coconut and fan palms, kapok and strangler fig, wind-bent pines, spruce and
  larch with snow on the boughs, cherry in blossom, charred snags lit by the lava
  (`public/render/tree-models.js`, `public/arcade/trees`).

### Course gadgets
- **76 pieces on the stages that a real swing can hit**, in sixteen kinds: boost rings,
  bounce pads, speed strips, a wind tunnel, geysers, bumpers and rails, backboards, funnels,
  ice and mud, a warp pipe, a cannon, breakable walls (150 mph goes through, 149 comes
  back), coin trails and multiplier rings. Each has real physics, a look, a sound, a
  callout and a payoff; each is on the stage's intro card and in the lineup
  (`lib/gadgets.js`, `public/render/gadgets.js`, `docs/gadgets.md`).
- Deterministic and the same for both players; a putt is never touched; nothing solid
  within 12 m of the ball can trap it; the swing is graded, not the gadget.
- **They are live in practice too**: free play, closest to the pin and up and down meet a
  stage's gadgets as a match does.

### A living world
- **The stages are inhabited** (158 entries across the fifteen): boats and dolphins, a rain
  squall on the horizon, a cable car and skaters, koi, crocodiles, a camel caravan, an
  elevated train and traffic, flocks and perched birds, and a dragon on four stages
  (`public/render/world-events.js`, `world-life.js`, `docs/living-world.md`).
- **The hole's real wind, visible**: windmills face it and turn as hard as it blows,
  windsocks and flags point downwind.
- **The world answers the game**: a shock ring and every bird up for a Rocket off the tee,
  flares or fireworks for a great shot, fish or a crocodile at a splash, a tumbleweed for a
  duff, the lights of the whole stage dipped for sudden death; pennants, the balloon and
  the airship take the leader's colour.
- Scenery only: nothing changes where a ball goes or stands between the camera and the
  ball. SETTINGS > WORLD LIFE has Full, Calm and Off; WORLD CLOCK (off by default) moves the
  day on through a long match.

### New ways to play
- **PARTY for two to four players**: skins, a stroke race over 3, 6 or 9 stages, and
  elimination, with everything a match has (power-ups and tricks, knockout, sudden death,
  undo, the stray-ball guard) and a colour and a mark for each of four players
  (`lib/match.js`, `public/arcade/party.js`, `docs/modes.md`).
- **Handicaps**: HELP 1 to 3 for any player, in Versus and in Party: easy putting, extra
  power-ups and, from HELP 2, a forward tee.
- **BULLSEYE**: darts with a golf ball for one to four players on any arena, high score or
  countdown (`lib/bullseye.js`, `public/arcade/bullseye.js`).
- **TRICK SHOT DUEL**: call a shot, the other player has to match it or takes a letter
  (`lib/duel.js`, `public/arcade/duel.js`).
- **Instant replays and HIGHLIGHTS**: a notable shot is shown again from another camera, the
  shot of the match gets a button on the winner screen, and the night's best are kept on a
  reel (`lib/highlights.js`, `public/arcade/replay.js`, `highlights.js`).

### Sound and voice
- **56 new sound effects and 116 new announcer takes** (150 effect files and 330 takes in
  all): every gadget, the living world's fourteen reactions, the party games, Bullseye, the
  duel and the replays have their own sounds and lines (`public/arcade/audio.js`,
  `docs/arcade-voice.md`). All chosen and levelled by measurement; see the known issues.

### Connecting
- Nothing changed in how a launch monitor connects: the catalogue, the wizard and the
  Foresight bridge are as in 1.0.0-beta.1.
- **The website's Download buttons download**: each is a plain link to the installer and a
  click opens a short "Your download has started" panel (where the file is, the Windows
  warning, the T key for test swings). The site itself is new (`site/`).

### Fixed
- **One bad pixel could black out the picture.** A NaN or an Inf from any shader, in one
  pixel of one frame, was spread by the bloom over four fifths of the screen (Midnight
  Mile's tee view went almost black in some captures; the shader that did it, a stadium
  beam's, is fixed). Every pass that reads the frame now sanitises it first: a bad pixel is
  a black dot for a frame (`public/render/postfx.js`, `docs/arcade-look.md`).
- **White birds no longer circle on the ball's line.** The older bird-flock props could be
  taken for a ball in flight (clearest at address on Canyon Run and Volcano Drop): no bird
  of a flock now comes within 60 m of the line from tee to pin, the rule the living world
  keeps for its gulls (`tools/arcade-holes/lib.js`).
- **The console is clean on every start**, at High and at Low graphics: no request for a
  sky photo or an icon the game does not have, no deprecation notice, no texture or shader
  warnings; a holed ball no longer asks the server a question it answers 409 to.
- **Three things that lay on top of each other**: the second row of gadget chips on a
  stage's intro card lay under the series score (and, in a party, under the four players'
  scores); the party lobby's one-tap button lay over the player cards; the FOR THE WIN stamp
  lay across the winner's row of the hole result (`public/arcade/match.css`, `party.css`).
- The package verifier checks every file of the asset folders (props and the stadium kit,
  skies, ground sets, trees, sounds, voice) and every mode's module
  (`tools/release/verify-package.cjs`).

### Known issues
- See "Known issues" in `docs/arcade-v2.md`.
- **Nobody has listened to the new sounds**, or to the game with them in: they were chosen
  with the speakers off. One Bullseye line (PERFECT TURN!) has no caller yet.
- **The new modes have been played with test swings only**, in a headless browser: no four
  people in a bay yet. The help levels and Bullseye's numbers come from arithmetic.
- **On Volcano Drop the boost ring hangs above the tee view**: the tee is 34 m above the
  green and the ring is on the Rocket's line, higher than the frame, so only its lower edge
  shows at address. It is on the aim map, in GADGETS AHEAD and in the view from above (V).
- The installer is not code-signed: Windows SmartScreen warns on first run.
- Tested with one launch monitor (a Foresight GCQuad); see `docs/launch-monitors.md`.
- The installed game's window has still not been seen on a second PC
  (`docs/dev/install-test.md`).

## [1.0.0-beta.1] - unreleased

The first public build of Sim Clash: an arcade 1v1 golf game for real launch monitors,
built on Open-Birdie 0.9.2.

### Added
- **Match play for two players on one bay**: quick match (one hole), best of 3 and a
  best-of-9 tournament; a coin flip for the honour; knockout the moment a hole is decided;
  a stroke cap of par + 3; match point; concede; sudden death (closest to the pin) on a tied
  hole; a match menu with undo, restart hole, restart match and quit (`lib/match.js`,
  `public/arcade/match.js`, `docs/match.md`).
- **15 stages**: twelve match holes, each its own themed world with its own sky, wind range
  and three routes, three of them "rocket holes" of 400 to 700 yards, and three sudden-death
  arenas (`tools/arcade-holes/`, `docs/arcade-holes.md`).
- **15 power-up balls and 3 tricks**, shot grading with callout banners, points, coins, XP,
  streaks and challenges (`lib/arcade.js`, `docs/arcade.md`).
- **Wind per hole**, rolled inside each stage's own range and the same for both players
  (`lib/arcade-wind.js`).
- **Putt assist**: on a green the game reads the putt and pulls the stroke toward the one
  that goes in (`lib/putt-assist.js`).
- **The arcade look**: saturated themes, painted skies for night and volcano stages, a
  glowing ball trail, ball skins for the armed ball, cup effects, and 54 prop models
  (`public/render/arcade-look.js`, `arcade-sky.js`, `props.js`, `prop-models.js`,
  `ball-skins.js`, `cup-fx.js`, `public/arcade/props/`).
- **A ball cam** that flies with the ball and cuts to the pin; slow motion only by the pin
  (`public/render/flight-camera.js`, `public/arcade/feel.js`).
- **An announcer and a sound pack**: 104 announcer lines, 66 sound cues, a crowd that rises
  as the ball tracks at the hole. All one-shots, nothing loops (`public/arcade/audio.js`,
  `public/arcade/voice/`, `public/arcade/sfx/`, `docs/arcade-voice.md`).
- **A game shell**: title screen and main menu, with the real-course simulator hidden
  (`BIRDIE_PRODUCT=open-birdie` brings it back) (`public/arcade/shell.js`,
  `docs/sim-clash-shell.md`).
- **Solo and practice**: a tour of 3, 6 or 12 stages or any single stage for a score, with
  best scores kept per player; free play, closest to the pin, a putting challenge and up and
  down (`lib/solo.js`, `docs/sim-clash-shell.md`).
- **Test swings** for playing without a launch monitor: a TEST SWING button and key T, with
  a smart swing, five presets and sliders (`public/arcade/shell.js`).
- **Drop on the line** (key R: back on the fairway for a stroke, free out of a dead lie),
  **view from above** (key V) and softer trees and launch clearance, so no lie is a dead end
  (`lib/playability.js`, `public/render/see-over.js`).
- **Putting levels**: easy, assisted and real; a match plays assisted by default, so a
  must-make putt can be missed (`lib/putt-assist.js`).
- **Foresight GC launch monitors, experimental**, through a built-in bridge
  (`lib/foresight-bridge.js`, `docs/foresight-bridge.md`).
- **A launch-monitor catalogue and a connection wizard**: 30 launch monitors in four honest
  tiers (tested, expected to work, community, not supported yet), each with its connector,
  steps and sources; the wizard, `docs/launch-monitors.md`, the README table and the
  website's Connect page are all generated from it (`lib/launch-monitors.json`,
  `lib/connect.js`, `public/arcade/connect.js`).
- **The stages' sky photos ship with the game**: the golden-hour and the morning sky (two
  CC0 Poly Haven HDRIs, pinned by checksum) are bundled beside the stages and installed into
  the player's sky cache on the first start, so a fresh install has its real skies with no
  network (`lib/sky-bundle.js`, `tools/arcade-holes/sky-bundle.mjs`, `npm run prepare:sky`).
- **A Windows installer that works on a clean PC**: the stages are bundled at build time and
  installed into the player's data folder on first start, and again when a newer version
  brings newer stages; players, coins and settings are never touched (`lib/arcade-bundle.js`,
  `tools/arcade-holes/bundle.mjs`, `docs/dev/packaging.md`).
- **A game-like start**: the window opens at once on a dark splash with the wordmark (no
  white flash, no blank wait), full screen on the main display; F11 or Alt+Enter toggles a
  window and the choice is remembered; a second launch focuses the running game; a busy port
  is explained on screen (`lib/app-shell.js`, `main.js`).
- **A one-click installer with nothing left behind**: per-user, no administrator prompt,
  the game's icon throughout, shortcuts named for the game; uninstall leaves the player's
  data and removes everything else, including the copy of the installer that
  electron-builder keeps (`build/installer.nsh`).
- **Signing readiness**: the build signs when credentials are in the environment (Azure
  Artifact Signing, a certificate in the Windows store, or a certificate file) and is plainly
  unsigned when they are not (`build/electron-builder.cjs`, `docs/dev/signing.md`).
- **A log file for the installed app**: `%APPDATA%\Sim Clash\logs\game.log` (`lib/app-log.js`).
- `npm run verify:package` checks a built app against the source tree without running it
  (`tools/release/verify-package.cjs`).

### Changed
- The product is **Sim Clash**: its own name, icon, installer, shortcuts, install folder,
  user-data folder and app id, so it installs beside Open-Birdie. The name lives in one file,
  `public/product.json` (`docs/dev/rename.md`).
- `npm start` builds the stage bundle before it opens the game; `npm run pack` and
  `npm run dist` use `build/electron-builder.cjs`, which ships only what the game needs (no
  real-course art packs).
- The game makes no network requests of its own (no course search, no downloads, no sky
  fetch); `Open-Birdie.bat` starts the original simulator (`BIRDIE_PRODUCT=open-birdie`) and
  `Sim Clash.bat` the game.
- The menus' backdrop camera plans its orbit round each stage's props instead of flying
  through them (`backdropOrbit` in `public/arcade/shell-core.js`).
- The course-art validator is generated with the same bytes whether or not `node_modules`
  is a link (`tools/course-art/generate-validator.mjs`).
- The announcer's optional ElevenLabs key is read only from `ELEVENLABS_API_KEY`, the env
  file named by `BIRDIE_VOICE_ENV`, or a git-ignored `.env` in the repo root (`.env.example`).

### Known issues
- See "Known issues" in `docs/arcade-v2.md`.
- The installer is not code-signed: Windows SmartScreen warns on first run.
- Tested with one launch monitor (a Foresight GCQuad); see `docs/launch-monitors.md`.
- The installed game's window has not been tested on a second PC yet
  (`docs/dev/install-test.md`).

---

# Open-Birdie changelog (upstream, at the time of the fork)

All notable changes to Open-Birdie are documented here.

## [Unreleased]

### Added
- **Every sky kept for offline play** — once the game is online, it downloads Morning, Golden hour, Overcast
  and Sea fog in the background (15 s after startup, one at a time, about 62 MB once) and keeps them in
  `data/sky-cache`, so all five skies work with no internet, not only the ones picked before
  (`lib/sky-cache.js` `keepAll`). Offline, it tries again every 10 minutes and says so once. The list comes from
  `render/sky-presets.js`. Off with the other background downloads (`BIRDIE_ENRICH=0`) or on its own with
  `BIRDIE_SKY_PREFETCH=0`.
- **Overcast and sea fog** — two more skies in Menu → View → Time of day, beside Morning, Midday and Golden
  (`render/sky-presets.js`). Both are CC0 Poly Haven sky photos fetched the first time they are picked, like
  Morning and Golden, with Midday as the fallback when one can't be fetched. Under either the sky is the light:
  the sun drops to a hint of direction with the softest of shadows, the fill is raised to carry the scene, and
  the sun's glitter leaves the water (`water.js` `setSunGlint`). **Overcast** keeps the air clear with a far
  tree line that greys out. **Sea fog** closes it in: about a tenth of a surface's colour is gone at 50 m, a
  quarter at 100 m and nearly all of it by 300 m, so the ball and the next bunker are clear and the green fades
  into white (Pebble Beach's marine layer, the haar at St Andrews). The light levels come from the sky photos'
  own radiance, so a grey day is a little dimmer than a sunny one, not a different exposure. No new shader work
  and no frame cost: they are numbers on the existing sky, sun and fog.
- **The ball throws something up where it lands** — a splash and spreading rings on water, a burst of sand from a
  bunker, a few bits of turf and a breath of dust off a fairway or the rough, leaves from a tree crown; nothing on
  a green (a ball leaves a pitch mark there, not debris) and nothing for a putt (`render/impact-fx.js`). Each is
  timed off the server's own shot events (bounces with their surface, water, tree hits) and sized by how fast the
  ball was coming down, so a full shot into the pond is a column of water and a ball that dribbles in is a plop;
  only a real landing on grass (6 m/s or more downward) throws turf, not the hops and the roll after it. A ball
  that goes into the water goes under: it used to sit on the surface until the drop was taken. One pool of point
  sprites flown on the GPU and three ring quads, lit at the level of the ground round them at any time of day;
  nothing is drawn, and nothing costs anything, between shots. Saved shots keep their events (`lib/saved-shots.js`),
  so a replay throws up what the shot did; shots saved before this replay without it. `RENDER_CONFIG.impactFx`
  turns it off. Seen in captures on the software renderer and fired end to end from `POST /api/test-shot`; not
  yet looked at on the sim PC or the dev Mac.
- **Ultra graphics, for a GPU the sim PC does not have yet** — a fourth level in Menu → View → Graphics, above
  High (`render/quality.js`). It adds no new effect: it is High with every distance pushed out and nothing
  halved, so it looks like High and holds it further from the camera: full leaf detail on trees out to 320 m
  (200), the mid tree detail to 1,600 m (1,100), 1 m ground out to about 380 m on an HD hole (240), every fescue
  tuft the course has out to 600 m (half of them to 400), up to 14,000 trees (9,000), bunker meshes to the
  lidar's own metre (1.5 m) and ambient occlusion at full resolution (half). Picked by hand only: Auto still tops
  out at High, and only dynamic resolution steps Ultra down. Not measured on any GPU (it renders on the software
  renderer, which says nothing about speed); on the sim PC's Intel UHD 630 it will be slower than High's 20 fps.
  Run the Performance check on it when there is a desktop GPU to run it on.
- **The flag flies as the wind blows** — it flapped the same in a calm as in a gale. It now hangs down the pole in
  soft folds and barely stirs with no wind, lifts and ripples in a breeze (half out at Breezy's 8 mph), streams
  by about 10 mph and is held out taut and snapping fast in a gale (`render/pin-flag.js` `flagWind01`,
  `flagCloth`); it already turned to point downwind. The range's yardage flags do the same. With the conditions
  on Calm, the default, the flag hangs: the hole number on it is hidden until there is wind to show it.
- **A course download engine** — `npm run download:courses` brings in courses we don't have, built the way the
  featured courses were (`tools/download-courses.mjs`). It runs the cloud's own build (`cloud/builder.js`) on
  this computer: OSM holes and surfaces, the 1 m lidar terrain and NDVI classmap, OSM buildings and nearby
  water, every real tree, the 0.3 m tiled aerial, and 1 m HD terrain on every hole, with no time limit on the HD
  holes (a cloud sandbox stops starting them after 20 minutes). Courses are named, listed in a file, or
  `--featured` for the picker's featured ones. Each lands in the data dir, where the picker lists it, and its
  package in a directory store (`data/course-store/`), whose manifest records what the build got: a second run
  skips a complete course, finishes an incomplete one, and puts back offline one the app's cache deleted; the
  cloud service can serve the store to another computer. A base whose lidar did not come is thrown away and
  built again; a course that failed for a passing reason is tried again after the others (1, then 2 minutes
  later); `--status` reports what each course has. It stops if `sharp`, `geotiff` or the HD tools are missing,
  rather than build a lesser course, and warns when the courses come to more than the app's cache cap.
- **Club delivery beside the last shot** — a small card (`public/club-panel.js`): a sketch of the club from above
  (path and face, drawn three times their angle), club path, face angle and face to path, and the strike (smash
  factor against the club's best: centered / slightly off / off-center, and the impact point on the face when the
  monitor measures it); club speed, attack angle and dynamic loft on one line below when measured. Kept small on
  purpose. The server turns the Open Connect club data into it (`lib/club-delivery.js`, tested): measured numbers
  pass through; what the monitor doesn't measure comes from the ball by the D-plane and is marked *est*
  (OpenFlight sends club speed and path, so its face angle and face to path are estimates). Saved shots keep it.
  Menu → View → **Club delivery** turns it off. `POST /api/test-shot` takes `club` (Open Connect ClubData fields)
  to try it without a monitor.
- **Augusta National's Par 3 Course** — the nine-hole course (1,055 yd, par 27) beside Ike's Pond and DeSoto Springs
  Pond. OpenStreetMap maps only its holes, numbered 1-9 inside Augusta National's outline, so its researched
  scorecard (`docs/research/course-data/courses/augusta-national-par-3.json`) is keyed to its first hole and names
  the course it sits in (`"within"`). The game plays it in Augusta National's outline and takes only its own nine
  holes, each number's par 3 nearest the card's length (two of its holes map more than 15% longer than the card,
  and holes 4 and 6 share their numbers with the main course's par 3s). Featured in the picker; built on the dev
  Mac with every hole in HD.
- **Nine more courses in the picker** — Whistling Straits, Torrey Pines (South), TPC Scottsdale (Stadium),
  Kiawah Island's Ocean Course, Augusta National, Shinnecock Hills, Oakmont, Harbour Town and Spyglass Hill are
  featured with their places (`lib/course-library.js`), and each has its turf character (links and sandy seaside
  courses lean tan, desert target golf half way, parkland lush; `course-character.js` and
  `lib/tree-obstacles.js`). The eight new ones were built with their HD holes on the dev Mac (the cloud's own
  hole builder, `cloud/hd-holes.js`) and a 0.3 m aerial photo (`tools/add-course-aerial.mjs`); they are not in
  the cloud yet, so on another computer a pick of one asks the cloud to build it.
- **Augusta National's scorecard** (`docs/research/course-data/courses/augusta-national.json`, the 2026 Masters
  card): it steers the round to the championship course's holes, which OpenStreetMap numbers like the Par 3
  Course's inside the same outline. A research file can now name its own OpenStreetMap id (`"osm"`).
- **A Performance check that measures the computer it runs on** — Menu → View → **Performance check** (or a
  page opened with `?perfcheck`, which runs it once the course is in) times the frame at the graphics level in
  use, at full resolution and at dynamic resolution's floor, then with each part of the scene hidden in turn
  (trees, ground shading, HD ground, rough grass, water, buildings, shadows, sky, antialiasing, sharpening, bloom,
  ambient occlusion), and shows what each costs (`public/perf-check.mjs`). A copy goes to the game computer
  (`POST /api/perf-report` → `data/perf-reports/`), so the sim PC's own GPU says what to make cheaper. On the
  dev Mac it takes about 17 seconds; everything it hides is put back.
- **The hole planned shot by shot, with two markers: the target and the pin** — the overhead map lays a
  full shot out the way a GPS card does (`public/shot-plan.mjs`): a crosshair where this shot stops, a thin line
  on to the pin, and each leg's length in a quiet bubble beside it. On a par 4 or 5 whose pin is out of reach
  from there (past the longest club but the driver), a second crosshair marks where to lay up: down the hole's
  line of play, on its fairway and out of its sand and water, leaving a full pitching wedge in. Drag that one to
  plan it somewhere else; the plan runs through it until the next shot. The 3D view has the same two markers: a
  crosshair on the ground where the shot stops with how far it goes, and the pin's distance over the flag. They
  replace the landing ring and outline, the carry pin and the band's numbers in 3D, and the aim ring, AUTO's
  diamond, the stop dot, the carry band and the landing outline on the map (the panel still gives carry, total
  and where it lands). A full shot is otherwise bare: the distance rings and the hazards' and the green's
  numbers are off unless Menu → View → **Yardage details** is on (they are still in the shot card and the
  panel). Round the green, on the range and in the games the views are as before.
- **A course library to pick from** — the course picker opens on every course at once: your downloaded
  courses as cards (the hole layout as a little map, where it is, holes, par and yardage, HD and scorecard
  tags, when you last played it), the one you're playing first and the rest by when you last played them, then
  the featured courses you haven't downloaded yet, one click away. Typing filters the cards as you go (by the
  start of any word in the name or place); Up and Down pick one and Enter plays it; with nothing matching,
  Enter searches the map. The course name at the top left opens it, and Esc or a click outside closes it.
  The list comes from a new `GET /api/courses` (`lib/course-library.js`), which reads each course file once
  (again only when it changes) and is warmed at start-up, so the picker opens at once.
- **The camera flies with the ball** — a new shot camera, now the default: at impact the ball gets away,
  the camera chases it along its own flight, catches it up and rides behind it looking where it's going (on
  a drive it closes from about 30 m behind to about 18 m), then eases off behind the ball for the bounce
  and the roll and comes to rest there. It sets off from the address camera with no kick, its push changes
  smoothly from frame to frame, it never passes the ball, the ball stays near the middle of the frame, and
  it rises smoothly over rising ground and tree crowns (`render/flight-camera.js` `followCamera`; chips and
  putts keep the address camera). The broadcast-style camera stays as Settings → Shot camera → TV (saved
  per browser; `?shotcam=tv` for a session).
- **The ball moves like a ball** — it is drawn dimpled, with an alignment line and a logo, and turns as a
  real one does: backspin about the right axis in the air (tilted by the spin axis on a draw or a fade,
  shown at up to 6 turns a second so a 60 Hz frame doesn't strobe it) and a true roll on the ground, as
  fast as it covers the ground (`render/ball.js`). Between the server's 20 ms samples its path is a smooth
  curve in the air instead of a corner at each sample, while bounces stay sharp (`flight-profile.js`
  `smoothPointAt`). It also sits on the turf at its drawn size: drawn larger than life for readability, it
  used to sink about half into the green (`scene.js` `_seatBall`).
- **Pick the gimme** — a menu setting for how close a putt has to stop to be given (holed, plus one stroke):
  off, 2, 3, 5, 8 or 10 ft. It was fixed at 8 ft. The choice is kept across restarts in
  `BIRDIE_DATA_DIR/settings.json`, and `POST /api/settings` now checks what it is sent (`lib/settings.js`;
  the setting is `gimmeFt`, and the old `gimmeYd`, which always held feet, is still read).
- **The sea, and the great lakes** — OpenStreetMap draws a coast as a line, not an area, so no course carried
  its sea, and Carmel Bay at Pebble Beach or Lake Michigan at Whistling Straits drew as grass under haze. The
  sea is now read from the terrain itself: lidar elevation stores open water as one flat level (or a thin band
  of survey noise round it), so the lowest dense band of heights, flooded in from the edge of the terrain
  grid, is the water, outside the course's own ponds and never over its tees, fairways or greens
  (`render/sea.js`). It draws as one plane out to the horizon: swell and chop running with the day's wind,
  the sky in the waves, a deep blue body that clears over the sand near the shore, broken lines of surf
  running in to the waterline, whitecaps in a strong wind, and the sun's glitter (`water.js`). The sea
  floor is carved under it (render-only, like the pond beds) and the countryside past the course edge
  runs down under the water instead of rising out of it (`horizon.js`). Found on Pebble Beach, Whistling
  Straits and Bandon Dunes; none on Sawgrass or Hazeltine. About 0.5 ms a frame with the sea filling half
  the view.
- **Shores of sand and rock** — where the ground meets the sea it was grass to the waterline. The terrain
  shader now lays beach sand on the low, gentle ground by the water, grey-brown rock in beds on the cliffs and
  bluffs that drop to it (cracked close up), and darker wet ground in the last metre above the water line,
  from the same terrain the sea is read from (`render/sea.js` `shoreGround`, `turf.js`). Only on the rough:
  the course's own surfaces keep theirs. The turf shader was at WebGL's 16 texture units, so it drops its
  roughness map, which only ever fed the 0.9 roughness floor (every texel was under it): same pixels.
- **The shot in two legs on the map** — the overhead map breaks the shot down the way a GPS card does: how far
  this one goes, in a quiet round bubble beside its leg, and a faint line on from where it stops to the pin
  with what it leaves (`aim-map.js` `_drawLegs`). The gold carry stays at the landing spot; round the green
  the map is as it was.

### Changed
- **The ball's flight is easier to watch** — the tracer no longer covers the shot. It was a wide glowing band
  drawn at full strength from the tee to the ball; with the camera riding behind the ball that put a bright bar
  up the middle of the frame, over the ball and the ground it was coming down on. Now it is a comet: bright and
  6 px wide for the last 0.8 s of flight, a faint line half that width further back, and it fades out within 9 m
  of the camera (`render/shot-fx.js`). The glow that marks the ball in the air is a third smaller, the landing
  ring is thinner, has no blob over its middle and dims once the ball is down, and the trail clears 4.5 s after
  the shot instead of 6.5 s.
- **The follow camera shows the approach** — as the ball comes down steeply the camera leaves its flight path and
  drops in level behind it, looking ahead along the ground (`render/flight-camera.js`). Riding the path behind a
  wedge had it 45 degrees nose-down over a frame full of turf; now it looks about 22 degrees down, with the
  green, the pin and the horizon in view while the ball drops down the frame. The climb and the TV camera are
  unchanged, and a drive's flatter descent changes little.
- **Turf no longer mirrors a low sun** — the lighting model treats the ground as one smooth sheet, and a sheet
  seen at a grazing angle with the sun in front of the camera mirrors it. Looking toward midday's 24 degree sun
  the white reflection came to about three times the grass's own colour, so every sunward fairway and hillside
  washed out to pale cream (Hazeltine's 10th from behind the green; half of all views, since half face the sun).
  Real turf stays green there: blades shade each other and scatter light, they do not mirror it. The ground now
  keeps 18% of that reflection as sheen and greens 40% (`turf.js`, `config.js` `turfSpecular` /
  `greenSpecular`); the sun's diffuse light and the sky's fill are untouched, so views away from the sun are
  unchanged. With the mirror gone a low sun needed its real effect back: it barely grazes a level sheet (a
  sixth of its light at 10 degrees), and a golden-hour fairway drew near black, where a real one glows because
  the sun lights the sides of the standing blades. Half the turf is now lit as level ground and half as upright
  blades (`sky-presets.js` `lowSunLift`): about 2.3x the sun's diffuse light at 10 degrees, fading to nothing by
  midday's 24, so Midday is as it was tuned. Two multiplies in the turf shader and no texture read: no
  measurable cost on any GPU.
- **A course is itself whatever it was asked for by** — a course's turf and trees were keyed by its name, and
  the picker's names ("Old Course at St Andrews", "Bandon Dunes") are not the names the table was written with
  ("St Andrews Old Course", "Bandon Dunes Golf Resort"), so the two links picked from the featured list drew as
  lush, striped parkland. Character is now looked up by the course's OpenStreetMap id first, then by name and
  its other spellings (`course-character.js` `COURSE_IDS` / `COURSE_ALIASES`, mirrored for the ball's trees in
  `lib/tree-obstacles.js`); a test holds every featured course to the same answer by id and by picker name.
- **Dormant fescue, and less of it at St Andrews** — a links's mown ground can be set toward straw
  (`COURSE_DORMANT`: Bandon Dunes 0.8 after its winter reference photos, the Old Course 0.3 for its pale
  yellow-green; Chambers Bay keeps the olive measured from its own photos), and how much tall fescue a course's
  open ground grows can be set apart from its dryness (`COURSE_FESCUE`): the Old Course is dry but mown short
  almost everywhere between its gorse, and at the dryness rule's figure the 1st and 18th stood in a field of
  straw. Greens are never touched.
- **Hazeltine's oaks, Pebble Beach's pines** — both get their own tree mix (`COURSE_FLORA`): Hazeltine is oak
  and maple with few conifers (the default Upper-Midwest mix stood birch and spruce on it), Pebble Beach
  Monterey pine with coast live oak. The ball's tree obstacles follow, as tested.
- **Bunkers are bowls** — a bunker's sand was a mesh hung from its outline: it touched the ground only along its
  edge and spanned straight across inside, so the real hollow the lidar holds was lidded over (bunkers drew flat,
  and the shader faked the dish with shading), and any rise inside the outline poked through the sand as a patch
  of the ground's own, tanner sand. The mesh now follows the ground all the way across (`render/drape.js`
  `conformTriangles`): its triangles are cut wherever the ground under them leaves the straight line by more
  than a few centimetres, with no cracks between neighbours, so a bowl is a bowl, its near wall falls into
  shadow and its far face catches the sun. It is laid on the ground as drawn (two flat triangles a grid cell,
  `scene.js` `drawnGroundAt`), not only on the smooth surface the ball plays on, and shades from the ground's
  smoothed slope like the turf round it. More triangles than before, where the ground bends: edges down to 1.5 m
  at High and 2.5 m at Low (`quality.js` `patchDetailM`), none on flat sand. Seen before and after on a test
  course with metre-deep bunkers on the software renderer; not yet measured on the sim PC or looked at on a real
  course's lidar.
- **Trees built like the pro sims' trees** — a crown is a few hundred dense leaf clumps (broadleaves) or needle
  tufts (pines) on cards that turn to face the camera, the way SpeedTree-style game trees build canopy, instead of
  single twig cards: crowns read as solid, lumpy masses with leafy edges and sky only between their lobes, where
  they were sparse and full of bare spokes (`render/leaf-atlas.js`, `render/tree-gen.js`, `render/trees.js`). In
  the shadow pass the clumps turn to the sun, so a crown's shadow is as full as it looks. The pine is now a
  southern yellow pine (loblolly / longleaf): a tall clean trunk under a lumpy crown of tufts. Each clump carries
  a little light variation and the crowns show more sun against shade. Fewer cards than before: the Par 3
  Course's 4th tee went 3.55 -> 3.10 ms at Low and 13.01 -> 10.19 ms at High on the dev Mac (not yet measured on
  the sim PC).
- **Each course grows its own trees** — `course-character.js` `COURSE_FLORA`: Augusta National and its Par 3
  Course are loblolly pines with oaks (no birch or spruce in Georgia), Harbour Town and Kiawah live oaks and
  pines, Spyglass Hill Monterey pines, Torrey Pines its pines, and so on; other courses keep the default mix. The
  ball's tree obstacles (`lib/tree-obstacles.js`) follow the same species, as tested.
- **Taller trees where they are tall** — the canopy height map runs low on tall trees (it is learned from
  satellite photos), so heights over 8 m are stretched by a third (a 20 m reading stands 24 m:
  `tree-placement.js` `canopyHeight`, mirrored for the ball). Augusta's pines read as a wall, not a hedge.
- **Trees in front of the camera are see-through** — a tree within 45 m ahead of the camera, across the middle of
  the view (where the ball and the shot are), or within 9 m of the camera anywhere it looks, is drawn as a faint
  alpha-blended ghost at 7% (`render/tree-fade.js` picks them; `render/trees.js` draws them in their own
  bucket), so the shot is never hidden behind a trunk or a crown. It still casts its shadow and still stops a
  ball. (The first version dithered it to an eighth of its pixels, which showed as a dot pattern.)
- **Azaleas are bushes, not cut-outs** — low domes of leafy clumps facing the camera with the blossoms over their
  tops, in deeper pinks and reds (`render/vegetation.js`); they keep off fairways, greens, tees, bunkers and
  water, and a bush in front of the shot is not drawn.
- **Clean fairways and greens** — mown surfaces are one even tone carrying their mowing pattern: no aerial-photo
  tint or far photo on fairways and greens (their blotches were capture-day tree shadows and dry patches), and
  much less mottling (`render/turf.js` v44). The fairway stripes now run down the hole being played, the way
  fairways are cut for play, bolder, and out to about 400 m; looking back up the hole they swap light for dark
  instead of vanishing.
- **Lighter shade** — midday's sky fill went 0.32 -> 0.4, so the ground under trees is shaded, not near-black.
- **No gold slab over the water** — the predicted landing zone's soft gold patch is drawn only with Menu → View →
  Yardage details on. With a long club and a generous band it spread across ponds and banks as an orange slab in
  front of the shot; the target's crosshair already marks the landing (`render/lineup-fx.js`).
- **The interface, made for the sim screen** — the top bar keeps Flyover, Scorecard and the Menu; the menu opens
  as a hub of big tiles (Courses, Conditions, Range & games, Leagues, Saved shots, Scorecard) above the settings.
  One panel opens at a time, on a dimmed stage that steps the play HUD aside (a click on it closes the panel).
  Larger type and targets throughout the menu, the panels, a full-width scorecard, saved shots, games, leagues
  and a four-column course picker. The play screen no longer shows a number twice: the shot card has the
  distance to the pin and its front and back, the club picker has the club.
- **A lighter Low** (measured on the dev Mac by throughput, Hazeltine's 1st tee in the sim PC's 1920x1080
  window, not yet on the sim PC): a Low frame at its full 1516x853 went 3.62 -> 2.98 ms (-18%), and 2.20 -> 1.95 ms
  at 960x540.
  - Low antialiases with FXAA, one pass where SMAA takes three (0.31 ms of it): a touch softer on leaf edges,
    which shimmer less for it. High keeps SMAA.
  - Low's turf takes the two big octaves of its grain and of the rough's broad drift (the finer two were under a
    pixel a few metres out), and one-sided slopes for the sun's rake (`render/turf.js`, v43). At both levels the
    green's roll is only worked out on greens.
  - Far trees keep their trunk below the crown and no limbs, which their leaf cards hid: from Hazeltine's 1st
    tee the frame's triangles go 882k -> 724k at Low and 3.47M -> 3.05M at High (no measurable time on the dev
    Mac, whose GPU shrugs off vertex work; the sim PC's integrated one is where it can show).
  Fixed-time stills against `main`: at Low 0.03% of pixels differ by more than 4 levels before the antialiasing
  change, at High none to 0.01%.
- **Lighter frames for the sim PC's integrated GPU** (`docs/machines.md`; measured on the dev Mac, Apple M3
  Pro, in the sim PC's 1920x1080 window, not yet on the sim PC). At Low (~1520x855), a frame went 4.7 -> 3.6 ms
  on Hazeltine's 1st tee, 5.5 -> 3.9 ms on Whistling Straits' 3rd and 5.2 -> 4.3 ms on Pebble Beach's 18th; at
  High, 13.8 -> 12.1 ms on Whistling's 3rd:
  - bunkers are merged into one mesh per 250 m square: a mesh per bunker was 934 draw calls a frame from
    Whistling's 3rd tee (1,371 bunkers), and its JavaScript per frame drops 2.5 -> 0.8 ms at Low (5.3 -> 2.2 ms at
    High);
  - the links rough's fescue tufts are drawn in 120 m cells, skipped off screen and past 400 m (220 m at Low):
    as one mesh, every tuft on the course went through the GPU each frame, ~1 M triangles at Low on Whistling;
  - an HD hole's ground is built in tiles, each stepping down from 1 m to 2 m and 4 m with distance, instead of
    one mesh at 1 m wherever the camera stood on it (0.65 M triangles of HD ground from Pebble's 18th tee);
  - the colour grade runs at the end of the tone-mapping pass instead of as a full-screen pass of its own (the
    same picture);
  - at Low: no bloom (it only lifted sun glints off water and the brightest sand), trees past 450 m use their
    far model (from 1,100 m), and the ground steps down to coarser cells at 0.6 of the distances.
- **Round the green, the hole is easy to find** — inside 40 yd (and on the green) the overhead map frames the
  green itself, ball and cup on it, with rings every 10 ft and the cup ringed with its distance, instead of a
  long view that was mostly water (`public/map-frame.mjs`, `aim-map.js`). In 3D the wide landing arcs, the
  gold landing patch and the hazard tags step aside for a chip: the line, a small landing ring and the roll
  stay, and the cup gets a ring on the ground and its distance over the flag (`lineup-fx.js` `setCup`).
- **Numbers only on the hazards in play** — the 3D view and the overhead map number just the bunkers and
  water this shot can finish in: where it can come down and roll out at the spread shown (Tight or
  Generous), with a few yards to spare, and water across the line that a short one would find. Three at most,
  water first, then the nearest to where it lands (`yardages.mjs` `hazardsInPlay`). The 3D view used to tag
  up to six, and the map numbered every bunker near the line, more than twenty on a busy hole.
- **A tidier HUD** — the club dock is one button with the club in hand and its carry, and the whole bag opens
  over it on a click; the aim control sits in the middle of the screen; the row of hole dots under the hole
  number is gone (a hole's number on the scorecard reviews it instead); the Menu is a settings drawer that
  slides in from the right; and Range & Games (the top button now says Games) is a screen of its own with the
  driving range up top and a card for each game.
- **Calmer water** — the ponds' ripples run at half the speed, and their size follows the day's wind: on a
  calm day a pond lies still and holds its reflection; the sea's waves and surf slow down too. Moving
  water pulled the eye off the shot.
- **At address, the hole gets the frame** — the address camera pitches so the ball sits about three quarters
  of the way down the view and the pin about 40% down, instead of a level look that gave the top half to
  the sky, and a full shot tightens the lens from 58 to about 46 degrees. A green 350 m off had been about
  a pixel deep; the far end of the hole now reads about 1.4 times larger. Chips and putts keep the wide
  lens, and the lens eases into the flight camera's at impact.
- **Less haze across the playing distance** — the aerial perspective's linear term is lighter (about 5%
  haze at 350 m, from 6.6%), so the green and flag read at address; the horizon still closes in haze.
- **Whistling Straits is the Straits Course** — OpenStreetMap maps Whistling Straits as one 36-hole outline
  holding both its courses, and with nothing to tell them apart the round was the one with the least walking
  between holes: the Irish course (its 17th, Irish Mist, a par 4, where the Straits Course's is Pinched Nerve, a
  par 3). A researched Straits Course scorecard (`docs/research/course-data/courses/whistling-straits.json`:
  par, handicap and Black, Blue, Green, White and Red yardages per hole, hole names and short notes, with
  sources) now picks its 18 holes the way Bandon Dunes' does, and is laid over the round: hole names, the
  scorecard's tees and notes. A course already downloaded keeps its old holes until it is built again.
- **The overhead map shows the hole you're on, and only that hole** — course surfaces carry no hole of
  their own, so each now goes to the hole whose line of play runs nearest it: this hole's tees, fairway,
  green and hazards are drawn in full, every other hole's fade into the rough, and a soft light along this
  hole's corridor (tee to green, and ball to pin) keeps the eye on it. A neighbouring tee or green no longer
  reads as part of this hole (`yardages.mjs` `holeSurfaces`, `aim-map.js`).
- **AUTO aims for the safe spot** — the middle of the green when the club gets there (the point furthest
  inside the green, not the pin), else the middle of this hole's fairway where the ball comes down, else
  the hole's line of play, wind and shape allowed for (`lib/safe-spot.js`, `lib/predict.js` aimAssist).
  Doglegs and holes played over water or trees now get a fairway to aim at instead of the straight line to
  the pin; AUTO says where it aims ("Aiming at the middle of the fairway"), and the map marks the spot
  (AUTO · FAIRWAY) until the aim is moved. Putts still read the line to the cup.
- **Short shots are planned as partial swings** — inside the shortest full shot in the bag (a lob wedge's
  full carry), the planner showed a full swing of the club in hand, so a 15 yd chip read as an 80 yd landing
  band. Each club is now predicted as the partial swing that finishes at the pin: its own launch with less
  ball speed and spin, in proportion, with the ball speed to aim for ("34 mph ball speed to the pin · full
  carries 76") and a landing band that shrinks with the swing. A 7-iron chips and runs, a lob wedge flies.
  Further out every club is still swung in full, so a club that flies the green still shows it
  (`lib/predict.js` `partialSwing`).
- **Aiming in yards** — the aim reads as yards left or right of the pin at the club's carry ("7 yd L", "On
  pin") on the bottom bar and on the map, where the aim line runs solid to a target ring at the carry and
  faint beyond; a ghost line shows where a click would aim, and a double-click aims back at the pin.
- **Every full shot starts on AUTO** — at each new lie the aim goes where AUTO aims (the middle of the green
  when the club gets there, else the fairway where the ball comes down), and follows the club in hand,
  instead of the straight line to the pin, which off Pebble Beach's 18th tee ran out over the bay. Moving the
  aim by hand takes over until the next shot; putts keep their read and chips the pin (`lineup.js`).
- **Labels keep off the flag** — with the address view framed on the hole, a par 3's carry label, over a
  landing spot by the pin, sat on the flag the player aims at. The carry and hazard labels now step aside off
  the flag's pole and cloth (`lineup-fx.js` `setFlag`).
- **Bunkers read as hollows** — the sand under a bunker's near lip sits in its shadow, the far face rises
  toward the eye full of light under a thin line of overhang shadow, and across the bowl the sand runs from
  dim near to bright far (from a blurred mip of the bunker mask, so it still reads 150 m off). Gone looking
  down from above (`turf.js` sand material).
- **A bluer sea** — rough water mirrors sky from well above the horizon (its facets tilt up to it), which is
  why a sea reads deep blue, not the pale band along the horizon; the sea's reflection now leans that way.
- **Golden fescue on links courses** — Bandon Dunes' dryness was keyed by its full street address, which no
  course name carries, so it drew as lush parkland; the table is keyed by the course's own name now, and
  Whistling Straits joins it (`course-character.js`, with its copy in `lib/tree-obstacles.js`). On a links the
  fescue tufts fill the open ground within 70 m of each hole's line, off the first cut and out of the sand,
  instead of thinning out over the whole course, and around the camera the grass field (otherwise off) grows
  tall wispy straw that thins out toward its reach (`grass-field.js`, about 0.5 ms a frame on the dev Mac;
  High graphics only, so Low, which Auto picks on a laptop GPU like the sim PC's, skips it).

### Added
- **Players and leagues** — a roster of everyone who plays on the simulator (a name and an optional handicap
  index; the round card is the player switcher), and leagues: some of the roster playing a season of weeks, a
  course each week, scored net or gross. A league round starts from the week's board (Play, per player; the
  week's course loads if it isn't the one in play) and its card posts itself when the round is finished; the
  first card a player finishes for a week is the one that counts. Each week pays 10 · 8 · 6 · 5 · 4 · 3 · 2
  points for 1st to 7th and 1 for every other card, ties sharing, and the standings add them up with cards
  played, average to par, best round and weeks won. Kept in `DATA_DIR/leagues.json` (`lib/leagues.js`,
  `public/leagues-ui.js`, `/api/players*`, `/api/leagues*`).

### Fixed
- **A black course on a GPU that does not saturate half-floats** — the bundled sky photo's sun disc is brighter
  (up to 75,559 in 17 texels) than a half-float can hold (65,504), and the renderer prefilters the sky into
  half-float targets. A GPU that stores such a value as infinity instead of clamping it turns the blurred sky
  light into NaN: every sunlit surface drew black and, at High, bloom spread that over the whole frame. So it was
  on the software renderer (Chromium's SwiftShader, which Auto starts at Low on, and which the capture tools
  refuse for this reason among others); the dev Mac and the RTX 3060 clamp and never showed it, and the morning
  and golden-hour skies, fetched from Poly Haven, go through the same path. The photo is now clamped to 64,000
  before it reaches the GPU (`render/hdri-analyze.js` `clampEquirectRadiance`); the sun's direction is still read
  from the photo as shot. On a GPU that already clamped, nothing changes but those 17 texels.
- **A course built or copied into the data dir no longer says it was played** — the cache index records whether a
  course has been played here (`played`); a course the app finds on disk without having loaded it (built by
  the download engine, copied in) counts as not played, and the picker shows a played time only for played
  courses. Index entries from before the field count as played.
- **Fairways mapped as multipolygons were played as rough** — the course loader asked OpenStreetMap for tags only,
  which leaves out a relation's members, so every surface mapped as a multipolygon was dropped: all 18 of Augusta
  National's fairways (it loaded 4 of 34 fairway areas) and many at Kiawah, Torrey Pines and TPC Scottsdale. The
  loader now takes relations in full and joins their outer pieces into rings (`lib/course.js`); the projection
  origin still comes from the ways alone, so a course without such surfaces loads exactly as before and keeps its
  HD holes. A course already on disk keeps the old surfaces until it is built again.
- **Menu buttons stayed lit after their panel closed** — closing saved shots (Esc or ×) left its button
  highlighted, and opening one panel didn't always close the others; one observer now keeps one panel open and
  every button in step.
- **No tree stands in a par 3's shot** — a tree whose crown comes within 3 m of a par 3's tee-to-pin line is
  neither drawn nor an obstacle, the same on the server and in the renderer (`lib/tree-obstacles.js` and
  `render/tree-placement.js` `par3LineBlock`, kept equal by a test). Canopy data can predate a hole: two trees stood
  in front of the Par 3 Course's re-routed 4th tee and stopped every wedge at 9-16 yd. Fairways already kept trees
  off longer holes' lines. Elsewhere it clears 1-3 trees each on Harbour Town 14, Hazeltine 13, Spyglass 15 and
  Augusta 4.
- **Courses mapped as multipolygon relations load** — the outline query asked OpenStreetMap for tags and
  geometry only, which leaves out a relation's members, so such a course (Oakmont, Harbour Town, Kiawah's Ocean
  Course) had no outline and loaded only when a bounding box came with it. The outer ways are now fetched and
  joined into rings (a boundary split over several ways was cut to its longest piece, and the outline is the
  out-of-bounds line); a course mapped as several areas takes in the holes of all of them, with no
  out-of-bounds line from the outline (`lib/course.js`).
- **A canal that crosses a course no longer flattens its ground** — TPC Scottsdale's outline crosses a canal
  mapped as one 48 km water polygon, which stretched the course's area until its ground fell back to flat and its
  photo and scenery were fetched for the whole valley. A surface or wood reaching 3 km past the holes now keeps
  its part within 500 m of them (every course on disk ends within 2 km, so they load as before).
- **The first drive goes into your bag as a driver** — a session starts on the driver in the club box but on
  no club at the game, which only heard about a club when the box changed. So the first drive of a session (from
  a launch monitor that names no club) was put down to no club: the bag dropped it ("unknown-club"), and the shot
  panel guessed the club from ball speed, calling the game's own typical 152 mph driver a 3 wood and moving the
  club box to it. The club box now tells the game its club at every new lie when the game's differs, the panel
  names the club the shot was put down to (the monitor's, else the one in hand), and the club box follows only a
  club the monitor or the game named, never a guess (`public/lineup.js`, `public/app.js`).
- **HD ground by default** — a course with HD holes plays its HD ground from the moment it loads when the
  game runs on its own (`node server.js`, opened in a browser or on the LAN). It used to ignore launch-monitor
  shots for 15 s after every course load, waiting for an acknowledgement only the desktop app can send, and then
  played the coarse base grid under the HD picture. The desktop app still reports which ground it drew; if it
  never answers, the HD ground plays (`server.js`).
- **A ball over the cliff is dropped at the top** — the sea's penalty area was the water alone, so a drive
  into the bay off Pebble Beach's 18th tee was dropped on the rocks at the waterline, 0.7 m above the water,
  where the ball last flew over playable ground. The penalty area is now the water and its foreshore, as the
  coasts are staked: the beach, the rocks at the waterline and the cliff faces the shore classifier draws
  (`render/sea.js` `penaltyArea`, used by the server and by the yardages). That drive is now dropped at the
  edge of the tee box, 3 m up, and a wedge into the ocean off the 7th at the cliff top, 16 m up. Off the
  course's own surfaces only; within 15 m of a fairway, green or tee it covers 0.7 ha at Pebble Beach (the
  cliff edges the real red lines follow), 0.1 ha at Whistling Straits and none at Bandon Dunes.
- **No failed draws when the graphics level changes** — when Auto dropped to Low (a slow machine, or a busy
  one just after start-up) or the level was changed by hand, about 230 draws a switch failed with a GL error,
  the pin, buildings and ground among them. The level change drops the sun's shadow map to resize it, and the
  rebuild's warm-up draw ran before shadows were next redrawn (they redraw on request), so three.js bound a
  depth texture never put on the GPU in its place. The shadow pass now runs on the next draw whenever the
  map is missing (`scene.js` `setQuality`, `_warmTerrain`).
- **The sea in the yardages** — the sea round a coastal course is measured like the course's own water: its
  carry where the line of play runs over it, and its shore beside the corridor (`yardages.mjs`
  `hazardsAlong` `sea`). And water across the line counts as in play only when the shot is played down that
  line (its landing area spans it): aimed away round a dogleg or a bay, as AUTO aims off Pebble Beach's 18th
  tee, the water the line to the pin crosses is no carry. The map's aim label now keeps the hazard numbers
  off it too.
- **A ball in the sea is in a penalty area** — the sea is now played as water wherever it is drawn: a drive
  off Pebble Beach's 18th tee into the bay sat on the water as if in the rough, and at Bandon Dunes the
  Pacific played as out of bounds. The server finds the same sea the renderer does (`lib/course.js`
  `makeSurfaceLookup` requires `render/sea.js` through require(esm)), so it is a penalty with the drop where
  the ball crossed the shore, past the course outline too.
- **Lakes beside the course are water, not dry ground** — the lakes fetched around a course (Lake Hazeltine,
  beside 16–18) were drawn but played as rough, so a drive that splashed into the lake on 16 sat on the
  water and was played from there. A lake that reaches the course (inside its outline or within the 15 m
  out-of-bounds buffer of it, or any lake when the outline can't be trusted, as at Hazeltine) is now a
  penalty area, all of it, even where it runs past the outline; a pond wholly beyond the outline stays out
  of bounds. The prediction, the safe spot and the map's hazard yardages count those lakes too
  (`lib/course.js` `lakesInPlay`).
- **A ball in the water is dropped where it crossed the edge** — the lateral drop was taken around the spot
  where the ball came down, so a ball that flew far into a lake found only water within reach and was
  replayed from where it was hit. The drop is now beside the last point of its path over dry ground, as the
  rules have it (`lib/game.js`).
- **A tree no longer stretches the landing area across the whole hole** — the predicted landing and
  resting areas come from launches one sigma either side of the typical one, and when one of those met a
  tree the shot itself flies clear of, its drop 35 yd out stretched a drive's area to 615 yd ("lands
  35–558 yd" on Hazeltine's 14th). Such a launch now gives way to its clean twin, and no one launch moves
  the ball more than a fifth of the way it goes in that estimate (`lib/predict.js` `spreadCov`).
- **The range & games board stays clear of the last shot** — since the lineup HUD, the board and the last-shot
  panel shared the top-left corner and drew over each other. While a game is on, the last shot now stacks under
  the board (and steps aside when the board leaves it no room), and both board buttons fit its width. Where a
  practice green is mapped under the range's tee (Hazeltine), the lineup read every range ball as a putt and
  picked the putter; the range spot now plays as the tee it is (`lib/predict.js`).
- **The launch monitor keeps the club you pick on it** — after every shot Open-Birdie sent the monitor a
  player update with the new distance to the pin, and that update repeated Open-Birdie's own club (Driver
  unless picked here); OpenFlight applies the club from every update, so a club chosen on the monitor
  snapped back to Driver after each shot. Updates now carry only what changed; a club is sent when it is
  picked in Open-Birdie (`lib/openconnect.js`).

### Changed
- **No more grass fuzz** — the camera grass field is off (`config.js` `grassField`), with the older ball
  patch it had replaced, and parkland courses no longer scatter tall fescue tufts in the mown rough: from the
  play cameras the blades read as a dark speckle around the tee and in the rough, and the tufts as stray
  wisps, not grass. The turf carries the grass on its own (below). That frees 0.7-2.2 ms a frame on an Apple
  M3 Pro at ~1080p internal, where shots now run at ~79-81 fps (p95 frame ~15.5 ms). Links courses keep their
  golden fescue. Switched back on, the field draws only where the camera looks: each ring is fitted to the
  view every frame and fades by true distance (`grass-field.js`, `scene.js`, `quality.js`).
- **Ground with wear and structure** (`turf.js` v42) — tee boxes and fairways carry sand-and-seed filled
  divots (one chance per 0.6 m cell: about 0.8 a square metre on a tee, bunched where shots come down on a
  fairway; `divots.js`, which the grass field also reads, when on, to grow no blades in them). The tee box
  ends at a crisp mow line instead of glowing into the rough (the aerial photo's tint is held back over the
  rough round it). The rough is mown in faint ~5 m passes, at half the fairway stripes' strength, with 3-7 m
  lush/thin patches, so the slopes stop reading as felt. The turf additions cost 0.1-0.3 ms.
- **4K at 60 fps by dynamic resolution** — High now renders up to native 4K, and the render resolution
  follows the frame rate: a window of slow frames steps it down (to half per axis at most), a run of calm
  ones creeps it back up, and Auto only falls to Low once the scale is spent. Changes wait until the camera
  is back at address (a resize reallocates every full-screen target — ~0.5 s at 4K — so never mid-flight),
  big screens start near 1080p worth of pixels, and a contrast-adaptive sharpening pass (after AMD CAS)
  restores detail in proportion to the upscale (`quality.js`, `scene.js`, `postfx.js`). On an Apple M3 Pro at
  a 4K output it holds ~57 fps through a shot at a 1080p internal resolution; native 4K needs a desktop GPU.
- **Terrain detail by distance** — the coarse grid draws as 256 m tiles at 2, 4 or 8 m by distance (tiles
  touching an HD hole keep full detail so its cutout stays exact) and each 1 m HD hole has a 2 m level past
  240 m; tiles behind the camera are culled. Every level hangs a 1.5 m skirt under its edges, which closes
  the see-through cracks where HD holes met the coarse grid (the dotted line along HD tile edges). All levels
  upload while the course loads (a level first drawn mid-flight stalled ~0.3 s). Triangles per frame on
  Hazeltine: 16 M -> 8-12 M (`hd-terrain.js`).
- **Water depth pre-pass only near ponds** — the terrain depth pass behind the pond shallows runs only with a
  pond within 300 m in view (it redrew the whole terrain whenever any pond was on screen) (`water.js`).
- **The flight camera zooms in on the drop** — wide through the launch and climb, then the lens closes in
  1.8x from the apex to touchdown so the falling ball and its landing spot fill the frame, easing partly back
  out over the roll; the landing vantage also sits closer (`flight-camera.js`).
- **Daylight that shows the ground** — the default sun sits at 24° (was 36°), a little warmer, with less sky
  fill, so the 1 m lidar relief reads: mounds, swales, green slopes and bunker faces get a lit and a shaded
  side, and tree shadows run long across the fairways (`sky-presets.js`, `config.js`).
- **Turf that behaves like grass** (`turf.js` v39) — mow stripes and the green's checker are a sheen that
  depends on where you stand (a band is light looking down its grain and dark against it, and the bands
  swap as you walk round), grass brightens with the sun behind you and darkens looking into it, and the
  blade texture has real tooth near the player. The palette moved from kelly/lime to olive green, and tees
  sit in the fairway family instead of glowing above it (`course-character.js`).
- **Grass blades that read** — the camera's blade field shades each clump dark at the root and bright at
  the tips, with some older, yellower clumps, slightly wider blades and a longer reach (`grass-field.js`).
- **Windows that reflect the sky** — glass lifts the sky reflection and some rooms show blinds or lights,
  instead of every pane being black (`buildings.js`).
- **Cheaper pond mirrors** — the live water mirrors no longer redraw grass blades, flowers or litter (a pond
  can't show them) (`water.js`).
- **Smooth ball flights** (measured on two simulated shots on Hazeltine at High, 1920x1143, Apple M3 Pro:
  48-49 -> 59-60 fps average; the worst frame 485 -> 35 ms):
  - the shot tracer, glows, apex drop line and landing ring compiled their shaders the first time they drew,
    mid-flight (~0.45 s stalls at launch, apex and landing); every program is now compiled while the course
    loads, against the HDR target the frame really draws into, and each effect is drawn once (sub-millimetre)
    so the GPU pipeline exists too; one tracer material stays alive so its program survives each shot;
  - GTAO reads the main pass's depth and rebuilds normals from it instead of drawing the whole course into
    its own buffers (fades out 35-70 m, where depth-only normals printed halos behind trees);
  - the pond mirrors draw a 6 m stand-in for the terrain (the full terrain is ~3.7 M triangles on an HD
    course) and render at 512 px; triangles per frame 29 M -> 16 M;
  - the shadow map is cached: it redraws only for a new hole, sky or scenery, at most ~10x a second while
    the near trees follow a moving camera, and twice a second regardless (the ball's contact shadow is the
    soft blob, so the ball no longer forces a redraw every frame);
  - the HUD panels no longer use a backdrop blur over the live canvas (the compositor re-blurred them as the
    frame changed: every ~5th frame took twice as long), with a little more opacity instead;
  - turf: the collar taps run only within 70 m, the rough's own noise only on rough, the sun-play roll uses
    two octaves.
- **Faster turf** — the turf shader's ~65 noise samples a pixel read one texture tap each instead of four
  `sin()` hashes (same smoothstep value noise). With the mirror change, frames are 10-12% faster on Hazeltine
  (25.1 -> 22.5 ms at a tee with ponds in view, 21.6 -> 19.1 ms at a green; 1600x900, Apple M3 Pro).

### Added
- **Shot history in Supabase** (optional) — with `data/supabase.json` (project URL and publishable key)
  every full launch-monitor shot also goes to a Supabase project, and the bag is read back from it, so
  one bag can follow the player between computers (`lib/bag-supabase.js`, `supabase/migrations/`). The
  key can only read and insert: a reset is a marker row, never a delete. Shots land in `bag.json` and an
  outbox first, so the game records without a connection and catches up later; plain `fetch`, no new
  dependency.
- **Researched scorecards in play** — the five courses researched in `docs/research/course-data` (Pebble Beach,
  Chambers Bay, Bandon Dunes, the Old Course, TPC Sawgrass) play with their real par, stroke index, scorecard
  yardage per tee and hole names. The HUD length is the play tee's yardage, the minimap names the hole and its
  handicap, the scorecard lists up to four tees and the handicaps, and each hole introduces itself with a short
  note. The research is compiled into `lib/generated/course-reference.json` (`npm run build:course-reference`)
  and laid over the course a round plays only when its holes really are the researched ones (most pars agree,
  lengths within 15% of a tee; `lib/course-reference.js`). It never touches the cached course, so HD bundles
  keep matching.
- **Mulligans** — after a round shot lands, Mulligan in the bottom bar (or M) takes it back: the ball,
  strokes, aim and score go back to how they stood before it, and the scorecard counts it on that hole (a
  Mull. row, and a chip in the round summary). One shot back, only on the hole being played, never on the
  range (`lib/game.js` `mulligan`, `POST /api/mulligan`).
- **Saved shots** — ★ Save on the last-shot panel (or in the new Saved panel) keeps a shot with its launch,
  its result and its flight in `DATA_DIR/saved-shots.json` (the newest 200). Saved lists them, and Replay
  flies one again from where it was hit on the loaded course, side view and all, without touching the round;
  a live shot that comes in mid-replay ends the replay first (`lib/saved-shots.js`, `/api/saved-shots`).
- **Three more mini games** (`lib/practice.js`). **Putting challenge**: 9 putts at a real cup, the green of the
  hole the round is on (else hole 1's): 3, 5, 8, 12, 16, 20, 25, 30 and 40 ft, each from its own side of the
  cup and on the green all the way to it (on a green too small for the long ones they come in to the longest
  it has); most holed wins, the fewest feet left breaks a tie. **Up and down**: 6 chips from 1-9 m off the
  same green, 8-30 yd from the cup and all round it, from the fairway or the rough (never sand, water or out
  of bounds); 10 points for a chip-in, 5 / 3 / 2 / 1 inside 3 / 6 / 10 / 20 ft. **Distance ladder**: flags at
  50 to 175 yd on the range, 25 yd apart; a ball that stops within 7 yd of the current one climbs to the next;
  12 balls, and clearing all six ends it. Each new ball round the green re-frames the camera behind it, facing
  the cup; the board says what's next ("putt 4 of 9 · 12 ft", "rung 4 of 6 · 125 yd").
- **Trees grown from real branch structures** — every species (oak, maple, birch, pine, spruce/fir) has
  three generated models, two open-grown and one grown in closed woods (`tree-gen.js`): broadleaves grow by
  space colonization inside a lobed crown, spruce has whorls of drooping branches, pine a bare bole under
  layered limbs ending in needle tufts. Leaf cards are cut from photographed CC0 leaves and needle sprays
  composed into an atlas at load (`leaf-atlas.js`). The far levels of detail are the same model with fewer,
  larger cards (crossed at the far level), so a tree keeps its silhouette to the horizon instead of turning
  into a solid "lollipop". Crowded trees get the woods-grown model; maple joins the species mix.
- **Ponds that mirror the course** — water sits at the pond's real (hydro-flattened lidar) water line over a
  bed carved into the render terrain, grown past the OSM outline so the bank draws the shore
  (`water-shore.js`). The two ponds that matter most on screen keep live planar mirrors, refreshed in turns;
  calm ripples distort the reflection and drive the sun glitter, Fresnel mixes it with a dark water body, and
  the shallows clear over a silty bed. Lakes around the course (`sceneryWater`) render the same way.
- **Grass blades around the camera** — a GPU field of blade clumps follows the camera over every mown and
  rough surface (short on fairways and tees, longer in the rough, none on greens, sand or water), in the
  turf's own colour, snapped to world cells so nothing swims (`grass-field.js`).
- **Time of day** — a **Sky: Morning / Midday / Golden hour** button (saved; `?sky=` overrides). Each preset is
  a CC0 Poly Haven sky photo plus its light: sun colour and strength, sky fill, exposure, haze; the sun's
  direction comes from the photo (`sky-presets.js`). Morning and golden hour download on first use.
- **Buildings with real roofs and windows** — gabled or hipped roofs along each house's long axis, inset hip
  roofs for L-shaped and irregular buildings (the clubhouse), flat roofs behind parapets for big blocks;
  roofs coloured from the aerial photo above them; a facade shader with storeys of windows. All buildings are
  two meshes (`building-shapes.js`, `buildings.js`).
- **1 m terrain for Hazeltine 16-18** — HD manifests (1 m 3DEP lidar, 0.3 m NAIP 2023-07-31).
- **The ball hits the course's real trees** — the trees the renderer draws (canopy trees, plus OSM tree
  points no canopy tree already covers) are obstacles, indexed once per course on an 8 m grid
  (`lib/tree-obstacles.js`). Trunks are solid up to the crown (radius 0.12 + 0.01 × height): the ball
  bounces off at restitution 0.4–0.5 and loses most of its spin, in flight or rolling. Each crown is fitted
  to the generated model drawn there (`tree-gen.js`; open- or woods-grown form, sized like the renderer
  sizes it): an ellipsoid around the leaf mass, a cone for firs, whose skirt can catch a rolling ball.
  Crowns are porous: 0.25–0.4 branch hits per metre inside, each keeping 20–60% of the speed and throwing
  the ball down and back, so it usually drops out under the tree. The luck is seeded by the shot, so a
  replay plays out identically, and a shot no tree reaches is bit-for-bit unchanged. Hits are `tree` shot
  events (`part: 'crown' | 'trunk'`); the HUD calls out "Tree!" as the replay reaches the first one.
- **Hole flyover** — the **Flyover** button or **F** flies the current hole like a TV broadcast:
  a dip to black, low behind the tee, a climb to 40–60 m along the hole line (doglegs included)
  looking ahead, a descent toward the flag, then a cut back to the address view. 8–14 s by hole
  length on centripetal Catmull-Rom curves with an eased cruise; it lifts over tree crowns and
  terrain, and any key or click skips it (`public/render/flyover.js`).
- **Optional Google 3D surroundings** — with your own Map Tiles API key in `GOOGLE_MAPS_API_KEY`,
  Google Photorealistic 3D Tiles fill in the real houses, trees and lakes around the course
  (`3d-tiles-renderer`, loaded only when a key is set). Inside the course rectangle our own
  terrain, trees and buildings win (a dithered seam), the tiles are lifted or lowered to meet our
  terrain (raycast heights around the edge), our countryside apron and horizon band step aside,
  fog still fades them into the haze, and the Google logo + data attributions show next to the
  course credit. No key: no requests to Google and no change. A bad key logs one warning
  (`public/render/google-tiles.js`, `lib/google-tiles-config.js`).
- **Automatic scenery for every course** — buildings, real trees and the aerial photo no longer need the
  `tools/add-*.mjs` scripts: after a course is playable (cache miss or hit), whatever it is missing is
  fetched in the background in order (buildings first, so footprints mask false tree crowns), saved to the
  course cache layer by layer, and pushed to the screen with a new `scenery` SSE event (the client re-reads
  the geometry and rebuilds the scene in place, keeping the hole and the round). Canopy needs `geotiff`,
  which the packaged app lacks, so it skips there until the cloud supplies it. A source with no data
  (no NAIP outside the US) is remembered; a failed fetch is retried after 10 minutes. `BIRDIE_ENRICH=0`
  turns it off. The tools are now thin wrappers over `lib/buildings-fetch.js`, `lib/canopy-fetch.js` and
  `lib/aerial.js` (`fetchCourseAerialTiled`); orchestration is `lib/course-enrichment.js`.
- **Course packages + a bounded local cache** — `lib/course-package.js` defines a portable course package:
  a manifest (key, source, fingerprints, scenery summary, `complete`, `packageId`, and every file's size,
  sha256 and content type) plus the gzipped course JSON, aerial, classmap and matching HD bundles. Installs
  verify every file before writing anything and write the course JSON last. `lib/course-cache.js` keeps the
  local cache under `BIRDIE_CACHE_MAX_MB` (default 1024): least recently played courses are evicted, never
  the active one; surface overrides, legacy caches and locally compiled HD bundles are never touched.
- **Courses from the cloud** (`lib/cloud-client.js`) — with `BIRDIE_CLOUD_URL` set, a course that is not cached
  locally is downloaded as a package (each file verified against its sha256, presigned redirects followed) and
  installed into the bounded cache, then activated through the normal path. If the cloud lacks it, the cloud is
  asked to build it (`BIRDIE_CLOUD_BUILD_TOKEN`) and its progress shows in the course picker; the course is
  playable as soon as the cloud publishes the base package, and buildings/trees/aerial follow as the cloud adds
  them (`scenery` event). Cached courses get their scenery from the cloud package too, re-projected exactly when
  the local copy was built from a different OSM snapshot. An unreachable cloud or a failed verification falls
  back to building on this computer; a cloud verdict that the course is not playable is shown as is. Without
  `BIRDIE_CLOUD_URL` nothing changes and no cloud request is made.
- **Cloud course service** (`cloud/`) — `node cloud/server.js` builds each course once with the same `lib/` code
  plus canopy (`geotiff`) and the max-quality tiled aerial (`sharp`), publishes a playable package as soon as the
  base data is ready and the complete one after the scenery, and serves them: `GET /v1/courses/:key`,
  token-gated `POST /v1/courses`, `GET /v1/jobs/:id`, `GET /v1/courses/:key/files/:sha256` (302 to a presigned
  URL, or proxied). Object storage through the S3 API, SigV4-signed with `node:crypto` (checked against AWS's
  published signatures), or a directory; files are content-addressed so unchanged files upload once. One build
  per course, a small in-memory queue, resume from the published package after a restart, failed layers retried
  after an hour, and packages from before a new scenery layer upgraded on request. `cloud/Dockerfile`
  (`node:22-slim`) and a README section on deploying to Railway (service + bucket), R2, Supabase or MinIO.
- **The cloud service on Vercel** — the same v1 API as a Vercel Function (`api/index.js`) over a public Vercel Blob
  store (`cloud/vercel-blob-store.js`); a Function can't run a 5–10 minute build, so each build gets its own
  Vercel Sandbox that clones the repository, installs `cloud/package.json` and runs `cloud/sandbox-build.js`,
  reporting progress into job records in the store (`cloud/sandbox-jobs.js`). Files download straight from the
  Blob CDN. Sized for the Hobby plan: progress saved at most every 15 s and the desktop asked to poll every 10 s
  (a job's `pollMs`), since each is a metered Blob operation. `node cloud/vercel/stage.js <dir>` assembles the
  deployment. The desktop can keep its cloud in `data/cloud.json` (`{"url", "buildToken"}`, gitignored) instead
  of environment variables. A failed build keeps its cause (and the warnings before it) in the job record, which
  the API logs but never serves.
- **Courses built ahead of time** — `npm run cloud:build-courses` (`tools/cloud-build-courses.mjs`) asks the cloud
  to build courses before anyone picks them: by default the featured list (`courses/featured.json`: the picker's
  suggestions plus the courses with HD hole manifests), or any names (searched on OSM) or OSM ids. It skips what
  the cloud already has and follows each build; `--status`, `--force`, `--concurrency`.
- **HD holes built in the cloud** (`cloud/hd-holes.js`) — a cloud build compiles the 1 m lidar + 0.3 m NAIP hole
  bundles for every hole manifest in `tools/hd-course/manifests` that names the course, re-resolving each against
  the course just built (`discoverAndBuildHole`), and ships them in the package (`manifest.hd` lists the holes).
  Courses already in the cloud are upgraded in place: a build request's `hd` lists the holes wanted, and the build
  resumes from the package and adds only the missing ones. The job record says which holes were built and which
  were skipped, with the reason. A failing hole is skipped; HD stops starting holes after 20 minutes. The HD
  compiler gives 3DEP's 1 m export 60 s and three tries (a course load allows 12 s, which cost cloud builds
  holes). The Chambers Bay, Bandon Dunes and TPC Sawgrass manifests now name their course by OSM id.
- **HD for every hole of a US course** (`tools/hd-course/auto-pin.mjs`) — holes without a reviewed manifest are
  pinned automatically to the newest single-date NAIP acquisition covering their padded bounds and built like any
  other (3 m terrain where there is no 1 m lidar); `BIRDIE_CLOUD_AUTO_HD=0` turns it off. The cloud publishes the
  complete package before the HD stage and again after, and packages record `hdPlanned` and `hdMissing` (hole +
  reason). `npm run auto-pin:hd-hole` writes or re-pins manifests; Bandon Dunes hole 1 is re-pinned (its 2022 pin
  had left the catalog).
- **Range & games** (`lib/practice.js`) — a driving range and three mini games on the loaded course, its real
  ground and physics; the round pauses and resumes untouched. The range is the course's own mapped
  `golf=driving_range` (played along its long axis from the end by the first tee), else hole 1's tee, with yellow
  yardage flags every 50 yd, a shot table and club averages. Closest to the pin: 5 balls at a par 3. Long drive:
  6 drives inside a 50 yd grid. Target challenge: 10 balls at random flags, 10/5/3/1 points.
- **Lakes and ponds around the course** — course data only carries water mapped near the course itself, so a lake
  OSM maps as a multipolygon beside the holes (Lake Hazeltine, by 16–18) was missing and showed as the flat,
  hydro-flattened lidar ground. A new scenery layer (`lib/water-fetch.js`) fetches every `natural=water` /
  `water=lake|pond|reservoir` / `landuse=reservoir` area over the elevation grid, assembles relation outlines from
  their outer ways, projects them with the course origin, clips them to the grid and drops outlines already in
  `course.surfaces`. Stored as `course.scenery.water` (never `surfaces`: drawn, not played, not fingerprinted),
  served as `sceneryWater` in `/api/course-geometry`; canopy trees are masked on it.
- **Real trees from canopy height data** — `tools/add-canopy-trees.mjs` streams the Meta & WRI 1 m
  global canopy height map (CC BY 4.0) for a course and writes `course.canopy`: every tree's position,
  height and crown radius (distinct crowns, plus a fill for closed woods). The renderer places and sizes
  trees from it instead of guessing woods fills; crown shape picks conifer vs broadleaf. Hazeltine:
  7,854 real trees. Non-fingerprinted scenery (`lib/canopy-trees.js`, `tree-placement.js`, `trees.js`).
- **`tools/refresh-elevation.mjs`** re-fetches a cached course's lidar terrain.
- **Clean parkland turf + sun-dominant daylight** — the sky dome was the main light (env 1.0 vs sun 2.0),
  so courses read as soft, shadowless haze with blotchy grass; the sun now keys the scene (5.0 vs 0.4, sun
  altitude 36°) with crisp tree shadows. Parkland turf drops the stacked noise, straw patches, near-camera
  aerial tint and links desaturation (`turfClean`, scaled out on dry courses), tees are painted crisp,
  stripes are a softer 4.5 m sheen, parkland sand is white silica, and terrain shading uses lightly smoothed
  normals (`terrainShadeSmoothM`).
- **Graphics upgrade (branch `feat/graphics-upgrade`)** — instanced 3D trees with near/mid/far LODs, wind
  and filled woods (`trees.js`, `tree-placement.js`); a rough / first-cut / tee / wet-bank / sun-aware
  bunker-lip ground pass (`turf.js`); a countryside apron + horizon haze and an aerial-perspective fog curve
  so the course no longer floats in a sky sphere (`horizon.js`, `atmosphere.js`); a glowing shot tracer
  with apex/landing callouts, a ball contact shadow and a follow camera (`shot-fx.js`, `flight-camera.js`);
  a HUD **side-view flight panel** with ghost lines of earlier shots on the hole (`flight-view.js`); a cloth
  flag with the hole number and tee markers (`pin-flag.js`); and a **Graphics: Auto / High / Low** setting
  with a 1080p pixel budget and an auto-downshift on slow machines (`quality.js`). No new downloaded assets.
- **Auto-fetch the course aerial on load (turnkey for any US course)** — the ground photo now downloads
  automatically during course load (like the 1 m terrain already does), so a freshly loaded US course
  renders real imagery over its 1 m relief with zero manual steps. Runtime path uses a single USGS NAIPPlus
  request (no image deps, ~0.3 m up to ~1.2 km courses, ~0.45 m for larger), written to the course cache and
  served by the existing `/api/course-aerial`. Best-effort: a failed/non-US fetch just falls back to
  procedural turf, never blocking load. The tiled max-quality 0.3 m mosaic stays in
  `tools/add-course-aerial.mjs`. (`lib/aerial.js`, `lib/course.js loadCourse`.)
- **Volumetric trees + pitched building roofs (Phase 2 — above-ground objects)** — trees now render a
  solid low-poly canopy core (cone for conifers, jittered blob for broadleaf) behind the foliage cards,
  so they read as real 3D volume from the overhead/orbit camera instead of thin cards; buildings get
  pitched hip roofs (each footprint fans up to a peak) instead of flat caps. The remaining gap that
  1 m lidar can't fill — objects above the ground. (`public/render/tree-cards.js`, `scene.js _addBuildings`.)
- **Real 3D terrain on every pixel (course-wide 1 m lidar)** — the base terrain now fetches USGS
  3DEP 1 m lidar across the WHOLE course (tiled + mosaicked, with a per-node fall back to the coarse
  ~9.5 m grid over water / outside the US), so every hole, fairway, and rough renders as genuinely
  sculpted landform — mounds, bunker pits, green contours — not an aerial draped on a smooth sheet.
  Chambers Bay goes from a 217×363 @ 5 m grid to 1081×1816 @ 1 m (~2 M nodes). Physics samples the
  finer relief too. (`lib/elevation.js` `fetch3depBase`/`planLidarTiles`; `CACHE_VERSION` 4.)
- **Multi-patch HD rendering** — the runtime renders every built hole's 1 m HD bundle at once
  (`resolveHdBundles` scans the bundles dir; server `activeHd` is an array; `/api/course-geometry`
  `hd` + the readiness handshake are plural; the client builds one HD mesh per patch with
  overlap-clipping). Previously only `active.json`'s single hole rendered.
- **Sharper course aerial (0.6 m → 0.3 m, USGS NAIPPlus)** — the course-wide ground photo now comes
  from High-Resolution Orthoimagery (~0.3 m over urban areas), tiled past the export-size cap and
  mosaicked, so greens / sand / bunkers / cart paths read distinctly; the turf shader leans more on
  the real photo (course-aerial weight 0.90 close / 0.99 far). (`tools/add-course-aerial.mjs`, `scene.js`.)
- **HD hole compiler — foundation (Plan 1)** — the offline contract layer for compiling real
  public geodata (USGS 3DEP elevation + USDA NAIP imagery + cached OSM) into versioned, immutable
  hole bundles the runtime loads with no network. This phase is scaffolding only — no data is
  fetched or rendered yet (that is Plans 2–3):
  - Strict, stage-coded `HdCompileError` with URL/token redaction, cross-platform path-traversal
    guards, and a fail-closed bounded HTTP primitive (`tools/hd-course/{errors,paths,http}.mjs`).
  - A reproducible build-manifest schema + loader and a canonical course fingerprint that excludes
    generated HD green patches; the pinned Bandon Hole 1 manifest ships `discovered:"pending"`
    until a later discovery command resolves bounds/ETags (`tools/hd-course/{config,course-source}.mjs`).
  - A dependency-light runtime bundle validator returning typed `absent | rejected | valid` status,
    with little-endian Float32 terrain decode and hand-rolled PNG/WebP/JPEG header checks
    (`lib/hd-bundle.js`), plus an atomic immutable bundle publisher (`tools/hd-course/publisher.mjs`).
  - Toolchain raised to **Node 22** (drops EOL Node 18) with a Windows CI gate; 54 new offline tests.
- **HD hole compiler — provider ingestion (Plan 2)** — the compiler now ingests real data
  (still offline scaffolding; the live Bandon build is an opt-in capstone):
  - Shared coordinate/grid contracts (local↔WGS84↔UTM, snap to coarse + HD cell lines).
  - Strict 3DEP terrain acquisition — `lib/lidar.js` gains a throwing `fetchPatchStrict`; gameplay's
    best-effort `fetchPatch` is unchanged. Rejects data coarser than the pinned native spacing.
  - Range-only NAIP COG reads via a custom geotiff client bounded to ≤2 in-flight requests — never a
    full-object download — with deterministic pinned-item selection and ETag/length drift guards.
  - UTM→local imagery reprojection (corner-color tested), pure-JS semantic masks, pinned-LUT
    normalization, and deterministic encoding (`terrain.f32` byte-reproducible).
  - An 11-stage compiler behind `npm run build:hd-hole` that validates each staged bundle against the
    Plan 1 runtime validator before the atomic publisher swaps it in. +52 offline tests (151 total).
- **HD hole compiler — runtime integration (Plan 3)** — loads a validated bundle into the live game so
  a compiled hole becomes *viewable*:
  - Physics terrain injection — render and physics ground heights identical (raw h / smoothed grad),
    plus a real NaN-guard fix for a compiler-pre-blended (`edgeBlendM:0`) patch at its exact boundary.
  - Secure asset serving — `GET|HEAD /api/hd-assets/<id>/<key>`, key-allow-listed + range-safe, with no
    path/height leak through course JSON.
  - A verified browser loader (SHA-256 + dimensions, all-or-nothing, idempotent dispose).
  - A unified HD terrain mesh — coarse cells removed inside the snapped HD rect + the HD mesh filling
    it with zero positive-area overlap; the browser sampler has parity with physics.
  - Aerial macro color layered into the PBR turf shader (low-frequency tint; detail/stripes survive).
  - A course-revision readiness handshake (loopback nonce, constant-time compare, bounded-timeout
    procedural fallback) so HD physics activates only after the matching scene is ready.
  - +37 offline tests (188 total). The browser render path is verified in the running app (Plan 4).
- **HD hole compiler — manifest discovery + first live render (Plan 4)** — the pipeline now produces and
  renders a *real* hole bundle end-to-end from open data:
  - A `discover` command (`npm run discover:hd-hole`) resolves a `pending` build manifest into a buildable
    one — pins the canonical course fingerprint, the snapped compilation bounds, and each NAIP tile's live
    content-length + ETag (`tools/hd-course/discover.mjs`). Provider calls are injected so the resolver is
    unit-tested offline; the committed Bandon Hole 1 manifest is now resolved.
  - First live **Bandon Dunes Hole 1** build against USGS 3DEP (≈3 m) + USDA NAIP (0.3 m, 2022), verified
    on screen in the running app — real aerial (fairway mow lines, the green, gorse, waste bunkers) draped
    on continuous high-resolution terrain. This shakes out the previously untested live provider wiring.
  - Two render-wiring bugs the live build surfaced, now fixed: the HD patch edge ring blended toward 0
    instead of the coarse terrain (a baked zero-ring seam cliff) — it now blends to the coarse grid via the
    runtime's shared `gridSampler`, so the patch sits flush; and the legacy LIDAR green patches crashed on
    the HD terrain Group — now cleanly skipped when an HD bundle is active (the aerial supplies the greens).
  - +6 offline tests (194 total).
- **Renderer quality pass (A–G)** — a sweep to take the runtime-procedural course from
  "indie sim" toward a convincing ~6–7/10 (photoreal-named-course specifics remain a future
  baked-content phase). Each system is a `public/render/config.js` flag so it can be toggled:
  - **Planar water reflections** — each pond gets a `THREE.Reflector`, so the tree line and
    banks mirror in the water instead of only the flat sky (`config.waterReflect`, `water.js`).
  - **Richer turf** — multi-scale colour mottling + a mid-scale clump octave + grass-blade
    chroma + a cross-cut mow pattern, so fairways/greens read as varied turf rather than a
    flat carpet (`turf.js`).
  - **Vegetation** — warm pine-straw litter mats under the on-course trees and vivid azalea
    flower beds at the tree lines that frame each hole (`config.pineStraw`, `config.flowers`,
    `vegetation.js`).
  - **Forest framing** — a denser, taller perimeter tree wall so each hole reads as carved out
    of pines, with a touch more aerial-fog depth.
  - **Bunker rakes** — an instanced rake in each sand bunker (`config.props`, `props.js`).
  - **LIDAR green relief** (Phase 1) — real USGS 3DEP elevation drapes finer green meshes so
    putting-surface contours show (`lib/lidar.js`, `lib/elevation.js`).
  - **Foreground grass objects** — a camera-anchored patch of short, dense, distance-faded
    grass blades on the mown corridor (fairway/tee — never greens or rough, which has its own
    fescue), tinted per-instance from the turf zone underneath so the near foreground reads as
    real grass instead of a smooth surface. Blades collapse to nothing past ~22m from the
    camera, so the mid/far field stays the proven shaded turf (no sub-pixel blade smear) and the
    patch re-anchors as the ball moves down the hole (`config.foregroundGrass` + radius/cap/
    height/fade knobs, `grass.js` `buildGrass` `colorAt`/`cameraFade`, `scene.js`).

### Changed
- **Ball flight now matches the OpenFlight launch monitor** — the air phase uses OpenFlight's model
  (Ferguson, McNally & McPhee 2022 Cd/Cl polynomials, 4%/s spin decay, RK4) instead of hand-tuned
  curves, so the carry shown on the monitor is where the ball lands (within 0.1 yd on flat ground).
  Drives and 3-woods fly 12–22 ft lower and 3–11 yd shorter; irons fly higher, land steeper (7-iron
  ~40° → ~46°) and carry 2–15 yd shorter, so they roll a little less. Bounce, roll and putting are
  unchanged. `test/flight-model.test.js` pins the parity (`lib/physics.js`).
- **GTAO ambient occlusion + filmic bloom enabled** — contact AO darkens tree bases, bunker
  lips and terrain folds; a restrained bloom lifts the hottest highlights (sun glints on water,
  bright sand) without hazing the sky (`config.gtao`, `postfx.js`).
- **Crisp bunkers** — bunkers render as their own sharp-edged polygon meshes with real sand
  PBR instead of a soft painted patch (`turf.js` `makeSandMaterial`, `drape.js`).
- **Turf lush + manicured + sheen finish pass** — play surfaces retuned toward a lush
  TrackMan-style green (fairway/green/base, plus a green Augusta-second-cut rough), with bolder
  cross-cut mow stripes, low-frequency procedural sun-play for gentle 3-D form, and a
  glitter-free specular sheen (smooth single-octave normal perturbation — fbm facets alias
  without TAA — distance-gated so the near turf stays matte instead of wet-vinyl). The
  multi-scale mottling and the dry-zone colour were then calmed so undulating holes read as
  clean lush fairway rather than churned mud (`turf.js`, `scene.js` `COLORS`).

### Fixed
- **Bandon Dunes was a mix of the resort's courses** — OpenStreetMap maps the whole resort as one outline, so
  the round took a hole of each number from Bandon Dunes, Pacific Dunes or the third course by greedy chaining,
  and 9 of 18 pars were wrong. With a researched scorecard, round selection keeps only the holes that fit it and
  chains the whole round at once, so Bandon Dunes is built from its own 18 holes (single-course outlines pick
  exactly what they did before). A course already built keeps its old holes until it is rebuilt.
- **A busy Overpass mirror read as "no such course"** — a mirror out of slots for the caller's IP (common from
  shared cloud machines) answers 200 with a runtime-error remark and no elements; that now counts as a busy mirror
  and the next one is tried.
- **Water was drawn in the wrong place** — pond meshes were mirrored across the x axis (the shape flipped y and
  then turned -90°), and the planar reflections faced sideways (Reflector reads its normal from the object's
  +Z, and the turn was baked into the geometry). What looked like water was turf painted blue.
- **Frame rate with water** — every visible pond re-rendered the whole course on every pass that drew it;
  Hazeltine's hole 17 tee went from 819 ms to ~25 ms a frame (M3 Pro, 1600x900).
- **Green haze** — the countryside past the course edge was a bare turf-green sheet; it now has woodlots, the
  haze is a touch bluer at ground level and thins as the camera climbs.
- Azalea beds no longer appear north of 37° (none in Minnesota); parkland rough tufts are green, not golden
  fescue; double-sided grass blades no longer render black; a gentler colour grade (saturation 1.16 -> 1.08).
- **Packaged app: three.js addons were missing** — electron-builder drops every dependency's
  `examples` folder, which removed `three/examples/jsm` (post-processing, loaders) from the asar,
  so the packaged renderer could not load. A build hook (`build/keep-three-addons.cjs`) keeps it;
  `examples/fonts` stays out.
- **Part of a course silently lost its lidar relief** — each 3DEP tile got one 12 s attempt; a slow reply
  dropped that whole area to the smoothed ~10 m terrain (Hazeltine holes 1, 9, 10, 18). Base tiles now get
  a 40 s deadline, 3 attempts with backoff, and a warning if one still fails (`lib/lidar.js`, `lib/elevation.js`).
- **Aerial colour tint stayed flat grey** — three.js sizes texture storage once, so growing the tint canvas
  from its 1x1 placeholder overflowed every upload; the texture is now disposed and re-uploaded (`scene.js`).
- **`add-buildings.mjs` could hang forever** on a silent mirror; it now uses the shared Overpass client.
- **Courses load when the usual map servers are busy** — every built-in Overpass mirror was at
  capacity or silent, so new courses failed to load. Added the maps.mail.ru mirror (it answers,
  but slowly) and gave each request time to finish: 45 s for lookups, 100 s for the feature query
  (was 20 s / 60 s, which cut off a slow-but-working mirror and then skipped it). New
  `BIRDIE_OVERPASS_URLS` puts your own mirrors first (`lib/course.js`).
- **No more fescue growing in bunkers** — bunkers map as islands inside a rough polygon, so the
  grass scatter used to sprout tufts in the sand; the scatter now excludes bunker/water areas
  (`scene.js` `_grassSpots`).
- **Course search returns the golf course, not a building next to it** — the server appended
  " golf" to every query, so the St Andrews quick pick matched the Old Course Starter Hut on
  "Golf Place" (and Pebble Beach / Whistling Straits hit a restaurant and a street). The query is
  now sent as typed, only `leisure=golf_course` results are listed, and a golf POI leads to the
  courses around it (`lib/course.js` `searchCourses`).
- **A non-golf-course feature is never loaded as a course** — loading checks the picked feature is
  `leisure=golf_course` and otherwise refuses with a clear message; the course boundary only
  defines OB if it is course-sized and holds every tee and pin, so a 3 m hut outline can no longer
  make every shot out of bounds (`loadCourse`, `makeSurfaceLookup`).
- **Course load no longer hangs on a busy Overpass mirror** — each mirror request has a timeout,
  busy answers are retried with backoff, and when every mirror fails the player is told so
  (`lib/course.js` `overpass`).

## [0.8.0] - 2026-06-21

### Added
- **One-click Windows installer** — `npm run dist` produces an NSIS installer
  (`Open-Birdie-Setup-<version>.exe`) via electron-builder: per-user install (no admin
  prompt), Start Menu + desktop shortcuts, launch-on-finish. Ships unsigned for now
  (Windows SmartScreen → "More info → Run anyway"); a code-signing cert drops in via the
  `CSC_LINK` env var with no rework. App icon generated offline from the existing `pngjs`
  dep (`tools/make-icon.js`, `npm run make-icon`).

### Fixed
- **Course cache works in a packaged build** — the cache lived at an `__dirname`-relative
  path that is read-only inside `app.asar` once packaged, so a packaged install couldn't
  cache downloaded courses. `lib/course.js` now resolves its data dir from `BIRDIE_DATA_DIR`,
  and `main.js` points that at per-user AppData when `app.isPackaged`. Dev (`npm start`) and
  headless (`node server.js`) are unchanged. Regression test added (`test/cache-path.test.js`).

## [0.7.1] - 2026-06-15

### Fixed
- **Malformed launch-monitor packets no longer corrupt the round** — `handleShot` now
  validates/sanitizes ball data and rejects implausible speeds, so one partial/garbage
  frame can't push `NaN` into the physics and permanently break play (it used to stay
  broken until restart). (`lib/game.js`)
- **A course with no playable holes is rejected, not loaded** — `parseOsm` throws and
  `setCourse` guards before mutating, so a bad OSM course can't wedge the app on every
  state read. (`lib/course.js`, `lib/game.js`)
- **Atomic course-cache writes + corrupt-cache recovery** — cache is written via temp+rename
  (an interrupted download no longer bricks startup), corrupt cache files are quarantined
  instead of silently vanishing, and a zero-hole cached course is ignored. (`lib/course.js`)

### Changed
- **HTTP server binds to localhost by default** — the unauthenticated API is no longer
  exposed to the LAN unless you opt in with `BIRDIE_HOST=0.0.0.0`. (`server.js`)
- **`BIRDIE_SPEED_SCALE`** corrects monitors that report ball speed in m/s (which played
  ~2.2× short, silently). (`server.js`)
- Added regression tests for the malformed-packet and zero-hole cases (`test/robustness.test.js`).

## [0.7.0] - 2026-06-15

### Changed
- **Waving pin flag** — the flagstick's flag is now a subdivided cloth rippled in the
  vertex shader (amplitude grows toward the free edge) instead of a rigid faceted cone —
  the shot's focal point now moves with the wind like the grass/trees/water
  (`public/render/scene.js`).
- **Calibrated color grade** — dropped the global blue shadow lift (it tinted turf shadows
  cyan and fought the grass palette) for a warm, slightly-desaturated shadow tone
  (`public/render/postfx.js`).
- **Foliage volume shading** — tree canopies now have a height gradient (dark, cool core
  and underside → bright, warm sunlit top) instead of flat uniform lighting, the biggest
  "video-game tree" fix (`public/render/tree-cards.js`).

### Added
- **Water shoreline foam** — a bright wet/shallows band hugs the waterline where terrain
  sits just under the surface. A one-draw terrain depth pre-pass (`public/render/water-depth.js`)
  feeds the water shader, which compares scene vs water eye-depth and whitens the shallow
  band (animated for a living edge). `config.waterFoam` (`public/render/water.js`, `scene.js`).
- **Distant horizon tree-line** — a jittered tree band around the course perimeter so the
  far horizon reads as a hazy distant forest edge (aerial fog supplies the atmospheric
  falloff) instead of bare turf meeting sky (`public/render/scene.js`, `config.horizonTrees`).

## [0.6.0] - 2026-06-15

### Fixed
- **GPU memory leaks on hole reload** — `loadCourse` now disposes `alphaMap`/`normalMap`/
  `roughnessMap`, the turf's shader-injected textures, and each foliage `customDepthMaterial`
  (previously only `.map` was freed, leaking foliage/turf textures every reload).
- **Per-frame trail material leak** — the shot tracer's `LineBasicMaterial` was reallocated
  every frame (~840 leaked objects/shot); it's now created once and reused.
- Stale per-course wind callbacks are reset on reload; hoisted a per-blade allocation out of
  the fescue build loop.

### Added
- **Deciduous tree variety** — added a broadleaf species (CC0 Jacaranda cluster atlas)
  with a rounded, feathery card canopy, mixed ~30% into the conifer stand for an
  Augusta-style mixed tree line. The tree builder is now species-parameterized
  (`public/render/tree-cards.js`).
- **Tree grounding** — soft contact-shadow decal blobs under each tree so they sit on
  the turf instead of looking pasted on. One instanced, unlit, depth-write-off,
  non-shadowing draped quad per tree (`public/render/grounding.js`, `config.grounding`).
  Chosen over GTAO, which can't run here (its normal pre-pass recompiles our custom
  `onBeforeCompile` materials and fails to compile).

## [0.5.0] - 2026-06-15

### Changed
- **Less uniform turf** — large-scale tonal variation (~50–120m patches) on the grass
  so fairway/rough reads as natural turf rather than a flat green carpet
  (`public/render/turf.js`).
- **Lush card-foliage conifers** — replaced the decimated film-model trees (which
  rendered as bare sticks — their 6.7M geometric needles collapse when decimated to an
  instanceable budget) with procedurally-built foliage cards: a tapered bark trunk plus
  a conical canopy of cross-fan cards textured with the fir's own needle-sprig atlas
  (`public/render/tree-cards.js`). Lush, photoreal, and ~800 tris/tree (vs ~80k),
  dropping the 17MB `conifer.glb` for three ~0.3–0.8MB textures.
- **Denser fescue** — rough grass now scatters in tight, bushy clumps (center-biased
  discs trimmed at the rough edge) instead of an even thin spread, with more blades
  per tuft and taller blades. Reads as real patchy fescue framing the holes rather
  than sparse isolated spikes (`public/render/scene.js`, `grass.js`, `config.js`).

## [0.4.0] - 2026-06-14

### Added
- **Animated water** — course water hazards now ripple and reflect the sky instead
  of sitting as a flat blue plane. An analytic wave field (golden-angle directions,
  non-harmonic frequencies) perturbs the surface normal in-shader to shimmer the HDRI
  reflection, with a Fresnel deep/shallow gradient and a sun-specular term — no texture
  asset, integrates with fog + post-FX (`public/render/water.js`). Gated by
  `config.water` (falls back to the static plane when off).

## [0.3.0] - 2026-06-14

Turf and atmosphere polish on top of the 0.2.0 renderer overhaul.

### Added
- **Bright sand bunkers** — tiled CC0 coast-sand texture (Poly Haven), brightened
  in-shader and mixed in on a dedicated bunker mask so bunkers read as light sand
  rather than flat tan (`public/render/turf.js`, `scene.js`).
- **Fescue / rough grass** — instanced geometry blades (green base → golden tip) with
  vertex-shader wind, clumped into tufts and scattered on the rough; the wispy long
  grass that frames a hole (`public/render/grass.js`).
- **Cinematic color grade** — a display-space grade pass after tone-mapping: gentle
  contrast + saturation, warm-highlight / cool-shadow split-tone, and a soft vignette
  (`public/render/postfx.js`).

### Notes
- Fescue lands as a foundation; density/LOD tuning is a later pass.
- Provenance for the new turf grass + sand textures added to `ASSETS.md`.

## [0.2.0] - 2026-06-14

Photoreal renderer overhaul — the course now reads as a real golf course under a
real sky instead of a flat low-poly scene.

### Added
- **Real sky** — bundled CC0 puresky HDRI for image-based lighting + a believable
  blue sky with clouds (`public/render/env.js`, `atmosphere.js`). Single sun source
  of truth drives the light + shadows.
- **Photoreal trees** — instanced, decimated CC0 pine model (Poly Haven fir,
  ~80k tris) with vertex-shader wind and alpha-cutout canopy shadows, replacing the
  low-poly icosahedron crowns (`public/render/trees.js`).
- **Real turf** — tiled CC0 PBR grass (albedo blade detail + normal + roughness) and
  shader-based mowing stripes gated to mown surfaces (`public/render/turf.js`).
- **Renderer config** — `public/render/config.js` feature flags + quality knobs
  (HDRI, fog, trees, turf, wind, tree cap/scale, GTAO scaffold).
- Node unit tests for the renderer's pure helpers (`test/`).

### Changed
- Replaced the procedural Preetham sky + band-aid exposure with HDRI-based lighting +
  aerial-perspective fog.
- Bundled CC0 art assets in `public/assets/` (offline) with provenance in `ASSETS.md`.

### Notes
- Ambient occlusion (GTAO) is scaffolded but disabled (`config.gtao`) pending a
  cleaner integration with the custom turf shader.
- See `docs/superpowers/specs/` and `docs/superpowers/plans/` for the design + tier plans.
