// ROBO ARENA render: MatchData decoding + stateless sampling (per docs/robo-api.md, v1).
// Self-contained (no three, no sim imports) so the viewer never couples to the sim internals.

function b64ToF32(s) {
  if (s instanceof Float32Array) return s;
  if (Array.isArray(s)) return Float32Array.from(s);
  if (typeof s !== 'string') return new Float32Array(0);
  const bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary');
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Float32Array(u8.buffer, 0, u8.byteLength >> 2);
}

/** decode once; returns a normalised replay object used by the viewer */
export function prepareMatch(md) {
  const hz = md.hz || 30;
  const nF = md.nFrames || 0;
  const bodies = (md.bodies || []).map(b => ({
    bid: b.bid, robot: b.robot, pid: b.pid, debris: !!b.debris, parts: b.parts || [b.pid],
    f0: b.f0 || 0, n: b.n ?? nF, f: b64ToF32(b.frames),
  }));
  const byBid = new Map(bodies.map(b => [b.bid, b]));
  const channels = new Map();
  for (const c of md.channels || []) channels.set(c.ch, { ...c, f0: c.f0 || 0, d: b64ToF32(c.data) });
  const robots = (md.robots || []).map((r, idx) => ({ ...r, idx }));
  const robotById = new Map(robots.map(r => [r.id, r]));
  const hpCh = new Map();
  for (const c of channels.values()) if (c.kind === 'hp' && (c.pid == null)) hpCh.set(c.robot, c);
  const events = (md.events || []).slice().sort((a, b) => a.t - b.t);
  // per-part cumulative damage timeline (for the dent/scorch shader)
  const partDmg = new Map();   // key robot|pid -> [{t, v}]
  for (const r of robots) for (const p of r.parts || []) partDmg.set(r.id + '|' + p.pid, [{ t: -1, v: 0, hp: p.hp || 100 }]);
  for (const e of events) {
    if (e.type !== 'hit' || !e.victim || e.pid == null) continue;
    const key = e.victim + '|' + e.pid, L = partDmg.get(key);
    if (!L) continue;
    const prev = L[L.length - 1];
    L.push({ t: e.t, v: Math.min(1, prev.v + (e.dmg || 0) / (L[0].hp || 100)), big: !!e.big });
  }
  const severs = events.filter(e => e.type === 'sever');
  const duration = md.duration || nF / hz;
  return {
    md, v: md.v, hz, nF, duration, secs: md.secs || 180, mode: md.mode, seed: md.seed,
    arena: md.arena || null, robots, robotById, bodies, byBid, channels, hpCh, events, partDmg, severs,
    weapons: md.weapons || [], highlights: md.highlights || [], thoughts: md.thoughts || [], result: md.result || null,
  };
}

const _p = [0, 0, 0], _q = [0, 0, 0, 1];
/** body pose at t -> writes into p (3) and q (4); returns false when the body doesn't exist at t */
export function bodyPose(rp, b, t, p = _p, q = _q) {
  const fr = t * rp.hz - b.f0;
  if (b.n <= 0 || fr < 0) return false;
  const last = b.n - 1;
  let i = Math.floor(fr), u = fr - i;
  if (i >= last) { i = last; u = 0; }
  const f = b.f, a = i * 7, c = Math.min(last, i + 1) * 7;
  p[0] = f[a] + (f[c] - f[a]) * u; p[1] = f[a + 1] + (f[c + 1] - f[a + 1]) * u; p[2] = f[a + 2] + (f[c + 2] - f[a + 2]) * u;
  // nlerp with hemisphere fix (frames are 33 ms apart: indistinguishable from slerp)
  let qx = f[c + 3], qy = f[c + 4], qz = f[c + 5], qw = f[c + 6];
  if (f[a + 3] * qx + f[a + 4] * qy + f[a + 5] * qz + f[a + 6] * qw < 0) { qx = -qx; qy = -qy; qz = -qz; qw = -qw; }
  let x = f[a + 3] + (qx - f[a + 3]) * u, y = f[a + 4] + (qy - f[a + 4]) * u, z = f[a + 5] + (qz - f[a + 5]) * u, w = f[a + 6] + (qw - f[a + 6]) * u;
  const l = Math.hypot(x, y, z, w) || 1;
  q[0] = x / l; q[1] = y / l; q[2] = z / l; q[3] = w / l;
  return true;
}
/** channel value at t (lerped), or fallback */
export function chanAt(rp, ch, t, fallback = 0) {
  const c = rp.channels.get(ch);
  if (!c || !c.d.length) return fallback;
  const fr = t * rp.hz - c.f0;
  if (fr <= 0) return c.d[0];
  const last = c.d.length - 1;
  const i = Math.floor(fr); if (i >= last) return c.d[last];
  const u = fr - i; return c.d[i] + (c.d[i + 1] - c.d[i]) * u;
}
export function hpAt(rp, robotId, t) {
  const c = rp.hpCh.get(robotId);
  return c ? chanAt(rp, c.ch, t, 1) : 1;
}
export function partDamageAt(rp, robotId, pid, t) {
  const L = rp.partDmg.get(robotId + '|' + pid);
  if (!L) return 0;
  let lo = 0, hi = L.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (L[m].t <= t) lo = m; else hi = m - 1; }
  return L[lo].v;
}
/** last hit on a part before t (for the hot-metal glow) */
export function lastPartHit(rp, robotId, pid, t) {
  const L = rp.partDmg.get(robotId + '|' + pid);
  if (!L) return -99;
  let best = -99; for (let i = L.length - 1; i > 0; i--) if (L[i].t <= t) { best = L[i].t; break; }
  return best;
}
/** index of the first event with e.t > t */
export function eventIndexAfter(rp, t) {
  const E = rp.events; let lo = 0, hi = E.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (E[m].t <= t) lo = m + 1; else hi = m; }
  return lo;
}
/** hazard state at t from its schedule */
export function hazardStateAt(hz, t) {
  const S = hz.schedule || [];
  let st = S.length ? S[0].state : 'idle', since = S.length ? S[0].t : 0;
  for (const s of S) { if (s.t <= t) { st = s.state; since = s.t; } else break; }
  return { state: st, since };
}
/** carousel angle: integral of omega over the omegaSchedule (or constant params.omega) */
export function carouselAngle(hz, t) {
  const p = hz.params || {};
  const sch = p.omegaSchedule || [{ t: 0, omega: p.omega || 0.5 }];
  let a = 0;
  for (let i = 0; i < sch.length; i++) {
    const t0 = sch[i].t, t1 = i + 1 < sch.length ? sch[i + 1].t : Infinity;
    if (t <= t0) break;
    a += sch[i].omega * (Math.min(t, t1) - t0);
  }
  return a;
}
