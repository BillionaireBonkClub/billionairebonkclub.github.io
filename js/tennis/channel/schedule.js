// AI SPORTS TENNIS channel clock (docs/plans/2026-12-05-tennis-contract.md, "The shape").
//
// The courts open 12:00-18:00 UTC every day ("the session"). A day = one tournament (16-player draw, 15 matches).
// Slot k (0..14) starts at 12:00 + 24k min UTC. Two shapes (the slot is 24 min either way, bets open 180 s, lock at the walkout):
//   v1 (day 1): preview 180 s (bets open) -> walkout 30 s (bets lock at its start) -> match 1080 s (compressed playback; an
//       early finish = highlights) -> post 150 s (Vince -> reveal -> settle).
//   v2 (from day 2, SCHED_V2_DAY): backstage 90 s (bets open; locker room: player + coach) -> desk 90 s (Hal + Tessa preview)
//       -> walkout 30 s (bets lock) -> match 960 s -> post 270 s (Vince -> reveal -> on-court interview -> loser presser ->
//       wrap -> next match teaser). Slot 14 = Final.
// Day 1 = the UTC day of TEN_EPOCH. Global slot g = (day - 1) * 15 + k. Bet keys: 't<day>:<k>' (a match), 't<day>:out'
// (the tournament outright: open from 11:00 UTC during the pre-session hour and every preview until the Final locks).
//
// Pure (no DOM, no sim). Dev clock (localhost only, applied by js/ui/tennis/clock.js):
//   { fast, cycle (global slot), offset (s into it), at (virtual now ms at page load), anchorMs }
//   cycle/offset: back-to-back slots from slot `cycle` (the session never closes); fast: a 216 s slot (preview 60 s for headless tests), the match at 9x.
//   at: the production clock shifted so that the page starts at that moment (e.g. to see the closed-hours state).

/** the first tennis session (ms, UTC). PLACEHOLDER: the director sets the go-live day at deploy. */
export const TEN_EPOCH = Date.UTC(2026, 11, 5, 12, 0, 0);
export const DAY_MS = 86400000;
export const OPEN_H = 12, CLOSE_H = 18, OUTRIGHT_OPEN_H = 11;
export const SLOTS = 15, FINAL_SLOT = 14;
export const SLOT_SECS = 1440;
export const MATCH_SECS = 1080;
/** day 1's UTC midnight */
export const DAY0 = Math.floor(TEN_EPOCH / DAY_MS) * DAY_MS;
export const ROUND_OF = (k) => (k < 8 ? 'R16' : k < 12 ? 'QF' : k < 14 ? 'SF' : 'F');
export const ROUND_LABEL = { R16: 'Round of 16', QF: 'Quarter-final', SF: 'Semi-final', F: 'Final' };

const PH = [['preview', 180], ['walkout', 30], ['match', MATCH_SECS], ['post', 150]];
const PH_FAST = [['preview', 60], ['walkout', 6], ['match', 120], ['post', 30]];
/** schedule v2 (the show: backstage, desk, interviews) from this tournament day on; day 1 keeps v1 */
export const SCHED_V2_DAY = 2;
export const MATCH_SECS_V2 = 960;
const PH2 = [['backstage', 90], ['desk', 90], ['walkout', 30], ['match', MATCH_SECS_V2], ['post', 270]];
// fast dev clock: the same 216 s slot as v1 so back-to-back slots line up across days (talk segments at 3x, the match at 16x)
const PH2_FAST = [['backstage', 54], ['desk', 30], ['walkout', 6], ['match', 60], ['post', 66]]; // 216 s like v1 fast; backstage longest (slow test machines build the locker room first)
export const schedVersion = (day) => (day >= SCHED_V2_DAY ? 2 : 1);
/** match phase length (playback seconds) of a day's slots */
export const matchSecsOf = (day) => (schedVersion(day) === 2 ? MATCH_SECS_V2 : MATCH_SECS);
/** the phase named `name` in a phases list (null if that shape has no such phase) */
export const phaseOf = (phases, name) => phases.find(p => p.name === name) || null;
const BET_PHASES = new Set(['preview', 'backstage', 'desk']);
/** seconds into the post phase by which Vince has announced the result: the site-wide reveal bound (bet card, toasts,
 *  balance, My bets, draw/results pages). The live page reveals at Vince's actual line (tennis-show onReveal), earlier. */
export const ANNOUNCE_AT = 50, ANNOUNCE_AT_FAST = 12;

/** the phases of a slot on `day` (default: v1; pass the day for v2 days) */
export function phasesOf(opts = {}, day = 1) {
  const v2 = schedVersion(day) === 2;
  const P = v2 ? (opts.fast ? PH2_FAST : PH2) : (opts.fast ? PH_FAST : PH);
  let t = 0;
  return P.map(([name, len]) => { const p = { name, start: t, len, end: t + len }; t += len; return p; });
}
export function slotLen(opts = {}) { return opts.fast ? PH_FAST.reduce((a, p) => a + p[1], 0) : SLOT_SECS; }
/** playback seconds per wall second in the match phase (1 normally; 9 (v1) / 16 (v2) on the fast clock) */
export function matchRate(opts = {}, day = 1) { return matchSecsOf(day) / phaseOf(phasesOf(opts, day), 'match').len; }
export const ANNOUNCE_AT_FAST2 = 17;
export function announceAt(opts = {}, day = 1) { return opts.fast ? (schedVersion(day) === 2 ? ANNOUNCE_AT_FAST2 : ANNOUNCE_AT_FAST) : ANNOUNCE_AT; }
const lockOff = (phases) => phaseOf(phases, 'walkout').start;
const postOff = (phases) => phaseOf(phases, 'post').start;

export const keyOf = (day, k) => `t${day}:${k}`;
export const outrightKey = (day) => `t${day}:out`;
export function parseKey(key) {
  const m = /^t(\d+):(\d+|out)$/.exec(String(key || ''));
  if (!m) return null;
  const day = +m[1];
  if (m[2] === 'out') return { day, k: null, outright: true, g: gOf(day, FINAL_SLOT) };
  return { day, k: +m[2], outright: false, g: gOf(day, +m[2]) };
}
export const gOf = (day, k) => (day - 1) * SLOTS + k;
export const fromG = (g) => ({ day: Math.floor(g / SLOTS) + 1, k: ((g % SLOTS) + SLOTS) % SLOTS });
/** the day number of a UTC instant (day 1 = the epoch's day) */
export const dayAt = (ms) => Math.floor((ms - DAY0) / DAY_MS) + 1;
export const dayStartMs = (day) => DAY0 + (day - 1) * DAY_MS;
export const sessionStartMs = (day) => dayStartMs(day) + OPEN_H * 3600e3;
/** production start of slot g (ms) */
export const slotStartProd = (g) => { const { day, k } = fromG(g); return sessionStartMs(day) + k * SLOT_SECS * 1000; };
/** the UTC date label of a tournament day */
export const dayDate = (day) => new Date(dayStartMs(day)).toISOString().slice(0, 10);

const isCycle = (o) => o && (o.fast || o.cycle != null || o.offset != null);
const shiftOf = (o) => (o && o.at != null ? o.at - (o.anchorMs ?? o.at) : 0);

/** wall ms (page clock) at which slot g starts */
export function slotStartAt(g, nowMs = Date.now(), opts = {}) {
  if (isCycle(opts)) {
    const L = slotLen(opts), anchor = opts.anchorMs ?? nowMs;
    const g0 = opts.cycle ?? gOf(Math.max(1, dayAt(anchor)), 0);
    return anchor - (opts.offset ?? 0) * 1000 + (g - g0) * L * 1000;
  }
  return slotStartProd(g) - shiftOf(opts);
}

/**
 * The channel state at nowMs ->
 * { open, preEpoch, day, k, g, key, round, final, phase ('preview'|'backstage'|'desk'|'walkout'|'match'|'post'|'closed'), ver (1|2), matchSecs, phaseIdx, phaseT,
 *   phaseLeft, slotT, slotLen, phases, matchT (playback s), rate, bettingOpen, lockAtMs, lockLeft, slotStartMs,
 *   nextSlotMs, matchStartMs, postStartMs, revealAtMs, revealed,
 *   closed state: nextOpenMs, nextDay, showDay (the tournament to show: today after 18:00, yesterday before 12:00) }
 */
export function getState(nowMs = Date.now(), opts = {}) {
  let phases = phasesOf(opts), rate = matchRate(opts);
  let g, slotT, L = slotLen(opts);
  if (isCycle(opts)) {
    const anchor = opts.anchorMs ?? nowMs;
    const g0 = opts.cycle ?? gOf(Math.max(1, dayAt(anchor)), 0);
    const pos = (opts.offset ?? 0) + (nowMs - anchor) / 1000;
    const n = Math.floor(pos / L);
    g = g0 + n; slotT = pos - n * L;
  } else {
    const now = nowMs + shiftOf(opts);
    const day = dayAt(now), s0 = sessionStartMs(day);
    const into = (now - s0) / 1000;
    const preEpoch = now < TEN_EPOCH;
    if (preEpoch || into < 0 || into >= SLOTS * SLOT_SECS) {
      // closed: before 12:00 (show yesterday's tournament) or after 18:00 (today's is complete)
      const nextDay = preEpoch ? Math.max(1, dayAt(TEN_EPOCH)) : into < 0 ? day : day + 1;
      const nextOpenMs = sessionStartMs(nextDay) - shiftOf(opts);
      const showDay = preEpoch ? 0 : into < 0 ? day - 1 : day;
      return { open: false, preEpoch, phase: 'closed', day: nextDay, showDay: showDay >= 1 ? showDay : 0, nextDay, nextOpenMs,
        bettingOpen: false, outrightOpen: outrightWindow(nextDay, nowMs, opts).open, phases: phasesOf(opts, nextDay), rate: matchRate(opts, nextDay), ver: schedVersion(nextDay), slotLen: L };
    }
    const k = Math.floor(into / SLOT_SECS);
    g = gOf(day, k); slotT = into - k * SLOT_SECS;
  }
  const { day, k } = fromG(g);
  phases = phasesOf(opts, day); rate = matchRate(opts, day);
  const ver = schedVersion(day), mSecs = matchSecsOf(day);
  let i = phases.findIndex(p => slotT < p.end); if (i < 0) i = phases.length - 1;
  const P = phases[i];
  const start = nowMs - slotT * 1000;
  const mStart = phaseOf(phases, 'match').start;
  const matchT = slotT < mStart ? 0 : Math.min(mSecs, (slotT - mStart) * rate);
  const lockAtMs = start + lockOff(phases) * 1000;
  const revealAtMs = start + (postOff(phases) + announceAt(opts, day)) * 1000;
  return {
    open: true, preEpoch: false, day, k, g, key: keyOf(day, k), round: ROUND_OF(k), final: k === FINAL_SLOT, showDay: day, ver, matchSecs: mSecs,
    phase: P.name, phaseIdx: i, phaseT: slotT - P.start, phaseLeft: P.end - slotT, slotT, slotLen: L, phases,
    matchT, rate, bettingOpen: BET_PHASES.has(P.name), lockAtMs, lockLeft: Math.max(0, (lockAtMs - nowMs) / 1000),
    slotStartMs: start, nextSlotMs: start + L * 1000, matchStartMs: start + mStart * 1000, postStartMs: start + postOff(phases) * 1000,
    revealAtMs, revealed: nowMs >= revealAtMs, outrightOpen: outrightWindow(day, nowMs, opts).open,
    sessionEndMs: start + (SLOTS - k) * L * 1000,
  };
}

/** the bet window of match slot g: open during its preview, locked from the walkout on */
export function betWindowOf(g, nowMs = Date.now(), opts = {}) {
  const st = slotStartAt(g, nowMs, opts), phases = phasesOf(opts, fromG(g).day);
  const openAt = st, lockAt = st + lockOff(phases) * 1000;
  return { open: nowMs >= openAt && nowMs < lockAt, openAt, lockAt, t: (nowMs - st) / 1000, now: nowMs };
}
/** when slot g's result is announced (page clock ms) */
export function revealAtOf(g, nowMs = Date.now(), opts = {}) {
  const day = fromG(g).day;
  return slotStartAt(g, nowMs, opts) + (postOff(phasesOf(opts, day)) + announceAt(opts, day)) * 1000;
}
/** has slot g's result been announced (schedule bound)? */
export const isRevealedG = (g, nowMs = Date.now(), opts = {}) => nowMs >= revealAtOf(g, nowMs, opts);

/**
 * The tournament outright of a day: open from 11:00 UTC to the session start, then during every match preview (it is
 * re-priced after each result; closed while a match is on court so the live score can't be bet against a stale price),
 * locked for good when the Final walks out. Dev cycle clock: open in every preview of that day, opening 'one slot early'.
 * -> { open, openAt, lockAt, t (s since the outright opened: the crowd-price clock), now, final }
 */
export function outrightWindow(day, nowMs = Date.now(), opts = {}) {
  const phases = phasesOf(opts, day), L = slotLen(opts);
  const s0 = slotStartAt(gOf(day, 0), nowMs, opts);
  const openAt = isCycle(opts) ? s0 - L * 1000 : s0 - (OPEN_H - OUTRIGHT_OPEN_H) * 3600e3;
  const finalLock = slotStartAt(gOf(day, FINAL_SLOT), nowMs, opts) + lockOff(phases) * 1000;
  const t = (nowMs - openAt) / 1000;
  if (nowMs < openAt || nowMs >= finalLock) return { open: false, openAt, lockAt: finalLock, t, now: nowMs };
  if (nowMs < s0) return { open: true, openAt, lockAt: s0 + lockOff(phases) * 1000, t, now: nowMs, pre: true };
  const k = Math.floor((nowMs - s0) / (L * 1000));
  const st = s0 + k * L * 1000, lock = st + lockOff(phases) * 1000;
  return { open: nowMs < lock, openAt, lockAt: lock, t, now: nowMs, k };
}

/** the slots of a day with their start times (page clock): [{ g, k, key, round, startMs }] */
export function daySlots(day, nowMs = Date.now(), opts = {}) {
  const out = [];
  for (let k = 0; k < SLOTS; k++) { const g = gOf(day, k); out.push({ g, k, key: keyOf(day, k), round: ROUND_OF(k), startMs: slotStartAt(g, nowMs, opts) }); }
  return out;
}
