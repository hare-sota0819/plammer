import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { CalendarEvent, Plan, Task } from './types';
import type { Ctx } from './ctx';
import { usePhone, useSwipe } from './phone';
import { isMac } from './platform';
import ViewHead from './ViewHead';
import Layers from './Layers';
import { goalProgress } from './statistics';
import {
  completionDay,
  dayKey,
  dayRange,
  fromDay,
  hm,
  recordDay,
  secondsInDay,
  segments,
  span,
  timeOf,
} from './utils';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
// Lines a day shows before the rest fold into "+N".
const LINES = 3;

// The height a day's water is drawn at; it stretches to the cell's own.
const WELL = 100,
  // How far up the fullest day of the month comes, and the least a day with a record shows.
  BRIM = 0.8,
  FLOOR = 0.07,
  // A month whose fullest day is short is not drawn as if it were full.
  FULL = 2 * 3600;

// Things that belong to no project (calendar events, the goal) are marked in grey.
const pc = (color = '#8a8a88') => ({ '--pc': color }) as CSSProperties;

type Item = {
  id: string;
  kind: 'goal' | 'event' | 'due' | 'start' | 'plan';
  label: string;
  /** Clock time for plans and timed events. */
  at?: number;
  task?: Task;
  plan?: Plan;
  done?: boolean;
};

const monthOf = (key: string) => key.slice(0, 7);
const shiftMonth = (month: string, by: number) => {
  const [year, value] = month.split('-').map(Number),
    date = new Date(year, value - 1 + by, 1);
  return dayKey(date).slice(0, 7);
};
const shiftDay = (key: string, by: number) => {
  const date = fromDay(key);
  date.setDate(date.getDate() + by);
  return dayKey(date);
};

/**
 * The month at a glance, for planning: each day's deadlines, time plans, calendar events and
 * the goal. The time recorded that day stands in its cell as water, from the floor up.
 */
export default function CalendarView({
  ctx,
  tools,
  openDay,
  search = '',
  matches = () => true,
}: {
  ctx: Ctx;
  tools: ReactNode;
  openDay: (day: string) => void;
  /** What is typed into the search box, and whether a task answers to it. */
  search?: string;
  matches?: (task: Task) => boolean;
}) {
  const { data, day, today, now } = ctx;
  const [month, setMonth] = useState(monthOf(day));
  // A finger turns the month as it turns the day.
  const phone = usePhone(),
    grid = useRef<HTMLDivElement>(null);
  useSwipe(grid, (step) => setMonth((shown) => shiftMonth(shown, step)), phone);
  const first = fromDay(`${month}-01`),
    start = shiftDay(`${month}-01`, -first.getDay());
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0),
    weeks = Math.ceil((first.getDay() + last.getDate()) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, index) => shiftDay(start, index));
  const settings = data.settings;

  // What sits on each day. Archived work and archived projects stay off the calendar.
  const live = new Set(data.projects.filter((project) => !project.archived).map((p) => p.id));
  const tasks = data.tasks.filter(
    (task) => !task.archived && live.has(task.projectId) && matches(task),
  );
  const googleOn = !!settings.googleEnabled && data.google.connected;
  const events: CalendarEvent[] = [
    ...(isMac && settings.appleEnabled ? data.apple.events : []),
    // A Google event made from one of the app's plans is that plan, shown once.
    ...(googleOn
      ? data.google.events.filter(
          (event) => !event.planId || !data.plans.some((plan) => plan.id === event.planId),
        )
      : []),
  ].filter((event) => !search || event.title.toLowerCase().includes(search.trim().toLowerCase()));
  const goalEnd = settings.goalEndDate || settings.goalDate || '';
  const itemsOf = (key: string): Item[] => {
    const items: Item[] = [];
    if (settings.goalName && settings.goalDate && key >= settings.goalDate && key <= goalEnd)
      items.push({ id: 'goal', kind: 'goal', label: settings.goalName });
    // An all-day event goes by the calendar's date; one with hours by the day as it is counted here.
    const from = fromDay(key).getTime(),
      to = fromDay(shiftDay(key, 1)).getTime(),
      counted = dayRange(key);
    for (const event of events)
      if (
        event.allDay
          ? event.start < to && event.end > from
          : event.start < counted.end && event.end > counted.start
      )
        items.push({
          id: event.id,
          kind: 'event',
          label: event.title,
          at: event.allDay ? undefined : event.start,
        });
    for (const task of tasks) {
      if (task.dueDate === key)
        items.push({
          id: `due:${task.id}`,
          kind: 'due',
          label: task.title,
          task,
          done: task.completed,
        });
      else if (task.startDate === key && task.dueDate !== key)
        items.push({
          id: `start:${task.id}`,
          kind: 'start',
          label: task.title,
          task,
          done: task.completed,
        });
    }
    for (const plan of data.plans)
      if (recordDay(plan.startAt) === key) {
        const task = tasks.find((item) => item.id === plan.taskId);
        if (task)
          items.push({
            id: `plan:${plan.id}`,
            kind: 'plan',
            label: task.title,
            at: plan.startAt,
            task,
            plan,
          });
      }
    const order = { goal: 0, event: 1, due: 2, start: 3, plan: 4 };
    // All-day things first, then by the clock.
    return items.sort(
      (a, b) =>
        (a.at === undefined ? 0 : 1) - (b.at === undefined ? 0 : 1) ||
        (a.at ?? 0) - (b.at ?? 0) ||
        order[a.kind] - order[b.kind],
    );
  };

  // Focus recorded per day and project, the running session included.
  const running = { taskId: data.timer?.taskId, segments: segments(data.timer, now) },
    owner = new Map(data.tasks.map((task) => [task.id, task.projectId]));
  const spent = new Map(
    days.map((key) => {
      const projects = new Map<string, number>();
      for (const session of [...data.sessions, running]) {
        const seconds = secondsInDay(session, key),
          id = owner.get(session.taskId || '') || '';
        if (seconds) projects.set(id, (projects.get(id) || 0) + seconds);
      }
      return [key, projects];
    }),
  );
  const focus = new Map(
    days.map((key) => [key, [...spent.get(key)!.values()].reduce((sum, value) => sum + value, 0)]),
  );
  const inMonth = days.filter((key) => monthOf(key) === month);
  // How full a day is drawn: against the month's longest day, or the daily goal where one is set.
  const goalSeconds = settings.dailyGoalType === 'time' ? settings.dailyGoalTarget * 60 : 0,
    most = Math.max(FULL, goalSeconds, ...inMonth.map((key) => focus.get(key) || 0));
  const amount = (seconds: number) => (seconds < 60 ? '1분 미만' : hm(seconds));
  /** Whether the day met its goal, whatever the goal counts. */
  const met = (key: string) => {
    const { start: from, end: to } = dayRange(key);
    return !!goalProgress(settings, {
      seconds: focus.get(key) || 0,
      sessions: data.sessions.filter((s) => s.startedAt >= from && s.startedAt < to).length,
      tasksCompleted: data.tasks.filter((task) => completionDay(task) === key).length,
    })?.reached;
  };
  /** What a day's time went to, task by task. */
  const spentOn = (key: string) => {
    const sums = new Map<string, number>();
    for (const session of [...data.sessions, running]) {
      const seconds = secondsInDay(session, key);
      if (seconds) sums.set(session.taskId || '', (sums.get(session.taskId || '') || 0) + seconds);
    }
    return [...sums]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(
        ([id, seconds]) =>
          `${data.tasks.find((task) => task.id === id)?.title || '보관한 업무'} ${span(seconds)}`,
      )
      .join('\n');
  };
  const monthFocus = inMonth.reduce((sum, key) => sum + (focus.get(key) || 0), 0),
    monthDue = tasks.filter(
      (task) => task.dueDate && monthOf(task.dueDate) === month && !task.completed,
    ).length;

  const open = (item: Item, key: string) => {
    if (item.plan) ctx.open({ type: 'planDetail', plan: item.plan });
    else if (item.task) ctx.selectTask(item.task);
    else if (item.kind === 'goal') ctx.open({ type: 'goal' });
    else openDay(key);
  };
  const [year, number] = month.split('-').map(Number);
  return (
    <section
      className="month-view"
      aria-label="달력"
      onKeyDown={(event) => {
        if (event.key === 'PageUp' || event.key === 'PageDown') {
          event.preventDefault();
          setMonth(shiftMonth(month, event.key === 'PageUp' ? -1 : 1));
        }
      }}
    >
      <ViewHead
        title={
          <>
            <h1 className="sr-only">달력</h1>
            <h2 className="month-title">
              {year}년 {number}월
            </h2>
            <div className="day-move">
              <button aria-label="이전 달" onClick={() => setMonth(shiftMonth(month, -1))}>
                <svg viewBox="0 0 7 12" aria-hidden="true">
                  <path d="M6 1 1 6l5 5" />
                </svg>
              </button>
              <button
                className={month === monthOf(today) ? 'here' : ''}
                onClick={() => setMonth(monthOf(today))}
              >
                이번 달
              </button>
              <button aria-label="다음 달" onClick={() => setMonth(shiftMonth(month, 1))}>
                <svg viewBox="0 0 7 12" aria-hidden="true">
                  <path d="m1 1 5 5-5 5" />
                </svg>
              </button>
            </div>
            <p className="month-summary">
              이달 집중 <b>{hm(monthFocus)}</b> · 남은 마감 <b>{monthDue}개</b>
            </p>
          </>
        }
        tools={tools}
      >
        <p className="month-legend" aria-hidden="true">
          <i className="month-mark well" />
          집중한 시간
          {days.some((key) => (focus.get(key) || 0) > 0 && met(key)) && (
            <>
              <i className="month-mark met" />
              목표 채운 날
            </>
          )}
          <i className="month-mark due" />
          마감
          <i className="month-mark plan" />
          시간 계획
          <i className="month-mark event" />
          캘린더 일정
        </p>
      </ViewHead>
      <div className="month-grid" ref={grid} role="grid" aria-label={`${year}년 ${number}월`}>
        <div className="month-week" role="row">
          {WEEKDAYS.map((name) => (
            <span key={name} className="month-weekday" role="columnheader">
              {name}
            </span>
          ))}
        </div>
        {Array.from({ length: weeks }, (_, week) => (
          <div className="month-week" role="row" key={week}>
            {days.slice(week * 7, week * 7 + 7).map((key) => {
              const date = fromDay(key),
                items = itemsOf(key),
                seconds = focus.get(key) || 0,
                reached = seconds > 0 && met(key),
                level = Math.max(FLOOR, Math.min(1, seconds / most) * BRIM),
                // The time at the foot of a day with a record takes a line's place.
                lines = seconds ? LINES - 1 : LINES,
                shown = items.slice(0, items.length > lines ? lines - 1 : lines);
              return (
                <div
                  key={key}
                  role="gridcell"
                  className={`month-day${monthOf(key) === month ? '' : ' other'}${key === today ? ' today' : ''}${key === day ? ' picked' : ''}${seconds ? ' wet' : ''}`}
                  data-day={key}
                >
                  <button
                    className="month-date"
                    aria-label={`${date.getMonth() + 1}월 ${date.getDate()}일 ${WEEKDAYS[date.getDay()]}요일${seconds ? `, 집중 ${amount(seconds)}${reached ? ', 목표 채움' : ''}` : ''}${items.length ? `, ${items.length}개` : ''} · 타임라인 열기`}
                    title="이날 타임라인 열기"
                    onClick={() => openDay(key)}
                  >
                    <b>{date.getDate()}</b>
                  </button>
                  {seconds > 0 && (
                    <button
                      className={`month-well${key === today && ctx.current?.status === 'running' ? ' stirs' : ''}`}
                      tabIndex={-1}
                      aria-hidden="true"
                      title={spentOn(key)}
                      onClick={() => openDay(key)}
                    >
                      <Layers
                        height={WELL}
                        share={level}
                        layers={data.projects.flatMap((project) => {
                          const part = spent.get(key)!.get(project.id);
                          return part
                            ? [{ id: project.id, color: project.color, seconds: part }]
                            : [];
                        })}
                      />
                      <span className={`month-focus${reached ? ' met' : ''}`}>
                        {amount(seconds)}
                      </span>
                    </button>
                  )}
                  <ul className="month-items">
                    {shown.map((item) => (
                      <li key={item.id}>
                        <button
                          className={`month-item ${item.kind}${item.done ? ' done' : ''}`}
                          title={`${item.at !== undefined ? `${timeOf(item.at)} ` : ''}${item.label}${item.kind === 'start' ? ' 시작' : item.kind === 'due' ? ' 마감' : ''}`}
                          onClick={() => open(item, key)}
                        >
                          {item.kind !== 'goal' && (
                            <i
                              className={`month-mark pc ${item.kind}`}
                              style={pc(item.task && ctx.project(item.task)?.color)}
                            />
                          )}
                          {item.at !== undefined && (
                            <span className="month-time">{timeOf(item.at)}</span>
                          )}
                          <span className="month-label">{item.label}</span>
                          {item.kind === 'start' && <span className="month-tag">시작</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {items.length > shown.length && (
                    <button className="month-more" onClick={() => openDay(key)}>
                      +{items.length - shown.length}개 더
                    </button>
                  )}
                  {/* In a narrow window the lines give way to one dot per item. */}
                  {items.length > 0 && (
                    <span className="month-dots" aria-hidden="true">
                      {items.slice(0, 4).map((item) => (
                        <i
                          key={item.id}
                          className={`month-mark pc ${item.kind}`}
                          style={pc(item.task && ctx.project(item.task)?.color)}
                        />
                      ))}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
