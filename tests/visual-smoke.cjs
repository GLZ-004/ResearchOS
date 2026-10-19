// Optional local visual check: PLAYWRIGHT_MODULE must point to an installed Playwright module.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
(async () => {
  fs.mkdirSync('artifacts/phase-2', { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 760 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:1420');
    await page.getByRole('alert').filter({ hasText: '浏览器预览无法访问本地数据库' }).waitFor();
    for (const width of [1120, 800, 640]) {
      await page.setViewportSize({ width, height: 600 });
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error(`Horizontal overflow at ${width}`);
    }
    await page.screenshot({ path: 'artifacts/phase-2/browser-desktop-required.png' });
    if (errors.length) throw Error(errors.join('\n'));
    console.log('PASS: browser explicitly requires desktop database access; 640/800/1120px overflow checks; no page errors.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
