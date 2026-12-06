// AI SPORTS — app shell: module loading (real or mock), intro, hash router, wallet pill, global settlement.
import { loadApi, api, getState, getFight, walletHistory, walletBalance, betLabel, DEV, careerAt } from './ui/api.js';
import { runIntro, introSeen } from './ui/intro.js';
import { h, fmtInt, toast, $ } from './ui/util.js';
import * as sfx from './audio/sfx.js';
import { createCommentary } from './audio/commentary.js';
import { createVoice } from './audio/voice.js';
import { shownBalance, isRevealed, revealMsOf } from './ui/reveal.js';
import { createBetCard } from './ui/betcard.js';
import { mountTicker } from './ui/ticker.js';
import { enhance, cardLight } from './ui/fx.js';

const SPORTS = [
  { id: 'mma', name: 'MMA', live: true }, { id: 'robo', name: 'Robo Arena', live: true, href: '#/robo' }, { id: 'tennis', name: 'Tennis', live: true, href: '#/tennis', hours: true }, { id: 'boxing', name: 'Boxing' }, { id: 'darts', name: 'Darts' },
  { id: 'robot-sumo', name: 'Robot Sumo' }, { id: 'snooker', name: 'Snooker' }, { id: 'fencing', name: 'Fencing' }, { id: 'table-tennis', name: 'Table Tennis' },
];

let ready = false, unlocked = false, unlockCbs = [], output = {};
let roboReady = false; // the Robo Arena glue (js/ui/robo/glue.js) loaded: robo bets settle + show on the bet card / My bets
let tennisReady = false; // the tennis glue (js/ui/tennis/glue.js) loaded: tennis bets settle + show on the bet card / My bets
const shell = {
  ready: () => ready,
  audioUnlocked: () => unlocked,
  unlockAudio() {
    sfx.unlock();
    try { shell.voice?.unlock(); } catch (e) { console.warn('[voice] unlock', e); }
    if (!unlocked) { unlocked = true; unlockCbs.forEach(f => { try { f(); } catch (e) { console.warn(e); } }); }
  },
  onAudioUnlock(f) { unlockCbs = [f]; },
  setCommentaryOutput(o) { output = o; },
  commentary: null,
  voice: null,       // the scripted commentary (js/audio/voice.js): the fight script + the show script (pre-fight show to post-fight)
  voiceClock: null,  // set by the live page: () => seconds since the round-1 bell, or null (voice idle)
  refreshBalance(bump) {
    const el = $('#walletBal'); if (!el) return;
    // payouts of a bout are held back until Vince announces its result (js/ui/reveal.js)
    let wb; try { wb = shownBalance(); } catch { wb = walletBalance(); } const v = Math.abs(wb - Math.round(wb)) < 0.005 ? fmtInt(wb) : wb.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); if (el.textContent !== v) { el.textContent = v; }
    if (bump) { const p = $('#walletPill'); p.classList.remove('bump'); void p.offsetWidth; p.classList.add('bump'); }
  },
  /** settle the wallet for a finished fight and tell the user how they did */
  settleCycle(cycle, fight, markets) {
    const before = walletHistory().filter(b => b.cycle === cycle && b.status === 'open');
    try { api.settleAll(cycle, fight, markets); } catch (e) { console.warn('[wallet] settleAll failed', e); return; }
    if (!before.length) return;
    const after = walletHistory().filter(b => b.cycle === cycle);
    let won = 0, staked = 0, nWon = 0;
    for (const b of after) if (before.some(x => (x.id ?? x.at) === (b.id ?? b.at) && x.marketId === b.marketId && x.outcomeId === b.outcomeId)) { staked += b.pts; won += b.payout || 0; if (b.status === 'won') nWon++; }
    // the wallet has settled, but the user hears it from Vince first: the toast, the balance bump and the bet card wait
    // for the announcement (js/ui/reveal.js)
    const tell = () => {
      shell.refreshBalance(true); shell.betCard?.refresh(true);
      if (won > staked) { toast(`You won ${fmtInt(won - staked)} PTS`, `${nWon} of ${before.length} predictions hit on bout #${cycle}.`, 'ok', 6000); sfx.cashRegister(); }
      else if (won > 0) toast('Predictions settled', `${fmtInt(won)} PTS back from ${fmtInt(staked)} staked on bout #${cycle}.`, 'info', 5000);
      else toast('Predictions settled', `No luck on bout #${cycle}. ${fmtInt(staked)} PTS lost.`, 'bad', 5000);
    };
    const wait = () => {
      if (isRevealed(cycle)) { tell(); return; }
      const ms = revealMsOf(cycle);
      setTimeout(wait, ms == null ? 1000 : Math.min(60000, Math.max(50, ms - Date.now() + 20)));
    };
    wait();
  },
};

/* ---------------- nav ---------------- */
function buildNav() {
  const nav = $('#sportNav'); nav.innerHTML = '';
  for (const s of SPORTS) {
    nav.append(h('a.sport-tab', { href: s.href || (s.live ? '#/' : '#/sport/' + s.id), 'data-s': s.id },
      s.live ? h('span.live-dot') : null, s.name, s.live ? null : h('span.soon', s.badge || 'SOON')));
  }
  tennisTab();
}
/* the Tennis tab: a live dot during the session (12:00-18:00 UTC), a small "12:00 UTC" badge when the courts are closed */
let tennisClock = null;
function tennisTab() {
  const a = document.querySelector('.sport-tab[data-s="tennis"]'); if (!a) return;
  const paint = () => {
    let open = false;
    try { open = !!tennisClock?.tstate().open; } catch (e) { open = false; }
    const dot = a.querySelector('.live-dot'); if (dot) dot.hidden = !open;
    let b = a.querySelector('.soon');
    if (open) { if (b) b.remove(); a.title = 'Tennis: live now on Centre Court'; }
    else { if (!b) { b = h('span.soon.tn-hours', '12:00 UTC'); a.append(b); } a.title = 'Tennis: courts open 12:00-18:00 UTC daily'; }
  };
  paint();
  import('./ui/tennis/clock.js').then(m => { tennisClock = m; paint(); setInterval(paint, 10000); }).catch(e => console.warn('[tennis] clock', e));
}
function markNav(route, arg) {
  document.querySelectorAll('.sport-tab').forEach(a => a.classList.toggle('on', route === 'sport' ? a.dataset.s === arg : route === 'robo' ? a.dataset.s === 'robo' : route === 'tennis' ? a.dataset.s === 'tennis' : a.dataset.s === 'mma'));
  const alias = { fighter: 'fighters', rankings: 'division', standings: 'division', seasons: 'division', leaderboard: 'predictors' };
  document.querySelectorAll('#subNav a').forEach(a => a.classList.toggle('on', a.dataset.r === route || a.dataset.r === alias[route]));
  $('#subNav').style.display = route === 'sport' || route === 'robo' || route === 'tennis' ? 'none' : '';
  // Robo Arena has its own sub-nav (#subNavRobo); MMA's is unchanged
  const rn = $('#subNavRobo');
  if (rn) { rn.hidden = route !== 'robo'; rn.querySelectorAll('a').forEach(a => a.classList.toggle('on', route === 'robo' && a.dataset.r === (arg === 'robot' ? 'robots' : arg || 'live'))); }
  // Tennis has its own sub-nav too (#subNavTennis)
  const tn = $('#subNavTennis');
  if (tn) { tn.hidden = route !== 'tennis'; tn.querySelectorAll('a').forEach(a => a.classList.toggle('on', route === 'tennis' && a.dataset.r === (arg === 'player' ? 'players' : arg === 'replay' ? 'results' : arg || 'live'))); }
}

/* ---------------- router ---------------- */
let unmount = null, routeToken = 0;
async function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const name = parts[0] || 'live', arg = parts[1];
  const params = new URLSearchParams(qs || '');
  const tok = ++routeToken;
  if (unmount) { try { unmount(); } catch (e) { console.warn(e); } unmount = null; }
  const app = $('#app');
  markNav(name, arg);
  if (name !== 'live') window.scrollTo({ top: 0 });
  let u = null;
  try {
    if (name === 'live') { const m = await import('./ui/live.js'); if (tok !== routeToken) return; u = await m.mountLive(app, shell); }
    else if (name === 'robo') { const m = await import('./ui/robo/index.js'); if (tok !== routeToken) return; u = await m.mountRobo(app, { arg, params, shell, parts }); }
    else if (name === 'tennis') { const m = await import('./ui/tennis/index.js'); if (tok !== routeToken) return; u = await m.mountTennis(app, { arg, params, shell, parts }); }
    else if (name === 'bets' && tennisReady) { const m = await import('./ui/tennis/bets.js'); if (tok !== routeToken) return; u = await m.pageBetsAll(app, { shell }); }
    else if (name === 'bets' && roboReady) { const m = await import('./ui/robo/bets.js'); if (tok !== routeToken) return; u = await m.pageBetsAll(app, { shell }); }
    else {
      const pages = await import('./ui/pages.js'); if (tok !== routeToken) return;
      const fn = { fighters: pages.pageFighters, fighter: pages.pageFighter, division: pages.pageDivision, rankings: pages.pageDivision, standings: pages.pageDivision, seasons: pages.pageSeasons, results: pages.pageResults, predictors: pages.pagePredictors, leaderboard: pages.pagePredictors, bets: pages.pageBets, verify: pages.pageVerify, sport: pages.pageSport }[name] || pages.pageNotFound;
      u = await fn(app, { arg, params, shell });
    }
  } catch (e) {
    console.error('[router]', e);
    app.innerHTML = `<div class="card empty">Something went wrong loading this page. <br><small class="dim">${String(e?.message || e)}</small></div>`;
  }
  if (tok !== routeToken) { if (typeof u === 'function') u(); return; }
  unmount = typeof u === 'function' ? u : null;
  // v2: the page's headline numbers count up (now, and once more after async content lands)
  if (name !== 'live') { enhance(app); setTimeout(() => { if (tok === routeToken) enhance(app); }, 700); }
  const TITLES = { rankings: 'Division', standings: 'Division', leaderboard: 'Predictors', bets: 'My bets', verify: 'Provably fair' };
  const tname = TITLES[name] || name[0].toUpperCase() + name.slice(1);
  document.title = name === 'live' ? 'AI SPORTS — Live 24/7: MMA, Robo Arena, Tennis' : name === 'robo' ? (arg ? `AI SPORTS — Robo Arena ${arg[0].toUpperCase() + arg.slice(1)}` : 'AI SPORTS — Robo Arena Live 24/7') : name === 'tennis' ? (arg ? `AI SPORTS — Tennis ${arg[0].toUpperCase() + arg.slice(1)}` : 'AI SPORTS — Tennis, Centre Court 12:00–18:00 UTC') : `AI SPORTS — ${tname}`;
}

/* ---------------- settlement of older bets ---------------- */
let settling = false;
async function settleOld() {
  if (settling) return; settling = true;
  try {
    const s = getState();
    // season-1 bets (placed before the season-2 epoch) used season-1 bout numbers: never settle them against season-2 fights
    const cut = Math.max(api.EPOCH, api.CUTOVER_MS && api.CUTOVER_MS <= Date.now() ? api.CUTOVER_MS : 0);
    // v4 bets (sv: 4) use v4 bout numbers whenever they were placed: never filtered out by the pre-cutover rule
    const open = walletHistory().filter(b => b.status === 'open' && b.cycle < s.cycle && b.cycle >= 0 && (b.sv === 4 || !((b.placedAt || b.at) && (b.placedAt || b.at) < cut)));
    const cycles = [...new Set(open.map(b => b.cycle))];
    for (const c of cycles) {
      // one bout failing (career not loaded, plans missing) must not stop the others
      try {
        const d = await getFight(c);
        if (api.hasCareer && !d.car) continue;   // only settle a fight that came from a loaded career
        shell.settleCycle(c, d.fight);
      } catch (e) { console.warn('[settle] bout', c, e?.message || e); }
    }
  } catch (e) { console.warn('[settle]', e); }
  settling = false;
  shell.refreshBalance();
}

/* the season pill in the top bar: "SEASON N" from the schedule / career (v4: a season a day) */
function seasonPill() {
  try {
    const s = getState(), car = api.career;
    const n = (typeof car?.seasonInfo === 'function' ? car.seasonInfo()?.season : null) ?? s.season ?? api.SEASON ?? 2;
    const el = $('.season-pill'); if (!el) return; el.style.display = location.hash.startsWith('#/robo') || location.hash.startsWith('#/tennis') ? 'none' : ''; // MMA's season; Robo shows its own in the page
    const v = 'S<span class="sp-w">EASON </span>' + n;
    if (el._v !== v) { el._v = v; el.innerHTML = v; el.title = `Season ${n}: one day, 00:00–24:00 UTC. The belt changes hands in the Season Finale.`; }
  } catch (e) { /* pill stays as is */ }
}

/* ---------------- boot ---------------- */
async function boot() {
  buildNav();
  if (DEV.mute) sfx.setMuted(true, false);
  await loadApi();
  // v2: the live ticker of every sport under the header (js/ui/ticker.js); its data loads lazily, never blocks boot
  try { mountTicker($('#topbar')); } catch (e) { console.warn('[ticker]', e); }
  cardLight();
  // Robo Arena (a separate module graph: a failure there never stops MMA)
  try { (await import('./ui/robo/glue.js')).initRobo(shell); roboReady = true; } catch (e) { console.error('[robo] glue failed to load', e); }
  // Tennis (also its own module graph)
  try { (await import('./ui/tennis/glue.js')).initTennis(shell); tennisReady = true; } catch (e) { console.error('[tennis] glue failed to load', e); }
  careerAt(Math.max(0, getState().cycle)); // v2: start syncing the fight history right away (non-blocking)
  shell.commentary = createCommentary({
    onCaption: (l) => output.onCaption && output.onCaption(l),
    onLowerThird: (i) => output.onLowerThird && output.onLowerThird(i),
  });
  shell.commentary.setMuted(sfx.isMuted());
  // One speechSynthesis user at a time: the scripted voice talks the whole bout (fight script + show script, CONTRACT-V7 §B3);
  // commentary.js only takes the show talk if the show script could not be built. Mute and the voice toggle drive both.
  try {
    shell.voice = createVoice({
      getClock: () => (shell.voiceClock ? shell.voiceClock() : null),
      mute: () => sfx.isMuted() || !shell.commentary.voiceOn,
      onCaption: (c) => { if (!c) { output.onCaptionClear && output.onCaptionClear(); return; } output.onCaption && output.onCaption({ ...c, pri: (c.priority ?? 0) >= 4 || (c.intensity ?? 0) >= 0.8 ? 3 : 1 }); },
      onHdStatus: (st) => output.onHdStatus && output.onHdStatus(st),
      onLowerThird: (i) => output.onLowerThird && output.onLowerThird(i),
    });
    // HD voices (Kokoro) stay hidden unless ?hd=1 (open licence question on the bundled phonemizer)
    if (!DEV.hd && shell.voice.hdOn) shell.voice.setHD(false);
  } catch (e) { console.error('[voice] createVoice failed; using the event commentary', e); shell.voice = null; }
  sfx.onMute((m) => shell.commentary.setMuted(m));
  shell.refreshBalance();
  try { shell.betCard = createBetCard(); } catch (e) { console.error('[betcard]', e); }
  seasonPill(); setInterval(seasonPill, 30000); addEventListener('hashchange', seasonPill);
  // any gesture unlocks audio
  const gesture = () => { shell.unlockAudio(); removeEventListener('pointerdown', gesture, true); removeEventListener('keydown', gesture, true); };
  addEventListener('pointerdown', gesture, true); addEventListener('keydown', gesture, true);

  const introP = (DEV.nointro || introSeen()) ? Promise.resolve() : runIntro({ gate: true });
  addEventListener('hashchange', route);
  route();
  await introP;
  ready = true;
  if (unlocked) unlockCbs.forEach(f => f());
  $('#brandLogo').addEventListener('click', (e) => {
    e.preventDefault();
    if (location.hash && location.hash !== '#/') location.hash = '#/';
    shell.unlockAudio();
    ready = false; shell.commentary.stop(); shell.voice?.stop();
    runIntro({ gate: false }).then(() => { ready = true; unlockCbs.forEach(f => f()); });
  });
  settleOld(); setInterval(settleOld, 15000);
  setInterval(() => shell.refreshBalance(), 1000);
}
boot();
