import type { CalendarEvent, Done, Goal, Plan, Session, Snapshot, Task } from './types';
import { EARLY } from '../electron/at-hand.mjs';
import { daysOf } from '../electron/repeat.mjs';
import { calendarWords, ownBetween, ownById } from './own-events';
import { isMac } from './platform';
import { coloured, isLoose, isSubject, keyOf, projectIn, taskIn } from './subjects';
import {
  dayKey,
  dayName,
  dayRange,
  daysBetween,
  fromDay,
  projectTitle,
  recordDay,
  secondsInDay,
  segments,
  span,
  timeOf,
} from './utils';

/**
 * What a day holds, whoever asks: the calendar's squares, the card that comes up over one, the
 * strip a time is moved on.
 */
export type DayItem = {
  id: string;
  kind: 'goal' | 'event' | 'due' | 'start' | 'plan';
  label: string;
  /** From when to when, for what has hours. */
  at?: number;
  to?: number;
  task?: Task;
  plan?: Plan;
  event?: CalendarEvent;
  goal?: Goal;
  done?: boolean;
  /** A time a repeating task was done: it is over, and only looked at. */
  past?: Done;
  /** A time a repeating task will be due again, once it has been done until then. */
  ahead?: boolean;
  /** The first and last day of what lies across days, as a band does in the calendar. */
  days?: [first: string, last: string];
};

const ORDER = { goal: 0, event: 1, due: 2, start: 3, plan: 4 };
const nextDay = (key: string, by = 1) => {
  const date = fromDay(key);
  date.setDate(date.getDate() + by);
  return dayKey(date);
};
export { dayName, nextDay };

/**
 * What is in the calendars between two moments: the app's own events, repeating ones day by day,
 * and the connected calendars'. A Google event made from one of the app's plans is that plan.
 */
export function calendarEvents(data: Snapshot, from: number, to: number): CalendarEvent[] {
  return [
    ...ownBetween(data.events, from, to).map((event) => coloured(data, event)),
    ...connectedEvents(data).filter((event) => event.start < to && event.end > from),
  ];
}
/**
 * The events near enough to be at hand (at-hand.mjs), by the clock and not by the day: a class at
 * midnight is at hand ten minutes before it. Read again with the records and once a minute, since
 * the window is redrawn four times a second.
 */
let near: { data: Snapshot; at: number; events: CalendarEvent[] } | null = null;
export function eventsNear(data: Snapshot, now: number): CalendarEvent[] {
  const at = Math.floor(now / 60000) * 60000;
  if (near?.data !== data || near.at !== at)
    near = { data, at, events: calendarEvents(data, at, at + EARLY + 60000) };
  return near.events;
}
/** Whether a plan's time has been ticked off: by itself where it repeats, else with its task. */
export function planDone(data: Pick<Snapshot, 'dones'>, plan: Plan, task: Task) {
  return data.dones.some((done) => done.planId === plan.id) || (!plan.seriesId && task.completed);
}
function connectedEvents(data: Snapshot): CalendarEvent[] {
  const { settings, apple, google, plans } = data,
    // With several accounts each one's own calendar says whose it is.
    named = new Map(
      google.calendars.map(({ id, title, own }) => [
        id,
        own ? calendarWords(title, google) : title,
      ]),
    );
  return [
    ...(isMac && settings.appleEnabled ? apple.events : []),
    ...(settings.googleEnabled && google.connected
      ? google.events.filter(
          (event) => !event.planId || !plans.some((plan) => plan.id === event.planId),
        )
      : []),
  ].map((event) =>
    coloured(data, { ...event, calendar: named.get(event.calendarId || '') || event.calendar }),
  );
}

/**
 * Looks days up in one snapshot. Archived work and archived projects stay out, and so does what a
 * search leaves out.
 */
export function dayBook(
  data: Snapshot,
  {
    search = '',
    matches = () => true,
  }: { search?: string; matches?: (task: Task) => boolean } = {},
) {
  const { settings } = data,
    words = search.trim().toLowerCase(),
    live = new Set(data.projects.filter((project) => !project.archived).map((one) => one.id)),
    tasks = data.tasks.filter(
      (task) => !task.archived && live.has(task.projectId) && matches(task),
    ),
    byId = new Map(tasks.map((task) => [task.id, task])),
    said = (event: CalendarEvent) =>
      !words ||
      `${event.title} ${event.place || ''} ${event.calendar}`.toLowerCase().includes(words),
    connected = connectedEvents(data).filter(said),
    seen = new Map<string, DayItem[]>();
  const goals = data.goals
    .filter((goal) => !words || goal.name.toLowerCase().includes(words))
    .map((goal): DayItem => ({
      id: `goal:${goal.id}`,
      kind: 'goal',
      label: goal.name,
      goal,
      days: [goal.date, goal.endDate || goal.date],
    }));
  const ofEvent = (event: CalendarEvent): DayItem => ({
    id: event.id,
    kind: 'event',
    label: event.title,
    event,
    ...(event.allDay
      ? { days: [dayKey(new Date(event.start)), dayKey(new Date(event.end - 1))] }
      : { at: event.start, to: event.end }),
  });
  function read(key: string) {
    const items: DayItem[] = [],
      counted = dayRange(key);
    for (const goal of goals) if (key >= goal.days![0] && key <= goal.days![1]) items.push(goal);
    // An all-day event goes by the calendar's date; one with hours by the day as it is counted here.
    const from = fromDay(key).getTime(),
      to = fromDay(nextDay(key)).getTime();
    const own = ownBetween(
      data.events,
      Math.min(from, counted.start),
      Math.max(to, counted.end),
    ).map((event) => coloured(data, event));
    for (const event of [...own.filter(said), ...connected])
      if (
        event.allDay
          ? event.start < to && event.end > from
          : event.start < counted.end && event.end > counted.start
      )
        items.push(ofEvent(event));
    for (const task of tasks) {
      const kind = task.dueDate === key ? 'due' : task.startDate === key ? 'start' : null;
      if (kind)
        items.push({
          id: `${kind}:${task.id}`,
          kind,
          label: task.title,
          task,
          done: task.completed,
        });
    }
    // What comes round again is on its other days too: the ones it was done for, and those ahead.
    for (const task of tasks)
      if (
        task.repeat &&
        !task.completed &&
        task.dueDate &&
        key > task.dueDate &&
        daysOf(task.repeat, task.dueDate, key, key).length
      )
        items.push({
          id: `due:${task.id}@${key}`,
          kind: 'due',
          label: task.title,
          task,
          ahead: true,
        });
    for (const done of data.dones) {
      const task = done.due === key && byId.get(done.taskId);
      if (task && task.dueDate !== key)
        items.push({
          id: `done:${done.id}`,
          kind: 'due',
          label: task.title,
          task,
          done: true,
          past: done,
        });
    }
    for (const plan of data.plans) {
      const task = recordDay(plan.startAt) === key && byId.get(plan.taskId);
      if (task)
        items.push({
          id: `plan:${plan.id}`,
          kind: 'plan',
          label: task.title,
          at: plan.startAt,
          to: plan.endAt,
          task,
          plan,
          done: planDone(data, plan, task),
        });
    }
    // Whole days first, the longest on top; then by the clock.
    const reach = ({ days }: DayItem) => (days ? daysBetween(...days) + 1 : 0);
    return items.sort(
      (a, b) =>
        +(a.at !== undefined) - +(b.at !== undefined) ||
        (a.at ?? 0) - (b.at ?? 0) ||
        +!a.days - +!b.days ||
        reach(b) - reach(a) ||
        ORDER[a.kind] - ORDER[b.kind],
    );
  }
  return {
    tasks,
    of(key: string) {
      let items = seen.get(key);
      if (!items) seen.set(key, (items = read(key)));
      return items;
    },
    /** One thing by its name, whatever day it has gone to. */
    find(id: string): DayItem | undefined {
      const [kind, rest] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
      if (kind === 'goal') return goals.find((goal) => goal.id === id);
      if (kind === 'own') {
        const event = ownById(data.events, id);
        return event && ofEvent(coloured(data, event));
      }
      if (kind === 'plan') {
        const plan = data.plans.find((one) => one.id === rest);
        return plan && read(recordDay(plan.startAt)).find((item) => item.id === id);
      }
      if (kind === 'due' || kind === 'start') {
        const task = byId.get(rest.split('@')[0]),
          day = task && (kind === 'due' ? task.dueDate : task.startDate);
        return task && day
          ? { id, kind, label: task.title, task, done: task.completed }
          : undefined;
      }
      const event = connectedEvents(data).find((one) => one.id === id);
      return event && ofEvent(event);
    },
  };
}
export type DayBook = ReturnType<typeof dayBook>;

/** What a day's time went to, the most first. The session being timed counts as far as it is. */
export function dayFocus(data: Snapshot, key: string, now: number) {
  const sums = new Map<string, number>();
  for (const session of [
    ...data.sessions,
    { taskId: data.timer?.taskId || '', segments: segments(data.timer, now) },
  ]) {
    const seconds = secondsInDay(session, key);
    if (seconds) sums.set(session.taskId || '', (sums.get(session.taskId || '') || 0) + seconds);
  }
  return [...sums]
    .sort((a, b) => b[1] - a[1])
    .map(([id, seconds]) => {
      const task = taskIn(data, id);
      return {
        id,
        seconds,
        title: task?.title || '보관한 업무',
        color: projectIn(data, task)?.color || '',
        unnamed: isLoose(task),
      };
    });
}

/**
 * When the focus on a plan or an event really was, where that is not when it was to be: "13:54 –
 * 16:20", or "13:54부터" while it is still being timed. A plan is one's own intention, and a few
 * minutes either way are still the plan; an event is somebody's schedule, and what was done is
 * said to the minute, because the record goes by what happened and not by the calendar.
 */
export function realTimes(
  item: { kind: string; start: number; end: number; parts: { start: number; end: number }[] },
  { timed = false, over = 0 }: { timed?: boolean; over?: number } = {},
) {
  if (item.kind === 'loose' || !item.parts.length) return '';
  const began = item.parts[0].start,
    ended = item.parts.at(-1)!.end,
    near =
      item.kind === 'event'
        ? (a: number, b: number) => timeOf(a) === timeOf(b)
        : (a: number, b: number) => Math.abs(a - b) < 5 * 60000;
  if (timed) return near(began, item.start) ? '' : `${timeOf(began)}부터`;
  return near(began, item.start) && (over > 0 || near(ended, item.end))
    ? ''
    : `${timeOf(began)} – ${timeOf(ended)}`;
}

/** "오늘", "내일", "21일 뒤", "3일 전": how far off a day is. */
export function away(key: string, today: string) {
  const days = daysBetween(today, key);
  if (!days) return '오늘';
  if (days === 1) return '내일';
  if (days === -1) return '어제';
  return days > 0 ? `${days}일 뒤` : `${-days}일 전`;
}
const shortName = (key: string) => {
  const date = fromDay(key);
  return `${date.getMonth() + 1}월 ${date.getDate()}일`;
};

/** When something is, as the day it is shown on would say it. */
export function whenOf(item: DayItem, key: string) {
  if (item.kind === 'due') return item.task?.dueTime ? `${item.task.dueTime} 마감` : '마감';
  if (item.kind === 'start') return '시작하는 날';
  if (item.days) {
    const [first, last] = item.days,
      many = daysBetween(first, last) + 1;
    return many > 1 ? `${shortName(first)} – ${shortName(last)} · ${many}일` : '하루 종일';
  }
  const { start, end } = dayRange(key),
    at = item.at!,
    to = item.to!;
  return `${at < start ? '전날 ' : ''}${timeOf(at)} – ${to > end ? '다음 날 ' : ''}${timeOf(to)}`;
}
/** Whose it is: the project's name, or the calendar's. */
export function whereOf(item: Pick<DayItem, 'event' | 'task'> & { kind: string }, data: Snapshot) {
  // With no other calendar connected there is none to tell the app's own from.
  if (item.event)
    return item.event.id.startsWith('own:') && !data.google.connected && !isMac
      ? ''
      : item.event.calendar;
  if (item.kind === 'goal') return '목표';
  return projectTitle(data.projects.find((one) => one.id === item.task?.projectId));
}
export function colourOf(item: DayItem, data: Snapshot) {
  if (item.event) return item.event.color || '';
  return data.projects.find((one) => one.id === item.task?.projectId)?.color || '';
}
/** "지금", "47분 뒤": for what is on today and still ahead, or going on. */
export function soon(item: DayItem, now: number) {
  if (item.at === undefined || item.to! <= now || item.done) return '';
  if (item.at <= now) return '지금';
  const seconds = (item.at - now) / 1000;
  return seconds < 12 * 3600 ? `${span(Math.max(60, seconds))} 뒤` : '';
}
/** The first hour of a day that is free, from nine o'clock or from now. */
export function freeHour(items: DayItem[], day: string, now: number, today: string) {
  const HALF = 1800000,
    { end } = dayRange(day);
  let at = Math.max(
    fromDay(day).getTime() + 9 * 2 * HALF,
    day === today ? Math.ceil((now + 60000) / HALF) * HALF : 0,
  );
  const busy = items.filter((item) => item.at !== undefined);
  while (at + 2 * HALF < end && busy.some((one) => one.at! < at + 2 * HALF && one.to! > at))
    at += HALF;
  return at;
}
