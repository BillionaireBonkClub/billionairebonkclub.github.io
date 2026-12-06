// Module worker: runs a tennis match off the main thread.
// postMessage({ id, opts }) -> { id, md, ms } | { id, error }. opts = simulateMatch opts, or { day, slot } (tournament slot).
// postMessage({ id, op: 'dayResults', day }) -> { id, results } (all 15 summaries of the day; gate them yourself).
// Routed by day (the season rule): opts.day picks the engine (day 1 = frozen t1); no day = the current engine.
import { simulateMatch } from './sim/match.js';
import { matchArgs, dayResults, loadSnapshot, simFor } from './tournament.js';

self.onmessage = (e) => {
  const { id, opts, op, day, snapshot } = e.data || {};
  const t0 = performance.now(); // timing only; never fed into the sim
  try {
    if (snapshot) loadSnapshot(snapshot);
    if (op === 'dayResults') { self.postMessage({ id, results: dayResults(day), ms: performance.now() - t0 }); return; }
    if (op === 'snapshot') { self.postMessage({ id, ok: true }); return; }
    const o = opts && opts.slot != null && opts.day != null && !opts.p1 ? matchArgs(opts.day, opts.slot) : opts || {};
    const md = (o.day != null ? simFor(o.day) : simulateMatch)(o);
    self.postMessage({ id, md, ms: performance.now() - t0 });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.stack) || err) });
  }
};
