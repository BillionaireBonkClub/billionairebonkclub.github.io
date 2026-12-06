// AI SPORTS — BACKSTAGE: the fight-week prep bay (contract v2 §E).
// A separate set built far from the arena: a maintenance gantry holding the fighter while tech-crew robot arms
// weld / bolt armour on, diagnostics wall screens, a coach robot with Thai pads, cool fluorescent light with a
// corner-colour accent, haze, and handheld documentary cameras that cut on a fixed shot list.
// Everything here is a pure function of t (0..30): scrubbing and screenshots are deterministic.
//
//   const bs = createBackstage(scene)
//   bs.setFighter(fighter, corner, extra)      // redraws the screens + accent colours (cheap to call every frame)
//   const st = bs.state(t)                      // fighter/coach roots + samples, camera {pos,tgt,fov,focus,shot}
//   ...viewer poses the robots from st...
//   bs.update(t, dt, fighterRobot, coachRobot)  // arms IK, sparks, pads, screens, lights (needs posed robots)
//   bs.impactsBetween(t0, t1)                   // pad contacts for FX / SFX
import * as THREE from 'three';
import { ACTIONS } from '../sim/actions.js';
import { hazeMaterial, drawLogo, FONT } from './arena.js';

export const BACKSTAGE_ORIGIN = new THREE.Vector3(0, 0, -260);
const DUR = 30;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const lerp = (a, b, u) => a + (b - a) * u;
const lerpAngle = (a, b, u) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * u; };
const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453; return s - Math.floor(s); };
const strHash = (s) => { let h = 7; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

// ---------------------------------------------------------------- set layout (local coords; fighter on the gantry faces +Z)
const G = { x: 0, z: 0 };            // gantry spot
const P = { x: 2.35, z: 1.95 };      // pad-work spot (striker)
const C = { x: 3.55, z: 2.2 };       // coach
const YAW_PADS = Math.atan2(C.x - P.x, C.z - P.z);
const STARE_CAM = { x: 2.05, y: 1.62, z: 4.15 };
const YAW_STARE = Math.atan2(STARE_CAM.x - P.x, STARE_CAM.z - P.z);

// pad combos by style
const COMBOS = {
  base: [['jab', 'cross'], ['jab', 'cross', 'hook'], ['body_kick'], ['jab', 'jab', 'cross'], ['hook', 'rear_hook'], ['teep'], ['jab', 'cross', 'head_kick'], ['uppercut', 'hook', 'cross'], ['elbow', 'rear_hook']],
  kick: [['jab', 'body_kick'], ['teep', 'cross', 'head_kick'], ['jab', 'cross', 'body_kick'], ['spinning_back_kick'], ['head_kick'], ['jab', 'side_kick']],
  kung_fu: [['palm_strike', 'palm_strike', 'side_kick'], ['spinning_hook_kick'], ['jab', 'palm_strike', 'axe_kick'], ['side_kick', 'side_kick'], ['palm_strike', 'cross', 'tornado_kick']],
  punch: [['jab', 'cross', 'hook', 'cross'], ['overhand'], ['jab', 'uppercut', 'hook'], ['hook', 'hook', 'rear_hook']],
};
const PAD_TARGET = { body_kick: 'body', teep: 'body', spinning_back_kick: 'body', side_kick: 'body' };
const SB_TECHS = ['jab', 'cross', 'hook', 'jab', 'body_kick', 'cross', 'uppercut', 'teep', 'feint', 'head_kick', 'jab', 'rear_hook'];

function shadowboxAction(t, seed) {
  const period = 1.15 + seed * 0.13, tt = t + seed * 3.1;
  const k = Math.floor(tt / period), u0 = tt - k * period;
  const tech = SB_TECHS[(k * 7 + seed * 5) % SB_TECHS.length];
  const dur = ACTIONS[tech].dur;
  return (u0 < dur && k % 4 !== 3) ? { tech, u: u0 / dur, target: ACTIONS[tech].target?.[0] || 'head', outcome: 'missed' } : null;
}

// ---------------------------------------------------------------- canvas helpers
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function ctex(c, srgb = true) { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
const rgbStr = (c, a = 1) => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;

function concreteCanvas(w, h, seed, base = 58) {
  const [c, g] = canvas(w, h);
  const img = g.createImageData(w, h), d = img.data;
  // value noise, 3 octaves
  const N = (x, y, s) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const h00 = hash(xi + s, yi), h10 = hash(xi + 1 + s, yi), h01 = hash(xi + s, yi + 1), h11 = hash(xi + 1 + s, yi + 1); const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); return lerp(lerp(h00, h10, u), lerp(h01, h11, u), v); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = N(x / 90, y / 90, seed) * 0.55 + N(x / 23, y / 23, seed + 9) * 0.3 + N(x / 5, y / 5, seed + 17) * 0.15;
    const v = base + (n - 0.5) * 34 + (hash(x, y + seed) - 0.5) * 10;
    const i = (y * w + x) * 4; d[i] = v; d[i + 1] = v + 1; d[i + 2] = v + 4; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return [c, g];
}
function hazardStripe(g, x, y, w, h, step = 26) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = '#d9a514'; g.fillRect(x, y, w, h);
  g.fillStyle = '#121212';
  for (let k = -h; k < w + h; k += step * 2) { g.beginPath(); g.moveTo(x + k, y + h); g.lineTo(x + k + step, y + h); g.lineTo(x + k + step + h, y); g.lineTo(x + k + h, y); g.fill(); }
  g.restore();
}

// ---------------------------------------------------------------- build
export function createBackstage(scene) {
  const root = new THREE.Group(); root.name = 'backstage'; root.position.copy(BACKSTAGE_ORIGIN); root.visible = false;
  scene.add(root);
  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };
  const accent = new THREE.Color(0xff2a3c);

  // ---- materials
  const M = {
    steel: keep(new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.45, metalness: 0.85 })),
    darkSteel: keep(new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.55, metalness: 0.7 })),
    paint: keep(new THREE.MeshStandardMaterial({ color: 0xaeb4bb, roughness: 0.42, metalness: 0.2 })),
    yellow: keep(new THREE.MeshStandardMaterial({ color: 0xd8a315, roughness: 0.5, metalness: 0.2 })),
    rubber: keep(new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.9, metalness: 0 })),
    accent: keep(new THREE.MeshStandardMaterial({ color: 0x220306, emissive: accent.clone(), emissiveIntensity: 2.6, roughness: 0.4 })),
    accentPaint: keep(new THREE.MeshStandardMaterial({ color: accent.clone(), roughness: 0.35, metalness: 0.4 })),
    tube: keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.6, 4.0) })),
    tubeDim: keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.8, 2.0) })),
    housing: keep(new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.6, metalness: 0.5 })),
    cable: keep(new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.6, metalness: 0.1 })),
    pad: keep(new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.55, metalness: 0.05 })),
    padFace: keep(new THREE.MeshStandardMaterial({ color: 0x8f0d1f, roughness: 0.45, metalness: 0.05 })),
  };
  const add = (geo, mat, x, y, z, ry = 0, parent = root, rx = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  };

  // ---- floor (concrete, painted bay markings — redrawn per corner) + rough map
  const [floorC, floorG] = canvas(2048, 2048);
  const [fBase] = concreteCanvas(512, 512, 3, 70);
  const floorTex = keep(ctex(floorC));
  const [rC] = concreteCanvas(512, 512, 11, 150);
  const roughTex = keep(ctex(rC, false)); roughTex.wrapS = roughTex.wrapT = THREE.RepeatWrapping; roughTex.repeat.set(3, 3);
  const FLOOR_W = 18;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR_W, FLOOR_W), keep(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.82, roughnessMap: roughTex, metalness: 0.0 })));
  floor.rotation.x = -Math.PI / 2; floor.position.set(1.5, 0, 2.5); floor.receiveShadow = true; root.add(floor);
  const fx2px = (x) => ((x - (1.5 - FLOOR_W / 2)) / FLOOR_W) * 2048, fz2px = (z) => ((z - (2.5 - FLOOR_W / 2)) / FLOOR_W) * 2048;
  function drawFloor(colCss, label) {
    const g = floorG;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) g.drawImage(fBase, x * 512, y * 512);
    // expansion joints
    g.strokeStyle = 'rgba(10,10,12,0.55)'; g.lineWidth = 3;
    for (let k = 0; k <= 2048; k += 2048 / 6) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 2048); g.stroke(); g.beginPath(); g.moveTo(0, k); g.lineTo(2048, k); g.stroke(); }
    // oil stains / scuffs
    for (let k = 0; k < 26; k++) { const x = hash(k, 1) * 2048, y = hash(k, 2) * 2048, r = 20 + hash(k, 3) * 90; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(8,8,10,0.38)'); gr.addColorStop(1, 'rgba(8,8,10,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    // gantry footprint: hazard border
    const gx0 = fx2px(G.x - 1.35), gx1 = fx2px(G.x + 1.35), gz0 = fz2px(G.z - 1.0), gz1 = fz2px(G.z + 1.05), s = 18;
    hazardStripe(g, gx0, gz0, gx1 - gx0, s); hazardStripe(g, gx0, gz1 - s, gx1 - gx0, s);
    g.save(); g.translate(gx0, gz0); g.rotate(Math.PI / 2); hazardStripe(g, 0, -s, gz1 - gz0, s); g.restore();
    g.save(); g.translate(gx1 + s, gz0); g.rotate(Math.PI / 2); hazardStripe(g, 0, -s, gz1 - gz0, s); g.restore();
    // bay number stencil
    g.save(); g.fillStyle = 'rgba(225,228,232,0.62)'; g.font = `900 150px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.translate(fx2px(-0.2), fz2px(1.75)); g.fillText(label, 0, 0); g.restore();
    // corner-colour lane to the pad area
    g.fillStyle = colCss; g.globalAlpha = 0.75;
    g.fillRect(fx2px(-2.6), fz2px(3.05), fx2px(5.6) - fx2px(-2.6), 14);
    g.fillRect(fx2px(-2.6), fz2px(3.2), fx2px(5.6) - fx2px(-2.6), 5);
    g.globalAlpha = 1;
    floorTex.needsUpdate = true;
  }

  // ---- gym mat under the pad area
  const [matC, matG] = canvas(512, 512);
  const matTex = keep(ctex(matC));
  const gymMat = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.035, 2.6), keep(new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.85 })));
  gymMat.position.set((P.x + C.x) / 2, 0.0175, (P.z + C.z) / 2); gymMat.rotation.y = YAW_PADS - Math.PI / 2; gymMat.receiveShadow = true; root.add(gymMat);
  function drawMat(colCss) {
    const g = matG; g.fillStyle = '#121316'; g.fillRect(0, 0, 512, 512);
    for (let k = 0; k < 4000; k++) { g.fillStyle = `rgba(255,255,255,${hash(k, 5) * 0.03})`; g.fillRect(hash(k, 6) * 512, hash(k, 7) * 512, 2, 2); }
    g.strokeStyle = colCss; g.lineWidth = 16; g.strokeRect(14, 14, 484, 484);
    g.globalAlpha = 0.85; drawLogo(g, 150, 210, 90, { color: '#e8edf3' }); g.globalAlpha = 1;
    matTex.needsUpdate = true;
  }

  // ---- walls + ceiling
  const [wallC] = concreteCanvas(512, 512, 23, 64);
  const wallTex = keep(ctex(wallC)); wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping; wallTex.repeat.set(4, 1.4);
  const wallMat = keep(new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.92, color: 0x9aa3ad }));
  const backWall = add(new THREE.BoxGeometry(14, 4.6, 0.3), wallMat, 1.0, 2.3, -2.75);
  backWall.castShadow = false;
  const sideWall = add(new THREE.BoxGeometry(0.3, 4.6, 10), wallMat, -4.9, 2.3, 2.2);
  sideWall.castShadow = false;
  // wall panel seams + a painted dado band in the corner colour
  const seamGeo = new THREE.BoxGeometry(0.04, 4.6, 0.04);
  for (let x = -5; x <= 7; x += 2.4) add(seamGeo, M.darkSteel, x, 2.3, -2.58).castShadow = false;
  const dado = add(new THREE.BoxGeometry(14, 0.06, 0.02), M.accent, 1.0, 0.95, -2.59); dado.castShadow = false;
  const dado2 = add(new THREE.BoxGeometry(0.02, 0.06, 10), M.accent, -4.74, 0.95, 2.2); dado2.castShadow = false;
  // wall stencil (corner)
  const [stC, stG] = canvas(1024, 160);
  const stTex = keep(ctex(stC));
  const stencil = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.72), keep(new THREE.MeshStandardMaterial({ map: stTex, transparent: true, roughness: 0.9 })));
  stencil.position.set(-0.2, 3.62, -2.59); root.add(stencil);
  function drawStencil(text, colCss) {
    stG.clearRect(0, 0, 1024, 160); stG.font = `900 62px ${FONT}`; stG.textBaseline = 'middle'; stG.textAlign = 'left';
    stG.fillStyle = 'rgba(230,233,236,0.78)'; stG.fillText('PREP BAY', 20, 84);
    const w = stG.measureText('PREP BAY').width; stG.fillStyle = colCss; stG.fillText(text, 40 + w, 84);
    stTex.needsUpdate = true;
  }
  const ceil = add(new THREE.BoxGeometry(16, 0.2, 13), keep(new THREE.MeshStandardMaterial({ color: 0x0b0c0f, roughness: 0.95 })), 1.5, 4.7, 2.0);
  ceil.castShadow = false;
  // I-beams
  for (let x = -3.6; x <= 6.5; x += 2.6) { add(new THREE.BoxGeometry(0.22, 0.34, 13), M.darkSteel, x, 4.43, 2.0).castShadow = false; }
  // cable tray along the back wall
  add(new THREE.BoxGeometry(12, 0.1, 0.4), M.steel, 1.0, 3.95, -2.35).castShadow = false;
  // pillars on the open side
  for (const [x, z] of [[6.4, -1.8], [6.4, 3.4], [6.4, 8.0]]) { add(new THREE.BoxGeometry(0.42, 4.6, 0.42), M.darkSteel, x, 2.3, z); hazardPillar(x, z); }
  function hazardPillar(x, z) {
    const [c, g] = canvas(64, 256); hazardStripe(g, 0, 0, 64, 256, 20);
    const m = keep(new THREE.MeshStandardMaterial({ map: keep(ctex(c)), roughness: 0.6 }));
    add(new THREE.BoxGeometry(0.44, 1.0, 0.44), m, x, 0.5, z);
  }

  // ---- fluorescent fixtures (emissive tubes for the bloom) + haze shafts
  const tubeGeo = new THREE.BoxGeometry(1.5, 0.035, 0.05), fixGeo = new THREE.BoxGeometry(1.62, 0.07, 0.3);
  const fixtures = [];
  for (const [x, z] of [[-2.4, -0.6], [0.2, -0.6], [2.8, -0.6], [-2.4, 2.3], [0.2, 2.3], [2.8, 2.3], [5.2, 2.3], [-2.4, 5.2], [2.8, 5.2]]) {
    const f = new THREE.Group(); f.position.set(x, 4.05, z); root.add(f);
    const hz = new THREE.Mesh(fixGeo, M.housing); hz.position.y = 0.06; f.add(hz);
    const tubes = [];
    for (const dz of [-0.07, 0.07]) { const t = new THREE.Mesh(tubeGeo, M.tube); t.position.set(0, 0, dz); f.add(t); tubes.push(t); }
    for (const sx of [-0.6, 0.6]) { const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.55, 4), M.darkSteel); ch.position.set(sx, 0.38, 0); f.add(ch); }
    fixtures.push({ f, tubes, x, z });
  }
  const flickerMat = keep(M.tube.clone());
  fixtures[5].tubes[1].material = flickerMat;   // the one tube that's always about to die
  const hazeMats = [];
  const hz = (x, z, r0, r1, h, col, k) => {
    const m = keep(hazeMaterial(col, k)); hazeMats.push(m);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, 32, 1, true), m);
    cone.position.set(x, 4.0 - h / 2, z); cone.renderOrder = 3; root.add(cone); return cone;
  };
  hz(0.2, -0.3, 0.35, 1.7, 3.9, 0x9fb8d8, 0.11);
  hz(2.9, 2.1, 0.35, 1.9, 3.9, 0x9fb8d8, 0.1);
  hz(-2.4, 2.3, 0.3, 1.4, 3.9, 0x8aa2c4, 0.07);
  const accentHaze = hz(-1.6, -1.6, 0.25, 1.4, 3.6, 0xff2a3c, 0.06);

  // ---- the gantry rig
  const gantry = new THREE.Group(); gantry.position.set(G.x, 0, G.z); root.add(gantry);
  const plate = add(new THREE.BoxGeometry(2.4, 0.06, 1.7), M.darkSteel, 0, 0.03, -0.05, 0, gantry);
  plate.castShadow = false;
  for (const sx of [-1.15, 1.15]) {
    add(new THREE.BoxGeometry(0.2, 3.35, 0.26), M.paint, sx, 1.68, -0.42, 0, gantry);
    add(new THREE.BoxGeometry(0.05, 3.0, 0.03), M.accent, sx + (sx < 0 ? 0.105 : -0.105), 1.68, -0.3, 0, gantry).castShadow = false;
    add(new THREE.BoxGeometry(0.42, 0.12, 0.55), M.darkSteel, sx, 0.06, -0.42, 0, gantry);
    // hydraulic rams
    add(new THREE.CylinderGeometry(0.035, 0.035, 1.4, 10), M.steel, sx * 0.86, 0.9, -0.62, 0, gantry, 0, sx * 0.22);
  }
  add(new THREE.BoxGeometry(2.55, 0.26, 0.34), M.paint, 0, 3.38, -0.42, 0, gantry);
  add(new THREE.BoxGeometry(2.3, 0.05, 0.02), M.accent, 0, 3.38, -0.24, 0, gantry).castShadow = false;
  // gantry nameplate
  const [npC, npG] = canvas(512, 96);
  const npTex = keep(ctex(npC));
  const np = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.28), keep(new THREE.MeshBasicMaterial({ map: npTex, color: new THREE.Color(1.4, 1.4, 1.4) })));
  np.position.set(0, 3.38, -0.245); gantry.add(np);
  // back spine (cable connector plate) + umbilicals
  const spine = add(new THREE.BoxGeometry(0.5, 1.2, 0.1), M.darkSteel, 0, 2.55, -0.55, 0, gantry);
  // shoulder clamps hanging from the top beam (retract at t ≈ 9.6–10.6)
  const clamps = new THREE.Group(); gantry.add(clamps);
  const clampRods = [], clampPads = [];
  for (const sx of [-1, 1]) {
    const rod = add(new THREE.CylinderGeometry(0.035, 0.035, 1.9, 10), M.steel, sx * 0.34, 2.4, -0.18, 0, clamps); clampRods.push(rod);
    const jaw = add(new THREE.BoxGeometry(0.2, 0.09, 0.3), M.paint, sx * 0.34, 1.46, -0.06, 0, clamps); clampPads.push(jaw);
    add(new THREE.BoxGeometry(0.21, 0.025, 0.31), M.accent, sx * 0.34, 1.51, -0.06, 0, clamps).castShadow = false;
  }
  const umbilicals = new THREE.Group(); gantry.add(umbilicals);
  for (let k = 0; k < 3; k++) {
    const x0 = -0.3 + k * 0.3, curve = new THREE.CatmullRomCurve3([new THREE.Vector3(x0, 3.25, -0.4), new THREE.Vector3(x0 * 0.6, 2.6, -0.55), new THREE.Vector3(x0 * 0.3, 1.75, -0.38), new THREE.Vector3(x0 * 0.25, 1.38, -0.2)]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.02, 6), M.cable); tube.castShadow = true; umbilicals.add(tube);
  }

  // ---- tech-crew robot arms (6-axis-ish: base yaw, shoulder, elbow, wrist; tool on the wrist)
  const L1 = 1.05, L2 = 0.95, SH = 0.62, TOOL = 0.26;
  function makeArm(bx, bz, tool) {
    const g = new THREE.Group(); g.position.set(bx, 0, bz); root.add(g);
    add(new THREE.CylinderGeometry(0.27, 0.32, 0.18, 24), M.darkSteel, 0, 0.09, 0, 0, g);
    add(new THREE.CylinderGeometry(0.275, 0.275, 0.03, 24), M.yellow, 0, 0.19, 0, 0, g).castShadow = false;
    const turret = new THREE.Group(); turret.position.y = 0.2; g.add(turret);
    add(new THREE.CylinderGeometry(0.2, 0.24, 0.32, 20), M.paint, 0, 0.16, 0, 0, turret);
    const shoulder = new THREE.Group(); shoulder.position.y = SH - 0.2; turret.add(shoulder);
    add(new THREE.CylinderGeometry(0.15, 0.15, 0.36, 20), M.darkSteel, 0, 0, 0, 0, shoulder, 0, Math.PI / 2);
    const upper = new THREE.Group(); shoulder.add(upper);
    add(new THREE.CapsuleGeometry(0.1, L1 - 0.12, 6, 16), M.paint, 0, L1 / 2, 0, 0, upper);
    add(new THREE.BoxGeometry(0.04, L1 * 0.5, 0.02), M.accent, 0, L1 / 2, 0.1, 0, upper).castShadow = false;
    add(new THREE.CylinderGeometry(0.02, 0.02, L1 * 0.8, 6), M.cable, 0.09, L1 / 2, -0.07, 0, upper);
    const elbow = new THREE.Group(); elbow.position.y = L1; upper.add(elbow);
    add(new THREE.CylinderGeometry(0.12, 0.12, 0.28, 18), M.darkSteel, 0, 0, 0, 0, elbow, 0, Math.PI / 2);
    add(new THREE.CapsuleGeometry(0.075, L2 - 0.1, 6, 14), M.paint, 0, L2 / 2, 0, 0, elbow);
    add(new THREE.CylinderGeometry(0.078, 0.078, 0.05, 14), M.yellow, 0, L2 * 0.82, 0, 0, elbow).castShadow = false;
    const wrist = new THREE.Group(); wrist.position.y = L2; elbow.add(wrist);
    add(new THREE.SphereGeometry(0.085, 14, 10), M.darkSteel, 0, 0, 0, 0, wrist);
    const toolG = new THREE.Group(); wrist.add(toolG);
    if (tool === 'torch') {
      add(new THREE.CylinderGeometry(0.045, 0.06, TOOL * 0.7, 12), M.steel, 0, TOOL * 0.35, 0, 0, toolG);
      add(new THREE.CylinderGeometry(0.018, 0.035, TOOL * 0.3, 10), keep(new THREE.MeshStandardMaterial({ color: 0x9a6b3a, roughness: 0.3, metalness: 1 })), 0, TOOL * 0.85, 0, 0, toolG);
    } else {
      add(new THREE.CylinderGeometry(0.07, 0.07, TOOL * 0.6, 14), M.yellow, 0, TOOL * 0.3, 0, 0, toolG);
      const bit = add(new THREE.CylinderGeometry(0.03, 0.03, TOOL * 0.4, 6), M.steel, 0, TOOL * 0.8, 0, 0, toolG);
      toolG.userData.bit = bit;
    }
    // hose from the base to the forearm (static drape)
    return { g, turret, upper, elbow, toolG, tool, bx, bz };
  }
  const ARMS = [
    { arm: makeArm(-1.4, 0.8, 'torch'), jobs: [[0.3, 2.9, 'L', 'elbow'], [3.5, 6.1, 'L', 'chest'], [6.6, 8.9, 'L', 'knee']] },
    { arm: makeArm(1.45, 0.75, 'driver'), jobs: [[0.7, 2.3, 'R', 'knee'], [2.9, 4.7, 'R', 'chest'], [5.3, 6.9, 'R', 'elbow'], [7.4, 8.9, 'R', 'pelvis']] },
    { arm: makeArm(0.75, -1.45, 'torch'), jobs: [[1.3, 4.3, 'R', 'back'], [5.0, 8.4, 'L', 'back_low']] },
  ];

  // ---- diagnostics screens (canvas)
  const screens = [];
  function makeScreen(w, h, cw, ch, x, y, z, ry, frame = true) {
    const [c, g] = canvas(cw, ch);
    const tex = keep(ctex(c));
    const grp = new THREE.Group(); grp.position.set(x, y, z); grp.rotation.y = ry; root.add(grp);
    if (frame) add(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.08), M.housing, 0, 0, -0.045, 0, grp);
    const mat = keep(new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.25, 1.25, 1.25), toneMapped: true }));
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); grp.add(scr);
    const s = { c, g, tex, grp, w: cw, h: ch, last: -1 };
    screens.push(s); return s;
  }
  const S1 = makeScreen(2.5, 1.406, 1280, 720, -2.55, 2.05, -2.55, 0);
  const S2 = makeScreen(2.5, 1.406, 1280, 720, 2.75, 2.05, -2.55, 0);
  // rolling monitor cart near the gantry
  const cart = new THREE.Group(); cart.position.set(-1.75, 0, -0.85); cart.rotation.y = 0.55; root.add(cart);
  add(new THREE.BoxGeometry(0.7, 0.05, 0.5), M.darkSteel, 0, 0.85, 0, 0, cart);
  add(new THREE.BoxGeometry(0.7, 0.05, 0.5), M.darkSteel, 0, 0.18, 0, 0, cart);
  for (const [sx, sz] of [[-0.32, -0.22], [0.32, -0.22], [-0.32, 0.22], [0.32, 0.22]]) add(new THREE.CylinderGeometry(0.015, 0.015, 0.8, 6), M.steel, sx, 0.5, sz, 0, cart);
  add(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 8), M.steel, 0, 1.1, -0.1, 0, cart);
  const S3 = makeScreen(0.82, 0.48, 640, 360, 0, 1.55, -0.07, 0, true); cart.add(S3.grp); S3.grp.position.set(0, 1.55, -0.07);
  // tablet on the tool cart
  const toolCart = new THREE.Group(); toolCart.position.set(-2.9, 0, 1.35); toolCart.rotation.y = 0.35; root.add(toolCart);
  add(new THREE.BoxGeometry(0.9, 0.85, 0.5), keep(new THREE.MeshStandardMaterial({ color: 0x8f1a22, roughness: 0.45, metalness: 0.3 })), 0, 0.5, 0, 0, toolCart);
  for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.82, 0.012, 0.01), M.steel, 0, 0.22 + k * 0.18, 0.255, 0, toolCart).castShadow = false;
  add(new THREE.BoxGeometry(0.92, 0.04, 0.52), M.darkSteel, 0, 0.94, 0, 0, toolCart);
  for (let k = 0; k < 5; k++) add(new THREE.BoxGeometry(0.04 + hash(k, 3) * 0.06, 0.03, 0.18 + hash(k, 4) * 0.12), M.steel, -0.35 + k * 0.17, 0.975, hash(k, 9) * 0.1, hash(k, 8), toolCart);
  // spare armour rack
  const rack = new THREE.Group(); rack.position.set(-4.25, 0, -1.3); rack.rotation.y = Math.PI / 2; root.add(rack);
  for (const sx of [-0.7, 0.7]) add(new THREE.BoxGeometry(0.06, 2.0, 0.06), M.steel, sx, 1.0, 0, 0, rack);
  add(new THREE.BoxGeometry(1.5, 0.05, 0.06), M.steel, 0, 1.95, 0, 0, rack);
  for (let k = 0; k < 4; k++) {
    const p = add(new THREE.BoxGeometry(0.28, 0.42, 0.05), M.accentPaint, -0.48 + k * 0.32, 1.55 - (k % 2) * 0.06, 0.06, 0, rack, 0.08, (k - 1.5) * 0.05);
    add(new THREE.BoxGeometry(0.29, 0.06, 0.052), M.paint, 0, 0.12, 0.002, 0, p);
  }
  for (let k = 0; k < 3; k++) add(new THREE.BoxGeometry(0.36, 0.22, 0.2), M.paint, -0.45 + k * 0.44, 0.85, 0.05, 0, rack);
  // flight cases
  const [fcC, fcG] = canvas(256, 128); fcG.fillStyle = '#16181c'; fcG.fillRect(0, 0, 256, 128); fcG.fillStyle = '#cfd5dc'; fcG.font = `900 34px ${FONT}`; fcG.textAlign = 'center'; fcG.fillText('AI SPORTS', 128, 58); fcG.font = `700 20px ${FONT}`; fcG.fillText('FRAGILE // SERVO', 128, 92);
  const fcMat = keep(new THREE.MeshStandardMaterial({ map: keep(ctex(fcC)), roughness: 0.6, metalness: 0.3 }));
  add(new THREE.BoxGeometry(1.0, 0.6, 0.6), fcMat, 4.4, 0.3, -1.9, 0.05); add(new THREE.BoxGeometry(0.8, 0.5, 0.55), fcMat, 4.35, 0.85, -1.92, -0.08);
  add(new THREE.BoxGeometry(1.0, 0.6, 0.6), fcMat, -3.9, 0.3, 4.6, 1.2);
  // cable reels + floor cables
  for (const [x, z] of [[-2.2, -2.1], [1.9, -1.9]]) { const r = add(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 20), M.darkSteel, x, 0.32, z, 0, root, 0, Math.PI / 2); add(new THREE.TorusGeometry(0.24, 0.07, 8, 20), M.cable, 0, 0, 0, 0, r, Math.PI / 2); }
  for (let k = 0; k < 3; k++) {
    const pts = []; for (let j = 0; j <= 8; j++) pts.push(new THREE.Vector3(lerp(-2.2 + k * 0.3, -0.3 + k * 0.25, j / 8) + Math.sin(j * 1.3 + k) * 0.12, 0.02, lerp(-2.1, -0.6, j / 8)));
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.018, 5), M.cable); tube.receiveShadow = true; root.add(tube);
  }
  // heavy bag in the background (open side)
  const bag = new THREE.Group(); bag.position.set(5.4, 0, 0.6); root.add(bag);
  add(new THREE.CylinderGeometry(0.2, 0.2, 1.15, 20), M.pad, 0, 1.3, 0, 0, bag);
  add(new THREE.CylinderGeometry(0.205, 0.205, 0.08, 20), M.accentPaint, 0, 1.6, 0, 0, bag);
  add(new THREE.CylinderGeometry(0.008, 0.008, 2.0, 4), M.steel, 0, 2.9, 0, 0, bag);
  // standing LED light panel near the pad area (a doc crew light) — a soft-box look
  const softbox = new THREE.Group(); softbox.position.set(5.0, 0, 3.9); softbox.rotation.y = -2.2; root.add(softbox);
  add(new THREE.CylinderGeometry(0.02, 0.02, 2.0, 6), M.steel, 0, 1.0, 0, 0, softbox);
  add(new THREE.BoxGeometry(0.62, 0.62, 0.06), M.housing, 0, 2.0, 0, 0, softbox);
  const sbFace = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.56), keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.3, 2.5) }))); sbFace.position.set(0, 2.0, 0.035); softbox.add(sbFace);

  // ---- coach pads (black Thai pads, corner-colour striking face) — follow the coach's forearms
  const pads = [0, 1].map(() => {
    const g = new THREE.Group(); root.add(g);
    add(new THREE.BoxGeometry(0.2, 0.38, 0.085), M.pad, 0, 0, 0, 0, g);
    const face = add(new THREE.BoxGeometry(0.17, 0.33, 0.012), M.padFace, 0, 0, 0.046, 0, g); face.castShadow = false;
    add(new THREE.BoxGeometry(0.205, 0.04, 0.09), M.paint, 0, 0.1, 0, 0, g).castShadow = false;
    g.visible = false; return g;
  });

  // ---- sparks: stateless streaks + glow heads
  const NSP = 70, EMIT = 3;
  const spN = NSP * EMIT;
  const lineGeo = new THREE.BufferGeometry();
  const lPos = new Float32Array(spN * 6), lCol = new Float32Array(spN * 6);
  lineGeo.setAttribute('position', new THREE.BufferAttribute(lPos, 3).setUsage(THREE.DynamicDrawUsage));
  lineGeo.setAttribute('color', new THREE.BufferAttribute(lCol, 3).setUsage(THREE.DynamicDrawUsage));
  const lineMat = keep(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  const sparkLines = new THREE.LineSegments(lineGeo, lineMat); sparkLines.frustumCulled = false; sparkLines.renderOrder = 6; root.add(sparkLines);
  const ptGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array((spN + EMIT) * 3), pCol = new Float32Array((spN + EMIT) * 3), pSize = new Float32Array(spN + EMIT);
  ptGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  ptGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3).setUsage(THREE.DynamicDrawUsage));
  ptGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1).setUsage(THREE.DynamicDrawUsage));
  const ptMat = keep(new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 800 } },
    vertexShader: `attribute vec3 color; attribute float aSize; uniform float uScale; varying vec3 vC;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vC = color; gl_PointSize = aSize * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vC; void main(){ vec2 c = gl_PointCoord - 0.5; float r2 = dot(c,c); float a = (exp(-r2*26.0) + 0.3*exp(-r2*6.0)) * smoothstep(0.25, 0.1, r2); gl_FragColor = vec4(vC * a, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const sparkPts = new THREE.Points(ptGeo, ptMat); sparkPts.frustumCulled = false; sparkPts.renderOrder = 6; root.add(sparkPts);
  const weldLight = new THREE.PointLight(0xa9c8ff, 0, 5.0, 2); root.add(weldLight);

  // ---- lights (cool fluorescent key with shadows, fill, corner-colour accents)
  const hemi = new THREE.HemisphereLight(0x5d7090, 0x0a0b0e, 0.55); root.add(hemi);
  const key = new THREE.SpotLight(0xdfeaff, 95, 0, 1.0, 0.75, 2);
  key.position.set(1.1, 4.0, 1.0); key.target.position.set(1.2, 0, 1.0);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.03; key.shadow.camera.near = 1; key.shadow.camera.far = 9; key.shadow.radius = 4;
  root.add(key, key.target);
  const fillL = new THREE.SpotLight(0xbfd2ff, 40, 0, 0.7, 1.0, 2); fillL.position.set(4.6, 2.1, 4.4); fillL.target.position.set(1.4, 1.2, 1.0); root.add(fillL, fillL.target);
  const rimA = new THREE.SpotLight(0xff2a3c, 70, 0, 0.55, 0.8, 2); rimA.position.set(-2.4, 2.8, -2.1); rimA.target.position.set(0.4, 1.3, 0.6); root.add(rimA, rimA.target);
  const rimB = new THREE.SpotLight(0xff2a3c, 50, 0, 0.6, 0.85, 2); rimB.position.set(5.6, 1.6, 0.4); rimB.target.position.set(2.8, 1.2, 2.1); root.add(rimB, rimB.target);
  const glowA = new THREE.PointLight(0xff2a3c, 3, 5, 2); glowA.position.set(0, 0.25, -2.2); root.add(glowA);

  // ---------------------------------------------------------------- content (screens)
  const info = { key: '', name: 'FIGHTER', nick: '', corner: 0, col: '#ff2a3c', attrs: {}, last: null, camp: null, record: null, style: '', model: '', pads: [] };
  const ATTR_SHOW = [['power', 'POWER'], ['speed', 'SPEED'], ['stamina', 'CARDIO'], ['chin', 'CHIN'], ['striking', 'STRIKING'], ['kicking', 'KICKING'], ['wrestling', 'WRESTLING'], ['grappling', 'GRAPPLING'], ['footwork', 'FOOTWORK'], ['fightIQ', 'FIGHT IQ']];
  const CHECKS = ['ACTUATOR ARRAY', 'SERVO TORQUE', 'OPTICAL SENSORS', 'ARMOUR PLATING', 'COOLANT LOOP', 'NEURAL CORE'];

  function lastFightLine(last, fighter) {
    if (!last) return fighter?.record ? `RECORD ${fighter.record.w}-${fighter.record.l}-${fighter.record.d ?? 0}` : 'DEBUT';
    if (typeof last === 'string') return last.toUpperCase();
    const res = last.result === 'W' ? 'W' : last.result === 'L' ? 'L' : last.result === 'D' ? 'D' : (last.result || '');
    const meth = last.method || '';
    const opp = last.oppName || last.opponent || (last.oppId ? String(last.oppId).toUpperCase() : '');
    const rd = last.round ? ` R${last.round}` : '';
    return `${res}${meth ? ' — ' + meth : ''}${rd}${opp ? ' vs ' + opp.toUpperCase() : ''}`.trim();
  }
  function campText(camp) {
    if (!camp) return null;
    if (typeof camp === 'string') return { focus: camp, text: '' };
    return { focus: String(camp.focus || camp.label || 'GENERAL').replace(/_/g, ' '), text: camp.text || '' };
  }

  function setFighter(fighter, corner = 0, extra = {}) {
    const f = extra.fighter || fighter || {};
    const last = extra.lastFight ?? null, camp = extra.camp ?? f.camp ?? null;
    const plan = extra.coachPlan && !extra.coachPlan.default ? extra.coachPlan : null;   // v6 (Season 4+): the coach's game plan
    const key = `${f.id || f.name}|${corner}|${JSON.stringify(last)}|${JSON.stringify(camp)}|${JSON.stringify(f.attrs || {})}|${plan ? plan.summary + (plan.speech || []).join('') : ''}`;
    if (key === info.key) return;
    info.key = key;
    info.name = (f.name || (corner ? 'BLUE' : 'RED')).toUpperCase();
    info.nick = f.nickname || '';
    info.corner = corner;
    info.col = corner ? '#2f7bff' : '#ff2a3c';
    info.attrs = f.attrs || {};
    info.delta = extra.attrDelta || f.attrDelta || null;
    info.last = lastFightLine(last, f);
    info.lastDetail = last && typeof last === 'object' ? (last.detail || last.title || '') : '';
    info.camp = campText(camp);
    info.plan = plan ? { focus: (plan.phrases || []).slice(0, 2).join(' · ') || 'GAME PLAN', text: (plan.speech && plan.speech.length ? plan.speech.join(' ') : plan.keyToVictory) || plan.summary || '' } : null;
    info.record = f.record || null;
    info.style = String(f.style || '').replace(/_/g, ' ').toUpperCase();
    info.model = f.model || '';
    // accent colours
    const c = new THREE.Color(info.col);
    accent.copy(c);
    M.accent.emissive.copy(c); M.accentPaint.color.copy(c).multiplyScalar(0.8); M.padFace.color.copy(c).multiplyScalar(0.6);
    rimA.color.copy(c); rimB.color.copy(c); glowA.color.copy(c);
    for (const m of hazeMats) if (m === accentHaze.material) m.uniforms.uColor.value.copy(c);
    drawFloor(info.col, corner ? 'BAY 02' : 'BAY 01');
    drawMat(info.col);
    drawStencil(corner ? '— BLUE CORNER' : '— RED CORNER', info.col);
    npG.fillStyle = '#0a0c10'; npG.fillRect(0, 0, 512, 96); npG.fillStyle = info.col; npG.fillRect(0, 0, 10, 96);
    npG.fillStyle = '#e8edf3'; npG.font = `900 40px ${FONT}`; npG.textBaseline = 'middle'; npG.fillText(`RIG ${corner ? '02' : '01'} · ${info.name}`, 26, 50); npTex.needsUpdate = true;
    for (const s of screens) s.last = -1;
    info.pads = buildPads(f);
  }

  function buildPads(f) {
    const style = f?.style || '';
    let pool = COMBOS.base.slice();
    if (/kick|muay/.test(style)) pool = pool.concat(COMBOS.kick, COMBOS.kick);
    if (/kung/.test(style)) pool = COMBOS.kung_fu.concat(COMBOS.kung_fu, COMBOS.base.slice(0, 3));
    if (/box|brawl|pressure/.test(style)) pool = pool.concat(COMBOS.punch);
    pool = pool.map(c => c.filter(t => ACTIONS[t])).filter(c => c.length);
    const seed = strHash(f?.id || f?.name);
    const out = [];
    let tt = 12.9, k = 0;
    while (tt < 23.2) {
      const combo = pool[(seed + k * 7) % pool.length];
      for (const tech of combo) {
        const dur = ACTIONS[tech].dur;
        out.push({ s: tt, e: tt + dur, tech, target: PAD_TARGET[tech] || 'head', impactT: tt + dur * (ACTIONS[tech].impact ?? 0.5) });
        tt += dur * 0.88;
      }
      tt += 0.7 + ((seed >> 3) + k) % 3 * 0.22;
      k++;
    }
    return out;
  }

  function drawS1(t) {
    const { g, w, h } = S1;
    const col = info.col;
    g.fillStyle = '#05080d'; g.fillRect(0, 0, w, h);
    // grid
    g.strokeStyle = 'rgba(80,120,170,0.08)'; g.lineWidth = 1;
    for (let x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y < h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    // header
    g.fillStyle = col; g.fillRect(0, 0, w, 8);
    g.fillStyle = '#9fb3c8'; g.font = `700 22px ${FONT}`; g.textBaseline = 'top';
    g.fillText(`${info.corner ? 'BLUE' : 'RED'} CORNER · PREP BAY ${info.corner ? '02' : '01'} · ${info.model || 'UNIT'} · ${info.style}`, 40, 28);
    g.textAlign = 'right'; g.fillStyle = col; g.fillText(`T+${(t).toFixed(1).padStart(4, '0')}s`, w - 40, 28); g.textAlign = 'left';
    g.fillStyle = '#ffffff'; g.font = `900 92px ${FONT}`; g.fillText(info.name, 40, 62);
    if (info.nick) { g.fillStyle = '#c3cfdc'; g.font = `italic 700 30px ${FONT}`; g.fillText(`"${info.nick.toUpperCase()}"`, 44, 162); }
    // systems check
    g.fillStyle = col; g.fillRect(40, 214, 6, 34);
    g.fillStyle = '#e8edf3'; g.font = `900 34px ${FONT}`; g.fillText('SYSTEMS CHECK', 58, 214);
    const allOk = t > 8.6;
    g.font = `700 22px ${FONT}`;
    for (let i = 0; i < CHECKS.length; i++) {
      const y = 272 + i * 58, t0 = 0.6 + i * 1.25, p = clamp((t - t0) / 1.1, 0, 1);
      g.fillStyle = '#8fa2b6'; g.fillText(CHECKS[i], 40, y);
      g.fillStyle = '#121a24'; g.fillRect(40, y + 28, 440, 12);
      g.fillStyle = p >= 1 ? '#39e27d' : col; g.fillRect(40, y + 28, 440 * p, 12);
      g.textAlign = 'right';
      if (p >= 1) { g.fillStyle = '#39e27d'; g.fillText('OK', 560, y + 18); }
      else if (p > 0) { g.fillStyle = '#ffd24a'; g.fillText(`${Math.floor(p * 100)}%`, 560, y + 18); }
      else { g.fillStyle = '#3c4a5a'; g.fillText('QUEUED', 560, y + 18); }
      g.textAlign = 'left';
    }
    // attribute bars
    const ax = 660;
    g.fillStyle = col; g.fillRect(ax, 214, 6, 34);
    g.fillStyle = '#e8edf3'; g.font = `900 34px ${FONT}`; g.fillText('COMBAT PROFILE', ax + 18, 214);
    g.font = `700 21px ${FONT}`;
    ATTR_SHOW.forEach(([k, label], i) => {
      const v = info.attrs[k] ?? 70, y = 268 + i * 41, grow = clamp((t - 0.3 - i * 0.12) / 0.9, 0, 1);
      g.fillStyle = '#8fa2b6'; g.fillText(label, ax, y);
      g.fillStyle = '#121a24'; g.fillRect(ax + 170, y + 4, 330, 16);
      const gr = g.createLinearGradient(ax + 170, 0, ax + 500, 0); gr.addColorStop(0, col); gr.addColorStop(1, '#ffffff');
      g.fillStyle = gr; g.fillRect(ax + 170, y + 4, 330 * (v / 100) * grow, 16);
      g.fillStyle = '#ffffff'; g.textAlign = 'right'; g.fillText(String(Math.round(v * grow)), ax + 570, y);
      const dlt = info.delta?.[k];
      if (dlt) { g.fillStyle = dlt > 0 ? '#39e27d' : '#ff5a5a'; g.fillText(`${dlt > 0 ? '+' : ''}${Math.round(dlt * 10) / 10}`, ax + 610, y); }
      g.textAlign = 'left';
    });
    // footer status
    const blink = Math.floor(t * 2) % 2 === 0;
    g.fillStyle = allOk ? 'rgba(57,226,125,0.14)' : 'rgba(255,210,74,0.08)'; g.fillRect(0, h - 56, w, 56);
    g.fillStyle = allOk ? '#39e27d' : '#ffd24a'; g.font = `900 28px ${FONT}`;
    g.fillText(allOk ? '■ ALL SYSTEMS GO — CLEARED TO FIGHT' : `${blink ? '■' : '□'} DIAGNOSTICS RUNNING…`, 40, h - 44);
    S1.tex.needsUpdate = true;
  }
  function wrap(g, text, x, y, maxW, lh, maxLines = 3) {
    const words = String(text).split(/\s+/); let line = '', n = 0;
    for (const wd of words) {
      const test = line ? line + ' ' + wd : wd;
      if (g.measureText(test).width > maxW && line) { g.fillText(line, x, y); y += lh; line = wd; if (++n >= maxLines - 1) { /* last line */ } }
      else line = test;
      if (n >= maxLines) return;
    }
    if (line) g.fillText(line, x, y);
  }
  function drawS2(t) {
    const { g, w, h } = S2, col = info.col;
    g.fillStyle = '#05080d'; g.fillRect(0, 0, w, h);
    g.fillStyle = col; g.fillRect(0, 0, w, 8);
    g.textBaseline = 'top';
    g.fillStyle = '#9fb3c8'; g.font = `700 22px ${FONT}`; g.fillText('FIGHT FILE · MEMORY BANK', 40, 28);
    if (info.record) { g.textAlign = 'right'; g.fillStyle = '#e8edf3'; g.fillText(`${info.record.w}-${info.record.l}-${info.record.d ?? 0}`, w - 40, 28); g.textAlign = 'left'; }
    // last fight card
    g.fillStyle = '#0c131c'; g.fillRect(40, 76, w - 80, 250);
    g.fillStyle = col; g.fillRect(40, 76, 8, 250);
    g.fillStyle = '#8fa2b6'; g.font = `900 30px ${FONT}`; g.fillText('LAST FIGHT', 72, 96);
    const res = info.last || '';
    const win = /^W/.test(res), loss = /^L/.test(res);
    g.font = `900 64px ${FONT}`; g.fillStyle = win ? '#39e27d' : loss ? '#ff5a5a' : '#ffffff';
    const shown = res.slice(0, Math.floor(clamp((t - 0.4) / 1.6, 0, 1) * res.length + 0.999));
    let fs = 64; while (fs > 30 && g.measureText(shown).width > w - 140) { fs -= 4; g.font = `900 ${fs}px ${FONT}`; }
    g.fillText(shown, 72, 150);
    if (info.lastDetail) { g.fillStyle = '#c3cfdc'; g.font = `700 28px ${FONT}`; wrap(g, info.lastDetail.toUpperCase(), 72, 240, w - 150, 34, 2); }
    // camp focus
    g.fillStyle = '#0c131c'; g.fillRect(40, 350, w - 80, 300);
    g.fillStyle = col; g.fillRect(40, 350, 8, 300);
    g.fillStyle = '#8fa2b6'; g.font = `900 30px ${FONT}`; g.fillText(info.plan ? "COACH'S GAME PLAN" : 'CAMP FOCUS', 72, 370);
    const camp = info.plan || info.camp || { focus: info.style ? `${info.style} SHARPENING` : 'FULL SYSTEM TUNE', text: 'Standard fight-week maintenance cycle. No anomalies logged.' };
    g.fillStyle = '#ffffff'; g.font = `900 54px ${FONT}`;
    { let fs = 54; const ft = String(camp.focus).toUpperCase(); while (fs > 30 && g.measureText(ft).width > w - 150) { fs -= 4; g.font = `900 ${fs}px ${FONT}`; } g.fillText(ft, 72, 416); }
    if (camp.text) { g.fillStyle = '#c3cfdc'; g.font = `600 28px "Segoe UI", sans-serif`; wrap(g, camp.text, 72, 492, w - 150, 38, 4); }
    // live waveform strip
    g.strokeStyle = col; g.lineWidth = 3; g.beginPath();
    for (let x = 0; x <= w - 80; x += 6) { const v = Math.sin(x * 0.03 + t * 5) * 0.5 + Math.sin(x * 0.011 - t * 2.3) * 0.35 + (hash(Math.floor(x / 6), Math.floor(t * 10)) - 0.5) * 0.3; g.lineTo(40 + x, 685 + v * 16); }
    g.stroke();
    S2.tex.needsUpdate = true;
  }
  function drawS3(t) {
    const { g, w, h } = S3, col = info.col;
    g.fillStyle = '#04070b'; g.fillRect(0, 0, w, h);
    g.textBaseline = 'top'; g.fillStyle = '#9fb3c8'; g.font = `700 20px ${FONT}`; g.fillText('POWER CORE', 24, 18);
    const pct = clamp(t / 9, 0, 1) * 100;
    g.fillStyle = pct >= 100 ? '#39e27d' : '#ffffff'; g.font = `900 74px ${FONT}`; g.fillText(`${Math.floor(pct)}%`, 24, 44);
    // schematic: a simple humanoid outline with a scanning line
    const cx = 470, cy = 175;
    g.strokeStyle = 'rgba(160,190,230,0.7)'; g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy - 110, 22, 0, Math.PI * 2); g.stroke();
    g.strokeRect(cx - 40, cy - 82, 80, 100); g.strokeRect(cx - 34, cy + 22, 26, 110); g.strokeRect(cx + 8, cy + 22, 26, 110);
    g.strokeRect(cx - 70, cy - 78, 24, 96); g.strokeRect(cx + 46, cy - 78, 24, 96);
    const sy = cy - 140 + ((t * 70) % 290);
    g.fillStyle = col; g.globalAlpha = 0.65; g.fillRect(cx - 110, sy, 220, 3); g.globalAlpha = 1;
    // bars
    for (let i = 0; i < 18; i++) { const v = 0.3 + 0.7 * Math.abs(Math.sin(i * 1.7 + t * 3.1)) * clamp(t / 6, 0.2, 1); g.fillStyle = i % 3 ? '#2a3a4e' : col; g.fillRect(24 + i * 18, 330 - v * 140, 12, v * 140); }
    S3.tex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- timeline
  function padAt(t) {
    const L = info.pads;
    for (let i = L.length - 1; i >= 0; i--) { const p = L[i]; if (p.s <= t) return t < p.e ? p : null; }
    return null;
  }
  function nextPad(t) { for (const p of info.pads) if (p.s > t) return p; return null; }

  /** stateless fighter + coach state + camera at time t */
  function state(t) {
    t = clamp(t, 0, DUR);
    let fx = G.x, fz = G.z, yaw = 0, pos = 'gantry', act = null, move = { fwd: 0, side: 0, speed: 0, phase: 0 }, guard = 0.1, u = clamp(t / 10, 0, 1);
    const walkLen = Math.hypot(P.x - G.x, P.z - G.z), WALK0 = 10.2, WALK1 = 12.5;
    const walkYaw = Math.atan2(P.x - G.x, P.z - G.z);
    if (t >= WALK0 - 0.2) {
      pos = 'stand';
      const w = sstep(WALK0, WALK1, t);
      fx = lerp(G.x, P.x, w); fz = lerp(G.z, P.z, w);
      const dw = (sstep(WALK0, WALK1, t + 0.02) - sstep(WALK0, WALK1, t - 0.02)) / 0.04;
      const sp = dw * walkLen;
      yaw = t < WALK0 + 0.5 ? lerpAngle(0, walkYaw, sstep(WALK0 - 0.2, WALK0 + 0.5, t)) : lerpAngle(walkYaw, YAW_PADS, sstep(WALK1 - 0.6, WALK1 + 0.2, t));
      move = { fwd: sp * Math.cos(yaw - walkYaw), side: -sp * Math.sin(yaw - walkYaw), speed: sp, phase: w * walkLen };
      guard = lerp(0.15, 0.85, sstep(WALK1 - 0.8, WALK1, t));
    }
    let coachPos = 'stand', padTarget = null, coachReact = null;
    if (t >= WALK1) {
      // pad work: small rhythm footwork in place, strikes from the schedule
      const p = padAt(t);
      const bob = Math.sin(t * 3.4) * 0.05, bobV = Math.cos(t * 3.4) * 0.05 * 3.4;
      const ax = Math.sin(YAW_PADS), az = Math.cos(YAW_PADS);
      const ph0 = walkLen;
      fx = P.x + ax * bob; fz = P.z + az * bob; yaw = YAW_PADS;
      move = { fwd: bobV, side: 0, speed: Math.abs(bobV), phase: ph0 + Math.abs(bob) };
      guard = 0.85; pos = 'stand';
      if (p && t < 24) {
        act = { tech: p.tech, u: (t - p.s) / (p.e - p.s), target: p.target, outcome: 'blocked' };
        padTarget = { tech: p.tech, u: act.u, target: p.target, limb: ACTIONS[p.tech].limb, impact: ACTIONS[p.tech].impact ?? 0.5, stance: info.stance || 'orthodox' };
        const dt = t - p.impactT;
        if (dt > -0.12 && dt < 0.4) coachReact = { kind: p.target === 'body' ? 'block_low' : 'block_high', u: clamp((dt + 0.12) / 0.52, 0, 1), strength: 0.6 };
      } else if (t < 24) {
        const n = nextPad(t);
        if (n && n.s - t < 0.5) padTarget = { tech: n.tech, u: 0, target: n.target, limb: ACTIONS[n.tech].limb, impact: ACTIONS[n.tech].impact ?? 0.5, ready: true };
      }
      coachPos = 'pads_coach';
    }
    if (t >= 24) {
      // shadowbox (24–27), then the stare down the lens (27–30)
      pos = 'shadowbox'; act = null;
      const tt = t - 24;
      const r = 0.32 * sstep(24, 25, t) * (1 - sstep(26.4, 27.2, t));
      const ang = tt * 1.1;
      fx = P.x + Math.cos(ang) * r - 0.0; fz = P.z + Math.sin(ang) * r;
      const vx = -Math.sin(ang) * r * 1.1, vz = Math.cos(ang) * r * 1.1;
      const look = t < 27 ? YAW_PADS - 0.5 + Math.sin(tt * 0.9) * 0.4 : lerpAngle(YAW_PADS - 0.5 + Math.sin(3 * 0.9) * 0.4, YAW_STARE, sstep(27, 27.9, t));
      yaw = look;
      const s = Math.sin(yaw), c = Math.cos(yaw);
      move = { fwd: vx * s + vz * c, side: -vx * c + vz * s, speed: Math.hypot(vx, vz), phase: walkLen + tt * r * 1.1 };
      guard = 0.9;
      if (t >= 27) { pos = 'stand'; guard = lerp(0.9, 0.7, sstep(27, 28, t)); }
      coachPos = 'stand';
    }
    const fighter = {
      root: { x: fx, z: fz, yaw },
      sample: { time: t, pos, stance: info.stance || 'orthodox', move, action: act, react: null, guard, fatigue: t > 12.5 ? 0.15 : 0, damage: 0, wobble: 0, partnerDist: Math.hypot(C.x - fx, C.z - fz), u, gantryU: u, powerUp: u, padTarget: null },
      shadowAction: pos === 'shadowbox' ? shadowboxAction(t, 1 + (info.corner || 0)) : null,
    };
    const cYaw = Math.atan2(fx - C.x, fz - C.z);
    const coach = {
      root: { x: C.x, z: C.z, yaw: t < WALK1 - 1 ? cYaw + 0.6 * (1 - sstep(WALK1 - 2.5, WALK1 - 1, t)) : cYaw },
      sample: { time: t + 3.1, pos: coachPos, stance: 'orthodox', move: { fwd: 0, side: 0, speed: 0, phase: 0 }, action: null, react: coachReact, guard: 1.0, fatigue: 0, damage: 0, wobble: 0, partnerDist: Math.hypot(C.x - fx, C.z - fz), padTarget, partnerPos: pos },
    };
    return { fighter, coach, cam: camAt(t, fighter.root), shot: shotAt(t) };
  }

  // ---------------------------------------------------------------- documentary cameras (shot list + handheld)
  const SHOTS = [
    [0.0, 'establish'], [3.0, 'weld'], [6.0, 'faceup'], [10.0, 'stepoff'], [12.9, 'pads2'], [16.8, 'padslow'], [20.0, 'otscoach'], [24.0, 'shadow'], [27.0, 'stare'],
  ];
  function shotAt(t) { let k = 0; for (let i = 0; i < SHOTS.length; i++) if (t >= SHOTS[i][0]) k = i; return { i: k, type: SHOTS[k][1], t0: SHOTS[k][0], t1: SHOTS[k + 1]?.[0] ?? DUR }; }
  function shake(t, seed, amp) {
    return [
      (Math.sin(t * 1.13 + seed) * 0.6 + Math.sin(t * 2.71 + seed * 2) * 0.3 + Math.sin(t * 6.3 + seed * 3) * 0.1) * amp,
      (Math.sin(t * 0.91 + seed * 5) * 0.6 + Math.sin(t * 2.17 + seed) * 0.3 + Math.sin(t * 5.7 + seed * 4) * 0.1) * amp,
      (Math.sin(t * 1.37 + seed * 7) * 0.6 + Math.sin(t * 3.11 + seed * 6) * 0.4) * amp,
    ];
  }
  const tmpV = new THREE.Vector3();
  const live = { head: new THREE.Vector3(0, 1.6, 0), chest: new THREE.Vector3(0, 1.3, 0), coachHead: new THREE.Vector3(C.x, 1.6, C.z), tip: new THREE.Vector3(-0.4, 1.4, 0.3) };
  function camAt(t, fr) {
    const sh = shotAt(t), st = t - sh.t0, len = sh.t1 - sh.t0, u = st / len;
    let pos, tgt, fov, focus, amp = 0.018;
    const head = live.head, chest = live.chest;
    switch (sh.type) {
      case 'establish': {   // low wide, slow dolly across the bay, sparks in the foreground
        pos = [lerp(-2.3, -1.5, u), 1.0, lerp(4.5, 4.1, u)]; tgt = [lerp(0.5, 0.2, u), 1.5, -0.3]; fov = 44; focus = Math.hypot(pos[0], pos[2]); amp = 0.012; break;
      }
      case 'weld': {   // tight on the torch at work, racking from the sparks to the fighter's face
        const T = live.tip; pos = [T.x + 0.6, T.y - 0.2, T.z + 1.3]; tgt = [lerp(T.x, head.x, sstep(0.45, 0.8, u)), lerp(T.y, head.y - 0.05, sstep(0.45, 0.8, u)), lerp(T.z, head.z, sstep(0.45, 0.8, u))];
        fov = 34; focus = lerp(Math.hypot(0.6, 0.2, 1.3), Math.hypot(head.x - pos[0], head.y - pos[1], head.z - pos[2]), sstep(0.45, 0.8, u)); amp = 0.012; break;
      }
      case 'faceup': {  // low angle, close on the head as it powers up; slow push
        const d = lerp(1.65, 1.25, u);
        pos = [head.x + 0.42, head.y - 0.55, head.z + d]; tgt = [head.x, head.y - 0.02, head.z]; fov = 30; focus = Math.hypot(0.42, 0.53, d); amp = 0.01; break;
      }
      case 'stepoff': { // tracking from the front-left as the fighter walks to the pads
        pos = [fr.x - 1.3 + u * 0.8, 1.45, fr.z + 2.9]; tgt = [fr.x + 0.2, 1.25, fr.z]; fov = 40; focus = Math.hypot(1.5, 0.2, 2.9); amp = 0.03; break;
      }
      case 'pads2': {   // handheld two-shot, 3/4 front
        const mx = (P.x + C.x) / 2, mz = (P.z + C.z) / 2;
        pos = [mx - 1.25 + u * 0.35, 1.5, mz + 3.15 - u * 0.25]; tgt = [mx - 0.05, 1.3, mz]; fov = 38; focus = 3.3; amp = 0.028; break;
      }
      case 'padslow': { // low, close, long lens on the pads + the striker
        const mx = lerp(P.x, C.x, 0.55), mz = lerp(P.z, C.z, 0.55);
        pos = [mx - 0.7 + u * 0.3, 0.85, mz + 2.75]; tgt = [mx, 1.3, mz]; fov = 38; focus = 2.85; amp = 0.022; break;
      }
      case 'otscoach': { // over the coach's shoulder, on the fighter's face
        const dx = C.x - P.x, dz = C.z - P.z, l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l;
        pos = [C.x + ux * 1.25 + uz * 1.15, 1.95, C.z + uz * 1.25 - ux * 1.15]; tgt = [head.x, head.y - 0.12, head.z]; fov = 30; focus = Math.hypot(head.x - pos[0], head.y - pos[1], head.z - pos[2]); amp = 0.02; break;
      }
      case 'shadow': {  // slow arc, wider, the bay behind
        const a = -0.9 + u * 0.7, r = 3.4;
        pos = [P.x + Math.sin(a) * r, 1.35, P.z + Math.cos(a) * r]; tgt = [fr.x, 1.15, fr.z]; fov = 38; focus = r; amp = 0.02; break;
      }
      case 'stare': {   // dead on the lens, slow push; rack from the haze to the face
        const k = sstep(0, 1, u);
        pos = [lerp(STARE_CAM.x, P.x + (STARE_CAM.x - P.x) * 0.72, k), lerp(STARE_CAM.y, head.y + 0.02, 0.5), lerp(STARE_CAM.z, P.z + (STARE_CAM.z - P.z) * 0.72, k)];
        tgt = [head.x, head.y - 0.06, head.z]; fov = lerp(30, 24, k); focus = Math.hypot(head.x - pos[0], head.z - pos[2]); amp = 0.008; break;
      }
    }
    const s1 = shake(t, sh.i * 3.7 + 1, amp), s2 = shake(t + 4.2, sh.i * 1.9 + 7, amp * 0.8);
    return {
      pos: new THREE.Vector3(pos[0] + s1[0], pos[1] + s1[1], pos[2] + s1[2]).add(BACKSTAGE_ORIGIN),
      tgt: new THREE.Vector3(tgt[0] + s2[0], tgt[1] + s2[1], tgt[2] + s2[2]).add(BACKSTAGE_ORIGIN),
      fov, focus, shot: sh.type, cutAt: sh.t0,
    };
  }

  // ---------------------------------------------------------------- per-frame update
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _m = new THREE.Matrix4();
  const toLocal = (v) => v.sub(BACKSTAGE_ORIGIN);
  function jointLocal(r, name, out) { try { r.getJointWorld(name, out); } catch { out.set(BACKSTAGE_ORIGIN.x, 1.3, BACKSTAGE_ORIGIN.z); } return toLocal(out); }

  function armTargetFor(job, fighter, armBase, out) {
    const [, , side, part] = job;
    const fwdX = 0, fwdZ = 1;
    let jn;
    switch (part) {
      case 'elbow': jn = side === 'L' ? 'lelbow' : 'relbow'; break;
      case 'knee': jn = side === 'L' ? 'lknee' : 'rknee'; break;
      case 'pelvis': case 'back_low': jn = 'pelvis'; break;
      default: jn = 'chest';
    }
    jointLocal(fighter, jn, out);
    // which side of the body: pick the joint on the arm's side
    if (jn === 'lelbow' || jn === 'relbow' || jn === 'lknee' || jn === 'rknee') {
      const other = jointLocal(fighter, jn[0] === 'l' ? 'r' + jn.slice(1) : 'l' + jn.slice(1), _d);
      if (Math.abs(other.x - armBase.x) < Math.abs(out.x - armBase.x)) out.copy(other);
    }
    if (part === 'chest') out.x += armBase.x < 0 ? -0.16 : 0.16;
    if (part === 'back') { out.z -= 0.17; out.y += 0.05; }
    if (part === 'back_low') { out.z -= 0.16; out.y += 0.12; }
    if (part === 'pelvis') { out.x += armBase.x < 0 ? -0.15 : 0.15; out.z += 0.05; }
    // stand off the surface toward the arm
    const dx = armBase.x - out.x, dz = armBase.z - out.z, l = Math.hypot(dx, dz) || 1;
    out.x += dx / l * 0.1; out.z += dz / l * 0.1; out.y += 0.02;
    return out;
  }
  function parkFor(A, out) { const l = Math.hypot(A.bx, A.bz) || 1; return out.set(A.bx - A.bx / l * 0.35, 1.95, A.bz - A.bz / l * 0.35); }

  function solveArm(A, T) {
    // tool approaches from the base side, tilted down ~25°
    const S = _c.set(A.bx, SH, A.bz);
    const yaw = Math.atan2(T.x - S.x, T.z - S.z);
    const down = 0.45;
    const tdx = Math.sin(yaw) * Math.cos(down), tdy = -Math.sin(down), tdz = Math.cos(yaw) * Math.cos(down);
    const Wx = T.x - tdx * TOOL, Wy = T.y - tdy * TOOL, Wz = T.z - tdz * TOOL;
    const r = Math.hypot(Wx - S.x, Wz - S.z), h = Wy - S.y;
    let D = Math.hypot(r, h); D = clamp(D, 0.2, L1 + L2 - 0.01);
    const phi = Math.atan2(r, h);
    const a = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1));
    const b = Math.acos(clamp((L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2), -1, 1));
    const th1 = phi - a, th2 = Math.PI - b;
    A.turret.rotation.y = yaw;
    A.upper.rotation.x = th1;
    A.elbow.rotation.x = th2;
    const psi = Math.atan2(Math.cos(down), -Math.sin(down) * -1 * -1); // angle from vertical of the tool dir: down-tilted forward
    A.toolG.rotation.x = (Math.PI / 2 + down) - (th1 + th2);
    void psi;
    return { dx: tdx, dy: tdy, dz: tdz };
  }

  const emitters = [{ on: false, p: new THREE.Vector3(), d: new THREE.Vector3(), kind: 'weld', jobStart: 0 }, { on: false, p: new THREE.Vector3(), d: new THREE.Vector3(), kind: 'bolt', jobStart: 0 }, { on: false, p: new THREE.Vector3(), d: new THREE.Vector3(), kind: 'weld', jobStart: 0 }];
  const jobState = (jobs, t) => {
    // returns {cur, prev, next, phase: 'work'|'move'|'park'}
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i];
      if (t < j[0]) return { phase: 'move', from: i > 0 ? jobs[i - 1] : null, to: j, u: sstep(i > 0 ? jobs[i - 1][1] : j[0] - 1.2, j[0], t) };
      if (t < j[1]) return { phase: 'work', job: j, st: t - j[0] };
    }
    const l = jobs[jobs.length - 1];
    return { phase: 'move', from: l, to: null, u: sstep(l[1], l[1] + 1.1, t) };
  };

  let fighterRobot = null;
  function update(t, dt, fRobot, cRobot, pxScale, robotPads = false) {
    t = clamp(t, 0, DUR);
    fighterRobot = fRobot;
    const lt = (k) => k; void lt;
    // live joints for the cameras (next frame uses them; the robots were posed before this call)
    if (fRobot) { jointLocal(fRobot, 'head', live.head); jointLocal(fRobot, 'chest', live.chest); }
    if (cRobot) jointLocal(cRobot, 'head', live.coachHead);

    // gantry clamps + umbilicals retract
    const ret = sstep(9.4, 10.5, t);
    clamps.position.y = ret * 1.25; umbilicals.position.y = ret * 1.6; umbilicals.visible = ret < 0.98;
    if (fRobot) { // clamp height follows the robot's shoulders
      const ch = live.chest.y + 0.18;
      for (const j of clampPads) j.position.y = ch; for (const r of clampRods) { r.position.y = (3.3 + ch) / 2; r.scale.y = (3.3 - ch) / 1.9; }
    }

    // crew arms
    let weldOn = null, weldK = 0;
    ARMS.forEach((W, k) => {
      const A = W.arm, base = _b.set(A.bx, 0, A.bz);
      const js = jobState(W.jobs, t);
      const T = new THREE.Vector3();
      const em = emitters[k]; em.on = false;
      if (!fRobot) { parkFor(A, T); }
      else if (js.phase === 'work') {
        armTargetFor(js.job, fRobot, base, T);
        // bead motion / nut-runner nudge
        const s = js.st;
        if (A.tool === 'torch') { T.y += Math.sin(s * 2.2) * 0.04; T.x += Math.sin(s * 3.1) * 0.015; }
        else T.y += Math.sin(s * 9) * 0.004;
        const arrive = sstep(0, 0.35, s), lift = 1 - sstep(js.job[1] - js.job[0] - 0.3, js.job[1] - js.job[0], s);
        const away = (1 - arrive * lift) * 0.12;
        T.x += (A.bx - T.x) * away; T.z += (A.bz - T.z) * away; T.y += away * 0.5;
        em.on = s > 0.35 && s < js.job[1] - js.job[0] - 0.3;
        em.jobStart = js.job[0];
      } else {
        const F = js.from ? armTargetFor(js.from, fRobot, base, new THREE.Vector3()) : parkFor(A, new THREE.Vector3());
        if (js.from) { F.x += (A.bx - F.x) * 0.12; F.z += (A.bz - F.z) * 0.12; F.y += 0.06; }
        const To = js.to ? armTargetFor(js.to, fRobot, base, new THREE.Vector3()) : parkFor(A, new THREE.Vector3());
        if (js.to) { To.x += (A.bx - To.x) * 0.12; To.z += (A.bz - To.z) * 0.12; To.y += 0.06; }
        T.lerpVectors(F, To, js.u);
        T.y += Math.sin(js.u * Math.PI) * 0.15;   // arc between jobs
      }
      const dir = solveArm(A, T);
      if (A.toolG.userData.bit) A.toolG.userData.bit.rotation.y = em.on ? t * 40 : 0;
      em.p.copy(T); em.d.set(dir.dx, dir.dy, dir.dz);
      if (k === 0) live.tip.copy(T);
      if (em.on && A.tool === 'torch' && !weldOn) { weldOn = em; weldK = k; }
    });
    // weld light flicker
    if (weldOn) {
      weldLight.position.copy(weldOn.p).addScaledVector(weldOn.d, -0.08);
      const fl = 0.55 + 0.45 * hash(Math.floor(t * 45), weldK);
      weldLight.intensity = 7 * fl;
    } else weldLight.intensity = 0;

    // sparks (stateless)
    let li = 0, pi = 0;
    for (let k = 0; k < EMIT; k++) {
      const em = emitters[k], A = ARMS[k];
      const isBolt = A.arm.tool !== 'torch';
      for (let s = 0; s < NSP; s++) {
        const L = (isBolt ? 0.25 : 0.35) + 0.5 * hash(s, k * 13 + 1);
        const o = hash(s, k * 13 + 2) * L;
        const c = Math.floor((t + o) / L), age = t + o - c * L, ts = t - age;
        // active at spawn time? (stateless: re-evaluate the job windows)
        let active = false;
        if (fighterRobot) for (const j of A.jobs) if (ts > j[0] + 0.35 && ts < j[1] - 0.3) { active = true; break; }
        if (isBolt) active = active && (Math.floor(ts * 2.2) % 3 === 0) && s % 2 === 0;
        if (!active || age < 0) { lPos.fill(0, li * 6, li * 6 + 6); lCol.fill(0, li * 6, li * 6 + 6); li++; pSize[pi] = 0; pi++; continue; }
        const h1 = hash(s * 3.1 + c * 7.7, k), h2 = hash(s * 5.3 + c * 3.3, k + 4), h3 = hash(s * 1.7 + c * 9.1, k + 9);
        // spray: back off the surface + random cone
        const sp = (isBolt ? 1.2 : 1.6) + 3.2 * hash(s + c * 1.3, k + 21);
        let vx = -em.d.x * 0.4 + (h1 - 0.5) * 1.6, vy = 0.25 + h2 * 1.1, vz = -em.d.z * 0.4 + (h3 - 0.5) * 1.6;
        const vl = Math.hypot(vx, vy, vz) || 1; vx = vx / vl * sp; vy = vy / vl * sp; vz = vz / vl * sp;
        const P0 = em.p;
        const at = (a, out) => {
          let y = P0.y + vy * a - 4.9 * a * a; let x = P0.x + vx * a, z = P0.z + vz * a;
          if (y < 0.01) { y = 0.01 + (0.01 - y) * 0.18; }
          out[0] = x; out[1] = y; out[2] = z; return out;
        };
        const h = at(age, [0, 0, 0]), tl = at(Math.max(0, age - 0.028), [0, 0, 0]);
        const life = age / L, heat = 1 - life;
        const r = 2.0 + 3.5 * heat, gcol = 0.5 + 2.8 * heat * heat, b = 0.08 + 2.2 * heat * heat * heat;
        const fade = heat * heat;
        lPos[li * 6] = h[0]; lPos[li * 6 + 1] = h[1]; lPos[li * 6 + 2] = h[2]; lPos[li * 6 + 3] = tl[0]; lPos[li * 6 + 4] = tl[1]; lPos[li * 6 + 5] = tl[2];
        lCol[li * 6] = r * fade; lCol[li * 6 + 1] = gcol * fade; lCol[li * 6 + 2] = b * fade; lCol[li * 6 + 3] = r * fade * 0.25; lCol[li * 6 + 4] = gcol * fade * 0.2; lCol[li * 6 + 5] = 0;
        li++;
        pPos[pi * 3] = h[0]; pPos[pi * 3 + 1] = h[1]; pPos[pi * 3 + 2] = h[2];
        pCol[pi * 3] = r * fade * 0.6; pCol[pi * 3 + 1] = gcol * fade * 0.5; pCol[pi * 3 + 2] = b * fade * 0.4; pSize[pi] = 0.016 + 0.018 * heat; pi++;
      }
    }
    // arc glow at each active torch tip
    for (let k = 0; k < EMIT; k++) {
      const em = emitters[k], torch = ARMS[k].arm.tool === 'torch';
      const fl = 0.6 + 0.4 * hash(Math.floor(t * 50), k + 3);
      if (em.on) { pPos[pi * 3] = em.p.x - em.d.x * 0.02; pPos[pi * 3 + 1] = em.p.y - em.d.y * 0.02; pPos[pi * 3 + 2] = em.p.z - em.d.z * 0.02; pCol[pi * 3] = (torch ? 2.2 : 2.6) * fl; pCol[pi * 3 + 1] = (torch ? 2.7 : 1.6) * fl; pCol[pi * 3 + 2] = (torch ? 4.0 : 0.6) * fl; pSize[pi] = torch ? 0.11 : 0.04; }
      else pSize[pi] = 0;
      pi++;
    }
    lineGeo.attributes.position.needsUpdate = true; lineGeo.attributes.color.needsUpdate = true;
    ptGeo.attributes.position.needsUpdate = true; ptGeo.attributes.color.needsUpdate = true; ptGeo.attributes.aSize.needsUpdate = true;
    if (pxScale) ptMat.uniforms.uScale.value = pxScale;

    // pads follow the coach's forearms
    if (cRobot && !robotPads) {
      for (let i = 0; i < 2; i++) {
        const fist = jointLocal(cRobot, i ? 'rfist' : 'lfist', _a.clone()), elb = jointLocal(cRobot, i ? 'relbow' : 'lelbow', _b.clone());
        const Y = fist.clone().sub(elb); const len = Y.length() || 1; Y.divideScalar(len);
        // face toward the striker, perpendicular to the forearm
        const toF = _c.set(P.x - fist.x, (live.chest.y + 0.1) - fist.y, P.z - fist.z).normalize();
        const Z = toF.clone().addScaledVector(Y, -toF.dot(Y)); if (Z.lengthSq() < 1e-4) Z.set(0, 0, 1); Z.normalize();
        const X = new THREE.Vector3().crossVectors(Y, Z).normalize();
        _m.makeBasis(X, Y, Z);
        const pg = pads[i];
        pg.quaternion.setFromRotationMatrix(_m);
        pg.position.copy(elb).addScaledVector(Y, len * 0.72).addScaledVector(Z, 0.075);
        pg.visible = true;
      }
    } else for (const p of pads) p.visible = false;
    void robotPads;

    // lights + atmosphere
    const go = sstep(8.6, 9.0, t) * (1 - sstep(9.6, 11, t));     // "systems go" pulse
    M.accent.emissiveIntensity = 2.6 + go * 5 + Math.sin(t * 2) * 0.2;
    glowA.intensity = 3 + go * 10;
    rimA.intensity = 70 + go * 90;
    const f = hash(Math.floor(t * 18), 77), dying = (Math.floor(t * 0.7) % 3 === 0) && f > 0.55;
    flickerMat.color.setRGB(dying ? 0.4 : 3.2, dying ? 0.45 : 3.6, dying ? 0.5 : 4.0);
    for (const m of hazeMats) { m.uniforms.uTime.value = t; m.uniforms.uLevel.value = 1; }

    // screens (redraw ~10 Hz)
    const q = Math.floor(t * 10);
    if (S1.last !== q) { S1.last = q; drawS1(t); }
    if (S2.last !== q) { S2.last = q; drawS2(t); }
    if (S3.last !== q) { S3.last = q; drawS3(t); }
  }

  function impactsBetween(t0, t1) { return info.pads.filter(p => p.impactT > t0 && p.impactT <= t1 && p.impactT < 24); }
  /** world contact point of a pad strike: between the striker's limb and the nearest coach hand */
  function contactWorld(tech, fRobot, cRobot, out = new THREE.Vector3()) {
    const limb = ACTIONS[tech]?.limb || 'lead_hand', south = info.stance === 'southpaw';
    const lead = limb.startsWith('lead'), left = south ? !lead : lead;
    const jn = (limb.endsWith('leg') ? (left ? 'lfoot' : 'rfoot') : (left ? 'lfist' : 'rfist'));
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    try { fRobot.getJointWorld(jn, a); cRobot.getJointWorld('lfist', b); cRobot.getJointWorld('rfist', c); } catch { return out.copy(BACKSTAGE_ORIGIN).add(new THREE.Vector3(C.x, 1.4, C.z)); }
    const h = a.distanceTo(b) < a.distanceTo(c) ? b : c;
    return out.copy(a).add(h).multiplyScalar(0.5);
  }

  setFighter({ name: 'FIGHTER' }, 0, {});
  return {
    group: root, origin: BACKSTAGE_ORIGIN, setFighter, state, update, impactsBetween, contactWorld,
    focusExclude: [sparkLines, sparkPts, ...root.children.filter(o => o.material && o.material.blending === THREE.AdditiveBlending)],
    setStance(s) { info.stance = s; },
    dispose() {
      root.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      for (const d of disposables) d.dispose?.();
      scene.remove(root);
    },
  };
}
