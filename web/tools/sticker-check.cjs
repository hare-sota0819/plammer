// The day's sticker on a phone: what the share sheet is handed, and what happens without one.
// Used by smoke.cjs.
const assert = require('node:assert/strict');

async function share({ page, url, storage, picture }) {
  await page.goto(`${url}?seed=demo`);
  await storage();
  await page.evaluate(() => {
    window.shared = [];
    navigator.canShare = ({ files } = {}) => !!files?.length;
    navigator.share = async ({ files, ...rest }) => {
      const bytes = new Uint8Array(await files[0].arrayBuffer());
      window.shared.push({
        many: files.length,
        name: files[0].name,
        type: files[0].type,
        head: [...bytes.slice(1, 4)],
        rest: Object.keys(rest),
      });
    };
  });
  await page.getByRole('button', { name: '기록 스티커' }).click();
  const dialog = page.getByRole('dialog', { name: '기록 스티커' });
  await dialog.getByRole('img', { name: '스티커 미리보기' }).waitFor();
  await page.waitForTimeout(500);
  await picture('sticker');
  await dialog.getByRole('button', { name: '공유', exact: true }).click();
  await page.waitForFunction(() => window.shared.length);
  const [{ name, ...one }] = await page.evaluate(() => window.shared);
  assert.match(name, /^plammer-\d{4}-\d{2}-\d{2}\.png$/);
  assert.deepEqual(one, { many: 1, type: 'image/png', head: [0x50, 0x4e, 0x47], rest: [] });
  // Where files cannot be shared it is saved instead.
  await page.evaluate(() => {
    navigator.canShare = () => false;
    document.addEventListener('click', (event) => {
      if (!event.target.download) return;
      event.preventDefault();
      window.saved = event.target.download;
    });
  });
  await dialog.getByRole('button', { name: '공유', exact: true }).click();
  await page.getByText('스티커를 저장했어요.').waitFor();
  assert.equal(await page.evaluate(() => window.saved), name);
}

module.exports = { share };
