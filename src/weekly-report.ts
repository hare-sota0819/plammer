// The weekly report: what a week came to, project by project, as plain text to send on. A pure
// function of the records, worked out by rule: the same records always give the same words. It
// imports by full file name because the tests load this file directly with Node.
import { daysOf, repeatText } from '../electron/repeat.mjs';
import { formatDuration, secondsBetween, shiftDay, studyDay, studyDayStart } from './statistics.ts';
import { LOOSE_KEY } from './subjects.ts';
import type { Done, Plan, PlanSeries, Project, Session, Subject, Task } from './types';

export type Week = 'this' | 'last';
export type ReportSource = {
  /** In the order the project list has them. */
  projects: Project[];
  tasks: Task[];
  subjects: Subject[];
  sessions: Session[];
  plans: Plan[];
  series: PlanSeries[];
  dones: Done[];
  settings: { weekStart: 0 | 1; dayStartHour: number };
};
export type ReportLine = {
  title: string;
  /** What stands in brackets behind it: how often, how far, by when. */
  notes: string[];
  /** Focused on it that week. */
  seconds: number;
};
export type ReportProject = {
  name: string;
  seconds: number;
  done: ReportLine[];
  doing: ReportLine[];
  next: ReportLine[];
};
export type WeeklyReport = {
  from: string;
  to: string;
  seconds: number;
  /** Focus that was given no name (subjects.ts): it has nothing to be told by, so it is left out. */
  unnamed: number;
  projects: ReportProject[];
};

const EVENTS = '일정',
  INBOX = '미분류';
/** What was looked at for less than this was not worked on. */
const WORKED = 60;
const WEEKDAYS = '일월화수목금토';
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
/** "1.5" from a day key. */
const short = (day: string) => `${Number(day.slice(5, 7))}.${Number(day.slice(8))}`;
/** A name may hold anything that was pasted into it; here it is one line. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The first and last day of the week a day is in, or of the one before. */
export function weekOf(today: string, weekStart: 0 | 1, week: Week = 'this') {
  const first = shiftDay(today, -((weekdayOf(today) - weekStart + 7) % 7)),
    from = week === 'last' ? shiftDay(first, -7) : first;
  return { from, to: shiftDay(from, 6) };
}

export function weeklyReport(
  data: ReportSource,
  { week, today }: { week: Week; today: string },
): WeeklyReport {
  const { weekStart, dayStartHour: hour } = data.settings,
    { from, to } = weekOf(today, weekStart, week),
    start = studyDayStart(from, hour),
    end = studyDayStart(shiftDay(to, 1), hour),
    ahead = { from: shiftDay(to, 1), to: shiftDay(to, 7) };
  const within = (day: string) => day >= from && day <= to,
    comes = (day: string) => day >= ahead.from && day <= ahead.to;
  const spent = new Map<string, number>(),
    // When something was last worked on that week: events are told in that order.
    last = new Map<string, number>();
  for (const session of data.sessions) {
    const seconds = secondsBetween([session], start, end);
    if (seconds <= 0) continue;
    spent.set(session.taskId, (spent.get(session.taskId) || 0) + seconds);
    last.set(session.taskId, Math.max(last.get(session.taskId) || 0, session.endedAt));
  }
  const projects = new Map(data.projects.map((project) => [project.id, project])),
    groups = new Map<string, ReportProject>();
  const group = (key: string, name: string) => {
    if (!groups.has(key)) groups.set(key, { name, seconds: 0, done: [], doing: [], next: [] });
    return groups.get(key)!;
  };
  // Made in the order they are told in: the list's projects, the events that are in none, the rest.
  for (const project of data.projects)
    if (!project.isInbox) group(project.id, oneLine(project.name));
  group(EVENTS, EVENTS);
  group(INBOX, INBOX);
  const homeOf = (task: Task) => {
    const project = projects.get(task.projectId);
    return groups.get(
      project && !project.isInbox ? project.id : !project && 'event' in task ? EVENTS : INBOX,
    )!;
  };

  const doneOn = (task: Task) =>
    !task.completed ? '' : task.completedAt ? studyDay(task.completedAt, hour) : task.dueDate;
  const dones = new Map<string, Done[]>();
  for (const done of data.dones) dones.set(done.taskId, [...(dones.get(done.taskId) || []), done]);
  /** When it comes next week, in a few words; '' when it does not. */
  const comesText = (task: Task, times: Done[], plans: Plan[]) => {
    const days = task.dueDate
      ? daysOf(task.repeat, task.dueDate, ahead.from, ahead.to)
      : ([] as string[]);
    // Last week's report, written after the first of those times was done already.
    for (const { due, at } of times)
      if (comes(due) && studyDay(at, hour) > to && !days.includes(due)) days.push(due);
    days.sort();
    if (days.length > 1 && task.repeat)
      return { on: days[0], text: repeatText(task.repeat, task.dueDate, { until: false }) };
    if (days.length) return { on: days[0], text: `${short(days[0])} 마감` };
    // Due by the end of the week and still open then: it goes on into the next one. Late only
    // once its day is over, which in a week that is not yet over it may not be.
    if (task.dueDate && task.dueDate <= to)
      return {
        on: task.dueDate,
        text: `${short(task.dueDate)} 마감${task.dueDate < (week === 'this' && today <= to ? today : ahead.from) ? ', 지연' : ''}`,
      };
    if (comes(task.startDate)) return { on: task.startDate, text: `${short(task.startDate)} 시작` };
    const set = [
      ...(comes(task.queueDay) ? [task.queueDay] : []),
      ...plans.map((plan) => studyDay(plan.startAt, hour)).filter(comes),
    ].sort();
    if (!set.length) return null;
    const rule = data.series.find(
      (one) => one.taskId === task.id && plans.some((plan) => plan.seriesId === one.id),
    );
    return {
      on: set[0],
      text:
        rule && new Set(set).size > 1
          ? repeatText(rule.repeat, rule.startDay, { until: false })
          : `${short(set[0])} 예정`,
    };
  };
  const progress = (task: Task) => [
    ...(task.steps.length
      ? [`${task.steps.filter((step) => step.done).length}/${task.steps.length} 단계`]
      : []),
    ...(task.progressTotal
      ? [`${task.progressDone}/${task.progressTotal}${task.progressUnit || ''}`]
      : []),
  ];

  type Placed = { at: number | string; line: ReportLine; home: ReportProject; order: number };
  const done: Placed[] = [],
    doing: Placed[] = [],
    next: Placed[] = [];
  for (const task of data.tasks) {
    const home = homeOf(task),
      order = task.position,
      title = oneLine(task.title),
      seconds = spent.get(task.id) || 0,
      times = dones.get(task.id) || [],
      finished = doneOn(task);
    home.seconds += seconds;
    // Every time a repeating one was done, its very last one with them.
    const ends = [
      ...times.filter((one) => within(studyDay(one.at, hour))).map((one) => one.at),
      ...(finished && within(finished) ? [task.completedAt || studyDayStart(finished, hour)] : []),
    ];
    if (ends.length)
      done.push({
        at: Math.max(...ends),
        line: { title, notes: ends.length > 1 ? [`${ends.length}회`] : [], seconds },
        home,
        order,
      });
    // The week is told as it stood at its end: what was finished since was still open then.
    const since = !!finished && finished > to;
    if (task.completed ? !since : task.archived || projects.get(task.projectId)?.archived) continue;
    const coming = comesText(
      task,
      times,
      data.plans.filter((plan) => plan.taskId === task.id),
    );
    if (!ends.length && seconds >= WORKED)
      doing.push({
        at: -seconds,
        line: {
          title,
          notes: [
            // How far it is now says nothing about a week it was not finished in.
            ...(since ? [] : progress(task)),
            ...(coming?.text.includes('마감') ? [coming.text] : []),
          ],
          seconds,
        },
        home,
        order,
      });
    else if (coming)
      next.push({ at: coming.on, line: { title, notes: [coming.text], seconds: 0 }, home, order });
  }
  // Events that go by one name in one project are one thing, as in the statistics.
  const events = new Map<string, Placed>();
  let unnamed = 0;
  data.subjects.forEach((subject, order) => {
    if (subject.event.key === LOOSE_KEY) return void (unnamed = spent.get(subject.id) || 0);
    const home = homeOf(subject),
      title = oneLine(subject.title),
      seconds = spent.get(subject.id) || 0,
      key = `${home === groups.get(EVENTS) ? '' : subject.projectId}\n${title}`,
      at = last.get(subject.id) || 0,
      there = events.get(key);
    if (seconds <= 0) return;
    home.seconds += seconds;
    if (there) {
      there.line.seconds += seconds;
      there.at = Math.max(there.at as number, at);
    } else events.set(key, { at, line: { title, notes: [], seconds }, home, order });
  });
  const put = (list: Placed[], section: 'done' | 'doing' | 'next') =>
    list
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.order - b.order))
      .forEach(({ home, line }) => home[section].push(line));
  put(done, 'done');
  put(
    [...events.values()].filter(({ line }) => line.seconds >= WORKED),
    'done',
  );
  put(doing, 'doing');
  put(next, 'next');
  return {
    from,
    to,
    seconds: secondsBetween(data.sessions, start, end),
    unnamed,
    projects: [...groups.values()].filter(
      (one) => one.done.length || one.doing.length || one.next.length,
    ),
  };
}

/**
 * The report in plain lines. No marks but "- " and [ ], which a messenger, a mail and a page of
 * notes all leave as they are.
 */
export function reportText(report: WeeklyReport, { showTime = false } = {}) {
  const day = (key: string) => `${short(key)}(${WEEKDAYS[weekdayOf(key)]})`,
    time = (seconds: number, before: string) =>
      showTime && seconds >= WORKED ? `${before}${formatDuration(seconds)}` : '';
  const lines = (title: string, list: ReportLine[]) =>
    list.length
      ? [
          title,
          ...list.map(
            ({ title: name, notes, seconds }) =>
              `- ${name}${notes.length ? ` (${notes.join(', ')})` : ''}${time(seconds, ' · ')}`,
          ),
        ]
      : [];
  return [
    `주간보고 ${day(report.from)} ~ ${day(report.to)}${time(report.seconds, ' · ')}`,
    ...report.projects.map((project) =>
      [
        `[${project.name}]${time(project.seconds, ' ')}`,
        ...lines('한 일', project.done),
        ...lines('진행 중', project.doing),
        ...lines('다음 주 할 일', project.next),
      ].join('\n'),
    ),
  ].join('\n\n');
}
