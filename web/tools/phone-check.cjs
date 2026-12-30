// What has to hold on a phone in every browser engine: the first line answers to the name, the
// sheets are as tall as what is in them, and nothing sticks out sideways. smoke.cjs runs it in
// Chromium and webkit.cjs in the engine of Safari.
const assert = require('node:assert/strict');

const command = (page, name, payload) =>
  page.evaluate(([n, p]) => window.focusdesk.command(n, p), [name, payload]);

/** It slides in, for as long as the machine takes to draw that; then it stands. */
const settled = (page, selector) =>
  page.waitForFunction((sheet) => {
    const box = [...document.querySelectorAll(sheet)].find((el) => el.getClientRects().length);
    return !!box && box.getAnimations().every((move) => move.playState === 'finished');
  }, selector);

/** How a sheet stands: the room over the screen's bottom, and the emptiness under its last line. */
const standing = (page, selector) =>
  page.evaluate((sheet) => {
    const box = [...document.querySelectorAll(sheet)].find((el) => el.getClientRects().length);
    if (!box) return null;
    const at = box.getBoundingClientRect(),
      boxes = [...box.querySelectorAll('*')]
        .map((el) => el.getBoundingClientRect())
        .filter((rect) => rect.width && rect.height)
        .sort((a, b) => a.top - b.top);
    // The tallest band of the sheet that nothing in it stands on.
    let reached = at.top,
      gap = 0;
    for (const rect of boxes) {
      // A box that only holds others is not something to look at.
      if (rect.height > at.height * 0.6) continue;
      gap = Math.max(gap, rect.top - reached);
      reached = Math.max(reached, rect.bottom);
    }
    return {
      gap: Math.max(gap, Math.min(at.bottom, innerHeight) - reached),
      over: Math.round(innerHeight - at.bottom),
      top: at.top,
    };
  }, selector);

async function check(page, url) {
  await page.goto(url);
  const kept = await page
    .waitForFunction(() => document.documentElement.dataset.storage)
    .then((handle) => handle.jsonValue());
  assert.notEqual(kept, 'failed');
  const wide = async (where) =>
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `${where}: wider than the screen`,
    );

  // The first line asks, and becomes a greeting with the name in it.
  await page.getByRole('heading', { name: '당신은 누구인가요?' }).waitFor();
  await page.getByLabel('이름', { exact: true }).fill('소타');
  await page.getByRole('heading', { name: /^소타님, / }).waitFor();
  await wide('the first page');
  const [word, tail] = await page.evaluate(() =>
    ['.hello-word', '.hello-tail'].map((part) => {
      const { left, right } = document.querySelector(part).getBoundingClientRect();
      return { left, right };
    }),
  );
  assert.ok(word.right <= tail.left + 1, 'the highlighter runs over the next letter');

  await command(page, 'onboarding:done', { username: '소타', goalName: '', goalDate: '' });
  const project = await command(page, 'project:add', { name: '밤식빵', color: '#d1911a' });
  for (const title of ['반죽', '굽기'])
    await command(page, 'task:add', { projectId: project.id, title, notes: '', tags: [] });
  // Where there is no OPFS the database is written out a moment after a change, not with it, and no
  // hand is as quick to reload as this is. smoke.cjs gives it the same time.
  await page.waitForTimeout(2500);
  await page.reload();
  await page.getByRole('navigation', { name: '화면 전환' }).waitFor();
  const sheets = [
    ['.context-menu', () => page.getByRole('button', { name: '추가', exact: true }).click()],
    ['.task-picker', () => page.locator('.bar-open').click()],
    ['.sheet', () => page.locator('.day-jump').click()],
  ];
  for (const [sheet, open] of sheets) {
    await open();
    await settled(page, sheet);
    const at = await standing(page, sheet);
    assert.ok(at, `${sheet} did not open`);
    assert.ok(at.over >= -1 && at.over <= 1, `${sheet} stands ${at.over}px off the bottom`);
    assert.ok(at.top >= 0, `${sheet} is taller than the screen`);
    assert.ok(at.gap <= 72, `${sheet} has ${Math.round(at.gap)}px of nothing in it`);
    await wide(sheet);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }

  // After its last plan the day goes on to midnight, and takes another one there.
  // The page's own midnight: its clock may stand in another zone than this one's.
  const midnight = await page.evaluate(() => new Date().setHours(0, 0, 0, 0)),
    [task] = (await command(page, 'snapshot')).tasks;
  assert.ok(task, 'what was added is gone after a reload');
  await command(page, 'plan:add', {
    taskId: task.id,
    startAt: midnight,
    endAt: midnight + 1800000,
    google: false,
  });
  // In the day's last minutes there is no room left for one.
  if (Date.now() < midnight + 23.5 * 3600000) {
    const rest = page.locator('.pd-gap').last();
    assert.equal(await rest.locator('.to').textContent(), '00:00');
    await rest.locator('.pd-free').click();
    await page.getByRole('dialog', { name: '시간 계획 추가' }).waitFor();
    await wide('a plan for later');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }

  // Another month can be come to, and this one gone back to.
  const go = (name) => page.getByRole('button', { name, exact: true }).click();
  await go('달력');
  const title = () => page.locator('.month-title').textContent();
  const now = await title();
  await go('이전 달');
  assert.notEqual(await title(), now, 'the month did not turn');
  await wide('the calendar');
  await go('이번 달');
  assert.equal(await title(), now);

  // A day of it is pressed for what is on it, and a thing of that is changed where it opens.
  await page.locator('.month-day.today .month-date').click();
  await settled(page, '.day-sheet');
  const at = await standing(page, '.day-sheet');
  assert.ok(at && at.over >= -1 && at.over <= 1, 'the day does not stand on the bottom');
  await wide('a day of the calendar');
  await page.locator('.day-sheet .card-row', { hasText: task.title }).click();
  await page.getByLabel('업무 이름').fill('반죽 치대기');
  await wide('a plan of the calendar');
  await go('저장');
  await page.locator('.day-sheet').waitFor({ state: 'detached' });
  await page.locator('.month-day.today .month-item', { hasText: '반죽' }).waitFor();
  const renamed = (await command(page, 'snapshot')).tasks.find((one) => one.id === task.id);
  assert.equal(renamed.title, '반죽 치대기');

  // An event of one's own, every week, with no account anywhere.
  const tab = (name) =>
    page
      .getByRole('navigation', { name: '화면 전환' })
      .getByRole('button', { name, exact: true })
      .click();
  const state = () => command(page, 'snapshot');
  await go('추가');
  await page.getByRole('menuitem', { name: '새 일정' }).click();
  await settled(page, '.event-modal');
  await page.getByLabel('일정 이름').fill('화학 수업');
  await wide('a new event');
  await go('저장');
  await page.locator('.event-modal').waitFor({ state: 'detached' });
  await page.locator('.month-day.today .month-item', { hasText: '화학 수업' }).waitFor();
  assert.deepEqual(
    (await state()).events.map((event) => event.title),
    ['화학 수업'],
  );
  // Three days by the hour have room beside each other; the month comes back as it was.
  await go('3일');
  await page.locator('.week-block', { hasText: '화학 수업' }).waitFor();
  assert.equal(await page.locator('.week-day').count(), 3);
  await wide('three days');
  await go('월');

  // What is found is found from one place, and what is deleted waits to be had back.
  const other = (await state()).tasks.find((one) => one.id !== task.id);
  await tab('더보기');
  await page.getByRole('button', { name: '찾기' }).click();
  await page.getByRole('combobox', { name: '무엇이든 찾기' }).fill(other.title);
  await page.getByRole('option', { name: other.title }).first().waitFor();
  await wide('the finder');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await command(page, 'task:delete', { id: other.id });
  assert.ok(!(await state()).tasks.some((one) => one.id === other.id));
  await page.getByRole('button', { name: '아카이브' }).click();
  await page.locator('.trash li', { hasText: other.title }).waitFor();
  await wide('the archive');
  await page
    .locator('.trash li', { hasText: other.title })
    .getByRole('button', { name: '되살리기' })
    .click();
  await page.locator('.trash li', { hasText: other.title }).waitFor({ state: 'detached' });
  assert.ok((await state()).tasks.some((one) => one.id === other.id));

  // Time is measured with nothing chosen, and told what it was when it is over. The event made
  // above begins on the next hour, and in the ten minutes before that the bar would start it
  // instead: it is put away first, so that this goes the same way at any minute.
  for (const { id } of (await state()).events)
    await command(page, 'event:delete', { id: /^own:/.test(id) ? id : `own:${id}` });
  await tab('오늘');
  await page.locator('.timer-bar').getByRole('button', { name: '시작', exact: true }).click();
  await page.getByText('무엇을 하나요?').click();
  await settled(page, '.timer-bar.open');
  await page.getByRole('button', { name: '무엇을 하고 있나요?' }).waitFor();
  await wide('a timer without a name');
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: '세션 종료' }).click();
  await page.getByRole('button', { name: '무엇을 했나요?' }).click();
  await settled(page, '.name-picker');
  await wide('what it was');
  await page.getByRole('combobox', { name: '무엇을 했나요?' }).fill('전화 회의');
  await page.getByRole('option', { name: /전화 회의.*새 업무로/ }).click();
  await page.locator('.slip header', { hasText: '전화 회의' }).waitFor();
  await page.locator('.pd-row', { hasText: '전화 회의' }).waitFor();
  const told = await state();
  assert.equal(told.tasks.find((one) => one.id === told.sessions[0].taskId)?.title, '전화 회의');
  await page.locator('.slip').getByRole('button', { name: '닫기' }).click();

  // A list to choose from is looked at and closed again, and everything is still there.
  await go('추가');
  await page.getByRole('menuitem', { name: '새 업무' }).click();
  await settled(page, '.modal');
  await page
    .getByRole('button', { name: /^프로젝트/ })
    .last()
    .click();
  await settled(page, '.pick-sheet');
  await wide('a list to choose from');
  await page.keyboard.press('Escape');
  await page.locator('.pick-sheet').waitFor({ state: 'detached' });
  await go('취소');
  await page.locator('.modal').waitFor({ state: 'detached' });
  await page.getByRole('navigation', { name: '화면 전환' }).waitFor();

  // Another workspace starts empty, and the first is as it was left.
  const before = await state();
  await command(page, 'space:add', { name: '겨울방학' });
  await page.waitForTimeout(500);
  assert.deepEqual((await state()).tasks, []);
  await command(page, 'space:open', { id: before.spaces.current });
  await page.waitForTimeout(500);
  const back = await state();
  assert.deepEqual(
    [back.tasks.length, back.events.length, back.spaces.list.length],
    [before.tasks.length, before.events.length, 2],
  );
}

module.exports = { check };
