// TENNIS-RENDER: broadcast director. A deterministic shot plan from the match (pure function of time, so every viewer
// sees the same cuts): the classic high behind-the-baseline TV view for rallies, player close-ups / low courtside /
// wide establishing shots between points and at the change of ends, slow-mo replay cameras on demand.
import * as THREE from 'three';
import { COURT } from './match.js';

const BL = COURT.BL;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export function buildShotPlan(rp) {
  const out = [];
  const push = (t0, t1, type, x = {}) => { if (t1 - t0 > 0.05) out.push({ t0, t1, type, ...x }); };
  const pts = rp.points.filter(p => p.strokes?.length);
  if (!pts.length) { push(0, rp.duration, 'wide'); return out; }
  let cur = 0;
  // walk-on
  const first = pts[0], s0 = first.strokes[0].t;
  const pre = s0 - 1.75;
  if (pre > 4) {
    const seq = [['wide', 5], ['side', 4], ['close', 3.5, { player: 0 }], ['close', 3.5, { player: 1 }], ['low', 4]];
    let t = 0;
    for (const [ty, d, x] of seq) { if (t + d > pre - 2) break; push(t, t + d, ty, x); t += d; }
    if (first.strokes[0].ritual && first.strokes[0].ritual.t0 - 0.5 > t + 1) { push(t, first.strokes[0].ritual.t0 - 0.5, 'side'); t = first.strokes[0].ritual.t0 - 0.5; }
    if (t < pre - 0.1) push(t, pre, 'close', { player: first.server, ritual: true });
    cur = pre;
  }
  for (let n = 0; n < pts.length; n++) {
    const P = pts[n], st = P.strokes[0].t;
    const rs = st - 1.75;
    if (rs > cur + 0.1) {
      // between points (the SIM compresses dead time to a few seconds: one or two cuts)
      const prev = pts[n - 1];
      const gap = rs - cur;
      const change = prev && prev.sides[0] !== P.sides[0];
      let t = cur;
      const rit = P.strokes[0].ritual;
      if (gap < 1.6) push(t, rs, 'main');
      else if (gap < 8 && !change) {
        const showWinner = prev && prev.winnerIdx >= 0 && (prev.big || prev.end === 'ace' || prev.end === 'winner' || n % 2 === 0);
        if (showWinner && rit && gap > 4.5) { push(t, rit.t0, 'close', { player: prev.winnerIdx }); push(rit.t0, rs, 'close', { player: P.server, ritual: true }); }
        else push(t, rs, 'close', showWinner ? { player: prev.winnerIdx } : { player: P.server, ritual: !!rit });
      } else {
        const seq = [];
        if (prev && prev.winnerIdx >= 0) seq.push(['close', 2.8, { player: prev.winnerIdx }]);
        if (change) seq.push(['side', 3.5], ['close', 3, { player: 1 - (prev?.winnerIdx ?? 0) }], ['wide', 5], ['low', 4]);
        else seq.push([(n % 3 === 0) ? 'low' : (n % 3 === 1 ? 'side' : 'wide'), 3.2]);
        const tailStart = rit ? Math.max(cur, rit.t0 - 0.3) : rs - Math.min(2.5, gap * 0.25);
        for (const [ty, d, x] of seq) { if (t + d > tailStart - 0.8) break; push(t, t + d, ty, x); t += d; }
        if (t < tailStart) push(t, tailStart, gap > 20 ? 'wide' : 'side');
        push(Math.max(t, tailStart), rs, 'close', { player: P.server, ritual: !!rit });
      }
    }
    const re = (pts[n + 1] ? Math.min(P.t1 + 0.3, pts[n + 1].strokes[0].t - 1.75) : P.t1 + 0.8);
    rallyShots(P, Math.max(cur, rs), re, push);
    cur = Math.max(cur, re);
  }
  // match over
  const lp = pts[pts.length - 1], W = lp.winnerIdx >= 0 ? lp.winnerIdx : 0;
  push(cur, cur + 4, 'close', { player: W });
  push(cur + 4, rp.duration + 30, 'side', { handshake: true });
  return out;
}

// the rally coverage: main cam; escalating rallies cut faster (main -> tele -> side ...) right after contacts; net
// exchanges go to the low net cam; a boom finish gets a punch-in on the hitter around the final contact
function rallyShots(P, a, b, push) {
  const st = P.strokes, tags = P.tags || [];
  const last = st[st.length - 1];
  const boom = tags.includes('boom');
  const punch = boom ? { punch: last.t, hitter: last.pi, C: last.C } : {};
  const nonServe = st.filter(s => s.kind !== 'serve');
  const esc = tags.includes('escalation') || tags.includes('long_rally') || nonServe.length >= 9;
  // net phase: from the shot before the first volley/smash (the approach) to the end
  let netFrom = null;
  const jv = st.findIndex(s => (s.kind === 'volley' || s.kind === 'smash') && Math.abs(s.root[1]) < 7.5);
  if (jv > 0 && (tags.includes('net_rush') || jv >= 2)) netFrom = st[jv - 1].t + 0.08;
  const cuts = [];      // [t, type]
  if (esc) {
    const seq = ['tele', 'side', 'main', 'tele', 'main', 'side'];
    let c = 0;
    for (let j = 3; j < st.length - 1; j += 2) {
      const t = st[j].t + 0.06;
      if (netFrom != null && t >= netFrom - 0.3) break;
      if (last.t - t < 0.9) break;              // keep the finish on one camera
      cuts.push([t, seq[c++ % seq.length], j]);
    }
  }
  if (netFrom != null && netFrom > a + 0.4 && netFrom < b - 0.4) cuts.push([netFrom, 'net', -1]);
  let t0 = a, type = 'main', heat = 0;
  for (const [t, ty, j] of cuts) {
    if (t <= t0 + 0.35) { type = ty; continue; }
    push(t0, t, type, { rally: P.k, heat, ...(last.t >= t0 && last.t < t ? punch : {}) });
    t0 = t; type = ty; heat = j > 0 ? Math.min(1, j / 14) : heat;
  }
  push(t0, b, type, { rally: P.k, heat: P.heat != null ? +P.heat : esc ? Math.min(1, nonServe.length / 14) : 0, ...punch });
}

export function createDirector(camera, rp, h) {
  const plan = buildShotPlan(rp);
  let forced = null, replay = null;
  const wrapped = new WeakMap();
  const _t = new THREE.Vector3(), _p = new THREE.Vector3();
  const fitFov = (vfov, halfW, dist) => {
    // widen the lens on narrow screens so the court width still fits
    const need = 2 * Math.atan(Math.tan(Math.atan(halfW / dist)) / Math.max(0.3, camera.aspect)) * 180 / Math.PI;
    return Math.max(vfov, need);
  };
  function shotAt(t) {
    if (replay) return replay;
    if (forced) return forced;
    let lo = 0, hi = plan.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (plan[m].t0 <= t) lo = m; else hi = m - 1; }
    return plan[lo] || { type: 'main', t0: 0, t1: 1e9 };
  }
  // smoothed ball x/z: the mean over the last 0.8 s (pure, no state)
  function ballFollow(t) {
    let sx = 0, sz = 0, n = 0;
    for (let i = 0; i < 8; i++) { const b = h.ballPos(t - i * 0.1); if (b) { sx += b[0]; sz += b[2]; n++; } }
    return n ? [sx / n, sz / n] : [0, 0];
  }
  function pose(t) {
    const s = shotAt(t);
    const dur = Math.max(0.01, (s.t1 ?? t + 1) - (s.t0 ?? t));
    const u = s.t0 != null ? clamp((t - s.t0) / dur, 0, 1) : 0.5;
    let fov = 30;
    switch (s.type) {
      case 'main': case 'reverse': {
        const z = s.type === 'reverse' ? 1 : -1;
        const [fx] = ballFollow(t);
        const x = clamp(fx, -4, 4);
        _p.set(x * 0.2, 12.6, z * (BL + 19.2));
        _t.set(x * 0.28, 0.0, z * 2.5);
        fov = fitFov(26 - 3 * (s.heat || 0), 6.6 - 1.2 * (s.heat || 0), BL + 19);
        break;
      }
      case 'tele': {
        // long lens from behind the near baseline, tighter, following the ball (the intense rally view)
        const z = -1, b = h.ballPos(t) || [0, 1, 0];
        const [fx, fz] = ballFollow(t);
        _p.set(clamp(fx, -4, 4) * 0.25, 9.5, z * (BL + 21));
        _t.set(clamp(fx * 0.6 + b[0] * 0.4, -5, 5), 0.6, clamp(fz * 0.7, -9, 9));
        fov = fitFov(17, 4.2, BL + 21 + fz * 0.7);
        break;
      }
      case 'net': {
        // low net cam beside the net post (the side away from the chair), framing both players
        const q = h.playerPos(0, t), r = h.playerPos(1, t);
        const mz = (q.z + r.z) / 2, mx = (q.x + r.x) / 2, spread = Math.abs(q.z - r.z);
        _p.set(-7.4, 0.62, clamp(mz * 0.4, -3, 3) - 0.8);
        _t.set(mx * 0.5, 0.95, mz);
        const dist = Math.hypot(_p.x - _t.x, _p.z - _t.z);
        const hh = Math.atan((spread / 2 + 1.6) / Math.max(2, dist));
        fov = clamp(2 * Math.atan(Math.tan(hh) / Math.max(0.3, camera.aspect)) * 180 / Math.PI, 24, 62);
        break;
      }
      case 'side': {
        const [, fz] = ballFollow(t);
        const k = s.handshake ? 0 : clamp(fz, -6, 6);
        _p.set(-15.5, 10.8, k * 0.4 + (u - 0.5) * 2);
        _t.set(0, 0.6, k * 0.55);
        fov = 40;
        break;
      }
      case 'wide': {
        const a = -2.2 + 0.25 * u + (s.t0 || 0) * 0.013;
        _p.set(Math.cos(a) * 24, 20, Math.sin(a) * 24);
        _t.set(0, 0, 0);
        fov = 50;
        break;
      }
      case 'low': {
        const sideX = ((s.t0 | 0) % 2 ? 1 : -1);
        _p.set(sideX * 7.5, 0.9, -(BL + 5.2));
        const q = h.playerPos(0, t), r = h.playerPos(1, t);
        const near = (q.z < r.z ? q : r);
        _t.set(near.x * 0.6, 1.0, near.z * 0.4);
        fov = 30;
        break;
      }
      case 'close': {
        const q = h.playerPos(s.player ?? 0, t);
        const fx = Math.sin(q.yaw), fz = Math.cos(q.yaw);
        const side = ((s.t0 | 0) % 2 ? 1 : -1);
        // in front of the player (where they look), a little to the side, chest height; slow push in
        const d = 4.9 - 0.5 * u;
        _p.set(q.x + fx * d + fz * side * 1.1, 1.55, q.z + fz * d - fx * side * 1.1);
        // keep the camera inside the stadium walls
        _p.x = clamp(_p.x, -9.4, 9.4); _p.z = clamp(_p.z, -17.8, 17.8);
        _t.set(q.x, s.ritual ? 1.2 : 1.42, q.z);
        fov = s.ritual ? 25 : 19.5;
        break;
      }
      case 'player': {
        // side-on to the player (stroke study / replay angle)
        const q = h.playerPos(s.player ?? 0, t);
        const fx = Math.sin(q.yaw), fz = Math.cos(q.yaw), sd = s.flip ? -1 : 1;
        _p.set(q.x + fz * 5.2 * sd + fx * 2.2, 1.5, q.z - fx * 5.2 * sd + fz * 2.2);
        _t.set(q.x + fx * 0.3, 1.0, q.z + fz * 0.3);
        fov = 34;
        break;
      }
      case 'overhead': { _p.set(0.01, 42, -3); _t.set(0, 0, 0); fov = 42; break; }
      case 'replay': {
        const b = h.ballPos(t) || h.ballPos(s.focusT ?? t) || [0, 1, 0];
        const cam = s.cam || 'side';
        if (cam === 'boom' && s.C) {
          // the boom replay: low, in front of the hitter (net side), a slow push in on the contact
          const C = s.C, u2 = clamp((t - s.t0) / Math.max(0.1, s.t1 - s.t0), 0, 1);
          const sx = C[0] > 0.3 ? -1 : C[0] < -0.3 ? 1 : (s.player ? 1 : -1), sz = C[2] > 0 ? -1 : 1;
          const d = 1 - 0.18 * u2;
          _p.set(C[0] + sx * 3.6 * d, 0.85 + 0.25 * u2, C[2] + sz * 3.4 * d);
          _t.set(C[0] * 0.85 + b[0] * 0.15, Math.max(0.7, C[1] * 0.75 + 0.2), C[2] * 0.85 + b[2] * 0.15);
          fov = 34;
        } else if (cam === 'behind') {
          const q = h.playerPos(s.player ?? 0, t);
          const fz = Math.cos(q.yaw), fx = Math.sin(q.yaw);
          _p.set(q.x - fx * 3.6 + 0.8, 2.1, q.z - fz * 3.6);
          _t.set(b[0] * 0.5 + q.x * 0.5, 1.0, b[2] * 0.6 + q.z * 0.4);
          fov = 40;
        } else if (cam === 'high') {
          _p.set(b[0] * 0.5 + 6, 12, b[2] * 0.7 - 10); _t.set(b[0], b[1] * 0.5, b[2]); fov = 34;
        } else if (cam === 'low') {
          _p.set(-7.5, 0.55, clamp(b[2] * 0.85, -15, 15) - 4); _t.set(b[0], Math.max(0.4, b[1]), b[2]); fov = 34;
        } else {
          _p.set(8.6, 1.6, clamp(b[2] * 0.9, -15, 15) - 2.5); _t.set(b[0], Math.max(0.5, b[1] * 0.8 + 0.2), b[2]); fov = 36;
        }
        break;
      }
      default: _p.set(0, 10, -28); _t.set(0, 0, 0);
    }
    // boom punch-in: the lens tightens on the hitter through the final contact, then lets go
    if (s.punch != null && s.type !== 'replay') {
      const w = sm((t - (s.punch - 0.6)) / 0.45) * (1 - sm((t - (s.punch + 0.75)) / 0.45));
      if (w > 0.001) {
        const C = s.C, dist = Math.hypot(_p.x - C[0], _p.y - C[1], _p.z - C[2]);
        _t.set(_t.x + (C[0] - _t.x) * w, _t.y + (C[1] * 0.75 - _t.y) * w, _t.z + (C[2] - _t.z) * w);
        const tight = 2 * Math.atan(2.4 / Math.max(2, dist)) * 180 / Math.PI;
        fov = fov + (Math.min(fov, tight) - fov) * w;
      }
    }
    camera.position.copy(_p); camera.lookAt(_t);
    if (Math.abs(camera.fov - fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
    return s;
  }
  return {
    plan, pose, shotAt,
    force(type, extra) { forced = type ? { type, t0: 0, t1: 1e9, ...(extra || {}) } : null; },
    setReplay(r) { if (!r) { replay = null; return; } if (!wrapped.has(r)) wrapped.set(r, { type: 'replay', ...r }); replay = wrapped.get(r); },
  };
}
