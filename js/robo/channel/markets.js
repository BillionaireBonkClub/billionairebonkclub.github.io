// ROBO ARENA markets: odds (js/robo/odds.js matchOdds, via the season's engine) -> market books, and settlement from a
// match summary (js/robo/summary.js). Prices come from the same marketPrices() as MMA (js/sim/markets.js: whole cents,
// every book sums 1.00..1.03, never below the fair book), keyed by the slot's bet key 'r<season>:<slot>'.
import { ROSTER } from '../roster.js';

const nameOf = (id) => ROSTER.find(r => r.id === id)?.name || id;
export const METHOD_LABEL = { KO: 'Knockout', PIT: 'Pitted', OUT: 'Out of the arena', JUDGES: "Judges' decision" };
export const MARKET_TITLES = { winner: 'Winner', method: 'Method of victory', sever: 'A part gets cut off?', parts: 'Parts cut off', distance: 'Goes the distance?', first_elim: 'First eliminated' };

export const PARTS_LINE = { '1v1': { line: 2.5, over: 0.56 }, '2v2': { line: 8.5, over: 0.47 }, ffa4: { line: 8.5, over: 0.54 } };

/** team label of a 2v2 side */
export function teamLabel(args, t) { return args.robots.filter((_, i) => args.teams[i] === t).map(nameOf).join(' & '); }

/** odds (matchOdds output) + slot args -> { key, markets: [{ id, title, outcomes: [{ id, label, p }] }] } */
export function buildMarkets(args, odds) {
  const M = [];
  if (args.mode === '2v2') {
    M.push({ id: 'winner', title: MARKET_TITLES.winner, outcomes: [0, 1].map(t => ({ id: 't' + t, label: teamLabel(args, t), p: odds.team[t] })) });
  } else {
    M.push({ id: 'winner', title: MARKET_TITLES.winner, outcomes: args.robots.map(id => ({ id, label: nameOf(id), p: odds.win[id] })) });
  }
  M.push({ id: 'method', title: MARKET_TITLES.method, outcomes: ['KO', 'PIT', 'OUT', 'JUDGES'].map(k => ({ id: k, label: METHOD_LABEL[k], p: odds.method[k] })) });
  // 'A part gets cut off?' was ~98% yes (5 Dec): replaced by an over/under on the total. Lines and prices from Season 1's
  // first 110 matches (per mode, shrunk toward 50/50); old 'sever' bets still settle below.
  const PL = PARTS_LINE[args.mode] || PARTS_LINE['1v1'];
  M.push({ id: 'parts', title: `${MARKET_TITLES.parts}: over/under ${PL.line}`, outcomes: [{ id: 'over', label: `Over ${PL.line}`, p: PL.over }, { id: 'under', label: `Under ${PL.line}`, p: 1 - PL.over }] });
  M.push({ id: 'distance', title: MARKET_TITLES.distance, outcomes: [{ id: 'yes', label: 'Yes', p: odds.distance }, { id: 'no', label: 'No', p: 1 - odds.distance }] });
  if (args.mode === 'ffa4' && odds.firstElim) {
    M.push({ id: 'first_elim', title: MARKET_TITLES.first_elim, outcomes: args.robots.map(id => ({ id, label: nameOf(id), p: odds.firstElim[id] })) });
  }
  return { key: args.key, mode: args.mode, markets: M };
}

/** the winning outcome of a market from a summary, or null (void: refund). */
export function settleRobo(marketId, s) {
  const R = s.result, draw = R.method === 'DRAW';
  switch (marketId) {
    case 'winner':
      if (draw || !R.winners.length) return null;
      if (s.mode === '2v2') return R.winnerTeam == null ? null : 't' + R.winnerTeam;
      return R.winners[0];
    case 'method': return draw ? null : R.method;
    case 'sever': return (s.severs || 0) > 0 ? 'yes' : 'no';
    case 'parts': return (s.severs || 0) > (PARTS_LINE[s.mode] || PARTS_LINE['1v1']).line ? 'over' : 'under';
    case 'distance': return s.distance ? 'yes' : 'no';
    case 'first_elim': return s.firstEliminated ? s.firstEliminated.robot : null;
    default: return null;
  }
}
/** { marketId: winning outcome | null } for every market of a book */
export function settledMap(book, s) { const o = {}; for (const m of book.markets) o[m.id] = settleRobo(m.id, s); return o; }
