// The ONE place that turns a bout (getFight(cycle) data) into buildScript's options, shared by the site
// (js/ui/live.js) and the server voice renderer (tools/voice/render.mjs), so both build EXACTLY the same script.
// If you add a buildScript option (e.g. the coach's plan), add it here, never at a call site: the server's clips
// are matched to the page's script by hash, and any drift silently drops the page back to Web Speech.
import { api, breakSecs, roundSecs, clockOpts, getFight, mySummary, normSummary } from '../ui/api.js';
import { fotdPick } from './show.js';
import { standings, isFinale, isMain } from '../ui/division.js';

/** the division context of a bout: both fighters' standings rows (career before the fight) + what's at stake */
export function divOf(d) {
  if (d._div) return d._div;
  let table = [];
  try { table = d.car ? standings(d.car) : []; } catch (e) { table = []; }
  const rows = [d.red?.id, d.blue?.id].map(id => table.find(r => r.id === id) || null);
  const fin = isFinale(d.mu);
  const stakes = rows.map((x, i) => {
    if (!x) return '';
    if (fin) return x.champion ? 'he defends the belt in the Season Finale' : 'win this and he is the new champion';
    if (x.champion) return 'the belt is not on the line here, but the table is';
    const o = rows[1 - i];
    if (x.rank <= 2) return 'win this and he stays in the finale spot';
    if (x.rank <= 4) return 'win this and he is right in the title picture';
    if (o && o.rank < x.rank) return `a win over the number ${o.rank} would move him up the table`;
    return 'every point counts on the road to the finale';
  });
  return (d._div = { table, rows, stakes });
}

const isDec = (r) => ['DEC', 'SPLIT', 'DRAW'].includes(r?.method);
/** buildScript(d.fight, d.red, d.blue, scriptOpts(d)) */
export function scriptOpts(d) {
  const dv = divOf(d);
  return { breakLen: breakSecs(), roundSecs: roundSecs(d.fight), title: isFinale(d.mu), main: isMain(d.mu), announceDelay: isDec(d.fight.result) ? 10 : 3.5, standings: dv.rows, stakes: dv.stakes };
}

/* ============================== the SHOW script's inputs (CONTRACT-V7 §B3) ============================== */
const tryc = (f) => { try { return f(); } catch (e) { return null; } };
/** the career storylines of a bout for the show (brains, last fights, head to head, storylines, coach plans) */
export function showInfo(d) {
  if (d._showInfo) return d._showInfo;
  const car = d.car, ids = [d.red.id, d.blue.id];
  const brains = ids.map(id => car?.brains?.[id] || null);
  const last = ids.map((id, i) => { const sm = tryc(() => car?.lastFight?.(id)) || brains[i]?.history?.[0]; return sm ? mySummary(sm, id) : null; });
  let h2h = null; const raw = tryc(() => car?.h2h?.(ids[0], ids[1]));
  if (raw) {
    const fights = (Array.isArray(raw) ? raw : raw.fights || raw.history || raw.bouts || []).map(x => normSummary(x)).filter(Boolean);
    const won = (id) => fights.filter(x => x.winner != null && (x.winner ? x.blue : x.red) === id).length;
    const meetings = raw.meetings ?? raw.n ?? fights.length;
    h2h = { meetings, a: raw.a ?? raw.redWins ?? raw.w ?? raw[ids[0]] ?? won(ids[0]), b: raw.b ?? raw.blueWins ?? raw.l ?? raw[ids[1]] ?? won(ids[1]), draws: raw.draws ?? raw.d ?? 0, fights };
    if (!h2h.meetings) h2h = { meetings: 0, a: 0, b: 0, draws: 0, fights: [] };
  } else if (brains[0]?.dossiers?.[ids[1]]) { const dd = brains[0].dossiers[ids[1]]; h2h = { meetings: dd.meetings || 0, a: dd.w || 0, b: dd.l || 0, draws: Math.max(0, (dd.meetings || 0) - (dd.w || 0) - (dd.l || 0)), fights: [] }; }
  const storylines = tryc(() => car?.storylines?.(ids[0], ids[1])) || [];
  return (d._showInfo = { coach: d.coach ? [d.coach.red, d.coach.blue] : null, brains, last, h2h, storylines });
}
const nameOf = (id) => api.getFighter(id)?.name || String(id || '').toUpperCase();
const idOf = (x) => (x && typeof x === 'object' ? x.id : x);
/** the division table after this result (the next bout's career has it), for the post-fight 'table' segment */
export function tableAfter(d, next) {
  const R = d.fight.result, w = R.winner;
  const table = (next && next.mu?.season === d.mu?.season ? divOf(next).table : null) || divOf(d).table;
  return { table, winnerId: w == null ? null : (w ? d.blue : d.red).id, loserId: w == null ? null : (w ? d.red : d.blue).id };
}
/** the season wrap after the finale: the champion, the final table (the career after the finale has it archived) */
export function wrapAfter(d, next) {
  const R = d.fight.result, w = R.winner, W = w == null ? null : w ? d.blue : d.red;
  const dv = divOf(d), oldCh = dv.table.find(x => x.champion)?.id ?? (d.red.champion ? d.red.id : d.blue.champion ? d.blue.id : null);
  let champ = W && (W.id !== oldCh) ? W.id : oldCh ?? W?.id ?? null;
  const wrap = { result: R, champion: champ, changed: !!(W && oldCh && W.id !== oldCh), table: dv.table.map(r => ({ ...r, champion: r.id === champ })), season: d.mu.season ?? api.SEASON };
  const car = next?.car;
  if (car) {
    const S = wrap.season;
    let t = tryc(() => (typeof car.standings === 'function' ? car.standings(S) : null));
    if (!Array.isArray(t) || !t.length) { const a = tryc(() => (typeof car.archive === 'function' ? car.archive() : []).find(x => x.season === S)); t = a?.table || null; if (a?.champion) wrap.champion = a.champion?.id ?? a.champion; }
    if (Array.isArray(t) && t.length) wrap.table = t.map((r, i) => ({ ...r, rank: r.rank ?? i + 1, champion: r.id === wrap.champion }));
  }
  return { wrap, champion: api.getFighter(wrap.champion), table: wrap.table, result: R, changed: wrap.changed, season: wrap.season };
}
/** the schedule's phase lengths for a bout (honours the dev clock, so ?fast pages build a ?fast show) */
export function showLens(d) {
  const rounds = d.rounds || d.fight.rounds || (isMain(d.mu) ? 5 : 3), fin = isFinale(d.mu);
  const T = tryc(() => api.schedule.phaseTable(clockOpts(), rounds, fin)) || [];
  const len = (k, dflt) => T.find(p => p.kind === k)?.len ?? dflt;
  const lens = { show: fin ? len('finale_show', 200) : 0, preview: len('preview', 90), walkout: len('walkout', 60), wrap: fin ? len('season_wrap', 90) : 0 };
  const cycleLen = T.length ? T[T.length - 1].end : lens.show + lens.preview + lens.walkout + rounds * roundSecs(d.fight) + (rounds - 1) * breakSecs() + 30 + lens.wrap;
  return { lens, cycleLen, fightStart: lens.show + lens.preview + lens.walkout, rounds };
}
/** buildShowScript(d, await showOpts(d)): everything the show talks about, from known data. Waits for the NEXT bout
 *  (its backstage + the table after this result live in this bout's post-fight show); `next` may be passed in. */
export async function showOpts(d, next) {
  if (next === undefined) next = await getFight(d.cycle + 1).catch(() => null);
  const L = showLens(d);
  const fp = fotdPick(d);
  let fotd = null;
  if (fp) { const ids = [idOf(fp.red), idOf(fp.blue)], w = fp.winner; fotd = { fotd: fp, winner: w == null ? null : nameOf(ids[w]), loser: w == null ? null : nameOf(ids[1 - w]) }; }
  return {
    ...L, breakLen: breakSecs(), roundSecs: roundSecs(d.fight), title: isFinale(d.mu), main: isMain(d.mu), finale: isFinale(d.mu),
    div: divOf(d), info: showInfo(d), nameOf,
    next: next ? { cycle: next.cycle, red: next.red, blue: next.blue, title: isFinale(next.mu), main: isMain(next.mu), div: divOf(next), info: showInfo(next) } : null,
    table: tableAfter(d, next), wrap: isFinale(d.mu) ? wrapAfter(d, next) : null, fotd,
  };
}
/** the page's and the server's ONE way to combine the fight script and the show script (voice.load sorts the same way) */
export const mergeScripts = (fight, show) => [...(fight || []), ...(show || [])].sort((a, b) => a.pt - b.pt);
