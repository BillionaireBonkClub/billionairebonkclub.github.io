// Module worker for the tennis channel: simulates a day's tournament match by match (each match's players come from the
// earlier results), keeps the MatchData in memory, and answers:
//   { id, op: 'day', day, upto } -> { id, card, slots: [{ args, summary, ms }] (k = 0..upto), sim: { real, engine } }
//   { id, op: 'md', day, k }     -> { id, md, summary }
// The page shows a result only after its reveal (the worker computes ahead; nothing leaves the page early).
import { loadSim, dayCard, argsFor, simulate, summarizeMd } from './sim.js';
import { dayDone } from './sim-day.js';

self.onmessage = async (e) => {
  const { id, op, day, upto, k } = e.data || {};
  try {
    const info = await loadSim();
    if (op === 'day') {
      const card = await dayCard(day);
      const slots = await dayDone(day, upto ?? 14, { card, argsFor, simulate, summarizeMd });
      self.postMessage({ id, card, slots: slots.map(s => ({ args: s.args, summary: s.summary, ms: s.ms })), sim: info });
    } else if (op === 'md') {
      const card = await dayCard(day);
      const slots = await dayDone(day, k, { card, argsFor, simulate, summarizeMd });
      const s = slots[k];
      self.postMessage({ id, md: s?.md || null, summary: s?.summary || null, args: s?.args || null, sim: info });
    } else throw new Error('unknown op ' + op);
  } catch (err) {
    self.postMessage({ id, error: String((err && err.stack) || err) });
  }
};
