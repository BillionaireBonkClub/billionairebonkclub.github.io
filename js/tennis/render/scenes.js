// TENNIS-RENDER v2: the televised scenes around a match: locker room (player + robot coach), tunnel walk, on-court
// interview (player + interviewer + mic, crowd behind) and a press-conference variant. Original sets, AI Sports
// branding. Every scene: build() once (geometry + canvas textures), enter(opts) puts the actors in, update(t, dt, cue)
// poses them + moves the camera. Scene time t = seconds into the segment (the channel's clock), so viewers match.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tennisPose } from './strokes.js';
import { createCoach, createMic } from './coach.js';

const BRAND = '#f2b705';
const FONT_C = '"Bahnschrift SemiBold Condensed", Impact, "Arial Black", sans-serif';
const FONT = '"Bahnschrift", "Segoe UI", sans-serif';
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const lv3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const canvasTex = (w, h, draw) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.userData.cv = cv; return t; };
function brandMark(g, x, y, size, align = 'left') {
  g.textBaseline = 'middle'; g.textAlign = 'left';
  g.font = `900 ${size}px ${FONT_C}`;
  const a = 'AI SPORTS ', b = 'TENNIS', wa = g.measureText(a).width, wb = g.measureText(b).width;
  const x0 = align === 'center' ? x - (wa + wb) / 2 : x;
  g.fillStyle = '#f4f6f2'; g.fillText(a, x0, y); g.fillStyle = BRAND; g.fillText(b, x0 + wa, y);
}
const upper = (s) => String(s || '').toUpperCase();

// ------------------------------------------------------------------ shared helpers
function lights(scene, o = {}) {
  const hemi = new THREE.HemisphereLight(o.sky ?? 0xbfd0ea, o.ground ?? 0x1a1c22, o.hemi ?? 0.7); scene.add(hemi);
  const key = new THREE.DirectionalLight(o.keyCol ?? 0xfff1e0, o.key ?? 2.0);
  key.position.set(...(o.keyPos || [3, 6, 4])); key.target.position.set(...(o.keyTgt || [0, 0.8, -1])); scene.add(key, key.target);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.5, far: 20 });
  const rim = new THREE.DirectionalLight(o.rimCol ?? 0x9fc4ff, o.rim ?? 1.0); rim.position.set(...(o.rimPos || [-4, 3, -5])); scene.add(rim);
  return { hemi, key, rim };
}
function poseAth(a, s) { a.applyPose(tennisPose(s)); }
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
function headPos(a, out) { return a.bones.head.getWorldPosition(out); }
function faceYaw(from, to) { return Math.atan2(to.x - from.x, to.z - from.z); }

// a camera rig that eases between framings (scene cameras are allowed to be smooth, they are not seekable replays)
function camRig(cam) {
  const p = new THREE.Vector3(), q = new THREE.Vector3(); let fov = 35, init = false, lastKey = '';
  return {
    set(pos, tgt, f, cut, key) {
      if (!init || (cut && key !== lastKey)) { p.copy(pos); q.copy(tgt); fov = f; init = true; }
      else { p.lerp(pos, 0.08); q.lerp(tgt, 0.12); fov += (f - fov) * 0.08; }
      lastKey = key;
      cam.position.copy(p); cam.lookAt(q); if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix(); }
    },
    reset() { init = false; },
  };
}

// ------------------------------------------------------------------ the locker room
function buildBackstage(env) {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x07080b); scene.environment = env; scene.environmentIntensity = 0.35;
  const disp = [];
  const W = 12, D = 9, H = 3.6;
  // floor: dark rubber tiles with a centre logo
  const floorTex = canvasTex(1024, 768, (g, w, h) => {
    g.fillStyle = '#2a2f38'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.035)'; g.lineWidth = 2;
    for (let x = 0; x < w; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y < h; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.save(); g.translate(w / 2, h * 0.6); g.strokeStyle = 'rgba(242,183,5,0.55)'; g.lineWidth = 10; g.beginPath(); g.arc(0, 0, 150, 0, 7); g.stroke();
    g.fillStyle = 'rgba(244,246,242,0.5)'; g.font = `900 64px ${FONT_C}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('AI SPORTS', 0, -14); g.fillStyle = 'rgba(242,183,5,0.6)'; g.font = `800 40px ${FONT_C}`; g.fillText('TENNIS', 0, 42); g.restore();
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55, metalness: 0.1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.002; floor.receiveShadow = true; scene.add(floor); disp.push(floorTex, floor.geometry, floor.material);
  // walls + ceiling
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x2a303a, roughness: 0.7, metalness: 0.1, side: THREE.BackSide });
  const shell = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wallMat); shell.position.y = H / 2 - 0.004; shell.receiveShadow = true; scene.add(shell);
  disp.push(wallMat, shell.geometry);
  // wall panel seams (a thin darker grid on the side walls)
  // lockers along the back wall
  const lockerMat = new THREE.MeshStandardMaterial({ color: 0x2a303a, roughness: 0.45, metalness: 0.55 });
  const lockerTex = canvasTex(128, 512, (g, w, h) => { g.fillStyle = '#2a303a'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(0,0,0,0.5)'; for (let i = 0; i < 6; i++) g.fillRect(24, 40 + i * 14, 80, 5); for (let i = 0; i < 6; i++) g.fillRect(24, 400 + i * 14, 80, 5); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, 0, 4, h); g.fillStyle = '#0c0e12'; g.fillRect(100, 240, 10, 40); });
  lockerMat.map = lockerTex;
  const parts = [];
  const NL = 12, LW = 0.62;
  for (let i = 0; i < NL; i++) { const x = (i - (NL - 1) / 2) * LW; const b = new THREE.BoxGeometry(LW - 0.03, 2.15, 0.55); b.translate(x, 0.12 + 1.075, -D / 2 + 0.3); parts.push(b); }
  const lockers = new THREE.Mesh(mergeGeometries(parts), lockerMat); parts.forEach(p => p.dispose()); lockers.castShadow = true; lockers.receiveShadow = true; scene.add(lockers);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(NL * LW + 0.2, 0.12, 0.6), new THREE.MeshStandardMaterial({ color: 0x0d0f13, roughness: 0.6 })); plinth.position.set(0, 0.06, -D / 2 + 0.3); scene.add(plinth);
  const topCap = new THREE.Mesh(new THREE.BoxGeometry(NL * LW + 0.2, 0.06, 0.62), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.3, 0.12) })); topCap.position.set(0, 2.33, -D / 2 + 0.3); scene.add(topCap);
  disp.push(lockerMat, lockerTex, lockers.geometry, plinth.geometry, plinth.material, topCap.geometry, topCap.material);
  // the player's own locker: kit colour glow + name plate (re-drawn on enter)
  const nameTex = canvasTex(512, 128, () => {});
  const nameMat = new THREE.MeshBasicMaterial({ map: nameTex, color: new THREE.Color(1.3, 1.3, 1.3) });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), nameMat); plate.position.set(0, 2.58, -D / 2 + 0.02); scene.add(plate);
  const kitGlowMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const kitGlow = new THREE.Mesh(new THREE.BoxGeometry(LW * 2 - 0.06, 0.05, 0.02), kitGlowMat); kitGlow.position.set(0, 2.24, -D / 2 + 0.58); scene.add(kitGlow);
  // kit hanging in the open locker: a padded shirt (bevelled extrusion) on a chrome hanger, printed in the kit colours
  // (body / sleeves / collar / piping) with the player's name + number on the back (re-drawn on enter)
  const shirtTex = canvasTex(512, 512, () => {});
  shirtTex.repeat.set(1 / 0.7, 1 / 0.66); shirtTex.offset.set(0.5, 0.0);
  const shirtMat = new THREE.MeshStandardMaterial({ map: shirtTex, roughness: 0.82, metalness: 0.0 });
  const shirtShape = new THREE.Shape(); shirtShape.moveTo(-0.16, 0); shirtShape.quadraticCurveTo(0, -0.015, 0.16, 0); shirtShape.lineTo(0.17, 0.42); shirtShape.lineTo(0.27, 0.35); shirtShape.lineTo(0.33, 0.49); shirtShape.quadraticCurveTo(0.24, 0.58, 0.12, 0.62); shirtShape.quadraticCurveTo(0, 0.56, -0.12, 0.62); shirtShape.quadraticCurveTo(-0.24, 0.58, -0.33, 0.49); shirtShape.lineTo(-0.27, 0.35); shirtShape.lineTo(-0.17, 0.42); shirtShape.closePath();
  const shirtGeo = new THREE.ExtrudeGeometry(shirtShape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.014, bevelSegments: 3, curveSegments: 10 });
  { const pa = shirtGeo.attributes.position; for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), y = pa.getY(i); pa.setZ(i, pa.getZ(i) + 0.05 * Math.cos(x * 4.2) * (0.4 + 0.6 * (1 - y / 0.62)) - 0.012 * Math.sin(y * 9)); } shirtGeo.computeVertexNormals(); }
  const shirt = new THREE.Mesh(shirtGeo, shirtMat); shirt.position.set(-LW / 2, 1.3, -D / 2 + 0.56); shirt.castShadow = true; shirt.receiveShadow = true; scene.add(shirt);
  const hangerMat = new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.25, metalness: 0.9 });
  const hangerBar = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.008, 6, 24, Math.PI * 0.42), hangerMat); hangerBar.rotation.z = Math.PI / 2 - Math.PI * 0.21; hangerBar.position.set(-LW / 2, 1.62 - 0.3 + 0.24, -D / 2 + 0.58); hangerBar.scale.set(1, 1, 1); scene.add(hangerBar);
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.006, 6, 16, Math.PI * 1.4), hangerMat); hook.position.set(-LW / 2, 1.99, -D / 2 + 0.58); hook.rotation.z = -0.4; scene.add(hook);
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, LW * 0.9, 8), hangerMat); rail.rotation.z = Math.PI / 2; rail.position.set(-LW / 2, 2.02, -D / 2 + 0.58); scene.add(rail);
  disp.push(shirtTex, hangerMat, hangerBar.geometry, hook.geometry, rail.geometry);
  function drawShirt(name, c, num) {
    const g = shirtTex.userData.cv.getContext('2d'), W = 512, H = 512;
    // canvas u = x / 0.7 + 0.5, v = y / 0.66 (shape coords: x -0.35..0.35, y 0..0.66)
    const X = (x) => (x / 0.7 + 0.5) * W, Y = (y) => (1 - y / 0.66) * H;
    g.fillStyle = c.primary; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.06)'; for (let i = 0; i < W; i += 8) g.fillRect(i, 0, 3, H);      // knit
    g.fillStyle = c.secondary; g.beginPath(); g.moveTo(X(0.17), Y(0.42)); g.lineTo(X(0.35), Y(0.5)); g.lineTo(X(0.35), Y(0.66)); g.lineTo(X(0.13), Y(0.66)); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(X(-0.17), Y(0.42)); g.lineTo(X(-0.35), Y(0.5)); g.lineTo(X(-0.35), Y(0.66)); g.lineTo(X(-0.13), Y(0.66)); g.closePath(); g.fill();
    g.strokeStyle = c.accent; g.lineWidth = 10; g.beginPath(); g.moveTo(X(-0.12), Y(0.6)); g.quadraticCurveTo(X(0), Y(0.5), X(0.12), Y(0.6)); g.stroke();                       // collar
    g.lineWidth = 6; for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(X(sd * 0.16), Y(0.02)); g.lineTo(X(sd * 0.17), Y(0.42)); g.stroke(); }                               // side piping
    g.fillStyle = c.secondary; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 46px ${FONT_C}`; g.fillText(upper(name).slice(0, 12), X(0), Y(0.48));
    g.font = `900 170px ${FONT_C}`; g.lineWidth = 8; g.strokeStyle = c.accent; g.strokeText(String(num), X(0), Y(0.24)); g.fillText(String(num), X(0), Y(0.24));
    g.fillStyle = BRAND; g.font = `800 22px ${FONT_C}`; g.fillText('AI SPORTS TENNIS', X(0), Y(0.06));
    shirtTex.needsUpdate = true;
  }
  disp.push(nameTex, nameMat, plate.geometry, kitGlowMat, kitGlow.geometry, shirtMat, shirt.geometry);
  // bench in front of the lockers
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x5b3a22, roughness: 0.55 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.4, metalness: 0.7 });
  const bench = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.07, 0.48), woodMat); bench.position.set(0, 0.45, -2.95); bench.castShadow = bench.receiveShadow = true; scene.add(bench);
  const bl = []; for (const x of [-1.9, 0, 1.9]) { const l = new THREE.BoxGeometry(0.06, 0.42, 0.4); l.translate(x, 0.21, -2.95); bl.push(l); }
  const benchLegs = new THREE.Mesh(mergeGeometries(bl), metal); bl.forEach(g => g.dispose()); scene.add(benchLegs);
  // a towel + bag on the bench, water bottles
  const towel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.36), new THREE.MeshStandardMaterial({ color: 0xe9edf2, roughness: 0.95 })); towel.position.set(-0.85, 0.52, -2.95); towel.rotation.y = 0.3; scene.add(towel);
  const bagMat = new THREE.MeshStandardMaterial({ color: 0x0f1115, roughness: 0.7 });
  const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.62, 6, 12), bagMat); bag.rotation.z = Math.PI / 2; bag.position.set(-1.75, 0.66, -2.95); bag.castShadow = true; scene.add(bag);
  const bottleMat = new THREE.MeshStandardMaterial({ color: 0x2a8fd6, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.85 });
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 12), bottleMat); bottle.position.set(0.7, 0.6, -2.85); scene.add(bottle);
  const BOT = { x: 0.7, y: 0.6, z: -2.85 };
  disp.push(woodMat, metal, bench.geometry, benchLegs.geometry, towel.geometry, towel.material, bagMat, bag.geometry, bottleMat, bottle.geometry);
  // wall screens: match card (left), tactics board (right)
  const cardTex = canvasTex(1024, 576, () => {}), tacTex = canvasTex(1024, 576, () => {});
  const cardMat = new THREE.MeshBasicMaterial({ map: cardTex, color: new THREE.Color(1.15, 1.15, 1.15) }), tacMat = new THREE.MeshBasicMaterial({ map: tacTex, color: new THREE.Color(1.15, 1.15, 1.15) });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x0b0c0f, roughness: 0.3, metalness: 0.6 });
  const mkScreen = (mat, x, z, ry, w = 3.0, h = 1.69) => { const g = new THREE.Group(); const f = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.06), frameMat); const s = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); s.position.z = 0.035; g.add(f, s); g.position.set(x, 1.95, z); g.rotation.y = ry; scene.add(g); disp.push(f.geometry, s.geometry); return g; };
  mkScreen(cardMat, -W / 2 + 0.05, -1.0, Math.PI / 2);
  mkScreen(tacMat, W / 2 - 0.05, -1.2, -Math.PI / 2);
  disp.push(cardTex, tacTex, cardMat, tacMat, frameMat);
  // ceiling light strips + a warm downlight over the bench
  const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.1, 2.9) });
  const sp = []; for (const z of [-2.8, -0.5, 1.8]) { const g = new THREE.PlaneGeometry(7, 0.12); g.rotateX(Math.PI / 2); g.translate(0, H - 0.02, z); sp.push(g); }
  const strips = new THREE.Mesh(mergeGeometries(sp), stripMat); sp.forEach(g => g.dispose()); scene.add(strips);
  // brand stripe along the side walls (gold, low)
  const sideStripe = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.15, 0.1) });
  for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(D - 0.4, 0.05), sideStripe); m.position.set(s * (W / 2 - 0.01), 0.9, 0); m.rotation.y = -s * Math.PI / 2; scene.add(m); disp.push(m.geometry); }
  disp.push(stripMat, strips.geometry, sideStripe);
  const L = lights(scene, { key: 1.5, keyPos: [1.5, 3.4, 2.5], keyTgt: [0, 0.6, -2.6], hemi: 0.75, rim: 1.2, rimPos: [-3, 3, -4] });
  const down = new THREE.SpotLight(0xffe2b8, 22, 8, 0.8, 0.6, 1.4); down.position.set(0.3, H - 0.1, -1.8); down.target.position.set(0, 0.4, -2.8); scene.add(down, down.target);

  function drawCard(o) {
    const g = cardTex.userData.cv.getContext('2d'), w = 1024, h = 576;
    const bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#0b0e14'); bg.addColorStop(1, '#141923'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = BRAND; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
    brandMark(g, 48, 70, 56);
    g.fillStyle = '#9fb4c2'; g.font = `700 30px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(o.round ? upper(o.round) : 'NEXT MATCH', 48, 130);
    const names = [o.name, o.oppName].filter(Boolean);
    g.font = `900 92px ${FONT_C}`;
    g.fillStyle = o.c1 || '#fff'; g.fillRect(48, 196, 12, 96); g.fillStyle = '#f4f6f2'; g.fillText(upper(names[0] || 'PLAYER').slice(0, 18), 80, 246);
    if (names[1]) { g.fillStyle = BRAND; g.font = `800 44px ${FONT_C}`; g.fillText('VS', 80, 330); g.font = `900 92px ${FONT_C}`; g.fillStyle = o.c2 || '#888'; g.fillRect(48, 366, 12, 96); g.fillStyle = '#f4f6f2'; g.fillText(upper(names[1]).slice(0, 18), 80, 416); }
    g.fillStyle = '#6f8392'; g.font = `600 26px ${FONT}`; g.fillText('LOCKER ROOM  ·  LIVE', 48, 520);
    cardTex.needsUpdate = true;
  }
  function drawTactics(o) {
    const g = tacTex.userData.cv.getContext('2d'), w = 1024, h = 576;
    g.fillStyle = '#0a1a22'; g.fillRect(0, 0, w, h);
    g.fillStyle = BRAND; g.fillRect(0, 0, w, 8);
    g.font = `900 40px ${FONT_C}`; g.fillStyle = '#f4f6f2'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText('GAME PLAN', 40, 50);
    if (o.coachName) { g.fillStyle = '#9fb4c2'; g.font = `600 24px ${FONT}`; g.fillText('COACH  ' + upper(o.coachName), 260, 52); }
    // a court diagram with arrows
    const cx = 760, cy = 310, cw = 200, ch = 420;
    g.fillStyle = '#174a5c'; g.fillRect(cx - cw / 2, cy - ch / 2, cw, ch); g.strokeStyle = '#e9f3f2'; g.lineWidth = 3; g.strokeRect(cx - cw / 2, cy - ch / 2, cw, ch);
    g.beginPath(); g.moveTo(cx - cw / 2, cy); g.lineTo(cx + cw / 2, cy); g.moveTo(cx - cw / 2, cy - ch * 0.27); g.lineTo(cx + cw / 2, cy - ch * 0.27); g.moveTo(cx - cw / 2, cy + ch * 0.27); g.lineTo(cx + cw / 2, cy + ch * 0.27); g.moveTo(cx, cy - ch * 0.27); g.lineTo(cx, cy + ch * 0.27); g.stroke();
    g.strokeStyle = o.accent || '#38f2ff'; g.lineWidth = 6; g.setLineDash([16, 10]);
    g.beginPath(); g.moveTo(cx - 40, cy + ch / 2 - 20); g.quadraticCurveTo(cx + 120, cy, cx + cw / 2 - 20, cy - ch / 2 + 30); g.stroke();
    g.beginPath(); g.moveTo(cx + 30, cy + ch / 2 - 30); g.lineTo(cx + 10, cy + 40); g.stroke(); g.setLineDash([]);
    g.fillStyle = BRAND; g.beginPath(); g.arc(cx + cw / 2 - 20, cy - ch / 2 + 30, 10, 0, 7); g.fill();
    const lines = (o.plan && o.plan.length ? o.plan : ['Win the first strike', 'Serve wide on big points', 'Come forward on short balls', 'Stay calm under pressure']).slice(0, 4).map(keyLabel);
    g.font = `700 32px ${FONT}`;
    lines.forEach((l, i) => { const y = 140 + i * 92; g.fillStyle = BRAND; g.fillText(String(i + 1), 40, y); g.fillStyle = '#e8eef2'; wrap(g, String(l), 80, y, 520, 36); });
    tacTex.needsUpdate = true;
  }
  function wrap(g, text, x, y, maxW, lh) { const words = text.split(' '); let line = '', yy = y - lh / 2; for (const wd of words) { const t2 = line ? line + ' ' + wd : wd; if (g.measureText(t2).width > maxW && line) { g.fillText(line, x, yy); line = wd; yy += lh; } else line = t2; } g.fillText(line, x, yy); }
  function drawName(name, c) {
    const g = nameTex.userData.cv.getContext('2d'); g.fillStyle = '#0b0d12'; g.fillRect(0, 0, 512, 128); g.fillStyle = c; g.fillRect(0, 118, 512, 10);
    g.fillStyle = '#f4f6f2'; g.font = `900 72px ${FONT_C}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(upper(name).slice(0, 14), 256, 62); nameTex.needsUpdate = true;
  }

  const cam = new THREE.PerspectiveCamera(36, 16 / 9, 0.05, 60); const rig = camRig(cam);
  let player = null, coach = null;
  const _h = new THREE.Vector3();
  const SHOTS = {
    two: (t) => [[-2.3 + 0.25 * Math.sin(t * 0.11), 1.45, 1.6], [0.45, 1.05, -2.35], 34],
    wide: (t) => [[-4.7 + 0.3 * Math.sin(t * 0.07), 2.5, 3.5], [0.4, 1.0, -2.4], 50],
    player: (t) => { headPos(player, _h); return [[-0.75, 1.3, -0.45], [_h.x, _h.y - 0.22 + 0.02 * Math.sin(t * 0.5), _h.z], 26]; },
    coach: (t) => [[-1.45, 1.55, -3.2], [1.05, 1.5, -1.55], 30],
  };
  return {
    name: 'backstage', scene, camera: cam,
    enter(o, actors) {
      player = actors.player; coach = actors.coach;
      scene.add(player.group); player.group.position.set(0, 0, -2.88); player.group.rotation.set(0, 0, 0);
      if (coach) { scene.add(coach.group); coach.group.position.set(1.05, 0, -1.55); coach.group.rotation.y = faceYaw({ x: 1.05, z: -1.55 }, { x: 0, z: -2.9 }) ; }
      const c = actors.info.colours;
      kitGlowMat.color.set(c.primary).multiplyScalar(2.2);
      drawShirt(actors.info.name, { primary: c.primary, secondary: c.secondary || '#f4f6f2', accent: c.accent || BRAND }, actors.info.number || (1 + [...String(actors.info.id || 'x')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 97, 7) % 98));
      drawName(actors.info.name, c.primary);
      drawCard({ name: actors.info.name, oppName: actors.opp?.name, c1: c.primary, c2: actors.opp?.colours?.primary, round: o.round });
      drawTactics({ plan: o.plan, coachName: actors.coachInfo?.name, accent: actors.coachInfo?.colours?.accent || c.accent });
      rig.reset();
    },
    update(t, dt, cue) {
      const talkP = cue.talk === 'player' ? 1 : 0, talkC = cue.talk === 'coach' ? 1 : 0;
      // an occasional drink (every ~26 s, not while either is talking): reach the bench bottle, lift, put it back
      const ph = (t + 9) % 26, quiet = !cue.talk;
      const reach = quiet ? clamp((ph - 18) / 0.9, 0, 1) * (1 - clamp((ph - 23.2) / 0.9, 0, 1)) : 0;          // hand on the bottle
      const lift = quiet ? sm((ph - 19.1) / 0.9) * (1 - sm((ph - 21.6) / 0.9)) : 0;                // bottle up at the mouth
      let drink = null;
      if (reach > 0) {
        const bx = BOT.x / player.S, by = (BOT.y + 0.02) / player.S, bz = (BOT.z - player.group.position.z) / player.S;
        drink = { w: sm(reach), lift, LH: lv3([bx, by, bz], [0.07, 1.3, 0.26], lift) };
      }
      poseAth(player, { t, act: 'sit', talk: talkP, look: lift > 0.2 ? null : lookAt(player, coach ? coach.group.position : null, 1.55), drink, bh2: player.backhand2, lefty: player.lefty, S: player.S });
      // the bottle follows the hand while held, tilted up to drink
      if (reach > 0.95 || lift > 0) { player.bones.handL.getWorldPosition(bottle.position); bottle.position.y -= 0.02; bottle.rotation.set(-2.1 * lift, 0, 0.15 * (1 - lift)); }
      else { bottle.position.set(BOT.x, BOT.y, BOT.z); bottle.rotation.set(0, 0, 0); }
      player.setRacketVisible(false);
      coach?.update(t, talkC, { look: lookAt(coach, player.group.position, 1.25) });
      const shot = cue.shot || (cue.talk === 'coach' ? 'coach' : cue.talk === 'player' ? 'player' : autoShot(t, ['two', 'coach', 'player', 'wide', 'two']));
      const [p, q, f] = (SHOTS[shot] || SHOTS.two)(t);
      rig.set(_v.set(...p), _w.set(...q), f, true, shot);
    },
    exit() { player?.group.removeFromParent(); coach?.group.removeFromParent(); player = coach = null; },
    dispose() { for (const d of disp) d.dispose?.(); scene.traverse(o => { if (o.isMesh) { o.geometry?.dispose(); } }); },
  };
}

// TSIM plan KeyCodes -> board text (free text passes through)
const KEY_LABELS = { first_serves: 'Land the first serves', serve_wide_ad: 'Serve wide on the ad side', serve_and_volley: 'Serve and volley',
  attack_second_serve: 'Attack the second serve', target_backhand: 'Target the backhand', target_forehand: 'Target the forehand',
  extend_rallies: 'Extend the rallies', shorten_points: 'Shorten the points', net_rush: 'Rush the net', drop_shots: 'Use the drop shot',
  lob_the_rusher: 'Lob the net rusher', return_deep: 'Return deep', protect_injury: 'Protect the injury', conserve_energy: 'Conserve energy',
  big_point_nerve: 'Nerve on the big points', redirect_pace: 'Redirect their pace', heavy_topspin: 'Heavy topspin', slice_low: 'Slice it low' };
function keyLabel(k) { const s = String(k); return KEY_LABELS[s] || (/^[a-z0-9_]+$/.test(s) ? s.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : s); }

// the head look channel for an athlete: world point -> rig-local look target
function lookAt(a, P, y = 1.5) {
  if (!P) return null;
  const g = a.group, dx = P.x - g.position.x, dz = P.z - g.position.z, c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y);
  return { w: 0.8, p: [(dx * c - dz * s) / a.S, y / a.S, (dx * s + dz * c) / a.S] };
}
// automatic cutting when the channel gives no cue: hold each framing ~5 s
function autoShot(t, seq) { return seq[Math.floor(Math.max(0, t) / 5) % seq.length]; }

// ------------------------------------------------------------------ the tunnel
function buildTunnel(env) {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x030405); scene.environment = env; scene.environmentIntensity = 0.3;
  scene.fog = new THREE.Fog(0x05060a, 18, 46);
  const disp = [];
  const HW = 1.9, H = 3.1, Z0 = -42, Z1 = 6;
  const len = Z1 - Z0, zc = (Z0 + Z1) / 2;
  const floorTex = canvasTex(256, 1024, (g, w, h) => { g.fillStyle = '#14171c'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(242,183,5,0.75)'; g.fillRect(w / 2 - 4, 0, 8, h); g.fillStyle = 'rgba(255,255,255,0.03)'; for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 2); });
  floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(1, 6);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, len), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.28, metalness: 0.35 }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = zc; floor.receiveShadow = true; scene.add(floor); disp.push(floorTex, floor.geometry, floor.material);
  // walls: branded panels
  const wallTex = canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#1a1e26'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, 6, h); g.fillRect(w / 2, 0, 6, h);
    brandMark(g, w * 0.08, h * 0.42, 64); g.fillStyle = '#7d8c98'; g.font = `700 26px ${FONT}`; g.fillText('NIGHT SESSION  ·  ALL DAY. EVERY DAY.', w * 0.08, h * 0.72);
    g.fillStyle = BRAND; g.fillRect(0, h - 12, w, 6);
  });
  wallTex.wrapS = THREE.RepeatWrapping; wallTex.repeat.set(len / 7, 1);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.6, metalness: 0.15 });
  for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(len, H), wallMat); w.position.set(s * HW, H / 2, zc); w.rotation.y = -s * Math.PI / 2; w.receiveShadow = true; scene.add(w); disp.push(w.geometry); }
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, len), new THREE.MeshStandardMaterial({ color: 0x0c0e12, roughness: 0.8 })); ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H, zc); scene.add(ceil);
  disp.push(wallTex, wallMat, ceil.geometry, ceil.material);
  // light ribs every 3 m: ceiling panel + vertical bars on the walls
  const ribMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 3.0, 3.2) });
  const barMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.3, 0.15) });
  const rp = [], bp = [];
  for (let z = Z0 + 1.5; z < Z1 - 1; z += 3) {
    const c = new THREE.PlaneGeometry(HW * 1.4, 0.18); c.rotateX(Math.PI / 2); c.translate(0, H - 0.01, z); rp.push(c);
    for (const s of [-1, 1]) { const b = new THREE.PlaneGeometry(0.07, H * 0.8); b.rotateY(-s * Math.PI / 2); b.translate(s * (HW - 0.01), H * 0.45, z); bp.push(b); }
  }
  const ribs = new THREE.Mesh(mergeGeometries(rp), ribMat), bars = new THREE.Mesh(mergeGeometries(bp), barMat); rp.forEach(g => g.dispose()); bp.forEach(g => g.dispose());
  scene.add(ribs, bars); disp.push(ribMat, barMat, ribs.geometry, bars.geometry);
  // the court at the end: a blazing opening (bloom) with the stadium silhouette
  const openTex = canvasTex(512, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#9fc6ff'); gr.addColorStop(0.55, '#ffffff'); gr.addColorStop(1, '#2d8aa3'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(10,14,22,0.5)'; for (let i = 0; i < 9; i++) g.fillRect(0, h * 0.25 + i * 16, w, 6);
    g.fillStyle = 'rgba(23,74,92,0.95)'; g.fillRect(0, h * 0.82, w, h * 0.18);
  });
  const open = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, H), new THREE.MeshBasicMaterial({ map: openTex, color: new THREE.Color(2.6, 2.6, 2.6), fog: false }));
  open.position.set(0, H / 2, Z1); open.rotation.y = Math.PI; scene.add(open); disp.push(openTex, open.geometry, open.material);
  // a security/steward post halfway: rope barrier stands
  const postMat = new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.9, roughness: 0.25 });
  for (const s of [-1, 1]) for (const z of [-8, -5]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.12, 0.95, 12), postMat); p.position.set(s * (HW - 0.3), 0.47, z); p.castShadow = true; scene.add(p); disp.push(p.geometry); }
  disp.push(postMat);
  const L = lights(scene, { hemi: 0.45, key: 1.2, keyPos: [0, 6, 8], keyTgt: [0, 0, -2], rim: 0.6, rimPos: [0, 3, -20] });
  L.key.shadow.camera.left = -3; L.key.shadow.camera.right = 3; L.key.shadow.camera.top = 6; L.key.shadow.camera.bottom = -6;
  const glow = new THREE.PointLight(0xbcd8ff, 30, 16, 1.5); glow.position.set(0, 2.2, Z1 - 1.2); scene.add(glow);

  const cam = new THREE.PerspectiveCamera(36, 16 / 9, 0.05, 80); const rig = camRig(cam);
  let walkers = [], coach = null, dur = 30, follow = null;
  const START = -34, END = 3.5;
  const zAt = (t, delay) => START + (END - START) * clamp((t - delay) / (dur - delay * 0.2), 0, 1);
  return {
    name: 'tunnel', scene, camera: cam,
    enter(o, actors) {
      dur = Math.max(8, +o.dur || 30);
      walkers = [{ a: actors.player, x: actors.opp ? -0.6 : 0, delay: 0 }];
      if (actors.opp) walkers.push({ a: actors.opp, x: 0.7, delay: 2.2 });
      for (const w of walkers) scene.add(w.a.group);
      coach = actors.coach || null; if (coach) scene.add(coach.group);
      follow = walkers[0];
      rig.reset();
    },
    update(t, dt, cue) {
      for (const w of walkers) {
        const z = zAt(t, w.delay), z2 = zAt(t + 0.05, w.delay), v = (z2 - z) / 0.05;
        const a = w.a; a.group.position.set(w.x + 0.05 * Math.sin(z * 0.7), 0, z); a.group.rotation.set(0, 0, 0);
        const moving = v > 0.05;
        poseAth(a, { t: t + w.delay, act: moving ? 'walk' : 'idle', move: { lx: 0, lz: v, speed: v, dist: z - START }, look: null, bh2: a.backhand2, lefty: a.lefty, S: a.S, talk: cue.talk === 'player' && w === follow ? 0.6 : 0 });
        a.setRacketVisible(true);
      }
      if (coach) {
        const zc = Math.min(zAt(t, 0) - 1.2, -6), zc2 = Math.min(zAt(t + 0.05, 0) - 1.2, -6), vc = (zc2 - zc) / 0.05, x = -1.25;
        coach.group.position.set(x, 0, zc); coach.group.rotation.y = vc > 0.05 ? 0 : 0.15;
        coach.update(t, cue.talk === 'coach' ? 1 : 0, { move: { lx: 0, lz: vc, speed: vc, dist: zc - START } });
      }
      const pz = follow.a.group.position.z, px = follow.a.group.position.x;
      const rear = Math.min(...walkers.map(w => w.a.group.position.z));
      const shot = cue.shot || (cue.talk ? 'player' : (t < dur * 0.55 ? 'player' : 'behind'));
      if (shot === 'behind' || shot === 'wide') rig.set(_v.set(0.1, 1.8, rear - 3.6), _w.set(0, 1.45, rear + 9), 44, true, 'behind');
      else if (shot === 'coach' && coach) rig.set(_v.set(-0.6, 1.5, coach.group.position.z + 2.6), _w.set(coach.group.position.x, 1.45, coach.group.position.z), 34, true, 'coach');
      else rig.set(_v.set(px * 0.3 + 0.25, 1.48, pz + 3.3), _w.set(px, 1.3, pz), 36, true, 'front');
    },
    exit() { for (const w of walkers) w.a.group.removeFromParent(); coach?.group.removeFromParent(); walkers = []; coach = null; },
    dispose() { for (const d of disp) d.dispose?.(); scene.traverse(o => { if (o.isMesh) o.geometry?.dispose(); }); },
  };
}

// ------------------------------------------------------------------ press conference room
function buildPresser(env) {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x06070a); scene.environment = env; scene.environmentIntensity = 0.35;
  const disp = [];
  const backTex = canvasTex(2048, 1024, (g, w, h) => {
    g.fillStyle = '#0c1018'; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
      const x = c * (w / 6) + (r % 2 ? w / 12 : 0), y = r * (h / 6) + h / 12;
      if ((r + c) % 2) { g.font = `900 64px ${FONT_C}`; g.fillStyle = '#f4f6f2'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('AI SPORTS', x + 60, y); }
      else { g.font = `900 64px ${FONT_C}`; g.fillStyle = BRAND; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('TENNIS', x + 60, y); }
    }
  });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(7, 3.5), new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.7 })); back.position.set(0, 1.75, -2.2); back.receiveShadow = true; scene.add(back);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 10), new THREE.MeshStandardMaterial({ color: 0x14171d, roughness: 0.8 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  disp.push(backTex, back.geometry, back.material, floor.geometry, floor.material);
  // the table with a branded front skirt
  const skirtTex = canvasTex(1024, 256, (g, w, h) => { g.fillStyle = '#0b0d12'; g.fillRect(0, 0, w, h); g.fillStyle = BRAND; g.fillRect(0, 0, w, 8); brandMark(g, w / 2, h / 2, 96, 'center'); });
  const tableMat = new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.5 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.05, 0.85), tableMat); top.position.set(0, 0.78, -1.0); top.castShadow = top.receiveShadow = true; scene.add(top);
  const skirt = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.74), new THREE.MeshStandardMaterial({ map: skirtTex, roughness: 0.6 })); skirt.position.set(0, 0.4, -0.575); scene.add(skirt);
  disp.push(skirtTex, tableMat, top.geometry, skirt.geometry, skirt.material);
  // table mics + a water bottle + name card
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.6, roughness: 0.35 });
  for (const x of [-0.18, 0.18]) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.03, 12), dark); base.position.set(x, 0.82, -0.82); scene.add(base);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 6), dark); stem.position.set(x * 0.8, 0.98, -0.92); stem.rotation.x = -0.6; stem.rotation.z = -x * 1.2; scene.add(stem);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), dark); head.position.set(x * 0.55, 1.13, -1.03); scene.add(head);
    disp.push(base.geometry, stem.geometry, head.geometry);
  }
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 12), new THREE.MeshStandardMaterial({ color: 0x2a8fd6, roughness: 0.2, transparent: true, opacity: 0.85 })); bottle.position.set(0.75, 0.92, -0.95); scene.add(bottle);
  const cardTex = canvasTex(512, 128, () => {});
  const card = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.125), new THREE.MeshBasicMaterial({ map: cardTex })); card.position.set(-0.6, 0.87, -0.62); card.rotation.x = -0.35; scene.add(card);
  disp.push(dark, bottle.geometry, bottle.material, cardTex, card.geometry, card.material);
  lights(scene, { key: 1.8, keyPos: [1.5, 3.5, 3], keyTgt: [0, 1, -1.4], hemi: 0.6, rim: 1.4, rimPos: [-2, 3, -4] });
  const cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.05, 40); const rig = camRig(cam);
  let player = null, inter = null;
  return {
    name: 'presser', scene, camera: cam,
    enter(o, actors) {
      player = actors.player; inter = actors.interviewer;
      scene.add(player.group); player.group.position.set(0, 0.3, -1.55); player.group.rotation.set(0, 0, 0);
      scene.add(inter.group); inter.group.position.set(1.5, 0, 1.0); inter.group.rotation.y = faceYaw({ x: 1.5, z: 1.0 }, { x: 0, z: -1.5 });
      scene.add(actors.mic.group);
      const g = cardTex.userData.cv.getContext('2d'); g.fillStyle = '#f4f6f2'; g.fillRect(0, 0, 512, 128); g.fillStyle = actors.info.colours.primary; g.fillRect(0, 112, 512, 16);
      g.fillStyle = '#0b0d12'; g.font = `900 64px ${FONT_C}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(upper(actors.info.name).slice(0, 16), 256, 58); cardTex.needsUpdate = true;
      rig.reset();
    },
    update(t, dt, cue, actors) {
      const talkP = cue.talk === 'player' ? 1 : 0;
      poseAth(player, { t, act: 'sit', talk: talkP, look: lookAt(player, cue.talk === 'interviewer' ? inter.group.position : { x: 0, z: 3 }, 1.5), bh2: player.backhand2, lefty: player.lefty, S: player.S });
      player.setRacketVisible(false);
      poseInterviewer(actors, t, cue, player);
      const shot = cue.shot || (cue.talk === 'interviewer' ? 'interviewer' : cue.talk === 'player' ? 'player' : autoShot(t, ['two', 'player', 'wide']));
      if (shot === 'player') { headPos(player, _w); _w.y -= 0.25; rig.set(_v.set(0.25, 1.4, 1.6), _w, 20, true, shot); }
      else if (shot === 'interviewer') rig.set(_v.set(-0.5, 1.5, -0.2), _w.set(1.5, 1.5, 1.0), 26, true, shot);
      else if (shot === 'wide') rig.set(_v.set(2.6, 1.8, 3.8), _w.set(0, 1.0, -1.4), 34, true, shot);
      else rig.set(_v.set(0, 1.35, 3.2), _w.set(0, 1.12, -1.4), 28, true, 'two');
    },
    exit(actors) { player?.group.removeFromParent(); inter?.group.removeFromParent(); actors?.mic?.group.removeFromParent(); player = inter = null; },
    dispose() { for (const d of disp) d.dispose?.(); scene.traverse(o => { if (o.isMesh) o.geometry?.dispose(); }); },
  };
}

// the interviewer: holds the mic to whoever talks; mic oriented from the hand to the speaker's mouth (world space)
const _hp = new THREE.Vector3(), _mp = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3();
let micW = 0;
function poseInterviewer(actors, t, cue, player) {
  const inter = actors.interviewer, mic = actors.mic;
  const target = cue.talk === 'interviewer' ? 0 : 1;       // 1 = mic out to the player
  micW += (target - micW) * 0.08;
  const RH = [-0.08 + -0.04 * micW, 1.38 - 0.02 * micW + 0.01 * Math.sin(t * 1.3), 0.2 + 0.3 * micW];
  poseAth(inter, { t, act: 'idle', talk: cue.talk === 'interviewer' ? 1 : 0, look: lookAt(inter, player.group.position, 1.6), hold: { RH, RHn: [0.6, 0, 0.8], RHp: [-0.6, -1, -0.3] }, S: inter.S });
  inter.setRacketVisible(false);
  inter.bones.handR.getWorldPosition(_hp);
  const speaker = micW > 0.5 ? player : inter;
  headPos(speaker, _mp); _mp.y -= 0.08;
  _dir.subVectors(_mp, _hp).normalize();
  mic.group.position.copy(_hp).addScaledVector(_dir, -0.03);
  mic.group.quaternion.setFromUnitVectors(_up, _dir);
}

// ------------------------------------------------------------------ on-court interview (in the stadium scene)
function buildCourtInterview(mainScene) {
  const root = new THREE.Group(); root.name = 'interview'; root.visible = false; mainScene.add(root);
  // a small branded interview riser (floor mat)
  const matTex = canvasTex(512, 256, (g, w, h) => { g.fillStyle = '#0b0d12'; g.fillRect(0, 0, w, h); g.fillStyle = BRAND; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6); brandMark(g, w / 2, h / 2, 64, 'center'); });
  const mat = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.04, 1.6), new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.7 }));
  mat.position.set(-5.3, 0.02, -3.75); mat.receiveShadow = true; root.add(mat);
  const cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 400); const rig = camRig(cam);
  let player = null, inter = null;
  const PP = { x: -5.25, z: -3.1 }, IP = { x: -5.25, z: -4.4 };
  return {
    name: 'interview', scene: mainScene, camera: cam, root,
    enter(o, actors) {
      player = actors.player; inter = actors.interviewer;
      root.visible = true; root.add(player.group, inter.group, actors.mic.group);
      player.group.position.set(PP.x, 0.04, PP.z); player.group.rotation.y = faceYaw(PP, { x: -2.0, z: -4.2 });
      inter.group.position.set(IP.x, 0.04, IP.z); inter.group.rotation.y = faceYaw(IP, { x: -3.6, z: -3.0 });
      rig.reset();
    },
    update(t, dt, cue, actors) {
      poseAth(player, { t, act: 'idle', talk: cue.talk === 'player' ? 1 : 0, look: lookAt(player, cue.talk === 'player' ? { x: -1.5, z: -3.9 } : inter.group.position, 1.6), bh2: player.backhand2, lefty: player.lefty, S: player.S });
      player.setRacketVisible(true);
      poseInterviewer(actors, t, cue, player);
      const shot = cue.shot || (cue.talk === 'interviewer' ? 'interviewer' : cue.talk === 'player' ? 'player' : autoShot(t, ['two', 'wide', 'player']));
      if (shot === 'player') { headPos(player, _w); _w.y -= 0.3; rig.set(_v.set(-2.3, 1.7, -4.1), _w, 22, true, shot); }
      else if (shot === 'interviewer') { headPos(inter, _w); _w.y -= 0.3; rig.set(_v.set(-2.4, 1.7, -2.5), _w, 22, true, shot); }
      else if (shot === 'wide') rig.set(_v.set(2.0, 3.2, 0.5), _w.set(-5.3, 1.2, -3.7), 34, true, shot);
      else rig.set(_v.set(-1.3 + 0.15 * Math.sin(t * 0.1), 1.55, -3.75), _w.set(-5.3, 1.35, -3.75), 27, true, 'two');
    },
    exit(actors) { root.visible = false; player?.group.removeFromParent(); inter?.group.removeFromParent(); actors?.mic?.group.removeFromParent(); player = inter = null; },
    dispose() { root.removeFromParent(); matTex.dispose(); mat.geometry.dispose(); mat.material.dispose(); },
  };
}

export function createSceneSet(mainScene) {
  const env = mainScene.environment;
  const built = {};
  const builders = { backstage: () => buildBackstage(env), tunnel: () => buildTunnel(env), presser: () => buildPresser(env), interview: () => buildCourtInterview(mainScene) };
  return {
    get(name) { if (!built[name]) built[name] = builders[name](); return built[name]; },
    has(name) { return !!builders[name]; },
    built() { return Object.values(built); },
    dispose() { for (const s of Object.values(built)) s.dispose(); },
  };
}
export { createCoach, createMic };
