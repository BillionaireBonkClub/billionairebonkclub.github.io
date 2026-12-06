// ROBO ARENA arena data + hazard logic. Original layouts and hazard names (no Robot Wars / BattleBots names or layouts).
// Data is plain JSON-able; `buildArena(id, rng, secs)` adds seeded schedules; `HazardRuntime` applies hazard effects
// through a ctx the sim provides. Deterministic: seeded rng only, no Math.random, no Date.
import { r3 } from './dmath.js';

const HALF = 8; // 16 x 16 m floor
export const WARN = 1.5;

export const ARENAS = {
  foundry: {
    id: 'foundry', name: 'THE FOUNDRY', size: [16, 16], wallH: 4.5, ceilingY: 4.5,
    pit: { pos: [3.2, 0, -3.2], size: [2.4, 2.4], depth: 2.2 },
    kerb: null,
    hazards: [
      { kind: 'pit', name: 'THE SUMP' },
      { kind: 'floorsaw', name: 'GUTTER SAWS', pos: [-3.5, 0, 0], dims: [0.3, 0.25, 3.4], params: { blades: 3, axis: 'z' } },
      { kind: 'floorsaw', name: 'GUTTER SAWS', pos: [3.2, 0, 3.6], dims: [3.0, 0.25, 0.3], params: { blades: 3, axis: 'x' } },
      { kind: 'vent', name: 'BURNER VENT', pos: [0, 0, 4.2], dims: [1.4, 2.5, 1.4], params: {} },
      { kind: 'vent', name: 'BURNER VENT', pos: [0, 0, -4.2], dims: [1.4, 2.5, 1.4], params: {} },
      { kind: 'forge', name: 'DROP FORGE', pos: [-4.6, 0, -4.6], dims: [2.6, 4.5, 2.6], params: {} },
      { kind: 'rasp', name: 'RASP WALL', pos: [0, 0.35, HALF], dims: [5, 0.7, 0.25], params: { normal: [0, 0, -1] } },
      { kind: 'plate', name: 'LIVE PLATE', pos: [4.4, 0, 0.4], dims: [2.2, 0.02, 2.2], params: {} },
    ],
  },
  scrapyard: {
    id: 'scrapyard', name: 'THE SCRAPYARD', size: [16, 16], wallH: 4.5, ceilingY: 4.5,
    pit: { pos: [-4.4, 0, 4.4], size: [2.4, 2.4], depth: 2.2 },
    kerb: null,
    hazards: [
      { kind: 'pit', name: 'THE SUMP' },
      { kind: 'carousel', name: 'THE CAROUSEL', pos: [0, 0, 0], dims: [4.6, 0.02, 4.6], params: { radius: 2.3 } },
      { kind: 'floorsaw', name: 'GUTTER SAWS', pos: [4.6, 0, -2], dims: [0.3, 0.25, 3.2], params: { blades: 3, axis: 'z' } },
      { kind: 'vent', name: 'BURNER VENT', pos: [-4.4, 0, -4.4], dims: [1.4, 2.5, 1.4], params: {} },
      { kind: 'vent', name: 'BURNER VENT', pos: [4.4, 0, 4.4], dims: [1.4, 2.5, 1.4], params: {} },
      { kind: 'rasp', name: 'RASP WALL', pos: [-HALF, 0.35, 0], dims: [0.25, 0.7, 5], params: { normal: [1, 0, 0] } },
      { kind: 'rasp', name: 'RASP WALL', pos: [HALF, 0.35, 0], dims: [0.25, 0.7, 5], params: { normal: [-1, 0, 0] } },
    ],
  },
  dockside: {
    id: 'dockside', name: 'DOCKSIDE', size: [16, 16], wallH: 4.5, ceilingY: 4.5,
    pit: { pos: [-3.4, 0, -2.6], size: [2.4, 2.4], depth: 2.2 },
    kerb: { z: HALF, x0: -3.5, x1: 3.5, h: 0.3, apronDepth: 3.5, apronY: -2.4 },
    hazards: [
      { kind: 'pit', name: 'THE SUMP' },
      { kind: 'forge', name: 'DROP FORGE', pos: [3.6, 0, -3.6], dims: [2.6, 4.5, 2.6], params: {} },
      { kind: 'floorsaw', name: 'GUTTER SAWS', pos: [0, 0, 5.3], dims: [3.4, 0.25, 0.3], params: { blades: 3, axis: 'x' } },
      { kind: 'plate', name: 'LIVE PLATE', pos: [3.8, 0, 2.2], dims: [2.2, 0.02, 2.2], params: {} },
      { kind: 'vent', name: 'BURNER VENT', pos: [-4.6, 0, 3.0], dims: [1.4, 2.5, 1.4], params: {} },
      { kind: 'rasp', name: 'RASP WALL', pos: [0, 0.35, -HALF], dims: [5, 0.7, 0.25], params: { normal: [0, 0, 1] } },
    ],
  },
};
export const ARENA_IDS = Object.keys(ARENAS);

// spawn layouts: positions + yaw (yaw 0 faces +Z)
function spawns(mode) {
  const P = Math.PI;
  if (mode === '1v1') return [{ pos: [0, 0, -5], yaw: 0 }, { pos: [0, 0, 5], yaw: P }];
  if (mode === '2v2') return [{ pos: [-2.4, 0, -5.2], yaw: 0 }, { pos: [2.4, 0, -5.2], yaw: 0 }, { pos: [-2.4, 0, 5.2], yaw: P }, { pos: [2.4, 0, 5.2], yaw: P }];
  const d = 4.9, a = P / 4;
  return [
    { pos: [-d, 0, -d], yaw: a }, { pos: [d, 0, d], yaw: -3 * a }, { pos: [d, 0, -d], yaw: -a }, { pos: [-d, 0, d], yaw: 3 * a },
  ];
}

// Floor slabs, walls and the pit box. All boxes: { pos, dims } (dims = full size).
function geometry(def) {
  const floor = [], walls = [], pitBox = [];
  const T = 1.0; // slab thickness
  const p = def.pit;
  if (p) {
    const [px, , pz] = p.pos, hx = p.size[0] / 2, hz = p.size[1] / 2;
    const x0 = px - hx, x1 = px + hx, z0 = pz - hz, z1 = pz + hz;
    // four slabs around the hole
    floor.push({ pos: [(-HALF + x0) / 2, -T / 2, 0], dims: [x0 + HALF, T, 2 * HALF] });
    floor.push({ pos: [(x1 + HALF) / 2, -T / 2, 0], dims: [HALF - x1, T, 2 * HALF] });
    floor.push({ pos: [px, -T / 2, (-HALF + z0) / 2], dims: [x1 - x0, T, z0 + HALF] });
    floor.push({ pos: [px, -T / 2, (z1 + HALF) / 2], dims: [x1 - x0, T, HALF - z1] });
    const d = p.depth;
    pitBox.push({ pos: [px, -d - 0.25, pz], dims: [x1 - x0 + 0.6, 0.5, z1 - z0 + 0.6] }); // bottom
    pitBox.push({ pos: [x0 - 0.15, -d / 2, pz], dims: [0.3, d, z1 - z0] });
    pitBox.push({ pos: [x1 + 0.15, -d / 2, pz], dims: [0.3, d, z1 - z0] });
    pitBox.push({ pos: [px, -d / 2, z0 - 0.15], dims: [x1 - x0 + 0.6, d, 0.3] });
    pitBox.push({ pos: [px, -d / 2, z1 + 0.15], dims: [x1 - x0 + 0.6, d, 0.3] });
  } else floor.push({ pos: [0, -T / 2, 0], dims: [2 * HALF, T, 2 * HALF] });
  const H = def.wallH, W = 1.0;
  const k = def.kerb;
  walls.push({ pos: [-HALF - W / 2, H / 2, 0], dims: [W, H, 2 * HALF + 2 * W], kind: 'screen' });
  walls.push({ pos: [HALF + W / 2, H / 2, 0], dims: [W, H, 2 * HALF + 2 * W], kind: 'screen' });
  walls.push({ pos: [0, H / 2, -HALF - W / 2], dims: [2 * HALF, H, W], kind: 'screen' });
  let outside = null;
  if (k) {
    // +Z wall split around a low kerb gap
    walls.push({ pos: [(-HALF + k.x0) / 2, H / 2, HALF + W / 2], dims: [k.x0 + HALF, H, W], kind: 'screen' });
    walls.push({ pos: [(k.x1 + HALF) / 2, H / 2, HALF + W / 2], dims: [HALF - k.x1, H, W], kind: 'screen' });
    walls.push({ pos: [(k.x0 + k.x1) / 2, k.h / 2, HALF + 0.1], dims: [k.x1 - k.x0, k.h, 0.2], kind: 'kerb' });
    // apron below the kerb with its own walls (an OUT zone)
    const az0 = HALF + 0.2, az1 = HALF + 0.2 + k.apronDepth, cz = (az0 + az1) / 2;
    floor.push({ pos: [(k.x0 + k.x1) / 2, k.apronY - T / 2, cz], dims: [k.x1 - k.x0 + 2, T, az1 - az0] });
    walls.push({ pos: [(k.x0 + k.x1) / 2, (k.apronY + H) / 2, az1 + W / 2], dims: [k.x1 - k.x0 + 2, H - k.apronY, W], kind: 'screen' });
    walls.push({ pos: [k.x0 - 1 - W / 2, (k.apronY + H) / 2, cz], dims: [W, H - k.apronY, az1 - az0], kind: 'screen' });
    walls.push({ pos: [k.x1 + 1 + W / 2, (k.apronY + H) / 2, cz], dims: [W, H - k.apronY, az1 - az0], kind: 'screen' });
    walls.push({ pos: [(k.x0 + k.x1) / 2, k.apronY / 2 - 0.05, HALF + 0.1], dims: [k.x1 - k.x0 + 2, -k.apronY - 0.1, 0.2], kind: 'screen' }); // drop face
    outside = { y: k.apronY, rect: [k.x0 - 1, az0, k.x1 + 1, az1] };
  } else {
    walls.push({ pos: [0, H / 2, HALF + W / 2], dims: [2 * HALF, H, W], kind: 'screen' });
  }
  return { floor, walls, pitBox, outside };
}

// seeded hazard schedules: [{ t, state }]
function schedule(h, rng, secs, mode) {
  const s = [];
  const late = secs - 60; // escalation after 2:00 of a 3:00 match
  if (h.kind === 'pit') {
    s.push({ t: 0, state: 'closed' });
    const open = r3(mode === 'ffa4' ? rng.range(70, 100) : rng.range(45, 80));
    s.push({ t: r3(open - WARN), state: 'warn' }, { t: open, state: 'open' });
    return s;
  }
  if (h.kind === 'rasp') return [{ t: 0, state: 'active' }];
  if (h.kind === 'carousel') return [{ t: 0, state: 'active' }];
  const idleS = h.kind === 'floorsaw' ? 'down' : 'idle';
  const actS = h.kind === 'floorsaw' ? 'up' : 'active';
  const act = h.kind === 'floorsaw' ? 3.0 : h.kind === 'vent' ? 2.6 : h.kind === 'forge' ? 0.6 : 2.0;
  const gap = h.kind === 'forge' ? [16, 24] : h.kind === 'floorsaw' ? [10, 16] : h.kind === 'vent' ? [9, 15] : [10, 15];
  s.push({ t: 0, state: idleS });
  let t = r3(rng.range(h.kind === 'forge' ? 22 : 8, h.kind === 'forge' ? 32 : 16));
  while (t < secs + 5) {
    s.push({ t: r3(t - WARN), state: 'warn' }, { t, state: actS }, { t: r3(t + act), state: idleS });
    const g = t > late ? [gap[0] * 0.55, gap[1] * 0.55] : gap;
    t = r3(t + act + rng.range(g[0], g[1]));
  }
  return s;
}

// Full arena description (goes verbatim into MatchData.arena)
export function buildArena(id, rng, secs, mode) {
  const def = ARENAS[id];
  if (!def) throw new Error('unknown arena ' + id);
  const g = geometry(def);
  const hazards = [];
  let n = 0;
  for (const h of def.hazards) {
    const hz = { id: h.kind + '_' + (n++), kind: h.kind, name: h.name, pos: h.pos ? h.pos.slice() : null, dims: h.dims ? h.dims.slice() : null, params: { ...(h.params || {}) } };
    if (h.kind === 'pit') { hz.pos = def.pit.pos.slice(); hz.dims = [def.pit.size[0], def.pit.depth, def.pit.size[1]]; }
    hz.schedule = schedule(hz, rng.fork(hz.id), secs, mode);
    if (h.kind === 'carousel') {
      hz.params.omega = r3(rng.range(0.5, 0.75) * (rng.chance(0.5) ? 1 : -1));
      hz.params.omegaSchedule = [{ t: 0, omega: hz.params.omega }, { t: secs - 60, omega: r3(hz.params.omega * 1.8) }];
    }
    hazards.push(hz);
  }
  return {
    id: def.id, name: def.name, size: def.size.slice(), wallH: def.wallH, ceilingY: def.ceilingY,
    floor: g.floor, walls: g.walls, pitBox: g.pitBox, outside: g.outside, kerb: def.kerb ? { ...def.kerb } : null,
    hazards, spawns: spawns(mode),
  };
}

export function stateAt(hz, t) {
  let st = hz.schedule[0].state;
  for (let i = 0; i < hz.schedule.length; i++) { if (hz.schedule[i].t <= t) st = hz.schedule[i].state; else break; }
  return st;
}

// ---------------- hazard runtime ----------------
// ctx (from sim): units() -> [{ unit, robotId, pos:{x,y,z}, vel, up, radius }], damageBottom(unit, dmg, hz), damageTop(unit, dmg, hz),
// damageAny(unit, dmg, hz), ignite(unit, hz), impulse(unit, vec), stun(unit, secs), carousel(unit, omega, centre), event(e), openPit()
export class HazardRuntime {
  constructor(arena) {
    this.arena = arena;
    this.hz = arena.hazards.map((h) => ({ h, idx: 0, state: h.schedule[0].state, tick: 0 }));
    this.cool = new Map(); // `${hid}:${unit}` -> t until
  }
  zoneHas(h, u, pad = 0) {
    const [x, , z] = h.pos;
    if (h.kind === 'vent') { const dx = u.pos.x - x, dz = u.pos.z - z, r = h.dims[0] / 2 + u.radius * 0.5 + pad; return dx * dx + dz * dz < r * r && u.pos.y < 1.2; }
    if (h.kind === 'carousel') { const dx = u.pos.x - x, dz = u.pos.z - z, r = h.params.radius; return dx * dx + dz * dz < r * r && u.pos.y < 0.8; }
    const hx = h.dims[0] / 2 + u.radius * 0.6 + pad, hzz = h.dims[2] / 2 + u.radius * 0.6 + pad;
    return Math.abs(u.pos.x - x) < hx && Math.abs(u.pos.z - z) < hzz;
  }
  step(ctx, t, dt) {
    for (const H of this.hz) {
      const h = H.h;
      while (H.idx + 1 < h.schedule.length && h.schedule[H.idx + 1].t <= t) {
        H.idx++;
        H.state = h.schedule[H.idx].state;
        ctx.event({ t: r3(h.schedule[H.idx].t), type: 'hazard', id: h.id, kind: h.kind, state: H.state });
        if (h.kind === 'pit' && H.state === 'open') ctx.openPit();
        if (h.kind === 'forge' && H.state === 'active') this.forgeSlam(ctx, h, t);
      }
      const st = H.state;
      const tick = (rate) => { H.tick += dt; if (H.tick >= rate) { H.tick -= rate; return true; } return false; };
      if (h.kind === 'floorsaw' && st === 'up' && tick(0.25)) {
        for (const u of ctx.units()) if (u.pos.y < 0.7 && this.zoneHas(h, u)) {
          ctx.damageBottom(u, 7, h);
          ctx.impulse(u, { x: 0, y: u.mass * 0.9, z: 0 });
        }
      } else if (h.kind === 'vent' && st === 'active' && tick(0.25)) {
        for (const u of ctx.units()) if (this.zoneHas(h, u)) { ctx.damageBottom(u, 3.2, h); ctx.ignite(u, h, 0.06); }
      } else if (h.kind === 'plate' && st === 'active' && tick(0.25)) {
        for (const u of ctx.units()) if (u.pos.y < 0.7 && this.zoneHas(h, u)) { ctx.stun(u, 1.0); ctx.damageInternal(u, 'board', 2.5, h); }
      } else if (h.kind === 'rasp' && tick(1 / 15)) {
        const n = h.params.normal;
        for (const u of ctx.units()) {
          if (!this.zoneHas(h, u, 0.2)) continue;
          const dist = n[0] !== 0 ? Math.abs(u.pos.x - h.pos[0]) : Math.abs(u.pos.z - h.pos[2]);
          if (dist > u.radius + 0.35) continue;
          const vin = -(u.vel.x * n[0] + u.vel.z * n[2]);
          const key = h.id + ':' + u.key;
          if (vin > 1.0 && !(this.cool.get(key) > t)) {
            this.cool.set(key, t + 0.5);
            ctx.damageAny(u, 6 + vin * 5, h);
            ctx.impulse(u, { x: n[0] * u.mass * 1.6, y: u.mass * 0.6, z: n[2] * u.mass * 1.6 });
          }
        }
      } else if (h.kind === 'carousel') {
        let om = h.params.omega;
        for (const o of h.params.omegaSchedule) if (o.t <= t) om = o.omega;
        for (const u of ctx.units()) if (this.zoneHas(h, u)) ctx.carousel(u, om, h.pos, dt);
      }
    }
  }
  forgeSlam(ctx, h, t) {
    for (const u of ctx.units()) {
      if (u.pos.y > 1.6 || !this.zoneHas(h, u, -0.1)) continue;
      ctx.damageTop(u, 34, h);
      ctx.impulse(u, { x: 0, y: -u.mass * 3, z: 0 });
      ctx.stun(u, 1.2);
    }
  }
}
