// The app's own events (일정): what is on a day whether or not a calendar is connected. One that
// repeats is kept once, with its rule and the days left out; the interface draws its days. The
// methods here become the store's (store.cjs).
const { randomUUID } = require('node:crypto');
const { cleanRepeat, sameRepeat, shiftRepeat, shift, between, daysOf } = require('./repeat.mjs');

const DAY = 86400000,
  LONGEST = 400 * DAY;
const pad = (value) => String(value).padStart(2, '0');
const dayOf = (time) => {
  const date = new Date(time);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
/** A moment on a day, `minutes` after its midnight by the clock on the wall. */
const moment = (day, minutes = 0) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 0, minutes).getTime();
};
const minuteOf = (time) => {
  const date = new Date(time);
  return date.getHours() * 60 + date.getMinutes();
};
const isDay = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

/**
 * An event as it was asked for, checked: { title, allDay, startDay, endDay, startAt, endAt, … }.
 * Whole days are named by their first and last day, hours by their moments.
 */
function cleanEvent(input, old = {}) {
  const pick = (name, fallback) =>
    input[name] === undefined ? (old[name] ?? fallback) : input[name];
  const title = String(pick('title', '')).trim();
  if (!title || title.length > 500) throw new Error('일정 이름을 적어 주세요.');
  const allDay = !!pick('allDay', false);
  let { startDay, endDay, startAt, endAt } = old;
  if (input.start !== undefined || input.end !== undefined || startAt === undefined) {
    if (allDay) {
      [startDay, endDay] = [input.start, input.end ?? input.start];
      if (!isDay(startDay) || !isDay(endDay)) throw new Error('일정 날짜를 확인해 주세요.');
      startAt = moment(startDay);
      endAt = moment(shift(endDay, 1));
    } else {
      [startAt, endAt] = [input.start, input.end];
      if (
        ![startAt, endAt].every(
          (value) => Number.isFinite(value) && value >= 0 && value <= 8640000000000000,
        )
      )
        throw new Error('일정 시각을 확인해 주세요.');
      startDay = dayOf(startAt);
      endDay = dayOf(Math.max(startAt, endAt - 1));
    }
  }
  if (endAt <= startAt) throw new Error('끝나는 때가 시작보다 늦어야 해요.');
  if (endAt - startAt > LONGEST) throw new Error('일정이 너무 길어요.');
  const words = (name, most) => {
    const value = pick(name, '');
    if (typeof value !== 'string' || value.length > most)
      throw new Error('장소와 메모를 확인해 주세요.');
    return value.trim();
  };
  const color = pick('color', '');
  if (color && !/^#[0-9a-f]{6}$/i.test(color)) throw new Error('일정 색을 확인해 주세요.');
  const alert = pick('alert', null);
  if (alert !== null && (!Number.isInteger(alert) || alert < -1 || alert > 40320))
    throw new Error('알림 시간을 확인해 주세요.');
  return {
    title,
    allDay,
    startDay,
    endDay,
    startAt,
    endAt,
    place: words('place', 1000),
    notes: words('notes', 8000),
    color: color.toLowerCase(),
    alert,
    repeat: cleanRepeat(pick('repeat', null), startDay),
  };
}

const eventMethods = {
  events() {
    return this.db
      .prepare('SELECT * FROM events ORDER BY startAt,id')
      .all()
      .map((row) => this.decodeEvent(row));
  },
  decodeEvent(row) {
    return row
      ? {
          ...row,
          allDay: !!row.allDay,
          repeat: row.repeat ? JSON.parse(row.repeat) : null,
          skips: JSON.parse(row.skips || '[]'),
        }
      : null;
  },
  event(id) {
    return this.decodeEvent(this.db.prepare('SELECT * FROM events WHERE id=?').get(id));
  },
  writeEvent(event) {
    const row = {
      ...event,
      allDay: +event.allDay,
      repeat: event.repeat ? JSON.stringify(event.repeat) : '',
      skips: JSON.stringify(event.repeat ? [...new Set(event.skips)].sort() : []),
      updatedAt: Date.now(),
    };
    const names = [
      'id',
      'title',
      'allDay',
      'startDay',
      'endDay',
      'startAt',
      'endAt',
      'repeat',
      'skips',
      'place',
      'notes',
      'color',
      'alert',
      'createdAt',
      'updatedAt',
    ];
    this.db
      .prepare(
        `INSERT INTO events(${names.join()}) VALUES(${names.map(() => '?').join()}) ON CONFLICT(id) DO UPDATE SET ${names
          .slice(1)
          .map((name) => `${name}=excluded.${name}`)
          .join()}`,
      )
      .run(...names.map((name) => row[name] ?? null));
    // The focus that went into it goes by its name.
    const subject = this.subjectOf({ key: `own:${event.id}` });
    if (subject) this.renewSubject(subject, this.subjectInput(event));
    return this.event(event.id);
  },
  addEvent(input) {
    return this.writeEvent({
      ...cleanEvent(input || {}),
      id: randomUUID(),
      skips: [],
      createdAt: Date.now(),
    });
  },
  /** One day of a repeating event as an event of its own: its times on that day. */
  eventOn(event, day) {
    const by = between(event.startDay, day);
    if (event.allDay)
      return {
        ...event,
        startDay: day,
        endDay: shift(event.endDay, by),
        startAt: moment(day),
        endAt: moment(shift(event.endDay, by + 1)),
      };
    const startAt = moment(day, minuteOf(event.startAt)),
      endAt = startAt + (event.endAt - event.startAt);
    return { ...event, startAt, endAt, startDay: day, endDay: dayOf(Math.max(startAt, endAt - 1)) };
  },
  /** An own event as its subject knows it (subjects.cjs). */
  subjectInput(event) {
    return {
      key: `own:${event.id}`,
      title: event.title,
      color: event.color,
      calendar: '',
    };
  },
  /**
   * Changes an event. For one that repeats, `day` is the day of it that was opened and `scope`
   * which days the change is for: that one, it and those after it, or all; left out, it is asked
   * for ({ ask: 'repeat' }). Resolves to { event, day }: the event that day belongs to now; where
   * that is another one than it was, `subject` says whose the focus on it became.
   */
  editEvent(id, input, { day, scope } = {}) {
    const old = this.event(id);
    if (!old) throw new Error('일정을 찾을 수 없어요.');
    if (!old.repeat) {
      const event = this.writeEvent({ ...old, ...cleanEvent(input, old), skips: [] });
      return { event, day: event.startDay };
    }
    if (!isDay(day) || !this.eventDays(old, day, day).length)
      throw new Error('일정을 찾을 수 없어요.');
    if (!['one', 'after', 'all'].includes(scope)) return { ask: 'repeat' };
    const seen = this.eventOn(old, day);
    if (scope === 'one') {
      const event = this.writeEvent({
        ...seen,
        ...cleanEvent({ ...input, repeat: null }, seen),
        id: randomUUID(),
        skips: [],
        createdAt: Date.now(),
      });
      this.writeEvent({ ...old, skips: [...old.skips, day] });
      const subject = this.splitSubject(`own:${id}`, this.subjectInput(event), {
        after: Math.min(seen.startAt, moment(day)),
        before: Math.max(seen.endAt, moment(shift(day, 1))),
      });
      return { event, day: event.startDay, subject };
    }
    const next = cleanEvent(
        { ...input, repeat: input.repeat === undefined ? null : input.repeat },
        seen,
      ),
      by = between(day, next.startDay);
    // Another rule is taken as it is; the same one goes along with the day it was moved to.
    const rule =
      input.repeat === undefined || sameRepeat(input.repeat, old.repeat)
        ? shiftRepeat(old.repeat, by)
        : next.repeat;
    if (scope === 'all' || day === old.startDay) {
      const first = shift(old.startDay, by),
        whole = this.eventOn({ ...next, startDay: next.startDay }, first);
      const event = this.writeEvent({
        ...old,
        ...next,
        ...{
          startDay: whole.startDay,
          endDay: whole.endDay,
          startAt: whole.startAt,
          endAt: whole.endAt,
        },
        repeat: cleanRepeat(rule, whole.startDay),
        skips: old.skips.map((skip) => shift(skip, by)),
      });
      return { event, day: event.repeat ? next.startDay : event.startDay };
    }
    const event = this.writeEvent({
      ...old,
      ...next,
      id: randomUUID(),
      createdAt: Date.now(),
      repeat: cleanRepeat(rule, next.startDay),
      skips: old.skips.filter((skip) => skip > day).map((skip) => shift(skip, by)),
    });
    this.endEvent(old, day);
    const subject = this.splitSubject(`own:${id}`, this.subjectInput(event), {
      after: moment(day),
    });
    return { event, day: next.startDay, subject };
  },
  /** Stops an event before `day`; one that would have no days left goes. */
  endEvent(event, day) {
    const until = shift(day, -1);
    if (!this.eventDays(event, event.startDay, until).length)
      this.db.prepare('DELETE FROM events WHERE id=?').run(event.id);
    else
      this.writeEvent({
        ...event,
        repeat: { ...event.repeat, until },
        skips: event.skips.filter((skip) => skip < day),
      });
  },
  /** The days an event is on, from one to another. */
  eventDays(event, from, to) {
    return daysOf(event.repeat, event.startDay, from, to).filter(
      (day) => !event.skips.includes(day),
    );
  },
  /** Takes an event away: one day of it, that one and those after, or all of it. */
  deleteEvent(id, { day, scope } = {}) {
    const event = this.event(id);
    if (!event) throw new Error('일정을 찾을 수 없어요.');
    if (event.repeat && !['one', 'after', 'all'].includes(scope)) return { ask: 'repeat' };
    if (!event.repeat || scope === 'all' || (scope === 'after' && day <= event.startDay)) {
      const bare = this.bareSubject(`own:${id}`);
      this.discard('event', event.title, { events: [id], tasks: bare ? [bare.id] : [] });
      return {};
    }
    if (!isDay(day)) throw new Error('일정을 찾을 수 없어요.');
    if (scope === 'after') this.endEvent(event, day);
    else {
      this.writeEvent({ ...event, skips: [...event.skips, day] });
      const [left] = this.eventDays(
        this.event(id),
        event.startDay,
        event.repeat.until || shift(day, 4000),
      );
      if (!left) this.db.prepare('DELETE FROM events WHERE id=?').run(id);
    }
    return {};
  },
  /** Every event with hours or days in a stretch of time, a repeating one once for each day. */
  eventsBetween(from, to) {
    const found = [];
    for (const event of this.events()) {
      const length = Math.ceil((event.endAt - event.startAt) / DAY);
      for (const day of this.eventDays(event, shift(dayOf(from), -length), dayOf(to))) {
        const one = this.eventOn(event, day);
        if (one.startAt < to && one.endAt > from) found.push(one);
      }
    }
    return found;
  },
};

module.exports = { eventMethods, cleanEvent, dayOf, moment, minuteOf, isDay };
