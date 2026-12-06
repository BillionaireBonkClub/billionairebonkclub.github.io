// ROBO ARENA render: the gritty industrial arena (floor, screen walls, floodlight rig, haze, surroundings)
// and the hazard visuals (pit, floor saws, burner vents, drop forge, rasp wall, carousel, live plate).
import * as THREE from 'three';
import { Bag, boxGeo, cylGeo, mat4, extrudeShape } from './geo.js';
import { floorTextures, hazardTexture, screenTexture, softSprite, prng, canvas, tex, cached } from './tex.js';
import { hazardStateAt, carouselAngle } from './match.js';

const HALF = 8;

// ---------------------------------------------------------------- shaders
const coneVS = /* glsl */`varying vec3 vP; varying vec3 vN; varying vec3 vW;
void main(){ vP = position; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const coneFS = /* glsl */`uniform vec3 uCol; uniform float uK, uH, uTime; varying vec3 vP; varying vec3 vN; varying vec3 vW;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
void main(){
  float along = clamp(-vP.y / uH + 0.5, 0.0, 1.0);          // 0 at the lamp, 1 at the floor
  vec3 V = normalize(cameraPosition - vW);
  float edge = pow(abs(dot(normalize(vN), V)), 1.6);          // soft edges
  float n = 0.75 + 0.25 * sin(vW.x * 1.3 + uTime * 0.4) * sin(vW.z * 1.1 - uTime * 0.3);
  float a = uK * edge * (1.0 - along * 0.75) * smoothstep(0.0, 0.08, along) * n;
  gl_FragColor = vec4(uCol * a, a);
}`;
const flameVS = /* glsl */`varying vec2 vUv; varying vec3 vN; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const flameFS = /* glsl */`uniform float uTime, uK; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
float hh(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hh(i), hh(i+vec2(1,0)), f.x), mix(hh(i+vec2(0,1)), hh(i+vec2(1,1)), f.x), f.y); }
void main(){
  vec2 q = vec2(vUv.x * 6.0, vUv.y * 3.0 - uTime * 3.2);
  float n = vn(q) * 0.6 + vn(q * 2.3 + 7.0) * 0.4;
  float y = vUv.y;
  float body = smoothstep(1.0, 0.15, y + n * 0.45);
  vec3 V = normalize(cameraPosition - vW);
  float edge = pow(abs(dot(normalize(vN), V)), 1.2);
  float a = body * edge * uK;
  vec3 c = mix(vec3(1.0, 0.85, 0.45), vec3(1.0, 0.28, 0.03), smoothstep(0.1, 0.7, y + n * 0.2));
  gl_FragColor = vec4(c * a * 2.4, a);
}`;
export function flameColumnMaterial() {
  return new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uK: { value: 0 } }, vertexShader: flameVS, fragmentShader: flameFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
}

// ---------------------------------------------------------------- environment map for metals (dark hall, bright rig strips)
function buildEnvMap(renderer) {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0x07080a);
  const room = new THREE.Mesh(new THREE.BoxGeometry(40, 20, 40), new THREE.MeshBasicMaterial({ color: 0x0c0d10, side: THREE.BackSide }));
  room.position.y = 8; s.add(room);
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 8, 7.5) });
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    if (Math.abs(i) < 2 && Math.abs(j) < 2 && (i || j)) continue;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), lamp); m.rotation.x = Math.PI / 2; m.position.set(i * 3.5, 12, j * 3.5); s.add(m);
  }
  const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.6) });
  const cool = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.3, 2.6) });
  for (const [x, z, m] of [[-19, 0, warm], [19, 0, cool], [0, -19, cool], [0, 19, warm]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(18, 1.2), m); p.position.set(x, 4, z); p.lookAt(0, 4, 0); s.add(p);
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0x2a2b2e })); floor.rotation.x = -Math.PI / 2; s.add(floor);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.02);
  pm.dispose();
  return rt.texture;
}

// ---------------------------------------------------------------- floor markings (painted into the floor texture)
function paintMarks(arenaName) {
  return (g, ppm, R) => {
    const c = 8 * ppm + 1.0 * ppm;  // texture covers [-9, 9]
    // centre ring + name
    g.save(); g.translate(c, c);
    g.strokeStyle = 'rgba(230,230,220,0.32)'; g.lineWidth = 0.09 * ppm;
    g.beginPath(); g.arc(0, 0, 1.6 * ppm, 0, 7); g.stroke();
    g.lineWidth = 0.03 * ppm; g.beginPath(); g.arc(0, 0, 1.85 * ppm, 0, 7); g.stroke();
    g.fillStyle = 'rgba(230,226,210,0.30)';
    g.font = `900 ${0.42 * ppm}px Impact, "Arial Black", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ROBO', 0, -0.28 * ppm); g.fillText('ARENA', 0, 0.28 * ppm);
    g.restore();
    // corner chevrons (worn yellow)
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = c + sx * 6.6 * ppm, y = c + sz * 6.6 * ppm;
      g.save(); g.translate(x, y); g.rotate(Math.atan2(-sz, -sx));
      g.fillStyle = 'rgba(240,180,10,0.35)';
      for (let k = 0; k < 3; k++) { g.beginPath(); const o = k * 0.32 * ppm; g.moveTo(o, -0.4 * ppm); g.lineTo(o + 0.25 * ppm, 0); g.lineTo(o, 0.4 * ppm); g.lineTo(o + 0.12 * ppm, 0.4 * ppm); g.lineTo(o + 0.37 * ppm, 0); g.lineTo(o + 0.12 * ppm, -0.4 * ppm); g.closePath(); g.fill(); }
      g.restore();
    }
    // perimeter kill-line (a red band 0.4 m in from the walls)
    g.strokeStyle = 'rgba(200,30,20,0.28)'; g.lineWidth = 0.06 * ppm;
    g.strokeRect(c - 7.6 * ppm, c - 7.6 * ppm, 15.2 * ppm, 15.2 * ppm);
    void R; void arenaName;
  };
}

// ---------------------------------------------------------------- builder
export function buildRoboArena(scene, renderer, arena, Q, kit) {
  const root = new THREE.Group(); root.name = 'roboArena'; scene.add(root);
  const low = Q.tier === 'low';
  const envMap = buildEnvMap(renderer);
  scene.environment = envMap;
  scene.environmentIntensity = 0.55;
  scene.background = new THREE.Color(0x030406);
  scene.fog = new THREE.FogExp2(0x0a0c10, 0.018);

  // ------------------------------------------------ floor
  const SPAN = 18;   // texture covers [-9, 9] (floor + kick zone)
  const FT = floorTextures(SPAN, 2, low ? 1024 : 2048, { paint: paintMarks(arena.name) });
  const floorMat = new THREE.MeshStandardMaterial({ map: FT.map, normalMap: FT.normalMap, roughnessMap: FT.orm, metalnessMap: FT.orm, metalness: 1, roughness: 1, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 0.7 });
  const slabs = arena.floor && arena.floor.length ? arena.floor : [{ pos: [0, -0.5, 0], dims: [16, 1, 16] }];
  const fb = new Bag({ floor: floorMat, side: kit.darkSteel });
  for (const s of slabs) {
    const [x, y, z] = s.pos, [w, h, d] = s.dims, top = y + h / 2;
    const g = new THREE.PlaneGeometry(w, d, 1, 1); g.rotateX(-Math.PI / 2); g.translate(x, top, z);
    const uv = g.attributes.uv, P = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (P.getX(i) + SPAN / 2) / SPAN, 1 - (P.getZ(i) + SPAN / 2) / SPAN);
    fb.add('floor', g);
  }
  const floorGrp = fb.build(false); root.add(floorGrp);
  // outside apron (concrete hall floor around the arena)
  const hallTex = floorTextures(24, 4, 512, {});
  const hallMat = new THREE.MeshStandardMaterial({ map: hallTex.map, color: 0x55575c, roughness: 0.95, metalness: 0.1 });
  hallTex.map.repeat.set(5, 5);
  const hall = new THREE.Mesh(new THREE.RingGeometry(9.0, 70, 4, 1, Math.PI / 4), hallMat);
  hall.rotation.x = -Math.PI / 2; hall.position.y = -0.02; hall.receiveShadow = true; root.add(hall);

  // ------------------------------------------------ walls
  const screenMat = new THREE.MeshStandardMaterial({ color: 0x9fb2c0, transparent: true, opacity: 0.16, roughness: 0.08, metalness: 0.1, alphaMap: screenTexture(), depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 });
  const stripeTex = hazardTexture(); stripeTex.repeat.set(6, 1);
  const stripeMat = new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.75, metalness: 0.3 });
  const struct = new THREE.MeshStandardMaterial({ color: 0x2c2f34, metalness: 0.85, roughness: 0.55 });
  const structL = new THREE.MeshStandardMaterial({ color: 0x5d6168, metalness: 0.9, roughness: 0.45 });
  const wb = new Bag({ steel: structL, dark: struct, stripe: stripeMat, chrome: kit.chrome, black: kit.black });
  const screens = [];
  const H = arena.wallH || 4.5;
  for (const w of arena.walls || []) {
    const [x, y, z] = w.pos, [dx, dy, dz] = w.dims;
    if (w.kind === 'kerb') {
      const g = boxGeo(dx, dy, dz); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 1.6 / 1.2, uv.getY(i) / 1.6 / dy);
      wb.add('stripe', g, mat4(x, y, z));
      continue;
    }
    const bottom = y - dy / 2;
    if (bottom < -0.1 || y < 0) { wb.box('dark', dx, dy, dz, x, y, z); continue; }
    const alongX = dx >= dz, len = alongX ? dx : dz;
    // inward face: toward the arena centre (or toward the apron centre for apron walls)
    const nx = alongX ? 0 : (x > 0 ? -1 : 1), nz = alongX ? (z > 0 ? -1 : 1) : 0;
    const t = alongX ? dz : dx;
    const fx = x + nx * t / 2, fz = z + nz * t / 2;
    const ry = alongX ? 0 : Math.PI / 2;
    const kick = 0.6;
    // kick plate (steel) with a hazard stripe band
    wb.add('steel', boxGeo(len, kick, 0.06), mat4(fx - nx * 0.03, bottom + kick / 2, fz - nz * 0.03, 0, ry, 0));
    const sg = boxGeo(len, 0.14, 0.012); const suv = sg.attributes.uv; for (let i = 0; i < suv.count; i++) suv.setXY(i, suv.getX(i) / 1.6 / 0.9, suv.getY(i) / 1.6 / 0.14);
    wb.add('stripe', sg, mat4(fx + nx * 0.006, bottom + kick - 0.1, fz + nz * 0.006, 0, ry, 0));
    // posts (I-beams) every ~2 m, rails top & mid
    const nP = Math.max(1, Math.round(len / 2));
    for (let i = 0; i <= nP; i++) {
      const o = -len / 2 + i * len / nP;
      const px = fx + (alongX ? o : 0) - nx * 0.08, pz = fz + (alongX ? 0 : o) - nz * 0.08;
      wb.add('dark', boxGeo(0.16, H + 0.4, 0.02), mat4(px + nx * 0.07, bottom + (H + 0.4) / 2, pz + nz * 0.07, 0, ry, 0));
      wb.add('dark', boxGeo(0.16, H + 0.4, 0.02), mat4(px - nx * 0.07, bottom + (H + 0.4) / 2, pz - nz * 0.07, 0, ry, 0));
      wb.add('dark', boxGeo(0.02, H + 0.4, 0.14), mat4(px, bottom + (H + 0.4) / 2, pz, 0, ry, 0));
      for (let k = 0; k < 6; k++) wb.bolt('chrome', px + nx * 0.085 + (alongX ? 0.05 : 0), bottom + 0.8 + k * 0.7, pz + nz * 0.085 + (alongX ? 0 : 0.05), 0.012, alongX ? 'z' : 'x', alongX ? nz : nx);
    }
    for (const ry2 of [bottom + kick, bottom + H, bottom + H * 0.55]) wb.add('steel', boxGeo(len, 0.08, 0.08), mat4(fx - nx * 0.06, ry2, fz - nz * 0.06, 0, ry, 0));
    // polycarbonate panes
    const pg = new THREE.PlaneGeometry(len, H - kick); const puv = pg.attributes.uv; for (let i = 0; i < puv.count; i++) puv.setXY(i, puv.getX(i) * len / 3, puv.getY(i) * (H - kick) / 3);
    const pane = new THREE.Mesh(pg, screenMat);
    pane.position.set(fx - nx * 0.06, bottom + kick + (H - kick) / 2, fz - nz * 0.06); pane.rotation.y = ry; pane.renderOrder = 1;
    screens.push(pane); root.add(pane);
  }
  root.add(wb.build());

  // ------------------------------------------------ rig: truss + floodlights + corner towers
  const rigY = 9.5;
  const rb = new Bag({ steel: struct, lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6, 5.5) }), black: kit.black, warm: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.6, 0.9) }) });
  const truss = (ax, az, bx, bz, y) => {
    const L = Math.hypot(bx - ax, bz - az), ang = Math.atan2(bz - az, bx - ax), cx = (ax + bx) / 2, cz = (az + bz) / 2;
    for (const [oy, oz] of [[0.25, 0.25], [0.25, -0.25], [-0.25, 0.25], [-0.25, -0.25]]) {
      const ox = -Math.sin(ang) * oz, ozz = Math.cos(ang) * oz;
      rb.add('steel', cylGeo(0.035, 0.035, L, 6), mat4(cx + ox, y + oy, cz + ozz, 0, -ang, Math.PI / 2));
    }
    const n = Math.round(L / 0.6);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n - 0.5, px = cx + Math.cos(ang) * f * L, pz = cz + Math.sin(ang) * f * L;
      for (const oz of [0.25, -0.25]) rb.add('steel', cylGeo(0.015, 0.015, 0.7, 4), mat4(px - Math.sin(ang) * oz, y, pz + Math.cos(ang) * oz, 0, -ang, (i & 1) ? 0.78 : -0.78));
    }
  };
  const R0 = 7.2;
  truss(-R0, -R0, R0, -R0, rigY); truss(-R0, R0, R0, R0, rigY); truss(-R0, -R0, -R0, R0, rigY); truss(R0, -R0, R0, R0, rigY);
  truss(-R0, 0, R0, 0, rigY); truss(0, -R0, 0, R0, rigY);
  // corner towers
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = sx * (HALF + 1.6), z = sz * (HALF + 1.6);
    for (const [ox, oz] of [[0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]) rb.add('steel', cylGeo(0.05, 0.05, rigY + 0.6, 6), mat4(x + ox, (rigY + 0.6) / 2, z + oz));
    for (let k = 0; k < 14; k++) rb.add('steel', cylGeo(0.02, 0.02, 0.85, 4), mat4(x, 0.4 + k * 0.68, z + 0.3, 0, 0, (k & 1) ? 0.8 : -0.8));
    truss(x, z, sx * R0, sz * R0, rigY);
  }
  // lamp housings: a 4x4 grid + perimeter, pointing down
  const lamps = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) lamps.push([-5.4 + i * 3.6, -5.4 + j * 3.6]);
  for (const [lx, lz] of lamps) {
    rb.add('black', boxGeo(0.7, 0.35, 0.7), mat4(lx, rigY - 0.45, lz));
    rb.add('lamp', new THREE.PlaneGeometry(0.56, 0.56).rotateX(Math.PI / 2), mat4(lx, rigY - 0.63, lz));
    rb.add('steel', boxGeo(0.06, 0.3, 0.8), mat4(lx - 0.36, rigY - 0.3, lz));
    rb.add('steel', boxGeo(0.06, 0.3, 0.8), mat4(lx + 0.36, rigY - 0.3, lz));
  }
  // warm side wash lamps on the towers
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) rb.add('warm', new THREE.CircleGeometry(0.3, 16), mat4(sx * (HALF + 1.2), rigY - 1.5, sz * (HALF + 1.2), 0, Math.atan2(sx, sz) + Math.PI, 0));
  const rigMesh = rb.build(false); root.add(rigMesh);

  // ------------------------------------------------ lights
  const hemi = new THREE.HemisphereLight(0x8494a8, 0x15120e, 0.42); root.add(hemi);
  const key = new THREE.DirectionalLight(0xf4f6ff, 2.6);
  key.position.set(3, 22, 5); key.target.position.set(0, 0, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 5, far: 40 });
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 3;
  root.add(key, key.target);
  const spots = [];
  const spotDefs = [[-HALF - 1.2, -HALF - 1.2, 0xffd2a0], [HALF + 1.2, HALF + 1.2, 0xffd2a0], [HALF + 1.2, -HALF - 1.2, 0xbcd4ff], [-HALF - 1.2, HALF + 1.2, 0xbcd4ff]];
  for (const [x, z, c] of spotDefs) {
    const s = new THREE.SpotLight(c, low ? 120 : 170, 32, 0.52, 0.7, 1.6);
    s.position.set(x, rigY - 1.5, z); s.target.position.set(x * 0.15, 0, z * 0.15);
    root.add(s, s.target); spots.push(s);
  }
  // haze shafts under the lamps (additive cones)
  const shafts = [];
  if (!low) {
    const coneMat = (k) => new THREE.ShaderMaterial({ uniforms: { uCol: { value: new THREE.Color(0.75, 0.8, 0.9) }, uK: { value: k }, uH: { value: rigY - 0.7 }, uTime: { value: 0 } }, vertexShader: coneVS, fragmentShader: coneFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const cm = coneMat(0.05);
    const cg = new THREE.CylinderGeometry(0.3, 2.2, rigY - 0.7, 20, 1, true);
    for (const [lx, lz] of lamps) {
      const c = new THREE.Mesh(cg, cm); c.position.set(lx, (rigY - 0.7) / 2, lz); c.renderOrder = 5; root.add(c); shafts.push(c);
    }
  }
  // floor mist: drifting sprites, low and thin
  const mist = new THREE.Group(); root.add(mist);
  if (!low) {
    const sm = new THREE.SpriteMaterial({ map: softSprite('smoke'), color: 0x8a93a0, transparent: true, opacity: 0.05, depthWrite: false });
    const R = prng(8);
    for (let i = 0; i < 26; i++) { const s = new THREE.Sprite(sm); s.scale.set(5 + R() * 4, 1.4 + R(), 1); s.position.set((R() - 0.5) * 16, 0.5 + R() * 0.8, (R() - 0.5) * 16); s.userData.v = (R() - 0.5) * 0.15; mist.add(s); }
  }

  // ------------------------------------------------ surroundings: tiered stands with a dim crowd, LED boards
  const sb = new Bag({ con: new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.95 }), seat: new THREE.MeshStandardMaterial({ color: 0x2a0d0d, roughness: 0.8 }) });
  for (let side = 0; side < 4; side++) {
    for (let k = 0; k < 9; k++) {
      const d = 13 + k * 0.9, y = 0.6 + k * 0.6, L = 2 * d;
      const ry = side * Math.PI / 2;
      const m = new THREE.Matrix4().makeRotationY(ry).multiply(mat4(0, y / 2, d, 0, 0, 0));
      sb.add('con', boxGeo(L, y, 0.9), m);
      sb.add('seat', boxGeo(L * 0.98, 0.18, 0.4), new THREE.Matrix4().makeRotationY(ry).multiply(mat4(0, y + 0.09, d - 0.1)));
    }
  }
  root.add(sb.build(false));
  // crowd: instanced silhouettes (heads + shoulders), lit only by spill
  const crowdN = low ? 500 : 1400;
  const crowdGeo = new THREE.CapsuleGeometry(0.2, 0.45, 2, 6);
  const crowdMat = new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.9 });
  const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdN);
  { const R = prng(31), m = new THREE.Matrix4(), c = new THREE.Color();
    for (let i = 0; i < crowdN; i++) {
      const side = i % 4, k = Math.floor(R() * 9), d = 13 + k * 0.9 - 0.1, y = 0.6 + k * 0.6 + 0.55, o = (R() - 0.5) * 2 * d * 0.95;
      m.makeRotationY(side * Math.PI / 2).multiply(mat4(o, y, d + (R() - 0.5) * 0.2, 0, 0, (R() - 0.5) * 0.2, 1, 0.9 + R() * 0.25, 1));
      crowd.setMatrixAt(i, m); c.setHSL(R(), 0.15, 0.08 + R() * 0.14); crowd.setColorAt(i, c);
    } }
  crowd.userData.base = []; root.add(crowd);
  // LED ad boards around the base of the stands
  const boardTex = cached('ledboard', () => {
    const c = canvas(1024, 64), g = c.getContext('2d');
    g.fillStyle = '#050505'; g.fillRect(0, 0, 1024, 64);
    g.font = '900 40px Impact, "Arial Black", sans-serif'; g.textBaseline = 'middle';
    const words = ['ROBO ARENA', '///', 'LIVE 24/7', '///', 'AI SPORTS', '///'];
    const total = words.reduce((a, w) => a + g.measureText(w).width + 28, 0);
    const k = 1024 / total; g.save(); g.scale(k, 1);
    let x = 14; for (const w of words) { g.fillStyle = w === '///' ? '#ff4b1f' : '#f2f2f2'; g.fillText(w, x, 34); x += g.measureText(w).width + 28; }
    g.restore();
    for (let y = 0; y < 64; y += 3) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y, 1024, 1); }
    return tex(c);
  });
  const boardMat = new THREE.MeshBasicMaterial({ map: boardTex, color: new THREE.Color(0.5, 0.5, 0.5), fog: true });
  boardTex.repeat.set(4, 1);
  for (let side = 0; side < 4; side++) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(24, 0.8), boardMat);
    b.position.set(0, 0.6, -12.4); b.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), side * Math.PI / 2); b.lookAt(0, 0.6, 0);
    root.add(b);
  }

  // ------------------------------------------------ hazards
  const hz = (arena.hazards || []).map(h => buildHazard(h, root, kit, low, arena));

  // ------------------------------------------------ cast/receive shadows on the static set
  floorGrp.traverse(o => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = false; } });

  let clock = 0;
  function update(t, dt) {
    clock += dt;
    for (const s of shafts) s.material.uniforms.uTime.value = clock;
    for (const s of mist.children) { s.position.x += s.userData.v * dt; if (s.position.x > 9) s.position.x = -9; if (s.position.x < -9) s.position.x = 9; }
    boardTex.offset.x = (clock * 0.03) % 1;
    for (const h of hz) h.update(t, dt, clock);
  }
  return { root, update, hazards: hz, key, spots, envMap, floorMat };
}

// ---------------------------------------------------------------- hazards
function warnLamp(bag, x, y, z) {
  bag.cyl('dark', 0.07, 0.08, 0.05, 10, x, y + 0.025, z);
  bag.cyl('amber', 0.055, 0.055, 0.08, 10, x, y + 0.09, z);
}
function stripeFrame(bag, x, z, w, d, k = 0.16, y = 0.004) {
  bag.add('stripe', stripGeo(w + 2 * k, k), mat4(x, y, z - d / 2 - k / 2));
  bag.add('stripe', stripGeo(w + 2 * k, k), mat4(x, y, z + d / 2 + k / 2));
  bag.add('stripe', stripGeo(d, k), mat4(x - w / 2 - k / 2, y, z, 0, Math.PI / 2, 0));
  bag.add('stripe', stripGeo(d, k), mat4(x + w / 2 + k / 2, y, z, 0, Math.PI / 2, 0));
}
function stripGeo(len, w) {
  const g = new THREE.PlaneGeometry(len, w); g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / w / 8, uv.getY(i));
  return g;
}

function buildHazard(h, root, kit, low, arena) {
  const g = new THREE.Group(); g.name = 'hazard:' + h.id; root.add(g);
  const [x, y, z] = h.pos || [0, 0, 0], [w, hh, d] = h.dims || [1, 1, 1];
  const amber = new THREE.MeshStandardMaterial({ color: 0x110800, emissive: 0xff9a10, emissiveIntensity: 0.2 });
  const stripeTex = hazardTexture(); stripeTex.repeat.set(1, 1);
  const stripeMat = new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.8, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -1 });
  const M = { steel: kit.steel, dark: kit.darkSteel, chrome: kit.chrome, blade: kit.blade, black: kit.black, amber, stripe: stripeMat, rubber: kit.rubber, copper: kit.copper };
  const st = { state: 'idle', since: 0, kind: h.kind, h, pos: new THREE.Vector3(x, y, z) };
  const flash = (t, since, hz = 6) => (Math.sin((t - since) * hz * Math.PI * 2) > 0 ? 1 : 0.08);
  let upd = () => {};

  if (h.kind === 'pit') {
    const b = new Bag(M);
    stripeFrame(b, x, z, w, d, 0.22);
    // rim lip (steel angle) + lit edge strips
    for (const [ox, oz, lw, ld] of [[0, -d / 2 - 0.02, w + 0.08, 0.04], [0, d / 2 + 0.02, w + 0.08, 0.04], [-w / 2 - 0.02, 0, 0.04, d], [w / 2 + 0.02, 0, 0.04, d]]) b.box('steel', lw, 0.03, ld, x + ox, 0.012, z + oz);
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) warnLamp(b, x + cx * (w / 2 + 0.35), 0, z + cz * (d / 2 + 0.35));
    g.add(b.build());
    const edgeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.5, 0.1) });
    const eb = new Bag({ e: edgeMat });
    for (const [ox, oz, lw, ld] of [[0, -d / 2 + 0.02, w, 0.035], [0, d / 2 - 0.02, w, 0.035], [-w / 2 + 0.02, 0, 0.035, d], [w / 2 - 0.02, 0, 0.035, d]]) eb.box('e', lw, 0.012, ld, x + ox, 0.03, z + oz);
    const edges = eb.build(false); g.add(edges);
    // shaft walls + glowing grate at the bottom
    const depth = hh || 2.2;
    const sb = new Bag(M);
    for (const s of [-1, 1]) { sb.box('dark', 0.05, depth, d, x + s * w / 2, -depth / 2, z); sb.box('dark', w, depth, 0.05, x, -depth / 2, z + s * d / 2); }
    for (let k = 0; k < 6; k++) sb.box('steel', w, 0.04, 0.04, x, -depth * (0.15 + k * 0.14), z - d / 2 + 0.05);
    g.add(sb.build(false));
    const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.35, 0.05) });
    const bottom = new THREE.Mesh(new THREE.PlaneGeometry(w, d), glowMat); bottom.rotation.x = -Math.PI / 2; bottom.position.set(x, -depth + 0.02, z); g.add(bottom);
    const gb = new Bag(M); for (let k = 0; k < 9; k++) gb.box('black', 0.05, 0.08, d, x - w / 2 + (k + 0.5) * w / 9, -depth + 0.07, z); g.add(gb.build(false));
    const pl = new THREE.PointLight(0xff4010, 0, 7, 1.6); pl.position.set(x, -0.4, z); g.add(pl);
    // hatch: two flaps hinged on the x edges
    const flaps = [];
    for (const s of [-1, 1]) {
      const hinge = new THREE.Group(); hinge.position.set(x + s * w / 2, -0.01, z); g.add(hinge);
      const fbag = new Bag(M);
      fbag.box('steel', w / 2 - 0.01, 0.04, d - 0.02, -s * (w / 4), -0.02, 0);
      for (let k = 0; k < 4; k++) fbag.box('dark', 0.03, 0.01, d - 0.1, -s * (0.15 + k * w / 9), 0.002, 0);
      fbag.boltRow('chrome', [-s * 0.08, 0.002, -d / 2 + 0.1], [-s * 0.08, 0.002, d / 2 - 0.1], 6, 0.015, 'y', 1);
      const fm = fbag.build(); hinge.add(fm);
      // painted warning chevrons on top of the flap
      const chev = new THREE.Mesh(stripGeo(d - 0.2, 0.25), stripeMat); chev.rotation.y = Math.PI / 2; chev.position.set(-s * (w / 2 - 0.2), 0.003, 0); hinge.add(chev);
      flaps.push({ hinge, s });
    }
    upd = (t) => {
      const S = hazardStateAt(h, t); st.state = S.state; st.since = S.since;
      const open = S.state === 'open' ? Math.min(1, (t - S.since) / 0.7) : 0;
      const ease = open < 1 ? 1 - Math.pow(1 - open, 3) : 1;
      for (const f of flaps) f.hinge.rotation.z = f.s * ease * 1.75;
      const fl = S.state === 'warn' ? flash(t, S.since, 3) : S.state === 'open' ? 0.75 + 0.25 * Math.sin(t * 6) : 0.12;
      edgeMat.color.setRGB(3 * fl + 0.2, 0.45 * fl, 0.08 * fl);
      amber.emissiveIntensity = S.state === 'warn' ? 6 * flash(t, S.since, 3) : S.state === 'open' ? 4 * flash(t, S.since, 1.5) : 0.15;
      pl.intensity = S.state === 'open' ? 18 * ease : 0;
      glowMat.color.setRGB(2.2 * (0.3 + ease), 0.35 * (0.3 + ease), 0.05);
    };
  } else if (h.kind === 'floorsaw') {
    const along = (h.params?.axis || (w > d ? 'x' : 'z')) === 'x';
    const L = along ? w : d, n = h.params?.blades || 3;
    const b = new Bag(M);
    // slot: black recess with steel lips + stripes either side
    b.add('black', stripGeo(along ? L : 0.14, along ? 0.14 : L).rotateY(0), mat4(x, 0.003, z));
    for (const s of [-1, 1]) {
      if (along) { b.box('steel', L + 0.1, 0.02, 0.05, x, 0.008, z + s * 0.1); b.add('stripe', stripGeo(L, 0.12), mat4(x, 0.004, z + s * 0.22)); }
      else { b.box('steel', 0.05, 0.02, L + 0.1, x + s * 0.1, 0.008, z); b.add('stripe', stripGeo(L, 0.12), mat4(x + s * 0.22, 0.004, z, 0, Math.PI / 2, 0)); }
    }
    warnLamp(b, x + (along ? -L / 2 - 0.3 : 0), 0, z + (along ? 0 : -L / 2 - 0.3));
    warnLamp(b, x + (along ? L / 2 + 0.3 : 0), 0, z + (along ? 0 : L / 2 + 0.3));
    g.add(b.build());
    // the pit under the slot (dark box) so the blades are seen through it
    const blades = [];
    const r = 0.3;
    for (let i = 0; i < n; i++) {
      const o = -L / 2 + (i + 0.5) * L / n;
      const holder = new THREE.Group(); holder.position.set(x + (along ? o : 0), -r - 0.05, z + (along ? 0 : o));
      holder.rotation.y = along ? 0 : Math.PI / 2;
      const spin = new THREE.Group(); holder.add(spin);
      const sh = new THREE.Shape(); const nT = 40;
      for (let k = 0; k < nT; k++) { const a0 = k / nT * Math.PI * 2, a1 = (k + 0.7) / nT * Math.PI * 2; if (k === 0) sh.moveTo(Math.cos(a0) * r * 0.9, Math.sin(a0) * r * 0.9); else sh.lineTo(Math.cos(a0) * r * 0.9, Math.sin(a0) * r * 0.9); sh.lineTo(Math.cos(a1) * r, Math.sin(a1) * r); }
      const bl = new THREE.Mesh(extrudeShape(sh, 0.012, 0, 8), kit.blade); bl.castShadow = true; spin.add(bl);
      const hub = new THREE.Mesh(cylGeo(0.06, 0.06, 0.03, 12).rotateX(Math.PI / 2), kit.darkSteel); spin.add(hub);
      g.add(holder); blades.push({ holder, spin });
    }
    upd = (t, dt) => {
      const S = hazardStateAt(h, t); st.state = S.state; st.since = S.since;
      let up = 0;
      if (S.state === 'up') up = Math.min(1, (t - S.since) / 0.25);
      else if (S.state !== 'up') { const prevUp = (h.schedule || []).filter(s => s.t <= t && s.state === 'up').pop(); up = prevUp && S.state === 'down' ? Math.max(0, 1 - (t - S.since) / 0.4) : 0; }
      for (const B of blades) { B.holder.position.y = -r - 0.05 + up * (0.25 + 0.05); B.spin.rotation.z -= dt * 60; B.holder.visible = up > 0.001 || S.state === 'warn'; }
      st.up = up;
      amber.emissiveIntensity = S.state === 'warn' ? 6 * flash(t, S.since, 4) : S.state === 'up' ? 3 : 0.15;
    };
  } else if (h.kind === 'vent') {
    const b = new Bag(M);
    stripeFrame(b, x, z, w, d, 0.14);
    b.box('steel', w + 0.08, 0.03, 0.06, x, 0.015, z - d / 2); b.box('steel', w + 0.08, 0.03, 0.06, x, 0.015, z + d / 2);
    b.box('steel', 0.06, 0.03, d, x - w / 2, 0.015, z); b.box('steel', 0.06, 0.03, d, x + w / 2, 0.015, z);
    for (let k = 1; k < 9; k++) b.box('dark', 0.035, 0.03, d, x - w / 2 + k * w / 9, 0.012, z);
    for (let k = 1; k < 3; k++) b.box('dark', w, 0.025, 0.03, x, 0.01, z - d / 2 + k * d / 3);
    warnLamp(b, x - w / 2 - 0.3, 0, z - d / 2 - 0.3); warnLamp(b, x + w / 2 + 0.3, 0, z + d / 2 + 0.3);
    g.add(b.build());
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(w, d), glowMat); glow.rotation.x = -Math.PI / 2; glow.position.set(x, -0.08, z); g.add(glow);
    const flameMat = flameColumnMaterial();
    const col = new THREE.Group(); col.position.set(x, 0, z); g.add(col);
    const H2 = hh || 2.5;
    for (let k = 0; k < 3; k++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(w * (0.18 + k * 0.08), w * (0.42 - k * 0.06), H2 * (1 - k * 0.15), 16, 6, true), flameMat); m.position.y = H2 * (1 - k * 0.15) / 2; m.rotation.y = k; col.add(m); }
    const pl = new THREE.PointLight(0xff7a20, 0, 9, 1.4); pl.position.set(x, 1.0, z); if (!low) g.add(pl);
    upd = (t, dt, clock) => {
      const S = hazardStateAt(h, t); st.state = S.state; st.since = S.since;
      const on = S.state === 'active' ? Math.min(1, (t - S.since) / 0.2) : 0;
      flameMat.uniforms.uK.value = on * (0.85 + 0.15 * Math.sin(clock * 30));
      flameMat.uniforms.uTime.value = clock;
      col.visible = on > 0;
      const w2 = S.state === 'warn' ? (t - S.since) / 1.5 : on;
      glowMat.color.setRGB(2.5 * w2, 0.6 * w2, 0.08 * w2);
      pl.intensity = on * (20 + 6 * Math.sin(clock * 23));
      amber.emissiveIntensity = S.state === 'warn' ? 6 * flash(t, S.since, 4) : S.state === 'active' ? 4 : 0.15;
      st.on = on;
    };
  } else if (h.kind === 'forge') {
    const b = new Bag(M);
    stripeFrame(b, x, z, w, d, 0.2);
    // diagonal hatch inside the zone
    const hg = new THREE.PlaneGeometry(w, d); hg.rotateX(-Math.PI / 2);
    const hatch = cached('hatch', () => { const c = canvas(256), q = c.getContext('2d'); q.clearRect(0, 0, 256, 256); q.strokeStyle = 'rgba(240,180,20,0.32)'; q.lineWidth = 14; for (let k = -256; k < 512; k += 48) { q.beginPath(); q.moveTo(k, 0); q.lineTo(k + 256, 256); q.stroke(); } return tex(c); });
    const hatchMesh = new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ map: hatch, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1, depthWrite: false }));
    hatchMesh.position.set(x, 0.003, z); g.add(hatchMesh);
    warnLamp(b, x - w / 2 - 0.35, 0, z + d / 2 + 0.35); warnLamp(b, x + w / 2 + 0.35, 0, z - d / 2 - 0.35);
    g.add(b.build());
    // the ram: heavy block on hydraulic columns from the rig
    const ram = new THREE.Group(); g.add(ram);
    const rb = new Bag(M);
    rb.box('dark', w * 0.92, 0.5, d * 0.92, 0, 0.25, 0);
    rb.box('steel', w * 0.96, 0.12, d * 0.96, 0, 0.06, 0);
    for (let k = 0; k < 6; k++) rb.box('steel', 0.08, 0.35, d * 0.9, -w * 0.4 + k * w * 0.16, 0.6, 0);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { rb.cyl('chrome', 0.07, 0.07, 6, 12, sx * w * 0.32, 3.5, sz * d * 0.32); rb.cyl('dark', 0.14, 0.14, 2.2, 12, sx * w * 0.32, 6.0, sz * d * 0.32); }
    for (const [sx, sz] of [[-1, -1], [1, 1]]) rb.cyl('amber', 0.06, 0.06, 0.1, 10, sx * w * 0.42, 0.55, sz * d * 0.42);
    const stripeBand = new THREE.Mesh(boxGeo(w * 0.93, 0.12, d * 0.93), stripeMat); stripeBand.position.y = 0.38;
    ram.add(rb.build(), stripeBand);
    ram.position.set(x, 3.4, z);
    upd = (t) => {
      const S = hazardStateAt(h, t); st.state = S.state; st.since = S.since;
      let yb = 3.4;
      if (S.state === 'active') { const u = t - S.since; yb = u < 0.12 ? 3.4 - 3.4 * (u / 0.12) ** 2 : u < 0.3 ? 0.0 : Math.min(3.4, (u - 0.3) / 0.6 * 3.4); }
      else if (S.state === 'idle') { const u = t - S.since; yb = Math.min(3.4, 1.8 + u * 2.5); }
      else if (S.state === 'warn') yb = 3.4 + Math.sin((t - S.since) * 40) * 0.015;
      ram.position.y = yb; st.slam = S.state === 'active' && t - S.since >= 0.12 && t - S.since < 0.3;
      amber.emissiveIntensity = S.state === 'warn' ? 6 * flash(t, S.since, 4) : S.state === 'active' ? 5 : 0.2;
      hatchMesh.material.emissive?.setRGB(0, 0, 0);
    };
  } else if (h.kind === 'rasp') {
    const n = h.params?.normal || [0, 0, -1];
    const alongX = Math.abs(n[2]) > 0.5, L = alongX ? w : d;
    const b = new Bag(M);
    const ry = alongX ? 0 : Math.PI / 2;
    const ox = n[0] * 0.04, oz = n[2] * 0.04;
    b.add('steel', boxGeo(L, hh, 0.06), mat4(x - ox * 0.5 + (alongX ? 0 : -n[0] * 0.02), y, z + (alongX ? -n[2] * 0.02 : 0), 0, ry, 0));
    b.add('stripe', boxGeo(L, 0.08, 0.065), mat4(x, y + hh / 2 + 0.04, z, 0, ry, 0));
    const nS = Math.round(L / 0.16);
    for (let i = 0; i < nS; i++) for (let j = 0; j < 3; j++) {
      const o = -L / 2 + (i + 0.5) * L / nS + (j & 1) * 0.08;
      const px = x + (alongX ? o : 0) + n[0] * 0.12, pz = z + (alongX ? 0 : o) + n[2] * 0.12, py = y - hh / 2 + 0.15 + j * 0.2;
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(n[0], 0, n[2]));
      b.add('chrome', cylGeo(0.003, 0.035, 0.2, 6), new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), q, new THREE.Vector3(1, 1, 1)));
    }
    g.add(b.build());
    upd = (t) => { st.state = 'active'; };
  } else if (h.kind === 'carousel') {
    const rad = h.params?.radius || w / 2;
    const disc = new THREE.Group(); disc.position.set(x, 0.006, z); g.add(disc);
    const ct = cached('carousel', () => {
      const s = 1024, c = canvas(s), q = c.getContext('2d'), R = prng(12);
      q.fillStyle = '#4c4f53'; q.fillRect(0, 0, s, s);
      for (let k = 0; k < 6000; k++) { q.fillStyle = `rgba(${R() < 0.5 ? 0 : 200},${R() < 0.5 ? 0 : 200},${R() < 0.5 ? 0 : 200},${R() * 0.12})`; q.fillRect(R() * s, R() * s, 2, 2); }
      q.translate(s / 2, s / 2);
      for (let k = 0; k < 12; k++) { q.rotate(Math.PI / 6); q.strokeStyle = 'rgba(15,15,15,0.8)'; q.lineWidth = 4; q.beginPath(); q.moveTo(60, 0); q.lineTo(s / 2, 0); q.stroke(); }
      q.strokeStyle = 'rgba(15,15,15,0.9)'; q.lineWidth = 8; q.beginPath(); q.arc(0, 0, s * 0.3, 0, 7); q.stroke();
      q.fillStyle = 'rgba(240,180,10,0.55)';
      for (let k = 0; k < 6; k++) { q.rotate(Math.PI / 3); q.beginPath(); q.moveTo(s * 0.36, -24); q.lineTo(s * 0.42, 0); q.lineTo(s * 0.36, 24); q.lineTo(s * 0.38, 0); q.closePath(); q.fill(); }
      return tex(c);
    });
    const dm = new THREE.MeshStandardMaterial({ map: ct, roughness: 0.6, metalness: 0.8 });
    const dg = new THREE.CircleGeometry(rad, 64); dg.rotateX(-Math.PI / 2);
    const dmesh = new THREE.Mesh(dg, dm); dmesh.receiveShadow = true; disc.add(dmesh);
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 1.2, 0.1) });
    const ring = new THREE.Mesh(new THREE.RingGeometry(rad, rad + 0.05, 64).rotateX(-Math.PI / 2), ringMat); ring.position.set(x, 0.008, z); g.add(ring);
    const b = new Bag(M); for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; b.bolt('chrome', Math.cos(a) * rad * 0.92, 0.002, Math.sin(a) * rad * 0.92, 0.02, 'y', 1); }
    disc.add(b.build());
    upd = (t, dt, clock) => { disc.rotation.y = -carouselAngle(h, t); ringMat.color.setRGB(2.5 * (0.6 + 0.4 * Math.sin(clock * 3)), 1.1, 0.1); st.state = 'active'; };
  } else if (h.kind === 'plate') {
    const b = new Bag(M);
    b.box('dark', w, 0.02, d, x, 0.006, z);
    for (let k = 0; k < 7; k++) { b.box('copper', w * 0.94, 0.012, 0.03, x, 0.016, z - d * 0.45 + k * d * 0.15); b.box('copper', 0.03, 0.012, d * 0.94, x - w * 0.45 + k * w * 0.15, 0.016, z); }
    for (const [cx, cz] of [[-1, -1], [1, 1]]) warnLamp(b, x + cx * (w / 2 + 0.3), 0, z + cz * (d / 2 + 0.3));
    g.add(b.build());
    const edgeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.6, 2.5) });
    const eb = new Bag({ e: edgeMat });
    for (const s of [-1, 1]) { eb.box('e', w + 0.06, 0.02, 0.03, x, 0.012, z + s * d / 2); eb.box('e', 0.03, 0.02, d, x + s * w / 2, 0.012, z); }
    g.add(eb.build(false));
    // arcs: jittering line segments regenerated each frame while active
    const segs = 24, arcPos = new Float32Array(segs * 2 * 3 * 6);
    const arcGeo = new THREE.BufferGeometry(); arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPos, 3));
    const arcMat = new THREE.LineBasicMaterial({ color: new THREE.Color(1.5, 2.5, 6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const arcs = new THREE.LineSegments(arcGeo, arcMat); arcs.frustumCulled = false; g.add(arcs);
    const pl = new THREE.PointLight(0x5aa0ff, 0, 6, 1.5); pl.position.set(x, 0.6, z); if (!low) g.add(pl);
    const R = prng(77);
    upd = (t, dt, clock) => {
      const S = hazardStateAt(h, t); st.state = S.state; st.since = S.since;
      const on = S.state === 'active';
      const k = S.state === 'warn' ? flash(t, S.since, 5) : on ? 1 : 0.15;
      edgeMat.color.setRGB(0.2 * k + 0.05, 0.6 * k + 0.1, 2.5 * k + 0.2);
      amber.emissiveIntensity = S.state === 'warn' ? 6 * flash(t, S.since, 4) : on ? 3 : 0.15;
      arcs.visible = on;
      pl.intensity = on ? 10 + R() * 14 : 0;
      if (on) {
        let o = 0;
        for (let a = 0; a < 6; a++) {
          let px = x + (R() - 0.5) * w, pz = z + (R() - 0.5) * d, py = 0.03;
          const tx = x + (R() - 0.5) * w, tz = z + (R() - 0.5) * d;
          for (let s2 = 0; s2 < segs; s2++) {
            const f = (s2 + 1) / segs;
            const nx = px + (tx - px) / (segs - s2) + (R() - 0.5) * 0.12, nz = pz + (tz - pz) / (segs - s2) + (R() - 0.5) * 0.12, ny = 0.03 + Math.sin(f * Math.PI) * (0.15 + R() * 0.25);
            arcPos[o++] = px; arcPos[o++] = py; arcPos[o++] = pz; arcPos[o++] = nx; arcPos[o++] = ny; arcPos[o++] = nz;
            px = nx; py = ny; pz = nz;
          }
        }
        arcGeo.attributes.position.needsUpdate = true;
      }
      st.on = on;
    };
  }
  g.traverse(o => { if (o.isMesh && !o.material.transparent) { o.castShadow = h.kind === 'forge' || h.kind === 'floorsaw' || h.kind === 'rasp'; o.receiveShadow = true; } });
  st.update = (t, dt, clock) => upd(t, dt, clock);
  st.group = g;
  void arena;
  return st;
}
