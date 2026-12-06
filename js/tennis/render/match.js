// TENNIS-RENDER: MatchData -> replay plan (pure, no THREE). Builds, per point:
//  - contact points (the measured racket-head position of the stroke the player plays, at the shot's from[x,z])
//  - ball path segments (toss, flights with gravity/spin through the net clearance, bounces, hops, rolls, held)
//  - each player's movement plan (keys: positions + facing) and action windows (strokes, split steps, rituals,
//    towel, bench, celebrations, handshake)
//  - score at any time, key moments (for the channel + replays)
// Court: metres, origin = centre, x across, z along (baselines at +-11.885), y up.
import { strokeSpan, RITUAL, TOSS } from './strokes.js';

export const COURT = { BL: 11.885, SV: 6.4, HW: 4.115, HWD: 5.485, NET_C: 0.914, NET_P: 1.07, POST: 6.4, R: 0.033 };
const G = 9.81, R = COURT.R;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const netH = (x) => COURT.NET_C + (COURT.NET_P - COURT.NET_C) * Math.min(1, (x / COURT.POST) ** 2);
const sign = (v, d = 1) => (v > 0 ? 1 : v < 0 ? -1 : d);
const hyp = (a, b) => Math.hypot(a, b);

// ---------------------------------------------------------------- tolerant input
function normShot(s) {
  return {
    t: +s.t || 0, by: s.by, kind: s.kind || 'fh', from: s.from || [0, 0], to: s.to || [0, 0],
    speed: +s.speed || (s.kind === 'serve' ? 50 : 26), spin: s.spin || (s.kind === 'slice' || s.kind === 'drop' ? 'slice' : 'top'),
    height: s.height != null ? +s.height : null, outcome: s.outcome || 'in', bounce: s.bounce,
    y0: s.y0 != null ? +s.y0 : null, tb: s.tb != null ? +s.tb : null, wing: s.wing || null, opp: s.opp || null, q: +s.q || 0, miss: s.miss || null,
    intent: s.intent || null, slide: !!s.slide, dive: !!s.dive, half: !!(s.hv || s.half), rush: !!s.rush, boom: !!s.boom, heat: s.heat != null ? +s.heat : null,
  };
}

// ---------------------------------------------------------------- v2 point tags (TSIM's points[i].tags, else derived)
export const TAGS = ['escalation', 'net_rush', 'boom', 'long_rally', 'big_point', 'passing', 'diving'];
export function deriveTags(src, shots) {
  if (Array.isArray(src.tags)) return src.tags.slice();
  const out = new Set();
  const rally = shots.filter(s => s.kind !== 'serve');
  const last = shots[shots.length - 1];
  const won = src.end === 'winner' || last?.outcome === 'winner';
  if (rally.length + 1 >= 12) out.add('long_rally');
  if (src.big || src.bp || src.sp || src.mp) out.add('big_point');
  if (rally.some(s => s.intent === 'approach' || ((s.kind === 'volley' || s.kind === 'smash') && Math.abs(s.from[1]) < 7.2)) || src.sv) out.add('net_rush');
  if (won && last && (last.kind === 'volley' || last.kind === 'smash' || last.half || (last.kind !== 'serve' && last.speed >= 33))) out.add('boom');
  if (won && last && last.intent === 'pass') out.add('passing');
  else if (won && last && last.opp && Math.abs(last.opp[1]) < 7 && last.kind !== 'serve' && last.kind !== 'volley' && last.kind !== 'smash') out.add('passing');
  if (rally.length >= 5) {
    const a = rally.slice(0, 3).reduce((x, s) => x + s.speed, 0) / 3, b = rally.slice(-3).reduce((x, s) => x + s.speed, 0) / 3;
    if (b >= a * 1.15) out.add('escalation');
  }
  if (rally.some(s => s.dive || s.q >= 1.05)) out.add('diving');
  return [...out];
}
export function buildTimeline(md) {
  const pts = md.points || [];
  if (Array.isArray(md.timeline) && md.timeline.length >= pts.length && pts.length) {
    const byI = new Map(md.timeline.map((x, k) => [x.i ?? k, x]));
    return pts.map((p, k) => { const x = byI.get(p.i ?? k) || md.timeline[k]; return { i: p.i ?? k, t0: +x.t0, t1: +x.t1, skip: !!x.skip }; });
  }
  const out = []; let T = 14, prevSides = null;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k], d = p.dur || ((p.shots?.at(-1)?.t || 0) + 2);
    const sv = sign(p.shots?.[0]?.from?.[1], -1);
    const gap = prevSides != null && prevSides !== sv && p.server === pts[k - 1]?.server ? 40 : 9;
    if (k) T += gap;
    out.push({ i: p.i ?? k, t0: T, t1: T + d }); T += d; prevSides = sv;
  }
  return out;
}

// ---------------------------------------------------------------- ball segments
// seg: { t0, t1, type: 'fly'|'roll'|'hand'|'hide', a:[x,y,z], b:[x,_,z], vy, g, k (drag), who }
function flySeg(t0, t1, a, b, g, k = 0.35) {
  const T = Math.max(0.01, t1 - t0);
  const vy = (b[1] - a[1] + 0.5 * g * T * T) / T;
  return { t0, t1, type: 'fly', a: a.slice(), b: b.slice(), vy, g, k };
}
// the SIM's flight model: horizontal linear in time, height = the quadratic through (t0, a.y), (tn, yn), (ct1, b.y);
// seg.corr (optional) bends the path linearly onto an out-of-the-air contact point
function quadSeg(t0, t1, a, b, ct1, tn, yn, corr) { return { t0, t1, type: 'quad', a: a.slice(), b: b.slice(), ct1, tn, yn, corr: corr || null }; }
function quadY(seg, t) {
  const { t0, ct1: t2, tn: t1 } = seg, y0 = seg.a[1], y1 = seg.yn, y2 = seg.b[1];
  return y0 * ((t - t1) * (t - t2)) / ((t0 - t1) * (t0 - t2)) + y1 * ((t - t0) * (t - t2)) / ((t1 - t0) * (t1 - t2)) + y2 * ((t - t0) * (t - t1)) / ((t2 - t0) * (t2 - t1));
}
function quadPos(seg, t, out) {
  const u = (t - seg.t0) / (seg.ct1 - seg.t0);
  out[0] = seg.a[0] + (seg.b[0] - seg.a[0]) * u; out[2] = seg.a[2] + (seg.b[2] - seg.a[2]) * u; out[1] = quadY(seg, t);
  if (seg.corr) { const w = (t - seg.t0) / (seg.t1 - seg.t0); out[0] += seg.corr[0] * w; out[1] += seg.corr[1] * w; out[2] += seg.corr[2] * w; }
  return out;
}
const ease = (tau, T, k) => (k > 1e-3 ? (1 - Math.exp(-k * tau)) / (1 - Math.exp(-k * T)) : tau / T);
export function segPos(seg, t, out) {
  if (seg.type === 'fly') {
    const T = seg.t1 - seg.t0, tau = clamp(t - seg.t0, 0, T), u = ease(tau, T, seg.k);
    out[0] = seg.a[0] + (seg.b[0] - seg.a[0]) * u; out[2] = seg.a[2] + (seg.b[2] - seg.a[2]) * u;
    out[1] = seg.a[1] + seg.vy * tau - 0.5 * seg.g * tau * tau;
    return out;
  }
  if (seg.type === 'quad') return quadPos(seg, clamp(t, seg.t0, seg.t1), out);
  if (seg.type === 'roll') {
    const T = seg.t1 - seg.t0, u = 1 - (1 - clamp((t - seg.t0) / T, 0, 1)) ** 2;
    out[0] = seg.a[0] + (seg.b[0] - seg.a[0]) * u; out[2] = seg.a[2] + (seg.b[2] - seg.a[2]) * u; out[1] = R;
    return out;
  }
  if (seg.type === 'still') { out[0] = seg.a[0]; out[1] = seg.a[1]; out[2] = seg.a[2]; return out; }
  return null;
}
// flight from a (3D) to b (3D) taking T, curving through the net at clearance c (when it crosses z=0)
function netFlight(t0, a, b, T, clear, spin, drag = 0.35) {
  let g = G * (spin === 'top' ? 1.35 : spin === 'slice' ? 0.75 : 1.0);
  if (sign(a[2]) !== sign(b[2]) && clear != null) {
    const s = a[2] / (a[2] - b[2]);
    const x = a[0] + (b[0] - a[0]) * s;
    const kk = drag, ts = kk > 1e-3 ? -Math.log(1 - s * (1 - Math.exp(-kk * T))) / kk : s * T;
    const want = netH(x) + Math.max(0.04, clear);
    const lin = a[1] + (b[1] - a[1]) * ts / T;
    const gNeed = 2 * (want - lin) / Math.max(1e-3, ts * (T - ts));
    const lo = spin === 'top' ? 9 : spin === 'slice' ? 4 : 6, hi = spin === 'top' ? 26 : spin === 'slice' ? 13 : 18;
    g = clamp(gNeed, Math.min(lo, Math.max(2, gNeed)), hi);
    // never through the net unless the data says so
    if (lin + 0.5 * g * ts * (T - ts) < netH(x) + 0.03) g = Math.max(g, 2 * (netH(x) + 0.05 - lin) / Math.max(1e-3, ts * (T - ts)));
  }
  return flySeg(t0, t0 + T, a, b, g, drag);
}

// contact heights / stroke names
function strokeName(kind, side) {
  if (kind === 'serve') return 'serve';
  if (kind === 'smash') return 'smash';
  if (kind === 'fh' || kind === 'bh') return kind;
  if (kind === 'slice') return 'slice_' + side;
  if (kind === 'volley') return 'volley_' + side;
  if (kind === 'lob') return 'lob_' + side;
  if (kind === 'drop') return 'drop_' + side;
  return side;
}

// offsets: [[dy, [x,y,z]], ...] sorted by dy (racket head at contact with the hands/body shifted by dy)
function solveContact(offs, y0) {
  if (!Array.isArray(offs[0])) return { dy: 0, off: offs };
  if (y0 == null) { const z = offs.find(o => o[0] === 0) || offs[0]; return { dy: z[0], off: z[1] }; }
  for (let i = 0; i < offs.length - 1; i++) {
    const [d0, o0] = offs[i], [d1, o1] = offs[i + 1];
    const lo = Math.min(o0[1], o1[1]), hi = Math.max(o0[1], o1[1]);
    if ((y0 >= lo && y0 <= hi) || (i === 0 && y0 < lo) || (i === offs.length - 2 && y0 > hi)) {
      let u = (y0 - o0[1]) / ((o1[1] - o0[1]) || 1e-6);
      u = clamp(u, i === 0 ? -0.15 : 0, i === offs.length - 2 ? 1.15 : 1);
      return { dy: d0 + (d1 - d0) * u, off: [o0[0] + (o1[0] - o0[0]) * u, o0[1] + (o1[1] - o0[1]) * u, o0[2] + (o1[2] - o0[2]) * u] };
    }
  }
  return { dy: 0, off: offs[0][1] };
}

// athletic flavour per stroke (canonical right-hander: reach side -1 = the forehand side (rig -X), +1 = backhand)
//  lunge (q 0.62-0.85), slide (baseline, q >= 0.85 or shot.slide), dive (q >= 0.97 at the net / tag 'diving' on the
//  most stretched ball, only when the player has no other ball for 1.6 s), block (volley vs a fast ball), approach
function athletics(P) {
  const st = P.strokes;
  let diveJ = -1;
  if (P.tags.includes('diving')) { let bq = -1; st.forEach((a, j) => { if (a.kind !== 'serve' && a.kind !== 'smash' && a.q > bq) { bq = a.q; diveJ = j; } }); }
  for (let j = 0; j < st.length; j++) {
    const a = st[j]; if (a.kind === 'serve') continue;
    const side = a.side === 'fh' ? -1 : 1;
    const net = Math.abs(a.root[1]) < 7.5 || a.kind === 'volley';
    const nextOwn = st.slice(j + 1).find(x => x.pi === a.pi);
    const free = !nextOwn || nextOwn.t - a.t > 1.6;
    const prev = st[j - 1];
    const inPace = prev ? prev.shot.speed : 0;
    let kind = null, w = 0;
    if (a.kind === 'smash') { kind = 'jump'; w = 1; }
    else if (free && (a.shot.dive || j === diveJ || (a.q >= 0.97 && net))) { kind = 'dive'; w = 1; }
    else if (!net && (a.shot.slide || a.q >= 0.85)) { kind = 'slide'; w = clamp((a.q - 0.7) / 0.25, 0.6, 1); }
    else if (a.kind === 'volley' && inPace >= 27) { kind = 'block'; w = clamp((inPace - 22) / 12, 0.4, 1); }
    else if (a.q >= 0.62) { kind = 'lunge'; w = clamp((a.q - 0.55) / 0.35, 0.3, 1); }
    const approach = a.shot.rush || a.shot.intent === 'approach' || (nextOwn && (nextOwn.kind === 'volley' || nextOwn.kind === 'smash') && Math.abs(nextOwn.root[1]) < Math.abs(a.root[1]) - 2);
    a.ath = kind ? { kind, side, w, inPace, approach: !!approach } : (approach ? { kind: null, side, w: 0, inPace, approach: true } : null);
    if (kind === 'dive') a.dive = { t: a.t, side };
  }
}

/**
 * players: [{ id, info, lefty, bh2, S, offsets: { [stroke]: [x,y,z] } (racket head at contact, root at 0, facing +Z),
 *             release:[x,y,z] (ball at toss release, serve pose), ritualHand:[x,y,z] (ball in hand while bouncing) }]
 */
export function prepareMatch(md, players) {
  const timeline = buildTimeline(md);
  const idx = new Map(md.players.map((id, k) => [id, k]));
  const pi = (id) => idx.get(id) ?? (typeof id === 'number' ? id : 0);
  const points = [];
  const bounces = [];         // { t, x, z, kind }
  const hits = [];            // { t, pi, kind, pos, stroke, speed }
  const netTouches = [];      // { t, x, y }
  for (let k = 0; k < (md.points || []).length; k++) {
    const src = md.points[k], tl = timeline[k];
    const shots = (src.shots || []).map(normShot).sort((a, b) => a.t - b.t);
    const P = { ...src, k, i: src.i ?? k, t0: tl.t0, t1: tl.t1, shots, segs: [], strokes: [], server: pi(src.server ?? shots[0]?.by) };
    P.tags = deriveTags(src, shots); P.srcBig = src.big || null;
    if (src.ends === 1 || src.ends === -1) P.sides = [src.ends, -src.ends];
    P.winnerIdx = src.winner != null ? pi(src.winner) : -1;
    // a skipped rally (the SIM's marathon guard): no animation, the score just moves on
    if (!shots.length || tl.skip) { P.skip = !!tl.skip; P.shots = []; points.push(P); continue; }
    P.server = pi(shots[0].by);
    P.sides = [];
    if (src.ends === 1 || src.ends === -1) { P.sides[0] = src.ends; P.sides[1] = -src.ends; }
    else { const sz = sign(shots[0].from[1], -1); P.sides[P.server] = sz; P.sides[1 - P.server] = -sz; }
    P.winnerIdx = src.winner != null ? pi(src.winner) : -1;
    const T0 = tl.t0;
    // ---- strokes (absolute times) + contact points
    let lastPos = [null, null];
    for (let j = 0; j < shots.length; j++) {
      const s = shots[j], who = pi(s.by), side = P.sides[who], pl = players[who];
      const facing = side < 0 ? 0 : Math.PI;              // yaw: face the net
      const fhSign = (pl.lefty ? -1 : 1) * side;          // world x direction of this player's forehand side
      let sd;
      if (s.wing === 'fh' || s.wing === 'bh') sd = s.wing;
      else if (s.kind === 'fh') sd = 'fh'; else if (s.kind === 'bh') sd = 'bh';
      else {
        const ref = lastPos[who] ? lastPos[who][0] : 0;
        const d = (s.from[0] - ref) * fhSign;
        sd = d > (s.kind === 'slice' ? 0.6 : -0.15) ? 'fh' : 'bh';
      }
      const name = strokeName(s.kind, sd);
      // contact height: the SIM's y0 when given; the stroke bends to it (dy) and we place the body so the racket
      // head is exactly at the contact point
      const { dy, off } = solveContact(pl.offsets[name] || pl.offsets.fh, s.y0);
      const c = Math.cos(facing), sn = Math.sin(facing);
      const ox = off[0] * c + off[2] * sn, oz = -off[0] * sn + off[2] * c;
      const root = [s.from[0] - ox, s.from[1] - oz];
      const C = [s.from[0], off[1], s.from[1]];
      P.strokes.push({ t: T0 + s.t, j, pi: who, kind: s.kind, stroke: name, side: sd, C, root, yaw: facing, shot: s, dy, q: s.q, ath: null });
      hits.push({ t: T0 + s.t, pi: who, kind: s.kind, stroke: name, pos: C, speed: s.speed, k, j, spin: s.spin });
      lastPos[who] = root;
    }
    athletics(P);
    // ---- ball path
    const segs = P.segs;
    const st = P.strokes;
    for (let j = 0; j < st.length; j++) {
      const a = st[j], s = a.shot, nx = st[j + 1];
      const tA = a.t;
      const n0 = segs.length;
      try {
      const to3 = [s.to[0], R, s.to[1]];
      const dist = Math.max(0.1, hyp(s.to[0] - a.C[0], s.to[1] - a.C[2]));
      let Tf = s.tb != null ? Math.max(0.12, s.tb + T0 - tA) : dist / Math.max(4, s.speed * 0.8);
      if (s.tb == null && s.kind === 'lob') Tf = Math.max(Tf, 1.6);
      const clear = s.height != null ? s.height : (s.kind === 'serve' ? 0.3 : s.kind === 'lob' ? 3.5 : 0.7);
      const last = !nx || nx.kind === 'serve';
      const intoNet = s.outcome === 'net' || s.miss === 'net' || (s.outcome === 'fault' && Math.abs(s.to[1]) < 0.3);
      if (intoNet) {
        // into the net: fly to the net, drop on the hitter's side
        const sgn = sign(a.C[2]);
        let xN = s.to[0];
        if (Math.abs(s.to[1]) > 0.3) { const sN = a.C[2] / (a.C[2] - s.to[1]); xN = a.C[0] + (s.to[0] - a.C[0]) * clamp(sN, 0, 1.2); }
        const N = [xN, clamp(COURT.NET_C + (s.height != null ? Math.min(-0.03, s.height) : -0.12), 0.12, netH(xN) - 0.02), 0.05 * sgn];
        const Tn = s.tb != null ? Math.max(0.12, s.tb + T0 - tA) : Math.max(0.15, hyp(xN - a.C[0], a.C[2]) / Math.max(4, s.speed * 0.8));
        segs.push(flySeg(tA, tA + Tn, a.C, N, G, 0));
        netTouches.push({ t: tA + Tn, x: xN, y: N[1], k, cord: N[1] > netH(xN) - 0.12 });
        const D = [xN + 0.15 * Math.sign(xN || 1), R, 0.5 * sgn];
        const Td = Math.sqrt(2 * Math.max(0.05, N[1] - R) / G);
        segs.push(flySeg(tA + Tn, tA + Tn + Td, N, D, G, 0));
        bounces.push({ t: tA + Tn + Td, x: D[0], z: D[2], k, weak: true });
        const D2 = [D[0] + 0.1, R, 1.0 * sgn];
        segs.push(flySeg(tA + Tn + Td, tA + Tn + Td + 0.3, D, D2, G, 0));
        segs.push({ t0: tA + Tn + Td + 0.3, t1: tA + Tn + Td + 2.0, type: 'roll', a: D2, b: [D2[0] + 0.3, R, 2.0 * sgn] });
        segs.push({ t0: tA + Tn + Td + 2.0, t1: tA + Tn + Td + 4.0, type: 'still', a: [D2[0] + 0.3, R, 2.0 * sgn] });
        continue;
      }
      // the flight to the bounce (the SIM's model when it gave us tb + clearance, else gravity through the clearance)
      const crosses = sign(a.C[2]) !== sign(to3[2]);
      const mkFlight = (tEnd, corrTo) => {
        if (s.tb != null && s.height != null && crosses) {
          const sN = a.C[2] / (a.C[2] - to3[2]);
          const tn = tA + sN * Tf, yn = COURT.NET_C + s.height;
          const seg = quadSeg(tA, tEnd, a.C, to3, tA + Tf, tn, yn);
          if (corrTo) { const p = quadPos(seg, tEnd, [0, 0, 0]); seg.corr = [corrTo[0] - p[0], corrTo[1] - p[1], corrTo[2] - p[2]]; }
          seg.vEnd = (quadY(seg, tA + Tf) - quadY(seg, tA + Tf - 0.01)) / 0.01;
          return seg;
        }
        const f = netFlight(tA, a.C, corrTo || to3, (corrTo ? tEnd : tA + Tf) - tA, clear, s.spin);
        f.vEnd = f.vy - f.g * (f.t1 - f.t0);
        return f;
      };
      // volley / smash out of the air: the next contact comes before the bounce
      const direct = nx && !last && (s.tb != null ? nx.t < tA + Tf - 0.02 : ((nx.kind === 'volley' || nx.kind === 'smash') && hyp(nx.C[0] - a.C[0], nx.C[2] - a.C[2]) < dist - 0.3));
      if (direct) { segs.push(mkFlight(nx.t, nx.C)); continue; }
      if (!last) {
        if (s.tb == null) { const D = nx.t - tA; Tf = clamp(Tf, Math.min(0.35 * D, D - 0.25), Math.max(0.2, D - 0.28)); }
        segs.push(mkFlight(tA + Tf, null));
        bounces.push({ t: tA + Tf, x: to3[0], z: to3[2], k });
        // hop from the bounce up to the next contact
        segs.push(flySeg(tA + Tf, Math.max(nx.t, tA + Tf + 0.05), to3, nx.C, G, 0.25));
        continue;
      }
      // the last ball of a rally (or a fault): bounce, carry on (~60 % speed), roll to the back
      Tf = Math.max(0.2, Tf);
      const f = mkFlight(tA + Tf, null); segs.push(f);
      bounces.push({ t: tA + Tf, x: to3[0], z: to3[2], k, out: s.outcome === 'out' || s.outcome === 'fault' });
      const vin = f.vEnd;
      let vy = clamp(-vin * (s.spin === 'top' ? 0.72 : s.spin === 'slice' ? 0.5 : 0.62), 1.2, 9);
      const dx = (s.to[0] - a.C[0]) / dist, dz = (s.to[1] - a.C[2]) / dist;
      let vh = dist / Tf * 0.6, p = to3, t = tA + Tf;
      for (let b = 0; b < 3; b++) {
        let Th = 2 * vy / G;
        let q = [p[0] + dx * vh * Th, R, p[2] + dz * vh * Th];
        // stop at the walls (stadium back wall / side walls)
        const fx = Math.abs(dx) > 1e-4 ? (Math.sign(dx) * 9.6 - p[0]) / (dx * vh * Th) : 9, fz = Math.abs(dz) > 1e-4 ? (Math.sign(dz) * 18 - p[2]) / (dz * vh * Th) : 9;
        const fr = Math.min(1, fx, fz);
        if (fr < 1) { q = [p[0] + dx * vh * Th * fr, Math.max(R, 0), p[2] + dz * vh * Th * fr]; }
        segs.push(flySeg(t, t + Th * (fr < 1 ? 1 : 1), p, q, G, 0.0));
        t += Th; p = q;
        bounces.push({ t, x: p[0], z: p[2], k, weak: true });
        vy *= 0.5; vh *= 0.8;
        if (fr < 1) { vh *= -0.3; }
        if (vy < 0.6) break;
      }
      const end = [clamp(p[0] + dx * Math.abs(vh) * 0.8, -9.6, 9.6), R, clamp(p[2] + dz * Math.abs(vh) * 0.8, -18, 18)];
      segs.push({ t0: t, t1: t + 1.6, type: 'roll', a: p, b: end });
      segs.push({ t0: t + 1.6, t1: t + 3.5, type: 'still', a: end });
      } finally { for (let q = n0; q < segs.length; q++) segs[q].j = j; }
    }
    // serve tosses (+ held ball before): one per serve
    let prevServe = null;
    for (const a of st) if (a.kind === 'serve') {
      const pl = players[a.pi], rel = pl.release;
      const c = Math.cos(a.yaw), sn = Math.sin(a.yaw);
      const W = (o) => [a.root[0] + o[0] * c + o[2] * sn, o[1], a.root[1] - o[0] * sn + o[2] * c];
      const tR = a.t + TOSS.release;
      let h0 = a.t - 6;
      if (prevServe) {
        // second serve: the faulted ball is cleared once the server has the new ball in hand
        h0 = Math.max(Math.min(tR - 0.5, prevServe.t + 2.2), prevServe.t + 0.6);
        for (const x of segs) if (x.j != null && x.j < a.j && x.t1 > h0 && x.t0 < h0) x.cut = h0;
        for (let q = segs.length - 1; q >= 0; q--) if (segs[q].j != null && segs[q].j < a.j && segs[q].t0 >= h0) segs.splice(q, 1);
      }
      segs.push({ t0: h0, t1: tR, type: 'hand', who: a.pi });
      prevServe = a;
      segs.push(flySeg(tR, a.t, W(rel), a.C, G, 0));
      a.ritualHand = W(pl.ritualHand);
    }
    segs.sort((x, y) => x.t0 - y.t0 || (x.type === 'hand' ? -1 : 1));
    P.ballEnd = segs.length ? segs[segs.length - 1].t1 : P.t1;
    points.push(P);
  }
  // ---- boom instant replays first: they own the dead time after the point (the next ritual shortens)
  const booms = computeBooms(points);
  const boomEnd = new Map(booms.map(b => [b.k, b.t1]));
  // ---- ritual bounces before the first serve of each point (and a shorter one before a second serve)
  for (let k = 0; k < points.length; k++) {
    const P = points[k]; if (!P.strokes?.length) continue;
    const serves = P.strokes.filter(s => s.kind === 'serve');
    serves.forEach((sv, n) => {
      const pk = k ? points[k - 1] : null, chg = pk && pk.sides && pk.sides[0] !== P.sides[0];
      let prevEnd = n === 0 ? (pk ? pk.t1 + (chg ? 7.5 : 1.3) : P.t0 - 12) : serves[n - 1].t + 0.9;
      if (n === 0 && pk && boomEnd.has(k - 1)) prevEnd = Math.max(prevEnd, boomEnd.get(k - 1) + 0.15);
      const tEnd = sv.t - 1.75;                         // the stance settles before the toss
      const nB = Math.min(n === 0 ? 3 : 2, Math.floor((tEnd - prevEnd - 0.4) / RITUAL.period));
      if (nB < 1) return;                               // no time: straight to the toss
      let tS = tEnd - nB * RITUAL.period;
      sv.ritual = { t0: tS, t1: tEnd, n: nB };
      const h = sv.ritualHand;
      for (let b = 0; b < nB; b++) {
        const t0 = tS + b * RITUAL.period, tm = t0 + RITUAL.period / 2;
        P.segs.push(flySeg(t0, tm, h, [h[0], R, h[2] + 0.0], G * 1.0, 0));
        P.segs.push(flySeg(tm, t0 + RITUAL.period, [h[0], R, h[2]], h, G * 1.0, 0));
        bounces.push({ t: tm, x: h[0], z: h[2], k, ritual: true });
      }
    });
    P.segs.sort((x, y) => x.t0 - y.t0);
    // the hand segment must not cover the ritual flights
    for (const s of P.segs) if (s.type === 'hand') {
      const rit = P.segs.filter(x => x.type === 'fly' && x.t0 >= s.t0 && x.t1 <= s.t1 + 1e-6);
      if (rit.length) { s.gaps = rit.map(x => [x.t0, x.t1]); }
    }
  }
  bounces.sort((a, b) => a.t - b.t); hits.sort((a, b) => a.t - b.t);
  // completed sets (games per set) before each point, for scoreboards
  let done = [];
  for (let k = 0; k < points.length; k++) {
    const P = points[k]; P.doneSets = done.slice();
    const sb = P.score_before || {}, nb = points[k + 1]?.score_before;
    const w = P.winnerIdx;
    const setEnded = nb ? (nb.sets?.[0] !== sb.sets?.[0] || nb.sets?.[1] !== sb.sets?.[1]) : true;
    if (setEnded && w >= 0) { const g = (sb.games || [0, 0]).slice(); g[w]++; done = done.concat([g]); }
  }
  const r0 = md.result || {};
  const finalSets = Array.isArray(r0.sets?.[0]) ? r0.sets : Array.isArray(r0.games?.[0]) ? r0.games : done;
  const last = points[points.length - 1];
  const duration = Math.max((last ? last.t1 : 0) + 8, +md.duration || 0);
  const rp = { md, timeline, points, players, bounces, hits, netTouches, duration, result: md.result || null, ids: md.players, finalSets };
  buildPlans(rp);
  rp.moments = computeMoments(rp);
  rp.booms = booms;
  return rp;
}

// ---------------------------------------------------------------- the ball at time t
const _o = [0, 0, 0];
/** -> { pos:[x,y,z] | null, hand: playerIdx | null, k } (hand: the ball sits in that player's ball hand) */
export function ballAt(rp, t) {
  // point whose ball window covers t (from 12 s before the serve to the ball's end)
  for (let k = 0; k < rp.points.length; k++) {
    const P = rp.points[k]; if (!P.segs?.length) continue;
    if (t < P.segs[0].t0) return { pos: null, hand: null, k };
    if (t > P.ballEnd) continue;
    const nx = rp.points[k + 1];
    if (nx && nx.segs?.length && t >= nx.segs[0].t0) continue;
    let best = null;
    for (const s of P.segs) if (t >= s.t0 && t <= s.t1 && !(s.cut != null && t > s.cut)) {
      if (s.type === 'hand') { if (s.gaps && s.gaps.some(g => t > g[0] && t < g[1])) continue; best = best || s; continue; }
      best = s; break;
    }
    if (!best) return { pos: null, hand: null, k };
    if (best.type === 'hand') return { pos: null, hand: best.who, k };
    const p = segPos(best, t, _o);
    return { pos: p ? [p[0], p[1], p[2]] : null, hand: null, k, seg: best };
  }
  return { pos: null, hand: null, k: -1 };
}

// ---------------------------------------------------------------- player plans
// key: { t, x, z, yaw, walk } ; between keys: smooth (ease in/out) along the straight line
const WALK = 1.45, STAD_SIDE_X = 6.9;
// walk a route of waypoints between tStart and tEnd: speed fitted to the time (holds dropped if it gets too rushed)
function routeTo(plan, t0, t1, wps, endYaw) {
  const L = plan.keys, last = L[L.length - 1];
  let px = last.x, pz = last.z, D = 0;
  for (const w of wps) { D += hyp(w.x - px, w.z - pz); px = w.x; pz = w.z; }
  const A = Math.max(0.3, t1 - t0 - 0.15);
  let holds = wps.reduce((a, w) => a + (w.hold || 0), 0);
  if (D / Math.max(0.2, A - holds) > 4.5) { for (const w of wps) w.hold = 0; holds = 0; }
  const v = Math.max(WALK, D / Math.max(0.2, A - holds));
  let t = t0; px = last.x; pz = last.z;
  addKey(L, t0, px, pz, last.yaw, true);
  for (let i = 0; i < wps.length; i++) {
    const w = wps[i], d = hyp(w.x - px, w.z - pz);
    const dir = d > 0.05 ? Math.atan2(w.x - px, w.z - pz) : last.yaw;
    t += Math.max(0.05, d / v);
    const isLast = i === wps.length - 1;
    addKey(L, Math.min(t, t1), w.x, w.z, isLast ? endYaw : (w.hold ? (w.yaw ?? dir) : dir), true);
    if (w.hold > 0.3) {
      if (w.act) plan.acts.push({ t0: t + 0.4, t1: t + w.hold - 0.2, act: w.act });
      t += w.hold; addKey(L, Math.min(t, t1 - 0.05), w.x, w.z, w.yaw ?? dir, false);
    }
    px = w.x; pz = w.z;
  }
  addKey(L, t1, px, pz, endYaw, true);
}
function addKey(L, t, x, z, yaw, walk = false) {
  const prev = L[L.length - 1];
  if (prev && t <= prev.t + 1e-3) { if (t >= prev.t - 1e-3) { prev.x = x; prev.z = z; prev.yaw = yaw; } return; }
  L.push({ t, x, z, yaw, walk });
}
function buildPlans(rp) {
  const { points, players } = rp;
  const BL = COURT.BL;
  const plans = players.map(() => ({ keys: [], strokes: [], splits: [], acts: [], dives: [] }));
  rp.plans = plans;
  const facing = (side) => (side < 0 ? 0 : Math.PI);
  let firstPoint = points.find(p => p.strokes?.length);
  if (!firstPoint) return;
  // walk-on: from the bench side at t=0
  for (let q = 0; q < players.length; q++) {
    const side = firstPoint.sides[q];
    addKey(plans[q].keys, 0, 7.6, side * 2.2, -Math.PI / 2, true);
  }
  for (let k = 0; k < points.length; k++) {
    const P = points[k]; if (!P.strokes?.length) continue;
    const sv = P.server, rc = 1 - sv;
    const s0 = P.strokes[0];
    const deuceX = s0.shot.from[0];
    // -- pre-point: walk to the spots, server ritual
    const prevP = k ? points[k - 1] : null;
    const tSet = s0.t - 1.75 - (s0.ritual ? s0.ritual.n * RITUAL.period : 0) - 0.25;   // arrive before the ritual
    const tFree = prevP ? Math.min(prevP.t1 + 0.35, tSet - 0.6) : 0.5;
    const changeEnds = prevP && prevP.sides && prevP.sides[0] !== P.sides[0];
    const recvSpot = [-sign(deuceX) * 0.15 + (deuceX > 0 ? -1 : 1) * -2.2 * Math.sign(P.sides[rc]) * Math.sign(P.sides[sv]) * -1, P.sides[rc] * (BL + 0.9)];
    // receiver stands opposite the server's diagonal: serve goes cross-court
    recvSpot[0] = -s0.shot.from[0] / Math.max(0.2, Math.abs(s0.shot.from[0])) * 2.6;
    if (s0.shot.opp) { recvSpot[0] = s0.shot.opp[0]; recvSpot[1] = s0.shot.opp[1]; }
    const spots = []; spots[sv] = s0.root; spots[rc] = recvSpot;
    for (const q of [sv, rc]) {
      const L = plans[q].keys, last = L[L.length - 1];
      const side = P.sides[q], fy = facing(side);
      const target = spots[q];
      const avail = tSet - tFree;
      const wps = [];
      if (!prevP) {
        wps.push({ x: target[0], z: target[1] });
      } else if (changeEnds) {
        // change of ends: along the umpire's side past the net post (a towel at the chair if there is time)
        const fromSide = Math.sign(last.z || -side), cx = STAD_SIDE_X;
        wps.push({ x: cx, z: fromSide * 1.6, hold: avail > 30 ? 0 : avail > 14 ? 1.6 : 0, act: 'towel' });
        if (avail > 30) wps.push({ x: 7.9, z: (q === 0 ? -1 : 1) * 1.9, hold: Math.min(60, avail - 22), act: 'sit', yaw: -Math.PI / 2 });
        wps.push({ x: cx, z: -fromSide * 1.6 });
        wps.push({ x: target[0], z: target[1] });
      } else {
        // normal: turn away, drift toward the back fence (towel on long breaks), then to the spot
        if (avail > 12 && ((k * 7 + q * 3) % 3 !== 0)) wps.push({ x: Math.sign(last.x || 1) * 5.6, z: side * (BL + 4.4), hold: Math.min(4, avail - 9), act: 'towel', yaw: fy + Math.PI });
        else if (avail > 6.5) wps.push({ x: last.x * 0.6, z: side * (BL + 2.6), hold: Math.min(1.6, avail - 5.5), yaw: fy });
        wps.push({ x: target[0], z: target[1] });
      }
      routeTo(plans[q], tFree, tSet, wps, fy);
      plans[q].acts.push({ t0: tFree, t1: tSet, act: 'walk' });
      // celebrate the previous point (winner, a fist pump on big ones)
      if (prevP && prevP.winnerIdx === q && (prevP.end === 'ace' || prevP.end === 'winner' || prevP.big)) plans[q].acts.push({ t0: prevP.t1 - 0.2, t1: prevP.t1 + 2.6, act: 'celebrate' });
    }
    // receiver: ready stance until the serve; server: ritual + serve
    plans[rc].acts.push({ t0: tSet, t1: s0.t + 0.2, act: 'receive' });
    for (const s of P.strokes.filter(x => x.kind === 'serve')) if (s.ritual) plans[sv].acts.push({ t0: s.ritual.t0 - 0.3, t1: s.ritual.t1, act: 'ritual', serve: s });
    if (!s0.shot.opp) addKey(plans[rc].keys, s0.t + 0.05, recvSpot[0], recvSpot[1], facing(P.sides[rc]));
    // -- the rally: run to each contact, split-step at the opponent's contact, recover between
    const st = P.strokes;
    for (let j = 0; j < st.length; j++) {
      const a = st[j], q = a.pi, L = plans[q].keys, side = P.sides[q];
      const [b0, b1] = strokeSpan(a.stroke, players[q].bh2);
      plans[q].strokes.push({ t: a.t, stroke: a.stroke, b0, b1, j, k, dy: a.dy || 0, ath: a.ath });
      if (a.dive) plans[q].dives.push({ t: a.t, side: a.dive.side });
      if (a.kind === 'serve') {
        // second serve after a fault: walk back to the line
        addKey(L, a.t - 2.2, a.root[0], a.root[1], a.yaw);
        addKey(L, a.t + 0.05, a.root[0], a.root[1], a.yaw);
        const nxOwn = st.slice(j + 1).find(x => x.pi === q);
        const fwd = side < 0 ? 1 : -1;
        if (a.shot.outcome !== 'fault') addKey(L, a.t + 0.55, a.root[0], a.root[1] + fwd * (nxOwn && (nxOwn.kind === 'volley') ? 2.2 : 0.7), a.yaw);
        else addKey(L, a.t + 0.8, a.root[0], a.root[1] + fwd * 0.5, a.yaw);
      } else {
        const sl = a.ath && a.ath.kind === 'slide' ? 0.35 * a.ath.w : 0;
        if (sl) {
          // slide: arrive faster, the last 35 cm skidding into the shot
          const pk = L[L.length - 1], dx = a.root[0] - pk.x, dz = a.root[1] - pk.z, dl = Math.hypot(dx, dz) || 1;
          addKey(L, a.t - 0.22, a.root[0] - dx / dl * sl, a.root[1] - dz / dl * sl, a.yaw);
        }
        addKey(L, a.t - 0.1, a.root[0], a.root[1], a.yaw);
        addKey(L, a.t + 0.1, a.root[0], a.root[1], a.yaw);
        if (a.dive) { const wx = a.dive.side * (players[q].lefty ? -1 : 1) * Math.cos(a.yaw) * 0.4; addKey(L, a.t + 0.45, a.root[0] + wx, a.root[1], a.yaw); addKey(L, a.t + 1.55, a.root[0] + wx, a.root[1], a.yaw); }
      }
      // opponent split step at this contact
      const o = 1 - q, nxt = st[j + 1];
      if (a.kind !== 'serve' || a.shot.outcome !== 'fault') plans[o].splits.push({ t: a.t, amp: clamp((a.shot.speed - 18) / 22, 0.4, 1.3) });
      // where the other player is at this contact (SIM data)
      if (a.shot.opp && !(a.kind === 'serve' && a.shot.outcome === 'fault' && j > 0)) addKey(plans[o].keys, a.t, a.shot.opp[0], a.shot.opp[1], facing(P.sides[o]));
      // my recovery between this contact and the opponent's next one (when the SIM didn't say where I'll be)
      if (nxt && nxt.pi === o && nxt.kind !== 'serve' && !nxt.shot.opp) {
        const gap = nxt.t - a.t;
        const net = Math.abs(a.root[1]) < 7.5;
        const home = net ? [a.C[0] * 0.5, side * Math.max(2.2, Math.abs(a.root[1]) - 0.8)] : [a.root[0] * 0.35, side * (BL + 0.7)];
        const f = clamp((gap - 0.3) / 1.4, 0, 0.85);
        const S = [a.root[0] + (home[0] - a.root[0]) * f, a.root[1] + (home[1] - a.root[1]) * f];
        addKey(L, nxt.t, S[0], S[1], a.yaw);
      }
    }
    // the last ball: the other player reacts toward it, then everyone stops
    const lastS = st[st.length - 1];
    if (lastS && lastS.shot.outcome !== 'fault') {
      const o = 1 - lastS.pi, L = plans[o].keys, lk = L[L.length - 1];
      const to = lastS.shot.to;
      if (lastS.shot.outcome === 'winner' || lastS.shot.outcome === 'ace' || P.end === 'ace' || P.end === 'winner') {
        const tg = [lk.x + (to[0] - lk.x) * 0.45, lk.z + (to[1] - lk.z) * 0.25];
        addKey(L, lastS.t + 0.9, tg[0], tg[1], lk.yaw);
      }
      for (const q of [0, 1]) { const L2 = plans[q].keys, l2 = L2[L2.length - 1]; addKey(L2, Math.max(l2.t + 0.4, P.t1), l2.x, l2.z, l2.yaw); }
    }
    plans[sv].acts.push({ t0: s0.t - 2.2, t1: P.t1, act: 'rally' });
    plans[rc].acts.push({ t0: s0.t + 0.2, t1: P.t1, act: 'rally' });
  }
  // -- match end: winner celebrates, then both meet at the net and shake hands
  const lastP = [...points].reverse().find(p => p.strokes?.length);
  const rw = rp.result?.winner;
  const W = typeof rw === 'number' ? rw : rw != null ? rp.md.players.indexOf(rw) : lastP.winnerIdx;
  for (let q = 0; q < players.length; q++) {
    const L = plans[q].keys, l = L[L.length - 1];
    const side = lastP.sides[q];
    const tw = Math.max(2.2, hyp(l.x - 0.3, l.z - side * 0.7) / 1.6);
    if (q === W) plans[q].acts.push({ t0: lastP.t1, t1: lastP.t1 + 2.6, act: 'win' });
    const t0 = lastP.t1 + (q === W ? 2.6 : 1.4);
    addKey(L, t0, l.x, l.z, l.yaw);
    addKey(L, t0 + tw, -side * 0.0 + (side < 0 ? 0.25 : -0.25), side * 0.55, Math.atan2(0 - l.x, side * 0.55 - l.z), true);
    addKey(L, t0 + tw + 0.6, (side < 0 ? 0.25 : -0.25), side * 0.55, facing(side));
    plans[q].acts.push({ t0, t1: t0 + tw, act: 'walk' });
    plans[q].acts.push({ t0: t0 + tw + 0.4, t1: t0 + tw + 2.6, act: 'shake' });
    rp.duration = Math.max(rp.duration, t0 + tw + 3.5);
  }
  for (const p of plans) {
    p.acts.sort((a, b) => a.t0 - b.t0); p.strokes.sort((a, b) => a.t - b.t); p.splits.sort((a, b) => a.t - b.t); p.dives.sort((a, b) => a.t - b.t);
    // cumulative distance at each key (for the gait phase)
    let d = 0; p.keys[0].d = 0;
    for (let i = 1; i < p.keys.length; i++) { const a = p.keys[i - 1], b = p.keys[i]; d += hyp(b.x - a.x, b.z - a.z); b.d = d; }
  }
}

const wrapA = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
/** player root at time t: { x, z, yaw, vx, vz, speed, dist, walk } */
export function playerAt(rp, q, t, out = {}) {
  const L = rp.plans[q].keys;
  let i = 0;
  if (t <= L[0].t) i = -1; else { let lo = 0, hi = L.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (L[m].t <= t) lo = m; else hi = m - 1; } i = lo; }
  if (i < 0 || i >= L.length - 1) {
    const k = L[i < 0 ? 0 : L.length - 1];
    Object.assign(out, { x: k.x, z: k.z, yaw: k.yaw, vx: 0, vz: 0, speed: 0, dist: k.d, walk: false });
    return out;
  }
  const a = L[i], b = L[i + 1];
  const T = b.t - a.t, u = (t - a.t) / T;
  const e = sm(u), de = 6 * u * (1 - u) / T;
  const dx = b.x - a.x, dz = b.z - a.z, len = hyp(dx, dz);
  out.x = a.x + dx * e; out.z = a.z + dz * e;
  out.vx = dx * de; out.vz = dz * de; out.speed = len * de;
  out.dist = a.d + len * e;
  out.walk = !!b.walk;
  let yaw = a.yaw + wrapA(b.yaw - a.yaw) * sm(u * 1.6 - 0.3);
  if (b.walk && len > 0.8) {
    // walking: face the way we go (blend in/out with speed)
    const travel = Math.atan2(dx, dz);
    const w = sm((out.speed - 0.3) / 0.6) * (1 - sm((u - 0.85) / 0.15));
    yaw = yaw + wrapA(travel - yaw) * w;
  }
  out.yaw = yaw;
  return out;
}

// ---------------------------------------------------------------- score + moments
const PT = ['0', '15', '30', '40'];
export function scoreAt(rp, t) {
  // the score shown at t: the score before the next point to start (after a point ends we show the new score)
  const pts = rp.points;
  let k = pts.findIndex(p => t < p.t1);
  const md = rp.md;
  if (k < 0) {
    const r = md.result || {};
    return { done: true, sets: r.sets || null, games: r.games || null, text: r.score || '', server: -1, k: pts.length, setCols: rp.finalSets };
  }
  const p = pts[k];
  const sb = p.score_before || {};
  return { done: false, k, server: p.server, sets: sb.sets || [0, 0], games: sb.games || [0, 0], points: sb.points || [0, 0], setCols: (p.doneSets || []).concat([sb.games || [0, 0]]), tiebreak: !!(p.tiebreak || p.tb || (sb.games && sb.games[0] === sb.games[1] && sb.games[0] >= 3)), set: p.set, inRally: t >= p.t0 };
}
export function pointLabel(sc) {
  if (sc.tiebreak) return [String(sc.points[0]), String(sc.points[1])];
  const a = sc.points[0], b = sc.points[1];
  return [PT[Math.min(3, a)] ?? String(a), PT[Math.min(3, b)] ?? String(b)];
}
// boom instant replays: slow-mo of the finishing shot(s), baked into the dead time after the point
function computeBooms(pts) {
  const out = [];
  for (let k = 0; k < pts.length; k++) {
    const P = pts[k]; if (!P.strokes?.length || !P.tags?.includes('boom')) continue;
    const last = P.strokes[P.strokes.length - 1], prev = P.strokes[P.strokes.length - 2];
    let nx = null; for (let n = k + 1; n < pts.length; n++) if (pts[n].strokes?.length) { nx = pts[n]; break; }
    const t0 = P.t1 + (nx ? 0.35 : 2.4);
    // until just before the next toss (the cut lands on the server tossing): t2 dead time is only 3-5 s
    const gapEnd = nx ? nx.strokes[0].t - 1.25 : t0 + 5.5;
    const avail = gapEnd - t0;
    if (avail < 1.7) continue;
    let src1 = Math.min(P.ballEnd, last.t + 0.7);
    let src0 = avail > 7 && prev && last.t - prev.t < 1.6 ? prev.t - 0.35 : last.t - 0.55;
    let rate = 0.3;
    if ((src1 - src0) / rate > avail) { src0 = Math.max(src0, last.t - 0.55); rate = Math.max(rate, (src1 - src0) / avail); }
    if (rate > 0.45) { src0 = last.t - 0.4; src1 = Math.min(src1, last.t + 0.4); rate = Math.max(0.3, (src1 - src0) / avail); }
    if (rate > 0.5) continue;
    const dur = (src1 - src0) / rate;
    out.push({ i: P.i, k, t0, t1: t0 + dur, src0, src1, rate, kind: last.kind, player: last.pi, cam: 'boom', C: last.C });
  }
  return out;
}
export function boomAt(rp, t) {
  const B = rp.booms; if (!B || !B.length) return null;
  for (const b of B) { if (b.t0 > t) return null; if (t < b.t1) return b; }
  return null;
}

function computeMoments(rp) {
  const out = [], pts = rp.points, ids = rp.md.players;
  const name = (q) => rp.players[q]?.info?.name || ids[q];
  for (let k = 0; k < pts.length; k++) {
    const P = pts[k]; if (!P.strokes?.length) continue;
    const nx = pts[k + 1];
    const sb = P.score_before || {}, nb = nx?.score_before;
    const w = P.winnerIdx;
    const rally = P.strokes.filter(s => s.kind !== 'serve').length + 1;
    const gameOver = !nx || (nb && (nb.games?.[0] !== sb.games?.[0] || nb.games?.[1] !== sb.games?.[1] || nb.sets?.[0] !== sb.sets?.[0] || nb.sets?.[1] !== sb.sets?.[1]));
    const setOver = !nx || (nb && (nb.sets?.[0] !== sb.sets?.[0] || nb.sets?.[1] !== sb.sets?.[1]));
    const tb = !!(P.tiebreak || (sb.games && sb.games[0] === sb.games[1] && sb.games[0] >= 3));
    const ralStart = P.strokes[0].t - 1.3, ralEnd = Math.min(P.ballEnd, P.strokes[P.strokes.length - 1].t + 1.8);
    let kind = null, score = 0, text = '';
    if (!nx) { kind = 'match'; score = 10; text = `${name(w)} wins the match`; }
    else if (setOver) { kind = 'set'; score = 7; text = `${name(w)} takes the set`; }
    else if (gameOver && !tb && w !== P.server) { kind = 'break'; score = 5; text = `${name(w)} breaks serve`; }
    if (P.end === 'ace') { score += 2.2; if (!kind) { kind = 'ace'; text = `Ace from ${name(P.server)}`; } }
    else if (P.end === 'double_fault') { score += 1.2; if (!kind) { kind = 'double_fault'; text = `Double fault, ${name(P.server)}`; } }
    else if (P.end === 'winner') { score += 1.5 + Math.min(2, rally / 8); if (!kind) { kind = 'winner'; text = `${name(w)} winner`; } }
    if (rally >= 12) { score += rally / 6; if (!kind || kind === 'winner') { kind = 'long_rally'; text = `${rally}-shot rally to ${name(w)}`; } }
    if (!kind && tb && Math.abs((sb.points?.[0] || 0) - (sb.points?.[1] || 0)) <= 1 && (sb.points?.[0] || 0) + (sb.points?.[1] || 0) >= 8) { kind = 'tiebreak'; score = 2.5; text = `Tiebreak point to ${name(w)}`; }
    if (!kind) continue;
    P.big = score >= 5;
    out.push({ t: P.t1, i: P.i, k, kind, score: Math.round(score * 100) / 100, player: ids[w], text, from: Math.max(0, ralStart), to: ralEnd, rally });
  }
  return out;
}
