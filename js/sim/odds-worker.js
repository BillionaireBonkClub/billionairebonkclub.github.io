// Module worker: runs the Monte Carlo odds off the main thread so the page (and the 3D view) stay smooth.
import { computeOdds } from './markets.js';
self.onmessage = async (e) => {
  const { id, red, blue, cycle, n, opts } = e.data;
  try {
    const res = await computeOdds(red, blue, cycle, n, (p) => self.postMessage({ id, progress: p }), opts);
    self.postMessage({ id, result: res });
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
