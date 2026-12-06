// Module worker for the live channel: simulates one slot with the SLOT's engine and summarises it.
// postMessage({ id, season, opts }) -> { id, md, summary, ms } | { id, error }
// opts = simOpts(args): carries engine ('r1'|'r2'), season, slot (v2 cutover routing) and, on r2 slots, `memory`.
// An r2 slot without `memory` fetches it from /api/robo/preview (the identical input the API's own sim uses).
import { engineFor, engineByVersion } from '../engine.js';

async function fetchMemory(season, slot) {
  let last = null;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(`/api/robo/preview?s=${season}&slot=${slot}`);
      const j = await r.json();
      if (j && j.memory && !j.pending) return j.memory;
      last = new Error(j && j.pending ? 'memory not published yet' : (j && j.error) || 'no memory');
    } catch (e) { last = e; }
    await new Promise((res) => setTimeout(res, 1500 * (i + 1))); // timing only (retry backoff); never fed into the sim
  }
  throw new Error(`r2 slot ${season}:${slot}: driver memory unavailable (${last && last.message})`);
}

self.onmessage = async (e) => {
  const { id, season, opts } = e.data || {};
  const t0 = performance.now(); // timing only; never fed into the sim
  try {
    const eng = opts && opts.engine ? await engineByVersion(opts.engine) : await engineFor(season, opts && opts.slot);
    let o = opts;
    if (eng.needsMemory && !(o && o.memory)) o = { ...o, memory: await fetchMemory(o.season ?? season, o.slot) };
    const md = await eng.simulateMatch(o);
    const summary = eng.summarize(md);
    self.postMessage({ id, md, summary, ms: performance.now() - t0 });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.stack) || err) });
  }
};
