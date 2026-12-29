// Events of the app's own, repeats, the trash, taking back and the rest of what a planner is
// expected to do, each done with the mouse and the keys in the real window. No Google anywhere.
const { test, expect, _electron: electron } = require('@playwright/test');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { Store } = require('../electron/store.cjs');

const isMac = process.platform === 'darwin',
  mod = isMac ? 'Meta' : 'Control',
  DAY = 86400000;
const pad = (value) => String(value).padStart(2, '0');
const keyOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** A day of next month: all of them are ahead, and on one page. */
const next = (day, hour = 0, minute = 0) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, day, hour, minute);
};

async function open(prepare) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plammer-planner-')),
    store = new Store(path.join(dir, 'focusdesk.sqlite'));
  store.updateProfile({ username: 'Test User' }, { completeOnboarding: true });
  const project = store.addProject({ name: '회로이론', color: '#4f83cc' }),
    other = store.addProject({ name: '밤식빵 가게', color: '#d98a1e' });
  const made = prepare?.(store, project, other);
  store.close();
  const app = await electron.launch({
    args: [path.resolve('.')],
    env: { ...process.env, FOCUSDESK_TEST: '1', FOCUSDESK_DATA_DIR: dir },
  });
  const win = await app.firstWindow(),
    errors = [];
  win.on('pageerror', (error) => errors.push(error.message));
  await win.waitForLoadState('domcontentloaded');
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1280, 860),
  );
  await expect(win.getByRole('heading', { name: /^\d+월 \d+일/ })).toBeVisible();
  const command = (name, payload) =>
    win.evaluate(([name, payload]) => window.focusdesk.command(name, payload), [name, payload]);
  return {
    app,
    win,
    errors,
    made,
    command,
    snapshot: () => command('snapshot'),
    toast: win.locator('.toast'),
    key: (keys) => win.keyboard.press(keys),
    async close() {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
/** Keys go to a window that is open, so what comes next waits until it has closed. */
const closed = (win) => expect(win.getByRole('dialog')).toHaveCount(0);
const undo = (toast) => toast.getByRole('button', { name: '되돌리기' }).click();

test('events without Google: made on an empty day, over several, every week, copied, deleted and had back', async () => {
  const app = await open(),
    { win, key, toast, snapshot } = app;
  try {
    await key(`${mod}+2`);
    await win.getByRole('button', { name: '다음 달' }).click();
    const cell = (day) => win.locator(`.month-day[data-day="${keyOf(next(day))}"]`),
      item = (day, name) => cell(day).locator('.month-item', { hasText: name }),
      card = win.locator('.day-card.held');
    // An empty day pressed asks for a name; Enter keeps it.
    await cell(8).click({ position: { x: 60, y: 60 } });
    await expect(card.getByLabel('일정 이름')).toBeFocused();
    await win.keyboard.type('치과');
    await card.getByLabel('시작 시각').fill('오후 3시');
    await key('Enter');
    await card.getByLabel('장소', { exact: true }).fill('학교 앞');
    await card.getByRole('button', { name: '저장' }).click();
    await expect(item(8, '치과')).toBeVisible();
    let { events } = await snapshot();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ title: '치과', place: '학교 앞' });
    // Drawn over days, it lies across them.
    const [from, to] = [await cell(13).boundingBox(), await cell(15).boundingBox()];
    if (from.y === to.y) {
      await win.mouse.move(from.x + 40, from.y + 60);
      await win.mouse.down();
      await win.mouse.move(to.x + 40, to.y + 60, { steps: 8 });
      await win.mouse.up();
      await win.keyboard.type('시험 기간');
      await card.getByRole('button', { name: '저장' }).click();
      await expect.poll(async () => (await snapshot()).events.length).toBe(2);
      const trip = (await snapshot()).events.find((one) => one.title === '시험 기간');
      expect(trip.allDay).toBe(true);
      expect(Math.round((trip.endAt - trip.startAt) / DAY)).toBe(3);
    }
    // Every week, from the list of ways to repeat.
    await cell(5).click({ position: { x: 60, y: 60 } });
    await win.keyboard.type('화학 수업');
    await card.getByRole('combobox', { name: '반복' }).selectOption({ index: 3 });
    await card.getByRole('button', { name: '저장' }).click();
    await expect(item(5, '화학 수업')).toBeVisible();
    await expect(item(12, '화학 수업')).toBeVisible();
    await expect(item(19, '화학 수업')).toBeVisible();
    // One of them is taken away, the others stay; and it is had back.
    await item(12, '화학 수업').click();
    await card.getByRole('button', { name: '삭제', exact: true }).click();
    await card.getByRole('button', { name: '이 일정만' }).click();
    await expect(item(12, '화학 수업')).toHaveCount(0);
    await expect(item(19, '화학 수업')).toBeVisible();
    await closed(win);
    await key(`${mod}+z`);
    await expect(item(12, '화학 수업')).toBeVisible();
    await key(`${mod}+Shift+z`);
    await expect(item(12, '화학 수업')).toHaveCount(0);
    // From a day on, another hour: what was before stays as it was.
    await item(19, '화학 수업').click();
    await card.getByLabel('시작 시각').fill('16:00');
    await key('Enter');
    await card.getByRole('button', { name: '저장' }).click();
    await card.getByRole('button', { name: '이 일정과 이후 모두' }).click();
    await expect(item(26, '화학 수업')).toBeVisible();
    await expect
      .poll(async () => (await snapshot()).events.filter((one) => one.title === '화학 수업').length)
      .toBe(2);
    // Carried with Alt held, a second one is made; the menu deletes it.
    await item(8, '치과').hover();
    const box = await cell(9).boundingBox();
    await win.mouse.down();
    await win.mouse.move(box.x + 40, box.y + 70, { steps: 8 });
    await win.keyboard.down('Alt');
    await win.mouse.up();
    await win.keyboard.up('Alt');
    await expect(item(8, '치과')).toBeVisible();
    await expect(item(9, '치과')).toBeVisible();
    await item(9, '치과').click({ button: 'right' });
    await win.getByRole('menuitem', { name: '일정 삭제' }).click();
    await expect(item(9, '치과')).toHaveCount(0);
    await expect(toast).toContainText('일정을 삭제했어요.');
    // It waits in the archive for thirty days.
    await key(`${mod}+5`);
    const gone = win.locator('.trash li', { hasText: '치과' });
    await expect(gone).toHaveCount(1);
    await gone.getByRole('button', { name: '되살리기' }).click();
    // The calendar is as it was left, on that month.
    await key(`${mod}+2`);
    await expect(item(9, '치과')).toBeVisible();
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('a week by the hour: drawn, carried, made longer, and tasks dropped on it', async () => {
  test.skip(isMac, 'Time plans are made in Apple’s calendar on a Mac');
  const app = await open((store, project) =>
      store.addTask({ projectId: project.id, title: 'RLC 과제' }),
    ),
    { win, key, snapshot, toast } = app;
  try {
    await key(`${mod}+2`);
    await win.getByRole('button', { name: '주', exact: true }).click();
    await win.getByRole('button', { name: /^다음/ }).first().click();
    const grid = win.locator('.week-grid'),
      scroll = win.locator('.week-scroll'),
      card = win.locator('.day-card.held');
    const across = async (column) => {
      const box = await grid.boundingBox();
      return box.x + (box.width * (column + 0.5)) / 7;
    };
    const top = (await scroll.boundingBox()).y;
    await win.mouse.move(await across(2), top + 160);
    await win.mouse.down();
    await win.mouse.move(await across(2), top + 260, { steps: 6 });
    await win.mouse.up();
    await win.keyboard.type('조별 회의');
    await card.getByRole('button', { name: '저장' }).click();
    await expect.poll(async () => (await snapshot()).events.length).toBe(1);
    const first = (await snapshot()).events[0];
    expect(first.endAt - first.startAt).toBeGreaterThanOrEqual(30 * 60000);
    // To the next day at the same height: only the day changes.
    const block = win.locator('.week-block:not(.riding)', { hasText: '조별 회의' }),
      at = await block.boundingBox();
    await win.mouse.move(at.x + 20, at.y + 14);
    await win.mouse.down();
    await win.mouse.move(at.x + 20 + (await across(3)) - (await across(2)), at.y + 14, {
      steps: 8,
    });
    await win.mouse.up();
    await expect.poll(async () => (await snapshot()).events[0].startAt - first.startAt).toBe(DAY);
    // A task from the list is an hour of the day it is dropped on.
    await win.locator('.unscheduled li', { hasText: 'RLC 과제' }).dragTo(scroll, {
      targetPosition: { x: (await across(4)) - (await scroll.boundingBox()).x, y: 200 },
    });
    await expect.poll(async () => (await snapshot()).plans.length).toBe(1);
    const plan = (await snapshot()).plans[0];
    expect(plan.endAt - plan.startAt).toBe(3600000);
    await undo(toast);
    await expect.poll(async () => (await snapshot()).plans.length).toBe(0);
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('tasks: every week, deleted and had back, several at once, to another project, and a project deleted whole', async () => {
  const app = await open((store, project, other) => {
      const due = keyOf(next(4));
      return [
        store.addTask({ projectId: project.id, title: '주간 보고서', dueDate: due }),
        store.addTask({ projectId: project.id, title: '실험 정리' }),
        store.addTask({ projectId: other.id, title: '원가표' }),
        store.addTask({ projectId: other.id, title: '납품 전화' }),
      ];
    }),
    { win, key, toast, snapshot, made } = app;
  const find = async (title) => (await snapshot()).tasks.find((task) => task.title === title);
  try {
    // A task that repeats goes on to its next day when it is done.
    const row = (title) => win.locator('.sidebar .task-tree-row', { hasText: title });
    await row('주간 보고서').click({ button: 'right' });
    await win.getByRole('menuitem', { name: '수정', exact: true }).click();
    const form = win.getByRole('dialog', { name: '업무 수정' });
    await form.getByRole('combobox', { name: '반복' }).selectOption({ index: 3 });
    await form.getByLabel('마감 시각').fill('18:00');
    await key('Enter');
    await form.getByRole('button', { name: '저장', exact: true }).click();
    await expect(form).toHaveCount(0);
    await row('주간 보고서').click({ button: 'right' });
    await win.getByRole('menuitem', { name: '업무 완료' }).click();
    await expect.poll(async () => (await find('주간 보고서')).dueDate).toBe(keyOf(next(11)));
    expect((await find('주간 보고서')).completed).toBe(false);
    await undo(toast);
    await expect.poll(async () => (await find('주간 보고서')).dueDate).toBe(keyOf(next(4)));
    // Deleted from its menu, had back by the note and by the keys.
    await row('실험 정리').click({ button: 'right' });
    await win.getByRole('menuitem', { name: '삭제', exact: true }).click();
    await expect(row('실험 정리')).toHaveCount(0);
    await undo(toast);
    await expect(row('실험 정리')).toBeVisible();
    // Carried onto another project's name, it is that project's.
    await row('실험 정리').dragTo(win.locator('.sidebar .project-row', { hasText: '밤식빵 가게' }));
    await expect.poll(async () => (await find('실험 정리')).projectId).toBe(made[2].projectId);
    await key(`${mod}+z`);
    await expect.poll(async () => (await find('실험 정리')).projectId).toBe(made[0].projectId);
    // Several at once.
    await key(`${mod}+3`);
    const cards = win.locator('.task-card-main');
    await cards.filter({ hasText: '원가표' }).click({ modifiers: ['ControlOrMeta'] });
    await cards.filter({ hasText: '납품 전화' }).click({ modifiers: ['ControlOrMeta'] });
    const bar = win.locator('.pick-bar');
    await expect(bar).toContainText('2');
    await bar.getByRole('button', { name: '삭제' }).click();
    await expect.poll(async () => (await snapshot()).tasks.length).toBe(2);
    await undo(toast);
    await expect.poll(async () => (await snapshot()).tasks.length).toBe(4);
    // A project is asked about, goes with everything in it, and comes back with everything.
    await win
      .locator('.sidebar .project-row', { hasText: '밤식빵 가게' })
      .click({ button: 'right' });
    await win.getByRole('menuitem', { name: '프로젝트 삭제' }).click();
    await win.getByRole('dialog').getByRole('button', { name: '삭제', exact: true }).click();
    await expect.poll(async () => (await snapshot()).tasks.length).toBe(2);
    await closed(win);
    await key(`${mod}+5`);
    const gone = win.locator('.trash li', { hasText: '밤식빵 가게' });
    await gone.getByRole('button', { name: '되살리기' }).click();
    await expect.poll(async () => (await snapshot()).tasks.length).toBe(4);
    expect((await find('원가표')).id).toBe(made[2].id);
    // Copied whole.
    await win
      .locator('.sidebar .project-row', { hasText: '밤식빵 가게' })
      .click({ button: 'right' });
    await win.getByRole('menuitem', { name: '프로젝트 복제' }).click();
    await expect.poll(async () => (await snapshot()).projects.length).toBe(3);
    await expect.poll(async () => (await snapshot()).tasks.length).toBe(6);
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('plans repeat and are copied, a session stopped by mistake goes on, and the keys find their way', async () => {
  test.skip(isMac, 'Time plans are made in Apple’s calendar on a Mac');
  const app = await open((store, project) =>
      store.addTask({ projectId: project.id, title: '영어 단어' }),
    ),
    { win, key, toast, snapshot, command, made } = app;
  try {
    // Every day at nine, from tomorrow.
    await win.getByRole('button', { name: '다음 날', exact: true }).click();
    await win.getByRole('button', { name: '시간 계획', exact: true }).click();
    const form = win.getByRole('dialog', { name: '시간 계획 추가' });
    await form.getByLabel('시작 시각').fill('09:00');
    await key('Enter');
    await form.getByRole('combobox', { name: '반복' }).selectOption({ index: 1 });
    await form.getByRole('button', { name: '계획 저장' }).click();
    const plan = win.locator('.day-item.plan', { hasText: '영어 단어' });
    await expect(plan).toBeVisible();
    await closed(win);
    await key('ArrowRight');
    await expect(plan).toBeVisible();
    // Its length is changed from its menu, for that day.
    await plan.locator('.day-open').click({ button: 'right' });
    await win.getByRole('menuitem', { name: /^길이/ }).hover();
    await win.getByRole('menuitemradio', { name: '30분', exact: true }).click();
    await expect(plan).toContainText('09:00 – 09:30');
    await undo(toast);
    await expect(plan).toContainText('09:00 – 10:00');
    // Away from the day and back again.
    await key('t');
    await expect(win.locator('.day-week button.today')).toHaveAttribute('aria-pressed', 'true');
    await key(isMac ? 'Meta+[' : 'Alt+ArrowLeft');
    await expect(win.locator('.day-week button.today[aria-pressed="true"]')).toHaveCount(0);
    await key('t');
    // Stopped too soon: the same session goes on.
    await command('timer:start', { taskId: made.id, mode: 'free' });
    await win.waitForTimeout(1200);
    await command('timer:stop');
    await win.getByRole('button', { name: '이어서 재기' }).click();
    await expect.poll(async () => (await snapshot()).timer?.status).toBe('running');
    expect((await snapshot()).sessions).toHaveLength(0);
    await command('timer:stop');
    // The search of a day goes for its records too.
    const records = win.locator('.day-record');
    await expect(records).toHaveCount(1);
    await win.getByLabel('업무 검색').fill('화학');
    await expect(records).toHaveCount(0);
    await win.getByLabel('업무 검색').fill('영어');
    await expect(records).toHaveCount(1);
    await win.getByLabel('업무 검색').fill('');
    // Found from anywhere, a day as well as a thing.
    await key(`${mod}+k`);
    const finder = win.getByRole('dialog', { name: '찾기' });
    await win.keyboard.type('영어');
    await expect(finder.getByRole('option').first()).toContainText('영어 단어');
    await key('Escape');
    await closed(win);
    await key(`${mod}+/`);
    await expect(win.getByRole('dialog', { name: /단축키/ })).toContainText('되돌리기');
    await key('Escape');
    await closed(win);
    // Larger writing, and back to what it was.
    const wide = await win.evaluate(() => innerWidth);
    await key(`${mod}+Equal`);
    await expect.poll(() => win.evaluate(() => innerWidth)).toBeLessThan(wide);
    await key(`${mod}+0`);
    await expect.poll(() => win.evaluate(() => innerWidth)).toBe(wide);
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});
