// A day's tournament, match by match, memoised (worker or Node). dayDone(day, upto, deps) -> [{ args, summary, md, ms }]
// for k = 0..upto (each later-round match needs the winners of its two feeders). Keeps the last 2 days in memory.
const days = new Map();
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : 0); // timing only; never fed into the sim

export async function dayDone(day, upto, { card, argsFor, simulate, summarizeMd }) {
  if (!days.has(day)) { days.set(day, { slots: [], winners: {} }); while (days.size > 2) days.delete(days.keys().next().value); }
  const D = days.get(day);
  for (let k = 0; k <= Math.min(14, upto); k++) {
    if (D.slots[k]) continue;
    const args = argsFor(card, k, D.winners);
    if (!args) throw new Error(`slot ${k}: players unknown`);
    const t0 = nowMs();
    const md = await simulate(args);
    const summary = summarizeMd(md, args);
    D.winners[k] = summary.winner;
    D.slots[k] = { args, summary, md, ms: nowMs() - t0 };
  }
  return D.slots;
}
