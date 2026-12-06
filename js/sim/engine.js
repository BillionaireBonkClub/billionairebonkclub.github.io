// AI SPORTS fight engine (contract §4 + CONTRACT-V2 A/B/C/D).
// simulateFight({ red, blue, seed, rounds, roundSecs, frames, brains }) -> FightData
// 20 Hz ticks. Two independent FighterAgents decide; this engine is the physics,
// the referee and the judges. Deterministic: seeded RNG only; trig only for output yaw.
//
// v2: acceleration-limited steering (no snaps, clinch/ground transitions are steered),
// blitz entries + exits, kung fu / spectacular techniques, a positional ground game
// (F.gpos), and persistent brains (memory across fights) handed to the agents.
//
// v3 (CONTRACT-V3): 3 rounds (5 for title fights), pacing + between-round recovery, corner advice every
// break, judging over N rounds. Fluency: every pos/gpos change is covered by an event with a `dur`
// (the action the playback interpolates over); cancelled actions have their event `dur` cut to the
// moment they stopped (never two actions at once per fighter); on the ground both bodies' footprints
// stay inside the fence (the pair rotates along the fence, takedowns plan their landing) and there is
// always an action going (posture / pressure / tie_up / hip_escape / failed sweeps are real actions).
//
// v5 (CONTRACT-V5, Season 3+ only; Season <= 2 runs the frozen js/sim/engines/s2/): no standalone backflip, the rare
// somersault_kick (backflip kick) instead, and smoother footwork (range dead band, no turn-back within REV_GAP, no stale
// pre-strike movement, softer fence braking).

import { ACTIONS, OCTAGON } from './actions.js';
import { Rng } from './rng.js';
import { FighterAgent } from './agent.js';
import { TECH_NAMES } from './voice.js';
import * as ENG_S2 from './engines/s2/engine.js';
import * as ENG_S3 from './engines/s3/engine.js';
import { seedCycle } from './fair.js';
import { seasonOf } from './schedule.js';
import { COACH_SEASON, coachOn } from './coach.js';

// ------------------------------------------------------------------ engines per season (CONTRACT-V5)
// RULE: a sim change takes effect at the NEXT season. Fights are published on chain and re-verified by re-running the sim,
// so a season's fights must always be re-simulated by the engine that ran them:
//   season <= 2  -> js/sim/engines/s2/engine.js (frozen copy, never edited)
//   season == 3  -> js/sim/engines/s3/engine.js (frozen copy, never edited; S3 = 5 Dec 2026)
//   season >= 3  -> js/sim/engines/s3/ while the coach is OFF (coach.js COACH_SEASON null: the shipped default)
//   coachOn(season) -> this file (the live engine, with the COACH game plans of CONTRACT-V6 §3; activation: docs/SIM-API.md)
// engineFor(season) is the ONE entry point (career.js, markets.js, the site, build-snapshot, tools/chain/sim-adapter.mjs).
// simulateFight(opts) also routes on opts.season (career.fightArgs and the site pass it); without a season it runs the latest.
// coach OFF (coach.js COACH_SEASON null): seasons >= 3 all run the frozen S3 engine (this file without plans is identical
// to it, but routing them there keeps S4+ provably S3 until the coach is activated at a season boundary)
export const LATEST_SEASON_ENGINE = 4;   // id of this engine
export function engineSeasonOf(season) {
  if (season === undefined || season === null) return COACH_SEASON != null ? LATEST_SEASON_ENGINE : 3;
  return +season <= 2 ? 2 : coachOn(season) ? LATEST_SEASON_ENGINE : 3;
}
const ENGINES = {
  2: { id: 's2', season: 2, simulateFight: ENG_S2.simulateFight, describeFight: ENG_S2.describeFight, SPECTACULAR: ENG_S2.SPECTACULAR },
  3: ENG_S3.engineFor(3),   // the frozen copy's own { id: 's3', simulateFight: its simulateLatest, ... }
  4: null, // filled below (this module)
};
export function engineFor(season) { return ENGINES[engineSeasonOf(season)]; }
// the season a simulateFight call belongs to: opts.season, else the season of the schedule seed (fair.fightSeed), else latest
export function seasonForArgs(opts) {
  if (!opts) return undefined;
  if (opts.season !== undefined && opts.season !== null) return opts.season;
  const c = opts.seed !== undefined ? seedCycle(opts.seed) : null;
  return c === null ? undefined : seasonOf(c);
}
export function simulateFight(opts) {
  return engineFor(seasonForArgs(opts)).simulateFight(opts);
}

const AP = OCTAGON.apothem;
const RMAX = AP - 0.35;                 // root limit along every face normal
const S2 = 0.7071067811865476;
const NRM = [[1, 0], [S2, S2], [0, 1], [-S2, S2], [-1, 0], [-S2, -S2], [0, -1], [S2, -S2]];
const MINSEP = 0.62;
const RMAX2 = RMAX * RMAX, SOFT_R2 = (RMAX - 1.2) * (RMAX - 1.2);
const CLINCH_D = 0.55;
const GROUND_D = 0.55;
const ACC = 14;          // m/s^2 (contract A)
// v5 footwork smoothness: a dead band around the preferred range (no dithering in and out of it) and a minimum time
// between two turn-backs of the root (REV_GAP, measured on travel faster than REV_V)
const RANGE_DB = 0.1, REV_GAP = 0.4, REV_V = 0.35;
const deadband = e => (e > RANGE_DB ? e - RANGE_DB : e < -RANGE_DB ? e + RANGE_DB : 0);
const VMAX = 4.5;        // m/s (blitz peak)
const PI = 3.141592653589793;
// ground footprint of the PAIR along the bottom fighter's axis u (u points from the bottom's hips to the
// top fighter): the bottom's head 1.0 m behind his hips, the top's head/knees reach at most 1.55 m ahead
// (top root at +0.55, +1.0 beyond it; symmetric so a reversal never needs a move). Shoulders +-0.3 wide.
const GFP = [[-1.0, 0], [-0.8, 0.3], [-0.8, -0.3], [1.55, 0], [1.35, 0.3], [1.35, -0.3]];
const GLIM = AP - 0.13;                  // every footprint point stays this far inside the fence plane
const GFREE_R = GLIM - 1.6;              // closer to the centre than this: nothing to check
const ROT_MAX = 1.3;                     // rad/s: how fast the pair may rotate along the fence
// rotations tried when planning a ground landing: [cos, sin] of 0, +-20, +-40, +-60, +-80, +-100 degrees
const ROTS = [[1, 0], [0.9396926207859084, 0.3420201433256687], [0.9396926207859084, -0.3420201433256687],
  [0.766044443118978, 0.6427876096865393], [0.766044443118978, -0.6427876096865393], [0.5, 0.8660254037844386], [0.5, -0.8660254037844386],
  [0.17364817766693041, 0.984807753012208], [0.17364817766693041, -0.984807753012208], [-0.17364817766693041, 0.984807753012208], [-0.17364817766693041, -0.984807753012208]];
const ROT_ANG = [0, 0.349, 0.349, 0.698, 0.698, 1.047, 1.047, 1.396, 1.396, 1.745, 1.745];
// event durations for reactions / transitions that are not in ACTIONS (the playback blends over them)
// anti-stalling (S3 pre-season amendment, also in js/sim/engines/s3/): seconds of standing time with no strike / takedown
// attempt before the crowd boos and before the referee warns both fighters to work (once per stretch; never in the last
// STALL_END s of a round). Events: { type: 'crowd', mood: 'boo', reason: 'stalemate', idle } and { type: 'ref_warn', reason: 'inactivity', idle }
const STALL_BOO = 7, STALL_REF = 9, STALL_END = 4;
const KD_FALL = 0.6, GET_UP = 0.8, BREAK_DUR = 0.5, POUNCE_DUR = 0.6;

const KICK = { teep: 1, leg_kick: 1, calf_kick: 1, body_kick: 1, head_kick: 1, spinning_back_kick: 1, flying_knee: 1, knee: 1, side_kick: 1, axe_kick: 1, spinning_hook_kick: 1, crane_kick: 1, tornado_kick: 1, cage_kick: 1, upkick: 1, somersault_kick: 1 };
// v5: the standalone backflip is gone (S2 replays use the frozen engine); the somersault kick is the flashy flip now
export const SPECTACULAR = { tornado_kick: 1, spinning_hook_kick: 1, cage_kick: 1, somersault_kick: 1, crane_kick: 1, flying_knee: 1, spinning_back_kick: 1 };
const JUMPS = { superman_punch: 1, flying_knee: 1, tornado_kick: 1, crane_kick: 1 };
const BASE_ACC = {
  jab: 0.5, cross: 0.42, hook: 0.38, rear_hook: 0.34, uppercut: 0.36, overhand: 0.3, superman_punch: 0.3, spinning_backfist: 0.24,
  teep: 0.5, leg_kick: 0.56, calf_kick: 0.56, body_kick: 0.46, head_kick: 0.25, spinning_back_kick: 0.28, knee: 0.55,
  flying_knee: 0.24, elbow: 0.42,
  palm_strike: 0.47, side_kick: 0.45, axe_kick: 0.3, spinning_hook_kick: 0.25, crane_kick: 0.27, tornado_kick: 0.22, cage_kick: 0.3, somersault_kick: 0.29,
  gnp_punch: 0.46, gnp_elbow: 0.4, gnp_hammerfist: 0.52, gnp_body: 0.56, upkick: 0.3,
};
const TD_BASE = { double_leg: 0.31, single_leg: 0.28, body_lock_trip: 0.34, hip_throw: 0.28 };
const SUB_BASE = { guillotine: 0.15, arm_triangle: 0.19, rear_naked_choke: 0.27, armbar: 0.18, triangle: 0.17, kimura: 0.15 };
const SUB_NAMES = { guillotine: 'Guillotine choke', arm_triangle: 'Arm-triangle choke', rear_naked_choke: 'Rear-naked choke', armbar: 'Armbar', triangle: 'Triangle choke', kimura: 'Kimura' };
// ground and pound by position
const GP_DMG = { guard: 0.4, half: 0.5, side: 0.6, mount: 0.78, back: 0.62 };
const GP_ACC = { guard: 0.85, half: 0.95, side: 1.05, mount: 1.15, back: 1.0 };
const GP_NEXT = { guard: 'half', half: 'side', side: 'mount' };
// takedown landing positions
const TD_LAND = {
  double_leg: [['guard', 'half', 'side'], [0.45, 0.35, 0.2]],
  single_leg: [['guard', 'half', 'side'], [0.5, 0.4, 0.1]],
  body_lock_trip: [['half', 'side', 'mount'], [0.45, 0.4, 0.15]],
  hip_throw: [['side', 'half', 'mount'], [0.55, 0.3, 0.15]],
};

const DMG_K = 12.6, KO_T = 36, KD_T = 26.5, ROCK_T = 10;   // 12.9 -> 12.6 with the anti-stalling amendment (more exchanges: keeps the finish rate ~59%)
const r3 = v => Math.round(v * 1000) / 1000;
const r1 = v => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const an = s => (/^[aeiou]/.test(s) ? 'an ' : 'a ') + s;

function blankStats() { return { sigAtt: 0, sigLanded: 0, totalLanded: 0, headLanded: 0, bodyLanded: 0, legLanded: 0, kdown: 0, tdAtt: 0, td: 0, subAtt: 0, ctrlSecs: 0, kicksLanded: 0, blitz: 0, specAtt: 0, specLanded: 0, gnp: 0, passes: 0, reversals: 0 }; }
// v4 scorecards: the robot judges' panel (3 per fight, deterministic per fight)
export const JUDGES = ['ADA LOVEBOLT', 'CHIP HARGREAVES', 'DORIS DATAFRAME', 'FRANK N. STEIN-9', 'GLORIA GIGAHERTZ', 'HAL 10-10', 'IRIS INTEGER',
  'JUDGE ROMULUS', 'KAREN KILOBYTE', 'MARVIN MAINBOARD', 'NORA NANOTUBE', 'OTTO OSCILLATOR', 'PENNY PISTON', 'RITA RESISTOR', 'SAL VOLTAIRE', 'TESS TELEMETRY'];
const ROUND_STAT_KEYS = ['sigLanded', 'sigAtt', 'headLanded', 'bodyLanded', 'legLanded', 'kdown', 'td', 'tdAtt', 'subAtt', 'ctrlSecs'];
function blankTally() { return { dmg: 0, sig: 0, att: 0, kd: 0, td: 0, ctrl: 0, subAtt: 0, rocked: 0 }; }

function detailFor(tech, b) {
  const south = b.stance === 'southpaw';
  const rear = south ? 'left' : 'right', lead = south ? 'right' : 'left';
  switch (tech) {
    case 'jab': return 'Jab';
    case 'cross': return `Straight ${rear}`;
    case 'hook': return `${cap(lead)} hook`;
    case 'rear_hook': return `${cap(rear)} hook`;
    case 'uppercut': return 'Uppercut';
    case 'overhand': return `Overhand ${rear}`;
    case 'superman_punch': return 'Superman punch';
    case 'spinning_backfist': return 'Spinning backfist';
    case 'head_kick': return 'Head kick';
    case 'body_kick': return 'Body kick';
    case 'spinning_back_kick': return 'Spinning back kick';
    case 'teep': return 'Front kick';
    case 'knee': return 'Knee';
    case 'flying_knee': return 'Flying knee';
    case 'elbow': return 'Elbow';
    case 'palm_strike': return 'Palm strike';
    case 'side_kick': return 'Side kick';
    case 'axe_kick': return 'Axe kick';
    case 'spinning_hook_kick': return 'Spinning hook kick';
    case 'crane_kick': return 'Crane kick';
    case 'tornado_kick': return 'Tornado kick';
    case 'cage_kick': return 'Cage-assisted kick';
    case 'somersault_kick': return 'Somersault kick';
    case 'upkick': return 'Upkick';
    case 'gnp_punch': case 'gnp_elbow': case 'gnp_hammerfist': case 'gnp_body': return 'Ground and pound';
    case 'leg_kick': case 'calf_kick': return 'Leg kicks';
    default: return cap(TECH_NAMES[tech] || tech);
  }
}

// Distance to the fence (nearest face) and free distance along a direction.
function faceProj(x, z) { let m = -1e9; for (let k = 0; k < 8; k++) { const p = x * NRM[k][0] + z * NRM[k][1]; if (p > m) m = p; } return m; }
// free travel from (x,z) along unit (wx,wz) before the root limit
function freeAlong(x, z, wx, wz) {
  let best = 99;
  for (let k = 0; k < 8; k++) {
    const nw = NRM[k][0] * wx + NRM[k][1] * wz;
    if (nw <= 1e-6) continue;
    const s = (RMAX - (x * NRM[k][0] + z * NRM[k][1])) / nw;
    if (s < best) best = s;
  }
  return best < 0 ? 0 : best;
}
// distance from the root to the fence behind (direction w), measured along the face normal
function fenceBehind(x, z, wx, wz) {
  let best = 99;
  for (let k = 0; k < 8; k++) {
    const nw = NRM[k][0] * wx + NRM[k][1] * wz;
    if (nw < 0.5) continue;
    const dd = AP - (x * NRM[k][0] + z * NRM[k][1]);
    if (dd < best) best = dd;
  }
  return best;
}

// Ground pair footprint: how far (m) the bottom root (bx, bz) must move so every footprint point along
// axis (ux, uz) is inside GLIM. Writes the corrected root into out[0], out[1]; returns the shift length.
function groundFit(bx, bz, ux, uz, out) {
  let x = bx, z = bz;
  if (x * x + z * z < GFREE_R * GFREE_R) { out[0] = x; out[1] = z; return 0; }
  const px = -uz, pz = ux;
  for (let it = 0; it < 3; it++) {
    let moved = false;
    for (let k = 0; k < 8; k++) {
      const nx = NRM[k][0], nz = NRM[k][1];
      const un = ux * nx + uz * nz, pn = px * nx + pz * nz;
      let worst = -1;
      for (let q = 0; q < GFP.length; q++) {
        const o = (x * nx + z * nz) + GFP[q][0] * un + GFP[q][1] * pn - GLIM;
        if (o > worst) worst = o;
      }
      if (worst > 0) { x -= (worst + 0.002) * nx; z -= (worst + 0.002) * nz; moved = true; }
    }
    if (!moved) break;
  }
  out[0] = x; out[1] = z;
  const dx = x - bx, dz = z - bz;
  return Math.sqrt(dx * dx + dz * dz);
}
// best axis near (ux, uz) for a pair whose bottom root is at (bx, bz): rotate along the fence rather than
// shove the bodies. Returns [ux, uz, bx, bz] (deterministic: fixed rotation table, no trig).
const _fit = [0, 0];
function planGround(bx, bz, ux, uz) {
  let best = null, bestC = 1e9;
  for (let k = 0; k < ROTS.length; k++) {
    const c = ROTS[k][0], sn = ROTS[k][1];
    const rx = ux * c - uz * sn, rz = ux * sn + uz * c;
    const sh = groundFit(bx, bz, rx, rz, _fit);
    const cost = sh + 0.22 * ROT_ANG[k];
    if (cost < bestC - 1e-9) { bestC = cost; best = [rx, rz, _fit[0], _fit[1]]; }
    if (sh === 0 && k === 0) break;
  }
  return best;
}

// opts.frames === false skips per-tick frame output (Monte Carlo odds / career catch-up only need
// results/stats/events; everything else is identical).
// opts.brains = [brainRed, brainBlue] (persistent memory, see brain.js); profiles should come from
// career.profileAt(id) (base attrs + attrDelta).
export let LEN_EXP = 0.6, LEN_SUB_EXP = 0.8, LEN_TD_EXP = 0.5;
export function setLenExp(v, sub, td) { LEN_EXP = v; if (sub !== undefined) LEN_SUB_EXP = sub; if (td !== undefined) LEN_TD_EXP = td; } // tuning hook (sim-test only)
// opts.plans = [planRed, planBlue] (Season 4+, CONTRACT-V6 §3): the COACH game plans (js/sim/coach.js normalizePlan knobs, or
// { default: true }); missing = no coach (the agent's procedural plan).
function simulateLatest({ red, blue, seed, rounds = 3, roundSecs = 90, frames: wantFrames = true, brains = null, plans = null }) {
  seed = String(seed);
  rounds = Math.max(1, Math.min(9, Math.floor(+rounds) || 3));
  // longer rounds (v4: 90 s) = more exposure: damage and sub success scale down so the finish rate stays in range
  const LEN_K = clamp(Math.pow(60 / roundSecs, LEN_EXP), 0.55, 1.25);
  const LEN_TD = clamp(Math.pow(60 / roundSecs, LEN_TD_EXP), 0.4, 1.3);
  const LEN_SUB = clamp(Math.pow(60 / roundSecs, LEN_SUB_EXP), 0.4, 1.3);
  const REC_HEAD = clamp(0.4 + 0.05 * (rounds - 3), 0.3, 0.55), REC_BODY = clamp(0.25 + 0.025 * (rounds - 3), 0.2, 0.35);
  const hz = 20, dt = 1 / hz;
  const root = new Rng('ais-fight:v2:' + seed + ':' + red.id + ':' + blue.id);
  const phys = root.fork('physics');
  const judgeRng = root.fork('judges');
  const judges = root.fork('panel').shuffle(JUDGES).slice(0, 3);
  const profiles = [red, blue];
  const AG = [
    new FighterAgent(red, 0, root.fork('agent:0:' + red.id), blue, brains ? brains[0] : null, plans ? plans[0] : null),
    new FighterAgent(blue, 1, root.fork('agent:1:' + blue.id), red, brains ? brains[1] : null, plans ? plans[1] : null),
  ];
  const B = [0, 1].map(i => ({
    i, p: profiles[i], a: profiles[i].attrs, ag: AG[i],
    x: 0, z: 0, vx: 0, vz: 0, yaw: 0,
    pos: 'stand', hp: { head: 100, body: 100, legs: 100 }, sta: 100, guard: 0.8, wobble: 0, stance: profiles[i].stance,
    act: null, mode: 'hold', modeDir: 1, modeUntil: 0, nextDecide: 0, lockUntil: 0, blitz: null, revT: -9, revX: 0, revZ: 0,
    stunUntil: 0, downUntil: 0, guardUntil: 0, counterUntil: 0, bitUntil: 0, handDropUntil: 0, kickResetUntil: 0, tieupUntil: 0, openUntil: 0,
    stats: blankStats(), rt: [null].concat(Array.from({ length: rounds }, blankTally)),
    unans: [], lastCueT: 0, exploited: {}, keyHurt: null, blitzR: new Array(rounds + 1).fill(0), recEv: false, recShown: false,
    lastDefT: -9, hurtOnGround: false, tiredGuard: false, tgCue: 0, circCueT: 0,
  }));
  for (const b of B) b.tiredGuard = b.ag.habits.has('tired_guard');
  const events = [];
  const frames = [];
  let frameCount = 0, lastT = 0;
  const OBS = [{}, {}];
  let t = 0, round = 1, fin = null;
  let clinch = null;  // { by, since, lastAct }
  let workT = 0, booed = false, warned = false; // anti-stalling: last standing exchange (strike / takedown attempt), this stretch's crowd/ref calls
  let ground = null;  // { top, bottom, gpos, ux, uz, lastAct, since, standing }
  let pending = [];   // timed transitions [{at, fn}]
  // metrics (sim-test + dossiers): standing distance, ground sequences, gpos time
  const MET = { standTicks: 0, distSum: 0, close: 0, bands: [0, 0, 0, 0, 0], ground: [], gposT: { guard: 0, half: 0, side: 0, mount: 0, back: 0 }, gStart: -1, maxStep: 0, maxAcc: 0 };

  // ------------------------------------------------------------------ helpers
  function emit(ev) {
    ev.t = r3(ev.t === undefined ? t : ev.t);
    ev.round = round;
    events.push(ev);
    if (ev.type === 'strike' || ev.type === 'takedown') { workT = t; booed = false; warned = false; }
    return ev;
  }
  function feed(ev) { AG[0].onEvent(ev, t); AG[1].onEvent(ev, t); }
  function dist() { const dx = B[1].x - B[0].x, dz = B[1].z - B[0].z; return Math.sqrt(dx * dx + dz * dz); }
  function radius(b) { return Math.sqrt(b.x * b.x + b.z * b.z); }
  function awayDir(b) { // unit vector from the opponent to me
    const op = B[1 - b.i];
    let dx = b.x - op.x, dz = b.z - op.z, d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-6) { dx = -b.x; dz = -b.z; d = Math.sqrt(dx * dx + dz * dz) || 1; }
    return [dx / d, dz / d];
  }
  function obsFor(i) {
    const me = B[i], op = B[1 - i], o = OBS[i];
    o.t = t; o.round = round; o.rounds = rounds; o.roundT = t - (round - 1) * roundSecs; o.roundLeft = roundSecs - o.roundT; o.lastRound = round === rounds; o.roundSecs = roundSecs;
    o.d = dist(); o.pos = me.pos; o.oPos = op.pos;
    o.hp = me.hp; o.sta = me.sta; o.wobble = me.wobble; o.r = radius(me); o.stance = me.stance;
    o.oHead = op.hp.head; o.oBody = op.hp.body; o.oLegs = op.hp.legs; o.oSta = op.sta; o.oWobble = op.wobble; o.oR = radius(op);
    o.oStance = op.stance; o.oSpeed = op.a.speed; o.oGrap = op.a.grappling;
    o.gpos = ground ? ground.gpos : null;
    o.back = !!(ground && ground.gpos === 'back'); o.clinchT = clinch ? t - clinch.since : 0;
    o.groundT = ground ? t - ground.since : 0;
    o.oAct = op.act ? op.act.tech : null;
    o.oBlitz = !!op.blitz;
    o.oVin = 0;
    if (me.pos === 'stand' || me.pos === 'stunned') {
      const w = awayDir(me);
      o.room = freeAlong(me.x, me.z, w[0], w[1]);
      o.fenceBack = fenceBehind(me.x, me.z, w[0], w[1]);
      o.oVin = -(op.vx * w[0] + op.vz * w[1]); // opponent's speed toward me (>0 = coming in)
    } else { o.room = 0; o.fenceBack = 9; }
    o.fenceD = AP - faceProj(me.x, me.z);
    o.idle = t - workT; o.refWarn = warned; o.booed = booed; // anti-stalling: the exchange-free stretch (standing only)
    return o;
  }
  function chinMult(b) { return 1.35 - b.a.chin / 125; }
  function maxSta(b) { return 60 + b.hp.body * 0.4; }
  function spend(b, amt) { b.sta = Math.max(0, b.sta - amt * (1.35 - b.a.stamina / 100 * 0.7)); }
  function maxSpeed(b) {
    let s = 1.6 + b.a.speed / 100 * 2.0;
    s *= 0.55 + 0.45 * (b.hp.legs / 100);
    s *= 0.7 + 0.3 * (b.sta / 100);
    if (b.pos === 'stunned') s *= 0.45;
    return s;
  }
  function blitzSpeed(b) {
    let s = 3.0 + b.a.speed / 100 * 1.6;
    s *= 0.6 + 0.4 * (b.hp.legs / 100);
    s *= 0.75 + 0.25 * (b.sta / 100);
    return Math.min(4.5, s);
  }
  function cancelAct(b) {
    const a = b.act;
    if (!a) return;
    if (a.ev) {
      if (!a.resolved && !(a.kind === 'sub' && t > a.t0 + 0.3)) a.ev._x = true; // never reached its moment: drop it
      else if (t < a.t1 - 1e-6) { a.ev.dur = r3(Math.max(0.05, t - a.t0)); a.ev.cut = true; } // stopped here
    }
    b.act = null;
  }
  function finish(winner, method, detail, at) {
    if (fin) return;
    fin = { winner, method, detail, t: at === undefined ? t : at };
    const loser = B[1 - winner];
    if (method === 'KO') { loser.pos = 'ko'; cancelAct(loser); }
    cancelAct(B[winner]);
    for (const b of B) b.blitz = null;
    if (clinch) { clinch = null; for (const x of B) if (x.pos === 'clinch') x.pos = 'stand'; }
    emit({ type: 'stoppage', t: fin.t, winner, method, detail });
  }

  // ------------------------------------------------------------------ rounds
  function startRound() {
    endGroundMetric();
    for (const b of B) {
      cancelAct(b);
      b.pos = 'stand'; b.vx = 0; b.vz = 0; b.x = 0; b.z = b.i === 0 ? -OCTAGON.startOffset : OCTAGON.startOffset;
      b.nextDecide = t + 0.6 + phys.next() * 0.6; b.lockUntil = 0; b.mode = 'in'; b.blitz = null;
      b.unans = []; b.stunUntil = 0; b.downUntil = 0; b.hurtOnGround = false;
      if (round > 1) {
        // the minute on the stool: the head clears, part of the damage and the gas come back
        // (a 5-round main event has the better cutmen and a camp built for 25 minutes: recovers more)
        b.wobble *= 0.25; b.sta = Math.min(maxSta(b), b.sta + 28 + b.a.stamina / 10);
        b.hp.head = Math.min(100, b.hp.head + (100 - b.hp.head) * REC_HEAD);
        b.hp.body = Math.min(100, b.hp.body + (100 - b.hp.body) * REC_BODY);
        b.hp.legs = Math.min(100, b.hp.legs + (100 - b.hp.legs) * 0.15);
      }
    }
    clinch = null; ground = null; pending = [];
    emit({ type: 'round_start' });
    workT = t; booed = false; warned = false;
    for (const b of B) {
      b.ag.newRound(round, rounds);
      const pe = b.ag.takePlanEmit();
      if (pe) emit(pe.coach ? { type: 'tactic', actor: b.i, plan: pe.plan, text: pe.text, coach: true } : { type: 'tactic', actor: b.i, plan: pe.plan, text: pe.text });
    }
  }
  function endRound() {
    for (const b of B) { cancelAct(b); b.blitz = null; }
    if (ground && ground.standEv && ground.standEv.t + ground.standEv.dur > t) ground.standEv.dur = r3(Math.max(0.05, t - ground.standEv.t)); // the bell
    pending = [];
    emit({ type: 'round_end' });
  }

  // ------------------------------------------------------------------ actions
  function startAction(b, tech, t0, extra) {
    const A = ACTIONS[tech];
    const act = { tech, kind: A.kind, t0, t1: t0 + A.dur, impT: t0 + (A.impact !== undefined ? A.impact : 1) * A.dur, resolved: false, fromPos: b.pos };
    if (extra) for (const k in extra) act[k] = extra[k];
    spend(b, A.stamina);
    b.act = act;
    return act;
  }

  function startStrike(b, tech, target, t0, opts) {
    const def = B[1 - b.i];
    const A = ACTIONS[tech];
    if (tech === 'cage_kick') {
      // the actor needs its back to the fence (contract A); otherwise it becomes a plain head kick
      const w = awayDir(b);
      if (fenceBehind(b.x, b.z, w[0], w[1]) > 0.9) tech = 'head_kick';
    }
    let somer = null;
    if (tech === 'somersault_kick') {
      // needs room behind for the flip (ACTIONS.somersault_kick.room); without it he throws a plain head kick
      const w = awayDir(b);
      if (b.pos !== 'stand' || freeAlong(b.x, b.z, w[0], w[1]) < A.room - 0.3) tech = 'head_kick';
      else somer = w;
    }
    const act = startAction(b, tech, t0, opts);
    act.target = target;
    if (somer) {
      // the root drifts back along the line he faced at take-off: a little before the kick lands, the rest by the landing
      const S = ACTIONS.somersault_kick, g1 = clampGoal(b.x + somer[0] * S.drift * 0.2, b.z + somer[1] * S.drift * 0.2, 0.3);
      const g2 = clampGoal(b.x + somer[0] * S.drift, b.z + somer[1] * S.drift, 0.3);
      act.somer = { g1x: g1[0], g1z: g1[1], g2x: g2[0], g2z: g2[1], landT: t0 + S.land * S.dur };
    }
    const spec = SPECTACULAR[tech] === 1;
    act.ev = emit({ type: 'strike', t: t0, actor: b.i, tech, target, dur: ACTIONS[tech].dur, impactT: r3(act.impT), outcome: 'missed', dmg: 0, big: false, counter: !!opts.counter, combo: opts.combo || 0 });
    if (spec) { act.ev.spec = true; b.stats.specAtt++; }
    if (b.pos === 'stand') b.ag.onOwnStrike(tech, t);
    // defender's agent tries to read it
    const canRead = (def.pos === 'stand' || def.pos === 'clinch' || def.pos === 'ground_bottom' || def.pos === 'ground_top') && def.wobble < 0.5;
    act.read = canRead ? def.ag.anticipate(tech, obsFor(def.i)) : false;
    // visible tells → the defender's agent may learn the habit
    const h = b.ag.habits;
    if (tech === 'jab' && b.pos === 'stand') { def.ag.cue('jab_drop', h.has('jab_drop'), t); if (h.has('jab_drop')) b.handDropUntil = act.t1 + 0.4; }
    if ((tech === 'overhand' || tech === 'rear_hook')) def.ag.cue('overhand', h.has('overhand'), t);
    if ((opts.combo || 0) >= 1 && b.pos === 'stand') def.ag.cue('chin_combo', h.has('chin_combo'), t);
    return act;
  }

  function startCombo(b, intent, t0) {
    const seq = intent.seq;
    const s0 = seq[0];
    const act = startStrike(b, s0[0], s0[1], t0, { counter: !!intent.counter, exploit: intent.exploit || null, combo: 0 });
    act.seq = seq; act.seqIdx = 0; act.shoot = intent.shoot || null; act.exit = intent.exit || null; act.gnp = !!intent.gnp;
  }

  function startTakedown(b, tech, t0, behind) {
    const act = startAction(b, tech, t0, { behind: !!behind });
    act.ev = emit({ type: 'takedown', t: t0, actor: b.i, tech, dur: ACTIONS[tech].dur, outcome: 'stuffed' });
    const def = B[1 - b.i];
    act.read = def.wobble < 0.5 && def.pos !== 'down' ? def.ag.anticipate(tech, obsFor(def.i)) : false;
    if (b.pos === 'stand') {
      def.ag.cue('shoot_backed', AP - faceProj(b.x, b.z) < 0.9, t);
      // a shot from outside is a burst entry too (level-change blitz)
      if (!behind && dist() > 1.45) { b.stats.blitz++; b.blitzR[round]++; emit({ type: 'blitz', t: t0, actor: b.i, exit: 'shoot', speed: 3 }); }
    }
    b.stats.tdAtt++;
    b.rt[round].att += 0.5;
  }

  function startSub(b, tech) {
    const def = B[1 - b.i];
    const act = startAction(b, tech, t);
    act.ev = emit({ type: 'sub_attempt', actor: b.i, tech, dur: ACTIONS[tech].dur, outcome: 'escaped' });
    if (ground) act.ev.gpos = ground.gpos;
    cancelAct(def);
    def.lockUntil = act.t1;
    b.stats.subAtt++;
    b.rt[round].subAtt++;
    b.ag.think('sub_try', { sub: TECH_NAMES[tech] }, t);
    if (ground) ground.lastAct = t;
    if (clinch) clinch.lastAct = t;
    if (b.pos === 'ground_bottom') { def.unans = []; }
  }

  function startGrapple(b, tech, extra) {
    const act = startAction(b, tech, t, extra);
    act.ev = emit({ type: 'grapple', actor: b.i, tech, dur: ACTIONS[tech].dur, from: ground ? ground.gpos : null, to: null, outcome: 'failed' });
    if (ground) ground.lastAct = t;
    return act;
  }

  // ground "maintenance" actions (v3): posture, pressure, tie_up, hip_escape and failed sweeps are real
  // actions with a duration, so the ground is never idle. Emitted as grapple events with outcome 'hold'
  // (or 'failed'); they never change the position.
  function startGroundMove(b, tech, dur, outcome) {
    const act = { tech, kind: 'grapple', t0: t, t1: t + dur, impT: t + dur, resolved: true, fromPos: b.pos, move: true };
    b.act = act;
    act.ev = emit({ type: 'grapple', actor: b.i, tech, dur: r3(dur), from: ground ? ground.gpos : null, to: ground ? ground.gpos : null, outcome: outcome || 'hold' });
    return act;
  }

  // ------------------------------------------------------------------ resolution
  function resolveStrike(b, act) {
    act.resolved = true;
    const def = B[1 - b.i];
    const ev = act.ev;
    const tech = act.tech, A = ACTIONS[tech];
    const st = b.stats;
    const fromP = act.fromPos;
    // position changed under us (taken down, clinch broken, reversed)? the strike never happens
    const atkOk = b.pos === fromP || (fromP === 'stand' && b.pos === 'stunned');
    const defOk = fromP === 'ground_top' ? (def.pos === 'ground_bottom' || def.pos === 'ground_back')
      : fromP === 'ground_bottom' ? def.pos === 'ground_top'
      : fromP === 'clinch' ? def.pos === 'clinch'
      : (def.pos === 'stand' || def.pos === 'stunned');
    if (!atkOk || !defOk || (ground && ground.standing && (fromP === 'ground_top' || fromP === 'ground_bottom'))) { ev._x = true; if (SPECTACULAR[tech]) st.specAtt--; return; }
    if (A.sig) { st.sigAtt++; b.rt[round].att++; }
    const d = dist();
    const isKick = KICK[tech] === 1;
    const inClinch = fromP === 'clinch', onGround = fromP === 'ground_top' || fromP === 'ground_bottom';
    const gp = ground ? ground.gpos : 'guard';
    const aa = b.a, da = def.a;
    let atkSk = onGround ? (aa.grappling * 0.35 + aa.power * 0.25 + aa.striking * 0.4)
      : inClinch ? (aa.clinch * 0.65 + aa.striking * 0.35)
      : isKick ? (aa.kicking * 0.75 + aa.speed * 0.25) : (aa.striking * 0.7 + aa.speed * 0.3);
    let defSk = onGround ? (da.grappling * 0.6 + da.fightIQ * 0.4)
      : inClinch ? (da.clinch * 0.7 + da.fightIQ * 0.3)
      : (da.footwork * 0.4 + da.fightIQ * 0.3 + da.speed * 0.3);
    let p = BASE_ACC[tech] * (1 + (atkSk - defSk) / 110);
    p *= 0.7 + 0.3 * b.sta / 100;
    p *= 0.8 + 0.2 * b.hp.legs / 100;
    const g = def.guard;
    if (act.target === 'head') p *= 1.2 - 0.35 * g;
    p *= 1 + def.wobble * 0.9;
    if (act.read) p *= 0.55;
    const bit = t < def.bitUntil;
    if (bit) p *= 1.4;
    if (act.counter) p *= 1.25;
    const exploitReal = act.exploit && def.ag.habits.has(act.exploit);
    if (exploitReal) p *= 1.35;
    if (def.act && !def.act.resolved && def.act.kind === 'strike') p *= 1.15;
    if (def.blitz) p *= 1.12; // walked onto it
    if (t < def.handDropUntil && act.target === 'head') p *= 1.3;
    if (t < def.kickResetUntil) p *= 1.3;
    if (t < def.openUntil) p *= 1.35;
    if (act.combo >= 2) p *= 0.88;
    if (def.pos === 'stunned') p *= 1.3;
    if (tech === 'cage_kick' && !def.ag.seenCageKick) p *= 1.3;
    if (fromP === 'ground_top') { p *= GP_ACC[gp]; if (t < def.tieupUntil) p *= 0.55; if (def.hurtOnGround) p *= 1.25; }
    const flipped = false; // (v5: no evasive backflips)
    let over = 0;
    if (!inClinch && !onGround) {
      over = d - A.range;
      if (over > 0.05) p *= Math.max(0, 1 - (over - 0.05) / 0.35);
    }
    p = clamp(p, flipped ? 0 : 0.02, 0.92);
    const landed = phys.next() < p;
    let outcome = 'landed', dmg = 0, big = false;
    if (!landed) {
      if (over > 0.25 || flipped) outcome = 'missed';
      else if (act.target === 'legs') {
        let cp = (da.kicking * 0.5 + da.fightIQ * 0.5) / 100 * 0.35 + (act.read ? 0.4 : 0) + (def.ag.checkFocus ? 0.15 : 0);
        if (def.ag.habits.has('lead_leg')) cp *= 0.25;
        outcome = phys.next() < cp ? 'checked' : 'missed';
      } else if (onGround || inClinch) outcome = 'blocked';
      else if (act.target === 'body') outcome = tech === 'teep' || tech === 'side_kick' ? (phys.chance(0.5) ? 'parried' : 'missed') : (phys.chance(0.6) ? 'blocked' : 'missed');
      else {
        const pun = !isKick;
        const wB = g * 1.2, wS = pun ? da.footwork / 100 * 0.8 : 0.2, wR = (tech === 'hook' || tech === 'rear_hook' || tech === 'overhand' || tech === 'spinning_hook_kick' || tech === 'tornado_kick') ? 0.8 : 0.1;
        const wP = (tech === 'jab' || tech === 'cross' || tech === 'palm_strike') ? 0.5 : 0, wM = 0.3;
        outcome = phys.weighted(['blocked', 'slipped', 'rolled', 'parried', 'missed'], [wB, wS, wR, wP, wM]);
      }
      if (outcome === 'blocked') {
        const chip = DMG_K * (A.power || 0.3) * 0.1;
        if (act.target === 'head') def.hp.head = Math.max(1, def.hp.head - chip * 0.4); else if (act.target === 'body') def.hp.body -= chip * 0.5; else def.hp.legs -= chip * 0.5;
      }
      if (outcome === 'checked') { b.hp.legs -= 2 + phys.next() * 4; }
      if (outcome !== 'blocked') def.ag.flags.justEvaded = true;
      // a whiffed spectacular leaves you open (the somersault kick: he lands on his back foot, a long way from his guard)
      if (SPECTACULAR[tech] && outcome !== 'blocked') b.openUntil = act.t1 + (tech === 'somersault_kick' ? 1.0 : 0.55);
      if (tech === 'somersault_kick') b.lockUntil = Math.max(b.lockUntil, act.t1 + 0.25);
    } else {
      dmg = DMG_K * (A.power || 0.3) * (0.5 + aa.power / 100 * 0.8) * (0.8 + 0.2 * b.sta / 100) * (0.7 + 0.3 * b.hp.legs / 100) * phys.range(0.75, 1.25);
      dmg *= LEN_K;
      if (act.counter) dmg *= 1.3;
      if (def.blitz) dmg *= 1.1;
      if (exploitReal) { dmg *= 1.15; def.exploited[act.exploit] = (def.exploited[act.exploit] || 0) + 1; }
      if (!inClinch && !onGround && isKick && d < A.range - 0.55) dmg *= 0.6; // jammed
      if (fromP === 'ground_top') dmg *= GP_DMG[gp];
      else if (fromP === 'ground_bottom') dmg *= 0.75;
      let crit = 0.05 + (act.counter ? 0.1 : 0) + def.wobble * 0.15 + (bit ? 0.06 : 0) + (exploitReal ? 0.08 : 0) + (SPECTACULAR[tech] ? 0.12 : 0);
      if (tech === 'somersault_kick' && !act.read) crit += 0.3; // clean, unseen: a huge shot
      if (act.target !== 'head') crit *= 0.6;
      if (phys.next() < crit) { dmg *= 1.5; big = true; }
      dmg = Math.min(30, dmg);
      if (dmg >= 11) big = true;
      st.totalLanded++;
      if (A.sig) { st.sigLanded++; b.rt[round].sig++; }
      if (isKick) st.kicksLanded++;
      if (SPECTACULAR[tech]) st.specLanded++;
      if (act.target === 'head') st.headLanded++; else if (act.target === 'body') st.bodyLanded++; else st.legLanded++;
      b.rt[round].dmg += dmg * (act.target === 'head' ? 1.2 : act.target === 'body' ? 1.05 : 1.0);
      if (!def.keyHurt || dmg > def.keyHurt.dmg) def.keyHurt = { tech, dmg: r1(dmg), round, time: r1(t - (round - 1) * roundSecs) };
    }
    if (tech === 'cage_kick') def.ag.seenCageKick = true;
    ev.outcome = outcome; ev.dmg = r1(dmg); ev.big = big;
    if (fromP === 'ground_top') ev.gpos = gp;
    if (outcome === 'landed') applyDamage(b, def, act, dmg, big);
    feed(ev);
    if (clinch) clinch.lastAct = t;
    if (ground) ground.lastAct = t;
    // answering back resets the referee's "unanswered" count
    if (outcome === 'landed' && b.unans.length) b.unans = [];
    if (fin) return;
    if (outcome === 'landed' && def.blitz && dmg > 5) { def.blitz = null; def.mode = 'hold'; } // stopped in his tracks
    // slow reset after kicks (habit)
    if (isKick && !inClinch && !onGround && b.ag.habits.has('slow_kicks')) b.kickResetUntil = act.t1 + 0.35;
    if (isKick && !inClinch && !onGround) def.ag.cue('slow_kicks', b.ag.habits.has('slow_kicks'), t);
    // a heavy upkick can kick the top fighter off: scramble back to the feet
    if (tech === 'upkick' && outcome === 'landed' && dmg >= 8 && ground && !ground.standing && phys.next() < 0.5) { emit({ type: 'scramble', actor: b.i }); standUpBoth(b.i); return; }
    // defender counters / returns fire
    if (!def.act && def.pos === 'stand' && b.pos === 'stand' && t >= def.lockUntil && !def.blitz) {
      const ci = def.ag.wantCounter(ev, obsFor(def.i));
      if (ci) startCombo(def, ci, t);
    }
  }

  function applyDamage(b, def, act, dmg, big) {
    const tech = act.tech;
    const rt = b.rt[round];
    const onGround = act.fromPos === 'ground_top' || act.fromPos === 'ground_bottom';
    if (act.target === 'head') {
      const eff = dmg * chinMult(def);
      def.hp.head = Math.max(0, def.hp.head - eff);
      const vul = 1 + (100 - def.hp.head) / 70;
      def.wobble = Math.min(1, def.wobble + eff / 28 * vul);
      const score = eff * vul + def.wobble * 8 + phys.gauss(0, 3);
      const vulnerablePos = def.pos === 'down' || def.pos === 'ground_bottom' || def.pos === 'ground_back' || def.pos === 'stunned';
      if (vulnerablePos) { def.unans.push(t); }
      if (def.hp.head <= 0 || score > KO_T + def.a.heart / 12) {
        b.stats.kdown += onGround ? 0 : 1;
        finish(b.i, 'KO', detailFor(tech, b), act.impT);
        return;
      }
      if (!onGround && def.pos !== 'down' && score > KD_T + def.a.composure / 20) { knockdown(b, def, tech); return; }
      if (score > ROCK_T + def.a.composure / 25) {
        rt.rocked++;
        if (def.pos === 'stand') {
          def.pos = 'stunned';
          def.stunUntil = t + 0.8 + (100 - def.a.heart) / 100 * 1.2 + phys.next() * 0.6;
          cancelAct(def); def.blitz = null;
          emit({ type: 'rocked', actor: def.i, by: b.i, dur: r3(def.stunUntil - t) });
          feed({ type: 'rocked', actor: def.i, by: b.i });
          def.ag.think('hurt', {}, t, true);
          if (phys.next() < 0.45 + b.a.fightIQ / 200) b.ag.think('opp_hurt', {}, t, true);
        } else if (onGround) {
          def.hurtOnGround = true;
        }
      }
    } else if (act.target === 'body') {
      def.hp.body = Math.max(0, def.hp.body - dmg * 0.35);
      def.sta = Math.max(0, def.sta - dmg * 0.25);
      if (def.hp.body <= 0) { finish(b.i, 'TKO', 'Body shots', act.impT); return; }
      if (big && def.hp.body < 35 && def.pos !== 'down' && !onGround && phys.next() < (40 - def.hp.body) / 70) { knockdown(b, def, tech); return; }
      if (onGround && act.fromPos === 'ground_top') def.unans.push(t);
    } else {
      def.hp.legs = Math.max(0, def.hp.legs - dmg * 1.15);
      if (def.hp.legs <= 0) { finish(b.i, 'TKO', 'Leg kicks', act.impT); return; }
      if (big && def.hp.legs < 45 && def.pos === 'stand' && phys.next() < 0.3) { knockdown(b, def, tech, true); return; }
    }
    refCheck(b, def, tech);
  }

  function knockdown(b, def, tech, legKick) {
    b.stats.kdown++;
    b.rt[round].kd++;
    cancelAct(def); def.blitz = null;
    if (clinch) { clinch = null; if (b.pos === 'clinch') b.pos = 'stand'; }
    // out cold?
    if (!legKick && def.hp.head < 6 + phys.next() * 10) { finish(b.i, 'KO', detailFor(tech, b)); return; }
    def.pos = 'down';
    def.downUntil = t + (legKick ? 0.9 : 1.4) + (100 - def.a.heart) / 100 * 1.6 + phys.next() * 1.0;
    if (!legKick) def.wobble = Math.max(def.wobble, 0.7);
    def.unans = [];
    def.recEv = false; def.recShown = false;
    const ev = { type: 'knockdown', actor: def.i, by: b.i, tech, dur: KD_FALL };
    emit(ev); feed(ev);
    b.ag.think('scored_kd', {}, t, true);
    b.nextDecide = Math.min(b.nextDecide, t + 0.25);
    b.blitz = null;
  }

  function refCheck(b, def, tech) {
    if (fin) return;
    const u = def.unans;
    while (u.length && u[0] < t - 5) u.shift();
    const n = u.length;
    const h = def.hp.head;
    const vulnerable = def.pos === 'down' || def.pos === 'ground_bottom' || def.pos === 'ground_back' || def.pos === 'stunned';
    if (!vulnerable) return;
    const onG = def.pos === 'ground_bottom' || def.pos === 'ground_back';
    // on the ground the bottom fighter must defend intelligently (tie up, bridge, sweep, scramble)
    const notDefending = onG && t - (def.lastDefT || -9) > 2.5;
    if ((n >= 7 && h < 30 && notDefending) || (n >= 5 && h < 20) || (n >= 3 && h < 10) || (n >= 4 && def.hurtOnGround && h < 32 && notDefending)
      || (n >= 3 && def.pos === 'down' && h < 55) || (n >= 3 && def.pos === 'stunned' && h < 35)) {
      const detail = b.pos === 'ground_top' ? 'Ground and pound' : tech === 'knee' ? 'Knees' : KICK[tech] ? 'Strikes' : 'Punches';
      finish(b.i, 'TKO', detail);
    }
  }

  function resolveTakedown(b, act) {
    act.resolved = true;
    const def = B[1 - b.i];
    const fromClinch = act.fromPos === 'clinch';
    const ok = fromClinch ? (b.pos === 'clinch' && def.pos === 'clinch') : (b.pos === 'stand' || b.pos === 'stunned') && (def.pos === 'stand' || def.pos === 'stunned');
    if (!ok) { act.ev._x = true; b.stats.tdAtt--; return; }
    const d = dist();
    const wd = def.a.wrestling * 0.7 + def.a.footwork * 0.15 + def.a.fightIQ * 0.15;
    let p = TD_BASE[act.tech] * (1 + (b.a.wrestling - wd) / 60);
    p *= 1.4 - 0.4 * def.sta / 100;
    p *= 0.75 + 0.25 * b.sta / 100;
    p *= LEN_TD;
    if (act.read) p *= 0.55;
    if (act.behind) p *= 1.3;
    if (def.pos === 'stunned') p *= 1.7;
    if (def.hp.legs < 50) p *= 1.25;
    if (def.act && !def.act.resolved && KICK[def.act.tech]) p *= 1.5;
    if (!fromClinch && d > ACTIONS[act.tech].range + 0.35) p = 0;
    p = clamp(p, 0, 0.85);
    const success = phys.next() < p;
    act.ev.outcome = success ? 'success' : 'stuffed';
    act.success = success;
    if (success) {
      cancelAct(def); def.blitz = null;
      def.lockUntil = act.t1;
      // plan the landing now, so both bodies travel there during the rest of the takedown (no snap later)
      let ux = b.x - def.x, uz = b.z - def.z, ul = Math.sqrt(ux * ux + uz * uz);
      if (ul < 1e-6) { ux = -def.x; uz = -def.z; ul = Math.sqrt(ux * ux + uz * uz) || 1; if (ul === 1 && !def.x && !def.z) uz = 1; }
      const pl = planGround(def.x, def.z, ux / ul, uz / ul);
      act.land = { ux: pl[0], uz: pl[1], bx: pl[2], bz: pl[3] };
      b.stats.td++;
      b.rt[round].td++;
      b.ag.think('td_success', {}, t);
    } else {
      b.ag.think('stuffed', {}, t);
      def.ag.think('td_defended', {}, t);
      def.ag.onStuffed(t);
    }
    feed(act.ev);
  }

  function subChance(b, def, tech) {
    let p = SUB_BASE[tech] * (1 + (b.a.grappling - def.a.subDefence) / 80);
    p *= 0.7 + 0.6 * (1 - def.sta / 100);
    p *= 1 + (100 - def.hp.head) / 150;
    p *= 0.8 + 0.2 * b.sta / 100;
    if (ground && b.pos === 'ground_top') {
      const g = ground.gpos;
      if (tech === 'arm_triangle') p *= g === 'side' ? 1.1 : g === 'mount' ? 1.15 : 0.8;
      if (tech === 'kimura') p *= g === 'side' ? 1.05 : 0.85;
    }
    if (def.hurtOnGround) p *= 1.2;
    p *= LEN_SUB;
    return clamp(p, 0.03, 0.75);
  }

  function resolveSub(b, act) {
    act.resolved = true;
    const def = B[1 - b.i];
    const p = subChance(b, def, act.tech);
    if (phys.next() < p) {
      act.ev.outcome = 'tap';
      finish(b.i, 'SUB', SUB_NAMES[act.tech], act.t1);
      return;
    }
    act.ev.outcome = 'escaped';
    b.ag.subFails++;
    def.ag.think('sub_escape', { sub: TECH_NAMES[act.tech] }, t);
    spend(def, 3);
    def.lastDefT = t;
    // positional consequences of the escape
    if (act.fromPos === 'clinch') {
      clinch = null; b.pos = 'stand'; def.pos = 'stand'; setModes('out', 0.5);
    } else if (ground && !ground.standing) {
      if (act.tech === 'rear_naked_choke') setGpos(phys.chance(0.55) ? 'half' : 'guard', 'escape', def.i);
      else if (act.tech === 'arm_triangle') setGpos('half', 'escape', def.i);
      else if ((act.tech === 'armbar' || act.tech === 'triangle') && phys.next() < 0.35) standUpBoth(def.i);
      else if (act.tech === 'armbar' || act.tech === 'triangle' || act.tech === 'guillotine') { if (phys.chance(0.35)) setGpos('half', 'pass', ground.top); }
    }
  }

  // ------------------------------------------------------------------ positions
  function setModes(mode, dur) { for (const b of B) { b.mode = mode; b.modeUntil = t + dur; b.nextDecide = Math.max(b.nextDecide, t + dur * 0.6); } }
  // t0/dur: the clinch entry action that got him there (the playback blends over it)
  function enterClinch(by, t0, dur) {
    clinch = { by, since: t, lastAct: t };
    for (const b of B) { b.pos = 'clinch'; b.blitz = null; }
    const ev = { type: 'clinch', actor: by };
    if (t0 !== undefined) { ev.t = t0; ev.dur = r3(dur); }
    return emit(ev);
  }
  function setGpos(g, how, actor) {
    if (!ground) return;
    const from = ground.gpos;
    if (from === g) return;
    ground.gpos = g;
    const bot = B[ground.bottom];
    bot.pos = g === 'back' ? 'ground_back' : 'ground_bottom';
    ground.lastAct = t;
    emit({ type: 'gpos', actor: actor === undefined ? ground.top : actor, top: ground.top, from, to: g, how });
    if (how === 'pass' || how === 'back') { B[ground.top].stats.passes++; B[ground.top].ag.onGpos(g, how, true, t); B[ground.bottom].ag.onGpos(g, how, false, t); }
  }
  function goGround(topI, botI, gpos, how, land, t0) {
    const top = B[topI], bot = B[botI];
    clinch = null;
    let dx = top.x - bot.x, dz = top.z - bot.z, d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-6) { dx = -bot.x; dz = -bot.z; d = Math.sqrt(dx * dx + dz * dz) || 1; }
    endGroundMetric();
    let ux = dx / d, uz = dz / d;
    if (land) { ux = land.ux; uz = land.uz; }
    else { const pl = planGround(bot.x, bot.z, ux, uz); ux = pl[0]; uz = pl[1]; }
    ground = { top: topI, bottom: botI, gpos, ux, uz, lastAct: t, since: t, standing: false };
    top.pos = 'ground_top'; bot.pos = gpos === 'back' ? 'ground_back' : 'ground_bottom';
    top.blitz = null; bot.blitz = null;
    bot.unans = []; bot.hurtOnGround = bot.wobble > 0.4; bot.lastDefT = t;
    MET.gStart = t;
    const gev = emit({ type: 'gpos', actor: topI, top: topI, from: null, to: gpos, how });
    if (how === 'pounce') { gev.t = r3(t0 !== undefined ? t0 : t); gev.dur = r3(t - gev.t || POUNCE_DUR); } // the dive that got him there
    top.ag.lastThoughtT -= 1;
    top.nextDecide = Math.max(top.nextDecide, t + 0.3); bot.nextDecide = Math.max(bot.nextDecide, t + 0.4 + phys.next() * 0.4);
  }
  function endGroundMetric() {
    if (MET.gStart >= 0) { MET.ground.push(r1(t - MET.gStart)); MET.gStart = -1; }
  }
  function standUpBoth(actor, emitEv) {
    if (!ground) return;
    const dur = ACTIONS.stand_up.dur;
    if (emitEv !== false) ground.standEv = emit({ type: 'stand_up', actor, dur });
    ground.standing = true;
    for (const b of B) { cancelAct(b); b.lockUntil = t + dur; b.nextDecide = t + dur; }
    pending.push({ at: t + dur, fn: () => {
      endGroundMetric();
      ground = null;
      for (const b of B) { if (b.pos !== 'ko') { b.pos = 'stand'; b.hurtOnGround = false; b.mode = 'out'; b.modeUntil = t + 0.5; } }
    } });
  }
  function swapGround(newGpos, how, actor) {
    // reversal: roles swap, the root positions stay (the new bottom lies where the old top was)
    const oldTop = ground.top, oldBot = ground.bottom;
    const from = ground.gpos;
    ground.top = oldBot; ground.bottom = oldTop;
    ground.ux = -ground.ux; ground.uz = -ground.uz;
    ground.gpos = newGpos; ground.lastAct = t; ground.since = ground.since;
    B[oldBot].pos = 'ground_top'; B[oldTop].pos = newGpos === 'back' ? 'ground_back' : 'ground_bottom';
    cancelAct(B[oldTop]);
    B[oldTop].unans = []; B[oldBot].unans = [];
    B[oldTop].hurtOnGround = false; B[oldTop].lastDefT = t;
    B[oldBot].stats.reversals++;
    emit({ type: 'gpos', actor: actor, top: oldBot, from, to: newGpos, how });
    B[oldBot].ag.onGpos(newGpos, how, true, t); B[oldTop].ag.onGpos(newGpos, how, false, t);
  }

  // ------------------------------------------------------------------ act end / chaining
  function endAction(b) {
    const act = b.act;
    b.act = null;
    if (fin || !act) return;
    const def = B[1 - b.i];
    if (act.kind === 'strike') {
      if (act.seq && act.seqIdx + 1 < act.seq.length && b.pos === act.fromPos && b.sta > 6 && t >= b.lockUntil && !(ground && ground.standing)) {
        const nx = act.seq[act.seqIdx + 1];
        const fp = act.fromPos;
        const posOk = fp === 'stand' ? (def.pos === 'stand' || def.pos === 'stunned') : fp === 'clinch' ? def.pos === 'clinch' : fp === 'ground_bottom' ? def.pos === 'ground_top' : def.pos === 'ground_bottom' || def.pos === 'ground_back';
        const rangeOk = fp !== 'stand' || dist() < ACTIONS[nx[0]].range + 0.55;
        if (posOk && rangeOk && act.t1 < round * roundSecs) {
          const a2 = startStrike(b, nx[0], nx[1], act.t1, { counter: false, exploit: act.exploit, combo: act.seqIdx + 1 });
          a2.seq = act.seq; a2.seqIdx = act.seqIdx + 1; a2.shoot = act.shoot; a2.exit = act.exit; a2.gnp = act.gnp;
          return;
        }
      }
      if (act.shoot && b.pos === 'stand' && (def.pos === 'stand' || def.pos === 'stunned') && dist() < 1.7 && round * roundSecs - t > 1.5) {
        startTakedown(b, act.shoot, act.t1, true);
        return;
      }
      // GNP rhythm: after a burst the top fighter postures up (a real action) before the next one
      if (act.gnp && b.pos === 'ground_top' && ground && !ground.standing && (def.pos === 'ground_bottom' || def.pos === 'ground_back')) {
        startGroundMove(b, 'posture', 0.5 + phys.next() * 0.45);
        return;
      }
      b.nextDecide = act.t1 + 0.08 + (100 - b.a.speed) / 100 * 0.15 + (t < b.kickResetUntil ? 0.3 : 0) + (act.fromPos === 'clinch' ? 0.6 + phys.next() * 0.7 : act.fromPos === 'ground_top' ? 0.1 + phys.next() * 0.2 : 0);
      // v5: the footwork from before the strike does not resume on its own (no stale 'in'/'out' twitch before the next decision)
      if (act.fromPos === 'stand' && b.mode !== 'pounce') b.mode = 'hold';
      // the exit after an entry (contract A): straight back, a pivot or an angle-off
      if (act.exit && b.pos === 'stand' && (def.pos === 'stand' || def.pos === 'stunned')) {
        b.mode = 'exit_' + act.exit; b.modeDir = sideToCentre(b);
        b.modeUntil = t + 0.35 + phys.next() * 0.25;
        b.nextDecide = Math.max(b.nextDecide, b.modeUntil - 0.1);
      }
      return;
    }
    if (act.kind === 'grapple') {
      if (act.tech === 'clinch_entry') { b.nextDecide = t + 0.1; return; }
      if (TD_BASE[act.tech] !== undefined) {
        if (act.success && !fin) {
          const L = TD_LAND[act.tech];
          const w = L[1].slice();
          const edge = (b.a.grappling - def.a.grappling) / 100;
          w[0] = Math.max(0.05, w[0] - edge * 0.3); w[2] += Math.max(0, edge) * 0.2;
          goGround(b.i, def.i, L[0][phys.weightedIndex(w)], 'takedown', act.land);
        } else if (!act.success && act.fromPos === 'stand' && def.pos === 'stand' && !def.act && def.ag.wantsGuillotine(obsFor(def.i)) && round * roundSecs - t > 3.5) {
          // stuffed shot: front headlock, guillotine
          enterClinch(def.i);
          startSub(def, 'guillotine');
        }
        b.nextDecide = t + 0.25;
        def.nextDecide = Math.min(def.nextDecide, t + 0.1);
        return;
      }
      if (act.tech === 'pass_guard' || act.tech === 'take_back' || act.tech === 'bridge_escape') { b.nextDecide = t + 0.1 + phys.next() * 0.2; return; }
      if (act.move) { b.nextDecide = t + 0.05 + phys.next() * 0.1; return; }
      if (act.tech === 'sweep' && act.land && ground && !ground.standing) {
        swapGround(act.land || 'half', 'sweep', b.i);
        b.nextDecide = t + 0.25;
        return;
      }
      b.nextDecide = t + 0.2;
      return;
    }
    if (act.pounce) {
      if (def.pos === 'down' && b.pos === 'stand' && !ground && !clinch) {
        def.downUntil = 0;
        goGround(b.i, def.i, act.gp, 'pounce', act.land, act.t0);
        def.hurtOnGround = true;
      }
      b.nextDecide = t + 0.1;
      return;
    }
    b.nextDecide = t + 0.15;
  }
  function sideToCentre(b) {
    const op = B[1 - b.i];
    const dx = op.x - b.x, dz = op.z - b.z;
    // tangent (-uz, ux); pick the side that heads toward the centre
    const s = (-dz * -b.x + dx * -b.z);
    return s >= 0 ? 1 : -1;
  }

  // grapple transitions resolve at impact
  function resolveGrapple(b, act) {
    act.resolved = true;
    const def = B[1 - b.i];
    const ev = act.ev;
    if (!ground || ground.standing) { ev._x = true; return; }
    const g = ground.gpos;
    const top = B[ground.top], bot = B[ground.bottom];
    const gd = (b.a.grappling - def.a.grappling) / 60;
    if (act.tech === 'pass_guard') {
      if (b !== top || !GP_NEXT[g]) { ev._x = true; return; }
      let p = 0.42 * (1 + gd) * (g === 'guard' ? 1 : g === 'half' ? 0.9 : 0.72);
      p *= 1.25 - 0.45 * def.sta / 100;
      if (def.hurtOnGround) p *= 1.4;
      if (t < def.tieupUntil) p *= 0.75;
      if (def.ag.campFocus === 'ground_escapes') p *= 0.85;
      if (phys.next() < clamp(p, 0.05, 0.8)) {
        ev.outcome = 'success'; ev.to = GP_NEXT[g];
        setGpos(GP_NEXT[g], 'pass', b.i);
      } else {
        ev.outcome = 'failed'; ev.to = g;
        def.lastDefT = t;
        // the bottom fighter scrambles on a failed pass
        const sp = 0.2 * (def.a.grappling * 0.5 + def.a.wrestling * 0.5) / 80 * (0.6 + 0.4 * def.sta / 100);
        if (phys.next() < sp) {
          emit({ type: 'scramble', actor: def.i });
          if (g === 'half') setGpos('guard', 'recover', def.i);
          else if (phys.chance(0.5)) standUpBoth(def.i);
        }
      }
      return;
    }
    if (act.tech === 'take_back') {
      if (b !== top || g === 'back' || g === 'guard') { ev._x = true; return; }
      let p = 0.33 * (1 + gd) * (def.hurtOnGround ? 1.5 : 1) * (1.2 - 0.4 * def.sta / 100) * (g === 'mount' ? 1.15 : 1);
      if (phys.next() < clamp(p, 0.05, 0.7)) { ev.outcome = 'success'; ev.to = 'back'; setGpos('back', 'back', b.i); b.ag.think('back_take', {}, t, true); }
      else { ev.outcome = 'failed'; ev.to = g; def.lastDefT = t; }
      return;
    }
    if (act.tech === 'bridge_escape') {
      if (b !== bot) { ev._x = true; return; }
      def.unans.length = 0;
      b.lastDefT = t; b.unans = [];
      const esc = (b.a.grappling * 0.5 + b.a.wrestling * 0.5 - def.a.grappling * 0.8 - def.a.wrestling * 0.2) / 60;
      let p = (g === 'mount' ? 0.34 : g === 'side' ? 0.38 : g === 'back' ? 0.3 : 0.42) * (1 + esc) * (0.55 + 0.45 * b.sta / 100) * (b.hurtOnGround ? 0.6 : 1);
      if (b.ag.campFocus === 'ground_escapes') p *= 1.25;
      if (phys.next() < clamp(p, 0.05, 0.75)) {
        // reversal (bridge and roll) or improve position
        const rev = (g === 'mount' || g === 'half' || g === 'side') && phys.next() < 0.18 + Math.max(0, esc) * 0.3;
        if (rev) { ev.outcome = 'reversal'; ev.to = 'guard'; swapGround('guard', 'reversal', b.i); }
        else {
          const to = g === 'mount' ? (phys.chance(0.6) ? 'half' : 'guard') : g === 'side' ? (phys.chance(0.55) ? 'half' : 'guard') : g === 'back' ? (phys.chance(0.6) ? 'guard' : 'half') : 'guard';
          ev.outcome = 'escape'; ev.to = to;
          setGpos(to, 'escape', b.i);
          b.ag.think('escape', {}, t);
        }
      } else {
        ev.outcome = 'failed'; ev.to = g;
        // a failed bridge from side control can give up the back (turtle)
        if (g === 'side' && phys.next() < 0.12 * (1 + gd)) { emit({ type: 'scramble', actor: def.i }); setGpos('back', 'back', def.i); }
      }
      return;
    }
    ev._x = true;
  }

  // ------------------------------------------------------------------ intents
  function execute(b, it) {
    const def = B[1 - b.i];
    const roundLeft = round * roundSecs - t;
    switch (it.kind) {
      case 'combo': {
        if (it.gnp) b.stats.gnp += it.seq.length;
        startCombo(b, it, t);
        return;
      }
      case 'blitz': {
        b.blitz = { it, until: t + 0.7, R: ACTIONS[it.seq[0][0]].range, sp: blitzSpeed(b) };
        b.mode = 'blitz';
        spend(b, 0.8);
        b.stats.blitz++; b.blitzR[round]++;
        b.ag.lastAttackT = t;
        const ev = emit({ type: 'blitz', actor: b.i, exit: it.exit || 'stay', speed: r1(b.blitz.sp) });
        feed(ev);
        // the defender may punish the entry (stop-kick, counter, step out)
        if (!def.act && def.pos === 'stand' && t >= def.lockUntil && !def.blitz) {
          const r = def.ag.onBlitz(obsFor(def.i));
          if (r) {
            if (r.kind === 'combo') startCombo(def, r, t);
            else if (r.kind === 'move') { def.mode = r.mode; def.modeDir = sideToCentre(def); def.modeUntil = t + r.dur; def.nextDecide = t + r.dur; }
          }
        }
        return;
      }
      case 'move':
        b.mode = it.mode; b.modeDir = it.dir || b.modeDir; b.modeUntil = t + (it.dur || 0.3);
        if (it.mode.slice(0, 5) === 'exit_') b.modeDir = sideToCentre(b);
        b.nextDecide = t + (it.dur || 0.3);
        if (it.mode === 'circle' && t - (b.circCueT || 0) > 2) { b.circCueT = t; def.ag.circleSeen[it.dir > 0 ? 0 : 1]++; def.ag.cue('circle', b.ag.habitCircle, t); }
        if (it.mode === 'out') {
          if (t - b.lastCueT > 1.5) { def.ag.cue('straight_back', b.ag.habits.has('straight_back'), t); b.lastCueT = t; }
          if (b.ag.habits.has('straight_back')) b.modeDir = 0;
        }
        return;
      case 'feint': {
        const fa = startAction(b, 'feint', t);
        fa.ev = emit({ type: 'feint', actor: b.i, dur: ACTIONS.feint.dur }); fa.resolved = true;
        const bit = def.pos === 'stand' && def.ag.biteFeint(obsFor(def.i));
        if (bit) def.bitUntil = t + 0.9;
        b.ag.feintResult(bit, t);
        return;
      }
      case 'taunt':
        const ta = startAction(b, 'taunt', t);
        ta.ev = emit({ type: 'taunt', actor: b.i, dur: ACTIONS.taunt.dur }); ta.resolved = true;
        return;
      case 'clinch': {
        if (b.pos !== 'stand' && b.pos !== 'stunned') return;
        const act = startAction(b, 'clinch_entry', t);
        act.read = def.ag.anticipate('clinch_entry', obsFor(def.i));
        return;
      }
      case 'shoot': {
        if (roundLeft < ACTIONS[it.tech].dur + 0.3) { b.mode = 'hold'; b.nextDecide = t + 0.3; return; }
        startTakedown(b, it.tech, t, false);
        return;
      }
      case 'guard': b.guardUntil = t + it.dur; b.mode = 'out'; b.modeUntil = t + it.dur; b.nextDecide = t + it.dur; return;
      case 'counter': b.counterUntil = t + it.dur; b.mode = 'hold'; b.nextDecide = t + it.dur; return;
      case 'stance': b.stance = b.stance === 'orthodox' ? 'southpaw' : 'orthodox'; b.nextDecide = t + 0.2; return;
      case 'pounce': b.mode = 'pounce'; b.nextDecide = t + 0.3; return;
      case 'break': {
        if (!clinch) return;
        const p = clamp(0.45 + (b.a.clinch - def.a.clinch) / 100 + (b.a.footwork - 60) / 300, 0.15, 0.85);
        if (phys.next() < p) {
          emit({ type: 'clinch_break', actor: b.i, dur: BREAK_DUR });
          clinch = null; b.pos = 'stand'; def.pos = 'stand';
          b.mode = 'exit_back'; b.modeUntil = t + 0.45; def.mode = 'out'; def.modeUntil = t + 0.3;
          b.nextDecide = t + 0.4;
        } else { b.nextDecide = t + 0.5; spend(b, 0.8); }
        return;
      }
      case 'hold':
        b.nextDecide = t + it.dur;
        if (clinch && clinch.by === b.i) clinch.lastAct = Math.max(clinch.lastAct, t - 2);
        if (ground && ground.top === b.i) {
          ground.lastAct = Math.max(ground.lastAct, t - 3); // control counts as activity, briefly
          if (!ground.standing && b.pos === 'ground_top') startGroundMove(b, 'pressure', it.dur);
        }
        return;
      case 'sub': {
        if (roundLeft < ACTIONS[it.tech].dur + 0.3) { b.nextDecide = t + 0.4; return; }
        if (b.pos === 'clinch' && it.tech !== 'guillotine') return;
        startSub(b, it.tech);
        return;
      }
      case 'pass': {
        if (!ground || ground.standing || !GP_NEXT[ground.gpos] || roundLeft < 1.4) { b.nextDecide = t + 0.4; return; }
        startGrapple(b, 'pass_guard');
        return;
      }
      case 'take_back': {
        if (!ground || ground.standing || ground.gpos === 'back' || ground.gpos === 'guard' || roundLeft < 1.4) { b.nextDecide = t + 0.4; return; }
        startGrapple(b, 'take_back');
        return;
      }
      case 'bridge': {
        if (!ground || ground.standing || roundLeft < 1.2) { b.nextDecide = t + 0.4; return; }
        startGrapple(b, 'bridge_escape');
        return;
      }
      case 'sweep': {
        if (!ground || ground.standing || roundLeft < 1.4) { b.nextDecide = t + 0.4; return; }
        const top = def;
        const g = ground.gpos;
        const p = clamp(0.22 * (1 + (b.a.grappling - top.a.grappling) / 45) * (g === 'half' ? 0.85 : 1) * (0.6 + 0.4 * b.sta / 100) * (b.hurtOnGround ? 0.5 : 1), 0.03, 0.55);
        spend(b, 2.0);
        b.lastDefT = t; b.unans = [];
        if (phys.next() < p) {
          const land = phys.weighted(['half', 'guard', 'mount', 'side'], [0.4, 0.3, 0.18, 0.12]);
          const act = startAction(b, 'sweep', t, { land });
          act.resolved = true;
          act.ev = emit({ type: 'sweep', actor: b.i, dur: ACTIONS.sweep.dur, from: g, to: land });
          cancelAct(top); top.lockUntil = act.t1;
          ground.lastAct = t;
        } else {
          if (phys.next() < 0.3) emit({ type: 'scramble', actor: b.i });
          startGroundMove(b, 'sweep', ACTIONS.sweep.dur * (0.75 + phys.next() * 0.2), 'failed'); // the attempt, shut down
        }
        return;
      }
      case 'stand_up': {
        if (!ground || ground.standing || roundLeft < 1.6) { b.nextDecide = t + 0.4; return; }
        const top = def;
        const g = ground.gpos;
        const gm = g === 'guard' ? 1 : g === 'half' ? 0.75 : g === 'side' ? 0.4 : g === 'back' ? 0.35 : 0.15;
        const wall = AP - faceProj(b.x, b.z) < 1.0 ? 1.35 : 1;
        const settle = clamp((t - ground.since) / 9, 0.2, 1);
        const p = clamp(0.24 * settle * gm * wall * (1 + (b.a.wrestling * 0.6 + b.a.footwork * 0.4 - top.a.wrestling * 0.7 - top.a.grappling * 0.3) / 55) * (0.5 + 0.5 * b.sta / 100) * (b.hurtOnGround ? 0.5 : 1) * (b.ag.campFocus === 'ground_escapes' ? 1.2 : 1), 0.02, 0.55);
        spend(b, 2.5);
        b.lastDefT = t;
        if (phys.next() < p) { b.unans = []; standUpBoth(b.i); }
        else startGroundMove(b, 'hip_escape', 0.8 + phys.next() * 0.3, 'failed'); // tries to build up, gets pinned again
        return;
      }
      case 'disengage': {
        if (!ground || ground.standing) return;
        standUpBoth(b.i);
        return;
      }
      case 'tieup':
        b.tieupUntil = t + it.dur; b.nextDecide = t + it.dur; b.lastDefT = t;
        if (ground && !ground.standing) startGroundMove(b, 'tie_up', it.dur);
        if (b.hp.head > 20) b.unans.length = Math.floor(b.unans.length / 2);
        return;
      default: b.nextDecide = t + 0.3;
    }
  }

  function resolveClinchEntry(b, act) {
    act.resolved = true;
    const def = B[1 - b.i];
    if (b.pos !== 'stand' && b.pos !== 'stunned') return;
    if (def.pos !== 'stand' && def.pos !== 'stunned') return;
    const d = dist();
    let p = 0.55 * (1 + (b.a.clinch - def.a.footwork * 0.6 - def.a.clinch * 0.4) / 80);
    if (act.read) p *= 0.6;
    if (def.pos === 'stunned') p *= 1.5;
    if (d > 1.15) p = 0;
    if (phys.next() < clamp(p, 0, 0.9)) { cancelAct(def); act.ev = enterClinch(b.i, act.t0, act.t1 - act.t0); if (b.wobble > 0.3) b.unans = []; }
  }

  // ------------------------------------------------------------------ movement (acceleration-limited)
  function drive(b, tvx, tvz, vcap) {
    // clamp the TARGET speed, then reach it within the acceleration budget (|dv| <= ACC*dt)
    const c = Math.min(vcap, VMAX);
    const ts = Math.sqrt(tvx * tvx + tvz * tvz);
    if (ts > c) { tvx *= c / ts; tvz *= c / ts; }
    // soft walls: never carry more outward speed than can be shed before the fence
    if (b.x * b.x + b.z * b.z > SOFT_R2) for (let k = 0; k < 8; k++) {
      const nx = NRM[k][0], nz = NRM[k][1];
      const room = RMAX - (b.x * nx + b.z * nz);
      if (room > 1.2) continue;
      const vn = tvx * nx + tvz * nz;
      const lim = Math.sqrt(ACC * 0.55 * Math.max(0, room - 0.02));
      if (vn > lim) { tvx -= (vn - lim) * nx; tvz -= (vn - lim) * nz; }
    }
    let dvx = tvx - b.vx, dvz = tvz - b.vz;
    const dv = Math.sqrt(dvx * dvx + dvz * dvz);
    const m = ACC * dt;
    if (dv > m) { dvx *= m / dv; dvz *= m / dv; }
    b.vx += dvx; b.vz += dvz;
    b.x += b.vx * dt; b.z += b.vz * dt;
  }
  // arrive at a goal with no overshoot
  function steerTo(b, gx, gz, vmax) {
    const ex = gx - b.x, ez = gz - b.z, e = Math.sqrt(ex * ex + ez * ez);
    if (e < 1e-4) { drive(b, 0, 0, vmax); return; }
    const s = Math.min(vmax, Math.sqrt(2 * ACC * 0.6 * e), e / dt * 0.5);
    drive(b, ex / e * s, ez / e * s, vmax);
  }
  function fenceClamp(b) {
    if (b.x * b.x + b.z * b.z <= RMAX2) return; // projection on any face normal <= radius
    for (let k = 0; k < 8; k++) {
      const nx = NRM[k][0], nz = NRM[k][1];
      const p = b.x * nx + b.z * nz;
      if (p > RMAX) {
        b.x -= (p - RMAX) * nx; b.z -= (p - RMAX) * nz;
        const vn = b.vx * nx + b.vz * nz;
        if (vn > 0) { b.vx -= vn * nx; b.vz -= vn * nz; }
      }
    }
  }
  function clampGoal(x, z, margin) {
    if (x * x + z * z <= (RMAX - margin) * (RMAX - margin)) return [x, z];
    for (let k = 0; k < 8; k++) {
      const nx = NRM[k][0], nz = NRM[k][1];
      const p = x * nx + z * nz;
      if (p > RMAX - margin) { x -= (p - RMAX + margin) * nx; z -= (p - RMAX + margin) * nz; }
    }
    return [x, z];
  }

  // a landed takedown: the attacker and the defender travel to the planned landing over the rest of
  // the takedown (the defender is carried; the attacker ends kneeling at landing + u * GROUND_D)
  function landSteer(att, def, act) {
    const L = act.land;
    const left = Math.max(dt, act.t1 - t);
    const ex = L.bx - def.x, ez = L.bz - def.z, e = Math.sqrt(ex * ex + ez * ez);
    steerTo(def, L.bx, L.bz, clamp(e / left * 1.3, 1.2, 3.4));
    steerTo(att, L.bx + L.ux * GROUND_D, L.bz + L.uz * GROUND_D, 3.4);
  }
  function landingOf(b) { const op = B[1 - b.i], a = op.act; return a && a.land && (a.pounce || (a.success && t >= a.impT)) ? a : null; }

  function moveStanding(b) {
    const op = B[1 - b.i];
    if (landingOf(b)) return; // being carried to the landing: moved by the attacker's landSteer
    if (b.pos === 'down' || b.pos === 'ko') { drive(b, 0, 0, VMAX); return; }
    let dx = op.x - b.x, dz = op.z - b.z, d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-6) { dx = 0; dz = 1; d = 1; }
    const ux = dx / d, uz = dz / d, tx = -uz, tz = ux;
    const sp = maxSpeed(b);
    const range = b.ag.range;
    let tvx = 0, tvz = 0, vcap = VMAX;
    const act = b.act;
    if (act) {
      if (act.pounce) { landSteer(b, op, act); return; }
      const A = ACTIONS[act.tech] || ACTIONS.feint;
      if (act.somer) {
        // somersault kick: planted take-off, drift back through the flip, land and settle (no approach steering)
        const S = act.somer;
        if (t < act.impT) steerTo(b, S.g1x, S.g1z, 1.2); else steerTo(b, S.g2x, S.g2z, 2.2);
        return;
      }
      if (act.success && t >= act.impT && act.land) { landSteer(b, op, act); return; }
      if (act.success && t >= act.impT && act.fromPos !== 'clinch') {
        // a landed takedown: drive through the opponent so the ground transition is smooth
        const s = Math.min(3.0, Math.max(0, d - GROUND_D) / Math.max(0.05, act.t1 - t));
        tvx = ux * s; tvz = uz * s;
      } else if ((act.kind === 'strike' || act.kind === 'grapple') && t < act.impT && A.range && act.fromPos === 'stand' && act.tech !== 'cage_kick') {
        const gap = d - A.range + 0.05;
        if (gap > 0) {
          const lim = JUMPS[act.tech] ? 3.8 : act.kind === 'grapple' ? 3.0 : 2.6;
          const s = Math.min(gap / Math.max(0.05, act.impT - t), lim);
          tvx = ux * s; tvz = uz * s;
        }
      }
    } else if (b.blitz) {
      const s = b.blitz.sp;
      tvx = ux * s; tvz = uz * s;
    } else if (op.pos === 'down') {
      if (b.mode === 'pounce') { const s = Math.min(sp * 0.8, Math.max(0, d - 0.58) * 4); tvx = ux * s; tvz = uz * s; }
      else { const s = clamp((d - 1.8) * 1.2, -sp * 0.4, sp * 0.4); tvx = ux * s; tvz = uz * s; }
    } else {
      let mode = b.mode;
      if (mode.charCodeAt(0) === 101 /* e */ && t >= b.modeUntil) mode = b.mode = 'hold';
      const r = radius(b);
      switch (mode) {
        case 'in': { const s = d > range + RANGE_DB ? sp * 0.6 : 0; tvx = ux * s; tvz = uz * s; break; }
        case 'out': {
          const s = -sp * 0.6;
          tvx = ux * s; tvz = uz * s;
          if (b.modeDir !== 0 && AP - faceProj(b.x, b.z) < 1.4) {
            const side = sideToCentre(b);
            tvx += tx * side * sp * 0.45; tvz += tz * side * sp * 0.45;
          }
          break;
        }
        case 'exit_back': {
          const s = Math.min(sp * 0.95, 3.2);
          tvx = -ux * s; tvz = -uz * s;
          if (AP - faceProj(b.x, b.z) < 1.2) { tvx += tx * b.modeDir * 1.6; tvz += tz * b.modeDir * 1.6; }
          break;
        }
        case 'exit_pivot': {
          const s = Math.min(sp * 0.85, 2.8);
          tvx = tx * b.modeDir * s - ux * 0.9; tvz = tz * b.modeDir * s - uz * 0.9;
          break;
        }
        case 'exit_angle': {
          const s = Math.min(sp * 0.7, 2.2);
          tvx = (tx * b.modeDir - ux) * s; tvz = (tz * b.modeDir - uz) * s;
          break;
        }
        case 'circle': {
          const rc = clamp(deadband(d - range) * 1.5, -sp * 0.5, sp * 0.5);
          tvx = tx * b.modeDir * sp * 0.5 + ux * rc; tvz = tz * b.modeDir * sp * 0.5 + uz * rc;
          if (r > 3.4) { tvx -= b.x / r * 0.6; tvz -= b.z / r * 0.6; }
          break;
        }
        case 'cut': {
          const orr = radius(op);
          if (orr < 0.6) { const s = d > range ? sp * 0.6 : 0; tvx = ux * s; tvz = uz * s; break; }
          const nx = op.x / orr, nz = op.z / orr;
          const px = op.x - nx * range, pz = op.z - nz * range;
          const ex = px - b.x, ez = pz - b.z, el = Math.sqrt(ex * ex + ez * ez);
          if (el > 0.02) { const s = Math.min(sp * 0.7 * (b.ag.reads.circle ? 1.15 : 1), el * 3); tvx = ex / el * s; tvz = ez / el * s; }
          break;
        }
        case 'pounce':
        case 'hold':
        default: {
          const rc = clamp(deadband(d - range) * 1.4, -sp * 0.45, sp * 0.45);
          tvx = ux * rc + tx * b.modeDir * 0.18; tvz = uz * rc + tz * b.modeDir * 0.18;
        }
      }
      if (b.pos === 'stunned') { tvx *= 0.6; tvz *= 0.6; vcap = 2; }
    }
    // never close faster than both of us can stop before contact (no collision snaps)
    if (!(act && act.success)) {
      const minS = op.pos === 'down' || op.pos === 'ko' ? 0.58 : MINSEP;
      const cl = tvx * ux + tvz * uz;
      const lim = Math.sqrt(ACC * 0.8 * Math.max(0, d - minS - 0.01));
      if (cl > lim) { tvx -= (cl - lim) * ux; tvz -= (cl - lim) * uz; }
    }
    // v5 footwork: no back-and-forth flicks. For REV_GAP after the root turned back on itself, free footwork may slow
    // down but not push back the other way again (a strike's approach, a blitz or a takedown drive are exempt: the
    // action covers them).
    const free = !act || act.kind === 'misc';
    if (free && !b.blitz && t - b.revT < REV_GAP) {
      // against the direction he turned to (not the current velocity: he may already have slowed to a stop)
      const rl = Math.sqrt(b.revX * b.revX + b.revZ * b.revZ);
      if (rl > 1e-6) {
        const vn = (tvx * b.revX + tvz * b.revZ) / rl;
        if (vn < 0) { tvx -= vn * b.revX / rl; tvz -= vn * b.revZ / rl; }
      }
    }
    drive(b, tvx, tvz, vcap);
    // remember the direction of travel; a turn-back (> REV_V both ways) starts the guard window
    const vv = b.vx * b.vx + b.vz * b.vz;
    if (vv > REV_V * REV_V) {
      if (b.revX * b.vx + b.revZ * b.vz < 0) b.revT = t;
      b.revX = b.vx; b.revZ = b.vz;
    }
  }

  let lastSepD = 9;
  function moveAll() {
    if (ground || clinch) lastSepD = dist();
    if (ground) {
      const top = B[ground.top], bot = B[ground.bottom];
      if (!ground.standing) {
        // the bottom root (hips) stays; the top kneels at bottom + u * 0.55. Both are steered (no snaps).
        // Near the fence the pair rotates along it (<= ROT_MAX) and slides in so the whole footprint fits.
        if (bot.x * bot.x + bot.z * bot.z > GFREE_R * GFREE_R) {
          const pl = planGround(bot.x, bot.z, ground.ux, ground.uz);
          let cr = ground.ux * pl[1] - ground.uz * pl[0], dp = ground.ux * pl[0] + ground.uz * pl[1];
          const mx = ROT_MAX * dt;
          if (cr > mx || cr < -mx || dp < 0) {
            const sg = cr >= 0 ? 1 : -1;
            const c = 1 - mx * mx / 2, sn = sg * mx;   // small-angle rotation (no trig)
            const rx = ground.ux * c - ground.uz * sn, rz = ground.ux * sn + ground.uz * c, rl = Math.sqrt(rx * rx + rz * rz);
            ground.ux = rx / rl; ground.uz = rz / rl;
          } else { ground.ux = pl[0]; ground.uz = pl[1]; }
          groundFit(bot.x, bot.z, ground.ux, ground.uz, _fit);
          steerTo(bot, _fit[0], _fit[1], 2.2);
        } else steerTo(bot, bot.x, bot.z, 2.2);
        steerTo(top, bot.x + ground.ux * GROUND_D, bot.z + ground.uz * GROUND_D, 3.0);
      } else { steerTo(bot, bot.x, bot.z, 2); steerTo(top, top.x, top.z, 2); }
      fenceClamp(top); fenceClamp(bot);
      return;
    }
    if (clinch) {
      for (const b of B) { const la = b.act; if (la && la.success && la.land && t >= la.impT) { landSteer(b, B[1 - b.i], la); fenceClamp(B[0]); fenceClamp(B[1]); return; } }
      const drv = B[clinch.by], oth = B[1 - clinch.by];
      let dx = oth.x - drv.x, dz = oth.z - drv.z, d = Math.sqrt(dx * dx + dz * dz) || 1;
      const ux = dx / d, uz = dz / d;
      let mx = (drv.x + oth.x) / 2, mz = (drv.z + oth.z) / 2;
      // the driver walks the pair toward the fence
      const push = 0.35 * (0.6 + drv.a.clinch / 150);
      mx += ux * push * dt * 4; mz += uz * push * dt * 4;
      const o = clampGoal(mx + ux * CLINCH_D / 2, mz + uz * CLINCH_D / 2, 0.12); // room for the lean into the fence
      const dr = [o[0] - ux * CLINCH_D, o[1] - uz * CLINCH_D];
      steerTo(oth, o[0], o[1], 2.5);
      steerTo(drv, dr[0], dr[1], 2.5);
      fenceClamp(oth); fenceClamp(drv);
      return;
    }
    for (const b of B) moveStanding(b);
    for (const b of B) fenceClamp(b);
    // no overlap: remove closing velocity and separate softly (≤ 2.4 m/s)
    const a = B[0], c = B[1];
    const driving = (a.act && a.act.success) || (c.act && c.act.success);
    let minSep = driving ? GROUND_D : (a.pos === 'down' || c.pos === 'down' || a.pos === 'ko' || c.pos === 'ko') ? 0.58 : MINSEP;
    if (lastSepD < minSep) minSep = Math.max(lastSepD, 0.5); // just left a clinch / the ground: hold, do not snap apart
    let dx = c.x - a.x, dz = c.z - a.z, d = Math.sqrt(dx * dx + dz * dz);
    if (d < minSep) {
      if (d < 1e-6) { dx = 0; dz = 1; d = 1e-6; }
      const ux = dx / Math.max(d, 1e-6), uz = dz / Math.max(d, 1e-6);
      const push = Math.min(minSep - d, 0.12);
      const aFix = a.pos === 'down' || a.pos === 'ko' || AP - faceProj(a.x, a.z) < 0.37;
      const cFix = c.pos === 'down' || c.pos === 'ko' || AP - faceProj(c.x, c.z) < 0.37;
      const ka = aFix && !cFix ? 0 : cFix && !aFix ? 1 : 0.5;
      a.x -= ux * push * ka; a.z -= uz * push * ka;
      c.x += ux * push * (1 - ka); c.z += uz * push * (1 - ka);
      const va = a.vx * ux + a.vz * uz, vc = c.vx * ux + c.vz * uz;
      if (va > 0) { a.vx -= va * ux; a.vz -= va * uz; }
      if (vc < 0) { c.vx -= vc * ux; c.vz -= vc * uz; }
      fenceClamp(a); fenceClamp(c);
      dx = c.x - a.x; dz = c.z - a.z; d = Math.sqrt(dx * dx + dz * dz);
      if (d < minSep - 0.13) {
        // both pinned on the fence: slide along it
        const rr = radius(c) || 1;
        const s = Math.min(minSep - d, 0.1);
        c.x += -c.z / rr * s; c.z += c.x / rr * s; fenceClamp(c);
      }
    }
    lastSepD = Math.sqrt((c.x - a.x) * (c.x - a.x) + (c.z - a.z) * (c.z - a.z));
  }

  // ------------------------------------------------------------------ per-tick state
  function updateBodies() {
    for (const b of B) {
      if (b.pos === 'clinch' && !clinch) b.pos = 'stand';
      else if ((b.pos === 'ground_top' || b.pos === 'ground_bottom' || b.pos === 'ground_back') && !ground) b.pos = 'stand';
    }
    for (const b of B) {
      b.wobble = Math.max(0, b.wobble - dt * (0.1 + b.a.heart / 100 * 0.12));
      if (b.pos === 'stunned' && t >= b.stunUntil) { b.pos = 'stand'; }
      if (b.pos === 'down' && !b.recEv && t >= b.downUntil - GET_UP) {
        // the get-up is an action: it starts GET_UP before he is back on his feet
        b.recEv = true; b.recShown = true;
        b.downUntil = Math.max(b.downUntil, t + GET_UP);
        emit({ type: 'recover', actor: b.i, dur: r3(b.downUntil - t) });
      }
      if (b.pos === 'down' && t >= b.downUntil - 1e-9) {
        if (!b.recShown) { b.recShown = true; emit({ type: 'recover', actor: b.i, dur: GET_UP }); }
        b.pos = 'stand';
        b.ag.think('got_up', {}, t, true);
        b.nextDecide = t + 0.2;
        b.unans = [];
        B[1 - b.i].mode = 'hold';
      }
      const ms = maxSta(b);
      let reg = 0;
      if (b.pos === 'ground_bottom' || b.pos === 'ground_back') reg = -0.3;
      else if (b.pos === 'ground_top') reg = 0.5;
      else if (b.pos === 'clinch') reg = 0.3;
      else if (!b.act) reg = (0.45 + b.a.stamina / 100 * 0.85) * (b.mode === 'hold' || b.mode === 'counter' ? 1.2 : 0.85) - (b.blitz ? 1.0 : 0);
      b.sta = clamp(b.sta + reg * dt, 0, ms);
      let g = 0.72 + b.a.fightIQ / 500 + (b.ag.guardBonus || 0);
      if (t < b.guardUntil) g = 0.95;
      if (b.sta < 40) g -= (40 - b.sta) / 100 * (b.tiredGuard ? 1.2 : 0.5);
      if (b.act && b.act.kind === 'strike') g -= 0.25;
      if (t < b.handDropUntil) g -= 0.2;
      if (b.pos === 'stunned') g = 0.45;
      if (b.pos !== 'stand' && b.pos !== 'stunned' && b.pos !== 'clinch') g = 0.6;
      b.guard = clamp(g, 0.1, 1);
      if (b.tiredGuard && b.sta < 45 && t - (b.tgCue || 0) > 3) { b.tgCue = t; B[1 - b.i].ag.cue('tired_guard', true, t); }
    }
    if (ground && !ground.standing) {
      B[ground.top].stats.ctrlSecs += dt;
      B[ground.top].rt[round].ctrl += dt;
      MET.gposT[ground.gpos] += dt;
    }
    if (clinch) { B[clinch.by].stats.ctrlSecs += dt * 0.5; B[clinch.by].rt[round].ctrl += dt * 0.5; }
    // standing distance metric
    if (!clinch && !ground) {
      const p0 = B[0].pos, p1 = B[1].pos;
      if ((p0 === 'stand' || p0 === 'stunned') && (p1 === 'stand' || p1 === 'stunned')) {
        const d = dist();
        MET.standTicks++; MET.distSum += d;
        if (d < 1.0) MET.close++;
        MET.bands[d < 0.9 ? 0 : d < 1.3 ? 1 : d < 1.8 ? 2 : d <= 2.0 ? 3 : 4]++;
      }
    }
  }

  function processActions() {
    const first = phys.next() < 0.5 ? 0 : 1;
    for (let k = 0; k < 2; k++) {
      if (fin) return;
      const b = B[k === 0 ? first : 1 - first];
      const act = b.act;
      if (!act) continue;
      if (!act.resolved && t >= act.impT) {
        if (act.kind === 'strike') resolveStrike(b, act);
        else if (act.kind === 'grapple') {
          if (act.tech === 'clinch_entry') resolveClinchEntry(b, act);
          else if (TD_BASE[act.tech] !== undefined) resolveTakedown(b, act);
          else if (act.tech === 'pass_guard' || act.tech === 'take_back' || act.tech === 'bridge_escape') resolveGrapple(b, act);
          else act.resolved = true;
        } else if (act.kind === 'sub') {
          // resolved at the end of the attempt
        } else act.resolved = true;
      }
      if (fin) return;
      if (b.act === act && t >= act.t1) {
        if (act.kind === 'sub' && !act.resolved) { resolveSub(b, act); if (fin) return; }
        if (b.act === act) endAction(b);
      }
    }
  }

  function blitzStep(b) {
    const bl = b.blitz, op = B[1 - b.i];
    if (b.pos !== 'stand' || !(op.pos === 'stand' || op.pos === 'stunned') || clinch || ground) { b.blitz = null; return; }
    const d = dist();
    if (d <= bl.R + 0.12 || (t >= bl.until && d <= bl.R + 0.45)) { b.blitz = null; startCombo(b, bl.it, t); return; }
    if (t >= bl.until) { b.blitz = null; b.mode = 'hold'; b.nextDecide = t + 0.1; }
  }

  function decisions() {
    const first = phys.next() < 0.5 ? 0 : 1;
    for (let k = 0; k < 2; k++) {
      const b = B[k === 0 ? first : 1 - first];
      if (b.blitz && !b.act) { blitzStep(b); continue; }
      if (b.act || t < b.nextDecide || t < b.lockUntil) continue;
      if (b.pos === 'down' || b.pos === 'ko') continue;
      if (ground && ground.standing) continue;
      const it = b.ag.decide(obsFor(b.i));
      if (it) execute(b, it);
      if (b.nextDecide <= t && !b.act && !b.blitz) b.nextDecide = t + 0.12 + (100 - b.a.speed) / 100 * 0.15 + phys.next() * 0.1;
    }
  }

  // anti-stalling: the clock only runs while both stand apart (clinch, ground, a knockdown or a stun reset it)
  function stallWatch() {
    if (clinch || ground || B[0].pos !== 'stand' || B[1].pos !== 'stand') { workT = t; booed = false; warned = false; return; }
    const idle = t - workT;
    if (round * roundSecs - t < STALL_END) return;
    if (!booed && idle >= STALL_BOO) { booed = true; emit({ type: 'crowd', mood: 'boo', reason: 'stalemate', idle: r1(idle) }); }
    if (!warned && idle >= STALL_REF) { warned = true; feed(emit({ type: 'ref_warn', reason: 'inactivity', idle: r1(idle) })); }
  }
  function referee() {
    stallWatch();
    for (const b of B) {
      const op = B[1 - b.i];
      if (op.pos === 'down' && b.pos === 'stand' && b.mode === 'pounce' && !b.act && dist() < 0.8 && round * roundSecs - t > POUNCE_DUR + 0.2) {
        // the pounce is an action: he dives onto him over POUNCE_DUR (both travel to the planned spot),
        // the ground position starts at its end
        const gp = phys.weighted(['guard', 'half', 'side', 'mount'], [0.3, 0.3, 0.25, 0.15 + b.a.aggression / 600]);
        let ux = b.x - op.x, uz = b.z - op.z, ul = Math.sqrt(ux * ux + uz * uz) || 1;
        const pl = planGround(op.x, op.z, ux / ul, uz / ul);
        const act = { tech: 'pounce', kind: 'misc', t0: t, t1: t + POUNCE_DUR, impT: t + POUNCE_DUR, resolved: true, fromPos: 'stand', pounce: true, gp, success: true, land: { ux: pl[0], uz: pl[1], bx: pl[2], bz: pl[3] } };
        b.act = act;
        op.downUntil = Math.max(op.downUntil, act.t1 + 0.12);
        op.recEv = true; // no get-up: he is pinned
      }
    }
    if (clinch && (t - clinch.lastAct > 5 || t - clinch.since > 8.5)) {
      emit({ type: 'clinch_break', actor: 1 - clinch.by, dur: BREAK_DUR });
      clinch = null; for (const b of B) if (b.pos === 'clinch') b.pos = 'stand';
      setModes('out', 0.45);
    }
    if (ground && !ground.standing && (t - ground.lastAct > 9 || t - ground.since > 32) && !(B[0].act && B[0].act.kind === 'sub') && !(B[1].act && B[1].act.kind === 'sub')) {
      standUpBoth(ground.bottom);
    }
  }

  function flushThoughts() {
    for (const b of B) {
      if (!b.ag.out.length) continue;
      const out = b.ag.drain();
      for (let k = 0; k < out.length; k++) {
        const o = out[k];
        if (o.type === 'tactic') emit({ type: 'tactic', actor: b.i, plan: o.plan, text: o.text });
        else { const ev = emit({ type: 'thought', actor: b.i, text: o.text }); if (o.mem) ev.mem = true; }
      }
    }
  }

  const lastHp = [null, null];
  const prevV = [[0, 0], [0, 0]], prevP = [[0, -3], [0, 3]];
  function pushFrame() {
    // smoothness metric (sim-test): max step and max acceleration
    for (let i = 0; i < 2; i++) {
      const b = B[i];
      const sx = b.x - prevP[i][0], sz = b.z - prevP[i][1];
      const step = Math.sqrt(sx * sx + sz * sz);
      const vx = sx / dt, vz = sz / dt;
      const ax = (vx - prevV[i][0]) / dt, az = (vz - prevV[i][1]) / dt;
      const acc = Math.sqrt(ax * ax + az * az);
      const skip = frameCount === 0 || t % roundSecs < 1e-6;
      if (!skip) { if (step > MET.maxStep) MET.maxStep = step; if (acc > MET.maxAcc) MET.maxAcc = acc; }
      prevP[i][0] = b.x; prevP[i][1] = b.z; prevV[i][0] = skip ? b.vx : vx; prevV[i][1] = skip ? b.vz : vz;
    }
    if (!wantFrames) { frameCount++; lastT = t; return; }
    frameCount++;
    const f = [null, null];
    const dx = B[1].x - B[0].x, dz = B[1].z - B[0].z;
    let yaw0, yaw1;
    if (ground) {
      const by = Math.atan2(ground.ux, ground.uz);
      let ty = by + PI; if (ty > PI) ty -= 2 * PI;
      if (ground.top === 0) { yaw0 = ty; yaw1 = by; } else { yaw1 = ty; yaw0 = by; }
    } else {
      yaw0 = Math.atan2(dx, dz); yaw1 = Math.atan2(-dx, -dz);
      if (B[0].pos === 'down' || B[0].pos === 'ko') yaw0 = B[0].yaw;
      if (B[1].pos === 'down' || B[1].pos === 'ko') yaw1 = B[1].yaw;
    }
    B[0].yaw = yaw0; B[1].yaw = yaw1;
    for (let i = 0; i < 2; i++) {
      const b = B[i];
      const hh = r1(b.hp.head), hb = r1(b.hp.body), hl = r1(b.hp.legs);
      let hp = lastHp[i];
      if (!hp || hp.head !== hh || hp.body !== hb || hp.legs !== hl) hp = lastHp[i] = { head: hh, body: hb, legs: hl };
      const F = { x: r3(b.x), z: r3(b.z), yaw: r3(b.yaw), pos: b.pos, hp, sta: r1(b.sta), stance: b.stance, guard: r3(b.guard), wobble: r3(b.wobble) };
      if (ground && (b.pos === 'ground_top' || b.pos === 'ground_bottom' || b.pos === 'ground_back')) F.gpos = ground.gpos;
      f[i] = F;
    }
    frames.push({ t: r3(t), f });
  }

  // ------------------------------------------------------------------ main loop
  const ticksPerRound = roundSecs * hz;
  const total = rounds * ticksPerRound;
  const statMark = [ROUND_STAT_KEYS.map(() => 0), ROUND_STAT_KEYS.map(() => 0)];
  const byRound = [[], []];
  function closeRoundStats() {
    for (let i = 0; i < 2; i++) {
      const s = B[i].stats, o = {};
      ROUND_STAT_KEYS.forEach((k, j) => { const v = s[k] - statMark[i][j]; statMark[i][j] = s[k]; o[k === 'kdown' ? 'kd' : k] = k === 'ctrlSecs' ? r1(v) : v; });
      byRound[i].push(o);
    }
  }
  for (let tick = 0; tick <= total; tick++) {
    t = tick / hz;
    if (tick === 0) startRound();
    else if (tick % ticksPerRound === 0) {
      endRound();
      closeRoundStats();
      if (round === rounds) { endGroundMetric(); pushFrame(); break; }
      for (const b of B) {
        const text = b.ag.cornerAdvice(B[1 - b.i].p);
        emit({ type: 'corner', actor: b.i, text });
      }
      round++;
      startRound();
    }
    if (pending.length) {
      const keep = [];
      for (const p of pending) { if (t >= p.at - 1e-9) p.fn(); else keep.push(p); }
      pending = keep;
    }
    updateBodies();
    processActions();
    if (!fin) decisions();
    if (!fin) referee();
    moveAll();
    flushThoughts();
    if (fin) {
      endGroundMetric();
      pushFrame();
      break;
    }
    pushFrame();
  }

  // ------------------------------------------------------------------ result
  if (byRound[0].length < round) closeRoundStats(); // the round the fight ended in
  let result;
  if (fin) {
    const ft = fin.t;
    result = { winner: fin.winner, method: fin.method, round, time: Math.round((ft - (round - 1) * roundSecs) * 100) / 100, detail: fin.detail, scorecards: null };
    const j = judge(true);
    result.scorecards = j.cards; result.roundCards = j.roundCards; result.judges = judges;
  } else {
    const j = judge(false);
    result = { winner: j.winner, method: j.method, round: rounds, time: roundSecs, detail: j.detail, scorecards: j.cards, cardWinners: j.cardWinners, roundCards: j.roundCards, judges };
  }
  const duration = wantFrames ? (frames.length ? frames[frames.length - 1].t : 0) : r3(lastT);
  emit({ type: 'fight_end', t: duration, result });
  const evs = events.filter(e => !e._x);
  evs.sort((a, b) => a.t - b.t);

  function judge(partial) {
    const W = [
      { dmg: 1.0, sig: 0.8, kd: 1.0, td: 0.8, ctrl: 0.8, sub: 1.0 },
      { dmg: 0.9, sig: 0.6, kd: 1.0, td: 1.3, ctrl: 1.3, sub: 1.2 },
      { dmg: 1.3, sig: 0.5, kd: 1.3, td: 0.8, ctrl: 0.6, sub: 0.9 },
    ];
    const cards = [], cardWinners = [];
    const nR = partial ? round - 1 : rounds;
    const roundCards = Array.from({ length: nR }, () => []);
    for (let j = 0; j < 3; j++) {
      const w = W[j];
      let tot = [0, 0], eff = [0, 0];
      for (let r = 1; r <= nR; r++) {
        const s = [0, 0];
        for (let i = 0; i < 2; i++) {
          const x = B[i].rt[r];
          s[i] = w.dmg * x.dmg + w.sig * x.sig * 2 + w.kd * x.kd * 28 + w.td * x.td * 7 + w.ctrl * x.ctrl * 0.3 + w.sub * x.subAtt * 4 + x.rocked * 8 + x.att * 0.15;
          s[i] *= 1 + judgeRng.gauss(0, 0.08);
          eff[i] += s[i];
        }
        const diff = s[0] - s[1];
        const rel = diff / (s[0] + s[1] + 12);
        const kdDiff = B[0].rt[r].kd - B[1].rt[r].kd;
        if (Math.abs(rel) < 0.015) { tot[0] += 10; tot[1] += 10; roundCards[r - 1][j] = [10, 10]; continue; }
        const win = diff > 0 ? 0 : 1;
        const dom = Math.abs(rel) > 0.55 && (Math.abs(kdDiff) >= 1 || Math.abs(diff) > 75 * roundSecs / 60) || Math.abs(kdDiff) >= 2;
        tot[win] += 10; tot[1 - win] += dom ? 8 : 9;
        const rc = [0, 0]; rc[win] = 10; rc[1 - win] = dom ? 8 : 9; roundCards[r - 1][j] = rc;
      }
      cards.push(tot);
      let cw = tot[0] > tot[1] ? 0 : tot[1] > tot[0] ? 1 : null;
      if (cw === null) { const er = (eff[0] - eff[1]) / (eff[0] + eff[1] + 12); if (Math.abs(er) > 0.02) cw = er > 0 ? 0 : 1; }
      cardWinners.push(cw);
    }
    let r0 = 0, r1c = 0;
    for (const c of cardWinners) { if (c === 0) r0++; else if (c === 1) r1c++; }
    let winner = null, method = 'DRAW', detail = 'Draw';
    if (r0 > r1c) { winner = 0; } else if (r1c > r0) { winner = 1; }
    if (winner !== null) {
      const wn = Math.max(r0, r1c), ln = Math.min(r0, r1c);
      if (wn === 3) { method = 'DEC'; detail = 'Unanimous decision'; }
      else if (ln === 1) { method = 'SPLIT'; detail = 'Split decision'; }
      else { method = 'DEC'; detail = 'Majority decision'; }
    } else detail = r0 === 0 && r1c === 0 ? 'Unanimous draw' : 'Split draw';
    return { cards, cardWinners, winner, method, detail, roundCards };
  }

  const st = MET.standTicks || 1;
  const metrics = {
    standDist: r3(MET.distSum / st), standSecs: r1(MET.standTicks / hz), closeFrac: r3(MET.close / st),
    bands: MET.bands.map(v => r3(v / st)), // [<0.9, 0.9-1.3, 1.3-1.8, 1.8-2.0, >2.0]
    ground: MET.ground, gposSecs: { guard: r1(MET.gposT.guard), half: r1(MET.gposT.half), side: r1(MET.gposT.side), mount: r1(MET.gposT.mount), back: r1(MET.gposT.back) },
    blitzPerRound: [B[0].blitzR.slice(1, rounds + 1), B[1].blitzR.slice(1, rounds + 1)],
    maxStep: r3(MET.maxStep), maxAcc: r1(MET.maxAcc),
  };
  return {
    seed, hz, rounds, roundSecs,
    fighters: [red.id, blue.id], names: [red.name, blue.name],
    duration,
    frames,
    events: evs,
    result,
    stats: [B[0].stats, B[1].stats].map((s, i) => ({ ...s, ctrlSecs: r1(s.ctrlSecs), byRound: byRound[i] })),
    metrics,
    // each agent's memory of this fight (what it read, what it saw); consumed by learn() in brain.js
    memory: [AG[0].memo(B[0], B[1]), AG[1].memo(B[1], B[0])],
  };
}

// ---------------------------------------------------------------------- text play-by-play
function clock(t, roundSecs, round) {
  const s = Math.round(Math.max(0, round ? t - (round - 1) * roundSecs : t) * 10) / 10;
  const m = Math.floor(s / 60), ss = Math.round((s - m * 60) * 10) / 10;
  return m + ':' + (ss < 10 ? '0' : '') + ss.toFixed(1);
}

export function describeFight(fd, red, blue) {
  const names = [red ? red.name : fd.names ? fd.names[0] : 'RED', blue ? blue.name : fd.names ? fd.names[1] : 'BLUE'];
  const out = [];
  const rs = fd.roundSecs;
  const ev = fd.events;
  let i = 0;
  const pad = s => (s + '          ').slice(0, 10);
  const GPN = { guard: 'full guard', half: 'half guard', side: 'side control', mount: 'MOUNT', back: 'the BACK' };
  while (i < ev.length) {
    const e = ev[i];
    const ts = `R${e.round} ${clock(e.t, rs, e.round)}`;
    const who = e.actor !== undefined && e.actor !== null ? names[e.actor] : '';
    switch (e.type) {
      case 'round_start': out.push(`\n=== ROUND ${e.round} ===`); break;
      case 'round_end': out.push(`--- end of round ${e.round} ---`); break;
      case 'strike': {
        const parts = [];
        let j = i;
        let lastCombo = -1;
        while (j < ev.length) {
          const x = ev[j];
          if (x.type !== 'strike' || x.actor !== e.actor) {
            if (x.type === 'feint') { j++; continue; }
            break;
          }
          if (j > i && x.combo <= lastCombo) break;
          lastCombo = x.combo;
          const tgt = x.target !== 'head' ? `(${x.target})` : '';
          const res = x.outcome === 'landed' ? `LANDS ${x.dmg}${x.big ? '!' : ''}` : x.outcome;
          parts.push(`${x.spec ? '*' : ''}${TECH_NAMES[x.tech] || x.tech}${tgt} ${res}`);
          j++;
          if (x.combo === 0 && j < ev.length && !(ev[j].type === 'strike' && ev[j].actor === e.actor && ev[j].combo === 1)) break;
        }
        out.push(`${ts}  ${pad(who)} ${e.counter ? 'COUNTER ' : ''}${parts.join(' > ')}`);
        i = j;
        continue;
      }
      case 'thought': out.push(`${ts}  ${pad(who)} (${e.mem ? 'REMEMBERS' : 'thinks'}) "${e.text}"`); break;
      case 'tactic': out.push(`${ts}  ${pad(who)} [PLAN: ${e.plan}] ${e.text}`); break;
      case 'corner': out.push(`${ts}  ${pad(who)} CORNER: "${e.text}"`); break;
      case 'feint': break;
      case 'blitz': out.push(`${ts}  ${pad(who)} >> blitzes in (${e.speed} m/s${e.exit !== 'stay' ? ', exit ' + e.exit : ''})`); break;
      case 'backflip': out.push(`${ts}  ${pad(who)} *BACKFLIP* out of range!`); break;
      case 'taunt': out.push(`${ts}  ${pad(who)} taunts!`); break;
      case 'rocked': out.push(`${ts}  ${pad(who)} is ROCKED!`); break;
      case 'knockdown': out.push(`${ts}  ${pad(who)} is DOWN! (${TECH_NAMES[e.tech] || e.tech} from ${names[e.by]})`); break;
      case 'recover': out.push(`${ts}  ${pad(who)} gets back up.`); break;
      case 'clinch': out.push(`${ts}  ${pad(who)} ties up in the clinch.`); break;
      case 'clinch_break': out.push(`${ts}  ${pad(who)} breaks the clinch.`); break;
      case 'takedown': out.push(`${ts}  ${pad(who)} shoots ${an(TECH_NAMES[e.tech])}: ${e.outcome === 'success' ? 'TAKEDOWN!' : 'stuffed.'}`); break;
      case 'gpos':
        if (e.from && (e.how === 'escape' || e.how === 'recover')) out.push(`${ts}  ${pad(names[1 - e.top])} escapes ${GPN[e.from]}; ${names[e.top]} now in ${GPN[e.to]}`);
        else out.push(`${ts}  ${pad(names[e.top])} ${e.from ? '' : 'lands in '}${e.how === 'pass' ? 'passes to ' : e.how === 'back' ? 'takes ' : e.how === 'reversal' ? 'REVERSAL! now on top in ' : e.how === 'sweep' ? 'on top after the sweep, in ' : ''}${GPN[e.to]}`);
        break;
      case 'grapple': if (e.outcome === 'failed') out.push(`${ts}  ${pad(who)} ${TECH_NAMES[e.tech] || e.tech} attempt fails (${e.from})`); break;
      case 'sweep': out.push(`${ts}  ${pad(who)} SWEEPS and comes up on top!`); break;
      case 'stand_up': out.push(`${ts}  ${pad(who)} works back to the feet.`); break;
      case 'scramble': out.push(`${ts}  ${pad(who)} wins a scramble.`); break;
      case 'sub_attempt': out.push(`${ts}  ${pad(who)} goes for ${an(TECH_NAMES[e.tech])}... ${e.outcome === 'tap' ? 'TAP! TAP!' : 'escaped.'}`); break;
      case 'stoppage': out.push(`${ts}  REFEREE STOPS IT! ${names[e.winner]} by ${e.method} (${e.detail})`); break;
      case 'fight_end': {
        const r = e.result;
        out.push(`\nRESULT: ${r.winner === null ? 'DRAW' : names[r.winner] + ' wins'} by ${r.method} (${r.detail}) R${r.round} ${clock(r.time, rs, 0)}${r.scorecards ? '  cards ' + r.scorecards.map(c => c[0] + '-' + c[1]).join(', ') : ''}`);
        break;
      }
    }
    i++;
  }
  const s = fd.stats;
  for (let k = 0; k < 2; k++) out.push(`${k ? '       ' : 'STATS  '}${names[k]}: sig ${s[k].sigLanded}/${s[k].sigAtt}, kd ${s[k].kdown}, td ${s[k].td}/${s[k].tdAtt}, sub ${s[k].subAtt}, ctrl ${s[k].ctrlSecs}s, blitz ${s[k].blitz}, spectacular ${s[k].specLanded}/${s[k].specAtt}, gnp ${s[k].gnp}, passes ${s[k].passes}`);
  return out.join('\n');
}

ENGINES[4] = { id: 's4', season: 4, simulateFight: simulateLatest, describeFight, SPECTACULAR };
