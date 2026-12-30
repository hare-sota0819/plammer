// A day's focus as a picture: opened from the day, copied with nothing behind it, and saved.
const { test, expect, _electron: electron } = require('@playwright/test');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { Store } = require('../electron/store.cjs');

test('the day is copied and saved as a picture with nothing behind it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plammer-sticker-')),
    file = path.join(dir, 'day.png'),
    store = new Store(path.join(dir, 'focusdesk.sqlite'));
  store.updateProfile({ username: 'Test User' }, { completeOnboarding: true });
  const { id: projectId } = store.addProject({ name: '밤식빵 납품', color: '#d79127' }),
    { id: taskId } = store.addTask({ projectId, title: '견적 정리', tags: [] });
  // Two hours of the day before: over, whatever the hour now.
  const noon = new Date();
  noon.setDate(noon.getDate() - 1);
  noon.setHours(12, 0, 0, 0);
  store.addManualSession({
    taskId,
    startedAt: noon.getTime(),
    endedAt: noon.getTime() + 2 * 3600000,
  });
  store.close();
  const app = await electron.launch({
    args: [path.resolve('.')],
    env: { ...process.env, FOCUSDESK_TEST: '1', FOCUSDESK_DATA_DIR: dir },
  });
  try {
    const page = await app.firstWindow(),
      errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const dialog = page.getByRole('dialog', { name: '기록 스티커' }),
      preview = dialog.getByRole('img', { name: '스티커 미리보기' }),
      button = (name) => dialog.getByRole('button', { name, exact: true }),
      drawn = () => preview.evaluate((canvas) => canvas.toDataURL());
    // Today has nothing in it yet.
    await page.getByRole('button', { name: '기록 스티커', exact: true }).click();
    await expect(dialog.getByText('이날은 집중한 기록이 없어요.')).toBeVisible();
    await expect(button('복사')).toBeDisabled();
    await expect(button('PNG 저장')).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '이전 날' }).click();
    await page.getByRole('button', { name: '기록 스티커', exact: true }).click();
    await expect(preview).toBeVisible();

    await expect(button('숨김')).toHaveAttribute('aria-pressed', 'true');
    const plain = await drawn();
    await button('업무').click();
    await expect.poll(drawn).not.toBe(plain);
    await button('숨김').click();
    await expect.poll(drawn).toBe(plain);
    await button('어두운 사진').click();
    await expect(dialog.locator('.sticker-stage')).toHaveAttribute('data-ground', 'dark');

    /** Its corner, and how much of it is the project's amber, read back from the picture itself. */
    const look = (source) =>
      app.evaluate(async ({ clipboard, nativeImage }, from) => {
        const png = async () => (await clipboard.read())[0].getType('image/png'),
          image = from
            ? nativeImage.createFromPath(from)
            : nativeImage.createFromBuffer(Buffer.from(await (await png()).arrayBuffer())),
          { width, height } = image.getSize(),
          // Blue, green, red, alpha.
          bytes = image.toBitmap();
        let amber = 0;
        for (let i = 0; i < bytes.length; i += 4)
          if (bytes[i + 3] === 255 && bytes[i + 2] > 180 && bytes[i + 1] > 100 && bytes[i] < 80)
            amber++;
        return { width, height, corner: bytes[3], amber: amber / (width * height) };
      }, source);
    await button('복사').click();
    await expect(page.getByText('스티커를 복사했어요.')).toBeVisible();
    const copied = await look();
    expect(copied.corner).toBe(0);
    // Two hours against a measure of four: the water stands at half its line, under the lettering.
    expect(copied.amber).toBeGreaterThan(0.1);
    expect(copied.amber).toBeLessThan(0.3);
    expect(copied.height).toBeGreaterThan(1200);

    await app.evaluate(({ dialog }, to) => {
      dialog.showSaveDialog = async (_window, options) => {
        globalThis.asked = path(options.defaultPath);
        return { canceled: false, filePath: to };
      };
      const path = (full) => full.split(/[\\/]/).at(-1);
    }, file);
    await button('PNG 저장').click();
    await expect(page.getByText('스티커를 저장했어요.')).toBeVisible();
    const day = `${noon.getFullYear()}-${String(noon.getMonth() + 1).padStart(2, '0')}-${String(noon.getDate()).padStart(2, '0')}`;
    expect(await app.evaluate(() => globalThis.asked)).toBe(`plammer-${day}.png`);
    expect(fs.readFileSync(file).subarray(1, 4).toString()).toBe('PNG');
    expect(await look(file)).toEqual(copied);

    // Found by its name, too, for the day that is looked at.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox', { name: '무엇이든 찾기' }).fill('스티커');
    await page.getByRole('option', { name: '기록 스티커' }).click();
    await expect(preview).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
