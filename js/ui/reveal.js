// The result reveal: nothing on the site may show who won a bout (market settlement, WON/LOST, toasts, 100/0 prices,
// the result card, the scorecard, the balance going up, My bets) before Vince announces it. The announcement moment is
// the start of Vince's winner line in the scripted fight timeline (js/audio/script.js): after the judges' scorecards for
// a decision, after the referee's stoppage call for a finish. The wallet still settles whenever; only the UI waits.
import { getState, getFight, fightStartMs, walletHistory, walletBalance, progOf, breakSecs, roundSecs } from './api.js';
import { buildScript } from '../audio/script.js';
import { scriptOpts } from '../audio/script-opts.js';

const isDec = (R) => ['DEC', 'SPLIT', 'DRAW'].includes(R?.method);
const progCache = new Map(); // cycle -> reveal programme time (s after the round-1 bell)

/** programme time (s after the round-1 bell) at which Vince announces the winner of bout d ({ fight, red, blue, mu, cycle }) */
export function revealProg(d) {
  if (progCache.has(d.cycle)) return progCache.get(d.cycle);
  const F = d.fight, R = F.result || {}, rs = roundSecs(F);
  const end = isDec(R) ? progOf((d.rounds || F.rounds || 3) * rs, breakSecs(), rs) : progOf(F.duration, breakSecs(), rs);
  let pt = null;
  try {
    const ann = buildScript(F, d.red, d.blue, scriptOpts(d)).filter(l => l.speaker === 'vince' && l.kind === 'announce' && l.phase === 'post');
    // the last announce line is the winner (or the draw); the ones before it are the scorecards / the stoppage call
    if (ann.length) pt = ann[ann.length - 1].pt;
  } catch (e) { console.warn('[reveal] script unavailable; using the default announcement time', e); }
  if (pt == null || !Number.isFinite(pt)) pt = end + (isDec(R) ? 20 : 10);
  progCache.set(d.cycle, pt);
  return pt;
}
/** wall-clock ms of the announcement of bout d (on the page's clock) */
export function revealAtMs(d) { return fightStartMs(d.cycle) + revealProg(d) * 1000; }

const known = new Map(); // cycle -> reveal ms, registered by the live page (or My bets) when it loads a bout
export function noteReveal(d) { const ms = revealAtMs(d); known.set(d.cycle, ms); return ms; }
/** has bout `cycle`'s result been announced? Earlier bouts: yes. Later: no. The current bout: once its reveal time passes
 *  (unknown reveal time = not yet: the live page / My bets register it as soon as the fight is loaded). */
export function isRevealed(cycle, now = Date.now()) {
  if (typeof cycle === 'string') { const d = sportOf(cycle); return d ? !!d.isRevealed(cycle, now) : true; } // another sport's key
  const s = getState(now);
  if (cycle < s.cycle) return true;
  if (cycle > s.cycle) return false;
  const ms = known.get(cycle);
  return ms != null && now >= ms;
}
export function revealMsOf(cycle) { if (typeof cycle === 'string') { const d = sportOf(cycle); return d ? d.revealMs(cycle) ?? null : null; } return known.get(cycle) ?? null; }

/* Other sports (Robo Arena): their bets carry a string key ('r<season>:<slot>'), never a bout number. A sport registers
   { id, label, owns(key), isRevealed(key, now), revealMs(key), groups?(bets, now), active?() } so the reveal gating, the
   bet card and My bets treat its bets like MMA's. MMA's numeric bouts never reach these. */
export const SPORTS_EXT = [];
export function registerSport(def) { if (!SPORTS_EXT.some(d => d.id === def.id)) SPORTS_EXT.push(def); }
export function sportOf(key) { return typeof key === 'string' ? SPORTS_EXT.find(d => d.owns(key)) || null : null; }
/** make sure the current bout's announcement time is known (pages without the live player: My bets, the bet card) */
const pending = new Map();
export function ensureReveal(cycle = getState().cycle) {
  // (only needed once a bet of that bout has settled: an open bet hides nothing)
  if (known.has(cycle) || cycle !== getState().cycle || !walletHistory().some(b => b.cycle === cycle && b.status !== 'open')) return Promise.resolve(known.get(cycle) ?? null);
  if (!pending.has(cycle)) pending.set(cycle, getFight(cycle).then(d => noteReveal(d)).catch(e => { console.warn('[reveal] bout', cycle, e?.message || e); return null; }).finally(() => pending.delete(cycle)));
  return pending.get(cycle);
}

/** the wallet history as the UI may show it: a settled bet on a bout not yet announced still looks open (no payout) */
const revMemo = (now) => { const memo = new Map(); return (c) => { if (!memo.has(c)) memo.set(c, isRevealed(c, now)); return memo.get(c); }; };
export function shownHistory(now = Date.now()) {
  const rev = revMemo(now);
  return walletHistory().map(b => (b.status !== 'open' && !rev(b.cycle) ? { ...b, status: 'open', payout: 0, hidden: true } : b));
}
/** the balance as the UI may show it: payouts of bouts not yet announced are held back */
export function shownBalance(now = Date.now()) {
  const rev = revMemo(now);
  let held = 0;
  for (const b of walletHistory()) if (b.status !== 'open' && !rev(b.cycle)) held += b.payout || 0;
  return Math.round((walletBalance() - held) * 100) / 100;
}
