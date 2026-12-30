// Time that is measured first and named afterwards (electron/subjects.cjs, ensureLoose), and one
// record made into two.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Store } = require('../electron/store.cjs');
const { Timer } = require('../electron/timer.cjs');
const { createExtras } = require('../electron/extras.cjs');
const { createData } = require('../electron/data.cjs');
const { Spaces } = require('../electron/spaces.cjs');
const { exportRecords, importRecords, previewRecords } = require('../electron/records.cjs');
const { createHost } = require('../web/core/host.cjs');

const MINUTE = 60000,
  HOUR = 60 * MINUTE;
/** Ten in the morning of a Tuesday, with one project and one task. */
function workspace(t, preferences = {}) {
  let now = new Date(2026, 11, 29, 10).getTime();
  const store = new Store(':memory:'),
    shortcuts = {};
  store.updatePreferences(preferences);
  const timer = new Timer(store, {
    now: () => now,
    onComplete: (session) => extras.onSessionEnd(session, { completed: true }),
  });
  const extras = createExtras({
    app: { isPackaged: false, setLoginItemSettings() {} },
    store,
    timer,
    powerMonitor: { getSystemIdleTime: () => 0 },
    globalShortcut: {
      register: (keys, run) => (shortcuts[keys] = run),
      unregisterAll() {},
    },
    notify() {},
    notice() {},
    play() {},
    broadcast() {},
    stopSession: () => timer.stop(),
    now: () => now,
  });
  const data = createData({ store, timer, extras, now: () => now });
  const project = store.addProject({ name: '밤식빵 납품' }),
    task = store.addLocalTask({ projectId: project.id, title: '견적 정리' });
  t.after(() => store.close());
  const w = {
    store,
    timer,
    extras,
    shortcuts,
    project,
    task,
    run: async (name, payload) => (await data.command(name, payload)).result,
    now: () => now,
    skip: (ms) => (now += ms),
    /** Times something with nothing chosen and stops it; resolves to its record. */
    async measure(ms, payload = { mode: 'free' }) {
      await w.run('timer:loose', payload);
      now += ms;
      timer.stop();
      return store.sessions()[0];
    },
    named: (id) => store.task(store.sessions().find((one) => one.id === id).taskId).title,
  };
  return w;
}

test('starts with nothing chosen, in either way of measuring, and is in no list', async (t) => {
  const w = workspace(t);
  await assert.rejects(w.run('timer:loose', { mode: 'pomo', minutes: 0 }), /1–240분/);
  assert.equal(w.timer.state, null);
  const state = await w.run('timer:loose', { mode: 'pomo', minutes: 25 });
  assert.equal(state.targetSeconds, 1500);
  await assert.rejects(w.run('timer:loose', {}), /종료한 후/);
  // Not a step: there is nothing to take back.
  assert.equal(w.store.journal.top(), null);
  w.skip(10 * MINUTE);
  w.timer.pause();
  w.skip(5 * MINUTE);
  w.timer.resume();
  w.timer.extend(5);
  w.skip(20 * MINUTE);
  w.timer.tick();
  assert.equal(w.timer.state, null);
  const [record] = w.store.sessions();
  assert.equal(record.seconds, 1800);
  assert.ok(w.store.isLoose(record.taskId));
  const snapshot = w.store.snapshot();
  assert.deepEqual(
    snapshot.tasks.map((task) => task.title),
    ['견적 정리'],
  );
  assert.deepEqual(
    snapshot.projects.map((project) => project.name),
    ['밤식빵 납품'],
  );
  assert.deepEqual(
    snapshot.subjects.map(({ title, event }) => [title, event.key]),
    [['이름 없는 집중', 'loose']],
  );
  // One for the whole workspace, and it can be gone on with like any other.
  w.timer.reopen(record.id);
  w.skip(MINUTE);
  w.timer.stop();
  await w.measure(HOUR);
  assert.equal(w.store.subjects().length, 1);
  assert.throws(
    () => w.store.setSubject(record.taskId, { projectId: w.project.id }),
    /일정을 찾을 수 없어요/,
  );
  assert.equal(w.store.makeUpOf(w.project.id).tasks.length, 1);
});
test('without a payload it goes by the settings, and the shortcut starts it too', async (t) => {
  const w = workspace(t, { defaultMode: 'pomo', defaultMinutes: 45 });
  await w.run('timer:loose', {});
  assert.equal(w.timer.state.targetSeconds, 2700);
  w.timer.stop();
  w.extras.applyPrefs();
  const toggle = Object.entries(w.shortcuts).find(([keys]) => keys.endsWith('+P'))[1];
  toggle();
  assert.ok(w.store.isLoose(w.timer.state.taskId));
  toggle();
  assert.equal(w.timer.state.status, 'paused');
  toggle();
  assert.equal(w.timer.state.status, 'running');
});
test('is given a name while it runs: a task there is, and back again', async (t) => {
  const w = workspace(t);
  await assert.rejects(w.run('timer:name', { taskId: w.task.id }), /재고 있는 시간이 없어요/);
  w.store.updateTaskExtras(w.task.id, { steps: [{ title: '단가' }] });
  const [step] = w.store.task(w.task.id).steps;
  w.store.updateTaskExtras(w.task.id, { activeStep: step.id });
  await w.run('timer:loose', { mode: 'free' });
  w.skip(10 * MINUTE);
  await assert.rejects(w.run('timer:name', { taskId: 'nothing' }), /진행 중인 업무/);
  await w.run('timer:name', { taskId: w.task.id });
  assert.equal(w.timer.state.taskId, w.task.id);
  assert.equal(w.timer.state.stepId, step.id);
  await assert.rejects(w.run('timer:name', { taskId: w.task.id }), /이미 이름이/);
  await w.run('timer:name', { back: true });
  assert.ok(w.store.isLoose(w.timer.state.taskId));
  assert.equal(w.timer.state.stepId, '');
  await assert.rejects(w.run('timer:name', { back: true }), /되돌릴 것이 없어요/);
  await w.run('timer:name', { taskId: w.task.id });
  w.skip(10 * MINUTE);
  w.timer.stop();
  // All of it is that task's, from the beginning.
  assert.equal(w.store.sessions()[0].seconds, 1200);
  assert.equal(w.named(w.store.sessions()[0].id), '견적 정리');
});
test('a new task made while it runs is a step, and taking it back leaves the time', async (t) => {
  const w = workspace(t);
  await w.run('timer:loose', { mode: 'free' });
  await assert.rejects(
    w.run('timer:name', { newTask: { title: ' ', projectId: 'inbox' } }),
    /이름을 적어/,
  );
  const named = await w.run('timer:name', {
    newTask: { title: '전화 회의', projectId: 'inbox' },
  });
  assert.equal(w.store.task(w.timer.state.taskId).title, '전화 회의');
  w.skip(5 * MINUTE);
  await w.run('undo', { step: named.undo });
  assert.ok(w.store.isLoose(w.timer.state.taskId));
  assert.equal(w.store.tasks().length, 1);
  w.skip(5 * MINUTE);
  w.timer.stop();
  assert.equal(w.store.sessions()[0].seconds, 600);
  // Once a record hangs on the task it stays, and that is said in words.
  await w.run('timer:loose', { mode: 'free' });
  await w.run('timer:name', { newTask: { title: '메일', projectId: w.project.id } });
  w.skip(5 * MINUTE);
  w.timer.stop();
  await assert.rejects(w.run('undo'), /남긴 기록이 있어서/);
  assert.equal(w.named(w.store.sessions()[0].id), '메일');
});
test('is given a name afterwards: a task, a new one, or an event, each one step', async (t) => {
  const w = workspace(t);
  const record = await w.measure(HOUR);
  await w.run('session:update', { id: record.id, taskId: w.task.id });
  assert.equal(w.named(record.id), '견적 정리');
  // How it was measured stays as it was.
  assert.equal(w.store.sessions()[0].mode, 'free');
  await w.run('undo');
  assert.equal(w.named(record.id), '이름 없는 집중');
  // Refused, it leaves no task behind.
  await assert.rejects(
    w.run('session:update', {
      id: record.id,
      newTask: { title: '장보기', projectId: 'inbox' },
      endedAt: Date.now() + HOUR,
    }),
    /아직 지나지 않은/,
  );
  assert.equal(w.store.tasks().length, 1);
  await w.run('session:update', {
    id: record.id,
    newTask: { title: '장보기', projectId: 'inbox' },
  });
  assert.equal(w.named(record.id), '장보기');
  await w.run('undo');
  assert.equal(w.named(record.id), '이름 없는 집중');
  assert.equal(w.store.tasks().length, 1);
  await w.run('session:update', {
    id: record.id,
    event: { id: 'own:a', key: 'own:a', title: '화학 실험', color: '', calendar: '' },
  });
  assert.equal(w.named(record.id), '화학 실험');
});
test('a name given in the break is what goes on after it', async (t) => {
  const w = workspace(t, {
    breakMode: 'fixed',
    breakMinutes: 5,
    autoStartBreak: true,
    autoStartNext: true,
  });
  await w.run('timer:loose', { mode: 'pomo', minutes: 25 });
  w.skip(25 * MINUTE);
  w.timer.tick();
  await w.run('session:update', { id: w.store.sessions()[0].id, taskId: w.task.id });
  w.skip(5 * MINUTE);
  w.extras.tick();
  assert.equal(w.timer.state.taskId, w.task.id);
});
test('a record is made into two around a moment, and back into one', async (t) => {
  const w = workspace(t);
  await w.run('timer:loose', { mode: 'pomo', minutes: 60 });
  const start = w.now();
  w.skip(20 * MINUTE);
  w.timer.pause();
  w.skip(10 * MINUTE);
  w.timer.resume();
  w.skip(30 * MINUTE);
  w.timer.stop();
  const [whole] = w.store.sessions();
  // Inside a stretch.
  const { first, second } = await w.run('session:split', {
    id: whole.id,
    at: start + 40 * MINUTE,
  });
  assert.deepEqual(
    [first, second].map((one) => [one.seconds / 60, one.segments.length, one.mode]),
    [
      [30, 2, 'pomo'],
      [20, 1, 'pomo'],
    ],
  );
  assert.equal(first.endedAt, second.startedAt);
  assert.equal(second.endedAt, whole.endedAt);
  assert.equal(second.taskId, whole.taskId);
  // What is exported is held against its own rules.
  assert.equal(exportRecords(w.store).sessions.length, 2);
  await w.run('undo');
  assert.deepEqual(w.store.sessions(), [whole]);
  // Inside the pause: it is in neither.
  await w.run('session:split', { id: whole.id, at: start + 25 * MINUTE });
  const [late, early] = w.store.sessions();
  assert.equal(early.endedAt, start + 20 * MINUTE);
  assert.equal(late.startedAt, start + 30 * MINUTE);
  assert.equal(early.seconds + late.seconds, whole.seconds);
  exportRecords(w.store);
});
test('any record can be split, its step with both halves, but not into less than a minute', async (t) => {
  const w = workspace(t);
  w.store.updateTaskExtras(w.task.id, { steps: [{ title: '단가' }] });
  const [step] = w.store.task(w.task.id).steps;
  w.store.updateTaskExtras(w.task.id, { activeStep: step.id });
  const start = w.now();
  w.timer.start(w.task.id, 'free');
  w.skip(10 * MINUTE);
  const { id } = w.timer.stop();
  for (const at of [start, start - 1, start + 10 * MINUTE, NaN, undefined])
    await assert.rejects(w.run('session:split', { id, at }), /사이에서 골라/);
  for (const at of [start + 59000, start + 10 * MINUTE - 59000])
    await assert.rejects(w.run('session:split', { id, at }), /1분은 있어야/);
  await assert.rejects(w.run('session:split', { id: 'nothing', at: start }), /찾을 수 없어요/);
  await w.run('session:split', { id, at: start + MINUTE });
  assert.deepEqual(
    w.store.sessions().map((one) => [one.seconds, one.stepTitle, one.stepId]),
    [
      [540, '단가', step.id],
      [60, '단가', step.id],
    ],
  );
  const manual = await w.run('session:add', {
    taskId: w.task.id,
    startedAt: start - HOUR,
    endedAt: start - 30 * MINUTE,
  });
  await w.run('session:split', { id: manual.id, at: start - 45 * MINUTE });
  assert.equal(w.store.sessions().filter((one) => one.mode === 'manual').length, 2);
  exportRecords(w.store);
});
test('records without a name go into a file and out of it, and are one thing there too', async (t) => {
  const w = workspace(t),
    other = workspace(t);
  await w.measure(HOUR);
  const file = JSON.parse(JSON.stringify(exportRecords(w.store)));
  const [row] = previewRecords(other.store, file).tasks;
  assert.deepEqual([row.loose, row.event, row.projectName], [true, false, '']);
  importRecords(other.store, file, [{ sourceTaskId: row.id, targetTaskId: '' }]);
  assert.ok(other.store.isLoose(other.store.sessions()[0].taskId));
  other.skip(5 * HOUR);
  await other.measure(HOUR);
  assert.equal(other.store.subjects().length, 1);
  assert.equal(other.store.projects().length, 1);
  // Deleted, it finds its way back.
  const { id } = other.store.sessions()[0];
  await other.run('session:delete', { id });
  await other.run('trash:restore', { id: other.store.trash()[0].id });
  assert.ok(other.store.isLoose(other.store.sessions()[0].taskId));
  // From a version that knows nothing of events it comes as a task of theirs, and is known again.
  const old = workspace(t);
  for (const task of file.tasks) delete task.event;
  const [plain] = previewRecords(old.store, file).tasks;
  importRecords(old.store, file, [{ sourceTaskId: plain.id, targetTaskId: '' }]);
  assert.ok(old.store.isLoose(old.store.sessions()[0].taskId));
});
test('a file another version has been at opens with it put right', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plammer-loose-')),
    file = path.join(dir, 'focusdesk.sqlite');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let store = new Store(file);
  const { id } = store.ensureLoose(),
    project = store.addProject({ name: 'A' });
  store.addManualSession({ taskId: id, startedAt: 1000, endedAt: 3601000 });
  store.close();
  // Taken for a task there: moved, renamed and finished.
  const db = new DatabaseSync(file);
  db.prepare('UPDATE tasks SET projectId=?, title=?, completed=1 WHERE id=?').run(
    project.id,
    '그냥 한 일',
    id,
  );
  db.exec('DROP TABLE event_tasks');
  db.close();
  store = new Store(file);
  assert.equal(store.tasks().length, 0);
  const [subject] = store.subjects();
  assert.deepEqual(
    [subject.title, subject.event.key, subject.completed],
    ['이름 없는 집중', 'loose', false],
  );
  store.deleteProject(project.id);
  assert.equal(store.sessions().length, 1);
  store.close();
});
test('a project moved to another workspace leaves the unnamed time where it was', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plammer-loose-')),
    spaces = new Spaces(dir);
  t.after(() => {
    spaces.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const { store } = spaces,
    { id } = store.ensureLoose(),
    project = store.addProject({ name: 'A' });
  store.addTask({ projectId: project.id, title: 'x' });
  store.addManualSession({ taskId: id, startedAt: 1000, endedAt: 3601000 });
  const here = spaces.index.current;
  const summary = spaces.list().find((one) => one.id === here);
  assert.deepEqual([summary.projects, summary.tasks, summary.sessions], [1, 1, 1]);
  const other = spaces.add('둘째').id;
  spaces.send(project.id, other);
  assert.equal(store.sessions().length, 1);
  assert.ok(store.isLoose(store.sessions()[0].taskId));
  spaces.open(other);
  assert.deepEqual(store.subjects(), []);
});
test('statistics and exports say it by its own name, in no project and as no event', async (t) => {
  // Built with the app's name in it (vite.config); here it only has to be there.
  globalThis.__APP_NAME__ = 'Plammer';
  globalThis.__APP_FILE__ = 'plammer';
  const { sessionsCsv, aiSummary, aiMarkdown } = await import('../src/statistics.ts');
  const w = workspace(t);
  await w.measure(HOUR);
  const { sessions, tasks, projects, subjects } = w.store.snapshot(),
    source = {
      sessions,
      // As src/subjects.ts puts them together (withSubjects).
      tasks: [...tasks, ...subjects.map((one) => ({ ...one, projectId: 'loose' }))],
      projects: [...projects, { id: 'loose', name: '이름 없는 집중', color: '#8a8a88' }],
    };
  const [, line] = sessionsCsv(source).trim().split('\r\n');
  assert.match(line, /,free,,이름 없는 집중,/);
  const settings = { dayStartHour: 0, dailyGoalType: 'none' },
    summary = aiSummary(source, settings, w.now());
  assert.deepEqual(summary.events, []);
  assert.deepEqual(summary.unnamed, [
    { title: '이름 없는 집중', project: '', totalFocusSeconds: 3600 },
  ]);
  assert.deepEqual(summary.last7Days.byProject, [{ project: '이름 없는 집중', seconds: 3600 }]);
  assert.equal(summary.tasks.length, 1);
  assert.doesNotMatch(aiMarkdown(source, settings, w.now()), /일정에서/);
});
test('the web app answers the same: start, stop, name, split and back, through a reload', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plammer-loose-web-'));
  let now = Date.now() - 24 * HOUR;
  const notes = [];
  const open = () =>
    createHost({
      dir,
      now: () => now,
      keepRunning: true,
      emit: (kind, value) => kind === 'notify' && notes.push(value),
    });
  let host = open();
  t.after(() => {
    host.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await host.command('onboarding:done', { username: 'Test', goalName: '', goalDate: '' });
  await host.command('timer:loose', { mode: 'free' });
  now += 10 * MINUTE;
  host.close();
  host = open();
  now += 10 * MINUTE;
  const record = await host.command('timer:stop');
  assert.equal(record.seconds, 1200);
  let state = host.snapshot();
  assert.equal(state.subjects.find((one) => one.id === record.taskId).event.key, 'loose');
  await host.command('session:update', {
    id: record.id,
    newTask: { title: '전화 회의', projectId: 'inbox' },
  });
  state = host.snapshot();
  assert.equal(state.tasks.find((one) => one.id === state.sessions[0].taskId).title, '전화 회의');
  await host.command('session:split', { id: record.id, at: record.startedAt + 5 * MINUTE });
  assert.equal(host.snapshot().sessions.length, 2);
  await host.command('undo');
  assert.equal(host.snapshot().sessions.length, 1);
  await host.command('timer:loose', { mode: 'pomo', minutes: 1 });
  now += MINUTE;
  host.tick();
  assert.equal(notes.at(-1).body, '1분 집중했어요.');
  await host.command('timer:loose', { mode: 'free' });
  await host.command('timer:name', { taskId: state.sessions[0].taskId });
  assert.equal(host.snapshot().timer.taskId, state.sessions[0].taskId);
});
