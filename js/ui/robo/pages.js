// Robo Arena sub-pages: #/robo/standings, /results, /robots, /robot/<id>, /schedule, /leaderboard (all-time), /champions.
// v2 (RSHOW): all-time pages + the robot career page are built on RSIM's career API (/api/robo/career, docs/robo-api.md v2).
import { ROSTER } from '../../robo/roster.js';
import { BUILD_TEAMS } from '../../robo/teams.js';
import { METHOD_LABEL, teamLabel } from '../../robo/channel/markets.js';
import { keyOf, CHAMPIONSHIP_SLOT } from '../../robo/channel/schedule.js';
import { rstate, upcoming, slotStartAt } from './clock.js';
import { getCtx, getSeason, planOf, apiAvailable, careerOf } from './data.js';
import { podsOf, multiLabel } from './gfx.js';
import { ARCH_LABEL, MODE_LABEL, METHOD_SHORT, robotName, robotChip, robotLink, recStr, robotOf } from './common.js';
import { tagOf } from './glue.js';
import { h, esc, fmtClock, fmtTime, fmtInt } from '../util.js';

const TABS = [['standings', 'Season standings'], ['leaderboard', 'All-time'], ['champions', 'Champions'], ['results', 'Results'], ['robots', 'Robots'], ['schedule', 'Schedule']];
const tabs = (on) => `<nav class="rb-tabs" aria-label="Robo Arena pages">${TABS.map(([k, l]) => `<a class="chip ${k === on ? 'open' : ''}" href="#/robo/${k}">${l}</a>`).join('')}</nav>`;
const page = (app, on) => { app.innerHTML = ''; const d = h('div.page-enter.robo.rb-page'); app.append(d); if (on) d.dataset.tab = on; return d; };
const withTabs = (d, on, html) => { d.innerHTML = tabs(on) + html; };
const title = (kicker, t, sub) => `<div class="sec-title rb-sec"><div><div class="kicker">${kicker}</div><h1>${t}</h1></div>${sub ? `<p>${sub}</p>` : ''}</div>`;
const noApi = (what) => `<div class="card empty">${what} come from the channel server, which is not reachable from this page right now. ${apiAvailable() ? 'Try again in a minute.' : '(No API on this host.)'}</div>`;
function seasonPicker(cur, sel, base) {
  const opts = []; for (let s = cur; s >= Math.max(1, cur - 6); s--) opts.push(s);
  return `<div class="rb-seasons">${opts.map(s => `<a class="chip ${s === sel ? 'open' : ''}" href="${base}?s=${s}">Season ${s}${s === cur ? ' · live' : ''}</a>`).join('')}</div>`;
}
const curSeason = () => Math.max(1, rstate().season);
const pickSeason = (params) => { const c = curSeason(); const s = parseInt(params.get('s'), 10); return s >= 1 && s <= c ? s : c; };
function winnerOf(r) {
  if (r.method === 'DRAW' || !r.winners?.length) return '<span class="muted">Draw</span>';
  if (r.mode === '2v2') return esc(teamLabel(r, r.winnerTeam));
  return robotLink(r.winners[0]);
}

export async function pageStandings(app, { params }) {
  const d = page(app), cur = curSeason(), sel = pickSeason(params);
  d.innerHTML = tabs('standings') + title('Robo Arena', `Season ${sel} standings`, 'A season is one UTC day: 288 matches. Win 3 pts, draw 1, four-way runner-up 1. The last match of the day is the Championship between the top 4.') + seasonPicker(cur, sel, '#/robo/standings') + '<div class="rb-body"><div class="card empty">Loading the standings…</div></div>';
  const j = await getSeason(sel);
  const body = d.querySelector('.rb-body'); if (!d.isConnected) return;
  if (!j) { body.innerHTML = noApi('Standings'); return; }
  const S = j.standings, rt = j.finalRatings || {};
  const order = S.order.concat(ROSTER.map(r => r.id).filter(id => !S.order.includes(id)));
  body.innerHTML = `<div class="card"><table class="tbl rb-tbl"><thead><tr><th>#</th><th>Robot</th><th class="r">Fights</th><th class="r">W-L-D</th><th class="r">Pts</th><th class="r hide-sm">KO</th><th class="r hide-sm">Pit</th><th class="r hide-sm">Out</th><th class="r hide-sm">Judges</th><th class="r hide-sm">Dealt</th><th class="r hide-sm">Taken</th><th class="r">Rating</th></tr></thead><tbody>
    ${order.map((id, i) => { const r = S.robots[id]; return `<tr class="${i < 4 ? 'top4' : ''}"><td>${i < 3 ? `<span class="medal m${i}">${i + 1}</span>` : `<span class="rank-badge">${i + 1}</span>`}</td><td>${robotLink(id)}</td>
      <td class="r num">${r?.fights || 0}</td><td class="r num">${r ? recStr(r) : '0-0'}</td><td class="r num"><b>${r?.points || 0}</b></td>
      <td class="r num hide-sm">${r?.byMethod?.KO || 0}</td><td class="r num hide-sm">${r?.byMethod?.PIT || 0}</td><td class="r num hide-sm">${r?.byMethod?.OUT || 0}</td><td class="r num hide-sm">${r?.byMethod?.JUDGES || 0}</td>
      <td class="r num hide-sm">${fmtInt(r?.dealt || 0)}</td><td class="r num hide-sm">${fmtInt(r?.taken || 0)}</td><td class="r num">${Math.round(rt[id] ?? 1500)}</td></tr>`; }).join('')}
    </tbody></table></div><p class="muted rb-note">${j.done} match${j.done === 1 ? '' : 'es'} counted${j.over ? ' · season over' : ' · live: updates every match'}. Top 4 (highlighted) at the end of the day contest the Championship.</p>`;
}

export async function pageResults(app, { params }) {
  const d = page(app), cur = curSeason(), sel = pickSeason(params);
  d.innerHTML = tabs('results') + title('Robo Arena', `Season ${sel} results`, 'Every finished match, newest first. Each result is the deterministic simulation of its public seed.') + seasonPicker(cur, sel, '#/robo/results') + '<div class="rb-body"><div class="card empty">Loading results…</div></div>';
  const j = await getSeason(sel);
  const body = d.querySelector('.rb-body'); if (!d.isConnected) return;
  if (!j) { body.innerHTML = noApi('Results'); return; }
  const rows = j.results.slice().sort((a, b) => b.slot - a.slot);
  body.innerHTML = rows.length ? `<div class="card"><table class="tbl rb-tbl"><thead><tr><th>Match</th><th class="hide-sm">Time</th><th>Line-up</th><th>Winner</th><th>Method</th><th class="r hide-sm">Hash</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td class="num"><b>${esc(tagOf(r.key))}</b>${r.championship ? ' <span class="chip title">CHAMPIONSHIP</span>' : ''}<br><small class="muted">${esc(MODE_LABEL[r.mode])}</small></td>
      <td class="num hide-sm muted">${fmtTime(slotStartAt(r.slot + (sel - 1) * 288))}</td>
      <td class="rb-lu">${r.mode === '2v2' ? `${esc(teamLabel(r, 0))} <i>vs</i> ${esc(teamLabel(r, 1))}` : r.robots.map(id => esc(robotName(id))).join(' <i>vs</i> ')}</td>
      <td>${winnerOf(r)}</td><td>${esc(METHOD_SHORT[r.method] || r.method)} <small class="muted num">${fmtClock(r.time)}</small>${r.severs ? ` <span class="chip lost">${r.severs} cut</span>` : ''}</td>
      <td class="r hide-sm"><code class="rb-hash">${esc(String(r.hash).slice(0, 8))}</code></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">No finished matches in this season yet.</div>';
}

export async function pageRobots(app) {
  const d = page(app), cur = curSeason();
  d.innerHTML = tabs('robots') + title('Robo Arena', 'The robots', 'Twelve machines, twelve build crews. After every season each crew redesigns its robot from what went wrong.') + '<div class="rb-robots"></div>';
  const grid = d.querySelector('.rb-robots');
  const draw = (j) => {
    grid.innerHTML = ROSTER.map(r => {
      const rec = j?.standings?.robots?.[r.id], crew = BUILD_TEAMS[r.id];
      return `<a class="card rb-rc" href="#/robo/robot/${r.id}" style="--p:${r.colours.primary};--a:${r.colours.accent}">
        <div class="rb-rc-h">${robotChip(r.id, 40)}<div><b class="disp">${esc(r.name)}</b><small>${esc(r.nickname)}</small></div></div>
        <div class="rb-rc-a">${esc(ARCH_LABEL[r.archetype] || r.archetype)}${multiLabel(r.id) ? ` <em class="rb-multi">${esc(multiLabel(r.id))}</em>` : ''}</div>
        <div class="rb-rc-s"><span><small>Season ${cur}</small><b class="num">${rec ? recStr(rec) : '0-0'}</b></span><span><small>Points</small><b class="num">${rec?.points || 0}</b></span><span><small>Rating</small><b class="num">${Math.round(j?.finalRatings?.[r.id] ?? 1500)}</b></span></div>
        <div class="rb-rc-c">${esc(crew?.name || r.team)}</div></a>`;
    }).join('');
  };
  draw(null);
  const j = await getSeason(cur); if (d.isConnected && j) draw(j);
}

function buildRows(b) {
  const rows = [];
  if (b.chassis) rows.push(['Chassis', `${b.chassis.type} · ${(b.chassis.dims || []).map(x => x.toFixed(2)).join(' × ')} m`]);
  if (b.drive) rows.push(['Drive', `${b.drive.type}${b.drive.speed ? ` · ${b.drive.speed} m/s` : ''}${b.drive.turn ? ` · turn ${b.drive.turn}` : ''}`]);
  for (const w of b.weapons || []) rows.push(['Weapon', `${w.type}${w.rpm ? ` · ${w.rpm} rpm` : ''}${w.mass ? ` · ${w.mass} kg` : ''}${w.at ? ` · ${w.at}` : ''}`]);
  if (b.armour) rows.push(['Armour', `${b.armour.grade} · ${(b.armour.faces || []).join(', ')}`]);
  rows.push(['Self-righting', b.srimech ? 'yes' : b.invertible ? 'invertible' : 'no']);
  if (b.units > 1) rows.push(['Units', String(b.units)]);
  return rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
}

const pct = (x) => (x == null ? '—' : `${Math.round(x * (x <= 1 ? 100 : 1))}%`);
const lastN = (s) => String(s || '').split('').map(c => `<i class="rb-f f${c}">${c}</i>`).join('');
const streakTxt = (n) => (!n ? '—' : n > 0 ? `W${n}` : `L${-n}`);
const keyTag = (k) => { const m = /^r?(\d+)[:-](\d+)$/.exec(String(k || '')); return m ? tagOf(keyOf(+m[1], +m[2])) : esc(String(k || '')); };

/** #/robo/leaderboard: the all-time table (titles, wins, win %, Elo) + the hottest rivalries */
export async function pageLeaderboard(app) {
  const d = page(app, 'leaderboard');
  withTabs(d, 'leaderboard', title('Robo Arena', 'All-time leaderboard', 'Every finished match since the channel went live, across every season. Ranked by Championship titles, then wins, win rate and rating.') + '<div class="rb-body"><div class="card empty">Loading the record books…</div></div>');
  const j = await careerOf();
  const body = d.querySelector('.rb-body'); if (!d.isConnected) return;
  if (!j) { body.innerHTML = noApi('All-time records'); return; }
  const lb = j.leaderboard || [];
  body.innerHTML = `<div class="card"><table class="tbl rb-tbl rb-lb"><thead><tr><th>#</th><th>Robot</th><th class="r">Titles</th><th class="r hide-sm">Runner-up</th><th class="r">Fights</th><th class="r">W-L-D</th><th class="r">Win %</th><th class="r hide-sm">KO</th><th class="r hide-sm">Pit</th><th class="r hide-sm">Out</th><th class="r hide-sm">Parts cut</th><th class="r hide-sm">Streak</th><th class="r">Rating</th></tr></thead><tbody>
    ${lb.map(r => `<tr class="${r.rank <= 3 ? 'top4' : ''}"><td>${r.rank <= 3 ? `<span class="medal m${r.rank - 1}">${r.rank}</span>` : `<span class="rank-badge">${r.rank}</span>`}</td><td>${robotLink(r.id)}</td>
      <td class="r num"><b>${r.titles ? '🏆 ' + r.titles : '0'}</b></td><td class="r num hide-sm">${r.runnerUps || 0}</td><td class="r num">${r.fights}</td><td class="r num">${r.wins}-${r.losses}${r.draws ? '-' + r.draws : ''}</td>
      <td class="r num">${pct(r.winPct)}</td><td class="r num hide-sm">${r.ko}</td><td class="r num hide-sm">${r.pit}</td><td class="r num hide-sm">${r.out}</td><td class="r num hide-sm">${r.severs}</td>
      <td class="r num hide-sm">${esc(r.streak || '—')}</td><td class="r num"><b>${r.elo}</b><small class="muted"> · peak ${r.peakElo}</small></td></tr>`).join('')}
    </tbody></table></div>
    <div class="card"><div class="card-h"><h2>Rivalries</h2><span class="sub">The pairs with the most history</span></div><div class="card-b rb-rivs">
    ${(j.rivalries || []).length ? j.rivalries.map(rv => `<div class="rb-riv"><span>${robotLink(rv.a)}</span><b class="num disp">${rv.aWins}–${rv.bWins}</b><span>${robotLink(rv.b)}</span>
      <small class="muted">${rv.meetings} meetings${rv.draws ? ` · ${rv.draws} drawn` : ''}${rv.finals ? ` · ${rv.finals} in Championships` : ''}${rv.streak?.n >= 2 ? ` · ${esc(robotName(rv.streak.who))} has taken the last ${rv.streak.n}` : ''}</small></div>`).join('') : '<div class="muted">No rivalries yet: pairs need two meetings.</div>'}
    </div></div><p class="muted rb-note">${j.through ? `Counted through ${keyTag(j.through.key || `${j.through.season}:${j.through.slot}`)} · ${j.seasons} season${j.seasons === 1 ? '' : 's'}.` : ''}</p>`;
}

/** #/robo/champions: every daily Championship (the last match of each UTC day), newest first */
export async function pageChampions(app) {
  const d = page(app, 'champions');
  withTabs(d, 'champions', title('Robo Arena', 'Champions roll', 'The Championship is the last match of every UTC day: the top four of the season standings, one floor, one title.') + '<div class="rb-body"><div class="card empty">Loading the champions…</div></div>');
  const j = await careerOf();
  const body = d.querySelector('.rb-body'); if (!d.isConnected) return;
  if (!j) { body.innerHTML = noApi('The champions roll'); return; }
  const ch = j.champions || [];
  const count = {}; for (const c of ch) if (c.winner) count[c.winner] = (count[c.winner] || 0) + 1;
  const multi = Object.entries(count).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
  body.innerHTML = (ch.length ? `<div class="rb-champs">${ch.map((c, i) => { const r = robotOf(c.winner) || {}; const col = r.colours || {};
    return `<a class="card rb-champ ${i === 0 ? 'latest' : ''}" href="#/robo/robot/${esc(c.winner || '')}" style="--p:${col.primary || '#f2b705'};--a:${col.accent || '#fff'}">
      <div class="rb-ch-k">Season ${c.season}${i === 0 ? ' · reigning champion' : ''}</div>
      <div class="rb-ch-w">${robotChip(c.winner, 48)}<div><b class="disp">${esc(robotName(c.winner) || 'No champion (draw)')}</b><small>${esc(METHOD_SHORT[c.method] || c.method || '')}${c.time != null ? ' · ' + fmtClock(c.time) : ''}${count[c.winner] > 1 ? ` · ${count[c.winner]}× champion` : ''}</small></div></div>
      <div class="rb-ch-f"><small>Runner-up</small> ${esc(robotName(c.runnerUp) || '—')} <small>· Field</small> ${(c.field || []).map(id => esc(robotName(id))).join(', ')}</div></a>`; }).join('')}</div>`
    : '<div class="card empty">No Championship has been decided yet. The first one is the last match of the first full day.</div>')
    + (multi.length ? `<p class="muted rb-note">Multiple champions: ${multi.map(([id, n]) => `${esc(robotName(id))} ×${n}`).join(' · ')}</p>` : '');
}

/** #/robo/robot/<id>: the career page (all-time record, titles, rivalries, redesign history, driver memory) + this season */
export async function pageRobot(app, { arg }) {
  const r = robotOf(arg), d = page(app, 'robots');
  if (!r) { d.innerHTML = tabs('robots') + '<div class="card empty">Unknown robot. <a class="accent" href="#/robo/robots">All robots ›</a></div>'; return; }
  const cur = curSeason(), crew = BUILD_TEAMS[r.id];
  d.innerHTML = tabs('robots') + `<div class="rb-hero card" style="--p:${r.colours.primary};--s:${r.colours.secondary};--a:${r.colours.accent}">
      <div class="rb-hero-l">${robotChip(r.id, 72)}<div><div class="kicker">${esc(ARCH_LABEL[r.archetype] || r.archetype)}${multiLabel(r.id) ? ` <em class="rb-multi">${esc(multiLabel(r.id))}</em>` : ''}</div><h1 class="disp">${esc(r.name)}</h1><div class="muted">${esc(r.nickname)}</div></div>
      <div class="rb-hero-k rb-car-kpis"></div></div>
      <p class="rb-lore">${esc(r.lore)}</p><p class="muted">${esc(r.personality)}</p>${podsOf(r.id) > 1 ? `<p class="rb-note">One robot, ${podsOf(r.id)} pods (numbered 1 to ${podsOf(r.id)} on screen). It is out when two of its pods are out.</p>` : ''}</div>
    <div class="rb-2col">
      <div class="card"><div class="card-h"><h2>Career</h2><span class="sub">All seasons</span></div><div class="card-b rb-car">Loading…</div></div>
      <div class="card"><div class="card-h"><h2>Season ${cur}</h2></div><div class="card-b rb-rec">Loading…</div></div>
    </div>
    <div class="rb-2col">
      <div class="card"><div class="card-h"><h2>Rivalries</h2><span class="sub">Head to head</span></div><div class="card-b rb-h2h">Loading…</div></div>
      <div class="card"><div class="card-h"><h2>Driver memory</h2><span class="sub">What its AI driver remembers</span></div><div class="card-b rb-memo">Loading…</div></div>
    </div>
    <div class="rb-2col">
      <div class="card"><div class="card-h"><h2>Build crew</h2></div><div class="card-b"><b class="disp">${esc(crew?.name || r.team)}</b><div class="muted">Crew chief: ${esc(crew?.chief || '—')}</div><p>${esc(crew?.personality || '')}</p><dl class="rb-dl rb-build">Loading…</dl></div></div>
      <div class="card"><div class="card-h"><h2>Redesign history</h2></div><div class="card-b rb-hist">Loading…</div></div>
    </div>
    <div class="card"><div class="card-h"><h2>Best wins</h2><span class="sub">By the rating of the robot beaten</span></div><div class="rb-best"><div class="empty">Loading…</div></div></div>
    <div class="card"><div class="card-h"><h2>Recent fights</h2></div><div class="rb-recent"><div class="empty">Loading…</div></div></div>`;
  const q = (s) => d.querySelector(s);
  const [ctx, J, j] = await Promise.all([getCtx(cur).catch(() => null), careerOf(r.id), getSeason(cur)]);
  if (!d.isConnected) return;
  q('.rb-build').innerHTML = buildRows((ctx?.builds?.[r.id]) || r.build);
  const C = J?.robots?.[r.id] || null;
  // career
  if (!J) { q('.rb-car').innerHTML = noApi('Careers'); q('.rb-h2h').innerHTML = noApi('Rivalries'); q('.rb-memo').innerHTML = noApi('Driver memory'); }
  else if (!C) { q('.rb-car').innerHTML = '<div class="muted">No fights yet.</div>'; q('.rb-h2h').innerHTML = '<div class="muted">No meetings yet.</div>'; q('.rb-memo').innerHTML = '<div class="muted">Nothing to remember yet.</div>'; }
  else {
    const lbRow = (J.leaderboard || []).find(x => x.id === r.id);
    q('.rb-car-kpis').innerHTML = `<span><small>All-time</small><b class="num disp">${C.wins}-${C.losses}${C.draws ? '-' + C.draws : ''}</b></span><span><small>Titles</small><b class="num disp">${C.titles.length}</b></span><span><small>Rank</small><b class="num disp">#${lbRow?.rank ?? '—'}</b></span><span><small>Rating</small><b class="num disp">${Math.round(C.elo)}</b></span>`;
    const m = (o) => Object.entries(o || {}).map(([k, v]) => `${METHOD_SHORT[k] || k} ${v}`).join(' · ') || '—';
    q('.rb-car').innerHTML = `<div class="rb-kpis"><span><small>Fights</small><b class="num disp">${C.fights}</b></span><span><small>Win %</small><b class="num disp">${pct(C.winPct)}</b></span><span><small>Peak rating</small><b class="num disp">${Math.round(C.peakElo)}</b></span><span><small>Streak</small><b class="num disp">${streakTxt(C.streak?.cur)}</b></span></div>
      <div class="rb-last10">${lastN(C.last10)}</div>
      <dl class="rb-dl"><dt>Titles</dt><dd>${C.titles.length ? C.titles.map(s => `🏆 Season ${s}`).join(' · ') : '—'}</dd><dt>Runner-up</dt><dd>${C.runnerUps.length ? C.runnerUps.map(s => `Season ${s}`).join(' · ') : '—'}</dd><dt>Championships</dt><dd>${C.finals || 0} appearance${C.finals === 1 ? '' : 's'}</dd>
      <dt>Wins by</dt><dd>${m(C.byMethod)}</dd><dt>Losses by</dt><dd>${m(C.lossesBy)}</dd>
      <dt>Done to others</dt><dd>${C.inflicted.ko} KO · ${C.inflicted.pit} pitted · ${C.inflicted.out} out · ${C.inflicted.flips} flips · ${C.inflicted.severs} parts cut</dd>
      <dt>Suffered</dt><dd>${C.suffered.ko} KO · ${C.suffered.pit} pitted · ${C.suffered.out} out · ${C.suffered.flipped} flipped · ${C.suffered.partsLost} parts lost</dd>
      <dt>Damage</dt><dd>${fmtInt(C.dealt)} dealt · ${fmtInt(C.taken)} taken</dd><dt>Best streak</dt><dd>${C.streak?.bestWin || 0} wins · worst ${C.streak?.worstLoss || 0} losses</dd>
      <dt>Seasons</dt><dd>${Object.entries(C.seasons || {}).map(([s, x]) => `S${s}: ${x.w}-${x.l}${x.d ? '-' + x.d : ''}${x.rank ? ` (#${x.rank})` : ''}`).join(' · ') || '—'}</dd></dl>`;
    const H = C.detail?.h2h || {};
    const rows = Object.entries(H).sort((a, b) => b[1].m - a[1].m || (b[1].w - b[1].l) - (a[1].w - a[1].l));
    q('.rb-h2h').innerHTML = rows.length ? `<table class="tbl rb-tbl"><thead><tr><th>Opponent</th><th class="r">Met</th><th class="r">W-L-D</th><th class="hide-sm">Last meeting</th></tr></thead><tbody>${rows.map(([o, x]) => `<tr><td>${robotLink(o)}</td><td class="r num">${x.m}</td><td class="r num"><b>${x.w}-${x.l}${x.d ? '-' + x.d : ''}</b></td><td class="hide-sm muted">${x.last ? `${keyTag(x.last.key)} · ${x.last.winner ? (x.last.winner === r.id ? 'won' : 'lost') : 'draw'} · ${esc(METHOD_SHORT[x.last.method] || x.last.method || '')}` : '—'}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">No meetings yet.</div>';
    // driver memory: per opponent / archetype facts (what hurt it, what worked)
    const memLines = [];
    const sides = (o) => Object.entries(o || {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} on the ${k}`).join(', ');
    for (const [o, F] of Object.entries(C.detail?.memory || {})) {
      const bits = [];
      if (F.lostSide && sides(F.lostSide)) bits.push(`lost parts to it: ${sides(F.lostSide)}`);
      if (F.flippedBy) bits.push(`flipped ${F.flippedBy}×`); if (F.pittedBy) bits.push(`pitted ${F.pittedBy}×`); if (F.koBy) bits.push(`KO'd ${F.koBy}×`);
      if (F.beatBy && Object.values(F.beatBy).some(Boolean)) bits.push(`beat it by ${Object.entries(F.beatBy).filter(([, n]) => n).map(([k, n]) => `${METHOD_SHORT[k] || k}${n > 1 ? ' ×' + n : ''}`).join(', ')}`);
      if (bits.length) memLines.push(`<li><b>vs ${esc(robotName(o))}</b> (${F.w}-${F.l}${F.d ? '-' + F.d : ''}): ${esc(bits.join('; '))}</li>`);
    }
    for (const [a, F] of Object.entries(C.detail?.arch || {})) if (F.m >= 3) memLines.push(`<li><b>vs ${esc(ARCH_LABEL[a] || a)}s</b>: ${F.w}-${F.l}${F.d ? '-' + F.d : ''}${F.flippedBy ? `, flipped ${F.flippedBy}×` : ''}${F.lostKind ? `, lost ${Object.entries(F.lostKind).map(([k, n]) => `${n} ${k}${n > 1 ? 's' : ''}`).join(', ')}` : ''}</li>`);
    q('.rb-memo').innerHTML = memLines.length ? `<ul class="rb-mem">${memLines.slice(0, 10).join('')}</ul><p class="muted rb-note">The driver uses these notes in the rematch (where to stay, what to avoid) and says so in the feed.</p>` : '<div class="muted">Nothing to remember yet: memory builds from finished matches.</div>';
    q('.rb-best').innerHTML = (C.bestWins || []).length ? `<table class="tbl rb-tbl"><tbody>${C.bestWins.map(b => `<tr><td class="num"><b>${keyTag(b.key)}</b></td><td>beat ${b.opp.map(id => robotLink(id)).join(', ')}</td><td class="r num">rated ${Math.round(b.oppElo)}</td><td>${esc(METHOD_SHORT[b.method] || b.method)} <small class="muted num">${fmtClock(b.time)}</small></td></tr>`).join('')}</tbody></table>` : '<div class="empty">No wins yet.</div>';
  }
  // redesign history: the career's record of crew changes, else the season contexts
  const red = (C?.redesigns || []).slice().sort((a, b) => b.season - a.season);
  if (red.length) q('.rb-hist').innerHTML = red.map(x => `<div class="rb-h-s"><b>Season ${x.season}</b>${x.season === 1 ? ' <span class="muted">· original build</span>' : ''}${(x.notes || []).length ? `<ul>${x.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : x.season === 1 ? '' : '<div class="muted">No changes.</div>'}</div>`).join('');
  else {
    const hist = [];
    for (let s = cur; s >= Math.max(1, cur - 6); s--) {
      const c = s === cur ? ctx : await getCtx(s).catch(() => null);
      if (!c) continue;
      hist.push(`<div class="rb-h-s"><b>Season ${s}</b>${s === 1 ? ' <span class="muted">· original build</span>' : ''}${(c.notes?.[r.id] || []).length ? `<ul>${c.notes[r.id].map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : s === 1 ? '' : '<div class="muted">No notes.</div>'}</div>`);
    }
    if (d.isConnected) q('.rb-hist').innerHTML = hist.join('') || '<div class="muted">Season 1 build (the original design).</div>';
  }
  if (!d.isConnected) return;
  const rec = j?.standings?.robots?.[r.id];
  q('.rb-rec').innerHTML = !j ? noApi('Records') : rec ? `<div class="rb-kpis"><span><small>W-L-D</small><b class="num disp">${recStr(rec)}</b></span><span><small>Points</small><b class="num disp">${rec.points}</b></span><span><small>Rating</small><b class="num disp">${Math.round(j.finalRatings?.[r.id] ?? 1500)}</b></span><span><small>Rank</small><b class="num disp">#${j.standings.order.indexOf(r.id) + 1}</b></span></div>
    <dl class="rb-dl"><dt>Wins by</dt><dd>${Object.entries(rec.byMethod).map(([k, v]) => `${METHOD_SHORT[k]} ${v}`).join(' · ')}</dd><dt>Losses by</dt><dd>${Object.entries(rec.lossesBy).map(([k, v]) => `${METHOD_SHORT[k]} ${v}`).join(' · ')}</dd>
    <dt>Damage</dt><dd>${fmtInt(rec.dealt)} dealt · ${fmtInt(rec.taken)} taken</dd><dt>Parts lost</dt><dd>${rec.partsLost}</dd></dl>` : '<div class="muted">No fights yet this season.</div>';
  const mine = (j?.results || []).filter(x => x.robots.includes(r.id)).sort((a, b) => b.slot - a.slot).slice(0, 12);
  q('.rb-recent').innerHTML = mine.length ? `<table class="tbl rb-tbl"><tbody>${mine.map(x => {
    const won = x.winners.includes(r.id), draw = x.method === 'DRAW';
    const foes = x.robots.filter((id, i) => x.teams[i] !== x.teams[x.robots.indexOf(r.id)]);
    return `<tr><td class="num"><b>${esc(tagOf(x.key))}</b></td><td><span class="chip ${draw ? 'refund' : won ? 'won' : 'lost'}">${draw ? 'D' : won ? 'W' : 'L'}</span></td><td>${esc(MODE_LABEL[x.mode])}</td><td>vs ${foes.map(id => esc(robotName(id))).join(', ')}</td><td>${esc(METHOD_SHORT[x.method] || x.method)} <small class="muted num">${fmtClock(x.time)}</small></td></tr>`;
  }).join('')}</tbody></table>` : `<div class="empty">${j ? 'No fights yet this season.' : 'Fight history needs the channel server.'}</div>`;
}

export async function pageSchedule(app) {
  const d = page(app);
  d.innerHTML = tabs('schedule') + title('Robo Arena', 'Schedule', 'A match every 5 minutes, 24/7: 60 s preview (predictions open), 15 s roll-out, a 3-minute match, then the result. The last match of every UTC day is the Championship.') + '<div class="card"><table class="tbl rb-tbl rb-sched"><tbody><tr><td class="empty">Loading…</td></tr></tbody></table></div>';
  const ups = upcoming(12);
  const rows = await Promise.all(ups.map(async u => ({ u, p: await planOf(u.season, u.slot).catch(() => null) })));
  if (!d.isConnected) return;
  const s = rstate();
  d.querySelector('.rb-sched tbody').innerHTML = rows.map(({ u, p }) => `<tr class="${u.g === s.g ? 'me' : ''}"><td class="num"><b>${fmtTime(u.startMs)}</b><br><small class="muted">${esc(tagOf(u.key))}</small></td>
    <td>${u.g === s.g ? '<span class="chip live">ON NOW</span>' : ''}${p?.championship ? ' <span class="chip title">CHAMPIONSHIP</span>' : ''}</td>
    <td>${p ? esc(MODE_LABEL[p.mode]) : '—'}</td>
    <td class="rb-lu">${!p ? '—' : p.championship ? 'The season\'s top 4' : p.mode === '2v2' ? `${esc(teamLabel(p, 0))} <i>vs</i> ${esc(teamLabel(p, 1))}` : p.robots.map(id => esc(robotName(id))).join(' <i>vs</i> ')}</td>
    <td class="hide-sm muted">${p ? esc(({ foundry: 'The Foundry', scrapyard: 'The Scrapyard', dockside: 'Dockside' })[p.arena] || p.arena) : ''}</td></tr>`).join('');
}
