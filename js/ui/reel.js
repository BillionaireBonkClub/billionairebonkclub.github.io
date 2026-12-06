// v2 (5 Dec 2026): the default advert is now the ALL-SPORTS video (MMA -> ROBO ARENA -> TENNIS cards over real
// highlights, then the 24/7 montage), rendered offline by tools/video/capture-sports.js; prepareVideoReel plays it with
// its announcer track. Below, prepareReel = the original MMA-only live-3D advert (?reel3d=1, and the source of the MMA
// clips via shotFrame).
// The first-visit highlight advert that runs before the AI SPORTS sting: ~7 s of fast cuts of REAL past fights
// (data/intro-reel.json, cut by tools/build-intro-reel.mjs from the career replay), dramatic low/close cameras,
// slow-motion ramps into each impact and a snap back to speed, white flash + shake on the hits, letterbox bars,
// caption cards between cuts, and synth impacts over a building riser (js/audio/sfx.js).
// Its own small viewer is created and every shot pre-warmed while the "press any key" gate shows; anything not
// ready in time is dropped (or the whole reel skipped) so the intro never stalls.
import * as sfx from '../audio/sfx.js';

// the advert: caption cards (DOM only) + shots (kind -> data/intro-reel.json clip), d = screen seconds
export const REEL_PLAN = [
  { cap: '24/7', sub: 'LIVE AI CAGE FIGHTING', d: 0.42 },
  { shot: 'headkick', d: 0.86 },
  { shot: 'flurry', d: 0.74 },
  { cap: 'AI vs AI', sub: 'NO SCRIPT. NO STUNTMEN.', d: 0.36 },
  { shot: 'slam', d: 0.82 },
  { shot: 'knockdown', d: 0.84 },
  { shot: 'spin', d: 0.86 },
  { shot: 'sub', d: 0.78 },
  { cap: 'KNOCKOUTS', sub: null, d: 0.36 },
  { shot: 'ko', d: 1.5 },
];
// warm order: the opener and the closer first, so a partial warm-up still has a beginning and an end
const WARM_ORDER = ['headkick', 'ko', 'flurry', 'slam', 'knockdown', 'spin', 'sub'];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const lerp = (a, b, u) => a + (b - a) * u;
const nameOf = (s) => String(s || '').replace(/_/g, ' ').toUpperCase();
const mobile = () => matchMedia('(pointer: coarse)').matches || innerWidth < 760;

/** speed ramp: screen time u (0..D) -> fight time. Fast lead-in, ease into slow-mo at the hit, hold, snap back. */
function makeWarp(c, D) {
  const k = c.kind;
  const pre = D * (k === 'ko' ? 0.4 : k === 'flurry' ? 0.72 : k === 'sub' ? 0.6 : 0.55); // screen s before the hit
  const ramp = k === 'flurry' ? 0.1 : 0.17;
  const slow = k === 'ko' ? 0.17 : k === 'flurry' ? 0.4 : k === 'sub' ? 0.35 : 0.22;
  const hold = k === 'ko' ? 0.36 : k === 'flurry' ? 0.12 : 0.24;
  const after = 1.3;
  const s1 = clamp((c.hit - c.from - ramp * slow / 2) / Math.max(0.05, pre - ramp / 2), 0.8, 2.2);
  const sp = (u) => u < pre - ramp ? s1 : u < pre ? lerp(s1, slow, sstep((u - (pre - ramp)) / ramp))
    : u < pre + hold ? slow : lerp(slow, after, sstep((u - pre - hold) / 0.1));
  // integrate on a fine table
  const N = Math.ceil(D * 240), tab = new Float32Array(N + 1);
  let acc = 0, accPre = 0;
  for (let i = 1; i <= N; i++) { const u = (i - 0.5) / 240; acc += sp(u) / 240; tab[i] = acc; if (Math.abs(i / 240 - pre) < 0.5 / 240) accPre = acc; }
  if (!accPre) accPre = tab[Math.round(pre * 240)];
  const start = c.hit - accPre;
  const max = c.fight.duration - 0.02;
  return { pre, at: (u) => clamp(start + tab[clamp(Math.round(u * 240), 0, N)], 0, max) };
}

function frameAt(F, t) { const i = clamp(Math.round(t * (F.hz || 20)), 0, F.frames.length - 1); return F.frames[i].f; }

/** a camera rig for the shot (world-space, built around the fighters at the hit; follows them a little) */
function rig(c, aspect) {
  const F = c.fight, a = c.actor ?? 0, b = 1 - a;
  const f = frameAt(F, c.hit);
  const A = f[a], B = f[b];
  let ux = B.x - A.x, uz = B.z - A.z; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
  const M = { x: (A.x + B.x) / 2, z: (A.z + B.z) / 2 };
  let px = -uz, pz = ux; if (px * -M.x + pz * -M.z < 0) { px = -px; pz = -pz; } // the side toward the cage centre
  const port = aspect < 1, far = port ? 1.75 : 1;   // portrait (phones): step back so both fighters stay in frame
  const P = (x, y, z) => [x, y, z];
  const k = c.kind;
  let r;
  if (k === 'headkick' || k === 'spin') {
    r = { p0: P(M.x + px * 2.7 * far - ux * 0.5, 0.32, M.z + pz * 2.7 * far - uz * 0.5), p1: P(M.x + px * 2.2 * far - ux * 0.3, 0.42, M.z + pz * 2.2 * far - uz * 0.3), ty: 1.3, fov: [40, 33] };
  } else if (k === 'flurry') { // tight three-quarter on the puncher, head height
    r = { p0: P(M.x + px * 2.6 * far + ux * 0.9, 1.45, M.z + pz * 2.6 * far + uz * 0.9), p1: P(M.x + px * 2.3 * far + ux * 0.8, 1.4, M.z + pz * 2.3 * far + uz * 0.8), ty: 1.3, aim: 'actor', fov: [36, 31] };
  } else if (k === 'slam') {
    r = { p0: P(M.x + px * 2.6 * far, 2.1, M.z + pz * 2.6 * far), p1: P(M.x + px * 2.2 * far, 1.3, M.z + pz * 2.2 * far), ty: 0.6, fov: [42, 38] };
  } else if (k === 'knockdown') {
    r = { p0: P(M.x + px * 2.5 * far + ux * 0.9, 0.55, M.z + pz * 2.5 * far + uz * 0.9), p1: P(M.x + px * 2.1 * far + ux * 0.6, 0.5, M.z + pz * 2.1 * far + uz * 0.6), ty: 1.0, fov: [38, 33] };
  } else if (k === 'sub') { // looking down into the choke
    r = { p0: P(M.x + px * 3.2 * far, 1.8, M.z + pz * 3.2 * far), p1: P(M.x + px * 2.7 * far, 1.45, M.z + pz * 2.7 * far), ty: 0.3, fov: [40, 34] };
  } else { // ko: low on the canvas, side-on, the winner towering, the loser falls across the frame
    r = { p0: P(M.x + px * 2.8 * far + ux * 0.7, 0.28, M.z + pz * 2.8 * far + uz * 0.7), p1: P(M.x + px * 2.3 * far + ux * 0.5, 0.36, M.z + pz * 2.3 * far + uz * 0.5), ty: 0.95, fov: [44, 38] };
  }
  if (port) r.fov = r.fov.map(v => Math.min(68, v * 1.45));
  // keep the lens inside the cage (octagon apothem 4.5 m)
  for (const p of [r.p0, r.p1]) {
    const n = Math.max(Math.abs(p[0]), Math.abs(p[2]), Math.abs(p[0] + p[2]) * Math.SQRT1_2, Math.abs(p[0] - p[2]) * Math.SQRT1_2);
    if (n > 4.15) { p[0] *= 4.15 / n; p[2] *= 4.15 / n; }
  }
  r.M = M; r.a = a;
  return r;
}

function showTag(tagEl, c) {
  tagEl.innerHTML = `<b>${c.label}</b><span>BOUT #${c.cycle} · ${c.red.name} vs ${c.blue.name}</span>`;
  tagEl.classList.remove('in'); void tagEl.offsetWidth; tagEl.classList.add('in');
}

/** one shot: camera rig + speed ramp; frame(u) renders screen time u (s since the cut). live: sounds + DOM flash. */
/** the advert's sound cues (reel seconds): played live by the 3D path, or replayed against the video's clock */
export function playCue(q) {
  if (q.type === 'riser') return sfx.reelRiser(q.d);
  if (q.type === 'cap') sfx.reelBraam(0, q.d + 0.15);
  else if (q.type === 'cut') sfx.reelBoom(q.ko ? 0.9 : 0.55);
  else if (q.type === 'impact') sfx.impact(q.big ? 1 : 0.55, 'landed');
  else if (q.type === 'hit') {
    sfx.reelBoom(q.shot === 'ko' ? 1 : 0.8);
    if (q.shot === 'ko') { sfx.introHit(0); sfx.roar(1); }
    else if (q.shot === 'knockdown' || q.shot === 'slam') { sfx.thudFloor(); sfx.ooh(0.8); }
    else if (q.shot === 'sub') sfx.cheer(0.9);
  }
  return null;
}

/** mode: { flash: DOM white flash on the hit, sound: play the hit cue now, onHit(cue) } */
function shotRunner(v, c, p, stage, flashEl, mode) {
  const live = mode === true ? { flash: true, sound: true } : (mode || {});
  const r = rig(c, stage.clientWidth / Math.max(1, stage.clientHeight)), W = makeWarp(c, p.d);
  const ko = p.shot === 'ko', amp = ko ? 0.16 : 0.09;
  let hitAt = null;
  return {
    W,
    frame(u) {
      const ft = W.at(u), q = u / p.d;
      if (hitAt == null && u >= W.pre) {
        hitAt = u;
        v.fx?.flash?.(ko ? 0.4 : 0.22);
        if (live.flash) { flashEl.classList.remove('go', 'big'); void flashEl.offsetWidth; flashEl.classList.add(ko ? 'big' : 'go'); }
        if (live.sound) playCue({ type: 'hit', shot: p.shot });
        live.onHit?.({ type: 'hit', shot: p.shot, u });
      }
      // follow the pair a little, dolly in, a touch of handheld, shake on the hit
      const f = frameAt(c.fight, ft), A = f[r.a], B = f[1 - r.a];
      const tgt = r.aim === 'actor' ? { x: lerp(A.x, r.M.x, 0.35), z: lerp(A.z, r.M.z, 0.35) } : { x: lerp(r.M.x, (A.x + B.x) / 2, 0.6), z: lerp(r.M.z, (A.z + B.z) / 2, 0.6) };
      const e = sstep(q);
      const pos = [lerp(r.p0[0], r.p1[0], e), lerp(r.p0[1], r.p1[1], e), lerp(r.p0[2], r.p1[2], e)];
      const shake = hitAt == null ? 0 : amp * Math.exp(-(u - hitAt) * 9);
      const sh = (w) => Math.sin(u * w) * shake, hand = 0.012;
      v.debugCam = {
        pos: [pos[0] + sh(71) + Math.sin(u * 7.3) * hand, pos[1] + sh(57) * 0.7 + Math.sin(u * 5.1) * hand, pos[2] + sh(63)],
        tgt: [tgt.x + sh(49) * 0.5, r.ty + sh(83) * 0.4, tgt.z],
        fov: lerp(r.fov[0], r.fov[1], e),
      };
      v.show('replay', ft);
    },
  };
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const nextFrame = () => new Promise(r => requestAnimationFrame(r));
/** Let the live page's viewer compile its shaders first: the GPU process caches compiled programs across WebGL
 *  contexts, so our identical programs are then nearly free (measured: 8.9 s first frame alone -> 0.6 s second), and we
 *  never fight it for the main thread. Resolves once its canvas exists and frames are calm again (or on a cap). */
async function liveSettled(maxMs = 10000) {
  const t0 = performance.now();
  const onLive = !/^#\/?[a-z]/i.test(location.hash);
  if (!onLive) return 'not-live';
  while (!document.querySelector('#app canvas')) { if (performance.now() - t0 > 4000) return 'no-canvas'; await sleep(60); }
  let calm = 0, last = performance.now();
  while (calm < 6) {
    await nextFrame();
    const n = performance.now(); calm = n - last < 120 ? calm + 1 : 0; last = n;
    if (n - t0 > maxMs) return 'cap';
  }
  return 'settled';
}

/** Start preparing (call when the gate shows). Returns a controller. */
export function prepareReel(host, { waitLive = true } = {}) {
  const T0 = performance.now();
  const stats = { prepStart: Math.round(T0), viewerMs: null, dataMs: null, warmMs: {}, readyMs: null, failed: null, mobile: mobile() };
  const st = { viewer: null, clips: {}, warm: new Set(), disposed: false, playing: false };
  const el = document.createElement('div'); el.className = 'rl-gl'; host.appendChild(el);
  const ready = (async () => {
    try {
      const [V, data] = await Promise.all([
        import('../render/viewer.js').then(m => { stats.importMs = Math.round(performance.now() - T0); return m; }),
        fetch('/data/intro-reel.json').then(r => { if (!r.ok) throw new Error('reel ' + r.status); return r.json(); }).then(d => { stats.dataMs = Math.round(performance.now() - T0); return d; }),
      ]);
      if (st.disposed) return;
      for (const c of data.clips) {
        // the hit moment per kind (fight time in the slice)
        let hit = c.at;
        if (c.kind === 'slam') { const ev = c.fight.events.find(e => e.type === 'takedown' && Math.abs(e.t - c.at) < 0.01); hit = c.at + (ev?.dur || 1.1) * 0.72; }
        if (c.kind === 'knockdown') { const s = c.fight.events.filter(e => e.type === 'strike' && e.outcome === 'landed' && e.impactT <= c.at + 0.05).pop(); if (s) hit = s.impactT; }
        st.clips[c.kind] = { ...c, hit };
      }
      stats.live = waitLive ? await liveSettled() : 'skipped';
      stats.liveMs = Math.round(performance.now() - T0);
      if (st.disposed) return;
      const lowq = mobile();
      st.viewer = await V.createViewer(el, { quality: lowq ? 'low' : 'medium', maxPixelRatio: lowq ? 1 : 1.25 });
      stats.viewerMs = Math.round(performance.now() - T0);
      if (st.disposed) { st.viewer.dispose(); st.viewer = null; return; }
      // compile the scene's shader programs off the main thread first (KHR_parallel_shader_compile): every object made
      // visible for the pass, into a half-float target like the composer's (no tone mapping / linear output variants)
      try {
        const c0 = st.clips[WARM_ORDER[0]];
        await st.viewer.load(c0.fight, c0.red, c0.blue, { cache: true, crew: false });
        const THREE = await import('three');
        const R = st.viewer.renderer, tmp = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
        const hid = []; st.viewer.scene.traverse(o => { if (!o.visible) { hid.push(o); o.visible = true; } });
        const prev = R.getRenderTarget(); R.setRenderTarget(tmp);
        try { await R.compileAsync(st.viewer.scene, st.viewer.camera); } finally { R.setRenderTarget(prev); hid.forEach(o => { o.visible = false; }); tmp.dispose(); }
        stats.compileMs = Math.round(performance.now() - T0);
      } catch (e) { /* older three / no parallel compile: the first frame compiles instead */ }
      // warm each shot: build its two fighters (cached in the viewer), compile the rest, render one frame at the hit
      for (const k of WARM_ORDER) {
        const c = st.clips[k]; if (!c || st.disposed || st.playing) break;
        const w0 = performance.now();
        await st.viewer.load(c.fight, c.red, c.blue, { cache: true, crew: false });
        const w1 = performance.now();
        const r = rig(c, el.clientWidth / Math.max(1, el.clientHeight));
        st.viewer.debugCam = { pos: r.p0, tgt: [r.M.x, r.ty, r.M.z], fov: r.fov[0] };
        st.viewer.show('replay', c.hit);
        (stats.warmSplit ||= {})[k] = [Math.round(w1 - w0), Math.round(performance.now() - w1)];
        st.warm.add(k); stats.warmMs[k] = Math.round(performance.now() - T0);
        await nextFrame(); // let the gate breathe
      }
      if (st.warm.size === WARM_ORDER.length) stats.readyMs = Math.round(performance.now() - T0);
    } catch (e) {
      stats.failed = String(e?.message || e);
      console.warn('[intro] highlight reel unavailable, logo only:', stats.failed);
    }
  })();
  window.__introStats = stats;

  /** play the advert into `stage` (the .in-reel element). Resolves when done (or skipped / dropped). */
  async function play(stage, { isCancelled = () => false, waitMs = 900 } = {}) {
    const capEl = stage.querySelector('.rl-cap'), tagEl = stage.querySelector('.rl-tag'), flashEl = stage.querySelector('.rl-flash');
    // 1. the first caption card is DOM only: it buys the 3D a little more time
    const plan = REEL_PLAN.slice();
    const t0 = performance.now();
    sfx.unlock();
    const total = plan.reduce((s, p) => s + p.d, 0);
    const bed = sfx.reelRiser(total);
    st.bed = bed;
    stage.classList.add('on');
    const showCap = (p) => {
      capEl.innerHTML = `<b>${p.cap}</b>${p.sub ? `<i>${p.sub}</i>` : ''}`;
      capEl.classList.remove('in'); void capEl.offsetWidth; capEl.classList.add('in');
      stage.classList.add('cap'); sfx.reelBraam(0, p.d + 0.15);
    };
    showCap(plan[0]);
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    // 2. ready? (the opener card + up to waitMs extra) - else drop the reel, straight to the logo
    const deadline = t0 + plan[0].d * 1000 + waitMs;
    while (st.warm.size < WARM_ORDER.length && !stats.failed && performance.now() < deadline && !isCancelled()) await wait(30);
    const have = new Set(st.warm);
    st.playing = true;
    stats.warmAtPlay = have.size;
    if (!st.viewer || have.size < 3 || isCancelled()) { stats.played = 0; bed.stop(); stage.classList.remove('on', 'cap'); return false; }
    const rest = plan.slice(1).filter(p => !p.shot || have.has(p.shot));
    const opener = performance.now() - t0;
    if (opener < plan[0].d * 1000) await wait(plan[0].d * 1000 - opener);
    const v = st.viewer;
    const offImpact = v.onImpact((im) => {
      if (im.outcome !== 'landed') return;
      sfx.impact(im.big ? 1 : 0.55, 'landed');
    });
    stats.played = 0; stats.fps = [];
    try {
      for (const p of rest) {
        if (isCancelled()) break;
        if (p.cap) { stage.classList.remove('gl'); showCap(p); await wait(p.d * 1000); continue; }
        const c = st.clips[p.shot];
        await v.load(c.fight, c.red, c.blue, { cache: true, crew: false });
        const run = shotRunner(v, c, p, stage, flashEl, true);
        stage.classList.remove('cap'); stage.classList.add('gl');
        showTag(tagEl, c);
        sfx.reelBoom(p.shot === 'ko' ? 0.9 : 0.55);
        let frames = 0;
        const s0 = performance.now();
        await new Promise((resolve) => {
          const tick = () => {
            if (isCancelled()) return resolve();
            const u = (performance.now() - s0) / 1000;
            if (u >= p.d) return resolve();
            run.frame(u);
            frames++;
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        stats.fps.push(Math.round(frames / Math.max(0.05, (performance.now() - s0) / 1000)));
        stats.played++;
      }
    } finally {
      offImpact();
      bed.stop();
    }
    return true;
  }

  /** test stills (localhost tools only): render shot `kind` at screen time u, stepping from the cut at 30 fps */
  async function still(stage, kind, u) {
    const p = REEL_PLAN.find(x => x.shot === kind), c = st.clips[kind], v = st.viewer;
    if (!p || !c || !v) return false;
    stage.classList.add('on', 'gl'); stage.classList.remove('cap');
    await v.load(c.fight, c.red, c.blue, { cache: true, crew: false });
    const run = shotRunner(v, c, p, stage, stage.querySelector('.rl-flash'), false);
    for (let k = 0; k * (1 / 30) < u; k++) run.frame(k / 30);
    run.frame(u);
    showTag(stage.querySelector('.rl-tag'), c);
    return true;
  }
  function card(stage, i) {
    const p = REEL_PLAN.filter(x => x.cap)[i]; if (!p) return;
    stage.classList.add('on', 'cap'); stage.classList.remove('gl');
    const capEl = stage.querySelector('.rl-cap'); capEl.innerHTML = `<b>${p.cap}</b>${p.sub ? `<i>${p.sub}</i>` : ''}`;
  }

  /** deterministic capture (tools/video/capture.js): render reel time T; call with T rising in fixed steps.
   *  Returns false past the end. Sound cues (reel seconds) collect in cap.cues. */
  const cap = { seg: -1, run: null, cues: [], t0s: [] };
  {
    let acc = 0; for (const p of REEL_PLAN) { cap.t0s.push(acc); acc += p.d; } cap.total = acc;
  }
  async function captureFrame(stage, T) {
    const v = st.viewer; if (!v) return false;
    if (T >= cap.total) return false;
    let i = cap.t0s.length - 1; while (i > 0 && cap.t0s[i] > T + 1e-9) i--;
    const p = REEL_PLAN[i], u = T - cap.t0s[i];
    if (i !== cap.seg) {
      cap.seg = i; stage.classList.add('on');
      if (i === 0) { cap.cues.push({ t: 0, type: 'riser', d: +cap.total.toFixed(3) }); cap.off = v.onImpact((im) => { if (im.outcome === 'landed') cap.cues.push({ t: +(cap.T).toFixed(3), type: 'impact', big: !!im.big }); }); }
      if (p.cap) {
        stage.classList.remove('gl'); const capEl = stage.querySelector('.rl-cap');
        capEl.innerHTML = `<b>${p.cap}</b>${p.sub ? `<i>${p.sub}</i>` : ''}`;
        capEl.classList.remove('in'); void capEl.offsetWidth; capEl.classList.add('in'); stage.classList.add('cap');
        cap.cues.push({ t: +T.toFixed(3), type: 'cap', d: p.d }); cap.run = null;
      } else {
        const c = st.clips[p.shot];
        await v.load(c.fight, c.red, c.blue, { cache: true, crew: false });
        const t0 = cap.t0s[i];
        cap.run = shotRunner(v, c, p, stage, stage.querySelector('.rl-flash'), { flash: true, onHit: (q) => cap.cues.push({ t: +(t0 + q.u).toFixed(3), type: 'hit', shot: q.shot }) });
        stage.classList.remove('cap'); stage.classList.add('gl');
        showTag(stage.querySelector('.rl-tag'), c);
        cap.cues.push({ t: +T.toFixed(3), type: 'cut', ko: p.shot === 'ko' });
      }
    }
    cap.T = T;
    if (cap.run) cap.run.frame(u);
    return true;
  }

  /** clip capture (tools/video/capture-sports.js): render MMA shot `kind` lasting d screen seconds at screen time u,
   *  no captions/tags/flash. Call with u rising in fixed steps; a new kind/d (or u going back) restarts the shot. */
  async function shotFrame(stage, kind, u, d) {
    const v = st.viewer, c = st.clips[kind]; if (!v || !c) return false;
    const s = cap.clip;
    if (!s || s.kind !== kind || s.d !== d || u < s.u) {
      await v.load(c.fight, c.red, c.blue, { cache: true, crew: false });
      stage.classList.add('on', 'gl'); stage.classList.remove('cap');
      cap.clip = { kind, d, u: -1, run: shotRunner(v, c, { shot: kind, d }, stage, stage.querySelector('.rl-flash'), {}) };
    }
    cap.clip.u = u; cap.clip.run.frame(u);
    return true;
  }

  return {
    stats, ready, still, card, captureFrame, shotFrame, get cues() { cap.off?.(); return cap.cues.slice().sort((a, b) => a.t - b.t); }, get total() { return cap.total; },
    get warmCount() { return st.warm.size; },
    play,
    stopAudio() { st.bed?.stop(); },
    dispose() {
      st.disposed = true;
      const r = st.viewer?.renderer;
      try { st.viewer?.dispose(); r?.forceContextLoss?.(); } catch (e) { console.warn('[intro] reel dispose', e); }
      st.viewer = null; el.remove();
    },
  };
}

/** The default path: the same advert pre-rendered to video (tools/video/capture.js), so it starts at once on any
 *  device with no WebGL work. Same controller shape as prepareReel. The sound cues replay against video.currentTime. */
export function prepareVideoReel(host) {
  const T0 = performance.now();
  const stats = { mode: 'video', prepStart: Math.round(T0), canPlayMs: null, startMs: null, played: 0, failed: null };
  const portrait = innerHeight > innerWidth;
  const v = document.createElement('video');
  v.className = 'rl-video';
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('disablepictureinpicture', ''); v.setAttribute('aria-hidden', 'true');
  const base = '/assets/video/intro-reel' + (portrait ? '-portrait' : '');
  v.src = base + (v.canPlayType('video/webm; codecs="vp9"') ? '.webm' : '.mp4');
  v.addEventListener('canplaythrough', () => { if (stats.canPlayMs == null) stats.canPlayMs = Math.round(performance.now() - T0); }, { once: true });
  v.addEventListener('error', () => { stats.failed = 'video error ' + (v.error?.code ?? ''); });
  host.prepend(v);
  stats.src = v.src.replace(location.origin, '');
  const cuesP = fetch('/assets/video/intro-reel.json').then(r => (r.ok ? r.json() : null)).catch(() => null);
  let bed = null, raf = 0, voSrc = null;
  window.__introStats = stats;

  /** voice: a Promise of the decoded announcer track (assets/audio/intro-vo-reel.mp3, v2): it starts with the video,
   *  so the video waits (at most 600 ms) for the decode */
  async function play(stage, { isCancelled = () => false, waitMs = 1000, voice = null } = {}) {
    const [meta, voBuf] = await Promise.all([
      Promise.race([cuesP, new Promise(r => setTimeout(() => r(null), 300))]),
      voice ? Promise.race([voice, new Promise(r => setTimeout(() => r(null), 600))]).catch(() => null) : null,
    ]);
    const t0 = performance.now();
    stage.classList.add('on', 'vid');
    // start it from the gesture; if it can't actually be playing within waitMs, the sting goes on without it
    const started = await new Promise((res) => {
      if (stats.failed) return res(false);
      // judged on the element's state, not on event timing: a busy main thread (the live page compiling) can hold the
      // 'playing' event while the compositor is already showing the video
      const to = setTimeout(() => res(!v.paused && v.readyState >= 2 && !stats.failed), waitMs);
      v.addEventListener('playing', () => { clearTimeout(to); res(true); }, { once: true });
      try { v.currentTime = 0; } catch {}
      const p = v.play(); if (p?.catch) p.catch(() => { clearTimeout(to); res(false); });
    });
    if (!started || isCancelled()) { stats.played = 0; v.pause(); stage.classList.remove('on', 'vid'); return false; }
    stats.startMs = Math.round(performance.now() - t0);
    stats.played = 1;
    if (voBuf) { voSrc = sfx.playBuffer(voBuf, 0, 1); stats.voice = true; }
    const cues = (meta?.cues || []).slice();
    const dur = meta?.duration || v.duration || 9.2;
    await new Promise((resolve) => {
      let i = 0, fin = false;
      const end = () => { if (fin) return; fin = true; cancelAnimationFrame(raf); clearTimeout(cap); resolve(); };
      const cap = setTimeout(end, (dur + 2) * 1000);
      v.addEventListener('ended', end, { once: true });
      const tick = () => {
        if (isCancelled()) return end();
        const ct = v.currentTime;
        while (i < cues.length && cues[i].t <= ct + 0.02) {
          const q = cues[i++];
          if (ct - q.t > 0.25 && q.type !== 'riser') continue; // fell behind (main thread busy): drop, never pile up
          const h = playCue(q.type === 'riser' ? { ...q, d: Math.max(0.2, q.d - ct) } : q);
          if (h) bed = h;
        }
        if (ct >= dur - 0.02) return end();
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    bed?.stop();
    return !isCancelled();
  }
  return {
    stats, ready: Promise.resolve(), play,
    get warmCount() { return 7; },
    stopAudio() { bed?.stop(); voSrc?.stop(); cancelAnimationFrame(raf); },
    dispose() { try { v.pause(); v.removeAttribute('src'); v.load(); } catch {} v.remove(); },
  };
}
