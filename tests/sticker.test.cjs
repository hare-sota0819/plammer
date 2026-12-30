const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const brand = require('../electron/brand.cjs');

// The names the build puts into the interface (vite.config.ts).
Object.assign(globalThis, { __APP_NAME__: brand.name, __APP_FILE__: brand.file });

const load = () => import('../src/sticker-data.ts');
const DAY = '2026-12-28',
  MIN = 60000;
/** A moment by the clock here: at(9, 30), at(1, 0, 1) for one the night after. */
const at = (hour, minute = 0, days = 0) => new Date(2026, 11, 28 + days, hour, minute).getTime();
const BLUE = '#4f83cc',
  AMBER = '#d79127',
  VIOLET = '#7a68c4';
const project = (id, name, color, extra = {}) => ({ id, name, color, ...extra });
const task = (id, title, projectId, extra = {}) => ({ id, title, projectId, ...extra });
const session = (taskId, ...segments) => ({
  taskId,
  segments: segments.map(([start, end]) => ({ start, end })),
});
const data = (extra = {}) => ({
  projects: [project('bread', '밤식빵 가게', AMBER), project('math', '공학수학', BLUE)],
  tasks: [
    task('dough', '반죽 연습', 'bread'),
    task('laplace', '라플라스 변환', 'math'),
    task('fourier', '푸리에 급수', 'math'),
  ],
  subjects: [],
  eventProject: null,
  sessions: [],
  goalLog: [],
  settings: { dailyGoalType: 'none', dailyGoalTarget: 0, dailyGoalMin: 0 },
  timer: null,
  ...extra,
});
const record = async (source, names = 'none', now = at(23)) =>
  (await load()).dayRecord(data(source), DAY, now, { names });
const startAt = async (hour) => (await import('../src/utils.ts')).setDayStartHour(hour);
beforeEach(() => startAt(0));

test('a day is its focus by project, in the order of the project list', async () => {
  const day = await record({
    sessions: [
      session('laplace', [at(9), at(10)]),
      session('dough', [at(11), at(11, 30)]),
      session('fourier', [at(14), at(14, 15)]),
      session('dough', [at(9, 0, -1), at(10, 0, -1)]),
    ],
  });
  assert.equal(day.seconds, 105 * 60);
  assert.deepEqual(day.layers, [
    { id: 'bread', color: AMBER, seconds: 30 * 60 },
    { id: 'math', color: BLUE, seconds: 75 * 60 },
  ]);
  assert.deepEqual([day.date, day.first, day.last], ['12월 28일 월요일', '09:00', '14:15']);
});

test('the night belongs to the day before until the day begins', async () => {
  const sessions = [session('laplace', [at(23), at(1, 0, 1)]), session('dough', [at(2), at(3)])];
  // At midnight it is cut in two.
  const plain = await record({ sessions }, 'none', at(12, 0, 1));
  assert.deepEqual(
    [plain.seconds, plain.first, plain.blocks.at(-1).end],
    [7200, '02:00', at(0, 0, 1)],
  );
  await startAt(5);
  const late = await record({ sessions }, 'none', at(12, 0, 1));
  assert.deepEqual([late.seconds, late.first, late.last], [7200, '23:00', '01:00']);
  assert.deepEqual(
    late.layers.map((one) => one.id),
    ['math'],
  );
});

test('a session that is being timed counts as far as it is', async () => {
  const day = await record(
    {
      timer: {
        taskId: 'dough',
        mode: 'free',
        status: 'running',
        segments: [{ start: at(10), end: at(10, 20) }],
        segmentStart: at(10, 40),
      },
    },
    'none',
    at(11),
  );
  assert.equal(day.seconds, 40 * 60);
  assert.deepEqual(
    day.blocks.map((one) => [one.start, one.end]),
    [
      [at(10), at(10, 20)],
      [at(10, 40), at(11)],
    ],
  );
  assert.equal(day.last, '11:00');
});

const events = {
  eventProject: project('hidden', '일정 집중', '#123456', { isEvents: true }),
  subjects: [
    task('lecture', '선형대수 수업', 'hidden', {
      event: { color: VIOLET, tint: '', calendar: '' },
    }),
    task('seminar', '세미나', 'math', { event: { color: VIOLET, tint: '', calendar: '' } }),
  ],
  sessions: [
    session('lecture', [at(9), at(10)]),
    session('seminar', [at(13), at(14)]),
    session('dough', [at(15), at(16)]),
  ],
};
test('focus on an event has its own colour, or that of the project it is in', async () => {
  const day = await record(events, 'project');
  assert.deepEqual(day.layers, [
    { id: 'bread', color: AMBER, seconds: 3600, name: '밤식빵 가게' },
    { id: 'math', color: BLUE, seconds: 3600, name: '공학수학' },
    { id: 'lecture', color: VIOLET, seconds: 3600, name: '일정' },
  ]);
  assert.deepEqual(day.rows.map((one) => one.name).sort(), ['공학수학', '밤식빵 가게', '일정']);
  // What the app files such focus under is no project of anyone's, whatever is asked for.
  for (const names of ['none', 'project', 'task'])
    assert.ok(!JSON.stringify(await record(events, names)).includes('일정 집중'), names);
});

test('focus that was given no name is grey, and goes by those words when names are asked for', async () => {
  const unnamed = {
    eventProject: project('hidden', '일정 집중', '#123456', { isEvents: true }),
    subjects: [
      task('loose', '이름 없는 집중', 'hidden', {
        event: { key: 'loose', color: '', tint: '', calendar: '' },
      }),
    ],
    sessions: [session('loose', [at(9), at(10)]), session('dough', [at(11), at(11, 30)])],
  };
  const day = await record(unnamed, 'project');
  assert.deepEqual(day.layers, [
    { id: 'bread', color: AMBER, seconds: 1800, name: '밤식빵 가게' },
    { id: 'loose', color: '#8a8a88', seconds: 3600, name: '이름 없는 집중' },
  ]);
  assert.deepEqual(
    day.rows.map((one) => one.name),
    ['이름 없는 집중', '밤식빵 가게'],
  );
  assert.ok(!JSON.stringify(await record(unnamed, 'none')).includes('이름 없는'));
});

test('records of one task less than ten minutes apart are one stretch', async () => {
  const day = await record({
    sessions: [
      session('dough', [at(9), at(9, 30)], [at(9, 39), at(10)]),
      session('dough', [at(10, 10), at(10, 30)]),
      session('laplace', [at(10, 32), at(11)]),
      // A slip of the finger is no stretch of the day.
      session('fourier', [at(12), at(12) + 20000]),
    ],
  });
  assert.deepEqual(
    day.blocks.map((one) => [one.start, one.end, one.seconds / 60]),
    [
      [at(9), at(10), 51],
      [at(10, 10), at(10, 30), 20],
      [at(10, 32), at(11), 28],
    ],
  );
  assert.equal(day.seconds, 99 * 60 + 20);
});

test('a crowded day is gathered into eight, over its smallest gaps first', async () => {
  let when = at(6);
  const sessions = Array.from({ length: 10 }, (_, i) => {
    const start = when,
      end = start + (i === 4 ? 30 : 20) * MIN;
    // The two shortest gaps stand after the fourth and the seventh.
    when = end + (i === 3 ? 11 : i === 6 ? 12 : 30) * MIN;
    return session(i % 2 ? 'dough' : 'laplace', [start, end]);
  });
  const { blocks, seconds } = await record({ sessions });
  assert.equal(blocks.length, 8);
  assert.equal(
    blocks.reduce((sum, one) => sum + one.seconds, 0),
    seconds,
  );
  // Under the colour of what was done longer, with both in it.
  assert.deepEqual(blocks[3].parts, [
    { color: BLUE, seconds: 30 * 60 },
    { color: AMBER, seconds: 20 * 60 },
  ]);
  assert.equal(blocks[3].color, BLUE);
  assert.equal(blocks[5].parts.length, 2);
});

test('it is as full as its goal, or as the next even hour says', async () => {
  const { fullness, isBlank } = await load(),
    sessions = [session('dough', [at(9), at(11)])],
    full = async (source) => fullness(await record({ sessions, ...source }));
  const goal = { dailyGoalType: 'time', dailyGoalTarget: 180, dailyGoalMin: 60 };
  assert.equal(await full({ settings: goal }), 2 / 3);
  // The goal that day had, not the one of today.
  const goalLog = [{ from: '2026-12-01', type: 'time', target: 60, min: 0 }];
  assert.equal(await full({ settings: goal, goalLog }), 1);
  assert.equal(await full({ settings: { ...goal, dailyGoalType: 'sessions' } }), 0.5);
  const scale = (hours) => fullness({ seconds: hours * 3600, goalSeconds: null });
  assert.deepEqual([1, 3, 4, 5, 6].map(scale), [1 / 4, 3 / 4, 4 / 6, 5 / 6, 6 / 8]);
  assert.equal(isBlank(await record()), true);
  assert.deepEqual((await record()).blocks, []);
});

test('no name is in it unless it was asked for', async () => {
  const words = ['밤식빵 가게', '공학수학', '반죽 연습', '선형대수 수업', '세미나', '일정'],
    said = async (names) => {
      const text = JSON.stringify(await record(events, names));
      return words.filter((word) => text.includes(word));
    };
  assert.deepEqual(await said('none'), []);
  const none = await record(events);
  assert.ok(!('rows' in none));
  for (const one of [...none.layers, ...none.blocks])
    assert.ok(!['name', 'title', 'project'].some((key) => key in one));
  // The projects' names do not bring the tasks' along.
  assert.deepEqual(await said('project'), ['밤식빵 가게', '공학수학', '일정']);
  assert.deepEqual(await said('task'), words);
});
