// Opens the built web app (dist-web) in a real Chromium, the one inside Electron, and checks that
// it draws, keeps its data, opens without a network and shuts out a second tab.
// usage: npm run build:web && ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a node web/tools/smoke.cjs <outDir>
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '../..'),
  site = path.join(root, 'dist-web'),
  out = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'archive-web-smoke'));
// The demo day is drawn around the early afternoon, whatever the hour here.
const shift = 14 - new Date().getUTCHours();
const TZ = shift ? `Etc/GMT${shift > 0 ? '-' : '+'}${Math.abs(shift)}` : 'Etc/GMT';

// Electron's package downloads its runtime by itself when it is missing; that is not for a check
// to decide.
const runtime = path.join(root, 'node_modules/electron');
const executable =
  fs.existsSync(path.join(runtime, 'path.txt')) &&
  path.join(runtime, 'dist', fs.readFileSync(path.join(runtime, 'path.txt'), 'utf8').trim());
for (const [file, how] of [
  [executable, 'node scripts/ensure-electron.mjs'],
  [path.join(site, 'index.html'), 'npm run build:web'],
])
  if (!file || !fs.existsSync(file)) {
    console.error(`Missing ${file || 'the Electron runtime'}: run "${how}" first.`);
    process.exit(2);
  }
const { _electron: electron } = require('@playwright/test');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};
// It is put in a folder of its address, as GitHub Pages does, so a path from the root finds nothing.
const FOLDER = '/plammer/';
/**
 * Plain static hosting: no special headers. `withoutOpfs` serves a worker that finds no OPFS, and
 * `served.next` a build after this one.
 */
function serve(withoutOpfs, served) {
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    if (pathname === '/favicon.ico') {
      response.writeHead(204).end();
      return;
    }
    const file = path.join(
      site,
      pathname === FOLDER
        ? 'index.html'
        : pathname.startsWith(FOLDER)
          ? pathname.slice(FOLDER.length)
          : '-',
    );
    if (!file.startsWith(site + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404).end();
      return;
    }
    let body = fs.readFileSync(file);
    if (withoutOpfs && /^worker-.*\.js$/.test(path.basename(file)))
      body = `${body}\ndelete FileSystemFileHandle.prototype.createSyncAccessHandle;`;
    if (served.next && path.basename(file) === 'sw.js')
      body = String(body).replace(/BUILD = '\w+'/, "BUILD = 'next'");
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
    response.end(body);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** A new browser profile on its own server. */
async function browser(name, { withoutOpfs = false } = {}, work) {
  const served = { next: false, unplugged: false },
    server = await serve(withoutOpfs, served),
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-web-profile-')),
    errors = [];
  const app = await electron.launch({
    args: [path.join(__dirname, 'window.cjs'), `--user-data-dir=${profile}`],
    cwd: root,
    env: { ...process.env, TZ },
    timeout: 30000,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      const text = message.text();
      if (message.type() !== 'error' || (served.unplugged && /ERR_CONNECTION/.test(text))) return;
      errors.push(text);
    });
    const url = `http://127.0.0.1:${server.address().port}${FOLDER}`;
    const storage = async (target = page) => {
      await target.waitForFunction(() => document.documentElement.dataset.storage);
      return target.evaluate(() => document.documentElement.dataset.storage);
    };
    await work({
      app,
      page,
      url,
      storage,
      served,
      // No network: what the browser says about that is not a fault of the page.
      async unplug() {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
        served.unplugged = true;
      },
      picture: (shot, target = page) => target.screenshot({ path: path.join(out, `${shot}.png`) }),
    });
    assert.deepEqual(errors, [], `${name}: errors on the page`);
    console.log(`ok   ${name}`);
  } finally {
    await app.close().catch(() => {});
    server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

const command = (page, name, payload) =>
  page.evaluate(([n, p]) => window.focusdesk.command(n, p), [name, payload]);
async function keeps({ page, url, storage, picture }, expected, shot) {
  await page.goto(url);
  assert.equal(await storage(), expected);
  await page.locator('.welcome-titlebar').first().waitFor({ state: 'attached' });
  await picture(`${shot}-first`);
  await command(page, 'onboarding:done', { username: 'Test', goalName: '', goalDate: '' });
  const project = await command(page, 'project:add', { name: '밤식빵', color: '#d1911a' });
  const task = await command(page, 'task:add', {
    projectId: project.id,
    title: '반죽',
    notes: '',
    tags: [],
  });
  await command(page, 'timer:start', { taskId: task.id, mode: 'free' });
  await page.waitForTimeout(2500);
  await page.reload();
  assert.equal(await storage(), expected);
  const state = await command(page, 'snapshot');
  assert.deepEqual(
    state.projects.map((item) => item.name),
    ['밤식빵'],
  );
  assert.equal(state.timer.status, 'running');
  assert.ok(state.timer.elapsedSeconds >= 2.4, `counted ${state.timer.elapsedSeconds}s`);
  await page.waitForTimeout(500);
  await picture(`${shot}-reloaded`);
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  await browser('kept in OPFS over a reload', {}, (b) => keeps(b, 'opfs', 'opfs'));
  await browser('kept in IndexedDB without OPFS', { withoutOpfs: true }, (b) =>
    keeps(b, 'indexeddb', 'indexeddb'),
  );
  await browser(
    'a second tab is told to wait',
    {},
    async ({ app, page, url, storage, picture }) => {
      await page.goto(url);
      await storage();
      const opened = app.waitForEvent('window');
      await app.evaluate(({ BrowserWindow }, address) => {
        void new BrowserWindow({ width: 390, height: 844 }).loadURL(address);
      }, url);
      const second = await opened;
      assert.equal(await storage(second), 'failed');
      await second.getByText('다른 탭에서').waitFor();
      await picture('second-tab', second);
    },
  );
  await browser(
    'a new build takes over, keeps the records and opens without a network',
    {},
    async ({ page, url, storage, served, unplug, picture }) => {
      const kept = (name) =>
        page.waitForFunction(
          async (wanted) => {
            const ours = (await caches.keys()).filter((key) => key.startsWith('plammer-'));
            return ours.length === 1 && (!wanted || ours[0] === `plammer-${wanted}`);
          },
          name,
          { polling: 200 },
        );
      const records = async () => (await command(page, 'snapshot')).projects.map((p) => p.name);
      await page.goto(url);
      await storage();
      await command(page, 'onboarding:done', { username: 'Test', goalName: '', goalDate: '' });
      await command(page, 'project:add', { name: '밤식빵', color: '#d1911a' });
      await page.evaluate(() =>
        navigator.serviceWorker.ready.then(() => caches.open('someone-else')),
      );
      await kept('');
      served.next = true;
      await page.reload();
      await storage();
      await kept('next');
      assert.ok(await page.evaluate(() => caches.has('someone-else')), 'left the others alone');
      assert.deepEqual(await records(), ['밤식빵']);
      await unplug();
      await page.reload();
      assert.equal(await storage(), 'opfs');
      assert.deepEqual(await records(), ['밤식빵']);
      await page.getByText('오늘').filter({ visible: true }).first().waitFor();
      await picture('no-network');
    },
  );
  await browser('?seed=demo shows a day', {}, async ({ page, url, storage, picture }) => {
    await page.goto(`${url}?seed=demo`);
    await storage();
    await page.getByText('RLC 회로 과제').first().waitFor({ state: 'attached' });
    await page.waitForTimeout(800);
    await picture('demo-day');
  });
  console.log(`Pictures: ${out}`);
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
