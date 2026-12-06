// Tennis <-> the shared site: registers the sport with the reveal gating / bet card (js/ui/reveal.js), settles old tennis
// bets (the deterministic day simulated in the worker), and tells the user how they did once Vince has announced.
// MMA and Robo bets are never touched (tennis bets carry sport: 'tennis' and a string key 't<day>:<k>' / 't<day>:out').
import { registerSport } from '../reveal.js';
import { walletHistory, betLabel } from '../api.js';
import { settleSport } from '../../sim/wallet.js';
import { parseKey, ROUND_LABEL, ROUND_OF, FINAL_SLOT, gOf } from '../../tennis/channel/schedule.js';
import { settleTennis } from '../../tennis/channel/markets.js';
import { tstate, revealAtOf, slotStartAt, outrightWindow, topts, S } from './clock.js';
import { summaryOf, championOf } from './data.js';
import { toast, fmtInt } from '../util.js';
import * as sfx from '../../audio/sfx.js';

export const OWNS = (k) => typeof k === 'string' && /^t\d+:(\d+|out)$/.test(k);
export const tagOf = (k) => { const p = parseKey(k); if (!p) return k; return p.outright ? `Day ${p.day} · Title` : `Day ${p.day} · ${p.k === FINAL_SLOT ? 'Final' : ROUND_OF(p.k) + ' #' + (p.k + 1)}`; };
export const roundName = (k) => ROUND_LABEL[ROUND_OF(k)];
let shellRef = null;

const known = new Map(); // key -> ms of Vince's result line, registered by the live page (the show's onReveal)
export function noteRevealTennis(k, ms) { known.set(k, ms); while (known.size > 30) known.delete(known.keys().next().value); }
/** the reveal moment of a tennis bet key: Vince's line when the live page heard it, else the schedule's bound. The
 *  outright is revealed with the Final. */
export function revealMsTennis(k) {
  const p = parseKey(k); if (!p) return null;
  const mk = p.outright ? `t${p.day}:${FINAL_SLOT}` : k;
  return known.get(mk) ?? revealAtOf(p.g);
}
export function isRevealedTennis(k, now = Date.now()) {
  const p = parseKey(k); if (!p) return true;
  return now >= revealMsTennis(k);
}

function groups(bets, now) {
  const s = tstate(now);
  const by = new Map();
  for (const b of bets) { if (!by.has(b.cycle)) by.set(b.cycle, []); by.get(b.cycle).push(b); }
  const cur = s.open && by.has(s.key) ? s.key : null;
  const keys = [...by.keys()].filter(k => k === cur || by.get(k).some(b => b.status === 'open'))
    .sort((a, b) => (a === cur ? -1 : b === cur ? 1 : parseKey(a).g - parseKey(b).g || (parseKey(a).outright ? 1 : -1)));
  if (!cur) {
    const prev = [...by.keys()].filter(k => !parseKey(k).outright && (!s.open || parseKey(k).g < s.g)).sort((a, b) => parseKey(b).g - parseKey(a).g)[0];
    if (prev && !keys.includes(prev) && (!s.open || parseKey(prev).g >= s.g - 1)) keys.unshift(prev);
  }
  return keys.map((k, i) => {
    const p = parseKey(k), bs = by.get(k).slice().sort((a, b) => (a.id || 0) - (b.id || 0));
    const L = bs.map(b => betLabel(k, b.marketId, b.outcomeId)).find(x => x?.title) || null;
    const phases = S.phasesOf(topts(), p.day);
    const locked = p.outright ? !outrightWindow(p.day, now).open : now >= slotStartAt(p.g, now) + S.phaseOf(phases, 'walkout').start * 1000;
    return { cycle: k, tag: tagOf(k), bets: bs, locked, revealed: isRevealedTennis(k, now) && bs.some(b => b.status !== 'open'),
      live: k === s.key, names: L ? { title: L.title } : null, focus: i === 0 };
  });
}

/** settle a tennis key's bets (summary of a match, or the champion for the outright); toast + bump wait for the reveal */
export function settleKey(key, summary, book = null) {
  const before = walletHistory().filter(b => b.sport === 'tennis' && b.cycle === key && b.status === 'open');
  if (!before.length) return null;
  const p = parseKey(key);
  let sum;
  try {
    sum = settleSport('tennis', key, (mid) => (p.outright ? (mid === 'outright' ? summary.champion : null) : settleTennis(mid, summary, book)));
  } catch (e) { console.warn('[tennis] settle failed', key, e); return null; }
  const staked = sum.bets.reduce((a, b) => a + b.pts, 0), won = sum.payout, nWon = sum.won;
  const tell = () => {
    try { (window.__tennisTrace = window.__tennisTrace || []).push({ k: key + ' toast', at: Date.now() }); } catch {}
    shellRef?.refreshBalance(true); shellRef?.betCard?.refresh(true);
    const what = `Tennis ${tagOf(key)}`;
    if (won > staked) { toast(`You won ${fmtInt(won - staked)} PTS`, `${nWon} of ${sum.bets.length} predictions hit on ${what}.`, 'ok', 6000); try { sfx.cashRegister(); } catch {} }
    else if (won > 0) toast('Predictions settled', `${fmtInt(won)} PTS back from ${fmtInt(staked)} staked on ${what}.`, 'info', 5000);
    else toast('Predictions settled', `No luck on ${what}. ${fmtInt(staked)} PTS lost.`, 'bad', 5000);
  };
  const wait = () => {
    if (isRevealedTennis(key)) { tell(); return; }
    setTimeout(wait, Math.min(60000, Math.max(50, revealMsTennis(key) - Date.now() + 20)));
  };
  wait();
  return sum;
}

let settling = false;
async function settleOldTennis() {
  if (settling) return; settling = true;
  try {
    const now = Date.now();
    const keys = [...new Set(walletHistory().filter(b => b.sport === 'tennis' && b.status === 'open' && OWNS(b.cycle)).map(b => b.cycle))];
    for (const k of keys) {
      if (!isRevealedTennis(k, now)) continue; // not announced yet (the live page settles the current match itself)
      const p = parseKey(k);
      try {
        if (p.outright) { const c = await championOf(p.day); if (c) settleKey(k, { champion: c }); }
        else { const s = await summaryOf(k); if (s) settleKey(k, s); }
      } catch (e) { console.warn('[tennis] settle', k, e?.message || e); }
    }
  } catch (e) { console.warn('[tennis] settle', e); }
  settling = false;
}

export function initTennis(shell) {
  shellRef = shell;
  registerSport({
    id: 'tennis', label: 'TENNIS', owns: OWNS, isRevealed: isRevealedTennis, revealMs: revealMsTennis,
    groups, active: () => /^#\/tennis/.test(location.hash),
  });
  setTimeout(settleOldTennis, 2000);
  setInterval(settleOldTennis, 15000);
  return { settleKey, isRevealedTennis };
}
export { S, gOf };
