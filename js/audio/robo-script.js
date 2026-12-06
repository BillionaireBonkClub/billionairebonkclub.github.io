// ROBO ARENA commentary (ROBO-SHOW, contract docs/plans/2026-12-04-robo-channel-contract.md). The match is fully known before
// the first wheel turns (the page simulates it in a worker during the preview), so the whole commentary track is written in
// advance. The Robo booth (v2) is its own: Jax Rourke calls it, Tilly Marsh (engineer + analyst) reads it (build-team
// insight, damage, tactics), Vince Valentine reads the result (that lives in robo-show.js, the post segment).
//
// buildRoboScript(md, slot, opts) -> Line[]  (sorted by pt)
//   md   = MatchData (docs/robo-api.md), slot = the channel slot ({ season, slot, ... } or a number; seeds the wording)
//   opts = { teams: { robotId: { name, chief, personality } }, notes: { robotId: 'why' note }, records: { robotId: { w, l } } }
// Line = { id, speaker:'jax'|'tilly'|'kit'|'chief_<id>'|'vince', text, say, t /*match clock*/, pt /*programme clock: the match clock, negative
//          before the start*/, dur, priority 0..6, intensity 0..1, kind, phase:'match'|'replay', lean? }
// The clock: one programme clock per slot, pt = seconds since the match start (preview -75..-15, intro -15..0, match 0..180,
// post 180..225). If the match ends early, the time to 180 s is the replay window (replayPlan in robo-show.js), talked over.
// Rules (contract): deterministic (seeded from md.seed + slot), no line, template or 4-word phrase twice in a match, emotion
// that builds to the big moments, never the result before Vince's announcement (a KO / pit / out is called live as it
// happens; in a judges' decision nobody leans in the last 25 s or after the bell).
import { SPEAKERS, prosody, shapeSpeech as shapeSpeechMMA, estimateDur as estimateDurMMA } from './script.js';
import { roboProfile, roboSpeakerInfo, profileDur, profileProsody } from './robo-voices.js';
import { decodeMatch, channelAt, poseAt } from '../robo/replay.js';
import { getRobot } from '../robo/roster.js';
import { BUILD_TEAMS } from '../robo/teams.js';

export { SPEAKERS, prosody };
export const ROBO_LENS = { preview: 60, intro: 15, match: 180, post: 45 };
export const MATCH_SECS = 180;
export const JUDGES_GAP = 10; // a judges' decision: the buzzer call + Tilly's suspense line, then Vince (robo-show post)
export const PT = { preview: -75, intro: -15, match: 0, post: 180, end: 225 };

/* ============================== small helpers (shared with robo-show.js) ============================== */
export function hashStr(s) { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
export function mkRng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const slotKey = (slot) => (slot == null ? '' : typeof slot === 'object' ? `${slot.season ?? ''}:${slot.slot ?? slot.cycle ?? slot.id ?? ''}` : String(slot));
/** 'GAS FEE' -> 'Gas Fee', 'SYBIL' -> 'Sybil' (captions read like a broadcast, and voices don't spell out all-caps) */
export const titleName = (s) => String(s || '').toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, p, c) => p + c.toUpperCase());
export const NUMW = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
/** 0..999 as words ('forty-five', 'one hundred and ten') */
export const numWord = (n) => { n = Math.round(+n); if (!(n >= 0) || n > 999) return String(n); if (n <= 20) return NUMW[n]; if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + NUMW[n % 10] : ''); return NUMW[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' and ' + numWord(n % 100) : ''); };
/** archetype -> how Tilly names it, what the weapon is called, and what it wants */
export const ARCH = {
  drum: { label: 'drum spinner', w: ['drum', 'beater drum', 'spinning drum'], wants: 'to get its nose under you and kick you into the air' },
  hbar: { label: 'horizontal bar spinner', w: ['bar', 'undercutter', 'big bar'], wants: 'your wheels, from the side, at full speed' },
  shell: { label: 'shell spinner', w: ['shell', 'spinning shell', 'steel shell'], wants: 'you to drive into it. Anywhere you touch, you get hit' },
  flipper: { label: 'flipper', w: ['flipper', 'flipper lid', 'pneumatic flipper'], wants: 'its wedge under you and a hazard nearby' },
  crusher: { label: 'crusher', w: ['beak', 'jaws', 'crushing beak'], wants: 'a grip, then six seconds of pressure' },
  hammer: { label: 'overhead axe', w: ['axe', 'hammer', 'overhead axe'], wants: 'you sitting still in front of it, just for a moment' },
  sidesaws: { label: 'twin-saw', w: ['saws', 'twin saws', 'buzzsaws'], wants: 'to slide alongside and cut off whatever sticks out' },
  clamp: { label: 'clamp and flamethrower', w: ['clamp', 'grabber', 'burner'], wants: 'to grab you, cook you and carry you to a hole' },
  wedge: { label: 'wedge', w: ['wedge', 'forks', 'knife-edge wedge'], wants: 'to get under you first and push you into trouble' },
  vdisc: { label: 'vertical disc spinner', w: ['disc', 'vertical disc', 'big disc'], wants: 'one clean uppercut, lined up straight' },
  multibot: { label: 'multibot', w: ['pods', 'spiked pods', 'swarm'], wants: 'to surround you and steal the position' },
  tank: { label: 'tracked saw tank', w: ['saw turret', 'turret saw', 'saw'], wants: 'a long, slow grind, and it is happy to wait' },
};
const archOf = (r) => ARCH[r?.archetype] || { label: 'robot', w: ['weapon'], wants: 'an opening' };
const FAMILY = { drum: 'spin', disc: 'spin', bar: 'spin', shell: 'spin', hammer: 'axe', beak: 'bite', clamp: 'bite', saw: 'saw', flame: 'burn', fire: 'burn', ram: 'ram', flipper: 'ram', spikes: 'ram', slam: 'slam' };
const HAZ_NAME = { pit: 'the Sump', floorsaw: 'the Gutter Saws', vent: 'the Burner Vent', forge: 'the Drop Forge', rasp: 'the Rasp Wall', carousel: 'the Carousel', plate: 'the Live Plate' };
const hazName = (h) => (h?.name ? 'the ' + titleName(String(h.name).replace(/^THE\s+/i, '')) : HAZ_NAME[h?.kind] || 'the hazard');

/** a part id said aloud: 'wheel_fl' -> 'front-left wheel', 'armour_right' -> 'right-side armour', 'saw_l' -> 'left saw' */
export function partPhrase(md, robotId, pid) {
  const R = md.robots.find(r => r.id === robotId);
  const base = String(pid || '').replace(/_(\d)$/, ''), pod = /_(\d)$/.exec(pid || '');
  const part = R?.parts?.find(p => p.pid === pid);
  const kind = part?.kind || base.split('_')[0];
  const side = { l: 'left', r: 'right', fl: 'front-left', fr: 'front-right', rl: 'rear-left', rr: 'rear-right', ml: 'middle-left', mr: 'middle-right' };
  let s;
  const m = /^(wheel|track|arm|saw)_(fl|fr|rl|rr|ml|mr|l|r)$/.exec(base);
  if (m) s = `${side[m[2]]} ${m[1] === 'arm' ? 'saw arm' : m[1]}`;
  else if (/^armour_(\w+)$/.test(base)) { const f = base.split('_')[1]; s = f === 'top' ? 'top armour' : f === 'front' ? 'front armour' : f === 'rear' ? 'rear armour' : `${f}-side armour`; }
  else if (base === 'wedge_rear') s = 'rear wedge';
  else if (kind === 'srimech') s = 'self-righting arm';
  else if (kind === 'axe_head' || base === 'axe') s = 'axe head';
  else if (kind === 'hammer') s = 'axe arm';
  else if (kind === 'flamer') s = 'flame nozzle';
  else if (base === 'mount' || base === 'mount2') s = 'weapon mount';
  else s = { drum: 'drum', disc: 'disc', bar: 'bar', shell: 'shell', saw: 'saw', flipper: 'flipper', beak: 'beak', clamp: 'clamp', arm: 'arm', turret: 'turret', boom: 'boom', wedge: 'wedge', forks: 'forks', spikes: 'spikes', chassis: 'chassis', battery: 'battery', board: 'control board', motor: 'motor', beacon: 'beacon' }[base] || { arm: 'arm', armour: 'armour', track: 'track', wheel: 'wheel' }[kind] || base.replace(/_/g, ' ');
  if (pod && R?.units?.length > 1) s += ` on pod ${numWord(+pod[1] + 1)}`;
  return s;
}
const isWeaponPart = (md, rid, pid) => { const R = md.robots.find(r => r.id === rid); const k = R?.parts?.find(p => p.pid === pid)?.kind; return ['drum', 'disc', 'bar', 'shell', 'saw', 'flipper', 'hammer', 'axe_head', 'beak', 'clamp', 'flamer', 'turret'].includes(k); };
const isWheelPart = (md, rid, pid) => { const R = md.robots.find(r => r.id === rid); const k = R?.parts?.find(p => p.pid === pid)?.kind; return k === 'wheel' || k === 'track'; };
const isArmourPart = (md, rid, pid) => { const R = md.robots.find(r => r.id === rid); const k = R?.parts?.find(p => p.pid === pid)?.kind; return k === 'armour' || k === 'wedge' || k === 'forks' || k === 'spikes'; };
/** the build team of a robot: SIM's teams.js data when the channel passes it, else the roster's team name */
export function crewOf(id, opts = {}) {
  const t = opts.teams?.[id] || BUILD_TEAMS?.[id] || null;
  const name = t?.name || getRobot(id)?.team || 'the build';
  return { name: String(name).replace(/^the\s+/i, ''), chief: t?.chief || null, personality: t?.personality || null };
}
/** words with which a spoken text could reveal a result (the no-spoiler check uses the same list) */
/** a build-team note for a robot: teams.js redesign gives { id: [string] }, a plain string is fine too */
export const noteOf = (opts, id) => { const n = opts?.notes?.[id]; const x = Array.isArray(n) ? n[0] : n; return x ? String(x) : null; };
export const RESULT_WORDS = /\b(wins?|winning|winner|won(?!')|victory|victorious|champion|takes it|got it done|has done enough|deserved|decision goes|gets the nod)\b/i;

/* ============================== the booth ============================== */
// The Robo Arena has its own booth (v2, 5 Dec): MMA keeps Rex Calloway + Dr. Nina Volt, the robots get
//   Jax Rourke   play-by-play: a former kart-racing pit-lane reporter, quick, warm, garage-and-gearbox words, contractions;
//   Tilly Marsh  engineer + analyst: built and drove robots for years, dry, exact, kilojoules and fasteners, no contractions;
//   Kit Varga    pit-lane reporter (pit-crew segment before the match, the crew interview after it);
//   crew chiefs  the twelve build-crew chiefs (js/robo/teams.js), speaker 'chief_<robotId>' (js/audio/robo-voices.js);
//   Vince Valentine stays the AI Sports announcer (results).
export const ROBO_SPEAKERS = Object.fromEntries(['jax', 'tilly', 'kit', 'vince'].map(k => [k, roboSpeakerInfo(k)]));
/** the caption identity of a line's speaker */
export const speakerInfo = (line) => roboSpeakerInfo(line?.speaker);
/** delivery of a robo speaker by intensity (the profile's; Vince as the MMA show) */
export function roboProsody(speaker, intensity = 0.3, kind = '') { const p = roboProfile(speaker); return p ? profileProsody(p, intensity, kind) : prosody(speaker, intensity, kind); }
/** estimated spoken seconds for a robo line: the same numbers the voice uses (js/audio/voice-profile.js) */
export function estimateDur(text, speaker = 'jax', intensity = 0.3, kind = '') { const p = roboProfile(speaker); return p ? profileDur(text, p, intensity, kind) : estimateDurMMA(text, speaker, intensity, kind); }
/** caption text -> what the voice says (Jax shapes like a caller, everyone else like an analyst) */
export function shapeSpeech(text, intensity = 0.3, kind = '', speaker = 'jax') {
  return shapeSpeechMMA(text, intensity, kind, speaker === 'jax' ? 'rex' : speaker === 'vince' ? 'vince' : 'nina');
}

/* ============================== the phrase banks ============================== */
// Slots: {A} actor, {D} other, {W} the actor's weapon, {DW} the other's weapon, {P} a part, {H} a hazard, {x} {y} free,
// {n} digits, {N} a number word, {L} robots left (word), {M} the actor's team-mate, {T} a 2v2 side, {K} the actor's build
// team, {AA} {DA} archetype labels. '§' = a signature line: at most three a match, never twice.
// Jax talks in contractions and garage words; Tilly in full sentences, numbers and fasteners. Neither says a result word.
export const RB = {
  /* ---- the start ---- */
  start: ['Green light! Three minutes, and the floor is theirs!', 'And they\'re off the line! Here we go!', 'Wheels turning, weapons waking up, we\'re racing!', 'Away they go! Three minutes of pure workshop violence!', 'There\'s the green, and nobody\'s waiting around!', 'Clock\'s running! Let\'s see what the crews built!'],
  start2v2: ['Two pairs, one floor, and we\'re rolling!', 'Partners side by side, and that\'s the green light!', 'Doubles under way! Four machines, two crews to a side!', 'And the tag match is live! Mind your partner!'],
  startFfa: ['Four machines, one floor, and the green light\'s on!', 'Every robot for itself, and we\'re away!', 'Four in, no friends, and that\'s the start!', 'The four-way is live! Eyes in the back of your chassis!'],
  firstHit: ['First contact, and it\'s {A}!', '{A} gets there first and lands it!', 'Opening shot goes to {A}!', 'There\'s the first touch, courtesy of {A}.', '{A} strikes first, and it connects!'],

  /* ---- hits by weapon family and size ---- */
  spinBig: ['Oh, the {W} lands flush! {D} goes flying!', 'Monster hit from {A}! {D} launched!', '{A} catches {D} square with the {W}!', 'Bang! {D} bounces off that {W}!', 'Enormous shot from {A}!', 'Sparks like a grinder shop! {A} rips into {D}!', 'That {W} just rang {D} like a bell!', 'Flat out, full contact! {D} sent across the floor!', '{A} unloads everything into {D}!', '{D} took that like a car door in a crash test!', 'Every kilo of that {W} went into {D}!', 'Off the {W} and {D} is airborne!', '§Somebody check the welds on {D}! What a shot from {A}!', 'Crunch! {D} ate the full {W}!'],
  spinHit: ['{A} clips {D} with the {W}.', 'Tidy contact from the {W}.', '{A} takes a bite out of {D}.', 'The {W} catches the edge of {D}.', 'Little spray of sparks as {A} connects.', '{D} wears a shot off the {W}.', '{A} chips away with the {W}.', 'Neat touch from {A}.', '{A} finds {D} with the {W}.', 'That {W} keeps finding metal.', 'Glancing blow, {A}.', '{D} gets nicked by the {W}.', 'Contact! {A} scores with the {W}.', 'The {W} kisses {D} and flicks it away.'],
  axeBig: ['The axe comes down! Right through the lid of {D}!', '{A} buries the axe in {D}!', 'What a swing! {A} splits the top of {D}!', 'Thwack! That axe went in to the handle!', '{A} picks its moment and drives it home!', 'Down comes the hammer, and {D} felt every kilo!', 'Dead centre! {A} caves in the roof of {D}!', 'That blow echoed round the whole building!', 'Straight down on {D}, and it bit deep!', '{A} swings for the lighting rig and connects!'],
  axeHit: ['{A} drops the axe on {D}.', 'Another swing from {A}, and it lands.', 'Axe connects.', '{A} taps the top armour of {D}.', '{A} keeps swinging, keeps scoring.', 'The axe glances off {D}.', '{A} lands a chop on {D}.', 'Clunk. {A} finds the roof of {D}.', 'Down it comes again from {A}.'],
  biteBig: ['{A} has bitten deep into {D}!', 'The jaws shut! {D} is being crushed!', '{A} sinks the beak in and squeezes!', 'Massive pressure from {A}! Something in {D} is giving way!', 'Crunch! {A} bites right through!'],
  biteHit: ['{A} gets a bite on {D}.', 'The {W} closes on {D}.', '{A} nips at {D}.', 'A squeeze from {A}.', '{A} grips and crushes.', 'The {W} snaps shut on {D}.'],
  sawBig: ['The {W} tears into {D}!', 'Look at the sparks! {A} is slicing {D} open!', '{A} opens up {D} with the {W}!', 'A deep cut from the {W}!'],
  sawHit: ['{A} runs the {W} along {D}.', 'Sparks as the {W} bites.', 'The {W} digs into {D}.', '{A} catches {D} with the {W}.', 'A quick slice from {A}.'],
  burnBig: ['{A} sets {D} alight!', 'A sheet of fire over {D}!', '{A} torches {D}!'],
  burnHit: ['{A} lights up {D}.', 'Flames lick over {D}.', '{A} gives {D} a blast of heat.', 'A puff of flame from {A}.'],
  ramBig: ['{A} slams into {D} flat out!', 'Heavy collision! {A} smashes into {D}!', '{A} piles into {D}, nose first!', 'What a hit! {A} drives straight through {D}!', 'Head-on at full throttle! {D} took all of it!', '{A} rams {D} so hard it bounces!'],
  ramHit: ['{A} rams {D}.', '{A} shoves into {D}.', 'Bit of contact, {A} into {D}.', '{A} bumps {D} off its line.', '{A} drives in hard.', '{A} gets its nose into {D}.', 'Pushing and shoving, and {A} gets the better of it.', '{D} gets bundled sideways by {A}.', '{A} leans on {D}.', 'Nudge from {A}.'],
  slamBig: ['{D} hits the wall with a crash!', 'Into the screen goes {D}, hard!', '{D} smashes into the arena wall!', 'What an impact! {D} bounces off the wall!', '{D} came down on its roof, and that was ugly!', 'Clang! {D} crunches into the barrier!'],
  slamHit: ['{D} thuds into the wall.', '{D} clatters off the barrier.', 'Hard landing for {D}.', '{D} bumps the wall.', '{D} crashes back down.'],
  hitAgain: ['And again! {A} with the {W}!', '{A} goes back to the same spot, and the {W} lands once more!', 'Same story! {D} can\'t get away from that {W}!', 'There it is once more! {A} keeps punishing {D}!', 'How many is that now? {A} hammering {D}!', '{D} has no answer for that {W}!', 'Another one! {A} is in a rhythm!'],
  hitFlurry: ['{A} is all over {D}! Hit after hit!', '{N} hits in a few seconds from {A}!', 'Relentless from {A}! {D} can\'t escape!', '{A} is teeing off on {D}!', '{D} is taking a pasting! {A} won\'t stop!', 'Hit, hit, hit! {A} keeps pouring it on!', '{A} has {D} cornered and is unloading!'],
  tillyQuick: ['{D} is in real bother.', 'Ruthless from {A}.', 'I did not like the sound of that for {D}.', '{A} means business, Jax.', 'The {K} crew will feel that one.', 'Nobody wants to stand in front of {A} right now.', 'That is a lot of scrap metal, Jax.', 'Chaos, Jax. Lovely, engineered chaos.', 'Look at the debris!', '{D} needs to get out of there.', 'That is the plan working, Jax.', 'Goodness me.', '{D} cannot absorb many more of those.', 'Textbook.', 'That is how you use an arena.', '{A} is having one of those days.', 'That rattled the bolts in the grandstand.', 'Brave from {D}, but expensive.', 'Clinical, Jax.', '{D} is coming apart, Jax.', 'Somebody fetch a broom.', 'Ouch.'],
  tillyEnergy: ['That blow carried roughly {x} kilojoules, Jax. That is a small car hitting a wall.', '{x} kilojoules in one strike. No armour plate is rated for that.', 'Do the sums, Jax: {x} kilojoules, all into one square of steel.', 'The {W} was storing {x} kilojoules, and it emptied the lot into {D}.'],
  tillyBigHit: ['That is exactly what {A} was designed to do, Jax.', '{D} turned side-on for a fraction of a second, and that was all {A} needed.', 'Clean contact. {A} had it lined up perfectly.', '{D} will be checking for cracks in the frame after that.', 'Shocks like that loosen connectors, Jax. Watch {D} for stutters.', 'The {K} crew will be very pleased with that.'],

  /* ---- grinding: saws, jaws, flames held on ---- */
  grindSaw: ['{A} is grinding into {D}! Sparks everywhere!', 'The saw\'s buried in {D}, and it\'s chewing through!', 'Listen to that! {A} sawing straight into {D}!', '{A} has the {W} on {D}, and it isn\'t letting up!', 'Showers of sparks! {D} is getting carved!', '{A} is opening {D} like a tin of beans!', 'Metal screaming as {A} carves into {D}!'],
  grindBite: ['{A} is crushing {D}! The pressure\'s building!', '{D} is caught in the jaws and can\'t get out!', 'Squeeze, squeeze, squeeze! {A} won\'t let go!', '{A} has {D} trapped and it\'s biting down!', '{D} is pinned and being crushed!'],
  grindBurn: ['{A} is cooking {D}!', '{D} is getting roasted!', 'Flames all over {D}! {A} is grilling it!', '{A} turns the heat right up on {D}!'],

  /* ---- severs ---- */
  severWeapon: ['That\'s the {P} OFF! {D} has lost its weapon!', 'Oh! The {P} has come clean off {D}!', '{A} has ripped the {P} off {D}! Disarmed!', 'There goes the {P}! {D} has nothing left to hit with!', 'The {P} is off! {D} is a pusher now!', '{P} gone! {A} just pulled the teeth of {D}!'],
  severWheel: ['There goes a wheel! The {P} is off {D}!', 'The {P} of {D} goes bouncing across the floor!', 'Wheel off! {D} is limping now!', 'That\'s the {P} gone! {D} will struggle to steer!', '{A} has taken a wheel! The {P} is rolling away on its own!', 'Off comes the {P}! {D} is running out of grip!'],
  severArmour: ['Armour off! The {P} has been torn away from {D}!', '{A} peels the {P} right off {D}!', 'There goes the {P}! {D} is exposed!', 'That\'s the {P} GONE! You can see the insides of {D}!', 'The {P} clatters to the floor!', '{A} has stripped the {P} off {D}!', 'Off comes a panel! {D} loses its {P}!'],
  severOther: ['That\'s the {P} GONE! {D} is falling apart!', 'The {P} has been ripped off {D}!', '{D} loses its {P}! Debris everywhere!', '{A} tears the {P} clean off!', 'And the {P} is off {D}! Look at the bits!', '§Somebody fetch a dustpan! The {P} is off {D}!'],
  severSelf: ['The {P} has shaken itself off {D}!', '{D} has lost its {P}, and nobody even touched it!', 'Self-inflicted! The {P} drops off {D}!'],
  tillySeverSelf: ['Self-damage, Jax. That {P} has been taking recoil every time it landed a blow.', 'Recoil does that. Every hit {D} landed was shaking its own {P} loose.', 'Someone in the {K} pit is going to be asked about thread-locker tonight.'],
  severMulti: ['Bits are flying off {D}! That\'s {N} parts in a few seconds!', '{D} is coming apart at the seams!', 'Parts everywhere! {D} is being dismantled!'],
  tillySeverWheel: ['Without the {P}, {D} will pull to one side, Jax. Watch it crab across the floor.', 'One wheel down. {D} can still drive, but steering is now hard work.', 'That is traction gone. {D} will lose most of its shoving matches from here.', 'Less drive means less control, Jax, and the judges notice control.'],
  tillySeverWeapon: ['{D} is disarmed, Jax. All it can do now is push and hope.', 'No weapon means no damage points. {D} has to survive, or find a hazard.', 'That is the nightmare for the {K} crew. The {P} was the whole design.', 'Now {D} has to play the arena. Pit, saws, walls. Anything at all.'],
  tillySeverArmour: ['With the {P} gone, the internals of {D} are exposed. One more strike there could reach the battery.', 'That plate did its job, Jax. It soaked up hit after hit, but there is nothing behind it now.', '{A} will aim straight for that gap. I certainly would.', 'The {K} crew went heavy on armour for a reason. It paid for itself, and now it is lying on the floor.'],
  tillySeverOther: ['{D} is lighter now, Jax, but a lot more vulnerable.', 'Every part on the floor is mass that was doing a job.', 'That is the {P} the {K} crew spent all week on. Gone in a moment.'],

  /* ---- flips ---- */
  flip: ['{A} flips {D}!', 'Over goes {D}!', 'And {D} is on its back!', '{A} gets underneath and turns {D} over!', 'Flipped! {D} goes upside down!', '{A} launches {D}! Over it goes!', '{D} gets tipped onto its roof by {A}!'],
  flipHuge: ['What a launch! {D} is in orbit!', '{A} sends {D} sky high!', 'Look at the height on that! {D} goes flying!', 'Massive throw! {D} nearly touched the lighting rig!', '{D} goes up, up, and over!', '§Somebody tell the roof crew! {D} is airborne!'],
  flipAgain: ['And over it goes again!', '{A} flips {D} once more!', 'Flipped again! {D} can\'t stay on its wheels!', '{D} is being tossed around like a pancake!', 'Another one! {A} is juggling {D}!', 'Back over goes {D}!', 'Up and over, one more time!'],
  flipJuggle: ['That\'s {N} flips in a row! {A} is playing with {D}!', '{A} won\'t stop flipping! {N} times now!', '{D} has been flipped {N} times! It\'s a juggling act!', '{N} launches and counting! {D} has no answer!'],
  tillyFlipInv: ['It makes no difference to {D}, Jax. It is invertible, it runs either way up.', 'The {K} crew built {D} to run upside down. That flip costs it nothing.', 'No panic for {D}. Wheels proud of both faces, it just keeps driving.'],
  tillyFlipSrimech: ['{D} carries a self-righter, Jax. Watch for the arm to kick it back over.', 'This is why the {K} crew packed a self-righting arm.', '{D} can get back up, but every second on its back is a second it cannot fight.'],
  tillyFlipStuck: ['That is a problem, Jax. {D} cannot run inverted and has no self-righter.', '{D} needs a wall or a lucky bounce to get back over. No self-righter on board.', 'Upside down with no way to right itself. {D} is in real danger.'],
  tillyFlipper: ['{A} lives for this, Jax. Get under, fire, and watch them fly.', 'The timing on that flipper is lovely. It fires the instant {D} is on the lid.', 'Every flip is a chance at the pit or a count. {A} knows it.'],
  selfRightOk: ['And {D} is back on its wheels!', 'The self-righter fires! {D} is back up!', '{D} flips itself back over! Good engineering from the {K} crew!', 'Back the right way up, {D}!', 'Up it comes! {D} is righted!'],
  selfRightFail: ['The self-righter fires, but it can\'t get over!', '{D} tries to right itself, and falls back!', 'Not enough! {D} is still on its back!', 'The arm kicks, but {D} flops back over!'],

  /* ---- counts, KOs, the pit, out ---- */
  count_turtled: ['{D} is stuck on its back! The count is on!', '{D} can\'t get over! Here comes the count!', '{D} is turtled! The countdown starts!', 'Belly up! {D} is being counted!'],
  count_stuck: ['{D} is beached! The count is on!', '{D} is hung up and spinning its wheels! Counting!', '{D} is stuck fast! The clock\'s running on it!'],
  count_dead: ['{D} has stopped moving! The count is on!', 'Nothing from {D}! It\'s gone lifeless! Here comes the count!', '{D} is dead in the water! Counting!', '{D} has gone still! The count begins!'],
  count_side: ['{D} is stuck on its side! The count is on!', '{D} has come to rest on its side! Counting!'],
  countDeep: ['Five! Four! {D} has to move!', 'Halfway through the count! Come on, {D}!', 'The seconds are draining away for {D}!', '{D} is running out of time!', 'This could be the end of the road for {D}!', 'Nothing from {D}, and the count rolls on!'],
  countSaved: ['It moves! {D} beats the count!', '{D} wriggles free! Saved!', 'Just in time! {D} is mobile again!', 'Back in business! {D} survives the count!', '{D} breaks the count! What a let-off!'],
  koFinal: ['{D} is counted out! It\'s over!', 'Ten! {D} is done! That\'s the knockout!', 'That\'s it! {D} is out!', 'Counted out! {D} couldn\'t get going!', 'Ten! It\'s all over for {D}!', '§Power down! {D} has been switched off!'],
  koElim: ['{D} is counted out! {L} left in the fight!', 'That\'s the end of {D}! Down to {L}!', 'Out goes {D}! {L} robots remain!', '{D} is knocked out! We\'re down to {L}!'],
  koElim2v2: ['{D} is counted out! {M} is on its own now!', 'That\'s {D} gone! {M} has to fight two!', '{D} is out! Two against one for {M}!'],
  podDown: ['Pod {N} of {D} is counted out! One more pod down and {D} is finished!', '{D} loses pod {N}! Two pods left, and it needs both of them!', 'Pod {N} is counted out, but {D} lives on! Two of three still running!'],
  podPit: ['Pod {N} of {D} drops into the Sump! One more and {D} is gone!', 'The Sump takes pod {N}! {D} is down to two pods!'],
  podOut: ['Pod {N} of {D} is thrown out of the arena! Two pods left!', 'Over the kerb goes pod {N}! {D} is hanging on with two!'],
  tillyPodElim: ['That is the second pod gone, Jax, and that is the rule: two of three out, and {D} is finished.', 'Two pods down out of three. That is where a multibot stops counting, and {D} is out.', 'With two of its three pods gone, {D} is out of this one, Jax.'],
  multiStart: ['Remember, {A} is three pods but one robot. Two pods out, and it\'s out!', 'Three pods on the floor for {A}! Lose two, and that\'s the end of it!', 'Count the pods: {A} has three. Knock out two of them and it\'s done!'],
  pitFinal: ['{D} is down the Sump! It\'s over!', 'Into the pit! {D} is gone!', '{A} shoves {D} straight into the Sump!', 'Down it goes! {D} disappears into the pit!', 'The Sump swallows {D}!', 'Over the edge! {D} drops into the pit!'],
  pitElim: ['{D} goes down the Sump! {L} left!', '{A} pits {D}! Down to {L}!', 'Into the hole goes {D}! {L} remain!', 'The Sump eats {D}! We\'re down to {L}!'],
  pitSelf: ['{D} has driven straight into the pit! Oh no!', 'Self-inflicted! {D} drives into the Sump on its own!', '{D} misjudges it and drops into the pit!'],
  outFinal: ['{D} is thrown out of the arena! It\'s over!', 'Over the kerb! {D} is out of the arena!', '{A} tips {D} right out of the arena!', 'Out it goes! {D} is over the edge and onto the apron!'],
  outElim: ['{D} is out of the arena! {L} left!', 'Over the kerb goes {D}! Down to {L}!', '{A} throws {D} out! {L} remain!'],
  tillyFinish: ['{A} was in control of that from the first contact, Jax.', 'Clinical. {A} set that up and finished it.', 'That is what {A} was built for. The {K} crew will be dancing in the pits.', '{A} found the weak spot and kept going back to it.', 'That is a statement from {A}, Jax.', 'Brutal and efficient. Textbook {AA}.'],
  tillyElim: ['{D} just ran out of answers, Jax.', 'The damage had been piling up on {D} for a while. That was coming.', 'One fewer to worry about. Watch the rest re-think their targets.', 'That changes the whole shape of this fight, Jax.'],

  /* ---- fire, smoke, stalls, grabs, flipper gas ---- */
  fireCall: ['Fire! {D} is burning!', 'Flames coming out of {D}! The battery\'s gone up!', '{D} is on fire!', 'Smoke and fire from {D}! That\'s the battery!', 'We have flames! {D} is alight!'],
  tillyFire: ['A battery fire is the worst thing that can happen in there, Jax. That is the power supply cooking.', 'Once the cells go, the clock is ticking on {D}.', 'That is lithium burning. {D} could lose power at any second.', 'Fire in the battery bay. The {K} crew will be watching through their fingers.'],
  smoke2: ['Grey smoke from {D}.', '{D} is starting to smoke.', 'Something inside {D} is cooking.', 'Smoke pouring out of {D} now.'],
  smoke3: ['Black smoke! {D} is in serious trouble!', 'That\'s black smoke from {D}! Something has fried!', '{D} is billowing black smoke!'],
  stall: ['The {W} has stalled on {A}!', 'The {W} of {A} has stopped! It\'s jammed!', 'The {W} on {A} isn\'t spinning!', '{A} has lost drive to the {W}! Stalled!'],
  stallBack: ['The {W} on {A} is back up.', '{A} gets the {W} going again.', 'And the {W} of {A} spins back to life.'],
  grab: ['{A} has got hold of {D}!', '{A} grabs {D}! It\'s trapped!', 'Caught! {A} has {D} in its grip!', '{A} clamps on to {D}!', 'Got it! {A} has {D}!'],
  carry: ['{A} is carrying {D} towards {x}!', '{A} has {D}, and it\'s heading for {x}!', 'Uh oh, {A} is dragging {D} to {x}!'],
  grabOff: ['{D} breaks free.', '{A} lets go.', 'And {D} is released.', '{D} is out of the grip.'],
  flipMiss: ['{A} fires the flipper, and misses!', 'Flipper fires at thin air!', '{A} wastes a shot!', 'Just too early from {A}!', '{D} dodges the flipper!'],
  tillyGas: ['{A} is down to {N} shots of gas, Jax. It has to make them count.', 'Watch the gas on {A}. {N} shots left in the bottle.', 'The flipper is running low: {N} shots remaining.'],

  /* ---- hazards ---- */
  hz_floorsaw: ['{D} rolls over the Gutter Saws! Sparks underneath!', 'The Gutter Saws chew at the underside of {D}!', '{D} gets a nasty dose of the floor saws!', 'Up come the saws, and {D} is right on top of them!'],
  hz_vent: ['{D} is caught in the Burner Vent!', 'Whoosh! {D} gets roasted by the vent!', '{D} sits on the Burner Vent and gets scorched!', 'Flames from the floor! {D} is caught in the column!'],
  hz_forge: ['The Drop Forge comes down on {D}!', 'Slam! The forge flattens {D}!', '{D} is caught under the Drop Forge!', 'Bang! The press hammers {D}!'],
  hz_rasp: ['{D} is scraped along the Rasp Wall!', '{D} grinds against the Rasp Wall!', 'Ooh, {D} gets shredded on the rasp!', '{D} is pinned on the Rasp Wall, and the teeth are biting!'],
  hz_plate: ['{D} rolls onto the Live Plate! Zap!', 'Sparks! {D} gets a jolt on the plate!', '{D} takes a shock from the Live Plate!', 'The Live Plate stuns {D}!'],
  hz_carousel: ['{D} is spun round on the Carousel!', 'The Carousel whips {D} around!', '{D} gets taken for a ride on the Carousel!'],
  hz_other: ['{D} takes damage from {H}!', '{H} catches {D}!'],
  hazardPushed: ['{A} shoves {D} straight into {H}!', 'Great driving! {A} steers {D} right onto {H}!', '{A} uses the arena! {D} into {H}!', 'Smart from {A}, feeding {D} to {H}!'],
  tillyHazard: ['The arena does not pick sides, Jax. Anything parked there gets punished.', 'That is free damage for whoever pushed it there.', 'You must know where the hazards are at all times. {D} forgot for a second.', 'Hazard damage counts, Jax. It all goes on the cards.'],
  pitWarn: ['The Sump\'s opening! Watch the floor!', 'Lights flashing! The pit\'s about to open!', 'Here comes the Sump! The floor\'s dropping away!', 'The pit is opening! Nobody wants to be near that!'],
  escalate: ['Two minutes gone, and the hazards are firing faster now.', 'The hazards are on a shorter fuse from here on.', 'The arena\'s getting nastier. Hazards on a quicker cycle now.'],

  /* ---- the clock ---- */
  clock60: ['Two minutes to go.', 'One minute gone, two to run.', 'Sixty seconds in.', 'A third of the distance done.'],
  clock120: ['One minute left!', 'Sixty seconds remaining!', 'Into the final minute!'],
  clock150: ['Thirty seconds left!', 'Half a minute to go!', 'Under thirty seconds now!'],
  clock170: ['Ten seconds left!', 'Final ten seconds!', 'Ten seconds! Do something!'],
  timeUp: ['That\'s time! Three minutes are up!', 'And that\'s the full distance! They\'re both still running!', 'Time! Both still moving at the buzzer!', 'The clock hits zero, and we go to the judges!'],
  timeUpMany: ['That\'s time! {L} robots still running! The judges will sort this one out!', 'The buzzer goes with {L} still mobile! Over to the judges!'],
  tillyJudges: ['Over to the judges, Jax. I would not want their job.', 'Nervous wait now for both crews.', 'This one is in the hands of the judges.', 'Damage, aggression, control. Three judges, and not an easy sheet to fill in.', 'Both crews think they have done enough. We will find out together.', 'That is a tough one to score. Let us see what the judges make of it.', 'Big moment for everyone in the pits. Here come the cards.', 'I have my own view, Jax, but I will keep it to myself until Vince reads the cards.'],

  /* ---- tactics (SIM thought events) ---- */
  tacRetreat: ['{A} is backing off. It\'s had enough of that {DW}!', 'He\'s backing off, he\'s had enough of that {DW}!', '{A} breaks away! It wants no more of {D} right now!', '{A} turns tail and gets out of there!', 'Retreat from {A}! It needs a breather after that punishment!', '{A} is running! It needs space!', '{A} peels away, smoking, looking for room.', '{A} gets out of range of that {DW}. Smart.'],
  tacHitRun: ['{A} lands it and backs straight out.', 'Hit and run from {A}!', 'In, bang, out! {A} won\'t hang around.', '{A} peels off to get the {W} back up to speed.', 'Strike and retreat from {A}.', 'Touch and go from {A}, straight back out of range.'],
  tillyHitRun: ['That is the hit-and-run, Jax. Land it, back out, let the {W} spin back up.', 'The {K} crew drilled this: never stay in contact with a slowed weapon.', 'Watch the gap {A} leaves. It needs about two seconds of space to get its energy back.', 'A spinner hates sitting in contact. The {W} is only dangerous at speed.'],
  tillyRetreat: ['That is the right call, Jax. Trading with that {DW} is a losing game for {A}.', '{A} is losing the exchanges, so it is resetting. That is discipline.', 'Running is not cowardice. It is buying time for the weapon and the electronics.', 'Use the space, find an angle, come back. That is what {A} has to do.'],
  tacRetreatHurt: ['{A} is limping away to buy some time!', 'Badly damaged, {A} heads for open floor!', '{A} needs a breather, and it\'s running for it!', '{A} backs off, trailing smoke.'],
  tacRetreatDisarmed: ['{A} has nothing to hit back with, so it keeps well clear of that {DW}.', 'No weapon on {A}, and it wants no part of that {DW}.', '{A} steers clear. Without a weapon, there\'s no point trading.'],
  tacAvoidGang: ['{A} is being ganged up on, and it slips out of the crowd!', 'Two on one! {A} gets out of the sandwich!', '{A} escapes the pile-up!', 'Smart from {A}! It won\'t be double-teamed!'],
  tacLetGo: ['{A} lets {D} go and takes the centre of the arena.', 'No chase from {A}. It squares up in open floor.', '{A} holds its ground and lets {D} come back to it.', '{A} refuses to chase. Patient.'],
  tacPursue: ['{A} smells blood and chases {D} down!', '{A} won\'t let {D} get away!', '{A} follows {D} all the way across the floor!', 'The chase is on! {A} hunting {D}!'],
  tacCounter: ['The bait works! {A} counters!', '{D} commits, and {A} punishes it!', 'Gotcha! {A} drives in underneath {D}!', 'That was the trap, and {D} drove right into it!'],
  tacClock: ['The clock\'s ticking, and {A} goes back in!', '{A} knows the judges are watching. Back into the fight!', 'Time running down, so {A} has to make something happen!'],
  tacExposed: ['{D} is stranded, and {A} goes for the kill!', '{A} sees {D} in trouble and moves in!', 'Here comes {A}! {D} is a sitting duck!'],
  tacRepoHazard: ['{A} keeps {x} between itself and {D}.', '{A} slips round the far side of {x}. Clever.', '{A} uses {x} as a shield.', 'Smart driving from {A}, putting {x} in the way of {D}.'],
  tacCornered: ['{A} is cornered, and it comes out swinging!', 'Backed into a corner, {A} turns and fights!', 'Nowhere left to run for {A}, so it attacks!'],
  tacVulture: ['{A} circles the brawl, waiting to pounce.', '{A} hangs back and lets the others trade blows.', '{A} is lurking. Keep an eye on this one.'],
  tillyClock: ['That is the right instinct, Jax. Judges reward aggression, and nobody scores points running away.', 'Late in a match, waiting is a losing plan. {A} knows it.'],
  tacReposition: ['{A} circles out to the wide side.', '{A} repositions, looking for a better angle.', '{A} is using the whole arena now.', '{A} swings round, keeping a hazard between them.', '{A} drifts to the far side, buying time.'],
  tacBait: ['{A} is waiting, daring {D} to come forward.', '{A} sits on the spot, wedge down, inviting {D} in.', '{A} is playing possum here.'],
  tillyBait: ['Look at {A}, Jax. It is sitting there, inviting {D} to come in.', '{A} is baiting. One wrong move from {D} and it goes over.', 'That is a trap. {A} wants {D} to drive onto that lid.'],
  tacReengage: ['And here comes {A} again!', '{A} is back in! Round two of this exchange!', '{A} has had its breather, and it\'s charging back!', '{A} re-engages! The {W} is up to speed!', 'Back on the attack, {A}!', '{A} turns and comes straight back at {D}!', '{A} has seen enough waiting. In it goes!'],
  tacThird: ['{A} sees two of them tangled up, and it\'s coming in from the side!', 'Here comes {A} to crash the party!', '{A} picks its moment! Third robot in!', 'Opportunist! {A} goes after {D} while it\'s busy!', '{A} has been waiting for this! It piles in on {D}!'],
  tillyThird: ['Clever from {A}, Jax. Let the other two wear each other down, then pick off the weaker one.', 'That is four-way craft. {A} kept out of it until {D} was already damaged.', 'Vultures circling. {A} knows exactly which machine is weakest.'],
  tacRescue: ['{A} comes to the rescue of {M}!', 'Partner to the rescue! {A} charges in to help {M}!', '{A} is there for {M}! Great teamwork!', '{A} drives in to get {M} out of trouble!'],
  tacFocus: ['Both of them are on {D} now! Two on one!', 'Double team! {D} is surrounded!', '{D} is being hunted by two at once!'],
  tacAvoid: ['{A} wants nothing to do with that pile-up.', '{A} keeps its distance and lets them fight.', '{A} hangs back. Let the others do the hard work.'],
  tacFlank: ['{A} swings wide, avoiding the {DW}.', '{A} goes round the side.', '{A} looking for the flank.', '{A} circles, trying to get to the side of {D}.', 'Wide arc from {A}, staying away from the front of {D}.'],
  tacSpinup: ['{A} is giving the {W} time to wind up.', '{A} circling, getting the {W} up to speed.', '{A} keeps its distance while the {W} spins up.', 'You can hear the {W} on {A} climbing.'],
  tacPush: ['{A} drives {D} toward {x}!', '{A} is shoving {D} at {x}!', '{A} has {D} on the move, heading for {x}!', 'Look at this! {A} bulldozing {D} toward {x}!', '{A} pushing hard, with {x} looming for {D}!'],
  tacPayback: ['{A} wants revenge on {D}!', '{A} remembers that hit! It\'s going after {D}!', 'Payback time! {A} turns on {D}!', '{A} has a score to settle with {D}!'],
  tacSwitch: ['{A} switches targets, now hunting {D}.', '{A} turns its attention to {D}.', 'New target for {A}: it\'s {D}.'],
  tacReset: ['They break apart and reset.', '{A} backs out of the shoving match.', '{A} disengages and resets.', '{A} frees itself and backs off.'],
  tacUnstick: ['{A} is hung up on something, backing out.', '{A} wriggles free of the debris.'],
  tillyDisarmed: ['{A} has no weapon now, Jax. It is a pusher, and its only hope is a hazard.', 'No weapon, no damage points. {A} has to drive {D} into something.', 'Disarmed. {A} can still turn this round if it finds the pit or the walls.'],
  tillyFeed: ['Look at the driver feed from {A}: {x}', 'Inside the head of {A}: {x}', 'The driver AI of {A} is thinking this: {x}', 'Here is what {A} is processing right now: {x}'],
  // driver memory (v2: the AI driver remembers previous meetings; RSIM thought kind 'memory' or why 'memory')
  tillyMemory: ['That is the memory talking, Jax. {A} has been here before: {x}', 'The driver AI of {A} remembers the last meeting. {x}', '{A} learned something last time out. {x}', 'Notes from the last meeting, straight from the driver of {A}: {x}'],
  tillyFormGood: ['{A} looks sharp today, Jax. Everything on that machine is running sweetly.', 'Good day at the office for {A}. The drive is crisp and the weapon is up to speed quickly.'],
  tillyFormBad: ['Something is not right with {A} today, Jax. It looks sluggish.', '{A} is having an off day. The response is late on every input.', 'I do not love what I am seeing from {A}. A gremlin somewhere in the wiring, I suspect.'],
  memoryCall: ['{A} remembers {D}! It\'s changed its line completely!', '{A} isn\'t falling for that twice!', 'Different approach from {A} this time. It\'s done its homework!', '{A} has seen this movie before, and it\'s rewriting the ending!'],

  /* ---- Tilly's reads ---- */
  tillyDmgLead: ['{A} has done more than twice the damage of {D} so far, Jax.', 'On damage alone, {A} is well ahead right now.', '{A} is dealing it out and taking very little back.', 'The damage count is all one way. {A} is on top.'],
  tillyDmgClose: ['The damage is close, Jax. Neither machine is running away with this.', 'Even exchanges so far. Both have given and taken.', 'Very little between them on damage.', 'If you are keeping score at home, this one is level.'],
  tillyHpLow: ['{A} is down to {x} percent, Jax. Running on fumes.', 'Look at the health bar on {A}: {x} percent. One more big strike could do it.', '{A} is badly damaged, {x} percent left.', '{x} percent left on {A}. The {K} crew will be chewing their nails.'],
  tillyParts: ['{A} has lost {N} parts already. It is being stripped for scrap.', '{N} parts off {A} so far. That is a lot of mass lying on the floor.', 'Count them, Jax. {N} pieces of {A} on the arena floor.'],
  tillyMatch: ['It is {AA} against {DA}, Jax. {x}', 'The matchup is the story: {AA} against {DA}. {x}', 'Classic clash of designs. {x}'],
  tillyCrew: ['The {K} crew built {A} around one idea. {x}', 'I was in the {K} garage this week, Jax. {x}', 'That is {A} in a nutshell. {x}', 'Remember what {A} is about. {x}'],
  tillyNote: ['Worth remembering, Jax: {x}', 'Some workshop backstory. {x}', 'This is the new version of {A}. {x}'],
  tillyWants: ['{A} is a {AA}, Jax. It wants {x}.', 'Everything {A} does is about one thing: {x}.', 'Remember the design brief for {A}: {x}.'],
  tillyRpm: ['The {W} on {A} is back up to {x} RPM. That is a loaded weapon.', '{A} has the {W} at {x} RPM again. {D} has to respect that.', '{x} RPM on that {W}. You do not want to be in front of it.'],
  tillyControl: ['{A} is deciding where this fight happens, Jax. That counts with the judges.', 'Watch who is driving with purpose. Right now it is {A}.', '{A} is dictating everything in there.'],
  tillyApart: ['They have spent most of this fight apart, Jax. Lots of hit-and-run, not much leaning.', 'This is a chess match. The machines keep breaking off and resetting.', 'Very tactical so far. Every exchange is short and sharp.'],
  tillyBrawl: ['This is a brawl, Jax. They have barely been apart.', 'Nobody is backing off in this one. Nose to nose.', 'No tactics here. Just two machines leaning on each other.'],
  tillyThreat: ['Everyone in here knows {A} is the biggest threat. Watch them keep away from it.', 'The smart play in a four-way is to let {A} wear itself out on someone else.', '{A} has done the most damage in here, and the others have noticed.'],
  tillyTeam: ['{A} and {M} are working well together, Jax.', 'The key in doubles is never leave your partner alone. {A} is doing that well.', '{A} keeps an eye on {M}. That is good team driving.'],
  tillyArena: ['{H} is the one to watch, Jax. Nobody wants to be near it late on.', 'Keep an eye on {H}. One shove and that is a different fight.'],
  tillyPressure: ['If nobody lands something big, the judges will be busy, Jax. Damage, aggression, control.', 'Every second counts now. Judges reward the machine that goes looking for the fight.'],
  askJax: ['Tilly, what are you seeing?', 'What\'s the read, Tilly?', 'Talk me through this, Tilly.', 'Tilly, who\'s in charge in there?', 'What does {D} need to do, Tilly?', 'Tilly, how are the crews feeling?'],
  lullJax: ['Both machines circling.', 'A moment of calm.', 'They size each other up.', '{A} probing, looking for an opening.', 'Bit of a stand-off here.', 'Plenty of space between them now.', '{A} and {D} keeping their distance.', 'Nobody wants to commit here.', 'Tyres squealing as they circle.', '{A} edges forward.', 'A pause in the action.'],
  lullFfa: ['Everybody watching everybody.', 'A pause as they all look for a target.', 'Robots scattered all over the floor.', 'Nobody wants to be the one in the middle.'],
  crowd: ['The crowd is on its feet!', 'What a noise in here!', 'Listen to this crowd!', 'They loved that in the stands!'],

  /* ---- the replay window (an early finish) ---- */
  replayIntro: ['Let\'s see that again.', 'Here\'s the replay.', 'Let\'s take another look.', 'Roll that back for us.', 'One more time, in slow motion.'],
  rp_big_hit: ['Watch the {W} here. {A} lines it up, and bang.', 'Slow it down, and you can see {D} lift right off the floor.', 'Look at the energy in that hit from {A}.', 'That\'s where it started going wrong for {D}.', 'Frame by frame, {D} never saw it coming.', 'Look at the armour flex as the {W} lands.'],
  rp_sever: ['Watch the {P}. There it goes.', 'Here\'s the moment the {P} came off {D}.', 'In slow motion you can see the {P} fold before it snaps off.', 'Keep your eye on the {P} of {D}. Gone in a single frame.'],
  rp_flip: ['Here\'s the flip. {A} gets right under {D}.', 'Watch {D} go over. Perfect timing from {A}.', 'Look at the height on {D} there.', 'Watch {A} drive in underneath.', 'Up goes {D}, slowly, beautifully.', 'There\'s the launch. Look at {D} rotate.'],
  rp_pit: ['And here\'s the push into the Sump.', 'Watch {D} teeter on the edge, and over it goes.', 'Slowly, slowly, and {D} drops out of sight.'],
  rp_out: ['Here\'s the throw. {D} clears the kerb completely.', 'Watch {D} sail over the edge.'],
  rp_ko: ['And here\'s where {D} stopped moving for good.', 'That\'s the moment it ended for {D}.', 'Watch {D} here. Not a twitch after this.'],
  rp_fire: ['And the fire. Watch the smoke start before the flames.', 'There\'s the battery going up inside {D}.', 'Look at the first flicker of flame from {D}.'],
  rp_generic: ['Another angle on that one.', 'Watch this closely.', 'Have a look at this moment.', 'Here\'s one the crowd loved.'],
  rp_tilly: ['You can see the plan from {A} there, Jax. Patient, then ruthless.', 'Watch the angle {A} takes. Never straight on.', 'That is the clip the {K} crew will pin to the garage wall.', 'Slowed right down, it shows how little {D} could do about it.', 'Look at the driving from {A} before the strike. That is the setup.', '{D} was a fraction late reacting, and that was enough.', 'That is the footage the {K} crew will be studying tonight.', 'The physics of that are frightening, Jax.'],
  deskDamage: ['By the numbers, {A} dealt {x} points of damage and took {y}.', '{A} dished out {x} damage, Jax, and took {y} back.'],
  deskTaken: ['{A} took {x} damage in that one, Jax, and lost {N}.', 'Spare a thought for {A}: {x} damage taken, {N} on the floor.', 'The damage sheet for {A}: {x} taken, {y} dealt.'],
  deskParts: ['{N} parts came off in that fight, Jax. The sweepers have work to do.', '{N} severs in that match. The floor looks like a scrapyard.'],
  deskFlips: ['{N} flips in that one, Jax. Machines going over all match.', 'I counted {N} flips. The crowd will remember that.'],
  deskHazards: ['The hazards did real work in that one, Jax. {N} hazard hits.', '{N} times the arena itself got involved.'],
  deskChief: ['{C} runs the {K} crew behind {A}. Expect changes on the bench tonight.', 'I would love to know what {C} is saying in the {K} pit right now.', '{C} and the {K} crew will be studying that one frame by frame.', 'A word for {C}, the chief behind {A}. That machine did exactly what it was asked.'],
  rp_again: ['And at full speed this time.', 'Real time now. Blink and you miss it.', 'One more look, at normal speed.', 'Full speed. Look how fast that happens.', 'And again, in real time.'],
  deskCrew: ['Spare a thought for the {K} crew. They will be rebuilding all night.', 'The {K} crew have a long repair list. Everything gets fixed before the next fight.', 'Back to the workshop for the {K} crew.'],
  deskFirst: ['First contact came after just {x} seconds, Jax. No feeling-out in this one.', 'It took {x} seconds for the first hit. They meant business.'],
  deskNext: ['Coming up after this: {x}. That one should be interesting.', 'Next on the floor is {x}. I have thoughts on that one, Jax.'],
  deskMatch: ['Before the match I said this: {x} And that is how it played out.', 'The matchup told the story, Jax. {x}'],
  deskAsk: ['What did you make of that, Tilly?', 'Tilly, what decided that one?', 'Where did it turn, Tilly?', 'How do the crews take that, Tilly?'],
  deskQuiet: ['Some smoke still hanging over the floor.', 'The arena crew are already sweeping up the debris.', 'Listen to the crowd. They loved every second.', 'The marshals are checking the wreckage.', 'Still a buzz around the building.'],
  deskWait: ['Vince will make it official in a moment.', 'The official result is coming up.', 'We\'ll get the official word from Vince shortly.', 'Stay with us. The announcement\'s next.'],
  deskJax: ['What a match that was.', 'That had a bit of everything, Tilly.', 'Talk about value for money.', 'I need a sit down after that.'],
};

/* ============================== the writer: rotating vocabulary, no repeats ============================== */
/**
 * makeWriter({ seed, names, banks }) -> { choose, fill, keep, gramsOf, words, used }
 * Never the same filled line or template twice; prefers lines whose 3- and 4-word phrases (names normalised) were not said
 * yet, whose first word differs from the lines around it; rations workhorse words (big, huge, again, gone, ...).
 */
export function makeWriter({ rand, names = [], banks = RB }) {
  const used = new Set(), sigUsed = new Set(), grams3 = new Set(), grams4 = new Set(), wordAt = {};
  const esc = (x) => x.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const nameList = [...new Set(names.filter(Boolean).map(String))].sort((a, b) => b.length - a.length);
  const nameRe = nameList.length ? new RegExp('\\b(' + nameList.map(esc).join('|') + ')\\b', 'g') : null;
  const words = (text) => { let s = String(text).toLowerCase().replace(/[’']/g, "'"); if (nameRe) s = s.replace(nameRe, ' NAME '); return s.replace(/[^a-zA-Z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean); };
  const gramsOf = (text, n = 3) => { const w = words(text), g = []; for (let i = 0; i + n <= w.length; i++) g.push(w.slice(i, i + n).join(' ')); return g; };
  const firstWord = (text) => words(text)[0] || '';
  const WORK = { big: [25, 2.5], huge: [40, 3], massive: [60, 4], again: [40, 3], gone: [30, 2.5], over: [12, 1], flying: [40, 3], sparks: [30, 2.5], trouble: [40, 3], hit: [10, 0.6], fire: [20, 1.5], count: [8, 1], crowd: [60, 4] };
  const STOPW = new Set('that this with from there have what will been they them their into does just than then here where when which while about over under after before still every going comes coming back name'.split(' '));
  const content = (text) => [...new Set(words(text).filter(w => w !== 'NAME' && (WORK[w] || (w.length >= 4 && !STOPW.has(w)))))];
  function wordPenalty(text, at) {
    let p = 0;
    for (const w of content(text)) {
      const ts = wordAt[w] || [];
      if (WORK[w]) { if (at != null && ts.some(x => Math.abs(x - at) < WORK[w][0])) p += WORK[w][1] * 2; p += ts.length * WORK[w][1] * 0.2; }
      else p += 0.3 * Math.max(0, ts.length - 1);
    }
    return p;
  }
  const tidy = (text) => {
    text = text.replace(/\ba ([aeiou])(?!ne\b|ne[ -]|ni|se\b|ses|su)/gi, (m, v) => (m[0] === 'A' ? 'An ' : 'an ') + v).replace(/\s+([,.!?])/g, '$1').replace(/([.!?]\s+)([a-z])/g, (m, p, c) => p + c.toUpperCase());
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const fill = (tpl, s = {}) => tidy(tpl.replace(/\{(\w+)\}/g, (_, k) => (s[k] ?? '')));
  /** pick a line from a bank: returns the text or null. `near` = lines placed within ~12 s (for first-word variety) */
  function choose(key, s = {}, o = {}) {
    const bank = banks[key]; if (!bank) return null;
    let idx = bank.map((_, i) => i).filter(i => !used.has(key + '#' + i));
    if (!idx.length) return null; // a bank never recycles inside one match
    idx = idx.filter(i => bank[i][0] !== '§' || (sigUsed.size < 3 && rand() < 0.45));
    idx = idx.filter(i => !/\{(\w+)\}/.test(bank[i]) || [...bank[i].matchAll(/\{(\w+)\}/g)].every(m => s[m[1]] != null && s[m[1]] !== '')); // no template with an empty slot
    let cand = idx.map(i => ({ i, text: fill(bank[i].replace(/^§/, ''), s) })).filter(c => !used.has('txt:' + c.text.toLowerCase()));
    if (o.maxDur < Infinity && o.speaker) cand = cand.filter(c => estimateDur(c.text, o.speaker, o.I ?? 0.4) <= o.maxDur);
    if (o.filter) cand = cand.filter(c => o.filter(c.text));
    if (!cand.length) return null;
    const nearOpen = new Set((o.near || []).map(firstWord));
    for (const c of cand) {
      let sc = 0;
      for (const g of gramsOf(c.text, 3)) if (grams3.has(g)) sc += 1;
      for (const g of gramsOf(c.text, 4)) if (grams4.has(g)) sc += 6;
      if (nearOpen.has(firstWord(c.text))) sc += 2;
      if ((o.I ?? 0) >= 0.75) sc += c.text.length / 80;
      sc += wordPenalty(c.text, o.at);
      c.sc = sc;
    }
    const min = Math.min(...cand.map(c => c.sc));
    const pool = cand.filter(x => x.sc <= min + 0.6);
    const c = pool[Math.floor(rand() * pool.length)];
    return { text: c.text, key: key + '#' + c.i, sig: bank[c.i][0] === '§' };
  }
  /** commit a chosen line (only placed lines count as said) */
  function keep(text, at, ch) {
    if (ch) { used.add(ch.key); if (ch.sig) sigUsed.add(ch.key); }
    used.add('txt:' + text.toLowerCase());
    for (const g of gramsOf(text, 3)) grams3.add(g);
    for (const g of gramsOf(text, 4)) grams4.add(g);
    for (const w of content(text)) (wordAt[w] = wordAt[w] || []).push(at ?? 0);
  }
  return { choose, fill, keep, gramsOf, words, used };
}

/* ============================== the placer: who gets the air ============================== */
/**
 * makeCaster({ rand, writer, Iat, gap }) -> { add, place, placeAll, free, placed, lines(prefix) }
 * Candidates claim the air by priority (big moments first), each within its slack after its moment, never overlapping,
 * never past its window end `hi`. `needs`: only place if one of these candidates made it to air (else `alt`, else drop).
 */
export function makeCaster({ rand, writer, Iat = () => 0.3, gap = 0.35 }) {
  const C = [], placed = [];
  const free = (s, e) => placed.every(p => e + gap <= p.s || s >= p.e + gap);
  const nearTexts = (at) => placed.filter(p => Math.abs(p.s - at) < 12).map(p => p.text);
  function add(t, speaker, bank, s, pri, base, kind = 'call', o = {}) {
    const c = { t, speaker, bank, s: s || {}, pri, base, kind, slack: o.slack, text: o.text, maxDur: o.maxDur ?? Infinity, needs: o.needs, alt: o.alt, phase: o.phase || 'match', lo: o.lo ?? -Infinity, hi: o.hi ?? Infinity, lean: !!o.lean, tag: o.tag, grace: o.grace, filter: o.filter, extra: o.extra };
    C.push(c); return c;
  }
  const SLACK = [3.5, 2.5, 1.8, 1.4, 1.1, 0.9, 0.7];
  function place(c) {
    if (c.needs?.length && !c.needs.some(x => x.placed)) { if (!c.alt) return null; c = { ...c, ...c.alt, needs: null, alt: null, src: c }; }
    const L = place1(c);
    if (L) { c.placed = true; if (c.src) c.src.placed = true; }
    return L;
  }
  function place1(c) {
    const at = Math.max(c.lo, c.t);
    const cur = Iat(c.t);
    const I0 = c.kind === 'analysis' ? clamp(cur * 0.45 + c.base * 0.5, 0, 0.45)
      : c.kind === 'react' ? clamp(Math.max(c.base * 0.85, cur * 0.6 + c.base * 0.3), 0, 0.8)
        : c.kind === 'announce' ? 0.6
          : clamp(Math.max(c.base * 0.9, cur * 0.7 + c.base * 0.35), 0, 1);
    const slack = c.slack ?? SLACK[c.pri] ?? 1;
    const tryText = (text, ch) => {
      const d = estimateDur(text, c.speaker, I0, c.kind);
      for (let s = at; s <= at + slack + 1e-6; s += 0.1) {
        if (s + d > c.hi) break;
        if (free(s, s + d)) { writer.keep(text, s, ch); const L = { s, e: s + d, c, text, I: I0, d }; placed.push(L); return L; }
      }
      return null;
    };
    if (c.text) return tryText(c.text, null);
    const room = Math.min(c.maxDur, c.hi - at);
    const ch = writer.choose(c.bank, c.s, { I: I0, maxDur: room, speaker: c.speaker, at, near: nearTexts(at), filter: c.filter });
    if (!ch) return null;
    const L = tryText(ch.text, ch);
    if (L || c.pri < 3) return L;
    // a big moment that does not fit: the shortest unused line in its bank
    const bank = writer && RB[c.bank] ? RB[c.bank] : null;
    if (!bank) return null;
    const short = writer.choose(c.bank, c.s, { I: I0, maxDur: Math.min(room, 2.6), speaker: c.speaker, at, near: nearTexts(at), filter: c.filter });
    return short ? tryText(short.text, short) : null;
  }
  function placeAll(minPri = -Infinity, maxPri = Infinity) {
    const order = C.map((c, i) => ({ c, i })).filter(x => !x.c.done && x.c.pri >= minPri && x.c.pri <= maxPri).sort((x, y) => (y.c.pri - x.c.pri) || (x.c.t - y.c.t) || (x.i - y.i));
    for (const { c } of order) { c.done = true; place(c); }
  }
  function lines(prefix) {
    placed.sort((x, y) => x.s - y.s);
    return placed.map((L, i) => {
      const c = L.c, I = +L.I.toFixed(2);
      const out = { id: `${prefix}:${i}`, speaker: c.speaker, text: L.text, say: shapeSpeech(L.text, I, c.kind, c.speaker), t: +c.t.toFixed(2), pt: +L.s.toFixed(2), dur: +L.d.toFixed(2), priority: c.pri, intensity: I, kind: c.kind, phase: c.phase, round: 1 };
      if (c.lean) out.lean = true; if (c.tag) out.tag = c.tag; if (c.grace != null) out.grace = c.grace; if (c.extra) Object.assign(out, c.extra);
      return out;
    });
  }
  return { add, place, placeAll, free, placed, C, lines };
}

/* ============================== the match script ============================== */
export function buildRoboScript(md, slot, opts = {}) {
  const rand = mkRng(hashStr(`${md.seed}|${slotKey(slot)}|robo-voice`));
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const R = md.result || {}, ev = md.events || [], dur = Math.min(md.duration ?? MATCH_SECS, MATCH_SECS + 2);
  const endT = R.time ?? ev.find(e => e.type === 'end')?.t ?? Math.min(dur, MATCH_SECS);
  const judged = R.method === 'JUDGES' || R.method === 'DRAW';
  const early = endT < MATCH_SECS - 8;
  const mode = md.mode || (md.robots.length === 2 ? '1v1' : md.robots.length === 4 && new Set(md.robots.map(r => r.team)).size === 2 ? '2v2' : 'ffa4');
  const robots = md.robots, byId = Object.fromEntries(robots.map(r => [r.id, r]));
  const nm = (id) => titleName(byId[id]?.name || id);
  const isRobot = (id) => !!byId[id];
  const mates = (id) => robots.filter(r => r.id !== id && r.team === byId[id]?.team).map(r => r.id);
  const foes = (id) => robots.filter(r => r.team !== byId[id]?.team).map(r => r.id);
  const crew = (id) => crewOf(id, opts).name;
  const wCount = {}; // rotating weapon nouns per robot
  const wpn = (id) => { const w = archOf(byId[id]).w; const k = wCount[id] = (wCount[id] ?? Math.floor(rand() * 3)) + 1; return w[k % w.length]; };
  const sideOf = (id) => robots.filter(r => r.team === byId[id]?.team).map(r => nm(r.id)).join(' and ');
  /** slots for a template: a = actor id, d = other id */
  const S = (a, d, x = {}) => ({ A: a ? nm(a) : '', D: d ? nm(d) : '', W: a && isRobot(a) ? wpn(a) : 'weapon', DW: d && isRobot(d) ? wpn(d) : 'weapon', K: a && isRobot(a) ? crew(a) : '', AA: a && isRobot(a) ? archOf(byId[a]).label : 'robot', DA: d && isRobot(d) ? archOf(byId[d]).label : 'robot', M: a && mates(a)[0] ? nm(mates(a)[0]) : '', T: a ? sideOf(a) : '', ...x });
  const names = robots.flatMap(r => [titleName(r.name), r.name, r.nickname]);
  const writer = makeWriter({ rand, names });
  for (const tx of opts.avoid || []) writer.keep(tx, -999); // lines already said in this slot (the preview): never again

  /* ---- the replay data: hp + positions ---- */
  let rp = null; try { rp = decodeMatch(md); } catch (e) { rp = null; }
  const hpCh = Object.fromEntries((md.channels || []).filter(c => c.kind === 'hp').map(c => [c.robot, c.ch]));
  const hpAt = (id, t) => (rp && hpCh[id] != null ? channelAt(rp, hpCh[id], t) : 1);
  const rpmCh = Object.fromEntries((md.weapons || []).filter(w => w.rpmCh != null).map(w => [w.robot, w.rpmCh]));
  const rpmAt = (id, t) => (rp && rpmCh[id] != null ? channelAt(rp, rpmCh[id], t) : 0);
  const chassisBid = Object.fromEntries(robots.map(r => [r.id, (md.bodies || []).find(b => b.robot === r.id && !b.debris)?.bid]));
  const posAt = (id, t) => { try { return rp && chassisBid[id] != null ? poseAt(rp, chassisBid[id], t).p : null; } catch (e) { return null; } };

  /* ---- state over time ---- */
  const eliminatedAt = {}; for (const e of ev) if (e.type === 'eliminated' && eliminatedAt[e.robot] == null) eliminatedAt[e.robot] = e.t;
  const alive = (id, t) => !(eliminatedAt[id] <= t);
  const leftAt = (t) => robots.filter(r => alive(r.id, t)).length;
  const dmgTo = {}; // cumulative damage dealt by attacker up to t
  const dealtBy = (t, win = Infinity) => { const d = {}; for (const r of robots) d[r.id] = 0; for (const e of ev) { if (e.t > t) break; if (e.type === 'hit' && isRobot(e.attacker) && e.t >= t - win) d[e.attacker] += e.dmg || 0; } return d; };
  const takenBy = (t, win = Infinity) => { const d = {}; for (const r of robots) d[r.id] = {}; for (const e of ev) { if (e.t > t) break; if (e.type === 'hit' && isRobot(e.victim) && e.t >= t - win) { const k = e.attacker; d[e.victim][k] = (d[e.victim][k] || 0) + (e.dmg || 0); } } return d; };
  const lastHitter = (victim, t, win = 6) => { let best = null; for (const e of ev) { if (e.t > t) break; if (e.type === 'hit' && e.victim === victim && isRobot(e.attacker) && e.t >= t - win) best = e.attacker; } return best; };
  void dmgTo;

  /* ---- intensity curve (10 Hz) ---- */
  const HZ = 10, n = Math.ceil(Math.max(dur, MATCH_SECS) * HZ) + 1, imp = [];
  const addImp = (t, v, tau = 4) => imp.push([t, v, tau]);
  for (const e of ev) {
    if (e.type === 'hit' && !e.cut) addImp(e.t, Math.min(0.6, 0.03 + (e.dmg || 0) / 60 + (e.big ? 0.22 : 0)), 3);
    else if (e.type === 'sever') addImp(e.t, 0.75, 5);
    else if (e.type === 'flip') addImp(e.t, 0.5 + Math.min(0.3, (e.height || 0) / 6), 4);
    else if (e.type === 'count' && e.n <= 6) addImp(e.t, 0.5 + (6 - e.n) * 0.08, 2);
    else if (e.type === 'pit' || e.type === 'out' || e.type === 'ko') addImp(e.t, 1, 9);
    else if (e.type === 'fire' && e.on) addImp(e.t, 0.6, 5);
    else if (e.type === 'hazard' && e.kind === 'pit' && e.state === 'warn') addImp(e.t, 0.45, 4);
  }
  const curve = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const t = k / HZ;
    let base = 0.16 + 0.1 * Math.min(1, t / MATCH_SECS);
    if (t > MATCH_SECS - 12 && t <= MATCH_SECS) base += 0.2;
    const lowHp = Math.min(...robots.filter(r => alive(r.id, t)).map(r => hpAt(r.id, Math.min(t, dur)))); if (lowHp < 0.35) base += (0.35 - lowHp) * 0.5;
    let keep = 1 - Math.min(0.95, base);
    for (const [te, v, tau] of imp) { if (te > t + 0.3 || t - te > tau * 4) continue; const c = te > t ? v * 0.5 : v * Math.exp(-(t - te) / tau); keep *= 1 - Math.min(0.99, c); }
    curve[k] = 1 - keep;
  }
  const Iat = (t) => (t < 0 || t > endT + 1 ? 0.3 : curve[clamp(Math.round(t * HZ), 0, n - 1)]);
  const cast = makeCaster({ rand, writer, Iat });
  const { add } = cast;
  const HI = MATCH_SECS - 0.4; // nothing from the match script may run into Vince's announcement
  const leanCut = judged ? endT - 25 : Infinity; // judges' decision: nobody leans in the last 25 s (or after)
  const A_ = (t, speaker, bank, s, pri, base, kind, o = {}) => add(t, speaker, bank, s, pri, base, kind, { hi: HI, ...o, phase: o.phase || (t > endT + 0.5 ? 'replay' : 'match') });

  /** Tilly's short interjection after a big call (fits between Jax's calls when the air is busy) */
  const quick = (c, a, d, p = 0.45) => { if (c && rand() < p) A_(c.t + 2, 'tilly', 'tillyQuick', { ...S(a, d), K: a && isRobot(a) ? crew(d && isRobot(d) ? d : a) : '' }, 2, 0.55, 'react', { slack: 3, maxDur: 3.4, needs: [c] }); };

  /* ---- the start ---- */
  A_(0.15, 'jax', mode === '2v2' ? 'start2v2' : mode === 'ffa4' ? 'startFfa' : 'start', {}, 5, 0.7, 'round', { slack: 1.5 });
  const firstHit = ev.find(e => e.type === 'hit' && isRobot(e.attacker) && (e.dmg || 0) >= 2);
  // a multibot (SYBIL): the booth says what it is in the first seconds (viewers otherwise count its pods as robots)
  for (const r of robots) if ((r.units?.length || 0) > 1 || r.archetype === 'multibot') A_(3.2, 'jax', 'multiStart', S(r.id, null), 4, 0.6, 'call', { slack: 4 });

  /* ---- hits: bursts per attacker (gap <= 1.1 s), grinding episodes for cut ticks ---- */
  const bursts = {}, grinds = {};
  const bigCount = {}; // attacker>victim big hits so far
  const flushBurst = (a) => {
    const b = bursts[a]; delete bursts[a]; if (!b) return;
    const hs = b.hits, top = hs.reduce((m, e) => ((e.dmg || 0) > (m.dmg || 0) ? e : m), hs[0]), total = hs.reduce((s, e) => s + (e.dmg || 0), 0);
    const v = top.victim, fam = FAMILY[top.weapon] || 'ram', at = top.t + 0.05;
    if (firstHit && top === firstHit) return; // the first-hit call covers it
    if (hs.length >= 3 && total >= 25) { A_(hs[hs.length - 1].t + 0.1, 'jax', 'hitFlurry', S(a, v, { N: titleName(numWord(hs.length)) }), 2, 0.75, 'big'); return; }
    if (top.big || (top.dmg || 0) >= 22) {
      const k = a + '>' + v; bigCount[k] = (bigCount[k] || 0) + 1;
      const bank = bigCount[k] >= 3 && rand() < 0.5 ? 'hitAgain' : fam + 'Big';
      const c = A_(at, 'jax', RB[bank] ? bank : 'ramBig', S(a, v), (top.dmg || 0) >= 30 ? 2 : 1, (top.dmg || 0) >= 30 ? 0.88 : 0.7, 'big');
      if (top.energy >= 9000 && rand() < 0.45) A_(at + 2.2, 'tilly', 'tillyEnergy', S(a, v, { x: numWord(Math.round(top.energy / 1000)) }), 1, 0.45, 'react', { slack: 4, needs: [c] });
      else if (rand() < 0.25) A_(at + 2.2, 'tilly', 'tillyBigHit', S(a, v), 1, 0.45, 'react', { slack: 4, needs: [c] });
      else quick(c, a, v, 0.3);
      return;
    }
    if ((top.dmg || 0) >= 6 || total >= 10) { A_(at, 'jax', RB[fam + 'Hit'] ? fam + 'Hit' : 'ramHit', S(a, v), 1, 0.35, 'call'); return; }
    if ((top.dmg || 0) >= 2.5 && rand() < 0.35) A_(at, 'jax', RB[fam + 'Hit'] ? fam + 'Hit' : 'ramHit', S(a, v), 0, 0.25, 'call', { slack: 1.5 });
  };
  const flushGrind = (k) => {
    const g = grinds[k]; delete grinds[k]; if (!g) return;
    if (g.dmg < 10 && g.t1 - g.t0 < 2) return;
    const fam = FAMILY[g.weapon] || 'saw', bank = fam === 'bite' ? 'grindBite' : fam === 'burn' ? 'grindBurn' : 'grindSaw';
    A_(g.t0 + Math.min(1.2, (g.t1 - g.t0) / 2), 'jax', bank, S(g.a, g.v), g.dmg >= 25 ? 2 : 1, 0.6, 'big', { slack: 2.5 });
  };
  /* ---- hazards: episodes per (hazard, robot) ---- */
  const hzEp = {};
  const flushHz = (k) => {
    const h = hzEp[k]; delete hzEp[k]; if (!h || h.dmg < 10) return;
    const hz = (md.arena?.hazards || []).find(x => x.id === h.id) || { kind: h.kind };
    // was it shoved there? the last robot hitter within 3 s
    const by = lastHitter(h.robot, h.t0 + 0.2, 3) || pushBy(h.robot, h.t0, 5);
    const bank = by && rand() < 0.75 ? 'hazardPushed' : RB['hz_' + hz.kind] ? 'hz_' + hz.kind : 'hz_other';
    const c = A_(h.t0 + 0.2, 'jax', bank, S(by || null, h.robot, { H: hazName(hz) }), h.dmg >= 25 ? 2 : 1, 0.6, 'big', { slack: 2 });
    if (h.dmg >= 20 && rand() < 0.35) A_(h.t0 + 2.5, 'tilly', 'tillyHazard', S(by, h.robot), 1, 0.35, 'react', { slack: 5, needs: [c] });
  };
  const pushes = (md.thoughts || []).filter(x => x.kind === 'push' || x.kind === 'carry');
  const pushBy = (victim, t, win) => { const vn = String(byId[victim]?.name || '').toUpperCase(); const p = pushes.filter(x => x.t <= t && x.t >= t - win && vn && String(x.text).toUpperCase().includes(vn)).pop(); return p?.robot || null; };

  /* ---- flips: sequences per victim ---- */
  const flipSeq = {};
  /* ---- counts ---- */
  const counts = {}; // robot:unit -> { t0, min, reason, calls }
  const immReason = {};
  const severs = [];
  let lastGas = {};
  const grabT = {};
  const stallT = {};

  for (const e of ev) {
    const t = e.t;
    for (const a of Object.keys(bursts)) if (t - bursts[a].last > 1.1) flushBurst(a);
    for (const k of Object.keys(grinds)) if (t - grinds[k].t1 > 1.5) flushGrind(k);
    for (const k of Object.keys(hzEp)) if (t - hzEp[k].t1 > 2) flushHz(k);
    if (t > endT + 0.01 && !['end'].includes(e.type)) continue;
    switch (e.type) {
      case 'hit': {
        if (!isRobot(e.attacker)) break; // hazard damage comes as hazard_hit
        if (e.cut) { const k = e.attacker + '>' + e.victim; const g = grinds[k] || (grinds[k] = { a: e.attacker, v: e.victim, weapon: e.weapon, t0: t, t1: t, dmg: 0 }); g.t1 = t; g.dmg += e.dmg || 0; break; }
        if ((e.weapon === 'ram' || e.weapon === 'slam') && (e.dmg || 0) < 1.5 && !e.big) break;
        if (e.weapon === 'slam' && isRobot(e.victim)) { if (e.big || (e.dmg || 0) >= 12) A_(t, 'jax', e.big ? 'slamBig' : 'slamHit', S(lastHitter(e.victim, t, 2), e.victim), e.big ? 2 : 1, e.big ? 0.7 : 0.4, 'big'); break; }
        const b = bursts[e.attacker];
        if (b && b.hits[0].victim !== e.victim) flushBurst(e.attacker);
        (bursts[e.attacker] ||= { hits: [], last: t }).hits.push(e); bursts[e.attacker].last = t;
        if (e.big && (e.dmg || 0) >= 30) flushBurst(e.attacker);
        break;
      }
      case 'hazard_hit': {
        const k = e.id + '>' + e.robot; const h = hzEp[k] || (hzEp[k] = { id: e.id, kind: e.weapon, robot: e.robot, t0: t, t1: t, dmg: 0 }); h.t1 = t; h.dmg += e.dmg || 0; break;
      }
      case 'sever': {
        severs.push(e);
        const prev = severs.filter(x => x.robot === e.robot && t - x.t < 2.2 && x !== e);
        const by = isRobot(e.by) ? e.by : null;
        const s = S(by, e.robot, { P: partPhrase(md, e.robot, e.pid) });
        if (prev.length >= 2) { A_(t, 'jax', 'severMulti', { ...s, N: numWord(prev.length + 1) }, 3, 0.95, 'big', { slack: 1.5 }); break; }
        if (prev.length === 1) break; // the next one may summarise
        const kind = isWeaponPart(md, e.robot, e.pid) ? 'Weapon' : isWheelPart(md, e.robot, e.pid) ? 'Wheel' : isArmourPart(md, e.robot, e.pid) ? 'Armour' : 'Other';
        const bank = !by ? 'severSelf' : 'sever' + kind;
        const recent = severs.some(x => x.robot === e.robot && x !== e && t - x.t < 8); // a robot coming apart: not every panel is headline news
        const c = A_(t, 'jax', bank, s, recent && kind !== 'Weapon' ? 2 : 4, 0.95, 'big', { slack: 1.2 });
        if (recent || rand() < 0.3) quick(c, by, e.robot, 0.6);
        else if (!by) A_(t + 2.4, 'tilly', 'tillySeverSelf', { ...s, K: crew(e.robot) }, 2, 0.5, 'react', { slack: 5, needs: [c] });
        else if (rand() < (kind === 'Weapon' ? 0.9 : 0.7)) A_(t + 2.4, 'tilly', 'tillySever' + kind, { ...s, K: crew(e.robot) }, kind === 'Weapon' ? 2 : 1, 0.5, 'react', { slack: 5, needs: [c] });
        break;
      }
      case 'flip': {
        const v = e.robot, by = isRobot(e.by) ? e.by : null;
        let fs = flipSeq[v]; if (!fs || t - fs.last > 4) fs = flipSeq[v] = { n: 0, last: t, calls: [], by };
        fs.n++; fs.last = t;
        const s = S(by, v);
        if (fs.n === 1) {
          const c = A_(t + 0.1, 'jax', (e.height || 0) >= 1.4 ? 'flipHuge' : 'flip', s, 3, (e.height || 0) >= 1.4 ? 0.95 : 0.8, 'big', { slack: 1.2 });
          fs.calls.push(c);
          const V = byId[v];
          quick(c, by, v, 0.3);
          if (!fs.nina && rand() < 0.6) { fs.nina = true; A_(t + 2.3, 'tilly', V?.invertible ? 'tillyFlipInv' : V?.srimech ? 'tillyFlipSrimech' : 'tillyFlipStuck', s, 1, 0.5, 'react', { slack: 4, needs: [c], filter: undefined }); }
          if (by && byId[by]?.archetype === 'flipper' && !flipSeq['_fn' + by] && rand() < 0.5) { flipSeq['_fn' + by] = 1; A_(t + 2.5, 'tilly', 'tillyFlipper', s, 1, 0.45, 'react', { slack: 6, needs: [c] }); }
        } else if (fs.n === 3 || fs.n === 6) fs.calls.push(A_(t + 0.1, 'jax', 'flipJuggle', { ...s, N: numWord(fs.n) }, 3, 0.95, 'big', { slack: 1.5, needs: fs.calls.slice(), alt: { bank: 'flipAgain' } }));
        else if (fs.n === 2 || fs.n === 4 || fs.n === 8) fs.calls.push(A_(t + 0.1, 'jax', 'flipAgain', s, 2, 0.85, 'big', { slack: 1.2 }));
        break;
      }
      case 'self_right': {
        const fs = flipSeq[e.robot];
        if (fs && t - fs.last < 6) A_(t + 0.2, 'jax', e.ok ? 'selfRightOk' : 'selfRightFail', S(null, e.robot, { K: crew(e.robot) }), e.ok ? 2 : 2, 0.6, 'call', { slack: 1.5, needs: fs.calls.slice() });
        break;
      }
      case 'immobile': immReason[e.robot + ':' + e.unit] = e.reason; break;
      case 'count': {
        const k = e.robot + ':' + (e.unit || 0);
        if (e.n === 10) counts[k] = { t0: t, min: 10, reason: immReason[k] || 'dead', robot: e.robot, unit: e.unit || 0, calls: [] };
        const c = counts[k]; if (!c) break;
        c.min = Math.min(c.min, e.n);
        if (e.n === 9) c.calls.push(A_(t, 'jax', 'count_' + (RB['count_' + c.reason] ? c.reason : 'dead'), S(null, e.robot), 3, 0.8, 'tense', { slack: 1.2 }));
        if (e.n === 5) c.calls.push(A_(t, 'jax', 'countDeep', S(null, e.robot), 3, 0.92, 'tense', { slack: 1, needs: c.calls.slice() }));
        break;
      }
      case 'mobile': {
        const c = counts[e.robot + ':' + (e.unit || 0)]; if (!c) break;
        delete counts[e.robot + ':' + (e.unit || 0)];
        if (c.min <= 8) A_(t + 0.1, 'jax', 'countSaved', S(null, e.robot), 3, 0.85, 'big', { slack: 1.2, needs: c.calls.slice() });
        break;
      }
      case 'pit': case 'out': case 'ko': {
        const elim = ev.find(x => x.type === 'eliminated' && x.robot === e.robot && Math.abs(x.t - t) < 0.05);
        const fin = elim && Math.abs(t - endT) < 0.05;
        const by = isRobot(e.by) ? e.by : null, s = S(by, e.robot, { L: numWord(leftAt(t + 0.01)), M: mates(e.robot)[0] ? nm(mates(e.robot)[0]) : '' });
        if (!elim) { if ((byId[e.robot]?.units?.length || 0) > 1 || e.unit != null) A_(t, 'jax', e.type === 'pit' ? 'podPit' : e.type === 'out' ? 'podOut' : 'podDown', { ...s, N: numWord((e.unit || 0) + 1) }, 5, 0.85, 'big', { slack: 1.5 }); break; }
        let bank;
        if (e.type === 'pit') bank = !by ? 'pitSelf' : fin ? 'pitFinal' : 'pitElim';
        else if (e.type === 'out') bank = fin ? 'outFinal' : 'outElim';
        else bank = fin ? 'koFinal' : mode === '2v2' && mates(e.robot).some(m => alive(m, t + 0.01)) ? 'koElim2v2' : 'koElim';
        if (mode === '2v2' && bank === 'koElim2v2') s.M = nm(mates(e.robot).find(m => alive(m, t + 0.01)));
        const c = A_(t, 'jax', bank, s, 6, 1, 'finish', { slack: 0.8, tag: fin ? 'finish' : 'elim' });
        if ((byId[e.robot]?.units?.length || 0) > 1) A_(t + 2.6, 'tilly', 'tillyPodElim', s, 4, 0.55, 'react', fin ? { slack: 5, needs: [c], phase: 'replay' } : { slack: 5, needs: [c] });
        else if (!fin && rand() < 0.6) A_(t + 2.6, 'tilly', 'tillyElim', s, 2, 0.5, 'react', { slack: 5, needs: [c] });
        else if (!fin) quick(c, by, e.robot, 0.8);
        if (fin && !judged) {
          const w = (R.winners || [])[0];
          if (w) A_(t + 2.4, 'tilly', 'tillyFinish', S(w, e.robot), 3, 0.7, 'react', { slack: 5, needs: [c], phase: 'replay' });
        }
        break;
      }
      case 'fire': if (e.on) { const c = A_(t, 'jax', 'fireCall', S(null, e.robot), 3, 0.85, 'big', { slack: 1.5 }); if (rand() < 0.6) A_(t + 2.3, 'tilly', 'tillyFire', S(null, e.robot, { K: crew(e.robot) }), 1, 0.5, 'react', { slack: 5, needs: [c] }); } break;
      case 'smoke': if (e.level >= 2) A_(t, 'jax', e.level >= 3 ? 'smoke3' : 'smoke2', S(null, e.robot), e.level >= 3 ? 2 : 1, 0.55, 'call', { slack: 3 }); break;
      case 'stall': {
        if (e.on) { stallT[e.robot] = t; A_(t, 'jax', 'stall', S(e.robot, null), 2, 0.6, 'call', { slack: 2 }); }
        else if (stallT[e.robot] != null && t - stallT[e.robot] > 4) A_(t, 'jax', 'stallBack', S(e.robot, null), 0, 0.3, 'call', { slack: 2 });
        break;
      }
      case 'grab': {
        if (e.on) { grabT[e.robot] = t; A_(t + 0.1, 'jax', 'grab', S(e.robot, e.victim), 2, 0.65, 'big', { slack: 1.5 }); }
        else if (grabT[e.robot] != null && t - grabT[e.robot] >= 3 && rand() < 0.4) A_(t, 'jax', 'grabOff', S(e.robot, e.victim), 0, 0.3, 'call', { slack: 1.5 });
        break;
      }
      case 'fire_weapon': {
        if (e.weapon === 'flipper' && !e.hit && rand() < 0.3) A_(t, 'jax', 'flipMiss', S(e.robot, foes(e.robot).find(f => alive(f, t)) || null), 0, 0.4, 'call', { slack: 1 });
        if (e.weapon === 'flipper' && e.gas != null && e.gas <= 3 && e.gas > 0 && !lastGas[e.robot]) { lastGas[e.robot] = 1; A_(t + 1, 'tilly', 'tillyGas', S(e.robot, null, { N: numWord(e.gas) }), 1, 0.4, 'analysis', { slack: 6 }); }
        break;
      }
      case 'hazard': {
        if (e.kind === 'pit' && e.state === 'warn' && t < endT - 1) A_(t, 'jax', 'pitWarn', {}, 3, 0.75, 'tense', { slack: 1.5 });
        break;
      }
      case 'end': {
        if (judged) {
          const left = leftAt(t);
          // the buzzer: called as it goes (the first seconds of the post segment; Vince waits for the booth, robo-show JUDGES_GAP)
          const full = t >= MATCH_SECS - 1;
          A_(full ? MATCH_SECS + 0.1 : t, 'jax', left > 2 ? 'timeUpMany' : 'timeUp', { L: numWord(left) }, 5, 0.75, 'round', { slack: 1.2, hi: full ? MATCH_SECS + 3.4 : HI, phase: full ? 'post' : 'match' });
        }
        break;
      }
    }
  }
  for (const a of Object.keys(bursts)) flushBurst(a);
  for (const k of Object.keys(grinds)) flushGrind(k);
  for (const k of Object.keys(hzEp)) flushHz(k);
  if (firstHit && firstHit.t < endT) A_(firstHit.t + 0.05, 'jax', 'firstHit', S(firstHit.attacker, firstHit.victim), 3, 0.65, 'big', { slack: 1.2 });

  /* ---- the tactical layer (SIM thought events) ---- */
  const tacLast = {}, tacN = {}; // robot -> last tactical call time, hit-and-run calls so far (the first two claim the air)
  const tacOk = (id, t, gapS) => { if (t - (tacLast[id] ?? -99) < gapS) return false; tacLast[id] = t; return true; };
  const threatOf = (id, t) => { const tk = takenBy(t, 6)[id] || {}; let best = null, bv = 0; for (const [k, v] of Object.entries(tk)) if (isRobot(k) && v > bv) { bv = v; best = k; } return best; };
  const targetIn = (th) => { const up = String(th.text || '').toUpperCase(); return robots.find(r => r.id !== th.robot && up.includes(String(r.name).toUpperCase()))?.id || null; };
  const goalIn = (th) => { const m = /toward(?:s)? the ([a-z ]+?)!?\.?$|heading for the ([a-z ]+?)[.!]?$/i.exec(th.text || ''); const g = (m?.[1] || m?.[2] || '').trim(); if (!g) return null; const hz = (md.arena?.hazards || []).find(h => h.kind === g || String(h.name).toLowerCase().includes(g)); return hz ? hazName(hz) : g === 'pit' ? 'the Sump' : g === 'open edge' ? 'the open edge' : 'the ' + g; };
  const memSaid = {}, formSaid = {};
  let lastFeed = -99, lastSpin = -99, lastFlank = -99, lastPush = -99, lastSwitch = -99;
  for (const th of md.thoughts || []) {
    const t = th.t, a = th.robot; if (t < 2 || t > endT - 0.5 || !isRobot(a) || !alive(a, t)) continue;
    const other = targetIn(th) || threatOf(a, t) || foes(a).find(f => alive(f, t));
    // driver memory (v2): a thought that comes from the robot's notes on a previous meeting. The booth always picks it up.
    if (th.kind === 'memory' || th.why === 'memory' || th.memory) {
      if (memSaid[a] >= 2 || !th.text || RESULT_WORDS.test(th.text)) continue;
      memSaid[a] = (memSaid[a] || 0) + 1;
      const c = memSaid[a] === 1 && rand() < 0.5 ? A_(t, 'jax', 'memoryCall', S(a, other), 2, 0.6, 'call', { slack: 2 }) : null;
      const said = String(th.text).replace(/^[^:"]{2,30}:s*/, '').replace(/["“”]/g, '');
      A_(t + (c ? 2.4 : 0.2), 'tilly', 'tillyMemory', S(a, other, { x: feedText(said, robots) }), 2, 0.35, 'analysis', { slack: 6 });
      continue;
    }
    // good / bad day (r2 form): Tilly notices it once per robot
    if (th.kind === 'form') {
      if (formSaid[a] || t > 120) continue; formSaid[a] = 1;
      A_(t, 'tilly', th.why === 'bad' ? 'tillyFormBad' : 'tillyFormGood', S(a, other), 1, 0.35, 'analysis', { slack: 8 });
      continue;
    }
    switch (th.kind) {
      case 'backoff': case 'hitrun': {
        if (!tacOk(a, t, 10)) break;
        const spinner = th.kind === 'hitrun' || (md.weapons || []).some(w => w.robot === a) || ['drum', 'vdisc', 'hbar', 'shell'].includes(byId[a]?.archetype);
        if (spinner) { const c = A_(t, 'jax', 'tacHitRun', S(a, other), tacN[a] = (tacN[a] || 0) + 1, 0.4, 'call', { slack: 2 }); c.pri = c.pri <= 2 ? 2 : 1; if (rand() < 0.4) A_(t + 2, 'tilly', 'tillyHitRun', S(a, other), 1, 0.3, 'analysis', { slack: 5, needs: [c] }); }
        else A_(t, 'jax', 'tacRetreat', S(a, threatOf(a, t) || other), 2, 0.45, 'call', { slack: 2 });
        break;
      }
      case 'retreat': case 'disengage': {
        // why: losing (the owner's "he's had enough of that drum"), hurt, disarmed
        if (!tacOk(a, t, 8)) break;
        const th2 = threatOf(a, t) || other;
        const bank = th.why === 'hurt' ? 'tacRetreatHurt' : th.why === 'disarmed' ? 'tacRetreatDisarmed' : 'tacRetreat';
        const c = A_(t, 'jax', bank, S(a, th2), 2, 0.55, 'call', { slack: 2 });
        if (rand() < 0.5) A_(t + 2.2, 'tilly', 'tillyRetreat', S(a, th2), 1, 0.35, 'analysis', { slack: 5, needs: [c] });
        break;
      }
      case 'avoid_gang': if (tacOk(a, t, 8)) A_(t, 'jax', 'tacAvoidGang', S(a, other), 2, 0.55, 'call', { slack: 2 }); break;
      case 'reposition': case 'circle': case 'kite': {
        if (!tacOk(a, t, 12) || rand() < 0.3) break;
        const hz = th.why && th.why !== 'let_go' ? (md.arena?.hazards || []).find(h => String(h.name).toLowerCase().includes(String(th.why).toLowerCase()) || h.kind === th.why) : null;
        if (hz) A_(t, 'jax', 'tacRepoHazard', S(a, other, { x: hazName(hz) }), 1, 0.35, 'call', { slack: 2.5 });
        else A_(t, 'jax', th.why === 'let_go' ? 'tacLetGo' : 'tacReposition', S(a, other), 1, 0.3, 'call', { slack: 2.5 });
        break;
      }
      case 'pursue': if (tacOk(a, t, 10)) A_(t, 'jax', 'tacPursue', S(a, other), 1, 0.55, 'call', { slack: 2 }); break;
      case 'bait': if (tacOk(a, t, 15)) { const nina = rand() < 0.5; A_(t, nina ? 'tilly' : 'jax', nina ? 'tillyBait' : 'tacBait', S(a, other), 1, 0.35, nina ? 'analysis' : 'call', { slack: 3 }); } break;
      case 'reengage': case 're_engage': case 'engage': {
        if (!tacOk(a, t, 8)) break;
        const bank = th.why === 'counter' ? 'tacCounter' : th.why === 'clock' || th.why === 'time' && t > 140 ? 'tacClock' : th.why === 'exposed' ? 'tacExposed' : th.why === 'cornered' ? 'tacCornered' : 'tacReengage';
        const c = A_(t, 'jax', bank, S(a, other), 2, th.why === 'exposed' || th.why === 'counter' ? 0.75 : 0.6, 'call', { slack: 1.8 });
        if (th.why === 'clock' && rand() < 0.5) A_(t + 2.2, 'tilly', 'tillyClock', S(a, other), 1, 0.35, 'analysis', { slack: 5, needs: [c] });
        break;
      }
      case 'third_party': case 'thirdparty': case 'vulture': {
        if (!tacOk(a, t, 10)) break;
        if (th.why === 'wait') { if (rand() < 0.7) A_(t, rand() < 0.5 ? 'jax' : 'tilly', rand() < 0.5 ? 'tacVulture' : 'tillyThird', S(a, other), 1, 0.4, 'analysis', { slack: 3 }); break; }
        const c = A_(t, 'jax', 'tacThird', S(a, other), 2, 0.7, 'call', { slack: 1.8 });
        if (rand() < 0.4) A_(t + 2.3, 'tilly', 'tillyThird', S(a, other), 1, 0.35, 'analysis', { slack: 5, needs: [c] });
        break;
      }
      case 'rescue': case 'assist': { const m = mates(a)[0]; if (m && tacOk(a, t, 10)) A_(t, 'jax', 'tacRescue', S(a, other, { M: nm(m) }), 2, 0.65, 'call', { slack: 1.8 }); break; }
      case 'focus': case 'gang': if (mode === '2v2' && tacOk('focus', t, 25)) A_(t, 'jax', 'tacFocus', S(a, other), 1, 0.55, 'call', { slack: 2 }); break;
      case 'avoid': case 'hang_back': case 'wait': if (tacOk(a, t, 15) && rand() < 0.6) A_(t, 'jax', 'tacAvoid', S(a, other), 0, 0.3, 'call', { slack: 2 }); break;
      case 'flank': if (t - lastFlank > 14 && rand() < 0.45 && tacOk(a, t, 6)) { lastFlank = t; A_(t, 'jax', 'tacFlank', S(a, other), 0, 0.3, 'call', { slack: 2 }); } break;
      case 'spinup': if (t - lastSpin > 20 && rand() < 0.5) { lastSpin = t; A_(t, 'jax', 'tacSpinup', S(a, other), 0, 0.25, 'call', { slack: 2 }); } break;
      case 'push': case 'carry': {
        const g = goalIn(th); if (!g || t - lastPush < 9 || rand() < 0.35) break;
        lastPush = t; A_(t, 'jax', th.kind === 'carry' ? 'carry' : 'tacPush', S(a, targetIn(th) || other, { x: g }), 1, 0.55, 'call', { slack: 1.5 });
        break;
      }
      case 'target': {
        if (/payback/i.test(th.text || '') && tacOk(a, t, 10)) A_(t, 'jax', 'tacPayback', S(a, other), 1, 0.5, 'call', { slack: 2 });
        else if (mode !== '1v1' && t - lastSwitch > 15 && rand() < 0.4) { lastSwitch = t; A_(t, 'jax', 'tacSwitch', S(a, other), 0, 0.3, 'call', { slack: 2 }); }
        break;
      }
      case 'disarmed': A_(t + 0.5, 'tilly', 'tillyDisarmed', S(a, other), 2, 0.45, 'analysis', { slack: 5 }); break;
      case 'reset': case 'unstick': case 'release': if (rand() < 0.25) A_(t, 'jax', th.kind === 'unstick' ? 'tacUnstick' : 'tacReset', S(a, other), 0, 0.25, 'call', { slack: 1.5 }); break;
      case 'sever': case 'count': case 'out': break; // the events carry these
      default: // a tactical thought we do not know yet: Tilly reads the feed
        if (th.text && t - lastFeed > 18 && !RESULT_WORDS.test(th.text)) { lastFeed = t; A_(t, 'tilly', 'tillyFeed', S(a, other, { x: feedText(th.text, robots) }), 1, 0.3, 'analysis', { slack: 4 }); }
    }
  }

  /* ---- the clock ---- */
  const going = (t) => t < endT - 0.5;
  if (going(60)) A_(60, 'jax', 'clock60', {}, 1, 0.3, 'call', { slack: 4 });
  if (going(120)) { A_(120, 'jax', 'clock120', {}, 2, 0.55, 'call', { slack: 2.5 }); if ((md.arena?.hazards || []).length > 1) A_(122, 'jax', 'escalate', {}, 1, 0.4, 'call', { slack: 6 }); }
  if (going(150)) A_(150, 'jax', 'clock150', {}, 2, 0.6, 'call', { slack: 2.5 });
  if (going(170)) A_(170, 'jax', 'clock170', {}, 3, 0.8, 'tense', { slack: 1.5 });
  if (judged && endT >= MATCH_SECS - 1) A_(MATCH_SECS + 3.3, 'tilly', 'tillyJudges', {}, 4, 0.4, 'analysis', { slack: 1, hi: MATCH_SECS + JUDGES_GAP - 0.3, maxDur: JUDGES_GAP - 3.8, phase: 'post' });

  /* ---- placement: the big moments claim the air (Tilly's scheduled reads go in after pri >= 3, see below) ---- */
  cast.placeAll(3);

  /* ---- Tilly's reads + the booth filling the gaps ---- */
  const said = new Set();
  const once = (k, v) => (said.has(k) ? null : v);
  const apartFrac = (() => {
    if (robots.length !== 2) return null;
    let apart = 0, nS = 0;
    for (let t = 3; t < Math.min(endT, MATCH_SECS); t += 1) { const p = posAt(robots[0].id, t), q = posAt(robots[1].id, t); if (!p || !q) return null; nS++; if (Math.hypot(p[0] - q[0], p[2] - q[2]) > 1.6) apart++; }
    return nS ? apart / nS : null;
  })();
  const ninaPool = (t) => {
    const live = robots.filter(r => alive(r.id, t)).map(r => r.id);
    const a = pick(live), d = foes(a).filter(x => alive(x, t)); const o = d.length ? pick(d) : null;
    const dd = dealtBy(t), lean = t < leanCut;
    const P = {
      dmg: () => { if (!lean || t < 25 || !o) return null; const x = dd[a], y = dd[o]; if (x > 60 && x > 2 * y) return ['tillyDmgLead', S(a, o), true]; if (x > 40 && y > 40 && Math.abs(x - y) < 0.25 * Math.max(x, y)) return once('dmgClose', ['tillyDmgClose', S(a, o), false, 'dmgClose']); return null; },
      hp: () => { const lo = live.map(id => [id, hpAt(id, t)]).sort((x, y) => x[1] - y[1])[0]; return lo && lo[1] < 0.45 && lean ? once('hp' + lo[0] + Math.round(lo[1] * 5), ['tillyHpLow', S(lo[0], null, { x: numWord(Math.round(lo[1] * 20) * 5) }), true, 'hp' + lo[0] + Math.round(lo[1] * 5)]) : null; },
      parts: () => { const lost = {}; for (const s of severs) if (s.t <= t) lost[s.robot] = (lost[s.robot] || 0) + 1; const e = Object.entries(lost).filter(([id, k]) => k >= 3 && alive(id, t)).sort((x, y) => y[1] - x[1])[0]; return e && lean ? once('parts' + e[0] + e[1], ['tillyParts', S(e[0], null, { N: titleName(numWord(e[1])) }), true, 'parts' + e[0] + e[1]]) : null; },
      match: () => (o && !(opts.avoid || []).some(tx => tx.includes(matchupLine(byId[a], byId[o]).slice(0, 40))) && !(opts.avoid || []).some(tx => tx.includes(matchupLine(byId[o], byId[a]).slice(0, 40))) ? once('match' + [a, o].sort(), ['tillyMatch', S(a, o, { x: matchupLine(byId[a], byId[o]) }), false, 'match' + [a, o].sort()]) : null),
      crew: () => { const c = crewOf(a, opts); const x = [c.personality, byId[a]?.personality, byId[a]?.lore].find(v => v && !RESULT_WORDS.test(v)); return x ? once('crewx:' + x, ['tillyCrew', S(a, o, { x: endStop(x) }), false, 'crewx:' + x]) : null; },
      note: () => { const x = noteOf(opts, a); return x && !RESULT_WORDS.test(x) ? once('crewx:' + x, ['tillyNote', S(a, o, { x: endStop(x) }), false, 'crewx:' + x]) : null; },
      wants: () => once('wants' + a, ['tillyWants', S(a, o, { x: archOf(byId[a]).wants }), false, 'wants' + a]),
      rpm: () => { const r = rpmAt(a, t); return r > 600 && o ? once('rpm' + a, ['tillyRpm', S(a, o, { x: String(Math.round(r / 100) * 100) }), false, 'rpm' + a]) : null; },
      control: () => { if (!lean || !o || t < 40) return null; const x = dd[a], y = dd[o]; return x > 1.5 * y && x > 50 ? once('ctl' + a, ['tillyControl', S(a, o), true, 'ctl' + a]) : null; },
      tempo: () => (apartFrac == null || t < 45 ? null : once('tempo', [apartFrac > 0.55 ? 'tillyApart' : apartFrac < 0.3 ? 'tillyBrawl' : null, S(a, o), false, 'tempo'])),
      threat: () => { if (mode !== 'ffa4' || !lean || t < 30) return null; const top = live.slice().sort((x, y) => dd[y] - dd[x])[0]; return top && dd[top] > 80 ? once('threat', ['tillyThreat', S(top, null), true, 'threat']) : null; },
      team: () => (mode === '2v2' && mates(a).some(m => alive(m, t)) ? once('team' + a, ['tillyTeam', S(a, o), false, 'team' + a]) : null),
      arena: () => { const hz = (md.arena?.hazards || []).filter(h => h.kind !== 'pit'); return hz.length ? once('arena', ['tillyArena', { H: hazName(pick(hz)) }, false, 'arena']) : null; },
      pressure: () => (t > 125 && t < leanCut + 30 && leftAt(t) >= 2 ? once('press', ['tillyPressure', {}, false, 'press']) : null),
    };
    const order = ['dmg', 'hp', 'parts', 'match', 'crew', 'note', 'note', 'wants', 'rpm', 'control', 'tempo', 'threat', 'team', 'arena', 'pressure', 'dmg', 'hp', 'match', 'crew'];
    const tries = Array.from({ length: 8 }, () => pick(order));
    return tries.map(k => P[k]()).filter(x => x && x[0]);
  };
  const nina = (t, maxDur, pri = 0, slack = 0.5) => {
    for (const o of ninaPool(t)) {
      const c = add(t, 'tilly', o[0], o[1], pri, 0.15, 'analysis', { slack, maxDur, hi: Math.min(HI, endT, o[2] ? leanCut : Infinity), lean: o[2], phase: 'match' });
      c.done = true; // placed here or not at all (never later by placeAll)
      const L = cast.place(c);
      if (L) { if (o[3]) said.add(o[3]); return L; }
    }
    return null;
  };
  // an early read of the matchup and the crews, then Tilly every ~25 s unless she spoke recently
  for (let k = 8, j = 0; k < MATCH_SECS; k += 13, j++) {
    const t = k + rand() * 4; if (t > endT - 3) break;
    if (!cast.placed.some(p => p.c.speaker === 'tilly' && Math.abs(p.s - t) < 9)) nina(t, 8, j % 2 ? 1 : 2, 6);
  }
  // the rest of the play-by-play
  cast.placeAll(-Infinity, 2);
  // the lulls: Jax sets the scene, Tilly reads, the two of them talk
  const exchange = (t, room) => {
    const live = robots.filter(r => alive(r.id, t)).map(r => r.id), d = pick(live);
    const q = add(t, 'jax', 'askJax', S(null, d), 0, 0.25, 'call', { slack: 0.3, maxDur: 2.8, hi: Math.min(HI, endT) });
    const Lq = cast.place(q); if (!Lq) return null;
    const La = nina(Lq.e + 0.4, room - (Lq.e - Lq.s) - 0.8, 0, 0.3);
    if (!La) { cast.placed.splice(cast.placed.indexOf(Lq), 1); return null; }
    return La;
  };
  let cur = 3.5;
  for (let guard = 0; guard < 120 && cur < Math.min(endT, HI) - 3; guard++) {
    const busy = cast.placed.find(p => p.s - 0.35 < cur && p.e + 0.35 > cur);
    if (busy) { cur = busy.e + 0.36; continue; }
    const next = cast.placed.filter(p => p.s >= cur).sort((x, y) => x.s - y.s)[0];
    const room = Math.min(next ? next.s : Infinity, Math.min(endT, HI) - 0.3) - cur - 0.35;
    if (room < 3.2) { cur = next ? next.e + 0.36 : Infinity; continue; }
    const lead = room > 6 ? 0.9 : 0.3, t0 = cur + lead, maxDur = room - lead - 0.2;
    const roll = rand();
    let L = null;
    if (roll < 0.2 && maxDur > 7.5 && t0 > 15) L = exchange(t0, maxDur);
    if (!L && roll < 0.55) { const live = robots.filter(r => alive(r.id, t0)).map(r => r.id), a = pick(live), o = foes(a).find(f => alive(f, t0)); L = cast.place(add(t0, 'jax', mode === 'ffa4' && live.length > 2 && rand() < 0.5 ? 'lullFfa' : 'lullJax', S(a, o), 0, 0.2, 'call', { slack: 0.3, maxDur, hi: Math.min(HI, endT) })); }
    if (!L) L = nina(t0, maxDur);
    cur = L ? L.e + 0.36 + 0.6 : cur + 1.5;
  }

  /* ---- the replay window: an early finish leaves time before Vince (the channel replays the big moments) ---- */
  if (early && endT < MATCH_SECS - 12) {
    const plan = replayPlan(md);
    const w = (R.winners || [])[0];
    let at = endT + 5.5;
    const desk = (bank, s, pri = 1, speaker = 'tilly', o = {}) => { if (at > HI - 3) return null; const L = cast.place(add(at, speaker, bank, s, pri, 0.35, speaker === 'tilly' ? 'analysis' : 'call', { slack: o.slack ?? 2.5, hi: o.hi ?? HI, phase: 'replay', maxDur: o.maxDur })); if (L) at = L.e + (o.gap ?? 0.9); return L; };
    // the clips: Jax calls each one as it rolls, Tilly reads it
    for (const clip of plan.clips) {
      if (clip.wallFrom > at) at = clip.wallFrom;
      const s = S(clip.actor && isRobot(clip.actor) ? clip.actor : null, clip.victim, { P: clip.pid ? partPhrase(md, clip.victim, clip.pid) : 'part' });
      if (clip.first) desk('replayIntro', {}, 2, 'jax', { gap: 0.5 });
      const bank = clip.again ? 'rp_again' : RB['rp_' + clip.kind] && !(judged && clip.kind === 'ko') ? 'rp_' + clip.kind : 'rp_generic';
      if (!desk(bank, s, 1, 'jax', { hi: clip.wallTo + 2 })) desk('rp_generic', s, 1, 'jax', { hi: clip.wallTo + 2 });
      if (s.A && at < clip.wallTo + 1) desk('rp_tilly', { ...s, K: crew(clip.actor) }, 0, 'tilly', { hi: clip.wallTo + 4 });
    }
    // the desk: numbers, crews, the matchup, what is next; neutral pauses between (never dead air for long)
    const st = R.stats || {}, dmg = R.damage || {};
    const pool = [];
    if (!judged && w && dmg[w] && dmg[w].dealt > dmg[w].taken) pool.push(['deskDamage', S(w, null, { x: String(Math.round(dmg[w].dealt)), y: String(Math.round(dmg[w].taken)) }), 'tilly']);
    const losers = robots.filter(r => !(R.winners || []).includes(r.id)).map(r => r.id);
    const parts = (k) => (k === 1 ? 'one part' : numWord(k) + ' parts');
    for (const id of losers.filter(x => dmg[x]).sort((x, y) => dmg[y].taken - dmg[x].taken).slice(0, 2)) pool.push(['deskTaken', S(id, null, { x: String(Math.round(dmg[id].taken)), y: String(Math.round(dmg[id].dealt)), N: parts(dmg[id].partsLost || 0) }), 'tilly']);
    for (const id of robots.map(r => r.id)) { const c = crewOf(id, opts); if (c.chief) pool.push(['deskChief', S(id, null, { C: c.chief }), 'tilly']); }
    if (st.severs >= 3) pool.push(['deskParts', { N: numWord(st.severs) }, 'tilly']);
    if (st.flips >= 4) pool.push(['deskFlips', { N: numWord(st.flips) }, 'tilly']);
    if (st.hazardHits >= 6) pool.push(['deskHazards', { N: numWord(st.hazardHits) }, 'tilly']);
    if (st.firstContact != null && st.firstContact < 6) pool.push(['deskFirst', { x: numWord(Math.max(1, Math.round(st.firstContact))) }, 'tilly']);
    if (losers.length) pool.push(['deskCrew', S(pick(losers), null), 'tilly']);
    if (robots.length === 2 && !said.has('match' + [robots[0].id, robots[1].id].sort()) && !(opts.avoid || []).some(tx => tx.includes(matchupLine(robots[0], robots[1]).slice(0, 40)))) pool.push(['deskMatch', { x: matchupLine(robots[0], robots[1]) }, 'tilly']);
    const nx = opts.next?.robots; if (nx?.length) pool.push(['deskNext', { x: nx.map(id => titleName(getRobot(id)?.name || id)).join(nx.length === 2 ? ' against ' : ', ') }, 'tilly']);
    pool.push(['deskJax', {}, 'jax']);
    let k = 0, quiet = 0;
    while (at < HI - 8 && (k < pool.length || quiet < 5)) {
      if (k < pool.length) {
        const [bank, sl, sp] = pool[k++];
        if (sp === 'tilly' && rand() < 0.35 && at < HI - 12) { const q = desk('deskAsk', {}, 0, 'jax', { gap: 0.4 }); if (!q) continue; }
        desk(bank, sl, 0, sp, { gap: 1.2 + rand() * 1.5 });
      } else { quiet++; if (!desk('deskQuiet', {}, 0, 'jax', { gap: 2.5 + rand() * 2 })) at += 4; }
    }
    // the last word before the announcement
    const lastAt = Math.max(at, HI - 4.5);
    cast.place(add(lastAt, 'jax', 'deskWait', {}, 2, 0.4, 'call', { slack: 1, hi: HI, phase: 'replay' }));
  }

  return cast.lines(`${md.seed}:${slotKey(slot)}:m`);
}

/* ============================== the replay plan (shared with the channel) ============================== */
/**
 * replayPlan(md) -> { start, end, clips: [{ kind, t, from, to, rate, wallFrom, wallTo, actor, victim, pid, first }] }
 * When the match ends early, the time from the end (+4 s of aftermath) to 180 s is replay: the top highlights in slow motion
 * (rate 0.5), the finish last. CHANNEL can drive the viewer's replay(from, to, rate) from this; the commentary talks over it.
 * wallFrom/wallTo are on the programme clock.
 */
export function replayPlan(md) {
  const R = md.result || {}, endT = R.time ?? md.duration ?? MATCH_SECS;
  const start = endT + 4, out = { start, end: MATCH_SECS, clips: [] };
  if (start > MATCH_SECS - 8) return out;
  const hs = (md.highlights || []).filter(h => h.t <= endT + 0.1).slice().sort((a, b) => b.score - a.score || a.t - b.t);
  const fin = hs.find(h => Math.abs(h.t - endT) < 0.2 && ['ko', 'pit', 'out'].includes(h.kind));
  const pickH = []; for (const h of hs) { if (h === fin) continue; if (pickH.length >= 5) break; if (pickH.every(x => Math.abs(x.t - h.t) > 3)) pickH.push(h); }
  pickH.sort((a, b) => a.t - b.t); if (fin) pickH.push(fin);
  let wall = start + 1.5;
  const ev = md.events || [];
  for (const h of pickH) {
    const from = Math.max(0, h.t - 2.2), to = Math.min(endT + 1, h.t + 1.6), rate = 0.5, len = (to - from) / rate;
    if (wall + len > MATCH_SECS - 3) break;
    let actor = h.robot, victim = null, pid = null;
    if (h.kind === 'big_hit') { const e = ev.find(x => x.type === 'hit' && x.big && Math.abs(x.t - h.t) < 0.01 && x.attacker === h.robot); actor = h.robot; victim = e?.victim ?? null; }
    else if (h.kind === 'sever') { const e = ev.find(x => x.type === 'sever' && Math.abs(x.t - h.t) < 0.01 && x.robot === h.robot); victim = h.robot; actor = e?.by ?? null; pid = e?.pid ?? null; }
    else if (h.kind === 'flip') { const e = ev.find(x => x.type === 'flip' && Math.abs(x.t - h.t) < 0.01 && x.robot === h.robot); victim = h.robot; actor = e?.by ?? null; }
    else { victim = h.robot; actor = ev.find(x => ['pit', 'out', 'ko'].includes(x.type) && x.robot === h.robot && Math.abs(x.t - h.t) < 0.05)?.by ?? null; }
    out.clips.push({ kind: h.kind, t: h.t, from: +from.toFixed(2), to: +to.toFixed(2), rate, wallFrom: +wall.toFixed(2), wallTo: +(wall + len).toFixed(2), actor, victim, pid, robot: h.robot, by: actor, first: out.clips.length === 0 });
    wall += len + 1.2;
  }
  // a long window: the same moments again at full speed, then the last 20 s before the finish (the desk talks over the rest)
  for (const c of out.clips.slice()) {
    const len = c.to - c.from + 1;
    if (wall + len + 2 > MATCH_SECS - 30) break;
    out.clips.push({ ...c, rate: 1, wallFrom: +wall.toFixed(2), wallTo: +(wall + len).toFixed(2), first: false, again: true, to: +(c.to + 1).toFixed(2) });
    wall += len + 2.5;
  }
  if (wall + 22 < MATCH_SECS - 12 && endT > 20) out.clips.push({ kind: 'runup', t: endT, from: +(endT - 20).toFixed(2), to: +endT.toFixed(2), rate: 1, wallFrom: +wall.toFixed(2), wallTo: +(wall + 20).toFixed(2), actor: null, victim: null, again: true });
  return out;
}

/* ============================== helpers ============================== */
function endStop(s) { s = String(s || '').trim(); return /[.!?]$/.test(s) ? s : s + '.'; }
/** a driver-AI thought, cleaned for speech: names out of capitals, trimmed */
function feedText(text, robots) {
  let s = String(text || '').trim();
  for (const r of robots) s = s.split(String(r.name)).join(titleName(r.name));
  const w = s.split(/\s+/); if (w.length > 16) s = w.slice(0, 14).join(' ').replace(/[,;:]$/, '') + '.';
  return endStop(s);
}
/** Tilly's genre read of a matchup (research brief §1 heuristics, in our words) */
export function matchupLine(A, D) {
  const a = A?.archetype, d = D?.archetype, nA = titleName(A?.name), nD = titleName(D?.name);
  const spin = (x) => ['drum', 'vdisc', 'hbar', 'shell'].includes(x), ctrl = (x) => ['crusher', 'clamp', 'wedge', 'flipper', 'tank'].includes(x);
  if (spin(a) && spin(d)) return 'Spinner against spinner. Whoever lands first at full speed takes the other one apart.';
  if (spin(a) && (d === 'wedge' || d === 'flipper')) return `${nD} wants to get under that weapon, and ${nA} wants a clean hit before it does.`;
  if (spin(d) && (a === 'wedge' || a === 'flipper')) return `${nA} wants to get under that weapon, and ${nD} wants a clean hit before it does.`;
  if (spin(a) && ctrl(d)) return `${nD} has to survive the first hit and then take control. Easier said than done.`;
  if (spin(d) && ctrl(a)) return `${nA} has to survive the first hit and then take control. Easier said than done.`;
  if (a === 'hammer' || d === 'hammer') return 'The axe needs its target to sit still for a moment, and nobody wants to sit still.';
  if (a === 'multibot' || d === 'multibot') return 'Three pods means three targets, Jax. You cannot watch them all.';
  if (ctrl(a) && ctrl(d)) return 'Two control robots. This is about position, pushing and the hazards.';
  return 'Two very different plans. It comes down to who imposes theirs first.';
}
