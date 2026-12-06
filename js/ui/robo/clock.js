// The Robo channel's page clock: js/robo/channel/schedule.js + the localhost-only dev params
// ?robocycle=<global slot> ?robooffset=<seconds into it> ?robofast=1 (a 106 s slot, the match at 4x).
import * as S from '../../robo/channel/schedule.js';

const DEV_HOST = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
const qs = new URLSearchParams(location.search);
const loadedAt = Date.now();
export const RDEV = {
  fast: DEV_HOST && qs.get('robofast') === '1',
  cycle: DEV_HOST && qs.has('robocycle') ? parseInt(qs.get('robocycle'), 10) : null,
  offset: DEV_HOST && qs.has('robooffset') ? parseFloat(qs.get('robooffset')) : null,
  noapi: DEV_HOST && qs.get('robonoapi') === '1',
};
const dev = RDEV.fast || RDEV.cycle != null || RDEV.offset != null;
/** the schedule options of this page */
export const ropts = () => (dev ? { fast: RDEV.fast, cycle: RDEV.cycle, offset: RDEV.offset, anchorMs: loadedAt } : {});
export const isDevClock = dev;
export const rstate = (now = Date.now()) => S.getState(now, ropts());
export const slotStartAt = (g, now = Date.now()) => S.slotStartAt(g, now, ropts());
export const revealAtOf = (g, now = Date.now()) => S.revealAtOf(g, now, ropts());
export const betWindowOf = (g, now = Date.now()) => S.betWindowOf(g, now, ropts());
export const upcoming = (n, now = Date.now()) => S.upcoming(n, now, ropts());
export { S };

// The show's programme clock (js/audio/robo-script.js PT): seconds since the match start; preview -75..-15, intro -15..0,
// match 0..180, post 180..225. On the real clock it is slotT - 75; the fast dev clock maps each phase linearly.
const PROG = { preview: [-75, 60], intro: [-15, 15], match: [0, 180], post: [180, 45] };
export function programmeT(s) { const [a, len] = PROG[s.phase]; const P = s.phases[s.phaseIdx]; return a + s.phaseT * (len / P.len); }
/** wall ms (page clock) of programme time pt in the slot whose state is s */
export function wallOfProgramme(s, pt) {
  for (const P of s.phases) { const [a, len] = PROG[P.name]; if (pt <= a + len || P.name === 'post') return s.slotStartMs + (P.start + (pt - a) * (P.len / len)) * 1000; }
  return s.nextSlotMs;
}
