import type { CalendarEvent, Plan, Snapshot, Task } from './types';
import { isMac } from './platform';
import {
  dayKey,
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
  done?: boolean;
  /** The first and last day of what lies across days, as a band does in the calendar. */
  days?: [first: string, last: string];
};

const ORDER = { goal: 0, event: 1, due: 2, start: 3, plan: 4 };
const nextDay = (key: string, by = 1) => {
  const date = fromDay(key);
  date.setDate(date.getDate() + by);
  return dayKey(date);
};
export { nextDay };

/** The connected calendars' events. A Google event made from one of the app's plans is that plan. */
export function calendarEvents(data: Snapshot): CalendarEvent[] {
  const { settings, apple, google, plans } = data;
  return [
    ...(isMac && settings.appleEnabled ? apple.events : []),
    ...(settings.googleEnabled && google.connected
      ? google.events.filter(
          (event) => !event.planId || !plans.some((plan) => plan.id === event.planId),
        )
      : []),
  ];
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
    events = calendarEvents(data).filter(
      (event) => !words || event.title.toLowerCase().includes(words),
    ),
    seen = new Map<string, DayItem[]>();
  const goal: DayItem | null =
    settings.goalName && settings.goalDate
      ? {
          id: 'goal',
          kind: 'goal',
          label: settings.goalName,
          days: [settings.goalDate, settings.goalEndDate || settings.goalDate],
        }
      : null;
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
    if (goal && key >= goal.days![0] && key <= goal.days![1]) items.push(goal);
    // An all-day event goes by the calendar's date; one with hours by the day as it is counted here.
    const from = fromDay(key).getTime(),
      to = fromDay(nextDay(key)).getTime();
    for (const event of events)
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
          done: task.completed,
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
      if (id === 'goal') return goal || undefined;
      if (kind === 'plan') {
        const plan = data.plans.find((one) => one.id === rest);
        return plan && read(recordDay(plan.startAt)).find((item) => item.id === id);
      }
      if (kind === 'due' || kind === 'start') {
        const task = byId.get(rest),
          day = task && (kind === 'due' ? task.dueDate : task.startDate);
        return task && day
          ? { id, kind, label: task.title, task, done: task.completed }
          : undefined;
      }
      const event = calendarEvents(data).find((one) => one.id === id);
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
      const task = data.tasks.find((one) => one.id === id);
      return {
        id,
        seconds,
        title: task?.title || '보관한 업무',
        color: data.projects.find((one) => one.id === task?.projectId)?.color || '',
      };
    });
}

/** "오늘", "내일", "21일 뒤", "3일 전": how far off a day is. */
export function away(key: string, today: string) {
  const days = daysBetween(today, key);
  if (!days) return '오늘';
  if (days === 1) return '내일';
  if (days === -1) return '어제';
  return days > 0 ? `${days}일 뒤` : `${-days}일 전`;
}
/** "1월 19일 화요일", with the year when it is another one. */
export function dayName(key: string, today = dayKey(new Date())) {
  const date = fromDay(key);
  return `${key.slice(0, 4) === today.slice(0, 4) || Math.abs(daysBetween(today, key)) < 120 ? '' : `${date.getFullYear()}년 `}${date.getMonth() + 1}월 ${date.getDate()}일 ${'일월화수목금토'[date.getDay()]}요일`;
}
const shortName = (key: string) => {
  const date = fromDay(key);
  return `${date.getMonth() + 1}월 ${date.getDate()}일`;
};

/** When something is, as the day it is shown on would say it. */
export function whenOf(item: DayItem, key: string) {
  if (item.kind === 'due') return '마감';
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
export function whereOf(item: DayItem, data: Snapshot) {
  if (item.event) return item.event.calendar;
  if (item.kind === 'goal') return '목표';
  return projectTitle(data.projects.find((one) => one.id === item.task?.projectId));
}
export function colourOf(item: DayItem, data: Snapshot) {
  return data.projects.find((one) => one.id === item.task?.projectId)?.color || '';
}
/** "지금", "47분 뒤": for what is on today and still ahead, or going on. */
export function soon(item: DayItem, now: number) {
  if (item.at === undefined || item.to! <= now || item.done) return '';
  if (item.at <= now) return '지금';
  const seconds = (item.at - now) / 1000;
  return seconds < 12 * 3600 ? `${span(Math.max(60, seconds))} 뒤` : '';
}
