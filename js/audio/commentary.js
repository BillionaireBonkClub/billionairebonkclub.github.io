// Live commentary: Rex Calloway (play-by-play), Dr. Nina Volt (colour) and ring announcer Vince Valentine.
// Lines are generated from fight events with large phrase banks, queued by priority, de-duplicated per
// fight, dropped when stale, voiced one at a time with speechSynthesis, and always captioned.
import { techName, cap, STYLE_LABEL, heightFor, reachFor, campLabel, ATTR_LABEL, isMemoryThought, SPECTACULAR } from '../ui/util.js';
import { ROUND_SECS } from '../audio/script.js';

export const SPEAKERS = {
  rex: { name: 'Rex Calloway', role: 'Play-by-play', short: 'REX', color: '#2be4ff' },
  nina: { name: 'Dr. Nina Volt', role: 'Colour analyst', short: 'NINA', color: '#ffc940' },
  vince: { name: 'Vince Valentine', role: 'Ring announcer', short: 'VINCE', color: '#ffffff' },
};
const REFEREE = 'Sal Ortega';
const VK = 'ais.voice';

/* ============================== phrase banks ============================== */
// Slots: {A} attacker, {D} defender, {AN} attacker nickname, {DN} defender nickname, {tech}, {n}, {N} (word),
// {Astyle}/{Dstyle}, {round}, {left}, {cp} catchphrase, {x} misc.
const B = {
  big: [
    '{A} lands a huge {tech}!', 'BIG {tech} from {A}!', 'Oh, {A} cracks him with the {tech}!', 'What a {tech} from {A}!',
    'Clean {tech}! {D} felt every bit of that!', '{A} detonates a {tech} on the button!', 'Thunderous {tech} from {A}!',
    'That {tech} rattled {D} to the bolts!', '{A} with a heat-seeking {tech}!', 'Flush! {A} with the {tech}!', 'BANG! {tech} lands for {A}!',
    'And {A} finds the target with a monster {tech}!', 'Sparks fly off that {tech}! {A} means business!',
  ],
  counter: [
    'Beautiful counter {tech} from {A}!', '{D} came in and {A} timed it perfectly with the {tech}!', 'Counter {tech}! {A} read that from a mile away!',
    '{A} makes him pay with a counter {tech}!', 'Right on the way in! Counter {tech} from {A}!', 'Textbook counter from {A}, the {tech} slots right through the gap.',
  ],
  combo3: [
    '{N}-piece combination from {A}!', '{A} lets the hands go, {N} strikes in a row!', 'Flurry from {A}, {n} shots and {D} is covering up!',
    '{A} puts together a beautiful {n}-strike combination!', 'Here comes {A}! Combination, {n} clean shots!', '{A} unloads! {N} strikes!',
    'Volume from {A}! {D} eats a {n}-hit combo!', 'Lovely sequence from {A}, finishing with the {tech}!',
  ],
  combo2: [
    'One-two from {A}.', '{A} doubles up, finishing with the {tech}.', 'Nice two-piece from {A}.', '{A} lands a pair, ending on the {tech}.',
    'Quick combination from {A}.', '{A} touches him twice.',
  ],
  head: [
    '{A} lands the {tech} upstairs.', '{tech} lands for {A}.', '{A} snaps the head back with a {tech}.', 'Good {tech} from {A}.',
    '{A} finds the chin with the {tech}.', '{A} pops him with the {tech}.', 'Sharp {tech} from {A}.', '{A} connects, {tech} to the head.',
  ],
  body: [
    '{A} digs a {tech} to the body.', 'Body shot from {A}, {tech} to the ribs.', '{A} invests downstairs.', '{tech} to the midsection from {A}.',
    '{A} goes to the body. That chips away at the battery.', 'Thudding {tech} into the torso from {A}.',
  ],
  legs: [
    '{A} chops the lead leg.', 'Leg kick lands for {A}.', '{A} goes low again, {tech} lands.', 'Hard {tech} from {A}, right on the knee actuator.',
    '{A} slams a {tech} into the thigh.', 'Another one to the leg from {A}.',
  ],
  legsPile: [
    'That lead leg is compromised. {D} is down to {x} percent on the legs.', 'Those leg kicks are adding up. Watch {D}\'s footwork now.',
    '{D} is starting to limp. The leg damage is real.', 'The left leg of {D} is buckling. {A} has found the target.',
  ],
  blocked: [
    '{D} blocks the {tech}.', 'Caught on the gloves.', '{D} with a tight guard there.', '{tech} from {A}, but it hits the arms.',
    'Good defence from {D}.', '{D} parries it away.',
  ],
  checked: ['Checked! {D} picks that leg up.', '{D} checks the kick. That hurts the kicker too.', 'Good check from {D}.'],
  slipped: ['{D} slips it!', 'Nice head movement from {D}.', '{D} rolls under the {tech}.', 'Slick defence, {D} makes him miss.'],
  missedBig: [
    'Whoa, just over the top! {A} nearly ended it with that {tech}!', '{A} throws the {tech}! Just misses!', 'Big {tech} from {A}, it whistles past the chin!',
    'Ooh! {D} leaned away from that {tech} by an inch!', 'Swing and a miss! {A} sold out on that {tech}.',
  ],
  rocked: [
    '{D} is HURT!', '{D} is rocked! The legs are gone!', '{D} is in trouble here!', 'He\'s wobbled! {D} is on dodgy legs!',
    '{D} is badly shaken!', '{A} has {D} hurt! Can he finish?', 'The circuits are scrambled! {D} is out on his feet!',
  ],
  knockdown: [
    'DOWN GOES {D}!', '{D} IS DOWN! {A} dropped him with the {tech}!', 'KNOCKDOWN! {A} put him on the canvas!', 'Oh, he dropped him! {tech} sends {D} crashing down!',
    'DOWN HE GOES! What a {tech} from {A}!', '{D} hits the mat! Huge {tech} from {A}!',
  ],
  recover: ['{D} is back up!', '{D} beats the storm and gets back to his feet!', 'Somehow {D} is back up!', '{D} survives! Back on the feet!', 'Iron chin, {D} recovers!'],
  clinch: [
    '{A} ties him up in the clinch.', 'They lock up. {A} initiates the clinch.', '{A} grabs the plum.', 'Clinch work now, {A} with the underhooks.',
    'Up against the fence, {A} pins him there.', '{A} closes the distance and ties up.',
  ],
  clinchBreak: ['They separate.', '{A} breaks free.', 'Back to the centre.', '{A} pushes off the clinch.'],
  tdWin: [
    '{A} changes levels, and he gets him down!', 'Takedown {A}! Beautiful {tech}!', '{A} hits the {tech}, and puts {D} on his back!', 'Down they go! {A} with the {tech}!',
    'What a takedown from {A}! He just picked him up and dumped him!', '{A} drags {D} to the floor!',
  ],
  tdStuff: [
    '{D} stuffs the takedown.', 'Great sprawl from {D}!', '{A} shoots, but {D} reads it.', 'No dice, {D} defends the {tech}.',
    '{D} with the underhook, takedown denied.', '{A} goes for the legs, {D} isn\'t having it.',
  ],
  sweep: ['Reversal! {A} sweeps and comes up on top!', 'What a sweep from {A}!', '{A} flips the script! Now he\'s on top!', 'Beautiful sweep, {A} reverses position!'],
  standUp: ['{A} works back to the feet.', '{A} gets up off the mat.', 'Back to standing, {A} escapes.', '{A} creates space and stands.'],
  scramble: ['Scramble!', 'They scramble for position!', 'Wild scramble on the mat!'],
  subAttempt: [
    '{A} is hunting a {tech}!', '{A} has the {tech} locked in!', 'Submission attempt! {tech} from {A}!', '{A} goes for the {tech}! Is it deep?',
    'Oh, that {tech} looks tight! {D} is in danger!', '{A} snatches a {tech}!',
  ],
  subEscape: ['{D} escapes!', '{D} pops free!', 'He\'s out! {D} survives the {tech}!', 'What composure from {D}, he slips out!', 'Great defence, {D} gets out of the {tech}!'],
  stoppage: [
    'IT\'S ALL OVER!', 'The referee waves it off! It\'s over!', 'THAT\'S IT! {A} wins it!', 'Referee steps in! {A} gets the finish!', 'AND IT\'S DONE! {A} finishes him!',
  ],
  tap: ['He TAPS! {A} gets the submission!', 'TAP, TAP, TAP! It\'s over! {A} with the {tech}!', '{D} has to tap! {A} wins by submission!'],
  taunt: ['{A} is showboating!', '{A} drops the hands and invites him in!', 'Little bit of showmanship from {A}.', '{A} wants the crowd involved!'],
  roundStart1: ['Round one! Here we go!', 'And we are underway! Round one!', 'Touch gloves, and here we go, round one!', 'The bell sounds! Round one is on!'],
  roundStart2: ['Round two! Final round!', 'Here we go, round two, the final frame!', 'Last round! Sixty seconds to decide it!', 'Round two is underway!'],
  roundEnd: ['And that\'s the bell, end of round {round}!', 'There\'s the horn! End of the round!', 'Saved by the bell? End of round {round}.', 'That\'ll do it for round {round}!'],
  t30: ['Thirty seconds left in round {round}.', 'Thirty left on the clock.'],
  t10: ['Final ten seconds!', 'Ten seconds left! Let\'s see a big finish!', 'Ten seconds! Empty the tank!', 'Under ten! Somebody do something!'],
  stamina: [
    '{A} is breathing heavy. That battery reading is down to {x} percent.', 'You can see it, {A} is slowing down. Stamina at {x}.', '{A}\'s output is dropping. Fatigue is setting in.',
    'The gas tank of {A} is a concern now.',
  ],
  tacticNina: [
    'Interesting. {A}\'s agent just switched plans: {x}', '{A}\'s AI is changing the game plan now. {x}', 'Look at the feed, {A} is going to a new plan. {x}',
    'Big adjustment from {A}\'s agent: {x}', 'The agent in {A}\'s chassis has re-planned. {x}',
  ],
  thoughtNina: [
    '{A}\'s agent is reading something: "{x}"', 'Inside the head of {A}: "{x}" That is a smart read.', 'The feed shows {A} thinking: "{x}"',
    'You love to see it. {A}\'s agent: "{x}"', 'Here is what {A} is processing right now: "{x}"',
  ],
  cornerNina: ['In {A}\'s corner, the advice is: "{x}"', '{A}\'s corner is telling him: "{x}"', 'Listen to {A}\'s corner: "{x}"'],
  fillerRex: [
    'Both fighters feeling each other out.', '{A} pressing forward, {D} circling on the outside.', '{A} stalks him down. Patience from {D}.', 'Still a close fight in there.',
    'The crowd wants more action.', '{A} works behind the jab.', 'Feints from both. Lots of reading going on.', 'They meet in the centre.',
    '{A} controlling the centre of the Octagon.', '{D} looking for an opening.',
  ],
  fillerNina: [ // style talk (no slots beyond names/styles)
    'Remember, {A} is a {Astyle}. He wants this fight at his range.', 'The style clash is fascinating: {Astyle} against {Dstyle}.',
    'The composure of {A} under fire has been excellent.', '{D} has to be careful here. {A} punishes mistakes.', 'Watch the feet of {A}. Everything starts from the stance.',
    '{A} is controlling the tempo. {D} needs to make him uncomfortable.',
  ],
  ninaEdge: ['{A} has the edge in {x}.', 'On paper, {A} has the advantage in {x}.', 'One number I keep coming back to: {A} has {x}.'],
  ninaStats: ['Strikes so far: {x}.', 'The numbers: {x}.', 'Significant strikes: {x}.'],
  ninaRecord: ['{A} came in with a record of {x}.', '{A} walked in at {x}, and you can see why.'],
  ninaCatch: ['As {A} likes to say: "{cp}"', '{A} has a saying: "{cp}" He is living it right now.'],
  ninaOrigin: ['{A} was built at the {x}. That chassis was made for this.', 'Out of the {x}, {A} has been a problem for everyone.'],
  ninaReach: ['{A} has a {x} reach. He is using every inch of it.', 'That {x} reach of {A} is keeping {D} at the end of his shots.'],
  ninaIQ: ['Fight IQ matters here. {A} rates {x} on our model.', 'The agent of {A} has a fight IQ rating of {x}. It shows in the reads.'],
  ninaHeart: ['Look at the heart rating of {A}: {x}. He does not quit.', '{A} rates {x} for heart. You will not break him easily.'],
  attempt: [
    '{A} throws the {tech}. {D} blocks.', '{A} goes upstairs with the {tech}, but {D} sees it.', '{A} looking for the {tech}. Not there.',
    '{A} lets the {tech} go. Blocked.', '{A} probing with the {tech}.', '{A} pumps out the {tech}. {D} reads it.', 'Nice try from {A}, the {tech} is picked off.',
  ],
  preview: [
    'Welcome in to AI Sports, I\'m Rex Calloway, alongside Dr. Nina Volt.', 'Nina, what a matchup we have coming up.',
    'Remember folks, every fighter in there is its own independent AI. Nobody is scripting this.', 'Predictions are open, and they lock fifteen seconds before the first bell. Get your picks in.',
  ],
  previewNina: [
    '{A} versus {D}. {Astyle} against {Dstyle}. It\'s a real clash of styles, Rex.', 'The market has {fav} as the favourite at {x}.',
    'The key number for me: {A} has {x}.', 'If {D} gets this to the mat, it\'s a different fight.', 'Watch the agent feed tonight. You can see each AI read the other in real time.',
  ],
  breakRex: ['Round one in the books.', 'What a first round that was.', 'One round down, one to go.', 'Let\'s check in on the corners.'],
  breakNina: ['{A} took that round on my card, landing {x}.', 'The stat that matters: {A} landed {x} significant strikes.', 'Round one for {A}. {D} needs to change something.'],
  resultRex: ['What a fight!', 'An incredible performance!', 'And that is why we watch!', 'Unbelievable scenes here at AI Sports!'],
  resultNina: ['{A} executed the game plan perfectly.', 'The agent of {A} out-thought {D} tonight.', '{A} found the answer. A clinical win.', 'You have to credit the adjustments {A} made.'],
  // ---- v2: spectacular techniques (landed / missed) ----
  cage_kick_L: ['HE RAN UP THE CAGE! {A} springs off the fence and lands the kick!', 'OFF THE CAGE! {A} just used the fence as a launch pad!', 'UNBELIEVABLE! {A} runs up the fence and blasts {D} on the way down!', 'Are you kidding me?! {A} walks up the cage and flips into a kick!'],
  cage_kick_M: ['{A} runs up the cage... and {D} ducks it! The audacity!', 'Off the fence from {A}! Just misses! The crowd is on its feet anyway!', 'HE RAN UP THE CAGE! It sails over the top, but what an attempt from {A}!'],
  tornado_kick_L: ['TORNADO KICK! {A} spins through the air and lands it flush!', 'A jumping three-sixty from {A}, RIGHT on the head!', 'Oh my word, the tornado kick lands! {A} is a highlight reel!'],
  tornado_kick_M: ['Tornado kick from {A}! Just over the top!', '{A} goes airborne with the tornado kick, {D} leans away.', 'Full rotation from {A}, the tornado kick whistles past!'],
  spinning_hook_kick_L: ['SPINNING HOOK KICK! The heel catches {D} flush!', '{A} spins, and the heel cracks off the side of the head!', 'What a spinning hook kick from {A}! He never saw it!'],
  spinning_hook_kick_M: ['Spinning hook kick from {A}, it whistles past the chin!', '{A} spins for the hook kick, {D} pulls back just in time.'],
  crane_kick_L: ['The CRANE KICK! {A} goes full kung fu movie and lands it!', 'Jumping front kick from {A}, straight up the middle and right on the chin!', 'Crane kick! {A} leaps and the foot comes straight through the guard!'],
  crane_kick_M: ['{A} leaps for the crane kick! {D} sways out of it.', 'Crane kick attempt from {A}, a little short.'],
  axe_kick_L: ['AXE KICK! {A} brings the heel down like a guillotine!', '{A} drops the axe kick right on top of the head!', 'Heel comes down from the rafters! Axe kick from {A}!'],
  axe_kick_M: ['Axe kick from {A}, it grazes the shoulder.', '{A} swings the axe kick down, {D} steps off the line.'],
  flying_knee_L: ['FLYING KNEE! {A} launches and connects!', '{A} leaves the canvas and the knee lands flush!'],
  spinning_back_kick_L: ['Spinning back kick, right in the gut! {A} folds him!', '{A} turns and drives the heel into the body!'],
  side_kick: ['{A} stops him dead with a side kick.', 'Side kick from {A}. That is how you keep the distance.', '{A} plants the side kick in the middle. Get off my lawn!', 'Long side kick from {A}, right on the end of the range.'],
  backflip: ['{A} BACKFLIPS out of danger!', 'A BACKFLIP! {A} just flipped clean out of range!', 'Did you see that? {A} escapes with a backflip!', 'That is not in any MMA textbook! Backflip from {A}!', '{A} reads the blitz and flips away from it!'],
  kungfuNina: ['Pure kung fu from {A}. Wide stance, loose hands, kicks from anywhere.', '{A} is a kung fu stylist, Rex. Expect the unexpected.', 'That is the kung fu base, Rex: {A} keeps the hips loaded for the flashy stuff.'],
  blitz: ['In and out like a hummingbird from {A}!', '{A} blitzes in, lands, and he is gone again.', 'Lightning entry from {A}! Hit and get out.', '{A} darts in, then straight back out. Beautiful footwork.', '{A} explodes forward with the blitz!', 'Burst of speed from {A}, in and out before {D} can answer.'],
  rangeNina: ['Look at the spacing, Rex. {A} wants this fight at kicking range.', '{A} is living right on the end of {D}\'s reach.', 'Watch the distance: {A} steps in, scores, steps out. Textbook.', 'Every time {D} plants his feet, {A} is already gone.'],
  // ---- v2: ground progression ----
  gp_half: ['{A} passes to half guard.', 'He\'s working past the legs. Half guard now for {A}.', '{A} slices through to half guard.'],
  gp_side: ['{A} slides through to side control!', 'Side control for {A}. Heavy pressure now.', 'He\'s passed! {A} settles into side control.'],
  gp_mount: ['He\'s passed to MOUNT! {D} is in real trouble!', 'Full mount for {A}!', '{A} climbs to the mount! This is the worst place to be!', 'MOUNT! {A} is sitting on the chest!'],
  gp_back: ['{A} TAKES THE BACK!', 'He\'s on the back! Hooks in for {A}!', '{A} takes the back! Watch for the choke!'],
  gp_guard: ['{D} pulls him back into full guard.', 'Back to full guard. Good recovery from {D}.'],
  reversal: ['REVERSAL! {A} bridges and comes up on top!', 'What hips! {A} bridges and rolls him!', '{A} flips the position! Now he\'s on top!', 'Big bridge from {A}, and the tables are turned!'],
  bridge: ['{A} bridges and recovers guard.', 'Good hips from {A}, he bridges out of the bad spot.', '{A} explodes off the mat and improves position.'],
  upkick_L: ['UPKICK! {A} lands from his back!', '{A} with a nasty upkick off the mat!', 'Upkick! {D} walked right into it!'],
  gnpBurst: ['{A} is raining down ground and pound!', 'Big burst of ground and pound from {A}! {D} has to defend!', '{A} lets them go from the top! {N} shots!', 'Hammerfists from {A}! The referee is taking a close look!', '{A} postures up and unloads! {N} strikes!'],
  gnpOne: ['{A} lands a {tech} from the top.', 'Short {tech} from {A} on the ground.', '{A} drops a {tech}.', '{A} chips away from the top with a {tech}.'],
  memoryNina: ['He\'s remembering last time! {A}\'s agent: "{x}"', 'That is the memory kicking in. {A}: "{x}"', 'You see that, Rex? {A} learned from their last fight: "{x}"', '{A}\'s brain just pulled up the file on {D}: "{x}"', 'This is the learning in action. {A} is thinking: "{x}"'],
  memoryRex: ['{A} has seen this before!', 'History repeating? {A} remembers.', 'That is a lesson from the last fight, applied live!'],
};

/* ============================== engine ============================== */
export function createCommentary({ onCaption, onLowerThird } = {}) {
  let voiceOn = localStorage.getItem(VK) !== '0', muted = false;
  let ctx = null, used = new Set(), queue = [], speaking = null, lastLineAt = 0, fallbackTimer = 0, gen = 0;
  const strikeBuf = [[], []], flushTimer = [0, 0];
  let flags = {};
  const synth = window.speechSynthesis;
  const voices = { rex: null, nina: null, vince: null };

  function pickVoices() {
    if (!synth) return;
    const all = synth.getVoices().filter(v => /^en/i.test(v.lang));
    if (!all.length) return;
    const pref = (names, avoid) => {
      for (const n of names) { const v = all.find(v => v.name.includes(n) && /Natural|Online/i.test(v.name) && !(avoid && avoid.includes(v))); if (v) return v; }
      for (const n of names) { const v = all.find(v => v.name.includes(n) && !(avoid && avoid.includes(v))); if (v) return v; }
      return null;
    };
    const male = ['Guy', 'Christopher', 'Eric', 'Davis', 'Andrew', 'Brian', 'Roger', 'Steffan', 'Tony', 'Jason', 'Ryan', 'Thomas', 'David', 'Mark', 'Daniel', 'Alex', 'Fred', 'Google UK English Male'];
    const female = ['Aria', 'Jenny', 'Michelle', 'Ava', 'Emma', 'Sonia', 'Libby', 'Natasha', 'Zira', 'Hazel', 'Susan', 'Samantha', 'Karen', 'Google UK English Female', 'Google US English'];
    voices.rex = pref(['Guy', 'Christopher', 'Eric', 'Andrew', 'Davis', 'Brian', ...male]) || all[0];
    voices.nina = pref(female) || all.find(v => v !== voices.rex) || all[0];
    voices.vince = pref(['Ryan', 'Thomas', 'Roger', 'Steffan', 'Davis', 'Christopher', 'Brian', 'Daniel', 'George', ...male], [voices.rex]) || voices.rex;
  }
  if (synth) { pickVoices(); synth.addEventListener?.('voiceschanged', pickVoices); }

  /* ---- slot filling ---- */
  const nm = (i) => cap(ctx?.[i ? 'blue' : 'red']?.name || (i ? 'Blue' : 'Red'));
  const NUMW = ['zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  function fill(tpl, s = {}) {
    const a = s.a ?? 0, d = 1 - a, A = ctx?.[a ? 'blue' : 'red'], D = ctx?.[d ? 'blue' : 'red'];
    return tpl.replace(/\{(\w+)\}/g, (_, k) => {
      switch (k) {
        case 'A': return nm(a); case 'D': return nm(d);
        case 'AN': return A?.nickname || nm(a); case 'DN': return D?.nickname || nm(d);
        case 'tech': return techName(s.tech);
        case 'n': return s.n; case 'N': return NUMW[s.n] || s.n;
        case 'Astyle': return (STYLE_LABEL[A?.style] || 'striker').toLowerCase(); case 'Dstyle': return (STYLE_LABEL[D?.style] || 'striker').toLowerCase();
        case 'round': return s.round ?? 1; case 'cp': return A?.personality?.catchphrases?.[s.cpi ?? 0] || '';
        default: return s[k] ?? '';
      }
    });
  }
  /** choose an unused template from a bank (no repetition within a fight). */
  function choose(bankKey, s) {
    const bank = B[bankKey]; if (!bank) return null;
    const free = bank.map((t, i) => i).filter(i => !used.has(bankKey + i));
    if (!free.length) { if (s?.allowRepeat === false) return null; for (let i = 0; i < bank.length; i++) used.delete(bankKey + i); return choose(bankKey, { ...s, allowRepeat: false }); }
    const i = free[Math.floor(Math.random() * free.length)];
    used.add(bankKey + i);
    let text = fill(bank[i], s);
    text = text.replace(/\ba ([aeiou])/gi, (m, v) => (m[0] === 'A' ? 'An ' : 'an ') + v).replace(/([.!?]\s+)([a-z])/g, (m, p, c) => p + c.toUpperCase());
    text = text.charAt(0).toUpperCase() + text.slice(1);
    // final de-dupe on the filled text
    if (used.has('txt:' + text)) return null;
    used.add('txt:' + text);
    return text;
  }
  function say(speaker, bankKey, s, pri = 1, opts = {}) {
    const text = typeof bankKey === 'string' && B[bankKey] ? choose(bankKey, s) : bankKey;
    if (!text) return;
    push({ speaker, text, pri, say: opts.say, maxAge: opts.maxAge, lower: opts.lower, sfx: opts.sfx, gfx: opts.gfx, tag: opts.tag, deadline: opts.deadline });
  }
  function push(line) {
    line.born = performance.now();
    if (line.pri >= 3) queue = queue.filter(l => l.pri >= 2 || l.speaker === 'vince'); // a big moment clears the chatter
    queue.push(line);
    if (queue.length > 14) queue.splice(queue.findIndex(l => l.pri === Math.min(...queue.map(q => q.pri))), 1);
    pump();
  }
  function pump() {
    if (speaking) return;
    const now = performance.now();
    queue = queue.filter(l => {
      const age = now - l.born;
      if (l.deadline && now > l.deadline) return false;
      const max = l.maxAge ?? (l.speaker === 'vince' ? 60000 : l.pri >= 3 ? 7000 : l.pri >= 2 ? 4000 : 2500);
      return age <= max;
    });
    if (!queue.length) return;
    let bi = 0; for (let i = 1; i < queue.length; i++) if (queue[i].pri > queue[bi].pri || (queue[i].pri === queue[bi].pri && queue[i].born < queue[bi].born)) bi = i;
    const line = queue.splice(bi, 1)[0];
    speak(line);
  }
  function estDur(text, sp) { const w = text.split(/\s+/).length; return Math.max(1.4, w / (sp === 'rex' ? 3.0 : sp === 'vince' ? 2.5 : 2.7)) * 1000; }
  function speak(line) {
    speaking = line; lastLineAt = performance.now();
    const my = ++gen, t0 = performance.now();
    onCaption && onCaption({ speaker: line.speaker, text: line.text, ...SPEAKERS[line.speaker], pri: line.pri, gfx: line.gfx, tag: line.tag });
    if (line.lower !== undefined) onLowerThird && onLowerThird(line.lower);
    const est = estDur(line.say || line.text, line.speaker);
    const done = () => { if (my !== gen) return; clearTimeout(fallbackTimer); speaking = null; setTimeout(pump, line.speaker === 'vince' ? 260 : 140); };
    // never let a caption flash by: if speech ended suspiciously early (or failed), hold for the estimate
    const finish = () => { if (my !== gen) return; const left = est * 0.75 - (performance.now() - t0); clearTimeout(fallbackTimer); if (left > 0) fallbackTimer = setTimeout(done, left); else done(); };
    const canSpeak = synth && voiceOn && !muted && synth.getVoices().length > 0;
    if (canSpeak) {
      try {
        const u = new SpeechSynthesisUtterance(line.say || line.text);
        const v = voices[line.speaker]; if (v) u.voice = v;
        if (line.speaker === 'rex') { u.rate = line.pri >= 3 ? 1.22 : 1.12; u.pitch = line.pri >= 3 ? 1.08 : 0.98; }
        else if (line.speaker === 'nina') { u.rate = 1.04; u.pitch = 1.06; }
        else { u.rate = 0.9; u.pitch = 0.72; }
        u.volume = 1;
        u.onend = finish; u.onerror = finish;
        synth.speak(u);
        fallbackTimer = setTimeout(() => { if (my === gen) { try { synth.cancel(); } catch {} done(); } }, est * 2.2 + 2500);
        return;
      } catch {}
    }
    fallbackTimer = setTimeout(done, est);
  }
  /* ---- context helpers ---- */
  const frameAt = (t) => { const f = ctx?.fight; if (!f) return null; return f.frames[Math.max(0, Math.min(f.frames.length - 1, Math.round(t * f.hz)))]; };
  function statsAt(t) {
    const s = [{ sigA: 0, sigL: 0 }, { sigA: 0, sigL: 0 }];
    for (const e of ctx.fight.events) { if (e.t > t) break; if (e.type === 'strike') { s[e.actor].sigA++; if (e.outcome === 'landed') s[e.actor].sigL++; } }
    return s;
  }
  function attrEdge(a) {
    const A = ctx[a ? 'blue' : 'red'].attrs, D = ctx[a ? 'red' : 'blue'].attrs;
    let best = null; for (const k of Object.keys(A)) { const d = A[k] - D[k]; if (!best || d > best.d) best = { k, d, a: A[k], b: D[k] }; }
    const label = { power: 'power', speed: 'hand speed', stamina: 'cardio', chin: 'durability', reach: 'reach', striking: 'striking', kicking: 'kicking', clinch: 'the clinch', wrestling: 'wrestling', grappling: 'grappling', subDefence: 'submission defence', footwork: 'footwork', fightIQ: 'fight IQ', composure: 'composure', aggression: 'aggression', heart: 'heart' }[best.k];
    return `${label}, ${best.a} to ${best.b} on our ratings`;
  }

  /* ---- strike aggregation ---- */
  function flushStrikes(a) {
    clearTimeout(flushTimer[a]);
    const buf = strikeBuf[a]; strikeBuf[a] = [];
    if (!buf.length) return;
    const landed = buf.filter(e => e.outcome === 'landed');
    const big = landed.find(e => e.big);
    const last = landed[landed.length - 1] || buf[buf.length - 1];
    if (landed.length >= 3) return say('rex', 'combo3', { a, n: landed.length, tech: last.tech }, big ? 2 : 1);
    if (big) return say('rex', big.counter ? 'counter' : 'big', { a, tech: big.tech }, 2);
    if (landed.length === 2) return say('rex', 'combo2', { a, tech: last.tech }, 1);
    if (landed.length === 1) {
      const e = landed[0];
      if (e.counter) return say('rex', 'counter', { a, tech: e.tech }, 1);
      const bank = e.target === 'legs' ? 'legs' : e.target === 'body' ? 'body' : 'head';
      say('rex', bank, { a, tech: e.tech }, 1);
      if (e.target === 'legs') {
        const f = frameAt(e.t + 1); const legs = f?.f[1 - a]?.hp?.legs ?? 100;
        if (legs < 62 && !flags['legs' + (1 - a)]) { flags['legs' + (1 - a)] = 1; say('nina', 'legsPile', { a, x: Math.round(legs) }, 1); }
      }
      return;
    }
    // nothing landed: occasional defensive line
    const e = buf[buf.length - 1];
    const bigTech = ['head_kick', 'spinning_back_kick', 'spinning_backfist', 'flying_knee', 'overhand', 'superman_punch'].includes(e.tech);
    if (bigTech && (e.outcome === 'missed' || e.outcome === 'slipped' || e.outcome === 'rolled')) return say('rex', 'missedBig', { a, tech: e.tech }, 1);
    if (Math.random() < 0.75) {
      const r = Math.random();
      const bank = e.outcome === 'checked' ? 'checked' : (e.outcome === 'slipped' || e.outcome === 'rolled') ? 'slipped' : r < 0.5 ? 'attempt' : 'blocked';
      say('rex', bank, { a, tech: e.tech }, 1);
    }
  }

  /* ---- v2: spectacular strikes, ground and pound, blitzes, positions ---- */
  const gnpBuf = [[], []], gnpTimer = [0, 0];
  const SPEC = ['cage_kick', 'tornado_kick', 'spinning_hook_kick', 'crane_kick', 'axe_kick'];
  let walkTimers = []; // the walkout script's booked lines (cleared on reset/stop/re-entry)
  const later = (ms, f) => { const g = gen; setTimeout(() => { if (g === gen) f(); }, ms); };
  function strikeV2(e, a) {
    const tech = e.tech, landed = e.outcome === 'landed';
    const delay = Math.max(0, Math.min(1200, ((e.impactT ?? e.t) - e.t) * 1000));
    if (e.blitz) blitzLine(a);
    if (/^gnp_/.test(tech)) {
      gnpBuf[a].push(e); clearTimeout(gnpTimer[a]); gnpTimer[a] = setTimeout(() => flushGnp(a), 1300);
      return true;
    }
    if (tech === 'upkick') { if (landed) later(delay, () => say('rex', 'upkick_L', { a }, 2)); return true; }
    if (tech === 'backflip') { say('rex', 'backflip', { a }, 2); return true; }
    if (SPEC.includes(tech)) {
      flushStrikes(a);
      later(delay, () => say('rex', tech + (landed ? '_L' : '_M'), { a, tech }, landed ? 3 : 2, { maxAge: 5000 }));
      if (ctx[a ? 'blue' : 'red']?.style === 'kung_fu' && !flags.kfNina && Math.random() < 0.6) { flags.kfNina = 1; later(delay + 400, () => say('nina', 'kungfuNina', { a }, 1)); }
      return true;
    }
    if ((tech === 'flying_knee' || tech === 'spinning_back_kick') && landed) { flushStrikes(a); later(delay, () => say('rex', tech + '_L', { a }, e.big ? 3 : 2)); return true; }
    if (tech === 'side_kick' && landed && Math.random() < 0.4) { flushStrikes(a); say('rex', 'side_kick', { a, tech }, 1); return true; }
    return false;
  }
  function flushGnp(a) {
    const buf = gnpBuf[a]; gnpBuf[a] = []; if (!buf.length) return;
    const landed = buf.filter(e => e.outcome === 'landed');
    if (landed.length >= 3) say('rex', 'gnpBurst', { a, n: landed.length }, 2);
    else if (landed.length && Math.random() < 0.6) say('rex', 'gnpOne', { a, tech: landed[landed.length - 1].tech }, 1);
  }
  function blitzLine(a) {
    const now = performance.now();
    if (now - (flags['bz' + a] || -1e9) < 9000 || now - (flags.bzAny || -1e9) < 4000) return;
    flags['bz' + a] = flags.bzAny = now; flags['bzN' + a] = (flags['bzN' + a] || 0) + 1;
    if (flags['bzN' + a] === 2 && !flags['rng' + a]) { flags['rng' + a] = 1; say('nina', 'rangeNina', { a }, 1); }
    else say('rex', 'blitz', { a }, 1);
  }
  const GRANK = { guard: 0, half: 1, side: 2, mount: 3, back: 4 };
  function posLine(bank, a) {
    const now = performance.now();
    if (now - (flags.posAt || -1e9) < 1400) return;
    flags.posAt = now; say('rex', bank, { a }, bank === 'gp_mount' || bank === 'gp_back' || bank === 'reversal' ? 2 : 1);
  }
  function posEvent(e, a) {
    const tech = e.tech || e.type, gp = e.gpos ?? e.to ?? null, ok = e.outcome == null || e.outcome === 'success' || e.outcome === 'reversal';
    flags.posEvAt = performance.now();
    if (!ok) return;
    if (tech === 'take_back' || gp === 'back') return posLine('gp_back', a);
    if (tech === 'bridge_escape' || tech === 'reversal') return posLine(e.outcome === 'reversal' || e.reversal || tech === 'reversal' ? 'reversal' : 'bridge', a);
    if (tech === 'pass_guard' && gp && B['gp_' + gp]) return posLine('gp_' + gp, a);
  }
  /** frame-driven: ground position changes and blitz entries (works whatever events the sim emits) */
  function watchFrames(fightT) {
    const fr = frameAt(fightT); if (!fr) return;
    const f = fr.f;
    const top = f[0].pos === 'ground_top' ? 0 : f[1].pos === 'ground_top' ? 1 : -1;
    const gp = top >= 0 ? (f[top].gpos ?? f[1 - top].gpos ?? (f[1 - top].pos === 'ground_back' ? 'back' : 'guard')) : null;
    const prev = flags.gp, jump = flags.gpT == null || Math.abs(fightT - flags.gpT) > 1.2;
    flags.gp = { top, gp }; flags.gpT = fightT;
    if (!jump && prev && top >= 0 && prev.top >= 0 && performance.now() - (flags.posEvAt || -1e9) > 1500) {
      if (prev.top !== top) { if (performance.now() - (flags.sweepAt || -1e9) > 2500) posLine('reversal', top); }
      else if (gp !== prev.gp) {
        const up = (GRANK[gp] ?? 0) > (GRANK[prev.gp] ?? 0);
        if (up && B['gp_' + gp]) posLine('gp_' + gp, top);
        else if (!up) posLine(gp === 'guard' ? 'gp_guard' : 'bridge', gp === 'guard' ? top : 1 - top);
      }
    }
    // blitz: a fighter closing > 2.8 m/s over 0.3 s into punching/kicking range while both stand
    if (fightT - (flags.bzT ?? -9) >= 0.25) {
      flags.bzT = fightT;
      const p0 = frameAt(fightT - 0.3);
      if (p0 && f[0].pos === 'stand' && f[1].pos === 'stand' && p0.f[0].pos === 'stand' && p0.f[1].pos === 'stand') {
        for (let i = 0; i < 2; i++) {
          const o = 1 - i, ux = p0.f[o].x - p0.f[i].x, uz = p0.f[o].z - p0.f[i].z, l = Math.hypot(ux, uz) || 1;
          const v = ((f[i].x - p0.f[i].x) * ux + (f[i].z - p0.f[i].z) * uz) / l / 0.3;
          const dNow = Math.hypot(f[o].x - f[i].x, f[o].z - f[i].z);
          if (v > 2.8 && dNow < 1.5 && l > 1.7) { if (Math.random() < 0.55) blitzLine(i); }
        }
      }
    }
  }

  /* ---- v2: the pre-fight show (desk → backstage red → backstage blue → desk storylines → cage) ---- */
  const RW = ['zero', 'one', 'two', 'three'];
  const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const clk = (t) => { t = Math.max(0, +t || 0); return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); };
  const lower1 = (x) => String(x || '').charAt(0).toLowerCase() + String(x || '').slice(1);
  function lfPhrase(s) {
    const opp = cap(ctx.nameOf?.(s.oppId) || 'his opponent'), r = RW[s.round] || s.round;
    const dec = ['DEC', 'SPLIT', 'DRAW'].includes(s.method), det = String(s.detail || '').toLowerCase();
    if (s.res === 'L' && !dec) return s.method === 'SUB' ? `got caught in ${opp}'s ${det || 'submission'} in round ${r}` : `got caught by ${opp}'s ${det && det !== 'punches' ? det : 'shots'} in round ${r}`;
    if (s.res === 'L') return `dropped a ${det || 'decision'} to ${opp}`;
    if (s.res === 'D') return `fought ${opp} to a draw`;
    if (dec) return `beat ${opp} on the cards, ${det || 'a decision'}`;
    return `beat ${opp} by ${s.method === 'SUB' ? 'submission' : s.method === 'TKO' ? 'TKO' : 'knockout'}${det ? ', ' + (s.method === 'SUB' ? 'a ' : '') + det + ',' : ''} ${s.time != null ? 'at ' + clk(s.time) + ' of' : 'in'} round ${r}`;
  }
  function deltaTalk(b) {
    const d = Object.entries(b?.attrDelta || {}).filter(([, v]) => Math.abs(v) >= 1).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 2);
    if (!d.length) return '';
    return d.map(([k, v]) => `${(ATTR_LABEL[k] || k).toLowerCase()} ${v > 0 ? 'up' : 'down'} ${Math.abs(Math.round(v))}`).join(' and ');
  }
  function bestAttr(f) { const e = Object.entries(f.attrs || {}).sort((a, b) => b[1] - a[1])[0]; return e ? [ATTR_LABEL[e[0]] || e[0], e[1]] : ['heart', 80]; }
  function recTxt(f) { const r = f.record || {}; return `${r.w ?? 0} and ${r.l ?? 0}${r.d ? ', with ' + r.d + ' draw' + (r.d > 1 ? 's' : '') : ''}`; }
  function formTxt(b) { const fm = Array.isArray(b?.form) ? b.form : String(b?.form || '').split(''); const w = fm.filter(x => x === 'W').length; return fm.length ? `${w} wins in the last ${fm.length}` : ''; }
  function firstNote(b, oppId) { const d = b?.dossiers?.[oppId]; return d?.notes?.length ? d.notes[0] : null; }
  /** the standings line for this bout (v4): "VORTEX is 9-2 today, second in the division; win this and he's in the finale" */
  function divLine(both = false) {
    const D = ctx?.div; if (!D?.rows?.[0] || !D?.rows?.[1]) return '';
    const ORD = ['', 'top of the division', 'second in the division', 'third in the division', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
    const one = (i) => { const x = D.rows[i]; return `${nm(i)} is ${x.w} and ${x.l}${x.d ? ' with ' + x.d + ' drawn' : ''} today, ${ORD[x.rank] || 'number ' + x.rank}${x.rank > 3 && x.rank <= 8 ? ' in the table' : ''}${D.stakes?.[i] ? '; ' + D.stakes[i] : ''}.`; };
    const k = D.rows[0].rank <= D.rows[1].rank ? 0 : 1;
    return both ? one(k) + ' ' + one(1 - k) : one(k);
  }
  function buildSegment(seg, info) {
    const L = [], R = (text, gfx) => L.push(['rex', text, gfx]), N = (text, gfx) => L.push(['nina', text, gfx]);
    const r = nm(0), bl = nm(1);
    if (seg === 'open') {
      R(pickOne([`Welcome in to AI Sports! I'm Rex Calloway, alongside Dr. Nina Volt, and tonight it's ${r} against ${bl}.`, `Good evening and welcome to AI Fight Night. Rex Calloway here with Dr. Nina Volt. ${r} and ${bl}, coming up!`, `We are live from the cage! Rex Calloway, Dr. Nina Volt, and a cracker for you: ${r} versus ${bl}.`]), { kind: 'open' });
      const hh = info.h2h, st = (info.storylines || []).find(x => x.kind === 'streak');
      const sl = divLine();
      if (ctx.title) N(`And it is for the belt, Rex. The Season Finale: five rounds for the AI Sports championship of the world.`, { kind: 'open' });
      else if (ctx.main) N(`It's the main event, Rex. Five rounds, and the division table is watching.${sl ? ' ' + sl : ''}`, { kind: 'form' });
      else if (sl && Math.random() < 0.5) N(sl, { kind: 'form' });
      else if (hh?.meetings) N(`And it's a rematch, Rex. They've met ${hh.meetings === 1 ? 'once' : hh.meetings + ' times'} before, and both brains remember every second of it.`, { kind: 'h2h' });
      else if (st) N(`${st.text} Styles make fights, Rex.`, { kind: 'open' });
      else N(`${STYLE_LABEL[ctx.red.style] || 'Striker'} against ${(STYLE_LABEL[ctx.blue.style] || 'striker').toLowerCase()}. Styles make fights, Rex.`, { kind: 'open' });
      return L;
    }
    if (seg === 'red' || seg === 'blue') {
      const c = seg === 'blue' ? 1 : 0, X = nm(c), f = c ? ctx.blue : ctx.red, b = info.brains?.[c], lf = info.last?.[c], camp = b?.camp, corner = c ? 'blue' : 'red';
      const oppId = (c ? ctx.red : ctx.blue).id;
      R(pickOne([`Let's go backstage to the ${corner} corner prep bay. The crew are bolting ${X}'s armour on right now.`, `Backstage now, ${corner} corner. ${X} is up on the gantry and the tech crew are torquing every bolt.`, `Here's a look behind the curtain. ${X} on the rig in the ${corner} corner, armour going on.`]), { kind: 'syscheck', corner: c });
      if (b) N(pickOne([`Systems check is green. ${X}'s brain has logged ${b.fights} fights now, ${Math.round(b.xp || 0).toLocaleString('en-US')} experience points.`, `The diagnostics wall tells the story: ${b.fights} fights of data in that brain${formTxt(b) ? ', ' + formTxt(b) : ''}.`]), { kind: 'syscheck', corner: c });
      else { const [k, v] = bestAttr(f); N(`Systems check looks clean. ${X}'s standout rating is ${k.toLowerCase()} at ${v}.`, { kind: 'syscheck', corner: c }); }
      if (lf) R(`Last time out, ${X} ${lfPhrase(lf)}.`, { kind: 'last', corner: c });
      else R(`${X} comes in at ${recTxt(f)}.`, { kind: 'last', corner: c });
      if (camp) {
        const dt = deltaTalk(b);
        if (lf?.res === 'L') N(`So the camp was all about ${campLabel(camp.focus).toLowerCase()}, Rex. ${camp.text || ''}`, { kind: 'learned', corner: c });
        else N(`Off the back of that, the camp went to ${campLabel(camp.focus).toLowerCase()}.${dt ? ` The model has his ${dt} since he joined the league.` : ''}`, { kind: 'learned', corner: c });
      } else if (f.personality?.catchphrases?.length) N(`${X} has a saying: "${pickOne(f.personality.catchphrases)}"`, { kind: 'syscheck', corner: c });
      const note = firstNote(b, oppId);
      if (note) N(`And his agent already has a file on ${cap(ctx.nameOf?.(oppId))}: "${note}"`, { kind: 'dossier', corner: c });
      else R(pickOne([`Off the rig and onto the pads now. Listen to the snap on those shots.`, `The coach robot is holding pads and ${X} is letting them go.`, `Now the pad work. Everything looks sharp for ${X}.`]), { kind: 'syscheck', corner: c });
      return L;
    }
    if (seg === 'story') {
      const last = info.last || [], br = info.brains || [];
      const order = last[1]?.res === 'L' && last[0]?.res !== 'L' ? [1, 0] : [0, 1];
      R(pickOne(['Back to the desk, and let\'s get into the storylines.', 'Back with you cageside. Nina, plenty to talk about here.', 'Right, the storylines. And there are a few.']), { kind: 'last', corner: order[0] });
      order.forEach((c, k) => {
        const X = nm(c), lf = last[c], b = br[c], camp = b?.camp, dt = deltaTalk(b);
        if (lf) R(k === 0 ? `Last time out ${X} ${lfPhrase(lf)}. Nina, what's changed?` : `And ${X}? ${X} ${lfPhrase(lf)}. What's the read?`, { kind: 'last', corner: c });
        else R(k === 0 ? `Start with ${X}. ${recTxt(c ? ctx.blue : ctx.red)}. Nina, what are you looking for?` : `And ${X}?`, { kind: 'form', corner: c });
        if (camp) N(`${k === 0 ? 'His' : 'For ' + X + ', the'} camp was all about ${campLabel(camp.focus).toLowerCase()}, Rex${dt ? `, and his brain data shows ${dt} since he joined the league.` : `. ${camp.text || ''}`}`, { kind: 'learned', corner: c });
        else { const sl = (info.storylines || []).find(x => x.kind === 'learned' && x.who === (c ? 'blue' : 'red')); if (sl) N(sl.text, { kind: 'learned', corner: c }); else N(`The key number for ${X}: ${attrEdge(c)}.`, { kind: 'form', corner: c }); }
      });
      const hh = info.h2h;
      if (hh?.meetings) {
        R(`And these two have history. ${hh.meetings === 1 ? 'One previous meeting' : hh.meetings + ' previous meetings'}: ${r} ${hh.a}, ${bl} ${hh.b}${hh.draws ? ', ' + hh.draws + ' drawn' : ''}.`, { kind: 'h2h' });
        const c = Math.random() < 0.5 ? 0 : 1, note = firstNote(br[c], (c ? ctx.red : ctx.blue).id) || firstNote(br[1 - c], (c ? ctx.blue : ctx.red).id);
        if (note) N(`And they remember it. One of the agents has this in its notes: "${note}"`, { kind: 'dossier', corner: firstNote(br[c], (c ? ctx.red : ctx.blue).id) ? c : 1 - c });
      } else {
        R(`These two have never shared a cage, so tonight it's all scouting data.`, { kind: 'h2h' });
        N(`${STYLE_LABEL[ctx.red.style] || 'Striker'} against ${(STYLE_LABEL[ctx.blue.style] || 'striker').toLowerCase()}, Rex. Both agents have been studying the tape.`, { kind: 'h2h' });
      }
      const stand = (info.storylines || []).find(x => x.kind === 'standings');
      const extra = (info.storylines || []).filter(x => x.kind === 'streak' || x.kind === 'title' || x.kind === 'rank');
      if (stand) N(stand.text, { kind: 'form' }); else { const dl = divLine(true); if (dl) N(dl, { kind: 'form' }); }
      if (extra[0]) R(extra[0].text, { kind: 'form' });
      return L;
    }
    if (seg === 'f_open') {
      const D = ctx.div?.rows || [], ch = ctx.red.champion ? 0 : ctx.blue.champion ? 1 : (D[1]?.champion ? 1 : 0);
      R(pickOne([`Welcome to the Season Finale! Rex Calloway with Dr. Nina Volt, and after a full day of fights, it all comes down to this: ${nm(ch)} against ${nm(1 - ch)}, for the belt.`, `This is it. The last fight of the day, the only one with the belt on the line. ${nm(ch)} defends against ${nm(1 - ch)}.`]), { kind: 'finale' });
      N(`Five rounds, Rex. ${nm(ch)} has held the belt all day while the division fought for this shot, and ${nm(1 - ch)} earned it${D[1 - ch] ? `, going ${D[1 - ch].w} and ${D[1 - ch].l} today` : ''}.`, { kind: 'finale' });
      return L;
    }
    if (seg === 'f_table') {
      const T = (ctx.div?.table || []).slice(0, 4);
      R(`Let's look at how the day went. The division table, going into the finale.`, { kind: 'table' });
      if (T[0]) N(`${cap(ctx.nameOf?.(T[0].id) || T[0].id)} finished top with ${T[0].pts} points, ${T[0].w} and ${T[0].l}${T[0].champion ? ', and he is the champion as well' : ''}.`, { kind: 'table' });
      if (T[1]) N(`${cap(ctx.nameOf?.(T[1].id) || T[1].id)} was second on ${T[1].pts}${T[2] ? `, ${cap(ctx.nameOf?.(T[2].id) || T[2].id)} third on ${T[2].pts}` : ''}.`, { kind: 'table' });
      R(`Only the top two made it to the title fight. Everybody else starts again at midnight.`, { kind: 'table' });
      return L;
    }
    if (seg === 'f_stakes') {
      const st = ctx.div?.stakes || [];
      R(`So what's on the line? ${nm(0)}: ${st[0] || 'everything'}.`, { kind: 'stakes' });
      N(`And ${nm(1)}: ${st[1] || 'everything'}. Five rounds, ninety seconds each, three judges if it goes the distance.`, { kind: 'stakes' });
      return L;
    }
    if (seg === 'wrap') {
      const W = info.champion, w = info.wrap; if (!W || !w) return L;
      const n = cap(W.name);
      R(w.changed ? `And that's the season! We have a NEW CHAMPION: ${n} takes the belt!` : `And that's the season! ${n} is still the champion of the world!`, { kind: 'wrap' });
      const T = (w.table || []).slice(0, 3);
      if (T.length) N(`The final table: ${T.map(r => `${cap(ctx.nameOf?.(r.id) || r.id)} on ${r.pts ?? 0}`).join(', ')}.`, { kind: 'wrap' });
      R(`At midnight the table resets, and every brain takes what it learned into season ${(w.season ?? 0) + 1}. Good night from the AI Sports desk!`, { kind: 'wrap' });
      return L;
    }
    if (seg === 'cage') {
      R(pickOne([`The fighters are in the cage now, getting loose. Predictions lock in ${Math.max(5, Math.round(info.secsLeft || 15))} seconds!`, `Into the Octagon they go. Last call on predictions!`, `Here they are, warming up in their corners. Get those picks in before the walkouts.`]), { kind: 'cage' });
      const odds = ctx.odds?.markets?.find(m => m.id === 'winner');
      if (odds) { const fav = odds.outcomes[0].p >= odds.outcomes[1].p ? 0 : 1; N(`The market likes ${nm(fav)} at ${Math.round(odds.outcomes[fav].p * 100)} percent. I'd be careful, Rex.`, { kind: 'cage' }); }
      else N(`The edge on paper: ${nm(0)} has ${attrEdge(0)}.`, { kind: 'cage' });
      return L;
    }
    if (seg === 'table') {
      const T = (info.table || []).slice(0, 3), nmId = (id) => cap(ctx.nameOf?.(id) || id);
      if (!T.length) return L;
      R(`Let's check the division table after that result.`, { kind: 'table' });
      N(`${nmId(T[0].id)} is top on ${T[0].pts} points${T[1] ? `, ${nmId(T[1].id)} second on ${T[1].pts}` : ''}${T[2] ? `, ${nmId(T[2].id)} third` : ''}.`, { kind: 'table' });
      const wr = info.winnerId != null ? (info.table || []).find(r => r.id === info.winnerId) : null;
      if (wr) R(`And ${nmId(wr.id)} sits number ${wr.rank} now${wr.rank <= 2 ? ', right in the finale spot' : wr.rank <= 4 ? ', right in the title picture' : ''}.`, { kind: 'table' });
      return L;
    }
    if (seg === 'fotd') {
      const f = info.fotd; if (!f || !info.winner) return L;
      const how = f.method === 'SUB' ? 'the submission' : f.method === 'KO' ? 'the knockout' : 'the stoppage';
      R(pickOne([`Before we move on, the fight of the night so far. ${cap(info.winner)} against ${cap(info.loser)}.`, `Earlier tonight: the finish of the night so far, ${cap(info.winner)} over ${cap(info.loser)}.`]), null);
      N(`Watch ${how}${f.detail ? ', ' + String(f.detail).toLowerCase() : ''}, round ${RW[f.round] || f.round}. That's the one to beat.`, null);
      return L;
    }
    if (seg === 'hl') {
      const hl = info.hl; if (!hl) return L;
      if (info.first) R(pickOne(["Let's look back at the big moments.", 'Here are your highlights.', "Let's run it back."]), null);
      const tx = hl.text.replace(/\b([A-Z]{2,})\b/g, (m) => cap(m));
      (Math.random() < 0.6 ? R : N)(pickOne([`Watch this: ${tx}.`, `Slow it down. ${tx}.`, `Here it is again: ${tx}.`, `${tx}. Look at the timing on that.`]), null);
      return L;
    }
    if (seg === 'breakdown') {
      const Rz = info.result; if (!Rz) return L;
      const w = Rz.winner, st = info.stats;
      if (w == null) { R(`Let's break it down. A draw, and neither brain will be happy with that.`, { kind: 'verdict' }); return L; }
      const W = nm(w), Lo = nm(1 - w), dec = ['DEC', 'SPLIT', 'DRAW'].includes(Rz.method), det = String(Rz.detail || '').toLowerCase();
      R(`Let's break it down. ${W} gets it done by ${dec ? det || 'decision' : (Rz.method === 'SUB' ? 'submission' : Rz.method === 'TKO' ? 'TKO' : 'knockout') + (det ? ', ' + (Rz.method === 'SUB' ? 'a ' : '') + det + ',' : '')}${dec ? '' : ` at ${clk(Rz.time)} of round ${RW[Rz.round] || Rz.round}`}.`, { kind: 'verdict' });
      if (st) N(`The numbers back it up: ${W} landed ${st[w].sigLanded} significant strikes to ${st[1 - w].sigLanded}${st[w].td ? `, with ${st[w].td} takedown${st[w].td > 1 ? 's' : ''}` : ''}${st[w].kd ? ` and ${st[w].kd} knockdown${st[w].kd > 1 ? 's' : ''}` : ''}.`, { kind: 'stats' });
      const mom = (info.moments || []).filter(m => m.sc >= 40)[0] || (info.moments || [])[0];
      if (mom) R(`The turning point for me: ${mom.text.replace(/\b([A-Z]{2,})\b/g, (m) => cap(m))}.`, { kind: 'moments' });
      N(`For ${Lo}, it's back to camp. I'd expect that brain to put ${info.campGuess || 'defence'} at the top of the list before the next one.`, { kind: 'verdict' });
      if (ctx.title) R((info.nextFor?.[w] === 'NEW CHAMPION') ? `And we have a NEW CHAMPION! ${W} takes the belt!` : `And ${W} keeps the belt. Who's next?`, { kind: 'verdict' });
      else R(pickOne([`${W} moves up the rankings with that one. Both brains will remember tonight.`, `A big win for ${W}. And remember, these agents learn. The rematch would look different.`]), { kind: 'verdict' });
      return L;
    }
    return L;
  }

  /* ---- public API ---- */
  const api = {
    get voiceOn() { return voiceOn; },
    setVoiceOn(v) { voiceOn = !!v; localStorage.setItem(VK, voiceOn ? '1' : '0'); if (!voiceOn && synth) { try { synth.cancel(); } catch {} } },
    setMuted(m) { muted = !!m; if (muted && synth) { try { synth.cancel(); } catch {} } },
    reset(c) {
      ctx = c; used = new Set(); queue = []; flags = {}; walkTimers.forEach(clearTimeout); walkTimers = []; strikeBuf[0] = []; strikeBuf[1] = []; gnpBuf[0] = []; gnpBuf[1] = [];
      gen++; speaking = null; clearTimeout(fallbackTimer); if (synth) { try { synth.cancel(); } catch {} }
      onLowerThird && onLowerThird(null);
    },
    setOdds(o) { if (ctx) ctx.odds = o; },
    /** a fight event reaching the live clock */
    event(e) {
      if (!ctx) return;
      const a = e.actor ?? 0;
      switch (e.type) {
        case 'strike': {
          if (strikeV2(e, a)) break;
          strikeBuf[a].push(e);
          if (e.big && e.outcome === 'landed') { flushStrikes(a); break; }
          clearTimeout(flushTimer[a]); flushTimer[a] = setTimeout(() => flushStrikes(a), 850);
          break;
        }
        case 'rocked': if (performance.now() - (flags['rk' + a] || -1e9) < 6000) break; flags['rk' + a] = performance.now(); flushStrikes(e.by ?? 1 - a); say('rex', 'rocked', { a: e.by ?? 1 - a }, 3); break;
        case 'knockdown': strikeBuf[e.by ?? 1 - a] = []; say('rex', 'knockdown', { a: e.by ?? 1 - a, tech: e.tech }, 3); break;
        case 'recover': say('rex', 'recover', { a: 1 - a }, 2); break;
        case 'clinch': say(Math.random() < 0.7 ? 'rex' : 'nina', 'clinch', { a }, 1); break;
        case 'clinch_break': if (Math.random() < 0.35) say('rex', 'clinchBreak', { a }, 0); break;
        case 'takedown': say('rex', e.outcome === 'success' ? 'tdWin' : 'tdStuff', { a, tech: e.tech }, e.outcome === 'success' ? 2 : 1); break;
        case 'sweep': flags.sweepAt = performance.now(); say('rex', 'sweep', { a }, 2); break;
        case 'stand_up': say('rex', 'standUp', { a }, 1); break;
        case 'scramble': say('rex', 'scramble', { a }, 1); break;
        case 'sub_attempt':
          say('rex', 'subAttempt', { a, tech: e.tech }, 2);
          if (e.outcome === 'escaped') setTimeout(() => say('rex', 'subEscape', { a, tech: e.tech }, 2), Math.min(4000, (e.dur || 3) * 1000));
          break;
        case 'stoppage': {
          const w = e.winner ?? 0;
          if (e.method === 'SUB') say('rex', 'tap', { a: w, tech: ctx.fight.result?.detail?.toLowerCase() }, 4, { maxAge: 9000 });
          else say('rex', 'stoppage', { a: w }, 4, { maxAge: 9000 });
          setTimeout(() => say('nina', 'resultNina', { a: w }, 3, { maxAge: 9000 }), 400);
          break;
        }
        case 'taunt': say('rex', 'taunt', { a }, 1); break;
        case 'tactic': if (e.text) say('nina', 'tacticNina', { a, x: e.text }, 1); break;
        case 'thought':
          if (!e.text) break;
          if (isMemoryThought(e)) {
            if (performance.now() - (flags.memAt || -1e9) > 7000 && Math.random() < 0.85) { flags.memAt = performance.now(); say('nina', 'memoryNina', { a, x: e.text }, 1, { maxAge: 6000 }); if (Math.random() < 0.3) say('rex', 'memoryRex', { a }, 0); }
          } else if (Math.random() < 0.32) say('nina', 'thoughtNina', { a, x: e.text }, 0);
          break;
        case 'blitz': blitzLine(a); break;
        case 'backflip': case 'evade': if (e.tech === 'backflip' || e.type === 'backflip') say('rex', 'backflip', { a }, 2); break;
        case 'pass_guard': case 'take_back': case 'position': case 'gpos': case 'transition': case 'bridge_escape': case 'reversal': posEvent(e, a); break;
        case 'grapple': posEvent(e, a); break;
        case 'round_start': api.clearAnnouncer(); say('rex', e.round === 2 ? 'roundStart2' : 'roundStart1', {}, 4); break;
        case 'round_end': if (ctx.fight.result?.method && (e.round === 1 || ['DEC', 'SPLIT', 'DRAW'].includes(ctx.fight.result.method))) say('rex', 'roundEnd', { round: e.round }, 3); break;
      }
    },
    /** per frame during the fight; drives round context, stamina, and lull filler */
    tick(fightT) {
      if (!ctx || fightT == null) { pump(); return; }
      const RS = ctx.fight.roundSecs || ROUND_SECS, round = Math.max(1, Math.ceil(fightT / RS - 1e-9)), rt = fightT - (round - 1) * RS;
      const finished = fightT >= ctx.fight.duration;
      if (!finished) {
        watchFrames(fightT);
        if (rt >= RS - 30 && rt < RS - 28.5 && !flags['t30' + round]) { flags['t30' + round] = 1; say('rex', 't30', { round }, 1); }
        if (rt >= RS - 10 && rt < RS - 8.5 && !flags['t10' + round]) { flags['t10' + round] = 1; say('rex', 't10', { round }, 2); }
        const fr = frameAt(fightT);
        if (fr) for (let i = 0; i < 2; i++) if (fr.f[i].sta < 32 && !flags['sta' + i]) { flags['sta' + i] = 1; say('nina', 'stamina', { a: i, x: Math.round(fr.f[i].sta) }, 1); }
        if (!speaking && !queue.length && performance.now() - lastLineAt > 2400 && rt > 3) this.filler(fightT);
      }
      pump();
    },
    filler(fightT) {
      const a = Math.random() < 0.5 ? 0 : 1, A = ctx[a ? 'blue' : 'red'];
      if (Math.random() < 0.45) return say('rex', 'fillerRex', { a }, 0);
      const s = statsAt(fightT);
      const opts = [
        () => say('nina', 'ninaEdge', { a, x: attrEdge(a) }, 0),
        () => say('nina', 'ninaStats', { a, x: `${s[a].sigL} of ${s[a].sigA} landed for ${nm(a)}, ${s[1 - a].sigL} of ${s[1 - a].sigA} for ${nm(1 - a)}` }, 0),
        () => say('nina', 'ninaRecord', { a, x: `${A.record.w} wins and ${A.record.l} losses` }, 0),
        () => say('nina', 'ninaCatch', { a, cpi: Math.floor(Math.random() * (A.personality?.catchphrases?.length || 1)) }, 0),
        () => say('nina', 'ninaOrigin', { a, x: A.origin }, 0),
        () => say('nina', 'ninaReach', { a, x: reachFor(A).label.replace('"', '-inch') }, 0),
        () => say('nina', 'ninaIQ', { a, x: A.attrs.fightIQ }, 0),
        () => say('nina', 'ninaHeart', { a, x: A.attrs.heart }, 0),
        () => say('nina', 'fillerNina', { a }, 0),
        () => say('nina', A.style === 'kung_fu' ? 'kungfuNina' : 'rangeNina', { a }, 0),
      ];
      opts[Math.floor(Math.random() * opts.length)]();
    },
    /** chatter during the preview phase (called every ~8 s) */
    previewTalk(k) {
      if (!ctx) return;
      const odds = ctx.odds?.markets?.find(m => m.id === 'winner');
      const fav = odds ? (odds.outcomes[0].p >= odds.outcomes[1].p ? 0 : 1) : 0;
      const p = odds ? Math.round(odds.outcomes[fav].p * 100) + ' percent' : 'a slight edge';
      const seq = [
        () => say('rex', 'preview', {}, 0, { maxAge: 9000 }),
        () => say('nina', 'previewNina', { a: k % 3 === 1 ? fav : k % 2, fav: nm(fav), x: k % 3 === 1 ? p : attrEdge(k % 2) }, 0, { maxAge: 9000 }),
      ];
      seq[k % 2]();
    },
    /** the walkout: Vince's full introductions. `left` = seconds of walkout remaining. */
    walkout(total, elapsed, title, rounds = title ? 5 : 3, wopts = {}) {
      const main = !!wopts.main && !title;
      const RWD = ['zero', 'one', 'two', 'three', 'four', 'five'][rounds] || String(rounds);
      if (!ctx) return;
      const R = ctx.red, Bl = ctx.blue, lines = [];
      const V = (text, sayText, lower) => lines.push({ speaker: 'vince', text, say: sayText, pri: 5, lower });
      const intro = (f, corner) => {
        const h = heightFor(f), r = f.record;
        const stretch = (s) => s.replace(/([AEIOU])/i, '$1$1$1');
        const name = f.name.toUpperCase();
        const lt = { corner, name: f.name, nickname: f.nickname, first: f.first, record: `${r.w}-${r.l}${r.d ? '-' + r.d : ''}`, origin: f.origin, style: STYLE_LABEL[f.style], height: h.label, champion: f.champion, rank: f.rank };
        const rec = `${r.w} wins, ${r.l} ${r.l === 1 ? 'loss' : 'losses'}${r.d ? ', ' + r.d + (r.d === 1 ? ' draw' : ' draws') : ''}`;
        if (total >= 20) {
          V(`Fighting out of the ${corner} corner... from ${f.origin}...`, undefined, lt);
          V(`Standing ${h.label.replace("'", ' foot ').replace('"', '')}, ${rec}...${f.champion ? ' the reigning, defending champion...' : ''}`, undefined, lt);
        } else V(`In the ${corner} corner, ${rec}...`, undefined, lt);
        V(`${(f.first || '').toUpperCase()} “${(f.nickname || '').toUpperCase()}” ${stretch(name)}!`, `${f.first || ''}, ${f.nickname || ''}, ${cap(f.name)}!`, lt);
      };
      walkTimers.forEach(clearTimeout); walkTimers = [];
      queue = queue.filter(l => l.speaker !== 'vince');
      if (total < 20) { // ?fast: no time for the walk, just the introductions
        intro(R, 'red'); intro(Bl, 'blue');
        const skip = Math.floor(lines.length * Math.min(0.95, elapsed / total));
        lines.slice(skip).forEach(l => push(l));
        return;
      }
      // the 60 s walk (viewer: blue 0-24, red 24-48, instructions + face-off 48-60), scaled to the phase.
      // Each line is booked at its moment and dropped if it can't start inside its window; late joiners skip what's past.
      const sc = total / 60, e60 = elapsed / sc, me = ctx;
      const at = (T, win, f) => {
        if (T < e60 - 0.5) return;
        const ms = Math.max(0, (T - e60) * sc * 1000);
        walkTimers.push(setTimeout(() => { if (ctx === me) f(performance.now() + win * sc * 1000); }, ms));
      };
      const VV = (text, sayText, lower, dl) => push({ speaker: 'vince', text, say: sayText, pri: 5, lower, deadline: dl, tag: 'walk' });
      const RX = (who, text, dl, o = {}) => push({ speaker: who, text, pri: 2, maxAge: 9000, deadline: dl, tag: 'walk', ...o });
      const rec = (f) => { const r = f.record; return `${r.w} wins, ${r.l} ${r.l === 1 ? 'loss' : 'losses'}${r.d ? ', ' + r.d + (r.d === 1 ? ' draw' : ' draws') : ''}`; };
      const ltOf = (f, corner) => { const h = heightFor(f), r = f.record; return { corner, name: f.name, nickname: f.nickname, first: f.first, record: `${r.w}-${r.l}${r.d ? '-' + r.d : ''}`, origin: f.origin, style: STYLE_LABEL[f.style], height: h.label, champion: f.champion, rank: f.rank }; };
      const stretch = (x) => x.replace(/([AEIOU])/i, '$1$1$1');
      const announce = (f, corner, T) => {
        const lt = ltOf(f, corner);
        at(T, 7, (dl) => VV(`Fighting out of the ${corner} corner... from ${f.origin}... ${rec(f)} today...${f.champion ? (title ? ' the reigning, defending champion of the world...' : ' the reigning champion of the world...') : ''}`, undefined, lt, dl));
        at(T + 0.3, 11, (dl) => VV(`${(f.first || '').toUpperCase()} “${(f.nickname || '').toUpperCase()}” ${stretch(f.name.toUpperCase())}!`, `${f.first || ''}, ${f.nickname || ''}, ${cap(f.name)}!`, lt, dl));
      };
      const walkLine = (f) => f.personality?.walkoutLine || f.personality?.catchphrases?.[0] || '';
      at(0.2, 6, (dl) => VV(title ? `Ladies and gentlemen... this is the SEASON FINALE, ${RWD} rounds, for the AI Sports championship of the world!` : main ? `Ladies and gentlemen... this is the main event of the card, scheduled for ${RWD} rounds!` : `Ladies and gentlemen... this contest is scheduled for ${RWD} rounds!`, title ? `Ladies and gentlemen. This is the Season Finale. ${cap(RWD)} rounds, for the A.I. Sports championship of the world!` : main ? `Ladies and gentlemen. This is the main event of the card, scheduled for ${RWD} rounds!` : `Ladies and gentlemen. This contest is scheduled for ${RWD} rounds!`, null, dl));
      // blue walks first
      at(4.6, 4, (dl) => RX('rex', pickOne([`Here comes ${cap(Bl.name)}! The blue corner walks first.`, `Pyro at the tunnel, and out comes ${cap(Bl.name)}!`, `There's ${cap(Bl.name)}, team in tow, flag flying. Listen to this crowd.`]), dl));
      if (walkLine(Bl)) at(7.2, 3, (dl) => RX('nina', `He's been saying it all week: "${walkLine(Bl)}"`, dl));
      at(10.6, 4, (dl) => RX('rex', pickOne([`Down at the steps, referee ${REFEREE} checks the gloves.`, `Bottom of the steps. ${REFEREE} with the pre-fight check: gloves first.`]), dl));
      at(13.4, 3, (dl) => RX('nina', pickOne(['Pat-down, then the scanner. Nothing hidden in there.', "Scanner sweep... clean. He's cleared to fight."]), dl));
      at(16.6, 3, (dl) => RX('rex', `Up the steps, through the gate, ${cap(Bl.name)} is in the cage!`, dl));
      announce(Bl, 'blue', 19.4);
      // then red (the champion walks second)
      at(28.4, 4, (dl) => RX('rex', R.champion ? pickOne([`And here... comes... the champion! ${cap(R.name)}!`, `Bigger fireworks for this one. The champion, ${cap(R.name)}!`]) : pickOne([`And now ${cap(R.name)}, out of the red corner!`, `Here's ${cap(R.name)}, the red corner, and the place is on its feet.`]), dl, { lower: null }));
      if (title) at(31, 3, (dl) => RX('nina', "That's the belt going in ahead of him. Somebody leaves with it tonight.", dl));
      else if (walkLine(R)) at(31.2, 3, (dl) => RX('nina', `${cap(R.name)}'s walkout line: "${walkLine(R)}"`, dl));
      at(35.2, 4, (dl) => RX('rex', pickOne([`${REFEREE} again. Gloves, pat-down, the scanner.`, `Same routine for ${cap(R.name)}: gloves, pat-down, scanner.`]), dl));
      at(39.6, 3, (dl) => RX('nina', pickOne(['Clean. Into the cage he goes.', 'All clear. Look at him take those steps.']), dl));
      announce(R, 'red', 42.6);
      at(51.4, 1.5, (dl) => RX('rex', pickOne([`${REFEREE} brings them to the centre. Final instructions.`, 'Nose to nose. Neither one blinks.']), dl, { lower: null }));
      at(56.2, 3.2, (dl) => VV('Robots of the world... it is SHOWTIIIME!', 'Robots of the world. It is SHOWTIME!', null, dl));
    },
    /** the result readout */
    decision(result, timeStr) {
      if (!ctx || !result) return;
      const w = result.winner, W = w == null ? null : ctx[w ? 'blue' : 'red'];
      const lines = [];
      const V = (text, sayText) => lines.push({ speaker: 'vince', text, say: sayText, pri: 3, lower: null, maxAge: 40000 });
      const m = result.method;
      const rw = ['zero', 'one', 'two', 'three', 'four', 'five'][ctx.rounds || result.round || 3] || 'three';
      if (m === 'DEC' || m === 'SPLIT' || m === 'DRAW') {
        const sc = result.scorecards || [];
        const card = (c) => `${Math.max(c[0], c[1])}-${Math.min(c[0], c[1])}`;
        const spoken = (c) => card(c).replace('-', ', ');
        const forW = (c) => c[0] === c[1] ? ', even' : ` ${cap(ctx[c[0] > c[1] ? 'red' : 'blue'].name)}`;
        const same = sc.length === 3 && sc.every(c => c[0] === sc[0][0] && c[1] === sc[0][1]);
        if (same) V(`Ladies and gentlemen, after ${rw} rounds, all three judges score the contest ${card(sc[0])}...`, `Ladies and gentlemen, after ${rw} rounds, all three judges score the contest ${spoken(sc[0])}.`);
        else if (sc.length === 3) V(`We go to the judges' scorecards... ${card(sc[0])}${forW(sc[0])}. ${card(sc[1])}${forW(sc[1])}. ${card(sc[2])}${forW(sc[2])}...`,
          `We go to the judges' scorecards. ${spoken(sc[0])}${forW(sc[0])}. ${spoken(sc[1])}${forW(sc[1])}. ${spoken(sc[2])}${forW(sc[2])}.`);
        else V(`Ladies and gentlemen, after ${rw} rounds, we go to the judges' scorecards.`, undefined);
        if (w == null) V('This contest... is declared... a DRAW!', 'This contest is declared a draw!');
        else V(`For the winner, by ${(result.detail || 'decision').toLowerCase()}... ${W.name.toUpperCase()}!`, `For the winner, by ${(result.detail || 'decision').toLowerCase()}. ${cap(W.name)}!`);
      } else {
        const how = m === 'SUB' ? 'submission' : m === 'TKO' ? 'technical knockout' : 'knockout';
        V(`Ladies and gentlemen, referee ${REFEREE} calls a stop to this contest at ${timeStr} of round ${result.round}...`, `Ladies and gentlemen, referee ${REFEREE} calls a stop to this contest at ${timeStr.replace(':', ' ')} of round ${result.round}.`);
        V(`Declaring your winner, by ${how}... ${(W.first || '').toUpperCase()} “${(W.nickname || '').toUpperCase()}” ${W.name.toUpperCase()}!`, `Declaring your winner, by ${how}. ${W.first || ''}, ${W.nickname || ''}, ${cap(W.name)}!`);
      }
      lines.forEach(l => push(l));
      if (W) setTimeout(() => say('rex', 'resultRex', { a: w }, 1, { maxAge: 12000 }), 200);
    },
    /** between rounds */
    breakTalk(cornerEvents, s) {
      if (!ctx) return;
      const lead = s[0].sigLanded >= s[1].sigLanded ? 0 : 1;
      say('rex', 'breakRex', {}, 1, { maxAge: 5000 });
      say('nina', 'breakNina', { a: lead, x: s[lead].sigLanded }, 1, { maxAge: 7000 });
      for (const c of cornerEvents) say('nina', 'cornerNina', { a: c.actor, x: c.text }, 1, { maxAge: 12000 });
    },
    clearAnnouncer() {
      queue = queue.filter(l => l.speaker !== 'vince');
      if (speaking?.speaker === 'vince') { gen++; speaking = null; clearTimeout(fallbackTimer); if (synth) { try { synth.cancel(); } catch {} } onLowerThird && onLowerThird(null); }
    },
    stop() { walkTimers.forEach(clearTimeout); walkTimers = []; queue = []; gen++; speaking = null; clearTimeout(fallbackTimer); if (synth) { try { synth.cancel(); } catch {} } onLowerThird && onLowerThird(null); },
    get busy() { return !!speaking || queue.length > 0; },
    get speaker() { return speaking?.speaker || null; },
    get line() { return speaking; },
    /** run one segment of the pre-fight show. info: { brains:[b,b], last:[s,s], h2h, storylines, secsLeft, elapsed 0..1, endsIn ms } */
    previewSegment(seg, info = {}) {
      if (!ctx) return;
      queue = queue.filter(l => l.tag !== 'show');
      let lines = [];
      try { lines = buildSegment(seg, info); } catch (e) { console.warn('[commentary] show segment', seg, e); }
      const skip = Math.floor(lines.length * Math.min(0.95, Math.max(0, info.elapsed || 0)));
      const deadline = performance.now() + (info.endsIn ?? 30000) + 1200;
      lines.slice(skip).forEach(([sp, text, gfx]) => {
        if (used.has('txt:' + text)) return; used.add('txt:' + text);
        push({ speaker: sp, text, pri: 1, gfx, tag: 'show', deadline, maxAge: 60000 });
      });
    },
  };
  return api;
}
