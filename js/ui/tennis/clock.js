// The tennis channel's page clock: js/tennis/channel/schedule.js + the localhost-only dev params
//   ?tencycle=<global slot> ?tenoffset=<seconds into it> ?tenfast=1 (a 216 s slot, the match at 9x): back-to-back slots;
//   ?tenat=<ISO time | ms> the production clock shifted to start at that moment (e.g. 2026-12-05T19:00Z = closed hours).
import * as S from '../../tennis/channel/schedule.js';

const DEV_HOST = typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
const qs = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const loadedAt = Date.now();
const atParam = () => { const v = qs.get('tenat'); if (!v) return null; const n = /^\d+$/.test(v) ? +v : Date.parse(v); return Number.isFinite(n) ? n : null; };
export const TDEV = {
  fast: DEV_HOST && qs.get('tenfast') === '1',
  cycle: DEV_HOST && qs.has('tencycle') ? parseInt(qs.get('tencycle'), 10) : null,
  offset: DEV_HOST && qs.has('tenoffset') ? parseFloat(qs.get('tenoffset')) : null,
  at: DEV_HOST ? atParam() : null,
};
const dev = TDEV.fast || TDEV.cycle != null || TDEV.offset != null || TDEV.at != null;
/** the schedule options of this page */
export const topts = () => (dev ? { fast: TDEV.fast, cycle: TDEV.cycle, offset: TDEV.offset, at: TDEV.at, anchorMs: loadedAt } : {});
export const isDevClock = dev;
export const tstate = (now = Date.now()) => S.getState(now, topts());
export const slotStartAt = (g, now = Date.now()) => S.slotStartAt(g, now, topts());
export const revealAtOf = (g, now = Date.now()) => S.revealAtOf(g, now, topts());
export const betWindowOf = (g, now = Date.now()) => S.betWindowOf(g, now, topts());
export const outrightWindow = (day, now = Date.now()) => S.outrightWindow(day, now, topts());
export const daySlots = (day, now = Date.now()) => S.daySlots(day, now, topts());
/** the latest day whose tournament has started (or the one to show when closed) */
export function currentDay(now = Date.now()) { const s = tstate(now); return s.open ? s.day : s.showDay; }
export { S };

// The show's programme clock (js/audio/tennis-script.js PT / PT2): seconds since the match start.
//   v1: preview -210..-30, walkout -30..0, match 0..1080, post 1080..1230.
//   v2: backstage -210..-120, desk -120..-30, walkout -30..0, match 0..960, post 960..1230.
// Real clock = slotT - 210 (both shapes); the fast clock maps each phase linearly.
export const PROG = { preview: [-210, 180], walkout: [-30, 30], match: [0, 1080], post: [1080, 150] };
export const PROG2 = { backstage: [-210, 90], desk: [-120, 90], walkout: [-30, 30], match: [0, 960], post: [960, 270] };
export const progOf = (s) => (s.ver === 2 ? PROG2 : PROG);
export function programmeT(s) { const [a, len] = progOf(s)[s.phase]; const P = s.phases[s.phaseIdx]; return a + s.phaseT * (len / P.len); }
