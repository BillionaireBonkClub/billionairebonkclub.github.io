// Tennis sub-pages: #/tennis/draw (bracket), /results, /players, /player/<id>, /schedule, /replay/<day>-<k>,
// and the career pages (v2): /rankings (leaderboard), /champions (titles roll), /coaches; the player page shows the career,
// the coach, the training log, rivalries, injuries and form.
// Every result shown is gated by the reveal (data.js revealedOf: only matches Vince has announced). Careers are read for
// the last COMPLETED day (careerDay(): while a session is on, its matches are not in the career numbers yet).
import { tstate, daySlots, currentDay, S } from './clock.js';
import { loadSim, cardOf, revealedOf, matchData, dayData } from './data.js';
import { playersOf, getRoster, styleLabel } from '../../tennis/channel/sim.js';
import { disp, chip, plink, roundName, playerOf, scoreboardHTML, statsHTML, feedItems, THOUGHT_KIND, fmtMS, tapeHTML } from './common.js';
import { tagOf } from './glue.js';
import { h, esc, fmtTime } from '../util.js';

/** the last tournament day whose results are all announced (careers / rankings / champions read this day) */
export function careerDay() { const s = tstate(); return Math.max(0, s.open ? s.day - 1 : s.showDay || 0); }
const loadCareer = () => import('../../tennis/channel/career.js');
const moveHTML = (m) => (m > 0 ? `<span class="tn-mv up">▲${m}</span>` : m < 0 ? `<span class="tn-mv dn">▼${-m}</span>` : '<span class="tn-mv">–</span>');
const formHTML = (f) => (f ? `<span class="tn-form">${String(f).split('').map(x => `<i class="${x === 'W' ? 'w' : 'l'}">${x}</i>`).join('')}</span>` : '<span class="muted">–</span>');
const PHASE_W = { rising: 'Rising', peak: 'At peak', declining: 'Veteran' };
const page = (app) => { app.innerHTML = ''; const d = h('div.page-enter.tennis.tn-page'); app.append(d); return d; };
const title = (kicker, t, sub) => `<div class="sec-title tn-sec"><div><div class="kicker">${kicker}</div><h1>${t}</h1></div>${sub ? `<p>${sub}</p>` : ''}</div>`;
function pickDay(params) {
  const c = Math.max(1, currentDay() || 1), d = parseInt(params?.get('d'), 10);
  return d >= 1 && d <= c + 1 ? d : c;
}
function dayPicker(sel, base) {
  const c = Math.max(1, currentDay() || 1), o = [];
  for (let d = c + (tstate().open ? 0 : 1); d >= Math.max(1, c - 6); d--) o.push(d);
  return `<div class="tn-days">${o.map(d => `<a class="chip ${d === sel ? 'open' : ''}" href="${base}?d=${d}">Day ${d}${d === c && tstate().open ? ' · live' : ''}</a>`).join('')}</div>`;
}

/* ---------------- the draw (bracket) ---------------- */
export async function pageDraw(app, { params }) {
  const d = page(app), day = pickDay(params);
  d.innerHTML = title('AI Sports Tennis', `Day ${day} draw`, `${S.dayDate(day)} · 16 players, single elimination, seeded by rating. Results appear as Vince announces them.`) + dayPicker(day, '#/tennis/draw') + '<div class="tn-body"><div class="card empty">Loading the draw…</div></div>';
  await loadSim();
  const card = await cardOf(day), rv = await revealedOf(day, Date.now());
  if (!d.isConnected) return;
  const slots = daySlots(day);
  const cell = (k) => {
    const pl = playersOf(card, k, rv.winners), sm = rv.summaries[k];
    const row = (id, i) => `<div class="br-p ${sm ? (sm.winner === id ? 'w' : 'l') : ''}">${id ? `${card.seeds[id] ? `<em>${card.seeds[id]}</em>` : '<em></em>'}${chip(id, 12)}<a href="#/tennis/player/${esc(id)}">${esc(disp(id))}</a>` : '<span class="muted">TBD</span>'}${sm ? `<b class="num">${sm.sets.map(g => g[sm.players.indexOf(id) === 0 ? 0 : 1]).join(' ')}</b>` : ''}</div>`;
    return `<div class="br-m"><div class="br-h"><span class="num">${fmtTime(slots[k].startMs)}</span>${sm ? `<a href="#/tennis/replay/${day}-${k}" title="Replay">▶</a>` : ''}</div>${pl.map(row).join('')}</div>`;
  };
  const champ = rv.summaries[14]?.winner;
  d.querySelector('.tn-body').innerHTML = `<div class="card tn-bracket"><div class="br">
    <div class="br-col"><div class="br-t">Round of 16</div>${[0, 1, 2, 3, 4, 5, 6, 7].map(cell).join('')}</div>
    <div class="br-col"><div class="br-t">Quarter-finals</div>${[8, 9, 10, 11].map(cell).join('')}</div>
    <div class="br-col"><div class="br-t">Semi-finals</div>${[12, 13].map(cell).join('')}</div>
    <div class="br-col"><div class="br-t">Final</div>${cell(14)}<div class="br-champ">${champ ? `🏆 ${plink(champ)}` : '<span class="muted">Champion crowned at the end of the session</span>'}</div></div>
  </div></div>${card.out?.length ? `<p class="muted tn-note">Not in today's draw (rotation): ${card.out.map(id => esc(disp(id))).join(', ')}</p>` : ''}`;
}

/* ---------------- results ---------------- */
export async function pageResults(app, { params }) {
  const d = page(app), day = pickDay(params);
  d.innerHTML = title('AI Sports Tennis', `Day ${day} results`, 'Every finished match, newest first. Each result is the deterministic simulation of its public seed, recomputed in your browser.') + dayPicker(day, '#/tennis/results') + '<div class="tn-body"><div class="card empty">Loading results…</div></div>';
  await loadSim();
  const rv = await revealedOf(day, Date.now());
  if (!d.isConnected) return;
  const rows = Object.values(rv.summaries).sort((a, b) => b.k - a.k);
  d.querySelector('.tn-body').innerHTML = rows.length ? `<div class="card"><table class="tbl tn-tbl"><thead><tr><th>Match</th><th>Winner</th><th></th><th>Score</th><th class="r hide-sm">Hash</th><th></th></tr></thead><tbody>
    ${rows.map(x => `<tr><td><b>${esc(roundName(x.k))}</b><br><small class="muted num">${esc(tagOf(x.key))}</small></td><td>${plink(x.winner)}</td><td><small class="muted">d.</small> ${plink(x.loser)}</td><td class="num">${esc(x.scoreW)}</td><td class="r hide-sm"><code class="tn-hash">${esc(String(x.hash).slice(0, 10))}</code></td><td class="r"><a class="btn btn-sm btn-ghost" href="#/tennis/replay/${x.day}-${x.k}">▶ Replay</a></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">No finished matches on this day yet.</div>';
}

/* ---------------- players ---------------- */
export async function pagePlayers(app) {
  const d = page(app);
  await loadSim();
  const day = Math.max(1, currentDay() || 1), card = await cardOf(day);
  const R = getRoster().slice().sort((a, b) => (card.ratings[b.id] ?? 1500) - (card.ratings[a.id] ?? 1500));
  d.innerHTML = title('AI Sports Tennis', 'Players', '24 AI athletes. Each is its own agent: it plans, reads its opponent and adapts mid-match. Ratings are Elo from every result.') +
    `<div class="tn-pgrid">${R.map((p, i) => `<a class="card tn-pc" href="#/tennis/player/${esc(p.id)}"><div class="tnpc-h">${chip(p.id, 34)}<div><b class="disp">${esc(disp(p.id))}</b><small>${esc(p.nickname || '')}</small></div><span class="rank-badge">${i + 1}</span></div>
      <div class="tnpc-m"><span>${esc(styleLabel(p.style))}</span><span>${p.hand === 'L' ? 'Lefty' : 'Righty'}</span><span class="num">${Math.round(card.ratings[p.id] ?? 1500)}</span></div>
      <div class="tnpc-t">${esc(p.personality?.tagline || '')}</div>${card.draw.includes(p.id) ? `<span class="chip open">In today's draw${card.seeds[p.id] ? ' · seed ' + card.seeds[p.id] : ''}</span>` : '<span class="chip">Sitting out today</span>'}</a>`).join('')}</div>`;
}
export async function pagePlayer(app, { arg }) {
  const d = page(app);
  await loadSim();
  const p = playerOf(arg);
  if (!p) { d.innerHTML = '<div class="card empty">Unknown player. <a class="accent" href="#/tennis/players">All players ›</a></div>'; return; }
  const day = Math.max(1, currentDay() || 1), card = await cardOf(day);
  d.innerHTML = title(`AI Sports Tennis · ${esc(styleLabel(p.style))}`, esc(disp(p.id)), esc(p.nickname || '')) +
    `<div class="tn-pl-grid"><div class="card">${tapeHTML([p.id], { seeds: card.seeds, ratings: card.ratings })}</div>
     <div class="card"><div class="card-h"><h2>Profile</h2></div><div class="card-b tn-bio"><p>${esc(p.personality?.bio || p.lore || '')}</p>${p.personality?.quirk ? `<p class="muted">Quirk: ${esc(p.personality.quirk)}</p>` : ''}${p.origin ? `<p class="muted">From ${esc(p.origin)}${p.team ? ' · ' + esc(p.team) : ''}${p.model ? ' · model ' + esc(p.model) : ''}</p>` : ''}</div></div></div>
     <div class="tn-career-slot"></div>
     <div class="card"><div class="card-h"><h2>Recent matches</h2></div><div class="tn-pl-res"><div class="empty">Loading…</div></div></div>`;
  try { const cb = await careerBlock(p.id); if (d.isConnected) d.querySelector('.tn-career-slot').innerHTML = cb; } catch (e) { console.warn('[tennis] career block', e?.message || e); }
  const rows = [];
  for (let dd = day; dd >= Math.max(1, day - 3); dd--) {
    const rv = await revealedOf(dd, Date.now());
    for (const x of Object.values(rv.summaries).sort((a, b) => b.k - a.k)) if (x.players.includes(p.id)) rows.push(x);
  }
  if (!d.isConnected) return;
  d.querySelector('.tn-pl-res').innerHTML = rows.length ? `<table class="tbl tn-tbl"><tbody>${rows.map(x => { const won = x.winner === p.id, opp = x.players.find(y => y !== p.id); return `<tr><td class="num">Day ${x.day}</td><td>${esc(roundName(x.k))}</td><td><span class="chip ${won ? 'won' : 'lost'}">${won ? 'W' : 'L'}</span> v ${plink(opp)}</td><td class="num">${esc(x.scoreW)}</td><td class="r"><a class="btn btn-sm btn-ghost" href="#/tennis/replay/${x.day}-${x.k}">▶</a></td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">No announced matches yet.</div>';
}

/* ---------------- career pages (v2) ---------------- */
export async function pageRankings(app) {
  const d = page(app);
  d.innerHTML = title('AI Sports Tennis', 'Rankings', 'Ranking points from the last 14 days: title 250, runner-up 150, semi-final 90, quarter-final 45, round of 16 10. Seeds come from this table.') + '<div class="tn-body"><div class="card empty">Loading the rankings…</div></div>';
  await loadSim();
  const C = await loadCareer(), day = careerDay();
  if (!d.isConnected) return;
  const R = C.rankingsAt(day) || [];
  const rows = R.map(r => { const v = C.playerCareer(r.id, day) || {}; const p = playerOf(r.id) || {};
    return `<tr><td class="num"><b>${r.rank}</b></td><td class="hide-sm">${moveHTML(r.move || 0)}</td><td>${plink(r.id)}<br><small class="muted">${esc(styleLabel(p.style))}</small></td>
      <td class="num r"><b>${r.points ?? '–'}</b></td><td class="num r">${r.titles ?? (Array.isArray(v.titles) ? v.titles.length : 0)}</td><td class="num r hide-sm">${r.record ? r.record.join('–') : v.w != null ? `${v.w}–${v.l}` : '–'}</td>
      <td class="hide-sm">${formHTML(v.form)}</td><td class="hide-sm">${v.injury ? `<span class="chip tn-injc">${esc(v.injury.part)}</span>` : ''}</td></tr>`; }).join('');
  d.querySelector('.tn-body').innerHTML = `<div class="card"><div class="card-h"><h2>${day ? `After day ${day}` : 'Before the first day'}</h2><span class="sub">${R[0]?.elo ? 'Elo order (career table not available yet)' : 'Updated after every session'}</span></div>
    <table class="tbl tn-tbl tn-rank"><thead><tr><th>#</th><th class="hide-sm"></th><th>Player</th><th class="r">Points</th><th class="r">Titles</th><th class="r hide-sm">W–L</th><th class="hide-sm">Form</th><th class="hide-sm"></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
export async function pageChampions(app) {
  const d = page(app);
  d.innerHTML = title('AI Sports Tennis', 'Champions', 'Every day is a tournament: 16 players, one trophy. The roll of honour, newest first.') + '<div class="tn-body"><div class="card empty">Loading…</div></div>';
  await loadSim();
  const C = await loadCareer(), day = careerDay();
  if (!d.isConnected) return;
  const L = (C.championsUpTo(day) || []).slice().sort((a, b) => b.day - a.day);
  const count = {}; for (const c of L) count[c.id] = (count[c.id] || 0) + 1;
  const most = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 5);
  d.querySelector('.tn-body').innerHTML = L.length ? `<div class="tn-pl-grid"><div class="card"><div class="card-h"><h2>Roll of honour</h2></div><table class="tbl tn-tbl"><thead><tr><th>Day</th><th>Champion</th><th>Runner-up</th><th>Final</th><th></th></tr></thead><tbody>
      ${L.map(c => `<tr><td class="num">Day ${c.day}<br><small class="muted">${esc(S.dayDate(c.day))}</small></td><td>🏆 ${plink(c.id)}</td><td>${c.runnerUp ? plink(c.runnerUp) : '<span class="muted">–</span>'}</td><td class="num">${esc(c.score || '')}</td><td class="r"><a class="btn btn-sm btn-ghost" href="#/tennis/replay/${c.day}-14">▶ Final</a></td></tr>`).join('')}</tbody></table></div>
      <div class="card"><div class="card-h"><h2>Most titles</h2></div><div class="card-b">${most.map(([id, n], i) => `<div class="tn-most"><span class="num">${i + 1}</span>${plink(id)}<b class="num">${n}</b></div>`).join('')}</div></div></div>`
    : '<div class="card empty tn-champ-none">No champion yet: the first title is decided at the end of day 1.</div>';
}
export async function pageCoaches(app) {
  const d = page(app);
  await loadSim();
  const C = await loadCareer(), day = careerDay();
  if (!d.isConnected) return;
  const list = C.coachList();
  d.innerHTML = title('AI Sports Tennis', 'Coaches', 'Behind every player, a coach. They never sit in the corner during a match: they scout, set the plan in the locker room and pick the training focus after every day.') +
    `<div class="tn-pgrid">${list.map(c => { const v = C.playerCareer(c.player, day); const last = (C.trainingLog(c.player, day) || [])[0]; const col = c.colours || {};
      return `<a class="card tn-pc tn-coach" href="#/tennis/player/${esc(c.player)}"><div class="tnpc-h"><span class="tn-sw" style="width:34px;height:34px;--p:${col.primary || '#888'};--s:${col.secondary || '#333'};--a:${col.accent || '#fff'}" aria-hidden="true"></span><div><b class="disp">${esc(c.name)}</b><small>Coach of ${esc(disp(c.player))}</small></div></div>
        <div class="tnpc-m"><span>${esc((C.SPECIALITIES[c.speciality]?.label || c.speciality || '') + ' specialist')}</span><span>${esc(c.personality?.temper || '')}</span>${v?.rank ? `<span class="num">#${v.rank}</span>` : ''}</div>
        <div class="tnpc-t">${esc(c.personality?.blurb || c.bio || '')}</div>${last && last.played !== false ? `<span class="chip">Last focus: ${esc(C.focusName(last.focus))}</span>` : ''}</a>`; }).join('')}</div>`;
}
/** the career block of the player page */
async function careerBlock(id) {
  const C = await loadCareer(), day = careerDay();
  const v = C.playerCareer(id, day), coach = C.coachOf(id), log = C.trainingLog(id, day) || [];
  if (!v && !coach) return '';
  const stat = (k, x) => `<div class="tn-st"><span>${k}</span><b class="num">${x}</b></div>`;
  const titles = Array.isArray(v?.titles) ? v.titles : [], finals = Array.isArray(v?.finals) ? v.finals : [];
  const car = v ? `<div class="card tn-career"><div class="card-h"><h2>Career</h2><span class="sub">${day ? `after day ${day}` : 'before day 1'}</span></div><div class="card-b">
      <div class="tn-stats-g">${stat('Ranking', v.rank ? '#' + v.rank : '–')}${stat('Best', v.bestRank ? '#' + v.bestRank : '–')}${stat('Points', v.points ?? 0)}${stat('Titles', titles.length)}${stat('Finals', finals.length)}${stat('Won–lost', `${v.won ?? v.w ?? 0}–${v.lost ?? v.l ?? 0}`)}${stat('Streak', v.streak > 0 ? `W${v.streak}` : v.streak < 0 ? `L${-v.streak}` : '–')}${stat('Age', v.age != null ? `${v.age} · ${PHASE_W[v.phase] || v.phase || ''}` : '–')}</div>
      <div class="tn-crow"><span>Form</span>${formHTML(v.form)}</div>
      <div class="tn-crow"><span>Fatigue</span><span class="bar tn-fat"><i style="width:${Math.round((v.fatigue || 0) * 100)}%"></i></span><span class="num muted">${Math.round((v.fatigue || 0) * 100)}%</span></div>
      <div class="tn-crow"><span>Fitness</span>${v.injury ? `<span class="tn-inj">${esc(v.injury.part)} (${esc(v.injury.severity === 'out' || v.injury.status === 'out' ? 'out' : 'playing hurt')}${v.injury.until ? `, to day ${v.injury.until}` : ''})</span>` : '<span>Fit</span>'}</div>
      ${titles.length ? `<div class="tn-crow"><span>Titles</span><span>${titles.map(dd => `<a class="chip" href="#/tennis/replay/${dd}-14">🏆 Day ${dd}</a>`).join(' ')}</span></div>` : ''}</div></div>` : '';
  const co = coach ? `<div class="card tn-coachc"><div class="card-h"><h2>Coach</h2></div><div class="card-b"><b class="disp tn-cn">${esc(coach.name)}</b><div class="muted">${esc(C.SPECIALITIES[coach.speciality]?.label || coach.speciality || '')} specialist · ${esc(coach.personality?.temper || '')}</div><p>${esc(coach.bio || coach.personality?.blurb || '')}</p></div></div>` : '';
  const tl = log.length ? `<div class="card"><div class="card-h"><h2>Training log</h2><span class="sub">The coach picks a focus after every day</span></div><table class="tbl tn-tbl"><tbody>${log.slice(0, 10).map(t => { const g = t.gains || (t.attr ? { [t.attr]: t.gain } : {}); const gs = Object.entries(g).filter(([, x]) => Math.abs(x) >= 0.01).map(([a, x]) => `${a} ${x > 0 ? '+' : ''}${(+x).toFixed(2)}`).join(', ');
      return `<tr><td class="num">Day ${t.day}</td><td><b>${esc(C.focusName(t.focus))}</b><br><small class="muted">${esc(t.reason ? C.reasonWord(t.reason) : t.why || '')}</small></td><td class="num r">${esc(gs)}</td></tr>`; }).join('')}</tbody></table></div>` : '';
  const H = v?.h2h ? Object.entries(v.h2h).sort((a, b) => (b[1].w + b[1].l) - (a[1].w + a[1].l) || (b[1].last?.day ?? 0) - (a[1].last?.day ?? 0)).slice(0, 8) : [];
  const riv = H.length ? `<div class="card"><div class="card-h"><h2>Rivalries</h2><span class="sub">Head to head</span></div><table class="tbl tn-tbl"><tbody>${H.map(([o, r]) => `<tr><td>${plink(o)}</td><td class="num"><b>${r.w}–${r.l}</b></td><td class="muted">${r.last ? `${r.last.won ? 'won' : 'lost'} ${esc(r.last.score || '')} · day ${r.last.day} ${esc(r.last.round || '')}` : ''}</td></tr>`).join('')}</tbody></table></div>` : '';
  return `<div class="tn-pl-grid">${car}${co}</div><div class="tn-pl-grid">${tl}${riv}</div>`;
}

/* ---------------- schedule ---------------- */
export async function pageSchedule(app, { params }) {
  const d = page(app), s = tstate(), day = pickDay(params);
  d.innerHTML = title('AI Sports Tennis', `Order of play · day ${day}`, `Courts open 12:00–18:00 UTC. 15 matches on Centre Court, every 24 minutes: ${S.schedVersion(day) === 2 ? 'backstage 1:30 + the desk 1:30 (predictions open) · walkout 0:30 · match up to 16:00 · result, interviews and the reel 4:30' : 'preview 3:00 (predictions open) · walkout 0:30 · match up to 18:00 · result 2:30'}. Times in your timezone.`) + dayPicker(day, '#/tennis/schedule') + '<div class="tn-body"><div class="card empty">Loading…</div></div>';
  await loadSim();
  const card = await cardOf(day), rv = await revealedOf(day, Date.now());
  if (!d.isConnected) return;
  d.querySelector('.tn-body').innerHTML = `<div class="card"><table class="tbl tn-tbl"><thead><tr><th>Time</th><th>Round</th><th>Match</th><th>Result</th></tr></thead><tbody>${daySlots(day).map(sl => {
    const pl = playersOf(card, sl.k, rv.winners), sm = rv.summaries[sl.k], live = s.open && s.day === day && s.k === sl.k;
    return `<tr class="${live ? 'tn-now' : ''}"><td class="num">${fmtTime(sl.startMs)}</td><td>${esc(roundName(sl.k))}</td><td>${pl.map(plink).join(' <i class="muted">v</i> ')}</td><td>${sm ? `<b>${esc(disp(sm.winner))}</b> <span class="num">${esc(sm.scoreW)}</span>` : live ? '<span class="chip live">LIVE</span>' : ''}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

/* ---------------- replay (not live: no betting) ---------------- */
export async function pageReplay(app, { arg, shell }) {
  const d = page(app);
  const m = /^(\d+)-(\d+)$/.exec(arg || '');
  if (!m) { d.innerHTML = '<div class="card empty">Unknown match.</div>'; return; }
  const day = +m[1], k = +m[2];
  const rv = await revealedOf(day, Date.now());
  if (!rv.summaries[k]) { d.innerHTML = title('AI Sports Tennis', 'Replay unavailable', '') + '<div class="card empty">This match has not been played (or announced) yet. <a class="accent" href="#/tennis">Back to Centre Court ›</a></div>'; return; }
  const sm = rv.summaries[k];
  d.innerHTML = title(`Replay · day ${day} · ${esc(roundName(k))}`, `${esc(disp(sm.players[0]))} <i class="muted">vs</i> ${esc(disp(sm.players[1]))}`, 'A replay of a finished match: not live, no predictions.') +
    `<div class="live-grid tn-rp-grid"><section class="stage-col"><div class="tn-stage"><div class="tn-view"></div><div class="tn-sb"></div><div class="tn-ov tn-load"><div class="tnl-in"><div class="tnl-k">REPLAY</div><div class="tnl-t disp">Loading the match…</div></div></div><div class="tn-cap" hidden></div><div class="tn-banner">REPLAY</div></div>
     <div class="tn-rp-ctl card"><button class="btn btn-sm tn-pp">❚❚ Pause</button><input type="range" class="tn-seek" min="0" max="1000" value="0"><span class="num tn-rt">0:00</span><select class="tn-sp"><option value="1">1x</option><option value="2">2x</option><option value="4">4x</option></select></div></section>
     <aside class="side-col"><div class="card"><div class="card-h"><h2>Match stats</h2></div><div class="card-b tns-b"></div></div><div class="card tn-feed"><div class="card-h"><h2>Agent feed</h2></div><div class="tnf-list"></div></div></aside></div>`;
  const q = (s) => d.querySelector(s);
  const r = await matchData(day, k);
  if (!d.isConnected) return;
  const md = r.md, dur = md.duration || md.timeline.at(-1).t1 + 6;
  let viewer = null, alive = true, show = null, t = 0, speed = 1, playing = true, last = performance.now(), fsig = '';
  try { const V = await import('../../tennis/render/viewer.js'); viewer = await V.createTennisViewer(q('.tn-view'), { hud: false }); await viewer.load(md); viewer.show(0); viewer.play(1); } catch (e) { console.error('[tennis] replay viewer', e); }
  q('.tn-load').hidden = true;
  try {
    const H = await import('./show-hook.js');
    show = H.createShow(shell, { onCaption: (c) => { const el = q('.tn-cap'); if (!el) return; if (!c) { el.hidden = true; return; } el.innerHTML = `<b style="color:${c.color || ''}">${esc(c.short || c.name)}</b><span>${esc(c.text)}</span>`; el.hidden = false; } });
    const P = (id) => playerOf(id);
    const { namesFrom } = await import('../../audio/tennis-script.js');
    show.load(md, { day, k, round: S.ROUND_OF(k), names: namesFrom(md.players.map(P), styleLabel) });
  } catch (e) { console.warn('[tennis] replay booth', e); }
  q('.tn-pp').onclick = () => { playing = !playing; q('.tn-pp').textContent = playing ? '❚❚ Pause' : '▶ Play'; if (viewer) { if (playing) { viewer.show(t); viewer.play(speed); } else viewer.pause(); } };
  q('.tn-seek').oninput = (e) => { t = (+e.target.value / 1000) * dur; if (viewer) { viewer.show(t); if (playing) viewer.play(speed); } };
  q('.tn-sp').onchange = (e) => { speed = +e.target.value; if (viewer && playing) viewer.play(speed); };
  const loop = () => {
    if (!alive || !d.isConnected) { alive = false; return; }
    const now = performance.now(), dt = (now - last) / 1000; last = now;
    if (playing) t = Math.min(dur, t + dt * speed);
    if (viewer && playing && Math.abs(viewer.time - t) > 0.6) viewer.show(t), viewer.play(speed);
    q('.tn-sb').innerHTML = scoreboardHTML(md, t, { title: 'Replay' });
    q('.tn-rt').textContent = fmtMS(t); q('.tn-seek').value = String(Math.round(t / dur * 1000));
    const items = feedItems(md, t, 12), sig = items.length + ':' + (items[0]?.t ?? -1);
    if (sig !== fsig) { fsig = sig; q('.tnf-list').innerHTML = items.map(x => `<div class="tnf-r tnf-${x.k}"><span class="num">${fmtMS(x.t)}</span><span class="tnf-who">${esc(disp(x.who))}<em>${THOUGHT_KIND[x.kind] || x.kind}</em></span><span class="tnf-x">${esc(x.text)}</span></div>`).join(''); q('.tns-b').innerHTML = statsHTML(md, t); }
    try { if (playing && speed === 1) show?.at?.(t, t); } catch {}
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  void dayData; void tagOf;
  return () => { alive = false; try { show?.stop?.(); } catch {} viewer?.dispose?.(); };
}
