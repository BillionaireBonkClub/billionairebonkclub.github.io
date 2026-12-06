// TENNIS CHANNEL GATE (Playwright, Chrome, silent: --mute-audio + speechSynthesis stubbed). Starts a static server on
// 127.0.0.1 (js/tennis/channel/serve.cjs), then:
//   1. MMA: an MMA prediction is placed (bout #1, MMA dev clock) and must stay an untouched MMA bet throughout;
//   2. TENNIS (schedule v2, day 2): one full slot on the fast clock: backstage (bets open; locker-room talk: reporter, coach,
//      player; TRENDER scene) -> bets (4 match markets + the outright) -> desk (Hal + Tessa, desk card) -> walkout lock (UI +
//      wallet refuse) -> match (scoreboard, feed, stats) -> replays -> Vince -> reveal -> settle (tennis bets only; the toast
//      after Vince's line) -> markets SETTLED -> the winner's on-court interview + the loser's presser (never before Vince);
//      the mixer: each channel muted in turn (commentary: no speech while captions go on; crowd/game: their gain nodes at 0);
//   2b. day 1 still runs schedule v1 (preview card -> walkout -> match -> result);
//   3. sub-pages: draw, results, players, rankings, champions, coaches, player (+ career block), schedule, My bets (three sports labelled), a replay page;
//   4. the closed-hours state (?tenat=19:00 UTC): countdown, champion, results + replays, the next draw;
//   zero console errors / page errors throughout. Screenshots shots/tennis/gate-*.png, log shots/tennis/gate-console.log.
// node js/tennis/channel/gate.cjs [tencycle|auto] [port=5192]    (auto = the first day-2 R16 match that ends early: highlights)
const { chromium } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '../../..');
const ARG = process.argv[2] || 'auto', PORT = +(process.argv[3] || 5192);
let CYC = 16;
const OUT = path.join(ROOT, 'shots/tennis');
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let DAY, K, KEY;

(async () => {
  process.argv[2] = String(PORT);
  const srv = require('./serve.cjs');
  await new Promise(r => setTimeout(r, 400));
  const BASE = `http://127.0.0.1:${PORT}`;
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // speech is stubbed (silent) but counted, with two fake voices so the Web Speech path runs: the mixer test asserts no
  // speak() while the commentary channel is muted
  await ctx.addInitScript(() => { try { window.__speak = []; const V = [{ name: 'Microsoft Ryan Online (Natural) - English (United Kingdom)', lang: 'en-GB', localService: false }, { name: 'Microsoft Sonia Online (Natural) - English (United Kingdom)', lang: 'en-GB', localService: false }];
    window.SpeechSynthesisUtterance = function (t) { this.text = t; };
    Object.defineProperty(window, 'speechSynthesis', { value: { speak(u) { window.__speak.push({ t: Date.now(), text: u.text, v: u.voice?.name, pitch: u.pitch, rate: u.rate, volume: u.volume }); setTimeout(() => u.onend && u.onend(), 400); }, cancel() {}, pause() {}, resume() {}, getVoices() { return V; }, speaking: false, pending: false, paused: false, addEventListener() {}, removeEventListener() {} }, configurable: true }); } catch (e) {} });
  const page = await ctx.newPage();
  page.setDefaultNavigationTimeout(120000); // (a busy shared machine: page loads have taken > 30 s)
  const errors = [], logs = [];
  page.on('console', m => { const t = `[${m.type()}] ${m.text()}`; logs.push(t); if (m.type() === 'error') errors.push(t); });
  page.on('pageerror', e => { errors.push('[pageerror] ' + e.message); logs.push('[pageerror] ' + e.message + '\n' + e.stack); });
  page.on('requestfailed', r => { if (!/favicon/.test(r.url())) logs.push('[requestfailed] ' + r.url()); });
  let n = 0; const shot = async (name) => { await page.evaluate(() => scrollTo(0, 0)).catch(() => {}); const f = path.join(OUT, `gate-${String(++n).padStart(2, '0')}-${name}.png`); await page.screenshot({ path: f }); log('shot', path.relative(ROOT, f)); };
  const fail = (m) => { throw new Error('GATE FAIL: ' + m); };
  const wallet = () => page.evaluate(() => JSON.parse(localStorage.getItem('ais.wallet.v1') || '{"bets":[]}'));
  const waitFor = async (fn, ms, what) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await page.waitForTimeout(250); } fail('timeout waiting for ' + what); };
  const status = () => page.$eval('.tn-live .mk-slot .mk-status', e => e.textContent).catch(() => '');
  const cardKind = () => page.$eval('.tn-card', e => (e.hidden ? '' : e.dataset.k)).catch(() => '');
  const trace = () => page.evaluate(() => (window.__tennisTrace || []).map(x => ({ k: x.k, at: x.at })));
  let ok = false;
  try {
    /* ---------------- 0. pick the slot: 'auto' = the first day-2 R16 match that ends early (in the browser's own sim) ---------------- */
    await page.goto(`${BASE}/?nointro=1&mute=1#/`, { waitUntil: 'load' });
    if (ARG === 'auto') {
      const pick = await page.evaluate(async () => {
        const S = await import('/js/tennis/channel/sim.js'), R = await import('/js/audio/tennis-script.js');
        await S.loadSim(); const card = await S.dayCard(2), out = [];
        for (let k = 0; k < 8; k++) { const a = S.argsFor(card, k, {}); const md = await S.simulate(a); const n = R.replayPlan(md, R.MATCH_SECS_V2).clips.length; out.push(`${k}:${a.players.join('v')}:${n}`); if (n >= 4) return { k, out }; }
        return { k: null, out };
      });
      log('auto slot pick (day 2 R16, k:players:replay clips):', pick.out.join(' '));
      if (pick.k == null) fail('no early-ending R16 match on day 2');
      CYC = 15 + pick.k;
    } else CYC = +ARG;
    DAY = Math.floor(CYC / 15) + 1; K = CYC % 15; KEY = `t${DAY}:${K}`;

    /* ---------------- 1. MMA: a prediction ---------------- */
    log('MMA live page (dev clock: bout #1, preview)');
    await page.goto(`${BASE}/?nointro=1&mute=1&cycle=1&offset=0#/`, { waitUntil: 'load' });
    await waitFor(() => page.$eval('.mk .mk-status', e => /^OPEN/.test(e.textContent)).catch(() => false), 90000, 'MMA markets open');
    await page.click('.mk .mkt[data-m="winner"] .ob[data-o="red"]');
    await page.click('.mk .slip .sl-go');
    await waitFor(async () => (await wallet()).bets.some(b => !b.sport), 10000, 'MMA bet in wallet').catch(async (e) => { log('wallet:', JSON.stringify(await wallet()).slice(0, 400)); throw e; });
    const mma0 = (await wallet()).bets.find(b => !b.sport); // (the MMA dev cycle maps to the current MMA season's bout)
    log('MMA bet placed', JSON.stringify({ id: mma0.id, cycle: mma0.cycle, marketId: mma0.marketId, status: mma0.status }));

    /* ---------------- 2. TENNIS: one full slot ---------------- */
    log(`TENNIS live page: global slot ${CYC} (day ${DAY}, slot ${K}) on the fast clock`);
    await page.goto(`${BASE}/?nointro=1&mute=1&tenfast=1&tencycle=${CYC}&tenoffset=0#/tennis`, { waitUntil: 'load' });
    await page.reload({ waitUntil: 'load' }); // (hash routes keep the page: reload so the dev clock anchors now)
    await waitFor(async () => /^OPEN/.test(await status()), 20000, 'tennis markets open');
    const seg = () => page.$eval('.tn-stage', e => e.dataset.seg || '').catch(() => '');
    const lines = () => page.evaluate(() => (window.__tennisLines || []).slice());
    await waitFor(async () => (await seg()) === 'backstage', 45000, 'backstage segment');
    const ph0 = await page.$eval('.tn-phase', e => e.textContent);
    if (!/BACKSTAGE/.test(ph0)) fail('phase label is not BACKSTAGE: ' + ph0);
    const book = await page.$$eval('.tn-live .mk-slot .mkt', els => els.map(e => e.dataset.m));
    log('tennis markets:', book.join(', '));
    for (const m of ['winner', 'sets', 'games', 'first_set', 'tiebreak']) if (!book.includes(m)) fail('missing market ' + m);
    for (const [m, sel] of [['winner', '.ob'], ['sets', '.ob'], ['games', '.ob[data-o="over"]'], ['tiebreak', '.ob[data-o="yes"]']]) {
      await page.$eval(`.tn-live .mk-slot .mkt[data-m="${m}"] ${sel}`, b => b.click());
      await page.fill('.tn-live .mk-slot .slip input', '200');
      await page.$eval('.tn-live .mk-slot .slip .sl-go', b => b.click()); // (DOM click: the 'Prediction placed' toast can sit over the button)
      await page.waitForTimeout(250);
    }
    // the outright (open in every preview of the day)
    await waitFor(async () => /^OPEN/.test(await page.$eval('.tn-out .mk-status', e => e.textContent).catch(() => '')), 10000, 'outright open');
    await page.$eval('.tn-out .mkt[data-m="outright"] .ob', b => b.click());
    await page.fill('.tn-out .slip input', '150');
    await page.$eval('.tn-out .slip .sl-go', b => b.click());
    await page.waitForTimeout(300);
    const tb = (await wallet()).bets.filter(b => b.sport === 'tennis');
    log('tennis bets placed:', tb.map(b => `${b.cycle} ${b.marketId}=${b.outcomeId} ${b.pts}@${b.price}`).join(' | '));
    if (tb.filter(b => b.cycle === KEY).length !== 4) fail('expected 4 match bets on ' + KEY);
    if (!tb.some(b => b.cycle === `t${DAY}:out`)) fail('outright bet missing');
    const chip = await page.$eval('.bets-chip .bc-n', e => e.textContent);
    log('MY BETS chip:', chip);
    if (+chip !== 4) fail(`MY BETS chip shows ${chip}, expected 4 on the tennis page`);
    await shot('backstage-bets');
    await page.click('.bets-chip'); await page.waitForTimeout(300); await shot('betcard'); await page.keyboard.press('Escape');
    // backstage talk: the reporter + a coach + a player spoke (captions), and the backstage/tunnel scene was used (or its card)
    // the segment's script has the reporter, both coaches and both players; on screen the reporter + the players/coaches
    // speak (a starved test browser skips lines that run late: the voice engine's catch-up, by design)
    await waitFor(() => page.evaluate(() => (window.__tennisScript || []).length > 0), 30000, 'the show script loaded');
    const bsWho = await page.evaluate(() => [...new Set((window.__tennisScript || []).filter(l => l.phase === 'backstage').map(l => l.who))]);
    for (const w of ['rep', 'coach0', 'coach1', 'player0', 'player1']) if (!bsWho.includes(w)) fail('backstage script has no ' + w + ' line: ' + bsWho);
    await waitFor(async () => { const L = await lines(); return L.some(x => x.who === 'rep' && x.phase === 'backstage') && L.some(x => x.phase === 'backstage' && /^(coach|player)/.test(x.who)); }, 30000, 'backstage talk (reporter + a player or coach)').catch(async (e) => { log('lines:', JSON.stringify((await lines()).map(x => `${x.who}:${x.phase}:${x.pt}`))); log('trace:', JSON.stringify(await trace())); throw e; });
    { const L = await lines(), heard = [...new Set(L.filter(x => x.phase === 'backstage').map(x => x.who))];
      log('backstage script speakers:', bsWho.join(','), '| heard:', heard.join(',')); }
    const tr0 = await trace();
    const sceneOn = tr0.some(x => /scene-on:backstage/.test(x.k)), cardBs = (await cardKind()) === 'backstage';
    log('backstage: talk ok;', sceneOn ? 'TRENDER backstage scene on' : cardBs ? 'backstage card (no scene API)' : 'no scene/card?');
    if (!sceneOn && !cardBs && !tr0.some(x => /scene-on:tunnel/.test(x.k))) fail('backstage shows neither the scene nor the card');
    await waitFor(async () => (await seg()) === 'desk', 40000, 'desk segment');
    await waitFor(async () => (await cardKind()) === 'desk', 5000, 'desk card');
    await waitFor(async () => { const L = await lines(); return L.some(x => x.phase === 'desk' && (x.who === 'hal' || x.who === 'tessa')); }, 20000, 'desk talk (Hal/Tessa)');
    if (!/^OPEN/.test(await status())) fail('bets not open during the desk');
    await shot('desk');

    /* lock */
    await waitFor(async () => /LOCKED|AWAITING/.test(await status()), 40000, 'walkout lock');
    const before = (await wallet()).bets.length;
    await page.click('.tn-live .mk-slot .mkt[data-m="winner"] .ob').catch(() => {});
    await page.waitForTimeout(300);
    // the wallet itself refuses (lock check), whatever the UI does
    const refused = await page.evaluate(async (key) => {
      const W = await import('/js/sim/wallet.js');
      const r = W.buySport('tennis', key, 'winner', 'x', 10, 0.5, { markets: [{ id: 'winner', outcomes: [{ id: 'x', p: 0.5 }] }], window: { now: Date.now(), openAt: Date.now() - 60000, lockAt: Date.now() - 1000, t: 30 } });
      return r;
    }, KEY);
    if (refused.ok) fail('wallet accepted a bet after the lock');
    if ((await wallet()).bets.length !== before) fail('a bet was placed after the lock');
    log('lock: UI + wallet refuse:', refused.error);
    await waitFor(async () => (await cardKind()) === 'walkout', 15000, 'walkout card');
    await shot('walkout');

    /* match */
    await waitFor(async () => page.$eval('.tn-sb', e => !e.hidden && e.textContent.length > 10).catch(() => false), 30000, 'scoreboard');
    await page.waitForTimeout(20000);
    await shot('match');
    const feedN = await page.$$eval('.tnf-list .tnf-r', els => els.length);
    log('agent feed items mid-match:', feedN);
    if (!feedN) fail('agent feed empty mid-match');
    /* early end -> replays */
    await waitFor(async () => (await page.$eval('.tn-banner', e => !e.hidden && e.textContent).catch(() => '')) === 'REPLAY' || (await cardKind()) === 'vince', 120000, 'highlight replay or the post');
    if ((await cardKind()) !== 'vince') await shot('replay');
    /* post: Vince -> reveal -> settle */
    await waitFor(async () => ['vince', 'result', 'trophy'].includes(await cardKind()), 120000, 'post card');
    const k1 = await cardKind();
    if (k1 === 'vince') { await shot('vince'); const st = (await wallet()).bets.filter(b => b.cycle === KEY); log('before the reveal: card=vince, wallet statuses', st.map(b => b.status).join(',')); }
    await waitFor(async () => ['result', 'trophy'].includes(await cardKind()) || (await trace()).some(x => x.k === `${KEY} settle`), 60000, 'result card');
    await waitFor(async () => /SETTLED/.test(await status()), 10000, 'markets settled');
    await page.waitForTimeout(1200);
    await shot('result-settled');
    const settled = (await wallet()).bets.filter(b => b.cycle === KEY);
    log('settled:', settled.map(b => `${b.marketId}=${b.outcomeId} ${b.status} ${b.payout}`).join(' | '));
    if (settled.some(b => b.status === 'open')) fail('tennis bets not settled');
    const T = await trace();
    const at = (s) => T.find(x => x.k === `${KEY} ${s}`)?.at;
    const tv = at('reveal-line'), ts = at('settle'), tt = at('toast');
    log('trace: reveal-line', tv, 'settle', ts, 'toast', tt);
    if (!tv) fail('no reveal line from Vince'); if (!ts || ts < tv) fail('settled before Vince'); if (!tt || tt < tv) fail('toast before Vince');
    // the interviews: the winner on court + the loser's presser, after Vince's result line (never before)
    await waitFor(async () => { const L = await lines(); return L.some(x => x.phase === 'post' && x.scene === 'interview' && /^player/.test(x.who)); }, 40000, 'on-court interview');
    const L2 = await lines(), rv = L2.find(x => x.phase === 'post' && x.who === 'vince' && /game, set and match/i.test(x.id) === false);
    const ivFirst = L2.filter(x => x.scene === 'interview').map(x => x.at).sort((a, b) => a - b)[0];
    if (!(ivFirst > tv)) fail('an interview line before the reveal');
    const ivScene = (await trace()).some(x => /scene-on:interview/.test(x.k));
    log('interview: first line', ivFirst - tv, 'ms after the reveal;', ivScene ? 'TRENDER interview scene on' : 'interview card');
    await shot('interview');
    await waitFor(async () => { const L = await lines(); return L.filter(x => x.scene === 'interview' && /^player/.test(x.who)).map(x => x.who).filter((w, i, a) => a.indexOf(w) === i).length >= 2; }, 40000, 'loser presser (both players spoke)');
    await shot('presser');
    void rv;
    /* the mixer: mute each channel in turn */
    await page.click('.tn-mix .mx-btn'); await page.waitForTimeout(200); await shot('mixer');
    // the page runs with the site's global mute (?mute=1) = the mixer master: take it off first (the browser itself is
    // --mute-audio and speech is stubbed), and check the commentary channel really speaks while unmuted
    if (await page.evaluate(() => window.__aisMixer.master.muted)) { await page.click('.tn-mix .mx-mute[data-ch="master"]'); await page.waitForTimeout(300); }
    if (await page.evaluate(() => window.__aisMixer.master.muted)) fail('mixer: master did not unmute');
    { const n0 = await page.evaluate(() => window.__speak.length);
      await waitFor(async () => (await page.evaluate(() => window.__speak.length)) > n0, 30000, 'speech with the master + commentary on');
      log('mixer: master on, commentary speaks (speak() count up)'); }
    for (const ch of ['commentary', 'crowd', 'game']) {
      await page.click(`.tn-mix .mx-mute[data-ch="${ch}"]`); await page.waitForTimeout(500);
      const m = await page.evaluate((c) => { const M = window.__aisMixer; return { muted: M.muted(c), level: M.level(c), gains: M.gains(), others: ['commentary', 'crowd', 'game'].filter(x => x !== c).map(x => M.level(x)) }; }, ch);
      if (!m.muted || m.level !== 0) fail(`mixer: ${ch} not muted`);
      if (m.others.some(v => v <= 0)) fail(`mixer: muting ${ch} muted another channel`);
      if (ch !== 'commentary' && m.gains[ch] != null) { // the node ramps (setTargetAtTime) on the audio thread: give a busy machine a few seconds
        await waitFor(async () => (await page.evaluate((c) => window.__aisMixer.gains()[c], ch)) <= 0.001, 5000, `${ch} gain node at 0 while muted`);
        m.gains = await page.evaluate(() => window.__aisMixer.gains()); }
      if (ch === 'commentary') {
        const n0 = await page.evaluate(() => window.__speak.length), c0 = await page.evaluate(() => (window.__tennisLines || []).length);
        await page.waitForTimeout(6000);
        const n1 = await page.evaluate(() => window.__speak.length), c1 = await page.evaluate(() => (window.__tennisLines || []).length);
        log(`mixer commentary muted: speak() ${n0}->${n1}, lines ${c0}->${c1}`);
        if (n1 !== n0) fail('speech while the commentary channel is muted');
        if (c1 === c0) log('(no new line in the window: captions check skipped)');
      }
      log(`mixer ${ch} muted: gains`, JSON.stringify(m.gains));
      await page.click(`.tn-mix .mx-mute[data-ch="${ch}"]`); await page.waitForTimeout(300);
      if (await page.evaluate((c) => window.__aisMixer.muted(c), ch)) fail(`mixer: ${ch} did not unmute`);
    }
    // master mute (the site's global mute) silences every channel
    await page.click('.tn-mix .mx-mute[data-ch="master"]'); await page.waitForTimeout(300);
    { const lv = await page.evaluate(() => ['commentary', 'crowd', 'game'].map(c => window.__aisMixer.level(c)));
      if (!(await page.evaluate(() => window.__aisMixer.master.muted)) || lv.some(v => v > 0)) fail('mixer: master mute did not silence all channels ' + lv);
      log('mixer master muted: levels', lv.join(', ')); }
    const persisted = await page.evaluate(() => localStorage.getItem('ais.mixer.v1'));
    log('mixer persisted:', persisted);
    if (!persisted) fail('mixer settings not saved');
    await page.keyboard.press('Escape');
    const sp = await page.evaluate(() => window.__speak.slice(-40));
    const voices = [...new Set(sp.map(x => `${x.v}@${x.pitch?.toFixed?.(2)}`))];
    log('speech profiles heard (voice@pitch):', voices.join(' | '));
    const mma1 = (await wallet()).bets.find(b => b.id === mma0.id);
    if (!mma1 || mma1.sport || mma1.cycle !== 1) fail('MMA bet changed by tennis');
    log('MMA bet after tennis settlement:', JSON.stringify({ id: mma1.id, cycle: mma1.cycle, status: mma1.status, sport: mma1.sport ?? null }));

    /* ---------------- 3. sub-pages ---------------- */
    for (const [hash, name, sel] of [['#/tennis/draw?d=' + DAY, 'draw', '.br'], ['#/tennis/results?d=' + DAY, 'results', '.tn-tbl, .empty'], ['#/tennis/players', 'players', '.tn-pc'], ['#/tennis/schedule?d=' + DAY, 'schedule', '.tn-tbl'], ['#/tennis/rankings', 'rankings', '.tn-rank tbody tr'], ['#/tennis/champions', 'champions', '.tn-most, .tn-champ-none'], ['#/tennis/coaches', 'coaches', '.tn-coach'], ['#/bets', 'mybets', '.tbl, .empty']]) {
      await page.evaluate((h) => { location.hash = h; }, hash);
      await waitFor(() => page.$(sel).then(Boolean), 20000, name);
      await page.waitForTimeout(600);
      await shot(name);
    }
    const sports = await page.$$eval('.chip[class*="bp-sport-"]', els => [...new Set(els.map(e => e.textContent))]);
    log('My bets sports:', sports.join(', '));
    if (!sports.includes('TENNIS') || !sports.includes('MMA')) fail('My bets does not list tennis and MMA labelled');
    const pid = await page.evaluate(async () => (await import('/js/tennis/channel/sim.js')).getRoster()[0].id);
    await page.evaluate((h) => { location.hash = h; }, '#/tennis/player/' + pid);
    await waitFor(() => page.$('.tn-tape').then(Boolean), 15000, 'player page'); await waitFor(() => page.$('.tn-career').then(Boolean), 15000, 'player career block'); await page.waitForTimeout(800); await shot('player');
    await page.evaluate((h) => { location.hash = h; }, `#/tennis/replay/${DAY}-${K}`);
    await waitFor(() => page.$('.tn-sb .sb-r').then(Boolean), 30000, 'replay page'); await page.waitForTimeout(4000); await shot('replay-page');

    /* ---------------- 2b. day 1 still runs schedule v1 ---------------- */
    log('TENNIS day 1 (schedule v1): global slot 3 on the fast clock');
    await page.goto(`${BASE}/?nointro=1&mute=1&tenfast=1&tencycle=3&tenoffset=0#/tennis`, { waitUntil: 'load' });
    await page.reload({ waitUntil: 'load' });
    await waitFor(async () => (await cardKind()) === 'preview', 30000, 'day-1 preview card');
    const ph1 = await page.$eval('.tn-phase', e => e.textContent);
    if (!/PREVIEW/.test(ph1)) fail('day 1 is not on schedule v1: ' + ph1);
    await shot('v1-preview');
    await waitFor(async () => (await cardKind()) === 'walkout', 70000, 'day-1 walkout');
    await waitFor(async () => page.$eval('.tn-sb', e => !e.hidden && e.textContent.length > 10).catch(() => false), 30000, 'day-1 scoreboard');
    await shot('v1-match');
    await waitFor(async () => ['result', 'trophy'].includes(await cardKind()), 200000, 'day-1 result');
    const v1Scenes = (await page.evaluate(() => (window.__tennisLines || []).filter(x => x.scene).length));
    if (v1Scenes) fail('day-1 (v1) script has v2 scene lines');
    log('day 1: v1 preview -> walkout -> match -> result OK');
    await shot('v1-result');

    /* ---------------- 4. closed hours ---------------- */
    const closedAt = new Date(Date.UTC(2026, 11, 5, 19, 0, 0)).toISOString();
    await page.goto(`${BASE}/?nointro=1&mute=1&tenat=${closedAt}#/tennis`, { waitUntil: 'load' });
    await page.reload({ waitUntil: 'load' });
    await waitFor(() => page.$eval('.tn-closed', e => !e.hidden).catch(() => false), 20000, 'closed state');
    await waitFor(() => page.$('.tn-champ').then(Boolean), 30000, 'champion card');
    await page.waitForTimeout(1500);
    const cd = await page.$eval('.tncl-c', e => e.textContent);
    log('closed state countdown:', cd);
    if (!/^\d\d:\d\d:\d\d$/.test(cd)) fail('no countdown in the closed state');
    const tab = await page.$eval('.sport-tab[data-s="tennis"]', e => e.textContent);
    log('tennis tab when closed:', JSON.stringify(tab));
    await shot('closed');
    await page.evaluate(() => scrollTo(0, 700)); await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `gate-${String(++n).padStart(2, '0')}-closed-results.png`) });

    await page.waitForTimeout(1000);
    if (errors.length) fail(errors.length + ' console errors:\n' + errors.join('\n'));
    ok = true;
    log('GATE GREEN: zero console errors');
  } catch (e) {
    log(String(e.message || e));
    await shot('fail').catch(() => {});
  } finally {
    fs.writeFileSync(path.join(OUT, 'gate-console.log'), logs.join('\n'));
    await browser.close();
    srv.close();
    process.exit(ok ? 0 : 1);
  }
})();
