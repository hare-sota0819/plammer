// A link that carries a project's make-up, opened in the built web app: by someone who has never
// been here, in a second tab, and by someone whose app is open already. Used by smoke.cjs.
const assert = require('node:assert/strict');
const zlib = require('node:zlib');

const NAME = '밤식빵 가게 여는 준비';
const add = `#add=1.${zlib
  .deflateRawSync(
    JSON.stringify({
      v: 1,
      n: NAME,
      c: '#d79127',
      t: [{ t: '반죽 연습', s: ['계량', '발효'], g: ['연습'], p: 2 }, { t: '가게 자리 보기' }],
    }),
  )
  .toString('base64url')}`;
const take = '내 Plammer에 추가';
const names = (page) =>
  page.evaluate(async () => {
    const { projects, tasks } = await window.focusdesk.command('snapshot');
    return projects.map((one) => [one.name, tasks.filter((t) => t.projectId === one.id).length]);
  });
async function firstRun(page) {
  const next = page.locator('.welcome-footer .primary');
  await page.locator('.hello-field input').fill('소타');
  await next.click();
  await page.locator('.welcome-modes button').first().click();
  await next.click();
  await page.locator('.welcome-skip').click();
  await page.locator('.welcome-skip').click();
  await next.click();
}

async function newcomer({ page, url, storage, picture }) {
  // One that is cut off says so, and is no wall in front of the app.
  await page.goto(url + add.slice(0, -12));
  await page.getByText('잘렸거나 망가졌어요').waitFor();
  await page.getByRole('button', { name: 'Plammer 시작하기' }).click();
  await page.getByRole('heading', { name: '당신은 누구인가요?' }).waitFor();

  await page.goto('about:blank');
  await page.goto(url + add);
  await page.getByRole('heading', { name: '구성을 받았어요' }).waitFor();
  await page.getByText('발효').waitFor();
  await picture('link-newcomer');
  assert.equal(await page.evaluate(() => location.hash), '', 'gone from the address');
  // It is kept while it is looked at, and through the first run.
  await page.reload();
  await page.getByRole('button', { name: take }).click();
  await page.getByRole('heading', { name: '당신은 누구인가요?' }).waitFor();
  await page.reload();
  await storage();
  await firstRun(page);
  await page.getByRole('heading', { name: NAME }).waitFor();
  assert.deepEqual(await names(page), [[NAME, 2]]);
  await picture('link-added');
  await page.reload();
  await page.locator('.phone-nav, nav[aria-label="화면 전환"]').first().waitFor();
  assert.deepEqual(await names(page), [[NAME, 2]], 'added once');

  // The app is open in its own tab: only what follows the # changes there.
  await page.evaluate((hash) => (location.hash = hash), add);
  await page.getByRole('dialog', { name: '받은 구성' }).waitFor();
  await page.getByRole('button', { name: '나중에' }).click();
  await page.reload();
  await storage();
  await page.waitForTimeout(500);
  assert.equal(await page.getByRole('dialog').count(), 0, 'turned down for good');
}

async function secondTab({ app, page, url, storage, picture }) {
  await page.goto(url);
  await storage();
  await page.evaluate(() =>
    window.focusdesk.command('onboarding:done', { username: 'T', goalName: '', goalDate: '' }),
  );
  const opened = app.waitForEvent('window');
  await app.evaluate(({ BrowserWindow }, address) => {
    void new BrowserWindow({ width: 390, height: 844 }).loadURL(address);
  }, url + add);
  const second = await opened;
  assert.equal(await storage(second), 'failed');
  await second.getByRole('heading', { name: '구성을 받았어요' }).waitFor();
  // Only looked at there, it is not pushed in front of the open tab.
  assert.equal(await page.getByRole('dialog').count(), 0);
  await second.getByRole('button', { name: take }).click();
  await second.getByText('다른 탭에 열려 있어요').waitFor();
  await picture('link-second-tab', second);
  await page.getByRole('dialog', { name: '받은 구성' }).waitFor();
  await page.getByRole('button', { name: take }).click();
  await page.getByRole('heading', { name: NAME }).waitFor();
  assert.deepEqual(await names(page), [[NAME, 2]]);
  await second.getByText('닫아도 돼요').waitFor();
}

module.exports = { newcomer, secondTab };
