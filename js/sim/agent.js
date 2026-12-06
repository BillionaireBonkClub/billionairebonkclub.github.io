// FighterAgent: one independent AI per fighter.
// Owns: its own RNG stream, noisy perception (scaled by fightIQ), memory (what lands,
// what hurts, the opponent's habits), personality-weighted utility scoring of options,
// an adaptive game plan, and between-round corner advice. Agents never share state;
// the engine only hands each one the observable world (obs) and the public event feed.
//
// v2: range fighting with blitz entries + exits, stop-kicks on the opponent's entry,
// kung fu + spectacular techniques chosen by risk/reward, a positional ground game,
// and a persistent BRAIN (brain.js): technique priors from what worked for me, the
// opponent dossier (habits, what hurt me, what landed), the style book and the camp
// focus set the starting plan and emit specific, truthful memory thoughts.
//
// Determinism: only + - * / sqrt abs min max floor. No trig, no Math.random.
//
// v6 (CONTRACT-V6 §3, Season 4+; Season 3 runs the frozen js/sim/engines/s3/): an optional COACH game plan (js/sim/coach.js,
// integer knobs only, never free text) sets the starting plan, the range, pace, lead/counter balance, target mix, takedown /
// clinch / flash appetite, 2-4 tactics and round-by-round adjustments. A default plan ({ default: true }) = no coach.

import { ACTIONS } from './actions.js';
import { line, planLine, TECH_NAMES } from './voice.js';
import { isDefault as isDefaultPlan, planPhrases } from './coach.js';

// ---------------------------------------------------------------- combos
// tags: punch kick power body legs flashy wrestle jab spec
const COMBOS = {
  jab:              { seq: [['jab', 'head']], tags: ['punch', 'jab'] },
  double_jab:       { seq: [['jab', 'head'], ['jab', 'head']], tags: ['punch', 'jab'] },
  jab_body:         { seq: [['jab', 'body']], tags: ['punch', 'jab', 'body'] },
  one_two:          { seq: [['jab', 'head'], ['cross', 'head']], tags: ['punch'] },
  one_two_hook:     { seq: [['jab', 'head'], ['cross', 'head'], ['hook', 'head']], tags: ['punch', 'power'] },
  one_two_leg:      { seq: [['jab', 'head'], ['cross', 'head'], ['leg_kick', 'legs']], tags: ['punch', 'kick', 'legs'] },
  one_two_body_kick:{ seq: [['jab', 'head'], ['cross', 'head'], ['body_kick', 'body']], tags: ['punch', 'kick', 'body'] },
  jab_body_cross:   { seq: [['jab', 'head'], ['cross', 'body']], tags: ['punch', 'body'] },
  body_head_hook:   { seq: [['hook', 'body'], ['hook', 'head']], tags: ['punch', 'body', 'power'] },
  hook_cross:       { seq: [['hook', 'head'], ['cross', 'head']], tags: ['punch', 'power'] },
  cross_hook_cross: { seq: [['cross', 'head'], ['hook', 'head'], ['cross', 'head']], tags: ['punch', 'power'] },
  jab_overhand:     { seq: [['jab', 'head'], ['overhand', 'head']], tags: ['punch', 'power'] },
  overhand:         { seq: [['overhand', 'head']], tags: ['punch', 'power'] },
  rear_hook:        { seq: [['rear_hook', 'head']], tags: ['punch', 'power'] },
  hook_rear_hook:   { seq: [['hook', 'head'], ['rear_hook', 'head']], tags: ['punch', 'power'] },
  uppercut_hook:    { seq: [['uppercut', 'head'], ['hook', 'head']], tags: ['punch', 'power'] },
  leg_kick:         { seq: [['leg_kick', 'legs']], tags: ['kick', 'legs'] },
  calf_kick:        { seq: [['calf_kick', 'legs']], tags: ['kick', 'legs'] },
  jab_calf:         { seq: [['jab', 'head'], ['calf_kick', 'legs']], tags: ['punch', 'kick', 'legs', 'jab'] },
  cross_leg:        { seq: [['cross', 'head'], ['leg_kick', 'legs']], tags: ['punch', 'kick', 'legs'] },
  teep:             { seq: [['teep', 'body']], tags: ['kick', 'body'] },
  body_kick:        { seq: [['body_kick', 'body']], tags: ['kick', 'body'] },
  head_kick:        { seq: [['head_kick', 'head']], tags: ['kick', 'power', 'flashy'] },
  jab_head_kick:    { seq: [['jab', 'head'], ['head_kick', 'head']], tags: ['kick', 'power', 'jab'] },
  cross_head_kick:  { seq: [['jab', 'head'], ['cross', 'head'], ['head_kick', 'head']], tags: ['punch', 'kick', 'power'] },
  superman:         { seq: [['superman_punch', 'head']], tags: ['punch', 'power', 'flashy'] },
  backfist:         { seq: [['spinning_backfist', 'head']], tags: ['punch', 'power', 'flashy'] },
  spin_kick:        { seq: [['spinning_back_kick', 'body']], tags: ['kick', 'body', 'flashy', 'spec'] },
  flying_knee:      { seq: [['flying_knee', 'head']], tags: ['kick', 'power', 'flashy', 'spec'] },
  elbow:            { seq: [['elbow', 'head']], tags: ['power'] },
  hook_elbow:       { seq: [['hook', 'head'], ['elbow', 'head']], tags: ['punch', 'power'] },
  one_two_shoot:    { seq: [['jab', 'head'], ['cross', 'head']], shoot: 'double_leg', tags: ['punch', 'wrestle'] },
  jab_single:       { seq: [['jab', 'head']], shoot: 'single_leg', tags: ['punch', 'wrestle'] },
  overhand_shoot:   { seq: [['overhand', 'head']], shoot: 'double_leg', tags: ['punch', 'wrestle', 'power'] },
  // --- v2: kung fu / taekwondo / AI-extraordinary
  palm:             { seq: [['palm_strike', 'head']], tags: ['punch'] },
  palm_palm:        { seq: [['palm_strike', 'head'], ['palm_strike', 'body']], tags: ['punch', 'body'] },
  jab_palm:         { seq: [['jab', 'head'], ['palm_strike', 'head']], tags: ['punch', 'jab'] },
  side_kick:        { seq: [['side_kick', 'body']], tags: ['kick', 'body'] },
  side_kick_head:   { seq: [['side_kick', 'head']], tags: ['kick', 'power'] },
  palm_side_kick:   { seq: [['palm_strike', 'head'], ['side_kick', 'body']], tags: ['punch', 'kick', 'body'] },
  axe:              { seq: [['axe_kick', 'head']], tags: ['kick', 'power', 'flashy'] },
  spin_hook:        { seq: [['spinning_hook_kick', 'head']], tags: ['kick', 'power', 'flashy', 'spec'] },
  jab_spin_hook:    { seq: [['jab', 'head'], ['spinning_hook_kick', 'head']], tags: ['kick', 'power', 'flashy', 'spec', 'jab'] },
  crane:            { seq: [['crane_kick', 'head']], tags: ['kick', 'power', 'flashy', 'spec'] },
  tornado:          { seq: [['tornado_kick', 'head']], tags: ['kick', 'power', 'flashy', 'spec'] },
  side_kick_spin:   { seq: [['side_kick', 'body'], ['spinning_back_kick', 'body']], tags: ['kick', 'body', 'flashy', 'spec'] },
};
const COMBO_IDS = Object.keys(COMBOS);
const SOMER = ACTIONS.somersault_kick;
const SOMER_GAP = 45;   // s between two somersault kicks by the same fighter
const SOMER_W = 0.17;   // base utility (x flip appetite): ~1 per fight for a kung fu fighter, near zero for others
const JUMP_T = { superman_punch: 1, flying_knee: 1, tornado_kick: 1, crane_kick: 1 };
const KICKS = { teep: 1, leg_kick: 1, calf_kick: 1, body_kick: 1, head_kick: 1, spinning_back_kick: 1, flying_knee: 1, side_kick: 1, axe_kick: 1, spinning_hook_kick: 1, crane_kick: 1, tornado_kick: 1, cage_kick: 1 };
// v5 (Season 3+): no standalone backflip any more; the flip appetite drives the rare somersault_kick (backflip kick) instead
const SPEC_T = { tornado_kick: 1, spinning_hook_kick: 1, cage_kick: 1, somersault_kick: 1, crane_kick: 1, flying_knee: 1, spinning_back_kick: 1 };
for (const id of COMBO_IDS) {
  const c = COMBOS[id];
  const t0 = c.seq[0][0];
  c.opt = { kind: 'combo', id };
  c.bopt = { kind: 'blitz', id };
  c.lunge = JUMP_T[t0] ? 0.8 : 0.45;
  c.R = ACTIONS[t0].range;
  c.punchy = !KICKS[t0];          // a hand-led entry: thrown off a blitz from range
  c.spec = c.tags.indexOf('spec') >= 0;
  c.t0 = t0;
}
// what an average fighter lands (the agent's yardstick for its own technique priors)
export const EXPECT = {
  jab: 0.42, cross: 0.36, hook: 0.32, rear_hook: 0.29, uppercut: 0.3, overhand: 0.26, superman_punch: 0.25, spinning_backfist: 0.2,
  teep: 0.42, leg_kick: 0.48, calf_kick: 0.48, body_kick: 0.38, head_kick: 0.2, spinning_back_kick: 0.23, knee: 0.48,
  flying_knee: 0.2, elbow: 0.36, palm_strike: 0.4, side_kick: 0.38, axe_kick: 0.25, spinning_hook_kick: 0.2, crane_kick: 0.22,
  tornado_kick: 0.18, cage_kick: 0.26, somersault_kick: 0.2, gnp_punch: 0.45, gnp_elbow: 0.4, gnp_hammerfist: 0.5, gnp_body: 0.55, upkick: 0.28,
};
const NOBOOST = {};
const DEFENCE_TIP = {
  knee: 'Frame on his hips, win the underhooks, do not give him the plum.',
  leg_kick: 'Check it or step off it.', calf_kick: 'Lift that lead leg, check the calf kick.',
  body_kick: 'Elbow down, catch it, make him pay.', head_kick: 'Right hand glued to my temple. Step out, not back.',
  teep: 'Catch the teep and sweep the standing leg.', spinning_back_kick: 'Do not square up. Stay off the centre line.',
  gnp_punch: 'Do not stay on my back. Underhook and wall-walk.', gnp_elbow: 'Tie his arms up from the bottom. Get up.',
  gnp_hammerfist: 'Frame, hips out, do not let him posture.', gnp_body: 'Elbows tight to the ribs on the bottom.',
  overhand: 'He loads up the overhand. Duck under and come back with the hook.', rear_hook: 'Roll under the hook, stay low.',
  hook: 'Right hand home, he is hooking around my guard.', uppercut: 'Do not dip my head in the pocket.',
  elbow: 'Stay out of the pocket, or tie him up.', flying_knee: 'He jumps when I shoot. Do not change levels in front of him.',
  jab: 'He is living on that jab. Parry it and step to the outside.', cross: 'Chin down, move my head off the line.',
  palm_strike: 'Parry the palm, step outside it.', side_kick: 'Off the centre line. Do not walk straight onto the side kick.',
  axe_kick: 'When the leg goes up, step back.', spinning_hook_kick: 'When he turns his back, step in and smother it.',
  crane_kick: 'Hands high when he hops.', tornado_kick: 'He spins, I step in and punch.', cage_kick: 'Do not chase him onto the fence.',
  somersault_kick: 'When he sits back to flip, lean out of it and hit him on the landing.',
  upkick: 'Do not stand over his guard.',
};

const CLINCH_COMBOS = {
  knees_body:  [['knee', 'body'], ['knee', 'body']],
  knee_head:   [['knee', 'head']],
  knee_body:   [['knee', 'body']],
  elbow:       [['elbow', 'head']],
  uppercuts:   [['uppercut', 'head'], ['uppercut', 'head']],
  knee_elbow:  [['knee', 'body'], ['elbow', 'head']],
  knees_three: [['knee', 'body'], ['knee', 'body'], ['knee', 'head']],
};

// ---------------------------------------------------------------- styles
// range = preferred standing distance (m); blitz = how often hand-led attacks come off a burst entry;
// stay = chance of staying in the pocket after an entry (no exit); spec = appetite for spectacular moves;
// intercept = punishing the opponent's entries; flip = somersault-kick appetite (v5; was the backflip); cage = cage-kick appetite
const STYLE = {
  muay_thai: {
    range: 1.66, pace: 1.0, counter: 0.5, clinch: 1.6, shoot: 0.1, feint: 0.6, blitz: 1.15, stay: 0.4, spec: 0.8, intercept: 0.3, flip: 0, cage: 0,
    combos: { teep: 3, leg_kick: 4, body_kick: 4, one_two_body_kick: 3, one_two_leg: 3, jab: 2, one_two: 2, head_kick: 2.6, jab_head_kick: 1.4, elbow: 1.0, hook_elbow: 1.2, flying_knee: 1.4, cross_leg: 1.5, calf_kick: 1, crane: 0.5 },
  },
  boxer: {
    range: 1.62, pace: 1.15, counter: 0.8, clinch: 0.2, shoot: 0.0, feint: 1.0, blitz: 1.4, stay: 0.35, spec: 0.3, intercept: 0.25, flip: 0, cage: 0,
    combos: { jab: 5, double_jab: 3, jab_body: 2, one_two: 5, one_two_hook: 4, jab_body_cross: 3, body_head_hook: 3, hook_cross: 3, cross_hook_cross: 2.5, uppercut_hook: 2, rear_hook: 1.5, overhand: 1, hook_rear_hook: 1.5, superman: 0.15 },
  },
  wrestler: {
    range: 1.72, pace: 0.85, counter: 0.3, clinch: 0.9, shoot: 1.7, feint: 0.7, blitz: 0.9, stay: 0.6, spec: 0.2, intercept: 0.1, flip: 0, cage: 0,
    combos: { jab: 3, one_two: 3, one_two_shoot: 4, jab_single: 3, overhand_shoot: 2, overhand: 1.5, leg_kick: 1, hook_cross: 1, head_kick: 1.2 },
  },
  bjj: {
    range: 1.82, pace: 0.8, counter: 0.4, clinch: 1.2, shoot: 1.4, feint: 0.5, blitz: 1.0, stay: 0.5, spec: 0.2, intercept: 0.15, flip: 0, cage: 0,
    combos: { jab: 3, teep: 2, one_two: 2, jab_single: 2.5, one_two_shoot: 1.5, leg_kick: 1.5, calf_kick: 1, overhand_shoot: 0.8, head_kick: 1.3 },
  },
  kickboxer: {
    range: 1.92, pace: 1.1, counter: 0.6, clinch: 0.4, shoot: 0.0, feint: 0.9, blitz: 1.35, stay: 0.2, spec: 1.0, intercept: 0.4, flip: 0.08, cage: 0.12,
    combos: { one_two_leg: 4, one_two_body_kick: 3, leg_kick: 3, calf_kick: 3, jab_calf: 3, body_kick: 3, head_kick: 3, jab_head_kick: 2.2, cross_head_kick: 1.5, one_two: 3, jab: 3, spin_kick: 1.6, superman: 0.7, backfist: 0.5, cross_leg: 2, side_kick: 1.5, spin_hook: 1.6, side_kick_head: 0.5, tornado: 0.3 },
  },
  brawler: {
    range: 1.62, pace: 1.1, counter: 0.3, clinch: 0.5, shoot: 0.15, feint: 0.3, blitz: 1.3, stay: 0.65, spec: 0.75, intercept: 0.05, flip: 0, cage: 0,
    combos: { overhand: 5, jab_overhand: 3, rear_hook: 4, hook_cross: 4, hook_rear_hook: 3, one_two: 2, uppercut_hook: 2, leg_kick: 1, head_kick: 1.6, flying_knee: 1.0, backfist: 0.3, jab: 1.5, tornado: 0.2 },
  },
  counter_striker: {
    range: 1.98, pace: 0.8, counter: 2.2, clinch: 0.2, shoot: 0.1, feint: 1.4, blitz: 0.85, stay: 0.1, spec: 0.7, intercept: 0.25, flip: 0, cage: 0,
    combos: { jab: 5, double_jab: 2, one_two: 3, calf_kick: 2.5, teep: 1, leg_kick: 1.5, body_kick: 1, head_kick: 2.2, jab_head_kick: 1.2, backfist: 0.6, jab_calf: 1.5, side_kick: 0.6, spin_kick: 1.0, spin_hook: 0.5 },
  },
  pressure: {
    range: 1.58, pace: 1.15, counter: 0.5, clinch: 0.8, shoot: 0.6, feint: 0.8, blitz: 1.3, stay: 0.55, spec: 0.3, intercept: 0.15, flip: 0, cage: 0,
    combos: { one_two: 4, one_two_hook: 4, jab_body_cross: 3, body_head_hook: 3, leg_kick: 2, calf_kick: 2, one_two_leg: 3, overhand: 1.5, jab: 3, cross_hook_cross: 2, one_two_shoot: 1, body_kick: 1.2, uppercut_hook: 1.2, head_kick: 2.4, jab_head_kick: 0.8, flying_knee: 0.4 },
  },
  kung_fu: {
    range: 1.98, pace: 1.05, counter: 1.0, clinch: 0.15, shoot: 0.0, feint: 1.2, blitz: 1.25, stay: 0.1, spec: 2.4, intercept: 0.5, flip: 1.0, cage: 1.0,
    combos: { side_kick: 4, teep: 2, palm_palm: 3, palm: 2, jab: 1.5, jab_palm: 1.5, palm_side_kick: 2, side_kick_head: 1.4, axe: 1.0, spin_hook: 0.9, crane: 0.7, tornado: 0.55, spin_kick: 0.9, leg_kick: 1.5, jab_spin_hook: 0.5, side_kick_spin: 0.5, body_kick: 1 },
  },
};

// plan → multipliers on combo tags / options, plus preferred range
const PLANS = {
  pressure:    { range: 1.58, attack: 1.25, tag: { power: 1.2, punch: 1.1 }, in: 1.6, out: 0.5, circle: 0.6, cut: 1.8, counter: 0.6, clinch: 1.0, shoot: 1.0, stay: 1.5 },
  counter:     { range: 2.05, attack: 0.6, tag: { jab: 1.4, power: 0.8 }, in: 0.6, out: 1.0, circle: 1.3, cut: 0.4, counter: 2.4, clinch: 0.6, shoot: 0.6, stay: 0.4 },
  outpoint:    { range: 2.05, attack: 0.95, tag: { jab: 1.6, kick: 1.2, power: 0.6, legs: 1.2 }, in: 0.8, out: 1.3, circle: 1.6, cut: 0.4, counter: 1.2, clinch: 0.4, shoot: 0.5, stay: 0.3 },
  wrestle:     { range: 1.72, attack: 0.9, tag: { wrestle: 3.0, power: 0.8 }, in: 1.2, out: 0.6, circle: 0.8, cut: 1.2, counter: 0.5, clinch: 1.4, shoot: 3.0, stay: 1.3 },
  clinch_work: { range: 1.55, attack: 0.9, tag: { power: 0.9 }, in: 1.6, out: 0.4, circle: 0.6, cut: 1.2, counter: 0.5, clinch: 3.0, shoot: 0.8, stay: 1.6 },
  body_attack: { range: 1.78, attack: 1.1, tag: { body: 2.6 }, in: 1.1, out: 0.8, circle: 1.0, cut: 1.0, counter: 0.8, clinch: 1.0, shoot: 0.7, stay: 1.0 },
  leg_attack:  { range: 1.78, attack: 1.1, tag: { legs: 2.6 }, in: 1.0, out: 0.9, circle: 1.1, cut: 0.9, counter: 0.8, clinch: 0.6, shoot: 0.6, stay: 0.8 },
  survive:     { range: 2.4, attack: 0.3, tag: { jab: 1.5, power: 0.5 }, in: 0.2, out: 2.2, circle: 2.0, cut: 0.1, counter: 0.8, clinch: 1.2, shoot: 0.5, stay: 0.1 },
  finish:      { range: 1.45, attack: 2.0, tag: { power: 2.2, flashy: 1.3 }, in: 2.2, out: 0.2, circle: 0.3, cut: 1.8, counter: 0.3, clinch: 0.6, shoot: 0.6, stay: 2.0 },
};
const PLAN_DESC = {
  pressure: 'walk him down', counter: 'counter him', outpoint: 'outpoint him at range', wrestle: 'wrestle him',
  clinch_work: 'clinch and knee', body_attack: 'break the body', leg_attack: 'chop the legs', survive: 'survive', finish: 'finish',
};

export const HABITS = ['jab_drop', 'shoot_backed', 'slow_kicks', 'circle', 'chin_combo', 'overhand', 'lead_leg', 'bites_feints', 'tired_guard', 'straight_back'];
// third-person past (dossier notes / memory thoughts)
export const HABIT_DESC = {
  jab_drop: 'dropped his {hand} hand after the jab', shoot_backed: 'shot for the legs every time his back touched the fence',
  slow_kicks: 'was slow to reset after his kicks', circle: 'always circled to his {dir}', chin_combo: 'lifted his chin in his combinations',
  overhand: 'telegraphed the overhand', lead_leg: 'never checked a leg kick', bites_feints: 'bit on every feint',
  tired_guard: 'dropped his hands when he got tired', straight_back: 'backed up in straight lines',
};
const HABIT_NOW = {
  jab_drop: 'drops his {hand} hand after the jab', shoot_backed: 'shoots when his back touches the fence',
  slow_kicks: 'is slow to reset after kicking', circle: 'circles to his {dir}', chin_combo: 'lifts his chin in combinations',
  overhand: 'telegraphs the overhand', lead_leg: 'does not check leg kicks', bites_feints: 'bites on feints',
  tired_guard: 'drops his hands when tired', straight_back: 'backs up in straight lines',
};

export function habitWeights(profile) {
  const a = profile.attrs, st = STYLE[profile.style] || STYLE.pressure;
  return {
    jab_drop: (100 - a.fightIQ) / 35 + (st.combos.jab ? 0.6 : 0),
    shoot_backed: st.shoot > 0.5 ? 2.2 : 0.05,
    slow_kicks: (100 - a.speed) / 40 + (a.kicking > 70 ? 0.8 : 0.1),
    circle: a.footwork / 70,
    chin_combo: a.aggression / 70,
    overhand: profile.style === 'brawler' ? 2.5 : (st.combos.overhand ? 0.6 : 0.05),
    lead_leg: (100 - a.kicking) / 30,
    bites_feints: (100 - a.composure) / 28,
    tired_guard: (100 - a.stamina) / 30,
    straight_back: (100 - a.footwork) / 30,
  };
}
// latent habits for a fighter (used by v1 fights without a brain, and to seed a new brain)
export function rollHabits(profile, rng) {
  const hw = habitWeights(profile);
  const nH = profile.attrs.fightIQ < 70 ? 3 : 2;
  const w = HABITS.map(h => hw[h]);
  const out = [];
  for (let k = 0; k < nH; k++) { const i = rng.weightedIndex(w); out.push(HABITS[i]); w[i] = 0; }
  return out;
}

const LEAD_MASS = 1.4;   // anti-stalling: attack mass of a full lead urge (1.0), spread over the jab / leg-kick combos in reach
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function techName(t) { return TECH_NAMES[t] || t; }
function titleCase(s) { return s.charAt(0) + s.slice(1).toLowerCase(); }
function clockStr(s) { const m = Math.floor(s / 60), ss = Math.floor(s - m * 60); return m + ':' + (ss < 10 ? '0' : '') + ss; }
function fillH(s, v) { return s.replace('{hand}', v.hand || 'left').replace('{dir}', v.dir || 'left'); }
const STYLE_PL = { muay_thai: 'Muay Thai fighters', boxer: 'boxers', wrestler: 'wrestlers', bjj: 'jiu-jitsu fighters', kickboxer: 'kickboxers', brawler: 'brawlers', counter_striker: 'counter-strikers', pressure: 'pressure fighters', kung_fu: 'kung fu fighters' };

export class FighterAgent {
  constructor(profile, corner, rng, oppProfile, brain, coach) {
    this.p = profile;
    this.a = profile.attrs;
    this.corner = corner;
    this.rng = rng;
    this.voice = profile.personality.trashTalk;
    this.oppName = titleCase(oppProfile.name);
    this.oppId = oppProfile.id;
    this.style = STYLE[profile.style] || STYLE.pressure;
    // anti-stalling: who leads a standoff between two waiting fighters? The lower counter appetite leads (then the more
    // aggressive, then the higher pace, then the red corner): the other one still waits a little longer, but not forever.
    { const os = STYLE[oppProfile.style] || STYLE.pressure, me = this.style, oa = oppProfile.attrs.aggression, ma = profile.attrs.aggression;
      this.oppCounter = os.counter;
      this.leadsStandoff = me.counter !== os.counter ? me.counter < os.counter : ma !== oa ? ma > oa : me.pace !== os.pace ? me.pace > os.pace : corner === 0; }
    this.styleTotal = 0;
    for (const k in this.style.combos) this.styleTotal += this.style.combos[k];
    // --- latent habits: physical tells the engine applies, the OPPONENT may learn.
    //     With a brain they persist across fights (camps can fix them); without one they are rolled per fight.
    this.habits = new Set(brain && brain.habits ? brain.habits : rollHabits(profile, rng));
    this.circleDir = brain && brain.circleDir ? brain.circleDir : (rng.chance(0.5) ? 1 : -1);
    this.habitCircle = this.habits.has('circle');
    this.habitShootBacked = this.habits.has('shoot_backed');
    this._opts = []; this._wts = []; this._leadIdx = []; this._leadRaw = [];
    // --- memory (this fight) ---
    this.mine = {};   // tech -> {thr, land, dmg}
    this.his = {};    // tech -> {thr, land, dmg}  (his techniques, damage done TO me)
    this.ev = {};     // habit evidence
    this.neg = {};
    this.reads = {};  // habit -> true once detected
    this.circleSeen = [0, 0];
    this.feints = 0; this.feintBites = 0;
    this.myTdAtt = 0; this.myTd = 0; this.hisTdAtt = 0; this.hisTd = 0;
    this.myLegKicks = 0; this.myLegChecked = 0; this.subFails = 0;
    this.hisLegDmg = 0;
    this.hisBlitz = 0; this.hisSpec = 0;
    this.round = 1;
    this.tally = [[0, 0], [0, 0], [0, 0]];
    this.rstat = [this.blankStats(), this.blankStats(), this.blankStats()];
    // --- intent state ---
    this.lastAttackT = -2;
    this.lastShootT = -10;
    this.lastSpecT = -20;
    this.lastFlipT = -20;
    this.counterReady = false;
    this.sprawlReady = false;
    this.checkFocus = 0;
    this.cornerBoost = null;
    this.stanceSwitched = false;
    this.feintPending = false;
    this.seenCageKick = false;
    this.guardBonus = 0;
    // --- output ---
    this.out = [];
    this.lastThoughtT = -10;
    this.roundThoughts = 0;
    this.used = new Set();
    this.keyT = {};
    this.flags = {};
    this.lastWorksEval = 0;
    // perception fields (declared here so the object shape is stable: much faster in V8)
    this.pd = 3; this.pHead = 100; this.pBody = 100; this.pLegs = 100; this.pSta = 100; this.pWob = 0;
    this.pounceChoice = undefined; this.swingBack = false; this.wantStanceSwitch = false; this.dangerTech = null;
    // --- v6 coach knobs (neutral without a coach plan) ---
    this.coach = coach && !isDefaultPlan(coach) ? coach : null;
    this.rangeBias = 0; this.coachPace = 1; this.roundPace = 1; this.paceK = 1; this.leadK = 0; this.tdK = 1; this.tdFrom = 1; this.clinchK = 1; this.flashK = 1;
    this.tgtK = { head: 1, body: 1, legs: 1 }; this.tac = {}; this.coachRound = null;
    // --- persistent brain (read-only here) ---
    this.applyBrain(brain, oppProfile);
    // --- plan ---
    this.plan = this.initialPlan(oppProfile);
    if (this.coach) this.applyCoach();
    this.planMemory();
    this.basePlan = this.plan;
    this.firstPlan = this.plan;
    this.planT = 0;
    this.lastPlanEval = 0;
    this.range = PLANS[this.plan].range * 0.5 + this.style.range * 0.5 + this.rangeBias;
    this.pendingPlanEmit = { plan: this.plan, text: this.planText(this.plan, this.initialReason), coach: !!this.coach };
  }

  // ------------------------------------------------------------ v6: the coach's game plan -> knobs
  // Only the validated integer knobs are read here (js/sim/coach.js normalizePlan); the coach's text never reaches the sim.
  applyCoach() {
    const c = this.coach;
    this.plan = c.plan;
    this.initialReason = 'Coach says: ' + planPhrases(c).slice(0, 3).join(', ') + '.';
    this.rangeBias = c.range / 100;                          // m
    this.coachPace = c.pace / 100;
    this.paceK = this.coachPace * Math.sqrt(this.coachPace);   // pace^1.5 (sqrt is exact IEEE: no pow)
    this.leadK = c.lead / 100;                               // -1 .. 1
    const k = (v, lo, hi) => clamp(v, lo, hi);
    this.tdK = k(c.takedowns / 50, 0.05, 2);
    this.tdFrom = c.tdFromRound;
    this.clinchK = k(c.clinch / 50, 0.1, 2);
    this.flashK = k(c.flash / 50, 0.1, 2);
    const t = c.targets;
    // neutral mix = head 50 / body 25 / legs 25 (coach.js normTargets' default): a share above that favours the target
    this.tgtK = { head: k(t.head / 50, 0.4, 1.4), body: k(t.body / 25, 0.4, 2.4), legs: k(t.legs / 25, 0.4, 2.4) };
    for (const x of c.tactics) this.tac[x] = true;
    if (this.tac.sprawl_ready) this.sprawlReady = true;
    if (this.tac.check_leg_kicks) this.checkFocus = 1;
    if (this.tac.head_movement) this.guardBonus += 0.04;
  }
  // the coach's round-by-round adjustment, applied at the start of each round (after the corner's advice)
  coachRoundStart(round, rounds) {
    const c = this.coach;
    let pace = 1;
    const e = c.rounds.find(x => x.r === round) || null;
    if (e) pace = e.pace / 100;
    if (this.tac.fast_start && round === 1) pace *= 1.15;
    if (this.tac.strong_finish && round === rounds) pace *= 1.15;
    this.roundPace = pace;
    { const p = this.coachPace * pace; this.paceK = p * Math.sqrt(p); }   // pace^1.5: work rate -> shorter / longer gaps between attacks
    this.coachRound = e;
    if (e && e.plan && this.plan !== 'survive' && this.plan !== 'finish') {
      this.basePlan = e.plan;
      if (e.plan !== this.plan) {
        this.plan = e.plan;
        this.range = PLANS[e.plan].range * 0.6 + this.style.range * 0.4 + this.rangeBias;
        this.pendingPlanEmit = { plan: e.plan, text: this.planText(e.plan, `Coach wanted round ${round} like this.`), coach: true };
      }
    }
  }
  // takedowns allowed by the coach's plan this round?
  tdOpen() { return !this.coach || this.round >= this.tdFrom; }

  blankStats() { return { mine: { sig: 0, land: 0, legs: 0, body: 0, head: 0, kd: 0, td: 0, tdAtt: 0, dmg: 0, hurt: 0 }, his: { sig: 0, land: 0, legs: 0, body: 0, head: 0, kd: 0, td: 0, tdAtt: 0, dmg: 0, hurt: 0, techDmg: {} } }; }

  // ------------------------------------------------------------ brain → priors, dossier, camp
  applyBrain(brain, opp) {
    this.brain = brain || null;
    this.prior = {};
    this.memSaid = 0;
    this.memLines = [];      // memory thoughts to voice early in round 1: [{key, vars}]
    this.memReads = {};      // habit -> 'pending' | 'confirmed' | 'fixed'
    this.fixedSeen = [];
    this.watchTech = null;
    this.campFocus = null;
    this.dossier = null;
    this.bestPrior = null;
    if (!brain) return;
    const r = this.rng;
    // technique priors: what works for ME (decayed att/land over my recent fights)
    let best = null, bestScore = 0;
    for (const k in brain.tech) {
      const s = brain.tech[k], E = EXPECT[k];
      if (!E || s.att < 3) continue;
      const rate = (s.land + 3 * E) / (s.att + 3);
      const ratio = rate / E;
      this.prior[k] = clamp(0.5 + 0.5 * ratio, 0.7, 1.5);
      const sc = ratio * (s.att > 8 ? 1 : 0.8);
      if (s.att >= 6 && sc > bestScore && ratio > 1.08) { bestScore = sc; best = k; }
    }
    if (best) this.bestPrior = { tech: best, pct: Math.round(brain.tech[best].land / brain.tech[best].att * 100) };
    // the opponent dossier
    const d = brain.dossiers ? brain.dossiers[opp.id] : null;
    this.dossier = d || null;
    if (d) {
      // "same recipe": what landed on HIM
      if (d.mine) for (const k in d.mine) {
        const s = d.mine[k], E = EXPECT[k];
        if (!E || s.att < 3) continue;
        const ratio = ((s.land + 2 * E) / (s.att + 2)) / E;
        this.prior[k] = clamp((this.prior[k] || 1) * clamp(0.6 + 0.4 * ratio, 0.8, 1.5), 0.6, 1.8);
      }
      // habits I saw last time: believed, not yet confirmed
      if (d.habits) for (const h in d.habits) if (d.habits[h] >= 0.5) { this.reads[h] = true; this.memReads[h] = 'pending'; }
      if (d.circleDir) { this.circleSeen = d.circleDir > 0 ? [3, 0] : [0, 3]; }
      // what hurt me last time
      if (d.keyHurt && d.keyHurt.dmg >= 9) { this.watchTech = d.keyHurt.tech; this.guardBonus += 0.04; }
      if (d.his && d.his.td >= 1) this.sprawlReady = true;
    }
    // camp focus: changes how I start
    const camp = brain.camp;
    if (camp && camp.focus) {
      this.campFocus = camp.focus;
      if (camp.focus === 'takedown_defence') this.sprawlReady = true;
      else if (camp.focus === 'leg_kick_checks') this.checkFocus = 1;
      else if (camp.focus === 'head_movement') this.guardBonus += 0.05;
    }
    // style book (scouting by style when we have not met)
    this.styleBook = brain.styles ? brain.styles[opp.style] || null : null;
    if (!d && this.styleBook && this.styleBook.tdAgainst >= 1.2) this.sprawlReady = true;
    void r;
  }

  // memory thoughts, built only from stored facts; voiced early in round 1
  planMemory() {
    const d = this.dossier, b = this.brain;
    if (!b) return;
    const L = this.memLines;
    if (d && d.last) {
      const last = d.last;
      if (last.result === 'L') {
        if (last.method === 'SUB') L.push({ key: 'mem_sub_last', vars: { sub: (last.detail || 'submission').toLowerCase(), round: last.round } });
        else if (d.keyHurt && d.keyHurt.dmg >= 9) L.push({ key: 'mem_hurt_last', vars: { tech: techName(d.keyHurt.tech), a_tech: (/^[aeiou]/.test(techName(d.keyHurt.tech)) ? 'an ' : 'a ') + techName(d.keyHurt.tech), clock: clockStr(d.keyHurt.time), round: d.keyHurt.round, tip: DEFENCE_TIP[d.keyHurt.tech] || 'Hands up, chin down.' } });
        else if (last.method === 'DEC' || last.method === 'SPLIT') L.push({ key: 'mem_cards_last', vars: { detail: (last.detail || 'decision').toLowerCase() } });
        if (d.lastPlan && d.lastPlan !== this.plan) L.push({ key: 'mem_plan', vars: { old: PLAN_DESC[d.lastPlan], plan: PLAN_DESC[this.plan] } });
      } else if (last.result === 'W') {
        let rb = null, rr = 0;
        if (d.mine) for (const k in d.mine) { const s = d.mine[k]; if (s.att >= 3 && s.land / s.att > rr && s.land >= 2) { rr = s.land / s.att; rb = k; } }
        if (rb && rr >= 0.35) L.push({ key: 'mem_recipe', vars: { tech: techName(rb), pct: Math.round(rr * 100) } });
        else L.push({ key: 'mem_won_last', vars: { method: last.method === 'DEC' || last.method === 'SPLIT' ? 'decision' : last.method, detail: (last.detail || '').toLowerCase() } });
      }
      if (d.his && d.his.td >= 2 && L.length < 3) L.push({ key: 'mem_td_last', vars: { n: d.his.td } });
      for (const h in this.memReads) { if (L.length >= 3) break; L.push({ key: 'mem_habit', vars: { habit: fillH(HABIT_DESC[h], { hand: this.oppStanceHand(), dir: d.circleDir > 0 ? 'left' : 'right' }) } }); break; }
    } else if (this.styleBook && this.styleBook.n >= 3) {
      const sb = this.styleBook;
      if (sb.tdAgainst >= 1.2) L.push({ key: 'mem_style', vars: { style: cap1(STYLE_PL[this.oppStyle] || 'They'), n: Math.round(sb.tdAgainst * 10) / 10, w: sb.w, l: sb.l, tip: '' } });
      else if (sb.w + sb.l >= 3) L.push({ key: 'mem_style_rec', vars: { style: STYLE_PL[this.oppStyle] || 'this style', w: sb.w, l: sb.l, tip: sb.w >= sb.l ? 'Trust the system.' : 'Do not fight his fight.' } });
    }
    if (b.camp && b.camp.text && L.length < 3) L.push({ key: 'mem_camp', vars: { camp: b.camp.text } });
    if (this.bestPrior && L.length < 3) L.push({ key: 'mem_prior', vars: { tech: techName(this.bestPrior.tech), pct: this.bestPrior.pct } });
  }
  oppStanceHand() { return this.oppStanceK === 'southpaw' ? 'right' : 'left'; }

  // ------------------------------------------------------------ plan selection
  initialPlan(opp) {
    const a = this.a, o = opp.attrs, r = this.rng;
    const st = this.p.style;
    this.oppStyle = opp.style;
    this.oppStanceK = opp.stance;
    let plan = 'pressure', reason = '';
    const strikeEdge = (a.striking + a.kicking) - (o.striking + o.kicking);
    const wrestleEdge = (a.wrestling + a.grappling) - (o.wrestling + o.grappling);
    if (st === 'wrestler' || st === 'bjj') {
      if (wrestleEdge > 10 || r.chance(0.6)) {
        plan = 'wrestle';
        reason = wrestleEdge > 10 ? `My grappling is ${wrestleEdge > 40 ? 'levels' : 'a step'} above his. Put him on his back.` : strikeEdge < -10 ? 'He is the better striker. I am not standing with him.' : 'The ground is where I win this.';
      }
      else { plan = st === 'bjj' ? 'clinch_work' : 'pressure'; reason = 'Close the distance and grind.'; }
    } else if (st === 'muay_thai') {
      const c = r.next();
      if (a.clinch > o.clinch + 8 && c < 0.45) { plan = 'clinch_work'; reason = 'His clinch is weaker than mine. Plum and knees.'; }
      else if (c < 0.7) { plan = 'body_attack'; reason = 'Kick the body early, it pays off in round two.'; }
      else { plan = 'leg_attack'; reason = 'Chop the lead leg and take his base.'; }
    } else if (st === 'boxer') {
      if (o.power > 84 && r.chance(0.6)) { plan = 'outpoint'; reason = `He hits too hard to stand in front of. Jab and move.`; }
      else { plan = r.chance(0.5) ? 'pressure' : 'body_attack'; reason = plan === 'pressure' ? 'Hands are faster than his. Walk him down.' : 'Dig to the body, the head comes later.'; }
    } else if (st === 'kickboxer') {
      if (o.wrestling > 75) { plan = 'outpoint'; reason = 'He wants to wrestle. Stay long, stay off the fence.'; }
      else { plan = r.chance(0.55) ? 'leg_attack' : 'outpoint'; reason = plan === 'leg_attack' ? 'His legs are the target tonight.' : 'Use the reach. Long kicks, no exchanges.'; }
    } else if (st === 'kung_fu') {
      if (o.wrestling > 74) { plan = 'outpoint'; reason = 'He wants my legs. Side kick his entries, never let him settle.'; }
      else { const c = r.next(); plan = c < 0.45 ? 'outpoint' : c < 0.75 ? 'counter' : 'body_attack'; reason = plan === 'counter' ? 'Let him come. Every entry meets a foot.' : plan === 'outpoint' ? 'Long range. Side kicks, palms, and the spinning things when he squares up.' : 'Side kicks to the body until he folds.'; }
    } else if (st === 'brawler') {
      plan = 'pressure'; reason = 'Walk through everything. Land the big one.';
    } else if (st === 'counter_striker') {
      plan = r.chance(0.8) ? 'counter' : 'outpoint'; reason = 'Let him lead and punish every mistake.';
    } else {
      plan = r.chance(0.7) ? 'pressure' : 'body_attack'; reason = 'Cut the cage, push the pace, break him.';
    }
    if (strikeEdge < -25 && wrestleEdge > 15 && plan !== 'wrestle') { plan = 'wrestle'; reason = 'He out-strikes me on paper. Take it down.'; }
    // memory: change what lost last time, keep what won
    const d = this.dossier;
    if (d && d.last && d.lastPlan) {
      if (d.last.result === 'W' && PLANS[d.lastPlan] && d.lastPlan !== 'survive' && d.lastPlan !== 'finish') {
        plan = d.lastPlan; reason = 'It worked last time. Same plan.';
      } else if (d.last.result === 'L') {
        if (d.last.method === 'SUB' || (d.his && d.his.td >= 2)) {
          if (st === 'wrestler' || st === 'bjj') { if (plan === d.lastPlan) plan = plan === 'wrestle' ? 'clinch_work' : 'wrestle'; }
          else plan = this.style.counter > 1 ? 'counter' : 'outpoint';
          reason = 'He beat me on the ground last time. Not tonight.';
        } else if (plan === d.lastPlan) {
          const alt = st === 'wrestler' || st === 'bjj' ? ['pressure', 'clinch_work', 'wrestle'] : ['pressure', 'counter', 'outpoint', 'body_attack', 'leg_attack'];
          const opts = alt.filter(x => x !== d.lastPlan);
          plan = opts[Math.floor(r.next() * opts.length)];
          reason = 'Last time did not work. Different look tonight.';
        }
      }
    } else if (!d && this.styleBook && this.styleBook.tdAgainst >= 1.2 && st !== 'wrestler' && st !== 'bjj' && plan === 'pressure') {
      plan = 'outpoint'; reason = `${cap1(STYLE_PL[opp.style] || 'They')} keep putting me down. Stay long.`;
    }
    if (this.campFocus === 'wrestling' && (st === 'wrestler' || st === 'bjj' || a.wrestling > 70) && plan !== 'wrestle' && r.chance(0.5)) { plan = 'wrestle'; reason = 'We drilled takedowns all camp. Use them.'; }
    if (this.campFocus === 'kicks' && plan === 'pressure' && r.chance(0.5)) { plan = 'leg_attack'; reason = 'Camp was kicks. Kick him.'; }
    this.initialReason = reason;
    return plan;
  }

  planText(plan, reason) {
    const head = planLine(this.voice, plan, this.rng, this.used);
    return reason ? head + ' ' + reason : head;
  }

  setPlan(plan, reason, t) {
    if (plan === this.plan) return;
    this.plan = plan;
    this.planT = t;
    this.range = PLANS[plan].range * 0.6 + this.style.range * 0.4 + this.rangeBias;
    this.out.push({ type: 'tactic', plan, text: this.planText(plan, reason) });
  }

  // ------------------------------------------------------------ thoughts
  think(key, vars, t, prio) {
    const gap = prio ? 0.9 : 3.2;
    if (t - this.lastThoughtT < gap) return false;
    if (this.roundThoughts >= (prio ? 12 : 9)) return false;
    const lk = this.keyT[key];
    if (lk !== undefined && t - lk < (prio ? 6 : 14)) return false;
    const v = vars || {};
    if (v.opp === undefined) v.opp = this.oppName;
    const text = line(this.voice, key, v, this.rng, this.used, !prio);
    this.keyT[key] = t;
    if (!text) return false;
    this.out.push({ type: 'thought', text });
    this.lastThoughtT = t;
    this.roundThoughts++;
    return true;
  }
  // memory thoughts are always voiced (they are the headline feature), throttled lightly
  remember(key, vars, t) {
    if (t - this.lastThoughtT < 0.6) return false;
    const v = vars || {};
    if (v.opp === undefined) v.opp = this.oppName;
    const text = line(this.voice, key, v, this.rng, this.used, false);
    if (!text) return false;
    this.out.push({ type: 'thought', text, mem: true });
    this.lastThoughtT = t;
    this.roundThoughts++;
    return true;
  }

  drain() { const o = this.out; this.out = []; return o; }

  // ------------------------------------------------------------ perception
  perceive(o) {
    const iqN = (100 - this.a.fightIQ) / 100;
    const r = this.rng;
    const n = () => (r.next() + r.next() - 1) * 2.45;
    this.pd = o.d + n() * (0.02 + iqN * 0.1);
    this.pHead = o.oHead + n() * (3 + iqN * 8) - o.oWobble * 15;
    this.pLegs = o.oLegs + n() * (3 + iqN * 12);
    this.pBody = o.oBody + n() * (3 + iqN * 12);
    this.pSta = o.oSta + n() * (4 + iqN * 16);
    this.pWob = o.oWobble + n() * (0.05 + iqN * 0.15);
  }

  // habit cue from the observable world (engine reports what was visible)
  cue(habit, val, t) {
    const mr = this.memReads[habit];
    if (mr === 'pending') {
      // a habit remembered from our last fight: confirm it or find out he fixed it
      if (val) { this.memReads[habit] = 'confirmed'; this.remember('mem_confirm', { habit: fillH(HABIT_NOW[habit], { hand: this.oppStanceHand(), dir: this.circleSeen[0] >= this.circleSeen[1] ? 'left' : 'right' }) }, t); }
      else {
        this.neg[habit] = (this.neg[habit] || 0) + 1;
        if (this.neg[habit] >= 3) {
          this.memReads[habit] = 'fixed'; this.reads[habit] = false; this.fixedSeen.push(habit);
          this.remember('mem_fixed', { habit: fillH(HABIT_NOW[habit], { hand: this.oppStanceHand(), dir: 'left' }) }, t);
        }
      }
      return;
    }
    if (this.reads[habit] || mr) return;
    const iq = this.a.fightIQ / 100;
    if (val) { if (this.rng.next() < 0.3 + iq * 0.55) this.ev[habit] = (this.ev[habit] || 0) + 1; }
    else {
      if (this.rng.next() < (1 - iq) * 0.05) this.ev[habit] = (this.ev[habit] || 0) + 1; // misread
      else this.neg[habit] = (this.neg[habit] || 0) + 1;
    }
    const need = this.a.fightIQ >= 80 ? 2 : 3;
    const e = this.ev[habit] || 0, n = this.neg[habit] || 0;
    if (e >= need && e > n * 0.6) this.learn(habit, t);
  }

  learn(habit, t) {
    this.reads[habit] = true;
    const vars = {};
    if (habit === 'jab_drop') vars.hand = this.oppStanceHand();
    if (habit === 'circle') vars.dir = this.circleSeen[0] > this.circleSeen[1] ? 'left' : 'right';
    this.lastThoughtT -= 5;
    this.think('read_' + habit, vars, t, true);
  }

  // ------------------------------------------------------------ public event feed
  onEvent(ev, t) {
    const me = this.corner;
    const rs = this.rstat[this.round];
    if (ev.type === 'strike') {
      const mine = ev.actor === me;
      const book = mine ? this.mine : this.his;
      const s = book[ev.tech] || (book[ev.tech] = { thr: 0, land: 0, dmg: 0 });
      s.thr++;
      const side = mine ? rs.mine : rs.his;
      if (ACTIONS[ev.tech].sig) side.sig++;
      if (!mine && ev.spec) this.hisSpec++;
      if (ev.outcome === 'landed') {
        s.land++; s.dmg += ev.dmg;
        side.land++; side.dmg += ev.dmg;
        if (ev.target === 'legs') side.legs++; else if (ev.target === 'body') side.body++; else side.head++;
        this.tally[this.round][mine ? 0 : 1] += ev.dmg * (ev.target === 'head' ? 1.2 : 0.9) + 1;
        if (!mine) { rs.his.techDmg[ev.tech] = (rs.his.techDmg[ev.tech] || 0) + ev.dmg; if (ev.target === 'legs') this.hisLegDmg += ev.dmg; }
        if (mine && ev.spec && ev.dmg > 5) { this.lastThoughtT -= 2; this.think('spec_land', { tech: techName(ev.tech) }, t, true); }
        else if (mine && ev.counter && ev.dmg > 6) { this.lastThoughtT -= 1.5; this.think('counter_land', { tech: techName(ev.tech) }, t); }
      } else if (mine && ev.spec && ev.outcome !== 'blocked') this.think('spec_miss', { tech: techName(ev.tech) }, t);
      if (mine && (ev.tech === 'leg_kick' || ev.tech === 'calf_kick')) {
        this.myLegKicks++;
        if (ev.outcome === 'checked') { this.myLegChecked++; this.cue('lead_leg', false, t); }
        else if (ev.outcome === 'landed') this.cue('lead_leg', true, t);
      }
    } else if (ev.type === 'takedown') {
      const mine = ev.actor === me;
      const side = mine ? rs.mine : rs.his;
      side.tdAtt++;
      if (mine) { this.myTdAtt++; if (ev.outcome === 'success') { this.myTd++; side.td++; this.tally[this.round][0] += 8; } }
      else { this.hisTdAtt++; if (ev.outcome === 'success') { this.hisTd++; side.td++; this.tally[this.round][1] += 8; } }
    } else if (ev.type === 'knockdown') {
      const mine = ev.by === me;
      (mine ? rs.mine : rs.his).kd++;
      this.tally[this.round][mine ? 0 : 1] += 30;
    } else if (ev.type === 'rocked') {
      const mine = ev.by === me;
      (mine ? rs.mine : rs.his).hurt++;
      this.tally[this.round][mine ? 0 : 1] += 10;
    } else if (ev.type === 'blitz') {
      if (ev.actor !== me) this.hisBlitz++;
    } else if (ev.type === 'backflip') {
      if (ev.actor !== me) this.hisSpec++;
      else this.think('flip', {}, t);
    }
  }
  onOwnStrike(tech, t) {
    if (SPEC_T[tech] && tech !== 'backflip' && t - (this.keyT.spec_try || -99) > 10) this.think('spec_try', { tech: techName(tech) }, t);
  }
  onStuffed(t) {
    if (this.campFocus === 'takedown_defence' && !this.flags.campPaid && this.brain && this.brain.camp) {
      this.flags.campPaid = this.remember('mem_camp_pays', { text: 'Sprawl, hips heavy, just like we drilled.' }, t);
    }
  }
  onGpos(g, how, top, t) {
    if (top) {
      if (how === 'reversal' || how === 'sweep') this.think('reversed', {}, t, true);
      else if (g === 'mount') this.think('mounted', {}, t, true);
      else if (how === 'pass') this.think('passed', { gpos: GP_NAME[g] }, t);
    } else if (how === 'pass' || how === 'back') this.think('got_passed', { gpos: GP_NAME[g] }, t);
  }

  // ------------------------------------------------------------ defence hooks
  anticipate(tech, o) {
    const a = this.a;
    let p = 0.08 + a.fightIQ / 100 * 0.3 + (this.counterReady ? 0.12 : 0);
    const h = this.his[tech];
    if (h) p += Math.min(0.15, h.thr * 0.015);
    if (tech === 'overhand' || tech === 'rear_hook') { if (this.reads.overhand) p += 0.3; }
    if ((tech === 'double_leg' || tech === 'single_leg')) {
      p += this.sprawlReady ? 0.25 : 0;
      if (this.reads.shoot_backed && o.oR > 3.4) p += 0.3;
      if (this.hisTdAtt > 1) p += 0.1;
      if (this.campFocus === 'takedown_defence') p += 0.08;
    }
    if ((tech === 'leg_kick' || tech === 'calf_kick') && this.checkFocus) p += 0.25;
    if (SPEC_T[tech]) p += 0.08; // big wind-ups are easier to see
    let watched = false;
    if (this.watchTech && tech === this.watchTech) { p += 0.22; watched = true; }
    p -= (o.oSpeed - 60) / 400;
    if (o.wobble > 0.3) p *= 0.4;
    const read = this.rng.next() < clamp(p, 0.03, 0.85);
    if (read && watched && !this.flags.watchSaid) this.flags.watchSaid = this.remember('mem_watch', { tech: techName(tech) }, o.t);
    return read;
  }

  biteFeint(o) {
    let p = 0.18 + (100 - this.a.composure) / 220 - this.a.fightIQ / 600;
    if (this.habits.has('bites_feints')) p += 0.35;
    return this.rng.next() < clamp(p, 0.05, 0.8);
  }

  // v5: no evasive backflips (the owner: "people will go 'what are they doing?'"). Kept for API compatibility.
  wantsFlip() { return false; }

  // his blitz is coming: punish the entry?
  onBlitz(o) {
    const r = this.rng, a = this.a, st = this.style;
    if (o.pos !== 'stand' || o.wobble > 0.35) return null;
    let p = st.intercept * (0.6 + a.fightIQ / 250) * (this.plan === 'counter' ? 1.4 : 1) * (this.counterReady ? 1.5 : 1) * (this.tac.counter_the_entry ? 1.6 : 1);
    if (this.hisBlitz >= 4) p *= 1.25;
    if (r.next() < clamp(p, 0, 0.7)) {
      this.lastAttackT = o.t;
      if (this.hisBlitz >= 4 && !this.flags.blitzRead) this.flags.blitzRead = this.think('blitz_stop', {}, o.t);
      const s = this.p.style;
      let seq;
      if (s === 'kung_fu') seq = r.chance(0.6) ? [['side_kick', r.chance(0.7) ? 'body' : 'head']] : [['teep', 'body']];
      else if (s === 'kickboxer' || s === 'muay_thai') seq = r.chance(0.55) ? [['teep', 'body']] : r.chance(0.5) ? [['side_kick', 'body']] : [['body_kick', 'body']];
      else seq = r.chance(0.5) ? [['cross', 'head']] : [['jab', 'head'], ['cross', 'head']];
      return { kind: 'combo', seq, counter: true };
    }
    if (r.next() < a.footwork / 100 * 0.25) return { kind: 'move', mode: r.chance(0.5) ? 'exit_pivot' : 'exit_back', dur: 0.35 };
    return null;
  }

  wantsGuillotine(o) {
    const a = this.a;
    if (a.grappling < 62) return false;
    const p = (a.grappling - 55) / 100 * (this.p.style === 'bjj' ? 1.0 : 0.45) * this.subDecay();
    return this.rng.next() < p;
  }

  // after his strike resolved on me: counter / return fire?
  wantCounter(ev, o) {
    if (o.pos !== 'stand' || o.wobble > 0.4) return null;
    const a = this.a, r = this.rng;
    let p = 0;
    let exploit = null;
    const evaded = ev.outcome !== 'landed' && ev.outcome !== 'blocked';
    const kick = KICKS[ev.tech] === 1;
    const st = this.p.style;
    if (evaded) p = 0.08 + this.style.counter * 0.12 + a.fightIQ / 100 * 0.12;
    else if (ev.outcome === 'blocked') p = 0.06 + this.style.counter * 0.07;
    else p = (a.aggression / 100) * (st === 'brawler' ? 0.35 : 0.12) * (ev.dmg < 12 ? 1 : 0.3);
    if (ev.spec && evaded) p += 0.25; // a whiffed spinning kick leaves him open
    if (this.counterReady) p *= 1.9;
    if (this.plan === 'survive') p *= 0.4;
    if (this.coach) p *= 1 - this.leadK * 0.35;
    if (ev.tech === 'jab' && this.reads.jab_drop) { p += 0.45; exploit = 'jab_drop'; }
    if (kick && this.reads.slow_kicks) { p += 0.4; exploit = 'slow_kicks'; }
    if (ev.combo >= 1 && this.reads.chin_combo) { p += 0.3; exploit = 'chin_combo'; }
    if ((ev.tech === 'overhand' || ev.tech === 'rear_hook') && this.reads.overhand && evaded) { p += 0.35; exploit = 'overhand'; }
    if (o.d > 1.55 || r.next() >= clamp(p, 0, 0.9)) return null;
    let seq;
    if (exploit === 'jab_drop' || exploit === 'overhand') seq = r.chance(0.5) ? [['cross', 'head'], ['hook', 'head']] : [['overhand', 'head']];
    else if (exploit === 'slow_kicks') seq = r.chance(0.6) ? [['cross', 'head'], ['hook', 'head']] : [['leg_kick', 'legs']];
    else if (st === 'brawler') seq = r.chance(0.6) ? [['overhand', 'head']] : [['rear_hook', 'head']];
    else if (st === 'kung_fu') seq = r.chance(0.5) ? [['palm_strike', 'head'], ['side_kick', 'body']] : r.chance(0.6) ? [['side_kick', 'body']] : [['spinning_hook_kick', 'head']];
    else if (st === 'muay_thai' || st === 'kickboxer') seq = r.chance(0.5) ? [['cross', 'head'], ['leg_kick', 'legs']] : (r.chance(0.5) ? [['hook', 'head']] : [['body_kick', 'body']]);
    else if (o.d < 1.0) seq = r.chance(0.5) ? [['hook', 'head'], ['cross', 'head']] : [['uppercut', 'head'], ['hook', 'head']];
    else seq = r.chance(0.6) ? [['cross', 'head'], ['hook', 'head']] : [['cross', 'head']];
    if (seq.length > 1 && r.chance(0.4)) seq = [seq[0]];
    this.lastAttackT = o.t;
    return { kind: 'combo', seq, counter: evaded || exploit !== null, exploit, exit: this.chooseExit(o, ACTIONS[seq[0][0]].range) };
  }

  // ------------------------------------------------------------ plan update
  updatePlan(o) {
    const t = o.t;
    if (t - this.lastPlanEval < 1.0) return;
    this.lastPlanEval = t;
    const a = this.a;
    const rs = this.rstat[this.round];
    const myHurt = o.wobble > 0.55 || (o.hp.head < 20 && o.wobble > 0.25);
    const hisHurt = this.pWob > 0.55 || (this.pHead < 22 && this.pWob > 0.2);
    const held = t - this.planT;
    if (myHurt) {
      if (this.plan !== 'survive' && !this.swingBack) {
        if ((this.p.style === 'brawler' || this.voice === 'wild') && a.heart > 85 && this.rng.chance(0.35)) { this.swingBack = true; this.setPlan('pressure', 'Hurt, but I swing back. Make him respect it.', t); }
        else this.setPlan('survive', o.wobble > 0.45 ? 'My head is scrambled.' : 'Too much damage upstairs. Get through this.', t);
      }
      return;
    }
    this.swingBack = false;
    if (this.plan === 'survive') {
      if (o.wobble < 0.3 && held > 4) this.setPlan(this.basePlan === 'survive' ? 'counter' : this.basePlan, 'Head is clearing. Back to work.', t);
      return;
    }
    if (this.plan === 'finish') {
      if (this.pWob < 0.2 && held > 6) this.setPlan(this.basePlan, 'He survived. Reset.', t);
      return;
    }
    if (hisHurt && held > 2) {
      if (a.composure > 80 && this.rng.chance(0.25) && !this.tac.go_for_the_finish) return;
      this.setPlan('finish', 'He is hurt.', t); return;
    }
    if (held < 5) return;
    const roundLeft = o.roundLeft;
    const est = this.tally[this.round];
    const lastRound = o.lastRound;
    const behindFight = this.fightBehind();
    if (lastRound && roundLeft < 25 && behindFight > 8 && this.plan !== 'pressure' && this.plan !== 'wrestle') {
      if (a.wrestling > 75 && this.hisTd <= this.myTd) this.setPlan('wrestle', 'I am down on the cards. Need takedowns.', t);
      else this.setPlan('pressure', 'I am down on the cards. Time to take risks.', t);
      return;
    }
    if (lastRound && roundLeft < 20 && behindFight < -15 && this.plan !== 'outpoint' && this.p.style !== 'wrestler') {
      this.setPlan('outpoint', 'Up on the cards. Do not give him anything.', t); return;
    }
    if (this.myTdAtt >= 3 && this.myTd === 0 && this.plan === 'wrestle') {
      this.basePlan = this.p.style === 'bjj' ? 'clinch_work' : 'pressure';
      this.setPlan(this.basePlan, 'He stuffs everything. Make him pay on the feet first.', t); return;
    }
    if (this.myTd >= 2 && this.myTd >= this.myTdAtt * 0.5 && this.plan !== 'wrestle' && a.wrestling > 55 && this.tdOpen()) {
      this.basePlan = 'wrestle'; this.setPlan('wrestle', 'He has no takedown defence.', t); return;
    }
    if (this.pLegs < 55 && this.plan !== 'leg_attack' && a.kicking > 55) {
      this.basePlan = 'leg_attack';
      this.flags.oppLegs || (this.flags.oppLegs = this.think('opp_legs', {}, t));
      this.setPlan('leg_attack', 'His lead leg is going.', t); return;
    }
    if (this.pBody < 55 && this.plan !== 'body_attack') { this.basePlan = 'body_attack'; this.setPlan('body_attack', 'The body shots are breaking him.', t); return; }
    if (rs.his.land > rs.mine.land + 8 && held > 8 && a.wrestling > 65 && this.plan !== 'wrestle' && this.p.style !== 'boxer' && this.p.style !== 'kung_fu' && this.tdOpen()) {
      this.setPlan('wrestle', 'He is winning the striking. Change the fight.', t); return;
    }
    if (est[1] > est[0] + 25 && held > 8 && this.plan === 'counter') { this.setPlan('pressure', 'Waiting is losing me the round.', t); return; }
  }

  fightBehind() {
    let s = 0;
    for (let r = 1; r <= this.round; r++) s += this.tally[r][1] - this.tally[r][0];
    return s + this.rng.gauss(0, 4 + (100 - this.a.fightIQ) / 8);
  }

  // ------------------------------------------------------------ periodic reflection (thoughts)
  reflect(o) {
    const t = o.t;
    // memory thoughts early in round 1
    if (this.round === 1 && this.memLines.length && t > 0.7 + this.memSaid * 6.5) {
      const m = this.memLines[0];
      if (this.remember(m.key, m.vars, t)) { this.memLines.shift(); this.memSaid++; }
      return;
    }
    if (t - this.lastWorksEval < 2.0) return;
    this.lastWorksEval = t;
    const r = this.rng, a = this.a;
    if (o.sta < 38 && !this.flags['tired' + this.round]) { this.flags['tired' + this.round] = this.think('tired', {}, t); return; }
    if (this.pSta < 40 && !this.flags['otired' + this.round]) { this.flags['otired' + this.round] = this.think('opp_tired', {}, t); return; }
    if (o.hp.legs < 55 && !this.stanceSwitched && a.fightIQ > 55) {
      this.stanceSwitched = true; this.wantStanceSwitch = true;
      this.think('my_legs', {}, t, true); return;
    }
    if (this.hisLegDmg > 20 && !this.checkFocus) { this.checkFocus = 1; this.think('opp_kicks_legs', {}, t); return; }
    if (this.hisTdAtt >= 2 && !this.sprawlReady) { this.sprawlReady = true; if (this.style.shoot <= 1) this.think('opp_shoots', {}, t); return; }
    if (o.pos === 'stand' && o.fenceD < 0.8 && o.oR < o.r - 0.4 && r.chance(0.3) && !this.flags['fence' + this.round] && !this.style.cage) { this.flags['fence' + this.round] = this.think('fence', {}, t); return; }
    if (r.chance(0.5)) {
      let best = null, bestRate = 0, worst = null, worstRate = 1;
      for (const k in this.mine) {
        const s = this.mine[k];
        if (s.thr < 3) continue;
        const rate = s.land / s.thr;
        if (rate > bestRate && s.land >= 3) { bestRate = rate; best = k; }
        if (rate < worstRate && s.thr >= 5) { worstRate = rate; worst = k; }
      }
      if (best && bestRate > 0.5 && !this.flags['w_' + best]) { this.flags['w_' + best] = this.think('works', { tech: techName(best) }, t); return; }
      if (worst && worstRate < 0.2 && !this.flags['m_' + worst]) { this.flags['m_' + worst] = this.think('missing', { tech: techName(worst) }, t); return; }
    }
    let dang = null, dd = 0;
    for (const k in this.his) { if (this.his[k].dmg > dd) { dd = this.his[k].dmg; dang = k; } }
    if (dang && dd > 22 && !this.flags['d_' + dang]) { this.flags['d_' + dang] = this.think('danger', { tech: techName(dang) }, t); this.dangerTech = dang; return; }
    if (o.roundT > (o.roundSecs || 60) * 0.5 && o.roundT < (o.roundSecs || 60) * 0.83 && !this.flags['score' + this.round]) {
      const e = this.tally[this.round];
      const diff = e[0] - e[1] + r.gauss(0, 3 + (100 - a.fightIQ) / 10);
      if (diff > 6) this.flags['score' + this.round] = this.think('ahead', {}, t);
      else if (diff < -6) this.flags['score' + this.round] = this.think('behind', {}, t);
    }
  }

  // ------------------------------------------------------------ main decision
  decide(o) {
    this.perceive(o);
    this.updatePlan(o);
    this.reflect(o);
    if (o.t < 1.5 && this.round === 1 && !this.flags.open && !this.memLines.length) { this.flags.open = this.think('opening', {}, o.t); }
    switch (o.pos) {
      case 'stand': return this.decideStand(o);
      case 'clinch': return this.decideClinch(o);
      case 'ground_top': return this.decideTop(o);
      case 'ground_bottom': case 'ground_back': return this.decideBottom(o);
      case 'stunned': return this.decideStunned(o);
      default: return { kind: 'move', mode: 'hold', dur: 0.3 };
    }
  }

  decideStunned(o) {
    const r = this.rng;
    this.counterReady = false;
    if (o.d < 1.0 && this.a.clinch > 55 && r.chance(0.35)) return { kind: 'clinch' };
    if (o.d < 0.95 && this.style.shoot > 0.5 && r.chance(0.3)) return { kind: 'shoot', tech: 'double_leg' };
    return r.chance(0.6) ? { kind: 'guard', dur: 0.5 } : { kind: 'move', mode: 'out', dur: 0.4 };
  }

  // utility multiplier for spectacular techniques: risk (stamina, open after a miss) vs reward (crowd, finish)
  specMult(o) {
    let m = this.style.spec * (this.voice === 'cocky' || this.voice === 'wild' ? 1.35 : this.voice === 'cold' ? 0.8 : 1);
    if (this.pWob > 0.3 || this.pHead < 40) m *= 1.8;          // reward: a finish
    if (o.sta < 40) m *= 0.35;                                  // risk: gassed
    if (o.wobble > 0.25) m *= 0.3;
    if (o.lastRound && o.roundLeft < 20 && this.fightBehind() > 6) m *= 1.8; // need something big
    if (o.t - this.lastSpecT < 8) m *= 0.25;                    // do not spam them
    if (this.hisSpec >= 2) m *= 1.1;
    return m * this.flashK;
  }

  // pacing over the fight (v3): with rounds still to come, a fighter keeps something back; in the last
  // round he empties the tank. Cardio and composure decide how much he holds back.
  paceGap(o) {
    const left = (o.rounds || 3) - o.round;
    if (left <= 0) return 0.92;
    const k = 0.15 * (1.25 - this.a.stamina / 200) * (0.8 + this.a.composure / 250);
    return 1 + k * left;
  }

  chooseExit(o, firstR) {
    if (firstR >= 1.3) return null;
    const r = this.rng, a = this.a;
    const stay = this.style.stay * (PLANS[this.plan].stay || 1);
    if (r.next() < clamp(stay, 0, 0.9)) return null;
    const nearFence = o.fenceD < 1.3;
    return r.weighted(['back', 'pivot', 'angle'], [nearFence ? 0.25 : 1.0, a.footwork / 80 * (nearFence ? 2 : 1), a.fightIQ / 90 * (nearFence ? 1.6 : 0.9)]);
  }

  // ------------------------------------------------------------ anti-stalling (patience decays)
  // o.idle = seconds both have stood apart with no strike / takedown attempt (the engine's clock). My patience is stretched by
  // my counter appetite; it is shorter if I lead the standoff, if I am behind on my own scorecard (more so in the last round),
  // late in a round, after the crowd boos and (much) after the referee's warning. Past it the urge to lead grows (0..1.6).
  leadUrge(o) {
    const idle = o.idle || 0;
    if (idle < 2.5) return 0;
    const c = this.style.counter * PLANS[this.plan].counter;
    let pat = 5 + (c < 4 ? c : 4) * 0.7;
    if (this.leadsStandoff) pat *= 0.6; else if (this.oppCounter >= 0.9 && this.style.counter >= 0.9) pat *= 1.1;
    let behind = 0;
    for (let r = 1; r <= this.round; r++) behind += this.tally[r][1] - this.tally[r][0];
    if (behind > 4) pat *= o.lastRound ? 0.5 : 0.75;
    if (o.roundLeft < 25) pat *= 0.75;
    if (this.coach) pat *= clamp(1 - this.leadK * 0.4, 0.6, 1.4);   // v6: the coach's lead/counter balance
    if (o.refWarn) pat *= 0.4; else if (o.booed) pat *= 0.8;
    return clamp((idle - pat) / 2.5, 0, 1.6);
  }

  decideStand(o) {
    const r = this.rng, a = this.a, st = this.style, pl = PLANS[this.plan];
    const d = this.pd;
    this.counterReady = false;
    if (this.wantStanceSwitch) { this.wantStanceSwitch = false; return { kind: 'stance' }; }
    if (o.oPos === 'down') {
      if (this.pounceChoice === undefined) {
        const pounce = 0.2 + a.aggression / 300 + a.grappling / 400 + (this.plan === 'finish' ? 0.15 : 0) + (this.pHead < 30 ? 0.15 : 0) - a.composure / 600;
        this.pounceChoice = r.next() < pounce;
      }
      if (this.pounceChoice) return { kind: 'pounce' };
      return r.chance(0.12 + (this.voice === 'cocky' || this.voice === 'wild' ? 0.15 : 0)) ? { kind: 'taunt' } : { kind: 'move', mode: 'hold', dur: 0.4 };
    }
    this.pounceChoice = undefined;
    const opts = this._opts, wts = this._wts;
    opts.length = 0; wts.length = 0;
    const staF = clamp(o.sta / 70, 0.55, 1.1);
    const sinceAtk = o.t - this.lastAttackT;
    const gap = 4.5 * (1.55 - a.aggression / 100) / (st.pace * pl.attack) / staF * this.paceGap(o) / this.paceK;
    const lead = this.leadUrge(o);
    const urge = clamp(sinceAtk / gap, 0, 2.2);
    const leadW = 1 + lead;   // leading = jabs, leg kicks and feints first (their own extra mass below; power shots stay as they were)
    const leadIdx = this._leadIdx, leadRaw = this._leadRaw; leadIdx.length = 0; leadRaw.length = 0; let leadTot = 0;
    const hisHurt = this.pWob > 0.3;
    const cb = this.cornerBoost || NOBOOST;
    const legsW = (this.reads.lead_leg ? 2.2 : 1) * (this.myLegKicks > 4 && this.myLegChecked / this.myLegKicks > 0.5 ? 0.3 : 1) * (cb.legs || 1);
    const tiredGuard = this.reads.tired_guard && this.pSta < 45 ? 1.6 : 1;
    const flashy = (this.voice === 'cocky' || this.voice === 'wild' ? 1.4 : 0.8) * (this.coach ? this.flashK : 1);
    const tdStuffed = this.myTdAtt >= 3 && this.myTd === 0;
    const spm = this.specMult(o);
    const camp = this.campFocus;
    const blitzW = st.blitz * 1.45 * (0.6 + pl.in * 0.4) * (o.sta < 30 ? 0.5 : 1);
    const hkRange = d > 1.4 && d < 1.95 ? 1.5 : 1;
    let atkTotal = 0;
    let isLead = false;
    for (let i = 0; i < COMBO_IDS.length; i++) {
      const id = COMBO_IDS[i];
      let w = st.combos[id];
      if (!w) continue;
      const c = COMBOS[id];
      const R = c.R;
      // reach: direct if within lunge range; hand-led attacks from further out come off a blitz
      let blitz = false;
      if (d > R + c.lunge) { if (d > R + (c.punchy ? 1.9 : 1.1) || JUMP_T[c.t0]) continue; blitz = true; }
      else if (c.punchy && d > R + 0.15 && !JUMP_T[c.t0]) blitz = true;
      const fit = d < R - 0.55 ? 0.25 : 1;
      for (let k = 0; k < c.tags.length; k++) {
        const tg = c.tags[k];
        const m = pl.tag[tg]; if (m) w *= m;
        if (tg === 'jab') isLead = true;
        if (tg === 'legs') { w *= legsW; isLead = true; }
        else if (tg === 'body') w *= (cb.body || 1);
        else if (tg === 'jab') w *= (cb.jab || 1);
        else if (tg === 'power') { w *= (hisHurt ? 2 : 1) * tiredGuard * (cb.power || 1) * (camp === 'power' ? 1.2 : 1); if (o.sta < 35) w *= 0.6; }
        else if (tg === 'kick') { if (o.hp.legs < 45) w *= 0.5; if (camp === 'kicks') w *= 1.2; }
        else if (tg === 'wrestle') { w *= (cb.wrestle || 1); if (tdStuffed) w *= 0.3; }
        else if (tg === 'flashy') w *= flashy;
        else if (tg === 'spec') w *= spm * (camp === 'acrobatics' ? 1.3 : 1);
      }
      // v6: the coach's target mix (legs / body / head) and tactics
      if (this.coach) {
        w *= c.tags.indexOf('legs') >= 0 ? this.tgtK.legs : c.tags.indexOf('body') >= 0 ? this.tgtK.body : this.tgtK.head;
        if (c.shoot) w *= this.tdOpen() ? this.tdK : 0;
        if (this.tac.jab_first && c.tags.indexOf('jab') >= 0) w *= 1.4;
        if (this.tac.go_for_the_finish && hisHurt && c.tags.indexOf('power') >= 0) w *= 1.3;
      }
      // learned: favour what lands (this fight, and my brain's priors), avoid what gets stuffed
      const m = this.mine[c.t0];
      if (m && m.thr >= 3) w *= 0.6 + (m.land / m.thr) * 1.3;
      const pr = this.prior[c.t0]; if (pr) w *= pr;
      if (c.t0 === 'head_kick') w *= hkRange;
      w *= fit;
      if (blitz) w *= blitzW;
      atkTotal += w;
      if (isLead && lead > 0) { leadIdx.push(wts.length); leadRaw.push(w); leadTot += w; }
      isLead = false;
      opts.push(blitz ? c.bopt : c.opt); wts.push(w);
    }
    // cage kick: back to the fence, opponent in front at kicking range (contract A)
    if (st.cage && o.fenceBack <= 0.85 && d > 1.1 && d < 1.95) {
      const w = st.cage * 2.2 * spm * (o.oVin > 0.3 ? 1.6 : 1) * (this.prior.cage_kick || 1);
      atkTotal += w; opts.push('cage_kick'); wts.push(w);
    }
    const atkMass = urge * urge * 1.6 * (this.feintPending ? 2.5 : 1) * (this.coach ? 1 + this.leadK * 0.3 : 1);
    const norm = Math.max(atkTotal, this.styleTotal * 0.6);
    for (let i = 0; i < wts.length; i++) wts[i] = wts[i] / norm * atkMass;
    // anti-stalling: the lead's own mass goes to the jabs / leg kicks in reach (share by their weight)
    if (leadTot > 0) { const k = lead * LEAD_MASS / leadTot; for (let j = 0; j < leadIdx.length; j++) { const i = leadIdx[j]; wts[i] += leadRaw[j] * k; } }
    this.feintPending = false;
    const add = (w, code) => { if (w > 0) { opts.push(code); wts.push(w); } };
    // ---- grappling entries (wrestlers blitz in on the shot)
    // v6: a coach who wants takedowns gets some even from a striker, scaled by his wrestling
    const shootPref = (st.shoot + (this.tdK > 1 ? (this.tdK - 1) * 0.6 * a.wrestling / 100 : 0)) * pl.shoot * (cb.wrestle || 1) * (tdStuffed ? 0.3 : 1) * (this.habitShootBacked && o.fenceD < 0.9 ? 2.5 : 1) * (camp === 'wrestling' ? 1.25 : 1) * (this.coach ? (this.tdOpen() ? this.tdK : 0) : 1);
    if (d < 1.95) add(shootPref * urge * 0.17 * (this.pSta < 45 ? 1.5 : 1) * (d < 1.5 ? 1.2 : 0.6) * clamp((o.t - this.lastShootT) / 7, 0, 1), 'shoot');
    const clinchPref = st.clinch * pl.clinch * (a.clinch / 70) * (cb.clinch || 1) * (this.coach ? this.clinchK * (this.tac.clinch_knees ? 1.3 : 1) : 1);
    if (d < 1.55) add(clinchPref * urge * 0.3 * (d < 1.3 ? 1 : 0.6), 'clinch');
    // ---- movement: hold the range band
    const desired = this.range;
    add(lead * 0.9 * (d > 1.7 ? 1 : 0.3), 'in');   // pressure steps: take the centre, make him react
    add(Math.max(0, d - desired) * 2.4 * pl.in + (d > desired + 0.6 ? 0.6 : 0), 'in');
    add(Math.max(0, desired - d) * 2.8 * pl.out + (this.plan === 'survive' ? 0.6 : 0) + (d < 1.25 ? 0.5 : 0), 'out');
    add((0.35 + (o.fenceD < 1.0 ? 1.4 * (this.tac.stay_off_fence ? 1.7 : 1) : 0)) * pl.circle * (a.footwork / 70) / leadW, 'circle');
    add(pl.cut * (o.oR > 2.8 ? 0.9 : 0.35) * (this.reads.circle ? 1.6 : 1) * (this.reads.straight_back ? 1.3 : 1) * (a.footwork / 75) * (this.tac.cut_the_cage ? 1.6 : 1), 'cut');
    add(0.35 / (1 + lead * 2), 'hold');
    // ---- v5: the somersault kick (backflip kick). Rare: the flip appetite, room behind (>= 1.5 m), a fresh tank, the
    // opponent close (he is pressing in), and a long gap since the last one. A whiff leaves me open, so the spec
    // risk/reward (specMult) and what my brain learned about it (prior) scale it.
    if (st.flip && o.room >= SOMER.room && o.sta > 40 && o.wobble < 0.2 && o.t - this.lastFlipT > SOMER_GAP && d > 0.95 && d < 1.36) {
      const w = st.flip * SOMER_W * spm * flashy * (o.oVin > 0.3 ? 1.6 : 1) * (hisHurt ? 1.5 : 1) * (camp === 'acrobatics' ? 1.3 : 1) * (this.prior.somersault_kick || 1);
      add(w * urge, 'somersault_kick');
    }
    // ---- feint / counter / guard / taunt
    if (d < 2.2 + lead * 0.4) add(st.feint * (0.2 + lead * 0.15) * (a.fightIQ / 70) * (this.reads.bites_feints ? 2.5 : 1) * clamp(urge, 0.3, 1.2) * (this.tac.feint_heavy ? 1.8 : 1), 'feint');
    const exploitable = this.reads.jab_drop || this.reads.slow_kicks || this.reads.chin_combo || this.reads.overhand;
    add(st.counter * pl.counter * 0.35 * (exploitable ? 1.6 : 1) * (d < 2.1 ? 1 : 0.3) / (1 + lead * 2.5) * (this.coach ? clamp(1 - this.leadK * 0.6, 0.3, 1.8) : 1), 'counter');
    add((o.wobble > 0.25 ? 1.2 : 0.04) + (this.plan === 'survive' ? 0.4 : 0), 'guard');
    const taunty = this.voice === 'cocky' ? 0.03 : this.voice === 'wild' ? 0.025 : this.voice === 'philosophical' ? 0.004 : 0.002;
    add(taunty * (this.flags.justEvaded ? 6 : 1) * (d > 1.4 ? 1 : 0.2), 'taunt');
    this.flags.justEvaded = false;
    // ---- choose
    const sharp = a.fightIQ > 80 ? 3 : a.fightIQ > 60 ? 2 : 1;
    const noise = this.voice === 'wild' ? 0.5 : 0.25;
    let mx = 0;
    for (let i = 0; i < wts.length; i++) { wts[i] *= 1 + noise * (r.next() - 0.5); if (wts[i] > mx) mx = wts[i]; }
    if (mx > 0) for (let i = 0; i < wts.length; i++) { const w = wts[i] / mx; let q = w; for (let k = 1; k < sharp; k++) q *= w; wts[i] = q; }
    return this.finalise(opts[r.weightedIndex(wts)], o);
  }

  finalise(pick, o) {
    const r = this.rng;
    if (!pick) return { kind: 'move', mode: 'hold', dur: 0.3 };
    if (typeof pick !== 'string') {
      const c = COMBOS[pick.id];
      this.lastAttackT = o.t;
      let seq = c.seq;
      if (seq.length > 1 && r.chance(0.18)) seq = seq.slice(0, seq.length - 1);
      if (c.shoot) this.lastShootT = o.t;
      if (c.spec) this.lastSpecT = o.t;
      const lastR = ACTIONS[seq[seq.length - 1][0]].range;
      const exit = c.shoot ? null : this.chooseExit(o, Math.min(c.R, lastR));
      return { kind: pick.kind, seq, shoot: c.shoot, id: pick.id, exit };
    }
    switch (pick) {
      case 'cage_kick': this.lastAttackT = o.t; this.lastSpecT = o.t; return { kind: 'combo', seq: [['cage_kick', 'head']], id: 'cage_kick' };
      case 'somersault_kick': this.lastAttackT = o.t; this.lastSpecT = o.t; this.lastFlipT = o.t; return { kind: 'combo', seq: [['somersault_kick', 'head']], id: 'somersault_kick' };
      case 'shoot': this.lastAttackT = o.t; this.lastShootT = o.t; return { kind: 'shoot', tech: r.chance(0.55) ? 'double_leg' : 'single_leg' };
      case 'clinch': this.lastAttackT = o.t - 0.5; return { kind: 'clinch' };
      case 'feint': this.lastAttackT = o.t - 0.5; return { kind: 'feint' };
      case 'in': return { kind: 'move', mode: 'in', dur: 0.35 + r.next() * 0.35 };
      case 'out': return { kind: 'move', mode: 'out', dur: 0.3 + r.next() * 0.3 };
      case 'circle': return { kind: 'move', mode: 'circle', dir: this.habitCircle ? this.circleDir : (r.chance(0.5) ? 1 : -1), dur: 0.4 + r.next() * 0.5 };
      case 'cut': return { kind: 'move', mode: 'cut', dur: 0.4 + r.next() * 0.4 };
      case 'counter': this.counterReady = true; return { kind: 'counter', dur: 0.6 + r.next() * 0.8 };
      case 'guard': return { kind: 'guard', dur: 0.4 + r.next() * 0.4 };
      case 'taunt': return { kind: 'taunt' };
      default: return { kind: 'move', mode: 'hold', dur: 0.25 + r.next() * 0.3 };
    }
  }

  feintResult(bit, t) {
    this.feints++;
    if (bit && this.rng.next() < 0.4 + this.a.fightIQ / 160) {
      this.feintBites++;
      this.feintPending = true;
      if (this.memReads.bites_feints === 'pending') this.cue('bites_feints', true, t);
      else if (this.feintBites >= 2 && this.feintBites / this.feints > 0.45 && !this.reads.bites_feints) this.learn('bites_feints', t);
      else if (this.rng.chance(0.3)) this.think('feint_bite', {}, t);
    } else if (!bit && this.memReads.bites_feints === 'pending') this.cue('bites_feints', false, t);
  }

  decideClinch(o) {
    const r = this.rng, a = this.a, pl = PLANS[this.plan];
    const opts = [], wts = [];
    const add = (w, it) => { if (w > 0) { opts.push(it); wts.push(w); } };
    const clinchy = a.clinch / 70 * pl.clinch;
    const strikeW = (0.8 + clinchy) * (this.p.style === 'muay_thai' ? 1.8 : 1);
    for (const id in CLINCH_COMBOS) {
      let w = strikeW * (id.indexOf('knee') >= 0 ? (this.p.style === 'muay_thai' ? 1.5 : 0.8) : 0.7);
      if (id === 'uppercuts' && this.p.style === 'boxer') w *= 3;
      if (this.plan === 'body_attack' && id.indexOf('body') >= 0) w *= 2;
      if (this.tac.clinch_knees && id.indexOf('knee') >= 0) w *= 1.4;
      add(w * 0.5, { kind: 'combo', seq: CLINCH_COMBOS[id], id });
    }
    const wr = a.wrestling / 70;
    add(wr * wr * pl.shoot * 0.55 * (this.style.shoot + 0.3) * clamp((o.t - this.lastShootT) / 6, 0, 1) * (this.coach ? (this.tdOpen() ? this.tdK : 0) : 1), { kind: 'shoot', tech: r.chance(0.6) ? 'body_lock_trip' : 'hip_throw' });
    if (a.grappling > 70) add((a.grappling - 60) / 40 * 0.25 * (this.p.style === 'bjj' ? 2 : 1) * this.subDecay(), { kind: 'sub', tech: 'guillotine' });
    const wantOut = (this.p.style === 'boxer' || this.p.style === 'kickboxer' || this.p.style === 'counter_striker' || this.p.style === 'kung_fu' || this.plan === 'outpoint') ? 1.4 : 0.25;
    add(wantOut + o.clinchT / 4, { kind: 'break' });
    add(0.6 * (this.plan === 'survive' ? 3 : 1), { kind: 'hold', dur: 0.5 + r.next() * 0.6 });
    for (let i = 0; i < wts.length; i++) wts[i] *= wts[i];
    const pick = opts[r.weightedIndex(wts)];
    if (pick.kind === 'shoot') this.lastShootT = o.t;
    if (pick.kind === 'combo' && !this.flags.clinchThought && this.mine.knee && this.mine.knee.land >= 3) { this.flags.clinchThought = this.think('clinch_win', {}, o.t); }
    return pick;
  }

  // ground and pound burst: 3-8 strikes, the mix depends on the position
  gnpBurst(g, hurt) {
    const r = this.rng, a = this.a;
    let n = 3 + Math.floor(r.next() * (1 + a.aggression / 100 * 3 + (hurt ? 2 : 0) + (g === 'mount' ? 1.5 : 0)));
    if (n > 8) n = 8;
    const pool = GNP_POOL[g] || GNP_POOL.guard;
    const seq = [];
    for (let i = 0; i < n; i++) {
      const tech = r.weighted(pool[0], pool[1]);
      seq.push([tech, tech === 'gnp_body' ? 'body' : 'head']);
    }
    return seq;
  }

  decideTop(o) {
    const r = this.rng, a = this.a, st = this.p.style;
    const g = o.gpos || 'guard';
    if (!this.flags['top' + this.round] && r.chance(0.5)) this.flags['top' + this.round] = this.think(g === 'back' ? 'back_take' : 'top', {}, o.t);
    const opts = [], wts = [];
    const add = (w, it) => { if (w > 0) { opts.push(it); wts.push(w); } };
    const hurt = this.pHead < 45 || this.pWob > 0.2;
    const gnpStyle = st === 'bjj' ? 0.6 : st === 'wrestler' ? 1.1 : st === 'brawler' || st === 'pressure' ? 1.25 : 1;
    const gnpW = (a.power + a.aggression) / 140 * (this.plan === 'finish' ? 2 : 1) * (hurt ? 1.8 : 1) * gnpStyle * GP_GNP[g] * ((this.cornerBoost || NOBOOST).power || 1);
    add(gnpW * 1.25 * (this.tac.ground_and_pound ? 1.3 : 1), 'gnp');
    const grap = a.grappling / 80;
    const passPref = st === 'bjj' || st === 'wrestler' ? 1.3 : 0.8;
    if (g === 'guard' || g === 'half' || g === 'side') add(grap * passPref * (g === 'side' ? 0.9 : 1.0) * (this.campFocus === 'grappling' ? 1.2 : 1), 'pass');
    if (g === 'half' || g === 'side' || g === 'mount') add(grap * 0.45 * (st === 'bjj' ? 1.7 : 1) * (hurt ? 1.3 : 1), 'take_back');
    const subW = grap * (st === 'bjj' ? 1.5 : 0.5) * (this.pSta < 50 || hurt ? 1.4 : 1) * 0.45 * this.subDecay() * (this.tac.hunt_submissions ? 1.4 : 1);
    if (g === 'back') add(subW * 2.4, { kind: 'sub', tech: 'rear_naked_choke' });
    else if (g === 'side' || g === 'half') add(subW * (g === 'side' ? 1.1 : 0.7), { kind: 'sub', tech: r.chance(0.55) ? 'arm_triangle' : 'kimura' });
    else if (g === 'mount') add(subW * 1.2, { kind: 'sub', tech: 'arm_triangle' });
    add((st === 'wrestler' ? 0.9 : 0.45) * (o.lastRound && o.roundLeft < 25 && this.fightBehind() < 0 ? 2 : 1), { kind: 'hold', dur: 0.6 + r.next() * 0.6 });
    if (st !== 'wrestler' && st !== 'bjj' && o.oGrap > a.grappling + 15 && g === 'guard') add(0.5, { kind: 'disengage' });
    for (let i = 0; i < wts.length; i++) wts[i] *= wts[i];
    const pick = opts[r.weightedIndex(wts)];
    if (pick === 'gnp') {
      const seq = this.gnpBurst(g, hurt);
      if (seq.length >= 5) this.think('gnp_burst', { n: seq.length }, o.t);
      return { kind: 'combo', seq, gnp: true };
    }
    if (pick === 'pass') return { kind: 'pass' };
    if (pick === 'take_back') return { kind: 'take_back' };
    return pick;
  }

  decideBottom(o) {
    const r = this.rng, a = this.a, st = this.p.style;
    const g = o.gpos || 'guard';
    if (!this.flags['bot' + this.round] && r.chance(0.6)) this.flags['bot' + this.round] = this.think('bottom', {}, o.t);
    const opts = [], wts = [];
    const add = (w, it) => { if (w > 0) { opts.push(it); wts.push(w); } };
    const esc = this.campFocus === 'ground_escapes' ? 1.25 : 1;
    const hurt = o.wobble > 0.2;
    const staK = 0.5 + 0.5 * o.sta / 100;
    const wall = (o.fenceD < 1.0 ? 1.4 : 1) * clamp(o.groundT / 6, 0.3, 1); // settle first, then wall-walk
    if (g === 'back') {
      add((0.9 + a.grappling / 100) * esc * staK, { kind: 'bridge' });
      add((0.3 + a.wrestling / 200) * wall * esc * staK, { kind: 'stand_up' });
      add(0.6 + (hurt ? 0.5 : 0), { kind: 'tieup', dur: 0.6 });
    } else if (g === 'mount' || g === 'side') {
      add((g === 'mount' ? 1.25 : 1.0) * (0.5 + a.grappling / 150 + a.wrestling / 300) * esc * staK, { kind: 'bridge' });
      if (g === 'side') add((a.wrestling + a.footwork) / 200 * 0.6 * wall * esc * staK, { kind: 'stand_up' });
      add(0.55 + (hurt ? 0.6 : 0), { kind: 'tieup', dur: 0.5 + r.next() * 0.4 });
    } else {
      const guard = g === 'guard';
      add(a.grappling / 100 * (guard ? 0.9 : 0.75) * staK, { kind: 'sweep' });
      if (!guard) add(0.55 * esc * staK, { kind: 'bridge' });
      add((a.wrestling + a.footwork) / 200 * (st === 'bjj' ? 0.4 : 1.1) * wall * esc * staK, { kind: 'stand_up' });
      const subW = (a.grappling / 70) * (st === 'bjj' ? 1.4 : 0.25) * 0.35 * this.subDecay() * (this.tac.hunt_submissions ? 1.4 : 1);
      if (guard) add(subW, { kind: 'sub', tech: r.weighted(['armbar', 'triangle', 'guillotine'], [3, 3, 1.5]) });
      else add(subW * 0.35, { kind: 'sub', tech: 'guillotine' });
      if (guard) add(a.kicking / 100 * 0.45 * (st === 'kung_fu' || st === 'kickboxer' || st === 'muay_thai' ? 1.4 : 1), { kind: 'combo', seq: [['upkick', 'head']] });
      add(0.45 + (hurt ? 0.6 : 0), { kind: 'tieup', dur: 0.5 + r.next() * 0.5 });
    }
    for (let i = 0; i < wts.length; i++) wts[i] *= wts[i];
    return opts[r.weightedIndex(wts)];
  }

  subDecay() { let k = 1; for (let i = 0; i < this.subFails; i++) k *= 0.6; return k; }

  // ------------------------------------------------------------ round transitions
  newRound(round, rounds) {
    this.round = round;
    if (rounds) this.rounds = rounds;
    if (!this.tally[round]) this.tally[round] = [0, 0];
    if (!this.rstat[round]) this.rstat[round] = this.blankStats();
    this.roundThoughts = 0;
    this.lastThoughtT = -10;
    this.lastAttackT = -2;
    if (this.coach) this.coachRoundStart(round, this.rounds || rounds || 3);
  }

  cornerAdvice(oppProfile) {
    const r = this.rng, a = this.a;
    const s = this.rstat[this.round] || this.rstat[1];
    const me = s.mine, him = s.his;
    const rounds = this.rounds || 3, next = this.round + 1;
    const tips = [];
    let plan = this.basePlan, boost = {}, planSet = false;
    let dangerTech = null, dd = 0;
    for (const k in him.techDmg) if (him.techDmg[k] > dd) { dd = him.techDmg[k]; dangerTech = k; }
    const roundEst = this.tally[this.round][0] - this.tally[this.round][1];
    if (me.legs >= 4 && this.myLegChecked <= 1) {
      tips.push(`You landed ${me.legs} leg kicks and he ${this.myLegChecked ? 'checked one' : 'checked none'}. His lead leg is going. Keep chopping.`);
      boost.legs = 1.6;
      if (this.style.shoot <= 1) { plan = 'leg_attack'; planSet = true; }
    } else if (me.body >= 4) {
      tips.push(`${me.body} clean shots to the body. That is money in the bank, he is breathing through his mouth. Go back downstairs.`);
      boost.body = 1.6;
      if (this.style.shoot <= 1) { plan = 'body_attack'; planSet = true; }
    }
    if (this.hisTd >= 1 || this.hisTdAtt >= 2) {
      tips.push(`He shot ${this.hisTdAtt} time${this.hisTdAtt > 1 ? 's' : ''}${this.hisTd ? ` and got you down ${this.hisTd}` : ''}. Hips back, sprawl early, keep it standing.`);
      this.sprawlReady = true;
      if (!planSet && (this.p.style !== 'wrestler' && this.p.style !== 'bjj')) { plan = this.style.counter > 1 ? 'counter' : 'outpoint'; planSet = true; }
    }
    if (me.tdAtt >= 2 && me.td === 0) {
      if (this.style.shoot > 1 && a.clinch > 65) {
        tips.push(`He stuffed all ${me.tdAtt} of your shots in open space. Get to the clinch first, then take him down from there.`);
        plan = 'clinch_work'; planSet = true;
      } else tips.push(`He stuffed all ${me.tdAtt} of your shots. Hide them behind the punches. Hit first, then change levels.`);
      boost.wrestle = 0.7;
    } else if (me.td >= 1 && (this.p.style === 'wrestler' || this.p.style === 'bjj')) {
      tips.push(`He has nothing for your takedown. ${me.td} for ${me.tdAtt}. Do it again, and do it early.`);
      plan = 'wrestle'; boost.wrestle = 1.5; planSet = true;
    }
    if (this.hisBlitz >= 6 && this.style.intercept >= 0.3) tips.push(`He blitzed in ${this.hisBlitz} times. Same entry every time. Put your foot on his chest when he comes.`);
    if (dangerTech && dd > 22) {
      tips.push(`Watch the ${techName(dangerTech)}. That is what is hurting you. ${(DEFENCE_TIP[dangerTech] || 'Chin down, hands home, move your head.').replace(/\bmy\b/g, 'your').replace(/\bI\b/g, 'you')}`);
      if ((him.kd > 0 || him.hurt > 0) && !planSet) { plan = a.wrestling > 72 ? 'wrestle' : (this.style.counter > 1 ? 'counter' : 'outpoint'); planSet = true; }
    }
    if (me.kd > 0 || me.hurt > 0) {
      tips.push(`You hurt him in that round. He does not want another one of those. Go and get him.`);
      if (!planSet || plan === 'outpoint' || plan === 'counter') plan = this.style.shoot > 1 ? 'wrestle' : 'pressure';
      boost.power = 1.4; planSet = true;
    }
    if (this.pSta < 50) { tips.push(`He is tired. Look at him on the stool. Push the pace from the first second.`); if (!planSet) { plan = this.style.shoot > 1 ? 'wrestle' : 'pressure'; planSet = true; } }
    if (roundEst < -10 && !planSet) {
      tips.push(`You lost that round. You need this one. More volume, make him uncomfortable.`);
      plan = a.wrestling > 75 ? 'wrestle' : 'pressure';
    } else if (roundEst > 12 && tips.length < 2) {
      tips.push(`You are up a round. Do not get silly. Same plan, jab first.`);
      boost.jab = 1.5;
    }
    if (this.reads.jab_drop) tips.push(`He drops his hand when he jabs. You saw it. Make him pay over the top.`);
    else if (this.reads.lead_leg && plan !== 'leg_attack') { tips.push('He will not check. Kick that leg.'); boost.legs = 1.5; }
    if (!tips.length) tips.push(r.chance(0.5) ? `Close round. Win the first thirty seconds, set the tone. Jab, then go.` : `You are doing fine. More feints, then commit. Make him guess.`);
    // the state of the fight going into the last round(s)
    if (next === rounds && rounds > 1) {
      let fb = 0; for (let k = 1; k <= this.round; k++) fb += this.tally[k][0] - this.tally[k][1];
      tips.unshift(fb < -10 ? `Last round and you are behind on the cards. You need a finish or a big round. Everything you have left.`
        : fb > 14 ? `Last round. You are ahead. Stay smart, stay off the fence, do not give him the finish.`
        : `Last round. It is close. Whoever wants it more takes this. Leave it all in there.`);
    } else if (rounds >= 5 && next === 4) tips.unshift(`Championship rounds now. This is where the belt is won.`);
    const text = tips.slice(0, 3).join(' ');
    this.cornerBoost = boost;
    this.basePlan = plan;
    const pending = plan !== this.plan ? plan : null;
    this.plan = plan; this.planT = 60;
    this.range = PLANS[plan].range * 0.6 + this.style.range * 0.4 + this.rangeBias;
    this.pendingPlanEmit = { plan, text: this.planText(plan, pending ? 'Corner is right.' : 'Same plan, sharper.') };
    return text;
  }

  takePlanEmit() { const p = this.pendingPlanEmit; this.pendingPlanEmit = null; return p; }

  // what this agent takes home from the fight (consumed by learn() in brain.js)
  memo(me, op) {
    const reads = [];
    for (const h in this.reads) if (this.reads[h] && this.memReads[h] !== 'pending') reads.push(h);
    return {
      reads,                                   // habits I saw (or confirmed) in him tonight
      unconfirmed: Object.keys(this.memReads).filter(h => this.memReads[h] === 'pending'),
      fixed: this.fixedSeen.slice(),           // habits I remembered that he has fixed
      exploited: me.exploited,                 // my habits he punished: { habit: n }
      keyHurt: me.keyHurt,                     // the biggest shot I took { tech, dmg, round, time }
      plan: this.firstPlan,
      circleDir: this.circleSeen[0] === this.circleSeen[1] ? 0 : this.circleSeen[0] > this.circleSeen[1] ? 1 : -1,
      hisBlitz: this.hisBlitz, hisSpec: this.hisSpec,
      staEnd: Math.round(me.sta),              // my gas tank at the end (cardio camps)
    };
  }
}

const GP_NAME = { guard: 'full guard', half: 'half guard', side: 'side control', mount: 'mount', back: 'the back' };
const GP_GNP = { guard: 0.75, half: 0.9, side: 1.0, mount: 1.6, back: 1.0 };
const GNP_POOL = {
  guard: [['gnp_punch', 'gnp_body', 'gnp_hammerfist', 'gnp_elbow'], [3, 2.5, 2, 0.6]],
  half:  [['gnp_punch', 'gnp_elbow', 'gnp_body', 'gnp_hammerfist'], [3, 2, 2, 1.5]],
  side:  [['gnp_elbow', 'gnp_body', 'gnp_punch', 'gnp_hammerfist'], [2.5, 2.5, 2, 1]],
  mount: [['gnp_hammerfist', 'gnp_punch', 'gnp_elbow', 'gnp_body'], [3, 3, 2, 0.5]],
  back:  [['gnp_punch', 'gnp_hammerfist'], [3, 2.5]],
};
function cap1(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
