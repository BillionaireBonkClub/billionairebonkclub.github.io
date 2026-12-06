// AI SPORTS — VFX: impact sparks + white flash, coolant spray, cold-spark fountains, confetti,
// camera shake and post kicks (chromatic flash). CPU-simulated pooled particles, one draw call per pool.
import * as THREE from 'three';

class Pool {
  constructor(scene, max, additive) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.rot = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max); this.size0 = new Float32Array(max); this.shrink = new Float32Array(max); this.spin = new Float32Array(max); this.flutter = new Float32Array(max);
    this.base = new Float32Array(max * 3);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 800 } },
      vertexShader: /* glsl */`
        attribute vec3 color; attribute float aSize; attribute float aAlpha; attribute float aRot; uniform float uScale;
        varying vec3 vC; varying float vA; varying float vR;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vC=color; vA=aAlpha; vR=aRot;
          gl_PointSize = aSize * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: additive ? /* glsl */`
        varying vec3 vC; varying float vA; varying float vR;
        void main(){ vec2 c=gl_PointCoord-0.5; float r2=dot(c,c); float a=(exp(-r2*22.0)+0.35*exp(-r2*7.0))*smoothstep(0.25,0.12,r2); gl_FragColor=vec4(vC*a*vA,1.0); }`
        : /* glsl */`
        varying vec3 vC; varying float vA; varying float vR;
        void main(){ vec2 c=gl_PointCoord-0.5; float s=sin(vR), co=cos(vR); vec2 q=vec2(co*c.x-s*c.y, s*c.x+co*c.y);
          if(abs(q.x)>0.42 || abs(q.y)>0.2*(0.3+0.7*abs(cos(vR*1.7)))) discard; gl_FragColor=vec4(vC*vA,1.0); }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
  }
  emit(p, v, color, size, life, grav = -9.8, drag = 0.5, opts = {}) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos.set(p, i * 3); this.vel.set(v, i * 3); this.base.set(color, i * 3); this.col.set(color, i * 3);
    this.size0[i] = this.size[i] = size; this.life[i] = 0; this.maxLife[i] = life; this.grav[i] = grav; this.drag[i] = drag;
    this.shrink[i] = opts.shrink ?? 1; this.spin[i] = opts.spin ?? 0; this.rot[i] = opts.rot ?? 0; this.flutter[i] = opts.flutter ?? 0; this.alpha[i] = 1;
  }
  update(dt, t) {
    let n = this.n;
    for (let i = 0; i < n; i++) {
      this.life[i] += dt;
      if (this.life[i] >= this.maxLife[i]) {   // swap-remove
        n--; this.copy(n, i); i--; continue;
      }
      const k = i * 3, u = this.life[i] / this.maxLife[i];
      const dr = Math.exp(-this.drag[i] * dt);
      this.vel[k] *= dr; this.vel[k + 2] *= dr; this.vel[k + 1] = this.vel[k + 1] * dr + this.grav[i] * dt;
      if (this.flutter[i]) { this.vel[k] += Math.sin(t * 3 + i) * this.flutter[i] * dt; this.vel[k + 2] += Math.cos(t * 2.3 + i) * this.flutter[i] * dt; }
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < 0.01 && Math.abs(this.pos[k]) < 5.6 && Math.abs(this.pos[k + 2]) < 5.6) { this.pos[k + 1] = 0.01; this.vel[k + 1] *= -0.3; this.vel[k] *= 0.6; this.vel[k + 2] *= 0.6; }
      this.rot[i] += this.spin[i] * dt;
      this.size[i] = this.size0[i] * (1 - this.shrink[i] * u * 0.8);
      const fade = u < 0.1 ? 1 : 1 - (u - 0.1) / 0.9;
      this.alpha[i] = fade;
      // hot sparks cool from white to orange to red
      if (this.shrink[i] >= 1) { const cool = Math.min(1, u * 1.6); this.col[k] = this.base[k]; this.col[k + 1] = this.base[k + 1] * (1 - 0.6 * cool); this.col[k + 2] = this.base[k + 2] * (1 - 0.9 * cool); }
    }
    this.n = n;
    this.geo.setDrawRange(0, n);
    for (const a of ['position', 'color', 'aSize', 'aAlpha', 'aRot']) this.geo.attributes[a].needsUpdate = true;
  }
  copy(from, to) {
    if (from === to) return;
    for (const arr of [this.pos, this.vel, this.base, this.col]) { arr[to * 3] = arr[from * 3]; arr[to * 3 + 1] = arr[from * 3 + 1]; arr[to * 3 + 2] = arr[from * 3 + 2]; }
    for (const arr of [this.size, this.alpha, this.rot, this.life, this.maxLife, this.grav, this.drag, this.size0, this.shrink, this.spin, this.flutter]) arr[to] = arr[from];
  }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }
  dispose() { this.geo.dispose(); this.mat.dispose(); this.points.parent?.remove(this.points); }
}

const rnd = (a, b) => a + Math.random() * (b - a);
function randDir(out, dir, spread) {
  // dir (unit-ish) + random cone
  out[0] = dir[0] + rnd(-spread, spread); out[1] = dir[1] + rnd(-spread, spread); out[2] = dir[2] + rnd(-spread, spread);
  const l = Math.hypot(out[0], out[1], out[2]) || 1; out[0] /= l; out[1] /= l; out[2] /= l; return out;
}

export function createFX(scene) {
  const glow = new Pool(scene, 4000, true);
  const conf = new Pool(scene, 1500, false);
  const fountains = [];
  const post = { chroma: 0, flash: 0 };
  let shakeAmp = 0, shakeT = 0;
  const v = [0, 0, 0];
  const api = {
    post,
    /** an impact: p = THREE.Vector3 contact point, dir = direction of the blow (Vector3), power 0..1, big */
    impact(p, dir, power = 0.5, big = false, outcome = 'landed') {
      const P = [p.x, p.y, p.z], D = [dir.x, dir.y + 0.25, dir.z];
      const landed = outcome === 'landed';
      const n = Math.round((landed ? 18 : 8) + power * (big ? 70 : 30));
      for (let i = 0; i < n; i++) {
        randDir(v, D, 0.9); const s = rnd(2.5, big ? 11 : 7);
        glow.emit(P, [v[0] * s, v[1] * s, v[2] * s], [3.2, 2.3, 1.2], rnd(0.025, 0.05), rnd(0.18, big ? 0.7 : 0.45), -9.8, 1.2);
      }
      // white flash
      const fs = landed ? (big ? 0.45 : 0.26) : 0.2;
      glow.emit(P, [0, 0, 0], landed ? [2.4, 2.3, 2.2] : [1.0, 1.3, 2.0], fs, big ? 0.12 : 0.07, 0, 0, { shrink: 0.2 });
      if (big) {
        glow.emit(P, [0, 0, 0], [0.35, 0.28, 0.2], 0.9, 0.18, 0, 0, { shrink: 0.5 });
        api.coolant(p, dir, 1);
        api.shake(0.11);
      } else if (landed && power > 0.4) api.shake(0.035 * power);
    },
    coolant(p, dir, k = 1) {
      const P = [p.x, p.y, p.z], D = [dir.x, dir.y + 0.4, dir.z];
      for (let i = 0; i < 60 * k; i++) {
        randDir(v, D, 1.1); const s = rnd(1, 4.5);
        glow.emit(P, [v[0] * s, v[1] * s, v[2] * s], [0.55, 0.85, 1.4], rnd(0.018, 0.035), rnd(0.5, 1.1), -7, 0.9, { shrink: 0.3 });
      }
    },
    knockdown() { post.chroma = 1; post.flash = 0.22; api.shake(0.2); },
    flash(a = 0.25) { post.flash = Math.max(post.flash, a); },
    shake(a) { shakeAmp = Math.min(0.35, Math.max(shakeAmp, a)); },
    /** cold-spark fountain at p for dur seconds */
    fountain(p, dur = 2.5, height = 1, color = null) { fountains.push({ p: [p.x, p.y, p.z], until: dur, t: 0, h: height, c: color }); },
    /** a pyro flame column at p (walkouts): short-lived big orange puffs shooting up */
    flame(p, dur = 0.8, height = 1) { fountains.push({ p: [p.x, p.y, p.z], until: dur, t: 0, h: height, flame: true }); },
    confetti(center = new THREE.Vector3(0, 7, 0), n = 900, radius = 5) {
      const cols = [[1, 0.82, 0.2], [0.95, 0.95, 0.98], [0.78, 0.06, 0.15], [0.12, 0.36, 0.85], [1, 0.6, 0.1]];
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * radius;
        const c = cols[i % cols.length];
        conf.emit([center.x + Math.cos(a) * r, center.y + rnd(-0.5, 2.5), center.z + Math.sin(a) * r], [rnd(-0.4, 0.4), rnd(-0.6, 0), rnd(-0.4, 0.4)], [c[0] * 1.2, c[1] * 1.2, c[2] * 1.2], rnd(0.05, 0.08), rnd(5, 8), -0.9, 2.2, { shrink: 0, spin: rnd(-8, 8), rot: rnd(0, 6), flutter: 2.5 });
      }
    },
    getShake(t, out) {
      const a = shakeAmp;
      out.set(Math.sin(t * 61.0) * a * 0.6 + Math.sin(t * 37.3) * a * 0.4, Math.sin(t * 53.7 + 1) * a * 0.5, Math.sin(t * 45.1 + 2) * a * 0.4);
      return out;
    },
    update(dt, t) {
      dt = Math.min(dt, 0.05);
      for (let i = fountains.length - 1; i >= 0; i--) {
        const f = fountains[i]; f.t += dt;
        if (f.t > f.until) { fountains.splice(i, 1); continue; }
        if (f.flame) {
          const n = Math.round(260 * dt);
          for (let j = 0; j < n; j++) {
            const s = rnd(7, 11) * f.h, k = Math.random();
            glow.emit([f.p[0] + rnd(-0.15, 0.15), f.p[1], f.p[2] + rnd(-0.15, 0.15)], [rnd(-0.5, 0.5), s, rnd(-0.5, 0.5)], k < 0.3 ? [3.2, 2.6, 1.6] : [3.0, 1.1 + k * 0.5, 0.25], rnd(0.16, 0.34), rnd(0.35, 0.6), 2.0, 2.2, { shrink: 0.6 });
          }
          continue;
        }
        const n = Math.round(320 * dt), col = f.c || [3.0, 2.2, 1.1];
        for (let j = 0; j < n; j++) {
          const s = rnd(5.5, 8.5) * f.h, w = Math.random() < 0.35;
          glow.emit([f.p[0] + rnd(-0.05, 0.05), f.p[1], f.p[2] + rnd(-0.05, 0.05)], [rnd(-0.8, 0.8), s, rnd(-0.8, 0.8)], w ? [3.0, 2.4, 1.6] : col, rnd(0.03, 0.05), rnd(0.8, 1.4), -9.8, 0.35);
        }
      }
      glow.update(dt, t); conf.update(dt, t);
      shakeAmp *= Math.exp(-dt * 7);
      post.chroma *= Math.exp(-dt * 3.0); post.flash *= Math.exp(-dt * 9.0);
      if (post.chroma < 0.002) post.chroma = 0; if (post.flash < 0.002) post.flash = 0;
    },
    setPixelScale(h) { glow.mat.uniforms.uScale.value = h; conf.mat.uniforms.uScale.value = h; },
    clear() { glow.clear(); conf.clear(); fountains.length = 0; shakeAmp = 0; post.chroma = post.flash = 0; },
    dispose() { glow.dispose(); conf.dispose(); },
  };
  return api;
}
