// AI SPORTS TENNIS markets: match books (winner, set betting, total games over/under, first set, tiebreak yes/no) and the
// day's tournament outright (bracket DP over pairwise win chances, re-priced after every revealed result). Settlement from a
// match summary (js/tennis/channel/sim.js summarizeMd). Prices come from MMA's marketPrices() (js/sim/markets.js: whole
// cents, every book 1.00..1.03, never below the fair book), keyed by the bet key ('t<day>:<k>' / 't<day>:out').

export const MARKET_TITLES = { winner: 'Match winner', sets: 'Set betting', games: 'Total games', first_set: 'First set winner', tiebreak: 'A tiebreak is played?', outright: 'Tournament winner' };
export const SET_SCORES = ['2-0', '2-1', '1-2', '0-2'];

const clampP = (p) => Math.min(0.97, Math.max(0.03, +p || 0.5));

/**
 * args: { key, players: [a, b] }, odds: { win: { a, b }, sets: { '2-0', '2-1', '1-2', '0-2' } (a's view), games: { line, over },
 * firstSet: { a, b }, tiebreak } , nameOf(id) -> label
 * -> { key, markets: [{ id, title, line?, outcomes: [{ id, label, p }] }] }
 */
export function buildMarkets(args, odds, nameOf = (x) => x) {
  const [a, b] = args.players, A = nameOf(a), B = nameOf(b);
  const M = [];
  M.push({ id: 'winner', title: MARKET_TITLES.winner, outcomes: [{ id: a, label: A, p: clampP(odds.win[a]) }, { id: b, label: B, p: clampP(odds.win[b]) }] });
  const S = odds.sets || {};
  M.push({ id: 'sets', title: MARKET_TITLES.sets, outcomes: [
    { id: '2-0', label: `${A} 2-0`, p: S['2-0'] }, { id: '2-1', label: `${A} 2-1`, p: S['2-1'] },
    { id: '1-2', label: `${B} 2-1`, p: S['1-2'] }, { id: '0-2', label: `${B} 2-0`, p: S['0-2'] }].map(o => ({ ...o, p: Math.max(0.02, +o.p || 0.02) })) });
  const line = odds.games?.line ?? 16.5;
  M.push({ id: 'games', title: `${MARKET_TITLES.games}: over/under ${line}`, line, outcomes: [{ id: 'over', label: `Over ${line}`, p: clampP(odds.games?.over ?? 0.5) }, { id: 'under', label: `Under ${line}`, p: clampP(1 - (odds.games?.over ?? 0.5)) }] });
  const F = odds.firstSet || odds.win;
  M.push({ id: 'first_set', title: MARKET_TITLES.first_set, outcomes: [{ id: a, label: A, p: clampP(F[a]) }, { id: b, label: B, p: clampP(F[b]) }] });
  const tb = clampP(odds.tiebreak ?? 0.35);
  M.push({ id: 'tiebreak', title: MARKET_TITLES.tiebreak, outcomes: [{ id: 'yes', label: 'Yes', p: tb }, { id: 'no', label: 'No', p: 1 - tb }] });
  return { key: args.key, markets: M };
}

/** the winning outcome of a match market from a summary, or null (void: refund) */
export function settleTennis(marketId, s, book = null) {
  if (!s || !s.winner) return null;
  const ret = !!s.retired;
  switch (marketId) {
    case 'winner': return s.winner;
    case 'sets': return ret ? null : s.setScore;
    case 'games': {
      if (ret) return null;
      const line = book?.markets?.find(m => m.id === 'games')?.line ?? s.gamesLine;
      return line == null ? null : s.games > line ? 'over' : 'under';
    }
    case 'first_set': return s.firstSet || null;
    case 'tiebreak': return ret ? (s.tiebreaks > 0 ? 'yes' : null) : s.tiebreaks > 0 ? 'yes' : 'no';
    default: return null;
  }
}
/** { marketId: winning outcome | null } for every market of a book */
export function settledMap(book, s) { const o = {}; for (const m of book.markets) o[m.id] = settleTennis(m.id, s, book); return o; }

/* ------------------------------------------------------------ the outright ------------------------------------------------------------ */
/**
 * Title chances for a 16-player single-elimination bracket. draw = 16 ids in bracket order (R16 match j = draw[2j] v
 * draw[2j+1]; QF j = winners of R16 2j, 2j+1; ...). winners = { matchIndex (0..14): id } of results already revealed.
 * pwin(a, b) = P(a beats b). -> { id: p } (eliminated players 0)
 */
export function titleChances(draw, winners, pwin) {
  // dist[node] = { id: p } of who comes out of that node
  let layer = draw.map(id => ({ [id]: 1 }));
  let m = 0;
  while (layer.length > 1) {
    const next = [];
    for (let j = 0; j < layer.length; j += 2, m++) {
      const L = layer[j], R = layer[j + 1], out = {};
      const known = winners?.[m];
      if (known) { out[known] = 1; next.push(out); continue; }
      for (const [a, pa] of Object.entries(L)) for (const [b, pb] of Object.entries(R)) {
        if (!pa || !pb) continue;
        const w = pwin(a, b);
        out[a] = (out[a] || 0) + pa * pb * w;
        out[b] = (out[b] || 0) + pa * pb * (1 - w);
      }
      next.push(out);
    }
    layer = next;
  }
  const res = {}; for (const id of draw) res[id] = layer[0][id] || 0;
  return res;
}
/** the outright book from title chances P ({ id: p }): still-alive players only (eliminated players can't be bought;
 *  their old bets just lose) */
export function buildOutright(day, draw, P, nameOf = (x) => x) {
  const alive = draw.filter(id => P[id] > 0);
  const outcomes = alive.map(id => ({ id, label: nameOf(id), p: Math.max(0.004, P[id]) })).sort((x, y) => y.p - x.p);
  return { key: `t${day}:out`, markets: [{ id: 'outright', title: MARKET_TITLES.outright, outcomes }], chances: P };
}
/** Elo-style fallback for P(a beats b) from ratings */
export const eloP = (ra, rb) => 1 / (1 + Math.pow(10, ((rb ?? 1500) - (ra ?? 1500)) / 400));
