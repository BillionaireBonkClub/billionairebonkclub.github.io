// ROBO ARENA replay helpers (pure: no Rapier, no three). Stateless sampling of a MatchData.
// decodeMatch(md) is idempotent and caches decoded Float32Arrays on the object (non-enumerable).

function b64ToF32(s) {
  const bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary');
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const dv = new DataView(u8.buffer);
  const f = new Float32Array(u8.length / 4);
  for (let i = 0; i < f.length; i++) f[i] = dv.getFloat32(i * 4, true);
  return f;
}

export function decodeMatch(md) {
  if (md._rp) return md._rp;
  const rp = { md, hz: md.hz, nFrames: md.nFrames, bodies: new Map(), channels: new Map() };
  for (const b of md.bodies) rp.bodies.set(b.bid, { ...b, f: typeof b.frames === 'string' ? b64ToF32(b.frames) : Float32Array.from(b.frames) });
  for (const c of md.channels) rp.channels.set(c.ch, { ...c, f: typeof c.data === 'string' ? b64ToF32(c.data) : Float32Array.from(c.data) });
  Object.defineProperty(md, '_rp', { value: rp, enumerable: false });
  return rp;
}

// pose of a body at time t: { p:[x,y,z], q:[x,y,z,w], alive }
export function poseAt(rp, bid, t) {
  const b = rp.bodies.get(bid);
  const ft = t * rp.hz - b.f0;
  if (ft < 0 || b.n === 0) return { p: [b.f[0], b.f[1], b.f[2]], q: [b.f[3], b.f[4], b.f[5], b.f[6]], alive: false };
  let i = Math.floor(ft);
  if (i >= b.n - 1) { const o = (b.n - 1) * 7; return { p: [b.f[o], b.f[o + 1], b.f[o + 2]], q: [b.f[o + 3], b.f[o + 4], b.f[o + 5], b.f[o + 6]], alive: true }; }
  const k = ft - i, a = i * 7, c = a + 7, f = b.f;
  const p = [f[a] + (f[c] - f[a]) * k, f[a + 1] + (f[c + 1] - f[a + 1]) * k, f[a + 2] + (f[c + 2] - f[a + 2]) * k];
  return { p, q: slerp(f[a + 3], f[a + 4], f[a + 5], f[a + 6], f[c + 3], f[c + 4], f[c + 5], f[c + 6], k), alive: true };
}

export function channelAt(rp, ch, t) {
  const c = rp.channels.get(ch);
  if (!c) return 0;
  const ft = t * rp.hz - (c.f0 || 0);
  if (ft <= 0) return c.f[0];
  const i = Math.floor(ft);
  if (i >= c.f.length - 1) return c.f[c.f.length - 1];
  return c.f[i] + (c.f[i + 1] - c.f[i]) * (ft - i);
}

function slerp(ax, ay, az, aw, bx, by, bz, bw, t) {
  let d = ax * bx + ay * by + az * bz + aw * bw;
  if (d < 0) { d = -d; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let s0, s1;
  if (d > 0.9995) { s0 = 1 - t; s1 = t; }
  else { const th = Math.acos(d), st = Math.sin(th); s0 = Math.sin((1 - t) * th) / st; s1 = Math.sin(t * th) / st; }
  const x = ax * s0 + bx * s1, y = ay * s0 + by * s1, z = az * s0 + bz * s1, w = aw * s0 + bw * s1;
  const l = Math.sqrt(x * x + y * y + z * z + w * w) || 1;
  return [x / l, y / l, z / l, w / l];
}

// helpers for the renderer
export function hazardStateAt(hz, t) {
  let st = hz.schedule[0].state;
  for (const s of hz.schedule) { if (s.t <= t) st = s.state; else break; }
  return st;
}
export function carouselAngleAt(hz, t) { // integral of omega
  const sch = hz.params.omegaSchedule || [{ t: 0, omega: hz.params.omega || 0 }];
  let a = 0;
  for (let i = 0; i < sch.length; i++) {
    const t0 = sch[i].t, t1 = i + 1 < sch.length ? sch[i + 1].t : Infinity;
    if (t <= t0) break;
    a += sch[i].omega * (Math.min(t, t1) - t0);
  }
  return a;
}
// which parts are still on the robot at time t (severed parts move to their debris body)
export function severedBy(md, t) {
  const gone = new Set();
  for (const e of md.events) { if (e.t > t) break; if (e.type === 'sever') for (const p of e.parts) gone.add(e.robot + '/' + p); }
  return gone;
}
