# Rivals

One player, twelve computer-controlled characters, level 1 to level 12. Beat one to meet the
next. Main menu: RIVALS (or 1 PLAYER: PLAY THE RIVALS in the VERSUS lobby). The solo modes
against par are where they were (SOLO, PRACTICE).

**Nobody has played this on a real bay yet.** Everything below is built and tested in code;
how it feels with a club in the hand is not known. **Every skill number is an estimate**
from general golf knowledge, tuned by playing the rivals against each other in tests. None
of it is measured data.

Every edit to a file the rivals share with the rest of the game is marked `v5:rival`.

| File | What |
| --- | --- |
| `lib/rivals.js` | the roster: who they are, how they swing, how they think, what they spend, where they play |
| `lib/rival-lines.js` | what they say: 456 lines, one clean set |
| `lib/rival-swing.js` | the swing model: a bag, a swing as launch numbers, a putt, a seeded random source |
| `lib/rival-plan.js` | the planner: plans weighed by imagined swings through the game's own shot code |
| `lib/rival-driver.js` | a rival's turn: wait, think (in slices, with a budget), line up, swing |
| `lib/rival-talk.js` | which line and which face for which event; the rate limit; no repeats |
| `lib/rival-store.js` | the ladder, per player: `<dataDir>/rivals.json` |
| `lib/rival-mode.js` | the server's side: a mode of the registry (`/api/rival`, the `rival` event) |
| `lib/handicap.js` | swing help, the part of a handicap that changes a ball (`docs/modes.md` "Handicaps") |
| `public/arcade/rival.js`, `rival-core.js`, `rival.css` | the RIVALS ladder and the rival box (`RivalUI extends PartyUI`: it is the page's match UI) |
| `public/arcade/rivals/<id>/<expression>.webp`, `.../voice/<line id>.mp3` | portraits and recorded lines, when they exist |
| `test/rival-*.test.js`, `test/rival-*.test.mjs`, `test/handicap.test.js`, `test/helpers/rival-bay.js`, `rival-ladder.js`, `rival-tune.js` | the tests (`test/rival-tune.test.js`: how well each level plays, below) |
| `tools/arcade-dev/rival-tune/` | the measuring tool: every level on the real stages, in both ground models, and in whole matches against a modelled club golfer ("How well they play") |

## The principles, and how each is met

1. **It plays the same game.** A match against a rival is a match of the match engine
   (`lib/match.js`) with a rival in a seat (`players[].rival`). On its turn the driver calls
   the server's own shot intake, `playShot(ballData, club, null, 'bot')`, with launch
   numbers (ball speed, launch angle, direction, spin, spin axis) in the shape a launch
   monitor sends. From there it is the path every shot takes: `match.beforeShot`, the
   arcade's modifiers (the ball it armed, a trick on it, the putting assist, tap-ins),
   `Game.handleShot`, the physics, wind and gust, trees, gadgets, water and out of bounds,
   the arcade grade, `match.afterShot`. The shot carries `source: 'bot'`. Nothing writes a
   result; there is no code path that could.
2. **Skill is a swing model.** `lib/rival-swing.js`: a bag scaled from the rival's driver
   ball speed, and for every swing a scatter of ball speed, launch direction, spin axis and
   launch angle, plus a chance of a real mishit (a top: fast enough, no height, no spin; a
   fat one; a shank well offline). Putts have their own start-line and pace scatter. The
   errors come from a seeded source, so a match repeats exactly under a fixed seed.
3. **It thinks before it swings.** `lib/rival-plan.js`, below.
4. **It reads the match.** Behind on the hole it takes the carry on, ahead it lays up (what
   a result is worth is the chance of winning the hole, which does that by itself); on top
   of that the state of the match moves its taste for a gamble (`plan.read`). It spends
   power-up balls by a policy of its own and casts tricks on the player.
5. **It only knows what a player could know.** It plans in the steady wind (`gustMph: 0` on
   the shadow it imagines on), never the gust its shot will meet. A Gust trick's side is
   not known to it: half its imagined swings get it from the left, half from the right.
   A Fog trick (no yardages) widens its distance scatter. It reads positions, strokes and
   the score from the match's own public state.
6. **(MATCH ME was dropped** for the ladder of twelve: the owner's decision.)
7. **It is good company.** A roster of twelve with a face, a style and a voice in text.
   Its turn is short and readable, and can be skipped. A real swing during its turn is not
   counted, and the screen says so.
8. **It never touches the player's records.** Below, "Records".
9. **It must not stall the bay.** Planning runs in slices of about 12 ms between which the
   server answers everything else, with a hard budget of 1.5 s: when it runs out the best
   plan so far is played. A planning error falls back to a plain safe shot (the club for
   the distance, straight at the flag). A swing that is not played (the page went to its
   menus) is tried again after a pause.

## The roster

Bosses (levels 4, 8, 12) play a best of five, the others a best of three. `reach` is a
level-ground driver, carry and roll. A rival putts at the real cup (below, "A putt"): `holed`
is the share of first putts holed from 10, 20 and 40 ft on the greens of the twelve stages
(tools/arcade-dev/rival-tune, default ground model, the 3 ft tap-in; about 140 putts a
cell, so a few points either way is noise).

| Level | Name | Title | Driver ball speed (mph) | Reach (yd) | Direction scatter | Speed scatter | Mishits | Putt: line / pace | Holed from 10 / 20 / 40 ft | Match | First win (coins) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Buzz Tanner | THE LOUDMOUTH | 92 | 129 | 7.8° | 9.5 % | 38 % | 6.5° / 13 % | 30 / 15 / 5 % | best of 3 | 200 |
| 2 | Mo Bucket | THE RANGE RAT | 110 | 173 | 5.6° | 6.8 % | 16 % | 6.4° / 13 % | 36 / 16 / 2 % | best of 3 | 250 |
| 3 | Tilly Sparks | THE STREAMER | 118 | 192 | 5.0° | 5.8 % | 12 % | 5.0° / 10 % | 40 / 17 / 13 % | best of 3 | 300 |
| 4 (boss) | Big Rig Rosko | THE LONG BOMBER | 156 | 282 | 5.0° | 5.5 % | 8 % | 4.2° / 9 % | 50 / 18 / 11 % | best of 5 | 700 |
| 5 | Prudence Pinn | THE METRONOME | 120 | 198 | 2.1° | 3.5 % | 3 % | 3.6° / 8.5 % | 58 / 28 / 10 % | best of 3 | 400 |
| 6 | Dice Maddox | THE GAMBLER | 142 | 251 | 3.25° | 3.7 % | 4.5 % | 3.2° / 8 % | 57 / 30 / 18 % | best of 3 | 450 |
| 7 | Captain Gale Hargreaves | THE WEATHERVANE | 146 | 260 | 2.5° | 3.7 % | 3 % | 2.3° / 6 % | 76 / 43 / 24 % | best of 3 | 500 |
| 8 (boss) | Sly Finnegan | THE HUSTLER | 152 | 273 | 2.15° | 3.0 % | 2.2 % | 1.7° / 5 % | 90 / 51 / 25 % | best of 5 | 1100 |
| 9 | Lin Baize | THE GREEN READER | 150 | 269 | 2.25° | 2.8 % | 2.8 % | 0.8° / 3.5 % | 100 / 87 / 50 % | best of 3 | 600 |
| 10 | Magnus Pike | THE COLLECTOR | 160 | 290 | 2.0° | 2.2 % | 1.5 % | 1.5° / 5 % | 88 / 62 / 17 % | best of 3 | 650 |
| 11 | CADDIE-9 | THE MACHINE | 166 | 302 | 1.45° | 1.8 % | 0.8 % | 1.35° / 4.5 % | 94 / 64 / 32 % | best of 3 | 700 |
| 12 (boss) | Isolde Winter | THE CHAMPION | 174 | 318 | 1.2° | 1.5 % | 0.3 % | 1.25° / 4.5 % | 93 / 66 / 28 % | best of 5 | 1500 |

The direction scatter is of the swing as a launch monitor would read it. The bay's own
dispersion assist (60 % by default) straightens a rival's ball as it does a player's.

Style is in the numbers the planner and the swing use, not in a description:

| Level | Name | Aims weighed | Imagined swings a plan | Knows itself | Allows for wind | Sees trouble ahead | Lays up | Shortcuts | Taste for a gamble | Reads the match | Off the tee | Power-up balls | Likes | Tricks |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Buzz Tanner | 1 | 3 | 0.3 | 0 | 0 | no | never | 0.2 | 0 | always driver | at once | rocket, fireball, titan (only these) | never |
| 2 | Mo Bucket | 1 | 4 | 0.4 | 0 | 0.1 | no | never | 0 | 0 | always driver | spread out | titan, rocket (only these) | never |
| 3 | Tilly Sparks | 3 | 6 | 0.5 | 0.3 | 0.3 | no | likes them | 0.5 | 0.2 | always driver | at once | moonball, rocket, bouncy, fireball (only these) | early: fog |
| 4 | Big Rig Rosko | 3 | 8 | 0.5 | 0.4 | 0.3 | no | weighs them | 0.3 | 0.2 | always driver | spread out | rocket, fireball, titan, ghost (only these) | never |
| 5 | Prudence Pinn | 5 | 12 | 0.95 | 0.6 | 0.9 | yes | never | -0.8 | 0.4 | the club that fits | spread out | sticky, laser, feather | never |
| 6 | Dice Maddox | 7 | 12 | 0.7 | 0.6 | 0.4 | no | likes them | 0.9 | 0.5 | always driver | at once | skipper, ghost, rocket, bouncy (only these) | when it matters: gust |
| 7 | Captain Gale Hargreaves | 9 | 14 | 0.85 | 1 | 0.7 | yes | weighs them | 0 | 0.6 | fits | spread out | windcutter, sticky, homing | when it matters: gust |
| 8 | Sly Finnegan | 9 | 14 | 0.9 | 0.8 | 0.8 | yes | weighs them | 0.1 | 0.9 | fits | spread out | magnet, sticky, laser | early: tiny-cup, gust, fog |
| 9 | Lin Baize | 9 | 14 | 0.9 | 0.8 | 0.8 | yes | weighs them | -0.2 | 0.7 | fits | on a swing that decides a hole | magnet, sticky, yoyo | when it matters: tiny-cup |
| 10 | Magnus Pike | 11 | 16 | 0.95 | 0.9 | 0.9 | yes | weighs them | -0.1 | 0.8 | fits | kept for the last hole | homing, magnet, rocket, sticky, laser | when it matters: tiny-cup, gust |
| 11 | CADDIE-9 | 13 | 18 | 1 | 1 | 1 | yes | weighs them | 0 | 1 | fits | spread out | homing, sticky, windcutter, magnet | when it matters: tiny-cup |
| 12 | Isolde Winter | 15 | 18 | 1 | 1 | 1 | yes | weighs them | 0 | 1 | fits | on a swing that decides a hole | homing, magnet, sticky, rocket, windcutter | when it matters: tiny-cup, gust |

What a player sees of that: the bomber's ball goes out of sight and often into trouble; the
plodder aims away from the flag, round the water, where the gambler aims straight over it;
the weathervane aims off into a crosswind where the range rat aims at the pin; the green
reader hardly misses a putt; the collector plays plain balls until the hole that can end
the match and then arms one on every swing; the hustler's trick is on you before your
first tee shot. The tests measure it (`test/rival-plan.test.js` "styles", `test/rival-driver.test.js`
"each spends its power-ups its own way").

### How strong they are against each other

Thirty best-of-three matches a rung, rivals only, on five stages of the tour, after the
retune of "How well they play" (seed 4000, `tools/arcade-dev/rival-tune/ladder-table.js`; not
a test; the numbers move with any change to the planner, the swing model or the stages):

| Rung | Won by the higher level |
| --- | --- |
| 2 over 1 | 28 of 30 |
| 3 over 2 | 25 of 30 |
| 4 over 3 | 26 of 30 |
| 5 over 4 | 22 of 30 |
| 6 over 5 | 17 of 30 |
| 7 over 6 | 27 of 30 |
| 8 over 7 | 24 of 30 |
| 9 over 8 | 14 of 30 |
| 10 over 9 | 14 of 30 |
| 11 over 10 | 15 of 30 |
| 12 over 11 | 19 of 30 |

231 of the 330 in all. The top of the ladder (8 to 11) is close to even among the rivals
themselves: a rival now putts at the real cup, and putting under the assist had been most
of the difference between them. Against a player they still come in order ("How well they
play").

The suite plays ten matches a rung with fixed seeds (`test/rival-ladder-*.test.js`): the
higher level won 75 of the 110 (8 over 7 lost its ten 4-6, 10 over 9 halved them). Level 1
against a scripted beginner (about 100 mph of ball speed, tops every second ball, no planning
at all, power-ups off; its putting on the real cup's scale, 7 degrees and 15 %): 23 wins in
40. Levels well apart: 16 of 16.

What the ladder tests assert (`test/helpers/rival-ladder.js`), and why no more: ten matches
cannot show a six-in-ten edge for one rung, so each rung is held only to "every match
finishes, and the lower level wins no more than two more than the higher"; the rungs of a
file together must go to the higher level at least 55 times in a hundred, with more holes;
levels four or more apart (12 over 5, 8 over 3, 4 over 1, 10 over 6: four matches each) must
go to the higher one at least three times in four, fourteen of the sixteen in all; level 1 against the scripted beginner must win 14 to 26 of
40. Every seed is fixed, so a run repeats exactly; a change to the planner or the swing
model moves the numbers and may need the tuning table above measured again. The six ladder
files are the slow part of the suite: about 390 s of work in all (the longest file about
100 s on its own), split so they run side by side.

These are rivals against rivals. Against a modelled club golfer, below.

### How well they play

The complaint that started this: "even the third level is hitting sometimes amazing
shots". Measured with `tools/arcade-dev/rival-tune` (`node run.js sit 1 [--spin]`, `node
run.js match 24 [--spin]`, `node ladder-table.js 30`, `node putt-probe.js`), which plays
every level through the driver's own path (`situation`, `planSync`, `swingFor`,
`Game.handleShot` with the arcade's modifiers) on the twelve stages, and whole matches on
the bay of `test/helpers/rival-bay.js` against a modelled club golfer of about 15 handicap
(`HUMAN15` in `harness.js`: 138 mph of ball speed, 4.2 degrees of direction scatter, a mishit
in twelve, the planner of a sensible player, the match's ASSISTED putting, no HELP, the
same power-up loadout). The model is a guess at a club golfer, not a measured one.

An **amazing shot** is an approach from over 100 yd that finishes inside 8 ft, a ball holed
from off the green, a putt from over 25 ft holed, or a drive past the level's own
90th-percentile carry that finds the fairway. Numbers below are per 18 holes of the rival's
own matches (24 matches a level), with the 3 ft tap-in and the hard surfaces in the tree.

What made them at levels 1 to 4: (1) the power-up balls: any ball that fitted a shot was
weighed, a rival's favourites only went first, so level 1 armed a Homing or Sticky into most
greens and a Magnet on most long putts (in 24 matches: 19 Magnets, 17 Homings, 15
Stickies); (2) the putting assist's window, the same at every length, so a weak rival holed
a 40-footer about as often as a 10-footer. Swing scatter and mishits were not the cause:
their approaches were already ordinary.

| Level | Amazing / 18 holes, before → after (default ground) | the same, spin ground | Club golfer wins, before → after (default; spin after) | First putts holed 10 / 20 / 40 ft, before (assist) → after (real cup) |
| --- | --- | --- | --- | --- |
| 1 | 2.5 → 0.7 | 2.5 → 1.4 | 92 → 96 % (100 %) | 28/16/10 → 30/15/5 % |
| 2 | 2.4 → 1.2 | 3.4 → 2.2 | 83 → 83 % (88 %) | 44/25/22 → 36/16/2 % |
| 3 | 3.8 → 1.2 | 4.8 → 2.9 | 75 → 83 % (83 %) | 46/26/26 → 40/17/13 % |
| 4 | 2.2 → 1.2 | 3.5 → 1.5 | 50 → 62 % (71 %) | 60/42/27 → 50/18/11 % |
| 5 | 4.7 → 4.4 | 4.5 → 4.7 | 54 → 46 % (54 %) | 60/43/41 → 58/28/10 % |
| 6 | 4.9 → 2.6 | 5.0 → 1.2 | 42 → 62 % (46 %) | 65/46/51 → 57/30/18 % |
| 7 | 3.9 → 3.9 | 5.0 → 4.4 | 21 → 21 % (21 %) | 74/62/50 → 76/43/24 % |
| 8 | 5.0 → 4.4 | 9.3 → 5.8 | 12 → 12 % (8 %) | 81/65/56 → 90/51/25 % |
| 9 | 12.9 → 8.2 | 11.4 → 7.2 | 0 → 12 % (12 %) | 100/100/98 → 100/87/50 % |
| 10 | 7.5 → 3.2 | 8.5 → 5.2 | 4 → 21 % (0 %) | 89/88/81 → 88/62/17 % |
| 11 | 5.9 → 5.0 | 7.8 → 6.8 | 21 → 12 % (8 %) | 95/90/88 → 94/64/32 % |
| 12 | 8.8 → 6.8 | 9.4 → 7.0 | 0 → 4 % (0 %) | 95/97/92 → 93/66/28 % |

A match is about 2.4 holes, so at level 3 an amazing shot now comes about once in six
matches (about once in three on the spin ground, where Tilly's longest drives count); at
levels 5 to 8 about once in two matches; at 9 to 12 in most. The club golfer's own rate is
4 to 7 per 18, nearly all long putts: the assist's window is his. The two ground models
give the same putting; on the spin ground a short chip holes more often for the best
(level 12 holed 46 % of its chips from 10 yd, 17 % on the default ground) and the rest
moves by a few points either way.

The rest of the game, per level 1 to 12 (default ground, about 80 tee shots and 100 shots a
distance; `run.js sit` prints the whole table): short grass off the tee 43, 56, 59, 49, 76,
51, 63, 66, 59, 68, 74, 68 %; trouble off the tee 28, 25, 19, 15, 6, 9, 3, 1, 4, 1, 1, 1 %;
greens from 150 yd 21, 40, 50, 68, 84, 81, 83, 90, 87, 88, 97, 97 %; the median leave of a
chip from 20 yd 14.5, 9.6, 9.6, 9.3, 4.9, 7.8, 6.9, 6.4, 5.2, 4.4, 3.6, 3.7 ft; three-putts
from 40 ft 61, 51, 36, 28, 26, 19, 3, 2, 0, 1, 1, 1 %.

`test/rival-tune.test.js` holds this with fixed seeds (about 10 s of work): the first four
play no precision ball; at the real cup the first four hole no more than one 40-footer in
ten and leave four in ten of them more than 6 ft away, the last four hole 40 % from 20 ft
and 15 % from 40, and putting rises level by level (the green reader best of all); the
first four chip it out to 6 ft or more and almost never hole one; from 100 and 150 yd the
first three finish inside 8 ft no more than one time in ten, and each of levels 1 to 4 and
12 finds more greens than the one below it.

## The swing model

- **The bag.** The game's own typical bag (`lib/game.js` `CLUB_FULL`, a 152 mph driver)
  scaled to the rival's driver: slower through every club, launched a little higher, with
  a little less spin. A partial swing is a club at a share of its full speed.
- **One swing** (`swing()`): ball speed x (1 + speedSd x z), direction dirSd x z, spin axis
  axisSd x z, launch angle + vlaSd x z, with z drawn from a standard normal. With chance
  `mishit` it is a mishit instead: 40 % tops (50 to 80 % of the speed, launched at 1 to 5
  degrees, hardly any spin), 40 % fat (40 to 80 % of the speed), 20 % shanks (16 to 30
  degrees offline). A partial swing from close in mishits half as often and scatters its
  speed half as much again.
- **A putt** (`putt()`): the game's own read of the putt (`lib/putt-assist.js` `solvePutt`)
  for the pace, with the rival's pace scatter (wider on a long putt) and start-line
  scatter. **A rival putts at the real cup** (`lib/rivals.js` `RIVAL_PUTTING = 'off'`, read
  by `lib/match.js` `beforeShot` for a rival's seat and by `lib/rival-driver.js`), whatever
  putting level the match gives its players: it aims along the read and the real cup
  decides. The putting assist is there because a launch monitor reads a putt badly; a
  rival's putt is clean numbers. Under the assist (its window is 2.5 degrees of line and
  -15 % to +40 % of pace at every length) every rival holed a 40-footer about as often as a
  10-footer: level 3 one in four from 40 ft, level 12 nineteen in twenty. (Code that still
  hands a rival the assist, a test's `env`, gets the old behaviour: the stroke struck 8 %
  firm and judged by the window.) The tap-in distance applies to a rival as to anybody.

## The planner

For each shot (`plan(sit)`, a generator, so its caller can run it in slices):

1. **Every club, full, straight at the flag**, one nominal ball each on the real ground:
   what reaches, what is short, what is wet.
2. **The shots worth a look.** The club that reaches, at the power that finishes at the
   flag (found by bisection on the real ground), and the same club full when that is not
   far past; for those who weigh more, the next club up, eased off. Out of reach: the long
   clubs. For those who lay up: a club that leaves a wedge, and one that goes most of the
   way. A rival whose style says "always driver" takes the driver off a par 4 or 5.
3. **Every shot at every aim.** Aims are steps either side of the flag (4, 8, 13, 19, 26,
   35, 46 degrees; a rival weighs the first few of them, level 1 none), plus the hole's own
   routing line (the way round) for those who see trouble, or for anybody once the
   straight ball is wet, plus an aim at each gadget that sends a ball on (a ring, a pad, a
   strip, a warp, a cannon) for those who look at shortcuts. Each is sifted on its nominal
   ball, the better half again on two off-centre balls.
4. **The full look.** The plans that are kept are each imagined `samples` times with the
   rival's scatter, the same imagined swings for every plan so they are compared on equal
   luck. An imagined swing is `Game.handleShot` on a shadow of the game
   (`Object.create(game)` with its own ball, strokes and score): the same code as the real
   shot, penalty drops and tap-ins included, and nothing of the round touched.
5. **A power-up ball**, when its policy lets it spend one: up to two balls that fit the
   shot (a boost when it cannot reach, a Sticky or a Homing into a green, a Windcutter in a
   wind, a Skipper over water, a Magnet on a putt that matters), each given the full look;
   one is armed when it beats the plain ball by the policy's margin. A rival whose roster
   says `balls.only` (levels 1, 2, 3, 4 and 6) weighs its own favourites and nothing else,
   a Magnet on a putt included; the favourites of the first four are distance and show balls
   only, never a precision ball (Homing, Magnet, Sticky, Laser, Yo-Yo, Feather). Before this
   a weak rival weighed every ball that fitted the shot (its favourites only went first), so
   level 1 armed a Homing or a Sticky into most greens and a Magnet on most long putts.
6. **The rescue drop**, when the game offers one: taken when the lie is dead (it is free),
   or when a stroke for a clear lie is worth more than anything it can hit.

**What a result is worth** (`objectiveFor`), by the game being played:

| Game | Worth of an imagined result |
| --- | --- |
| a hole of a head-to-head, skins | the chance of winning the hole: a smooth step on (the other player's expected score, minus this ball's). The other's score is known when they are in; otherwise it is estimated. A tie counts half. Because the step is steep where the scores are close and flat far from it, the rival gambles when only the green will do and plays safe when anything dry wins |
| an elimination hole | the same against the WORST of the others: it only has to not be last |
| a stroke race | every stroke the same: expected strokes, no step |
| sudden death, closest to the pin | the chance of being nearer than the best ball in so far; first to hit: against a typical ball still to come. A ball in the water or out of bounds loses to any ball on land; when the others are all lost, any ball on land wins |
| a hole where a hazard loses it | a wet ball is worth nothing |

Bullseye and the Trick Shot Duel have no seat for a rival yet, so they have no entry here.

**"This ball's expected score"** after the first stroke is the strokes so far plus an
estimate of what is left from where it stopped (`strokesToGo`): from the rival's own
numbers and this game's rules (a decent putt drops, a ball inside the tap-in distance is
holed for one more), the lie, and whether the distance is in its reach. On top of it, for
rivals who see trouble, the water or out of bounds on the straight line from the resting
spot to the flag (`troubleAt`): a carry it does not have, or the chance of coming up short
of one it does.

**Weak rivals plan worse as well as swing worse**: fewer aims, fewer imagined swings (a
noisier judgement), a flattering idea of their own scatter (`self`: level 1 imagines its
swings at 30 % of its real scatter, so it rates a driver at an island green highly and is
wet half the time), no allowance for the wind, no eye for trouble beyond the ball.

**A taste for a gamble** (`risk`, plus what the match adds for those who read it): a
plan's worth is the mean of its imagined results plus `risk` x 0.3 x their spread. The
gambler prefers the plan whose results are spread wide, the plodder the narrow one.

Measured here: a full search by the level-12 rival off the tee of the heaviest stages is
150 to 250 imagined swings and takes 0.2 to 0.6 s on the sim PC's desktop CPU with nothing
else running; an imagined swing is 1 to 2 ms.

## A rival's turn

`lib/rival-driver.js`, started by `poke()` after any change of the match:

1. **Wait.** The shot before it keeps the screen: its flight and roll as the page plays
   them, plus the moment the result stays up. The page says when its screen is free
   (`POST /api/rival/free`, sent when the match UI has moved on to the rival's ball), so a
   slow-motion finish or an instant replay is not cut off; without a page the estimate
   alone is used, and the wait never runs past its limit (the estimate plus 12 s). The page
   frees it when its small turn banner has gone; the wait then ends 0.35 s later (`freeMs`).
2. **Think.** The plan, in slices (at least 0.6 s). The box says THINKING.
3. **Line up** (4 s; v6.2: was 3.4 s, the figure's run into its swing is played in it). The aim is put on the game (`setAimOffset`: the page draws the aim
   line where the rival is aiming), the ball it chose is armed through the match's own
   `arm`, a trick is cast if this is the moment, and the box says what it is doing: LINING
   UP · 7 IRON · AIMING 6° LEFT · STICKY BALL.
4. **Swing.** One ball, with the rival's real scatter, down `playShot`. Then the shot plays
   with the normal cameras, callouts and shot card.

SPACE, ENTER or the box's SKIP button ends the beat that is running (`POST /api/rival/skip`):
the waits, never the swing. A change to the match meanwhile (an undo, a restart, a
concession) cancels the turn and it starts over from what the match says.

**A real swing during the rival's turn** is dropped by `playShot` before anything is
played, counted or spent, the bag records nothing, and the page is told (`swing-ignored
{ by: 'rival' }`, and the box says YOUR SWING DID NOT COUNT · RIVAL'S TURN). A rival's swing
that arrives when it is not up is dropped the same way.

No sound was added for the rival's turn: the shot's own sounds, callouts and announcer
lines play as for any shot. The announcer speaks of the rival as of a player (its name is
on screen; no announcer line was invented for it).

## Levels and progress

The RIVALS screen: twelve cards. One not reached yet shows its level and LOCKED, a
silhouette badge, no name; a boss says BOSS. Beating a rival opens the next; any that is
open can be played again. PLAYING AS changes the player (each has a ladder of their own),
HELP is that player's handicap, TRASH TALK is ON or OFF.

- **A match against a rival** is the rival's own: a best of three (first to two holes), a
  best of five for a boss (first to three), on the rival's own stages, its home stage first
  (`match.stages` in the roster; a stage that is not built is skipped). Ties are settled by
  sudden death, power-ups are a loadout, putting is ASSISTED. It is a friendly: no stakes.
- **Stars**, for a win, the best result kept:
  - one: beat the rival;
  - two: beat them by two holes or more;
  - three: beat them by two or more without losing a hole, with HELP off.
- **Coins**: the first win over a rival pays its coins (200 at level 1 to 1,500 for the
  last boss) to the player's profile and the bay's wallet. Later wins pay nothing.
- **Kept per player and rival**: beaten or not, wins, losses, the best margin in holes, the
  stars, who won last (the rival opens a rematch with it). `<dataDir>/rivals.json`. A swing
  that decided a match and is taken back (UNDO) takes the ladder's entry and the coins back
  with it. A player removed from the roster takes their ladder with them.

## Records

A rival has no profile and is in no record:

- it is never in the match ledger (`matchProfile` hands a rival a throwaway profile), a
  match with a rival in a seat moves no trophies, no rank, no wins or losses and opens no
  chest (`rewards: { ..., rival: true }`, `settleMatch` returns early);
- its shots are graded (the callout, the match's own points) but bank nothing in the bay's
  wallet: no coins, no xp, no streak, no challenge progress, no ball earned;
- its shots are not in the bag, not the LAST SHOT that can be saved, not in the HIGHLIGHTS
  reel;
- it has no solo best and is on no Bullseye board (it cannot play those).

The one record it appears in is the ladder, and that is the player's.

## The rival box

It is small on purpose: the play screen is already full, and the owner's note on the first
version was that the picture covered the screen.

- **While the rival only watches (the player's turn)** the box is the face alone, about 108 px
  square at 1080p, at the left edge directly above whatever stands highest in the HUD's left
  column (the shot card, or the drop prompt when it is up). Its name and level are on the
  scoreboard. The position is measured each time it is drawn (`_placeBox`), against the box's
  own frame, which is drawn scaled to the window.
- **On the rival's own turn** the plate opens (name, level, THINKING or LINING UP and the plan,
  SKIP) and takes the bottom-left corner, which is free then: see "The figure at the ball".
- **A line** is a bubble BESIDE the face, never above it (26 px type at 1080p, at most a
  quarter of the screen wide), so the box stays one low strip.
- Over the match's full-bleed screens (the stage card, a hole's result, the winner) the plate
  sits in the bottom-left corner.

Sizes are in the match UI's own unit (a hundredth of the screen's width, or 1.78 hundredths
of its height, whichever is less), so the box is the same share of a 16:9 projector and of
a wider one.

How it behaves (`public/arcade/rival-core.js`, a state machine with no DOM in it):

- A reaction the server sends with a shot is **held until that ball has stopped**: the box
  never gives a result away.
- A reaction is **one short, one-shot animation** (0.5 to 0.9 s) and a face held for 2.6 s;
  the line stays 6.5 s and is taken down once.
- After that **nothing in the box changes** until the next shot or turn: no idle loop,
  nothing that moves while a player is over the ball.
- With the system's reduced-motion setting the animations are off.

**Portraits.** `public/arcade/rivals/<id>/<expression>.webp` for `idle`, `smug`, `laugh`,
`shock`, `sulk`, `focus` (square, 512 x 512, transparent). The server lists the files that
exist (`GET /api/rival` `assets.portraits`), the page asks only for those, and an
expression with no file falls back to `idle`, a rival with none to a coloured badge with
its initial and a word for the expression.

## The figure at the ball

A rival that has a model is DRAWN on its turn: a 3D figure stands over its ball, takes its
address, swings, and holds its finish while the ball flies (`public/render/golfer.js`,
`scene.showGolfer`, `rivalGolfer` in `public/app.js`). The player is never drawn.

- **The model** is one file a character, `public/arcade/rivals/<id>/golfer.glb`: a skinned
  mesh with a humanoid skeleton and ONE clip, a full golf swing that starts at address. The
  server lists who has one (`GET /api/rival` `assets.golfer`); a rival without one plays
  its turn as before, with nothing drawn.
- **Nothing about the clip is assumed.** When it loads it is measured: where the hands are at
  address, the top of the backswing, the way the hands travel through the ball (the target
  line, so the figure can face any aim), which way the body faces (the ball lies that way).
- **The club is built by the game** (driver, iron or putter) and held in the lead hand, pointed
  so its head sits behind the ball at address. IMPACT is the instant its head is nearest the
  ball; because the clip was made without a club its hands come through high, so for 0.14 s
  either side of impact the club is tipped down to pass through the ball. The trail hand is
  put on the grip each frame (two-bone IK).
- **The club soles behind the ball** (v6.2): it is made exactly long enough, from its butt
  above the hands to a point 3 to 4 cm behind the ball at the head's own height (it used to
  be 10 cm short: the head hovered about 8 cm over the turf at address, and was stretched 11
  to 18 % through impact). The correction is spread over 0.14 s either side (was 0.09 s, a
  visible snap of the head).
- **Shorter shots are the same clip turned down** around its address frame (`SWINGS`,
  `shorterSwing`), by how far the shot is meant to go (`strokeAmount`, v6.2: the turn's
  `target`, else the pin): a putt is 4.5 % of the swing for a tap-in up to 13 % for 50 ft
  and more (more than that carried the clip's wrist hinge into the stroke and lifted the
  putter to the hip), a chip 24 to 44 %, a pitch 46 to 74 %, each at its kind's one pace, so
  a 3 ft putt and a 40 ft putt are not the same stroke (it was 13 % for every putt).
- **Timing.** The server's 'rival' event says how long the lining up lasts (`swingInMs`); the
  page starts the backswing so the club arrives about 0.12 s after the shot is due, and the
  shot's own arrival puts the clip on its impact frame, so the ball leaves off the club face.
  Once the swing is under way nothing about the next turn touches the figure until this shot
  is over. The swing keeps the wall clock, not the frame count.
- **Its life before it swings** (v6.2, `routinePlan`, `routineAt`, `MANNER`). Nothing new
  was made for it: every move is procedural, laid over the clip's address pose on the
  existing skeleton, one-shot (planned once, never on a loop), and all of it is back to
  exactly nothing for the last 0.32 s before the takeaway. It settles into its stance from a
  little taller with the club up (0.9 s), breathes while it waits, takes a first look down
  the line at its target (the streamer also a glance at the camera); then, fitted to the
  time the line-up leaves, it waggles, looks at the target again, presses its weight toward
  it, and swings. What does not fit is left out (extra waggles first; the last look goes
  last). Each character has a manner: the loudmouth fidgets (three quick waggles), the
  metronome, the sea captain and the champion are still, the bomber is slow and heavy, the
  green reader looks twice, the machine moves in hard steps. A look turns the neck and head
  only (a turn of the spine would carry the arms and the club off the ball). The bones laid
  over are put back to the clip's pose before every frame (the mixer only writes a bone whose
  clip value changed, so on a held clip a layer would pile up). Reduced motion: the swing,
  without the fidgets.
- **After it swings** it holds the finish, then lets it go a little (the arms come down
  some), and its head follows its ball. When its result is known while it is still on screen
  (a putt, a short chip) it reacts with its body as its box does (`REACTION_OF`: a laugh or a
  smug face is a fist pump with the trail hand, a sulk a slump, a shock a recoil), once.
- **The camera** (`golferCamera`, `GOLFER_CAM`): just behind the figure and a step to the
  ball's side of it, per shot: a full shot 2.95 m back and 1.4 m up (the figure about 45 % of the frame's height), looking out past the
  figure down the hole; a chip and a putt a touch higher and looking further down the line (a
  share of the shot's length, up to 4 to 4.5 m), so the green and the hole are in the frame
  with the figure. A slow push-in over the first five seconds (10 to 16 % of the distance).
  It does not look through a tree, a prop, a gadget or the ground: the see-over rig's own
  `crownField` and the ground are tested along the sight lines to the figure, the ball and
  the look point, and the first of seven poses that sees all three is taken. At impact the
  ball camera takes over from wherever the camera is (flight-camera.js plans from the
  camera's own position; the recorded frames show the flight continuing the address frame).
- **The glide** (v6.2, scene.js `_glideStep`, golfer.js `GLIDE`): in a match with a rival,
  when the picture moves to another ball without a flight (to the rival's, back to the
  player's, the rival's next one) the camera does not ease exponentially (most of the move in
  the first half second, low through whatever lay between) but glides: one smootherstep move
  of 1.5 to 2.5 s by the distance, lifted up to 16 m in the middle and kept off the ground,
  the look moving with it.
- **It leaves softly**: once its shot is over the figure stays while the picture glides off
  it, and goes once it is out of the frame (3 s at most), never in plain view.
- **The screen is cleared for it** (`html.rv-turn`): the player's ball dock, aim and club row,
  shot card, map panel and VIEW FROM ABOVE step aside for the rival's turn and (v6.2) stay
  aside while the rival's ball flies (they came back at impact, over its follow-through and
  the flight); they come back with the player's own ball. What is left is the scoreboard, the
  wind, the figure and its plate. The player's big turn banner hides the rival's line while
  it is up (the two ran into each other).
- **It sits in the world** (v6.2): its materials take the stage's set-piece look
  (`arcade-look.js` `props` through `Golfer.dress`: as matte, the sky's light at the same
  strength, a little of its own colour given back so it reads at night); a soft contact
  shadow under it on every graphics level; the cached shadow map is redrawn ~15 times a
  second while it is on screen (twice a second otherwise: its swing's shadow stuttered); its
  own surfaces take no shadow, so no acne. Its model is loaded when a match with it starts,
  not on its first turn.

Made with: a full-body picture of the character in an A-pose (image model), then Meshy
image-to-3D with rigging and its library clip `golf_drive`, shrunk by
`tools/arcade-art/golfer-glb.cjs`. `public/arcade/golfer-lab.html?id=<id>&kind=<kind>` is a
developer page to look at one figure's swing frame by frame (v6.2: `&dist=<m>` the stroke for
that distance, `&old=1` the figure as it was before v6.2, `lab.life(t, {...})` its life
layers at a moment, the `rival` camera the game's own).

### The exchange, beat by beat (v6.2)

From the player's ball stopping to the player being up again, as recorded in the game itself
(1920 x 1080 with the HUD, about 8 frames a second, Buzz on Sakura Garden, a tee shot then a
putt; `.scratch/rival-polish`):

| Beat | Before | After |
| --- | --- | --- |
| the player's result has its moment (ball stops to the picture moving) | 3.4 s | 3.4 s |
| the picture moves to the rival's ball | 2.1 s, an exponential ease: fastest at the start, low through the turf | 2.5 s glide, eased both ends, lifted, the look coming down onto the figure |
| the small banner | up 1.7 s after the move began, for 1.6 s | up 0.9 s into the glide, for 1.8 s; gone as the camera arrives |
| the figure at its ball before the backswing (from the camera's arrival) | 5.0 s, frozen (6.6 s since it appeared) | 3.7 s, alive: settle, look, waggle, look, press |
| backswing to impact | 1.1 s | 1.1 s |
| the player's ball stops to the rival's impact | 11.7 s | 10.7 s |
| the player's HUD stays aside | until impact (it came back over the follow-through and the flight) | until the player's own ball |
| the rival's next shot (two in a row) | the figure stood at its next ball the instant the last stopped, its small banner over that shot's callout | a 2.2 s moment for the result, then the move; impact 9.5 s after the stop |
| the rival's ball stops to YOU'RE UP | 3.6 s (2.0 s to the picture moving, 1.6 s to the banner) | 3.8 s (2.1 s, 1.7 s) |
| YOU'RE UP up for | 3.3 s | 3.2 s (the rival's line hidden while it is up) |

SPACE (or the box's SKIP) still ends the beat that is running at any point (the waits, the
line-up: the figure's run into its swing is cut, and its swing is hurried to meet the shot).

## Trash talk

Text in the bubble, picked on the server (`lib/rival-talk.js`) from what the game already
knows about a shot and the match; nothing is judged a second time.

| Event | When |
| --- | --- |
| `intro` / `rematchWon` / `rematchLost` | the first stage's intro; a rematch says who won last time |
| `great`, `good`, `poor` | the player's shot by its arcade grade: GREAT and up, GOOD, MISS or DISASTER |
| `duff` | the grade's `mishit` or `chunk` tag, or the match's stray-ball mark |
| `water`, `ob`, `trees` | the shot's penalty, or a tree it met and came off badly |
| `holed`, `missedShort` | a putt that really dropped; a putt from 10 ft or less that did not |
| `ownGreat`, `ownPoor` | the rival's own shot: GREAT and up; MISS, DISASTER or a penalty |
| `leadChange`, `ahead`, `behind` | a hole closed and the lead changed hands, or the rival is two up or two down |
| `lastHole` | the intro of a hole that can end the match |
| `tricked` | the player cast a trick on the rival |
| `win`, `lose` | the match is over |

- **One set, clean.** No swearing, mild or otherwise. The lines are about the player's golf
  and the state of the match, never about who the player is.
- **Never twice in a match.** A line that has been said is not said again; when an event's
  lines are used up a plainer event's serve (a duff borrows from `poor`), and when those
  are gone the rival says nothing.
- **Not after every shot.** A line about the match itself is always said. A loud shot event
  (water, a duff, a great shot, a holed putt) needs one quiet shot since the last line and
  is then said four times in five; a plain one (good, poor, trees) needs two and is said
  less than half the time.
- **TRASH TALK: ON / OFF** (the RIVALS screen; kept in `rivals.json`). OFF hides the bubble
  and plays no recording; the box and its face stay.
- **Ids.** Every line is `<character>.<event>.<index>` (`buzz.duff.2`). New lines go at the
  end of a list so an id never comes to mean other words.

**Voice.** A line plays its recording once when its bubble goes up, if the file exists:
`public/arcade/rivals/<character>/voice/<line id>.mp3`. The server lists the files that are
there (`assets.voice`, read fresh each time, so files dropped in while the game runs are
found), and a line whose file is missing is text only: with no files the game is exactly
the game with text. Playback is through the announcer's own queue (`ArcadeAudio.sayClip`),
so the master volume and the mute apply and the two voices never overlap: **whoever is
speaking finishes**. A rival's recording waits for the announcer to finish, up to 2.5 s, and
is dropped if it would have to wait longer; an announcer line that arrives while a rival is
talking (most often "you're up", right after the rival's shot) waits for the rival to finish
and speaks straight after. Muting, or leaving the match, still silences a rival at once.
Nothing loops.

## Routes and events

`GET /api/rival` answers `{ ok, rival: state, rivals: [...], ladders: { playerId: [...] },
help: { playerId: level }, assets: { portraits, voice }, stars }`.

| Route | Body | |
| --- | --- | --- |
| `POST /api/rival/start` | `{ playerId, rivalId, help? }` | the rival's own match (409 when it is locked for that player); answers `match` |
| `POST /api/rival/skip` | `{}` | end the beat of the rival's turn that is running |
| `POST /api/rival/free` | `{}` | the page has the rival's ball on screen |
| `POST /api/rival/setting` | `{ trashTalk: 'on' \| 'off' }` | |
| `POST /api/rival/help` | `{ playerId, level }` | the help level kept with a player |

The match itself is driven by the match's own routes (ready, continue, arm, undo, concede,
rematch ...). `POST /api/match/start` takes a rival in a seat as `rival:<id>`.

**A rival in a seat of a party.** The PARTY lobby's roster picker for slots 2 to 4 lists,
after the players, the rivals PLAYER 1 has opened on their own ladder (LEVEL and name, the
character's colour on the button's edge; the card then says RIVAL · LEVEL n and has no HELP
row). The server holds to the same rule: in a party PLAYER 1 must be a player from the
roster (400), and a rival PLAYER 1 has not reached is refused (409, "Captain Gale is
locked: Hana has not reached level 7"). With `SIMCLASH_RIVALS=all` every rival is open. Such
a game is company: it pays nobody (no trophies, coins or chest for anybody, the options
line says RIVAL PLAYING · NO PRIZES), the ladder does not count it, and the party's own
winner screen is kept. One human and one rival make a party of two. The rival box shows as in
a match against a rival; its trash talk is about whoever just played.

**SSE `rival`**: `{ trashTalk, session: null | { matchId, rival, playerId, result },
turn: null | { playerId, rivalId, phase: 'wait' | 'think' | 'lineup', text, aim, ball,
target }, box: null | { seq, rivalId, event, expression, line: null | { id, text, voice },
hold: 'now' | 'shot' }, ignored: null | { seq, name } }`.

Environment: `BIRDIE_RIVAL_SEED` (a repeatable rival), `BIRDIE_RIVAL_BEATS_MS` (every wait
of a turn, for tests and tools), `SIMCLASH_RIVALS=all` (a developer switch: all twelve open
for every player while the server runs, `GET /api/rival` says `allOpen: true` and the RIVALS
screen's header ALL OPEN FOR TESTING. Nothing about it is written to `rivals.json`: wins are
kept as wins and the real ladder still opens one rival at a time underneath. Any other value,
or none, changes nothing).

## Limits and weaknesses

- Not played on a real bay by a person. The timing of a turn against real slow-motion
  finishes and instant replays has only been reasoned about and unit tested, not watched.
- The numbers are estimates. The ladder's order is what the tests show between rivals, not
  against people.
- The estimate of what is left after the first stroke is a formula, not a second look
  ahead. A rival does not plan two shots as a pair (lay up to a number it likes to a
  particular side of a green).
- It aims at the flag, along the hole's line, or at a gadget. It does not find a
  line of its own over a corner that the hole's data does not name.
- Lie is not part of its swing: like a player on a mat, it produces the same launch from
  sand as from a tee, and the game's ground does the rest.
- The lining-up beat shows the aim line and the plan in words. The planner overlay on the
  right still shows the PLAYER's club prediction on the rival's ball.
- A rival putts at the real cup while a player on ASSISTED greens has the assist's window,
  so a club golfer holes far more long putts than a rival of the same ball striking (the
  modelled 15 handicap below holes about 45 % from 40 ft on the stages; level 4 about 8 %).
  That is deliberate (the complaint was rivals holing everything), and it is part of why
  the early levels are easy; it is not known how a real player putts with the assist.
- The planner's estimate of what is left on a green (`skillOf` with putting 'off') is the
  old rough formula; it only weighs plans, it does not change a stroke.
- The lie costs of the hard surfaces (rock, stone, path, wood, metal) in the planner's
  estimate are the rough's (a ball there is graded as the rough). A solid or a rock face is
  met by the imagined shots themselves, as trees are, and marked on the outcome (`solid`);
  it is not costed on its own.
- A rival in a party seat weighs its plans by the table above (skins: beat the best of the
  others; elimination: do not be the worst; stroke race: expected strokes). Nobody has
  watched a four-way game with rivals in it.
- The VERSUS lobby (two players) offers no rival seat: one player against a rival is the
  RIVALS ladder.
- Bullseye and the duel have no rivals.
