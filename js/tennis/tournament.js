// AI SPORTS TENNIS: one tournament per UTC day. 16-player single-elimination draw seeded by rating, 15 matches in the
// 12:00-18:00 UTC session (24-minute slots). Ratings (Elo) carry over day to day. Everything is a pure function of the
// day number (plus data/tennis-snapshot.json as a cache of history). See docs/tennis-api.md.
import { ROSTER, getPlayer, overall } from './roster.js';
import { simulateMatch } from './sim/match.js';
import { simulateMatch as simulateT1 } from './engines/t1/sim/match.js';
import { summarize } from './summary.js';
import { summarize as summarizeT1 } from './engines/t1/summary.js';
import { pow10, clamp, r2 } from './dmath.js';
import { initialCareer, foldCareerDay, conditionsOf, rankTable, careerView, injuryOn } from './career.js';
import { coachFor } from './coaches.js';
import { planFor } from './sim/brain.js';
import { CAL } from './engines/t1/odds-cal.js';   // day-1 priors are fixed forever (t1 calibration)

// ---------------------------------------------------------------- calendar
export const DAY1_MS = Date.UTC(2026, 11, 5);   // day 1 = 5 Dec 2026
export const DAY_MS = 86400000;
export const SESSION_OPEN_H = 12, SESSION_CLOSE_H = 18;
export const SLOT_SECS = 1440, SLOTS = 15;
export const PHASES = Object.freeze([
  { id: 'preview', secs: 180 }, { id: 'walkout', secs: 30 }, { id: 'match', secs: 1080 }, { id: 'post', secs: 150 },
]);
// v2 days (engine t2, day 2+): the show around each match (TSHOW's schedule v2). Same 24-minute slot.
export const PHASES_V2 = Object.freeze([
  { id: 'backstage', secs: 90 }, { id: 'desk', secs: 90 }, { id: 'walkout', secs: 30 }, { id: 'match', secs: 960 }, { id: 'post', secs: 270 },
]);
export const V2_FROM_DAY = 2;
export function phasesFor(day) { return day >= V2_FROM_DAY ? PHASES_V2 : PHASES; }
export const ROUNDS = ['R16', 'R16', 'R16', 'R16', 'R16', 'R16', 'R16', 'R16', 'QF', 'QF', 'QF', 'QF', 'SF', 'SF', 'F'];

export function dayOf(ms) { return Math.floor((ms - DAY1_MS) / DAY_MS) + 1; }
export function dayStartMs(day) { return DAY1_MS + (day - 1) * DAY_MS; }
export function sessionOpenMs(day) { return dayStartMs(day) + SESSION_OPEN_H * 3600000; }
export function slotStartMs(day, slot) { return sessionOpenMs(day) + slot * SLOT_SECS * 1000; }
export function slotRound(slot) { return ROUNDS[slot]; }
export function slotFeeders(slot) {
  if (slot < 8) return null;
  if (slot < 12) { const k = slot - 8; return [2 * k, 2 * k + 1]; }
  if (slot < 14) { const k = slot - 12; return [8 + 2 * k, 9 + 2 * k]; }
  return [12, 13];
}

// ---------------------------------------------------------------- engines per day (the season rule)
// Sync table (tournament history must be computable synchronously). When the sim changes after go-live, freeze the
// current files under js/tennis/engines/<v>/ and add a row here + in engine.js. Never edit an old row.
const SIMS = [{ from: 1, simulateMatch: simulateT1, summarize: summarizeT1 }, { from: 2, simulateMatch, summarize }];
function rowFor(day) { let r = SIMS[0]; for (const s of SIMS) if (s.from <= day) r = s; return r; }
export function simFor(day) { return rowFor(day).simulateMatch; }
export function summarizeFor(day) { return rowFor(day).summarize; }

// ---------------------------------------------------------------- ratings
export const ELO_K = 24, ELO_SCALE = 400;
const MEAN_OVR = ROSTER.reduce((a, p) => a + overall(p), 0) / ROSTER.length;
// day-1 ratings: the calibrated Bradley-Terry strengths (tools/tennis/calibrate.mjs), else an attribute formula
export function priorRating(p) {
  const id = typeof p === 'string' ? p : p.id;
  if (CAL.prior && CAL.prior[id] != null) return CAL.prior[id];
  return Math.round((1500 + (overall(getPlayer(p)) - MEAN_OVR) * 14) * 10) / 10;
}
export function expected(ra, rb) { return 1 / (1 + pow10((rb - ra) / ELO_SCALE)); }
function applyElo(R, a, b, aWon) {
  const d = ELO_K * ((aWon ? 1 : 0) - expected(R[a], R[b]));
  R[a] = Math.round((R[a] + d) * 10) / 10; R[b] = Math.round((R[b] - d) * 10) / 10;
}

// ---------------------------------------------------------------- history state
// state after day d: { day, ratings, sitOut: [ids who sat out day d], notes: {a: {b: scouting}}, champions: {day: id} }
const stateCache = new Map();   // day -> state after that day
const dayCache = new Map();     // day -> { draw, summaries[15] }
let snapshot = null;

function initialState() {
  const ratings = {};
  for (const p of ROSTER) ratings[p.id] = priorRating(p);
  return { day: 0, ratings, sitOut: [], notes: {}, champions: {}, career: initialCareer() };
}
function cloneState(s) {
  const notes = {};
  for (const a of Object.keys(s.notes)) notes[a] = { ...s.notes[a] };
  return { day: s.day, ratings: { ...s.ratings }, sitOut: s.sitOut.slice(), notes, champions: { ...s.champions }, career: s.career };
}

// the published history cache (tools/tennis/build-snapshot.mjs); the channel fetches it once and calls loadSnapshot
export const HAS_SNAPSHOT = true;
export const SNAPSHOT_URL = '/data/tennis-snapshot.json';
// snapshot: built by tools/tennis/build-snapshot.mjs. { v, engine, upTo, state, days: { [day]: { draw, results } } }
export function loadSnapshot(json) {
  if (!json || !json.state || !json.state.career) return;   // (pre-v2 snapshots have no careers: compute instead)
  snapshot = json;
  stateCache.set(json.upTo, json.state);
  if (json.days) for (const d of Object.keys(json.days)) {
    const dd = json.days[d];
    if (dd && dd.results && dd.results.length === SLOTS) dayCache.set(+d, { draw: dd.draw, summaries: dd.results });
  }
}
export function snapshotInfo() { return snapshot ? { upTo: snapshot.upTo, engine: snapshot.engine } : null; }

export function stateAfter(day) {
  if (day <= 0) return initialState();
  if (stateCache.has(day)) return stateCache.get(day);
  // find the latest cached day before
  let d0 = day - 1;
  while (d0 > 0 && !stateCache.has(d0)) d0--;
  let s = d0 > 0 ? stateCache.get(d0) : initialState();
  for (let d = d0 + 1; d <= day; d++) {
    const { draw, summaries } = runDay(d, s);
    const n = cloneState(s);
    for (const sm of summaries) {
      const [a, b] = sm.players;
      applyElo(n.ratings, a, b, sm.winner === 0);
      n.notes[a] = n.notes[a] || {}; n.notes[b] = n.notes[b] || {};
      n.notes[a][b] = sm.scouting[0]; n.notes[b][a] = sm.scouting[1];
    }
    n.day = d; n.sitOut = draw.sittingOut.slice();
    n.champions[d] = summaries[SLOTS - 1].players[summaries[SLOTS - 1].winner];
    n.career = foldCareerDay(s.career, d, summaries, n.ratings, n.notes);
    stateCache.set(d, n);
    s = n;
  }
  return s;
}
export function ratingsBefore(day) { return { ...stateAfter(day - 1).ratings }; }
export function ratingsAfter(day) { return { ...stateAfter(day).ratings }; }
export function champion(day) { return stateAfter(day).champions[day] || null; }

// ---------------------------------------------------------------- the draw
const BRACKET = [1, 16, 8, 9, 5, 12, 4, 13, 3, 14, 6, 11, 7, 10, 2, 15];
function drawFrom(day, prev) {
  if (day >= V2_FROM_DAY) return drawV2(day, prev);
  const R = prev.ratings;
  const byRating = (a, b) => (R[b] - R[a]) || (a < b ? -1 : 1);
  const all = ROSTER.map((p) => p.id);
  // everyone who sat out yesterday plays today; the rest of the field = the best rated of the others
  const must = prev.sitOut.filter((id) => R[id] != null);
  const others = all.filter((id) => !must.includes(id)).sort(byRating);
  const entrantsSet = must.concat(others.slice(0, 16 - must.length));
  const seeded = entrantsSet.slice().sort(byRating);
  const seeds = {};
  seeded.forEach((id, k) => { seeds[id] = k + 1; });
  const entrants = BRACKET.map((s) => seeded[s - 1]);
  const sittingOut = all.filter((id) => !entrantsSet.includes(id)).sort();
  const ratings = {};
  for (const id of all) ratings[id] = R[id];
  return { day, entrants, seeds, sittingOut, ratings };
}
// v2 draw: injured-out players withdraw first; yesterday's fit sit-outs play; the rest of the 16 = best ranked fit players;
// seeds by ranking (points, Elo breaks ties)
function drawV2(day, prev) {
  const R = prev.ratings;
  const all = ROSTER.map((p) => p.id);
  const table = rankTable(prev.career, R);
  const rk = {}; for (const row of table) rk[row.id] = row.rank;
  const byRank = (a, b) => rk[a] - rk[b];
  const withdrawn = all.filter((id) => { const j = injuryOn(prev.career.p[id], day); return j && j.severity === 'out'; }).sort();
  let fit = all.filter((id) => !withdrawn.includes(id));
  if (fit.length < 16) fit = fit.concat(withdrawn.slice(0, 16 - fit.length));   // never short of a field (play hurt)
  const must = prev.sitOut.filter((id) => fit.includes(id)).sort(byRank).slice(0, 16);
  const others = fit.filter((id) => !must.includes(id)).sort(byRank);
  const entrantsSet = must.concat(others.slice(0, 16 - must.length));
  const seeded = entrantsSet.slice().sort(byRank);
  const seeds = {};
  seeded.forEach((id, k) => { seeds[id] = k + 1; });
  const entrants = BRACKET.map((s) => seeded[s - 1]);
  const sittingOut = all.filter((id) => !entrantsSet.includes(id)).sort();
  const ratings = {};
  for (const id of all) ratings[id] = R[id];
  return { day, entrants, seeds, sittingOut, ratings, withdrawn: withdrawn.filter((id) => !entrantsSet.includes(id)), ranks: rk };
}
export function dayDraw(day) { return drawFrom(day, stateAfter(day - 1)); }

function brainsFor(prev, a, b) {
  const na = prev.notes[a] && prev.notes[a][b], nb = prev.notes[b] && prev.notes[b][a];
  return na || nb ? [na || null, nb || null] : null;
}
export function matchSeed(day, slot, a, b) { return `tennis:${day}:${slot}:${a}:${b}`; }

// run (or fetch) a whole day: draw + 15 summaries
function runDay(day, prev) {
  if (dayCache.has(day)) return dayCache.get(day);
  const draw = drawFrom(day, prev);
  const sim = simFor(day);
  const winners = [];
  const summaries = [];
  for (let slot = 0; slot < SLOTS; slot++) {
    const args = argsFrom(day, slot, draw, winners, prev, summaries);
    const md = sim(args);
    const sm = summarizeFor(day)(md);
    sm.slot = slot;
    summaries.push(sm);
    winners[slot] = md.players[md.result.winner];
  }
  const out = { draw, summaries };
  dayCache.set(day, out);
  return out;
}
function argsFrom(day, slot, draw, winners, prev, daySums) {
  let a, b;
  if (slot < 8) { a = draw.entrants[2 * slot]; b = draw.entrants[2 * slot + 1]; }
  else { const f = slotFeeders(slot); a = winners[f[0]]; b = winners[f[1]]; }
  // higher seed listed first
  if (draw.seeds[b] < draw.seeds[a]) { const t = a; a = b; b = t; }
  const args = { p1: a, p2: b, seed: matchSeed(day, slot, a, b), format: 'fast4', day, round: ROUNDS[slot], slot, brains: brainsFor(prev, a, b) };
  if (day >= V2_FROM_DAY) {
    args.cond = [condFor(day, a, prev, daySums, draw), condFor(day, b, prev, daySums, draw)];
    const h = prev.career.p[a].h2h[b];
    args.h2h = h ? { meetings: h[0] + h[1], w: [h[0], h[1]], last: { day: h[2], round: h[3], winner: h[4] ? 0 : 1, score: h[5] } } : { meetings: 0, w: [0, 0], last: null };
  }
  return args;
}
// what a player brings into a match: the career conditions for the day + legs used in earlier rounds today
function condFor(day, id, prev, daySums, draw) {
  const c = conditionsOf(prev.career, id, day);
  let load = 0;
  for (const s of daySums || []) {
    const k = s.players.indexOf(id);
    if (k >= 0) load += s.points / 300 * (1.45 - c.attrs.stamina / 100);
  }
  c.fatigue = r2(clamp(c.fatigue + load * 0.6, 0, 1));
  if (draw && draw.seeds) c.seed = draw.seeds[id] || null;
  return c;
}

// matchArgs(day, slot): the simulateMatch opts for that slot (runs the feeder matches of the same day if needed)
export function matchArgs(day, slot) {
  const prev = stateAfter(day - 1);
  const draw = drawFrom(day, prev);
  const winners = [];
  let res = [];
  if (slot >= 8) {
    res = runDay(day, prev).summaries.slice(0, slot);
    for (let k = 0; k < slot; k++) winners[k] = res[k].players[res[k].winner];
  }
  return argsFrom(day, slot, draw, winners, prev, res);
}
// all 15 summaries of the day (the channel must gate what it shows by the clock + reveal)
export function dayResults(day) { return runDay(day, stateAfter(day - 1)).summaries; }
// the full MatchData of a slot (recomputed; ~10-40 ms)
export function matchData(day, slot) { return simFor(day)(matchArgs(day, slot)); }
// bracket view: per slot { slot, round, p1, p2, winner? } with results only for slots < upToSlot (reveal gating helper)
export function bracket(day, upToSlot = 0) {
  const prev = stateAfter(day - 1);
  const draw = drawFrom(day, prev);
  const res = upToSlot > 0 ? runDay(day, prev).summaries : [];
  const out = [];
  for (let slot = 0; slot < SLOTS; slot++) {
    let p1 = null, p2 = null;
    if (slot < 8) { p1 = draw.entrants[2 * slot]; p2 = draw.entrants[2 * slot + 1]; if (draw.seeds[p2] < draw.seeds[p1]) { const t = p1; p1 = p2; p2 = t; } }
    else {
      const f = slotFeeders(slot);
      const w = (k) => (k < upToSlot ? res[k].players[res[k].winner] : null);
      p1 = w(f[0]); p2 = w(f[1]);
      if (p1 && p2 && draw.seeds[p2] < draw.seeds[p1]) { const t = p1; p1 = p2; p2 = t; }
    }
    const done = slot < upToSlot;
    out.push({ slot, round: ROUNDS[slot], p1, p2, seeds: [p1 ? draw.seeds[p1] : null, p2 ? draw.seeds[p2] : null],
      winner: done ? res[slot].players[res[slot].winner] : null, score: done ? res[slot].score : null });
  }
  return out;
}
export { getPlayer };
export { coachFor, coachFor as coachOf, getCoach, COACHES } from './coaches.js';


// ---------------------------------------------------------------- careers (v2 API, docs/tennis-api.md "Careers")
// All derived from results. "after day d" includes day d's results + the training/injury roll that follows.
export function careerAt(day) {
  const s = stateAfter(Math.max(0, day));
  return { day: s.day, players: s.career.p, rankings: rankingsOf(s) };
}
function rankingsOf(s) {
  const t = rankTable(s.career, s.ratings);
  const prev = s.day > 0 ? stateAfter(s.day - 1) : null;
  const pr = {};
  if (prev) for (const row of rankTable(prev.career, prev.ratings)) pr[row.id] = row.rank;
  return t.map((row) => ({ ...row, move: prev ? pr[row.id] - row.rank : 0 }));
}
// the career going INTO day `day` (= after day - 1), every player as a CareerView, + rankings: what the show needs pre-match
export function careerBefore(day) {
  const s = stateAfter(Math.max(0, day - 1));
  const players = {};
  for (const id of Object.keys(s.career.p)) players[id] = careerView(s.career, id, s.ratings);
  return { day, players, rankings: rankingsOf(s) };
}
export function rankings(day) { return rankingsOf(stateAfter(Math.max(0, day))); }
export function playerCareer(id, day) { const s = stateAfter(Math.max(0, day)); return careerView(s.career, id, s.ratings); }
export function trainingLog(id, day) { return stateAfter(Math.max(0, day)).career.p[id].training.slice(); }
export function conditionsFor(day, id) { return conditionsOf(stateAfter(day - 1).career, id, day); }
export function withdrawals(day) {
  if (day < V2_FROM_DAY) return [];
  const prev = stateAfter(day - 1);
  const d = drawFrom(day, prev);
  return (d.withdrawn || []).map((id) => ({ id, injury: conditionsOf(prev.career, id, day).injury }));
}
export function champions(upToDay) {
  const out = [];
  for (let d = 1; d <= upToDay; d++) {
    const f = runDay(d, stateAfter(d - 1)).summaries[SLOTS - 1];
    out.push({ day: d, id: f.players[f.winner], runnerUp: f.players[1 - f.winner], score: f.score });
  }
  return out;
}

// pre-match data for the show (no spoilers of this match; later-round slots need their feeders, which the channel
// only shows after they are revealed)
export function matchPreview(day, slot) {
  const prev = stateAfter(day - 1);
  const args = matchArgs(day, slot);
  const ids = [args.p1, args.p2];
  const cond = args.cond || ids.map((id) => conditionsOf(prev.career, id, day));
  const coaches = ids.map((id) => coachFor(id));
  const brains = args.brains || [null, null];
  const plans = [0, 1].map((k) => planFor(withAttrs(ids[k], cond[k]), withAttrs(ids[1 - k], cond[1 - k]), brains[k], cond[k], coaches[k]));
  const careers = ids.map((id) => careerView(prev.career, id, prev.ratings));
  const h = prev.career.p[ids[0]].h2h[ids[1]];
  const h2h = h ? { meetings: h[0] + h[1], w: [h[0], h[1]], last: { day: h[2], round: h[3], winner: h[4] ? ids[0] : ids[1], score: h[5] }, rivalry: h[0] + h[1] >= 3 && Math.abs(h[0] - h[1]) <= 2 }
    : { meetings: 0, w: [0, 0], last: null, rivalry: false };
  const draw = drawFrom(day, prev);
  let odds = null;
  try { odds = ODDS && ODDS.matchOdds ? ODDS.matchOdds(ids[0], ids[1], { day }) : null; } catch (e) { odds = null; }
  const pw = odds ? odds.p1Win : expected(prev.ratings[ids[0]], prev.ratings[ids[1]]);
  const fav = pw >= 0.5 ? 0 : 1;
  const story = [];
  if (h2h.meetings === 0) story.push('first_meeting'); else story.push('rematch');
  if (h2h.rivalry) story.push('rivalry');
  if (h2h.last && h2h.last.day === day - 1) story.push('revenge');
  if (prev.champions[day - 1] && ids.includes(prev.champions[day - 1])) story.push('title_defence');
  careers.forEach((c) => { if (c.streak >= 4) story.push('win_streak'); if (c.streak <= -3) story.push('losing_streak'); });
  cond.forEach((c) => { if (c.injury) story.push('injury_doubt'); if (c.fatigue >= 0.45) story.push('tired_legs'); if (c.phase === 'rising') story.push('rising_star'); if (c.phase === 'declining') story.push('veteran'); });
  if (ids.some((id) => draw.seeds[id] === 1)) story.push('top_seed');
  if (Math.min(pw, 1 - pw) < 0.33) story.push('underdog');
  if (careers[0].rank && careers[1].rank && Math.abs(careers[0].rank - careers[1].rank) === 1) story.push('ranking_swap');
  return { day, slot, round: ROUNDS[slot], players: ids, seeds: [draw.seeds[ids[0]] || null, draw.seeds[ids[1]] || null], cond, plans,
    coaches: coaches.map((c) => c.id), careers, h2h, odds: odds ? { p1Win: odds.p1Win, p2Win: odds.p2Win } : { p1Win: r2(pw), p2Win: r2(1 - pw) },
    favourite: fav, storylines: [...new Set(story)] };
}
function withAttrs(id, c) { const p = getPlayer(id); return c && c.attrs ? { ...p, attrs: { ...p.attrs, ...c.attrs } } : p; }
// odds are injected by odds.js (avoids an import cycle at module load)
let ODDS = null;
export function _setOdds(m) { ODDS = m; }

// post-match data (SPOILER: after the reveal only)
const COACH_STAT = {
  serve: (st) => ({ paid: st.aces >= 3 || st.firstPct >= 64, stat: `${st.aces} aces, ${st.firstPct}% first serves` }),
  serve_accuracy: (st) => ({ paid: st.firstPct >= 62 && st.dfs <= 2, stat: `${st.firstPct}% first serves, ${st.dfs} double faults` }),
  return: (st, so) => ({ paid: so.servePts && st.returnPtsWon / so.servePts >= 0.4, stat: `${st.returnPtsWon}/${so.servePts} return points` }),
  net: (st) => ({ paid: st.netPts >= 6 && st.netWon / st.netPts >= 0.65, stat: `${st.netWon}/${st.netPts} at the net` }),
  touch: (st) => ({ paid: st.winners >= 8, stat: `${st.winners} winners` }),
  forehand: (st) => ({ paid: st.winners >= st.ues, stat: `${st.winners} winners, ${st.ues} errors` }),
  backhand: (st) => ({ paid: st.ues <= 10, stat: `${st.ues} unforced errors` }),
  mental: (st) => ({ paid: st.bpFaced >= 2 && st.bpSaved / st.bpFaced >= 0.6, stat: `${st.bpSaved}/${st.bpFaced} break points saved` }),
  fitness: (st) => ({ paid: st.distance >= 450, stat: `${st.distance} m covered` }),
  movement: (st) => ({ paid: st.distance >= 450, stat: `${st.distance} m covered` }),
};
export function matchReport(day, slot) {
  const prev = stateAfter(day - 1);
  const md = matchData(day, slot);
  const W = md.result.winner, ids = md.players, w = ids[W], l = ids[1 - W];
  const R = prev.ratings;
  const upset = R[w] < R[l];
  const h = prev.career.p[ids[0]].h2h[ids[1]] || [0, 0];
  const h2hAfter = { w: [h[0] + (W === 0 ? 1 : 0), h[1] + (W === 1 ? 1 : 0)], meetings: h[0] + h[1] + 1 };
  let next = null;
  if (slot < SLOTS - 1) {
    let ns = -1, other = -1;
    for (let k = 8; k < SLOTS; k++) { const f = slotFeeders(k); if (f[0] === slot) { ns = k; other = f[1]; } else if (f[1] === slot) { ns = k; other = f[0]; } }
    let opp = null;
    if (other < slot) { const res = runDay(day, prev).summaries[other]; opp = res.players[res.winner]; }
    next = { slot: ns, opponent: opp };
  }
  const cond = md.cond || [null, null];
  const c = cond[W];
  let coachCredit = null;
  if (c && c.focus && COACH_STAT[c.focus]) {
    const x = COACH_STAT[c.focus](md.stats[W], md.stats[1 - W]);
    coachCredit = { coach: coachFor(w).id, focus: c.focus, paid: !!x.paid, stat: x.stat };
  }
  return { day, slot, round: md.round, winner: w, loser: l, score: md.result.score, upset,
    eloDelta: r2(ELO_K * (1 - expected(R[w], R[l]))), post: md.post || null, cond, h2hAfter, next, coachCredit,
    rankBefore: [prev.career.p[ids[0]].rank, prev.career.p[ids[1]].rank] };
}
