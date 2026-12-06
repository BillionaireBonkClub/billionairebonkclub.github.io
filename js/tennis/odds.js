// AI SPORTS TENNIS odds: exact scoring DP (no-ad games, first-to-4 sets with a first-to-5 sudden-death tiebreak at 3-3,
// a first-to-7 sudden-death match tiebreak) over per-matchup serve-point probabilities. The serve-point table is measured from
// (tools/tennis/calibrate.mjs -> odds-cal.js); before calibration an attribute formula stands in.
// Pure + deterministic (no Math.random, no clock, no platform pow/exp). < 2 ms per match.
import { getPlayer, ROSTER } from './roster.js';
import { CAL } from './odds-cal.js';
import { ENGINE_VERSION } from './version.js';
import * as TT from './tournament.js';
import * as T1 from './engines/t1/odds.js';   // day 1 prices stay exactly as they were (frozen engine t1)

const TB_TO = 5, MTB_TO = 7; // set tiebreak first to 5, match tiebreak first to 7 (sudden death) = FORMAT
const R4 = (p) => Math.round(p * 10000) / 10000;
const clampP = (p) => (p < 0.005 ? 0.005 : p > 0.995 ? 0.995 : p);
const idOf = (x) => (typeof x === 'string' ? x : x.id);

const isT1 = (day) => day != null && +day < TT.V2_FROM_DAY;
// serve / return strength from attributes (also the fallback model); used to move the measured table by a day's condition
const srvOf = (A) => A.serve * 0.45 + A.serveAcc * 0.25 + A.fh * 0.15 + A.mental * 0.15;
const retOf = (B) => B.return * 0.45 + B.movement * 0.25 + B.bh * 0.15 + B.fh * 0.15;
// P(a wins a point on a's serve vs b); with conditions (t2 days): adjusted by training/age/injury attrs + fatigue
export function servePoint(a, b, ca, cb) {
  const p0 = servePoint0(a, b);
  if (!ca && !cb) return p0;
  const A0 = getPlayer(idOf(a)).attrs, B0 = getPlayer(idOf(b)).attrs;
  const dS = ca ? srvOf(ca.attrs) - srvOf(A0) : 0, dR = cb ? retOf(cb.attrs) - retOf(B0) : 0;
  const p = p0 + (dS - dR) * 0.0045 - 0.03 * (ca ? ca.fatigue : 0) + 0.03 * (cb ? cb.fatigue : 0);
  return p < 0.3 ? 0.3 : p > 0.9 ? 0.9 : p;
}
function servePoint0(a, b) {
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
const shrink = (p) => 0.5 + (p - 0.5) * (CAL.shrink || 1);
export function _clearCache() { cache.clear(); }   // (tools/tennis/calibrate.mjs only)
// matchOdds(p1, p2) -> see docs/tennis-api.md
// opts.day: day 1 -> the frozen t1 odds; t2 days -> conditions of that day (opts.cond = [ca, cb] overrides, e.g. a later
// round with today's fatigue). The final match price is shrunk toward 50 % by CAL.shrink (day form / nerves / momentum make
// matches more random than independent points; measured by tools/tennis/calibrate.mjs).
export function matchOdds(p1, p2, opts = {}) {
  if (isT1(opts.day)) return T1.matchOdds(p1, p2, opts);
  const a = idOf(p1), b = idOf(p2);
  let ca = null, cb = null;
  if (opts.cond) { ca = opts.cond[0]; cb = opts.cond[1]; }
  else if (opts.day != null && +opts.day >= TT.V2_FROM_DAY) { try { ca = TT.conditionsFor(+opts.day, a); cb = TT.conditionsFor(+opts.day, b); } catch (e) { ca = cb = null; } }
  const key = a + '|' + b + '|' + (ca || cb ? (opts.cond ? JSON.stringify(opts.cond.map((c) => c && [c.attrs, c.fatigue])) : 'd' + opts.day) : '');
  if (cache.has(key)) return cache.get(key);
  const pA0 = servePoint(a, b, ca, cb), pB0 = servePoint(b, a, cb, ca);
  // t2: a match is a mixture of days: one player sharper, both normal, the other sharper (CAL.formDelta on the serve
  // points). This captures the good/bad-day variance (more lopsided scores = fewer games) that independent points miss.
  const FD = CAL.formDelta || 0;
  const states = FD ? [[0.25, FD], [0.5, 0], [0.25, -FD]] : [[1, 0]];
  let win = 0, first = 0, tb = 0;
  const sets = { '2-0': 0, '2-1': 0, '1-2': 0, '0-2': 0 };
  const games = new Map();
  const addG = (g, x) => games.set(g, (games.get(g) || 0) + x);
  let hA = 0, hB = 0;
  for (const [ws, d] of states) {
    const pA = pA0 + d, pB = pB0 - d;
    const hA1 = holdProb(pA), hB1 = holdProb(pB);
    hA += ws * holdProb(pA0 + d); hB += ws * holdProb(pB0 - d);
    for (const start of [0, 1]) {
      const w0 = 0.5 * ws;
      const s1 = setDist(hA1, hB1, pA, pB, start);
      for (const [k1, x1] of s1) {
        const [a1, b1, n1] = k1.split(',').map(Number);
        const A1 = a1 > b1;
        if (A1) first += w0 * x1;
        const s2 = setDist(hA1, hB1, pA, pB, n1);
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
  }
  const pA = pA0, pB = pB0;
  // games line: the x.5 line closest to 50/50
  const ks = [...games.keys()].sort((x, y) => x - y);
  let mean = 0; for (const k of ks) mean += k * games.get(k);
  const overAt = (x) => { let o = 0; for (const k of ks) if (k > x) o += games.get(k); return o; };
  let line = ks[0] + 0.5, bestD = 9;
  for (const k of ks) {
    const d = Math.abs(overAt(k + 0.5) - 0.5);
    if (d < bestD) { bestD = d; line = k + 0.5; }
  }
  const over = overAt(line);
  const res = {
    engine: CAL.engine || ENGINE_VERSION, calibrated: !!(CAL.pserve && CAL.pserve[a]),
    players: [a, b],
    p1Win: R4(clampP(shrink(win))), p2Win: R4(clampP(1 - shrink(win))),
    sets: { '2-0': R4(sets['2-0']), '2-1': R4(sets['2-1']), '1-2': R4(sets['1-2']), '0-2': R4(sets['0-2']) },
    firstSet: { p1: R4(first), p2: R4(1 - first) },
    games: { line, over: R4(over), under: R4(1 - over), mean: Math.round(mean * 100) / 100 },
    tiebreak: { yes: R4(tb), no: R4(1 - tb) },
    holds: [R4(hA), R4(hB)], serve: [R4(pA), R4(pB)],
  };
  cache.set(key, res);
  while (cache.size > 4000) cache.delete(cache.keys().next().value);
  return res;
}

// outrightOdds(day, { upToSlot }) -> { [id]: P(title) } for the 16 entrants (results of slots < upToSlot are known)
export function outrightOdds(day, opts = {}) {
  if (isT1(day)) return T1.outrightOdds(day, opts);
  const upTo = opts.upToSlot || 0;
  const draw = TT.dayDraw(day);
  const res = upTo > 0 ? TT.dayResults(day) : [];
  const P = (x, y) => matchOdds(x, y, { day }).p1Win;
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

TT._setOdds({ matchOdds });
