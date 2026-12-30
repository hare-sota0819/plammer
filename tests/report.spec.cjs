const { test, expect, _electron: electron } = require('@playwright/test');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { Store } = require('../electron/store.cjs');

test('the weekly report is drafted, put right, copied, and kept until it is thrown away', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plammer-report-')),
    store = new Store(path.join(dir, 'focusdesk.sqlite'));
  store.updateProfile(
    { username: 'Test User', goalName: '', goalDate: '' },
    { completeOnboarding: true },
  );
  const { id: projectId } = store.addProject({ name: '밤식빵 납품', color: '#d79127' }),
    add = (title) => store.addTask({ projectId, title, tags: [] }),
    quote = add('견적 정리'),
    contract = add('계약서 검토');
  // An hour that ended a minute ago, and one a week before it.
  const now = Date.now(),
    record = (id, end) =>
      store.addManualSession({ taskId: id, startedAt: end - 3600000, endedAt: end });
  // Never on a week's first day: the hour before now is then in this week, whatever the hour.
  store.updatePreferences({ weekStart: new Date(now).getDay() === 0 ? 1 : 0 });
  record(quote.id, now - 60000);
  record(contract.id, now - 7 * 86400000);
  store.completeTask(quote.id, true);
  store.close();
  const app = await electron.launch({
    args: [path.resolve('.')],
    env: { ...process.env, FOCUSDESK_TEST: '1', FOCUSDESK_DATA_DIR: dir },
  });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: '통계', exact: true }).click();
    const open = () => page.getByRole('button', { name: '주간보고 초안', exact: true }).click();
    await open();
    const dialog = page.getByRole('dialog', { name: '주간보고 초안' }),
      text = dialog.getByRole('textbox', { name: '주간보고 내용' }),
      time = dialog.getByRole('checkbox', { name: '걸린 시간 보이기' }),
      week = (name) => dialog.getByRole('button', { name, exact: true }),
      clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText());
    await expect(week('이번 주')).toHaveAttribute('aria-pressed', 'true');
    await expect(text).toHaveValue(/^주간보고 .+\n\n\[밤식빵 납품\]\n한 일\n- 견적 정리$/);
    await week('지난주').click();
    await expect(text).toHaveValue(/\n진행 중\n- 계약서 검토$/);
    await time.check();
    await expect(text).toHaveValue(/ · 1시간\n\n\[밤식빵 납품\] 1시간\n.*\n- 계약서 검토 · 1시간$/);
    // Put right by hand, and copied just as it reads.
    const mine = `${await text.inputValue()}\n- 전화 응대`;
    await text.fill(mine);
    await dialog.getByRole('button', { name: '복사', exact: true }).click();
    await expect(page.getByText('주간보고를 복사했어요.')).toBeVisible();
    // On Windows the clipboard may write its line ends its own way.
    expect((await clipboard()).replaceAll('\r\n', '\n')).toBe(mine);
    // The report made anew leaves a way back to what was written.
    const back = dialog.getByRole('button', { name: '고친 글로 되돌리기' });
    await time.uncheck();
    await expect(text).toHaveValue(/- 계약서 검토$/);
    await back.click();
    await expect(text).toHaveValue(mine);
    await expect(time).toBeChecked();
    await expect(back).toHaveCount(0);
    await week('이번 주').click();
    await expect(text).toHaveValue(/- 견적 정리 · 1시간$/);
    await back.click();
    await expect(week('지난주')).toHaveAttribute('aria-pressed', 'true');
    await expect(text).toHaveValue(mine);
    // Closed and opened again it is still there, until it is thrown away. Found by its name, too.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox', { name: '무엇이든 찾기' }).fill('주간보고');
    await page.getByRole('option', { name: '주간보고 초안' }).click();
    await week('지난주').click();
    await expect(text).toHaveValue(mine);
    await dialog.getByRole('button', { name: '지우고 처음부터' }).click();
    await expect(text).toHaveValue(/- 계약서 검토$/);
    await expect(time).not.toBeChecked();
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
