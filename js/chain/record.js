// On-chain fight records, format AIS1 (docs/ONCHAIN.md). Shared by the publisher, verify.mjs and the
// browser reader: building the record from a FightData, encoding it to SPL-Memo text, parsing it back,
// and the canonical summary + its sha256. Pure ESM, no dependencies (browser + Node).
import { ACTIONS } from '../sim/actions.js';
import { sha256HexSync } from '../sim/fair.js';

export const FORMAT = 'AIS1';
// one memo must fit one transaction (1232 bytes incl. signature, keys, blockhash, ~170 bytes overhead)
export const MAX_MEMO = 900;

// per-round stats (each fighter, each round), in memo order
export const RND_KEYS = ['sigLanded', 'sigAtt', 'headLanded', 'bodyLanded', 'legLanded', 'kd', 'td', 'tdAtt', 'subAtt', 'ctrl'];
// fight totals (the engine's official stats[i]), in memo order; ctrlSecs is stored in tenths
export const TOT_KEYS = ['sigLanded', 'sigAtt', 'headLanded', 'bodyLanded', 'legLanded', 'kdown', 'td', 'tdAtt', 'subAtt', 'ctrlSecs',
  'totalLanded', 'kicksLanded', 'blitz', 'specAtt', 'specLanded', 'gnp', 'passes', 'reversals'];
const TENTHS = { ctrl: 1, ctrlSecs: 1 };
// names SIM may use in stats[i].byRound[r] for each per-round key
const ALIAS = { kd: ['kd', 'kdown'], ctrl: ['ctrl', 'ctrlSecs'] };

// the memo stores ctrl times in tenths of a second: the record holds them quantised the same way
const q = (k, v) => (v == null ? null : TENTHS[k] ? Math.round(v * 10) / 10 : v);
const clean = s => String(s == null ? '' : s).replace(/[|,/;\n\r]/g, ' ').trim();
const num = v => (v === '' || v === undefined ? null : Number(v));

// ------------------------------------------------------------------ per-round stats
// The event ledger: per-round counts rebuilt from fd.events (every event carries `round`).
//   sig strike attempt = a `strike` event whose technique is significant (ACTIONS[tech].sig);
//   landed = outcome 'landed' (head/body/legs by target); kd = `knockdown` events (credited to `by`);
//   td/tdAtt = `takedown` events (success / all); subAtt = `sub_attempt` events; ctrl = unknown (null).
export function eventLedger(fd) {
  const nR = Math.max(1, (fd.result && fd.result.round) || fd.rounds || 1);
  const out = [0, 1].map(() => Array.from({ length: nR }, () => ({ sigLanded: 0, sigAtt: 0, headLanded: 0, bodyLanded: 0, legLanded: 0, kd: 0, td: 0, tdAtt: 0, subAtt: 0, ctrl: null })));
  for (const e of fd.events || []) {
    const r = (e.round || 1) - 1;
    if (r < 0 || r >= nR || e._x) continue;
    if (e.type === 'strike') {
      const A = ACTIONS[e.tech]; if (!A || e.actor == null) continue;
      const s = out[e.actor][r];
      if (A.sig) s.sigAtt++;
      if (e.outcome === 'landed') {
        if (A.sig) s.sigLanded++;
        if (e.target === 'head') s.headLanded++; else if (e.target === 'body') s.bodyLanded++; else s.legLanded++;
      }
    } else if (e.type === 'knockdown' && e.by != null) out[e.by][r].kd++;
    else if (e.type === 'takedown' && e.actor != null) { out[e.actor][r].tdAtt++; if (e.outcome === 'success') out[e.actor][r].td++; }
    else if (e.type === 'sub_attempt' && e.actor != null) out[e.actor][r].subAtt++;
  }
  return out;
}

// per-round stats for both fighters: SIM's stats[i].byRound where present (per field), the event ledger otherwise.
// returns { src: 's' (SIM byRound) | 'e' (ledger only), rounds: [[{...} x nR], [{...} x nR]] }
export function perRoundStats(fd) {
  const led = eventLedger(fd);
  let src = 'e';
  for (let i = 0; i < 2; i++) {
    const br = fd.stats && fd.stats[i] && fd.stats[i].byRound;
    if (!br) continue;
    src = 's';
    const oneBased = br[0] == null; // accept byRound[1..N] or byRound[0..N-1]
    led[i].forEach((row, r) => {
      const x = br[oneBased ? r + 1 : r]; if (!x) return;
      for (const k of RND_KEYS) for (const a of ALIAS[k] || [k]) if (typeof x[a] === 'number') { row[k] = x[a]; break; }
    });
  }
  return { src, rounds: led };
}

// ------------------------------------------------------------------ the record
// meta = { season, cycle, red, blue, seed, seedHash }
export function buildRecord(fd, meta) {
  const res = fd.result;
  const pr = perRoundStats(fd);
  const summary = canonicalSummary(fd, meta, pr);
  return {
    v: FORMAT, kind: 'R', season: meta.season, cycle: meta.cycle, red: meta.red, blue: meta.blue,
    rounds: fd.rounds, roundSecs: fd.roundSecs,
    winner: res.winner === 0 || res.winner === 1 ? res.winner : null, method: res.method, round: res.round, time: res.time,
    detail: clean(res.detail),
    scorecards: res.scorecards ? res.scorecards.map(c => [c[0], c[1]]) : null,
    judges: res.judges ? res.judges.map(clean) : null,
    roundCards: res.roundCards ? res.roundCards.map(r => r.map(c => [c[0], c[1]])) : null,
    totals: [0, 1].map(i => Object.fromEntries(TOT_KEYS.map(k => [k, q(k, fd.stats[i][k])]))),
    perRound: pr.rounds.map(rows => rows.map(o => Object.fromEntries(RND_KEYS.map(k => [k, q(k, o[k])])))), src: pr.src,
    sha: sha256HexSync(canonicalJSON(summary)),
  };
}

// the full canonical summary hashed into the RESULT memo: everything about the fight's outcome
export function canonicalSummary(fd, meta, pr = perRoundStats(fd)) {
  return {
    v: FORMAT, season: meta.season, cycle: meta.cycle, red: meta.red, blue: meta.blue,
    seed: meta.seed, seedHash: meta.seedHash, rounds: fd.rounds, roundSecs: fd.roundSecs,
    result: fd.result, stats: fd.stats, perRound: pr.rounds, perRoundSrc: pr.src,
    planHash: meta.planHash || undefined,   // Season 4+ (CONTRACT-V6): both coach plans' hashes; absent before (canonicalJSON drops it)
  };
}

// deterministic JSON: sorted keys, undefined dropped
export function canonicalJSON(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(canonicalJSON).join(',') + ']';
  return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canonicalJSON(v[k])).join(',') + '}';
}

// ------------------------------------------------------------------ memo text
const pair = c => c[0] + '-' + c[1];
const unpair = s => s.split('-').map(Number);
const encRow = (o, keys) => keys.map(k => (o[k] == null ? '' : TENTHS[k] ? Math.round(o[k] * 10) : o[k])).join(',');
const decRow = (s, keys) => { const a = s.split(','); return Object.fromEntries(keys.map((k, i) => { const n = num(a[i]); return [k, n == null ? null : TENTHS[k] ? n / 10 : n]; })); };

export function encodeCommit(c) {
  // AIS1|C|season|cycle|red|blue|rounds|seedHash|roundSecs|mode|simVersion[|planHashRed|planHashBlue]   (plan hashes: Season 4+)
  const f = [FORMAT, 'C', c.season, c.cycle, c.red, c.blue, c.rounds, c.seedHash, c.roundSecs, c.mode || 'p', clean(c.sim || '')];
  if (c.planHash) f.push(c.planHash[0], c.planHash[1]);
  return f.join('|');
}
// PLAN (L), Season 4+ (CONTRACT-V6 §3), posted just before the COMMIT: both corners' coach plans in the compact form of
// js/sim/coach.js encodePlan ('D' = default/procedural). AIS1|L|season|cycle|<red knobs>|<blue knobs>|<src red><src blue>
// src: l = language model, m = mock coach, d = default (LLM failed / capped / late).
export function encodePlans(L) { return [FORMAT, 'L', L.season, L.cycle, L.red, L.blue, (L.src || 'dd')].join('|'); }
export function encodeReveal(r) { return [FORMAT, 'V', r.season, r.cycle, r.seed].join('|'); }

export function encodeResult(R) {
  return [FORMAT, 'R', R.season, R.cycle, R.red, R.blue, R.rounds, R.roundSecs,
    R.winner === 0 ? 'r' : R.winner === 1 ? 'b' : 'd', R.method, R.round, R.time, R.detail,
    R.scorecards ? R.scorecards.map(pair).join(',') : '-',
    R.judges ? R.judges.join(',') : '-',
    R.roundCards ? R.roundCards.map(r => r.map(pair).join(',')).join('/') : '-',
    encRow(R.totals[0], TOT_KEYS), encRow(R.totals[1], TOT_KEYS),
    R.perRound[0].map(o => encRow(o, RND_KEYS)).join('/'), R.perRound[1].map(o => encRow(o, RND_KEYS)).join('/'),
    R.src, R.sha].join('|');
}

// a memo longer than MAX_MEMO is sent as n part-memos: AIS1|P|season|cycle|kind|i|n|<chunk>
export function splitMemo(text, season, cycle) {
  if (utf8Len(text) <= MAX_MEMO) return [text];
  const kind = text.split('|')[1];
  const room = MAX_MEMO - 40, parts = [];
  for (let i = 0; i < text.length; i += room) parts.push(text.slice(i, i + room));
  return parts.map((p, i) => [FORMAT, 'P', season, cycle, kind, i + 1, parts.length, p].join('|'));
}
export function utf8Len(s) { return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : unescape(encodeURIComponent(s)).length; }

// parse one memo string -> { kind: 'C'|'V'|'R'|'P', season, cycle, ... } or null
export function parseMemo(text) {
  if (typeof text !== 'string' || !text.startsWith(FORMAT + '|')) return null;
  const f = text.split('|');
  const kind = f[1], season = +f[2], cycle = +f[3];
  try {
    if (kind === 'C') return { kind, season, cycle, red: f[4], blue: f[5], rounds: +f[6], seedHash: f[7], roundSecs: num(f[8]), mode: f[9] || 'p', sim: f[10] || null, planHash: f[11] && f[12] ? [f[11], f[12]] : null };
    if (kind === 'L') return f.length === 7 ? { kind, season, cycle, red: f[4], blue: f[5], src: f[6] } : null;
    if (kind === 'V') return { kind, season, cycle, seed: f[4] };
    if (kind === 'P') return { kind, season, cycle, of: f[4], i: +f[5], n: +f[6], chunk: f.slice(7).join('|') };
    if (kind === 'R') {
      if (f.length !== 22) return null;
      const w = f[8];
      return {
        v: FORMAT, kind, season, cycle, red: f[4], blue: f[5], rounds: +f[6], roundSecs: num(f[7]),
        winner: w === 'r' ? 0 : w === 'b' ? 1 : null, method: f[9], round: +f[10], time: +f[11], detail: f[12],
        scorecards: f[13] === '-' ? null : f[13].split(',').map(unpair),
        judges: f[14] === '-' ? null : f[14].split(','),
        roundCards: f[15] === '-' ? null : f[15] === '' ? [] : f[15].split('/').map(r => r.split(',').map(unpair)),
        totals: [decRow(f[16], TOT_KEYS), decRow(f[17], TOT_KEYS)],
        perRound: [f[18].split('/').map(s => decRow(s, RND_KEYS)), f[19].split('/').map(s => decRow(s, RND_KEYS))],
        src: f[20], sha: f[21],
      };
    }
  } catch (e) { return null; }
  return null;
}

// join part-memos ([{i, n, chunk}] for one season/cycle/kind) back into the memo text, or null if incomplete
export function joinParts(parts) {
  if (!parts.length) return null;
  const n = parts[0].n, by = {};
  for (const p of parts) by[p.i] = p.chunk;
  let s = '';
  for (let i = 1; i <= n; i++) { if (by[i] === undefined) return null; s += by[i]; }
  return s;
}

// field-by-field diff of two records (as decoded): [{ path, chain, sim }]
export function diffRecords(a, b, path = '') {
  const out = [];
  const walk = (x, y, p) => {
    if (x && y && typeof x === 'object' && typeof y === 'object') {
      const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
      for (const k of keys) walk(x[k], y[k], p ? p + '.' + k : k);
    } else if (!(x === y || (typeof x === 'number' && typeof y === 'number' && Math.abs(x - y) < 1e-9) || (x == null && y == null))) out.push({ path: p, chain: x, sim: y });
  };
  walk(a, b, path);
  return out;
}

// count every number a record holds (for "N numbers checked")
export function countNumbers(v) {
  if (typeof v === 'number') return 1;
  if (v && typeof v === 'object') return Object.values(v).reduce((n, x) => n + countNumbers(x), 0);
  return 0;
}
