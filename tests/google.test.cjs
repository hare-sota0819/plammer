const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { GoogleCalendar, eventOf, calendarOf, SCOPES } = require('../electron/google.cjs');
const { Store } = require('../electron/store.cjs');

const calendar = { id: 'me@example.com', title: '내 캘린더' };

test('Google events become timeline blocks; cancelled and declined ones are left out', () => {
  const timed = eventOf(
    {
      id: 'a',
      summary: '실험',
      start: { dateTime: '2026-12-02T10:00:00+09:00' },
      end: { dateTime: '2026-12-02T11:30:00+09:00' },
    },
    calendar,
  );
  assert.deepEqual(timed, {
    id: 'google:me@example.com:a',
    title: '실험',
    start: Date.parse('2026-12-02T01:00:00Z'),
    end: Date.parse('2026-12-02T02:30:00Z'),
    allDay: false,
    calendar: '내 캘린더',
    planId: '',
  });
  // All-day events run from local midnight to local midnight.
  const allDay = eventOf(
    { id: 'b', summary: '주간', start: { date: '2026-12-14' }, end: { date: '2026-12-19' } },
    calendar,
  );
  assert.equal(allDay.allDay, true);
  assert.equal(allDay.start, new Date('2026-12-14T00:00:00').getTime());
  assert.equal(allDay.end, new Date('2026-12-19T00:00:00').getTime());
  assert.equal(
    eventOf({ id: 'c', status: 'cancelled', start: { date: '2026-12-01' } }, calendar),
    null,
  );
  assert.equal(
    eventOf(
      {
        id: 'd',
        start: { dateTime: '2026-12-02T10:00:00Z' },
        end: { dateTime: '2026-12-02T11:00:00Z' },
        attendees: [{ self: true, responseStatus: 'declined' }],
      },
      calendar,
    ),
    null,
  );
  // An event with no title still shows, and one this app made says which plan it came from.
  const plan = eventOf(
    {
      id: 'e',
      start: { dateTime: '2026-12-02T10:00:00Z' },
      end: { dateTime: '2026-12-02T11:00:00Z' },
      extendedProperties: { private: { archivePlanId: 'plan-1' } },
    },
    calendar,
  );
  assert.equal(plan.title, '(제목 없음)');
  assert.equal(plan.planId, 'plan-1');
  assert.equal(eventOf({ id: 'f', start: {}, end: {} }, calendar), null);
});

test('calendars: the name the user gave wins, and only owners and writers take plans', () => {
  assert.deepEqual(
    calendarOf({
      id: 'x',
      summary: '원래 이름',
      summaryOverride: '내가 붙인 이름',
      accessRole: 'reader',
    }),
    { id: 'x', title: '내가 붙인 이름', writable: false, primary: false, selected: false },
  );
  assert.equal(calendarOf({ id: 'y', accessRole: 'writer', selected: true }).writable, true);
  assert.equal(calendarOf({ id: 'z', primary: true, accessRole: 'owner' }).selected, true);
});

test('the app asks Google for the calendar list and for events, nothing broader', () => {
  assert.deepEqual(SCOPES, [
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    'https://www.googleapis.com/auth/calendar.events',
  ]);
});

test('a plan follows its event when that is moved in Google, and only then', async (t) => {
  const store = new Store(':memory:'),
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-google-'));
  t.after(() => {
    store.close();
    fs.rmSync(userData, { recursive: true, force: true });
  });
  const google = new GoogleCalendar(store, { userData, appPath: userData, testing: true });
  const project = store.addProject({ name: 'Test' }),
    task = store.addTask({ projectId: project.id, title: 'Task' });
  const hour = 3600000,
    at = Date.parse('2026-12-02T01:00:00Z');
  google.api = async () => ({ id: 'ev-1' });
  const made = store.addPlan({ taskId: task.id, startAt: at, endAt: at + hour }),
    plan = store.linkPlan(made.id, await google.addPlan(made, task));
  const event = (start, end, more = {}) => ({
      id: 'google:me@example.com:ev-1',
      planId: plan.id,
      start,
      end,
      allDay: false,
      ...more,
    }),
    times = () => {
      const { startAt, endAt } = store.plan(plan.id);
      return [startAt, endAt];
    };
  google.followPlans([event(at, at + hour)]);
  assert.deepEqual(times(), [at, at + hour]);
  // Moved in Google before the app looked for the first time.
  google.followPlans([event(at + hour, at + 3 * hour)]);
  assert.deepEqual(times(), [at + hour, at + 3 * hour]);
  // Moved here while Google was out of reach: the event is the one behind.
  store.movePlan(plan.id, { startAt: at + 5 * hour, endAt: at + 6 * hour });
  google.followPlans([event(at + hour, at + 3 * hour)]);
  google.followPlans([]);
  google.followPlans([event(at + hour, at + 3 * hour)]);
  assert.deepEqual(times(), [at + 5 * hour, at + 6 * hour]);
  // Another event with the plan's mark (a copy, or the one before), a whole day, and a length no
  // plan can have.
  google.followPlans([event(at, at + hour, { id: 'google:me@example.com:ev-0' })]);
  google.followPlans([event(at, at + 24 * hour, { allDay: true })]);
  google.followPlans([event(at, at + 60000)]);
  assert.deepEqual(times(), [at + 5 * hour, at + 6 * hour]);
  google.followPlans([event(at + 7 * hour, at + 8 * hour)]);
  assert.deepEqual(times(), [at + 7 * hour, at + 8 * hour]);
  store.deletePlan(plan.id);
  google.followPlans([event(at, at + hour)]);
  assert.deepEqual(store.getSetting('googlePlanTimes'), {});
});
