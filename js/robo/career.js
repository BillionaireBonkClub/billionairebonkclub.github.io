// ROBO ARENA careers (presentation data, NOT part of a sim engine: safe to extend). Pure + deterministic.
//   foldCareer(C, summaries)        all finished slots' summaries in (season, slot) order, across seasons
//   addSeasonCtx(C, season, ctx)    a season's build-team redesign (changes + notes) -> redesign history
//   careerView(C, { id })           the /api/robo/career body (docs/robo-api.md v2)
//   h2hOf(C, a, b), rivalryOf(C, a, b), formOf(C, id, season)   pre-match helpers (js/robo/show-data.js)
// Summaries need `season`, `slot`, `key` (the API adds them). Championship = slot 287 (the day's last slot).
import { ROSTER } from './roster.js';

export const CAREER_VERSION = 'c1';
const CH_SLOT = 287;
const NAME = Object.fromEntries(ROSTER.map((r) => [r.id, r.name]));
const ARCH = Object.fromEntries(ROSTER.map((r) => [r.id, r.archetype]));

export function emptyCareer() { return { v: CAREER_VERSION, n: 0, through: null, robots: {}, pairs: {}, champions: [], seasons: [] }; }
const newRec = (id) => ({ id, fights: 0, wins: 0, losses: 0, draws: 0, modes: { '1v1': 0, '2v2': 0, ffa4: 0 },
  byMethod: { KO: 0, PIT: 0, OUT: 0, JUDGES: 0 }, lossesBy: { KO: 0, PIT: 0, OUT: 0, JUDGES: 0 },
  inflicted: { ko: 0, pit: 0, out: 0, flips: 0, severs: 0 }, suffered: { ko: 0, pit: 0, out: 0, flipped: 0, partsLost: 0 },
  dealt: 0, taken: 0, titles: [], runnerUps: [], finals: 0, elo: 1500, peakElo: 1500,
  streak: { cur: 0, bestWin: 0, worstLoss: 0 }, last: '', bestWins: [], seasons: {}, redesigns: [] });
const rec = (C, id) => C.robots[id] || (C.robots[id] = newRec(id));
const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);

/** result of a vs b in one summary: 'W' | 'L' | 'D' | null (both lost to someone else) */
function res(s, a, b) {
  if (s.result.method === 'DRAW') return 'D';
  const wa = s.per[a].won, wb = s.per[b].won;
  if (wa && !wb) return 'W';
  if (wb && !wa) return 'L';
  const ea = s.per[a].elim, eb = s.per[b].elim;
  if (ea && ea.by === b) return 'L';
  if (eb && eb.by === a) return 'W';
  if (ea && eb) return ea.t > eb.t ? 'W' : ea.t < eb.t ? 'L' : null; // ffa4: outlasted
  if (ea && !eb) return 'L';
  if (eb && !ea) return 'W';
  return null;
}
const expect = (ra, rb) => 1 / (1 + Math.pow(10, (rb - ra) / 400));

export function addSeasonCtx(C, season, ctx) {
  if (!ctx || C.seasons.includes(season)) return C;
  C.seasons.push(season);
  for (const id of Object.keys(ctx.changes || {}).sort()) {
    const ch = ctx.changes[id] || [], notes = (ctx.notes || {})[id] || [];
    if (ch.length || notes.length) rec(C, id).redesigns.push({ season, changes: ch.slice(), notes: notes.slice() });
  }
  return C;
}

export function foldCareer(C0, summaries) {
  const C = C0 || emptyCareer();
  for (const s of summaries) {
    if (!s || !s.per) continue;
    const ids = s.robots, draw = s.result.method === 'DRAW', champ = s.slot === CH_SLOT || !!s.championship;
    const pre = Object.fromEntries(ids.map((id) => [id, rec(C, id).elo]));
    // ffa4 runner-up: the last robot eliminated
    let second = null;
    if (s.mode === 'ffa4' && !draw) { const el = (s.eliminated || []).slice().sort((a, b) => b.t - a.t); second = el.length ? el[0].robot : null; }
    for (const id of ids) {
      const R = rec(C, id), p = s.per[id];
      const SS = R.seasons[s.season] || (R.seasons[s.season] = { w: 0, l: 0, d: 0, points: 0, dealt: 0, taken: 0 });
      R.fights++; R.modes[s.mode] = (R.modes[s.mode] || 0) + 1;
      R.dealt += p.dealt || 0; R.taken += p.taken || 0; SS.dealt += p.dealt || 0; SS.taken += p.taken || 0;
      R.inflicted.flips += p.flips || 0; R.inflicted.severs += p.severs || 0;
      R.suffered.flipped += p.flipped || 0; R.suffered.partsLost += p.partsLost || 0;
      if (p.elim) { const m = p.elim.method; if (m === 'KO') R.suffered.ko++; else if (m === 'PIT') R.suffered.pit++; else if (m === 'OUT') R.suffered.out++; }
      let o;
      if (draw) { o = 'D'; R.draws++; SS.d++; SS.points += 1; }
      else if (p.won) { o = 'W'; R.wins++; SS.w++; SS.points += 3; if (R.byMethod[s.result.method] != null) R.byMethod[s.result.method]++; }
      else { o = 'L'; R.losses++; SS.l++; const m = p.elim ? p.elim.method : s.result.method; if (R.lossesBy[m] != null) R.lossesBy[m]++; if (second === id) SS.points += 1; }
      R.last = (R.last + o).slice(-10);
      const st = R.streak;
      st.cur = o === 'W' ? (st.cur > 0 ? st.cur + 1 : 1) : o === 'L' ? (st.cur < 0 ? st.cur - 1 : -1) : 0;
      if (st.cur > st.bestWin) st.bestWin = st.cur;
      if (-st.cur > st.worstLoss) st.worstLoss = -st.cur;
      if (champ) {
        R.finals++;
        if (o === 'W') R.titles.push(s.season);
        if (second === id) R.runnerUps.push(s.season);
      }
    }
    // eliminations inflicted
    for (const e of s.eliminated || []) if (e.by && C.robots[e.by]) {
      const I = C.robots[e.by].inflicted;
      if (e.method === 'KO') I.ko++; else if (e.method === 'PIT') I.pit++; else if (e.method === 'OUT') I.out++;
    }
    // Elo (pairwise between opponents) + head-to-head
    const delta = Object.fromEntries(ids.map((id) => [id, 0]));
    const K = 24 / Math.max(1, ids.length - 1);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i], b = ids[j];
      if (s.mode === '2v2' && s.per[a].team === s.per[b].team) continue;
      const r = res(s, a, b);
      const P = C.pairs[pairKey(a, b)] || (C.pairs[pairKey(a, b)] = { a: a < b ? a : b, b: a < b ? b : a, meetings: 0, aWins: 0, bWins: 0, draws: 0, finals: 0, last: null, streak: null });
      P.meetings++; if (champ) P.finals++;
      const winner = r === 'W' ? a : r === 'L' ? b : null;
      if (winner === P.a) P.aWins++; else if (winner === P.b) P.bWins++; else if (r === 'D') P.draws++;
      P.last = { key: s.key || null, winner, method: s.result.method };
      if (winner) P.streak = P.streak && P.streak.who === winner ? { who: winner, n: P.streak.n + 1 } : { who: winner, n: 1 };
      if (r == null) continue;
      const sa = r === 'W' ? 1 : r === 'L' ? 0 : 0.5;
      const ea = expect(pre[a], pre[b]);
      delta[a] += K * (sa - ea); delta[b] -= K * (sa - ea);
    }
    for (const id of ids) {
      const R = C.robots[id];
      R.elo = Math.round((R.elo + delta[id]) * 10) / 10;
      if (R.elo > R.peakElo) R.peakElo = R.elo;
      if (s.per[id].won && !draw) {
        const opps = ids.filter((x) => x !== id && !(s.mode === '2v2' && s.per[x].team === s.per[id].team));
        const oppElo = Math.round(Math.max(...opps.map((x) => pre[x])));
        R.bestWins.push({ key: s.key || null, opp: opps, oppElo, method: s.result.method, time: s.result.time });
        R.bestWins.sort((x, y) => y.oppElo - x.oppElo || (x.key < y.key ? -1 : 1));
        if (R.bestWins.length > 5) R.bestWins.length = 5;
      }
    }
    if (champ && !draw && s.result.winners.length) {
      C.champions.push({ season: s.season, key: s.key || null, winner: s.result.winners[0], runnerUp: second, field: ids.slice(), method: s.result.method, time: s.result.time });
    }
    C.n++;
    if (s.season != null && s.slot != null) C.through = { season: s.season, slot: s.slot, key: s.key || `r${s.season}:${s.slot}` };
  }
  return C;
}

const r1 = (v) => Math.round(v * 10) / 10;
const winPct = (R) => (R.fights ? Math.round((R.wins + 0.5 * R.draws) / R.fights * 1000) / 10 : 0);
const streakStr = (n) => (n > 0 ? 'W' + n : n < 0 ? 'L' + -n : '');

export function h2hOf(C, a, b) {
  const P = C && C.pairs[pairKey(a, b)];
  if (!P) return { a, b, meetings: 0, aWins: 0, bWins: 0, draws: 0, last: null };
  const flip = P.a !== a;
  return { a, b, meetings: P.meetings, aWins: flip ? P.bWins : P.aWins, bWins: flip ? P.aWins : P.bWins, draws: P.draws, last: P.last };
}
export function rivalryScore(P) { return r1(P.meetings + 1.5 * Math.min(P.aWins, P.bWins) + 2 * P.finals + (P.streak && P.streak.n >= 3 ? 1 : 0)); }
export function rivalryOf(C, a, b) {
  const P = C && C.pairs[pairKey(a, b)];
  if (!P) return null;
  return { a: P.a, b: P.b, meetings: P.meetings, aWins: P.aWins, bWins: P.bWins, draws: P.draws, score: rivalryScore(P), streak: P.streak, last: P.last, finals: P.finals };
}
export function formOf(C, id, season) {
  const R = C && C.robots[id];
  if (!R) return { last5: '', streak: '', season: { w: 0, l: 0, d: 0 }, allTime: { w: 0, l: 0, d: 0 }, titles: 0, elo: 1500 };
  const S = R.seasons[season] || { w: 0, l: 0, d: 0 };
  return { last5: R.last.slice(-5), streak: streakStr(R.streak.cur), season: { w: S.w, l: S.l, d: S.d }, allTime: { w: R.wins, l: R.losses, d: R.draws }, titles: R.titles.length, elo: Math.round(R.elo) };
}

function seasonRanks(C) {
  const out = {}; // season -> id -> rank
  const seasons = new Set();
  for (const R of Object.values(C.robots)) for (const s of Object.keys(R.seasons)) seasons.add(+s);
  for (const s of seasons) {
    const rows = Object.values(C.robots).filter((R) => R.seasons[s]).map((R) => ({ id: R.id, ...R.seasons[s] }));
    rows.sort((x, y) => y.points - x.points || y.w - x.w || (y.dealt - y.taken) - (x.dealt - x.taken) || (x.id < y.id ? -1 : 1));
    out[s] = Object.fromEntries(rows.map((r, i) => [r.id, i + 1]));
  }
  return out;
}

function careerOf(R, ranks, detail) {
  const seasons = {};
  for (const s of Object.keys(R.seasons).sort((a, b) => a - b)) {
    const S = R.seasons[s];
    seasons[s] = { w: S.w, l: S.l, d: S.d, points: S.points, rank: ranks[s] ? ranks[s][R.id] : null };
  }
  const out = {
    id: R.id, name: NAME[R.id] || R.id, archetype: ARCH[R.id] || null, fights: R.fights, wins: R.wins, losses: R.losses, draws: R.draws, winPct: winPct(R),
    modes: { ...R.modes }, byMethod: { ...R.byMethod }, lossesBy: { ...R.lossesBy }, inflicted: { ...R.inflicted }, suffered: { ...R.suffered },
    dealt: Math.round(R.dealt), taken: Math.round(R.taken), titles: R.titles.slice(), runnerUps: R.runnerUps.slice(), finals: R.finals,
    elo: Math.round(R.elo), peakElo: Math.round(R.peakElo), streak: { ...R.streak }, last10: R.last, bestWins: R.bestWins.map((b) => ({ ...b, opp: b.opp.slice() })),
    seasons, redesigns: R.redesigns.map((x) => ({ season: x.season, changes: x.changes.slice(), notes: x.notes.slice() })),
  };
  if (detail) out.detail = detail;
  return out;
}

/** the /api/robo/career body. opts.id: one robot (with detail: h2h + memory, memory = the engine memory state) */
export function careerView(C, { id = null, memory = null } = {}) {
  const ranks = seasonRanks(C);
  const all = Object.values(C.robots);
  const lb = all.map((R) => ({ id: R.id, name: NAME[R.id] || R.id, fights: R.fights, wins: R.wins, losses: R.losses, draws: R.draws, winPct: winPct(R),
    titles: R.titles.length, runnerUps: R.runnerUps.length, elo: Math.round(R.elo), peakElo: Math.round(R.peakElo), streak: streakStr(R.streak.cur),
    ko: R.inflicted.ko, pit: R.inflicted.pit, out: R.inflicted.out, severs: R.inflicted.severs }))
    .sort((a, b) => b.titles - a.titles || b.wins - a.wins || b.winPct - a.winPct || b.elo - a.elo || (a.id < b.id ? -1 : 1))
    .map((r, i) => ({ rank: i + 1, ...r }));
  const rivalries = Object.values(C.pairs).filter((P) => P.meetings >= 2).map((P) => rivalryOf(C, P.a, P.b))
    .sort((x, y) => y.score - x.score || y.meetings - x.meetings || (x.a + x.b < y.a + y.b ? -1 : 1)).slice(0, 10);
  const robots = {};
  if (id) {
    const R = C.robots[id];
    if (R) {
      const h2h = {};
      for (const P of Object.values(C.pairs)) if (P.a === id || P.b === id) {
        const o = P.a === id ? P.b : P.a, x = h2hOf(C, id, o);
        h2h[o] = { m: x.meetings, w: x.aWins, l: x.bWins, d: x.draws, last: x.last };
      }
      const M = memory && memory.robots ? memory.robots[id] : null;
      robots[id] = careerOf(R, ranks, { h2h, memory: M ? M.vs : {}, arch: M ? M.arch : {}, self: M ? M.self : null });
    }
  } else for (const R of all.sort((a, b) => (a.id < b.id ? -1 : 1))) robots[R.id] = careerOf(R, ranks, null);
  return { v: 1, through: C.through, seasons: C.seasons.length, leaderboard: lb, champions: C.champions.slice().reverse(), rivalries, robots };
}
