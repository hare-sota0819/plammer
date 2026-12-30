const { test, expect, _electron: electron } = require('@playwright/test');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { Store } = require('../electron/store.cjs');

test('time is measured with nothing chosen, named afterwards, split and put back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plammer-loose-')),
    store = new Store(path.join(dir, 'focusdesk.sqlite'));
  store.updateProfile(
    { username: 'Test User', goalName: '', goalDate: '' },
    { completeOnboarding: true },
  );
  const { id: projectId } = store.addProject({ name: '밤식빵 납품', color: '#d79127' });
  store.addTask({ projectId, title: '견적 정리', tags: [] });
  // An hour of the day before that nobody has said the purpose of.
  const noon = new Date();
  noon.setDate(noon.getDate() - 1);
  noon.setHours(12, 0, 0, 0);
  store.addManualSession({
    taskId: store.ensureLoose().id,
    startedAt: +noon,
    endedAt: +noon + 3600000,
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
    const bar = page.locator('.timer-bar'),
      state = () => page.evaluate(() => window.focusdesk.command('snapshot')),
      asks = (name) => page.getByRole('combobox', { name });
    await expect(bar.getByText('업무를 고르거나 바로 시작해요')).toBeVisible();
    await bar.getByRole('button', { name: '시작', exact: true }).click();
    await expect(bar.getByText('무엇을 하고 있나요?')).toBeVisible();
    // Told while it runs, and taken back.
    await bar.getByText('무엇을 하고 있나요?').click();
    await expect(asks('무엇을 하고 있나요?')).toBeFocused();
    await asks('무엇을 하고 있나요?').fill('견적');
    await page.keyboard.press('Enter');
    await expect(bar.locator('.bar-open')).toContainText('견적 정리');
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(bar.getByText('무엇을 하고 있나요?')).toBeVisible();
    await page.waitForTimeout(300);
    await bar.getByRole('button', { name: '세션 종료' }).click();

    // The slip waits for an answer, and is an ordinary one after it.
    const slip = page.locator('.slip');
    await expect(slip.getByRole('button', { name: '나중에' })).toBeVisible();
    await expect(page.getByRole('button', { name: '이름 없는 기록 1개' })).toBeVisible();
    await slip.getByRole('button', { name: '무엇을 했나요?' }).click();
    await asks('무엇을 했나요?').fill('전화 회의');
    const made = page.getByRole('option', { name: /‘전화 회의’.*새 업무로/ });
    await expect(made).toHaveAttribute('aria-selected', 'true');
    // The project it goes in is chosen from the same list.
    await page.keyboard.press('ArrowRight');
    await page.getByRole('option', { name: '밤식빵 납품' }).click();
    await expect(page.getByRole('button', { name: '프로젝트: 밤식빵 납품' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(slip.locator('header')).toContainText('전화 회의');
    await expect(slip.locator('header')).toContainText('밤식빵 납품');
    await expect(slip.getByRole('button', { name: '닫기' })).toBeVisible();
    await expect(page.locator('.day-item', { hasText: '전화 회의' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^이름 없는 기록/ })).toHaveCount(0);
    await slip.getByRole('button', { name: '닫기' }).click();

    // In the statistics by its own name; and it is no project or task anywhere.
    await page.getByRole('button', { name: '통계', exact: true }).click();
    const shares = page.getByRole('region', { name: '프로젝트별' });
    await expect(shares.locator('.stats-row.unnamed')).toHaveText(/이름 없는 집중.*1시간/);
    await expect(shares.getByText('일정', { exact: true })).toHaveCount(0);
    await expect(page.locator('.sidebar')).not.toContainText('이름 없는 집중');

    // The hour of yesterday becomes two, then one again.
    await page.getByRole('button', { name: '오늘', exact: true }).first().click();
    await page.getByRole('button', { name: '이전 날' }).click();
    const blank = page.locator('.day-item.unnamed');
    await expect(blank).toHaveCount(1);
    await blank.locator('.day-open').scrollIntoViewIfNeeded();
    await blank.locator('.day-open').click({ button: 'right' });
    await expect(page.getByRole('menuitem').first()).toHaveText('이름 붙이기');
    await page.getByRole('menuitem', { name: '둘로 나누기' }).click();
    const form = page.getByRole('dialog', { name: '기록 나누기' }),
      at = form.getByRole('textbox', { name: '나누는 시각' });
    await expect(at).toHaveValue('12:30');
    await at.fill('13:30');
    await at.press('Enter');
    await expect(form.getByRole('button', { name: '둘로 나누기' })).toBeDisabled();
    await at.fill('12:20');
    await at.press('Enter');
    await expect(form.locator('li')).toHaveText([/20분$/, /40분$/]);
    await form.getByRole('button', { name: '둘로 나누기' }).click();
    await expect(blank).toHaveCount(2);
    await page.getByRole('button', { name: '되돌리기' }).click();
    await expect(blank).toHaveCount(1);

    // From its form too: what it was is one field, and saved with the rest.
    await page.getByRole('button', { name: /집중 기록 수정$/ }).click();
    const edit = page.getByRole('dialog', { name: '집중 기록 수정' });
    await expect(edit.getByRole('button', { name: '둘로 나누기' })).toBeEnabled();
    await edit.getByRole('button', { name: '무엇을 했나요?' }).click();
    await asks('무엇을 했나요?').fill('견적');
    await page.keyboard.press('Enter');
    await expect(edit.locator('.name-field')).toContainText('견적 정리');
    await edit.getByRole('button', { name: '기록 저장' }).click();
    await expect(blank).toHaveCount(0);
    const { sessions, tasks } = await state();
    expect(sessions.map((one) => tasks.find((task) => task.id === one.taskId)?.title)).toEqual([
      '전화 회의',
      '견적 정리',
    ]);

    // The mini timer begins one too.
    const [mini] = await Promise.all([
      app.waitForEvent('window'),
      page.evaluate(() => window.focusdesk.command('widget:show')),
    ]);
    await mini.evaluate(() => window.focusdesk.command('widget:menu'));
    expect(await mini.evaluate(() => window.focusdesk.command('test:widget-menu'))).toContain(
      '바로 시작',
    );
    await mini.getByRole('button', { name: '바로 시작' }).click();
    await expect(mini.locator('.mini-task-name')).toHaveText('이름 없는 집중');
    await mini.evaluate(() => window.focusdesk.command('widget:menu'));
    expect(await mini.evaluate(() => window.focusdesk.command('test:widget-menu'))).toContain(
      '일시정지',
    );
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
