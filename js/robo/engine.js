// (season, slot) -> sim engine routing. v2 release rule: the engine changes at a CUTOVER SLOT (js/robo/cutover.js),
// never for a slot that already ran. Every caller (browser pages, the channel worker, api/robo/**) routes through here.
//   const eng = await engineFor(season, slot);   eng.version, eng.simulateMatch(opts), eng.summarize(md), eng.matchOdds(args) ...
//   engineVersionFor(season, slot)  -> 'r1' | 'r2'      (slot omitted = slot 0 = the engine at the season's start:
//                                                         use that for the season context + the standings fold)
//   engineByVersion('r1' | 'r2')    -> the engine        (the worker: pages pass args.engine)
// r1 = js/robo/engines/r1/ (verbatim copy of the go-live code, commit 7cbe877; only the vendor import path differs).
// r2 = the live code in js/robo/*.js (driver memory, good/bad days). Never edit a frozen engine folder.
import { isR2 } from './cutover.js';

const LOAD = {
  r1: () => import('./engines/r1/core.js'),
  r2: () => import('./core.js'),
};
export const ENGINE_VERSIONS = Object.keys(LOAD);
const cache = new Map();

export function engineVersionFor(season, slot = 0) { return isR2(season, slot) ? 'r2' : 'r1'; }

export function engineByVersion(v) {
  if (!LOAD[v]) return Promise.reject(new Error('unknown robo engine ' + v));
  if (!cache.has(v)) cache.set(v, LOAD[v]().then((m) => m.engine || m.default));
  return cache.get(v);
}

export function engineFor(season, slot = 0) { return engineByVersion(engineVersionFor(season, slot)); }
