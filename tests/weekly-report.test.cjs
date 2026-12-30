const { test } = require('node:test');
const assert = require('node:assert/strict');
const brand = require('../electron/brand.cjs');

// The names the build puts into the interface (vite.config.ts); the statistics name their files by them.
Object.assign(globalThis, { __APP_NAME__: brand.name, __APP_FILE__: brand.file });

const load = () => import('../src/weekly-report.ts');
/** A moment by the clock here: at('2026-12-28', 9, 30). */
const at = (day, hour = 12, minute = 0) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute).getTime();
};
const project = (id, name, extra = {}) => ({
  id,
  name,
  color: '#4f83cc',
  mark: '',
  createdAt: 0,
  archived: false,
  isInbox: false,
  position: 0,
  ...extra,
});
const task = (id, title, extra = {}) => ({
  id,
  title,
  projectId: 'a',
  dueDate: '',
  startDate: '',
  queueDay: '',
  repeat: null,
  completed: false,
  completedAt: null,
  archived: false,
  steps: [],
  progressDone: 0,
  progressTotal: 0,
  progressUnit: '',
  position: Number(id) || 0,
  ...extra,
});
const session = (taskId, startedAt, minutes) => ({
  id: `${taskId}@${startedAt}`,
  taskId,
  startedAt,
  endedAt: startedAt + minutes * 60000,
  seconds: minutes * 60,
  segments: [{ start: startedAt, end: startedAt + minutes * 60000 }],
});
const event = (id, title, projectId = 'focus-on-events') => ({
  ...task(id, title, { projectId }),
  event: { key: `own:${id}`, color: '', tint: '', calendar: '' },
});
const records = (extra = {}) => ({
  projects: [
    project('in', '미분류', { isInbox: true }),
    project('a', '밤식빵 납품'),
    project('b', '매장'),
  ],
  tasks: [],
  subjects: [],
  sessions: [],
  plans: [],
  series: [],
  dones: [],
  ...extra,
  settings: { weekStart: 1, dayStartHour: 0, ...extra.settings },
});
const TODAY = '2026-12-30'; // a Wednesday
const lines = (list) => list.map(({ title, notes }) => [title, ...notes].join(' | '));

test('a week begins on the day that was set, over the end of a year as well', async () => {
  const { weekOf } = await load();
  assert.deepEqual(weekOf(TODAY, 1), { from: '2026-12-28', to: '2027-01-03' });
  assert.deepEqual(weekOf(TODAY, 0), { from: '2026-12-27', to: '2027-01-02' });
  assert.deepEqual(weekOf(TODAY, 1, 'last'), { from: '2026-12-21', to: '2026-12-27' });
  // On its first and last day, with both beginnings.
  assert.equal(weekOf('2027-01-03', 1).from, '2026-12-28');
  assert.equal(weekOf('2027-01-03', 0).from, '2027-01-03');
  assert.equal(weekOf('2027-01-04', 1, 'last').from, '2026-12-28');
});

test('the report in full, with and without the time', async () => {
  const { weeklyReport, reportText } = await load();
  const data = records({
    tasks: [
      task('1', '거래처 견적 정리', { completed: true, completedAt: at('2026-12-29') }),
      task('2', '주간  점검\n', {
        dueDate: '2027-01-08',
        repeat: { every: 'week', interval: 1, days: [5], until: '' },
      }),
      task('3', '납품 계약서 검토', {
        dueDate: '2027-01-05',
        steps: [{ done: true }, { done: true }, { done: true }, { done: false }, { done: false }],
      }),
      task('4', '원가표', { dueDate: '2027-01-08' }),
      task('5', '전화 돌리기', { projectId: 'in', completed: true, completedAt: at(TODAY) }),
    ],
    subjects: [event('e1', '거래처 회의', 'a'), event('e2', '치과')],
    dones: [
      { taskId: '2', due: '2026-12-25', next: '2027-01-01', at: at('2026-12-28') },
      { taskId: '2', due: '2027-01-01', next: '2027-01-08', at: at(TODAY) },
    ],
    sessions: [
      session('1', at('2026-12-28'), 80),
      session('3', at('2026-12-29'), 45),
      session('e1', at('2026-12-29', 15), 60),
      session('e2', at(TODAY, 9), 30),
    ],
  });
  const report = weeklyReport(data, { week: 'this', today: TODAY });
  assert.equal(
    reportText(report),
    `주간보고 12.28(월) ~ 1.3(일)

[밤식빵 납품]
한 일
- 거래처 견적 정리
- 주간 점검 (2회)
- 거래처 회의
진행 중
- 납품 계약서 검토 (3/5 단계, 1.5 마감)
다음 주 할 일
- 주간 점검 (1.8 마감)
- 원가표 (1.8 마감)

[일정]
한 일
- 치과

[미분류]
한 일
- 전화 돌리기`,
  );
  assert.equal(
    reportText(report, { showTime: true }),
    `주간보고 12.28(월) ~ 1.3(일) · 3시간 35분

[밤식빵 납품] 3시간 5분
한 일
- 거래처 견적 정리 · 1시간 20분
- 주간 점검 (2회)
- 거래처 회의 · 1시간
진행 중
- 납품 계약서 검토 (3/5 단계, 1.5 마감) · 45분
다음 주 할 일
- 주간 점검 (1.8 마감)
- 원가표 (1.8 마감)

[일정] 30분
한 일
- 치과 · 30분

[미분류]
한 일
- 전화 돌리기`,
  );
  // Nothing in it that another app would read as a mark of its own, or drop.
  assert.doesNotMatch(reportText(report, { showTime: true }), /[ \t]$|\t|^#|\r|\n{3}/m);
  assert.equal(reportText(weeklyReport(data, { week: 'this', today: TODAY })), reportText(report));
});

test('the hours before the day begins belong to the day before', async () => {
  const { weeklyReport } = await load();
  // Two in the morning of the Monday.
  const early = at('2026-12-28', 2),
    data = (dayStartHour) =>
      records({
        settings: { dayStartHour },
        tasks: [task('1', '마감', { completed: true, completedAt: early }), task('2', '정리')],
        // Half of it before four, half after.
        sessions: [session('2', at('2026-12-28', 3), 120)],
      });
  const read = (hour, week) => weeklyReport(data(hour), { week, today: TODAY });
  assert.deepEqual(lines(read(0, 'this').projects[0].done), ['마감']);
  assert.equal(read(0, 'this').seconds, 7200);
  assert.deepEqual(read(4, 'this').projects[0].done, []);
  assert.deepEqual(lines(read(4, 'last').projects[0].done), ['마감']);
  assert.equal(read(4, 'this').seconds, 3600);
  assert.equal(read(4, 'last').seconds, 3600);
});

test('what is under way says how far it is; a glance at it is not work', async () => {
  const { weeklyReport } = await load();
  const report = weeklyReport(
    records({
      tasks: [
        task('1', '책', { progressDone: 12, progressTotal: 30, progressUnit: '쪽' }),
        task('2', '눌러만 본 것'),
        task('3', '치운 것', { archived: true }),
        task('4', '보관한 프로젝트의 것', { projectId: 'old' }),
        task('5', '더 오래 한 것'),
      ],
      projects: [project('a', '공부'), project('old', '옛것', { archived: true })],
      sessions: [
        session('1', at(TODAY), 10),
        session('2', at(TODAY), 0.5),
        session('3', at(TODAY), 10),
        session('4', at(TODAY), 10),
        session('5', at(TODAY), 20),
        session('5', at('2026-12-27'), 500),
      ],
    }),
    { week: 'this', today: TODAY },
  );
  assert.equal(report.projects.length, 1);
  assert.deepEqual(lines(report.projects[0].doing), ['더 오래 한 것', '책 | 12/30쪽']);
  assert.equal(report.projects[0].doing[0].seconds, 1200);
});

test('next week: by deadline, start, plan, queue or as it comes round, and nothing twice', async () => {
  const { weeklyReport } = await load();
  const repeat = { every: 'week', interval: 1, days: [1, 2, 3, 4, 5], until: '' };
  const report = weeklyReport(
    records({
      tasks: [
        task('1', '마감', { dueDate: '2027-01-10' }),
        task('2', '그다음 주', { dueDate: '2027-01-11' }),
        task('3', '이번 주', { dueDate: '2027-01-03' }),
        task('4', '시작', { startDate: '2027-01-04', dueDate: '2027-01-20' }),
        task('5', '계획'),
        task('6', '큐', { queueDay: '2027-01-06' }),
        task('7', '평일마다', { dueDate: TODAY, repeat }),
        task('8', '한 번 오는 반복', {
          dueDate: '2026-12-30',
          repeat: { ...repeat, days: [3] },
        }),
        task('9', '끝난 것', {
          completed: true,
          completedAt: at('2026-11-01'),
          dueDate: '2027-01-05',
        }),
        task('10', '하던 것', { dueDate: '2027-01-07' }),
        task('11', '날마다 잡아 둔 것'),
      ],
      plans: [
        {
          id: 'p',
          taskId: '5',
          startAt: at('2027-01-05'),
          endAt: at('2027-01-05', 13),
          seriesId: '',
        },
        ...['04', '05', '06'].map((day) => ({
          id: `s${day}`,
          taskId: '11',
          startAt: at(`2027-01-${day}`, 8),
          endAt: at(`2027-01-${day}`, 9),
          seriesId: 's',
        })),
      ],
      series: [
        {
          id: 's',
          taskId: '11',
          repeat: { every: 'day', interval: 1, until: '' },
          startDay: TODAY,
        },
      ],
      sessions: [session('10', at(TODAY), 30)],
    }),
    { week: 'this', today: TODAY },
  );
  const [only] = report.projects;
  assert.deepEqual(lines(only.doing), ['하던 것 | 1.7 마감']);
  assert.deepEqual(lines(only.next), [
    // Due later this week and not begun: it is still to be done when the week is told.
    '이번 주 | 1.3 마감',
    '시작 | 1.4 시작',
    '평일마다 | 평일',
    '날마다 잡아 둔 것 | 매일',
    '계획 | 1.5 예정',
    '큐 | 1.6 예정',
    '한 번 오는 반복 | 1.6 마감',
    '마감 | 1.10 마감',
  ]);
});

test('last week is told as it stood when it ended', async () => {
  const { weeklyReport } = await load();
  const report = weeklyReport(
    records({
      tasks: [
        // Worked on last week and finished this Monday: it was still under way.
        task('1', '보고서', {
          completed: true,
          completedAt: at('2026-12-28'),
          dueDate: '2026-12-29',
          steps: [{ done: true }],
        }),
        task('2', '점검', {
          dueDate: '2027-01-04',
          repeat: { every: 'week', interval: 1, days: [1], until: '' },
        }),
      ],
      dones: [{ taskId: '2', due: '2026-12-28', next: '2027-01-04', at: at('2026-12-28') }],
      sessions: [session('1', at('2026-12-23'), 30)],
    }),
    { week: 'last', today: TODAY },
  );
  assert.deepEqual(report.projects[0].done, []);
  assert.deepEqual(lines(report.projects[0].doing), ['보고서 | 12.29 마감']);
  assert.deepEqual(lines(report.projects[0].next), ['점검 | 12.28 마감']);
});

test('events of one name are one line, and a week with nothing in it has no projects', async () => {
  const { weeklyReport, reportText } = await load();
  const data = records({
    subjects: [event('e1', '스탠드업', 'b'), event('e2', '스탠드업', 'b'), event('e3', '스탠드업')],
    sessions: [
      session('e1', at('2026-12-28', 9), 15),
      session('e2', at('2026-12-29', 9), 15),
      session('e3', at(TODAY, 9), 15),
    ],
  });
  const report = weeklyReport(data, { week: 'this', today: TODAY });
  assert.deepEqual(
    report.projects.map(({ name, done }) => [name, lines(done), done[0].seconds]),
    [
      ['매장', ['스탠드업'], 1800],
      ['일정', ['스탠드업'], 900],
    ],
  );
  const empty = weeklyReport(data, { week: 'last', today: TODAY });
  assert.deepEqual(empty.projects, []);
  assert.equal(reportText(empty, { showTime: true }), '주간보고 12.21(월) ~ 12.27(일)');
});

test('what was due by the end of the week and is still open goes on into the next one', async () => {
  const { weeklyReport } = await load();
  const data = records({
    tasks: [
      // Due on Monday and never touched: late. Due on Friday, which is still to come: not yet.
      task('1', '납품 일정표', { dueDate: '2026-12-28' }),
      task('2', '원가표', { dueDate: '2027-01-01' }),
      // Worked on, and its day is over: it stays where the work is told, with the day beside it.
      task('3', '계약서 검토', { dueDate: '2026-12-29' }),
      // Long past and finished long ago: nothing of this week's.
      task('4', '지난 일', {
        dueDate: '2026-12-01',
        completed: true,
        completedAt: at('2026-12-01'),
      }),
    ],
    sessions: [session('3', at('2026-12-29', 10), 40)],
  });
  const [group] = weeklyReport(data, { week: 'this', today: TODAY }).projects;
  assert.deepEqual(lines(group.doing), ['계약서 검토 | 12.29 마감, 지연']);
  assert.deepEqual(lines(group.next), ['납품 일정표 | 12.28 마감, 지연', '원가표 | 1.1 마감']);
  // Told a week later, the week is over, and so is everything that was due in it.
  const [later] = weeklyReport(data, { week: 'last', today: '2027-01-06' }).projects;
  assert.deepEqual(lines(later.next), [
    '납품 일정표 | 12.28 마감, 지연',
    '원가표 | 1.1 마감, 지연',
  ]);
});

test('focus that was given no name is left out, and said to be', async () => {
  const { weeklyReport, reportText } = await load();
  const loose = {
    ...task('loose', '이름 없는 집중', { projectId: 'focus-on-events' }),
    event: { key: 'loose', color: '', tint: '', calendar: '' },
  };
  const report = weeklyReport(
    records({
      tasks: [task('1', '견적 정리')],
      subjects: [loose, event('e', '주간 회의')],
      sessions: [
        session('1', at('2026-12-28', 9), 30),
        session('loose', at('2026-12-29', 9), 50),
        session('e', at('2026-12-29', 14), 60),
      ],
    }),
    { week: 'this', today: TODAY },
  );
  assert.equal(report.unnamed, 50 * 60);
  assert.equal(report.seconds, 140 * 60);
  assert.ok(!reportText(report, { showTime: true }).includes('이름 없는'));
  assert.deepEqual(
    report.projects.map((one) => [one.name, lines(one.done)]),
    [
      ['밤식빵 납품', []],
      ['일정', ['주간 회의']],
    ],
  );
});
