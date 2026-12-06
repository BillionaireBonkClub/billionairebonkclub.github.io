// ROBO CHANNEL GATE (Playwright, Chrome, silent). Starts the local site + API harness (js/robo/channel/dev-api.mjs) on
// 127.0.0.1, then:
//   1. MMA: the live page loads, an MMA prediction is placed (fast dev clock, bout #1);
//   2. ROBO: one full slot on the fast clock: preview -> place bets -> lock (UI + wallet refuse) -> match -> replay ->
//      Vince -> reveal -> settle (robo bets only) -> "Verified" vs the API summary (same slot computed server-side);
//   3. MMA: the MMA bet settled through MMA's own settlement (no robo fields), robo bets untouched by it;
//   zero console errors / page errors throughout.
// node js/robo/channel/gate.cjs [robocycle=1] [port=5182] [r2from=<season>:<slot>]      screenshots: shots/robo/gate-*.png
// r2from (v2): run the gate with the engine cutover at that slot (API env ROBO_R2_FROM + page ?r2from=), e.g. 26 5194 1:24
// plays slot 26 on engine r2 with driver memory folded from slots 21..24 (the worker fetches /api/robo/preview).
const { chromium } = require('playwright-core');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '../../..');
const CYC = +(process.argv[2] || 22), PORT = +(process.argv[3] || 5182), R2FROM = /^\d+:\d+$/.test(process.argv[4] || '') ? process.argv[4] : null;
const R2Q = R2FROM ? '&r2from=' + R2FROM : '';
const EPOCH = Date.UTC(2026, 11, 5);          // DAY0 of Season 1 (slots count from the UTC day start; real slots start at FIRST_SLOT = 21)
const OUT = path.join(ROOT, 'shots/robo');
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

(async () => {
  // the API's clock: just after slot CYC's result, so slot CYC is finished server-side (and the season fold stays small) (verify) whatever the real date is
  const env = { ...process.env, ROBO_NOW_OFFSET_MS: String(EPOCH + (CYC + 1) * 300e3 + 30e3 - Date.now()), ROBO_BLOB_PREFIX: 'robo-dev/gate-' + Date.now() };
  if (R2FROM) env.ROBO_R2_FROM = R2FROM; else delete env.ROBO_R2_FROM;
  const srv = spawn(process.execPath, [path.join(ROOT, 'js/robo/channel/dev-api.mjs'), String(PORT)], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const srvLog = []; srv.stdout.on('data', d => srvLog.push(String(d))); srv.stderr.on('data', d => srvLog.push(String(d)));
  await new Promise(r => setTimeout(r, 1500));
  const BASE = `http://127.0.0.1:${PORT}`;
  // (the harness is one Node thread: compute the slot's server summary before the browser needs the server)
  await fetch(`${BASE}/api/robo/match?s=1&slot=${CYC}`).then(r => r.json()).then(j => log('server summary ready:', j.summary?.hash)).catch(e => log('prewarm failed', e.message));
  // (and every other finished slot of the season: the harness is single-threaded, so a cold sim triggered by the page's
  // season fold would block the page's own API calls; r2 slots also need every earlier slot for the driver memory)
  await fetch(`${BASE}/api/robo/season?s=1`).then(r => r.json()).then(j => log('season fold ready:', j.done, 'slots', R2FROM ? `(cutover ${R2FROM})` : '')).catch(e => log('season prewarm failed', e.message));
  if (R2FROM) await fetch(`${BASE}/api/robo/preview?s=1&slot=${CYC}`).then(r => r.json()).then(j => log('preview ready:', j.engine, 'memory lines', Object.values(j.pre?.memory || {}).flat().length)).catch(e => log('preview prewarm failed', e.message));
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => { try { Object.defineProperty(window, 'speechSynthesis', { value: { speak() {}, cancel() {}, pause() {}, resume() {}, getVoices() { return []; }, speaking: false, pending: false, paused: false, addEventListener() {}, removeEventListener() {} }, configurable: true }); } catch (e) {} });
  const page = await ctx.newPage();
  const errors = [], logs = [];
  page.on('console', m => { const t = `[${m.type()}] ${m.text()}`; logs.push(t); if (m.type() === 'error') errors.push(t); });
  page.on('pageerror', e => { errors.push('[pageerror] ' + e.message); logs.push('[pageerror] ' + e.message + '\n' + e.stack); });
  page.on('requestfailed', r => { if (!/favicon/.test(r.url())) logs.push('[requestfailed] ' + r.url()); });
  let n = 0; const shot = async (name) => { await page.evaluate(() => scrollTo(0, 0)).catch(() => {}); const f = path.join(OUT, `gate-${String(++n).padStart(2, '0')}-${name}.png`); await page.screenshot({ path: f }); log('shot', path.relative(ROOT, f)); };
  const fail = (m) => { throw new Error('GATE FAIL: ' + m); };
  const wallet = () => page.evaluate(() => JSON.parse(localStorage.getItem('ais.wallet.v1') || '{"bets":[]}'));
  const waitFor = async (fn, ms, what) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await page.waitForTimeout(250); } fail('timeout waiting for ' + what); };
  const status = () => page.$eval('.rb-mk .mk-status', e => e.textContent).catch(() => '');
  const cardKind = () => page.$eval('.rb-card', e => (e.hidden ? '' : e.dataset.k)).catch(() => '');
  const results = {};
  try {
    /* ---------------- 1. MMA: live page + a prediction ---------------- */
    log('MMA live page (dev clock: bout #1, preview)');
    await page.goto(`${BASE}/?nointro=1&mute=1&cycle=1&offset=0#/`, { waitUntil: 'load' });
    await waitFor(() => page.$eval('.mk .mk-status', e => /^OPEN/.test(e.textContent)).catch(() => false), 90000, 'MMA markets open');
    await page.click('.mk .mkt[data-m="winner"] .ob[data-o="red"]');
    await page.click('.mk .slip .sl-go');
    await waitFor(async () => (await wallet()).bets.some(b => b.cycle === 1 && !b.sport), 5000, 'MMA bet in wallet');
    const mmaBet = (await wallet()).bets.find(b => b.cycle === 1);
    log('MMA bet placed', JSON.stringify({ id: mmaBet.id, cycle: mmaBet.cycle, marketId: mmaBet.marketId, outcomeId: mmaBet.outcomeId, status: mmaBet.status }));
    await shot('mma-live-bet');
    results.mmaBetId = mmaBet.id;

    /* ---------------- 2. ROBO: a full slot ---------------- */
    log(`ROBO live page: slot ${CYC} on the fast clock`);
    await page.goto(`${BASE}/?nointro=1&mute=1&robofast=1&robocycle=${CYC}&robooffset=0${R2Q}#/robo`, { waitUntil: 'load' });
    await page.reload({ waitUntil: 'load' }); // (hash routes keep the page: reload so the dev clock anchors now)
    await waitFor(async () => /^OPEN/.test(await status()), 15000, 'robo markets open');
    await shot('robo-preview-sim');
    const book = await page.$$eval('.rb-mk .mkt', els => els.map(e => e.dataset.m));
    log('robo markets:', book.join(', '));
    // bet 1: winner (first outcome); bet 2: parts cut off = over; bet 3 (ffa4): first eliminated
    for (const [m, sel] of [['winner', '.ob'], ['parts', '.ob[data-o="over"]'], ['first_elim', '.ob']]) {
      if (!book.includes(m)) continue;
      await page.click(`.rb-mk .mkt[data-m="${m}"] ${sel}`);
      await page.fill('.rb-mk .slip input', '250');
      await page.click('.rb-mk .slip .sl-go');
      await page.waitForTimeout(300);
    }
    const rb = (await wallet()).bets.filter(b => b.sport === 'robo');
    if (rb.length < 2) fail('robo bets not placed: ' + JSON.stringify(rb));
    log('robo bets placed:', rb.map(b => `${b.cycle} ${b.marketId}=${b.outcomeId} ${b.pts}@${b.price}`).join(' | '));
    const chip = await page.$eval('.bets-chip .bc-n', e => e.textContent);
    if (+chip !== rb.length) fail(`MY BETS chip shows ${chip}, expected ${rb.length} on the robo page`);
    await shot('robo-preview-bets');
    await waitFor(async () => (await cardKind()) === 'preview' || (await cardKind()) === 'intro', 30000, 'preview card');

    // the stage timeline (window.__roboTrace, written by the live page every tick): read it instead of racing transient DOM
    const key = rb[0].cycle;
    const tr = () => page.evaluate((k) => (window.__roboTrace || []).filter(x => x.k.startsWith(k + ' ')).map(x => ({ w: x.k.slice(k.length + 1), at: x.at })), key);
    const seen = async (re) => (await tr()).find(x => re.test(x.w));
    log('waiting for the lock (intro)');
    await waitFor(() => seen(/^intro/), 60000, 'the intro (lock)');
    if (!/LOCKED|AWAITING/.test(await status())) fail('markets not locked in the intro: ' + await status());
    const late = await page.evaluate(async (key) => {
      const w = await import('/js/sim/wallet.js');
      return w.buySport('robo', key, 'winner', 'x', 10, 0.5, { markets: [{ id: 'winner', outcomes: [{ id: 'x', p: 0.5 }] }], window: { now: Date.now(), openAt: Date.now() - 30000, lockAt: Date.now() - 1, t: 25 } });
    }, key);
    if (late.ok) fail('wallet accepted a bet after the lock');
    log('lock check: wallet refused:', late.error);
    await shot('robo-intro-locked');
    log('waiting for the match');
    await waitFor(() => seen(/^match:/), 60000, 'match phase (playing)');
    await page.waitForTimeout(5000);
    await shot('robo-match');
    const rp = await waitFor(async () => (await seen(/^match:.*REPLAY/)) || (await seen(/^post:/)), 90000, 'replay or post');
    log('after the match:', rp.w);
    if (/REPLAY/.test(rp.w)) await shot('robo-replay');
    const vin = await waitFor(() => seen(/^post:vince/), 60000, 'Vince card');
    const open0 = (await wallet()).bets.filter(b => b.sport === 'robo' && b.status !== 'open');
    const chip0 = await page.$eval('.bets-chip .bc-res', e => (e.hidden ? '' : e.textContent));
    if ((await seen(/^post:result/)) == null) {
      if (open0.length) fail('robo bets settled before the announcement');
      if (chip0) fail('the bet chip shows a result before Vince: ' + chip0);
      await shot('robo-vince');
    }
    const resT = await waitFor(() => seen(/^post:result/), 30000, 'result card');
    const setT = await waitFor(() => seen(/^settle$/), 10000, 'settle');
    if (setT.at < vin.at) fail('settled before Vince');
    log(`timeline: vince ${new Date(vin.at).toISOString().slice(11, 19)} -> result ${new Date(resT.at).toISOString().slice(11, 19)} -> settle ${new Date(setT.at).toISOString().slice(11, 19)}`, (await seen(/^reveal-line$/)) ? '(revealed on Vince\'s winner line)' : '(revealed at the schedule bound)');
    await waitFor(async () => (await wallet()).bets.filter(b => b.sport === 'robo').every(b => b.status !== 'open'), 10000, 'robo bets settled');
    const after = (await wallet()).bets.filter(b => b.sport === 'robo');
    log('robo bets settled:', after.map(b => `${b.marketId}=${b.outcomeId} ${b.status} payout ${b.payout}`).join(' | '));
    const toastT = await waitFor(() => seen(/^toast$/), 15000, 'settle toast');
    if (toastT.at < vin.at) fail('settle toast before Vince');
    log('settle toast shown at', new Date(toastT.at).toISOString().slice(11, 19), '(after Vince)');
    log('bet chip after reveal:', await page.$eval('.bets-chip .bc-res', e => (e.hidden ? '' : e.textContent)));
    await shot('robo-result');
    const ver = await waitFor(() => seen(/^verify:/), 60000, 'verify result');
    log('verify:', ver.w);
    const eng = await page.evaluate(async (c) => { const m = await import('/js/robo/engine.js'); return m.engineVersionFor(1, c); }, CYC);
    log('slot engine (page routing):', eng, R2FROM ? `(cutover ${R2FROM})` : '');
    if (R2FROM && eng !== 'r2') fail('expected the r2 engine for slot ' + CYC);
    if (!/^verify:ok/.test(ver.w)) fail('not verified: ' + ver.w);
    await page.evaluate(() => document.querySelector('.rb-ver')?.scrollIntoView());
    await page.screenshot({ path: path.join(OUT, `gate-${String(++n).padStart(2, '0')}-robo-verified.png`) });
    // the bet card popover lists the robo match, labelled
    await page.click('.bets-chip'); await page.waitForTimeout(400);
    const pop = await page.$eval('.bet-pop', e => e.textContent);
    if (!/ROBO/.test(pop)) fail('bet card does not list the robo match');
    await shot('robo-betcard');
    await page.keyboard.press('Escape');

    /* ---------------- 3. sub-pages + My bets ---------------- */
    for (const sub of ['standings', 'results', 'robots', 'robot/gasfee', 'schedule']) {
      await page.goto(`${BASE}/?nointro=1&mute=1&robofast=1&robocycle=${CYC}${R2Q}#/robo/${sub}`, { waitUntil: 'load' });
      await page.waitForTimeout(sub === 'standings' || sub === 'results' ? 6000 : 2500);
      await shot('robo-' + sub.replace('/', '-'));
    }
    await page.goto(`${BASE}/?nointro=1&mute=1#/bets`, { waitUntil: 'load' });
    await page.waitForTimeout(2500);
    const betsTxt = await page.$eval('#app', e => e.textContent);
    if (!/ROBO/.test(betsTxt) || !/MMA/.test(betsTxt)) fail('My bets does not label both sports');
    await shot('my-bets');

    /* ---------------- 4. MMA settlement unchanged ---------------- */
    log('MMA: waiting for MMA settlement of bout #1 (settleOld, real clock)');
    await page.goto(`${BASE}/?nointro=1&mute=1#/`, { waitUntil: 'load' });
    const mb = await waitFor(async () => { const b = (await wallet()).bets.find(x => x.id === results.mmaBetId); return b && b.status !== 'open' ? b : null; }, 120000, 'MMA bet settled');
    log('MMA bet settled by MMA:', JSON.stringify({ cycle: mb.cycle, status: mb.status, payout: mb.payout, sport: mb.sport ?? null }));
    if (mb.sport) fail('MMA bet got a sport field');
    const rb2 = (await wallet()).bets.filter(b => b.sport === 'robo');
    if (JSON.stringify(rb2) !== JSON.stringify(after)) fail('robo bets changed after the MMA settlement');
    await page.waitForTimeout(3000);
    await shot('mma-live-after');
    log('console errors:', errors.length);
    if (errors.length) fail('console errors:\n' + errors.join('\n'));
    log('GATE GREEN');
  } catch (e) {
    console.error(e.message);
    try { console.error('trace:', JSON.stringify(await page.evaluate(() => (window.__roboTrace || []).map(x => x.k)))); } catch (x) { console.error('trace unavailable', x.message); }
    try { await shot('FAIL'); } catch {}
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(path.join(OUT, 'gate-console.log'), logs.join('\n') + '\n\n--- server ---\n' + srvLog.join(''));
    await browser.close(); srv.kill();
  }
})();
