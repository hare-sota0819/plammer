// The focus that goes into an event (electron/subjects.cjs): timed and written down like a task's,
// and kept through whatever happens to the event.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Store } = require('../electron/store.cjs');
const { Timer } = require('../electron/timer.cjs');
const { createExtras } = require('../electron/extras.cjs');
const { createData } = require('../electron/data.cjs');
const { shift } = require('../electron/repeat.mjs');
const { dayOf, moment } = require('../electron/events.cjs');
const { exportRecords, importRecords, previewRecords } = require('../electron/records.cjs');
const { EVENT_PROJECT } = require('../electron/subjects.cjs');

const HOUR = 3600000,
  MINUTE = 60000;
/** Two in the afternoon of a Wednesday, with a class on until half past four. */
function workspace(t, preferences = {}) {
  let now = new Date(2026, 11, 30, 14).getTime();
  const store = new Store(':memory:'),
    said = [],
    ended = [];
  let idle = 0;
  store.updatePreferences(preferences);
  const timer = new Timer(store, {
    now: () => now,
    overtime: () => !!preferences.overtime,
    onComplete: (session) => ended.push(session),
  });
  const extras = createExtras({
    app: { isPackaged: false },
    store,
    timer,
    powerMonitor: { getSystemIdleTime: () => idle },
    globalShortcut: { unregisterAll() {} },
    notify: (title, body) => said.push(`${title} | ${body}`),
    notice() {},
    play() {},
    broadcast() {},
    stopSession() {},
    now: () => now,
  });
  const data = createData({ store, timer, extras, now: () => now });
  const run = async (name, payload) => (await data.command(name, payload)).result;
  const at = (hour, days = 0) => moment(shift(dayOf(now), days), hour * 60);
  t.after(() => store.close());
  /** A day of an own event as the interface names it. */
  const named = (event, days = 0) => {
    const day = shift(dayOf(now), days),
      one = event.repeat ? store.eventOn(event, day) : event;
    return {
      id: event.repeat ? `own:${event.id}@${day}` : `own:${event.id}`,
      key: `own:${event.id}`,
      title: event.title,
      color: event.color,
      calendar: '',
      start: one.startAt,
      end: one.endAt,
      allDay: event.allDay,
    };
  };
  return {
    store,
    timer,
    extras,
    said,
    ended,
    run,
    at,
    named,
    skip: (ms) => (now += ms),
    away: (seconds) => (idle = seconds),
  };
}
const tick = (w, ms) => {
  w.skip(ms);
  w.timer.tick();
  w.extras.tick();
};

test('focus on an event is measured until the event is over, and is in no list of tasks', async (t) => {
  const w = workspace(t);
  const event = await w.run('event:add', { title: '일반물리', start: w.at(14), end: w.at(16.5) });
  w.skip(30 * MINUTE);
  const state = await w.run('timer:event', { event: w.named(event) });
  assert.equal(state.mode, 'free');
  assert.equal(state.until, w.at(16.5));
  assert.equal(w.store.tasks().length, 0);
  assert.deepEqual(w.store.projects(), []);
  assert.equal(w.store.subjects()[0].title, '일반물리');
  // A second one waits for the first to be ended, like any other.
  await assert.rejects(w.run('timer:event', { event: w.named(event) }), /현재 세션/);
  tick(w, 3 * HOUR);
  assert.equal(w.timer.state, null);
  assert.equal(w.ended.length, 1);
  const [session] = w.store.sessions();
  assert.equal(session.seconds, 2 * 3600);
  assert.equal(session.endedAt, w.at(16.5));
  assert.equal(session.taskId, w.store.subjects()[0].id);
  // It can be gone on with; the event is over, so nothing stops it again.
  w.timer.reopen(session.id);
  tick(w, HOUR);
  assert.equal(w.timer.state.status, 'running');
});

test('an event that ran late goes on from its end; one stopped by hand goes on from now', async (t) => {
  const w = workspace(t);
  const event = await w.run('event:add', { title: '공학수학', start: w.at(14.25), end: w.at(15) });
  // Sat down nine minutes early: that is when its focus began.
  w.skip(6 * MINUTE);
  const state = await w.run('timer:event', { event: w.named(event) });
  assert.deepEqual([state.startedAt, state.until], [w.at(14.1), w.at(15)]);
  tick(w, 55 * MINUTE);
  let [session] = w.store.sessions();
  assert.deepEqual(
    [session.startedAt, session.endedAt, session.seconds],
    [w.at(14.1), w.at(15), 3240],
  );
  // Five minutes on it is said to be going on still: nobody had stopped it, so all of it counts.
  w.skip(4 * MINUTE);
  const on = w.timer.reopen(session.id);
  assert.deepEqual(
    [on.segmentStart, on.segments.length, on.until, on.overtimeFrom, on.mode],
    [w.at(14.1), 0, 0, 3240, 'free'],
  );
  assert.equal(w.store.sessions().length, 0);
  tick(w, 7 * MINUTE);
  w.timer.stop();
  [session] = w.store.sessions();
  assert.deepEqual(
    [session.startedAt, session.endedAt, session.seconds, session.segments.length],
    [w.at(14.1), w.at(15.2), 66 * 60, 1],
  );
  // That one was ended by hand. Taken up again it is a pause, as for any other.
  w.skip(3 * MINUTE);
  const paused = w.timer.reopen(session.id);
  assert.deepEqual([paused.segments.length, paused.segmentStart], [1, w.at(15.25)]);
  w.timer.stop();
});

test('long after its end an event is not said to have run late: it goes on from now', async (t) => {
  const w = workspace(t);
  const event = await w.run('event:add', { title: '공학수학', start: w.at(14), end: w.at(15) });
  await w.run('timer:event', { event: w.named(event) });
  tick(w, 61 * MINUTE);
  const [session] = w.store.sessions();
  assert.equal(session.endedAt, w.at(15));
  w.skip(30 * MINUTE);
  const on = w.timer.reopen(session.id);
  assert.deepEqual(
    [on.segments.length, on.segmentStart, on.overtimeFrom],
    [1, w.at(15.5) + MINUTE, undefined],
  );
});

test('asleep through the end of an event, its focus ends there even where it would go on', async (t) => {
  const w = workspace(t, { overtime: true });
  const event = await w.run('event:add', { title: '공학수학', start: w.at(14), end: w.at(15) });
  await w.run('timer:event', { event: w.named(event) });
  tick(w, 10 * MINUTE);
  // The lid is shut, and opened again long after the class: nothing ticked in between.
  tick(w, 4 * HOUR);
  assert.equal(w.timer.state, null);
  const [session] = w.store.sessions();
  assert.deepEqual([session.endedAt, session.seconds], [w.at(15), 3600]);
  // Awake at its end, it goes on as it was set to.
  const next = await w.run('event:add', { title: '스터디', start: w.at(18.25), end: w.at(18.75) });
  await w.run('timer:event', { event: w.named(next) });
  for (let minute = 0; minute < 40; minute++) tick(w, MINUTE - 1000);
  assert.equal(w.timer.state.until, 0);
  assert.equal(w.timer.state.overtimeFrom > 0, true);
});

test('an event that is not on is measured as any task is; one just ahead ends with it', async (t) => {
  const w = workspace(t, { defaultMode: 'pomo', defaultMinutes: 25 });
  const [past, soon] = [
    await w.run('event:add', { title: '아침 회의', start: w.at(9), end: w.at(10) }),
    await w.run('event:add', { title: '세미나', start: w.at(14) + 8 * MINUTE, end: w.at(15) }),
  ];
  const state = await w.run('timer:event', { event: w.named(past) });
  assert.deepEqual([state.mode, state.targetSeconds, state.until], ['pomo', 1500, undefined]);
  w.timer.stop();
  assert.equal((await w.run('timer:event', { event: w.named(soon) })).until, w.at(15));
});

test('in class nobody types: no pause, no cap and no break until it is over', async (t) => {
  const w = workspace(t, {
    idleMinutes: 5,
    freeCapMinutes: 30,
    breakMode: 'fixed',
    overtime: true,
  });
  const event = await w.run('event:add', { title: '수업', start: w.at(14), end: w.at(16) });
  await w.run('timer:event', { event: w.named(event) });
  w.away(3600);
  tick(w, HOUR);
  assert.equal(w.timer.state.status, 'running');
  assert.deepEqual(w.said, []);
  // Over, and still going on: what was away before the end counts. The app was there as it ended.
  tick(w, HOUR - 1000);
  w.skip(1000);
  w.timer.tick();
  assert.equal(w.timer.state.overtimeFrom, 7200);
  assert.equal(w.timer.state.until, 0);
  w.away(7000);
  w.skip(MINUTE);
  w.extras.tick();
  assert.equal(w.timer.state.status, 'paused');
  const session = w.timer.stop();
  assert.equal(session.seconds, 7200);
  w.extras.onSessionEnd(session);
  assert.equal(w.extras.snapshot().pendingRest, null);
});

test('a pause in an event does not move its end, and it can be made longer', async (t) => {
  const w = workspace(t);
  const event = await w.run('event:add', { title: '수업', start: w.at(14), end: w.at(15) });
  await w.run('timer:event', { event: w.named(event) });
  w.skip(10 * MINUTE);
  w.timer.pause();
  w.skip(10 * MINUTE);
  w.timer.resume();
  w.timer.extend(5);
  tick(w, 2 * HOUR);
  assert.equal(w.store.sessions()[0].endedAt, w.at(15) + 5 * MINUTE);
  assert.equal(w.store.sessions()[0].seconds, 55 * 60);
});

test('changed while it is timed: the session goes by the new end and the new name', async (t) => {
  const w = workspace(t);
  const event = await w.run('event:add', {
    title: '회로이론',
    start: w.at(14),
    end: w.at(15),
    repeat: { every: 'week' },
  });
  const project = w.store.addProject({ name: '회로' });
  await w.run('timer:event', { event: w.named(event) });
  const first = w.timer.state.taskId;
  await w.run('event:subject', { event: w.named(event), projectId: project.id });
  assert.equal(w.store.subjects()[0].projectId, project.id);
  // This day alone, half an hour longer: an event of its own, and so is its focus.
  w.skip(MINUTE);
  const { undo } = await w.run('event:edit', {
    id: `own:${event.id}@${dayOf(w.at(0))}`,
    title: '회로이론 보강',
    end: w.at(15.5),
    start: w.at(14),
    scope: 'one',
  });
  assert.notEqual(w.timer.state.taskId, first);
  assert.equal(w.timer.state.until, w.at(15.5));
  assert.equal(w.store.subjectOf({ id: w.timer.state.taskId }).title, '회로이론 보강');
  assert.equal(w.store.subjectOf({ id: w.timer.state.taskId }).projectId, project.id);
  // Taken back, the session is still there, the event's as it was.
  await w.run('undo', { step: undo });
  assert.equal(w.timer.state.taskId, first);
  assert.equal(w.timer.state.status, 'running');
});

test('from one day on: the focus of the days before stays with them', async (t) => {
  const w = workspace(t);
  const event = await w.run('event:add', {
    title: '스터디',
    start: w.at(10, -14),
    end: w.at(11, -14),
    repeat: { every: 'week' },
  });
  for (const days of [-14, -7, 0])
    await w.run('session:add', {
      event: w.named(event, days),
      startedAt: w.at(10, days),
      endedAt: w.at(11, days),
    });
  const count = () =>
    w.store
      .subjects()
      .map((one) => [
        one.title,
        w.store.sessions().filter((session) => session.taskId === one.id).length,
      ]);
  assert.deepEqual(count(), [['스터디', 3]]);
  const { undo } = await w.run('event:edit', {
    id: `own:${event.id}@${dayOf(w.at(0, -7))}`,
    title: '새 스터디',
    scope: 'after',
  });
  assert.deepEqual(count().sort(), [
    ['새 스터디', 2],
    ['스터디', 1],
  ]);
  await w.run('undo', { step: undo });
  assert.deepEqual(count(), [['스터디', 3]]);
});

test('an event that is deleted leaves its focus, and finds it again when it comes back', async (t) => {
  const w = workspace(t);
  const event = await w.run('event:add', { title: '발표', start: w.at(9), end: w.at(10) }),
    session = await w.run('session:add', {
      event: w.named(event),
      startedAt: w.at(9),
      endedAt: w.at(10),
    });
  await w.run('event:delete', { id: `own:${event.id}` });
  assert.equal(w.store.events().length, 0);
  assert.equal(w.store.sessions().length, 1);
  assert.equal(w.store.subjects()[0].title, '발표');
  const [gone] = w.store.trash();
  assert.equal(gone.detail.tasks, 0);
  await w.run('trash:restore', { id: gone.id });
  assert.equal(w.store.subjects()[0].event.key, `own:${event.id}`);
  // Its record deleted first and then the event itself: each comes back to the other.
  await w.run('session:delete', { id: session.id });
  await w.run('event:delete', { id: `own:${event.id}` });
  assert.equal(w.store.subjects().length, 0);
  const [eventGone, sessionGone] = w.store.trash();
  await w.run('trash:restore', { id: sessionGone.id });
  assert.equal(w.store.subjects().length, 1);
  await w.run('trash:restore', { id: eventGone.id });
  assert.equal(w.store.subjects().length, 1);
  assert.equal(w.store.sessions()[0].taskId, w.store.subjects()[0].id);
  assert.equal(w.store.tasks().length, 0);
});

test('focus kept in a project goes and comes with the project', async (t) => {
  const w = workspace(t);
  const project = w.store.addProject({ name: '전공' }),
    event = await w.run('event:add', {
      title: '전공 수업',
      start: w.at(9),
      end: w.at(10),
      projectId: project.id,
    });
  await w.run('session:add', { event: w.named(event), startedAt: w.at(9), endedAt: w.at(10) });
  const { undo } = await w.run('project:delete', { id: project.id });
  assert.equal(w.store.subjects().length, 0);
  assert.equal(w.store.sessions().length, 0);
  assert.equal(w.store.events().length, 1);
  await w.run('undo', { step: undo });
  assert.equal(w.store.subjects()[0].projectId, project.id);
  assert.equal(w.store.sessions().length, 1);
});

test('a connected calendar’s event keeps its focus under a new name and in another calendar', async (t) => {
  const w = workspace(t);
  const event = {
    id: 'google:me:abc_1',
    key: 'google:me:abc',
    title: '세미나',
    color: '#039be5',
    calendar: '학교',
    start: w.at(13),
    end: w.at(14),
  };
  await w.run('session:add', { event, startedAt: w.at(13), endedAt: w.at(14) });
  // One day of it was given another name: the rest keep theirs.
  w.store.renewSubjects([
    { ...event, title: '세미나 보강' },
    { ...event, title: '정기 세미나' },
    { ...event, title: '정기 세미나' },
    { ...event, key: 'google:me:other', title: '다른 것' },
  ]);
  assert.deepEqual(
    w.store.subjects().map((one) => one.title),
    ['정기 세미나'],
  );
  w.store.splitSubject(event.key, { ...event, key: 'google:work:abc', calendar: '회사' });
  assert.equal(w.store.subjects().length, 1);
  assert.deepEqual(w.store.subjects()[0].event, {
    key: 'google:work:abc',
    color: '#039be5',
    tint: '',
    calendar: '회사',
  });
  await w.run('event:subject', { event: { ...event, key: 'google:work:abc' }, tint: '#E2007A' });
  assert.equal(w.store.subjects()[0].event.tint, '#e2007a');
});

test('records go to another computer with the events they are of', async (t) => {
  const w = workspace(t),
    other = new Store(':memory:');
  t.after(() => other.close());
  const event = await w.run('event:add', { title: '발표', start: w.at(9), end: w.at(10) });
  await w.run('session:add', { event: w.named(event), startedAt: w.at(9), endedAt: w.at(10) });
  const file = JSON.parse(JSON.stringify(exportRecords(w.store)));
  const mappings = previewRecords(other, file).tasks.map((row) => ({
    sourceTaskId: row.id,
    targetTaskId: row.targetTaskId,
  }));
  importRecords(other, file, mappings);
  assert.equal(other.tasks().length, 0);
  assert.equal(other.projects().length, 0);
  assert.equal(other.subjects()[0].event.key, `own:${event.id}`);
  // Another record of the same event, from the same computer, joins it.
  await w.run('session:add', { event: w.named(event), startedAt: w.at(11), endedAt: w.at(12) });
  const next = JSON.parse(JSON.stringify(exportRecords(w.store))),
    preview = previewRecords(other, next);
  assert.equal(preview.tasks[0].targetTaskId, other.subjects()[0].id);
  importRecords(
    other,
    next,
    preview.tasks.map((row) => ({ sourceTaskId: row.id, targetTaskId: row.targetTaskId })),
  );
  assert.equal(other.subjects().length, 1);
  assert.equal(other.sessions().length, 2);
});

test('what an earlier version left among the events is put right', async (t) => {
  const w = workspace(t);
  const id = w.store.ensureEventProject();
  assert.equal(id, EVENT_PROJECT);
  const { id: loose } = w.store.addTask({ title: '옛 업무', projectId: id });
  w.store.settleSubjects();
  assert.equal(w.store.tasks().length, 0);
  assert.equal(w.store.subjectOf({ id: loose }).title, '옛 업무');
});

test('an event that is being focused on is not announced as well', async (t) => {
  const w = workspace(t, { eventAlert: 0 });
  const event = await w.run('event:add', {
    title: '세미나',
    start: w.at(14) + 5 * MINUTE,
    end: w.at(15),
  });
  await w.run('event:add', { title: '전화', start: w.at(14) + 5 * MINUTE, end: w.at(15) });
  await w.run('timer:event', { event: w.named(event) });
  tick(w, 5 * MINUTE);
  assert.equal(w.said.length, 1);
  assert.match(w.said[0], /전화/);
});
