// Secondary pages: fighters, fighter profile, rankings, results, leaderboard, my bets, verify, coming-soon sports.
import { api, getState, getFight, walletHistory, walletBalance, betLabel, fightStartMs, fightOver, careerNow, fighterView, rankedFighters, normSummary, mySummary, upcomingFor } from './api.js';
import { h, esc, fmtInt, fmtClock, fmtTime, fmtCents, cap, STYLE_LABEL, METHOD_LABEL, recordStr, heightFor, reachFor, displayName, ICON, toast, teamColor, techName, campLabel, ATTR_LABEL } from './util.js';
const fmtP = (n) => (Math.abs(n - Math.round(n)) < 0.005 ? fmtInt(n) : (+n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
import { formPills, streakTxt, howTxt } from './showgfx.js';
import { portraitEl } from './portrait.js';
import { resultRow, resultRowS } from './live.js';
import { shownHistory, shownBalance, ensureReveal, revealMsOf } from './reveal.js';
import { boutTxt, standings, seasonInfo, seasonArchive, isRookie, wld, streakVal, scorecardEl, boutCard, isMain, isFinale, boutBadge } from './division.js';

const page = (app, cls = '') => { app.innerHTML = ''; const d = h('div.page-enter' + (cls ? '.' + cls : '')); app.append(d); return d; };
const title = (kicker, t, sub) => `<div class="sec-title"><div><div class="kicker">${kicker}</div><h1>${t}</h1></div>${sub ? `<p>${sub}</p>` : ''}</div>`;
const ranked = (car) => rankedFighters(car);
/* season 2: the season-1 record of a fighter (frozen in data/season1-final.json, car.season1) */
const s1Rec = (car, id) => car?.season1?.records?.[id] || null;
const recTxt = (r) => r ? `${r.w ?? 0}-${r.l ?? 0}${r.d ? '-' + r.d : ''}` : '—';
const s1Tag = (x) => (x?.season === 1 || x?.raw?.season === 1) ? ' <span class="chip s1">S1</span>' : '';
const ATTR = [['power', 'Power'], ['speed', 'Speed'], ['stamina', 'Cardio'], ['chin', 'Chin'], ['reach', 'Reach'], ['striking', 'Striking'], ['kicking', 'Kicking'], ['clinch', 'Clinch'], ['wrestling', 'Wrestling'], ['grappling', 'Grappling'], ['subDefence', 'Sub defence'], ['footwork', 'Footwork'], ['fightIQ', 'Fight IQ'], ['composure', 'Composure'], ['aggression', 'Aggression'], ['heart', 'Heart']];

/* recent history (shared): the last N cycles simulated */
async function lastFights(n) {
  const c0 = Math.max(0, getState().cycle), out = [];
  for (let c = c0 - 1; c >= Math.max(0, c0 - n); c--) out.push(await getFight(c));
  return out;
}

export async function pageFighters(app) {
  const car = await careerNow();
  const d = page(app);
  const SN = seasonInfo(car).season, rows = standings(car), nRook = api.ROSTER.filter(f => isRookie(f, car)).length;
  d.innerHTML = title(`Season ${SN} · The roster`, 'Fighters', `${api.ROSTER.length} robot fighters${nRook ? `, ${nRook} of them rookies` : ''}. Each one is driven by its own independent AI agent${car ? ' with a brain that learns from every fight and carries it from season to season' : ''}. Ordered by today's standings.`) + '<div class="fgrid"></div>';
  const grid = d.querySelector('.fgrid');
  for (const r of rows) {
    const f = fighterView(r.id, car) || api.getFighter(r.id); if (!f) continue;
    const rook = isRookie(f, car);
    const card = h('a.fcard' + (rook ? '.rook' : ''), { href: '#/fighter/' + f.id, style: { '--fc': f.look?.primary, '--fa': f.look?.accent } });
    card.append(portraitEl(f, 'fc-por'));
    if (rook) card.append(h('span.fc-rookie', 'ROOKIE'));
    card.append(h('div.fc-info',
      h('div.fc-top', r.champion ? h('span.rank-badge.champ', 'C') : h('span.rank-badge', '#' + r.rank), h('span.fc-style', STYLE_LABEL[f.style] || f.style)),
      h('div.fc-name.disp', f.name), h('div.fc-nick', `“${f.nickname}”`),
      h('div.fc-rec', h('b.num', wld(r)), h('span', `S${SN} · ${r.pts} PTS · ${r.ko} KO · ${r.sub} SUB`), s1Rec(car, f.id) ? h('span.s1r', 'S1 ' + recTxt(s1Rec(car, f.id))) : null),
      f.brain ? h('div.fc-brain', { html: `<span>${ICON.brain}${f.brain.fights} fights · ${fmtInt(f.brain.xp || 0)} XP</span>${formPills(f.brain)}` }) : null));
    grid.append(card);
  }
}

export async function pageFighter(app, { arg }) {
  const car = await careerNow();
  const f = fighterView(arg, car);
  const d = page(app, 'fp');
  if (!f) { d.innerHTML = '<div class="card empty">Fighter not found. <a class="accent" href="#/fighters">Back to the roster</a></div>'; return; }
  const ht = heightFor(f), rc = reachFor(f);
  const SN = seasonInfo(car).season, sr = standings(car).find(r => r.id === f.id) || null;
  if (sr) { f.rank = sr.rank; f.champion = sr.champion; }
  d.innerHTML = `
    <a class="back" href="#/fighters">‹ All fighters</a>
    <div class="fp-hero card" style="--fc:${f.look?.primary};--fa:${f.look?.accent}">
      <div class="fp-por"></div>
      <div class="fp-main">
        <div class="kicker">${f.champion ? '<span class="chip title">Champion</span>' : `<span class="rank-badge">#${f.rank}</span>`}${sr?.contender ? ' <span class="chip con">#1 contender</span>' : ''}${isRookie(f, car) ? ' <span class="chip rookie">ROOKIE</span>' : ''} &nbsp;${esc(STYLE_LABEL[f.style] || f.style)} · ${esc(cap(f.stance))}</div>
        <h1 class="fp-name disp">${esc(f.first || '')} <em>“${esc(f.nickname)}”</em> ${esc(f.name)}</h1>
        <p class="fp-bio">${esc(f.personality?.bio || '')}</p>
        <div class="fp-facts">
          <div><small>Season ${SN} record</small><b class="num">${sr ? wld(sr) : recordStr(f)}</b></div>
          <div><small>Division</small><b class="num">${sr ? `#${sr.rank} · ${sr.pts} PTS` : '—'}</b></div>
          <div><small>S${SN} KO / SUB / DEC</small><b class="num">${sr ? `${sr.ko} / ${sr.sub} / ${sr.dec}` : `${f.record.ko ?? 0} / ${f.record.sub ?? 0} / ${f.record.dec ?? 0}`}</b></div>
          ${s1Rec(car, f.id) ? `<div><small>Season 1 record</small><b class="num">${recTxt(s1Rec(car, f.id))}</b></div><div><small>S1 KO / SUB / DEC</small><b class="num">${s1Rec(car, f.id).ko ?? 0} / ${s1Rec(car, f.id).sub ?? 0} / ${s1Rec(car, f.id).dec ?? 0}</b></div>` : ''}
          <div><small>Height</small><b>${ht.label}</b></div><div><small>Reach</small><b>${rc.label}</b></div>
          <div><small>Model</small><b>${esc(f.model || '')}</b></div><div><small>Origin</small><b>${esc(f.origin || '')}</b></div>
        </div>
        <blockquote class="fp-walk">“${esc(f.personality?.walkoutLine || '')}”</blockquote>
      </div>
    </div>
    <div class="fp-grid">
      <div class="card"><div class="card-h"><h2>Attributes</h2><span class="sub">0 – 100</span></div><div class="card-b fp-radar"></div></div>
      <div class="card"><div class="card-h"><h2>Ratings</h2>${f.brain ? '<span class="sub">now · change vs base</span>' : ''}</div><div class="card-b fp-attrs">${ATTR.map(([k, l]) => { const v = Math.round(f.attrs[k]), dl = Math.round(v - (f.baseAttrs?.[k] ?? v)); return `<div class="fa-row"><span>${l}</span><div class="bar"><i style="width:${v}%;background:linear-gradient(90deg,${f.look?.secondary || '#123'},${f.look?.primary})"></i></div><b class="num">${v}${f.brain ? `<em class="dl ${dl > 0 ? 'up' : dl < 0 ? 'dn' : ''}">${dl > 0 ? '+' + dl : dl < 0 ? '−' + (-dl) : '±0'}</em>` : ''}</b></div>`; }).join('')}</div></div>
      <div class="card"><div class="card-h"><h2>Catchphrases</h2><span class="sub">${esc(cap(f.personality?.trashTalk || ''))}</span></div><div class="card-b fp-cp">${(f.personality?.catchphrases || []).map(c => `<div class="cp">“${esc(c)}”</div>`).join('')}</div></div>
      <div class="card fp-rescard"><div class="card-h"><h2>Last results</h2><span class="sub">Tap a fight for the scorecard</span></div><div class="fp-res"><div class="empty">Loading…</div></div></div>
      <div class="card"><div class="card-h"><h2>Next fights</h2></div><div class="fp-next"></div></div>
    </div>`;
  d.querySelector('.fp-por').append(portraitEl(f, 'big'));
  d.querySelector('.fp-radar').innerHTML = radar(f);
  if (f.brain) d.querySelector('.fp-grid').before(brainSection(f, car));
  // next fights
  const cyc = getState().cycle; let next = [];
  try { next = upcomingFor(cyc, 36, car).map((m, k) => ({ ...m, cycle: m.cycle ?? cyc + k })).filter(m => m.red === f.id || m.blue === f.id).slice(0, 3); } catch {}
  d.querySelector('.fp-next').innerHTML = next.length ? next.map(m => { const o = api.getFighter(m.red === f.id ? m.blue : m.red); return `<div class="rr"><span class="rr-w"><i style="background:${teamColor(o)}"></i><b>vs ${esc(o?.name)}</b><small>${boutTxt(m.cycle)}${boutBadge(m) ? ` · <b class="gold">${boutBadge(m)}</b>` : ' · 3 rounds'}</small></span><span class="rr-m">${fmtTime(fightStartMs(m.cycle))}<small>local time</small></span></div>`; }).join('') : '<div class="empty">Not on the next three hours of the card.</div>';
  if (f.brain?.history?.length) {
    const hist = f.brain.history.slice(0, 6).map(x => mySummary(x, f.id));
    d.querySelector('.fp-res').innerHTML = hist.map((m, i) => { const o = api.getFighter(m.oppId);
      return `<div class="rr ${canCard(m) ? 'xp' : ''}" data-i="${i}"><span class="rr-w"><span class="chip ${m.res === 'D' ? 'refund' : m.res === 'W' ? 'won' : 'lost'}">${m.res}</span><b>vs ${esc(o?.name || m.oppId)}</b><small>${m.raw?.season === 1 ? 'Season 1 · Bout #' + m.cycle : boutTxt(m.cycle)}</small></span><span class="rr-m">${esc(howTxt(m))}<small>R${m.round}${m.rounds ? '/' + m.rounds : ''} · ${fmtClock(m.time)}</small></span></div>`; }).join('');
    wireCards(d.querySelector('.fp-res'), (el) => { const m = hist[+el.dataset.i]; return canCard(m) ? boutCard(m.cycle, m) : null; });
    return;
  }
  const res = (await lastFights(60)).filter(x => x.red.id === f.id || x.blue.id === f.id).slice(0, 6);
  d.querySelector('.fp-res').innerHTML = res.length ? res.map(x => {
    const me = x.red.id === f.id ? 0 : 1, R = x.fight.result, won = R.winner === me, draw = R.winner == null, o = me ? x.red : x.blue;
    return `<div class="rr xp" data-c="${x.cycle}"><span class="rr-w"><span class="chip ${draw ? 'refund' : won ? 'won' : 'lost'}">${draw ? 'D' : won ? 'W' : 'L'}</span><b>vs ${esc(o.name)}</b><small>${boutTxt(x.cycle)}</small></span><span class="rr-m">${esc(['DEC', 'SPLIT', 'DRAW'].includes(R.method) ? R.detail : R.method + ' · ' + R.detail)}<small>R${R.round} · ${fmtClock(R.time)}</small></span></div>`;
  }).join('') : '<div class="empty">No fights in the last few hours.</div>';
  wireCards(d.querySelector('.fp-res'), (el) => boutCard(+el.dataset.c));
}
/** can we show a scorecard for this summary? (this season's bouts re-simulate; older ones need stored cards) */
function canCard(m) { const cur = seasonInfo().season; return !!m && m.cycle != null && ((m.raw?.season ?? m.season) === cur || !!(m.raw?.roundCards || m.raw?.result?.roundCards)); }
/** rows with [data-c]/[data-i] (div.rr or tr) expand into a scorecard; getCard(row) → Promise<card data> | null */
export function wireCards(root, getCard) {
  if (!root) return;
  root.addEventListener('click', async (e) => {
    if (e.target.closest('a')) return;
    const row = e.target.closest('.xp'); if (!row || !root.contains(row)) return;
    const isTr = row.tagName === 'TR';
    const nx = row.nextElementSibling;
    if (nx && nx.classList.contains('sc-x')) { nx.remove(); row.classList.remove('open'); return; }
    const p = getCard(row); if (!p) return;
    row.classList.add('open');
    const box = isTr ? h('tr.sc-x', h('td', { colspan: row.children.length }, h('div.sc-load.muted', 'Loading the scorecard…'))) : h('div.sc-x', h('div.sc-load.muted', 'Loading the scorecard…'));
    row.after(box);
    const host = isTr ? box.firstChild : box;
    try { const x = await p; host.innerHTML = ''; host.append(scorecardEl(x)); }
    catch (err) { console.warn('[scorecard]', err); host.innerHTML = '<div class="sc-load muted">Scorecard unavailable for this bout.</div>'; }
  });
}
/* ---------------- the AI BRAIN (v2 career) ---------------- */
function brainSection(f, car) {
  const b = f.brain, rec = f.record || {}, n = (rec.w || 0) + (rec.l || 0) + (rec.d || 0);
  const tech = Object.entries(b.tech || {}).map(([k, t]) => ({ k, att: t.att ?? t.a ?? 0, land: t.land ?? t.l ?? 0, dmg: t.dmg ?? 0 })).filter(t => t.att >= 0.5).sort((x, y) => y.att - x.att).slice(0, 14);
  const bestPct = Math.max(0, ...tech.filter(t => t.att >= 3).map(t => t.land / t.att));
  const r1 = (v) => v >= 10 ? Math.round(v) : Math.round(v * 10) / 10;
  const dossiers = Object.entries(b.dossiers || {}).sort((x, y) => (y[1].lastCycle ?? 0) - (x[1].lastCycle ?? 0)).slice(0, 6);
  const camps = (b.camps?.length ? b.camps : (b.history || []).map(x => x.camp).filter(Boolean)).slice(0, 6);
  if (!camps.length && b.camp) camps.push(b.camp);
  const base = f.baseAttrs || f.attrs;
  const deltas = ATTR.map(([k, l]) => ({ k, l, base: base[k], now: Math.round(f.attrs[k]), d: Math.round((b.attrDelta?.[k] ?? (f.attrs[k] - base[k])) * 10) / 10 })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
  const habit = (k, v) => { const frac = v <= 1 ? v : Math.min(1, v / 12); return `<div class="hb2"><span>${esc(cap(k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')))}</span><div class="bar"><i style="width:${Math.round(frac * 100)}%"></i></div><b class="num">${v <= 1 ? Math.round(v * 100) + '%' : r1(v)}</b></div>`; };
  const sec = h('section.brain.card');
  sec.style.setProperty('--fc', f.look?.primary); sec.style.setProperty('--fa', f.look?.accent);
  sec.innerHTML = `
    <div class="br-head"><span class="br-ico">${ICON.brain}</span><div><div class="kicker">Persistent agent memory · updated after every fight · <b class="gold">Learned across 2 seasons</b></div><h2 class="disp">AI BRAIN</h2></div>
      <div class="br-kpis">
        <div><small>Fights logged</small><b class="num disp">${fmtInt(b.fights || 0)}</b><em class="dim">seasons 1 + 2</em></div>
        <div><small>Experience</small><b class="num disp">${fmtInt(b.xp || 0)}<em>XP</em></b></div>
        <div><small>Season 2 win rate</small><b class="num disp">${n ? Math.round(100 * (rec.w || 0) / n) + '%' : '—'}</b></div>
        <div><small>Form</small>${formPills(b)}</div>
        <div><small>Streak</small><b class="disp">${esc(streakTxt(b) || '—')}</b></div>
      </div></div>
    <div class="br-grid">
      <div class="br-box"><div class="br-t">Technique success <small>what works for ${esc(f.name)} · decayed counts</small></div>
        ${tech.length ? `<table class="tbl br-tech"><thead><tr><th>Technique</th><th class="r">Att</th><th class="r">Landed</th><th class="r">%</th><th class="hide-sm"></th><th class="r hide-sm">Dmg/land</th></tr></thead><tbody>
        ${tech.map(t => { const pc = t.att ? t.land / t.att : 0; return `<tr class="${t.att >= 3 && pc === bestPct ? 'best' : ''}"><td><b>${esc(cap(techName(t.k)))}</b>${t.att >= 3 && pc === bestPct ? ' <span class="chip won">BEST</span>' : ''}</td><td class="r num">${r1(t.att)}</td><td class="r num">${r1(t.land)}</td><td class="r num"><b>${Math.round(pc * 100)}%</b></td><td class="hide-sm"><div class="bar"><i style="width:${Math.round(pc * 100)}%"></i></div></td><td class="r num hide-sm">${t.land ? r1(t.dmg / t.land) : '—'}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">No techniques logged yet.</div>'}
      </div>
      <div class="br-box"><div class="br-t">Attributes now vs base <small>camps, experience and wear · cap ±10</small></div>
        <div class="br-attrs">${deltas.map(x => `<div class="bda"><span>${x.l}</span><span class="num dim">${x.base}</span><div class="bda-bar"><i class="base" style="width:${x.base}%"></i><i class="${x.d >= 0 ? 'up' : 'dn'}" style="left:${Math.min(x.base, x.now)}%;width:${Math.abs(x.now - x.base)}%"></i></div><b class="num">${x.now}</b><em class="dl ${x.d > 0 ? 'up' : x.d < 0 ? 'dn' : ''}">${x.d > 0 ? '+' + x.d : x.d < 0 ? '−' + (-x.d) : '±0'}</em></div>`).join('')}</div>
      </div>
    </div>
    <div class="br-box"><div class="br-t">Rival dossiers <small>what ${esc(f.name)}'s agent has learned about each opponent</small></div>
      ${dossiers.length ? `<div class="br-dos">${dossiers.map(([id, d]) => { const o = api.getFighter(id) || { name: id }; return `<a class="dos" href="#/fighter/${esc(id)}" style="--oc:${teamColor(o)}">
        <div class="dos-h"><span class="dos-n disp">${esc(o.name)}</span><span class="dos-r num">${d.w ?? 0}-${d.l ?? 0}${d.meetings - (d.w ?? 0) - (d.l ?? 0) > 0 ? '-' + (d.meetings - d.w - d.l) : ''}</span></div>
        <div class="dos-m">${d.meetings ?? 0} meeting${d.meetings === 1 ? '' : 's'}${d.lastCycle != null ? ` · last bout #${d.lastCycle}` : ''}</div>
        <div class="dos-hb">${Object.entries(d.habits || {}).filter(([, v]) => typeof v === 'number').slice(0, 5).map(([k, v]) => habit(k, v)).join('') || '<div class="dim">No habits logged.</div>'}</div>
        ${(d.notes || []).slice(0, 3).map(x => `<div class="dos-note">“${esc(x)}”</div>`).join('')}</a>`; }).join('')}</div>` : '<div class="empty">No rivals on file yet.</div>'}
    </div>
    <div class="br-grid">
      <div class="br-box"><div class="br-t">Camp history <small>chosen from why the last fight went the way it did</small></div>
        ${camps.length ? `<ol class="br-camps">${camps.map((c, i) => `<li class="${i ? '' : 'cur'}"><div class="bc-h"><b>${esc(campLabel(c.focus))}</b>${i ? '' : '<span class="chip open">CURRENT</span>'}${c.cycle != null ? `<small class="dim">after bout #${c.cycle}</small>` : ''}</div><p>${esc(c.text || '')}</p></li>`).join('')}</ol>` : '<div class="empty">No camps yet.</div>'}
      </div>
      <div class="br-box"><div class="br-t">Last ${Math.min(10, b.history?.length || 0)} fights</div>
        ${(b.history || []).length ? `<table class="tbl br-hist"><thead><tr><th></th><th>Opponent</th><th>Method</th><th class="r">Rd</th><th class="r hide-sm">Bout</th></tr></thead><tbody>${b.history.slice(0, 10).map(x => { const m = mySummary(x, f.id); const o = api.getFighter(m.oppId);
          return `<tr><td><span class="chip ${m.res === 'D' ? 'refund' : m.res === 'W' ? 'won' : 'lost'}">${m.res}</span></td><td><span class="tf"><i style="background:${teamColor(o)}"></i><b>${esc(o?.name || m.oppId)}</b></span>${m.title ? ' <span class="chip title">Title</span>' : ''}</td><td class="muted">${esc(howTxt(m))}</td><td class="r num">${m.round ?? ''}</td><td class="r num hide-sm muted">${m.raw?.season === 1 ? 'S1 #' + m.cycle : boutTxt(m.cycle, true)}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">No fights yet.</div>'}
      </div>
    </div>`;
  return sec;
}
function radar(f) {
  const keys = ['power', 'speed', 'stamina', 'chin', 'striking', 'kicking', 'wrestling', 'grappling', 'footwork', 'fightIQ'];
  const lbl = { power: 'PWR', speed: 'SPD', stamina: 'CARDIO', chin: 'CHIN', striking: 'STRIKE', kicking: 'KICK', wrestling: 'WREST', grappling: 'GRAPPLE', footwork: 'FOOT', fightIQ: 'IQ' };
  const N = keys.length, R = 110, cx = 150, cy = 140;
  const pt = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / N; return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v]; };
  const ring = (v) => keys.map((_, i) => pt(i, v).map(n => n.toFixed(1)).join(',')).join(' ');
  const poly = keys.map((k, i) => pt(i, f.attrs[k] / 100).map(n => n.toFixed(1)).join(',')).join(' ');
  return `<svg viewBox="0 0 300 285" class="radar">
    ${[0.25, 0.5, 0.75, 1].map(v => `<polygon points="${ring(v)}" fill="none" stroke="rgba(160,180,230,.14)"/>`).join('')}
    ${keys.map((_, i) => { const [x, y] = pt(i, 1); return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="rgba(160,180,230,.1)"/>`; }).join('')}
    <polygon points="${poly}" fill="${f.look?.primary}" fill-opacity=".28" stroke="${f.look?.accent || '#2be4ff'}" stroke-width="2"/>
    ${keys.map((k, i) => { const [x, y] = pt(i, f.attrs[k] / 100); return `<circle cx="${x}" cy="${y}" r="3" fill="${f.look?.accent || '#2be4ff'}"/>`; }).join('')}
    ${keys.map((k, i) => { const [x, y] = pt(i, 1.17); return `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="10" font-weight="700" fill="#8a97b2" letter-spacing=".06em">${lbl[k]}</text>`; }).join('')}
  </svg>`;
}

/* ---------------- THE DIVISION (v4) ---------------- */
const pad2 = (n) => String(Math.floor(n)).padStart(2, '0');
export const fmtHMS = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${pad2(t / 3600)}:${pad2((t % 3600) / 60)}:${pad2(t % 60)}`; };
const arrow = (r) => {
  if (r.prevRank == null) return r.fights ? '<span class="mv dim">–</span>' : '<span class="mv new">NEW</span>';
  const d = r.prevRank - r.rank;
  return d > 0 ? `<span class="mv up" title="Up ${d} since the last card">▲${d}</span>` : d < 0 ? `<span class="mv dn" title="Down ${-d} since the last card">▼${-d}</span>` : '<span class="mv dim">–</span>';
};
const pills = (l5) => (l5 && l5.length) ? `<span class="form">${l5.slice(0, 5).map(x => `<i class="f-${x}">${x}</i>`).join('')}</span>` : '<span class="dim">—</span>';
const streakChip = (s) => !s ? '<span class="dim">—</span>' : `<span class="stk ${s[0] === 'W' ? 'w' : s[0] === 'L' ? 'l' : ''}">${esc(s)}</span>`;
const rookieChip = (f, car) => isRookie(f, car) ? ' <span class="chip rookie">ROOKIE</span>' : '';
/** the season header: Season N · day progress · bouts · finale countdown (ticks) */
function seasonHeader(car) {
  const el = h('section.card.dv-season');
  const paint = () => {
    const I = seasonInfo(car), st = getState();
    const day = new Date(I.startsAt).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    const pct = I.boutsTotal ? I.boutsPlayed / I.boutsTotal : I.dayFrac;
    let cd;
    if (st.phase === 'finale_show') cd = ['SEASON FINALE', 'The build-up is live', 'live'];
    else if (st.phase === 'season_wrap') cd = ['SEASON WRAP', `Season ${I.season + 1} starts in ${fmtHMS(I.endsInMs)}`, 'wrap'];
    else if (I.finaleInMs != null && I.finaleInMs > 0) cd = ['SEASON FINALE IN', fmtHMS(I.finaleInMs), ''];
    else if (I.finaleInMs != null && I.finaleInMs > -600000) cd = ['SEASON FINALE', 'Live now', 'live'];
    else cd = ['SEASON ENDS IN', fmtHMS(I.endsInMs), ''];
    el.innerHTML = `
      <div class="dvs-l"><div class="kicker">The division · ${esc(day)} UTC</div><div class="dvs-n disp">SEASON ${I.season}</div><div class="dvs-sub muted">A season is one day: 00:00–24:00 UTC. The belt changes hands only in the finale.</div></div>
      <div class="dvs-m"><div class="dvs-bar"><i style="width:${Math.round(pct * 1000) / 10}%"></i></div>
        <div class="dvs-kv"><span><b class="num">${fmtInt(I.boutsPlayed)}</b>${I.boutsTotal ? ` / ${fmtInt(I.boutsTotal)}` : ''} bouts</span><span><b class="num">${Math.round(I.dayFrac * 100)}%</b> of the day</span></div></div>
      <div class="dvs-r ${cd[2]}"><small>${cd[0]}</small><b class="disp num">${cd[1]}</b><a class="accent" href="#/">${cd[2] === 'live' ? 'Watch live ›' : 'Live fight ›'}</a></div>`;
  };
  paint();
  return { el, paint };
}
export async function pageDivision(app) {
  const d = page(app, 'dv');
  d.innerHTML = '<div class="card empty">Loading the division…</div>';
  const car = await careerNow();
  const rows = standings(car);
  const byId = Object.fromEntries(rows.map(r => [r.id, r]));
  const champRow = rows.find(r => r.champion) || rows[0];
  const conRow = rows.find(r => r.contender && !r.champion) || rows.find(r => !r.champion);
  const champ = fighterView(champRow.id, car) || api.getFighter(champRow.id), con = conRow && (fighterView(conRow.id, car) || api.getFighter(conRow.id));
  d.innerHTML = title(`Season ${seasonInfo(car).season} · Open-weight division`, 'The Division', `${rows.length} fighters. Three points for a finish, two for a decision, one for a draw. The top two at the end of the day meet in the Season Finale for the belt.`);
  const hdr = seasonHeader(car); d.append(hdr.el);
  const top = h('div.dv-top'); d.append(top);
  // the champion
  const cc = h('section.card.dv-champ'); cc.style.setProperty('--fc', champ.look?.primary);
  cc.append(portraitEl(champ, 'dvp'));
  cc.append(h('div.dvc-b', { html: `<div class="belt-big">${ICON.belt}</div><div class="kicker gold">Champion · holds the belt</div><a class="dvc-n disp" href="#/fighter/${champ.id}">${esc(champ.name)}</a><div class="rkc-s">${esc(displayName(champ))}</div>
    <div class="dvc-k"><span><small>Today</small><b class="num">${wld(champRow)}</b></span><span><small>Rank</small><b class="num">#${champRow.rank}</b></span><span><small>PTS</small><b class="num">${champRow.pts}</b></span><span><small>Form</small>${pills(champRow.last5)}</span></div>
    <div class="dvc-note muted">Defends the belt in the Season Finale${conRow ? ` against the #1 contender` : ''}. Day fights count for the table, not the belt.</div>` }));
  top.append(cc);
  // the #1 contender
  if (con) {
    const ct = h('section.card.dv-con'); ct.style.setProperty('--fc', con.look?.primary);
    const gap = conRow.pts - (rows.find(r => r.rank === (conRow.rank === 1 ? 2 : 1))?.pts ?? conRow.pts);
    ct.append(portraitEl(con, 'dvp'));
    ct.append(h('div.dvc-b', { html: `<div class="kicker">#1 contender · next in line</div><a class="dvc-n disp" href="#/fighter/${con.id}">${esc(con.name)}</a><div class="rkc-s">${esc(displayName(con))}${rookieChip(con, car)}</div>
      <div class="dvc-k"><span><small>Today</small><b class="num">${wld(conRow)}</b></span><span><small>Rank</small><b class="num">#${conRow.rank}</b></span><span><small>PTS</small><b class="num">${conRow.pts}</b></span><span><small>Streak</small>${streakChip(conRow.streak)}</span></div>
      <div class="dvc-note muted">${conRow.rank === 1 ? `Top of the table${gap > 0 ? `, ${gap} point${gap === 1 ? '' : 's'} clear` : ''}.` : 'Second in the table behind the champion.'} If the day ended now, ${esc(con.name)} fights ${esc(champ.name)} for the title.</div>` }));
    top.append(ct);
  }
  // the standings table
  const tc = h('section.card.dv-table');
  tc.innerHTML = `<div class="card-h"><span class="h-ico">${ICON.trophy}</span><h2>Standings</h2><span class="sub">Tap a column to sort · tap a fighter for the profile</span></div><div class="dv-scroll"><table class="tbl dv-tbl"><thead></thead><tbody></tbody></table></div>
    <div class="dv-legend muted"><span><span class="tl-sw"></span>Title line: the champion and the #1 contender meet in the Season Finale</span><span>Tiebreak: PTS → win % → head-to-head → finishes → fewer losses</span><a class="accent" href="#/seasons">Past seasons ›</a></div>`;
  d.append(tc);
  const COLS = [
    ['rank', '#', (r) => r.rank, ''], ['mv', '', null, 'hide-xs'], ['name', 'Fighter', (r) => api.getFighter(r.id)?.name || r.id, ''],
    ['rec', 'W-L-D', (r) => r.w * 1000 - r.l, 'r'], ['pts', 'PTS', (r) => r.pts, 'r'], ['winPct', 'Win %', (r) => r.winPct, 'r hide-sm'],
    ['ko', 'KO', (r) => r.ko, 'r hide-sm'], ['sub', 'SUB', (r) => r.sub, 'r hide-sm'], ['dec', 'DEC', (r) => r.dec, 'r hide-sm'],
    ['streak', 'Streak', (r) => streakVal(r.streak), 'r hide-xs'], ['last5', 'Last 5', (r) => (r.last5 || []).filter(x => x === 'W').length, 'r'],
  ];
  let sortK = 'rank', asc = true;
  const thead = tc.querySelector('thead'), tbody = tc.querySelector('tbody');
  function paintTable() {
    thead.innerHTML = `<tr>${COLS.map(([k, l, f, c]) => `<th class="${c} ${f ? 'sort' : ''} ${sortK === k ? 'on ' + (asc ? 'asc' : 'desc') : ''}" data-k="${k}">${l}</th>`).join('')}</tr>`;
    const col = COLS.find(c => c[0] === sortK);
    const list = rows.slice().sort((a, b) => { const x = col[2](a), y = col[2](b); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * (asc ? 1 : -1) || a.rank - b.rank; });
    const byRank = sortK === 'rank' && asc;
    tbody.innerHTML = list.map(r => { const f = api.getFighter(r.id) || { name: r.id };
      return `<tr class="click ${r.champion ? 'is-champ' : ''} ${r.contender ? 'is-con' : ''} ${byRank && r.rank === 2 ? 'tl' : ''}" data-id="${esc(r.id)}">
        <td>${r.champion ? `<span class="rank-badge champ" title="Champion">C</span>` : `<span class="rank-badge">${r.rank}</span>`}</td>
        <td class="hide-xs">${arrow(r)}</td>
        <td><span class="tf"><i style="background:${teamColor(f)}"></i><span class="dv-f"><b>${esc(f.name)}</b>${r.champion ? ' <span class="chip title">C</span>' : r.contender ? ' <span class="chip con">#1 CONTENDER</span>' : ''}${rookieChip(f, car)}<small class="muted">“${esc(f.nickname || '')}” <span class="stc">${esc(STYLE_LABEL[f.style] || f.style || '')}</span></small></span></span></td>
        <td class="r num"><b>${wld(r)}</b></td><td class="r num"><b class="pts">${r.pts}</b></td><td class="r num hide-sm">${r.fights ? Math.round(r.winPct * 100) + '%' : '—'}</td>
        <td class="r num hide-sm">${r.ko}</td><td class="r num hide-sm">${r.sub}</td><td class="r num hide-sm">${r.dec}</td>
        <td class="r hide-xs">${streakChip(r.streak)}</td><td class="r">${pills(r.last5)}</td></tr>`; }).join('');
  }
  thead.addEventListener('click', (e) => { const th = e.target.closest('th.sort'); if (!th) return; const k = th.dataset.k; if (sortK === k) asc = !asc; else { sortK = k; asc = k === 'rank' || k === 'name'; } paintTable(); });
  tbody.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = '#/fighter/' + tr.dataset.id; });
  paintTable();
  const iv = setInterval(() => hdr.paint(), 1000);
  return () => clearInterval(iv);
}
export const pageRankings = pageDivision;

/* ---------------- the season archive ---------------- */
export async function pageSeasons(app) {
  const d = page(app, 'ss');
  d.innerHTML = '<div class="card empty">Loading the archive…</div>';
  const car = await careerNow();
  const arc = seasonArchive(car);
  const I = seasonInfo(car);
  d.innerHTML = title('The division · archive', 'Seasons', 'Every season is one day. The champion is whoever walks out of the Season Finale with the belt.');
  // the current season, as a teaser
  const curCh = api.getFighter(I.champion) || api.getFighter(standings(car).find(r => r.champion)?.id);
  d.append(h('a.card.ss-now', { href: '#/division', html: `<div class="kicker">In progress</div><div class="ssn-n disp">SEASON ${I.season}</div><div class="muted">${fmtInt(I.boutsPlayed)} bouts so far${curCh ? ` · champion ${esc(curCh.name)}` : ''}</div><span class="accent">Live standings ›</span>` }));
  if (!arc.some(a => !a.legacy)) d.append(h('div.card.empty.ss-empty', `No day-long season finished yet: season ${I.season} is the first. It goes into the archive after its Season Finale at midnight UTC.`));
  if (!arc.length) return;
  const grid = h('div.ss-grid'); d.append(grid);
  for (const S of arc) {
    const ch = api.getFighter(S.champion?.id ?? S.champion) || { name: String(S.champion || '—'), look: {} };
    const FR = S.finaleResult, fr = FR && typeof FR === 'object' ? FR : null;
    const opp = fr ? api.getFighter(fr.loser ?? (fr.red === (S.champion?.id ?? S.champion) ? fr.blue : fr.red)) : null;
    const sec = h('section.card.ss-card'); sec.style.setProperty('--fc', ch.look?.primary || '#ffc940');
    const table = (S.table || []).slice(0, 10);
    sec.innerHTML = `
      <div class="ssc-h"><div class="ssc-por"></div><div><div class="kicker gold">Season ${S.season} champion</div><div class="ssc-n disp">${esc(ch.name)}</div>
        <div class="muted">${fr ? `${fr.changed === true ? '<b class="gold">New champion</b> · ' : fr.changed === false ? 'Defended · ' : ''}${esc(fr.method || '')}${fr.detail ? ' · ' + esc(fr.detail) : ''}${opp ? ' vs ' + esc(opp.name) : ''}${fr.round ? ` · R${fr.round}` : ''}` : typeof FR === 'string' ? esc(FR) : S.legacy ? `Season 1 (2-round rules) · ${S.bouts ? fmtInt(S.bouts) + ' bouts · ' : ''}frozen` : ''}</div></div><div class="belt-sm">${ICON.belt}</div></div>
      <table class="tbl ss-tbl"><thead><tr><th>#</th><th>Fighter</th><th class="r">W-L-D</th>${table[0]?.pts != null ? '<th class="r">PTS</th>' : '<th class="r">Win %</th>'}</tr></thead><tbody>
      ${table.map((r, i) => { const f = api.getFighter(r.id) || { name: r.id }; return `<tr class="click" onclick="location.hash='#/fighter/${esc(r.id)}'"><td>${r.champion || (r.id === (S.champion?.id ?? S.champion)) ? '<span class="rank-badge champ">C</span>' : `<span class="rank-badge">${r.rank ?? i + 1}</span>`}</td><td><span class="tf"><i style="background:${teamColor(f)}"></i><b>${esc(f.name)}</b></span></td><td class="r num">${r.w ?? 0}-${r.l ?? 0}${r.d ? '-' + r.d : ''}</td><td class="r num">${r.pts != null ? r.pts : Math.round((r.winPct ?? 0) * 100) + '%'}</td></tr>`; }).join('')}
      </tbody></table>`;
    sec.querySelector('.ssc-por').append(portraitEl(ch, 'sm'));
    grid.append(sec);
  }

}
/** "Season 1 final standings": the frozen season-1 champion, records and title history */
function season1Panel(s1) {
  const recs = s1.records || {};
  const ids = Object.keys(recs).filter(id => api.getFighter(id));
  const pct = (r) => { const n = (r.w || 0) + (r.l || 0) + (r.d || 0); return n ? ((r.w || 0) + 0.5 * (r.d || 0)) / n : 0; };
  ids.sort((a, b) => (a === s1.champion ? -1 : b === s1.champion ? 1 : pct(recs[b]) - pct(recs[a]) || (recs[b].w || 0) - (recs[a].w || 0)));
  const th = Array.isArray(s1.titleHistory) ? s1.titleHistory : [];
  const reigns = {}; th.forEach(x => { const r = reigns[x.id] || (reigns[x.id] = { n: 0, def: 0 }); r.n++; r.def += x.defences || 0; });
  const ch = api.getFighter(s1.champion);
  const sec = h('section.card.s1-panel');
  sec.innerHTML = `
    <div class="card-h"><span class="h-ico">${ICON.trophy}</span><h2>Season 1 final standings</h2><span class="sub">${s1.lastCycle != null ? `${fmtInt(s1.lastCycle + 1)} bouts · ` : ''}2 rounds a fight · frozen</span></div>
    <div class="s1-grid">
      <div class="s1-champ" style="--fc:${ch?.look?.primary || '#ffc940'}">
        <div class="belt-big">${ICON.belt}</div><div class="kicker gold">Season 1 champion</div>
        <div class="rkc-n disp">${esc(ch?.name || s1.champion)}</div><div class="rkc-r num">${recTxt(recs[s1.champion])}</div>
        <div class="s1-reigns"><div class="br-t">Title reigns</div>${Object.entries(reigns).sort((a, b) => b[1].n - a[1].n || b[1].def - a[1].def).slice(0, 6).map(([id, r]) => `<div class="s1-rg"><span class="tf"><i style="background:${teamColor(api.getFighter(id))}"></i><b>${esc(api.getFighter(id)?.name || id)}</b></span><span class="num">${r.n}× · ${r.def} def.</span></div>`).join('') || '<div class="dim">No title changes.</div>'}</div>
      </div>
      <div class="s1-table"><table class="tbl"><thead><tr><th>#</th><th>Fighter</th><th class="r">Record</th><th class="r">Win %</th><th class="r hide-sm">KO</th><th class="r hide-sm">SUB</th><th class="r hide-sm">DEC</th></tr></thead><tbody>${ids.map((id, i) => { const f = api.getFighter(id), r = recs[id];
        return `<tr onclick="location.hash='#/fighter/${id}'" class="click"><td>${id === s1.champion ? '<span class="rank-badge champ">C</span>' : `<span class="rank-badge">${i}</span>`}</td><td><span class="tf"><i style="background:${teamColor(f)}"></i><b>${esc(f.name)}</b></span></td><td class="r num">${recTxt(r)}</td><td class="r num">${Math.round(pct(r) * 100)}%</td><td class="r num hide-sm">${r.ko ?? 0}</td><td class="r num hide-sm">${r.sub ?? 0}</td><td class="r num hide-sm">${r.dec ?? 0}</td></tr>`; }).join('')}</tbody></table></div>
    </div>
    ${th.length ? `<div class="s1-hist"><div class="br-t">Title history <small>most recent first</small></div><div class="s1-chain">${th.slice(0, 12).map(x => `<span class="s1-link" style="--oc:${teamColor(api.getFighter(x.id))}"><b>${esc(api.getFighter(x.id)?.name || x.id)}</b><small>from #${x.from} · ${x.defences || 0} def.</small></span>`).join('')}</div></div>` : ''}`;
  return sec;
}

export async function pageResults(app, { params } = {}) {
  const d = page(app);
  d.innerHTML = title('The division · latest bouts', 'Results', 'Tap a bout for the judges’ scorecards (round by round), the key stats and the on-chain record. Every fight is reproducible from its seed.') + '<div class="card res-list"><div class="empty">Simulating the last 24 fights…</div></div>';
  const car = await careerNow();
  const SN = seasonInfo(car).season;
  const rows = Array.isArray(car?.history) && car.history.length
    ? car.history.map(x => normSummary(x)).filter(x => x && api.getFighter(x.red) && api.getFighter(x.blue)).slice(0, 30).map(x => ({ cycle: x.cycle, sum: x, season: x.season, red: api.getFighter(x.red), blue: api.getFighter(x.blue), mu: { title: x.title, main: x.raw?.main, finale: x.raw?.finale, rounds: x.rounds }, rounds: x.rounds, fight: { result: { winner: x.winner, method: x.method, round: x.round, time: x.time, detail: x.detail } } }))
    : (await lastFights(24)).map(x => ({ ...x, season: SN }));
  const tot = { KO: 0, TKO: 0, SUB: 0, DEC: 0, SPLIT: 0, DRAW: 0 }; rows.forEach(r => tot[r.fight.result.method] = (tot[r.fight.result.method] || 0) + 1);
  d.querySelector('.res-list').innerHTML = `<div class="res-sum">${[['KO/TKO', tot.KO + tot.TKO], ['Submissions', tot.SUB], ['Decisions', tot.DEC + tot.SPLIT], ['Draws', tot.DRAW]].map(([l, v]) => `<div><b class="num disp">${v}</b><small>${l}</small></div>`).join('')}</div>
    <table class="tbl res-tbl"><thead><tr><th>Bout</th><th>Winner</th><th class="hide-sm">Loser</th><th>Method</th><th class="r">Round</th><th class="r">Time</th><th class="r hide-sm"></th></tr></thead><tbody>
    ${rows.map((x, i) => { const R = x.fight.result, W = R.winner == null ? null : R.winner ? x.blue : x.red, Lr = R.winner == null ? null : R.winner ? x.red : x.blue;
      const nR = x.rounds || x.fight.rounds || (x.mu.title ? 5 : 3), bb = boutBadge(x.mu);
      const ok = x.season == null || x.season === SN || x.sum?.raw?.roundCards;
      return `<tr class="${ok ? 'click xp' : ''}" data-i="${i}"><td class="num muted"><span class="xp-car">›</span>${boutTxt(x.cycle, true)}${bb ? ` <span class="chip title ${isFinale(x.mu) ? 'fin' : ''}">${isFinale(x.mu) ? 'Finale' : 'Main event'}</span>` : ''}<br><small class="dim">${fmtTime(fightStartMs(x.cycle))}</small></td>
      <td><span class="tf"><i style="background:${W ? teamColor(W) : '#777'}"></i><b>${esc(W?.name || 'Draw')}</b></span>${W ? '' : `<small class="muted"> ${esc(x.red.name)} vs ${esc(x.blue.name)}</small>`}</td>
      <td class="hide-sm muted">${esc(Lr?.name || '')}</td><td><b class="meth m-${R.method}">${esc(R.method === 'SUB' ? 'SUB' : R.method)}</b> <span class="muted hide-xs">${esc(R.detail || '')}</span></td>
      <td class="r num">${R.round}<small class="dim">/${nR}</small></td><td class="r num">${fmtClock(R.time)}</td><td class="r hide-sm"><a class="accent" href="#/verify?cycle=${x.cycle}">Verify</a></td></tr>`; }).join('')}</tbody></table>`;
  wireCards(d.querySelector('.res-tbl tbody'), (el) => { const x = rows[+el.dataset.i]; return boutCard(x.cycle, x.sum || null); });
  // deep link: #/results?open=<bout cycle> (or ?open=dec: the latest decision) expands that scorecard
  const want = params?.get('open');
  if (want != null) {
    const i = want === 'dec' ? rows.findIndex(x => ['DEC', 'SPLIT', 'DRAW'].includes(x.fight.result.method)) : rows.findIndex(x => String(x.cycle) === want);
    const tr = i >= 0 && d.querySelector(`.res-tbl tr[data-i="${i}"]`);
    if (tr) { tr.click(); setTimeout(() => tr.scrollIntoView({ block: 'center', behavior: 'instant' }), 50); }
  }
}

export async function pagePredictors(app) {
  const d = page(app);
  let rows = [];
  try { rows = await api.leaderboard(getState().cycle, 25); } catch (e) { console.warn(e); }
  rows = (rows || []).map(r => ({ name: r.handle ?? r.name ?? r.user ?? r.id, pts: r.pts ?? r.balance ?? r.points ?? 0, you: !!(r.you || r.isYou || r.name === 'YOU' || r.handle === 'YOU') }));
  await ensureReveal(); rows.forEach(r => { if (r.you) r.pts = shownBalance(); }); // payouts wait for the announcement
  rows.sort((a, b) => b.pts - a.pts);
  rows.forEach(r => { r.bot = !r.you; });   // the 25 seeded rows are demo bots, not real players (wallet rows also carry bot: true)
  const yi = rows.findIndex(r => r.you);
  d.innerHTML = title('Free play · the betting points table', 'Predictors', 'Everyone starts with 10,000 PTS. The other rows are demo bots for now, not real players. Free points: no real money.') + `
    <div class="lb-wrap">
      <div class="card lb-you"><div class="kicker">Your standing</div><div class="lby-r disp num">${yi >= 0 ? '#' + (yi + 1) : '—'}</div><div class="lby-p num">${fmtInt(shownBalance())} <small>PTS</small></div><a class="btn btn-sm" href="#/">Make a prediction</a></div>
      <div class="card"><table class="tbl"><thead><tr><th>#</th><th>Player</th><th class="r">Points</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr class="${r.you ? 'me' : ''}"><td>${i < 3 ? `<span class="medal m${i}">${i + 1}</span>` : `<span class="rank-badge">${i + 1}</span>`}</td><td><b>${esc(r.you ? 'YOU' : r.name)}</b>${r.bot ? ' <span class="chip">DEMO BOT</span>' : ''}</td><td class="r num"><b>${fmtInt(r.pts)}</b></td></tr>`).join('')}
      </tbody></table></div></div>`;
}

export const pageLeaderboard = pagePredictors;

export async function pageBets(app, { shell }) {
  // a bet on the current bout shows no result before Vince announces it (js/ui/reveal.js): learn when that is first
  const cyc = getState().cycle;
  if (walletHistory().some(b => b.cycle === cyc)) await ensureReveal(cyc);
  const d = page(app);
  const all = shownHistory(), walletBalance = shownBalance;
  let timer = 0;
  if (all.some(b => b.hidden)) { const ms = revealMsOf(cyc); timer = setTimeout(() => { if (d.isConnected) pageBets(app, { shell }); }, ms == null ? 5000 : Math.max(200, ms - Date.now() + 50)); }
  const open = all.filter(b => b.status === 'open'), done = all.filter(b => b.status !== 'open');
  const staked = done.reduce((a, b) => a + b.pts, 0), back = done.reduce((a, b) => a + (b.payout || 0), 0), pnl = back - staked;
  const lbl = (b) => betLabel(b.cycle, b.marketId, b.outcomeId) || {};
  const row = (b) => { const L = lbl(b); return `<tr><td class="num muted">#${b.cycle}</td><td><b>${esc(L.label || b.outcomeId)}</b><br><small class="muted">${esc(L.market || b.marketId)}${L.red ? ` · ${esc(L.red)} vs ${esc(L.blue)}` : ''}</small></td>
    <td class="r num">${fmtInt(b.pts)}</td><td class="r num">${fmtCents(b.price)}</td><td class="r num hide-sm">${fmtP(b.shares)}</td>
    <td class="r">${b.status === 'open' ? '<span class="chip open">OPEN</span>' : `<span class="chip ${b.status}">${b.status.toUpperCase()}</span>`}</td>
    <td class="r num ${b.status === 'won' ? 'green' : b.status === 'lost' ? 'red' : ''}">${b.status === 'open' ? '<span class="muted">pays ' + fmtP(b.shares) + '</span>' : (b.payout - b.pts >= 0 ? '+' : '') + fmtP(Math.round((b.payout - b.pts) * 100) / 100)}</td></tr>`; };
  const tbl = (rows, empty) => rows.length ? `<table class="tbl"><thead><tr><th>Bout</th><th>Prediction</th><th class="r">Stake</th><th class="r">Price</th><th class="r hide-sm">Shares</th><th class="r">Status</th><th class="r">P&amp;L</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table>` : `<div class="empty">${empty}</div>`;
  d.innerHTML = title('Free-play wallet', 'My bets', '') + `
    <div class="kpis">
      <div class="card kpi"><small>Balance</small><b class="num disp">${fmtP(walletBalance())}</b><span>PTS${walletBalance() < 1 && api.topUp ? ' <button class="btn btn-sm wb-top">Top up / reset to 10,000</button>' : ''}</span></div>
      <div class="card kpi"><small>Open predictions</small><b class="num disp">${open.length}</b><span>${fmtInt(open.reduce((a, b) => a + b.pts, 0))} PTS staked</span></div>
      <div class="card kpi"><small>Settled</small><b class="num disp">${done.length}</b><span>${done.filter(b => b.status === 'won').length} won</span></div>
      <div class="card kpi ${pnl >= 0 ? 'kpos' : 'kneg'}"><small>Profit / loss</small><b class="num disp">${pnl >= 0 ? '+' : ''}${fmtP(Math.round(pnl * 100) / 100)}</b><span>PTS all time</span></div>
    </div>
    <div class="card"><div class="card-h"><h2>Open</h2></div>${tbl(open, 'No open predictions. <a class="accent" href="#/">Predictions open 2 minutes before every fight →</a>')}</div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h2>Settled</h2></div>${tbl(done.slice(0, 100), 'Nothing settled yet.')}</div>`;
  d.querySelector('.wb-top')?.addEventListener('click', () => {
    const r = api.topUp && api.topUp();
    if (r && r.ok) { toast('Wallet topped up', 'Back to 10,000 PTS. Your history is kept.', 'ok'); shell?.refreshBalance?.(true); pageBets(app, { shell }); }
    else toast('No top-up', (r && r.error) || 'Top-ups are only for an empty wallet.', 'info');
  });
  return () => clearTimeout(timer);
}

export async function pageVerify(app, { params }) {
  const d = page(app);
  const s = getState();
  const want = params.get('cycle') != null ? parseInt(params.get('cycle'), 10) : s.cycle;
  d.innerHTML = title('Provably fair', 'Verify a fight', '') + `
    <div class="vf-grid">
      <div class="card vf-how"><div class="card-b">
        <h3 class="disp">How it works</h3>
        <ol><li>Every bout number has a seed: <code>sha256("ai-sports:v4:" + bout)</code>.</li>
        <li>Each bout's fighters, rounds and <b>sha256(seed)</b> are written on chain (Solana devnet) before the preview.</li>
        <li>Anyone can re-run the simulation from the seed and the career of every earlier bout.</li>
        <li>Same fighters + same seed = the same fight, frame for frame, in any browser.</li></ol>
        <p class="muted"><b>What this proves today:</b> the seed is public (you can compute it from the bout number), so this shows every fight is consistent and re-playable, that nobody changed a result after the fact. It does <b>not</b> prove the fight was unpredictable in advance. Secret-seed mode (a seed only revealed at the betting lock) comes before any real money.</p>
        <p class="muted">The odds come from 300 Monte Carlo simulations on other seeds (<code>sha256("mc:" + bout + ":" + i)</code>).</p>
      </div></div>
      <div class="card vf-run"><div class="card-b">
        <form class="vf-form"><label>Bout #</label><input class="num" type="number" min="0" value="${want}"><button class="btn">Verify</button><button type="button" class="btn btn-ghost vf-cur">Current bout</button></form>
        <div class="vf-out"></div>
      </div></div>
    </div>`;
  const out = d.querySelector('.vf-out'), inp = d.querySelector('input');
  async function run(c) {
    out.innerHTML = '<div class="empty">Re-running the simulation…</div>';
    const st = getState();
    const ref0 = await getFight(c);
    const mu = ref0.mu, red = ref0.red, blue = ref0.blue;
    const seed = await api.fightSeed(c), hash = await api.seedHash(seed);
    const isFuture = c > st.cycle;
    const notYet = c === st.cycle && !fightOver(c, (await getFight(c)).fight, st);
    const nR = ref0.rounds || ref0.simArgs?.rounds || 3;
    const t0 = performance.now();
    const simArgs = { ...ref0.simArgs, season: ref0.simArgs?.season ?? api.schedule.seasonOf(c) };   // explicit engine season
    const a = api.simulateFight({ ...simArgs });
    const b = api.simulateFight({ ...simArgs });
    const ms = performance.now() - t0;
    const fa = await api.sha256Hex(JSON.stringify(a)), fb = await api.sha256Hex(JSON.stringify(b));
    const ref = (await getFight(c)).fight, fr = await api.sha256Hex(JSON.stringify(ref));
    const R = a.result, W = R.winner == null ? null : R.winner ? blue : red;
    const hide = isFuture || notYet;
    out.innerHTML = `
      <div class="vf-match"><span class="c0 disp">${esc(red.name)}</span><i>vs</i><span class="c1 disp">${esc(blue.name)}</span>${mu.title ? '<span class="chip title">Main event · 5 rounds</span>' : '<span class="chip">3 rounds</span>'}</div>
      <div class="vf-kv"><small>Seed hash (commitment)</small><code>${hash}</code></div>
      <div class="vf-kv"><small>Seed (public: sha256("ai-sports:v4:" + ${c}))</small><code>${seed}</code></div>
      <div class="vf-kv"><small>sha256(seed) = commitment?</small><b class="${(await api.seedHash(seed)) === hash ? 'green' : 'red'}">${(await api.seedHash(seed)) === hash ? '✓ Match' : '✗ Mismatch'}</b></div>
      ${hide ? '<div class="vf-kv"><small>Result</small><b>Hidden until the fight is over (no spoilers).</b></div>' : `
      ${ref0.simArgs?.brains ? `<div class="vf-kv"><small>Agent brains (inputs)</small><b>Derived from the deterministic career chain of every bout before #${c}</b></div>` : ''}
      <div class="vf-kv"><small>Re-simulated result</small><b>${esc(W ? W.name : 'Draw')} · ${esc(R.method)} · ${esc(R.detail || '')} · R${R.round}/${nR} ${fmtClock(R.time)}</b></div>
      <div class="vf-kv"><small>FightData fingerprint (run 1 / run 2 / broadcast)</small><code>${fa.slice(0, 16)} / ${fb.slice(0, 16)} / ${fr.slice(0, 16)}</code></div>
      <div class="vf-ok ${fa === fb && fa === fr ? '' : 'bad'}">${fa === fb && fa === fr ? `${ICON.shield}<span><b>Verified.</b> ${a.frames.length.toLocaleString()} frames and ${a.events.length} events are byte-identical to the broadcast. Simulated in ${ms.toFixed(1)} ms.</span>` : '<span><b>Mismatch.</b> The re-run differs from the broadcast.</span>'}</div>`}`;
  }
  d.querySelector('.vf-form').addEventListener('submit', (e) => { e.preventDefault(); const c = parseInt(inp.value, 10); if (c >= 0) { history.replaceState(null, '', '#/verify?cycle=' + c); run(c); } });
  d.querySelector('.vf-cur').addEventListener('click', () => { inp.value = getState().cycle; run(getState().cycle); });
  run(want);
}

const SPORT_INFO = {
  boxing: { name: 'Boxing', tag: 'Twelve rounds of pure hands', blurb: 'Jab-first AI pugilists in a classic squared circle. Pound-for-pound rankings, title belts and scoring by three judges.', when: 'Q1 2027', icon: 'glove', hue: '#ff3448' },
  tennis: { name: 'Tennis', tag: 'Grand slams, never rained off', blurb: 'AI players with real serve speeds, spin models and stamina across five-set epics. Live point-by-point markets.', when: 'Q2 2027', icon: 'ball', hue: '#d7ff3f' },
  darts: { name: 'Darts', tag: 'One hundred and eightyyy!', blurb: 'Precision throwing bots with tremor, pressure and checkout nerves modelled. Leg and set betting, nine-dart specials.', when: 'Q1 2027', icon: 'dart', hue: '#ffc940' },
  'robot-sumo': { name: 'Robot Sumo', tag: 'Push. Lift. Flip.', blurb: 'Heavyweight robots in the dohyō. Three-second bouts, pure physics, and a lot of flipping.', when: 'Q2 2027', icon: 'sumo', hue: '#ff6a00' },
  snooker: { name: 'Snooker', tag: 'The long game', blurb: 'AI cue artists with real ball physics. Frame betting, century breaks and safety battles at 3am.', when: 'Q3 2027', icon: 'cue', hue: '#1fe08f' },
  fencing: { name: 'Fencing', tag: 'Right of way, at machine speed', blurb: 'Épée, foil and sabre between AI duellists. Touch-by-touch markets and slow-motion replays.', when: 'Q3 2027', icon: 'foil', hue: '#2be4ff' },
  'table-tennis': { name: 'Table Tennis', tag: 'Spin wars', blurb: 'Rallies at 100 km/h with full spin simulation. Point, game and match markets, around the clock.', when: 'Q2 2027', icon: 'paddle', hue: '#ff4fa8' },
};
const SPORT_ART = {
  glove: '<path d="M60 150 V90 Q60 50 100 50 H130 Q160 50 160 85 V120 Q160 150 130 150 Z" /><path d="M60 120 H35 Q25 120 25 105 V95 Q25 80 40 80 H60" /><path d="M70 150 V175 H150 V150"/>',
  ball: '<circle cx="100" cy="100" r="62"/><path d="M45 70 Q100 100 45 135 M155 65 Q100 100 155 135"/>',
  dart: '<circle cx="100" cy="100" r="66"/><circle cx="100" cy="100" r="44"/><circle cx="100" cy="100" r="22"/><circle cx="100" cy="100" r="5"/><path d="M100 100 L170 30 M160 26 L176 24 L174 40"/>',
  sumo: '<circle cx="100" cy="100" r="70"/><rect x="62" y="80" width="30" height="40" rx="6"/><rect x="108" y="80" width="30" height="40" rx="6"/><path d="M92 100 H108"/>',
  cue: '<circle cx="80" cy="120" r="16"/><circle cx="114" cy="120" r="16"/><circle cx="97" cy="92" r="16"/><path d="M20 180 L150 60"/>',
  foil: '<path d="M30 170 L160 40 M150 36 L164 50 M40 150 L50 160 M25 165 L35 175"/><path d="M170 170 L60 60 M56 70 L70 56"/>',
  paddle: '<circle cx="85" cy="85" r="45"/><path d="M115 115 L155 155"/><circle cx="150" cy="60" r="9"/>',
};
export async function pageSport(app, { arg }) {
  const s = SPORT_INFO[arg];
  const d = page(app, 'sport');
  if (!s) { d.innerHTML = '<div class="card empty">Unknown sport.</div>'; return; }
  const k = 'ais.notify.' + arg;
  d.innerHTML = `<div class="sp-hero" style="--hue:${s.hue}">
      <div class="sp-art"><svg viewBox="0 0 200 200" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${SPORT_ART[s.icon]}</svg></div>
      <div class="sp-b">
        <div class="kicker"><span class="chip">Coming ${s.when}</span></div>
        <h1 class="disp">AI ${esc(s.name)}</h1>
        <div class="sp-tag disp">${esc(s.tag)}</div>
        <p>${esc(s.blurb)}</p>
        <div class="sp-cta"><button class="btn sp-notify">${localStorage.getItem(k) ? '✓ You will be notified' : 'Notify me at launch'}</button><a class="btn btn-ghost" href="#/"><span class="live-dot"></span> Watch MMA live now</a></div>
      </div>
    </div>
    <div class="sp-feats">${[['Independent AI athletes', 'Every competitor is its own agent with its own model of the game.'], ['Provably fair', 'Every match is simulated from a committed seed you can verify.'], ['Free-play predictions', 'Polymarket-style markets with points, never real money.']].map(([a, b]) => `<div class="card"><div class="card-b"><b>${a}</b><p class="muted">${b}</p></div></div>`).join('')}</div>`;
  d.querySelector('.sp-notify').addEventListener('click', (e) => { localStorage.setItem(k, '1'); e.target.textContent = '✓ You will be notified'; toast('You are on the list', `We will tell you when AI ${s.name} goes live.`, 'ok'); });
}
export async function pageNotFound(app) { const d = page(app); d.innerHTML = '<div class="card empty">Page not found. <a class="accent" href="#/">Go to the live fight</a></div>'; }
