// Everything that can be done to the records and taken back again (electron/data.cjs): the same
// commands the desktop app and the web app answer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Store } = require('../electron/store.cjs');
const { Timer } = require('../electron/timer.cjs');
const { createExtras } = require('../electron/extras.cjs');
const { createData } = require('../electron/data.cjs');
const { shift } = require('../electron/repeat.mjs');
const { dayOf, moment } = require('../electron/events.cjs');

const HOUR = 3600000;
/** A workspace at ten in the morning of a Tuesday, with a project and a task in it. */
function workspace(t, preferences = {}) {
  let now = new Date(2026, 11, 29, 10).getTime();
  const store = new Store(':memory:'),
    said = [];
  store.updatePreferences(preferences);
  const timer = new Timer(store, { now: () => now });
  const extras = createExtras({
    app: { isPackaged: false },
    store,
    timer,
    powerMonitor: { getSystemIdleTime: () => 0 },
    globalShortcut: {},
    notify: (title, body) => said.push(`${title} | ${body}`),
    notice() {},
    play() {},
    broadcast() {},
    stopSession() {},
    testing: true,
    now: () => now,
  });
  const data = createData({ store, timer, extras, now: () => now });
  const run = async (name, payload) => (await data.command(name, payload)).result;
  const project = store.addProject({ name: '공학수학' }),
    task = store.addLocalTask({ projectId: project.id, title: '오답 정리' });
  t.after(() => store.close());
  return {
    store,
    timer,
    extras,
    run,
    project,
    task,
    said,
    now: () => now,
    today: () => dayOf(now),
    at: (hour, days = 0) => moment(shift(dayOf(now), days), hour * 60),
    to: (hour, days = 0) => {
      now = moment(shift(dayOf(now), days), hour * 60);
      return now;
    },
    skip: (ms) => (now += ms),
    form: (more) => ({ projectId: project.id, title: '업무', notes: '', tags: [], ...more }),
  };
}
/** Everything in the records but for when it was last touched. */
const contents = (store) =>
  JSON.stringify(
    [
      'projects',
      'tasks',
      'sessions',
      'plans',
      'plan_series',
      'events',
      'goals',
      'dones',
      'trash',
      'deleted_sessions',
    ].map((table) => store.db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()),
  );

test('every change is one step back and one step on again', async (t) => {
  const w = workspace(t),
    { store, run, project, task } = w;
  store.addManualSession(
    { taskId: task.id, startedAt: w.at(8), endedAt: w.at(9) },
    { now: w.now() },
  );
  const plan = await run('plan:add', { taskId: task.id, startAt: w.at(13), endAt: w.at(14) });
  const steps = [
    ['project:update', { id: project.id, name: "수학 '개정'", color: '#112233', mark: '' }],
    ['task:add', w.form()],
    ['task:update', { id: task.id, ...w.form({ title: '줄\n바꿈', dueDate: '2027-01-02' }) }],
    ['task:complete', { id: task.id, completed: true }],
    ['task:extras', { id: task.id, addStep: '첫 단계' }],
    ['task:copy', { id: task.id }],
    ['project:copy', { id: project.id }],
    ['plan:move', { id: plan.id, startAt: w.at(15), endAt: w.at(16) }],
    ['plan:delete', { id: plan.id }],
    ['event:add', { title: '치과', start: w.at(11), end: w.at(12) }],
    ['goal:save', { name: '기말고사', date: '2027-01-10' }],
    ['session:delete', { id: store.sessions()[0].id }],
    ['template:save', { projectId: project.id, name: '한 학기' }],
    ['tasks:change', { ids: [task.id], archived: true }],
    ['task:delete', { id: task.id }],
    ['project:delete', { id: project.id }],
  ];
  const seen = [contents(store)];
  for (const [name, payload] of steps) {
    const { undo } = await run(name, payload);
    assert.ok(undo, `${name} can be taken back`);
    seen.push(contents(store));
  }
  for (let at = steps.length; at > 0; at--) {
    assert.equal(contents(store), seen[at]);
    const { name } = await run('undo');
    assert.ok(name.length > 1);
    assert.equal(contents(store), seen[at - 1], `${steps[at - 1][0]} is taken back whole`);
  }
  for (let at = 1; at <= steps.length; at++) {
    await run('redo');
    assert.equal(contents(store), seen[at], `${steps[at - 1][0]} is done again`);
  }
  await assert.rejects(run('redo'), /다시 할 것이 없어요/);
});

test('an earlier step is taken back alone, unless what it changed was changed again', async (t) => {
  const { run, store, task, form } = workspace(t);
  const other = await run('task:add', form({ title: '다른 업무' }));
  const first = await run('task:delete', { id: task.id });
  await run('task:extras', { id: other.id, priority: 2 });
  await run('undo', { step: first.undo });
  assert.equal(store.task(task.id).title, '오답 정리');
  assert.equal(store.task(other.id).priority, 2);
  const renamed = await run('task:update', { id: task.id, ...form({ title: '하나' }) });
  await run('task:update', { id: task.id, ...form({ title: '둘' }) });
  await assert.rejects(run('undo', { step: renamed.undo }), /그 뒤에 또 바꾼/);
  assert.equal(store.task(task.id).title, '둘');
  // A new change after going back leaves nothing to go on to.
  await run('undo');
  await run('task:extras', { id: task.id, stuck: true });
  await assert.rejects(run('redo'), /다시 할 것이 없어요/);
});

test('what is deleted waits thirty days with everything that belongs to it', async (t) => {
  const w = workspace(t),
    { run, store, project, task } = w;
  store.addManualSession(
    { taskId: task.id, startedAt: w.at(8), endedAt: w.at(9) },
    { now: w.now() },
  );
  await run('plan:add', { taskId: task.id, startAt: w.at(13), endAt: w.at(14) });
  const before = [store.sessions(), store.plans(), store.tasks()];
  await run('project:delete', { id: project.id });
  assert.deepEqual([store.projects(), store.tasks(), store.sessions()], [[], [], []]);
  const [entry] = store.trash();
  assert.deepEqual(
    [entry.kind, entry.title, entry.detail.tasks, entry.detail.seconds],
    ['project', '공학수학', 1, 3600],
  );
  const back = await run('trash:restore', { id: entry.id });
  assert.deepEqual([back.kind, back.ids], ['project', [project.id]]);
  assert.deepEqual([store.sessions(), store.plans(), store.tasks()], before);
  assert.equal(store.trash().length, 0);
  // A task whose project is gone for good comes back among the loose ones.
  await run('task:delete', { id: task.id });
  await run('project:delete', { id: project.id });
  const [gone, loose] = store.trash();
  await run('trash:empty', { id: gone.id });
  await run('trash:restore', { id: loose.id });
  assert.equal(store.projects().find((one) => one.isInbox).id, store.task(task.id).projectId);
  assert.equal(store.sessions().length, 1);
  // A record deleted and put back can be taken in from a file again.
  const [session] = store.sessions();
  await run('session:delete', { id: session.id });
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM deleted_sessions').get().n, 1);
  await run('trash:restore', { id: store.trash()[0].id });
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM deleted_sessions').get().n, 0);
  // Thirty days on, it is gone.
  await run('task:delete', { id: task.id });
  store.sweepTrash(Date.now() + 29 * 24 * HOUR);
  assert.equal(store.trash().length, 1);
  store.sweepTrash(Date.now() + 31 * 24 * HOUR);
  assert.equal(store.trash().length, 0);
});

test('a task that repeats is due the next time once it is ticked off', async (t) => {
  const w = workspace(t),
    { run, store } = w;
  const weekly = { every: 'week', interval: 1, days: [5], until: '2027-01-08' };
  const quiz = await run(
    'task:add',
    w.form({
      title: '화학 퀴즈',
      dueDate: '2027-01-01',
      dueTime: '18:00',
      startDate: '2026-12-30',
      repeat: weekly,
    }),
  );
  await run('task:extras', { id: quiz.id, addStep: '요약', progressTotal: 30, progressDone: 30 });
  await run('task:extras', { id: quiz.id, toggleStep: store.task(quiz.id).steps[0].id });
  w.to(20, 3);
  const done = await run('task:complete', { id: quiz.id, completed: true });
  assert.equal(done.next, '2027-01-08');
  const now = store.task(quiz.id);
  assert.deepEqual(
    [now.completed, now.dueDate, now.dueTime, now.startDate, now.steps[0].done, now.progressDone],
    [false, '2027-01-08', '18:00', '2027-01-06', false, 0],
  );
  const [line] = store.dones();
  assert.deepEqual([line.taskId, line.due, line.at], [quiz.id, '2027-01-01', w.now()]);
  // Ticked by mistake, some time ago: it is due that day again.
  await run('done:remove', { id: line.id });
  assert.deepEqual([store.task(quiz.id).dueDate, store.dones().length], ['2027-01-01', 0]);
  await run('task:complete', { id: quiz.id, completed: true });
  // The last time ends it, like any other task.
  await run('task:complete', { id: quiz.id, completed: true });
  assert.equal(store.task(quiz.id).completed, true);
  // One that was left lying is due the next time from today on, not on days long past.
  const daily = await run(
    'task:add',
    w.form({ title: '영어 단어', repeat: { every: 'day', interval: 1 } }),
  );
  assert.equal(daily.dueDate, w.today());
  w.to(9, 5);
  assert.equal(
    (await run('task:complete', { id: daily.id, completed: true })).next,
    shift(w.today(), 1),
  );
  await assert.rejects(
    run('task:add', w.form({ dueTime: '25:00', dueDate: '2027-01-01' })),
    /마감 시각/,
  );
});

test('time set aside every day: each one is its own, and can be ticked off, moved and dropped', async (t) => {
  const w = workspace(t),
    { run, store, task } = w;
  const first = await run('plan:add', {
    taskId: task.id,
    startAt: w.at(9),
    endAt: w.at(9.5),
    repeat: { every: 'week', interval: 1, days: [1, 2, 3, 4, 5], until: '2027-01-08' },
  });
  const days = () => store.plans().map((plan) => dayOf(plan.startAt).slice(5));
  assert.deepEqual(days(), [
    '12-29',
    '12-30',
    '12-31',
    '01-01',
    '01-04',
    '01-05',
    '01-06',
    '01-07',
    '01-08',
  ]);
  // One day's tick says nothing about the task or about the other days.
  await run('plan:done', { id: first.id, done: true });
  assert.deepEqual(
    [store.task(task.id).completed, store.dones().map((one) => one.planId)],
    [false, [first.id]],
  );
  await run('plan:done', { id: first.id, done: false });
  assert.equal(store.dones().length, 0);
  // One moved, then it and all after it at another hour.
  const third = store.plans()[2];
  await run('plan:move', { id: third.id, startAt: w.at(20, 2), endAt: w.at(21, 2) });
  const fourth = store.plans()[3];
  await run('plan:move', { id: fourth.id, startAt: w.at(7, 3), endAt: w.at(8, 3), scope: 'after' });
  const hours = () => store.plans().map((plan) => new Date(plan.startAt).getHours());
  assert.deepEqual(hours(), [9, 9, 20, 7, 7, 7, 7, 7, 7]);
  // Every other day of it dropped from there on.
  const sixth = store.plans()[5];
  await run('plan:delete', { id: sixth.id, scope: 'after' });
  assert.deepEqual(days(), ['12-29', '12-30', '12-31', '01-01', '01-04']);
  w.to(9, 100);
  assert.deepEqual(store.growSeries(w.now()), [], 'and nothing more of it is laid out');
  await run('undo');
  assert.equal(days().length, 9);
});

test('a repeating plan without an end goes on being laid out as the days pass', async (t) => {
  const w = workspace(t),
    { run, store, task } = w;
  await run('plan:add', {
    taskId: task.id,
    startAt: w.at(22),
    endAt: w.at(23),
    repeat: { every: 'day', interval: 1 },
  });
  const count = store.plans().length;
  assert.ok(count > 190);
  // One dropped by hand does not come back.
  await run('plan:delete', { id: store.plans()[5].id });
  w.to(9, 10);
  w.extras.tick();
  assert.equal(store.plans().length, count - 1 + 10);
  // The task finished, its time is no longer set aside… and a plan by itself becomes one of many.
  const single = await run('plan:add', {
    taskId: task.id,
    startAt: w.at(8, 1),
    endAt: w.at(8.5, 1),
  });
  await run('plan:repeat', {
    id: single.id,
    repeat: { every: 'week', interval: 2, days: [6], until: '2027-02-28' },
  });
  const mine = store.plans().filter((plan) => plan.seriesId === store.plan(single.id).seriesId);
  assert.ok(mine.length > 2);
  await run('plan:repeat', { id: single.id, repeat: null });
  assert.equal(store.plan(single.id).seriesId, '');
  assert.equal(store.plans().filter((plan) => new Date(plan.startAt).getHours() === 8).length, 1);
});

test('the app’s own events: made, changed and deleted for one day, from a day on, or all', async (t) => {
  const w = workspace(t),
    { run, store } = w;
  const made = await run('event:add', {
    title: ' 회로이론 ',
    start: w.at(10),
    end: w.at(11.25),
    place: '공학관',
    repeat: { every: 'week', interval: 1, days: [2], until: '2027-02-28' },
  });
  const seen = () =>
    store
      .eventsBetween(w.at(0), w.at(0, 60))
      .sort((a, b) => a.startAt - b.startAt)
      .map((one) => `${one.startDay.slice(5)} ${new Date(one.startAt).getHours()} ${one.title}`);
  assert.equal(seen().length, 9);
  const id = (day, of = made.id) => `own:${of}@${day}`;
  assert.deepEqual(await run('event:edit', { id: id('2027-01-05'), title: '휴강' }), {
    ask: 'repeat',
  });
  const one = await run('event:edit', {
    id: id('2027-01-05'),
    title: '보강',
    start: w.at(18, 8),
    end: w.at(19, 8),
    scope: 'one',
  });
  assert.equal(one.day, '2027-01-06');
  assert.deepEqual(seen().slice(0, 3), ['12-29 10 회로이론', '01-06 18 보강', '01-12 10 회로이론']);
  // From the 19th on, on Wednesdays at one.
  const later = await run('event:edit', {
    id: id('2027-01-19'),
    start: w.at(13, 22),
    end: w.at(14.25, 22),
    scope: 'after',
  });
  assert.deepEqual(seen().slice(2, 5), [
    '01-12 10 회로이론',
    '01-20 13 회로이론',
    '01-27 13 회로이론',
  ]);
  assert.equal(later.event.repeat.until, '2027-03-01', 'as many times as there were');
  assert.equal(store.event(made.id).repeat.until, '2027-01-18');
  // All of the later ones: another name, whole days.
  await run('event:edit', {
    id: id('2027-01-27', later.event.id),
    title: '답사',
    allDay: true,
    start: '2027-01-27',
    end: '2027-01-28',
    scope: 'all',
  });
  assert.deepEqual(
    store
      .eventsBetween(w.at(0, 22), w.at(0, 23))
      .map((event) => [event.title, event.allDay, event.endDay]),
    [['답사', true, '2027-01-21']],
  );
  assert.deepEqual(await run('event:delete', { id: id('2027-01-27', later.event.id) }), {
    ask: 'repeat',
  });
  await run('event:delete', { id: id('2027-01-27', later.event.id), scope: 'one' });
  await run('event:delete', { id: id('2027-02-10', later.event.id), scope: 'after' });
  assert.deepEqual(seen().slice(3), ['01-20 0 답사', '02-03 0 답사']);
  await run('event:delete', { id: id('2027-02-03', later.event.id), scope: 'all' });
  assert.equal(store.trash()[0].title, '답사');
  await run('trash:restore', { id: store.trash()[0].id });
  assert.deepEqual(seen().slice(3), ['01-20 0 답사', '02-03 0 답사']);
  for (const bad of [
    { title: '', start: w.at(1), end: w.at(2) },
    { title: '낮잠', start: w.at(2), end: w.at(2) },
    { title: '여행', allDay: true, start: '2027-02-30', end: '2027-03-01' },
    { title: '낮잠', start: w.at(2), end: w.at(3), repeat: { every: 'day', interval: 0 } },
  ])
    await assert.rejects(run('event:add', bad));
});

test('several goals: the next one is counted down to, unless another is pinned', async (t) => {
  const w = workspace(t),
    { run, store } = w,
    top = () => store.getSetting('preferences').goalName;
  const exam = await run('goal:save', {
    name: '기말고사',
    date: '2027-01-10',
    endDate: '2027-01-14',
  });
  const toeic = await run('goal:save', { name: '토익', date: '2027-01-03' });
  assert.equal(top(), '토익');
  await run('goal:save', { id: exam.id, name: '기말', date: '2027-01-10', pinned: true });
  assert.equal(top(), '기말');
  await run('goal:delete', { id: exam.id });
  assert.deepEqual([top(), store.goals().length, store.trash()[0].kind], ['토익', 1, 'goal']);
  await run('undo');
  assert.equal(top(), '기말');
  // The one goal an earlier version kept joins the list, once.
  store.db.exec('DELETE FROM goals');
  store.setSetting('preferences', { goalName: '중간고사', goalDate: '2026-10-20' });
  store.adoptGoal();
  store.adoptGoal();
  assert.deepEqual(
    store.goals().map((goal) => goal.name),
    ['중간고사'],
  );
  assert.ok(toeic.id);
});

test('several tasks change together, and a day keeps the goal it had', async (t) => {
  const w = workspace(t, { dailyGoalType: 'time', dailyGoalTarget: 120 }),
    { run, store, form } = w;
  const list = [];
  for (const title of ['가', '나', '다']) list.push((await run('task:add', form({ title }))).id);
  const project = await run('project:add', { name: '새 학기', color: '' });
  const { undo } = await run('tasks:change', {
    ids: list,
    projectId: project.id,
    dueDate: '2027-01-04',
    addTag: '과제',
    priority: 2,
  });
  for (const id of list) {
    const task = store.task(id);
    assert.deepEqual(
      [task.projectId, task.dueDate, task.tags, task.priority],
      [project.id, '2027-01-04', ['과제'], 2],
    );
  }
  await run('undo', { step: undo });
  assert.equal(store.task(list[0]).dueDate, '');
  await run('tasks:change', { ids: list, delete: true });
  assert.equal(store.trash().length, 3);
  await assert.rejects(run('tasks:change', { ids: ['없음'], completed: true }), /찾을 수 없어요/);
  const log = store.getSetting('goalLog');
  assert.deepEqual([log.length, log[0].from, log[1].target], [2, '', 120]);
});

test('events, deadlines and plans are announced ahead of their time, each once', async (t) => {
  const w = workspace(t, { eventAlert: 10, dueAlert: 60, planAlert: 5 }),
    { run, said, extras, form, task } = w;
  await run('event:add', { title: '치과', start: w.at(11), end: w.at(12), place: '3층' });
  await run('event:add', { title: '조용한 일정', start: w.at(11), end: w.at(12), alert: -1 });
  await run('event:add', {
    title: '생일',
    allDay: true,
    start: shift(w.today(), 1),
    end: shift(w.today(), 1),
  });
  await run('task:add', form({ title: '보고서', dueDate: w.today(), dueTime: '18:00' }));
  await run('plan:add', { taskId: task.id, startAt: w.at(13), endAt: w.at(14) });
  const until = (hour) => {
    for (const end = w.at(hour); w.now() < end; extras.tick()) w.skip(20000);
  };
  until(19);
  assert.deepEqual(said, [
    '10분 뒤 일정 | 치과 · 11:00–12:00 · 3층',
    '5분 뒤 시작 | 오답 정리 · 13:00–14:00',
    '마감 1시간 전 | 보고서 · 18:00까지',
  ]);
  said.length = 0;
  w.to(8.99, 1);
  extras.tick();
  w.to(9.01);
  extras.tick();
  assert.deepEqual(said, ['오늘 일정 | 생일']);
});

test('a session stopped by mistake goes on as the same one', async (t) => {
  const w = workspace(t),
    { timer, store, task } = w;
  timer.start(task.id, 'pomo', 30);
  w.to(10.2);
  const stopped = timer.stop();
  w.to(10.25);
  const again = timer.reopen(stopped.id);
  assert.deepEqual(
    [again.status, again.targetSeconds, store.sessions().length],
    ['running', 1800, 0],
  );
  w.to(10.3);
  const saved = timer.stop();
  assert.deepEqual([saved.id, saved.segments.length], [stopped.id, 2]);
  assert.equal(Math.round(saved.seconds), 900);
  w.to(12);
  assert.throws(() => timer.reopen(saved.id), /한 시간/);
});
