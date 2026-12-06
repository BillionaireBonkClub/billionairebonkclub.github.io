// Pre-scripted commentary (round 3, VOICE). The fight is fully known before the first bell, so the whole
// commentary track is written in advance: every line knows its moment, its speaker, its estimated spoken
// duration and its intensity. Lines start on (or just after) their moment and never overlap; big moments
// claim the air first, play-by-play fills around them, bursts are summarised, and Dr. Nina Volt fills lulls.
//
// buildScript(fight, red, blue, opts) -> Line[]   (sorted by programme time `pt`)
// Line = { id, speaker:'rex'|'nina'|'vince', text /*caption*/, say /*spoken*/, t /*fight clock*/, pt /*programme
//          clock: fight clock + elapsed breaks*/, dur /*est. seconds*/, priority 0..6, intensity 0..1, kind,
//          phase:'fight'|'break'|'post', round }
// Deterministic: seeded from fight.seed, so every viewer (and a mid-fight joiner) hears the same script.
import { ROUND_SECS as SCHED_RS, BREAK_SECS as SCHED_BRK } from '../sim/schedule.js';
import { techName, cap, STYLE_LABEL, reachFor, isMemoryThought, ATTR_LABEL, rng as mkRng, hashStr } from '../ui/util.js';

export const SPEAKERS = {
  rex: { name: 'Rex Calloway', role: 'Play-by-play', short: 'REX', color: '#2be4ff' },
  nina: { name: 'Dr. Nina Volt', role: 'Colour analyst', short: 'NINA', color: '#ffc940' },
  vince: { name: 'Vince Valentine', role: 'Ring announcer', short: 'VINCE', color: '#ffffff' },
};
const REFEREE = 'Sal Ortega';
// round length / break from the SIM schedule (owner change in round 4: 90 s rounds); FightData.roundSecs wins per fight
export const ROUND_SECS = SCHED_RS || 60;
export const DEFAULT_BREAK = SCHED_BRK ?? 20;

/* ============================== clocks ============================== */
/** programme time of a fight-clock instant (breaks of `breakLen` s inserted after every full round) */
export function fightToProgramme(t, breakLen = DEFAULT_BREAK, roundSecs = ROUND_SECS) {
  const r = Math.max(0, Math.ceil(t / roundSecs - 1e-9) - 1); // a round's last instant (t = r*roundSecs) still belongs to it
  return t + r * breakLen;
}
/** programme time `bt` seconds into the break after round `round` */
export function breakToProgramme(round, bt, breakLen = DEFAULT_BREAK, roundSecs = ROUND_SECS) {
  return round * roundSecs + (round - 1) * breakLen + Math.max(0, Math.min(breakLen, bt));
}
/** programme time `x` seconds after the fight ended (fight.duration) */
export function postToProgramme(duration, x, breakLen = DEFAULT_BREAK, roundSecs = ROUND_SECS) { return fightToProgramme(duration, breakLen, roundSecs) + x; }

/* ============================== delivery ============================== */
/** Web Speech prosody for a line. Excited = faster/higher/louder; tense = a touch faster and lower; analysis = calm. */
export function prosody(speaker, intensity = 0.3, kind = '') {
  const I = Math.max(0, Math.min(1, intensity));
  let rate, pitch, volume;
  if (speaker === 'rex') { rate = 1.0 + 0.32 * I; pitch = 0.95 + 0.24 * I; volume = 0.8 + 0.2 * I; }
  else if (speaker === 'nina') { rate = 0.98 + 0.18 * I; pitch = 1.02 + 0.1 * I; volume = 0.8 + 0.18 * I; }
  else { rate = 0.86 + 0.08 * I; pitch = 0.74 + 0.1 * I; volume = 1; }
  if (kind === 'tense') { rate += 0.06; pitch -= 0.07; }
  if (kind === 'analysis' || kind === 'corner') { rate = Math.min(rate, 1.04); pitch = 1 + (pitch - 1) * 0.5; }
  return { rate: clamp(rate, 0.7, 1.5), pitch: clamp(pitch, 0.5, 1.6), volume: clamp(volume, 0.3, 1) };
}
// words per second at rate 1.0 (Edge "Natural" voices ≈ 2.6–2.9 wps; Kokoro at speed 1 ≈ 2.7)
const WPS = { rex: 2.75, nina: 2.6, vince: 2.15 };
/** estimated spoken seconds for a line at its delivery rate (+ a small safety margin) */
export function estimateDur(text, speaker = 'rex', intensity = 0.3, kind = '') {
  const s = String(text || '');
  const words = s.split(/\s+/).filter(Boolean).reduce((n, w) => n + (/^\d{3,}/.test(w) ? 2 : /^\d+-\d+$/.test(w) ? 2 : 1), 0);
  const commas = (s.match(/[,;:]/g) || []).length, stops = Math.max(0, (s.match(/[.!?]+(\s|$)/g) || []).length - 1), dots = (s.match(/\.\.\./g) || []).length;
  const rate = prosody(speaker, intensity, kind).rate;
  return +(0.25 + words / (WPS[speaker] || 2.6) / rate + commas * 0.16 + stops * 0.28 + dots * 0.3).toFixed(2) * 1.06;
}
const KEEP_CAPS = new Set(['AI', 'KO', 'TKO', 'UFC', 'MMA', 'OK', 'I']);
/** shape caption text into what the voice should say at this intensity */
export function shapeSpeech(text, intensity = 0.3, kind = '', speaker = 'rex') {
  let s = String(text || '')
    .replace(/[“”"]/g, '').replace(/[‘’]/g, "'")
    .replace(/\b([A-Z])\1{2,}/g, '$1').replace(/([AEIOU])\1{2,}/g, '$1') // SHOWTIIIME → SHOWTIME
    .replace(/\b[A-Z][A-Z'’-]{1,}\b/g, (w) => (KEEP_CAPS.has(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())) // all-caps words get spelled out by some voices
    .replace(/\s+-\s+/g, ', ').replace(/\s{2,}/g, ' ').trim();
  if (speaker !== 'vince') {
    if (intensity >= 0.72) {
      s = s.replace(/(?<!\.)\.(?!\.)(\s|$)/g, '!$1');
      if (intensity >= 0.9 && /^(knockdown|finish)$/.test(kind) && !/^(oh|whoa|and|down|it's|he|tap|out|good|lights|no|that|there|stopped|timber)/i.test(s)) s = 'Oh! ' + s;
    } else if (intensity <= 0.3 && speaker === 'rex') s = s.replace(/!(\s|$)/g, '.$1');
    if (kind === 'tense') s = s.replace(/! (?=\S)/g, ', ');
  }
  return s;
}

/* ============================== phrase banks ============================== */
// Round 8 (COMMENTARY): rewritten for a real broadcast feel. Rex calls the action in short, escalating bursts; Nina gives
// reads, opinions and the scorecard; the fight's STATE (who is hurt, for how long, momentum, the cards so far) picks the
// bank, so a hurt fighter becomes a sequence (hurt -> hunting the finish -> out on his feet -> survived / finished).
// Slots: {A} attacker, {D} defender, {tech} canonical technique, {tk} a varied way of saying it (side-aware), {n}, {N}
// (word), {k} ordinal word, {Astyle}/{Dstyle}, {round}, {next}, {cp}, {x}, {y}, {ref} the referee.
// A template that starts with '§' is a commentator's signature line: at most a few per fight, never twice.
const B = {
  /* ---------- the feeling-out ---------- */
  feelOut: ['Feeling-out process early. Both looking for the timing.', 'Lots of feints here. Nobody wants to make the first mistake.', '{A} takes the centre of the cage early.', 'Patient start. {D} circling on the outside.', 'Both men downloading data right now. Reading the reactions.', '{A} showing a few looks, seeing what {D} bites on.', 'Measured start from both of them.', 'Plenty of respect early on.', '{A} pawing with the lead hand, finding the range.', 'They are taking their time here. Nothing wasted.', 'Small steps, small feints. Who blinks first?'],
  feelNina: ['Early on, Rex, it is all information. Who reacts to the feints, who drops a hand.', 'Watch {A} touch the gloves out to the range. He is measuring everything.', 'Nobody is committing yet. Both brains are still building a model of the other guy.', 'The first minute tells you who respects whose power. Right now, they both do.', 'I like the composure from {A}. He is not rushing a thing.'],
  lullQuiet: ['Bit of a lull. Both men resetting.', 'Quiet spell here. Plenty of looking, not much throwing.', 'They have slowed it right down.', 'Lots of movement, not a lot landing in this stretch.', 'Both catching a breath, it seems.', 'The pace has dropped off.', 'A lot of reading going on in there.', 'Feints, a few steps, nothing committed.'],
  press: ['{A} is walking him down now.', '{A} pressing forward, {D} on the back foot.', '{A} cutting off the cage.', '{D} circling away, {A} following him.', '{A} is the busier man right now.', '{A} keeps coming forward.', '{D} looking for an angle to counter.', '{A} is setting the pace.', 'Good pressure from {A}, he is not letting {D} settle.', '{D} is being backed toward the fence.', '{A} is taking the space away.'],
  groundRex: ['Still on the mat. {A} on top, working.', '{A} grinding from the top position.', '{D} trying to tie up from the bottom.', 'Heavy top pressure from {A} here.', '{D} needs to get back to his feet.', '{A} keeping him pinned.', 'Slow, grinding stuff on the ground.', '{D} looking for a way out underneath.'],
  clinchRex: ['Locked up against the fence.', 'Clinch battle here, fighting for underhooks.', '{A} leaning on him in the clinch.', 'Dirty boxing range now.', 'Hand-fighting in the clinch.', 'They are tied up, nobody gaining much.'],

  /* ---------- stalemates (S3: crowd boos, the referee's inactivity warning) ---------- */
  boo: ['The crowd is getting restless.', 'You can hear the boos now. They want action.', 'The fans are letting them know. Somebody has to throw.', 'Boos ringing round the arena. Not much happening in there.', 'The crowd did not pay to watch a staring contest.', 'Plenty of looking, no throwing, and the crowd is not happy.', 'The natives are restless!', 'They are getting booed now. Time to fight.', 'Whistles and jeers. This crowd wants a fight.'],
  booMore: ['And the boos are back.', 'The crowd is on them once more.', 'More jeers from the stands.', 'Same complaint from the crowd. Let your hands go!', 'The fans have run out of patience.', 'Listen to that. The arena is not impressed.'],
  stallBehind: ['{A} is the one who needs this, Rex. He is behind, so he has to lead.', 'Somebody has to take the risk, and it should be {A}. The scoring is against him.', 'This stalemate suits {D}. {A} is the one losing, so the onus is on him.', '{A} cannot wait for an invitation. He is behind on my card.'],
  stallStyle: ['This is on {A}, Rex. He is the {Astyle}, he should be the one coming forward.', '{A} has the heavier hands. Walk forward, make {D} react.', 'Both agents are waiting for a counter. Someone has to break that loop, and {A} has the tools to do it.', 'I would want {A} to lead here. Feint, step in, make something happen.'],
  refWarn: ['And {ref} steps in! He tells them to work!', 'The referee is warning them for inactivity!', '{ref} has seen enough of that. Fight, gentlemen!', 'There is the warning from {ref}. Let us go!', 'The ref waves them on. Get to work!'],
  refNina: ['The next step is a point, Rex. Someone has to commit now.', 'That warning is a message to {A}. He is the one who has to come forward.', 'Judges do not reward this. {A} needs to throw first.', 'If {A} keeps waiting, it is going to cost him on the cards.'],

  /* ---------- strikes ---------- */
  jab: ['Jab lands.', '{A} sticks the jab.', 'Stiff jab from {A}.', '{A} pops the jab in his face.', 'The jab is working for {A}.', 'Jab, and {A} is gone again.', 'Nice jab from {A}.', '{A} establishing the jab.', '{A} touches him with the lead hand.', 'Snapping jab from {A}.', '{D} keeps eating that jab.', 'Jab, right on target.'],
  head: ['{A} lands the {tk}.', 'Good {tk} from {A}.', '{A} snaps his head back.', 'The {tk} lands for {A}.', '{A} pops him.', 'Nice shot, {A}.', '{A} finds the chin.', 'Clean {tk}.', '{A} touches him up.', '{D} eats a {tk}.', '{A} catches him.', 'Sharp from {A}.', 'That is a good shot.', '{A} scores upstairs.', '{D} gets tagged.', '{A} lands clean.', '{A} sticks him with the {tk}.', 'Point scored by {A}.', '{A} gets through the guard.', 'Smart shot from {A}.', 'In and out, {A} lands.', '{A} slips one through.'],
  body: ['{A} goes to the body.', '{tk} to the body from {A}.', '{A} invests downstairs.', 'Good body work from {A}.', '{A} digs to the ribs.', 'Body shot lands.', '{A} attacks the midsection.', '{D} takes one to the body.', 'Downstairs from {A}.', '{A} chips away at the body.', 'Thud. Right in the gut.', '{A} banks another one to the body.', '{A} drives the {tk} into the ribs.', 'That one sank in. {A} to the body.'],
  legs: ['{A} chops the leg.', 'Leg kick lands.', '{A} goes low.', 'Hard kick to the leg from {A}.', '{A} attacks the lead leg.', '{D} eats another kick to the leg.', '{A} slams one into the thigh.', 'Low kick from {A}.', 'Kick to the leg, and that one cracked.', '{A} taxes that lead leg again.', 'Thwack. The {tk} lands.', '{A} kicks out the lead leg.', 'Another one low for {A}.'],
  again: ['There is that {tk} again from {A}!', '{A} keeps going back to the {tk}, and it keeps landing.', 'Same shot again! {D} has no answer for the {tk}.', 'The {tk} again! {D} still has not seen it coming.', 'How many times is that now? {A} with the {tk}.', '{A} has found something that works, and he is not letting go of it.', 'Again with the {tk}! {D} has to adjust.'],
  big: ['Big {tk} from {A}!', '{A} lands a beauty!', 'Oh, he caught him!', 'What a shot from {A}!', '{D} felt that one!', 'Clean! {A} with the {tk}!', 'That is a heavy shot from {A}!', '{A} cracks him!', 'Bang! Right on the button!', 'Flush {tk}!', 'Ooh, that landed!', '{A} lands it flush!', 'Hard {tk}! That snapped the head back!', 'He tagged him! {A} with the {tk}!', 'That one had bad intentions!', 'Thump! {D} ate that one clean!', '§Somebody call the warranty desk! What a shot from {A}!', '{D} walked right into that!', 'Big shot! {D} shook it off, but he felt it!', 'Whoa! {A} rattled him!', 'Huge {tk}! {D} is still standing, but wow!'],
  bigBody: ['Huge {tk} to the body!', '{A} buries the {tk} in the ribs!', 'Oof! Right in the gut!', '{D} winces! Big shot downstairs!', 'You could hear that one at the back of the arena! Body shot!', '{A} digs deep to the body, and {D} felt every bit of it!', 'That body shot folded him for a second!', 'Big {tk} to the midsection! That will slow him down!'],
  bigLegs: ['Huge leg kick! The leg buckles!', 'That {tk} nearly took the leg out!', 'Thud! {A} chops the leg out from under him!', 'Brutal kick to the leg from {A}!', '{D} stumbles! What a kick to the leg!', 'Oh, that leg kick landed with a crack!'],
  counter: ['Counter! {A} times him on the way in!', 'Beautiful counter from {A}!', '{D} walks onto it! Counter {tk}!', '{A} makes him pay!', 'Timing! {A} catches him coming in!', 'Read it and countered it! Lovely from {A}!', '{A} was waiting for that!', 'Right on the way in!', '{D} reached, and {A} punished it!', 'The counter lands for {A}!', 'Counter {tk}, and that stung him!', '{A} pulls and returns! Gorgeous!', 'Slip and counter! That is textbook from {A}.'],
  combo3: ['{A} lets his hands go!', 'Combination from {A}! {N} shots land!', 'Here comes {A}! Lovely flurry!', '{A} puts it together! {N} clean!', 'Beautiful combination! {D} is covering up!', '{A} unloads!', 'Volume from {A}! {D} is eating everything!', 'Bang, bang, bang! {A} strings them together!', 'Gorgeous sequence from {A}, ending with the {tk}!', '{N} in a row! {A} is in a groove!', 'Lovely work from {A}, mixing it up!', '{D} backs up under that combination!', 'Fast work! {N} clean shots for {A}!', '{A} goes to work! Nothing coming back from {D}!', 'That is a proper combination from {A}!', '{A} finds a rhythm, {n} shots in a burst!'],
  combo2: ['One-two from {A}.', '{A} doubles up.', 'Nice pair of shots from {A}.', '{A} lands two, finishing with the {tk}.', 'Two clean from {A}.', 'Quick little combination from {A}.', '{A} touches him twice.', 'Good work from {A}, in and out.', '{A} scores with a double.', 'Neat combination, {A}.', '{A} finds a home for two.', 'Two-piece for {A}, and he is out before the return.', 'Crisp work, two land for {A}.'],
  blocked: ['{D} blocks it.', 'Caught on the gloves.', 'Tight guard from {D}.', 'The {tk} from {A}, but it hits the arms.', 'Good defence from {D}.', '{D} parries it away.', 'Nothing clean there.', '{D} takes it on the forearms.', 'Blocked.', '{A} throws, {D} is ready for it.', 'Shelled up, {D} eats it on the guard.'],
  checked: ['Checked! {D} picks that leg up.', '{D} checks the kick. That hurts the kicker too.', 'Good check from {D}.', 'Shin on shin! {D} checked that one.', '{A} kicks, {D} lifts the leg. Smart.', 'Checked again. {A} has to be careful with those kicks.'],
  slipped: ['{D} slips it!', 'Nice head movement from {D}.', '{D} rolls under it.', 'Slick defence, {D} makes him miss.', '{D} just moves the head.', 'Not there! {D} was already gone.', '{D} leans away from it.', 'Lovely slip from {D}.', '{A} swings at air.', 'Head off the line, and {A} hits nothing.'],
  missedBig: ['Whoa, just over the top! {A} nearly landed the big one!', '{A} throws the {tk}! Just misses!', 'Big {tk} from {A}, it whistles past the chin!', 'Ooh! {D} leaned away from that by an inch!', 'Swing and a miss! {A} sold out on that one.', 'He loaded up on that! Missed by a whisker!', 'If that lands, it is over! Just wide!', 'Big swing from {A}, and nothing but air!', '{D} saw that coming a mile away.'],
  attempt: ['{A} throws the {tk}. {D} blocks.', '{A} looking for the {tk}. Not there.', '{A} probing.', '{A} pumps out the {tk}. {D} reads it.', '{A} reaching. Not much landing.', 'Nothing doing for {A} there.', '{A} trying to find a way in.'],
  flurrySum: ['{A} is putting it on him! {n} shots landed in that exchange!', 'Sustained pressure from {A}, {n} clean strikes in a few seconds!', '{A} is teeing off! {n} landed, and {D} is just covering!', 'That whole exchange belonged to {A}. {n} strikes landed.', 'All {A} in that exchange! {D} could not get out of the way!', '{A} won that exchange easily. {n} landed.'],
  taunt: ['{A} is showboating!', '{A} drops the hands and invites him in!', 'Little bit of showmanship from {A}.', '{A} wants the crowd involved!', '{A} is talking to him in there!', 'A shimmy from {A}! He is enjoying himself!'],
  blitz: ['In and out like a hummingbird from {A}!', '{A} blitzes in, and he is gone again.', 'Lightning entry from {A}!', '{A} explodes forward!', 'Burst of speed from {A}, in and out before {D} can answer.', '{A} darts in!', 'Quick feet from {A}!', 'Here comes {A}, all at once!', '{A} closes the distance in a flash!', 'Sudden burst from {A}!', '{A} springs forward, then resets.', 'Fast entry from {A}, and back out.', '{A} jumps in with the blitz!', 'Explosive from {A}!'],

  /* ---------- hurt: the sequence ---------- */
  hurt1: ['{D} is hurt!', '{A} has wobbled him!', '{D} is rocked!', 'That shook him! {D} is on shaky legs!', 'He has buckled him! The knees went on {D}!', '{D} is badly shaken!', 'Staggered! {D} is staggered!', 'Wobbled! {D} is wobbled!', 'He has stunned him! {D} is reaching for the fence!', 'The lights flickered on {D} there!', '{A} has found the chin, and {D} is dazed!', 'Look at the legs on {D}! They are gone!', '{D} is sagging! He is holding on!', '{D} just went stiff! He does not know where he is!', 'Oh, the legs did a little dance there! {D} is buckled!', 'He is shaken! {D} is stumbling backwards!', 'Rocked! {D} is reeling!', '{D} is dazed! He is grabbing for anything!', 'Stunned him! {D} is all over the place!', '{D} is in deep water here!'],
  hurtWith: ['The {tk} from {A}, and {D} is rocked!', 'Big {tk}! {D} is wobbled!', 'The {tk} lands, and {D} is staggered!', '{A} cracks him with the {tk}, and the legs are gone!', 'What a {tk}! {D} is reeling!', 'He has caught him with the {tk}! {D} is stumbling!', 'Right on the chin! {D} is shaken!', 'That {tk} found the button! {D} is dazed!', 'The {tk} lands flush, and {D} sags!'],
  hurtBody: ['Body shot, and {D} folds!', '{A} digs it to the body, and {D} doubles over!', 'That {tk} to the body has hurt him!', 'Look at {D} wince! That body shot sank in!', 'Downstairs, and {D} is bent over! He is in deep water!'],
  hurtLegs: ['That {tk} has taken the leg! {D} is limping badly!', 'The leg is gone! {D} can barely stand on it!', '{D} is hobbling! That kick has done real damage!'],
  hurtAgain: ['{D} is wobbled once more!', 'And he has rocked him a second time! {D} is in deep water!', 'Here we go! {D} is on the wobble!', '{D} is rocked for the {k} time in this fight!', 'Same story! {A} has {D} on rubber legs!', '{D} is wobbling! How much more can he take?', 'Another big shot, and {D} is reeling!', '{D} keeps getting caught! He is staggered!', 'Back in deep water! {A} has buckled him!', 'That chin is going! {D} is dazed!', 'The {k} time {D} has been rocked tonight!', 'And {D} is sagging once more!', 'Not again! {D} is stunned!'],
  hurtTurn: ['What a turnaround! Now {D} is the one wobbling!', '{A} was on the brink a minute ago, and now he has {D} rocked!', 'The tables have turned! {A} has {D} buckled!', 'From the brink to the hunter! {A} has {D} staggered!', 'Swing in momentum! It is {D} reeling now!', 'Would you believe it! {A} has him dazed now!'],
  seesaw: ['Back and forth we go! {D} is on wobbly legs now!', 'This fight will not settle down! {D} is the one reeling now!', 'Another twist! {A} has {D} stunned!', 'The momentum swings! {D} is rocked!', 'Now it is {D} on the wobble! What a fight this is!', 'Turned on its head! {D} is sagging now!'],
  war: ['Now {D} is wobbled too! This is a war!', 'Both men have been rocked! What a fight!', 'They are both on shaky legs! Somebody is going to fall!', '{A} fires back, and {D} is staggered now! Unbelievable!', 'Back and forth! {D} is the one reeling now!'],
  hunt: ['He is going for the kill!', '{A} smells blood! He is all over him!', '{A} is looking for the finish!', 'Here comes {A}! He wants to end it!', '{A} is swarming! {D} has to survive!', '{D} is reeling! {A} is pouring it on!', '{D} is just trying to survive now!', '{A} is hunting! Every shot is meant to end it!', '{D} is in survival mode! {A} is teeing off!', '{A} going for broke!', '{D} is covering up! He is holding on for dear life!', 'This could be it! {A} is unloading!', '{A} does not want this going to the judges!', 'Heavy shots from {A}! Can {D} hang on?', '{D} has to grab hold of something, anything!'],
  outOnFeet: ['He is out on his feet!', '{D} does not know what day it is!', 'How is {D} still standing?', '{D} is out on his feet! The referee has to look at this!', '{ref} is right on top of it! {D} has to show him something!', '{D} is gone! His legs are spaghetti!', 'Another one! {D} is barely upright!', '{D} is hanging on by a thread!', 'The circuits are scrambled! {D} is just surviving!', 'Somebody has to step in soon!', '{D} is defending on instinct alone!', 'One more clean shot and this is over!', '{D} is swaying like a palm tree!', 'I do not know how he is still up!'],
  ninaHurt: ['His legs went, Rex. That was not a slip, the whole frame buckled.', 'That is a real one. Look at the knees, he is not all there.', 'You can see it in the guard, Rex. It has dropped. He is hurt.', 'He is touching the fence for balance. That tells you everything.', 'Watch the eyes on {D}. The tracking lights are flickering.', 'That landed right where {A} has been aiming all fight.', '{D} has to tie up or get out of range. Right now.', 'If {D} panics and brawls here, he is done.', 'The worst thing {D} can do is trade. He has to clinch.', 'That is the shot {A} was setting up, Rex. He had been showing it all round.', 'His balance is gone. {D} needs ten seconds, and he is not getting them.', 'This is where the heart rating matters. {D} has to dig in.', '{A} does not need to rush. Stay patient, pick the shots.', 'Big moment, Rex. Does {A} over-commit, or pick him apart?', 'He did not see it coming, and those are the ones that hurt.'],
  ninaRef: ['The referee has to watch this very closely, Rex.', '{ref} is taking a long look. One more clean shot and he steps in.', '{D} is not defending intelligently. That is what the referee is watching for.', 'If he is not firing back, the referee is entitled to stop it.', 'I would be ready to jump in if I am {ref}.', 'He is taking a lot of unanswered shots, Rex. This is close to the end.'],
  surviveRex: ['And {D} has survived it!', '{D} weathers the storm!', 'He is clearing the cobwebs! {D} is still in this!', 'What a chin on {D}! He is through the worst of it!', '{D} is steadying himself. He has come through it!', '{A} let him off the hook there!', 'Somehow, {D} is still in there!', 'The legs are coming back for {D}.', '{D} has his feet under him again. What a recovery!'],
  surviveNina: ['{A} might regret not finishing that, Rex. {D} has recovered.', 'Credit to {D}. He tied up, he breathed, he is back.', 'That is the heart rating in action. {D} refused to go.', 'The recovery systems kicked in. {D} has his legs back.', '{A} punched himself tired going for the finish. Watch his gas tank now.', 'Survived. But that will be in the back of the mind of {D} for the rest of the fight.'],
  bellSaved: ['And there is the bell! {D} is saved by the bell!', 'Saved by the horn! {D} was in all sorts of trouble!', 'The bell! {D} has never been happier to hear it!', 'That is the round! {D} survives, but only just!', 'Bell goes! {D} wobbles back to his corner!'],
  comeback: ['{A} is fighting back! What a turnaround!', 'The tide is turning! {A} was behind, and now {D} is the one under fire!', 'Do not count out {A}! He was losing that fight!', 'Comeback! {A} will not go away!', 'Look at {A} now! He is right back in this fight!', '{A} has found something! The momentum has flipped!', 'Where did that come from? {A} is roaring back!'],
  knockdown: ['{D} goes down!', 'Down he goes! {A} drops him!', 'Knockdown! {D} is on the canvas!', '{A} puts him on the floor!', 'He has dropped him! {D} is down!', '{D} hits the deck!', '§Hard reboot! {D} is down!', 'Timber! {D} crashes to the mat!'],
  knockdownWith: ['{A} drops him with the {tk}!', 'The {tk} lands, and down he goes!', 'The {tk} from {A}, and {D} is flat on the canvas!', 'What a {tk}! {D} is down!'],
  knockdown2: ['He is down again!', '{D} is down AGAIN!', 'Another knockdown! {D} is on the floor again!', 'And again! {A} drops him a second time!'],
  recover: ['{D} is back up!', 'He is up! But is he all there?', '{D} scrambles back to his feet!', 'Up he gets! {D} is still in this!', '{D} is up, but the legs are not his own!', 'Back on his feet, {D}. Unsteady, but up.'],

  /* ---------- the finish ---------- */
  stopHurt: ['And the referee steps in! It is over!', 'That is it! {ref} waves it off!', 'He is done! {A} finishes it!', 'Stopped! {A} gets him out of there!', 'No more! {ref} has seen enough!', 'There it is! {A} finishes the job!', '{D} could not survive it! It is over!', '§And that is a hard reboot! Good night, {D}!'],
  stopClean: ['Out cold! One shot!', 'Good night! {A} puts him out!', 'Lights out! {D} is done!', 'Oh, he is out! {A} flattens him!', 'And it is over! What a shot!', 'He is asleep! {A} with the knockout!', '§Pull the plug! {A} just switched him off!'],
  stopGnp: ['{A} pours it on, and the referee jumps in!', 'Ground and pound! {ref} has seen enough!', 'It is stopped! {D} could not defend himself!', 'That is it! The referee pulls {A} off him!', '{A} finishes it on the ground!'],
  tap: ['He taps! He taps! {A} gets the submission!', 'Tap! It is over! {A} with the {tech}!', '{D} has to tap! The {tech} is locked in!', 'There is the tap! {A} squeezes it out!', 'And {D} taps out! What a finish from {A}!', '{D} gives it up! Submission win for {A}!'],
  resultNinaKO: ['Relentless from {A}, Rex. Once he had him hurt, he never let him breathe.', 'That is a finisher. {A} saw the opening and he did not hesitate.', '{A} had him hurt {x} times. Eventually the chin was not going to hold.', 'That was set up all fight. Everything {A} threw was leading to that.', '§That is not luck, Rex. That is homework.', 'You cannot teach that killer instinct. {A} knew it was there.'],
  resultNinaClean: ['One clean shot, Rex. That is the power of {A}.', 'He was waiting for that opening all night, and when it came, it was over.', 'That is the danger with {A}. You can be winning, and then one shot.', '§That is not luck, Rex. That is homework.'],
  resultNinaSub: ['Patience on the ground, Rex. {A} waited for the opening and took it.', 'Once {A} had position, it was only a matter of time.', 'That is a technician. Everything {A} did on the mat was building to that.', '{D} made one mistake with his posture, and {A} made him pay.', '§That is not luck, Rex. That is homework.'],
  resultRex: ['What a fight!', 'An incredible performance!', 'And that is why we watch!', 'Unbelievable scenes here at AI Sports!', 'What a night for {A}!', 'Remember that name! {A}!', 'Take a bow, {A}!'],

  /* ---------- clinch, wrestling, the ground ---------- */
  clinch: ['{A} ties him up.', 'They lock up. {A} initiates the clinch.', '{A} grabs the plum.', 'Clinch work now, {A} with the underhooks.', 'Up against the fence, {A} pins him there.', '{A} closes the distance and ties up.', '{A} clinches. Smart, slow it down.', 'Into the clinch they go.', '{A} wraps him up.', '{A} grabs a body lock.', 'They come together. {A} leaning on him.'],
  clinchBreak: ['They separate.', '{A} breaks free.', 'Back to the centre.', '{A} pushes off.', 'And they break.', '{A} frames off and gets out.', 'Back to striking range.'],
  tdWin: ['{A} changes levels, and he gets him down!', 'Takedown {A}! Beautiful {tk}!', '{A} hits the {tk}, and puts {D} on his back!', 'Down they go! {A} with the {tk}!', 'What a takedown from {A}! Picked him up and dumped him!', '{A} drags {D} to the floor!', '{A} shoots, and he is in deep! Takedown!', 'And he has got him down! {A} with the takedown!', '{A} times the shot perfectly!', 'Blast double, and {D} is on the mat!', '{A} wins the scramble on the way down and lands on top!'],
  tdStuff: ['{D} stuffs the takedown.', 'Great sprawl from {D}!', '{A} shoots, but {D} reads it.', 'No dice. {D} defends the {tk}.', '{D} with the underhook, takedown denied.', '{A} goes for the legs, {D} is not having it.', '{D} sprawls and stays up.', 'Good hips from {D}, he stays on his feet.', '{A} shoots from too far out. Easy for {D}.', 'Stuffed! {D} wants this standing.'],
  ninaTd: ['That is exactly where {A} wants this fight, Rex.', 'Now {D} has to work, because {A} is heavy on top.', 'That changes the fight. {D} has to get up before the damage starts.', 'Look at the head position of {A}. That is a wrestler, Rex.', 'Bottom position is a bad place to be against {A}. {D} needs a wall walk.'],
  sweep: ['Reversal! {A} sweeps and comes up on top!', 'What a sweep from {A}!', '{A} flips the script! Now he is on top!', 'Beautiful sweep! {A} reverses position!', 'Over he goes! {A} sweeps him!'],
  standUp: ['{A} works back to his feet.', '{A} gets up off the mat.', 'Back to standing. {A} escapes.', '{A} creates space and stands.', 'Good work from {A}, back on his feet.', '{A} walls up and he is out.', 'Up he gets. {A} is back to striking.'],
  scramble: ['Scramble!', 'They scramble for position!', 'Wild scramble on the mat!', 'Both fighting for the top position!', 'Scramble! Who comes out on top?'],
  subAttempt: ['{A} is hunting the {tech}!', '{A} has the {tech} locked in!', 'Submission attempt! The {tech} from {A}!', '{A} goes for the {tech}! Is it deep?', 'Oh, that {tech} looks tight! {D} is in danger!', '{A} snatches the {tech}!', 'Watch out! {A} is going for the {tech}!', 'He has got the {tech}! {D} has to defend!'],
  subChoke: ['{A} is attacking the neck!', 'He is under the chin! {A} has the {tech}!', '{D} has to fight the hands! {A} is squeezing the neck!', 'Neck attack from {A}! The {tech}!'],
  subJoint: ['{A} is after the arm!', '{A} isolates the arm! The {tech}!', 'He is cranking the shoulder! {A} has the {tech}!', '{A} has the arm trapped!'],
  subTension: ['He is squeezing. {D} has to defend right now.', 'This is deep. Can {D} hold on?', '{D} is fighting the hands!', 'Every second counts here. {A} is adjusting the grip.', '{D} is refusing to tap!', 'It is tight, Rex. The angle is nearly there.', '{D} is running out of time in there!', '{A} is cranking on it!'],
  subEscape: ['{D} escapes!', '{D} pops free!', 'He is out! {D} survives the {tech}!', 'What composure from {D}, he slips out!', 'Great defence, {D} gets out of the {tech}!', '{D} survives! What a defence!', 'Out! {D} breaks the grip!', 'He is out of it! {D} lives to fight on!'],
  gp_half: ['{A} passes to half guard.', '{A} working past the legs. Half guard now.', '{A} slices through to half guard.', 'Half guard for {A}, he is advancing.'],
  gp_side: ['{A} slides through to side control!', 'Side control for {A}. Heavy pressure now.', 'He has passed! {A} settles into side control.', '{A} is in side control. {D} has to frame.'],
  gp_mount: ['He has passed to mount! {D} is in real trouble!', 'Full mount for {A}!', '{A} climbs to the mount! The worst place to be!', 'Mount! {A} is sitting on the chest!', '{A} takes the mount! Here comes the ground and pound!'],
  gp_back: ['{A} takes the back!', 'He is on the back! Hooks in for {A}!', '{A} takes the back! Watch for the choke!', 'Back control for {A}! {D} has to protect the neck!'],
  gp_guard: ['{D} pulls him back into full guard.', 'Back to full guard. Good recovery from {D}.', '{D} recovers guard.'],
  reversal: ['Reversal! {A} bridges and comes up on top!', 'What hips! {A} bridges and rolls him!', '{A} flips the position! Now he is on top!', 'Big reversal from {A}!'],
  bridge: ['{A} bridges and recovers guard.', 'Good hips from {A}, he bridges out of the bad spot.', '{A} explodes off the mat and improves position.', '{A} shrimps out and gets back to guard.'],
  upkick_L: ['Upkick! {A} lands from his back!', '{A} with a nasty upkick off the mat!', 'Upkick! {D} walked right into it!', 'Watch the upkick! {A} catches him from the bottom!'],
  gnpBurst: ['{A} is raining down ground and pound!', 'Big burst of ground and pound from {A}! {D} has to defend!', '{A} lets them go from the top! {N} shots!', 'Hammerfists from {A}! The referee is taking a close look!', '{A} postures up and unloads!', '{D} is covering up underneath! {A} is teeing off!', 'Heavy shots from the top! {D} has to move!'],
  gnpOne: ['{A} lands a {tk} from the top.', 'Short {tk} from {A} on the ground.', '{A} drops a {tk}.', '{A} chips away from the top.', 'Little shot from the top, {A}.', '{A} postures and lands one.', '{A} lands one from on top.', 'Shot from the top by {A}. Just enough to keep the referee happy.', '{D} eats one underneath.', '{A} finds a gap and lands.', 'Ground strike from {A}.', 'Short one lands for {A}.'],

  /* ---------- the spectacular ---------- */
  cage_kick_L: ['He ran up the cage! {A} springs off the fence and lands the kick!', 'Off the cage! {A} just used the fence as a launch pad!', 'Unbelievable! {A} runs up the fence and blasts {D} on the way down!'],
  cage_kick_M: ['{A} runs up the cage, and {D} ducks it! The audacity!', 'Off the fence from {A}! Just misses!', 'He ran up the cage! It sails over the top, but what an attempt from {A}!'],
  tornado_kick_L: ['Tornado kick! {A} spins through the air and lands it flush!', 'A jumping three-sixty from {A}, right on the head!', 'Oh my word, the tornado kick lands! {A} is a highlight reel!'],
  tornado_kick_M: ['Tornado kick from {A}! Just over the top!', '{A} goes airborne with the tornado kick, {D} leans away.', 'Full rotation from {A}, the tornado kick whistles past!'],
  spinning_hook_kick_L: ['Spinning hook kick! The heel catches {D} flush!', '{A} spins, and the heel cracks off the side of the head!', 'What a spinning hook kick from {A}! He never saw it!', 'Spinning heel! Right on the temple!'],
  spinning_hook_kick_M: ['Spinning hook kick from {A}, it whistles past the chin!', '{A} spins for the hook kick, {D} pulls back just in time.', 'Wild spinning kick from {A}! Just misses!', 'The heel flies past the nose of {D}!'],
  crane_kick_L: ['The crane kick! {A} goes full kung fu movie and lands it!', 'Jumping front kick from {A}, straight up the middle and right on the chin!'],
  crane_kick_M: ['{A} leaps for the crane kick! {D} sways out of it.', 'Crane kick attempt from {A}, a little short.'],
  axe_kick_L: ['Axe kick! {A} brings the heel down like a guillotine!', '{A} drops the axe kick right on top of the head!'],
  axe_kick_M: ['Axe kick from {A}, it grazes the shoulder.', '{A} swings the axe kick down, {D} steps off the line.'],
  somersault_kick_L: ['Somersault kick! {A} flips and lands it! Are you kidding me?', 'He flipped, and the heel came down on the head! {A}, everybody!'],
  somersault_kick_M: ['A somersault kick from {A}! It misses, but what a try!', '{A} flips for the somersault kick! {D} is out of the way!'],
  flying_knee_L: ['Flying knee! {A} launches and connects!', '{A} leaves the canvas, and the knee lands flush!', 'Off the ground with the knee! What a shot from {A}!'],
  spinning_back_kick_L: ['Spinning back kick, right in the gut! {A} folds him!', '{A} turns and drives the heel into the body!', 'Spinning back kick lands! {D} doubles over!'],
  side_kick: ['{A} stops him dead with a side kick.', 'Side kick from {A}. That is how you keep the distance.', 'Long side kick from {A}, right on the end of the range.', '{A} stamps the side kick into the midsection.', 'Side kick keeps {D} on the outside.'],
  backflip: ['{A} backflips out of danger!', 'A backflip! {A} just flipped clean out of range!', 'Did you see that? {A} escapes with a backflip!', 'That is not in any textbook! Backflip from {A}!', '{A} with the backflip! The crowd loves it!'],
  kungfuNina: ['Pure kung fu from {A}. Wide stance, loose hands, kicks from anywhere.', '{A} is a kung fu stylist, Rex. Expect the unexpected.', 'You cannot prepare for that, Rex. The angles of {A} are like nothing else in the league.'],
  rangeNina: ['Look at the spacing, Rex. {A} wants this fight at kicking range.', '{A} is living right on the end of the reach of {D}.', 'Watch the distance: {A} steps in, scores, steps out. Textbook.', 'Those entries from {A} are so fast that {D} cannot set his feet to counter.'],
  ninaBig: ['That is the shot {A} has been setting up, Rex. He showed the jab, then came over the top.', 'He felt that, Rex. You can see him re-adjust his guard.', '{D} keeps dropping the hand on the way out, and {A} has noticed.', 'Shots like that add up. Even if {D} shakes it off, the damage is in the system.', 'Pure timing, Rex. {A} did not throw it hard, he threw it right.', '{D} needs to respect that power more than he is.'],
  bodyPile: ['That is {n} body shots now from {A}. That bill comes due late in the fight.', '{A} keeps going to the body, Rex. Watch the hands of {D} start to drop.', 'All that body work from {A} is starting to tell. {D} is hunching over.'],
  legsPile: ['That lead leg is compromised. {D} is down to {x} percent on the legs.', 'Those leg kicks are adding up. Watch the footwork of {D} now.', '{D} is starting to limp. The leg damage is real.', '{D} is switching stances to protect that leg, Rex. That tells you it is hurting.', 'He cannot plant on that leg anymore, and that takes away his power.', 'That is the leg kick strategy paying off. {D} is a sitting target now.'],
  stamina: ['{A} is breathing heavy. The battery is down to {x} percent.', 'You can see it, {A} is slowing down. Stamina at {x}.', 'The output of {A} is dropping. Fatigue is setting in.', 'The gas tank of {A} is a concern now.', '{A} has his hands on his hips between exchanges. Not a good sign.', '{A} is running on fumes, Rex. {x} percent left in the tank.'],
  tiredRex: ['{A} is breathing hard now.', 'The pace has caught up with {A}.', '{A} is slowing down.', 'Heavy legs for {A} now.'],

  /* ---------- the clock, the bell, the breaks ---------- */
  roundStart1: ['Round one! Here we go!', 'And we are underway! Round one!', 'Touch of the gloves, and here we go, round one!', 'The bell sounds! Round one is on!', 'Here we go! Round one!'],
  roundStartN: ['Round {round}! Back to work!', 'Here we go, round {round}!', 'Round {round} is underway!', 'The bell goes for round {round}!', 'Round {round}, and they meet in the centre.'],
  roundStartLead: ['Round {round}. {A} has the early lead, {D} needs a response.', 'Here we go, round {round}! {D} has ground to make up.', 'Round {round}! {A} looking to build on that last round.', 'Round {round} is on. Can {D} turn this around?'],
  roundStartFinal: ['Final round! Ninety seconds to decide it!', 'Here we go, round {round}, the final frame!', 'Last round! Everything on the line!', 'This is the last round! Round {round}, leave nothing in the tank!'],
  roundStartFinalBehind: ['Last round! {D} is behind, and he knows it. He needs something big!', 'Final round! {A} is ahead, {D} needs a finish!', 'Here we go, the final round! {D} has ninety seconds to save this fight!'],
  roundStartFinalClose: ['Final round, and this fight is up for grabs!', 'Last round! Whoever wins this round, wins the fight!', 'Here we go, final round! It is all square, it is all to play for!'],
  roundStartFinalTitle: ['Round five! The last round, for the championship of the world!', 'This is the last round! Ninety seconds for the belt!', 'Round five, the final round! Everything they have, for the title!'],
  roundStartChamp: ['Round four! We are into the championship rounds!', 'Here we go, round four. The championship rounds, where titles are won and lost!', 'The championship rounds begin! Round four!'],
  roundEnd: ["And that's the bell! Back to their corners.", "There's the horn! Back to the corners they go.", "That'll do it for round {round}!", 'Bell! Back to the stools.', 'And that is the end of round {round}!', 'There goes the horn.', 'Time! They head back to their corners.'],
  roundEndBig: ['That is the bell! What a frame for {A}!', 'The bell goes! That one belonged to {A}!', 'And there is the horn! {D} needs that break badly!'],
  roundEndClose: ['There is the bell! Tough one to score!', 'And that is that! Close one.', 'Bell goes! The judges have work to do.'],
  finalBell: ["That's the final bell! We are going to the judges!", 'And there it is, the final horn! This one goes to the scorecards!', 'Time! They went the distance! The judges will decide it!', 'That is the final bell! What a fight, and now we wait for the cards!'],
  finalBellSaved: ['The final horn! {D} hangs on! We are going to the cards!', 'Time! {D} survives to the final bell!', 'Saved by the final bell! {D} somehow made it!'],
  half: ['Halfway through round {round}.', 'We are halfway there.', 'Forty-five seconds gone.', 'Forty-five to go.'],
  t30: ['Thirty seconds left in round {round}.', 'Thirty left on the clock.', 'Under thirty seconds to go.', 'Thirty seconds! Time to steal it.', 'Half a minute left.'],
  t10: ['Final ten seconds!', 'Ten seconds left! Let us see a strong finish!', 'Ten seconds! Empty the tank!', 'Under ten! Somebody do something!', 'Ten seconds to go!'],
  t10Final: ['Ten seconds left in the fight!', 'Final ten seconds of the fight! Throw everything!', 'Ten seconds! This could decide it!', 'Ten seconds left! Leave it all in there!'],
  breakRex: ['Round {round} in the books.', 'And that is that.', 'Let us check in on the corners.', 'Into the corners they go.', 'Back to the stools.'],
  breakRexBig: ['What a frame, Nina! {A} nearly finished it!', '{D} was in serious danger in that one.', 'Wow. {D} survived that, but only just.'],
  breakRexClose: ['Hard one to call, that.', 'I could not split them, Nina.', 'That was tight, Nina.'],
  breakNina: ['{A} took that one on my card, {x} significant strikes to {y}.', '{A} for me. He landed {x} to {y}, and the cleaner shots too.', 'That goes to {A}. {D} needs to change something.', 'I gave that one to {A}. Busier, and more accurate.'],
  breakNina108: ['That is a ten-eight round for me, Rex. {D} barely survived it.', '§Write it in ink, Rex. Ten-eight, {A}.', 'Ten-eight on my card. {A} was a moment away from finishing it.'],
  breakNinaHurt: ['{A} had him in deep water, and that wins him the frame. Ten-nine on my card.', 'The damage tells the story. {A} had him rocked.', 'Easy one to score. When you stagger a man like that, you take it.'],
  breakNinaKd: ['That knockdown wins {A} the round, Rex. Could even be a ten-eight.', 'The knockdown is the story of round {round}. {A} took it clearly.'],
  breakNinaTd: ['{A} took that with the wrestling, {x} takedowns and a lot of top control.', 'The grappling won it for {A}. {D} spent too long on his back.', 'Control time won it, Rex. {A} kept him on the mat.'],
  breakNinaDmg: ['{A} did the more damaging work, even if {D} landed a few more.', 'Quality over quantity: {A} landed the heavier shots.', '{D} threw more, but {A} landed the shots that mattered. That one goes to {A}.'],
  breakNinaSplit: ['Close round, Rex. I lean {A}, but I can see it the other way.', 'I gave it to {A}, narrowly. Not a round I would want to judge.', 'Could go either way. I edged it to {A}.'],
  breakNinaEven: ['Very close round, Rex. {x} landed each way. Could go either way on the cards.', 'Too close to call, that round. The judges will be split.', 'Honestly, a coin flip. I lean {A}, but I would not argue.'],
  breakCards: ['On my card, {A} leads two rounds to none.', 'I have {A} up on the cards, but nothing is safe here.', 'It is one round apiece on my card. All to play for.'],
  breakChamp: ['The championship rounds are next. This is where a five-round camp pays off.', 'Into the championship rounds. Two more rounds for the belt.', 'Three rounds down, two to go. The championship rounds are next.'],
  breakLast: ['One round left. Everything comes down to the next ninety seconds.', 'Final round coming up. If you are behind, you need a finish.', 'This is it. Last round next.', 'Ninety seconds left in this fight. Here comes the last round.'],
  breakNext: ['Round {next} coming up.', 'Seconds out.', 'They are off the stools.', 'The next one is moments away.'],
  // before Vince reads the cards nobody may name or imply the winner; Nina gives her card only after the announcement
  ninaDecision: ['The judges have a job here, Rex.', 'I know how I scored it, but I am not sure the judges will agree.', 'Both corners think they have done enough. Let us see.', 'Big moment for both of them. Here come the cards.', 'Three judges, three opinions. We will find out together.'],
  ninaDecisionClose: ['This could go either way, Rex.', 'I would not want to be a judge on this one.', 'Nervous moment for both corners. Honestly, it could go either way.', 'Too close for comfort. Anything could happen on these cards.'],
  ninaDecisionDraw: ['I genuinely do not know which way this goes, Rex.', 'Too close for me. I would not be shocked by any result here.'],
  ninaPickAgree: ['I had it {x} for {A} as well. The right result.', 'Same on my card, {x}, {A}. Deserved.', 'No complaints from me. I scored it {x}, {A}.'],
  ninaPickDiffer: ['I actually had it the other way, {x}. But it was close.', 'Not how I saw it, Rex. I had {x} the other way. Tough one.', 'I scored it differently, {x}, but I can see the argument.'],
  ninaPickEven: ['I had it even myself, {x}. It really could have gone either way.', 'My card was a draw, {x}. No arguments from me either way.'],
  ninaPickDraw: ['I had it {x} myself. Neither of them did enough.', 'My card was {x} too. Fair outcome.'],

  /* ---------- the analyst ---------- */
  tacticNina: ['Interesting. The agent of {A} just switched plans: {x}', 'The AI of {A} is changing the game plan. {x}', 'Look at the feed, {A} is going to a new plan. {x}', 'Big adjustment from the agent of {A}: {x}', 'There is the adjustment, Rex. {A} is going to this: {x}', 'New plan coming through for {A}: {x}', '{A} has changed tack. {x}'],
  thoughtNina: ['The agent of {A} is reading something: {x}', 'Inside the head of {A}: {x} Smart read.', 'The feed shows {A} thinking: {x}', 'Here is what {A} is processing right now: {x}', 'A peek at the brain of {A}: {x}', '{A} has spotted something: {x}'],
  memoryNina: ['He is remembering last time! {A}: {x}', 'That is the memory kicking in. {A}: {x}', 'You see that, Rex? {A} learned from their last fight: {x}', 'This is the learning in action. {A} is thinking: {x}'],
  cornerNina: ['In the corner of {A}, the advice is: {x}', 'The corner of {A} is telling him: {x}', 'Listen to the corner of {A}: {x}', 'Good instruction in the corner of {A}: {x}', 'From the stool, {A} is hearing this: {x}', 'Between rounds, {A} is being told: {x}', 'His coaches want one thing from {A}: {x}'],
  ninaEdge: ['{A} has the edge in {x}. You can see it in there.', 'On paper, {A} has the advantage in {x}.', 'One number I keep coming back to: {A} has the better {x}.'],
  ninaAccHi: ['{A} is landing {x} percent of what he throws. That is efficient.', 'Accuracy is the story for {A}. {x} percent, and nothing is wasted.', '{x} percent landing for {A}. {D} is just not seeing the shots coming.'],
  ninaAccLo: ['Only {x} percent landing for {A}. He is throwing, but {D} is reading it.', '{A} is wasting a lot of energy, Rex. {x} percent accuracy.', 'The defence of {D} is the story here. {A} is landing just {x} percent.'],
  ninaCount: ['{x} landed for {A}, {y} for {D}. The volume is with {A}.', 'If you are scoring at home, {A} leads the strike count {x} to {y}.', '{A} is winning the minutes, {x} landed to {y}.', 'The numbers: {x} to {y} in significant strikes, {A} ahead.'],
  ninaTargetLegs: ['{A} has gone to the legs {n} times now. That is a game plan, not an accident.', '{n} kicks to the legs from {A}. He is chopping the tree down.', 'Watch where {A} is aiming, Rex. The legs, again and again.'],
  ninaTargetBody: ['{A} has gone to the body {n} times now. That is a game plan, not an accident.', '{n} shots to the body from {A}. That is money in the bank for the later rounds.', 'Watch where {A} is aiming, Rex. The body, again and again. That drains the battery.'],
  ninaMomentum: ['{A} has taken over these last few exchanges, Rex.', 'The momentum is with {A} now. {D} has gone quiet.', '{D} has stopped letting his hands go. {A} is dictating everything.', 'The last half minute has been all {A}.'],
  ninaCallback: ['{D} has not been the same since he got hurt in round {round}.', 'You can still see the effect of that big shot earlier. {D} is more cautious.', 'Remember, {D} was hurt badly earlier. {A} knows that chin has been cracked.', 'Since that shot in round {round}, {D} has been fighting off the back foot.'],
  ninaCards: ['Going by my card, {A} is up a round. {D} needs this one.', 'I have {A} ahead on the cards, Rex. {D} has to take some risks.', 'All square on my card. This round could decide the fight.'],
  needs_boxer: ['{A} has to get inside and let the hands go. He is boxing at the wrong range.', '{A} needs to use the jab more. Make {D} think before he comes in.'],
  needs_wrestler: ['{A} has to get this to the mat. On the feet, he is giving away too much.', 'The answer for {A} is the takedown. Change levels, change the fight.'],
  needs_bjj: ['{A} wants this on the ground, Rex. He needs to clinch and drag it down.', 'If {A} gets on top, it is a different fight. He has to find a way to the mat.'],
  needs_muay_thai: ['{A} needs to get to the clinch. Knees and elbows, that is his world.', '{A} has to kick more. Make {D} pay for standing on the outside.'],
  needs_kickboxer: ['{A} needs to use the range. Kick, move, kick. Do not stand in front of him.', '{A} needs volume. More kicks, more combinations.'],
  needs_brawler: ['{A} has to make it ugly. Walk forward, take one to give two.', '{A} needs a firefight. Technique is not winning him this one.'],
  needs_counter_striker: ['{A} has to be patient and let {D} come to him. He is chasing too much.', '{A} needs to make {D} lead. Then counter.'],
  needs_pressure: ['{A} has to keep walking forward. Every time he stops, {D} gets comfortable.', '{A} needs to pin him to the fence. Take the space away.'],
  needs_kung_fu: ['{A} needs his angles back. He is fighting too straight up.', '{A} has to throw the unexpected. Predictable is losing for him.'],
  ninaStamina: ['Look at the battery on {A}, {x} percent. He is going to have to pace himself.', 'The cardio of {A} is a real question now. {x} percent.'],
  ninaPredict: ['If this stays standing, I like {A}.', 'I think somebody gets finished tonight, Rex. The damage is adding up.', 'My gut says {A} is going to pull away in the later rounds.', 'If {D} can survive the next minute, the fight changes.'],
  ninaRecord: ['{A} came in with a record of {x}, and you can see why.', '{A} walked in at {x}.'],
  ninaCatch: ['As {A} likes to say: {cp}', '{A} has a saying: {cp} He is living it right now.'],
  ninaOrigin: ['{A} was built at the {x}. That chassis was made for this.', 'Out of the {x}, {A} has been a problem for everyone.'],
  ninaReach: ['{A} has a {x} reach, and he is using every inch of it.', 'That {x} reach is keeping {D} at the end of his shots.'],
  ninaIQ: ['The fight IQ of {A} is showing. He is making the right reads.', '{A} is one of the smartest fighters in the league, and you can see it in the shot selection.'],
  ninaHeart: ['{A} has one of the best heart ratings in the division. He does not quit.', '{A} rates very highly for heart. You will not break him easily.'],
  fillerNina: ['Remember, {A} is a {Astyle}. He wants this fight at his range.', 'The style clash is fascinating: {Astyle} against {Dstyle}.', 'The composure of {A} under fire has been excellent.', '{D} has to be careful here. {A} punishes mistakes.', 'Watch the feet of {A}. Everything starts from the stance.', '{A} is controlling the tempo. {D} needs to make him uncomfortable.', 'I like what {A} is doing with the feints. {D} keeps reacting.', '{D} is too predictable on the way out. Same angle every time.'],
  askSeeing: ['Nina, what are you seeing?', 'What is the read, Nina?', 'Talk to me, Nina.', 'Nina, how is this one shaping up?'],
  askNeeds: ['What does {D} need to do here, Nina?', 'Nina, how does {D} turn this around?', 'Is {D} doing enough, Nina?'],
  askWinning: ['Nina, who is winning this?', 'How are you scoring it so far, Nina?', 'Who is ahead for you, Nina?'],
  askWorking: ['What is working for {A}, Nina?', 'Nina, why is {A} getting the better of this?', 'What is the key so far, Nina?'],
};
const NUMW = ['zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const RW = ['zero', 'one', 'two', 'three', 'four', 'five'];
const ORD = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty'];
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const numWord = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '')) || String(n);
/** ways to say a technique ({L} lead side, {R} rear side): real callers rarely say the full name every time */
const TK = {
  jab: ['jab', 'stiff jab', '{L} jab', 'lead hand'], cross: ['{R} hand', 'straight {R}', 'cross', '{R} hand down the middle'],
  hook: ['{L} hook', 'hook', '{L} hand'], rear_hook: ['{R} hook', 'big {R} hook', 'hook'], uppercut: ['uppercut', '{R} uppercut', 'uppercut up the middle'],
  overhand: ['overhand {R}', 'looping {R}', '{R} hand over the top'], superman_punch: ['superman punch', 'leaping {R} hand'], spinning_backfist: ['spinning backfist', 'backfist'],
  teep: ['teep', 'push kick', 'front kick'], leg_kick: ['leg kick', 'low kick', 'kick to the thigh'], calf_kick: ['calf kick', 'kick to the calf', 'low calf kick'],
  body_kick: ['body kick', 'kick to the ribs', '{R} kick to the body'], head_kick: ['head kick', 'high kick', '{R} kick upstairs', 'shin to the head'],
  spinning_back_kick: ['spinning back kick', 'spinning heel'], knee: ['knee', 'sharp knee', 'knee'], elbow: ['elbow', 'short elbow', 'slicing elbow'],
  palm_strike: ['palm strike', 'palm heel', 'open-hand shot'], side_kick: ['side kick', 'stomping side kick'],
  gnp_punch: ['punch', 'short punch', 'right hand'], gnp_elbow: ['elbow', 'sharp elbow'], gnp_hammerfist: ['hammerfist', 'hammer fist down the middle'], gnp_body: ['shot to the body', 'body shot'],
  double_leg: ['double leg', 'double-leg takedown'], single_leg: ['single leg', 'single-leg takedown'], body_lock_trip: ['body-lock trip', 'trip'], hip_throw: ['hip throw', 'throw'],
};
/** a side-aware way to say a technique for a fighter's stance; `i` picks the variant (show.js highlights) */
export function sideTech(tech, stance, i = 0) {
  const v = TK[tech]; if (!v) return techName(tech);
  const sd = stance === 'southpaw' ? { L: 'right', R: 'left' } : { L: 'left', R: 'right' };
  return v[Math.abs(i) % v.length].replace('{L}', sd.L).replace('{R}', sd.R);
}
const BIG_TECH = ['head_kick', 'spinning_back_kick', 'spinning_backfist', 'flying_knee', 'overhand', 'superman_punch'];
const SPEC = ['cage_kick', 'tornado_kick', 'spinning_hook_kick', 'crane_kick', 'axe_kick', 'somersault_kick'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ============================== the builder ============================== */
/**
 * @param fight  FightData from simulateFight (events, frames, duration, rounds, result, seed)
 * @param red, blue  fighter profiles
 * @param opts { breakLen=20, roundSecs, title (the season finale only), main, odds, nameOf, announcer=true, announceDelay, seed, gap=0.3, fill=true,
 *                standings: [rowRed, rowBlue] (career.standings rows: rank, w, l, d, pts, champion, contender), stakes: [text, text] }
 */
export function buildScript(fight, red, blue, opts = {}) {
  const breakLen = opts.breakLen ?? DEFAULT_BREAK;
  const RS = fight.roundSecs || opts.roundSecs || ROUND_SECS, N = fight.rounds || Math.max(1, Math.ceil(fight.duration / RS));
  const dur = fight.duration, R = fight.result || {};
  const dec = ['DEC', 'SPLIT', 'DRAW'].includes(R.method);
  const GAP = opts.gap ?? 0.4;
  const rand = mkRng(hashStr(String(opts.seed ?? fight.seed ?? 'ais') + ':voice'));
  const pickR = (arr) => arr[Math.floor(rand() * arr.length)];
  const P = [red, blue];
  const nm = (i) => cap(P[i]?.name || (i ? 'Blue' : 'Red'));
  const ev = fight.events || [];
  const roundOf = (t) => clamp(Math.ceil(t / RS - 1e-9), 1, N);
  const pt = (t, r) => (r ? t + (r - 1) * breakLen : fightToProgramme(t, breakLen, RS));
  const frameAt = (t) => { const f = fight.frames; if (!f?.length) return null; return f[clamp(Math.round(t * (fight.hz || 20)), 0, f.length - 1)]; };

  /* ---- text ---- */
  const used = new Set(), sigUsed = new Set();
  const grams = new Set(); // every 3-word phrase already said in this fight (names normalised)
  const placed = []; // { s, e, ... } in programme time
  const nameRe = new RegExp('\\b(' + [nm(0), nm(1)].map(x => x.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'g');
  const words = (text) => String(text).toLowerCase().replace(/[’']/g, "'").replace(nameRe, ' NAME ').replace(/[^a-zA-Z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);
  const gramsOf = (text) => { const w = words(text), g = []; for (let i = 0; i + 3 <= w.length; i++) g.push(w.slice(i, i + 3).join(' ')); return g; };
  const firstWord = (text) => words(text)[0] || '';
  // workhorse words: [seconds before the same word may come back, weight]; 'hurt' is also rationed across the fight
  const WORK = { hurt: [60, 6], again: [45, 3], trouble: [45, 3], big: [30, 2.5], huge: [45, 3], massive: [60, 4], round: [12, 1] };
  for (const w of ['reeling', 'wobbled', 'wobbling', 'wobble', 'rocked', 'staggered', 'dazed', 'stunned', 'sagging', 'sags', 'buckled', 'shaken', 'shaky', 'stumbling', 'water', 'finish', 'flush']) WORK[w] = [40, 2];
  const STOPW = new Set('that this with from there have what will been they them their into does just than then here where when which while about over under after before still every going comes coming back them'.split(' '));
  const wordAt = {}; // word -> programme times it was said
  const content = (text) => [...new Set(words(text).filter(w => w !== 'NAME' && (WORK[w] || (w.length >= 4 && !STOPW.has(w)))))];
  function wordPenalty(text, at) {
    let p = 0;
    for (const w of content(text)) {
      const ts = wordAt[w] || [];
      if (WORK[w]) { if (at != null && ts.some(x => Math.abs(x - at) < WORK[w][0])) p += WORK[w][1] * 2; p += ts.length * (w === 'hurt' ? 1.5 : WORK[w][1] * 0.25); }
      else p += 0.3 * Math.max(0, ts.length - 2);
    }
    return p;
  }
  const side = (a) => (P[a]?.stance === 'southpaw' ? { L: 'right', R: 'left' } : { L: 'left', R: 'right' });
  const tkName = (tech, a) => { const v = TK[tech]; if (!v) return techName(tech); const sd = side(a); return pickR(v).replace('{L}', sd.L).replace('{R}', sd.R); };
  function fill(tpl, s = {}) {
    const a = s.a ?? 0, d = 1 - a, A = P[a], D = P[d];
    return tpl.replace(/\{(\w+)\}/g, (_, k) => {
      switch (k) {
        case 'A': return nm(a); case 'D': return nm(d);
        case 'tech': return techName(s.tech); case 'tk': return s.tk ?? techName(s.tech);
        case 'n': return s.n; case 'N': return NUMW[s.n] || s.n; case 'k': return ORD[s.k] || s.k;
        case 'Astyle': return (STYLE_LABEL[A?.style] || 'striker').toLowerCase(); case 'Dstyle': return (STYLE_LABEL[D?.style] || 'striker').toLowerCase();
        case 'round': return RW[s.round] || s.round; case 'next': return RW[s.next] || s.next;
        case 'cp': return A?.personality?.catchphrases?.[s.cpi ?? 0] || '';
        case 'ref': return REFEREE;
        default: return s[k] ?? '';
      }
    });
  }
  const tidy = (text) => {
    text = text.replace(/\ba ([aeiou])/gi, (m, v) => (m[0] === 'A' ? 'An ' : 'an ') + v).replace(/([.!?]\s+)([a-z])/g, (m, p, c) => p + c.toUpperCase());
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  /** choose a template: never a filled line twice; prefer lines whose 3-word phrases have not been said yet, whose first
   *  word differs from the lines around it and that do not repeat a technique just named; at high intensity, short ones */
  function choose(bankKey, s = {}, I = 0.4, maxDur = Infinity, speaker = 'rex', at = null) {
    const bank = B[bankKey]; if (!bank) return null;
    if (s.tech && s.tk == null) s.tk = tkName(s.tech, s.a ?? 0);
    let idx = bank.map((_, i) => i).filter(i => !used.has(bankKey + i));
    if (!idx.length) { for (let i = 0; i < bank.length; i++) used.delete(bankKey + i); idx = bank.map((_, i) => i); }
    idx = idx.filter(i => bank[i][0] !== '§' || (sigUsed.size < 3 && !sigUsed.has(bank[i]) && rand() < 0.4));
    let cand = idx.map(i => ({ i, text: tidy(fill(bank[i].replace(/^§/, ''), s)) })).filter(c => !used.has('txt:' + c.text));
    if (maxDur < Infinity) cand = cand.filter(c => estimateDur(c.text, speaker, I) <= maxDur);
    if (!cand.length) return null;
    const near = at == null ? [] : placed.filter(p => Math.abs(p.s - at) < 12);
    const nearOpen = new Set(near.map(p => firstWord(p.text)));
    const tkw = s.tk ? String(s.tk).toLowerCase() : null, tkNear = tkw && near.some(p => p.text.toLowerCase().includes(tkw));
    for (const c of cand) {
      let sc = 0;
      for (const g of gramsOf(c.text)) if (grams.has(g)) sc += 1;
      if (nearOpen.has(firstWord(c.text))) sc += 2;
      if (tkNear && c.text.toLowerCase().includes(tkw)) sc += 1.5;
      if (I >= 0.7) sc += c.text.length / 70;
      sc += wordPenalty(c.text, at);
      c.sc = sc;
    }
    const min = Math.min(...cand.map(c => c.sc));
    const c = pickR(cand.filter(x => x.sc <= min + 0.6));
    used.add(bankKey + c.i); used.add('txt:' + c.text);
    if (bank[c.i][0] === '§') sigUsed.add(bank[c.i]);
    return c.text;
  }

  /* ---- intensity curve (10 Hz over the fight clock) ---- */
  const HZ = 10, n = Math.ceil(dur * HZ) + 1;
  const imp = []; // [t, value, tau]
  const addImp = (t, v, tau = 5) => imp.push([t, v, tau]);
  const dmgDealt = [0, 0];
  const comebacks = [];
  for (const e of ev) {
    const a = e.actor ?? 0;
    if (e.type === 'strike' && e.outcome === 'landed') {
      const at = e.impactT ?? e.t; dmgDealt[a] += e.dmg || 0;
      addImp(at, Math.min(0.55, 0.04 + (e.dmg || 0) / 40 + (e.big ? 0.2 : 0) + (SPEC.includes(e.tech) || e.spec ? 0.25 : 0)), 3.5);
      if (e.big && dmgDealt[1 - a] - dmgDealt[a] > 25) comebacks.push({ t: at, a });
    } else if (e.type === 'strike' && (SPEC.includes(e.tech) || BIG_TECH.includes(e.tech))) addImp(e.impactT ?? e.t, 0.18, 2.5);
    else if (e.type === 'rocked') { const by = e.by ?? 1 - a; addImp(e.t, 0.85, 7); if (dmgDealt[1 - by] - dmgDealt[by] > 20) comebacks.push({ t: e.t, a: by }); }
    else if (e.type === 'knockdown') addImp(e.t, 1, 8);
    else if (e.type === 'sub_attempt') { for (let k = 0; k <= (e.dur || 3); k += 0.5) addImp(e.t + k, 0.55 + 0.1 * k / (e.dur || 3), 2); }
    else if (e.type === 'takedown' && e.outcome === 'success') addImp(e.t + (e.dur || 1), 0.4, 4);
    else if (e.type === 'sweep' || (e.type === 'gpos' && (e.to === 'mount' || e.to === 'back'))) addImp(e.t, 0.45, 4);
    else if (e.type === 'stoppage') addImp(e.t, 1, 10);
    else if (e.type === 'backflip' || e.type === 'blitz') addImp(e.t, 0.2, 2);
  }
  const curve = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const t = k / HZ, r = roundOf(t), rt = t - (r - 1) * RS;
    let base = 0.14 + 0.06 * (N > 1 ? (r - 1) / (N - 1) : 0) + (r === N ? 0.06 : 0);
    if (rt >= RS - 10) base += 0.22 * Math.min(1, (rt - (RS - 10)) / 3) * (r === N ? 1.3 : 1);
    if (!dec && t > dur - 8) base += 0.4 * (t - (dur - 8)) / 8; // the finish is coming (we know)
    const fr = frameAt(t); if (fr) { const hp = Math.min(fr.f[0].hp?.head ?? 100, fr.f[1].hp?.head ?? 100); if (hp < 45) base += (45 - hp) / 150; }
    let keep = 1 - Math.min(0.95, base);
    for (const [te, v, tau] of imp) { if (te > t + 0.3 || t - te > tau * 4) continue; const c = te > t ? v * 0.5 : v * Math.exp(-(t - te) / tau); keep *= 1 - Math.min(0.99, c); }
    curve[k] = 1 - keep;
  }
  const Iat = (t) => curve[clamp(Math.round(t * HZ), 0, n - 1)];

  /* ---- the fight's story: hurt episodes, the cards, momentum ---- */
  const stop = ev.find(e => e.type === 'stoppage');
  const stopT = stop ? stop.t : (!dec ? dur : Infinity);
  const winner = stop?.winner ?? R.winner;
  const koFinish = !dec && (stop?.method || R.method) !== 'SUB';
  // a hurt episode: one fighter rocked / knocked down, again and again, until he recovers, the bell goes or he is finished
  const episodes = [];
  for (const e of ev) {
    if (e.type !== 'rocked' && e.type !== 'knockdown') continue;
    const v = e.actor ?? 0, by = e.by ?? 1 - v, r = e.round ? clamp(e.round, 1, N) : roundOf(e.t);
    let ep = episodes.filter(x => x.v === v).pop();
    if (!ep || e.t - ep.last > 14 || ep.round !== r) { ep = { v, by, round: r, start: e.t, last: e.t, evs: [], idxV: episodes.filter(x => x.v === v).length }; episodes.push(ep); }
    ep.evs.push(e); ep.last = e.t;
  }
  for (const ep of episodes) {
    ep.fin = koFinish && winner === ep.by && stopT - ep.last <= 8;
    const rEnd = ep.round * RS;
    ep.bell = !ep.fin && rEnd - ep.last <= 12 && (rEnd < dur - 0.01 || dec);
    // the most recent hurt before this one: was it the man now doing the hurting? (a turnaround, or a war)
    const prev = episodes.filter(x => x !== ep && x.start < ep.start).sort((x, y) => x.last - y.last).pop();
    ep.turn = !!prev && prev.v === ep.by && ep.start - prev.last < 25;
    ep.war = !!prev && prev.v === ep.by && ep.start - prev.last < 6;
  }
  const lastLandedBy = (a, t, win = 1.2) => { let best = null; for (const e of ev) { if (e.t > t + 0.1) break; if (e.type === 'strike' && e.actor === a && e.outcome === 'landed' && (e.impactT ?? e.t) >= t - win) best = e; } return best; };
  // the judges' round cards → Nina's own card (the most common card per round)
  const rc = R.roundCards || [];
  const cardOf = (r) => {
    const cs = rc[r - 1]; if (!cs?.length) return null;
    const cnt = new Map(); for (const c of cs) { const k = c.join('-'); cnt.set(k, (cnt.get(k) || 0) + 1); }
    const k = [...cnt.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0][0], c = k.split('-').map(Number);
    return { c, w: c[0] === c[1] ? null : c[0] > c[1] ? 0 : 1, m: Math.abs(c[0] - c[1]), split: cnt.size > 1 };
  };
  const cardsThrough = (r) => { const t = [0, 0]; let won = [0, 0], n2 = 0; for (let k = 1; k <= r; k++) { const c = cardOf(k); if (!c) continue; n2++; t[0] += c.c[0]; t[1] += c.c[1]; if (c.w != null) won[c.w]++; } return n2 ? { t, won, n: n2 } : null; };
  const statsAt = (t) => { const s = [0, 1].map(() => ({ sig: 0, att: 0, head: 0, body: 0, legs: 0, dmg: 0 })); for (const e of ev) { if (e.t > t) break; if (e.type === 'strike' && !/^gnp_/.test(e.tech)) { s[e.actor].att++; if (e.outcome === 'landed') { s[e.actor].sig++; s[e.actor][e.target] = (s[e.actor][e.target] || 0) + 1; s[e.actor].dmg += e.dmg || 0; } } } return s; };
  const recentDmg = (t, win = 20) => { const d = [0, 0]; for (const e of ev) { if (e.t > t) break; if (e.t >= t - win && e.type === 'strike' && e.outcome === 'landed') d[e.actor] += e.dmg || 0; } return d; };
  const recentAtt = (t, win = 10) => { const d = [0, 0]; for (const e of ev) { if (e.t > t) break; if (e.t >= t - win && e.type === 'strike') d[e.actor]++; } return d; };

  /* ---- candidate moments ---- */
  const C = []; // { t, speaker, bank|text, s, pri, base, kind, slack, group }
  const add = (t, speaker, bank, s, pri, base, kind = 'call', o = {}) => { const c = { t, speaker, bank, s: s || {}, pri, base, kind, slack: o.slack, text: o.text, maxDur: o.maxDur, group: o.group, phase: o.phase || 'fight', round: o.round ?? evRound ?? roundOf(t), ptOverride: o.pt, needs: o.needs, alt: o.alt }; C.push(c); return c; };
  let evRound = null; // the round of the event being processed (an event at t = 60 can belong to round 2)

  // hurt episodes → the sequence of calls
  // Every call after the first needs an earlier call of the same episode on air (else it becomes the first call); Nina's
  // reactions and the 'survived' line need at least one call on air.
  let turns = 0, lastSurvive = -99;
  for (const ep of episodes) {
    evRound = ep.round;
    let lastCall = -9;
    const calls = [];
    let first = null;
    ep.evs.forEach((e, k) => {
      if (e.t - lastCall < 2.2 && e.type !== 'knockdown') return; // a stagger right after a call: let the call breathe
      lastCall = e.t;
      const s = { a: ep.by, k: ep.idxV + 1 };
      if (e.type === 'knockdown') {
        const kd2 = ep.evs.slice(0, k).some(x => x.type === 'knockdown');
        if (!kd2 && e.tech && rand() < 0.5) { s.tech = e.tech; calls.push(add(e.t, 'rex', 'knockdownWith', s, 5, 1, 'knockdown', { slack: 0.6 })); }
        else calls.push(add(e.t, 'rex', kd2 ? 'knockdown2' : 'knockdown', s, 5, 1, 'knockdown', { slack: 0.6 }));
        return;
      }
      if (!first) {
        const cause = lastLandedBy(ep.by, e.t);
        let bank = 'hurt1';
        if (ep.war) bank = 'war';
        else if (ep.turn) bank = turns++ < 2 ? 'hurtTurn' : 'seesaw';
        else if (ep.idxV > 0) bank = 'hurtAgain';
        else if (cause && rand() < 0.5) { s.tech = cause.tech; bank = cause.target === 'body' ? 'hurtBody' : cause.target === 'legs' ? 'hurtLegs' : 'hurtWith'; }
        first = { bank, s };
        calls.push(add(e.t, 'rex', bank, s, 4, 0.92, 'rocked', { slack: 0.9 }));
        if (!(ep.fin && stopT - e.t < 4)) add(e.t + 2, 'nina', 'ninaHurt', s, 3, 0.62, 'react', { slack: 4, needs: calls.slice() });
      } else {
        const hunt = calls.length === 1;
        calls.push(add(e.t, 'rex', hunt ? 'hunt' : 'outOnFeet', s, hunt ? 4 : 3, hunt ? 0.95 : 1, 'rocked', { slack: 1.2, needs: calls.slice(), alt: first }));
        if (calls.length === 3 && !(ep.fin && stopT - e.t < 3.5)) add(e.t + 1.8, 'nina', 'ninaRef', s, 2, 0.7, 'react', { slack: 3, needs: calls.slice() });
      }
    });
    if (!ep.fin && !ep.bell) {
      const t = ep.last + 5 + rand() * 2, nextEp = episodes.find(x => x.start > ep.last && x.start < t + 4);
      if (!nextEp && t < ep.round * RS - 3 && t < dur - 3 && t - lastSurvive > 10) { lastSurvive = t; add(t, 'rex', 'surviveRex', { a: ep.by }, 2, 0.6, 'call', { slack: 4, needs: calls.slice() }); }
    }
  }
  evRound = null;

  // strikes → bursts per actor (gap ≤ 0.9 s), ground strikes → gnp bursts (gap ≤ 1.3 s)
  const bursts = [[], []], gnp = [[], []];
  const techN = [{}, {}], bodyN = [0, 0], bodySaid = [false, false];
  const flushBurst = (a) => {
    const buf = bursts[a]; bursts[a] = []; if (!buf.length) return;
    const landed = buf.filter(e => e.outcome === 'landed');
    const big = landed.find(e => e.big), last = landed[landed.length - 1] || buf[buf.length - 1];
    const at = (last.impactT ?? last.t) + 0.1;
    const g = { a, landed: landed.length };
    if (landed.length >= 3) return add(at, 'rex', 'combo3', { a, n: landed.length, tech: last.tech }, big ? 2 : 1, big ? 0.6 : 0.4, big ? 'big' : 'call', { group: g });
    if (big) {
      const bt = big.impactT ?? big.t;
      if (episodes.some(ep => ep.by === a && Math.abs(ep.start - bt) < 1.6)) return; // the hurt call covers it
      const bank = big.counter ? 'counter' : big.target === 'body' ? 'bigBody' : big.target === 'legs' ? 'bigLegs' : 'big';
      add(bt + 0.05, 'rex', bank, { a, tech: big.tech }, 2, 0.65, 'big', { group: g });
      if (rand() < 0.3) add(bt + 2.4, 'nina', 'ninaBig', { a }, 1, 0.4, 'react', { slack: 4 });
      return;
    }
    if (landed.length === 2) return add(at, 'rex', 'combo2', { a, tech: last.tech }, 1, 0.3, 'call', { group: g });
    if (landed.length === 1) {
      const e = landed[0];
      const bank = (techN[a][e.tech] >= 3 && rand() < 0.4) ? 'again' : e.counter ? 'counter' : e.target === 'legs' ? 'legs' : e.target === 'body' ? 'body' : e.tech === 'jab' ? 'jab' : 'head';
      add(at, 'rex', bank, { a, tech: e.tech }, 1, e.counter ? 0.4 : 0.25, 'call', { group: g });
      if (e.target === 'legs') {
        const legs = frameAt(e.t + 1)?.f[1 - a]?.hp?.legs ?? 100;
        if (legs < 62 && !used.has('legs' + (1 - a))) { used.add('legs' + (1 - a)); add(at + 1.5, 'nina', 'legsPile', { a, x: Math.round(legs) }, 1, 0.3, 'analysis', { slack: 6 }); }
      }
      return;
    }
    const e = buf[buf.length - 1];
    if (BIG_TECH.includes(e.tech) && ['missed', 'slipped', 'rolled'].includes(e.outcome)) return add(at, 'rex', 'missedBig', { a, tech: e.tech }, 1, 0.45, 'call');
    if (rand() < 0.5) add(at, 'rex', e.outcome === 'checked' ? 'checked' : (e.outcome === 'slipped' || e.outcome === 'rolled') ? 'slipped' : rand() < 0.5 ? 'attempt' : 'blocked', { a, tech: e.tech }, 0, 0.2, 'call', { slack: 1.5 });
  };
  const lastGnpCall = [-99, -99];
  const flushGnp = (a) => {
    const buf = gnp[a]; gnp[a] = []; if (!buf.length) return;
    const landed = buf.filter(e => e.outcome === 'landed'), last = buf[buf.length - 1];
    const at = (last.impactT ?? last.t) + 0.1;
    if (landed.length >= 3 && (lastGnpCall[a] = at)) add(at, 'rex', 'gnpBurst', { a, n: landed.length }, 2, 0.6, 'big', { group: { a, landed: landed.length } });
    else if (landed.length && at - lastGnpCall[a] > 7 && (lastGnpCall[a] = at)) add(at, 'rex', 'gnpOne', { a, tech: landed[landed.length - 1].tech }, 1, 0.35, 'call', { group: { a, landed: landed.length } });
  };
  const lastStrikeT = [-9, -9], lastGnpT = [-9, -9];
  const blitzAt = [-99, -99], blitzN = [0, 0]; let blitzAny = -99;
  const gposT = [];
  for (const e of ev) if (e.type === 'gpos') gposT.push(e.t);
  const nearGpos = (t) => gposT.some(x => Math.abs(x - t) < 1.5);
  const lastSta = [false, false], tdSaid = [false, false];
  let lastStall = -99, stallN = 0; const stallCalls = [];

  for (const e of ev) {
    const a = e.actor ?? 0, t = e.t;
    evRound = e.round ? clamp(e.round, 1, N) : null;
    for (let i = 0; i < 2; i++) {
      if (bursts[i].length && t - lastStrikeT[i] > 0.9) flushBurst(i);
      if (gnp[i].length && t - lastGnpT[i] > 1.3) flushGnp(i);
    }
    switch (e.type) {
      case 'strike': {
        const tech = e.tech, landed = e.outcome === 'landed', at = e.impactT ?? t;
        if (landed) {
          techN[a][tech] = (techN[a][tech] || 0) + 1;
          if (e.target === 'body' && !/^gnp_/.test(tech) && ++bodyN[a] >= 5 && !bodySaid[a] && rand() < 0.6) { bodySaid[a] = true; add(at + 1.5, 'nina', 'bodyPile', { a, n: NUMW[bodyN[a]] ? NUMW[bodyN[a]].toLowerCase() : bodyN[a] }, 1, 0.3, 'analysis', { slack: 6 }); }
        }
        if (/^gnp_/.test(tech)) { gnp[a].push(e); lastGnpT[a] = t; break; }
        if (tech === 'upkick') { if (landed) add(at, 'rex', 'upkick_L', { a }, 2, 0.6, 'big'); break; }
        if (tech === 'backflip') { add(t, 'rex', 'backflip', { a }, 2, 0.55, 'big'); break; }
        if (SPEC.includes(tech)) {
          flushBurst(a);
          add(at, 'rex', tech + (landed ? '_L' : '_M'), { a, tech }, landed ? 3 : 2, landed ? 0.85 : 0.55, 'big');
          if (P[a]?.style === 'kung_fu' && !used.has('kf') && rand() < 0.6) { used.add('kf'); add(at + 2, 'nina', 'kungfuNina', { a }, 1, 0.3, 'analysis', { slack: 6 }); }
          break;
        }
        if ((tech === 'flying_knee' || tech === 'spinning_back_kick') && landed) { flushBurst(a); add(at, 'rex', tech + '_L', { a }, e.big ? 3 : 2, 0.75, 'big'); break; }
        if (tech === 'side_kick' && landed && rand() < 0.4) { flushBurst(a); add(at, 'rex', 'side_kick', { a, tech }, 1, 0.3); break; }
        bursts[a].push(e); lastStrikeT[a] = t;
        if (e.big && landed) flushBurst(a);
        break;
      }
      case 'backflip': add(t, 'rex', 'backflip', { a }, 2, 0.55, 'big'); break;
      case 'recover': add(t, 'rex', 'recover', { a: 1 - a }, 2, 0.6, 'call'); break;
      case 'clinch': add(t, 'rex', 'clinch', { a }, 1, 0.25); break;
      case 'clinch_break': if (rand() < 0.35) add(t, 'rex', 'clinchBreak', { a }, 0, 0.15); break;
      case 'takedown': {
        const ok = e.outcome === 'success';
        add(t + (ok ? Math.min(1, (e.dur || 1) * 0.6) : 0.3), 'rex', ok ? 'tdWin' : 'tdStuff', { a, tech: e.tech }, ok ? 2 : 1, ok ? 0.5 : 0.3);
        if (ok && !tdSaid[a] && rand() < 0.7) { tdSaid[a] = true; add(t + (e.dur || 1) + 2.2, 'nina', 'ninaTd', { a }, 1, 0.35, 'react', { slack: 5 }); }
        break;
      }
      case 'gpos': {
        if (e.how === 'takedown' || e.from == null) break;
        const top = e.top ?? a, R2 = { guard: 0, half: 1, side: 2, mount: 3, back: 4 };
        if (e.how === 'reversal' || e.how === 'sweep') { add(t, 'rex', 'reversal', { a: top }, 2, 0.55); break; }
        if ((R2[e.to] ?? 0) > (R2[e.from] ?? 0) && B['gp_' + e.to]) add(t, 'rex', 'gp_' + e.to, { a: top }, e.to === 'mount' || e.to === 'back' ? 2 : 1, e.to === 'mount' || e.to === 'back' ? 0.6 : 0.35);
        else if (e.to === 'guard') add(t, 'rex', 'gp_guard', { a: top }, 1, 0.25);
        else add(t, 'rex', 'bridge', { a: 1 - top }, 1, 0.3);
        break;
      }
      case 'grapple': if (e.outcome === 'reversal' && !nearGpos(t)) add(t + (e.dur || 1) * 0.7, 'rex', 'reversal', { a }, 2, 0.55); break;
      case 'sweep': if (!nearGpos(t)) add(t, 'rex', 'sweep', { a }, 2, 0.55); break;
      case 'stand_up': add(t + Math.min(1, (e.dur || 1) * 0.6), 'rex', 'standUp', { a }, 1, 0.25); break;
      case 'scramble': add(t, 'rex', 'scramble', { a }, 1, 0.45); break;
      case 'sub_attempt': {
        const d = e.dur || 3;
        add(t, 'rex', rand() < 0.4 ? (/choke|guillotine|triangle/.test(e.tech) ? 'subChoke' : 'subJoint') : 'subAttempt', { a, tech: e.tech }, 3, 0.75, 'tense', { slack: 1 });
        if (d >= 2.4) add(t + 1.6, rand() < 0.5 ? 'nina' : 'rex', 'subTension', { a }, 2, 0.8, 'tense', { slack: 0.6 });
        if (e.outcome === 'escaped') add(t + d, 'rex', 'subEscape', { a, tech: e.tech }, 3, 0.7, 'call', { slack: 1 });
        break;
      }
      case 'stoppage': finishCalls(t, e); break;
      case 'taunt': add(t, 'rex', 'taunt', { a }, 1, 0.35); break;
      case 'crowd': case 'ref_warn': {
        // a stalemate: Rex hears the crowd / sees the referee, Nina says who should take the initiative and why
        const warn = e.type === 'ref_warn';
        if (!warn && (t - lastStall < 25 || stallN >= 4)) break;
        lastStall = t; stallN++;
        const st = statsAt(t), so = cardsThrough(roundOf(t) - 1);
        let lead = -1;
        if (so && so.won[0] !== so.won[1]) lead = so.won[0] > so.won[1] ? 0 : 1;
        else if (Math.abs(st[0].sig - st[1].sig) >= 4) lead = st[0].sig > st[1].sig ? 0 : 1;
        const who = lead >= 0 ? 1 - lead : ((P[0]?.attrs?.aggression ?? 50) + (P[0]?.attrs?.power ?? 50) >= (P[1]?.attrs?.aggression ?? 50) + (P[1]?.attrs?.power ?? 50) ? 0 : 1);
        const more = !warn && stallCalls.length > 0; // 'the boos are back' only once a first boo call made it to air
        const r1 = add(t + 0.3, 'rex', warn ? 'refWarn' : more ? 'booMore' : 'boo', {}, warn ? 3 : 2, warn ? 0.55 : 0.35, 'call', { slack: warn ? 1.5 : 3, needs: more ? stallCalls.slice() : undefined, alt: more ? { bank: 'boo', s: {} } : undefined });
        if (!warn) stallCalls.push(r1);
        if (warn || stallN % 2 === 1) add(t + 2.6, 'nina', warn ? 'refNina' : lead >= 0 ? 'stallBehind' : 'stallStyle', { a: who }, 2, warn ? 0.45 : 0.3, warn ? 'react' : 'analysis', { slack: 5, needs: [r1] });
        break;
      }
      case 'tactic': if (e.text) add(t, 'nina', 'tacticNina', { a, x: trimQuote(e.text, 14) }, 1, 0.2, 'analysis', { slack: 5 }); break;
      case 'thought':
        if (!e.text) break;
        if (isMemoryThought(e)) add(t, 'nina', 'memoryNina', { a, x: trimQuote(e.text, 14) }, 1, 0.3, 'analysis', { slack: 5 });
        else if (rand() < 0.3) add(t, 'nina', 'thoughtNina', { a, x: trimQuote(e.text, 12) }, 0, 0.2, 'analysis', { slack: 5 });
        break;
      case 'blitz':
        if (t - blitzAt[a] < 18 || t - blitzAny < 8 || rand() < 0.3) break;
        blitzAt[a] = blitzAny = t; blitzN[a]++;
        if (blitzN[a] === 2) add(t, 'nina', 'rangeNina', { a }, 1, 0.3, 'analysis', { slack: 4 }); else add(t, 'rex', 'blitz', { a }, 1, 0.4);
        break;
      case 'round_start': {
        const r = e.round || roundOf(t + 0.01), so = cardsThrough(r - 1);
        const lead = so && so.won[0] !== so.won[1] ? (so.won[0] > so.won[1] ? 0 : 1) : -1;
        let bank, s = { round: r };
        if (r === 1) bank = 'roundStart1';
        else if (r === N) {
          if (N === 5 && opts.title) bank = 'roundStartFinalTitle';
          else if (so && lead < 0 && rand() < 0.7) bank = 'roundStartFinalClose';
          else if (lead >= 0 && rand() < 0.6) { bank = 'roundStartFinalBehind'; s.a = lead; }
          else bank = 'roundStartFinal';
        } else if (N === 5 && r === 4) bank = 'roundStartChamp';
        else if (lead >= 0 && rand() < 0.5) { bank = 'roundStartLead'; s.a = lead; }
        else bank = 'roundStartN';
        add(t + 0.3, 'rex', bank, s, 5, r >= 4 || r === N ? 0.75 : 0.65, 'round', { slack: 1.2, round: r });
        break;
      }
      case 'round_end': {
        const r = e.round || roundOf(t);
        const saved = episodes.find(ep => ep.round === r && ep.bell);
        const st = roundStats(ev, (r - 1) * RS, r * RS), cd = cardOf(r);
        if (r === N && dec) add(t, 'rex', saved ? 'finalBellSaved' : 'finalBell', { a: saved ? saved.by : 0 }, 5, 0.75, 'round', { slack: 1, round: r });
        else if (t < dur - 0.01 || dec) {
          let bank = 'roundEnd', s = { round: r };
          if (saved) { bank = 'bellSaved'; s.a = saved.by; }
          else if (cd && cd.m >= 2 && rand() < 0.8) { bank = 'roundEndBig'; s.a = cd.w; }
          else if ((cd ? cd.split : Math.abs(st[0].score - st[1].score) < 8) && rand() < 0.5) bank = 'roundEndClose';
          add(t, 'rex', bank, s, 4, saved ? 0.85 : 0.55, 'round', { slack: 1, round: r });
        }
        break;
      }
    }
  }
  evRound = null;
  flushBurst(0); flushBurst(1); flushGnp(0); flushGnp(1);
  /** the finish: how it ended picks the call (a hurt fighter finished, one clean shot, ground and pound, the tap) */
  function finishCalls(t, e) {
    const w = e?.winner ?? R.winner ?? 0, method = e?.method || R.method;
    let bank;
    if (method === 'SUB') bank = 'tap';
    else if (episodes.some(ep => ep.fin && ep.v === 1 - w && t - ep.start > 2.5)) bank = 'stopHurt';
    else if (ev.some(x => x.type === 'strike' && x.actor === w && x.outcome === 'landed' && /^gnp_/.test(x.tech) && x.t > t - 3 && x.t <= t)) bank = 'stopGnp';
    else bank = 'stopClean';
    add(t, 'rex', bank, { a: w, tech: String(R.detail || 'submission').toLowerCase() }, 6, 1, 'finish', { slack: 0.6 });
    const hurtN = episodes.filter(ep => ep.v === 1 - w).length;
    const nb = method === 'SUB' ? 'resultNinaSub' : bank === 'stopClean' && hurtN <= 1 ? 'resultNinaClean' : 'resultNinaKO';
    add(t + 0.2, 'nina', nb, { a: w, x: RW[hurtN] || hurtN }, 3, 0.7, 'react', { slack: 6, phase: 'post', round: roundOf(t) });
  }
  // an early finish without an explicit stoppage event
  if (!dec && !stop) finishCalls(dur, null);
  // the decision: suspense while we wait for the official cards (Nina's own card comes after the announcement)
  let ninaPick = null;
  if (dec && rc.length) {
    const tot = cardsThrough(N);
    if (tot) {
      const w = tot.t[0] === tot.t[1] ? -1 : tot.t[0] > tot.t[1] ? 0 : 1, close = tot.won[0] && tot.won[1] && Math.abs(tot.t[0] - tot.t[1]) <= 1;
      const x = `${numWord(Math.max(...tot.t))}, ${numWord(Math.min(...tot.t))}`;
      add(dur, 'nina', w < 0 ? 'ninaDecisionDraw' : close ? 'ninaDecisionClose' : 'ninaDecision', {}, 3, 0.4, 'analysis', { slack: 3, phase: 'post', round: N, maxDur: 5.4, pt: postToProgramme(dur, 3, breakLen, RS) });
      ninaPick = { w, x }; // said after Vince's announcement
    }
  }
  // comebacks (only when no hurt sequence already tells that story)
  let lastCb = -99; const cbDone = [false, false];
  for (const cb of comebacks) {
    if (cb.t - lastCb <= 20 || cbDone[cb.a] || episodes.some(ep => Math.abs(ep.start - cb.t) < 12)) continue;
    lastCb = cb.t; cbDone[cb.a] = true; add(cb.t + 1.2, 'rex', 'comeback', { a: cb.a }, 3, 0.85, 'big', { slack: 3 });
  }
  // clock cues + fatigue
  for (let r = 1; r <= N; r++) {
    const r0 = (r - 1) * RS;
    if (RS >= 75 && r0 + RS / 2 < dur && rand() < 0.6) add(r0 + RS / 2, 'rex', 'half', { round: r }, 0, 0.2, 'call', { slack: 3 });
    if (r0 + RS - 30 < dur) add(r0 + RS - 30, 'rex', 't30', { round: r }, 0, 0.2, 'call', { slack: 3 });
    if (r0 + RS - 10 < dur) add(r0 + RS - 10, 'rex', r === N ? 't10Final' : 't10', { round: r }, 2, 0.7, 'tense', { slack: 1.5 });
  }
  if (fight.frames?.length) for (let t = 3; t < dur; t += 0.5) { const f = frameAt(t); for (let i = 0; i < 2; i++) if (!lastSta[i] && f.f[i].sta < 32) { lastSta[i] = true; const nina = rand() < 0.7; add(t, nina ? 'nina' : 'rex', nina ? 'stamina' : 'tiredRex', { a: i, x: Math.round(f.f[i].sta) }, 1, 0.3, nina ? 'analysis' : 'call', { slack: 6 }); } }

  /* ---- placement ---- */
  const free = (s, e) => placed.every(p => e + GAP <= p.s || s >= p.e + GAP);
  const SLACK = [4, 2.5, 1.6, 1.2, 0.9, 0.8, 0.6];
  const keep = (L) => { placed.push(L); for (const g of gramsOf(L.text)) grams.add(g); for (const w of content(L.text)) (wordAt[w] = wordAt[w] || []).push(L.s); return L; };
  function place(c) {
    if (c.needs?.length && !c.needs.some(x => x.placed)) { if (!c.alt) return null; c = { ...c, bank: c.alt.bank, s: c.alt.s, needs: null, alt: null, src: c }; }
    const L = place1(c);
    if (L) { c.placed = true; if (c.src) c.src.placed = true; }
    return L;
  }
  function place1(c) {
    c.phase = c.phase || 'fight'; if (c.round == null) c.round = roundOf(c.t);
    const at = c.ptOverride ?? pt(c.t, c.phase === 'fight' ? c.round : 0);
    // play-by-play belongs inside its round: it must start before the bell and not run far past it
    const rEnd = c.phase === 'fight' && c.kind !== 'round' ? c.round * RS + (c.round - 1) * breakLen : Infinity;
    const cur = c.phase === 'fight' ? Iat(Math.min(c.t, dur)) : 0.3;
    const I0 = c.kind === 'analysis' || c.kind === 'corner' ? clamp(cur * 0.5 + c.base * 0.5, 0, 0.45)
      : c.kind === 'react' ? clamp(Math.max(c.base * 0.85, cur * 0.6 + c.base * 0.3), 0, 0.8)
        : clamp(Math.max(c.base * 0.9, cur * 0.75 + c.base * 0.35), 0, 1);
    const slack = c.slack ?? SLACK[c.pri] ?? 1;
    const text = c.text || choose(c.bank, c.s, I0, c.maxDur ?? Infinity, c.speaker, at);
    if (!text) return null;
    const d = estimateDur(text, c.speaker, I0, c.kind);
    for (let s = at; s <= at + slack + 1e-6; s += 0.1) {
      if (s >= rEnd - 0.3 || s + d > rEnd + 1.5) break;
      if (free(s, s + d)) return keep({ s, e: s + d, c, text, I: I0, d });
    }
    // a big moment that doesn't fit: try the shortest unused line in its bank
    if (c.pri >= 3 && !c.text) {
      const bank = B[c.bank] || [];
      const sh = bank.map((x, i) => ({ i, x: tidy(fill(x.replace(/^§/, ''), c.s)) })).filter(o => bank[o.i][0] !== '§' && !used.has(c.bank + o.i) && !used.has('txt:' + o.x)).sort((x, y) => x.x.length - y.x.length)[0];
      const short = sh?.x, d2 = short ? estimateDur(short, c.speaker, I0, c.kind) : 99;
      for (let s = at; s <= at + slack + 1e-6 && s < rEnd - 0.3 && s + d2 <= rEnd + 1.5; s += 0.1) if (free(s, s + d2)) { used.add('txt:' + short); used.add(c.bank + sh.i); return keep({ s, e: s + d2, c, text: short, I: I0, d: d2 }); }
    }
    if (!c.text) { used.delete('txt:' + text); }
    return null;
  }
  const order = C.map((c, i) => ({ c, i })).sort((x, y) => (y.c.pri - x.c.pri) || (x.c.t - y.c.t) || (x.i - y.i));
  const dropped = [];
  // A) the big moments and the important calls claim the air first
  for (const { c } of order) if (c.pri >= 2 && !place(c) && c.group) dropped.push(c);
  // A2) the division: where both stand today and what this fight means for the table / the finale (v4 standings)
  if (Array.isArray(opts.standings) && opts.standings[0] && opts.standings[1]) {
    const S = opts.standings, rk = (x) => (x.rank === 1 ? 'top of the division' : `${ORD[x.rank] || 'number ' + x.rank} in the division`);
    const rec = (x) => `${x.w} and ${x.l}${x.d ? ', ' + x.d + ' drawn,' : ''}`;
    const k = S[0].rank <= S[1].rank ? 0 : 1, X = S[k];
    const stake = (opts.stakes?.[k] || '').replace(/\.$/, '') || (opts.title ? '' : X.champion ? 'the belt is not on the line tonight, but the table is.' : X.rank <= 3 ? 'win this and he is right in the finale picture.' : 'every point counts on the road to the finale.');
    place({ t: Math.min(dur - 2, 9 + rand() * 4), speaker: 'nina', text: `${nm(k)} is ${rec(X)} today, ${rk(X)}${stake ? '; ' + stake.replace(/\.$/, '') + '.' : '.'}`, pri: 1, base: 0.2, kind: 'analysis', slack: 12, phase: 'fight' });
    const Y = S[1 - k];
    if (dur > RS * 0.8) place({ t: Math.min(dur - 2, RS * 0.62 + rand() * 4), speaker: 'nina', text: `And ${nm(1 - k)} comes in ${rec(Y)} today, ${rk(Y)}${opts.stakes?.[1 - k] ? '; ' + opts.stakes[1 - k].replace(/\.$/, '') + '.' : '.'}`, pri: 0, base: 0.2, kind: 'analysis', slack: 10, phase: 'fight' });
  }
  // B) the colour analyst: reads built from what has happened so far (who is landing, where, momentum, the cards, damage)
  const said = new Set();
  const once = (k, v) => (said.has(k) ? null : v);
  const nina = (t, maxDur, pri = 0, slack = 0.4, want = null) => {
    const r = roundOf(t), s = statsAt(t), rd = recentDmg(t), so = cardsThrough(r - 1);
    const lead = s[0].sig === s[1].sig ? -1 : s[0].sig > s[1].sig ? 0 : 1;
    const a = rand() < 0.5 ? 0 : 1, A = P[a];
    const hurtBefore = episodes.filter(ep => ep.last < t - 8 && ep.round <= r);
    const pool = {
      acc: () => { const x = s[a].att >= 12 ? Math.round(100 * s[a].sig / s[a].att) : 0; return x >= 42 ? ['ninaAccHi', { a, x }] : x && x <= 28 ? ['ninaAccLo', { a, x }] : null; },
      count: () => lead >= 0 && t > 20 && s[lead].sig - s[1 - lead].sig >= 4 ? ['ninaCount', { a: lead, x: s[lead].sig, y: s[1 - lead].sig }] : null,
      target: () => { for (const b of [a, 1 - a]) { const tg = ['legs', 'body'].find(x => s[b][x] >= 5); if (tg) return once('tg' + b + tg, [tg === 'legs' ? 'ninaTargetLegs' : 'ninaTargetBody', { a: b, n: NUMW[s[b][tg]] ? NUMW[s[b][tg]].toLowerCase() : s[b][tg], k: 'tg' + b + tg }]); } return null; },
      momentum: () => { const m = rd[0] - rd[1]; return Math.abs(m) > 14 ? ['ninaMomentum', { a: m > 0 ? 0 : 1 }] : null; },
      survived: () => { const ep = episodes.filter(x => !x.fin && x.last < t - 6 && x.last > t - 30).pop(); return ep ? once('sv' + ep.start, ['surviveNina', { a: ep.by, k: 'sv' + ep.start }]) : null; },
      callback: () => { const ep = hurtBefore.filter(x => x.round < r || x.last < t - 20).pop(); return ep ? once('cb' + ep.start, ['ninaCallback', { a: ep.by, round: ep.round, k: 'cb' + ep.start }]) : null; },
      cards: () => (so && r >= 2 ? ['ninaCards', { a: so.won[0] === so.won[1] ? a : so.won[0] > so.won[1] ? 0 : 1 }] : null),
      needs: () => { const b = lead >= 0 ? 1 - lead : a, k = 'needs_' + (P[b]?.style || ''); return B[k] && t > 25 ? ['needs_' + P[b].style, { a: b }] : null; },
      edge: () => ['ninaEdge', { a, x: attrEdge(P, a) }],
      stam: () => { const f = frameAt(t)?.f[a]; return f && f.sta < 55 ? once('st' + a, ['ninaStamina', { a, x: Math.round(f.sta), k: 'st' + a }]) : null; },
      predict: () => (t > 30 ? once('pred', ['ninaPredict', { a: lead >= 0 ? lead : a, k: 'pred' }]) : null),
      record: () => (A?.record && !opts.standings?.[a] ? once('rec' + a, ['ninaRecord', { a, x: `${A.record.w} wins and ${A.record.l} losses`, k: 'rec' + a }]) : null),
      catch: () => (A?.personality?.catchphrases?.length ? once('cp' + a, ['ninaCatch', { a, cpi: Math.floor(rand() * A.personality.catchphrases.length), k: 'cp' + a }]) : null),
      origin: () => (A?.origin ? once('or' + a, ['ninaOrigin', { a, x: A.origin, k: 'or' + a }]) : null),
      reach: () => once('re' + a, ['ninaReach', { a, x: reachFor(A).inches + '-inch', k: 're' + a }]),
      iq: () => (A?.attrs?.fightIQ >= 75 ? once('iq' + a, ['ninaIQ', { a, k: 'iq' + a }]) : null),
      heart: () => (A?.attrs?.heart >= 75 ? once('ht' + a, ['ninaHeart', { a, k: 'ht' + a }]) : null),
      style: () => ['fillerNina', { a }],
      range: () => [A?.style === 'kung_fu' ? 'kungfuNina' : 'rangeNina', { a }],
      feel: () => (t < 30 ? ['feelNina', { a }] : null),
    };
    const order2 = want === 'needs' ? ['needs', 'momentum', 'target'] : want === 'winning' ? ['cards', 'count', 'momentum', 'acc'] : want === 'working' ? ['target', 'acc', 'count', 'range'] : null;
    const all = Object.keys(pool);
    // the data-driven reads first, the profile trivia second
    const weighted = ['survived', 'survived', 'acc', 'count', 'target', 'momentum', 'callback', 'cards', 'needs', 'stam', 'predict', 'feel', 'acc', 'count', 'target', 'momentum', 'callback', 'needs', 'style', 'range', 'edge', 'record', 'catch', 'origin', 'reach', 'iq', 'heart'];
    const tries = order2 ? order2.concat(Array.from({ length: 4 }, () => pickR(weighted))) : Array.from({ length: 8 }, () => pickR(weighted));
    for (const key of tries) {
      const o = (pool[key] || pool.style)(); if (!o) continue;
      const L = place({ t, speaker: 'nina', bank: o[0], s: o[1], pri, base: 0.15, kind: 'analysis', slack, maxDur, phase: 'fight' });
      if (L) { if (o[1].k) said.add(o[1].k); return L; }
    }
    return null;
  };
  if (opts.fill !== false) for (let r = 1; r <= roundOf(dur); r++) for (const k of [13, 28, 43]) {
    const t = (r - 1) * RS + k + rand() * 3;
    if (t > dur - 2) continue;
    const near = placed.some(p => p.c.speaker === 'nina' && Math.abs(p.s - pt(t, r)) < 9);
    if (!near) nina(t, 7, 1, 3);
  }
  // C) the rest of the play-by-play
  for (const { c } of order) if (c.pri < 2 && !place(c) && c.group) dropped.push(c);

  // summarise bursts that didn't get air: ≥3 landed by one fighter within ~6 s → one summary line
  for (let a = 0; a < 2; a++) {
    const ds = dropped.filter(c => c.group.a === a).sort((x, y) => x.t - y.t);
    let k = 0;
    while (k < ds.length) {
      let j = k, n2 = ds[k].group.landed;
      while (j + 1 < ds.length && ds[j + 1].t - ds[k].t < 6) { j++; n2 += ds[j].group.landed; }
      if (n2 >= 3) place({ t: ds[j].t + 0.2, speaker: 'rex', bank: 'flurrySum', s: { a, n: n2 }, pri: 1, base: 0.55, kind: 'big', slack: 3, phase: 'fight' });
      k = j + 1;
    }
  }

  /* ---- breaks: recap, the card, the corners ---- */
  const lastRound = roundOf(dur);
  for (let r = 1; r < lastRound; r++) {
    const b0 = breakToProgramme(r, 0, breakLen, RS), b1 = b0 + breakLen;
    const st = roundStats(ev, (r - 1) * RS, r * RS), cd = cardOf(r);
    const bl = (bank, s, pri, speaker, kind, bt, text) => place({ t: r * RS, ptOverride: b0 + bt, speaker, bank, text, s, pri, base: 0.35, kind, slack: Math.max(0, breakLen - bt - 3), phase: 'break', round: r, maxDur: b1 - (b0 + bt) - 0.5 });
    const lead = cd ? (cd.w ?? -1) : st[0].score === st[1].score ? -1 : st[0].score > st[1].score ? 0 : 1;
    const hurtEp = lead >= 0 && episodes.find(ep => ep.round === r && ep.by === lead);
    if (hurtEp && rand() < 0.7) bl('breakRexBig', { a: lead, round: r }, 3, 'rex', 'break', 1.2);
    else if (lead < 0 || cd?.split) bl(rand() < 0.6 ? 'breakRexClose' : 'breakRex', { round: r }, 3, 'rex', 'break', 1.2);
    else bl('breakRex', { round: r }, 3, 'rex', 'break', 1.2);
    if (lead >= 0 && cd?.split && !episodes.some(ep => ep.round === r)) bl('breakNinaSplit', { a: lead, round: r }, 3, 'nina', 'analysis', 3);
    else if (lead >= 0 && cd && cd.m >= 2) bl('breakNina108', { a: lead, round: r }, 3, 'nina', 'analysis', 3);
    else if (lead >= 0 && st[lead].kd) bl('breakNinaKd', { a: lead, round: r }, 3, 'nina', 'analysis', 3);
    else if (hurtEp) bl('breakNinaHurt', { a: lead, round: r }, 3, 'nina', 'analysis', 3);
    else if (lead >= 0 && st[lead].td >= 2 && st[lead].td > st[1 - lead].td) bl('breakNinaTd', { a: lead, round: r, x: st[lead].td }, 3, 'nina', 'analysis', 3);
    else if (lead >= 0 && st[lead].sig < st[1 - lead].sig) bl('breakNinaDmg', { a: lead, round: r }, 3, 'nina', 'analysis', 3);
    else if (lead >= 0 && st[lead].sig !== st[1 - lead].sig) bl('breakNina', { a: lead, round: r, x: st[lead].sig, y: st[1 - lead].sig }, 3, 'nina', 'analysis', 3);
    else bl('breakNinaEven', { a: st[0].score >= st[1].score ? 0 : 1, x: st[0].sig }, 3, 'nina', 'analysis', 3);
    const corners = ev.filter(e => e.type === 'corner' && e.t >= r * RS - 1 && e.t <= r * RS + breakLen + 1);
    corners.forEach((c, k) => bl('cornerNina', { a: c.actor ?? 0, x: trimQuote(c.text, 16) }, 2, 'nina', 'corner', 6 + k * 5));
    if (r + 1 === N) bl('breakLast', {}, 1, 'rex', 'break', breakLen - 4.5);
    else if (N === 5 && r === 3) bl('breakChamp', {}, 1, 'rex', 'break', breakLen - 4.5);
    else bl('breakNext', { next: r + 1 }, 1, 'rex', 'break', breakLen - 3.5);
  }

  /* ---- lulls: Nina's reads, Rex's scene-setting, and the two of them talking ---- */
  const rexLull = (t, maxDur) => {
    const f = frameAt(t)?.f, ra = recentAtt(t), busy = ra[0] !== ra[1] ? (ra[0] > ra[1] ? 0 : 1) : (rand() < 0.5 ? 0 : 1);
    let bank = 'press', s = { a: busy };
    if (t < 25) bank = 'feelOut';
    else if (f && /^ground/.test(f[0].pos)) { bank = 'groundRex'; s.a = f[0].pos === 'ground_top' ? 0 : 1; }
    else if (f && f[0].pos === 'clinch') bank = 'clinchRex';
    else if (ra[0] + ra[1] < 3) bank = 'lullQuiet';
    return place({ t, speaker: 'rex', bank, s, pri: 0, base: 0.2, kind: 'call', slack: 0.3, maxDur, phase: 'fight' });
  };
  const ASK = [['askSeeing', null], ['askNeeds', 'needs'], ['askWinning', 'winning'], ['askWorking', 'working']];
  const exchange = (t, room) => {
    const s = statsAt(t), lead = s[0].sig >= s[1].sig ? 0 : 1, q = pickR(ASK);
    if (q[1] === 'winning' && t < 40 && !cardsThrough(roundOf(t) - 1)) return null;
    const Lq = place({ t, speaker: 'rex', bank: q[0], s: { a: lead }, pri: 0, base: 0.25, kind: 'call', slack: 0.3, maxDur: 2.6, phase: 'fight' });
    if (!Lq) return null;
    const off = (roundOf(t) - 1) * breakLen, ta = Lq.e + GAP - off + 0.05;
    const La = nina(ta, room - (Lq.e - Lq.s) - GAP - 0.4, 0, 0.3, q[1]);
    if (!La) { placed.splice(placed.indexOf(Lq), 1); return null; }
    return La;
  };
  if (opts.fill !== false) {
    // walk each round in fight time (programme time = fight time + off inside a round)
    for (let r = 1; r <= lastRound; r++) {
      const r0 = (r - 1) * RS, r1 = Math.min(r * RS, dur), off = (r - 1) * breakLen;
      let cur = r0 + 3.5;
      for (let guard = 0; guard < 60 && cur < r1 - 3; guard++) {
        const ps = cur + off;
        const busy = placed.find(p => p.s - GAP < ps && p.e + GAP > ps);
        if (busy) { cur = busy.e + GAP - off + 0.01; continue; }
        const next = placed.filter(p => p.s >= ps).sort((x, y) => x.s - y.s)[0];
        const room = Math.min(next ? next.s : Infinity, r1 + off - 0.4) - ps - GAP;
        if (room < 3.2) { cur = next ? next.e + GAP - off + 0.01 : r1; continue; }
        // breathing room: commentators don't talk wall to wall
        const lead = room > 6 ? 0.9 : 0.3, t0 = cur + lead, maxDur = room - lead - 0.2;
        const roll = rand();
        let L = null;
        if (roll < 0.22 && maxDur > 7.5 && t0 > 15) L = exchange(t0, maxDur);
        if (!L && roll < 0.5 && Iat(t0) > 0.22) L = rexLull(t0, maxDur);
        if (!L) L = nina(t0, maxDur);
        cur = L ? L.e + GAP - off + 0.6 : cur + 1.5;
      }
    }
  }

  /* ---- after the fight: the announcer and a last word ---- */
  if (opts.announcer !== false && R.method) {
    const endP = postToProgramme(dur, 0, breakLen, RS);
    const d0 = opts.announceDelay ?? (dec ? 6 : 3.5);
    const vl = vinceResult(R, P, N);
    let at = Math.max(endP + d0, ...placed.filter(p => p.s >= endP - 3).map(p => p.e + 0.6));
    for (const [text, say] of vl) {
      const d = estimateDur(say, 'vince', 0.6, 'announce');
      placed.push({ s: at, e: at + d, c: { speaker: 'vince', pri: 5, kind: 'announce', phase: 'post', t: dur, round: lastRound }, text, sayText: say, I: 0.6, d });
      at += d + 0.5;
    }
    if (dec && ninaPick) {
      const pw = ninaPick.w, ow = R.winner ?? -1;
      const bank = pw < 0 ? (ow < 0 ? 'ninaPickDraw' : 'ninaPickEven') : pw === ow ? 'ninaPickAgree' : 'ninaPickDiffer';
      const L = place({ t: dur, ptOverride: at + 0.3, speaker: 'nina', bank, s: { a: Math.max(0, pw), x: ninaPick.x }, pri: 2, base: 0.4, kind: 'analysis', slack: 2, phase: 'post', round: lastRound });
      if (L) at = L.e + 0.2;
    }
    // after a finish the post-fight show takes the mic ~26 s after the stoppage (show.js postPlan: live 6 + finish 10 + result 10)
    const showAt = dec ? Infinity : endP + 25.6, room = showAt - (at + 0.3);
    if (R.winner != null && room > 1.2) place({ t: dur, ptOverride: at + 0.3, speaker: 'rex', bank: 'resultRex', s: { a: R.winner }, pri: 2, base: 0.75, kind: 'call', slack: dec ? 3 : 0.5, maxDur: dec ? Infinity : room - 0.6, phase: 'post', round: lastRound });
  }

  /* ---- output ---- */
  placed.sort((x, y) => x.s - y.s);
  return placed.map((L, i) => {
    const c = L.c, I = +L.I.toFixed(2);
    return {
      id: `${fight.seed ?? 'f'}:${i}`, speaker: c.speaker, text: L.text,
      say: L.sayText || shapeSpeech(L.text, I, c.kind, c.speaker),
      t: +(c.phase === 'fight' ? Math.min(dur, c.t) : c.t).toFixed(2), pt: +L.s.toFixed(2), dur: +L.d.toFixed(2),
      priority: c.pri, intensity: I, kind: c.kind, phase: c.phase || 'fight', round: c.round,
    };
  });
}

/** intensity curve sampled for a UI meter: [{ pt, i }] */
export function intensityTrack(script) { return script.map(l => ({ pt: l.pt, i: l.intensity })); }

/* ============================== helpers ============================== */
function trimQuote(text, maxWords) {
  const s = String(text || '').replace(/^Plan:\s*/i, '').replace(/[“”"]/g, '').trim();
  const sentences = s.split(/(?<=[.!?])\s+/);
  let out = '';
  for (const x of sentences) { if ((out + ' ' + x).trim().split(/\s+/).length > maxWords && out) break; out = (out + ' ' + x).trim(); }
  const w = out.split(/\s+/);
  if (w.length > maxWords + 4) out = w.slice(0, maxWords).join(' ').replace(/[,;:]$/, '') + '.';
  return out;
}
function roundStats(ev, t0, t1) {
  const s = [0, 1].map(() => ({ sig: 0, td: 0, kd: 0, dmg: 0, score: 0 }));
  for (const e of ev) {
    if (e.t < t0 || e.t >= t1) continue;
    const a = e.actor ?? 0;
    if (e.type === 'strike' && e.outcome === 'landed') { s[a].sig++; s[a].dmg += e.dmg || 0; }
    else if (e.type === 'takedown' && e.outcome === 'success') s[a].td++;
    else if (e.type === 'knockdown') s[e.by ?? 1 - a].kd++;
  }
  for (const x of s) x.score = x.dmg + x.td * 8 + x.kd * 40;
  return s;
}
function attrEdge(P, a) {
  const A = P[a]?.attrs || {}, D = P[1 - a]?.attrs || {};
  let best = null; for (const k of Object.keys(A)) { const d = A[k] - (D[k] ?? 0); if (!best || d > best.d) best = { k, d, a: A[k], b: D[k] }; }
  if (!best) return 'experience';
  return { power: 'power', speed: 'hand speed', stamina: 'cardio', chin: 'chin', reach: 'reach', striking: 'striking', kicking: 'kicking', clinch: 'clinch work', wrestling: 'wrestling', grappling: 'grappling', subDefence: 'submission defence', footwork: 'footwork', fightIQ: 'fight IQ', composure: 'composure', aggression: 'aggression', heart: 'heart' }[best.k] || (ATTR_LABEL[best.k] || best.k).toLowerCase();
}
/** Vince's result readout: [[caption, spoken], ...] for N rounds */
export function vinceResult(result, P, N) {
  const out = [], w = result.winner, W = w == null ? null : P[w], m = result.method;
  const rw = RW[N] || N;
  if (m === 'DEC' || m === 'SPLIT' || m === 'DRAW') {
    const sc = result.scorecards || [];
    const card = (c) => `${Math.max(c[0], c[1])}-${Math.min(c[0], c[1])}`, spoken = (c) => card(c).replace('-', ', ');
    const same = sc.length === 3 && sc.every(c => c[0] === sc[0][0] && c[1] === sc[0][1]);
    if (same) out.push([`Ladies and gentlemen, after ${rw} rounds, all three judges score the contest ${card(sc[0])}...`, `Ladies and gentlemen, after ${rw} rounds, all three judges score the contest ${spoken(sc[0])}.`]);
    // numbers only (no names) until the winner is read, as real announcers do; then the kind of decision
    else if (sc.length === 3) out.push([`We go to the judges' scorecards... ${sc.map(card).join(', ')}...`, `We go to the judges' scorecards. ${sc.map(spoken).join('. ')}.`]);
    else out.push([`Ladies and gentlemen, after ${rw} rounds, we go to the judges' scorecards.`, `Ladies and gentlemen, after ${rw} rounds, we go to the judges' scorecards.`]);
    if (w == null) out.push(['This contest... is declared... a DRAW!', 'This contest is declared, a draw!']);
    else out.push([`For the winner, by ${(result.detail || 'decision').toLowerCase()}... ${W.name.toUpperCase()}!`, `For the winner, by ${(result.detail || 'decision').toLowerCase()}. ${cap(W.name)}!`]);
  } else {
    const how = m === 'SUB' ? 'submission' : m === 'TKO' ? 'technical knockout' : 'knockout';
    const t = Math.max(0, result.time || 0), ts = Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
    out.push([`Ladies and gentlemen, referee ${REFEREE} calls a stop to this contest at ${ts} of round ${RW[result.round] || result.round}...`, `Ladies and gentlemen, referee ${REFEREE} calls a stop to this contest at ${ts.replace(':', ' ')} of round ${RW[result.round] || result.round}.`]);
    if (W) out.push([`Declaring your winner, by ${how}... ${(W.first || '').toUpperCase()} “${(W.nickname || '').toUpperCase()}” ${W.name.toUpperCase()}!`, `Declaring your winner, by ${how}. ${W.first || ''}, ${W.nickname || ''}, ${cap(W.name)}!`]);
  }
  return out;
}
