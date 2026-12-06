// AI SPORTS — the walkouts (60 s, UFC order: BLUE first 0–24, RED 24–48, then the referee's instructions + face-off).
// Pure choreography: every actor's root, pose sample and the broadcast camera are functions of t (screenshot-safe,
// scrub-safe). The viewer owns the robots / props / lights and applies what this returns.
//
//   const W = buildWalkout({ title, champ: [bool, bool], stance: [s, s], taunt: [t, t] })
//   W.actors(t)          -> { f: [red, blue], ref, crew: [[e,e,e] red, [e,e,e] blue] }  each { x, y, z, yaw, vis, s: sample-extras }
//   W.gate(t)            -> 0..1 the tunnel-side cage door
//   W.cues               -> pyro cues [{ at, dur, kind, p:[x,y,z], h, color }]
//   W.light(t)           -> { house, corner (0/1/null), follow (0/1/null), aisle 0..1, focus: {x,z,k}|null, exc }
//   W.camera(t, heads, aspect, mode) -> { pos:[x,y,z], tgt:[x,y,z], fov, shot }
//   W.shotAt(t)          -> shot name (for overlays / tests)
import { TUNNEL_THETA, CORNERS, FLOOR_Y, APRON_AP } from './arena.js';

export const WALK_LEN = 60;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const lerp = (a, b, u) => a + (b - a) * u;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const octNorm = (x, z) => Math.max(Math.abs(x), Math.abs(z), Math.abs(x + z) * Math.SQRT1_2, Math.abs(x - z) * Math.SQRT1_2);

// aisle frame: d = distance from the cage centre along the walkway, s = sideways (+ = counter-clockwise)
const NX = Math.cos(TUNNEL_THETA), NZ = Math.sin(TUNNEL_THETA), TX = -NZ, TZ = NX;
export const aisle = (d, s = 0) => [NX * d + TX * s, NZ * d + TZ * s];
const toAisle = (x, z) => [x * NX + z * NZ, x * TX + z * TZ];
export const STEPS = { rise: 0.3, run: 0.36, base: 7.34, n: 4, half: 0.75 };

/** standing height at (x,z): the steps (a continuous ramp for the root; the climb pose plants the feet on the treads), apron/canvas, arena floor */
export function groundY(x, z) {
  const [d, s] = toAisle(x, z);
  if (Math.abs(s) < STEPS.half + 0.15 && d > APRON_AP - 0.02 && d < STEPS.base + 0.02) return FLOOR_Y + STEPS.rise * clamp((STEPS.base - d) / STEPS.run, 0, STEPS.n);
  return octNorm(x, z) < APRON_AP + 0.02 ? 0 : FLOOR_Y;
}
const climbK = (x, z) => { const d = toAisle(x, z)[0]; return clamp((STEPS.base - d) / STEPS.run, 0, STEPS.n + 0.6); };

// ---- timeline (local seconds of one walk) and spots
export const BASE = [24, 0];                       // walk start per corner (0 red, 1 blue): blue walks first
export const T = { EMERGE: 2.0, MOUTH: 5.6, POSE: 7.2, ARRIVE: 9.3, CHECK: 10.2, GLOVE: 12.2, CHECKED: 15.4, BASE: 16.0, TOP: 18.2, APRON: 18.9, IN: 19.9, SETTLE: 21.5 };
const D = { TUN: 15.2, MOUTH: 10.4, CHECK: 8.05, TOP: 5.9, GATE: 5.0, INSIDE: 3.85 };
const REF_SPOT = aisle(7.8, 0.95), REF_WAIT = aisle(8.25, 1.0);
const AX = (() => { const dx = CORNERS.blue[0] - CORNERS.red[0], dz = CORNERS.blue[1] - CORNERS.red[1], l = Math.hypot(dx, dz); return [dx / l, dz / l]; })();
const PERP = [AX[1], -AX[0]];                      // the referee's side of the face-off (+x, away from the hard cam)
const FACE = [[-AX[0] * 0.47, -AX[1] * 0.47], [AX[0] * 0.47, AX[1] * 0.47]];
const REF_I = [PERP[0] * 0.95, PERP[1] * 0.95], REF_END = [PERP[0] * 1.9 - AX[0] * 0.3, PERP[1] * 1.9 - AX[1] * 0.3];
const cornerSpot = (c, inset) => { const [x, z] = c ? CORNERS.blue : CORNERS.red, l = Math.hypot(x, z); return [x * (1 - inset / l), z * (1 - inset / l)]; };
export const GATE_WIN = [[41.2, 42.0, 45.7, 46.5], [17.2, 18.0, 20.3, 21.1]];   // per corner: open..opened, close..closed

// ---- keyframe paths: [t, x, z] linear, then a triangular smoothing window (continuous velocity, eased starts/stops)
function lin(K, t) {
  if (t <= K[0][0]) return [K[0][1], K[0][2]];
  for (let i = 0; i < K.length - 1; i++) {
    const a = K[i], b = K[i + 1];
    if (t < b[0]) { const u = (t - a[0]) / Math.max(1e-6, b[0] - a[0]); return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]; }
  }
  const l = K[K.length - 1]; return [l[1], l[2]];
}
const SW = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1], SWW = SW.map(k => 1 - Math.abs(k) * 0.8), SWS = SWW.reduce((a, b) => a + b, 0);
function smooth(K, t, w = 0.32) {
  let x = 0, z = 0;
  for (let i = 0; i < SW.length; i++) { const p = lin(K, t + SW[i] * w); x += p[0] * SWW[i]; z += p[1] * SWW[i]; }
  return [x / SWS, z / SWS];
}
/** an actor path: position, velocity, cumulative distance (phase) and a facing rule */
function makeTrack(K, face, w = 0.32) {
  const hz = 20, n = WALK_LEN * hz + 1, cum = new Float32Array(n);
  let [px, pz] = smooth(K, 0, w);
  for (let i = 1; i < n; i++) { const [x, z] = smooth(K, i / hz, w); cum[i] = cum[i - 1] + Math.hypot(x - px, z - pz); px = x; pz = z; }
  const phaseAt = (t) => { const f = clamp(t, 0, WALK_LEN) * hz, i = Math.min(n - 2, Math.floor(f)); return cum[i] + (cum[i + 1] - cum[i]) * (f - i); };
  const rawYaw = (t) => {
    const [x, z] = smooth(K, t, w), [x1, z1] = smooth(K, t + 0.06, w), [x0, z0] = smooth(K, t - 0.06, w);
    const vx = (x1 - x0) / 0.12, vz = (z1 - z0) / 0.12, sp = Math.hypot(vx, vz);
    const f = face(t, x, z), vy = Math.atan2(vx, vz);
    if (!f) return sp > 0.05 ? vy : Math.atan2(-x, -z);
    const fy = Math.atan2(f.x - x, f.z - z);
    if (f.force || sp < 0.05) return fy;
    return fy + wrap(vy - fy) * clamp((sp - 0.15) / 0.45, 0, 1);
  };
  return {
    pos(t) { const [x, z] = smooth(K, t, w); return { x, z }; },
    at(t) {
      const [x, z] = smooth(K, t, w), [x1, z1] = smooth(K, t + 0.05, w), [x0, z0] = smooth(K, t - 0.05, w);
      const vx = (x1 - x0) / 0.1, vz = (z1 - z0) / 0.1;
      // yaw: averaged unit vectors over a short window (no snapping when the facing rule switches)
      let sx = 0, sz = 0;
      for (const k of [-0.24, -0.12, 0, 0.12, 0.24]) { const y = rawYaw(t + k), wgt = 1 - Math.abs(k) * 2; sx += Math.sin(y) * wgt; sz += Math.cos(y) * wgt; }
      const yaw = Math.atan2(sx, sz), s = Math.sin(yaw), c = Math.cos(yaw);
      return { x, z, yaw, speed: Math.hypot(vx, vz), move: { fwd: vx * s + vz * c, side: -vx * c + vz * s, speed: Math.hypot(vx, vz), phase: phaseAt(t) } };
    },
  };
}
const towards = (x, z, force = false) => ({ x, z, force });

const TAUNT = (style) => (['brawler', 'pressure', 'wrestler'].includes(style) ? 'wide' : ['boxer', 'counter_striker'].includes(style) ? 'showboat' : 'beckon');
export const tauntFor = TAUNT;

export function buildWalkout(info = {}) {
  const champ = info.champ || [false, false], title = !!info.title;
  const belt = [title && champ[0], title && champ[1]];
  const tracks = {}, poseFns = {};

  // ---------------- fighters
  for (const c of [0, 1]) {
    const B = BASE[c], P = (u, d, s = 0) => [B + u, ...aisle(d, s)];
    const K = [P(-30, D.TUN), P(T.EMERGE, D.TUN), P(T.MOUTH, D.MOUTH), P(T.POSE, D.MOUTH), P(T.ARRIVE, D.CHECK, -0.05), P(T.CHECKED, D.CHECK, -0.05),
      P(T.BASE, STEPS.base + 0.02, 0), P(T.TOP, D.TOP), P(T.APRON, D.GATE), P(T.IN, D.INSIDE)];
    const fo = FACE[c], back = [fo[0] * 1.9, fo[1] * 1.9], home = info.start?.[c] ? [info.start[c].x, info.start[c].z] : cornerSpot(c, 1.25);   // the fight's opening marks (seamless walkout -> fight)
    if (c === 1) {
      const sp = cornerSpot(1, 1.0);
      K.push([B + T.SETTLE, sp[0], sp[1]], [27, sp[0] - 0.55, sp[1] - 0.35], [30, sp[0] - 0.6, sp[1] - 0.4], [33.5, sp[0] + 0.05, sp[1] - 0.15], [37, sp[0] + 0.1, sp[1] - 0.2],
        [40.5, sp[0] - 0.45, sp[1] - 0.45], [44, sp[0] - 0.4, sp[1] - 0.45], [46.5, sp[0] - 0.05, sp[1] - 0.1], [48, sp[0] - 0.05, sp[1] - 0.1]);
    } else {
      K.push([45.9, 2.1, 0.45], [47.7, 0.75, -2.25], [48.1, 0.75, -2.25]);
    }
    K.push([50.4, fo[0], fo[1]], [56.0, fo[0], fo[1]], [56.9, back[0], back[1]], [59.4, home[0], home[1]], [60, home[0], home[1]]);
    const opp = (t) => tracks['f' + (1 - c)].pos(t);
    const face = (t, x, z) => {
      const u = t - B;
      if (u < T.EMERGE) return towards(0, 0);
      if (u > T.ARRIVE - 0.4 && u < T.CHECKED) return towards(REF_SPOT[0], REF_SPOT[1], u > T.ARRIVE);
      if (t >= 48 && t < 56.9) { const o = opp(Math.min(t, 50.4)); return towards(o.x, o.z, t >= 50.0); }
      if (t >= 59.2) return towards(0, 0);
      if (octNorm(x, z) < 4.3) return towards(0, 0);
      return null;
    };
    tracks['f' + c] = makeTrack(K, face);
    poseFns['f' + c] = (t, A) => {
      const u = t - B, st = {};
      if (t < B - 0.3) { st.vis = false; st.pos = 'stand'; st.guard = 0.1; return st; }
      st.vis = true;
      if (u < T.EMERGE) { st.pos = 'stand'; st.guard = 0.15; }
      else if (u < T.MOUTH) { st.pos = 'walkout'; st.swag = 1; }
      else if (u < T.POSE) { st.pos = 'swagger'; st.u = (u - T.MOUTH) / (T.POSE - T.MOUTH); }
      else if (u < T.CHECK) { st.pos = 'walkout'; st.swag = 0.9; }
      else if (u < T.GLOVE) { st.pos = 'glove_check'; st.u = (u - T.CHECK) / (T.GLOVE - T.CHECK); }
      else if (u < T.CHECKED) { st.pos = 'pat_down'; st.u = (u - T.GLOVE) / (T.CHECKED - T.GLOVE); }
      else if (u < T.BASE - 0.15) { st.pos = 'walkout'; st.swag = 0.4; }
      else if (u < T.TOP + 0.1) { st.pos = 'climb_steps'; st.climb = climbK(A.x, A.z); }
      else if (u < T.APRON) { st.pos = 'walkout'; st.swag = 0.5; }
      else if (u < T.IN) { st.pos = 'gate_duck'; st.u = (u - T.APRON) / (T.IN - T.APRON); }
      else if (u < T.SETTLE + 0.2) { st.pos = 'walkout'; st.swag = 0.8; }
      else if (t < 48) {
        if (c === 0 && t < 47.8) { st.pos = 'walkout'; st.swag = 1.1; st.arms = t > 44.4 ? 'fist' : null; }
        else if (A.speed > 0.35 && t < 48) { st.pos = 'stand'; st.guard = 0.5; }
        else { st.pos = 'stand'; st.guard = 0.6; st.shadow = true; }
      }
      else if (t < 50.4) { st.pos = 'walkout'; st.swag = 0.7; }
      else if (t < 56.0) { st.pos = 'faceoff'; }
      else if (t < 56.9) { st.pos = 'stand'; st.guard = 0.35; }
      else if (t < 59.4) { st.pos = 'walkout'; st.swag = 0.5; }
      else { st.pos = 'stand'; st.guard = 0.7; }
      return st;
    };
  }

  // ---------------- referee
  {
    const KR = [[0, ...REF_SPOT], [15.6, ...REF_SPOT], [16.5, ...REF_WAIT], [32.4, ...REF_WAIT], [33.4, ...REF_SPOT], [39.6, ...REF_SPOT], [40.6, ...aisle(7.95, 0.75)],
      [42.3, ...aisle(STEPS.base + 0.02, 0)], [44.0, ...aisle(D.TOP, 0)], [44.6, ...aisle(D.GATE, 0)], [45.5, ...aisle(D.INSIDE, 0)], [47.7, ...REF_I], [56.6, ...REF_I], [57.9, ...REF_END], [60, ...REF_END]];
    const face = (t, x, z) => {
      if (t < 15.6) { const f = tracks.f1.pos(t); return towards(f.x, f.z, true); }
      if (t < 33.0) { const f = tracks.f1.pos(t); return towards(f.x, f.z); }
      if (t < 40.4) { const f = tracks.f0.pos(t); return towards(f.x, f.z, t > 33.5); }
      if (t >= 47.2 && t < 58.2) return towards(0, 0, t > 56.4);
      if (t >= 58.2) return towards(0, 0);
      return null;
    };
    tracks.ref = makeTrack(KR, face);
    poseFns.ref = (t, A) => {
      const st = { vis: true, swag: 0 };
      const chk = (a) => t >= a && t < a + 5.2;
      if (chk(10.2)) { st.pos = 'ref_check'; st.u = (t - 10.2) / 5.2; st.who = 1; }
      else if (chk(34.2)) { st.pos = 'ref_check'; st.u = (t - 34.2) / 5.2; st.who = 0; }
      else if (t >= 42.2 && t < 44.1) { st.pos = 'climb_steps'; st.climb = climbK(A.x, A.z); }
      else if (t >= 44.6 && t < 45.5) { st.pos = 'gate_duck'; st.u = (t - 44.6) / 0.9; }
      else if (t >= 47.8 && t < 56.6) { st.pos = 'ref_instructions'; st.u = (t - 47.8) / 8.8; }
      else if (A.speed > 0.2) { st.pos = 'walkout'; }
      else { st.pos = 'stand'; st.guard = 0.05; }
      return st;
    };
  }

  // ---------------- the entourage: flag bearer, coach, cornerman (or the belt carrier, out in front, for a champion)
  const STOP = [[9.0, -1.35], [9.3, 0.6], [9.75, -0.45]], STOP_BELT = [7.75, -1.15];
  const OFF = [[1.05, -0.72], [1.0, 0.7], [1.85, -0.05]], OFF_BELT = [-2.0, -0.95];
  const BLUE_END = [1.13, 1.25, 1.37].map(a => [Math.cos(a) * 6.5, Math.sin(a) * 6.5]);
  for (const c of [0, 1]) {
    const B = BASE[c];
    for (let j = 0; j < 3; j++) {
      const isBelt = j === 2 && belt[c];
      const off = isBelt ? OFF_BELT : OFF[j], stop = isBelt ? STOP_BELT : STOP[j], lag = 0.2 + j * 0.12;
      const P = (u, d, s) => [B + u + lag, ...aisle(d + off[0], s + off[1])];
      const K = [P(-30, D.TUN, 0), P(T.EMERGE, D.TUN, 0), P(T.MOUTH, D.MOUTH, 0), P(T.POSE, D.MOUTH, 0), P(T.ARRIVE - 1.0, D.CHECK + 0.9, -0.05)];
      K.push([B + T.ARRIVE + 0.5 + j * 0.2, ...aisle(...stop)]);
      if (c === 1) {
        const e = BLUE_END[j];
        K.push([B + 20.8 + j * 0.3, ...aisle(...stop)], [B + 22.3 + j * 0.3, ...aisle(9.1, 1.95 + j * 0.25)], [B + 24.8 + j * 0.35, e[0], e[1]], [60, e[0], e[1]]);
      }
      const face = (t, x, z) => {
        const u = t - B;
        if (u < T.EMERGE) return towards(0, 0);
        const f = tracks['f' + c].pos(Math.min(t, B + T.IN + 0.5));
        if (u > T.ARRIVE) return towards(f.x, f.z);
        return null;
      };
      const id = 'e' + c + j;
      tracks[id] = makeTrack(K, face);
      poseFns[id] = (t, A) => {
        const u = t - B, st = { vis: t >= B - 0.3, pos: 'walkout', swag: j === 1 ? 0.45 : 0.3 };
        const moving = A.speed > 0.25;
        if (isBelt) st.arms = 'belt';
        else if (j === 0) st.arms = 'banner';
        else if (j === 1) st.arms = moving ? (Math.floor(t / 2.6) % 2 ? 'clap' : null) : (u > T.IN ? 'fist' : 'clap');
        else st.arms = moving ? (Math.floor(t / 3.1 + 1) % 3 === 0 ? 'clap' : null) : 'clap';
        if (u < T.EMERGE - 0.2) { st.pos = 'stand'; st.guard = 0.05; st.arms = j === 0 ? 'banner' : isBelt ? 'belt' : null; }
        return st;
      };
    }
  }

  function actors(t) {
    const one = (id) => { const A = tracks[id].at(t); const s = poseFns[id](t, A); return { x: A.x, z: A.z, y: groundY(A.x, A.z), yaw: A.yaw, speed: A.speed, move: A.move, vis: s.vis !== false, s }; };
    return { f: [one('f0'), one('f1')], ref: one('ref'), crew: [[one('e00'), one('e01'), one('e02')], [one('e10'), one('e11'), one('e12')]] };
  }

  function gate(t) {
    let o = 0;
    for (const [a, b, c2, d] of GATE_WIN) o = Math.max(o, sstep(a, b, t) * (1 - sstep(c2, d, t)));
    return o;
  }

  // ---------------- pyro cues
  const COL = [[3.2, 0.55, 0.5], [0.6, 1.25, 3.3]];
  const cues = [];
  for (const c of [0, 1]) {
    const B = BASE[c], big = champ[c], col = COL[c], at = (x, z, y = FLOOR_Y) => [x, y, z];
    for (const s of [-1, 1]) cues.push({ at: B + 0.2, dur: 2.6, kind: 'fountain', p: at(...aisle(10.75, s * 1.9)), h: 1.25, color: col });
    for (const s of [-1, 1]) cues.push({ at: B + 1.9, dur: big ? 1.1 : 0.7, kind: 'flame', p: at(...aisle(11.0, s * 1.35)), h: big ? 1.3 : 0.9 });
    if (big) for (const s of [-1, 1]) cues.push({ at: B + 2.6, dur: 0.9, kind: 'flame', p: at(...aisle(10.9, s * 2.6)), h: 1.5 });
    for (const d of big ? [8.2, 9.5, 10.8] : [8.6, 10.2]) for (const s of [-1, 1]) cues.push({ at: B + T.MOUTH + 0.1, dur: 1.7, kind: 'fountain', p: at(...aisle(d, s * 1.08)), h: big ? 1.0 : 0.8, color: null });
    if (big) cues.push({ at: B + T.MOUTH + 0.1, dur: 0.1, kind: 'flash', a: 0.18 });
    for (const s of [-1, 1]) cues.push({ at: B + T.TOP - 0.1, dur: 2.0, kind: 'fountain', p: at(...aisle(5.55, s * 0.95), 0.02), h: 0.85, color: col });
    if (big) for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4, r = APRON_AP - 0.3; cues.push({ at: B + T.IN + 0.3, dur: 2.2, kind: 'fountain', p: [Math.cos(a) * r, 0.02, Math.sin(a) * r], h: 0.9, color: k % 2 ? col : null }); }
  }
  for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4, r = APRON_AP - 0.3; cues.push({ at: 56.4, dur: 2.4, kind: 'fountain', p: [Math.cos(a) * r, 0.02, Math.sin(a) * r], h: 0.95, color: null }); }

  // ---------------- lights / crowd
  function light(t) {
    const c = t < 24 ? 1 : t < 48 ? 0 : null, u = c == null ? 0 : t - BASE[c];
    const walking = c != null && u > 1.2 && u < T.IN + 0.4;
    const f = c != null ? tracks['f' + c].at(t) : null;
    const house = c == null ? 0.3 + 0.7 * sstep(47.6, 50.0, t) : 0.3;
    return {
      house, corner: c, follow: walking ? c : null,
      aisle: c == null ? 0 : sstep(0, 1.2, u) * (1 - sstep(T.IN, T.IN + 2.5, u)),
      mouth: c == null ? 0 : 0.35 * sstep(0, 0.6, u) * (1 - sstep(6.5, 8.5, u)),
      focus: walking && f ? { x: f.x, z: f.z, k: sstep(1.2, 2.5, u) * (1 - sstep(T.APRON, T.IN + 0.4, u)) } : null,
      exc: c == null ? (t < 50 ? 0.55 : t < 56 ? 0.7 : 0.85) : u < 1 ? 0.45 : u < T.IN ? 0.62 + (champ[c] ? 0.1 : 0) : 0.72,
    };
  }

  // ---------------- cameras
  function shotAt(t) {
    if (t >= 48) return t < 50.4 ? ['cagewide', 48] : t < 53.2 ? ['twoshot', 50.4] : t < 54.6 ? ['single0', 53.2] : t < 56.0 ? ['single1', 54.6] : ['corners', 56.0];
    const c = t < 24 ? 1 : 0, B = BASE[c], u = t - B;
    const L = [[0, 'tunnel'], [2.6, 'steadicam'], [5.8, 'highwide'], [7.4, 'sidetrack'], [9.6, 'check'], [15.4, 'steps'], [18.6, 'gate'], [20.4, 'incage']];
    let k = 0; while (k < L.length - 1 && u >= L[k + 1][0]) k++;
    return [L[k][1] + c, B + L[k][0]];
  }
  const hh = (t) => Math.sin(t * 1.13) * 0.03 + Math.sin(t * 2.71 + 1.3) * 0.014 + Math.sin(t * 4.3 + 0.4) * 0.006;
  const vfov = (half, dist, aspect) => { const hf = 2 * Math.atan(half / Math.max(0.1, dist)); return 2 * Math.atan(Math.tan(hf / 2) / aspect) * 180 / Math.PI; };
  /** heads: (i) -> [x,y,z] of fighter i's head ('ref' -> the referee). mode: 'auto' | 'wide' | 'red' | 'blue' | 'top' */
  function camera(t, heads, aspect = 16 / 9, mode = 'auto') {
    const A = actors(t);
    const out = (pos, tgt, fov, shot) => ({ pos, tgt, fov: clamp(fov, 8, 70), shot });
    if (mode === 'top') { const f = A.f[t < 24 ? 1 : 0]; const m = t >= 48 ? [0, 0] : [f.x, f.z]; return out([m[0] - 2.2, 9.5, m[1] + 0.4], [m[0], 0, m[1]], 36, 'top'); }
    if (mode === 'red' || mode === 'blue') {
      const i = mode === 'blue' ? 1 : 0, f = A.f[i], h = heads(i);
      const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
      const p = [f.x + fx * 2.6 + fz * 0.5, h[1] - 0.05, f.z + fz * 2.6 - fx * 0.5];
      return out(p, [h[0], h[1] - 0.2, h[2]], vfov(0.8, 2.7, aspect), 'follow');
    }
    const at3 = (d, s, y) => { const p = aisle(d, s); return [p[0], y, p[1]]; };
    if (mode === 'wide') return t >= 48 ? out([-9, 5, -2.2], [0.2, 0.9, 0], 30, 'wide') : out(at3(3.5, -12.5, 7.2), at3(6, 0, -0.2), 38, 'wide');
    const [shot, t0] = shotAt(t), st = t - t0, c = +shot.slice(-1), name = isNaN(c) ? shot : shot.slice(0, -1);
    const F = A.f[isNaN(c) ? 0 : c], H = heads(isNaN(c) ? 0 : c);
    const [dF] = toAisle(F.x, F.z);
    switch (name) {
      case 'tunnel': {   // looking up the aisle into the tunnel mouth: the pyro, then the fighter appears in the haze
        const p = aisle(7.05 + st * 0.12, -1.05), g = aisle(12.6, 0.2);
        return out([p[0], FLOOR_Y + 1.05 + st * 0.06, p[1]], [g[0], FLOOR_Y + 1.5 - st * 0.03, g[1]], 46 - st * 2.2, shot);
      }
      case 'steadicam': { // walking backwards ahead of the fighter, on his face
        const p = aisle(dF - 3.1 + hh(t * 1.7) * 2, 0.35 + hh(t + 3) * 3);
        return out([p[0], H[1] + 0.05 + hh(t * 2.3) * 1.5, p[1]], [H[0], H[1] - 0.32 + hh(t * 1.9 + 2), H[2]], vfov(1.05, 3.1, aspect), shot);
      }
      case 'highwide': {  // high and wide across the arena: the aisle lined with phones, the cage in the foreground
        const p = aisle(2.0 - st * 0.25, -12.8), g = aisle(Math.min(dF, 10.4) - 1.2, 0.3);
        return out([p[0], 7.4 - st * 0.12, p[1]], [g[0], -0.5, g[1]], 30, shot);
      }
      case 'sidetrack': { // tracking alongside the aisle, the crowd leaning in behind him
        const p = aisle(Math.max(9.45, dF + 0.15), 2.5);
        const d = Math.hypot(p[0] - F.x, p[1] - F.z);
        return out([p[0], FLOOR_Y + 1.65 + hh(t) * 0.8, p[1]], [F.x, H[1] - 0.4, F.z], vfov(1.25, d, aspect), shot);
      }
      case 'check': {     // the referee's check: a close on the gloves that widens for the pat-down and the scanner
        // from up on the steps, looking back up the aisle: both in profile, the team and the crowd behind
        const R = A.ref, m = [(F.x + R.x) / 2, (F.z + R.z) / 2], e = sstep(2.4, 3.6, st);
        const p = [m[0] - NX * lerp(2.0, 2.3, e) + TX * lerp(0.1, -0.35, e), m[1] - NZ * lerp(2.0, 2.3, e) + TZ * lerp(0.1, -0.35, e)];
        const ty = FLOOR_Y + lerp(1.15, 1.3, e);
        const d = Math.hypot(p[0] - m[0], p[1] - m[1]);
        return out([p[0], FLOOR_Y + lerp(1.45, 1.75, e) + hh(t) * 0.4, p[1]], [m[0], ty, m[1]], vfov(lerp(1.4, 1.85, e), d, aspect), shot);
      }
      case 'steps': {     // from the apron looking down the steps: he climbs toward the lens
        const p = aisle(5.3, -1.3);
        const d = Math.hypot(p[0] - H[0], p[1] - H[2]);
        return out([p[0], 1.6, p[1]], [H[0], H[1] - 0.35, H[2]], vfov(1.05, Math.max(1.2, d), aspect), shot);
      }
      case 'gate': {      // inside the cage on a jib: the door swings, he ducks in
        const p = aisle(1.2, c ? 0.95 : -0.95), g = aisle(4.55, -0.05);
        return out([p[0], 2.45, p[1]], [lerp(g[0], H[0], 0.5), lerp(1.0, H[1] - 0.3, 0.5), lerp(g[1], H[2], 0.5)], 40, shot);
      }
      case 'incage': {    // across the cage from him (Vince's introduction)
        let dx = -F.x, dz = -F.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const p = [F.x + dx * 4.2 + dz * 0.6, 2.5, F.z + dz * 4.2 - dx * 0.6];
        return out(p, [F.x, H[1] - 0.55, F.z], vfov(1.7, 4.2, aspect), shot);
      }
      case 'cagewide': return out([-9.0 + st * 0.3, 5.0 - st * 0.1, -2.2], [0.2, 0.9, 0], 30, shot);
      case 'twoshot': {   // profile two-shot, nose to nose (the referee is on the far side)
        const p = [-PERP[0] * 4.6, 1.95, -PERP[1] * 4.6];
        return out(p, [0, 1.45, 0], vfov(1.3 - st * 0.07, 4.6, aspect), shot);
      }
      case 'single': {    // over the opponent's shoulder onto this fighter's face
        const O = heads(1 - c), me = H;
        let dx = O[0] - me[0], dz = O[2] - me[2]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const side = c ? 1 : -1;
        const p = [O[0] + dx * 1.6 + dz * 0.62 * side, O[1] + 0.05, O[2] + dz * 1.6 - dx * 0.62 * side];
        const d = Math.hypot(p[0] - me[0], p[2] - me[2]);
        return out(p, [me[0], me[1] - 0.2, me[2]], vfov(0.72, d, aspect), shot);
      }
      case 'corners': default: {
        const k = Math.min(1, st / 4);
        return out([-7.2 + 1.2 * k, 4.6 - 0.6 * k, 0.6], [0.3, 1.0, 0], 40 - 4 * k, 'corners');
      }
    }
  }

  return { actors, gate, cues, light, camera, shotAt: (t) => shotAt(t)[0], belt, champ, title };
}
