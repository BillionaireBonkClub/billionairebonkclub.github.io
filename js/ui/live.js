// The live page and the orchestration loop: wall clock (schedule) → fight → viewer.show(mode, t, extra)
// every frame, events → commentary / agent feed / sounds, odds → markets, result → settlement.
import { api, getState, phaseLen, lockLead, fightStartMs, cycleStartMs, getFight, walletHistory, DEV, careerSync, onCareerSync, oddsFor, mySummary, normSummary, upcomingFor, fighterView, progOf, roundSecs, breakSecs, careerAt } from './api.js';
import { buildGfx } from './showgfx.js';
import { h, esc, fmtClock, fmtTime, fmtInt, fmtPct, cap, STYLE_LABEL, METHOD_LABEL, recordStr, heightFor, reachFor, displayName, ICON, toast, teamColor, techName, SPECTACULAR, campLabel } from './util.js';
import { createOverlay } from './overlay.js';
import { createMarkets } from './markets-ui.js';
import { createFeed } from './feed.js';
import { portraitEl, portraitSVG } from './portrait.js';
import { createCommentary, SPEAKERS } from '../audio/commentary.js';
import { buildScript } from '../audio/script.js';
import { divOf, scriptOpts, showOpts, showInfo, tableAfter, mergeScripts } from '../audio/script-opts.js'; // shared with the server voice renderer (tools/voice)
import { buildShowScript, previewSeg, finaleSeg, postPlan as showPostPlan, reel, moments, fotdPick, breakdownOf } from '../audio/show.js';
import * as sfx from '../audio/sfx.js';
import { ACTIONS } from '../sim/actions.js';
import { standings, seasonInfo, isMain, isFinale, boutBadge, scorecardEl, wld } from './division.js';
import { noteReveal } from './reveal.js';
import { mountHero } from './home.js';
import { flashChange } from './fx.js';

const CAMS = ['auto', 'wide', 'red', 'blue', 'top'];
const pad2 = (n) => String(Math.floor(n)).padStart(2, '0');
const fmtHMS = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return t >= 3600 ? `${pad2(t / 3600)}:${pad2((t % 3600) / 60)}:${pad2(t % 60)}` : `${pad2(t / 60)}:${pad2(t % 60)}`; };
const BRK = () => breakSecs(); // the break between rounds (s)
/** the championship badge text for a title fight */
export const MAIN_EVENT = 'MAIN EVENT · 5 ROUNDS';
export const FINALE = 'SEASON FINALE · TITLE FIGHT';
/** 'S2 · Bout 95' / 'S2 · FINALE' (v4 bout labels), else 'Bout #cycle' */
export function boutLabel(mu, cycle) { return mu?.season != null && mu?.bout != null ? `Season ${mu.season} · ${mu.finale ? 'Finale' : 'Bout ' + (mu.bout + 1)}` : 'Bout #' + (cycle ?? mu?.cycle); }
const oddsCache = new Map();
/** the division context of a bout (moved to js/audio/script-opts.js so the server builds the same script) */
export { divOf };
let P = null; // persistent player (viewer survives navigation)

async function ensurePlayer() {
  if (P) return P;
  const el = h('div.player#player');
  const host = h('div.viewer-host');
  el.append(host);
  P = { el, host, viewer: null, overlay: null, cam: 0, ready: null };
  P.ready = (async () => {
    try {
      P.viewer = await api.createViewer(host, { quality: 'high' });
    } catch (e) {
      console.error('[live] createViewer failed, using the mock viewer', e);
      const M = await import('./mocks.js'); host.innerHTML = '';
      P.viewer = await M.createViewer(host, {}); api.viewerIsMock = true;
    }
    if (P.viewer?.onImpact) P.viewer.onImpact((ev) => P.onImpact && P.onImpact(ev));
    new ResizeObserver(() => { try { P.viewer?.resize?.(); } catch {} }).observe(host);
  })();
  return P;
}

export async function mountLive(app, shell) {
  const p = await ensurePlayer();
  app.innerHTML = '';
  const root = h('div.live.page-enter');
  root.innerHTML = `
    <div class="hero-slot"></div>
    <div class="ev-head">
      <div class="eh-l"><span class="chip live"><span class="live-dot" style="background:#fff"></span>LIVE</span><span class="eh-title disp">AI Fight Night</span><span class="eh-bout num"></span><span class="eh-tf"></span></div>
      <div class="eh-m disp"></div>
      <div class="eh-r"><span class="eh-phase"></span></div>
    </div>
    <div class="live-grid">
      <section class="stage-col">
        <div class="player-slot"></div>
        <div class="under">
          <div class="feed-slot"></div>
          <div class="card stats"><div class="card-h"><span class="h-ico">${ICON.chart}</span><h2>Fight stats</h2><span class="sub st-sub">Live</span></div><div class="card-b st-body"></div></div>
        </div>
      </section>
      <aside class="side-col">
        <div class="mk-slot"></div>
        <div class="card fc"><div class="card-h"><span class="h-ico">${ICON.cal}</span><h2>Fight card</h2><span class="sub">3 rounds · title fights 5</span></div><div class="fc-list"></div></div>
      </aside>
    </div>
    <div class="lower-grid">
      <div class="card tape"><div class="card-h"><span class="h-ico">${ICON.tape}</span><h2>Tale of the tape</h2><span class="sub tape-sub"></span></div><div class="tape-b"></div></div>
      <div class="lg-col">
        <div class="card fair"><div class="card-h"><span class="h-ico">${ICON.shield}</span><h2>Provably fair</h2></div><div class="card-b fair-b"></div></div>
        <div class="card recent"><div class="card-h"><span class="h-ico">${ICON.trophy}</span><h2>Recent results</h2><a class="sub" href="#/results">All results ›</a></div><div class="rr-list"></div></div>
      </div>
    </div>`;
  app.append(root);
  // v2 home hero: every sport live now + next up (js/ui/home.js); the MMA tile scrolls to this page's player
  let offHero = null;
  try { offHero = mountHero(root.querySelector('.hero-slot'), { onMMA: () => root.querySelector('.ev-head')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }); } catch (e) { console.warn('[hero]', e); }
  root.querySelector('.player-slot').append(p.el);
  await p.ready;
  if (!p.overlay) p.overlay = createOverlay(p.el, { control: (a) => P.control && P.control(a) });
  const ov = p.overlay;
  const markets = createMarkets(root.querySelector('.mk-slot'), { onBalance: (bump) => shell.refreshBalance(bump) });
  const feed = createFeed(root.querySelector('.feed-slot'));
  const comm = shell.commentary || (shell.commentary = createCommentary({}));
  comm.onCaptionTarget = ov;
  // route commentary output to this overlay
  let gfxSel = null; // the graphic the current show line is about
  const voice = shell.voice || null; // the scripted fight commentary (VOICE-INTEGRATION.md), null → event commentary
  shell.setCommentaryOutput({
    onCaption: (l) => { ov.caption(l); if (l.gfx && l.tag === 'show') gfxSel = { ...l.gfx, at: performance.now() }; },
    onCaptionClear: () => ov.clearCaption(),
    onLowerThird: (info) => { if (info) ov.lowerThird(info); else ov.lowerThird(null); },
    onHdStatus: (st) => hdStatus(st),
  });
  // the voice's clock: seconds since this bout's round-1 bell = the script's programme time (breaks are exactly 20 s).
  // With the show script (CONTRACT-V7 §B3) it runs the whole cycle: negative through the pre-fight show and the walkouts.
  // null between bouts, or (fight script only) before the bell / once the post-fight desk show has taken the mic
  shell.voiceClock = () => {
    if (!mounted || !cur || !cur.script || cur.flags.voiceOff || cur.bellMs == null) return null;
    const pt = (Date.now() - cur.bellMs) / 1000;
    const from = cur.showOn ? -(cur.preS || 0) - 1 : 0, to = (cur.cycleLenS || 600) - (cur.showOn ? cur.preS || 0 : 0);
    return pt < from || pt > to ? null : pt;
  };
  /** who is talking right now (the viewer animates the desk/backstage speaker) */
  const talker = () => (cur?.showOn ? voice?.speaking?.speaker || null : comm.speaker);
  const offSync = onCareerSync((st) => ov.sync(st));

  let mounted = true, raf = 0, cur = null, loading = null, lastUi = 0, lastSlow = 0, prevPhase = null, theatre = false;
  const q = (s) => root.querySelector(s);

  /* ---------------- controls ---------------- */
  const syncControls = () => ov.setControls({ muted: sfx.isMuted(), voice: comm.voiceOn, theatre });
  P.control = (a) => {
    if (a === 'unlock') { shell.unlockAudio(); }
    if (a === 'mute') { shell.unlockAudio(); sfx.setMuted(!sfx.isMuted()); comm.setMuted(sfx.isMuted()); }
    if (a === 'hd' && voice && DEV.hd) { voice.setHD(!voice.hdOn); hdBtn?.classList.toggle('on', voice.hdOn); hdBtn?.classList.toggle('off', !voice.hdOn); toast(voice.hdOn ? 'HD voices on (beta)' : 'HD voices off', voice.hdOn ? 'Downloading the voice model once (~90–330 MB). Lines fall back to the browser voice until it is ready.' : 'Back to the browser voices.', 'info', 3000); }
    if (a === 'voice') { comm.setVoiceOn(!comm.voiceOn); toast(comm.voiceOn ? 'Commentary voice on' : 'Commentary voice off', comm.voiceOn ? 'Rex, Nina and Vince are on the mic.' : 'Captions stay on.', 'info', 2000); }
    if (a === 'cam') { p.cam = (p.cam + 1) % CAMS.length; try { p.viewer.setCameraMode?.(CAMS[p.cam]); } catch {} ov.camLabel('CAM · ' + CAMS[p.cam].toUpperCase()); }
    if (a === 'theatre') { theatre = !theatre; root.classList.toggle('theatre', theatre); setTimeout(() => p.viewer?.resize?.(), 50); }
    if (a === 'full') { if (document.fullscreenElement) document.exitFullscreen(); else p.el.requestFullscreen?.().catch(() => {}); }
    syncControls();
  };
  ov.camLabel('CAM · ' + CAMS[p.cam].toUpperCase());
  // HD voices (beta, Kokoro): only with ?hd=1
  let hdBtn = null;
  function hdStatus(st) {
    if (!hdBtn) return;
    const pc = st?.status === 'loading' ? ' ' + Math.round((st.progress || 0) * 100) + '%' : st?.status === 'error' ? ' !' : '';
    hdBtn.querySelector('span').textContent = 'HD' + pc;
    hdBtn.title = 'HD voices (beta): ' + (st?.status || 'off');
  }
  if (DEV.hd && voice) {
    hdBtn = ov.el.querySelector('.cb-hd');
    if (!hdBtn) {
      hdBtn = h('button.cb.cb-hd', { title: 'HD voices (beta) (H)', 'data-a': 'hd' }, h('span', 'HD'));
      hdBtn.addEventListener('click', (e) => { e.stopPropagation(); P.control && P.control('hd'); });
      ov.el.querySelector('.cb-sp')?.before(hdBtn);
    }
    hdBtn.classList.toggle('on', voice.hdOn); hdBtn.classList.toggle('off', !voice.hdOn);
  }
  syncControls();
  sfx.onMute(() => syncControls());
  const onKey = (e) => {
    if (e.target?.closest?.('input,textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase(); const map = { m: 'mute', v: 'voice', c: 'cam', t: 'theatre', f: 'full', ...(DEV.hd ? { h: 'hd' } : {}) };
    if (map[k]) { P.control(map[k]); e.preventDefault(); }
  };
  addEventListener('keydown', onKey);
  const onFs = () => { p.el.classList.toggle('fs', !!document.fullscreenElement); setTimeout(() => p.viewer?.resize?.(), 60); };
  document.addEventListener('fullscreenchange', onFs);

  /* ---------------- impacts → sound ---------------- */
  P.onImpact = (ev) => {
    if (!mounted || !shell.ready()) return;
    const pw = Math.min(1, (ACTIONS[ev.tech]?.power ?? 0.5) * (ev.big ? 1.35 : 0.85));
    if (ev.outcome === 'pads') { sfx.impact(pw * 0.45, 'blocked'); return; }
    if (ev.outcome === 'landed') sfx.impact(pw, 'landed'); else if (ev.outcome === 'blocked' || ev.outcome === 'checked' || ev.outcome === 'parried') sfx.impact(pw * 0.6, 'blocked'); else sfx.whiff();
  };

  /* ---------------- per-cycle load ---------------- */
  async function loadCycle(c) {
    const d = await getFight(c);
    if (!mounted) return;
    const ctrl = ctrlCum(d.fight);
    const rounds = d.rounds || d.fight.rounds || (isMain(d.mu) ? 5 : 3);
    cur = { ...d, rounds, odds: oddsCache.get(c)?.odds || null, evIdx: 0, jumped: false, flags: {}, deferred: [], settledMap: null, ctrl, hls: Array.from({ length: rounds + 1 }, (_, r) => (r ? highlight(d.fight, r) : null)), rs: roundSecs(d.fight), reel: reel(d, 6), finished: false, next: null };
    // the pre-scripted, intensity-driven fight commentary (from the first bell to the end of the post-fight)
    const st0 = getState();
    cur.bellMs = fightStartMs(c); cur.cycleLenS = st0.cycleLen || 600; cur.preS = Math.max(0, (cur.bellMs - cycleStartMs(c)) / 1000);
    // the result is public from Vince's winner line on (js/ui/reveal.js): every result display below waits for it
    cur.revealMs = noteReveal(cur);
    if (voice) loadVoice(cur);
    viewerLoad(d);
    ov.setFighters(d.red, d.blue, isMain(d.mu), divOf(d).rows); ov.resetBars(); ov.result(null); ov.replay(false);
    comm.reset(commCtx(d));
    feed.reset(d.red, d.blue);
    if (markets.cycle !== c) markets.reset(c, d.red, d.blue);
    prevPhase = null;
    renderHead(); renderTape(); renderFair(); renderCard(); renderRecent(); renderScore();
    // odds (Monte Carlo) — cached per cycle
    let oc = oddsCache.get(c);
    if (!oc) { oc = { p: oddsFor(d, (x) => { if (markets.cycle === c) markets.progress(x); }) }; oddsCache.set(c, oc); }
    try {
      const o = oc.odds || await oc.p; oc.odds = o;
      if (cur?.cycle === c && mounted) { cur.odds = o; markets.setOdds(o); comm.setOdds(o); renderTape(); if (cur.finished) settle(); }
    } catch (e) { console.error('[live] computeOdds failed', e); if (cur?.cycle === c) cur.flags.oddsFailed = true; }
  }
  /** the commentary for a bout: the fight script (script.js) + the show script (show.js: pre-fight show, walkouts, post-fight
   *  show, season wrap), one track on one clock, the same lines the server renders (tools/voice/site.mjs builds it the same
   *  way). The show needs the NEXT bout (its backstage is in this bout's post-fight show): wait for it a few seconds, else go
   *  without it. If the show script cannot be built, commentary.js runs the show talk live, as before. */
  const scripted = () => !!(cur && (cur.script || cur.scriptPending)); // the scripted voice owns (or is about to own) the fight
  function loadVoice(b) {
    let fightScript;
    try { fightScript = buildScript(b.fight, b.red, b.blue, scriptOpts(b)); } catch (e) { console.error('[live] buildScript failed; using the event commentary', e); return; }
    b.scriptPending = true;
    const go = (show) => {
      b.scriptPending = false;
      if (cur !== b || !mounted) return;
      const s0 = getState(Date.now());
      const joinedLate = !['finale_show', 'preview', 'walkout'].includes(s0.phase);
      b.showOn = !!show?.length; b.script = b.showOn ? mergeScripts(fightScript, show) : fightScript;
      if (b.showOn) { comm.stop(); cur.flags.segKey = null; }
      // clips: the server-made voices for this bout (js/audio/clips.js), if the host has them; else Web Speech
      voice.load(b.script, shell.voiceClock() ?? -Infinity, { hd: !joinedLate, clips: { season: b.mu?.season ?? api.SEASON, cycle: b.cycle } });
    };
    const timeout = new Promise(r => setTimeout(() => r(undefined), 6000));
    Promise.race([getFight(b.cycle + 1).catch(() => null), timeout])
      .then(next => showOpts(b, next ?? null))
      .then(o => buildShowScript(b, o))
      .catch(e => { console.warn('[live] show script unavailable; the show talk stays live', e); return null; })
      .then(go);
  }
  const commCtx = (d) => ({ fight: d.fight, red: d.red, blue: d.blue, cycle: d.cycle, title: isFinale(d.mu), main: isMain(d.mu), finale: isFinale(d.mu), div: divOf(d), rounds: d.rounds || (isMain(d.mu) ? 5 : 3), odds: oddsCache.get(d.cycle)?.odds || null, nameOf: (id) => api.getFighter(id)?.name || id });
  let viewerCycle = null;
  function viewerLoad(d) {
    if (viewerCycle === d.cycle) return;
    viewerCycle = d.cycle;
    try { const r = p.viewer.load(d.fight, d.red, d.blue); if (r?.catch) r.catch(e => console.error('[live] viewer.load failed', e)); } catch (e) { console.error('[live] viewer.load failed', e); }
  }
  /* viewer mode support (ARENA adds 'backstage' and 'desk' in v2): feature-detect, fall back to 'preview' */
  const supCache = new Map();
  function supports(m) {
    if (supCache.has(m)) return supCache.get(m);
    const v = p.viewer; let ok = false;
    try {
      if (typeof v?.supports === 'function') ok = !!v.supports(m);
      else if (Array.isArray(v?.modes)) ok = v.modes.includes(m);
      else ok = !api.viewerIsMock && String(v?.show).includes(`'${m}'`);
    } catch { ok = false; }
    supCache.set(m, ok); return ok;
  }
  /* show data for a bout (career storylines etc.), cached on the bout */
  const tryc = (f) => { try { return f(); } catch (e) { return null; } };
  function showData(d) {
    if (d._show) return d._show;
    return (d._show = { ...showInfo(d), red: d.red, blue: d.blue, title: isFinale(d.mu), main: isMain(d.mu), finale: isFinale(d.mu), div: divOf(d), season: d.mu.season ?? api.SEASON, roundSecs: roundSecs(d.fight), cycle: d.cycle, nameOf: (id) => api.getFighter(id)?.name || String(id || '').toUpperCase() });
  }
  // the show's segment plan (previewSeg, finaleSeg, postPlan) is shared with the show script: js/audio/show.js
  /** the season-wrap data: the finale result, the champion, the final table */
  function wrapLoad() {
    if (cur.wrap) return;
    const R = cur.fight.result, w = R.winner, W = w == null ? null : w ? cur.blue : cur.red;
    const dv = divOf(cur), oldCh = dv.table.find(x => x.champion)?.id ?? (cur.red.champion ? cur.red.id : cur.blue.champion ? cur.blue.id : null);
    const champ = W && (W.id !== oldCh) ? W.id : oldCh ?? W?.id ?? null;
    cur.wrap = { result: R, champion: champ, changed: !!(W && oldCh && W.id !== oldCh), table: dv.table.map(r => ({ ...r, champion: r.id === champ })), season: cur.mu.season ?? api.SEASON };
    // the career after the finale has the archived final table (the next season's table starts from zero)
    const mine = cur;
    careerAt(cur.cycle + 1).then(car => {
      if (!car || mine !== cur) return;
      const S = mine.wrap.season;
      let t = null;
      try { t = typeof car.standings === 'function' ? car.standings(S) : null; } catch {}
      if (!Array.isArray(t) || !t.length) { try { const a = (typeof car.archive === 'function' ? car.archive() : []).find(x => x.season === S); t = a?.table || null; if (a?.champion) mine.wrap.champion = a.champion?.id ?? a.champion; } catch {} }
      if (Array.isArray(t) && t.length) mine.wrap.table = t.map((r, i) => ({ ...r, rank: r.rank ?? i + 1, champion: r.id === mine.wrap.champion }));
    }).catch(() => {});
  }
  function wrapInfo() { wrapLoad(); const w = cur.wrap; return { wrap: w, champion: api.getFighter(w.champion), table: w.table, result: w.result, changed: w.changed, season: w.season }; }
  const BUG = {
    open: (d) => ({ text: isFinale(d.mu) ? 'SEASON FINALE · PRE-FIGHT SHOW' : isMain(d.mu) ? 'MAIN EVENT · PRE-FIGHT SHOW' : 'AI FIGHT NIGHT · PRE-FIGHT SHOW', sub: `SEASON ${d.mu.season ?? api.SEASON} · LIVE FROM THE DESK` }),
    red: (d) => ({ text: 'BACKSTAGE · RED CORNER', sub: 'PREP BAY · ' + d.red.name, corner: 0 }),
    blue: (d) => ({ text: 'BACKSTAGE · BLUE CORNER', sub: 'PREP BAY · ' + d.blue.name, corner: 1 }),
    story: () => ({ text: 'THE DESK · STORYLINES', sub: 'REX CALLOWAY · DR. NINA VOLT' }),
    hl: () => ({ text: 'HIGHLIGHTS', sub: 'THE BIG MOMENTS' }),
    f_open: (d) => ({ text: `SEASON ${d.mu.season ?? ''} FINALE · LIVE`, sub: 'THE TITLE FIGHT · CHAMPION VS #1 CONTENDER' }),
    f_red: (d) => ({ text: 'SEASON FINALE · BACKSTAGE · RED', sub: (d.red.champion ? 'THE CHAMPION · ' : 'THE CHALLENGER · ') + d.red.name, corner: 0 }),
    f_blue: (d) => ({ text: 'SEASON FINALE · BACKSTAGE · BLUE', sub: (d.blue.champion ? 'THE CHAMPION · ' : 'THE CHALLENGER · ') + d.blue.name, corner: 1 }),
    f_table: (d) => ({ text: 'SEASON FINALE · THE DIVISION', sub: `HOW SEASON ${d.mu.season ?? ''} WAS WON` }),
    f_stakes: () => ({ text: 'SEASON FINALE · THE STAKES', sub: 'FIVE ROUNDS FOR THE BELT' }),
    wrap: (d) => ({ text: `SEASON ${d.mu.season ?? ''} · THE WRAP`, sub: 'THE CHAMPION IS CROWNED' }),
    recap: () => ({ text: 'THE FINISH IN FULL', sub: 'REAL SPEED' }),
    breakdown: () => ({ text: 'THE DESK · BREAKDOWN', sub: 'REX CALLOWAY · DR. NINA VOLT' }),
    nb_red: (d) => ({ text: 'NEXT FIGHT · BACKSTAGE · RED', sub: 'PREP BAY · ' + d.red.name, corner: 0 }),
    nb_blue: (d) => ({ text: 'NEXT FIGHT · BACKSTAGE · BLUE', sub: 'PREP BAY · ' + d.blue.name, corner: 1 }),
    nb_story: (d) => ({ text: 'NEXT FIGHT · TALE OF THE TAPE', sub: d.red.name + ' VS ' + d.blue.name }),
    table: (d) => ({ text: `SEASON ${d.mu.season ?? api.SEASON} · THE DIVISION`, sub: 'THE TABLE AFTER THAT RESULT' }),
    fotd: (f) => ({ text: 'FIGHT OF THE NIGHT SO FAR', sub: `${f.name} · ${f.method}${f.detail ? ' · ' + String(f.detail).toUpperCase() : ''} · R${f.round}` }),
  };
  /** which graphic for a show segment at local time t: the one the commentators are talking about, else a timed default */
  function pickGfx(segId, t, segStart, d, extraD) {
    const sel = gfxSel && gfxSel.at >= segStart ? gfxSel : null;
    const D = { ...showData(d), ...(extraD || {}) };
    let kind, corner = 0;
    if (segId === 'f_open') kind = sel?.kind === 'h2h' ? 'h2h' : 'finale';
    else if (segId === 'f_table' || segId === 'table') kind = 'table';
    else if (segId === 'f_stakes') kind = sel?.kind === 'h2h' ? 'h2h' : t < 16 ? 'stakes' : 'h2h';
    else if (segId === 'wrap') kind = 'wrap';
    else if (segId === 'open') kind = sel?.kind === 'h2h' ? 'h2h' : 'open';
    else if (segId === 'red' || segId === 'blue' || segId === 'nb_red' || segId === 'nb_blue') {
      corner = /blue/.test(segId) ? 1 : 0; D.place = 'l3';
      const gp = D.coach?.[corner] && !D.coach[corner].default; // v6: the coach's game plan replaces 'learned' when there is one
      kind = sel && ['syscheck', 'last', 'learned', 'dossier', 'gameplan'].includes(sel.kind) ? sel.kind : t < 11 ? 'syscheck' : t < 20.5 ? 'last' : gp ? 'gameplan' : 'learned';
      if (t < 1.2) return null;
    } else if (segId === 'story') { kind = sel && ['last', 'learned', 'h2h', 'form', 'dossier'].includes(sel.kind) ? sel.kind : t < 8 ? 'last' : t < 16 ? 'learned' : t < 23 ? 'h2h' : 'form'; corner = sel?.corner ?? 0; }
    else if (segId === 'breakdown') kind = sel && ['verdict', 'stats', 'moments'].includes(sel.kind) ? sel.kind : t < 7 ? 'verdict' : t < 15 ? 'stats' : 'moments';
    else return null;
    if (sel && sel.corner != null && segId !== 'breakdown' && !/^(f_|wrap)/.test(segId)) corner = sel.corner;
    try { return buildGfx(kind, D, corner); } catch (e) { console.warn('[gfx]', kind, e); return null; }
  }
  /** start the commentators' script for a show segment (once per segment) */
  function segTalk(key, segId, d, info) {
    if (!shell.ready() || cur.flags.segKey === key) return;
    cur.flags.segKey = key; gfxSel = null;
    if (cur.showOn) return; // the show script (voice) is already talking over this segment
    if (cur.finished && voice && !cur.flags.voiceOff) { cur.flags.voiceOff = 1; voice.hush(); }
    comm.previewSegment(segId, { ...showData(d), ...info });
  }
  /** the post-finish show plan (relative to the finish), deterministic from the fight + time left (js/audio/show.js) */
  const postPlan = (remaining, early) => showPostPlan(cur, remaining, early, cur.reel, fotdPick(cur));
  /** start loading the next bout as soon as this one is over (odds + markets open early) */
  function prepNext() {
    if (cur.next || cur.flags.nextLoading) return;
    cur.flags.nextLoading = 1;
    const c = cur.cycle + 1, mine = cur;
    const fp = cur.plan?.find(x => x.id === 'fotd');
    if (fp) getFight(fp.fotd.cycle).then(d => { if (mine === cur && mounted) mine.fotdD = d; }).catch(e => console.warn('[live] fight of the night', e));
    getFight(c).then(d => {
      if (mine !== cur || !mounted) return;
      mine.next = d;
      let oc = oddsCache.get(c);
      if (!oc) { oc = { p: oddsFor(d, (x) => { if (markets.cycle === c) markets.progress(x); }) }; oddsCache.set(c, oc); }
      oc.p.then(o => { oc.odds = o; if (mounted && markets.cycle === c) { markets.setOdds(o); } }).catch(e => console.error('[live] next odds failed', e));
    }).catch(e => console.error('[live] next bout failed', e));
  }
  /** the division table after this result (the next bout's career has it), for the post-fight 'table' segment */
  function tableInfo() { return tableAfter(cur, cur.next); }
  function breakdownInfo() { return { ...breakdownOf(cur, isFinale(cur.mu)), rounds: cur.rounds, stats: liveStats(cur.fight.duration) }; }
  function ctrlCum(fight) {
    const n = fight.frames.length, out = [new Float32Array(n), new Float32Array(n)], dt = 1 / (fight.hz || 20);
    let a = 0, b = 0;
    for (let k = 0; k < n; k++) { const f = fight.frames[k].f; if (f[0].pos === 'ground_top') a += dt; if (f[1].pos === 'ground_top') b += dt; out[0][k] = a; out[1][k] = b; }
    return out;
  }
  /** the best moment of round r, for the between-rounds replay (null if nothing happened) */
  function highlight(fight, r = 1) {
    let best = null, score = 0;
    const RS = roundSecs(fight), t0 = (r - 1) * RS, t1 = r * RS;
    for (const e of fight.events) {
      if (e.t < t0) continue;
      if (e.t >= t1) break;
      let s = 0;
      if (e.type === 'knockdown') s = 100; else if (e.type === 'rocked') s = 60;
      else if (e.type === 'strike' && e.outcome === 'landed') s = (e.dmg || 0) + (e.big ? 20 : 0);
      else if (e.type === 'takedown' && e.outcome === 'success') s = 18; else if (e.type === 'sub_attempt') s = 22;
      if (s > score) { score = s; best = e; }
    }
    if (!best || score < 8) return null;
    const at = best.impactT ?? best.t;
    const from = Math.max(t0, at - 1.8), to = Math.min(t1 - 0.5, at + 1.6);
    // slow motion at 0.5×, capped at 7 s of wall time so the walk back and the walk out stay visible
    const wall = Math.min(7, (to - from) / 0.5);
    return { from, to: from + wall * 0.5, wall, round: r };
  }
  const frameAt = (t) => { const f = cur.fight; return f.frames[Math.max(0, Math.min(f.frames.length - 1, Math.round(t * f.hz)))]; };
  const isDec = (r) => ['DEC', 'SPLIT', 'DRAW'].includes(r.method);

  /* ---------------- the loop ---------------- */
  function frame() {
    if (!mounted) return;
    raf = requestAnimationFrame(frame);
    const now = Date.now(), s = getState(now);
    if (s.cycle < 0) { // before the season-2 epoch (only reachable with a dev clock or an early deploy): count down
      try { p.viewer.show('preview', s.cycleT); } catch {}
      ov.showScorebug(false); ov.banner('SEASON 2 STARTS IN', fmtClock((fightStartMs(0, now) - now) / 1000 - 150), 'open');
      return;
    }
    if (!cur || cur.cycle !== s.cycle) {
      if (!loading || loading.c !== s.cycle) { const L = loading = { c: s.cycle, p: loadCycle(s.cycle).catch(e => { console.error('[live] loadCycle', e); setTimeout(() => { if (loading === L) loading = null; }, 5000); }) }; }
      if (!cur || cur.cycle !== s.cycle) { idle(s); return; }
    }
    const F = cur.fight, R = F.result, dur = F.duration, early = !isDec(R), N = cur.rounds;
    const cycleLen = s.cycleLen || api.CYCLE || 400, fightStart = s.fightStart ?? (phaseLen('preview') + phaseLen('walkout'));
    // programme time: seconds since the round-1 bell, breaks included (season 2: N rounds with 20 s breaks)
    const prog = s.phase === 'preview' || s.phase === 'walkout' || s.phase === 'finale_show' ? null : s.cycleT - fightStart;
    const RS = cur.rs, finishProg = early ? progOf(dur, BRK(), RS) : progOf(N * RS, BRK(), RS);
    const since = prog == null ? -1e9 : prog - finishProg;
    const finished = since >= 0;
    // announced: Vince has read the winner (after the scorecards / the stoppage call). Before that nothing shows who won
    const revealed = cur.revealed = finished && now >= cur.revealMs;
    const revealSince = (cur.revealMs - cur.bellMs) / 1000 - finishProg;
    const badge = boutBadge(cur.mu) || null;
    const rp = { from: Math.max(0, dur - 4.5), to: dur + 0.4 };
    let mode = 'preview', t = s.phaseT, extra = undefined, barsT = 0, clock = null, banner = null, replay = false, result = null, resultCompact = false;
    let bug = null, gfx = null, nextUp = null, scorebug = true, mkNext = false, showSegOn = false;

    /** a show segment (pre-fight or the next bout's backstage after a finish) */
    const showSeg = (segId, segT, frac, left, d, talkId = segId) => {
      showSegOn = true;
      const key = d.cycle + ':' + segId;
      if (cur.flags.segShown !== key) { cur.flags.segShown = key; cur.flags.segAt = performance.now(); }
      const isBack = /red|blue/.test(segId), corner = /blue/.test(segId) ? 1 : 0;
      const D = showData(d);
      let m = isBack ? 'backstage' : segId === 'cage' || segId === 'nb_cage' ? 'preview' : 'desk', tt = segT, ex;
      if (m === 'backstage') ex = { corner, fighter: corner ? d.blue : d.red, lastFight: D.last[corner], camp: D.brains[corner]?.camp || null, brain: D.brains[corner], speaker: talker(), coachPlan: D.coach?.[corner] || null };
      else if (m === 'desk') ex = { speaker: talker(), segment: segId, red: d.red, blue: d.blue };
      if (m !== 'preview' && !supports(m)) { m = 'preview'; ex = undefined; tt = s.cycleT; }
      if (m === 'preview') tt = s.cycleT;
      mode = m; t = tt; extra = ex;
      bug = BUG[segId] ? BUG[segId](d) : null;
      if (bug && boutBadge(d.mu) && !cur.finished && !/^f_/.test(segId)) bug.badge = boutBadge(d.mu); // pre-fight show only (post-fight bugs share the top with banners)
      const xi = segId === 'breakdown' ? breakdownInfo() : segId === 'wrap' ? wrapInfo() : segId === 'table' ? tableInfo() : null;
      gfx = pickGfx(segId.replace(/^nb_/, '').replace(/^f_(red|blue)$/, '$1'), segT, cur.flags.segAt, d, xi);
      if (talkId) segTalk(key, talkId, d, { elapsed: frac, endsIn: left * 1000, secsLeft: s.phase === 'preview' ? s.phaseLeft : 0, ...(xi || {}) });
    };

    if (s.phase === 'finale_show') {
      // the SEASON FINALE build-up (v4): desk open → both camps backstage → the division table → the stakes; then the usual preview
      scorebug = false;
      banner = ['SEASON FINALE · FIRST BELL IN', fmtHMS(fightStartMs(cur.cycle, now) - now), 'open'];
      const seg = finaleSeg(s.phaseT, s.phases?.[0]?.len || 200);
      showSeg(seg.id, seg.t, seg.frac, seg.left, cur, seg.talk);
      // (the countdown collapses to a chip under the bug while the show is on: see CONTRACT-V7 §B1 below)
      if (seg.id === 'f_stakes' && seg.left < 7) { gfx = null; nextUp = { red: cur.red, blue: cur.blue, label: FINALE + ' · FIRST BELL IN', time: fmtHMS(fightStartMs(cur.cycle, now) - now) }; }
    }
    else if (s.phase === 'season_wrap') {
      // the post-season wrap: the champion is crowned, the final table, then the countdown to the next season
      scorebug = false; result = null;
      wrapLoad();
      showSeg('wrap', s.phaseT, s.phaseT / (s.phaseT + s.phaseLeft), s.phaseLeft, cur, 'wrap');
      banner = [`SEASON ${(cur.mu.season ?? api.SEASON) + 1} STARTS IN`, fmtClock(s.phaseLeft), 'open'];
    }
    else if (s.phase === 'preview') {
      banner = ['PREDICTIONS LOCK IN', fmtClock(s.lockLeft), 'open'];
      scorebug = false;
      const seg = previewSeg(s.phaseT, phaseLen('preview'));
      showSeg(seg.id, seg.t, seg.frac, seg.left, cur);
      if (seg.id === 'story' && seg.left < 6) { gfx = null; nextUp = { red: cur.red, blue: cur.blue, label: (badge || '3 ROUNDS') + ' · WALKOUTS NEXT', time: fmtClock(s.phaseLeft) }; }
    }
    else if (s.phase === 'walkout') {
      // the walkout is authored on a 60 s clock (blue 0-24, red 24-48, instructions + face-off 48-60)
      mode = 'walkout'; t = s.phaseT * 60 / phaseLen('walkout'); extra = { title: isFinale(cur.mu), main: isMain(cur.mu), rounds: N }; scorebug = false;
      banner = s.bettingOpen ? ['PREDICTIONS LOCK IN', fmtClock(s.lockLeft), 'open'] : ['FIRST BELL IN', fmtClock(s.phaseLeft), 'walk'];
      const c = t < 24 ? 1 : t < 48 ? 0 : -1, wt = c === 1 ? t : t - 24, f = c === 1 ? cur.blue : cur.red;
      if (c < 0) bug = { text: 'FINAL INSTRUCTIONS', sub: 'REFEREE SAL ORTEGA · ' + (N === 5 ? 'FIVE' : 'THREE') + ' ROUNDS' };
      else bug = { text: 'WALKOUT · ' + (c ? 'BLUE' : 'RED') + ' CORNER', sub: (f.champion ? 'THE CHAMPION · ' : '') + f.name + (wt > 9.3 && wt < 16 ? ' · REF CHECK' : ''), corner: c };
      if (badge) bug.badge = badge;
      if (c >= 0 && wt > 4.8 && wt < 10.2) { try { gfx = buildGfx('walkline', { ...showData(cur) }, c); } catch (e) { gfx = null; } }
    }
    else if (!finished) {
      if (s.phase === 'round') {
        const r = s.round;
        mode = 'fight'; t = s.fightT; barsT = t;
        clock = [`R${r}/${N}`, fmtClock(RS - s.phaseT)];
        if (s.phaseT < 2.6) banner = ['ROUND ' + r, r === N ? (N === 5 ? 'FINAL ROUND · FOR THE BELT' : 'FINAL ROUND') : N === 5 && r === 4 ? 'THE CHAMPIONSHIP ROUNDS' : r === 1 && badge ? badge : `OF ${N}`, 'round'];
      } else if (s.phase === 'break') {
        // the bell: back to the corners (0-7 s), the stool, a short replay of the round's best moment (8-15 s),
        // then up and out to the marks for the next bell (the RENDER agent stages the walk in mode 'break')
        const r = s.round;
        barsT = r * RS; clock = ['BREAK', fmtClock(s.phaseLeft)];
        const hl = cur.hls[r], a = 8;
        if (hl && s.phaseT >= a && s.phaseT < a + hl.wall) { mode = 'replay'; t = hl.from + (s.phaseT - a) * 0.5; extra = { from: hl.from, to: hl.to }; replay = true; }
        else { mode = 'break'; t = s.phaseT; extra = { round: r, rounds: N }; }
        if (s.phaseT < 3.5) banner = ['END OF ROUND ' + r, r + 1 === N ? 'ONE ROUND LEFT' : N === 5 && r === 3 ? 'THE CHAMPIONSHIP ROUNDS ARE NEXT' : `${N - r} ROUNDS LEFT`, 'round'];
      }
    } else {
      // ---- after the finish: the post-fight show (deterministic plan, so late joiners land in the same place)
      barsT = dur; clock = revealed ? [R.round, '', true] : ['END', ''];
      result = { key: cur.cycle, result: R, red: cur.red, blue: cur.blue, rounds: N };
      const wrapLen = s.phases?.find(x => x.kind === 'season_wrap')?.len || 0;
      if (!cur.plan) cur.plan = postPlan(cycleLen - wrapLen - (fightStart + finishProg), early);
      const seg = cur.plan.find(x => since < x.to) || cur.plan[cur.plan.length - 1];
      const lt = since - seg.from, segLen = seg.to - seg.from;
      if (early) prepNext();
      mkNext = early && since >= 26;
      const nx = cur.next;
      const nextInfo = () => nx ? { red: nx.red, blue: nx.blue, label: (boutBadge(nx.mu) || 'NEXT FIGHT') + ' · FIRST BELL IN', time: fmtClock((fightStartMs(nx.cycle, now) - now) / 1000) } : null;
      switch (seg.id) {
        case 'live': viewerLoad(cur); mode = 'fight'; t = dur + since; if (since < 0.7) result = null; break;
        case 'finish': viewerLoad(cur); mode = 'replay'; t = rp.from + lt * ((rp.to - rp.from) / segLen); extra = { from: rp.from, to: rp.to }; replay = true; result = null; break;
        case 'hl': {
          viewerLoad(cur);
          const hl = seg.hl; mode = 'replay'; t = hl.from + lt * 0.5; extra = { from: hl.from, to: hl.to }; replay = true; result = null;
          const key = cur.cycle + ':hl:' + seg.from;
          if (shell.ready() && cur.flags.segKey !== key && !cur.showOn) { cur.flags.segKey = key; if (voice && !cur.flags.voiceOff) { cur.flags.voiceOff = 1; voice.hush(); } comm.previewSegment('hl', { hl, first: seg === cur.plan.find(x => x.id === 'hl'), elapsed: lt / segLen, endsIn: (segLen - lt) * 1000 }); }
          break;
        }
        case 'recap': {
          const from = Math.max(0, dur - segLen);
          viewerLoad(cur); mode = 'replay'; t = from + lt; extra = { from, to: dur + 0.4 }; replay = true; result = null; bug = BUG.recap();
          break;
        }
        case 'breakdown': viewerLoad(cur); showSeg('breakdown', lt, lt / segLen, segLen - lt, cur); result = null; scorebug = false; break;
        case 'table': showSeg('table', lt, lt / segLen, segLen - lt, cur); result = null; scorebug = false; break;
        case 'fotd': {
          const fd = cur.fotdD;
          if (!fd) { viewerLoad(cur); mode = 'result'; t = 20 + lt; resultCompact = true; scorebug = false; break; }
          // earlier tonight: 6 s at real speed into the finish, then the finish again at half speed
          viewerLoad(fd);
          const d2 = fd.fight.duration;
          mode = 'replay'; t = lt < 6 ? d2 - 11 + lt : d2 - 5 + (lt - 6) * 0.5; extra = { from: d2 - 11, to: d2 + 0.4 }; replay = true; result = null; scorebug = false;
          const f = seg.fotd, W = f.winner == null ? null : f.winner ? fd.blue : fd.red;
          bug = BUG.fotd({ name: W ? W.name : fd.red.name + ' VS ' + fd.blue.name, method: f.method, detail: f.detail, round: f.round });
          const key = cur.cycle + ':fotd';
          if (shell.ready() && cur.flags.segKey !== key && !cur.showOn) { cur.flags.segKey = key; if (voice && !cur.flags.voiceOff) { cur.flags.voiceOff = 1; voice.hush(); } comm.previewSegment('fotd', { fotd: f, winner: W?.name, loser: W ? (f.winner ? fd.red : fd.blue).name : null, elapsed: lt / segLen, endsIn: (segLen - lt) * 1000 }); }
          break;
        }
        case 'nb_red': case 'nb_blue': case 'nb_story': case 'nb_cage':
          if (nx) {
            viewerLoad(nx);
            if (seg.id !== 'nb_cage' && cur.flags.commNext !== nx.cycle && shell.ready() && !cur.showOn) { cur.flags.commNext = nx.cycle; comm.reset(commCtx(nx)); }
            showSeg(seg.id, lt, lt / segLen, segLen - lt, nx, seg.id === 'nb_cage' ? null : seg.id.slice(3));
            result = null; scorebug = false; banner = ['NEXT FIGHT · PREDICTIONS OPEN', fmtClock((fightStartMs(nx.cycle, now) - now) / 1000 - lockLead()), 'open'];
            if (seg.id === 'nb_cage') nextUp = nextInfo();
            break;
          }
          // next bout not ready yet: keep celebrating
        // falls through
        case 'celebrate': viewerLoad(cur); mode = 'result'; t = 20 + lt; resultCompact = true; scorebug = false; break;
        default: // 'result'
          viewerLoad(cur); mode = 'result';
          if (early) { t = lt; resultCompact = lt > 6; extra = { early: true, rounds: N }; }
          else {
            // decision: t runs from the final bell (stop, acknowledge, corners, then the hand raise);
            // Vince reads the cards at ~10 s and the result card comes up with him
            // (the hand raise, readAt + 4, waits for Vince's winner line)
            t = since; extra = { decision: true, rounds: N, readAt: Math.max(10, revealSince - 4) }; if (since < 10) result = null;
            if (since < 9) banner = ['THE FINAL BELL', `${N} ROUNDS · WE GO TO THE JUDGES`, 'round'];
          }
      }
    }
    if (finished && !revealed) result = null;
    if (finished && early && mkNext && cur.next && !banner && !replay) banner = ['NEXT FIGHT · PREDICTIONS OPEN', fmtClock((fightStartMs(cur.next.cycle, now) - now) / 1000 - lockLead()), 'open'];
    // CONTRACT-V7 §B1: in a show segment (desk / backstage / finale / wrap, the ones with a show bug and graphics) the
    // predictions countdown collapses to a compact chip under the bug, so it never covers a segment graphic
    if (showSegOn && bug && banner && banner[2] === 'open') { bug = { ...bug, chip: { main: banner[0], sub: banner[1], kind: banner[2] } }; banner = null; }
    try { p.viewer.show(mode, t, extra); } catch (e) { if (!cur.flags.showErr) { cur.flags.showErr = 1; console.error('[live] viewer.show failed', e); } }

    // ---- events (fight clock) ----
    const evClock = s.phase === 'round' ? s.fightT : s.phase === 'break' ? s.round * RS : s.phase === 'post' || s.phase === 'season_wrap' ? 1e9 : -1;
    if (!cur.jumped) { cur.jumped = true; jumpTo(evClock, s, since); }
    else dispatch(evClock, s);
    if (s.phase === 'round' && cur.deferred.length) { cur.deferred.forEach(fire); cur.deferred = []; }

    // ---- phase transitions ----
    const phKey = s.phase + (s.round || '');
    if (prevPhase !== phKey) { onPhase(s, prevPhase, since); prevPhase = phKey; }
    if (finished && !cur.finished) { cur.finished = true; cur.finishedAt = Date.now(); onFinish(s, since); }
    // decision: Vince reads the judges' cards ~10 s after the final bell (late joiners past ~22 s just see the card)
    if (finished && !early && !scripted() && !cur.flags.decRead && since >= 10) { cur.flags.decRead = 1; if (since < 22 && shell.ready()) comm.decision(R, ''); }
    if (shell.ready()) {
      if (scripted()) { voice.tick(); comm.tick(null); }
      else if (mode === 'fight' && !finished) comm.tick(s.fightT); else comm.tick(null);
    }

    // ---- overlay (throttled to ~20 Hz for DOM work) ----
    if (now - lastUi > 50) {
      lastUi = now;
      ov.showScorebug(!!clock && scorebug);
      if (clock) { ov.setClock(clock[0], clock[1], clock[2], N); ov.setBars(frameAt(Math.min(barsT, dur))); }
      if (!banner && careerSync.state === 'syncing') banner = ['SYNCING FIGHT HISTORY', '', 'walk'];
      ov.banner(banner?.[0], banner?.[1], banner?.[2]);
      ov.replay(replay);
      ov.result(result, resultCompact);
      ov.live(true, replay ? 'REPLAY' : 'LIVE');
      ov.soundHint(!shell.audioUnlocked() && !sfx.isMuted());
      ov.bug(bug);
      ov.gfx(gfx);
      ov.nextUp(nextUp);
      // markets: this bout, or (once this one is over) the next bout, open early
      if (mkNext && cur.next) {
        const nc = cur.next.cycle;
        if (markets.cycle !== nc) { markets.reset(nc, cur.next.red, cur.next.blue); const o = oddsCache.get(nc)?.odds; if (o) markets.setOdds(o); }
        const lockLeft = s.cycleT >= (s.lockAt ?? 0) && s.lockLeft != null ? s.lockLeft : cycleLen - s.cycleT + (s.lockAt ?? phaseLen('preview'));
        markets.setState({ open: !!oddsCache.get(nc)?.odds, lockLeft, label: 'Predictions locked', settledMap: null });
        markets.label?.(`Next bout #${nc}: ${cur.next.red.name} vs ${cur.next.blue.name}`);
      } else {
        const lockLeft = s.lockLeft ?? (s.phase === 'preview' ? s.phaseLeft : cycleLen - s.cycleT);
        markets.setState({ open: s.bettingOpen && !!cur.odds && lockLeft > 1, lockLeft, label: revealed ? 'Fight over' : finished ? 'Awaiting the result' : 'Predictions locked', settledMap: revealed ? cur.settledMap : null });
        markets.label?.(null);
      }
    }
    if (now - lastSlow > 1000) {
      lastSlow = now;
      markets.tick(markets.cycle === cur.cycle + 1 ? s.cycleT - cycleLen : s.cycleT);
      renderStats(evClock === 1e9 ? dur : Math.max(0, Math.min(evClock, dur)), s);
      renderHeadPhase(s, finished);
      tickFinale();
      if (revealed && s.cycle === cur.cycle) showScore();
      if (s.phase === 'preview' && !cur.flags.scout) { cur.flags.scout = 1; scout(); }
    }
  }
  function scout() {
    const D = showData(cur), mem = [];
    [0, 1].forEach(i => {
      const b = D.brains[i], opp = i ? cur.red : cur.blue, d = b?.dossiers?.[opp.id];
      if (d?.notes?.length) mem.push([i, `Dossier on ${opp.name}: ${d.meetings} meeting${d.meetings === 1 ? '' : 's'} (${d.w ?? 0}-${d.l ?? 0}). "${d.notes[0]}"`]);
      if (b?.camp) mem.push([i, `Camp focus since my last fight: ${campLabel(b.camp.focus).toLowerCase()}. ${b.camp.text || ''}`]);
    });
    feed.scouting(cur.red, cur.blue, mem, D.coach);
  }
  function idle(s) {
    try { p.viewer.show('preview', s.cycleT); } catch {}
    ov.showScorebug(false); ov.banner(careerSync.state === 'syncing' ? 'SYNCING FIGHT HISTORY' : 'LOADING FIGHT', '', 'walk');
  }
  function jumpTo(clock, s, since) {
    const ev = cur.fight.events;
    let i = 0; while (i < ev.length && ev[i].t <= clock) i++;
    cur.evIdx = i;
    // backfill the agent feed instantly with what has already been thought
    if (s.phase === 'preview' || s.phase === 'walkout') { scout(); cur.flags.scout = 1; }
    const past = ev.slice(0, i).filter(e => e.type === 'thought' || e.type === 'tactic' || e.type === 'corner').slice(-14);
    past.forEach(e => feed.add(e, false));
    if (s.phase === 'break') for (const e of ev.slice(0, i)) if (e.type === 'round_start' && e.t >= s.round * cur.rs - 1e-6) cur.deferred.push(e);
  }
  function dispatch(clock, s) {
    const ev = cur.fight.events;
    while (cur.evIdx < ev.length && ev[cur.evIdx].t <= clock) {
      const e = ev[cur.evIdx++];
      if (s.phase === 'break' && e.type === 'round_start') { cur.deferred.push(e); continue; }
      fire(e);
    }
  }
  function fire(e) {
    if (e.type === 'thought' || e.type === 'tactic' || e.type === 'corner') feed.add(e, true);
    if (!shell.ready()) return;
    if (!scripted()) comm.event(e); // the script owns the fight commentary
    switch (e.type) {
      case 'round_start': sfx.bell(3); sfx.excite(0.6); break;
      case 'round_end': sfx.bell(3); sfx.cheer(0.6); break;
      case 'knockdown': sfx.thudFloor(); sfx.roar(1); break;
      case 'rocked': sfx.cheer(0.9); break;
      case 'takedown': if (e.outcome === 'success') { setTimeout(() => sfx.thudFloor(), (e.dur || 1) * 600); sfx.cheer(0.4); } break;
      case 'sub_attempt': sfx.excite(0.75); sfx.ooh(0.5); break;
      case 'stoppage': sfx.roar(1.1); setTimeout(() => sfx.bell(3), 700); break;
      case 'strike':
        if (e.outcome !== 'landed' && ['head_kick', 'spinning_back_kick', 'spinning_backfist', 'flying_knee', 'overhand', 'superman_punch'].includes(e.tech)) setTimeout(() => sfx.ooh(0.8), 250);
        else if (e.big && e.outcome === 'landed') setTimeout(() => sfx.cheer(0.7), 200);
        break;
    }
  }
  function onPhase(s, prev, since) {
    const first = prev == null;
    if (!shell.ready()) return;
    // (the show script, when loaded, talks through all of it: commentary.js stays quiet, so it must not cancel the voice)
    if (s.phase === 'preview') { sfx.stopMusic(); if (!cur.showOn) { voice?.stop(); if (!first) comm.reset(commCtx(cur)); } cur.flags.segKey = null; }
    if (s.phase === 'walkout') { sfx.startMusic(1); sfx.excite(0.5); if (!cur.showOn) comm.walkout(phaseLen('walkout'), first ? s.phaseT : 0, isFinale(cur.mu), cur.rounds, { main: isMain(cur.mu), div: divOf(cur) }); }
    if (s.phase === 'round' && s.round === 1) { sfx.stopMusic(2); if (scripted() && !cur.showOn) comm.stop(); ov.lowerThird(null); } // first bell: the fight script takes the mic
    // every break: the desk on the round + both corners' advice (built by the agents from the round that just ended)
    if (s.phase === 'break' && since < 0 && !scripted() && (!first || s.phaseT < 8)) {
      const r = s.round;
      const st = liveStats(r * cur.rs);
      comm.breakTalk(cur.fight.events.filter(e => e.type === 'corner' && Math.abs(e.t - r * cur.rs) < 0.5), st, { round: r, rounds: cur.rounds });
    }
  }
  function onFinish(s, since) {
    settle();
    if (!shell.ready()) return;
    const R = cur.fight.result;
    if (!scripted() && !isDec(R) && since < 25) setTimeout(() => { if (mounted && cur.fight.result === R) comm.decision(R, fmtClock(R.time)); }, Math.max(0, 1800 - since * 1000));
  }
  function settle() {
    if (!cur.walletSettled && (cur.odds || cur.flags.oddsFailed || Date.now() - cur.finishedAt > 8000)) { cur.walletSettled = true; shell.settleCycle(cur.cycle, cur.fight, cur.odds?.markets); markets.refreshPositions(); renderFair(); }
    if (cur.settledMap || !cur.odds) { if (!cur.walletSettled) setTimeout(() => cur && cur.finished && settle(), 1000); return; } // markets resolve once the odds exist
    const map = {};
    for (const m of cur.odds.markets) { try { map[m.id] = api.settle(m, cur.fight); } catch (e) { console.warn('[live] settle', m.id, e); } }
    cur.settledMap = map;
  }
  /* ---------------- stats ---------------- */
  function liveStats(ft) {
    const s = [0, 1].map(() => ({ sigAtt: 0, sigLanded: 0, head: 0, body: 0, legs: 0, td: 0, tdAtt: 0, kd: 0, subAtt: 0, ctrl: 0, sigLandedAll: 0 }));
    for (const e of cur.fight.events) {
      if (e.t > ft) break;
      const a = e.actor ?? 0;
      if (e.type === 'strike') {
        const sig = ACTIONS[e.tech]?.sig !== false;
        if (sig) s[a].sigAtt++;
        if (e.outcome === 'landed' && (e.impactT ?? e.t) <= ft + 0.001) { if (sig) s[a].sigLanded++; s[a][e.target === 'legs' ? 'legs' : e.target === 'body' ? 'body' : 'head']++; }
      } else if (e.type === 'takedown') { s[a].tdAtt++; if (e.outcome === 'success') s[a].td++; }
      else if (e.type === 'knockdown') s[e.by ?? 1 - a].kd++;
      else if (e.type === 'sub_attempt') s[a].subAtt++;
    }
    const k = Math.max(0, Math.min(cur.ctrl[0].length - 1, Math.round(ft * cur.fight.hz)));
    s[0].ctrl = cur.ctrl[0][k]; s[1].ctrl = cur.ctrl[1][k];
    return s;
  }
  function renderStats(ft, s) {
    const st = liveStats(ft);
    const rows = [
      ['Sig. strikes', st[0].sigLanded, st[1].sigLanded, `${st[0].sigLanded}/${st[0].sigAtt}`, `${st[1].sigLanded}/${st[1].sigAtt}`],
      ['Accuracy', st[0].sigAtt ? st[0].sigLanded / st[0].sigAtt : 0, st[1].sigAtt ? st[1].sigLanded / st[1].sigAtt : 0, st[0].sigAtt ? Math.round(100 * st[0].sigLanded / st[0].sigAtt) + '%' : '—', st[1].sigAtt ? Math.round(100 * st[1].sigLanded / st[1].sigAtt) + '%' : '—'],
      ['Head', st[0].head, st[1].head], ['Body', st[0].body, st[1].body], ['Legs', st[0].legs, st[1].legs],
      ['Takedowns', st[0].td, st[1].td, `${st[0].td}/${st[0].tdAtt}`, `${st[1].td}/${st[1].tdAtt}`],
      ['Knockdowns', st[0].kd, st[1].kd], ['Sub attempts', st[0].subAtt, st[1].subAtt],
      ['Control', st[0].ctrl, st[1].ctrl, fmtClock(st[0].ctrl), fmtClock(st[1].ctrl)],
    ];
    const stSub = q('.st-sub'), sv = s.phase === 'preview' || s.phase === 'walkout' ? 'Starts at the bell' : cur.revealed ? 'Final' : cur.finished ? 'Fight over' : 'Live';
    if (stSub.textContent !== sv) stSub.textContent = sv;
    const body = q('.st-body');
    const key = cur.cycle + ":" + cur.red.name + ":" + cur.blue.name + JSON.stringify(rows);
    if (body._k === key) return; body._k = key;
    body.innerHTML = `<div class="st-names"><span class="c0">${esc(cur.red.name)}</span><span class="c1">${esc(cur.blue.name)}</span></div>` + rows.map(([l, a, b, la, lb]) => {
      const tot = a + b || 1;
      return `<div class="st-row"><span class="st-a num">${la ?? a}</span><span class="st-l">${l}</span><span class="st-b num">${lb ?? b}</span>
        <div class="st-bar"><i class="c0" style="width:${(a / tot) * 50}%"></i><i class="c1" style="width:${(b / tot) * 50}%"></i></div></div>`;
    }).join('');
  }

  /* ---------------- side / lower sections ---------------- */
  function renderHead() {
    q('.eh-bout').textContent = boutLabel(cur.mu, cur.cycle);
    q('.eh-title').textContent = isFinale(cur.mu) ? 'Season Finale' : 'AI Fight Night';
    q('.eh-tf').innerHTML = boutBadge(cur.mu) ? `<span class="chip title main-ev ${isFinale(cur.mu) ? 'fin' : ''}">${ICON.belt || ''}${boutBadge(cur.mu)}</span>` : '<span class="chip">3 rounds</span>';
    q('.eh-m').innerHTML = `<span class="c0">${esc(cur.red.name)}</span><i>vs</i><span class="c1">${esc(cur.blue.name)}</span>`;
  }
  function renderHeadPhase(s, finished) {
    const lbl = { finale_show: `Season Finale build-up · first bell in ${fmtHMS(fightStartMs(cur.cycle) - Date.now())}`, season_wrap: `Season ${cur.mu.season ?? ''} wrap · the champion is crowned`, preview: `Predictions open · lock in ${fmtClock(s.lockLeft ?? s.phaseLeft)}`, walkout: s.bettingOpen ? `Walkouts · predictions lock in ${fmtClock(s.lockLeft)}` : 'Walkouts · predictions locked', round: `Round ${s.round} of ${cur.rounds}`, break: `Between rounds ${s.round} and ${s.round + 1}`, post: 'Result' }[s.phase] || '';
    const v = finished && s.phase !== 'season_wrap' ? (cur.revealed ? 'Final · next fight ' : isDec(cur.fight.result) ? 'To the judges · next fight ' : 'Stoppage · next fight ') + fmtTime(fightStartMs(cur.cycle + 1)) : lbl;
    const el = q('.eh-phase'); if (el.textContent !== v) el.textContent = v;
  }
  function renderTape() {
    const { red: r, blue: b } = cur;
    const w = cur.odds?.markets?.find(m => m.id === 'winner');
    q('.tape-sub').textContent = `${isFinale(cur.mu) ? 'For the belt' : isMain(cur.mu) ? 'Main event' : 'Open weight'} · ${cur.rounds} × ${cur.rs} s`;
    const row = (l, a, bb) => `<div class="tp-row"><span class="tp-a">${a}</span><span class="tp-l">${l}</span><span class="tp-b">${bb}</span></div>`;
    const attrs = [['power', 'Power'], ['speed', 'Speed'], ['stamina', 'Cardio'], ['chin', 'Chin'], ['striking', 'Striking'], ['kicking', 'Kicking'], ['wrestling', 'Wrestling'], ['grappling', 'Grappling'], ['footwork', 'Footwork'], ['fightIQ', 'Fight IQ']];
    const box = q('.tape-b'); box.innerHTML = '';
    const side = (f, i) => {
      const d = h('a.tp-side.c' + i, { href: '#/fighter/' + f.id });
      d.append(portraitEl(f, 'tp-por', i));
      d.append(h('div.tp-name.disp', f.name), h('div.tp-nick', `“${f.nickname}”`), w ? h('div.tp-odds.num', fmtPct(w.outcomes[i].p) + ' to win') : '');
      return d;
    };
    const mid = h('div.tp-mid');
    const dv = divOf(cur).rows, rk = (f, x) => (x ? (x.champion ? 'Champ · #' + x.rank : '#' + x.rank) : f.champion ? 'Champion' : '#' + f.rank);
    mid.innerHTML = row('Today', dv[0] ? wld(dv[0]) + ' · ' + dv[0].pts + ' pts' : recordStr(r), dv[1] ? wld(dv[1]) + ' · ' + dv[1].pts + ' pts' : recordStr(b)) + row('Division', rk(r, dv[0]), rk(b, dv[1])) +
      row('Style', STYLE_LABEL[r.style], STYLE_LABEL[b.style]) + row('Stance', cap(r.stance), cap(b.stance)) + row('Height', heightFor(r).label, heightFor(b).label) +
      row('Reach', reachFor(r).label, reachFor(b).label) + row('KO / SUB', `${r.record.ko} / ${r.record.sub}`, `${b.record.ko} / ${b.record.sub}`) +
      `<div class="tp-attrs">` + attrs.map(([k, l]) => {
        const a = Math.round(r.attrs[k]), bb = Math.round(b.attrs[k]);
        return `<div class="ta"><span class="num ${a > bb ? 'hi' : ''}">${a}</span><div class="ta-bars"><i class="c0" style="width:${a}%"></i></div><span class="ta-l">${l}</span><div class="ta-bars r"><i class="c1" style="width:${bb}%"></i></div><span class="num ${bb > a ? 'hi' : ''}">${bb}</span></div>`;
      }).join('') + `</div>`;
    box.append(side(r, 0), mid, side(b, 1));
  }
  function renderFair() {
    const done = cur.finished;
    q('.fair-b').innerHTML = `
      <div class="fr-l">Seed hash <small>(committed before the fight)</small></div><code class="fr-c">${esc(cur.hash)}</code>
      <div class="fr-l">Seed <small>(public: sha256("ai-sports:v4:" + ${cur.cycle}))</small></div>
      <code class="fr-c">${esc(cur.seed)}</code>
      <div class="fr-l"><small>Today the seed is public, so this proves the fight is consistent and re-playable, not that it was unpredictable. Secret seeds come before any real money.</small></div>
      <a class="btn btn-ghost btn-sm" href="#/verify?cycle=${cur.cycle}">${ICON.shield} Verify bout #${cur.cycle}</a>`;
  }
  function renderCard() {
    const mu = cur.mu, slot = mu.slot ?? 0, start = cur.cycle - slot, n = isFinale(mu) ? 1 : (api.schedule?.CARD || 12);
    const list = upcomingFor(start, n, cur.car);
    const hist = new Map((cur.car?.history || []).map(x => normSummary(x)).filter(Boolean).map(x => [x.cycle, x]));
    const el = q('.fc-list'); el.innerHTML = '';
    const sub = root.querySelector('.fc .card-h .sub');
    if (sub) sub.textContent = mu.cardInDay != null ? (isFinale(mu) ? `Season ${mu.season} · the last bout of the day` : `Season ${mu.season} · card ${mu.cardInDay + 1} of ${api.schedule?.CARDS_PER_DAY || 14}`) : '3 rounds · main events 5';
    list.forEach((m, k) => {
      const c = m.cycle ?? start + k;
      const r = api.getFighter(m.red), b = api.getFighter(m.blue); if (!r || !b) return;
      const now = c === cur.cycle, past = c < cur.cycle, res = past ? hist.get(c) : null;
      const wn = res ? res.winner : null;
      const row = h('div.fc-row' + (now ? '.now' : '') + (past ? '.past' : '') + (isMain(m) ? '.main' : ''),
        h('span.fc-t.num', now ? h('span.chip.live', 'NOW') : past ? (res ? h('span.fc-res', `${res.method === 'SUB' ? 'SUB' : res.method} R${res.round}`) : 'DONE') : fmtTime(fightStartMs(c))),
        h('span.fc-f.c0', { style: wn === 1 ? { opacity: .5 } : null }, h('i', { style: { background: teamColor(r) } }), wn === 0 ? h('b', r.name) : r.name),
        h('span.fc-vs', 'vs'),
        h('span.fc-f.c1', { style: wn === 0 ? { opacity: .5 } : null }, h('i', { style: { background: teamColor(b) } }), wn === 1 ? h('b', b.name) : b.name),
        isMain(m) ? h('span.chip.title.main-ev' + (isFinale(m) ? '.fin' : ''), boutBadge(m)) : h('span.chip.rds', '3 RDS'));
      el.append(row);
    });
    // the SEASON FINALE: champion vs the #1 contender (projected from today's table), with the countdown
    if (!isFinale(mu)) {
      const t = divOf(cur).table, ch = t.find(x => x.champion), co = t.find(x => x.contender && !x.champion);
      const A = ch && api.getFighter(ch.id), B = co && api.getFighter(co.id);
      el.append(h('div.fc-fin', { html: `<span class="ff-k">SEASON FINALE · TITLE FIGHT · 5 RDS</span><span class="ff-t num">—</span><span class="ff-m">${A && B ? `<b>${esc(A.name)}</b> <span class="gold">C</span> vs <b>${esc(B.name)}</b><small class="dim">if the day ended now</small>` : 'Champion vs the #1 contender'}</span>` }));
      tickFinale();
    }
  }
  function tickFinale() {
    const el = root.querySelector('.fc-fin .ff-t'); if (!el) return;
    const I = seasonInfo(cur.car);
    const v = I.finaleInMs == null ? '—' : I.finaleInMs > 0 ? fmtHMS(I.finaleInMs) : 'LIVE';
    if (el.textContent !== v) el.textContent = v;
  }
  /* the scorecard after the decision (and after any finish): Vince's read-out, round by round, + the on-chain block */
  function renderScore() {
    const box = root.querySelector('.livesc'); if (box) box.remove();
    cur.flags.scoreShown = false;
  }
  function showScore() {
    if (cur.flags.scoreShown) return; cur.flags.scoreShown = true;
    const card = h('div.card.livesc', h('div.card-h', { html: `<span class="h-ico">${ICON.chart}</span><h2>Official scorecard</h2><span class="sub">${esc(boutLabel(cur.mu, cur.cycle))}</span>` }));
    try { card.append(scorecardEl({ cycle: cur.cycle, season: cur.mu.season, red: cur.red, blue: cur.blue, rounds: cur.rounds, result: cur.fight.result, stats: cur.fight.stats, fight: cur.fight, mu: cur.mu })); } catch (e) { console.warn('[live] scorecard', e); return; }
    root.querySelector('.under')?.after(card);
  }
  async function renderRecent() {
    const el = q('.rr-list'); const c0 = cur.cycle;
    el.innerHTML = '<div class="empty">Loading…</div>';
    const hist = cur.car?.history;
    if (Array.isArray(hist) && hist.length) {
      const rows = hist.map(x => normSummary(x)).filter(x => x && x.cycle < c0).slice(0, 6);
      el.innerHTML = rows.map(x => resultRowS(x)).join('') || '<div class="empty">No results yet.</div>';
      return;
    }
    const rows = [];
    for (let c = c0 - 1; c >= c0 - 6 && c >= 0; c--) { try { rows.push(await getFight(c)); } catch {} }
    if (!mounted || cur.cycle !== c0) return;
    el.innerHTML = rows.map(d => resultRow(d)).join('') || '<div class="empty">No results yet.</div>';
  }

  shell.onAudioUnlock(() => { sfx.startCrowd(); comm.setMuted(sfx.isMuted()); prevPhase = null; if (cur) cur.flags.segKey = null; });
  if (shell.ready()) sfx.startCrowd();
  raf = requestAnimationFrame(frame);
  return () => {
    mounted = false; cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFs);
    comm.stop(); voice?.stop(); shell.voiceClock = null; sfx.stopMusic(0.5); sfx.stopCrowd(); ov.clearCaption(); ov.lowerThird(null); ov.gfx(null); ov.bug(null); ov.sync(null); offSync();
    P.onImpact = null;
    offHero?.();
    p.el.remove();
  };
}

/** a result row from a career summary (normSummary shape) */
export function resultRowS(x) {
  const red = api.getFighter(x.red), blue = api.getFighter(x.blue);
  if (!red || !blue) return '';
  return resultRow({ fight: { result: { winner: x.winner, method: x.method, round: x.round, time: x.time, detail: x.detail } }, red, blue, mu: { title: x.title } });
}
export function resultRow(d) {
  const R = d.fight.result, w = R.winner, W = w == null ? null : (w ? d.blue : d.red), L = w == null ? null : (w ? d.red : d.blue);
  const how = ['DEC', 'SPLIT', 'DRAW'].includes(R.method) ? (R.detail || METHOD_LABEL[R.method]) : `${R.method} · ${R.detail || ''}`;
  return `<div class="rr">
    <span class="rr-w"><i style="background:${W ? teamColor(W) : '#777'}"></i><b>${esc(W ? W.name : 'DRAW')}</b>${L ? `<small>def. ${esc(L.name)}</small>` : `<small>${esc(d.red.name)} vs ${esc(d.blue.name)}</small>`}</span>
    <span class="rr-m">${esc(how)}<small>R${R.round} · ${fmtClock(R.time)}${d.mu.title ? ' · <b class="gold">TITLE</b>' : ''}</small></span></div>`;
}
