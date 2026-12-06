// Wall-clock schedule (CONTRACT-V4 §1): every visitor sees the same fight at the same moment.
//
// v4 — SEASONS ARE UTC DAYS. Season N runs SEASON_EPOCH_MS + (N − SEASON0) × 24 h (00:00–24:00 UTC), today
// (4 Dec 2026) = season 2. Rounds are ROUND_SECS = 90 s.
//
// Cycle numbering (global, contiguous):  cycle = (season − SEASON0) × BOUTS_PER_DAY + bout   (bout = 0-based in the day)
// A day = 14 cards × 12 bouts (bouts 0..167; slot 0 of each card = a 5-round MAIN EVENT, slots 1..11 = 3 rounds)
//         + the SEASON FINALE (bout 168, the title fight, 5 rounds) wrapped in 'finale_show' / 'season_wrap'.
//   standard cycle  preview 90 · walkout 60 · 3 × 90 + 2 × 20 · post 30                  = 490 s
//   main cycle      preview 90 · walkout 60 · 5 × 90 + 4 × 20 · post 30                  = 710 s
//   card            710 + 11 × 490                                                         = 6100 s   (× 14 = 85400 s)
//   finale cycle    finale_show 200 · 710 · season_wrap 90                                 = 1000 s   (85400 → 86400)
// Blocks (cards): block = (season − SEASON0) × BLOCKS_PER_DAY + cardInDay, cardInDay 14 = the 1-bout finale "card".
//
// getState(nowMs, opts) -> { cycle, season, bout, cardInDay, slot, block, phase, phaseName, round, rounds, title, main, finale,
//   phaseT, phaseLeft, cycleT, cycleLen, fightStart, fightT, bettingOpen, lockAt, lockLeft, nextFightAt, cycleStartAt, phases,
//   seasonStartAt, seasonEndsAt, finaleAt, finaleCycle, dayT }
// opts: { fast, cycle, offset, anchorMs } (?fast=1 shortens preview/walkout/finale_show/season_wrap: a shorter virtual day;
// ?cycle=N&offset=S puts page load S seconds into cycle N, then time runs normally).
import { ROSTER } from './roster.js';
import { Rng } from './rng.js';

export const SEASON_EPOCH_MS = Date.UTC(2026, 11, 4); // season 2 starts 00:00 UTC 4 Dec 2026
export const SEASON0 = 2;
export const EPOCH = SEASON_EPOCH_MS;
// The v4 cutover (deploy time): wallet.refundBefore(CUTOVER_MS) refunds open pre-v4 bets. Director: set to the deploy time.
// v4 bets are tagged (sv: 4) and never refunded by it, so a value somewhat after the deploy is harmless.
export const CUTOVER_MS = 1796392853694; // round-4 deploy (+20 min margin): open bets placed before this are refunded

export const ROUND_SECS = 90;
export const BREAK_SECS = 20;
export const POST_SECS = 30;
export const PREVIEW_SECS = 90;
export const WALKOUT_SECS = 60;
export const CARD = 12;
export const CARDS_PER_DAY = 14;
export const REGULAR_BOUTS = CARD * CARDS_PER_DAY;    // 168
export const FINALE_BOUT = REGULAR_BOUTS;             // 168
export const BOUTS_PER_DAY = REGULAR_BOUTS + 1;       // 169
export const BLOCKS_PER_DAY = CARDS_PER_DAY + 1;      // 15 (the last one = the finale)
export const FINALE_SHOW = 200;
export const SEASON_WRAP = 90;
export const DAY_SECS = 86400;
export const CYCLE = 490;        // a standard (3-round) cycle
export const STD_CYCLE = 490;
export const MAIN_CYCLE = 710;   // a 5-round cycle
export const TITLE_CYCLE = 710;  // (v3 name)
export const CARD_LEN = MAIN_CYCLE + (CARD - 1) * STD_CYCLE;      // 6100
export const FINALE_START = CARDS_PER_DAY * CARD_LEN;             // 85400
export const FINALE_CYCLE = FINALE_SHOW + MAIN_CYCLE + SEASON_WRAP; // 1000
// predictions lock this many seconds before the round-1 bell (normal: 45 s into the 60 s walkout; ?fast: at the walkout)
export const LOCK_LEAD = 15;

const mod = (a, n) => ((a % n) + n) % n;

// ---------------------------------------------------------------- cycle <-> season / bout / card
export function seasonOf(cycle) { return SEASON0 + Math.floor(cycle / BOUTS_PER_DAY); }
export function boutOf(cycle) { return mod(cycle, BOUTS_PER_DAY); }
export function cycleOf(season, bout) { return (season - SEASON0) * BOUTS_PER_DAY + bout; }
export function seasonStartCycle(season) { return cycleOf(season, 0); }
export function finaleCycle(season) { return cycleOf(season, FINALE_BOUT); }
export function seasonStartMs(season) { return SEASON_EPOCH_MS + (season - SEASON0) * DAY_SECS * 1000; }
export function seasonAt(ms) { return SEASON0 + Math.floor((ms - SEASON_EPOCH_MS) / (DAY_SECS * 1000)); }
export function isFinale(cycle) { return boutOf(cycle) === FINALE_BOUT; }
export function isMain(cycle) { const b = boutOf(cycle); return b < FINALE_BOUT && b % CARD === 0; }
export function isTitleCycle(cycle) { return isFinale(cycle); }
/** scheduled rounds: 5 for main events and the finale, else 3 */
export function roundsFor(cycle) { return isFinale(cycle) || isMain(cycle) ? 5 : 3; }
export function blockOf(cycle) { const b = boutOf(cycle); return (seasonOf(cycle) - SEASON0) * BLOCKS_PER_DAY + Math.min(CARDS_PER_DAY, Math.floor(b / CARD)); }
export function blockStartCycle(block) {
  const day = Math.floor(block / BLOCKS_PER_DAY), k = block - day * BLOCKS_PER_DAY;
  return day * BOUTS_PER_DAY + k * CARD;
}
export function blockSize(block) { return mod(block, BLOCKS_PER_DAY) === CARDS_PER_DAY ? 1 : CARD; }
export function isFinaleBlock(block) { return mod(block, BLOCKS_PER_DAY) === CARDS_PER_DAY; }
/** everything about a cycle's place in the day */
export function slotInfo(cycle) {
  const season = seasonOf(cycle), bout = boutOf(cycle);
  const cardInDay = Math.min(CARDS_PER_DAY, Math.floor(bout / CARD));
  const slot = bout - cardInDay * CARD;
  const finale = bout === FINALE_BOUT, main = !finale && slot === 0;
  return { cycle, season, bout, cardInDay, slot, block: (season - SEASON0) * BLOCKS_PER_DAY + cardInDay, main, finale, title: finale, rounds: finale || main ? 5 : 3 };
}

// ---------------------------------------------------------------- timing
function lens(opts = {}) {
  return {
    preview: opts.fast ? 15 : PREVIEW_SECS, walkout: opts.fast ? 10 : WALKOUT_SECS, round: ROUND_SECS, brk: BREAK_SECS, post: POST_SECS,
    show: opts.fast ? 30 : FINALE_SHOW, wrap: opts.fast ? 15 : SEASON_WRAP,
  };
}
export function lockLead(opts = {}) { return opts.fast ? lens(opts).walkout : LOCK_LEAD; }

/** phase table of a cycle with `rounds` rounds (finale: + finale_show first, season_wrap last): [{ name, kind, round, start, end, len }] */
export function phaseTable(opts = {}, rounds = 3, finale = false) {
  const L = lens(opts), out = [];
  let at = 0;
  const add = (name, kind, len, round = 0) => { out.push({ name, kind, round, start: at, end: at + len, len }); at += len; };
  if (finale) add('finale_show', 'finale_show', L.show);
  add('preview', 'preview', L.preview);
  add('walkout', 'walkout', L.walkout);
  for (let r = 1; r <= rounds; r++) {
    add('r' + r, 'round', L.round, r);
    if (r < rounds) add('break', 'break', L.brk, r);
  }
  add('post', 'post', L.post, rounds);
  if (finale) add('season_wrap', 'season_wrap', L.wrap, rounds);
  return out;
}
/** length of a bout cycle with `rounds` rounds (no finale extras) */
export function cycleLength(opts = {}, rounds = 3) {
  const L = lens(opts);
  return L.preview + L.walkout + rounds * L.round + (rounds - 1) * L.brk + L.post;
}
function finaleLength(opts = {}) { const L = lens(opts); return L.show + cycleLength(opts, 5) + L.wrap; }
export function cycleLen(cycle, opts = {}) { return isFinale(cycle) ? finaleLength(opts) : cycleLength(opts, roundsFor(cycle)); }
export function cardLength(opts = {}) { return cycleLength(opts, 5) + (CARD - 1) * cycleLength(opts, 3); }
/** length of a (virtual) day: 86400 s on the real clock */
export function dayLength(opts = {}) { return CARDS_PER_DAY * cardLength(opts) + finaleLength(opts); }
/** seconds from SEASON_EPOCH_MS to the start of `cycle` (closed form; the finale cycle starts at its finale_show) */
export function cycleStart(cycle, opts = {}) {
  const day = Math.floor(cycle / BOUTS_PER_DAY), bout = cycle - day * BOUTS_PER_DAY;
  const d0 = day * dayLength(opts);
  if (bout === FINALE_BOUT) return d0 + CARDS_PER_DAY * cardLength(opts);
  const card = Math.floor(bout / CARD), slot = bout - card * CARD;
  return d0 + card * cardLength(opts) + (slot ? cycleLength(opts, 5) + (slot - 1) * cycleLength(opts, 3) : 0);
}
/** the cycle running at `sec` seconds after SEASON_EPOCH_MS */
export function cycleAt(sec, opts = {}) {
  const dl = dayLength(opts), cl = cardLength(opts), L5 = cycleLength(opts, 5), L3 = cycleLength(opts, 3);
  const day = Math.floor(sec / dl), w = sec - day * dl;
  if (w >= CARDS_PER_DAY * cl) return day * BOUTS_PER_DAY + FINALE_BOUT;
  const card = Math.floor(w / cl), r = w - card * cl;
  const slot = r < L5 ? 0 : Math.min(CARD - 1, 1 + Math.floor((r - L5) / L3));
  return day * BOUTS_PER_DAY + card * CARD + slot;
}
/** cycleT of the round-1 bell */
export function fightOffset(cycle, opts = {}) { const L = lens(opts); return (isFinale(cycle) ? L.show : 0) + L.preview + L.walkout; }
/** seconds after SEASON_EPOCH_MS at which `cycle`'s round-1 bell rings */
export function fightStartSec(cycle, opts = {}) { return cycleStart(cycle, opts) + fightOffset(cycle, opts); }

const hasV = (v) => v !== undefined && v !== null && !Number.isNaN(v);
// Virtual clock: ?cycle=N and ?offset=<s> shift time so that at opts.anchorMs (page load)
// we are `offset` seconds into cycle N; afterwards time runs normally (and runs on into N+1...).
export function virtualSeconds(nowMs, opts = {}) {
  let s = (nowMs - EPOCH) / 1000;
  if (hasV(opts.cycle) || hasV(opts.offset)) {
    const anchor = opts.anchorMs !== undefined ? opts.anchorMs : nowMs;
    const natural = (anchor - EPOCH) / 1000;
    const nCycle = hasV(opts.cycle) ? +opts.cycle : cycleAt(natural, opts);
    const nOff = hasV(opts.offset) ? +opts.offset : natural - cycleStart(nCycle, opts);
    s = cycleStart(nCycle, opts) + nOff + (nowMs - anchor) / 1000;
  }
  return s;
}

export function getState(nowMs = Date.now(), opts = {}) {
  const s = virtualSeconds(nowMs, opts);
  const cycle = cycleAt(s, opts);
  const info = slotInfo(cycle);
  const start = cycleStart(cycle, opts);
  const rounds = info.rounds;
  const tbl = phaseTable(opts, rounds, info.finale);
  const len = tbl[tbl.length - 1].end;
  const cycleT = s - start;
  let ph = tbl[0];
  for (const p of tbl) if (cycleT >= p.start) ph = p;
  const phaseT = cycleT - ph.start;
  let fightT = null;
  if (ph.kind === 'round') fightT = (ph.round - 1) * ROUND_SECS + phaseT;
  else if (ph.kind === 'break') fightT = ph.round * ROUND_SECS;
  else if (ph.kind === 'post' || ph.kind === 'season_wrap') fightT = rounds * ROUND_SECS;
  const fightStart = fightOffset(cycle, opts);
  const toMs = sec => nowMs + (sec - s) * 1000;
  const lead = lockLead(opts);
  const lockAt = fightStart - lead;
  const nextLock = len + fightOffset(cycle + 1, opts) - lead;
  const dl = dayLength(opts);
  const dayStart = (info.season - SEASON0) * dl;
  const fc = finaleCycle(info.season);
  return {
    ...info, phase: ph.kind, phaseName: ph.name, round: ph.round, rounds,
    phaseT, phaseLeft: ph.end - cycleT, cycleT, cycleLen: len, fightStart, fightT,
    bettingOpen: cycleT < lockAt,
    lockAt, lockLeft: cycleT < lockAt ? lockAt - cycleT : nextLock - cycleT,
    nextFightAt: cycleT < fightStart ? toMs(start + fightStart) : toMs(start + len + fightOffset(cycle + 1, opts)),
    cycleStartAt: toMs(start),
    phases: tbl,
    seasonStartAt: toMs(dayStart), seasonEndsAt: toMs(dayStart + dl), dayT: s - dayStart,
    finaleCycle: fc, finaleAt: toMs(fightStartSec(fc, opts)),
  };
}

// ---------------------------------------------------------------- matchmaking (v4)
export const RIVALS = [
  ['haymaker', 'scrapheap'], ['mantis', 'knotwork'], ['brickhouse', 'gridlock'], ['vortex', 'temple'],
  ['glitch', 'ricochet'], ['zephyr', 'vortex'], ['sovereign', 'vortex'], ['ricochet', 'haymaker'],
  ['brickhouse', 'mantis'], ['glitch', 'zephyr'],
  ['lotus', 'razorfan'], ['lotus', 'mantis'], ['razorfan', 'zephyr'], ['razorfan', 'haymaker'],
  // v4 rookies
  ['jackpot', 'ricochet'], ['jackpot', 'razorfan'], ['nullset', 'glitch'], ['relic', 'brickhouse'], ['relic', 'sovereign'],
  ['kestrel', 'zephyr'], ['prototype', 'sovereign'], ['prototype', 'kestrel'], ['monsoon', 'temple'], ['monsoon', 'vortex'],
  ['tendril', 'mantis'], ['tendril', 'knotwork'], ['cinder', 'lotus'], ['cinder', 'razorfan'], ['grindstone', 'scrapheap'],
  ['grindstone', 'gridlock'], ['volta', 'ricochet'], ['volta', 'jackpot'], ['nullset', 'sovereign'],
];
const RIVAL = {};
for (const [a, b] of RIVALS) { RIVAL[a + ':' + b] = 1; RIVAL[b + ':' + a] = 1; }
export const isRival = (a, b) => !!RIVAL[a + ':' + b];

// ctx = { order: [ids by standings rank, best first], champion, prevLast: [ids in the previous card's last bout] | null,
//         met(a, b) -> bool (already met this season), rookie(id) -> bool (no fights yet) }
// returns [{ red, blue, title, main, finale }] × 12 (regular block) or × 1 (finale block). red = the better-ranked fighter.
export function buildCard(block, ctx) {
  const order = ctx.order, ch = ctx.champion;
  const rank = {}; order.forEach((id, i) => { rank[id] = i; });
  const mk = (a, b, kind) => {
    const red = rank[a] <= rank[b] ? a : b, blue = red === a ? b : a;
    return { red, blue, title: kind === 'finale', main: kind === 'main', finale: kind === 'finale' };
  };
  if (isFinaleBlock(block)) {
    const con = order.find(id => id !== ch);
    return [mk(ch, con, 'finale')];
  }
  const r = new Rng('ais-card:v4:' + block);
  const met = ctx.met || (() => false);
  const rookie = ctx.rookie || (() => false);
  const half = order.length / 2;
  const okRookie = (a, b) => !(rookie(a) && !rookie(b) && rank[b] < half) && !(rookie(b) && !rookie(a) && rank[a] < half);
  const banned = {};
  for (const id of ctx.prevLast || []) banned[id] = 1;
  // main event: the top two available (skipping season rematches / rookie mismatches when possible)
  const avail = order.filter(id => !banned[id]);
  let ma = avail[0], mb = null;
  for (let k = 1; k < Math.min(avail.length, 7) && !mb; k++) if (!met(ma, avail[k]) && okRookie(ma, avail[k])) mb = avail[k];
  if (!mb) {
    // the top fighter has met everyone near him: try the next pair down
    for (let i = 1; i < Math.min(avail.length, 4) && !mb; i++) for (let k = i + 1; k < Math.min(avail.length, i + 6); k++) if (!met(avail[i], avail[k]) && okRookie(avail[i], avail[k])) { ma = avail[i]; mb = avail[k]; break; }
  }
  if (!mb) mb = avail[1];
  // the rest: several randomised greedy pairings by standings proximity; keep the best
  const rest = order.filter(id => id !== ma && id !== mb);
  const prox = [3, 2.4, 1.7, 1.1, 0.6, 0.3];
  let best = null, bestScore = Infinity;
  for (let attempt = 0; attempt < 14; attempt++) {
    const left = rest.slice(), pairs = [];
    let score = 0;
    while (left.length) {
      const ai = left.length > 2 ? r.weightedIndex([5, 1.2, 0.4].slice(0, left.length - 1)) : 0;
      const a = left.splice(ai, 1)[0];
      const cands = left.slice(0, 6);
      const w = cands.map((f, i) => prox[i] * (RIVAL[a + ':' + f] ? 1.8 : 1) * (met(a, f) ? 0.01 : 1) * (okRookie(a, f) ? 1 : 0.01));
      const b = cands[r.weightedIndex(w)];
      left.splice(left.indexOf(b), 1);
      pairs.push([a, b]);
      score += (met(a, b) ? 100 : 0) + (okRookie(a, b) ? 0 : 60) + Math.abs(rank[a] - rank[b]);
    }
    if (score < bestScore) { bestScore = score; best = pairs; }
  }
  let rem = r.shuffle(best);
  // the last card of the day: the bottom pair fights last (the title contenders get the finale build-up to rest)
  if (mod(block, BLOCKS_PER_DAY) === CARDS_PER_DAY - 1) {
    let lo = 0;
    rem.forEach((p, i) => { if (Math.min(rank[p[0]], rank[p[1]]) > Math.min(rank[rem[lo][0]], rank[rem[lo][1]])) lo = i; });
    rem = rem.filter((_, i) => i !== lo).concat([rem[lo]]);
  }
  return [mk(ma, mb, 'main')].concat(rem.map(([a, b]) => mk(a, b, 'bout')));
}

// static (no career) schedule: base roster ranks and the roster champion; rookies = the new fighters
const STATIC_RANK = ROSTER.slice().sort((a, b) => a.rank - b.rank).map(f => f.id);
const STATIC_CH = (ROSTER.find(f => f.champion) || ROSTER[0]).id;
const staticMemo = new Map();
function staticCard(block) {
  if (staticMemo.has(block)) return staticMemo.get(block);
  const card = buildCard(block, { order: STATIC_RANK, champion: STATIC_CH, prevLast: null });
  if (staticMemo.size > 64) staticMemo.clear();
  staticMemo.set(block, card);
  return card;
}

// matchup(cycle, career?) -> { red, blue, title, main, finale, rounds, season, bout, slot, cardInDay, block, cycle, projected? }
// With a career (the Career for this cycle or any earlier one), the card comes from career.cardFor(block).
export function matchup(cycle, career) {
  const info = slotInfo(cycle);
  let m = null, projected = false;
  if (career && typeof career.cardFor === 'function' && cycle >= 0) {
    const card = career.cardFor(info.block);
    if (card) { m = card[info.slot]; projected = !!card.projected; }
  }
  if (!m) m = staticCard(info.block)[info.slot];
  const out = { red: m.red, blue: m.blue, ...info };
  if (projected) out.projected = true;
  return out;
}

/** the next n bouts from `cycle`; startsAt = wall time of each bout's round-1 bell (virtual clock aware) */
export function upcoming(cycle, n = 5, opts = {}, career) {
  const out = [];
  const now = opts.nowMs !== undefined ? opts.nowMs : Date.now();
  const vs = virtualSeconds(now, opts);
  for (let i = 0; i < n; i++) {
    const c = cycle + i;
    const m = matchup(c, career);
    m.startsAt = now + (fightStartSec(c, opts) - vs) * 1000;
    out.push(m);
  }
  return out;
}
