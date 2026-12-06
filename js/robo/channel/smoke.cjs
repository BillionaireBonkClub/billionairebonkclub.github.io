// quick screenshot + console dump of a robo page: node js/robo/channel/smoke.cjs <url> <out> [waitMs] [shots] [every]
const { chromium } = require('playwright-core');
(async () => {
  const [url, out = 'shots/robo/smoke', wait = '8000', n = '1', every = '3000'] = process.argv.slice(2);
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => { try { Object.defineProperty(window, 'speechSynthesis', { value: { speak() {}, cancel() {}, pause() {}, resume() {}, getVoices() { return []; }, speaking: false, pending: false, paused: false, addEventListener() {}, removeEventListener() {} }, configurable: true }); } catch (e) {} });
  const logs = [];
  page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + '\n' + (e.stack || '')));
  page.on('requestfailed', r => logs.push('[requestfailed] ' + r.url()));
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(+wait);
  for (let i = 0; i < +n; i++) { await page.screenshot({ path: `${out}-${i}.png` }); if (i < +n - 1) await page.waitForTimeout(+every); }
  console.log(logs.slice(0, 80).join('\n') || '(no console output)');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
