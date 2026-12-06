// FROZEN ENGINE t1 (verbatim copy of js/tennis/* at go-live, 5 Dec 2026). Never edit: day 1 results depend on it.
// One engine = everything a tennis day needs from the sim, behind one object. engine.js routes days to engines.
// The director freezes a copy of js/tennis/*.js + js/tennis/sim/ under js/tennis/engines/<version>/; this is its entry.
import { ENGINE_VERSION } from './version.js';
import { simulateMatch, TUNE, FORMAT } from './sim/match.js';
import { summarize, foldDay } from './summary.js';
import { matchOdds, outrightOdds, servePoint, holdProb } from './odds.js';
import { ROSTER, STYLES, getPlayer, overall } from './roster.js';
import { COURT, serviceBox } from './sim/court.js';

export const engine = Object.freeze({
  version: ENGINE_VERSION,
  simulateMatch, summarize, foldDay, matchOdds, outrightOdds, servePoint, holdProb,
  ROSTER, STYLES, getPlayer, overall, COURT, serviceBox, TUNE, FORMAT,
});
export default engine;
