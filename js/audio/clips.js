// Server-made commentary clips (CONTRACT-V6 §2): the VPS renders every line of a bout's script with Kokoro and
// publishes HOST/voice/s<season>/<cycle>/manifest.json + one MP3 per line. This side fetches them for the loaded
// script and plays a line's clip when (and only when) its lineHash matches the line the page built; anything else
// (host down, no manifest yet, a line missing, a decode error) → that line stays on Web Speech, as before.
//
//   const clips = createClips();
//   clips.load(script, { season, cycle }, fromPt);   clips.tick(clock)   (decodes a window ahead)   clips.has(id) / clips.play(line, …)
import { hostGet } from '../net/host.js';
import { lineHash, scriptHash, boutPath, MANIFEST_V } from './clip-key.js';
import { audioOut, playShaped } from './neural.js';

const AHEAD = 40;      // decode clips whose line starts within this many programme seconds (keeps memory small)
const REFETCH = 30e3;  // an incomplete manifest (rendering still going) is fetched again this often
const PAR = 4;         // parallel clip downloads

export function createClips() {
  let gen = 0, want = new Map();         // line.id -> { line, url, hash, bytes?: ArrayBuffer, buf?: AudioBuffer, state }
  let info = { status: 'off', bout: null, matched: 0, lines: 0, scriptMatch: null, error: null };
  let timer = 0, lastClock = -Infinity, fetching = 0;

  function reset() { gen++; clearTimeout(timer); want = new Map(); fetching = 0; info = { status: 'off', bout: null, matched: 0, lines: 0, scriptMatch: null, error: null }; }

  async function fetchManifest(my, script, bout) {
    const base = boutPath(bout.season, bout.cycle);
    const m = await hostGet(base + 'manifest.json?v=' + Math.floor(Date.now() / REFETCH), { json: true, timeout: 10000 });
    if (my !== gen) return;
    if (!m || m.v !== MANIFEST_V || !Array.isArray(m.lines)) {
      info.status = m ? 'bad-manifest' : 'none';
      if (!m) timer = setTimeout(() => fetchManifest(my, script, bout), REFETCH * 2); // not made yet / host down (hostGet backs off)
      return;
    }
    info.scriptMatch = m.scriptHash === scriptHash(script);
    // per line: same id AND same sound (lineHash). A script mismatch (e.g. a newer site build) still uses the lines
    // that are identical, since a clip is exactly (speaker, text, speed).
    const byId = new Map(m.lines.map(x => [x.id, x]));
    for (const l of script) {
      const x = byId.get(l.id);
      if (!x || !x.file || want.has(l.id) || x.textHash !== lineHash(l)) continue;
      want.set(l.id, { line: l, url: base + x.file, state: 'new' });
    }
    info.matched = want.size; info.lines = script.length; info.status = 'ready';
    pump(my);
    if (!m.complete) timer = setTimeout(() => fetchManifest(my, script, bout), REFETCH);
  }

  // download (bytes only) every wanted clip in programme order, a few at a time; decode lazily (tick)
  function pump(my) {
    if (my !== gen) return;
    for (const w of [...want.values()].sort((a, b) => a.line.pt - b.line.pt)) {
      if (fetching >= PAR) return;
      if (w.state !== 'new' || w.line.pt + (w.line.dur || 0) < lastClock - 2) continue;
      w.state = 'loading'; fetching++;
      hostGet(w.url, { timeout: 15000 }).then(r => r ? r.arrayBuffer() : null).catch(() => null).then(bytes => {
        if (my !== gen) return;
        fetching--;
        if (bytes) { w.bytes = bytes; w.state = 'fetched'; decodeIfNear(w); } else w.state = 'failed';
        pump(my);
      });
    }
  }

  function decodeIfNear(w) {
    if (w.state !== 'fetched' || w.line.pt > lastClock + AHEAD) return;
    w.state = 'decoding';
    let ac; try { ac = audioOut().ac; } catch { w.state = 'failed'; return; }
    const my = gen;
    // decodeAudioData detaches the bytes; keep nothing else around once decoded
    ac.decodeAudioData(w.bytes).then(buf => { if (my !== gen) return; w.buf = buf; w.bytes = null; w.state = 'ready'; },
      () => { if (my === gen) { w.bytes = null; w.state = 'failed'; } });
  }

  return {
    /** start fetching the clips for a script (call again for every bout; any previous bout's clips are dropped) */
    load(script, bout, fromPt) {
      reset();
      lastClock = Number.isFinite(fromPt) ? fromPt : 0; // before the bell: decode the opening lines straight away
      if (!bout || bout.season == null || bout.cycle == null || !script?.length) return;
      info.status = 'loading'; info.bout = bout;
      fetchManifest(gen, script, bout);
    },
    clear: reset,
    /** every frame with the programme clock (null = idle): decodes what is coming up, frees what has passed */
    tick(clock) {
      if (clock == null || !want.size) return;
      lastClock = clock;
      for (const w of want.values()) {
        if (w.line.pt + (w.line.dur || 0) + 8 < clock && w.state !== 'loading' && w.state !== 'decoding') { w.buf = null; w.bytes = null; w.state = 'gone'; }
        else decodeIfNear(w);
      }
    },
    has(id) { return want.get(id)?.state === 'ready'; },
    /** play a line's clip through the HD shaping chain; { stop(), duration } or null when not ready */
    play(line, opts = {}) {
      const w = want.get(line.id); if (!w || w.state !== 'ready') return null;
      const h = playShaped(w.buf, line, opts);
      w.state = 'played'; w.buf = null; // one play per line (the script never repeats a line)
      return h;
    },
    get state() {
      let ready = 0, failed = 0; for (const w of want.values()) { if (w.state === 'ready' || w.state === 'played') ready++; if (w.state === 'failed') failed++; }
      return { ...info, ready, failed };
    },
  };
}
