// AI SPORTS — bell choreography (RENDER-FLUENCY). Pure: every actor's root + pose sample is a function of t
// (screenshot-safe, scrub-safe); the viewer owns the robots, stools, gates and applies what this returns.
//
//   breakFrame(F, t, { round, rounds, styles:[s,s], ref0:{x,z,yaw} })      t = 0..20 s of the between-rounds break
//     0-2.5   the bell: stop where they are (get up first if on the mat, clinch lets go), ease off, glove touch / stare
//     2.5-8   walk back to their own corners (planted feet), cornermen come in through the gate with the stool
//     8-15.5  on the stool: corner pose, breathing, the corner working on them
//     15.5-20 up, stool out, walk to the next round's start marks: at t = 20 roots + pose == the fight at round*60
//   resultFrame(F, t, { decision, early, readAt, styles, ref0 })             t from the final bell (decision) or from
//     the result segment start (early finish: the fight state at duration + 6 s, i.e. where the live segment ended)
//     decision: 0-2.5 stop, 2.5-5 acknowledge (embrace / glove touch), 5-10 corners, 10-13 to the centre, ~14 hand raise
//     early:    loser recovers 0.4-2.6, both to the centre 2.6-5, hand raise at 6; t >= 20: celebrate continues
//
// Return: { f: [{ root, s }, { root, s }], ref: { root, s }, crew: [[{ root, s, vis } x2] red, [...] blue],
//           stools: [{ x, y, z, yaw, vis } red, blue], gates: [u for arena gate 0, gate 1], raiseAt, cut }
import { sampleFight, isGround } from './playback.js';
import { CORNERS, GATE_THETAS, APRON_AP, FLOOR_Y } from './arena.js';
import { ACTIONS } from '../sim/actions.js';

export const BREAK_LEN = 20;
const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const sm = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const sm5 = (u) => u * u * u * (u * (u * 6 - 15) + 10);
const sm5d = (u) => 30 * u * u * (u - 1) * (u - 1);
const wrapA = (a) => a - TAU * Math.round(a / TAU);
const lerpA = (a, b, k) => a + wrapA(b - a) * k;
const yawTo = (dx, dz) => Math.atan2(dx, dz);
const RESPECT = new Set(['muay_thai', 'bjj', 'boxer', 'kung_fu', 'counter_striker', 'kickboxer', 'default']);

/** stool spot per corner (0 red, 1 blue): matches arena.stools (inset 0.75 from the corner post), yaw faces the centre */
export function stoolSpot(i) {
  const [cx, cz] = CORNERS[i ? 'blue' : 'red'], l = Math.hypot(cx, cz);
  const x = cx * (1 - 0.75 / l), z = cz * (1 - 0.75 / l);
  return { x, z, yaw: yawTo(-x, -z), ux: -x / Math.hypot(x, z), uz: -z / Math.hypot(x, z) };
}
/** corner gate per corner: red uses arena gate 1 (-3π/4), blue gate 0 (π/4) */
const gateOf = (i) => (i ? 0 : 1);
const gatePt = (i, r) => { const th = GATE_THETAS[gateOf(i)]; return { x: Math.cos(th) * r, z: Math.sin(th) * r }; };

// ------------------------------------------------------------------ the gate steps (arena.js: 4 treads, 1.5 m wide, rise 0.3, run 0.36)
export const CREW_TAIL = 3;                               // s the cornermen keep walking off after the break ends
const STEP_RISE = 0.3, STEP_RUN = 0.36, STEP_TOP = APRON_AP + 0.2, STEP_BASE = APRON_AP + 0.2 + 4 * 0.36, STEP_HALF = 0.85;
const CREW_FAR = 9.7, CREW_GONE = 10.6;                   // the floor, out past the VIP rows, in the gate aisle
/** (distance from the centre along gate i's axis, sideways offset) */
function gateAxis(i, x, z) { const th = GATE_THETAS[gateOf(i)], nx = Math.cos(th), nz = Math.sin(th); return [x * nx + z * nz, -x * nz + z * nx]; }
/** standing height at (x, z) near corner i's gate: canvas / apron 0, the treads as a ramp (the climb pose plants the feet), the floor */
function gateGroundY(i, x, z) {
  const [d, s] = gateAxis(i, x, z);
  if (Math.abs(s) < STEP_HALF && d > APRON_AP - 0.02 && d < STEP_BASE + 0.02) return FLOOR_Y + STEP_RISE * clamp((STEP_BASE - d) / STEP_RUN, 0, 4);
  const on = Math.max(Math.abs(x), Math.abs(z), Math.abs(x + z) * Math.SQRT1_2, Math.abs(x - z) * Math.SQRT1_2);
  return on < APRON_AP + 0.02 ? 0 : FLOOR_Y;
}

// ------------------------------------------------------------------ routes (eased walks with turns, integrated phase)
/** legs: [{ t0, t1, a: {x,z,yaw}, b: {x,z,yaw} }], consecutive. Returns root + walk move with a planted-foot phase. */
function route(legs, t) {
  let phase = 0;
  for (let k = 0; k < legs.length; k++) {
    const L = legs[k], dx = L.b.x - L.a.x, dz = L.b.z - L.a.z, len = Math.hypot(dx, dz), T = Math.max(0.05, L.t1 - L.t0);
    const hd = len > 0.25 ? yawTo(dx, dz) : L.b.yaw;
    const dIn = Math.abs(wrapA(hd - L.a.yaw)), dOut = Math.abs(wrapA(L.b.yaw - hd));
    const tt = Math.min(0.7, T * 0.3);
    const turnSteps = (dIn + dOut) * 0.16;
    if (t >= L.t1 && k < legs.length - 1) { phase += len + turnSteps; continue; }
    const u = clamp((t - L.t0) / T), e = sm5(u);
    const ki = sm((t - L.t0) / tt), ko = sm((t - (L.t1 - tt)) / tt);
    const yaw = lerpA(lerpA(L.a.yaw, hd, ki), L.b.yaw, ko);
    const v = t > L.t0 && t < L.t1 ? len * sm5d(u) / T : 0;
    // turning in place: step the feet (phase + a little walking speed so they lift)
    const tin = t > L.t0 && t < L.t0 + tt ? Math.sin(Math.PI * (t - L.t0) / tt) * Math.min(1, dIn) : 0;
    const tout = t > L.t1 - tt && t < L.t1 ? Math.sin(Math.PI * (t - (L.t1 - tt)) / tt) * Math.min(1, dOut) : 0;
    phase += len * e + dIn * 0.16 * ki + dOut * 0.16 * ko;
    return { x: L.a.x + dx * e, z: L.a.z + dz * e, yaw, v, phase, turning: Math.max(tin, tout), moving: v > 0.02 || tin + tout > 0.05 };
  }
  const L = legs[legs.length - 1];
  return { x: L.b.x, z: L.b.z, yaw: L.b.yaw, v: 0, phase, turning: 0, moving: false };
}
const walkMove = (R) => ({ fwd: Math.max(R.v, 0.4 * R.turning), side: 0, speed: Math.max(R.v, 0.4 * R.turning), phase: R.phase });
const pt = (x, z, yaw) => ({ x, z, yaw });

// ------------------------------------------------------------------ sample helpers
function base(src, t, over) {
  const s = Object.assign({}, src);
  delete s.root; delete s.partner;
  s.time = t; s.action = null; s.react = null; s.gnp = 0; s.cover = 0; s.gpos = null; s.gposFrom = s.gposTo = null;
  s.move = { fwd: 0, side: 0, speed: 0, phase: 0 };
  return Object.assign(s, over || {});
}
const act = (tech, t0, t1, t, extra) => ({ tech, u: clamp((t - t0) / Math.max(1e-3, t1 - t0)), target: null, outcome: null, ...(extra || {}) });

/** 0..T0+: the bell. Stop, get up / let go, step to a polite distance, glove touch / embrace / stare.
 *  Returns per fighter { root, s, end: root at the end of the phase }, plus the time the phase ends. */
function stopPhase(Bs, roots, t, T, styles, ack) {
  // ack: 'touch' | 'embrace' | 'stare' (chosen by the caller), ackT0 = start of the acknowledgement
  const out = [];
  const ground = [0, 1].map(i => isGround(Bs[i].pos) || Bs[i].pos === 'down');
  const clinch = Bs[0].pos === 'clinch' || Bs[1].pos === 'clinch';
  // standing-up schedule
  const upEnd = [0, 1].map(i => {
    const p = Bs[i].pos;
    if (p === 'ground_top') return 1.25;
    if (ground[i]) return 0.3 + 1.4;
    if (clinch) return 0.6;
    return 0.15;
  });
  const ready = Math.max(upEnd[0], upEnd[1]);
  // where they stand once up: along their current axis, at the acknowledgement distance about their midpoint
  const mx = (roots[0].x + roots[1].x) / 2, mz = (roots[0].z + roots[1].z) / 2;
  let ax = roots[1].x - roots[0].x, az = roots[1].z - roots[0].z; const d0 = Math.hypot(ax, az) || 1; ax /= d0; az /= d0;
  const Dk = ack === 'embrace' ? 0.78 : ack === 'touch' ? 1.12 : Math.min(Math.max(d0, 1.5), 2.4);
  const stepT0 = ready + 0.05, stepT1 = stepT0 + 0.75;
  const ackT0 = stepT1 + 0.05, ackDur = ack === 'embrace' ? 2.2 : ack === 'touch' ? 1.4 : 0.9;
  for (let i = 0; i < 2; i++) {
    const R0 = roots[i], sg = i ? 1 : -1;
    const tgt = { x: mx + sg * ax * Dk / 2, z: mz + sg * az * Dk / 2, yaw: yawTo(-sg * ax, -sg * az) };
    // a short eased step to the polite distance, still facing each other (the stand gait steps it)
    const sdx = tgt.x - R0.x, sdz = tgt.z - R0.z, slen = Math.hypot(sdx, sdz), u = clamp((t - stepT0) / (stepT1 - stepT0)), e = sm5(u);
    const R = { x: R0.x + sdx * e, z: R0.z + sdz * e, yaw: lerpA(R0.yaw, tgt.yaw, sm((t - upEnd[i]) / 0.5)), v: t > stepT0 && t < stepT1 ? slen * sm5d(u) / (stepT1 - stepT0) : 0, phase: slen * e };
    let s;
    const src = Bs[i], p = src.pos;
    if (t < upEnd[i] && p === 'ground_top') s = base(src, src.time + t, { pos: 'ground_top', gpos: src.gpos, action: act('top_rise', 0.25, 1.25, t, { outcome: src.gpos }) });
    else if (t < upEnd[i] && ground[i]) s = base(src, src.time + t, { pos: p === 'down' ? 'down' : p, gpos: src.gpos, action: act('stand_up', 0.3, 1.7, t) });
    else if (t < upEnd[i] && p === 'clinch') s = base(src, src.time + t, { pos: 'clinch', react: { kind: 'clinch_off', u: clamp(t / 0.6), strength: 0.5 } });
    else {
      s = base(src, src.time + t, { pos: 'stand', guard: Math.max(0.12, (src.guard ?? 0.6) * (1 - sm((t - 0.1) / 1.2)) * 0.55), wobble: (src.wobble || 0) * (1 - sm(t / 1.5)) });
      const sy = Math.sin(R.yaw), cy = Math.cos(R.yaw);
      // the stand gait: authored local velocity (fwd, side) from the route velocity along its heading
      const vx = slen > 1e-3 ? sdx / slen * R.v : 0, vz = slen > 1e-3 ? sdz / slen * R.v : 0;
      s.move = { fwd: vx * sy + vz * cy, side: -vx * cy + vz * sy, speed: R.v, phase: R.phase };
      if (ack !== 'stare' && t >= ackT0 && t < ackT0 + ackDur) s.action = act(ack === 'embrace' ? 'embrace' : 'glove_touch', ackT0, ackT0 + ackDur, t);
    }
    // root: the bell root until up (ground roots stay where the body is), then the step
    const root = { x: R.x, z: R.z, yaw: t < upEnd[i] ? R0.yaw : R.yaw };
    out.push({ root, s, end: tgt });
  }
  const pd = Math.hypot(out[1].root.x - out[0].root.x, out[1].root.z - out[0].root.z);
  for (let i = 0; i < 2; i++) { out[i].s.partnerDist = pd; out[i].s.partnerPos = out[1 - i].s.pos; out[i].s.partnerAct = out[1 - i].s.action?.tech || null; }
  return { f: out, end: ackT0 + ackDur, ackT0 };
}

function ackFor(styles, rnd, final) {
  const r = [0, 1].map(i => RESPECT.has(styles?.[i] || 'default'));
  if (final) return r[0] || r[1] || rnd > 0.6 ? 'embrace' : 'touch';
  return r[0] && r[1] ? 'touch' : r[0] || r[1] ? (rnd > 0.5 ? 'touch' : 'stare') : 'stare';
}
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; };

// ------------------------------------------------------------------ referee
const REF_N = { x: 3.0, z: 0.0, yaw: -Math.PI / 2 };   // neutral spot: the far side from the hard camera
function refSample(t, pos, move, more) {
  return Object.assign({ time: t, pos, stance: 'orthodox', move: move || { fwd: 0, side: 0 }, action: null, react: null, guard: 0.05, fatigue: 0, damage: 0, wobble: 0, partnerDist: 2.5 }, more || {});
}

// ------------------------------------------------------------------ the break
export function breakFrame(F, t, opts = {}) {
  const round = Math.max(1, opts.round || 1);
  const B = round * (F.roundSecs || 60);
  // R7: the cornermen keep walking off for CREW_TAIL s after the bell (the viewer poses them into the next round)
  const tc = clamp(t, 0, BREAK_LEN + CREW_TAIL);
  t = clamp(t, 0, BREAK_LEN);
  const bell = sampleFight(F, B - 0.02), next = sampleFight(F, B + 0.02);
  const Bs = [bell[0], bell[1]], roots = bell[2];
  const styles = opts.styles || [];
  const ack = ackFor(styles, hash((F.seed || '') + ':' + round), false);
  const stop = stopPhase(Bs, roots, t, 2.5, styles, ack);
  const walkT0 = Math.max(2.5, stop.end + 0.1), walkT1 = Math.max(walkT0 + 3.2, 7.4);
  const SIT0 = Math.max(8.0, walkT1 + 0.45), SIT1 = SIT0 + 0.9, RISE0 = 15.5, RISE1 = 16.4, END = BREAK_LEN;
  const f = [], st = [];
  for (let i = 0; i < 2; i++) {
    const S0 = stoolSpot(i), mark = next[2][i];
    const front = pt(S0.x + S0.ux * 0.12, S0.z + S0.uz * 0.12, S0.yaw);
    st.push(S0);
    const src = Bs[i], fat = src.fatigue || 0;
    // recovery over the break: fatigue eases (the sim restores stamina between rounds)
    const fat2 = fat * (1 - 0.45 * sm((t - SIT1) / (RISE0 - SIT1)));
    let root, s;
    if (t < walkT0) { root = stop.f[i].root; s = stop.f[i].s; }
    else if (t < SIT0) {
      const R = route([{ t0: walkT0, t1: walkT1, a: stop.f[i].end, b: front }], t);
      root = R; s = base(src, B + t, { pos: 'walkout', move: walkMove(R), swag: 0.05, guard: 0, fatigue: fat2, wobble: 0 });
    } else if (t < SIT1) { root = front; s = base(src, B + t, { pos: 'stand', guard: 0, fatigue: fat2, wobble: 0, action: act('sit', SIT0, SIT1, t) }); }
    else if (t < RISE0) { root = front; s = base(src, B + t, { pos: 'corner', guard: 0, fatigue: fat2, wobble: 0 }); }
    else if (t < RISE1) { root = front; s = base(src, B + t, { pos: 'corner', guard: 0, fatigue: fat2, wobble: 0, action: act('rise', RISE0, RISE1, t) }); }
    else {
      // up and out to the marks; the last 0.5 s is the fight's own opening sample (guard comes up)
      const W1 = END - 0.55;
      const R = route([{ t0: RISE1 + 0.05, t1: W1, a: front, b: pt(mark.x, mark.z, mark.yaw) }], t);
      if (t < W1) { root = R; s = base(src, B + t, { pos: 'walkout', move: walkMove(R), swag: 0.15, guard: 0, fatigue: fat2, wobble: 0 }); }
      else {
        root = { x: mark.x, z: mark.z, yaw: mark.yaw };
        const n = next[i]; s = Object.assign({}, n); delete s.root; delete s.partner;
        s.time = B + t; s.guard = (n.guard ?? 0.8) * sm((t - W1) / 0.5); s.action = null; s.react = null;
        s.move = { fwd: 0, side: 0, speed: 0, phase: n.move?.phase || 0 };
      }
    }
    f.push({ root, s });
  }
  const pd = Math.hypot(f[1].root.x - f[0].root.x, f[1].root.z - f[0].root.z);
  for (let i = 0; i < 2; i++) if (t >= walkT0) { f[i].s.partnerDist = pd; f[i].s.partnerPos = f[1 - i].s.pos; f[i].s.partnerAct = null; }

  // ---- cornermen (2 per corner) + stools + gates
  // R7: they no longer pop in at the gate. They start on the arena floor beyond the VIP rows (in the gate aisle), walk
  // to the steps, climb them (planted treads), come through the gate with the stool; at the end they take it back out,
  // walk DOWN the steps and away along the floor (into the first seconds of the next round: CREW_TAIL).
  const crew = [], stools = [];
  for (let i = 0; i < 2; i++) {
    const S0 = st[i], gIn = gatePt(i, 3.85), px = -S0.uz, pz = S0.ux;
    const th = GATE_THETAS[gateOf(i)], gnx = Math.cos(th), gnz = Math.sin(th);
    const gp = (dd, ss, yaw) => pt(gnx * dd - gnz * ss, gnz * dd + gnx * ss, yaw);
    // the side of the stool nearer the gate
    const sg = Math.sign((gIn.x - S0.x) * px + (gIn.z - S0.z) * pz) || 1;
    const inYaw = yawTo(-gnx, -gnz), outYaw = inYaw + Math.PI;
    const place = pt(S0.x + S0.ux * 0.55, S0.z + S0.uz * 0.55, S0.yaw + Math.PI);
    const work = pt(S0.x + S0.ux * 0.85 - px * sg * 0.3, S0.z + S0.uz * 0.85 - pz * sg * 0.3, 0);
    work.yaw = yawTo(S0.x - work.x, S0.z - work.z);
    // beside the stool (away from B), facing it: steps here for the rise, picks the stool up from here
    const aside = pt(S0.x - px * sg * 0.5, S0.z - pz * sg * 0.5, yawTo(px * sg, pz * sg));
    const side = pt(S0.x + S0.ux * 0.4 + px * sg * 0.62, S0.z + S0.uz * 0.4 + pz * sg * 0.62, 0);
    side.yaw = yawTo(S0.x - side.x, S0.z - side.z);
    // lanes on the steps (A on one side, B on the other; the treads are 1.5 m wide)
    const la = -0.33, lb = 0.33;
    const gInA = pt(gIn.x, gIn.z, inYaw), gInB = pt(gIn.x - gnz * 0.2, gIn.z + gnx * 0.2, inYaw);
    // A: carries the stool in, works in front of the fighter, steps aside for the rise, takes the stool out
    const legsA = [
      { t0: 0.45, t1: 1.95, a: gp(CREW_FAR, la, inYaw), b: gp(STEP_BASE + 0.12, la, inYaw) },
      { t0: 1.95, t1: 3.45, a: gp(STEP_BASE + 0.12, la, inYaw), b: gp(STEP_TOP - 0.05, la, inYaw) },
      { t0: 3.45, t1: 4.5, a: gp(STEP_TOP - 0.05, la, inYaw), b: gInA },
      { t0: 4.5, t1: 6.2, a: gInA, b: place },
      { t0: 6.9, t1: 7.6, a: place, b: work },
      { t0: 14.9, t1: 15.7, a: work, b: aside },
      { t0: 16.95, t1: 17.95, a: aside, b: pt(gIn.x, gIn.z, outYaw) },
      { t0: 17.95, t1: 18.6, a: pt(gIn.x, gIn.z, outYaw), b: gp(STEP_TOP - 0.05, la, outYaw) },
      { t0: 18.6, t1: 19.9, a: gp(STEP_TOP - 0.05, la, outYaw), b: gp(STEP_BASE + 0.12, la, outYaw) },
      { t0: 19.9, t1: 22.6, a: gp(STEP_BASE + 0.12, la, outYaw), b: gp(CREW_GONE, la, outYaw) },
    ];
    const legsB = [
      { t0: 0.85, t1: 2.35, a: gp(CREW_FAR, lb, inYaw), b: gp(STEP_BASE + 0.12, lb, inYaw) },
      { t0: 2.35, t1: 3.85, a: gp(STEP_BASE + 0.12, lb, inYaw), b: gp(STEP_TOP - 0.05, lb, inYaw) },
      { t0: 3.85, t1: 4.85, a: gp(STEP_TOP - 0.05, lb, inYaw), b: gInB },
      { t0: 4.85, t1: 6.7, a: gInB, b: side },
      { t0: 16.5, t1: 17.4, a: side, b: pt(gInB.x, gInB.z, outYaw) },
      { t0: 17.4, t1: 18.0, a: pt(gInB.x, gInB.z, outYaw), b: gp(STEP_TOP - 0.05, lb, outYaw) },
      { t0: 18.0, t1: 19.3, a: gp(STEP_TOP - 0.05, lb, outYaw), b: gp(STEP_BASE + 0.12, lb, outYaw) },
      { t0: 19.3, t1: 22.0, a: gp(STEP_BASE + 0.12, lb, outYaw), b: gp(CREW_GONE, lb, outYaw) },
    ];
    const vis = tc < BREAK_LEN + CREW_TAIL - 0.01;
    const mk = (legs, k, extra) => {
      const R = route(legs, tc);
      const carrying = extra.carry || 0;
      const y = gateGroundY(i, R.x, R.z);
      const [dd, ss] = gateAxis(i, R.x, R.z);
      const onSteps = Math.abs(ss) < STEP_HALF && dd > STEP_TOP - 0.2 && dd < STEP_BASE + 0.05;
      let s;
      if (onSteps && R.moving) {
        // heading in = climbing, heading out = going down (k = treads climbed / descended, planted on the treads)
        const down = Math.cos(wrapA(R.yaw - outYaw)) > 0;
        const up = clamp((STEP_BASE - dd) / STEP_RUN, 0, 4);
        s = refSample(B + tc + k * 1.3, 'climb_steps', walkMove(R), { swag: 0, carry: carrying, climb: down ? 4 - up : up, descend: down, rise: STEP_RISE, run: STEP_RUN, steps: 4 });
      } else s = R.moving ? refSample(B + tc + k * 1.3, 'walkout', walkMove(R), { swag: 0, carry: carrying })
        : refSample(B + tc + k * 1.3, 'ref_stand', { fwd: 0, side: 0, speed: 0, phase: R.phase }, extra);
      return { root: { x: R.x, z: R.z, yaw: R.yaw, y }, s, vis };
    };
    const working = tc > SIT0 && tc < 14.9;
    const carryA = (tc < 6.6 || tc > 16.8) ? 1 : 0;
    const cA = mk(legsA, 0, { crouch: working ? 0.9 * sm((tc - SIT0) / 0.6) : 0, sep: working ? 0.5 + 0.5 * Math.sin((tc - SIT0) * 2.1) : 0, carry: carryA });
    if (carryA) cA.s.carry = 1;
    const cB = mk(legsB, 1, { point: tc > SIT1 && tc < 15.3 ? sm(Math.sin((tc - SIT1) * 0.9) * 2) : 0, lean: tc > SIT1 && tc < 15.3 ? 0.6 : 0 });
    crew.push([cA, cB]);
    // the stool: carried (in front of A at waist height), set down 6.2-6.9, picked up 16.9-17.2
    let sx, sz, sy, syaw;
    const fwdOf = (r, d) => [r.x + Math.sin(r.yaw) * d, r.z + Math.cos(r.yaw) * d];
    const ay = cA.root.y || 0;
    if (tc < 6.2 || tc > 16.9) { const [x, z] = fwdOf(cA.root, 0.42); sx = x; sz = z; sy = 0.3 + ay; syaw = cA.root.yaw; }
    else if (tc < 6.9) { const k = sm((tc - 6.2) / 0.7), [x, z] = fwdOf(cA.root, 0.42); sx = x + (S0.x - x) * k; sz = z + (S0.z - z) * k; sy = 0.3 * (1 - k); syaw = lerpA(cA.root.yaw, S0.yaw, k); }
    else if (tc < 16.6) { sx = S0.x; sz = S0.z; sy = 0; syaw = S0.yaw; }
    else { const k = sm((tc - 16.6) / 0.3), [x, z] = fwdOf(cA.root, 0.42); sx = S0.x + (x - S0.x) * k; sz = S0.z + (z - S0.z) * k; sy = 0.3 * k + ay; syaw = lerpA(S0.yaw, cA.root.yaw, k); }
    stools.push({ x: sx, y: sy, z: sz, yaw: syaw, vis });
  }
  const gate = sm((t - 2.5) / 0.8) * (1 - sm((t - 19.25) / 0.75));
  const gates = [gate, gate];

  // ---- referee: steps in between them at the bell (separating), then to the neutral spot; at the end he is there
  const ref0 = opts.ref0 || { x: REF_N.x, z: REF_N.z, yaw: REF_N.yaw };
  const mid = { x: (roots[0].x + roots[1].x) / 2, z: (roots[0].z + roots[1].z) / 2 };
  let ax = roots[1].x - roots[0].x, az = roots[1].z - roots[0].z; const dl = Math.hypot(ax, az) || 1; ax /= dl; az /= dl;
  const sideSg = Math.sign((ref0.x - mid.x) * -az + (ref0.z - mid.z) * ax) || 1;
  const sepSpot = pt(mid.x - az * sideSg * 0.95, mid.z + ax * sideSg * 0.95, yawTo(az * sideSg, -ax * sideSg));
  // he only steps in to separate when they are close (and never sprints to do it)
  const r0p = pt(ref0.x, ref0.z, ref0.yaw ?? yawTo(mid.x - ref0.x, mid.z - ref0.z));
  const goSep = dl < 2.2 && Math.hypot(sepSpot.x - ref0.x, sepSpot.z - ref0.z) < 3.2;
  const sepT1 = 0.1 + Math.max(1.1, Math.hypot(sepSpot.x - ref0.x, sepSpot.z - ref0.z) / 1.5 * 1.6);
  const from = goSep ? sepSpot : r0p, legT0 = Math.max(2.6, stop.end, goSep ? sepT1 + 0.9 : 0);
  const legT1 = legT0 + Math.max(2.4, Math.hypot(REF_N.x - from.x, REF_N.z - from.z) / 1.4 * 1.6);
  const refLegs = goSep ? [{ t0: 0.1, t1: sepT1, a: r0p, b: sepSpot }, { t0: legT0, t1: legT1, a: sepSpot, b: REF_N }] : [{ t0: legT0, t1: legT1, a: r0p, b: REF_N }];
  const RR = route(refLegs, t);
  const refS = RR.v > 0.05 || RR.turning > 0.05 ? refSample(B + t, 'walkout', walkMove(RR), { swag: 0 })
    : refSample(B + t, 'ref_stand', { fwd: 0, side: 0, speed: 0, phase: RR.phase }, { sep: goSep ? sm((t - sepT1 + 0.3) / 0.4) * (1 - sm((t - legT0 + 0.3) / 0.4)) : 0 });
  return { f, ref: { root: { x: RR.x, z: RR.z, yaw: RR.yaw }, s: refS }, crew, stools, gates, stage: t < walkT0 ? 'stop' : t < SIT0 ? 'walk' : t < RISE0 ? 'sit' : 'return', cont: t < 0.35 };
}

// ------------------------------------------------------------------ the result
const CENTRE = [{ x: 0.1, z: -0.8, yaw: -Math.PI / 2 }, { x: 0.1, z: 0.8, yaw: -Math.PI / 2 }];
const REF_C = { x: 0.2, z: 0, yaw: -Math.PI / 2 };
export function resultFrame(F, t, opts = {}) {
  const decision = !opts.early && !['KO', 'TKO', 'SUB'].includes(F.result?.method);
  const winner = F.result?.winner ?? null;
  const styles = opts.styles || [];
  return decision ? decisionFrame(F, t, opts, winner, styles) : earlyFrame(F, t, opts, winner);
}

function raiseSamples(f, t, T, winner, raiseAt, ref) {
  // both stand at the centre marks facing the hard camera, the ref between them; at raiseAt the ref lifts the winner's arm
  const up = sm((t - raiseAt) / 0.5) * (1 - sm((t - raiseAt - 6) / 0.8));   // holds it ~6 s, then lets go
  for (let i = 0; i < 2; i++) {
    const isW = winner === i;
    if (t >= raiseAt + 0.3 && isW) { f[i].s.pos = 'celebrate'; f[i].s.move = { fwd: 0, side: 0, speed: 0, phase: 0 }; }
  }
  // the ref's arm on the winner's side: robot's +X (left) points to +z when facing -x, i.e. blue (1)
  ref.s.raise = up; ref.s.raiseSide = winner == null ? 0 : winner === 1 ? 1 : -1;
}

function decisionFrame(F, t, opts, winner, styles) {
  const B = F.duration;
  const bell = sampleFight(F, B - 0.02);
  const Bs = [bell[0], bell[1]], roots = bell[2];
  const ack = ackFor(styles, hash((F.seed || '') + ':final'), true);
  const stop = stopPhase(Bs, roots, Math.min(t, 6), 2.5, styles, ack);
  const readAt = opts.readAt ?? 10, raiseAt = readAt + 4;
  const C0 = Math.max(5.2, stop.end + 0.2), C1 = Math.max(C0 + 3.4, 9.6), M0 = Math.max(10.2, C1 + 0.4), M1 = M0 + 3.2;
  const f = [];
  for (let i = 0; i < 2; i++) {
    const S0 = stoolSpot(i), corner = pt(S0.x + S0.ux * 0.35, S0.z + S0.uz * 0.35, S0.yaw);
    const src = Bs[i];
    let root, s;
    if (t < C0) { root = stop.f[i].root; s = Object.assign({}, stop.f[i].s, { time: B + t }); if (t > 6) s.action = null; }
    else {
      const R = route([{ t0: C0, t1: C1, a: stop.f[i].end, b: corner }, { t0: M0, t1: M1, a: corner, b: CENTRE[i] }], t);
      root = R;
      s = R.moving ? base(src, B + t, { pos: 'walkout', move: walkMove(R), swag: 0.1, guard: 0, wobble: 0 })
        : base(src, B + t, { pos: 'stand', guard: 0.05, wobble: 0, move: { fwd: 0, side: 0, speed: 0, phase: R.phase } });
    }
    f.push({ root, s });
  }
  const RR = route([
    { t0: 0.1, t1: 1.3, a: pt((opts.ref0 || REF_N).x, (opts.ref0 || REF_N).z, (opts.ref0 || REF_N).yaw ?? -Math.PI / 2), b: REF_N },
    { t0: M0 + 0.3, t1: M1 - 0.2, a: REF_N, b: REF_C },
  ], t);
  const ref = { root: { x: RR.x, z: RR.z, yaw: RR.yaw }, s: RR.moving ? refSample(B + t, 'walkout', walkMove(RR), { swag: 0 }) : refSample(B + t, 'ref_stand', { fwd: 0, side: 0, speed: 0, phase: RR.phase }) };
  if (t >= M1) raiseSamples(f, t, B + t, winner, raiseAt, ref);
  const pd = Math.hypot(f[1].root.x - f[0].root.x, f[1].root.z - f[0].root.z);
  for (let i = 0; i < 2; i++) { f[i].s.partnerDist = pd; f[i].s.partnerPos = f[1 - i].s.pos; }
  return { f, ref, crew: null, stools: null, gates: [0, 0], raiseAt, stage: t < C0 ? 'stop' : t < M0 ? 'corners' : t < raiseAt ? 'centre' : 'raise', cont: t < 0.35 };
}

function earlyFrame(F, t, opts, winner) {
  const T0 = F.duration + 6;
  const end = sampleFight(F, T0);
  const Es = [end[0], end[1]], roots = end[2];
  const raiseAt = 6;
  const f = [];
  for (let i = 0; i < 2; i++) {
    const src = Es[i], p = src.pos, down = p === 'ko' || p === 'down' || isGround(p);
    const upT0 = 0.4, upT1 = down ? 2.6 : 0.6;
    let root, s;
    const R = route([{ t0: Math.max(2.6, upT1), t1: 5.2, a: { x: roots[i].x, z: roots[i].z, yaw: roots[i].yaw }, b: CENTRE[i] }], t);
    if (t < upT1 && down) {
      if (t < upT0) { root = roots[i]; s = base(src, T0 + t, { pos: p, gpos: src.gpos }); }
      else if (p === 'ground_top') { root = roots[i]; s = base(src, T0 + t, { pos: 'ground_top', gpos: src.gpos, action: act('top_rise', upT0, upT0 + 1.0, t, { outcome: src.gpos }) }); }
      else { root = roots[i]; s = base(src, T0 + t, { pos: p === 'ko' ? 'down' : p, gpos: src.gpos, fatigue: 0.9, action: act('stand_up', upT0 + 0.3, upT1, t) }); }
    } else {
      root = R;
      const isW = winner === i;
      if (R.moving) s = base(src, T0 + t, { pos: 'walkout', move: walkMove(R), swag: isW ? 0.6 : 0, guard: 0, wobble: 0 });
      else if (t < 2.6 && isW && p === 'celebrate') s = base(src, T0 + t, { pos: 'celebrate' });
      else s = base(src, T0 + t, { pos: 'stand', guard: 0.05, wobble: 0, move: { fwd: 0, side: 0, speed: 0, phase: R.phase } });
    }
    f.push({ root, s });
  }
  const ref0 = opts.ref0 || REF_N;
  const RR = route([{ t0: 2.4, t1: 5.0, a: pt(ref0.x, ref0.z, ref0.yaw ?? -Math.PI / 2), b: REF_C }], t);
  const ref = { root: { x: RR.x, z: RR.z, yaw: RR.yaw }, s: RR.moving ? refSample(T0 + t, 'walkout', walkMove(RR), { swag: 0 }) : refSample(T0 + t, 'ref_stand', { fwd: 0, side: 0, speed: 0, phase: RR.phase }) };
  if (t >= 5.2) raiseSamples(f, t, T0 + t, winner, raiseAt, ref);
  const pd = Math.hypot(f[1].root.x - f[0].root.x, f[1].root.z - f[0].root.z);
  for (let i = 0; i < 2; i++) { f[i].s.partnerDist = pd; f[i].s.partnerPos = f[1 - i].s.pos; }
  return { f, ref, crew: null, stools: null, gates: [0, 0], raiseAt, stage: t < 2.6 ? 'recover' : t < raiseAt ? 'centre' : 'raise', cont: false };
}

// ------------------------------------------------------------------ the pre-fight cage warm-up (V5)
// warmupFrame(t, { stances, seed }) -> { f, ref, crew, stools, gates }: both fighters loosen up in their own corners
// on a looping ~26 s routine (blue runs 9 s behind red, so they are never in sync): bounce on the toes, a few shadow
// shots angled AWAY from the opponent, a stretch, pace along the fence and back, roll the shoulders. Two cornermen
// stand behind each fighter (one coaching with a pointing hand). Pure function of t, like the rest of this file.
const WU_P = 26;
const WU_SHOTS = [['jab', 'cross', 'hook'], ['jab', 'jab', 'cross'], ['cross', 'hook', 'cross'], ['jab', 'uppercut', 'cross']];
export function warmupFrame(t, opts = {}) {
  const f = [], crew = [];
  for (let i = 0; i < 2; i++) {
    const name = i ? 'blue' : 'red', [cx, cz] = CORNERS[name], l = Math.hypot(cx, cz);
    const ux = -cx / l, uz = -cz / l, px = -uz, pz = ux;              // u: towards the centre, p: along the fence
    const home = pt(cx + ux * 1.25, cz + uz * 1.25, yawTo(ux, uz));
    const off = i ? 9 : 0, cyc = Math.floor((t + off) / WU_P), tl = (t + off) - cyc * WU_P;
    const sg = (cyc + i) % 2 ? 1 : -1;                               // which way he paces / angles this lap
    const ang = (a) => pt(home.x, home.z, home.yaw + a);
    const walkTo = pt(home.x + px * sg * 1.35 + ux * 0.15, home.z + pz * sg * 1.35 + uz * 0.15, 0);
    walkTo.yaw = yawTo(walkTo.x - home.x, walkTo.z - home.z);
    // the routine as route legs (turns in place + the pace); the root is continuous across the loop (home -> home)
    const legs = [
      { t0: 4.0, t1: 4.8, a: home, b: ang(0.62 * sg) },              // turn off the opponent line for the shadow shots
      { t0: 7.6, t1: 8.4, a: ang(0.62 * sg), b: home },
      { t0: 12.2, t1: 14.6, a: home, b: walkTo },                      // pace along the fence ...
      { t0: 14.6, t1: 17.2, a: walkTo, b: pt(home.x, home.z, home.yaw) }, // ... and back
      { t0: 20.0, t1: 20.8, a: home, b: ang(-0.55 * sg) },
      { t0: 23.2, t1: 24.0, a: ang(-0.55 * sg), b: home },
    ];
    const R = route(legs, tl);
    const st = (opts.stances || [])[i] || 'orthodox';
    const T = t + i * 3.7;                                              // per-fighter body clock (bounce / breathing)
    let s;
    if (R.moving && tl > 12 && tl < 17.4) s = refSample(T, 'walkout', walkMove(R), { stance: st, swag: 0.25, guard: 0 });
    else {
      let action = null, guard = 0.55;
      const shots = WU_SHOTS[(cyc * 3 + i) % WU_SHOTS.length];
      const shadow = (t0) => {                                        // three shots, 0.8 s apart, then hands down
        const k = Math.floor((tl - t0) / 0.8), u0 = tl - t0 - k * 0.8;
        if (k < 0 || k >= shots.length) return null;
        const tech = shots[k], d = ACTIONS[tech].dur;
        return u0 < d ? { tech, u: u0 / d, target: 'head', outcome: 'missed' } : null;
      };
      if (tl >= 5.0 && tl < 7.5) { action = shadow(5.0); guard = 0.85; }
      else if (tl >= 8.8 && tl < 11.8) action = act('warm_stretch', 8.8, 11.8, tl);
      else if (tl >= 17.6 && tl < 19.8) action = act('warm_shake', 17.6, 19.8, tl);
      else if (tl >= 21.0 && tl < 23.0) { action = shadow(21.0); guard = 0.85; }
      else guard = 0.5 + 0.1 * Math.sin(tl * 0.9);
      s = refSample(T, 'stand', { fwd: 0, side: 0, speed: 0, phase: R.phase }, { stance: st, guard, action, partnerDist: 1.3 });
    }
    f.push({ root: { x: R.x, z: R.z, yaw: R.yaw }, s });
    // cornermen: behind him by the fence, facing him; A coaches (points + leans in now and then), B watches
    const ce = [];
    for (let j = 0; j < 2; j++) {
      const sd = j ? -1 : 1;
      const x = cx + ux * 0.55 + px * sd * 0.62, z = cz + uz * 0.55 + pz * sd * 0.62;
      const yaw = yawTo(R.x - x, R.z - z);
      const coach = j === 0 && Math.sin((t + i * 5) * 0.55) > 0.35;
      ce.push({ root: { x, z, yaw }, s: refSample(T + j * 1.3, 'ref_stand', { fwd: 0, side: 0, speed: 0, phase: 0 }, coach ? { point: sm(Math.sin((t + i * 5) * 0.55) * 3 - 1), lean: 0.5 } : {}), vis: true });
    }
    crew.push(ce);
  }
  const ref = { root: { x: 3.0, z: -1.4, yaw: Math.atan2(-3.0, 1.4) }, s: refSample(t, 'ref_stand', { fwd: 0, side: 0, speed: 0, phase: 0 }) };
  return { f, ref, crew, stools: [{ vis: false }, { vis: false }], gates: [0, 0] };
}
