// AI SPORTS — crowd: ~2.8k instanced low-poly spectators animated entirely in the vertex shader
// (bob, stand-and-cheer, arm pumps driven by one excitement uniform), lit by the cage spill,
// plus phone flashes and screens as additive points.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOWL, VIP, AP, TUNNEL_THETA, GATE_THETAS, DESK_THETA } from './arena.js';

function personGeometry() {
  const parts = [];
  const add = (g, part, x, y, z) => { g.translate(x, y, z); const n = g.attributes.position.count; g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1)); parts.push(g.index ? g.toNonIndexed() : g); };
  const torso = new THREE.CylinderGeometry(0.2, 0.15, 0.52, 6, 1, true); torso.scale(1, 1, 0.62);
  add(torso, 0, 0, 0.4, 0);                                            // torso (shirt), shoulders wider than waist
  const head = new THREE.SphereGeometry(0.095, 7, 5); head.scale(0.92, 1.12, 1);
  add(head, 1, 0, 0.83, 0.02);                                         // head (skin)
  add(new THREE.BoxGeometry(0.34, 0.13, 0.42), 2, 0, 0.07, 0.16);
  const shoulders = new THREE.SphereGeometry(0.2, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2); shoulders.scale(1, 0.35, 0.62);
  add(shoulders, 0, 0, 0.66, 0);                                       // closes the open torso top      // thighs (pants)
  add(new THREE.BoxGeometry(0.3, 0.44, 0.12), 2, 0, -0.2, 0.36);       // shins
  add(new THREE.CylinderGeometry(0.05, 0.04, 0.5, 4, 1, true), 3, 0.235, 0.42, 0.05);   // left arm
  add(new THREE.CylinderGeometry(0.05, 0.04, 0.5, 4, 1, true), 4, -0.235, 0.42, 0.05);  // right arm
  // hair cap on some heads is done in shader via colour; keep geometry tiny
  for (const p of parts) { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'aPart'].includes(k)) p.deleteAttribute(k); }
  return mergeGeometries(parts);
}

const SHIRTS = ['#0e0f13', '#15171d', '#1b1f2a', '#24272e', '#0d0e12', '#121212', '#2e1014', '#6e1020', '#0f2a66', '#1d4fd0', '#b9bec6', '#5b5f68', '#22324a', '#3a1748', '#b30f26', '#c99a2e', '#0c3b2e', '#101010', '#191b20', '#30343c'];
const SKINS = ['#f1c7a8', '#d9a582', '#b77b55', '#8d5a3b', '#5e3a26', '#3f2618'];

function rng(seed) { let a = seed; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export function createCrowd(scene, opts = {}) {
  const R = rng(1337);
  const seats = [];
  const pushSeat = (x, y, z, tier) => seats.push({ x, y, z, yaw: Math.atan2(-x, -z), tier });
  // bowl rows
  for (const [tier, B] of [['lower', BOWL.lower], ['upper', BOWL.upper]]) {
    for (let i = 0; i < B.rows; i++) {
      const r = B.r0 + i * B.dr + 0.12, y = B.y0 + i * B.dy;
      const spacing = tier === 'lower' ? 0.6 : 0.78;
      const n = Math.floor(2 * Math.PI * r / spacing);
      for (let j = 0; j < n; j++) {
        const th = (j + (i % 2) * 0.5) / n * Math.PI * 2;      // x = r cos θ, z = r sin θ
        if (B.gap && angDiff(th, TUNNEL_THETA) < B.gap + 0.03) continue;
        if (j % 26 < 2) continue;                               // aisles
        const fill = tier === 'lower' ? 0.93 : 0.62;
        if (R() > fill) continue;
        pushSeat(r * Math.cos(th), y, r * Math.sin(th), tier);
      }
    }
  }
  // cageside VIP rows along the octagon faces
  for (let k = 0; k < 8; k++) {
    const th = k * Math.PI / 4, nx = Math.cos(th), nz = Math.sin(th), tx = -nz, tz = nx;
    if (angDiff(th, DESK_THETA) < 0.1) continue;
    for (const ap of VIP.rows) {
      const half = ap * Math.tan(Math.PI / 8) - 0.45;
      for (let s = -half; s <= half; s += 0.62) {
        if (GATE_THETAS.some(g => angDiff(g, th) < 0.1) && Math.abs(s) < 1.6) continue;
        if (angDiff(th, Math.PI) < 0.1 && Math.abs(s) < 1.0 && ap < 8) continue;   // hard camera position
        if (R() > 0.9) continue;
        pushSeat(nx * ap + tx * s, VIP.seatY, nz * ap + tz * s, 'vip');
      }
    }
  }
  const count = seats.length;
  const geo = personGeometry();
  const iSeed = new Float32Array(count), iSkin = new Float32Array(count * 3), iStand = new Float32Array(count);
  const mesh = new THREE.InstancedMesh(geo, null, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  seats.forEach((st, i) => {
    const sc = 0.92 + R() * 0.16;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), st.yaw + (R() - 0.5) * 0.35);
    p.set(st.x, st.y, st.z); s.set(sc, sc * (0.95 + R() * 0.1), sc);
    mesh.setMatrixAt(i, m.compose(p, q, s));
    c.set(SHIRTS[Math.floor(R() * SHIRTS.length)]).multiplyScalar(0.7 + R() * 0.45);
    if (st.tier === 'vip') c.multiplyScalar(0.8);
    mesh.setColorAt(i, c);
    c.set(SKINS[Math.floor(R() * SKINS.length)]); iSkin.set([c.r, c.g, c.b], i * 3);
    iSeed[i] = R();
    iStand[i] = st.tier === 'vip' ? 0.25 + R() * 0.5 : 0.15 + R() * 0.75;
  });
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(iSeed, 1));
  geo.setAttribute('aSkin', new THREE.InstancedBufferAttribute(iSkin, 3));
  geo.setAttribute('aStand', new THREE.InstancedBufferAttribute(iStand, 1));

  const uniforms = {
    uTime: { value: 0 }, uExc: { value: 0.3 }, uHouse: { value: 1 }, uPyro: { value: 0 },
    uFogColor: { value: new THREE.Color(0x05070c) }, uFogDensity: { value: 0.012 },
    uFocus: { value: new THREE.Vector4(0, 0, 0, 0) },   // xz = a point of interest (walkout), w = strength: the nearby crowd leans in and stands
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute float aPart; attribute float aSeed; attribute vec3 aSkin; attribute float aStand;
      uniform float uTime; uniform float uExc; uniform vec4 uFocus;
      varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying float vPart;
      mat3 rotX(float a){ float c=cos(a), s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
      void main(){
        vec3 p = position; vec3 n = normal;
        float ph = aSeed * 62.83;
        // stand up when the excitement passes this person's threshold (with slow drift)
        vec3 org = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec2 fd = uFocus.xz - org.xz; float fdl = max(length(fd), 0.01);
        float foc = uFocus.w * (1.0 - smoothstep(2.5, 10.0, fdl));
        float drive = uExc + 0.08 * sin(uTime * 0.37 + ph) + foc * 0.75;
        float stand = smoothstep(aStand, aStand + 0.12, drive);
        float isShin = step(1.5, aPart) * step(aPart, 2.5) * step(p.y, -0.01);
        float lift = stand * 0.42 * (1.0 - isShin);
        if (isShin > 0.5) { p.y += stand * 0.2; }
        float bounce = stand * abs(sin(uTime * (5.0 + 3.0 * aSeed) + ph)) * 0.07 * uExc;
        float idle = sin(uTime * (0.8 + aSeed) + ph) * 0.012;
        p.y += lift + bounce;
        p.x += idle;
        // arms: rotate about the shoulder around local X (raise forward/up)
        if (aPart > 2.5) {
          float side = aPart < 3.5 ? 1.0 : -1.0;
          float pump = 0.65 + 0.35 * sin(uTime * (6.0 + 2.0 * aSeed) + ph + side);
          float raise = clamp((uExc + foc * 0.5) * 1.7 - aSeed * 0.9 - 0.15 + 0.6 * stand, 0.0, 1.0) * pump;
          // some people clap instead (arms forward)
          float clap = step(0.72, fract(aSeed * 7.31));
          float ang = mix(-raise * 2.9, -1.2 - 0.25 * sin(uTime * 9.0 + ph), clap * step(0.15, uExc));
          vec3 sh = vec3(side * 0.235, 0.67 + lift + bounce, 0.05);
          mat3 R = rotX(ang);
          p = sh + R * (p - sh);
          n = R * n;
        }
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        wp.xz += (fd / fdl) * foc * 0.24 * clamp(p.y / 0.9, 0.0, 1.0);   // lean toward the walkout
        vW = wp.xyz;
        vN = normalize(mat3(modelMatrix * instanceMatrix) * n);
        vPart = aPart;
        vec3 shirt = instanceColor;
        vec3 pants = mix(vec3(0.03,0.035,0.05), shirt, 0.15);
        vCol = aPart < 0.5 ? shirt : aPart < 1.5 ? aSkin : aPart < 2.5 ? pants : shirt;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform float uHouse; uniform float uPyro; uniform vec3 uFogColor; uniform float uFogDensity;
      varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying float vPart;
      void main(){
        vec3 n = normalize(vN);
        vec3 toCage = vec3(0.0, 3.5, 0.0) - vW; float d = length(toCage); toCage /= d;
        float spill = max(dot(n, toCage), 0.0) * 1.05 / (d * d * 0.06 + 4.0);
        float top = 0.5 + 0.5 * n.y;
        vec3 light = vec3(1.0, 0.95, 0.88) * spill * (0.35 + 0.65 * uHouse)
                   + vec3(0.025, 0.033, 0.055) * top
                   + vec3(1.0, 0.6, 0.25) * uPyro * top * 0.8;
        // colour wash from the LED boards (red one side, blue the other)
        light += mix(vec3(0.05,0.01,0.015), vec3(0.01,0.02,0.06), smoothstep(-20.0, 20.0, vW.z + vW.x)) * (0.6 + 0.4 * top);
        vec3 col = vCol * light;
        // a faint rim so heads separate from the dark
        float rim = pow(1.0 - abs(n.y), 3.0) * 0.04;
        col += rim * vec3(0.3, 0.4, 0.7);
        float fog = 1.0 - exp(-uFogDensity * uFogDensity * dot(vW - cameraPosition, vW - cameraPosition));
        gl_FragColor = vec4(mix(col, uFogColor, clamp(fog, 0.0, 1.0)), 1.0);
      }`,
  });
  mesh.material = mat;
  mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  scene.add(mesh);

  // ---- phone flashes + phone screens (points)
  // most are spread over the bowl; the rest sit along the walkout aisle (phones out for the entrances)
  const NB = 260, nearAisle = seats.filter(st => { const d = st.x * Math.cos(TUNNEL_THETA) + st.z * Math.sin(TUNNEL_THETA), s = -st.x * Math.sin(TUNNEL_THETA) + st.z * Math.cos(TUNNEL_THETA); return d > 6.5 && d < 17 && Math.abs(s) < 5.5; });
  const NF = NB + (nearAisle.length ? 110 : 0);
  const fPos = new Float32Array(NF * 3), fSeed = new Float32Array(NF), fKind = new Float32Array(NF);
  for (let i = 0; i < NF; i++) {
    let st = seats[Math.floor(R() * count)];
    if (i >= NB) st = nearAisle[Math.floor(R() * nearAisle.length)];
    else while (st.tier === 'vip') st = seats[Math.floor(R() * count)];
    fPos.set([st.x * 0.995, st.y + 1.05 + R() * 0.25, st.z * 0.995], i * 3);
    fSeed[i] = R(); fKind[i] = R() < 0.55 ? 1 : 0;   // 1 = flash, 0 = steady screen glow
  }
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
  fGeo.setAttribute('aSeed', new THREE.BufferAttribute(fSeed, 1));
  fGeo.setAttribute('aKind', new THREE.BufferAttribute(fKind, 1));
  const fMat = new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime, uExc: uniforms.uExc, uScale: { value: 600 }, uFocus: uniforms.uFocus },
    vertexShader: /* glsl */`
      attribute float aSeed; attribute float aKind; uniform float uTime; uniform float uExc; uniform float uScale; uniform vec4 uFocus;
      varying float vI; varying float vKind;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float foc = uFocus.w * (1.0 - smoothstep(3.0, 11.0, length(uFocus.xz - position.xz)));
        float period = mix(mix(9.0, 2.5, uExc) + aSeed * 7.0, 0.7 + aSeed * 1.6, foc);
        float lt = mod(uTime + aSeed * 97.0, period);
        float flash = aKind * (lt < 0.09 ? 1.0 - lt / 0.09 : 0.0);
        float screen = (1.0 - aKind) * (0.25 + 0.15 * sin(uTime * 0.5 + aSeed * 40.0)) * step(0.45, uExc + aSeed * 0.5);
        vI = max(flash * 2.4, screen) * smoothstep(6.0, 13.0, -mv.z);
        vKind = aKind;
        gl_PointSize = (aKind > 0.5 ? 0.3 : 0.1) * uScale / -mv.z * step(0.001, vI);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying float vI; varying float vKind;
      void main(){
        vec2 c = gl_PointCoord - 0.5; float r = length(c);
        float a = (vKind > 0.5 ? exp(-r * r * 40.0) + 0.25 * exp(-r * r * 8.0) : 1.0) * smoothstep(0.5, 0.2, r);
        vec3 col = vKind > 0.5 ? vec3(1.0, 0.97, 0.92) : vec3(0.5, 0.75, 1.0);
        gl_FragColor = vec4(col * a * vI, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const flashes = new THREE.Points(fGeo, fMat); flashes.frustumCulled = false; scene.add(flashes);

  let exc = 0.3, excTarget = 0.3;
  return {
    mesh, flashes, count,
    setExcitement(v) { excTarget = Math.max(0, Math.min(1, v)); },
    setHouse(v) { uniforms.uHouse.value = v; },
    setPyro(v) { uniforms.uPyro.value = v; },
    /** the walkout focus: the crowd near (x,z) leans in, stands and the phones come out. k = 0 turns it off. */
    setFocus(x, z, k) { uniforms.uFocus.value.set(x, 0, z, Math.max(0, Math.min(1, k))); },
    setFog(color, density) { uniforms.uFogColor.value.copy(color); uniforms.uFogDensity.value = density; },
    setPixelScale(h) { fMat.uniforms.uScale.value = h; },
    update(t, dt) {
      exc += (excTarget - exc) * Math.min(1, dt * (excTarget > exc ? 6 : 1.2));
      uniforms.uTime.value = t; uniforms.uExc.value = exc;
    },
    dispose() { scene.remove(mesh, flashes); geo.dispose(); mat.dispose(); fGeo.dispose(); fMat.dispose(); },
  };
}
