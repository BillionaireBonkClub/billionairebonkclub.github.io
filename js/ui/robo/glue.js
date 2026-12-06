// Robo Arena <-> the shared site: registers the sport with the reveal gating / bet card (js/ui/reveal.js), settles old
// robo bets (summary from the API, else a local worker sim), and tells the user how they did once Vince has announced.
// MMA bets are never touched here (robo bets carry sport: 'robo' and a string key 'r<season>:<slot>').
import { registerSport } from '../reveal.js';
import { walletHistory, betLabel } from '../api.js';
import { settleSport } from '../../sim/wallet.js';
import { parseKey } from '../../robo/channel/schedule.js';
import { settleRobo } from '../../robo/channel/markets.js';
import { rstate, revealAtOf, slotStartAt, S } from './clock.js';
import { summaryOf } from './data.js';
import { toast, fmtInt } from '../util.js';
import * as sfx from '../../audio/sfx.js';

export const OWNS = (k) => typeof k === 'string' && /^r\d+:\d+$/.test(k);
export const tagOf = (k) => { const p = parseKey(k); return p ? `S${p.season} #${p.slot + 1}` : k; };
let shellRef = null;

const known = new Map(); // key -> ms of Vince's winner line, registered by the live page (the show's onReveal)
export function noteRevealRobo(k, ms) { known.set(k, ms); while (known.size > 20) known.delete(known.keys().next().value); }
/** the reveal moment of a robo match: Vince's winner line when the live page heard it, else the schedule's bound */
export const revealMsRobo = (k) => { const p = parseKey(k); return p ? (known.get(k) ?? revealAtOf(p.g)) : null; };
export function isRevealedRobo(k, now = Date.now()) {
  const p = parseKey(k); if (!p) return true;
  const s = rstate(now);
  if (p.g < s.g) return true;
  if (p.g > s.g) return false;
  return now >= revealMsRobo(k);
}

function groups(bets, now) {
  const s = rstate(now);
  const by = new Map();
  for (const b of bets) { if (!by.has(b.cycle)) by.set(b.cycle, []); by.get(b.cycle).push(b); }
  const cur = by.has(s.key) ? s.key : null;
  const keys = [...by.keys()].filter(k => k === cur || by.get(k).some(b => b.status === 'open'))
    .sort((a, b) => (a === cur ? -1 : b === cur ? 1 : parseKey(a).g - parseKey(b).g));
  // (no bet on the current match: the last one with bets stays on the card with its result)
  if (!cur) {
    const prev = [...by.keys()].filter(k => parseKey(k).g < s.g).sort((a, b) => parseKey(b).g - parseKey(a).g)[0];
    if (prev && !keys.includes(prev) && parseKey(prev).g >= s.g - 1) keys.unshift(prev);
  }
  return keys.map((k, i) => {
    const p = parseKey(k), bs = by.get(k).slice().sort((a, b) => (a.id || 0) - (b.id || 0));
    const lockAt = slotStartAt(p.g, now) + s.phases[1].start * 1000;
    const L = bs.map(b => betLabel(k, b.marketId, b.outcomeId)).find(x => x?.title) || null;
    return { cycle: k, tag: tagOf(k), bets: bs, locked: now >= lockAt, revealed: isRevealedRobo(k, now) && bs.some(b => b.status !== 'open'),
      live: k === s.key, names: L ? { title: L.title } : null, focus: i === 0 };
  });
}

/** settle a robo match's bets from its summary; the toast + balance bump wait for the reveal */
export function settleKey(key, summary) {
  const before = walletHistory().filter(b => b.sport === 'robo' && b.cycle === key && b.status === 'open');
  if (!before.length) return null;
  let sum;
  try { sum = settleSport('robo', key, (mid) => settleRobo(mid, summary)); } catch (e) { console.warn('[robo] settle failed', key, e); return null; }
  const staked = sum.bets.reduce((a, b) => a + b.pts, 0), won = sum.payout, nWon = sum.won;
  const tell = () => {
    try { (window.__roboTrace = window.__roboTrace || []).push({ k: key + ' toast', at: Date.now() }); } catch {}
    shellRef?.refreshBalance(true); shellRef?.betCard?.refresh(true);
    if (won > staked) { toast(`You won ${fmtInt(won - staked)} PTS`, `${nWon} of ${sum.bets.length} predictions hit on Robo Arena ${tagOf(key)}.`, 'ok', 6000); try { sfx.cashRegister(); } catch {} }
    else if (won > 0) toast('Predictions settled', `${fmtInt(won)} PTS back from ${fmtInt(staked)} staked on Robo Arena ${tagOf(key)}.`, 'info', 5000);
    else toast('Predictions settled', `No luck on Robo Arena ${tagOf(key)}. ${fmtInt(staked)} PTS lost.`, 'bad', 5000);
  };
  const wait = () => {
    if (isRevealedRobo(key)) { tell(); return; }
    const ms = revealMsRobo(key) - Date.now();
    setTimeout(wait, Math.min(60000, Math.max(50, ms + 20)));
  };
  wait();
  return sum;
}

let settling = false;
async function settleOldRobo() {
  if (settling) return; settling = true;
  try {
    const now = Date.now();
    const keys = [...new Set(walletHistory().filter(b => b.sport === 'robo' && b.status === 'open' && OWNS(b.cycle)).map(b => b.cycle))];
    for (const k of keys) {
      const p = parseKey(k);
      if (!isRevealedRobo(k, now)) continue; // not announced yet (the live page settles the current match itself)
      try { const s = await summaryOf(k); if (s) settleKey(k, s); } catch (e) { console.warn('[robo] settle', k, e?.message || e); }
    }
  } catch (e) { console.warn('[robo] settle', e); }
  settling = false;
}

export function initRobo(shell) {
  shellRef = shell;
  registerSport({
    id: 'robo', label: 'ROBO', owns: OWNS, isRevealed: isRevealedRobo,
    revealMs: revealMsRobo,
    groups, active: () => /^#\/robo/.test(location.hash),
  });
  setTimeout(settleOldRobo, 1500);
  setInterval(settleOldRobo, 15000);
  return { settleKey, isRevealedRobo };
}
export { S };
