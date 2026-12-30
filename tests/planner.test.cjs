// The small rules under the planner's screens: days and times as they are typed, what was planned
// against what was done, the goal a day had, and several Google accounts read as one.
const test = require('node:test');
const assert = require('node:assert/strict');
const { GoogleAccounts } = require('../electron/google-accounts.cjs');
const brand = require('../electron/brand.cjs');
Object.assign(globalThis, {
  __APP_NAME__: brand.name,
  __APP_FILE__: brand.file,
  __APP_WEB__: brand.web,
});

test('a day is read the way it is written down', async () => {
  const { readDay } = await import('../src/read-day.ts');
  // A Tuesday at the end of a year.
  const read = (text) => readDay(text, '2026-12-29');
  for (const [text, day] of [
    ['오늘', '2026-12-29'],
    ['내일', '2026-12-30'],
    ['3일 뒤', '2027-01-01'],
    ['2주 후', '2027-01-12'],
    ['+5', '2027-01-03'],
    ['금', '2027-01-01'],
    ['다음 주', '2027-01-04'],
    ['다음 주 수', '2027-01-06'],
    ['이번 주 목요일', '2026-12-31'],
    // Without a year it is the nearest ahead, or one just gone by.
    ['1/12', '2027-01-12'],
    ['12.20', '2026-12-20'],
    ['3월 5일', '2027-03-05'],
    ['0305', '2027-03-05'],
    ['31일', '2026-12-31'],
    ['5', '2027-01-05'],
    ['2028-02-29', '2028-02-29'],
    ['12월 29일 (화)', '2026-12-29'],
    // No such day, or no day at all.
    ['2027-02-29', ''],
    ['13/40', ''],
    ['밤식빵', ''],
    ['', ''],
  ])
    assert.equal(read(text), day, text);
});

test('what was planned is held against what was done on the same day, whatever the hour', async () => {
  const { keptPlans, goalOn } = await import('../src/statistics.ts');
  const at = (day, hour) => new Date(2026, 11, day, hour).getTime(),
    session = (taskId, day, from, to) => ({
      taskId,
      seconds: (to - from) * 3600,
      startedAt: at(day, from),
      endedAt: at(day, to),
      segments: [{ start: at(day, from), end: at(day, to) }],
    }),
    plan = (taskId, day, from, to) => ({ taskId, startAt: at(day, from), endAt: at(day, to) });
  const source = {
    tasks: [
      { id: 'a', projectId: 'p' },
      { id: 'b', projectId: 'q' },
    ],
    plans: [
      plan('a', 1, 9, 11),
      plan('b', 1, 14, 15),
      plan('a', 2, 9, 10),
      // Still ahead, it is nobody's failure yet.
      plan('a', 3, 9, 10),
    ],
    sessions: [
      // In the evening instead of the morning: it counts.
      session('a', 1, 20, 21),
      // Not planned on this day.
      session('b', 2, 10, 13),
    ],
  };
  const kept = keptPlans(source, '2026-12-01', '2026-12-07', at(3, 8));
  assert.deepEqual([kept.planned, kept.done, kept.other], [4 * 3600, 3600, 3 * 3600]);

  // A day keeps the goal that stood on it; before there was a log, the one there is now.
  const settings = { dailyGoalType: 'time', dailyGoalTarget: 300, dailyGoalMin: 60 },
    log = [
      { from: '2026-12-01', type: 'time', target: 60, min: 0 },
      { from: '2026-12-05', type: 'sessions', target: 4, min: 1 },
    ];
  assert.equal(goalOn(settings, log, '2026-12-03').dailyGoalTarget, 60);
  assert.equal(goalOn(settings, log, '2026-12-05').dailyGoalType, 'sessions');
  assert.equal(goalOn(settings, [], '2026-12-05').dailyGoalTarget, 300);
});

test('several Google accounts are read as one, and an event with guests never leaves its own', async () => {
  const event = (id) => ({ id, title: id, start: 1, end: 2 });
  const account = (slot, name, calendars, events, raw) => ({
    slot,
    raw: new Map(raw),
    state: { connected: true, account: name, calendars, error: null },
    enabled: () => true,
    publicState() {
      return {
        connected: true,
        account: name,
        calendars,
        events,
        range: { start: slot, end: 10 - slot },
        lastSync: 100 * slot,
        error: null,
        busy: false,
        waiting: false,
      };
    },
    made: [],
    gone: [],
    async wholeOf(id) {
      return { title: id };
    },
    async createEvent(input) {
      this.made.push(input);
      return { id: 'new' };
    },
    deleteEvent({ id, notify }) {
      assert.equal(notify, false);
      this.gone.push(id);
      return { held: { id } };
    },
    async carryOut() {},
  });
  const shared = { id: 'club', title: '동아리', writable: false },
    accounts = new GoogleAccounts({}, { userData: '/nowhere', appPath: '/nowhere' });
  const school = account(
      1,
      'school@example.com',
      [{ id: 'school', title: 'school', writable: true, primary: true }, shared],
      [event('x'), event('both')],
      [
        ['x', {}],
        ['met', { attendees: [{ email: 'kim@example.com' }] }],
      ],
    ),
    own = account(
      2,
      'own@example.com',
      [
        { id: 'own', title: 'own', writable: true, primary: true },
        { ...shared, writable: true },
      ],
      [event('both'), event('y')],
      [['y', {}]],
    );
  accounts.accounts = [school, own];

  const state = accounts.publicState();
  assert.deepEqual(
    state.events.map((one) => one.id),
    ['x', 'both', 'y'],
  );
  assert.deepEqual(
    state.calendars.map(({ id, primary, own, slot }) => [id, !!primary, !!own, slot]),
    [
      ['school', true, true, 1],
      ['club', false, false, 1],
      ['own', false, true, 2],
    ],
  );
  // Only what both have been read for counts as read.
  assert.deepEqual([state.range, state.lastSync], [{ start: 2, end: 8 }, 100]);
  assert.equal(accounts.of('y'), own);
  // A calendar two of them see is written to through the one that may.
  assert.equal(accounts.holder('club'), own);

  await accounts.moveEvent('x', 'own');
  assert.deepEqual(own.made, [{ title: 'x', calendarId: 'own' }]);
  assert.deepEqual(school.gone, ['x']);
  await assert.rejects(accounts.moveEvent('met', 'own'), /손님이 있는 일정/);
  assert.deepEqual([own.made.length, school.gone.length], [1, 1]);
});
