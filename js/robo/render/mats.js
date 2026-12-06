// ROBO ARENA render: materials. Worn paint / bare steel / chrome / rubber, with a progressive damage
// shader (dents, scorches, charring, hot-metal glow) driven by per-part uniforms.
import * as THREE from 'three';
import { grungeTextures, hazardTexture } from './tex.js';

const NOISE = /* glsl */`
float rh(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rh(i), rh(i + vec3(1,0,0)), f.x), mix(rh(i + vec3(0,1,0)), rh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(rh(i + vec3(0,0,1)), rh(i + vec3(1,0,1)), f.x), mix(rh(i + vec3(0,1,1)), rh(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ return vn(p) * 0.55 + vn(p * 2.1) * 0.28 + vn(p * 4.3) * 0.17; }
`;

/**
 * Inject the damage look into a MeshStandardMaterial.
 * uniforms: uDmg (0..1 part damage), uHeat (0..1 recent hit glow), uSeed
 */
export function addDamage(mat, u) {
  mat.userData.dmg = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vDPos; uniform float uDmg, uHeat, uSeed;\n${NOISE}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec3 dp = vDPos * 7.0 + uSeed;
        float dn = fbm(dp);
        float dmgA = smoothstep(0.0, 0.08, uDmg);
        // scorch: soot patches grow with damage
        float soot = smoothstep(1.0 - uDmg, 1.18 - uDmg, dn + fbm(dp * 0.37) * 0.35) * dmgA;
        // gouges: bright bare metal scratches that appear after the first hits
        float gouge = step(0.985 - dmgA * 0.04, vn(vec3(vDPos.x * 60.0, vDPos.y * 3.0, vDPos.z * 60.0) + uSeed)) * dmgA;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.62, 0.64), gouge * 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.014, 0.011), soot * 0.92);
        // heat tint ring (straw/blue) around the soot edge
        float ring = soot * (1.0 - soot) * 4.0 * dmgA;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.16, 0.30), ring * 0.35);
        roughnessFactor = mix(roughnessFactor, 0.95, soot);
        roughnessFactor = mix(roughnessFactor, 0.25, gouge);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.95, gouge);
        metalnessFactor = mix(metalnessFactor, 0.15, soot);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // dents: bend the normal by a smooth noise gradient that deepens with damage
        if (uDmg > 0.01) {
          vec3 q = vDPos * 5.0 + uSeed * 1.7; float e = 0.07;
          vec3 g = vec3(vn(q + vec3(e,0,0)) - vn(q - vec3(e,0,0)), vn(q + vec3(0,e,0)) - vn(q - vec3(0,e,0)), vn(q + vec3(0,0,e)) - vn(q - vec3(0,0,e)));
          normal = normalize(normal + g * uDmg * 2.2);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // freshly hit metal glows dull orange for a moment
        totalEmissiveRadiance += vec3(1.0, 0.32, 0.06) * uHeat * smoothstep(0.35, 0.75, dn) * 2.5;`);
  };
  mat.customProgramCacheKey = () => 'robodmg';
  return mat;
}

/** shared base materials (no damage) for the arena/robots; per-part damage clones via partMats() */
export function createMaterialKit(quality = 'high') {
  const G = grungeTextures(quality === 'low' ? 256 : 512);
  const ormSet = (m) => {
    m.map = G.map; m.roughnessMap = G.orm; m.metalnessMap = G.orm; m.normalMap = G.normalMap;
    m.normalScale = new THREE.Vector2(0.6, 0.6); return m;
  };
  const kit = {
    G,
    paint: (hex) => ormSet(new THREE.MeshStandardMaterial({ color: hex, metalness: 1.0, roughness: 1.0 })),
    steel: ormSet(new THREE.MeshStandardMaterial({ color: 0x8a8d91, metalness: 0.95, roughness: 0.85 })),
    darkSteel: ormSet(new THREE.MeshStandardMaterial({ color: 0x34373b, metalness: 0.9, roughness: 0.95 })),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe2e5ea, metalness: 1.0, roughness: 0.14 }),
    blade: new THREE.MeshStandardMaterial({ color: 0xc3c7cd, metalness: 1.0, roughness: 0.26 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x141414, metalness: 0.0, roughness: 0.92 }),
    black: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, metalness: 0.4, roughness: 0.6 }),
    copper: new THREE.MeshStandardMaterial({ color: 0xb8693a, metalness: 1.0, roughness: 0.35 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb79a4a, metalness: 1.0, roughness: 0.3 }),
    wireR: new THREE.MeshStandardMaterial({ color: 0xc0151a, metalness: 0.0, roughness: 0.45 }),
    wireY: new THREE.MeshStandardMaterial({ color: 0xe0b012, metalness: 0.0, roughness: 0.45 }),
    wireB: new THREE.MeshStandardMaterial({ color: 0x1640b8, metalness: 0.0, roughness: 0.45 }),
    wireK: new THREE.MeshStandardMaterial({ color: 0x101010, metalness: 0.0, roughness: 0.5 }),
    hose: new THREE.MeshStandardMaterial({ color: 0x1b1b1b, metalness: 0.1, roughness: 0.7 }),
    hazard: (() => { const t = hazardTexture('#f2b705', '#151515', 256, 64, 0.7).clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.2, 1.2); return new THREE.MeshStandardMaterial({ map: t, roughness: 0.75, metalness: 0.3 }); })(),
    glow: (hex, k = 3) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: hex, emissiveIntensity: k, roughness: 0.4 }),
  };
  return kit;
}

/**
 * Per-part material set with its own damage uniforms. Names match the slots the part builders use.
 * colours: { primary, secondary, accent }
 */
export function partMats(kit, colours, seed) {
  const u = { uDmg: { value: 0 }, uHeat: { value: 0 }, uSeed: { value: seed % 97 } };
  const mk = (m) => addDamage(m.clone(), u);
  const pc = colours.primary || '#c43b2e', sc = colours.secondary || '#202226', ac = colours.accent || '#f2c230';
  const m = {
    u,
    paint: mk(kit.paint(pc)),
    paint2: mk(kit.paint(sc)),
    accent: mk(kit.paint(ac)),
    steel: mk(kit.steel),
    dark: mk(kit.darkSteel),
    chrome: kit.chrome, blade: kit.blade, rubber: kit.rubber, black: kit.black, copper: kit.copper, brass: kit.brass,
    wireR: kit.wireR, wireY: kit.wireY, wireB: kit.wireB, wireK: kit.wireK, hose: kit.hose,
    lamp: kit.glow(new THREE.Color(ac), 4),
    lampRed: kit.glow(0xff2010, 5),
  };
  return m;
}

export const MAX_PARTS = 64;
/**
 * Damage look driven per PART through a vertex attribute (aPart) and uniform arrays, so one material set serves a
 * whole robot and static parts can be merged into a few draw calls. u: { uDmgA, uHeatA (Float32Array), uSeed }
 */
export function addDamageArr(mat, u) {
  mat.userData.dmg = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aPart; varying vec3 vDPos; varying float vPart; uniform float uHideA[${MAX_PARTS}];`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDPos = position; vPart = aPart;\nif (uHideA[int(aPart + 0.5)] > 0.5) transformed = vec3(0.0);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vDPos; varying float vPart; uniform float uDmgA[${MAX_PARTS}], uHeatA[${MAX_PARTS}]; uniform float uSeed;
${NOISE}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        int pIdx = int(vPart + 0.5);
        float uDmg = uDmgA[pIdx], uHeat = uHeatA[pIdx];
        vec3 dp = vDPos * 7.0 + uSeed + vPart * 3.1;
        float dn = fbm(dp);
        float dmgA = smoothstep(0.0, 0.08, uDmg);
        float soot = smoothstep(1.0 - uDmg, 1.18 - uDmg, dn + fbm(dp * 0.37) * 0.35) * dmgA;
        float gouge = step(0.985 - dmgA * 0.04, vn(vec3(vDPos.x * 60.0, vDPos.y * 3.0, vDPos.z * 60.0) + uSeed)) * dmgA;
        // baseline wear: edge scratches + grime even on a fresh robot (gritty, not showroom)
        float wear = smoothstep(0.62, 0.9, fbm(vDPos * 23.0 + uSeed * 0.7));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55, smoothstep(0.55, 0.8, fbm(vDPos * 4.0 + uSeed)) * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.5, 0.52), wear * 0.35);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.62, 0.64), gouge * 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.014, 0.011), soot * 0.92);
        float ring = soot * (1.0 - soot) * 4.0 * dmgA;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.16, 0.30), ring * 0.35);
        roughnessFactor = mix(roughnessFactor, 0.95, soot);
        roughnessFactor = mix(roughnessFactor, 0.3, max(gouge, wear * 0.5));`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.95, max(gouge, wear * 0.6));
        metalnessFactor = mix(metalnessFactor, 0.15, soot);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uDmg > 0.01) {
          vec3 q = vDPos * 5.0 + uSeed * 1.7 + vPart; float e = 0.07;
          vec3 g = vec3(vn(q + vec3(e,0,0)) - vn(q - vec3(e,0,0)), vn(q + vec3(0,e,0)) - vn(q - vec3(0,e,0)), vn(q + vec3(0,0,e)) - vn(q - vec3(0,0,e)));
          normal = normalize(normal + g * uDmg * 2.2);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.32, 0.06) * uHeat * smoothstep(0.35, 0.75, dn) * 2.5;`);
  };
  mat.customProgramCacheKey = () => 'robodmgA';
  return mat;
}

/** one material set per robot (shared by all its parts); per-part damage via aPart + uniform arrays */
export function robotMats(kit, colours, seed) {
  const u = { uDmgA: { value: new Float32Array(MAX_PARTS) }, uHeatA: { value: new Float32Array(MAX_PARTS) }, uHideA: { value: new Float32Array(MAX_PARTS) }, uSeed: { value: seed % 97 } };
  const mk = (m) => addDamageArr(m.clone(), u);
  const pc = colours.primary || '#c43b2e', sc = colours.secondary || '#202226', ac = colours.accent || '#f2c230';
  return {
    u,
    paint: mk(kit.paint(pc)), paint2: mk(kit.paint(sc)), accent: mk(kit.paint(ac)),
    steel: mk(kit.steel), dark: mk(kit.darkSteel),
    chrome: kit.chrome, blade: kit.blade, rubber: kit.rubber, black: kit.black, copper: kit.copper, brass: kit.brass,
    wireR: kit.wireR, wireY: kit.wireY, wireB: kit.wireB, wireK: kit.wireK, hose: kit.hose,
    hazard: mk(kit.hazard),
    lamp: kit.glow(new THREE.Color(ac), 4), lampRed: kit.glow(0xff2010, 5),
  };
}
