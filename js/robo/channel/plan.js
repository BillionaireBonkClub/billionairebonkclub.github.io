// ROBO ARENA channel: who fights in each slot (matchmaking), the season context (builds, crew notes, ratings), and the
// slot args the sim runs. Isomorphic (browser + Node API functions), deterministic: seeded Rng only, plain arithmetic
// weights (no Math.exp / trig), so the server and every browser agree on every slot.
//
//  - mode mix per slot ~50% 1v1 / 25% 2v2 / 25% ffa4 (seeded from season + slot);
//  - the last slot of the day = the CHAMPIONSHIP: ffa4 between the top 4 of the season standings (slots 0..286);
//  - no robot fights within 2 slots of its last fight; appearances are spread evenly; opponents lean to close ratings
//    (the season-start ratings, fixed for the day, so the whole day's card is known in advance);
//  - 2v2 teams are split to balance the summed ratings.
// v2: matchmaking is frozen with engine r1's rng / roster / arena ids, so no later engine can change a past day's card.
import { Rng } from '../engines/r1/rng.js';
import { ROSTER } from '../engines/r1/roster.js';
import { ARENA_IDS } from '../engines/r1/arena.js';
import { engineFor, engineVersionFor } from '../engine.js';
import { SLOTS_PER_DAY, CHAMPIONSHIP_SLOT, MATCH_SECS, keyOf, gOf } from './schedule.js';

export const IDS = ROSTER.map(r => r.id);
const close = (d) => 1 / (1 + (d / 120) * (d / 120)); // rating closeness weight (rational, platform-exact)

/**
 * The whole day's card (slot 0..287), memoised per season + ratings. ratings: { id: Elo } (season-start).
 * -> [{ slot, mode, robots, teams, arena, seed, championship }] (the championship entry has robots: null; see slotArgs)
 */
const planMemo = new Map();
export function dayPlan(season, ratings = {}) {
  const mk = season + '|' + IDS.map(id => Math.round(ratings[id] ?? 1500)).join(',');
  if (planMemo.has(mk)) return planMemo.get(mk);
  const R = (id) => ratings[id] ?? 1500;
  const count = Object.fromEntries(IDS.map(id => [id, 0]));
  const plan = [];
  let prev1 = [], prev2 = [];
  for (let slot = 0; slot < SLOTS_PER_DAY; slot++) {
    const rng = new Rng(`robo-plan/${season}/${slot}`);
    const seed = `robo:${season}:${slot}`;
    const arena = ARENA_IDS[rng.int(0, ARENA_IDS.length - 1)];
    if (slot === CHAMPIONSHIP_SLOT) { plan.push({ slot, mode: 'ffa4', robots: null, teams: [0, 1, 2, 3], arena, seed, championship: true }); continue; }
    const u = rng.next();
    const mode = u < 0.5 ? '1v1' : u < 0.75 ? '2v2' : 'ffa4';
    const n = mode === '1v1' ? 2 : 4;
    const busy = new Set([...prev1, ...prev2]);
    let pool = IDS.filter(id => !busy.has(id));
    if (pool.length < n) pool = IDS.filter(id => !prev1.includes(id)); // (never with 12 robots; kept as a guard)
    // anchor: the robot that has fought least so far (weighted, seeded)
    const maxC = Math.max(...pool.map(id => count[id]));
    const anchor = pool[rng.weightedIndex(pool.map(id => { const k = maxC - count[id] + 1; return k * k * k; }))];
    const chosen = [anchor];
    while (chosen.length < n) {
      const rest = pool.filter(id => !chosen.includes(id));
      const mean = chosen.reduce((a, id) => a + R(id), 0) / chosen.length;
      const w = rest.map(id => { const k = maxC - count[id] + 1; return close(R(id) - mean) * k * k; });
      chosen.push(rest[rng.weightedIndex(w)]);
    }
    let robots = chosen, teams;
    if (mode === '2v2') {
      // the most balanced of the 3 splits (ties: seeded)
      const [a, b, c, d] = chosen;
      const splits = [[a, b, c, d], [a, c, b, d], [a, d, b, c]];
      const gap = splits.map(s => Math.abs(R(s[0]) + R(s[1]) - R(s[2]) - R(s[3])));
      const best = Math.min(...gap);
      const ok = splits.filter((s, i) => gap[i] <= best + 1e-9);
      robots = ok[rng.int(0, ok.length - 1)];
      teams = [0, 0, 1, 1];
    } else {
      robots = rng.shuffle(chosen);
      teams = mode === '1v1' ? [0, 1] : [0, 1, 2, 3];
    }
    for (const id of robots) count[id]++;
    prev2 = prev1; prev1 = robots;
    plan.push({ slot, mode, robots, teams, arena, seed, championship: false });
  }
  planMemo.set(mk, plan);
  if (planMemo.size > 8) planMemo.delete(planMemo.keys().next().value);
  return plan;
}

/**
 * The season context (everything fixed at season start). loadPrev(n) -> the season-n data of the API/season fold
 * ({ builds, standings: { robots, order }, finalRatings }) and is only called for season > 1.
 * -> { season, engine, builds, notes, changes, startRatings }
 */
export async function seasonContext(season, loadPrev) {
  const eng = await engineFor(season);
  if (season <= 1) {
    const builds = eng.seasonOneBuilds();
    const startRatings = Object.fromEntries(IDS.map(id => [id, eng.priorRating(id, builds[id])]));
    return { season, engine: eng.version, builds, notes: {}, changes: {}, startRatings };
  }
  const prev = await loadPrev(season - 1);
  if (!prev || !prev.builds || !prev.standings) throw new Error(`season ${season - 1} data unavailable`);
  const { builds, notes, changes } = eng.redesign(prev.builds, prev.standings, 'season:' + season);
  const startRatings = prev.finalRatings || Object.fromEntries(IDS.map(id => [id, eng.priorRating(id, builds[id])]));
  return { season, engine: eng.version, builds, notes, changes, startRatings };
}

/**
 * The sim args of a slot: { key, season, slot, g, mode, robots, teams, arena, seed, secs, championship, builds, engine }.
 * engine = the SLOT's engine (cutover by slot, js/robo/cutover.js), not the season's. r2 slots also need `memory`
 * (attach it from /api/robo/preview or server.slotMemory; the channel worker fetches it itself when missing).
 * top4: the season's top 4 after slot 286 (championship only). Returns null for the championship without it.
 */
export function slotArgs(ctx, slot, top4 = null) {
  const p = dayPlan(ctx.season, ctx.startRatings)[slot];
  const robots = p.championship ? (top4 && top4.length >= 4 ? top4.slice(0, 4) : null) : p.robots;
  if (!robots) return null;
  const builds = {};
  for (const id of robots) if (ctx.builds?.[id]) builds[id] = ctx.builds[id];
  return {
    key: keyOf(ctx.season, slot), season: ctx.season, slot, g: gOf(ctx.season, slot),
    mode: p.mode, robots: robots.slice(), teams: p.teams.slice(), arena: p.arena, seed: p.seed, secs: MATCH_SECS,
    championship: p.championship, builds, engine: engineVersionFor(ctx.season, slot),
  };
}
/** the opts simulateMatch takes (+ engine / season / slot for the worker's routing; r1 ignores the extras) */
export const simOpts = (a) => {
  const o = { mode: a.mode, robots: a.robots, teams: a.teams, arena: a.arena, seed: a.seed, secs: a.secs, builds: a.builds, engine: a.engine || engineVersionFor(a.season, a.slot), season: a.season, slot: a.slot };
  if (a.memory) o.memory = a.memory;
  return o;
};
