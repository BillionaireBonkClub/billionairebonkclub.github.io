// The persistent CAREER (CONTRACT-V2 §D, CONTRACT-V3, CONTRACT-V4 §1–3): one deterministic chain of fights.
//
// v4 — THE DIVISION. Seasons are UTC days (schedule.js): cycle = (season − 2) × 169 + bout. Season 2 (4 Dec 2026) starts from
// data/season1-final.json (the 14 season-1 brains; learning carries over, Elo ratings kept as seeding, SOVEREIGN champion) plus
// 10 rookies with fresh brains. Every midnight the season rolls: the finished season is archived (champion, finale, final
// table), the table/records/season head-to-heads reset; brains, Elo, the champion and the title history carry over.
// Rounds are 90 s; slot 0 of each 12-bout card is a 5-round main event; the last bout of the day (bout 168) is the
// SEASON FINALE title fight (champion vs the best-ranked non-champion). The belt only changes hands in the finale.
//
//   const car = await loadCareer(cycle, { onProgress })     // browser + Node
//   const car = careerSync(cycle)                            // Node / tools (blocking)
//   car = { cycle, season, brains, records (this season), totals, rankings (champion first, then standings), champion, reign,
//           titleHistory, ratings, history, standings(season?), seasonInfo(), archive(), h2h(a, b), lastFight(id), profileAt(id),
//           storylines(redId, blueId), cardFor(block), fightArgs(cycle), state }
//
// Speed: frames:false fights (~3-4 ms) + learn(). Loading order: data/career-snapshot.json (built by
// tools/build-snapshot.mjs) -> localStorage checkpoint -> simulate forward, yielding every 10 fights.

import { ROSTER, getFighter } from './roster.js';
import { engineFor } from './engine.js';
import { fightSeed } from './fair.js';
import {
  buildCard, CARD, ROUND_SECS, BOUTS_PER_DAY, slotInfo, seasonOf, blockOf, blockStartCycle, blockSize, isFinaleBlock,
  seasonStartMs, seasonStartCycle, finaleCycle, fightStartSec, SEASON_EPOCH_MS, SEASON0, DAY_SECS, roundsFor as schedRounds,
} from './schedule.js';
import { newBrain, learn, profileWith, keyMoments, FOCUS_LABEL } from './brain.js';
import { TECH_NAMES } from './voice.js';
import { HABIT_DESC } from './agent.js';
import { COACH_SEASON, coachOn, getPlans, PlansMissingError } from './coach.js';

export { learn, newBrain, profileWith, keyMoments };
export { COACH_SEASON, coachOn, PlansMissingError };
// CONTRACT-V6 §3: from Season 4 every fight takes both corners' COACH plans as an input. They come from the coach registry
// (js/sim/coach.js setPlans/loadIndex: the host's plans.json, or the chain); a missing plan stops the chain (PlansMissingError)
// rather than simulating a different fight. coachPlansFor(cycle) -> [red, blue] | null (null for seasons < 4).
export function coachPlansFor(cycle) {
  const s = seasonOf(cycle);
  if (!coachOn(s)) return null;
  const p = getPlans(s, cycle);
  if (!p) throw new PlansMissingError(s, cycle);
  return p;
}
// CONTRACT-V5: sim changes take effect at the next season. Each season's fights run on engineFor(season), and a career
// state / snapshot / checkpoint is tagged with the version of the engine that runs its NEXT fight: versionAt(cycle).
// Season 2 stays 'ais-career:s2-v4.0' for ever (its snapshot builds, chain memos and verify depend on it).
export const CAREER_VERSION_S2 = 'ais-career:s2-v4.0';
export const CAREER_VERSION_S3 = 'ais-career:s3-v5.1';   // v5.1 = pre-season anti-stalling amendment (4 Dec, before any S3 fight)
export const CAREER_VERSION_S4 = 'ais-career:s4-v6.0';   // CONTRACT-V6: the COACH game plans (from coach.js COACH_SEASON)
// coach OFF (COACH_SEASON null): every season after 3 is a Season-3 career (same engine, same version, no plans)
export const CAREER_VERSION = COACH_SEASON != null ? CAREER_VERSION_S4 : CAREER_VERSION_S3; // the latest engine
export function careerVersionFor(season) {
  if (season === undefined || season === null) return CAREER_VERSION;
  return +season <= 2 ? CAREER_VERSION_S2 : coachOn(season) ? CAREER_VERSION_S4 : CAREER_VERSION_S3;
}
export function versionAt(cycle) { return careerVersionFor(seasonOf(Math.max(0, Math.floor(+cycle || 0)))); }
export { engineFor };
export const SEASON = SEASON0; // the first v4 season
export const SEASON1_LAST_CYCLE = 1040;
export { SEASON_EPOCH_MS };
export const roundsFor = schedRounds;
const LS_KEY = 'ais.career.v4';
const HISTORY_MAX = 400;
const ARCHIVE_MAX = 30;
const K = 28;

const tn = t => TECH_NAMES[t] || t;
const nameOf = id => (getFighter(id) || { name: String(id).toUpperCase() }).name;
const pairKey = (a, b) => (a < b ? a + ':' + b : b + ':' + a);
const clockStr = s => { const m = Math.floor(s / 60), ss = Math.floor(s - m * 60); return m + ':' + (ss < 10 ? '0' : '') + ss; };
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const isFin = m => m === 'KO' || m === 'TKO' || m === 'SUB';

// ------------------------------------------------------------------ season 1 (frozen)
const S1_URL = () => new URL('../../data/season1-final.json', import.meta.url);
let s1Memo = null;
// Node only (tools): read data/season1-final.json synchronously
export function season1Sync() {
  if (s1Memo) return s1Memo;
  try {
    const gb = typeof process !== 'undefined' && process.getBuiltinModule;
    if (!gb) return null;
    const fs = gb('node:fs'), { fileURLToPath } = gb('node:url');
    s1Memo = JSON.parse(fs.readFileSync(fileURLToPath(S1_URL()), 'utf8'));
  } catch (e) { s1Memo = null; }
  return s1Memo;
}
// browser + Node
export async function loadSeason1(opts = {}) {
  if (opts.season1) return opts.season1;
  if (s1Memo) return s1Memo;
  const url = opts.season1Url || S1_URL();
  if (/^file:/.test(String(url))) return season1Sync();
  const r = await fetch(url);
  if (!r.ok) throw new Error('season1-final.json: HTTP ' + r.status);
  s1Memo = await r.json();
  return s1Memo;
}

// ------------------------------------------------------------------ state
const blankRow = () => ({ w: 0, l: 0, d: 0, pts: 0, ko: 0, sub: 0, dec: 0, koLosses: 0, subLosses: 0, fights: 0, streak: 0, last5: [] });
const blankRec = () => ({ w: 0, l: 0, d: 0, ko: 0, sub: 0, dec: 0 });

// The season-2 start state (cycle 0), built from the frozen season-1 final state + fresh rookie brains.
export function initState(season1 = season1Sync()) {
  if (!season1 || !season1.brains) throw new Error('career: season-1 final brains (data/season1-final.json) are required');
  const s1 = JSON.parse(JSON.stringify(season1));
  const brains = {}, records = {}, ratings = {}, totals = {}, table = {};
  for (const f of ROSTER) {
    const old = s1.brains[f.id];
    const b = old || newBrain(f);
    // learning carries over; the season record does not
    b.streak = 0; b.form = [];
    if (old) {
      for (const h of b.history || []) h.season = 1;
      for (const c of b.camps || []) c.season = 1;
      if (b.camp) b.camp.season = 1;
      for (const k in b.dossiers || {}) { const d = b.dossiers[k]; d.lastSeason = 1; if (d.last) d.last.season = 1; }
    }
    brains[f.id] = b;
    records[f.id] = blankRec(); totals[f.id] = blankRec(); table[f.id] = blankRow();
    // rookies are seeded just below the middle of the division
    ratings[f.id] = s1.ratings && s1.ratings[f.id] !== undefined ? s1.ratings[f.id] : f.rookie ? 1500 : 1500 + (13 - f.rank) * 18;
  }
  const ch = s1.champion && brains[s1.champion] ? s1.champion : (ROSTER.find(f => f.champion) || ROSTER[0]).id;
  return {
    version: versionAt(0), season: SEASON0, cycle: 0, brains, records, totals, ratings, table, h2hS: {}, met: {},
    champion: ch, seasonChampion: ch, reign: { since: 0, defences: 0, season: SEASON0 }, titleHistory: [{ id: ch, from: 0, season: SEASON0, defences: 0 }],
    season1: { champion: ch, lastCycle: s1.lastCycle, records: s1.records, titleHistory: s1.titleHistory },
    card: null, prevCard: null, rankCur: null, rankPrev: null, lastFinale: null, archive: [], history: [],
  };
}

// Engine-independent sort for the standings: the head-to-head tiebreak is not transitive, so Array.prototype.sort could
// order the table differently in different browsers (SpiderMonkey vs V8). This is V8's small-array TimSort (run detection +
// binary insertion), so every past result stays identical while every browser now agrees. Arrays here are < 64 long.
function stableSmallSort(arr, cmp) {
  const a = arr.slice(), n = a.length; if (n < 2) return a; if (n >= 64) throw new Error('stableSmallSort: n>=64');
  let run = 2; const desc = cmp(a[1], a[0]) < 0; let prev = a[1];
  for (let i = 2; i < n; i++) { const o = cmp(a[i], prev); if (desc ? o >= 0 : o < 0) break; prev = a[i]; run++; }
  if (desc) { for (let l = 0, h = run - 1; l < h; l++, h--) { const t = a[l]; a[l] = a[h]; a[h] = t; } }
  for (let s = run; s < n; s++) { const p = a[s]; let l = 0, r = s; while (l < r) { const m = l + ((r - l) >> 1); if (cmp(p, a[m]) < 0) r = m; else l = m + 1; } for (let k = s; k > l; k--) a[k] = a[k - 1]; a[l] = p; }
  return a;
}
function winPct(r) { return r.fights ? (r.w + 0.5 * r.d) / r.fights : 0; }
// standings order: pts → win% → head-to-head (this season) → finishes → fewer losses → Elo → id
function standingsOrder(st) {
  const T = st.table, H = st.h2hS || {};
  const ids = stableSmallSort(ROSTER.map(f => f.id), (a, b) => {
    const A = T[a], B = T[b];
    if (B.pts !== A.pts) return B.pts - A.pts;
    const wa = winPct(A), wb = winPct(B);
    if (wb !== wa) return wb - wa;
    const h = H[pairKey(a, b)];
    if (h) { const ha = h[a] || 0, hb = h[b] || 0; if (ha !== hb) return hb - ha; }
    const fa = A.ko + A.sub, fb = B.ko + B.sub;
    if (fb !== fa) return fb - fa;
    if (A.l !== B.l) return A.l - B.l;
    return (st.ratings[b] - st.ratings[a]) || (a < b ? -1 : 1);
  });
  return ids;
}
function rankingsOf(st) { return [st.champion].concat(standingsOrder(st).filter(id => id !== st.champion)); }
function contenderOf(st, order = standingsOrder(st)) { return order.find(id => id !== st.champion); }

function standingsRows(st) {
  const order = standingsOrder(st);
  const con = contenderOf(st, order);
  const playedInBlock = st.card && st.cycle > blockStartCycle(st.card.block);
  const prev = (playedInBlock ? st.rankCur : st.rankPrev) || null;
  return order.map((id, i) => {
    const r = st.table[id];
    return {
      id, rank: i + 1, prevRank: prev && prev[id] ? prev[id] : i + 1,
      w: r.w, l: r.l, d: r.d, pts: r.pts, winPct: Math.round(winPct(r) * 1000) / 1000, ko: r.ko, sub: r.sub, dec: r.dec,
      koLosses: r.koLosses, subLosses: r.subLosses, streak: r.streak > 0 ? 'W' + r.streak : r.streak < 0 ? 'L' + -r.streak : r.d && r.last5[0] === 'D' ? 'D1' : '-',
      last5: r.last5.slice(), fights: r.fights, champion: id === st.champion, contender: id === con,
    };
  });
}
const rankMap = st => { const m = {}; standingsOrder(st).forEach((id, i) => { m[id] = i + 1; }); return m; };

// a new day: archive the finished season, reset the table
function rollSeason(st, season) {
  const fin = st.lastFinale && st.lastFinale.season === st.season ? st.lastFinale : null;
  st.archive.unshift({ season: st.season, champion: st.champion, prevChampion: st.seasonChampion, finaleResult: fin, table: standingsRows(st) });
  if (st.archive.length > ARCHIVE_MAX) st.archive.length = ARCHIVE_MAX;
  st.season = season;
  st.seasonChampion = st.champion;
  for (const f of ROSTER) { st.table[f.id] = blankRow(); st.records[f.id] = blankRec(); }
  st.h2hS = {};
  st.rankCur = null; st.rankPrev = null;
}

// the card this state would build for `block` (pure). prevSlots = the previous block's card (if known)
function planBlock(st, block, prevSlots) {
  if (prevSlots === undefined) prevSlots = st.card && st.card.block === block - 1 ? st.card.slots : null;
  const last = prevSlots && prevSlots.length ? prevSlots[prevSlots.length - 1] : null;
  return buildCard(block, {
    order: standingsOrder(st), champion: st.champion, prevLast: last ? [last.red, last.blue] : null,
    met: (a, b) => st.met[pairKey(a, b)] === st.season,
    rookie: id => !st.brains[id] || st.brains[id].fights === 0,
  });
}

// one fight: mutates st (st.cycle -> cycle + 1). Returns the fight data.
export function step(st) {
  const cycle = st.cycle;
  const plans = coachPlansFor(cycle);   // Season 4+: both coach plans; throws PlansMissingError before st is touched
  const info = slotInfo(cycle);
  if (info.season !== st.season) rollSeason(st, info.season); // (normally already rolled at the end of the previous step)
  if (!st.card || st.card.block !== info.block) {
    const slots = planBlock(st, info.block);
    st.prevCard = st.card ? st.card.slots : st.prevCard;
    st.card = { block: info.block, slots };
    st.rankPrev = st.rankCur; st.rankCur = rankMap(st);
  }
  const m = st.card.slots[info.slot];
  const ids = [m.red, m.blue];
  const base = ids.map(id => getFighter(id));
  const fd = engineFor(info.season).simulateFight({
    red: profileWith(base[0], st.brains[ids[0]]), blue: profileWith(base[1], st.brains[ids[1]]),
    seed: fightSeed(cycle), frames: false, brains: [st.brains[ids[0]], st.brains[ids[1]]], rounds: info.rounds, roundSecs: ROUND_SECS,
    ...(plans ? { plans } : {}),
  });
  const res = fd.result;
  const moments = keyMoments(fd, [base[0].name, base[1].name]);
  for (let i = 0; i < 2; i++) {
    st.brains[ids[i]] = learn(st.brains[ids[i]], fd, i, base[1 - i], { cycle, title: m.finale, main: m.main, finale: m.finale, season: info.season, profile: base[i], moments });
  }
  // records + table
  const mk = res.method === 'KO' || res.method === 'TKO' ? 'ko' : res.method === 'SUB' ? 'sub' : 'dec';
  const pk = pairKey(ids[0], ids[1]);
  const h = st.h2hS[pk] || (st.h2hS[pk] = {});
  for (let i = 0; i < 2; i++) {
    const id = ids[i], rec = st.records[id], tot = st.totals[id], row = st.table[id];
    row.fights++;
    let R;
    if (res.winner === null) { rec.d++; tot.d++; row.d++; row.pts += 1; R = 'D'; row.streak = 0; }
    else if (res.winner === i) {
      rec.w++; rec[mk]++; tot.w++; tot[mk]++; row.w++; row[mk]++; row.pts += mk === 'dec' ? 2 : 3; R = 'W';
      row.streak = row.streak > 0 ? row.streak + 1 : 1; h[id] = (h[id] || 0) + 1;
    } else {
      rec.l++; tot.l++; row.l++; R = 'L'; row.streak = row.streak < 0 ? row.streak - 1 : -1;
      if (mk === 'ko') row.koLosses++; else if (mk === 'sub') row.subLosses++;
    }
    row.last5 = [R].concat(row.last5).slice(0, 5);
  }
  // ratings (linear-clamped Elo)
  const ra = st.ratings[ids[0]], rb = st.ratings[ids[1]];
  let ea = 0.5 + (ra - rb) / 800;
  ea = ea < 0.05 ? 0.05 : ea > 0.95 ? 0.95 : ea;
  const sa = res.winner === null ? 0.5 : res.winner === 0 ? 1 : 0;
  const kk = K * (m.finale ? 1.4 : m.main ? 1.2 : 1) * (res.winner !== null && isFin(res.method) ? 1.15 : 1);
  st.ratings[ids[0]] = Math.round((ra + kk * (sa - ea)) * 10) / 10;
  st.ratings[ids[1]] = Math.round((rb - kk * (sa - ea)) * 10) / 10;
  // the title: only the SEASON FINALE
  let titleNote = null;
  if (m.finale) {
    const champI = ids.indexOf(st.champion);
    const prevChamp = st.champion;
    if (res.winner !== null && res.winner !== champI) {
      const nc = ids[res.winner];
      titleNote = { change: true, from: st.champion, to: nc };
      st.champion = nc;
      st.reign = { since: cycle, defences: 0, season: info.season };
      st.titleHistory = [{ id: nc, from: cycle, season: info.season, defences: 0 }].concat(st.titleHistory).slice(0, 30);
    } else {
      st.reign.defences++;
      if (st.titleHistory[0]) st.titleHistory[0].defences = st.reign.defences;
      titleNote = { change: false, champ: st.champion, defences: st.reign.defences };
    }
    st.lastFinale = { season: info.season, cycle, red: ids[0], blue: ids[1], winner: res.winner, method: res.method, round: res.round, time: res.time, detail: res.detail, champion: st.champion, prevChampion: prevChamp, changed: titleNote.change };
  }
  st.met[pk] = info.season;
  st.history.unshift({
    cycle, season: info.season, bout: info.bout, red: ids[0], blue: ids[1], winner: res.winner, method: res.method, round: res.round, time: res.time,
    detail: res.detail, title: !!m.finale, main: !!m.main, finale: !!m.finale, rounds: fd.rounds,
    scorecards: res.scorecards || null, roundCards: res.roundCards || null, judges: res.judges || null, keyMoments: moments, titleNote,
  });
  if (st.history.length > HISTORY_MAX) st.history.length = HISTORY_MAX;
  st.cycle = cycle + 1;
  // the day is over: roll into the next season now, so a career at a day start shows the fresh table
  if (seasonOf(st.cycle) !== st.season) rollSeason(st, seasonOf(st.cycle));
  return fd;
}

// ------------------------------------------------------------------ Career view
export function hydrate(st) {
  const rankings = rankingsOf(st);
  const car = {
    version: versionAt(st.cycle), season: st.season, cycle: st.cycle, state: st, season1: st.season1 || null,
    brains: st.brains, records: st.records, totals: st.totals, ratings: st.ratings, rankings, champion: st.champion,
    reign: st.reign, titleHistory: st.titleHistory, history: st.history,
  };
  car.profileAt = id => profileWith(getFighter(id), st.brains[id]);
  car.lastFight = id => (st.brains[id] && st.brains[id].history[0]) || null;
  car.h2h = (a, b) => {
    const d = st.brains[a] && st.brains[a].dossiers[b];
    const fights = st.history.filter(s => (s.red === a && s.blue === b) || (s.red === b && s.blue === a));
    if (!d) return { meetings: 0, a: 0, b: 0, draws: 0, fights };
    return { meetings: d.meetings, a: d.w, b: d.l, draws: d.d, fights, last: d.last };
  };
  let rowsMemo = null;
  car.standings = (season) => {
    if (season === undefined || season === null || season === st.season) return rowsMemo || (rowsMemo = standingsRows(st));
    const a = st.archive.find(x => x.season === season);
    return a ? a.table : null;
  };
  car.seasonInfo = () => {
    const season = st.season, fc = finaleCycle(season);
    const order = standingsOrder(st);
    return {
      season, startsAt: seasonStartMs(season), endsAt: seasonStartMs(season) + DAY_SECS * 1000,
      boutsPlayed: Math.max(0, Math.min(BOUTS_PER_DAY, st.cycle - seasonStartCycle(season))), boutsTotal: BOUTS_PER_DAY,
      finaleAt: SEASON_EPOCH_MS + fightStartSec(fc) * 1000, finaleCycle: fc,
      champion: st.champion, contender: contenderOf(st, order), titleHistory: st.titleHistory,
    };
  };
  car.archive = () => st.archive;
  // card of a block: the stored card, the one this state would build at that block's start, a reconstruction from
  // history (past blocks), or a projection from today's standings (later blocks: .projected = true)
  const projCache = {};
  car.cardFor = block => {
    const cur = blockOf(st.cycle);
    if (st.card && st.card.block === block) return st.card.slots;
    if (block < cur) {
      const n = blockSize(block), c0 = blockStartCycle(block), bouts = [];
      for (const h of st.history) if (h.cycle >= c0 && h.cycle < c0 + n) bouts[h.cycle - c0] = { red: h.red, blue: h.blue, title: h.title, main: !!h.main, finale: !!h.finale };
      if (bouts.length === n && bouts.every(Boolean)) return bouts;
      if (st.prevCard && st.card && st.card.block === block + 1) return st.prevCard;
      return null;
    }
    if (block === cur) return planBlock(st, block);
    if (projCache[block]) return projCache[block];
    const prev = car.cardFor(block - 1);
    let out;
    if (isFinaleBlock(block)) {
      const order = standingsOrder(st);
      const con = contenderOf(st, order);
      const rk = {}; order.forEach((id, i) => { rk[id] = i; });
      const red = rk[st.champion] <= rk[con] ? st.champion : con;
      out = [{ red, blue: red === con ? st.champion : con, title: true, main: false, finale: true }];
    } else out = planBlock(st, block, prev || null).slice();
    out.projected = true;
    projCache[block] = out;
    return out;
  };
  car.fightArgs = cycle => {
    const info = slotInfo(cycle);
    const m = car.cardFor(info.block)[info.slot];
    const a = { red: car.profileAt(m.red), blue: car.profileAt(m.blue), seed: fightSeed(cycle), brains: [st.brains[m.red], st.brains[m.blue]], title: !!m.finale, main: !!m.main, finale: !!m.finale, rounds: info.rounds, roundSecs: ROUND_SECS, season: info.season, mu: m };
    if (coachOn(info.season)) a.plans = getPlans(info.season, cycle);   // null = not published yet (never simulate the fight without them)
    return a;
  };
  car.storylines = (redId, blueId) => storylines(st, car, redId, blueId);
  return car;
}

// ------------------------------------------------------------------ storylines
function resultLine(id, s) {
  const opp = nameOf(s.oppId);
  const at = `R${s.round} ${clockStr(s.time)}`;
  if (s.season === 1) {
    if (s.result === 'D') return `${nameOf(id)} drew with ${opp} in his last fight of season 1.`;
    return `${nameOf(id)} ${s.result === 'W' ? 'beat' : 'lost to'} ${opp} in his last fight of season 1.`;
  }
  if (s.result === 'D') return `${nameOf(id)} drew with ${opp} last time out.`;
  const how = s.method === 'DEC' || s.method === 'SPLIT' || /DEC/.test(s.method) ? `by ${s.detail ? s.detail.toLowerCase() : 'decision'}` : `by ${s.method} (${s.detail}) at ${at}`;
  return s.result === 'W' ? `${nameOf(id)} beat ${opp} ${how} last time out.` : `${nameOf(id)} lost to ${opp} ${how} last time out.`;
}

function storylines(st, car, redId, blueId) {
  const out = [];
  const ids = [redId, blueId], who = ['red', 'blue'];
  const B = ids.map(id => st.brains[id]);
  if (!B[0] || !B[1]) return out;
  const N = ids.map(nameOf);
  const rows = car.standings();
  const row = {}; for (const r of rows) row[r.id] = r;
  const R = ids.map(id => row[id]);
  const info = slotInfo(st.cycle);
  const isTitle = info.finale && ids.indexOf(st.champion) >= 0;
  const rec = r => `${r.w}-${r.l}${r.d ? '-' + r.d : ''}`;
  // title / rank
  if (isTitle) {
    const ci = ids[0] === st.champion ? 0 : 1;
    const def = st.reign.defences;
    out.push({ who: 'both', kind: 'title', text: `THE SEASON ${info.season} FINALE. ` + (def > 0
      ? `${N[ci]} puts the belt on the line for the ${ord(def + 1)} time against the #1 contender, ${N[1 - ci]} (${rec(R[1 - ci])} today, ${R[1 - ci].pts} points).`
      : st.titleHistory.length === 1 ? `${N[ci]} defends the belt for the first time against the #1 contender, ${N[1 - ci]} (${rec(R[1 - ci])} today).`
      : `${N[ci]}'s first title defence since winning the belt in the season ${st.reign.season} finale. ${N[1 - ci]} earned the shot at ${rec(R[1 - ci])} today.`) });
  } else {
    const rk = R.map(r => r.rank);
    out.push({ who: 'both', kind: 'rank', text: `#${rk[0]} ${N[0]} (${rec(R[0])}) vs #${rk[1]} ${N[1]} (${rec(R[1])}) in today's standings.` + (Math.abs(rk[0] - rk[1]) >= 6 ? ` A ${Math.abs(rk[0] - rk[1])}-place gap: ${N[rk[0] > rk[1] ? 0 : 1]} is the underdog on paper.` : '') });
  }
  // standings: what this fight means today
  if (!info.finale) {
    const left = Math.max(0, info.cardInDay < 14 ? 14 - info.cardInDay - 1 : 0);
    for (let i = 0; i < 2; i++) {
      const r = R[i];
      if (!r.fights) continue;
      let txt = `${N[i]} is ${rec(r)} today, ${ord(r.rank)} in the division with ${plural(r.pts, 'point')}`;
      if (r.champion) txt += r.rank === 1 ? '. The champion is top of the table too.' : `. The champion is ${ord(r.rank)} on the day; the belt is only on the line in the finale.`;
      else if (r.contender) txt += `: right now he is the #1 contender for tonight's SEASON FINALE.`;
      else if (r.rank <= 4) txt += `. Win this and he stays in the hunt for the finale title shot${left ? ` with ${plural(left, 'card')} to go` : ''}.`;
      else txt += '.';
      out.push({ who: who[i], kind: 'standings', text: txt });
    }
    if (B[0].fights === 0 || B[1].fights === 0) for (let i = 0; i < 2; i++) if (B[i].fights === 0) out.push({ who: who[i], kind: 'standings', text: `${N[i]} makes his division debut tonight.` });
  }
  // rematch
  const d = B[0].dossiers[blueId];
  if (d && d.meetings) {
    const l = d.last;
    const lastTxt = l.result === 'D' ? 'a draw' : `${l.result === 'W' ? N[0] : N[1]} by ${l.method}${l.method === 'DEC' ? '' : ' in round ' + l.round}`;
    const lead = d.w === d.l ? `level at ${d.w}-${d.l}` : d.w > d.l ? `${N[0]} leads ${d.w}-${d.l}` : `${N[1]} leads ${d.l}-${d.w}`;
    const when = l.season === 1 ? 'season 1' : `season ${seasonOf(l.cycle)}, bout ${l.cycle - seasonStartCycle(seasonOf(l.cycle)) + 1}`;
    out.push({ who: 'both', kind: 'rematch', text: `Meeting number ${d.meetings + 1}. The series is ${lead}${d.d ? ` (${plural(d.d, 'draw')})` : ''}. Last time (${when}): ${lastTxt}.` });
  }
  // last fight + streaks
  for (let i = 0; i < 2; i++) {
    const h = B[i].history[0];
    if (h && !(d && h.oppId === ids[1 - i] && h.cycle === d.last.cycle)) out.push({ who: who[i], kind: 'last_fight', text: resultLine(ids[i], h) });
    const s = B[i].streak;
    if (s >= 3) out.push({ who: who[i], kind: 'streak', text: `${N[i]} has won ${s} in a row.` });
    else if (s <= -2) out.push({ who: who[i], kind: 'streak', text: `${N[i]} has lost ${-s} straight and needs this one.` });
  }
  // camps
  for (let i = 0; i < 2; i++) {
    const c = B[i].camp;
    if (c && c.say) out.push({ who: who[i], kind: 'camp', text: `${N[i]} ${c.say}.` });
  }
  // learned: dossier reads, technique priors, style book
  for (let i = 0; i < 2; i++) {
    const dd = B[i].dossiers[ids[1 - i]];
    let txt = null;
    if (dd) {
      const hs = Object.keys(dd.habits || {}).sort((a, b) => dd.habits[b] - dd.habits[a]);
      if (hs.length) {
        const oppP = getFighter(ids[1 - i]);
        txt = `${N[i]}'s file on ${N[1 - i]}: he ${HABIT_DESC[hs[0]].replace('{hand}', oppP.stance === 'southpaw' ? 'right' : 'left').replace('{dir}', dd.circleDir > 0 ? 'left' : 'right')}.`;
      } else if (dd.keyHurt) txt = `${N[i]} remembers the ${tn(dd.keyHurt.tech)} from ${N[1 - i]} in round ${dd.keyHurt.round} of their last fight.`;
      else if (dd.notes && dd.notes[0]) txt = `${N[i]}'s notes on ${N[1 - i]}: "${dd.notes[0]}"`;
    }
    if (!txt) {
      let best = null, br = 0;
      for (const k in B[i].tech) { const t = B[i].tech[k]; if (t.att >= 6 && t.land / t.att > br) { br = t.land / t.att; best = k; } }
      if (best && B[i].fights >= 3) txt = `${N[i]}'s ${tn(best)} has landed ${Math.round(br * 100)}% of the time over recent fights. Expect more of it.`;
    }
    if (!txt) {
      const sb = B[i].styles && B[i].styles[getFighter(ids[1 - i]).style];
      if (sb && sb.n >= 2) txt = `${N[i]} is ${sb.w}-${sb.l} against ${getFighter(ids[1 - i]).style.replace('_', ' ')} styles in recent fights.`;
    }
    if (txt) out.push({ who: who[i], kind: 'learned', text: txt });
  }
  // prioritise: title/rank, rematch, camps, learned, last fights, streaks -> 4..8
  const pri = { title: 0, standings: 1, rematch: 2, camp: 3, learned: 4, last_fight: 5, streak: 6, rank: 7 };
  out.sort((a, b) => pri[a.kind] - pri[b.kind]);
  const res = out.slice(0, 8);
  if (res.length < 4) {
    for (let i = 0; i < 2 && res.length < 4; i++) {
      const r = st.records[ids[i]];
      res.push({ who: who[i], kind: 'rank', text: `${N[i]} is ${r.w}-${r.l}${r.d ? '-' + r.d : ''} with ${r.ko} KOs and ${r.sub} submissions.` });
    }
  }
  return res;
}

// ------------------------------------------------------------------ loading
const memStates = new Map(); // cycle -> JSON string (recent states in this page/process)
// audit: a catch-up used to JSON.stringify the whole state (~700 KB) after each of its last 24 fights. Now it keeps only the
// states the site asks for next (the last REMEMBER_TAIL cycles: the live page's "recent results" reads the 6 bouts before
// the current one) plus a sparse one every 50 fights, and the final state is stringified ONCE (memory, clone, checkpoint).
const REMEMBER_TAIL = 7;
function remember(st, json) {
  const str = json || JSON.stringify(st);
  memStates.delete(st.cycle);
  memStates.set(st.cycle, str);
  if (memStates.size > 24) memStates.delete(memStates.keys().next().value);
  return str;
}
const clone = st => JSON.parse(JSON.stringify(st));
let snapshotMemo; // undefined = not tried; null = none

async function getSnapshot(opts) {
  if (opts.snapshot !== undefined) return opts.snapshot;
  if (snapshotMemo !== undefined) return snapshotMemo;
  snapshotMemo = null;
  try {
    const url = opts.snapshotUrl || new URL('../../data/career-snapshot.json', import.meta.url);
    if (typeof fetch === 'function' && !/^file:/.test(String(url))) {
      const r = await fetch(url);
      if (r.ok) snapshotMemo = await r.json();
    } else if (/^file:/.test(String(url))) {
      const fs = await import('node:fs');
      const { fileURLToPath } = await import('node:url');
      const p = fileURLToPath(url);
      if (fs.existsSync(p)) snapshotMemo = JSON.parse(fs.readFileSync(p, 'utf8'));
    }
  } catch (e) { snapshotMemo = null; }
  if (snapshotMemo && !(snapshotMemo.state && snapshotMemo.version === versionAt(snapshotMemo.state.cycle))) snapshotMemo = null;
  return snapshotMemo;
}

function lsGet() {
  try { if (typeof localStorage === 'undefined') return null; const s = localStorage.getItem(LS_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}
function lsSet(st, snapBuild, stateJson) {
  try {
    if (typeof localStorage === 'undefined') return;
    // same document as JSON.stringify({ version, snapBuild, cycle, state }), reusing the state's string
    const head = JSON.stringify({ version: versionAt(st.cycle), snapBuild: snapBuild || null, cycle: st.cycle });
    localStorage.setItem(LS_KEY, head.slice(0, -1) + ',"state":' + (stateJson || JSON.stringify(st)) + '}');
  } catch (e) { /* quota: ignore */ }
}

// best starting state at or before `upto`
function bestStart(upto, snap) {
  let best = null, src = 'start';
  const snapBuild = snap ? snap.build : null;
  if (snap && snap.state && snap.state.cycle <= upto) { best = snap.state; src = 'snapshot'; }
  const cp = lsGet();
  if (cp && cp.state && cp.version === versionAt(cp.state.cycle) && cp.snapBuild === snapBuild && cp.state && cp.state.cycle <= upto && (!best || cp.state.cycle > best.cycle)) { best = cp.state; src = 'checkpoint'; }
  let mk = -1;
  for (const c of memStates.keys()) if (c <= upto && c > mk && (!best || c > best.cycle)) mk = c;
  if (mk >= 0) return { st: JSON.parse(memStates.get(mk)), src: 'memory' };
  return { st: best ? clone(best) : null, src };
}

// async loadCareer(upto, { onProgress(done, total), snapshot, snapshotUrl, yieldEvery }) -> Career at cycle `upto`
// Calls are queued (one at a time) so a second call reuses the first one's work from memory.
let queue = Promise.resolve();
export function loadCareer(upto, opts = {}) {
  const run = queue.then(() => loadCareerNow(upto, opts));
  queue = run.catch(() => null);
  return run;
}
async function loadCareerNow(upto, opts) {
  upto = Math.max(0, Math.floor(+upto || 0));
  const snap = await getSnapshot(opts);
  let { st, src } = bestStart(upto, snap);
  if (!st) st = initState(await loadSeason1(opts));
  // Season 4+: make sure the coach plans of every fight we are about to replay are registered (site: host index / chain)
  if (opts.ensurePlans && upto > st.cycle) {
    if (COACH_SEASON != null) for (let s = Math.max(COACH_SEASON, seasonOf(st.cycle)); s <= seasonOf(upto - 1); s++) await opts.ensurePlans(s, upto);
  }
  const total = upto - st.cycle;
  const every = opts.yieldEvery || 10;
  const onP = opts.onProgress;
  if (onP) onP(0, total);
  let done = 0;
  while (st.cycle < upto) {
    step(st);
    done++;
    if (st.cycle < upto && (upto - st.cycle < REMEMBER_TAIL || st.cycle % 50 === 0)) remember(st);
    if (done % every === 0) {
      if (onP) onP(done, total);
      await new Promise(res => setTimeout(res, 0));
    }
  }
  const json = memStates.get(st.cycle) || remember(st);   // the one stringify of the final state
  if (total > 0) lsSet(st, snap ? snap.build : null, json);
  if (onP) onP(total, total);
  const car = hydrate(JSON.parse(json));
  car.source = src;
  return car;
}

// blocking version for Node tools: careerSync(upto, { from: state, onFight(fd, state, entry) })
export function careerSync(upto, opts = {}) {
  const st = opts.from ? clone(opts.from) : initState(opts.season1 || season1Sync());
  while (st.cycle < upto) {
    const fd = step(st);
    if (opts.onFight) opts.onFight(fd, st, st.history[0]);
  }
  return hydrate(st);
}

export { FOCUS_LABEL };
