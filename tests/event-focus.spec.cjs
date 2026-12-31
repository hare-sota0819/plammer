// Focus on an event, in the window: what the timer stands ready for, what it says before the event
// has begun, and that what it records is when it was begun and ended, not the calendar's hours.
const { test, expect, _electron: electron } = require('@playwright/test');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { Store } = require('../electron/store.cjs');

const MINUTE = 60000;

test('the timer is ready for the event about to begin, says so, and records what happened', async () => {
  // It goes by the real clock, and its two classes are to be on one day's page.
  const day = (time) => new Date(time).toDateString();
  test.skip(
    day(Date.now() - 31 * MINUTE) !== day(Date.now() + 67 * MINUTE),
    'around midnight the classes fall on two days',
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plammer-event-focus-')),
    store = new Store(path.join(dir, 'focusdesk.sqlite')),
    // Events begin and end on the minute, as the forms that make them have it.
    now = Math.floor(Date.now() / MINUTE) * MINUTE;
  store.updateProfile(
    { username: 'Test User', goalName: '', goalDate: '' },
    { completeOnboarding: true },
  );
  // A class that is still on by the calendar, and was let out five minutes ago.
  const before = store.addEvent({
      title: '회로이론',
      start: now - 30 * MINUTE,
      end: now + 30 * MINUTE,
    }),
    // And the next one, six minutes ahead.
    next = store.addEvent({
      title: '공학수학',
      start: now + 6 * MINUTE,
      end: now + 66 * MINUTE,
      color: '#ca6983',
    });
  store.addManualSession({
    taskId: store.ensureSubject(store.subjectInput(before)).id,
    startedAt: now - 25 * MINUTE,
    endedAt: now - 5 * MINUTE,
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
      state = () => page.evaluate(() => window.focusdesk.command('snapshot'));

    // Not the class that was let go, and not as if the next had begun.
    await expect(bar.locator('.bar-open b')).toHaveText('공학수학');
    await expect(bar.locator('.bar-open small')).toHaveText(/[1-6]분 뒤 시작 · .*에 끝나요/);
    await expect(bar).not.toContainText('지금 일정');
    await expect(page.locator('.day-item.ready')).toHaveCount(1);
    await expect(page.locator('.day-item.ready')).toContainText('공학수학');

    // Begun now, it is that event's, from now and until the event is over.
    await bar.getByRole('button', { name: '시작', exact: true }).click();
    await expect(bar.locator('.bar-open small')).toContainText('집중 중');
    let { timer, subjects } = await state();
    const subject = subjects.find((one) => one.title === '공학수학');
    expect(timer.taskId).toBe(subject.id);
    expect(timer.until).toBe(next.endAt);
    expect(timer.startedAt).toBeLessThan(next.startAt);
    await expect(page.locator('.day-item.live .day-sum')).toContainText('부터');
    // The water is the event's colour.
    const water = bar.locator('.bar-time');
    await expect(water).toHaveClass(/tinted/);
    expect(await water.evaluate((el) => el.style.getPropertyValue('--pc'))).toBe('#ca6983');
    // What the day's time went to is a bar from end to end at once, not a sliver that grows by
    // the quarter of a second.
    const shares = await page
      .locator('.day-meter .made i')
      .evaluateAll((all) => all.map((one) => Number(one.style.flexGrow)));
    expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 5);

    // Ended by hand: the record is from the press to the press.
    await page.waitForTimeout(1200);
    await bar.getByRole('button', { name: '세션 종료' }).click();
    const slip = page.locator('.slip');
    await expect(slip).toBeVisible();
    // Fed out in one go.
    expect(await slip.evaluate((el) => getComputedStyle(el).animationTimingFunction)).not.toContain(
      'steps',
    );
    const [record] = (await state()).sessions;
    expect(record.taskId).toBe(subject.id);
    expect(record.startedAt).toBe(timer.startedAt);
    expect(record.endedAt).toBeLessThan(next.startAt);
    expect(record.endedAt - record.startedAt).toBeLessThan(MINUTE);
    await slip.getByRole('button', { name: '닫기' }).click();

    // A moment like that was a slip of the hand: the timer is still ready for the event, and the
    // mini timer's button begins what the window's would.
    await expect(bar.locator('.bar-open b')).toHaveText('공학수학');
    await page.evaluate(() => window.focusdesk.command('timer:bare'));
    ({ timer } = await state());
    expect([timer.taskId, timer.until, timer.mode]).toEqual([subject.id, next.endAt, 'free']);
    // The computer going to sleep does not stop a class: it ends when the calendar says.
    await app.evaluate(({ powerMonitor }) => powerMonitor.emit('suspend'));
    expect((await state()).timer.status).toBe('running');
    await page.evaluate(() => window.focusdesk.command('timer:stop'));
    // Anything else is paused there, as before.
    await page.evaluate(() => window.focusdesk.command('timer:loose', { mode: 'free' }));
    await app.evaluate(({ powerMonitor }) => powerMonitor.emit('suspend'));
    expect((await state()).timer.status).toBe('paused');
    await page.evaluate(() => window.focusdesk.command('timer:stop'));
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
