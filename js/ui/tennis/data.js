// Tennis channel data for the browser: no server. The day's tournament is simulated in a module worker from the day seed
// (js/tennis/channel/worker.js); the page gates every result by the reveal (js/ui/tennis/glue.js isRevealedTennis).
// Books: match markets from the SIM's odds; the outright re-priced from the revealed results only.
import { loadSim, dayCard, argsFor, oddsFor, outrightFor, nameOf, simReal } from '../../tennis/channel/sim.js';
import { buildMarkets, buildOutright } from '../../tennis/channel/markets.js';
import { parseKey, SLOTS, gOf } from '../../tennis/channel/schedule.js';
import { revealAtOf } from './clock.js';

export { loadSim, nameOf, simReal };

/* ---------------- the worker ---------------- */
let worker = null, seq = 0, workerBroken = false;
const pendingW = new Map();
function getWorker() {
  if (worker || workerBroken) return worker;
  try {
    worker = new Worker(new URL('../../tennis/channel/worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const p = pendingW.get(e.data?.id); if (!p) return; pendingW.delete(e.data.id); e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data); };
    worker.onerror = (e) => { console.warn('[tennis] worker error; simulating on the main thread', e.message || e); workerBroken = true; worker = null; for (const p of pendingW.values()) p.reject(new Error('worker failed')); pendingW.clear(); };
  } catch (e) { workerBroken = true; worker = null; }
  return worker;
}
async function mainThread(msg) {
  const { dayDone } = await import('../../tennis/channel/sim-day.js');
  const S = await import('../../tennis/channel/sim.js');
  const sim = await S.loadSim();
  const card = await S.dayCard(msg.day);
  const upto = msg.op === 'md' ? msg.k : msg.upto ?? 14;
  const slots = await dayDone(msg.day, upto, { card, argsFor: S.argsFor, simulate: S.simulate, summarizeMd: S.summarizeMd });
  if (msg.op === 'md') { const s = slots[msg.k]; return { md: s.md, summary: s.summary, args: s.args, sim }; }
  return { card, slots: slots.map(s => ({ args: s.args, summary: s.summary, ms: s.ms })), sim };
}
function ask(msg) {
  const w = getWorker();
  if (!w) return mainThread(msg);
  const id = ++seq;
  return new Promise((resolve, reject) => { pendingW.set(id, { resolve, reject }); w.postMessage({ ...msg, id }); })
    .catch(e => { if (workerBroken) return mainThread(msg); throw e; });
}

/* ---------------- days ---------------- */
const dayMemo = new Map(); // day -> { upto, p }
/** the day's tournament up to slot `upto` (sims + summaries, NOT gated: callers gate by the reveal) */
export function dayData(day, upto = 14) {
  const m = dayMemo.get(day);
  if (m && m.upto >= upto) return m.p;
  const p = ask({ op: 'day', day, upto }).then(r => ({ card: r.card, slots: r.slots, sim: r.sim }));
  dayMemo.set(day, { upto, p });
  p.catch(() => dayMemo.delete(day));
  while (dayMemo.size > 4) dayMemo.delete(dayMemo.keys().next().value);
  return p;
}
/** the draw of a day (no sims) */
export async function cardOf(day) { await loadSim(); return dayCard(day); }
/** a slot's full MatchData (the live page / replays) */
const mdMemo = new Map();
export function matchData(day, k) {
  const key = day + ':' + k;
  if (!mdMemo.has(key)) {
    const p = ask({ op: 'md', day, k });
    mdMemo.set(key, p); p.catch(() => mdMemo.delete(key));
    while (mdMemo.size > 3) mdMemo.delete(mdMemo.keys().next().value);
  }
  return mdMemo.get(key);
}
/** a slot's args without simulating it, when its players are known from revealed results (else null) */
export async function slotArgs(day, k, winners) { await loadSim(); const card = await dayCard(day); return argsFor(card, k, winners); }

/** revealed results of a day at `now`: { winners: { k: id }, summaries: { k: summary }, n (count revealed in order) } */
export async function revealedOf(day, now = Date.now(), { upto = null } = {}) {
  let last = -1;
  for (let k = 0; k < SLOTS; k++) if (now >= revealAtOf(gOf(day, k), now)) last = k; else break;
  if (upto != null) last = Math.min(last, upto);
  if (last < 0) return { winners: {}, summaries: {}, n: 0 };
  const d = await dayData(day, last);
  const winners = {}, summaries = {};
  for (let k = 0; k <= last; k++) { winners[k] = d.slots[k].summary.winner; summaries[k] = d.slots[k].summary; }
  return { winners, summaries, n: last + 1, card: d.card };
}
/** a finished (revealed) match's summary, or null */
export async function summaryOf(key) {
  const p = parseKey(key); if (!p || p.outright) return null;
  if (Date.now() < revealAtOf(p.g)) return null;
  const d = await dayData(p.day, p.k);
  return d.slots[p.k]?.summary || null;
}
/** the day's champion once the Final is revealed, else null */
export async function championOf(day) {
  const s = await summaryOf(`t${day}:14`);
  return s ? s.winner : null;
}

/* ---------------- books ---------------- */
export async function matchBook(args) {
  await loadSim();
  const card = await dayCard(args.day);
  const odds = oddsFor(args, card);
  return { odds, book: buildMarkets(args, odds, nameOf), card };
}
/** the outright book at `now` (re-priced from revealed results only) */
export async function outrightBook(day, now = Date.now()) {
  await loadSim();
  const card = await dayCard(day);
  const rv = await revealedOf(day, now);
  const P = outrightFor(card, rv.winners, rv.n);
  return { book: buildOutright(day, card.draw, P, nameOf), card, n: rv.n, P };
}
