// A project's make-up on its way from one person to another: the link (src/share-link.ts), and
// taking it in (electron/taken.cjs), on the desktop's data layer and on the web app's.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const brand = require('../electron/brand.cjs');
const { Store } = require('../electron/store.cjs');
const { createHost } = require('../web/core/host.cjs');
Object.assign(globalThis, { __APP_NAME__: brand.name, __APP_WEB__: brand.web });
const links = import('../src/share-link.ts');

const MADE = {
  name: '공학수학 한 학기',
  color: '#4f83cc',
  mark: 'pic:math',
  tasks: [
    {
      title: '교재 1장 “미분방정식” 🍞',
      notes: '도서관 3층\n2019년부터',
      tags: ['진도', '과제'],
      priority: 2,
      progressTotal: 40,
      progressUnit: '문제',
      steps: ['정리 읽기', '연습문제'],
      dated: true,
    },
    {
      title: '변환표 외우기',
      notes: '',
      tags: [],
      priority: 1,
      progressTotal: 0,
      progressUnit: '',
      steps: [],
      dated: false,
    },
  ],
};
const bare = { ...MADE, tasks: MADE.tasks.map((task) => ({ ...task, notes: '' })) };
/** What follows #add= for anything at all, as someone with bad intentions would write it. */
const forged = (value, pack = zlib.deflateRawSync) =>
  `1.${pack(Buffer.from(typeof value === 'string' ? value : JSON.stringify(value))).toString('base64url')}`;
const wire = (task = {}, rest = {}) => ({ v: 1, n: '이름', t: [{ t: '업무', ...task }], ...rest });

test('a make-up comes out of its link as it went in, its notes only when they are sent', async () => {
  const { encodeMakeUp, decodeMakeUp, linkOf, readLink } = await links;
  const code = await encodeMakeUp(MADE, { notes: true });
  assert.match(code, /^1\.[\w-]+$/);
  assert.deepEqual(await decodeMakeUp(code), MADE);
  const without = await encodeMakeUp(MADE);
  assert.deepEqual(await decodeMakeUp(without), bare);
  const said = zlib.inflateRawSync(Buffer.from(without.slice(2), 'base64url')).toString();
  assert.doesNotMatch(said, /도서관/);
  // Nothing else goes along, whatever the make-up was handed over with.
  const more = {
    ...MADE,
    id: 'x',
    savedAt: 5,
    tasks: [{ ...MADE.tasks[0], id: 'y', dueDate: 'z' }],
  };
  const sent = JSON.parse(
    zlib.inflateRawSync(Buffer.from((await encodeMakeUp(more)).slice(2), 'base64url')),
  );
  assert.deepEqual(Object.keys(sent), ['v', 'n', 'c', 'm', 't']);
  assert.deepEqual(Object.keys(sent.t[0]), ['t', 's', 'p', 'g', 'a', 'u', 'd']);

  const link = linkOf(code);
  assert.ok(link.startsWith(`${brand.web}#add=1.`));
  for (const text of [
    link,
    `이거 써 봐\n${link}`,
    `(${link})`,
    link.replace('/#', '/index.html#'),
    link.replace('/#', '#'),
    link.replace('/#', '/?seed=demo#'),
    `#add=${code}`,
    ` add=${code} `,
  ])
    assert.deepEqual((await readLink(text)).made, MADE, text.slice(0, 60));
});

test('a browser that cannot compress still makes a link, and says so when it cannot read one', async () => {
  const { encodeMakeUp, decodeMakeUp } = await links;
  const packed = await encodeMakeUp(MADE);
  const { CompressionStream, DecompressionStream } = globalThis;
  delete globalThis.CompressionStream;
  delete globalThis.DecompressionStream;
  try {
    const code = await encodeMakeUp(MADE, { notes: true });
    assert.match(code, /^0\.[\w-]+$/);
    assert.deepEqual(await decodeMakeUp(code), MADE);
    await assert.rejects(decodeMakeUp(packed), /브라우저를 업데이트/);
  } finally {
    Object.assign(globalThis, { CompressionStream, DecompressionStream });
  }
  assert.deepEqual(await decodeMakeUp(await encodeMakeUp(MADE, { notes: true })), MADE);
});

test('a link to anywhere else, or no link at all, is not read', async () => {
  const { encodeMakeUp, readLink } = await links;
  const code = await encodeMakeUp(MADE);
  for (const text of [
    '',
    '안녕',
    `https://example.com/plammer/#add=${code}`,
    `http://hare-sota0819.github.io/plammer/#add=${code}`,
    `https://hare-sota0819.github.io.example.com/plammer/#add=${code}`,
    `https://hare-sota0819.github.io@example.com/plammer/#add=${code}`,
    `https://hare-sota0819.github.io/other/#add=${code}`,
    `javascript:alert(1)#add=${code}`,
    brand.web,
    `${brand.web}#other=${code}`,
  ])
    await assert.rejects(readLink(text), /구성 링크가 아니에요/, text.slice(0, 70));
});

test('what is damaged, too new or too large is turned away in words', async () => {
  const { encodeMakeUp, decodeMakeUp, readLink, MOST_READ } = await links;
  const code = await encodeMakeUp(MADE),
    broken = /잘렸거나 망가졌어요/,
    large = /너무 커서/;
  // Cut off anywhere, it never comes out as something else.
  for (let length = 0; length < code.length; length++)
    await assert.rejects(decodeMakeUp(code.slice(0, length)), broken, `cut at ${length}`);
  for (const bad of ['1.', '1.한글', '1.a', `1.${'A'.repeat(200)}`, '0.bm90IGpzb24', 'x.abcd', '1'])
    await assert.rejects(decodeMakeUp(bad), broken, bad.slice(0, 20));
  // Bytes that are no text.
  await assert.rejects(
    decodeMakeUp(`0.${Buffer.from([0xff, 0xfe, 0x80]).toString('base64url')}`),
    broken,
  );
  await assert.rejects(decodeMakeUp('2.abcd'), /업데이트한 뒤/);
  await assert.rejects(decodeMakeUp(forged({ ...wire(), v: 2 })), /업데이트한 뒤/);
  await assert.rejects(decodeMakeUp(`1.${'A'.repeat(MOST_READ)}`), large);
  await assert.rejects(readLink('가'.repeat(MOST_READ * 5)), large);
  // A few thousand letters that unpack to fifty megabytes are not unpacked.
  const bomb = forged('a'.repeat(50 * 1024 * 1024), (bytes) =>
    zlib.deflateRawSync(bytes, { level: 9 }),
  );
  await assert.rejects(decodeMakeUp(`1.${bomb.slice(2, MOST_READ - 2)}`), large);
});

test('every field is held to what it may be', async () => {
  const { decodeMakeUp } = await links;
  const many = (count, make) => Array.from({ length: count }, (_, at) => make(at));
  for (const [what, value] of Object.entries({
    null: null,
    list: [],
    text: '"x"',
    'no version': { ...wire(), v: undefined },
    'version of another kind': { ...wire(), v: '1' },
    'no name': { ...wire(), n: undefined },
    'empty name': { ...wire(), n: ' \u0007 ' },
    'long name': { ...wire(), n: 'x'.repeat(61) },
    'name of another kind': { ...wire(), n: {} },
    'no tasks': { ...wire(), t: [] },
    'tasks of another kind': { ...wire(), t: { length: 1 } },
    'a task that is none': { ...wire(), t: [null] },
    'too many tasks': { ...wire(), t: many(301, () => ({ t: 'a' })) },
    'no title': wire({ t: undefined }),
    'empty title': wire({ t: '\u202e \n' }),
    'long title': wire({ t: 'x'.repeat(501) }),
    'too many steps': wire({ s: many(31, String) }),
    'steps of another kind': wire({ s: 'abc' }),
    'a step of another kind': wire({ s: [{ toString: 1 }] }),
    'too many tags': wire({ g: many(21, String) }),
    'long tag': wire({ g: ['x'.repeat(51)] }),
    'long unit': wire({ a: 1, u: 'x'.repeat(9) }),
    'amount of another kind': wire({ a: '5' }),
    'notes of another kind': wire({ m: ['x'] }),
    'long notes': wire({ m: 'x'.repeat(20001) }),
  }))
    await assert.rejects(decodeMakeUp(forged(value)), /잘렸거나 망가졌어요/, what);

  const made = await decodeMakeUp(
    forged(
      wire(
        {
          t: ' 앞\n뒤\u0000\u202e ',
          s: ['\u0007하나', ' '],
          p: 99,
          g: ['가', '가', ''],
          a: -4.2,
          m: '줄\r\n바꿈\u0000',
          d: 'yes',
          html: '<img onerror>',
        },
        { c: 'red;background:url(x)', m: '../x', __proto__: { polluted: 1 }, extra: 1 },
      ),
    ),
  );
  assert.deepEqual(made, {
    name: '이름',
    color: '',
    mark: '',
    tasks: [
      {
        title: '앞 뒤',
        notes: '줄\n바꿈',
        tags: ['가'],
        priority: 2,
        progressTotal: 0,
        progressUnit: '',
        steps: ['하나'],
        dated: false,
      },
    ],
  });
});

function host(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plammer-make-up-')),
    made = createHost({ dir, emit() {}, keepRunning: true, version: '1.2.3' });
  t.after(() => {
    made.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return made;
}
test('a project is packed, taken in as a new one, and taken back in one step', async (t) => {
  const { encodeMakeUp, decodeMakeUp } = await links;
  const { command } = host(t);
  const project = await command('project:add', {
    name: '수학',
    color: '#4f83cc',
    mark: 'pic:math',
  });
  const task = await command('task:add', {
    projectId: project.id,
    title: '1장',
    notes: '비밀 메모',
    tags: ['진도'],
    dueDate: '2030-01-02',
    priority: 2,
  });
  await command('task:extras', { id: task.id, steps: [{ title: '읽기' }], progressTotal: 10 });
  const before = await command('snapshot');
  const pack = await command('template:pack', { projectId: project.id });
  assert.deepEqual([pack.name, pack.color, pack.mark], ['수학', '#4f83cc', 'pic:math']);
  assert.equal(pack.tasks[0].notes, '비밀 메모');
  // Looking changes nothing, and is no step to be taken back.
  assert.equal((await command('snapshot')).undo, before.undo);

  const taken = await command('template:take', {
    pack: await decodeMakeUp(await encodeMakeUp(pack)),
  });
  let now = await command('snapshot');
  const [added] = now.projects.filter((one) => one.id === taken.projectId),
    [copy] = now.tasks.filter((one) => one.projectId === taken.projectId);
  assert.deepEqual([added.name, added.color, added.mark], ['수학', '#4f83cc', 'pic:math']);
  assert.deepEqual(
    [copy.title, copy.notes, copy.tags, copy.priority, copy.dueDate, copy.needsDate],
    ['1장', '', ['진도'], 2, '', true],
  );
  assert.deepEqual(taken.undated, [copy.id]);
  assert.equal(copy.steps[0].title, '읽기');
  assert.equal(now.undo, '구성 받기');
  await command('undo', { step: taken.undo });
  now = await command('snapshot');
  assert.deepEqual(now.projects, before.projects);
  assert.deepEqual(now.tasks, before.tasks);

  await assert.rejects(command('template:pack', { projectId: 'gone' }), /프로젝트를 찾을 수/);
  await assert.rejects(command('template:pack', { id: 'gone' }), /구성을 찾을 수/);
});

test('one that is only kept takes no other’s place, and the store trusts no page', async (t) => {
  const { command } = host(t);
  const project = await command('project:add', { name: 'x'.repeat(100), color: '' });
  await command('task:add', { projectId: project.id, title: 'a', notes: '', tags: [] });
  const saved = await command('template:save', { projectId: project.id, name: MADE.name });
  assert.equal((await command('template:pack', { projectId: project.id })).name.length, 60);
  assert.equal((await command('template:pack', { id: saved.id })).name, MADE.name);

  const kept = await command('template:take', { pack: MADE, keep: true });
  await command('template:take', { pack: MADE, keep: true });
  const long = { ...MADE, name: 'x'.repeat(60) };
  await command('template:take', { pack: long, keep: true });
  await command('template:take', { pack: long, keep: true });
  let { templates, projects } = await command('snapshot');
  assert.deepEqual(
    templates.map((one) => one.name),
    [MADE.name, `${MADE.name} 2`, `${MADE.name} 3`, long.name, `${'x'.repeat(58)} 2`],
  );
  assert.equal(projects.length, 1);
  assert.deepEqual(await command('template:pack', { id: kept.id }), {
    ...MADE,
    name: `${MADE.name} 2`,
  });
  await command('undo');
  assert.equal((await command('snapshot')).templates.length, 4);

  for (const pack of [undefined, null, 'x', {}, { ...MADE, tasks: [] }, { name: 'a', tasks: [5] }])
    await assert.rejects(command('template:take', { pack }), /읽을 수 없어요/);
  // A colour that is none is left out, and the project gets the first that is free.
  const taken = await command('template:take', { pack: { ...MADE, color: 'red', mark: '<svg>' } });
  const { projects: after } = await command('snapshot');
  assert.match(after.find((one) => one.id === taken.projectId).color, /^#[0-9a-f]{6}$/);
  for (let count = 4; count < 50; count++)
    await command('template:take', { pack: MADE, keep: true });
  await assert.rejects(command('template:take', { pack: MADE, keep: true }), /50개까지/);
});

test('what is too long to be sent by hand is sent as far as it goes', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const project = store.addProject({ name: 'Reminders' });
  store.addTask({ projectId: project.id, title: 'a'.repeat(600), notes: 'b'.repeat(30000) });
  const [task] = store.packTemplate({ projectId: project.id }).tasks;
  assert.deepEqual([task.title.length, task.notes.length], [500, 20000]);
});
