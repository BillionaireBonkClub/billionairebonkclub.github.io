// "HD voices (beta)": main-thread side of the Kokoro worker (tts-worker.js). Pre-renders a script's lines in
// programme order, keeps the AudioBuffers, and plays them with intensity shaping (playbackRate lift, gain,
// presence EQ, a gentle compressor). Anything not rendered in time falls back to Web Speech (voice.js decides).
import { prosody } from './script.js';

export const HD_VOICES = { rex: 'am_michael', nina: 'af_heart', vince: 'bm_george' };
export const HD_KEY = 'ais.hdvoice';
/** Kokoro speaking speed for a line. Kokoro's `speed` keeps the pitch, so it is the main excitement lever.
 * Measured (tools/voice, kokoro-js 1.2.1, 4 Dec 2026): Kokoro speaks ≈2.95 words/s at speed 1 once the model's edge
 * silence is trimmed (rex/am_michael 2.95, nina/af_heart 3.07; the older 2.2 figure included that silence and made every
 * line ~1.4× too fast). The script's timing assumes the Web Speech pace (script.js WPS × prosody rate), so the speed
 * is scaled to land each line inside its scripted slot. Shared by HD (dev) and the server clips (clip-key.js). */
const KOKORO_WPS = 2.95, SCRIPT_WPS = { rex: 2.75, nina: 2.6, vince: 2.15 };
export function kokoroSpeed(line) {
  const r = prosody(line.speaker, line.intensity ?? 0.3, line.kind).rate;
  const s = r * (SCRIPT_WPS[line.speaker] || 2.6) / KOKORO_WPS;
  return +Math.max(0.8, Math.min(1.6, s)).toFixed(3);
}

/* shared output (HD voices + server clips): one AudioContext, a gentle compressor, then the speakers */
let OUT = null;
export function audioOut(audioContext) {
  if (OUT) return OUT;
  const ac = audioContext || new (window.AudioContext || window.webkitAudioContext)();
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.2;
  const out = ac.createGain(); out.gain.value = 1;
  comp.connect(out); out.connect(ac.destination);
  return (OUT = { ac, comp, out });
}
/** play a Kokoro AudioBuffer with the intensity shaping (playbackRate lift, presence EQ, gain); returns { stop(), duration } */
export function playShaped(b, line, { onend, volume = 1, rateBoost = 1, offset = 0 } = {}) {
  const { ac: c, comp } = audioOut();
  if (c.state === 'suspended') c.resume().catch(() => {});
  const I = line.intensity ?? 0.3, pr = prosody(line.speaker, I, line.kind);
  const src = c.createBufferSource(); src.buffer = b;
  // excitement: a small playbackRate lift raises pitch a touch (Kokoro's speed already set the tempo)
  const lift = line.speaker === 'rex' ? 1 + 0.06 * I : line.speaker === 'nina' ? 1 + 0.03 * I : 1;
  src.playbackRate.value = lift * (line.kind === 'tense' ? 0.985 : 1) * rateBoost;
  const eq = c.createBiquadFilter(); eq.type = 'highshelf'; eq.frequency.value = 2800; eq.gain.value = 5 * I - 1;
  const g = c.createGain(); g.gain.value = pr.volume * volume * 1.1;
  src.connect(eq); eq.connect(g); g.connect(comp);
  let done = false;
  const fin = () => { if (done) return; done = true; try { src.disconnect(); g.disconnect(); eq.disconnect(); } catch {} onend && onend(); };
  src.onended = fin;
  src.start(0, Math.max(0, Math.min(offset, b.duration - 0.05)));
  return { duration: (b.duration - offset) / src.playbackRate.value, stop() { try { src.onended = null; src.stop(); } catch {} fin(); } };
}

export function createNeural({ audioContext, voices = HD_VOICES, device = 'auto', onStatus } = {}) {
  let worker = null, status = 'off', progress = 0, info = null, error = null;
  const files = {};
  const bufs = new Map(), pending = new Map(); // id -> AudioBuffer | true
  const stats = { rendered: 0, audioS: 0, synthMs: 0 };
  let ac = audioContext || null, chain = null;
  const emit = () => onStatus && onStatus(api.state);

  function ctx() { const o = audioOut(audioContext); ac = o.ac; chain = o; return ac; }

  function onMsg(e) {
    const m = e.data || {};
    if (m.type === 'progress') {
      files[m.file] = [m.loaded || 0, m.total || 0];
      const v = Object.values(files), tot = v.reduce((a, x) => a + x[1], 0);
      progress = tot ? v.reduce((a, x) => a + x[0], 0) / tot : 0; status = 'loading'; emit();
    } else if (m.type === 'ready') { status = 'ready'; info = m; emit(); }
    else if (m.type === 'audio') {
      if (!pending.has(m.id)) return; // cancelled meanwhile
      pending.delete(m.id);
      try {
        const c = ctx(), b = c.createBuffer(1, m.audio.length, m.sr); b.copyToChannel(m.audio, 0);
        bufs.set(m.id, b);
        stats.rendered++; stats.audioS += b.duration; stats.synthMs += m.ms;
      } catch (err) { console.warn('[hd voice] buffer', err); }
      emit();
    } else if (m.type === 'error') {
      if (m.id != null) pending.delete(m.id);
      else { status = 'error'; error = m.message; console.warn('[hd voice]', m.message); emit(); }
    }
  }

  const api = {
    get state() { return { status, progress, info, error, rendered: stats.rendered, queued: pending.size, rtf: stats.audioS ? +(stats.synthMs / 1000 / stats.audioS).toFixed(2) : null }; },
    get ready() { return status === 'ready'; },
    /** start the worker + model download (weights come from Hugging Face once, then Cache Storage) */
    enable() {
      if (worker) return;
      status = 'loading'; error = null; emit();
      try {
        worker = new Worker(new URL('./tts-worker.js', import.meta.url), { type: 'module' });
        worker.onmessage = onMsg;
        worker.onerror = (e) => { status = 'error'; error = e.message || 'worker failed'; emit(); };
        const dev = device === 'auto' ? ('gpu' in navigator ? 'webgpu' : 'wasm') : device;
        worker.postMessage({ type: 'init', device: dev });
      } catch (e) { status = 'error'; error = String(e?.message || e); emit(); }
    },
    disable() { try { worker?.terminate(); } catch {} worker = null; status = 'off'; bufs.clear(); pending.clear(); emit(); },
    /** queue rendering of every line from programme time `fromPt` on (earliest first) */
    prepare(script, fromPt = -Infinity) {
      if (!worker) return;
      const want = new Set();
      for (const l of script) {
        if (l.pt + (l.dur || 0) < fromPt + 1.5) continue;
        want.add(l.id);
        if (bufs.has(l.id) || pending.has(l.id)) continue;
        pending.set(l.id, true);
        worker.postMessage({ type: 'synth', id: l.id, text: l.say || l.text, voice: voices[l.speaker] || voices.rex, speed: kokoroSpeed(l) });
      }
      // drop work for lines that are no longer in the script
      const stale = [...pending.keys()].filter(id => !want.has(id));
      if (stale.length) { worker.postMessage({ type: 'cancel', ids: stale }); stale.forEach(id => pending.delete(id)); }
      for (const id of [...bufs.keys()]) if (!want.has(id)) bufs.delete(id);
    },
    /** render one ad-hoc line (walkout / desk lines); resolves when ready (or rejects) */
    render(line) {
      return new Promise((res, rej) => {
        if (!worker || status !== 'ready') return rej(new Error('hd not ready'));
        if (bufs.has(line.id)) return res(bufs.get(line.id));
        pending.set(line.id, true);
        worker.postMessage({ type: 'synth', id: line.id, text: line.say || line.text, voice: voices[line.speaker] || voices.rex, speed: kokoroSpeed(line), pri: 10 });
        const t0 = performance.now();
        const poll = () => { if (bufs.has(line.id)) res(bufs.get(line.id)); else if (!pending.has(line.id) || performance.now() - t0 > 20000) rej(new Error('hd render failed')); else setTimeout(poll, 50); };
        poll();
      });
    },
    has(id) { return bufs.has(id); },
    /** play a rendered line; returns { stop(), duration } or null when not rendered */
    play(line, { onend, volume = 1, rateBoost = 1 } = {}) {
      const b = bufs.get(line.id); if (!b) return null;
      ctx();
      return playShaped(b, line, { volume, rateBoost, onend: () => { bufs.delete(line.id); onend && onend(); } });
    },
    unlock() { try { ctx().resume(); } catch {} },
    clear() { if (worker) worker.postMessage({ type: 'clear' }); pending.clear(); bufs.clear(); },
  };
  return api;
}
