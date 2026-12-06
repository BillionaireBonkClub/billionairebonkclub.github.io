// One engine = everything a season needs from the sim, behind one object. engine.js routes seasons to engines.
// The director freezes a copy of js/robo/*.js under js/robo/engines/<version>/ at deploy; this file is that copy's entry.
import { ENGINE_VERSION } from './version.js';
import { simulateMatch, quickMatch, TUNE } from './sim.js';
import { summarize, foldStandings } from './summary.js';
import { matchOdds, ratingsFrom, priorRating } from './odds.js';
import { redesign, seasonOneBuilds, BUILD_TEAMS, buildWeight } from './teams.js';
import { ROSTER, ARCHETYPES, getRobot } from './roster.js';
import { ARENA_IDS } from './arena.js';

export const engine = Object.freeze({
  version: ENGINE_VERSION,
  simulateMatch, quickMatch, summarize, foldStandings,
  matchOdds, ratingsFrom, priorRating,
  redesign, seasonOneBuilds, buildWeight, BUILD_TEAMS,
  ROSTER, ARCHETYPES, getRobot, ARENA_IDS, TUNE,
});
export default engine;
