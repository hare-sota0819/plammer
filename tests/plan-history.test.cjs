// What a plan remembers of itself: the time it was first given and how often it was moved since.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Store } = require('../electron/store.cjs');
const { Spaces } = require('../electron/spaces.cjs');
const { GoogleCalendar } = require('../electron/google.cjs');
const { createHost } = require('../web/core/host.cjs');
const { dayOf, moment } = require('../electron/events.cjs');
const { shift } = require('../electron/repeat.mjs');

const MIN = 60000,
  HOUR = 60 * MIN,
  TEN = new Date(2026, 11, 29, 10).getTime();
/** A folder for one test; `close` lets go of what is open in it before it is taken away. */
const folder = (t, close = () => {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-plans-'));
  t.after(() => {
    close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
};
/** What is remembered of a plan. */
const past = ({ createdAt, firstStartAt, firstEndAt, moves }) => [
  createdAt,
  firstStartAt,
  firstEndAt,
  moves,
];
/** The web app's own host at ten in the morning of a Tuesday: the commands both apps answer. */
async function workspace(t) {
  let now = TEN;
  const host = createHost({ dir: folder(t, () => host.close()), now: () => now, version: '1.2.3' }),
    run = (name, payload) => host.command(name, payload);
  await run('onboarding:done', { username: 'Test', goalName: '', goalDate: '' });
  const project = await run('project:add', { name: '밤식빵 가게', color: '#aabbcc' }),
    task = await run('task:add', { projectId: project.id, title: '원가표', notes: '', tags: [] });
  const plans = () => host.snapshot().plans;
  return {
    run,
    project,
    task,
    plans,
    plan: (id) => plans().find((one) => one.id === id),
    now: () => now,
    skip: (ms) => (now += ms),
    at: (hour, days = 0) => moment(shift(dayOf(TEN), days), hour * 60),
    add: (startAt, more) =>
      run('plan:add', { taskId: task.id, startAt, endAt: startAt + HOUR, ...more }),
    move: (id, startAt, length = HOUR, more) =>
      run('plan:move', { id, startAt, endAt: startAt + length, ...more }),
  };
}

test('a new plan remembers its first time, one made along with its task too', async (t) => {
  const w = await workspace(t);
  const plan = await w.add(w.at(13));
  assert.deepEqual(past(plan), [TEN, w.at(13), w.at(14), 0]);
  assert.deepEqual(past(w.plan(plan.id)), past(plan), 'and it is in the snapshot');
  w.skip(MIN);
  const other = await w.add(w.at(15), {
    taskId: '',
    newTask: { title: '새 업무', projectId: w.project.id },
  });
  assert.deepEqual(past(other), [TEN + MIN, w.at(15), w.at(16), 0]);
});

test('within ten minutes a move is a correction; after that it counts and the first time stays', async (t) => {
  const w = await workspace(t),
    { id } = await w.add(w.at(13));
  w.skip(10 * MIN);
  await w.move(id, w.at(14), 2 * HOUR);
  assert.deepEqual(past(w.plan(id)), [TEN, w.at(14), w.at(16), 0]);
  w.skip(1);
  await w.move(id, w.at(17));
  assert.deepEqual(past(w.plan(id)), [TEN, w.at(14), w.at(16), 1]);
  // Straight after a move it still counts: only the making of a plan opens the ten minutes.
  await w.move(id, w.at(9, 1));
  assert.deepEqual(past(w.plan(id)), [TEN, w.at(14), w.at(16), 2]);
  assert.equal(w.plan(id).startAt, w.at(9, 1));
});

test('another length alone, or the same times again, is no move', async (t) => {
  const w = await workspace(t),
    { id } = await w.add(w.at(13));
  w.skip(HOUR);
  await w.move(id, w.at(13), 3 * HOUR);
  await w.move(id, w.at(13), 3 * HOUR);
  assert.deepEqual(past(w.plan(id)), [TEN, w.at(13), w.at(14), 0]);
  assert.equal(w.plan(id).endAt, w.at(16));
  await assert.rejects(w.move(id, w.at(15), MIN));
  assert.equal(w.plan(id).moves, 0, 'nor is one that was refused');
});

test('a copy is a new plan with a first time of its own', async (t) => {
  const w = await workspace(t),
    { id } = await w.add(w.at(13));
  w.skip(HOUR);
  await w.move(id, w.at(15));
  const copy = await w.run('plan:copy', { id, startAt: w.at(9, 1), endAt: w.at(10, 1) });
  assert.deepEqual(past(w.plan(copy.id)), [TEN + HOUR, w.at(9, 1), w.at(10, 1), 0]);
  assert.deepEqual(past(w.plan(id)), [TEN, w.at(13), w.at(14), 1]);
});

test('each time of a repeating plan has its own first time and its own count', async (t) => {
  const w = await workspace(t);
  const first = await w.add(w.at(13), {
    repeat: { every: 'day', interval: 1, until: dayOf(w.at(12, 4)) },
  });
  const ids = w.plans().map((plan) => plan.id);
  assert.equal(ids.length, 5);
  ids.forEach((id, day) =>
    assert.deepEqual(past(w.plan(id)), [TEN, w.at(13, day), w.at(14, day), 0]),
  );
  w.skip(HOUR);
  // Ticking one off moves none of them.
  await w.run('plan:done', { id: first.id, done: true });
  assert.ok(w.plans().every((plan) => plan.moves === 0));
  // One put at the hour that the rest go to afterwards: for it, that is no further move.
  await w.move(ids[2], w.at(16, 2));
  await w.move(ids[1], w.at(16, 1), HOUR, { scope: 'after' });
  assert.deepEqual(
    ids.map((id) => w.plan(id).moves),
    [0, 1, 1, 1, 1],
  );
  ids.forEach((id, day) =>
    assert.deepEqual(past(w.plan(id)).slice(1, 3), [w.at(13, day), w.at(14, day)]),
  );
  await w.move(ids[1], w.at(16, 1), 2 * HOUR, { scope: 'after' });
  assert.deepEqual(
    ids.map((id) => w.plan(id).moves),
    [0, 1, 1, 1, 1],
    'all of them longer, none of them moved',
  );
});

test('it and all after, just laid out: the first times go along', async (t) => {
  const w = await workspace(t);
  await w.add(w.at(13), { repeat: { every: 'day', interval: 1, until: dayOf(w.at(12, 2)) } });
  const ids = w.plans().map((plan) => plan.id);
  w.skip(5 * MIN);
  await w.move(ids[1], w.at(15, 1), HOUR, { scope: 'after' });
  assert.deepEqual(
    ids.map((id) => past(w.plan(id))),
    [
      [TEN, w.at(13), w.at(14), 0],
      [TEN, w.at(15, 1), w.at(16, 1), 0],
      [TEN, w.at(15, 2), w.at(16, 2), 0],
    ],
  );
});

test('a move that is taken back was none, and done again it is one', async (t) => {
  const w = await workspace(t),
    { id } = await w.add(w.at(13));
  w.skip(5 * MIN);
  await w.move(id, w.at(14));
  await w.run('undo');
  assert.deepEqual(past(w.plan(id)), [TEN, w.at(13), w.at(14), 0]);
  w.skip(HOUR);
  await w.move(id, w.at(17));
  const moved = w.plan(id);
  await w.run('undo');
  assert.deepEqual(past(w.plan(id)), [TEN, w.at(13), w.at(14), 0]);
  await w.run('redo');
  assert.deepEqual(w.plan(id), moved);
  assert.equal(moved.moves, 1);
  // Deleted with its task and put back, it still knows.
  await w.run('task:delete', { id: w.task.id });
  assert.equal(w.plans().length, 0);
  await w.run('undo');
  assert.deepEqual(w.plan(id), moved);
});

test('a plan from before this was written down: its first time stays unknown, its moves count', (t) => {
  const file = path.join(folder(t), 'old.sqlite'),
    made = new Store(file),
    task = made.addTask({ projectId: made.addProject({ name: '공학수학' }).id, title: '오답' });
  made.close();
  // The table as 0.30.0 left it.
  const db = new DatabaseSync(file),
    insert = 'INSERT INTO plans (id, taskId, startAt, endAt) VALUES(?,?,?,?)';
  db.exec(`DROP TABLE plans;
    CREATE TABLE plans (id TEXT PRIMARY KEY, taskId TEXT NOT NULL REFERENCES tasks(id), startAt INTEGER NOT NULL, endAt INTEGER NOT NULL);
    ALTER TABLE plans ADD COLUMN googleEventId TEXT NOT NULL DEFAULT '';
    ALTER TABLE plans ADD COLUMN googleCalendarId TEXT NOT NULL DEFAULT '';
    ALTER TABLE plans ADD COLUMN seriesId TEXT NOT NULL DEFAULT '';
    PRAGMA user_version=8;`);
  db.prepare(insert).run('old', task.id, TEN, TEN + HOUR);
  db.close();
  const store = new Store(file);
  try {
    assert.deepEqual(past(store.plan('old')), [null, null, null, 0]);
    store.movePlan('old', { startAt: TEN + HOUR, endAt: TEN + 2 * HOUR }, { now: TEN });
    store.movePlan('old', { startAt: TEN + HOUR, endAt: TEN + 3 * HOUR }, { now: TEN });
    assert.deepEqual(past(store.plan('old')), [null, null, null, 1]);
    // 0.30.0, gone back to, writes a plan into the new table the way it always did.
    store.db.prepare(insert).run('older', task.id, TEN, TEN + HOUR);
    assert.deepEqual(past(store.plan('older')), [null, null, null, 0]);
    // The time of a copy is known, whatever it is a copy of.
    const copy = store.copyPlan('old', { startAt: TEN, endAt: TEN + HOUR }, { now: TEN });
    assert.deepEqual(past(copy), [TEN, TEN, TEN + HOUR, 0]);
  } finally {
    store.close();
  }
});

test('a backup, another workspace and the trash keep what is known, and make nothing up', async (t) => {
  const dir = folder(t, () => spaces.close()),
    spaces = new Spaces(dir),
    { store } = spaces;
  const project = store.addProject({ name: '공학수학' }),
    task = store.addTask({ projectId: project.id, title: '오답 정리' }),
    times = { startAt: TEN + HOUR, endAt: TEN + 2 * HOUR };
  const { id } = store.addPlan({ taskId: task.id, ...times }, { now: TEN });
  store.movePlan(id, { startAt: TEN + 5 * HOUR, endAt: TEN + 6 * HOUR }, { now: TEN + HOUR });
  const old = store.addPlan({ taskId: task.id, ...times }, { now: TEN });
  store.db
    .prepare('UPDATE plans SET createdAt=NULL, firstStartAt=NULL, firstEndAt=NULL WHERE id=?')
    .run(old.id);
  const before = store.plans(),
    known = [TEN, TEN + HOUR, TEN + 2 * HOUR, 1];
  assert.deepEqual(past(store.plan(id)), known);

  const zip = path.join(dir, 'backup.zip');
  spaces.exportTo('main', zip);
  const back = await spaces.importFrom(zip);
  spaces.open(back.id);
  assert.deepEqual(store.plans(), before);
  spaces.open('main');

  // Deleted by a version that knew less: what its rows do not say stays unknown.
  const kept = store.deleteTask(task.id);
  store.restoreTrash(kept);
  assert.deepEqual(store.plans(), before);
  const again = store.deleteTask(task.id),
    { data } = store.db.prepare('SELECT data FROM trash WHERE id=?').get(again),
    rows = JSON.parse(data);
  rows.plans = rows.plans.map(
    ({ createdAt: _c, firstStartAt: _s, firstEndAt: _e, moves: _m, ...row }) =>
      row.id === id ? { ...row, createdAt: _c, firstStartAt: _s, firstEndAt: _e, moves: _m } : row,
  );
  store.db.prepare('UPDATE trash SET data=? WHERE id=?').run(JSON.stringify(rows), again);
  store.restoreTrash(again);
  assert.deepEqual(store.plans(), before);

  const other = spaces.add('겨울방학');
  spaces.send(project.id, other.id);
  assert.deepEqual(store.plans(), []);
  spaces.open(other.id);
  assert.deepEqual(store.plans(), before);
});

test('moved in Google Calendar counts as moved', (t) => {
  const store = new Store(':memory:'),
    userData = folder(t);
  t.after(() => store.close());
  const google = new GoogleCalendar(store, { userData, appPath: userData, testing: true }),
    task = store.addTask({ projectId: store.addProject({ name: '일' }).id, title: '견적' });
  const { id } = store.addPlan(
    { taskId: task.id, startAt: TEN, endAt: TEN + HOUR },
    { now: Date.now() - HOUR },
  );
  store.linkPlan(id, { googleEventId: 'ev', googleCalendarId: 'primary' });
  const seen = (start, end) =>
    google.followPlans([{ id: 'google:me:ev', planId: id, start, end, allDay: false }]);
  seen(TEN, TEN + HOUR);
  assert.equal(store.plan(id).moves, 0, 'read, not moved');
  seen(TEN + HOUR, TEN + 2 * HOUR);
  seen(TEN + HOUR, TEN + 2 * HOUR);
  assert.deepEqual(past(store.plan(id)).slice(1), [TEN, TEN + HOUR, 1]);
  seen(TEN + HOUR, TEN + 3 * HOUR);
  assert.equal(store.plan(id).moves, 1, 'longer is not moved there either');
});
