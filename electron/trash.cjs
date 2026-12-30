// What was deleted, for thirty days: each thing whole, with everything that belongs to it, as the
// rows it was made of. Putting it back writes those rows again. The methods become the store's.
const { randomUUID } = require('node:crypto');

const KEEP_DAYS = 30;
// In the order they can be written: whatever a row points to comes before it.
const TABLES = [
  'projects',
  'tasks',
  'event_tasks',
  'plan_series',
  'plans',
  'sessions',
  'session_steps',
  'dones',
  'events',
  'goals',
];

// What a row is known by, where that is not its own id.
const KEYS = { session_steps: 'sessionId', event_tasks: 'taskId' };

const trashMethods = {
  /** The rows of a few projects or tasks and of all that hangs on them. */
  rowsOf({ projects = [], tasks = [], sessions = [], events = [], goals = [] }) {
    const list = (table, column, ids) =>
      ids.length
        ? this.db
            .prepare(`SELECT * FROM ${table} WHERE ${column} IN (${ids.map(() => '?').join()})`)
            .all(...ids)
            .map((row) => ({ ...row }))
        : [];
    const rows = { projects: list('projects', 'id', projects) };
    rows.tasks = [...list('tasks', 'projectId', projects), ...list('tasks', 'id', tasks)];
    const all = rows.tasks.map((task) => task.id);
    rows.event_tasks = list('event_tasks', 'taskId', all);
    rows.plan_series = list('plan_series', 'taskId', all);
    rows.plans = list('plans', 'taskId', all);
    rows.sessions = [...list('sessions', 'taskId', all), ...list('sessions', 'id', sessions)];
    rows.session_steps = list(
      'session_steps',
      'sessionId',
      rows.sessions.map((session) => session.id),
    );
    rows.dones = list('dones', 'taskId', all);
    rows.events = list('events', 'id', events);
    rows.goals = list('goals', 'id', goals);
    return Object.fromEntries(Object.entries(rows).filter(([, found]) => found.length));
  },
  /** Puts things in the trash: written down whole, then taken out of where they were. */
  discard(kind, title, what, extra = {}, more = {}) {
    const rows = this.rowsOf(what);
    const entry = {
      id: randomUUID(),
      kind,
      title: String(title).slice(0, 500),
      detail: JSON.stringify({
        // The subject of an event (subjects.cjs) is among the tasks, but is none.
        tasks: (rows.tasks?.length || 0) - (rows.event_tasks?.length || 0),
        sessions: rows.sessions?.length || 0,
        seconds: Math.round((rows.sessions || []).reduce((sum, row) => sum + row.seconds, 0)),
        ...extra,
      }),
      data: JSON.stringify({ ...rows, ...more }),
      deletedAt: Date.now(),
    };
    this.within(() => {
      this.db
        .prepare('INSERT INTO trash(id,kind,title,detail,data,deletedAt) VALUES(?,?,?,?,?,?)')
        .run(entry.id, entry.kind, entry.title, entry.detail, entry.data, entry.deletedAt);
      // A record that was deleted here is not brought back by importing an old file.
      for (const { id } of rows.sessions || [])
        this.db.prepare('INSERT OR IGNORE INTO deleted_sessions(id) VALUES(?)').run(id);
      for (const row of rows.tasks || []) this.ignoreReminder(row.reminderId);
      this.dropRows(rows);
    });
    return entry.id;
  },
  /** Takes rows out, those that belong to others first. */
  dropRows(rows) {
    this.within(() => {
      for (const table of [...TABLES].reverse()) {
        const key = KEYS[table] || 'id',
          drop = this.db.prepare(`DELETE FROM ${table} WHERE ${key}=?`);
        for (const row of rows[table] || []) drop.run(row[key]);
      }
    });
  },
  /** Runs `work` in a transaction, or in the one that is open already. */
  within(work) {
    this.db.exec('SAVEPOINT together');
    try {
      const result = work();
      this.db.exec('RELEASE together');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK TO together; RELEASE together');
      throw error;
    }
  },
  trash() {
    return this.db
      .prepare(
        'SELECT id,kind,title,detail,deletedAt FROM trash ORDER BY deletedAt DESC, rowid DESC',
      )
      .all()
      .map((row) => ({ ...row, detail: JSON.parse(row.detail) }));
  },
  /** Writes rows in, each with only the columns this version has. A row that is there stays. */
  insertRows(rows) {
    for (const table of TABLES) {
      if (!rows[table]?.length) continue;
      const columns = this.db
        .prepare(`PRAGMA main.table_info(${table})`)
        .all()
        .map((column) => column.name);
      for (const row of rows[table]) {
        const names = columns.filter((name) => row[name] !== undefined);
        this.db
          .prepare(
            `INSERT OR IGNORE INTO ${table}(${names.join()}) VALUES(${names.map(() => '?').join()})`,
          )
          .run(...names.map((name) => row[name]));
      }
    }
  },
  /** Puts something back where it was. Resolves to what it is: { kind, title, ids }. */
  restoreTrash(id) {
    const entry = this.db.prepare('SELECT * FROM trash WHERE id=?').get(id);
    if (!entry) throw new Error('지운 항목을 찾을 수 없어요.');
    const rows = JSON.parse(entry.data),
      detail = JSON.parse(entry.detail);
    this.within(() => {
      if (entry.kind === 'template') {
        const all = this.templates().filter((template) => template.id !== rows.template.id);
        if (all.length >= 50) throw new Error('구성은 50개까지 저장할 수 있어요.');
        this.setSetting('templates', [...all, rows.template]);
      }
      // Its project may be gone by now, and a record's task too: then it goes where loose work is.
      for (const task of rows.tasks || [])
        if (
          !(rows.projects || []).some((project) => project.id === task.projectId) &&
          !this.db.prepare('SELECT id FROM projects WHERE id=?').get(task.projectId)
        )
          task.projectId = (rows.event_tasks || []).some((row) => row.taskId === task.id)
            ? this.ensureEventProject()
            : this.ensureInbox().id;
      if (entry.kind === 'session' && rows.sessions && !this.task(rows.sessions[0].taskId))
        rows.sessions[0].taskId = (
          detail.event
            ? this.ensureSubject({ ...detail.event, title: detail.task })
            : this.addLocalTask({
                title: detail.task || '이름 없는 업무',
                projectId: this.ensureInbox().id,
              })
        ).id;
      this.insertRows(rows);
      // The event may have been given a new subject meanwhile: they are one again.
      if (rows.event_tasks) this.settleSubjects();
      if (detail.inbox && rows.projects) this.setSetting('reminderProjectId', rows.projects[0].id);
      for (const session of rows.sessions || [])
        this.db.prepare('DELETE FROM deleted_sessions WHERE id=?').run(session.id);
      for (const task of rows.tasks || [])
        if (task.reminderId)
          this.db.prepare('DELETE FROM ignored_reminders WHERE id=?').run(task.reminderId);
      this.db.prepare('DELETE FROM trash WHERE id=?').run(id);
    });
    if (rows.plan_series) this.growSeries();
    return {
      kind: entry.kind,
      title: entry.title,
      ids: (
        rows[
          {
            project: 'projects',
            task: 'tasks',
            session: 'sessions',
            event: 'events',
            goal: 'goals',
          }[entry.kind]
        ] || []
      ).map((row) => row.id),
    };
  },
  /** Takes things out of the trash for good: one, or all of them. */
  emptyTrash(id) {
    if (id) {
      if (!this.db.prepare('DELETE FROM trash WHERE id=?').run(id).changes)
        throw new Error('지운 항목을 찾을 수 없어요.');
    } else this.db.exec('DELETE FROM trash');
  },
  sweepTrash(now = Date.now()) {
    this.db.prepare('DELETE FROM trash WHERE deletedAt<?').run(now - KEEP_DAYS * 86400000);
  },

  deleteTask(id) {
    const task = this.task(id);
    if (!task) throw new Error('업무를 찾을 수 없어요.');
    return this.discard('task', task.title, { tasks: [id] });
  },
  deleteProject(id) {
    const project = this.projects().find((one) => one.id === id);
    if (!project) throw new Error('프로젝트를 찾을 수 없어요.');
    return this.within(() => {
      const kept = this.discard(
        'project',
        project.isInbox ? '미분류' : project.name,
        { projects: [id] },
        {
          inbox: project.isInbox,
        },
      );
      const prefs = this.getSetting('preferences', {});
      if (prefs.reminderLinks?.some((link) => link.projectId === id))
        this.setSetting('preferences', {
          ...prefs,
          reminderLinks: prefs.reminderLinks.filter((link) => link.projectId !== id),
        });
      if (project.isInbox) this.setSetting('reminderProjectId', null);
      return kept;
    });
  },
  deleteSession(id) {
    const session = this.db.prepare('SELECT * FROM sessions WHERE id=?').get(id);
    // Deleted already, from another window say: nothing is left to do.
    if (!session) return '';
    const title = this.task(session.taskId)?.title || '',
      event = this.subjectOf({ id: session.taskId })?.event;
    return this.discard(
      'session',
      title,
      { sessions: [id] },
      {
        task: title,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        // Of an event, so that it finds its way back to it.
        ...(event ? { event } : {}),
      },
    );
  },

  /** A task once more, still to be done: what it says, not what became of it. */
  copyTask(id, { projectId, title } = {}) {
    const task = this.task(id);
    if (!task) throw new Error('업무를 찾을 수 없어요.');
    const copy = this.addLocalTask({
      projectId: projectId || task.projectId,
      title: title || task.title,
      notes: task.notes,
      tags: task.tags,
      dueDate: task.dueDate,
      startDate: task.startDate,
      dueTime: task.dueTime,
      repeat: task.repeat,
    });
    this.updateTaskExtras(copy.id, {
      priority: task.priority,
      progressTotal: task.progressTotal,
      progressUnit: task.progressUnit,
      steps: task.steps.map((step) => ({ title: step.title })),
    });
    if (!projectId) this.placeAfter(copy.id, id);
    return this.task(copy.id);
  },
  /** Moves a task to right after another one of its project. */
  placeAfter(id, other) {
    const { projectId } = this.task(other),
      ids = this.db
        .prepare(
          'SELECT id FROM tasks WHERE projectId=? AND id<>? ORDER BY position,updatedAt DESC',
        )
        .all(projectId, id)
        .map((row) => row.id);
    ids.splice(ids.indexOf(other) + 1, 0, id);
    this.setTaskOrder(projectId, ids);
  },
  /** A project once more, with its open tasks and none of its records. */
  copyProject(id) {
    const project = this.projects().find((one) => one.id === id);
    if (!project) throw new Error('프로젝트를 찾을 수 없어요.');
    return this.within(() => {
      const names = new Set(this.projects().map((one) => one.name));
      let name = `${project.isInbox ? '미분류' : project.name} 사본`;
      for (let n = 2; names.has(name); n++) name = `${project.name} 사본 ${n}`;
      const copy = this.addProject({
        name: name.slice(0, 100),
        color: project.color,
        mark: project.mark,
      });
      for (const task of this.tasks()
        .filter((one) => one.projectId === id && !one.archived)
        .sort((a, b) => a.position - b.position))
        this.copyTask(task.id, { projectId: copy.id });
      const order = this.projects()
        .map((one) => one.id)
        .filter((one) => one !== copy.id);
      order.splice(order.indexOf(id) + 1, 0, copy.id);
      this.setProjectOrder(order);
      return copy;
    });
  },
};

const goalMethods = {
  goals() {
    return this.db
      .prepare('SELECT * FROM goals ORDER BY date,createdAt')
      .all()
      .map((row) => ({ ...row, pinned: !!row.pinned }));
  },
  /**
   * The goal that is counted down to at the top: the pinned one, or the next to come, or the one
   * that was last. It is written among the preferences too, where the list of workspaces and an
   * earlier version look for it.
   */
  mainGoal(today) {
    const goals = this.goals(),
      end = (goal) => goal.endDate || goal.date;
    return (
      goals.find((goal) => goal.pinned) ||
      goals.find((goal) => end(goal) >= today) ||
      goals.at(-1) ||
      null
    );
  },
  settleGoal(today) {
    const goal = this.mainGoal(today),
      saved = this.getSetting('preferences', {}),
      next = {
        goalName: goal?.name || '',
        goalDate: goal?.date || '',
        goalEndDate: goal?.endDate || '',
      };
    if (Object.entries(next).some(([key, value]) => (saved[key] || '') !== value))
      this.setSetting('preferences', { ...saved, ...next });
  },
  saveGoal({ id, name, date, endDate = '', pinned }, today) {
    const goal = this.validateGoal(name, date, endDate);
    if (!goal.name) throw new Error('목표명과 올바른 목표 날짜를 입력해 주세요.');
    const old = id && this.goals().find((one) => one.id === id);
    if (id && !old) throw new Error('목표를 찾을 수 없어요.');
    if (!old && this.goals().length >= 30) throw new Error('목표는 30개까지 둘 수 있어요.');
    const pin = pinned === undefined ? !!old?.pinned : !!pinned,
      key = old?.id || randomUUID();
    if (pin) this.db.prepare('UPDATE goals SET pinned=0 WHERE id<>? AND pinned=1').run(key);
    this.db
      .prepare(
        'INSERT INTO goals(id,name,date,endDate,pinned,createdAt) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, date=excluded.date, endDate=excluded.endDate, pinned=excluded.pinned',
      )
      .run(key, goal.name, goal.date, goal.endDate, +pin, old?.createdAt || Date.now());
    this.settleGoal(today);
    return this.goals().find((one) => one.id === key);
  },
  deleteGoal(id, today) {
    const goal = this.goals().find((one) => one.id === id);
    if (!goal) throw new Error('목표를 찾을 수 없어요.');
    this.discard('goal', goal.name, { goals: [id] }, { date: goal.date });
    this.settleGoal(today);
  },
};

module.exports = { trashMethods, goalMethods, KEEP_DAYS };
