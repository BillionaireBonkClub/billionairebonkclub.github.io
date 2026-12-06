// Prediction markets (contract §7). Free play points only.
import { engineFor } from './engine.js';
import { seasonOf } from './schedule.js';
import { sha256HexSync } from './fair.js';
import { hash32 } from './rng.js';

const clampP = p => (p < 0.02 ? 0.02 : p > 0.98 ? 0.98 : p);
const yieldNow = () => new Promise(res => setTimeout(res, 0));

function isFinish(m) { return m === 'KO' || m === 'TKO' || m === 'SUB'; }
function roundsOf(opts) {
  const r = opts && opts.rounds !== undefined ? Math.floor(+opts.rounds) : opts && (opts.title || opts.main || opts.finale) ? 5 : 3;
  return r >= 1 && r <= 9 ? r : 3;
}

// Monte Carlo over n seeds that are NOT the real one: sha256("mc:" + cycle + ":" + i)
// opts (v2, optional): { brains: [redBrain, blueBrain] } or { career } (a Career at this cycle: brains are
// taken from it). Pass the career-adjusted profiles (career.profileAt) as red/blue.
// opts.rounds (v3): the bout's scheduled rounds (5 for a title fight, else 3; default 3, or 5 if opts.title).
// The 'round' market then has outcomes r1..rN + distance.
export async function computeOdds(red, blue, cycle, n = 300, onProgress, opts = {}) {
  let brains = opts && opts.brains ? opts.brains : null;
  if (!brains && opts && opts.career && opts.career.brains) brains = [opts.career.brains[red.id], opts.career.brains[blue.id]];
  if (brains && (!brains[0] || !brains[1])) brains = null;
  const rounds = roundsOf(opts);
  // CONTRACT-V5: the engine of the bout's season (opts.season, else the season of `cycle`)
  const season = opts && opts.season !== undefined && opts.season !== null ? opts.season : Number.isFinite(+cycle) ? seasonOf(Math.floor(+cycle)) : undefined;
  const simulateFight = engineFor(season).simulateFight;
  const c = {
    red: 0, blue: 0,
    red_ko: 0, red_sub: 0, red_dec: 0, blue_ko: 0, blue_sub: 0, blue_dec: 0,
    distance: 0, kd: 0, td: 0, fotn: 0,
  };
  for (let r = 1; r <= rounds; r++) c['r' + r] = 0;
  const sigs = [];
  for (let i = 0; i < n; i++) {
    const seed = sha256HexSync('mc:' + cycle + ':' + i);
    const fd = simulateFight({ red, blue, seed, frames: false, brains, rounds, season, ...(opts && opts.plans ? { plans: opts.plans } : {}) }); // v6: the coach plans (Season 4+)
    const r = fd.result;
    if (r.winner === 0) c.red++; else if (r.winner === 1) c.blue++;
    if (r.winner !== null) {
      const side = r.winner === 0 ? 'red' : 'blue';
      const k = r.method === 'KO' || r.method === 'TKO' ? 'ko' : r.method === 'SUB' ? 'sub' : 'dec';
      c[side + '_' + k]++;
    }
    if (isFinish(r.method)) c['r' + r.round]++; else c.distance++;
    if (fd.stats[0].kdown + fd.stats[1].kdown > 0) c.kd++;
    if (fd.stats[0].td + fd.stats[1].td > 0) c.td++;
    if (isFinish(r.method) && r.round === 1 && r.time <= 60) c.fotn++;
    sigs.push(fd.stats[0].sigLanded + fd.stats[1].sigLanded);
    if ((i + 1) % 20 === 0) {
      if (onProgress) onProgress((i + 1) / n);
      await yieldNow();
    }
  }
  if (onProgress) onProgress(1);
  // sig strikes line: the MC median, on the .5 (a real book sets its own line)
  sigs.sort((a, b) => a - b);
  const median = sigs.length ? sigs[Math.floor(sigs.length / 2)] : 42;
  const line = Math.floor(median) + 0.5;
  let over = 0;
  for (const s of sigs) if (s > line) over++;
  const sm = (k, kOutcomes) => clampP((k + 1) / (n + kOutcomes)); // add-1 smoothing
  const R = red.name, B = blue.name;
  const roundOutcomes = [];
  for (let r = 1; r <= rounds; r++) roundOutcomes.push({ id: 'r' + r, label: 'Round ' + r, p: sm(c['r' + r], rounds + 1) });
  roundOutcomes.push({ id: 'distance', label: 'Goes the distance', p: sm(c.distance, rounds + 1) });
  return {
    n, cycle, rounds,
    markets: [
      { id: 'winner', title: 'Winner', outcomes: [
        { id: 'red', label: R, p: sm(c.red, 2) }, { id: 'blue', label: B, p: sm(c.blue, 2) }] },
      { id: 'method', title: 'Method of victory', outcomes: [
        { id: 'red_ko', label: `${R} by KO/TKO`, p: sm(c.red_ko, 6) },
        { id: 'red_sub', label: `${R} by submission`, p: sm(c.red_sub, 6) },
        { id: 'red_dec', label: `${R} by decision`, p: sm(c.red_dec, 6) },
        { id: 'blue_ko', label: `${B} by KO/TKO`, p: sm(c.blue_ko, 6) },
        { id: 'blue_sub', label: `${B} by submission`, p: sm(c.blue_sub, 6) },
        { id: 'blue_dec', label: `${B} by decision`, p: sm(c.blue_dec, 6) }] },
      { id: 'round', title: 'When does it end?', outcomes: roundOutcomes },
      { id: 'kd', title: 'Knockdown in the fight?', outcomes: [
        { id: 'yes', label: 'Yes', p: sm(c.kd, 2) }, { id: 'no', label: 'No', p: sm(n - c.kd, 2) }] },
      { id: 'td', title: 'Takedown landed?', outcomes: [
        { id: 'yes', label: 'Yes', p: sm(c.td, 2) }, { id: 'no', label: 'No', p: sm(n - c.td, 2) }] },
      { id: 'sig', title: 'Total significant strikes landed', line, outcomes: [
        { id: 'over', label: `Over ${line}`, p: sm(over, 2) }, { id: 'under', label: `Under ${line}`, p: sm(n - over, 2) }] },
      { id: 'fotn', title: 'Ends inside 60 seconds?', outcomes: [
        { id: 'yes', label: 'Yes', p: sm(c.fotn, 2) }, { id: 'no', label: 'No', p: sm(n - c.fotn, 2) }] },
    ],
  };
}

// winning outcome id, or null = void/refund (e.g. a draw in the winner market)
export function settle(market, fd) {
  const id = typeof market === 'string' ? market : market.id;
  const r = fd.result;
  const fin = isFinish(r.method);
  switch (id) {
    case 'winner': return r.winner === null ? null : r.winner === 0 ? 'red' : 'blue';
    case 'method': {
      if (r.winner === null) return null;
      const k = r.method === 'KO' || r.method === 'TKO' ? 'ko' : r.method === 'SUB' ? 'sub' : 'dec';
      return (r.winner === 0 ? 'red_' : 'blue_') + k;
    }
    case 'round': return fin ? 'r' + r.round : 'distance';
    case 'kd': return fd.stats[0].kdown + fd.stats[1].kdown > 0 ? 'yes' : 'no';
    case 'td': return fd.stats[0].td + fd.stats[1].td > 0 ? 'yes' : 'no';
    case 'sig': {
      const line = typeof market === 'object' && market.line !== undefined ? market.line : 42.5;
      return fd.stats[0].sigLanded + fd.stats[1].sigLanded > line ? 'over' : 'under';
    }
    case 'fotn': return fin && r.round === 1 && r.time <= 60 ? 'yes' : 'no';
    default: return null;
  }
}

// ---------------------------------------------------------------- live "crowd" price
// Smooth value noise (polynomial interpolation of hashed knots, no trig), bounded ±1.
function knot(key, k) { return hash32(key + ':' + k) / 4294967296 * 2 - 1; }
function vnoise(key, x) {
  const k = Math.floor(x), f = x - k;
  const s = f * f * (3 - 2 * f);
  return knot(key, k) * (1 - s) + knot(key, k + 1) * s;
}
const NEG = { blue: 1, no: 1, under: 1 };
const POS = { red: 1, yes: 1, over: 1 };
export const CROWD_SWING = 0.04;      // legacy crowdPrice() (no outcomes passed): max drift around p
export const PREMIUM_CENTS = 3;       // marketPrices(): the crowd's premium over the fair book, 0..3 cents per market in total

// ONE noise term per market (audit H2): every outcome of a market moves off the same signal, so the book stays coherent.
function marketNoise(cycle, marketId, t) {
  const key = `${cycle}:${marketId}`;
  return vnoise(key, t / 9) * 0.7 + vnoise(key + '#2', t / 3.1) * 0.3;
}
// fixed per-outcome tilt weights in [-1, 1] that sum to 0 (multi-outcome markets): the sign of the one noise term picks
// which outcomes get the crowd premium, the weights how it is split
function tilts(cycle, marketId, ids) {
  const raw = ids.map(id => hash32(`${cycle}:${marketId}:${id}:tilt`) / 4294967296 * 2 - 1);
  const mean = raw.reduce((a, b) => a + b, 0) / raw.length;
  const c = raw.map(x => x - mean);
  const mx = Math.max(1e-9, ...c.map(Math.abs));
  return c.map(x => x / mx);
}
function volumeOf(p, cycle, marketId, outcomeId, t) {
  const base = 1500 + (hash32(`${cycle}:${marketId}:${outcomeId}:vol`) % 9000);
  const v = Math.round(base * (0.25 + p) * (1 + Math.max(0, t) / 90) + vnoise(`${cycle}:${marketId}:${outcomeId}v`, t / 5) * 120);
  return Math.max(50, v);
}

// a market's fixed fair book in whole cents: each outcome's fair value (p normalised over the market's outcomes, so a void
// result like a draw does not count) rounded by largest remainder, 2..98 each, summing to exactly 100
function baseCents(q) {
  const n = q.length;
  const c = q.map(x => Math.min(98, Math.max(2, Math.floor(x * 100))));
  let sum = c.reduce((a, b) => a + b, 0);
  const rem = i => q[i] * 100 - c[i];
  for (let g = 0; sum < 100 && g < 1000; g++) {
    let k = -1, best = -Infinity;
    for (let i = 0; i < n; i++) if (c[i] < 98 && rem(i) > best) { best = rem(i); k = i; }
    if (k < 0) break;
    c[k]++; sum++;
  }
  for (let g = 0; sum > 100 && g < 1000; g++) {
    let k = -1, best = Infinity;
    for (let i = 0; i < n; i++) if (c[i] > 2 && rem(i) < best) { best = rem(i); k = i; }
    if (k < 0) break;
    c[k]--; sum--;
  }
  return c;
}

/**
 * The live crowd prices of every outcome of a market at time t (seconds into the bout's cycle; negative = before it):
 * { [outcomeId]: { price, volume } }. market = { id, outcomes: [{ id, p }] } (a computeOdds() market).
 * Audit H2 guarantees, at every t:
 *  - every price is 0.02 .. 0.98, in whole cents;
 *  - the outcomes' prices sum to 1.00 .. 1.03 (no Dutch book: buying every outcome never returns more than it costs; a void
 *    result like a draw is refunded, so winner/method prices are normalised over the decisive outcomes and sum to >= 1);
 *  - no price ever drops below the market's fixed fair book (baseCents, sum exactly 1.00): the ONE noise term per market
 *    only adds a premium of 0..3 cents in total, so even buying each outcome at its cheapest moment costs >= 1.00.
 */
export function marketPrices(market, cycle, t) {
  const outs = market.outcomes || [];
  const n = outs.length;
  const out = {};
  if (!n) return out;
  const tot = outs.reduce((a, o) => a + Math.max(0, +o.p || 0), 0);
  const q = outs.map(o => (tot > 0 ? Math.max(0, +o.p || 0) / tot : 1 / n));
  const cents = baseCents(q);
  const nz = marketNoise(cycle, market.id, t);
  // which outcomes the crowd is leaning towards right now, and by how much
  let w;
  if (n === 2) w = NEG[outs[0].id] && POS[outs[1].id] ? [-1, 1] : [1, -1];      // the YES/red/over side leans with +nz
  else w = tilts(cycle, market.id, outs.map(o => o.id));
  const lean = w.map(x => Math.max(0, x * nz));
  const lsum = lean.reduce((a, b) => a + b, 0);
  const prem = Math.round(PREMIUM_CENTS * Math.abs(nz));
  if (prem > 0 && lsum > 0) {
    const share = lean.map(x => (prem * x) / lsum), add = share.map(Math.floor);
    let left = prem - add.reduce((a, b) => a + b, 0);
    const order = share.map((x, i) => [x - add[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (const [, i] of order) { if (left <= 0) break; add[i]++; left--; }
    for (let i = 0; i < n; i++) cents[i] = Math.min(98, cents[i] + add[i]);
  }
  for (let i = 0; i < n; i++) out[outs[i].id] = { price: cents[i] / 100, volume: volumeOf(+outs[i].p || 0, cycle, market.id, outs[i].id, t) };
  return out;
}

// A seeded, gently drifting price + a fake volume.
// Pass `outcomes` (the market's outcomes array, as in computeOdds) to get the normalised book price of marketPrices(): the
// site and the wallet do. Without it (old callers) a binary price mirrors p around its pair and a multi-outcome price is
// p moved by the market's noise term, NOT normalised (no sum guarantee).
export function crowdPrice(p, cycle, marketId, outcomeId, t, outcomes) {
  if (Array.isArray(outcomes) && outcomes.some(o => o.id === outcomeId)) return marketPrices({ id: marketId, outcomes }, cycle, t)[outcomeId];
  let nz = marketNoise(cycle, marketId, t);
  if (NEG[outcomeId]) nz = -nz;
  const price = clampP(Math.round((p + CROWD_SWING * nz) * 100) / 100);
  return { price, volume: volumeOf(p, cycle, marketId, outcomeId, t) };
}
