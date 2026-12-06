// ROBO ARENA render: particle effects. Sparks (streaks), smoke + fire (instanced billboards),
// shrapnel (small bits that bounce and stay), impact flashes with pooled lights. Visual-only randomness.
import * as THREE from 'three';
import { softSprite, prng } from './tex.js';

const G = -9.81;

// ---------------------------------------------------------------- sparks: streaked line segments
function createSparks(scene, N) {
  const pos = new Float32Array(N * 6), col = new Float32Array(N * 6);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const lines = new THREE.LineSegments(geo, mat); lines.frustumCulled = false; lines.renderOrder = 10; scene.add(lines);
  const P = Array.from({ length: N }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, heat: 1 }));
  let head = 0;
  function emit(x, y, z, vx, vy, vz, life, heat = 1) {
    const p = P[head]; head = (head + 1) % N;
    Object.assign(p, { x, y, z, vx, vy, vz, life, max: life, heat });
  }
  function update(dt) {
    let n = 0;
    for (const p of P) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy += G * dt; p.vx *= 1 - 1.2 * dt; p.vz *= 1 - 1.2 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.005 && p.vy < 0 && p.y > -0.5) { p.y = 0.005; p.vy *= -0.32; p.vx *= 0.7; p.vz *= 0.7; }
      const k = Math.max(0, p.life / p.max), h = k * p.heat;
      const sl = 0.012 + 0.0025 * Math.min(4, Math.hypot(p.vx, p.vy, p.vz));
      const o = n * 6;
      pos[o] = p.x; pos[o + 1] = p.y; pos[o + 2] = p.z;
      pos[o + 3] = p.x - p.vx * sl; pos[o + 4] = p.y - p.vy * sl; pos[o + 5] = p.z - p.vz * sl;
      // white-hot -> yellow -> orange -> deep red
      const r = 3.2 * Math.min(1, h * 2.5 + 0.25), g = 2.6 * Math.max(0, Math.min(1, h * 1.8 - 0.1)), b = 1.8 * Math.max(0, h - 0.6);
      col[o] = r; col[o + 1] = g; col[o + 2] = b; col[o + 3] = r * 0.25; col[o + 4] = g * 0.12; col[o + 5] = b * 0.05;
      n++;
    }
    geo.setDrawRange(0, n * 2);
    geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
  }
  function clear() { for (const p of P) p.life = 0; geo.setDrawRange(0, 0); }
  return { emit, update, clear, lines };
}

// ---------------------------------------------------------------- billboards (smoke / fire), instanced
const bbVS = /* glsl */`
attribute vec3 iPos; attribute vec4 iData; // size, alpha, rot, shade
varying vec2 vUv; varying float vA; varying float vShade;
void main(){
  vUv = uv; vA = iData.y; vShade = iData.w;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float c = cos(iData.z), s = sin(iData.z);
  vec2 p = vec2(c * position.x - s * position.y, s * position.x + c * position.y) * iData.x;
  mv.xy += p;
  gl_Position = projectionMatrix * mv;
}`;
const smokeFS = /* glsl */`uniform sampler2D map; uniform vec3 uCol; varying vec2 vUv; varying float vA; varying float vShade;
void main(){ vec4 t = texture2D(map, vUv); float a = t.a * vA; if (a < 0.003) discard; gl_FragColor = vec4(uCol * vShade, a); }`;
const fireFS = /* glsl */`uniform sampler2D map; varying vec2 vUv; varying float vA; varying float vShade;
void main(){ vec4 t = texture2D(map, vUv); float a = t.a * vA; if (a < 0.003) discard;
  vec3 c = mix(vec3(0.9, 0.16, 0.01), vec3(1.0, 0.62, 0.18), vShade * vShade); gl_FragColor = vec4(c * a * 1.25, a); }`;

function createBillboards(scene, N, kind) {
  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index; geo.setAttribute('position', base.attributes.position); geo.setAttribute('uv', base.attributes.uv);
  const iPos = new Float32Array(N * 3), iData = new Float32Array(N * 4);
  geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('iData', new THREE.InstancedBufferAttribute(iData, 4).setUsage(THREE.DynamicDrawUsage));
  geo.instanceCount = 0;
  const fire = kind === 'fire';
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: softSprite(fire ? 'fire' : 'smoke') }, uCol: { value: new THREE.Color(0.55, 0.56, 0.58) } },
    vertexShader: bbVS, fragmentShader: fire ? fireFS : smokeFS, transparent: true, depthWrite: false,
    blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = fire ? 9 : 8; scene.add(mesh);
  const P = Array.from({ length: N }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s0: 0.2, s1: 1, a: 1, rot: 0, vr: 0, shade: 1 }));
  let head = 0;
  function emit(x, y, z, vx, vy, vz, life, s0, s1, a, shade, rot = 0, vr = 0) {
    const p = P[head]; head = (head + 1) % N;
    Object.assign(p, { x, y, z, vx, vy, vz, life, max: life, s0, s1, a, shade, rot, vr });
  }
  // sort-free: smoke is soft enough; fire is additive
  function update(dt, wind = 0) {
    let n = 0;
    for (const p of P) {
      if (p.life <= 0) continue;
      p.life -= dt;
      const drag = fire ? 2.2 : 0.9;
      p.vx = (p.vx + wind * dt) * (1 - drag * dt); p.vz *= 1 - drag * dt; p.vy = p.vy * (1 - drag * 0.5 * dt) + (fire ? 2.5 : 0.35) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt;
      const u = 1 - p.life / p.max;
      iPos[n * 3] = p.x; iPos[n * 3 + 1] = p.y; iPos[n * 3 + 2] = p.z;
      iData[n * 4] = p.s0 + (p.s1 - p.s0) * Math.sqrt(u);
      iData[n * 4 + 1] = p.a * (fire ? (1 - u) * (1 - u) : Math.min(1, u * 6) * (1 - u));
      iData[n * 4 + 2] = p.rot;
      iData[n * 4 + 3] = fire ? Math.max(0, 1 - u * 1.8) : p.shade;
      n++;
    }
    geo.instanceCount = n;
    geo.attributes.iPos.needsUpdate = true; geo.attributes.iData.needsUpdate = true;
  }
  function clear() { for (const p of P) p.life = 0; geo.instanceCount = 0; }
  return { emit, update, clear, mesh };
}

// ---------------------------------------------------------------- shrapnel: little bits that bounce and stay
function createShrapnel(scene, N, kit) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(geo, kit.darkSteel.clone(), N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.count = 0; mesh.frustumCulled = false;
  scene.add(mesh);
  const P = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), v = new THREE.Vector3();
  function emit(x, y, z, vx, vy, vz, size) {
    const p = P.length < N ? {} : P.shift();
    Object.assign(p, { x, y, z, vx, vy, vz, rx: Math.random() * 6, ry: Math.random() * 6, rz: 0, wx: (Math.random() - 0.5) * 30, wy: (Math.random() - 0.5) * 30, sx: size * (0.6 + Math.random()), sy: size * 0.25, sz: size * (0.4 + Math.random() * 0.8), rest: false });
    P.push(p);
  }
  function update(dt) {
    let i = 0;
    for (const p of P) {
      if (!p.rest) {
        p.vy += G * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rx += p.wx * dt; p.ry += p.wy * dt;
        if (p.y < p.sy / 2) { p.y = p.sy / 2; p.vy *= -0.3; p.vx *= 0.55; p.vz *= 0.55; p.wx *= 0.5; p.wy *= 0.5; if (Math.abs(p.vy) < 0.3 && Math.hypot(p.vx, p.vz) < 0.15) { p.rest = true; p.rx = 0; p.rz = 0; } }
        if (Math.abs(p.x) > 7.9) { p.x = Math.sign(p.x) * 7.9; p.vx *= -0.4; }
        if (Math.abs(p.z) > 7.9) { p.z = Math.sign(p.z) * 7.9; p.vz *= -0.4; }
      }
      m.compose(v.set(p.x, p.y, p.z), q.setFromEuler(e.set(p.rx, p.ry, p.rz)), s.set(p.sx, p.sy, p.sz));
      mesh.setMatrixAt(i++, m);
    }
    mesh.count = i; mesh.instanceMatrix.needsUpdate = true;
  }
  function clear() { P.length = 0; mesh.count = 0; }
  return { emit, update, clear, mesh };
}

// ---------------------------------------------------------------- the FX hub
export function createRoboFX(scene, kit, Q) {
  const low = Q.tier === 'low';
  const sparks = createSparks(scene, low ? 1500 : 4000);
  const smoke = createBillboards(scene, low ? 300 : 900, 'smoke');
  const fire = createBillboards(scene, low ? 250 : 700, 'fire');
  const shrap = createShrapnel(scene, low ? 120 : 360, kit);
  // impact flash sprites + pooled point lights
  const flashMat = new THREE.SpriteMaterial({ map: softSprite('glow'), color: new THREE.Color(4, 3.2, 2.2), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  const flashes = Array.from({ length: 6 }, () => { const s = new THREE.Sprite(flashMat.clone()); s.visible = false; s.renderOrder = 11; scene.add(s); return { s, life: 0, max: 0.12, size: 1 }; });
  const lights = Array.from({ length: low ? 1 : 3 }, () => { const l = new THREE.PointLight(0xffb060, 0, 6, 1.6); scene.add(l); return { l, life: 0, max: 0.15, k: 0 }; });
  const fireLight = new THREE.PointLight(0xff6a1a, 0, 7, 1.5); scene.add(fireLight);
  let fi = 0, li = 0;
  const R = prng(1234);
  const rnd = () => R();

  function flash(x, y, z, size = 1, k = 30) {
    const f = flashes[fi]; fi = (fi + 1) % flashes.length;
    f.s.position.set(x, y, z); f.life = f.max = 0.1 + size * 0.04; f.size = size; f.s.visible = true;
    const L = lights[li]; li = (li + 1) % lights.length;
    L.l.position.set(x, y + 0.3, z); L.life = L.max = 0.16; L.k = k;
  }
  /** spark burst from a contact: dir = rough outward direction */
  function sparkBurst(x, y, z, n, speed = 7, dir = null, spread = 1, heat = 1) {
    for (let i = 0; i < n; i++) {
      let vx = (rnd() - 0.5) * 2, vy = rnd() * 1.2 + 0.2, vz = (rnd() - 0.5) * 2;
      if (dir) { vx = dir[0] + vx * spread; vy = dir[1] + vy * spread * 0.6; vz = dir[2] + vz * spread; }
      const l = Math.hypot(vx, vy, vz) || 1, sp = speed * (0.35 + rnd() * 0.9);
      sparks.emit(x, y, z, vx / l * sp, vy / l * sp, vz / l * sp, 0.25 + rnd() * 0.65, heat * (0.7 + rnd() * 0.3));
    }
  }
  function puff(x, y, z, n, size = 0.6, shade = 0.6, up = 0.6, life = 2.5) {
    for (let i = 0; i < n; i++) smoke.emit(x + (rnd() - 0.5) * 0.3, y + rnd() * 0.15, z + (rnd() - 0.5) * 0.3, (rnd() - 0.5) * 1.2, up * (0.4 + rnd()), (rnd() - 0.5) * 1.2, life * (0.6 + rnd() * 0.6), size * 0.4, size * (1.4 + rnd()), 0.55, shade * (0.8 + rnd() * 0.4), rnd() * 6, (rnd() - 0.5));
  }
  function debrisBits(x, y, z, n, speed = 3) {
    for (let i = 0; i < n; i++) { const a = rnd() * Math.PI * 2, sp = speed * (0.3 + rnd()); shrap.emit(x, y + 0.1, z, Math.cos(a) * sp, 1.5 + rnd() * speed, Math.sin(a) * sp, 0.02 + rnd() * 0.04); }
  }

  /** match events -> effects */
  function onEvent(e, ctx) {
    const p = e.pos;
    switch (e.type) {
      case 'hit': {
        if (!p) break;
        const dmg = e.dmg || 0, big = !!e.big;
        if (e.cut && !big) {   // saw / grinding DOT: a fan of sparks
          sparkBurst(p[0], p[1], p[2], low ? 12 : 26, 5, null, 1.2);
          if (e.weapon === 'flamer') puff(p[0], p[1], p[2], 2, 0.4, 0.3, 0.8);
          break;
        }
        const n = Math.min(low ? 120 : 320, 20 + dmg * (big ? 6 : 3));
        sparkBurst(p[0], p[1], p[2], n, big ? 11 : 7, null, 1);
        flash(p[0], p[1], p[2], big ? 1.5 : 0.7, big ? 60 : 22);
        if (big) { debrisBits(p[0], p[1], p[2], 6, 3.5); puff(p[0], p[1], p[2], 4, 0.6, 0.55, 0.8, 2); }
        else if (dmg > 12) debrisBits(p[0], p[1], p[2], 2, 2.5);
        break;
      }
      case 'sever': {
        if (!p) break;
        sparkBurst(p[0], p[1], p[2], low ? 120 : 300, 12, null, 1);
        flash(p[0], p[1], p[2], 1.8, 80);
        debrisBits(p[0], p[1], p[2], 12, 4);
        puff(p[0], p[1], p[2], 8, 0.8, 0.5, 0.9, 3);
        break;
      }
      case 'flip': if (p) { puff(p[0], 0.05, p[2], 6, 0.7, 0.75, 0.3, 1.6); sparkBurst(p[0], 0.05, p[2], 30, 4); } break;
      case 'pit': case 'out': { const a = ctx.robotPos(e.robot); if (a) { puff(a.x, 0.1, a.z, 10, 1.0, 0.6, 1.2, 3); sparkBurst(a.x, 0.05, a.z, 60, 6); } break; }
      case 'hazard': {
        const h = ctx.hazard(e.id); if (!h) break;
        const [x, , z] = h.h.pos || [0, 0, 0];
        if (e.kind === 'forge' && e.state === 'active') ctx.later(0.12, () => { puff(x, 0.05, z, 14, 1.2, 0.7, 0.4, 2.5); sparkBurst(x, 0.05, z, 140, 9); flash(x, 0.3, z, 3, 80); ctx.shake(0.6); });
        if (e.kind === 'pit' && e.state === 'open') { puff(x, 0.05, z, 10, 1.0, 0.6, 0.6, 3); }
        if (e.kind === 'vent' && e.state === 'active') puff(x, 0.2, z, 6, 0.9, 0.35, 1.6, 2);
        break;
      }
      case 'ko': case 'eliminated': { const a = ctx.robotPos(e.robot); if (a) puff(a.x, a.y + 0.2, a.z, 8, 0.8, 0.25, 0.9, 4); break; }
      default: break;
    }
  }

  /**
   * continuous emitters each frame: robot smoke/fire by level, flamethrowers, hazard flames/saws
   * src: { robots:[{ pos, smoke(0..3), fire, flame:{pos,dir}|null }], hazards }
   */
  let fireK = 0;
  function continuous(dt, src) {
    fireK = 0; let fx = 0, fy = 0, fz = 0;
    for (const r of src.robots) {
      const { pos } = r;
      if (r.smoke > 0 && rnd() < dt * (6 + r.smoke * 10)) {
        const shade = r.smoke >= 3 ? 0.12 : r.smoke === 2 ? 0.35 : 0.8;
        smoke.emit(pos.x + (rnd() - 0.5) * 0.2, pos.y + 0.15, pos.z + (rnd() - 0.5) * 0.2, (rnd() - 0.5) * 0.3, 0.8 + rnd() * 0.5, (rnd() - 0.5) * 0.3, 2.5 + rnd() * 2, 0.15, 0.6 + r.smoke * 0.45, r.smoke >= 3 ? 0.8 : 0.5, shade, rnd() * 6, (rnd() - 0.5) * 0.8);
      }
      if (r.fire) {
        const pos = r.fpos || r.pos;
        const nF = Math.round((low ? 70 : 170) * dt + rnd());
        for (let k = 0; k < nF; k++) fire.emit(pos.x + (rnd() - 0.5) * 0.3, pos.y + rnd() * 0.08, pos.z + (rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.4, 0.9 + rnd() * 1.3, (rnd() - 0.5) * 0.4, 0.4 + rnd() * 0.4, 0.22 + rnd() * 0.12, 0.5 + rnd() * 0.3, 0.6, 1, rnd() * 6, (rnd() - 0.5) * 2);
        if (rnd() < dt * 3) sparks.emit(pos.x, pos.y + 0.2, pos.z, (rnd() - 0.5), 2 + rnd() * 2, (rnd() - 0.5), 1.2, 0.6);
        fireK += 1; fx += pos.x; fy += pos.y; fz += pos.z;
        if (rnd() < dt * 12) smoke.emit(pos.x, pos.y + 0.3, pos.z, 0, 1.2, 0, 3, 0.3, 1.4, 0.7, 0.1, rnd() * 6, 0.3);
      }
      if (r.flame) {
        const { p, d } = r.flame;
        for (let k = 0; k < (low ? 2 : 5); k++) {
          const sp = 4 + rnd() * 2.5;
          fire.emit(p.x, p.y, p.z, d.x * sp + (rnd() - 0.5) * 0.6, d.y * sp + (rnd() - 0.2) * 0.5, d.z * sp + (rnd() - 0.5) * 0.6, 0.3 + rnd() * 0.2, 0.08, 0.6, 1, 1);
        }
        fireK += 1; fx += p.x + d.x * 0.8; fy += p.y; fz += p.z + d.z * 0.8;
      }
    }
    for (const h of src.hazards) {
      if (h.kind === 'vent' && h.on > 0) {
        const [x, , z] = h.h.pos; const w = h.h.dims[0];
        for (let k = 0; k < (low ? 2 : 5); k++) fire.emit(x + (rnd() - 0.5) * w * 0.7, 0.05, z + (rnd() - 0.5) * w * 0.7, (rnd() - 0.5) * 0.5, 3 + rnd() * 3, (rnd() - 0.5) * 0.5, 0.5 + rnd() * 0.4, 0.4, 1.0, 0.8 * h.on, 1);
        if (rnd() < dt * 8) sparks.emit(x + (rnd() - 0.5) * w * 0.5, 0.5, z + (rnd() - 0.5) * w * 0.5, (rnd() - 0.5) * 2, 4 + rnd() * 4, (rnd() - 0.5) * 2, 1.5, 0.7);
      }
      if (h.kind === 'floorsaw' && h.up > 0.5 && rnd() < dt * 14) {
        const [x, , z] = h.h.pos; const along = (h.h.params?.axis || 'z') === 'x'; const L = along ? h.h.dims[0] : h.h.dims[2];
        const o = (rnd() - 0.5) * L;
        sparkBurst(x + (along ? o : 0), 0.02, z + (along ? 0 : o), 4, 4, [along ? 1 : 0, 0.6, along ? 0 : 1], 0.6);
      }
    }
    if (fireK) { fireLight.position.set(fx / fireK, fy / fireK + 0.5, fz / fireK); fireLight.intensity = 9 + rnd() * 6; }
    else fireLight.intensity = 0;
  }

  function update(dt, camera) {
    sparks.update(dt); smoke.update(dt, 0.08); fire.update(dt); shrap.update(dt);
    for (const f of flashes) {
      if (f.life <= 0) { f.s.visible = false; continue; }
      f.life -= dt; const k = Math.max(0, f.life / f.max);
      f.s.scale.setScalar(f.size * (0.6 + (1 - k) * 0.8)); f.s.material.opacity = k;
    }
    for (const L of lights) { if (L.life > 0) { L.life -= dt; L.l.intensity = L.k * Math.max(0, L.life / L.max); } else L.l.intensity = 0; }
    void camera;
  }
  function clear() { sparks.clear(); smoke.clear(); fire.clear(); shrap.clear(); for (const f of flashes) { f.life = 0; f.s.visible = false; } for (const L of lights) { L.life = 0; L.l.intensity = 0; } }
  return { onEvent, continuous, update, clear, sparkBurst, puff, flash };
}
