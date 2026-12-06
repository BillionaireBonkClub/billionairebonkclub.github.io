// ROBO ARENA show + live audio API (ROBO-SHOW). The talk outside the match itself (preview, intro, post) and the one object
// the channel page drives every frame. v2 (5 Dec): the Robo booth is its own (Jax Rourke + Tilly Marsh, js/audio/robo-voices.js),
// with Kit Varga in pit lane and the crew chiefs on camera: a pit-crew segment in the preview (the crew's plan, what the
// driver remembers from the last meeting, rivalry hype) and a crew interview after Vince's result.
//
// ---------------------------------------------------------------------------------------------------------------------------
// API for the channel page
//
//   import { createRoboShow } from '/js/audio/robo-show.js';
//   import { createRoboSfx } from '/js/audio/robo-sfx.js';           // optional: synthesised robot SFX (browser only)
//   const show = createRoboShow({
//     sfx: createRoboSfx(),          // optional; respects the site's global mute (js/audio/sfx.js)
//     voice: undefined,              // optional: an existing createVoice() instance whose getClock returns show.clock;
//                                    //   omitted (normal case) = the show makes its own voice with the Robo profiles
//     mute(), volume(),              // optional: the commentary channel of the mixer (js/audio/mixer.js)
//     onCaption(cap|null),           // caption bar: { speaker, name, short, color, role, text, intensity, kind, gfx, line }
//     onLowerThird(info|null),       // intro lower thirds: { id, name, nickname, crew, record } (null clears)
//     onReveal(line),                // Vince has named the result: reveal the winner / settle / toasts NOW (not before)
//     onLine(line, info),            // telemetry (optional)
//   });
//   show.load(pre, slot, opts)       // at preview start, before the worker sim is done: pre = { seed, mode, robots:[id|robot],
//                                    //   arena: id|object } -> preview + intro talk only (built from pre-match data only)
//   show.load(md, slot, opts)        // when the worker returns MatchData: adds the match commentary, replay talk and post.
//                                    //   The swap waits for the current line to finish (no cut-off).
//   show.at(t, viewT?)               // every frame. t = programme clock of the slot in seconds since the MATCH START:
//                                    //   preview -75..-15, intro -15..0, match 0..180, post 180..225 (slot offset - 75).
//   show.stop()                      // silence everything (leaving the page / slot change)
//   show.clock / show.script / show.revealAt / show.replay (replayPlan) / show.voice / show.gfxAt(t) (see below)
//
//   slot: the channel slot ({ season, slot, championship? } or a number): seeds the wording, so every viewer hears the same.
//   opts (all optional): { odds: { win: { robotId: p } } (preview pick: odds only, never the result),
//     records: { robotId: { w, l } }, notes: { robotId: "why" note from teams.js redesign },
//     teams: { robotId: { name, chief, personality } }, championship: bool, next: { robots: [id] } (the next slot),
//     pre: PreMatch (RSIM /api/robo/preview .pre: crews[id].plan, memory[id], h2h, rivalry, form),
//     post: postMatch(md, pre) (RSIM js/robo/show-data.js: keyMoments, turningPoint, memoryUsed, crew[id].verdict) }
//
//   Lines may carry `gfx` (the broadcast card for the stage while that part of the show runs):
//     { card: 'pit', robot, crew, chief, approach, plan, keys:[..], memory:[..], form }       pit-crew segment (preview)
//     { card: 'rivalry', a, b, meetings, aWins, bWins, draws, streak, finals, last }          rivalry hype (preview)
//     { card: 'interview', robot, crew, chief, mood, won, quote }                              crew interview (post)
//   show.gfxAt(t) -> the gfx of the segment running at programme time t (or null): the page shows that card. It is timed
//   by the script, not by the speech, so it is identical muted or not.
//
//   replayPlan(md) -> { start, end, clips:[{ kind, t, from, to, rate, wallFrom, wallTo, actor, victim }] }: when the match
//   ends early, the replay window (end + 4 s .. 180 s) as slow-motion clips of the top moments, the finish last.
//
// Pure builders (Node-safe, deterministic): buildRoboShowScript(md|pre, slot, opts), buildRoboScript (robo-script.js),
// buildRoboSlot(md, slot, opts). Line shape as js/audio/script.js (id, speaker, text, say, t, pt, dur, priority, intensity,
// kind, phase:'preview'|'intro'|'match'|'replay'|'post', grace?, lower?, gfx?, tag?: 'reveal' on Vince's winner line).
// Speakers: 'jax' | 'tilly' | 'kit' | 'chief_<robotId>' | 'vince' (profiles in js/audio/robo-voices.js).
// ---------------------------------------------------------------------------------------------------------------------------
import { buildRoboScript, replayPlan, makeWriter, makeCaster, mkRng, hashStr, titleName, numWord, crewOf, ARCH, matchupLine, slotKey, PT, MATCH_SECS, JUDGES_GAP, noteOf, estimateDur, shapeSpeech, RESULT_WORDS } from './robo-script.js';
import { ROBO_VOICES, chiefKey, roboSpeakerInfo } from './robo-voices.js';
import { createVoice } from './voice.js';
import { getRobot } from '../robo/roster.js';
import { ARENAS } from '../robo/arena.js';

export { buildRoboScript, replayPlan };
export const mergeRoboScripts = (a, b) => [...(a || []), ...(b || [])].sort((x, y) => x.pt - y.pt);
/** the whole slot's talk for a MatchData (preview + intro + match + replay + post), each part avoiding what was said before
 *  it. The preview/intro part depends on pre-match data only, so it is identical before and after the sim result. */
export function buildRoboSlot(md, slot, opts = {}) {
  const pre = buildRoboShowScript({ seed: md.seed, mode: md.mode, robots: md.robots, arena: md.arena }, slot, opts);
  const match = buildRoboScript(md, slot, { ...opts, avoid: pre.map(l => l.text) });
  const show = buildRoboShowScript(md, slot, { ...opts, avoid: [...pre, ...match].map(l => l.text) });
  return mergeRoboScripts(match, show);
}

/* ============================== show phrase banks ============================== */
export const SB = {
  pv_open: ['Welcome to the Robo Arena! Jax Rourke with you, live from {x}.', 'Live from {x}, it\'s the Robo Arena! Jax Rourke here, Tilly Marsh alongside.', 'The floor\'s swept and the lights are up. Welcome to {x}, and the Robo Arena!', 'Robo Arena, live from {x}! Pull up a chair, this one\'s going to be loud.'],
  pv_mode1: ['One on one, three minutes, one floor to settle it.', 'A straight duel coming up, Tilly. Two machines, nowhere to hide.', 'Head to head in this one. No partners, no excuses.'],
  pv_mode2: ['It\'s doubles! Two machines a side, and you need both of yours running.', 'Tag partners in this one, Tilly. Two against two.', 'A doubles match coming up. Teamwork, or carnage.'],
  pv_modeF: ['Four machines, one floor, no friends. It\'s the four-way!', 'A four-way free-for-all next. Last machine running gets the headlines.', 'Four in at once, Tilly. This could get messy.'],
  pv_champ: ['And this is the big one: the Championship! The top four of the day, one floor, one title.', 'It\'s Championship time! The best four machines of the season, all at once.'],
  pv_tapeIntro: ['Tilly, take us through the field.', 'Who have we got, Tilly?', 'Tale of the tape, Tilly. What are we looking at?', 'Run the rule over them for us, Tilly.'],
  pv_tape1: ['First up, {A}. {x}', 'Starting with {A}. {x}', 'On one side, {A}. {x}'],
  pv_tapeMid: ['Then {A}. {x}', 'Next, {A}. {x}', 'Alongside, {A}. {x}'],
  pv_tapeLast: ['And facing it, {A}. {x}', 'Finally, {A}. {x}', 'And {A}. {x}'],
  pv_sides: ['{x} take on {y}.', 'It\'s {x} against {y}.', 'On one side {x}, on the other {y}.'],
  pv_note: ['News from the garages: {x}', 'One change on the bench: {x}', 'The crews have been busy overnight. {x}', 'Worth knowing before you pick: {x}'],
  pv_match: ['The key for me: {x}', 'How does this go? {x}', 'Here is the engineering question, Jax. {x}'],
  pv_arena: ['The floor today: {x}. And watch for the Sump opening later on.', 'Hazards in play: {x}. Steer clear if you can.', 'On the floor: {x}. Nobody wants to meet those by accident.'],
  pv_pick: ['I like {A} here, Jax. {x}', 'My pick is {A}. {x}', 'I am going with {A}. {x}', 'Put me down for {A}. {x}'],
  pv_pickNone: ['Honestly, Jax, I cannot split them. This is anyone\'s.', 'No pick from me. Too close to call.'],
  pv_bets: ['Predictions lock when the robots roll out. Get yours in now!', 'Last call for your picks. Predictions lock in a few seconds!', 'Markets close at the roll-out. Make your choice!', 'Lock in your picks now!'],
  pv_multi: ['Those three small pods are all {A}, Jax. One robot, three bodies, numbered one to three. It is out when two of the three are out.', 'Do not count the pods as robots: {A} is three pods, one robot. Knock out two pods and it is finished.', '{A} is three pods, one robot. Two pods out, and it is out.'],
  pv_field: ['The field: {x}', 'Here is who we have: {x}', 'Four builds, four plans. {x}'],
  pv_jaxQ: ['Tilly, what\'s the danger here?', 'What are the crews worried about, Tilly?', 'Anything that worries you, Tilly?'],

  /* ---- the pit-crew segment (preview) ---- */
  pv_pitThrow: ['Let\'s get down to pit lane. Kit Varga is with the {K} crew.', 'Down to the garages. Kit, you\'re with {K}?', 'Over to Kit Varga in pit lane.', 'Kit\'s in the {K} garage for us. Kit?'],
  pit_open: ['Thanks, Jax. I\'m with {C}, crew chief on {A}. {CF}, what\'s the plan against {D}?', 'Jax, the garage door is half shut, but {C} has a minute for us. {CF}, how do you approach {D}?', 'I\'m with {C} from {K}. {CF}, what have you told the driver of {A}?', '{C}, last bolts are torqued. What does {A} do out there today?'],
  pit_open2: ['And two garages down, {C} with {A}. Same question, {C}.', 'Quickly to {C} in the {K} garage. Your plan for {A}?', 'Next door, {C} of {K}. What\'s the brief for {A}?'],
  pit_back: ['Back to you, Jax.', 'That\'s the word from the garages, Jax.', 'Busy pit lane. Back up to the booth.'],
  chief_lead: ['Simple. {x}', 'Here is the plan. {x}', 'We have told the driver one thing. {x}', 'Honestly? {x}', 'It is all on the whiteboard. {x}'],
  chief_mem: ['We have studied the last meeting. {x}', 'We watched it back three times. {x}', 'The driver has notes. {x}', 'We remember. {x}'],
  pv_rival: ['These two have history! {x}', 'Rematch! {x}', 'There\'s needle in this one. {x}', 'Remember the last time these two met? {x}'],
  pv_memTilly: ['That is the new driver memory at work, Jax. They learn from every meeting.', 'The driver AIs keep notes now, Jax. Every meeting feeds the next one.', 'Interesting. The memory notes change how the driver approaches the match.'],

  /* ---- intro (Vince) ---- */
  in_open: ['Ladies and gentlemen... welcome to the Robo Arena!', 'Ladies and gentlemen, robots on the floor!'],
  in_go: ['Three minutes on the clock. Let us go to work!', 'Clear the floor. Here we go!'],

  /* ---- post: Vince ---- */
  po_ko: ['Ladies and gentlemen, at {x}, by knockout...', 'At {x}, counted out by the officials...'],
  po_pit: ['Ladies and gentlemen, at {x}, into the Sump...', 'At {x}, the Sump decides it...'],
  po_out: ['Ladies and gentlemen, at {x}, thrown out of the arena...'],
  po_judges: ['Ladies and gentlemen, after three minutes, we go to the judges.', 'Ladies and gentlemen, the full three minutes. We go to the cards.'],
  po_judgesEarly: ['Ladies and gentlemen, the last robots went out together at {x}. We go to the judges.'],
  po_cards: ['The scores: {x}.', 'The judges have it {x}.'],
  po_tieDamage: ['Level on every card! So, by the rules, it goes to damage dealt...', 'The judges cannot split them. The tie-break is damage dealt...'],
  po_tieTotal: ['No majority on the cards... so it goes to the total points...', 'A split on the cards! It comes down to the total points...'],
  po_winner: ['Your winner... {x}!', 'The winner... {x}!', 'Declaring your winner... {x}!'],
  po_winners: ['Your winners... {x}!', 'The winning team... {x}!'],
  po_draw: ['This contest... is declared... a draw!'],

  /* ---- post: the booth + the crew interview ---- */
  po_tilly: ['{A} earned that, Jax. {x}', 'The right result. {x}', 'No arguments from me. {x}', '{x} That is why {A} is still running at the end.'],
  po_tillyJ: ['I had {A} on my sheet as well. {x}', 'Same on my sheet. {x}', 'I actually scored it for {B}, Jax. Close, though. {x}'],
  po_tillyDraw: ['Nothing to separate them, Jax. Both crews will feel hard done by.', 'A draw is the fair answer to that one.'],
  po_jax: ['What a match! {A}, take a bow!', 'Remember that name! {A}!', 'Take a bow, {A}! What a drive!'],
  po_pitThrow: ['Let\'s get the reaction. Kit?', 'Kit, you\'re with the {K} crew.', 'Down to pit lane, Kit.'],
  po_kitW: ['{C}, talk me through it.', '{C}, how does that feel?', 'I\'m with a very happy {K} crew. {C}, what happened out there?', '{C}, where did you get it?'],
  po_kitL: ['Quick word with {C} of {K}. What now?', '{C}, a tough one. What goes back on the bench?', 'And {C}, from the {K} garage. Your thoughts?'],
  po_kitBack: ['Back to you, Jax.', 'That\'s pit lane. Jax?'],
  po_next: ['Coming up next: {x}. Stay with us!', 'Next on the floor: {x}. Don\'t go anywhere!', 'In a few minutes: {x}. Get your picks ready!'],
  po_bye: ['That\'s all from this one. See you in a few minutes.', 'Stay with us. Another match is only minutes away.'],
};

/* ============================== crew talk: from RSIM's structured data to a chief's words ============================== */
// Plan.approach (docs/robo-api.md v2) -> what the chief says. {D} = the opponent(s), {DW} = their weapon.
const APPROACH = {
  hit_and_run: ['In, strike, out, spin back up. Never sit in contact with {D}.', 'Hit and get out. The weapon is only dangerous at full speed.'],
  flank: ['Stay off the front of {D}. Sides and rear, every time.', 'Never go at {D} head-on. Find the side and stay there.'],
  bait: ['Sit tight, let {D} come to us, and make it pay for coming.', 'Patience. Let {D} drive onto us.'],
  grab_and_carry: ['Get a grip on {D} and carry it somewhere nasty.', 'Grab, lift, and walk {D} to the hazards.'],
  push_to_hazard: ['Get underneath {D} and drive it into the hazards.', 'Use the arena. Get under {D} and push.'],
  hammer_down: ['Make {D} stop for half a second. That is all the axe needs.', 'Pin it, then bring the axe down. Over and over.'],
  saw_sides: ['Slide alongside {D} and cut off whatever sticks out.', 'Wheels and panels. Go down the sides of {D} with the saws.'],
  swarm: ['Three pods, three angles. Surround {D} and take the position.', 'Split up, come from everywhere, never let {D} settle.'],
  brawl: ['Get in its face early and stay there.', 'No dancing. Go straight at {D} and keep going.'],
};
const KEYS = {
  respect_weapon: 'Respect that {DW}.', revenge: 'And yes, we owe {D} one.', repeat_win: 'Same as last time. It worked then.',
  stay_off_hazards: 'And keep well clear of the hazards this time.', first_meeting: 'We have never met {D}, so the driver learns fast.',
  go_early: 'Go early, before {D} settles.', spin_up_first: 'Full speed on the weapon before the first contact.',
  get_underneath: 'Wedge down, get underneath.', grab_and_drag: 'Grab it and drag it.', outlast: 'If it goes the distance, we are fresher.',
};
const AVOID = { left: 'Protect the left side.', right: 'Protect the right side.', front: 'Keep the nose out of trouble.', rear: 'Never show it our back.', hazards: 'Stay off the hazards.' };
const APPROACH_LABEL = { hit_and_run: 'Hit and run', flank: 'Flank', bait: 'Bait and counter', grab_and_carry: 'Grab and carry', push_to_hazard: 'Push to the hazards', hammer_down: 'Pin and hammer', saw_sides: 'Saw the sides', swarm: 'Swarm', brawl: 'Brawl' };
// MemoryNote.code -> the chief's version (first person plural). {O} = the opponent, {R} = an archetype label.
const MEMO = {
  lost_part: ['{O} took {n} off us last time. The weak side has moved.', 'We left {n} on the floor against {O}. Not again.'],
  flipped_by: ['{O} flipped us {n} last meeting. Nose down, all match.', 'We spent half the last one upside down against {O}.'],
  pitted_by: ['{O} put us down the Sump last time. Not again.', 'Last time {O} pushed us into the pit. The driver has that on a loop.'],
  koed_by: ['{O} switched us off last time. We have been through that tape all day.', 'Last meeting {O} stopped us dead. We know why now.'],
  beat_before: ['We beat {O} last time, and they will have changed something.', 'We had the better of {O} last time. They will be hungry.'],
  lost_before: ['{O} had the better of us last time. We have studied every second of it.', 'We came off second best against {O} last time. Lessons learned.'],
  arch_trouble: ['{R}s have given us trouble all season. The driver knows it.', 'We struggle against {R}s. So the plan is built around that.'],
  arch_success: ['We like fighting {R}s. The driver is confident.', 'Good record against {R}s. We keep doing what works.'],
  hazard_wary: ['The hazards have cost us before. The driver is giving them space.', 'We have lost too much to the floor. Hazards first, opponent second.'],
};
const n2 = (n, one, many) => (n === 1 ? one : `${numWord(n)} ${many}`);
/** the crew data of a robot for the show: RSIM's pre-match package when the page has it, else what teams.js knows */
export function crewInfo(id, opts = {}, robots = []) {
  const c = crewOf(id, opts), P = opts.pre?.crews?.[id] || {};
  const me = robots.find(r => r.id === id), foes = robots.filter(r => r.team !== me?.team);
  const D = foes.length === 1 ? titleName(foes[0].name) : foes.length === 2 && robots.length === 4 && new Set(robots.map(r => r.team)).size === 2 ? foes.map(r => titleName(r.name)).join(' and ') : 'the other three';
  const focus = P.plan?.focus && robots.find(r => r.id === P.plan.focus);
  const target = focus || (foes.length === 1 ? foes[0] : null);
  const DW = target ? (ARCH[target.archetype]?.w?.[0] || 'weapon') : 'weapons';
  const fill = (s) => s.replace(/\{D\}/g, focus ? titleName(focus.name) : D).replace(/\{DW\}/g, DW);
  const plan = P.plan || {};
  const h = hashStr(id + '|' + (opts.pre?.through ? slotKey(opts.pre.through) : '') + '|' + (plan.approach || ''));
  const appr = APPROACH[plan.approach];
  let planTxt = appr ? fill(appr[h % appr.length]) : '';
  const keyTxt = (plan.keys || []).map(k => KEYS[k]).filter(Boolean).map(fill)[0] || '';
  const avTxt = (plan.avoid || []).map(a => AVOID[a]).filter(Boolean)[0] || '';
  if (!planTxt && plan.text && !RESULT_WORDS.test(plan.text)) planTxt = /[.!?]$/.test(plan.text) ? plan.text : plan.text + '.';
  if (!planTxt) { const me2 = me && ARCH[me.archetype]; planTxt = me2 ? `We want ${me2.wants}.` : 'Drive well and stay out of trouble.'; }
  const extra = [keyTxt, avTxt].filter(Boolean);
  const memNotes = (opts.pre?.memory?.[id] || []).filter(m => m && (m.code || m.text));
  const memory = memNotes.slice(0, 2).map((m, i) => {
    const t = MEMO[m.code];
    const O = m.opp ? titleName(robots.find(r => r.id === m.opp)?.name || getRobot(m.opp)?.name || m.opp) : 'them';
    const R = m.arch ? (ARCH[m.arch]?.label || m.arch) : 'robot';
    const nn = m.code === 'lost_part' ? n2(m.n || 1, 'a part', 'parts') : m.code === 'flipped_by' ? n2(m.n || 1, 'once', 'times') : '';
    const s = t ? t[(h + i) % t.length].replace(/\{O\}/g, O).replace(/\{R\}/g, R).replace(/\{n\}/g, nn) : String(m.text || '');
    return RESULT_WORDS.test(s) ? '' : s.charAt(0).toUpperCase() + s.slice(1);
  }).filter(Boolean);
  const F = opts.pre?.form?.[id] || null;
  const chief = c.chief || ROBO_VOICES[chiefKey(id)]?.name || 'the crew chief';
  return { id, crew: c.name, chief, chiefFirst: /^the /i.test(chief) ? chief : chief.replace(/\s*"[^"]*"/, '').split(/\s+/)[0], approach: plan.approach || null, approachLabel: APPROACH_LABEL[plan.approach] || null,
    plan: planTxt, extra, keys: plan.keys || [], memory, memCodes: memNotes.map(m => m.code), form: F, hasData: !!opts.pre?.crews?.[id] };
}
/** rivalry hype text from RSIM's Rivalry (null if no real history); past results only, no result words */
function rivalryText(rv, nm) {
  if (!rv || !(rv.meetings >= 2)) return null;
  const A = nm(rv.a), B = nm(rv.b), aw = rv.aWins || 0, bw = rv.bWins || 0;
  let s = `${A} and ${B}, meeting number ${numWord(rv.meetings + 1)}.`;
  s += aw === bw ? ` The series is level at ${numWord(aw)} each.` : ` ${aw > bw ? A : B} leads the series ${numWord(Math.max(aw, bw))} to ${numWord(Math.min(aw, bw))}.`;
  if (rv.streak?.n >= 2) s += ` ${nm(rv.streak.who)} has taken the last ${numWord(rv.streak.n)}.`;
  if (rv.finals >= 1 && !(rv.streak?.n >= 2)) s += ` They have met in ${rv.finals === 1 ? 'a Championship' : numWord(rv.finals) + ' Championships'} as well.`;
  return RESULT_WORDS.test(s) ? null : s;
}

/* ============================== inputs ============================== */
/** normalise a MatchData or a pre-match object into what the show talks about (never the result in pre-match parts) */
function showInfo(md) {
  const ids = (md.robots || []).map(r => (typeof r === 'string' ? r : r.id));
  const mode = md.mode || (ids.length === 2 ? '1v1' : '2v2');
  const robots = (md.robots || []).map((r, i) => {
    const R = typeof r === 'string' ? null : r, ro = getRobot(R?.id || r) || {};
    const team = typeof R?.team === 'number' ? R.team : mode === '2v2' ? (i < 2 ? 0 : 1) : i;
    return { id: R?.id || r, name: R?.name || ro.name || String(r).toUpperCase(), nickname: R?.nickname || ro.nickname || '', archetype: R?.archetype || ro.archetype, mass: R?.mass ?? null, units: Array.isArray(R?.units) ? R.units.length : (+R?.units || ro.build?.units || 1), invertible: R?.invertible ?? ro.build?.invertible ?? false, srimech: R?.srimech ?? (ro.build?.weapons || []).some(w => w.type === 'srimech'), lore: R?.lore || ro.lore || '', personality: R?.personality || ro.personality || '', build: ro.build || null, team };
  });
  const arena = typeof md.arena === 'object' && md.arena ? md.arena : ARENAS[md.arena] || null;
  return { mode, robots, arena, full: Array.isArray(md.events) && !!md.result };
}
const up = (x) => String(x).charAt(0).toUpperCase() + String(x).slice(1);
const firstSentence = (s) => { const m = /^(.+?[.!?])(\s|$)/.exec(String(s || '').trim()); return m ? m[1] : String(s || ''); };
/** the tale-of-the-tape line for one robot (spec + record) */
function tapeOf(r, opts, i = 0, sayMass = true) {
  const a = ARCH[r.archetype]?.label || 'robot', crew = crewOf(r.id, opts).name;
  const w = (r.build?.weapons || [])[0] || {};
  let spec = '';
  if (w.rpm && ['drum', 'disc', 'bar', 'shell'].includes(w.type) && !/rpm/i.test(r.lore)) spec = [`, with a ${w.rpm} RPM ${w.type}`, `; its ${w.type} spins at ${w.rpm} RPM`, `. ${w.rpm} RPM on the ${w.type}`, `, running its ${w.type} at ${w.rpm} RPM`][i % 4];
  else if (w.type === 'flipper' && w.gas) spec = `, ${numWord(w.gas)} shots of gas in the flipper`;
  else if (w.type === 'hammer' && w.length) spec = `, swinging a ${String(w.length).replace(/0+$/, '')} metre axe`;
  const kg = r.mass && sayMass ? numWord(Math.round(r.mass)) : null;
  const rec = opts.records?.[r.id];
  const rw = numWord(rec?.w ?? 0), rl = numWord(rec?.l ?? 0);
  const recTxt = rec ? [` ${up(rw)} and ${rl} today.`, ` Its record today: ${rw} and ${rl}.`, ` ${up(rw)} up, ${rl} down so far today.`][i % 3] : '';
  const body = !kg ? [`A ${a} from ${crew}${spec}.`, `The ${crew} ${a}${spec}.`, `${crew} built this ${a}${spec}.`, `${up(a)} by ${crew}${spec}.`][i % 4] : [`${up(kg)} kilos, a ${a} from ${crew}${spec}.`, `A ${a} from ${crew}, weighing in at ${kg} kilos${spec}.`, `The ${crew} ${a}, tipping the scales at ${kg} kilos${spec}.`, `A ${kg} kilo ${a}, built by ${crew}${spec}.`][i % 4];
  return `${body} ${firstSentence(r.lore)}${recTxt}`.replace(/\s+/g, ' ').trim();
}
const clkCap = (t) => { t = Math.max(0, +t || 0); return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); };

/* ============================== the show script ============================== */
export function buildRoboShowScript(md, slot, opts = {}) {
  const info = showInfo(md), { mode, robots, arena } = info;
  const rand = mkRng(hashStr(`${md.seed ?? robots.map(r => r.id).join(',')}|${slotKey(slot)}|robo-show`));
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const nm = (id) => titleName(robots.find(r => r.id === id)?.name || getRobot(id)?.name || id);
  const writer = makeWriter({ rand, names: robots.flatMap(r => [titleName(r.name), r.name, r.nickname]), banks: SB });
  const cast = makeCaster({ rand, writer, Iat: () => 0.35 });
  const prefix = `${md.seed ?? 'pre'}:${slotKey(slot)}`;
  const out = [];
  const kindOf = (sp) => (sp === 'jax' ? 'call' : 'analysis');

  /* ---- preview: -75 .. -15 (bets open) ---- */
  {
    const P0 = PT.preview, HIp = PT.intro - 0.4;
    let at = P0 + 1.2;
    const say = (bank, s, speaker, o = {}) => {
      if (at > HIp - 2) return null;
      const L = cast.place(cast.add(at, speaker, bank, s, o.pri ?? 3, o.base ?? 0.45, o.kind || kindOf(speaker), { slack: o.slack ?? 3, hi: o.hi ?? HIp, phase: 'preview', grace: 6, text: o.text, extra: o.extra, maxDur: o.maxDur }));
      if (L) at = L.e + (o.gap ?? 0.7); return L;
    };
    const dur = (text, sp) => estimateDur(text, sp, 0.4) + 0.6;
    // the bets warning is booked first (always on air), everything else fits around it
    { const keep = at; at = HIp - 4.4; say('pv_bets', {}, 'jax', { pri: 5, slack: 0.4, base: 0.6, hi: HIp }); at = keep; }
    const champ = !!(opts.championship || slot?.championship);
    say('pv_open', { x: arena?.name ? titleName(arena.name) : 'the arena' }, 'jax', { base: 0.6 });
    say(champ ? 'pv_champ' : mode === '2v2' ? 'pv_mode2' : mode === 'ffa4' ? 'pv_modeF' : 'pv_mode1', {}, 'jax', { base: 0.55 });

    // which garages Kit visits: robots with memory notes first (strongest story), then the favourite; 1v1 both when there is time
    const crews = robots.map(r => crewInfo(r.id, opts, robots));
    const odds = opts.odds?.win || {};
    const pitOrder = crews.slice().sort((a, b) => (b.memory.length - a.memory.length) || ((odds[b.id] || 0) - (odds[a.id] || 0)) || (robots.findIndex(r => r.id === a.id) - robots.findIndex(r => r.id === b.id)));
    const rv = rivalryText(opts.pre?.rivalry, nm);
    const pitNeed = (c, first) => dur('Thanks, Jax. I\'m with ' + c.chief + ', crew chief on the robot. What\'s the plan against them?', 'kit') + dur('It is all on the whiteboard. ' + [c.plan, ...c.extra.slice(0, c.memory.length ? 0 : 1)].join(' '), chiefKey(c.id)) + (c.memory.length ? dur('We have been studying the last meeting. ' + c.memory[0], chiefKey(c.id)) : 0) + (first ? dur('Let\'s get down to pit lane. Kit Varga is with the crew.', 'jax') : 0);
    const reserve = pitNeed(pitOrder[0], true) + (rv ? 6 : 0) + 5.5;
    // the tale of the tape: one line per robot (2v2 grouped by side); the time left after the pit segment is shared out
    const order = mode === '2v2' ? [...robots].sort((a, b) => a.team - b.team) : robots;
    if (mode === '2v2' && order.length < 4) say('pv_sides', { x: order.slice(0, 2).map(r => nm(r.id)).join(' and '), y: order.slice(2).map(r => nm(r.id)).join(' and ') }, 'jax', { pri: 3 });
    const notes = order.filter(r => noteOf(opts, r.id)).length;
    // four robots: one line for the whole field when the per-robot tape would squeeze out the pit lane (the card shows the tape)
    const multi = order.filter(r => r.units > 1);
    const fieldTxt = order.map(r => `${nm(r.id)}, the ${(ARCH[r.archetype]?.label || 'robot').replace(/^(horizontal |vertical )?/, '')}`).join('; ').replace(/; ([^;]+)$/, '; and $1') + '.';
    const tapeAll = order.length >= 4 && (HIp - 6 - at - reserve - (multi.length ? 8 : 0)) < order.length * 5.2;
    if (tapeAll) { say('pv_field', { x: fieldTxt }, 'tilly', { pri: 4, gap: 0.5 }); for (const r of multi) say('pv_multi', { A: nm(r.id) }, 'tilly', { pri: 4, gap: 0.5, maxDur: Math.max(4.2, HIp - 4.9 - at - pitNeed({ ...pitOrder[0], memory: [] }, true) - 0.6) }); }
    if (!tapeAll) order.forEach((r, i) => {
      const left = order.length - i, budget = (HIp - 6 - at - reserve - (notes ? 5 : 0)) / left - 1.3;
      const mass = i === 0; // one weight class: say the weight once
      const full = tapeOf(r, opts, i + (hashStr(String(md.seed)) % 4), mass), short = full.split('. ').slice(0, 1).join('. ') + '.';
      const minimal = `A ${ARCH[r.archetype]?.label || 'robot'} from ${crewOf(r.id, opts).name}.`;
      const x = [full, short, minimal].find(v => dur(v, 'tilly') <= budget) || minimal;
      say(i === 0 ? 'pv_tape1' : i === order.length - 1 ? 'pv_tapeLast' : 'pv_tapeMid', { A: nm(r.id), x }, 'tilly', { pri: 4, slack: 2, gap: 0.5 });
      if (r.units > 1) say('pv_multi', { A: nm(r.id) }, 'tilly', { pri: 4, gap: 0.5 });
      const note = noteOf(opts, r.id);
      if (note && at < HIp - 6 - reserve - 3 * (left - 1)) say('pv_note', { x: /[.!?]$/.test(note) ? note : note + '.' }, 'tilly', { pri: 3, gap: 0.5 });
    });

    // rivalry hype (RSIM's hottest pair, real history only)
    const rvShort = rv && rv.split('. ').slice(0, 2).join('. ').replace(/([^.!?])$/, '$1.'), rvOne = rv && rv.split('. ')[0] + '.';
    const rvx = rv && [rv, rvShort, rvOne].find(x => at + dur('There is needle in this one. ' + x, 'jax') + pitNeed(pitOrder[0], true) <= HIp - 4.9) || null;
    const rvGfx = () => { const R = opts.pre.rivalry; return { card: 'rivalry', a: R.a, b: R.b, meetings: R.meetings, aWins: R.aWins || 0, bWins: R.bWins || 0, draws: R.draws || 0, streak: R.streak || null, finals: R.finals || 0, last: R.last || null }; };
    let rvSaid = !!(rvx && say('pv_rival', { x: rvx }, 'jax', { pri: 3, base: 0.6, extra: { gfx: rvGfx() } }));
    // pit lane: Kit with the crew chief(s): the plan (RSIM Plan codes), what the driver remembers
    let visited = 0;
    for (let c of pitOrder) {
      const first = visited === 0;
      if (c.memory.length && at + pitNeed(c, first) > HIp - 4.9 - (first ? 0 : 4)) c = { ...c, memory: [] }; // no room for the memory story: the plan only
      if (at + pitNeed(c, first) > HIp - 4.9 - (first ? 0 : 4)) break;
      if (!first && mode !== '1v1' && !c.memory.length) break; // doubles / four-way: a second garage only with a story
      const r = robots.find(x => x.id === c.id);
      const gfx = { card: 'pit', robot: c.id, crew: c.crew, chief: c.chief, approach: c.approachLabel, plan: [c.plan, ...c.extra].join(' '), keys: c.keys, memory: c.memory, form: c.form || null };
      const S = { K: c.crew, C: c.chief, CF: c.chiefFirst, A: nm(c.id), D: robots.filter(x => x.team !== r.team).length === 1 ? nm(robots.find(x => x.team !== r.team).id) : mode === '2v2' ? 'the other pair' : 'the other three' };
      if (first && !say('pv_pitThrow', S, 'jax', { pri: 3, extra: { gfx } })) break;
      if (!say(first ? 'pit_open' : 'pit_open2', S, 'kit', { pri: 3, extra: { gfx } })) break;
      const ch = writer.choose('chief_lead', { x: [c.plan, ...c.extra.slice(0, c.memory.length ? 0 : 1)].join(' ') }, {});
      if (ch && say('chief_lead', {}, chiefKey(c.id), { pri: 3, text: ch.text, extra: { gfx }, gap: 0.5 })) writer.used.add(ch.key);
      if (c.memory.length) { const cm = writer.choose('chief_mem', { x: c.memory[0] }, {}); if (cm && say('chief_mem', {}, chiefKey(c.id), { pri: 3, text: cm.text, extra: { gfx }, gap: 0.6 })) writer.used.add(cm.key); }
      visited++;
    }
    if (rv && !rvSaid) { const x = [rvShort, rvOne].find(v => at + dur('Rematch! ' + v, 'jax') <= HIp - 4.6); if (x) rvSaid = !!say('pv_rival', { x }, 'jax', { pri: 3, base: 0.6, maxDur: HIp - 4.6 - at, extra: { gfx: rvGfx() } }); }
    if (visited && at < HIp - 12) say('pit_back', {}, 'kit', { pri: 1, gap: 0.6 });
    if (visited && crews.some(c => c.memory.length) && at < HIp - 13) say('pv_memTilly', {}, 'tilly', { pri: 1 });

    // the matchup, the floor, the pick, the bets warning
    if (robots.length >= 2 && at < HIp - 5.3 - 11 - (mode === 'ffa4' ? 3 : 0)) {
      const [a, b] = mode === '2v2' ? [robots.find(r => r.team === 0), robots.find(r => r.team === 1)] : [robots[0], robots[1]];
      if (mode === 'ffa4') say('pv_jaxQ', {}, 'jax', { pri: 2 });
      say('pv_match', { x: matchupLine(a, b) }, 'tilly', { pri: 2 });
    }
    const hz = [...new Set((arena?.hazards || []).filter(h => h.kind !== 'pit').map(h => titleName(String(h.name || h.kind).replace(/^THE\s+/i, 'the '))))];
    if (hz.length && at < HIp - 5.3 - 8.5) say('pv_arena', { x: hz.length > 1 ? hz.slice(0, -1).join(', ') + ' and ' + hz[hz.length - 1] : hz[0] }, 'jax', { pri: 2 });
    if (at < HIp - 5.3 - 6) {
      const fav = Object.keys(odds).length ? Object.entries(odds).sort((x, y) => y[1] - x[1])[0] : null;
      if (fav && fav[1] >= 0.3 + (mode === 'ffa4' ? 0 : 0.12)) {
        const r = robots.find(x => x.id === fav[0]);
        if (at < HIp - 5.3 - 9.5) say('pv_pick', { A: nm(fav[0]), x: r ? `It wants ${ARCH[r.archetype]?.wants || 'an opening'}, and I think it gets it.` : '' }, 'tilly', { pri: 2 });
      } else say('pv_pickNone', {}, 'tilly', { pri: 1 });
    }
  }

  /* ---- intro: -15 .. 0: Vince rolls them out (lower thirds), bets locked ---- */
  {
    const I0 = PT.intro + 0.4, HIi = -0.3;
    const lines = [];
    const hype = (r, long) => {
      const crew = crewOf(r.id, opts).name, nick = r.nickname ? r.nickname.toUpperCase() : '', name = r.name.toUpperCase();
      const cap = long ? `From ${crew}... ${nick ? nick + '... ' : ''}${name}!` : `${nick ? nick + '... ' : ''}${name}!`;
      return { cap, say: shapeSpeech(cap.replace(/\.\.\./g, ','), 0.7, 'announce', 'vince'), lower: { id: r.id, name: r.name, nickname: r.nickname, crew, record: opts.records?.[r.id] || null } };
    };
    const order = mode === '2v2' ? [...robots].sort((a, b) => a.team - b.team) : robots;
    const total = (long, open) => (open ? estimateDur(SB.in_open[1], 'vince', 0.6) + 0.5 : 0) + order.reduce((s, r) => s + estimateDur(hype(r, long).say, 'vince', 0.7) + 0.45, 0);
    const room = HIi - I0;
    const long = total(true, false) <= room - 2.5, open = total(long, true) <= room;
    let at = I0;
    if (open) { const tx = pick(SB.in_open); const d = estimateDur(tx, 'vince', 0.6); lines.push({ s: at, d, text: tx, say: shapeSpeech(tx, 0.6, 'announce', 'vince'), lower: null }); at += d + 0.5; }
    for (const r of order) { const h = hype(r, long); const d = estimateDur(h.say, 'vince', 0.7); if (at + d > HIi) break; lines.push({ s: at, d, text: h.cap, say: h.say, lower: h.lower }); at += d + 0.45; }
    const go = pick(SB.in_go), dg = estimateDur(go, 'vince', 0.7);
    if (at + dg <= HIi) lines.push({ s: at, d: dg, text: go, say: shapeSpeech(go, 0.7, 'announce', 'vince'), lower: null });
    lines.forEach((L, i) => out.push({ id: `${prefix}:in:${i}`, speaker: 'vince', text: L.text, say: L.say, t: +L.s.toFixed(2), pt: +L.s.toFixed(2), dur: +L.d.toFixed(2), priority: 5, intensity: 0.7, kind: 'announce', phase: 'intro', round: 1, grace: 2.5, lower: L.lower }));
  }

  /* ---- post: 180 .. 225: Vince announces (the reveal), Tilly's read, the crew interview, what is next ---- */
  if (info.full) {
    for (const tx of opts.avoid || []) writer.keep(tx, -999); // the match talk already said: never again
    const R = md.result, w = R.winners || [], judged = R.method === 'JUDGES' || R.method === 'DRAW';
    let at = PT.post + (judged && R.time >= MATCH_SECS - 1 ? JUDGES_GAP : judged ? 2.2 : 1.2);
    const vince = (text, o = {}) => { const sayT = shapeSpeech(text.replace(/\.\.\./g, ',').replace(/(\d+):(\d\d)/g, (m, a, b) => `${numWord(+a)} ${+b < 10 ? 'oh ' + numWord(+b) : numWord(+b)}`), 0.6, 'announce', 'vince'); const d = estimateDur(sayT, 'vince', 0.6); out.push({ id: `${prefix}:po:v${out.length}`, speaker: 'vince', text, say: sayT, t: MATCH_SECS, pt: +at.toFixed(2), dur: +d.toFixed(2), priority: 6, intensity: 0.6, kind: 'announce', phase: 'post', round: 1, grace: 8, ...o }); at += d + 0.5; };
    const vpick = (bank, x) => writer.fill(pick(SB[bank]), { x });
    if (R.method === 'KO') vince(vpick('po_ko', clkCap(R.time)));
    else if (R.method === 'PIT') vince(vpick('po_pit', clkCap(R.time)));
    else if (R.method === 'OUT') vince(vpick('po_out', clkCap(R.time)));
    else {
      vince(R.time < MATCH_SECS - 1 ? vpick('po_judgesEarly', clkCap(R.time)) : pick(SB.po_judges));
      // the cards, as numbers only (no names), as real announcers do
      const cards = (R.judges || []).map(j => Object.values(j.scores || {}).map(s => Math.round(s.total ?? 0)).sort((a, b) => b - a).slice(0, 2).join('-')).filter(Boolean);
      if (cards.length) vince(vpick('po_cards', cards.join(', ')));
      // no majority of judges (e.g. three level 5-5 cards): the sim breaks the tie on total points, then on damage dealt.
      const J = R.judges || [], votes = {};
      for (const j of J) if (j.pick) votes[j.pick] = (votes[j.pick] || 0) + 1;
      if (w.length && J.length && !Object.values(votes).some(v => v >= 2)) {
        const tot = {}; for (const j of J) for (const [id, sc] of Object.entries(j.scores || {})) tot[id] = (tot[id] || 0) + (sc.total || 0);
        const vals = Object.values(tot), top = Math.max(...vals);
        vince(pick(SB[vals.filter(v => v === top).length > 1 ? 'po_tieDamage' : 'po_tieTotal']));
      }
    }
    const names = w.map(id => (robots.find(r => r.id === id)?.name || id).toUpperCase());
    if (!w.length) vince(pick(SB.po_draw), { tag: 'reveal' });
    else vince(vpick(names.length > 1 ? 'po_winners' : 'po_winner', names.length > 1 ? names.join(' and ') : names[0]), { tag: 'reveal' });

    const HIo = PT.end - 0.6;
    let t2 = at + 0.2;
    const left = () => HIo - t2;
    const sayP = (bank, s, speaker, pri = 3, o = {}) => { if (t2 > HIo - 2) return null; const L = cast.place(cast.add(t2, speaker, bank, s, pri, o.base ?? 0.55, o.kind || kindOf(speaker), { slack: 2, hi: HIo, phase: 'post', grace: 4, text: o.text, extra: o.extra })); if (L) t2 = L.e + (o.gap ?? 0.5); return L; };
    const D = (text, sp) => estimateDur(text, sp, 0.55) + 0.5;
    const post = opts.post || null;
    if (w.length) {
      const W = w[0], dmg = R.damage || {}, losers = robots.filter(r => !w.includes(r.id)).map(r => r.id);
      const why = postWhy(md, W);
      // 1) Tilly's read
      if (judged) {
        const top = Object.entries(dmg).filter(([id]) => robots.some(r => r.id === id)).sort((a, b) => b[1].dealt - a[1].dealt)[0]?.[0];
        const agree = !top || w.includes(top);
        const filt = (tx) => (agree ? !/scored it for/.test(tx) : /scored it for/.test(tx));
        const ch = writer.choose('po_tillyJ', { A: nm(W), B: top ? nm(top) : '', x: why }, { filter: filt });
        if (ch) sayP('po_tillyJ', {}, 'tilly', 3, { text: ch.text });
      } else sayP('po_tilly', { A: nm(W), x: why }, 'tilly');
      // 2) the crew interview: the winning chief (and, with time, a losing chief)
      const wc = crewInfo(W, opts, robots), wq = chiefWinLine(md, W, post, wc, nm, hashStr(prefix + 'w'));
      const lid = losers.length ? losers.slice().sort((a, b) => ((dmg[b]?.taken || 0) - (dmg[a]?.taken || 0)))[0] : null;
      const lc = lid ? crewInfo(lid, opts, robots) : null, lq = lid ? chiefLoseLine(md, lid, post, lc, nm, hashStr(prefix + 'l')) : null;
      const needW = D('Kit, you\'re with the crew.', 'jax') + D(`${wc.chief}, what happened out there today?`, 'kit') + D(wq, chiefKey(W));
      if (left() >= needW + 4) {
        const gw = { card: 'interview', robot: W, crew: wc.crew, chief: wc.chief, won: true, mood: post?.crew?.[W]?.mood || 'elated', quote: wq };
        sayP('po_pitThrow', { K: wc.crew }, 'jax', 3, { extra: { gfx: gw }, gap: 0.4 });
        if (sayP('po_kitW', { C: wc.chief, K: wc.crew }, 'kit', 3, { extra: { gfx: gw }, gap: 0.4 })) sayP('chief', {}, chiefKey(W), 3, { text: wq, extra: { gfx: gw }, base: 0.6, gap: 0.6 });
        if (lc && left() >= D(`${lc.chief}, a tough one. What goes back on the bench?`, 'kit') + D(lq, chiefKey(lid)) + 3.5) {
          const gl = { card: 'interview', robot: lid, crew: lc.crew, chief: lc.chief, won: false, mood: post?.crew?.[lid]?.mood || 'frustrated', quote: lq };
          if (sayP('po_kitL', { C: lc.chief, K: lc.crew }, 'kit', 2, { extra: { gfx: gl }, gap: 0.4 })) sayP('chief', {}, chiefKey(lid), 2, { text: lq, extra: { gfx: gl }, base: 0.4, gap: 0.6 });
        }
      } else sayP('po_jax', { A: nm(W) }, 'jax', 2);
    } else sayP('po_tillyDraw', {}, 'tilly', 3);
    const nx = opts.next?.robots;
    if (nx?.length) sayP('po_next', { x: nx.map(id => titleName(getRobot(typeof id === 'string' ? id : id.id)?.name || id)).join(nx.length === 2 ? ' against ' : ', ') }, 'jax', 2);
    else sayP('po_bye', {}, 'jax', 0);
  }

  const cl = cast.lines(prefix + ':sh');
  return [...cl, ...out].sort((a, b) => a.pt - b.pt);
}
/** Tilly's one-sentence reason after the result (data only: how it ended, damage, parts) */
function postWhy(md, W) {
  const R = md.result, d = R.damage?.[W] || {}, st = R.stats || {};
  const sev = (md.events || []).filter(e => e.type === 'sever' && e.by === W).length;
  const flips = (md.events || []).filter(e => e.type === 'flip' && e.by === W).length;
  if (R.method === 'PIT' || R.method === 'OUT') return 'It used the arena, and the arena did the rest.';
  if (sev >= 3) return `It took ${numWord(sev)} parts off along the way.`;
  if (flips >= 4) return `${titleName(numWord(flips))} flips. The other side never settled.`;
  if (d.dealt && d.taken != null && d.dealt > 2 * d.taken) return `It dealt ${numWord(Math.round(d.dealt))} damage and took ${numWord(Math.round(d.taken))}.`;
  if (st.hazardHits >= 8) return 'The hazards were busy, and it kept out of them.';
  return 'It stayed composed when it mattered.';
}
const pickH = (arr, h) => arr[h % arr.length];
/** the winning chief's answer: the verdict (RSIM post.crew) or the method, the turning point, the memory, a credit */
function chiefWinLine(md, W, post, c, nm, h) {
  const R = md.result, v = post?.crew?.[W]?.verdict;
  const mem = (post?.memoryUsed || []).find(m => m.robot === W && m.worked !== false);
  const lead = v === 'memory_paid_off' || mem ? pickH(['All that studying of the last meeting? Worth every minute.', 'The driver remembered the last meeting, and it paid off.'], h)
    : v === 'won_ugly' ? pickH(['Not pretty. We will take it.', 'Ugly, but the points count the same.'], h)
      : v === 'plan_worked' ? pickH(['That is exactly what we drew on the whiteboard this morning.', 'The plan, start to finish.'], h)
        : R.method === 'KO' ? pickH(['We wanted it finished early, and it was.', 'Switched it off. That is the dream.'], h)
          : R.method === 'PIT' ? pickH(['The arena did half the work, and we drove it there.', 'Into the Sump! We practised that all week.'], h)
            : R.method === 'OUT' ? pickH(['Over the kerb! We practised that all week.', 'Thrown out of the arena. Beautiful.'], h)
              : pickH(['That was nervy. Three minutes of hard driving.', 'I could not breathe while Vince read the cards.'], h);
  const sev = (md.events || []).filter(e => e.type === 'sever' && e.by === W).length;
  const tp = post?.turningPoint && post.turningPoint.robot !== W && post.turningPoint.kind === 'sever' ? 'Once that part came off, we knew.' : null;
  const key = tp || (sev >= 2 ? `${titleName(numWord(sev))} parts off them. The weapon was perfect.` : (md.events || []).some(e => e.type === 'flip' && e.by === W) ? 'Every time we got underneath, it went over.' : null);
  const credit = pickH(['Credit to the whole garage.', 'The driver did exactly what we asked.', 'Now we fix what broke, and go again.'], h >>> 3);
  return [lead, key, credit].filter(Boolean).slice(0, 3).join(' ');
}
/** the losing chief's short answer: the verdict or how it ended, and what goes back on the bench */
function chiefLoseLine(md, id, post, c, nm, h) {
  const R = md.result, v = post?.crew?.[id]?.verdict;
  const ev = md.events || [];
  const lostWheels = ev.filter(e => e.type === 'sever' && e.robot === id && /wheel|track/.test(e.pid || '')).length;
  const pitted = ev.some(e => (e.type === 'pit' || e.type === 'out') && e.robot === id);
  const koed = ev.some(e => e.type === 'ko' && e.robot === id);
  const lead = v === 'bad_day' ? 'One of those days. Nothing went right.' : v === 'outgunned' ? 'They were better today. Simple as that.'
    : v === 'hazard_again' ? 'The hazards caught us again. That is driving, not the build.' : v === 'robbed_judges' ? 'I thought we did enough. The judges did not.'
      : v === 'gave_it_all' ? 'We gave it everything. Proud of the garage.' : pitted ? 'We got too close to the edge. That is on us.'
        : koed ? 'It stopped moving, and we need to know why before the next fight.' : R.method === 'JUDGES' ? 'We needed more aggression. The judges told us so.' : 'Not our day.';
  const fix = lostWheels ? 'Tougher wheel guards go on tonight.' : ev.some(e => e.type === 'flip' && e.robot === id) ? 'We need to stay on our wheels.' : pickH(['The driver has made notes. Next time will be different.', 'We will remember this one.'], h);
  return `${lead} ${fix}`;
}

/* ============================== the live object ============================== */
export function createRoboShow(o = {}) {
  let clock = null, script = [], pending = null, revealLine = null, revealed = false, plan = null, loadedFull = false, gfxSegs = [];
  const sfx = o.sfx || null;
  const muted = () => { try { return typeof o.mute === 'function' ? !!o.mute() : sfx?.isMuted ? !!sfx.isMuted() : false; } catch (e) { return false; } };
  // captions always name the Robo booth (the profile's metadata; Vince keeps the announcer slot)
  const onCaption = o.onCaption ? (c) => o.onCaption(c ? { ...c, ...roboSpeakerInfo(c.line?.speaker || c.speaker), gfx: c.line?.gfx || c.gfx } : null) : undefined;
  const voice = o.voice && typeof o.voice.tick === 'function' ? o.voice
    : createVoice({ getClock: () => clock, mute: muted, volume: o.volume, speakers: ROBO_VOICES, onCaption, onLowerThird: o.onLowerThird, onLine: o.onLine, audioContext: o.audioContext, prefer: o.prefer });
  /** gfx segments: consecutive lines with the same card + robot form one segment, held 1.5 s after its last line */
  function segs(s) {
    const out = []; let cur = null;
    for (const l of s) {
      if (!l.gfx) continue;
      const k = l.gfx.card + ':' + (l.gfx.robot || l.gfx.a || '');
      if (cur && cur.k === k && l.pt - cur.to < 6) { cur.to = l.pt + l.dur; continue; }
      cur = { k, from: l.pt, to: l.pt + l.dur, gfx: l.gfx }; out.push(cur);
    }
    for (let i = 0; i < out.length; i++) out[i].to = Math.min(out[i].to + 1.5, out[i + 1] ? out[i + 1].from : Infinity);
    return out;
  }
  function apply(s) { script = s; gfxSegs = segs(s); revealLine = s.find(l => l.tag === 'reveal') || null; voice.load(s, clock ?? undefined, { hd: false }); }
  const api = {
    /** pre-match (preview/intro talk) or full MatchData (+ match, replay, post). Returns the script. */
    load(md, slot, opts = {}) {
      const full = Array.isArray(md?.events) && !!md?.result;
      const s = full ? buildRoboSlot(md, slot, opts) : buildRoboShowScript(md, slot, opts);
      const first = s.find(l => l.pt >= 0); if (first && s.some(l => l.lower)) first.lower = null;
      plan = full ? replayPlan(md) : null;
      if (full) { loadedFull = true; revealed = clock != null && revealLine && clock > (s.find(l => l.tag === 'reveal')?.pt ?? Infinity); sfx?.load?.(md); }
      if (voice.speaking && clock != null) pending = s; else apply(s);
      if (pending) { script = s; gfxSegs = segs(s); revealLine = s.find(l => l.tag === 'reveal') || null; }
      return s;
    },
    /** call every frame with the slot's programme clock (seconds since the match start; negative before it) */
    at(t, viewT) {
      clock = t;
      if (pending && !voice.speaking) { const p = pending; pending = null; apply(p); }
      voice.tick();
      if (sfx?.at) sfx.at(viewT ?? t, t);
      if (revealLine && !revealed && t >= revealLine.pt) { revealed = true; try { o.onReveal?.(revealLine); } catch (e) { console.error('[robo-show] onReveal', e); } }
    },
    /** the broadcast card for programme time t (pit-crew segment, rivalry, crew interview) or null */
    gfxAt(t) { const g = gfxSegs.find(x => t >= x.from - 0.2 && t < x.to); return g ? g.gfx : null; },
    stop() { voice.stop(); try { sfx?.stop?.(); } catch (e) {} clock = null; pending = null; },
    get clock() { return clock; },
    get script() { return script; },
    get revealAt() { return revealLine ? revealLine.pt : null; },
    get revealed() { return revealed; },
    get replay() { return plan; },
    get loaded() { return loadedFull; },
    voice, sfx,
  };
  return api;
}
