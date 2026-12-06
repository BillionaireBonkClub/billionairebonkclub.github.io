// AI SPORTS — robot pose library (ROBOT agent).
// computePose(sample, ctx) is a PURE function: same sample -> same pose. Poses are authored for an ORTHODOX
// fighter facing +Z (lead = left = +X) in rig-local units (medium build, ~1.85 m) and mirrored for southpaw.
// A pose is a bag of numeric channels; techniques are keyframe tracks (Catmull-Rom through keys, eased per
// segment) that start and end on the base pose of the position, so actions blend in/out with no pops.
import { ACTIONS } from '../sim/actions.js';
import { gait } from './robot-feet.js';
import { installMoves } from './robot-moves.js';
import { installFlow, XACT } from './robot-flow.js';

const PI = Math.PI, TAU = PI * 2;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const sm = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
const frac = (x) => x - Math.floor(x);
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const lv = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const win = (u, a, b, c, d) => sm((u - a) / (b - a)) * (1 - sm((u - c) / (d - c)));   // 0 -> 1 (a..b) hold, 1 -> 0 (c..d)
// cheap deterministic noise (time based)
const nz = (t, s = 0) => Math.sin(t * 1.31 + s) * 0.5 + Math.sin(t * 2.17 + s * 1.7) * 0.3 + Math.sin(t * 3.73 + s * 2.3) * 0.2;

const EASE = {
  io: sm,
  in: (t) => t * t * (1.6 - 0.6 * t),           // accelerate into the snap
  out: (t) => 1 - (1 - t) * (1 - t) * (1.6 - 0.6 * (1 - t)),
  lin: (t) => t,
  snap: (t) => 1 - Math.pow(1 - t, 3.2),         // very fast out
};

// ------------------------------------------------------------------ pose channels
const VEC = ['off', 'pv', 'rr', 'pel', 'pr', 'sp', 'ch', 'nk', 'hd', 'LH', 'RH', 'LHp', 'RHp', 'LHn', 'RHn', 'LF', 'RF', 'LFp', 'RFp', 'LFo', 'RFo', 'lkT'];
const V2 = ['LC', 'RC'];
const SCL = ['look', 'LFpt', 'RFpt'];

function clonePose(P) {
  const o = {};
  for (const k of VEC) o[k] = P[k].slice();
  for (const k of V2) o[k] = P[k].slice();
  for (const k of SCL) o[k] = P[k];
  return o;
}
// flat channel layout (robot.js inertialization): VEC x3, V2 x2, SCL x1
export const PCH = [];
for (const k of VEC) for (let i = 0; i < 3; i++) PCH.push([k, i]);
for (const k of V2) for (let i = 0; i < 2; i++) PCH.push([k, i]);
for (const k of SCL) PCH.push([k, -1]);
const ANGK = new Set(['rr', 'pr', 'sp', 'ch', 'nk', 'hd', 'LFo', 'RFo']);
export const ANG = PCH.map(([k]) => ANGK.has(k) ? 1 : 0);
export const TORSO_IDX = PCH.map(([k], i) => (k === 'off' || k === 'pel') ? i : -1).filter(i => i >= 0);
export function flatPose(P, out) {
  let j = 0;
  for (const k of VEC) { const v = P[k]; out[j++] = v[0]; out[j++] = v[1]; out[j++] = v[2]; }
  for (const k of V2) { const v = P[k]; out[j++] = v[0]; out[j++] = v[1]; }
  for (const k of SCL) out[j++] = P[k];
  return out;
}
export function unflatPose(a, P) {
  let j = 0;
  for (const k of VEC) P[k] = [a[j++], a[j++], a[j++]];
  for (const k of V2) P[k] = [a[j++], a[j++]];
  for (const k of SCL) P[k] = a[j++];
  return P;
}
function over(B, part) { const o = Object.assign({}, B); for (const k in part) o[k] = part[k]; return o; }

// Catmull-Rom (uniform) per component
function cr(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
// monotone cubic Hermite (Fritsch-Carlson tangents) on non-uniform key times; p1->p2 over local t in [0,1]
const BODY_K = new Set(['off', 'rr', 'pel', 'pr', 'sp', 'ch', 'nk', 'hd']);
function mtan(dl, dr) { if (dl * dr <= 0) return 0; const m = (dl + dr) * 0.5, lim = 3 * Math.min(Math.abs(dl), Math.abs(dr)); return Math.abs(m) > lim ? Math.sign(m) * lim : m; }
function mono(p0, p1, p2, p3, u0, u1, u2, u3, t, hasP, hasN) {
  const h = Math.max(1e-6, u2 - u1), d = (p2 - p1) / h;
  const m1 = hasP ? mtan((p1 - p0) / Math.max(1e-6, u1 - u0), d) : 0;
  const m2 = hasN ? mtan(d, (p3 - p2) / Math.max(1e-6, u3 - u2)) : 0;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1 + (t3 - 2 * t2 + t) * h * m1 + (-2 * t3 + 3 * t2) * p2 + (t3 - t2) * h * m2;
}
// keys: [[u, fullPose, ease], ...] sorted, first u=0, last u=1
function sampleKeys(keys, u) {
  u = clamp(u);
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const k1 = keys[i], k2 = keys[i + 1];
  const k0 = keys[Math.max(0, i - 1)], k3 = keys[Math.min(keys.length - 1, i + 2)];
  const span = Math.max(1e-6, k2[0] - k1[0]);
  const t = (EASE[k2[2] || 'io'] || sm)(clamp((u - k1[0]) / span));
  const a = k0[1], b = k1[1], c = k2[1], d = k3[1];
  const o = {};
  // V5: the body channels (root offset, rig rotation, hips, spine, chest, neck, head) run on a monotone C1 cubic over
  // the real key times: no velocity break at a key (the per-segment eases stop/start the torso at every key, which
  // read as a pop at impacts and reversals), no overshoot. Hands and feet keep the authored eases (snap, chamber).
  const ua = k0[0], ub = k1[0], uc = k2[0], ud = k3[0], lt = clamp((u - ub) / span);
  const hasP = i > 0, hasN = i + 2 < keys.length;
  for (const key of VEC) {
    const A = a[key], Bv = b[key], C = c[key], Dv = d[key];
    if (BODY_K.has(key)) { o[key] = [mono(A[0], Bv[0], C[0], Dv[0], ua, ub, uc, ud, lt, hasP, hasN), mono(A[1], Bv[1], C[1], Dv[1], ua, ub, uc, ud, lt, hasP, hasN), mono(A[2], Bv[2], C[2], Dv[2], ua, ub, uc, ud, lt, hasP, hasN)]; continue; }
    o[key] = [cr(A[0], Bv[0], C[0], Dv[0], t), cr(A[1], Bv[1], C[1], Dv[1], t), cr(A[2], Bv[2], C[2], Dv[2], t)];
  }
  for (const key of V2) { const A = a[key], Bv = b[key], C = c[key], Dv = d[key]; o[key] = [cr(A[0], Bv[0], C[0], Dv[0], t), cr(A[1], Bv[1], C[1], Dv[1], t)]; }
  for (const key of SCL) o[key] = clamp(lerp(b[key], c[key], t), 0, 1);
  return o;
}
// build a track from partial keys; start = base pose, end = end pose
function track(start, end, parts, u) {
  const keys = [[0, start, 'io']];
  let prev = start;
  for (const [ku, part, ease] of parts) { const full = over(part.__rel ? prev : start, part); delete full.__rel; keys.push([ku, full, ease]); prev = full; }
  keys.push([1, end, parts.endEase || 'io']);
  return sampleKeys(keys, u);
}

export function mirrorPose(P) {
  const m = (v) => [-v[0], v[1], v[2]];
  const mr = (v) => [v[0], -v[1], -v[2]];
  const o = clonePose(P);
  for (const k of ['off', 'pv', 'pel', 'lkT']) o[k] = m(P[k]);
  for (const k of ['rr', 'pr', 'sp', 'ch', 'nk', 'hd']) o[k] = mr(P[k]);
  o.LH = m(P.RH); o.RH = m(P.LH); o.LHp = m(P.RHp); o.RHp = m(P.LHp); o.LHn = m(P.RHn); o.RHn = m(P.LHn);
  o.LF = m(P.RF); o.RF = m(P.LF); o.LFp = m(P.RFp); o.RFp = m(P.LFp);
  o.LFo = [-P.RFo[0], P.RFo[1], -P.RFo[2]]; o.RFo = [-P.LFo[0], P.LFo[1], -P.LFo[2]];
  o.LC = P.RC.slice(); o.RC = P.LC.slice(); o.LFpt = P.RFpt; o.RFpt = P.LFpt;
  return o;
}

// ------------------------------------------------------------------ styles
const STYLES = {
  default:         { pelY: 0.99, yaw: -0.45, hz: 1.7, amp: 0.022, lean: 0.10, lead: [0.12, 1.42, 0.31], rear: [-0.07, 1.40, 0.19], w: 1.0, heel: 0.015 },
  muay_thai:       { pelY: 1.0, yaw: -0.28, hz: 1.05, amp: 0.02, lean: 0.03, lead: [0.13, 1.47, 0.35], rear: [-0.08, 1.46, 0.26], w: 0.92, heel: 0.03, thai: 1 },
  kickboxer:       { pelY: 0.99, yaw: -0.42, hz: 1.8, amp: 0.024, lean: 0.07, lead: [0.12, 1.43, 0.31], rear: [-0.07, 1.41, 0.19], w: 1.0, heel: 0.02 },
  boxer:           { pelY: 0.97, yaw: -0.62, hz: 2.15, amp: 0.03, lean: 0.14, lead: [0.11, 1.40, 0.29], rear: [-0.05, 1.39, 0.17], w: 1.05, heel: 0.03 },
  wrestler:        { pelY: 0.91, yaw: -0.32, hz: 1.4, amp: 0.016, lean: 0.34, lead: [0.17, 1.24, 0.38], rear: [-0.1, 1.26, 0.30], w: 1.15, heel: 0.01 },
  bjj:             { pelY: 0.94, yaw: -0.36, hz: 1.4, amp: 0.016, lean: 0.24, lead: [0.16, 1.29, 0.36], rear: [-0.09, 1.31, 0.27], w: 1.08, heel: 0.01 },
  brawler:         { pelY: 0.97, yaw: -0.38, hz: 1.2, amp: 0.02, lean: 0.16, lead: [0.15, 1.39, 0.28], rear: [-0.1, 1.38, 0.2], w: 1.05, heel: 0.0 },
  counter_striker: { pelY: 0.985, yaw: -0.66, hz: 1.9, amp: 0.022, lean: 0.06, lead: [0.2, 1.18, 0.26], rear: [-0.04, 1.41, 0.17], w: 1.0, heel: 0.02 },
  kung_fu:         { pelY: 0.93, yaw: -0.58, hz: 1.25, amp: 0.016, lean: 0.02, lead: [0.17, 1.36, 0.43], rear: [-0.03, 1.28, 0.22], w: 1.16, heel: 0.0 },
  // round 4: judoka = tall, square-ish grip-fighting stance, both hands out at collar height pawing for grips;
  // capoeira = low, square, slow rhythmic ginga (hips sway side to side, the guard hand swaps with the sway)
  judoka:          { pelY: 1.0, yaw: -0.24, hz: 1.05, amp: 0.012, lean: 0.05, lead: [0.15, 1.37, 0.5], rear: [-0.05, 1.35, 0.45], w: 1.1, heel: 0.0, grip: 1 },
  capoeira:        { pelY: 0.9, yaw: -0.16, hz: 0.55, amp: 0.012, lean: 0.12, lead: [0.16, 1.42, 0.3], rear: [-0.14, 1.18, 0.16], w: 1.22, heel: 0.01, ginga: 1 },
  referee:         { pelY: 1.0, yaw: 0, hz: 0.3, amp: 0, lean: 0.03, lead: [0.24, 0.97, 0.07], rear: [-0.24, 0.97, 0.07], w: 0.9, heel: 0, ref: 1 },
  pressure:        { pelY: 0.96, yaw: -0.4, hz: 1.5, amp: 0.02, lean: 0.2, lead: [0.10, 1.43, 0.32], rear: [-0.07, 1.41, 0.21], w: 1.02, heel: 0.01 },
};

// ------------------------------------------------------------------ base positions
function neutral() {
  return {
    off: [0, 0, 0], pv: [0, 0, 0], rr: [0, 0, 0],
    pel: [0, 0.95, 0], pr: [0, 0, 0], sp: [0, 0, 0], ch: [0, 0, 0], nk: [0, 0, 0], hd: [0, 0, 0],
    LH: [0.2, 1.0, 0.1], RH: [-0.2, 1.0, 0.1], LHp: [0.3, -0.5, -1], RHp: [-0.3, -0.5, -1], LHn: [-1, 0, 0], RHn: [1, 0, 0],
    LF: [0.12, 0.085, 0.05], RF: [-0.12, 0.085, -0.05], LFp: [0, 0, 1], RFp: [0, 0, 1], LFo: [0, 0, 0], RFo: [0, 0, 0],
    LC: [0, 0], RC: [0, 0], look: 0, lkT: [0, 1.4, 1.2], LFpt: 0, RFpt: 0,
  };
}

function standBase(s, c) {
  const st = c.st, t = s.time || 0;
  const fat = clamp(s.fatigue || 0), wob = clamp(Math.max(s.wobble || 0, c.forceWob || 0)), g = clamp(s.guard ?? 0.85);
  const P = neutral();
  const S = c.S;
  const fwd = (s.move?.fwd || 0) / S, side = (s.move?.side || 0) / S;
  const spd = Math.hypot(fwd, side);
  const ph = t * st.hz * TAU + c.seed;
  const bounce = 0.5 - 0.5 * Math.cos(ph);
  const br = Math.sin(t * TAU * (0.27 + 0.33 * fat) + c.seed);
  // wobble: knees go, sway, stumble
  const wsw = nz(t * 1.6, c.seed), wdip = Math.max(0, nz(t * 2.2, c.seed + 4));
  P.pel = [0.012 * Math.sin(ph * 0.5) + wob * 0.07 * wsw, (st.pelY - bounce * st.amp * (1 - fat * 0.5) - fat * 0.03 - wob * (0.05 + 0.08 * wdip)) * c.lk, -0.02 + fwd * 0.025];
  P.pr = [st.lean * 0.5 + fwd * 0.04 + fat * 0.06, st.yaw + 0.03 * Math.sin(ph * 0.5), wob * 0.1 * nz(t * 1.3, c.seed + 1) - side * 0.03];
  P.sp = [st.lean * 0.45 + 0.03 + fat * 0.05, -st.yaw * 0.28, wob * 0.06 * nz(t, c.seed + 2)];
  P.ch = [0.03 + br * (0.012 + 0.03 * fat), -st.yaw * 0.24, 0];
  P.nk = [0.06, 0, 0]; P.hd = [0.06 + fat * 0.08, 0, wob * 0.18 * nz(t * 1.1, c.seed + 3)];
  P.LC = [0.12 - fat * 0.08, 0.1 + br * 0.03 * (1 + 2 * fat) + (1 - fat) * 0.04]; P.RC = [0.05, 0.08 + br * 0.03 * (1 + 2 * fat)];
  // guard
  const ge = clamp(g * (1 - 0.55 * fat) - wob * 0.45, 0, 1);
  const lowL = [0.2, 1.1, 0.3], lowR = [-0.14, 1.12, 0.14];
  const bob = -bounce * 0.018 * (1 - fat);
  P.LH = add(lv(lowL, st.lead, ge), [0.012 * Math.sin(t * 1.7 + c.seed), bob + 0.014 * Math.sin(t * 2.3 + c.seed), 0.02 * Math.sin(t * 1.3 + c.seed)]);
  P.RH = add(lv(lowR, st.rear, ge), [0.008 * Math.sin(t * 1.4 + c.seed), bob + 0.01 * Math.sin(t * 1.9 + c.seed), 0.01 * Math.sin(t * 1.1)]);
  P.LHp = [0.55, -1, -0.15]; P.RHp = [-0.55, -1, -0.15];
  P.LHn = [-0.55, 0.0, -0.8]; P.RHn = [0.6, 0, -0.75];
  if (st.grip) {
    // hand-fighting: the hands paw forward and back, out of phase, little wrist circles
    const hf = t * 1.9 + c.seed;
    P.LH = add(P.LH, mul([0.03 * Math.sin(hf * 1.3), 0.03 * Math.sin(hf * 2.1), 0.07 * Math.max(0, Math.sin(hf))], ge));
    P.RH = add(P.RH, mul([0.02 * Math.sin(hf * 1.7 + 1), 0.025 * Math.sin(hf * 1.6 + 2), 0.06 * Math.max(0, Math.sin(hf + 2.4))], ge));
    P.hd = add(P.hd, [-0.04, 0, 0]);
  }
  if (st.ginga) {
    // ginga: hips swing side to side over the base, the shoulders counter-rotate, the arm over the trailing side rises
    const gp = t * 0.55 * TAU + c.seed, sw = Math.sin(gp), k = 1 - wob;
    P.pel[0] += 0.085 * sw * k; P.pel[1] -= 0.02 * Math.abs(Math.cos(gp)) * c.lk * k;
    P.pr[1] += 0.34 * sw * k; P.pr[2] += 0.07 * sw * k;
    P.sp[1] -= 0.14 * sw * k; P.sp[2] -= 0.05 * sw * k; P.ch[1] -= 0.08 * sw * k;
    const up = 0.5 + 0.5 * sw;
    P.LH = lv(P.LH, add(P.LH, [0.1, -0.34, -0.12]), (1 - up) * ge * k);
    P.RH = lv(P.RH, add(P.RH, [-0.03, 0.27, 0.12]), up * ge * k);
    P.LH = lv(P.LH, add(P.LH, [0.0, 0.06, 0.04]), up * ge * k);
  }
  // feet + footwork: phase-driven planting (robot-feet.js). Stumbles are layered as whole steps, never slides.
  const w = st.w;
  const G = st.ref ? gait(s, c, [0.14, 0.085, 0.05], [-0.14, 0.085, -0.05]) : gait(s, c, [0.13 * w, 0.085, 0.24 * w], [-0.13 * w, 0.085, -0.22 * w]);
  let LF = G.LF, RF = G.RF;
  if (wob > 0.05) {
    // stumbling: the feet re-step to new spots (lifted while they move), driven by time in discrete steps
    const stp = (k, sd) => { const x = t * 1.7 + sd, i = Math.floor(x), f = x - i, e = sm(f / 0.35);
      const a0 = nz(i * 3.1, c.seed + sd), a1 = nz((i + 1) * 3.1, c.seed + sd);
      return { o: lerp(a0, a1, e) * k, h: Math.sin(clamp(f / 0.35) * PI) * 0.04 * Math.min(1, k * 12), q: f < 0.35 ? f / 0.35 : -1 }; };
    const sl = stp(wob * 0.06, 5), sr = stp(wob * 0.07, 7.5), zl = stp(wob * 0.05, 9);
    LF = [LF[0] + sl.o, LF[1] + sl.h, LF[2] + zl.o]; RF = [RF[0] + sr.o, RF[1] + sr.h, RF[2]];
    // the planter keeps the feet nailed down between stumbles; a stumble step is a swing (lift-off -> new spot)
    const M = G.meta, st2 = (g, sd) => (g.st && sd.q >= 0 ? { st: false, q: sd.q } : g);
    G.meta = { on: 1, L: st2(M.L, sl), R: st2(M.R, sr) };
  }
  // bounce: the heels rise and fall (toes stay put), the hips ride the bounce
  const heel = st.heel + (st.thai ? 0.02 * (0.5 + 0.5 * Math.sin(ph)) : bounce * 0.012);
  P.LF = [LF[0], LF[1] + (st.thai ? heel : 0), LF[2]];
  if (st.ref) {
    // official: flat-footed, square, toes slightly out
    P.RF = [RF[0], RF[1], RF[2]];
    P.LFo = [0, 0.12 + G.LFo[1], 0]; P.RFo = [0, -0.12 + G.RFo[1], 0];
    P.LFp = [0.15, 0, 1]; P.RFp = [-0.15, 0, 1];
  } else {
    P.RF = [RF[0], RF[1] + 0.03 + heel, RF[2]];
    P.LFo = [-0.22, (st.thai ? 0.2 * (0.5 + 0.5 * Math.sin(ph)) : 0) + G.LFo[1], 0]; P.RFo = [-0.8, 0.32 + G.RFo[1], 0];
    P.LFp = [0.3, 0, 1]; P.RFp = [-0.55, 0, 1];
    // heel rises pivot on the ball of the foot: move the ankle so the ball stays where it is
    ballPivot(P.LF, P.LFo, st.thai ? 0.1 : 0); ballPivot(P.RF, P.RFo, 0.32);
  }
  // body over the feet: sink on landings, lean into blitzes, sit back on exits
  P.pel[1] += G.pelY * c.lk; P.pel[2] += G.pelZ;
  P.pr[0] += G.lean; P.sp[0] += G.lean * 0.5;
  if (G.bl > 0.01) {
    // blitz: hands tight, chin down; exit: lead hand posts out to frame, chin tucked
    const k = G.bl * (1 - G.exit), e = G.exit;
    P.LH = lv(P.LH, [0.1, 1.5, 0.27], k * 0.6); P.RH = lv(P.RH, [-0.06, 1.5, 0.16], k * 0.6);
    P.LH = lv(P.LH, [0.14, 1.4, 0.42], e * 0.7); P.hd = add(P.hd, [0.12 * (k + e), 0, 0]);
  }
  // the guard rides the lean: the shoulders travel forward/down when the hips pitch into a blitz, so do the gloves
  // (otherwise the gloves end up above a dipped shoulder, the arm folds completely and the elbow flips)
  if (Math.abs(G.lean) > 1e-4) {
    const th = G.lean * 1.5, fz = 0.55 * Math.sin(th), fy = -0.55 * (1 - Math.cos(th)) - 0.25 * Math.max(0, Math.sin(th)) * 0.4;
    P.LH = add(P.LH, [0, fy, fz]); P.RH = add(P.RH, [0, fy, fz]);
  }
  P.look = 1; P.lkT = [0, 1.32, c.D];
  P.__g = G.meta;
  return P;
}

// ankle shift that keeps the ball of the foot fixed when the foot pitches from th0 to th (toes down = +)
function ballPivot(F, Fo, th0) {
  const yb = 0.07, zb = 0.1, th = Fo[1];
  const dz = (zb * (1 - Math.cos(th)) + yb * Math.sin(th)) - (zb * (1 - Math.cos(th0)) + yb * Math.sin(th0));
  const dy = (-yb + yb * Math.cos(th) + zb * Math.sin(th)) - (-yb + yb * Math.cos(th0) + zb * Math.sin(th0));
  F[0] += Math.sin(Fo[0]) * dz; F[2] += Math.cos(Fo[0]) * dz; F[1] += dy;
}

function clinchBase(s, c) {
  const P = standBase(s, c), t = s.time || 0, D = c.D;
  const j = nz(t * 0.9, c.seed);
  P.pel = [-0.05 + 0.03 * j, 0.95 * c.lk, -0.06];
  P.pr = [0.12, -0.18 + 0.08 * nz(t * 0.7, c.seed + 2), 0.03 * j];
  P.sp = [0.1, 0.06, 0.05]; P.ch = [0.04, 0.06, 0.06]; P.nk = [0.05, 0.2, 0.1]; P.hd = [0.05, 0.2, 0.12];
  P.LF = [0.15, 0.085 + 0.02 * Math.max(0, Math.sin(t * 2.1)), 0.1]; P.RF = [-0.15, 0.115, -0.16];
  P.LFo = [-0.1, 0.15, 0]; P.RFo = [-0.4, 0.3, 0];
  // collar tie (lead hand behind the partner's head) + inside elbow control (rear hand)
  P.LH = [0.1, 1.44, D + 0.06]; P.LHp = [0.5, -1, 0.0]; P.LHn = [0, -0.3, -1];
  P.RH = [-0.16, 1.2, D * 0.55]; P.RHp = [-0.6, -1, -0.2]; P.RHn = [0.8, 0, 0.2];
  P.LC = [0.25, 0.1]; P.RC = [0.15, 0.05];
  P.lkT = [0.1, 1.3, D]; P.look = 0.6;
  return P;
}

// top fighter kneeling in the bottom fighter's guard (partner hips at local z = D)
function groundTopBase(s, c) {
  const P = neutral(), t = s.time || 0, D = c.D;
  const br = Math.sin(t * TAU * 0.33 + c.seed);
  const z0 = D - 0.4;
  P.pel = [0.01 * nz(t, c.seed), 0.55 + 0.01 * br, z0];
  P.pr = [0.42, 0.0, 0]; P.sp = [0.14, 0, 0]; P.ch = [0.08 + br * 0.02, 0, 0]; P.nk = [0.1, 0, 0]; P.hd = [0.2, 0, 0];
  P.LF = [0.21, 0.07, z0 - 0.27]; P.RF = [-0.21, 0.07, z0 - 0.27];
  P.LFp = [0.15, -0.15, 1]; P.RFp = [-0.15, -0.15, 1]; P.LFpt = 1; P.RFpt = 1;
  // post the lead hand on the opponent's chest, rear hand cocked
  P.LH = [0.1, 0.34, D + 0.32]; P.LHp = [0.6, 0.2, -1]; P.LHn = [0, -1, 0];
  P.RH = [-0.14, 1.0, z0 + 0.32]; P.RHp = [-0.6, -1, -0.3]; P.RHn = [0.6, 0, -0.6];
  P.LC = [0.15, 0.05]; P.RC = [0.05, 0.1];
  P.look = 1; P.lkT = [0, 0.3, D + 0.55];
  return P;
}

// bottom fighter on the back, hips at the root, head toward -Z, closed guard around the top fighter
function groundBottomBase(s, c) {
  const P = neutral(), t = s.time || 0, D = c.D;
  const br = Math.sin(t * TAU * 0.35 + c.seed), sq = 0.5 + 0.5 * Math.sin(t * 1.2 + c.seed);
  P.pel = [0, 0.14, 0];
  P.pr = [-1.38 + 0.03 * sq, 0, 0.04 * nz(t * 0.6, c.seed)]; P.sp = [0.22, 0, 0]; P.ch = [0.14 + br * 0.03, 0, 0]; P.nk = [0.25, 0, 0]; P.hd = [0.2, 0, 0];
  P.LF = [0.06, 0.48, D + 0.2]; P.RF = [-0.04, 0.44, D + 0.24];
  P.LFp = [1, 0.6, 0.2]; P.RFp = [-1, 0.6, 0.2]; P.LFpt = 1; P.RFpt = 1;
  P.LH = [0.16, 0.56, 0.26 + 0.03 * sq]; P.RH = [-0.16, 0.52, 0.22 + 0.03 * (1 - sq)];
  P.LHp = [1, -0.6, -0.3]; P.RHp = [-1, -0.6, -0.3]; P.LHn = [0, 0, 1]; P.RHn = [0, 0, 1];
  P.LC = [0.2, 0.1]; P.RC = [0.2, 0.1];
  P.look = 1; P.lkT = [0, 0.95, D + 0.2];
  return P;
}

// face down (back taken), hips at the root, head toward -Z
function groundBackBase(s, c) {
  const P = neutral(), t = s.time || 0;
  const br = Math.sin(t * TAU * 0.4 + c.seed);
  P.pel = [0, 0.2, 0];
  P.pr = [PI / 2 - 0.25, PI, 0]; P.sp = [-0.12, 0, 0]; P.ch = [-0.1 + br * 0.03, 0, 0]; P.nk = [-0.35, 0, 0]; P.hd = [-0.25, 0, 0];
  // elbows and knees on the mat (turtle-ish, flattened)
  P.LF = [0.17, 0.06, 0.45]; P.RF = [-0.17, 0.06, 0.45]; P.LFp = [0.3, -1, 0]; P.RFp = [-0.3, -1, 0]; P.LFpt = 1; P.RFpt = 1;
  P.LH = [0.16, 0.08, -0.62]; P.RH = [-0.16, 0.08, -0.62]; P.LHp = [0.6, -1, 0.3]; P.RHp = [-0.6, -1, 0.3]; P.LHn = [0, -1, 0]; P.RHn = [0, -1, 0];
  P.look = 0; P.lkT = [0, 0.3, -1];
  return P;
}

function downBase(s, c) {
  const P = neutral(), t = s.time || 0;
  const sw = nz(t * 0.8, c.seed);
  P.pel = [0, 0.15, -0.12];
  P.pr = [-0.55, -0.25, 0.08 * sw]; P.sp = [0.25, 0.1, 0]; P.ch = [0.2, 0.05, 0]; P.nk = [0.1, 0, 0]; P.hd = [0.15 + 0.1 * sw, 0, 0.12 * sw];
  P.LF = [0.22, 0.085, 0.42]; P.RF = [-0.12, 0.085, 0.58]; P.LFp = [0.4, 0.6, 1]; P.RFp = [-0.3, 0.6, 1];
  P.LFo = [0.2, -0.2, 0.3]; P.RFo = [-0.2, -0.1, -0.2];
  P.RH = [-0.3, 0.1, -0.42]; P.RHp = [-0.5, 0.4, 1]; P.RHn = [0, -1, 0];
  P.LH = [0.12, 0.9, 0.25 + 0.03 * sw]; P.LHp = [0.6, -1, -0.2]; P.LHn = [-0.5, 0, -0.8];
  P.look = 0.7; P.lkT = [0, 1.2, c.D];
  return P;
}

function koBase(s, c) {
  const P = neutral();
  P.pel = [0, 0.13, -0.5];
  P.pr = [-PI / 2 + 0.04, 0.15, 0.12]; P.sp = [-0.05, 0.05, 0]; P.ch = [-0.04, 0.05, 0]; P.nk = [-0.15, 0.4, 0.2]; P.hd = [-0.1, 0.45, 0.25];
  P.LH = [0.55, 0.06, -0.85]; P.RH = [-0.48, 0.06, -0.62]; P.LHp = [0.2, 1, 0.3]; P.RHp = [-0.2, 1, 0.3]; P.LHn = [0, 1, 0]; P.RHn = [0, -1, 0];
  P.LF = [0.3, 0.08, 0.36]; P.RF = [-0.18, 0.085, 0.4]; P.LFp = [1, 0.4, 0.2]; P.RFp = [-1, 0.5, 0.3];
  P.LFo = [0.6, -0.8, 1.1]; P.RFo = [-0.4, -0.8, -0.8];
  P.look = 0;
  return P;
}

function cornerBase(s, c) {
  const P = neutral(), t = s.time || 0, fat = clamp(s.fatigue || 0);
  const br = Math.sin(t * TAU * (0.3 + 0.3 * fat) + c.seed);
  P.pel = [0, 0.55, -0.08];
  P.pr = [-0.12, 0, 0]; P.sp = [0.06 + 0.05 * fat, 0, 0]; P.ch = [0.04 + br * (0.03 + 0.04 * fat), 0, 0]; P.nk = [0.1, 0, 0]; P.hd = [0.12 + 0.12 * fat, 0.15 * Math.sin(t * 0.3 + c.seed), 0];
  P.LF = [0.24, 0.085, 0.36]; P.RF = [-0.24, 0.085, 0.36]; P.LFp = [0.5, 0, 1]; P.RFp = [-0.5, 0, 1]; P.LFo = [0.35, 0, 0]; P.RFo = [-0.35, 0, 0];
  P.LH = [0.26, 0.6, 0.27]; P.RH = [-0.26, 0.6, 0.27]; P.LHp = [0.8, 0, -1]; P.RHp = [-0.8, 0, -1]; P.LHn = [0, -1, 0]; P.RHn = [0, -1, 0];
  P.LC = [0, 0.05 + br * 0.04 * (1 + fat)]; P.RC = [0, 0.05 + br * 0.04 * (1 + fat)];
  P.look = 0; P.lkT = [0, 1.2, 2];
  return P;
}

function celebrateBase(s, c) {
  const P = standBase(Object.assign({}, s, { move: null, wobble: 0, fatigue: 0 }), c), t = s.time || 0;
  const cyc = frac(t / 5.2 + c.seed * 0.03) * 5.2;
  const up = win(cyc, 0, 0.35, 1.9, 2.25) + win(cyc, 3.5, 3.8, 4.9, 5.2);
  const beat = win(cyc, 2.0, 2.3, 3.3, 3.6);
  const jump = win(cyc, 3.5, 3.6, 4.9, 5.0);
  const hop = Math.abs(Math.sin((cyc - 3.5) * PI * 2.2)) * jump;
  P.pel[1] = 1.0; P.pr = [-0.08, -0.1, 0]; P.sp = [-0.1, 0.05, 0]; P.ch = [-0.12 * up + 0.05 * beat, 0, 0];
  P.hd = [-0.35 * up, 0, 0]; P.nk = [-0.1 * up, 0, 0];
  P.off = [0, hop * 0.28, 0];
  P.LF = [0.14, 0.085 + hop * 0.05, 0.1]; P.RF = [-0.14, 0.085 + hop * 0.05, -0.08]; P.LFo = [0.15, hop * 0.6, 0]; P.RFo = [-0.15, hop * 0.6, 0];
  const pound = Math.max(0, Math.sin(cyc * PI * 3.2));
  const LHup = [0.42, 2.12, 0.08], RHup = [-0.42, 2.12, 0.08];
  const LHb = [0.1, 1.38, 0.22 + 0.06 * pound], RHb = [-0.1, 1.38, 0.22 + 0.06 * (1 - pound)];
  P.LH = lv(lv(P.LH, LHb, beat), LHup, up); P.RH = lv(lv(P.RH, RHb, beat), RHup, up);
  P.LHp = lv(P.LHp, [1, 0.2, 0], up); P.RHp = lv(P.RHp, [-1, 0.2, 0], up);
  P.LHn = lv(P.LHn, [0, 0, 1], up); P.RHn = lv(P.RHn, [0, 0, 1], up);
  P.look = 0;
  return P;
}

// ------------------------------------------------------------------ referee
// Never a fighting stance. Relaxed upright, hands loose at the waist, calm flat-footed side-steps; params on the sample:
//  s.crouch 0..1  crouch-and-watch, hands on knees (ground work / clinch on the fence)
//  s.lean   0..1  lean in (stoppage close)
//  s.sep    0..1  separating gesture (both arms out, palms forward)
//  s.wave   0..1  wave-off (arms scissoring over the action)
//  s.point  0..1  pointing gesture (right arm), else periodic small "keep working" gestures from time
function refBase(s, c) {
  const rc = c.st.ref ? c : Object.assign({}, c, { st: STYLES.referee });
  const P = standBase(Object.assign({}, s, { guard: 0, fatigue: 0, wobble: 0 }), rc);
  const t = s.time || 0, sd = c.seed;
  const cr = clamp(s.crouch || 0), ln = clamp(s.lean || 0), sep = clamp(s.sep || 0), wv = clamp(s.wave || 0);
  // periodic gestures: every ~9 s the right arm points out at the action for ~1.6 s (stand only)
  const cyc = (t + sd * 1.7) % 9.3, gest = Math.max(clamp(s.point || 0), (1 - cr) * sm(clamp(cyc / 0.45)) * (1 - sm(clamp((cyc - 1.2) / 0.5))));
  const sway = 0.012 * Math.sin(t * 0.9 + sd), br = Math.sin(t * TAU * 0.24 + sd);
  P.pr = [0.05 + 0.04 * ln, 0.02 * Math.sin(t * 0.4 + sd), 0]; P.sp = [0.04, 0, 0]; P.ch = [0.02 + br * 0.01, 0, 0];
  P.nk = [0.04, 0, 0]; P.hd = [0.02, 0.06 * Math.sin(t * 0.37 + sd * 2), 0];
  P.LH = [0.25, 0.96 + sway, 0.06]; P.RH = [-0.25, 0.96 - sway, 0.06];
  P.LHp = [0.7, -0.1, -1]; P.RHp = [-0.7, -0.1, -1]; P.LHn = [-1, 0, 0.1]; P.RHn = [1, 0, 0.1];
  P.LC = [0.45, 0.35]; P.RC = [0.45, 0.35];
  // pointing / "keep working" gesture
  if (gest > 1e-3) { P.RH = lv(P.RH, [-0.32, 1.32, 0.48], gest); P.RHp = lv(P.RHp, [-0.6, -0.6, -0.5], gest); P.RC = lv(P.RC, [0.1, 0.05], gest); }
  // separate: both hands forward at chest height, palms out
  if (sep > 1e-3) {
    P.LH = lv(P.LH, [0.2, 1.3, 0.5], sep); P.RH = lv(P.RH, [-0.2, 1.3, 0.5], sep);
    P.LHn = lv(P.LHn, [0, 0, 1], sep); P.RHn = lv(P.RHn, [0, 0, 1], sep); P.LC = lv(P.LC, [0, 0], sep); P.RC = lv(P.RC, [0, 0], sep);
  }
  // crouch and watch: hips back + down, chest over the knees, hands on the knees, head up
  if (cr > 1e-3) {
    P.pel = add(P.pel, [0, -0.22 * cr * c.lk, -0.08 * cr]);
    P.pr = add(P.pr, [0.5 * cr + 0.12 * ln, 0, 0]); P.sp = add(P.sp, [0.16 * cr, 0, 0]); P.ch = add(P.ch, [0.06 * cr, 0, 0]);
    P.nk = add(P.nk, [-0.3 * cr, 0, 0]); P.hd = add(P.hd, [-0.25 * cr, 0, 0]);
    P.LH = lv(P.LH, [0.15, 0.58, 0.2 + 0.06 * ln], cr); P.RH = lv(P.RH, [-0.15, 0.58, 0.2 + 0.06 * ln], cr);
    P.LHp = lv(P.LHp, [0.8, 0, -0.6], cr); P.RHp = lv(P.RHp, [-0.8, 0, -0.6], cr);
    P.LHn = lv(P.LHn, [-0.3, -1, 0], cr); P.RHn = lv(P.RHn, [0.3, -1, 0], cr);
    P.LF = [P.LF[0] + 0.05 * cr, P.LF[1], P.LF[2]]; P.RF = [P.RF[0] - 0.05 * cr, P.RF[1], P.RF[2]];
  }
  if (ln > 1e-3) P.pel = add(P.pel, [0, -0.02 * ln, 0.06 * ln]);
  // carrying the stool: both hands forward at the waist
  const cy = clamp(s.carry || 0);
  if (cy > 1e-3) {
    P.LH = lv(P.LH, [0.17, 0.92, 0.36], cy); P.RH = lv(P.RH, [-0.17, 0.92, 0.36], cy);
    P.LHn = lv(P.LHn, [-1, 0, 0], cy); P.RHn = lv(P.RHn, [1, 0, 0], cy); P.LC = lv(P.LC, [0, 0], cy); P.RC = lv(P.RC, [0, 0], cy);
    P.pr = add(P.pr, [-0.05 * cy, 0, 0]);
  }
  // hand raise: holds the winner's wrist up (raiseSide +1 = his left hand, -1 = right, 0 = both: a draw)
  const ra = clamp(s.raise || 0);
  if (ra > 1e-3) {
    const sd = s.raiseSide || 0;
    if (sd >= 0) { P.LH = lv(P.LH, [0.5, 1.98, 0.08], ra); P.LHp = lv(P.LHp, [0.4, -1, -0.4], ra); P.LC = lv(P.LC, [0, 0.2], ra); }
    if (sd <= 0) { P.RH = lv(P.RH, [-0.5, 1.98, 0.08], ra); P.RHp = lv(P.RHp, [-0.4, -1, -0.4], ra); P.RC = lv(P.RC, [0, 0.2], ra); }
    P.hd = add(P.hd, [-0.08 * ra, 0, 0]);
  }
  // wave-off: arms scissor over the action
  if (wv > 1e-3) {
    const ph = Math.sin(t * 7.5);
    P.LH = lv(P.LH, [0.02 + 0.3 * ph, 1.55, 0.5], wv); P.RH = lv(P.RH, [-0.02 - 0.3 * ph, 1.62, 0.48], wv);
    P.LHp = lv(P.LHp, [0.5, -0.8, -0.3], wv); P.RHp = lv(P.RHp, [-0.5, -0.8, -0.3], wv);
    P.LC = lv(P.LC, [0, 0], wv); P.RC = lv(P.RC, [0, 0], wv);
  }
  P.look = 0;
  return P;
}

function baseFor(pos, s, c) {
  switch (pos) {
    case 'ref_stand': return refBase(s, c);
    case 'clinch': return clinchBase(s, c);
    case 'ground_top': return FL.gnpReady(MV.topBase(s, c, s.gpos), s, c);
    case 'ground_bottom': return FL.coverUp(MV.bottomBase(s, c, s.gpos), s);
    case 'ground_back': return FL.coverUp(groundBackBase(s, c), s);
    case 'gantry': return MV.gantryBase(s, c);
    case 'pads_coach': return MV.padsBase(s, c);
    case 'desk_talk': return MV.deskBase(s, c);
    case 'down': return downBase(s, c);
    case 'ko': return koBase(s, c);
    case 'corner': return cornerBase(s, c);
    case 'walkout': {
      const P = MV.walkBase(s, c), cy = clamp(s.carry || 0);
      if (cy > 1e-3) { P.LH = lv(P.LH, [0.17, 0.92, 0.36], cy); P.RH = lv(P.RH, [-0.17, 0.92, 0.36], cy); P.LHn = lv(P.LHn, [-1, 0, 0], cy); P.RHn = lv(P.RHn, [1, 0, 0], cy); P.LC = lv(P.LC, [0, 0], cy); P.RC = lv(P.RC, [0, 0], cy); }
      return P;
    }
    case 'swagger': return MV.swaggerBase(s, c);
    case 'glove_check': return MV.gloveCheckBase(s, c);
    case 'pat_down': return MV.patDownBase(s, c);
    case 'climb_steps': return MV.climbBase(s, c);
    case 'gate_duck': return MV.gateDuckBase(s, c);
    case 'faceoff': return MV.faceoffBase(s, c);
    case 'ref_check': return MV.refCheckBase(s, c);
    case 'ref_instructions': return MV.refInstrBase(s, c);
    case 'celebrate': return celebrateBase(s, c);
    case 'stunned': return standBase(Object.assign({}, s, { guard: Math.min(s.guard ?? 0.5, 0.45) }), Object.assign({}, c, { forceWob: 0.85 }));
    default: return standBase(s, c);
  }
}

// ------------------------------------------------------------------ technique helpers
const TGT_Y = { head: 1.6, body: 1.2, legs: 0.55 };
function strikeGeom(c, a, kind) {
  const tg = a.target || (kind === 'kick_low' ? 'legs' : 'head');
  const out = a.outcome || 'landed';
  return {
    tg, out, y: TGT_Y[tg] ?? 1.6,
    miss: out === 'missed', blk: out === 'blocked' || out === 'parried', evade: out === 'slipped' || out === 'rolled', chk: out === 'checked',
  };
}
// forward lunge needed for a limb of length L from origin o to reach point p (rig z shift)
function lungeFor(o, p, L, max = 0.42) {
  const dx = p[0] - o[0], dy = p[1] - o[1];
  const r2 = L * L - dx * dx - dy * dy;
  const r = r2 > 0 ? Math.sqrt(r2) : 0;
  return clamp(p[2] - (o[2] + r), 0, max);
}
// feet when the rig is shifted forward by L: lead foot steps with it, rear foot drags
function stepFeet(B, L, rearDrag = 0.35) {
  return { LF: [B.LF[0], 0.085, B.LF[2]], RF: [B.RF[0], B.RF[1], B.RF[2] - L * (1 - rearDrag)] };
}

// ------------------------------------------------------------------ techniques
// each returns { parts:[[u, partialPose, ease]], end?:posName }   (orthodox, lead = +X)
const TECH = {};

function punchStraight(B, c, a, lead) {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS[a.tech].impact;
  const body = g.tg === 'body';
  const dip = body ? 0.13 : 0;
  let cx = lead ? 0.03 : -0.01, cz = D - (body ? 0.2 : 0.15);
  if (g.blk) cz -= 0.1;
  if (g.evade) { cx += lead ? -0.1 : 0.1; cz += 0.06; }
  if (g.miss) cz += 0.13;
  const y = g.y - 0.02 - (body ? 0.03 : 0);
  const wrist = [cx, y, cz - 0.13];
  const sh = lead ? [0.11, 1.4 - dip, 0.19] : [-0.02, 1.4 - dip, 0.17];
  const L = lungeFor(sh, wrist, c.arm * 0.97, lead ? 0.38 : 0.3);
  const F = stepFeet(B, L, lead ? 0.3 : 0.45);
  const P = { off: [0, 0, L], LF: F.LF, RF: F.RF, pel: add(B.pel, [lead ? 0.02 : 0.05, -dip - 0.015, lead ? 0.02 : 0.05]) };
  const hand = lead ? 'LH' : 'RH', oth = lead ? 'RH' : 'LH';
  P[hand] = wrist; P[hand + 'p'] = lead ? [0.7, -0.6, -0.3] : [-0.6, -0.7, -0.3]; P[hand + 'n'] = [0, -1, 0];
  P[oth] = lead ? [-0.04, 1.5 - dip, 0.16] : [0.06, 1.52 - dip, 0.2];
  if (lead) {
    P.pr = add(B.pr, [0.04 + dip, -0.1, 0]); P.sp = add(B.sp, [0.04, -0.06, 0]); P.ch = add(B.ch, [0.05 + dip, -0.24 - (g.miss ? 0.1 : 0), 0.04]);
    P.LC = [0.4, 0.2]; P.RC = [0.1, 0.12];
  } else {
    P.pr = add(B.pr, [0.06 + dip, 0.5, 0]); P.sp = add(B.sp, [0.05, 0.12, 0]); P.ch = add(B.ch, [0.08 + dip, 0.2 + (g.miss ? 0.1 : 0), -0.04]);
    P.RC = [0.42, 0.18]; P.LC = [0.15, 0.15];
    P.RF = [F.RF[0] + 0.02, 0.115, F.RF[2] + 0.02]; P.RFo = [-0.25, 0.55, 0];
  }
  // V5: the step starts in the load (a third of the lunge) and gives back slowly after impact, so the torso never
  // covers the whole lunge in ~3 frames and reverses in 1-2 (the biggest torso jolt in the fight replays)
  const load = lead
    ? { [hand]: add(B[hand], [0.01, -0.03, -0.03]), pel: add(B.pel, [0, -0.02, 0]), ch: add(B.ch, [0, 0.05, 0]), off: [0, 0, L * 0.35] }
    : { [hand]: add(B[hand], [-0.02, -0.02, -0.04]), pr: add(B.pr, [0, -0.08, 0]), pel: add(B.pel, [-0.01, -0.025, -0.01]), off: [0, 0, L * 0.35] };
  const back = { __rel: true, [hand]: lv(wrist, B[hand], 0.45), off: [0, 0, L * 0.88] };
  return { parts: [[imp * 0.35, load, 'io'], [imp, P, 'in'], [imp + (1 - imp) * 0.3, back, 'out']] };
}
TECH.jab = (B, c, a) => punchStraight(B, c, a, true);
TECH.cross = (B, c, a) => punchStraight(B, c, a, false);

function hookPunch(B, c, a, lead) {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS[a.tech].impact, sgn = lead ? 1 : -1;
  const body = g.tg === 'body', dip = body ? 0.16 : 0.03;
  const y = g.y - (body ? 0.05 : 0.02);
  let cz = D - 0.16, cx = 0.0;
  if (g.blk) { cx = sgn * 0.14; cz -= 0.02; }
  const wrist = [cx + sgn * 0.12, y, cz - 0.02];
  const sh = lead ? [0.17, 1.4 - dip, 0.16] : [-0.15, 1.4 - dip, 0.16];
  const L = lungeFor(sh, wrist, c.arm * 0.82, 0.32);
  const F = stepFeet(B, L, 0.5);
  const hand = lead ? 'LH' : 'RH', oth = lead ? 'RH' : 'LH';
  const turn = lead ? -0.42 : 0.5;
  const load = { pel: add(B.pel, [sgn * 0.04, -dip * 0.5 - 0.02, 0]), pr: add(B.pr, [0.02, -turn * 0.25, 0]), ch: add(B.ch, [0, -turn * 0.3, sgn * 0.06]),
    [hand]: add(B[hand], [sgn * 0.08, -0.06, -0.03]), [hand + 'p']: [sgn * 1, 0.1, -0.4] };
  const P = { off: [0, 0, L], LF: F.LF, RF: F.RF, pel: add(B.pel, [-sgn * 0.04, -dip - 0.02, 0.03]),
    pr: add(B.pr, [0.04 + dip * 0.6, turn, 0]), sp: add(B.sp, [0.03, turn * 0.35, 0]), ch: add(B.ch, [0.05 + dip * 0.5, turn * 0.7, -sgn * 0.05]),
    [hand]: wrist, [hand + 'p']: [sgn * 1, 0.55, -0.15], [hand + 'n']: [0, -1, 0],
    [oth]: lead ? [-0.05, 1.5 - dip, 0.15] : [0.07, 1.52 - dip, 0.18] };
  if (lead) { P.LFo = [-0.7, 0.35, 0]; P.LF = [F.LF[0], 0.1, F.LF[2]]; P.LC = [0.3, 0.25]; }
  else { P.RFo = [-0.2, 0.55, 0]; P.RF = [F.RF[0], 0.115, F.RF[2] + 0.03]; P.RC = [0.3, 0.25]; }
  const fx = g.miss || g.evade ? -sgn * 0.24 : g.blk ? sgn * 0.08 : -sgn * 0.05;
  const follow = { __rel: true, [hand]: [fx, y - 0.04, cz - 0.1], ch: add(P.ch, [0, g.miss ? turn * 0.35 : turn * 0.05, 0]), off: [0, 0, L * 0.8] };
  return { parts: [[imp * 0.42, load, 'io'], [imp, P, 'in'], [imp + (1 - imp) * 0.28, follow, 'out']] };
}
TECH.hook = (B, c, a) => hookPunch(B, c, a, true);
TECH.rear_hook = (B, c, a) => hookPunch(B, c, a, false);

TECH.uppercut = (B, c, a) => {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.uppercut.impact;
  const body = g.tg === 'body';
  const y = body ? 1.12 : 1.5;
  const cz = D - (body ? 0.22 : 0.2) - (g.blk ? 0.08 : 0);
  const wrist = [-0.01, y + (g.miss ? 0.12 : 0), cz - 0.06];
  const L = lungeFor([-0.06, 1.36, 0.16], wrist, c.arm * 0.66, 0.42);
  const F = stepFeet(B, L, 0.5);
  const load = { pel: add(B.pel, [-0.05, -0.1, 0]), pr: add(B.pr, [0.1, -0.1, -0.12]), sp: add(B.sp, [0.06, 0, -0.08]), ch: add(B.ch, [0.05, -0.05, -0.05]),
    RH: [-0.13, 1.1, 0.12], RHp: [-0.3, -1, -0.6], RHn: [0, 0, -1], RC: [0, -0.06] };
  const P = { off: [0, 0, L], LF: F.LF, RF: [F.RF[0], 0.12, F.RF[2]], RFo: [-0.3, 0.55, 0], pel: add(B.pel, [0.04, 0.025, 0.04]),
    pr: add(B.pr, [-0.02, 0.45, 0.06]), sp: add(B.sp, [-0.02, 0.12, 0.04]), ch: add(B.ch, [-0.06, 0.2, 0.05]),
    RH: wrist, RHp: [-0.25, -1, -0.15], RHn: [0, 0, -1], RC: [0.3, 0.2], LH: [0.06, 1.44, 0.2] };
  return { parts: [[imp * 0.5, load, 'io'], [imp, P, 'in'], [imp + 0.14, { __rel: true, RH: add(wrist, [0, 0.04, -0.06]) }, 'out']] };
};

TECH.overhand = (B, c, a) => {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.overhand.impact;
  const cz = D - 0.15 - (g.blk ? 0.1 : 0) + (g.miss ? 0.1 : 0);
  const wrist = [0.06, 1.58, cz - 0.12];
  const L = lungeFor([-0.02, 1.32, 0.22], wrist, c.arm * 0.95, 0.4);
  const F = stepFeet(B, L, 0.4);
  const cock = { pel: add(B.pel, [-0.05, -0.05, -0.03]), pr: add(B.pr, [0.04, -0.15, 0.1]), ch: add(B.ch, [-0.05, -0.18, 0.1]),
    RH: [-0.3, 1.62, -0.06], RHp: [-0.6, 0.3, -1], RHn: [0.3, 0, -1], RC: [-0.2, 0.25], LH: add(B.LH, [-0.02, 0, 0.03]) };
  const P = { off: [0, 0, L], LF: F.LF, RF: [F.RF[0], 0.12, F.RF[2] + 0.04], RFo: [-0.2, 0.6, 0], pel: add(B.pel, [0.08, -0.09, 0.06]),
    pr: add(B.pr, [0.22, 0.62, -0.1]), sp: add(B.sp, [0.15, 0.12, -0.1]), ch: add(B.ch, [0.15, 0.22, -0.12]),
    RH: wrist, RHp: [-0.5, 0.7, -0.6], RHn: [0.5, -0.8, 0.2], RC: [0.45, 0.3], LH: [0.1, 1.38, 0.16], LHp: [0.8, -1, 0] };
  const follow = { __rel: true, RH: [0.2, 1.22, cz - 0.3], ch: add(P.ch, [0.1, 0.1, 0]) };
  return { parts: [[imp * 0.45, cock, 'out'], [imp, P, 'in'], [imp + 0.13, follow, 'out']] };
};

TECH.superman_punch = (B, c, a) => {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.superman_punch.impact;
  const cz = D - 0.15 - (g.blk ? 0.1 : 0) + (g.miss ? 0.1 : 0);
  const wrist = [0.0, 1.6, cz - 0.13];
  const L = clamp(lungeFor([-0.02, 1.46, 0.2], wrist, c.arm * 0.98, 0.7), 0.25, 0.7);
  const fake = { RF: [-0.08, 0.5, 0.12], RFp: [0, 0.2, 1], pel: add(B.pel, [0.04, 0.02, 0.0]), pr: add(B.pr, [-0.05, 0.25, 0]), RH: add(B.RH, [0, 0.02, 0.02]) };
  const kickback = { RF: [-0.14, 0.42, -0.62], RFp: [-0.2, -1, 0.2], RFpt: 1, off: [0, 0.14, L * 0.35], LF: [B.LF[0], 0.15, B.LF[2] - L * 0.35], LFo: [-0.2, 0.7, 0],
    RH: [-0.2, 1.3, -0.12], RHp: [-0.5, -0.5, -1], pr: add(B.pr, [0.12, -0.2, 0]), ch: add(B.ch, [0.05, -0.15, 0]), LH: [0.12, 1.5, 0.3] };
  const P = { off: [0, 0.1, L], RF: [-0.14, 0.3, -0.55], RFpt: 1, RFp: [-0.2, -1, 0.3], LF: [B.LF[0], 0.13, B.LF[2] - 0.05], LFo: [-0.2, 0.6, 0],
    pel: add(B.pel, [0.04, 0.0, 0.08]), pr: add(B.pr, [0.3, 0.55, 0]), sp: add(B.sp, [0.12, 0.1, 0]), ch: add(B.ch, [0.1, 0.2, 0]),
    RH: wrist, RHp: [-0.6, -0.6, -0.3], RHn: [0, -1, 0], RC: [0.45, 0.2], LH: [0.25, 1.25, 0.0], LHp: [1, -0.5, -0.3] };
  const land = { __rel: true, off: [0, 0, L * 0.8], RF: [B.RF[0], 0.1, B.RF[2] - 0.05], RFpt: 0, LF: [B.LF[0], 0.085, B.LF[2]], RH: lv(wrist, B.RH, 0.6) };
  return { parts: [[0.22, fake, 'io'], [0.44, kickback, 'out'], [imp, P, 'in'], [0.82, land, 'io']] };
};

// spin helpers: local coordinates of a rig-frame point after the rig is yawed by th about pivot pv and shifted by off
function invRig(p, th, pv, off) {
  const x = p[0] - off[0] - pv[0], z = p[2] - off[2] - pv[2];
  const c0 = Math.cos(-th), s0 = Math.sin(-th);
  return [x * c0 + z * s0 + pv[0], p[1] - off[1], -x * s0 + z * c0 + pv[2]];
}
function invDir(d, th) { const c0 = Math.cos(-th), s0 = Math.sin(-th); return [d[0] * c0 + d[2] * s0, d[1], -d[0] * s0 + d[2] * c0]; }

TECH.spinning_backfist = (B, c, a) => {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.spinning_backfist.impact;
  const pv = [0.06, 0, 0.2];
  const thI = -1.5 * PI;
  const step = { LF: [-0.02, 0.1, 0.3], LFo: [-0.8, 0.3, 0], rr: [0, -0.35, 0], pv, pel: add(B.pel, [0.02, -0.03, 0.04]), pr: add(B.pr, [0.05, -0.25, 0]), look: 0.6 };
  const off = [0, 0, clamp(D - 1.05, 0, 0.3)];
  const contact = [g.evade ? 0.18 : 0.0, 1.58, D - 0.16 + (g.miss ? 0.1 : 0) - (g.blk ? 0.08 : 0)];
  const shoulderW = invRig([0, 1.4, 0.1], thI, pv, off);
  const cl = invRig(contact, thI, pv, off);
  const dir = [cl[0] - shoulderW[0], 0, cl[2] - shoulderW[2]]; const dl = Math.hypot(dir[0], dir[2]) || 1;
  const wrist = [cl[0] - dir[0] / dl * 0.12, 1.58, cl[2] - dir[2] / dl * 0.12];
  const mid = { rr: [0, -0.95 * PI, 0], pv, off: mul(off, 0.5), look: 0, pel: add(B.pel, [0, -0.02, 0.02]), pr: [0.05, -0.5, 0], sp: [0.05, -0.2, 0], ch: [0.05, -0.2, 0], hd: [0.1, -0.5, 0],
    RH: [-0.2, 1.45, 0.08], RHp: [-0.3, -1, -0.5], LH: [0.08, 1.5, 0.18], LF: [-0.02, 0.1, 0.3], RF: [-0.2, 0.14, -0.15], RFo: [-0.6, 0.4, 0] };
  const P = { rr: [0, thI, 0], pv, off, look: 0.3, pel: add(B.pel, [0, -0.02, 0]), pr: [0.05, -0.5, 0], sp: [0.04, -0.1, 0], ch: [0.04, -0.15, 0], hd: [0.05, -0.9, 0], nk: [0.05, -0.4, 0],
    RH: wrist, RHp: invDir([0, -1, 0.3], thI), RHn: invDir([0, 0, -1], thI), RC: [0.3, 0.15], LH: [0.12, 1.5, 0.2], LF: [-0.02, 0.1, 0.3], RF: [-0.3, 0.1, -0.05], RFo: [-1.2, 0.3, 0] };
  const fin = { rr: [0, -1.85 * PI, 0], pv, off: mul(off, 0.4), look: 0.8, RH: add(B.RH, [-0.1, 0, 0]), LF: [0.08, 0.085, 0.26], RF: B.RF };
  return { parts: [[0.18, step, 'io'], [0.42, mid, 'in'], [imp, P, 'lin'], [0.84, fin, 'out']], spin: { from: 0, to: -TAU } };
};

TECH.spinning_back_kick = (B, c, a) => {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.spinning_back_kick.impact;
  const pv = [0.12, 0, 0.24];
  const thI = -0.97 * PI;
  const off = [0, 0, clamp(D - 1.3, 0, 0.25)];
  const contact = [0, 1.12, D - 0.18 + (g.miss ? 0.12 : 0) - (g.blk ? 0.08 : 0)];
  const ankle = invRig(contact, thI, pv, off);
  const turn = { rr: [0, -0.55 * PI, 0], pv, off: mul(off, 0.3), look: 0, pel: add(B.pel, [0.04, -0.04, 0.04]), pr: [0.25, -0.6, 0], ch: [0.1, -0.2, 0], hd: [0.05, -0.8, 0], nk: [0, -0.5, 0],
    RF: [-0.2, 0.3, -0.12], RFp: [0, -0.3, 1], LF: [0.12, 0.11, 0.24], LFo: [-0.4, 0.4, 0], LH: [0.12, 1.45, 0.2], RH: [-0.05, 1.48, 0.15] };
  const chamber = { rr: [0, -0.85 * PI, 0], pv, off: mul(off, 0.6), look: 0, pel: add(B.pel, [0.02, -0.06, 0.02]), pr: [0.55, -0.5, 0], sp: [0.1, 0, 0], ch: [0.05, -0.1, 0], hd: [-0.3, -1.1, 0], nk: [-0.2, -0.6, 0],
    RF: [-0.18, 0.75, 0.16], RFp: [0, -1, 0.2], RFpt: 0.5, LF: [0.12, 0.11, 0.24], LFo: [-0.4, 0.4, 0] };
  const P = { rr: [0, thI, 0], pv, off, look: 0, pel: add(B.pel, [0.0, -0.04, 0.0]), pr: [0.72, -0.5, 0], sp: [0.08, 0, 0], ch: [0.04, -0.1, 0], hd: [-0.4, -1.15, 0], nk: [-0.25, -0.6, 0],
    RF: ankle, RFp: invDir([0, -1, 0], thI), RFpt: 0.25, RFo: [0, -1.4, 0], LF: [0.12, 0.12, 0.24], LFo: [-0.3, 0.45, 0],
    LH: [0.18, 1.3, 0.25], RH: [-0.15, 1.35, 0.2], LHp: [1, -0.6, 0], RHp: [-1, -0.6, 0] };
  const recoil = { rr: [0, -1.3 * PI, 0], pv, off: mul(off, 0.6), look: 0.3, RF: [-0.15, 0.6, 0.1], RFp: [0, -1, 0.5], RFpt: 0.4, pr: [0.3, -0.5, 0], hd: [0, -0.6, 0], nk: [0, -0.3, 0] };
  const land = { rr: [0, -1.85 * PI, 0], pv, off: mul(off, 0.3), look: 0.8, RF: [-0.13, 0.1, -0.2], RFpt: 0 };
  return { parts: [[0.25, turn, 'io'], [0.45, chamber, 'io'], [imp, P, 'in'], [0.76, recoil, 'out'], [0.9, land, 'io']], spin: { from: 0, to: -TAU } };
};

// roundhouse family (rear leg unless lead=true). h = target height
function roundhouse(B, c, a, lead, h, opts = {}) {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS[a.tech].impact;
  const sgn = lead ? -1 : 1;                 // rear leg sweeps toward +X, lead leg toward -X
  const kick = lead ? 'LF' : 'RF', sup = lead ? 'RF' : 'LF', khand = lead ? 'LH' : 'RH', ghand = lead ? 'RH' : 'LH';
  const legL = c.leg;
  // contact point on the target
  let tx = opts.tx ?? -sgn * 0.02, tz = D - (opts.dz ?? 0.12);
  if (g.blk || g.chk) { tz -= 0.06; }
  const T = [tx, h, tz];
  // support foot: step out + pivot
  const supPos = lead ? [B.RF[0] + 0.02, 0.1, B.RF[2] + 0.12] : [B.LF[0] + 0.1, 0.1, B.LF[2] + 0.06];
  // R7: the kick's reach geometry (hip, lunge L, ankle) comes from the STILL stance feet (B.__st), not the gait's:
  // at blitz speed the gait foot swings ~0.5 m in 0.2 s, and the whole body offset L rode on it (a 0.3 m pelvis pop)
  const F0 = B.__st || B;
  const sup0 = lead ? [F0.RF[0] + 0.02, 0.1, F0.RF[2] + 0.12] : [F0.LF[0] + 0.1, 0.1, F0.LF[2] + 0.06];
  const turn = sgn * (opts.turn ?? 1.15);
  const lean = opts.lean ?? 0.6;
  // estimated kicking hip position at impact
  const hip = [sup0[0] - sgn * 0.12, 0.98 + lean * 0.06, sup0[2] - 0.02];
  const want = legL * (opts.reach ?? 0.72);
  const dxy = Math.hypot(T[0] - hip[0], T[1] - hip[1]);
  const L = clamp(T[2] - hip[2] - Math.sqrt(Math.max(0.0001, want * want - dxy * dxy)), 0, opts.maxL ?? 0.45);
  const hipI = [hip[0], hip[1], hip[2] + L];
  // ankle along the hip->target line (+ a wrap in the sweep direction), so the SHIN is the striking surface
  const wrap = [sgn * (opts.wrap ?? 0.35), opts.up ?? 0.02, 0.05];
  let dir = add([T[0] - hipI[0], T[1] - hipI[1], T[2] - hipI[2]], wrap);
  const dl = Math.hypot(...dir); dir = mul(dir, 1 / dl);
  const ankle = add(hipI, mul(dir, legL * 0.985));
  const supO = [sgn * (opts.pivot ?? 1.5), 0.45, 0];
  const supF = [supPos[0], supPos[1], supPos[2] - L];
  const stepOut = { [sup]: [supPos[0], 0.09, supPos[2] - L * 0.3], off: [0, 0, L * 0.3], pel: add(B.pel, [sgn * -0.06, -0.03, 0.03]),
    pr: add(B.pr, [0, turn * 0.15, 0]), [sup + 'o']: [sgn * 0.4, 0.1, 0], [khand]: add(B[khand], [0, -0.06, -0.04]) };
  const chamberAnk = [hip[0] - sgn * 0.08, (h > 1 ? 0.62 : 0.45) + (h - 1) * 0.15, hip[2] + L * 0.6 - 0.1];
  const chamber = { off: [0, 0.01, L * 0.7], [sup]: [supF[0], 0.1, supF[2] + L * 0.3], [sup + 'o']: [sgn * 0.9, 0.35, 0],
    [kick]: chamberAnk, [kick + 'p']: [sgn * 0.6, 0.5, 1], [kick + 'pt']: 0.7,
    pel: add(B.pel, [-sgn * 0.08, 0.0, 0.05]), pr: [B.pr[0] - 0.05, B.pr[1] + turn * 0.6, -sgn * lean * 0.4], sp: add(B.sp, [-0.05, -turn * 0.1, sgn * lean * 0.15]),
    [khand]: [-sgn * 0.28, 1.12, -0.1], [khand + 'p']: [-sgn * 0.3, -0.3, -1], [ghand]: [sgn * 0.02, 1.55, 0.22], look: 1 };
  const P = { off: [0, 0.02, L], [sup]: supF, [sup + 'o']: supO, [sup + 'p']: [sgn * 0.6, 0, 1],
    [kick]: ankle, [kick + 'p']: [sgn * 1, 0.35, 0.15], [kick + 'pt']: 1,
    pel: add(B.pel, [-sgn * 0.1, 0.04, 0.0]), pr: [-0.12, B.pr[1] + turn, -sgn * lean], sp: [-0.04, -turn * 0.1, sgn * lean * 0.15], ch: [0.0, -turn * 0.15, sgn * lean * 0.08],
    [khand]: [-sgn * 0.36, 0.98, -0.32], [khand + 'p']: [-sgn * 0.4, -0.2, -1], [khand + 'n']: [0, -1, 0],
    [ghand]: [sgn * 0.06, 1.44, 0.22], [ghand + 'p']: [sgn * 0.6, -1, 0.1], [ghand + 'n']: [-sgn * 0.6, 0, -0.8], look: 0.9, lkT: [0, 1.45, D] };
  P.LC = lead ? [0.0, 0.05] : [0.25, 0.25]; P.RC = lead ? [0.25, 0.25] : [0.0, 0.05];
  const thru = g.miss || g.evade;
  const follow = thru
    ? { __rel: true, [kick]: add(ankle, [sgn * 0.45, -0.25, -0.35]), pr: [0, B.pr[1] + turn * 1.45, -sgn * lean * 0.6], off: [0, 0, L * 0.9] }
    : { __rel: true, [kick]: lv(ankle, chamberAnk, 0.55), [kick + 'pt']: 0.6, pr: [0, B.pr[1] + turn * 0.75, -sgn * lean * 0.6], off: [0, 0.01, L * 0.85] };
  const reset = { __rel: true, [kick]: [B[kick][0] - sgn * 0.02, 0.16, B[kick][2] - L * 0.4], [kick + 'pt']: 0.2, [kick + 'p']: B[kick + 'p'],
    pr: add(B.pr, [0, turn * 0.15, 0]), off: [0, 0, L * 0.45], [sup + 'o']: [sgn * 0.3, 0.2, 0], [khand]: B[khand] };
  const cI = imp * 0.6, sI = imp * 0.25;
  return { parts: [[sI, stepOut, 'io'], [cI, chamber, 'io'], [imp, P, 'in'], [imp + (1 - imp) * 0.35, follow, 'out'], [imp + (1 - imp) * 0.75, reset, 'io']] };
}
TECH.head_kick = (B, c, a) => roundhouse(B, c, a, false, strikeGeom(c, a).blk ? 1.55 : 1.58, { lean: 0.95, turn: 1.3, up: 0.05, reach: 0.8, pivot: 1.8, maxL: 0.45, wrap: 0.3 });
TECH.body_kick = (B, c, a) => roundhouse(B, c, a, false, 1.15, { lean: 0.6, turn: 1.2, reach: 0.76, pivot: 1.6, wrap: 0.3 });
TECH.leg_kick = (B, c, a) => roundhouse(B, c, a, false, 0.58, { lean: 0.22, turn: 0.95, tx: -0.12, dz: 0.22, reach: 0.68, up: -0.25, wrap: 0.25, pivot: 1.2 });
TECH.calf_kick = (B, c, a) => roundhouse(B, c, a, true, 0.32, { lean: 0.15, turn: 0.75, tx: -0.08, dz: 0.28, reach: 0.7, up: -0.12, wrap: 0.3, pivot: 0.9, maxL: 0.3 });

TECH.teep = (B, c, a) => {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.teep.impact;
  const cz = D - 0.17 - (g.blk ? 0.08 : 0) + (g.miss ? 0.1 : 0);
  const sole = [0.06, 1.12, cz];
  const hip = [0.08, 0.92, 0.12];
  const L = clamp(sole[2] - 0.12 - hip[2] - Math.sqrt(Math.max(0.01, (c.leg * 0.97) ** 2 - (sole[1] - hip[1]) ** 2)), 0, 0.35);
  const chamber = { LF: [0.1, 0.62, 0.32], LFp: [0.2, 0.6, 1], LFo: [-0.1, -0.5, 0], pel: add(B.pel, [-0.03, 0.0, -0.04]), pr: add(B.pr, [-0.2, 0.15, 0]),
    RF: [B.RF[0], 0.1, B.RF[2]], RFo: [-0.6, 0.3, 0], LH: add(B.LH, [0.05, -0.05, -0.05]), off: [0, 0, L * 0.3] };
  const ankle = [0.06, 1.0, sole[2] - 0.15];
  const P = { LF: ankle, LFp: [0.2, 1, 0.3], LFo: [0, -0.9, 0], off: [0, 0.01, L], RF: [B.RF[0], 0.11, B.RF[2] - L * 0.9], RFo: [-0.6, 0.45, 0],
    pel: add(B.pel, [-0.02, 0.03, 0.06]), pr: add(B.pr, [-0.42, 0.3, 0]), sp: add(B.sp, [0.12, -0.1, 0]), ch: add(B.ch, [0.12, -0.1, 0]),
    LH: [0.26, 1.2, 0.08], LHp: [1, -0.5, -0.5], RH: [-0.04, 1.52, 0.2], look: 1 };
  return { parts: [[imp * 0.55, chamber, 'io'], [imp, P, 'in'], [imp + 0.18, { __rel: true, LF: [0.1, 0.6, 0.3], LFo: [-0.1, -0.3, 0], off: [0, 0, L * 0.7] }, 'out']] };
};

TECH.knee = (B, c, a) => {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.knee.impact;
  const head = g.tg === 'head';
  const kneeP = [0.0, head ? 1.2 : 1.0, D - 0.12 + (g.miss ? 0.06 : 0)];
  const ankle = add(kneeP, mul([0, -0.75, -0.66], c.leg * 0.5));
  const plum = { LH: [0.16, 1.45, D + 0.05], RH: [0.03, 1.46, D + 0.05], LHp: [0.2, -1, 0.6], RHp: [-0.2, -1, 0.6], LHn: [-0.3, -0.3, -1], RHn: [0.3, -0.3, -1] };
  const load = Object.assign({ pel: add(B.pel, [0.03, 0.0, -0.06]), pr: add(B.pr, [0.12, 0.25, 0]), RF: [B.RF[0], 0.15, B.RF[2] - 0.08], RFo: [-0.4, 0.6, 0] }, plum);
  const P = { RF: ankle, RFp: [0, 0.4, 1], RFpt: 0.9, LF: [B.LF[0], 0.12, B.LF[2]], LFo: [B.LFo[0], 0.5, 0],
    pel: add(B.pel, [0.02, 0.06, 0.08]), pr: add(B.pr, [-0.25, 0.35, 0]), sp: add(B.sp, [0.12, 0, 0]), ch: add(B.ch, [0.2, 0, 0]),
    LH: [0.14, head ? 1.28 : 1.38, D - 0.02], RH: [0.01, head ? 1.3 : 1.4, D - 0.02], LHp: [0.3, -1, 0.5], RHp: [-0.3, -1, 0.5], LHn: [0, -0.5, -1], RHn: [0, -0.5, -1], LC: [0.2, -0.1], RC: [0.2, -0.1] };
  return { parts: [[imp * 0.45, load, 'io'], [imp, P, 'in'], [imp + 0.2, { __rel: true, RF: add(ankle, [0, -0.25, -0.12]), RFpt: 0.5 }, 'out']] };
};

TECH.flying_knee = (B, c, a) => {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.flying_knee.impact;
  const L = clamp(D - 0.75, 0.15, 0.75);
  const JY = 0.26;
  const kneeP = [0.0, 1.4 - JY, D - 0.14 + (g.miss ? 0.08 : 0) - L];   // in the jumped + shifted rig frame
  const ankle = add(kneeP, mul([0, -0.6, -0.8], c.leg * 0.5));
  const step = { off: [0, -0.04, L * 0.25], pel: add(B.pel, [0.02, -0.08, 0.02]), pr: add(B.pr, [0.15, 0.2, 0]), LF: [B.LF[0], 0.085, B.LF[2]], RF: [B.RF[0], 0.14, B.RF[2] - L * 0.2], RFo: [-0.4, 0.7, 0],
    LH: [0.12, 1.3, 0.2], RH: [-0.15, 1.3, 0.1] };
  const take = { off: [0, 0.14, L * 0.6], LF: [0.12, 0.28, 0.12], LFpt: 0.7, LFp: [0, -0.2, 1], RF: [-0.1, 0.5, 0.15], RFp: [0, 0.3, 1], RFpt: 0.6,
    pel: add(B.pel, [0, 0.04, 0.04]), pr: add(B.pr, [-0.1, 0.35, 0]), LH: [0.22, 1.05, -0.05], RH: [-0.22, 1.05, -0.08], LHp: [1, 0, -1], RHp: [-1, 0, -1] };
  const P = { off: [0, JY, L], RF: ankle, RFp: [0, 0.5, 1], RFpt: 1, LF: [0.1, 0.4, -0.25], LFp: [0.1, -0.4, 1], LFpt: 1,
    pel: add(B.pel, [0, 0.02, 0.0]), pr: add(B.pr, [-0.3, 0.4, 0]), sp: add(B.sp, [0.15, 0, 0]), ch: add(B.ch, [0.15, 0, 0]),
    LH: [0.12, 1.45, 0.4], RH: [-0.08, 1.45, 0.42], LHp: [0.6, -1, 0], RHp: [-0.6, -1, 0], LHn: [0, -0.5, 1], RHn: [0, -0.5, 1], look: 1 };
  const land = { off: [0, 0, L * 0.85], LF: [B.LF[0], 0.085, B.LF[2]], RF: [B.RF[0], 0.1, B.RF[2] + 0.05], LFpt: 0, RFpt: 0, pel: add(B.pel, [0, -0.08, 0.02]), LH: B.LH, RH: B.RH };
  return { parts: [[0.25, step, 'io'], [0.45, take, 'out'], [imp, P, 'out'], [0.84, land, 'in']] };
};

TECH.elbow = (B, c, a) => {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.elbow.impact;
  const tipZ = D - 0.18 + (g.miss ? 0.08 : 0) - (g.blk ? 0.06 : 0);
  const L = clamp(tipZ - 0.42, 0, 0.32);
  const F = stepFeet(B, L, 0.5);
  const cock = { LH: [0.25, 1.52, 0.12], LHp: [1, 0.3, -0.2], LHn: [0, -1, 0], pr: add(B.pr, [0, 0.12, 0]), ch: add(B.ch, [0, 0.15, 0.05]), pel: add(B.pel, [0.03, -0.02, 0]) };
  const P = { off: [0, 0, L], LF: F.LF, RF: F.RF, LH: [-0.06, 1.6, 0.16], LHp: [0.4, 0.15, 1], LHn: [0, -1, 0], LC: [0.45, 0.25],
    pr: add(B.pr, [0.05, -0.45, 0]), sp: add(B.sp, [0.03, -0.15, 0]), ch: add(B.ch, [0.05, -0.45, -0.08]), pel: add(B.pel, [-0.03, -0.04, 0.03]),
    LFo: [-0.7, 0.35, 0], RH: [-0.03, 1.52, 0.18] };
  return { parts: [[imp * 0.5, cock, 'io'], [imp, P, 'in'], [imp + 0.2, { __rel: true, LH: [-0.15, 1.5, 0.12], ch: add(P.ch, [0, -0.1, 0]) }, 'out']] };
};

TECH.gnp_punch = (B, c, a) => {
  const g = strikeGeom(c, a), D = c.D, imp = ACTIONS.gnp_punch.impact;
  const head = [0.0, 0.3, D + 0.58];
  const wrist = add(head, [0, 0.13 + (g.blk ? 0.08 : 0) - (g.miss ? 0.04 : 0), -0.06]);
  const cock = { RH: [-0.2, 1.08, B.pel[2] + 0.1], RHp: [-0.7, 0.3, -0.7], RHn: [0.4, 0, -0.8], pr: add(B.pr, [-0.06, -0.18, 0]), ch: add(B.ch, [-0.06, -0.12, 0.06]), pel: add(B.pel, [0, 0.04, -0.02]), RC: [-0.1, 0.25] };
  const P = { RH: wrist, RHp: [-0.7, 0.3, -0.6], RHn: [0, -0.5, 0.8], pr: add(B.pr, [0.2, 0.2, 0]), sp: add(B.sp, [0.1, 0.05, 0]), ch: add(B.ch, [0.1, 0.15, -0.05]),
    pel: add(B.pel, [0.02, -0.03, 0.08]), RC: [0.4, 0.1], LH: add(B.LH, [0, -0.02, 0.04]) };
  return { parts: [[imp * 0.55, cock, 'out'], [imp, P, 'in'], [imp + 0.16, { __rel: true, RH: add(wrist, [0, 0.2, -0.12]) }, 'out']] };
};

TECH.gnp_elbow = (B, c, a) => {
  const D = c.D, imp = ACTIONS.gnp_elbow.impact;
  const head = [0.0, 0.3, D + 0.58];
  const cock = { LH: [0.12, 1.25, B.pel[2] + 0.08], LHp: [0.6, 1, 0.2], LHn: [0, 0, -1], pr: add(B.pr, [-0.15, 0.2, 0]), ch: add(B.ch, [-0.1, 0.1, -0.1]), pel: add(B.pel, [0, 0.07, -0.02]), RH: [-0.15, 0.35, D + 0.25], RHp: [-0.6, 0.3, -1], RHn: [0, -1, 0] };
  const P = { LH: [-0.04, head[1] + 0.33, head[2] - 0.12], LHp: [0.1, -1, 0.35], LHn: [0, 0, -1], pr: add(B.pr, [0.28, -0.12, 0]), sp: add(B.sp, [0.12, 0, 0]), ch: add(B.ch, [0.12, -0.12, 0]), pel: add(B.pel, [0, -0.04, 0.09]), LC: [0.3, 0.1],
    RH: [-0.15, 0.35, D + 0.25], RHp: [-0.6, 0.3, -1], RHn: [0, -1, 0] };
  return { parts: [[imp * 0.55, cock, 'out'], [imp, P, 'in'], [imp + 0.17, { __rel: true, pel: add(P.pel, [0, 0.04, -0.04]) }, 'out']] };
};

TECH.clinch_entry = (B, c, a, E, s) => {
  const D = c.D, imp = ACTIONS.clinch_entry.impact;
  // step in to clinch range; the end pose is the clinch pose at 0.55 m (the sim closes the gap during the entry)
  const L = clamp(D - 0.58, 0, 0.6);
  const Ec = over(clinchBase(s, Object.assign({}, c, { D: Math.min(D, 0.58) })), {});
  Ec.off = [0, 0, L];
  Ec.RF = [Ec.RF[0], Ec.RF[1], Ec.RF[2] - L * 0.5];
  const reach = { off: [0, 0, L * 0.6], LH: [0.12, 1.5, Math.min(D, 0.9) * 0.75], RH: [-0.1, 1.45, Math.min(D, 0.9) * 0.7], LHp: [0.8, -0.6, 0], RHp: [-0.8, -0.6, 0], pr: add(B.pr, [0.12, 0.2, 0]), pel: add(B.pel, [0, -0.03, 0.04]),
    LF: [B.LF[0], 0.12, B.LF[2]], RF: [B.RF[0], 0.1, B.RF[2] - L * 0.4] };
  return { parts: [[imp * 0.6, reach, 'out'], [imp, Ec, 'io']], end: Ec };
};

function shoot(B, c, a, E, single) {
  const D = c.D, imp = ACTIONS[a.tech].impact, ok = a.outcome !== 'stuffed';
  const L = clamp(D - 0.42, 0.1, 0.75);
  const level = { pel: add(B.pel, [0, -0.3, -0.04]), pr: [0.55, -0.2, 0], sp: [0.2, 0.1, 0], ch: [0.1, 0.05, 0], LH: [0.18, 0.95, 0.38], RH: [-0.14, 0.98, 0.32], LHp: [0.6, -1, 0], RHp: [-0.6, -1, 0],
    LF: [B.LF[0], 0.085, B.LF[2]], RF: [B.RF[0], 0.12, B.RF[2]], RFo: [-0.5, 0.5, 0], look: 1, lkT: [0, 1.0, D] };
  const lx = single ? -0.12 : 0;
  // penetration step: lead knee drops toward the mat, head on the chest/hip
  const pen = { off: [0, 0, L], pel: [0.02, 0.5, 0.0], pr: [0.95, single ? 0.25 : -0.05, 0], sp: [0.25, 0, 0], ch: [0.2, 0, 0], nk: [-0.2, 0, 0], hd: [-0.2, 0, 0], look: 0,
    LF: [0.15, 0.085, 0.2 - L * 0.1], LFp: [0.2, -0.6, 1], LFpt: 0.5, RF: [-0.15, 0.1, -0.55 - L * 0.4], RFo: [-0.2, 1.1, 0], RFp: [-0.2, -0.5, 1],
    LH: [lx + 0.2, 0.55, D - L + 0.12], RH: [lx - 0.2, 0.55, D - L + 0.12], LHp: [1, 0, -0.3], RHp: [-1, 0, -0.3], LHn: [-1, 0, 0], RHn: [1, 0, 0] };
  if (ok) {
    const drive = { off: [0, 0, L + 0.25], pel: [0.02, 0.62, 0.05], pr: [0.8, single ? 0.5 : 0, 0], sp: [0.15, 0, 0], ch: [0.12, 0, 0], look: 0,
      LF: [0.15, 0.09, 0.0], RF: [-0.18, 0.09, -0.2], RFo: [-0.3, 0.4, 0], LFpt: 0, LH: [lx + 0.2, 0.75, D - L + 0.05], RH: [lx - 0.2, 0.75, D - L + 0.05] };
    return { parts: [[imp * 0.5, level, 'io'], [imp, pen, 'out'], [0.72, drive, 'io']], end: E };
  }
  // R8: stuffed by a sprawl: the defender's hips land on his back and flatten him (knees to the mat, hands posting),
  // then he backs out on his hands and knees and comes up to stance
  if (a.def === 'sprawl') {
    const flat = { off: [0, 0, L * 0.55], pel: [0.02, 0.4, -0.04], pr: [1.3, 0, 0], sp: [0.2, 0, 0], ch: [0.1, 0, 0], nk: [-0.35, 0, 0], hd: [-0.3, 0, 0], look: 0,
      LF: [0.17, 0.085, -0.1], RF: [-0.17, 0.085, -0.5], LFpt: 0.7, RFpt: 0.8, RFo: [-0.2, 0.8, 0], LFp: [0.2, -1, 0.4], RFp: [-0.2, -1, 0.4],
      LH: [0.26, 0.08, D - L * 0.55 - 0.05], RH: [-0.26, 0.08, D - L * 0.55 - 0.08], LHp: [1, 0.4, -0.3], RHp: [-1, 0.4, -0.3], LHn: [0, -1, 0], RHn: [0, -1, 0] };
    const backOut = { off: [0, 0, L * 0.25], pel: [0.02, 0.62, -0.12], pr: [0.75, 0, 0], sp: [0.2, 0, 0], ch: [0.1, 0, 0], nk: [-0.1, 0, 0], hd: [-0.15, 0, 0],
      LF: add(B.LF, [0, 0, -0.08]), RF: add(B.RF, [0, 0, -0.08]), LFpt: 0, RFpt: 0, LH: [0.22, 0.35, D - L * 0.4], RH: [-0.22, 0.38, D - L * 0.4], look: 0.6, lkT: [0, 1.0, D] };
    return { parts: [[imp * 0.5, level, 'io'], [imp, pen, 'out'], [0.6, flat, 'io'], [0.84, backOut, 'io']] };
  }
  // stuffed: the shot is stopped at the hips (head on the chest), then the attacker pulls back out to stance
  const stopped = { off: [0, 0, L * 0.6], pel: [0.02, 0.62, -0.02], pr: [0.85, 0, 0], sp: [0.2, 0, 0], ch: [0.15, 0, 0], LF: [0.15, 0.09, 0.12], RF: [-0.16, 0.1, -0.5], RFo: [-0.3, 0.8, 0],
    LH: [0.22, 0.85, D - L * 0.6 + 0.05], RH: [-0.22, 0.85, D - L * 0.6 + 0.05], look: 0 };
  if (a.def === 'frame_off' || a.def === 'limp_leg' || a.def === 'head_down') {
    // R8: framed off / the leg pulled out / the head hand-fought down: he is stopped, his posture is broken (head pushed
    // down, hands slipping off the leg), then he is shoved back a step and resets to stance
    const stop2 = Object.assign({}, stopped, a.def === 'limp_leg' ? { LH: [0.2, 0.42, D - L * 0.6 + 0.12], RH: [-0.05, 0.4, D - L * 0.6 + 0.15], pel: [0.02, 0.58, -0.02], hd: [-0.25, 0, 0] }
      : a.def === 'head_down' ? { pr: [1.05, 0, 0], hd: [0.1, 0, 0], nk: [0.15, 0, 0], pel: [0.02, 0.6, -0.06] } : { pr: [0.6, 0, 0], hd: [-0.3, 0, 0], pel: [0.02, 0.7, -0.04] });
    const shoved = { off: [0, 0, L * 0.18], pel: add(B.pel, [0, -0.08, -0.1]), pr: add(B.pr, [0.22, 0, 0]), sp: B.sp, ch: B.ch, nk: B.nk, hd: B.hd,
      LF: add(B.LF, [0, 0, -0.12]), RF: add(B.RF, [0, 0.02, -0.18]), LFpt: 0, RFpt: 0, LH: add(B.LH, [0.02, -0.12, -0.05]), RH: add(B.RH, [0, -0.1, -0.05]), look: 1 };
    return { parts: [[imp * 0.5, level, 'io'], [imp, pen, 'out'], [0.62, stop2, 'io'], [0.85, shoved, 'io']] };
  }
  return { parts: [[imp * 0.5, level, 'io'], [imp, pen, 'out'], [0.66, stopped, 'io'], [0.86, { __rel: true, off: [0, 0, L * 0.2], pel: add(B.pel, [0, -0.1, -0.05]), pr: add(B.pr, [0.25, 0, 0]), LF: B.LF, RF: B.RF, LFpt: 0, RFpt: 0, LH: B.LH, RH: B.RH, look: 1 }, 'io']] };
}
TECH.double_leg = (B, c, a, E) => shoot(B, c, a, E, false);
TECH.single_leg = (B, c, a, E) => shoot(B, c, a, E, true);

TECH.body_lock_trip = (B, c, a, E) => {
  const D = c.D, ok = a.outcome !== 'stuffed';
  const lock = { LH: [0.18, 1.05, D + 0.12], RH: [-0.18, 1.05, D + 0.12], LHp: [1, -0.3, -0.2], RHp: [-1, -0.3, -0.2], LHn: [-1, 0, -0.3], RHn: [1, 0, -0.3],
    pel: add(B.pel, [0, -0.08, 0.06]), pr: [0.35, 0, 0], sp: [0.15, 0, 0], ch: [0.1, 0, 0], look: 0 };
  const trip = { rr: [0, 0.45, 0], pv: [0, 0, D * 0.5], LF: [0.08, 0.14, D + 0.22], LFp: [1, 0, 0.5], pel: add(B.pel, [0.04, -0.06, 0.12]), pr: [0.5, 0.2, 0.15], LH: [0.18, 0.95, D + 0.15], RH: [-0.18, 0.95, D + 0.15] };
  if (!ok) return { parts: [[0.3, lock, 'io'], [0.5, trip, 'io'], [0.68, { __rel: true, rr: [0, -0.2, 0], LF: B.LF, pel: add(B.pel, [0, -0.06, 0.02]), pr: [0.25, -0.2, 0] }, 'io'], [0.84, { rr: [0, 0, 0], off: [0, 0, -0.06], pel: add(B.pel, [0, -0.06, -0.06]), pr: add(B.pr, [0.12, 0, 0]), LF: add(B.LF, [0, 0, -0.1]), RF: add(B.RF, [0, 0, -0.12]), LH: B.LH, RH: B.RH }, 'out']] };
  const fall = { rr: [0, 0.8, 0], pv: [0, 0, D * 0.5], off: [0, 0, 0.2], pel: [0.05, 0.6, D - 0.35], pr: [0.75, 0.2, 0.1], LF: [0.2, 0.08, D - 0.35], RF: [-0.2, 0.08, -0.3], LFp: [0, -0.5, 1], RFp: [0, -0.5, 1], LH: [0.2, 0.4, D + 0.15], RH: [-0.2, 0.4, D + 0.15] };
  return { parts: [[0.3, lock, 'io'], [0.5, trip, 'in'], [0.75, fall, 'out']], end: E };
};

TECH.hip_throw = (B, c, a, E) => {
  const D = c.D, ok = a.outcome !== 'stuffed';
  const pv = [0, 0, D * 0.4];
  const turnIn = { rr: [0, -1.2, 0], pv, LH: [-0.25, 1.45, 0.2], RH: [0.1, 1.15, 0.35], LHp: [0, 0.3, -1], RHp: [-0.5, -1, 0], pel: add(B.pel, [0, -0.15, 0]), pr: [0.2, -0.5, 0], LF: [0.1, 0.085, 0.15], RF: [-0.1, 0.085, 0.0], look: 0 };
  const loaded = { rr: [0, -1.6, 0], pv, pel: [0.0, 0.75, 0.05], pr: [0.35, -0.2, 0], LH: [-0.2, 1.4, 0.15], RH: [0.15, 1.05, 0.3] };
  if (!ok) return { parts: [[0.3, turnIn, 'io'], [0.55, loaded, 'io'], [0.72, { __rel: true, rr: [0, -0.5, 0], pel: add(B.pel, [0, -0.04, 0]) }, 'io'], [0.86, { rr: [0, -0.1, 0], pv, off: [0, 0, -0.06], pel: add(B.pel, [0, -0.05, -0.06]), LF: add(B.LF, [0, 0, -0.1]), RF: add(B.RF, [0, 0, -0.12]), LH: B.LH, RH: B.RH, look: 1 }, 'out']] };
  const throwP = { rr: [0, -1.75, 0], pv, pel: [0.0, 0.92, 0.0], pr: [1.15, -0.2, 0.0], sp: [0.3, 0, 0], ch: [0.2, 0, 0], LH: [-0.05, 0.85, 0.45], RH: [0.2, 0.75, 0.4], LF: [0.12, 0.085, 0.15], RF: [-0.12, 0.085, -0.05] };
  const follow = { rr: [0, -0.8, 0], pv, pel: [0.0, 0.6, D - 0.3], pr: [0.6, 0, 0], LF: [0.2, 0.08, D - 0.6], RF: [-0.2, 0.08, D - 0.62] };
  return { parts: [[0.3, turnIn, 'io'], [ACTIONS.hip_throw.impact, loaded, 'io'], [0.7, throwP, 'in'], [0.86, follow, 'out']], end: E };
};

TECH.sweep = (B, c, a, E) => {
  // hip-bump / scissor sweep from the bottom, roll through to the top position
  const bump = { pel: [0.05, 0.3, 0.05], pr: [-1.0, 0.3, -0.5], LH: [0.25, 0.08, -0.25], LHp: [1, 0.5, 0], RH: [-0.1, 0.75, 0.35], LF: [0.3, 0.12, 0.2], RF: [-0.25, 0.55, 0.45], look: 0 };
  const roll = { pel: [0.0, 0.45, 0.25], pr: [-0.2, 0.2, -1.2], sp: [0.2, 0, 0], ch: [0.2, 0, 0], LH: [0.3, 0.1, 0.0], RH: [-0.1, 0.6, 0.6], LF: [0.3, 0.1, 0.0], RF: [-0.3, 0.4, 0.5], LFpt: 1, RFpt: 1, look: 0 };
  return { parts: [[0.3, bump, 'io'], [ACTIONS.sweep.impact + 0.1, roll, 'io']], end: E };
};

TECH.stand_up = (B, c, a, E) => {
  // technical stand-up: sit up, post the rear hand, base on the lead foot, lift the hips, swing the leg back, guard up
  const sit = { pel: [0, 0.15, -0.05], pr: [-0.55, -0.2, 0], sp: [0.3, 0.1, 0], ch: [0.2, 0, 0], RH: [-0.32, 0.1, -0.35], RHp: [-0.4, 0.3, 1], RHn: [0, -1, 0], LH: [0.12, 0.95, 0.25],
    LF: [0.2, 0.085, 0.38], LFp: [0.3, 0.5, 1], RF: [-0.12, 0.085, 0.55], RFp: [-0.2, 1, 0.3], LFpt: 0, RFpt: 0, look: 0.8, lkT: [0, 1.2, c.D] };
  const base = { pel: [0.02, 0.42, -0.1], pr: [0.1, -0.5, 0.15], sp: [0.2, 0.1, 0], RH: [-0.3, 0.09, -0.3], LF: [0.2, 0.085, 0.3], RF: [-0.18, 0.2, -0.05], RFp: [-0.3, -1, 0.4], RFpt: 0.6, LH: [0.15, 1.0, 0.3] };
  const swing = { pel: [0.0, 0.62, -0.1], pr: [0.45, -0.45, 0], RH: [-0.25, 0.4, -0.2], RF: [-0.13, 0.11, -0.45], RFo: [-0.6, 0.4, 0], RFpt: 0, LH: [0.15, 1.2, 0.3] };
  const up = { __rel: true, pel: add(E.pel, [0, -0.06, -0.05]), pr: add(E.pr, [0.15, 0, 0]), RH: E.RH, LH: E.LH, RF: E.RF, LF: E.LF };
  return { parts: [[0.22, sit, 'io'], [0.45, base, 'io'], [0.68, swing, 'io'], [0.86, up, 'io']], end: E };
};

// ---- submissions (attacker); squeeze pulses are time-based so they keep moving during long attempts
TECH.guillotine = (B, c, a, E, s) => {
  const t = s.time || 0, sq = 0.5 + 0.5 * Math.sin(t * 5.5);
  if (s.pos === 'clinch' || s.pos === 'stand') {
    const P = { LH: [0.02, 1.18, c.D - 0.02], RH: [-0.06, 1.22, c.D - 0.05], LHp: [0.6, -0.6, -0.5], RHp: [-0.6, 0.6, -0.5], LHn: [0, 1, 0], RHn: [0, -1, 0],
      pel: add(B.pel, [0, -0.04, -0.06]), pr: [-0.2 - 0.05 * sq, -0.1, 0], sp: [-0.15, 0, 0], ch: [-0.15 - 0.06 * sq, 0, 0], LC: [0.1, 0.25], RC: [0.1, 0.25], look: 0.4 };
    return { parts: [[0.12, P, 'out'], [0.9, { __rel: true }, 'lin']] };
  }
  const P = { LH: [0.04, 0.62, 0.3], RH: [-0.06, 0.66, 0.24], LHp: [0.8, -0.4, -0.5], RHp: [-0.8, 0.4, -0.5], LHn: [0, -1, 0], RHn: [0, 1, 0],
    pr: [-1.15 - 0.08 * sq, 0, 0], sp: [0.3 + 0.08 * sq, 0, 0], ch: [0.2, 0, 0], nk: [0.2, 0, 0], LF: [0.05, 0.52, c.D + 0.3], RF: [-0.05, 0.5, c.D + 0.3], look: 0.5 };
  return { parts: [[0.15, P, 'out'], [0.9, { __rel: true }, 'lin']] };
};
TECH.arm_triangle = (B, c, a, E, s) => {
  const t = s.time || 0, sq = 0.5 + 0.5 * Math.sin(t * 5);
  const D = c.D;
  const P = { rr: [0, 0.35, 0], pv: [0, 0, D], pel: [0.05, 0.42, D - 0.15], pr: [1.05 + 0.05 * sq, 0.1, 0.1], sp: [0.25, 0, 0], ch: [0.15, 0, 0], nk: [0.2, 0.3, 0], look: 0,
    LH: [0.13, 0.2, D + 0.62], RH: [-0.1, 0.26, D + 0.55], LHp: [0.8, 0.3, 0], RHp: [-0.8, 0.5, 0], LHn: [-1, 0, 0], RHn: [1, 0, 0], LC: [0.25, -0.1], RC: [0.25, -0.1],
    LF: [0.32, 0.07, D - 0.55], RF: [-0.25, 0.085, D - 0.7], LFpt: 1, RFpt: 0, RFo: [0, 0.9, 0], LFp: [0.4, -0.3, 1], RFp: [-0.2, -0.6, 1] };
  return { parts: [[0.15, P, 'out'], [0.9, { __rel: true }, 'lin']] };
};
TECH.rear_naked_choke = (B, c, a, E, s) => {
  const t = s.time || 0, sq = 0.5 + 0.5 * Math.sin(t * 4.5);
  const D = c.D;
  // on the opponent's back: chest on the upper back, choking arm under the chin, hooks in
  const P = { pel: [0, 0.38, D + 0.0], pr: [1.2 + 0.05 * sq, 0, 0], sp: [0.15, 0, 0], ch: [0.12, 0, 0], nk: [0.25, 0.25, 0], hd: [0.2, 0.3, 0], look: 0,
    RH: [0.14, 0.3, D + 0.72], RHp: [-0.8, -0.6, 0.2], RHn: [-1, 0, 0], LH: [-0.04, 0.52, D + 0.62], LHp: [0.8, 0.5, -0.2], LHn: [0, 0, 1], LC: [0.3, 0], RC: [0.3, 0],
    LF: [0.24, 0.1, D + 0.2], RF: [-0.24, 0.1, D + 0.2], LFp: [1, 0.2, 0], RFp: [-1, 0.2, 0], LFpt: 1, RFpt: 1 };
  return { parts: [[0.15, P, 'out'], [0.9, { __rel: true }, 'lin']] };
};
TECH.kimura = (B, c, a, E, s) => {
  const t = s.time || 0, cr0 = 0.5 + 0.5 * Math.sin(t * 3.2);
  const D = c.D;
  const P = { rr: [0, 0.6, 0], pv: [0, 0, D], pel: [0.0, 0.5, D - 0.25], pr: [0.6, 0.1, 0.0], sp: [0.15, -0.3, 0], ch: [0.1, -0.2 - 0.15 * cr0, 0], look: 0,
    LH: [0.24, 0.42 + 0.1 * cr0, D + 0.3 - 0.06 * cr0], RH: [0.12, 0.48 + 0.1 * cr0, D + 0.18], LHp: [1, -0.6, 0], RHp: [-0.6, -1, 0], LHn: [0, -1, 0], RHn: [0, 1, 0],
    LF: [0.3, 0.07, D - 0.55], RF: [-0.25, 0.07, D - 0.55], LFpt: 1, RFpt: 1, LFp: [0.4, -0.3, 1], RFp: [-0.4, -0.3, 1] };
  return { parts: [[0.15, P, 'out'], [0.9, { __rel: true }, 'lin']] };
};
TECH.armbar = (B, c, a, E, s) => {
  const t = s.time || 0, ex = 0.5 + 0.5 * Math.sin(t * 2.6);
  const D = c.D;
  const P = { rr: [0, 0.9, 0], pv: [0, 0, 0.3], pel: [0, 0.2 + 0.06 * ex, 0.15], pr: [-1.5, 0, 0], sp: [0.1, 0, 0], ch: [0.05, 0, 0], nk: [0.3, 0, 0], look: 0,
    LH: [0.05, 0.45, 0.25], RH: [-0.05, 0.42, 0.27], LHp: [1, 0, -0.2], RHp: [-1, 0, -0.2], LHn: [-1, 0, 0], RHn: [1, 0, 0],
    LF: [0.28, 0.75, 0.55], RF: [-0.25, 0.7, 0.62], LFp: [0, 1, 0.2], RFp: [0, 1, 0.2], LFpt: 1, RFpt: 1 };
  return { parts: [[0.15, P, 'out'], [0.9, { __rel: true }, 'lin']] };
};
TECH.triangle = (B, c, a, E, s) => {
  const t = s.time || 0, sq = 0.5 + 0.5 * Math.sin(t * 4.2);
  const D = c.D;
  const P = { pel: [0, 0.18 + 0.04 * sq, 0.02], pr: [-1.25, 0.15, 0.1], sp: [0.3, 0, 0], ch: [0.25, 0, 0], nk: [0.3, 0, 0], look: 0,
    LF: [-0.22, 0.82, D + 0.18], LFp: [1, 0.8, 0], RF: [0.1, 0.62, D + 0.42], RFp: [-1, 0.5, 0.3], LFpt: 1, RFpt: 1,
    LH: [0.07, 0.75, 0.5 - 0.04 * sq], RH: [-0.07, 0.75, 0.5 - 0.04 * sq], LHp: [1, -0.5, -0.2], RHp: [-1, -0.5, -0.2], LHn: [0, -1, 0], RHn: [0, -1, 0] };
  return { parts: [[0.15, P, 'out'], [0.9, { __rel: true }, 'lin']] };
};

TECH.feint = (B, c) => {
  const P = { LH: add(B.LH, [-0.03, -0.02, 0.17]), LHn: [0, -1, 0], LC: [0.35, 0.15], pel: add(B.pel, [0.02, -0.05, 0.04]), pr: add(B.pr, [0.08, -0.12, 0]), ch: add(B.ch, [0.04, -0.12, 0]),
    LF: add(B.LF, [0, 0.025, 0.06]) };
  return { parts: [[0.4, P, 'snap'], [0.7, { __rel: true, LH: add(B.LH, [0, 0, 0.04]), LF: B.LF }, 'io']] };
};

TECH.taunt = (B, c, a, E, s) => {
  const t = s.time || 0;
  if (c.taunt === 'wide') {
    // arms flung out wide, palms up, chest out, chin up: "come on then!"
    const bob = 0.5 + 0.5 * Math.sin(t * 6);
    const P = { LH: [0.68, 1.42 + 0.04 * bob, 0.12], RH: [-0.68, 1.42 + 0.04 * bob, 0.12], LHp: [0.2, -1, -0.6], RHp: [-0.2, -1, -0.6], LHn: [0, 1, 0.3], RHn: [0, 1, 0.3],
      pr: [-0.1, B.pr[1] * 0.3, 0], sp: [-0.14, 0.0, 0], ch: [-0.2 + 0.04 * bob, 0.0, 0], hd: [-0.25, 0, 0.15 * Math.sin(t * 3)], look: 0.3, lkT: [0, 2.0, c.D], LC: [-0.3, 0.35], RC: [-0.3, 0.35],
      pel: add(B.pel, [0, 0.03 + 0.015 * bob, -0.05]), LF: add(B.LF, [0.03, 0, -0.05]), RF: add(B.RF, [-0.03, 0, 0.08]) };
    return { parts: [[0.18, P, 'out'], [0.82, { __rel: true, LH: [0.72, 1.48, 0.16], RH: [-0.72, 1.48, 0.16], ch: [-0.24, 0, 0] }, 'io']] };
  }
  if (c.taunt === 'showboat') {
    // hands dropped to the waist, head swaying side to side, chin out
    const sw = Math.sin(t * 5.5);
    const P = { LH: [0.24, 1.0, 0.12], RH: [-0.24, 1.0, 0.06], LHp: [0.3, 0, -1], RHp: [-0.3, 0, -1], LHn: [-0.5, 0, 0.5], RHn: [0.5, 0, 0.5],
      pel: add(B.pel, [0.06 * sw, 0.02, 0]), ch: add(B.ch, [-0.08, 0.15 * sw, -0.18 * sw]), sp: add(B.sp, [-0.05, 0, -0.1 * sw]), hd: [-0.12, 0.25 * sw, 0.2 * sw], look: 0.6,
      LF: add(B.LF, [0, 0.04 * Math.max(0, sw), 0]), RF: add(B.RF, [0, 0.04 * Math.max(0, -sw), 0]) };
    return { parts: [[0.15, P, 'out'], [0.85, { __rel: true }, 'lin']] };
  }
  // beckon: lead glove extended palm-up, curling back toward the chest twice; rear hand low
  const bk = 0.5 + 0.5 * Math.sin(t * 9);
  const P = { LH: [0.12, 1.34 + 0.06 * bk, 0.5 - 0.18 * bk], LHp: [0.5, -1, -0.3], LHn: [0, 1, -0.3], RH: [-0.22, 1.08, 0.08], RHp: [-0.6, -1, 0], RHn: [0.5, 0, 0.5],
    pr: add(B.pr, [-0.08, 0.15, 0]), ch: add(B.ch, [-0.1, 0.05, 0]), hd: [-0.12, 0, 0.2 * Math.sin(t * 2.5)], look: 0.8, LC: [0.4, 0.2], pel: add(B.pel, [0, 0.03, -0.03]) };
  return { parts: [[0.18, P, 'out'], [0.82, { __rel: true }, 'lin']] };
};

// ------------------------------------------------------------------ reacts (defender)
// kinds are in absolute robot directions; head_left = the head snaps to the robot's own left (+X)
function reactParts(kind, B, c, s, str) {
  const k = str;
  const t = s.time || 0;
  switch (kind) {
    case 'head_left': case 'head_right': {
      const sg = kind === 'head_left' ? 1 : -1;
      const hit = { hd: add(B.hd, [-0.12 * k, sg * 0.95 * k, -sg * 0.42 * k]), nk: add(B.nk, [-0.06 * k, sg * 0.45 * k, -sg * 0.22 * k]), ch: add(B.ch, [-0.08 * k, sg * 0.3 * k, -sg * 0.14 * k]),
        sp: add(B.sp, [-0.04 * k, sg * 0.1 * k, -sg * 0.08 * k]), pel: add(B.pel, [sg * 0.07 * k, -0.04 * k, -0.05 * k]), pr: add(B.pr, [0, sg * 0.14 * k, -sg * 0.06 * k]), look: 0,
        LH: add(B.LH, [sg * 0.08 * k, -0.08 * k, -0.04]), RH: add(B.RH, [sg * 0.08 * k, -0.06 * k, -0.02]) };
      const reb = { hd: add(B.hd, [0, -sg * 0.12 * k, sg * 0.08 * k]), nk: B.nk, ch: add(B.ch, [0, -sg * 0.05 * k, 0]), look: 0.6, pel: add(B.pel, [sg * 0.02 * k, -0.02 * k, -0.03 * k]) };
      return [[0.14, hit, 'snap'], [0.5, reb, 'io']];
    }
    case 'head_back': {
      // R7: the head-back shove is RELATIVE to the current rig offset (it used to be absolute: on a fighter caught mid-shot
      // or mid-lunge, off ~0.7 m, the react yanked the whole body back to the root in one frame)
      const O = B.off || [0, 0, 0];
      const hit = { hd: add(B.hd, [-0.7 * k, 0.08, 0.08]), nk: add(B.nk, [-0.3 * k, 0, 0]), ch: add(B.ch, [-0.18 * k, 0, 0]), sp: add(B.sp, [-0.14 * k, 0, 0]),
        off: add(O, [0, 0, -0.07 * k]), pel: add(B.pel, [0, -0.02 * k, -0.04 * k]), look: 0, LH: add(B.LH, [0.03, 0.02, -0.06 * k]), RH: add(B.RH, [-0.03, 0.02, -0.04 * k]),
        LF: add(B.LF, [0, 0.02 * k, -0.05 * k]) };
      return [[0.14, hit, 'snap'], [0.55, { hd: add(B.hd, [0.08 * k, 0, 0]), off: add(O, [0, 0, -0.06 * k]), look: 0.5, LF: add(B.LF, [0, 0, -0.07 * k]), RF: add(B.RF, [0, 0, -0.03 * k]) }, 'io']];
    }
    case 'head_up': {
      const hit = { hd: add(B.hd, [-0.8 * k, 0, 0]), nk: add(B.nk, [-0.35 * k, 0, 0]), ch: add(B.ch, [-0.22 * k, 0, 0]), sp: add(B.sp, [-0.12 * k, 0, 0]), pel: add(B.pel, [0, 0.03 * k, -0.05 * k]),
        RF: add(B.RF, [0, 0.03 * k, 0]), LF: add(B.LF, [0, 0.04 * k, 0]), look: 0, LH: add(B.LH, [0.05, 0.04, -0.08]), RH: add(B.RH, [-0.05, 0.04, -0.06]) };
      return [[0.15, hit, 'snap'], [0.55, { hd: add(B.hd, [0.1, 0, 0]), pel: add(B.pel, [0, -0.04 * k, -0.04 * k]), look: 0.5 }, 'io']];
    }
    case 'body': {
      const hit = { sp: add(B.sp, [0.45 * k, 0.1 * k, 0]), ch: add(B.ch, [0.22 * k, 0, 0]), pr: add(B.pr, [0.18 * k, -0.12 * k, 0.06 * k]), pel: add(B.pel, [0, -0.09 * k, -0.08 * k]),
        hd: add(B.hd, [0.15 * k, 0, 0]), LH: [0.1, 1.2, 0.22], RH: [-0.08, 1.22, 0.18], LHp: [0.2, -1, 0.2], RHp: [-0.2, -1, 0.2], look: 0.3, RC: [0.2, -0.1], LC: [0.2, -0.1],
        LF: add(B.LF, [0, 0, -0.04 * k]) };
      return [[0.18, hit, 'snap'], [0.6, { __rel: true, sp: add(B.sp, [0.25 * k, 0, 0]), pel: add(B.pel, [0, -0.05 * k, -0.05 * k]), look: 0.7 }, 'io']];
    }
    case 'leg': {
      const hit = { LF: [B.LF[0] - 0.03, 0.15 * k + 0.085, B.LF[2] - 0.06], LFp: [0.5, 0, 1], pel: add(B.pel, [0.05 * k, -0.1 * k, -0.02]), pr: add(B.pr, [0.05, 0.12 * k, -0.15 * k]),
        ch: add(B.ch, [0, 0, 0.1 * k]), LH: add(B.LH, [0.1 * k, -0.08 * k, 0]), RH: add(B.RH, [-0.08 * k, -0.05 * k, 0]), look: 0.6 };
      return [[0.16, hit, 'snap'], [0.55, { pel: add(B.pel, [0.02 * k, -0.06 * k, 0]), LF: add(B.LF, [0, 0.03 * k, -0.03]), look: 0.9 }, 'io']];
    }
    case 'block_high': {
      const P = { LH: [0.08, 1.7, 0.2], RH: [-0.08, 1.69, 0.18], LHp: [0.2, -0.4, 1], RHp: [-0.2, -0.4, 1], LHn: [0, 0, -1], RHn: [0, 0, -1], LC: [0.3, 0.25], RC: [0.3, 0.25],
        hd: add(B.hd, [0.2, 0, 0]), ch: add(B.ch, [0.08, 0, 0]), pel: add(B.pel, [0, -0.04 * k, -0.04 * k]), look: 0.5 };
      return [[0.1, P, 'snap'], [0.25, { __rel: true, pel: add(B.pel, [0, -0.05 * k, -0.06 * k]), hd: add(B.hd, [0.28, 0, 0]) }, 'snap'], [0.7, { __rel: true }, 'io']];
    }
    case 'block_low': {
      const P = { LH: [0.07, 1.42, 0.17], RH: [-0.06, 1.42, 0.15], LHp: [0.1, -1, 0.3], RHp: [-0.1, -1, 0.3], LHn: [-0.6, 0, -0.6], RHn: [0.6, 0, -0.6], LC: [0.15, -0.05], RC: [0.15, -0.05],
        sp: add(B.sp, [0.2, 0, 0]), pr: add(B.pr, [0.05, -0.18, 0]), pel: add(B.pel, [0, -0.05, -0.03]), look: 0.8 };
      return [[0.1, P, 'snap'], [0.3, { __rel: true, sp: add(B.sp, [0.28 * k, 0, 0]) }, 'snap'], [0.7, { __rel: true }, 'io']];
    }
    case 'check': {
      const P = { LF: [0.2, 0.5, 0.28], LFp: [1, 0.25, 1], LFo: [0.5, -0.5, 0], pel: add(B.pel, [-0.04, 0.02, -0.02]), pr: add(B.pr, [-0.05, -0.15, 0]),
        LH: add(B.LH, [0, 0.05, 0]), RH: add(B.RH, [0, 0.05, 0]), RF: [B.RF[0] + 0.02, 0.1, B.RF[2]], RFo: [-0.7, 0.35, 0] };
      return [[0.15, P, 'out'], [0.6, { __rel: true }, 'lin'], [0.88, { __rel: true, LF: add(B.LF, [0, 0.05, 0]) }, 'io']];
    }
    case 'slip': {
      const P = { ch: add(B.ch, [0.06, 0.1, 0.28 * k]), sp: add(B.sp, [0.08, 0, 0.12 * k]), pel: add(B.pel, [-0.06 * k, -0.06, 0]), hd: add(B.hd, [0, 0, 0.1]), look: 0.9,
        LH: add(B.LH, [-0.02, -0.03, 0]), RH: add(B.RH, [-0.04, -0.03, 0]) };
      return [[0.3, P, 'out'], [0.62, { __rel: true }, 'lin']];
    }
    case 'roll': {
      const a1 = { ch: add(B.ch, [0.15, 0, -0.25]), sp: add(B.sp, [0.18, 0, -0.1]), pel: add(B.pel, [0.06, -0.1, 0]), look: 0.8 };
      const a2 = { ch: add(B.ch, [0.28, 0, 0]), sp: add(B.sp, [0.25, 0, 0]), pel: add(B.pel, [0, -0.18, 0]), LH: add(B.LH, [0, -0.06, 0]), RH: add(B.RH, [0, -0.06, 0]), look: 0.8 };
      const a3 = { ch: add(B.ch, [0.12, 0, 0.22]), sp: add(B.sp, [0.12, 0, 0.1]), pel: add(B.pel, [-0.06, -0.08, 0]), look: 0.9 };
      return [[0.22, a1, 'io'], [0.45, a2, 'lin'], [0.7, a3, 'io']];
    }
    case 'td_defend': {
      // R8: the defence of a stuffed takedown, matched to how the shooter is stopped (see shoot()). The partner is at +Z
      // (c.D); the shooter's head arrives at about hip height ~0.3 m in front. Hands land on his shoulders / head / back.
      const D = c.D, df = s.react && s.react.def;
      if (df === 'sprawl') {
        // hips shoot back and down onto his back, legs kicked back on the toes, hands on his shoulder blades
        const spr = { pel: [0.02, 0.57, -0.32], pr: [1.0, 0.0, 0], sp: [0.25, 0, 0], ch: [0.12, 0, 0], nk: [-0.25, 0, 0], hd: [-0.2, 0, 0], look: 0,
          LF: [0.17, 0.09, -0.72], RF: [-0.17, 0.09, -0.8], LFpt: 0.9, RFpt: 0.9, LFp: [0.2, -1, 0.3], RFp: [-0.2, -1, 0.3],
          LH: [0.17, 0.62, Math.min(0.42, D * 0.45)], RH: [-0.17, 0.63, Math.min(0.4, D * 0.43)], LHp: [0.8, 0.2, -0.6], RHp: [-0.8, 0.2, -0.6], LHn: [0, -1, 0.2], RHn: [0, -1, 0.2] };
        const heavy = { __rel: true, pel: [0.02, 0.53, -0.36], hd: [-0.1, 0, 0] };
        const up = { pel: add(B.pel, [0, -0.12, -0.14]), pr: add(B.pr, [0.3, 0, 0]), sp: B.sp, ch: B.ch, nk: B.nk, hd: B.hd, LF: add(B.LF, [0, 0, -0.25]), RF: add(B.RF, [0, 0, -0.3]), LFpt: 0, RFpt: 0,
          LH: add(B.LH, [0, -0.05, 0.08]), RH: add(B.RH, [0, -0.05, 0.08]), look: 0.8 };
        return [[0.27, spr, 'io'], [0.55, heavy, 'io'], [0.82, up, 'io']];
      }
      if (df === 'limp_leg') {
        // weight back, the caught lead leg goes long and is ripped back out of his hands; hands push his head away
        const wt = { pel: add(B.pel, [-0.03, -0.08, -0.14]), pr: add(B.pr, [0.4, 0, 0]), LF: [0.13, 0.2, 0.18], LFp: [0.2, -0.3, 1], RF: add(B.RF, [0, 0, -0.05]),
          LH: [0.06, 0.95, 0.36], RH: [-0.12, 1.0, 0.3], LHp: [0.8, -0.5, -0.3], RHp: [-0.8, -0.5, -0.3], LHn: [0, -0.6, 0.8], RHn: [0, -0.6, 0.8], look: 0 };
        const rip = { __rel: true, LF: [0.14, 0.26, -0.5], LFpt: 0.6, pel: add(B.pel, [-0.02, -0.06, -0.2]), LH: [0.06, 0.9, 0.46], RH: [-0.12, 0.95, 0.42] };
        const plant = { __rel: true, LF: add(B.LF, [0, 0, -0.35]), LFpt: 0, pr: add(B.pr, [0.15, 0, 0]), LH: B.LH, RH: B.RH, look: 0.8 };
        return [[0.24, wt, 'io'], [0.48, rip, 'io'], [0.76, plant, 'io']];
      }
      if (df === 'whizzer') {
        // overhook on his arm, hips turned away and weight dropped on him, then turn out and step off
        const wz = { pel: add(B.pel, [0.06, -0.1, -0.08]), pr: add(B.pr, [0.25, 0.55, 0.1]), sp: add(B.sp, [0.1, 0.2, 0]), LH: [-0.06, 1.12, 0.36], RH: [-0.18, 1.3, 0.38],
          LHp: [0, 1, -0.3], RHp: [-0.8, -0.4, -0.3], LHn: [0, -1, 0], RHn: [0, 0, -1], look: 0 };
        const turn = { __rel: true, pr: add(B.pr, [0.3, 0.85, 0.12]), pel: add(B.pel, [0.1, -0.12, -0.12]), LH: [-0.1, 1.05, 0.3] };
        const off = { pel: add(B.pel, [0, -0.06, -0.12]), pr: add(B.pr, [0.1, 0.15, 0]), LF: add(B.LF, [0, 0, -0.2]), RF: add(B.RF, [0, 0, -0.25]), LH: B.LH, RH: B.RH, look: 0.8 };
        return [[0.22, wz, 'io'], [0.5, turn, 'io'], [0.78, off, 'io']];
      }
      if (df === 'head_down') {
        // hand-fight: both hands on the back of his head, hips back, push it down to the mat, then let go and step back
        const hd = { pel: add(B.pel, [0, -0.12, -0.18]), pr: add(B.pr, [0.45, 0, 0]), LH: [0.07, 0.95, 0.4], RH: [-0.07, 0.97, 0.38], LHp: [0.8, 0.3, -0.5], RHp: [-0.8, 0.3, -0.5],
          LHn: [0, -1, 0.2], RHn: [0, -1, 0.2], RF: add(B.RF, [0, 0, -0.2]), look: 0 };
        const dn = { __rel: true, LH: [0.07, 0.72, 0.44], RH: [-0.07, 0.74, 0.42], pr: add(B.pr, [0.6, 0, 0]) };
        const back = { pel: add(B.pel, [0, -0.06, -0.12]), pr: add(B.pr, [0.15, 0, 0]), LF: add(B.LF, [0, 0, -0.2]), RF: add(B.RF, [0, 0, -0.25]), LH: B.LH, RH: B.RH, look: 0.8 };
        return [[0.2, hd, 'io'], [0.48, dn, 'io'], [0.76, back, 'io']];
      }
      // frame_off: forearms / palms on his shoulders, hips back, arms drive him away, step back to stance
      const fr = { pel: add(B.pel, [0, -0.08, -0.1]), pr: add(B.pr, [0.3, 0, 0]), LH: [0.18, 1.02, Math.min(0.5, D * 0.5)], RH: [-0.18, 1.0, Math.min(0.48, D * 0.48)],
        LHp: [0.8, -0.6, 0], RHp: [-0.8, -0.6, 0], LHn: [0, 0, 1], RHn: [0, 0, 1], RF: add(B.RF, [0, 0, -0.1]), look: 0 };
      const shove = { __rel: true, LH: [0.2, 1.08, Math.min(0.72, D * 0.7)], RH: [-0.2, 1.06, Math.min(0.7, D * 0.68)], pr: add(B.pr, [0.15, 0, 0]), pel: add(B.pel, [0, -0.06, -0.04]) };
      const step = { pel: add(B.pel, [0, -0.04, -0.1]), pr: B.pr, LF: add(B.LF, [0, 0, -0.15]), RF: add(B.RF, [0, 0, -0.22]), LH: B.LH, RH: B.RH, look: 0.8 };
      return [[0.24, fr, 'io'], [0.5, shove, 'io'], [0.8, step, 'io']];
    }
    default: return null;
  }
}

// procedural falls ---------------------------------------------------
function fallParts(kind, B, E, c, s, str) {
  if (kind === 'knockdown') {
    const stag = { hd: add(B.hd, [-0.35, 0.4, -0.25]), nk: add(B.nk, [-0.15, 0.2, 0]), look: 0, pel: add(B.pel, [0.05, -0.08, -0.06]), LH: add(B.LH, [0.08, -0.2, -0.05]), RH: add(B.RH, [-0.05, -0.25, -0.02]) };
    const buckle = { pel: [0.06, 0.55, -0.12], pr: [0.25, -0.2, 0.25], sp: [0.15, 0, 0.1], ch: [0.1, 0, 0], hd: [0.2, 0.3, -0.2], look: 0,
      LF: [B.LF[0], 0.085, B.LF[2] - 0.05], RF: [B.RF[0], 0.1, B.RF[2] + 0.08], LFp: [0.4, 0, 1], RFp: [-0.2, 0, 1], LH: [0.25, 0.75, 0.15], RH: [-0.3, 0.6, -0.05] };
    const seat = { pel: [0.03, 0.17, -0.15], pr: [-0.75, -0.2, 0.15], sp: [0.15, 0, 0.05], ch: [0.08, 0, 0], hd: [-0.25, 0.25, 0.1], nk: [-0.1, 0, 0], look: 0,
      LF: [0.2, 0.09, 0.4], RF: [-0.12, 0.1, 0.55], LH: [0.32, 0.12, -0.32], RH: [-0.32, 0.1, -0.38], LHp: [0.3, 0.5, 1], RHp: [-0.3, 0.5, 1] };
    return [[0.12, stag, 'snap'], [0.42, buckle, 'in'], [0.66, seat, 'in'], [0.78, { __rel: true, pel: add(seat.pel, [0, 0.03, 0]), hd: [-0.05, 0.1, 0.05] }, 'out']];
  }
  if (kind === 'ko_fall') {
    // stiff plank fall backward, pivoting at the heels; arms rise stiffly, then everything goes limp
    const parts = [];
    const heelZ = -0.05;
    const N = 6;
    for (let i = 1; i <= N; i++) {
      const f = i / N, th = -(PI / 2 - 0.08) * f * f;      // gravity: accelerate
      const P = { pv: [0, 0.0, heelZ], rr: [th, 0.1 * f, 0.08 * f], pel: [0, 0.98 * c.lk, -0.02], pr: [0.0, -0.2, 0], sp: [0, 0, 0], ch: [0, 0, 0], nk: [-0.05, 0.1, 0], hd: [-0.1 * f, 0.25 * f, 0.1], look: 0,
        LF: [0.12, 0.085, 0.02], RF: [-0.12, 0.085, -0.02], LFp: [0.2, 0, 1], RFp: [-0.2, 0, 1], LFo: [0, -th * 0.3, 0], RFo: [0, -th * 0.3, 0],
        LH: [0.28, 1.15 + 0.4 * f, 0.15 + 0.15 * f], RH: [-0.28, 1.12 + 0.45 * f, 0.12 + 0.15 * f], LHp: [0.5, -1, 0], RHp: [-0.5, -1, 0] };
      parts.push([0.05 + 0.6 * f, P, i === N ? 'in' : 'lin']);
    }
    const bounce = over(E, { pel: add(E.pel, [0, 0.07, 0]), pr: add(E.pr, [0.05, 0, 0]), LH: add(E.LH, [0, 0.15, 0.1]), RH: add(E.RH, [0, 0.12, 0.08]), LF: add(E.LF, [0, 0.05, 0]) });
    parts.push([0.75, bounce, 'out']);
    return parts;
  }
  if (kind === 'taken_down') {
    // R8b: a shallower fold + lean-back (the 1.05 rad pitch swing in ~0.15 s whipped the head 0.2 m down and back up)
    const bent = { pel: add(B.pel, [0, -0.06, -0.1]), pr: [0.32, -0.1, 0], sp: [0.25, 0, 0], LH: [0.2, 1.05, 0.35], RH: [-0.2, 1.05, 0.35], LHp: [1, 0, 0], RHp: [-1, 0, 0], look: 0, LF: add(B.LF, [0, 0, -0.1]), RF: add(B.RF, [0, 0, -0.12]) };
    const lifted = { pel: [0, 0.75, -0.25], pr: [-0.4, 0, 0.1], sp: [0.1, 0, 0], ch: [0.15, 0, 0], hd: [0.35, 0, 0], LF: [0.15, 0.35, 0.3], RF: [-0.1, 0.25, 0.25], LFpt: 0.5, RFpt: 0.5, LH: [0.3, 1.0, 0.05], RH: [-0.32, 1.1, 0.0], look: 0 };
    const slam = { pel: [0, 0.16, -0.1], pr: [-1.45, 0, 0], sp: [0.15, 0, 0], ch: [0.2, 0, 0], hd: [0.4, 0, 0], nk: [0.2, 0, 0], LF: [0.2, 0.45, 0.4], RF: [-0.2, 0.4, 0.42], LH: [0.45, 0.1, -0.3], RH: [-0.45, 0.1, -0.3], LHp: [0.5, 1, 0], RHp: [-0.5, 1, 0], look: 0 };
    return [[0.24, bent, 'io'], [0.5, lifted, 'io'], [0.82, slam, 'in']];
  }
  if (kind === 'swept') {
    const tip = { pel: add(B.pel, [-0.12, -0.05, -0.05]), pr: [0.2, 0, 0.8], LH: [0.45, 0.2, 0.1], RH: [-0.2, 0.7, 0.3], look: 0 };
    const side = { pel: [-0.15, 0.25, -0.1], pr: [-0.6, 0, 1.3], sp: [0.2, 0, 0], LF: [0.1, 0.35, 0.35], RF: [-0.2, 0.2, 0.35], LH: [0.3, 0.3, -0.2], RH: [-0.3, 0.12, -0.1], look: 0 };
    return [[0.3, tip, 'io'], [0.6, side, 'io']];
  }
  return null;
}

function subbedOverlay(P, s, c, tapU) {
  const t = s.time || 0, st = Math.sin(t * 7.3 + c.seed), st2 = Math.sin(t * 5.1 + 1 + c.seed);
  const pos = s.pos || 'ground_bottom';
  const o = clonePose(P);
  if (pos === 'ground_bottom' || pos === 'ground_back' || pos === 'down' || pos === 'ko') {
    const back = pos === 'ground_back';
    // hands fight the choking arm at the neck, legs kick / hips bridge
    o.LH = back ? [0.12, 0.25 + 0.04 * st, -0.68] : [0.1, 0.45 + 0.05 * st, -0.32];
    o.RH = back ? [-0.12, 0.25 + 0.04 * st2, -0.68] : [-0.12, 0.45 + 0.05 * st2, -0.3];
    o.LHp = [1, back ? -1 : 0.6, 0]; o.RHp = [-1, back ? -1 : 0.6, 0];
    o.pel = add(o.pel, [0.02 * st2, back ? 0.02 * st : 0.06 * Math.max(0, st), 0]);
    o.LF = add(o.LF, [0.04 * st, 0.05 * st2, 0.06 * st]); o.RF = add(o.RF, [0.04 * st2, 0.05 * st, 0.06 * st2]);
    o.hd = add(o.hd, [0.1 * st, 0.15 * st2, 0]); o.look = 0;
  } else if (pos === 'ground_top') {
    o.LH = add(o.LH, [0.03 * st, 0.08 + 0.04 * st2, -0.05]); o.RH = [-0.12, 0.45 + 0.05 * st, c.D + 0.15];
    o.pr = add(o.pr, [0.3, 0.1 * st, 0]); o.hd = add(o.hd, [0.3, 0.2 * st2, 0]); o.look = 0;
  } else {
    // standing (guillotine in the clinch): bent over, hands at the partner's arm/hips
    o.pr = add(o.pr, [0.75, 0, 0.05 * st]); o.sp = add(o.sp, [0.3, 0, 0]); o.ch = add(o.ch, [0.15, 0, 0]);
    o.pel = add(o.pel, [0.03 * st, -0.15, -0.12]);
    o.LH = [0.12, 1.1 + 0.04 * st, 0.35]; o.RH = [-0.12, 1.12 + 0.04 * st2, 0.32]; o.look = 0;
  }
  if (tapU != null) {
    // three quick taps with the free (lead) hand on the partner / mat
    const tap = Math.max(0, Math.sin(clamp(tapU) * PI * 6));
    if (pos === 'ground_bottom' || pos === 'ground_back' || pos === 'down') {
      o.LH = pos === 'ground_back' ? [0.4, 0.07 + 0.16 * tap, -0.35] : [0.48, 0.07 + 0.18 * tap, -0.05];
      o.LHp = [0, 1, -0.5]; o.LHn = [0, -1, 0];
    } else {
      o.LH = [0.12, 1.15 + 0.1 * tap, 0.4 - 0.05 * tap]; o.LHn = [0, 0, 1];
    }
  }
  return o;
}

// ------------------------------------------------------------------ v2 moves (robot-moves.js)
const DEF = (tech) => ACTIONS[tech] || XACT[tech] || null;
const MV = installMoves(TECH, {
  ACTIONS, DEF, PI, TAU, clamp, lerp, sm, add, mul, lv, nz, frac, strikeGeom, punchStraight, roundhouse, neutral, standBase, styleParams,
  groundTopGuard: groundTopBase, groundBottomGuard: groundBottomBase, groundBackBase,
});
const FL = installFlow(TECH, { clamp, sm, add, lv, PI, nz, track });
// ground transitions: the start pose uses gposFrom, the end pose gposTo (playback provides both while they run)
const GTRANS = new Set(['pass_guard', 'take_back', 'bridge_escape']);

// ------------------------------------------------------------------ main entry
const TRANS_REACT = { knockdown: 'down', ko_fall: 'ko', taken_down: 'ground_bottom', swept: 'ground_bottom' };
const GRAPPLE_END = { double_leg: 'ground_top', single_leg: 'ground_top', body_lock_trip: 'ground_top', hip_throw: 'ground_top', sweep: 'ground_top', stand_up: 'stand', clinch_entry: 'clinch',
  pounce: 'ground_top', top_rise: 'stand', sit: 'corner', rise: 'stand' };
const LIGHT_GROUND = new Set(['head_left', 'head_right', 'head_back', 'head_up', 'body']);

export function computePose(s, ctx) {
  // shadowboxing = standing + a synthetic action from time (thrown at air), feet planted, no partner
  if (s.pos === 'shadowbox') {
    const sh = s.action ? null : MV.shadowAt((s.time || 0) + (ctx.seed || 0));
    const tech = sh && !sh.tech.startsWith('__') ? sh.tech : null;
    const r = sh && !tech ? { kind: sh.tech === '__slip' ? 'slip' : 'roll', u: sh.u, strength: 0.8 } : s.react;
    s = Object.assign({}, s, { pos: 'stand', move: null, guard: 0.9, partnerDist: tech ? ACTIONS[tech].range + 0.12 : 1.3, react: r,
      action: s.action || (tech ? { tech, u: sh.u, target: ACTIONS[tech].target ? ACTIONS[tech].target[0] : 'head', outcome: 'missed' } : null) });
  }
  const south = s.stance === 'southpaw';
  const pos = s.pos || 'stand';
  const a = s.action && DEF(s.action.tech) ? s.action : null;
  const r = s.react && s.react.kind ? s.react : null;
  const c = Object.assign({}, ctx);
  const defRange = a && DEF(a.tech).range ? DEF(a.tech).range : (pos === 'clinch' ? 0.55 : pos.startsWith('ground') ? 0.55 : 1.15);
  c.D = (s.partnerDist != null && isFinite(s.partnerDist) ? s.partnerDist : defRange) / c.S;

  let P;
  if (a) {
    const def = DEF(a.tech);
    let startPos = def.pos.includes(pos) ? pos : def.pos[0];
    if (a.tech === 'stand_up' && pos === 'down') startPos = 'down';
    if (a.tech === 'stand_up' && (pos === 'stand' || pos === 'stunned')) startPos = 'ground_bottom';
    let B, E;
    const ok = a.outcome !== 'stuffed' && a.outcome !== 'missed' && a.outcome !== 'escaped' && a.outcome !== 'failed';
    if (GTRANS.has(a.tech)) {
      const gFrom = s.gposFrom || s.gpos || (startPos === 'ground_back' ? 'back' : 'guard');
      let gTo = s.gposTo || s.gpos || gFrom;
      if (gTo === gFrom && ok && !s.gposTo) gTo = a.tech === 'take_back' ? 'back' : a.tech === 'pass_guard' ? MV.NEXT[gFrom] : gFrom;
      B = baseFor(startPos, Object.assign({}, s, { gpos: gFrom }), c);
      // a bridge that reverses ends on top (playback flips pos at the reversal)
      let endPos = startPos;
      if (a.tech === 'bridge_escape' && (pos === 'ground_top' || a.outcome === 'reversal')) endPos = 'ground_top';
      if (a.tech === 'bridge_escape' && startPos === 'ground_back' && gTo !== 'back') endPos = 'ground_bottom';
      if (a.tech === 'bridge_escape' && startPos === 'ground_bottom' && gTo === 'back') endPos = 'ground_back';
      if (a.tech === 'take_back' && startPos === 'ground_top') endPos = 'ground_top';
      E = baseFor(endPos, Object.assign({}, s, { gpos: endPos === 'ground_top' && a.tech === 'bridge_escape' ? (s.gposTo || 'guard') : gTo }), c);
    } else {
      B = baseFor(startPos, s, c);
      // R7: still-stance feet for strike geometry (see roundhouse); the keys keep the gait's planted feet
      if (def.kind === 'strike' && (startPos === 'stand' || startPos === 'stunned') && s.move && s.move.speed > 0.02) {
        const B0 = baseFor(startPos, Object.assign({}, s, { move: { fwd: 0, side: 0, speed: 0, phase: s.move.phase } }), c);
        B.__st = { LF: B0.LF, RF: B0.RF };
      }
      E = B;
      const endName = GRAPPLE_END[a.tech];
      if (endName && (ok || a.tech === 'stand_up' || a.tech === 'pounce' || a.tech === 'top_rise')) {
        if (endName === startPos) E = B;
        else if (a.tech === 'pounce') E = baseFor('ground_top', Object.assign({}, s, { gpos: a.outcome || 'guard', gnp: 0 }), c);
        else E = baseFor(endName, Object.assign({}, s, { gnp: 0, cover: 0 }), c);
      }
    }
    const fn = TECH[a.tech];
    if (fn) {
      const res = fn(B, c, a, E, s);
      const parts = res.parts.slice();
      let end = res.end || B;
      // spins end on a full turn (-2pi == 0) so the yaw never unwinds
      if (res.spin) end = over(end, { rr: [end.rr[0], res.spin.to, end.rr[2]] });
      if (res.spinX) end = over(end, { rr: [res.spinX, end.rr[1], end.rr[2]] });
      P = track(B, end, parts, clamp(a.u));
      if (res.rrAt) P.rr = [res.rrAt(clamp(a.u)), P.rr[1], P.rr[2]];   // an analytic rig rotation (somersault kick)
      if (res.rrYAt) P.rr = [P.rr[0], res.rrYAt(clamp(a.u)), P.rr[2]];  // an analytic spin (tornado kick, R7)
    } else P = B;
  } else {
    P = baseFor(pos, s, c);
  }

  const g0 = P.__g;
  if (r) {
    const k = clamp(r.strength ?? 0.7, 0.15, 1);
    let kind = r.kind;
    if (south && (kind === 'head_left' || kind === 'head_right')) kind = kind === 'head_left' ? 'head_right' : 'head_left';
    const u = clamp(r.u);
    if (TRANS_REACT[kind]) {
      let startPos = kind === 'swept' ? 'ground_top' : (pos === 'clinch' ? 'clinch' : 'stand');
      if (kind === 'ko_fall' && (pos === 'ground_bottom' || pos === 'ground_back')) startPos = pos;
      const B = a ? P : baseFor(startPos, s, c);
      const E = baseFor(TRANS_REACT[kind], s, c);
      if (kind === 'ko_fall' && startPos !== 'stand' && startPos !== 'clinch') {
        P = track(B, E, [[0.25, over(B, { hd: add(B.hd, [-0.5, 0.6, 0]), look: 0 }), 'snap']], u);
      } else {
        P = track(B, E, fallParts(kind, B, E, c, s, k), u);
      }
    } else if (kind === 'subbed' || kind === 'tap') {
      P = subbedOverlay(P, s, c, kind === 'tap' ? u : null);
    } else if (kind === 'clinch_off' || kind === 'base' || kind === 'pounced') {
      const R = FL.flowReact(kind, P, s, c, k, baseFor);
      if (R) P = R;
    } else if ((pos === 'ground_bottom' || pos === 'ground_back') && LIGHT_GROUND.has(kind)) {
      P = track(P, P, FL.groundReact(kind, P, s, k), u);
    } else {
      const parts = reactParts(kind, P, c, s, k);
      if (parts) {
        const R = track(P, P, parts, u);
        // overlapping action: the head lags the body by a few hundredths
        const lagU = clamp(u - 0.05);
        const RL = track(P, P, parts, lagU);
        R.hd = lv(R.hd, RL.hd, 0.5); R.nk = lv(R.nk, RL.nk, 0.3);
        P = R;
      }
    }
  }
  // footwork meta for the world-space planter in robot.js (only while the plain gait drives the feet)
  let meta = null;
  // light reacts (head snaps, blocks, slips, body shots) keep the feet planted: only the upper body reacts
  const LIGHT = r && !TRANS_REACT[r.kind] && r.kind !== 'td_defend' && r.kind !== 'subbed' && r.kind !== 'tap' && r.kind !== 'clinch_off' && r.kind !== 'pounced' && Math.abs(P.rr[0]) < 1e-6 && Math.abs(P.rr[1]) < 1e-6;
  if (!a && (!r || LIGHT) && g0 && g0.on) meta = south ? { on: 1, L: g0.R, R: g0.L } : g0;
  const out = south ? mirrorPose(P) : P;
  out.__g = meta;
  return out;
}

// crossfade helper for robot.js: channel-wise lerp of two full poses
export function blendPose(A, B, t) {
  if (t >= 1) return B;
  const o = clonePose(B);
  for (const k of VEC) o[k] = lv(A[k], B[k], t);
  for (const k of V2) o[k] = [lerp(A[k][0], B[k][0], t), lerp(A[k][1], B[k][1], t)];
  for (const k of SCL) o[k] = lerp(A[k], B[k], t);
  o.__g = B.__g || null;   // the planter still holds stance feet through a blend (it checks rr itself)
  return o;
}
export { clonePose };

export const TECH_LIST = Object.keys(TECH);
export const REACT_LIST = ['head_left', 'head_right', 'head_back', 'head_up', 'body', 'leg', 'block_high', 'block_low', 'check', 'slip', 'roll', 'knockdown', 'taken_down', 'swept', 'subbed', 'tap', 'ko_fall', 'clinch_off', 'base', 'pounced', 'td_defend'];
export { XACT };
export const STYLE_NAMES = Object.keys(STYLES);
export function styleParams(style) { return STYLES[style] || STYLES.default; }

// Suggested defender react for a technique (helper for playback / test bench). Directions are for the DEFENDER
// facing the attacker; an orthodox attacker's lead hook lands on the defender's right side -> head snaps left.
export function suggestReact(tech, target, outcome, attackerStance = 'orthodox') {
  const def = DEF(tech); if (!def) return null;
  const o = outcome || 'landed';
  if (def.kind === 'sub') return o === 'tap' ? 'tap' : 'subbed';
  if (def.kind === 'grapple') {
    if (tech === 'sweep') return 'swept';
    if (['double_leg', 'single_leg', 'body_lock_trip', 'hip_throw'].includes(tech)) return o === 'stuffed' ? null : 'taken_down';
    return null;
  }
  if (def.kind !== 'strike') return null;
  const low = target === 'body' || target === 'legs';
  if (o === 'blocked' || o === 'parried') return low ? 'block_low' : 'block_high';
  if (o === 'checked') return 'check';
  if (o === 'slipped') return 'slip';
  if (o === 'rolled') return 'roll';
  if (o === 'missed') return null;
  if (target === 'legs') return 'leg';
  if (target === 'body') return 'body';
  const flip = attackerStance === 'southpaw';
  const L = flip ? 'head_right' : 'head_left', R = flip ? 'head_left' : 'head_right';
  switch (tech) {
    case 'hook': case 'elbow': case 'gnp_elbow': return L;
    case 'rear_hook': case 'overhand': case 'head_kick': case 'spinning_backfist': case 'tornado_kick': case 'cage_kick': return R;
    case 'spinning_hook_kick': return L;
    case 'crane_kick': case 'upkick': return 'head_up';
    case 'uppercut': case 'knee': case 'flying_knee': case 'somersault_kick': return 'head_up';
    default: return 'head_back';
  }
}
