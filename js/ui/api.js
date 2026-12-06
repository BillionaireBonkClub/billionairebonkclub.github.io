// Loads the real SIM / ARENA / ROBOT modules, falling back to js/ui/mocks.js per module
// (and per export) when one is missing or fails to import. Also owns the dev clock (?fast, ?cycle, ?offset).
import * as M from './mocks.js';
import { ensurePlans, fightCoach } from '../chain/plans.js';
import { coachOn } from '../sim/coach.js';
import { seasonOf } from '../sim/schedule.js';

export const api = { mocks: [], viewerIsMock: true, createRobot: null };

async function tryImport(path) {
  try { return await import(path); } catch (e) {
    if (!/Failed to fetch|Importing a module script failed|error loading dynamically/i.test(String(e?.message))) console.warn('[ai-sports] module failed to load, using mock:', path, e?.message);
    return null;
  }
}
function take(mod, name, label) {
  if (mod && typeof mod[name] !== 'undefined') return mod[name];
  api.mocks.push(label + '.' + name);
  return M[name];
}

export async function loadApi() {
  const [roster, engine, schedule, markets, wallet, fair, viewer, robot, career] = await Promise.all([
    tryImport('../sim/roster.js'), tryImport('../sim/engine.js'), tryImport('../sim/schedule.js'), tryImport('../sim/markets.js'),
    tryImport('../sim/wallet.js'), tryImport('../sim/fair.js'), tryImport('../render/viewer.js'), tryImport('../render/robot.js'),
    DEV.nocareer ? null : tryImport('../sim/career.js'),
  ]);
  api.ROSTER = take(roster, 'ROSTER', 'roster');
  if (!Array.isArray(api.ROSTER) || api.ROSTER.length < 2) { api.ROSTER = M.ROSTER; api.mocks.push('roster.ROSTER(empty)'); }
  M.setMockRoster(api.ROSTER);
  api.getFighter = roster?.getFighter || ((id) => api.ROSTER.find(f => f.id === id));
  api.simulateFight = DEV.mocksim ? M.simulateFight : take(engine, 'simulateFight', 'engine');
  api.getStateRaw = take(schedule, 'getState', 'schedule');
  api.matchup = take(schedule, 'matchup', 'schedule');
  api.upcoming = schedule?.upcoming || ((c, n) => Array.from({ length: n }, (_, i) => ({ cycle: c + i, ...api.matchup(c + i) })));
  api.EPOCH = schedule?.EPOCH ?? M.EPOCH;
  api.CYCLE = schedule?.CYCLE ?? M.CYCLE;
  // round length (owner change in round 4: 90 s rounds) and the break between rounds, from the SIM schedule
  api.ROUND_SECS = schedule?.ROUND_SECS ?? 60;
  api.BREAK_SECS = schedule?.BREAK_SECS ?? 20;
  // v3 (season 2): variable-length cycles (3 rounds, 5 for the title fight in slot 0 of every card)
  api.cycleStartSec = schedule?.cycleStart || ((c) => c * (api.CYCLE || 300));
  api.roundsFor = schedule?.roundsFor || ((c) => (((c % 7) + 7) % 7 === 0 ? 5 : 3));
  api.SEASON = schedule?.SEASON ?? 2;
  // v4 (the Division): feature-detected schedule extras (seasons of 24 h, cards of 12, the finale)
  api.schedule = schedule || null;
  api.virtualSeconds = schedule?.virtualSeconds || null;
  api.computeOdds = DEV.mocksim ? M.computeOdds : take(markets, 'computeOdds', 'markets');
  api.settle = take(markets, 'settle', 'markets');
  api.crowdPrice = take(markets, 'crowdPrice', 'markets');
  for (const k of ['buy', 'settleAll', 'history', 'balance']) api[k] = take(wallet, k, 'wallet');
  api.buyWithLine = wallet?.buyWithLine || null;
  api.topUp = wallet?.topUp || null;          // balance < 1 PTS -> back to 10,000 (history kept)
  api.canTopUp = wallet?.canTopUp || (() => walletBalance() < 1);
  // bout numbers restarted for season 2: refund any bet left open from season 1
  // v4: bout numbers changed again at the cutover (CONTRACT-V4 §5): refund every open bet placed before it
  api.CUTOVER_MS = schedule?.CUTOVER_MS ?? null;
  try { if (wallet?.refundBefore && api.CUTOVER_MS && api.CUTOVER_MS <= Date.now()) wallet.refundBefore(api.CUTOVER_MS); } catch (e) { console.warn('[wallet] cutover refund failed', e); }
  api.leaderboard = wallet?.leaderboard || wallet?.getLeaderboard || null;
  if (!api.leaderboard) { api.leaderboard = M.leaderboard; api.mocks.push('wallet.leaderboard'); }
  api.walletIsMock = !wallet;
  api.sha256Hex = take(fair, 'sha256Hex', 'fair');
  api.fightSeed = take(fair, 'fightSeed', 'fair');
  api.seedHash = take(fair, 'seedHash', 'fair');
  api.createViewer = DEV.mockviewer ? M.createViewer : take(viewer, 'createViewer', 'viewer');
  api.viewerIsMock = DEV.mockviewer || !viewer?.createViewer;
  api.createRobot = robot?.createRobot || null;
  // v2: the persistent career (brains, dynamic records/rankings/champion). Missing → behave as v1.
  api.loadCareer = career?.loadCareer || null;
  if (!api.loadCareer && DEV.mockcareer) {
    const MC = await import('./mock-career.js');
    api.loadCareer = MC.createMockCareerLoader(api);
    api.mocks.push('career(mock)');
  }
  api.hasCareer = !!api.loadCareer;
  careerSync.state = api.hasCareer ? 'idle' : 'off';
  if (api.mocks.length) console.info('[ai-sports] using mocks for:', api.mocks.join(', '));
  return api;
}

/* ------------------------------ clock ------------------------------ */
// dev / test params (?fast ?cycle ?offset ?mock* ?nocareer) are honoured ONLY on localhost / 127.0.0.1 (audit)
export const DEV_HOST = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
const qsAll = new URLSearchParams(location.search);
const DEV_KEYS = ['fast', 'cycle', 'offset', 'mockviewer', 'mockcareer', 'nocareer', 'mocksim', 'host', 'rpc', 'publisher', 'coach'];
const qs = new URLSearchParams([...qsAll].filter(([k]) => DEV_HOST || !DEV_KEYS.includes(k)));
export const DEV = {
  fast: qs.get('fast') === '1',
  cycle: qs.has('cycle') ? parseInt(qs.get('cycle'), 10) : null,
  offset: qs.has('offset') ? parseFloat(qs.get('offset')) : null,
  nointro: qs.get('nointro') === '1',
  mute: qs.get('mute') === '1',
  mockviewer: qs.get('mockviewer') === '1',
  mockcareer: qs.get('mockcareer') === '1',
  nocareer: qs.get('nocareer') === '1',
  mocksim: qs.get('mocksim') === '1',
  hd: qs.get('hd') === '1', // expose the HD voices (Kokoro) toggle
};
const loadedAt = Date.now();
const PRE = (fast) => ({ preview: fast ? 15 : 90, walkout: fast ? 10 : 60 });
/** length of a fixed phase ('preview' | 'walkout' | 'round' | 'break' | 'post'), honouring ?fast */
export const phaseLen = (p) => ({ ...PRE(DEV.fast), round: roundSecs(), break: breakSecs(), post: 30, r1: roundSecs() })[p];
/** seconds per round: the fight's own (FightData.roundSecs), else the schedule's ROUND_SECS */
export const roundSecs = (fight) => fight?.roundSecs || api.ROUND_SECS || 60;
/** seconds of the break between rounds */
export const breakSecs = () => api.BREAK_SECS ?? 20;
/** predictions lock this many seconds before the round-1 bell (?fast: at the start of the walkout) */
export const lockLead = () => (DEV.fast ? PRE(true).walkout : 15);
const usingDevClock = () => DEV.fast || DEV.cycle != null || DEV.offset != null;
/** the schedule options for the dev clock (passed to the SIM schedule, so the site and schedule.js always agree) */
export const clockOpts = () => (usingDevClock() ? { fast: DEV.fast, cycle: DEV.cycle, offset: DEV.offset, anchorMs: loadedAt } : {});

/** Schedule state (season 2, variable-length cycles): see js/sim/schedule.js getState. The dev params
 *  (?fast, ?cycle, ?offset) are handled by the SIM schedule itself via clockOpts(). */
export function getState(nowMs = Date.now()) {
  const s = api.getStateRaw(nowMs, clockOpts());
  if (s.fightStart == null) s.fightStart = phaseLen('preview') + phaseLen('walkout');
  if (s.rounds == null) s.rounds = api.roundsFor(s.cycle);
  return s;
}
/** "now" on the schedule's (possibly virtual, ?cycle/?offset) clock, in ms since 1970 */
export function virtualNowMs(nowMs = Date.now()) {
  try { if (api.virtualSeconds) return api.EPOCH + api.virtualSeconds(nowMs, clockOpts()) * 1000; } catch {}
  return nowMs;
}
/** seconds from the epoch to the start of `cycle` (closed form), on the current clock options */
const cycStart = (c) => api.cycleStartSec(c, clockOpts());
/** Wall-clock ms at which a cycle's fight (round 1) starts. */
export function fightStartMs(cycle, now = Date.now()) {
  const s = getState(now);
  // v4: cycles differ in shape (the finale opens with its finale_show), so use the schedule's own bell time
  const bell = api.schedule?.fightStartSec ? api.schedule.fightStartSec(cycle, clockOpts()) : cycStart(cycle) + s.fightStart;
  return now + (bell - (cycStart(s.cycle) + s.cycleT)) * 1000;
}
export function cycleStartMs(cycle, now = Date.now()) {
  const s = getState(now);
  return now + (cycStart(cycle) - (cycStart(s.cycle) + s.cycleT)) * 1000;
}
/** programme time (seconds after the round-1 bell, breaks included) of fight-clock time t */
export function progOf(t, breakLen = breakSecs(), rs = roundSecs()) { return t + Math.max(0, Math.ceil(t / rs - 1e-9) - 1) * breakLen; }

/* ------------------------------ career (v2) ------------------------------ */
/** Sync status for the "Syncing fight history…" indicator. state: off | idle | syncing | ready | error */
export const careerSync = { state: 'off', done: 0, total: 0, frac: 0, subs: new Set(), cycle: null };
function emitSync() { careerSync.subs.forEach(f => { try { f(careerSync); } catch (e) { console.warn(e); } }); }
export function onCareerSync(f) { careerSync.subs.add(f); f(careerSync); return () => careerSync.subs.delete(f); }
function normProgress(a, b) {
  if (a && typeof a === 'object') {
    const done = a.done ?? a.n ?? a.fights ?? a.simulated ?? a.i ?? 0, total = a.total ?? a.of ?? a.count ?? 0;
    return { done, total, frac: a.frac ?? a.p ?? (total ? done / total : 0) };
  }
  if (typeof a === 'number' && typeof b === 'number') return { done: a, total: b, frac: b ? a / b : 0 };
  if (typeof a === 'number' && a <= 1) return { done: 0, total: 0, frac: a };
  return { done: +a || 0, total: 0, frac: 0 };
}
const careerCache = new Map();
/** The Career at `cycle` (brains for that cycle's fight; depends only on cycles < cycle). null without career.js. */
export function careerAt(cycle) {
  if (!api.hasCareer || cycle == null) return Promise.resolve(null);
  if (careerCache.has(cycle)) return careerCache.get(cycle);
  const first = careerSync.state !== 'ready';
  if (first) { careerSync.state = 'syncing'; careerSync.cycle = cycle; emitSync(); }
  const t0 = performance.now();
  const p = (async () => {
    try {
      // CONTRACT-V6: Season-4+ fights need both coach plans (host index, else chain); ensurePlans registers them
      const c = await api.loadCareer(cycle, { ensurePlans, onProgress: (a, b) => { if (careerSync.state !== 'syncing') return; Object.assign(careerSync, normProgress(a, b)); emitSync(); } });
      if (!c) throw new Error('loadCareer returned nothing');
      if (!api.career || (c.cycle ?? cycle) >= (api.career.cycle ?? -1)) api.career = c;
      if (careerSync.state !== 'ready') { careerSync.state = 'ready'; careerSync.ms = performance.now() - t0; careerSync.fights = careerSync.total || careerSync.done || (c.history?.length ?? 0); emitSync(); }
      return c;
    } catch (e) {
      console.error('[career] loadCareer failed; falling back to v1 behaviour', e);
      careerCache.delete(cycle);
      if (careerSync.state === 'syncing') { careerSync.state = 'error'; emitSync(); }
      return null;
    }
  })();
  careerCache.set(cycle, p);
  while (careerCache.size > 4) careerCache.delete(careerCache.keys().next().value);
  return p;
}
/** The latest career we know (for pages), loading the current cycle's if needed. */
export async function careerNow() { if (!api.hasCareer) return null; return (await careerAt(Math.max(0, getState().cycle))) || api.career || null; }
const tryc = (f, d = null) => { try { const v = f(); return v ?? d; } catch (e) { return d; } };
/** Fighter for DISPLAY: base profile + the career's current attributes, record, rank, champion and brain. */
export function fighterView(id, car = api.career) {
  const base = api.getFighter(id); if (!base || !car) return base;
  const prof = tryc(() => car.profileAt?.(id)) || base;
  const rec = car.records?.[id];
  const rk = Array.isArray(car.rankings) ? car.rankings.indexOf(id) : -1;
  const champId = car.champion?.id ?? car.champion;
  return {
    ...base, attrs: prof.attrs || base.attrs, baseAttrs: base.attrs,
    record: rec ? { ...base.record, ...rec } : base.record,
    rank: rk >= 0 ? rk : base.rank, champion: champId != null ? champId === id : base.champion,
    brain: car.brains?.[id] || null,
  };
}
export function rankedFighters(car = api.career) {
  if (car && Array.isArray(car.rankings) && car.rankings.length) {
    const ids = [...car.rankings, ...api.ROSTER.map(f => f.id).filter(id => !car.rankings.includes(id))];
    return ids.map(id => fighterView(id, car)).filter(Boolean);
  }
  return [...api.ROSTER].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
}
export function matchupFor(cycle, car) { return car ? api.matchup(cycle, car) : api.matchup(cycle); }
export function upcomingFor(cycle, n, car = api.career) {
  try { return (car ? api.upcoming(cycle, n, clockOpts(), car) : api.upcoming(cycle, n, clockOpts())) || []; } catch (e) { console.warn('[upcoming]', e); return []; }
}
/** Normalise a fight summary (career.history / brain.history) to { cycle, red, blue, winner, method, round, time, detail, title, keyMoments }. */
export function normSummary(s, selfId = null) {
  if (!s) return null;
  let red = s.red?.id ?? s.red ?? s.redId, blue = s.blue?.id ?? s.blue ?? s.blueId, winner = s.winner;
  if ((red == null || blue == null) && s.oppId) {
    const me = s.id ?? selfId, corner = s.corner === 'blue' || s.corner === 1 ? 1 : 0;
    red = corner ? s.oppId : me; blue = corner ? me : s.oppId;
    if (winner === undefined) winner = s.result === 'D' ? null : s.result === 'W' ? corner : 1 - corner;
  }
  if (winner === undefined && s.result && typeof s.result === 'object') winner = s.result.winner;
  const R = typeof s.result === 'object' && s.result ? s.result : s;
  const title = !!(s.title ?? s.mu?.title);
  return { cycle: s.cycle, red, blue, winner: winner ?? null, method: R.method, round: R.round, time: R.time, detail: R.detail, title, rounds: s.rounds ?? R.rounds ?? (s.season === 1 ? 2 : title ? 5 : 3), season: s.season ?? 2, keyMoments: s.keyMoments || [], raw: s };
}
/** A fighter's own view of a summary: { res: 'W'|'L'|'D', oppId, corner, ... } */
export function mySummary(s, id) {
  const n = normSummary(s, id); if (!n) return null;
  const corner = n.red === id ? 0 : 1;
  const res = s.result === 'W' || s.result === 'L' || s.result === 'D' ? s.result : n.winner == null ? 'D' : n.winner === corner ? 'W' : 'L';
  return { ...n, res, corner, oppId: s.oppId ?? (corner ? n.red : n.blue) };
}

/* ------------------------------ shared fight cache ------------------------------ */
const fightCache = new Map();
export async function getFight(cycle) {
  if (fightCache.has(cycle)) return fightCache.get(cycle);
  const p = (async () => {
    const car = await careerAt(cycle);
    // audit: never fall back to the static card when the career exists but did not load. Reject: getFight's cache drops a
    // rejected promise, the live page keeps showing LOADING FIGHT and retries (loadCycle's catch), no markets open, nothing settles.
    if (api.hasCareer && !car) throw Object.assign(new Error(`career for bout ${cycle} not loaded yet`), { careerMissing: true });
    const mu = matchupFor(cycle, car);
    let red = api.getFighter(mu.red), blue = api.getFighter(mu.blue), simRed = red, simBlue = blue, brains;
    if (car) {
      simRed = tryc(() => car.profileAt(mu.red)) || red; simBlue = tryc(() => car.profileAt(mu.blue)) || blue;
      brains = [car.brains?.[mu.red], car.brains?.[mu.blue]];
      red = fighterView(mu.red, car); blue = fighterView(mu.blue, car);
    }
    const seed = await api.fightSeed(cycle);
    const hash = await api.seedHash(seed);
    // v3: 5 rounds for the title fight (slot 0 = cycle % 7 === 0), else 3: identical to career.js roundsFor,
    // so the broadcast, the verify page and the career's record of this bout are the same fight
    const rounds = mu.rounds || (mu.title ? 5 : 3);
    const season = seasonOf(cycle);
    // the season is always passed explicitly (engine routing never depends on the seed -> cycle lookup)
    const args = { red: simRed, blue: simBlue, seed, rounds, roundSecs: roundSecs(), season };
    if (brains && brains[0] && brains[1]) args.brains = brains;
    // CONTRACT-V6: from Season 4 a fight is simulated ONLY with the published coach plans (never a different fight):
    // no career or no plans -> reject (the live page keeps showing LOADING FIGHT and retries)
    let coach = null;
    if (coachOn(season) && api.hasCareer && !DEV.mocksim) {
      const ok = await ensurePlans(season, cycle + 1);
      const plans = ok && car ? tryc(() => car.fightArgs(cycle).plans) : null;
      if (!plans) throw Object.assign(new Error(`coach plans for S${season} cycle ${cycle} not available`), { plansMissing: true });
      args.plans = plans;
      coach = await fightCoach(season, cycle).catch(() => null);
    }
    const fight = api.simulateFight(args);
    return { cycle, mu, red, blue, seed, hash, fight, car, simArgs: args, rounds, coach };
  })();
  fightCache.set(cycle, p);
  p.catch(() => fightCache.delete(cycle));
  if (fightCache.size > 60) fightCache.delete(fightCache.keys().next().value);
  return p;
}
/** computeOdds with the career inputs when we have them (extra args are ignored by a v1 markets.js). */
// Odds run in a module worker (off the main thread) and are cached per bout for the session.
let oddsWorker = null, oddsSeq = 0;
const oddsMem = new Map();
function workerOdds(red, blue, cycle, n, onProgress, opts) {
  if (!oddsWorker) oddsWorker = new Worker(new URL('../sim/odds-worker.js', import.meta.url), { type: 'module' });
  const id = ++oddsSeq;
  return new Promise((resolve, reject) => {
    const onMsg = (e) => {
      const m = e.data; if (m.id !== id) return;
      if (m.progress != null) { onProgress && onProgress(m.progress); return; }
      oddsWorker.removeEventListener('message', onMsg);
      m.error ? reject(new Error(m.error)) : resolve(m.result);
    };
    oddsWorker.addEventListener('message', onMsg);
    oddsWorker.postMessage({ id, red, blue, cycle, n, opts });
  });
}
export function oddsFor(d, onProgress) {
  const a = d.simArgs || { red: d.red, blue: d.blue };
  const opts = { rounds: a.rounds || 3, roundSecs: a.roundSecs || roundSecs(), season: a.season ?? seasonOf(d.cycle) }; if (a.brains) opts.brains = a.brains; if (a.plans) opts.plans = a.plans;
  const key = 'ais.odds.s4.' + d.cycle + '.' + opts.rounds + '.' + opts.roundSecs + '.' + (d.seed || '').slice(0, 8);
  if (oddsMem.has(key)) return oddsMem.get(key);
  try { const c = sessionStorage.getItem(key); if (c) { onProgress && onProgress(1); return Promise.resolve(JSON.parse(c)); } } catch {}
  const run = DEV.mocksim ? api.computeOdds(a.red, a.blue, d.cycle, 300, onProgress, opts)
    : workerOdds(a.red, a.blue, d.cycle, 300, onProgress, opts)
        .catch(err => { console.warn('[odds] worker failed, using main thread', err); return api.computeOdds(a.red, a.blue, d.cycle, 300, onProgress, opts); });
  const p = run.then(r => { try { sessionStorage.setItem(key, JSON.stringify(r)); } catch {} return r; });
  oddsMem.set(key, p); p.catch(() => oddsMem.delete(key));
  return p;
}

/* bet labels (so My Bets can show names regardless of wallet implementation) */
const LK = 'ais.betlabels.v1';
export function saveBetLabel(cycle, marketId, outcomeId, info) {
  let m = {}; try { m = JSON.parse(localStorage.getItem(LK)) || {}; } catch {}
  m[cycle + ':' + marketId + ':' + outcomeId] = info;
  const keys = Object.keys(m); if (keys.length > 400) delete m[keys[0]];
  localStorage.setItem(LK, JSON.stringify(m));
}
export function betLabel(cycle, marketId, outcomeId) {
  try { return (JSON.parse(localStorage.getItem(LK)) || {})[cycle + ':' + marketId + ':' + outcomeId] || null; } catch { return null; }
}
/** Normalise a wallet history entry (whatever shape the SIM wallet uses). */
export function normBet(b) {
  const pts = b.pts ?? b.stake ?? b.amount ?? 0, price = b.price ?? 0.5;
  let status = b.status ?? (b.settled ? (b.refund ? 'refund' : b.won ? 'won' : 'lost') : 'open');
  if (status === 'win') status = 'won'; if (status === 'loss' || status === 'lose') status = 'lost'; if (status === 'refunded') status = 'refund';
  return { ...b, cycle: b.cycle, marketId: b.marketId ?? b.market, outcomeId: b.outcomeId ?? b.outcome, pts, price, shares: b.shares ?? pts / price, status, payout: b.payout ?? (status === 'won' ? (b.shares ?? pts / price) : status === 'refund' ? pts : 0), at: b.at ?? b.placedAt ?? b.time ?? b.ts ?? 0 };
}
export function walletHistory() { try { return (api.history() || []).map(normBet); } catch (e) { console.warn(e); return []; } }
export function walletBalance() { try { const b = api.balance(); return typeof b === 'number' ? b : (b?.balance ?? 0); } catch { return 0; } }
/** crowdPrice → {price, volume} whatever it returns. */
export function livePrice(p, cycle, mid, oid, t, outcomes) {
  try {
    const r = api.crowdPrice(p, cycle, mid, oid, t, outcomes);   // outcomes: the normalised book price (audit H2)
    if (typeof r === 'number') return { price: r, volume: 0 };
    return { price: r?.price ?? r?.p ?? p, volume: r?.volume ?? r?.vol ?? 0 };
  } catch { return { price: p, volume: 0 }; }
}

/** Has this cycle's fight finished (result public) at schedule state `s`? */
export function fightOver(cycle, fight, s = getState()) {
  if (s.cycle !== cycle) return s.cycle > cycle;
  if (s.phase === 'preview' || s.phase === 'walkout' || s.phase === 'finale_show') return false;
  const R = fight.result, dec = ['DEC', 'SPLIT', 'DRAW'].includes(R.method);
  const rs = roundSecs(fight);
  const fin = dec ? progOf((fight.rounds || s.rounds) * rs, breakSecs(), rs) : progOf(fight.duration, breakSecs(), rs);
  return s.cycleT - s.fightStart >= fin;
}
