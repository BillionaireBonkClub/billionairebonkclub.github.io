// AI SPORTS — the 3D broadcast viewer (contract §9).
// createViewer(container, opts) -> { load, show, setCameraMode, onImpact, resize, dispose }
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { buildArena, CORNERS, AP, APRON_AP, GATE_THETAS, TUNNEL_THETA, BOWL } from './arena.js';
import { createCrowd } from './crowd.js';
import { createFX } from './fx.js';
import { Director } from './cameras.js';
import { sampleFight, impactsBetween, eventsBetween, getIndex, isGround, highlights as fightHighlights, SPECTACULAR } from './playback.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { createBackstage } from './backstage.js';
import { deskCamera, talkLevel, speakerIndex } from './desk.js';
import { buildWalkout, tauntFor } from './walkout.js';
import { breakFrame, resultFrame, warmupFrame, BREAK_LEN, CREW_TAIL } from './bell.js';
import { ACTIONS } from '../sim/actions.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** bake a posed robot into a few static merged meshes (one per material) — for background figures */
function bakeStatic(group) {
  group.updateMatrixWorld(true);
  const buckets = new Map();
  group.traverse(o => {
    if (!o.isMesh || !o.visible || Array.isArray(o.material) || o.isSkinnedMesh || o.isInstancedMesh) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.morphAttributes = {};
    g.applyMatrix4(o.matrixWorld);
    const key = o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [] });
    buckets.get(key).geos.push(g);
  });
  const out = new THREE.Group();
  for (const { mat, geos } of buckets.values()) {
    const m = mergeGeometries(geos, false);
    if (!m) throw new Error('merge failed');
    const mesh = new THREE.Mesh(m, mat); mesh.matrixAutoUpdate = false; mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.42 }, uGrain: { value: 0.035 }, uChroma: { value: 0 }, uFlash: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uVignette, uGrain, uChroma, uFlash; uniform vec2 uRes; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv; vec2 d = uv - 0.5;
      vec3 c;
      float ca = 0.0025 + uChroma * 0.018;
      vec2 off = d * ca;
      c.r = texture2D(tDiffuse, uv + off).r; c.g = texture2D(tDiffuse, uv).g; c.b = texture2D(tDiffuse, uv - off).b;
      float v = smoothstep(0.95, 0.25, length(d * vec2(1.0, 0.82)));
      c *= mix(1.0 - uVignette, 1.0, v);
      c = mix(c, vec3(1.0), uFlash);
      c += uChroma * 0.08 * vec3(0.6, 0.1, 0.2) * (1.0 - v);
      float n = hash(floor(uv * uRes) + fract(uTime * 7.31) * 113.0);
      c += (n - 0.5) * uGrain;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

async function loadRobotModule() {
  try {
    const m = await import('./robot.js');
    if (typeof m.createRobot === 'function') return { mod: m, mock: false };
  } catch (e) { console.warn('[viewer] robot.js unavailable, using mock robot:', e.message); }
  return { mod: await import('../../test/mock-robot.js'), mock: true };
}
async function loadRefLook() {
  try { const r = await import('../sim/roster.js'); if (r.REFEREE_LOOK) return r.REFEREE_LOOK; } catch (e) { /* roster not ready */ }
  return { primary: '#16181c', secondary: '#e9ecef', accent: '#9fb4c9', head: 'dome', build: 'medium', finish: 'matte', decal: 'stripes', number: 0 };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const lerpAngle = (a, b, u) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * u; };
const octNorm = (x, z) => Math.max(Math.abs(x), Math.abs(z), Math.abs(x + z) * Math.SQRT1_2, Math.abs(x - z) * Math.SQRT1_2);

/** piecewise smoothstep path: keys = [[t,x,z], ...] */
function path(keys, t) {
  if (t <= keys[0][0]) return [keys[0][1], keys[0][2]];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t < b[0]) { const u = sstep(a[0], b[0], t); return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]; }
  }
  const l = keys[keys.length - 1]; return [l[1], l[2]];
}
function pathKin(keys, t, lookX, lookZ) {
  const [x, z] = path(keys, t), [x1, z1] = path(keys, t + 0.05), [x0, z0] = path(keys, t - 0.05);
  const vx = (x1 - x0) / 0.1, vz = (z1 - z0) / 0.1, sp = Math.hypot(vx, vz);
  const yLook = Math.atan2(lookX - x, lookZ - z), yVel = Math.atan2(vx, vz);
  const yaw = sp > 0.05 ? lerpAngle(yLook, yVel, clamp(sp / 0.6, 0, 1)) : yLook;
  const s = Math.sin(yaw), c = Math.cos(yaw);
  return { x, z, yaw, move: { fwd: vx * s + vz * c, side: -vx * c + vz * s }, speed: sp };
}
function baseSample(t, pos, stance = 'orthodox', extra = {}) {
  return { time: t, pos, stance, move: { fwd: 0, side: 0 }, action: null, react: null, guard: 0.8, fatigue: 0, damage: 0, wobble: 0, partnerDist: 3, ...extra };
}
const SB_TECHS = ['jab', 'cross', 'hook', 'jab', 'leg_kick', 'cross', 'uppercut', 'teep', 'feint', 'body_kick', 'jab', 'rear_hook'];
function shadowbox(t, seed) {
  const period = 1.25 + seed * 0.2, tt = t + seed * 3.1;
  const k = Math.floor(tt / period), u0 = tt - k * period;
  const tech = SB_TECHS[(k * 7 + seed * 5) % SB_TECHS.length];
  const dur = ACTIONS[tech].dur;
  return (u0 < dur && k % 5 !== 4) ? { tech, u: u0 / dur, target: ACTIONS[tech].target?.[0] || 'head', outcome: 'missed' } : null;
}

export async function createViewer(container, opts = {}) {
  const [{ mod: RobotMod, mock: robotIsMock }, refLook] = await Promise.all([loadRobotModule(), loadRefLook()]);
  let MockMod = robotIsMock ? RobotMod : null;
  async function mockMod() { if (!MockMod) MockMod = await import('../../test/mock-robot.js'); return MockMod; }
  await mockMod();

  // ---------- renderer + post
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
  const Qp = { low: { pr: 1, msaa: 0 }, medium: { pr: 1.25, msaa: 2 }, high: { pr: 1.75, msaa: 4 } }[opts.quality] || { pr: 1.75, msaa: 4 };
  let pr = Math.min(window.devicePixelRatio || 1, opts.maxPixelRatio ?? Qp.pr);
  renderer.setPixelRatio(pr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = opts.exposure ?? 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.info.autoReset = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020306);
  scene.fog = new THREE.FogExp2(0x05070c, 0.0125);
  const camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 220);
  camera.position.set(-12, 6, 0);

  const w0 = Math.max(2, container.clientWidth), h0 = Math.max(2, container.clientHeight);
  const rt = new THREE.WebGLRenderTarget(w0 * pr, h0 * pr, { type: THREE.HalfFloatType, samples: opts.msaa ?? Qp.msaa });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  // clamp HDR fireflies (chrome speculars under the key light) so bloom stays a glow, not a veil
  const clampPass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uMax: { value: 4.0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uMax; varying vec2 vUv;
      void main(){ vec4 c=texture2D(tDiffuse,vUv); float m=max(c.r,max(c.g,c.b)); if(m>uMax) c.rgb*=uMax/m; gl_FragColor=vec4(c.rgb,1.0); }`,
  });
  composer.addPass(clampPass);
  // depth of field for the documentary sets (backstage / desk): off in the arena
  const bokeh = new BokehPass(scene, camera, { focus: 3, aperture: 0.0016, maxblur: 0.0075 });
  bokeh.enabled = false;
  const bokehRender = bokeh.render.bind(bokeh);
  let dofHide = [];
  bokeh.render = (r, wb, rb, dt, mask) => {   // keep additive FX/haze out of the depth pass (they'd smear the focus)
    const vis = dofHide.map(o => o.visible); for (const o of dofHide) o.visible = false;
    try { bokehRender(r, wb, rb, dt, mask); } finally { dofHide.forEach((o, i) => { o.visible = vis[i]; }); }
  };
  composer.addPass(bokeh);
  const bloom = new UnrealBloomPass(new THREE.Vector2(w0, h0), 0.38, 0.5, 1.6);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const finalPass = new ShaderPass(FinalShader);
  composer.addPass(finalPass);

  // ---------- world
  const arena = buildArena(scene, renderer);
  const crowd = createCrowd(scene);
  crowd.setFog(scene.fog.color, scene.fog.density);
  const fx = createFX(scene);
  const director = new Director(camera);
  // debug toggles (test page): opts.debug = 'nofence,nohaze,nobloom,nocrowd'
  const dbg = String(opts.debug || '');
  if (dbg.includes('nofence')) scene.getObjectByName('fence').visible = false;
  if (dbg.includes('nohaze')) { scene.getObjectByName('haze').visible = false; scene.getObjectByName('hazeColumn').visible = false; }
  if (dbg.includes('nobloom')) bloom.enabled = false;
  if (dbg.includes('nocrowd')) crowd.mesh.visible = false;

  async function makeRobot(look, o = {}) {
    let r;
    try { r = RobotMod.createRobot(look, o); }
    catch (e) { console.warn('[viewer] createRobot failed, using mock:', e); r = (await mockMod()).createRobot(look, o); }
    r.group.traverse(m => { if (m.isMesh) { m.castShadow = o.shadow !== false; m.receiveShadow = true; } });
    scene.add(r.group);
    return r;
  }
  const poseErr = new Set();
  function safePose(r, s) {
    try { r.pose(s); } catch (e) { if (!poseErr.has(e.message)) { poseErr.add(e.message); console.warn('[viewer] robot.pose threw:', e); } }
  }
  /** the two fighters: roots + samples, with the cage (fence planes) + partner-body correction and seam continuity */
  const FENCE = { ap: AP };
  /** park the fight-mode referee follower on a staged referee position (walkout / break -> fight stays continuous) */
  function holdRef(x, z, yaw, A, B) {
    Object.assign(S.ref, { x, z, yaw, vx: 0, vz: 0, init: true, th: null, thT: null, cx: (A.x + B.x) / 2, cz: (A.z + B.z) / 2, vcx: 0, vcz: 0, cr: 0, ln: 0, wv: 0, sep: 0, phase: 0 });
  }
  /** referee + cornermen + stools + corner gates from a bell.js frame */
  function applyBellExtras(BF, t) {
    placeRobot(ref, BF.ref.root); ref.group.visible = true;
    if (S.clock < (S.contUntil || 0)) BF.ref.s.cont = true;
    safePose(ref, BF.ref.s);
    const st = arena.stools;
    for (let i = 0; i < 2; i++) {
      const sd = BF.stools?.[i], g = st[i ? 'blue' : 'red'].group;
      if (sd) { g.visible = sd.vis; g.position.set(sd.x, sd.y, sd.z); g.rotation.y = sd.yaw; }
      else { g.visible = false; }
      for (let j = 0; j < 2; j++) {
        const r = crew[i][j + 1], E = BF.crew?.[i]?.[j];
        if (!r) continue;
        r.group.visible = !!E && E.vis;
        if (!r.group.visible) continue;
        placeRobot(r, E.root); safePose(r, E.s);
      }
    }
    if (BF.crew && !crew[0].length && !S.crewBusy) { S.crewBusy = true; buildCrew().catch(e => console.warn('[viewer] crew', e)).finally(() => { S.crewBusy = false; }); }
    for (let g = 0; g < 2; g++) arena.setGate?.(g, BF.gates?.[g] || 0);
    S.bellGates = true;
  }
  /** the first CREW_TAIL s of a round after a break: the cornermen finish walking off (bell.js breakFrame t > 20) */
  function tailCrew(F, dT) {
    const T = S.crewTail, k = dT - T.round * (F.roundSecs || 60);
    if (!(k >= 0 && k < CREW_TAIL) || !crew[0].length) { for (const c of crew) for (const r of c) r.group.visible = false; S.crewTail = null; return; }
    const BF = breakFrame(F, BREAK_LEN + k, { round: T.round, rounds: T.rounds, styles: [S.red?.style, S.blue?.style] });
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const r = crew[i][j + 1], E = BF.crew?.[i]?.[j];
      if (!r) continue;
      r.group.visible = !!E && E.vis;
      if (r.group.visible) { placeRobot(r, E.root); safePose(r, E.s); }
    }
    const st = arena.stools;
    for (let i = 0; i < 2; i++) { const sd = BF.stools?.[i], g = st[i ? 'blue' : 'red'].group; if (sd) { g.visible = sd.vis; g.position.set(sd.x, sd.y, sd.z); g.rotation.y = sd.yaw; } }
  }
  function poseFighters(roots, samples) {
    const cont = S.clock < (S.contUntil || 0);
    for (let i = 0; i < 2; i++) {
      const r = S.robots[i]; if (!r) continue;
      const s = samples[i];
      placeRobot(r, roots[i]); r.setDamage?.(s.damage ?? 0);
      s.fence = FENCE; s.partnerBody = S.robots[1 - i]?.body || null;
      if (cont) s.cont = true;
      safePose(r, s);
    }
  }

  // referee + commentators
  const ref = await makeRobot(refLook, { role: 'referee' });
  const comms = [];
  const commLooks = [
    { primary: '#2b2f36', secondary: '#c9ced6', accent: '#ffb347', head: 'dome', build: 'medium', finish: 'matte', decal: 'none', number: 0 },
    { primary: '#3a2230', secondary: '#d8d2c8', accent: '#4fd8ff', head: 'visor', build: 'light', finish: 'gloss', decal: 'none', number: 0 },
  ];
  const headsetMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4, metalness: 0.5 });
  const micMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xff2222, emissiveIntensity: 0.6 });
  for (let i = 0; i < 2; i++) {
    const r = await makeRobot(commLooks[i], { shadow: false, role: 'commentator' });
    const s = arena.desk.seats[i];
    r.group.position.set(s.x, s.y, s.z); r.group.rotation.y = s.yaw;
    const hs = new THREE.Group();
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.014, 6, 20, Math.PI), headsetMat); hs.add(band);   // R8: the arc lies in XY = over the top from ear cup (+X) to ear cup (-X)
    for (const sx of [-1, 1]) { const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12), headsetMat); cup.rotation.z = Math.PI / 2; cup.position.x = sx * 0.15; hs.add(cup); }
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.17, 6), headsetMat); boom.rotation.x = Math.PI / 2; boom.position.set(0.15, -0.06, 0.09); hs.add(boom);
    const mic = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), micMat); mic.position.set(0.12, -0.07, 0.17); hs.add(mic);
    scene.add(hs);
    comms.push({ r, hs, seat: s, phase: i * 1.7 });
  }

  // backstage set + its coach robot
  const backstage = createBackstage(scene);
  const coach = await makeRobot({ primary: '#26292e', secondary: '#d9b23a', accent: '#ffcf4a', head: 'dome', build: 'heavy', finish: 'matte', decal: 'stripes', number: 0 }, { role: 'coach', style: 'muay_thai' });
  coach.group.visible = false;
  // which v2 poses does the robot module support? (a pos it doesn't know falls back to 'stand')
  const posOK = new Map();
  function supports(pos) {
    if (posOK.has(pos)) return posOK.get(pos);
    let ok = false;
    try {
      const r = coach, J = ['head', 'lfist', 'rfist', 'pelvis', 'lfoot'];
      const snap = () => J.flatMap(j => r.getJointWorld(j, new THREE.Vector3()).toArray());
      const s0 = baseSample(1.37, 'stand', 'orthodox', { guard: 0.5, u: 0.5, talk: 0.6 });
      r.pose(s0); const a = snap();
      r.pose({ ...s0, pos, padTarget: { tech: 'jab', u: 0.4, target: 'head', limb: 'lead_hand' } }); const b = snap();
      ok = a.some((v, k) => Math.abs(v - b[k]) > 1e-3);
    } catch (e) { ok = false; }
    posOK.set(pos, ok);
    return ok;
  }

  // ---------- state
  const S = {
    fight: null, red: null, blue: null, robots: [null, null], looks: [null, null],
    lastNow: 0, clock: 0, lastT: null, lastMode: null,
    hs: { until: 0, t: 0, lag: 0 },
    spike: 0, ref: { x: 2.4, z: 0.6, yaw: -Math.PI / 2, side: 1, init: false },
    impactCbs: new Set(), camMode: 'auto', disposed: false, fxScale: 1,
    tmp: new THREE.Vector3(), tmp2: new THREE.Vector3(), shake: new THREE.Vector3(),
  };

  // ---------- helpers
  function cornerSpot(name, inset) { const [x, z] = CORNERS[name]; const l = Math.hypot(x, z); return [x * (1 - inset / l), z * (1 - inset / l)]; }
  function placeRobot(r, root) { r.group.position.set(root.x, root.y || 0, root.z); r.group.rotation.y = root.yaw; }
  function headY(r) { try { return r.getJointWorld('head', S.tmp).y; } catch { return 1.6; } }
  function joint(r, name, out) { try { r.getJointWorld(name, out); } catch { out.copy(r.group.position).setY(1.3); } return out; }

  function refSample(t, pos, move = { fwd: 0, side: 0 }, more = null) {
    if (pos === 'stand') pos = 'ref_stand';
    return baseSample(t, pos, 'orthodox', { move, guard: 0.05, partnerDist: 2.5, ...(more || {}) });
  }

  /** referee: stands back from the action (3.15 m standing, 2.5 m crouched for clinch/ground), on the far side of the
   *  action from the current camera (and off the fighters' axis), inside the fence with a 0.6 m margin. Speed-limited,
   *  eased motion along a circle around the (smoothed) action centroid; closes in only for the wave-off. */
  function updateRef(roots, samples, dt, t, waveOff, jump) {
    const A = roots[0], B = roots[1], R = S.ref;
    dt = clamp(dt, 0, 0.1);
    const ground = isGround(samples[0].pos) || isGround(samples[1].pos);
    const clinch = samples[0].pos === 'clinch' || samples[1].pos === 'clinch';
    const cxr = (A.x + B.x) / 2, czr = (A.z + B.z) / 2;
    let ax = B.x - A.x, az = B.z - A.z; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
    // stoppage close: a fighter hurt / down / caught in a submission
    const hurt = samples.some(sm => (sm.wobble || 0) > 0.45 || sm.pos === 'down' || sm.react?.kind === 'subbed' || (sm.action && /choke|lock|bar|guillotine|kimura|triangle|heel/.test(sm.action.tech || '') && sm.action.outcome !== 'escaped'));
    const sepNow = samples.some(sm => sm.react?.kind === 'clinch_off');
    if (!R.init || jump) {
      R.init = true; R.cx = cxr; R.cz = czr; R.vcx = R.vcz = 0; R.vx = R.vz = 0; R.phase = 0; R.cr = ground || clinch ? 1 : 0; R.ln = 0; R.wv = 0; R.sep = 0;
      R.th = null; R.thT = null; R.x = null; R.yaw = null;
    }
    // smoothed action centroid (critically damped, ~0.35 s)
    const w0 = 1 / 0.35, ex = Math.exp(-w0 * dt);
    for (const k of ['x', 'z']) {
      const tgt = k === 'x' ? cxr : czr, pk = 'c' + k, vk = 'vc' + k;
      const y0 = R[pk] - tgt, v0 = R[vk], tmp = (v0 + w0 * y0) * dt;
      R[pk] = tgt + (y0 + tmp) * ex; R[vk] = (v0 - w0 * tmp) * ex;
    }
    const mx = R.cx, mz = R.cz;
    const rad = waveOff ? 1.25 : (ground || clinch) ? 2.5 : 3.15;
    // camera -> action direction (horizontal); far side = along it
    const cam = camera.position; let fx = mx - cam.x, fz = mz - cam.z; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
    const feas = (x, z) => octNorm(x, z) <= 3.9;
    const score = (th) => {
      const ux = Math.cos(th), uz = Math.sin(th);
      let x = mx + ux * rad, z = mz + uz * rad, pen = 0;
      const on = octNorm(x, z); if (on > 3.9) { pen += (on - 3.9) * 1.6; x *= 3.9 / on; z *= 3.9 / on; }
      const far = ux * fx + uz * fz;                       // 1 = straight behind the action
      const perp = Math.abs(ux * az - uz * ax);            // 1 = square to the fighters' line
      let dmin = 9; for (const F of [A, B]) dmin = Math.min(dmin, Math.hypot(x - F.x, z - F.z));
      // far side, but a little off the camera line (so he is not hidden straight behind the pair)
      const farS = 1 - Math.abs(far - 0.82) * 1.2;
      return farS + 0.45 * perp - pen - Math.max(0, 1.6 - dmin) * 1.5;
    };
    let cur = R.th;
    if (cur == null) { cur = Math.atan2((R.z ?? mz + 3) - mz, (R.x ?? mx) - mx); if (R.x == null) { let best = -1e9; for (let k = 0; k < 32; k++) { const th = k / 32 * Math.PI * 2, sc = score(th); if (sc > best) { best = sc; cur = th; } } } }
    // target angle: best candidate, kept unless clearly better (hysteresis); the ref walks around the circle to it
    if (R.thT == null) R.thT = cur;
    let best = score(R.thT) + 0.35, bth = R.thT;
    for (let k = 0; k < 32; k++) { const th = k / 32 * Math.PI * 2, sc = score(th); if (sc > best) { best = sc; bth = th; } }
    R.thT = bth;
    const dth = Math.atan2(Math.sin(R.thT - cur), Math.cos(R.thT - cur));
    const vmax = waveOff ? 3.2 : 1.6;
    const om = clamp(dth * 1.6, -vmax / rad, vmax / rad);
    R.th = cur + om * dt;
    let tx = mx + Math.cos(R.th) * rad, tz = mz + Math.sin(R.th) * rad;
    if (waveOff) { const sd = Math.sign(Math.cos(R.th) * -az + Math.sin(R.th) * ax) || 1; tx = mx - az * sd * 1.15; tz = mz + ax * sd * 1.15; }
    const on = octNorm(tx, tz); if (on > 3.9) { tx *= 3.9 / on; tz *= 3.9 / on; }
    if (R.x == null || jump) { R.x = tx; R.z = tz; R.vx = R.vz = 0; }
    // eased, speed-limited follow (spring toward the target, capped speed, capped accel)
    let dvx = (tx - R.x) * 2.4 - R.vx, dvz = (tz - R.z) * 2.4 - R.vz;
    const da = Math.hypot(dvx, dvz), dl = (waveOff ? 7 : 3.2) * dt; if (da > dl) { dvx *= dl / da; dvz *= dl / da; }
    R.vx += dvx; R.vz += dvz;
    const sp = Math.hypot(R.vx, R.vz); if (sp > vmax) { R.vx *= vmax / sp; R.vz *= vmax / sp; }
    R.x += R.vx * dt; R.z += R.vz * dt;
    // never inside a fighter
    for (const F of [A, B]) { const dx = R.x - F.x, dz = R.z - F.z, dd = Math.hypot(dx, dz), mn = waveOff ? 0.85 : 1.1; if (dd < mn && dd > 1e-3) { R.x = F.x + dx / dd * mn; R.z = F.z + dz / dd * mn; } }
    const on2 = octNorm(R.x, R.z); if (on2 > 3.9) { R.x *= 3.9 / on2; R.z *= 3.9 / on2; }
    const yaw = Math.atan2(cxr - R.x, czr - R.z);
    R.yaw = R.yaw == null || jump ? yaw : lerpAngle(R.yaw, yaw, 1 - Math.exp(-dt * 4));
    // pose params, eased
    const ez = (cur0, tgt, rate) => cur0 + (tgt - cur0) * (1 - Math.exp(-dt * rate));
    R.cr = ez(R.cr ?? 0, waveOff ? 0 : (ground || clinch) ? 1 : 0, 3);
    R.ln = ez(R.ln ?? 0, hurt && !waveOff ? 1 : 0, 3);
    R.wv = ez(R.wv ?? 0, waveOff ? 1 : 0, 6);
    R.sep = ez(R.sep ?? 0, sepNow ? 1 : 0, 5);
    const s = Math.sin(R.yaw), c = Math.cos(R.yaw);
    const spd = Math.hypot(R.vx, R.vz); R.phase = (R.phase || 0) + spd * dt;
    placeRobot(ref, R);
    safePose(ref, refSample(t, 'ref_stand', { fwd: R.vx * s + R.vz * c, side: -R.vx * c + R.vz * s, speed: spd, phase: R.phase },
      { crouch: R.cr, lean: R.ln, wave: R.wv, sep: R.sep }));
  }

  function setRobotsVisible(a, b) { if (S.robots[0]) S.robots[0].group.visible = a; if (S.robots[1]) S.robots[1].group.visible = b; }

  function emitImpact(im) {
    const def = S.robots[1 - im.actor], att = S.robots[im.actor];
    if (!def || !att) return;
    const p = S.tmp2;
    const tg = im.target || 'head';
    if (im.outcome === 'blocked' || im.outcome === 'parried') joint(def, tg === 'head' ? (im.actor ? 'lfist' : 'rfist') : 'chest', p);
    else if (tg === 'legs') { joint(def, 'pelvis', p); p.y = Math.max(0.35, p.y - 0.45); }
    else joint(def, tg === 'body' ? 'chest' : 'head', p);
    const dir = new THREE.Vector3(def.group.position.x - att.group.position.x, 0, def.group.position.z - att.group.position.z).normalize();
    const power = clamp((ACTIONS[im.tech]?.power ?? 0.5) * (im.outcome === 'landed' ? 1 : 0.5), 0.1, 1);
    // nudge the contact point toward the attacker so sparks sit on the surface
    p.addScaledVector(dir, -0.12);
    if (im.outcome !== 'missed' && im.outcome !== 'slipped' && im.outcome !== 'rolled') fx.impact(p, dir, power, im.big && im.outcome === 'landed', im.outcome);
  }

  function onModeChange(mode) {
    director.reset();
    setWorld(mode === 'backstage' ? 'backstage' : 'arena', mode);
    S.hs.until = 0; S.hs.lag = 0;
    const from = S.lastMode;
    // designed-continuous transitions: the robots blend through (inertialization) instead of snapping
    const seam = (from === 'fight' && (mode === 'break' || mode === 'result')) || (from === 'break' && mode === 'fight') || (from === 'walkout' && mode === 'fight');
    S.contUntil = seam ? S.clock + 0.4 : 0;
    // the referee carries over the bell (fight -> break / result) and back into the round (break -> fight)
    S.bellRef0 = from === 'fight' && S.ref.init && S.ref.x != null ? { x: S.ref.x, z: S.ref.z, yaw: S.ref.yaw } : null;
    S.refKeep = (from === 'break' || from === 'walkout') && mode === 'fight';
    if (!S.refKeep) S.ref.init = false;
    // R7: break -> fight keeps the cornermen walking off down the steps for CREW_TAIL s (crewTail, fight mode)
    S.crewTail = from === 'break' && mode === 'fight' && S.lastBreak ? { round: S.lastBreak.round, rounds: S.lastBreak.rounds } : null;
    if (S.bellGates) { S.bellGates = false; for (let g = 0; g < 2; g++) arena.setGate?.(g, 0); if (!S.crewTail) for (const c of crew) for (const r of c) r.group.visible = false; }
    if (mode !== 'replay' && S.lastMode !== 'replay') fx.clear();
  }

  // ---------- world switching (arena <-> backstage set) + the desk show
  const arenaFog = { color: scene.fog.color.clone(), density: scene.fog.density, bg: scene.background.clone() };
  let world = 'arena', deskOn = false;
  function collectDofHide(rootObj) {
    const out = [];
    rootObj.traverse(o => { const m = o.material; if (m && !Array.isArray(m) && (m.blending === THREE.AdditiveBlending || (m.transparent && m.depthWrite === false))) out.push(o); if (o.isPoints || o.isLineSegments) out.push(o); });
    return out;
  }
  function setWorld(w, mode) {
    const back = w === 'backstage';
    if (w !== world) {
      world = w;
      arena.group.visible = !back; crowd.mesh.visible = !back && !dbg.includes('nocrowd'); crowd.flashes.visible = !back;
      backstage.group.visible = back; coach.group.visible = back;
      ref.group.visible = !back;
      for (const c of comms) { c.hs.visible = !back; if (c.baked?.isObject3D) c.baked.visible = !back; }
      if (back) { scene.fog.color.set(0x0a0e15); scene.fog.density = 0.042; scene.background.set(0x05070a); }
      else { scene.fog.color.copy(arenaFog.color); scene.fog.density = arenaFog.density; scene.background.copy(arenaFog.bg); }
      crowd.setFog(scene.fog.color, scene.fog.density);
      fx.clear();
    }
    setDesk(mode === 'desk');
    bokeh.enabled = back || mode === 'desk';
    if (bokeh.enabled) dofHide = collectDofHide(scene);
  }
  function setDesk(on) {
    if (on === deskOn) return;
    deskOn = on;
    const D = arena.desk;
    D.pylons.visible = on; D.showKey.intensity = on ? 38 : 0;
    for (const m of D.monitors) { const k = on ? m.show : m.fight; m.g.position.set(...k.p); m.g.rotation.y = k.ry; }
    comms.forEach((c, i) => {
      if (c.baked?.isObject3D) c.baked.visible = !on;
      c.r.group.visible = on;
      const st = on ? D.showSeats[i] : c.seat;
      c.r.group.position.set(st.x, st.y, st.z); c.r.group.rotation.y = st.yaw;
    });
  }
  function applyCam(c) {
    camera.position.copy(c.pos);
    if (camera.fov !== c.fov) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
    camera.lookAt(c.tgt);
    bokeh.uniforms.focus.value = c.focus ?? 3;
  }

  /** backstage + desk frames (their own cameras; no auto-director) */
  function showSet(mode, t, extra, dt, prevT) {
    if (mode === 'backstage') {
      const corner = extra.corner === 1 ? 1 : 0;
      const fighter = extra.fighter || (corner ? S.blue : S.red) || null;
      backstage.setStance(fighter?.stance || 'orthodox');
      backstage.setFighter(fighter, corner, extra);
      const st = backstage.state(t);
      const r = S.robots[corner], other = S.robots[1 - corner];
      if (other) other.group.visible = false;
      const O = backstage.origin;
      if (r) {
        r.group.visible = true;
        r.group.position.set(O.x + st.fighter.root.x, O.y, O.z + st.fighter.root.z); r.group.rotation.y = st.fighter.root.yaw;
        const s = { ...st.fighter.sample };
        if (s.pos === 'gantry' && !supports('gantry')) { s.pos = 'stand'; s.guard = 0.05; }
        if (s.pos === 'shadowbox' && !supports('shadowbox')) { s.pos = 'stand'; s.action = st.fighter.shadowAction; }
        r.setDamage?.(0); safePose(r, s);
      }
      coach.group.position.set(O.x + st.coach.root.x, O.y, O.z + st.coach.root.z); coach.group.rotation.y = st.coach.root.yaw;
      const cs = { ...st.coach.sample };
      if (cs.pos === 'pads_coach' && !supports('pads_coach')) { cs.pos = 'stand'; cs.guard = 1; }
      else if (cs.pos === 'pads_coach') cs.react = null;
      safePose(coach, cs);
      backstage.update(t, dt, r, coach, S.pxScale, supports('pads_coach'));
      // pad pops
      if (prevT != null && t > prevT && t - prevT < 1) {
        for (const p of backstage.impactsBetween(prevT, t)) {
          const pp = backstage.contactWorld(p.tech, r, coach, S.tmp2);
          const d = new THREE.Vector3(pp.x - (r?.group.position.x ?? pp.x), 0, pp.z - (r?.group.position.z ?? pp.z)).normalize();
          fx.impact(pp, d, 0.22 + 0.3 * (ACTIONS[p.tech]?.power ?? 0.4), false, 'blocked');
          for (const cb of S.impactCbs) { try { cb({ t: p.impactT, actor: corner, tech: p.tech, big: false, outcome: 'pads', target: p.target, set: 'backstage' }); } catch (e) { console.error(e); } }
        }
      }
      applyCam(st.cam);
      S.setShot = st.cam.shot;
      return;
    }
    // desk
    setRobotsVisible(false, false); ref.group.visible = false;
    for (const k of ['red', 'blue']) arena.stools[k].group.visible = false;
    const sp = extra.speaker ?? null;
    comms.forEach((c, i) => {
      const talk = talkLevel(t, i, sp);
      const s = baseSample(t + c.phase, supports('desk_talk') ? 'desk_talk' : 'corner', 'orthodox', { guard: 0, fatigue: 0.05, talk, speaking: speakerIndex(sp) === i, cohost: arena.desk.showSeats[i].cohost, partnerDist: 1.4 });
      safePose(c.r, s);
      try { c.r.getJointWorld('head', c.hs.position); } catch { }
      c.hs.position.y += 0.04; c.hs.rotation.y = c.r.group.rotation.y; c.hs.visible = true;
    });
    let hy = 0.1; try { hy = comms[0].r.getJointWorld('head', S.tmp).y; } catch { }
    const cam = deskCamera(t, sp, arena.desk.showSeats, hy, camera.aspect);
    applyCam(cam);
    S.setShot = cam.shot;
  }

  // ---------- the walkouts (choreography + cameras in walkout.js)
  const CORNER_COL = [0xff2a3c, 0x2f7bff];
  const crew = [[], []];          // entourage robots per corner (flag bearer, coach, cornerman / belt carrier)
  let crewKey = '';
  function crewLook(f, i, j) {
    const a = f?.look?.accent || (i ? '#40c0ff' : '#ff4040');
    const team = i ? '#1a3f9a' : '#8f1020';
    if (j === 1) return { primary: '#1c1f25', secondary: team, accent: a, head: 'dome', build: 'heavy', finish: 'matte', decal: 'stripes', number: 0 };
    return { primary: j === 0 ? team : '#202329', secondary: j === 0 ? '#e9ecef' : team, accent: a, head: j === 0 ? 'visor' : 'dome', build: j === 2 ? 'medium' : 'light', finish: 'matte', decal: 'none', number: 0 };
  }
  async function buildCrew() {
    const key = JSON.stringify([S.red?.look, S.blue?.look]);
    if (key === crewKey) return;
    crewKey = key;
    for (const c of crew) { for (const r of c) { scene.remove(r.group); try { r.dispose(); } catch { } } c.length = 0; }
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
      const r = await makeRobot(crewLook(i ? S.blue : S.red, i, j), { shadow: false, role: 'crew', corner: i ? 'blue' : 'red' });
      r.group.visible = false; crew[i].push(r);
    }
  }
  // props: a flag per corner, the title belt, the referee's scanner wand
  const props = new THREE.Group(); props.name = 'walkoutProps'; props.visible = false; scene.add(props);
  const flagTex = [0, 1].map(i => { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 160; const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; return { cv, tx, name: null }; });
  function drawFlag(i, f) {
    const F = flagTex[i], name = (f?.name || (i ? 'BLUE' : 'RED')).toUpperCase();
    if (F.name === name) return; F.name = name;
    const g = F.cv.getContext('2d'), w = F.cv.width, h = F.cv.height;
    g.fillStyle = i ? '#1747b8' : '#b10f24'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(0, h * 0.72, w, h * 0.07);
    g.fillStyle = f?.look?.accent || '#ffffff'; g.fillRect(0, h * 0.82, w, h * 0.05);
    g.fillStyle = '#ffffff'; g.font = '900 46px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(name, w / 2, h * 0.38, w * 0.9);
    F.tx.needsUpdate = true;
  }
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.9, roughness: 0.3 });
  const flags = [0, 1].map(i => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 8), poleMat); g.add(pole);
    const geo = new THREE.PlaneGeometry(0.95, 0.6, 10, 6); geo.translate(0.475, -0.3, 0);
    const cloth = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: flagTex[i].tx, side: THREE.DoubleSide, roughness: 0.75, emissive: 0xffffff, emissiveMap: flagTex[i].tx, emissiveIntensity: 0.25 }));
    cloth.userData.base = geo.attributes.position.array.slice();
    const holder = new THREE.Group(); holder.add(cloth); g.add(holder);
    props.add(g);
    return { g, pole, holder, cloth };
  });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8b04a, metalness: 1, roughness: 0.22, emissive: 0x4a3000, emissiveIntensity: 0.4 });
  const belt = new THREE.Group();
  { const strap = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.15, 0.025), new THREE.MeshStandardMaterial({ color: 0x15110c, roughness: 0.6 })); belt.add(strap);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.035, 24), gold); plate.rotation.x = Math.PI / 2; plate.position.z = 0.02; plate.scale.set(1.15, 1, 1); belt.add(plate);
    const gem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 16), new THREE.MeshStandardMaterial({ color: 0xff2a3c, emissive: 0xff2a3c, emissiveIntensity: 1.2 })); gem.rotation.x = Math.PI / 2; gem.position.z = 0.045; belt.add(gem);
    for (const sx of [-1, 1]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.03), gold); sp.position.set(sx * 0.27, 0, 0.012); belt.add(sp); }
    props.add(belt); }
  const wand = new THREE.Group();
  { const body = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.26, 8), new THREE.MeshStandardMaterial({ color: 0x20232a, metalness: 0.6, roughness: 0.4 })); body.position.y = 0.13; wand.add(body);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.6, 1.4) })); tip.position.y = 0.27; wand.add(tip);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 16, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 0.9, 0.5), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 0.52; beam.rotation.x = Math.PI; wand.add(beam);
    props.add(wand); }
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _m4 = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);
  function hideWalk() {
    if (!S.walkOn) return;
    S.walkOn = false; props.visible = false;
    for (const c of crew) for (const r of c) r.group.visible = false;
    arena.setGate?.(0, 0); crowd.setFocus?.(0, 0, 0);
    const L = arena.lights; if (L.aisle) L.aisle.intensity = 0; if (L.mouth) L.mouth.intensity = 0;
    S.walkCam = null;
  }
  function placeY(r, A) { r.group.position.set(A.x, A.y, A.z); r.group.rotation.y = A.yaw; }
  function walkSample(t, A, stance, extra) {
    const st = A.s;
    const s = baseSample(t, st.pos || 'stand', stance, { move: A.move, guard: st.guard ?? 0.2, partnerDist: extra.pd ?? 3, ...extra });
    for (const k of ['u', 'climb', 'swag', 'arms']) if (st[k] !== undefined) s[k] = st[k];
    if (st.shadow) s.action = shadowbox(t, extra.seed || 1);
    if (s.pos === 'climb_steps') { s.rise = 0.3; s.run = 0.36; s.steps = 4; }
    return s;
  }
  function showWalkout(t, extra, prevT, dt) {
    const title = !!extra.title, key = (S.red?.id || 'r') + ':' + (S.blue?.id || 'b') + ':' + title;
    if (!S.walk || S.walk.key !== key || S.walk.F !== S.fight) {
      // end the walk exactly on the fight's opening marks (walkout -> fight is continuous)
      let start = null; try { if (S.fight) { const r = sampleFight(S.fight, 0)[2]; start = [r[0], r[1]]; } } catch { }
      S.walk = { key, F: S.fight, W: buildWalkout({ title, champ: [!!S.red?.champion, !!S.blue?.champion], start }), fired: new Set() };
    }
    const W = S.walk.W;
    if (!crew[0].length && !S.crewBusy) { S.crewBusy = true; buildCrew().catch(e => console.warn('[viewer] crew', e)).finally(() => { S.crewBusy = false; }); }
    S.walkOn = true;
    const A = W.actors(t);
    const st = [S.red?.stance || 'orthodox', S.blue?.stance || 'orthodox'], tn = [tauntFor(S.red?.style), tauntFor(S.blue?.style)];
    // fighters
    for (let i = 0; i < 2; i++) {
      const r = S.robots[i]; if (!r) continue;
      const F = A.f[i], O = A.f[1 - i];
      r.group.visible = F.vis;
      if (!F.vis) continue;
      placeY(r, F); r.setDamage?.(0);
      const pd = F.s.pos === 'faceoff' || t >= 48 ? Math.hypot(F.x - O.x, F.z - O.z) : Math.hypot(F.x - A.ref.x, F.z - A.ref.z);
      safePose(r, walkSample(t, F, st[i], { pd, taunt: tn[i], seed: i + 1 }));
    }
    // referee
    placeY(ref, A.ref); ref.group.visible = true;
    { const who = A.ref.s.who ?? 1, F = A.f[who];
      const s = walkSample(t, A.ref, 'orthodox', { pd: Math.hypot(F.x - A.ref.x, F.z - A.ref.z), guard: 0.05 });
      if (s.pos === 'stand') s.pos = 'ref_stand';          // the official never stands in a fighting stance
      safePose(ref, s);
      holdRef(A.ref.x, A.ref.z, A.ref.yaw, A.f[0], A.f[1]); }
    // the entourage
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
      const r = crew[i][j], E = A.crew[i][j]; if (!r) continue;
      r.group.visible = E.vis;
      if (!E.vis) continue;
      placeY(r, E);
      safePose(r, walkSample(t + i * 1.7 + j * 0.9, E, 'orthodox', { guard: 0.05 }));
    }
    // props
    props.visible = true;
    for (let i = 0; i < 2; i++) {
      const F = flags[i], r = crew[i][0], E = A.crew[i][0];
      F.g.visible = !!r && E.vis;
      if (!F.g.visible) continue;
      drawFlag(i, i ? S.blue : S.red);
      joint(r, 'lfist', _a); joint(r, 'rfist', _b);
      _c.subVectors(_a, _b); if (_c.lengthSq() < 1e-4) _c.set(0, 1, 0); _c.normalize();
      const base = _b.clone().addScaledVector(_c, -0.35), top = _a.clone().addScaledVector(_c, 1.25), len = base.distanceTo(top);
      F.pole.scale.set(1, len, 1); F.pole.position.copy(base).lerp(top, 0.5); F.pole.quaternion.setFromUnitVectors(_up, _c);
      // the cloth hangs from the top of the pole, trailing behind the bearer, and ripples
      const back = new THREE.Vector3(-Math.sin(E.yaw), 0, -Math.cos(E.yaw)); back.addScaledVector(_c, -back.dot(_c)).normalize();
      const zz = new THREE.Vector3().crossVectors(back, _c).normalize();
      _m4.makeBasis(back, _c, zz); F.holder.quaternion.setFromRotationMatrix(_m4); F.holder.position.copy(top).addScaledVector(_c, -0.04);
      const pa = F.cloth.geometry.attributes.position, b0 = F.cloth.userData.base, amp = 0.05 + 0.05 * Math.min(1, E.speed);
      for (let k = 0; k < pa.count; k++) { const x = b0[k * 3]; pa.array[k * 3 + 2] = Math.sin(x * 5.5 - S.clock * (5 + E.speed * 3) + i) * amp * x + Math.sin(b0[k * 3 + 1] * 7 + S.clock * 3) * 0.01; }
      pa.needsUpdate = true; F.cloth.geometry.computeVertexNormals();
    }
    { const bi = W.belt[0] ? 0 : W.belt[1] ? 1 : -1, r = bi >= 0 ? crew[bi][2] : null, E = bi >= 0 ? A.crew[bi][2] : null;
      belt.visible = !!r && !!E?.vis;
      if (belt.visible) { joint(r, 'lfist', _a); joint(r, 'rfist', _b); belt.position.copy(_a).add(_b).multiplyScalar(0.5); belt.position.y += 0.03; belt.rotation.set(0, E.yaw, 0); } }
    { const s = A.ref.s, on = s.pos === 'ref_check' && s.u > 0.6 && s.u < 0.9;
      wand.visible = on;
      if (on) { joint(ref, 'relbow', _a); joint(ref, 'rfist', _b); _c.subVectors(_b, _a).normalize(); wand.position.copy(_b).addScaledVector(_c, -0.04); wand.quaternion.setFromUnitVectors(_up, _c); } }
    // the cage door, the crowd, the lights
    arena.setGate?.(0, W.gate(t));
    const L = W.light(t), Ls = arena.lights;
    crowd.setFocus?.(L.focus?.x || 0, L.focus?.z || 0, L.focus ? L.focus.k : 0);
    if (Ls.aisle) { Ls.aisle.color.set(L.corner == null ? 0xffffff : CORNER_COL[L.corner]); Ls.aisle.intensity = 1100 * L.aisle; }
    // pyro (stateless: a cue whose window we're inside starts once, with what's left of it)
    const S2 = S.walk;
    if (prevT != null && t < prevT - 0.25) S2.fired.clear();
    if (prevT == null) S2.fired.clear();
    let pyro = 0;
    W.cues.forEach((q, k) => {
      if (t < q.at || t >= q.at + q.dur) return;
      pyro = Math.max(pyro, 1 - (t - q.at) / q.dur);
      if (S2.fired.has(k)) return;
      S2.fired.add(k);
      const left = q.at + q.dur - t;
      if (q.kind === 'flash') { if (t - q.at < 0.5) fx.flash(q.a); return; }
      const p = new THREE.Vector3(...q.p);
      if (q.kind === 'flame') fx.flame(p, left, q.h); else fx.fountain(p, left, q.h, q.color);
      if (q.kind === 'flame') S.spike = Math.max(S.spike, 0.35);
    });
    if (Ls.mouth) { Ls.mouth.color.set(L.corner == null ? 0xffffff : CORNER_COL[L.corner]); Ls.mouth.intensity = 90 * L.mouth + 140 * pyro * (L.corner != null ? 1 : 0); }
    crowd.setPyro?.(pyro * 0.35);
    // camera (after posing: it frames the real heads)
    const head = (i) => { const r = i === 'ref' ? ref : S.robots[i]; if (!r) { const F = A.f[i] || A.ref; return [F.x, F.y + 1.7, F.z]; } joint(r, 'head', _c); return [_c.x, _c.y, _c.z]; };
    S.walkCam = api.debugCam ? null : W.camera(t, head, camera.aspect, S.camMode || 'auto');
    const roots = [A.f[0], A.f[1]];
    const samples = [baseSample(t, 'stand'), baseSample(t, 'stand')];
    return { house: L.house, exc: L.exc, follow: L.follow != null ? { i: L.follow, col: L.follow ? 0xd0dcff : 0xffd0d0 } : null, roots, samples };
  }

  // ---------- show(): one frame
  function show(mode, t = 0, extra = {}) {
    if (S.disposed) return;
    if (mode !== 'walkout') hideWalk();
    const now = performance.now() / 1000;
    const dt = S.lastNow ? clamp(now - S.lastNow, 0, 0.1) : 1 / 60;
    S.lastNow = now; S.clock += dt;
    if (mode !== S.lastMode) onModeChange(mode);
    const prevT = S.lastMode === mode ? S.lastT : null;
    if (mode === 'backstage' || mode === 'desk') {
      showSet(mode, t, extra || {}, dt, prevT);
      S.spike *= Math.exp(-dt * 0.55);
      if (mode === 'desk') { crowd.setExcitement(0.25); crowd.setHouse(0.62); arena.setHouse(0.62); arena.lights.follow.intensity = 0; arena.update(S.clock, dt); crowd.update(S.clock, dt); }
      fx.update(dt * S.fxScale, S.clock);
      renderFrame(dt);
      S.lastT = t; S.lastMode = mode;
      return;
    }
    const F = S.fight;
    let house = 1, exc = 0.3, follow = null;
    let samples = null, roots = null, ctxGround = false, winner = null;
    const stools = arena.stools;
    stools.red.group.visible = stools.blue.group.visible = false;
    let fxRate = 1;

    let liveMode = mode;
    let ft = t;
    // break with an embedded replay
    // (the site normally switches to mode 'replay' itself; the embedded break replay is opt-in)
    if (mode === 'break' && extra.replay && extra.embedReplay && F && t >= 2 && t < 13) {
      liveMode = 'replay';
      const span = Math.max(0.5, extra.replay.to - extra.replay.from);
      ft = extra.replay.from + ((t - 2) / 11) * span;
    }

    if ((liveMode === 'fight' || liveMode === 'replay') && F) {
      // ---- events + impacts crossed since the last frame (only for continuous forward play)
      const pT = liveMode === mode ? prevT : (S.lastLiveT ?? null);
      if (pT != null && ft > pT && ft - pT < 1.5) {
        if (liveMode === 'replay') fxRate = clamp((ft - pT) / Math.max(dt, 1e-3), 0.15, 1);
        for (const im of impactsBetween(F, pT, ft)) {
          emitImpact(im);
          for (const cb of S.impactCbs) { try { cb({ t: im.t, actor: im.actor, tech: im.tech, big: im.big, outcome: im.outcome, target: im.target }); } catch (e) { console.error(e); } }
          if (im.outcome === 'landed') {
            S.spike = Math.max(S.spike, im.big ? 0.75 : 0.12 + 0.2 * (ACTIONS[im.tech]?.power ?? 0.3));
            S.lastActor = im.actor;
            if (im.big) {
              director.event('big', { actor: im.actor });
              if (liveMode === 'fight') { S.hs.until = now + 0.07; S.hs.t = im.t; }
            }
          }
        }
        for (const ev of eventsBetween(F, pT, ft)) {
          if (ev.type === 'strike' && (SPECTACULAR.has(ev.tech) || ev.spec)) director.event('spectacular', { actor: ev.actor, tech: ev.tech });
          else if (ev.type === 'backflip' || (ev.tech === 'backflip' && ev.type !== 'strike')) director.event('spectacular', { actor: ev.actor, tech: 'backflip' });
          if (ev.type === 'knockdown') { fx.knockdown(); S.spike = 1; director.event('knockdown', { actor: ev.actor }); }
          else if (ev.type === 'takedown' && ev.outcome === 'success') { S.spike = Math.max(S.spike, 0.5); director.event('takedown', { actor: ev.actor }); }
          else if (ev.type === 'clinch') director.event('clinch', ev);
          else if (ev.type === 'rocked') S.spike = Math.max(S.spike, 0.6);
          else if (ev.type === 'sub_attempt') S.spike = Math.max(S.spike, 0.45);
          else if (ev.type === 'stoppage') {
            S.spike = 1; fx.flash(0.3);
            const w = ev.winner ?? F.result?.winner ?? 0;
            director.event('stoppage', { winner: w, loser: 1 - w });
            if (liveMode === 'fight') S.finishFx = now + 1.6;
          }
        }
      }
      if (S.finishFx && now > S.finishFx) {
        S.finishFx = 0;
        for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4, r = APRON_AP / Math.cos(Math.PI / 8) - 0.25; fx.fountain(new THREE.Vector3(Math.cos(a) * r, 0.02, Math.sin(a) * r), 3.0, 0.9); }
      }
      // ---- hit-stop (time remap, local to the viewer)
      let dT = ft;
      if (liveMode === 'fight') {
        if (now < S.hs.until) { dT = S.hs.t; S.hs.lag = ft - S.hs.t; }
        else if (S.hs.lag > 1e-4) { S.hs.lag *= Math.exp(-dt / 0.08); dT = ft - S.hs.lag; }
      }
      const out = sampleFight(F, dT);
      samples = [out[0], out[1]]; roots = out[2];
      ctxGround = isGround(samples[0].pos) || isGround(samples[1].pos);
      S.gpos = ctxGround ? (samples[0].gpos || samples[1].gpos || null) : null;
      if (S.gpos !== S.lastGpos) { if (S.lastGpos && S.gpos && pT != null) director.event('gpos', { gpos: S.gpos, top: samples[0].pos === 'ground_top' ? 0 : 1 }); S.lastGpos = S.gpos; }
      S.topIdx = samples[0].pos === 'ground_top' ? 0 : samples[1].pos === 'ground_top' ? 1 : null;
      const idx = getIndex(F);
      const fin = idx.finish;
      const waveOff = fin && dT >= fin.t && dT < fin.t + 2.2;
      setRobotsVisible(true, true);
      poseFighters(roots, samples);
      if (S.crewTail) tailCrew(F, dT);
      updateRef(roots, samples, dt, dT, waveOff, (pT == null && !S.refKeep) || Math.abs(ft - (pT ?? ft)) > 1.5);
      S.refKeep = false;
      ref.group.visible = true;
      const rs = F.roundSecs || 90, nR = F.rounds || 3;
      const round = Math.min(nR, Math.floor(dT / rs) + 1);
      exc = 0.28 + 0.12 * (nR > 1 ? (round - 1) / (nR - 1) : 0) + (fin && dT > fin.t ? 0.6 : 0); // the crowd builds round by round
      house = 1;
      if (liveMode === 'replay') { house = 0.92; }
      S.lastLiveT = ft;
    } else if (mode === 'preview') {
      // V5: a natural warm-up in their own corners (bounce, angled shadow shots, stretch, pace, cornermen with them),
      // never two fighters throwing at each other across the cage (bell.js warmupFrame)
      house = 0.8; exc = 0.22;
      const WF = warmupFrame(t, { stances: [S.red?.stance, S.blue?.stance] });
      roots = WF.f.map(x => x.root); samples = WF.f.map(x => x.s);
      setRobotsVisible(true, true);
      poseFighters(roots, samples);
      applyBellExtras(WF, t);
    } else if (mode === 'walkout') {
      const r = showWalkout(t, extra || {}, prevT, dt);
      house = r.house; exc = r.exc; follow = r.follow;
      roots = r.roots; samples = r.samples;
    } else if (mode === 'break' && F) {
      // the bell -> corners -> stool -> back to the marks (bell.js); every actor is a function of t
      house = 0.85; exc = 0.35;
      S.lastBreak = { round: extra.round || 1, rounds: extra.rounds || F.rounds };
      const BF = breakFrame(F, t, { round: extra.round || 1, rounds: extra.rounds || F.rounds, styles: [S.red?.style, S.blue?.style], ref0: S.bellRef0 });
      roots = BF.f.map(x => x.root); samples = BF.f.map(x => x.s);
      ctxGround = isGround(samples[0].pos) || isGround(samples[1].pos);
      setRobotsVisible(true, true);
      poseFighters(roots, samples);
      applyBellExtras(BF, t);
      // hand the referee over to the round's follow logic (break -> fight is continuous)
      holdRef(BF.ref.root.x, BF.ref.root.z, BF.ref.root.yaw, roots[0], roots[1]);
    } else if (mode === 'result' && F) {
      // decision: stop, acknowledge, corners, centre, hand raise (~readAt + 4). Early finish: recover, centre, raise at 6.
      house = 1;
      winner = F.result?.winner ?? null;
      exc = winner == null ? 0.6 : 0.95;
      const RF = resultFrame(F, t, { decision: !!extra.decision, early: !!extra.early, readAt: extra.readAt ?? 10, styles: [S.red?.style, S.blue?.style], ref0: S.bellRef0 });
      roots = RF.f.map(x => x.root); samples = RF.f.map(x => x.s);
      ctxGround = isGround(samples[0].pos) || isGround(samples[1].pos);
      setRobotsVisible(true, true);
      poseFighters(roots, samples);
      applyBellExtras(RF, t);
      S.resultRaise = RF.raiseAt;
      const cue = (k) => prevT != null && prevT < k && t >= k && t - prevT < 1;
      if (cue(RF.raiseAt + 0.3)) { fx.confetti(new THREE.Vector3(0, 8, 0), 1100, 5.5); for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4, r = APRON_AP - 0.3; fx.fountain(new THREE.Vector3(Math.cos(a) * r, 0.02, Math.sin(a) * r), 3.0, 1.0); } S.spike = 1; }
    } else {
      setRobotsVisible(false, false);
    }
    if (!S.fight && !S.robots[0]) { /* nothing loaded */ }

    // ---- crowd, lighting, arena
    S.spike *= Math.exp(-dt * 0.55);
    crowd.setExcitement(Math.min(1, exc + S.spike));
    crowd.setHouse(house);
    arena.setHouse(house);
    const fl = arena.lights.follow;
    if (follow && S.robots[follow.i]) {
      const p = S.robots[follow.i].group.position;
      fl.color.set(follow.col); fl.intensity += (2600 - fl.intensity) * Math.min(1, dt * 6);
      fl.position.set(p.x * 0.4 - 5, 15, p.z * 0.4); fl.target.position.set(p.x, p.y + 0.9, p.z);
    } else fl.intensity *= Math.exp(-dt * 6);
    arena.update(S.clock, dt);
    crowd.update(S.clock, dt);
    fx.update(dt * fxRate * S.fxScale, S.clock);

    // commentators (subtle life: lean + small gestures)
    for (const c of comms) {
      if (c.baked || deskOn) continue;
      safePose(c.r, baseSample(S.clock + c.phase, 'corner', 'orthodox', { guard: 0, fatigue: 0.1, move: { fwd: 0, side: 0 } }));
      try { c.r.getJointWorld('head', c.hs.position); } catch { c.hs.position.set(c.seat.x, c.seat.y + 1.35, c.seat.z); }
      c.hs.position.y += 0.04;
      c.hs.rotation.y = c.seat.yaw;
      // after the first pose, bake the seated commentator into static merged meshes (saves ~100 draw calls)
      if (opts.bakeCommentators !== false) {
        try { const b = bakeStatic(c.r.group); scene.add(b); c.r.group.visible = false; c.baked = b; }
        catch (e) { console.warn('[viewer] commentator bake failed', e); c.baked = true; }
      }
    }

    // ---- camera
    const view = { mode: liveMode === 'replay' ? 'replay' : mode, t, replay: liveMode === 'replay', ground: ctxGround, gpos: ctxGround ? S.gpos : null, top: S.topIdx, winner, lastActor: S.lastActor, aspect: camera.aspect, decision: !!extra?.decision, early: !!extra?.early, raiseAt: S.resultRaise };
    if (roots && S.robots[0] && S.robots[1]) {
      view.a = { ...roots[0], headY: headY(S.robots[0]) };
      view.b = { ...roots[1], headY: headY(S.robots[1]) };
    } else { view.a = { x: 0, z: -3, yaw: 0, headY: 1.6 }; view.b = { x: 0, z: 3, yaw: Math.PI, headY: 1.6 }; }
    if (mode === 'walkout' && S.walkCam) {
      const c = S.walkCam;
      camera.position.set(...c.pos);
      if (camera.fov !== c.fov) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
      camera.lookAt(...c.tgt);
      director.pos.copy(camera.position); director.tgt.set(...c.tgt); director.fov = c.fov;
    } else director.update(dt, view);
    if (api.debugCam) { const d = api.debugCam; camera.position.set(...d.pos); camera.fov = d.fov || 35; camera.updateProjectionMatrix(); camera.lookAt(...d.tgt); }
    fx.getShake(S.clock, S.shake);
    camera.position.add(S.shake);

    renderFrame(dt);
    S.lastT = t; S.lastMode = mode;
  }

  function renderFrame(dt) {
    if (api.debugCam) { const d = api.debugCam; camera.position.set(...d.pos); camera.fov = d.fov || 35; camera.updateProjectionMatrix(); camera.lookAt(...d.tgt); }
    const H = renderer.getDrawingBufferSize(S.tmp).y;
    const pxScale = H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    S.pxScale = pxScale;
    fx.setPixelScale(pxScale); crowd.setPixelScale(pxScale);
    finalPass.uniforms.uTime.value = S.clock;
    finalPass.uniforms.uChroma.value = fx.post.chroma;
    finalPass.uniforms.uFlash.value = fx.post.flash;
    finalPass.uniforms.uGrain.value = world === 'backstage' ? 0.05 : 0.035;
    finalPass.uniforms.uVignette.value = world === 'backstage' ? 0.55 : 0.42;
    renderer.info.reset();
    composer.render(dt);

    // ---- adaptive resolution: step the pixel ratio down if we can't hold ~50 fps
    if (dt > 0 && dt < 0.25) S.ema = S.ema ? S.ema * 0.94 + dt * 0.06 : dt;
    if (opts.adaptive !== false && S.clock > 3 && S.clock - (S.lastAdapt || 0) > 2.5) {
      S.lastAdapt = S.clock;
      if (S.ema > 1 / 48 && pr > 1.0) { pr = Math.max(1, pr - 0.25); renderer.setPixelRatio(pr); composer.setPixelRatio(pr); resize(); }
    }
  }

  // ---------- API
  // o.cache (intro reel): keep swapped-out fighters (hidden) for instant reuse; o.crew === false: skip the corner crews
  async function load(fight, red, blue, o = {}) {
    S.fight = fight || null; S.red = red || null; S.blue = blue || null;
    if (fight) getIndex(fight);
    if (o.cache && !S.rcache) S.rcache = new Map();
    const looks = [red?.look || { primary: '#c8102e', secondary: '#222', accent: '#ff4040', head: 'visor', build: 'medium', finish: 'gloss', decal: 'none' },
      blue?.look || { primary: '#1f5bd8', secondary: '#ddd', accent: '#40c0ff', head: 'visor', build: 'medium', finish: 'gloss', decal: 'none' }];
    for (let i = 0; i < 2; i++) {
      const key = JSON.stringify(looks[i]);
      if (S.robots[i] && S.looks[i] === key) continue;
      if (S.robots[i]) {
        scene.remove(S.robots[i].group);
        if (S.rcache) S.rcache.set(S.looks[i] + '|' + i, S.robots[i]); else try { S.robots[i].dispose(); } catch { }
      }
      const hit = S.rcache?.get(key + '|' + i);
      if (hit) { S.rcache.delete(key + '|' + i); scene.add(hit.group); S.robots[i] = hit; }
      else {
        const r = await makeRobot(looks[i], { corner: i ? 'blue' : 'red' });
        // compile the new fighter's programs off the main thread before it is ever drawn (out of the scene meanwhile:
        // the live loop keeps rendering while this awaits)
        scene.remove(r.group);
        await compileOffThread(r.group);
        if (S.disposed) { try { r.dispose(); } catch { } return; }
        scene.add(r.group);
        S.robots[i] = r;
      }
      S.looks[i] = key;
    }
    arena.setNames(red, blue);
    S.walk = null;
    if (o.crew !== false) try { await buildCrew(); } catch (e) { console.warn('[viewer] crew', e); }
    S.lastT = null; S.lastLiveT = null; S.ref.init = false;
    fx.clear();
  }

  function resize() {
    const w = Math.max(2, container.clientWidth), h = Math.max(2, container.clientHeight);
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    finalPass.uniforms.uRes.value.set(w * pr, h * pr);
  }
  resize();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  ro?.observe(container);

  // ---------- shader warm-up (R8b). A cold first visit used to compile every program inside the first composer.render
  // (one main-thread block of several seconds). Instead: compile with KHR_parallel_shader_compile (compileAsync, the
  // page keeps running) into a half-float target like the composer's, so the programs match the real pass setup (a
  // render target means no tone mapping / linear output: compiled against the canvas they would be the wrong variants);
  // then the post passes' own full-screen materials (into a target and to the screen), then the textures one per task.
  const parallelCompile = !!renderer.compileAsync && renderer.extensions.has('KHR_parallel_shader_compile');
  async function compileOffThread(root, target = scene) {
    if (!parallelCompile) return;   // without the extension a compile blocks either way: leave it to the first draw
    const tmp = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    const prev = renderer.getRenderTarget();
    try { renderer.setRenderTarget(tmp); await renderer.compileAsync(root, camera, target); }
    catch (e) { /* the first draw compiles instead */ }
    finally { renderer.setRenderTarget(prev); tmp.dispose(); }
  }
  async function precompile() {
    if (!parallelCompile) return;
    const T0 = performance.now();
    // the world as it stands, then with every hidden part shown (sets, crews, FX switched on later: light counts and
    // object variants differ, and each variant is its own program)
    await compileOffThread(scene);
    const hid = []; scene.traverse(o => { if (!o.visible) { hid.push(o); o.visible = true; } });
    try { await compileOffThread(scene); } finally { for (const o of hid) o.visible = false; }
    // the composer's passes: their full-screen materials, as an off-screen pass and as the last (to-screen) pass
    const mats = new Set(), add = (m) => { if (m && m.isMaterial) mats.add(m); };
    for (const pass of composer.passes) for (const k of Object.keys(pass)) { const v = pass[k]; if (Array.isArray(v)) v.forEach(add); else add(v); }
    if (mats.size) {
      const quad = new THREE.Scene(), geo = new THREE.PlaneGeometry(2, 2);
      for (const m of mats) { const q = new THREE.Mesh(geo, m); q.frustumCulled = false; quad.add(q); }
      await compileOffThread(quad, quad);
      try { renderer.setRenderTarget(null); await renderer.compileAsync(quad, camera, quad); } catch (e) { } finally { renderer.setRenderTarget(null); }
      geo.dispose();
    }
    // textures: uploaded one per task (they otherwise all land in the first frame too)
    const texs = new Set(), addT = (v) => { if (v && v.isTexture && !v.isRenderTargetTexture) texs.add(v); };
    scene.traverse(o => {
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) { for (const k of Object.keys(m)) addT(m[k]); if (m.uniforms) for (const u of Object.values(m.uniforms)) addT(u && u.value); }
    });
    if (scene.background?.isTexture) addT(scene.background);
    for (const t of texs) { if (S.disposed) return; try { renderer.initTexture(t); } catch (e) { } await new Promise(r => setTimeout(r, 0)); }
    S.precompileMs = Math.round(performance.now() - T0);
  }

  const api = {
    load,
    show,
    setCameraMode(m) { S.camMode = m; director.setMode(m); },
    onImpact(cb) { S.impactCbs.add(cb); return () => S.impactCbs.delete(cb); },
    resize,
    dispose() {
      S.disposed = true; ro?.disconnect();
      backstage.dispose();
      for (const r of [...S.robots, ...(S.rcache?.values() || []), ref, coach, ...comms.map(c => c.r), ...crew[0], ...crew[1]]) { if (!r) continue; scene.remove(r.group); try { r.dispose(); } catch { } }
      for (const c of comms) { scene.remove(c.hs); if (c.baked?.isObject3D) { scene.remove(c.baked); c.baked.traverse(o => o.geometry?.dispose()); } }
      arena.dispose(); crowd.dispose(); fx.dispose();
      composer.dispose?.(); rt.dispose(); renderer.dispose();
      renderer.domElement.remove();
    },
    // extras for tooling / debugging
    /** slow-mo replay triggers for the site: [{ from, to, kind, actor, tech, t }] */
    highlights(fight) { return fightHighlights(fight || S.fight); },
    /** the current set camera shot name in backstage/desk (for lower-thirds timing) */
    get setShot() { return S.setShot || null; },
    renderer, scene, camera, director, robotIsMock, fx, robots: S.robots, backstage, coach, referee: ref, crew,
    setFxTimeScale(v) { S.fxScale = v; },
    debugCam: null,
  };
  if (opts.precompile !== false) await precompile();
  return api;
}
