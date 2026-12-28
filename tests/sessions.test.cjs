const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Store } = require('../electron/store.cjs');
const { Timer } = require('../electron/timer.cjs');
const { exportRecords, importRecords } = require('../electron/records.cjs');
const base = new Date(2026, 10, 2, 9).getTime();
function setup(t) {
  const store = new Store(':memory:', { seed: false });
  t.after(() => store.close());
  const project = store.addProject({ name: 'Manual sessions' }),
    task = store.addLocalTask({ projectId: project.id, title: 'Finished work' });
  return {
    store,
    project,
    task,
    add: (start, end, taskId = task.id) =>
      store.addManualSession(
        { taskId, startedAt: base + start * 60000, endedAt: base + end * 60000 },
        { now: base + 24 * 3600000 },
      ),
  };
}

test('manual sessions attach to completed/archived work without changing tasks, settings or timer state', (t) => {
  const { store, project, task, add } = setup(t);
  store.updateTask(task.id, { completed: true, archived: true });
  store.archiveProject(project.id, true);
  const before = store.snapshot(),
    session = add(0, 90);
  assert.equal(session.mode, 'manual');
  assert.equal(session.seconds, 5400);
  assert.equal(session.targetSeconds, 0);
  assert.deepEqual(session.segments, [{ start: base, end: base + 5400000 }]);
  assert.deepEqual(store.sessions(), [session]);
  assert.deepEqual(store.tasks(), before.tasks);
  assert.deepEqual(store.projects(), before.projects);
  assert.deepEqual(store.getSetting('preferences'), before.settings);
  assert.equal(store.getSetting('activeTimer'), null);
});

test('manual session input rejects invalid tasks, timestamps, zero/negative duration and future records', (t) => {
  const { store, task } = setup(t),
    valid = { taskId: task.id, startedAt: base, endedAt: base + 60000 },
    options = { now: base + 120000 };
  for (const input of [
    null,
    {},
    { ...valid, taskId: 'missing' },
    { ...valid, startedAt: '2026-11-02T09:00' },
    { ...valid, startedAt: NaN },
    { ...valid, startedAt: -1 },
    { ...valid, endedAt: Infinity },
    { ...valid, endedAt: base },
    { ...valid, endedAt: base - 1 },
    { ...valid, endedAt: base + 500 },
    { ...valid, endedAt: base + 120001 },
  ]) {
    assert.throws(() => store.addManualSession(input, options));
    assert.equal(store.sessions().length, 0);
  }
  store.addManualSession({ ...valid, endedAt: options.now }, options);
  assert.equal(store.sessions()[0].seconds, 120);
});

test('manual sessions reject all overlaps but allow adjacent records and real pause gaps', (t) => {
  const { store, project, task, add } = setup(t),
    other = store.addLocalTask({ projectId: project.id, title: 'Other work' });
  add(0, 30);
  for (const [start, end] of [
    [0, 30],
    [5, 10],
    [-5, 35],
    [-5, 5],
    [25, 35],
  ])
    assert.throws(() => add(start, end, other.id), /기존 집중 기록/);
  add(-10, 0);
  add(30, 40);
  store.addSession({
    id: 'paused-session',
    taskId: task.id,
    mode: 'free',
    targetSeconds: 0,
    startedAt: base + 60 * 60000,
    endedAt: base + 90 * 60000,
    seconds: 1200,
    segments: [
      { start: base + 60 * 60000, end: base + 70 * 60000 },
      { start: base + 80 * 60000, end: base + 90 * 60000 },
    ],
  });
  add(70, 80);
  assert.equal(store.sessions().length, 5);
});

test('active timer overlap checks respect pauses and pomodoro end without changing the timer', (t) => {
  const { store, task } = setup(t);
  let now = base;
  const timer = new Timer(store, { now: () => now }),
    add = (start, end) =>
      store.addManualSession(
        { taskId: task.id, startedAt: base + start * 60000, endedAt: base + end * 60000 },
        { now },
      );
  timer.start(task.id, 'free');
  now = base + 10 * 60000;
  const running = store.getSetting('activeTimer');
  assert.throws(() => add(0, 5), /현재 타이머/);
  add(-10, 0);
  assert.deepEqual(store.getSetting('activeTimer'), running);
  assert.equal(timer.state.status, 'running');
  timer.pause();
  now = base + 20 * 60000;
  const paused = store.getSetting('activeTimer');
  assert.throws(() => add(5, 10), /현재 타이머/);
  add(10, 20);
  assert.deepEqual(store.getSetting('activeTimer'), paused);
  timer.stop();
  timer.start(task.id, 'pomo', 5);
  now = base + 30 * 60000;
  assert.throws(() => add(20, 25), /현재 타이머/);
  add(25, 30);
  assert.equal(timer.state.status, 'running');
  timer.tick();
  assert.equal(timer.state, null);
  assert.equal(store.sessions().length, 5);
});

test('manual sessions split across dates, survive portable export/import and use existing deletion behavior', async (t) => {
  const { store, task } = setup(t),
    { secondsInDay, dayKey } = await import('../src/utils.ts');
  const start = new Date(2026, 10, 2, 23, 50).getTime(),
    end = new Date(2026, 10, 3, 0, 20).getTime();
  const session = store.addManualSession(
    { taskId: task.id, startedAt: start, endedAt: end },
    { now: end },
  );
  assert.equal(secondsInDay(session, dayKey(new Date(start))), 600);
  assert.equal(secondsInDay(session, dayKey(new Date(end))), 1200);
  const doc = exportRecords(store),
    target = new Store(':memory:', { seed: false });
  t.after(() => target.close());
  const result = importRecords(target, doc, [{ sourceTaskId: task.id, targetTaskId: '' }]);
  assert.equal(result.added, 1);
  assert.deepEqual(target.sessions(), [session]);
  target.deleteSession(session.id);
  assert.equal(target.sessions().length, 0);
  assert.equal(importRecords(target, doc, []).skipped, 1);
  assert.equal(target.sessions().length, 0);
});

test('a record can bring its own task: in a project, or in 미분류, which is made once', (t) => {
  const { store, project } = setup(t),
    at = (minute) => base + minute * 60000,
    options = { now: at(600) };
  const add = (newTask, from, to) =>
    store.addManualSession({ newTask, startedAt: at(from), endedAt: at(to) }, options);
  // Nothing is made for a record that is refused.
  assert.throws(() => add({ title: '  ', projectId: 'inbox' }, 0, 30), /이름/);
  assert.throws(() => add({ title: 'x', projectId: 'missing' }, 0, 30), /프로젝트/);
  assert.throws(() => add({ title: 'x', projectId: 'inbox' }, 0, 900), /지나지 않은/);
  assert.equal(store.projects().length, 1);
  assert.equal(store.tasks().length, 1);
  const first = add({ title: ' 반죽 연습 ', projectId: 'inbox' }, 0, 30),
    second = add({ title: 'Other', projectId: 'inbox' }, 30, 60),
    third = add({ title: 'Third', projectId: project.id }, 60, 90);
  const inbox = store.projects().filter((p) => p.isInbox);
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].name, '미분류');
  assert.equal(store.task(first.taskId).title, '반죽 연습');
  assert.equal(store.task(first.taskId).projectId, inbox[0].id);
  assert.equal(store.task(second.taskId).projectId, inbox[0].id);
  assert.equal(store.task(third.taskId).projectId, project.id);
  // Put away, it is not used again; the next task starts another.
  store.archiveProject(inbox[0].id, true);
  assert.notEqual(store.ensureInbox().id, inbox[0].id);
});

test('the inbox Apple’s reminders already have is the one used', (t) => {
  const { store } = setup(t),
    reminders = store.addProject({ name: '미리알림' });
  store.setSetting('reminderProjectId', reminders.id);
  assert.equal(store.projectId('inbox'), reminders.id);
  assert.equal(store.projectId('anything'), 'anything');
});

test('a record can be given to another task; untouched times keep how it was measured', (t) => {
  const { store, project, task, add } = setup(t),
    other = store.addLocalTask({ projectId: project.id, title: 'Other work' });
  const timed = {
    id: 'timed',
    taskId: task.id,
    mode: 'pomo',
    targetSeconds: 1500,
    startedAt: base,
    endedAt: base + 40 * 60000,
    seconds: 1500,
    segments: [
      { start: base, end: base + 10 * 60000 },
      { start: base + 25 * 60000, end: base + 40 * 60000 },
    ],
    stepId: 'step',
    stepTitle: 'One of the first task’s steps',
  };
  store.addSession(timed);
  // Another record in its pause does not stand in the way of naming another task.
  add(12, 20);
  const same = { startedAt: timed.startedAt, endedAt: timed.endedAt };
  assert.deepEqual(store.updateSession('timed', { taskId: task.id, ...same }), timed);
  const given = store.updateSession('timed', { taskId: other.id, ...same });
  assert.deepEqual(given, { ...timed, taskId: other.id, stepId: '', stepTitle: '' });
  assert.throws(() => store.updateSession('timed', { taskId: 'missing' }), /업무를 선택/);
  assert.throws(
    () => store.updateSession('timed', { taskId: task.id, startedAt: base + 60000 }),
    /겹쳐요/,
  );
  assert.equal(store.sessions().find((s) => s.id === 'timed').taskId, other.id);
  const moved = store.updateSession('timed', {
    taskId: task.id,
    startedAt: base + 25 * 60000,
    endedAt: timed.endedAt,
  });
  assert.equal(moved.mode, 'manual');
  assert.equal(moved.taskId, task.id);
  assert.equal(moved.seconds, 900);
});

test('a length finds its own place: ending now, else the latest gap that holds it', async () => {
  const { recordSlot, setDayStartHour } = await import('../src/utils.ts');
  const day = '2026-11-02',
    at = (hour, minute = 0, second = 0) => new Date(2026, 10, 2, hour, minute, second).getTime(),
    busy = [
      { start: at(14), end: at(15) },
      { start: at(9), end: at(10) },
      { start: at(10, 30), end: at(12) },
    ],
    slot = (length, now, taken = busy, key = day) => recordSlot(taken, key, length * 60000, now);
  assert.deepEqual(slot(30, at(16, 10, 20)).slot, { start: at(15, 40), end: at(16, 10) });
  // Two hours do not fit since three o'clock, nor would they at noon to two if it were less.
  assert.deepEqual(slot(120, at(16, 10)).slot, { start: at(12), end: at(14) });
  assert.deepEqual(slot(130, at(16, 10)).slot, { start: at(6, 50), end: at(9) });
  const full = slot(600, at(16, 10));
  assert.equal(full.slot, null);
  assert.equal(full.longest, 9 * 3600000);
  // Seconds are used only when the gap needs them.
  const tight = [
    { start: at(0), end: at(10, 0, 30) },
    { start: at(11, 0, 30), end: at(12) },
  ];
  assert.deepEqual(slot(60, at(12), tight).slot, { start: at(10, 0, 30), end: at(11, 0, 30) });
  // A day that starts at four runs into the next morning: midnight comes first.
  setDayStartHour(4);
  try {
    const later = new Date(2026, 10, 4).getTime(),
      midnight = new Date(2026, 10, 3).getTime();
    assert.deepEqual(slot(60, later).slot, { start: midnight - 3600000, end: midnight });
    // Still today at one in the morning, and free: it ends now.
    assert.equal(slot(60, midnight + 3600000).slot.end, midnight + 3600000);
    assert.equal(slot(23 * 60, later, []).slot.end, midnight + 4 * 3600000);
  } finally {
    setDayStartHour(0);
  }
});
