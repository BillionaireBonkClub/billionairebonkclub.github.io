// AI SPORTS — broadcast auto-director. Shot library + cutting rules + damped moves.
// Rule: a camera below 2.35 m must sit outside the fence (octagon radius >= 5.5); above that it may jib in.
import * as THREE from 'three';

const V = () => new THREE.Vector3();
const octNorm = (x, z) => Math.max(Math.abs(x), Math.abs(z), Math.abs(x + z) * Math.SQRT1_2, Math.abs(x - z) * Math.SQRT1_2);
export function safeCam(p) {
  const r = octNorm(p.x, p.z);
  if (p.y < 2.35 || (r > 4.2 && r < 4.9)) {
    if (r < 5.5 && !(p.y >= 2.35 && r >= 4.9)) {
      if (r < 0.3) { p.x = -5.5; p.z = 0; }
      else { const k = 5.5 / r; p.x *= k; p.z *= k; }
    }
  }
  return p;
}
/** point (x,z) at octagon radius R along direction az from (x0,z0) — a camera leaning over the fence */
function atFence(out, x0, z0, az, y, R = 4.95) {
  const dx = Math.cos(az), dz = Math.sin(az);
  let lo = 0, hi = 20;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (octNorm(x0 + dx * m, z0 + dz * m) < R) lo = m; else hi = m; }
  return out.set(x0 + dx * hi, y, z0 + dz * hi);
}
const INSIDE_OK = new Set(['rig', 'top', 'crowd']);
const angWrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (w) => { let s = 0; for (const k in w) s += w[k]; let r = Math.random() * s; for (const k in w) { r -= w[k]; if (r <= 0) return k; } return Object.keys(w)[0]; };

export class Director {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'auto';
    this.shot = null; this.since = 0; this.hold = 4; this.side = 1; this.lastType = '';
    this.pos = V(); this.tgt = V(); this.fov = 35;
    this.dPos = V(); this.dTgt = V(); this.dFov = 35;
    this.snap = true; this.time = 0; this.schedKey = '';
    this.aspect = 16 / 9;
    this.sepH = 1.5;   // held max separation (decays slowly) so range fighting / blitzes don't pump the zoom
  }
  setMode(m) { this.mode = m; this.snap = true; this.shot = null; this.schedKey = ''; }
  reset() { this.shot = null; this.snap = true; this.since = 0; this.schedKey = ''; }

  cut(type, p = {}) {
    if (this.shot && this.shot.type === type && this.shot.who === p.who && !p.force) return;
    this.shot = { type, t0: this.time, az: rand(-0.4, 0.4), ...p };
    this.lastType = type; this.since = 0; this.hold = p.hold ?? rand(3, 8); this.snap = true;
  }

  /** broadcast events from the viewer */
  event(type, d = {}) {
    if (this.mode !== 'auto' || !this.ctx || (this.ctx.mode !== 'fight' && this.ctx.mode !== 'replay')) return;
    const s = this.since;
    if (type === 'big' && s > 1.2) this.cut('tight', { who: d.actor, hold: rand(2.2, 3.2), lean: 1 });
    else if (type === 'knockdown') this.cut('push', { who: d.actor, hold: 3.6, force: true });
    else if (type === 'takedown' && s > 0.8) this.cut(Math.random() < 0.6 ? 'top' : 'mid2', { hold: rand(4, 6) });
    else if (type === 'stoppage') this.cut('push', { who: d.loser, hold: 2.8, force: true, next: { type: 'tight', who: d.winner, hold: 4 } });
    else if (type === 'clinch' && s > 2.5) this.cut('low', { hold: rand(3, 5) });
    else if (type === 'spectacular' && s > 0.5 && this.shot?.type !== 'push') this.cut('pushmid', { who: d.actor, hold: d.tech === 'backflip' ? 2.0 : 2.6, force: true, next: { type: Math.random() < 0.5 ? 'range' : 'wide', hold: rand(3, 5) } });
    else if (type === 'gpos' && s > 1.4) this.cut(d.gpos === 'mount' || d.gpos === 'back' ? 'groundlow' : Math.random() < 0.5 ? 'top' : 'mid2', { hold: rand(3.5, 5.5), force: true });
  }

  // ---------- geometry of the action ----------
  frame(ctx) {
    const A = ctx.a, B = ctx.b;
    const mid = V().set((A.x + B.x) / 2, 0, (A.z + B.z) / 2);
    let ax = B.x - A.x, az = B.z - A.z; const sep = Math.hypot(ax, az) || 0.001;
    if (sep < 0.05) { ax = 0; az = 1; } else { ax /= sep; az /= sep; }
    const ground = ctx.ground;
    const ty = ground ? 0.45 : 1.2;
    const sepW = ground ? sep : Math.max(sep, this.sepH);
    return { A, B, mid, ax, az, px: -az, pz: ax, sep, sepW, ty, ground };
  }
  /** fov (deg) needed to frame half-width w at distance d */
  fovFor(w, d) { const h = 2 * Math.atan(w / d); const v = 2 * Math.atan(Math.tan(h / 2) / this.aspect); return THREE.MathUtils.radToDeg(v); }

  sideAz(F, preferAz) {
    // the perpendicular to the fighters' axis, on the side nearest preferAz (keeps the 180° line)
    const a1 = Math.atan2(F.pz, F.px), a2 = a1 + Math.PI;
    return Math.abs(angWrap(a1 - preferAz)) < Math.abs(angWrap(a2 - preferAz)) ? a1 : angWrap(a2);
  }

  computeShot(ctx, sh) {
    const F = this.frame(ctx), P = this.dPos, T = this.dTgt, t = this.time, st = t - sh.t0;
    const camAz = Math.atan2(this.pos.z, this.pos.x);
    const who = sh.who === 1 ? F.B : F.A, other = sh.who === 1 ? F.A : F.B;
    let fov = 35;
    switch (sh.type) {
      case 'wide': {
        const az = Math.PI + THREE.MathUtils.clamp(angWrap(this.sideAz(F, Math.PI) - Math.PI), -0.45, 0.45) + sh.az * 0.3;
        P.set(Math.cos(az) * 12.5 + F.mid.x * 0.4, 6.2, Math.sin(az) * 12.5 + F.mid.z * 0.4);
        T.set(F.mid.x, F.ground ? 0.3 : 0.8, F.mid.z);
        fov = THREE.MathUtils.clamp(this.fovFor(F.sepW / 2 + 3.2, P.distanceTo(T)), 22, 42);
        break;
      }
      case 'mid2': {
        const az = this.sideAz(F, sh.pref ?? camAz) + sh.az * 0.5;
        atFence(P, F.mid.x, F.mid.z, az, F.ground ? 3.0 : 2.6, 5.0);
        T.set(F.mid.x, F.ty + 0.05, F.mid.z);
        fov = THREE.MathUtils.clamp(this.fovFor(F.sepW / 2 + (F.sepW > 1.6 ? 1.5 : 1.0), P.distanceTo(T)), 16, 40);
        break;
      }
      case 'tight': case 'push': case 'intro': {
        // in front of the fighter, a little to the side, long lens
        const fy = who.yaw + (sh.lean ? 0.75 : 0.55) * this.side;
        atFence(P, who.x, who.z, Math.atan2(Math.cos(fy), Math.sin(fy)), sh.type === 'intro' ? 2.4 : 2.55, 4.95);
        const hy = who.headY ?? 1.6;
        T.set(who.x, Math.max(0.35, hy - (sh.type === 'intro' ? 0.45 : 0.3)), who.z);
        const dd = P.distanceTo(T);
        if (sh.type === 'push') fov = this.fovFor(THREE.MathUtils.lerp(1.6, 0.85, Math.min(1, st / 3)), dd);
        else if (sh.type === 'intro') fov = this.fovFor(1.25, dd);
        else fov = this.fovFor(1.45, dd);
        break;
      }
      case 'low': {
        const az = this.sideAz(F, sh.pref ?? camAz) + sh.az;
        P.set(Math.cos(az) * 7.4, 0.8, Math.sin(az) * 7.4);
        T.set(F.mid.x, F.ground ? 0.45 : 1.2, F.mid.z);
        fov = THREE.MathUtils.clamp(this.fovFor(F.sepW / 2 + 1.2, P.distanceTo(T)), 16, 40);
        break;
      }
      case 'ots': {
        // over the shoulder of `who`, looking at `other`
        const dx = other.x - who.x, dz = other.z - who.z, l = Math.hypot(dx, dz) || 1;
        const ux = dx / l, uz = dz / l, rx = -uz * this.side, rz = ux * this.side;
        atFence(P, who.x + rx * 0.7, who.z + rz * 0.7, Math.atan2(-uz, -ux), 2.65, 4.95);
        T.set(other.x, (other.headY ?? 1.6) - 0.35, other.z);
        fov = this.fovFor(1.6, P.distanceTo(T));
        break;
      }
      case 'range': {   // side-on from the fence top: the full exchange with lead room for blitzes in and out
        const az = this.sideAz(F, sh.pref ?? camAz) + sh.az * 0.4;
        atFence(P, F.mid.x, F.mid.z, az, 3.0, 5.0);
        T.set(F.mid.x, 1.0, F.mid.z);
        fov = THREE.MathUtils.clamp(this.fovFor(F.sepW / 2 + 2.0, P.distanceTo(T)), 22, 46);
        break;
      }
      case 'pushmid': { // a quick push-in on a spectacular move: starts wide enough for the airtime, ends on the pair
        const az = this.sideAz(F, sh.pref ?? camAz) + sh.az * 0.3;
        atFence(P, F.mid.x, F.mid.z, az, 2.7, 4.95);
        const k = Math.min(1, st / 1.1), e = k * k * (3 - 2 * k);
        T.set(F.mid.x, THREE.MathUtils.lerp(1.3, 1.15, e), F.mid.z);
        fov = THREE.MathUtils.clamp(this.fovFor(THREE.MathUtils.lerp(F.sepW / 2 + 2.0, F.sep / 2 + 0.85, e), P.distanceTo(T)), 14, 46);
        break;
      }
      case 'groundlow': { // low lens at the fence on the bottom fighter's head side: mount / back control
        const top = ctx.top === 1 ? F.B : ctx.top === 0 ? F.A : null, bot = top === F.A ? F.B : top === F.B ? F.A : null;
        let hx = F.mid.x, hz = F.mid.z;
        if (bot) { hx = bot.x - Math.sin(bot.yaw) * 0.55; hz = bot.z - Math.cos(bot.yaw) * 0.55; }
        const az = this.sideAz(F, sh.pref ?? camAz) + (sh.az || 0) * 0.5 + (this.side > 0 ? 0.45 : -0.45);
        atFence(P, (hx + F.mid.x) / 2, (hz + F.mid.z) / 2, az, 1.05, 5.55);
        T.set((hx + F.mid.x) / 2, 0.42, (hz + F.mid.z) / 2);
        fov = THREE.MathUtils.clamp(this.fovFor(1.35, P.distanceTo(T)), 14, 36);
        break;
      }
      case 'top': {
        P.set(F.mid.x - 2.4, 8.6, F.mid.z + 0.35);
        T.set(F.mid.x, 0.2, F.mid.z);
        fov = 32;
        break;
      }
      case 'handheld': {
        const az = this.sideAz(F, sh.pref ?? camAz) + sh.az * 0.8;
        const n1 = Math.sin(t * 0.9) * 0.06 + Math.sin(t * 2.3) * 0.025, n2 = Math.sin(t * 1.3 + 2) * 0.05 + Math.sin(t * 3.1) * 0.02;
        atFence(P, F.mid.x, F.mid.z, az, 2.45 + n2, 4.95); P.x += n1; P.z -= n1;
        T.set(F.mid.x + n2 * 2, F.ty + n1, F.mid.z);
        fov = THREE.MathUtils.clamp(this.fovFor(F.sepW / 2 + 1.3, P.distanceTo(T)), 22, 44);
        break;
      }
      case 'orbit': {
        const az = (sh.az0 ?? 0) + st * 0.22;
        P.set(F.mid.x + Math.cos(az) * 6.4, F.ground ? 2.8 : 2.45, F.mid.z + Math.sin(az) * 6.4);
        safeCam(P);
        T.set(F.mid.x, F.ty, F.mid.z);
        fov = THREE.MathUtils.clamp(this.fovFor(F.sep / 2 + 1.0, P.distanceTo(T)), 18, 40);
        break;
      }
      case 'faceoff': {
        const az = this.sideAz(F, Math.PI);
        atFence(P, F.mid.x, F.mid.z, az, 2.4, 4.95);
        T.set(F.mid.x, 1.55, F.mid.z);
        fov = this.fovFor(1.35 + F.sep * 0.5, P.distanceTo(T));
        break;
      }
      case 'crane': {
        const az = (sh.az0 ?? Math.PI) + t * 0.045;
        P.set(Math.cos(az) * 15, 6.8 + Math.sin(t * 0.13) * 0.8, Math.sin(az) * 15);
        T.set(0, 0.6, 0);
        fov = 38;
        break;
      }
      case 'crowd': {
        const az = (sh.az0 ?? 0) + st * 0.07;
        P.set(Math.cos(az + Math.PI) * 3.2, 3.4, Math.sin(az + Math.PI) * 3.2);
        T.set(Math.cos(az) * 22, 2.2, Math.sin(az) * 22);
        fov = 42;
        break;
      }
      case 'rig': {   // from the centre of the canvas, looking up into the light box
        const az = (sh.az0 ?? 2.3) + st * 0.05;
        P.set(Math.cos(az) * 1.0, 1.25, Math.sin(az) * 1.0);
        T.set(-Math.cos(az) * 2.2, 8.2, -Math.sin(az) * 2.2);
        fov = 78;
        break;
      }
      case 'tunnel': {
        P.set(Math.cos(Math.PI / 4) * 6.2 - 1.6, 1.9, Math.sin(Math.PI / 4) * 6.2 + 1.6);
        T.set(Math.cos(Math.PI / 4) * 11, 0, Math.sin(Math.PI / 4) * 11);
        fov = 40;
        break;
      }
      case 'trio': { // result: ref between the fighters, front-on from the hard-cam side
        P.set(-4.95, 2.45, 0.0); T.set(0.2, 1.3, 0); fov = this.fovFor(1.9, 5.2); break;
      }
      default: P.set(-12, 6, 0); T.set(0, 1, 0); fov = 35;
    }
    this.dFov = fov;
  }

  chooseNext(ctx) {
    const ground = ctx.ground, replay = ctx.mode === 'replay';
    if (this.shot?.next) { const n = this.shot.next; this.cut(n.type, n); return; }
    let w;
    if (replay) w = { tight: 3, low: 3, orbit: 3, ots: 2, top: ground ? 2 : 0 };
    else if (ground) {
      const g = ctx.gpos;
      w = g === 'back' ? { top: 3, groundlow: 3, mid2: 1.5, low: 1 }
        : g === 'mount' ? { groundlow: 3, mid2: 2, top: 2, low: 1 }
          : g === 'side' ? { top: 3, mid2: 2.2, groundlow: 1.5, wide: 1 }
            : g === 'guard' || g === 'half' ? { mid2: 3, top: 2, low: 1.5, groundlow: 1, handheld: 1 }
              : { top: 3.5, mid2: 2.5, low: 1.5, wide: 1.5, handheld: 1 };
    } else if (this.sepH > 1.6) w = { wide: 2.6, range: 3.2, mid2: 2.6, low: 0.8, ots: 0.5, handheld: 1, tight: 0.3 };   // range fighting: keep both in
    else w = { wide: 2.2, mid2: 3, tight: 1.4, low: 1.2, ots: 1.2, handheld: 1 };
    delete w[this.lastType];
    const type = pick(w);
    if (Math.random() < 0.2) this.side = -this.side;
    const who = (ctx.lastActor ?? (Math.random() < 0.5 ? 0 : 1));
    this.cut(type, { who: type === 'ots' ? 1 - who : who, hold: replay ? rand(2.2, 3.6) : rand(3, 8), az0: rand(0, 6.28) });
  }

  /** scripted shot by phase time (stateless: screenshot-safe) */
  scheduled(ctx) {
    const t = ctx.t;
    let k;
    switch (ctx.mode) {
      case 'preview': {
        const cyc = [['crane', 9, { az0: Math.PI * 1.1 }], ['intro', 5, { who: 0 }], ['crowd', 6, { az0: 0.6 }], ['intro', 5, { who: 1 }], ['rig', 6, { az0: 2.4 }], ['wide', 6, {}]];
        const total = cyc.reduce((s, c) => s + c[1], 0); let u = t % total, i = 0;
        while (u >= cyc[i][1]) { u -= cyc[i][1]; i++; }
        k = [cyc[i][0], cyc[i][2], `p${i}:${Math.floor(t / total)}`];
        break;
      }
      case 'walkout': {
        if (t < 2.5) k = ['tunnel', {}, 'w0'];
        else if (t < 9.5) k = ['intro', { who: 0 }, 'w1'];
        else if (t < 11.5) k = ['tunnel', {}, 'w2'];
        else if (t < 19) k = ['intro', { who: 1 }, 'w3'];
        else if (t < 22.5) k = ['wide', {}, 'w4'];
        else if (t < 27) k = ['faceoff', {}, 'w5'];
        else k = ['mid2', { pref: Math.PI }, 'w6'];
        break;
      }
      case 'break':
        // bell.js timeline: 0-2.5 the bell, 2.5-8 back to the corners, 8-15.5 the stool, 15.5-20 out to the marks
        if (t < 2.6) k = ['wide', {}, 'b0'];
        else if (t < 5.4) k = ['intro', { who: 0 }, 'b1'];
        else if (t < 8.3) k = ['intro', { who: 1 }, 'b2'];
        else if (t < 15.5) k = ['crane', { az0: Math.PI * 0.9 }, 'b3'];
        else k = ['wide', {}, 'b4'];
        break;
      case 'result': {
        const ra = ctx.raiseAt ?? (ctx.decision ? 14 : 6);
        if (ctx.decision) {
          // final bell: stop + acknowledge (wide), back to the corners (crane), centre + the reading (trio), the raise (push)
          if (t < 5.2) k = ['wide', {}, 'r0']; else if (t < 10.2) k = ['crane', { az0: Math.PI * 1.2 }, 'r1'];
          else if (t < ra + 0.2) k = ['trio', {}, 'r2']; else if (t < ra + 5) k = ['push', { who: ctx.winner ?? 0 }, 'r3'];
          else k = ['crane', { az0: Math.PI * 1.2 }, 'r4'];
        } else {
          // early finish: the loser comes round (wide), both to the centre + the raise (trio), the winner (push), celebrate (crane)
          if (t < 5.0) k = ['wide', {}, 'r0']; else if (t < ra + 3) k = ['trio', {}, 'r1'];
          else if (t < 20) k = ['push', { who: ctx.winner ?? 0 }, 'r2']; else k = ['crane', { az0: Math.PI * 1.2 }, 'r3'];
        }
        break;
      }
    }
    return k;
  }

  update(dt, ctx) {
    this.ctx = ctx; this.time += dt; this.since += dt;
    if (ctx.a && ctx.b) {
      const sep = Math.hypot(ctx.b.x - ctx.a.x, ctx.b.z - ctx.a.z);
      this.sepH = sep > this.sepH ? sep : this.sepH + (sep - this.sepH) * (1 - Math.exp(-dt / 2.2));
    }
    if (ctx.aspect) this.aspect = ctx.aspect;
    const live = ctx.mode === 'fight' || ctx.mode === 'replay' || (ctx.mode === 'break' && ctx.replay);
    if (this.mode !== 'auto' && (live || ctx.mode === 'break' || ctx.mode === 'result' || ctx.mode === 'preview' || ctx.mode === 'walkout')) {
      const m = this.mode;
      const want = m === 'wide' ? ['wide', {}] : m === 'top' ? ['top', {}] : ['tight', { who: m === 'blue' ? 1 : 0 }];
      if (!this.shot || this.shot.type !== want[0] || this.shot.who !== want[1].who) this.cut(want[0], { ...want[1], hold: 1e9, force: true });
    } else if (!live) {
      const k = this.scheduled(ctx);
      if (k && k[2] !== this.schedKey) { this.schedKey = k[2]; this.shot = { type: k[0], t0: this.time - 0, az: 0, ...k[1] }; this.snap = true; }
    } else {
      if (this.schedKey) { this.schedKey = ''; this.shot = null; }
      if (!this.shot) this.cut(ctx.ground ? 'top' : 'wide', { hold: rand(3, 5) });
      else if (this.since > this.hold) this.chooseNext(ctx);
    }
    this.computeShot(ctx, this.shot);
    if (this.snap) { this.pos.copy(this.dPos); this.tgt.copy(this.dTgt); this.fov = this.dFov; this.snap = false; }
    else {
      const kp = 1 - Math.exp(-dt * (this.shot.type === 'handheld' ? 6 : 3.2));
      const kt = 1 - Math.exp(-dt * 5.0), kf = 1 - Math.exp(-dt * 3.0);
      this.pos.lerp(this.dPos, kp); this.tgt.lerp(this.dTgt, kt); this.fov += (this.dFov - this.fov) * kf;
      if (!INSIDE_OK.has(this.shot.type)) safeCam(this.pos);
    }
    const c = this.camera;
    c.position.copy(this.pos);
    if (c.fov !== this.fov) { c.fov = this.fov; c.updateProjectionMatrix(); }
    c.lookAt(this.tgt);
    return this.shot;
  }
}
