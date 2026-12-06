// AI SPORTS TENNIS viewer (TENNIS-RENDER): createTennisViewer(container, opts). API: docs/tennis-render-api.md.
// Replays a deterministic tennis MatchData: night-session stadium, robot athletes with rackets, ball physics from
// the shot data, broadcast director, optional scoreboard. Never simulates; every frame is a pure function of time.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { buildStadium, STADIUM } from './court.js';
import { createAthlete } from './rig.js';
import { tennisPose, STROKES, RITUAL, TOSS } from './strokes.js';
import { prepareMatch, playerAt, ballAt, scoreAt, pointLabel, boomAt } from './match.js';
import { createSceneSet, createCoach, createMic } from './scenes.js';
import { createBallKids } from './extras.js';
import { createBallFX } from './ball.js';
import { createDirector } from './director.js';
import { createTennisHUD } from './hud.js';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.42 }, uGrain: { value: 0.03 }, uRes: { value: new THREE.Vector2(1, 1) }, uReplay: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uVignette, uGrain, uReplay; uniform vec2 uRes; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv; vec2 d = uv - 0.5;
      vec3 c = texture2D(tDiffuse, uv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      // night broadcast grade: cool shadows, clean warm highlights
      c += vec3(-0.006, 0.0, 0.014) * (1.0 - smoothstep(0.0, 0.4, l));
      c *= mix(vec3(1.0), vec3(1.03, 1.0, 0.96), smoothstep(0.45, 1.0, l));
      c = mix(c, vec3(l) * vec3(0.95, 1.0, 1.08), uReplay * 0.25);
      float v = smoothstep(0.95, 0.3, length(d * vec2(1.0, 0.85)));
      c *= mix(1.0 - uVignette, 1.0, v);
      c += (hash(floor(uv * uRes) + fract(uTime * 7.31) * 113.0) - 0.5) * uGrain;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

function detectTier() {
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const small = Math.min(screen.width || 1920, screen.height || 1080) < 700;
  return coarse || small ? 'low' : 'high';
}

const ROSTER_MAP = new Map();
const addAll = (list) => { if (!list) return; const arr = Array.isArray(list) ? list : Object.values(list); for (const p of arr) if (p && p.id != null) ROSTER_MAP.set(p.id, p); };
async function loadRoster() { try { const m = await import('../roster.js'); addAll(m.ROSTER || m.roster || m.PLAYERS || m.default); } catch (e) { /* roster not there yet */ } }
async function resolveRoster(opts, md) {
  addAll(md.info); addAll(md.playerInfo); addAll(opts.players);
  if (md.players.some(id => !ROSTER_MAP.has(id))) await loadRoster();
  return md.players.map((id, k) => normInfo(ROSTER_MAP.get(id) || { id, name: String(id) }, k));
}
/** one roster entry (or id) -> the render's player info (name, kit colours, hand, backhand, build, head) */
async function infoFor(x, k = 0) {
  if (x == null) return normInfo({ id: 'player', name: 'Player' }, k);
  if (typeof x === 'object') { if (x.id != null && !x.colours && !x.colors && !x.kit && !ROSTER_MAP.has(x.id)) await loadRoster(); return normInfo(x.colours || x.colors || x.kit ? x : { ...(ROSTER_MAP.get(x.id) || {}), ...x }, k); }
  if (!ROSTER_MAP.has(x)) await loadRoster();
  return normInfo(ROSTER_MAP.get(x) || { id: x, name: String(x) }, k);
}
function normInfo(r, k) {
  const id = r.id;
  {
    const col = r.colours || r.colors || r.kit || {};
    return {
      id, name: r.name || String(id), short: r.short || (r.name || String(id)).split(' ').slice(-1)[0],
      colours: { primary: col.primary || (k ? '#d01d5a' : '#1d4fd0'), secondary: col.secondary || '#e9edf2', accent: col.accent || (k ? '#ffd23a' : '#38f2ff') },
      hand: r.hand || r.handed || 'R', backhand: r.backhand === 'one' ? 1 : r.backhand === 'two' ? 2 : (r.backhand ?? r.bh ?? 2),
      build: r.build || r.look?.build || (r.height ? (r.height < 1.86 ? 'light' : r.height > 2.0 ? 'heavy' : 'medium') : undefined),
      head: r.head || r.look?.head || HEADS[hashStr(String(id)) % HEADS.length], finish: r.finish || r.look?.finish, number: r.number, style: r.style,
    };
  }
}

const HEADS = ['visor', 'dome', 'mono', 'crest', 'halo', 'tri', 'twin', 'bucket'];
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const ACT_PRI = { shake: 9, win: 8, sit: 7, towel: 6, celebrate: 5, ritual: 4, receive: 3, rally: 2, walk: 1 };

export async function createTennisViewer(container, opts = {}) {
  const tier = opts.quality || detectTier();
  const Q = { tier, pr: Math.min(window.devicePixelRatio || 1, tier === 'low' ? 1 : 1.6), msaa: tier === 'low' ? 0 : 4 };
  if (opts.maxPixelRatio) Q.pr = Math.min(Q.pr, opts.maxPixelRatio);
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.setPixelRatio(Q.pr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = tier === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;
  renderer.domElement.style.display = 'block'; renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 400);
  camera.position.set(0, 10, -28); camera.lookAt(0, 0, 0);
  let pr = Q.pr;
  const w0 = Math.max(2, container.clientWidth), h0 = Math.max(2, container.clientHeight);
  const rt = new THREE.WebGLRenderTarget(w0 * pr, h0 * pr, { type: THREE.HalfFloatType, samples: Q.msaa });
  const composer = new EffectComposer(renderer, rt);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(w0 / 2, h0 / 2), tier === 'low' ? 0.45 : 0.55, 0.6, 1.2);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader); composer.addPass(grade);

  const stadium = buildStadium(scene, renderer, Q);
  const ballFX = createBallFX(scene, Q);
  // the chair umpire: the MMA referee robot, seated, head following the ball
  const ump = createAthlete({ id: 'ump', colours: { primary: '#2b2e33', secondary: '#15161a', accent: '#dfe8ee' }, head: 'visor', finish: 'matte' }, { role: 'referee' });
  ump.setRacketVisible(false);
  ump.group.position.set(6.4 + 0.95 + 0.12, 1.86, 0); ump.group.rotation.y = -Math.PI / 2;
  scene.add(ump.group);
  const hud = opts.hud === false ? null : createTennisHUD(container);
  const kids = createBallKids(scene);
  const scenes = createSceneSet(scene);
  const boomOn = opts.boom !== false;
  let crowdOverride = null;

  let rp = null, aths = [], director = null, info = [];
  let T = 0, playing = false, speed = 1, raf = 0, clock = 0, prevNow = 0, hudOn = opts.hud !== false;
  let moments = [], momentIdx = 0, replayState = null, replayResolve = null, lastShot = null, lastPointEvt = { k: -1, phase: '' };
  const perf = { frames: 0, ema: 1 / 60, samples: [], js: [] };

  // compile against the composer's render target: programs are keyed by the output colour space, and every frame
  // renders into the half-float target (compiling for the canvas would warm the wrong variants)
  // compile `host` (or an actor group against `target`'s lights, no reparenting) for the composer's render target
  async function compileFor(host, cam, target = null) {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(composer.readBuffer);
    let p;
    try { p = renderer.compileAsync(host, cam, target); } catch (e) { renderer.compile(host, cam, target); }
    renderer.setRenderTarget(prev);
    try { await p; } catch (e) { /* compiled synchronously */ }
  }
  function clearMatch() { for (const a of aths) { scene.remove(a.group); a.dispose(); } aths = []; }

  // FK measurements: where the racket head is at contact for every stroke, where the ball leaves the hand on the toss
  function measure(a) {
    a.group.position.set(0, 0, 0); a.group.rotation.set(0, 0, 0); a.group.updateMatrixWorld(true);
    const v = new THREE.Vector3(), offsets = {};
    for (const name of STROKES) {
      const over = name === 'serve' || name === 'smash';
      const dys = over ? [-0.1, 0, 0.25, 0.5] : [-0.75, -0.5, -0.25, 0, 0.25, 0.5];
      offsets[name] = dys.map(dy => {
        a.applyPose(tennisPose({ t: 0, act: 'rally', stroke: { name, u: 0, dy }, strokeW: 1, bh2: a.backhand2, lefty: a.lefty, S: a.S }));
        a.racketHead(v); return [dy, [v.x, v.y, v.z]];
      });
    }
    a.applyPose(tennisPose({ t: 0, act: 'rally', stroke: { name: 'serve', u: TOSS.release }, strokeW: 1, bh2: a.backhand2, lefty: a.lefty, S: a.S }));
    a.ballHand(v); const release = [v.x, v.y, v.z];
    a.applyPose(tennisPose({ t: 0, act: 'ritual', ritualBallY: RITUAL.hand[1], bh2: a.backhand2, lefty: a.lefty, S: a.S }));
    a.ballHand(v); const ritualHand = [v.x, v.y, v.z];
    return { offsets, release, ritualHand };
  }

  async function load(md) {
    clearMatch();
    if (!md || !Array.isArray(md.players) || md.players.length < 2) throw new Error('tennis viewer: MatchData needs players[2]');
    info = await resolveRoster(opts, md);
    const players = [];
    for (let q = 0; q < 2; q++) {
      const a = createAthlete(info[q]);
      scene.add(a.group); aths.push(a);
      const m = measure(a);
      players.push({ id: info[q].id, info: info[q], lefty: a.lefty, bh2: a.backhand2, S: a.S, ...m });
    }
    rp = prepareMatch(md, players);
    director = createDirector(camera, rp, { ballPos: (t) => ballAt(rp, t).pos, playerPos: (q, t) => playerAt(rp, q, t, {}) });
    moments = rp.moments; momentIdx = 0; replayState = null; lastShot = null; lastPointEvt = { k: -1, phase: '' };
    hud?.load(rp); hud?.setReplay(false);
    computePins();
    T = 0;
    await compileFor(scene, camera);
    renderAt(0, 1 / 60); renderAt(0, 1 / 60);
    // warm the backstage / tunnel / interview sets in the background once per viewer (opts.prewarm: false = manual)
    if (opts.prewarm !== false && !autoWarm) autoWarm = setTimeout(() => { prewarm().catch(() => {}); }, 2500);
    return rp;
  }

  // ---------------------------------------------------------------- per-frame posing
  const _st = {}, _w = new THREE.Vector3();
  function actAt(q, t) {
    let best = null, bp = -1;
    for (const a of rp.plans[q].acts) { if (a.t0 > t) break; if (t <= a.t1 && (ACT_PRI[a.act] || 0) > bp) { best = a; bp = ACT_PRI[a.act] || 0; } }
    return best;
  }
  function strokeAt(q, t) {
    const S = rp.plans[q].strokes;
    // nearest stroke window: prep compressed if the previous stroke was recent; ends where the next one starts
    let lo = 0, hi = S.length - 1, i = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (S[m].t <= t) { i = m; lo = m + 1; } else hi = m - 1; }
    const cand = [S[i + 1], S[i]];
    for (const s of cand) {
      if (!s) continue;
      const k = S.indexOf(s), prev = S[k - 1], next = S[k + 1];
      const start = Math.max(s.t + s.b0, prev ? prev.t + 0.28 : -1e9);
      const end = next ? Math.min(s.t + s.b1, Math.max(next.t + next.b0, s.t + 0.3)) : s.t + s.b1;
      if (t >= start && t <= end) {
        let u = t - s.t;
        if (u < 0 && start > s.t + s.b0) u = s.b0 * ((s.t - t) / Math.max(0.05, s.t - start));   // compressed prep
        const w = Math.min(1, (t - start) / 0.18, s.stroke === 'serve' ? 1 : 1) * Math.min(1, (end - t) / 0.15 + (next ? 0 : 1));
        return { name: s.stroke, u, dy: s.dy, w: Math.max(0, Math.min(1, w)), ath: s.ath, pin: s.pin };
      }
    }
    return null;
  }
  const _split = { u: 0, amp: 1 }, _dive = { u: 0, side: 1 };
  function splitAt(q, t) { for (const x of rp.plans[q].splits) { if (x.t > t + 0.3) break; if (x.t > t - 0.3) { _split.u = t - x.t; _split.amp = x.amp; return _split; } } return null; }
  function diveAt(q, t) { for (const x of rp.plans[q].dives) { if (x.t > t + 0.1) break; if (t - x.t < 1.7) { _dive.u = t - x.t; _dive.side = x.side; return _dive; } } return null; }
  const _root = {};
  function posePlayers(t, ballPos, only = -1) {
    for (let q = 0; q < aths.length; q++) {
      if (only >= 0 && q !== only) continue;
      const a = aths[q];
      const r = playerAt(rp, q, t, _root);
      a.group.position.set(r.x, 0, r.z); a.group.rotation.y = r.yaw;
      const sk0 = strokeAt(q, t);
      if (sk0 && sk0.pin) { const e = Math.exp(-((sk0.u / 0.32) ** 2)) * sk0.w; a.group.position.x += sk0.pin[0] * e; a.group.position.y += sk0.pin[1] * e; a.group.position.z += sk0.pin[2] * e; }
      const act = actAt(q, t);
      const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
      const lx = r.vx * c - r.vz * s, lz = r.vx * s + r.vz * c;
      _st.t = t + q * 1.7; _st.act = act ? act.act : 'idle'; _st.actU = act ? t - act.t0 : 0;
      if (_st.act === 'walk') _st.act = r.speed > 0.15 ? 'walk' : (act && t > act.t1 - 0.01 ? 'rally' : 'idle');
      _st.move = { lx, lz, speed: r.speed, dist: r.dist };
      const sk = sk0;
      _st.stroke = sk ? { name: sk.name, u: sk.u, dy: sk.dy, ath: sk.ath } : null; _st.strokeW = sk ? sk.w : 0;
      _st.dive = diveAt(q, t);
      _st.split = _st.act === 'rally' && !_st.dive ? splitAt(q, t) : null;
      _st.bh2 = a.backhand2; _st.lefty = a.lefty; _st.S = a.S;
      _st.ritualBallY = undefined;
      if (_st.act === 'ritual' && ballPos) _st.ritualBallY = ballPos[1] / a.S;
      // head: follow the ball in play, else look ahead
      if (ballPos && (_st.act === 'rally' || _st.act === 'receive' || _st.act === 'ritual')) {
        const dx = ballPos[0] - r.x, dz = ballPos[2] - r.z;
        _st.look = { w: 0.85, p: [(dx * c - dz * s) / a.S, ballPos[1] / a.S, (dx * s + dz * c) / a.S] };
      } else _st.look = null;
      a.setRacketVisible(_st.act !== 'sit' && _st.act !== 'shake');
      a.applyPose(tennisPose(_st));
    }
    // umpire: seated, head on the ball
    let lk = null;
    if (ballPos) { const dx = ballPos[0] - ump.group.position.x, dz = ballPos[2] - ump.group.position.z, uy = ump.group.rotation.y, c = Math.cos(uy), s = Math.sin(uy);
      lk = { w: 0.9, p: [(dx * c - dz * s) / ump.S, (ballPos[1] - ump.group.position.y) / ump.S, (dx * s + dz * c) / ump.S] }; }
    const up = tennisPose({ t: t * 0.3, act: 'sit', look: lk, S: ump.S });
    umpReact(up, t);
    ump.applyPose(up);
  }
  // lunges / slides / dives move the body under the racket; where that leaves the hand short of its IK target the
  // racket would miss the ball, so each such stroke gets a small root correction (measured once at its contact)
  function computePins() {
    const v = new THREE.Vector3();
    for (let q = 0; q < aths.length; q++) for (const s of rp.plans[q].strokes) {
      s.pin = null;
      if (!s.ath || !(s.ath.kind === 'lunge' || s.ath.kind === 'slide' || s.ath.kind === 'dive' || s.ath.kind === 'block')) continue;
      const C = rp.points[s.k]?.strokes?.[s.j]?.C; if (!C) continue;
      // back the athletic body shape off until the hand can reach (a vertical miss can't be fixed by sliding the root)
      const w0 = s.ath.w;
      let ex = 0, ey = 0, ez = 0;
      for (const f of [1, 0.75, 0.5, 0.3, 0]) {
        s.ath.w = w0 * f;
        posePlayers(s.t, null, q); aths[q].racketHead(v);
        ex = C[0] - v.x; ey = C[1] - v.y; ez = C[2] - v.z;
        if (Math.abs(ey) <= 0.04 && Math.hypot(ex, ez) < 0.35) break;
      }
      if (Math.hypot(ex, ey, ez) > 0.004) s.pin = [ex, Math.max(-0.04, Math.min(0.04, ey)), ez];
    }
  }

  let hudReplay = false;
  function renderAt(t, dt) {
    if (!rp) return;
    // a boom instant replay owns the dead time after the point: the scene shows rally time te, the clock stays t
    const bw = !replayState && boomOn ? boomAt(rp, t) : null;
    const te = bw ? bw.src0 + (t - bw.t0) * bw.rate : t;
    const b0 = ballAt(rp, te).pos;
    posePlayers(te, b0);
    const rep = !!replayState || !!bw;
    ballFX.update(rp, te, camera, (q, out) => aths[q].ballHand(out), rep);
    if (kids.update(rp, te)) { const bb = ballAt(rp, te); if (bb.seg && (bb.seg.type === 'still' || bb.seg.type === 'roll')) ballFX.ball.visible = false; }
    // net wobble on net cords / balls into the net
    for (const n of rp.netTouches) if (te >= n.t && te - n.t < 2) { stadium.netHit(n.t, n.x, 1); }
    // crowd: excitement around big points and long rallies
    const pa = pointIndex(t);
    let ex = 0;
    const P = pa.k >= 0 ? rp.points[pa.k] : null;
    if (P && P.strokes?.length) {
      const after = t - P.t1;
      if (after > -0.3 && after < 4) ex = Math.min(1, (P.big ? 1 : P.end === 'winner' || P.end === 'ace' ? 0.6 : 0.3)) * (1 - Math.max(0, after - 2) / 2);
    }
    const prevP = pa.k > 0 ? rp.points[pa.k - 1] : null;
    if (prevP && t - prevP.t1 < 4 && t - prevP.t1 > -0.3) ex = Math.max(ex, (prevP.big ? 1 : prevP.end === 'winner' || prevP.end === 'ace' ? 0.6 : 0.3) * (1 - Math.max(0, t - prevP.t1 - 2) / 2));
    if (t > rp.duration - 12) ex = Math.max(ex, 0.9);
    const cr = crowdAt(t, pa, P, prevP);
    ex = Math.max(ex, cr.ex);
    if (crowdOverride) { if (crowdOverride.excite != null) ex = crowdOverride.excite; cr.stand = crowdOverride.stand ?? cr.stand; cr.wave = crowdOverride.wave ?? cr.wave; cr.hush = crowdOverride.hush ?? cr.hush; if (crowdOverride.wave) cr.wavePh = clock * 1.1; }
    stadium.update(t, dt, ex * (1 - cr.hush), cr);
    // score
    const sc = scoreAt(rp, t);
    const names = info.map(p => p.name), colors = info.map(p => p.colours.primary);
    const pl = sc.done ? null : pointLabel(sc);
    stadium.setScreen({ names, colors, server: sc.server, setCols: sc.setCols, pts: pl || ['', ''] });
    if (hud && hudOn) hud.update(sc, names, colors);
    // camera (boom window: the replay camera over the rally time)
    let shot;
    if (bw) { director.setReplay(bw.shot || (bw.shot = { cam: bw.cam, player: bw.player, t0: bw.src0, t1: bw.src1, boom: true, C: bw.C })); shot = director.pose(te); director.setReplay(replayState ? replayState.shot : null); }
    else shot = director.pose(t);
    if (hud && rep !== hudReplay) { hudReplay = rep; hud.setReplay(rep); }
    // never let a ball kid fill the lens (net cam / low cams pass right by them)
    for (const kd of kids.kids) kd.g.visible = kd.g.position.distanceToSquared(camera.position) > 4.4;
    if (shot && (shot !== lastShot)) { lastShot = shot; if (opts.onShot) try { opts.onShot({ type: shot.type, t0: shot.t0, t1: shot.t1, replay: rep }); } catch (e) { console.error(e); } }
    grade.uniforms.uTime.value = clock; grade.uniforms.uReplay.value = rep ? 1 : 0;
    renderer.info.reset();
    composer.render(dt);
  }

  // umpire: leans in on big points, calls 'out' with the right arm (pure function of time)
  function umpReact(up, t) {
    const pa = pointIndex(t), P = pa.k >= 0 ? rp.points[pa.k] : null;
    if (P && (P.srcBig || P.tags?.includes('big_point')) && pa.phase === 'rally') { up.pr = [up.pr[0] + 0.14, up.pr[1], up.pr[2]]; up.sp = [up.sp[0] + 0.1, up.sp[1], up.sp[2]]; }
    let call = 0;
    for (let i = rp.bounces.length - 1; i >= 0; i--) { const b = rp.bounces[i]; if (b.t > t) continue; if (t - b.t > 1.6) break; if (b.out) { const u = t - b.t; call = Math.min(1, u / 0.18) * (1 - Math.max(0, (u - 1.1) / 0.5)); break; } }
    if (call > 0.01) { const a = up.RH; up.RH = [a[0] + (-0.62 - a[0]) * call, a[1] + (1.42 - a[1]) * call, a[2] + (0.08 - a[2]) * call]; up.RHn = [0, 0, 1]; }
  }
  // crowd: stand + arms on booms / big points, a hush before big serves, an ovation at the end, a Mexican wave in long breaks
  function crowdAt(t, pa, P, prevP) {
    const o = { ex: 0, stand: 0, wave: 0, hush: 0, wavePh: 0 };
    const after = (Q) => { if (!Q || !Q.strokes?.length) return; const u = t - Q.t1; if (u < -0.2 || u > 4.5) return;
      const k = Math.min(1, (u + 0.2) / 0.4) * (1 - Math.max(0, (u - 3) / 1.5));
      const boom = Q.tags?.includes('boom'), big = Q.big || Q.srcBig;
      if (boom || big) { o.stand = Math.max(o.stand, (boom ? 0.9 : 0.65) * k); o.ex = Math.max(o.ex, k); }
      else if (Q.tags?.includes('long_rally') || Q.tags?.includes('passing') || Q.tags?.includes('diving')) { o.stand = Math.max(o.stand, 0.35 * k); o.ex = Math.max(o.ex, 0.8 * k); } };
    after(P); after(prevP);
    // hush: from the server's ritual on a big point until the serve is struck
    if (P && P.strokes?.length && (P.srcBig || P.tags?.includes('big_point'))) { const s0 = P.strokes[0], a = s0.t - 4; if (t > a && t < s0.t + 0.1) o.hush = Math.min(1, (t - a) / 1.2); }
    if (t > rp.duration - 10) { o.stand = Math.max(o.stand, 1); o.ex = 1; }
    // Mexican wave: during long breaks (changeovers / set breaks) every other one, ~7 s
    if (pa.phase === 'between' && P && prevP && P.strokes?.length) {
      const gap = P.strokes[0].t - prevP.t1;
      if (gap > 14 && (pa.k % 2 === 0)) { const w0 = prevP.t1 + 3, u = t - w0; if (u > 0 && u < 8) { o.wave = Math.min(1, u / 0.8) * Math.min(1, (8 - u) / 0.8); o.wavePh = u * 1.15 - 1.5; } }
    }
    return o;
  }

  function pointIndex(t) {
    const pts = rp.points;
    let lo = 0, hi = pts.length - 1, k = pts.length;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (t < pts[m].t1) { k = m; hi = m - 1; } else lo = m + 1; }
    if (k >= pts.length) return { k: -1, phase: 'post' };
    const P = pts[k];
    const ph = t >= P.t0 ? 'rally' : k === 0 ? 'pre' : 'between';
    return { k, phase: ph };
  }

  function firePointEvents(t0, t1) {
    if (!opts.onPoint || t1 <= t0) return;
    for (const P of rp.points) {
      if (P.t0 > t0 && P.t0 <= t1) try { opts.onPoint({ type: 'start', i: P.i, point: P, t: P.t0 }); } catch (e) { console.error(e); }
      if (P.t1 > t0 && P.t1 <= t1) try { opts.onPoint({ type: 'end', i: P.i, point: P, t: P.t1 }); } catch (e) { console.error(e); }
    }
  }
  function fireMoments(t0, t1) {
    if (!opts.onMoment || t1 <= t0) return;
    while (momentIdx < moments.length && moments[momentIdx].t <= t0) momentIdx++;
    while (momentIdx < moments.length && moments[momentIdx].t <= t1) { try { opts.onMoment(moments[momentIdx]); } catch (e) { console.error(e); } momentIdx++; }
  }
  function fireBooms(t0, t1) {
    if (!opts.onBoom || t1 <= t0 || !boomOn) return;
    for (const b of rp.booms) if (b.t0 > t0 && b.t0 <= t1) try { opts.onBoom({ i: b.i, k: b.k, t0: b.t0, t1: b.t1, src0: b.src0, src1: b.src1, rate: b.rate, kind: b.kind }); } catch (e) { console.error(e); }
  }
  function syncMomentIdx() { momentIdx = 0; while (momentIdx < moments.length && moments[momentIdx].t <= T) momentIdx++; }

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
        T = Math.min(rp.duration, T + dt * speed); opts.onTime?.(T);
        fireMoments(prevT, T); firePointEvents(prevT, T); fireBooms(prevT, T);
        if (T >= rp.duration) { playing = false; opts.onEnd?.(); }
      }
    }
    const j0 = performance.now();
    if (sceneName !== 'court' && cur) renderScene(dt); else renderAt(T, dt);
    perf.js.push(performance.now() - j0); if (perf.js.length > 600) perf.js.shift();
    perf.frames++; perf.ema += (dt - perf.ema) * 0.05; perf.samples.push(dt); if (perf.samples.length > 600) perf.samples.shift();
    if (!opts.fixedResolution && !warmBusy && perf.frames > 120 && perf.ema > 1 / 45 && pr > 0.75) { pr = Math.max(0.75, pr - 0.15); renderer.setPixelRatio(pr); composer.setPixelRatio(pr); resize(); perf.frames = 60; }
  }
  function resize() {
    const w = Math.max(2, container.clientWidth), h = Math.max(2, container.clientHeight);
    renderer.setSize(w, h, false); composer.setSize(w, h);
    bloom.resolution.set(w / 2, h / 2);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    for (const sc of scenes.built()) { sc.camera.aspect = w / h; sc.camera.updateProjectionMatrix(); }
    grade.uniforms.uRes.value.set(w * pr, h * pr);
  }
  const ro = new ResizeObserver(resize); ro.observe(container); resize();
  raf = requestAnimationFrame(frame);

  function endReplay(done) {
    const st = replayState; if (!st) return;
    replayState = null; playing = false;
    director.setReplay(null); hud?.setReplay(false);
    if (st.resume != null) { T = st.resume; syncMomentIdx(); }
    const r = replayResolve; replayResolve = null;
    if (done) opts.onReplayEnd?.(st);
    r?.(done);
  }
  const REPLAY_CAMS = ['side', 'behind', 'low', 'high'];
  function replay(fromT, toT, rate = 0.4, o = {}) {
    if (!rp) return Promise.resolve(false);
    if (replayState) endReplay(false);
    const from = Math.max(0, fromT), to = Math.min(rp.duration, Math.max(from + 0.2, toT));
    const m = o.moment || moments.filter(x => x.t >= from - 0.5 && x.t <= to + 3).sort((a, b) => b.score - a.score)[0] || null;
    const k = m ? m.k : pointIndex((from + to) / 2).k;
    const P = rp.points[k];
    const lastHitter = P?.strokes?.length ? P.strokes[P.strokes.length - 1].pi : 0;
    const cam = o.cam || REPLAY_CAMS[((k >= 0 ? k : 0) * 7 + 3) % REPLAY_CAMS.length];
    replayState = { from, to, rate: Math.max(0.05, rate), moment: m, resume: o.resume ?? null };
    replayState.shot = { cam, player: lastHitter, t0: from, t1: to };
    director.setReplay(replayState.shot);
    hud?.setReplay(true);
    T = from; playing = true;
    renderAt(T, 1 / 60);
    return new Promise(res => { replayResolve = res; });
  }
  // ---------------------------------------------------------------- scenes (backstage / tunnel / interview / presser)
  let sceneName = 'court', cur = null, sceneT = 0, actors = null, sceneSeq = 0;
  const cue = { shot: null, talk: null };
  const athCache = new Map(), coachCache = new Map();
  let interviewer = null, mic = null;
  async function sceneAth(info) {
    let a = athCache.get(info.id);
    if (!a) { a = createAthlete(info); athCache.set(info.id, a); }
    return a;
  }
  function coachLook(c, info) {
    const col = c?.colours || c?.look || {};
    const look = c?.look || {};
    return { id: c?.id, name: c?.name, primary: col.primary || '#3a4250', secondary: col.secondary || info?.colours.secondary || '#e9edf2', accent: col.accent || info?.colours.accent || '#38f2ff', body: look.body, head: look.head, extras: look.extras || [] };
  }
  function coachObj(c, info) {
    const key = (c?.id || 'coach-' + info.id) + '|' + JSON.stringify(coachLook(c, info));
    let o = coachCache.get(key); if (!o) { o = createCoach(coachLook(c, info)); coachCache.set(key, o); }
    return o;
  }
  function interviewerObj(o) {
    if (!interviewer) {
      const col = o?.colours || {};
      interviewer = createAthlete({ id: 'interviewer', name: o?.name || 'Interviewer', colours: { primary: col.primary || '#1c1f27', secondary: col.secondary || '#cfd5dc', accent: col.accent || '#f2b705' }, head: 'halo', build: 'light', finish: 'matte', hand: 'R', backhand: 2 });
      interviewer.setRacketVisible(false);
      mic = createMic();
    }
    return interviewer;
  }
  function exitScene() {
    if (cur) { cur.exit(actors); }
    cur = null; actors = null;
    for (const a of aths) a.group.visible = true; ump.group.visible = true; kids.setVisible(true); ballFX.ball.visible = true;
  }
  async function setScene(name, o = {}) {
    const seq = ++sceneSeq;
    if (!name || name === 'court') {
      exitScene(); sceneName = 'court'; hud?.setVisible(hudOn);
      opts.onScene?.('court'); return 'court';
    }
    const key = name === 'interview' && o.setting === 'presser' ? 'presser' : name;
    if (!scenes.has(key)) throw new Error('tennis viewer: unknown scene ' + name);
    if (warming) { try { await warming; } catch (e) { /* ignore */ } if (seq !== sceneSeq) return sceneName; }
    const sc = scenes.get(key);
    const info = await infoFor(o.player, 0);
    const opp = o.opponent != null ? await infoFor(o.opponent, 1) : null;
    const A = { info, oppInfo: opp, opp: null, coach: null, coachInfo: null, interviewer: null, mic: null };
    A.player = await sceneAth(info);
    if (key === 'tunnel' && opp && opp.id !== info.id) { A.opp = await sceneAth(opp); A.opp.group.visible = true; }
    if (key === 'backstage' || (key === 'tunnel' && o.coach)) {
      let c = o.coach || null;
      // a coach given by id / without its look: take the body / head / extras from TSIM's coach table
      if (c?.id && !c.look) { try { const C = await import('../coaches.js'); const full = C.getCoach?.(c.id); if (full) c = { ...full, ...c, look: full.look, colours: c.colours || full.colours }; } catch (e) { /* table not there */ } }
      else if (!c) { try { const C = await import('../coaches.js'); c = C.coachFor?.(info.id) || null; } catch (e) { /* none */ } }
      A.coachInfo = c; A.coach = coachObj(c, info);
    }
    if (key === 'interview' || key === 'presser') { A.interviewer = interviewerObj(o.interviewer); A.mic = mic; }
    if (seq !== sceneSeq) return sceneName;                  // superseded by a later call
    // compile the new set with its actors BEFORE cutting to it (no first-frame hitch); prewarm() makes this ~instant
    if (!sc.warm || A.player.warmIn !== sc) {
      // actors are compiled in place against the set's lights (a live scene may still be showing them)
      const host = key === 'interview' ? scene : sc.scene;
      await compileFor(host, sc.camera);
      for (const x of [A.player, A.opp, A.coach, A.interviewer, A.mic]) if (x) await compileFor(x.group, sc.camera, host);
      sc.warm = true; A.player.warmIn = sc;
      if (seq !== sceneSeq) return sceneName;
    }
    exitScene();
    cur = sc; actors = A; sceneName = name; sceneT = +o.t || 0;
    cue.shot = o.shot || null; cue.talk = o.talk || null;
    A.player.group.visible = true;
    sc.enter(o, A);
    if (key === 'interview') { for (const a of aths) a.group.visible = false; kids.setVisible(false); ballFX.setHidden(true); }
    sc.camera.aspect = camera.aspect; sc.camera.updateProjectionMatrix();
    hud?.setVisible(false);
    renderScene(1 / 60); renderScene(1 / 60);
    opts.onScene?.(name);
    return name;
  }
  function renderScene(dt) {
    sceneT += dt;
    cur.update(sceneT, dt, cue, actors);
    if (cur.name === 'interview') {
      const cr = crowdOverride ? { stand: crowdOverride.stand ?? 0.3, wave: crowdOverride.wave ?? 0, hush: crowdOverride.hush ?? 0, wavePh: clock * 1.1 } : { stand: Math.max(0, 0.5 - sceneT * 0.05), wave: 0, hush: 0, wavePh: 0 };
      const ex = crowdOverride?.excite ?? Math.max(0.25, 0.9 - sceneT * 0.06);
      stadium.update(clock, dt, ex, cr);
      // the umpire's chair is empty after the match
      ump.group.visible = false;
    }
    renderPass.scene = cur.scene; renderPass.camera = cur.camera;
    grade.uniforms.uTime.value = clock; grade.uniforms.uReplay.value = 0;
    renderer.info.reset();
    composer.render(dt);
    renderPass.scene = scene; renderPass.camera = camera;
  }
  // build the sets and compile every shader variant they need (each set has its own lights, so the robots need
  // their own program variants there too): stand-in athlete + coach + interviewer + mic in each set
  let standIn = null, autoWarm = 0, warming = null, warmBusy = 0;   // warmBusy: adaptive resolution ignores warm-up frames
  const warmRT = new THREE.WebGLRenderTarget(64, 36, { type: THREE.HalfFloatType });
  const warmCam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 400);
  function prewarm(names) { if (!names && warming) return warming; const p = prewarmNow(names); if (!names) warming = p; return p; }
  async function prewarmNow(names) {
    warmBusy++;
    try { return await prewarmSets(names); } finally { warmBusy--; perf.frames = Math.min(perf.frames, 60); }
  }
  async function prewarmSets(names = ['backstage', 'tunnel', 'interview', 'presser']) {
    if (!standIn) standIn = createAthlete({ id: '__standin', colours: { primary: '#888', secondary: '#ccc', accent: '#0ff' } });
    const c = createCoach({ extras: ['scarf', 'vest', 'glasses', 'stopwatch', 'wool hat'] });
    interviewerObj();
    for (const n of names) {
      if (!scenes.has(n)) continue;
      const sc = scenes.get(n);
      if (sc.warm) continue;
      if (cur === sc) { sc.warm = true; continue; }          // live right now: setScene already compiled it
      const host = n === 'interview' ? scene : sc.scene;
      warmCam.position.set(0, 1.6, 3); warmCam.lookAt(0, 1, 0);   // own camera: the sets' cameras stay untouched
      await compileFor(host, warmCam);
      // actors compiled in place against the set's lights: never reparent the shared interviewer / mic (a live
      // scene may be using them); the private stand-in + coach go in for the offscreen draw below
      for (const x of [standIn, c, interviewer, mic]) await compileFor(x.group, warmCam, host);
      const tmp = new THREE.Group(); tmp.add(standIn.group, c.group); host.add(tmp);
      // one tiny offscreen draw per set (the driver finishes its lazy per-draw work now, not at the cut)
      await new Promise(r => requestAnimationFrame(r));
      const prev = renderer.getRenderTarget(); renderer.setRenderTarget(warmRT); renderer.render(host, warmCam); renderer.setRenderTarget(prev);
      for (const x of [...tmp.children]) tmp.remove(x); tmp.removeFromParent();
      sc.warm = true;
    }
    c.dispose();
    return true;
  }

  const pointWindow = (i) => { const P = rp.points.find(p => p.i === i) || rp.points[i]; if (!P?.strokes?.length) return null; return { from: P.strokes[0].t - 1.4, to: Math.min(P.ballEnd, P.strokes[P.strokes.length - 1].t + 1.9) }; };

  return {
    load,
    show(t) { if (replayState) endReplay(false); T = t; renderAt(T, 1 / 60); syncMomentIdx(); },
    play(s = 1) { speed = s; playing = true; },
    pause() { playing = false; },
    setSpeed(s) { speed = s; },
    replay,
    replayPoint(i, rate = 0.5, o = {}) { const w = rp && pointWindow(i); return w ? replay(w.from, w.to, rate, o) : Promise.resolve(false); },
    cancelReplay() { endReplay(false); },
    moments() { return moments.slice(); },
    bigMoment(maxT = Infinity) { const m = moments.filter(x => x.t <= maxT).sort((a, b) => b.score - a.score || a.t - b.t)[0]; return m ? { ...m } : null; },
    highlights(n = 5, maxT = Infinity) { return moments.filter(x => x.t <= maxT).sort((a, b) => b.score - a.score || a.t - b.t).slice(0, n).sort((a, b) => a.t - b.t).map(m => ({ ...m })); },
    pointAt(t) { if (!rp) return { i: -1, phase: 'pre', point: null, k: -1 }; const p = pointIndex(t); return { i: p.k >= 0 ? rp.points[p.k].i : -1, phase: p.phase, point: p.k >= 0 ? rp.points[p.k] : null, k: p.k }; },
    pointWindow,
    /** test hook: racket-head vs ball distance (m) at every contact (or the first n) */
    _contactCheck(n = Infinity) {
      const out = [], v = new THREE.Vector3();
      for (const h of rp.hits.slice(0, n)) { this.show(h.t); aths[h.pi].racketHead(v); const b = ballAt(rp, h.t).pos; out.push({ t: h.t, stroke: h.stroke, d: b ? Math.hypot(v.x - b[0], v.y - b[1], v.z - b[2]) : -1 }); }
      return out;
    },
    setHud(v) { hudOn = !!v; if (sceneName === 'court') hud?.setVisible(hudOn); },
    setScene, prewarm,
    sceneCue(c = {}) { if ('shot' in c) cue.shot = c.shot || null; if ('talk' in c) cue.talk = c.talk || null; },
    setSceneTime(t) { sceneT = +t || 0; },
    get sceneName() { return sceneName; },
    tags(i) { const P = rp && (rp.points.find(p => p.i === i) || rp.points[i]); return P ? (P.tags || []).slice() : []; },
    booms() { return rp ? rp.booms.map(b => ({ i: b.i, k: b.k, t0: b.t0, t1: b.t1, src0: b.src0, src1: b.src1, rate: b.rate, kind: b.kind })) : []; },
    setCrowd(o) { crowdOverride = o ? { ...o } : null; },
    setCamera(type, extra) { director?.force(type, extra); },
    resize,
    get time() { return T; }, get playing() { return playing; }, get replaying() { return !!replayState; }, get match() { return rp; },
    get director() { return director; },
    stats() {
      const s = perf.samples.slice().sort((a, b) => a - b), J = perf.js.slice().sort((a, b) => a - b);
      const avg = s.reduce((a, b) => a + b, 0) / Math.max(1, s.length);
      return { tier, pr, fps: 1 / avg, p50ms: (s[Math.floor(s.length * 0.5)] || 0) * 1000, p95ms: (s[Math.floor(s.length * 0.95)] || 0) * 1000, cpuP50ms: J[Math.floor(J.length * 0.5)] || 0, cpuP95ms: J[Math.floor(J.length * 0.95)] || 0, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
    },
    renderer, scene, camera, hud,
    dispose() { clearTimeout(autoWarm); cancelAnimationFrame(raf); ro.disconnect(); if (replayState) endReplay(false); exitScene(); clearMatch(); standIn?.dispose(); warmRT.dispose(); for (const a of athCache.values()) a.dispose(); for (const c of coachCache.values()) c.dispose(); interviewer?.dispose(); mic?.dispose(); scenes.dispose(); kids.dispose(); ump.dispose(); ballFX.dispose(); stadium.dispose(); hud?.dispose(); composer.dispose?.(); rt.dispose(); renderer.dispose(); renderer.domElement.remove(); },
  };
}
