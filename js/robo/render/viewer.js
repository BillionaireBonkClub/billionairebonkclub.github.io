// ROBO ARENA viewer: createRoboViewer(container, opts) -> { load(MatchData), show(t), play(), pause(), ... }.
// Replays a deterministic MatchData: arena + hazards, procedural robots, FX, camera director, HUD.
// Independent of the MMA renderer (ideas reused, nothing imported from js/render).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { createMaterialKit } from './mats.js';
import { buildRoboArena } from './arena.js';
import { createRoboModel } from './robot.js';
import { createRoboFX } from './fx.js';
import { createDirector } from './director.js';
import { createRoboHUD } from './hud.js';
import { prepareMatch, bodyPose, eventIndexAfter, hpAt } from './match.js';

export const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.5 }, uGrain: { value: 0.04 }, uChroma: { value: 0 }, uFlash: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uWarm: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uVignette, uGrain, uChroma, uFlash, uWarm; uniform vec2 uRes; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv; vec2 d = uv - 0.5;
      float ca = 0.0018 + uChroma * 0.012; vec2 off = d * ca;
      vec3 c = vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
      // industrial grade: teal shadows, warm highlights, slight desaturation
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, 0.86);
      c += (vec3(-0.012, 0.004, 0.02)) * (1.0 - smoothstep(0.0, 0.45, l));
      c *= mix(vec3(1.0), vec3(1.05, 1.0, 0.92), smoothstep(0.4, 1.0, l));
      c = mix(c, c * vec3(1.12, 0.92, 0.8), uWarm);
      float v = smoothstep(0.95, 0.25, length(d * vec2(1.0, 0.8)));
      c *= mix(1.0 - uVignette, 1.0, v);
      c = mix(c, vec3(1.0, 0.96, 0.9), uFlash);
      float n = hash(floor(uv * uRes) + fract(uTime * 7.31) * 113.0);
      c += (n - 0.5) * uGrain;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export function detectTier() {
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const small = Math.min(screen.width || 1920, screen.height || 1080) < 700;
  return coarse || small ? 'low' : 'high';
}

export function createRenderer(container, Q) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.setPixelRatio(Q.pr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = Q.exposure ?? 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = Q.tier === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);
  return renderer;
}

export async function createRoboViewer(container, opts = {}) {
  const tier = opts.quality || detectTier();
  const Q = { tier, pr: Math.min(window.devicePixelRatio || 1, tier === 'low' ? 1 : tier === 'medium' ? 1.25 : 1.6), msaa: tier === 'low' ? 0 : 4 };
  if (opts.maxPixelRatio) Q.pr = Math.min(Q.pr, opts.maxPixelRatio);
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const renderer = createRenderer(container, Q);
  const kit = createMaterialKit(tier);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 200);
  camera.position.set(12, 8, 12); camera.lookAt(0, 0, 0);

  let pr = Q.pr;
  const w0 = Math.max(2, container.clientWidth), h0 = Math.max(2, container.clientHeight);
  const rt = new THREE.WebGLRenderTarget(w0 * pr, h0 * pr, { type: THREE.HalfFloatType, samples: Q.msaa });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const clampPass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uMax: { value: 6.0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uMax; varying vec2 vUv; void main(){ vec4 c=texture2D(tDiffuse,vUv); float m=max(c.r,max(c.g,c.b)); if(m>uMax) c.rgb*=uMax/m; gl_FragColor=vec4(c.rgb,1.0); }`,
  });
  composer.addPass(clampPass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(w0 / 2, h0 / 2), tier === 'low' ? 0.5 : 0.62, 0.55, 1.15);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader); composer.addPass(grade);

  const hud = opts.hud === false ? null : createRoboHUD(container);

  // per-match state
  let rp = null, arenaVis = null, models = [], fx = null, director = null;
  let T = 0, lastT = -1, playing = false, speed = 1, raf = 0, clock = 0, prevNow = 0;
  const pending = [];   // delayed fx callbacks [tFire, fn]
  const timelines = new Map();   // robot -> { smoke:[[t,l]], fire:[[t,on]], flame:[[t,on]] }
  let post = { chroma: 0, flash: 0 };
  const perf = { frames: 0, ema: 1 / 60, worst: 0, samples: [], js: [] };
  let moments = [], momentIdx = 0, replayState = null, lastShot = null, hudOn = opts.hud !== false;

  function clearMatch() {
    if (arenaVis) { scene.remove(arenaVis.root); arenaVis.root.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); }
    for (const m of models) { scene.remove(m.group); m.dispose(); }
    models = []; arenaVis = null;
    if (fx) fx.clear();
  }

  async function load(md) {
    clearMatch();
    rp = prepareMatch(md); bodyOf.clear();
    arenaVis = buildRoboArena(scene, renderer, rp.arena || { name: 'ROBO ARENA', hazards: [], walls: [] }, Q, kit);
    if (!fx) fx = createRoboFX(scene, kit, Q);
    for (const r of rp.robots) {
      const severable = new Set(rp.severs.filter(e => e.robot === r.id).map(e => e.pid));
      const m = createRoboModel({ ...r, weaponsMeta: rp.weapons.filter(w => w.robot === r.id) }, kit, { shadow: true, severable });
      m.prepare(rp);
      scene.add(m.group); models.push(m);
    }
    // per-robot effect timelines
    timelines.clear();
    for (const r of rp.robots) timelines.set(r.id, { smoke: [], fire: [], flame: [] });
    for (const e of rp.events) {
      const L = timelines.get(e.robot); if (!L) continue;
      if (e.type === 'smoke') L.smoke.push([e.t, e.level || 1]);
      else if (e.type === 'fire') L.fire.push([e.t, e.on !== false ? (e.pid || true) : false]);
      else if (e.type === 'flame') L.flame.push([e.t, e.on !== false]);
    }
    director = createDirector(camera, rp, { robotPos, hazard: (id) => arenaVis.hazards.find(h => h.h.id === id) });
    hud?.load(rp);
    hud?.setReplay(false);
    moments = computeMoments(rp);
    replayState = null; lastShot = null; momentIdx = 0;
    T = 0; lastT = -1;
    // shader warm-up: compile every program off the main thread where the driver allows it (KHR_parallel_shader_compile),
    // then render a couple of frames so the post chain + shadow programs are linked before the first visible frame.
    try { await renderer.compileAsync(scene, camera); } catch (e) { renderer.compile(scene, camera); }
    fx.warm?.(renderer, camera);
    renderAt(0, 1 / 60); renderAt(0, 1 / 60);
    return rp;
  }

  const _p = [0, 0, 0], _q = [0, 0, 0, 1];
  const bodyOf = new Map();
  function robotPos(id, t) {
    let b = bodyOf.get(id);
    if (b === undefined) {
      const r = rp.robotById.get(id); if (!r) return null;
      const upid = (r.units && r.units[0]) || 'chassis';
      b = rp.bodies.find(x => !x.debris && x.robot === id && x.pid === upid) || null; bodyOf.set(id, b);
    }
    if (b && bodyPose(rp, b, t, _p, _q)) return { x: _p[0], y: _p[1], z: _p[2] };
    return null;
  }
  function tlAt(list, t, def) { let v = def; for (const [tt, x] of list) { if (tt <= t) v = x; else break; } return v; }

  const _v = new THREE.Vector3(), _d = new THREE.Vector3();
  function fxSources(t) {
    const robots = [];
    for (const m of models) {
      const id = m.robot.id, L = timelines.get(id);
      const hp = hpAt(rp, id, t);
      const hpSmoke = hp < 0.12 ? 3 : hp < 0.28 ? 2 : hp < 0.45 ? 1 : 0;
      const smoke = Math.max(tlAt(L.smoke, t, 0), hpSmoke);
      const fire = tlAt(L.fire, t, false) || hp < 0.06;
      let flame = null;
      if (tlAt(L.flame, t, false)) {
        for (const r of m.parts.values()) if (r.p.mesh === 'nozzle' && !r.severed) {
          r.rest.updateWorldMatrix(true, false);
          const p = new THREE.Vector3().setFromMatrixPosition(r.rest.matrixWorld);
          const d = _d.set(0, 0, 1).transformDirection(r.rest.matrixWorld).clone();
          p.addScaledVector(d, (r.p.dims?.[1] || 0.22) / 2 + 0.03);
          flame = { p, d }; break;
        }
      }
      let first = true;
      for (const ug of m.units.values()) {
        if (!ug.visible || ug.position.y < -1.5) continue;
        // emit from the top of the hull (or the burning part), not from inside it
        const pos = _v.set(0, 0.16, 0).applyQuaternion(ug.quaternion).add(ug.position).clone();
        pos.y = Math.max(pos.y, ug.position.y + 0.12);
        let fpos = pos;
        if (first && typeof fire === 'string' && m.parts.has(fire) && !m.parts.get(fire).severed) { fpos = m.anchor(fire).clone(); fpos.y += 0.1; }
        robots.push({ pos, fpos, smoke, fire: !!fire && first, flame });
        flame = null; first = false;
      }
    }
    return { robots, hazards: arenaVis.hazards };
  }

  function processEvents(t0, t1) {
    const E = rp.events;
    for (let i = eventIndexAfter(rp, t0); i < E.length && E[i].t <= t1; i++) {
      const e = E[i];
      fx.onEvent(e, {
        robotPos: (id) => robotPos(id, e.t),
        hazard: (id) => arenaVis.hazards.find(h => h.h.id === id),
        later: (dt, fn) => pending.push([e.t + dt, fn]),
        shake: (k) => director.addShake(k),
      });
      if (e.type === 'hit' && e.big) { director.addShake(Math.min(1, (e.dmg || 20) / 50)); post.chroma = Math.min(1, post.chroma + 0.6); post.flash = Math.max(post.flash, 0.12); }
      if (e.type === 'sever') { director.addShake(0.7); post.chroma = 1; post.flash = Math.max(post.flash, 0.18); }
      if (e.type === 'flip') director.addShake(0.35);
    }
    for (let i = pending.length - 1; i >= 0; i--) if (pending[i][0] <= t1) { pending[i][1](); pending.splice(i, 1); }
  }

  // multibots (SYBIL): one robot, three pods. Each pod carries a numbered tag so viewers never count five robots.
  const _pt = new THREE.Vector3();
  function podTagsAt() {
    const out = [], W = container.clientWidth, H = container.clientHeight;
    for (const m of models) {
      if (m.units.size < 2) continue;
      const gone = hud.podsOutAt(m.robot.id);
      let k = 0;
      for (const ug of m.units.values()) {
        const u = k++;
        if (!ug.visible || ug.position.y < -1.2) continue;
        _pt.copy(ug.position); _pt.y += 0.42; _pt.project(camera);
        if (_pt.z > 1 || _pt.x < -1.05 || _pt.x > 1.05 || _pt.y < -1.05 || _pt.y > 1.05) continue;
        out.push({ id: m.robot.id, unit: u, x: (_pt.x * 0.5 + 0.5) * W, y: (-_pt.y * 0.5 + 0.5) * H, out: gone.has(u) });
      }
    }
    hud.podTags(out);
  }
  function renderAt(t, dt) {
    if (!rp) return;
    // seek detection: big jumps or backwards reset the transient FX
    if (lastT < 0 || t < lastT - 1e-4 || t - lastT > 0.6) { fx.clear(); pending.length = 0; lastT = t - 1e-4; }
    for (const m of models) m.update(rp, t, dt);
    arenaVis.update(t, dt);
    if (t > lastT) processEvents(lastT, t);
    fx.continuous(dt, fxSources(t));
    fx.update(dt, camera);
    director.tick(dt);
    const shot = director.pose(t);
    if (shot && shot !== lastShot) { lastShot = shot; if (opts.onShot) try { opts.onShot({ type: shot.type, t0: shot.t0, t1: shot.t1, robots: shot.robots || (shot.robot ? [shot.robot] : null), replay: !!replayState }); } catch (e) { console.error(e); } }
    hud?.update(t);
    if (hud?.podTags) podTagsAt();
    lastT = t;
    post.chroma *= Math.exp(-dt * 6); post.flash *= Math.exp(-dt * 14);
    grade.uniforms.uChroma.value = post.chroma; grade.uniforms.uFlash.value = post.flash;
    grade.uniforms.uTime.value = clock;
    renderer.info.reset();
    composer.render(dt);
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = prevNow ? Math.min(0.1, (now - prevNow) / 1000) : 1 / 60; prevNow = now;
    clock += dt;
    if (playing && rp) {
      const prevT = T;
      if (replayState) {
        T = Math.min(replayState.to, T + dt * replayState.rate);
        opts.onTime?.(T);
        if (T >= replayState.to) endReplay(true);
      } else {
        T = Math.min(rp.duration + 4, T + dt * speed); opts.onTime?.(T);
        fireMoments(prevT, T);
        if (T >= rp.duration + 4) { playing = false; opts.onEnd?.(); }
      }
    }
    const j0 = performance.now();
    renderAt(T, dt * (playing ? speed : 1));
    perf.js.push(performance.now() - j0); if (perf.js.length > 600) perf.js.shift();
    // perf: EMA + adaptive resolution
    perf.frames++; perf.ema += (dt - perf.ema) * 0.05; perf.samples.push(dt); if (perf.samples.length > 600) perf.samples.shift();
    if (!opts.fixedResolution && perf.frames > 120 && perf.ema > 1 / 45 && pr > 0.75) { pr = Math.max(0.75, pr - 0.15); renderer.setPixelRatio(pr); composer.setPixelRatio(pr); resize(); perf.frames = 60; }
  }
  function resize() {
    const w = Math.max(2, container.clientWidth), h = Math.max(2, container.clientHeight);
    renderer.setSize(w, h, false); composer.setSize(w, h);
    bloom.resolution.set(w / 2, h / 2);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    grade.uniforms.uRes.value.set(w * pr, h * pr);
  }
  const ro = new ResizeObserver(resize); ro.observe(container); resize();
  raf = requestAnimationFrame(frame);

  function fireMoments(t0, t1) {
    if (!opts.onMoment || t1 <= t0) return;
    while (momentIdx < moments.length && moments[momentIdx].t <= t0) momentIdx++;
    while (momentIdx < moments.length && moments[momentIdx].t <= t1) { try { opts.onMoment(moments[momentIdx]); } catch (e) { console.error(e); } momentIdx++; }
  }
  function syncMomentIdx() { momentIdx = 0; while (momentIdx < moments.length && moments[momentIdx].t <= T) momentIdx++; }
  let replayResolve = null;
  function endReplay(done) {
    const st = replayState; if (!st) return;
    replayState = null; playing = false;
    director.setReplay(null); hud?.setReplay(false);
    if (st.resume != null) { T = st.resume; lastT = -1; syncMomentIdx(); }
    const r = replayResolve; replayResolve = null;
    if (done) opts.onReplayEnd?.(st);
    r?.(done);
  }
  /**
   * Slow-motion replay of [fromT, toT] at `rate` (0.25..1). The director switches to a replay camera framed on the
   * moment inside the window (the biggest one, or o.focus). Resolves true when it finishes, false if cancelled.
   */
  function replay(fromT, toT, rate = 0.35, o = {}) {
    if (!rp) return Promise.resolve(false);
    if (replayState) endReplay(false);
    const from = Math.max(0, fromT), to = Math.min(rp.duration + 4, Math.max(from + 0.2, toT));
    const m = o.moment || moments.filter(x => x.t >= from && x.t <= to).sort((a, b) => b.score - a.score)[0] || null;
    replayState = { from, to, rate: Math.max(0.05, rate), moment: m, resume: o.resume ?? null };
    director.setReplay({ t0: from, t1: to, focus: m?.pos || null, robots: m?.robots || null, t: m?.t ?? (from + to) / 2, angle: o.angle });
    hud?.setReplay(true);
    T = from; lastT = -1; playing = true;
    renderAt(T, 1 / 60);
    return new Promise(res => { replayResolve = res; });
  }

  return {
    load,
    show(t) { if (replayState) endReplay(false); T = t; renderAt(T, 1 / 60); syncMomentIdx(); },
    play(s = 1) { speed = s; playing = true; },
    pause() { playing = false; },
    setSpeed(s) { speed = s; },
    replay,
    cancelReplay() { endReplay(false); },
    /** key moments of the loaded match, sorted by t: { t, kind, score, robots, pos, text } */
    moments() { return moments.slice(); },
    /** the biggest moment + a suggested replay window */
    bigMoment(maxT = Infinity) { const m = moments.filter(x => x.t <= maxT).sort((a, b) => b.score - a.score || a.t - b.t)[0]; return m ? { ...m, from: Math.max(0, m.t - (m.lead ?? 1.6)), to: m.t + (m.tail ?? 1.8) } : null; },
    setHud(v) { hudOn = !!v; hud?.setVisible(hudOn); },
    setCamera(type, extra) { director.force(type, extra); },
    resize,
    get time() { return T; }, get playing() { return playing; }, get replaying() { return !!replayState; }, get match() { return rp; },
    get director() { return director; },
    stats() {
      const s = perf.samples.slice().sort((a, b) => a - b), J = perf.js.slice().sort((a, b) => a - b);
      const avg = s.reduce((a, b) => a + b, 0) / Math.max(1, s.length);
      return { tier, pr, cpuP50ms: J[Math.floor(J.length * 0.5)] || 0, cpuP95ms: J[Math.floor(J.length * 0.95)] || 0, cpuMax: J[J.length - 1] || 0, fps: 1 / avg, over16: s.filter(x => x > 1 / 60 + 0.001).length / Math.max(1, s.length), maxms: (s[s.length - 1] || 0) * 1000, p50ms: (s[Math.floor(s.length * 0.5)] || 0) * 1000, p95ms: (s[Math.floor(s.length * 0.95)] || 0) * 1000, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
    },
    renderer, scene, camera, hud,
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); if (replayState) endReplay(false); clearMatch(); hud?.dispose(); composer.dispose?.(); rt.dispose(); renderer.dispose(); renderer.domElement.remove(); },
  };
}

const M_SCORE = { pit: 6, out: 6, ko: 5, eliminated: 4.5, sever: 3.2, flip: 3.5, fire: 2.5 };
/** deterministic key-moment list from the events (camera / replay / channel hooks) */
export function computeMoments(rp) {
  const out = [], name = (id) => rp.robotById.get(id)?.name || id, ids = new Set(rp.robots.map(r => r.id));
  for (const e of rp.events) {
    let m = null;
    if (e.type === 'hit' && e.big && !e.cut) m = { kind: 'big_hit', score: 2 + (e.dmg || 0) / 30 + (e.energy || 0) / 4000, robots: [e.attacker, e.victim], pos: e.pos, text: `${name(e.attacker)} smashes ${name(e.victim)}` };
    else if (e.type === 'sever') m = { kind: 'sever', score: M_SCORE.sever, robots: [e.robot, e.by], pos: e.pos, text: `${name(e.robot)} loses a part` };
    else if (e.type === 'flip') m = { kind: 'flip', score: M_SCORE.flip + Math.min(2, (e.height || 0)), robots: [e.robot, e.by], pos: e.pos, text: `${name(e.robot)} flipped` };
    else if (e.type === 'pit' || e.type === 'out') m = { kind: e.type, score: M_SCORE[e.type], robots: [e.robot, e.by], pos: e.pos || null, text: `${name(e.robot)} ${e.type === 'pit' ? 'pitted' : 'thrown out'}`, lead: 2.6, tail: 1.6 };
    else if (e.type === 'ko') m = { kind: 'ko', score: M_SCORE.ko, robots: [e.robot, e.by], pos: e.pos || null, text: `${name(e.robot)} counted out`, lead: 1.2, tail: 1.2 };
    else if (e.type === 'fire' && e.on) m = { kind: 'fire', score: M_SCORE.fire, robots: [e.robot], pos: e.pos || null, text: `${name(e.robot)} on fire` };
    if (!m) continue;
    m.robots = m.robots.filter(x => x && ids.has(x));
    out.push({ t: e.t, ...m, score: Math.round(m.score * 100) / 100 });
  }
  return out;
}
