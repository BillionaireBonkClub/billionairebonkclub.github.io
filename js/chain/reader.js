// Browser (and Node) reader for the on-chain fight records (docs/ONCHAIN.md, format AIS1).
// Plain JSON-RPC over fetch; no Solana SDK. Devnet by default.
//
//   import { fightRecord, revealedSeed, PUBLISHER_ADDRESS } from './js/chain/reader.js';
//   const r = await fightRecord(2, 31);   // { commitSig, resultSig, explorer: { commit, result }, record, verified, ... }
//
// Trust model: a record counts only if its transaction was SIGNED by PUBLISHER_ADDRESS and did not fail.
// (Anyone can write a memo that merely mentions the address; those are ignored.) First valid write wins.
import { parseMemo, joinParts, diffRecords, FORMAT } from './record.js';
import { sha256HexSync } from '../sim/fair.js';
import { decodePlan, planHash } from '../sim/coach.js';
import { EPOCH, cycleStart, phaseTable, roundsFor, isFinale } from '../sim/schedule.js';

export const PUBLISHER_ADDRESS = '7ZhMCBtCYJ4YbGYnur6nGNwpnCavuTUkkvczeyLv47nN'; // devnet publisher (public key only)
export const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
export const DEFAULT_RPC = 'https://api.devnet.solana.com';

const cfg = { rpc: DEFAULT_RPC, publisher: PUBLISHER_ADDRESS, cluster: 'devnet' };
/** override the RPC / publisher / explorer cluster ('devnet' or a custom RPC URL for local tests) */
export function configure(o = {}) { Object.assign(cfg, o); resetCache(); return { ...cfg }; }

export function explorerTx(sig) {
  if (!sig) return null;
  const c = cfg.cluster === 'devnet' || cfg.cluster === 'testnet' ? 'cluster=' + cfg.cluster : 'cluster=custom&customUrl=' + encodeURIComponent(cfg.rpc);
  return `https://explorer.solana.com/tx/${sig}?${c}`;
}
export function explorerAddress(addr = cfg.publisher) {
  return `https://explorer.solana.com/address/${addr}?cluster=${cfg.cluster === 'devnet' ? 'devnet' : 'custom&customUrl=' + encodeURIComponent(cfg.rpc)}`;
}

// ---------------------------------------------------------------- JSON-RPC
const sleep = ms => new Promise(r => setTimeout(r, ms));
let rpcId = 1;
export async function rpc(method, params = []) {
  let wait = 500;
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(cfg.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method, params }) });
    } catch (e) { if (attempt >= 4) throw e; await sleep(wait); wait *= 2; continue; }
    if (res.status === 429 || res.status >= 500) { if (attempt >= 5) throw new Error(`${method}: HTTP ${res.status}`); await sleep(wait); wait *= 2; continue; }
    const j = await res.json();
    if (j.error) throw new Error(`${method}: ${j.error.message || JSON.stringify(j.error)}`);
    return j.result;
  }
}

// ---------------------------------------------------------------- the index (signatures + memo field)
// getSignaturesForAddress returns each tx's memo as "[len] text" ("; "-joined when several); AIS1 text
// never contains ';', so this is unambiguous. The index is a hint; records are confirmed with getTransaction.
let index = null;      // { newest: sig|null, oldestDone: bool, before: sig|null, byKey: Map(key -> entries[]) }
const txCache = new Map();
function resetCache() { index = null; txCache.clear(); }
const key = (s, c) => s + ':' + c;

function memosOf(field) {
  if (!field) return [];
  return field.split('; ').map(m => m.replace(/^\[\d+\]\s*/, '')).filter(m => m.startsWith(FORMAT + '|'));
}
function addSig(ix, s) {
  if (s.err) return;
  for (const text of memosOf(s.memo)) {
    const p = parseMemo(text); if (!p) continue;
    const k = key(p.season, p.cycle);
    if (!ix.byKey.has(k)) ix.byKey.set(k, []);
    ix.byKey.get(k).push({ sig: s.signature, slot: s.slot, blockTime: s.blockTime, kind: p.kind, of: p.of });
  }
}

/** bring the index up to date (new signatures) and, if `need(ix)` is still false, page further back */
async function refresh(need) {
  const firstLoad = !index;
  if (firstLoad) index = { newest: null, oldest: null, oldestDone: false, byKey: new Map() };
  let before = null, newFirst = null;
  for (;;) {
    const opts = { limit: 1000, commitment: 'confirmed' };
    if (before) opts.before = before;
    if (!firstLoad && index.newest) opts.until = index.newest;
    const page = await rpc('getSignaturesForAddress', [cfg.publisher, opts]);
    if (!newFirst && page.length) newFirst = page[0].signature;
    page.forEach(s => addSig(index, s));
    if (firstLoad) { if (page.length) index.oldest = page[page.length - 1].signature; if (page.length < 1000) index.oldestDone = true; }
    if (page.length < 1000) break;
    before = page[page.length - 1].signature;
    if (firstLoad && need && need(index)) break;
  }
  if (newFirst) index.newest = newFirst;
  while (!index.oldestDone && index.oldest && need && !need(index)) {
    const page = await rpc('getSignaturesForAddress', [cfg.publisher, { limit: 1000, before: index.oldest, commitment: 'confirmed' }]);
    page.forEach(s => addSig(index, s));
    if (page.length) index.oldest = page[page.length - 1].signature;
    if (page.length < 1000) index.oldestDone = true;
  }
  return index;
}

/** the confirmed memo texts of a tx, if the publisher signed it and it succeeded; else null */
async function signedMemos(sig) {
  if (txCache.has(sig)) return txCache.get(sig);
  const tx = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
  let out = null;
  if (tx && !(tx.meta && tx.meta.err)) {
    const keys = tx.transaction.message.accountKeys.map(k => (typeof k === 'string' ? { pubkey: k, signer: false } : k));
    const signed = keys.some(k => k.pubkey === cfg.publisher && k.signer);
    if (signed) {
      out = { slot: tx.slot, blockTime: tx.blockTime, memos: [] };
      for (const ix of tx.transaction.message.instructions) {
        if (ix.programId === MEMO_PROGRAM && typeof ix.parsed === 'string') out.memos.push(ix.parsed);
      }
    }
  }
  txCache.set(sig, out);
  return out;
}

// the first valid (publisher-signed) memo of `kind` for (season, cycle); handles part-memos
async function firstValid(entries, kind, season, cycle) {
  const direct = entries.filter(e => e.kind === kind).sort((a, b) => a.slot - b.slot);
  for (const e of direct) {
    const tx = await signedMemos(e.sig);
    if (!tx) continue;
    for (const m of tx.memos) { const p = parseMemo(m); if (p && p.kind === kind && p.season === season && p.cycle === cycle) return { sig: e.sig, slot: tx.slot, blockTime: tx.blockTime, memo: m, parsed: p, sigs: [e.sig] }; }
  }
  const parts = entries.filter(e => e.kind === 'P' && e.of === kind).sort((a, b) => a.slot - b.slot);
  if (parts.length) {
    const got = [], sigs = [];
    let slot = 0, blockTime = null;
    for (const e of parts) {
      const tx = await signedMemos(e.sig); if (!tx) continue;
      for (const m of tx.memos) { const p = parseMemo(m); if (p && p.kind === 'P' && p.of === kind && !got.some(g => g.i === p.i)) { got.push(p); sigs.push(e.sig); slot = Math.max(slot, tx.slot); blockTime = tx.blockTime; } }
    }
    const text = joinParts(got);
    const p = text && parseMemo(text);
    if (p) return { sig: sigs[sigs.length - 1], sigs, slot, blockTime, memo: text, parsed: p };
  }
  return null;
}

/** ms (wall clock) at which a cycle's preview starts on the real schedule: a COMMIT must be on chain before it */
export function previewStartMs(cycle) {
  const tbl = phaseTable({}, roundsFor(cycle), isFinale(cycle));
  const pv = tbl.find(p => p.name === 'preview');
  return EPOCH + (cycleStart(cycle) + (pv ? pv.start : 0)) * 1000;
}

const recCache = new Map();
/**
 * fightRecord(season, cycle, opts?) -> {
 *   season, cycle, commitSig, resultSig, revealSig, explorer: { commit, result, reveal },
 *   commit, record (decoded RESULT), reveal, verified, checks, problems, warnings, late }
 * late: the COMMIT's block time is after the bout's preview started (a backfilled / late commit: people could already see
 * the bout). Secret-seed mode: fatal (a problem, not verified). Public-seed mode: a warning only (the seed is public anyway).
 * opts.sim: async (season, cycle, seed) => record built locally (buildRecord) to compare the sha256 against.
 */
export async function fightRecord(season, cycle, opts = {}) {
  const k = key(season, cycle);
  if (!opts.fresh && !opts.sim && recCache.has(k) && recCache.get(k).resultSig) return recCache.get(k);
  const has = ix => { const e = ix.byKey.get(k) || []; return e.some(x => x.kind === 'C'); };
  await refresh(has);
  const entries = index.byKey.get(k) || [];
  const C = await firstValid(entries, 'C', season, cycle);
  const R = await firstValid(entries, 'R', season, cycle);
  const V = await firstValid(entries, 'V', season, cycle);
  const L = await firstValid(entries, 'L', season, cycle);
  const commit = C && C.parsed, record = R && R.parsed, reveal = V && V.parsed;
  const checks = {}, problems = [], warnings = [];
  // LATE commit: posted after the preview started
  let late = false;
  if (C && C.blockTime != null) {
    const pv = previewStartMs(cycle);
    late = C.blockTime * 1000 > pv;
    checks.onTime = !late;
    if (late) {
      const msg = `LATE commit: on chain ${Math.round(C.blockTime - pv / 1000)} s after the preview started`;
      if (commit && commit.mode === 's') problems.push(msg + ' (secret-seed mode: the commitment came after viewers saw the bout)');
      else warnings.push(msg + ' (public-seed mode: warning only)');
    }
  }
  // Season 4+ (CONTRACT-V6): the coach plans memo, checked against the COMMIT's plan hashes
  let plans = null;
  if (L) {
    const pr = decodePlan(L.parsed.red), pb = decodePlan(L.parsed.blue);
    plans = pr && pb ? { red: pr, blue: pb, knobs: [L.parsed.red, L.parsed.blue], src: L.parsed.src, hash: [planHash(pr), planHash(pb)] } : null;
    if (!plans) problems.push('PLAN memo does not decode');
  }
  if (commit && commit.planHash) {
    checks.plans = !!plans && plans.hash[0] === commit.planHash[0] && plans.hash[1] === commit.planHash[1];
    if (!checks.plans) problems.push(plans ? 'coach plans do not match the commit plan hashes' : 'no PLAN memo for a commit with plan hashes');
  }
  checks.commit = !!commit;
  checks.result = !!record;
  if (commit && record) {
    checks.commitFirst = C.slot < R.slot || (C.slot === R.slot && C.sig !== R.sig);
    checks.matchesCommit = commit.red === record.red && commit.blue === record.blue && commit.rounds === record.rounds && (commit.roundSecs == null || commit.roundSecs === record.roundSecs);
    if (!checks.commitFirst) problems.push('result was not posted after the commit');
    if (!checks.matchesCommit) problems.push('result fighters/rounds differ from the commit');
  }
  if (commit && commit.mode === 's') {
    checks.reveal = !!reveal && sha256HexSync(reveal.seed) === commit.seedHash;
    if (!checks.reveal) problems.push(reveal ? 'revealed seed does not match the committed hash' : 'seed not revealed yet');
  }
  if (record) {
    const sums = sumCheck(record);
    checks.roundSums = sums.ok;
    checks.roundSumNotes = sums.notes;
  }
  if (record && opts.sim) {
    const seed = commit && commit.mode === 's' ? reveal && reveal.seed : undefined;
    const local = await opts.sim(season, cycle, seed);
    const diffs = local ? diffRecords(record, local) : [];
    checks.simSha = !!local && local.sha === record.sha;
    checks.simDiffs = diffs;
    checks.sim = checks.simSha && diffs.length === 0;
    if (local && !checks.simSha) problems.push('local re-simulation does not match the on-chain sha256');
    if (diffs.length) problems.push(`${diffs.length} on-chain number(s) differ from the re-simulation: ` + diffs.slice(0, 4).map(d => `${d.path} chain=${JSON.stringify(d.chain)} sim=${JSON.stringify(d.sim)}`).join('; '));
  }
  const secretLate = late && commit && commit.mode === 's';
  const verified = !!(checks.commit && checks.result && checks.commitFirst && checks.matchesCommit && (checks.reveal !== false) && (checks.sim !== false) && (checks.plans !== false) && !secretLate);
  const out = {
    season, cycle, commitSig: C ? C.sig : null, resultSig: R ? R.sig : null, revealSig: V ? V.sig : null, planSig: L ? L.sig : null, plans,
    resultSigs: R ? R.sigs : [], postedAt: { commit: C && C.blockTime, result: R && R.blockTime },
    explorer: { commit: explorerTx(C && C.sig), result: explorerTx(R && R.sig), reveal: explorerTx(V && V.sig), plans: explorerTx(L && L.sig), publisher: explorerAddress() },
    commit, record, reveal, verified, verifiedBy: checks.sim ? 'chain+sim' : 'chain', checks, problems, warnings, late,
    memoBytes: { commit: C ? C.memo.length : 0, result: R ? R.memo.length : 0 },
  };
  recCache.set(k, out);
  return out;
}

// per-round sums vs the official totals (informational: the event ledger can differ by the finishing
// knockdown or a takedown cut by the bell; see docs/ONCHAIN.md)
export function sumCheck(rec) {
  const map = { sigLanded: 'sigLanded', sigAtt: 'sigAtt', headLanded: 'headLanded', bodyLanded: 'bodyLanded', legLanded: 'legLanded', kd: 'kdown', td: 'td', tdAtt: 'tdAtt', subAtt: 'subAtt' };
  const notes = [];
  for (let i = 0; i < 2; i++) for (const [rk, tk] of Object.entries(map)) {
    const s = rec.perRound[i].reduce((n, r) => n + (r[rk] || 0), 0);
    if (s !== rec.totals[i][tk]) notes.push(`${i ? 'blue' : 'red'} ${rk}: rounds ${s} vs total ${rec.totals[i][tk]}`);
  }
  return { ok: notes.length === 0, notes };
}

/** revealedSeed(season, cycle) -> { seed, seedHash, ok, commitSig, revealSig } | null (secret-seed mode) */
export async function revealedSeed(season, cycle) {
  const r = await fightRecord(season, cycle, { fresh: true });
  if (!r.commit || r.commit.mode !== 's' || !r.reveal) return null;
  return { seed: r.reveal.seed, seedHash: r.commit.seedHash, ok: sha256HexSync(r.reveal.seed) === r.commit.seedHash, commitSig: r.commitSig, revealSig: r.revealSig, explorer: r.explorer.reveal };
}

/** every (season, cycle) the publisher has written, newest first: [{ season, cycle, kinds: 'CRV' }] (index only, unconfirmed) */
export async function listFights(maxPages = 3) {
  let pages = 0;
  await refresh(() => ++pages >= maxPages);
  const out = [];
  for (const [k, e] of index.byKey) {
    const [s, c] = k.split(':').map(Number);
    out.push({ season: s, cycle: c, kinds: [...new Set(e.map(x => x.kind === 'P' ? x.of : x.kind))].sort().join(''), slot: Math.max(...e.map(x => x.slot)) });
  }
  return out.sort((a, b) => b.season - a.season || b.cycle - a.cycle);
}

/**
 * seasonPlans(season, { upto, checkCommits, concurrency, onProgress }) -> { plans: { [cycle]: { red, blue, knobs, src, hash, sig } },
 *   problems: [..], cycles: n }
 * Every coach-plans memo (kind L) the publisher signed for a season (CONTRACT-V6: the site's fallback when the file host is
 * down, and verify.mjs's source). Only publisher-signed, successful transactions count; first valid write wins. With
 * checkCommits, each plan is also checked against its COMMIT's plan hashes (one more getTransaction per fight).
 */
export async function seasonPlans(season, opts = {}) {
  await refresh(() => false);                    // the full index (pages back to the publisher's first memo)
  const keys = [...index.byKey.keys()].filter(k => +k.split(':')[0] === season && (opts.upto == null || +k.split(':')[1] < opts.upto));
  const out = {}, problems = [];
  let done = 0;
  const work = keys.map(k => async () => {
    const cycle = +k.split(':')[1];
    const entries = index.byKey.get(k) || [];
    if (!entries.some(e => e.kind === 'L' || (e.kind === 'P' && e.of === 'L'))) return;
    const L = await firstValid(entries, 'L', season, cycle);
    if (L) {
      const pr = decodePlan(L.parsed.red), pb = decodePlan(L.parsed.blue);
      if (!pr || !pb) problems.push(`S${season} ${cycle}: PLAN memo does not decode`);
      else {
        const e = { red: pr, blue: pb, knobs: [L.parsed.red, L.parsed.blue], src: L.parsed.src, hash: [planHash(pr), planHash(pb)], sig: L.sig };
        if (opts.checkCommits) {
          const C = await firstValid(entries, 'C', season, cycle);
          const ph = C && C.parsed.planHash;
          if (!ph || ph[0] !== e.hash[0] || ph[1] !== e.hash[1]) { problems.push(`S${season} ${cycle}: plans do not match the commit`); return; }
          e.commitSig = C.sig;
        }
        out[cycle] = e;
      }
    }
    done++; if (opts.onProgress) opts.onProgress(done, keys.length);
  });
  const conc = opts.concurrency || 6;
  let i = 0;
  await Promise.all(Array.from({ length: conc }, async () => { while (i < work.length) await work[i++](); }));
  return { season, plans: out, problems, cycles: Object.keys(out).length };
}
