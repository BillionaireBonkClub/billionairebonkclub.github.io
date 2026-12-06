// Shared bits of the tennis pages: names, chips, the scoreboard / feed / stats at a playback time (from the MatchData:
// nothing here ever looks past time t, so the live page can't show the future).
import { playerOf, nameOf, styleLabel } from '../../tennis/channel/sim.js';
import { ROUND_LABEL, ROUND_OF } from '../../tennis/channel/schedule.js';
import { titleName } from '../../audio/tennis-script.js';
import { esc } from '../util.js';

export { nameOf, playerOf, styleLabel, titleName, ROUND_LABEL, ROUND_OF };
export const disp = (id) => titleName(nameOf(id));
export function chip(id, size = 18) {
  const p = playerOf(id); const c = p?.colours || {};
  return `<span class="tn-sw" style="width:${size}px;height:${size}px;--p:${c.primary || '#888'};--s:${c.secondary || '#333'};--a:${c.accent || '#fff'}" aria-hidden="true"></span>`;
}
export const plink = (id) => (id ? `<a class="tn-link" href="#/tennis/player/${esc(id)}">${chip(id, 14)}<b>${esc(disp(id))}</b></a>` : '<span class="muted">TBD</span>');
export const roundName = (k) => ROUND_LABEL[ROUND_OF(k)];
const PTS = ['0', '15', '30', '40'];

/* ---------------- time -> point ---------------- */
/** index (in md.points) of the last point whose rally has ENDED by time t (-1 = none), and the point in play at t */
export function pointAt(md, t) {
  const T = md.timeline || [];
  let lo = 0, hi = T.length - 1, done = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (T[m].t1 <= t) { done = m; lo = m + 1; } else hi = m - 1; }
  const nx = T[done + 1];
  return { done, live: nx && t >= nx.t0 - 0.01 ? done + 1 : -1, next: done + 1 };
}
const ix = (md, v) => (typeof v === 'number' ? v : md.players.indexOf(v));

/** the scoreboard at time t: { sets: [[a,b]...] (finished), games: [a,b], points: ['15','30'] | tiebreak numbers, server (0|1),
 *  tb, mtb, over, setN } */
export function scoreAt(md, t) {
  const P = md.points || [];
  const { done, next } = pointAt(md, t);
  const fin = [];
  // finished sets: last point of every set < the current set
  const by = new Map(); for (let j = 0; j <= done; j++) by.set(P[j].set, j);
  const curSet = done + 1 < P.length ? P[done + 1].set : (P[done]?.set ?? 1);
  for (const [s, j] of [...by.entries()].sort((a, b) => a[0] - b[0])) {
    if (s >= curSet && done + 1 < P.length) continue;
    const p = P[j], w = ix(md, p.winner);
    if (p.mtb) { const q = p.score_before.points.slice(); q[w]++; fin.push({ g: q, mtb: true }); }
    else { const g = p.score_before.games.slice(); g[w]++; fin.push({ g, tb: p.score_before.games[0] === 3 && p.score_before.games[1] === 3 }); }
  }
  if (next >= P.length) return { sets: fin, games: null, points: null, server: null, over: true, setN: fin.length };
  const p = P[next], sb = p.score_before, sv = ix(md, p.server);
  const points = p.tb || p.mtb ? sb.points.map(String) : sb.points.map(x => PTS[x] ?? String(x));
  return { sets: fin, games: p.mtb ? null : sb.games.slice(), points, server: sv, tb: !!p.tb, mtb: !!p.mtb, over: false, setN: p.set, big: p.mp ? 'MATCH POINT' : p.sp ? 'SET POINT' : p.bp ? 'BREAK POINT' : null };
}

/** live stats from the points finished by time t: per player { aces, dfs, fsIn, fs, fsWon, winners, ues, bpWon, bpChances, net, netWon, longest, pts } */
export function statsAt(md, t) {
  const Z = () => ({ aces: 0, dfs: 0, fsIn: 0, fs: 0, fsWon: 0, winners: 0, ues: 0, bpWon: 0, bpChances: 0, net: 0, netWon: 0, longest: 0, pts: 0, svPts: 0, svWon: 0 });
  const S = [Z(), Z()];
  const { done } = pointAt(md, t);
  for (let j = 0; j <= done; j++) {
    const p = md.points[j], sv = ix(md, p.server), w = ix(md, p.winner), rc = 1 - sv;
    S[w].pts++; S[sv].fs++; S[sv].svPts++; if (w === sv) S[sv].svWon++;
    const first = (p.serves || 1) === 1 && p.end !== 'double_fault';
    if (first) { S[sv].fsIn++; if (w === sv) S[sv].fsWon++; }
    if (p.end === 'ace') S[w].aces++;
    if (p.end === 'double_fault') S[sv].dfs++;
    if (p.end === 'winner') S[w].winners++;
    if (p.end === 'unforced') S[1 - w].ues++;
    if (p.bp) { S[rc].bpChances++; if (w === rc) S[rc].bpWon++; }
    for (const k of [0, 1]) if ((p.shots || []).some(s => ix(md, s.by) === k && (s.kind === 'volley' || s.kind === 'smash'))) { S[k].net++; if (w === k) S[k].netWon++; }
    const r = p.rally ?? (p.shots || []).length; for (const k of [0, 1]) S[k].longest = Math.max(S[k].longest, r);
  }
  return S;
}

/** the scoreboard HTML (two rows) */
export function scoreboardHTML(md, t, { title = '' } = {}) {
  const sc = scoreAt(md, t);
  const row = (k) => {
    const sets = sc.sets.map(x => `<span class="sb-set ${x.g[k] > x.g[1 - k] ? 'w' : ''}">${x.g[k]}${x.tb && x.g[k] < x.g[1 - k] ? '' : ''}</span>`).join('');
    const live = sc.over ? '' : `${sc.games ? `<span class="sb-g">${sc.games[k]}</span>` : ''}<span class="sb-p">${esc(sc.points[k])}</span>`;
    return `<div class="sb-r"><span class="sb-sv">${!sc.over && sc.server === k ? '●' : ''}</span>${chip(md.players[k], 12)}<b class="sb-n">${esc(disp(md.players[k]))}</b>${sets}${live}</div>`;
  };
  const tag = sc.over ? 'FINAL SCORE' : sc.mtb ? 'MATCH TIEBREAK' : sc.tb ? 'TIEBREAK' : `SET ${sc.setN}`;
  return `<div class="sb-h"><span>${esc(title)}</span><span class="sb-tag">${tag}</span>${sc.big ? `<span class="sb-big">${sc.big}</span>` : ''}</div>${row(0)}${row(1)}`;
}

export const THOUGHT_KIND = { plan: 'PLAN', read: 'READ', adapt: 'ADAPT', pressure: 'PRESSURE', serve: 'SERVE', fatigue: 'FATIGUE', momentum: 'MOMENTUM', react: 'REACT', reflect: 'REFLECT' };
/** the agent feed up to t (newest first, n items) */
export function feedItems(md, t, n = 16) {
  return (md.thoughts || []).filter(x => x.t <= t).slice(-n).reverse().map(x => ({ t: x.t, who: md.players[ix(md, x.player)], k: ix(md, x.player), kind: x.kind, text: x.text }));
}
export const fmtMS = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** the stats table HTML at t */
export function statsHTML(md, t) {
  const S = statsAt(md, t), a = S[0], b = S[1];
  const pc = (x, y) => (y ? Math.round(100 * x / y) + '%' : '—');
  const rows = [
    ['Aces', a.aces, b.aces], ['Double faults', a.dfs, b.dfs], ['1st serve in', pc(a.fsIn, a.fs), pc(b.fsIn, b.fs)], ['1st serve won', pc(a.fsWon, a.fsIn), pc(b.fsWon, b.fsIn)],
    ['Winners', a.winners, b.winners], ['Unforced errors', a.ues, b.ues], ['Break points won', `${a.bpWon}/${a.bpChances}`, `${b.bpWon}/${b.bpChances}`],
    ['Net points won', `${a.netWon}/${a.net}`, `${b.netWon}/${b.net}`], ['Points won', a.pts, b.pts],
  ];
  return `<table class="tbl tn-st"><thead><tr><th class="r">${esc(disp(md.players[0]))}</th><th></th><th>${esc(disp(md.players[1]))}</th></tr></thead><tbody>${rows.map(([l, x, y]) => `<tr><td class="r num">${x}</td><td class="tn-stl">${l}</td><td class="num">${y}</td></tr>`).join('')}</tbody></table>`;
}

/** the tale-of-the-tape HTML of two players (no result) */
export function tapeHTML(ids, { seeds = {}, ratings = {}, odds = null, form = {}, plans = {} } = {}) {
  const AT = [['serve', 'Serve'], ['return', 'Return'], ['fh', 'Forehand'], ['bh', 'Backhand'], ['volley', 'Volley'], ['movement', 'Movement'], ['stamina', 'Stamina'], ['mental', 'Nerve']];
  return `<div class="tn-tape">${ids.map((id, k) => {
    const p = playerOf(id) || {}, at = p.attrs || p.attributes || {};
    return `<div class="tnt-c tnt-${k}"><div class="tnt-n">${chip(id, 26)}<div><b class="disp">${esc(disp(id))}</b><small>${esc(p.nickname || '')}${p.origin ? ' · ' + esc(p.origin) : ''}</small></div></div>
      <dl><dt>Seed</dt><dd class="num">${seeds[id] || '—'}</dd><dt>Style</dt><dd>${esc(styleLabel(p.style))}</dd><dt>Plays</dt><dd>${p.hand === 'L' ? 'Left' : 'Right'}-handed${p.backhand ? `, ${p.backhand === 'one' || p.backhand === 1 ? 'one' : 'two'}-handed backhand` : ''}</dd>
      <dt>Rating</dt><dd class="num">${Math.round(ratings[id] ?? 1500)}</dd>${odds ? `<dt>Win chance</dt><dd class="num">${Math.round((odds[id] ?? 0.5) * 100)}%</dd>` : ''}${form[id] ? `<dt>Today</dt><dd>${esc(form[id])}</dd>` : ''}</dl>
      <div class="tnt-at">${AT.filter(([k2]) => at[k2] != null).map(([k2, l]) => `<div class="tnt-a"><span>${l}</span><i><b style="width:${Math.max(0, Math.min(100, at[k2]))}%"></b></i><em class="num">${at[k2]}</em></div>`).join('')}</div>
      ${plans[id] ? `<div class="tnt-plan"><small>Game plan (agent feed)</small>“${esc(plans[id])}”</div>` : ''}
      ${p.personality?.tagline ? `<div class="tnt-tag">${esc(p.personality.tagline)}</div>` : ''}</div>`;
  }).join('<div class="tnt-vs disp">VS</div>')}</div>`;
}
