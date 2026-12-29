// Opens the built web app (dist-web) in WebKit, the engine of Safari on an iPhone, at the size of
// one. Chromium draws some things differently: a sheet that is right there can be blown apart here.
// usage: npm run build:web && npx playwright install --with-deps webkit && node web/tools/webkit.cjs <outDir>
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { webkit, devices } = require('@playwright/test');
const { serve, FOLDER } = require('./serve.cjs');
const { check } = require('./phone-check.cjs');

const out = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'plammer-webkit'));

async function main() {
  fs.mkdirSync(out, { recursive: true });
  const server = await serve(),
    browser = await webkit.launch();
  const errors = [];
  const context = await browser.newContext({ ...devices['iPhone 15'], locale: 'ko-KR' }),
    page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await check(page, `http://127.0.0.1:${server.address().port}${FOLDER}`);
    // Larger writing: the page is laid out as on a narrower screen and fills this one.
    const wide = await page.evaluate(() => innerWidth);
    await page.evaluate(() => window.focusdesk.command('settings:update', { textSize: 125 }));
    await page.waitForFunction((was) => innerWidth < was * 0.85, wide);
    await page.screenshot({ path: path.join(out, 'large.png') });
    if (errors.length) throw new Error(`errors on the page: ${errors.join(' / ')}`);
    console.log('ok   phone screens in WebKit');
  } finally {
    await page.screenshot({ path: path.join(out, 'last.png') }).catch(() => {});
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
