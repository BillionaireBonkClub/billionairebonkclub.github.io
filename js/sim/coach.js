// COACH game plans (CONTRACT-V6 §3, Season 4+). Pure ESM, no dependencies beyond fair.js (browser + Node).
//
// Before every Season-4+ fight a language model, acting as each fighter's head coach, writes a game plan. This module is
// the ONE definition of what a plan is:
//   - the KNOBS (strict, bounded, integers/enums only): the only part the sim sees (js/sim/agent.js maps them);
//   - the TEXT (keyToVictory, speech, ifWrong): shown on the site, never seen by the sim;
//   - normalizePlan(raw): validate + clamp anything (LLM JSON, a file, a memo) into canonical knobs;
//   - encodePlan / decodePlan: the compact on-chain form (one field of the PLAN memo, see docs/ONCHAIN.md);
//   - planHash: sha256 of the compact form (goes into the COMMIT memo for both corners);
//   - summarizePlan: deterministic "PLAN: stay long, kick the legs, no takedowns until R2" text from the knobs;
//   - the registry (setPlans / getPlans): which plans the career chain uses for (season, cycle).
// A failed / timed-out / capped LLM call publishes { default: true }: the agent then uses its procedural plan.
import { sha256HexSync } from './fair.js';

// ACTIVATION SWITCH (docs/SIM-API.md "COACH activation"). null = the coach is OFF in every season: no plans are needed,
// fetched or published, and every season after 3 plays exactly like Season 3 (S3 engine + S3 career version).
// At go-live set it to the NEXT season number (CONTRACT-V5: sim changes start at a season boundary), redeploy the site
// and start the publisher before that season's first fight.
const COACH_SEASON_DEFAULT = null;
// test-only override (never set in production): env AIS_COACH_SEASON (Node tools) / ?coach=N (browser, dev pages)
function coachOverride() {
  try {
    const v = typeof process !== 'undefined' && process.env ? process.env.AIS_COACH_SEASON
      : typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? new URLSearchParams(location.search).get('coach') : null;
    if (v == null || v === '') return undefined;
    if (v === 'off' || v === 'null') return null;
    const n = parseInt(v, 10);
    return n >= 4 ? n : undefined;   // never before Season 4 (S2/S3 are published without plans)
  } catch (e) { return undefined; }
}
const _ov = coachOverride();
export const COACH_SEASON = _ov === undefined ? COACH_SEASON_DEFAULT : _ov;
/** true when fights of `season` are simulated with COACH plans */
export function coachOn(season) { return COACH_SEASON != null && season != null && +season >= COACH_SEASON; }
export const PLAN_FORMAT = 'AIS-PLAN1';

// base game plans the agent already understands (agent.js PLANS), with their one-letter chain codes
export const PLAN_IDS = ['pressure', 'counter', 'outpoint', 'wrestle', 'clinch_work', 'body_attack', 'leg_attack'];
const PLAN_CODE = { pressure: 'p', counter: 'c', outpoint: 'o', wrestle: 'w', clinch_work: 'k', body_attack: 'b', leg_attack: 'l' };
const CODE_PLAN = Object.fromEntries(Object.entries(PLAN_CODE).map(([k, v]) => [v, k]));

// the fixed tactic list (2-4 per plan). code = 2 letters on chain; desc = the summary phrase; what the agent does is in agent.js
export const TACTICS = {
  jab_first:         { code: 'jf', desc: 'jab first' },
  feint_heavy:       { code: 'fh', desc: 'feint a lot' },
  cut_the_cage:      { code: 'cc', desc: 'cut off the cage' },
  stay_off_fence:    { code: 'sf', desc: 'stay off the fence' },
  counter_the_entry: { code: 'ce', desc: 'kick him on the way in' },
  check_leg_kicks:   { code: 'ck', desc: 'check the leg kicks' },
  sprawl_ready:      { code: 'sr', desc: 'sprawl early' },
  head_movement:     { code: 'hm', desc: 'move the head' },
  clinch_knees:      { code: 'kn', desc: 'knees in the clinch' },
  ground_and_pound:  { code: 'gp', desc: 'ground and pound' },
  hunt_submissions:  { code: 'hs', desc: 'hunt the submission' },
  fast_start:        { code: 'fs', desc: 'fast start' },
  strong_finish:     { code: 'sl', desc: 'empty the tank late' },
  go_for_the_finish: { code: 'gf', desc: 'go for the finish when he is hurt' },
};
export const TACTIC_IDS = Object.keys(TACTICS);
const CODE_TACTIC = Object.fromEntries(TACTIC_IDS.map(k => [TACTICS[k].code, k]));

// bounds (all integers): the canonical knobs
export const BOUNDS = {
  range: [-30, 30],      // cm vs the fighter's natural distance (negative = closer)
  pace: [70, 130],       // % work rate
  lead: [-100, 100],     // -100 = wait and counter, +100 = always lead
  takedowns: [0, 100],   // takedown appetite (50 = his normal)
  tdFromRound: [1, 5],   // no takedown attempts before this round
  clinch: [0, 100],      // clinch appetite (50 = his normal)
  flash: [0, 100],       // spinning / flying / flip appetite (50 = his normal)
  target: [10, 70],      // head / body / legs share (%), the three sum to 100
};
export const TEXT_MAX = { keyToVictory: 140, speechLine: 160, speechLines: 3, ifWrong: 180 };

const clampI = (v, [lo, hi], d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? (n < lo ? lo : n > hi ? hi : n) : d; };
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** default (procedural) plan */
export const DEFAULT_PLAN = Object.freeze({ default: true });
export const isDefault = p => !p || p.default === true;

// head/body/legs shares -> integers in [10, 70] that sum to exactly 100 (largest remainder)
function normTargets(t) {
  const raw = [t && t.head, t && t.body, t && t.legs].map(v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; });
  let s = raw[0] + raw[1] + raw[2];
  let w = s > 0 ? raw.map(v => v / s * 100) : [50, 25, 25];
  for (let it = 0; it < 4; it++) {                 // clamp to the bounds, renormalise the free ones
    let fixed = 0, free = 0;
    w = w.map(v => (v < 10 ? 10 : v > 70 ? 70 : v));
    s = w[0] + w[1] + w[2];
    if (Math.abs(s - 100) < 1e-9) break;
    w.forEach(v => { if ((s > 100 && v > 10) || (s < 100 && v < 70)) free += v; else fixed += v; });
    if (free <= 0) break;
    const k = (100 - fixed) / free;
    w = w.map(v => ((s > 100 && v > 10) || (s < 100 && v < 70) ? v * k : v));
  }
  const fl = w.map(Math.floor);
  let left = 100 - fl[0] - fl[1] - fl[2];
  const order = [0, 1, 2].sort((a, b) => (w[b] - fl[b]) - (w[a] - fl[a]) || a - b);
  for (let i = 0; left > 0 && i < 3; i++) { if (fl[order[i]] < 70) { fl[order[i]]++; left--; } }
  return { head: fl[0], body: fl[1], legs: fl[2] };
}

/**
 * normalizePlan(raw) -> canonical plan or DEFAULT_PLAN. Accepts the LLM's JSON (or a stored plan). Anything missing or
 * out of range is clamped/defaulted; unknown tactics are dropped; text fields go to plan.text (never to the sim).
 * Returns DEFAULT_PLAN when raw is not usable (null, {default:true}, no valid base plan).
 */
export function normalizePlan(raw, rounds = 5) {
  if (!raw || typeof raw !== 'object' || raw.default === true) return DEFAULT_PLAN;
  const plan = PLAN_IDS.includes(raw.plan) ? raw.plan : null;
  if (!plan) return DEFAULT_PLAN;
  const nR = Math.max(1, Math.min(5, Math.floor(+rounds) || 5));
  const tactics = [];
  for (const t of Array.isArray(raw.tactics) ? raw.tactics : []) if (TACTICS[t] && !tactics.includes(t) && tactics.length < 4) tactics.push(t);
  tactics.sort((a, b) => TACTIC_IDS.indexOf(a) - TACTIC_IDS.indexOf(b));
  const rr = [];
  for (const x of Array.isArray(raw.rounds) ? raw.rounds : []) {
    if (!x || typeof x !== 'object') continue;
    const r = clampI(x.round ?? x.r, [1, nR], null);
    if (r == null || rr.some(y => y.r === r)) continue;
    const e = { r, pace: clampI(x.pace, BOUNDS.pace, 100) };
    if (PLAN_IDS.includes(x.plan) && r > 1) e.plan = x.plan;   // round 1 = the base plan
    if (e.pace === 100 && !e.plan) continue;      // no-op
    rr.push(e);
  }
  rr.sort((a, b) => a.r - b.r);
  const out = {
    plan,
    range: clampI(raw.range, BOUNDS.range, 0),
    pace: clampI(raw.pace, BOUNDS.pace, 100),
    lead: clampI(raw.lead, BOUNDS.lead, 0),
    targets: normTargets(raw.targets),
    takedowns: clampI(raw.takedowns, BOUNDS.takedowns, 50),
    tdFromRound: clampI(raw.tdFromRound, [1, nR], 1),
    clinch: clampI(raw.clinch, BOUNDS.clinch, 50),
    flash: clampI(raw.flash, BOUNDS.flash, 50),
    tactics,
    rounds: rr,
  };
  return out;
}

/** the display text of an LLM answer (never seen by the sim) */
export function normalizeText(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const sp = Array.isArray(r.speech) ? r.speech : typeof r.speech === 'string' ? r.speech.split(/\n+/) : [];
  return {
    keyToVictory: cleanText(r.keyToVictory, TEXT_MAX.keyToVictory),
    speech: sp.map(s => cleanText(s, TEXT_MAX.speechLine)).filter(Boolean).slice(0, TEXT_MAX.speechLines),
    ifWrong: cleanText(r.ifWrong, TEXT_MAX.ifWrong),
  };
}

// ------------------------------------------------------------------ compact (chain) form
// knobs:  <plan>,<range>,<pace>,<lead>,<head>,<body>,<legs>,<td>,<tdFrom>,<clinch>,<flash>,<tactics a.b.c>,<rounds r:pace:plan.r:pace:plan>
//   e.g.  o,20,95,-40,30,20,50,0,2,20,60,ck.sf.jf,3:115:p          default plan = D
export function encodePlan(p) {
  if (isDefault(p)) return 'D';
  const t = p.targets;
  return [PLAN_CODE[p.plan], p.range, p.pace, p.lead, t.head, t.body, t.legs, p.takedowns, p.tdFromRound, p.clinch, p.flash,
    p.tactics.map(x => TACTICS[x].code).join('.'),
    p.rounds.map(e => e.r + ':' + e.pace + ':' + (e.plan ? PLAN_CODE[e.plan] : '')).join('.')].join(',');
}
export function decodePlan(s) {
  if (s === 'D' || s == null || s === '') return DEFAULT_PLAN;
  const f = String(s).split(',');
  if (f.length !== 13 || !CODE_PLAN[f[0]]) return null;
  const n = i => (f[i] === '' ? NaN : Number(f[i]));
  const raw = {
    plan: CODE_PLAN[f[0]], range: n(1), pace: n(2), lead: n(3), targets: { head: n(4), body: n(5), legs: n(6) },
    takedowns: n(7), tdFromRound: n(8), clinch: n(9), flash: n(10),
    tactics: f[11] ? f[11].split('.').map(c => CODE_TACTIC[c]).filter(Boolean) : [],
    rounds: f[12] ? f[12].split('.').map(x => { const [r, pace, pl] = x.split(':'); return { r: +r, pace: +pace, plan: pl ? CODE_PLAN[pl] : undefined }; }) : [],
  };
  const p = normalizePlan(raw);
  return encodePlan(p) === s ? p : null;          // only canonical encodings are valid
}
/** sha256 (hex) of a plan's canonical compact form: what the COMMIT memo carries per corner */
export function planHash(p) { return sha256HexSync(PLAN_FORMAT + ':' + encodePlan(isDefault(p) ? DEFAULT_PLAN : p)); }

// ------------------------------------------------------------------ deterministic summary text
const PLAN_PHRASE = {
  pressure: 'walk him down', counter: 'make him lead and counter', outpoint: 'outpoint him at range', wrestle: 'wrestle him',
  clinch_work: 'tie him up and knee', body_attack: 'break the body', leg_attack: 'chop the legs',
};
/** short list of phrases: ['stay long', 'kick the legs', 'no takedowns until R2', ...] */
export function planPhrases(p) {
  if (isDefault(p)) return [];
  const out = [];
  if (p.range >= 12) out.push('stay long'); else if (p.range <= -12) out.push('get close');
  out.push(PLAN_PHRASE[p.plan]);
  const t = p.targets;
  if (t.legs >= 40 && p.plan !== 'leg_attack') out.push('kick the legs');
  else if (t.body >= 40 && p.plan !== 'body_attack') out.push('go to the body');
  else if (t.head >= 60) out.push('head hunt');
  if (p.pace >= 115) out.push('push the pace'); else if (p.pace <= 85) out.push('pace yourself');
  if (p.lead <= -40 && p.plan !== 'counter') out.push('counter'); else if (p.lead >= 50 && p.plan !== 'pressure') out.push('lead the dance');
  if (p.takedowns <= 10) out.push('no takedowns');
  else if (p.tdFromRound > 1) out.push(`no takedowns until R${p.tdFromRound}`);
  else if (p.takedowns >= 80 && p.plan !== 'wrestle') out.push('take him down');
  if (p.flash >= 80) out.push('throw the spinning stuff'); else if (p.flash <= 15) out.push('nothing fancy');
  for (const x of p.tactics) if (out.length < 6) out.push(TACTICS[x].desc);
  for (const e of p.rounds) if (out.length < 7 && e.plan) out.push(`R${e.r}: ${PLAN_PHRASE[e.plan]}`);
  return out;
}
export function summarizePlan(p) { return isDefault(p) ? 'PLAN: his own instincts (no coach plan)' : 'PLAN: ' + planPhrases(p).slice(0, 4).join(', '); }

// ------------------------------------------------------------------ registry: the plans the career chain uses
// key season:cycle -> [planRed, planBlue] (normalised). Filled by the site (host index / chain fallback) and by the Node tools.
const REG = new Map();
const rk = (season, cycle) => season + ':' + cycle;
export function setPlans(season, cycle, pair) {
  if (!Array.isArray(pair) || pair.length !== 2) throw new Error('setPlans: need [red, blue]');
  REG.set(rk(season, cycle), [isDefault(pair[0]) ? DEFAULT_PLAN : pair[0], isDefault(pair[1]) ? DEFAULT_PLAN : pair[1]]);
}
export function getPlans(season, cycle) { return REG.get(rk(season, cycle)) || null; }
export function hasPlans(season, cycle) { return REG.has(rk(season, cycle)); }
export function clearPlans() { REG.clear(); }
export function planCount(season) { let n = 0; for (const k of REG.keys()) if (k.startsWith(season + ':')) n++; return n; }

/** a season index document (plans.json) -> registered entries; returns the number of cycles loaded.
 *  doc = { format: 'AIS-COACH1', season, plans: { "<cycle>": { red: { knobs, hash }, blue: { knobs, hash } } } } */
export function loadIndex(doc) {
  if (!doc || !doc.plans) return 0;
  let n = 0;
  for (const [c, e] of Object.entries(doc.plans)) {
    const pr = decodePlan(e.red && e.red.knobs), pb = decodePlan(e.blue && e.blue.knobs);
    if (!pr || !pb) continue;
    if ((e.red.hash && e.red.hash !== planHash(pr)) || (e.blue.hash && e.blue.hash !== planHash(pb))) continue;
    setPlans(doc.season, +c, [pr, pb]); n++;
  }
  return n;
}

/** thrown by the career chain when a Season-4+ fight's plans are not known (the site shows the fight as loading) */
export class PlansMissingError extends Error {
  constructor(season, cycle) { super(`coach plans for S${season} cycle ${cycle} are not available`); this.name = 'PlansMissingError'; this.season = season; this.cycle = cycle; this.plansMissing = true; }
}
