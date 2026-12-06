// TENNIS-RENDER: the night-session stadium. Original design (AI Sports branding, no real venue or tournament look):
// deep-teal hard court on a graphite surround, white lines, LED boards, four floodlight masts + a roof light ring,
// stands with an instanced crowd (vertex-shader animation), umpire chair, player benches, net with sag + wobble.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COURT, netH } from './match.js';

const { BL, SV, HW, HWD, POST } = COURT;
export const STADIUM = { wallZ: 18.3, wallX: 9.9, benchX: 7.9 };
export const COLORS = { court: '#174a5c', surround: '#262b35', line: '#f4f6f2', brand: '#f2b705' };

function rng(seed) { let a = seed; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const canvasTex = (w, h, draw, srgb = true) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

function buildEnv(renderer) {
  const s = new THREE.Scene(); s.background = new THREE.Color(0x05070b);
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 9, 8.5) });
  for (const [x, z] of [[-14, -20], [14, -20], [-14, 20], [14, 20]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 3), lamp); m.position.set(x, 24, z); m.lookAt(0, 0, 0); s.add(m); }
  const ring = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2.4) });
  for (const z of [-19, 19]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(26, 0.8), ring); m.position.set(0, 20, z); m.lookAt(0, 0, 0); s.add(m); }
  const court = new THREE.Mesh(new THREE.PlaneGeometry(30, 44), new THREE.MeshBasicMaterial({ color: 0x163845 })); court.rotation.x = -Math.PI / 2; s.add(court);
  const stands = new THREE.Mesh(new THREE.CylinderGeometry(30, 22, 16, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0x15171d, side: THREE.BackSide })); stands.position.y = 8; s.add(stands);
  const pm = new THREE.PMREMGenerator(renderer); const rt = pm.fromScene(s, 0.03); pm.dispose();
  return rt.texture;
}

function brandBoard(sub, w = 2048, h = 128, bg = '#0b0d12') {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.textBaseline = 'middle';
    const big = `900 ${Math.round(h * 0.56)}px "Bahnschrift SemiBold Condensed", Impact, "Arial Black", sans-serif`;
    const small = `700 ${Math.round(h * 0.34)}px "Bahnschrift", "Segoe UI", sans-serif`;
    let x = h * 0.4, i = 0;
    while (x < w) {
      if (i % 2 === 0) {
        g.font = big; g.fillStyle = '#f4f6f2'; g.fillText('AI SPORTS', x, h * 0.52); x += g.measureText('AI SPORTS ').width;
        g.fillStyle = COLORS.brand; g.fillText('TENNIS', x, h * 0.52); x += g.measureText('TENNIS').width + h * 0.9;
      } else {
        g.font = small; g.fillStyle = '#9fb4c2'; g.fillText(sub, x, h * 0.52); x += g.measureText(sub).width + h * 0.9;
      }
      i++;
    }
    g.fillStyle = COLORS.brand; g.fillRect(0, h - 5, w, 5);
  });
}

export function buildStadium(scene, renderer, Q) {
  const low = Q.tier === 'low';
  const root = new THREE.Group(); root.name = 'stadium'; scene.add(root);
  const disposables = [];
  const env = buildEnv(renderer); scene.environment = env; scene.environmentIntensity = 0.5; disposables.push(env);
  // ---------------------------------------------------------------- sky
  const sky = new THREE.Mesh(new THREE.SphereGeometry(180, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {},
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vP; float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
      void main(){ float y = clamp(vP.y, -0.2, 1.0);
        vec3 c = mix(vec3(0.035,0.05,0.09), vec3(0.008,0.012,0.03), smoothstep(0.0, 0.7, y));
        c += vec3(0.05,0.035,0.06) * (1.0 - smoothstep(0.0, 0.25, y));
        vec3 q = floor(vP * 420.0); float s = step(0.9975, h(q)) * smoothstep(0.15, 0.5, y);
        c += vec3(0.6) * s; gl_FragColor = vec4(c, 1.0); }`,
  }));
  root.add(sky);

  // ---------------------------------------------------------------- court surface + lines
  const SX = 2 * (STADIUM.wallX + 0.1), SZ = 2 * STADIUM.wallZ;
  const surfTex = canvasTex(1024, 2048, (g, w, h) => {
    const ppm = w / SX;
    g.fillStyle = COLORS.surround; g.fillRect(0, 0, w, h);
    // the playing area (doubles court + 3.6 m run-off behind, 2.2 m beside): court colour
    const cx = w / 2, cz = h / 2;
    g.fillStyle = COLORS.court;
    g.fillRect(cx - (HWD + 2.2) * ppm, cz - (BL + 4.6) * ppm, 2 * (HWD + 2.2) * ppm, 2 * (BL + 4.6) * ppm);
    // fine grit noise
    const R = rng(7);
    for (let i = 0; i < 90000; i++) { const x = R() * w, y = R() * h, v = R(); g.fillStyle = v < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.05)'; g.fillRect(x, y, 1.5, 1.5); }
    // painted branding on the run-off behind each baseline + beside
    g.save(); g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const s of [-1, 1]) {
      g.save(); g.translate(cx, cz + s * (BL + 2.6) * ppm); g.rotate(Math.PI);
      g.font = `900 ${1.15 * ppm}px "Bahnschrift SemiBold Condensed", Impact, sans-serif`; g.fillStyle = 'rgba(244,246,242,0.82)';
      g.fillText('AI SPORTS', -0.2 * ppm, 0);
      g.restore();
    }
    for (const s of [-1, 1]) {
      g.save(); g.translate(cx + s * (HWD + 1.15) * ppm, cz); g.rotate(s * Math.PI / 2);
      g.font = `800 ${0.62 * ppm}px "Bahnschrift SemiBold Condensed", Impact, sans-serif`; g.fillStyle = 'rgba(242,183,5,0.75)';
      g.fillText('NIGHT SESSION', 0, 0); g.restore();
    }
    g.restore();
  });
  const surfMat = new THREE.MeshStandardMaterial({ map: surfTex, roughness: 0.78, metalness: 0.0, envMapIntensity: 0.4 });
  const surf = new THREE.Mesh(new THREE.PlaneGeometry(SX, SZ), surfMat); surf.rotation.x = -Math.PI / 2; surf.receiveShadow = true; root.add(surf);
  disposables.push(surfTex, surfMat, surf.geometry);
  // lines as thin planes (crisp at any distance)
  const lines = [];
  const L = (x0, z0, x1, z1, w) => { const g = new THREE.PlaneGeometry(Math.abs(x1 - x0) || w, Math.abs(z1 - z0) || w); g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, 0.004, (z0 + z1) / 2); lines.push(g); };
  const lw = 0.05;
  for (const s of [-1, 1]) {
    L(-HWD - lw / 2, s * (BL + 0.05), HWD + lw / 2, s * (BL + 0.05), 0.1);            // baselines (10 cm, outside edge)
    L(s * (HWD + lw / 2), -BL - 0.1, s * (HWD + lw / 2), BL + 0.1, lw);               // doubles sidelines
    L(s * (HW + lw / 2), -BL - 0.1, s * (HW + lw / 2), BL + 0.1, lw);                 // singles sidelines
    L(-HW, s * SV, HW, s * SV, lw);                                                    // service lines
    L(0, s * (BL - 0.05), 0, s * (BL - 0.15), lw);                                     // centre marks
  }
  L(0, -SV, 0, SV, lw);                                                                // centre service line
  const lineGeo = mergeGeometries(lines); lines.forEach(g => g.dispose());
  const lineMat = new THREE.MeshStandardMaterial({ color: COLORS.line, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  const lineMesh = new THREE.Mesh(lineGeo, lineMat); lineMesh.receiveShadow = true; root.add(lineMesh);
  disposables.push(lineGeo, lineMat);

  // ---------------------------------------------------------------- net (sagging top, mesh texture, wobble)
  const NX = 48, NY = 6;
  const netGeo = new THREE.PlaneGeometry(2 * POST, 1, NX, NY);
  const npos = netGeo.attributes.position, base = new Float32Array(npos.count * 3);
  for (let i = 0; i < npos.count; i++) {
    const x = npos.getX(i), v = npos.getY(i) + 0.5;              // 0..1 up the net
    const top = netH(x) - 0.03;
    base[i * 3] = x; base[i * 3 + 1] = v * top + 0.01; base[i * 3 + 2] = 0;
    npos.setXYZ(i, x, v * top + 0.01, 0);
  }
  const netTex = canvasTex(256, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(20,22,26,0.95)'; g.lineWidth = 2; for (let x = 0; x <= w; x += 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y <= h; y += 8) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } });
  netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping; netTex.repeat.set(2 * POST / 0.36, 1 / 0.36);
  const netMat = new THREE.MeshStandardMaterial({ map: netTex, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide, roughness: 0.9, depthWrite: true });
  const net = new THREE.Mesh(netGeo, netMat); net.castShadow = false; root.add(net);
  // tape + posts + centre strap + singles sticks
  const tapePts = []; for (let i = 0; i <= 32; i++) { const x = -POST + 2 * POST * i / 32; tapePts.push(new THREE.Vector3(x, netH(x) - 0.025, 0)); }
  const tapeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tapePts), 64, 0.028, 6); tapeGeo.scale(1, 1.15, 0.6);
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f4f0, roughness: 0.55 });
  const tape = new THREE.Mesh(tapeGeo, whiteMat); tape.castShadow = true; root.add(tape);
  const postParts = [];
  for (const s of [-1, 1]) {
    const p = new THREE.CylinderGeometry(0.045, 0.05, 1.12, 12); p.translate(s * (POST + 0.03), 0.56, 0); postParts.push(p);
    const cap = new THREE.SphereGeometry(0.05, 10, 6); cap.translate(s * (POST + 0.03), 1.12, 0); postParts.push(cap);
    const st = new THREE.CylinderGeometry(0.018, 0.018, netH(HW + 0.914), 8); st.translate(s * (HW + 0.914), netH(HW + 0.914) / 2, 0); postParts.push(st);
  }
  const strap = new THREE.BoxGeometry(0.05, COURT.NET_C, 0.012); strap.translate(0, COURT.NET_C / 2, 0.006);
  const postGeo = mergeGeometries(postParts); postParts.forEach(g => g.dispose());
  const postMat = new THREE.MeshStandardMaterial({ color: 0x1b1f27, metalness: 0.7, roughness: 0.35 });
  const posts = new THREE.Mesh(postGeo, postMat); posts.castShadow = true; root.add(posts);
  const strapM = new THREE.Mesh(strap, whiteMat); root.add(strapM);
  // net-post branding panels
  const npTex = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#0b0d12'; g.fillRect(0, 0, w, h); g.fillStyle = COLORS.brand; g.font = '900 46px Impact, sans-serif'; g.textAlign = 'center'; g.fillText('AI', w / 2, 52); g.fillStyle = '#fff'; g.font = '800 34px Impact, sans-serif'; g.fillText('SPORTS', w / 2, 98); });
  const npMat = new THREE.MeshStandardMaterial({ map: npTex, roughness: 0.5 });
  for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.95), npMat); m.position.set(s * (POST + 0.45), 0.42, 0); m.rotation.y = 0; root.add(m);
    const m2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.95), npMat); m2.position.set(s * (POST + 0.45), 0.42, 0); m2.rotation.y = Math.PI; root.add(m2); }
  disposables.push(netGeo, netTex, netMat, tapeGeo, whiteMat, postGeo, postMat, strap, npTex, npMat);
  const netWave = { t: -10, x: 0, amp: 0 };

  // ---------------------------------------------------------------- walls + LED boards
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x0d1016, roughness: 0.7, metalness: 0.2 });
  const ledBack = brandBoard('NIGHT SESSION  ·  12:00 – 18:00 UTC', 2048, 128);
  const ledSide = brandBoard('ONE DAY  ·  16 AI PLAYERS  ·  ONE CHAMPION', 2048, 96);
  const ledMatB = new THREE.MeshBasicMaterial({ map: ledBack, color: new THREE.Color(1.5, 1.5, 1.5) });
  const ledMatS = new THREE.MeshBasicMaterial({ map: ledSide, color: new THREE.Color(1.4, 1.4, 1.4) });
  ledBack.wrapS = ledSide.wrapS = THREE.RepeatWrapping;
  ledBack.repeat.set(1, 1); ledSide.repeat.set(1, 1);
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(2 * STADIUM.wallX + 1, 3.4, 0.4), wallMat); w.position.set(0, 1.7, s * (STADIUM.wallZ + 0.2)); w.receiveShadow = true; root.add(w);
    const led = new THREE.Mesh(new THREE.PlaneGeometry(2 * STADIUM.wallX - 0.6, 1.05), ledMatB); led.position.set(0, 0.62, s * (STADIUM.wallZ - 0.01)); led.rotation.y = s > 0 ? Math.PI : 0; root.add(led);
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.1, 2 * STADIUM.wallZ), wallMat); sw.position.set(s * (STADIUM.wallX + 0.15), 0.55, 0); root.add(sw);
    const led2 = new THREE.Mesh(new THREE.PlaneGeometry(2 * STADIUM.wallZ - 4, 0.8), ledMatS); led2.position.set(s * STADIUM.wallX - s * 0.01, 0.5, 0); led2.rotation.y = -s * Math.PI / 2; root.add(led2);
  }
  disposables.push(wallMat, ledBack, ledSide, ledMatB, ledMatS);

  // ---------------------------------------------------------------- stands (stepped concrete) + seats
  const standParts = [], seatsList = [];
  const R = rng(4242);
  const ROWS = low ? 14 : 20;
  // side stands (x = +-) and end stands (z = +-)
  const addTier = (axis, s) => {
    for (let r = 0; r < ROWS; r++) {
      const d = (axis === 'x' ? STADIUM.wallX + 1.2 : STADIUM.wallZ + 1.2) + r * 0.85, y = 1.2 + r * 0.5 + (r >= 11 ? 1.6 : 0);
      const len = axis === 'x' ? 2 * STADIUM.wallZ + 2 * r * 0.4 : 2 * STADIUM.wallX + 6 + 2 * r * 0.55;
      const g = new THREE.BoxGeometry(axis === 'x' ? 0.85 : len, 0.5 + y, axis === 'x' ? len : 0.85);
      g.translate(axis === 'x' ? s * d : 0, (y + 0.5) / 2 - 0.25, axis === 'x' ? 0 : s * d); standParts.push(g);
      // seats along the row
      const sp = 0.62;
      for (let u = -len / 2 + 0.4; u < len / 2 - 0.4; u += sp) {
        if (axis === 'x' && Math.abs(u) < 1.0 && r < 3) continue;                     // tunnel by the chair
        if (axis === 'z' && Math.abs(u) < 1.8 && r >= 10) continue;                    // TV camera platforms
        const fill = (r >= 11 ? 0.83 : 0.93) * (low ? 0.6 : 1);
        if (R() > fill) continue;
        seatsList.push({ x: axis === 'x' ? s * (d + 0.05) : u + (R() - 0.5) * 0.08, y: y + 0.25, z: axis === 'x' ? u + (R() - 0.5) * 0.08 : s * (d + 0.05), yaw: axis === 'x' ? (s > 0 ? -Math.PI / 2 : Math.PI / 2) : (s > 0 ? Math.PI : 0), r });
      }
    }
  };
  for (const s of [-1, 1]) { addTier('x', s); addTier('z', s); }
  const standGeo = mergeGeometries(standParts); standParts.forEach(g => g.dispose());
  const standMat = new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.9 });
  const standMesh = new THREE.Mesh(standGeo, standMat); standMesh.receiveShadow = !low; root.add(standMesh);
  disposables.push(standGeo, standMat);
  // VIP balcony fascia (brand stripe between tiers)
  const fasciaMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.15, 0.1) });
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 2 * STADIUM.wallZ + 18), fasciaMat); f.position.set(s * (STADIUM.wallX + 1.2 + 11 * 0.85 - 0.45), 1.2 + 11 * 0.5 + 0.3, 0); root.add(f);
    const f2 = new THREE.Mesh(new THREE.BoxGeometry(2 * STADIUM.wallX + 20, 0.18, 0.1), fasciaMat); f2.position.set(0, 1.2 + 11 * 0.5 + 0.3, s * (STADIUM.wallZ + 1.2 + 11 * 0.85 - 0.45)); root.add(f2);
  }
  disposables.push(fasciaMat);

  // ---------------------------------------------------------------- crowd (instanced, animated in the vertex shader)
  const crowd = buildCrowd(seatsList, low);
  root.add(crowd.mesh); disposables.push(...crowd.disposables);

  // ---------------------------------------------------------------- roof ring + floodlight masts
  const trussMat = new THREE.MeshStandardMaterial({ color: 0x20242c, metalness: 0.6, roughness: 0.4 });
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 7, 6.4) });
  const rimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.5, 2.8) });
  const roofY = 1.2 + ROWS * 0.5 + 6.5;
  const rx = STADIUM.wallX + 1.2 + ROWS * 0.85 + 1, rz = STADIUM.wallZ + 1.2 + ROWS * 0.85 + 1;
  const truss = [];
  for (const s of [-1, 1]) {
    const a = new THREE.BoxGeometry(0.6, 0.9, 2 * rz); a.translate(s * rx, roofY, 0); truss.push(a);
    const b = new THREE.BoxGeometry(2 * rx, 0.9, 0.6); b.translate(0, roofY, s * rz); truss.push(b);
    // roof overhang
    const c = new THREE.BoxGeometry(6, 0.3, 2 * rz + 6); c.translate(s * (rx + 2.6), roofY + 0.6, 0); truss.push(c);
    const d = new THREE.BoxGeometry(2 * rx + 6, 0.3, 6); d.translate(0, roofY + 0.6, s * (rz + 2.6)); truss.push(d);
  }
  const trussGeo = mergeGeometries(truss); truss.forEach(g => g.dispose());
  root.add(new THREE.Mesh(trussGeo, trussMat));
  // light strips under the ring (inside faces)
  const strips = [];
  for (const s of [-1, 1]) {
    const a = new THREE.PlaneGeometry(2 * rz - 4, 0.25); a.rotateY(-s * Math.PI / 2); a.translate(s * (rx - 0.31), roofY - 0.2, 0); strips.push(a);
    const b = new THREE.PlaneGeometry(2 * rx - 4, 0.25); if (s > 0) b.rotateY(Math.PI); b.translate(0, roofY - 0.2, s * (rz - 0.31)); strips.push(b);
  }
  const stripGeo = mergeGeometries(strips); strips.forEach(g => g.dispose());
  root.add(new THREE.Mesh(stripGeo, rimMat));
  // lamp banks on the ring: groups of panels aimed at the court
  const lamps = [];
  const bank = (x, y, z) => { for (let i = -2; i <= 2; i++) for (let j = 0; j < 2; j++) { const p = new THREE.PlaneGeometry(0.7, 0.5); const o = new THREE.Object3D(); o.position.set(x, y, z); o.lookAt(0, 0, 0); p.translate(i * 0.8, j * 0.6, 0); p.applyMatrix4(o.matrix.compose(o.position, o.quaternion, new THREE.Vector3(1, 1, 1))); lamps.push(p); } };
  for (const s of [-1, 1]) { for (const z of [-12, 0, 12]) bank(s * (rx - 0.6), roofY - 0.8, z); for (const x of [-8, 8]) bank(x, roofY - 0.8, s * (rz - 0.6)); }
  const lampGeo = mergeGeometries(lamps); lamps.forEach(g => g.dispose());
  root.add(new THREE.Mesh(lampGeo, lampMat));
  // big end screen (score) above the far stand
  const screenCv = document.createElement('canvas'); screenCv.width = 1024; screenCv.height = 384;
  const screenTex = new THREE.CanvasTexture(screenCv); screenTex.colorSpace = THREE.SRGBColorSpace;
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, color: new THREE.Color(1.3, 1.3, 1.3) });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(14, 5.25), screenMat); screen.position.set(0, roofY - 4.2, rz - 1.2); screen.rotation.y = Math.PI; root.add(screen);
  const screen2 = new THREE.Mesh(new THREE.PlaneGeometry(14, 5.25), screenMat); screen2.position.set(0, roofY - 4.2, -(rz - 1.2)); root.add(screen2);
  disposables.push(trussGeo, trussMat, stripGeo, rimMat, lampGeo, lampMat, screenTex, screenMat);
  let screenKey = '';
  function drawScreen(sc) {
    const key = JSON.stringify(sc); if (key === screenKey) return; screenKey = key;
    const g = screenCv.getContext('2d'), w = 1024, h = 384;
    g.fillStyle = '#05070b'; g.fillRect(0, 0, w, h);
    g.fillStyle = COLORS.brand; g.fillRect(0, 0, w, 8); g.fillRect(0, h - 8, w, 8);
    g.font = '900 44px "Bahnschrift SemiBold Condensed", Impact, sans-serif'; g.fillStyle = '#f4f6f2'; g.textBaseline = 'middle';
    g.fillText('AI SPORTS', 34, 46); g.fillStyle = COLORS.brand; g.fillText('TENNIS', 250, 46);
    if (!sc) return;
    for (let r = 0; r < 2; r++) {
      const y = 140 + r * 120;
      g.fillStyle = sc.colors?.[r] || '#fff'; g.fillRect(34, y - 40, 14, 80);
      g.fillStyle = '#f4f6f2'; g.font = '800 64px "Bahnschrift SemiBold Condensed", Impact, sans-serif'; g.textAlign = 'left';
      g.fillText((sc.names?.[r] || '').toUpperCase().slice(0, 16), 66, y);
      if (sc.server === r) { g.fillStyle = '#d8ff3a'; g.beginPath(); g.arc(600, y, 12, 0, 7); g.fill(); }
      g.textAlign = 'center'; g.fillStyle = '#9fb4c2';
      (sc.setCols || []).forEach((v, c) => { g.fillText(String(v[r]), 680 + c * 80, y); });
      g.fillStyle = COLORS.brand; g.fillText(sc.pts?.[r] ?? '', 940, y); g.textAlign = 'left';
    }
    screenTex.needsUpdate = true;
  }
  drawScreen(null);
  // masts in the four corners
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x2a2f38, metalness: 0.7, roughness: 0.35 });
  const mastParts = [], headParts = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = sx * (rx + 4), z = sz * (rz + 4), H = roofY + 9;
    const m = new THREE.CylinderGeometry(0.35, 0.6, H, 10); m.translate(x, H / 2, z); mastParts.push(m);
    const o = new THREE.Object3D(); o.position.set(x - sx * 0.8, H + 1.2, z - sz * 0.8); o.lookAt(0, 0, 0); o.updateMatrix();
    const frame = new THREE.BoxGeometry(5.2, 3.4, 0.4); frame.translate(0, 0, -0.25); frame.applyMatrix4(o.matrix); mastParts.push(frame);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const p = new THREE.PlaneGeometry(1.05, 0.9); p.translate(-1.8 + i * 1.2, -1.05 + j * 1.05, 0.0); p.applyMatrix4(o.matrix); headParts.push(p); }
  }
  const mastGeo = mergeGeometries(mastParts), headGeo = mergeGeometries(headParts); mastParts.forEach(g => g.dispose()); headParts.forEach(g => g.dispose());
  root.add(new THREE.Mesh(mastGeo, mastMat)); root.add(new THREE.Mesh(headGeo, lampMat));
  disposables.push(mastGeo, headGeo, mastMat);

  // ---------------------------------------------------------------- umpire chair + benches
  const chairMat = new THREE.MeshStandardMaterial({ color: 0x1b1f27, metalness: 0.5, roughness: 0.4 });
  const chairParts = [];
  const cx = POST + 0.95;
  for (const [dx, dz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) { const l = new THREE.CylinderGeometry(0.035, 0.04, 1.9, 8); l.translate(cx + dx, 0.95, dz); chairParts.push(l); }
  const plat = new THREE.BoxGeometry(0.95, 0.08, 0.95); plat.translate(cx, 1.9, 0); chairParts.push(plat);
  const seatB = new THREE.BoxGeometry(0.6, 0.08, 0.55); seatB.translate(cx + 0.1, 2.35, 0); chairParts.push(seatB);
  const back = new THREE.BoxGeometry(0.08, 0.7, 0.6); back.translate(cx + 0.42, 2.7, 0); chairParts.push(back);
  const post = new THREE.BoxGeometry(0.2, 0.45, 0.2); post.translate(cx + 0.1, 2.12, 0); chairParts.push(post);
  for (let r = 0; r < 5; r++) { const rung = new THREE.BoxGeometry(0.05, 0.04, 0.7); rung.translate(cx + 0.45, 0.35 + r * 0.35, 0); chairParts.push(rung); }
  const desk = new THREE.BoxGeometry(0.3, 0.05, 0.7); desk.translate(cx - 0.3, 2.62, 0); chairParts.push(desk);
  // benches
  for (const s of [-1, 1]) {
    const b = new THREE.BoxGeometry(0.6, 0.06, 1.9); b.translate(STADIUM.benchX + 0.25, 0.5, s * 1.9); chairParts.push(b);
    const bb = new THREE.BoxGeometry(0.08, 0.55, 1.9); bb.translate(STADIUM.benchX + 0.55, 0.8, s * 1.9); chairParts.push(bb);
    for (const z of [-0.8, 0.8]) { const l = new THREE.BoxGeometry(0.5, 0.5, 0.06); l.translate(STADIUM.benchX + 0.25, 0.25, s * 1.9 + z); chairParts.push(l); }
    const cool = new THREE.BoxGeometry(0.4, 0.45, 0.4); cool.translate(STADIUM.benchX + 0.3, 0.22, s * 3.2); chairParts.push(cool);
  }
  const chairGeo = mergeGeometries(chairParts); chairParts.forEach(g => g.dispose());
  const chair = new THREE.Mesh(chairGeo, chairMat); chair.castShadow = true; chair.receiveShadow = true; root.add(chair);
  const benchBrand = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.0, 0.1) });
  for (const s of [-1, 1]) { const st = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.08), benchBrand); st.position.set(STADIUM.benchX + 0.5, 0.95, s * 1.9); st.rotation.y = -Math.PI / 2; root.add(st); }
  // towel boxes in the back corners
  const towelMat = new THREE.MeshStandardMaterial({ color: 0xe9edf2, roughness: 0.9 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.75, 0.4), chairMat); t.position.set(sx * 5.6, 0.375, sz * (BL + 4.9)); root.add(t); const tw = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.3), towelMat); tw.position.set(sx * 5.6, 0.79, sz * (BL + 4.9)); root.add(tw); }
  disposables.push(chairGeo, chairMat, benchBrand, towelMat);

  // ---------------------------------------------------------------- lights
  const hemi = new THREE.HemisphereLight(0xb9cce8, 0x1a1f28, 0.55); root.add(hemi);
  const key = new THREE.DirectionalLight(0xfff4e6, 2.2);
  key.position.set(9, 30, -8); key.target.position.set(0, 0, 0); root.add(key); root.add(key.target);
  key.castShadow = true; key.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -11, right: 11, top: 19, bottom: -19, near: 5, far: 70 }); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.8); fill.position.set(-12, 26, 14); root.add(fill);
  const fill2 = new THREE.DirectionalLight(0xffffff, 0.6); fill2.position.set(0, 18, -30); root.add(fill2);

  return {
    root, net, crowd, key,
    netHit(t, x, amp = 1) { netWave.t = t; netWave.x = x; netWave.amp = amp; },
    setScreen: drawScreen,
    update(t, dt, excite = 0, cr = null) {
      const U = crowd.uniforms;
      U.uTime.value = t; U.uEx.value += (excite - U.uEx.value) * Math.min(1, dt * 3);
      // stand / wave / hush: exact values (the caller computes them as pure functions of time)
      U.uStand.value = cr?.stand || 0; U.uWave.value = cr?.wave || 0; U.uHush.value = cr?.hush || 0; U.uWavePh.value = cr?.wavePh || 0;
      // net wobble: a damped bulge spreading from the impact point
      const age = t - netWave.t;
      if (age >= 0 && age < 2.0 && netWave.amp > 0) {
        for (let i = 0; i < npos.count; i++) {
          const x = base[i * 3], y = base[i * 3 + 1];
          const d = Math.abs(x - netWave.x);
          const env = Math.exp(-age * 3.2) * Math.exp(-d * 0.8) * (y / 1.0);
          npos.setZ(i, netWave.amp * 0.16 * env * Math.sin(age * 22 - d * 4));
        }
        npos.needsUpdate = true; net.userData.wob = true;
      } else if (net.userData.wob) { for (let i = 0; i < npos.count; i++) npos.setZ(i, 0); npos.needsUpdate = true; net.userData.wob = false; }
    },
    dispose() { root.removeFromParent(); for (const d of disposables) d.dispose?.(); root.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); },
  };
}

// ---------------------------------------------------------------- crowd
function personGeometry() {
  const parts = [];
  const add = (g, part) => { const n = g.attributes.position.count; g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1)); parts.push(g.index ? g.toNonIndexed() : g); };
  const torso = new THREE.CylinderGeometry(0.19, 0.15, 0.5, 6, 1); torso.scale(1, 1, 0.62); torso.translate(0, 0.4, 0); add(torso, 0);
  const head = new THREE.SphereGeometry(0.095, 7, 5); head.scale(0.92, 1.12, 1); head.translate(0, 0.8, 0.02); add(head, 1);
  const legs = new THREE.BoxGeometry(0.32, 0.13, 0.42); legs.translate(0, 0.07, 0.16); add(legs, 2);
  const la = new THREE.CylinderGeometry(0.05, 0.04, 0.48, 4, 1); la.translate(0.23, 0.42, 0.05); add(la, 3);
  const ra = new THREE.CylinderGeometry(0.05, 0.04, 0.48, 4, 1); ra.translate(-0.23, 0.42, 0.05); add(ra, 4);
  for (const p of parts) for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'aPart'].includes(k)) p.deleteAttribute(k);
  return mergeGeometries(parts);
}
const SHIRTS = ['#0e0f13', '#15171d', '#1b1f2a', '#24272e', '#e9edf2', '#b9bec6', '#5b5f68', '#22324a', '#3a1748', '#b30f26', '#c99a2e', '#0c3b2e', '#f2b705', '#1d4fd0', '#d01d5a', '#30343c', '#6e1020', '#2a6bd6'];
const SKINS = ['#f1c7a8', '#d9a582', '#b77b55', '#8d5a3b', '#5e3a26', '#3f2618', '#9aa3ad', '#c9ced4'];
function buildCrowd(seats, low) {
  const geo = personGeometry();
  const n = seats.length;
  const uniforms = { uTime: { value: 0 }, uEx: { value: 0 }, uStand: { value: 0 }, uWave: { value: 0 }, uHush: { value: 0 }, uWavePh: { value: 0 } };
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime, uEx, uStand, uWave, uHush, uWavePh; attribute float aPart; attribute vec4 aSeed; attribute vec3 aSkin; varying vec3 vTint;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = aSeed.x * 6.283, ex = clamp(uEx * aSeed.y * 1.4, 0.0, 1.0);
        float calm = 1.0 - uHush * 0.9;
        float bob = (sin(uTime * (1.3 + aSeed.z) + ph) * 0.012 + ex * max(0.0, sin(uTime * 7.0 + ph)) * 0.06) * calm;
        // Mexican wave: a crest travelling round the bowl (angle of the seat around the court)
        vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        float ang = atan(ip.z, ip.x);
        float crest = uWave * pow(max(0.0, cos(ang - uWavePh)), 18.0);
        float st = max(max(ex * step(0.55, aSeed.w), step(1.0 - uStand, aSeed.w * 0.92 + 0.04)), crest);
        float stand = st * 0.32;
        transformed.y += bob + stand;
        if (aPart > 2.5) { float side = aPart < 3.5 ? 1.0 : -1.0; float up = max(ex * (0.5 + 0.5 * sin(uTime * 8.0 + ph + side)) * step(0.4, aSeed.w), max(uStand * step(0.35, aSeed.w) * (0.55 + 0.45 * sin(uTime * 6.0 + ph * 2.0 + side)), crest));
          float yy = transformed.y - 0.66 - stand - bob; transformed.y += up * (0.62 - yy) * 1.4; transformed.z += up * 0.1; }
        vTint = aPart > 0.5 && aPart < 1.5 ? aSkin : vec3(1.0);`)
      ;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTint;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= vTint;`);
  };
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  const R = rng(99);
  const seed = new Float32Array(n * 4), skin = new Float32Array(n * 3);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const s = seats[i];
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw + (R() - 0.5) * 0.3);
    const sc = 0.92 + R() * 0.16;
    m.compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(sc, sc, sc));
    mesh.setMatrixAt(i, m);
    c.set(SHIRTS[Math.floor(R() * SHIRTS.length)]).multiplyScalar(0.32 + R() * 0.22); mesh.setColorAt(i, c);
    seed[i * 4] = R(); seed[i * 4 + 1] = 0.3 + R() * 0.7; seed[i * 4 + 2] = R() * 0.6; seed[i * 4 + 3] = R();
    c.set(SKINS[Math.floor(R() * SKINS.length)]); skin[i * 3] = c.r; skin[i * 3 + 1] = c.g; skin[i * 3 + 2] = c.b;
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3));
  mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false;
  void low;
  return { mesh, uniforms, disposables: [geo, mat] };
}
