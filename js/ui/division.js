// The Division (CONTRACT-V4 §1–3, §6, §7): standings, season info, the archive, scorecards and the on-chain
// block. Everything here feature-detects the v4 SIM (career.standings / seasonInfo / archive, result.roundCards /
// judges) and the CHAIN reader (js/chain/reader.js fightRecord), and falls back to what v3 provides.
import { api, getState, virtualNowMs, fightStartMs, getFight, careerAt } from './api.js';
import { h, esc, fmtClock, cap, STYLE_LABEL, METHOD_LABEL, teamColor, ICON } from './util.js';

const tryc = (f, d = null) => { try { const v = f(); return v ?? d; } catch (e) { return d; } };
const isDec = (m) => ['DEC', 'SPLIT', 'DRAW'].includes(m);
export const JUDGES = ['Lin', 'Reyes', 'Okafor'];

/* ------------------------------ bout kinds ------------------------------ */
/** the season finale (the title fight at the end of the day)? v4: mu.finale; v3 has none */
export const isFinale = (mu) => !!(mu && (mu.finale || mu.kind === 'finale' || mu.titleFight));
/** a 5-round main event (slot 0 of a card) or the finale */
export const isMain = (mu) => !!(mu && (isFinale(mu) || mu.main || mu.kind === 'main' || (mu.main == null && mu.finale == null && mu.title)));
export const roundsOf = (mu) => mu?.rounds || (isMain(mu) ? 5 : 3);
/** the broadcast badge for a bout ('' for a regular 3-rounder) */
export function boutBadge(mu) {
  if (isFinale(mu)) return 'SEASON FINALE · TITLE FIGHT';
  if (isMain(mu)) return 'MAIN EVENT · 5 ROUNDS';
  return '';
}

/** "Season 2 · Bout 37" / "Season 2 · Finale" for a (v4 global) cycle; short: "S2 · B37" */
export function boutTxt(cycle, short = false) {
  const S = api.schedule;
  if (!S?.seasonOf || !S?.boutOf || cycle == null) return 'Bout #' + cycle;
  const se = S.seasonOf(cycle), b = S.boutOf(cycle), fin = S.isFinale?.(cycle);
  return short ? `S${se} · ${fin ? 'Finale' : 'B' + (b + 1)}` : `Season ${se} · ${fin ? 'Finale' : 'Bout ' + (b + 1)}`;
}

/* ------------------------------ rookies ------------------------------ */
/** a v4 newcomer: roster flag, or no season-1 record in the career */
export function isRookie(f, car = api.career) {
  if (!f) return false;
  if (f.rookie != null) return !!f.rookie;
  const s1 = car?.season1?.records;
  return !!(s1 && Object.keys(s1).length && !s1[f.id]);
}

/* ------------------------------ standings ------------------------------ */
const formOf = (b) => (Array.isArray(b?.form) ? b.form : String(b?.form || '').split('')).filter(x => /^[WLD]$/.test(x));
function streakStr(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') return v > 0 ? 'W' + v : v < 0 ? 'L' + (-v) : '';
  if (typeof v === 'object') return (v.type || v.kind || '').charAt(0).toUpperCase() + (v.n ?? v.count ?? '');
  return String(v);
}
export const streakVal = (s) => { const m = /^([WLD])(\d+)$/.exec(s || ''); return !m ? 0 : m[1] === 'W' ? +m[2] : m[1] === 'L' ? -m[2] : 0; };
function normRow(r, i, car) {
  const w = r.w ?? 0, l = r.l ?? 0, d = r.d ?? 0, n = w + l + d;
  const champId = car?.champion?.id ?? car?.champion;
  return {
    ...r, id: r.id, rank: r.rank ?? i + 1, prevRank: r.prevRank ?? null, w, l, d,
    pts: r.pts ?? (3 * ((r.ko ?? 0) + (r.sub ?? 0)) + 2 * (r.dec ?? 0) + d),
    winPct: r.winPct ?? (n ? (w + 0.5 * d) / n : 0), ko: r.ko ?? 0, sub: r.sub ?? 0, dec: r.dec ?? 0, koLosses: r.koLosses ?? null,
    streak: streakStr(r.streak), last5: (r.last5 || []).slice(0, 5), fights: r.fights ?? n,
    champion: r.champion ?? (champId != null && r.id === champId), contender: !!r.contender,
  };
}
/** career.standings() (v4) or a derived table from the v3 records/brains. Rows sorted by rank (1-based). */
export function standings(car = api.career) {
  const v4 = typeof car?.standings === 'function' ? tryc(() => car.standings()) : null;
  if (Array.isArray(v4) && v4.length) return v4.map((r, i) => normRow(r, i, car));
  const champId = car?.champion?.id ?? car?.champion ?? (api.ROSTER.find(f => f.champion) || {}).id;
  const rows = api.ROSTER.map(f => {
    const rec = car?.records?.[f.id] || (car ? { w: 0, l: 0, d: 0, ko: 0, sub: 0, dec: 0 } : f.record || {});
    const b = car?.brains?.[f.id];
    const form = formOf(b);
    // brain.form: newest first per SIM-API v2
    return normRow({ id: f.id, ...rec, streak: b?.streak, last5: form.slice(0, 5) }, 0, car);
  });
  const fin = (r) => r.ko + r.sub;
  rows.sort((a, b) => b.pts - a.pts || b.winPct - a.winPct || fin(b) - fin(a) || a.l - b.l || (api.getFighter(a.id)?.rank ?? 99) - (api.getFighter(b.id)?.rank ?? 99));
  rows.forEach((r, i) => { r.rank = i + 1; r.champion = r.id === champId; });
  const con = rows.find(r => !r.champion); if (con) con.contender = true;
  return rows;
}
export function standingFor(id, car = api.career) {
  const t = standings(car); return t.find(r => r.id === id) || null;
}
/** "9-2" (+ "-1" draws) */
export const wld = (r) => r ? `${r.w}-${r.l}${r.d ? '-' + r.d : ''}` : '0-0';

/* ------------------------------ season info ------------------------------ */
const DAY = 86400000;
/** career.seasonInfo() (v4) merged with the schedule state (v4 getState: season, seasonStartAt/EndsAt, finaleCycle/At,
 *  all wall-clock ms on the (possibly virtual) dev clock); a derived UTC-day season otherwise */
export function seasonInfo(car = api.career) {
  const v4 = typeof car?.seasonInfo === 'function' ? tryc(() => car.seasonInfo()) : null;
  const vnow = virtualNowMs(), now = Date.now();
  const s = tryc(() => getState()) || {};
  const champId = car?.champion?.id ?? car?.champion ?? null;
  const info = {
    season: s.season ?? api.SEASON ?? 2, boutsPlayed: Math.max(0, s.bout ?? s.cycle ?? 0), boutsTotal: null, finaleCycle: s.finaleCycle ?? null,
    champion: champId, titleHistory: car?.titleHistory || [], derived: !v4, ...(v4 || {}),
  };
  if (info.champion && typeof info.champion === 'object') info.champion = info.champion.id;
  // the career's numbers can lag the clock by a fight; the schedule's season wins for the header
  if (s.season != null) info.season = s.season;
  if (s.bout != null && (info.boutsPlayed == null || info.boutsPlayed < s.bout)) info.boutsPlayed = s.bout;
  // wall-clock times: from the schedule state when it has them (virtual-clock aware), else the career's (real ms)
  const ms = (v) => (v != null && v < 1e11 ? v * 1000 : v);
  const shift = now - vnow; // real career times → the dev clock
  info.startsAt = s.seasonStartAt ?? (info.startsAt != null ? ms(info.startsAt) + shift : Math.floor(vnow / DAY) * DAY + shift);
  info.endsAt = s.seasonEndsAt ?? (info.endsAt != null ? ms(info.endsAt) + shift : info.startsAt + DAY);
  const fc = info.finaleCycle ?? s.finaleCycle;
  info.finaleInMs = fc != null ? fightStartMs(fc) - now : s.finaleAt != null ? s.finaleAt - now : info.finaleAt != null ? ms(info.finaleAt) + shift - now : null;
  info.endsInMs = info.endsAt - now;
  info.dayFrac = Math.max(0, Math.min(1, (now - info.startsAt) / (info.endsAt - info.startsAt || DAY)));
  return info;
}
/** career.archive() (v4) or season 1 from the frozen season-1 data */
export function seasonArchive(car = api.career) {
  const v4 = typeof car?.archive === 'function' ? tryc(() => car.archive()) : null;
  const list = Array.isArray(v4) ? v4.slice().sort((a, b) => b.season - a.season) : [];
  const s1 = car?.season1; if (!s1 || list.some(x => x.season === 1)) return list;
  const recs = s1.records || {};
  const pct = (r) => { const n = (r.w || 0) + (r.l || 0) + (r.d || 0); return n ? ((r.w || 0) + 0.5 * (r.d || 0)) / n : 0; };
  const table = Object.keys(recs).filter(id => api.getFighter(id)).map(id => ({ id, ...recs[id], winPct: pct(recs[id]) }))
    .sort((a, b) => (a.id === s1.champion ? -1 : b.id === s1.champion ? 1 : b.winPct - a.winPct || (b.w || 0) - (a.w || 0)))
    .map((r, i) => ({ ...r, rank: i + 1, champion: r.id === s1.champion }));
  return [...list, { season: 1, champion: s1.champion, finaleResult: null, table, titleHistory: s1.titleHistory || [], legacy: true, bouts: s1.lastCycle != null ? s1.lastCycle + 1 : null }];
}

/* ------------------------------ scorecards ------------------------------ */
/** round cards [[ [r,b] ×3 ] × rounds] from a result (v4 result.roundCards), or null */
export function roundCardsOf(R) {
  const rc = R?.roundCards;
  if (!Array.isArray(rc) || !rc.length) return null;
  if (Array.isArray(rc[0]) && Array.isArray(rc[0][0])) return rc; // [round][judge][corner]
  return null;
}
/** normalised fighter stats (engine stats or a career summary's) */
export function statsOf(s) {
  if (!s) return null;
  return {
    sigLanded: s.sigLanded ?? s.sig ?? 0, sigAtt: s.sigAtt ?? 0, head: s.headLanded ?? s.head ?? null, body: s.bodyLanded ?? s.body ?? null, legs: s.legLanded ?? s.legs ?? null,
    kd: s.kdown ?? s.kd ?? 0, td: s.td ?? 0, tdAtt: s.tdAtt ?? 0, subAtt: s.subAtt ?? null, ctrl: s.ctrlSecs ?? s.ctrl ?? 0,
  };
}
/**
 * A full scorecard block. x = { cycle, season, red, blue (fighter objects), result, rounds, stats: [s0, s1] | null, mu? }
 * Returns an element; the ON-CHAIN block fills in asynchronously.
 */
export function scorecardEl(x, opts = {}) {
  const R = x.result || {}, N = x.rounds || R.rounds || 3, F = [x.red, x.blue];
  const nm = (i) => esc(F[i]?.name || (i ? 'BLUE' : 'RED'));
  const judges = (Array.isArray(R.judges) && R.judges.length === 3 ? R.judges : JUDGES);
  const rc = roundCardsOf(R);
  const tot = R.scorecards || (rc ? [0, 1, 2].map(j => rc.reduce((a, r) => [a[0] + (r[j]?.[0] ?? 0), a[1] + (r[j]?.[1] ?? 0)], [0, 0])) : null);
  const W = R.winner == null ? null : F[R.winner];
  const how = isDec(R.method) ? (R.detail || METHOD_LABEL[R.method]) : `${R.method === 'SUB' ? 'Submission' : R.method}${R.detail ? ' · ' + R.detail : ''}`;
  const when = isDec(R.method) ? `After ${N} rounds` : `Round ${R.round} of ${N} · ${fmtClock(R.time)}`;
  const el = h('div.sc');
  el.style.setProperty('--c0', '#ff4d5e'); el.style.setProperty('--c1', '#3d8bff'); // corner colours (team colours can be near-identical)
  const cell = (c) => { if (!c) return '<td class="r dim">—</td>'; const w = c[0] > c[1] ? 0 : c[1] > c[0] ? 1 : -1; return `<td class="r num sc-c ${w < 0 ? 'ev' : 'w' + w}">${c[0]}–${c[1]}</td>`; };
  const cardFor = (t) => !t ? '' : t[0] > t[1] ? nm(0) : t[1] > t[0] ? nm(1) : 'EVEN';
  const cfw = (t, j) => { if (!t) return -1; if (t[0] !== t[1]) return t[0] > t[1] ? 0 : 1; const c = R.cardWinners?.[j]; return c == null ? -1 : c; };
  const scored = rc ? rc.length : (isDec(R.method) ? N : Math.max(0, (R.round || 1) - 1));
  let tableHtml;
  if (rc) {
    tableHtml = `<table class="tbl sc-tbl"><thead><tr><th>Round</th>${judges.map(j => `<th class="r">${esc(j)}</th>`).join('')}</tr></thead><tbody>
      ${rc.map((r, i) => `<tr><td><b>R${i + 1}</b></td>${[0, 1, 2].map(j => cell(r[j])).join('')}</tr>`).join('')}
      ${!isDec(R.method) && rc.length < N ? `<tr class="sc-stop"><td><b>R${R.round}</b></td><td colspan="3" class="muted">Stopped at ${fmtClock(R.time)}: ${esc(how)}</td></tr>` : ''}
      </tbody>${tot ? `<tfoot><tr><td><b>Total</b></td>${tot.map((t) => cell(t)).join('')}</tr></tfoot>` : ''}</table>`;
  } else if (tot && scored > 0) {
    tableHtml = `<table class="tbl sc-tbl"><thead><tr><th>${scored} round${scored > 1 ? 's' : ''} scored</th>${judges.map(j => `<th class="r">${esc(j)}</th>`).join('')}</tr></thead><tbody><tr><td><b>Total</b></td>${tot.map(t => cell(t)).join('')}</tr></tbody></table>
      <div class="sc-note dim">Round-by-round cards are recorded from the season-4 rules on (v4 sim).</div>`;
  } else tableHtml = `<div class="sc-note muted">${R.round === 1 && !isDec(R.method) ? 'Finished inside the first round: no rounds went to the judges.' : 'No judges\' cards for this fight.'}</div>`;
  const judgesHtml = tot && scored > 0 ? `<div class="sc-judges">${judges.map((j, k) => { const t = tot[k], w = cfw(t, k); return `<div class="sj ${w < 0 ? '' : 'w' + w}"><small>${esc(j)}</small><b class="num">${t ? `${t[0]}–${t[1]}` : '—'}</b><span>${w < 0 ? 'Even' : (w ? nm(1) : nm(0))}</span></div>`; }).join('')}</div>` : '';
  const S = Array.isArray(x.stats) ? x.stats.map(statsOf) : null;
  const statRow = (l, a, b, la, lb) => { const t = (a || 0) + (b || 0) || 1; return `<div class="ss-row"><span class="num">${la ?? a}</span><span class="ss-l">${l}</span><span class="num">${lb ?? b}</span><div class="ss-bar"><i class="c0" style="width:${(a / t) * 50}%"></i><i class="c1" style="width:${(b / t) * 50}%"></i></div></div>`; };
  const statsHtml = S && S[0] && S[1] ? `<div class="sc-stats">
      ${statRow('Sig. strikes', S[0].sigLanded, S[1].sigLanded, `${S[0].sigLanded}/${S[0].sigAtt}`, `${S[1].sigLanded}/${S[1].sigAtt}`)}
      ${S[0].head != null ? statRow('Head / body / legs', S[0].sigLanded, S[1].sigLanded, `${S[0].head}/${S[0].body}/${S[0].legs}`, `${S[1].head}/${S[1].body}/${S[1].legs}`) : ''}
      ${statRow('Knockdowns', S[0].kd, S[1].kd)}
      ${statRow('Takedowns', S[0].td, S[1].td, `${S[0].td}/${S[0].tdAtt}`, `${S[1].td}/${S[1].tdAtt}`)}
      ${S[0].subAtt != null ? statRow('Sub attempts', S[0].subAtt, S[1].subAtt) : ''}
      ${statRow('Control', S[0].ctrl, S[1].ctrl, fmtClock(S[0].ctrl), fmtClock(S[1].ctrl))}</div>` : '';
  el.innerHTML = `
    <div class="sc-head">
      <div class="sc-res"><span class="meth m-${esc(R.method)}">${esc(R.method || '')}</span><b>${W ? esc(W.name) + ' wins' : 'Draw'}</b><span class="muted">${esc(how)} · ${esc(when)}</span></div>
      <div class="sc-names"><span class="c0">${nm(0)}</span><i>vs</i><span class="c1">${nm(1)}</span></div>
    </div>
    <div class="sc-grid">
      <div class="sc-cards"><div class="sc-t">Judges' scorecards <small>10-point must</small></div>${judgesHtml}${tableHtml}</div>
      ${statsHtml ? `<div class="sc-st"><div class="sc-t">Key stats <small><span class="c0">${nm(0)}</span> · <span class="c1">${nm(1)}</span></small></div>${statsHtml}</div>` : ''}
    </div>
    ${opts.noChain ? '' : '<div class="oc"></div>'}`;
  if (!opts.noChain) fillChain(el.querySelector('.oc'), x);
  return el;
}

/* ------------------------------ on-chain (§7) ------------------------------ */
let readerP = null;
/** js/chain/reader.js (CHAIN agent), or null when it isn't there */
export function chainReader() {
  if (!readerP) readerP = import('../chain/reader.js').then(m => (typeof m?.fightRecord === 'function' ? m : null)).catch(() => null);
  return readerP;
}
const near = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.051 : String(a) === String(b));
/** compare an on-chain record with the local fight: { ok, checked, bad: [labels] } (only fields the record carries) */
export function compareRecord(rec, x) {
  const out = { checked: 0, bad: [] };
  if (!rec || typeof rec !== 'object') return { ...out, ok: null };
  const R = x.result || {}, RR = rec.result && typeof rec.result === 'object' ? rec.result : rec;
  const chk = (label, a, b) => { if (a === undefined || b === undefined) return; out.checked++; if (!near(a, b)) out.bad.push(label); };
  chk('winner', RR.winner, R.winner); chk('method', RR.method, R.method); chk('round', RR.round, R.round); chk('time', RR.time, R.time);
  const rcA = RR.roundCards ?? rec.roundCards, rcB = R.roundCards;
  if (rcA !== undefined && rcB !== undefined) { out.checked++; if (JSON.stringify(rcA) !== JSON.stringify(rcB)) out.bad.push('scorecards'); }
  const sA = rec.stats, sB = x.stats;
  if (Array.isArray(sA) && Array.isArray(sB)) for (let i = 0; i < 2; i++) {
    const a = sA[i] || {}, b = { ...(sB[i] || {}), ...statsOf(sB[i]) };
    for (const k of Object.keys(a)) if (typeof a[k] === 'number' && typeof b[k] === 'number') chk(`${i ? 'blue' : 'red'} ${k}`, a[k], b[k]);
  }
  if (rec.sha256 && x.localHash) chk('sha256', rec.sha256, x.localHash);
  return { ...out, ok: out.checked ? out.bad.length === 0 : null };
}
export async function fillChain(el, x) {
  if (!el) return;
  const season = x.season ?? x.mu?.season ?? api.schedule?.seasonOf?.(x.cycle) ?? api.SEASON;
  const head = (st, cls) => `<div class="oc-h"><span class="oc-ico">${ICON.shield}</span><b>ON-CHAIN</b><span class="oc-st ${cls}">${st}</span>`;
  el.innerHTML = head('Checking Solana devnet…', 'pend') + '</div>';
  const pending = (msg = 'Pending') => { el.innerHTML = `${head(esc(msg), 'pend')}</div><div class="oc-b dim">The fight record (result, round-by-round cards and stats) is published to Solana devnet after the fight.</div>`; };
  const m = await chainReader();
  if (!m) { pending(); return; }
  let r = null;
  try { r = await m.fightRecord(season, x.cycle); } catch (e) { console.warn('[chain] fightRecord', e?.message || e); }
  if (!r || (!r.commitSig && !r.resultSig)) { pending(); return; }
  // ✓/✗: the on-chain RESULT vs this browser's own simulation (sha256 of the canonical summary, js/chain/record.js)
  let cmp = { ok: null, checked: 0, bad: [] };
  if (r.record) {
    try {
      const d = await getFight(x.cycle);
      const R = await import('../chain/record.js');
      const local = R.buildRecord(d.fight, { season, cycle: x.cycle, red: d.mu.red, blue: d.mu.blue, seed: d.seed, seedHash: d.hash });
      cmp = compareRecord(r.record, { result: d.fight.result, stats: d.fight.stats });
      if (r.record.totals && local.totals) for (let i = 0; i < 2; i++) for (const k of Object.keys(r.record.totals[i] || {})) { cmp.checked++; if (!near(r.record.totals[i][k], local.totals[i][k])) cmp.bad.push(`${i ? 'blue' : 'red'} ${k}`); }
      if (r.record.sha && local.sha) { cmp.checked++; if (r.record.sha !== local.sha) cmp.bad.push('sha256 of the fight summary'); }
      cmp.ok = cmp.checked ? cmp.bad.length === 0 : null;
    } catch (e) { console.warn('[chain] local compare', e?.message || e); cmp = compareRecord(r.record, x); }
  }
  const ok = cmp.ok;
  const link = (u, sig, l) => sig && u ? `<a class="oc-a" href="${esc(u)}" target="_blank" rel="noopener">${l} ↗</a>` : `<span class="dim">${l}: pending</span>`;
  el.innerHTML = `${head(r.resultSig ? (r.verified === false ? 'On Solana (devnet) · checks failed' : 'Verified on Solana (devnet)') : 'Committed on Solana (devnet) · result pending', r.resultSig && r.verified !== false ? 'ok' : 'pend')}
      ${r.resultSig && ok != null ? `<span class="oc-cmp ${ok ? 'ok' : 'bad'}" title="${ok ? `${cmp.checked} on-chain values match this browser's simulation` : 'Differs: ' + esc(cmp.bad.join(', '))}">${ok ? '✓ matches the local sim' : '✗ differs from the local sim'}</span>` : ''}</div>
    <div class="oc-b">${link(r.explorer?.commit, r.commitSig, 'Commit')}${link(r.explorer?.result, r.resultSig, 'Result')}${r.resultSig && ok === false && cmp.bad.length ? `<span class="red">Differs: ${esc(cmp.bad.slice(0, 6).join(', '))}</span>` : r.resultSig && cmp.checked ? `<span class="dim">${cmp.checked} values checked, incl. the sha256</span>` : ''}${(r.problems || []).length ? `<span class="dim">${esc(r.problems.join('; '))}</span>` : ''}</div>`;
}

/* ------------------------------ scorecard data for a past bout ------------------------------ */
/** everything a scorecard needs for a bout: from a career summary when it has the cards, else re-simulated */
export async function boutCard(cycle, summary = null) {
  const R0 = summary?.raw?.result && typeof summary.raw.result === 'object' ? summary.raw.result : null;
  if (summary && (summary.raw?.roundCards || R0?.roundCards) && summary.raw?.stats && Array.isArray(summary.raw.stats)) {
    const raw = summary.raw;
    return { cycle, season: summary.season, red: api.getFighter(summary.red), blue: api.getFighter(summary.blue), rounds: summary.rounds,
      result: { winner: summary.winner, method: summary.method, round: summary.round, time: summary.time, detail: summary.detail, roundCards: raw.roundCards ?? R0?.roundCards, judges: raw.judges ?? R0?.judges, scorecards: raw.scorecards ?? R0?.scorecards },
      stats: raw.stats };
  }
  const d = await getFight(cycle);
  return { cycle, season: d.mu?.season ?? summary?.season, red: d.red, blue: d.blue, rounds: d.rounds, result: d.fight.result, stats: d.fight.stats, fight: d.fight, mu: d.mu };
}
export { careerAt };
