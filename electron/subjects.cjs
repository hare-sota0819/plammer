// The focus that goes into an event (일정). A record belongs to a task, so an event that is focused
// on has one of its own, its subject: a row among the tasks like any other, but in no list of them.
// `event_tasks` beside it says which event it stands for, with what the event was last called and
// coloured, so that a record still reads once the event is gone. A version from before subjects
// simply shows them as tasks of a project called 일정. The methods become the store's (store.cjs).
const { randomUUID } = require('node:crypto');

// Where the subjects are that were put in no project. Always this one, in every file.
const EVENT_PROJECT = 'focus-on-events';
const OWN_COLOUR = '#5b7bb4';
const isColour = (value) => /^#[0-9a-f]{6}$/i.test(value || '');

/**
 * An event as the interface names it, checked: { key, title, color, calendar }. `key` is the same
 * for every day of an event that repeats, so that a class has one subject all term.
 */
function cleanSubject(input) {
  const key = typeof input?.key === 'string' ? input.key : '';
  if (!key || key.length > 2000) throw new Error('일정을 찾을 수 없어요.');
  const title = String(input.title || '')
    .trim()
    .slice(0, 500);
  return {
    key,
    title: title || '(제목 없음)',
    color: isColour(input.color) ? input.color.toLowerCase() : '',
    calendar: typeof input.calendar === 'string' ? input.calendar.slice(0, 200) : '',
  };
}

const subjectMethods = {
  subjects() {
    return this.db
      .prepare(
        'SELECT t.*, e.eventKey, e.color AS eventColor, e.tint, e.calendar FROM event_tasks e JOIN tasks t ON t.id=e.taskId ORDER BY t.updatedAt DESC',
      )
      .all()
      .map((row) => this.decodeSubject(row));
  },
  decodeSubject(row) {
    if (!row) return null;
    const { eventKey: key, eventColor: color, tint, calendar, ...task } = row;
    return { ...this.decodeTask(task), event: { key, color, tint, calendar } };
  },
  /** The subject of an event, or the one a task is; null for a task that is just a task. */
  subjectOf({ key = '', id = '' }) {
    if (!key && !id) return null;
    return this.decodeSubject(
      this.db
        .prepare(
          `SELECT t.*, e.eventKey, e.color AS eventColor, e.tint, e.calendar FROM event_tasks e JOIN tasks t ON t.id=e.taskId WHERE ${key ? 'e.eventKey' : 'e.taskId'}=? ORDER BY e.rowid LIMIT 1`,
        )
        .get(key || id),
    );
  },
  /** The project of the subjects that are in none, once there has been one. */
  eventProject() {
    const row = this.db.prepare('SELECT * FROM projects WHERE id=?').get(EVENT_PROJECT);
    return row ? { ...row, archived: false, isInbox: false, isEvents: true } : null;
  },
  ensureEventProject() {
    this.db
      .prepare(
        "INSERT OR IGNORE INTO projects(id,name,color,createdAt,mark,position) VALUES(?,'일정',?,?,'square',?)",
      )
      .run(EVENT_PROJECT, OWN_COLOUR, Date.now(), this.nextProjectPosition());
    return EVENT_PROJECT;
  },
  /** The subject of an event, made the first time it is asked for, and brought up to date. */
  ensureSubject(input) {
    const event = cleanSubject(input),
      found = this.subjectOf({ key: event.key });
    if (found) {
      this.renewSubject(found, event);
      return this.subjectOf({ id: found.id });
    }
    return this.within(() => {
      // Never one of Apple's reminders, whatever its project is tied to: it is no task.
      const { id } = this.addTask({ title: event.title, projectId: this.ensureEventProject() });
      this.db
        .prepare("INSERT INTO event_tasks(taskId,eventKey,color,tint,calendar) VALUES(?,?,?,'',?)")
        .run(id, event.key, event.color, event.calendar);
      return this.subjectOf({ id });
    });
  },
  /** Takes over what an event is called and coloured now. Resolves to whether anything was new. */
  renewSubject(subject, { title, color, calendar }) {
    let changed = false;
    if (title && title !== subject.title) {
      this.db.prepare('UPDATE tasks SET title=? WHERE id=?').run(title, subject.id);
      changed = true;
    }
    if (color !== subject.event.color || calendar !== subject.event.calendar) {
      this.db
        .prepare('UPDATE event_tasks SET color=?, calendar=? WHERE taskId=?')
        .run(color, calendar, subject.id);
      changed = true;
    }
    return changed;
  },
  /**
   * Brings the subjects up to the events as they were read: { key, title, color, calendar }, one
   * for every day. A day of a repeating event that was given a name of its own does not rename the
   * rest: the name most of its days have is the event's.
   */
  renewSubjects(events) {
    const wanted = new Map(this.subjects().map((subject) => [subject.event.key, subject]));
    if (!wanted.size) return false;
    const seen = new Map();
    for (const event of events) {
      if (!wanted.has(event.key)) continue;
      const names = seen.get(event.key) || seen.set(event.key, new Map()).get(event.key),
        name = JSON.stringify([event.title, event.color, event.calendar]);
      names.set(name, (names.get(name) || 0) + 1);
    }
    let changed = false;
    this.within(() => {
      for (const [key, names] of seen) {
        const [name] = [...names].sort((a, b) => b[1] - a[1])[0],
          [title, color, calendar] = JSON.parse(name);
        if (this.renewSubject(wanted.get(key), cleanSubject({ key, title, color, calendar })))
          changed = true;
      }
    });
    return changed;
  },
  /** What the app keeps about an event for itself: the project its focus counts for, and a colour. */
  setSubject(id, { projectId, tint }) {
    const subject = this.subjectOf({ id });
    if (!subject) throw new Error('일정을 찾을 수 없어요.');
    if (projectId !== undefined) {
      if (projectId && !this.projects().some((one) => one.id === projectId && !one.archived))
        throw new Error('프로젝트를 선택해 주세요.');
      const next = projectId || this.ensureEventProject();
      if (next !== subject.projectId)
        this.db
          .prepare('UPDATE tasks SET projectId=?, position=? WHERE id=?')
          .run(next, this.nextTaskPosition(next), id);
    }
    if (tint !== undefined) {
      if (tint && !isColour(tint)) throw new Error('일정 색을 확인해 주세요.');
      this.db
        .prepare('UPDATE event_tasks SET tint=? WHERE taskId=?')
        .run((tint || '').toLowerCase(), id);
    }
    return this.subjectOf({ id });
  },
  /**
   * An event became another one, whole or from one moment to another: a day of it that goes its own
   * way, the days after one, or all of it in another calendar. Its focus in that time goes along,
   * and so does what was chosen for it. Resolves to { from, to }, the subjects' ids, if it had one.
   */
  splitSubject(key, next, { after = -Infinity, before = Infinity } = {}) {
    const old = this.subjectOf({ key });
    if (!old || key === next.key) return null;
    const all = after === -Infinity && before === Infinity;
    return this.within(() => {
      if (all && !this.subjectOf({ key: next.key })) {
        this.db.prepare('UPDATE event_tasks SET eventKey=? WHERE taskId=?').run(next.key, old.id);
        this.renewSubject(old, cleanSubject(next));
        return { from: old.id, to: old.id };
      }
      const made = this.ensureSubject(next);
      this.db.prepare('UPDATE tasks SET projectId=? WHERE id=?').run(old.projectId, made.id);
      this.db.prepare('UPDATE event_tasks SET tint=? WHERE taskId=?').run(old.event.tint, made.id);
      this.db
        .prepare('UPDATE sessions SET taskId=? WHERE taskId=? AND startedAt>=? AND startedAt<?')
        .run(made.id, old.id, Math.max(0, after), Math.min(8640000000000000, before));
      return { from: old.id, to: made.id };
    });
  },
  /** The subject that has nothing to its name, and so goes with its event when that is deleted. */
  bareSubject(key) {
    const subject = this.subjectOf({ key });
    return subject &&
      this.getSetting('activeTimer')?.taskId !== subject.id &&
      !this.db.prepare('SELECT id FROM sessions WHERE taskId=? LIMIT 1').get(subject.id)
      ? subject
      : null;
  },
  /**
   * Puts right what another version or a file from elsewhere left: a task among the events that is
   * no event's becomes a subject of its own, and two of the same event become one.
   */
  settleSubjects() {
    this.db
      .prepare(
        "INSERT INTO event_tasks(taskId,eventKey) SELECT id,'' FROM tasks WHERE projectId=? AND id NOT IN (SELECT taskId FROM event_tasks)",
      )
      .run(EVENT_PROJECT);
    this.db.exec('DELETE FROM event_tasks WHERE taskId NOT IN (SELECT id FROM tasks)');
    const twice = this.db
      .prepare(
        "SELECT eventKey FROM event_tasks WHERE eventKey<>'' GROUP BY eventKey HAVING COUNT(*)>1",
      )
      .all();
    for (const { eventKey } of twice) {
      const [kept, ...rest] = this.db
        .prepare('SELECT taskId FROM event_tasks WHERE eventKey=? ORDER BY rowid')
        .all(eventKey);
      for (const { taskId } of rest) {
        this.db.prepare('UPDATE sessions SET taskId=? WHERE taskId=?').run(kept.taskId, taskId);
        this.db.prepare('DELETE FROM event_tasks WHERE taskId=?').run(taskId);
        this.db.prepare('DELETE FROM tasks WHERE id=?').run(taskId);
      }
    }
  },
};

module.exports = { subjectMethods, cleanSubject, EVENT_PROJECT, OWN_COLOUR };
