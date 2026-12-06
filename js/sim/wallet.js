// Play-points wallet (contract §7). localStorage key 'ais.wallet.v1'.
// Works in the browser; in Node (no localStorage) it falls back to memory.
import { settle, marketPrices } from './markets.js';
import { hash32, Rng } from './rng.js';
import { virtualSeconds, cycleStart, fightStartSec, lockLead } from './schedule.js';

const KEY = 'ais.wallet.v1';
const SCHED_V = 4; // bets placed under the v4 schedule (daily seasons, global cycles) carry sv: 4
const START = 10000;

function store() {
  try {
    // browser only: Node 26 exposes a warning-emitting localStorage stub, so require a window
    if (typeof window !== 'undefined' && window.localStorage) { window.localStorage.getItem(KEY); return window.localStorage; }
  } catch (e) { /* private mode / Node */ }
  return null;
}
let memory = null;

function fresh() { return { v: 1, balance: START, bets: [], nextId: 1, createdAt: Date.now() }; }

function load() {
  const ls = store();
  if (!ls) return memory || (memory = fresh());
  try {
    const raw = ls.getItem(KEY);
    if (!raw) return fresh();
    const s = JSON.parse(raw);
    if (!s || typeof s.balance !== 'number' || !Array.isArray(s.bets)) return fresh();
    return s;
  } catch (e) { return fresh(); }
}
function save(s) {
  const ls = store();
  if (!ls) { memory = s; return; }
  try { ls.setItem(KEY, JSON.stringify(s)); } catch (e) { memory = s; }
}

export function balance() { return load().balance; }

const r2 = x => Math.round(x * 100) / 100;   // PTS are kept to 2 decimals (share payouts are fractional)
export const PRICE_TOLERANCE = 0.005;        // a bet's price must be within this of the live crowd price
export const PRICE_STALE_SECS = 3;           // ...at some moment of the last few seconds (the UI refreshes prices every second)

/**
 * When can `cycle` be bet on? (schedule.js times, the UI's rule) Markets open once the previous bout is over, so never before
 * the previous bout's round-1 bell; they lock LOCK_LEAD (15 s; ?fast: the walkout) before this bout's round-1 bell.
 * clock = the schedule options the page runs on (api.js clockOpts(): { fast, cycle, offset, anchorMs } or {}).
 * -> { open, t (seconds into the bout's cycle, the crowd-price clock), openAt, lockAt (seconds since the epoch, virtual) }
 */
export function betWindow(cycle, nowMs = Date.now(), clock = {}) {
  const now = virtualSeconds(nowMs, clock);
  const lockAt = fightStartSec(cycle, clock) - lockLead(clock);
  const openAt = cycle > 0 ? fightStartSec(cycle - 1, clock) : -Infinity;
  return { open: now >= openAt && now < lockAt, now, t: now - cycleStart(cycle, clock), openAt, lockAt };
}

/**
 * buy YES shares of an outcome at `price` (0.02..0.98). shares = pts / price; a winning share pays 1 PTS.
 * ctx (required): { markets: computeOdds().markets of this bout, nowMs?: Date.now(), clock?: schedule options (clockOpts()) }.
 * Rejected: after the bout's lock or before its markets open; a market/outcome it does not have; a price more than
 * PRICE_TOLERANCE off the live crowd price (marketPrices) of the last PRICE_STALE_SECS. The sig market's line is recorded.
 */
export function buy(cycle, marketId, outcomeId, pts, price, ctx) {
  const s = load();
  pts = Math.floor(+pts);
  price = +price;
  cycle = Math.floor(+cycle);
  if (!Number.isFinite(cycle) || cycle < 0) return { ok: false, error: 'Unknown bout' };
  if (!(pts > 0)) return { ok: false, error: 'Enter a stake' };
  if (pts > s.balance) return { ok: false, error: 'Not enough PTS' };
  if (!(price >= 0.02 && price <= 0.98)) return { ok: false, error: 'Price must be 2c to 98c' };
  const markets = ctx && Array.isArray(ctx.markets) ? ctx.markets : null;
  if (!markets) return { ok: false, error: 'This market is not priced yet' };
  const m = markets.find(x => x.id === marketId);
  if (!m || !m.outcomes || !m.outcomes.some(o => o.id === outcomeId)) return { ok: false, error: 'Unknown market' };
  const w = betWindow(cycle, ctx.nowMs !== undefined ? ctx.nowMs : Date.now(), ctx.clock || {});
  if (w.now >= w.lockAt) return { ok: false, error: 'Predictions are locked for this bout' };
  if (w.now < w.openAt) return { ok: false, error: 'Predictions for this bout are not open yet' };
  let priceOk = false;
  for (let dt = 0; dt <= PRICE_STALE_SECS + 1e-9 && !priceOk; dt += 0.1) {
    const live = marketPrices(m, cycle, w.t - dt)[outcomeId].price;
    if (Math.abs(live - price) <= PRICE_TOLERANCE) priceOk = true;
  }
  if (!priceOk) return { ok: false, error: 'The price moved. Check the new price and try again' };
  const bet = {
    id: s.nextId++, cycle, marketId, outcomeId, pts, price: Math.round(price * 100) / 100,
    shares: r2(pts / price), status: 'open', payout: 0, placedAt: Date.now(), sv: SCHED_V,
  };
  if (m.line !== undefined) bet.line = m.line;
  s.balance = r2(s.balance - pts);
  s.bets.push(bet);
  if (s.bets.length > 400) s.bets = s.bets.filter(b => b.status === 'open').concat(s.bets.filter(b => b.status !== 'open').slice(-300));
  save(s);
  return { ok: true, bet, balance: s.balance };
}

// settle every open bet of a cycle. markets (optional) = the computeOdds().markets array,
// needed for lines (sig strikes); otherwise default lines are used.
// Season 1 ended and bout numbers restarted: refund any bet still open from before season 2 began.
export function refundSeason1(epochMs) {
  const s = load(); let n = 0;
  for (const b of s.bets) if (b.status === 'open' && (b.placedAt || 0) < epochMs) { b.status = 'refund'; b.payout = b.pts; s.balance = r2(s.balance + b.pts); n++; }
  if (n) save(s);
  return n;
}

// v4 cutover: bout numbering changed again. Refund every open bet placed before `ms` that was not placed under the v4
// schedule (v4 bets carry sv: 4, so a cutover time after the deploy never refunds them). Returns the number refunded.
export function refundBefore(ms) {
  const s = load(); let n = 0;
  for (const b of s.bets) if (b.status === 'open' && b.sv !== SCHED_V && (b.placedAt || 0) < ms) { b.status = 'refund'; b.payout = b.pts; s.balance = r2(s.balance + b.pts); b.settledAt = Date.now(); n++; }
  if (n) save(s);
  return n;
}

export function settleAll(cycle, fightData, markets) {
  const s = load();
  const byId = {};
  if (markets) for (const m of markets) byId[m.id] = m;
  const sum = { won: 0, lost: 0, refunded: 0, payout: 0, bets: [] };
  for (const b of s.bets) {
    if (b.cycle !== cycle || b.status !== 'open') continue;
    // the line the bet was placed against wins over today's market line (sig strikes)
    const mk = b.line !== undefined ? { id: b.marketId, line: b.line } : byId[b.marketId] || b.marketId;
    const win = settle(mk, fightData);
    if (win === null) { b.status = 'refund'; b.payout = b.pts; sum.refunded++; }
    else if (win === b.outcomeId) { b.status = 'won'; b.payout = r2(b.shares); sum.won++; }
    else { b.status = 'lost'; b.payout = 0; sum.lost++; }
    b.settledAt = Date.now();
    s.balance = r2(s.balance + b.payout);
    sum.payout = r2(sum.payout + b.payout);
    sum.bets.push(b);
  }
  if (sum.bets.length) save(s);
  sum.balance = s.balance;
  return sum;
}

// ---------------------------------------------------------------- other sports (Robo Arena)
// Namespaced bets: { sport, cycle: '<string key>' } (Robo: 'r<season>:<slot>'). The MMA paths above never touch them (MMA
// settles numeric cycles only; a string key never equals a bout number) and these never touch MMA bets. Same checks as
// buy(): stake, balance, price 2..98c, a known market + outcome, the bet window (ctx.window, from the sport's own schedule:
// { now, openAt, lockAt, t } in ms / seconds into the slot) and the live crowd price of the last PRICE_STALE_SECS.
export function buySport(sport, key, marketId, outcomeId, pts, price, ctx) {
  const s = load();
  pts = Math.floor(+pts); price = +price;
  if (typeof sport !== 'string' || !sport || sport === 'mma') return { ok: false, error: 'Unknown sport' };
  if (typeof key !== 'string' || !key) return { ok: false, error: 'Unknown match' };
  if (!(pts > 0)) return { ok: false, error: 'Enter a stake' };
  if (pts > s.balance) return { ok: false, error: 'Not enough PTS' };
  if (!(price >= 0.02 && price <= 0.98)) return { ok: false, error: 'Price must be 2c to 98c' };
  const markets = ctx && Array.isArray(ctx.markets) ? ctx.markets : null;
  if (!markets) return { ok: false, error: 'This market is not priced yet' };
  const m = markets.find(x => x.id === marketId);
  if (!m || !m.outcomes || !m.outcomes.some(o => o.id === outcomeId)) return { ok: false, error: 'Unknown market' };
  const w = ctx.window;
  if (!w || !Number.isFinite(w.now) || !Number.isFinite(w.lockAt) || !Number.isFinite(w.t)) return { ok: false, error: 'Predictions are locked for this match' };
  if (w.now >= w.lockAt) return { ok: false, error: 'Predictions are locked for this match' };
  if (w.now < w.openAt) return { ok: false, error: 'Predictions for this match are not open yet' };
  let priceOk = false;
  for (let dt = 0; dt <= PRICE_STALE_SECS + 1e-9 && !priceOk; dt += 0.1) {
    const live = marketPrices(m, key, w.t - dt)[outcomeId].price;
    if (Math.abs(live - price) <= PRICE_TOLERANCE) priceOk = true;
  }
  if (!priceOk) return { ok: false, error: 'The price moved. Check the new price and try again' };
  const bet = { id: s.nextId++, sport, cycle: key, marketId, outcomeId, pts, price: Math.round(price * 100) / 100,
    shares: r2(pts / price), status: 'open', payout: 0, placedAt: Date.now(), sv: SCHED_V };
  s.balance = r2(s.balance - pts);
  s.bets.push(bet);
  if (s.bets.length > 400) s.bets = s.bets.filter(b => b.status === 'open').concat(s.bets.filter(b => b.status !== 'open').slice(-300));
  save(s);
  return { ok: true, bet, balance: s.balance };
}
/** settle every open bet of one sport's match. winOf(marketId) -> winning outcome id, or null = void (refund). */
export function settleSport(sport, key, winOf) {
  const s = load();
  const sum = { won: 0, lost: 0, refunded: 0, payout: 0, bets: [] };
  for (const b of s.bets) {
    if (b.sport !== sport || b.cycle !== key || b.status !== 'open') continue;
    const win = winOf(b.marketId);
    if (win === null || win === undefined) { b.status = 'refund'; b.payout = b.pts; sum.refunded++; }
    else if (win === b.outcomeId) { b.status = 'won'; b.payout = r2(b.shares); sum.won++; }
    else { b.status = 'lost'; b.payout = 0; sum.lost++; }
    b.settledAt = Date.now();
    s.balance = r2(s.balance + b.payout);
    sum.payout = r2(sum.payout + b.payout);
    sum.bets.push(b);
  }
  if (sum.bets.length) save(s);
  sum.balance = s.balance;
  return sum;
}

// (old helper) buy() now records the sig market's line itself; a line that differs from the market's is refused
export function buyWithLine(cycle, marketId, outcomeId, pts, price, line, ctx) {
  const m = ctx && Array.isArray(ctx.markets) ? ctx.markets.find(x => x.id === marketId) : null;
  if (m && line !== undefined && m.line !== undefined && m.line !== line) return { ok: false, error: 'The line moved. Check the market and try again' };
  return buy(cycle, marketId, outcomeId, pts, price, ctx);
}

export function history() { return load().bets.slice().reverse(); }
export function openBets(cycle) { return load().bets.filter(b => b.status === 'open' && (cycle === undefined || b.cycle === cycle)); }
/** wipe the wallet (balance back to 10,000 PTS, history cleared) */
export function reset() { const s = fresh(); save(s); return s.balance; }
/** can the player top up? (balance under 1 PTS: nothing left to stake) */
export function canTopUp() { return load().balance < 1; }
/** top up a broke wallet back to 10,000 PTS, keeping the bet history (open bets still settle). Refused above 1 PTS. */
export function topUp() {
  const s = load();
  if (!(s.balance < 1)) return { ok: false, error: 'You still have PTS to play with', balance: s.balance };
  s.balance = r2(s.balance + START);
  s.topUps = (s.topUps || 0) + 1;
  save(s);
  return { ok: true, balance: s.balance, topUps: s.topUps };
}

// ---------------------------------------------------------------- leaderboard
const HANDLES = [
  'GroundNPoundGary', 'TapOrSnap', 'CalfKickCarl', 'SouthpawSally', 'OctagonOracle', 'RobotRumbleRita',
  'ParlayPenguin', 'SprawlBrawl99', 'NeonNunchuck', 'KneeOfJustice', 'ChinCheckChad', 'ServoSam',
  'JabbaTheHutt3', 'SplitDecisionSue', 'LowBlowLarry', 'TitaniumTina', 'BetOnBolts', 'GasTankGreg',
  'ArmbarAmy', 'FlyingKneeFrank', 'CornerCutter', 'MoneylineMo', 'HeadKickHank', 'RustBucketRon', 'BellToBellBea',
];

// deterministic DEMO BOTS (not real players: rows carry bot: true) whose balances evolve with the cycle, plus "YOU"
export function leaderboard(cycle = 0, n = 25) {
  const rows = [];
  for (let i = 0; i < Math.min(n, HANDLES.length); i++) {
    const h = HANDLES[i];
    const r = new Rng('punter:' + h);
    const skill = r.range(-2.5, 7);        // PTS per cycle trend
    const amp = r.range(800, 6000);         // swinginess
    const start = r.range(3000, 26000);
    const k = Math.floor(cycle / 12);
    const f = cycle / 12 - k;
    const a = hash32(h + ':' + k) / 4294967296 * 2 - 1, b = hash32(h + ':' + (k + 1)) / 4294967296 * 2 - 1;
    const wave = a + (b - a) * f * f * (3 - 2 * f);
    const bal = Math.max(150, Math.round(start + skill * (cycle % 8640) + amp * wave));
    rows.push({ handle: h, balance: bal, you: false, bot: true });   // a seeded demo bot, not a real player
  }
  rows.push({ handle: 'YOU', balance: balance(), you: true });
  rows.sort((x, y) => y.balance - x.balance);
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}
