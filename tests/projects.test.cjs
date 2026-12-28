const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../electron/store.cjs');
const { Timer } = require('../electron/timer.cjs');

test('project archive preserves task flags/history and restoration allows timing again', () => {
  const store = new Store(':memory:', { seed: false });
  const project = store.addProject({ name: 'Project' });
  const task = store.addTask({ projectId: project.id, title: 'Active' });
  const archived = store.addTask({ projectId: project.id, title: 'Already archived' });
  store.updateTask(archived.id, { archived: true });
  let now = 10000;
  const timer = new Timer(store, { now: () => now });
  timer.start(task.id, 'free');
  now += 5000;
  timer.stop();
  store.archiveProject(project.id, true);
  assert.throws(() => timer.start(task.id, 'free'));
  assert.equal(store.sessions()[0].seconds, 5);
  assert.equal(store.task(task.id).archived, false);
  store.archiveProject(project.id, false);
  assert.equal(store.task(archived.id).archived, true);
  timer.start(task.id, 'free');
  timer.stop();
  store.close();
});

test('project deletion removes only its tasks and sessions and remembers linked reminders', () => {
  const store = new Store(':memory:', { seed: false });
  const project = store.addProject({ name: 'Delete' }),
    other = store.addProject({ name: 'Keep' });
  const task = store.addTask({
    projectId: project.id,
    title: 'Delete',
    reminderId: 'remote-1',
    reminderListId: 'list',
  });
  const keep = store.addTask({ projectId: other.id, title: 'Keep' });
  let now = 10000;
  const timer = new Timer(store, { now: () => now });
  for (const t of [task, keep]) {
    timer.start(t.id, 'free');
    now += 1000;
    timer.stop();
  }
  store.deleteProject(project.id);
  assert.equal(store.projects().length, 1);
  assert.equal(store.tasks().length, 1);
  assert.equal(store.sessions().length, 1);
  assert.equal(store.sessions()[0].taskId, keep.id);
  assert.equal(store.isReminderIgnored('remote-1'), true);
  assert.deepEqual(store.db.prepare('PRAGMA foreign_key_check').all(), []);
  store.close();
});

test('existing database migration clears only exact demo notes and preserves records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focusdesk-migrate-')),
    file = path.join(dir, 'test.db');
  let store = new Store(file, { seed: false });
  const project = store.addProject({ name: 'Existing' });
  const demo = store.addTask({
    projectId: project.id,
    title: 'Renamed',
    notes: '예시 업무 · 실제 미리알림과는 아직 연결되지 않았어요.',
  });
  const custom = store.addTask({
    projectId: project.id,
    title: 'Sample task',
    notes: 'My edited notes',
  });
  store.db.prepare('DELETE FROM settings WHERE key=?').run('sampleNotesCleared:v1');
  store.close();
  const old = new DatabaseSync(file);
  old.exec(
    'ALTER TABLE projects DROP COLUMN archived; ALTER TABLE tasks DROP COLUMN createdDate; ALTER TABLE tasks DROP COLUMN reminderPrefix; ALTER TABLE tasks DROP COLUMN managedReminder; PRAGMA user_version=1',
  );
  old.close();
  store = new Store(file, { seed: false });
  assert.equal(store.task(demo.id).notes, '');
  assert.equal(store.task(custom.id).notes, 'My edited notes');
  assert.equal(store.projects()[0].archived, false);
  store.close();
  store = new Store(file, { seed: false });
  assert.equal(store.tasks().length, 2);
  store.close();
});

test('session deletion persists without changing the task, other history or active timer', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focusdesk-session-')),
    file = path.join(dir, 'test.db');
  let store = new Store(file, { seed: false });
  const project = store.addProject({ name: 'Keep project' });
  const task = store.addTask({ projectId: project.id, title: 'Keep task' });
  let now = 10000;
  const timer = new Timer(store, { now: () => now });
  timer.start(task.id, 'free');
  now += 5000;
  const removed = timer.stop();
  timer.start(task.id, 'free');
  now += 8000;
  const kept = timer.stop();
  timer.start(task.id, 'free');
  now += 2000;
  timer.tick();
  const active = store.getSetting('activeTimer');
  store.deleteSession(removed.id);
  assert.deepEqual(store.getSetting('activeTimer'), active);
  assert.equal(timer.elapsed(), 2);
  assert.equal(store.task(task.id).title, 'Keep task');
  assert.equal(store.sessions().length, 1);
  assert.equal(store.sessions()[0].id, kept.id);
  assert.equal(store.sessions()[0].seconds, 8);
  store.close();
  store = new Store(file, { seed: false });
  assert.deepEqual(
    store.sessions().map((s) => s.id),
    [kept.id],
  );
  store.close();
});

test('filled countdown changes only on whole seconds for any session length', async () => {
  const { countdownStep } = await import('../src/utils.ts');
  for (const total of [60, 900, 1800, 3600, 14400]) {
    assert.equal(countdownStep(total, total).fraction, 1);
    assert.equal(countdownStep(total - 0.999, total).fraction, 1);
    assert.equal(countdownStep(total - 1, total).fraction, (total - 1) / total);
    assert.deepEqual(countdownStep(total - 1.75, total), countdownStep(total - 1, total));
    assert.equal(countdownStep(0, total).fraction, 0);
    assert.equal(countdownStep(-1, total).fraction, 0);
  }
});

test('the six project colours: the interface and the store name the same ones', () => {
  const { PROJECT_COLOURS, RETIRED_COLOURS, renewed } = require('../electron/colours.cjs');
  const named = fs
    .readFileSync(path.join(__dirname, '../src/utils.ts'), 'utf8')
    .match(/export const PROJECT_COLOURS = \[([^\]]+)\]/)[1]
    .match(/#[0-9a-f]{6}/g);
  assert.deepEqual(named, PROJECT_COLOURS);
  assert.equal(new Set([...PROJECT_COLOURS, ...RETIRED_COLOURS]).size, 12);
  assert.equal(renewed('#AC9AE6'), PROJECT_COLOURS[0]);
  assert.equal(renewed('#a0b6cf'), PROJECT_COLOURS[5]);
  assert.equal(renewed('#123456'), '#123456');
  assert.equal(renewed(''), '');
});

test('projects saved in the colours before 0.21.0 move to the ones in their place, once, and what they were is kept', () => {
  const { PROJECT_COLOURS } = require('../electron/colours.cjs');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'archive-colours-')), 'db.sqlite');
  // A database as 0.20.0 left it: no mark that the colours were moved.
  let store = new Store(file);
  const lavender = store.addProject({ name: '연보라', color: '#ac9ae6' }),
    tan = store.addProject({ name: '황토', color: '#D6AB79' }),
    own = store.addProject({ name: '고른 색', color: '#123456' }),
    none = store.addProject({ name: '색 없음' });
  store.db.prepare("DELETE FROM settings WHERE key='projectColours:v2'").run();
  store.close();
  store = new Store(file);
  const colour = (project) => store.projects().find((item) => item.id === project.id).color;
  assert.equal(colour(lavender), PROJECT_COLOURS[0]);
  assert.equal(colour(tan), PROJECT_COLOURS[3]);
  assert.equal(colour(own), '#123456');
  assert.equal(colour(none), '');
  assert.deepEqual(store.getSetting('projectColours:v2').before, {
    [lavender.id]: '#ac9ae6',
    [tan.id]: '#D6AB79',
  });
  // Done once: a colour set to an old one afterwards is somebody's choice, and the note stays.
  store.updateProject(own.id, { name: '고른 색', color: '#82afd1', mark: '' });
  store.close();
  store = new Store(file);
  assert.equal(colour(own), '#82afd1');
  assert.equal(Object.keys(store.getSetting('projectColours:v2').before).length, 2);
  store.close();
});

const readPictures = () => import('../src/picture-list.ts');

test('a project keeps the picture chosen for it, or none, and otherwise follows its name', async () => {
  const { projectPicture, chosenMark, NO_PICTURE } = await readPictures();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-')),
    file = path.join(dir, 'test.db');
  let store = new Store(file, { seed: false });
  const made = (id) => store.projects().find((p) => p.id === id);
  const bread = store.addProject({ name: '밤식빵 가게 납품' }),
    chosen = store.addProject({ name: '밤식빵', mark: chosenMark('truck') });
  // Unset, the mark is one of the old shapes, and the name decides.
  assert.equal(projectPicture(made(bread.id)), 'bread');
  assert.equal(projectPicture(made(chosen.id)), 'truck');
  store.updateProject(bread.id, { name: '밤식빵', color: '', mark: NO_PICTURE });
  assert.equal(projectPicture(made(bread.id), '영어 단어'), '');
  store.close();
  store = new Store(file, { seed: false });
  assert.equal(made(bread.id).mark, 'pic:');
  assert.equal(made(chosen.id).mark, 'pic:truck');
  // Not a picture's name: what was there stays. A picture of a later version is kept, and until
  // this one knows it the name decides.
  for (const mark of ['pic:../x', 'pic:Bread', `pic:${'a'.repeat(17)}`, 'star', ''])
    store.updateProject(chosen.id, { name: '밤식빵', color: '', mark });
  assert.equal(made(chosen.id).mark, 'pic:truck');
  store.updateProject(chosen.id, { name: '밤식빵', color: '', mark: 'pic:submarine' });
  assert.equal(made(chosen.id).mark, 'pic:submarine');
  assert.equal(projectPicture(made(chosen.id)), 'bread');
  // Back to following the name.
  store.updateProject(chosen.id, { name: '회로이론', color: '', mark: 'square' });
  assert.equal(projectPicture(made(chosen.id)), 'lightning');
  // With nothing in the project's name to go by, what is being done decides.
  assert.equal(projectPicture({ name: '기본', mark: 'square' }, '납품처에 전화하기'), 'phone');
  assert.equal(projectPicture(undefined, '잡담'), '');
  store.close();
});

test('every picture can be stored, exported and imported', async () => {
  const { PICTURES, chosenMark, picturePath, pictureLabel } = await readPictures();
  const names = Object.values(PICTURES).flatMap((group) => group.map(([name]) => name));
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.every((name) => picturePath(name).startsWith('M') && pictureLabel(name)));
  const store = new Store(':memory:', { seed: false });
  for (const name of names)
    assert.equal(store.addProject({ name, mark: chosenMark(name) }).mark, `pic:${name}`);
  const { exportRecords, importRecords } = require('../electron/records.cjs');
  const none = store.addProject({ name: '밤식빵', mark: 'pic:' }),
    one = store.addProject({ name: '납품', mark: 'pic:truck' });
  const ids = [none, one].map((p, i) => {
    const task = store.addTask({ projectId: p.id, title: p.name });
    store.addManualSession({ taskId: task.id, startedAt: i * 90000, endedAt: i * 90000 + 60000 });
    return task.id;
  });
  const document = exportRecords(store);
  const other = new Store(':memory:', { seed: false });
  importRecords(
    other,
    document,
    ids.map((id) => ({ sourceTaskId: id, targetTaskId: '' })),
  );
  assert.deepEqual(Object.fromEntries(other.projects().map((p) => [p.name, p.mark])), {
    밤식빵: 'pic:',
    납품: 'pic:truck',
  });
  store.close();
  other.close();
});

test("a project's picture is guessed from Korean and English names", async () => {
  const { guessPicture, PICTURES } = await readPictures();
  const expected = {
    sigma: ['공학수학', 'Math 101', '이산수학'],
    function: ['미적분', '푸리에 급수 요약'],
    circuit: ['반도체 공정', '전자공학'],
    lightning: ['전자기학', '회로이론', 'RLC 회로 과제'],
    atom: ['공학물리', '명특-양자', 'Quantum mechanics'],
    flask: ['공학화학', '화학 실험 보고서'],
    code: ['코딩', '앱 개발', '머신러닝', 'C언어', '공학정보처리', 'React app'],
    robot: ['로보틱스'],
    radio: ['육상무선통신사'],
    translate: ['영어', '영어 시험', '토익', 'JLPT N2'],
    book: ['독서', '책 읽기'],
    exam: ['기말고사', '문제집', 'Final exams'],
    cap: ['겨울 계절학기', '수강 신청'],
    board: ['과외', '발표 준비'],
    bread: ['밤식빵', '밤식빵 가게 납품', 'Bakery'],
    package: ['1월 납품 일정표', '신제품 개발'],
    contract: ['납품 계약서 검토'],
    receipt: ['거래처 견적 정리', '세금계산서', 'Taxes 2026'],
    handshake: ['신규 거래처 준비', 'Client onboarding'],
    phone: ['납품처에 전화하기'],
    people: ['주간 회의', '이사회', 'Team meeting'],
    calculator: ['회계'],
    money: ['급여 정산', '예산'],
    barbell: ['운동', '헬스', 'Gym'],
    run: ['러닝', '산책', '축구'],
    baseball: ['야구 동아리'],
    house: ['이사', '자취방'],
    plane: ['제주 여행'],
    pot: ['요리'],
  };
  for (const [picture, names] of Object.entries(expected))
    for (const name of names) assert.equal(guessPicture(name), picture, name);
  // Words that only look like one of them.
  for (const name of ['', '기타', '집중 연습', '정책 조사', '3주차', '잡담', 'Karting', 'Brunch'])
    assert.equal(guessPicture(name), '', name);
  // Nothing guessed that is not among the pictures.
  const names = new Set(Object.values(PICTURES).flatMap((group) => group.map(([name]) => name)));
  assert.ok(Object.keys(expected).every((picture) => names.has(picture)));
});
