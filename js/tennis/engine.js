// Day -> tennis sim engine routing (the season rule: sim changes take effect only from the next day).
//   const eng = await engineFor(day);   eng.version, eng.simulateMatch(opts), eng.summarize(md), eng.matchOdds(a, b) ...
// Add a row when a new engine ships; never edit an old row. Frozen engines live in js/tennis/engines/<version>/core.js
// (a verbatim copy of js/tennis/*.js + sim/ at the deploy that introduced it). Also add the frozen simulateMatch to the
// SIMS table in tournament.js (history is computed synchronously there).
const TABLE = [
  { from: 1, version: 't1', load: () => import('./engines/t1/core.js') },   // frozen go-live engine (day 1)
  { from: 2, version: 't2', load: () => import('./core.js') },              // v2: coaches, careers, intensity (6 Dec)
];
const cache = new Map();

export function engineVersionFor(day) {
  const d = Math.max(1, Math.floor(+day || 1));
  let row = TABLE[0];
  for (const r of TABLE) if (r.from <= d) row = r;
  return row.version;
}

export async function engineFor(day) {
  const v = engineVersionFor(day);
  if (!cache.has(v)) cache.set(v, TABLE.find((r) => r.version === v).load().then((m) => m.engine || m.default));
  return cache.get(v);
}
