// ROBO ARENA 24/7 channel clock (docs/plans/2026-12-04-robo-channel-contract.md, "The channel shape").
//
// A slot = 300 s: preview 60 (bets open) -> intro 15 (bets lock at its start) -> match 180 -> post 45 (Vince -> reveal -> settle).
// 288 slots per UTC day. A season = a UTC day; Season 1 = the day of ROBO_EPOCH (partial: slots before the epoch never run).
// Global slot number g = (season - 1) * 288 + slot (slot = 0..287 within the day). Bet/summary key = 'r<season>:<slot>'.
//
// Pure (no DOM, no sim): used by the live page, the wallet glue, the sub-pages and the API functions (Node).
// Dev clock (localhost only, applied by js/ui/robo/clock.js): { fast, cycle (global slot), offset (s into it), anchorMs }.

/** The channel's first slot (ms, UTC). PLACEHOLDER: the director sets the real value at deploy. */
export const ROBO_EPOCH = Date.UTC(2026, 11, 5, 1, 45, 0); // go-live 5 Dec 2026 01:45 UTC
export const DAY_MS = 86400000;
export const SLOT_SECS = 300;
export const SLOTS_PER_DAY = 288;
export const CHAMPIONSHIP_SLOT = SLOTS_PER_DAY - 1;
/** Season 1's UTC day start; slot numbers count from here */
export const DAY0 = Math.floor(ROBO_EPOCH / DAY_MS) * DAY_MS;
/** first slot of Season 1 that actually runs (slots before the epoch on its day are skipped) */
export const FIRST_SLOT = Math.ceil((ROBO_EPOCH - DAY0) / (SLOT_SECS * 1000));

const PH = [['preview', 60], ['intro', 15], ['match', 180], ['post', 45]];
// the fast dev clock: a 106 s slot, the 180 s match played at 4x
const PH_FAST = [['preview', 30], ['intro', 6], ['match', 45], ['post', 25]];
export const MATCH_SECS = 180;
/** seconds into the post phase by which Vince has announced the result: the site-wide reveal bound (the bet card,
 *  toasts, balance, My bets). The live page reveals at Vince's actual winner line (js/audio/robo-show.js onReveal, which
 *  comes ~5-11 s into the post phase) and registers it; every other page waits for this bound, so never early. */
export const ANNOUNCE_AT = 14, ANNOUNCE_AT_FAST = 8;

export function phasesOf(opts = {}) {
  const P = opts.fast ? PH_FAST : PH;
  let t = 0;
  return P.map(([name, len]) => { const p = { name, start: t, len, end: t + len }; t += len; return p; });
}
export function slotLen(opts = {}) { return opts.fast ? PH_FAST.reduce((a, p) => a + p[1], 0) : SLOT_SECS; }
/** wall seconds of match phase per sim second (1 normally, 0.25 on the fast clock) */
export function matchRate(opts = {}) { return MATCH_SECS / phasesOf(opts)[2].len; }
export function announceAt(opts = {}) { return opts.fast ? ANNOUNCE_AT_FAST : ANNOUNCE_AT; }

export const keyOf = (season, slot) => `r${season}:${slot}`;
export function parseKey(k) {
  const m = /^r(\d+):(\d+)$/.exec(String(k || ''));
  return m ? { season: +m[1], slot: +m[2], g: (+m[1] - 1) * SLOTS_PER_DAY + +m[2] } : null;
}
export const gOf = (season, slot) => (season - 1) * SLOTS_PER_DAY + slot;
export const fromG = (g) => ({ season: Math.floor(g / SLOTS_PER_DAY) + 1, slot: ((g % SLOTS_PER_DAY) + SLOTS_PER_DAY) % SLOTS_PER_DAY });
/** does slot g run at all? (Season 1 starts at FIRST_SLOT) */
export const slotRuns = (g) => g >= FIRST_SLOT;
/** real (production) start of slot g, ms */
export const slotStartMs = (g) => DAY0 + g * SLOT_SECS * 1000;
export const seasonStartMs = (season) => DAY0 + (season - 1) * DAY_MS;

/** where on the channel clock wall-time nowMs is: { g, slotT } (dev clock honoured) */
export function clockAt(nowMs = Date.now(), opts = {}) {
  const dev = opts.fast || opts.cycle != null || opts.offset != null;
  if (!dev) {
    const s = (nowMs - DAY0) / 1000;
    const g = Math.floor(s / SLOT_SECS);
    return { g, slotT: s - g * SLOT_SECS, L: SLOT_SECS };
  }
  const L = slotLen(opts), anchor = opts.anchorMs ?? nowMs;
  let g0, t0;
  if (opts.cycle != null) { g0 = opts.cycle; t0 = opts.offset ?? 0; }
  else { const s = (anchor - DAY0) / 1000; g0 = Math.floor(s / SLOT_SECS); t0 = opts.offset ?? 0; }
  const pos = t0 + (nowMs - anchor) / 1000;
  const k = Math.floor(pos / L);
  return { g: g0 + k, slotT: pos - k * L, L };
}
/** wall-clock ms (on this page's clock) at which slot g starts */
export function slotStartAt(g, nowMs = Date.now(), opts = {}) {
  const c = clockAt(nowMs, opts);
  return nowMs - (c.slotT + (c.g - g) * c.L) * 1000;
}

/**
 * The channel state at nowMs. ->
 * { g, season, slot, key, championship, preEpoch, phase, phaseIdx, phaseT, phaseLeft, slotT, slotLen, phases,
 *   matchT (sim seconds: 0 before the match, 180 after), rate, bettingOpen, lockAtMs, lockLeft, slotStartMs, nextSlotMs,
 *   matchStartMs, postStartMs, revealAtMs, revealed, seasonStartMs, seasonEndsMs, firstG }
 */
export function getState(nowMs = Date.now(), opts = {}) {
  const c = clockAt(nowMs, opts);
  const phases = phasesOf(opts);
  let g = c.g, slotT = c.slotT;
  const preEpoch = !opts.fast && opts.cycle == null && g < FIRST_SLOT;
  const { season, slot } = fromG(g);
  let i = phases.findIndex(p => slotT < p.end); if (i < 0) i = phases.length - 1;
  const P = phases[i];
  const start = nowMs - slotT * 1000;
  const rate = matchRate(opts);
  const mStart = phases[2].start;
  const matchT = slotT < mStart ? 0 : Math.min(MATCH_SECS, (slotT - mStart) * rate);
  const lockAtMs = start + phases[1].start * 1000;
  const revealAtMs = start + (phases[3].start + announceAt(opts)) * 1000;
  const sStart = seasonStartAt(season, nowMs, opts);
  return {
    g, season, slot, key: keyOf(season, slot), championship: slot === CHAMPIONSHIP_SLOT, preEpoch,
    phase: P.name, phaseIdx: i, phaseT: slotT - P.start, phaseLeft: P.end - slotT, slotT, slotLen: c.L, phases,
    matchT, rate, bettingOpen: !preEpoch && P.name === 'preview', lockAtMs, lockLeft: Math.max(0, (lockAtMs - nowMs) / 1000),
    slotStartMs: start, nextSlotMs: start + c.L * 1000, matchStartMs: start + mStart * 1000, postStartMs: start + phases[3].start * 1000,
    revealAtMs, revealed: nowMs >= revealAtMs,
    seasonStartMs: sStart, seasonEndsMs: sStart + SLOTS_PER_DAY * c.L * 1000, firstG: FIRST_SLOT,
  };
}
/** wall ms (page clock) at which season N's slot 0 starts */
export function seasonStartAt(season, nowMs = Date.now(), opts = {}) { return slotStartAt(gOf(season, 0), nowMs, opts); }

/** the bet window of slot g: open during its preview, locked from its intro on */
export function betWindowOf(g, nowMs = Date.now(), opts = {}) {
  const st = slotStartAt(g, nowMs, opts), phases = phasesOf(opts);
  const openAt = st, lockAt = st + phases[1].start * 1000;
  return { open: slotRuns(g) && nowMs >= openAt && nowMs < lockAt, openAt, lockAt, t: (nowMs - st) / 1000 };
}
/** when slot g's result is announced (page clock ms) */
export function revealAtOf(g, nowMs = Date.now(), opts = {}) {
  return slotStartAt(g, nowMs, opts) + (phasesOf(opts)[3].start + announceAt(opts)) * 1000;
}
/** has slot g's match finished (its summary may be published)? Uses the production clock (API) unless opts given */
export function slotFinished(g, nowMs = Date.now(), opts = {}) { return nowMs >= revealAtOf(g, nowMs, opts); }
/** the last slot whose result is public at nowMs (production clock) */
export function lastFinishedG(nowMs = Date.now(), opts = {}) {
  const s = getState(nowMs, opts);
  return s.revealed ? s.g : s.g - 1;
}
/** the next n slots from g (inclusive): [{ g, season, slot, key, startMs, championship }] */
export function upcoming(n = 12, nowMs = Date.now(), opts = {}) {
  const s = getState(nowMs, opts), out = [];
  for (let g = Math.max(s.g, FIRST_SLOT); out.length < n; g++) {
    const f = fromG(g);
    out.push({ g, ...f, key: keyOf(f.season, f.slot), startMs: slotStartAt(g, nowMs, opts), championship: f.slot === CHAMPIONSHIP_SLOT });
  }
  return out;
}
