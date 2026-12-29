// The web app's stand-in for node:sqlite (web/core/node/sqlite.cjs), on SQLite's WebAssembly build.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const real = require('node:sqlite');
const adapter = require('../web/core/node/sqlite.cjs');

// The app as the browser's bundle has it: the stand-ins of web/core/node.
const files = require('../web/core/node/fs.cjs'),
  stand = {
    'node:sqlite': adapter,
    'node:fs': files,
    'node:path': require('../web/core/node/path.cjs'),
  };
const load = Module._load;
Module._load = function (name, parent, ...rest) {
  const ours = /[\\/](electron|web[\\/]core)[\\/][^\\/]+$/.test(parent?.filename || '');
  return (ours && stand[name]) || load.call(this, name, parent, ...rest);
};
const { createHost } = require('../web/core/host.cjs');
const { seedDemo } = require('../web/core/demo-seed.cjs');
const { Store } = require('../electron/store.cjs');

before(async () => {
  const { default: init } = await import('@sqlite.org/sqlite-wasm');
  sqlite3 = await init();
  ({ memoryShelf } = await import('../web/core/disk.ts'));
  phone();
});
let sqlite3, memoryShelf;
/** A browser that keeps `bytes` and the list of workspaces, as worker.ts sets one up. */
function phone(bytes = new Map(), list) {
  const kept = { bytes, list },
    shelf = memoryShelf(sqlite3, bytes);
  adapter.configure(sqlite3, shelf.open);
  files.configure({ ...shelf, keep: (text) => (kept.list = text) }, list);
  return {
    kept,
    shelf,
    host: (options) =>
      createHost({
        dir: '',
        dump: (store) => sqlite3.capi.sqlite3_js_db_export(store.db.db),
        put: shelf.put,
        ...options,
      }),
  };
}

test('it answers as node:sqlite does', () => {
  const answers = [real, adapter].map(({ DatabaseSync }) => {
    const db = new DatabaseSync(':memory:');
    const said = [];
    db.exec('PRAGMA journal_mode=WAL; CREATE TABLE t (a INTEGER, b TEXT, c REAL)');
    const add = db.prepare('INSERT INTO t(a,b,c) VALUES (?,?,?)');
    for (const row of [
      [Date.UTC(2030, 0, 1), '밤식빵', 1.5],
      [-3, null, 60],
      [2, 'x'],
    ]) {
      const { changes, lastInsertRowid } = add.run(...row);
      said.push([changes, lastInsertRowid]);
    }
    said.push(db.prepare('UPDATE t SET b=? WHERE a>?').run('y', 0).changes);
    said.push(db.prepare('DELETE FROM t WHERE a=?').run(99).changes);
    said.push(db.prepare('SELECT * FROM t WHERE a=?').get(99) === undefined);
    const all = db.prepare('SELECT * FROM t ORDER BY a');
    said.push(all.all().map((row) => ({ ...row })));
    // A statement kept from before a column was added knows of it.
    db.exec('ALTER TABLE t ADD COLUMN d INTEGER NOT NULL DEFAULT 7');
    said.push(
      db
        .prepare('SELECT * FROM t ORDER BY a')
        .all()
        .map((row) => ({ ...row })),
    );
    assert.throws(() => add.run(1, undefined, 1));
    // node:sqlite refuses a boolean up to Node 22 and binds it as 1 or 0 from Node 24 on. The
    // store never binds one, so only the stand-in is held to an answer here: it refuses.
    if (DatabaseSync !== real.DatabaseSync) assert.throws(() => add.run(1, true, 1));
    assert.throws(() => add.run(1, 'x', 1, 1));
    assert.throws(() => db.prepare('SELECT nothing FROM nowhere'));
    db.exec('BEGIN');
    add.run(5, 'gone', 5);
    db.exec('ROLLBACK');
    said.push({ ...db.prepare('SELECT COUNT(*) AS n FROM t').get() });
    db.close();
    return said;
  });
  assert.deepEqual(answers[1], answers[0]);
});

test('the store, the timer and record transfer run on it', async () => {
  assert.ok(new Store(':memory:').db instanceof adapter.DatabaseSync);
  let now = Date.now() - 3600000;
  const host = phone().host({ now: () => now, seed: seedDemo });
  const { tasks, sessions } = host.snapshot();
  assert.ok(sessions.length > 40);
  const task = tasks.find((item) => !item.completed && !item.archived);
  await host.command('timer:start', { taskId: task.id, mode: 'pomo', minutes: 1 });
  now += 90000;
  host.tick();
  assert.equal(host.snapshot().timer, null);
  assert.equal(host.snapshot().sessions.length, sessions.length + 1);
  const { records, count } = await host.command('records:export');
  const other = phone().host();
  const preview = await other.command('records:preview', { text: JSON.stringify(records) });
  const result = await other.command('records:import', {
    token: preview.token,
    mappings: preview.tasks.map((row) => ({ sourceTaskId: row.id, targetTaskId: '' })),
  });
  assert.equal(result.added, count);
  host.close();
  other.close();
});

test('a browser keeps several workspaces, and a backup goes from one device to another', async () => {
  const { host: make, shelf, kept } = phone();
  const host = make({ seed: seedDemo });
  const before = host.snapshot();
  assert.deepEqual(kept.bytes.size, 0);
  await host.command('space:add', { name: '새 학기', goalName: '', goalDate: '' });
  assert.equal(host.snapshot().projects.length, 0);
  assert.deepEqual(
    host.snapshot().spaces.list.map((space) => space.name),
    ['내 워크스페이스', '새 학기'],
  );
  const first = host.snapshot().spaces.list[0],
    { bytes, fileName } = await host.command('space:export', { id: first.id });
  assert.match(fileName, /\.zip$/);
  const project = (await host.command('project:add', { name: '밤식빵' })).id;
  await host.command('project:send', { id: project, spaceId: first.id });
  await host.command('space:open', { id: first.id });
  assert.ok(host.snapshot().projects.some((one) => one.name === '밤식빵'));
  assert.equal(host.snapshot().sessions.length, before.sessions.length);
  host.close();
  shelf.gather();

  // The page is opened again on what was kept; the first one is where it has always been.
  assert.ok(kept.bytes.has('/plammer.sqlite'));
  const again = phone(kept.bytes, kept.list).host();
  assert.equal(again.snapshot().spaces.list.length, 2);
  assert.equal(again.snapshot().sessions.length, before.sessions.length);
  again.close();
  // Without the list the workspaces are found by their files.
  const lost = phone(kept.bytes).host();
  assert.equal(lost.snapshot().spaces.list.length, 2);
  lost.close();

  const other = phone().host();
  const taken = await other.command('space:import', { bytes });
  assert.equal(taken.sessions, before.sessions.length);
  await other.command('space:open', { id: taken.id });
  assert.equal(other.snapshot().tasks.length, before.tasks.length);
  await assert.rejects(
    other.command('space:import', { bytes: new Uint8Array(40) }),
    /내보낸 워크스페이스 파일이 아니에요/,
  );
  other.close();
});

test('the ZIP files of the desktop app and of a page are the same to both', async (t) => {
  const real = { fs: require('node:fs'), os: require('node:os'), path: require('node:path') };
  const { writeZip, readZip } = require('../web/core/zip.cjs');
  const dir = real.fs.mkdtempSync(real.path.join(real.os.tmpdir(), 'plammer-zip-'));
  t.after(() => real.fs.rmSync(dir, { recursive: true, force: true }));
  const file = real.path.join(dir, 'page.zip'),
    data = new TextEncoder().encode('밤식빵'.repeat(500));
  // The desktop app's own reader and writer, on the real file system.
  Module._load = load;
  for (const name of ['zip', 'unzip'])
    delete require.cache[require.resolve(`../electron/${name}.cjs`)];
  const desktop = {
    write: require('../electron/zip.cjs').writeZip,
    read: require('../electron/unzip.cjs').unzip,
  };
  real.fs.writeFileSync(file, await writeZip([{ name: 'space.json', data }]));
  await desktop.read(file, real.path.join(dir, 'out'));
  assert.deepEqual(
    new Uint8Array(real.fs.readFileSync(real.path.join(dir, 'out', 'space.json'))),
    data,
  );
  desktop.write(file, [{ name: 'space.sqlite', data }]);
  const found = await readZip(new Uint8Array(real.fs.readFileSync(file)));
  assert.deepEqual(found.get('space.sqlite'), data);
});
