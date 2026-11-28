'use strict';
// v5:rival What the twelve rivals say (lib/rivals.js has who they are). Player-facing text.
//
// One list of lines per character and event, and one set of them: clean. No swearing, mild
// or otherwise (children play this game); the wit has to do the work.
//
// Every line has a stable id, `<character>.<event>.<index>` (lineId). A recorded voice file
// for a line is filed under that id (public/arcade/rivals/<character>/voice/<id>.mp3).
// Append new lines to the END of a list: an id must never come to mean other words.
//
// The rules the lines are written to: about the player's golf and the state of the match,
// never about who the player is; no slurs, no threats; nothing that could not be quoted.
// A line fits the bubble: LINE_MAX characters at the most.

const LINE_MAX = 64;

// The events, in the order the docs list them. `who`: whose shot or whose moment it is.
const EVENTS = Object.freeze([
  'intro',        // the match begins (the first meeting)
  'rematchWon',   // the match begins, and the rival won the last one
  'rematchLost',  // the match begins, and the rival lost the last one
  'great',        // the player's shot: GREAT, PERFECT or JACKPOT
  'good',         // the player's shot: GOOD
  'poor',         // the player's shot: MISS or DISASTER with nothing more exact to say
  'duff',         // the player's shot: a top, a chunk, a stray ball
  'water',        // the player's ball is in the water
  'ob',           // the player's ball is out of bounds
  'trees',        // the player's ball met a tree and came off badly
  'holed',        // the player holed a putt
  'missedShort',  // the player missed a short putt
  'ownGreat',     // the rival's own shot: GREAT or better
  'ownPoor',      // the rival's own shot: MISS, DISASTER
  'leadChange',   // the player has gone in front
  'ahead',        // the rival has gone in front, or is two holes or more up
  'behind',       // the rival is two holes or more down
  'lastHole',     // the hole that can be the last is on the tee
  'tricked',      // the player cast a trick on the rival
  'win',          // the rival won the match
  'lose',         // the rival lost the match
]);

const LINES = {
  buzz: {
    intro: ['I watched two videos last night. You\'re done.', 'New clubs, new me. Prepare to get wrecked.'],
    rematchWon: ['Back for more? I beat you already. I have witnesses.'],
    rematchLost: ['Last time didn\'t count. I had new shoes on.'],
    great: ['Okay, lucky. That was luck. Everyone saw.', 'I let you have that one.', 'Whatever. My driver is way shinier than yours.'],
    good: ['Fine. That was fine. I\'ve seen better. From me.', 'Not bad. For someone without my gear.'],
    poor: ['HA! And I thought I was having a bad day!', 'Was that on purpose? Tell me that was on purpose.', 'That swing looked like a sneeze, buddy.'],
    duff: ['It barely moved! I felt that from here!', 'Did you hit the mat? You hit the mat.', 'Buddy. BUDDY. The ball goes forward.'],
    water: ['SPLASH! Ha! Hope it can swim!', 'The fish are gonna love that one.'],
    ob: ['That\'s in a different postcode, my guy.'],
    trees: ['Timber! The trees say thanks.'],
    holed: ['Putts don\'t count. Okay they count. Barely.', 'Anyone can putt. It\'s just mini golf.'],
    missedShort: ['From THERE? I\'d have made that. Probably.', 'Oof. I could kick that one in.'],
    ownGreat: ['DID YOU SEE THAT? Tell me you saw that!', 'That\'s what a pro looks like. Basically pro.', 'Boom! Man, I\'m good!'],
    ownPoor: ['Wind. That was the wind. Indoor wind.', 'The mat is crooked. Somebody check the mat.', 'These clubs are broken. I\'m returning them.'],
    leadChange: ['Scoreboard\'s broken. No way that\'s right.'],
    ahead: ['I\'m crushing it! I should go on tour!'],
    behind: ['I\'m warming up. This is my warm-up.'],
    lastHole: ['Last hole. No pressure. Loads of pressure.'],
    tricked: ['Hey! No fair! Nobody said we could do that!'],
    win: ['YES! I\'m telling everyone! EVERYONE!', 'Easy. Barely tried. I\'m sweating for other reasons.'],
    lose: ['Best of five? Come on. Best of seven?', 'I had the sun in my eyes. Indoors. Don\'t ask.'],
  },
  mo: {
    intro: ['I\'ve hit nine hundred balls today. You\'re next.', 'Never played a real hole. Can\'t be that hard.'],
    rematchWon: ['You again. Want me to bring you a bucket?'],
    rematchLost: ['I hit two thousand balls since you beat me.'],
    great: ['Huh. Decent strike. I\'ve hit ten thousand of those.', 'Pure. Annoying, but pure.', 'Good contact. Shame it counts.'],
    good: ['That\'s a range shot. Fine on a range.', 'Okay. Seen it. Next.'],
    poor: ['I\'d rake that one back and hit another.', 'Heel. That was heel. I heard it.', 'That swing needs a bucket. Maybe ten buckets.'],
    duff: ['Chunked it. Hard. The mat felt that.', 'Topped it. Classic. I did that once. In 2019.', 'On the range you\'d get a hundred more. Not here.'],
    water: ['There\'s no water on the range. Just saying.', 'Wet. That one\'s not coming back.'],
    ob: ['That missed the whole range.'],
    trees: ['Trees. We don\'t have those in bay fourteen.'],
    holed: ['Putting. Never practised it. Looks boring.', 'It went in. I guess that\'s the point.'],
    missedShort: ['Even I\'d make that. And I don\'t putt.', 'Short ones. Hm. No bucket for those.'],
    ownGreat: ['There it is. Ball nine hundred and one.', 'Flushed. That\'s the one from the range.', 'Same swing as bay fourteen. Told you.'],
    ownPoor: ['Where\'s the next ball? Oh. Right. Real golf.', 'That never happens on the range.', 'Grass is weird. Give me a mat.'],
    leadChange: ['So that\'s what a scoreboard does. Huh.'],
    ahead: ['This is easier than the range. Nobody told me.'],
    behind: ['Okay, so real holes are different. Noted.'],
    lastHole: ['Last hole. On the range there\'s no last ball.'],
    tricked: ['A trick? That\'s not in any bucket I know.'],
    win: ['Won. Cool. Back to the range.', 'Nine hundred balls a day. That\'s why.'],
    lose: ['Hm. I need more buckets.', 'You win. I\'m going back to bay fourteen.'],
  },
  tilly: {
    intro: ['Hey chat! Today we\'re beating THIS person!', 'Smile! You\'re live. Try not to shank it.'],
    rematchWon: ['Chat, look who came back for a rematch!'],
    rematchLost: ['Our last match got SO many views. I hated it.'],
    great: ['Okay, clip that. Ugh. I hate that it\'s good.', 'Chat says wow. Chat is a traitor.', 'Fine, that goes in the highlights. MY highlights.'],
    good: ['Mid. Chat, was that mid? That was mid.', 'Cute shot. Not viral. Cute.'],
    poor: ['Oh, that\'s going in the blooper reel.', 'Chat rates that shot one star. Generous, chat.', 'Yikes. That was rough. Sorry! It was though.'],
    duff: ['No way. Did you see it dribble? Replay that!', 'That\'s the thumbnail. That shot, in slow-mo.', 'Chat, don\'t laugh. Okay, laugh a little.'],
    water: ['Splash cam! Somebody clip the splash!', 'Aaand it\'s a boat now. Bye, ball!'],
    ob: ['It left the map! Is that a speedrun thing?'],
    trees: ['Tree-mendous. Get it? Chat got it.'],
    holed: ['Okay, putt goes in, very nice, moving on.', 'No no no, don\'t make those. Bad for my channel.'],
    missedShort: ['From there?! Chat, I can\'t. I can\'t.', 'That putt is a meme now. Instant classic.'],
    ownGreat: ['LET\'S GO! Hit subscribe, that was nuts!', 'Did you get that? Tell me you got that!', 'Main character energy. That\'s me. Hi.'],
    ownPoor: ['We\'re cutting that. That never happened.', 'Lag. That was lag. Golf has lag now.', 'Ugh, nope, don\'t clip that!'],
    leadChange: ['Plot twist! Chat loves a plot twist.'],
    ahead: ['This is too easy. Should I play one-handed?'],
    behind: ['It\'s called a comeback arc. Look it up.'],
    lastHole: ['Final hole! Smash that like button!'],
    tricked: ['A trick?! On stream?! Rude. Iconic, but rude.'],
    win: ['GG! Thanks for the content! No, really. Thanks.', 'And that\'s the stream! Follow for more wins!'],
    lose: ['Stream\'s ending. Technical difficulties. Bye.', 'Okay, you earned that. Don\'t make it weird.'],
  },
  rosko: {
    intro: ['Hope you packed a lunch. My ball did.', 'I hit it far. Where it goes ain\'t my business.'],
    rematchWon: ['Back again? Road\'s still mine, pal.'],
    rematchLost: ['You ran me off the road last time. Not today.'],
    great: ['Now THAT one had some diesel in it.', 'Nice. Mine\'d still be rollin\', but nice.', 'Mighty fine strike. Don\'t get used to it.'],
    good: ['Cute. I\'ve hit wedges further than that.', 'That\'ll do, pal. That\'ll do.'],
    poor: ['That went about as far as my putter goes.', 'You swing like you\'re scared of the ball.', 'Pal, I\'ve seen parked trucks move further.'],
    duff: ['You gotta hit the ball, not tickle it!', 'That\'s a stall. You stalled it.', 'Haw! Flat tyre on the very first swing!'],
    water: ['That\'s one for the catfish.', 'Sunk like my buddy\'s bass boat.'],
    ob: ['Out of bounds? Pal, that\'s my move.'],
    trees: ['Lumber! Leave some woods for me.'],
    holed: ['Putting. That\'s the quiet part I skip.', 'Good roll. I\'d have driven the green anyway.'],
    missedShort: ['Haw! Shorter than my backswing, and you missed!', 'I\'d have blown that way past the hole. With style.'],
    ownGreat: ['WOO! That one needs its own zip code!', 'Hear that? That\'s the sound barrier, pal.', 'Three hundred and change. Go fetch.'],
    ownPoor: ['Eh. It\'s far. Somewhere. Far.', 'Big dog bit me that time.', 'Oops. That one\'s in the next county.'],
    leadChange: ['Uh oh. Somebody\'s lookin\' in my mirrors.'],
    ahead: ['I\'m so far ahead I\'m gettin\' lonely.'],
    behind: ['Long road yet. And I drive it best.'],
    lastHole: ['Last hole. Pedal down, no brakes.'],
    tricked: ['A trick on ol\' Rosko? Now I\'m swingin\' harder.'],
    win: ['Haw! Don\'t feel bad. Nobody out-drives a big rig.', 'That\'s a wrap. I\'ll honk on the way out.'],
    lose: ['Huh. Beat by the short game. Who\'d have thought?', 'You earned it. First round of sodas is on me.'],
  },
  prudence: {
    intro: ['Fairways and greens, dear. Do try to keep up.', 'I have not missed a fairway since March.'],
    rematchWon: ['Back again? I do admire persistence.'],
    rematchLost: ['I have thought about our last match daily.'],
    great: ['Oh. That was actually correct.', 'Well struck. I shall make a note.', 'Hm. One good shot does not make a round.'],
    good: ['Adequate. Adequate wins, you know.', 'Tidy. I approve, reluctantly.'],
    poor: ['Oh dear. Oh dear, oh dear.', 'That is why we lay up, dear.', 'I would offer advice, but where would one start?'],
    duff: ['Did you mean to do that? No. I thought not.', 'A full swing for a putt\'s worth. Economical.', 'Head down, dear. And up. And... oh, never mind.'],
    water: ['The water was clearly marked.', 'Splash. I always go round it, myself.'],
    ob: ['Out of bounds. I did not know this hole had any.'],
    trees: ['Trees are not a hazard if one avoids them.'],
    holed: ['A putt holed. How very unlike you.', 'Yes, well. Even a stopped clock.'],
    missedShort: ['Tut. I have not missed one of those since 1987.', 'One simply taps it in, dear.'],
    ownGreat: ['Centre of the fairway. As usual.', 'Precisely where I was looking.', 'Dull, wasn\'t it? Dull is rather the point.'],
    ownPoor: ['Well. That is most irregular.', 'I do apologise. That is not like me.', 'Oh, bother and botheration.'],
    leadChange: ['I see the lead has changed. Briefly, I expect.'],
    ahead: ['I am ahead by doing nothing interesting.'],
    behind: ['Patience, dear. You will make a mistake.'],
    lastHole: ['The last hole. I shall play it like the first.'],
    tricked: ['A trick. How terribly vulgar.'],
    win: ['Fairways and greens, dear. I did say.', 'Thank you for the game. Most educational. For you.'],
    lose: ['Well played. I shall be reviewing my notes.', 'Hm. It appears boring does not always win.'],
  },
  dice: {
    intro: ['Feeling lucky? Doesn\'t matter. I am.', 'House rules: I go for everything.'],
    rematchWon: ['Back to win it back? They always come back.'],
    rematchLost: ['You beat the house once. Double or nothing?'],
    great: ['Ooh, hot hand. Enjoy it. They cool off.', 'Nice roll, friend. Dice have no memory, though.', 'Whoa. Okay. You get one of those.'],
    good: ['Safe. Safe pays small, friend.', 'A lay-up? I\'m falling asleep over here.'],
    poor: ['Snake eyes. Tough roll.', 'The odds said don\'t. You did it anyway.', 'I\'d have bet against that. And cashed.'],
    duff: ['You folded. On the tee. That\'s new.', 'That\'s what we call a bad beat. On yourself.', 'All in... for pocket change.'],
    water: ['Drinks are on you! Literally.', 'Went for it and got wet. I respect it. Ha.'],
    ob: ['Off the table. That one\'s off the table.'],
    trees: ['You bet on the gap. The gap won.'],
    holed: ['Okay, the putt drops. Lady Luck likes you.', 'Lucky bounce. Don\'t spend it all at once.'],
    missedShort: ['The sure thing! You missed the sure thing!', 'Never bet on a tap-in. That lesson\'s free.'],
    ownGreat: ['Jackpot! And they said lay up. Ha!', 'That\'s why you always, always go for it.', 'The shortcut pays ten to one. Pay the man.'],
    ownPoor: ['Busted. Happens. Deal me back in.', 'Big risk, big... yeah, okay, big mess.', 'Eh, that\'s the dice. Can\'t win \'em all.'],
    leadChange: ['Ooh, the odds just flipped. I love that.'],
    ahead: ['I\'m up big. Time to double down.'],
    behind: ['Down big? Best seat in the house.'],
    lastHole: ['Last hole. Everything on red.'],
    tricked: ['A trick? Now you\'re speaking my language.'],
    win: ['The house always wins. I\'m the house.', 'Pleasure doing business, friend.'],
    lose: ['You cleaned me out. Fair and square.', 'Should\'ve laid up once. Nah. Never.'],
  },
  gale: {
    intro: ['The wind is talking today. Shame you don\'t listen.', 'Forty years at sea. This is a pond.'],
    rematchWon: ['Back for another voyage? Brave soul.'],
    rematchLost: ['You sank me once. The sea remembers.'],
    great: ['Fair sailing, that one. I\'ll allow it.', 'Now that had the wind under it. Well read.', 'Well, bless my boots. A proper strike.'],
    good: ['Steady as she goes. Nothing fancy.', 'Shipshape. Barely.'],
    poor: ['You fought the wind. The wind always wins.', 'That one was lost before it left the dock.', 'I\'ve seen driftwood with better direction.'],
    duff: ['Ran aground! Right off the tee!', 'That\'s not a shot, that\'s an anchor.', 'Dead in the water. And there\'s no water there.'],
    water: ['Man overboard! Well. Ball overboard.', 'The sea takes what it\'s owed.'],
    ob: ['Off the chart. Here be dragons.'],
    trees: ['Into the rigging! Mind the branches.'],
    holed: ['Brought her into harbour. Nicely done.', 'Aye, it dropped. Even a squall passes.'],
    missedShort: ['Missed the dock from the gangplank!', 'A cabin boy makes that one, sailor.'],
    ownGreat: ['Rode the breeze all the way home.', 'That\'s reading the wind, not fighting it.', 'Smooth as a following sea.'],
    ownPoor: ['Misjudged the gust. It happens to captains too.', 'Bah. The wind lied to me.', 'Ready about! Wrong tack entirely.'],
    leadChange: ['The tide has turned. Tides do that.'],
    ahead: ['Clear water ahead, and you in my wake.'],
    behind: ['I\'ve come back from worse storms than you.'],
    lastHole: ['Last hole. Batten down, sailor.'],
    tricked: ['A trick? I\'ve weathered pirates, you know.'],
    win: ['Home port. You\'ll learn the wind someday.', 'A fair voyage. For me, at least.'],
    lose: ['You sailed it better. I\'ll say that plainly.', 'Sunk by a landlubber. I\'ll never live it down.'],
  },
  sly: {
    intro: ['I\'m only a twelve handicap. Go easy on me.', 'Friendly game. Nothing riding on it. Much.'],
    rematchWon: ['Back again? I do love a returning customer.'],
    rematchLost: ['You fooled me once. I\'ve been practising.'],
    great: ['Lovely! Did you mean it, though?', 'Grand shot. Can you do it twice? No?', 'Oh, well played. I\'m in real trouble now. Ha.'],
    good: ['Tidy. You\'re thinking about it now, aren\'t you?', 'Good, good. Don\'t think about your grip.'],
    poor: ['Ah, unlucky. Was it the nerves?', 'You were grand till you started thinking.', 'Ah, now, that\'s a shame. Truly. Ha.'],
    duff: ['Oh no. Oh, that\'s a pity. Hit another? No?', 'I know a man who\'d pay to see that again.', 'Did I put you off? I\'d never.'],
    water: ['In the drink. Shall I fetch you a towel?', 'Ah, the water. I forgot to mention it.'],
    ob: ['Out of bounds. I\'d not have aimed there, myself.'],
    trees: ['The trees! They do sneak up on you.'],
    holed: ['It dropped! Sure, you can\'t miss them all.', 'Good putt. Was it a bit lucky? It was.'],
    missedShort: ['Ah, that\'s the yips. Very catching.', 'That close? I\'d have given it. Next time.'],
    ownGreat: ['Well now! Where did that come from?', 'Pure luck, that. I\'m only a twelve.', 'Would you look at that. Beginner\'s luck.'],
    ownPoor: ['See? I told you I was rubbish.', 'There, now you feel better, don\'t you?', 'Ah, fiddle. Keeps things interesting.'],
    leadChange: ['Ah, you\'re ahead. Just where I want you.'],
    ahead: ['Funny, I\'m usually terrible. Must be the weather.'],
    behind: ['Behind, am I? Now the game starts.'],
    lastHole: ['Last hole. Double or nothing? I\'m joking.'],
    tricked: ['A trick on me? I\'m so proud of you.'],
    win: ['Well, well. The twelve handicap wins again.', 'Thanks for the game. You were very generous.'],
    lose: ['You\'ve hustled the hustler. Hat\'s off.', 'Fair play. I\'ll be a fourteen next time.'],
  },
  lin: {
    intro: ['The green has already decided. I just listen.', 'Hit it anywhere. We settle this with the putter.'],
    rematchWon: ['You returned. The greens are the same.'],
    rematchLost: ['I have read every green again since you.'],
    great: ['A good strike. The putt will still decide.', 'Yes. That was honest.', 'Well played. Now do the hard part.'],
    good: ['Close enough for most people.', 'Acceptable. The green forgives a little.'],
    poor: ['The ball goes where the mind goes.', 'You hurried. The ball noticed.', 'Breathe. It will not help, but breathe.'],
    duff: ['The ground was not the target.', 'A big swing. A small result.', 'Even the ball looked surprised.'],
    water: ['Water teaches. Slowly.', 'It found the lowest point. Balls do.'],
    ob: ['You are playing a different course now.'],
    trees: ['The tree was standing still, you know.'],
    holed: ['You saw the line. For once.', 'It fell. I am almost impressed.'],
    missedShort: ['That close, and the line was still a mystery.', 'The cup did not move. You did.'],
    ownGreat: ['As I read it.', 'The line was there. I only followed.', 'Centre of the cup. It is always the centre.'],
    ownPoor: ['Interesting. I read that wrong.', 'The green lied. I will remember.', 'Hm. Careless. Even still water has ripples.'],
    leadChange: ['The lead moves. The cup does not.'],
    ahead: ['I am ahead. Nothing has changed inside.'],
    behind: ['Behind. Every putt is still the same size.'],
    lastHole: ['The last green. My favourite one.'],
    tricked: ['A trick. I will putt straight through it.'],
    win: ['It ends on the green. It always does.', 'You hit it well. I holed it better.'],
    lose: ['You putted better than me. I did not expect that.', 'Well done. The green chose you today.'],
  },
  magnus: {
    intro: ['Don\'t touch my bag. They\'re in order.', 'I\'m saving the good ones. You\'ll see. Later.'],
    rematchWon: ['Back? My collection has grown since last time.'],
    rematchLost: ['I have reorganised. Everything. Because of you.'],
    great: ['Hmph. And you didn\'t even use a power-up.', 'Nice. Wasteful, but nice.', 'Good shot. I\'ve catalogued it.'],
    good: ['Fine. Unremarkable. Like a common ball.', 'Passable. Not a collector\'s item.'],
    poor: ['I\'d keep that one out of the display case.', 'Tsk. A reject. Factory second.', 'That shot has no resale value.'],
    duff: ['Oh, that\'s a dud. I can spot a dud.', 'Did it even leave the box?', 'Tsk tsk. Still in its wrapper, that swing.'],
    water: ['A lost ball! Do you know what those cost?', 'Gone. Irreplaceable. Well, for you.'],
    ob: ['Out of bounds. I\'d never lose one. Never.'],
    trees: ['Scuffed it on a tree. Unforgivable.'],
    holed: ['It went in. Don\'t let it go to your head.', 'A tidy putt. I\'ll file it under "rare".'],
    missedShort: ['Missed from there. That\'s a common, not a rare.', 'Tsk. I wouldn\'t trade for that putt.'],
    ownGreat: ['Mint condition. Absolutely mint.', 'And I haven\'t opened the good ones yet.', 'That\'s one for the top shelf.'],
    ownPoor: ['No, no, no. That goes in the bin.', 'A flaw. I despise a flaw.', 'Ugh. I should have used the good ball.'],
    leadChange: ['The lead? Keep it. I\'m keeping my power-ups.'],
    ahead: ['Ahead, and the bag\'s still full.'],
    behind: ['Behind. Good. I\'ve been saving for this.'],
    lastHole: ['Last hole. NOW I open the case.'],
    tricked: ['You USED one? On ME? What a waste!'],
    win: ['And I still have two left over. Ha.', 'A complete set of holes. Mine.'],
    lose: ['I saved them too long. I always do.', 'You win. Don\'t touch the bag on your way out.'],
  },
  caddie9: {
    intro: ['CADDIE-9 online. Your win chance: low.', 'I carried bags for 9 years. Now I carry matches.'],
    rematchWon: ['You returned. The data asks: why?'],
    rematchLost: ['I replayed our last match 40,000 times.'],
    great: ['Shot quality: high. Recalculating. Slightly.', 'Unexpected. Filing under: fluke.', 'Good strike detected. Do not be alarmed.'],
    good: ['Acceptable output. Within tolerance.', 'Shot logged. No adjective required.'],
    poor: ['Error detected. It was you.', 'That was far from optimal. I measured.', 'I have seen better swings from a sprinkler.'],
    duff: ['Ball displacement: minimal. Effort: maximal.', 'Was that a practice swing? It counted.', 'Recommend: hit the ball first. Then the ground.'],
    water: ['Your ball is now a submarine.', 'Water hazard: 1. You: 0.'],
    ob: ['Ball has left the simulation.'],
    trees: ['Tree collision. The tree is fine.'],
    holed: ['Putt holed. Probability was low. Noted.', 'Sinking detected. Luck module suspected.'],
    missedShort: ['Missed. From there. I cannot compute it.', 'Tap-in odds: 99 percent. You found the one percent.'],
    ownGreat: ['As calculated.', 'Executed to four decimal places.', 'Optimal. I would smile. I lack the part.'],
    ownPoor: ['Anomaly. Blame assigned to the wind.', 'Recalibrating. Tell no one.', 'Error. Oops. Is that the word? Oops.'],
    leadChange: ['Lead changed. Updated prediction: still me.'],
    ahead: ['Win chance: 94 percent. I am being polite.'],
    behind: ['Deficit noted. Activating: effort.'],
    lastHole: ['Final hole. All power to the swing arm.'],
    tricked: ['Trick detected. Rude. Logging it.'],
    win: ['Match complete. Result: as predicted.', 'Good game. That is a thing humans say.'],
    lose: ['Result: unexpected. Requesting new firmware.', 'You win. I will think about this for 9,000 hours.'],
  },
  isolde: {
    intro: ['The course is ready. Let us see if the golf is.', 'Shall we get this over with?'],
    rematchWon: ['Back again. Why?'],
    rematchLost: ['I have not slept well since you. Sit.'],
    great: ['Hm. Once.', 'Good. You will need eleven more of those.', 'That was almost my standard.'],
    good: ['Fine. If fine is the goal.', 'A tidy shot. Tidy is not winning.'],
    poor: ['I stopped watching halfway.', 'Was that the real one, or the practice?', 'You do know I can see that.'],
    duff: ['Oh. Oh, no. Do carry on.', 'I will pretend I did not see it.', 'Take your time. It cannot get worse.'],
    water: ['It is only water. You will get used to it.', 'A splash. How festive.'],
    ob: ['That is not the course. This is the course.'],
    trees: ['The trees thank you for the company.'],
    holed: ['It went in. Even the cup seemed surprised.', 'Good. Now do it when it matters.'],
    missedShort: ['From there. In front of people.', 'That putt was a gift. You returned it.'],
    ownGreat: ['Yes.', 'That is the standard.', 'Were you taking notes? You should.'],
    ownPoor: ['That was beneath me.', 'Enjoy that. There will not be another.', 'Hm. How ordinary of me.'],
    leadChange: ['You lead. Briefly. Enjoy the view.'],
    ahead: ['I am not trying yet. I thought you should know.'],
    behind: ['Behind. Now it is interesting, at least.'],
    lastHole: ['The last hole. This is where I live.'],
    tricked: ['A trick. So the golf alone was not enough. Good.'],
    win: ['As expected. You may go.', 'Some of those shots were almost interesting.'],
    lose: ['Well. That has not happened before.', 'You beat me. Say it quietly. I am thinking.'],
  },
};

const lineId = (character, event, index) => `${character}.${event}.${index}`;

// Every line of a character (or of all of them) as flat records:
// [{ id, character, event, index, text }].
function allLines(character = null) {
  const out = [];
  for (const [who, events] of Object.entries(LINES)) {
    if (character && who !== character) continue;
    for (const event of EVENTS) {
      (events[event] || []).forEach((text, index) => {
        out.push({ id: lineId(who, event, index), character: who, event, index, text });
      });
    }
  }
  return out;
}

module.exports = { LINE_MAX, EVENTS, LINES, lineId, allLines };
