// Persistent fighter BRAINS (CONTRACT-V2 §D): memory and learning across fights.
// A brain changes after every fight through learn(), a PURE function of (brain, fight, corner, opponent).
// The whole history is a deterministic chain from a fixed start (see career.js), so every
// visitor computes the same brains. Only + - * / and Math.floor/round/min/max are used.
//
// brain = {
//   id, fights, xp, form: ['W','L',...] (newest first, 5), streak (+wins / -losses),
//   tech: { [tech]: { att, land, dmg } }            decayed counts: what works for ME (technique priors)
//   dossiers: { [oppId]: { meetings, w, l, d, lastCycle, last: {result, method, round, time, detail, cycle},
//               lastPlan, mine: {tech:{att,land}}, his: {td, tdAtt, kicksPerMin, spec, blitz, subAtt},
//               keyHurt: {tech, dmg, round, time}, habits: { habit: 0..1 }, circleDir, notes: [..4] } },
//   styles: { [style]: { n, w, l, tdAgainst } }      scouting by style
//   camp: { focus, text (first person), say (third person), cycle, oppId }, camps: [last 6 camps]
//   attrDelta: { attr: +/- }                         camps, experience and wear (cap ±10, decays 3%/fight)
//   habits: [latent habits], circleDir,
//   history: [ fightSummary, ... last 10 ] (newest first)
// }
// fightSummary = { cycle, oppId, corner, result, method, round, time, detail, title, keyMoments: [{t, text}], stats }

import { Rng } from './rng.js';
import { rollHabits, habitWeights, HABITS, HABIT_DESC } from './agent.js';
import { TECH_NAMES } from './voice.js';

export const ATTR_KEYS = ['power', 'speed', 'stamina', 'chin', 'reach', 'striking', 'kicking', 'clinch', 'wrestling', 'grappling', 'subDefence', 'footwork', 'fightIQ', 'composure', 'aggression', 'heart'];
export const DELTA_CAP = 10;
const DECAY_TECH = 0.88;
const DECAY_ATTR = 0.97;

const r2 = v => Math.round(v * 100) / 100;
const r1 = v => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const tn = t => TECH_NAMES[t] || t;
const clockStr = s => { const m = Math.floor(s / 60), ss = Math.floor(s - m * 60); return m + ':' + (ss < 10 ? '0' : '') + ss; };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// first-person habit descriptions (camp texts)
const HABIT_SELF = {
  jab_drop: 'dropped my hand after the jab', shoot_backed: 'shot every time my back hit the fence', slow_kicks: 'was slow to reset after kicking',
  circle: 'circled the same way every time', chin_combo: 'lifted my chin in combinations', overhand: 'telegraphed the overhand',
  lead_leg: 'did not check leg kicks', bites_feints: 'bit on feints', tired_guard: 'dropped my hands when tired', straight_back: 'backed up in straight lines',
};
const HABIT_FIX_ATTR = { jab_drop: 'striking', shoot_backed: 'wrestling', slow_kicks: 'kicking', circle: 'footwork', chin_combo: 'composure', overhand: 'striking', lead_leg: 'kicking', bites_feints: 'composure', tired_guard: 'stamina', straight_back: 'footwork' };

// camp focus -> attribute gains
const CAMP_GAINS = {
  takedown_defence: { wrestling: 1.3, footwork: 0.3 },
  grappling: { subDefence: 1.3, grappling: 0.5 },
  leg_kick_checks: { kicking: 0.6, footwork: 0.5 },
  head_movement: { footwork: 0.7, composure: 0.5, chin: 0.25 },
  ground_escapes: { grappling: 0.7, wrestling: 0.5 },
  cardio: { stamina: 1.4 },
  striking: { striking: 0.9, speed: 0.3 },
  wrestling: { wrestling: 0.9, grappling: 0.4 },
  power: { power: 0.8 },
  kicks: { kicking: 0.9 },
  acrobatics: { kicking: 0.5, speed: 0.5 },
  fix: { fightIQ: 0.4 },
};
const FOCUS_LABEL = {
  takedown_defence: 'takedown defence', grappling: 'submission defence', leg_kick_checks: 'checking leg kicks', head_movement: 'head movement and defence',
  ground_escapes: 'ground escapes', cardio: 'conditioning', striking: 'sharper striking', wrestling: 'wrestling', power: 'power', kicks: 'kicks', acrobatics: 'acrobatics', fix: 'fixing a habit',
};
export { FOCUS_LABEL };

export function newBrain(profile) {
  const rng = new Rng('brain:v2:' + profile.id);
  return {
    id: profile.id, fights: 0, xp: 0, form: [], streak: 0,
    tech: {}, dossiers: {}, styles: {}, camp: null, camps: [], attrDelta: {},
    habits: rollHabits(profile, rng), circleDir: rng.chance(0.5) ? 1 : -1,
    history: [],
  };
}

// base profile + attrDelta (the profile to pass to simulateFight)
export function profileWith(base, brain) {
  if (!brain || !brain.attrDelta) return base;
  const attrs = {};
  for (const k of ATTR_KEYS) attrs[k] = clamp(r1(base.attrs[k] + (brain.attrDelta[k] || 0)), 1, 99);
  return { ...base, attrs };
}

// a few headline moments from a fight (shared by both fighters' summaries)
export function keyMoments(fight, names) {
  const out = [];
  const rs = fight.roundSecs || 90;
  const at = e => `R${e.round} ${clockStr(e.t - (e.round - 1) * rs)}`;
  for (const e of fight.events) {
    let text = null, w = 0;
    if (e.type === 'knockdown') { text = `${names[e.by]} drops ${names[e.actor]} with a ${tn(e.tech)}`; w = 3; }
    else if (e.type === 'rocked') { text = `${names[e.by]} rocks ${names[e.actor]}`; w = 1; }
    else if (e.type === 'strike' && e.spec && e.outcome === 'landed' && e.dmg >= 7) { text = `${names[e.actor]} lands a ${tn(e.tech)}`; w = 2; }
    else if (e.type === 'takedown' && e.outcome === 'success') { text = `${names[e.actor]} takedown (${tn(e.tech)})`; w = 0.5; }
    else if (e.type === 'gpos' && (e.how === 'reversal' || e.to === 'mount' || e.to === 'back') && e.from) { text = `${names[e.top]} ${e.how === 'reversal' ? 'reverses to top' : e.to === 'mount' ? 'passes to mount' : 'takes the back'}`; w = 0.8; }
    else if (e.type === 'sub_attempt') { text = `${names[e.actor]} ${e.outcome === 'tap' ? 'finishes with' : 'attempts'} a ${tn(e.tech)}`; w = e.outcome === 'tap' ? 3 : 0.6; }
    else if (e.type === 'stoppage') { text = `${names[e.winner]} wins by ${e.method} (${e.detail})`; w = 4; }
    if (text) out.push({ t: e.t, round: e.round, at: at(e), text, w });
  }
  out.sort((a, b) => b.w - a.w || a.t - b.t);
  return out.slice(0, 4).sort((a, b) => a.t - b.t).map(m => ({ t: m.t, text: `${m.at}: ${m.text}` }));
}

// per-corner facts from the event log
function factsFor(fight, me) {
  const op = 1 - me;
  const F = { mine: {}, his: {}, myTd: 0, myTdAtt: 0, hisTd: 0, hisTdAtt: 0, hisSub: 0, hisLegLanded: 0, myLanded: 0, hisLanded: 0, hisKicks: 0, hisSpec: 0, bottomSecs: 0, subTapTech: null };
  let gStart = -1, gBottomMe = false;
  for (const e of fight.events) {
    if (e.type === 'strike') {
      const book = e.actor === me ? F.mine : F.his;
      const s = book[e.tech] || (book[e.tech] = { att: 0, land: 0, dmg: 0 });
      s.att++;
      if (e.outcome === 'landed') { s.land++; s.dmg += e.dmg; if (e.actor === me) F.myLanded++; else { F.hisLanded++; if (e.target === 'legs') F.hisLegLanded++; } }
      if (e.actor === op) { if (e.tech.indexOf('kick') >= 0 || e.tech === 'teep') F.hisKicks++; if (e.spec) F.hisSpec++; }
    } else if (e.type === 'backflip') { if (e.actor === op) F.hisSpec++; }
    else if (e.type === 'takedown') {
      if (e.actor === me) { F.myTdAtt++; if (e.outcome === 'success') F.myTd++; }
      else { F.hisTdAtt++; if (e.outcome === 'success') F.hisTd++; }
    } else if (e.type === 'sub_attempt') { if (e.actor === op) { F.hisSub++; if (e.outcome === 'tap') F.subTapTech = e.tech; } }
    else if (e.type === 'gpos') {
      if (e.from === null) { gStart = e.t; gBottomMe = e.top === op; }
      else if (gStart >= 0 && (e.how === 'reversal' || e.how === 'sweep')) { if (gBottomMe) F.bottomSecs += e.t - gStart; gStart = e.t; gBottomMe = e.top === op; }
    } else if ((e.type === 'stand_up' || e.type === 'round_end' || e.type === 'stoppage') && gStart >= 0) { if (gBottomMe) F.bottomSecs += e.t - gStart; gStart = -1; }
  }
  return F;
}

function bestTech(book, minAtt) {
  let best = null, rate = 0;
  for (const k in book) { const s = book[k]; if (s.att >= minAtt && s.land >= 2 && s.land / s.att > rate) { rate = s.land / s.att; best = k; } }
  return best ? { tech: best, rate, att: book[best].att, land: book[best].land } : null;
}

function addDelta(b, attr, g) {
  const cur = b.attrDelta[attr] || 0;
  // diminishing returns toward the cap
  const eff = g > 0 ? g * (1 - Math.max(0, cur) / (DELTA_CAP + 2)) : g * (1 - Math.max(0, -cur) / (DELTA_CAP + 2));
  b.attrDelta[attr] = r2(clamp(cur + eff, -DELTA_CAP, DELTA_CAP));
}

// learn(brain, fight, corner, oppProfile, meta?) -> newBrain   (pure: the input brain is not modified)
// meta = { cycle, title, names: [redName, blueName], profile (my base profile), moments (keyMoments) }
export function learn(brain, fight, corner, oppProfile, meta = {}) {
  const b = JSON.parse(JSON.stringify(brain));
  const me = corner, op = 1 - corner;
  const res = fight.result;
  const won = res.winner === me, lost = res.winner === op;
  const R = won ? 'W' : lost ? 'L' : 'D';
  const memo = (fight.memory && fight.memory[me]) || { reads: [], fixed: [], unconfirmed: [], exploited: {}, keyHurt: null, plan: null, circleDir: 0 };
  const F = factsFor(fight, me);
  const oppId = oppProfile.id, OPP = oppProfile.name;
  const fin = res.method === 'KO' || res.method === 'TKO' || res.method === 'SUB';
  const mins = Math.max(0.5, fight.duration / 60);
  const rng = new Rng('learn:' + fight.seed + ':' + me);
  const cycle = meta.cycle !== undefined ? meta.cycle : null;

  // ---- career counters
  b.fights++;
  b.xp += 10 + (won ? 15 : 0) + (won && fin ? 10 : 0) + (meta.title ? 10 : 0);
  b.form = [R].concat(b.form).slice(0, 5);
  b.streak = won ? (b.streak > 0 ? b.streak + 1 : 1) : lost ? (b.streak < 0 ? b.streak - 1 : -1) : 0;

  // ---- technique book (decayed): what works for me
  for (const k in b.tech) {
    const s = b.tech[k];
    s.att = r2(s.att * DECAY_TECH); s.land = r2(s.land * DECAY_TECH); s.dmg = r1(s.dmg * DECAY_TECH);
    if (s.att < 0.3) delete b.tech[k];
  }
  for (const k in F.mine) {
    const s = b.tech[k] || (b.tech[k] = { att: 0, land: 0, dmg: 0 });
    s.att = r2(s.att + F.mine[k].att); s.land = r2(s.land + F.mine[k].land); s.dmg = r1(s.dmg + F.mine[k].dmg);
  }

  // ---- opponent dossier
  const d = b.dossiers[oppId] || (b.dossiers[oppId] = { meetings: 0, w: 0, l: 0, d: 0, habits: {}, notes: [] });
  d.meetings++;
  if (won) d.w++; else if (lost) d.l++; else d.d++;
  d.lastCycle = cycle;
  d.last = { result: R, method: res.method, round: res.round, time: res.time, detail: res.detail, cycle };
  d.lastPlan = memo.plan || null;
  d.mine = {};
  for (const k in F.mine) if (F.mine[k].att >= 2) d.mine[k] = { att: F.mine[k].att, land: F.mine[k].land };
  d.his = { td: F.hisTd, tdAtt: F.hisTdAtt, kicksPerMin: r1(F.hisKicks / mins), spec: F.hisSpec, blitz: memo.hisBlitz || 0, subAtt: F.hisSub };
  d.keyHurt = memo.keyHurt && memo.keyHurt.dmg >= 8 ? memo.keyHurt : null;
  // habits: what I saw is believed; what I remembered but could not confirm fades; what he fixed is dropped
  for (const h in d.habits) d.habits[h] = r2(d.habits[h] * 0.8);
  for (const h of memo.unconfirmed || []) if (d.habits[h] !== undefined) d.habits[h] = r2(d.habits[h] * 0.75);
  for (const h of memo.reads || []) d.habits[h] = 1;
  for (const h of memo.fixed || []) delete d.habits[h];
  for (const h in d.habits) if (d.habits[h] < 0.25) delete d.habits[h];
  if (memo.circleDir) d.circleDir = memo.circleDir;
  // notes: plain facts from this fight, newest first
  const notes = [];
  for (const h of memo.reads || []) { if (notes.length >= 2) break; notes.push('He ' + HABIT_DESC[h].replace('{hand}', oppProfile.stance === 'southpaw' ? 'right' : 'left').replace('{dir}', memo.circleDir > 0 ? 'left' : 'right') + '.'); }
  for (const h of memo.fixed || []) notes.push(`He fixed it: he no longer ${HABIT_DESC[h].replace('{hand}', 'lead').replace('{dir}', 'one way')}.`.replace('no longer dropped', 'no longer drops'));
  if (F.hisTd >= 2) notes.push(`He took me down ${F.hisTd} times.`);
  if (d.keyHurt && d.keyHurt.dmg >= 10) notes.push(`He caught me with a ${tn(d.keyHurt.tech)} at ${clockStr(d.keyHurt.time)} of round ${d.keyHurt.round}.`);
  const bt = bestTech(F.mine, 4);
  if (bt && bt.rate >= 0.4) notes.push(`My ${tn(bt.tech)} landed ${Math.round(bt.rate * 100)}% (${bt.land} of ${bt.att}).`);
  if (F.hisSpec >= 3) notes.push(`He threw ${F.hisSpec} spinning or flying techniques. Stay disciplined when he loads up.`);
  if (lost && res.method === 'SUB') notes.push(`He submitted me with a ${tn(F.subTapTech || '')}`.trim() + ` in round ${res.round}.`);
  const seen = {};
  d.notes = notes.slice(0, 3).concat(d.notes || []).filter(n => (seen[n] ? false : (seen[n] = 1))).slice(0, 4);

  // ---- style book (scouting)
  const sb = b.styles[oppProfile.style] || (b.styles[oppProfile.style] = { n: 0, w: 0, l: 0, tdAgainst: 0 });
  sb.tdAgainst = sb.n ? r2(sb.tdAgainst * 0.7 + F.hisTd * 0.3) : F.hisTd;
  sb.n++; if (won) sb.w++; else if (lost) sb.l++;
  if (sb.n > 12) { sb.w = r2(sb.w * 12 / sb.n); sb.l = r2(sb.l * 12 / sb.n); sb.n = 12; }
  sb.w = Math.round(sb.w); sb.l = Math.round(sb.l);

  // ---- camp: chosen from WHY I lost or struggled (or what to sharpen after a win)
  const style = meta.profile ? meta.profile.style : null;
  const cand = [];
  const add = (focus, score, text, say, extra) => cand.push({ focus, score: score + rng.next() * 0.3, text, say, extra });
  const per2 = 120 / Math.max(120, fight.duration || 120); // v3: volume measures per 2 minutes (3/5-round fights)
  if (lost && res.method === 'SUB') add('grappling', 3.2, `Camp was submission defence after the ${tn(F.subTapTech || 'submission')} in round ${res.round} against ${OPP}. Hands home, elbows tight.`, `spent camp on submission defence after being tapped by ${OPP}'s ${tn(F.subTapTech || 'submission')}`);
  if (F.hisTd >= 2 || (F.hisTd >= 1 && lost)) add('takedown_defence', F.hisTd * 1.1 + (lost ? 0.8 : 0), `Camp was all takedown defence after ${OPP} took me down ${F.hisTd} time${F.hisTd > 1 ? 's' : ''}. Sprawl drills, hips heavy.`, `spent camp on takedown defence after ${OPP} took them down ${F.hisTd} time${F.hisTd > 1 ? 's' : ''}`);
  if (F.hisLegLanded * per2 >= 6) add('leg_kick_checks', F.hisLegLanded * per2 / 3.5, `Camp: checking leg kicks. ${OPP} landed ${F.hisLegLanded} on my legs.`, `drilled leg-kick checks after ${OPP} landed ${F.hisLegLanded} leg kicks`);
  if (lost && (res.method === 'KO' || res.method === 'TKO') && res.detail !== 'Leg kicks' && res.detail !== 'Body shots') add('head_movement', 3, `Camp was head movement after the ${res.detail.toLowerCase()} that finished me against ${OPP}. Chin down, hands up.`, `rebuilt their defence after the ${res.detail.toLowerCase()} loss to ${OPP}`);
  if (F.bottomSecs * per2 > 14) add('ground_escapes', F.bottomSecs * per2 / 12, `Camp: escapes. I spent ${Math.round(F.bottomSecs)} seconds under ${OPP}. Bridge, frame, wall-walk.`, `worked on escapes after spending ${Math.round(F.bottomSecs)} seconds under ${OPP}`);
  if (memo.staEnd !== undefined && memo.staEnd < 35) add('cardio', (40 - memo.staEnd) / 9, `Camp was conditioning. I faded against ${OPP}, tank down to ${Math.round(memo.staEnd)}%.`, `went back to conditioning after fading against ${OPP}`);
  let exH = null, exN = 0;
  for (const h in memo.exploited || {}) if (memo.exploited[h] > exN && b.habits.indexOf(h) >= 0) { exN = memo.exploited[h]; exH = h; }
  if (exH && exN >= 2) add('fix', exN * 0.9 + 0.5, `Camp: fixing a leak. ${OPP} punished me ${exN} times because I ${HABIT_SELF[exH]}.`, `worked on a flaw ${OPP} exposed: they ${HABIT_SELF[exH].replace('my ', 'their ')}`, exH);
  if (lost && !fin && F.hisLanded > F.myLanded + 5) add('striking', 1.6, `Camp: sharper striking. ${OPP} outlanded me ${F.hisLanded} to ${F.myLanded}.`, `sharpened their striking after being outlanded ${F.hisLanded}-${F.myLanded} by ${OPP}`);
  if (F.myTdAtt >= 3 && F.myTd === 0) add('wrestling', 1.5, `Camp: wrestling. ${OPP} stuffed all ${F.myTdAtt} of my shots.`, `drilled their wrestling after ${OPP} stuffed all ${F.myTdAtt} shots`);
  if (won) {
    const bt2 = bestTech(F.mine, 4);
    if (fin && (res.method === 'KO' || res.method === 'TKO')) add('power', 1.0, `Camp: power. Building on the ${res.method} of ${OPP}.`, `kept building power after stopping ${OPP}`);
    if (style === 'kung_fu') add('acrobatics', 1.1, `Camp: acrobatics. More spinning, more flying. ${OPP} never saw half of it.`, `spent camp on acrobatics`);
    if (bt2 && /kick|teep/.test(bt2.tech)) add('kicks', 1.0, `Camp: kicks. My ${tn(bt2.tech)} landed ${Math.round(bt2.rate * 100)}% against ${OPP}.`, `sharpened the ${tn(bt2.tech)} that worked against ${OPP}`);
    if (style === 'wrestler' || style === 'bjj') add('wrestling', 0.9, `Camp: chain wrestling. More of what beat ${OPP}.`, `kept drilling wrestling`);
  }
  if (!cand.length) {
    const pool = style === 'kung_fu' ? ['acrobatics', 'kicks', 'cardio'] : style === 'wrestler' || style === 'bjj' ? ['wrestling', 'cardio', 'striking'] : ['striking', 'cardio', 'kicks', 'power'];
    const f = pool[Math.floor(rng.next() * pool.length)];
    add(f, 0.5, `Camp: ${FOCUS_LABEL[f]}. Small gains, every day.`, `put in a steady camp on ${FOCUS_LABEL[f]}`);
  }
  cand.sort((x, y) => y.score - x.score);
  const pick = cand[0];
  b.camp = { focus: pick.focus === 'fix' ? 'fix_' + pick.extra : pick.focus, text: pick.text, say: pick.say, cycle, oppId };
  b.camps = [{ focus: b.camp.focus, cycle, oppId, say: pick.say }].concat(b.camps || []).slice(0, 6);

  // ---- attributes: decay toward base, then camp gains, experience and wear
  for (const k in b.attrDelta) { b.attrDelta[k] = r2(b.attrDelta[k] * DECAY_ATTR); if (Math.abs(b.attrDelta[k]) < 0.02) delete b.attrDelta[k]; }
  const gains = CAMP_GAINS[pick.focus] || {};
  const campMul = lost ? 1.15 : won ? 0.8 : 1;
  for (const k in gains) addDelta(b, k, gains[k] * campMul);
  if (pick.focus === 'fix') {
    addDelta(b, HABIT_FIX_ATTR[pick.extra] || 'fightIQ', 0.5);
    if (rng.next() < 0.65) b.habits = b.habits.filter(h => h !== pick.extra);
  }
  addDelta(b, 'fightIQ', 0.12);
  addDelta(b, 'composure', 0.05);
  if (lost && (res.method === 'KO' || res.method === 'TKO')) { addDelta(b, 'chin', -0.9); addDelta(b, 'heart', 0.15); }
  if (b.fights > 60) addDelta(b, 'speed', -0.03); // mileage
  // v4 rookies: upside attributes grow over their first fights in the division
  if (meta.profile && meta.profile.rookie && b.fights <= 70) for (const k of meta.profile.upside || []) addDelta(b, k, 0.15);
  // habits drift: a fighter with few habits sometimes picks up a new one (keeps dossiers honest)
  if (b.habits.length < 2 || (b.habits.length < 3 && rng.next() < 0.03)) {
    if (meta.profile) {
      const hw = habitWeights(meta.profile);
      const w = HABITS.map(h => (b.habits.indexOf(h) >= 0 ? 0 : hw[h]));
      if (b.habits.length < 1 || rng.next() < 0.5) b.habits.push(HABITS[rng.weightedIndex(w)]);
    }
  }

  // ---- history
  const st = fight.stats[me];
  b.history = [{
    cycle, oppId, corner: me, result: R, method: res.method, round: res.round, time: res.time, detail: res.detail, title: !!meta.title,
    main: !!meta.main, finale: !!meta.finale, season: meta.season, rounds: fight.rounds,
    scorecards: res.scorecards || null, roundCards: res.roundCards || null, judges: res.judges || null,
    keyMoments: meta.moments || [],
    stats: { sig: st.sigLanded, sigAtt: st.sigAtt, kd: st.kdown, td: st.td, tdAtt: st.tdAtt, ctrl: st.ctrlSecs, spec: st.specLanded },
  }].concat(b.history).slice(0, 10);
  return b;
}
