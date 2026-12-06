// ROBO ARENA live channel page (#/robo). The wall clock (js/robo/channel/schedule.js) drives everything:
//   preview 60 s  bets open, tale of the tape + build-team notes + odds; the slot's match is simulated in a Web Worker
//   intro 15 s    bets lock, the robots roll out
//   match 180 s   playback in sync with the clock (late joiners seek); an early finish fills the rest with replays
//   post 45 s     Vince announces -> the result is revealed -> bets settle; "Verified" = our sim's hash vs the API summary
// Never a blank screen: until the sim is ready a progress card covers the stage.
import { ROSTER } from '../../robo/roster.js';
import { BUILD_TEAMS } from '../../robo/teams.js';
import { METHOD_LABEL, settledMap, teamLabel } from '../../robo/channel/markets.js';
import { rstate, upcoming, isDevClock, RDEV, programmeT, wallOfProgramme } from './clock.js';
import { getCtx, argsFor, bookFor, simSlot, simEstimate, apiSummary, getSeason, planOf, rememberSummary, apiAvailable, previewOf, postOf } from './data.js';
import { mountMixer } from '../../audio/mixer.js';
import { gfxHTML, podsOf, multiLabel } from './gfx.js';
import { createRoboMarkets } from './markets.js';
import { settleKey, tagOf, noteRevealRobo, isRevealedRobo } from './glue.js';
import { replayPlan } from '../../audio/robo-script.js';
import { h, esc, fmtClock, fmtPct, fmtTime, fmtInt, ICON } from '../util.js';
import { ARCH_LABEL, MODE_LABEL, robotName, robotChip, matchTitle, recStr } from './common.js';

const R = (id) => ROSTER.find(r => r.id === id);
const pad2 = (n) => String(Math.floor(n)).padStart(2, '0');
const fmtHMS = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return t >= 3600 ? `${pad2(t / 3600)}:${pad2((t % 3600) / 60)}:${pad2(t % 60)}` : `${pad2(t / 60)}:${pad2(t % 60)}`; };
const TEAM_COL = ['#ff5a1f', '#2f86ff', '#1fe08f', '#ffc940'];

export async function mountRoboLive(app, shell) {
  app.innerHTML = '';
  const root = h('div.live.robo.rb-live.page-enter');
  root.innerHTML = `
    <div class="ev-head rb-head">
      <div class="eh-l"><span class="chip live"><span class="live-dot" style="background:#fff"></span>LIVE</span><span class="eh-title disp">Robo Arena</span><span class="eh-bout num rb-tag"></span><span class="rb-mode"></span></div>
      <div class="eh-m disp rb-title"></div>
      <div class="eh-r"><span class="rb-mix"></span><span class="rb-phase"></span></div>
    </div>
    <div class="live-grid">
      <section class="stage-col">
        <div class="rb-stage nohud">
          <div class="rb-view"></div>
          <div class="rb-ov rb-load"><div class="rbl-in"><div class="rbl-k">ROBO ARENA</div><div class="rbl-t disp">Warming up the arena…</div><div class="bar rbl-bar"><i style="width:0%"></i></div><div class="rbl-s"></div></div></div>
          <div class="rb-ov rb-card" hidden></div>
          <div class="rb-gfx" hidden></div>
          <div class="rb-banner" hidden></div>
          <div class="rb-cap" hidden></div>
          <div class="rb-clock" hidden><span class="rbc-p"></span><b class="num rbc-t"></b></div>
        </div>
        <div class="under rb-under">
          <div class="card rb-feed"><div class="card-h"><span class="h-ico">${ICON.chart}</span><h2>Arena feed</h2><span class="sub rbf-sub">Waiting for the match</span></div><div class="rbf-list"></div></div>
          <div class="card rb-dmg"><div class="card-h"><span class="h-ico">${ICON.chart}</span><h2>Damage</h2><span class="sub">Dealt · taken</span></div><div class="card-b rbd-b"></div></div>
        </div>
      </section>
      <aside class="side-col">
        <div class="mk-slot"></div>
        <div class="card rb-next"><div class="card-h"><span class="h-ico">${ICON.cal}</span><h2>Up next</h2><a class="sub" href="#/robo/schedule">Full schedule ›</a></div><div class="rbn-list"></div></div>
      </aside>
    </div>
    <div class="lower-grid rb-lower">
      <div class="card tape rb-tape"><div class="card-h"><span class="h-ico">${ICON.tape}</span><h2>Tale of the tape</h2><span class="sub rbt-sub"></span></div><div class="rbt-b"></div></div>
      <div class="lg-col">
        <div class="card fair rb-ver"><div class="card-h"><span class="h-ico">${ICON.shield}</span><h2>Verified match</h2><span class="chip rbv-chip">PENDING</span></div><div class="card-b rbv-b"></div></div>
      </div>
    </div>`;
  app.append(root);
  const q = (s) => root.querySelector(s);
  let mixerCtl = null; try { mixerCtl = mountMixer(q('.rb-mix'), { label: 'Mix' }); } catch (e) { console.warn('[robo] mixer', e); }
  const gfxEl = q('.rb-gfx');
  const stage = q('.rb-stage'), view = q('.rb-view'), loadOv = q('.rb-load'), card = q('.rb-card'), banner = q('.rb-banner'), cap = q('.rb-cap'), clockEl = q('.rb-clock');
  const markets = createRoboMarkets(q('.mk-slot'), { onBalance: (bump) => shell.refreshBalance(bump) });

  let alive = true, viewer = null, viewerErr = null, cur = null, timer = 0, show = null;
  // the viewer (three.js) loads in the background; the page works without it (cards + feed)
  const viewerP = import('../../robo/render/viewer.js').then(m => m.createRoboViewer(view, { quality: undefined }))
    .then(v => { if (!alive) { v.dispose(); return null; } viewer = v; if (cur?.md && !cur.loaded) loadIntoViewer(); return v; })
    .catch(e => { viewerErr = e; console.error('[robo] viewer failed', e); return null; });
  // the commentary/show (js/audio/robo-show.js, ROBO-SHOW): optional; the page degrades to its own captions without it
  const lower = h('div.rb-lower3', { hidden: true }); stage.append(lower);
  import('./show-hook.js').then(m => m.createShow(shell, {
    onCaption: (c) => (c ? caption(c.name || c.speaker, c.text, c.color, c.role) : caption('', '')),
    onLowerThird: (i) => { if (!i) { lower.hidden = true; return; } const ml = multiLabel(i.id); lower.innerHTML = `<b class="disp">${esc(i.name || '')}${ml ? ` <em class="rb-multi">${esc(ml)}</em>` : ''}</b><span>${esc([i.nickname, i.crew?.name || i.crew, i.record ? `${i.record.w}-${i.record.l} today` : ''].filter(Boolean).join(' · '))}</span>`; lower.hidden = false; },
    // Vince has named the result: the reveal moment for this slot (the bet card, toasts, balance and result card follow)
    onReveal: () => { const my = cur; if (my) { noteRevealRobo(my.key, Date.now()); trace('reveal-line'); } },
  })).then(s => { if (!alive) { s.stop(); return; } show = s; if (cur?.args) loadShow(cur); }).catch(e => console.warn('[robo] show unavailable; using captions only', e?.message || e));
  function loadShow(my, full = !!my.md) {
    if (!show || !my.args) return;
    try {
      const S = my.season?.standings?.robots || {};
      const opts = { odds: my.odds ? { win: my.odds.win } : undefined, championship: my.args.championship,
        records: Object.fromEntries(my.args.robots.map(id => [id, { w: S[id]?.wins || 0, l: S[id]?.losses || 0 }])),
        notes: Object.fromEntries(my.args.robots.map(id => [id, my.ctx?.notes?.[id]?.[0]]).filter(x => x[1])),
        teams: Object.fromEntries(my.args.robots.map(id => [id, BUILD_TEAMS[id]]).filter(x => x[1])), next: my.next || undefined,
        pre: my.pre || undefined, post: full ? my.post || undefined : undefined };
      if (full) { show.load(my.md, { season: my.args.season, slot: my.slot, championship: my.args.championship }, opts); my.showFull = true; }
      else show.load({ seed: my.args.seed, mode: my.args.mode, robots: my.args.robots, arena: my.args.arena }, { season: my.args.season, slot: my.slot, championship: my.args.championship }, opts);
    } catch (e) { console.warn('[robo] show load failed', e); }
  }

  /* ---------------- slot loading ---------------- */
  async function loadSlot(s) {
    const my = { g: s.g, key: s.key, season: s.season, slot: s.slot, t0: performance.now(), md: null, summary: null, args: null, ctx: null, book: null,
      err: null, loaded: false, settled: false, verify: null, feedN: -1, lastPhase: null, simMs: 0, replay: null };
    cur = my;
    loadOv.hidden = false; setLoad('Building the arena…', 0, '');
    card.hidden = true; card.dataset.k = ''; banner.hidden = true; cap.hidden = true;
    q('.rbf-list').innerHTML = '<div class="empty">The arena is quiet… for now.</div>'; q('.rbd-b').innerHTML = ''; q('.rbd-b')._h = '';
    markets.reset(s.key, s.g, '');
    renderNext();
    try {
      const { ctx, args } = await argsFor(s.season, s.slot);
      if (cur !== my) return;
      my.ctx = ctx; my.args = args;
      if (!args) { my.err = 'The Championship line-up (the season\'s top 4) is not confirmed yet.'; return; }
      const title = matchTitle(args);
      q('.rb-title').innerHTML = titleHTML(args);
      q('.rb-tag').textContent = tagOf(s.key);
      q('.rb-mode').innerHTML = `<span class="chip rb-mchip">${esc(MODE_LABEL[args.mode])}</span>${args.championship ? '<span class="chip title">CHAMPIONSHIP</span>' : ''}`;
      markets.reset(s.key, s.g, title);
      // the match itself (the worker) starts at once; the prices never wait for it
      const simP = simSlot(args);
      const { book, odds } = await bookFor(ctx, args);
      if (cur !== my) return;
      my.book = book; my.odds = odds;
      markets.setBook(book);
      renderTape();
      trace('priced');
      getSeason(s.season).then(j => { if (cur === my && j) { my.season = j; renderTape(); } });
      planOf(fromKeyNext(s).season, fromKeyNext(s).slot).then(p => { my.next = p && p.robots ? { robots: p.robots } : null; }).catch(() => {});
      // the pit-lane data (crew plans, driver memory, rivalry): the show waits a moment for it, never long
      const preP = previewOf(s.season, s.slot).then(p => { if (cur === my && p) { my.pre = p.pre; my.preview = p; } }).catch(() => {});
      await Promise.race([preP, new Promise(r => setTimeout(r, 1500))]);
      if (cur !== my) return;
      loadShow(my, false);
      preP.then(() => { if (cur === my && my.pre && !my.md && !my.preShown) { my.preShown = true; loadShow(my, false); } });
      const r = await simP;
      if (cur !== my) return;
      my.md = r.md; my.summary = r.summary; my.simMs = r.ms;
      rememberSummaryLater(my);
      console.info(`[robo] ${s.key} ${args.mode} simulated in ${(r.ms / 1000).toFixed(1)} s · hash ${r.md.hash}`);
      my.plan = replayPlan(my.md);
      trace('simulated');
      if (viewer) loadIntoViewer();
      my.post = await postOf(r.md, my.pre, s.key);
      if (cur !== my) return;
      loadShow(my, true);
    } catch (e) {
      if (cur !== my) return;
      console.error('[robo] slot load failed', e);
      my.err = String(e?.message || e);
      setTimeout(() => { if (alive && cur === my) { cur = null; } }, 4000); // retry
    }
  }
  // the summary becomes public at the reveal; keep it for settlement / sub-pages from then on
  function rememberSummaryLater(my) { my.remember = () => rememberSummary(my.key, my.summary); }
  async function loadIntoViewer() {
    const my = cur; if (!my?.md || !viewer || my.loaded) return;
    my.loaded = true;
    try { await viewer.load(my.md); viewer.pause(); viewer.show(0); } catch (e) { console.error('[robo] viewer load failed', e); }
  }
  const titleHTML = (a) => a.mode === '2v2'
    ? `<span class="rb-t0">${esc(teamLabel(a, 0))}</span><i>vs</i><span class="rb-t1">${esc(teamLabel(a, 1))}</span>`
    : a.robots.map((id, i) => `<span class="rb-t${i}">${esc(robotName(id))}</span>`).join('<i>vs</i>');

  /* ---------------- overlays ---------------- */
  function setLoad(t, p, sub) {
    const tt = loadOv.querySelector('.rbl-t'); if (tt.textContent !== t) tt.textContent = t;
    loadOv.querySelector('.rbl-bar i').style.width = Math.round(Math.min(1, p) * 100) + '%';
    const ss = loadOv.querySelector('.rbl-s'); if (ss.textContent !== sub) ss.textContent = sub;
  }
  function setCard(kind, html) {
    if (card.dataset.k !== kind) { card.dataset.k = kind; card.innerHTML = html; card.hidden = false; card.classList.remove('in'); void card.offsetWidth; card.classList.add('in'); }
  }
  function hideCard() { if (!card.hidden) { card.hidden = true; card.dataset.k = ''; } }
  function setBanner(txt) { if (!txt) { banner.hidden = true; return; } if (banner.textContent !== txt) banner.textContent = txt; banner.hidden = false; }
  function caption(speaker, text, color, role) {
    if (!text) { cap.hidden = true; cap.dataset.k = ''; return; }
    const k = speaker + text; if (cap.dataset.k === k) return;
    cap.dataset.k = k; cap.style.setProperty('--sc', color || '#f2b705');
    cap.innerHTML = `<b>${esc(speaker)}${role ? `<small>${esc(role)}</small>` : ''}</b><span>${esc(text)}</span>`; cap.hidden = false;
  }
  /** the broadcast card of the show segment on air (pit lane, rivalry, crew interview): timed by the script */
  function setGfx(g) {
    if (!g) { if (!gfxEl.hidden) { gfxEl.hidden = true; gfxEl.dataset.k = ''; card.classList.remove('rb-under'); } return; }
    const k = g.card + ':' + (g.robot || g.a || ''); if (gfxEl.dataset.k === k && !gfxEl.hidden) return;
    gfxEl.dataset.k = k; gfxEl.innerHTML = gfxHTML(g, cur); gfxEl.hidden = false; card.classList.add('rb-under'); gfxEl.classList.remove('in'); void gfxEl.offsetWidth; gfxEl.classList.add('in');
    trace('gfx:' + g.card);
  }

  function previewHTML(my) {
    const a = my.args, o = my.odds;
    const rows = a.robots.map((id, i) => {
      const r = R(id), crew = BUILD_TEAMS[id], note = my.ctx?.notes?.[id]?.[0];
      const rec = my.season?.standings?.robots?.[id];
      const p = a.mode === '2v2' ? o.team[a.teams[i]] : o.win[id];
      return `<div class="rbp-r" style="--c:${TEAM_COL[a.teams[i]] || TEAM_COL[i]}">
        <div class="rbp-n"><b class="disp">${esc(r.name)}${multiLabel(id) ? ` <em class="rb-multi">${esc(multiLabel(id))}</em>` : ''}</b><small>${esc(r.nickname)} · ${esc(ARCH_LABEL[r.archetype] || r.archetype)}${podsOf(id) > 1 ? ' · out when 2 of 3 pods are out' : ''}</small></div>
        <div class="rbp-s"><span><small>Record</small><b class="num">${rec ? recStr(rec) : '0-0'}</b></span><span><small>${a.mode === '2v2' ? 'Team win' : 'Win'}</small><b class="num">${fmtPct(p)}</b></span></div>
        <div class="rbp-c">${esc(crew?.name || r.team)}${note ? ` · <i>${esc(note)}</i>` : ''}</div></div>`;
    }).join(a.mode === '1v1' ? '<div class="rbp-vs disp">VS</div>' : '');
    return `<div class="rbp ${a.mode}"><div class="rbp-k">${a.championship ? 'THE CHAMPIONSHIP · ' : ''}${esc(MODE_LABEL[a.mode])} · ${esc(arenaName(my))}</div>
      <div class="rbp-h disp">${a.mode === '2v2' ? 'Tag-team war' : a.mode === 'ffa4' ? 'Four-way meltdown' : 'Head to head'}</div>
      <div class="rbp-rows">${rows}</div><div class="rbp-f">Predictions are open: lock yours in before the robots roll out.</div></div>`;
  }
  const arenaName = (my) => my.md?.arena?.name || ({ foundry: 'The Foundry', scrapyard: 'The Scrapyard', dockside: 'Dockside' })[my.args.arena] || my.args.arena;
  function introHTML(my) {
    const a = my.args;
    return `<div class="rbi"><div class="rbi-k">${esc(arenaName(my))}</div><div class="rbi-t disp">Robots, roll out!</div>
      <div class="rbi-l">${a.robots.map((id, i) => `<span style="--c:${TEAM_COL[a.teams[i]] || TEAM_COL[i]}" class="disp">${esc(robotName(id))}</span>`).join('')}</div>
      <div class="rbi-s">Predictions are locked</div></div>`;
  }
  function vinceLine(my) {
    const S = my.summary, a = my.args;
    if (S.result.method === 'DRAW' || !S.result.winners.length) return 'After three minutes of carnage the judges cannot split them. This one is a DRAW!';
    const how = { KO: 'by KNOCKOUT', PIT: 'down the PIT', OUT: 'by a throw OUT of the arena', JUDGES: "on the JUDGES' decision" }[S.result.method] || '';
    const who = a.mode === '2v2' ? teamLabel(a, S.result.winnerTeam) : robotName(S.result.winners[0]);
    return `Ladies and gentlemen, the winner${a.mode === '2v2' ? 's' : ''} ${how}${S.result.method === 'JUDGES' ? '' : ' at ' + fmtClock(S.result.time)}: ${who}!`;
  }
  function resultHTML(my) {
    const S = my.summary, a = my.args, draw = S.result.method === 'DRAW';
    const who = draw ? 'DRAW' : a.mode === '2v2' ? teamLabel(a, S.result.winnerTeam) : robotName(S.result.winners[0]);
    const rows = a.robots.map((id, i) => { const d = S.damage[id] || {}; return `<tr class="${S.result.winners.includes(id) ? 'w' : ''}"><td><span class="rb-dot" style="background:${TEAM_COL[a.teams[i]] || TEAM_COL[i]}"></span>${esc(robotName(id))}</td><td class="r num">${fmtInt(d.dealt || 0)}</td><td class="r num">${fmtInt(d.taken || 0)}</td><td class="r num">${d.partsLost || 0}</td><td class="r num">${Math.round((d.hpLeft || 0) * 100)}%</td></tr>`; }).join('');
    return `<div class="rbr"><div class="rbr-k">${draw ? 'Result' : a.mode === '2v2' ? 'Winners' : 'Winner'}</div><div class="rbr-w disp">${esc(who)}</div>
      <div class="rbr-m">${draw ? 'No winner' : esc(METHOD_LABEL[S.result.method] || S.result.method)} · ${fmtClock(S.result.time)}${S.severs ? ` · ${S.severs} part${S.severs > 1 ? 's' : ''} cut off` : ''}</div>
      <table class="tbl rbr-t"><thead><tr><th>Robot</th><th class="r">Dealt</th><th class="r">Taken</th><th class="r">Parts lost</th><th class="r">Health</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  /* ---------------- side panels ---------------- */
  async function renderNext() {
    const list = q('.rbn-list');
    try {
      const ups = upcoming(6).slice(1);
      const rows = await Promise.all(ups.map(async u => ({ u, p: await planOf(u.season, u.slot).catch(() => null) })));
      if (!alive) return;
      list.innerHTML = rows.map(({ u, p }) => `<div class="rbn-r"><span class="rbn-t num">${fmtTime(u.startMs)}</span><span class="rbn-m">${p ? (p.championship ? '<b>CHAMPIONSHIP</b> · top 4' : p.robots.map(id => esc(robotName(id))).join(p.mode === '2v2' ? ' · ' : ' v ')) : '—'}</span><span class="chip">${p ? esc(MODE_LABEL[p.mode]) : ''}</span></div>`).join('');
    } catch (e) { list.innerHTML = '<div class="empty">Schedule unavailable.</div>'; }
  }
  function renderTape() {
    const my = cur; if (!my?.args) return;
    const a = my.args, md = my.md;
    q('.rbt-sub').textContent = `${MODE_LABEL[a.mode]} · ${arenaName(my)}`;
    q('.rbt-b').innerHTML = `<div class="rbt-grid n${a.robots.length}">` + a.robots.map((id, i) => {
      const r = R(id), crew = BUILD_TEAMS[id], b = my.ctx.builds[id] || r.build, rec = my.season?.standings?.robots?.[id];
      const mr = md?.robots?.find(x => x.id === id);
      const weapons = (b.weapons || []).map(w => w.type).join(', ');
      return `<div class="rbt-c" style="--c:${TEAM_COL[a.teams[i]] || TEAM_COL[i]}">
        <div class="rbt-n">${robotChip(id)}<div><b class="disp">${esc(r.name)}</b><small>${esc(r.nickname)}</small></div></div>
        <dl><dt>Type</dt><dd>${esc(ARCH_LABEL[r.archetype] || r.archetype)}${podsOf(id) > 1 ? ` <em class="rb-multi">${esc(multiLabel(id))}</em><br><small>One robot, ${podsOf(id)} pods (numbered 1-${podsOf(id)}). Out when 2 are out.</small>` : ''}</dd><dt>Weapons</dt><dd>${esc(weapons)}</dd>
        <dt>Weight</dt><dd class="num">${mr ? Math.round(mr.mass) + ' kg' : '110 kg class'}</dd><dt>Drive</dt><dd>${esc(b.drive?.type || '')}</dd>
        <dt>Season</dt><dd class="num">${rec ? `${recStr(rec)} · ${rec.points} pts` : 'No fights yet'}</dd><dt>Rating</dt><dd class="num">${Math.round(my.odds?.ratings?.[id] ?? 1500)}</dd></dl>
        <div class="rbt-crew"><b>${esc(crew?.name || r.team)}</b> · chief ${esc(crew?.chief || '')}<br><small>${esc(crew?.personality || r.personality)}</small></div>
        ${(my.ctx.notes?.[id] || []).length ? `<ul class="rbt-notes">${my.ctx.notes[id].map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div>`;
    }).join('') + '</div>';
  }
  function renderFeed(t) {
    const my = cur, md = my?.md; if (!md) return;
    const ev = md.events.filter(e => e.t <= t && ((e.type === 'hit' && e.big) || ['sever', 'flip', 'pit', 'out', 'ko', 'eliminated', 'fire'].includes(e.type) && e.on !== false));
    const th = md.thoughts.filter(x => x.t <= t && ['retreat', 'reengage', 'third_party', 'bait', 'reposition', 'rescue'].includes(x.kind));
    const items = ev.map(e => ({ t: e.t, cls: e.type, txt: evText(e) })).concat(th.map(x => ({ t: x.t, cls: 'th', txt: x.text }))).sort((a, b) => b.t - a.t).slice(0, 14);
    const sig = items.length + ":" + (items[0] ? items[0].t : -1); // the newest item, not the count (the list is capped at 14)
    if (sig === my.feedN) return;
    my.feedN = sig;
    q('.rbf-sub').textContent = t > 0 ? 'Live' : 'Waiting for the match';
    q('.rbf-list').innerHTML = items.length ? items.map(x => `<div class="rbf-r ${x.cls}"><span class="num">${fmtClock(x.t)}</span><span>${esc(x.txt)}</span></div>`).join('') : '<div class="empty">The arena is quiet… for now.</div>';
  }
  const nm = (id) => (typeof id === 'string' && id.startsWith('hazard:') ? 'the arena' : robotName(id));
  function evText(e) {
    switch (e.type) {
      case 'hit': return `${nm(e.attacker)} lands a huge ${e.weapon} hit on ${nm(e.victim)} (${Math.round(e.dmg)})`;
      case 'sever': return `${nm(e.by)} cuts the ${String(e.pid).split('_')[0]} off ${nm(e.robot)}!`;
      case 'flip': return `${nm(e.robot)} is flipped${e.by ? ' by ' + nm(e.by) : ''}`;
      case 'pit': return `${nm(e.robot)} goes down the Sump!`;
      case 'out': return `${nm(e.robot)} is thrown out of the arena!`;
      case 'ko': return `${nm(e.robot)} is counted out`;
      case 'eliminated': return `${nm(e.robot)} is eliminated (${e.method})`;
      case 'fire': return `${nm(e.robot)} is on fire`;
      default: return e.type;
    }
  }
  function rawDmg(md, ids, t) {
    const team = {}; for (const r of md.robots) team[r.id] = r.team;
    const D = {}; for (const id of ids) D[id] = { dealt: 0, taken: 0 };
    for (const e of md.events) {
      if (e.t > t) break;
      if (e.type !== 'hit' && e.type !== 'hazard_hit') continue;
      const d = e.dmg || 0;
      if (D[e.victim]) D[e.victim].taken += d;
      if (e.type === 'hit' && D[e.attacker] && team[e.attacker] !== team[e.victim]) D[e.attacker].dealt += d;
    }
    return D;
  }
  function dmgScale(md, ids) {
    const end = rawDmg(md, ids, Infinity), fin = md.result?.damage || {}, F = {};
    const k = (f, r) => (f == null ? 1 : r > 0 ? f / r : 1);
    for (const id of ids) F[id] = { dealt: k(fin[id]?.dealt, end[id].dealt), taken: k(fin[id]?.taken, end[id].taken) };
    return F;
  }
  function renderDmg(t) {
    const my = cur, md = my?.md; if (!md) return;
    // the same accounting as the result card (md.result.damage): no friendly fire in 'dealt', hazards in 'taken', and fire
    // (no events) via a per-robot scale so the panel ends exactly on the card's totals
    const D = rawDmg(md, my.args.robots, t), F = md._dmgScale || (md._dmgScale = dmgScale(md, my.args.robots));
    for (const id of my.args.robots) { D[id].dealt *= F[id].dealt; D[id].taken *= F[id].taken; }
    const max = Math.max(1, ...Object.values(D).map(d => Math.max(d.dealt, d.taken)));
    const html = my.args.robots.map((id, i) => `<div class="rbd-r"><span class="rbd-n"><span class="rb-dot" style="background:${TEAM_COL[my.args.teams[i]] || TEAM_COL[i]}"></span>${esc(robotName(id))}</span>
      <span class="rbd-bars"><i class="d" style="width:${(D[id].dealt / max * 100).toFixed(1)}%"></i><i class="t" style="width:${(D[id].taken / max * 100).toFixed(1)}%"></i></span>
      <span class="num rbd-v">${Math.round(D[id].dealt)} · ${Math.round(D[id].taken)}</span></div>`).join('');
    const el = q('.rbd-b'); if (el._h !== html) { el._h = html; el.innerHTML = html; }
  }
  function renderVerify(state, extra = '') {
    const my = cur; const chip = q('.rbv-chip'), b = q('.rbv-b');
    const txt = { pending: 'PENDING', checking: 'CHECKING…', ok: 'VERIFIED ✓', bad: 'MISMATCH ✗', local: 'LOCAL SIM' }[state];
    chip.className = 'chip rbv-chip ' + ({ ok: 'won', bad: 'lost', checking: 'locked', local: 'refund' }[state] || '');
    chip.textContent = txt;
    if (!my?.args) { b.innerHTML = ''; return; }
    b.innerHTML = `<div class="vf-kv"><small>Seed (public)</small><code>${esc(my.args.seed)}</code></div>
      <div class="vf-kv"><small>Engine</small><code>${esc(my.args.engine)}</code></div>
      <div class="vf-kv"><small>This browser's simulation hash</small><code>${my.md ? esc(my.md.hash) : '…'}</code></div>
      ${extra}
      <p class="muted rbv-p">Every match is simulated in your browser from the public seed, the robots' builds and the season engine, then checked against the channel's server summary. Same inputs, same match, frame for frame.</p>`;
  }

  /* ---------------- the clock loop ---------------- */
  // a compact timeline of what the stage showed (tests read window.__roboTrace)
  const TR = (window.__roboTrace = window.__roboTrace || []);
  const TRS = new Set();
  function trace(what, key = cur?.key) { const k = (key || '') + ' ' + what; if (TRS.has(k)) return; TRS.add(k); TR.push({ k, at: Date.now() }); if (TR.length > 400) TR.shift(); }
  const hideBanner = () => setBanner('');
  const fromKeyNext = (s) => { const g = s.g + 1; return { season: Math.floor(g / 288) + 1, slot: g % 288 }; };
  /** play a replay clip with the viewer's replay camera (once per clip; a late join starts mid-clip) */
  function replayClip(my, clip, T, s) {
    if (!viewer || !my.loaded) return;
    if (my.clip === clip && viewer.replaying) return;
    my.clip = clip;
    if (viewer.replay) viewer.replay(T, clip.to, clip.rate * s.rate).catch?.(() => {});
    else { viewer.show(T); viewer.play(clip.rate * s.rate); }
  }
  function sync(T, speed) {
    if (!viewer || !cur?.loaded) return;
    if (speed === 0) { if (viewer.playing) viewer.pause(); if (Math.abs(viewer.time - T) > 0.05) viewer.show(T); return; }
    if (!viewer.playing || Math.abs(viewer.time - T) > 0.35) { viewer.show(T); viewer.play(speed); }
  }
  async function verifyLater(my) {
    if (my.verify) return; my.verify = 'checking'; renderVerify('checking');
    for (let i = 0; i < 15 && alive; i++) {
      const s = await apiSummary(my.key);
      if (s && s.hash) {
        if (s.hash === my.md.hash) { my.verify = 'ok'; trace('verify:ok ' + s.hash, my.key); if (cur === my) renderVerify('ok', `<div class="vf-kv"><small>Channel server hash</small><code>${esc(s.hash)}</code></div><div class="vf-ok">${ICON.shield}<span><b>Verified.</b> The server's summary of this match has the same hash as the match you watched.</span></div>`); }
        else { my.verify = 'bad'; trace('verify:bad', my.key); console.error(`[robo] HASH MISMATCH on ${my.key}: browser ${my.md.hash} vs server ${s.hash} (engine ${s.engine})`); if (cur === my) renderVerify('bad', `<div class="vf-kv"><small>Channel server hash</small><code>${esc(s.hash)}</code></div><div class="vf-ok bad"><span><b>Mismatch.</b> This browser's simulation differs from the server's. Reported.</span></div>`); }
        return;
      }
      if (!apiAvailable()) break;
      await new Promise(r => setTimeout(r, 4000));
    }
    if (my.verify === 'checking') { my.verify = 'local'; trace('verify:local', my.key); if (cur === my) renderVerify('local', `<div class="vf-ok bad"><span>The channel server's summary is not available here, so this match is <b>not</b> verified against it yet (local simulation only).</span></div>`); }
  }

  function tick() {
    if (!alive) return;
    const now = Date.now(), s = rstate(now);
    // before the channel starts: a countdown, the first match's card is shown on the schedule page
    if (s.preEpoch) {
      loadOv.hidden = false; setLoad('Robo Arena goes live in ' + fmtHMS(s.slotStartMs + (s.firstG - s.g) * s.slotLen * 1000 - now), 0, 'Season 1 starts at ' + new Date(s.slotStartMs + (s.firstG - s.g) * s.slotLen * 1000).toUTCString().replace(' GMT', ' UTC'));
      q('.rb-phase').textContent = 'OPENING SOON'; markets.setState({ open: false, lockLeft: 0, label: 'Opens with the first match' });
      return;
    }
    if (!cur || cur.g !== s.g) loadSlot(s);
    const my = cur;
    const ph = s.phase;
    q('.rb-phase').innerHTML = `<span class="rbph-n">${({ preview: 'PREVIEW · BETS OPEN', intro: 'ROLL-OUT', match: 'LIVE MATCH', post: 'RESULT' })[ph]}</span> <b class="num">${fmtClock(s.phaseLeft)}</b>`;
    clockEl.hidden = false; clockEl.querySelector('.rbc-p').textContent = ({ preview: 'Bets lock in', intro: 'Match starts in', match: 'Match', post: 'Next match in' })[ph];
    clockEl.querySelector('.rbc-t').textContent = ph === 'match' ? fmtClock(Math.max(0, 180 - s.matchT)) : ph === 'post' ? fmtClock((s.nextSlotMs - now) / 1000) : fmtClock(ph === 'preview' ? s.lockLeft : s.phaseLeft);
    // markets
    const revealed = s.phase === 'post' && !!cur && isRevealedRobo(cur.key, now);
    markets.tick(s.slotT);
    const smap = revealed && my?.summary && my.book ? settledMap(my.book, my.summary) : null;
    markets.setState({ open: s.bettingOpen && !!my?.book, lockLeft: s.bettingOpen ? s.lockLeft : (s.nextSlotMs - now) / 1000, settledMap: smap, pending: ph === 'match' || (ph === 'post' && !revealed),
      label: ph === 'post' && !revealed ? 'Awaiting the official result' : 'Predictions locked' });

    if (!my) return;
    trace(ph);
    if (my.err) { loadOv.hidden = false; setLoad('Technical timeout', 0, my.err + ' Retrying…'); return; }
    // never a blank stage: the progress card stays until the match data (and the 3D view) are ready
    const ready = !!my.md && (my.loaded || !!viewerErr);
    if (!ready) {
      const el = (performance.now() - my.t0) / 1000, est = simEstimate(my.args?.mode || '2v2');
      const p = my.md ? 0.97 : Math.min(0.95, el / est);
      const title = !my.args ? 'Loading the card…' : ph === 'preview' ? 'Simulating the match…' : ph === 'intro' ? 'Final checks in the pits…' : 'Catching up with the live match…';
      setLoad(title, p, my.args ? `${MODE_LABEL[my.args.mode]} · ${arenaName(my)} · deterministic physics, run in your browser` : '');
      loadOv.hidden = false;
      // the preview card is the show while the sim runs: the progress shrinks to a strip under it
      const compact = !!(my.args && my.odds && ph === 'preview');
      loadOv.classList.toggle('compact', compact);
      if (compact) setCard('preview', previewHTML(my));
      return;
    }
    loadOv.hidden = true; loadOv.classList.remove('compact');
    if (!my.verifyInit) { my.verifyInit = true; renderVerify('pending'); }
    stage.classList.toggle('nohud', ph !== 'match');
    const pt = programmeT(s);                 // the show's programme clock: seconds since the match start
    const endT = my.md.result.time;
    let viewT = null;
    if (ph === 'preview') { sync(0, 0); setCard('preview', previewHTML(my)); setBanner(''); renderFeed(-1); renderDmg(0); }
    else if (ph === 'intro') { sync(0, 0); setCard('intro', introHTML(my)); setBanner(''); }
    else if (ph === 'match' && s.matchT <= endT + 4) {
      hideCard(); setBanner(''); viewT = Math.min(s.matchT, my.md.duration); sync(viewT, s.rate); renderFeed(s.matchT); renderDmg(s.matchT);
    } else if (ph === 'match') {
      // ended early: the replay window (end + 4 s .. 180 s) = slow-motion clips of the top moments (the show talks over them)
      hideCard(); renderFeed(endT); renderDmg(endT);
      const clip = (my.plan?.clips || []).find(c => pt >= c.wallFrom && pt < c.wallTo);
      if (clip) { viewT = clip.from + (pt - clip.wallFrom) * clip.rate; replayClip(my, clip, viewT, s); setBanner('REPLAY'); }
      else { viewT = endT + 1 + Math.max(0, pt - (my.plan?.start ?? endT + 4)) * 0.5; viewT = Math.min(viewT, my.md.duration + 3.5); sync(viewT, 0.5 * s.rate); setBanner(''); }
    } else if (ph === 'post') {
      hideBanner();
      renderFeed(endT); renderDmg(endT);
      viewT = Math.min(my.md.duration + 3.5, endT + 1 + s.phaseT * 0.1); sync(viewT, 0);
      if (!revealed) { setCard('vince', `<div class="rbv"><div class="rbv-k">Official result</div><div class="rbv-t disp">Vince has the decision…</div></div>`); if (!show) caption('VINCE', 'Ladies and gentlemen… we have a result!'); }
      else {
        if (!show) caption('VINCE', vinceLine(my));
        setCard('result', resultHTML(my));
        if (!my.settled) {
          my.settled = true; my.remember?.(); trace('settle');
          settleKey(my.key, my.summary); markets.refreshPositions();
          setTimeout(() => verifyLater(my), 800);
        }
        if (!show && s.phaseLeft < 4) caption('', '');
      }
    }
    if (ph !== 'match' || s.matchT <= endT + 4) my.clip = null;
    trace(ph + ':' + (card.hidden ? '' : card.dataset.k) + ':' + (banner.hidden ? '' : banner.textContent));
    setGfx((ph === 'preview' || ph === 'post') && show?.gfxAt ? show.gfxAt(pt) : null);
    try { show?.at?.(pt, viewT ?? undefined); } catch (e) { console.warn('[robo] show', e); }
  }
  // dev clock: say so (localhost only)
  if (isDevClock) root.querySelector('.rb-head .eh-l').append(h('span.chip.locked', 'DEV CLOCK' + (RDEV.fast ? ' · FAST' : '')));
  renderVerify('pending');
  tick();
  timer = setInterval(tick, 200);
  return () => {
    alive = false; clearInterval(timer); try { mixerCtl?.destroy(); } catch {}
    try { show?.stop?.(); } catch {}
    viewerP.then(v => v && v.dispose());
    viewer = null;
  };
}
