// ROBO ARENA channel: server side of the API functions (api/robo/*.mjs). Node only.
// Summaries of finished slots are persisted in Vercel Blob (public store, key robo/<engine>/s<season>/<slot>.json) so a
// redeploy never forces re-sims; without BLOB_READ_WRITE_TOKEN (or if Blob fails) it computes and relies on the CDN cache.
// v2: the engine is chosen per SLOT (js/robo/cutover.js); r2 slots take a driver-memory input folded from every finished
// slot up to k-2 (slotMemory), and careers fold all seasons (careerData). Completed seasons' folds are cached in Blob.
import { getState, slotFinished, gOf, fromG, SLOTS_PER_DAY, CHAMPIONSHIP_SLOT, FIRST_SLOT, keyOf, revealAtOf, seasonStartMs, lastFinishedG } from './schedule.js';
import { dayPlan, seasonContext, slotArgs, simOpts, IDS } from './plan.js';
import { engineFor, engineVersionFor, engineByVersion } from '../engine.js';
import { emptyCareer, foldCareer, addSeasonCtx, careerView, CAREER_VERSION } from '../career.js';
import { preMatch } from '../show-data.js';
import { getRobot } from '../roster.js';

/* ------------------------------------------------------------ clock */
// ROBO_NOW_OFFSET_MS: local test harness only (shifts "now"); never set it in production
export const now = () => Date.now() + (+process.env.ROBO_NOW_OFFSET_MS || 0);

/* ------------------------------------------------------------ Blob (REST, no npm dependency) */
const BLOB_API = 'https://vercel.com/api/blob';
let blobWarned = false;
function blobToken() { return process.env.BLOB_READ_WRITE_TOKEN || ''; }
export function blobEnabled() { return /^vercel_blob_rw_[^_]+_/.test(blobToken()); }
function blobWarn(msg) { if (!blobWarned) { blobWarned = true; console.warn('[robo-api] Blob unavailable, compute + CDN only:', msg); } }
const storeId = () => blobToken().split('_')[3];
export async function blobGet(path) {
  if (!blobEnabled()) { blobWarn('no BLOB_READ_WRITE_TOKEN'); return null; }
  try {
    const r = await fetch(`https://${storeId()}.public.blob.vercel-storage.com/${path}`, { cache: 'no-store' });
    if (r.status === 404 || r.status === 403) return null;
    if (!r.ok) { blobWarn('GET ' + r.status); return null; }
    return await r.json();
  } catch (e) { blobWarn('GET ' + (e?.message || e)); return null; }
}
export async function blobPut(path, obj) {
  if (!blobEnabled()) return false;
  try {
    const r = await fetch(`${BLOB_API}/?pathname=${encodeURIComponent(path)}`, {
      method: 'PUT', body: JSON.stringify(obj),
      headers: {
        authorization: 'Bearer ' + blobToken(), 'x-api-version': '13', 'x-vercel-blob-store-id': storeId(),
        'x-vercel-blob-access': 'public', 'x-add-random-suffix': '0', 'x-allow-overwrite': '1',
        'x-content-type': 'application/json', 'x-cache-control-max-age': '31536000',
      },
    });
    if (!r.ok) { blobWarn('PUT ' + r.status + ' ' + (await r.text()).slice(0, 160)); return false; }
    return true;
  } catch (e) { blobWarn('PUT ' + (e?.message || e)); return false; }
}
// ROBO_BLOB_PREFIX: the local harness writes under robo-dev/ so test runs never pollute the production keys
const prefix = () => process.env.ROBO_BLOB_PREFIX || 'robo/ch1';
const summaryPath = (engine, season, slot) => `${prefix()}/${engine}/s${season}/${slot}.json`;

/* ------------------------------------------------------------ HTTP helpers */
export function baseUrl(req) {
  if (process.env.ROBO_API_BASE) return process.env.ROBO_API_BASE;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || (/^(localhost|127\.0\.0\.1)/.test(host || '') ? 'http' : 'https');
  return `${proto}://${host}`;
}
export async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw Object.assign(new Error(`${url} -> ${r.status}`), { status: r.status });
  return r.json();
}
/** caching: 'immutable' (finished forever), a number of seconds (s-maxage, running), or 'none' */
export function send(res, status, body, cache = 'none') {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  let cc, cdn = null;
  if (cache === 'immutable') { cc = 'public, max-age=300, s-maxage=31536000, immutable'; cdn = 'max-age=31536000'; }
  else if (typeof cache === 'number') { cc = `public, max-age=${Math.min(cache, 30)}, s-maxage=${cache}, stale-while-revalidate=${cache}`; cdn = `max-age=${cache}`; }
  else cc = 'no-store';
  res.setHeader('Cache-Control', cc);
  if (cdn) { res.setHeader('CDN-Cache-Control', cdn); res.setHeader('Vercel-CDN-Cache-Control', cdn); }
  res.end(JSON.stringify(body));
}
export const qp = (req) => new URL(req.url, 'http://x').searchParams;
const intParam = (v) => (v != null && /^\d+$/.test(v) ? +v : null);
export function parseSeasonSlot(req) {
  const q = qp(req);
  let season = intParam(q.get('s')), slot = intParam(q.get('slot'));
  const k = q.get('key'); if (k) { const m = /^r(\d+):(\d+)$/.exec(k); if (m) { season = +m[1]; slot = +m[2]; } }
  return { season, slot, q };
}

/* ------------------------------------------------------------ season context (memoised per warm instance) */
const ctxMemo = new Map();
export function seasonCtx(season, base) {
  if (!ctxMemo.has(season)) {
    const p = seasonContext(season, async (n) => getJSON(`${base}/api/robo/season?s=${n}`)).catch((e) => { ctxMemo.delete(season); throw e; });
    ctxMemo.set(season, p);
  }
  return ctxMemo.get(season);
}

/* ------------------------------------------------------------ one slot */
/** the summary of a finished slot: Blob, else simulate (+ store). Throws { status } on bad input / not finished. */
export async function slotSummary(season, slot, base) {
  if (!(season >= 1) || !(slot >= 0 && slot < SLOTS_PER_DAY)) throw Object.assign(new Error('bad slot'), { status: 400 });
  const g = gOf(season, slot);
  if (g < FIRST_SLOT) throw Object.assign(new Error('this slot never ran (before the channel started)'), { status: 404 });
  if (!slotFinished(g, now())) throw Object.assign(new Error('not finished'), { status: 409, availableAt: revealAtOf(g, now()) });
  const engine = engineVersionFor(season, slot);
  const path = summaryPath(engine, season, slot);
  const hit = await blobGet(path);
  if (hit) return { summary: hit, source: 'blob' };
  const ctx = await seasonCtx(season, base);
  let top4 = null;
  if (slot === CHAMPIONSHIP_SLOT) top4 = (await getJSON(`${base}/api/robo/season?s=${season}&upto=${CHAMPIONSHIP_SLOT - 1}`)).standings.order.slice(0, 4);
  const args = slotArgs(ctx, slot, top4);
  const eng = await engineFor(season, slot);
  if (eng.needsMemory) args.memory = (await slotMemory(args, base)).memory;
  const t0 = Date.now();
  const md = await eng.simulateMatch(simOpts(args));
  const s = eng.summarize(md);
  const summary = { ...s, key: keyOf(season, slot), season, slot, championship: args.championship, engine: s.engine || engine, simMs: Date.now() - t0 };
  const stored = await blobPut(path, summary);
  return { summary, source: stored ? 'sim+blob' : 'sim' };
}

/* ------------------------------------------------------------ one season */
const compact = (s) => ({ slot: s.slot, key: s.key, mode: s.mode, robots: s.robots, teams: s.teams, arena: s.arena, championship: !!s.championship,
  winners: s.result.winners, winnerTeam: s.result.winnerTeam, method: s.result.method, time: s.result.time, severs: s.severs,
  firstEliminated: s.firstEliminated?.robot || null, hash: s.hash });

/** run tasks with a concurrency limit */
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

/**
 * Season data: context (builds, notes, start ratings), the finished slots' summaries folded into standings + ratings.
 * opts.upto: only slots <= upto (immutable once they are all finished). opts.ctxOnly: just the context.
 * Missing summaries are fetched from Blob in parallel, then the rest fan out to /api/robo/match (each its own invocation).
 */
export async function seasonData(season, base, { upto = null, ctxOnly = false } = {}) {
  if (!(season >= 1)) throw Object.assign(new Error('bad season'), { status: 400 });
  const st = getState(now());
  if (season > Math.max(1, st.season) + 1) throw Object.assign(new Error('season not started'), { status: 404 });
  const ctx = await seasonCtx(season, base);
  const eng = await engineFor(season);
  const head = { v: 1, season, engine: ctx.engine, startsAt: seasonStartMs(season), builds: ctx.builds, notes: ctx.notes, changes: ctx.changes, startRatings: ctx.startRatings };
  if (ctxOnly) return { body: head, final: season < st.season };
  const last = upto != null ? Math.min(upto, SLOTS_PER_DAY - 1) : SLOTS_PER_DAY - 1;
  const slots = [];
  for (let k = 0; k <= last; k++) { const g = gOf(season, k); if (g >= FIRST_SLOT && slotFinished(g, now())) slots.push(k); }
  const { list, fromBlob, computed, failed } = await seasonSummaries(season, base, slots);
  const standings = eng.foldStandings(list);
  const finalRatings = eng.ratingsFrom(list, ctx.startRatings);
  const expected = [];
  for (let k = 0; k <= last; k++) if (gOf(season, k) >= FIRST_SLOT) expected.push(k);
  const complete = !failed.length && slots.length === expected.length;
  const plan = dayPlan(season, ctx.startRatings);
  return {
    body: { ...head, upto: last, over: complete && last === SLOTS_PER_DAY - 1, complete, done: list.length, failed,
      standings, finalRatings, results: list.map(compact), firstSlot: gOf(season, 0) < FIRST_SLOT ? FIRST_SLOT - gOf(season, 0) : 0,
      planned: plan.length, source: { blob: fromBlob, computed, blobEnabled: blobEnabled() } },
    final: complete,
  };
}
/**
 * Full summaries of the given finished slots of a season (Blob first, in parallel; missing ones fan out to
 * /api/robo/match, each its own invocation: r1 slots in parallel, r2 slots in slot order, since an r2 slot's memory
 * needs every earlier slot). -> { list (slot order), fromBlob, computed, failed: [slot] }
 */
export async function seasonSummaries(season, base, slots) {
  let fromBlob = 0, computed = 0;
  const failed = [];
  const sums = await pool(slots, 48, async (k) => {
    const b = await blobGet(summaryPath(engineVersionFor(season, k), season, k));
    if (b) { fromBlob++; return b; }
    return null;
  });
  const missing = slots.filter((_, i) => !sums[i]);
  const fetchOne = async (k) => {
    try { const j = await getJSON(`${base}/api/robo/match?s=${season}&slot=${k}`); sums[slots.indexOf(k)] = j.summary; computed++; }
    catch (e) { failed.push(k); console.warn('[robo-api] season', season, 'slot', k, e?.message || e); }
  };
  await pool(missing.filter((k) => engineVersionFor(season, k) === 'r1'), 48, fetchOne);
  for (const k of missing.filter((k) => engineVersionFor(season, k) !== 'r1')) await fetchOne(k);
  return { list: sums.filter(Boolean), fromBlob, computed, failed };
}

/* ------------------------------------------------------------ history folds (careers + driver memory) */
// A fold state covers every finished slot from the channel's first slot through (season, slot), in order. Two folds
// run side by side: the career fold (js/robo/career.js, presentation) and the r2 engine's memory fold (sim input).
// Cached: Blob snapshot per completed season (+ a checkpoint every 48 slots of a running season), and a warm memo.
const MEM_ENGINE = 'r2';
const histKey = (mv) => `${CAREER_VERSION}-${mv}`;
const histPath = (mv, season, slot) => `${prefix()}/hist/${histKey(mv)}/s${season}${slot === SLOTS_PER_DAY - 1 ? '' : '-k' + slot}.json`;
const histMemo = new Map(); // season -> { slot, state } (latest fold of that season this instance has made)
const clone = (o) => JSON.parse(JSON.stringify(o));
const CHECK_EVERY = 48;

/** fold state through (season, slot) inclusive: { career, memory, through } . Throws 503 if a summary is missing. */
export async function foldsThrough(season, slot, base) {
  const mem = await engineByVersion(MEM_ENGINE);
  const mv = mem.MEMORY_VERSION;
  const empty = () => ({ career: emptyCareer(), memory: mem.emptyMemory(), through: null });
  if (season < 1 || gOf(season, slot) < FIRST_SLOT) return empty();
  // start point: warm memo, else the nearest Blob checkpoint / season snapshot at or before (season, slot)
  let start = null, from = -1;
  const m = histMemo.get(season);
  if (m && m.slot <= slot) { start = clone(m.state); from = m.slot; }
  if (!start) {
    // checkpoints sit at slots 47, 95, ..., 287 (288 = 6 x 48: the last one is the season snapshot)
    for (let k = Math.floor((slot + 1) / CHECK_EVERY) * CHECK_EVERY - 1; k >= 0 && !start; k -= CHECK_EVERY) {
      const b = await blobGet(histPath(mv, season, k));
      if (b && b.career && b.memory) { start = b; from = k; }
    }
  }
  if (!start) {
    start = season > 1 ? clone(await foldsThrough(season - 1, SLOTS_PER_DAY - 1, base)) : empty();
    const ctx = await seasonCtx(season, base);
    addSeasonCtx(start.career, season, ctx);
    from = -1;
  }
  if (from >= slot) return start;
  const want = [];
  for (let k = from + 1; k <= slot; k++) { const g = gOf(season, k); if (g >= FIRST_SLOT) want.push(k); }
  for (const k of want) if (!slotFinished(gOf(season, k), now())) throw Object.assign(new Error(`slot ${season}:${k} not finished`), { status: 409, availableAt: revealAtOf(gOf(season, k), now()) });
  const { list, failed } = await seasonSummaries(season, base, want);
  if (failed.length || list.length !== want.length) throw Object.assign(new Error(`history incomplete (season ${season}: ${failed.length || want.length - list.length} slot(s) missing)`), { status: 503 });
  const withKeys = list.map((x, i) => ({ ...x, season, slot: want[i], key: x.key || keyOf(season, want[i]) }));
  // fold in chunks so the checkpoints land on their slot boundaries
  let st = start, done = from;
  for (let i = 0; i < withKeys.length;) {
    const k0 = withKeys[i].slot;
    const stop = Math.min(slot, Math.floor(k0 / CHECK_EVERY) * CHECK_EVERY + CHECK_EVERY - 1);
    const chunk = [];
    while (i < withKeys.length && withKeys[i].slot <= stop) chunk.push(withKeys[i++]);
    foldCareer(st.career, chunk);
    mem.foldMemory(st.memory, chunk);
    st.through = { season, slot: stop };
    done = stop;
    if ((stop + 1) % CHECK_EVERY === 0) await blobPut(histPath(mv, season, stop), st);
  }
  if (done < slot) st.through = { season, slot };
  histMemo.set(season, { slot, state: clone(st) });
  if (histMemo.size > 4) histMemo.delete(histMemo.keys().next().value);
  return st;
}

/** the memory point for a slot: every finished slot up to g-2 (global). -> { season, slot } | null (nothing before it) */
export function memoryPointOf(season, slot) {
  const g = gOf(season, slot) - 2;
  return g < FIRST_SLOT ? null : fromG(g);
}

/**
 * The pre-match package of a slot (args must be slotArgs): { memory (r2 sim input | null), pre, through, state }.
 * Throws 409 { availableAt } while slot k-2 is not finished.
 */
export async function slotMemory(args, base) {
  const p = memoryPointOf(args.season, args.slot);
  const mem = await engineByVersion(MEM_ENGINE);
  let st;
  if (!p) st = { career: emptyCareer(), memory: mem.emptyMemory(), through: null };
  else {
    const g = gOf(p.season, p.slot);
    if (!slotFinished(g, now())) throw Object.assign(new Error('memory not ready'), { status: 409, availableAt: revealAtOf(g, now()) });
    st = await foldsThrough(p.season, p.slot, base);
  }
  const archOf = Object.fromEntries(args.robots.map((id) => [id, getRobot(id).archetype]));
  const eng = await engineByVersion(args.engine || engineVersionFor(args.season, args.slot));
  const memory = eng.needsMemory ? eng.memoryInput(st.memory, args.robots, args.teams, archOf) : null;
  return { memory, through: p, state: st };
}

/** GET /api/robo/preview body */
export async function previewData(season, slot, base) {
  if (!(season >= 1) || !(slot >= 0 && slot < SLOTS_PER_DAY)) throw Object.assign(new Error('bad slot'), { status: 400 });
  const g = gOf(season, slot);
  if (g < FIRST_SLOT) throw Object.assign(new Error('this slot never ran (before the channel started)'), { status: 404 });
  const ctx = await seasonCtx(season, base);
  let top4 = null;
  if (slot === CHAMPIONSHIP_SLOT) {
    const g286 = gOf(season, CHAMPIONSHIP_SLOT - 1);
    if (!slotFinished(g286, now())) throw Object.assign(new Error('championship field not known yet'), { status: 409, availableAt: revealAtOf(g286, now()) });
    top4 = (await getJSON(`${base}/api/robo/season?s=${season}&upto=${CHAMPIONSHIP_SLOT - 1}`)).standings.order.slice(0, 4);
  }
  const args = slotArgs(ctx, slot, top4);
  const { memory, through, state } = await slotMemory(args, base);
  const pre = preMatch(args, ctx, state.career, state.memory, through);
  return { v: 1, key: args.key, season, slot, engine: args.engine, mode: args.mode, robots: args.robots, teams: args.teams, arena: args.arena,
    championship: args.championship, memory, pre };
}

/** GET /api/robo/career body: careers through the last finished slot (opts.id: one robot with detail) */
export async function careerData(base, { id = null } = {}) {
  const g = lastFinishedG(now());
  if (g < FIRST_SLOT) return careerView(emptyCareer());
  const p = fromG(g);
  const st = await foldsThrough(p.season, p.slot, base);
  return careerView(st.career, { id, memory: id ? st.memory : null });
}
export { IDS };
