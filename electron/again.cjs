// What comes round again: tasks that are due every week, and time set aside every day. A repeating
// task stays one task, with all its focus time on it: done, it is due the next time, and that it
// was done is written down (dones). Repeating time is laid out as real plans, some months ahead,
// each of which can be moved, dropped or ticked off by itself. The methods become the store's.
const { randomUUID } = require('node:crypto');
const { cleanRepeat, shiftRepeat, daysOf, nextOf, between, shift } = require('./repeat.mjs');
const { dayOf, moment, minuteOf } = require('./events.cjs');

// How far ahead repeating plans are laid out: past the end of a semester.
const AHEAD_DAYS = 200;

const againMethods = {
  dones() {
    return this.db
      .prepare('SELECT * FROM dones ORDER BY at DESC, rowid DESC')
      .all()
      .map((row) => ({ ...row }));
  },
  addDone(done) {
    const row = { id: randomUUID(), planId: '', due: '', next: '', ...done };
    this.db
      .prepare('INSERT INTO dones(id,taskId,planId,due,next,at) VALUES(?,?,?,?,?,?)')
      .run(row.id, row.taskId, row.planId, row.due, row.next, row.at);
    return row;
  },
  /**
   * Ticks a task off, or takes the tick back. One that repeats is written down as done for this
   * time and is due the next; only its last time ends it. Resolves to the task, with `next` when
   * there is one.
   */
  completeTask(id, completed, { now = Date.now(), planId = '' } = {}) {
    const task = this.task(id);
    if (!task) throw new Error('업무를 찾을 수 없어요.');
    if (!completed || !task.repeat || task.completed) return this.updateTask(id, { completed });
    const today = dayOf(now),
      due = task.dueDate || today,
      next = nextOf(task.repeat, due, due > today ? due : today);
    if (!next) return this.updateTask(id, { completed: true });
    this.addDone({ taskId: id, planId, due, next, at: now });
    this.updateTask(id, {
      dueDate: next,
      startDate: task.startDate ? shift(next, -between(task.startDate, due)) : '',
    });
    this.db
      .prepare(
        "UPDATE tasks SET steps=?, activeStep='', progressDone=?, queueDay='', queuedAt=0, postponed=0, stuck=0 WHERE id=?",
      )
      .run(
        JSON.stringify(task.steps.map((step) => ({ ...step, done: false }))),
        // An amount that was reached begins again; one still under way, a book say, goes on.
        task.progressTotal && task.progressDone >= task.progressTotal ? 0 : task.progressDone,
        id,
      );
    return { ...this.task(id), next };
  },
  /** Takes back one time a repeating task or plan was ticked off. */
  removeDone(id) {
    const done = this.db.prepare('SELECT * FROM dones WHERE id=?').get(id);
    if (!done) throw new Error('끝낸 기록을 찾을 수 없어요.');
    this.db.prepare('DELETE FROM dones WHERE id=?').run(id);
    const task = this.task(done.taskId);
    // Only while it still waits for the time that came after this one.
    if (task && done.due && task.dueDate === done.next && !task.completed)
      this.updateTask(task.id, {
        dueDate: done.due,
        startDate: task.startDate ? shift(done.due, -between(task.startDate, task.dueDate)) : '',
      });
  },
  /** Ticks off one of a repeating plan's times, and the task with it when it was due that day. */
  completePlan(id, completed, { now = Date.now() } = {}) {
    const plan = this.plan(id),
      task = plan && this.task(plan.taskId);
    if (!task) throw new Error('계획을 찾을 수 없어요.');
    const there = this.db.prepare('SELECT id FROM dones WHERE planId=?').get(id);
    if (!completed) {
      if (there) this.removeDone(there.id);
      else if (task.completed) this.updateTask(task.id, { completed: false });
      return this.task(task.id);
    }
    if (there) return task;
    if (!plan.seriesId && !task.repeat) return this.completeTask(task.id, true, { now });
    if (task.repeat && task.dueDate === dayOf(plan.startAt)) {
      const done = this.completeTask(task.id, true, { now, planId: id });
      if (done.next) return done;
    }
    this.addDone({ taskId: task.id, planId: id, at: now });
    return this.task(task.id);
  },

  series(id) {
    const row = id && this.db.prepare('SELECT * FROM plan_series WHERE id=?').get(id);
    return row ? { ...row, repeat: JSON.parse(row.repeat) } : null;
  },
  allSeries() {
    return this.db
      .prepare('SELECT * FROM plan_series')
      .all()
      .map((row) => ({ ...row, repeat: JSON.parse(row.repeat) }));
  },
  writeSeries(series) {
    this.db
      .prepare(
        'INSERT INTO plan_series(id,taskId,repeat,startDay,minute,minutes,madeTo,google) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET taskId=excluded.taskId, repeat=excluded.repeat, startDay=excluded.startDay, minute=excluded.minute, minutes=excluded.minutes, madeTo=excluded.madeTo, google=excluded.google',
      )
      .run(
        series.id,
        series.taskId,
        JSON.stringify(series.repeat),
        series.startDay,
        series.minute,
        series.minutes,
        series.madeTo,
        +!!series.google,
      );
    return series;
  },
  /** Lays out a repeating plan's days up to some months from `now`; earlier ones are never redone. */
  growSeries(now = Date.now(), only = '') {
    const to = shift(dayOf(now), AHEAD_DAYS),
      made = [];
    for (const series of this.allSeries()) {
      if (only && series.id !== only) continue;
      if (series.madeTo >= to || (series.repeat.until && series.madeTo >= series.repeat.until))
        continue;
      const task = this.task(series.taskId);
      if (!task || (task.completed && !task.repeat)) continue;
      for (const day of daysOf(series.repeat, series.startDay, shift(series.madeTo, 1), to)) {
        const startAt = moment(day, series.minute),
          id = randomUUID();
        this.insertPlan(
          {
            id,
            taskId: series.taskId,
            startAt,
            endAt: startAt + series.minutes * 60000,
            seriesId: series.id,
          },
          now,
        );
        made.push(id);
      }
      this.db.prepare('UPDATE plan_series SET madeTo=? WHERE id=?').run(to, series.id);
    }
    return made;
  },
  /** Makes a plan the first of a repeating one, by a rule. */
  repeatPlan(id, repeat, { google = false, now = Date.now() } = {}) {
    const plan = this.plan(id);
    if (!plan) throw new Error('계획을 찾을 수 없어요.');
    const day = dayOf(plan.startAt),
      rule = cleanRepeat(repeat, day);
    if (plan.seriesId) this.endSeries(plan);
    if (!rule) {
      this.db.prepare("UPDATE plans SET seriesId='' WHERE id=?").run(id);
      return this.plan(id);
    }
    const series = this.writeSeries({
      id: randomUUID(),
      taskId: plan.taskId,
      repeat: rule,
      startDay: day,
      minute: minuteOf(plan.startAt),
      minutes: Math.round((plan.endAt - plan.startAt) / 60000),
      madeTo: day,
      google,
    });
    this.db.prepare('UPDATE plans SET seriesId=? WHERE id=?').run(series.id, id);
    // One begun some time ago is laid out from then on, but not into days that are over.
    const today = dayOf(now);
    if (day < shift(today, -1)) {
      series.madeTo = shift(today, -1);
      this.db.prepare('UPDATE plan_series SET madeTo=? WHERE id=?').run(series.madeTo, series.id);
    }
    this.growSeries(now, series.id);
    return this.plan(id);
  },
  seriesPlans(plan, scope) {
    return this.db
      .prepare(
        `SELECT * FROM plans WHERE seriesId=? ${scope === 'all' ? '' : 'AND startAt>=?'} ORDER BY startAt`,
      )
      .all(...(scope === 'all' ? [plan.seriesId] : [plan.seriesId, plan.startAt]))
      .map((row) => ({ ...row }));
  },
  /** Drops a repeating plan's times after `plan`, which itself stays. */
  endSeries(plan) {
    for (const later of this.seriesPlans(plan)) if (later.id !== plan.id) this.deletePlan(later.id);
    const series = this.series(plan.seriesId);
    if (!series) return;
    const day = dayOf(plan.startAt);
    // Nothing more is laid out; the times that were before keep belonging together.
    this.writeSeries({
      ...series,
      repeat: { ...series.repeat, until: day < series.startDay ? series.startDay : day },
      madeTo: day,
    });
  },
  /** Puts a plan, or it and those after it, at other times: moved by days, at one time of day. */
  movePlans(id, { startAt, endAt }, scope = 'one', { now = Date.now() } = {}) {
    const plan = this.plan(id);
    if (!plan) throw new Error('계획을 찾을 수 없어요.');
    this.checkPlanTimes(startAt, endAt);
    const series = this.series(plan.seriesId);
    if (scope !== 'after' || !series) return [this.movePlan(id, { startAt, endAt }, { now })];
    const by = between(dayOf(plan.startAt), dayOf(startAt)),
      minute = minuteOf(startAt),
      moved = [];
    for (const one of this.seriesPlans(plan)) {
      const at = moment(shift(dayOf(one.startAt), by), minute);
      moved.push(this.movePlan(one.id, { startAt: at, endAt: at + (endAt - startAt) }, { now }));
    }
    this.writeSeries({
      ...series,
      repeat: shiftRepeat(series.repeat, by),
      startDay: shift(series.startDay, by),
      madeTo: shift(series.madeTo, by),
      minute,
      minutes: Math.round((endAt - startAt) / 60000),
    });
    return moved;
  },
  /** Takes a plan away, or it and those after it. */
  deletePlans(id, scope = 'one') {
    const plan = this.plan(id);
    if (!plan) throw new Error('계획을 찾을 수 없어요.');
    if (scope === 'after' && plan.seriesId) this.endSeries(plan);
    this.deletePlan(id);
    if (
      plan.seriesId &&
      !this.db.prepare('SELECT id FROM plans WHERE seriesId=?').get(plan.seriesId)
    )
      this.db.prepare('DELETE FROM plan_series WHERE id=?').run(plan.seriesId);
  },
  /** The same time set aside once more, at another time. */
  copyPlan(id, { startAt, endAt }, { now = Date.now() } = {}) {
    const plan = this.plan(id);
    if (!plan) throw new Error('계획을 찾을 수 없어요.');
    return this.addPlan({ taskId: plan.taskId, startAt, endAt }, { now });
  },
};

module.exports = { againMethods, AHEAD_DAYS };
