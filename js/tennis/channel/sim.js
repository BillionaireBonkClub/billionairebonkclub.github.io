// The channel's one door into the tennis simulation (TENNIS-SIM, docs/tennis-api.md: js/tennis/{roster,tournament,odds,
// engine}.js; the stand-in js/tennis/channel/stub.js only while those modules are missing). One shape for the live page,
// the markets and the sub-pages:
//   await loadSim() -> { real, engine }
//   getRoster() / playerOf(id) / nameOf(id)
//   dayCard(day) -> { day, draw: [16 ids in bracket order], seeds: { id: n }, ratings: { id: r }, out: [ids sitting out] }
//   argsFor(card, k, winners) -> { key, day, k, round, players: [a, b], seed, simOpts } | null (feeder result unknown)
//   simulate(args) -> MatchData;  summarizeMd(md, args) -> summary (below);  oddsFor(args, card) -> odds;  pwin(a, b, card)
//   outrightFor(card, winners, nRevealed) -> { id: P(title) }
// Node + browser + worker safe (no DOM). MatchData v1 uses player INDICES (0|1) in by/winner/server/thought.player.
import * as STUB from './stub.js';
import { keyOf, ROUND_OF } from './schedule.js';
import { titleChances } from './markets.js';

let M = null, loading = null;
async function tryImport(p) { try { return await import(p); } catch (e) { return null; } }
export function loadSim() {
  if (!loading) loading = (async () => {
    const [roster, tour, odds, engine] = await Promise.all([tryImport('../roster.js'), tryImport('../tournament.js'), tryImport('../odds.js'), tryImport('../engine.js')]);
    const real = !!(roster?.ROSTER && tour?.dayDraw && tour?.matchArgs && engine?.engineFor);
    M = { real, roster, tour, odds, engine };
    // (only when the SIM says a snapshot is published: a missing file would be a console error on every page load)
    const snapUrl = tour?.SNAPSHOT_URL || (tour?.HAS_SNAPSHOT ? '/data/tennis-snapshot.json' : null);
    if (real && tour.loadSnapshot && snapUrl && typeof fetch !== 'undefined') {
      // past days' ratings: the snapshot keeps the catch-up fast (optional: without it everything is computed)
      try { const r = await fetch(new URL(snapUrl, typeof location !== 'undefined' ? location.href : import.meta.url)); if (r.ok) tour.loadSnapshot(await r.json()); } catch (e) { /* computed instead */ }
    }
    return { real, engine: real ? 'sim' : 'stub' };
  })();
  return loading;
}
export const simReal = () => !!M?.real;

/* ---------------- roster ---------------- */
export function getRoster() { return M?.real ? M.roster.ROSTER : STUB.ROSTER; }
let rosterMap = null, rosterSrc = null;
export function playerOf(id) {
  const R = getRoster();
  if (rosterSrc !== R) { rosterSrc = R; rosterMap = new Map(R.map(p => [p.id, p])); }
  return rosterMap.get(id) || null;
}
export const nameOf = (id) => playerOf(id)?.name || String(id ?? '');
export const styleLabel = (s) => (M?.real && M.roster.STYLES?.[s]?.label) || String(s || '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());

/* ---------------- the day's tournament ---------------- */
const cardMemo = new Map();
export async function dayCard(day) {
  if (cardMemo.has(day)) return cardMemo.get(day);
  let card;
  if (M?.real) {
    const d = await M.tour.dayDraw(day);
    card = { day, draw: d.entrants, seeds: d.seeds || {}, ratings: d.ratings || {}, out: d.sittingOut || [] };
  } else { const d = STUB.dayDraw(day); card = { ...d, out: STUB.ROSTER.map(p => p.id).filter(id => !d.draw.includes(id)) }; }
  cardMemo.set(day, card);
  while (cardMemo.size > 8) cardMemo.delete(cardMemo.keys().next().value);
  return card;
}
/** match k's two feeder matches (QF 8 = winners of 0 and 1, ..., F 14 = 12 + 13); R16 = null */
export function feeders(k) {
  if (k < 8) return null;
  const base = k < 12 ? 0 : k < 14 ? 8 : 12, j = k - (k < 12 ? 8 : k < 14 ? 12 : 14);
  return [base + 2 * j, base + 2 * j + 1];
}
export function playersOf(card, k, winners = {}) {
  if (k < 8) return [card.draw[2 * k], card.draw[2 * k + 1]];
  const [x, y] = feeders(k);
  return [winners[x] || null, winners[y] || null];
}
/** the slot's sim args. winners: { k: id } of the earlier matches (the bracket's later rounds need them) */
export function argsFor(card, k, winners = {}) {
  const players = playersOf(card, k, winners);
  if (!players[0] || !players[1]) return null;
  let simOpts = null;
  if (M?.real) simOpts = M.tour.matchArgs(card.day, k);
  const seed = simOpts?.seed ?? `ten:${card.day}:${k}:${players.join('-')}`;
  // (the SIM may order the pair differently, e.g. the higher seed first: its order is the match's; only a different PAIR is wrong)
  if (simOpts && !(players.includes(simOpts.p1) && players.includes(simOpts.p2))) {
    console.warn(`[tennis] slot ${k}: bracket says ${players.join(' v ')}, sim says ${simOpts.p1} v ${simOpts.p2}`);
  }
  return { key: keyOf(card.day, k), day: card.day, k, round: ROUND_OF(k), players: simOpts ? [simOpts.p1, simOpts.p2] : players, seed, simOpts };
}

/* ---------------- one match ---------------- */
export async function simulate(args) {
  if (M?.real) {
    const eng = await M.engine.engineFor(args.day);
    return eng.simulateMatch(args.simOpts || { p1: args.players[0], p2: args.players[1], seed: args.seed, day: args.day, round: args.round });
  }
  return STUB.simulateMatch({ p1: args.players[0], p2: args.players[1], seed: args.seed });
}
/** player index (0|1) or id -> id */
export const pid = (md, x) => (typeof x === 'number' ? md.players[x] : x);

/**
 * The summary a result needs (markets, pages, commentary; never shown before the reveal):
 * { key, day, k, round, players, winner, loser (ids), sets: [[a, b]...] (p1 first), setDetail, setsWon, setScore ('2-0' |
 *   '2-1' | '1-2' | '0-2', p1's view), score (p1's view, '4-2 3-4(5) 10-7'), scoreW (the winner's view), games (total; a
 *   match tiebreak = 1), tiebreaks (3-3 set tiebreaks), firstSet (id), matchTiebreak, retired, points, endT, stats, hash }
 */
export function summarizeMd(md, args = {}) {
  const ids = md.players, R = md.result || {};
  const S = setsFromPoints(md);
  const sets = Array.isArray(R.sets) && Array.isArray(R.sets[0]) ? R.sets : S.map(x => x.g);
  const won = (Array.isArray(R.setsWon) && R.setsWon) || [sets.filter(g => g[0] > g[1]).length, sets.filter(g => g[1] > g[0]).length];
  const wi = typeof R.winner === 'number' ? R.winner : R.winner != null ? ids.indexOf(R.winner) : won[0] > won[1] ? 0 : 1;
  const winner = ids[wi], li = 1 - wi;
  const det = sets.map((g, i) => ({ g, tb: !!S[i]?.tb, mtb: !!S[i]?.mtb || (i === 2 && Math.max(...g) >= 7), tbPts: S[i]?.tbPts || null }));
  const fmtSet = (x, a, b) => `${x.g[a]}-${x.g[b]}${x.tb && x.tbPts ? `(${Math.min(x.tbPts[0], x.tbPts[1])})` : ''}`;
  const score = (md.v >= 1 && R.score) || det.map(x => fmtSet(x, 0, 1)).join(' ');
  const scoreW = det.map(x => fmtSet(x, wi, li)).join(' ') + (R.retired ? ' ret.' : '');
  const games = R.totalGames ?? det.reduce((a, x) => a + (x.mtb ? 1 : x.g[0] + x.g[1]), 0);
  const tbs = R.tiebreaks ?? det.filter(x => x.tb).length;
  const fs = typeof R.firstSet === 'number' ? ids[R.firstSet] : R.firstSet || (sets[0] ? (sets[0][0] > sets[0][1] ? ids[0] : ids[1]) : null);
  return {
    key: args.key, day: args.day ?? md.day, k: args.k, round: args.round ?? md.round, players: ids.slice(), winner, loser: ids[li],
    sets, setDetail: det, setsWon: won, setScore: `${won[0]}-${won[1]}`, score, scoreW, games, tiebreaks: tbs,
    firstSet: fs, matchTiebreak: R.matchTiebreak ?? det.some(x => x.mtb), retired: !!R.retired,
    points: (md.points || []).length, stats: md.stats || {}, hash: md.hash, engine: md.engine,
    endT: md.timeline?.length ? md.timeline[md.timeline.length - 1].t1 : 0, duration: md.duration ?? null,
  };
}
/** per-set games from the points (p1 first): [{ g: [a, b], tb, mtb, tbPts }] */
export function setsFromPoints(md) {
  const ids = md.players, out = [], bySet = new Map();
  for (const p of md.points || []) bySet.set(p.set, p);
  const mtbFmt = md.format && (md.format === 'fast4' || md.format.finalSet === 'match_tiebreak');
  for (const [s, last] of [...bySet.entries()].sort((a, b) => a[0] - b[0])) {
    const wi = typeof last.winner === 'number' ? last.winner : ids.indexOf(last.winner);
    const sb = last.score_before || {};
    const g = (sb.games || [0, 0]).slice(), P = (sb.points || [0, 0]).map(x => +x || 0);
    if ((s === 3 && mtbFmt) || last.mtb) { P[wi]++; out.push({ g: P, tb: false, mtb: true }); continue; }
    const tb = g[0] === 3 && g[1] === 3;
    g[wi]++;
    const q = P.slice(); q[wi]++;
    out.push({ g, tb, mtb: false, tbPts: tb ? q : null });
  }
  return out;
}

/* ---------------- odds ---------------- */
const oddsMemo = new Map();
function realOdds(a, b, card) {
  const k = `${card.day}:${a}:${b}`;
  if (!oddsMemo.has(k)) { oddsMemo.set(k, M.odds.matchOdds(a, b, { day: card.day, ratings: card.ratings })); while (oddsMemo.size > 300) oddsMemo.delete(oddsMemo.keys().next().value); }
  return oddsMemo.get(k);
}
export function pwin(a, b, card) {
  if (M?.real && M.odds?.matchOdds) { try { const o = realOdds(a, b, card); if (Number.isFinite(o.p1Win)) return o.p1Win; } catch (e) { /* fall back */ } }
  return STUB.pwin(a, b, card.ratings);
}
/** -> { win: {a,b}, sets: {'2-0','2-1','1-2','0-2'} (a's view), games: { line, over }, firstSet: {a,b}, tiebreak (P yes) } */
export function oddsFor(args, card) {
  const [a, b] = args.players;
  if (M?.real && M.odds?.matchOdds) {
    const o = realOdds(a, b, card);
    return { win: { [a]: o.p1Win, [b]: o.p2Win }, sets: o.sets, games: { line: o.games.line, over: o.games.over }, firstSet: { [a]: o.firstSet.p1, [b]: o.firstSet.p2 }, tiebreak: o.tiebreak.yes };
  }
  return STUB.matchOdds(a, b, card.ratings);
}
/** P(title) for every entrant given the revealed winners ({ k: id }); the SIM's outrightOdds when it agrees on the bracket */
export function outrightFor(card, winners, nRevealed) {
  if (M?.real && M.odds?.outrightOdds) {
    try {
      const o = M.odds.outrightOdds(card.day, { upToSlot: nRevealed });
      // only trust it if it knows exactly the results we have revealed (a knocked-out player must be at 0)
      const losers = Object.entries(winners).map(([k, w]) => playersOf(card, +k, winners).find(x => x !== w)).filter(Boolean);
      if (o && losers.every(id => !(o[id] > 0))) return o;
    } catch (e) { /* the DP below */ }
  }
  return titleChances(card.draw, winners, (x, y) => pwin(x, y, card));
}
