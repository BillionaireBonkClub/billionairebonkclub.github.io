// All sound is synthesised with WebAudio (no files): crowd bed, roars, oohs, metallic robot
// impacts, the bell, the walkout music bed and the intro sting. One master gain with a persisted mute.
const MK = 'ais.mute';
let ctx = null, master, comp, verb, verbIn, crowd = null, music = null, noiseBuf = null;
let muted = localStorage.getItem(MK) === '1';
let excitement = 0, exTarget = 0.15;
const listeners = new Set();

export function isMuted() { return muted; }
export function setMuted(m, persist = true) {
  muted = !!m; if (persist) localStorage.setItem(MK, muted ? '1' : '0');
  if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.05);
  listeners.forEach(f => f(muted));
}
export function onMute(f) { listeners.add(f); }
export function ready() { return !!ctx && ctx.state === 'running'; }
export function context() { return ctx; }

/** Must be called from a user gesture. */
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9;
    comp.connect(master); master.connect(ctx.destination);
    // reverb
    verb = ctx.createConvolver(); verb.buffer = impulse(2.6, 2.4);
    verbIn = ctx.createGain(); verbIn.gain.value = 0.5; verbIn.connect(verb); verb.connect(comp);
    noiseBuf = makeNoise(4);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function makeNoise(secs) {
  const b = ctx.createBuffer(2, ctx.sampleRate * secs, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let last = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = w * 0.55 + last * 3.2; } }
  return b;
}
function impulse(secs, decay) {
  const len = ctx.sampleRate * secs, b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
  return b;
}
function noiseSrc(loop = true) { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = loop; s.loopStart = Math.random(); return s; }
function env(g, t, a, peak, d, end = 0.0001) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(end, t + a + d); }
const ok = () => !!ctx && ctx.state !== 'closed';

/* ------------------------------ crowd ------------------------------ */
export function startCrowd() {
  if (!ok() || crowd) return;
  const out = ctx.createGain(); out.gain.value = 0; out.connect(comp);
  const layers = [[260, 0.9, 0.07], [620, 1.4, 0.11], [1500, 1.8, 0.05], [3200, 2.2, 0.02]].map(([f, q, rate], i) => {
    const s = noiseSrc(); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
    const g = ctx.createGain(); g.gain.value = [0.5, 0.42, 0.22, 0.08][i];
    const lfo = ctx.createOscillator(); lfo.frequency.value = rate + Math.random() * 0.05; const lg = ctx.createGain(); lg.gain.value = g.gain.value * 0.4; lfo.connect(lg); lg.connect(g.gain); lfo.start();
    s.connect(bp); bp.connect(g); g.connect(out); s.start(ctx.currentTime, Math.random() * 3);
    return { s, bp, g, lfo, f };
  });
  // murmur: chorus of quiet low "voices"
  crowd = { out, layers };
  out.gain.setTargetAtTime(0.16, ctx.currentTime, 1.5);
  tickCrowd();
}
function tickCrowd() {
  if (!crowd) return;
  excitement += (exTarget - excitement) * 0.08;
  exTarget += (0.15 - exTarget) * 0.02;
  const t = ctx.currentTime;
  crowd.out.gain.setTargetAtTime(0.12 + excitement * 0.42, t, 0.25);
  crowd.layers.forEach((l, i) => l.bp.frequency.setTargetAtTime(l.f * (1 + excitement * 0.45), t, 0.3));
  setTimeout(tickCrowd, 100);
}
export function stopCrowd() { if (!crowd) return; const c = crowd; crowd = null; c.out.gain.setTargetAtTime(0, ctx.currentTime, 0.4); setTimeout(() => c.layers.forEach(l => { try { l.s.stop(); l.lfo.stop(); } catch {} }), 2000); }
/** 0..1 — a nudge; the bed relaxes back to calm on its own. */
export function excite(x) { exTarget = Math.min(1, Math.max(exTarget, x)); }

export function roar(strength = 1) {
  if (!ok()) return; excite(0.6 + strength * 0.4);
  const t = ctx.currentTime, s = noiseSrc(false); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.7;
  bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(1300, t + 0.5); bp.frequency.exponentialRampToValueAtTime(700, t + 3.5);
  const g = ctx.createGain(); env(g, t, 0.25, 0.55 * strength, 3.4);
  s.connect(bp); bp.connect(g); g.connect(comp); g.connect(verbIn); s.start(t); s.stop(t + 4);
  voices(t, 14, 0.5 * strength, 3.2, [700, 1200], 'ah');
}
export function ooh(strength = 0.7) { if (!ok()) return; excite(0.45); voices(ctx.currentTime, 16, 0.32 * strength, 1.5, [420, 800], 'oo'); }
export function cheer(strength = 0.6) { if (!ok()) return; excite(0.5 + strength * 0.3); voices(ctx.currentTime, 12, 0.22 * strength, 2.4, [700, 1150], 'ah'); }
// formant-ish crowd voices: detuned saws through two band-passes
function voices(t, n, gain, dur, [f1, f2], vowel) {
  const out = ctx.createGain(); env(out, t, 0.18, gain, dur);
  const b1 = ctx.createBiquadFilter(); b1.type = 'bandpass'; b1.Q.value = 5; b1.frequency.setValueAtTime(f1, t);
  const b2 = ctx.createBiquadFilter(); b2.type = 'bandpass'; b2.Q.value = 6; b2.frequency.setValueAtTime(f2, t);
  if (vowel === 'oo') { b1.frequency.exponentialRampToValueAtTime(f1 * 0.72, t + dur); b2.frequency.exponentialRampToValueAtTime(f2 * 0.8, t + dur); }
  b1.connect(out); b2.connect(out); out.connect(comp); out.connect(verbIn);
  for (let i = 0; i < n; i++) {
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    const base = 110 + Math.random() * 170; o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * (vowel === 'oo' ? 0.82 : 1.08), t + dur * 0.6);
    const g = ctx.createGain(); g.gain.value = 0.05;
    const v = ctx.createOscillator(); v.frequency.value = 4 + Math.random() * 3; const vg = ctx.createGain(); vg.gain.value = base * 0.02; v.connect(vg); vg.connect(o.frequency);
    o.connect(g); g.connect(b1); g.connect(b2);
    const st = t + Math.random() * 0.15; o.start(st); v.start(st); o.stop(t + dur + 0.3); v.stop(t + dur + 0.3);
  }
}

/* ------------------------------ impacts ------------------------------ */
/** power 0..1; kind 'landed' | 'blocked' | ... */
export function impact(power = 0.5, kind = 'landed') {
  if (!ok()) return;
  const t = ctx.currentTime + 0.005, blocked = kind !== 'landed';
  // thud
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(blocked ? 140 : 110 + power * 30, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
  const g = ctx.createGain(); env(g, t, 0.004, (blocked ? 0.35 : 0.55) * (0.5 + power * 0.8), 0.22);
  o.connect(g); g.connect(comp); o.start(t); o.stop(t + 0.3);
  // body noise
  const n = noiseSrc(false); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = blocked ? 2400 : 1500 + power * 1500;
  const ng = ctx.createGain(); env(ng, t, 0.002, 0.35 * (0.4 + power), 0.09);
  n.connect(lp); lp.connect(ng); ng.connect(comp); n.start(t, Math.random() * 3); n.stop(t + 0.15);
  // metallic clank: inharmonic partials
  const base = (blocked ? 620 : 380) * (0.9 + Math.random() * 0.25);
  const cg = ctx.createGain(); env(cg, t, 0.002, (blocked ? 0.16 : 0.09) * (0.5 + power), blocked ? 0.35 : 0.5);
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300;
  cg.connect(hp); hp.connect(comp); hp.connect(verbIn);
  [1, 2.32, 3.91, 5.73, 8.1].forEach((r, i) => { const p = ctx.createOscillator(); p.type = i ? 'sine' : 'triangle'; p.frequency.value = base * r; const pg = ctx.createGain(); pg.gain.value = 1 / (i + 1.3); p.connect(pg); pg.connect(cg); p.start(t); p.stop(t + 0.6); });
  if (!blocked && power > 0.55) excite(0.25 + power * 0.4);
}
export function whiff() {
  if (!ok()) return; const t = ctx.currentTime, n = noiseSrc(false), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2;
  bp.frequency.setValueAtTime(600, t); bp.frequency.exponentialRampToValueAtTime(2400, t + 0.12);
  const g = ctx.createGain(); env(g, t, 0.03, 0.08, 0.12); n.connect(bp); bp.connect(g); g.connect(comp); n.start(t, Math.random() * 3); n.stop(t + 0.2);
}
export function thudFloor() {
  if (!ok()) return; const t = ctx.currentTime; const o = ctx.createOscillator(); o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.4);
  const g = ctx.createGain(); env(g, t, 0.005, 0.8, 0.5); o.connect(g); g.connect(comp); o.start(t); o.stop(t + 0.6); impact(0.9, 'blocked');
}

/* ------------------------------ bell ------------------------------ */
export function bell(times = 3) {
  if (!ok()) return;
  for (let k = 0; k < times; k++) {
    const t = ctx.currentTime + k * 0.42;
    const out = ctx.createGain(); env(out, t, 0.002, 0.32, 2.4); out.connect(comp); out.connect(verbIn);
    // FM metallic tone + inharmonic partials
    const car = ctx.createOscillator(); car.frequency.value = 1046; const mod = ctx.createOscillator(); mod.frequency.value = 1046 * 1.4; const mg = ctx.createGain();
    mg.gain.setValueAtTime(1400, t); mg.gain.exponentialRampToValueAtTime(40, t + 1.5); mod.connect(mg); mg.connect(car.frequency); car.connect(out);
    [[523, .5], [1318, .35], [2093, .2], [2794, .12], [3520, .08]].forEach(([f, a]) => { const o = ctx.createOscillator(); o.frequency.value = f * (1 + (Math.random() - .5) * 0.004); const g = ctx.createGain(); g.gain.value = a; o.connect(g); g.connect(out); o.start(t); o.stop(t + 2.6); });
    car.start(t); mod.start(t); car.stop(t + 2.6); mod.stop(t + 2.6);
    // strike click
    const n = noiseSrc(false), hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000; const ng = ctx.createGain(); env(ng, t, 0.001, 0.25, 0.04);
    n.connect(hp); hp.connect(ng); ng.connect(comp); n.start(t, Math.random()); n.stop(t + 0.06);
  }
  excite(0.5);
}

/* ------------------------------ walkout music ------------------------------ */
export function startMusic(intensity = 1) {
  if (!ok() || music) return;
  const out = ctx.createGain(); out.gain.value = 0.0001; out.connect(comp);
  out.gain.exponentialRampToValueAtTime(0.42 * intensity, ctx.currentTime + 1.2);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 6; lp.connect(out);
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11; const lg = ctx.createGain(); lg.gain.value = 600; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
  const bpm = 128, step = 60 / bpm / 4; let next = ctx.currentTime + 0.05, i = 0;
  const roots = [41.2, 41.2, 49.0, 36.7]; // E1 E1 G1 D1 — a minor-key pump
  const pat = [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1];
  const sched = () => {
    while (next < ctx.currentTime + 0.2) {
      const bar = Math.floor(i / 16) % 4, s = i % 16, root = roots[bar];
      if (s % 4 === 0) kick(next, out);
      if (s % 4 === 2) hat(next, out, 0.09);
      if (s % 2 === 1) hat(next, out, 0.03);
      if (s === 4 || s === 12) clap(next, out);
      if (pat[s]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = root * (s === 14 ? 2 : 1) * 2; const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = root * 2 * 1.005; const g = ctx.createGain(); env(g, next, 0.005, 0.3, step * 1.6); o.connect(g); o2.connect(g); g.connect(lp); o.start(next); o2.start(next); o.stop(next + step * 2); o2.stop(next + step * 2); }
      if (s === 0 && bar % 2 === 0) { // stab pad
        [root * 8, root * 8 * 1.189, root * 8 * 1.498].forEach(f => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const g = ctx.createGain(); env(g, next, 0.02, 0.035, step * 14); const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 2400; o.connect(f2); f2.connect(g); g.connect(out); g.connect(verbIn); o.start(next); o.stop(next + step * 16); });
      }
      next += step; i++;
    }
  };
  const id = setInterval(sched, 50); sched();
  music = { out, id, lfo };
}
function kick(t, out) { const o = ctx.createOscillator(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); const g = ctx.createGain(); env(g, t, 0.002, 0.9, 0.3); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.35); }
function hat(t, out, a) { const n = noiseSrc(false), hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000; const g = ctx.createGain(); env(g, t, 0.001, a, 0.05); n.connect(hp); hp.connect(g); g.connect(out); n.start(t, Math.random() * 3); n.stop(t + 0.08); }
function clap(t, out) { const n = noiseSrc(false), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.8; const g = ctx.createGain(); env(g, t, 0.002, 0.25, 0.14); n.connect(bp); bp.connect(g); g.connect(out); g.connect(verbIn); n.start(t, Math.random() * 3); n.stop(t + 0.2); }
export function stopMusic(fade = 1.5) {
  if (!music) return; const m = music; music = null;
  m.out.gain.cancelScheduledValues(ctx.currentTime); m.out.gain.setTargetAtTime(0.0001, ctx.currentTime, fade / 4);
  setTimeout(() => { clearInterval(m.id); m.lfo.stop(); m.out.disconnect(); }, fade * 1000 + 300);
}
export function musicPlaying() { return !!music; }

/* ------------------------------ intro sting ------------------------------ */
export function introWhoosh(at = 0) {
  if (!ok()) return; const t = ctx.currentTime + at;
  const n = noiseSrc(false), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4;
  bp.frequency.setValueAtTime(180, t); bp.frequency.exponentialRampToValueAtTime(5200, t + 0.75); bp.frequency.exponentialRampToValueAtTime(900, t + 1.1);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.7, t + 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
  const pan = ctx.createStereoPanner(); pan.pan.setValueAtTime(-0.8, t); pan.pan.linearRampToValueAtTime(0.8, t + 1.1);
  n.connect(bp); bp.connect(g); g.connect(pan); pan.connect(comp); pan.connect(verbIn); n.start(t, 0.5); n.stop(t + 1.3);
  // rising tone underneath
  const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(80, t); o.frequency.exponentialRampToValueAtTime(640, t + 0.95);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(4000, t + 0.95);
  const og = ctx.createGain(); og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.12, t + 0.9); og.gain.exponentialRampToValueAtTime(0.0001, t + 1.05);
  o.connect(lp); lp.connect(og); og.connect(comp); o.start(t); o.stop(t + 1.1);
}
export function introHit(at = 0) {
  if (!ok()) return; const t = ctx.currentTime + at;
  // sub boom
  const o = ctx.createOscillator(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.9);
  const g = ctx.createGain(); env(g, t, 0.003, 1.0, 1.8); o.connect(g); g.connect(comp); o.start(t); o.stop(t + 2);
  // distorted body
  const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.setValueAtTime(55, t); o2.frequency.exponentialRampToValueAtTime(40, t + 0.6);
  const sh = ctx.createWaveShaper(); const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 3); } sh.curve = curve;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; const g2 = ctx.createGain(); env(g2, t, 0.003, 0.25, 1.1);
  o2.connect(sh); sh.connect(lp); lp.connect(g2); g2.connect(comp); o2.start(t); o2.stop(t + 1.3);
  // crack
  const n = noiseSrc(false), ng = ctx.createGain(); env(ng, t, 0.001, 0.6, 0.35); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
  n.connect(hp); hp.connect(ng); ng.connect(comp); ng.connect(verbIn); n.start(t, 1); n.stop(t + 0.5);
  // brass-ish stab chord (E minor add9)
  [164.8, 196, 246.9, 329.6, 370].forEach((f, i) => {
    const s = ctx.createOscillator(); s.type = 'sawtooth'; s.frequency.value = f; s.detune.value = (i - 2) * 6;
    const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.setValueAtTime(3800, t); f2.frequency.exponentialRampToValueAtTime(500, t + 1.6);
    const sg = ctx.createGain(); env(sg, t, 0.01, 0.07, 1.9); s.connect(f2); f2.connect(sg); sg.connect(comp); sg.connect(verbIn); s.start(t); s.stop(t + 2.1);
  });
}
export function introShimmer(at = 0) {
  if (!ok()) return; const t = ctx.currentTime + at;
  [1318.5, 1975.5, 2637, 3951, 5274].forEach((f, i) => {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    const g = ctx.createGain(); const st = t + i * 0.07; g.gain.setValueAtTime(0.0001, st); g.gain.exponentialRampToValueAtTime(0.05, st + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, st + 2.2);
    const trem = ctx.createOscillator(); trem.frequency.value = 9 + i; const tg = ctx.createGain(); tg.gain.value = 0.02; trem.connect(tg); tg.connect(g.gain);
    o.connect(g); g.connect(verbIn); g.connect(comp); o.start(st); trem.start(st); o.stop(st + 2.4); trem.stop(st + 2.4);
  });
}
export function uiTick() {
  if (!ok()) return; const t = ctx.currentTime, o = ctx.createOscillator(); o.frequency.value = 1800; const g = ctx.createGain(); env(g, t, 0.001, 0.05, 0.05); o.connect(g); g.connect(comp); o.start(t); o.stop(t + 0.08);
}
export function cashRegister() {
  if (!ok()) return; const t = ctx.currentTime;
  [1567, 2093, 2637].forEach((f, i) => { const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); env(g, t + i * 0.06, 0.003, 0.09, 0.35); o.connect(g); g.connect(comp); g.connect(verbIn); o.start(t + i * 0.06); o.stop(t + i * 0.06 + 0.45); });
}

/* ------------------------------ intro reel (highlight advert) ------------------------------ */
// All return { stop() } so a skip can cut them. Times are seconds from now.
const stopper = (nodes, g) => ({ stop() { try { const t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.04); } catch {} setTimeout(() => nodes.forEach(n => { try { n.stop(); } catch {} }), 300); } });
const NOOP = { stop() {} };
/** the building bed under the montage: a rising noise sweep + detuned saw riser + 16th hats that get louder, ending at `dur` */
export function reelRiser(dur = 7) {
  if (!ok()) return NOOP; const t = ctx.currentTime + 0.02, nodes = [];
  const out = ctx.createGain(); out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.5, t + 0.4); out.gain.linearRampToValueAtTime(0.9, t + dur);
  out.gain.setValueAtTime(0.9, t + dur); out.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06); out.connect(comp);
  const n = noiseSrc(true), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
  bp.frequency.setValueAtTime(220, t); bp.frequency.exponentialRampToValueAtTime(6000, t + dur);
  const ng = ctx.createGain(); ng.gain.setValueAtTime(0.06, t); ng.gain.exponentialRampToValueAtTime(0.32, t + dur);
  n.connect(bp); bp.connect(ng); ng.connect(out); ng.connect(verbIn); n.start(t); n.stop(t + dur + 0.1); nodes.push(n);
  [-12, 0, 7].forEach((d) => {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(55, t); o.frequency.exponentialRampToValueAtTime(220, t + dur); o.detune.value = d;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(260, t); lp.frequency.exponentialRampToValueAtTime(3200, t + dur);
    const g = ctx.createGain(); g.gain.value = 0.05; o.connect(lp); lp.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.1); nodes.push(o);
  });
  // 16th-note hats, 140 bpm, swelling
  const step = 60 / 140 / 4;
  for (let k = 0, tt = t; tt < t + dur - 0.02; k++, tt += step) {
    const h = noiseSrc(false), hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7500;
    const g = ctx.createGain(); env(g, tt, 0.001, (k % 2 ? 0.03 : 0.06) * (0.4 + 0.6 * (tt - t) / dur), 0.04);
    h.connect(hp); hp.connect(g); g.connect(out); h.start(tt, Math.random() * 3); h.stop(tt + 0.06); nodes.push(h);
  }
  return stopper(nodes, out);
}
/** a cut accent: sub kick + click (k = 0..1 size) */
export function reelBoom(k = 0.7, at = 0) {
  if (!ok()) return; const t = ctx.currentTime + at;
  const o = ctx.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.25);
  const g = ctx.createGain(); env(g, t, 0.002, 0.55 + 0.5 * k, 0.32 + 0.4 * k); o.connect(g); g.connect(comp); o.start(t); o.stop(t + 0.8);
  const n = noiseSrc(false), hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
  const ng = ctx.createGain(); env(ng, t, 0.001, 0.22 * k, 0.05); n.connect(hp); hp.connect(ng); ng.connect(comp); n.start(t, Math.random() * 3); n.stop(t + 0.1);
}
/** a caption hit: low distorted brass "braam" + a reverse-swell tail */
export function reelBraam(at = 0, len = 0.6) {
  if (!ok()) return; const t = ctx.currentTime + at;
  const sh = ctx.createWaveShaper(); const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) curve[i] = Math.tanh((i / 512 - 1) * 4); sh.curve = curve;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(1800, t); lp.frequency.exponentialRampToValueAtTime(300, t + len);
  const g = ctx.createGain(); env(g, t, 0.01, 0.2, len); sh.connect(lp); lp.connect(g); g.connect(comp); g.connect(verbIn);
  [41.2, 82.4, 61.7, 123.5].forEach((f, i) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = (i - 1.5) * 9; o.connect(sh); o.start(t); o.stop(t + len + 0.1); });
  reelBoom(0.5, at);
}
/** decode an encoded audio file (ArrayBuffer) on the shared context (after unlock) */
export async function decode(arrayBuf) { if (!ok()) return null; return await ctx.decodeAudioData(arrayBuf.slice(0)); }
/** play a decoded buffer through the master chain (respects mute); returns { stop() } */
export function playBuffer(buf, at = 0, gain = 1) {
  if (!ok() || !buf) return NOOP; const t = ctx.currentTime + at;
  const s = ctx.createBufferSource(); s.buffer = buf; const g = ctx.createGain(); g.gain.value = gain;
  s.connect(g); g.connect(comp); s.start(t);
  return stopper([s], g);
}
