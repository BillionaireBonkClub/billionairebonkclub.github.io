// Tennis match summary (small JSON, a pure function of MatchData) + a day fold. See docs/tennis-api.md.
import { ENGINE_VERSION } from './version.js';

const SMALL = ['points', 'aces', 'dfs', 'firstPct', 'servePtsWon', 'servePts', 'returnPtsWon', 'winners', 'ues', 'forced',
  'bpFaced', 'bpSaved', 'bpChances', 'bpWon', 'netPts', 'netWon', 'distance', 'topServe', 'holds', 'serviceGames', 'breaks', 'longest'];

export function summarize(md) {
  const r = md.result;
  const stats = md.stats.map((s) => { const o = {}; for (const k of SMALL) o[k] = s[k]; return o; });
  return {
    v: 1, engine: md.engine || ENGINE_VERSION, seed: md.seed, day: md.day ?? null, round: md.round ?? null, slot: md.slot ?? null,
    players: md.players.slice(), winner: r.winner, loser: 1 - r.winner,
    score: r.score, sets: r.sets.map((s) => s.slice()), setsWon: r.setsWon.slice(), games: r.games.slice(), totalGames: r.totalGames,
    tiebreaks: r.tiebreaks, tiebreakPlayed: r.sets.slice(0, 2).some((s) => s[0] + s[1] === 7), firstSet: r.firstSet,
    matchTiebreak: r.matchTiebreak, duration: md.duration, points: md.points.length,
    longestRally: Math.max(0, ...md.points.map((p) => p.rally)),
    stats, scouting: md.scouting ? md.scouting.map((x) => ({ ...x })) : [null, null], hash: md.hash,
    // t2 only (small): how it felt
    ...(md.post ? { post: { margin: md.post.margin, comeback: md.post.comeback, booms: md.post.booms.slice(), escalations: md.post.escalations,
      dayForm: md.post.dayForm.slice(), saved: md.post.saved.map((x) => ({ ...x })) } } : {}),
  };
}

// foldDay(summaries) -> { [id]: { played, won, lost, setsW, setsL, gamesW, gamesL, aces, winners, ues, best: round reached } }
const ORDER = { R16: 1, QF: 2, SF: 3, F: 4 };
export function foldDay(summaries) {
  const S = {};
  const rec = (id) => S[id] || (S[id] = { id, played: 0, won: 0, lost: 0, setsW: 0, setsL: 0, gamesW: 0, gamesL: 0, aces: 0, winners: 0, ues: 0, best: null, champion: false });
  for (const s of summaries || []) {
    if (!s) continue;
    s.players.forEach((id, k) => {
      const r = rec(id);
      r.played++; if (s.winner === k) r.won++; else r.lost++;
      r.setsW += s.setsWon[k]; r.setsL += s.setsWon[1 - k];
      r.gamesW += s.games[k]; r.gamesL += s.games[1 - k];
      r.aces += s.stats[k].aces; r.winners += s.stats[k].winners; r.ues += s.stats[k].ues;
      if (!r.best || ORDER[s.round] > ORDER[r.best]) r.best = s.round;
      if (s.round === 'F' && s.winner === k) r.champion = true;
    });
  }
  return S;
}
