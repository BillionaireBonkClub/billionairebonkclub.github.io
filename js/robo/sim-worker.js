// Module worker: runs a ROBO ARENA match off the main thread.
// postMessage({ id, opts }) -> { id, md, ms } or { id, error }. opts.quick = true uses quickMatch (robots/arena from seed).
import { simulateMatch, quickMatch } from './sim.js';

self.onmessage = async (e) => {
  const { id, opts } = e.data || {};
  const t0 = performance.now(); // timing only; never fed into the sim
  try {
    const md = opts && opts.quick ? await quickMatch(opts) : await simulateMatch(opts || {});
    self.postMessage({ id, md, ms: performance.now() - t0 });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.stack || err) });
  }
};
