// TENNIS-RENDER: tennis pose library. Pure functions (no THREE): every pose is a function of time, so seeking and
// replays are exact. Authored for a right-hander in rig space (robot faces +Z, +X = its LEFT, so its right = -X);
// left-handers get the mirror image (the racket lives in the left hand then). Channels = robot-anim's pose channels.
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const sm = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const lv = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const CH = ['pel', 'pr', 'sp', 'ch', 'hd', 'RH', 'RHn', 'RHp', 'LH', 'LHn', 'LHp', 'LF', 'RF', 'LFo', 'RFo', 'RD', 'RN'];
// RD / RN = racket direction (grip -> head) and string-face normal, rig space: the racket is aimed explicitly, not
// derived from the forearm, so volleys keep the head up and drives swing through level.

// ---------------------------------------------------------------- base poses
export const READY = {
  pel: [0, 0.86, 0], pr: [0.16, 0, 0], sp: [0.1, 0, 0], ch: [0.02, 0, 0], hd: [-0.05, 0, 0],
  RH: [-0.13, 1.0, 0.36], RHn: [0.9, 0.25, 0.3], RHp: [-0.7, -1, -0.2],
  LH: [0.03, 1.03, 0.44], LHn: [-1, 0, 0.2], LHp: [0.7, -1, -0.2],
  LF: [0.25, 0.085, 0.04], RF: [-0.25, 0.085, 0.0], LFo: [0.15, 0, 0], RFo: [-0.15, 0, 0], off: 0,
  RD: [0.3, 0.55, 0.78], RN: [-0.9, 0.1, 0.35],
};
export const IDLE = {
  ...READY, pel: [0, 0.94, 0], pr: [0.02, 0, 0], sp: [0.02, 0, 0], ch: [0, 0, 0], hd: [0, 0, 0],
  RH: [-0.27, 0.86, 0.1], RHn: [1, 0, 0.1], RHp: [-0.3, -0.2, -1],
  LH: [0.25, 0.88, 0.06], LHn: [-1, 0, 0], LHp: [0.3, -0.2, -1],
  LF: [0.13, 0.085, 0.02], RF: [-0.13, 0.085, -0.02], LFo: [0.08, 0, 0], RFo: [-0.08, 0, 0],
  RD: [-0.12, -0.95, 0.28], RN: [1, 0, 0],
};
const P = (o) => Object.assign({}, READY, o);

// ---------------------------------------------------------------- stroke key tables: [tRelContact, pose]
const OPEN = { LF: [0.3, 0.085, 0.1], RF: [-0.32, 0.085, -0.1], pel: [-0.03, 0.82, 0] };
const FH = [
  [-0.75, READY],
  [-0.42, P({ ...OPEN, pr: [0.16, -0.8, 0], sp: [0.1, -0.35, 0], ch: [0.02, -0.2, 0], RH: [-0.45, 1.22, -0.02], RHn: [0.6, 0.2, 0.7], LH: [-0.08, 1.22, 0.38], LHn: [-0.5, -0.3, 0.8] })],
  [-0.2, P({ ...OPEN, pr: [0.16, -0.85, 0], sp: [0.1, -0.4, 0], ch: [0.02, -0.2, 0], RH: [-0.52, 1.0, -0.38], RHn: [0.5, -0.6, 0.4], LH: [-0.05, 1.2, 0.4], LHn: [-0.5, -0.3, 0.8] })],
  [0, P({ ...OPEN, pr: [0.14, -0.15, 0], sp: [0.1, 0.0, 0], ch: [0.02, 0.1, 0], RH: [-0.6, 0.98, 0.42], RHn: [0.0, 0.1, 1], LH: [0.3, 1.12, 0.22], LHn: [-0.6, -0.4, 0.4] })],
  [0.22, P({ ...OPEN, pr: [0.12, 0.5, 0], sp: [0.06, 0.3, 0], ch: [0, 0.2, 0], RH: [0.22, 1.52, 0.18], RHn: [0.8, 0.2, -0.5], LH: [0.33, 1.02, -0.06], LHn: [-0.4, -0.5, 0.3] })],
  [0.75, READY],
];
const BH2 = [
  [-0.75, READY],
  [-0.42, P({ ...OPEN, LF: [0.32, 0.085, -0.1], RF: [-0.3, 0.085, 0.1], pr: [0.16, 0.8, 0], sp: [0.1, 0.4, 0], ch: [0.02, 0.2, 0], RH: [0.34, 1.16, -0.08], RHn: [-0.3, 0.2, -0.9], LH: [0.36, 1.2, -0.02], LHn: [0.5, 0, 0.8] })],
  [-0.2, P({ ...OPEN, LF: [0.32, 0.085, -0.1], RF: [-0.3, 0.085, 0.1], pr: [0.16, 0.85, 0], sp: [0.1, 0.42, 0], ch: [0.02, 0.2, 0], RH: [0.42, 0.98, -0.38], RHn: [-0.4, -0.5, -0.6], LH: [0.45, 1.02, -0.3], LHn: [0.4, -0.5, 0.6] })],
  [0, P({ ...OPEN, LF: [0.32, 0.085, -0.1], RF: [-0.3, 0.085, 0.1], pr: [0.14, 0.15, 0], sp: [0.1, 0.0, 0], ch: [0.02, -0.08, 0], RH: [0.46, 0.96, 0.42], RHn: [0, 0.1, -1], LH: [0.44, 1.0, 0.33], LHn: [0, -0.1, 1] })],
  [0.22, P({ ...OPEN, LF: [0.32, 0.085, -0.1], RF: [-0.3, 0.085, 0.1], pr: [0.12, -0.55, 0], sp: [0.06, -0.3, 0], ch: [0, -0.2, 0], RH: [-0.24, 1.55, 0.16], RHn: [-0.7, 0.2, -0.5], LH: [-0.18, 1.5, 0.2], LHn: [0.7, -0.2, 0.5] })],
  [0.75, READY],
];
const BH1 = BH2.map(([t, p], k) => {
  if (k === 0 || k === 5) return [t, p];
  const o = { ...p };
  if (k === 3) { o.LH = [0.12, 1.08, -0.34]; o.LHn = [-0.5, -0.5, -0.5]; o.RH = [0.52, 0.98, 0.44]; }
  if (k === 4) { o.LH = [0.2, 1.12, -0.45]; o.RH = [0.45, 1.62, 0.32]; o.RHn = [-0.3, 0.5, -0.8]; o.pr = [0.12, -0.05, 0]; o.sp = [0.06, -0.1, 0]; }
  return [t, o];
});
const SL_BH = [
  [-0.75, READY],
  [-0.4, P({ ...OPEN, LF: [0.3, 0.085, -0.12], RF: [-0.3, 0.085, 0.12], pr: [0.14, 0.85, 0], sp: [0.08, 0.4, 0], RH: [0.32, 1.5, -0.22], RHn: [-0.3, -0.5, -0.8], LH: [0.3, 1.4, -0.1], LHn: [0.5, 0, 0.8] })],
  [0, P({ ...OPEN, LF: [0.3, 0.085, -0.12], RF: [-0.3, 0.085, 0.12], pel: [-0.02, 0.78, 0], pr: [0.18, 0.25, 0], sp: [0.12, 0.05, 0], RH: [0.46, 0.92, 0.42], RHn: [0, -0.55, -0.85], LH: [0.2, 1.12, -0.35], LHn: [-0.4, -0.4, -0.6] })],
  [0.25, P({ ...OPEN, LF: [0.3, 0.085, -0.12], RF: [-0.3, 0.085, 0.12], pel: [-0.02, 0.8, 0], pr: [0.16, 0.05, 0], sp: [0.12, 0.0, 0], RH: [0.2, 1.02, 0.78], RHn: [0, -0.7, -0.6], LH: [0.25, 1.15, -0.45] })],
  [0.75, READY],
];
const SL_FH = [
  [-0.75, READY],
  [-0.4, P({ ...OPEN, pr: [0.14, -0.8, 0], sp: [0.08, -0.35, 0], RH: [-0.42, 1.5, -0.18], RHn: [0.4, 0.4, 0.8], LH: [-0.05, 1.25, 0.38] })],
  [0, P({ ...OPEN, pel: [-0.02, 0.78, 0], pr: [0.18, -0.2, 0], sp: [0.12, -0.05, 0], RH: [-0.58, 0.92, 0.42], RHn: [0, 0.55, 0.85], LH: [0.25, 1.12, 0.2] })],
  [0.25, P({ ...OPEN, pel: [-0.02, 0.8, 0], pr: [0.16, 0.0, 0], sp: [0.12, 0.0, 0], RH: [-0.25, 1.0, 0.8], RHn: [0, 0.7, 0.6], LH: [0.3, 1.1, 0.1] })],
  [0.75, READY],
];
const VNET = { pel: [0, 0.8, 0], LF: [0.28, 0.085, 0.14], RF: [-0.26, 0.085, -0.06] };
const V_FH = [
  [-0.5, P(VNET)],
  [-0.18, P({ ...VNET, pr: [0.16, -0.45, 0], sp: [0.1, -0.15, 0], RH: [-0.42, 1.25, 0.18], RHn: [0.3, 0.3, 0.9], LH: [-0.02, 1.15, 0.45] })],
  [0, P({ ...VNET, pr: [0.2, -0.25, 0], sp: [0.12, -0.05, 0], RH: [-0.52, 1.12, 0.6], RHn: [0, 0.3, 0.95], LH: [0.22, 1.1, 0.35] })],
  [0.15, P({ ...VNET, pr: [0.2, -0.2, 0], RH: [-0.45, 1.02, 0.72], RHn: [0, 0.4, 0.9], LH: [0.25, 1.08, 0.3] })],
  [0.55, P(VNET)],
];
const V_BH = [
  [-0.5, P(VNET)],
  [-0.18, P({ ...VNET, pr: [0.16, 0.5, 0], sp: [0.1, 0.18, 0], RH: [0.28, 1.25, 0.15], RHn: [-0.3, -0.3, -0.9], LH: [0.25, 1.25, 0.25] })],
  [0, P({ ...VNET, pr: [0.2, 0.25, 0], sp: [0.12, 0.05, 0], RH: [0.45, 1.12, 0.6], RHn: [0, -0.3, -0.95], LH: [0.05, 1.08, -0.1] })],
  [0.15, P({ ...VNET, pr: [0.2, 0.2, 0], RH: [0.42, 1.02, 0.72], RHn: [0, -0.4, -0.9], LH: [0.05, 1.05, -0.15] })],
  [0.55, P(VNET)],
];
const SERVE_FEET = { LF: [0.06, 0.085, 0.26], RF: [-0.14, 0.085, -0.16], LFo: [-0.7, 0, 0], RFo: [-1.2, 0, 0] };
const SERVE = [
  [-1.7, P({ ...SERVE_FEET, pel: [0, 0.93, 0], pr: [0.05, -0.85, 0], sp: [0.02, -0.15, 0], ch: [0, -0.05, 0], RH: [-0.14, 1.04, 0.42], RHn: [0.3, 0.6, 0.7], LH: [-0.03, 1.02, 0.5], LHn: [0, 1, 0] })],
  [-1.15, P({ ...SERVE_FEET, pel: [0, 0.93, -0.05], pr: [0.05, -0.9, 0], sp: [0.0, -0.2, 0], ch: [0, -0.05, 0], RH: [-0.2, 1.0, 0.36], RHn: [0.3, 0.6, 0.7], LH: [-0.02, 0.98, 0.42], LHn: [0, 1, 0] })],
  [-0.85, P({ ...SERVE_FEET, pel: [0, 0.9, 0], pr: [0.0, -1.0, 0], sp: [-0.08, -0.25, 0], ch: [-0.05, -0.05, 0], RH: [-0.48, 1.18, -0.2], RHn: [0.5, 0.2, -0.8], LH: [0.02, 1.78, 0.42], LHn: [0, 1, 0.1] })],
  [-0.48, P({ ...SERVE_FEET, pel: [0, 0.78, -0.02], pr: [-0.05, -1.05, 0], sp: [-0.25, -0.3, 0], ch: [-0.1, -0.1, 0], hd: [-0.4, 0, 0], RH: [-0.42, 1.68, -0.22], RHn: [0.6, 0.6, -0.4], LH: [0.06, 2.0, 0.42], LHn: [0, 1, 0.2] })],
  [-0.16, P({ ...SERVE_FEET, pel: [0, 0.88, 0.04], pr: [0.0, -0.8, 0], sp: [-0.2, -0.2, 0], ch: [-0.1, 0, 0], hd: [-0.45, 0, 0], RH: [-0.32, 1.38, -0.42], RHn: [-0.2, 0.3, -0.9], LH: [0.15, 1.55, 0.35], LHn: [0, 0.6, 0.6] })],
  [0, P({ ...SERVE_FEET, LF: [0.06, 0.16, 0.3], RF: [-0.1, 0.2, -0.05], pel: [0, 0.96, 0.08], pr: [0.18, -0.2, 0], sp: [0.2, 0.0, 0], ch: [0.05, 0.05, 0], hd: [-0.45, 0, 0], RH: [-0.12, 2.12, 0.32], RHn: [0, 0.2, 1], LH: [0.22, 1.15, 0.12], LHn: [-0.3, -0.5, 0.5], off: 0.08 })],
  [0.3, P({ LF: [0.15, 0.085, 0.5], RF: [-0.2, 0.15, 0.0], pel: [0, 0.84, 0.38], pr: [0.35, 0.45, 0], sp: [0.2, 0.2, 0], RH: [0.36, 0.95, 0.55], RHn: [0.9, 0, 0.3], LH: [0.25, 1.05, 0.3], LHn: [-0.5, -0.5, 0.5] })],
  [0.9, READY],
];
const SMASH = [
  [-1.0, READY],
  [-0.6, P({ ...SERVE_FEET, pel: [0, 0.86, 0], pr: [0.0, -1.0, 0], sp: [-0.15, -0.25, 0], hd: [-0.45, 0, 0], RH: [-0.4, 1.7, -0.2], RHn: [0.6, 0.6, -0.4], LH: [0.1, 1.98, 0.5], LHn: [0, 1, 0.3] })],
  [-0.18, P({ ...SERVE_FEET, pel: [0, 0.86, 0], pr: [0.0, -0.8, 0], sp: [-0.2, -0.2, 0], hd: [-0.45, 0, 0], RH: [-0.32, 1.38, -0.42], RHn: [-0.2, 0.3, -0.9], LH: [0.15, 1.6, 0.4] })],
  [0, P({ ...SERVE_FEET, LF: [0.06, 0.12, 0.3], RF: [-0.1, 0.16, -0.05], pel: [0, 0.94, 0.08], pr: [0.18, -0.2, 0], sp: [0.2, 0.0, 0], hd: [-0.4, 0, 0], RH: [-0.14, 2.1, 0.36], RHn: [0, 0.2, 1], LH: [0.22, 1.15, 0.12], off: 0.06 })],
  [0.3, P({ LF: [0.15, 0.085, 0.4], RF: [-0.2, 0.12, 0.0], pel: [0, 0.82, 0.25], pr: [0.35, 0.45, 0], sp: [0.2, 0.2, 0], RH: [0.36, 0.95, 0.5], RHn: [0.9, 0, 0.3], LH: [0.25, 1.05, 0.3] })],
  [0.85, READY],
];
// racket aim per key (same order as the key tables; null = keep the inherited value)
const aim = (keys, list) => list.forEach((r, i) => { if (r && keys[i]) keys[i][1] = { ...keys[i][1], RD: r[0], RN: r[1] }; });
aim(FH, [null, [[-0.35, 0.75, -0.55], [0.2, 0.3, 0.9]], [[-0.45, -0.35, -0.8], [0.1, -0.85, 0.5]], [[-0.95, 0.06, 0.3], [0.15, 0.1, 1]], [[0.62, 0.45, -0.62], [0.5, 0.4, 0.75]], null]);
aim(BH2, [null, [[0.35, 0.75, -0.55], [-0.2, 0.3, 0.9]], [[0.45, -0.35, -0.8], [-0.1, -0.85, 0.5]], [[0.95, 0.06, 0.3], [-0.15, 0.1, 1]], [[-0.62, 0.45, -0.62], [-0.5, 0.4, 0.75]], null]);
aim(SL_BH, [null, [[0.3, 0.85, -0.45], [0.2, -0.3, 0.9]], [[0.9, 0.18, 0.4], [-0.2, 0.5, 0.85]], [[0.45, 0.3, 0.85], [0, 0.85, 0.45]], null]);
aim(SL_FH, [null, [[-0.3, 0.85, -0.45], [-0.2, -0.3, 0.9]], [[-0.9, 0.18, 0.4], [0.2, 0.5, 0.85]], [[-0.45, 0.3, 0.85], [0, 0.85, 0.45]], null]);
aim(V_FH, [[[0.2, 0.75, 0.65], [-0.9, 0.1, 0.3]], [[-0.5, 0.75, 0.25], [0.3, 0.1, 0.95]], [[-0.55, 0.6, 0.6], [0.2, 0.3, 1]], [[-0.45, 0.6, 0.7], [0.1, 0.4, 0.9]], [[0.2, 0.75, 0.65], [-0.9, 0.1, 0.3]]]);
aim(V_BH, [[[0.2, 0.75, 0.65], [-0.9, 0.1, 0.3]], [[0.5, 0.75, 0.25], [-0.3, 0.1, 0.95]], [[0.55, 0.6, 0.6], [-0.2, 0.3, 1]], [[0.45, 0.6, 0.7], [-0.1, 0.4, 0.9]], [[0.2, 0.75, 0.65], [-0.9, 0.1, 0.3]]]);
aim(SERVE, [[[0.1, 0.35, 0.93], [-0.9, 0.3, 0]], [[0.05, 0.25, 0.95], [-0.95, 0.2, 0]], [[-0.35, 0.3, -0.88], [0.1, 0.9, -0.3]], [[0.05, 0.9, -0.42], [0.3, 0.4, 0.85]], [[0.0, -0.95, -0.25], [0.2, -0.25, 0.95]], [[0.05, 0.96, 0.25], [0.05, -0.25, 1]], [[0.55, -0.65, 0.45], [0.8, 0.5, -0.3]], null]);
aim(SMASH, [null, [[0.05, 0.9, -0.42], [0.3, 0.4, 0.85]], [[0.0, -0.95, -0.25], [0.2, -0.25, 0.95]], [[0.05, 0.96, 0.25], [0.05, -0.25, 1]], [[0.55, -0.65, 0.45], [0.8, 0.5, -0.3]], null]);
aim(BH1, [null, [[0.35, 0.75, -0.55], [-0.2, 0.3, 0.9]], [[0.45, -0.35, -0.8], [-0.1, -0.85, 0.5]], [[0.95, 0.04, 0.3], [-0.15, 0.1, 1]], [[0.45, 0.85, 0.25], [-0.6, 0.3, 0.7]], null]);
// lob = the drive with a lower, more open contact and a high finish; drop = the slice with a short, soft finish
const mod = (keys, kc, kf) => keys.map(([t, p], k) => [t, k === 3 && kc ? P({ ...p, ...kc(p) }) : k === 4 && kf ? P({ ...p, ...kf(p) }) : p]);
const LOB_FH = mod(FH, p => ({ pel: [-0.03, 0.74, 0], RH: [-0.58, 0.82, 0.4], RHn: [0, 0.55, 0.85] }), p => ({ RH: [-0.15, 1.85, 0.3], RHn: [0.3, 0.8, 0.5] }));
const LOB_BH2 = mod(BH2, p => ({ pel: [-0.03, 0.74, 0], RH: [0.46, 0.82, 0.4], LH: [0.44, 0.86, 0.32], RHn: [0, -0.55, -0.85] }), p => ({ RH: [0.0, 1.85, 0.3], LH: [0.05, 1.8, 0.3] }));
const LOB_BH1 = mod(BH1, p => ({ pel: [-0.03, 0.74, 0], RH: [0.5, 0.82, 0.4], RHn: [0, -0.55, -0.85] }), p => ({ RH: [0.35, 1.85, 0.35] }));
const DROP_FH = SL_FH.map(([t, p], k) => [t, k === 3 ? P({ ...p, RH: [-0.5, 0.98, 0.62], RHn: [0, 0.8, 0.5] }) : p]);
const DROP_BH = SL_BH.map(([t, p], k) => [t, k === 3 ? P({ ...p, RH: [0.38, 0.98, 0.62], RHn: [0, -0.8, -0.5] }) : p]);
aim(LOB_FH, [null, null, null, [[-0.95, 0.1, 0.25], [0.1, 0.65, 0.75]], [[-0.15, 0.95, 0.25], [0.2, 0.3, 0.9]], null]);
aim(LOB_BH2, [null, null, null, [[0.95, 0.1, 0.25], [-0.1, 0.65, 0.75]], [[0.1, 0.95, 0.25], [-0.2, 0.3, 0.9]], null]);
aim(LOB_BH1, [null, null, null, [[0.95, 0.1, 0.25], [-0.1, 0.65, 0.75]], [[0.4, 0.9, 0.2], [-0.3, 0.3, 0.9]], null]);
aim(DROP_FH, [null, null, [[-0.85, 0.3, 0.4], [0.1, 0.8, 0.55]], null, null]);
aim(DROP_BH, [null, null, [[0.85, 0.3, 0.4], [-0.1, 0.8, 0.55]], null, null]);
const TABLES = { serve: SERVE, fh: FH, bh2: BH2, bh1: BH1, slice_fh: SL_FH, slice_bh: SL_BH, volley_fh: V_FH, volley_bh: V_BH, smash: SMASH, lob_fh: LOB_FH, lob_bh2: LOB_BH2, lob_bh1: LOB_BH1, drop_fh: DROP_FH, drop_bh: DROP_BH };
export const STROKES = ['serve', 'fh', 'bh', 'slice_fh', 'slice_bh', 'volley_fh', 'volley_bh', 'smash', 'lob_fh', 'lob_bh', 'drop_fh', 'drop_bh'];
export function strokeTable(stroke, bh2) {
  if (stroke === 'bh') return bh2 ? BH2 : BH1;
  if (stroke === 'lob_bh') return bh2 ? LOB_BH2 : LOB_BH1;
  return TABLES[stroke] || FH;
}
export const strokeSpan = (stroke, bh2) => { const t = strokeTable(stroke, bh2); return [t[0][0], t[t.length - 1][0]]; };

// cubic Hermite through keys (finite-difference tangents): the racket keeps its speed through contact
function sampleKeys(keys, u, out) {
  const n = keys.length;
  if (u <= keys[0][0]) return copyPose(keys[0][1], out);
  if (u >= keys[n - 1][0]) return copyPose(keys[n - 1][1], out);
  let i = 0; while (i < n - 2 && u > keys[i + 1][0]) i++;
  const [t0, A] = keys[i], [t1, B] = keys[i + 1];
  const h = t1 - t0, s = (u - t0) / h;
  const Am = keys[i - 1], Bp = keys[i + 2];
  const h00 = 2 * s * s * s - 3 * s * s + 1, h10 = s * s * s - 2 * s * s + s, h01 = -2 * s * s * s + 3 * s * s, h11 = s * s * s - s * s;
  for (const k of CH) {
    const a = A[k], b = B[k], o = out[k] || (out[k] = [0, 0, 0]);
    for (let j = 0; j < 3; j++) {
      const ma = Am ? (b[j] - Am[1][k][j]) / (t1 - Am[0]) * h : 0;
      const mb = Bp ? (Bp[1][k][j] - a[j]) / (Bp[0] - t0) * h : 0;
      o[j] = h00 * a[j] + h10 * ma + h01 * b[j] + h11 * mb;
    }
  }
  const oa = A.off || 0, ob = B.off || 0; out.off = oa + (ob - oa) * sm(s);
  return out;
}
function copyPose(src, out) { for (const k of CH) out[k] = src[k].slice(); out.off = src.off || 0; return out; }
function blendInto(out, B, w) { if (w <= 0) return out; for (const k of CH) { const a = out[k], b = B[k]; for (let j = 0; j < 3; j++) a[j] += (b[j] - a[j]) * w; } out.off += ((B.off || 0) - out.off) * w; return out; }

/** the stroke pose at time u relative to contact (canonical right-hander) */
export function strokePose(stroke, u, bh2, out = {}) { return sampleKeys(strokeTable(stroke, bh2), u, out); }

// ---------------------------------------------------------------- ball handling (shared with the ball path builder)
// ritual bounces before the serve: the ball drops from the hand and comes back up to it; hand static between
export const RITUAL = { period: 0.9, hand: [0.16, 0.98, 0.42] };
export const TOSS = { release: -0.85 };   // relative to serve contact

// ---------------------------------------------------------------- the full pose
/**
 * s = { t, stroke:{name,u}|null, strokeW, move:{lx,lz,speed,dist}, act, actU, bh2, lefty, split, ritual, look }
 * act: 'rally' | 'idle' | 'walk' | 'ritual' | 'towel' | 'sit' | 'celebrate' | 'win' | 'shake' | 'receive'
 */
const TAU = Math.PI * 2;
export function tennisPose(s, out) {
  const P = out || {};
  const t = s.t || 0;
  const act = s.act || 'rally';
  // 1. base upper/lower body for the activity
  const base = act === 'rally' || act === 'receive' ? READY : IDLE;
  copyPose(base, P); P.rr = null; P.pv = null;
  const mv = s.move || { lx: 0, lz: 0, speed: 0, dist: 0 };
  const sp = mv.speed || 0;
  if (act === 'receive') { // returner: low, swaying weight side to side
    const w = Math.sin(t * 3.4);
    P.pel = [0.05 * w, 0.8 + 0.015 * Math.cos(t * 6.8), 0]; P.pr[2] = -0.04 * w;
    P.LF = [0.3, 0.085, 0.05]; P.RF = [-0.3, 0.085, 0.02];
  } else if (act === 'rally') {
    const br = Math.sin(t * 5.2) * 0.008; P.pel[1] += br;
  } else if (act === 'ritual') {
    // the server bounces the ball: ball hand follows the ball near the top of each bounce
    P.pel = [0, 0.9, 0]; P.pr = [0.2, -0.25, 0]; P.sp = [0.12, -0.05, 0]; P.hd = [0.35, 0, 0];
    P.LF = [0.08, 0.085, 0.24]; P.RF = [-0.16, 0.085, -0.14]; P.LFo = [-0.5, 0, 0]; P.RFo = [-1.0, 0, 0];
    const by = s.ritualBallY ?? 1;
    P.LH = [RITUAL.hand[0], Math.max(RITUAL.hand[1] - 0.05, Math.min(RITUAL.hand[1] + 0.03, by + 0.02)), RITUAL.hand[2]];
    P.LHn = [0, -1, 0]; P.LHp = [0.6, -0.2, -1];
    P.RH = [-0.28, 0.9, 0.18]; P.RHn = [1, 0, 0.2]; P.RD = [-0.1, -0.9, 0.4]; P.RN = [1, 0, 0];
  } else if (act === 'towel') {
    const w = Math.sin(t * 7) * 0.05;
    P.pr = [0.1, 0, 0]; P.sp = [0.15, 0, 0]; P.hd = [0.35, 0, 0];
    P.LH = [0.07 + w, 1.58, 0.25]; P.RH = [-0.07 + w, 1.6, 0.25]; P.LHn = [-0.3, 0, -1]; P.RHn = [0.3, 0, -1];
    P.LHp = [1, -0.5, 0]; P.RHp = [-1, -0.5, 0]; P.RD = [-0.2, 0.9, -0.3]; P.RN = [1, 0, 0];
  } else if (act === 'sit') {
    // leaning in, listening: forearms resting on the knees, hands loosely together (the scene adds an occasional
    // drink from the bench bottle via s.drink, see scenes.js)
    const br = 0.006 * Math.sin(t * 1.3);
    P.pel = [0, 0.56, -0.12]; P.pr = [0.14, 0, 0]; P.sp = [0.2 + br, 0, 0]; P.ch = [0.1 + br, 0, 0]; P.hd = [-0.18 + 0.04 * Math.sin(t * 0.7), 0.15 * Math.sin(t * 0.31), 0];
    P.LF = [0.22, 0.085, 0.42]; P.RF = [-0.22, 0.085, 0.44]; P.LFp = [0.2, 0, 1]; P.RFp = [-0.2, 0, 1];
    P.LH = [0.05, 0.58 + br, 0.5]; P.LHn = [-0.4, -1, 0.1]; P.LHp = [0.6, -0.6, -0.4];
    P.RH = [-0.05, 0.58 + br, 0.52]; P.RHn = [0.4, -1, 0.1]; P.RHp = [-0.6, -0.6, -0.4];
    if (s.drink) { P.LH = lv(P.LH, s.drink.LH, s.drink.w); P.LHn = s.drink.w > 0.5 ? [-1, 0, 0] : P.LHn; P.hd = [P.hd[0] - 0.35 * s.drink.lift, P.hd[1] * (1 - s.drink.w), P.hd[2]]; P.sp = [P.sp[0] - 0.12 * s.drink.w, 0, 0]; }
  } else if (act === 'celebrate' || act === 'win') {
    const k = sm((s.actU || 0) / 0.25) * (1 - sm(((s.actU || 0) - 2.2) / 0.6));
    if (act === 'win') {
      P.LH = lv(P.LH, [0.42, 2.0, 0.2], k); P.RH = lv(P.RH, [-0.42, 2.02, 0.2], k);
      P.LHn = [0, 0, 1]; P.RHn = [0, 0, 1]; P.hd = [-0.3 * k, 0, 0]; P.sp = [-0.15 * k, 0, 0];
      P.RD = lv(P.RD, [-0.1, 0.95, 0.2], k); P.RN = [0, 0, 1];
    } else {
      const pump = 0.5 + 0.5 * Math.sin((s.actU || 0) * 9);
      P.LH = lv(P.LH, [0.3, 1.35 + 0.25 * pump, 0.32], k); P.LHn = [-0.3, 0, -1]; P.LHp = [1, -0.6, 0];
      P.pel = lv(P.pel, [0, 0.86, 0], k); P.pr = lv(P.pr, [0.18, 0, 0], k);
    }
  } else if (act === 'shake') {
    const k = sm((s.actU || 0) / 0.4);
    P.RH = lv(P.RH, [-0.06, 1.08, 0.5 + 0.02 * Math.sin(t * 9)], k); P.RHn = [1, 0, 0];
  }
  // 1b. talking (scenes: backstage / interview): the free hand gestures with the words, the head nods
  if (s.talk > 0.001) {
    const k = s.talk, g = 0.5 + 0.5 * Math.sin(t * 2.3), b = Math.sin(t * 6.7) * 0.05;
    const sitting = act === 'sit';
    P.LH = lv(P.LH, [0.24 + 0.05 * Math.sin(t * 1.7), (sitting ? 0.92 : 1.08) + 0.12 * g + b, 0.34 + 0.06 * g], k);
    P.LHn = [-0.6, 0.3, 0.7]; P.LHp = [1, -0.4, -0.3];
    P.hd = [P.hd[0] + k * (0.06 * Math.sin(t * 6.1) + 0.03 * Math.sin(t * 9.3)), P.hd[1] + k * 0.08 * Math.sin(t * 0.9), P.hd[2]];
  }
  if (s.hold) { P.RH = s.hold.RH; P.RHn = s.hold.RHn || P.RHn; P.RHp = s.hold.RHp || P.RHp; }
  // 2. feet: gait while moving (rig-local direction mv.lx/lz)
  const wg = sm(sp / 0.6);
  if (wg > 0.001 && act !== 'sit') {
    const run = sm((sp - 2.2) / 2.0);
    const A = clamp(0.16 + sp * 0.085, 0.16, 0.55) / (s.S || 1);
    const ph = (mv.dist || 0) / (A * 2) * Math.PI;
    let dx = mv.lx / (sp || 1), dz = mv.lz / (sp || 1);
    const hl = 0.06 + 0.12 * run;
    const foot = (base0, phs) => { const c = Math.cos(phs), l = Math.max(0, -Math.sin(phs)); return [base0[0] + dx * A * c, base0[2 + 0] * 0 + 0.085 + l * hl, base0[2] + dz * A * c]; };
    const bL = act === 'walk' || act === 'idle' ? [0.12, 0.085, 0] : [0.2, 0.085, 0.02], bR = act === 'walk' || act === 'idle' ? [-0.12, 0.085, 0] : [-0.2, 0.085, 0];
    const fl = foot(bL, ph), fr = foot(bR, ph + Math.PI);
    fl[1] = 0.085 + Math.max(0, -Math.sin(ph)) * hl; fr[1] = 0.085 + Math.max(0, -Math.sin(ph + Math.PI)) * hl;
    P.LF = lv(P.LF, fl, wg); P.RF = lv(P.RF, fr, wg);
    const bob = Math.abs(Math.sin(ph)) * (0.015 + 0.03 * run);
    P.pel = [P.pel[0], P.pel[1] - bob * wg - 0.04 * run, P.pel[2]];
    P.pr = [P.pr[0] + (Math.max(0, dz) * 0.2 + 0.1) * run * wg, P.pr[1], P.pr[2] - dx * 0.08 * run * wg];
    // free arm swings against the legs (the racket arm only on walks)
    const swing = Math.sin(ph) * (0.12 + 0.12 * run) * wg;
    if (act === 'walk' || act === 'idle') { P.LH = add(P.LH, [0, 0.02 * Math.abs(swing), swing]); P.RH = add(P.RH, [0, 0, -swing * 0.6]); }
    else P.LH = add(P.LH, [0, 0, swing * 0.5]);
  }
  // 3. the stroke overlays everything above the feet; planted feet follow the stroke when not running
  if (s.stroke) {
    const at = s.stroke.ath;
    let su = s.stroke.u;
    // volley block: a short punch (compressed prep + follow-through), contact still at u = 0
    if (at && at.kind === 'block') su = su < 0 ? su * (1 + 0.8 * at.w) : su * (1 + 0.6 * at.w);
    const K = strokePose(s.stroke.name, su, s.bh2, {});
    // smash: a scissor jump through contact (part of the measured pose, so the racket still meets the ball)
    if (s.stroke.name === 'smash') {
      const u = s.stroke.u, jw = Math.exp(-(((u + 0.02) / 0.24) ** 2));
      K.off += 0.2 * jw;
      K.LF = add(K.LF, [0, 0.16 * jw, 0.2 * jw]); K.RF = add(K.RF, [0, 0.26 * jw, -0.3 * jw]);
      K.LH = add(K.LH, [0.05 * jw, 0.05 * jw, 0]);
    }
    // contact height: low balls bend the knees and drop the hands, high ones lift them (overheads: a jump)
    const dy = s.stroke.dy || 0;
    if (dy) {
      const nm = s.stroke.name, u = s.stroke.u;
      if (nm === 'serve' || nm === 'smash') { const w = Math.exp(-(((u - 0.02) / 0.22) ** 2)); K.off += dy * w; }
      else {
        const w = Math.exp(-((u / 0.42) ** 2));
        K.RH[1] += dy * w; K.pel[1] += dy * 0.28 * w; K.pr[0] -= Math.min(0, dy) * 0.35 * w;
        if (nm === 'bh' || nm === 'lob_bh') { if (s.bh2) K.LH[1] += dy * w; }
      }
    }
    const w = s.strokeW ?? 1;
    const keepFeet = [P.LF.slice(), P.RF.slice(), P.LFo.slice(), P.RFo.slice()];
    blendInto(P, K, w);
    if (wg > 0.001) { const kf = wg * 0.85; P.LF = lv(P.LF, keepFeet[0], kf); P.RF = lv(P.RF, keepFeet[1], kf); P.LFo = lv(P.LFo, keepFeet[2], kf); P.RFo = lv(P.RFo, keepFeet[3], kf); }
    // lunge / slide / dive reach: wide base toward the ball, deep knee, torso reaching. Hands keep their rig-space
    // targets, so the racket still meets the ball exactly; only the body under it changes.
    if (at && (at.kind === 'lunge' || at.kind === 'slide' || at.kind === 'dive' || at.kind === 'block')) {
      const u = s.stroke.u, sd = at.side;
      const env = Math.exp(-((u / (at.kind === 'slide' ? 0.5 : 0.38)) ** 2)) * at.w * w;
      const big = at.kind === 'slide' ? 1.05 : at.kind === 'dive' ? 1.0 : at.kind === 'block' ? 0.45 : 0.8;
      const e = env * big;
      // lead foot (on the reach side) steps out wide and forward, the trail foot pushes back (slide: trail leg long)
      const lead = sd < 0 ? 'RF' : 'LF', trail = sd < 0 ? 'LF' : 'RF';
      P[lead] = lv(P[lead], [sd * 0.62, 0.085, 0.3], Math.min(1, e));
      P[trail] = lv(P[trail], [-sd * (at.kind === 'slide' ? 0.42 : 0.26), 0.085, at.kind === 'slide' ? -0.42 : -0.3], Math.min(1, e));
      P[lead + 'o'] = [0, sd * 0.5 * Math.min(1, e), 0];
      P.pel = [P.pel[0] + sd * 0.16 * e, P.pel[1] - 0.14 * e, P.pel[2] + 0.04 * e];
      P.pr = [P.pr[0] + 0.22 * e, P.pr[1], P.pr[2] - sd * 0.18 * e];
      P.sp = [P.sp[0] + 0.12 * e, P.sp[1], P.sp[2] - sd * 0.12 * e];
    }
  }
  // 3b. dive: falls to the reach side after the stroke, lies a beat, gets up (pure function of the time since contact)
  if (s.dive && s.dive.u > 0.02 && s.dive.u < 1.7) {
    const u = s.dive.u, sd = s.dive.side;
    const fall = sm((u - 0.02) / 0.36), up = sm((u - 0.95) / 0.6), k = fall * (1 - up);
    P.rr = [0.18 * k, 0, -sd * 1.28 * k];
    P.pv = [sd * 0.3, 0, 0];
    const lead = sd < 0 ? 'RF' : 'LF', trail = sd < 0 ? 'LF' : 'RF';
    P[lead] = lv(P[lead], [sd * 0.45, 0.12, 0.25], k); P[trail] = lv(P[trail], [-sd * 0.1, 0.2, -0.25], k);
    const free = sd < 0 ? 'LH' : 'RH';
    if (k > 0.01 && !s.stroke) { P[free] = lv(P[free], [sd * 0.35, 0.55, 0.45], k); }
    P.off = (P.off || 0) - 0.06 * k;
  }
  // 4. split step: a little hop as the opponent strikes
  if (s.split != null) {
    const u = s.split.u ?? s.split, a = s.split.amp ?? 1;
    if (u > -0.2 && u < 0.24) {
      const h = Math.sin(clamp((u + 0.2) / 0.28) * Math.PI) * 0.075 * a; P.off += h;
      const land = Math.max(0, Math.sin(clamp((u - 0.06) / 0.18) * Math.PI));
      P.pel[1] -= land * 0.07 * a;
      if (!s.stroke) { const wd = land * 0.07 * a; P.LF = add(P.LF, [wd, 0, 0]); P.RF = add(P.RF, [-wd, 0, 0]); }
    }
  }
  // 5. head tracks the ball (or the opponent)
  const full = finishPose(P, s.look);
  return s.lefty ? mirror(full) : full;
}

function finishPose(P, look) {
  return {
    off: [0, P.off || 0, 0], pv: P.pv || [0, 0, 0], rr: P.rr || [0, 0, 0],
    pel: P.pel, pr: P.pr, sp: P.sp, ch: P.ch, nk: [0.04, 0, 0], hd: P.hd,
    LH: P.LH, RH: P.RH, LHp: P.LHp, RHp: P.RHp, LHn: P.LHn, RHn: P.RHn,
    LF: P.LF, RF: P.RF, LFp: [0.2, 0, 1], RFp: [-0.2, 0, 1], LFo: P.LFo, RFo: P.RFo, RD: P.RD, RN: P.RN,
    LC: [0, 0], RC: [0, 0], look: look ? look.w : 0, lkT: look ? look.p : [0, 1.4, 3],
  };
}
function mirror(P) {
  const m = (v) => [-v[0], v[1], v[2]], mr = (v) => [v[0], -v[1], -v[2]];
  const o = {};
  for (const k of ['off', 'pv', 'pel', 'lkT']) o[k] = m(P[k]);
  for (const k of ['rr', 'pr', 'sp', 'ch', 'nk', 'hd']) o[k] = mr(P[k]);
  o.LH = m(P.RH); o.RH = m(P.LH); o.LHp = m(P.RHp); o.RHp = m(P.LHp); o.LHn = m(P.RHn); o.RHn = m(P.LHn);
  o.LF = m(P.RF); o.RF = m(P.LF); o.LFp = m(P.RFp); o.RFp = m(P.LFp);
  o.LFo = [-P.RFo[0], P.RFo[1], -P.RFo[2]]; o.RFo = [-P.LFo[0], P.LFo[1], -P.LFo[2]];
  o.LC = P.RC.slice(); o.RC = P.LC.slice(); o.look = P.look;
  if (P.RD) { o.RD = m(P.RD); o.RN = m(P.RN); }
  return o;
}
export { mirror as mirrorTennisPose, sm, clamp, lerp };
