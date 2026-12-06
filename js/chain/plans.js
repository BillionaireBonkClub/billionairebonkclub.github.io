// The site's COACH plans (CONTRACT-V6 §3): every Season-4+ fight is simulated with both corners' published game plans.
// Source order: the file host's season index (HOST/coach/s<season>/plans.json) -> the chain (PLAN memos via reader.js,
// publisher-signed only) -> nothing (the career / fight is shown as "loading", never simulated with other plans).
//
//   await ensurePlans(season, upto)       // register the plans of every fight of `season` with cycle < upto
//   const c = await fightCoach(season, cycle)   // display info: { source, red: { summary, speech, keyToVictory, ifWrong }, blue }
//   plansStatus                            // { [season]: { source: 'host'|'chain'|'none', cycles, at } } (debug / UI)
import { HOST, hostGet } from '../net/host.js';
import { coachOn, loadIndex, hasPlans, setPlans, getPlans, summarizePlan, planPhrases, isDefault } from '../sim/coach.js';
import { seasonStartCycle } from '../sim/schedule.js';
import { configure, seasonPlans } from './reader.js';

// tests: ?rpc= / ?publisher= point the chain reader at a local mock RPC and its test publisher.
// Dev params are honoured ONLY on localhost / 127.0.0.1 (audit): on the public site a link can never swap the publisher.
try {
  const local = typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
  const q = local ? new URLSearchParams(location.search) : null;
  if (q && (q.get('rpc') || q.get('publisher'))) {
    const rpc = q.get('rpc') || undefined;
    configure({ ...(rpc ? { rpc, cluster: rpc.includes('devnet') ? 'devnet' : 'custom' } : {}), ...(q.get('publisher') ? { publisher: q.get('publisher') } : {}) });
  }
} catch (e) { /* not a browser */ }

export const plansStatus = {};
const lastTry = {};          // `${season}:${src}` -> { at: ms, upto } (do not hammer the host / RPC while a fight is still unpublished)
const RETRY_MS = 15000;
// throttled only if a read of the same source in the last RETRY_MS already covered this range
const throttled = (k, upto) => { const t = lastTry[k]; return !!t && Date.now() - t.at < RETRY_MS && upto <= t.upto; };
const missing = (season, upto) => { for (let c = seasonStartCycle(season); c < upto; c++) if (!hasPlans(season, c)) return c; return -1; };

async function fromHost(season) {
  // the index grows all day (short cache on the host): a 10-second cache-buster keeps it fresh
  const doc = await hostGet(`/coach/s${season}/plans.json?v=${Math.floor(Date.now() / 10000)}`, { json: true });
  return doc && doc.season === season ? loadIndex(doc) : 0;
}
async function fromChain(season, upto) {
  const r = await seasonPlans(season, { upto });
  let n = 0;
  for (const [c, e] of Object.entries(r.plans)) if (!hasPlans(season, +c)) { setPlans(season, +c, [e.red, e.blue]); n++; }
  return n;
}
const inflight = new Map();
/** make sure every fight of `season` with cycle < upto has its plans registered; resolves true if complete */
export function ensurePlans(season, upto) {
  if (!coachOn(season)) return Promise.resolve(true);
  if (missing(season, upto) < 0) return Promise.resolve(true);
  const key = season + ':' + upto;
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    const st = plansStatus[season] || (plansStatus[season] = { source: 'none', cycles: 0 });
    if (!throttled(season + ':h', upto)) {
      lastTry[season + ':h'] = { at: Date.now(), upto };
      const n = await fromHost(season);
      if (n) { st.source = 'host'; st.cycles += n; st.at = Date.now(); }
      else console.info(`[coach] host ${HOST} has no plans for S${season}${missing(season, upto) >= 0 ? ': reading them from chain' : ''}`);
    }
    if (missing(season, upto) >= 0 && !throttled(season + ':c', upto)) {
      lastTry[season + ':c'] = { at: Date.now(), upto };
      try {
        const n = await fromChain(season, upto);
        if (n) { st.source = st.source === 'host' ? 'host+chain' : 'chain'; st.cycles += n; st.at = Date.now(); console.info(`[coach] S${season}: ${n} fights' plans read from chain`); }
      } catch (e) { console.warn('[coach] chain read failed', e.message || e); }
    }
    const gap = missing(season, upto);
    if (gap >= 0) console.warn(`[coach] S${season} cycle ${gap}: plans not available yet (host and chain): showing it as loading`);
    return gap < 0;
  })();
  inflight.set(key, p);
  p.finally(() => inflight.delete(key));
  return p;
}

/** display info for a fight's two coaches (text from the host's per-fight file; else built from the knobs) */
const coachMemo = new Map();
export async function fightCoach(season, cycle) {
  if (!coachOn(season)) return null;
  const k = season + ':' + cycle;
  if (coachMemo.has(k)) return coachMemo.get(k);
  const plans = getPlans(season, cycle);
  if (!plans) return null;
  const doc = await hostGet(`/coach/s${season}/${cycle}.json`, { json: true });
  const side = (i, f) => {
    const p = plans[i];
    const ok = f && f.knobs !== undefined;
    return {
      default: isDefault(p), summary: summarizePlan(p), phrases: planPhrases(p), plan: p,
      keyToVictory: ok ? f.keyToVictory || '' : '', speech: ok && Array.isArray(f.speech) ? f.speech : [], ifWrong: ok ? f.ifWrong || '' : '',
    };
  };
  const out = { source: doc ? 'host' : 'chain', red: side(0, doc && doc.red), blue: side(1, doc && doc.blue) };
  coachMemo.set(k, out);
  return out;
}
