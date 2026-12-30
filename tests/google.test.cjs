const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { GoogleCalendar, eventOf, calendarOf, SCOPES } = require('../electron/google.cjs');
const { Store } = require('../electron/store.cjs');
const { startFakeGoogle } = require('./fake-google.cjs');

const calendar = { id: 'me@example.com', title: '내 캘린더', writable: true };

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
    key: 'google:me@example.com:a',
    title: '실험',
    start: Date.parse('2026-12-02T01:00:00Z'),
    end: Date.parse('2026-12-02T02:30:00Z'),
    allDay: false,
    calendar: '내 캘린더',
    calendarId: 'me@example.com',
    planId: '',
    place: '',
    notes: '',
    notesHeld: false,
    color: '',
    ownColor: '',
    calendarColor: '',
    alert: null,
    guests: [],
    repeats: false,
    by: '',
    held: '',
    tag: '',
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
    {
      id: 'x',
      title: '내가 붙인 이름',
      writable: false,
      mine: false,
      primary: false,
      selected: false,
      color: '',
    },
  );
  // Google's API names the colours it drew calendars in before 2018.
  assert.equal(calendarOf({ id: 'x', backgroundColor: '#9fe1e7' }).color, '#039be5');
  assert.equal(calendarOf({ id: 'x', backgroundColor: '#123456' }).color, '#123456');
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

// ---- Changing what is in Google Calendar ----
const ME = 'me@example.com',
  CLUB = 'club@group.calendar.google.com',
  HOLIDAYS = 'holidays@group.v.calendar.google.com';
const HOUR = 3600000,
  noon = new Date();
noon.setDate(noon.getDate() + 3);
noon.setHours(12, 0, 0, 0);
const NOON = noon.getTime(),
  iso = (time) => ({ dateTime: new Date(time).toISOString() }),
  dayOf = (offset) => {
    const date = new Date(noon);
    date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
const self = { email: ME, self: true },
  guest = { email: 'kim@example.com', displayName: '김밤식', responseStatus: 'accepted' };

/** The app's side of Google Calendar, signed in to a stand-in for Google's. */
async function connected(t, events) {
  const fake = await startFakeGoogle({
    calendars: [
      { id: ME, summary: ME, primary: true, accessRole: 'owner', selected: true },
      { id: CLUB, summary: '야구 동아리', accessRole: 'writer', selected: true },
      { id: HOLIDAYS, summary: '휴일', accessRole: 'reader', selected: true },
    ],
    events,
  });
  const store = new Store(':memory:'),
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-google-'));
  Object.assign(process.env, fake.env);
  fake.state.refresh.add('r-test');
  fs.writeFileSync(
    path.join(userData, 'google-token.bin'),
    JSON.stringify({ refreshToken: 'r-test', account: ME }),
  );
  store.setSetting('preferences', { googleEnabled: true });
  const google = new GoogleCalendar(store, {
    userData,
    appPath: userData,
    testing: true,
    // No browser here: Google's answer is followed back to the app.
    open: (url) => fetch(url).then(() => undefined),
  });
  t.after(async () => {
    for (const name of Object.keys(fake.env)) delete process.env[name];
    store.close();
    fs.rmSync(userData, { recursive: true, force: true });
    await fake.close();
  });
  await google.sync({ force: true });
  const find = (id, where = ME) =>
    google.state.events.find((event) => event.id === `google:${where}:${id}`);
  return { fake, store, google, find };
}

test('an event made in Google is changed in place: only what is new is sent, and it can be put back', async (t) => {
  const { fake, google, find } = await connected(t, {
    [ME]: [
      {
        id: 'dentist',
        summary: '치과',
        location: '3층',
        description: '<b>신분증</b><br>챙기기 &amp; 일찍 가기',
        organizer: self,
        creator: self,
        start: iso(NOON),
        end: iso(NOON + HOUR),
      },
    ],
  });
  const seen = find('dentist');
  assert.equal(seen.notes, '신분증\n챙기기 & 일찍 가기');
  assert.equal(seen.held, '');
  const { event, before } = await google.editEvent({
    id: seen.id,
    was: seen,
    title: ' 치과 검진 ',
    allDay: false,
    start: NOON + 2 * HOUR,
    end: NOON + 3 * HOUR,
  });
  assert.deepEqual(
    [event.title, event.start, event.end],
    ['치과 검진', NOON + 2 * HOUR, NOON + 3 * HOUR],
  );
  // Shown at once, without reading everything again.
  assert.equal(find('dentist').title, '치과 검진');
  const there = fake.state.events[ME][0];
  assert.equal(there.location, '3층');
  assert.equal(there.id, 'dentist');
  assert.deepEqual(Object.keys(fake.state.changed[0].body).sort(), ['end', 'start', 'summary']);
  // Back to how it was, name only: its times are not sent along.
  await google.editEvent({ id: seen.id, was: event, title: '치과' });
  assert.deepEqual(fake.state.changed[1].body, { summary: '치과' });
  assert.equal(before.title, '치과');
  // Nothing was made or taken away on the way.
  assert.deepEqual([fake.state.created, fake.state.deleted], [[], []]);
});

test('a change that makes no sense is refused before Google hears of it', async (t) => {
  const { fake, google, find } = await connected(t, {
    [ME]: [{ id: 'a', summary: 'A', organizer: self, start: iso(NOON), end: iso(NOON + HOUR) }],
  });
  const was = find('a'),
    change = (more) => google.editEvent({ id: was.id, was, ...more });
  await assert.rejects(change({ title: '  ' }), /이름/);
  await assert.rejects(change({ start: NOON, end: NOON }), /끝나는 때/);
  await assert.rejects(change({ start: NOON, end: 'soon' }), /시각/);
  await assert.rejects(change({ allDay: true, start: dayOf(1), end: dayOf(0) }), /끝나는 때/);
  await assert.rejects(google.editEvent({ id: 'google:x:y', title: 'B' }), /찾을 수 없어요/);
  assert.equal(fake.state.changed.length, 0);
});

test('whole days: the last day is the one named, and an event goes from hours to days and back', async (t) => {
  const { fake, google, find } = await connected(t, {
    [ME]: [
      {
        id: 'trip',
        summary: '여행',
        organizer: self,
        start: { date: dayOf(0) },
        end: { date: dayOf(2) },
      },
    ],
  });
  let was = find('trip');
  let { event } = await google.editEvent({
    id: was.id,
    was,
    allDay: true,
    start: dayOf(1),
    end: dayOf(1),
  });
  assert.deepEqual(
    [fake.state.events[ME][0].start, fake.state.events[ME][0].end],
    [{ date: dayOf(1) }, { date: dayOf(2) }],
  );
  ({ event } = await google.editEvent({
    id: was.id,
    was: event,
    allDay: false,
    start: NOON,
    end: NOON + HOUR,
  }));
  assert.equal(event.allDay, false);
  assert.deepEqual(fake.state.events[ME][0].start, iso(NOON));
  ({ event } = await google.editEvent({
    id: was.id,
    was: event,
    allDay: true,
    start: dayOf(0),
    end: dayOf(0),
  }));
  assert.deepEqual(fake.state.events[ME][0].start, { date: dayOf(0) });
});

test('a repeating event: which of its days a change is for is asked', async (t) => {
  const days = [0, 7, 14].map((offset) => ({
    id: `class_${offset}`,
    recurringEventId: 'class',
    summary: '스터디',
    organizer: self,
    start: { ...iso(NOON + offset * 24 * HOUR), timeZone: 'Asia/Seoul' },
    end: { ...iso(NOON + offset * 24 * HOUR + HOUR), timeZone: 'Asia/Seoul' },
  }));
  const { fake, google, find } = await connected(t, {
    [ME]: [
      {
        id: 'class',
        summary: '스터디',
        organizer: self,
        recurrence: ['RRULE:FREQ=WEEKLY'],
        start: days[0].start,
        end: days[0].end,
      },
      ...days,
    ],
  });
  const was = find('class_7'),
    later = { start: was.start + HOUR, end: was.end + HOUR };
  assert.equal(was.repeats, true);
  assert.deepEqual(await google.editEvent({ id: was.id, was, ...later }), { ask: 'repeat' });
  assert.equal(fake.state.changed.length, 0);
  await google.editEvent({ id: was.id, was, ...later, scope: 'one' });
  assert.deepEqual(
    fake.state.changed.map((one) => one.id),
    ['class_7'],
  );
  assert.equal(fake.state.changed[0].body.start.timeZone, 'Asia/Seoul');
  // The others stay where they are.
  assert.equal(
    find('class_14').start,
    days[2].start.dateTime && Date.parse(days[2].start.dateTime),
  );
  await google.editEvent({ id: was.id, was: find('class_7'), title: '회로 스터디', scope: 'all' });
  assert.deepEqual(fake.state.changed[1], {
    calendarId: ME,
    id: 'class',
    body: { summary: '회로 스터디' },
    notify: 'none',
  });
  await google.sync({ force: true });
  assert.deepEqual(
    google.state.events.map((event) => event.title),
    ['회로 스터디', '회로 스터디', '회로 스터디'],
  );
});

// Every Tuesday, 10:00 to 11:00 here, from one some ten days ago for nine weeks. Days are said as
// so many after the first; the 7th was taken out, and the 14th moved to the afternoon.
const TUESDAY = (() => {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - 10);
  while (day.getDay() !== 2) day.setDate(day.getDate() - 1);
  return day;
})();
const tue = (offset) => {
  const day = new Date(TUESDAY);
  day.setDate(day.getDate() + offset);
  return day;
};
const key = (offset) => {
  const day = tue(offset);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
};
const here = (offset, hour) => tue(offset).getTime() + hour * HOUR;
const weekly = () => ({
  id: 'class',
  summary: '회로이론',
  location: '공학관',
  organizer: self,
  recurrence: [
    `RRULE:FREQ=WEEKLY;UNTIL=${new Date(here(62, 0)).toISOString().replace(/[-:]|\.\d+/g, '')}`,
  ],
  start: { ...iso(here(0, 10)), timeZone: 'Asia/Seoul' },
  end: { ...iso(here(0, 11)), timeZone: 'Asia/Seoul' },
});
const seen = (google) =>
  google
    .publicState()
    .events.filter((event) => event.title.startsWith('회로'))
    .map((event) => new Date(event.start))
    .sort((a, b) => a - b)
    .map((at) => `${Math.floor((at - TUESDAY) / 24 / HOUR)}:${at.getHours()}`);
async function series(t) {
  const c = await connected(t, { [ME]: [weekly()] });
  const on = (offset) =>
    c.google
      .publicState()
      .events.find((event) => new Date(event.start).toDateString() === tue(offset).toDateString());
  const eighth = on(7),
    fifteenth = on(14);
  const { held } = c.google.deleteEvent({ id: eighth.id, scope: 'one' });
  await c.google.carryOut(held);
  await c.google.editEvent({
    id: fifteenth.id,
    was: fifteenth,
    start: fifteenth.start + 5 * HOUR,
    end: fifteenth.end + 5 * HOUR,
    scope: 'one',
  });
  await c.google.sync({ force: true });
  return { ...c, on };
}

test('a series is given another time from one day on, or altogether; what was taken out stays out', async (t) => {
  const { google, on, fake } = await series(t);
  const before = seen(google);
  assert.deepEqual(before.slice(0, 4), ['0:10', '14:15', '21:10', '28:10']);
  // From the 21st on: an hour later, and on Wednesdays.
  const from = on(21),
    later = 25 * HOUR;
  assert.deepEqual(await google.ruleOf(from.id), {
    every: 'week',
    interval: 1,
    until: key(62),
    days: [2],
  });
  const changed = await google.editEvent({
    id: from.id,
    was: from,
    start: from.start + later,
    end: from.end + later,
    place: '제2공학관',
    scope: 'after',
  });
  assert.equal(changed.repeats, true);
  await google.sync({ force: true });
  assert.deepEqual(seen(google).slice(0, 5), ['0:10', '14:15', '22:11', '29:11', '36:11']);
  assert.equal(on(0).place, '공학관');
  assert.equal(on(22).place, '제2공학관');
  assert.equal(fake.state.mails.length, 0);
});

test('all of a series moved: a day left out does not come back, and a day with its own time has no double', async (t) => {
  const { google, on } = await series(t);
  const one = on(21);
  await google.editEvent({
    id: one.id,
    was: one,
    start: one.start + 2 * HOUR,
    end: one.end + 3 * HOUR,
    scope: 'all',
  });
  await google.sync({ force: true });
  const now = seen(google);
  assert.deepEqual(now.slice(0, 4), ['0:12', '14:15', '21:12', '28:12']);
  assert.equal(on(28).end - on(28).start, 2 * HOUR);
  // Another rule: every other week, for four weeks more.
  const again = on(21);
  await google.editEvent({
    id: again.id,
    was: again,
    repeat: { every: 'week', interval: 2, days: [2], until: key(50) },
    scope: 'after',
  });
  await google.sync({ force: true });
  assert.deepEqual(seen(google), ['0:12', '14:15', '21:12', '35:12', '49:12']);
});

test('an event is made in the calendar that was chosen, with what was written about it', async (t) => {
  const { fake, google } = await connected(t, { [ME]: [] });
  const { event } = await google.createEvent({
    title: ' 치과 ',
    start: NOON,
    end: NOON + HOUR,
    place: '3층',
    notes: '신분증',
    alert: 30,
  });
  const [{ calendarId, event: made }] = fake.state.created;
  assert.equal(calendarId, ME);
  assert.deepEqual(
    [made.summary, made.location, made.description, made.reminders, made.recurrence],
    [
      '치과',
      '3층',
      '신분증',
      { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] },
      undefined,
    ],
  );
  assert.deepEqual([event.title, event.alert, event.start], ['치과', 30, NOON]);
  assert.equal(google.publicState().events.length, 1, 'shown at once');
  // Whole days end on the day after in Google.
  await google.createEvent({ title: '여행', allDay: true, start: key(29), end: key(32) });
  assert.deepEqual(
    [fake.state.created[1].event.start, fake.state.created[1].event.end],
    [{ date: key(29) }, { date: key(33) }],
  );
  const weekly = await google.createEvent(
    {
      title: '회로 스터디',
      start: here(28, 19),
      end: here(28, 21),
      repeat: { every: 'week', interval: 1, days: [2, 4], until: key(42) },
    },
    { skips: [key(35)] },
  );
  assert.equal(weekly.repeats, true);
  await google.sync({ force: true });
  assert.deepEqual(seen(google), ['28:19', '30:19', '37:19', '42:19']);
  await assert.rejects(google.createEvent({ title: '', start: NOON, end: NOON + HOUR }), /이름/);
  await assert.rejects(
    google.createEvent({ title: '낮잠', start: NOON, end: NOON + HOUR, calendarId: 'nowhere' }),
    /캘린더를 찾을 수 없어요/,
  );
  assert.equal(fake.state.mails.length, 0);
});

test('an event is deleted once it can no longer be taken back, in the days that were meant', async (t) => {
  const { fake, google, on } = await series(t);
  const some = on(28);
  assert.deepEqual(google.deleteEvent({ id: some.id }), { ask: 'repeat' });
  const { held } = google.deleteEvent({ id: some.id, scope: 'after' });
  assert.deepEqual(seen(google), ['0:10', '14:15', '21:10'], 'gone here at once');
  assert.equal(fake.state.deleted.length, 1, 'and not in Google yet');
  google.keepEvent(held);
  assert.equal(seen(google).length > 4, true);
  await google.carryOut(google.deleteEvent({ id: some.id, scope: 'after' }).held);
  await google.sync({ force: true });
  assert.deepEqual(seen(google), ['0:10', '14:15', '21:10']);
  assert.throws(() => google.keepEvent(held), /휴지통/);
  // Out of reach, it is told when Google is back.
  fake.state.down = true;
  const last = google.deleteEvent({ id: on(0).id, scope: 'all' });
  await google.carryOut(last.held);
  assert.deepEqual(seen(google), []);
  fake.state.down = false;
  await google.flush();
  assert.equal(fake.state.deleted.at(-1).id, 'class');
  assert.equal(google.orders().length, 0);
});

test('guests are only written to when that was chosen, and never without being asked about', async (t) => {
  const { fake, google, find } = await connected(t, {
    [ME]: [
      {
        id: 'meet',
        summary: '미팅',
        organizer: self,
        attendees: [self, guest, { email: 'room@example.com', resource: true }],
        start: iso(NOON),
        end: iso(NOON + HOUR),
      },
    ],
  });
  let was = find('meet');
  assert.deepEqual(was.guests, [{ name: '김밤식', answer: 'accepted' }]);
  assert.deepEqual(await google.editEvent({ id: was.id, was, title: '납품 미팅' }), {
    ask: 'guests',
  });
  assert.equal(fake.state.changed.length, 0);
  await google.editEvent({ id: was.id, was, title: '납품 미팅', notify: false });
  assert.deepEqual(fake.state.mails, []);
  was = find('meet');
  await google.editEvent({ id: was.id, was, title: '견적 미팅', notify: true });
  assert.deepEqual(fake.state.mails, [{ id: 'meet', notify: 'all' }]);
  // The guests themselves are left as they were.
  assert.equal(fake.state.events[ME][0].attendees.length, 3);
});

test('what is not the user’s to change says why and is not sent', async (t) => {
  const times = { start: iso(NOON), end: iso(NOON + HOUR) },
    club = { email: CLUB, self: true };
  const { fake, google, find } = await connected(t, {
    [ME]: [
      {
        id: 'invited',
        summary: '면담',
        organizer: { email: 'prof@example.com', displayName: '박교수' },
        attendees: [self, guest],
        ...times,
      },
      { id: 'birthday', summary: '생일', eventType: 'birthday', organizer: self, ...times },
    ],
    [CLUB]: [
      {
        id: 'game',
        summary: '경기',
        organizer: club,
        creator: { email: 'captain@example.com' },
        ...times,
      },
    ],
    [HOLIDAYS]: [{ id: 'ny', summary: '새해', start: { date: dayOf(0) }, end: { date: dayOf(1) } }],
  });
  assert.deepEqual(
    [find('invited'), find('birthday'), find('ny', HOLIDAYS), find('game', CLUB)].map((event) => [
      event.held,
      event.by,
    ]),
    [
      ['invited', '박교수'],
      ['kind', ''],
      ['calendar', ''],
      // Somebody else's, on a calendar the user writes in too: it can be changed.
      ['', 'captain@example.com'],
    ],
  );
  for (const was of [find('invited'), find('birthday'), find('ny', HOLIDAYS)])
    await assert.rejects(google.editEvent({ id: was.id, was, title: 'X' }), /보기만/);
  assert.equal(fake.state.changed.length, 0);
  await google.editEvent({
    id: find('game', CLUB).id,
    was: find('game', CLUB),
    title: '친선 경기',
  });
  assert.equal(fake.state.events[CLUB][0].summary, '친선 경기');
  assert.equal(google.pageOf('google:x:y'), 'https://calendar.google.com/');
});

test('changed in Google at the same time: nothing is written over, unless that is then chosen', async (t) => {
  const { fake, google, find } = await connected(t, {
    [ME]: [{ id: 'a', summary: 'A', organizer: self, start: iso(NOON), end: iso(NOON + HOUR) }],
  });
  const was = find('a');
  fake.change(ME, 'a', { start: iso(NOON + 3 * HOUR), end: iso(NOON + 4 * HOUR) });
  const met = await google.editEvent({ id: was.id, was, title: 'B' });
  assert.equal(met.changed.start, NOON + 3 * HOUR);
  assert.equal(fake.state.events[ME][0].summary, 'A');
  assert.equal(find('a').start, NOON + 3 * HOUR);
  // Told what it is now, the user wants their own all the same.
  const { event } = await google.editEvent({
    id: was.id,
    was,
    title: 'B',
    start: NOON,
    end: NOON + HOUR,
    over: true,
  });
  assert.deepEqual([event.title, event.start], ['B', NOON]);
  // Something else about it changed, which the user need not be asked about.
  const again = find('a');
  fake.change(ME, 'a', { colorId: '5' });
  assert.equal((await google.editEvent({ id: was.id, was: again, title: 'C' })).event.title, 'C');
  assert.equal(fake.state.events[ME][0].colorId, '5');
  // Deleted there meanwhile.
  const last = find('a');
  fake.change(ME, 'a', { status: 'cancelled' });
  assert.deepEqual(await google.editEvent({ id: was.id, was: last, title: 'D' }), { gone: true });
  assert.equal(find('a'), undefined);
});

test('out of reach: an event of Google’s is not changed here either, a plan is and Google hears of it later', async (t) => {
  const { fake, store, google, find } = await connected(t, {
    [ME]: [{ id: 'a', summary: 'A', organizer: self, start: iso(NOON), end: iso(NOON + HOUR) }],
  });
  const project = store.addProject({ name: 'Test' }),
    task = store.addTask({ projectId: project.id, title: '밤식빵 굽기' }),
    plan = (at) => store.addPlan({ taskId: task.id, startAt: at, endAt: at + HOUR });
  const first = plan(NOON + 5 * HOUR),
    second = plan(NOON + 7 * HOUR);
  assert.deepEqual(await google.carryPlan(first.id), {});
  assert.deepEqual(await google.carryPlan(second.id), {});
  const copy = (id) =>
    fake.state.events[ME].find((event) => event.id === store.plan(id)?.googleEventId);
  assert.equal(copy(first.id).summary, '밤식빵 굽기');
  // Moved: the same event, not another one in its place.
  store.movePlan(first.id, { startAt: NOON + 6 * HOUR, endAt: NOON + 7 * HOUR });
  await google.carryPlan(first.id);
  assert.equal(Date.parse(copy(first.id).start.dateTime), NOON + 6 * HOUR);
  assert.deepEqual([fake.state.created.length, fake.state.deleted.length], [2, 0]);

  fake.state.down = true;
  const was = find('a');
  await assert.rejects(google.editEvent({ id: was.id, was, title: 'B' }), /바꾸지 않았어요/);
  assert.equal(find('a').title, 'A');
  store.movePlan(first.id, { startAt: NOON + 8 * HOUR, endAt: NOON + 9 * HOUR });
  assert.deepEqual(await google.carryPlan(first.id), { googleLater: true });
  store.updateTask(task.id, { title: '밤식빵 반죽' });
  assert.deepEqual(await google.renamePlans(task.id), {});
  const third = plan(NOON + 10 * HOUR);
  assert.deepEqual(await google.carryPlan(third.id), { googleLater: true });
  const gone = store.plan(second.id);
  store.deletePlan(second.id);
  assert.deepEqual(await google.forgetPlan(gone), { googleLater: true });

  fake.state.down = false;
  await google.sync({ force: true });
  assert.deepEqual(
    [copy(first.id), copy(third.id)].map((event) => [
      event.summary,
      Date.parse(event.start.dateTime),
    ]),
    [
      ['밤식빵 반죽', NOON + 8 * HOUR],
      ['밤식빵 반죽', NOON + 10 * HOUR],
    ],
  );
  assert.equal(fake.state.deleted.length, 1);
  assert.deepEqual(google.owed(), { plans: {}, gone: [] });
  // Moved here while out of reach, and in Google after that: the later one holds.
  fake.state.down = true;
  store.movePlan(first.id, { startAt: NOON, endAt: NOON + HOUR });
  await google.carryPlan(first.id);
  fake.state.down = false;
  await new Promise((resolve) => setTimeout(resolve, 5));
  fake.change(ME, copy(first.id).id, {
    start: iso(NOON + 12 * HOUR),
    end: iso(NOON + 13 * HOUR),
  });
  await google.sync({ force: true });
  assert.equal(store.plan(first.id).startAt, NOON + 12 * HOUR);
});

test('a plan is copied once however often it is asked for, and made again after it was deleted there', async (t) => {
  const { fake, store, google } = await connected(t, { [ME]: [] });
  const project = store.addProject({ name: 'Test' }),
    task = store.addTask({ projectId: project.id, title: 'Task' }),
    plan = store.addPlan({ taskId: task.id, startAt: NOON, endAt: NOON + HOUR });
  // The first answer never arrived, so the plan does not know of its copy.
  await google.addPlan(plan, task);
  await google.carryPlan(plan.id);
  assert.equal(fake.state.events[ME].length, 1);
  fake.change(ME, store.plan(plan.id).googleEventId, { status: 'cancelled' });
  store.movePlan(plan.id, { startAt: NOON + HOUR, endAt: NOON + 2 * HOUR });
  await google.carryPlan(plan.id);
  const live = fake.state.events[ME].filter((event) => event.status !== 'cancelled');
  assert.equal(live.length, 1);
  assert.equal(live[0].id, store.plan(plan.id).googleEventId);
  assert.equal(Date.parse(live[0].start.dateTime), NOON + HOUR);
});

test('turning to a month further off reads it too', async (t) => {
  const { google } = await connected(t, { [ME]: [] });
  const { start, end } = google.state.range;
  await google.look({ start: end - 10 * 24 * HOUR, end });
  assert.ok(Math.abs(google.state.range.end - end) < HOUR);
  await google.look({ start: end, end: end + 31 * 24 * HOUR });
  assert.ok(google.state.range.end >= end + 31 * 24 * HOUR);
  assert.ok(Math.abs(google.state.range.start - start) < HOUR);
  // Not for ever: a year and a little is as far as it goes.
  await google.look({ start: end, end: end + 9999 * 24 * HOUR });
  assert.ok(google.state.range.end < Date.now() + 401 * 24 * HOUR);
});

test('an event takes one of Google’s eleven colours, or the nearest with the exact one noted', async (t) => {
  const { fake, google, find } = await connected(t, {
    [ME]: [{ id: 'a', summary: '실험', organizer: self, start: iso(NOON), end: iso(NOON + HOUR) }],
  });
  const change = (more) => google.editEvent({ id: find('a').id, was: find('a'), ...more });
  assert.equal(find('a').ownColor, '');
  await change({ color: '#d50000' });
  assert.deepEqual(fake.state.changed.at(-1).body, { colorId: '11' });
  assert.equal(find('a').color, '#d50000');
  // One Google does not have: the nearest there, the very one here, also when it is read again.
  await change({ color: '#e2007a' });
  assert.deepEqual(fake.state.changed.at(-1).body, {
    colorId: '4',
    extendedProperties: { private: { plammerColor: '#e2007a', plammerColorId: '4' } },
  });
  await google.sync({ force: true });
  assert.equal(find('a').ownColor, '#e2007a');
  // A change of something else leaves it alone.
  await change({ title: '실험 2' });
  assert.deepEqual(fake.state.changed.at(-1).body, { summary: '실험 2' });
  // Coloured in Google since: that is the newer choice.
  fake.change(ME, 'a', { colorId: '2' });
  await google.sync({ force: true });
  assert.equal(find('a').color, '#33b679');
  await change({ color: '' });
  assert.equal(find('a').ownColor, '');
  assert.equal('colorId' in fake.state.events[ME][0], false);
  const { event } = await google.createEvent({
    title: '수업',
    start: NOON + 3 * HOUR,
    end: NOON + 4 * HOUR,
    color: '#123456',
  });
  assert.equal(event.color, '#123456');
});

test('with one permission more a colour of one’s own is the same in Google', async (t) => {
  const { fake, google, find } = await connected(t, {
    [ME]: [{ id: 'a', summary: '실험', organizer: self, start: iso(NOON), end: iso(NOON + HOUR) }],
  });
  fake.state.labels[ME] = [{ id: 'mine', name: '학교', backgroundColor: '#0a0a0a' }];
  await google.editEvent({ id: find('a').id, was: find('a'), color: '#e2007a' });
  assert.equal(fake.state.events[ME][0].eventLabelId, undefined);
  // Not given: nothing about the connection changes.
  fake.state.granted = SCOPES.join(' ');
  await assert.rejects(google.allowColours(), /가까운 색으로 남아요/);
  assert.equal(google.state.connected, true);
  await google.sync({ force: true });
  assert.equal(google.state.error, null);
  // Given: the event that was waiting takes its own colour, and what was there stays.
  fake.state.granted = null;
  await google.allowColours();
  assert.equal(google.state.colours, true);
  const [, label] = fake.state.labels[ME];
  assert.deepEqual(
    fake.state.labels[ME].map((one) => [one.name, one.backgroundColor]),
    [
      ['학교', '#0a0a0a'],
      [undefined, '#e2007a'],
    ],
  );
  assert.equal(fake.state.events[ME][0].eventLabelId, label.id);
  await google.sync({ force: true });
  assert.equal(find('a').color, '#e2007a');
  // The same colour again takes the same label; Google's own need none.
  await google.createEvent({ title: '또', start: NOON, end: NOON + HOUR, color: '#e2007a' });
  assert.equal(fake.state.labels[ME].length, 2);
  assert.equal(fake.state.events[ME].at(-1).eventLabelId, label.id);
  // A colour the user added in Google itself is read as it is.
  fake.change(ME, 'a', { eventLabelId: 'mine', colorId: null });
  await google.sync({ force: true });
  assert.equal(find('a').color, '#0a0a0a');
  // Taken away again in the Google account: the event is written all the same.
  for (const token of fake.state.may.keys()) fake.state.may.set(token, SCOPES.join(' '));
  await google.editEvent({ id: find('a').id, was: find('a'), color: '#00aa99' });
  assert.equal(google.state.colours, false);
  assert.equal(find('a').color, '#00aa99');
});

test('a series is coloured whole, or from one day on', async (t) => {
  const { fake, google } = await connected(t, { [ME]: [weekly()] });
  const on = (offset) =>
    google
      .publicState()
      .events.find((event) => new Date(event.start).toDateString() === tue(offset).toDateString());
  await google.editEvent({ id: on(14).id, was: on(14), color: '#e2007a', scope: 'all' });
  await google.sync({ force: true });
  assert.deepEqual([on(7).color, on(21).color], ['#e2007a', '#e2007a']);
  const cut = await google.editEvent({
    id: on(21).id,
    was: on(21),
    title: '회로이론 2',
    scope: 'after',
  });
  await google.sync({ force: true });
  assert.deepEqual([on(14).color, on(21).color], ['#e2007a', '#e2007a']);
  assert.equal(on(14).key, `google:${ME}:class`);
  assert.equal(on(21).key, cut.event.key);
  assert.notEqual(cut.event.key, on(14).key);
  await google.editEvent({ id: on(28).id, was: on(28), color: '#33b679', scope: 'after' });
  await google.sync({ force: true });
  assert.deepEqual([on(21).color, on(28).color], ['#e2007a', '#33b679']);
  assert.equal(fake.state.events[ME].at(-1).extendedProperties?.private?.plammerColor, undefined);
});
