// Robo channel data for the browser: the API (/api/robo/*) with local fallbacks (Season 1 needs no API at all), the
// season context, slot args, odds -> markets, and the in-browser worker sim of a slot (the live page and, when the API
// can't give a summary, settlement).
import { seasonContext, slotArgs, simOpts, dayPlan, IDS } from '../../robo/channel/plan.js';
import { buildMarkets } from '../../robo/channel/markets.js';
import { engineFor } from '../../robo/engine.js';
import { CHAMPIONSHIP_SLOT, parseKey, keyOf, fromG } from '../../robo/channel/schedule.js';
import { RDEV, rstate, revealAtOf } from './clock.js';

const API = '/api/robo';
let apiDown = RDEV.noapi;
/** GET an API path -> JSON, or null (no API here / failed). A pending (not finished) slot returns { pending: true }. */
export async function apiGet(path) {
  if (apiDown) return null;
  try {
    const r = await fetch(API + path);
    const ct = r.headers.get('content-type') || '';
    if (!ct.includes('json')) { apiDown = true; console.info('[robo] no channel API on this host; computing locally'); return null; }
    const j = await r.json();
    if (!r.ok) { console.warn('[robo] api', path, r.status, j?.error); return null; }
    return j;
  } catch (e) { console.warn('[robo] api', path, e?.message || e); return null; }
}
export const apiAvailable = () => !apiDown;

/* ---------------- season context ---------------- */
const ctxMemo = new Map();
export function getCtx(season) {
  if (!ctxMemo.has(season)) {
    const p = (async () => {
      const j = await apiGet(`/season?s=${season}&ctx=1`);
      if (j && j.builds) return { season, engine: j.engine, builds: j.builds, notes: j.notes || {}, changes: j.changes || {}, startRatings: j.startRatings };
      if (season <= 1) return seasonContext(1);
      throw new Error(`Season ${season} build data is unavailable`);
    })();
    p.catch(() => ctxMemo.delete(season));
    ctxMemo.set(season, p);
  }
  return ctxMemo.get(season);
}
/** season standings etc. (API), or null. upto: only slots <= upto */
const seasonMemo = new Map();
export function getSeason(season, upto = null, { fresh = false } = {}) {
  const k = season + ':' + (upto ?? 'all');
  if (fresh || !seasonMemo.has(k) || (upto == null && Date.now() - seasonMemo.get(k).at > 30000)) {
    const p = apiGet(`/season?s=${season}${upto != null ? '&upto=' + upto : ''}`);
    seasonMemo.set(k, { p, at: Date.now() });
    p.then(j => { if (!j) seasonMemo.delete(k); });
  }
  return seasonMemo.get(k).p;
}

/** the slot's sim args (championship: the top 4 after slot 286, from the API; null if unknown) */
export async function argsFor(season, slot) {
  const ctx = await getCtx(season);
  let top4 = null;
  if (slot === CHAMPIONSHIP_SLOT) {
    const j = await getSeason(season, CHAMPIONSHIP_SLOT - 1);
    top4 = j?.standings?.order?.slice(0, 4) || null;
  }
  return { ctx, args: slotArgs(ctx, slot, top4) };
}
/** the plan entry of a slot (no sims): { mode, robots, teams, arena, championship } */
export async function planOf(season, slot) { const ctx = await getCtx(season); return dayPlan(season, ctx.startRatings)[slot]; }

/** odds + market book of a slot. Ratings: the season's results up to two slots back (API), else the season-start ratings. */
export async function bookFor(ctx, args) {
  const eng = await engineFor(args.season, args.slot); // r1 before the cutover slot, r2 from it (js/robo/cutover.js)
  let ratings = ctx.startRatings;
  // (never wait long for it: after 2.5 s the market opens on the season-start ratings)
  if (args.slot >= 2) { const j = await Promise.race([getSeason(args.season, args.slot - 2), new Promise(r => setTimeout(() => r(null), 2500))]); if (j?.finalRatings) ratings = j.finalRatings; }
  const odds = eng.matchOdds({ mode: args.mode, robots: args.robots, teams: args.teams, arena: args.arena, ratings });
  return { odds, book: buildMarkets(args, odds), ratings };
}

/* ---------------- v2 show + career data (RSIM: docs/robo-api.md "v2") ---------------- */
const preMemo = new Map();
/** the slot's pre-match package { memory, pre } (crew plans, memory notes, h2h, rivalry, form), or null (pending / no API) */
export function previewOf(season, slot) {
  const k = season + ':' + slot;
  if (!preMemo.has(k)) {
    const p = apiGet(`/preview?s=${season}&slot=${slot}`).then(j => (j && !j.pending && j.pre ? j : null));
    p.then(v => { if (!v) setTimeout(() => preMemo.delete(k), 20000); });
    preMemo.set(k, p);
    while (preMemo.size > 6) preMemo.delete(preMemo.keys().next().value);
  }
  return preMemo.get(k);
}
const carMemo = new Map();
/** all-time careers (leaderboard, champions, rivalries, robots) or one robot's (with detail); null without the API */
export function careerOf(id = null) {
  const k = id || '*', m = carMemo.get(k);
  if (!m || Date.now() - m.at > 60000) {
    const p = apiGet(`/career${id ? '?id=' + encodeURIComponent(id) : ''}`);
    carMemo.set(k, { p, at: Date.now() });
    p.then(j => { if (!j) carMemo.delete(k); });
  }
  return carMemo.get(k).p;
}
/** post-match show data (pure, js/robo/show-data.js), or null if unavailable */
export async function postOf(md, pre, key) {
  try { const m = await import('../../robo/show-data.js'); return m.postMatch(md, pre || null, key || null); } catch (e) { console.warn('[robo] postMatch', e?.message || e); return null; }
}

/* ---------------- the worker sim ---------------- */
let worker = null, seq = 0;
const simMemo = new Map();
function runWorker(season, opts) {
  if (!worker) worker = new Worker(new URL('../../robo/channel/worker.js', import.meta.url), { type: 'module' });
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const on = (e) => { if (e.data?.id !== id) return; worker.removeEventListener('message', on); e.data.error ? reject(new Error(e.data.error)) : resolve(e.data); };
    worker.addEventListener('message', on);
    worker.postMessage({ id, season, opts });
  });
}
/** simulate a slot in the worker -> { md, summary, ms } (memoised per key for the session) */
export function simSlot(args) {
  if (!simMemo.has(args.key)) {
    const p = runWorker(args.season, simOpts(args)).then(r => ({ ...r, summary: { ...r.summary, key: args.key, season: args.season, slot: args.slot, championship: args.championship } }));
    p.catch(() => simMemo.delete(args.key));
    simMemo.set(args.key, p);
    while (simMemo.size > 3) simMemo.delete(simMemo.keys().next().value);
  }
  return simMemo.get(args.key);
}
/** expected sim time (s) for the progress bar */
export const simEstimate = (mode) => (mode === '1v1' ? 4 : mode === '2v2' ? 10 : 12);

/* ---------------- summaries ---------------- */
const sumMemo = new Map();
export function rememberSummary(key, s) { sumMemo.set(key, Promise.resolve(s)); }
/** the API's summary of a finished slot, or null (pending / no API) */
export async function apiSummary(key) {
  const p = parseKey(key); if (!p) return null;
  const j = await apiGet(`/match?s=${p.season}&slot=${p.slot}`);
  return j?.summary || null;
}
/** a finished slot's summary: memory, else the API, else a local worker sim (the same deterministic match) */
export function summaryOf(key, { local = true } = {}) {
  if (sumMemo.has(key)) return sumMemo.get(key);
  const p = (async () => {
    const pk = parseKey(key); if (!pk) return null;
    if (Date.now() < revealAtOf(pk.g)) return null; // not public yet
    const a = await apiSummary(key);
    if (a) return a;
    if (!local) return null;
    const { args } = await argsFor(pk.season, pk.slot);
    if (!args) return null;
    return (await simSlot(args)).summary;
  })();
  sumMemo.set(key, p);
  p.then(v => { if (!v) sumMemo.delete(key); }, () => sumMemo.delete(key));
  return p;
}

export { IDS, keyOf, fromG, rstate };
