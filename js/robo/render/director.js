// ROBO ARENA render: TV-style camera director (v2: broadcast-tight). A shot list is planned once per match from the
// events (deterministic); each frame's camera is a pure function of (shot, t, robot poses), then made safe: kept
// inside the arena screens, out of every robot's body and above the floor/pit, so the lens never clips.
// Coverage: tight follow on the action pair (most of the match), low hard-cam (telephoto from the screens),
// impact close-ups on big hits/severs, a quick cut to a wide on pits/flips/throws, ffa4 focus = the hottest fight,
// slow-mo replay camera (viewer.replay), winner orbit.
import * as THREE from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function hashf(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
const HALF = 7.35;          // keep the lens this far inside the screens (arena is 16 x 16, walls at +-8)
const BODY_R = 1.2;         // min lens distance from any robot centre (tank hull ~0.5 m half-length + weapons + margin)

export function createDirector(camera, rp, api) {
  // api: { robotPos(id, t) -> {x,y,z}|null, hazard(id) }
  const ids = rp.robots.map(r => r.id);
  const hits = rp.events.filter(e => e.type === 'hit' && ids.includes(e.attacker) && ids.includes(e.victim));
  const outT = new Map();
  for (const e of rp.events) if ((e.type === 'pit' || e.type === 'out' || e.type === 'eliminated' || e.type === 'ko') && e.robot && !outT.has(e.robot)) outT.set(e.robot, e.t);
  const alive = (id, t) => !(outT.has(id) && outT.get(id) < t - 1.5);
  const shots = plan(rp, ids, hits, alive);
  const V = new THREE.Vector3(), L = new THREE.Vector3(), tmp = new THREE.Vector3();
  let shake = 0, shakeT = 0, forced = null, replay = null;

  /** smoothed centroid + spread of a robot set (stateless window average) */
  function centroid(t, out, set = null) {
    let n = 0, x = 0, y = 0, z = 0, mx = 1e9, Mx = -1e9, mz = 1e9, Mz = -1e9;
    for (const id of set || ids) {
      for (let k = 0; k < 5; k++) {
        const p = api.robotPos(id, Math.max(0, t - k * 0.1));
        if (!p || p.y < -1.0) continue;
        x += p.x; y += p.y; z += p.z; n++;
        mx = Math.min(mx, p.x); Mx = Math.max(Mx, p.x); mz = Math.min(mz, p.z); Mz = Math.max(Mz, p.z);
      }
    }
    if (!n) { out.set(0, 0.2, 0); out.spread = 2; return out; }
    out.set(x / n, clamp(y / n, 0.1, 1.5), z / n);
    out.spread = Math.max(0.8, Math.hypot(Mx - mx, Mz - mz));
    out.dir = Math.atan2(Mz - mz, Mx - mx);
    return out;
  }
  /** the hottest fight at t: the pair with the most recent hit energy, else the closest live pair */
  function hotPair(t) {
    if (ids.length <= 2) return ids.filter(id => alive(id, t)).length ? ids : ids;
    const heat = new Map();
    for (const e of hits) {
      if (e.t > t + 0.3) break;
      if (e.t < t - 6) continue;
      const k = [e.attacker, e.victim].sort().join('|');
      heat.set(k, (heat.get(k) || 0) + (e.dmg || 5) * Math.exp(-(t - e.t) / 2.5) * (e.big ? 2 : 1));
    }
    let best = null, bv = 0;
    for (const [k, v] of heat) { const [a, b] = k.split('|'); if (alive(a, t) && alive(b, t) && v > bv) { bv = v; best = [a, b]; } }
    if (best) return best;
    let bd = 1e9;
    const live = ids.filter(id => alive(id, t));
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const p = api.robotPos(live[i], t), q = api.robotPos(live[j], t);
      if (!p || !q) continue;
      const d = Math.hypot(p.x - q.x, p.z - q.z);
      if (d < bd) { bd = d; best = [live[i], live[j]]; }
    }
    return best || live.slice(0, 2);
  }
  const C = new THREE.Vector3();

  function pose(t) {
    const s = replay ? replay : forced ? { ...forced, t0: forced.t0 ?? 0, t1: 1e9 } : shotAt(shots, t);
    const u = t - s.t0;
    let safe = true, subject = null;
    switch (s.type) {
      case 'crane': {   // establishing: high orbit dropping toward the robots
        centroid(t, C);
        const a = s.a + u * 0.07, rad = 11 - u * 0.6, h = 8.5 - u * 0.75;
        V.set(Math.cos(a) * rad, Math.max(2.6, h), Math.sin(a) * rad); L.set(C.x * 0.6, 0.2, C.z * 0.6);
        camera.fov = 40; safe = false; break;
      }
      case 'wide': {    // high three-quarter wide framed on the action (pits / flips / throws)
        const set = s.robots && s.robots.length ? s.robots : hotPair(s.t0 + 0.2);
        centroid(t, C, set);
        const fx = s.focus ? s.focus[0] * 0.5 + C.x * 0.5 : C.x, fz = s.focus ? s.focus[2] * 0.5 + C.z * 0.5 : C.z;
        const a = s.a + u * 0.05 * s.dir;
        V.set(fx + Math.cos(a) * 5.2, 4.2, fz + Math.sin(a) * 5.2); L.set(fx, 0.15, fz);
        camera.fov = 44; break;
      }
      case 'overhead': {
        centroid(t, C);
        V.set(C.x * 0.7 + 0.01, 11, C.z * 0.7 + 2.2); L.set(C.x * 0.7, 0, C.z * 0.7);
        camera.fov = 46; safe = false; break;
      }
      case 'tight': {   // broadcast follow: low and close on the action pair, side-on to the line between them
        const set = subject = s.pair || hotPair(t);
        centroid(t, C, set);
        const side = s.side ?? 1;
        const perp = (C.dir ?? s.a) + side * Math.PI / 2 + Math.sin(u * 0.25 + s.a) * 0.35;
        const dist = clamp(1.7 + C.spread * 0.85, 2.0, 4.6);
        V.set(C.x + Math.cos(perp) * dist, 0.55 + dist * 0.16, C.z + Math.sin(perp) * dist);
        L.set(C.x, 0.18, C.z);
        camera.fov = clamp(34 + C.spread * 3, 34, 50); break;
      }
      case 'hard': {    // low hard-cam: fixed spot just inside the screens, long lens tracking the action
        const set = subject = s.pair || hotPair(t);
        centroid(t, C, set);
        V.set(s.px, 0.45, s.pz); L.set(C.x, 0.2, C.z);
        const d = Math.hypot(C.x - s.px, C.z - s.pz);
        // keep the pair ~1.6 m + spread tall in frame: narrow the lens with distance
        camera.fov = clamp(2 * THREE.MathUtils.radToDeg(Math.atan((0.75 + C.spread * 0.55) / Math.max(1, d))), 12, 50); break;
      }
      case 'chase': {   // behind one robot, low (anti-clip pushes it clear of the robot itself)
        const p0 = api.robotPos(s.robot, t), p1 = api.robotPos(s.robot, Math.max(0, t - 0.6));
        if (!p0 || !p1 || p0.y < -1) { centroid(t, C); V.set(C.x + 4, 2.5, C.z + 4); L.copy(C); break; }
        let dx = p0.x - p1.x, dz = p0.z - p1.z;
        if (Math.hypot(dx, dz) < 0.15) { dx = -p0.x; dz = -p0.z; }
        const k = Math.hypot(dx, dz) || 1; dx /= k; dz /= k;
        V.set(p0.x - dx * 2.4, 0.95, p0.z - dz * 2.4);
        L.set(p0.x + dx * 1.6, 0.2, p0.z + dz * 1.6);
        camera.fov = 46; break;
      }
      case 'impact': {  // close, low, slowly orbiting the impact point
        const fp = s.focus;
        const pA = s.robots && s.robots.length ? centroid(t, C, s.robots) : centroid(t, C, hotPair(t));
        const fx = fp ? pA.x * 0.55 + fp[0] * 0.45 : pA.x, fz = fp ? pA.z * 0.55 + fp[2] * 0.45 : pA.z;
        const a = s.a + u * 0.16;
        const rad = clamp(1.8 + pA.spread * 0.45, 2.0, 3.6);
        V.set(fx + Math.cos(a) * rad, 0.42 + (s.h || 0) * 0.6, fz + Math.sin(a) * rad);
        L.set(fx, 0.2, fz);
        camera.fov = 40; break;
      }
      case 'hazard': {
        const h = api.hazard(s.id); const [x, , z] = h?.h.pos || [0, 0, 0];
        const a = s.a + u * 0.1;
        const big = h && (h.kind === 'forge' || h.kind === 'vent') ? 1.5 : 1;
        const isPit = h && h.kind === 'pit';
        const dist = isPit ? 3.2 : 3.6 * big, hgt = isPit ? 2.6 : 1.4 * big;
        V.set(x + Math.cos(a) * dist, hgt, z + Math.sin(a) * dist);
        L.set(x, h && h.kind === 'forge' ? 1.0 : isPit ? -0.5 : 0.1, z);
        camera.fov = 44; break;
      }
      case 'replay': {  // slow-mo replay: low, tight, slowly orbiting the moment; framed on the pair involved
        const pA = s.robots && s.robots.length ? centroid(t, C, s.robots) : centroid(t, C, hotPair(t));
        const fp = s.focus && t > s.t - 0.4 ? s.focus : null;
        const fx = fp ? pA.x * 0.5 + fp[0] * 0.5 : pA.x, fz = fp ? pA.z * 0.5 + fp[2] * 0.5 : pA.z;
        const a = s.a + u * 0.3;
        const rad = clamp(2.0 + pA.spread * 0.4, 2.3, 3.6);
        V.set(fx + Math.cos(a) * rad, 0.55 + pA.spread * 0.05, fz + Math.sin(a) * rad);
        L.set(fx, 0.2, fz);
        camera.fov = 38; break;
      }
      case 'winner': {
        const w = (rp.result?.winners || []).filter(id => ids.includes(id));
        centroid(t, C, w.length ? w : null);
        const a = s.a + u * 0.22;
        V.set(C.x + Math.cos(a) * 2.6, 0.85 + Math.min(1, u * 0.05), C.z + Math.sin(a) * 2.6);
        L.set(C.x, 0.3, C.z);
        camera.fov = 40; break;
      }
      default: centroid(t, C); V.set(8, 6, 8); L.copy(C);
    }
    if (safe) makeSafe(t, subject || s.robots || (s.robot ? [s.robot] : null));
    V.y = Math.max(V.y, 0.3);
    if (shake > 0.001) {
      const k = shake;
      V.x += (hashf(shakeT * 61) - 0.5) * 0.14 * k; V.y += (hashf(shakeT * 47 + 3) - 0.5) * 0.1 * k; L.x += (hashf(shakeT * 53 + 7) - 0.5) * 0.06 * k;
    }
    // portrait / narrow screens: keep the horizontal coverage of a 16:9 frame (capped)
    if (camera.aspect < 1.5) {
      const h = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * (1.5 / camera.aspect);
      camera.fov = Math.min(95, THREE.MathUtils.radToDeg(Math.atan(h)) * 2);
    }
    camera.position.copy(V); camera.lookAt(L); camera.updateProjectionMatrix();
    return s;
  }

  /** keep the lens inside the screens, out of every robot (and the debris-free air above them), above the pit */
  function makeSafe(t, subject) {
    for (let iter = 0; iter < 3; iter++) {
      // walls: if outside, slide along the look line toward the target until inside
      if (Math.abs(V.x) > HALF || Math.abs(V.z) > HALF) {
        const dx = V.x - L.x, dz = V.z - L.z;
        let f = 1;
        if (Math.abs(V.x) > HALF && Math.abs(dx) > 1e-4) f = Math.min(f, (Math.sign(V.x) * HALF - L.x) / dx);
        if (Math.abs(V.z) > HALF && Math.abs(dz) > 1e-4) f = Math.min(f, (Math.sign(V.z) * HALF - L.z) / dz);
        f = clamp(f, 0.15, 1);
        V.x = L.x + dx * f; V.z = L.z + dz * f;
        V.y = Math.max(V.y, L.y + 0.35 + (1 - f) * 1.4);      // pulled in -> rise a little so the pair stays in frame
        V.x = clamp(V.x, -HALF, HALF); V.z = clamp(V.z, -HALF, HALF);
      }
      // robots: push the lens out radially (and up) from any robot it would sit inside
      let moved = false;
      for (const id of ids) {
        const p = api.robotPos(id, t); if (!p || p.y < -0.6) continue;
        const dx = V.x - p.x, dz = V.z - p.z, d = Math.hypot(dx, dz);
        if (d < BODY_R && V.y < p.y + 0.95) {
          const k = (BODY_R - d) / Math.max(d, 0.05);
          V.x += dx * k; V.z += dz * k; V.y = Math.max(V.y, p.y + 0.6); moved = true;
        }
      }
      // never put the lens between the target and a robot so close it fills the frame: lift over near occluders
      const lx = L.x - V.x, lz = L.z - V.z, ll = Math.hypot(lx, lz) || 1;
      for (const id of ids) {
        if (subject && subject.includes(id)) continue;      // the subject in the foreground is fine; others get looked over
        const p = api.robotPos(id, t); if (!p || p.y < -0.6) continue;
        const px = p.x - V.x, pz = p.z - V.z, along = (px * lx + pz * lz) / ll;
        if (along <= 0.05 || along > ll - 0.6) continue;
        const off = Math.abs(px * lz - pz * lx) / ll;
        if (along < 1.4 && off < 0.5) { V.y = Math.max(V.y, p.y + 0.75 + (1.4 - along) * 0.4); }
      }
      if (!moved) break;
    }
    for (const h of rp.arena?.hazards || []) if (h.kind === 'pit') {
      if (Math.abs(V.x - h.pos[0]) < h.dims[0] / 2 + 0.3 && Math.abs(V.z - h.pos[2]) < h.dims[2] / 2 + 0.3) V.y = Math.max(V.y, 1.4);
    }
  }
  function addShake(k) { shake = Math.min(1.2, shake + k); }
  function tick(dt) { shake *= Math.exp(-dt * 5); shakeT += dt; }
  function force(type, extra = {}) { forced = type ? { type, a: 0.6, dir: 1, h: 0.2, side: 1, ...extra } : null; }
  function setReplay(r) { replay = r ? { type: 'replay', a: r.angle ?? hashf(r.t * 3.7) * 6.28, ...r } : null; }
  return { pose, addShake, tick, shots, force, setReplay, hotPair };
}

function shotAt(shots, t) {
  let lo = 0, hi = shots.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (shots[m].t0 <= t) lo = m; else hi = m - 1; }
  return shots[lo];
}

/** deterministic shot plan: tight/hard-cam coverage cut every 3-6 s, impact + wide + hazard cuts on key moments */
function plan(rp, ids, hits, alive) {
  const end = rp.result?.time ?? rp.secs;
  let seed = 0; for (const c of String(rp.seed)) seed = (seed * 31 + c.charCodeAt(0)) % 100000;
  let k = 0; const R = () => hashf(seed + (k++) * 7.13);
  const moments = [];
  const pitId = (rp.arena?.hazards || []).find(h => h.kind === 'pit')?.id;
  const live = (arr) => arr.filter(x => ids.includes(x));
  for (const e of rp.events) {
    if (e.t > end + 0.1) continue;
    if (e.type === 'sever' && e.pos) moments.push({ t: e.t, type: 'impact', focus: e.pos, robots: live([e.robot, e.by]), pri: 3, len: 2.4 });
    else if (e.type === 'hit' && e.big && !e.cut && e.pos) moments.push({ t: e.t, type: 'impact', focus: e.pos, robots: live([e.attacker, e.victim]), pri: 2, len: 1.9 });
    else if (e.type === 'flip' && e.pos) moments.push({ t: e.t, type: 'wide', focus: e.pos, robots: live([e.robot, e.by]), pri: 2.5, len: 2.4, lead: 0.35 });
    else if (e.type === 'hazard' && e.kind === 'pit' && e.state === 'warn') moments.push({ t: e.t + 0.2, type: 'hazard', id: e.id, pri: 2.4, len: 2.6, lead: 0 });
    else if (e.type === 'hazard' && e.kind === 'forge' && e.state === 'warn') moments.push({ t: e.t + 0.6, type: 'hazard', id: e.id, pri: 1, len: 2.0, lead: 0 });
    else if (e.type === 'pit' && e.robot && pitId) moments.push({ t: e.t, type: 'wide', focus: (rp.arena.hazards.find(h => h.id === pitId) || {}).pos, robots: live([e.robot, e.by]), pri: 3.5, len: 3.0, lead: 1.4 });
    else if ((e.type === 'pit' || e.type === 'out') && e.robot) moments.push({ t: e.t, type: 'wide', focus: e.pos || null, robots: live([e.robot, e.by]), pri: 3.5, len: 3.0, lead: 1.4 });
  }
  moments.sort((a, b) => b.pri - a.pri || a.t - b.t);
  const chosen = [];
  for (const m of moments) {
    const lead = m.lead ?? 0.5;
    const t0 = m.t - lead, t1 = t0 + m.len;
    if (t0 < 3.2) continue;
    if (chosen.some(c => t0 < c.t1 + 0.9 && t1 > c.t0 - 0.9)) continue;
    chosen.push({ ...m, t0, t1 });
  }
  chosen.sort((a, b) => a.t0 - b.t0);
  // coverage between moments: mostly tight follows, low hard-cams, an occasional chase or wide
  const shots = [{ type: 'crane', t0: -10, t1: 3.2, a: R() * 6.28, dir: 1 }];
  const fill = ['tight', 'hard', 'tight', 'tight', 'chase', 'hard', 'tight', 'wide', 'tight', 'hard'];
  const spots = [[-6.9, -6.9], [6.9, -6.9], [6.9, 6.9], [-6.9, 6.9], [0, -7.1], [7.1, 0], [0, 7.1], [-7.1, 0]];
  let t = 3.2, fi = Math.floor(R() * fill.length), ci = 0;
  while (t < end) {
    const next = chosen[ci];
    if (next && next.t0 <= t + 0.01) {
      shots.push({ type: next.type, t0: Math.max(t, next.t0), t1: next.t1, focus: next.focus, robots: next.robots, id: next.id, a: R() * 6.28, h: R() * 0.5, dir: R() < 0.5 ? -1 : 1 });
      t = next.t1; ci++; continue;
    }
    const lim = next ? next.t0 : end;
    const len = Math.min(lim - t, 3 + R() * 3);
    if (len < 1.0) { if (shots.length) shots[shots.length - 1].t1 = lim; t = lim; continue; }
    const type = fill[fi++ % fill.length];
    const sh = { type, t0: t, t1: t + len, a: R() * 6.28, dir: R() < 0.5 ? -1 : 1, side: R() < 0.5 ? -1 : 1, h: 0.2 };
    // the subject: ffa4 / 2v2 follow the hottest fight at the start of the shot (locked for the shot: no jitter)
    if (type === 'tight' || type === 'hard' || type === 'chase') {
      sh.pair = pickPair(rp, ids, hits, alive, t + 0.2);
      sh.robot = sh.pair[Math.floor(R() * sh.pair.length)];
    }
    if (type === 'hard') {   // the screen spot farthest... no: nearest corner/edge cam to the action at shot start
      const P = pairPos(rp, sh.pair, t);
      let best = spots[0], bd = 1e9;
      for (const sp of spots) { const d = Math.hypot(sp[0] - P[0], sp[1] - P[1]); const score = Math.abs(d - 4.2); if (score < bd) { bd = score; best = sp; } }
      sh.px = best[0]; sh.pz = best[1];
    }
    shots.push(sh);
    t += len;
  }
  shots.push({ type: 'winner', t0: end + 0.3, t1: 1e9, a: R() * 6.28 });
  return shots;
}
function pickPair(rp, ids, hits, alive, t) {
  if (ids.length <= 2) return ids.slice();
  const heat = new Map();
  for (const e of hits) {
    if (e.t > t + 2) break;
    if (e.t < t - 6) continue;
    const k = [e.attacker, e.victim].sort().join('|');
    heat.set(k, (heat.get(k) || 0) + (e.dmg || 5) * Math.exp(-Math.abs(t - e.t) / 2.5) * (e.big ? 2 : 1));
  }
  let best = null, bv = 0;
  for (const [k, v] of heat) { const [a, b] = k.split('|'); if (alive(a, t) && alive(b, t) && v > bv) { bv = v; best = [a, b]; } }
  if (best) return best;
  const liveIds = ids.filter(id => alive(id, t));
  return liveIds.length >= 2 ? liveIds.slice(0, 2) : ids.slice(0, 2);
}
/** mid-point of a pair at t straight from the recorded frames (plan time, no three) */
function pairPos(rp, pair, t) {
  let x = 0, z = 0, n = 0;
  for (const id of pair) {
    const r = rp.robotById.get(id), upid = (r?.units && r.units[0]) || 'chassis';
    const b = rp.bodies.find(q => !q.debris && q.robot === id && q.pid === upid);
    if (!b) continue;
    const i = clamp(Math.floor(t * rp.hz) - b.f0, 0, b.n - 1) * 7;
    x += b.f[i]; z += b.f[i + 2]; n++;
  }
  return n ? [x / n, z / n] : [0, 0];
}
