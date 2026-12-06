// AI SPORTS TENNIS commentary: a deterministic script for one slot (preview, walkout, the match, the highlights, the post).
//
//   buildTennisScript(md, opts) -> [Line]   (pure, Node-safe; same md + opts = the same words for every viewer)
//   replayPlan(md) -> { start, end, clips: [{ i, from, to, rate, wallFrom, wallTo, pass }] }  (early end: highlights)
//   TENNIS_CAST, PT, MATCH_SECS
//
// The booth: HAL BRENNAN (play-by-play: a warm, unhurried veteran caller; quiet during rallies, lifts on the big ones) and
// TESSA QUILL (analyst: a former agent-coach who reads the players' live feeds and the numbers), the CHAIR UMPIRE (the
// score after every point) and VINCE VALENTINE (the AI Sports announcer: the walkout, the result and the trophy).
// Voices: the site's voice player (js/audio/voice.js) has three voice slots: Hal speaks on 'rex', Tessa on 'nina', the
// umpire and Vince on 'vince'. Each line carries `who` (the caption name, TENNIS_CAST) and `speaker` (the voice slot).
//
// Rules: no commentary phrase is ever used twice in a match (the umpire's score calls are official calls, exempt); the
// commentators never name the match winner, and nobody says "wins the match"/"champion" before Vince's result line
// (tag: 'reveal'); talk sits in the gaps between points (only a rare word during a very long rally).
//
// Programme clock (pt, seconds since the match start): preview -210..-30, walkout -30..0, match 0..1080, post 1080..1230.
// opts: { day, k, round ('R16'|'QF'|'SF'|'F'), seeds: { id: n }, odds: { win: { id: p } }, form: { id: text },
//         next: { players: [a, b], round } , names: { id: { name, nickname, origin, style, styleLabel, hand, tagline } } }
//
// v2 (opts.sched === 2, from day 2: js/tennis/channel/schedule.js): PT2 = backstage -210..-120 (locker rooms: reporter,
// player, coach; tennis-talk.js), desk -120..-30 (Hal + Tessa preview), walkout -30..0, match 0..960, post 960..1230 (Vince
// -> reveal -> winner's on-court interview -> loser's presser -> wrap -> next). opts.ctx = career/coach context
// (js/tennis/channel/career.js showContext). Lines may carry `scene` ({ name, side, shot, talk }: TRENDER's setScene/sceneCue)
// and `cap` ({ name, role }: the caption name for players/coaches). Every speaker has its own voice (tennis-voices.js).
// Intensity: rallies that escalate, net rushes and 'boom' finishes get their own rising calls (points[i].tags from the sim,
// derived from the shot data when absent).
import { estimateDur, shapeSpeech } from './script.js';
import { profileDur, normProfile } from './voice-profile.js';
import { TENNIS_VOICES } from './tennis-voices.js';
import { TALK, buildBackstage, buildDesk, buildInterviews, focusWord } from './tennis-talk.js';

export const MATCH_SECS = 1080;
export const MATCH_SECS_V2 = 960;
export const PT = { preview: -210, walkout: -30, match: 0, post: 1080, end: 1230 };
export const PT2 = { backstage: -210, desk: -120, preview: -120, walkout: -30, match: 0, post: 960, end: 1230 };
export const TENNIS_CAST = {
  hal: { name: 'Hal Brennan', short: 'HAL', role: 'Play-by-play', color: '#2be4ff', voice: 'rex' },
  tessa: { name: 'Tessa Quill', short: 'TESSA', role: 'Analyst', color: '#ffc940', voice: 'nina' },
  ump: { name: 'Chair umpire', short: 'UMPIRE', role: 'Umpire', color: '#9ff0b8', voice: 'vince' },
  vince: { name: 'Vince Valentine', short: 'VINCE', role: 'Announcer', color: '#ffffff', voice: 'vince' },
  rep: { name: 'Juno Park', short: 'JUNO', role: 'Courtside reporter', color: '#ff7ab8', voice: 'nina' },
  player0: { name: 'Player', short: 'PLAYER', role: 'Player', color: '#b9f6ff', voice: 'rex' },
  player1: { name: 'Player', short: 'PLAYER', role: 'Player', color: '#ffd0a8', voice: 'nina' },
  coach0: { name: 'Coach', short: 'COACH', role: 'Coach', color: '#c8a2ff', voice: 'rex' },
  coach1: { name: 'Coach', short: 'COACH', role: 'Coach', color: '#8be28b', voice: 'nina' },
};
const PROFILES = Object.fromEntries(Object.entries(TENNIS_VOICES).map(([k, p]) => [k, normProfile(k, p)]));
export const RESULT_WORDS = /\b(wins? the (match|title|final|tournament)|won the (match|title)|champion|game, set and match to|takes the title|into the next round|through to the)\b/i;

/** roster entries (docs/tennis-api.md) -> opts.names: { id: { name, nickname, origin, style, styleLabel, hand, tagline, quirk, attrs } } */
export function namesFrom(players, styleLabel = (s) => String(s || '').replace(/_/g, ' ')) {
  const o = {};
  for (const p of players || []) if (p) o[p.id] = { name: p.name, nickname: p.nickname, origin: p.origin, style: p.style, styleLabel: styleLabel(p.style), hand: p.hand, tagline: p.personality?.tagline, quirk: p.personality?.quirk, temper: p.personality?.temper, attrs: p.attrs };
  return o;
}

/* ============================== small helpers ============================== */
export function hashStr(s) { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
export function mkRng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const NUMW = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export const numWord = (n) => { n = Math.round(+n); if (!(n >= 0) || n > 99) return String(n); if (n <= 20) return NUMW[n]; return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + NUMW[n % 10] : ''); };
const ORD = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const ordW = (n) => ORD[n] || n + 'th';
const PTW = ['love', 'fifteen', 'thirty', 'forty'];
const up1 = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const pct = (x) => Math.round(x * 100);
/** 'LIGHTHOUSE' -> 'Lighthouse' (all-caps robot names read as words); mixed case is kept */
export const titleName = (s) => { s = String(s || ''); return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, p, c) => p + c.toUpperCase()) : s; };
const gamesTo = (a, b) => `${numWord(a)} game${a === 1 ? '' : 's'} to ${b === 0 ? 'love' : numWord(b)}`;
const SET_W = ['', 'first', 'second', 'third'];
const ROUND_W = { R16: 'round of sixteen', QF: 'quarter-final', SF: 'semi-final', F: 'Final' };

/* ============================== phrase banks ============================== */
// {A} = the player who did it, {B} = the other one, {n} = a number word, {x} = free text. Hal = H*, Tessa = T*.
export const TB = {
  // ---- preview ----
  pv_open: ['Good afternoon, and welcome to Centre Court at the AI Sports Tennis Centre. Day {d} of the tour, and the {r} is next.', 'Hello again from Centre Court. It is day {d}, and we are on to the {r}.', 'Welcome to Centre Court, where the {r} of day {d} is about to get under way.', 'Afternoon, everyone. Centre Court, day {d}, and a {r} to look forward to.'],
  pv_openF: ['Welcome to Centre Court for the Final of day {d}! One match left, and one trophy.', 'It is Final time on Centre Court. Day {d} ends with this one.'],
  pv_format: ['Short sets, first to four games, a tiebreak at three-all, and a match tiebreak if they split the sets.', 'The usual format: best of three short sets, no-ad scoring, and a first-to-seven match tiebreak to decide it if needed.'],
  pv_tapeQ: ['Tessa, set them up for us.', 'What are we looking at, Tessa?', 'Tessa, who have we got?', 'Talk me through these two, Tessa.'],
  pv_tape1: ['{A} first. {x}', 'Starting with {A}. {x}', 'On this side, {A}. {x}'],
  pv_tape2: ['And {A}. {x}', 'Across the net, {A}. {x}', 'Facing that, {A}. {x}'],
  pv_plan: ['{A}\'s game plan, straight from the agent feed: "{x}"', 'Here is what {A} has filed as its plan: "{x}"', 'The plan {A} walked in with: "{x}"'],
  pv_form: ['Form today: {x}.', 'Earlier today, {x}.'],
  pv_pick: ['I lean {A}. The model has it at {n} percent, and the matchup suits.', 'My pick is {A}, around {n} percent on the numbers.', '{A} for me. The market says about {n} percent, and I agree.'],
  pv_close: ['Honestly, Hal, I cannot split them. Coin-flip territory.', 'Too close to call for me. Watch the first few return games.'],
  pv_bets: ['Predictions lock when the players walk out. Get yours in now.', 'Last call for predictions: they lock at the walkout.', 'A few seconds left to get your predictions in before the walkout.'],
  pv_weapon: ['The weapon for {A}: the {x}, rated {n}.', '{A}\'s best shot by the numbers is the {x}, at {n}.', 'Watch {A}\'s {x}. It rates {n}, the best part of its game.'],
  pv_quirk: ['And a little habit to look out for: {A} {x}.', 'Fun one for you: {A} {x}.', 'You will notice {A} {x}.'],
  pv_matchup: ['The key for me, Hal: {x}', 'Here is how it plays out, I think: {x}', 'What decides it? {x}'],
  pv_lefty: ['One left-hander in this one, which changes all the angles.', 'Watch the lefty serve into the ad court. That is the angle that hurts.'],
  // ---- point endings (Hal) ----
  ace: ['Ace.', 'Ace out wide.', 'Unreturnable. Ace.', 'Straight past {B}. Ace.', 'Clean ace from {A}.', 'That is an ace. {B} barely moved.', 'Ace down the middle.', 'Another free point for {A}.', 'Too good. Ace.', 'Painted the line. Ace.', 'That serve was a blur.', '{A} goes big and gets the ace.', 'No answer to that one.', 'Ace number {n} for {A}.'],
  ace_big: ['Ace on a big point! Nerves of steel from {A}.', 'When it mattered most, an ace!', 'What a time to find an ace!', 'Under pressure, {A} serves an ace!'],
  df: ['Double fault.', 'Two misses. Double fault from {A}.', 'A gift there. Double fault.', '{A} will not like that. Double fault.', 'Double fault, and a frown from {A}.', 'The second serve finds the net. Double.', 'A loose double fault from {A}.'],
  df_big: ['Oh, a double fault on the big point!', 'A double fault, of all the moments!', 'The pressure gets to {A}. Double fault!'],
  w_fh: ['Forehand winner.', 'Big forehand from {A}, and it is gone.', 'Inside-out forehand. Winner.', 'Crushed it. Forehand winner.', 'That forehand was on a rope.', '{A} steps in and rips the forehand.', 'Forehand, down the line, untouchable.', 'One more forehand winner for {A}.', 'Forehand from the middle of the court, and nobody home.', 'The forehand cracks off the strings. Winner.', 'Pure timing on the forehand.'],
  w_bh: ['Backhand winner.', 'A beautiful backhand down the line.', 'Cross-court backhand, and {B} is stranded.', '{A} finds the backhand winner.', 'Lovely backhand. Too good.', 'The backhand opens up and finds the corner.', 'Backhand pass. Clean.'],
  w_volley: ['Put away at the net.', 'Crisp volley from {A}.', 'In to the net, and the volley finishes it.', 'Soft hands. Volley winner.', 'A textbook volley.', '{A} closes in and puts the volley away.'],
  w_smash: ['Overhead, and that is the end of that.', 'Smash! No coming back from that.', '{A} lines up the overhead and buries it.', 'Big smash from {A}.'],
  w_drop: ['Drop shot! {B} had no chance.', 'Delicate drop from {A}.', 'The drop shot, perfectly disguised.', 'Oh, the touch! Drop shot winner.'],
  w_lob: ['Lobbed! Over {B}\'s head and in.', 'A perfect lob from {A}.', 'Up and over. Lob winner.'],
  w_pass: ['Passing shot! {B} came in and paid for it.', 'Passed at the net. Great reply from {A}.', 'Threaded the pass from {A}.'],
  w_return: ['Return winner! {A} teed off on that one.', 'Straight back past the server. Return winner.', 'What a return from {A}!'],
  w_slice: ['The slice skids through for a winner.', 'Low slice, and {B} cannot dig it out.'],
  forced: ['{A} forces the error.', 'Too much pace for {B}.', '{B} could only get a frame on it.', 'Pressure from {A}, and {B} cracks.', 'Good depth from {A} draws the mistake.', '{B} on the run, and the reply drops long.', 'Stretched wide, {B} cannot control it.', 'That ball was heavy. Error from {B}.', '{A} pins {B} deep, and the error comes.', 'The reply sails on {B}. Forced by {A}.', 'Rushed, and {B} cannot keep it in.', 'That kick up high was too much for {B}.', 'Wrong-footed! {B} cannot recover.', 'The angle from {A} draws the error.'],
  ue_net: ['Into the net from {B}.', '{B} nets a routine ball.', 'Into the tape from {B}.', 'A loose error into the net.', '{B} will want that one back. Netted.', '{B} drags it into the net.', 'Netted by {B}, under no pressure.', 'The tape stops it. Error from {B}.'],
  ue_long: ['Long from {B}.', '{B} overcooks it. Long.', 'Just beyond the baseline.', 'Too much on that one from {B}. Long.', 'Out, by a few centimetres.', '{B} misses long.', 'That one flies on {B}.', 'Long again from {B}.'],
  ue_wide: ['Wide from {B}.', '{B} goes for the line and misses.', 'Just wide.', 'Pulled wide by {B}.'],
  rally: ['What a rally! {n} shots, and {A} takes it!', 'Incredible exchange! {n} shots, and {A} comes out on top!', 'They will be talking about that one! {n} shots!', 'That is tennis! A {n}-shot rally to {A}!', 'Both players gave everything there. {n} shots!', 'The crowd is on its feet! {n} shots in that rally!', 'Breathtaking! {n} shots and {A} finally wins it!', 'A marathon point! {n} shots, {A} with the last word!', 'Unbelievable defence, and {A} wins the {n}-shot rally!', 'Give them a moment! {n} shots, and {A} edges it!', 'Rally of the match so far! {n} shots to {A}!', 'They both need a breather after that. {n} shots, {A}!', 'End to end! {n} shots, and {A} gets there!', 'That was a war! {n} shots, point {A}!'],
  rally_mid: ['Long rally here...', 'Neither will give an inch...', 'This rally just keeps going...', 'Patience from both of them...', 'Here we go...', 'Corner to corner...', 'Still going...', 'Both refusing to miss...', 'Another long one...', 'They are trading from the back...'],
  // ---- big points (before the point) ----
  pre_bp: ['Break point.', 'Break point for {B}.', '{B} has a look at the break.', 'A chance for {B} to break.', 'Big moment. Break point.', 'Break point, and {A} needs a first serve.'],
  pre_sp: ['Set point.', 'Set point, {A}.', '{A} serving for the set... set point.', 'Set point opportunity for {A}.', 'A chance to close out the set for {A}.'],
  pre_mp: ['Match point.', 'Match point, {A}.', 'Here we go. Match point.', 'This could be it. Match point.'],
  pre_dec: ['Deciding point. Winner takes the game.', 'No-ad, deciding point. Everything on this one.', 'Forty-all, one point for the game.'],
  // ---- after the game / set ----
  brk: ['{A} breaks!', 'The break goes to {A}!', 'That is a break of serve for {A}.', '{A} has the break.', 'Broken! {A} takes the {B} serve.', 'A big break for {A}.', '{A} breaks, and the crowd loves it.'],
  brk_back: ['And {A} breaks straight back!', 'Immediate break back from {A}.', 'The response! {A} breaks back.', '{A} hits back with a break of its own.'],
  save: ['Saved! {A} hangs on.', '{A} saves it.', 'Break point saved by {A}.', 'Escaped! {A} survives the break point.', 'Big save from {A}.'],
  hold_love: ['A love hold for {A}.', 'Four straight points. {A} holds to love.', 'Quick work: a love hold.'],
  set_won: ['The {s} set goes to {A}, {x}.', 'That is the {s} set to {A}, {x}.', '{A} takes the {s} set, {x}.', '{A} wraps up the {s} set, {x}.'],
  tb_start: ['Three games all. We have a tiebreak.', 'Tiebreak! First to five, sudden death at four-all.', 'Nothing between them in this set. Tiebreak.', 'Three-all, and it goes to a tiebreak.'],
  mtb_start: ['One set all! A match tiebreak decides it: first to seven.', 'Level at a set apiece. It comes down to a seven-point match tiebreak.', 'Sets are level. Match tiebreak, first to seven, sudden death at six-all.'],
  streak: ['{A} has won {n} points in a row.', '{n} straight points for {A}. Momentum swinging.', '{A} on a run: {n} points in a row.', 'That is {n} consecutive points for {A}.', '{A} rolling now: {n} points on the bounce.'],
  gstreak: ['{n} games in a row for {A}.', '{A} has reeled off {n} straight games.', 'A run of {n} games for {A}.'],
  // ---- Tessa: reads ----
  t_thought: ['Look at {A}\'s feed: "{x}"', '{A}\'s agent has noticed something. "{x}"', 'From {A}\'s live thoughts: "{x}"', 'You can see the adjustment in the feed. {A}: "{x}"', '{A} is thinking: "{x}"', 'Here is the read from {A}: "{x}"', 'And {A} has logged this: "{x}"', '{A}\'s plan, updated: "{x}"'],
  t_target: ['{A} has been going to {B}\'s backhand all set: {n} of {m} rallies.', 'The pattern is clear. {A} keeps feeding {B}\'s backhand, {n} times out of {m}.', '{A} is picking on that {B} backhand. {n} of the last {m} replies came off that wing.'],
  t_targetFh: ['Interesting: {A} is going to the {B} forehand, {n} times out of {m}. Testing the strong side.', '{A} keeps serving it up to the {B} forehand, {n} of {m}. A bold plan.'],
  t_wingErr: ['{B} has missed {n} backhands this set. That wing is breaking down.', '{n} errors off the {B} backhand already. {A} will keep going there.', 'The {B} backhand: {n} errors this set. That is the weak spot.'],
  t_first: ['{A} is landing {n} percent of first serves. That makes everything easier.', 'First serves in for {A}: {n} percent. Very solid.', '{A}\'s first serve percentage is {n}. That needs to come up.'],
  t_winners: ['{A}: {n} winners so far. {B}: {m}.', 'Winners count: {A} on {n}, {B} on {m}.', 'The winners tell a story: {n} for {A}, {m} for {B}.'],
  t_ues: ['Too many errors from {A}: {n} unforced so far.', '{A} has {n} unforced errors. That is the difference so far.', 'Unforced errors are piling up for {A}: {n}.'],
  t_net: ['{A} has won {n} of {m} points at the net. Coming in is paying off.', 'At the net, {A} is {n} from {m}. Keep coming, I say.'],
  t_set: ['That set: {x}.', 'Set summary: {x}.', 'Why that set? {x}.', 'The difference in the set: {x}.'],
  t_tb: ['Tiebreaks are about first serves and nerve. Who blinks first?', 'In a tiebreak the agents switch to their pressure plans. Watch the serve patterns change.', 'Seven points to win a set. One loose shot can decide it.'],
  t_mtb: ['First to seven. Every point is huge now.', 'A match tiebreak is a sprint. Fast starts matter.'],
  t_fatigue: ['{A} is starting to look heavy-legged. Shorter points from here, I expect.', 'The rallies are taking their toll on {A}.'],
  // ---- changeover, calm ----
  ch_hal: ['A quick drink at the changeover.', 'Change of ends.', 'They change ends with {A} {x}.', 'The players sit down. {A} {x}.'],
  // ---- end of the match (no names: Vince has the result) ----
  m_end: ['And that is the last point of the match! Vince will make it official.', 'It is all over! What a contest. We will hear from Vince in a moment.', 'Match over! Stay with us for the official result.'],
  // ---- the highlights (early end) ----
  hl_intro: ['Before the official word, let us look back at the best of it.', 'Time for the highlights while the result is confirmed.', 'Let us relive some of the best moments.'],
  hl_clip: ['Here is {x}.', 'Look at this: {x}.', 'Watch {x}.', 'Remember {x}?', 'From the {s} set: {x}.', 'One more: {x}.', 'Again, {x}.', 'This one: {x}.'],
  hl_stats: ['On the numbers: {x}.', 'The stat sheet: {x}.', 'Some numbers for you: {x}.', 'From the stats: {x}.'],
  // ---- post (after Vince's result) ----
  po_hal: ['What a performance from {A}!', 'Take a bow, {A}!', '{A} gets the job done on Centre Court!', 'A deserved result for {A}.', 'Brilliant from {A} today.'],
  po_tessa: ['The difference for me: {x}.', 'Why did {A} come through? {x}.', 'It came down to this: {x}.', 'The numbers back it up: {x}.'],
  po_loser: ['Hard luck for {B}. It will be back tomorrow.', '{B} gave it everything. The tour moves on.', 'Nothing to be ashamed of for {B}.'],
  po_next: ['Next on Centre Court: the {r}, {x}.', 'Coming up next: {x}, in the {r}.', 'Stay with us: the {r} is next, {x}.'],
  po_nextTbc: ['Coming up next: the {r}. Stay with us.', 'The {r} is next. Do not go anywhere.'],
  po_endDay: ['That is the end of day {d} on Centre Court. The courts open again at twelve noon UTC.', 'And that is the tournament done for today. Back tomorrow at noon UTC.'],
};

Object.assign(TB, {
  // ---- intensity (v2): rallies that build, net rushes, booms ----
  esc_mid: ['They are going up through the gears...', 'The pace is rising with every shot...', 'Harder and harder...', 'Neither backing off...', 'Listen to the strings on this...', 'Building, building...', 'Both swinging freely now...', 'This is getting fierce...', 'Faster now...', 'Up another notch...', 'Heavier and heavier...', 'Nobody blinking...', 'This one is heating up...', 'Climbing, climbing...'],
  esc_end: ['That rally just kept building, and {A} won the slugfest!', 'Faster and faster, and {A} hit the last one hardest!', 'The pace went through the roof, and {A} came out on top!', 'An all-out slugfest! {A} takes it!', 'What a war of attrition, and {A} landed the knockout blow!'],
  rush: ['{A} charges the net...', 'Here comes {A}, in to the net...', '{A} follows it in...', 'In comes {A}...', '{A} rushes forward...', '{A} takes the net...'],
  boom: ['BOOM! {A} puts it away!', 'Boom! Volley, and goodnight!', 'Oh, BANG! {A} hammers it!', 'Boom! No chance for {B}!', 'Crunched at the net! Boom!', 'Pow! {A} slams the door!', 'Boom! That one left a mark on the court!', 'Smashed into next week! Boom!'],
  pass_rush: ['{B} came in, and {A} made it pay! Passing shot!', 'Passed! {B} rushed the net and {A} threaded it!', 'What a reply! {A} passes {B} at the net!'],
  dive: ['Full stretch from {A}!', 'Diving! {A} throws everything at it!', 'Oh, the scramble from {A}!'],
  big_hush: ['A hush around Centre Court...', 'You could hear a pin drop...', 'Silence for the serve...', 'The crowd holds its breath...'],
  t_esc: ['These rallies are escalating, Hal. Look at the speed readings climbing shot after shot.', 'Every long rally is a fight now. The agents are dialling up the aggression.', 'The longer the point, the harder they hit. That is the pressure model kicking in.'],
  t_net: ['{A} has come to the net {n} times so far. That is the game plan in action.', '{n} trips to the net from {A} already. Bold tennis.'],
  // ---- the post reel (after the result) ----
  rl_intro: ['Before we go, the moments that decided it.', 'Let us look back at how it was won.', 'One more look at the key moments.', 'The story of the match, in slow motion.'],
  rl_clip: ['Here it is: {x}.', 'Watch this: {x}.', 'From the {s} set: {x}.', 'Look at {x}.', 'And this one: {x}.'],
  rl_clipT: ['This was the key, Hal: {x}.', 'For me, this mattered most: {x}.', 'Look at the footwork here: {x}.', 'And {x}. Pure quality.'],
  rl_stat: ['By the numbers: {x}.', 'The stat sheet: {x}.', 'Worth noting: {x}.', 'And the numbers: {x}.', 'One more number: {x}.'],
  nx_tease: ['{A}, the {x}, against {B}, the {y}. Contrasting games.', 'A {x} in {A} against a {y} in {B}. That should be fun.', 'Styles make matches: {A} the {x}, {B} the {y}.'],
}, TALK);

/* ============================== the writer: never the same phrase twice ============================== */
function makeWriter(rand, names) {
  const used = new Set(), grams = new Set();
  const nameRe = names.length ? new RegExp('\\b(' + [...new Set(names)].sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'gi') : null;
  const words = (t) => { let s = String(t).toLowerCase(); if (nameRe) s = s.replace(nameRe, ' NAME '); return s.replace(/"[^"]*"/g, ' Q ').replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean); };
  const g4 = (t) => { const w = words(t), g = []; for (let i = 0; i + 4 <= w.length; i++) g.push(w.slice(i, i + 4).join(' ')); return g; };
  const fill = (tpl, s) => tpl.replace(/\{(\w+)\}/g, (_, k) => (s[k] ?? '')).replace(/\s+([,.!?])/g, '$1').replace(/\ba ([aeiou]|8|11-|18-)/gi, (m, v) => (m[0] === 'A' ? 'An ' : 'an ') + v)
    .replace(/(^|[^.])([.!?])\s+([a-z])/g, (m, p, q, c) => p + q + ' ' + c.toUpperCase()); // sentence case after a filled slot
  function choose(bank, s = {}) {
    const B = TB[bank]; if (!B) return null;
    const cand = [];
    B.forEach((tpl, i) => {
      if (used.has(bank + '#' + i)) return;
      if ([...tpl.matchAll(/\{(\w+)\}/g)].some(m => s[m[1]] == null || s[m[1]] === '')) return;
      const text = up1(fill(tpl, s));
      if (used.has('t:' + text.toLowerCase())) return;
      let sc = 0; for (const g of g4(text)) if (grams.has(g)) sc++;
      cand.push({ i, text, sc });
    });
    if (!cand.length) return null;
    const min = Math.min(...cand.map(c => c.sc));
    const pool = cand.filter(c => c.sc === min);
    const c = pool[Math.floor(rand() * pool.length)];
    return { text: c.text, key: bank + '#' + c.i };
  }
  function keep(text, key) { if (key) used.add(key); used.add('t:' + text.toLowerCase()); for (const g of g4(text)) if (!/\bq\b/.test(g)) grams.add(g); }
  return { choose, keep, fill };
}

/* ============================== the timeline (no two lines at once) ============================== */
function makeTimeline() {
  const busy = []; // [s, e] sorted
  const free = (s, e) => !busy.some(([a, b]) => s < b + 0.25 && e > a - 0.25);
  function place(s, d, hi) {
    let t = s;
    for (let n = 0; n < 12; n++) {
      if (t + d > hi) return null;
      if (free(t, t + d)) { busy.push([t, t + d]); busy.sort((x, y) => x[0] - y[0]); return t; }
      const blk = busy.filter(([a, b]) => t < b + 0.25 && t + d > a - 0.25).reduce((m, [, b]) => Math.max(m, b), t);
      t = blk + 0.3;
    }
    return null;
  }
  return { place, free };
}

/* ============================== match analysis (from the points only) ============================== */
const shotsOf = (p) => p.shots || [];
const lastShot = (p) => { const s = shotsOf(p); return s[s.length - 1] || null; };
const idx = (md, v) => (typeof v === 'number' ? v : md.players.indexOf(v));
/** score after point j (the next point's score_before, or the match end) */
function after(md, j) { return md.points[j + 1]?.score_before || null; }
function gameEnded(md, j) { const p = md.points[j], n = md.points[j + 1]; return !n || n.set !== p.set || n.game !== p.game || (!!n.tb !== !!p.tb) || (!!n.mtb !== !!p.mtb); }

/** what the umpire says after point j (server first in games, the leader in tiebreaks) */
function umpireCall(md, j, sn) {
  const p = md.points[j], n = md.points[j + 1], w = idx(md, p.winner), sv = idx(md, p.server);
  const sb = p.score_before;
  if (!n) return { text: 'Game, set and match.', big: true };
  if (p.tb || p.mtb) {
    if (n.set !== p.set) {
      const g = sb.games.slice(); g[w]++;
      return p.mtb ? { text: 'Game, set and match.', big: true } : { text: `Game and ${SET_W[p.set]} set, ${sn(w)}, ${gamesTo(g[w], g[1 - w])}.`, big: true };
    }
    const q = n.score_before.points; const a = q[0], b = q[1];
    return { text: a === b ? `${up1(numWord(a))} all.` : `${up1(numWord(Math.max(a, b)))}-${numWord(Math.min(a, b))}, ${sn(a > b ? 0 : 1)}.` };
  }
  if (gameEnded(md, j)) {
    const g = sb.games.slice(); g[w]++;
    if (n.set !== p.set) return { text: `Game and ${SET_W[p.set]} set, ${sn(w)}, ${gamesTo(g[w], g[1 - w])}.`, big: true };
    if (n.tb) return { text: `Game, ${sn(w)}. Three games all. Tiebreak.` };
    if (g[0] === g[1]) return { text: `Game, ${sn(w)}. ${up1(numWord(g[0]))} games all, ${SET_W[p.set]} set.` };
    const lead = g[0] > g[1] ? 0 : 1;
    return { text: `Game, ${sn(w)}. ${sn(lead)} leads ${gamesTo(g[lead], g[1 - lead])}.` };
  }
  const q = n.score_before.points, s = q[sv], r = q[1 - sv];
  if (s === 3 && r === 3) return { text: 'Forty-all. Deciding point.' };
  if (s === r) return { text: `${up1(PTW[s])}-all.` };
  return { text: `${up1(PTW[s])}-${PTW[r]}.` };
}

/** the shots each player sent, and which wing the reply came off, per set */
function wingStats(md, set, uptoJ) {
  const S = [{ bh: 0, fh: 0, n: 0, err: { bh: 0, fh: 0 } }, { bh: 0, fh: 0, n: 0, err: { bh: 0, fh: 0 } }];
  for (let j = 0; j <= uptoJ; j++) {
    const p = md.points[j]; if (p.set !== set) continue;
    const sh = shotsOf(p);
    for (let k = 1; k < sh.length; k++) {
      const prev = sh[k - 1], cur = sh[k];
      const wing = cur.wing || (cur.kind === 'fh' || cur.kind === 'bh' ? cur.kind : null);
      if (!wing || prev.kind === 'serve') continue;
      const by = idx(md, prev.by);
      S[by].n++; S[by][wing]++;
      if ((cur.outcome === 'net' || cur.outcome === 'out') && p.end === 'unforced') S[1 - by].err[wing]++;
    }
  }
  return S;
}
function statsUpto(md, uptoJ) {
  const Z = () => ({ aces: 0, dfs: 0, fsIn: 0, fs: 0, winners: 0, ues: 0, net: 0, netWon: 0, pts: 0 });
  const S = [Z(), Z()];
  for (let j = 0; j <= uptoJ && j < md.points.length; j++) {
    const p = md.points[j], sv = idx(md, p.server), w = idx(md, p.winner), l = 1 - w;
    S[w].pts++;
    S[sv].fs++; if ((p.serves || 1) === 1 && p.end !== 'double_fault') S[sv].fsIn++;
    if (p.end === 'ace') S[w].aces++;
    if (p.end === 'double_fault') S[sv].dfs++;
    if (p.end === 'winner') S[w].winners++;
    if (p.end === 'unforced') S[l].ues++;
    for (const k of [0, 1]) if (shotsOf(p).some(s => idx(md, s.by) === k && (s.kind === 'volley' || s.kind === 'smash'))) { S[k].net++; if (w === k) S[k].netWon++; }
  }
  return S;
}

/* ============================== the replay plan (early end) ============================== */
export function replayPlan(md, matchSecs = MATCH_SECS) {
  const tl = md.timeline || [], end = tl.length ? tl[tl.length - 1].t1 : 0;
  const start = end + 7, stop = matchSecs - 3;
  const clips = [];
  if (stop - start < 12) return { start, end: stop, clips };
  const T = new Map(tl.map(x => [x.i, x]));
  let picks = (md.highlights || []).map(h => h.i).filter(i => T.has(i));
  if (picks.length < 4) {
    const extra = (md.points || []).filter(p => T.has(p.i)).map(p => ({ i: p.i, sc: (p.rally || shotsOf(p).length) + (p.big ? 8 : 0) + (p.end === 'winner' ? 2 : 0) })).sort((a, b) => b.sc - a.sc || a.i - b.i).map(x => x.i);
    for (const i of extra) if (!picks.includes(i)) picks.push(i);
  }
  picks = picks.slice(0, 8).sort((a, b) => a - b);
  let w = start, pass = 0;
  while (picks.length && pass < 4) {
    for (const i of picks) {
      const x = T.get(i), from = Math.max(0, x.t0 - 0.4), to = x.t1 + 0.5, rate = pass ? 0.75 : 0.5;
      const len = (to - from) / rate;
      if (w + len > stop) { pass = 9; break; }
      clips.push({ i, from: +from.toFixed(2), to: +to.toFixed(2), rate, wallFrom: +w.toFixed(2), wallTo: +(w + len).toFixed(2), pass });
      w += len + 3;
    }
    pass++;
  }
  return { start, end: stop, clips };
}

/* ============================== the script ============================== */
export function buildTennisScript(md, opts = {}) {
  const ids = md.players;
  const info = (k) => opts.names?.[ids[k]] || md.info?.[k] || { name: ids[k] };
  const fullName = (k) => titleName(info(k).name || ids[k]);
  const sn = (k) => { const n = String(fullName(k)).trim().split(/\s+/); return n.length > 1 ? n[n.length - 1] : n[0]; };
  const rand = mkRng(hashStr(`${md.seed}|${opts.day ?? md.day ?? ''}:${opts.k ?? ''}|tennis-booth`));
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const W = makeWriter(rand, [0, 1].flatMap(k => [fullName(k), sn(k), info(k).nickname].filter(Boolean)));
  const TL = makeTimeline();
  const out = [];
  const prefix = `${md.seed}:${opts.k ?? ''}`;
  const round = opts.round || md.round || 'R16';
  const day = opts.day ?? md.day ?? 1;
  const tl = new Map((md.timeline || []).map(x => [x.i, x]));
  const endT = md.timeline?.length ? md.timeline[md.timeline.length - 1].t1 : 0;
  const v2 = opts.sched === 2, PTX = v2 ? PT2 : PT, MSECS = v2 ? MATCH_SECS_V2 : MATCH_SECS;
  let nid = 0;

  /** add a line. who: hal|tessa|ump|vince. o: { I (intensity), kind, pri, hi, phase, tag, lower, exempt } */
  function line(who, text, at, o = {}) {
    const speaker = TENNIS_CAST[who].voice, I = o.I ?? 0.35, kind = o.kind || (who === 'tessa' ? 'analysis' : who === 'ump' ? 'umpire' : who === 'rep' || /^(player|coach)/.test(who) ? 'talk' : 'call');
    const pf = PROFILES[who];
    const say = shapeSpeech(text.replace(/"/g, ''), who === 'ump' ? 0.2 : I, kind, pf && pf.style === 'announcer' ? 'vince' : speaker);
    const d = (pf ? profileDur(say, pf, I, kind) : estimateDur(say, speaker, I, kind)) + (who === 'ump' ? 0.1 : 0);
    const s = TL.place(at, d, o.hi ?? Infinity);
    if (s == null) return null;
    const L = { id: `${prefix}:${nid++}`, who, speaker, name: o.cap?.name || TENNIS_CAST[who].name, text, say, t: +s.toFixed(2), pt: +s.toFixed(2), dur: +d.toFixed(2),
      priority: o.pri ?? (who === 'vince' ? 6 : who === 'ump' ? 4 : 3), intensity: I, kind, phase: o.phase || 'match', grace: o.grace ?? (who === 'ump' ? 1.2 : 2), ...(o.tag ? { tag: o.tag } : {}), ...(o.lower !== undefined ? { lower: o.lower } : {}), ...(o.exempt ? { exempt: true } : {}),
      ...(o.scene ? { scene: o.scene } : {}), ...(o.cap ? { cap: o.cap } : {}) };
    out.push(L);
    return L;
  }
  /** a bank line (commit only if placed) */
  function bank(who, key, s, at, o = {}) {
    const c = W.choose(key, s); if (!c) { if (opts.debug) console.log("[nochoice]", key, at.toFixed(1)); return null; }
    const L = line(who, c.text, at, o);
    if (L) W.keep(c.text, c.key); else if (opts.debug) console.log("[noroom]", key, at.toFixed(1), o.hi?.toFixed?.(1));
    return L;
  }
  const S2 = (k) => ({ A: sn(k), B: sn(1 - k) });
  let talkCtx = null;

  /* ---------------- preview (v1) / the desk's tale of the tape (v2) ---------------- */
  /** the tape, weapons, plans, matchup and the pick from `at0` (cursor) up to HI; returns the cursor */
  function previewBody(at0, HI, phase, extra = {}) {
    let at = at0;
    const say = (who, key, s, o = {}) => { const L = bank(who, key, s, at, { phase, hi: HI, ...extra, ...o }); if (L) at = L.t + L.dur + (o.gap ?? 0.9); return L; };
    if (!v2) { say('hal', 'pv_format', {}, { I: 0.35 }); }
    say('hal', 'pv_tapeQ', {}, { I: 0.35 });
    for (const k of [0, 1]) {
      const p = info(k), seed = opts.seeds?.[ids[k]];
      const bits = [];
      bits.push(`${seed ? `Seeded ${numWord(seed)}, ` : ''}${p.styleLabel ? `a ${String(p.styleLabel).toLowerCase()}` : 'a dangerous player'}${p.origin ? ` out of ${p.origin}` : ''}${p.hand === 'L' ? ', left-handed' : ''}.`);
      if (p.tagline) bits.push(/[.!?]$/.test(p.tagline) ? p.tagline : p.tagline + '.');
      say('tessa', k ? 'pv_tape2' : 'pv_tape1', { A: fullName(k), x: up1(bits.join(' ')) }, { I: 0.4, gap: 0.6 });
      const best = bestAttr(p.attrs);
      if (best) say('tessa', 'pv_weapon', { A: sn(k), x: best[0], n: String(best[1]) }, { I: 0.35, gap: 0.6 });
      if (p.quirk && at < HI - 60) say('hal', 'pv_quirk', { A: sn(k), x: String(p.quirk).replace(/[.!]+$/, '') }, { I: 0.35, gap: 0.6 });
      if (opts.form?.[ids[k]]) say('tessa', 'pv_form', { x: opts.form[ids[k]] }, { I: 0.35, gap: 0.6 });
      const plan = (md.thoughts || []).find(t => t.kind === 'plan' && idx(md, t.player) === k);
      if (plan && !v2 && at < HI - 30) say('tessa', 'pv_plan', { A: sn(k), x: String(plan.text).replace(/"/g, '') }, { I: 0.4, gap: 0.8 });
    }
    if ([0, 1].some(k => info(k).hand === 'L') && [0, 1].some(k => info(k).hand !== 'L') && at < HI - 20) say('tessa', 'pv_lefty', {}, { I: 0.35 });
    if (at < HI - 25) say('tessa', 'pv_matchup', { x: matchupLine(info(0), info(1), sn) }, { I: 0.4 });
    const ow = opts.odds?.win;
    if (ow && at < HI - 12) {
      const fav = ow[ids[0]] >= ow[ids[1]] ? 0 : 1, pf = ow[ids[fav]];
      if (pf >= 0.56) say('tessa', 'pv_pick', { A: sn(fav), n: numWord(pct(pf)) }, { I: 0.45 });
      else say('tessa', 'pv_close', {}, { I: 0.4 });
    }
    return at;
  }
  if (!v2) {
    const HI = PT.walkout - 3, phase = 'preview';
    const o1 = bank('hal', round === 'F' ? 'pv_openF' : 'pv_open', { d: numWord(day), r: ROUND_W[round] }, PT.preview + 2, { I: 0.5, phase, hi: HI });
    let at = previewBody(o1 ? o1.t + o1.dur + 0.9 : PT.preview + 2, HI, phase);
    at = Math.max(at, HI - 9);
    bank('hal', 'pv_bets', {}, at, { I: 0.55, pri: 5, phase, hi: HI });
  } else {
    // v2: the locker rooms, then the desk (tennis-talk.js), with the tape in the middle of the desk
    const ctxC = { ctx: opts.ctx || {}, md, opts, round, day, PT2, roundWord: ROUND_W[round], sn, fullName, info: (k) => ({ ...info(k), temper: info(k).temper || opts.names?.[ids[k]]?.temper }), rand,
      say: (who, key, s, at, o = {}) => bank(who, key, s, at, o), raw: (who, text, at, o = {}) => line(who, text, at, o),
      choose: (key, s) => W.choose(key, s), keep: (c) => W.keep(c.text, c.key), drop: (L) => { const i = out.indexOf(L); if (i >= 0) out.splice(i, 1); }, fillBank: (key, s) => { const c = W.choose(key, s); if (!c) return null; W.keep(c.text, c.key); return c.text; } };
    talkCtx = ctxC;
    buildBackstage(ctxC);
    buildDesk(ctxC, (at, HI) => previewBody(at, HI - 10, 'desk', { scene: { name: 'court', side: null, shot: 'desk', talk: null } }));
  }

  /* ---------------- walkout: Vince ---------------- */
  {
    let at = PT.walkout + 0.6;
    const order = [1, 0];
    const intro = (k, first) => {
      const p = info(k), seed = opts.seeds?.[ids[k]];
      const name = String(fullName(k)).toUpperCase();
      const txt = `${first ? 'Ladies and gentlemen... ' : 'And... '}${seed ? `seeded ${numWord(seed)}, ` : ''}${p.origin ? `from ${p.origin}, ` : ''}${p.nickname ? p.nickname + '... ' : ''}${name}!`;
      const L = line('vince', txt, at, { I: 0.7, kind: 'announce', phase: 'walkout', hi: -1, pri: 5, grace: 3, lower: { id: ids[k], name: fullName(k), nickname: p.nickname || '', crew: p.origin || '', record: seed ? `Seed ${seed}` : null } });
      if (L) at = L.t + L.dur + 0.5;
    };
    order.forEach((k, i) => intro(k, i === 0));
    const go = round === 'F' ? 'Players ready. Let us play the Final!' : 'Players ready. Let us play!';
    line('vince', go, at, { I: 0.7, kind: 'announce', phase: 'walkout', hi: -0.2, pri: 5, lower: null });
  }

  /* ---------------- the match ---------------- */
  const P = md.points || [];
  const aces = [0, 0], netTrips = [0, 0];
  let nEsc = 0, tEscSaid = false, lastEscT = -99;
  let lastTalk = -99, lastThought = -99, lastTessa = -99, streakW = -1, streakN = 0, gStreakW = -1, gStreakN = 0, lastBreakBy = -1;
  const thoughts = (md.thoughts || []).filter(t => t.kind !== 'plan').slice().sort((a, b) => a.t - b.t);
  const quoted = new Set(), quotedText = new Set();
  /** analysis may run on over the next point's serve and return (quietly), never into the rally proper: until just before its
   *  3rd contact (or 4 s, or its end) */
  const quiet = (jn) => { const q = P[jn], T = q && tl.get(q.i); if (!T) return Infinity; const sh = shotsOf(q); const c3 = sh[2] ? sh[2].t - 0.3 : T.t1 - T.t0 - 0.5; return T.t0 + Math.max(0, Math.min(4, c3)); };
  for (let j = 0; j < P.length; j++) {
    const p = P[j], T = tl.get(p.i); if (!T) continue;
    const nT = tl.get(P[j + 1]?.i);
    // the booth may talk over the next server's toss; the umpire is done before it
    const gapEnd = nT ? nT.t0 + 1.2 : T.t1 + 12, umpEnd = nT ? nT.t0 - 0.2 : T.t1 + 12;
    const longGap = nT ? nT.t0 - T.t1 >= 8 : false;
    const w = idx(md, p.winner), l = 1 - w, sv = idx(md, p.server), rc = 1 - sv;
    const ls = lastShot(p), rally = p.rally ?? shotsOf(p).length;
    const big = p.mp ? 'mp' : p.sp ? 'sp' : p.bp ? 'bp' : p.big || null;
    // before the point: the big-point call (Hal, quiet) in the dead time before the toss
    if (big || (!p.tb && !p.mtb && p.score_before.points[0] === 3 && p.score_before.points[1] === 3)) {
      const pre = T.t0 - 3.2;
      let key = null, who = sv;
      const scorer = (side) => side; // whose point (set point / match point for side)
      if (p.mp) { key = 'pre_mp'; who = mpSide(md, p); }
      else if (p.sp) { key = 'pre_sp'; who = spSide(md, p); }
      else if (p.bp) { key = 'pre_bp'; who = sv; }
      else key = 'pre_dec';
      if (key && pre > (j ? tl.get(P[j - 1].i).t1 + 0.8 : 1)) bank('hal', key, { A: sn(scorer(who)), B: sn(1 - scorer(who)) }, pre, { I: key === 'pre_mp' ? 0.75 : 0.6, kind: 'tense', hi: T.t0 - 0.3, pri: 4 });
    }
    const tg = tagsOf(p);
    // during a very long rally: one quiet word
    let midSaid = false;
    if (rally >= 14 && shotsOf(p).length > 10) {
      const s8 = shotsOf(p)[9];
      if (s8) midSaid = !!bank('hal', tg.has('escalation') ? 'esc_mid' : 'rally_mid', {}, T.t0 + s8.t, { I: tg.has('escalation') ? 0.7 : 0.5, hi: T.t1 - 1, pri: 2 });
    }
    // a rally that builds: the call rises with it (once the pace has climbed for a few shots)
    if (!midSaid && tg.has('escalation') && shotsOf(p).length >= 7 && T.t0 - lastEscT > 70 && rand() < 0.8) {
      const sh = shotsOf(p), e = sh[Math.min(sh.length - 3, 5)];
      if (e) { midSaid = !!bank('hal', 'esc_mid', {}, T.t0 + e.t + 0.1, { I: 0.62, hi: T.t1 - 1.2, pri: 2, kind: 'tense' }); if (midSaid) lastEscT = T.t0; }
    }
    // a net rush: a quick word as the player comes in (not on every one)
    if (!midSaid && tg.has('net_rush') && (tg.has('boom') || big || rand() < 0.45)) {
      const sh = shotsOf(p), ai = sh.findIndex((x, n) => n > 0 && (x.intent === 'approach' || (x.from && Math.abs(x.from[1]) < 6.4 && x.kind !== 'serve')));
      const ap = ai >= 0 ? sh[ai] : null;
      if (ap && T.t1 - (T.t0 + ap.t) > 1.4) { const who = idx(md, ap.by); bank('hal', 'rush', { A: sn(who) }, T.t0 + ap.t + 0.15, { I: 0.6, hi: T.t1 - 0.4, pri: 2 }); }
    }
    // the point's end: Hal's reaction (not every point: tennis breathes)
    if (p.end === 'ace') aces[w]++;
    let key = null, I = 0.45, s = { ...S2(w), n: null };
    const want = big ? 1 : rally >= 10 ? 1 : p.end === 'ace' ? 0.55 : p.end === 'winner' ? 0.6 : p.end === 'double_fault' ? 0.7 : 0.3;
    if (rand() < want) {
      if (rally >= 10 && p.end !== 'ace') { key = 'rally'; s.n = String(rally); I = 0.85; }
      else if (p.end === 'ace') { key = big ? 'ace_big' : 'ace'; I = big ? 0.8 : 0.5; s.n = aces[w] >= 3 ? numWord(aces[w]) : null; }
      else if (p.end === 'double_fault') { key = big ? 'df_big' : 'df'; s = { A: sn(sv), B: sn(rc) }; I = big ? 0.7 : 0.4; }
      else if (p.end === 'winner' && ls) {
        const first = shotsOf(p).findIndex(x => x.kind !== 'serve');
        key = ls.intent === 'return' || (shotsOf(p).indexOf(ls) === first && idx(md, ls.by) === rc) ? 'w_return' : ls.intent === 'pass' ? 'w_pass'
          : ls.kind === 'smash' ? 'w_smash' : ls.kind === 'volley' ? 'w_volley' : ls.kind === 'drop' ? 'w_drop' : ls.kind === 'lob' ? 'w_lob' : ls.kind === 'slice' ? 'w_slice' : ls.kind === 'bh' || ls.wing === 'bh' ? 'w_bh' : 'w_fh';
        I = big ? 0.85 : 0.6;
      } else if (p.end === 'forced') { key = 'forced'; I = big ? 0.7 : 0.45; }
      else if (p.end === 'unforced' && ls) { key = ls.miss === 'net' || ls.outcome === 'net' ? 'ue_net' : ls.miss === 'wide' ? 'ue_wide' : 'ue_long'; I = big ? 0.6 : 0.35; }
    }
    // the big finishes override the plain call: boom volleys/smashes, passing a net rusher, an escalating slugfest
    if (p.end === 'winner' || p.end === 'forced') {
      if (tg.has('boom') && rand() < 0.92) { key = 'boom'; s = { ...S2(w), n: null }; I = 0.95; }
      else if (tg.has('passing') && rand() < 0.8) { key = 'pass_rush'; s = { ...S2(w), n: null }; I = 0.85; }
      else if (tg.has('escalation') && rally >= 9 && rand() < 0.7) { key = 'esc_end'; s = { ...S2(w), n: null }; I = 0.9; }
      else if (tg.has('diving') && !key) { key = 'dive'; s = { ...S2(l), n: null }; I = 0.75; }
    }
    if (tg.has('escalation')) nEsc++;
    if (tg.has('net_rush')) netTrips[idx(md, (shotsOf(p).find(x => x.intent === 'approach') || ls || {}).by ?? sv)]++;
    let said = null;
    // a break of serve: Hal calls the break instead of the shot (unless the rally itself was the story)
    const geNow = gameEnded(md, j), brokeNow = geNow && w !== sv && !p.tb && !p.mtb;
    if (brokeNow && key !== 'rally' && key !== 'boom') { said = bank('hal', lastBreakBy === sv ? 'brk_back' : 'brk', { A: sn(w), B: sn(l) }, T.t1 + 0.25, { I: big ? 0.8 : 0.7, hi: gapEnd, pri: 4 }); if (said) key = null; }
    if (key) { said = bank('hal', key, s, T.t1 + 0.25, { I, hi: gapEnd, pri: big ? 4 : 3 }); if (!said && key === 'ace' && s.n) said = bank('hal', 'ace', { ...s, n: null }, T.t1 + 0.25, { I, hi: gapEnd }); }
    if (said) lastTalk = said.t;
    // the umpire: the score, every point (official calls: exempt from the no-repeat rule)
    const call = umpireCall(md, j, sn);
    const uAt = said ? said.t + said.dur + 0.35 : T.t1 + 0.9;
    line('ump', call.text, uAt, { I: 0.2, kind: 'umpire', hi: Math.max(umpEnd, uAt + 1.6), pri: 4, exempt: true, grace: 2 });
    // streaks
    if (w === streakW) streakN++; else { streakW = w; streakN = 1; }
    const ge = gameEnded(md, j), nx = P[j + 1];
    let after = T.t1 + 2.4;
    const talk = (who, k2, s2, o = {}) => { const L = bank(who, k2, s2, after, { hi: gapEnd, ...o }); if (L) { after = L.t + L.dur + 0.5; if (who === 'tessa') lastTessa = L.t; lastTalk = L.t; } return L; };
    if (ge) {
      const broke = w !== sv && !p.tb && !p.mtb;
      if (w === gStreakW) gStreakN++; else { gStreakW = w; gStreakN = 1; }
      if (broke && !said) talk('hal', lastBreakBy === sv ? 'brk_back' : 'brk', { A: sn(w), B: sn(l) }, { I: 0.7 });
      if (broke) lastBreakBy = w;
      const setEnd = nx && nx.set !== p.set && !p.mtb;
      if (setEnd) {
        // end of a set (the umpire has called it): Tessa explains it, then the match tiebreak call if it comes to that
        talk('tessa', 't_set', { x: setReason(md, j, p.set, w, sn) }, { I: 0.4, hi: quiet(j + 1) });
        if (nx.mtb) talk('hal', 'mtb_start', {}, { I: 0.7, hi: quiet(j + 1) });
      } else if (nx && nx.tb && !p.tb) { talk('tessa', 't_tb', {}, { I: 0.45, hi: quiet(j + 1) }); }
      else if (nx && longGap && after - lastTessa > 30) {
        // a changeover: Tessa, from the agent feed or the numbers (or the escalation story once the rallies have heated up)
        let L = null;
        if (!tEscSaid && nEsc >= 3) { L = bank('tessa', 't_esc', {}, after, { I: 0.5, hi: quiet(j + 1) }); if (L) tEscSaid = true; }
        if (!L) { const nk = netTrips[0] >= netTrips[1] ? 0 : 1; if (netTrips[nk] >= 6 && rand() < 0.4) L = bank('tessa', 't_net', { A: sn(nk), n: numWord(netTrips[nk]) }, after, { I: 0.45, hi: quiet(j + 1) }); }
        if (!L) L = thoughtLine(j, after, true) || tessaRead(j, p.set, after);
        if (L) { after = L.t + L.dur + 0.5; lastTessa = L.t; }
      }
      if (!broke && p.bp && w === sv) talk('hal', 'save', { A: sn(w) }, { I: 0.6 });
      else if (!broke && !p.tb && !p.mtb && p.score_before.points[1 - sv] === 0 && p.score_before.points[sv] === 3 && rand() < 0.5) talk('hal', 'hold_love', { A: sn(w) }, { I: 0.4 });
      if (gStreakN >= 3 && !setEnd) talk('hal', 'gstreak', { A: sn(w), n: numWord(gStreakN) }, { I: 0.5 });
      if (!nx) bank('hal', 'm_end', {}, Math.max(T.t1 + 3.5, after), { I: 0.75, hi: T.t1 + 30, pri: 4 });
    } else if (streakN >= 5 && streakN % 5 === 0) talk('hal', 'streak', { A: sn(w), n: numWord(streakN) }, { I: 0.5 });
    if (nx && nx.mtb && !p.mtb && nx.set === p.set) { /* (covered above) */ }
    // the agent feed: Tessa quotes a fresh read/adapt thought that lands in this gap (not too often)
    // (at a changeover / set break: the freshest read not yet quoted; between points only when there is room)
    if (!ge && nT && after - lastThought > 45) { const L = thoughtLine(j, after, false); if (L) after = L.t + L.dur + 0.5; }
  }
  /** Tessa quotes the freshest unquoted read/adapt/pressure thought around point j's gap (the agent feed) */
  function thoughtLine(j, at, long) {
    const p = P[j], T = tl.get(p.i), nT = tl.get(P[j + 1]?.i); if (!nT) return null;
    const fresh = thoughts.filter(x => x.t <= nT.t0 && x.t > T.t1 - 150 && !quoted.has(x) && ['read', 'adapt', 'momentum', 'pressure', 'fatigue', 'reflect', 'serve'].includes(x.kind));
    const th = fresh.length ? fresh[fresh.length - 1] : null;
    if (!th || (!long && quiet(j + 1) - at < 4.5)) return null;
    quoted.add(th);
    if (quotedText.has(th.text)) return null; // (two agents can think the same words: quote them once)
    quotedText.add(th.text);
    const L = bank('tessa', 't_thought', { A: sn(idx(md, th.player)), x: String(th.text).replace(/"/g, '').replace(/[.!]+$/, '') }, at, { I: th.kind === 'pressure' ? 0.5 : 0.4, hi: quiet(j + 1) });
    if (L) { lastThought = L.t; lastTessa = L.t; lastTalk = L.t; }
    return L;
  }
  function tessaRead(j, set, from) {
    const p = P[j], T = tl.get(p.i), hi = quiet(j + 1);
    const st = statsUpto(md, j), wg = wingStats(md, set, j);
    const opts2 = [];
    for (const k of [0, 1]) {
      const X = wg[k];
      if (X.n >= 8 && X.bh / X.n >= 0.62) opts2.push(['t_target', { A: sn(k), B: sn(1 - k), n: numWord(X.bh), m: numWord(X.n) }]);
      if (X.n >= 10 && X.fh / X.n >= 0.75) opts2.push(['t_targetFh', { A: sn(k), B: sn(1 - k), n: numWord(X.fh), m: numWord(X.n) }]);
      const E = wg[1 - k].err; // errors by k's opponent... (err is stored on the erring side)
      if (wg[k].err.bh >= 3) opts2.push(['t_wingErr', { A: sn(1 - k), B: sn(k), n: numWord(wg[k].err.bh) }]);
      if (st[k].fs >= 12) opts2.push(['t_first', { A: sn(k), n: numWord(pct(st[k].fsIn / st[k].fs)) }]);
      if (st[k].ues >= 6 && st[k].ues >= st[1 - k].ues + 3) opts2.push(['t_ues', { A: sn(k), n: numWord(st[k].ues) }]);
      if (st[k].net >= 5) opts2.push(['t_net', { A: sn(k), n: numWord(st[k].netWon), m: numWord(st[k].net) }]);
      void E;
    }
    if (st[0].winners + st[1].winners >= 6) opts2.push(['t_winners', { A: sn(0), B: sn(1), n: numWord(st[0].winners), m: numWord(st[1].winners) }]);
    // (a random order of the candidates: the first one whose words are still unused and that fits)
    for (let n = opts2.length; n > 0; n--) {
      const [k2, s2] = opts2.splice(Math.floor(rand() * opts2.length), 1)[0];
      const L = bank('tessa', k2, s2, from, { I: 0.4, hi });
      if (L) { lastTessa = L.t; lastTalk = L.t; return L; }
    }
    return null;
  }

  /* ---------------- early end: the highlights ---------------- */
  const plan = replayPlan(md, MSECS);
  if (plan.clips.length) {
    bank('hal', 'hl_intro', {}, plan.start - 4, { I: 0.45, hi: plan.clips[0].wallFrom + 2, phase: 'replay' });
    const st = statsUpto(md, P.length - 1);
    const statLines = [
      `${numWord(st[0].aces)} ${st[0].aces === 1 ? 'ace' : 'aces'} for ${sn(0)}, ${numWord(st[1].aces)} for ${sn(1)}`,
      `winners, ${sn(0)} ${numWord(st[0].winners)}, ${sn(1)} ${numWord(st[1].winners)}`,
      `unforced errors, ${sn(0)} ${numWord(st[0].ues)}, ${sn(1)} ${numWord(st[1].ues)}`,
      `first serves in: ${sn(0)} ${numWord(pct(st[0].fsIn / Math.max(1, st[0].fs)))} percent, ${sn(1)} ${numWord(pct(st[1].fsIn / Math.max(1, st[1].fs)))} percent`,
      `${numWord(P.length)} points played in all`,
    ];
    let si = 0;
    for (const c of plan.clips) {
      const p = P.find(x => x.i === c.i); if (!p) continue;
      if (c.pass === 0) bank('hal', 'hl_clip', { x: describePoint(md, p, sn), s: SET_W[p.set] }, c.wallFrom + 0.3, { I: 0.5, hi: c.wallTo, phase: 'replay' });
      else if (si < statLines.length) { const L = bank('tessa', 'hl_stats', { x: statLines[si] }, c.wallFrom + 0.3, { I: 0.4, hi: c.wallTo, phase: 'replay' }); if (L) si++; }
    }
  }

  /* ---------------- post: Vince, the reveal, the booth ---------------- */
  {
    const R = md.result || {}, wi = typeof R.winner === 'number' ? R.winner : ids.indexOf(R.winner), li = 1 - wi;
    const scoreW = winnerScore(md, wi);
    let at = Math.max(PTX.post + 3, endT + 4.5);
    const v = (text, o = {}) => { const L = line('vince', text, at, { I: 0.65, kind: 'announce', phase: 'post', pri: 6, grace: 8, hi: PT.end - 1, ...(v2 ? { scene: { name: 'court', side: null, shot: 'result', talk: null } } : {}), ...o }); if (L) at = L.t + L.dur + 0.5; return L; };
    v(round === 'F' ? `Ladies and gentlemen... the result of today's Final.` : `Ladies and gentlemen... the result of this ${ROUND_W[round]}.`);
    v(`Game, set and match... ${String(fullName(wi)).toUpperCase()}! ${scoreSay(scoreW)}.`, { tag: 'reveal', I: 0.75 });
    if (round === 'F') v(`The champion of day ${numWord(day)}... ${String(fullName(wi)).toUpperCase()}! Please come forward to lift the AI Sports trophy!`, { I: 0.8 });
    let t2 = at + 0.3;
    const wrapScene = v2 ? { scene: { name: 'court', side: null, shot: 'wrap', talk: null } } : {};
    const sayP = (who, key, s, o = {}) => { const L = bank(who, key, s, t2, { phase: 'post', hi: PT.end - 1, ...wrapScene, ...o }); if (L) t2 = L.t + L.dur + 0.6; return L; };
    if (v2 && talkCtx) {
      // the winner's on-court interview + the loser's presser (only after Vince's result line), then the wrap
      const f = matchFacts(md, wi, sn, opts);
      t2 = buildInterviews(talkCtx, f, t2 + 1.2, PT.end - 70) + 0.6;
      sayP('hal', 'wr_hal', {}, { I: 0.5 });
      sayP('tessa', 'po_tessa', { A: sn(wi), x: postReason(md, wi, sn) }, { I: 0.45 });
      // the post reel: the moments that decided it, in slow motion (the page drives viewer.replay on out.reel)
      const reel = postReel(md, t2 + 1.5, PT.end - 26);
      if (reel.length) {
        const rs = { scene: { name: 'court', side: null, shot: 'reel', talk: null } };
        const L0 = bank('hal', 'rl_intro', {}, reel[0].wallFrom - 3.2, { I: 0.5, phase: 'post', hi: reel[0].wallFrom + 2, ...rs });
        if (L0) t2 = Math.max(t2, L0.t + L0.dur + 0.4);
        const st = statsUpto(md, P.length - 1), said = new Set();
        const statL = [
          `${sn(0)} ${numWord(st[0].winners)} ${st[0].winners === 1 ? 'winner' : 'winners'}, ${sn(1)} ${numWord(st[1].winners)}`,
          `${numWord(st[wi].aces)} ${st[wi].aces === 1 ? 'ace' : 'aces'} for ${sn(wi)}, ${numWord(st[li].aces)} for ${sn(li)}`,
          ...(st[wi].net >= 4 ? [`at the net, ${sn(wi)} won ${numWord(st[wi].netWon)} of ${numWord(st[wi].net)}`] : []),
          `${numWord(P.length)} points in all`];
        let si = 0;
        reel.forEach((c, n) => {
          const p = P.find(x => x.i === c.i); if (!p) return;
          const d = describePoint(md, p, sn, true);
          let L = null;
          if (!said.has(d)) { said.add(d); L = bank(n % 2 ? 'tessa' : 'hal', n % 2 ? 'rl_clipT' : 'rl_clip', { x: d, s: SET_W[p.set] }, c.wallFrom + 0.4, { I: 0.55, phase: 'post', hi: c.wallTo, ...rs }); }
          if (L) t2 = Math.max(t2, L.t + L.dur + 0.4);
          // a number between clips (the stat sheet)
          if (si < statL.length && c.wallTo - (L ? L.t + L.dur : c.wallFrom) > 5) { const S = bank('tessa', 'rl_stat', { x: statL[si] }, (L ? L.t + L.dur + 0.8 : c.wallFrom + 3), { I: 0.4, phase: 'post', hi: c.wallTo + 1, ...rs }); if (S) { si++; t2 = Math.max(t2, S.t + S.dur + 0.4); } }
        });
        t2 = Math.max(t2, reel[reel.length - 1].wallTo + 0.5);
        out.reel = reel;
      }
      // the next match teaser (a word on each player from the roster: no results ahead of time)
      const nx = opts.next?.players;
      if (round !== 'F' && nx?.length === 2) {
        t2 = Math.max(t2, PT.end - 24);
        sayP('hal', 'po_next', { r: ROUND_W[opts.next.round] || 'next match', x: nx.map(id => nameIn(opts, md, id)).join(' against ') }, { I: 0.55, scene: { name: 'court', side: null, shot: 'next', talk: null } });
        const a = opts.names?.[nx[0]], b = opts.names?.[nx[1]];
        if (a?.styleLabel && b?.styleLabel) sayP('tessa', 'nx_tease', { A: nameIn(opts, md, nx[0]), B: nameIn(opts, md, nx[1]), x: String(a.styleLabel).toLowerCase(), y: String(b.styleLabel).toLowerCase() }, { I: 0.45, scene: { name: 'court', side: null, shot: 'next', talk: null } });
      } else if (round !== 'F' && opts.next?.round) { t2 = Math.max(t2, PT.end - 20); sayP('hal', 'po_nextTbc', { r: ROUND_W[opts.next.round] }, { I: 0.45, scene: { name: 'court', side: null, shot: 'next', talk: null } }); }
      if (round === 'F') sayP('hal', 'po_endDay', { d: numWord(day) }, { I: 0.45 });
      return out.sort((a, b) => a.pt - b.pt);
    } else {
    sayP('hal', 'po_hal', { A: sn(wi) }, { I: 0.7 });
    sayP('tessa', 'po_tessa', { A: sn(wi), x: postReason(md, wi, sn) }, { I: 0.45 });
    sayP('hal', 'po_loser', { B: sn(li) }, { I: 0.4 });
    }
    if (round === 'F') sayP('hal', 'po_endDay', { d: numWord(day) }, { I: 0.45 });
    else if (opts.next?.players?.length === 2) sayP('hal', 'po_next', { r: ROUND_W[opts.next.round] || 'next match', x: opts.next.players.map(id => nameIn(opts, md, id)).join(' against ') }, { I: 0.5 });
    else if (opts.next?.round) sayP('hal', 'po_nextTbc', { r: ROUND_W[opts.next.round] }, { I: 0.45 });
  }
  return out.sort((a, b) => a.pt - b.pt);
}

/* ============================== intensity tags ============================== */
/** a point's tags: the sim's points[i].tags (v2) or derived from the shot data (same rules as the renderer) */
export function tagsOf(p) {
  if (Array.isArray(p.tags)) return new Set(p.tags);
  const T = new Set(), sh = shotsOf(p), ls = sh[sh.length - 1];
  const fin = p.end === 'winner' || p.end === 'forced';
  if (ls && fin && (ls.kind === 'volley' || ls.kind === 'smash' || (ls.kind !== 'serve' && (ls.speed ?? 0) >= 33))) T.add('boom');
  if (sh.some((x, n) => n > 0 && x.kind !== 'serve' && (x.intent === 'approach' || (x.from && Math.abs(x.from[1]) < 6.4)))) T.add('net_rush');
  const rs = sh.filter(x => x.kind !== 'serve' && x.speed != null);
  if (rs.length >= 5) { const a = (rs[0].speed + rs[1].speed) / 2, b = Math.max(...rs.slice(-3).map(x => x.speed)); if (b >= a * 1.15) T.add('escalation'); }
  if ((p.rally ?? sh.length) >= 12) T.add('long_rally');
  if (p.big || p.bp || p.sp || p.mp) T.add('big_point');
  if (ls && p.end === 'winner' && (ls.intent === 'pass' || (ls.opp && Math.abs(ls.opp[1]) < 6.4 && ls.kind !== 'volley' && ls.kind !== 'smash'))) T.add('passing');
  if (sh.some(x => (x.q ?? 0) >= 1.05)) T.add('diving');
  return T;
}

/* ============================== facts for the interviews (v2) ============================== */
function matchFacts(md, wi, sn, opts) {
  const li = 1 - wi, P = md.points || [], R = md.result || {};
  const sets = setsFromMd(md).map(x => [x.g[wi], x.g[li]]);
  const straight = sets.length === 2 && sets.every(x => x[0] > x[1]);
  const st = Array.isArray(md.stats) ? md.stats : null;
  const S = statsUpto(md, P.length - 1);
  const gW = sets.slice(0, 2).reduce((a, x) => a + x[0], 0), gL = sets.slice(0, 2).reduce((a, x) => a + x[1], 0);
  const tbs = sets.slice(0, 2).some(x => Math.max(...x) === 4 && Math.min(...x) === 3);
  const tight = !straight || tbs || gW - gL <= 2;
  const ow = opts.odds?.win, upset = !!(ow && ow[md.players[wi]] != null && ow[md.players[wi]] < 0.42);
  // the turning point: the winner's last break of serve, else a won tiebreak, else the match tiebreak
  let turning = null;
  for (let j = P.length - 1; j >= 0 && !turning; j--) {
    const p = P[j], w = idx(md, p.winner), sv = idx(md, p.server);
    if (w !== wi || p.tb || p.mtb || sv === wi || !gameEnded(md, j)) continue;
    const g = p.score_before.games.slice(); g[w]++;
    const a = g[wi], b = g[li];
    turning = `the break ${a === b ? `to level at ${numWord(a)}-all` : `for ${numWord(a)}-${numWord(b)}`} in the ${SET_W[p.set]} set`;
  }
  if (!turning) { const t = P.find(p => p.tb && idx(md, p.winner) === wi && gameEnded(md, P.indexOf(p))); if (t) turning = `winning the tiebreak in the ${SET_W[t.set]} set`; }
  if (!turning && R.matchTiebreak) turning = 'the start of the match tiebreak. I won the first points and kept pushing';
  // a stat worth asking about, and the plan behind it
  const sw = st?.[wi] || {}, sl = st?.[li] || {};
  const aces = sw.aces ?? S[wi].aces, winners = sw.winners ?? S[wi].winners, ues = sw.ues ?? S[wi].ues, netW = sw.netWon ?? S[wi].netWon, netP = sw.netPts ?? S[wi].net;
  let statQ = null;
  if (aces >= 5) statQ = `${up1(numWord(aces))} aces today`;
  else if (netP >= 8 && netW / netP >= 0.65) statQ = `You won ${numWord(netW)} of ${numWord(netP)} points at the net`;
  else if (winners >= 8 && ues <= winners / 2) statQ = `${up1(numWord(winners))} winners and only ${numWord(ues)} unforced errors`;
  else if ((sw.bpSaved ?? 0) >= 3) statQ = `You saved ${numWord(sw.bpSaved)} break points`;
  const ctx = opts.ctx || {};
  const keys = (ctx.plans?.[wi]?.coach?.keys || ctx.plans?.[wi]?.keys || []).map(x => String(x).replace(/["“”]/g, '').replace(/[.!]+$/, ''));
  const statA = keys[0] ? keys[0].charAt(0).toLowerCase() + keys[0].slice(1) : aces >= 5 ? 'trust the first serve on the big points' : netP >= 8 ? 'come forward and finish at the net' : 'be patient and pick the right ball';
  const fw = ctx.career?.[wi]?.training?.focus || ctx.plans?.[wi]?.coach?.focus || ctx.coaches?.[wi]?.speciality || 'serve';
  // what the loser will work on
  const lfs = sl.firstPct ?? (S[li].fs ? S[li].fsIn / S[li].fs : 0.6), ldf = sl.dfs ?? S[li].dfs;
  const workL = ldf >= 3 ? 'second serve' : lfs < 0.55 ? 'first serve' : (sl.ues ?? S[li].ues) > (sl.winners ?? S[li].winners) ? 'shot selection' : 'return';
  const bpC = sl.bpChances ?? 0, bpWl = sl.bpWon ?? 0;
  const chance = bpC >= 2 && bpWl < bpC ? `I had ${numWord(bpC)} break points and took ${bpWl ? numWord(bpWl) : 'none'}` : null;
  const brokenN = sw.bpWon ?? 0;
  const loserQ = brokenN >= 2 ? `You were broken ${numWord(brokenN)} times` : null;
  const h = ctx.h2h, h2hW = h?.w ? (h.w[wi] || 0) + 1 : 0;
  const inj = [0, 1].map(k => { const x = ctx.career?.[k]?.injury; return x && x.status !== 'out' ? x : null; });
  return { wi, li, straight, tight, upset, turning, statQ, statA, focusW: focusWord(fw), workL, chance, loserQ, h2hW, injury: inj,
    next: opts.nextFor ? { opp: opts.nextFor.oppName || null, roundWord: ROUND_W[opts.nextFor.round] } : null };
}

/* ============================== words about the match ============================== */
const ATTR_W = { serve: 'serve', serveAcc: 'serve placement', return: 'return', fh: 'forehand', bh: 'backhand', volley: 'volley', touch: 'touch', movement: 'movement', stamina: 'stamina', mental: 'nerve' };
function bestAttr(a) { if (!a) return null; const e = Object.entries(a).filter(([k]) => ATTR_W[k]).sort((x, y) => y[1] - x[1])[0]; return e ? [ATTR_W[e[0]], e[1]] : null; }
const STYLE_KEY = { big_server: 'serve', serve_volley: 'net', net_rusher: 'net', aggressive_baseliner: 'power', all_court: 'all', counter_puncher: 'defence', grinder: 'defence', lefty_slicer: 'slice' };
function matchupLine(a, b, sn) {
  const A = STYLE_KEY[a.style] || 'all', B = STYLE_KEY[b.style] || 'all', x = sn(0), y = sn(1);
  const one = (P, Q, n, m) => {
    if (P === 'serve' && Q === 'defence') return `can ${m} get enough serves back to make ${n} play long rallies?`;
    if (P === 'net' && (Q === 'defence' || Q === 'power')) return `${n} will rush the net, so ${m}'s passing shots decide this.`;
    if (P === 'power' && Q === 'defence') return `${n} has to hit through ${m}, and ${m} will make it hit one more ball, every time.`;
    if (P === 'slice' && Q === 'power') return `${n}'s low slice against ${m}'s big swings. Keep it low and ${m} has to lift everything.`;
    if (P === 'serve' && Q === 'serve') return `two big servers. Breaks will be rare, so the tiebreaks may decide it.`;
    return null;
  };
  return one(A, B, x, y) || one(B, A, y, x) || (A === B ? `two similar games, so it comes down to who executes on the big points.` : `whoever imposes their pattern first. ${x} wants it one way, ${y} the other.`);
}
function nameIn(opts, md, id) { const n = titleName(opts.names?.[id]?.name || md.info?.find(x => x.id === id)?.name || id); const parts = String(n).split(/\s+/); return parts.length > 1 ? parts[parts.length - 1] : n; }
function mpSide(md, p) { const sb = p.score_before; return sb.sets[0] >= sb.sets[1] && sb.sets[0] === 1 ? leaderInGame(md, p) : leaderInGame(md, p); }
function spSide(md, p) { return leaderInGame(md, p); }
function leaderInGame(md, p) { const q = p.score_before.points; if (p.tb || p.mtb) return q[0] >= q[1] ? 0 : 1; const sv = idx(md, p.server); return q[sv] >= q[1 - sv] ? sv : 1 - sv; }
/** the score from the winner's side (as Vince reads it) */
function winnerScore(md, wi) {
  const S = setsFromMd(md);
  return S.map(x => `${x.g[wi]}-${x.g[1 - wi]}`);
}
function setsFromMd(md) {
  const R = md.result || {};
  if (Array.isArray(R.sets) && Array.isArray(R.sets[0])) return R.sets.map(g => ({ g }));
  const by = new Map(); for (const p of md.points || []) by.set(p.set, p);
  return [...by.values()].map(p => { const w = idx(md, p.winner); if (p.mtb) { const q = p.score_before.points.slice(); q[w]++; return { g: q }; } const g = p.score_before.games.slice(); g[w]++; return { g }; });
}
function scoreSay(parts) { return parts.map(s => s.split('-').map(n => numWord(+n)).join('-')).join(', '); }
function setReason(md, j, set, w, sn) {
  let bp = [0, 0], aces = [0, 0], ue = [0, 0], win = [0, 0];
  for (let i = 0; i <= j; i++) {
    const p = md.points[i]; if (p.set !== set) continue;
    const pw = idx(md, p.winner), sv = idx(md, p.server);
    if (p.bp && pw !== sv) bp[pw]++;
    if (p.end === 'ace') aces[pw]++;
    if (p.end === 'unforced') ue[1 - pw]++;
    if (p.end === 'winner') win[pw]++;
  }
  const l = 1 - w;
  if (bp[w] > bp[l]) return `${sn(w)} took the break-point chances, ${numWord(bp[w])} converted`;
  if (aces[w] >= 3) return `${numWord(aces[w])} aces from ${sn(w)}`;
  if (ue[l] >= ue[w] + 3) return `${numWord(ue[l])} unforced errors from ${sn(l)}`;
  if (win[w] > win[l]) return `${sn(w)} hitting ${numWord(win[w])} winners to ${numWord(win[l])}`;
  return `a couple of loose points at the wrong time from ${sn(l)}`;
}
function postReason(md, w, sn) {
  const st = Array.isArray(md.stats) ? md.stats : null, l = 1 - w;
  if (st) {
    if ((st[w].bpWon ?? 0) > (st[l].bpWon ?? 0)) return (st[l].bpWon ?? 0) ? `${numWord(st[w].bpWon)} breaks of serve, and only ${numWord(st[l].bpWon)} conceded` : `${numWord(st[w].bpWon)} break${st[w].bpWon === 1 ? '' : 's'} of serve, without dropping serve once`;
    if ((st[w].aces ?? 0) >= 5) return `${numWord(st[w].aces)} aces. That serve was the weapon`;
    if ((st[w].winners ?? 0) > (st[l].winners ?? 0) + 4) return `${numWord(st[w].winners)} winners against ${numWord(st[l].winners)}`;
    if ((st[l].ues ?? 0) > (st[w].ues ?? 0) + 4) return `the errors: ${numWord(st[l].ues)} unforced from ${sn(l)}`;
  }
  return 'cleaner on the big points';
}
/** a short neutral description of a point for the highlights (never names the match winner as such) */
export function postReel(md, from, to) {
  const tl = new Map((md.timeline || []).map(x => [x.i, x])), P = md.points || [];
  if (to - from < 14) return [];
  const sc = (p) => { const T = tagsOf(p); return (p.mp ? 30 : p.sp ? 18 : p.bp ? 12 : 0) + (T.has('boom') ? 14 : 0) + (T.has('passing') ? 9 : 0) + (T.has('escalation') ? 6 : 0) + (T.has('diving') ? 6 : 0) + Math.min(14, p.rally ?? 0) + (p.end === 'winner' ? 3 : 0); };
  const picks = P.filter(p => tl.has(p.i) && !tl.get(p.i).skip && (p.shots || []).length >= 2).map(p => ({ p, s: sc(p) })).sort((a, b) => b.s - a.s || a.p.i - b.p.i).slice(0, 7).map(x => x.p).sort((a, b) => a.i - b.i);
  const out = []; let w = from;
  for (const p of picks) {
    const x = tl.get(p.i), a = Math.max(0, x.t0 - 0.3), b = x.t1 + 0.4, rate = 0.55, len = (b - a) / rate;
    const L = Math.min(len, 18); // long rallies: the end of the point only
    if (w + L > to) break;
    out.push({ i: p.i, from: +Math.max(a, b - L * rate).toFixed(2), to: +b.toFixed(2), rate, wallFrom: +w.toFixed(2), wallTo: +(w + L).toFixed(2) });
    w += L + 2.5;
  }
  return out;
}
function describePoint(md, p, sn, after = false) {
  const w = idx(md, p.winner), ls = lastShot(p), r = p.rally ?? shotsOf(p).length;
  const ctx = p.mp ? ' on match point' : p.sp ? ' on set point' : p.bp ? ' on break point' : p.tb ? ' in the tiebreak' : p.mtb ? ' in the match tiebreak' : '';
  if (p.end === 'ace') return `the ace from ${sn(w)}${ctx}`;
  if (p.end === 'double_fault') return `the double fault${ctx}`;
  if (r >= 10) return `that ${numWord(r)}-shot rally${ctx}`;
  const KW = { fh: 'forehand', bh: 'backhand', volley: 'volley', smash: 'smash', drop: 'drop shot', lob: 'lob', slice: 'slice', serve: 'serve' };
  if (after) {
    // after the result: names and the shot that did it
    const T = tagsOf(p), k = KW[ls?.kind] || 'shot', pi = p.i;
    if (T.has('boom')) return `${sn(w)}'s ${ls?.kind === 'smash' ? 'smash' : 'big volley'} at the net${ctx}`;
    if (T.has('passing')) return `the passing shot from ${sn(w)}${ctx}`;
    if (T.has('diving')) return `${sn(w)} at full stretch${ctx}`;
    if (p.end === 'forced' && ls) return `${sn(w)} forcing the error${ctx || ` at point ${numWord(pi % 100)}`}`;
    if (p.end === 'unforced') return `the error from ${sn(1 - w)}${ctx}`;
    if (p.end === 'winner') return `${sn(w)}'s ${k} winner${ctx}`;
  }
  if (p.end === 'winner' && ls) return `${sn(w)}'s ${KW[ls.kind] || 'winner'}${ctx}`;
  return `the scramble${ctx}`;
}
