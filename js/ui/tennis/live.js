// AI SPORTS TENNIS live page (#/tennis). The wall clock (js/tennis/channel/schedule.js) drives everything:
//   12:00-18:00 UTC, 15 slots of 24 min: preview 3:00 (bets open: tale of the tape, form, agent game plans, odds) ->
//   walkout 0:30 (bets lock, Vince introduces the players) -> match <= 18:00 (compressed playback in sync with the clock; an
//   early finish = highlight replays) -> post 2:30 (Vince announces -> the result is revealed -> bets settle).
//   Schedule v2 (from day 2): backstage 1:30 (bets open; locker rooms: player + coach + the reporter, TRENDER's backstage /
//   tunnel scenes) -> desk 1:30 (Hal + Tessa: form, rankings, rivalry, coaching) -> walkout 0:30 (bets lock) -> match <=
//   16:00 -> post 4:30 (Vince -> reveal -> settle -> winner's on-court interview -> loser's presser -> the reel -> next).
//   The sound mixer (Commentary / Crowd / Game sounds, js/audio/mixer.js) sits in the header.
//   Outside the session: the closed-hours state (countdown, the day's champion, results with on-demand replays, the draw,
//   the outright from 11:00 UTC).
// Never a blank stage: until the match data and the 3D view are ready a progress card covers it.
import { tstate, isDevClock, TDEV, programmeT, outrightWindow, daySlots, betWindowOf, S, PROG, PROG2 } from './clock.js';
import { loadSim, cardOf, matchData, dayData, matchBook, outrightBook, revealedOf, simReal } from './data.js';
import { createTennisMarkets } from './markets.js';
import { settleKey, tagOf, noteRevealTennis, isRevealedTennis } from './glue.js';
import { settledMap } from '../../tennis/channel/markets.js';
import { argsFor, playersOf, styleLabel } from '../../tennis/channel/sim.js';
import { namesFrom } from '../../audio/tennis-script.js';
import { disp, chip, plink, roundName, scoreboardHTML, statsHTML, feedItems, tapeHTML, THOUGHT_KIND, fmtMS, scoreAt, playerOf } from './common.js';
import { h, esc, fmtClock, fmtTime, ICON } from '../util.js';
import { mountMixer } from '../../audio/mixer.js';
import { titleName } from '../../audio/tennis-script.js';

const pad2 = (n) => String(Math.floor(n)).padStart(2, '0');
const fmtHMS = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return t >= 3600 ? `${pad2(t / 3600)}:${pad2((t % 3600) / 60)}:${pad2(t % 60)}` : `${pad2(t / 60)}:${pad2(t % 60)}`; };
const MATCH = S.MATCH_SECS;

export async function mountTennisLive(app, shell) {
  app.innerHTML = '';
  const root = h('div.live.tennis.tn-live.page-enter');
  root.innerHTML = `
    <div class="ev-head tn-head">
      <div class="eh-l"><span class="chip live tn-livechip"><span class="live-dot" style="background:#fff"></span>LIVE</span><span class="eh-title disp">Tennis</span><span class="eh-bout num tn-tag"></span><span class="tn-round"></span></div>
      <div class="eh-m disp tn-title"></div>
      <div class="eh-r"><span class="tn-phase"></span><span class="tn-mix"></span></div>
    </div>
    <div class="tn-closed" hidden></div>
    <div class="tn-open">
    <div class="live-grid">
      <section class="stage-col">
        <div class="tn-stage nohud">
          <div class="tn-view"></div>
          <div class="tn-sb" hidden></div>
          <div class="tn-ov tn-load"><div class="tnl-in"><div class="tnl-k">CENTRE COURT</div><div class="tnl-t disp">Rolling the court…</div><div class="bar tnl-bar"><i style="width:0%"></i></div><div class="tnl-s"></div></div></div>
          <div class="tn-ov tn-card" hidden></div>
          <div class="tn-banner" hidden></div>
          <div class="tn-cap" hidden></div>
          <div class="tn-clock" hidden><span class="tnc-p"></span><b class="num tnc-t"></b></div>
        </div>
        <div class="under tn-under">
          <div class="card tn-feed"><div class="card-h"><span class="h-ico">${ICON.chart}</span><h2>Agent feed</h2><span class="sub tnf-sub">What the players are thinking</span></div><div class="tnf-list"></div></div>
          <div class="card tn-stats"><div class="card-h"><span class="h-ico">${ICON.chart}</span><h2>Match stats</h2><span class="sub tns-sub">Live</span></div><div class="card-b tns-b"></div></div>
        </div>
      </section>
      <aside class="side-col">
        <div class="mk-slot"></div>
        <div class="out-slot"></div>
        <div class="card tn-next"><div class="card-h"><span class="h-ico">${ICON.cal}</span><h2>Order of play</h2><a class="sub" href="#/tennis/schedule">Schedule ›</a></div><div class="tnn-list"></div></div>
      </aside>
    </div>
    <div class="lower-grid tn-lower">
      <div class="card tape tn-tapec"><div class="card-h"><span class="h-ico">${ICON.tape}</span><h2>Tale of the tape</h2><span class="sub tnt-sub"></span></div><div class="tnt-b"></div></div>
      <div class="lg-col"><div class="card tn-drawc"><div class="card-h"><span class="h-ico">${ICON.cal}</span><h2>Today's draw</h2><a class="sub" href="#/tennis/draw">Full draw ›</a></div><div class="tnd-b"></div></div></div>
    </div>
    </div>`;
  app.append(root);
  const q = (s) => root.querySelector(s);
  let mixCtl = null; try { mixCtl = mountMixer(q('.tn-mix'), { label: 'Sound' }); } catch (e) { console.warn('[tennis] mixer', e); }
  const stage = q('.tn-stage'), view = q('.tn-view'), loadOv = q('.tn-load'), card = q('.tn-card'), banner = q('.tn-banner'), cap = q('.tn-cap'), clockEl = q('.tn-clock'), sbEl = q('.tn-sb');
  const closedEl = q('.tn-closed'), openEl = q('.tn-open');
  const markets = createTennisMarkets(q('.mk-slot'), { onBalance: (b) => shell.refreshBalance(b), windowOf: (now) => betWindowOf(cur?.g ?? -1, now) });
  let outDay = null;
  const outright = createTennisMarkets(q('.out-slot'), { heading: 'Tournament winner', cls: 'tn-out', lockedText: 'Reopens with the next preview in', lockedHint: 'The title market reopens in the next match preview.',
    onBalance: (b) => shell.refreshBalance(b), windowOf: (now) => { const w = outrightWindow(outDay, now); return { now, openAt: w.openAt, lockAt: w.open ? w.lockAt : now - 1, t: w.t }; } });

  let alive = true, viewer = null, viewerErr = null, cur = null, timer = 0, show = null, closed = null;
  const viewerP = import('../../tennis/render/viewer.js').then(m => m.createTennisViewer(view, { hud: false }))
    .then(v => { if (!alive) { v.dispose(); return null; } viewer = v; if (cur?.md && !cur.loaded) loadIntoViewer(); return v; })
    .catch(e => { viewerErr = e; console.error('[tennis] viewer failed', e); return null; });
  const lower = h('div.tn-lower3', { hidden: true }); stage.append(lower);
  import('./show-hook.js').then(m => m.createShow(shell, {
    onCaption: (c) => (c ? caption(c.short || c.name, c.text, c.color) : caption('', '')),
    onLowerThird: (i) => { if (!i) { lower.hidden = true; return; } lower.innerHTML = `<b class="disp">${esc(i.name || '')}</b><span>${esc([i.nickname, i.crew, i.record].filter(Boolean).join(' · '))}</span>`; lower.hidden = false; },
    onReveal: () => { const my = cur; if (my) { noteRevealTennis(my.key, Date.now()); trace('reveal-line'); } },
  })).then(s => { if (!alive) { s.stop(); return; } show = s; if (cur?.md) loadShow(cur); }).catch(e => console.warn('[tennis] show unavailable; captions only', e?.message || e));


  /** dev fast clock: programme seconds per wall second at programme time pt (per phase) */
  function fastRateAt(day) {
    const P = S.phasesOf({ fast: true }, day), PR = S.schedVersion(day) === 2 ? PROG2 : PROG;
    const R = P.map(p => ({ a: PR[p.name]?.[0] ?? 0, len: PR[p.name]?.[1] ?? p.len, r: (PR[p.name]?.[1] ?? p.len) / p.len }));
    return (pt) => { for (const x of R) if (pt >= x.a && pt < x.a + x.len) return x.r; return 1; };
  }
  function loadShow(my) {
    if (!show || !my.md) return;
    try {
      const ids = my.args.players;
      const scr = show.load(my.md, { day: my.day, k: my.k, round: my.args.round, seeds: my.card.seeds, odds: my.odds ? { win: my.odds.win } : undefined,
        sched: S.schedVersion(my.day), ctx: my.ctx || undefined, nextFor: my.nextFor || undefined,
        rateAt: isDevClock && TDEV.fast ? fastRateAt(my.day) : undefined,
        form: my.form, next: my.next || undefined, names: namesFrom(ids.map(id => playerOf(id)).concat(my.next?.players?.map(id => playerOf(id)) || []), styleLabel) });
      try { window.__tennisScript = (scr || []).map(l => ({ who: l.who, phase: l.phase, pt: l.pt, scene: l.scene?.name || null })); } catch (e) { /* test hook */ }
    } catch (e) { console.warn('[tennis] show load failed', e); }
  }

  /* ---------------- slot loading ---------------- */
  async function loadSlot(s) {
    const my = { g: s.g, key: s.key, day: s.day, k: s.k, t0: performance.now(), md: null, summary: null, args: null, card: null, book: null, err: null,
      loaded: false, settled: false, feedSig: '', sbSig: '', stSig: -2 };
    cur = my;
    loadOv.hidden = false; setLoad('Rolling the court…', 0.05, '');
    card.hidden = true; card.dataset.k = ''; banner.hidden = true; cap.hidden = true; sbEl.hidden = true;
    q('.tnf-list').innerHTML = '<div class="empty">The players are warming up.</div>'; q('.tns-b').innerHTML = '';
    markets.reset(s.key, s.g, '');
    try {
      await loadSim();
      const cardD = await cardOf(s.day); if (cur !== my) return;
      my.card = cardD;
      // the bracket: earlier results are all revealed by this slot's start
      const rv = await revealedOf(s.day, Date.now(), { upto: s.k - 1 }); if (cur !== my) return;
      my.args = argsFor(cardD, s.k, rv.winners);
      my.winners = rv.winners;
      if (!my.args) throw new Error('The line-up for this match is not confirmed yet.');
      my.form = formOf(my.args.players, rv.summaries);
      const title = my.args.players.map(disp).join(' vs ');
      q('.tn-title').innerHTML = my.args.players.map((id, i) => `<span class="tn-p${i}">${esc(disp(id))}</span>`).join('<i>vs</i>');
      q('.tn-tag').textContent = tagOf(s.key);
      q('.tn-round').innerHTML = `<span class="chip tn-rchip">${esc(roundName(s.k).toUpperCase())}</span>${s.k === 14 ? '<span class="chip title">FINAL</span>' : ''}`;
      markets.reset(s.key, s.g, title);
      const mdP = matchData(s.day, s.k);
      const { book, odds } = await matchBook(my.args); if (cur !== my) return;
      my.book = book; my.odds = odds;
      markets.setBook(book);
      trace('priced');
      refreshOutright(s.day);
      renderTape(); renderNext(); renderDraw(s.day, rv.winners);
      const r = await mdP; if (cur !== my) return;
      my.md = r.md; my.summary = r.summary;
      my.plans = Object.fromEntries((r.md.thoughts || []).filter(x => x.kind === 'plan').map(x => [r.md.players[x.player] ?? x.player, x.text]));
      console.info(`[tennis] ${s.key} ${my.args.players.join(' v ')} simulated · ${r.md.points.length} points · hash ${r.md.hash}${simReal() ? '' : ' (stub sim)'}`);
      // the next match's players (for the booth's post talk, said only after the result)
      if (s.k < 14) { try { const d = await dayData(s.day, s.k + 1); my.next = { players: d.slots[s.k + 1].args.players, round: S.ROUND_OF(s.k + 1) }; } catch (e) { my.next = { round: S.ROUND_OF(s.k + 1) }; } }
      // v2: careers + coaches for the backstage / desk / interviews, and where the winner goes next (the opponent only if
      // that feeder match has already been played and announced)
      if (S.schedVersion(s.day) === 2) {
        try { const C = await import('../../tennis/channel/career.js'); my.career = C; my.ctx = C.showContextSync(s.day, s.k, r.md.players, r.md); } catch (e) { console.warn('[tennis] career context', e?.message || e); my.ctx = null; }
        my.nextFor = nextForOf(s.k, my.winners);
      }
      renderTape();
      trace('simulated');
      if (viewer) loadIntoViewer();
      loadShow(my);
    } catch (e) {
      if (cur !== my) return;
      console.error('[tennis] slot load failed', e);
      my.err = String(e?.message || e);
      setTimeout(() => { if (alive && cur === my) cur = null; }, 4000);
    }
  }
  function nextForOf(k, winners) {
    if (k >= 14) return null;
    const nk = k < 8 ? 8 + (k >> 1) : k < 12 ? 12 + ((k - 8) >> 1) : 14;
    const sib = k < 8 ? k ^ 1 : k < 12 ? 8 + ((k - 8) ^ 1) : 12 + ((k - 12) ^ 1);
    const opp = sib < k ? winners?.[sib] : null;
    return { round: S.ROUND_OF(nk), opp: opp || null, oppName: opp ? titleName(disp(opp)).split(/\s+/).pop() : null };
  }
  function formOf(ids, summaries) {
    const f = {};
    for (const id of ids) {
      const last = Object.values(summaries).filter(x => x.winner === id).sort((a, b) => b.k - a.k)[0];
      if (last) f[id] = `beat ${disp(last.loser)} ${last.scoreW} in the ${roundName(last.k).toLowerCase()}`;
    }
    return f;
  }
  async function loadIntoViewer() {
    const my = cur; if (!my?.md || !viewer || my.loaded) return;
    my.loaded = true;
    try { await viewer.load(my.md); viewer.pause(); viewer.show(0); } catch (e) { console.error('[tennis] viewer load failed', e); }
  }

  /* ---------------- overlays ---------------- */
  function setLoad(t, p, sub) {
    const tt = loadOv.querySelector('.tnl-t'); if (tt.textContent !== t) tt.textContent = t;
    loadOv.querySelector('.tnl-bar i').style.width = Math.round(Math.min(1, p) * 100) + '%';
    const ss = loadOv.querySelector('.tnl-s'); if (ss.textContent !== sub) ss.textContent = sub;
  }
  function setCard(kind, html) { if (card.dataset.k !== kind) { card.dataset.k = kind; card.innerHTML = html; card.hidden = false; card.classList.remove('in'); void card.offsetWidth; card.classList.add('in'); } }
  function hideCard() { if (!card.hidden) { card.hidden = true; card.dataset.k = ''; } }
  function setBanner(txt) { if (!txt) { banner.hidden = true; return; } if (banner.textContent !== txt) banner.textContent = txt; banner.hidden = false; }
  function caption(speaker, text, color) {
    if (!text) { cap.hidden = true; cap.dataset.k = ''; return; }
    const k = speaker + text; if (cap.dataset.k === k) return;
    cap.dataset.k = k; cap.innerHTML = `<b style="${color ? `color:${color}` : ''}">${esc(speaker)}</b><span>${esc(text)}</span>`; cap.hidden = false;
  }
  function previewHTML(my) {
    const [a, b] = my.args.players, o = my.odds?.win || {};
    const side = (id, k) => { const p = playerOf(id) || {}; return `<div class="tnp-r tnp-${k}"><div class="tnp-n">${chip(id, 30)}<div><b class="disp">${esc(disp(id))}</b><small>${my.card.seeds[id] ? 'Seed ' + my.card.seeds[id] + ' · ' : ''}${esc(styleLabel(p.style))}${p.hand === 'L' ? ' · lefty' : ''}</small></div></div>
      <div class="tnp-p num">${Math.round((o[id] ?? 0.5) * 100)}%</div>${my.form?.[id] ? `<div class="tnp-f">${esc(my.form[id])}</div>` : ''}${my.plans?.[id] ? `<div class="tnp-plan">“${esc(my.plans[id])}”</div>` : ''}</div>`; };
    return `<div class="tnp"><div class="tnp-k">${esc(roundName(my.k).toUpperCase())} · DAY ${my.day} · CENTRE COURT</div><div class="tnp-h disp">${my.k === 14 ? 'The Final' : 'Next on court'}</div>
      <div class="tnp-rows">${side(a, 0)}<div class="tnp-vs disp">VS</div>${side(b, 1)}</div><div class="tnp-ft">Best of 3 short sets · first to 4 games · no-ad · tiebreak at 3-3 · match tiebreak to 7. Predictions lock at the walkout.</div></div>`;
  }
  const walkoutHTML = (my) => `<div class="tnw"><div class="tnw-k">CENTRE COURT</div><div class="tnw-t disp">The players walk out</div><div class="tnw-l">${my.args.players.map((id, i) => `<span class="disp tn-p${i}">${esc(disp(id))}</span>`).join('<i>vs</i>')}</div><div class="tnw-s">Predictions are locked</div></div>`;
  function resultHTML(my) {
    const S2 = my.summary, final = my.k === 14;
    return `<div class="tnr${final ? ' tnr-final' : ''}"><div class="tnr-k">${final ? `CHAMPION · DAY ${my.day}` : 'Game, set and match'}</div>${final ? '<div class="tnr-trophy" aria-hidden="true">🏆</div>' : ''}
      <div class="tnr-w disp">${chip(S2.winner, 28)} ${esc(disp(S2.winner))}</div><div class="tnr-s num">${esc(S2.scoreW)}</div>
      <div class="tnr-m">${esc(roundName(my.k))} · beat ${esc(disp(S2.loser))}${final ? ' · wins the AI Sports trophy' : ''}</div>${statsHTML(my.md, Infinity)}</div>`;
  }

  /* ---------------- v2 scenes (TRENDER: viewer.setScene / sceneCue) ---------------- */
  const sceneState = { key: 'court', cue: '', busy: false, broken: false };
  const coachLook = (c) => (c ? { id: c.id, name: c.name, colours: c.colours || c.look || null } : null);
  /** put the viewer on scene sc ({ name, side, shot, talk, setting }); false = scenes unavailable (cards instead) */
  function applyScene(my, sc, pt) {
    if (!viewer || sceneState.broken || typeof viewer.setScene !== 'function') return false;
    const name = sc?.name || 'court', ids = my.md.players;
    const key = name === 'court' ? 'court' : `${name}:${sc.side ?? ''}:${sc.setting || ''}`;
    if (key !== sceneState.key && !sceneState.busy) {
      let opts;
      const side = sc.side ?? 0, coaches = my.ctx?.coaches || [];
      if (name === 'backstage') opts = { player: ids[side], coach: coachLook(coaches[side]), opponent: ids[1 - side], plan: (my.ctx?.plans?.[side]?.coach?.keys || my.ctx?.plans?.[side]?.keys || []).slice(0, 4), t: Math.max(0, pt + 210 - (side ? 42 : 0)) };
      else if (name === 'tunnel') opts = { player: ids[0], opponent: ids[1], coach: coachLook(coaches[0]), t: 0, dur: 13 };
      else if (name === 'interview') opts = { player: ids[side], interviewer: { name: 'Juno Park', colours: { primary: '#1a1f2e', secondary: '#ff7ab8', accent: '#ffffff' } }, setting: sc.setting || 'court', t: 0 };
      sceneState.busy = true; const want = key;
      Promise.resolve().then(() => (name === 'court' ? viewer.setScene('court') : viewer.setScene(name, opts)))
        .then(() => { sceneState.key = want; sceneState.cue = ''; trace('scene-on:' + want); })
        .catch((e) => { console.warn('[tennis] scene unavailable', name, e?.message || e); sceneState.broken = true; })
        .finally(() => { sceneState.busy = false; });
    }
    if (sceneState.key === key && name !== 'court' && typeof viewer.sceneCue === 'function') {
      const cue = `${sc.shot || ''}|${sc.talk || ''}`;
      if (cue !== sceneState.cue) { sceneState.cue = cue; try { viewer.sceneCue({ shot: sc.shot === 'desk' ? 'wide' : (sc.shot || 'two'), talk: sc.talk || null }); } catch (e) { /* cosmetic */ } }
    }
    return !sceneState.broken && (sceneState.key === key || sceneState.busy);
  }
  const KEYS_HTML = (keys) => (keys?.length ? `<ul class="tn-keys">${keys.slice(0, 3).map(k => `<li>${esc(k)}</li>`).join('')}</ul>` : '');
  function backstageHTML(my, sc) {
    const side = sc?.side ?? 0, id = my.md.players[side], c = my.ctx?.coaches?.[side], pl = my.ctx?.plans?.[side];
    return `<div class="tnb"><div class="tnb-k">BACKSTAGE · ${side ? 'AWAY' : 'HOME'} LOCKER ROOM</div><div class="tnb-t disp">${chip(id, 26)} ${esc(disp(id))}</div>
      ${c ? `<div class="tnb-c">Coach <b>${esc(c.name)}</b>${c.speciality ? ` · ${esc(c.speciality)} specialist` : ''}</div>` : ''}${KEYS_HTML(pl?.coach?.keys || pl?.keys)}</div>`;
  }
  function deskHTML(my) {
    const ids = my.md.players, o = my.odds?.win || {}, C = my.ctx || {};
    const side = (id, k) => { const p = playerOf(id) || {}, cr = C.career?.[k] || {}, co = C.coaches?.[k];
      const bits = [cr.rank ? `#${cr.rank}` : null, my.card.seeds[id] ? `Seed ${my.card.seeds[id]}` : null, styleLabel(p.style)].filter(Boolean).join(' · ');
      return `<div class="tnp-r tnp-${k}"><div class="tnp-n">${chip(id, 30)}<div><b class="disp">${esc(disp(id))}</b><small>${esc(bits)}</small></div></div>
      <div class="tnp-p num">${Math.round((o[id] ?? 0.5) * 100)}%</div>
      ${cr.form ? `<div class="tnp-f">Form <span class="tn-form">${String(cr.form).split('').map(x => `<i class="${x === 'W' ? 'w' : 'l'}">${x}</i>`).join('')}</span></div>` : my.form?.[id] ? `<div class="tnp-f">${esc(my.form[id])}</div>` : ''}
      ${co ? `<div class="tnp-f">Coach ${esc(co.name)}${cr.training?.focus ? ` · this week: ${esc(cr.training.focus)}` : ''}</div>` : ''}
      ${cr.injury ? `<div class="tnp-f tn-inj">Playing with a ${esc(cr.injury.part)} problem</div>` : ''}</div>`; };
    const h2 = C.h2h && C.h2h.meetings ? `<div class="tnp-ft">Head to head: ${esc(disp(ids[0]))} ${C.h2h.w[0]}–${C.h2h.w[1]} ${esc(disp(ids[1]))}${C.h2h.last?.text ? ` · last: ${esc(C.h2h.last.text)}` : ''}</div>` : '<div class="tnp-ft">First meeting</div>';
    return `<div class="tnp tn-desk"><div class="tnp-k">THE DESK · HAL BRENNAN &amp; TESSA QUILL · ${esc(roundName(my.k).toUpperCase())} · DAY ${my.day}</div><div class="tnp-h disp">${my.k === 14 ? 'The Final' : 'Next on court'}</div>
      <div class="tnp-rows">${side(ids[0], 0)}<div class="tnp-vs disp">VS</div>${side(ids[1], 1)}</div>${h2}<div class="tnp-ft">Predictions lock at the walkout.</div></div>`;
  }
  function interviewHTML(my, sc) {
    const id = my.md.players[sc.side ?? 0];
    return `<div class="tnb tn-iv"><div class="tnb-k">${sc.setting === 'presser' ? 'PRESS ROOM' : 'ON-COURT INTERVIEW'} · JUNO PARK</div><div class="tnb-t disp">${chip(id, 26)} ${esc(disp(id))}</div><div class="tnb-c num">${esc(my.summary.scoreW)}</div></div>`;
  }
  function nextHTML(my) {
    const [a, b] = my.next.players;
    return `<div class="tnw"><div class="tnw-k">COMING UP · ${esc(roundName(my.k + 1).toUpperCase())}</div><div class="tnw-l"><span class="disp tn-p0">${esc(disp(a))}</span><i>vs</i><span class="disp tn-p1">${esc(disp(b))}</span></div><div class="tnw-s">Predictions open with the backstage show</div></div>`;
  }

  /* ---------------- side panels ---------------- */
  async function refreshOutright(day) {
    try {
      const r = await outrightBook(day);
      if (!alive) return;
      if (outDay !== day || outright.key !== `t${day}:out`) { outDay = day; outright.reset(`t${day}:out`, -1, `Day ${day} title`); }
      outright.setBook(r.book);
      outright.lastN = r.n;
    } catch (e) { console.warn('[tennis] outright', e); }
  }
  async function renderNext() {
    const my = cur, list = q('.tnn-list'); if (!my?.card) return;
    const rv = await revealedOf(my.day, Date.now());
    if (!alive) return;
    const rows = daySlots(my.day).map(sl => {
      const pl = playersOf(my.card, sl.k, rv.winners), done = rv.summaries[sl.k];
      const who = pl.map(id => (id ? `<span class="${done && done.winner === id ? 'w' : ''}">${esc(disp(id))}</span>` : '<span class="muted">TBD</span>')).join(' <i>v</i> ');
      return `<div class="tnn-r ${sl.k === my.k ? 'on' : ''} ${done ? 'done' : ''}"><span class="tnn-t num">${fmtTime(sl.startMs)}</span><span class="tnn-rd">${sl.round}</span><span class="tnn-m">${who}</span>${done ? `<span class="num tnn-s">${esc(done.scoreW)}</span>` : sl.k === my.k ? '<span class="chip live">NOW</span>' : ''}</div>`;
    });
    list.innerHTML = rows.join('');
  }
  function renderDraw(day, winners) {
    const my = cur; if (!my?.card) return;
    const D = my.card.draw;
    q('.tnd-b').innerHTML = `<div class="tnd-mini">${[0, 1, 2, 3, 4, 5, 6, 7].map(j => { const a = D[2 * j], b = D[2 * j + 1], w = winners[j]; return `<div class="tnd-m"><span class="${w === a ? 'w' : w ? 'l' : ''}">${my.card.seeds[a] ? `<em>${my.card.seeds[a]}</em>` : ''}${esc(disp(a))}</span><span class="${w === b ? 'w' : w ? 'l' : ''}">${my.card.seeds[b] ? `<em>${my.card.seeds[b]}</em>` : ''}${esc(disp(b))}</span></div>`; }).join('')}</div>`;
  }
  function renderTape() {
    const my = cur; if (!my?.args) return;
    q('.tnt-sub').textContent = `${roundName(my.k)} · day ${my.day}`;
    q('.tnt-b').innerHTML = tapeHTML(my.args.players, { seeds: my.card.seeds, ratings: my.card.ratings, odds: my.odds?.win, form: my.form, plans: my.plans });
  }
  function renderFeed(t) {
    const my = cur, md = my?.md; if (!md) return;
    const items = t < 0 ? [] : feedItems(md, t);
    const sig = items.length + ':' + (items[0]?.t ?? -1);
    if (sig === my.feedSig) return; my.feedSig = sig;
    q('.tnf-sub').textContent = t > 0 ? 'Live' : 'What the players are thinking';
    q('.tnf-list').innerHTML = items.length ? items.map(x => `<div class="tnf-r tnf-${x.k}"><span class="num">${fmtMS(x.t)}</span><span class="tnf-who">${chip(x.who, 10)}${esc(disp(x.who))}<em>${THOUGHT_KIND[x.kind] || x.kind}</em></span><span class="tnf-x">${esc(x.text)}</span></div>`).join('') : '<div class="empty">The players are warming up.</div>';
  }
  function renderStats(t) {
    const my = cur, md = my?.md; if (!md) return;
    const sig = Math.floor(t) < 0 ? -1 : scoreAt(md, t).sets.length * 1000 + (md.timeline.findIndex(x => x.t1 > t));
    if (sig === my.stSig) return; my.stSig = sig;
    q('.tns-b').innerHTML = statsHTML(md, Math.max(0, t));
  }
  function renderScore(t) {
    const my = cur, md = my?.md; if (!md) return;
    const html = scoreboardHTML(md, t, { title: roundName(my.k) });
    if (html !== my.sbSig) { my.sbSig = html; sbEl.innerHTML = html; }
    sbEl.hidden = false;
  }

  /* ---------------- the clock loop ---------------- */
  const TR = (window.__tennisTrace = window.__tennisTrace || []);
  const TRS = new Set();
  function trace(what, key = cur?.key) { const k = (key || '') + ' ' + what; if (TRS.has(k)) return; TRS.add(k); TR.push({ k, at: Date.now() }); if (TR.length > 400) TR.shift(); }
  function sync(T, speed) {
    if (!viewer || !cur?.loaded) return;
    if (speed === 0) { if (viewer.playing) viewer.pause(); if (Math.abs(viewer.time - T) > 0.05) viewer.show(T); return; }
    if (!viewer.playing || viewer.replaying || Math.abs(viewer.time - T) > 0.5) { viewer.show(T); viewer.play(speed); }
  }
  function replayClip(my, clip, T, s, mul = null) {
    if (!viewer || !my.loaded) return;
    if (my.clip === clip && viewer.replaying) return;
    if (my.clip === clip && my.clipDone) return;
    my.clip = clip; my.clipDone = false;
    const r = clip.rate * (mul ?? s.rate);
    const p = viewer.replay ? viewer.replay(T, clip.to, r) : null;
    if (p?.then) p.then(() => { if (my.clip === clip) my.clipDone = true; }).catch(() => {});
    else { viewer.show(T); viewer.play(r); }
  }

  function tick() {
    if (!alive) return;
    const now = Date.now(), s = tstate(now);
    if (!s.open) { renderClosed(s, now); return; }
    if (closed) { closed = null; closedEl.hidden = true; openEl.hidden = false; q('.tn-livechip').hidden = false; }
    if (!cur || cur.g !== s.g) loadSlot(s);
    const my = cur, ph = s.phase;
    const pre = ph === 'preview' || ph === 'backstage' || ph === 'desk';
    q('.tn-phase').innerHTML = `<span class="tnph-n">${({ preview: 'PREVIEW · BETS OPEN', backstage: 'BACKSTAGE · BETS OPEN', desk: 'THE DESK · BETS OPEN', walkout: 'WALKOUT', match: 'LIVE MATCH', post: 'RESULT' })[ph]}</span> <b class="num">${fmtClock(s.phaseLeft)}</b>`;
    clockEl.hidden = false; clockEl.querySelector('.tnc-p').textContent = pre ? 'Bets lock in' : ({ walkout: 'First serve in', match: 'Match clock', post: 'Next match in' })[ph];
    clockEl.querySelector('.tnc-t').textContent = ph === 'match' ? fmtMS(s.matchT) : ph === 'post' ? fmtClock((s.nextSlotMs - now) / 1000) : fmtClock(pre ? s.lockLeft : s.phaseLeft);
    // markets
    const revealed = ph === 'post' && !!my && isRevealedTennis(my.key, now);
    markets.tick(s.slotT);
    const smap = revealed && my?.summary && my.book ? settledMap(my.book, my.summary) : null;
    markets.setState({ open: s.bettingOpen && !!my?.book, lockLeft: s.bettingOpen ? s.lockLeft : (s.nextSlotMs - now) / 1000, settledMap: smap, pending: ph === 'match' || (ph === 'post' && !revealed),
      label: ph === 'post' && !revealed ? 'Awaiting the official result' : 'Predictions locked' });
    if (outDay != null) {
      const w = outrightWindow(outDay, now);
      outright.tick(w.t);
      const champRevealed = s.k === 14 && revealed;
      outright.setState({ open: w.open, lockLeft: w.open ? (w.lockAt - now) / 1000 : (s.nextSlotMs - now) / 1000, settledMap: champRevealed && my?.summary ? { outright: my.summary.winner } : null, label: s.k === 14 && !pre ? 'Title market closed for the Final' : 'Closed while a match is on court' });
    }
    if (!my) return;
    trace(ph);
    if (my.err) { loadOv.hidden = false; setLoad('Rain delay', 0, my.err + ' Retrying…'); return; }
    const ready = !!my.md && (my.loaded || !!viewerErr);
    if (!ready) {
      const el = (performance.now() - my.t0) / 1000;
      setLoad(!my.args ? 'Loading the order of play…' : pre ? 'Simulating the match…' : 'Catching up with the live match…', my.md ? 0.97 : Math.min(0.95, 0.1 + el / 6), my.args ? `${roundName(my.k)} · deterministic agents, simulated in your browser` : '');
      loadOv.hidden = false;
      const compact = !!(my.args && my.odds && pre);
      loadOv.classList.toggle('compact', compact);
      if (compact) setCard('preview', previewHTML(my));
      return;
    }
    loadOv.hidden = true; loadOv.classList.remove('compact');
    const pt = programmeT(s);
    const endT = my.summary.endT;
    const celebrate = endT + 6;
    let viewT = null;
    stage.classList.toggle('nohud', !(ph === 'match' || (ph === 'post' && pt <= celebrate)));
    const v2 = s.ver === 2, tsfx = show?.sfx || null;
    const sc = v2 && show?.sceneAt ? show.sceneAt(pt) : null;
    stage.dataset.seg = ph;
    if (ph === 'preview') { sync(0, 0); setCard('preview', previewHTML(my)); setBanner(''); sbEl.hidden = true; renderFeed(-1); renderStats(-1); }
    else if (ph === 'backstage') {
      sync(0, 0); sbEl.hidden = true; renderFeed(-1); renderStats(-1); tsfx?.ambience?.(0.12);
      const on = applyScene(my, sc || { name: 'backstage', side: 0, shot: 'wide' }, pt);
      if (on) { hideCard(); setBanner(sc?.name === 'tunnel' ? 'THE TUNNEL' : 'BACKSTAGE · LOCKER ROOM'); } else { setCard('backstage', backstageHTML(my, sc)); setBanner(''); }
    } else if (ph === 'desk') {
      sync(0, 0); applyScene(my, { name: 'court' }, pt); setCard('desk', deskHTML(my)); setBanner(''); sbEl.hidden = true; renderFeed(-1); renderStats(-1); tsfx?.ambience?.(0.35);
    }
    else if (ph === 'walkout') {
      sync(0, 0); applyScene(my, { name: 'court' }, pt); setCard('walkout', walkoutHTML(my)); setBanner(''); sbEl.hidden = true;
      tsfx?.ambience?.(0.7); if (!my.cheered) { my.cheered = true; tsfx?.cheer?.(0.8); }
    }
    else if ((ph === 'match' || ph === 'post') && pt <= celebrate) {
      // live (and, if the match runs past the match window, into the post phase until the last point)
      applyScene(my, { name: 'court' }, pt); tsfx?.ambience?.(null);
      hideCard(); setBanner(''); viewT = Math.min(pt, my.md.duration ?? celebrate); sync(viewT, s.rate);
      renderScore(viewT); renderFeed(viewT); renderStats(viewT);
    } else if (ph === 'match') {
      // finished early: highlight replays (the booth talks over exactly these clips)
      applyScene(my, { name: 'court' }, pt); tsfx?.ambience?.(0.3);
      hideCard(); renderScore(Infinity); renderFeed(endT + 1); renderStats(Infinity);
      const clip = (show?.replay?.clips || []).find(c => pt >= c.wallFrom && pt < c.wallTo);
      if (clip) { viewT = clip.from + (pt - clip.wallFrom) * clip.rate; replayClip(my, clip, viewT, s); setBanner('REPLAY'); }
      else { viewT = Math.min(my.md.duration ?? celebrate, endT + 4); my.clip = null; sync(viewT, 0); setBanner(''); }
    } else if (ph === 'post') {
      setBanner(''); renderScore(Infinity); renderFeed(endT + 1); renderStats(Infinity);
      viewT = Math.min(my.md.duration ?? celebrate, endT + 4);
      if (!revealed) { applyScene(my, { name: 'court' }, pt); sync(viewT, 0); tsfx?.ambience?.(0.45); setCard('vince', `<div class="tnv"><div class="tnv-k">Official result</div><div class="tnv-t disp">Vince has the result…</div></div>`); if (!show) caption('VINCE', 'Ladies and gentlemen… we have a result!'); }
      else {
        if (!show) caption('VINCE', `Game, set and match… ${disp(my.summary.winner)}! ${my.summary.scoreW}`);
        if (!my.roared) { my.roared = true; tsfx?.cheer?.(1); }
        // v2 after the result: the interviews (TRENDER's interview scene), the reel (slow-mo replays), the next-match card
        const iv = v2 && sc && sc.name === 'interview';
        const reel = v2 && sc && sc.shot === 'reel' ? (show?.reel || []).find(c => pt >= c.wallFrom && pt < c.wallTo) : null;
        if (iv && applyScene(my, sc, pt)) { hideCard(); setBanner(sc.setting === 'presser' ? 'PRESS ROOM' : 'ON-COURT INTERVIEW'); tsfx?.ambience?.(sc.setting === 'presser' ? 0.02 : 0.4); }
        else if (reel) { applyScene(my, { name: 'court' }, pt); hideCard(); const vt = reel.from + (pt - reel.wallFrom) * reel.rate; viewT = vt; replayClip(my, reel, vt, s, PROG2.post[1] / s.phases[s.phaseIdx].len); setBanner('REPLAY'); tsfx?.ambience?.(0.25); }
        else {
          applyScene(my, { name: 'court' }, pt); sync(viewT, 0); my.clip = null; tsfx?.ambience?.(0.3);
          if (iv) setCard('iv-' + sc.side + sc.setting, interviewHTML(my, sc));
          else if (v2 && sc?.shot === 'next' && my.next?.players?.length === 2) setCard('next', nextHTML(my));
          else setCard(my.k === 14 ? 'trophy' : 'result', resultHTML(my));
        }
        if (!my.settled) {
          my.settled = true; trace('settle');
          settleKey(my.key, my.summary, my.book); markets.refreshPositions();
          if (my.k === 14) { settleKey(`t${my.day}:out`, { champion: my.summary.winner }); outright.refreshPositions(); }
          setTimeout(() => { renderNext(); }, 300);
        }
        if (!show && s.phaseLeft < 4) caption('', '');
      }
    }
    if (v2) trace('scene:' + (sceneState.key || 'court'));
    if (ph !== 'match' && !(ph === 'post' && banner.textContent === 'REPLAY' && !banner.hidden)) my.clip = null;
    trace(ph + ':' + (card.hidden ? '' : card.dataset.k) + ':' + (banner.hidden ? '' : banner.textContent));
    try { show?.at?.(pt, viewT ?? undefined); } catch (e) { console.warn('[tennis] show', e); }
  }

  /* ---------------- outside the session ---------------- */
  async function renderClosed(s, now) {
    if (!closed || closed.nextDay !== s.nextDay) {
      closed = { nextDay: s.nextDay, showDay: s.showDay, built: false };
      cur = null; try { show?.stop?.(); } catch {} caption('', '');
      openEl.hidden = true; closedEl.hidden = false; q('.tn-livechip').hidden = true;
      q('.tn-title').textContent = ''; q('.tn-round').innerHTML = ''; q('.tn-tag').textContent = '';
      closedEl.innerHTML = `<div class="tn-cl-hero card"><div class="tncl-k">CENTRE COURT · AI SPORTS TENNIS</div><div class="tncl-t disp">Courts open at 12:00 UTC</div>
        <div class="tncl-c num">--:--:--</div><div class="tncl-s">Every day 12:00–18:00 UTC: a 16-player draw, 15 matches, one champion. Free-play predictions on every match.</div></div>
        <div class="tn-cl-grid"><div class="tn-cl-main"></div><aside class="tn-cl-side"><div class="tn-cl-out"></div></aside></div>`;
      buildClosed(s).catch(e => console.warn('[tennis] closed page', e));
    }
    q('.tn-phase').innerHTML = `<span class="tnph-n">COURTS CLOSED</span>`;
    const c = closedEl.querySelector('.tncl-c'); if (c) c.textContent = fmtHMS(s.nextOpenMs - now);
    if (closed.out) {
      const w = outrightWindow(s.nextDay, now);
      closed.out.tick(w.t);
      closed.out.setState({ open: w.open, lockLeft: w.open ? (w.lockAt - now) / 1000 : 0, label: 'The title market opens at 11:00 UTC' });
    }
  }
  async function buildClosed(s) {
    const my = closed;
    await loadSim();
    const main = closedEl.querySelector('.tn-cl-main');
    const parts = [];
    if (s.showDay >= 1) {
      const rv = await revealedOf(s.showDay, Date.now());
      if (closed !== my) return;
      const fin = rv.summaries[14];
      if (fin) parts.push(`<div class="card tn-champ"><div class="tnch-k">Champion · day ${s.showDay} (${S.dayDate(s.showDay)})</div><div class="tnch-w disp">🏆 ${chip(fin.winner, 30)} ${esc(disp(fin.winner))}</div><div class="tnch-s">beat ${esc(disp(fin.loser))} <b class="num">${esc(fin.scoreW)}</b> in the Final</div></div>`);
      const rows = Object.values(rv.summaries).sort((a, b) => b.k - a.k).map(x => `<tr><td><b>${esc(roundName(x.k))}</b><br><small class="muted num">#${x.k + 1}</small></td><td>${plink(x.winner)} <small class="muted">d.</small> ${plink(x.loser)}</td><td class="num">${esc(x.scoreW)}</td><td class="r"><a class="btn btn-sm btn-ghost tn-rp" href="#/tennis/replay/${x.day}-${x.k}">▶ Replay</a></td></tr>`).join('');
      parts.push(`<div class="card"><div class="card-h"><h2>Day ${s.showDay} results</h2><a class="sub" href="#/tennis/draw?d=${s.showDay}">Draw ›</a></div>${rows ? `<table class="tbl tn-tbl"><tbody>${rows}</tbody></table>` : '<div class="empty">No matches were played.</div>'}<p class="muted tn-note">Replays are not live: no predictions on them.</p></div>`);
    }
    // the next session's draw
    try {
      const nc = await cardOf(s.nextDay);
      if (closed !== my) return;
      parts.push(`<div class="card"><div class="card-h"><h2>Day ${s.nextDay} draw · round of 16</h2><a class="sub" href="#/tennis/draw?d=${s.nextDay}">Full draw ›</a></div><div class="tnd-mini">${[0, 1, 2, 3, 4, 5, 6, 7].map(j => { const a = nc.draw[2 * j], b = nc.draw[2 * j + 1]; return `<div class="tnd-m"><span>${nc.seeds[a] ? `<em>${nc.seeds[a]}</em>` : ''}${esc(disp(a))}</span><span>${nc.seeds[b] ? `<em>${nc.seeds[b]}</em>` : ''}${esc(disp(b))}</span></div>`; }).join('')}</div>${nc.out?.length ? `<p class="muted tn-note">Sitting out: ${nc.out.map(id => esc(disp(id))).join(', ')}</p>` : ''}</div>`);
    } catch (e) { console.warn('[tennis] next draw', e); }
    main.innerHTML = parts.join('');
    // the title market for the next session (open 11:00-12:00 UTC and in every preview)
    const outBox = closedEl.querySelector('.tn-cl-out');
    if (s.nextDay >= 1) {
      const mk = createTennisMarkets(outBox, { heading: `Day ${s.nextDay} title`, cls: 'tn-out', lockedText: 'Opens at 11:00 UTC ·', lockedHint: 'The title market opens at 11:00 UTC.',
        onBalance: (b) => shell.refreshBalance(b), windowOf: (now) => { const w = outrightWindow(s.nextDay, now); return { now, openAt: w.openAt, lockAt: w.open ? w.lockAt : now - 1, t: w.t }; } });
      mk.reset(`t${s.nextDay}:out`, -1, `Day ${s.nextDay} title`);
      const r = await outrightBook(s.nextDay);
      if (closed !== my) return;
      mk.setBook(r.book);
      my.out = mk;
    }
    my.built = true;
  }

  if (isDevClock) root.querySelector('.tn-head .eh-l').append(h('span.chip.locked', 'DEV CLOCK' + (TDEV.fast ? ' · FAST' : '')));
  tick();
  timer = setInterval(tick, 200);
  return () => {
    alive = false; clearInterval(timer);
    try { show?.stop?.(); } catch {}
    viewerP.then(v => v && v.dispose());
    viewer = null;
  };
}
