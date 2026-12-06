// AI SPORTS TENNIS show talk (v2 schedule, from day 2): the locker room before the match (player + coach + the courtside
// reporter), the Hal + Tessa desk preview, and after Vince's result the winner's on-court interview and the loser's short
// presser. Deterministic templates driven by the match data, the players' careers and their coaches (no paid API: 24/7).
// Pure + Node-safe. Used by tennis-script.js (buildTennisScript with opts.sched === 2); the banks merge into its TB, so the
// same writer applies: no filled phrase twice in a slot, 4-word phrases spread out.
//
// Slots in the templates: {P} the speaking player (short name), {O} the opponent, {C} the coach's name, {c} the coach's
// short name, {x}/{y} free text, {n}/{m} number words, {r} the round, {d} day.
// Who speaks (lines' `who`, js/audio/tennis-voices.js): rep (Juno Park, reporter), coach0/coach1, player0/player1, hal, tessa.
// Nothing here runs before Vince's result line in the post (the interviews are placed after it by tennis-script.js), and
// nothing before the result names a winner.

export const TALK = {
  /* ---------------- backstage (locker room) ---------------- */
  bs_open: ['Juno Park, backstage. {P} and coach {C} are going through the plan.', 'Juno Park in the locker rooms. {P} is in with coach {C}.', 'Backstage now, with {P} and coach {C}.', 'Juno Park, under Centre Court. {P} and coach {C}, talking tactics.'],
  bs_next: ['Next door: {P} with coach {C}.', 'Across the corridor, {P} and coach {C}.', 'The away room: {P}, and coach {C}.', 'And next door, {P} with coach {C}.'],
  // the coach's plan (structured: focus + keys from the sim data)
  co_plan: ['Today is about one thing: {x}.', 'The plan is simple. {x}.', 'We worked on it all week: {x}.', 'Listen to me. {x}. Do that, and the rest follows.', 'One job today: {x}.', 'Here is the game plan: {x}.'],
  co_key2: ['And {x}.', 'Second thing: {x}.', 'Then, {x}.', 'Also, {x}.', 'Do not forget: {x}.'],
  co_focus: ['This week in training we drilled the {x}. Trust it.', 'We spent the whole week on your {x}. Use it.', 'All that work on the {x}. Today it pays.', 'The {x} has never been better in practice. Show it.'],
  co_injury: ['How is the {x}? Strapped and holding? Good. Do not let it change your swing.', 'The {x} is taped. If it flares up, shorten the points.', 'We nursed that {x} all morning. Trust the tape.'],
  co_rival: ['You know {O}. {x}. Use what we learned last time.', 'We have the data on {O} from the last meeting: {x}.', 'Last time {O} {x}. Not today.'],
  pl_plan: ['Understood. {x}.', 'Plan loaded. {x}.', 'Copy that. {x}.', 'Clear. {x}.', 'Got it. {x}.'],
  pl_ack: ['I am ready.', 'Systems green. Let us go.', 'I feel sharp today.', 'Ready when the court is.', 'Let us get to work.', 'All checks passed. I am good.'],
  rep_q: ['{P}, a quick one before you go out. {x}', 'Quick question, {P}. {x}', '{P}, one thing before you head down the tunnel. {x}', 'One question, {P}. {x}'],
  // the reporter's questions (by context)
  q_rank: ['You come in ranked number {n}. Does that put a target on your back?', 'Number {n} in the rankings this morning. Is that pressure, or fuel?'],
  q_streak: ['{n} wins in a row now. What is working?', 'You are on a run of {n} straight wins. How do you keep it going?'],
  q_slump: ['A tough few days, {n} losses in your last five. What changes today?', 'Results have not gone your way lately. How do you turn it round?'],
  q_h2h: ['You lead {O} {n} to {m} head to head. Does that history matter?', 'It is {n} to {m} in your meetings with {O}. Anything you take from that?'],
  q_h2hBehind: ['{O} has beaten you {n} times out of {m}. How do you flip that?', 'The head to head is against you. {O} leads it. Any revenge in the system today?'],
  q_first: ['First time you have faced {O}. What do you know about them?', 'You have never played {O}. How do you prepare for someone new?'],
  q_injury: ['We saw the strapping on the {x}. How is it?', 'Is the {x} going to be a problem today?'],
  q_style: ['{O} is a {x}. How do you deal with that?', 'You are up against a {x} in {O}. What is the answer?'],
  q_final: ['It is the Final. How are the nerves?', 'One match from the trophy. What is going through your circuits?'],
  // the players' answers (first person, robot voice)
  a_rank: ['The number is just data. The court decides.', 'A target means people are aiming at me. I aim back.', 'I do not look at the rankings before a match. After, maybe.'],
  a_streak: ['Same routine, every day. The coach keeps the plan simple.', 'I just play one point at a time. The streak is not my job.', 'Confidence. And a lot of first serves.'],
  a_slump: ['I reset my weights overnight. New day, new match.', 'Losses teach more than wins. I have learned a lot this week.', 'We changed a few things in training. Today we find out.'],
  a_h2h: ['History does not hit the ball. But it helps.', 'It is nice. It is also yesterday. Today is new.', 'I know their patterns. They know I know.'],
  a_h2hBehind: ['They have had my number. I have been studying it.', 'Records are there to be broken. That is the plan.', 'I lost those matches. I kept the files. Today I use them.'],
  a_first: ['Everything I know is on the scouting feed. The first few games will tell me the rest.', 'New opponent, same tennis. Serve well, move well.', 'I will learn fast. That is what I do.'],
  a_injury: ['It is fine. It is taped. I will not think about it.', 'Ninety percent. That is enough.', 'The {x} is holding. If it hurts, I play shorter points.'],
  a_style: ['Make them play one more ball. Then one more.', 'Stay patient, pick the right ball, go.', 'I have a plan for that. You will see it.'],
  a_final: ['Nervous? A little. That means it matters.', 'I have dreamed of this all day. Well, simulated it.', 'This is why we train. Let us go win a trophy.'],
  bs_tunnel: ['And here they come, down the tunnel. You can hear the crowd from here.', 'That is the call. Down the tunnel they go, past the trophy cabinet.', 'Bags on shoulders, and they are walking. The noise is building up there.', 'Time to go. The tunnel lights are on, and Centre Court is waiting.'],
  bs_toss: ['Back to Hal and Tessa at the desk.', 'Hal, Tessa, over to you.', 'That is it from backstage. Hal?'],

  /* ---------------- the desk (Hal + Tessa) ---------------- */
  dk_open: ['Thanks, Juno. Hal Brennan here with Tessa Quill at the desk. Day {d}, the {r}.', 'Lovely stuff from the locker rooms. Welcome to the desk: Hal Brennan, with Tessa Quill. Day {d}, and the {r}.', 'Juno, thank you. Good to have you with us. Hal Brennan and Tessa Quill, and we are building up to the {r}.'],
  dk_openF: ['Thanks, Juno. It is Final time! Hal Brennan and Tessa Quill at the desk, and one trophy left on day {d}.', 'Juno, thank you. Welcome to the desk for the Final of day {d}.'],
  dk_rank: ['{P} comes in at number {n} in the rankings, {x}.', 'In the rankings, {P} sits at number {n}, {x}.', 'Ranking check: {P} at number {n}, {x}.'],
  dk_rank0: ['{P} comes in ranked number {n}.', 'Number {n} in the rankings this morning: {P}.'],
  dk_form: ['Form guide for {P}: {x}.', 'Recent results for {P}: {x}.', '{P}\'s last few: {x}.'],
  dk_h2h: ['These two have met {n} times. {x}.', 'Head to head: {x}, from {n} meetings.', 'A real rivalry now: {n} meetings, {x}.'],
  dk_h2hNone: ['First ever meeting between these two.', 'They have never played each other. Everything is new.'],
  dk_rivalry: ['This one has history, Hal. The last time they met, {x}.', 'Remember the last meeting? {x}. They will both remember.'],
  dk_injury: ['A fitness note: {P} is carrying a {x} and is playing with it strapped.', 'Worth knowing: {P} has a minor {x}. Watch the movement early.'],
  dk_train: ['In training this week, coach {C} had {P} working on the {x}.', 'Coach {C}\'s focus for {P} this week: the {x}.', 'The training log says {P} has been drilling the {x} with coach {C}.'],
  dk_trainWhy: ['The reason, from the coach\'s notes: {x}.', 'Why? {x}, according to the scouting.', 'The thinking behind it: {x}.'],
  dk_coach: ['Coach {C} is a {x} specialist, and you can see it in {P}\'s game.', '{P}\'s coach, {C}, is known for {x}. That shows in the plan.'],
  dk_keys: ['Keys to the match for me: {x}.', 'Three things to watch: {x}.', 'What decides it? I would say {x}.'],
  dk_titles: ['{P} has {n} titles already.', '{n} titles on the shelf for {P}.', 'Already {n} trophies in the cabinet for {P}.'],
  dk_bets: ['Predictions lock when the players walk out. Get yours in now.', 'Last call for predictions: they lock at the walkout.', 'A few seconds left to get your predictions in before the walkout.'],

  /* ---------------- post: the winner's on-court interview ---------------- */
  iv_open: ['{P}, congratulations. How does that feel?', 'Well played, {P}. Talk us through it.', '{P}, many congratulations. What a match. How are you feeling?', 'Congratulations, {P}! Tell us how that one felt.'],
  iv_openF: ['{P}, champion of day {d}! How does that feel?', 'The trophy is yours, {P}! What does this mean?'],
  // the feeling, by margin / upset / temper
  a_fe_easy: ['It felt smooth. Everything we planned, it worked.', 'Very clean today. The plan ran from the first point.', 'Honestly, I felt in control from the start.'],
  a_fe_tight: ['Exhausting. My fans are still spinning.', 'That was close. Too close. I am happy, and a bit tired.', 'Every point was a fight. I am proud I stayed in it.'],
  a_fe_upset: ['Nobody gave me a chance. I gave myself one.', 'They said I was the underdog. I read that as data, not destiny.', 'I love proving the numbers wrong.'],
  a_fe_fire: ['YES! I wanted that so much!', 'What a feeling! I could serve another hundred aces!'],
  a_fe_ice: ['A good result. Now I recharge.', 'Satisfied. Not excited. There is more to do.'],
  a_fe_showman: ['Did you enjoy the show? I did!', 'That one was for the crowd. Thank you, Centre Court!'],
  a_fe_nerdy: ['My win probability was below fifty at one point. I enjoyed fixing that.', 'Statistically, that was very satisfying.'],
  iv_turn: ['When did it turn for you?', 'Where did the match swing?', 'Was there one moment that changed it?'],
  a_turn: ['{x}. After that I felt it.', 'Honestly? {x}. That was the moment.', '{x}. I knew then I could do it.', 'I think {x}. Everything got easier after.'],
  iv_stat: ['{x}. Was that the plan?', 'The numbers say {x}. Talk about that.', '{x}. Is that what won it?'],
  a_stat: ['Yes. Coach {C} told me: {y}. I listened.', 'That was the plan from the locker room. {y}.', 'Exactly what we drilled. {y}.', 'We saw it in the scouting. {y}.'],
  iv_coach: ['A word for your coach, {C}?', 'How much of this is down to coach {C}?'],
  a_coach: ['Everything. {C} sees things I cannot. The {x} work this week made the difference.', '{C} rebuilt my {x} this week. Today you saw why.', 'Coach {C} is the brain behind the brain. The {x} drills paid off.'],
  iv_rival: ['That is {n} wins over {O} now. Is this a rivalry?', 'You and {O} again. What is it about this matchup?'],
  a_rival: ['{O} makes me better. I respect that machine a lot.', 'Every time we play I learn something. Today I learned more.', 'It is a rivalry. They will want revenge. Good.'],
  iv_injury: ['You were carrying the {x}. How did it hold up?', 'Any problems with the {x} out there?'],
  a_injuryW: ['It held. I did not think about it once the ball was in play.', 'A little sore. Ice, rest, and I am ready tomorrow.'],
  iv_next: ['Next up, {x}. What do you expect?', 'You play {x} next. Thoughts?', 'Looking ahead: {x}. Ready?'],
  iv_nextTbc: ['The next round is coming. Do you care who you play?', 'Do you watch the next match to see who you get?'],
  a_next: ['I will watch the replay tonight and make a plan with {C}.', 'A new opponent, a new plan. I love that part.', 'Recharge first. Then we study.', 'Whoever it is, I will be ready.'],
  a_nextF: ['There is no next today. Only the trophy.', 'Next? Tomorrow. Tonight I celebrate.'],
  iv_close: ['Congratulations again. Enjoy it.', 'Well played. Thank you, {P}.', 'Enjoy the moment, {P}. Congratulations.'],
  /* ---------------- post: the loser's short presser ---------------- */
  pr_open: ['Now to the press room. {P}, tough day. What happened?', 'In the press room, {P}. Hard one to take. Your thoughts?', 'A quick word with {P} in the press room. What went wrong today?'],
  a_pr_close: ['Small margins. A few points here and there. I will review them tonight.', 'I had my chances. {x}. That is tennis.', 'Close. Very close. It will hurt for a while.'],
  a_pr_heavy: ['I was not good enough today. {O} was better. Simple.', 'Nothing worked. I need to go back to the drawing board with {C}.', 'A bad day. They happen. I will be back.'],
  a_pr_fire: ['I am angry. I wanted that one. I will use it.', 'Frustrated. Very frustrated. But tomorrow is another draw.'],
  a_pr_ice: ['A loss is just information. I have a lot of information now.', 'It is fine. The next match matters more.'],
  pr_why: ['{x}. What will you work on?', 'What will you change after this one?', 'What is the first thing you fix after this?'],
  a_pr_work: ['The {x}. Coach {C} already has a drill ready, I am sure.', 'Back to the practice court. The {x} needs work.', 'We look at the {x} first thing tomorrow.'],
  pr_injury: ['Did the {x} affect you?', 'Was the {x} a factor?'],
  a_pr_injury: ['I will not make excuses. It was there, but so was my opponent.', 'A little. I could not push off like I wanted. Rest now.'],
  pr_close: ['Thank you, {P}. Back to Hal and Tessa.', 'Thanks, {P}. Over to the desk.'],
  /* ---------------- post: the wrap ---------------- */
  wr_hal: ['Great to hear from both of them. Tessa, your verdict?', 'Honest words from both camps. Tessa?', 'Two very different moods there. What did you make of it, Tessa?'],
};

/* ============================== data helpers ============================== */
const NUMW = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export const nw = (n) => { n = Math.round(+n); if (!(n >= 0) || n > 99) return String(n); if (n <= 20) return NUMW[n]; return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + NUMW[n % 10] : ''); };
const FOCUS_W = { serve: 'serve', serveAcc: 'serve placement', return: 'return', fh: 'forehand', bh: 'backhand', volley: 'volleys', touch: 'touch at the net', movement: 'footwork', stamina: 'fitness', mental: 'big-point nerve', net: 'net game', tactics: 'tactics', fitness: 'fitness' };
export const focusWord = (f) => FOCUS_W[f] || String(f || 'serve').replace(/_/g, ' ');
const SPEC_W = { serve: 'serving', fitness: 'fitness', mental: 'the mental side', tactics: 'tactics', net: 'net play' };
export const specWord = (s) => SPEC_W[s] || String(s || 'tactics');
const KEY_W = {
  big_server: ['land first serves on the big points', 'serve wide in the deuce court', 'keep the service games short'],
  serve_volley: ['come in behind the serve', 'take the volley early', 'make the opponent pass from low'],
  net_rusher: ['approach on anything short', 'close the net fast', 'finish at the net'],
  aggressive_baseliner: ['step inside the baseline', 'hit through the court with the forehand', 'take time away early in the rally'],
  counter_puncher: ['make one more ball', 'use the pace coming in', 'pass when they come forward'],
  grinder: ['make the rallies long', 'heavy topspin to the backhand', 'win the physical battle late'],
  lefty_slicer: ['slice wide to the ad court', 'keep the ball low', 'change the rhythm with the slice'],
  all_court: ['mix it up', 'pick the right moment to come in', 'serve and move forward on big points'],
};
/** two short plan keys for a player from the style (fallback when the sim gives no structured plan) */
export function styleKeys(style, rand = Math.random) { const a = (KEY_W[style] || KEY_W.all_court).slice(); const i = Math.floor(rand() * a.length); const j = (i + 1 + Math.floor(rand() * (a.length - 1))) % a.length; return [a[i], a[j]]; }
const cleanQuote = (s) => String(s || '').replace(/["“”]/g, '').replace(/[.!]+$/, '').trim();
const lc1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const formStr = (f) => { if (!f) return null; const a = Array.isArray(f) ? f : String(f).split(''); if (!a.length) return null; const w = a.filter(x => x === 'W').length; return `${nw(w)} win${w === 1 ? '' : 's'} from the last ${nw(a.length)}`; };
const lastRun = (f) => { const a = Array.isArray(f) ? f : String(f || '').split(''); if (!a.length) return { k: null, n: 0 }; const k = a[a.length - 1]; let n = 0; for (let i = a.length - 1; i >= 0 && a[i] === k; i--) n++; return { k, n }; };

/* ============================== segment builders ============================== */
/**
 * The locker room (programme clock -210..-120). c = the builder context from tennis-script.js:
 *   { say(who, bank, slots, at, o) -> line|null, raw(who, text, at, o) -> line|null, sn(k), fullName(k), info(k), rand,
 *     ctx (opts.ctx: coaches, career, h2h, plans), md, opts, round, day, PT2 }
 * Each line gets scene info (line.scene = { name, side, shot, talk }) so the page drives TRENDER's viewer.
 */
export function buildBackstage(c) {
  const { ctx = {}, sn, info, rand, round, PT2 } = c;
  const start = PT2.backstage, end = PT2.desk;
  const half = [start + 1.5, start + 41];        // side 0's room, side 1's room
  const tunnelAt = end - 10.5;                   // the walk down the tunnel
  const coachName = (k) => ctx.coaches?.[k]?.name || 'the coach';
  for (const k of [0, 1]) {
    const o = 1 - k, P = sn(k), O = sn(o), C = coachName(k);
    const lim = k === 0 ? half[1] - 1 : tunnelAt - 1;
    let at = half[k];
    const sc = (shot, talk) => ({ name: 'backstage', side: k, shot, talk });
    const go = (who, bank, s, o2 = {}) => { const L = c.say(who, bank, s, at, { hi: lim, phase: 'backstage', scene: sc(o2.shot || 'two', o2.talk ?? null), ...o2 }); if (L) at = L.t + L.dur + (o2.gap ?? 0.5); return L; };
    go('rep', k === 0 ? 'bs_open' : 'bs_next', { P: c.fullName(k), C }, { I: 0.45, shot: 'wide', talk: null, cap: { name: 'Juno Park' } });
    // the coach's plan: structured keys (sim) or the style's keys
    const plan = ctx.plans?.[k] || {};
    const coachKeys = (plan.coach?.keys?.length ? plan.coach.keys : plan.keys?.length ? plan.keys : styleKeys(info(k).style, rand)).map(cleanQuote).filter(Boolean);
    const coachWho = 'coach' + k, playerWho = 'player' + k;
    const ccap = { name: C, role: `Coach of ${P}` }, pcap = { name: c.fullName(k), role: 'Player' };
    if (coachKeys[0]) go(coachWho, 'co_plan', { x: lc1(coachKeys[0]) }, { I: 0.45, shot: 'coach', talk: 'coach', cap: ccap });
    const car = ctx.career?.[k] || {};
    const inj = car.injury && car.injury.status !== 'out' ? car.injury : null;
    const focus = plan.coach?.focus || car.training?.focus || null;
    // the player's own plan (the sim's game plan thought, first person)
    const pl = (c.md.thoughts || []).find(t => t.kind === 'plan' && (typeof t.player === 'number' ? t.player : c.md.players.indexOf(t.player)) === k);
    if (pl) go(playerWho, 'pl_plan', { x: cleanQuote(pl.text) }, { I: 0.35, shot: 'player', talk: 'player', cap: pcap });
    else go(playerWho, 'pl_ack', {}, { I: 0.35, shot: 'player', talk: 'player', cap: pcap });
    // the reporter's quick question: the most interesting context first
    const h = ctx.h2h || null, hw = h?.w ? h.w[k] : 0, hl = h?.w ? h.w[o] : 0;
    const run = lastRun(car.form);
    const Q = [];
    if (round === 'F') Q.push(['q_final', {}, 'a_final', {}]);
    if (inj) Q.push(['q_injury', { x: inj.part }, 'a_injury', { x: inj.part }]);
    if (h && hw + hl >= 2 && hw > hl) Q.push(['q_h2h', { O, n: nw(hw), m: nw(hl) }, 'a_h2h', {}]);
    if (h && hw + hl >= 2 && hl > hw) Q.push(['q_h2hBehind', { O, n: nw(hl), m: nw(hw + hl) }, 'a_h2hBehind', {}]);
    if (run.k === 'W' && run.n >= 3) Q.push(['q_streak', { n: nw(run.n) }, 'a_streak', {}]);
    if (Array.isArray(car.form) || typeof car.form === 'string') { const f = Array.isArray(car.form) ? car.form : car.form.split(''); const ls = f.filter(x => x === 'L').length; if (f.length >= 4 && ls >= 3) Q.push(['q_slump', { n: nw(ls) }, 'a_slump', {}]); }
    if (car.rank && car.rank <= 3) Q.push(['q_rank', { n: nw(car.rank) }, 'a_rank', {}]);
    if (!h || hw + hl === 0) Q.push(['q_first', { O }, 'a_first', {}]);
    if (info(o).styleLabel) Q.push(['q_style', { O, x: String(info(o).styleLabel).toLowerCase() }, 'a_style', {}]);
    for (const [qb, qs, ab, as] of Q) {
      if (at > lim - 12) break; // no question without room for the answer
      const q = c.choose('rep_q', { P, x: c.fillBank(qb, qs) });
      if (!q) continue;
      const L = c.raw('rep', q.text, at, { I: 0.45, hi: lim, phase: 'backstage', scene: sc('interviewer', 'interviewer'), cap: { name: 'Juno Park' } });
      if (!L) break;
      const at0 = at; at = L.t + L.dur + 0.4;
      if (!go(playerWho, ab, as, { I: 0.4, shot: 'player', talk: 'player', cap: pcap })) { c.drop(L); at = at0; break; } // never a question without its answer
      c.keep(q);
      break;
    }
    // the coach's send-off (if there is room): the injury, else this week's training focus, else the second key
    // (alternating: side 0 hears the training focus, side 1 the second key, so the rooms sound different; the injury first)
    if (at > lim - 4) { /* no room */ } else if (inj) go(coachWho, 'co_injury', { x: inj.part || 'wrist' }, { I: 0.35, shot: 'coach', talk: 'coach', cap: ccap });
    else if (focus && (k === 0 || !coachKeys[1])) go(coachWho, 'co_focus', { x: focusWord(focus) }, { I: 0.4, shot: 'coach', talk: 'coach', cap: ccap });
    else if (coachKeys[1]) go(coachWho, 'co_key2', { x: lc1(coachKeys[1]) }, { I: 0.4, shot: 'coach', talk: 'coach', cap: ccap });
  }
  let at = tunnelAt;
  const L = c.say('rep', 'bs_tunnel', {}, at, { I: 0.55, hi: end - 3, phase: 'backstage', scene: { name: 'tunnel', side: null, shot: 'wide', talk: null }, cap: { name: 'Juno Park' } });
  if (L) at = L.t + L.dur + 0.4;
  c.say('rep', 'bs_toss', {}, at, { I: 0.4, hi: end - 0.3, phase: 'backstage', scene: { name: 'tunnel', side: null, shot: 'wide', talk: null }, cap: { name: 'Juno Park' } });
}

/** the desk preview (Hal + Tessa) -120..-30: form, rankings, rivalry, injury, the coaching focus, keys; bets close */
export function buildDesk(c, preview) {
  const { ctx = {}, sn, info, round, day, PT2 } = c;
  const HI = PT2.walkout - 3;
  let at = PT2.desk + 0.8;
  const scene = { name: 'court', side: null, shot: 'desk', talk: null };
  const go = (who, bank, s, o = {}) => { const L = c.say(who, bank, s, at, { phase: 'desk', hi: HI, scene, ...o }); if (L) at = L.t + L.dur + (o.gap ?? 0.7); return L; };
  go('hal', round === 'F' ? 'dk_openF' : 'dk_open', { d: nw(day), r: c.roundWord }, { I: 0.5 });
  // the existing preview content (tape, weapon, plan, matchup, pick) fills the middle, interleaved with career talk
  const car = ctx.career || [];
  for (const k of [0, 1]) {
    const P = sn(k), cr = car[k] || {};
    if (at > HI - 40) break;
    if (cr.rank && cr.points) go('tessa', 'dk_rank', { P, n: nw(cr.rank), x: `on ${cr.points} ranking points` }, { I: 0.4 });
    else if (cr.rank) go('tessa', 'dk_rank0', { P, n: nw(cr.rank) }, { I: 0.4 });
    const fs = formStr(cr.form); if (fs) go('tessa', 'dk_form', { P, x: fs }, { I: 0.4 });
    if (cr.titles >= 1 && at < HI - 30) go('hal', 'dk_titles', { P, n: nw(cr.titles) }, { I: 0.45 });
    if (cr.injury && cr.injury.status !== 'out' && at < HI - 25) go('tessa', 'dk_injury', { P, x: cr.injury.part || 'niggle' }, { I: 0.4 });
    const coach = ctx.coaches?.[k];
    const focus = ctx.plans?.[k]?.coach?.focus || cr.training?.focus;
    if (coach && focus && at < HI - 25) { go('tessa', 'dk_train', { P, C: coach.name, x: focusWord(focus) }, { I: 0.4 }); if (cr.training?.why && at < HI - 22) go('tessa', 'dk_trainWhy', { x: lc1(cleanQuote(cr.training.why)) }, { I: 0.35 }); }
    else if (coach?.speciality && at < HI - 25) go('tessa', 'dk_coach', { P, C: coach.name, x: specWord(coach.speciality) }, { I: 0.4 });
  }
  const h = ctx.h2h;
  if (h && at < HI - 20) {
    const n = (h.w?.[0] || 0) + (h.w?.[1] || 0);
    if (n > 0) {
      const lead = h.w[0] === h.w[1] ? `all square at ${nw(h.w[0])} each` : `${sn(h.w[0] > h.w[1] ? 0 : 1)} leads ${nw(Math.max(...h.w))} to ${nw(Math.min(...h.w))}`;
      go('hal', 'dk_h2h', { n: nw(n), x: lead }, { I: 0.45 });
      if (h.last?.text && at < HI - 18) go('tessa', 'dk_rivalry', { x: lc1(cleanQuote(h.last.text)) }, { I: 0.45 });
    } else go('hal', 'dk_h2hNone', {}, { I: 0.4 });
  }
  at = preview(at, HI); // tape / matchup / pick from tennis-script.js (returns the new cursor)
  at = Math.max(at, HI - 9);
  go('hal', 'dk_bets', {}, { I: 0.55, pri: 5 });
}

/**
 * The post-result talk: the winner's on-court interview, the loser's presser, the wrap. Starts at `from` (after Vince's
 * reveal line). f = match facts from tennis-script.js:
 *   { wi, li, straight, tight, upset, margin, turning (text), statQ, statA, focusW, focusL (training focus words), workL,
 *     h2hW (wins of the winner over the loser incl. today), injury: [inj|null, inj|null], next: { opp (name) | null, final } }
 * Returns the cursor after the last line.
 */
export function buildInterviews(c, f, from, hi) {
  const { ctx = {}, sn, info, round, day } = c;
  let at = from;
  const W = f.wi, Lo = f.li, P = sn(W), O = sn(Lo);
  const Cw = ctx.coaches?.[W]?.name || 'my coach', Cl = ctx.coaches?.[Lo]?.name || 'my coach';
  const iv = { name: 'interview', side: W, setting: 'court' }, pr = { name: 'interview', side: Lo, setting: 'presser' };
  const capW = { name: c.fullName(W), role: 'Winner' }, capL = { name: c.fullName(Lo), role: 'Press room' }, capR = { name: 'Juno Park' };
  const go = (who, bank, s, sc, o = {}) => { const L = c.say(who, bank, s, at, { phase: 'post', hi, scene: sc, pri: 5, grace: 6, ...o }); if (L) at = L.t + L.dur + (o.gap ?? 0.85); return L; };
  const pw = 'player' + W, pl = 'player' + Lo;
  const temper = (k) => info(k).temper || null;
  // the winner, on court
  go('rep', round === 'F' ? 'iv_openF' : 'iv_open', { P, d: nw(day) }, { ...iv, shot: 'interviewer', talk: 'interviewer' }, { I: 0.6, cap: capR });
  const feel = f.upset ? 'a_fe_upset' : f.tight ? 'a_fe_tight' : 'a_fe_easy';
  const tW = temper(W), tb = tW && TALK['a_fe_' + tW] && c.rand() < 0.5 ? 'a_fe_' + tW : feel;
  go(pw, tb, {}, { ...iv, shot: 'player', talk: 'player' }, { I: 0.55, cap: capW });
  if (f.turning) {
    go('rep', 'iv_turn', {}, { ...iv, shot: 'interviewer', talk: 'interviewer' }, { I: 0.45, cap: capR });
    go(pw, 'a_turn', { x: f.turning }, { ...iv, shot: 'player', talk: 'player' }, { I: 0.45, cap: capW });
  }
  if (f.statQ && at < hi - 70) {
    go('rep', 'iv_stat', { x: f.statQ }, { ...iv, shot: 'interviewer', talk: 'interviewer' }, { I: 0.45, cap: capR });
    go(pw, 'a_stat', { C: Cw, y: f.statA }, { ...iv, shot: 'player', talk: 'player' }, { I: 0.45, cap: capW });
  }
  if (f.h2hW >= 2 && at < hi - 62) {
    go('rep', 'iv_rival', { n: nw(f.h2hW), O }, { ...iv, shot: 'interviewer', talk: 'interviewer' }, { I: 0.45, cap: capR });
    go(pw, 'a_rival', { O }, { ...iv, shot: 'player', talk: 'player' }, { I: 0.45, cap: capW });
  } else if (f.injury?.[W] && at < hi - 62) {
    go('rep', 'iv_injury', { x: f.injury[W].part }, { ...iv, shot: 'interviewer', talk: 'interviewer' }, { I: 0.4, cap: capR });
    go(pw, 'a_injuryW', {}, { ...iv, shot: 'player', talk: 'player' }, { I: 0.4, cap: capW });
  } else if (ctx.coaches?.[W] && at < hi - 62) {
    go('rep', 'iv_coach', { C: Cw }, { ...iv, shot: 'interviewer', talk: 'interviewer' }, { I: 0.45, cap: capR });
    go(pw, 'a_coach', { C: Cw, x: f.focusW || 'serve' }, { ...iv, shot: 'player', talk: 'player' }, { I: 0.45, cap: capW });
  }
  if (round !== 'F' && at < hi - 55) {
    if (f.next?.opp) go('rep', 'iv_next', { x: `${f.next.opp} in the ${f.next.roundWord || 'next round'}` }, { ...iv, shot: 'interviewer', talk: 'interviewer' }, { I: 0.45, cap: capR });
    else go('rep', 'iv_nextTbc', {}, { ...iv, shot: 'interviewer', talk: 'interviewer' }, { I: 0.45, cap: capR });
    go(pw, 'a_next', { C: Cw }, { ...iv, shot: 'player', talk: 'player' }, { I: 0.45, cap: capW });
  } else if (round === 'F') go(pw, 'a_nextF', {}, { ...iv, shot: 'player', talk: 'player' }, { I: 0.5, cap: capW });
  go('rep', 'iv_close', { P }, { ...iv, shot: 'two', talk: 'interviewer' }, { I: 0.45, cap: capR, gap: 1.2 });
  // the loser, press room
  if (at < hi - 30) {
    go('rep', 'pr_open', { P: O }, { ...pr, shot: 'interviewer', talk: 'interviewer' }, { I: 0.4, cap: capR });
    const tL = temper(Lo);
    const pb = tL === 'fire' || tL === 'ice' ? (c.rand() < 0.5 ? 'a_pr_' + tL : f.tight ? 'a_pr_close' : 'a_pr_heavy') : f.tight ? 'a_pr_close' : 'a_pr_heavy';
    go(pl, pb, { x: f.chance || 'I could not take them', O: P, C: Cl }, { ...pr, shot: 'player', talk: 'player' }, { I: 0.35, cap: capL });
    if (f.injury?.[Lo] && at < hi - 18) {
      go('rep', 'pr_injury', { x: f.injury[Lo].part }, { ...pr, shot: 'interviewer', talk: 'interviewer' }, { I: 0.35, cap: capR });
      go(pl, 'a_pr_injury', {}, { ...pr, shot: 'player', talk: 'player' }, { I: 0.35, cap: capL });
    } else if (at < hi - 18) {
      go('rep', 'pr_why', { x: f.loserQ || '', O: P }, { ...pr, shot: 'interviewer', talk: 'interviewer' }, { I: 0.35, cap: capR });
      go(pl, 'a_pr_work', { x: f.workL || 'serve', C: Cl }, { ...pr, shot: 'player', talk: 'player' }, { I: 0.35, cap: capL });
    }
    go('rep', 'pr_close', { P: O }, { ...pr, shot: 'interviewer', talk: 'interviewer' }, { I: 0.35, cap: capR, gap: 0.8 });
  }
  return at;
}
