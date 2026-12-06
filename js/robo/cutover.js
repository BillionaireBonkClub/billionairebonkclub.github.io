// ROBO ARENA engine cutover (v2 release rule: already-played slots never change).
// Every slot BEFORE R2_FROM runs the frozen r1 engine (js/robo/engines/r1/), every slot FROM it runs r2 (js/robo/*.js).
// Same routing in the browser (js/ui/robo -> worker), the worker and api/robo/** (they all import this file).
//
// R2_FROM is a far-future PLACEHOLDER: the director sets the real { season, slot } right before deploy (pick a slot whose
// preview has not started yet, at least ~3 slots ahead so the r2 memory inputs are published in time).
export const R2_FROM = Object.freeze({ season: 1, slot: 193 }); // 5 Dec 2026 16:05 UTC (v2 release)

// Local test override (never in production): Node env ROBO_R2_FROM='<season>:<slot>' (the dev harness / gates), or the
// page param ?r2from=<season>:<slot> on localhost / 127.0.0.1 only. Pages pass the resolved engine version to the
// worker in the sim opts, so the worker needs no override of its own.
function override() {
  let v = null;
  try { if (typeof process !== 'undefined' && process.env && process.env.ROBO_R2_FROM) v = process.env.ROBO_R2_FROM; } catch { /* no process */ }
  try {
    const L = typeof location !== 'undefined' ? location : null;
    if (!v && L && /^(localhost|127\.0\.0\.1)$/.test(L.hostname) && typeof window !== 'undefined') v = new URLSearchParams(L.search).get('r2from');
  } catch { /* no location */ }
  const m = /^(\d+):(\d+)$/.exec(String(v || ''));
  return m ? Object.freeze({ season: +m[1], slot: +m[2] }) : null;
}
const OVR = override();
/** the cutover in force here (the override on a dev host, else R2_FROM) */
export const CUTOVER = OVR || R2_FROM;
export const cutoverOverridden = !!OVR;

/** is (season, slot) at or after the cutover? */
export function isR2(season, slot = 0) {
  const s = Math.max(1, Math.floor(+season || 1)), k = Math.max(0, Math.floor(+slot || 0));
  return s > CUTOVER.season || (s === CUTOVER.season && k >= CUTOVER.slot);
}
