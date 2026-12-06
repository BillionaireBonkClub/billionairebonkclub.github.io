// AI SPORTS TENNIS odds: exact scoring DP (no-ad games, first-to-4 sets with a first-to-5 sudden-death tiebreak at 3-3,
// a first-to-7 sudden-death match tiebreak) over per-matchup serve-point probabilities. The serve-point table is measured from
// (tools/tennis/calibrate.mjs -> odds-cal.js); before calibration an attribute formula stands in.
// Pure + deterministic (no Math.random, no clock, no platform pow/exp). < 2 ms per match.
import { getPlayer, ROSTER } from './roster.js';
import { CAL } from './odds-cal.js';
import { ENGINE_VERSION } from './version.js';
import * as TT from '../../tournament.js';   // (frozen copy: the live tournament module routes day 1 to this engine)

const TB_TO = 5, MTB_TO = 7; // set tiebreak first to 5, match tiebreak first to 7 (sudden death) = FORMAT
const R4 = (p) => Math.round(p * 10000) / 10000;
const clampP = (p) => (p < 0.005 ? 0.005 : p > 0.995 ? 0.995 : p);
const idOf = (x) => (typeof x === 'string' ? x : x.id);

// P(a wins a point on a's serve vs b)
export function servePoint(a, b) {
  const ia = idOf(a), ib = idOf(b);
  const row = CAL.pserve && CAL.pserve[ia];
  if (row && row[ib] != null) return row[ib];
  const A = getPlayer(ia).attrs, B = getPlayer(ib).attrs;
  const srv = (A.serve * 0.45 + A.serveAcc * 0.25 + A.fh * 0.15 + A.mental * 0.15);
  const ret = (B.return * 0.45 + B.movement * 0.25 + B.bh * 0.15 + B.fh * 0.15);
  return 0.6 + (srv - ret) * 0.0045;
}

// P(server holds) in a no-ad game
export function holdProb(p) {
  const q = 1 - p, p4 = p * p * p * p;
  return p4 * (1 + 4 * q + 10 * q * q) + 20 * p * p * p * q * q * q * p;
}

// tiebreak: first to `to` (sudden death at (to-1)-all). pA, pB = serve-point win probs; first = 0|1 who serves first. -> P(A wins)
function tiebreak(pA, pB, first, to) {
  const srv = (n) => (n === 0 ? first : (Math.floor((n - 1) / 2) % 2 === 0 ? 1 - first : first));
  let cur = new Map([['0,0', 1]]);
  let win = 0;
  // sudden death at (to-1)-(to-1): the next point decides
  for (let n = 0; n < 2 * to; n++) {
    const nxt = new Map();
    for (const [k, pr] of cur) {
      const [a, b] = k.split(',').map(Number);
      const s = srv(a + b);
      const pa = s === 0 ? pA : 1 - pB;
      const add = (aa, bb, x) => {
        if (aa >= to) { win += x; return; }
        if (bb >= to) return;
        const kk = aa + ',' + bb; nxt.set(kk, (nxt.get(kk) || 0) + x);
      };
      add(a + 1, b, pr * pa); add(a, b + 1, pr * (1 - pa));
    }
    cur = nxt;
    if (!cur.size) break;
  }
  return win;
}

// one set: -> Map 'g0,g1,next' -> prob (next = who serves first next set)
function setDist(hA, hB, pA, pB, first) {
  const out = new Map();
  const put = (k, x) => out.set(k, (out.get(k) || 0) + x);
  let cur = new Map([['0,0,' + first, 1]]);
  for (let step = 0; step < 8 && cur.size; step++) {
    const nxt = new Map();
    for (const [k, pr] of cur) {
      const [a, b, s] = k.split(',').map(Number);
      if (a === 3 && b === 3) {
        const w = tiebreak(pA, pB, s, TB_TO);
        put('4,3,' + (1 - s), pr * w); put('3,4,' + (1 - s), pr * (1 - w));
        continue;
      }
      const h = s === 0 ? hA : hB;
      const pAwins = s === 0 ? h : 1 - h;
      for (const [aa, bb, x] of [[a + 1, b, pr * pAwins], [a, b + 1, pr * (1 - pAwins)]]) {
        const kk = aa + ',' + bb + ',' + (1 - s);
        if (aa === 4 || bb === 4) put(kk, x); else nxt.set(kk, (nxt.get(kk) || 0) + x);
      }
    }
    cur = nxt;
  }
  return out;
}

const cache = new Map();
// matchOdds(p1, p2) -> see docs/tennis-api.md
export function matchOdds(p1, p2, opts = {}) {
  const a = idOf(p1), b = idOf(p2);
  const key = a + '|' + b;
  if (cache.has(key)) return cache.get(key);
  const pA = servePoint(a, b), pB = servePoint(b, a);
  const hA = holdProb(pA), hB = holdProb(pB);
  let win = 0, first = 0, tb = 0;
  const sets = { '2-0': 0, '2-1': 0, '1-2': 0, '0-2': 0 };
  const games = new Map();
  const addG = (g, x) => games.set(g, (games.get(g) || 0) + x);
  for (const start of [0, 1]) {
    const w0 = 0.5;
    const s1 = setDist(hA, hB, pA, pB, start);
    for (const [k1, x1] of s1) {
      const [a1, b1, n1] = k1.split(',').map(Number);
      const A1 = a1 > b1;
      if (A1) first += w0 * x1;
      const s2 = setDist(hA, hB, pA, pB, n1);
      for (const [k2, x2] of s2) {
        const [a2, b2, n2] = k2.split(',').map(Number);
        const A2 = a2 > b2;
        const x = w0 * x1 * x2;
        const g = a1 + b1 + a2 + b2;
        const tbp = a1 + b1 === 7 || a2 + b2 === 7;
        if (tbp) tb += x;
        if (A1 && A2) { win += x; sets['2-0'] += x; addG(g, x); }
        else if (!A1 && !A2) { sets['0-2'] += x; addG(g, x); }
        else {
          const m = tiebreak(pA, pB, n2, MTB_TO);
          win += x * m; sets['2-1'] += x * m; sets['1-2'] += x * (1 - m);
          addG(g + 1, x);
        }
      }
    }
  }
  // games line: the x.5 line closest to 50/50
  const ks = [...games.keys()].sort((x, y) => x - y);
  let mean = 0; for (const k of ks) mean += k * games.get(k);
  let line = ks[0] + 0.5, bestD = 9;
  for (const k of ks) {
    let over = 0; for (const kk of ks) if (kk > k + 0.5) over += games.get(kk);
    const d = Math.abs(over - 0.5);
    if (d < bestD) { bestD = d; line = k + 0.5; }
  }
  let over = 0; for (const k of ks) if (k > line) over += games.get(k);
  const res = {
    engine: CAL.engine || ENGINE_VERSION, calibrated: !!(CAL.pserve && CAL.pserve[a]),
    players: [a, b],
    p1Win: R4(clampP(win)), p2Win: R4(clampP(1 - win)),
    sets: { '2-0': R4(sets['2-0']), '2-1': R4(sets['2-1']), '1-2': R4(sets['1-2']), '0-2': R4(sets['0-2']) },
    firstSet: { p1: R4(first), p2: R4(1 - first) },
    games: { line, over: R4(over), under: R4(1 - over), mean: Math.round(mean * 100) / 100 },
    tiebreak: { yes: R4(tb), no: R4(1 - tb) },
    holds: [R4(hA), R4(hB)], serve: [R4(pA), R4(pB)],
  };
  void opts;
  cache.set(key, res);
  return res;
}

// outrightOdds(day, { upToSlot }) -> { [id]: P(title) } for the 16 entrants (results of slots < upToSlot are known)
export function outrightOdds(day, opts = {}) {
  const upTo = opts.upToSlot || 0;
  const draw = TT.dayDraw(day);
  const res = upTo > 0 ? TT.dayResults(day) : [];
  const P = (x, y) => matchOdds(x, y).p1Win;
  const dist = [];
  for (let slot = 0; slot < TT.SLOTS; slot++) {
    const d = new Map();
    if (slot < upTo) { const r = res[slot]; d.set(r.players[r.winner], 1); }
    else if (slot < 8) {
      const x = draw.entrants[2 * slot], y = draw.entrants[2 * slot + 1];
      const p = P(x, y); d.set(x, p); d.set(y, 1 - p);
    } else {
      const [fa, fb] = TT.slotFeeders(slot);
      for (const [x, px] of dist[fa]) for (const [y, py] of dist[fb]) {
        const p = P(x, y);
        d.set(x, (d.get(x) || 0) + px * py * p);
        d.set(y, (d.get(y) || 0) + px * py * (1 - p));
      }
    }
    dist.push(d);
  }
  const out = {};
  for (const id of draw.entrants) out[id] = R4(dist[TT.SLOTS - 1].get(id) || 0);
  return out;
}
export { ROSTER };
