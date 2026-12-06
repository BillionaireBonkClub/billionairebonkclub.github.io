// HD voices (beta): Kokoro-82M neural TTS (kokoro-js, Apache-2.0) running in a module worker so the 3D
// frame rate is untouched. Code is vendored in /vendor/kokoro (no runtime CDN); the model weights and the
// voice style vectors are fetched from Hugging Face on demand and cached by the browser's Cache Storage
// ("transformers-cache" + "kokoro-voices"), so the second visit starts offline-fast.
//
// Protocol (postMessage):
//   in  { type:'init', dtype?:'q8', device?:'wasm'|'webgpu', model?:id }
//   out { type:'progress', file, loaded, total }   (download progress, bytes)
//   out { type:'ready', device, dtype, threads, loadMs }
//   in  { type:'synth', id, text, voice, speed?, pri? }   (queued; higher pri first, then FIFO)
//   out { type:'audio', id, audio:Float32Array (transferred), sr, ms /*synth wall ms*/ }
//   in  { type:'cancel', ids:[...] } | { type:'clear' }
//   out { type:'error', id?, message }
const BASE = new URL('../../vendor/kokoro/', import.meta.url).href;
let tts = null, busy = false, info = null;
let queue = [];

async function init(o) {
  const t0 = performance.now();
  const { KokoroTTS, env } = await import(BASE + 'kokoro.web.js');
  // the onnxruntime wasm binary ships with us (vendor/kokoro), never from a CDN
  // (kokoro-js exposes only this setter; onnxruntime picks threads itself: 1 unless the page is crossOriginIsolated)
  env.wasmPaths = BASE;
  const threads = self.crossOriginIsolated === true ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) >> 1)) : 1;
  let device = o.device || 'wasm';
  if (device === 'webgpu' && !(self.navigator && navigator.gpu && await navigator.gpu.requestAdapter().catch(() => null))) device = 'wasm';
  // measured (test/tts-bench.html): WebGPU wants fp32 (326 MB, RTF ≈ 0.1); fp16 on WebGPU is ~9× slower;
  // WASM wants q8 (92 MB, RTF ≈ 1.7 single-threaded)
  let dtype = o.dtype || (device === 'webgpu' ? 'fp32' : 'q8');
  const load = (device, dtype) => KokoroTTS.from_pretrained(o.model || 'onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype, device,
    progress_callback: (p) => { if (p.status === 'progress') postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total }); },
  });
  try { tts = await load(device, dtype); }
  catch (e) {
    if (device !== 'webgpu') throw e;
    console.warn('[tts-worker] WebGPU failed, using WASM', e);
    device = 'wasm'; dtype = 'q8'; tts = await load(device, dtype);
  }
  info = { device, dtype, threads, loadMs: Math.round(performance.now() - t0) };
  postMessage({ type: 'ready', ...info });
  pump();
}

async function pump() {
  if (busy || !tts || !queue.length) return;
  busy = true;
  // highest priority first, then submission order
  let bi = 0; for (let i = 1; i < queue.length; i++) if ((queue[i].pri || 0) > (queue[bi].pri || 0)) bi = i;
  const job = queue.splice(bi, 1)[0];
  try {
    const t0 = performance.now();
    const out = await tts.generate(job.text, { voice: job.voice || 'af_heart', speed: job.speed || 1 });
    const audio = out.audio instanceof Float32Array ? out.audio : new Float32Array(out.audio);
    postMessage({ type: 'audio', id: job.id, audio, sr: out.sampling_rate || 24000, ms: Math.round(performance.now() - t0) }, [audio.buffer]);
  } catch (e) {
    postMessage({ type: 'error', id: job.id, message: String(e?.message || e) });
  }
  busy = false;
  // yield between jobs so cancels/new jobs get in
  setTimeout(pump, 0);
}

self.onmessage = (ev) => {
  const m = ev.data || {};
  if (m.type === 'init') { if (!tts) init(m).catch(e => postMessage({ type: 'error', message: 'init: ' + (e?.message || e) })); }
  else if (m.type === 'synth') { queue.push(m); pump(); }
  else if (m.type === 'cancel') { const s = new Set(m.ids || []); queue = queue.filter(j => !s.has(j.id)); }
  else if (m.type === 'clear') queue = [];
};
