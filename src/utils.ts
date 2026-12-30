import type { Project, Task, Segment, Session, TimerState } from './types';
export function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function fromDay(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}
// "하루 시작 시각": records before this hour belong to the previous day. Due dates stay on the calendar.
let dayStartHour = 0;
export function setDayStartHour(hour: number) {
  dayStartHour = Number.isInteger(hour) && hour >= 0 && hour <= 12 ? hour : 0;
}
export function getDayStartHour() {
  return dayStartHour;
}
// The day a week begins on where one is drawn: 0 Sunday, 1 Monday.
let weekStart = 0;
export function setWeekStart(day: number) {
  weekStart = day === 1 ? 1 : 0;
}
export function getWeekStart() {
  return weekStart;
}
/** The day a recorded moment is counted toward. */
export function recordDay(timestamp: number) {
  return dayKey(new Date(timestamp - dayStartHour * 3600000));
}
export function dayRange(key: string) {
  const date = fromDay(key),
    end = new Date(date);
  end.setDate(end.getDate() + 1);
  return {
    start: date.getTime() + dayStartHour * 3600000,
    end: end.getTime() + dayStartHour * 3600000,
  };
}
/** Where a first plan of a day goes: the next half hour today, nine o'clock on any other. With the
    day nearly over it is the next five minutes, so that it still belongs to this one. */
export function firstStart(day: string, now: number) {
  const { start, end } = dayRange(day),
    next = (minutes: number) => Math.ceil((now + 60000) / (minutes * 60000)) * minutes * 60000;
  if (day !== recordDay(now)) return Math.max(start, fromDay(day).getTime() + 9 * 3600000);
  return next(30) < end ? next(30) : Math.min(next(5), end - 5 * 60000);
}
export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds)),
    h = Math.floor(s / 3600),
    m = Math.floor(s / 60) % 60;
  return (
    (h ? `${String(h).padStart(2, '0')}:` : '') +
    String(h ? m : Math.floor(s / 60)).padStart(2, '0') +
    ':' +
    String(s % 60).padStart(2, '0')
  );
}
export function duration(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}초`;
  const hours = Math.floor(s / 3600),
    minutes = Math.floor((s % 3600) / 60);
  if (!hours) return `${minutes}분`;
  return minutes ? `${hours}시간 ${minutes}분` : `${hours}시간`;
}
export function shortDuration(seconds: number) {
  const m = Math.floor(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}
export function elapsed(timer: TimerState | null, now: number) {
  if (!timer) return 0;
  const s =
    timer.elapsedSeconds +
    (timer.status === 'running' ? Math.max(0, now - timer.serverNow) / 1000 : 0);
  return timer.mode === 'pomo' ? Math.min(timer.targetSeconds, s) : s;
}
export function segments(timer: TimerState | null, now: number): Segment[] {
  if (!timer) return [];
  const result = [...timer.segments];
  if (timer.status === 'running' && timer.segmentStart !== null) {
    const remaining =
      timer.mode === 'pomo'
        ? timer.targetSeconds - timer.segments.reduce((s, x) => s + (x.end - x.start) / 1000, 0)
        : Infinity;
    result.push({
      start: timer.segmentStart,
      end: Math.min(now, timer.segmentStart + remaining * 1000),
    });
  }
  return result;
}
export function secondsInDay(session: Pick<Session, 'segments'>, key: string) {
  const { start, end } = dayRange(key);
  return session.segments.reduce(
    (sum, s) => sum + Math.max(0, Math.min(end, s.end) - Math.max(start, s.start)) / 1000,
    0,
  );
}
export function timeOf(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
export function dueLabel(date: string) {
  const days = Math.round(
    (fromDay(date).getTime() - fromDay(dayKey(new Date())).getTime()) / 86400000,
  );
  return days === 0 ? '오늘 마감' : days < 0 ? `${-days}일 지남` : `D-${days}`;
}
export function errors(error: unknown) {
  return String(error instanceof Error ? error.message : error).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  );
}

// A filled circle loses one whole radial slice per elapsed second.
export function countdownStep(seconds: number, total: number) {
  const remaining = Math.max(0, Math.min(total, Math.ceil(seconds)));
  return { remaining, fraction: total > 0 ? remaining / total : 0 };
}

// Legacy records without a completion timestamp can still be found by their due date.
export function completionDay(task: Task) {
  return task.completed ? (task.completedAt ? recordDay(task.completedAt) : task.dueDate) : '';
}
/** Whether the project list shows a task on a day: what is left always, what is done on its days. */
export function taskVisibleOnDay(task: Task, day: string, worked: boolean) {
  return worked || !task.completed || completionDay(task) === day;
}

/** Whole days from one day key to another. */
export function daysBetween(from: string, to: string) {
  const asUTC = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((asUTC(to) - asUTC(from)) / 86400000);
}
/** "1월 19일 화요일", with the year when it is another one. */
export function dayName(key: string, today = dayKey(new Date())) {
  const date = fromDay(key);
  return `${key.slice(0, 4) === today.slice(0, 4) || Math.abs(daysBetween(today, key)) < 120 ? '' : `${date.getFullYear()}년 `}${date.getMonth() + 1}월 ${date.getDate()}일 ${'일월화수목금토'[date.getDay()]}요일`;
}
/** Counts down to the goal's first day, counts the days while it runs, then counts up from its last. */
export function goalCountdown(date: string, today: string, end = '') {
  const days = daysBetween(today, date);
  if (days > 0) return `D-${days}`;
  if (days === 0) return 'D-day';
  if (end && end > date) {
    if (today <= end) return `${-days + 1}일째`;
    return `D+${daysBetween(end, today)}`;
  }
  return `D+${-days}`;
}
/** "12.15 ~ 12.21 · 7일" for a goal that runs over several days. */
export function goalPeriod(date: string, end = '') {
  return end && end > date
    ? `${shortDay(date)} ~ ${shortDay(end)} · ${daysBetween(date, end) + 1}일`
    : date;
}
/** Whether a task's first day is still ahead. Start days are calendar dates, like deadlines. */
export function notStarted(task: Pick<Task, 'startDate'>, today = dayKey(new Date())) {
  return !!task.startDate && task.startDate > today;
}
/** "12.05 · D-3", "12.02–12.05 · D-3", "12.05부터 · 3일 뒤 시작": when a task is to be done. */
export function periodText(task: Pick<Task, 'startDate' | 'dueDate'>, today = dayKey(new Date())) {
  const { startDate: start, dueDate: due } = task;
  if (!start) return due ? dueText(due) : '';
  const wait = daysBetween(today, start),
    waiting = wait > 0 ? (wait === 1 ? '내일 시작' : `${wait}일 뒤 시작`) : '';
  if (!due) return `${shortDay(start)}부터${waiting && ` · ${waiting}`}`;
  return `${shortDay(start)}–${shortDay(due)} · ${waiting || dueLabel(due)}`;
}

// Must-do tasks first, then the earliest deadline; ties keep the order they came in.
export function compareDue(a: Pick<Task, 'dueDate'>, b: Pick<Task, 'dueDate'>) {
  if (a.dueDate === b.dueDate) return 0;
  if (!a.dueDate) return 1;
  if (!b.dueDate) return -1;
  return a.dueDate < b.dueDate ? -1 : 1;
}
export function sortTasks<T extends Pick<Task, 'priority' | 'dueDate'>>(
  tasks: T[],
  order: 'recent' | 'priority' | 'due',
) {
  if (order === 'recent') return tasks;
  return [...tasks].sort(
    (a, b) => (order === 'priority' ? b.priority - a.priority : 0) || compareDue(a, b),
  );
}

/** "1시간 40분", "1시간", "51분": a length of time as it is read aloud. */
export function span(seconds: number) {
  const minutes = Math.floor(Math.max(0, seconds) / 60),
    hours = Math.floor(minutes / 60);
  if (!hours) return `${minutes}분`;
  return minutes % 60 ? `${hours}시간 ${minutes % 60}분` : `${hours}시간`;
}
/** "1:47": hours and minutes for narrow columns. */
export function hm(seconds: number) {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}
/** "12.05" from a day key. */
export function shortDay(key: string) {
  return key.slice(5).replace('-', '.');
}
/** "12.05 · D-4" */
export function dueText(date: string) {
  return `${shortDay(date)} · ${dueLabel(date)}`;
}
/** "45/120문제": how much of a countable task is done. '' when no total was set. */
export function amountText(task: Pick<Task, 'progressDone' | 'progressTotal' | 'progressUnit'>) {
  return task.progressTotal
    ? `${task.progressDone}/${task.progressTotal}${task.progressUnit || ''}`
    : '';
}
/** The first line of the step a session was spent on; the saved title stands in once the step is gone. */
export function stepLabel(task: Task | undefined, stepId = '', saved = '') {
  if (!stepId && !saved) return '';
  const title = task?.steps.find((step) => step.id === stepId)?.title || saved;
  return title.split('\n')[0].trim();
}

// Violet, blue, green, amber, rose, slate. electron/colours.cjs holds the same six for the store.
export const PROJECT_COLOURS = ['#8a74cb', '#4f83cc', '#2d9c75', '#d79127', '#ca6983', '#718295'];
/** Six more of the same weight, for whoever has more projects than that. */
export const MORE_COLOURS = ['#d7644d', '#239aa6', '#aa55a4', '#83923f', '#3e57a6', '#8c5c3a'];
/**
 * Every project is drawn in a colour. One saved without any takes its turn through the palette,
 * in the order the projects were made, so it keeps the same colour until one is chosen for it.
 */
export function withColours<T extends { projects: Project[] }>(source: T): T {
  if (source.projects.every((project) => project.color)) return source;
  const made = [...source.projects].sort(
    (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1),
  );
  return {
    ...source,
    projects: source.projects.map((project) =>
      project.color
        ? project
        : { ...project, color: PROJECT_COLOURS[made.indexOf(project) % PROJECT_COLOURS.length] },
    ),
  };
}

/** A colour code as typed, with or without its # and in three digits or six; '' while it isn't one. */
export function colourCode(text: string) {
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim())?.[1].toLowerCase();
  if (!digits) return '';
  return `#${digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits}`;
}
/** A colour as its hue in degrees, and its strength and light from 0 to 1. */
export type Hsv = { h: number; s: number; v: number };
export function toHsv(code: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(code.slice(at, at + 2), 16) / 255),
    v = Math.max(r, g, b),
    range = v - Math.min(r, g, b);
  const turn = !range
    ? 0
    : v === r
      ? (g - b) / range + 6
      : v === g
        ? (b - r) / range + 2
        : (r - g) / range + 4;
  return { h: (turn * 60) % 360, s: v ? range / v : 0, v };
}
export function fromHsv({ h, s, v }: Hsv) {
  return `#${[5, 3, 1]
    .map((from) => {
      const turn = (from + h / 60) % 6;
      return Math.round((v - v * s * Math.max(0, Math.min(turn, 4 - turn, 1))) * 255)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
}

/** What work that was put in no project is filed under, wherever a project is named. */
export function projectTitle(project?: Pick<Project, 'name' | 'isInbox'>) {
  return project ? (project.isInbox ? '미분류' : project.name) : '';
}
/** The project for such work as a form chooses it; 'inbox' has it made when it is first needed. */
export function inboxId(projects: Project[]) {
  return projects.find((project) => project.isInbox && !project.archived)?.id || 'inbox';
}

/**
 * Where a record goes that says only how long it was. It ends now when the day is today and that
 * stretch is free, otherwise as late as it fits between the day's other records. A day that runs
 * past midnight is filled up to midnight first. `longest` is the longest free stretch, for saying
 * what would fit when nothing does.
 */
export function recordSlot(busy: Segment[], day: string, length: number, now: number) {
  const { start, end } = dayRange(day),
    midnight = fromDay(day);
  midnight.setDate(midnight.getDate() + 1);
  const until = Math.min(end, now),
    taken = [...busy].sort((a, b) => a.start - b.start);
  let longest = 0;
  const fit = (limit: number): Segment | null => {
    let from = start,
      slot: Segment | null = null;
    const gap = (to: number) => {
      if (to <= from) return;
      longest = Math.max(longest, to - from);
      if (to - from < length) return;
      // On the minute, unless those few seconds are what the stretch needs.
      const last = Math.floor(to / 60000) * 60000,
        stop = last - length >= from ? last : to;
      slot = { start: stop - length, end: stop };
    };
    for (const part of taken) {
      gap(Math.min(part.start, limit));
      from = Math.max(from, part.end);
    }
    gap(limit);
    return slot;
  };
  const slot =
    (until === end && midnight.getTime() < end ? fit(midnight.getTime()) : null) || fit(until);
  return { slot, longest };
}
/** The right one of two particles after a word: whether its last syllable ends in a consonant. */
export function after(word: string, closed: string, open: string) {
  const last = word.replace(/[^가-힣0-9a-z]+$/i, '').at(-1) || '',
    code = last.charCodeAt(0) - 0xac00;
  const final =
    code >= 0 && code < 11172
      ? code % 28
      : // Numbers and letters as they are read out: 영일이삼사오육칠팔구, 엘 엠 엔.
        /[0136780lmnr]/i.test(last)
        ? /[178lr]/i.test(last)
          ? 8
          : 1
        : 0;
  // A word that ends in ㄹ takes 로 like one that is open.
  return `${word}${final && !(closed === '으로' && final === 8) ? closed : open}`;
}
