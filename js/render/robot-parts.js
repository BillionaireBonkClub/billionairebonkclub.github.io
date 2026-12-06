// AI SPORTS — robot part kit (ROBOT agent).
// Procedural geometry + materials for the fighting robot. Static parts are merged per (bone, material)
// so a robot costs ~50 draw calls and ~20k triangles.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------- builds / dimensions
export const BUILDS = {
  light:  { S: 0.95, limb: 1.04, bulk: 0.86, sh: 0.93 },
  medium: { S: 1.00, limb: 1.00, bulk: 1.00, sh: 1.00 },
  heavy:  { S: 1.06, limb: 0.97, bulk: 1.22, sh: 1.16 },
};

export function makeDims(build) {
  const b = BUILDS[build] || BUILDS.medium;
  const L = b.limb;
  return {
    build: BUILDS[build] ? build : 'medium',
    S: b.S, bulk: b.bulk, sh: b.sh, limb: L,
    thigh: 0.43 * L, shin: 0.43 * L, ankle: 0.085,
    upper: 0.30 * L, fore: 0.265 * L, hand: 0.10,
    hipW: 0.1 + 0.012 * b.bulk, hipY: -0.075,
    spineOff: 0.08, spine: 0.15, chest: 0.31, neck: 0.07,
    clavX: 0.055, clavY: 0.255, shX: 0.165 * b.sh,
  };
}

// ---------------------------------------------------------------- body variants (round 4)
// Five independent armour slots, each with 4 styles. Resolved deterministically from the look:
//   look.shoulder / .chestStyle / .forearm / .back / .shin  explicit override (a name from PART_STYLES)
//   look.variant (0..3)                                     a fixed, hand-picked combination row
//   a roster look (by primary colour)                       the curated ROSTER_PARTS costume
//   otherwise                                               a hash of look.id (or the colours + head + number)
export const PART_STYLES = {
  shoulder: ['round', 'angular', 'piston', 'spiked'],
  chest:    ['shield', 'broad', 'core', 'plated'],
  forearm:  ['guard', 'gauntlet', 'blade', 'bracer'],
  back:     ['vents', 'reactor', 'fins', 'exhaust'],
  shin:     ['guard', 'segmented', 'knee', 'flared'],
};
const VARIANT_ROWS = [   // look.variant -> [shoulder, chest, forearm, back, shin]
  [0, 0, 0, 0, 0], [1, 3, 2, 2, 1], [2, 2, 3, 1, 3], [3, 1, 1, 3, 2],
];
// Curated costumes for the 24-fighter roster (v4), keyed by look.primary so no caller has to pass an id.
// Picked per character (brawlers spiked, wrestlers pistons, kickers fins...) and checked so every pair of
// fighters differs in at least 2 of the 5 slots. A recoloured / new fighter falls back to the hash.
//   order: shoulder chest forearm back shin   (R round, A angular, P piston, S spiked)
const ROSTER_PARTS = {
  '#15151a': 'A core gauntlet reactor knee',        // SOVEREIGN
  '#b3121f': 'R shield blade vents knee',           // VORTEX
  '#e8ecf2': 'A plated guard vents segmented',      // GLITCH
  '#5b6b2f': 'P broad bracer exhaust guard',        // BRICKHOUSE
  '#0d0d0d': 'R plated bracer reactor flared',      // TEMPLE
  '#1f3a93': 'R core gauntlet vents segmented',     // RICOCHET
  '#3f9e4d': 'A shield blade fins flared',          // MANTIS
  '#2bb3a3': 'R core guard fins knee',              // ZEPHYR
  '#8e1b1b': 'S broad gauntlet exhaust knee',       // HAYMAKER
  '#5a2d82': 'P plated bracer vents segmented',     // KNOTWORK
  '#f2c200': 'P shield gauntlet reactor flared',    // GRIDLOCK
  '#8a5a2b': 'P core bracer exhaust segmented',     // SCRAPHEAP
  '#ece6d2': 'R plated guard fins flared',          // LOTUS
  '#160d1e': 'S core blade fins segmented',         // RAZORFAN
  '#e6007e': 'S broad gauntlet reactor flared',     // JACKPOT
  '#3a3f47': 'A shield guard exhaust guard',        // NULLSET
  '#9c8f74': 'R broad bracer reactor segmented',    // RELIC
  '#7fc8ff': 'A core blade fins knee',              // KESTREL
  '#f3efe6': 'P core guard vents knee',             // PROTOTYPE
  '#0f5257': 'A shield blade exhaust knee',         // MONSOON
  '#7a1f3d': 'P shield bracer fins segmented',      // TENDRIL
  '#ff4d00': 'S plated blade exhaust flared',       // CINDER
  '#707780': 'P plated gauntlet exhaust guard',     // GRINDSTONE
  '#e8e8e8': 'A broad gauntlet reactor segmented',  // VOLTA
};
const SHOULDER_ABBR = { R: 'round', A: 'angular', P: 'piston', S: 'spiked' };
function strHash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function mixHash(h) { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; }
export function lookParts(look) {
  const slots = Object.keys(PART_STYLES), out = {};
  const ovr = { shoulder: look.shoulder, chest: look.chestStyle, forearm: look.forearm, back: look.back, shin: look.shin };
  const v = Number.isInteger(look.variant) ? VARIANT_ROWS[((look.variant % 4) + 4) % 4] : null;
  const known = !v && ROSTER_PARTS[String(look.primary || '').toLowerCase()];
  const kn = known ? known.split(' ') : null;
  const h = mixHash(strHash(look.id || `${look.primary}|${look.secondary}|${look.accent}|${look.head}|${look.number}|${look.build}`));
  slots.forEach((k, i) => {
    const list = PART_STYLES[k];
    if (ovr[k] && list.includes(ovr[k])) out[k] = ovr[k];
    else if (v) out[k] = list[v[i]];
    else if (kn) out[k] = i === 0 ? SHOULDER_ABBR[kn[0]] : kn[i];
    else out[k] = list[(h >>> (i * 2)) & 3];
  });
  return out;
}

// ---------------------------------------------------------------- colour helpers
function lum(c) { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
export function gloveColor(look) {
  if (look.glove) return new THREE.Color(look.glove);
  const p = new THREE.Color(look.primary), s = new THREE.Color(look.secondary);
  if (Math.abs(lum(p) - lum(s)) > 0.12) return s;
  return lum(p) > 0.25 ? new THREE.Color('#141518') : new THREE.Color('#e9e9ea');
}

// ---------------------------------------------------------------- canvas textures
const texCache = new Map();
function canvasTex(key, w, h, draw, srgb = true) {
  if (texCache.has(key)) return texCache.get(key);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  texCache.set(key, t);
  return t;
}

export function carbonTexture() {
  return canvasTex('carbon', 128, 128, (g, w, h) => {
    g.fillStyle = '#2a2c30'; g.fillRect(0, 0, w, h);
    const n = 8, s = w / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const horiz = ((x + y) & 1) === 0;
      const gr = horiz ? g.createLinearGradient(x * s, y * s, x * s, y * s + s) : g.createLinearGradient(x * s, y * s, x * s + s, y * s);
      gr.addColorStop(0, '#1a1b1e'); gr.addColorStop(0.5, '#5a5e66'); gr.addColorStop(1, '#1a1b1e');
      g.fillStyle = gr; g.fillRect(x * s + 1, y * s + 1, s - 2, s - 2);
    }
  });
}

// subtle panel-line / micro-detail bump used on every finish
export function detailBump() {
  return canvasTex('detail', 256, 256, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 1400; i++) { const v = 118 + r() * 22 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
    g.strokeStyle = '#5a5a5a'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, h * 0.5); g.lineTo(w, h * 0.5); g.moveTo(w * 0.5, 0); g.lineTo(w * 0.5, h); g.stroke();
  }, false);
}

export function decalTexture(look) {
  const kind = look.decal || 'none';
  const key = `decal:${kind}:${look.primary}:${look.secondary}:${look.accent}:${look.number}`;
  return canvasTex(key, 512, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const sec = look.secondary, acc = look.accent;
    if (kind === 'stripes') {
      g.save(); g.translate(w / 2, h / 2); g.rotate(-0.45);
      g.fillStyle = sec; g.fillRect(-60, -300, 46, 600); g.fillRect(14, -300, 18, 600);
      g.fillStyle = '#ffffff'; g.globalAlpha = 0.85; g.fillRect(-8, -300, 8, 600); g.restore();
    } else if (kind === 'flames') {
      const gr = g.createLinearGradient(0, h, 0, 0);
      gr.addColorStop(0, acc); gr.addColorStop(0.55, sec); gr.addColorStop(1, 'rgba(255,255,255,0.0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, h);
      for (let i = 0; i <= 9; i++) {
        const x = i * w / 9, tip = h * (0.12 + 0.35 * ((i * 37) % 7) / 7);
        g.quadraticCurveTo(x - w / 30, h * 0.6, x + w / 40, tip);
        g.quadraticCurveTo(x + w / 22, h * 0.55, x + w / 18, h * 0.75);
      }
      g.lineTo(w, h); g.closePath(); g.fill();
    } else if (kind === 'circuit') {
      g.strokeStyle = acc; g.lineWidth = 5; g.fillStyle = acc; g.lineCap = 'round';
      let seed = 11; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 16; i++) {
        let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y);
        for (let j = 0; j < 4; j++) { if (r() < 0.5) x += (r() - 0.5) * 220; else y += (r() - 0.5) * 140; g.lineTo(x, y); }
        g.stroke(); g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill();
      }
    } else if (kind === 'referee') {
      // official's chest patch: white rounded tag, black block letters
      const pw = w * 0.62, ph = h * 0.36, x0 = (w - pw) / 2, y0 = (h - ph) / 2, r = 18;
      g.fillStyle = '#f4f4f2'; g.beginPath();
      g.moveTo(x0 + r, y0); g.arcTo(x0 + pw, y0, x0 + pw, y0 + ph, r); g.arcTo(x0 + pw, y0 + ph, x0, y0 + ph, r);
      g.arcTo(x0, y0 + ph, x0, y0, r); g.arcTo(x0, y0, x0 + pw, y0, r); g.closePath(); g.fill();
      g.lineWidth = 6; g.strokeStyle = '#111111'; g.stroke();
      g.font = '900 58px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#111111'; g.fillText('REFEREE', w / 2, h / 2 + 3);
    } else if (kind === 'number') {
      g.font = 'italic 900 210px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 14; g.strokeStyle = sec; g.strokeText(String(look.number ?? 0), w / 2, h / 2 + 8);
      g.fillStyle = '#ffffff'; g.fillText(String(look.number ?? 0), w / 2, h / 2 + 8);
    }
  });
}

// emissive mask for 'circuit' so the traces glow
export function decalEmissive(look) {
  if (look.decal !== 'circuit') return null;
  return decalTexture(look);
}

// ---------------------------------------------------------------- materials
const SCUFF_GLSL = `
float rbHash(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float rbNoise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(rbHash(i+vec3(0,0,0)),rbHash(i+vec3(1,0,0)),f.x),mix(rbHash(i+vec3(0,1,0)),rbHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(rbHash(i+vec3(0,0,1)),rbHash(i+vec3(1,0,1)),f.x),mix(rbHash(i+vec3(0,1,1)),rbHash(i+vec3(1,1,1)),f.x),f.y),f.z); }`;

function addScuffs(mat, uni) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDamage = uni;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRbPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRbPos = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRbPos;\nuniform float uDamage;\n' + SCUFF_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (uDamage > 0.01) {
          float n = rbNoise(vRbPos*60.0)*0.55 + rbNoise(vRbPos*170.0)*0.45;
          float sc = smoothstep(0.78 - uDamage*0.2, 0.84 - uDamage*0.2, n) * smoothstep(0.35, 0.6, rbNoise(vRbPos*9.0 + 7.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*0.3 + vec3(0.015), sc * min(1.0, uDamage*1.4));
          float sc2 = smoothstep(0.93 - uDamage*0.06, 0.97, rbNoise(vRbPos*vec3(260.0, 40.0, 260.0) + 3.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55,0.56,0.58), sc2*uDamage);
        }`);
  };
  mat.customProgramCacheKey = () => 'rbscuff';
}

export function makeMaterials(look) {
  const finish = look.finish || 'gloss';
  const acc = new THREE.Color(look.accent || '#00e5ff');
  const uDamage = { value: 0 };
  const bump = detailBump();
  const bodyP = { vertexColors: true, bumpMap: bump, bumpScale: 0.25 };
  if (finish === 'gloss') Object.assign(bodyP, { metalness: 0.25, roughness: 0.38, clearcoat: 1.0, clearcoatRoughness: 0.08 });
  else if (finish === 'chrome') Object.assign(bodyP, { metalness: 0.95, roughness: 0.16, clearcoat: 0.6, clearcoatRoughness: 0.05 });
  else if (finish === 'matte') Object.assign(bodyP, { metalness: 0.35, roughness: 0.72, clearcoat: 0.0 });
  else if (finish === 'carbon') Object.assign(bodyP, { metalness: 0.3, roughness: 0.42, clearcoat: 0.8, clearcoatRoughness: 0.12, map: carbonTexture(), bumpMap: carbonTexture(), bumpScale: 0.6 });
  const body = new THREE.MeshPhysicalMaterial(bodyP);
  if (finish === 'carbon') { body.map = body.map.clone(); body.map.repeat.set(3, 3); body.map.needsUpdate = true; }
  addScuffs(body, uDamage);

  const chrome = new THREE.MeshStandardMaterial({ color: 0xc9ccd2, metalness: 1.0, roughness: 0.2, bumpMap: bump, bumpScale: 0.1 });
  const accent = new THREE.MeshStandardMaterial({ color: 0x050505, emissive: acc, emissiveIntensity: 2.6, roughness: 0.4, metalness: 0 });
  const visor = new THREE.MeshPhysicalMaterial({ color: 0x050608, emissive: acc, emissiveIntensity: 3.2, roughness: 0.08, metalness: 0.2, clearcoat: 1 });
  const glove = new THREE.MeshPhysicalMaterial({ color: gloveColor(look), metalness: 0.0, roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.35, sheen: 0.4, sheenColor: 0xffffff, sheenRoughness: 0.6 });
  const dTex = decalTexture(look), dEm = decalEmissive(look);
  const decal = new THREE.MeshStandardMaterial({ map: dTex, transparent: true, alphaTest: 0.02, depthWrite: false, roughness: 0.35, metalness: 0.1,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, emissive: dEm ? acc : 0x000000, emissiveMap: dEm, emissiveIntensity: dEm ? 1.6 : 0 });
  return { body, chrome, accent, visor, glove, decal, uDamage, accentColor: acc, baseAccent: 2.6, baseVisor: 3.2 };
}

// ---------------------------------------------------------------- referee kit
// Real-official look: black/white vertical striped shirt (stripes from bone-space x+z, ~0.034 m wide ->
// ~9-10 across the chest), black trousers + boots, plain black latex hands (no MMA gloves), calm visor head
// with a headset, REFEREE patch. No corner colours anywhere.
const STRIPE_W = 0.034;
export function refereeMaterials(mats) {
  const shirt = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.0 });
  shirt.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRfPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRfPos = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRfPos;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float rfS = (vRfPos.x + vRfPos.z) * ${(1 / (2 * STRIPE_W)).toFixed(4)};
        float rfW = fwidth(rfS) * 0.75 + 0.001;
        float rfB = smoothstep(0.5 - rfW, 0.5 + rfW, fract(rfS)) * (1.0 - smoothstep(1.0 - rfW, 1.0, fract(rfS)));
        diffuseColor.rgb *= mix(vec3(0.93, 0.93, 0.91), vec3(0.025), rfB);`);
  };
  shirt.customProgramCacheKey = () => 'rfstripe';
  const trou = new THREE.MeshStandardMaterial({ color: 0x0d0d0f, roughness: 0.78, metalness: 0.05 });
  const latex = new THREE.MeshPhysicalMaterial({ color: 0x060607, roughness: 0.32, metalness: 0.0, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  mats.shirt = shirt; mats.trou = trou; mats.latex = latex;
  mats.accent.emissive.set(0xdfe8ee); mats.visor.emissive.set(0xcfe2ee);
  mats.accentColor = mats.accent.emissive.clone(); mats.baseAccent = 0.9; mats.baseVisor = 1.6;
  mats.accent.emissiveIntensity = 0.9; mats.visor.emissiveIntensity = 1.6;
  return mats;
}
const RF_SHIRT = /^(spine|chest|clav|uarm|farm)/, RF_TROU = /^(pelvis|thigh|shin|foot)/;
export function refereeRemap(bone, slot) {
  if (RF_SHIRT.test(bone)) {
    if (slot === 'body') return 'shirt';
    if (slot === 'accent' || (slot === 'chrome' && bone === 'chest')) return null;   // (chest disc would cover the patch)
    if (slot === 'decal') return bone === 'chest' ? 'decal' : null;
  }
  if (RF_TROU.test(bone)) {
    if (slot === 'body' || slot === 'chrome') return 'trou';
    if (slot === 'accent' || slot === 'decal') return null;
  }
  if (bone.startsWith('hand')) {
    if (slot === 'glove') return null;
    return 'latex';
  }
  return slot;
}
// plain hands (back of hand + knuckles, thin) and a headset; call after buildBody/buildHead with kit.remap cleared
export function buildRefereeExtras(kit, d) {
  for (const side of ['L', 'R']) {
    const H = 'hand' + side;
    kit.add(H, 'latex', xf(rbox(0.074, 0.075, 0.036, 0.014, 2), 0, -0.07, 0.006));
    kit.add(H, 'latex', xf(cyl(0.034, 0.036, 0.03, 12), 0, -0.03, 0));
    kit.add(H, 'trou', xf(cyl(0.039, 0.039, 0.012, 12), 0, -0.018, 0));            // cuff
  }
  kit.add('head', 'trou', xf(tor(0.118, 0.008, 6, 22, Math.PI), 0, 0.105, -0.01));          // headband over the top
  for (const s of [-1, 1]) kit.add('head', 'trou', xf(cyl(0.042, 0.042, 0.03, 16), s * 0.118, 0.105, -0.01, 0, 0, Math.PI / 2));
  kit.add('head', 'trou', xf(tube([[0.125, 0.095, 0.01], [0.115, 0.07, 0.07], [0.07, 0.05, 0.12]], 0.005, 8), 0, 0, 0)); // boom mic
  kit.add('head', 'chrome', xf(sph(0.011, 8, 6), 0.066, 0.05, 0.122));
}

// palette of vertex colours (linear) for the 'body' material
export function makePalette(look) {
  const fin = look.finish || 'gloss';
  const P = new THREE.Color(look.primary || '#c21d2b'), S = new THREE.Color(look.secondary || '#e8e8e8');
  const frame = new THREE.Color('#202329'), metal = new THREE.Color('#3b4048'), dark = new THREE.Color('#0d0e11');
  let armor = P.clone(), trim = S.clone();
  if (fin === 'carbon') { armor = new THREE.Color('#5c6068'); trim = P.clone(); }
  if (fin === 'chrome') { armor = P.clone().lerp(new THREE.Color('#ffffff'), 0.12); }
  return { armor, trim, frame, metal, dark, shorts: P.clone(), white: new THREE.Color('#d8dadf') };
}

// ---------------------------------------------------------------- geometry helpers
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
export function xf(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _q.setFromEuler(_e.set(rx, ry, rz, 'XYZ'));
  _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
  geo.applyMatrix4(_m);
  return geo;
}
export const rbox = (w, h, d, r = 0.012, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
export const cyl = (rt, rb, h, seg = 14, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
export const sph = (r, ws = 14, hs = 10) => new THREE.SphereGeometry(r, ws, hs);
export const tor = (r, t, rs = 6, ts = 18, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, rs, ts, arc);
export function lathe(profile, seg = 14) { return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), seg); }
export function tube(pts, r = 0.008, seg = 10) {
  const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(c, seg, r, 5, false);
}
// bevelled plate from a 2D outline (in XY), extruded along Z, centred on z=0
export function plate(outline, depth = 0.02, bevel = 0.008, curveSegs = 6) {
  const sh = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: curveSegs });
  g.translate(0, 0, -depth / 2);
  return g;
}

// ---------------------------------------------------------------- kit (merge per bone + slot)
export class Kit {
  constructor() { this.parts = new Map(); this.tris = 0; this.boneScale = {}; }
  add(bone, slot, geo, color) {
    if (this.remap) { slot = this.remap(bone, slot); if (!slot) { geo.dispose(); return geo; } }
    let g = geo.index ? geo.toNonIndexed() : geo;
    const bs = this.boneScale[bone]; if (bs) g.scale(bs[0], bs[1], bs[2]);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    const c = color || { r: 1, g: 1, b: 1 };
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const key = bone + '|' + slot;
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(g);
    return g;
  }
  build(bones, mats) {
    const meshes = [];
    for (const [key, list] of this.parts) {
      const [bone, slot] = key.split('|');
      const g = mergeGeometries(list, false);
      list.forEach(x => x.dispose());
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mats[slot]);
      m.castShadow = slot !== 'decal' && slot !== 'accent';
      m.receiveShadow = slot === 'body' || slot === 'glove';
      m.name = key;
      bones[bone].add(m);
      this.tris += g.attributes.position.count / 3;
      meshes.push(m);
    }
    return meshes;
  }
}

// ---------------------------------------------------------------- the robot body kit
// Bone conventions (see robot.js):
//  torso bones: +Y up, +Z front, +X = robot's LEFT.
//  arm bones extend along -Y; +Z = back of the arm (elbow point); lateral side = -X for L, +X for R.
//  leg bones extend along -Y; +Z = front (kneecap); lateral side = +X for L, -X for R.
//  hand: glove extends along -Y, palm faces +Z.  foot: toes +Z, sole at y = -ankle.
export function buildBody(kit, d, look, pal, parts) {
  parts = parts || lookParts(look);
  const b = d.bulk, sh = d.sh;
  const A = pal.armor, T = pal.trim, F = pal.frame, M = pal.metal, K = pal.dark, SH = pal.shorts;
  const heavy = d.build === 'heavy', light = d.build === 'light';
  kit.boneScale.chest = [1, d.chest / 0.27, 1];
  kit.boneScale.spine = [1, d.spine / 0.11, 1];

  // ---------- pelvis: fight shorts / waist plate (primary colour)
  kit.add('pelvis', 'body', xf(rbox(0.31 * b, 0.16, 0.205 * (0.9 + 0.1 * b), 0.05, 3), 0, -0.035, 0), SH);
  kit.add('pelvis', 'body', xf(rbox(0.31 * b, 0.045, 0.215 * (0.9 + 0.1 * b), 0.018, 2), 0, 0.045, 0), T);          // waistband
  kit.add('pelvis', 'body', xf(rbox(0.11, 0.06, 0.03, 0.01, 1), 0, 0.03, 0.105 * (0.9 + 0.1 * b)), F);              // belt plate
  kit.add('pelvis', 'accent', xf(rbox(0.075, 0.008, 0.01, 0.003, 1), 0, 0.03, 0.121 * (0.9 + 0.1 * b)));
  for (const s of [-1, 1]) {
    kit.add('pelvis', 'body', xf(rbox(0.02, 0.12, 0.13, 0.008, 1), s * 0.152 * b, -0.04, 0), T);                    // side panel (shorts stripe)
    kit.add('pelvis', 'accent', xf(rbox(0.006, 0.10, 0.008, 0.002, 1), s * 0.163 * b, -0.04, 0.045));
    kit.add('pelvis', 'chrome', xf(sph(0.05, 12, 8), s * d.hipW, d.hipY, 0));                                         // hip ball
  }

  // ---------- spine / abdomen: core + segmented ab plates + obliques + spine column + cables
  kit.add('spine', 'body', xf(rbox(0.25 * b, 0.13, 0.17 * (0.9 + 0.1 * b), 0.045, 2), 0, 0.055, -0.005), F);
  for (let i = 0; i < 3; i++) {
    const y = 0.012 + i * 0.043;
    kit.add('spine', 'body', xf(rbox(0.15 * b, 0.038, 0.035, 0.012, 2), 0, y, 0.07 * (0.9 + 0.1 * b), -0.06, 0, 0), i === 2 ? T : A);
    for (const sd of [-1, 1]) kit.add('spine', 'body', xf(rbox(0.035, 0.036, 0.12, 0.012, 1), sd * 0.1 * b, y, 0.0, 0, 0, sd * 0.06), M);
  }
  kit.add('spine', 'accent', xf(rbox(0.008, 0.1, 0.008, 0.003, 1), 0, 0.055, 0.092 * (0.9 + 0.1 * b), -0.06, 0, 0));
  kit.add('spine', 'chrome', xf(cyl(0.022, 0.022, 0.15, 10), 0, 0.06, -0.075));
  for (let i = 0; i < 3; i++) kit.add('spine', 'chrome', xf(cyl(0.034, 0.034, 0.016, 10), 0, 0.012 + i * 0.045, -0.075));
  for (const sd of [-1, 1]) kit.add('spine', 'body', xf(tube([[sd * 0.085 * b, -0.04, -0.06], [sd * 0.12 * b, 0.05, -0.05], [sd * 0.095 * b, 0.14, -0.06]], 0.009, 8), 0, 0, 0), K);

  // ---------- chest: frame, layered armour, back plate, collar, reactor
  const cw = 0.39 * (0.85 + 0.15 * b) * (heavy ? 1.05 : 1), cd = 0.235 * (0.88 + 0.12 * b);
  kit.add('chest', 'body', xf(rbox(cw * 0.9, 0.26, cd, 0.05, 3), 0, 0.12, -0.005), F);                               // core
  buildChestFront(kit, parts.chest, cw, cd, sh, pal, look);
  buildBackUnit(kit, parts.back, cw, cd, pal, look);
  // lat / side armour + trapezius (all variants)
  for (const s of [-1, 1]) {
    kit.add('chest', 'body', xf(rbox(0.035, 0.17, cd * 0.8, 0.014, 2), s * cw * 0.47, 0.1, -0.01, 0, 0, s * 0.08), A);
    kit.add('chest', 'body', xf(rbox(0.012, 0.12, 0.05, 0.004, 1), s * cw * 0.5, 0.1, cd * 0.3), K);
    kit.add('chest', 'body', xf(rbox(0.09 * sh, 0.035, 0.11, 0.014, 2), s * 0.085 * sh, 0.245, -0.01, 0, 0, -s * 0.28), A);
  }
  // collar ring
  kit.add('chest', 'chrome', xf(tor(0.062, 0.014, 6, 20), 0, 0.265, -0.005, Math.PI / 2, 0, 0));

  // ---------- neck
  kit.add('neck', 'chrome', xf(cyl(0.034, 0.04, d.neck + 0.03, 12), 0, d.neck / 2, 0));
  for (let i = 0; i < 3; i++) kit.add('neck', 'body', xf(tor(0.042, 0.008, 5, 14), 0, 0.012 + i * 0.026, 0, Math.PI / 2, 0, 0), F);
  for (const s of [-1, 1]) kit.add('neck', 'body', xf(tube([[s * 0.04, -0.01, 0.02], [s * 0.05, 0.05, 0.0], [s * 0.035, 0.1, -0.01]], 0.007, 6), 0, 0, 0), K);

  // ---------- arms
  for (const side of ['L', 'R']) buildArm(kit, side, d, pal, parts);
  // ---------- legs
  for (const side of ['L', 'R']) buildLeg(kit, side, d, pal, look, parts);
}

// lay a plate flat-ish then tilt: chain of two transforms (xf composes XYZ Euler, which can't express "then about world Z")
const xf2 = (g, r1, x, y, z, rx = 0, ry = 0, rz = 0) => xf(xf(g, 0, 0, 0, r1[0], r1[1], r1[2]), x, y, z, rx, ry, rz);
// a tapered cone from p0 to p1 (radius r0 -> r1)
function spike(p0, p1, r0, r1 = 0.002, seg = 8) {
  const a = new THREE.Vector3(...p0), dv = new THREE.Vector3(...p1).sub(a), len = dv.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, seg);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dv.normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}

function chestDecal(kit, look, cw, cd, y, k, dz = 0) {
  if ((look.decal || 'none') === 'none') return;
  kit.add('chest', 'decal', xf(new THREE.PlaneGeometry(cw * 0.88 * k, cw * 0.44 * k), 0, y, cd / 2 + 0.0265 + dz, -0.12, 0, 0));
}

function buildChestFront(kit, style, cw, cd, sh, pal, look) {
  const A = pal.armor, T = pal.trim, K = pal.dark, F = pal.frame;
  const z0 = cd / 2 - 0.004;
  const reactor = (y, r, z) => {
    kit.add('chest', 'chrome', xf(cyl(r * 1.45, r * 1.45, 0.012, 18), 0, y, z, Math.PI / 2 - 0.12, 0, 0));
    kit.add('chest', 'accent', xf(cyl(r, r, 0.01, 18), 0, y, z + 0.006, Math.PI / 2 - 0.12, 0, 0));
  };
  if (style === 'broad') {
    // squared breastplate + a heavy yoke bar across the collarbones, side vents
    const cp = [[-0.52, 0.42], [0.52, 0.42], [0.6, 0.22], [0.5, -0.32], [0.24, -0.5], [-0.24, -0.5], [-0.5, -0.32], [-0.6, 0.22]].map(([x, y]) => [x * cw * 0.95, y * 0.22]);
    kit.add('chest', 'body', xf(plate(cp, 0.03, 0.01), 0, 0.14, z0, -0.12, 0, 0), A);
    kit.add('chest', 'body', xf(rbox(cw * 1.04, 0.048, 0.07, 0.016, 2), 0, 0.232, cd * 0.22, -0.12, 0, 0), T);
    kit.add('chest', 'accent', xf(rbox(cw * 0.86, 0.007, 0.01, 0.003, 1), 0, 0.207, cd / 2 + 0.03, -0.12, 0, 0));
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) kit.add('chest', 'body', xf(rbox(0.012, 0.06, 0.012, 0.004, 1), s * (cw * 0.36 + i * 0.016), 0.085, cd / 2 + 0.018, -0.12, 0, 0), K);
      kit.add('chest', 'chrome', xf(sph(0.011, 8, 6), s * cw * 0.46, 0.232, cd / 2 + 0.012));
    }
    reactor(0.205, 0.014, cd / 2 + 0.032);
    chestDecal(kit, look, cw, cd, 0.115, 0.9);
  } else if (style === 'core') {
    // octagonal plate, a big ringed power core at the top of the sternum, collar plates
    const o = [[-0.36, 0.5], [0.36, 0.5], [0.56, 0.24], [0.56, -0.2], [0.32, -0.5], [-0.32, -0.5], [-0.56, -0.2], [-0.56, 0.24]].map(([x, y]) => [x * cw * 0.95, y * 0.22]);
    kit.add('chest', 'body', xf(plate(o, 0.03, 0.012), 0, 0.15, z0, -0.12, 0, 0), A);
    kit.add('chest', 'body', xf(cyl(0.056, 0.056, 0.02, 20), 0, 0.205, cd / 2 + 0.022, Math.PI / 2 - 0.12, 0, 0), K);
    kit.add('chest', 'chrome', xf(tor(0.047, 0.01, 8, 24), 0, 0.205, cd / 2 + 0.033, -0.12, 0, 0));
    kit.add('chest', 'accent', xf(cyl(0.032, 0.032, 0.012, 20), 0, 0.205, cd / 2 + 0.03, Math.PI / 2 - 0.12, 0, 0));
    for (let i = 0; i < 4; i++) {   // spokes over the glow
      const a = i * Math.PI / 4 + Math.PI / 8;
      kit.add('chest', 'chrome', xf(rbox(0.066, 0.006, 0.006, 0.002, 1), 0, 0.205, cd / 2 + 0.038, -0.12, 0, a));
    }
    for (const s of [-1, 1]) {
      const pp = [[0, 0.5], [1, 0.5], [1.05, 0.1], [0.55, -0.5], [0.1, -0.2]].map(([x, y]) => [s * x * cw * 0.32, y * 0.08]);
      if (s < 0) pp.reverse();
      kit.add('chest', 'body', xf(plate(pp, 0.014, 0.006), s * cw * 0.17, 0.222, cd / 2 + 0.012, -0.2, s * 0.2, 0), T);
    }
    chestDecal(kit, look, cw, cd, 0.085, 0.72);
  } else if (style === 'plated') {
    // three overlapping horizontal lames (lamellar breastplate), each a step narrower
    kit.add('chest', 'body', xf(rbox(cw * 0.9, 0.2, 0.024, 0.01, 2), 0, 0.14, cd / 2 - 0.012, -0.12, 0, 0), F);
    for (let i = 0; i < 3; i++) {
      const w = cw * (1.0 - i * 0.12), y = 0.215 - i * 0.068;
      kit.add('chest', 'body', xf(rbox(w, 0.074, 0.028, 0.012, 2), 0, y, cd / 2 + 0.002 - i * 0.002, -0.3, 0, 0), i === 0 ? T : A);
      kit.add('chest', 'chrome', xf(sph(0.008, 8, 6), -w * 0.44, y - 0.02, cd / 2 + 0.02, 0, 0, 0));
      kit.add('chest', 'chrome', xf(sph(0.008, 8, 6), w * 0.44, y - 0.02, cd / 2 + 0.02, 0, 0, 0));
    }
    kit.add('chest', 'accent', xf(rbox(cw * 0.8, 0.007, 0.01, 0.003, 1), 0, 0.183, cd / 2 + 0.024, -0.3, 0, 0));
    chestDecal(kit, look, cw, cd, 0.12, 0.88, 0.004);
  } else {
    // shield (the original): shield plate + layered pecs + sternum reactor
    const cp = [[-0.5, 0.5], [0.5, 0.5], [0.56, 0.1], [0.36, -0.42], [0.0, -0.52], [-0.36, -0.42], [-0.56, 0.1]].map(([x, y]) => [x * cw * 0.95, y * 0.22]);
    kit.add('chest', 'body', xf(plate(cp, 0.03, 0.012), 0, 0.15, z0, -0.12, 0, 0), A);
    for (const s of [-1, 1]) {
      const pp = [[0, 0.5], [1, 0.5], [1.05, 0.05], [0.7, -0.45], [0.0, -0.5]].map(([x, y]) => [s * x * cw * 0.42, y * 0.12]);
      if (s < 0) pp.reverse();
      kit.add('chest', 'body', xf(plate(pp, 0.016, 0.007), s * 0.012, 0.195, cd / 2 + 0.016, -0.16, s * 0.12, 0), T);
      kit.add('chest', 'accent', xf(rbox(0.07 * cw / 0.34, 0.007, 0.01, 0.003, 1), s * cw * 0.24, 0.12, cd / 2 + 0.03, 0, s * 0.18, s * 0.55));
    }
    kit.add('chest', 'chrome', xf(cyl(0.028, 0.028, 0.012, 16), 0, 0.12, cd / 2 + 0.028, Math.PI / 2 - 0.12, 0, 0));
    kit.add('chest', 'accent', xf(cyl(0.019, 0.019, 0.01, 16), 0, 0.12, cd / 2 + 0.034, Math.PI / 2 - 0.12, 0, 0));
    chestDecal(kit, look, cw, cd, 0.12, 1);
  }
}

function buildBackUnit(kit, style, cw, cd, pal, look) {
  const A = pal.armor, T = pal.trim, K = pal.dark;
  const zb = -cd / 2;
  kit.add('chest', 'body', xf(rbox(cw * 0.8, 0.2, 0.045, 0.02, 2), 0, 0.14, zb - 0.005, 0.06, 0, 0), A);   // back plate (all)
  if (style === 'reactor') {
    // upright reactor canister between the shoulder blades, glowing bands
    kit.add('chest', 'body', xf(rbox(cw * 0.42, 0.17, 0.03, 0.01, 1), 0, 0.14, zb - 0.032, 0.06, 0, 0), K);
    kit.add('chest', 'body', xf(cyl(0.048, 0.048, 0.17, 16), 0, 0.15, zb - 0.075, 0.06, 0, 0), K);
    for (let i = 0; i < 3; i++) kit.add('chest', 'accent', xf(cyl(0.05, 0.05, 0.012, 16), 0, 0.1 + i * 0.045, zb - 0.075 + (i - 1) * 0.003, 0.06, 0, 0));
    for (const y of [0.06, 0.24]) kit.add('chest', 'chrome', xf(cyl(0.056, 0.052, 0.022, 16), 0, y, zb - 0.075 + (y - 0.15) * 0.06, 0.06, 0, 0));
    for (const s of [-1, 1]) kit.add('chest', 'body', xf(tube([[s * 0.05, 0.22, zb - 0.07], [s * 0.1, 0.23, zb - 0.04], [s * 0.12, 0.2, zb - 0.01]], 0.008, 6), 0, 0, 0), K);
  } else if (style === 'fins') {
    // twin swept dorsal fins
    kit.add('chest', 'body', xf(rbox(cw * 0.5, 0.12, 0.03, 0.012, 1), 0, 0.15, zb - 0.035, 0.06, 0, 0), K);
    const fin = [[0, 0], [0.07, 0.0], [0.21, 0.17], [0.185, 0.2], [0.0, 0.125]];
    for (const s of [-1, 1]) {
      const tl = s * 0.36, x0 = s * 0.07, y0 = 0.08, z0 = zb - 0.03;
      kit.add('chest', 'body', xf2(plate(fin, 0.014, 0.006), [0, Math.PI / 2, 0], x0, y0, z0, 0, 0, tl), A);
      const P = (u, v) => [x0 - v * Math.sin(tl), y0 + v * Math.cos(tl), z0 - u];
      kit.add('chest', 'accent', tube([P(0.0, 0.133), P(0.1, 0.17), P(0.19, 0.208)], 0.0045, 8));
      kit.add('chest', 'body', xf(rbox(0.03, 0.05, 0.05, 0.01, 1), x0, y0 + 0.01, z0 + 0.01), K);
    }
    for (let i = 0; i < 2; i++) kit.add('chest', 'accent', xf(rbox(cw * 0.3, 0.008, 0.008, 0.003, 1), 0, 0.13 + i * 0.035, zb - 0.052, 0.06, 0, 0));
  } else if (style === 'exhaust') {
    // twin exhaust stacks over the shoulders, glowing mouths
    kit.add('chest', 'body', xf(rbox(cw * 0.55, 0.13, 0.035, 0.012, 1), 0, 0.13, zb - 0.035, 0.06, 0, 0), K);
    for (const s of [-1, 1]) {
      const x = s * 0.07, y = 0.17, z = zb - 0.07;
      kit.add('chest', 'body', xf(cyl(0.028, 0.034, 0.2, 14), x, y, z, -0.32, 0, 0), K);
      kit.add('chest', 'chrome', xf(cyl(0.036, 0.036, 0.022, 14), x, y - 0.057, z + 0.019, -0.32, 0, 0));
      kit.add('chest', 'chrome', xf(tor(0.03, 0.008, 6, 16), x, y + 0.097, z - 0.032, Math.PI / 2 - 0.32, 0, 0));
      kit.add('chest', 'accent', xf(cyl(0.025, 0.025, 0.008, 14), x, y + 0.101, z - 0.034, -0.32, 0, 0));
    }
    kit.add('chest', 'body', xf(rbox(0.2, 0.03, 0.05, 0.01, 1), 0, 0.09, zb - 0.06, 0.06, 0, 0), T);
  } else {
    // vents (original): inset + 3 glowing slats + the back decal
    kit.add('chest', 'body', xf(rbox(cw * 0.5, 0.12, 0.03, 0.012, 1), 0, 0.15, zb - 0.035, 0.06, 0, 0), K);
    for (let i = 0; i < 3; i++) kit.add('chest', 'accent', xf(rbox(cw * 0.36, 0.008, 0.008, 0.003, 1), 0, 0.12 + i * 0.03, zb - 0.052, 0.06, 0, 0));
    if ((look.decal || 'none') !== 'none') kit.add('chest', 'decal', xf(new THREE.PlaneGeometry(cw * 0.62, cw * 0.31), 0, 0.15, zb - 0.054, 0.06, Math.PI, 0));
  }
}

// mirror a 2D outline for the arm's lateral side (keeps the winding consistent)
const mirrorX = (pts, s) => (s < 0 ? pts.map(([x, y]) => [-x, y]).reverse() : pts);

function buildShoulder(kit, style, U, lat, sh, pal) {
  const A = pal.armor, T = pal.trim, K = pal.dark;
  if (style === 'angular') {
    // faceted hex cap + a pointed side plate: hard edges where 'round' is soft
    const top = mirrorX([[-0.055, -0.072], [0.068, -0.078], [0.1, 0], [0.068, 0.078], [-0.055, 0.072], [-0.07, 0]].map(([x, y]) => [x * sh, y * sh]), lat);
    kit.add(U, 'body', xf2(plate(top, 0.018, 0.007), [-Math.PI / 2, 0, 0], lat * 0.01, 0.05 * sh, 0, 0, 0, -lat * 0.32), A);
    kit.add(U, 'body', xf(rbox(0.1 * sh, 0.05 * sh, 0.12 * sh, 0.012, 2), lat * 0.012, 0.012, 0), K);
    const sideP = [[-0.075, 0.035], [0.075, 0.035], [0.065, -0.06], [0, -0.115], [-0.065, -0.06]].map(([x, y]) => [x * sh, y * sh]);
    kit.add(U, 'body', xf2(plate(sideP, 0.016, 0.006), [0, Math.PI / 2, 0], lat * 0.088 * sh, -0.005, 0, 0, 0, lat * 0.16), T);
    kit.add(U, 'accent', xf(rbox(0.006, 0.006, 0.12 * sh, 0.002, 1), lat * 0.108 * sh, 0.006, 0, 0, 0, lat * 0.16));
    kit.add(U, 'body', xf(rbox(0.02, 0.05 * sh, 0.1 * sh, 0.006, 1), lat * 0.07 * sh, -0.1, 0, 0, 0, lat * 0.1), A);
  } else if (style === 'piston') {
    // small cap with the deltoid hydraulics exposed
    kit.add(U, 'body', xf(sph(1, 14, 8), lat * 0.008, 0.012, 0, 0, 0, 0, 0.066 * sh, 0.044 * sh, 0.066 * sh), A);
    kit.add(U, 'body', xf(tor(0.058 * sh, 0.008, 5, 18), lat * 0.008, -0.004, 0, Math.PI / 2, 0, 0), T);
    for (const z of [-0.038, 0.038]) {
      const x0 = lat * 0.06 * sh;
      kit.add(U, 'chrome', xf(cyl(0.008, 0.008, 0.12, 8), x0, -0.06, z * sh, 0, 0, lat * 0.06));
      kit.add(U, 'body', xf(cyl(0.016, 0.016, 0.06, 10), x0 + lat * 0.006, -0.13, z * sh, 0, 0, lat * 0.06), K);
      kit.add(U, 'chrome', xf(sph(0.014, 8, 6), x0 - lat * 0.002, 0.0, z * sh));
      kit.add(U, 'accent', xf(cyl(0.017, 0.017, 0.006, 10), x0 + lat * 0.008, -0.155, z * sh, 0, 0, lat * 0.06));
    }
    kit.add(U, 'body', xf(rbox(0.022, 0.1, 0.06 * sh, 0.008, 1), lat * 0.058 * sh, -0.09, 0, 0, 0, lat * 0.06), T);
  } else if (style === 'spiked') {
    // heavy dome ringed by a trim band, three spikes raking out and up
    kit.add(U, 'body', xf(sph(1, 16, 10), lat * 0.016, 0.004, 0, 0, 0, 0, 0.09 * sh, 0.066 * sh, 0.088 * sh), A);
    kit.add(U, 'body', xf(tor(0.08 * sh, 0.011, 6, 20), lat * 0.016, -0.012, 0, Math.PI / 2, 0, lat * 0.12), T);
    for (const [y, z, len] of [[0.03, -0.04, 0.07], [0.045, 0.0, 0.085], [0.03, 0.04, 0.07]]) {
      const p0 = [lat * 0.06 * sh, y * sh, z * sh];
      kit.add(U, 'chrome', spike(p0, [p0[0] + lat * len * 0.75 * sh, p0[1] + len * 0.6 * sh, p0[2] * 1.4], 0.017, 0.002, 8));
    }
    kit.add(U, 'body', xf(rbox(0.02, 0.06 * sh, 0.1 * sh, 0.008, 1), lat * 0.07 * sh, -0.085, 0, 0, 0, lat * 0.12), T);
    kit.add(U, 'accent', xf(rbox(0.006, 0.006, 0.09 * sh, 0.002, 1), lat * 0.082 * sh, -0.062, 0, 0, 0, lat * 0.12));
  } else {
    // round (original): domed cap + overlapping lames down the outside of the arm
    kit.add(U, 'body', xf(sph(1, 16, 10), lat * 0.012, 0.0, 0, 0, 0, 0, 0.082 * sh, 0.058 * sh, 0.08 * sh), A);
    kit.add(U, 'body', xf(rbox(0.11 * sh, 0.022, 0.13 * sh, 0.01, 2), lat * 0.02, 0.045 * sh, 0, 0, 0, lat * 0.35), T);
    kit.add(U, 'body', xf(rbox(0.024, 0.07 * sh, 0.12 * sh, 0.01, 2), lat * 0.074 * sh, -0.045, 0, 0, 0, lat * 0.25), T);
    kit.add(U, 'body', xf(rbox(0.02, 0.055 * sh, 0.105 * sh, 0.009, 1), lat * 0.068 * sh, -0.092, 0, 0, 0, lat * 0.12), A);
    kit.add(U, 'accent', xf(rbox(0.006, 0.006, 0.105 * sh, 0.002, 1), lat * 0.088 * sh, -0.075, 0, 0, 0, lat * 0.25));
  }
}

function buildForearm(kit, style, Fo, lat, b, L2, pal) {
  const A = pal.armor, T = pal.trim, K = pal.dark;
  if (style === 'gauntlet') {
    // short guard + a flared armoured cuff at the wrist
    kit.add(Fo, 'body', xf(rbox(0.07 * b, 0.11, 0.028, 0.012, 2), 0, -0.1, 0.036 * b, -0.04, 0, 0), A);
    kit.add(Fo, 'body', xf(lathe([[0.04 * b, -L2 + 0.025], [0.06 * b, -L2 + 0.035], [0.058 * b, -L2 + 0.075], [0.046 * b, -L2 + 0.115], [0.04 * b, -L2 + 0.12]], 16), 0, 0, 0), T);
    kit.add(Fo, 'accent', xf(tor(0.05 * b, 0.005, 5, 18), 0, -L2 + 0.1, 0, Math.PI / 2, 0, 0));
    kit.add(Fo, 'body', xf(rbox(0.024, 0.1, 0.05 * b, 0.009, 1), lat * 0.042 * b, -0.1, 0), T);
  } else if (style === 'blade') {
    // full guard + a swept elbow blade on the ulna
    kit.add(Fo, 'body', xf(rbox(0.075 * b, 0.19, 0.03, 0.013, 2), 0, -0.135, 0.036 * b, -0.04, 0, 0), A);
    const fin = [[0, 0.02], [0.055, 0.045], [0.04, -0.03], [0, -0.17]];
    kit.add(Fo, 'body', xf2(plate(fin, 0.01, 0.004), [0, -Math.PI / 2, 0], 0, -0.03, 0.05 * b, -0.04, 0, 0), T);
    kit.add(Fo, 'accent', xf(rbox(0.008, 0.15, 0.006, 0.002, 1), lat * 0.026 * b, -0.135, 0.05 * b, -0.04, 0, 0));
  } else if (style === 'bracer') {
    // three banded armour rings, rivets
    for (let i = 0; i < 3; i++) {
      const y = -0.065 - i * 0.06;
      kit.add(Fo, 'body', xf(cyl(0.05 * b - i * 0.002, 0.052 * b - i * 0.002, 0.044, 16), 0, y, 0.004), i === 1 ? T : A);
      kit.add(Fo, 'chrome', xf(sph(0.007, 6, 4), 0, y, 0.054 * b));
      kit.add(Fo, 'chrome', xf(sph(0.007, 6, 4), lat * 0.052 * b, y, 0.004));
    }
    kit.add(Fo, 'accent', xf(tor(0.053 * b, 0.004, 4, 18), 0, -0.155, 0.004, Math.PI / 2, 0, 0));
  } else {
    // guard (original): ulna guard + lateral strip
    kit.add(Fo, 'body', xf(rbox(0.075 * b, 0.19, 0.03, 0.013, 2), 0, -0.135, 0.036 * b, -0.04, 0, 0), A);
    kit.add(Fo, 'body', xf(rbox(0.028, 0.17, 0.065 * b, 0.011, 2), lat * 0.04 * b, -0.14, 0.0), T);
    kit.add(Fo, 'accent', xf(rbox(0.008, 0.15, 0.006, 0.002, 1), 0, -0.135, 0.053 * b, -0.04, 0, 0));
  }
  kit.add(Fo, 'chrome', xf(cyl(0.007, 0.007, 0.15, 8), -lat * 0.03 * b, -0.13, -0.025 * b));
  kit.add(Fo, 'chrome', xf(tor(0.036, 0.008, 5, 14), 0, -L2 + 0.02, 0, Math.PI / 2, 0, 0));
}

function buildShinArmour(kit, style, Sn, lat, b, pal) {
  const A = pal.armor, T = pal.trim;
  if (style === 'segmented') {
    for (let i = 0; i < 3; i++) {
      const y = -0.1 - i * 0.105;
      kit.add(Sn, 'body', xf(rbox(0.09 * b - i * 0.006, 0.12, 0.036, 0.014, 2), 0, y, 0.044 * b + i * 0.002, 0.16, 0, 0), i === 1 ? T : A);
    }
    kit.add(Sn, 'accent', xf(rbox(0.05 * b, 0.007, 0.008, 0.002, 1), 0, -0.258, 0.07 * b, 0.16, 0, 0));
    kit.add(Sn, 'accent', xf(rbox(0.05 * b, 0.007, 0.008, 0.002, 1), 0, -0.153, 0.068 * b, 0.16, 0, 0));
  } else if (style === 'knee') {
    // a big pointed knee armour over a shorter guard
    const kp = [[-0.055, 0.04], [0.055, 0.04], [0.06, -0.04], [0, -0.1], [-0.06, -0.04]].map(([x, y]) => [x * b, y]);
    kit.add(Sn, 'body', xf(plate(kp, 0.026, 0.01), 0, -0.03, 0.07 * b, -0.18, 0, 0), T);
    kit.add(Sn, 'accent', xf(rbox(0.008, 0.07, 0.006, 0.002, 1), 0, -0.065, 0.092 * b, -0.18, 0, 0));
    kit.add(Sn, 'body', xf(rbox(0.082 * b, 0.22, 0.036, 0.016, 2), 0, -0.26, 0.042 * b, 0.04, 0, 0), A);
  } else if (style === 'flared') {
    // greave that flares into wings under the knee
    const g = [[-0.045, -0.31], [0.045, -0.31], [0.052, -0.08], [0.085, 0.0], [0.06, 0.03], [-0.06, 0.03], [-0.085, 0.0], [-0.052, -0.08]].map(([x, y]) => [x * b, y]);
    kit.add(Sn, 'body', xf(plate(g, 0.026, 0.01), 0, -0.055, 0.046 * b, 0.04, 0, 0), A);
    kit.add(Sn, 'body', xf(rbox(0.04 * b, 0.2, 0.014, 0.005, 1), 0, -0.24, 0.068 * b, 0.04, 0, 0), T);
    for (const s of [-1, 1]) kit.add(Sn, 'accent', xf(rbox(0.04 * b, 0.006, 0.008, 0.002, 1), s * 0.05 * b, -0.04, 0.066 * b, 0.04, 0, s * 0.45));
  } else {
    kit.add(Sn, 'body', xf(rbox(0.088 * b, 0.33, 0.04, 0.018, 2), 0, -0.22, 0.042 * b, 0.04, 0, 0), A);               // shin guard
    kit.add(Sn, 'body', xf(rbox(0.05 * b, 0.26, 0.016, 0.006, 1), 0, -0.22, 0.065 * b, 0.04, 0, 0), T);
    kit.add(Sn, 'accent', xf(rbox(0.008, 0.2, 0.006, 0.002, 1), 0, -0.22, 0.075 * b, 0.04, 0, 0));
  }
}

function buildArm(kit, side, d, pal, parts) {
  const b = d.bulk * 1.3, sh = d.sh, A = pal.armor, T = pal.trim, F = pal.frame, K = pal.dark;
  const lat = side === 'L' ? -1 : 1;
  const U = 'uarm' + side, Fo = 'farm' + side, H = 'hand' + side;
  const L1 = d.upper, L2 = d.fore;
  // shoulder ball + pauldron (layered)
  kit.add(U, 'chrome', xf(sph(0.052, 12, 8), 0, 0, 0));
  buildShoulder(kit, parts.shoulder, U, lat, sh, pal);
  // core + bicep + triceps
  kit.add(U, 'body', xf(lathe([[0, -L1 + 0.02], [0.036 * b, -L1 + 0.03], [0.044 * b, -L1 * 0.7], [0.05 * b, -L1 * 0.4], [0.046 * b, -0.05], [0, -0.03]], 12), 0, 0, 0), F);
  kit.add(U, 'body', xf(rbox(0.07 * b, 0.13, 0.036, 0.014, 2), 0, -0.16, -0.036 * b, 0.06, 0, 0), A);
  kit.add(U, 'body', xf(rbox(0.03, 0.15, 0.07 * b, 0.012, 2), lat * 0.04 * b, -0.17, 0.005), T);
  kit.add(U, 'chrome', xf(cyl(0.008, 0.008, 0.17, 8), 0, -0.16, 0.048 * b));
  kit.add(U, 'body', xf(cyl(0.015, 0.015, 0.07, 10), 0, -0.1, 0.048 * b), K);
  kit.add(U, 'accent', xf(rbox(0.006, 0.12, 0.01, 0.002, 1), lat * 0.056 * b, -0.17, 0.005));
  // elbow hinge + cap
  kit.add(U, 'chrome', xf(cyl(0.036, 0.036, 0.092 * b, 14), 0, -L1, 0, 0, 0, Math.PI / 2));
  kit.add(U, 'body', xf(cyl(0.025, 0.025, 0.1 * b, 10), 0, -L1, 0, 0, 0, Math.PI / 2), K);
  kit.add(U, 'body', xf(rbox(0.055, 0.055, 0.035, 0.014, 2), 0, -L1 + 0.005, 0.032), A);

  // forearm
  kit.add(Fo, 'body', xf(lathe([[0, -L2 + 0.01], [0.032 * b, -L2 + 0.02], [0.04 * b, -L2 * 0.55], [0.045 * b, -L2 * 0.25], [0.035 * b, -0.02], [0, 0]], 12), 0, 0, 0), F);
  buildForearm(kit, parts.forearm, Fo, lat, b, L2, pal);

  // hand: MMA open-finger glove (compact fist: padded back of hand + knuckle roll, exposed robotic fingers on the palm side)
  kit.add(H, 'body', xf(cyl(0.036, 0.04, 0.03, 12), 0, -0.01, 0), F);                                    // wrist joint
  kit.add(H, 'glove', xf(cyl(0.044, 0.046, 0.04, 14), 0, -0.03, 0));                                     // wrist wrap
  kit.add(H, 'body', xf(cyl(0.0475, 0.0475, 0.014, 14), 0, -0.03, 0), T);                                // velcro strap
  kit.add(H, 'glove', xf(rbox(0.092, 0.07, 0.058, 0.024, 2), 0, -0.078, -0.012));                        // padded back of hand
  kit.add(H, 'glove', xf(rbox(0.098, 0.04, 0.078, 0.02, 2), 0, -0.112, 0.002));                          // knuckle roll
  kit.add(H, 'body', xf(rbox(0.078, 0.05, 0.03, 0.01, 1), 0, -0.075, 0.024), F);                         // palm
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.021;
    kit.add(H, 'body', xf(rbox(0.018, 0.034, 0.024, 0.007, 1), x, -0.1, 0.04, 0.35, 0, 0), M(pal));       // curled fingers
  }
  kit.add(H, 'body', xf(rbox(0.022, 0.05, 0.022, 0.008, 1), lat * -0.032, -0.085, 0.05, 0.2, 0, lat * 0.9), M(pal)); // thumb
}
const M = (pal) => pal.metal;

function buildLeg(kit, side, d, pal, look, parts) {
  const b = d.bulk * 1.2, A = pal.armor, T = pal.trim, F = pal.frame, K = pal.dark, SH = pal.shorts;
  const lat = side === 'L' ? 1 : -1;
  const Th = 'thigh' + side, Sn = 'shin' + side, Ft = 'foot' + side;
  const L1 = d.thigh, L2 = d.shin;
  // thigh: shorts leg (primary) then armour
  kit.add(Th, 'body', xf(lathe([[0, -0.2], [0.088 * b, -0.2], [0.094 * b, -0.1], [0.09 * b, 0.02], [0, 0.04]], 14), 0, 0, 0), SH);
  kit.add(Th, 'body', xf(tor(0.088 * b, 0.009, 5, 18), 0, -0.198, 0, Math.PI / 2, 0, 0), T);
  kit.add(Th, 'body', xf(rbox(0.016, 0.16, 0.06, 0.006, 1), lat * 0.088 * b, -0.09, 0, 0, 0, lat * 0.05), T);      // shorts side stripe
  kit.add(Th, 'body', xf(lathe([[0, -L1 + 0.02], [0.05 * b, -L1 + 0.03], [0.07 * b, -L1 * 0.65], [0.078 * b, -0.2], [0, -0.18]], 12), 0, 0, 0), F);
  kit.add(Th, 'body', xf(rbox(0.105 * b, 0.17, 0.045, 0.018, 2), 0, -0.31, 0.045 * b, -0.06, 0, 0), A);            // quad plate
  kit.add(Th, 'body', xf(rbox(0.035, 0.16, 0.1 * b, 0.012, 2), lat * 0.062 * b, -0.3, 0), T);
  kit.add(Th, 'accent', xf(rbox(0.006, 0.12, 0.01, 0.002, 1), lat * 0.081 * b, -0.3, 0.02));
  kit.add(Th, 'chrome', xf(cyl(0.01, 0.01, 0.2, 8), -lat * 0.035, -0.3, -0.05 * b));                                 // hamstring piston
  kit.add(Th, 'body', xf(cyl(0.017, 0.017, 0.08, 10), -lat * 0.035, -0.24, -0.05 * b), K);
  // knee hinge + kneecap
  kit.add(Th, 'chrome', xf(cyl(0.045, 0.045, 0.11 * b, 14), 0, -L1, 0, 0, 0, Math.PI / 2));
  kit.add(Th, 'body', xf(cyl(0.03, 0.03, 0.12 * b, 10), 0, -L1, 0, 0, 0, Math.PI / 2), K);
  kit.add(Th, 'body', xf(rbox(0.075, 0.075, 0.04, 0.018, 2), 0, -L1 + 0.005, 0.045), T);
  kit.add(Th, 'accent', xf(cyl(0.012, 0.012, 0.008, 10), 0, -L1 + 0.005, 0.066, Math.PI / 2, 0, 0));
  // thigh decal (side)
  if ((look.decal || 'none') !== 'none') {
    const pg = new THREE.PlaneGeometry(0.17, 0.085);
    kit.add(Th, 'decal', xf(pg, lat * 0.0965 * b, -0.1, 0, 0, lat * Math.PI / 2, Math.PI / 2));
  }

  // shin: guard plate (striking surface), calf, piston
  kit.add(Sn, 'body', xf(lathe([[0, -L2 + 0.02], [0.04 * b, -L2 + 0.03], [0.055 * b, -L2 * 0.6], [0.06 * b, -L2 * 0.3], [0.05 * b, -0.04], [0, -0.02]], 12), 0, 0, 0), F);
  buildShinArmour(kit, parts.shin, Sn, lat, b, pal);
  kit.add(Sn, 'body', xf(rbox(0.07 * b, 0.16, 0.05, 0.02, 2), 0, -0.15, -0.045 * b), A);                              // calf
  kit.add(Sn, 'chrome', xf(cyl(0.009, 0.009, 0.24, 8), lat * 0.045 * b, -0.24, -0.02));
  kit.add(Sn, 'chrome', xf(sph(0.038, 10, 8), 0, -L2, 0));

  // foot
  const fl = 0.25 * (0.95 + 0.05 * b), fw = 0.1 * (0.92 + 0.08 * b);
  kit.add(Ft, 'body', xf(rbox(fw, 0.028, fl, 0.012, 2), 0, -d.ankle + 0.014, 0.055), K);                          // sole
  kit.add(Ft, 'body', xf(rbox(fw * 0.94, 0.05, fl * 0.62, 0.02, 2), 0, -d.ankle + 0.05, 0.02, 0.05, 0, 0), A);      // upper
  kit.add(Ft, 'body', xf(rbox(fw * 0.92, 0.034, fl * 0.36, 0.014, 2), 0, -d.ankle + 0.038, 0.12, 0.12, 0, 0), T);  // toe cap
  kit.add(Ft, 'body', xf(rbox(fw * 0.8, 0.06, 0.05, 0.016, 2), 0, -d.ankle + 0.05, -0.045), F);                     // heel
  kit.add(Ft, 'accent', xf(rbox(0.006, 0.008, fl * 0.5, 0.002, 1), lat * fw * 0.49, -d.ankle + 0.035, 0.05));
}

// ---------------------------------------------------------------- heads (12 types)
export const HEAD_TYPES = ['visor', 'dome', 'mono', 'crest', 'skull', 'horned', 'halo', 'tri', 'bucket', 'fang', 'hood', 'twin'];
// head bone origin = top of the neck; face toward +Z; the cranium centre is around y = 0.11.
export function buildHead(kit, type, d, pal) {
  const A = pal.armor, T = pal.trim, F = pal.frame, K = pal.dark, W = pal.white;
  const H = 'head';
  const jaw = () => kit.add(H, 'body', xf(rbox(0.12, 0.06, 0.1, 0.02, 2), 0, 0.045, 0.045), F);
  const ears = (y = 0.11, z = 0.0, r = 0.038) => {
    for (const s of [-1, 1]) {
      kit.add(H, 'chrome', xf(cyl(r, r, 0.03, 16), s * 0.112, y, z, 0, 0, Math.PI / 2));
      kit.add(H, 'accent', xf(cyl(r * 0.45, r * 0.45, 0.032, 12), s * 0.114, y, z, 0, 0, Math.PI / 2));
    }
  };
  switch (type) {
    case 'dome': {
      kit.add(H, 'body', xf(sph(1, 20, 14), 0, 0.12, 0, 0, 0, 0, 0.112, 0.125, 0.12), A);
      kit.add(H, 'body', xf(rbox(0.17, 0.075, 0.06, 0.025, 2), 0, 0.085, 0.085), K);                           // face recess
      for (const s of [-1, 1]) {
        kit.add(H, 'chrome', xf(tor(0.024, 0.006, 6, 16), s * 0.042, 0.095, 0.117));
        kit.add(H, 'visor', xf(cyl(0.02, 0.02, 0.01, 16), s * 0.042, 0.095, 0.115, Math.PI / 2, 0, 0));
      }
      kit.add(H, 'body', xf(rbox(0.012, 0.09, 0.2, 0.005, 1), 0, 0.235, -0.01, -0.15, 0, 0), T);             // top ridge
      jaw(); ears(0.1, 0, 0.034);
      break;
    }
    case 'mono': {
      kit.add(H, 'body', xf(rbox(0.2, 0.2, 0.21, 0.07, 3), 0, 0.115, 0), A);
      kit.add(H, 'body', xf(cyl(0.062, 0.07, 0.04, 20), 0, 0.12, 0.1, Math.PI / 2, 0, 0), K);
      kit.add(H, 'chrome', xf(tor(0.052, 0.012, 8, 22), 0, 0.12, 0.118));
      kit.add(H, 'visor', xf(sph(1, 16, 10), 0, 0.12, 0.112, 0, 0, 0, 0.04, 0.04, 0.018));
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++)
        kit.add(H, 'body', xf(rbox(0.008, 0.05, 0.012, 0.003, 1), s * (0.075 + i * 0.012), 0.05, 0.085), K);    // cheek vents
      kit.add(H, 'body', xf(rbox(0.05, 0.04, 0.16, 0.015, 2), 0, 0.225, -0.01), T);
      ears(0.12, -0.01, 0.04);
      break;
    }
    case 'crest': {
      kit.add(H, 'body', xf(rbox(0.205, 0.215, 0.225, 0.075, 3), 0, 0.115, -0.005), A);
      kit.add(H, 'body', xf(rbox(0.17, 0.11, 0.05, 0.02, 2), 0, 0.075, 0.095), K);                             // faceplate
      kit.add(H, 'visor', xf(rbox(0.15, 0.022, 0.02, 0.008, 2), 0, 0.12, 0.112));                              // T visor bar
      kit.add(H, 'visor', xf(rbox(0.022, 0.06, 0.02, 0.008, 2), 0, 0.085, 0.115));
      // fin crest (bevelled plate)
      const fin = [[-0.13, 0], [0.11, 0], [0.13, 0.03], [0.02, 0.085], [-0.15, 0.06]];
      kit.add(H, 'body', xf(plate(fin, 0.014, 0.006), 0, 0.205, 0.0, 0, Math.PI / 2, 0), T);
      kit.add(H, 'accent', xf(rbox(0.008, 0.008, 0.2, 0.003, 1), 0, 0.226, -0.01));
      ears(0.105, -0.01, 0.036);
      break;
    }
    case 'skull': {
      kit.add(H, 'body', xf(rbox(0.19, 0.17, 0.21, 0.06, 3), 0, 0.14, -0.005), A);                             // cranium
      kit.add(H, 'body', xf(rbox(0.17, 0.055, 0.07, 0.02, 2), 0, 0.11, 0.08), W);                               // brow / face mask
      for (const s of [-1, 1]) {
        kit.add(H, 'body', xf(rbox(0.05, 0.04, 0.03, 0.012, 2), s * 0.045, 0.098, 0.105), K);                  // socket
        kit.add(H, 'visor', xf(rbox(0.032, 0.018, 0.01, 0.006, 1), s * 0.045, 0.098, 0.118, 0, 0, s * -0.25));
        kit.add(H, 'body', xf(rbox(0.03, 0.05, 0.08, 0.01, 1), s * 0.083, 0.055, 0.055, 0, s * 0.3, 0), W);    // cheekbones
      }
      kit.add(H, 'body', xf(rbox(0.1, 0.05, 0.08, 0.018, 2), 0, 0.03, 0.06), F);                                // jaw
      for (let i = 0; i < 6; i++) kit.add(H, 'chrome', xf(rbox(0.011, 0.024, 0.012, 0.003, 1), (i - 2.5) * 0.015, 0.05, 0.103));
      kit.add(H, 'body', xf(rbox(0.12, 0.012, 0.18, 0.005, 1), 0, 0.228, -0.01), T);
      ears(0.1, -0.03, 0.03);
      break;
    }
    case 'horned': {
      kit.add(H, 'body', xf(rbox(0.205, 0.2, 0.22, 0.07, 3), 0, 0.115, -0.005), A);
      kit.add(H, 'body', xf(rbox(0.18, 0.1, 0.05, 0.02, 2), 0, 0.08, 0.095), K);
      for (const s of [-1, 1]) {
        kit.add(H, 'visor', xf(rbox(0.055, 0.012, 0.01, 0.004, 1), s * 0.042, 0.112, 0.121, 0, 0, s * 0.3));  // angry slits
        // horn: tapered cone segments swept along a bull-horn curve (out, up, then forward)
        const pts = [[0.085, 0.17, 0.0], [0.13, 0.2, 0.0], [0.165, 0.25, 0.015], [0.175, 0.3, 0.04], [0.165, 0.335, 0.07]];
        for (let i = 0; i < pts.length - 1; i++) {
          const p0 = new THREE.Vector3(s * pts[i][0], pts[i][1], pts[i][2]), p1 = new THREE.Vector3(s * pts[i + 1][0], pts[i + 1][1], pts[i + 1][2]);
          const dv = p1.clone().sub(p0), len = dv.length();
          const r0 = 0.03 * (1 - i / 4.4), r1 = 0.03 * (1 - (i + 1) / 4.4);
          const g = new THREE.CylinderGeometry(Math.max(r1, 0.004), r0, len * 1.08, 10);
          g.translate(0, len / 2, 0);
          g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dv.normalize()));
          g.translate(p0.x, p0.y, p0.z);
          kit.add(H, 'body', g, i >= 2 ? pal.white : T);
        }
        kit.add(H, 'chrome', xf(cyl(0.036, 0.036, 0.02, 12), s * 0.09, 0.168, 0, 0, 0, Math.PI / 2));
      }
      kit.add(H, 'body', xf(rbox(0.04, 0.035, 0.16, 0.012, 2), 0, 0.215, -0.01), T);
      ears(0.1, -0.01, 0.034);
      break;
    }
    // ---------------- round 4 heads
    case 'halo': {
      // smooth egg head, a glossy black face shield with a thin wraparound eye line, a ring floating above
      kit.add(H, 'body', xf(sph(1, 22, 16), 0, 0.12, -0.008, 0, 0, 0, 0.104, 0.122, 0.116), A);
      kit.add(H, 'body', xf(sph(1, 20, 12, ), 0, 0.105, 0.03, 0, 0, 0, 0.088, 0.088, 0.094), K);                 // face shield
      kit.add(H, 'visor', xf(tor(0.095, 0.0065, 6, 28, 1.7), 0, 0.118, 0.026, Math.PI / 2, 0, Math.PI / 2 - 0.85));  // eye line
      kit.add(H, 'body', xf(tor(0.104, 0.0065, 6, 28), 0, 0.118, -0.012, Math.PI / 2 + 0.3, 0, 0), T);            // seam band
      kit.add(H, 'chrome', xf(tor(0.088, 0.011, 8, 36), 0, 0.305, -0.03, Math.PI / 2 - 0.22, 0, 0));          // the halo
      kit.add(H, 'accent', xf(tor(0.088, 0.0045, 6, 36), 0, 0.301, -0.03, Math.PI / 2 - 0.22, 0, 0));
      for (const s of [-1, 1]) kit.add(H, 'chrome', xf(cyl(0.022, 0.026, 0.012, 16), s * 0.1, 0.11, -0.01, 0, 0, Math.PI / 2));
      kit.add(H, 'accent', xf(sph(0.009, 8, 6), 0, 0.245, -0.01));                                                 // emitter
      break;
    }
    case 'tri': {
      // inverted-triangle faceted head: bevelled wedge, raised inner facet, three eye slits
      const tri = [[-0.125, 0.105], [0.125, 0.105], [0.0, -0.1]];
      kit.add(H, 'body', xf(plate(tri, 0.17, 0.018, 1), 0, 0.125, -0.012), A);
      kit.add(H, 'body', xf(sph(1, 16, 10), 0, 0.14, -0.075, 0, 0, 0, 0.1, 0.085, 0.085), F);                  // rear cranium
      kit.add(H, 'body', xf(plate(tri.map(([x, y]) => [x * 0.72, y * 0.72 + 0.008]), 0.02, 0.008, 1), 0, 0.13, 0.08), K);
      for (const [x, y, rz, w] of [[-0.036, 0.172, 0.32, 0.042], [0.036, 0.172, -0.32, 0.042], [0, 0.128, 0, 0.046]])
        kit.add(H, 'visor', xf(rbox(w, 0.011, 0.012, 0.004, 1), x, y, 0.1, 0, 0, rz));
      kit.add(H, 'body', xf(rbox(0.012, 0.04, 0.16, 0.005, 1), 0, 0.24, -0.02, 0, 0, 0), T);                    // brow keel
      for (const s of [-1, 1]) {
        kit.add(H, 'body', xf(plate(mirrorX([[0, 0.02], [0.045, -0.01], [0.0, -0.06]], s), 0.016, 0.005, 1), s * 0.1, 0.2, -0.05, 0, -s * 0.5, 0), T);   // swept cheek fins
        kit.add(H, 'chrome', xf(cyl(0.022, 0.022, 0.026, 6), s * 0.072, 0.11, -0.04, 0, 0, Math.PI / 2));
      }
      kit.add(H, 'accent', xf(rbox(0.1, 0.006, 0.01, 0.002, 1), 0, 0.226, 0.075));
      kit.add(H, 'chrome', xf(cyl(0.03, 0.036, 0.05, 12), 0, 0.03, -0.015));                                       // chin socket
      break;
    }
    case 'bucket': {
      // squat flat-topped great-helm: lathe shell with bevelled lip, slit visor, rivet rows
      kit.add(H, 'body', xf(lathe([[0, 0.028], [0.118, 0.028], [0.124, 0.038], [0.12, 0.05], [0.118, 0.18], [0.113, 0.196], [0.098, 0.205], [0, 0.205]], 26), 0, 0, -0.004), A);
      kit.add(H, 'body', xf(lathe([[0.05, -0.02], [0.066, -0.016], [0.1, 0.018], [0.108, 0.032]], 18), 0, 0, -0.004), F);   // gorget skirt over the neck
      kit.add(H, 'body', xf(cyl(0.123, 0.123, 0.022, 26), 0, 0.17, -0.004), T);                                // brow band
      const slit = new THREE.CylinderGeometry(0.1215, 0.1215, 0.03, 18, 1, true, -0.95, 1.9);
      kit.add(H, 'body', xf(slit, 0, 0.125, -0.004), K);
      kit.add(H, 'visor', xf(new THREE.CylinderGeometry(0.1225, 0.1225, 0.011, 18, 1, true, -0.85, 1.7), 0, 0.125, -0.004));
      kit.add(H, 'body', xf(rbox(0.016, 0.075, 0.012, 0.005, 1), 0, 0.075, 0.12), T);                         // nasal / breath bar
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) kit.add(H, 'accent', xf(rbox(0.016, 0.005, 0.008, 0.002, 1), s * 0.035, 0.07 + i * 0.016, 0.121, 0, s * 0.3, 0));
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        kit.add(H, 'chrome', xf(sph(0.0075, 6, 4), Math.sin(a) * 0.125, 0.17, Math.cos(a) * 0.125 - 0.004));
        kit.add(H, 'chrome', xf(sph(0.007, 6, 4), Math.sin(a) * 0.122, 0.042, Math.cos(a) * 0.122 - 0.004));
      }
      kit.add(H, 'body', xf(rbox(0.07, 0.014, 0.07, 0.006, 1), 0, 0.212, -0.004), K);                          // top hatch
      kit.add(H, 'accent', xf(cyl(0.01, 0.01, 0.006, 10), 0, 0.22, -0.004));
      break;
    }
    case 'fang': {
      // low sloped cranium, heavy brow, angry slits, a jutting jaw plate with fang vents
      kit.add(H, 'body', xf(rbox(0.2, 0.17, 0.22, 0.06, 3), 0, 0.15, -0.02, -0.12, 0, 0), A);
      kit.add(H, 'body', xf(rbox(0.19, 0.035, 0.07, 0.014, 2), 0, 0.165, 0.085, -0.2, 0, 0), T);              // brow ridge
      kit.add(H, 'body', xf(rbox(0.16, 0.05, 0.05, 0.016, 2), 0, 0.125, 0.085), K);                            // eye recess
      for (const s of [-1, 1]) kit.add(H, 'visor', xf(rbox(0.052, 0.012, 0.01, 0.004, 1), s * 0.043, 0.13, 0.112, 0, 0, s * -0.38));
      const jaw = [[-0.105, 0.04], [0.105, 0.04], [0.085, -0.03], [0.04, -0.055], [-0.04, -0.055], [-0.085, -0.03]];
      kit.add(H, 'body', xf(plate(jaw, 0.11, 0.012), 0, 0.065, 0.045, 0.1, 0, 0), T);                            // jaw plate
      for (let i = 0; i < 4; i++) {
        const x = (i - 1.5) * 0.034, len = i === 0 || i === 3 ? 0.042 : 0.03;
        kit.add(H, 'chrome', spike([x, 0.078, 0.112], [x * 0.9, 0.078 - len, 0.124], 0.011, 0.0015, 6));        // fangs
        if (i < 3) kit.add(H, 'accent', xf(plate([[-0.008, 0.012], [0.008, 0.012], [0, -0.018]], 0.006, 0.002, 1), x + 0.017, 0.068, 0.118));   // vents between
      }
      for (const s of [-1, 1]) {
        kit.add(H, 'chrome', xf(cyl(0.02, 0.02, 0.03, 12), s * 0.1, 0.075, 0.0, 0, 0, Math.PI / 2));            // jaw hinges
        kit.add(H, 'body', xf(rbox(0.03, 0.08, 0.1, 0.012, 2), s * 0.098, 0.13, -0.03, 0, 0, s * 0.12), T);
      }
      kit.add(H, 'body', xf(rbox(0.05, 0.03, 0.17, 0.012, 2), 0, 0.235, -0.04, -0.12, 0, 0), T);
      break;
    }
    case 'hood': {
      // a cowl (open shell + bevelled rim) over a dark recessed face with glowing eyes
      const R = 0.128, th0 = 0.3 * Math.PI, th1 = 0.7 * Math.PI, gap = 1.3;
      const cap = new THREE.SphereGeometry(R, 22, 6, 0, Math.PI * 2, 0, th0);
      const ring = new THREE.SphereGeometry(R, 22, 7, Math.PI / 2 + gap / 2, Math.PI * 2 - gap, th0, th1 - th0);
      const hood = (g) => xf(g, 0, 0.125, -0.015, -0.12, 0, 0, 1, 1.12, 1.05);
      kit.add(H, 'body', hood(cap), A); kit.add(H, 'body', hood(ring), A);
      // inner liner (back faces of the shell would be culled: a dark inner skull fills the opening)
      kit.add(H, 'body', xf(sph(1, 18, 12), 0, 0.115, -0.02, 0, 0, 0, 0.112, 0.125, 0.11), K);
      // rim along the opening
      const P = (phi, th) => { const v = new THREE.Vector3(-R * Math.cos(phi) * Math.sin(th), R * Math.cos(th), R * Math.sin(phi) * Math.sin(th)); v.y *= 1.12; v.z *= 1.05; v.applyAxisAngle(new THREE.Vector3(1, 0, 0), -0.12); v.y += 0.125; v.z -= 0.015; return v.toArray(); };
      const pL = Math.PI / 2 + gap / 2, pR = Math.PI / 2 - gap / 2, pts = [];
      for (let i = 0; i <= 4; i++) pts.push(P(pL, th1 - (th1 - th0) * i / 4));
      for (let i = 1; i < 6; i++) pts.push(P(pL - gap * i / 6, th0));
      for (let i = 0; i <= 4; i++) pts.push(P(pR, th0 + (th1 - th0) * i / 4));
      kit.add(H, 'body', tube(pts, 0.011, 40), T);
      // peak + back drape
      kit.add(H, 'body', spike(P(Math.PI / 2, th0 - 0.02), (() => { const p = P(Math.PI / 2, th0 - 0.02); return [p[0], p[1] + 0.012, p[2] + 0.03]; })(), 0.018, 0.003, 6), T);
      kit.add(H, 'body', xf(rbox(0.17, 0.09, 0.05, 0.02, 2), 0, 0.04, -0.09, 0.35, 0, 0), A);
      kit.add(H, 'body', spike([0, 0.2, -0.07], [0, 0.25, -0.17], 0.05, 0.004, 10), A);                          // cowl point, swept back
      // mantle: a flared drape around the neck onto the shoulders
      kit.add(H, 'body', xf(lathe([[0.155, -0.045], [0.165, -0.035], [0.15, -0.01], [0.105, 0.035], [0.07, 0.07]], 22), 0, 0, -0.02, 0, 0, 0, 1, 1, 0.9), A);
      kit.add(H, 'body', xf(tor(0.158, 0.009, 5, 26), 0, -0.038, -0.02, Math.PI / 2, 0, 0, 1, 0.9, 1), T);
      // recessed glowing face: eyes + mouth grille glow
      for (const s of [-1, 1]) kit.add(H, 'visor', xf(sph(1, 12, 8), s * 0.036, 0.122, 0.088, 0, s * 0.25, s * -0.2, 0.022, 0.011, 0.01));
      for (let i = 0; i < 3; i++) kit.add(H, 'accent', xf(rbox(0.05 - i * 0.01, 0.005, 0.008, 0.002, 1), 0, 0.075 - i * 0.012, 0.09));
      break;
    }
    case 'twin': {
      // wide flat helmet, split V visor around a centre ridge, two antenna stalks
      kit.add(H, 'body', xf(rbox(0.225, 0.185, 0.215, 0.07, 3), 0, 0.112, -0.008), A);
      kit.add(H, 'body', xf(rbox(0.2, 0.065, 0.06, 0.02, 2), 0, 0.122, 0.082), K);
      for (const s of [-1, 1]) {
        kit.add(H, 'visor', xf(rbox(0.078, 0.03, 0.018, 0.009, 2), s * 0.052, 0.126, 0.108, 0, s * 0.22, s * 0.12));
        // antenna: collar, stalk, emitter ball
        kit.add(H, 'chrome', xf(cyl(0.017, 0.02, 0.02, 12), s * 0.065, 0.205, -0.03, 0, 0, -s * 0.28));
        kit.add(H, 'chrome', xf(cyl(0.0045, 0.006, 0.11, 8), s * 0.083, 0.258, -0.038, -0.12, 0, -s * 0.28));
        kit.add(H, 'accent', xf(sph(0.013, 10, 8), s * 0.1, 0.31, -0.045));
        kit.add(H, 'body', xf(rbox(0.028, 0.07, 0.08, 0.01, 2), s * 0.118, 0.1, -0.01), T);                    // cheek pods
        kit.add(H, 'accent', xf(rbox(0.006, 0.04, 0.008, 0.002, 1), s * 0.133, 0.1, 0.01));
      }
      kit.add(H, 'body', xf(rbox(0.018, 0.09, 0.04, 0.007, 1), 0, 0.12, 0.112), T);                             // centre ridge
      kit.add(H, 'body', xf(rbox(0.12, 0.04, 0.05, 0.016, 2), 0, 0.05, 0.075), T);                              // chin
      for (let i = 0; i < 3; i++) kit.add(H, 'body', xf(rbox(0.012, 0.022, 0.01, 0.003, 1), (i - 1) * 0.028, 0.05, 0.102), K);
      break;
    }
    case 'visor':
    default: {
      kit.add(H, 'body', xf(rbox(0.205, 0.215, 0.225, 0.08, 3), 0, 0.118, -0.008), A);                         // helmet
      kit.add(H, 'body', xf(rbox(0.19, 0.06, 0.06, 0.02, 2), 0, 0.12, 0.085), K);                               // visor housing
      kit.add(H, 'visor', xf(rbox(0.175, 0.034, 0.02, 0.01, 2), 0, 0.122, 0.113));                             // wide visor band
      kit.add(H, 'body', xf(rbox(0.13, 0.05, 0.06, 0.02, 2), 0, 0.055, 0.075), T);                              // mouth guard
      for (let i = 0; i < 4; i++) kit.add(H, 'body', xf(rbox(0.09, 0.006, 0.01, 0.002, 1), 0, 0.04 + i * 0.01, 0.106), K);
      kit.add(H, 'body', xf(rbox(0.03, 0.03, 0.17, 0.012, 2), 0, 0.226, -0.01), T);
      kit.add(H, 'chrome', xf(cyl(0.004, 0.004, 0.08, 6), 0.07, 0.25, -0.07, -0.3, 0, -0.2));                   // antenna
      kit.add(H, 'accent', xf(sph(0.008, 8, 6), 0.078, 0.287, -0.082));
      ears(0.105, -0.01, 0.038);
      break;
    }
  }
}
