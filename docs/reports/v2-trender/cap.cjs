// TRENDER v2 capture harness: node docs/reports/v2-trender/cap.cjs <jobs.json>
// jobs: [{ url, out?, w?, h?, wait?, eval?: "js run in page (may await)", shots?: [{ eval?, wait?, out }] }]
// GPU (ANGLE D3D11) by default; CAP_SW=1 = SwiftShader. Prints console errors/warnings + page errors per job.
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const sw = !!process.env.CAP_SW;
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: sw ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] : ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  let bad = 0;
  for (const j of jobs) {
    const ctx = await browser.newContext({ viewport: { width: j.w || 1600, height: j.h || 900 }, deviceScaleFactor: j.dpr || 1, isMobile: !!j.mobile, hasTouch: !!j.mobile });
    const page = await ctx.newPage();
    await page.addInitScript(() => { try { Object.defineProperty(window, 'speechSynthesis', { value: { speak() {}, cancel() {}, getVoices() { return []; }, addEventListener() {} }, configurable: true }); } catch (e) {} });
    const logs = [];
    page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
    page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n')[1]));
    await page.goto(j.url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__tennis && window.__tennis.ready, null, { timeout: 60000 }).catch(() => logs.push('[timeout] ready'));
    if (j.eval) { const r = await page.evaluate(`(async()=>{${j.eval}})()`).catch(e => 'EVAL ERR ' + e.message); if (r !== undefined) console.log(j.out || j.url, '=>', typeof r === 'string' ? r : JSON.stringify(r)); }
    await page.waitForTimeout(j.wait ?? 800);
    if (j.out) await page.screenshot({ path: j.out, type: j.out.endsWith('.jpg') ? 'jpeg' : 'png', quality: j.out.endsWith('.jpg') ? 85 : undefined });
    for (const s of j.shots || []) {
      if (s.eval) { const r = await page.evaluate(`(async()=>{${s.eval}})()`).catch(e => 'EVAL ERR ' + e.message); if (r !== undefined) console.log(s.out || '-', '=>', typeof r === 'string' ? r : JSON.stringify(r)); }
      await page.waitForTimeout(s.wait ?? 400);
      if (s.out) await page.screenshot({ path: s.out, type: s.out.endsWith('.jpg') ? 'jpeg' : 'png', quality: s.out.endsWith('.jpg') ? 85 : undefined });
    }
    if (logs.length) { bad++; console.log('LOGS', j.out || j.url, '\n  ' + logs.slice(0, 30).join('\n  ')); }
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `jobs with console output: ${bad}` : 'zero console errors/warnings');
})().catch(e => { console.error(e); process.exit(1); });
