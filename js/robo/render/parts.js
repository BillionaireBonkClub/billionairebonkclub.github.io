// ROBO ARENA render: procedural part dressing. Every part kind/type becomes a detailed, bolted,
// worn assembly sized to the physics description. Robot-local axes: +x forward, +y up, +z right.
// Each builder returns { root, spin?, spinAxis?, blur?, act?: { node, axis, range:[a0,a1] }, wheel?, flame? }.
import * as THREE from 'three';
import { Bag, boxGeo, cylGeo, extrudeProfile, extrudeShape, insetPoly, mat4, loftGeo, hullSection } from './geo.js';
import { styleFor, hullKeys, sideOutline, raceNumber } from './styles.js';
import { decalTexture, emblemTexture, treadTexture, prng } from './tex.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- spinner motion-blur material
const blurVS = /* glsl */`varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const blurFS = /* glsl */`
uniform float uSpeed, uR, uTeeth, uMode, uTime; uniform vec3 uCol; varying vec3 vP;
void main(){
  float a = atan(vP.z, vP.x);
  float r = length(vP.xz) / uR;
  float streak = 0.55 + 0.45 * sin(a * 3.0 + uTime * 7.0 + r * 9.0);
  float alpha;
  if (uMode < 0.5) {            // flat disc/bar: dense near the rim where teeth sweep, ghost hub
    float rim = smoothstep(0.6, 0.93, r) * (1.0 - smoothstep(0.96, 1.0, r));
    float body = smoothstep(1.0, 0.25, r) * 0.12;
    alpha = (rim * (0.32 + 0.22 * streak) + body) * uSpeed;
  } else {                      // drum/shell: bands along the axis where tooth rows sweep
    float band = 0.5 + 0.5 * cos(vP.y * uTeeth);
    alpha = (0.18 + 0.3 * band * streak) * uSpeed;
  }
  vec3 c = uCol * (0.75 + 0.5 * streak);
  gl_FragColor = vec4(c, alpha * 0.85);
}`;
export function blurMaterial(radius, mode = 0, teeth = 12) {
  return new THREE.ShaderMaterial({
    uniforms: { uSpeed: { value: 0 }, uR: { value: radius }, uTeeth: { value: teeth }, uMode: { value: mode }, uTime: { value: 0 }, uCol: { value: new THREE.Color(0.42, 0.44, 0.47) } },
    vertexShader: blurVS, fragmentShader: blurFS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

// ---------------------------------------------------------------- helpers
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
function sz(p, d) { const s = p.size || []; return [num(s[0], d[0]), num(s[1], d[1]), num(s[2], d[2])]; }
function seeded(p) { let h = 7; for (const c of String(p.pid) + (p.robotId || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return prng(h); }

/** bolted armour plate (w along x, d along z) lying on y=0 facing +y */
function plate(b, slot, w, d, t, x, y, z, rx = 0, ry = 0, rz = 0, bolts = true, boltSlot = 'steel') {
  const m = mat4(x, y, z, rx, ry, rz);
  b.add(slot, boxGeo(w, t, d), m);
  if (bolts) {
    const r = Math.min(0.014, Math.min(w, d) * 0.06), ins = r * 2.4;
    const nx = Math.max(2, Math.round(w / 0.12)), nz = Math.max(2, Math.round(d / 0.12));
    const tmp = new Bag(b.mats);
    tmp.boltRow(boltSlot, [-w / 2 + ins, t / 2, -d / 2 + ins], [w / 2 - ins, t / 2, -d / 2 + ins], nx, r, 'y', 1, false);
    tmp.boltRow(boltSlot, [-w / 2 + ins, t / 2, d / 2 - ins], [w / 2 - ins, t / 2, d / 2 - ins], nx, r, 'y', 1, false);
    if (d > 0.18) {
      tmp.boltRow(boltSlot, [-w / 2 + ins, t / 2, -d / 2 + ins * 3], [-w / 2 + ins, t / 2, d / 2 - ins * 3], Math.max(1, nz - 2), r, 'y', 1, false);
      tmp.boltRow(boltSlot, [w / 2 - ins, t / 2, -d / 2 + ins * 3], [w / 2 - ins, t / 2, d / 2 - ins * 3], Math.max(1, nz - 2), r, 'y', 1, false);
    }
    for (const [s, geos] of tmp.parts) for (const g of geos) b.add(s, g, m);
  }
}

/** side profile of a chassis (x,y), centred on the body origin */
function chassisProfile(type, L, H) {
  const l = L / 2, h = H / 2;
  switch (type) {
    case 'wedge': return [[-l, -h], [l, -h], [l, -h + H * 0.1], [l - L * 0.62, h], [-l, h]];
    case 'invertible': case 'drum': return [[-l, -h * 0.75], [-l + L * 0.08, -h], [l - L * 0.06, -h], [l, -h * 0.6], [l, h * 0.6], [l - L * 0.06, h], [-l + L * 0.08, h], [-l, h * 0.75]];
    case 'tall': return [[-l, -h], [l, -h], [l, h * 0.25], [l - L * 0.25, h], [-l + L * 0.08, h], [-l, h * 0.7]];
    case 'low': case 'flat': return [[-l, -h], [l - L * 0.05, -h], [l, -h * 0.2], [l - L * 0.12, h], [-l + L * 0.05, h], [-l, h * 0.3]];
    case 'round': case 'dome': return [[-l, -h], [l, -h], [l, h * 0.3], [l * 0.7, h], [-l * 0.7, h], [-l, h * 0.3]];
    case 'tank': return [[-l, -h * 0.6], [-l + L * 0.1, -h], [l - L * 0.1, -h], [l, -h * 0.6], [l - L * 0.04, h], [-l + L * 0.04, h]];
    default: return [[-l, -h], [l, -h], [l, h * 0.55], [l - L * 0.1, h], [-l + L * 0.06, h], [-l, h * 0.6]];
  }
}

// ---------------------------------------------------------------- chassis
function buildChassis(p, M, robot) {
  const [L, H, W] = sz(p, [1.0, 0.3, 0.75]);
  const R = seeded(p), type = p.type || p.shape || 'box';
  const b = new Bag(M);
  const prof = chassisProfile(type, L, H);
  const bev = Math.min(0.02, H * 0.08);
  // main hull (dark frame) + painted body panels
  const FW = p.frameW ? Math.min(W * 0.92, p.frameW) : W * 0.92, HW = FW / 2;
  b.add('dark', extrudeProfile(prof, FW, bev));
  // side armour panels (paint), slightly proud of the frame, riveted perimeter
  const sideP = insetPoly(prof, Math.min(0.03, H * 0.12));
  const sideShape = new THREE.Shape(sideP.map(q => new THREE.Vector2(q[0], q[1])));
  for (const s of [-1, 1]) {
    const g = extrudeShape(sideShape, 0.014);
    b.add('paint', g, mat4(0, 0, s * (HW + 0.007)));
    // rivets along the side panel outline
    const n = sideP.length;
    for (let i = 0; i < n; i++) {
      const a = sideP[i], c = sideP[(i + 1) % n], len = Math.hypot(c[0] - a[0], c[1] - a[1]), k = Math.max(2, Math.round(len / 0.07));
      const ins = insetPoly([a, c, [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2 - 0.0001]], 0);
      void ins;
      for (let j = 0; j < k; j++) {
        const f = (j + 0.5) / k, px = a[0] + (c[0] - a[0]) * f, py = a[1] + (c[1] - a[1]) * f;
        const cx = px * 0.94, cy = py * 0.86;
        b.bolt('steel', cx, cy, s * (HW + 0.014), 0.009, 'z', s, false);
      }
    }
  }
  // top armour: a plate on each upward-facing profile edge
  for (let i = 0; i < prof.length; i++) {
    const a = prof[i], c = prof[(i + 1) % prof.length];
    const dx = c[0] - a[0], dy = c[1] - a[1], len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;        // outward normal (profile is CCW)
    if (ny < 0.35 || len < 0.08) continue;
    const ang = Math.atan2(dy, dx);
    const mx = (a[0] + c[0]) / 2 + nx * 0.008, my = (a[1] + c[1]) / 2 + ny * 0.008;
    const slot = (i % 2) ? 'paint' : (R() < 0.5 ? 'paint2' : 'paint');
    plate(b, slot, len * 0.94, W * 0.86, 0.014, mx, my, 0, 0, 0, ang + Math.PI, true);
  }
  // front/rear faces: steel bumper plates with hex bolts
  const front = prof.reduce((m, q) => Math.max(m, q[0]), -9), rear = prof.reduce((m, q) => Math.min(m, q[0]), 9);
  b.box('steel', 0.02, H * 0.55, W * 0.8, rear - 0.008, -H * 0.05, 0);
  b.boltRow('chrome', [rear - 0.018, H * 0.12, -W * 0.33], [rear - 0.018, H * 0.12, W * 0.33], 5, 0.012, 'x', -1);
  b.boltRow('chrome', [rear - 0.018, -H * 0.22, -W * 0.33], [rear - 0.018, -H * 0.22, W * 0.33], 5, 0.012, 'x', -1);
  // rear: cooling grille, master switch (red), status lamp, wiring loom
  const gy = H * 0.0, gz = W * 0.18;
  for (let k = 0; k < 6; k++) b.box('black', 0.012, H * 0.3, 0.01, rear - 0.02, gy, -gz + k * 0.025);
  b.cyl('lampRed', 0.022, 0.022, 0.03, 10, rear - 0.02, H * 0.1, W * 0.28, 0, 0, Math.PI / 2);
  b.box('wireR', 0.03, 0.05, 0.02, rear - 0.03, -H * 0.12, W * 0.28);
  const topY = prof.reduce((m, q) => Math.max(m, q[1]), -9);
  // exposed wiring loops over the rear deck
  const wires = ['wireR', 'wireY', 'wireB', 'wireK'];
  for (let k = 0; k < 3; k++) {
    const z0 = (R() - 0.5) * W * 0.6, z1 = z0 + (R() - 0.5) * 0.2;
    b.tube(wires[(k + Math.floor(R() * 4)) % 4], [[rear + 0.02, topY - 0.02, z0], [rear + 0.04 - 0.03, topY + 0.03 + R() * 0.04, (z0 + z1) / 2], [rear + 0.16, topY + 0.01, z1]], 0.007, 14);
  }
  // hatch + beacon + antenna on the top deck
  const deckX = rear + L * 0.22;
  if (type !== 'wedge') {
    b.box('paint2', L * 0.22, 0.01, W * 0.3, deckX + L * 0.1, topY + 0.02, 0);
    b.boltRow('chrome', [deckX, topY + 0.026, -W * 0.13], [deckX + L * 0.2, topY + 0.026, -W * 0.13], 3, 0.009, 'y', 1);
    b.boltRow('chrome', [deckX, topY + 0.026, W * 0.13], [deckX + L * 0.2, topY + 0.026, W * 0.13], 3, 0.009, 'y', 1);
  }
  b.cyl('dark', 0.03, 0.035, 0.03, 12, rear + 0.08, topY + 0.03, -W * 0.3);
  b.cyl('lamp', 0.022, 0.026, 0.04, 12, rear + 0.08, topY + 0.065, -W * 0.3);
  b.cyl('black', 0.004, 0.006, 0.22 + R() * 0.12, 5, rear + 0.05, topY + 0.14, W * 0.32, 0.15, 0, -0.25);
  // underside skid plates (readable when flipped)
  b.box('steel', L * 0.7, 0.012, W * 0.5, 0, -H / 2 - 0.004, 0);
  b.boltRow('steel', [-L * 0.3, -H / 2 - 0.01, -W * 0.22], [L * 0.3, -H / 2 - 0.01, -W * 0.22], 6, 0.01, 'y', -1, false);
  b.boltRow('steel', [-L * 0.3, -H / 2 - 0.01, W * 0.22], [L * 0.3, -H / 2 - 0.01, W * 0.22], 6, 0.01, 'y', -1, false);
  const root = b.build();
  // name decal + number emblem on top (polygon offset so they sit on the plates)
  const topEdge = (() => { let best = null; for (let i = 0; i < prof.length; i++) { const a = prof[i], c = prof[(i + 1) % prof.length]; const len = Math.hypot(c[0] - a[0], c[1] - a[1]); const ny = (c[0] - a[0]) / len; if (ny > 0.6 && (!best || len > best.len)) best = { a, c, len }; } return best; })();
  if (topEdge && robot) {
    const dm = new THREE.MeshStandardMaterial({ map: decalTexture(robot), transparent: true, roughness: 0.7, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
    const dw = Math.min(topEdge.len * 0.85, W * 1.6), dh = Math.min(W * 0.55, dw * 0.5);
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(dw, dh), dm);
    const ang = Math.atan2(topEdge.c[1] - topEdge.a[1], topEdge.c[0] - topEdge.a[0]);
    decal.position.set((topEdge.a[0] + topEdge.c[0]) / 2, (topEdge.a[1] + topEdge.c[1]) / 2 + 0.017, 0);
    decal.rotation.set(-Math.PI / 2, 0, 0); decal.rotateOnWorldAxis(V(0, 0, 1), ang + Math.PI); decal.rotateOnWorldAxis(V(0, 1, 0), Math.PI / 2);
    decal.userData.decal = true; decal.renderOrder = 2;
    root.add(decal);
    // side numbers
    const n = String(robot.number ?? ((robot.idx ?? 0) + 1));
    const em = new THREE.MeshStandardMaterial({ map: emblemTexture(n, robot.colours?.accent || '#fff'), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.PlaneGeometry(H * 0.7, H * 0.7), em);
      e.position.set(rear + L * 0.3, 0, s * (HW + 0.016)); e.rotation.y = s > 0 ? 0 : Math.PI;
      root.add(e);
    }
  }
  return { root, topY, front, rear };
}

// ---------------------------------------------------------------- drive
function buildWheel(p, M) {
  const r = num(p.r, sz(p, [0.2, 0.2, 0.1])[1] / 2), w = num(p.w, num(p.width, sz(p, [0.2, 0.2, 0.1])[2]));
  const spin = new THREE.Group();
  const b = new Bag(M);
  // tyre: cylinder (axis = z) with chunky staggered tread blocks
  b.add('rubber', cylGeo(r * 0.93, r * 0.93, w, 24), mat4(0, 0, 0, Math.PI / 2));
  const nT = Math.max(12, Math.round(r * 2 * Math.PI / 0.045));
  for (let i = 0; i < nT; i++) {
    const a = i / nT * Math.PI * 2, off = (i & 1) ? w * 0.18 : -w * 0.18;
    b.box('rubber', r * 0.12, r * 0.09, w * 0.55, Math.cos(a) * r * 0.955, Math.sin(a) * r * 0.955, off, 0, 0, a + Math.PI / 2);
  }
  // hub: dished steel rim, boss, lug bolts and spoke bars (all one steel material: 2 draw calls per wheel)
  for (const s of [-1, 1]) {
    b.add('steel', cylGeo(r * 0.62, r * 0.66, 0.012, 18), mat4(0, 0, s * (w / 2 + 0.002), Math.PI / 2));
    b.add('steel', cylGeo(r * 0.2, r * 0.24, 0.03, 12), mat4(0, 0, s * (w / 2 + 0.012), Math.PI / 2));
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; b.bolt('steel', Math.cos(a) * r * 0.38, Math.sin(a) * r * 0.38, s * (w / 2 + 0.008), 0.011, 'z', s); }
    for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + 0.4; b.box('steel', r * 0.4, r * 0.07, 0.01, Math.cos(a) * r * 0.36, Math.sin(a) * r * 0.36, s * (w / 2 + 0.01), 0, 0, a); }
  }
  spin.add(b.build());
  const root = new THREE.Group(); root.add(spin);
  // axle stub + motor can (doesn't spin)
  const b2 = new Bag(M);
  const side = p.side ?? Math.sign(p.pos?.[2] || 1);
  b2.add('dark', cylGeo(0.035, 0.035, w * 0.8, 12), mat4(0, 0, -side * w * 0.7, Math.PI / 2));
  b2.add('steel', cylGeo(0.05, 0.05, 0.09, 14), mat4(0, 0, -side * (w * 0.7 + 0.08), Math.PI / 2));
  root.add(b2.build());
  return { root, wheel: { node: spin, r } };
}

function buildTrack(p, M) {
  const [L, H, Wd] = sz(p, [0.9, 0.25, 0.14]);
  const r = H / 2;
  const root = new THREE.Group();
  const b = new Bag(M);
  // track loop: stadium outline extruded
  const sh = new THREE.Shape();
  const l = L / 2 - r;
  sh.moveTo(-l, -r); sh.lineTo(l, -r); sh.absarc(l, 0, r, -Math.PI / 2, Math.PI / 2, false); sh.lineTo(-l, r); sh.absarc(-l, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  const hole = new THREE.Path(); const ri = r * 0.8;
  hole.moveTo(-l, -ri); hole.absarc(-l, 0, ri, Math.PI * 1.5, Math.PI / 2, true); hole.lineTo(l, ri); hole.absarc(l, 0, ri, Math.PI / 2, -Math.PI / 2, true); hole.lineTo(-l, -ri);
  sh.holes.push(hole);
  const tg = extrudeShape(sh, Wd, 0, 16);
  const tt = treadTexture().clone(); tt.needsUpdate = true; tt.repeat.set(1, 1);
  const tm = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, map: tt, roughness: 0.85, metalness: 0.2 });
  const track = new THREE.Mesh(tg, tm); track.castShadow = true; track.receiveShadow = true;
  root.add(track);
  // road wheels + sprockets + side skirt bolts
  for (let i = 0; i < 5; i++) {
    const x = -l + i * (2 * l / 4);
    b.add('steel', cylGeo(r * 0.62, r * 0.62, Wd * 0.7, 14), mat4(x, 0, 0, Math.PI / 2));
    b.add('chrome', cylGeo(r * 0.18, r * 0.18, Wd * 0.8, 8), mat4(x, 0, 0, Math.PI / 2));
  }
  b.box('dark', L * 0.7, r * 0.5, Wd * 0.3, 0, 0, 0);
  root.add(b.build());
  // teeth along the outside (static cleats sell the look; texture scroll sells motion)
  return { root, track: { tex: tt, len: 2 * (2 * l) + 2 * Math.PI * r } };
}

function buildLeg(p, M) {
  const [Lx, H] = sz(p, [0.2, 0.4, 0.1]);
  const side = p.side ?? Math.sign(p.pos?.[2] || 1);
  const root = new THREE.Group();
  const hip = new THREE.Group(); root.add(hip);
  const b = new Bag(M);
  // hip actuator housing
  b.add('dark', cylGeo(0.06, 0.06, 0.08, 14), mat4(0, 0, 0, Math.PI / 2));
  root.add(b.build());
  // femur goes out and up, tibia goes down to the floor
  const fem = new Bag(M);
  fem.box('paint', 0.05, 0.05, H * 0.55, 0, H * 0.12, side * H * 0.25, side * -0.5, 0, 0);
  fem.ram([0, -0.02, side * 0.04], [0, H * 0.22, side * H * 0.42], 0.016, 0.5);
  hip.add(fem.build());
  const knee = new THREE.Group(); knee.position.set(0, H * 0.25, side * H * 0.48); hip.add(knee);
  const tib = new Bag(M);
  tib.box('paint2', 0.045, H * 0.75, 0.045, 0, -H * 0.37, side * 0.05, side * 0.12, 0, 0);
  tib.cyl('chrome', 0.03, 0.03, 0.06, 10, 0, 0, 0, Math.PI / 2);
  tib.cyl('rubber', 0.035, 0.045, 0.04, 10, 0, -H * 0.76, side * 0.1);
  for (let k = 0; k < 3; k++) tib.bolt('steel', 0.024, -H * (0.15 + k * 0.18), side * 0.03, 0.008, 'x', 1, false);
  knee.add(tib.build());
  void Lx;
  return { root, leg: { hip, knee, side, phase: num(p.phase, 0) } };
}

// ---------------------------------------------------------------- armour + extras
function buildArmour(p, M) {
  const [x, y, z] = sz(p, [0.4, 0.02, 0.3]);
  const b = new Bag(M);
  // orient: the thinnest axis is the plate normal
  const t = Math.min(x, y, z);
  if (t === y) plate(b, 'paint', x, z, y, 0, 0, 0);
  else if (t === x) plate(b, 'paint', y, z, x, 0, 0, 0, 0, 0, Math.PI / 2);
  else plate(b, 'paint', x, y, z, 0, 0, 0, Math.PI / 2, 0, 0);
  if (p.type === 'spiked' || p.spikes) {
    const n = Math.max(2, Math.round(Math.max(x, z) / 0.12));
    for (let i = 0; i < n; i++) { const f = (i + 0.5) / n - 0.5; b.add('chrome', cylGeo(0.001, 0.025, 0.08, 6), mat4(t === x ? 0.04 : f * x, t === y ? 0.04 : 0, t === z ? 0.04 : f * z, t === x ? 0 : 0, 0, t === x ? -Math.PI / 2 : 0)); }
  }
  return { root: b.build() };
}

/** side armour with wheel arches cut into the bottom edge (builder x-y outline, thickness along z) */
function buildSidePlate(p, M) {
  const [L, H, T] = p.size;
  const arches = (p.arches || []).slice().sort((a, b) => a.x - b.x);
  const pts = [[-L / 2, -H / 2]];
  for (const a of arches) {
    const R = Math.min(a.r, H / 2 - 0.03 - a.y);
    const dy = -H / 2 - a.y;
    if (R <= Math.abs(dy) + 0.01) continue;
    const dx = Math.sqrt(R * R - dy * dy);
    if (a.x - dx < -L / 2 + 0.02 || a.x + dx > L / 2 - 0.02) continue;
    const t1 = Math.atan2(dy, -dx) + Math.PI * 2, t2 = Math.atan2(dy, dx);
    for (let i = 0; i <= 14; i++) { const t = t1 + (t2 - t1) * i / 14; pts.push([a.x + Math.cos(t) * R, a.y + Math.sin(t) * R]); }
  }
  pts.push([L / 2, -H / 2], [L / 2, H / 2], [-L / 2, H / 2]);
  const b = new Bag(M);
  const sh = new THREE.Shape(pts.map(q => new THREE.Vector2(q[0], q[1])));
  b.add('paint', extrudeShape(sh, T, Math.min(0.004, T * 0.2), 4));
  const out = p.side || 1;   // +z (builder) = outward?
  const nB = Math.max(3, Math.round(L / 0.09));
  b.boltRow('steel', [-L / 2 + 0.03, H / 2 - 0.025, out * T / 2], [L / 2 - 0.03, H / 2 - 0.025, out * T / 2], nB, 0.009, 'z', out, false);
  b.boltRow('steel', [-L / 2 + 0.03, H / 2 - 0.025, -out * T / 2], [L / 2 - 0.03, H / 2 - 0.025, -out * T / 2], nB, 0.009, 'z', -out, false);
  for (const sx of [-1, 1]) b.boltRow('chrome', [sx * (L / 2 - 0.03), H / 2 - 0.06, out * T / 2], [sx * (L / 2 - 0.03), -H / 2 + 0.03, out * T / 2], 3, 0.011, 'z', out);
  // weld bead along the top edge + an access slot
  b.box('dark', L * 0.18, 0.018, 0.004, -L * 0.2, H * 0.1, out * (T / 2 + 0.002));
  return { root: b.build() };
}

function buildGuard(p, M) {   // wheel guard / skirt
  const [x, y, z] = sz(p, [0.3, 0.2, 0.02]);
  const b = new Bag(M);
  b.box('steel', x, y, z);
  b.boltRow('chrome', [-x * 0.4, y * 0.35, z / 2], [x * 0.4, y * 0.35, z / 2], 4, 0.01, 'z', 1);
  b.boltRow('chrome', [-x * 0.4, -y * 0.35, z / 2], [x * 0.4, -y * 0.35, z / 2], 4, 0.01, 'z', 1);
  return { root: b.build() };
}

function buildExtra(p, M) {
  const [x, y, z] = sz(p, [0.1, 0.1, 0.1]);
  const b = new Bag(M);
  const t = p.type || '';
  if (t.includes('spike') || t.includes('ram')) {
    b.box('dark', x * 0.3, y, z, -x * 0.35, 0, 0);
    const n = Math.max(1, Math.round(z / 0.12));
    for (let i = 0; i < n; i++) b.add('chrome', cylGeo(0.002, Math.min(y, 0.04), x * 0.75, 8), mat4(x * 0.15, 0, (i + 0.5) / n * z - z / 2, 0, 0, -Math.PI / 2));
  } else if (t.includes('battery')) {
    b.box('black', x, y, z); b.box('copper', 0.02, 0.02, 0.02, x * 0.3, y / 2 + 0.01, z * 0.3); b.box('copper', 0.02, 0.02, 0.02, x * 0.3, y / 2 + 0.01, -z * 0.3);
  } else if (t.includes('tank') || t.includes('fuel') || t.includes('gas')) {
    b.add('paint2', cylGeo(Math.min(y, z) / 2, Math.min(y, z) / 2, x, 16), mat4(0, 0, 0, 0, 0, Math.PI / 2));
    b.sphere('paint2', Math.min(y, z) / 2, x / 2, 0, 0, 12); b.sphere('paint2', Math.min(y, z) / 2, -x / 2, 0, 0, 12);
    b.cyl('brass', 0.015, 0.015, 0.05, 8, x * 0.3, Math.min(y, z) / 2 + 0.02, 0);
  } else {
    b.box('dark', x, y, z);
    b.boltRow('chrome', [-x * 0.4, y / 2, 0], [x * 0.4, y / 2, 0], 3, 0.008, 'y', 1);
  }
  return { root: b.build() };
}

// ---------------------------------------------------------------- weapons
function spinnerRig(root, axis) {
  const spin = new THREE.Group(); root.add(spin);
  return { spin, spinAxis: axis.clone().normalize() };
}

/** drum: cylinder about local z with tooth rows */
function buildDrum(p, M) {
  const r = num(p.r, 0.12), len = num(p.len, num(p.w, sz(p, [0.25, 0.25, 0.6])[2]));
  const root = new THREE.Group();
  const { spin, spinAxis } = spinnerRig(root, V(0, 0, 1));
  const b = new Bag(M);
  b.add('steel', cylGeo(r * 0.82, r * 0.82, len, 24), mat4(0, 0, 0, Math.PI / 2));
  // weld bands + tooth rows (two teeth per row, staggered)
  const rows = Math.max(2, Math.round(len / 0.12));
  for (let i = 0; i < rows; i++) {
    const z = -len / 2 + (i + 0.5) * len / rows;
    for (let k = 0; k < 2; k++) {
      const a = k * Math.PI + (i & 1) * Math.PI / 2;
      const tooth = extrudeProfile([[0, -r * 0.18], [r * 0.32, -r * 0.1], [r * 0.38, r * 0.16], [0, r * 0.18]], len / rows * 0.55, 0.004);
      b.add('blade', tooth, new THREE.Matrix4().makeRotationZ(a).multiply(mat4(r * 0.7, 0, z)));
    }
    b.add('dark', cylGeo(r * 0.84, r * 0.84, 0.01, 24), mat4(0, 0, z + len / rows / 2, Math.PI / 2));
  }
  spin.add(b.build());
  // bearings + end plates (static)
  const b2 = new Bag(M);
  for (const s of [-1, 1]) {
    b2.add('dark', cylGeo(r * 0.45, r * 0.45, 0.04, 16), mat4(0, 0, s * (len / 2 + 0.02), Math.PI / 2));
    b2.box('paint', r * 1.6, r * 1.2, 0.025, -r * 0.4, 0, s * (len / 2 + 0.05));
    b2.bolt('chrome', 0, 0, s * (len / 2 + 0.065), 0.016, 'z', s);
    b2.boltRow('steel', [-r * 0.9, r * 0.4, s * (len / 2 + 0.063)], [-r * 0.9, -r * 0.4, s * (len / 2 + 0.063)], 2, 0.01, 'z', s);
  }
  // belt guard
  b2.box('dark', r * 1.4, r * 0.5, 0.03, -r * 0.8, -r * 0.2, -(len / 2 + 0.095));
  root.add(b2.build());
  const blur = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.13, r * 1.13, len * 0.98, 32, 1, true), blurMaterial(r * 1.13, 1, 2 * Math.PI * rows / len));
  blur.rotation.x = Math.PI / 2; root.add(blur);
  return { root, spin, spinAxis, blur, r: r * 1.13 };
}

/** horizontal bar: spins about local y */
function buildBar(p, M) {
  const len = num(p.len, sz(p, [1.2, 0.08, 0.15])[0]), thick = num(p.h, sz(p, [1.2, 0.07, 0.16])[1]), wid = num(p.w, sz(p, [1.2, 0.07, 0.16])[2]);
  const root = new THREE.Group();
  const { spin, spinAxis } = spinnerRig(root, V(0, 1, 0));
  const b = new Bag(M);
  const l = len / 2;
  // tapered bar outline (top view), extruded thickness along y
  const prof = [[-l, -wid * 0.25], [-l * 0.3, -wid * 0.5], [l * 0.3, -wid * 0.5], [l, -wid * 0.25], [l, wid * 0.25], [l * 0.3, wid * 0.5], [-l * 0.3, wid * 0.5], [-l, wid * 0.25]];
  b.add('steel', extrudeProfile(prof, thick, 0.006), mat4(0, 0, 0, Math.PI / 2));
  // impactors at both tips (opposite faces)
  for (const s of [-1, 1]) {
    b.add('blade', extrudeProfile([[0, 0], [wid * 0.12, 0], [wid * 0.4, wid * 0.32], [0, wid * 0.32]], thick * 1.25, 0.004), mat4(s * l * 0.92, 0, s * wid * 0.05, Math.PI / 2, 0, s > 0 ? 0 : Math.PI));
    b.boltRow('chrome', [s * l * 0.72, thick / 2, -wid * 0.18], [s * l * 0.72, thick / 2, wid * 0.18], 2, 0.012, 'y', 1);
  }
  // lightening holes + hub
  for (const s of [-1, 1]) b.add('black', cylGeo(wid * 0.12, wid * 0.12, thick * 1.02, 12), mat4(s * l * 0.45, 0, 0));
  b.add('chrome', cylGeo(wid * 0.35, wid * 0.35, thick * 1.5, 16), mat4(0, 0, 0));
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; b.bolt('steel', Math.cos(a) * wid * 0.25, thick * 0.75, Math.sin(a) * wid * 0.25, 0.01, 'y', 1); }
  spin.add(b.build());
  const b2 = new Bag(M);
  b2.add('dark', cylGeo(wid * 0.45, wid * 0.5, thick * 2.2, 16), mat4(0, -thick * 1.4, 0));
  root.add(b2.build());
  const blur = new THREE.Mesh(new THREE.CylinderGeometry(l * 1.02, l * 1.02, thick * 1.3, 48, 1, false), blurMaterial(l * 1.02, 0));
  root.add(blur);
  return { root, spin, spinAxis, blur, r: l };
}

/** vertical disc / saw: spins about local z; saw = many small teeth */
function buildDisc(p, M, saw = false) {
  const r = num(p.r, saw ? 0.18 : 0.3), t = num(p.t, num(p.w, saw ? 0.01 : 0.05));
  const root = new THREE.Group();
  const { spin, spinAxis } = spinnerRig(root, V(0, 0, 1));
  const b = new Bag(M);
  const sh = new THREE.Shape();
  const nT = saw ? Math.max(24, Math.round(r * 160)) : 2 + ((p.teeth ?? 2) > 2 ? 1 : 0);
  if (saw) {
    for (let i = 0; i < nT; i++) {
      const a0 = i / nT * Math.PI * 2, a1 = (i + 0.7) / nT * Math.PI * 2;
      if (i === 0) sh.moveTo(Math.cos(a0) * r * 0.9, Math.sin(a0) * r * 0.9); else sh.lineTo(Math.cos(a0) * r * 0.9, Math.sin(a0) * r * 0.9);
      sh.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
    }
    sh.closePath();
  } else {
    const n = nT, R0 = r * 0.92;
    sh.moveTo(R0, 0);
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      sh.absarc(0, 0, R0, a, a + Math.PI * 2 / n - 0.35, false);
      const ta = a + Math.PI * 2 / n - 0.35;
      sh.lineTo(Math.cos(ta + 0.05) * r * 1.08, Math.sin(ta + 0.05) * r * 1.08);
      sh.lineTo(Math.cos(ta + 0.35) * R0, Math.sin(ta + 0.35) * R0);
    }
  }
  const hole = new THREE.Path(); hole.absarc(0, 0, r * 0.12, 0, Math.PI * 2, true); sh.holes.push(hole);
  b.add(saw ? 'blade' : 'steel', extrudeShape(sh, t, saw ? 0 : 0.004, 48));
  if (!saw) {
    // lightening pockets + tooth bolt-ons
    for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + 0.5; b.add('dark', cylGeo(r * 0.14, r * 0.14, t * 1.02, 14), mat4(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52, 0, Math.PI / 2)); }
    for (let k = 0; k < nT; k++) { const a = (k + 1) / nT * Math.PI * 2 - 0.3; b.add('blade', boxGeo(r * 0.16, r * 0.1, t * 1.3), mat4(Math.cos(a) * r * 0.94, Math.sin(a) * r * 0.94, 0, 0, 0, a)); }
  }
  b.add('chrome', cylGeo(r * 0.16, r * 0.16, t * 2.4, 16), mat4(0, 0, 0, Math.PI / 2));
  for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2; b.bolt('steel', Math.cos(a) * r * 0.1, Math.sin(a) * r * 0.1, t * 1.2, 0.008, 'z', 1); }
  spin.add(b.build());
  const blur = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.06, r * 1.06, t * 1.6, 48), blurMaterial(r * 1.06, 0));
  blur.rotation.x = Math.PI / 2; root.add(blur);
  return { root, spin, spinAxis, blur, r };
}

/** shell / ring spinner: dome around local y */
function buildShell(p, M) {
  const r = num(p.r, 0.55), h = num(p.h, sz(p, [1.1, 0.35, 1.1])[1]);
  const root = new THREE.Group();
  const { spin, spinAxis } = spinnerRig(root, V(0, 1, 0));
  const b = new Bag(M);
  const pts = [];
  for (let i = 0; i <= 12; i++) { const u = i / 12; pts.push(new THREE.Vector2(r * (1 - 0.55 * u * u) * (u < 0.15 ? 0.96 + u * 0.27 : 1), -h / 2 + h * u)); }
  pts.push(new THREE.Vector2(0.001, h / 2));
  const lathe = new THREE.LatheGeometry(pts, 40);
  b.add('paint', lathe);
  // rim band + impact teeth
  b.add('steel', cylGeo(r * 1.0, r * 1.0, h * 0.22, 40, true), mat4(0, -h * 0.36, 0));
  for (let k = 0; k < 2; k++) {
    const a = k * Math.PI;
    b.add('blade', extrudeProfile([[0, -h * 0.12], [r * 0.18, -h * 0.08], [r * 0.2, h * 0.08], [0, h * 0.12]], 0.08, 0.004), new THREE.Matrix4().makeRotationY(a).multiply(mat4(r * 0.96, -h * 0.34, 0)));
  }
  b.add('accent', cylGeo(r * 0.93, r * 0.97, h * 0.1, 40, true), mat4(0, -h * 0.17, 0));
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; b.add('dark', boxGeo(r * 0.5, 0.012, 0.05), new THREE.Matrix4().makeRotationY(a).multiply(mat4(r * 0.45, h * 0.3, 0, 0, 0, -0.5))); }
  // ribs + bolt circle on top
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; b.bolt('chrome', Math.cos(a) * r * 0.62, h * 0.12, Math.sin(a) * r * 0.62, 0.014, 'y', 1); }
  b.add('dark', cylGeo(r * 0.18, r * 0.2, 0.03, 20), mat4(0, h / 2 + 0.005, 0));
  spin.add(b.build());
  const blur = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.07, r * 1.07, h * 0.32, 48, 1, true), blurMaterial(r * 1.07, 1, 18));
  blur.position.y = -h * 0.34; root.add(blur);
  return { root, spin, spinAxis, blur, r };
}

/** hinged weapons: flipper lid, lifter forks, beak, hammer, clamp jaw, side arm, srimech */
function hinged(p, M, kind) {
  const [L, H, W] = sz(p, kind === 'hammer' ? [0.9, 0.12, 0.12] : [0.6, 0.1, 0.5]);
  const root = new THREE.Group();
  const node = new THREE.Group(); root.add(node);
  const b = new Bag(M), base = new Bag(M);
  let axis = V(0, 0, 1), range = [0, 0.9];
  if (kind === 'flipper') {
    // pivot at the rear edge (node origin), lid extends forward along +x: chevron outline, ribbed underside, hazard lip
    const lid = [[0, -W / 2], [L * 0.66, -W / 2], [L, -W * 0.16], [L, W * 0.16], [L * 0.66, W / 2], [0, W / 2]];
    b.add('paint', extrudeProfile(lid, 0.024, 0.004), mat4(0, 0, 0, Math.PI / 2, 0, 0));
    // big launch chevrons (raised, striped) pointing forward + a black spine
    for (const [cx, k] of [[L * 0.92, 0.62], [L * 0.66, 0.85], [L * 0.4, 0.85]]) for (const s2 of [-1, 1]) {
      const ln = W * 0.5 * k, a = 0.62;
      b.add('hazard', boxGeo(ln, 0.008, 0.05), mat4(cx - Math.cos(a) * ln / 2, 0.015, s2 * Math.sin(a) * ln / 2, 0, s2 * a, 0));
    }
    b.box('black', L * 0.36, 0.01, 0.04, L * 0.16, 0.015, 0);
    b.add('blade', extrudeProfile([[L * 0.93, -0.012], [L * 1.03, -0.02], [L, 0.012], [L * 0.9, 0.012]], W * 0.3, 0.002));
    for (const s2 of [-1, 1]) b.box('dark', L * 0.62, 0.05, 0.02, L * 0.33, -0.03, s2 * W * 0.4);
    b.boltRow('chrome', [L * 0.05, 0.013, -W * 0.44], [L * 0.6, 0.013, -W * 0.44], 5, 0.009, 'y', 1);
    b.boltRow('chrome', [L * 0.05, 0.013, W * 0.44], [L * 0.6, 0.013, W * 0.44], 5, 0.009, 'y', 1);
    b.cyl('chrome', 0.02, 0.02, W * 0.95, 12, 0, 0, 0, Math.PI / 2);
    base.ram([L * 0.05, -0.12, 0], [L * 0.35, -0.03, 0], 0.045, 0.3, 'paint2');
    base.cyl('steel', 0.06, 0.06, 0.18, 16, -L * 0.15, -0.08, W * 0.25, 0, 0, Math.PI / 2);   // buffer tank
    range = [0, 1.1];           // +z rotation = lid front up
  } else if (kind === 'lifter' || kind === 'fork') {
    for (const s of [-1, 0.0, 1]) {
      if (kind === 'lifter' && s === 0) continue;
      b.add('steel', extrudeProfile([[0, -0.02], [L, -0.03], [L * 1.03, -0.035], [L, 0.0], [0, 0.03]], 0.05, 0.003), mat4(0, 0, s * W * 0.35));
    }
    b.box('paint', 0.06, 0.06, W * 0.9, 0.03, 0, 0);
    b.boltRow('chrome', [0.03, 0.03, -W * 0.4], [0.03, 0.03, W * 0.4], 4, 0.01, 'y', 1);
    base.ram([-0.05, -0.1, 0], [0.1, 0.0, 0], 0.035, 0.4);
    range = [0, 0.8];
  } else if (kind === 'beak' || kind === 'crusher') {
    // curved upper beak: profile in x-y, hinged at origin, points forward/down
    const prof = [[-0.05, -0.03], [L * 0.6, 0.06], [L * 0.92, 0.0], [L, -H * 1.6], [L * 0.86, -H * 1.3], [L * 0.6, -0.02], [-0.05, -0.08]];
    b.add('paint', extrudeProfile(prof, W * 0.45, 0.01));
    b.add('blade', extrudeProfile([[L * 0.86, -H * 1.3], [L, -H * 1.6], [L * 1.02, -H * 1.9], [L * 0.9, -H * 1.55]], W * 0.2, 0.003));
    for (const s of [-1, 1]) b.boltRow('chrome', [L * 0.1, 0.0, s * W * 0.23], [L * 0.7, 0.03, s * W * 0.23], 5, 0.011, 'z', s);
    b.cyl('chrome', 0.035, 0.035, W * 0.6, 14, 0, 0, 0, Math.PI / 2);
    base.ram([-L * 0.35, -0.05, 0], [L * 0.25, 0.12, 0], 0.055, 0.35, 'paint2');
    base.tube('hose', [[-L * 0.35, -0.05, 0.06], [-L * 0.45, 0.02, 0.12], [-L * 0.6, -0.08, 0.1]], 0.012, 10);
    range = [0.55, -0.15];     // open (raised) -> closed (bitten down)
  } else if (kind === 'hammer' || kind === 'axe') {
    // arm along +x from the rear pivot, head at the tip pointing down
    // I-beam arm: flanges, a web with lightening holes, chain drive run down both sides
    for (const y of [-1, 1]) b.box('paint2', L, 0.016, 0.08, L / 2, y * 0.034, 0);
    b.box('dark', L * 0.98, 0.056, 0.03, L / 2, 0, 0);
    for (let k = 0; k < 5; k++) for (const s2 of [-1, 1]) b.add('black', cylGeo(0.018, 0.018, 0.004, 12), mat4(L * (0.18 + k * 0.16), 0, s2 * 0.016, Math.PI / 2));
    for (const s2 of [-1, 1]) b.chain('steel', [0.06, 0.012, s2 * 0.046], [L * 0.86, 0.012, s2 * 0.046], Math.round(L * 0.8 / 0.03), 0.014);
    b.add('steel', cylGeo(0.05, 0.05, 0.1, 16), mat4(L * 0.9, 0, 0, Math.PI / 2));
    for (let k = 0; k < 4; k++) b.bolt('chrome', L * (0.1 + k * 0.22), 0.043, 0, 0.01, 'y', 1);
    if (p.noHead) { /* head is its own part (axe_head) */ } else if (p.type === 'axe' || kind === 'axe' || (p.head || '') === 'axe') {
      b.add('blade', extrudeProfile([[0, 0.05], [0.04, -0.22], [-0.02, -0.25], [-0.14, -0.18], [-0.1, 0.05]], 0.025, 0.003), mat4(L, 0, 0));
      b.box('steel', 0.12, 0.1, 0.07, L - 0.04, 0.02, 0);
    } else {
      b.box('steel', 0.16, 0.22, 0.16, L, -0.06, 0);
      for (const s of [-1, 1]) b.box('blade', 0.17, 0.02, 0.17, L, s > 0 ? 0.06 : -0.18, 0);
      b.add('chrome', cylGeo(0.012, 0.03, 0.08, 6), mat4(L, -0.21, 0, Math.PI));
    }
    base.cyl('dark', 0.07, 0.07, 0.16, 18, 0, 0, 0, Math.PI / 2);
    base.box('paint2', 0.16, 0.18, 0.05, 0, -0.08, 0.08);
    base.box('paint2', 0.16, 0.18, 0.05, 0, -0.08, -0.08);
    range = [2.6, -0.05];    // rest = lying back over the chassis, swing forward to strike
  } else if (kind === 'clamp') {
    const prof = [[-0.04, 0.03], [L * 0.7, 0.1], [L, 0.02], [L, -0.12], [L * 0.9, -0.12], [L * 0.85, -0.02], [L * 0.5, 0.02], [-0.04, -0.04]];
    for (const s of [-1, 1]) b.add('paint', extrudeProfile(prof, 0.04, 0.005), mat4(0, 0, s * W * 0.32));
    b.box('dark', 0.05, 0.05, W * 0.7, L * 0.55, 0.05, 0);
    for (const s of [-1, 1]) b.add('blade', cylGeo(0.002, 0.02, 0.07, 6), mat4(L * 0.97, -0.14, s * W * 0.32, Math.PI));
    base.ram([-0.1, -0.1, 0], [L * 0.4, 0.06, 0], 0.04, 0.35);
    range = [0.7, -0.05];
  } else if (kind === 'arm') {
    // side arm: boom out along +z*side; hinge about y (swing) to bring the tool forward
    b.box('paint', L, 0.07, 0.06, L / 2, 0, 0);
    b.box('dark', L * 0.8, 0.085, 0.03, L * 0.45, 0, 0);
    b.ram([0.05, 0.05, 0.04], [L * 0.6, 0.05, 0.04], 0.018, 0.5);
    for (let k = 0; k < 4; k++) b.bolt('chrome', L * (0.15 + k * 0.2), 0, -0.031, 0.009, 'z', -1);
    b.cyl('dark', 0.055, 0.055, 0.1, 16, 0, 0, 0);
    b.cyl('chrome', 0.03, 0.03, 0.12, 12, 0, 0, 0);
    axis = V(0, 1, 0); range = [0, 0.9];
  } else if (kind === 'srimech') {
    b.box('steel', L, 0.03, W * 0.6, -L / 2, 0, 0);
    b.boltRow('chrome', [-L * 0.8, 0.02, 0], [-L * 0.2, 0.02, 0], 3, 0.01, 'y', 1);
    base.ram([-L * 0.5, -0.1, 0], [-L * 0.2, 0.0, 0], 0.03, 0.4);
    range = [0, -1.4];
  }
  node.add(b.build());
  void axis; void range;
  return { root, base: base.parts.size ? base.build() : null };
}

function buildFlame(p, M) {
  const [L] = sz(p, [0.3, 0.06, 0.06]);
  const b = new Bag(M);
  b.add('chrome', cylGeo(0.018, 0.022, L, 12), mat4(L / 2, 0, 0, 0, 0, -Math.PI / 2));
  b.add('brass', cylGeo(0.03, 0.025, 0.05, 12), mat4(L, 0, 0, 0, 0, -Math.PI / 2));
  b.add('black', cylGeo(0.02, 0.02, 0.052, 10), mat4(L + 0.002, 0, 0, 0, 0, -Math.PI / 2));
  b.tube('hose', [[0, 0, 0], [-0.08, -0.03, 0.04], [-0.2, -0.02, 0.06]], 0.012, 10);
  b.add('paint2', cylGeo(0.05, 0.05, 0.2, 14), mat4(-0.22, 0.0, 0.06, 0, 0, Math.PI / 2));
  b.cyl('lampRed', 0.006, 0.006, 0.02, 6, L * 0.9, 0.025, 0);
  const root = b.build();
  const nozzle = new THREE.Object3D(); nozzle.position.set(L + 0.03, 0, 0); root.add(nozzle);
  return { root, flame: { nozzle } };
}

function buildWedge(p, M) {
  const [L, H, W] = sz(p, [0.3, 0.12, 0.7]);
  const b = new Bag(M);
  // concave scoop: two facets (steep at the back, shallow at the knife edge)
  const prof = [[-L / 2, -H / 2], [L / 2, -H / 2], [L / 2, -H / 2 + 0.008], [L * 0.05, -H * 0.12], [-L / 2, H / 2]];
  b.add('dark', extrudeProfile(prof, W * 0.98, 0.003));
  const a1 = Math.atan2(H * 0.62, L * 0.55), a2 = Math.atan2(H * 0.38 - 0.008, L * 0.45);
  plate(b, 'paint2', Math.hypot(L * 0.55, H * 0.62) * 0.96, W * 0.9, 0.012, -L * 0.22, H * 0.2 + 0.006, 0, 0, 0, -a1, true, 'chrome');
  b.add('hazard', boxGeo(Math.hypot(L * 0.45, H * 0.38) * 0.9, 0.008, W * 0.9), mat4(L * 0.27, -H * 0.31 + 0.006, 0, 0, 0, -a2));
  // hardened knife edge + side cheeks
  b.add('blade', extrudeProfile([[L * 0.36, -H / 2], [L / 2 + 0.012, -H / 2], [L * 0.36, -H / 2 + 0.018]], W * 0.96, 0.001));
  for (const s of [-1, 1]) b.add('steel', extrudeProfile([[-L / 2, -H / 2], [L * 0.3, -H / 2], [-L / 2, H / 2 + 0.01]], 0.018, 0.002), mat4(0, 0, s * (W / 2 - 0.009)));
  return { root: b.build() };
}

// ---------------------------------------------------------------- extra sim kinds
function buildForks(p, M) {
  const [L, H, W] = p.size, n = Math.max(2, p.tines || 3);
  const b = new Bag(M);
  b.box('dark', 0.07, Math.max(H, 0.05), W, -L / 2 + 0.035, 0, 0);
  b.add('hazard', boxGeo(0.004, Math.max(H, 0.05) * 0.7, W * 0.9), mat4(-L / 2 + 0.072, 0, 0));
  b.boltRow('chrome', [-L / 2 + 0.035, Math.max(H, 0.05) / 2, -W * 0.42], [-L / 2 + 0.035, Math.max(H, 0.05) / 2, W * 0.42], n + 1, 0.011, 'y', 1);
  for (let i = 0; i < n; i++) {
    const z = n === 1 ? 0 : -W * 0.42 + i * (W * 0.84 / (n - 1));
    const tw = Math.min(0.06, W / n * 0.45);
    b.add('paint', extrudeProfile([[-L / 2, -H / 2], [L * 0.32, -H / 2], [L / 2 + 0.03, -H / 2 + 0.004], [L * 0.32, H * 0.2], [-L / 2 + 0.07, H / 2 + 0.01], [-L / 2, H / 2 + 0.01]], tw, 0.003), mat4(0, 0, z));
    b.add('blade', extrudeProfile([[L * 0.3, -H / 2], [L / 2 + 0.03, -H / 2 + 0.004], [L * 0.3, -H / 2 + 0.012]], tw * 1.05, 0.001), mat4(0, 0, z));
  }
  return { root: b.build() };
}
function buildAxe(p, M) {
  const [L, H, W] = p.size;   // L along +x (sim +Z), H tall, W thin
  const b = new Bag(M);
  b.box('steel', L * 0.55, H * 0.35, W * 1.4, -L * 0.1, H * 0.25, 0);
  b.add('blade', extrudeProfile([[-L * 0.35, H * 0.15], [L * 0.45, H * 0.1], [L * 0.6, -H * 0.5], [L * 0.1, -H * 0.62], [-L * 0.3, -H * 0.2]], W, 0.004));
  b.boltRow('chrome', [-L * 0.3, H * 0.3, W * 0.72], [L * 0.1, H * 0.3, W * 0.72], 3, 0.01, 'z', 1);
  b.boltRow('chrome', [-L * 0.3, H * 0.3, -W * 0.72], [L * 0.1, H * 0.3, -W * 0.72], 3, 0.01, 'z', -1);
  return { root: b.build() };
}
function buildTurret(p, M) {
  const r = p.r, h = p.h;
  const b = new Bag(M);
  b.add('paint', cylGeo(r * 0.92, r, h, 8), mat4(0, 0, 0));
  b.add('dark', cylGeo(r * 1.04, r * 1.04, h * 0.18, 24), mat4(0, -h * 0.45, 0));
  b.add('paint2', cylGeo(r * 0.55, r * 0.7, h * 0.4, 8), mat4(0, h * 0.68, 0));
  for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2; b.bolt('chrome', Math.cos(a) * r * 0.8, h / 2, Math.sin(a) * r * 0.8, 0.013, 'y', 1); }
  b.cyl('lamp', 0.02, 0.02, 0.04, 8, -r * 0.3, h * 0.9, 0);
  b.tube('hose', [[-r * 0.5, h * 0.4, r * 0.3], [-r * 0.9, h * 0.6, r * 0.2], [-r * 1.0, h * 0.1, r * 0.4]], 0.012, 10);
  return { root: b.build() };
}
function buildSpikes(p, M) {
  const [L, H, W] = p.size, dir = p.dir || 1;
  const b = new Bag(M);
  b.box('dark', L * 0.4, H, W, -dir * L * 0.2, 0, 0);
  const n = Math.max(2, Math.round(W / 0.1));
  for (let i = 0; i < n; i++) {
    const z = -W / 2 + (i + 0.5) * W / n;
    b.add('chrome', cylGeo(0.002, Math.min(H * 0.45, 0.03), L * 1.2, 8), mat4(dir * L * 0.5, 0, z, 0, 0, -dir * Math.PI / 2));
    b.bolt('steel', -dir * L * 0.2, H / 2, z, 0.01, 'y', 1);
  }
  return { root: b.build() };
}
function buildBeacon(p, M) {
  const r = p.r || 0.035, h = p.h || 0.05;
  const b = new Bag(M);
  b.cyl('dark', r * 1.2, r * 1.3, h * 0.3, 12, 0, -h * 0.35, 0);
  b.cyl('lamp', r, r, h * 0.7, 12, 0, h * 0.15, 0);
  b.cyl('dark', r * 0.5, r * 0.5, 0.01, 8, 0, h * 0.5 + 0.005, 0);
  return { root: b.build() };
}


// ---------------------------------------------------------------- v2 sculpted hull + shaped armour (styles.js)
// one decal + one number material per robot build (shared by every panel that carries them: fewer draw calls)
const _dm = new WeakMap();
function robotDecals(robot) {
  const key = robot.parts || robot;
  let d = _dm.get(key);
  if (!d) {
    d = {
      decal: new THREE.MeshStandardMaterial({ map: decalTexture(robot), transparent: true, roughness: 0.7, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }),
      number: new THREE.MeshStandardMaterial({ map: emblemTexture(String(raceNumber(robot)), '#ffffff'), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }),
    };
    _dm.set(key, d);
  }
  return d;
}
function decalMat(robot) { return robotDecals(robot).decal; }
function numberMat(robot) { return robotDecals(robot).number; }
function topOf(robot, pid, H) {
  const ta = (robot?.parts || []).find(q => q.parent === pid && q.kind === 'armour' && q.face === 'top');
  return ta ? { y: ta.pos[1] + ta.dims[1] / 2, armour: true } : { y: H / 2, armour: false };
}
function buildHull(p, M, robot, mesh) {
  const [L, H, W] = sz(p, [1.0, 0.3, 0.75]);
  const R = seeded(p), st = styleFor(robot, mesh);
  const b = new Bag(M);
  const FW = p.frameW ? Math.min(W * 0.96, p.frameW) : W * 0.94, HW = FW / 2;
  const secs = hullKeys(st, mesh).map(([xf, yb, yt, hw, tk]) => ({ x: xf * L, pts: hullSection(hw * HW, yb * H, yt * H, { cb: 0.028, ct: 0.04, tk }) }));
  b.add('dark', loftGeo(secs));
  // weld seams + frame rails along the hull sides (visible between armour panels)
  for (const s of [-1, 1]) {
    b.box('steel', L * 0.86, 0.022, 0.016, 0, -H * 0.18, s * (HW + 0.004));
    b.boltRow('chrome', [-L * 0.38, -H * 0.18, s * (HW + 0.012)], [L * 0.32, -H * 0.18, s * (HW + 0.012)], 7, 0.008, 'z', s, false);
  }
  const front = L / 2, rear = -L / 2;
  const T0 = topOf(robot, p.pid, H), top = T0.y + (T0.armour ? (st.rise || 0) * 0.6 : 0);
  // rear: master switch (red), status lamp, cooling grille
  b.cyl('lampRed', 0.022, 0.022, 0.03, 10, rear - 0.006, H * 0.12, W * 0.28, 0, 0, Math.PI / 2);
  for (let k = 0; k < 5; k++) b.box('black', 0.01, H * 0.28, 0.01, rear - 0.004, -H * 0.04, -W * 0.18 + k * 0.025);
  // deck beacon + whip antenna
  b.cyl('dark', 0.026, 0.03, 0.025, 12, rear + L * 0.12, top + 0.012, -W * 0.34);
  b.cyl('lamp', 0.018, 0.022, 0.035, 12, rear + L * 0.12, top + 0.04, -W * 0.34);
  b.cyl('black', 0.003, 0.005, 0.2 + R() * 0.1, 5, rear + 0.06, top + 0.11, W * 0.36, 0.15, 0, -0.25);
  // underside skid plates (readable when flipped)
  b.box('steel', L * 0.7, 0.012, FW * 0.6, 0, -H / 2 - 0.004, 0);
  b.boltRow('steel', [-L * 0.3, -H / 2 - 0.01, -FW * 0.26], [L * 0.3, -H / 2 - 0.01, -FW * 0.26], 6, 0.01, 'y', -1, false);
  b.boltRow('steel', [-L * 0.3, -H / 2 - 0.01, FW * 0.26], [L * 0.3, -H / 2 - 0.01, FW * 0.26], 6, 0.01, 'y', -1, false);
  // painted nose/rear panels where no armour covers the hull
  const faces = new Set((robot?.parts || []).filter(q => q.parent === p.pid && q.kind === 'armour').map(q => q.face));
  if (!faces.has('left') && !faces.has('right')) for (const s of [-1, 1]) b.box('paint', L * 0.56, H * 0.42, 0.012, -L * 0.04, H * 0.02, s * (HW + 0.006));
  if (!T0.armour && mesh !== 'dome') b.box('paint', L * 0.6, 0.012, FW * 0.6, -L * 0.06, H / 2 + 0.003, 0);
  st.sig?.(b, { L, H, W, FW, top, R, robot });
  const root = b.build();
  // the name decal on the hull when there's no top armour to carry it (dome robots carry it on the shell skirt)
  if (!T0.armour && robot && mesh !== 'dome') {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.55, Math.min(FW * 0.5, L * 0.27)).rotateX(-Math.PI / 2), decalMat(robot));
    d.position.set(-L * 0.06, H / 2 + 0.011, 0); d.renderOrder = 2; root.add(d);
  }
  if (robot && !faces.has('left') && !faces.has('right') && mesh !== 'dome') {
    const em = numberMat(robot);
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.PlaneGeometry(H * 0.62, H * 0.62), em); e.position.set(-L * 0.12, H * 0.02, s * (HW + 0.014)); e.rotation.y = s > 0 ? 0 : Math.PI; e.renderOrder = 2; root.add(e); }
  }
  return { root, topY: top, front, rear };
}

/** tilt a group about the plate's bottom edge (builder x axis), leaning the top inward */
function tiltGroup(H, angle) {
  const g = new THREE.Group();
  g.matrixAutoUpdate = true;
  const piv = new THREE.Group(); piv.position.set(0, -H / 2, 0); piv.rotation.x = angle; g.add(piv);
  const inner = new THREE.Group(); inner.position.set(0, H / 2, 0); piv.add(inner);
  return { g, inner };
}
function sidePlateV2(p, M, st, robot) {
  const [L, H, T] = p.size;
  const out = p.side || 1;           // +1: outward = +z (builder right)
  const outline = sideOutline(st).map(([x, y]) => [x * L, y * H]);
  // insert wheel arches into the bottom edge (y = -H/2 run)
  const arches = (p.arches || []).slice().sort((a, b) => a.x - b.x);
  const pts = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], c = outline[(i + 1) % outline.length];
    pts.push(a);
    if (Math.abs(a[1] + H / 2) < 1e-6 && Math.abs(c[1] + H / 2) < 1e-6 && c[0] > a[0]) {
      for (const w of arches) {
        const Rr = Math.min(w.r, H / 2 - 0.03 - w.y);
        const dy = -H / 2 - w.y;
        if (Rr <= Math.abs(dy) + 0.01) continue;
        const dx = Math.sqrt(Rr * Rr - dy * dy);
        if (w.x - dx < a[0] + 0.02 || w.x + dx > c[0] - 0.02) continue;
        const t1 = Math.atan2(dy, -dx) + Math.PI * 2, t2 = Math.atan2(dy, dx);
        for (let k = 0; k <= 14; k++) { const t = t1 + (t2 - t1) * k / 14; pts.push([w.x + Math.cos(t) * Rr, w.y + Math.sin(t) * Rr]); }
      }
    }
  }
  const b = new Bag(M);
  const sh = new THREE.Shape(pts.map(q => new THREE.Vector2(q[0], q[1])));
  // lightening cut-outs (exposed-frame look): triangles along the upper half
  for (let k = 0; k < (st.cutouts || 0); k++) {
    const cx = -L * 0.3 + k * L * 0.3, up = k % 2 === 0, hy = H * 0.16;
    const hp = new THREE.Path();
    if (up) { hp.moveTo(cx - 0.07, H * 0.02); hp.lineTo(cx, H * 0.02 + hy * 2); hp.lineTo(cx + 0.07, H * 0.02); }
    else { hp.moveTo(cx - 0.07, H * 0.02 + hy * 2); hp.lineTo(cx + 0.07, H * 0.02 + hy * 2); hp.lineTo(cx, H * 0.02); }
    hp.closePath(); sh.holes.push(hp);
  }
  b.add('paint', extrudeShape(sh, T, Math.min(0.004, T * 0.2), 4));
  // applique: an inset raised panel + a livery band + bolts round the panel
  const topEdge = Math.max(...pts.map(q => q[1]));
  const panel = insetPoly(sideOutline(st).map(([x, y]) => [x * L * 0.8, y * H * 0.55 + H * 0.12]), 0);
  b.add('paint', extrudeShape(new THREE.Shape(panel.map(q => new THREE.Vector2(q[0], q[1]))), 0.008, 0.002, 2), mat4(0, 0, out * (T / 2 + 0.004)));
  b.box('accent', L * 0.62, H * 0.07, 0.004, -L * 0.04, -H * 0.2, out * (T / 2 + 0.003));
  const nB = Math.max(3, Math.round(L / 0.1));
  b.boltRow('steel', [-L * 0.4, topEdge - 0.025, out * T / 2], [L * 0.25, topEdge - 0.025, out * T / 2], nB, 0.009, 'z', out, false);
  if (st.chain) {
    // chain-link livery: a heavy chain run slung along the plate on brackets
    const cy = H * 0.24, ln = L * 0.82;
    b.chain('steel', [-ln / 2, cy, out * (T / 2 + 0.014)], [ln / 2, cy, out * (T / 2 + 0.014)], Math.round(ln / 0.034), 0.017);
    for (const fx of [-0.42, 0, 0.42]) b.box('dark', 0.03, 0.05, 0.02, fx * L, cy, out * (T / 2 + 0.006));
  }
  for (const sx of [-1, 1]) b.boltRow('chrome', [sx * (L / 2 - 0.035), H * 0.15, out * T / 2], [sx * (L / 2 - 0.035), -H * 0.3, out * T / 2], 3, 0.011, 'z', out);
  // stand-off brackets back to the frame (visible when tilted)
  for (const fx of [-0.3, 0.3]) b.box('dark', 0.03, 0.03, 0.05, fx * L, H * 0.3, -out * (T / 2 + 0.02));
  const built = b.build();
  const tg = tiltGroup(H, -out * (st.tilt || 0));
  tg.inner.add(built);
  if (robot) {
    const e = new THREE.Mesh(new THREE.PlaneGeometry(H * 0.62, H * 0.62), numberMat(robot));
    e.position.set(-L * 0.14, H * 0.06, out * (T / 2 + 0.0095)); e.rotation.y = out > 0 ? 0 : Math.PI; e.renderOrder = 2;
    tg.inner.add(e);
  }
  return { root: tg.g };
}
function topPlateV2(p, M, st, robot) {
  const [L, T, W] = p.size;
  const b = new Bag(M);
  const rise = st.rise || 0.02, kind = st.top || 'deck';
  // the side armour leans in by `tilt`: pull the lid's edges in so it sits on the plates instead of overhanging
  const sideA = (robot?.parts || []).find(q => q.parent === p.parent && q.kind === 'armour' && (q.face === 'left' || q.face === 'right'));
  const shrink = sideA ? Math.max(0, Math.sin(st.tilt || 0) * sideA.dims[1] * 0.8 - 0.01) : 0;
  const hwB = W / 2 - shrink, y0 = -T / 2;
  let decalY = T / 2 + 0.002, decalW = L * 0.8, decalH = Math.min(W * 0.7, L * 0.4), decalX = L * 0.04;
  // section: bevelled skirt (bottom wide, chamfer in), then the relief (ridge / flat crown)
  const sec = (x, k, yTop, flat) => { const hb = hwB * k, ht = Math.max(0.02, hb - 0.035); return { x, pts: [[-hb, y0], [hb, y0], [hb, y0 + T * 0.5], [ht, y0 + T], [Math.min(ht - 0.005, hb * flat), yTop], [-Math.min(ht - 0.005, hb * flat), yTop], [-ht, y0 + T], [-hb, y0 + T * 0.5]] }; };
  if (kind === 'arrow') {
    // arrow head in plan: full width at the barbs, swept to a point over the nose, keel ridge, speed chevrons
    const yR = y0 + T + rise, fl = 0.55;
    b.add('paint', loftGeo([sec(-L / 2, 0.96, y0 + T + rise * 0.5, fl), sec(-L * 0.36, 1, yR, fl), sec(-L * 0.05, 1, yR, fl), sec(L * 0.3, 0.5, y0 + T + rise * 0.55, fl), sec(L / 2, 0.1, y0 + T * 0.55, fl)]));
    for (const s of [-1, 1]) {
      // leading edges (chrome strip) + chevrons pointing forward
      const ex0 = -L * 0.05, ez0 = s * hwB, ex1 = L / 2, ez1 = s * hwB * 0.1, ang = Math.atan2(ez1 - ez0, ex1 - ex0);
      b.add('chrome', boxGeo(Math.hypot(ex1 - ex0, ez1 - ez0) * 0.98, 0.012, 0.016), mat4((ex0 + ex1) / 2, y0 + T + rise * 0.3, (ez0 + ez1) / 2 - s * 0.006, 0, -ang, 0));
      for (let k = 0; k < 3; k++) {
        const cx = L * 0.12 - k * 0.09, ln = hwB * 0.62;
        b.add('accent', boxGeo(ln, 0.006, 0.03), mat4(cx - Math.cos(0.75) * ln / 2, yR + 0.003 - (k === 0 ? 0.004 : 0), s * Math.sin(0.75) * ln / 2, 0, s * 0.75, 0));
      }
    }
    b.add('dark', boxGeo(L * 0.55, 0.014, 0.024), mat4(-L * 0.1, yR + 0.006, 0));
    decalY = yR + 0.002; decalW = L * 0.36; decalH = hwB * 0.95; decalX = -L * 0.3;
  } else if (kind === 'ridge' || kind === 'pyramid' || kind === 'hump' || kind === 'deck' || kind === 'louvres' || kind === 'slots') {
    const top1 = y0 + T + rise, fl = kind === 'slots' ? 0.14 : kind === 'ridge' ? 0.3 : kind === 'pyramid' ? 0.28 : kind === 'hump' ? 0.45 : 0.9;
    const flat = kind === 'deck' || kind === 'louvres';
    const yT = flat ? y0 + T + 0.006 : top1;
    const S = kind === 'pyramid' ? [sec(-L / 2, 0.9, y0 + T, fl), sec(-L * 0.25, 1, yT, fl), sec(L * 0.12, 1, yT, fl), sec(L / 2, 0.9, y0 + T * 1.05, fl)]
      : kind === 'hump' ? [sec(-L / 2, 0.92, y0 + T + rise * 0.3, fl), sec(-L * 0.25, 1, yT, fl), sec(L * 0.08, 1, y0 + T + rise * 0.85, fl), sec(L / 2, 0.94, y0 + T * 1.05, fl)]
      : [sec(-L / 2, 0.94, y0 + T + (yT - y0 - T) * 0.4, fl), sec(-L / 2 + 0.05, 1, yT, fl), sec(L / 2 - 0.08, 1, yT, fl), sec(L / 2, 0.92, y0 + T + (yT - y0 - T) * 0.2, fl)];
    b.add('paint', loftGeo(S));
    decalY = (kind === 'hump' ? y0 + T + rise * 0.92 : yT) + 0.002;
    decalW = kind === 'pyramid' ? L * 0.34 : flat ? L * 0.55 : L * 0.62;
    decalH = flat ? Math.min(hwB * 1.3, L * 0.28) : hwB * 2 * fl * 0.95;
    // perimeter bolts on the chamfer + seam welds on the crown edges
    const hb = hwB - 0.02;
    b.boltRow('steel', [-L * 0.44, y0 + T * 0.8, -hb], [L * 0.42, y0 + T * 0.8, -hb], 9, 0.008, 'y', 1, false);
    b.boltRow('steel', [-L * 0.44, y0 + T * 0.8, hb], [L * 0.42, y0 + T * 0.8, hb], 9, 0.008, 'y', 1, false);
    if (kind === 'louvres') for (let k = 0; k < 6; k++) b.box('dark', 0.012, 0.022, hwB * 0.6, -L * 0.42 + k * 0.035, yT + 0.008, -hwB * 0.45, 0, 0, 0.6);
    if (kind === 'slots') {
      // toll-booth coin slots: chrome bezels with black slots, two rows across the rear deck
      // toll-booth roof: coin slots along the ridge, gutter rails on the eaves
      for (let k = 0; k < 6; k++) { const x = -L * 0.42 + k * L * 0.12; b.box('chrome', 0.055, 0.006, 0.04, x, yT + 0.003, 0); b.box('black', 0.04, 0.008, 0.01, x, yT + 0.004, 0); }
      for (const s2 of [-1, 1]) b.box('dark', L * 0.96, 0.016, 0.02, 0, y0 + T * 0.75, s2 * (hwB - 0.004));
      decalY = null;
    }
    if (kind === 'deck' || kind === 'louvres') {
      b.box('paint2', L * 0.2, 0.008, hwB * 0.5, -L * 0.3, yT + 0.004, hwB * 0.45);
      b.boltRow('chrome', [-L * 0.38, yT + 0.009, hwB * 0.25], [-L * 0.22, yT + 0.009, hwB * 0.25], 3, 0.008, 'y', 1);
    }
  } else if (kind === 'dome') {
    const g = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    b.add('paint', g, mat4(0, -T / 2, 0, 0, 0, 0, L / 2, T + rise, hwB));
    b.add('steel', cylGeo(1, 1, 0.014, 24), mat4(0, -T / 2 + 0.007, 0, 0, 0, 0, L / 2 + 0.01, 1, hwB + 0.01));
    decalY = -T / 2 + T + rise + 0.003; decalW = L * 0.42; decalH = hwB * 0.84;
  } else if (kind === 'vault') {
    const r = Math.min(L, W) / 2;
    b.add('paint', cylGeo(r, r, T, 32));
    b.add('steel', cylGeo(r * 0.98, r, 0.012, 32), mat4(0, T / 2 + 0.004, 0));
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; b.add('chrome', cylGeo(0.012, 0.012, 0.07, 8), mat4(Math.cos(a) * r * 0.86, T / 2 + 0.012, Math.sin(a) * r * 0.86, 0, -a, Math.PI / 2)); }
    b.add('dark', cylGeo(r * 0.25, r * 0.28, 0.04, 20), mat4(0, T / 2 + 0.02, 0));
    b.add('chrome', new THREE.TorusGeometry(r * 0.48, 0.011, 6, 28).rotateX(Math.PI / 2), mat4(0, T / 2 + 0.065, 0));
    for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + 0.4; b.add('chrome', cylGeo(0.009, 0.009, r * 0.48, 6), mat4(Math.cos(a) * r * 0.24, T / 2 + 0.065, Math.sin(a) * r * 0.24, 0, -a, Math.PI / 2)); b.sphere('accent', 0.02, Math.cos(a) * r * 0.5, T / 2 + 0.07, Math.sin(a) * r * 0.5, 8); }
    b.add('accent', cylGeo(r * 0.08, r * 0.08, 0.05, 12), mat4(0, T / 2 + 0.06, 0));
    decalY = null;
  }
  const root = b.build();
  if (robot && decalY != null) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(decalW, decalH).rotateX(-Math.PI / 2), decalMat(robot));
    d.position.set(decalX, decalY, 0); d.renderOrder = 2; root.add(d);
  }
  return { root };
}
/** rear / front armour: angled plate (tilts in at the top) with a grille + tail lamps, or hazard chevrons at the front */
function endPlateV2(p, M, st, face) {
  const [T, H, W] = p.size;
  const b = new Bag(M);
  const s = face === 'rear' ? -1 : 1;         // outward along x
  const ang = (face === 'rear' ? 0.28 : 0.42) * (st.tilt ? 1 : 0.5);
  const g = new THREE.Group();
  const piv = new THREE.Group(); piv.position.set(0, -H / 2, 0); piv.rotation.z = s * ang; g.add(piv);
  const inner = new THREE.Group(); inner.position.set(0, H / 2, 0); piv.add(inner);
  const split = face === 'front' && st.front === 'split';
  const sh = split ? [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [W * 0.17, H / 2], [W * 0.07, -H * 0.05], [-W * 0.07, -H * 0.05], [-W * 0.17, H / 2], [-W / 2, H / 2]]
    : [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H * 0.3], [W * 0.38, H / 2], [-W * 0.38, H / 2], [-W / 2, H * 0.3]];
  b.add('paint', extrudeProfile(sh, T, 0.003), mat4(0, 0, 0, 0, Math.PI / 2, 0));
  if (split) {
    // forked prow: two hardened tines either side of the notch + a dark throat where the axe lands
    for (const z of [-1, 1]) b.add('blade', extrudeProfile([[0, -H * 0.1], [0.11, H * 0.08], [0.12, H * 0.2], [0, H / 2]], 0.04, 0.003), mat4(s * 0.0, 0, z * W * 0.3, 0, 0, 0, s, 1, 1));
    b.box('black', T * 0.6, H * 0.5, W * 0.14, -s * 0.004, H * 0.2, 0);
  }
  const ox = s * (T / 2 + 0.003);
  if (face === 'rear') {
    for (let k = 0; k < 7; k++) b.box('black', 0.008, H * 0.3, 0.012, ox, H * 0.02, -W * 0.21 + k * W * 0.07);
    for (const z of [-1, 1]) { b.box('lampRed', 0.01, H * 0.12, W * 0.1, ox, H * 0.25, z * W * 0.34); b.box('dark', 0.01, H * 0.16, W * 0.13, ox - s * 0.003, H * 0.25, z * W * 0.34); }
  } else {
    b.add('hazard', boxGeo(0.006, H * 0.22, W * 0.9), mat4(ox, -H * 0.24, 0));
  }
  b.boltRow('chrome', [ox, H * 0.38, -W * 0.33], [ox, H * 0.38, W * 0.33], 5, 0.011, 'x', s);
  b.boltRow('chrome', [ox, -H * 0.42, -W * 0.4], [ox, -H * 0.42, W * 0.4], 6, 0.011, 'x', s);
  inner.add(b.build());
  return { root: g };
}
/** a weapon boom (truss) or a disc fork mount */
function trussV2(p, M) {
  const [L, H, W] = p.size;
  const b = new Bag(M);
  for (const s of [-1, 1]) for (const y of [-1, 1]) b.box('paint', L, 0.022, 0.022, 0, y * H * 0.4, s * W * 0.4);
  const n = Math.max(2, Math.round(L / 0.08));
  for (let i = 0; i < n; i++) {
    const x0 = -L / 2 + i * L / n, x1 = x0 + L / n;
    for (const s of [-1, 1]) b.tube('steel', [[x0, -H * 0.4, s * W * 0.4], [x1, H * 0.4, s * W * 0.4]], 0.007, 1);
    b.tube('steel', [[x0, H * 0.4, -W * 0.4], [x1, H * 0.4, W * 0.4]], 0.006, 1);
  }
  b.box('dark', L * 0.9, 0.01, W * 0.7, 0, -H * 0.42, 0);
  return { root: b.build() };
}
function mountV2(p, M) {
  const [L, H, W] = p.size;
  const b = new Bag(M);
  const sh = new THREE.Shape([[-L / 2, -H / 2], [L / 2, -H / 2], [L / 2, H / 2], [-L / 2 + 0.06, H / 2]].map(q => new THREE.Vector2(...q)));
  for (let k = 0; k < 3; k++) { const h = new THREE.Path(); h.absarc(-L * 0.3 + k * L * 0.22, 0, H * 0.22, 0, Math.PI * 2, true); sh.holes.push(h); }
  b.add('paint', extrudeShape(sh, W, 0.003, 8));
  b.boltRow('chrome', [-L * 0.4, H * 0.38, W / 2], [L * 0.4, H * 0.38, W / 2], 5, 0.01, 'z', 1);
  b.boltRow('chrome', [-L * 0.4, H * 0.38, -W / 2], [L * 0.4, H * 0.38, -W / 2], 5, 0.01, 'z', -1);
  return { root: b.build() };
}

// ---------------------------------------------------------------- v2 bodywork kinds (robo-api v2: skirt, fin, mast, cage, dome, nose)
// builder frame per part: size = [len (sim Z), h, width (sim X)]; all stay inside their collider box except light dressing.
/** angled side skirt: chamfered plate, wear strip, hazard foot, stiffener ribs (rolled outward by the part quat) */
function buildSkirt(p, M) {
  const [L, H, T] = p.size, out = p.out || 1;
  const b = new Bag(M);
  const pts = [[-L / 2 + 0.04, -H / 2], [L / 2 - 0.02, -H / 2], [L / 2, -H / 2 + 0.05], [L / 2 - 0.1, H / 2], [-L / 2 + 0.06, H / 2], [-L / 2, H / 2 - 0.06], [-L / 2, -H / 2 + 0.04]];
  b.add('paint', extrudeProfile(pts, T, 0.004));
  const fo = out * (T / 2 + 0.003);
  b.add('hazard', boxGeo(L * 0.86, H * 0.16, 0.005), mat4(-L * 0.01, -H * 0.36, fo));
  b.box('steel', L * 0.9, 0.018, T * 1.4, 0, -H / 2 + 0.006, 0);
  for (let k = 0; k < 3; k++) b.box('dark', 0.07, 0.012, 0.005, -L * 0.22 + k * 0.1, H * 0.18, fo, 0, 0, 0.35);
  b.boltRow('steel', [-L * 0.4, H * 0.36, fo], [L * 0.3, H * 0.36, fo], Math.max(3, Math.round(L / 0.11)), 0.009, 'z', out);
  for (const fx of [-0.32, 0, 0.3]) b.box('dark', 0.02, H * 0.8, 0.02, fx * L, 0, -out * (T / 2 + 0.01));
  return { root: b.build() };
}
/** tail fin: swept blade (default), 'toll' barrier post + striped boom, or 'rocket' booster with a glowing nozzle */
function buildFin(p, M, st) {
  const [L, H, T] = p.size;
  const b = new Bag(M);
  const kind = st?.fin || 'swept';
  if (kind === 'toll') {
    const px = -L * 0.25;
    b.add('dark', boxGeo(0.12, 0.014, 0.09), mat4(px, -H / 2 + 0.007, 0));
    b.boltRow('chrome', [px - 0.045, -H / 2 + 0.016, -0.03], [px + 0.045, -H / 2 + 0.016, -0.03], 2, 0.008, 'y', 1);
    b.boltRow('chrome', [px - 0.045, -H / 2 + 0.016, 0.03], [px + 0.045, -H / 2 + 0.016, 0.03], 2, 0.008, 'y', 1);
    b.box('paint', 0.045, H, 0.045, px, 0, 0);
    b.box('hazard', 0.047, H * 0.3, 0.047, px, -H * 0.2, 0);
    // price board on top: gwei digits on both faces
    b.box('black', 0.13, 0.075, 0.03, px + 0.01, H / 2 + 0.03, 0);
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) b.box('lampRed', 0.022, 0.034, 0.004, px - 0.03 + k * 0.03, H / 2 + 0.032, s * 0.016);
    // the barrier boom: pivot hub, raised striped arm, counterweight, tip lamp
    const py = H * 0.28, pz = 0.046, a = 0.3, len = 0.78, back = 0.12;
    b.add('chrome', cylGeo(0.026, 0.026, 0.03, 12), mat4(px, py, pz - 0.012, Math.PI / 2));
    const cx = px + Math.cos(a) * (len / 2 - back), cy = py + Math.sin(a) * (len / 2 - back);
    b.add('hazard', boxGeo(len, 0.04, 0.034), mat4(cx, cy, pz, 0, 0, a));
    b.add('dark', boxGeo(0.08, 0.055, 0.045), mat4(px - Math.cos(a) * (back - 0.03), py - Math.sin(a) * (back - 0.03), pz, 0, 0, a));
    b.add('lampRed', boxGeo(0.03, 0.04, 0.034), mat4(px + Math.cos(a) * (len - back), py + Math.sin(a) * (len - back), pz, 0, 0, a));
    b.add('black', boxGeo(0.004, 0.06, 0.004), mat4(px + Math.cos(a) * 0.32, py + Math.sin(a) * 0.32 - 0.03, pz));
    return { root: b.build() };
  }
  if (kind === 'rocket') {
    const r = 0.055, y = H * 0.18, x0 = -L / 2 + 0.02, x1 = L / 2 - 0.08;
    b.add('paint', cylGeo(r, r, x1 - x0, 18), mat4((x0 + x1) / 2, y, 0, 0, 0, Math.PI / 2));
    b.add('chrome', cylGeo(0.004, r, 0.1, 18), mat4(x1 + 0.05, y, 0, 0, 0, -Math.PI / 2));
    for (const f of [0.15, 0.55]) b.add('black', cylGeo(r * 1.04, r * 1.04, 0.014, 18), mat4(x0 + (x1 - x0) * f, y, 0, 0, 0, Math.PI / 2));
    b.add('dark', cylGeo(r * 0.72, r * 1.08, 0.08, 18, true), mat4(x0 - 0.035, y, 0, 0, 0, Math.PI / 2));
    b.add('lampRed', cylGeo(r * 0.7, r * 0.7, 0.01, 14), mat4(x0 - 0.005, y, 0, 0, 0, Math.PI / 2));
    // tail fins (one up, two out) + cradle saddles down to the deck
    b.add('paint2', extrudeProfile([[x0, y], [x0 + 0.12, y], [x0 + 0.02, H / 2], [x0 - 0.03, H / 2]], 0.012, 0.002));
    for (const s of [-1, 1]) b.add('paint2', extrudeProfile([[x0, 0], [x0 + 0.11, 0], [x0 + 0.01, 0.085], [x0 - 0.03, 0.085]], 0.012, 0.002), mat4(0, y, 0, s * Math.PI / 2));
    for (const fx of [x0 + 0.05, x1 - 0.04]) { b.box('dark', 0.03, y - r + H / 2 + 0.01, 0.07, fx, (y - r - H / 2) / 2, 0); b.add('steel', cylGeo(r * 1.08, r * 1.08, 0.02, 18), mat4(fx, y, 0, 0, 0, Math.PI / 2)); }
    b.box('accent', (x1 - x0) * 0.5, 0.01, 0.004, (x0 + x1) / 2 + 0.03, y, r * 0.99);
    return { root: b.build() };
  }
  const pts = [[-L / 2, -H / 2], [L / 2, -H / 2], [L * 0.1, -H * 0.1], [-L * 0.32, H / 2], [-L / 2, H / 2 - 0.02]];
  b.add('paint', extrudeProfile(pts, T, 0.004));
  b.add('black', extrudeProfile([[-L * 0.42, H * 0.18], [-L * 0.1, H * 0.18], [-L * 0.3, H * 0.44], [-L * 0.42, H * 0.42]], T + 0.004, 0.001));
  b.box('dark', L * 0.7, 0.03, T + 0.03, 0, -H / 2 + 0.015, 0);
  for (const s of [-1, 1]) b.boltRow('chrome', [-L * 0.28, -H / 2 + 0.015, s * (T / 2 + 0.015)], [L * 0.28, -H / 2 + 0.015, s * (T / 2 + 0.015)], 4, 0.008, 'z', s);
  return { root: b.build() };
}
/** mast: lattice tower with a flare burner on top */
function buildMast(p, M) {
  const [L, H, W] = p.size;
  const b = new Bag(M);
  const hx = L / 2 - 0.015, hz = W / 2 - 0.015;
  for (const sx of [-1, 1]) for (const sz2 of [-1, 1]) b.tube('paint', [[sx * hx, -H / 2, sz2 * hz], [sx * hx * 0.7, H / 2 - 0.03, sz2 * hz * 0.7]], 0.011, 1);
  const n = Math.max(2, Math.round(H / 0.09));
  for (let i = 0; i < n; i++) {
    const y0 = -H / 2 + i * (H - 0.03) / n, y1 = y0 + (H - 0.03) / n, k0 = 1 - 0.3 * (i / n), k1 = 1 - 0.3 * ((i + 1) / n);
    for (const s of [-1, 1]) {
      b.tube('dark', [[-hx * k0, y0, s * hz * k0], [hx * k1, y1, s * hz * k1]], 0.006, 1);
      b.tube('dark', [[s * hx * k0, y0, -hz * k0], [s * hx * k1, y1, hz * k1]], 0.006, 1);
    }
  }
  b.box('dark', L * 0.8, 0.02, W * 0.8, 0, H / 2 - 0.03, 0);
  b.add('brass', cylGeo(0.032, 0.04, 0.05, 12), mat4(0, H / 2 + 0.0, 0));
  b.add('lampRed', cylGeo(0.022, 0.026, 0.02, 10), mat4(0, H / 2 + 0.03, 0));
  b.box('dark', L * 0.9, 0.04, W * 0.9, 0, -H / 2 + 0.02, 0);
  return { root: b.build() };
}
/** roll cage: tubular hoops of height h along the length; split down the middle when a centre-line arm swings there */
function buildCage(p, M, robot) {
  const [L, H, W] = p.size;
  const split = (robot?.parts || []).some(q => ['hammer_arm', 'flipper', 'beak', 'clamp'].includes(q.mesh));
  const b = new Bag(M), r = 0.014, xs = split ? [-L * 0.46, L * 0.42] : [-L * 0.44, L * 0.08, L * 0.42], hw = W / 2 - 0.01;
  for (const x of xs) {
    if (split) for (const s of [-1, 1]) {
      const g = 0.11;
      b.tube('paint', [[x, 0, s * hw], [x, H * 0.75, s * hw * 0.97], [x, H, s * (hw - 0.05)], [x, H, s * (g + 0.04)], [x, H * 0.75, s * g], [x, 0, s * g]], r, 24);
    } else b.tube('paint', [[x, 0, -hw], [x, H * 0.8, -hw * 0.96], [x, H, -hw * 0.7], [x, H, hw * 0.7], [x, H * 0.8, hw * 0.96], [x, 0, hw]], r, 24);
    for (const s of [-1, 1]) b.box('dark', 0.04, 0.012, 0.04, x, 0.006, s * hw);
  }
  const zs = split ? [-(hw + 0.11) / 2 - 0.01, (hw + 0.11) / 2 + 0.01] : [-hw * 0.55, hw * 0.55];
  for (const z of zs) b.tube('paint', [[xs[0], H, z], [xs[xs.length - 1], H, z]], r * 0.85, 1);
  return { root: b.build() };
}
/** dome cover: half-ellipsoid with ribs, rivet ring and a crest vent (origin = base centre) */
function buildDome(p, M) {
  const [RX, H, RZ] = p.size;
  const b = new Bag(M);
  b.add('paint', new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat4(0, 0, 0, 0, 0, 0, RX, H, RZ));
  b.add('steel', cylGeo(1, 1, 0.016, 28), mat4(0, 0.008, 0, 0, 0, 0, RX + 0.012, 1, RZ + 0.012));
  for (let k = 0; k < 4; k++) {
    const a = k / 4 * Math.PI + Math.PI / 4, pts = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8 * Math.PI; pts.push([Math.cos(t) * Math.cos(a) * RX * 1.02, Math.sin(t) * H * 1.02 + 0.004, Math.cos(t) * Math.sin(a) * RZ * 1.02]); }
    b.tube('dark', pts, 0.008, 16);
  }
  for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2; b.bolt('chrome', Math.cos(a) * RX * 0.93, 0.016 + H * 0.12, Math.sin(a) * RZ * 0.93, 0.008, 'y', 1, false); }
  b.add('dark', cylGeo(Math.min(RX, RZ) * 0.22, Math.min(RX, RZ) * 0.26, 0.03, 16), mat4(0, H - 0.004, 0));
  for (let k = 0; k < 4; k++) b.box('black', 0.008, 0.012, Math.min(RX, RZ) * 0.3, -0.03 + k * 0.02, H + 0.012, 0);
  return { root: b.build() };
}
/** steep armoured nose: full height at the back, low edge at the front, faceted plates + hardened lip */
function buildNose(p, M) {
  const [L, H, W] = p.size;
  const b = new Bag(M);
  b.add('dark', extrudeProfile([[-L / 2, -H / 2], [L / 2, -H / 2], [L / 2, -H / 2 + H * 0.2], [-L / 2, H / 2]], W, 0.003));
  const a = Math.atan2(H * 0.8, L), len = Math.hypot(L, H * 0.8);
  plate(b, 'paint', len * 0.96, W * 0.94, 0.012, 0.004, H * 0.1 + 0.006, 0, 0, 0, -a, true, 'chrome');
  b.add('hazard', boxGeo(len * 0.3, 0.006, W * 0.9), mat4(L * 0.3, -H * 0.24 + 0.013, 0, 0, 0, -a));
  b.add('blade', boxGeo(0.02, H * 0.2, W * 0.96), mat4(L / 2 - 0.006, -H / 2 + H * 0.1, 0));
  return { root: b.build() };
}

// ---------------------------------------------------------------- dispatcher (sim part, robo-api v1)
const chassisMeshOf = (robot, p) => (robot?.parts || []).find(c => c.pid === p.parent)?.mesh;
const CHASSIS_TYPE = { box: 'box', wedge_box: 'wedge', dome: 'dome', hex: 'invertible', low_wedge: 'low', tank_hull: 'tank', pod: 'round' };
/**
 * Build a sim part (robo-api v1: +Z forward, +X left, dims per mesh hint). Geometry is authored in a builder frame
 * (+x forward, +z right) and the caller wraps it with BUILDER_TO_PART.
 * Returns { root, base?, spin?, spinAxis? (builder frame), blur?, wheel?, track?, flame?, centred }
 */
export function buildPart(p, M, robot) {
  const d = p.dims || [], mesh = p.mesh || p.kind;
  const boxSize = [d[2] ?? 0.3, d[1] ?? 0.1, d[0] ?? 0.3];   // builder [x=len, y=h, z=width]
  const q = { pid: p.pid, robotId: robot?.id, size: boxSize };
  let out, centred = true;
  switch (mesh) {
    case 'box': case 'wedge_box': case 'dome': case 'hex': case 'low_wedge': case 'tank_hull': case 'pod':
    {
      const wheels = (robot?.parts || []).filter(w => w.mesh === 'wheel' && w.parent === p.pid);
      let frameW = null;
      if (wheels.length) { const inner = Math.min(...wheels.map(w => Math.abs(w.pos[0]) - w.dims[1] / 2)); if (inner < d[0] / 2) frameW = Math.max(d[0] * 0.4, 2 * inner - 0.02); }
      out = buildHull({ ...q, frameW }, M, robot, mesh); break;
    }
    case 'wheel': out = buildWheel({ ...q, r: d[0], w: d[1], side: -Math.sign(p.pos?.[0] || 1) }, M); break;
    case 'track': out = buildTrack(q, M); break;
    case 'plate': {
      const st = styleFor(robot, (robot?.parts || []).find(c => c.pid === p.parent)?.mesh);
      const [bx, by, bz] = q.size, thin = Math.min(bx, by, bz);
      const wheels = (robot?.parts || []).filter(w => w.mesh === 'wheel' && w.parent === p.parent);
      if (String(p.pid).startsWith('boom')) out = trussV2(q, M);
      else if (String(p.pid).startsWith('mount')) out = mountV2(q, M);
      else if ((p.face === 'left' || p.face === 'right') && thin === bz) {
        const side = p.face === 'left' ? 1 : -1;
        const arches = wheels.filter(w => Math.sign(w.pos[0]) === side).map(w => ({ x: w.pos[2] - p.pos[2], y: w.pos[1] - p.pos[1], r: w.dims[0] + 0.018 }));
        out = sidePlateV2({ ...q, arches, side: -side }, M, st, robot);
      } else if (p.face === 'top' && thin === by) out = topPlateV2(q, M, st, robot);
      else if ((p.face === 'rear' || p.face === 'front') && thin === bx) out = endPlateV2(q, M, st, p.face);
      else out = buildArmour(q, M);
      break;
    }
    case 'wedge': out = buildWedge(q, M); break;
    case 'forks': out = buildForks({ ...q, tines: p.tines }, M); break;
    case 'drum': out = buildDrum({ ...q, r: d[0], len: d[1] }, M); break;
    case 'disc': out = buildDisc({ ...q, r: d[0], t: d[1], teeth: p.teeth }, M, false); break;
    case 'saw': out = buildDisc({ ...q, r: d[0], t: d[1] }, M, true); break;
    case 'bar': out = buildBar({ ...q, len: d[0], h: d[1], w: d[2] }, M); break;
    case 'shell': out = buildShell({ ...q, r: d[0], h: d[1] }, M); break;
    case 'turret': out = buildTurret({ ...q, r: d[0], h: d[1] }, M); break;
    case 'flipper': out = hinged(q, M, 'flipper'); centred = false; break;
    case 'hammer_arm': out = hinged({ ...q, noHead: true }, M, 'hammer'); centred = false; break;
    case 'axe': out = buildAxe(q, M); break;
    case 'beak': out = hinged(q, M, 'beak'); centred = false; break;
    case 'clamp': out = hinged(q, M, 'clamp'); centred = false; break;
    case 'arm': out = hinged(q, M, 'arm'); centred = false; break;
    case 'srimech': out = hinged(q, M, 'srimech'); centred = false; break;
    case 'nozzle': { out = buildFlame({ ...q, size: [d[1] || 0.22, 0.06, 0.06] }, M); out.root.position.x -= (d[1] || 0.22) / 2; const g = new THREE.Group(); g.add(out.root); out.root = g; break; }
    case 'spikes': out = buildSpikes({ ...q, dir: (p.pos?.[2] ?? 1) < 0 ? -1 : 1 }, M); break;
    case 'beacon': out = buildBeacon({ ...q, r: d[0], h: d[1] }, M); break;
    case 'internal': out = { root: new THREE.Group(), hidden: true }; break;
    case 'angled_plate': out = buildSkirt({ ...q, out: p.face === 'left' ? -1 : 1 }, M); break;
    case 'fin': out = buildFin(q, M, styleFor(robot, chassisMeshOf(robot, p))); break;
    case 'mast': out = buildMast(q, M); break;
    case 'cage': out = buildCage(q, M, robot); break;
    case 'dome_top': out = buildDome(q, M); break;
    case 'nose_plate': out = buildNose(q, M); break;
    default: out = buildExtra({ ...q, type: p.kind }, M);
  }
  out.centred = centred;
  out.root.name = 'part:' + p.pid;
  return out;
}
export const BUILDER_TO_PART = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
