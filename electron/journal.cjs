// Taking things back. While a step is being done, triggers write down for every row it touches the
// statement that would put that row back; undoing runs those statements in reverse. So whatever a
// command changes, in however many tables, comes back whole, and no command needs to know how.
// (The method is SQLite's own: https://www.sqlite.org/undoredo.html.) It lives as long as the
// database is open; what was deleted earlier is in the trash (store.cjs, trash).
const TABLES = {
  projects: 'id',
  tasks: 'id',
  sessions: 'id',
  session_steps: 'sessionId',
  event_tasks: 'taskId',
  plans: 'id',
  plan_series: 'id',
  events: 'id',
  goals: 'id',
  dones: 'id',
  trash: 'id',
  deleted_sessions: 'id',
  ignored_reminders: 'id',
  settings: 'key',
};
// The settings a step can change along with the records. Everything else there, the timer's
// heartbeat above all, is nothing to take back.
const SETTINGS = ['templates', 'preferences', 'reminderProjectId'];
const MOST = 100;

class Journal {
  constructor(db) {
    this.db = db;
    this.steps = [];
    this.undone = [];
    this.count = 0;
    this.inside = 0;
    db.exec(`PRAGMA temp_store=MEMORY;
      CREATE TEMP TABLE IF NOT EXISTS journal_now (step INTEGER NOT NULL);
      CREATE TEMP TABLE IF NOT EXISTS journal (seq INTEGER PRIMARY KEY, step INTEGER NOT NULL, tbl TEXT NOT NULL, pk TEXT NOT NULL, sql TEXT NOT NULL);
      INSERT INTO journal_now VALUES (0);`);
    for (const [table, key] of Object.entries(TABLES)) this.watch(table, key);
  }
  watch(table, key) {
    const columns = this.db
      .prepare(`PRAGMA main.table_info(${table})`)
      .all()
      .map((column) => column.name);
    const when = `(SELECT step FROM journal_now) > 0${table === 'settings' ? ` AND ROW.key IN (${SETTINGS.map((name) => `'${name}'`).join()})` : ''}`,
      note = (row, sql) =>
        `INSERT INTO journal(step,tbl,pk,sql) VALUES((SELECT step FROM journal_now),'${table}',${row}.${key},${sql});`;
    const values = columns.map((name) => `quote(OLD.${name})`).join(`||','||`),
      sets = columns.map((name) => `'${name}='||quote(OLD.${name})`).join(`||','||`);
    this.db.exec(`
      CREATE TEMP TRIGGER IF NOT EXISTS journal_${table}_i AFTER INSERT ON main.${table} WHEN ${when.replaceAll('ROW', 'NEW')}
        BEGIN ${note('NEW', `'DELETE FROM ${table} WHERE ${key}='||quote(NEW.${key})`)} END;
      CREATE TEMP TRIGGER IF NOT EXISTS journal_${table}_u AFTER UPDATE ON main.${table} WHEN ${when.replaceAll('ROW', 'OLD')}
        BEGIN ${note('OLD', `'UPDATE ${table} SET '||${sets}||' WHERE ${key}='||quote(NEW.${key})`)} END;
      CREATE TEMP TRIGGER IF NOT EXISTS journal_${table}_d AFTER DELETE ON main.${table} WHEN ${when.replaceAll('ROW', 'OLD')}
        BEGIN ${note('OLD', `'INSERT INTO ${table}(${columns.join()}) VALUES('||${values}||')'`)} END;`);
  }
  mark(step) {
    this.db.prepare('UPDATE journal_now SET step=?').run(step);
  }
  /** Does `work`, which must finish at once, as one step that can be taken back. */
  record(name, work) {
    if (this.inside) return work();
    const step = ++this.count;
    this.inside = step;
    this.mark(step);
    try {
      return work();
    } finally {
      this.mark(0);
      this.inside = 0;
      if (this.keep(this.steps, { step, name })) this.forget(this.undone.splice(0));
    }
  }
  /** Files a step, unless nothing was changed in it. */
  keep(list, entry) {
    const rows = this.db.prepare('SELECT tbl,pk FROM journal WHERE step=?').all(entry.step);
    if (!rows.length) return false;
    const touched = new Set(rows.map((row) => `${row.tbl}:${row.pk}`));
    // What a setting was right after: changed again since, by something that is no step, it stays.
    const settings = {};
    for (const row of rows) if (row.tbl === 'settings') settings[row.pk] = this.setting(row.pk);
    list.push({ ...entry, touched, settings });
    if (list.length > MOST) this.forget(list.splice(0, list.length - MOST));
    return true;
  }
  setting(key) {
    return this.db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value ?? null;
  }
  forget(steps) {
    const drop = this.db.prepare('DELETE FROM journal WHERE step=?');
    for (const { step } of steps) drop.run(step);
  }
  top() {
    return this.steps.at(-1) || null;
  }
  /**
   * Takes back a step: the last one, or an earlier one as long as nothing it touched has been
   * changed again since. Resolves to its name.
   */
  undo(step = this.top()?.step) {
    return this.turn(this.steps, this.undone, step);
  }
  redo() {
    return this.turn(this.undone, this.steps, this.undone.at(-1)?.step);
  }
  turn(from, to, step) {
    const at = from.findIndex((entry) => entry.step === step),
      entry = from[at];
    if (!entry)
      throw new Error(from === this.steps ? '되돌릴 것이 없어요.' : '다시 할 것이 없어요.');
    if (
      from.slice(at + 1).some((later) => [...entry.touched].some((row) => later.touched.has(row)))
    )
      throw new Error('그 뒤에 또 바꾼 것이 있어서 이것만 되돌릴 수 없어요.');
    const rows = this.db
      .prepare('SELECT tbl,pk,sql FROM journal WHERE step=? ORDER BY seq DESC')
      .all(step);
    const next = ++this.count;
    this.db.exec('SAVEPOINT journal_turn');
    this.mark(next);
    try {
      for (const row of rows) {
        if (row.tbl === 'settings' && this.setting(row.pk) !== entry.settings[row.pk]) continue;
        this.db.exec(row.sql);
      }
      this.mark(0);
      this.db.exec('RELEASE journal_turn');
    } catch (error) {
      this.db.exec('ROLLBACK TO journal_turn; RELEASE journal_turn');
      this.mark(0);
      this.db.prepare('DELETE FROM journal WHERE step=?').run(next);
      // A task made in the step has been worked on since, and a record keeps its task.
      if (/FOREIGN KEY/i.test(error.message))
        throw new Error('그 뒤에 남긴 기록이 있어서 되돌릴 수 없어요.');
      throw error;
    }
    from.splice(at, 1);
    this.forget([entry]);
    // What it takes to do it again. Undoing leaves the steps that were undone before as they are.
    this.keep(to, { step: next, name: entry.name });
    return entry.name;
  }
  /** Rows that have gone somewhere else, out of reach of a step: what was done to them stays done. */
  lose(rows) {
    const gone = new Set(
        Object.entries(rows).flatMap(([table, list]) =>
          list.map((row) => `${table}:${row[TABLES[table]]}`),
        ),
      ),
      hit = (entry) => [...entry.touched].some((row) => gone.has(row));
    for (const list of ['steps', 'undone']) {
      this.forget(this[list].filter(hit));
      this[list] = this[list].filter((entry) => !hit(entry));
    }
  }
  /** Nothing before this can be taken back: another copy of the records is in place. */
  clear() {
    this.steps = [];
    this.undone = [];
    this.db.exec('DELETE FROM journal');
  }
}

module.exports = { Journal };
