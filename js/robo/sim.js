// ROBO ARENA deterministic match simulation. simulateMatch(opts) -> MatchData (see docs/robo-api.md).
// Physics: Rapier deterministic (js/robo/physics.js), fixed 1/120 s step. AI + recording at 30 Hz.
// r2: opts.memory (driver memory from published results, js/robo/memory.js) + a seeded good/bad day per robot (form).
// Determinism rules: seeded Rng only, dmath trig only, no Math.random, no Date, fixed iteration orders.
import { initPhysics, PhysicsWorld } from './physics.js';
import { Rng } from './rng.js';
import { assembleRobot } from './catalog.js';
import { ROSTER, getRobot } from './roster.js';
import { buildArena, HazardRuntime, ARENA_IDS, stateAt } from './arena.js';
import { DriverAgent } from './driver.js';
import { ENGINE_VERSION } from './version.js';
import { dsin, dcos, datan2, wrap, clamp, r3, qmul, qrot, qinv, qaxis, qnorm, QI, vcross, vdot, vlen, TAU } from './dmath.js';

const DT = 1 / 120, SUB = 4, HZ = 30, G = 9.81;
export const TUNE = { dmgScale: 0.6, hazardScale: 1.0, arch: {
  shell: { dealt: 0.8, taken: 1.35 }, multibot: { taken: 1.3 }, vdisc: { dealt: 0.86 }, hbar: { dealt: 0.86 },
  flipper: { taken: 0.8 }, wedge: { taken: 0.6, dealt: 1.36 }, drum: { dealt: 0.72 }, crusher: { taken: 0.74, dealt: 1.3 }, hammer: { dealt: 1.32 },
  sidesaws: { taken: 0.85, dealt: 1.15 }, clamp: { taken: 0.88, dealt: 1.15 },
} }; // balance knobs (arch: { archetype: { dealt, taken } })
const HALF = 8;
const SEVERABLE = new Set(['wheel', 'track', 'armour', 'wedge', 'forks', 'drum', 'disc', 'bar', 'shell', 'flipper', 'hammer', 'axe_head', 'beak', 'clamp', 'saw', 'arm', 'turret', 'flamer', 'srimech', 'spikes', 'beacon', 'dome', 'skirt', 'nose', 'fin', 'mast', 'cage']);
const FRICTION = { wheel: 0.0, track: 0.0, wedge: 0.12, forks: 0.12, chassis: 0.3, armour: 0.3 };
const WEAPON_PARTS = new Set(['drum', 'disc', 'bar', 'shell', 'saw', 'flipper', 'hammer', 'axe_head', 'beak', 'clamp']);

const A3 = (a) => ({ x: a[0], y: a[1], z: a[2] });
const Q4 = (a) => ({ x: a[0], y: a[1], z: a[2], w: a[3] });
const vec = (v) => ({ x: v.x, y: v.y, z: v.z });
const quat = (q) => ({ x: q.x, y: q.y, z: q.z, w: q.w });

// ---------------- base64 + hash (platform-independent) ----------------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function f32ToB64(f32) {
  const u8 = new Uint8Array(f32.length * 4);
  const dv = new DataView(u8.buffer);
  for (let i = 0; i < f32.length; i++) dv.setFloat32(i * 4, f32[i], true);
  let s = '';
  let i = 0;
  for (; i + 2 < u8.length; i += 3) {
    const n = (u8[i] << 16) | (u8[i + 1] << 8) | u8[i + 2];
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rem = u8.length - i;
  if (rem === 1) { const n = u8[i] << 16; s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + '=='; }
  else if (rem === 2) { const n = (u8[i] << 16) | (u8[i + 1] << 8); s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + '='; }
  return s;
}
class Hasher {
  constructor() { this.a = 0x811c9dc5; this.b = 0x01000193 ^ 0x5bd1e995; }
  word(w) { this.a = Math.imul(this.a ^ w, 16777619) >>> 0; this.b = Math.imul(this.b ^ w, 0x5bd1e995) >>> 0; this.b ^= this.b >>> 15; }
  f32(arr) { const u = new Uint32Array(arr.buffer, arr.byteOffset, arr.length); for (let i = 0; i < u.length; i++) this.word(u[i]); }
  str(s) { for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i)); }
  hex() { return (this.a >>> 0).toString(16).padStart(8, '0') + (this.b >>> 0).toString(16).padStart(8, '0'); }
}
class F32Buf {
  constructor(n = 1024) { this.a = new Float32Array(n); this.n = 0; }
  push(v) { if (this.n >= this.a.length) { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = v; }
  out() { return this.a.slice(0, this.n); }
}

// ---------------- match setup helpers ----------------
export function teamsFor(mode) { return mode === '1v1' ? [0, 1] : mode === '2v2' ? [0, 0, 1, 1] : [0, 1, 2, 3]; }
export function pickRobots(mode, rng) {
  const n = mode === '1v1' ? 2 : 4;
  return rng.shuffle(ROSTER.map((r) => r.id)).slice(0, n);
}

// good/bad day: f in [-1, 1], centred on 0 (sum of 3 uniforms), seeded per match + robot + seat
export function formOf(seed, id, idx) {
  const g = new Rng('form/' + seed + '/' + id + '/' + idx);
  const f = (g.next() + g.next() + g.next()) / 1.5 - 1;
  return Math.round(clamp(f * 1.25, -1, 1) * 1000) / 1000;
}

export async function quickMatch({ mode = '1v1', seed = 'robo', secs = 180, arena = null, builds = null } = {}) {
  const rng = new Rng('pick/' + seed + '/' + mode);
  const robots = pickRobots(mode, rng);
  return simulateMatch({ mode, robots, seed, secs, builds, arena: arena || ARENA_IDS[rng.int(0, ARENA_IDS.length - 1)] });
}

export async function simulateMatch(opts) {
  await initPhysics();
  const sim = new Sim(opts);
  try { sim.run(); return sim.output(); } finally { sim.phys.free(); }
}

// ============================================================================
class Sim {
  constructor({ mode = '1v1', robots, seed = 'robo', secs = 180, arena = null, teams = null, builds = null, probe = null, memory = null }) {
    this.probe = probe;
    this.memory = memory && typeof memory === 'object' ? memory : null;
    this.mode = mode; this.seed = String(seed); this.secs = secs;
    this.rng = new Rng('robo/' + this.seed + '/' + mode);
    if (!robots) robots = pickRobots(mode, this.rng.fork('pick'));
    const arenaId = arena || ARENA_IDS[this.rng.fork('arena-pick').int(0, ARENA_IDS.length - 1)];
    this.arena = buildArena(arenaId, this.rng.fork('arena'), secs, mode);
    this.hazards = new HazardRuntime(this.arena);
    this.dmgRng = this.rng.fork('damage');
    this.phys = new PhysicsWorld({ dt: DT, iterations: 2 });
    this.events = []; this.t = 0; this.frame = 0;
    this.colMap = new Map(); // collider handle -> { robot, unit, pid } | { arena: true } | { debris }
    this.bodies = []; // recorded bodies
    this.channels = [];
    this.stats = { firstContact: null, hits: 0, bigHits: 0, severs: 0, flips: 0, hazardHits: 0 };
    this.buildArena();
    const teamArr = teams || teamsFor(mode);
    // builds: { robotId: build } from teams.redesign (season N); a build may carry `driver` overrides
    const defFor = (id) => {
      const d = typeof id === 'string' ? getRobot(id) : id;
      const b = builds && builds[d.id];
      if (!b) return d;
      return { ...d, build: b, driver: b.driver ? { ...d.driver, ...b.driver } : d.driver };
    };
    this.robots = robots.map((id, i) => this.buildRobot(defFor(id), i, teamArr[i]));
    this.form = {};
    for (const R of this.robots) this.form[R.id] = R.form;
    this.units = [];
    for (const R of this.robots) for (const U of R.units) this.units.push(U);
    this.ended = null;
    this.event({ t: 0, type: 'start' });
  }

  event(e) { this.events.push(e); return e; }

  // ---------- arena ----------
  buildArena() {
    const A = this.arena, P = this.phys;
    const box = (b, opt) => P.addFixed({ type: 'box', hx: b.dims[0] / 2, hy: b.dims[1] / 2, hz: b.dims[2] / 2 }, A3(b.pos), QI, opt);
    for (const f of A.floor) this.colMap.set(box(f, { friction: 0.7 }).handle, { arena: 'floor' });
    for (const w of A.walls) this.colMap.set(box(w, { friction: 0.3, restitution: 0.25 }).handle, { arena: 'wall' });
    for (const b of A.pitBox) this.colMap.set(box(b, { friction: 0.6 }).handle, { arena: 'pit' });
    const pit = A.hazards.find((h) => h.kind === 'pit');
    if (pit) {
      this.pitCover = box({ pos: [pit.pos[0], -0.5, pit.pos[2]], dims: [pit.dims[0], 1, pit.dims[2]] }, { friction: 0.7 });
      this.colMap.set(this.pitCover.handle, { arena: 'floor' });
      this.pit = { x0: pit.pos[0] - pit.dims[0] / 2, x1: pit.pos[0] + pit.dims[0] / 2, z0: pit.pos[2] - pit.dims[2] / 2, z1: pit.pos[2] + pit.dims[2] / 2, open: false };
    }
    // invisible containment lid
    P.addFixed({ type: 'box', hx: HALF + 6, hy: 0.5, hz: HALF + 6 }, { x: 0, y: A.ceilingY + 0.5, z: 0 }, QI, { friction: 0.3 });
  }

  // ---------- robots ----------
  buildRobot(def, idx, team) {
    const asm = assembleRobot(def);
    const form = formOf(this.seed, def.id, idx);
    const memory = this.memory ? this.memory[def.id] || null : null;
    const R = {
      id: def.id, def, asm, idx, team, units: [], parts: new Map(), weapons: [], alive: true, elim: null,
      dealt: 0, taken: 0, partsLost: 0, aggression: 0, control: 0, hitsLanded: 0, lastHitBy: null, lastHitT: -99,
      driver: new DriverAgent(def, this.rng.fork('driver/' + def.id + '/' + idx), { memory, form }), rng: this.rng.fork('robot/' + def.id + '/' + idx),
      form, stalls: 0,
      hp0: 0, smoke: 0, holding: null, holdSince: 0, lastContact: -99, invertible: asm.invertible,
    };
    for (const p of asm.parts) {
      R.parts.set(p.pid, { def: p, hp: p.hp, hp0: p.hp, alive: true, collider: null, angle: p.restAngle || 0, burning: 0, children: [] });
      R.hp0 += p.hp;
    }
    for (const P of R.parts.values()) if (P.def.parent) R.parts.get(P.def.parent).children.push(P.def.pid);
    const sp = this.arena.spawns[idx];
    const yawQ = qaxis(0, 1, 0, sp.yaw);
    const offs = asm.units.length > 1 ? [[0, 0, 0.45], [0.65, 0, -0.45], [-0.65, 0, -0.45]] : [[0, 0, 0]];
    asm.units.forEach((cpid, ui) => {
      const cp = R.parts.get(cpid).def;
      const o = qrot(yawQ, A3(offs[ui]));
      const body = this.phys.addBody({ pos: { x: sp.pos[0] + o.x, y: cp.restY + 0.005, z: sp.pos[2] + o.z }, quat: yawQ, linDamp: 0.08, angDamp: 0.6 });
      const [w, h, l] = cp.dims;
      const U = {
        key: R.id + '#' + ui, robot: R, idx: ui, body, cpid, restY: cp.restY, radius: Math.sqrt(w * w + l * l) / 2 + 0.05,
        w, h, l, alive: true, out: null, stunUntil: -1, heldBy: null, liftedUntil: -1,
        count: null, immobileSince: null, reason: null, anchor: null, hist: [], upY: 1, grounded: true, sideT: 0, turtleT: 0, lastSrimech: -9,
        cmd: { throttle: 0, turn: 0 }, pos: null, vel: null, q: null, yaw: sp.yaw, speed: 0, upright: true, wasUpright: true, flipWatch: null,
        bid: this.bodies.length, mass: 0,
      };
      this.bodies.push({ bid: U.bid, robot: R.id, pid: cpid, debris: false, parts: [], f0: 0, buf: new F32Buf(4096), body, live: true });
      for (const P of R.parts.values()) {
        if (P.def.unit !== ui || !P.def.collider) continue;
        this.attachCollider(R, U, P);
      }
      // parts without colliders put their mass on the chassis
      let extra = 0;
      for (const P of R.parts.values()) if (P.def.unit === ui && !P.def.collider) extra += P.def.mass;
      if (extra > 0) { const cc = R.parts.get(cpid); cc.collider.setMass(cp.mass + extra); }
      U.mass = body.mass();
      const Iy = U.mass * (w * w + l * l) / 12 * 1.4;
      U.Iy = Iy;
      R.units.push(U);
    });
    // weapons runtime
    for (const w of asm.weapons) {
      const W = { cfg: w, pid: w.pid, unit: R.units[w.unit || 0], omega: 0, angle: 0, cool: 0, stallUntil: -1, stalled: false, blockedT: 0,
        gas: w.gas || 0, phase: 0, phaseT: 0, fuel: w.fuel || 0, flame: false, cutAcc: new Map(), cutEvT: 0, ch: null, rpmCh: null, joint: null, victim: null, holdT: 0, lastLift: new Map() };
      R.weapons.push(W);
    }
    // channels: every jointed part gets an angle channel; spinners/saws an rpm channel; robot hp
    for (const P of R.parts.values()) {
      if (P.def.joint) { P.ch = this.channels.length; P.def.joint.ch = P.ch; this.channels.push({ ch: P.ch, robot: R.id, pid: P.def.pid, kind: 'angle', buf: new F32Buf(4096) }); }
    }
    for (const W of R.weapons) {
      if (W.cfg.type === 'spinner' || W.cfg.type === 'saw') { W.rpmCh = this.channels.length; this.channels.push({ ch: W.rpmCh, robot: R.id, pid: W.pid, kind: 'rpm', buf: new F32Buf(4096) }); }
    }
    R.hpCh = this.channels.length; this.channels.push({ ch: R.hpCh, robot: R.id, pid: null, kind: 'hp', buf: new F32Buf(4096) });
    return R;
  }

  attachCollider(R, U, P) {
    const c = P.def.collider;
    const wheel = P.def.kind === 'wheel';
    const col = this.phys.addCollider(U.body, c.shape, A3(c.pos), Q4(c.quat), {
      mass: Math.max(0.3, P.def.mass), friction: FRICTION[P.def.kind] ?? 0.3, restitution: 0.08, forceEvents: 9000, only: wheel ? 'bodies' : null,
    });
    P.collider = col;
    this.colMap.set(col.handle, { robot: R, unit: U, pid: P.def.pid });
    if (wheel) { // cheap single-point floor contact for wheels (the cylinder handles robot/debris contacts)
      const ball = this.phys.addCollider(U.body, { type: 'ball', r: c.shape.r }, A3(c.pos), QI, { mass: 0.01, friction: 0, restitution: 0.05, forceEvents: 9000, only: 'arena' });
      P.collider2 = ball;
      this.colMap.set(ball.handle, { robot: R, unit: U, pid: P.def.pid });
    }
  }

  // body-relative frame of a part with current joint angles
  partFrame(R, pid) {
    const P = R.parts.get(pid), d = P.def;
    let base = d.parent ? this.partFrame(R, d.parent) : { p: { x: 0, y: 0, z: 0 }, q: QI };
    if (!d.parent) return base;
    const off = qrot(base.q, A3(d.pos));
    let q = qmul(base.q, Q4(d.quat));
    if (d.joint) q = qmul(q, qaxis(d.joint.axis[0], d.joint.axis[1], d.joint.axis[2], P.angle));
    return { p: { x: base.p.x + off.x, y: base.p.y + off.y, z: base.p.z + off.z }, q };
  }
  worldOf(U, local) { const p = qrot(U.q, local); return { x: U.pos.x + p.x, y: U.pos.y + p.y, z: U.pos.z + p.z }; }
  toLocal(U, w) { return qrot(qinv(U.q), { x: w.x - U.pos.x, y: w.y - U.pos.y, z: w.z - U.pos.z }); }

  // ---------- state readout ----------
  readUnit(U) {
    const b = U.body;
    U.pos = vec(b.translation()); U.q = quat(b.rotation()); U.vel = vec(b.linvel()); U.ang = vec(b.angvel());
    const up = qrot(U.q, { x: 0, y: 1, z: 0 }), fw = qrot(U.q, { x: 0, y: 0, z: 1 });
    U.up = up; U.fwd = fw; U.upY = up.y;
    U.yaw = datan2(fw.x, fw.z);
    U.speed = Math.sqrt(U.vel.x * U.vel.x + U.vel.z * U.vel.z);
  }

  // ---------- main loop ----------
  run() {
    const steps = Math.round(this.secs / DT);
    let tailUntil = -1;
    this.record();
    for (let s = 1; s <= steps + 400; s++) {
      this.t = s * DT; this.stepN = s;
      if (s % SUB === 1 && !this.ended) this.aiTick();
      this.controlStep();
      this.hazards.step(this.hctx(), this.t, DT);
      this.phys.step();
      this.phys.drainForces((h1, h2, f) => this.onForce(h1, h2, f));
      this.postStep();
      if (s % SUB === 0) {
        this.frame++;
        for (const U of this.units) this.readUnit(U);
        this.statusTick();
        this.record();
        if (this.probe) this.probe(this); // test hook (tools/robo/bugs.mjs): read-only
      }
      if (this.ended && tailUntil < 0) tailUntil = this.t + 1.5;
      if (!this.ended && s >= steps) { this.judge(); tailUntil = this.t; }
      if (tailUntil >= 0 && this.t >= tailUntil - 1e-9 && s % SUB === 0) break;
    }
  }

  // perception + drivers (30 Hz)
  aiTick() {
    for (const U of this.units) this.readUnit(U);
    const hazards = this.arena.hazards.map((h) => ({ id: h.id, kind: h.kind, name: h.name, pos: h.pos, dims: h.dims, params: h.params, state: this.hazards.hz.find((x) => x.h === h).state }));
    if (this.arena.kerb) hazards.push({ id: 'kerb', kind: 'kerb', name: 'open edge', pos: [0, 0, HALF], dims: [7, 0.3, 0.2], params: {}, state: 'active' });
    const view = this.robots.map((R) => this.robotView(R));
    for (const R of this.robots) {
      if (!R.alive) continue;
      const me = view[R.idx];
      const P = { t: this.t, dt: SUB * DT, mode: this.mode, secs: this.secs, half: HALF, kerb: this.arena.kerb, hazards, me, others: view.filter((v) => v.id !== R.id) };
      const cmds = R.driver.decide(P, this.t);
      for (const c of cmds) {
        const U = R.units.find((u) => u.key === c.key);
        U.cmd.throttle = c.throttle; U.cmd.turn = c.turn;
        // control-board damage: stutter
        const board = R.parts.get('board' + (R.units.length > 1 ? '_' + U.idx : ''));
        if (board && board.hp < board.hp0 * 0.5 && R.rng.chance((1 - board.hp / board.hp0) * 0.25)) { U.cmd.throttle = 0; U.cmd.turn = 0; }
      }
      // aggression: closing on target
      const tgt = R.driver.target && this.robots.find((x) => x.id === R.driver.target);
      if (tgt) for (const U of R.units) {
        if (!U.alive) continue;
        const tu = tgt.units[0];
        const dx = tu.pos.x - U.pos.x, dz = tu.pos.z - U.pos.z, d = Math.sqrt(dx * dx + dz * dz) || 1;
        const closing = (U.vel.x * dx + U.vel.z * dz) / d;
        if (closing > 0.6 || d < 1.4) R.aggression += SUB * DT / R.units.length;
      }
    }
    this.weaponsAI();
  }

  robotView(R) {
    const units = R.units.map((U) => ({ key: U.key, idx: U.idx, pos: U.pos, vel: U.vel, yaw: U.yaw, speed: U.speed, radius: U.radius, alive: U.alive && !U.out, grounded: U.grounded, cmdThrottle: U.cmd.throttle }));
    const live = units.filter((u) => u.alive);
    let cx = 0, cz = 0; for (const u of (live.length ? live : units)) { cx += u.pos.x; cz += u.pos.z; }
    const n = (live.length ? live : units).length;
    const fs = R.weapons.find((w) => w.cfg.type === 'spinner' && (w.cfg.style === 'vertical' || w.cfg.style === 'drum' || w.cfg.style === 'horizontal'));
    const spin = R.weapons.find((w) => w.cfg.type === 'spinner');
    return {
      id: R.id, idx: R.idx, name: R.def.name, team: R.team, archetype: R.def.archetype, alive: R.alive, hp: this.hpFrac(R), dealt: R.dealt,
      units, centre: { x: cx / n, z: cz / n }, frontDanger: !!(fs && R.parts.get(fs.pid).alive && fs.omega > 0.4 * this.omegaMax(fs)),
      rpmFrac: spin && R.parts.get(spin.pid).alive ? spin.omega / this.omegaMax(spin) : 1,
      armed: R.weapons.some((w) => w.cfg.type !== 'wedge' && w.cfg.type !== 'srimech' && w.cfg.type !== 'turret' && R.parts.get(w.pid).alive),
      holding: !!R.holding, holdSince: R.holdSince, lastHitBy: R.lastHitBy, lastContact: R.lastContact,
      helpless: R.units.some((U) => U.count), taken: R.taken, target: R.driver.target, tac: R.driver.tac.mode,
      heldBy: (R.units.find((U) => U.heldBy && U.alive) || {}).heldBy ? R.units.find((U) => U.heldBy && U.alive).heldBy.id : null,
      stalled: R.weapons.some((w) => w.stalled), frontSpinner: !!fs,
    };
  }
  omegaMax(W) { return W.cfg.rpmMax * TAU / 60; }
  hpFrac(R) { let s = 0; for (const P of R.parts.values()) if (P.alive) s += Math.max(0, P.hp); return s / R.hp0; }

  // ---------- drive ----------
  controlStep() {
    for (const U of this.units) {
      const R = U.robot;
      const b = U.body;
      const q = quat(b.rotation());
      const up = qrot(q, { x: 0, y: 1, z: 0 });
      U.upY = up.y;
      if (!U.alive || U.out || !R.alive || this.ended) continue;
      const orientOk = up.y > 0.55 || (R.invertible && up.y < -0.55);
      if (!orientOk || this.t < U.stunUntil) { U.grounded = false; continue; }
      if (this.stepN % SUB === 1 || U.groundCheck === undefined) { // grounded probe at 30 Hz
        const p = vec(b.translation());
        U.groundCheck = this.phys.rayDown({ x: p.x, y: p.y, z: p.z }, U.restY + 0.16, b) >= 0;
      }
      U.grounded = U.groundCheck;
      if (!U.grounded) continue;
      // traction per side
      const dv = R.asm.drive.units[U.idx];
      const side = (list) => { let a = 0; for (const pid of list) { const P = R.parts.get(pid); if (P.alive) a += 0.35 + 0.65 * clamp(P.hp / P.hp0, 0, 1); } return list.length ? a / list.length : 0; };
      const fl = side(dv.left), fr = side(dv.right);
      if (fl + fr <= 0.01) continue;
      const batt = R.parts.get('battery' + (R.units.length > 1 ? '_' + U.idx : ''));
      const power = batt.alive ? 0.55 + 0.45 * clamp(batt.hp / batt.hp0, 0, 1) : 0;
      if (power <= 0) continue;
      const drv = R.asm.drive;
      let tract = drv.traction * ((fl + fr) / 2) * (this.t < U.liftedUntil || U.heldBy ? 0.2 : 1);
      const m = U.mass;
      const vel = vec(b.linvel()), ang = vec(b.angvel());
      let fx = up.y > 0 ? 1 : 1;
      const fw = qrot(q, { x: 0, y: 0, z: 1 });
      let fh = Math.sqrt(fw.x * fw.x + fw.z * fw.z) || 1;
      const f = { x: fw.x / fh, z: fw.z / fh };
      const lat = { x: f.z, z: -f.x };
      const vF = vel.x * f.x + vel.z * f.z, vL = vel.x * lat.x + vel.z * lat.z;
      // weapon gyro limits turning speed for spinners
      let turnRate = drv.turnRate;
      for (const W of R.weapons) if (W.cfg.type === 'spinner' && W.unit === U) turnRate /= 1 + W.cfg.gyro * 0.6 * (W.omega / this.omegaMax(W));
      // bad day: up to 4 % down on drive (never above the build on a good day)
      const vDes = U.cmd.throttle * drv.maxSpeed * power * (1 + 0.04 * Math.min(0, R.form)) * (0.5 + 0.5 * Math.min(fl, fr) / Math.max(fl, fr, 0.01));
      const wDes = U.cmd.turn * turnRate;
      const Fmax = tract * 0.95 * m * G;
      const Fx = clamp(5 * m * (vDes - vF), -Fmax, Fmax);
      const Fl = clamp(-8 * m * vL, -Fmax * 1.1, Fmax * 1.1);
      const Tmax = Fmax * U.w * 0.6;
      let Ty = clamp(7 * U.Iy * (wDes - ang.y), -Tmax, Tmax);
      Ty += (fr - fl) * 0.5 * Fmax * U.w * Math.abs(U.cmd.throttle) * 0.5; // lost wheels pull to one side
      const k = DT;
      b.applyImpulse({ x: (f.x * Fx + lat.x * Fl) * k, y: 0, z: (f.z * Fx + lat.z * Fl) * k }, true);
      b.applyTorqueImpulse({ x: 0, y: Ty * k, z: 0 }, true);
      void fx;
    }
    this.weaponsStep();
  }

  // ---------- weapons ----------
  weaponsAI() { /* weapon triggers are evaluated in weaponsStep at physics rate; kept for symmetry */ }

  enemyUnits(R) { return this.units.filter((U) => U.robot !== R && U.robot.team !== R.team && U.alive && !U.out && U.robot.alive); }

  weaponsStep() {
    const t = this.t;
    for (const R of this.robots) {
      for (const W of R.weapons) {
        const P = R.parts.get(W.pid);
        const U = W.unit;
        const c = W.cfg;
        const active = P.alive && R.alive && U.alive && !U.out && t > 1.0;
        if (c.type === 'spinner' || c.type === 'saw') this.spinnerStep(R, W, P, U, active);
        if (c.type === 'saw' && c.side) this.armStep(R, W, U, active);
        else if (c.type === 'flipper') this.flipperStep(R, W, P, U, active);
        else if (c.type === 'hammer') this.hammerStep(R, W, P, U, active);
        else if (c.type === 'grab') this.grabStep(R, W, P, U, active);
        else if (c.type === 'flamer') this.flamerStep(R, W, P, U, active);
        else if (c.type === 'wedge') this.wedgeStep(R, W, P, U, active);
        else if (c.type === 'turret') this.turretStep(R, W, P, U, active);
        else if (c.type === 'srimech') this.srimechAnim(R, W, P);
        if (P.def.joint && P.alive && (this.stepN & 1) === 0 && c.type !== 'spinner' && c.type !== 'saw' && c.type !== 'turret' && Math.abs(P.angle - (P.syncedAngle ?? P.def.restAngle ?? 0)) > 0.02) {
          P.syncedAngle = P.angle; this.syncColliders(R, W.pid, true);
        }
      }
    }
  }

  weaponHealth(R, W) {
    const motor = R.parts.get('board' + (R.units.length > 1 ? '_' + W.unit.idx : ''));
    const batt = R.parts.get('battery' + (R.units.length > 1 ? '_' + W.unit.idx : ''));
    const P = R.parts.get(W.pid);
    if (!batt.alive) return 0;
    return clamp(0.4 + 0.6 * P.hp / P.hp0, 0.3, 1) * (0.6 + 0.4 * batt.hp / batt.hp0) * (motor.alive ? 1 : 0.7);
  }

  spinnerStep(R, W, P, U, active) {
    const c = W.cfg, t = this.t;
    if (!P.alive) { W.omega = 0; return; } // severed: spin channel frozen at the sever angle, zero energy
    const omax = (c.type === 'saw' ? c.rpm : c.rpmMax) * TAU / 60;
    const inverted = U.upY < -0.5;
    const canRun = active && (c.type === 'saw' || !inverted || c.invertedOk);
    const hl = canRun ? this.weaponHealth(R, W) : 0;
    if (W.stalled && t > W.stallUntil && hl > 0) { W.stalled = false; this.event({ t: r3(t), type: 'stall', robot: R.id, pid: W.pid, on: false }); }
    const target = W.stalled ? 0 : omax * hl;
    const up = (c.type === 'saw' ? omax / 0.6 : omax / c.spinUp) * (1 + 0.08 * Math.min(0, R.form)); // bad day: slower spin-up
    if (W.omega < target) W.omega = Math.min(target, W.omega + up * hl * DT);
    else W.omega = Math.max(target, W.omega - omax * 0.12 * DT);
    W.angle += W.omega * DT * (c.dir || 1);
    P.angle = W.angle;
    W.cool -= DT;
    if (!active || W.omega < 0.12 * omax) return;
    // gyro: torque = k * (w_body x L)
    if (c.type === 'spinner' && c.gyro > 0) {
      const ax = qrot(U.q || quat(U.body.rotation()), A3(c.axis));
      const L = c.I * W.omega * (c.dir || 1);
      const wb = vec(U.body.angvel());
      const tq = vcross(wb, { x: ax.x * L, y: ax.y * L, z: ax.z * L });
      const k = 0.1 * c.gyro * DT;
      U.body.applyTorqueImpulse({ x: tq.x * k, y: tq.y * k, z: tq.z * k }, true);
    }
    // contacts
    let touched = false;
    this.phys.touching(P.collider, (other, pt) => {
      if (touched && c.type !== 'saw') return;
      const info = this.colMap.get(other.handle);
      if (!info) return;
      if (info.robot) {
        if (info.robot === R) return;
        if (!info.robot.parts.get(info.pid).alive) return;
        touched = true;
        if (c.type === 'saw') this.sawCut(R, W, info, pt);
        else if (W.cool <= 0) this.spinnerHit(R, W, U, info, pt);
      } else if (info.arena === 'wall' && c.type === 'spinner' && W.cool <= 0 && W.omega > 0.5 * omax && c.style === 'horizontal') {
        // bar clips a wall: lose energy, kick back
        W.omega *= 0.8; W.cool = 0.3;
        const n = { x: U.pos.x > 0 ? -1 : 1, z: U.pos.z > 0 ? -1 : 1 };
        U.body.applyImpulse({ x: n.x * U.mass * 0.8, y: 0, z: n.z * U.mass * 0.8 }, true);
      }
    });
    if (W.omega > 0.6 * omax) W.wasUp = true;
    if (touched && c.type === 'spinner' && W.wasUp) {
      if (W.omega < 0.25 * omax) W.blockedT += DT; else W.blockedT = 0;
      if (W.blockedT > 0.8 + 0.3 * R.form && !W.stalled) { // form: a bad day stalls sooner and for longer
        W.stalled = true; W.stallUntil = t + 1.5 - 0.5 * R.form; W.omega = 0; W.blockedT = 0; W.wasUp = false; R.stalls++;
        this.event({ t: r3(t), type: 'stall', robot: R.id, pid: W.pid, on: true });
      }
    }
  }

  spinnerHit(R, W, U, info, pt) {
    const c = W.cfg, t = this.t;
    const VR = info.robot, VU = info.unit;
    const E = 0.5 * c.I * W.omega * W.omega;
    if (E < 300) return;
    const q = 0.35 + 0.65 * R.rng.next();
    const dump = clamp(0.35 + 0.45 * q, 0, 0.85);
    const dE = E * dump;
    W.omega *= Math.sqrt(1 - dump);
    W.cool = 0.18;
    const styleMul = c.style === 'drum' ? 1.35 : c.style === 'shell' ? 0.75 : c.style === 'horizontal' ? 1.0 : 1.0;
    let dmg = (3 + 0.42 * Math.sqrt(dE)) * styleMul;
    const vpart = VR.parts.get(info.pid);
    const vk = vpart.def.kind;
    const mul = vk === 'wheel' ? (c.style === 'horizontal' ? 1.5 : 1.1) : vk === 'chassis' ? 0.8 : vk === 'wedge' || vk === 'forks' ? 0.7 : vk === 'arm' || vk === 'saw' ? 1.3 : 1;
    dmg *= mul;
    // impulse
    const p = pt || VU.pos;
    let dir;
    const up = { x: 0, y: 1, z: 0 };
    if (c.style === 'vertical' || c.style === 'drum') {
      const f = U.fwd;
      const inv = U.upY < 0 ? -1 : 1;
      dir = { x: f.x * 0.55, y: 0.85 * inv * (c.style === 'drum' ? 0.85 : 1), z: f.z * 0.55 };
      if (dir.y < 0.2) dir.y = 0.35;
    } else {
      const wc = this.worldOf(U, A3(R.parts.get(W.pid).def.bodyPos));
      const rx = p.x - wc.x, rz = p.z - wc.z, rl = Math.sqrt(rx * rx + rz * rz) || 1;
      const s = (c.dir || 1) * (U.upY < 0 ? -1 : 1);
      const tan = { x: -rz / rl * s, z: rx / rl * s }; // up x r
      dir = { x: tan.x * 0.8 + rx / rl * 0.45, y: 0.3, z: tan.z * 0.8 + rz / rl * 0.45 };
    }
    const dl = vlen(dir); dir = { x: dir.x / dl, y: dir.y / dl, z: dir.z / dl };
    const mV = VU.mass;
    const J = clamp(0.2 * Math.sqrt(2 * dE * mV), 0, mV * 6.0);
    const pp = { x: VU.pos.x + (p.x - VU.pos.x) * 0.5, y: VU.pos.y + (p.y - VU.pos.y) * 0.5, z: VU.pos.z + (p.z - VU.pos.z) * 0.5 };
    VU.body.applyImpulseAtPoint({ x: dir.x * J, y: dir.y * J, z: dir.z * J }, pp, true);
    const rec = J * (c.style === 'shell' ? 0.55 : 0.4);
    U.body.applyImpulseAtPoint({ x: -dir.x * rec, y: -Math.abs(dir.y) * rec * 0.2, z: -dir.z * rec }, p, true);
    // weapon-on-weapon: victim spinner also dumps
    for (const VW of VR.weapons) if (VW.pid === info.pid && VW.cfg.type === 'spinner') { VW.omega *= 0.6; dmg *= 0.6; }
    const big = dmg >= 38 || J > mV * 3.2;
    this.damage(VR, info.pid, dmg, R, c.style === 'drum' ? 'drum' : c.style === 'vertical' ? 'disc' : c.style === 'horizontal' ? 'bar' : 'shell', p, { energy: Math.round(dE), big });
    this.damage(R, W.pid, dmg * 0.06, null, 'recoil', null, { silent: true });
    this.contact(R, VR);
  }

  // articulated side arm (sidearms): yaw the arm so its saw reaches a foe alongside; colliders follow (<= 60 Hz)
  armStep(R, W, U, active) {
    const A = R.parts.get(W.cfg.arm);
    if (!A || !A.alive || !A.def.joint) return;
    let want = 0;
    if (active && U.q && R.parts.get(W.pid).alive) {
      const base = A.def.pos, splay = W.cfg.splay || 0, reach = (W.cfg.length || 0.6) + 0.45;
      let best = null, bd = reach * reach;
      for (const VU of this.enemyUnits(R)) {
        const l = this.toLocal(U, VU.pos);
        const dx = l.x - base[0], dz = l.z - base[2];
        if (dx * W.cfg.side < -0.25) continue; // on the other side
        const d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; best = { dx, dz }; }
      }
      if (best) want = clamp(wrap(datan2(best.dx, best.dz) - W.cfg.side * splay), -0.85, 0.85);
    }
    const step = (want === 0 ? 1.2 : 2.6) * DT;
    A.angle += clamp(want - A.angle, -step, step);
    if ((this.stepN & 1) === 0 && Math.abs(A.angle - (A.syncedAngle ?? 0)) > 0.04) { A.syncedAngle = A.angle; this.syncColliders(R, A.def.pid, true); }
  }

  sawCut(R, W, info, pt) {
    const VR = info.robot;
    const vk = VR.parts.get(info.pid).def.kind;
    const mul = vk === 'wheel' ? 1.6 : vk === 'arm' || vk === 'saw' || vk === 'flamer' || vk === 'beacon' ? 1.5 : vk === 'armour' ? 0.75 : vk === 'chassis' ? 0.55 : 1;
    const dmg = W.cfg.dps * mul * DT * this.weaponHealth(R, W);
    const key = VR.id + '|' + info.pid;
    W.cutAcc.set(key, (W.cutAcc.get(key) || 0) + dmg);
    this.contact(R, VR);
    if (this.t - W.cutEvT >= 0.3) {
      W.cutEvT = this.t;
      for (const [k, v] of W.cutAcc) {
        const [vid, pid] = k.split('|');
        const V = this.robots.find((x) => x.id === vid);
        if (V.parts.get(pid).alive) this.damage(V, pid, v, R, 'saw', pt, { cut: true });
      }
      W.cutAcc.clear();
      // small chatter impulse
      const VU = info.unit;
      VU.body.applyImpulse({ x: 0, y: VU.mass * 0.25, z: 0 }, true);
    }
  }

  inZone(U, VU, zmin, zmax, halfW, maxY = 0.7) {
    const l = this.toLocal(U, VU.pos);
    const inv = U.upY < 0;
    return l.z > zmin && l.z < zmax && Math.abs(l.x) < halfW + VU.radius * 0.3 && (inv ? -l.y : l.y) < maxY && (inv ? -l.y : l.y) > -0.5;
  }

  flipperStep(R, W, P, U, active) {
    const t = this.t, c = W.cfg;
    // animation: phase 1 up (0.08 s), hold, return (0.6 s)
    if (W.phase === 1) { W.phaseT += DT; P.angle = -1.35 * Math.min(1, W.phaseT / 0.08); if (W.phaseT > 0.25) { W.phase = 2; W.phaseT = 0; } }
    else if (W.phase === 2) { W.phaseT += DT; P.angle = -1.35 * Math.max(0, 1 - W.phaseT / 0.6); if (W.phaseT > 0.6) { W.phase = 0; P.angle = 0; } }
    W.cool -= DT;
    if (!active || W.cool > 0 || W.gas <= 0 || U.upY < 0.5 || !U.grounded) return;
    const hl = this.weaponHealth(R, W);
    if (hl <= 0) return;
    const victims = this.enemyUnits(R).filter((VU) => this.inZone(U, VU, U.l / 2 - 0.2, c.reach + 0.15, c.width, 0.55));
    if (!victims.length) return;
    this.fireFlipper(R, W, P, U, victims, hl);
  }
  fireFlipper(R, W, P, U, victims, hl) {
    const c = W.cfg, t = this.t;
    W.gas--; W.cool = 1.1; W.phase = 1; W.phaseT = 0;
    for (const VU of victims) {
      const m = VU.mass;
      const pw = c.power * hl * (0.85 + 0.3 * R.rng.next());
      const f = U.fwd;
      const J = { x: f.x * m * 1.6 * pw, y: m * 6.6 * pw, z: f.z * m * 1.6 * pw };
      const near = { x: VU.pos.x - f.x * 0.3, y: VU.pos.y - 0.05, z: VU.pos.z - f.z * 0.3 };
      VU.body.applyImpulseAtPoint(J, near, true);
      VU.flipWatch = { by: R.id, t };
      this.damage(VU.robot, this.pickPart(VU.robot, VU, 'bottom'), 12, R, 'flipper', VU.pos, { big: true });
      this.contact(R, VU.robot);
      R.control += 1.5;
    }
    U.body.applyImpulse({ x: 0, y: -U.mass * 1.2, z: 0 }, true);
    this.event({ t: r3(t), type: 'fire_weapon', robot: R.id, pid: W.pid, weapon: 'flipper', hit: true, gas: W.gas });
  }

  hammerStep(R, W, P, U, active) {
    const t = this.t, c = W.cfg;
    if (W.phase === 1) { // strike
      W.phaseT += DT;
      const k = Math.min(1, W.phaseT / 0.16);
      P.angle = c.rest + (c.strike - c.rest) * k * k;
      if (k >= 1) { this.hammerImpact(R, W, U); W.phase = 2; W.phaseT = 0; }
    } else if (W.phase === 2) {
      W.phaseT += DT;
      const k = Math.min(1, W.phaseT / 0.75);
      P.angle = c.strike + (c.rest - c.strike) * k;
      if (k >= 1) W.phase = 0;
    }
    W.cool -= DT;
    if (!active || W.cool > 0 || W.phase !== 0 || U.upY < 0.5) return;
    const victims = this.enemyUnits(R).filter((VU) => this.inZone(U, VU, 0.35, c.length + 0.05 - U.l * 0.18 + 0.35, 0.45, 0.9));
    if (!victims.length) return;
    W.phase = 1; W.phaseT = 0; W.cool = c.refire;
  }
  hammerImpact(R, W, U) {
    const c = W.cfg;
    const fr = this.partFrame(R, c.head);
    const head = this.worldOf(U, fr.p);
    let best = null, bd = 0.75;
    for (const VU of this.enemyUnits(R)) {
      const dx = VU.pos.x - head.x, dz = VU.pos.z - head.z, d = Math.sqrt(dx * dx + dz * dz);
      if (d < bd) { bd = d; best = VU; }
    }
    this.event({ t: r3(this.t), type: 'fire_weapon', robot: R.id, pid: W.pid, weapon: 'hammer', hit: !!best });
    if (!best) return;
    const VR = best.robot;
    const top = this.pickPart(VR, best, 'top');
    const dmg = c.dmg * (0.8 + 0.4 * R.rng.next()) * this.weaponHealth(R, W);
    best.body.applyImpulseAtPoint({ x: U.fwd.x * best.mass * 0.6, y: -best.mass * 2.2, z: U.fwd.z * best.mass * 0.6 }, head, true);
    U.body.applyImpulse({ x: 0, y: U.mass * 0.6, z: 0 }, true);
    this.damage(VR, top, dmg, R, 'hammer', head, { big: dmg > 32 });
    best.stunUntil = Math.max(best.stunUntil, this.t + 0.25);
    this.contact(R, VR);
    R.control += 0.5;
  }

  grabStep(R, W, P, U, active) {
    const t = this.t, c = W.cfg;
    const open = -0.6, shut = c.style === 'crusher' ? 0.35 : 0.2;
    W.cool -= DT;
    if (W.joint) {
      W.holdT += DT;
      P.angle = shut;
      const VU = W.victim;
      const bad = !active || !VU.alive || VU.out || !VU.robot.alive || W.holdT > c.hold || U.upY < 0.3;
      if (bad) { this.release(R, W); return; }
      // crush / squeeze damage
      W.tickT = (W.tickT || 0) + DT;
      if (W.tickT >= 0.5) {
        W.tickT = 0;
        const pid = this.pickPart(VU.robot, VU, c.style === 'crusher' ? 'top' : 'any');
        this.damage(VU.robot, pid, c.dps * 0.5 * this.weaponHealth(R, W), R, c.style === 'crusher' ? 'beak' : 'clamp', VU.pos, { cut: true });
      }
      R.control += DT * 1.2;
      return;
    }
    if (P.angle > open) P.angle = Math.max(open, P.angle - DT * 3);
    if (!active || W.cool > 0 || U.upY < 0.5) return;
    const victims = this.enemyUnits(R).filter((VU) => !VU.heldBy && this.inZone(U, VU, U.l / 2 - 0.15, c.reach + 0.1, c.width, 0.6));
    if (!victims.length) return;
    // grab the nearest
    let VU = victims[0];
    for (const v of victims) if (this.toLocal(U, v.pos).z < this.toLocal(U, VU.pos).z) VU = v;
    if (R.rng.next() < 0.25) { W.cool = 0.6; return; } // missed bite
    const pU = U.pos, qU = U.q, pV = VU.pos, qV = VU.q;
    const anchorW = this.worldOf(U, { x: 0, y: 0, z: U.l / 2 + 0.25 });
    const a1 = this.toLocal(U, anchorW);
    const a2 = qrot(qinv(qV), { x: anchorW.x - pV.x, y: anchorW.y - pV.y, z: anchorW.z - pV.z });
    const frame2 = qnorm(qmul(qinv(qV), qU));
    W.joint = this.phys.fixedJoint(U.body, VU.body, a1, a2, QI, frame2);
    W.victim = VU; W.holdT = 0; VU.heldBy = R; R.holding = VU; R.holdSince = t;
    void pU;
    this.event({ t: r3(t), type: 'grab', robot: R.id, victim: VU.robot.id, on: true });
    this.contact(R, VU.robot);
  }
  release(R, W) {
    if (!W.joint) return;
    this.phys.removeJoint(W.joint);
    W.joint = null;
    if (W.victim) { W.victim.heldBy = null; this.event({ t: r3(this.t), type: 'grab', robot: R.id, victim: W.victim.robot.id, on: false }); }
    W.victim = null; R.holding = null; W.cool = 2.5;
    R.parts.get(W.pid).angle = -0.6;
  }

  flamerStep(R, W, P, U, active) {
    const c = W.cfg, t = this.t;
    let on = false, target = null;
    if (active && W.fuel > 0 && U.upY > 0.5) {
      const np = this.worldOf(U, A3(P.def.bodyPos));
      for (const VU of this.enemyUnits(R)) {
        const l = this.toLocal(U, VU.pos);
        if (l.z > 0.2 && l.z < c.range && Math.abs(l.x) < 0.35 + l.z * 0.45) { on = true; target = VU; break; }
      }
      void np;
    }
    if (on !== W.flame) { W.flame = on; this.event({ t: r3(t), type: 'flame', robot: R.id, pid: W.pid, on }); }
    if (!on) return;
    W.fuel -= DT;
    W.tickT = (W.tickT || 0) + DT;
    if (W.tickT >= 0.5) {
      W.tickT = 0;
      const pid = this.pickPart(target.robot, target, 'front');
      this.damage(target.robot, pid, c.dps * 0.5, R, 'flame', target.pos, { cut: true });
      if (R.rng.chance(0.07)) this.ignite(target.robot, target, R);
    }
  }

  wedgeStep(R, W, P, U, active) {
    if (!active) return;
    const t = this.t;
    this.phys.touching(P.collider, (other) => {
      const info = this.colMap.get(other.handle);
      if (!info || !info.robot || info.robot === R || info.robot.team === R.team) return;
      const VU = info.unit;
      const last = W.lastLift.get(VU.key) || -9;
      if (t - last < 0.7) return;
      const rel = (U.vel.x - VU.vel.x) * U.fwd.x * (W.cfg.front ? 1 : -1) + (U.vel.z - VU.vel.z) * U.fwd.z * (W.cfg.front ? 1 : -1);
      if (rel < 0.7) return;
      W.lastLift.set(VU.key, t);
      VU.liftedUntil = t + 0.7;
      VU.body.applyImpulse({ x: 0, y: VU.mass * 1.0 * W.cfg.lift * Math.min(1.5, rel / 2), z: 0 }, true);
      R.control += 0.4;
      this.contact(R, VU.robot);
    });
  }

  turretStep(R, W, P, U, active) {
    // aim the turret at the driver's target; colliders of the boom + saw follow
    const tgt = R.driver.target && this.robots.find((x) => x.id === R.driver.target);
    if (active && tgt && U.q) {
      const tu = tgt.units.find((u) => u.alive) || tgt.units[0];
      const l = this.toLocal(U, tu.pos);
      const want = datan2(l.x, l.z);
      let d = want - P.angle;
      d = d - TAU * Math.round(d / TAU);
      const step = W.cfg.rate * DT;
      P.angle += clamp(d, -step, step);
      W.syncT = (W.syncT || 0) + DT;
      if (W.syncT >= 1 / 60) { W.syncT = 0; this.syncColliders(R, W.pid); }
    }
  }
  syncColliders(R, pid, self = false) {
    const walk = (id) => {
      const P = R.parts.get(id);
      if (!P.alive) return;
      if (P.collider && (self || id !== pid)) {
        const fr = this.partFrame(R, id);
        const off = P.def.offset ? qrot(fr.q, A3(P.def.offset)) : { x: 0, y: 0, z: 0 };
        const sh = P.def.collider.shape;
        const sq = sh.type === 'cyl' && sh.axis === 'x' ? qmul(fr.q, { x: 0, y: 0, z: -0.7071067811865476, w: 0.7071067811865476 }) : sh.type === 'cyl' && sh.axis === 'z' ? qmul(fr.q, { x: 0.7071067811865476, y: 0, z: 0, w: 0.7071067811865476 }) : fr.q;
        P.collider.setTranslationWrtParent({ x: fr.p.x + off.x, y: fr.p.y + off.y, z: fr.p.z + off.z });
        P.collider.setRotationWrtParent(sq);
      }
      for (const c of P.children) walk(c);
    };
    walk(pid);
  }

  srimechAnim(R, W, P) {
    if (W.phase === 1) { W.phaseT += DT; P.angle = -1.8 * Math.min(1, W.phaseT / 0.15); if (W.phaseT > 0.4) { W.phase = 2; W.phaseT = 0; } }
    else if (W.phase === 2) { W.phaseT += DT; P.angle = -1.8 * Math.max(0, 1 - W.phaseT / 0.6); if (W.phaseT > 0.6) W.phase = 0; }
  }

  // ---------- damage ----------
  pickPart(R, U, where) {
    const cand = [];
    for (const P of R.parts.values()) {
      if (!P.alive || P.def.unit !== U.idx || P.def.internal || P.def.kind === 'chassis' || !P.collider) continue;
      const pz = P.def.bodyPos[2], py = P.def.bodyPos[1];
      let w = 1;
      if (where === 'top') w = P.def.face === 'top' ? 6 : py > 0.08 ? 2 : 0.3;
      else if (where === 'bottom') w = P.def.kind === 'wheel' || P.def.kind === 'track' ? 4 : P.def.face === 'bottom' ? 4 : py < -0.02 ? 1.5 : 0.2;
      else if (where === 'front') w = pz > 0.15 ? 3 : 0.5;
      cand.push(P.def.pid); cand.push(w);
    }
    const ids = [], ws = [];
    for (let i = 0; i < cand.length; i += 2) { ids.push(cand[i]); ws.push(cand[i + 1]); }
    ids.push(U.cpid); ws.push(where === 'top' ? 1.5 : 1);
    return ids[this.dmgRng.weightedIndex(ws)];
  }

  // attacker: robot runtime, a hazard object ({ hazard: h }), or null
  damage(R, pid, dmg, attacker, weapon, pos, extra = {}) {
    if (dmg <= 0 || !R.parts.has(pid) || this.ended) return;
    const P = R.parts.get(pid);
    if (!P.alive) return;
    const t = this.t;
    const atkArch = attacker && attacker.parts ? TUNE.arch[attacker.def.archetype] : null;
    const vicArch = TUNE.arch[R.def.archetype];
    dmg *= (attacker && attacker.parts ? TUNE.dmgScale : attacker && attacker.hazard ? TUNE.hazardScale : 1) * (atkArch && atkArch.dealt || 1) * (vicArch && vicArch.taken || 1);
    dmg = Math.round(dmg * 100) / 100;
    let applied = dmg;
    if (P.def.kind === 'chassis') {
      P.hp -= dmg * 0.7;
      const ints = ['battery', 'board'].map((k) => k + (R.units.length > 1 ? '_' + P.def.unit : ''));
      const ip = ints[this.dmgRng.weightedIndex([2, 1])];
      const exposed = 1 + (R.partsLost > 2 ? 0.5 : 0);
      R.parts.get(ip).hp -= dmg * 0.3 * exposed;
      this.checkInternal(R, ip, attacker);
    } else {
      P.hp -= dmg;
      if (P.def.kind === 'armour' && P.hp < 0) { const ch = R.parts.get(R.units[P.def.unit].cpid); ch.hp += P.hp * 0.5; }
      if (P.def.internal) this.checkInternal(R, pid, attacker);
    }
    const atkR = attacker && attacker.parts ? attacker : null;
    if (atkR && atkR.team !== R.team) { atkR.dealt += applied; atkR.hitsLanded += extra.cut ? 0 : 1; }
    R.taken += applied;
    if (atkR && atkR !== R) { R.lastHitBy = atkR.id; R.lastHitT = t; }
    if (!extra.silent) {
      const big = !!extra.big;
      if (!extra.cut) { this.stats.hits++; if (big) this.stats.bigHits++; }
      const e = { t: r3(t), type: attacker && attacker.hazard ? 'hazard_hit' : 'hit', attacker: atkR ? atkR.id : attacker && attacker.hazard ? 'hazard:' + attacker.hazard.id : null,
        victim: R.id, pid, weapon, dmg: r3(applied), pos: pos ? [r3(pos.x), r3(pos.y), r3(pos.z)] : null, big };
      if (attacker && attacker.hazard) { e.id = attacker.hazard.id; e.robot = R.id; this.stats.hazardHits++; }
      if (extra.energy != null) e.energy = extra.energy;
      if (extra.cut) e.cut = true;
      this.event(e);
    }
    // chassis destroyed -> unit dead
    const ch = R.parts.get(R.units[P.def.unit || 0].cpid);
    if (ch.hp <= 0 && R.units[P.def.unit || 0].alive) { ch.hp = 0; this.killUnit(R.units[P.def.unit || 0], 'dead'); }
    if (P.hp <= 0 && SEVERABLE.has(P.def.kind)) this.sever(R, pid, atkR || (attacker && attacker.hazard ? attacker : null), pos);
    this.smokeCheck(R);
  }
  checkInternal(R, pid, attacker) {
    const P = R.parts.get(pid);
    if (P.def.kind === 'battery') {
      if (P.hp < P.hp0 * 0.45 && !P.burning && this.dmgRng.chance(0.35)) this.ignite(R, R.units[P.def.unit], attacker);
      if (P.hp <= 0 && P.alive) { P.hp = 0; P.alive = false; this.killUnit(R.units[P.def.unit], 'dead'); }
    }
    if (P.def.kind === 'board' && P.hp <= 0 && P.alive) { P.hp = 0; P.alive = false; }
  }
  ignite(R, U, attacker) {
    const bp = 'battery' + (R.units.length > 1 ? '_' + U.idx : '');
    const B = R.parts.get(bp);
    if (!B || !B.alive || B.burning > this.t) return;
    B.burning = this.t + 6 + this.dmgRng.range(0, 4);
    B.burnBy = attacker && attacker.parts ? attacker : null;
    this.event({ t: r3(this.t), type: 'fire', robot: R.id, pid: bp, on: true });
  }
  smokeCheck(R) {
    const f = this.hpFrac(R);
    const lvl = f < 0.25 ? 3 : f < 0.45 ? 2 : f < 0.65 ? 1 : 0;
    if (lvl > R.smoke) { R.smoke = lvl; this.event({ t: r3(this.t), type: 'smoke', robot: R.id, pid: R.units[0].cpid, level: lvl }); }
  }

  sever(R, pid, by, pos) {
    const P = R.parts.get(pid);
    if (!P.alive) return;
    const U = R.units[P.def.unit || 0];
    // gather the part + alive descendants
    const list = [];
    const walk = (id) => { const X = R.parts.get(id); if (!X.alive) return; list.push(id); for (const c of X.children) walk(c); };
    walk(pid);
    const fr = this.partFrame(R, pid);
    const bq = quat(U.body.rotation()), bp = vec(U.body.translation());
    const wq = qnorm(qmul(bq, fr.q));
    const off = qrot(bq, fr.p);
    const wp = { x: bp.x + off.x, y: bp.y + off.y, z: bp.z + off.z };
    const angles = {};
    const rels = [];
    for (const id of list) {
      const X = R.parts.get(id);
      angles[id] = r3(X.angle || 0);
      const xf = this.partFrame(R, id);
      // relative to the severed part frame
      const iq = qinv(fr.q);
      const rp = qrot(iq, { x: xf.p.x - fr.p.x, y: xf.p.y - fr.p.y, z: xf.p.z - fr.p.z });
      rels.push({ X, rp, rq: qmul(iq, xf.q) });
    }
    // weapons on the severed parts lose all stored energy now
    for (const W of R.weapons) if (list.includes(W.pid)) { W.omega = 0; W.flame = false; if (W.joint) this.release(R, W); }
    // release grabs that depend on this part
    for (const W of R.weapons) if (W.pid === pid && W.joint) this.release(R, W);
    // new debris body
    const v = vec(U.body.linvel());
    const kick = R.rng;
    const lin = { x: v.x + kick.range(-1.6, 1.6), y: v.y + 1.2 + kick.range(0, 2.2), z: v.z + kick.range(-1.6, 1.6) };
    const body = this.phys.addBody({ pos: wp, quat: wq, linDamp: 0.15, angDamp: 0.5, lin, ang: { x: kick.range(-6, 6), y: kick.range(-6, 6), z: kick.range(-6, 6) } });
    for (const { X, rp, rq } of rels) {
      if (X.collider2) { this.colMap.delete(X.collider2.handle); this.phys.removeCollider(X.collider2); X.collider2 = null; }
      if (X.collider) {
        this.colMap.delete(X.collider.handle);
        this.phys.removeCollider(X.collider);
        X.collider = null;
        const sh = X.def.collider.shape;
        const o = X.def.offset ? qrot(rq, A3(X.def.offset)) : { x: 0, y: 0, z: 0 };
        const col = this.phys.addCollider(body, sh, { x: rp.x + o.x, y: rp.y + o.y, z: rp.z + o.z }, rq, { mass: Math.max(0.4, X.def.mass), friction: 0.5, restitution: 0.15, debris: true });
        this.colMap.set(col.handle, { debris: true });
      }
      X.alive = false;
      X.hp = 0;
      R.partsLost++;
    }
    if (body.mass() <= 0) body.setAdditionalMass(0.5, true);
    U.mass = U.body.mass();
    const bid = this.bodies.length;
    this.bodies.push({ bid, robot: R.id, pid, debris: true, parts: list, f0: -1, buf: new F32Buf(1024), body, live: true });
    this.stats.severs++;
    this.event({ t: r3(this.t), type: 'sever', robot: R.id, pid, bid, parts: list, angles, by: by && by.parts ? by.id : by && by.hazard ? 'hazard:' + by.hazard.id : null,
      pos: [r3(wp.x), r3(wp.y), r3(wp.z)] });
    R.driver.think(this.t, 'sever', `${R.def.name} loses its ${P.def.kind.replace('_', ' ')}!`, true);
  }

  contact(R, V) {
    const t = this.t;
    if (this.stats.firstContact == null) this.stats.firstContact = r3(t);
    R.lastContact = t; V.lastContact = t;
  }

  onForce(h1, h2, f) {
    const a = this.colMap.get(h1), b = this.colMap.get(h2);
    if (!a || !b) return;
    if (a.robot && b.robot && a.robot !== b.robot) {
      this.contact(a.robot, b.robot);
      if (f < 16000) return;
      // credit whoever was moving faster
      const va = a.unit.speed || 0, vb = b.unit.speed || 0;
      const [atk, vic] = va >= vb ? [a, b] : [b, a];
      const k = this.t - (atk.unit.ramT || -9) < 0.25 ? 0 : 1; // one ram hit per 0.25 s
      if (!k) return;
      atk.unit.ramT = this.t;
      const rammer = atk.robot.def.archetype === 'wedge' || atk.robot.def.archetype === 'multibot' || atk.robot.def.archetype === 'tank' ? 1.6 : 1;
      const dmg = Math.min(20, (f - 16000) / 4000) * rammer;
      this.damage(vic.robot, vic.pid, dmg, atk.robot, 'ram', vic.unit.pos, { big: dmg >= 16 });
      atk.robot.control += 0.3;
      this.damage(atk.robot, atk.pid, dmg * 0.3, null, 'ram', null, { silent: true });
    } else if ((a.robot && b.arena) || (b.robot && a.arena)) {
      const r = a.robot ? a : b;
      if (f < 45000) return;
      const dmg = Math.min(12, (f - 45000) / 6000);
      const by = r.robot.lastHitT > this.t - 3 ? this.robots.find((x) => x.id === r.robot.lastHitBy) : null;
      this.damage(r.robot, r.pid, dmg, by, 'slam', r.unit.pos, {});
    }
  }

  // hazard ctx
  hctx() {
    if (this._hctx) return this._hctx;
    const self = this;
    this._hctx = {
      units() {
        const out = [];
        for (const U of self.units) if (U.alive && !U.out && U.pos) out.push({ U, key: U.key, pos: vec(U.body.translation()), vel: vec(U.body.linvel()), radius: U.radius, mass: U.mass });
        return out;
      },
      damageBottom(u, d, h) { self.damage(u.U.robot, self.pickPart(u.U.robot, u.U, 'bottom'), d, { hazard: h }, h.kind, u.pos, { cut: true }); },
      damageTop(u, d, h) { self.damage(u.U.robot, self.pickPart(u.U.robot, u.U, 'top'), d, { hazard: h }, h.kind, u.pos, { big: true }); },
      damageAny(u, d, h) { self.damage(u.U.robot, self.pickPart(u.U.robot, u.U, 'any'), d, { hazard: h }, h.kind, u.pos, {}); },
      damageInternal(u, k, d, h) { const pid = k + (u.U.robot.units.length > 1 ? '_' + u.U.idx : ''); self.damage(u.U.robot, pid, d, { hazard: h }, h.kind, u.pos, { cut: true }); },
      ignite(u, h, p) { if (self.dmgRng.chance(p)) self.ignite(u.U.robot, u.U, null); },
      impulse(u, v) { u.U.body.applyImpulse(v, true); },
      stun(u, s) { u.U.stunUntil = Math.max(u.U.stunUntil, self.t + s); },
      carousel(u, om, c, dt) {
        const rx = u.pos.x - c[0], rz = u.pos.z - c[2];
        const tvx = -om * rz, tvz = om * rx; // omega about +Y
        const k = 2.5 * u.mass * dt;
        u.U.body.applyImpulse({ x: (tvx - u.vel.x) * k * 0.4, y: 0, z: (tvz - u.vel.z) * k * 0.4 }, true);
        u.U.body.applyTorqueImpulse({ x: 0, y: om * u.U.Iy * 0.8 * dt, z: 0 }, true);
      },
      event(e) { self.event(e); },
      openPit() { if (self.pitCover) { self.colMap.delete(self.pitCover.handle); self.phys.removeCollider(self.pitCover); self.pitCover = null; self.pit.open = true; } },
    };
    return this._hctx;
  }

  // ---------- after each physics step ----------
  postStep() {
    // clamp velocities (no explosions) + burning parts
    const all = this.stepN % SUB === 0;
    for (const B of this.bodies) {
      if (!B.live || (B.debris && !all)) continue;
      const b = B.body;
      const v = b.linvel(), w = b.angvel();
      const vl = v.x * v.x + v.y * v.y + v.z * v.z;
      if (vl > 196) { const s = 14 / Math.sqrt(vl); b.setLinvel({ x: v.x * s, y: v.y * s, z: v.z * s }, true); }
      const wl = w.x * w.x + w.y * w.y + w.z * w.z;
      if (wl > 900) { const s = 30 / Math.sqrt(wl); b.setAngvel({ x: w.x * s, y: w.y * s, z: w.z * s }, true); }
    }
  }

  // ---------- 30 Hz status: flips, self-righting, counts, pit/out, burning ----------
  statusTick() {
    if (this.ended) return; // nothing after the final bell: the winner can't be pitted in the tail
    const t = this.t, dt = SUB * DT;
    for (const R of this.robots) {
      for (const P of R.parts.values()) {
        if (P.burning && P.burning > 0) {
          if (t >= P.burning || !P.alive) { P.burning = 0; this.event({ t: r3(t), type: 'fire', robot: R.id, pid: P.def.pid, on: false }); }
          else if (Math.round(t * 30) % 15 === 0) { this.damage(R, P.def.pid, 1.6, P.burnBy, 'fire', null, { silent: true }); const U = R.units[P.def.unit]; this.damage(R, U.cpid, 1.2, P.burnBy, 'fire', null, { silent: true }); }
        }
      }
      R.hpNow = this.hpFrac(R);
    }
    for (const U of this.units) {
      const R = U.robot;
      if (!R.alive || !U.alive && U.out) continue;
      // pit / out
      if (!U.out) {
        if (this.pit && this.pit.open && U.pos.y < -0.45 && U.pos.x > this.pit.x0 - 0.3 && U.pos.x < this.pit.x1 + 0.3 && U.pos.z > this.pit.z0 - 0.3 && U.pos.z < this.pit.z1 + 0.3) { this.unitOut(U, 'PIT'); continue; }
        if (this.arena.outside && U.pos.z > HALF + 0.3) { this.unitOut(U, 'OUT'); continue; }
        if (U.pos.y < -3 || Math.abs(U.pos.x) > HALF + 3 || Math.abs(U.pos.z) > HALF + 6) { this.unitOut(U, 'OUT'); continue; }
      }
      if (U.out) continue;
      // flips
      const upright = U.upY > 0.3;
      if (U.wasUpright && U.upY < -0.5) {
        const by = U.flipWatch && t - U.flipWatch.t < 3 ? U.flipWatch.by : R.lastHitT > t - 2.5 ? R.lastHitBy : null;
        this.stats.flips++;
        this.event({ t: r3(t), type: 'flip', robot: R.id, by, pos: [r3(U.pos.x), r3(U.pos.y), r3(U.pos.z)], height: r3(U.pos.y) });
        if (by) { const B = this.robots.find((x) => x.id === by); if (B) B.control += 2; }
        U.wasUpright = false;
      }
      if (U.upY > 0.6) U.wasUpright = true;
      void upright;
      if (!U.alive) { this.countTick(U, 'dead'); continue; }
      // self-righting / side wiggle
      if (U.upY < -0.5 && !R.invertible) U.turtleT += dt; else U.turtleT = 0;
      if (Math.abs(U.upY) < 0.5) U.sideT += dt; else U.sideT = 0;
      if (U.turtleT > 0.9 && R.asm.srimech && t - U.lastSrimech > 2.2) this.selfRight(R, U);
      if (U.sideT > 1.2 && t - U.lastSrimech > 1.6) {
        U.lastSrimech = t;
        // rock back toward upright using the wheels / weapon
        const ax = U.fwd; const s = U.up.x * ax.z - U.up.z * ax.x > 0 ? 1 : -1;
        const I = U.Iy * 0.9;
        U.body.applyTorqueImpulse({ x: ax.x * I * 4 * s, y: 0, z: ax.z * I * 4 * s }, true);
        U.body.applyImpulse({ x: 0, y: U.mass * 1.2, z: 0 }, true);
      }
      // immobility reasons
      let reason = null;
      if (U.upY < -0.5 && !R.invertible) reason = 'turtled';
      else if (Math.abs(U.upY) < 0.5 && U.sideT > 1.0) reason = 'side';
      else {
        const dv = R.asm.drive.units[U.idx];
        const any = dv.left.concat(dv.right).some((pid) => R.parts.get(pid).alive);
        if (!any) reason = 'dead';
      }
      // stuck: barely moved for 5 s, nobody near, not held
      U.hist.push(U.pos.x, U.pos.z);
      if (U.hist.length > 300) U.hist.splice(0, 2);
      if (!reason && U.hist.length >= 300 && !U.heldBy) {
        const dx = U.pos.x - U.hist[0], dz = U.pos.z - U.hist[1];
        if (dx * dx + dz * dz < 0.25 * 0.25) {
          const near = this.units.some((O) => O.robot !== R && O.alive && !O.out && (O.pos.x - U.pos.x) * (O.pos.x - U.pos.x) + (O.pos.z - U.pos.z) * (O.pos.z - U.pos.z) < 2.2 * 2.2);
          if (!near) reason = 'stuck';
        }
      }
      this.countTick(U, reason);
    }
    this.checkEnd();
  }

  selfRight(R, U) {
    const t = this.t;
    U.lastSrimech = t;
    // which part does the righting?
    const W = R.weapons.find((w) => w.cfg.srimech && R.parts.get(w.pid).alive && w.unit === U);
    if (!W) return;
    const P = R.parts.get(W.pid);
    const health = P.hp / P.hp0;
    if (W.cfg.type === 'flipper') { if (W.gas <= 0) return; W.gas--; W.phase = 1; W.phaseT = 0; }
    else if (W.cfg.type === 'hammer') { W.phase = 1; W.phaseT = 0; }
    else if (W.cfg.type === 'srimech') { W.phase = 1; W.phaseT = 0; }
    const ok = R.rng.chance(0.55 + 0.4 * health);
    const pw = ok ? 1 : 0.45;
    // roll about the forward axis (or pitch for flippers / hammers)
    const ax = W.cfg.type === 'srimech' || W.cfg.type === 'grab' ? U.fwd : qrot(U.q, { x: 1, y: 0, z: 0 });
    const I = U.Iy * 1.0;
    U.body.applyImpulse({ x: 0, y: U.mass * 3.6 * pw, z: 0 }, true);
    U.body.applyTorqueImpulse({ x: ax.x * I * 9 * pw, y: 0, z: ax.z * I * 9 * pw }, true);
    this.event({ t: r3(t), type: 'self_right', robot: R.id, pid: W.pid, ok });
  }

  countTick(U, reason) {
    const t = this.t, R = U.robot;
    if (!reason) {
      U.immobileSince = null;
      if (U.count) {
        const dx = U.pos.x - U.count.ax, dz = U.pos.z - U.count.az;
        if (U.count.reason !== 'stuck' || dx * dx + dz * dz > 0.5 * 0.5) {
          U.count = null; this.event({ t: r3(t), type: 'mobile', robot: R.id, unit: U.idx });
        }
      }
      return;
    }
    if (U.immobileSince == null) U.immobileSince = t;
    if (!U.count && t - U.immobileSince >= 1.0) {
      U.count = { start: t, n: 10, reason, ax: U.pos.x, az: U.pos.z };
      this.event({ t: r3(t), type: 'immobile', robot: R.id, unit: U.idx, reason });
      this.event({ t: r3(t), type: 'count', robot: R.id, unit: U.idx, n: 10 });
      R.driver.think(t, 'count', `${R.def.name} is ${reason === 'turtled' ? 'on its back' : reason === 'side' ? 'stuck on its side' : reason === 'dead' ? 'dead in the water' : 'not moving'}: the count starts.`, true);
    }
    if (U.count) {
      const n = 10 - Math.floor(t - U.count.start + 1e-9);
      if (n < U.count.n) {
        U.count.n = n;
        if (n > 0) this.event({ t: r3(t), type: 'count', robot: R.id, unit: U.idx, n });
        else this.unitOut(U, 'KO', U.count.reason);
      }
    }
  }

  killUnit(U, why) {
    if (!U.alive) return;
    U.alive = false;
    for (const W of U.robot.weapons) if (W.unit === U && W.joint) this.release(U.robot, W);
  }

  unitOut(U, method, reason) {
    const R = U.robot, t = this.t;
    if (U.out) return;
    U.out = method; U.alive = false; U.count = null;
    for (const W of R.weapons) if (W.joint && (W.unit === U)) this.release(R, W);
    for (const O of this.robots) for (const W of O.weapons) if (W.victim === U) this.release(O, W);
    const by = R.lastHitT > t - 6 ? R.lastHitBy : null;
    const type = method === 'KO' ? 'ko' : method === 'PIT' ? 'pit' : 'out';
    this.event({ t: r3(t), type, robot: R.id, unit: U.idx, by, reason: reason || null });
    if (by) { const B = this.robots.find((x) => x.id === by); if (B) B.control += 4; }
    const outN = R.units.filter((x) => x.out).length;
    const need = R.units.length > 1 ? 2 : 1;
    if (outN >= need && R.alive) {
      R.alive = false; R.elim = { method, t: r3(t), by };
      for (const X of R.units) X.alive = false;
      for (const W of R.weapons) if (W.joint) this.release(R, W);
      this.event({ t: r3(t), type: 'eliminated', robot: R.id, method, by });
      R.driver.think(t, 'out', `${R.def.name} is ${method === 'PIT' ? 'down the pit' : method === 'OUT' ? 'thrown out of the arena' : 'knocked out'}.`, true);
    }
  }

  checkEnd() {
    if (this.ended) return;
    const teams = new Set(this.robots.filter((R) => R.alive).map((R) => R.team));
    if (teams.size > 1) return;
    const t = r3(this.t);
    if (teams.size === 0) {
      // simultaneous final eliminations (e.g. two robots into the pit together): the judges decide between them
      const lastT = Math.max(...this.robots.filter((R) => R.elim).map((R) => R.elim.t));
      const cands = this.robots.filter((R) => R.elim && R.elim.t === lastT);
      this.judge(cands);
      if (this.ended.method === 'JUDGES') this.ended.method = 'JUDGES';
      return;
    } else {
      const team = [...teams][0];
      const last = this.robots.filter((R) => R.elim).sort((a, b) => b.elim.t - a.elim.t)[0];
      this.ended = { winners: this.robots.filter((R) => R.team === team).map((R) => R.id), winnerTeam: team, method: last ? last.elim.method : 'KO', time: t, judges: [] };
    }
    this.event({ t, type: 'end', method: this.ended.method, winners: this.ended.winners });
  }

  // 3 AI judges: damage 4 / aggression 3 / control 3 per judge
  judge(cands = null) {
    const t = r3(this.t);
    const alive = cands || this.robots.filter((R) => R.alive);
    const jr = this.rng.fork('judges');
    const names = ['Judge Torque', 'Judge Rivet', 'Judge Ampere'];
    const judges = [];
    const teamTotals = new Map();
    const crit = (R) => ({ damage: R.dealt + R.partsLost * -4, aggression: R.aggression + R.hitsLanded * 0.4, control: R.control });
    // judge among surviving teams
    const teamIds = [...new Set(alive.map((R) => R.team))];
    const teamCrit = teamIds.map((tm) => {
      const rs = this.robots.filter((R) => R.team === tm);
      const c = { damage: 0, aggression: 0, control: 0 };
      for (const R of rs) { const x = crit(R); c.damage += x.damage; c.aggression += x.aggression; c.control += x.control; }
      return { team: tm, c };
    });
    const votes = new Map();
    for (let j = 0; j < 3; j++) {
      const scores = {};
      const pts = teamIds.map(() => 0);
      for (const [key, w] of [['damage', 4], ['aggression', 3], ['control', 3]]) {
        const vals = teamCrit.map((x) => Math.max(0.01, x.c[key] * (1 + jr.range(-0.12, 0.12))));
        const sum = vals.reduce((a, b) => a + b, 0);
        // proportional split of w points, rounded, remainder to the leader
        let given = 0; const share = vals.map((v) => Math.floor(w * v / sum)); given = share.reduce((a, b) => a + b, 0);
        let lead = 0; for (let i = 1; i < vals.length; i++) if (vals[i] > vals[lead]) lead = i;
        share[lead] += w - given;
        share.forEach((s, i) => { pts[i] += s; });
        teamIds.forEach((tm, i) => {
          for (const R of this.robots.filter((r) => r.team === tm)) { scores[R.id] = scores[R.id] || { damage: 0, aggression: 0, control: 0, total: 0 }; scores[R.id][key] = share[i]; scores[R.id].total += share[i]; }
        });
      }
      let best = 0; for (let i = 1; i < pts.length; i++) if (pts[i] > pts[best]) best = i;
      const tie = pts.filter((p) => p === pts[best]).length > 1;
      const pick = tie ? null : teamIds[best];
      if (pick != null) votes.set(pick, (votes.get(pick) || 0) + 1);
      judges.push({ name: names[j], scores, pick: pick == null ? null : alive.find((R) => R.team === pick).id });
      teamIds.forEach((tm, i) => teamTotals.set(tm, (teamTotals.get(tm) || 0) + pts[i]));
    }
    let win = null, wv = 0, tie = false;
    for (const tm of teamIds) { const v = votes.get(tm) || 0; if (v > wv) { wv = v; win = tm; tie = false; } else if (v === wv && v > 0) tie = true; }
    if (tie || win == null) { // fall back to total points
      let bt = -1; tie = false;
      for (const tm of teamIds) { const s = teamTotals.get(tm); if (s > bt) { bt = s; win = tm; tie = false; } else if (s === bt) tie = true; }
    }
    if (tie) { // tie-break: most damage dealt by the team
      let bd = -1; tie = false;
      for (const tm of teamIds) { const d = this.robots.filter((R) => R.team === tm).reduce((a, R) => a + R.dealt, 0); if (d > bd) { bd = d; win = tm; tie = false; } else if (d === bd) tie = true; }
    }
    if (tie) this.ended = { winners: [], winnerTeam: null, method: 'DRAW', time: t, judges };
    else this.ended = { winners: this.robots.filter((R) => R.team === win).map((R) => R.id), winnerTeam: win, method: 'JUDGES', time: t, judges };
    this.event({ t, type: 'end', method: this.ended.method, winners: this.ended.winners });
  }

  // ---------- recording ----------
  record() {
    for (const B of this.bodies) {
      if (!B.live) continue;
      if (B.f0 < 0) B.f0 = this.frame;
      const p = B.body.translation(), q = B.body.rotation();
      B.buf.push(p.x); B.buf.push(p.y); B.buf.push(p.z); B.buf.push(q.x); B.buf.push(q.y); B.buf.push(q.z); B.buf.push(q.w);
    }
    for (const C of this.channels) {
      const R = this.robots.find((r) => r.id === C.robot);
      if (C.kind === 'hp') C.buf.push(this.hpFrac(R));
      else if (C.kind === 'angle') C.buf.push(R.parts.get(C.pid).angle);
      else { const W = R.weapons.find((w) => w.pid === C.pid); C.buf.push(W.omega * 60 / TAU); }
    }
  }

  output() {
    const nFrames = this.frame + 1;
    const H = new Hasher();
    const bodies = this.bodies.map((B) => {
      const f = B.buf.out();
      H.f32(f);
      return { bid: B.bid, robot: B.robot, pid: B.pid, debris: B.debris, parts: B.parts, f0: B.f0, n: f.length / 7, frames: f32ToB64(f) };
    });
    const channels = this.channels.map((C) => { const f = C.buf.out(); H.f32(f); return { ch: C.ch, robot: C.robot, pid: C.pid, kind: C.kind, f0: 0, data: f32ToB64(f) }; });
    // stable sort events by t
    const events = this.events.map((e, i) => [e, i]).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map((x) => x[0]);
    const thoughts = [];
    for (const R of this.robots) for (const th of R.driver.thoughts) thoughts.push(th);
    thoughts.sort((a, b) => a.t - b.t);
    const damage = {};
    for (const R of this.robots) damage[R.id] = { dealt: Math.round(R.dealt), taken: Math.round(R.taken), partsLost: R.partsLost, hpLeft: r3(this.hpFrac(R)) };
    const result = { ...this.ended, survivors: this.ended.survivors || this.robots.filter((R) => R.alive).map((R) => R.id), damage, stats: { ...this.stats } };
    const highlights = this.highlights(events);
    H.str(JSON.stringify(events)); H.str(JSON.stringify(result));
    const robots = this.robots.map((R) => ({
      id: R.id, name: R.def.name, nickname: R.def.nickname, archetype: R.def.archetype, team: R.team, colours: R.def.colours, decals: R.def.decals,
      lore: R.def.lore, personality: R.def.personality, mass: R.asm.mass, invertible: R.asm.invertible, srimech: R.asm.srimech,
      units: R.asm.units,
      parts: R.asm.parts.map((p) => {
        const o = { pid: p.pid, kind: p.kind, mesh: p.mesh, dims: p.dims, parent: p.parent, pos: p.pos, quat: p.quat, hp: p.hp, colour: p.colour };
        if (p.joint) o.joint = { axis: p.joint.axis, ch: p.joint.ch };
        if (p.offset) o.offset = p.offset;
        if (p.face) o.face = p.face;
        if (p.internal) o.internal = true;
        if (p.teeth) o.teeth = p.teeth;
        if (p.tines) o.tines = p.tines;
        if (p.nose) o.nose = p.nose;
        return o;
      }),
    }));
    const weapons = [];
    for (const R of this.robots) for (const W of R.weapons) {
      if (W.cfg.type !== 'spinner' && W.cfg.type !== 'saw') continue;
      weapons.push({ robot: R.id, pid: W.pid, type: W.cfg.type === 'saw' ? 'saw' : W.cfg.style, angleCh: R.parts.get(W.pid).ch, rpmCh: W.rpmCh });
    }
    const arena = { ...this.arena };
    return {
      v: 1, engine: ENGINE_VERSION, seed: this.seed, mode: this.mode, secs: this.secs, hz: HZ, nFrames, duration: r3(nFrames / HZ),
      arena, robots, bodies, channels, weapons, events, thoughts, highlights, result, hash: H.hex(),
      form: { ...this.form }, stalls: Object.fromEntries(this.robots.map((R) => [R.id, R.stalls])), memory: this.memory,
    };
  }

  highlights(events) {
    const hs = [];
    const name = (id) => { const R = this.robots.find((r) => r.id === id); return R ? R.def.name : id; };
    for (const e of events) {
      if (e.type === 'hit' && e.big) hs.push({ t: e.t, robot: e.attacker, kind: 'big_hit', text: `${name(e.attacker)} smashes ${name(e.victim)} (${Math.round(e.dmg)})`, score: 2 + e.dmg / 30 });
      else if (e.type === 'sever') hs.push({ t: e.t, robot: e.robot, kind: 'sever', text: `${name(e.robot)} loses its ${e.pid.split('_')[0]}`, score: 3 });
      else if (e.type === 'flip') hs.push({ t: e.t, robot: e.robot, kind: 'flip', text: `${name(e.robot)} flipped${e.by ? ' by ' + name(e.by) : ''}`, score: 3.5 });
      else if (e.type === 'pit' || e.type === 'out') hs.push({ t: e.t, robot: e.robot, kind: e.type, text: `${name(e.robot)} ${e.type === 'pit' ? 'goes down the pit' : 'is thrown out'}`, score: 6 });
      else if (e.type === 'ko') hs.push({ t: e.t, robot: e.robot, kind: 'ko', text: `${name(e.robot)} is counted out`, score: 5 });
      else if (e.type === 'fire' && e.on) hs.push({ t: e.t, robot: e.robot, kind: 'fire', text: `${name(e.robot)} is on fire`, score: 2.5 });
    }
    return hs.sort((a, b) => b.score - a.score || a.t - b.t).slice(0, 8).sort((a, b) => a.t - b.t).map((h) => ({ ...h, score: r3(h.score) }));
  }
}
