import {
  Fragment,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Ctx } from './ctx';
import type { MenuEntry } from './ContextMenu';
import type { CalendarEvent, Plan, Session, Task } from './types';
import { isMac } from './platform';
import { usePhone, useSwipe } from './phone';
import PhoneLine from './PhoneDay';
import { DaySheet } from './PhoneField';
import { MonthGrid } from './DateInput';
import Float from './Float';
import Capsule, { Appointment, turnOf } from './Capsule';
import { useTurn } from './turn';
import { SWITCH } from './picker-box';
import { CAP, dayLine, GAP, overOf, tall, type DayLine, type Row } from './day-layout';
import { useCarry } from './day-carry';
import { Picture, projectPicture } from './pictures';
import { dayGoal } from './day-goal';
import { IconButton } from './ui';
import { freeHour, planDone, realTimes, whereOf } from './day-items';
import { canSplit } from './SplitForm';
import { isLoose, isOn, isSubject, shares, subjectOf, taskIn, wasLetGo } from './subjects';
import { dropPlan, itemMenu as eventMenu, lengthMenu } from './item-menu';
import { CalendarClock, CalendarPlus, ChevronRight, Clock, Plus, Sticker } from 'lucide-react';
import {
  completionDay,
  dayKey,
  dayRange,
  duration,
  firstStart,
  fromDay,
  getDayStartHour,
  getWeekStart,
  recordDay,
  secondsInDay,
  segments,
  span,
  stepLabel,
  timeOf,
} from './utils';

const MINUTE = 60000,
  NEUTRAL = 'var(--text-3)',
  EARLY = 10 * MINUTE,
  // Stretches of one task this close together are one thing on the line, breaks and all.
  TOGETHER = 20 * MINUTE;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const pc = (color?: string) => ({ '--pc': color || NEUTRAL }) as React.CSSProperties;

/** A stretch of actual focus. */
export type Part = {
  key: string;
  start: number;
  end: number;
  color: string;
  task?: Task;
  running?: boolean;
  session?: Session;
  /** The clock times it began and ended at, where it reaches into the day before or after. */
  whole?: { start: number; end: number };
};
/** One thing on the timeline: a plan or a calendar's event with the focus spent on it, or focus nobody planned. */
export type Item = {
  key: string;
  kind: 'plan' | 'loose' | 'event';
  start: number;
  end: number;
  parts: Part[];
  task?: Task;
  plan?: Plan;
  event?: CalendarEvent;
  /** The clock it takes up on the line: its plan, or the time of what was done without one. What is
      being timed goes on for as long as it is meant to, and for as long as it does. */
  from: number;
  to: number;
  /** The time it is measured against: the plan's, a countdown's, or its own. */
  length: number;
};

/** The seconds covered by any of the stretches. */
function union(parts: { start: number; end: number }[]) {
  let end = -Infinity,
    sum = 0;
  for (const part of [...parts].sort((a, b) => a.start - b.start)) {
    sum += Math.max(0, part.end - Math.max(part.start, end)) / 1000;
    end = Math.max(end, part.end);
  }
  return sum;
}
/** Where an event is, as far as it is a place: a link to a call says nothing to be read. */
export const spotOf = ({ place = '' }: CalendarEvent) => (/^https?:/.test(place) ? '' : place);
/** Of an event that began the day before or ends the day after, all of its time is said. */
export const spill = (event: CalendarEvent, range: { start: number; end: number }) =>
  event.start >= range.start - 86400000 && event.end <= range.end + 86400000;
const spentOn = (item: Pick<Item, 'parts'>) =>
  item.parts.reduce((sum, part) => sum + part.end - part.start, 0);
/**
 * What else was worked on while an event was on: each task once, with how long. The focus on the
 * event itself is `own` and comes first, but is not listed by itself.
 */
export function besides(item: Item) {
  type Share = {
    id: string;
    own: boolean;
    task?: Task;
    color: string;
    start: number;
    ms: number;
    sessions: string[];
  };
  const found = new Map<string, Share>();
  if (item.kind === 'event')
    for (const part of item.parts) {
      const id = part.task?.id || '',
        own = !!part.task && id === item.task?.id,
        one = found.get(id) || {
          id,
          own,
          task: part.task,
          color: part.color,
          start: part.start,
          ms: 0,
          sessions: [],
        };
      found.set(id, {
        ...one,
        ms: one.ms + part.end - part.start,
        sessions: [...new Set([...one.sessions, ...(part.session ? [part.session.id] : [])])],
      });
    }
  const all = [...found.values()].sort((a, b) => +b.own - +a.own || a.start - b.start);
  return all.every((one) => one.own) ? [] : all;
}

export default function DayView({
  ctx,
  setDay,
  search,
  setSearch,
  searchRef,
  matches,
  events,
  startSelected,
  newTask,
}: {
  ctx: Ctx;
  setDay: (day: string) => void;
  search: string;
  setSearch: (search: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  matches: (task: Task) => boolean;
  /** What the connected calendars hold, without the copies of the app's own plans. */
  events: CalendarEvent[];
  /** The same as the timer's own start button. */
  startSelected: () => void;
  newTask: (title?: string) => void;
}) {
  const { data, now, day, today, current, selectedId, run, taskMenu } = ctx;
  const scroller = useRef<HTMLDivElement>(null),
    strip = useRef<HTMLDivElement>(null),
    top = useRef<HTMLElement>(null),
    // A phone's browser draws the day as a list (PhoneDay); everything else is shared.
    phone = usePhone(),
    // The month a phone opens from the day's title.
    [jump, setJump] = useState(false),
    jumpAt = useRef<HTMLButtonElement>(null);
  const range = dayRange(day),
    isToday = day === today,
    // What a record is of: a task, or an event.
    taskOf = (id?: string) => taskIn(data, id);
  const stretches = segments(current, now).filter(
    (s) => s.end > range.start && s.start < range.end,
  );
  const sessions = data.sessions.filter((s) => secondsInDay(s, day) > 0);
  const focus =
    sessions.reduce((sum, s) => sum + secondsInDay(s, day), 0) +
    secondsInDay({ segments: stretches }, day);

  // ---- The day's plans, records and events ----
  const plans = data.plans
    .filter((plan) => plan.endAt > range.start && plan.startAt < range.end)
    .filter((plan) => {
      const task = taskOf(plan.taskId);
      return !!task && !task.archived && !ctx.project(task)?.archived;
    });
  const clip = (s: { start: number; end: number }) => ({
    start: Math.max(range.start, s.start),
    end: Math.min(range.end, s.end),
  });
  const parts: Part[] = sessions.flatMap((session) => {
    const task = taskOf(session.taskId);
    return session.segments
      .filter((s) => s.end > range.start && s.start < range.end)
      .map((s, index) => ({
        key: `${session.id}:${index}`,
        ...clip(s),
        whole: s,
        color: ctx.project(task)?.color || NEUTRAL,
        task,
        session,
      }));
  });
  const activeTask = taskOf(current?.taskId);
  stretches.forEach((s, index) =>
    parts.push({
      key: `live:${index}`,
      ...clip(s),
      color: ctx.project(activeTask)?.color || NEUTRAL,
      task: activeTask,
      running: true,
    }),
  );
  const shown = (task?: Task) => !search || !task || matches(task);
  // The records of the day, or those of what is searched for.
  const records = sessions.filter((session) => {
    const task = taskOf(session.taskId);
    return !search || (!!task && matches(task));
  });
  const drafts: Omit<Item, 'from' | 'to' | 'length'>[] = plans
    .filter((plan) => shown(taskOf(plan.taskId)))
    .map((plan) => ({
      key: `plan:${plan.id}`,
      kind: 'plan',
      ...clip({ start: plan.startAt, end: plan.endAt }),
      parts: [],
      task: taskOf(plan.taskId),
      plan,
    }));
  const dayEvents = events.filter(
      (e) =>
        e.end > range.start &&
        e.start < range.end &&
        (!search || e.title.toLowerCase().includes(search.toLowerCase())),
    ),
    allDay = dayEvents.filter((e) => e.allDay);
  for (const event of dayEvents)
    if (!event.allDay)
      drafts.push({
        key: `event:${event.id}`,
        kind: 'event',
        ...clip(event),
        parts: [],
        task: subjectOf(data, event),
        event,
      });
  // Focus belongs to the plan of the same task it shares the most time with, or to the event it was
  // for. Sitting down a few minutes early, or once more right after, still counts as working on that.
  let liveHome: (typeof drafts)[number] | undefined;
  for (const part of parts.filter((p) => shown(p.task)).sort((a, b) => a.start - b.start)) {
    const shared = (item: (typeof drafts)[number]) =>
      Math.min(item.end, part.end) - Math.max(item.start, part.start);
    let home = drafts
      .filter(
        (item) =>
          item.kind !== 'loose' &&
          !!item.task &&
          item.task.id === part.task?.id &&
          // A stretch that was over before the plan began is work of its own.
          (part.running || part.end > item.start) &&
          shared(item) > -EARLY,
      )
      .sort((a, b) => shared(b) - shared(a))[0];
    // Taking the running session up again between two plans of one task goes on with the first.
    if (part.running && liveHome && (!home || shared(home) <= 0) && shared(liveHome) > -EARLY)
      home = liveHome;
    // Whatever else is done while an event is on, homework in a lecture say, is done in that hour:
    // it stands on the event rather than after it.
    home ??= drafts
      .filter((item) => item.kind === 'event' && shared(item) * 2 >= part.end - part.start)
      .sort((a, b) => shared(b) - shared(a) || b.start - a.start)[0];
    if (part.running) liveHome = home;
    const before = drafts.at(-1);
    if (home) home.parts.push(part);
    else if (
      before?.kind === 'loose' &&
      before.task?.id === part.task?.id &&
      // Without names nothing says that two times were for one thing.
      (!isLoose(part.task) || before.parts.at(-1)!.session?.id === part.session?.id) &&
      part.start - before.end < TOGETHER
    ) {
      before.parts.push(part);
      before.end = Math.max(before.end, part.end);
    } else
      drafts.push({
        key: `loose:${part.key}`,
        kind: 'loose',
        start: part.start,
        end: part.end,
        parts: [part],
        task: part.task,
      });
  }
  // A countdown says how long the running session is meant to be, wherever it began.
  const aim = current?.overtimeFrom || (current?.mode === 'pomo' ? current.targetSeconds : 0) || 0;
  const items = drafts
    .map((draft): Item => {
      const timed = isToday && draft.parts.some((part) => part.running),
        spent = spentOn(draft);
      let { start: from, end: to } = draft,
        length = to - from;
      if (draft.kind === 'loose') {
        length = Math.max(spent, timed ? aim * 1000 : 0);
        if (timed) to = Math.max(to, now, now + length - spent);
      } else if (timed) to = Math.max(to, now);
      return { ...draft, from, to: Math.min(range.end, to), length };
    })
    .sort((a, b) => a.from - b.from || b.to - a.to);
  // Two plans for one hour are one hour of the day. A search leaves out part of the day, so then
  // there is no share to show.
  const planned = search ? 0 : union(plans.map((p) => clip({ start: p.startAt, end: p.endAt })));
  // What was spent on those plans, and beside them.
  const kept = items
    .filter((item) => item.kind === 'plan')
    .flatMap((item) => item.parts)
    .reduce((sum, part) => sum + (part.end - part.start) / 1000, 0);
  // Time that belongs to no plan is said apart from the plans, not as a share of them.
  const beside = planned > 0 && focus - kept >= 60;

  // A plan drawn out or let go at another time: the day is laid out with it there. While it is
  // carried the day stands still, and a line shows where it would land.
  const laid = useRef<DayLine>(null);
  const { carry, grab, pill } = useCarry({ scroller, range, line: laid, ctx }),
    moved = carry && (carry.end || carry.dropped) ? carry : null,
    aimed = carry && !moved ? carry : null;
  const shownItems = items
    .map((item) =>
      item.key === moved?.key
        ? {
            ...item,
            start: moved.from,
            end: moved.to,
            from: moved.from,
            to: moved.to,
            length: moved.to - moved.from,
          }
        : item,
    )
    .sort((a, b) => a.from - b.from || b.to - a.to);
  const live = (item: Item) => isToday && item.parts.some((part) => part.running);
  const hour = (h: number) => range.start + Math.max(0, h - getDayStartHour()) * 3600000;
  // Nothing found, or a day gone by with nothing on it: there is nothing to plan along its line.
  const still = !items.length && (!!search || day < today);
  const line = dayLine(
    shownItems.map((item) => ({
      key: item.key,
      from: item.from,
      to: item.to,
      length: item.length,
      over: overOf(item),
      fixed: item.kind !== 'loose',
      live: live(item),
    })),
    {
      from: range.start,
      to: range.end,
      now: isToday ? now : undefined,
      open: still || day < today ? range.end : isToday ? now : range.start,
      padFrom: hour(8),
      padTo: hour(18),
    },
  );
  useLayoutEffect(() => {
    laid.current = line;
  });
  const firstAt = firstStart(day, now);
  const nowY = line.now ? line.now.y : day < today ? line.height : 0,
    // Where nothing is planned, what is said about it stands under now, or at eight o'clock.
    wordsY = still ? 0 : isToday ? nowY : line.place(hour(8)),
    // Its button is as high as its words need, however little is left of the day, and clear of now.
    firstY = Math.max(line.place(firstAt), isToday ? nowY + 18 : 0),
    waiting = !items.length && !search && day >= today && !isMac;
  // Now sits a little below the middle, so what was done shows above it and what is next below;
  // with nothing done yet it is nearer the top. Another day begins where its things do, and the
  // night before them is above.
  useLayoutEffect(() => {
    const inner = scroller.current;
    if (!inner || phone) return;
    const box =
      inner.scrollHeight > inner.clientHeight + 1 && getComputedStyle(inner).overflowY !== 'visible'
        ? inner
        : inner.closest<HTMLElement>('.main-content');
    if (!box) return;
    // When the whole page scrolls, the date stays at its top and covers that much of it, and the
    // week under it where there is the height for both.
    const head =
      box === inner
        ? 0
        : [top.current, strip.current].reduce(
            (sum, el) =>
              sum + (el && getComputedStyle(el).position === 'sticky' ? el.offsetHeight : 0),
            0,
          );
    const above = box === inner ? 0 : inner.offsetTop - box.offsetTop - head,
      view = box.clientHeight - head,
      morning = line.place(hour(8)) - 10,
      begun = line.lead.height - 60;
    const target = still
      ? 0
      : isToday
        ? nowY - view * (items.some((item) => item.from < now) ? 0.64 : 0.3)
        : !items.length || (begun > morning && begun + 200 < morning + view)
          ? morning
          : begun;
    // A page tall enough to show now from its top stays there, with the week in view.
    const near = box !== inner && isToday && above + head + nowY < box.clientHeight * 0.9;
    box.scrollTop = target > 0 && !near ? above + Math.round(target) : 0;
  }, [day, current?.id, !items.length]);
  // The week stands under the date, which takes a second line where the window is narrow.
  useLayoutEffect(() => {
    const head = top.current!,
      watch = new ResizeObserver(() =>
        head.parentElement!.style.setProperty('--head', `${head.offsetHeight}px`),
      );
    watch.observe(head);
    return () => watch.disconnect();
  }, []);
  // A plan just put on the day is seen on it, wherever the day had been left.
  const known = useRef<{ day: string; keys: Set<string> }>(null);
  useLayoutEffect(() => {
    const before = known.current,
      keys = new Set(plans.map((plan) => `plan:${plan.id}`)),
      added = [...keys].filter((key) => !before?.keys.has(key));
    known.current = { day, keys };
    if (before?.day !== day || added.length !== 1 || phone) return;
    scroller.current
      ?.querySelector(`.day-item[data-key="${added[0]}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [day, plans.map((plan) => plan.id).join()]);

  // ---- The week the day is in ----
  const weekStart = (() => {
    const date = fromDay(day);
    date.setDate(date.getDate() - ((date.getDay() - getWeekStart() + 7) % 7));
    return dayKey(date);
  })();
  const part = useMemo(() => shares(data), [data.projects, data.tasks, data.subjects]);
  const week = useMemo(() => {
    const at = fromDay(weekStart);
    return WEEKDAYS.map((_, index) => {
      const date = new Date(at);
      date.setDate(at.getDate() + index);
      const key = dayKey(date),
        spent = new Map<string, number>();
      for (const session of data.sessions) {
        const seconds = secondsInDay(session, key);
        if (!seconds) continue;
        const share = part.of(session.taskId);
        spent.set(share, (spent.get(share) || 0) + seconds);
      }
      return { key, date, spent };
    });
  }, [data.sessions, part, weekStart]);
  const days = week.map(({ key, date, spent }) => {
    const all = new Map(spent),
      more = current ? secondsInDay({ segments: segments(current, now) }, key) : 0;
    if (more && activeTask) {
      const share = part.of(activeTask.id);
      all.set(share, (all.get(share) || 0) + more);
    }
    return {
      key,
      date,
      bars: part.colours.flatMap(([id, color]) =>
        all.get(id) ? [{ id, color, seconds: all.get(id)! }] : [],
      ),
      total: [...all.values()].reduce((sum, seconds) => sum + seconds, 0),
    };
  });
  const todayBars = days.find((d) => d.key === day)?.bars || [],
    todaySum = todayBars.reduce((sum, bar) => sum + bar.seconds, 0) || 1;
  // The day's goal stands in for a plan when nothing was planned; not on a day still to come.
  const goalMeter = day <= today ? dayGoal(data, day, focus) : null,
    goal = goalMeter?.type === 'time' ? span(goalMeter.target * 60) : '';
  // The longest day is the whole width, however short it is: a first second is no sliver.
  const busiest = Math.max(...days.map((d) => d.total)) || 1;

  const shift = (amount: number) => {
    const date = fromDay(day);
    date.setDate(date.getDate() + amount);
    setDay(dayKey(date));
  };
  useTurn((step) => (step ? shift(step) : setDay(recordDay(Date.now()))));
  useSwipe(strip, (step) => shift(step * 7), phone);
  useSwipe(scroller, shift, phone);
  const complete = (task: Task, plan?: Plan) =>
    ctx.finish(task, !(plan ? planDone(data, plan, task) : task.completed), plan);
  const removeSession = async (session: Session) => {
    const result = await run<{ undo?: number }>('session:delete', { id: session.id });
    if (result) ctx.undoable(`집중 기록 ${span(session.seconds)}을 삭제했어요.`, result.undo);
  };
  /** The first hour of the day with nothing on it. */
  const freeAt = () =>
    freeHour(
      items.map((item) => ({ id: item.key, kind: 'plan', label: '', at: item.from, to: item.to })),
      day,
      now,
      today,
    );
  const recordEntries = (session?: Session): MenuEntry[] =>
    session
      ? [
          { label: '기록 수정', onSelect: () => ctx.open({ type: 'editSession', session }) },
          {
            label: '둘로 나누기',
            disabled: !canSplit(session),
            onSelect: () => ctx.open({ type: 'splitSession', session }),
          },
          {
            label: '기록 삭제',
            danger: true,
            onSelect: () => void removeSession(session),
          },
          null,
        ]
      : [];
  const date = fromDay(day);
  // Finished on this day without a place on its timeline.
  const finished = data.tasks.filter(
    (task) =>
      completionDay(task) === day &&
      !plans.some((p) => p.taskId === task.id) &&
      !parts.some((part) => part.task?.id === task.id) &&
      matches(task),
  );
  // A time that belongs to the day before or after says so.
  const clockOf = (time: number) =>
    `${time < range.start ? '전날 ' : time > range.end ? '다음 날 ' : ''}${timeOf(time)}`;
  /** What there is to do with a time without a name: first of all to give it one. */
  const unnamedMenu = (event: MouseEvent, session?: Session) => {
    const { currentTarget } = event,
      id = session?.id || current?.id;
    ctx.menu(event, '이름 없는 집중', [
      {
        label: '이름 붙이기',
        onSelect: () => id && ctx.nameTime([id], currentTarget as HTMLElement),
      },
      ...recordEntries(session).filter((entry) => entry),
    ]);
  };
  const unnamed = records.filter((session) => isLoose(taskOf(session.taskId)));
  const itemMenu = (item: Item) => (event: MouseEvent) => {
    const { task, plan } = item;
    if (item.event) {
      const held = ctx.book.of(day).find((one) => one.id === item.event?.id);
      if (held)
        eventMenu(ctx, held, day, () => {
          const row = [...document.querySelectorAll<HTMLElement>('[data-key]')].find(
            (one) => one.dataset.key === item.key,
          );
          if (row) ctx.cards.hold(row, day, held.id);
        })(event);
      return;
    }
    if (!task) return;
    if (isLoose(task)) return unnamedMenu(event, item.parts[0].session);
    // Every saved session it is made of can be put right from here; with several, by its time.
    const sessions = [...new Set(item.parts.map((part) => part.session))].filter((s) => !!s),
      several = sessions.length > 1;
    taskMenu(event, task, [
      ...(plan
        ? [
            { label: '계획 열기', onSelect: () => ctx.open({ type: 'planDetail', plan }) },
            lengthMenu(ctx, plan),
            {
              label: '계획 복제',
              onSelect: () =>
                ctx.open({
                  type: 'plan',
                  taskId: plan.taskId,
                  startAt: plan.startAt,
                  minutes: Math.round((plan.endAt - plan.startAt) / MINUTE),
                }),
            },
            {
              label: '계획 삭제',
              danger: true,
              onSelect: () =>
                // Of one that repeats, which times are meant is asked where it is open.
                plan.seriesId ? ctx.open({ type: 'planDetail', plan }) : void dropPlan(ctx, plan),
            },
            null,
          ]
        : []),
      ...(several
        ? [
            ...sessions.map((session) => ({
              label: `${timeOf(session.startedAt)} 기록 수정`,
              onSelect: () => ctx.open({ type: 'editSession', session }),
            })),
            null,
          ]
        : recordEntries(sessions[0])),
    ]);
  };
  const row = (place: Row, index: number) => {
    const item = shownItems[index],
      { task, plan } = item,
      spent = spentOn(item),
      seconds = spent / 1000,
      timed = live(item),
      running = timed && current?.status === 'running',
      // Of a task that is being timed only what is being timed: two would look like two nows.
      selected =
        (item.kind === 'plan' || timed) &&
        task?.id === selectedId &&
        (timed || !shownItems.some((other) => live(other) && other.task?.id === selectedId)),
      drawn = moved?.key === item.key;
    const whole =
      item.kind === 'loose'
        ? {
            start: item.parts[0].whole?.start ?? item.start,
            end: item.parts.at(-1)!.whole?.end ?? item.end,
          }
        : plan && !drawn
          ? { start: plan.startAt, end: plan.endAt }
          : item.event && spill(item.event, range)
            ? { start: item.event.start, end: item.event.end }
            : { start: item.start, end: item.end };
    const times =
      timed && item.kind === 'loose'
        ? `${clockOf(whole.start)}부터`
        : `${clockOf(whole.start)} – ${clockOf(whole.end)}`;
    // Done on this day or before it: work finished later leaves an earlier day's plan as it was.
    const done =
      plan && task
        ? planDone(data, plan, task) && (!!plan.seriesId || completionDay(task) <= day)
        : !!task?.completed && (!completionDay(task) || completionDay(task) <= day);
    // The hour went by without a record. Only said, never marked as a fault.
    const passed = item.kind === 'plan' && !item.parts.length && !done && item.end <= now;
    // Its hour has begun, and it has not.
    const due =
      item.kind === 'plan' &&
      isToday &&
      !item.parts.length &&
      !done &&
      item.start <= now &&
      now < item.end;
    // Work on a task whose own hour is still empty today says when that hour was.
    const elsewhere =
      item.kind === 'loose'
        ? items.find((i) => i.kind === 'plan' && i.task?.id === task?.id && !i.parts.length)
        : undefined;
    const title = item.event?.title || task?.title || '보관한 업무',
      link = item.event && task ? ctx.project(task) : undefined,
      where = item.event
        ? [link && !link.isEvents ? ctx.projectName(task) : whereOf(item, data), spotOf(item.event)]
            .filter(Boolean)
            .join(' · ')
        : ctx.projectName(task),
      others = besides(item);
    // The capsule fills by how much was done. The clock times it was done at are said beside it
    // where they are not the plan's own.
    const over = overOf(item),
      did =
        item.kind !== 'loose' && item.parts.length && !others.length
          ? [realTimes(item, { timed, over }), over && `${span(over / 1000)} 넘김`]
              .filter(Boolean)
              .join(' · ')
          : item.kind === 'loose' && item.parts.length > 1
            ? `${item.parts.length}번에 나눠`
            : '';
    const open = itemMenu(item),
      // A calendar's event has no task to go to: it opens beside itself.
      show = (event: MouseEvent<HTMLElement>) =>
        item.event
          ? ctx.cards.hold(
              event.currentTarget.closest<HTMLElement>('.day-item')!,
              day,
              item.event.id,
            )
          : task && isLoose(task)
            ? ctx.nameTime([item.parts[0].session?.id || current!.id], event.currentTarget)
            : task && ctx.selectTask(task);
    const project = ctx.project(task),
      onEvent = !!item.event && !!task && current?.taskId === task.id,
      // An event that is on waits to be begun, like a plan that was chosen.
      begins = !!item.event && isToday && !onEvent && isOn(item.event, now),
      startable =
        begins ||
        (item.kind === 'plan' && !!task && !task.completed && current?.taskId !== task.id),
      // One that was let out early is over: it can still be begun, and no longer asks to be.
      asks = begins && !current && !wasLetGo(data, item.event!),
      ready = selected || asks,
      // An event's picture is the calendar's; focus on one that is gone from it still says so.
      appointment = item.kind === 'event' || (isSubject(task) && !isLoose(task)),
      picture = task && !appointment ? projectPicture(project, task.title) : '';
    const share =
      item.kind === 'loose' && isLoose(task) && !timed
        ? 0
        : item.kind === 'loose' && !(timed && aim)
          ? 1
          : spent / Math.max(MINUTE, item.length);
    // What reaches into another day is moved in its form, where both days can be seen.
    const movable =
      (!!plan || item.event?.held === '') && whole.start >= range.start && whole.end <= range.end;
    return (
      <div
        key={item.key}
        data-key={item.key}
        className={`day-item ${item.kind} pc${selected ? ' selected' : ''}${asks ? ' ready' : ''}${done ? ' done' : ''}${passed ? ' passed' : ''}${timed ? ' live' : ''}${aimed?.key === item.key ? ' lifted' : ''}${drawn ? ' drawn' : ''}${item.kind === 'loose' && isLoose(task) ? ' unnamed' : ''} lines-${place.lines}`}
        style={{ ...pc(item.event?.color || project?.color), top: place.top, height: place.height }}
        {...(item.event ? { 'data-card-at': '' } : {})}
      >
        <div
          className={`day-hold${movable ? ' movable' : ''}`}
          onPointerDown={movable ? (event) => grab(event, item, false) : undefined}
        >
          <button
            className={`day-cap cap${passed ? ' passed' : ''}`}
            tabIndex={-1}
            title={`${title}\n${times}${seconds >= 1 ? `\n${duration(seconds)} 집중${did && ` · ${did}`}` : ''}`}
            onClick={show}
            onContextMenu={open}
          >
            <Capsule
              share={share}
              height={place.height}
              live={timed}
              running={running}
              turn={turnOf(item.key)}
              end={over ? tall(item.length) : undefined}
              knock={done}
              picture={
                appointment ? <Appointment /> : picture && <Picture name={picture} size={20} />
              }
            />
          </button>
          {startable && (selected || isToday) && !carry && (
            <button
              className="day-start"
              tabIndex={ready ? 0 : -1}
              aria-label={`${title} 시작`}
              title={
                item.event && !item.event.allDay
                  ? `집중 시작, ${timeOf(item.event.end)}까지`
                  : '집중 시작'
              }
              onClick={() =>
                item.event
                  ? ctx.startEvent(item.event)
                  : selected
                    ? startSelected()
                    : ctx.startTask(task!)
              }
              onContextMenu={open}
            >
              <svg viewBox="0 0 13 16" aria-hidden="true">
                <path d="M0 0v16l13-8z" />
              </svg>
            </button>
          )}
          {movable && (
            <i
              className="day-grip"
              title="끌어서 길이 바꾸기"
              onPointerDown={(event) => grab(event, item, true)}
            />
          )}
        </div>
        {(() => {
          const words = (
            <>
              <span className="w">
                {times}
                {item.kind !== 'loose' && ` · ${span((whole.end - whole.start) / 1000)}`}
                {elsewhere && ` · 계획은 ${timeOf(elsewhere.start)}`}
              </span>
              <b className={item.kind === 'plan' ? 'strike' : undefined} data-words={title}>
                {title}
              </b>
              {place.lines > (others.length ? 3 : 2) && where && <span className="s">{where}</span>}
            </>
          );
          const opener =
            task || item.event ? (
              <button className="day-open num" title={title} onClick={show} onContextMenu={open}>
                {words}
              </button>
            ) : (
              <div className="day-open num" title={title}>
                {words}
              </div>
            );
          if (!others.length || place.lines < 3) return opener;
          return (
            <div className="day-words">
              {opener}
              <ul className="day-besides num">
                {(() => {
                  // As many as stand beside the capsule, and how many more there are.
                  const room = Math.max(
                      1,
                      Math.floor((place.height - (place.lines > 3 ? 62 : 44)) / 20),
                    ),
                    some = others.length > room ? others.slice(0, Math.max(1, room - 1)) : others;
                  return (
                    <>
                      {some.map(({ id, own, task: other, color, ms, sessions }) => (
                        <li key={id} className="pc" style={pc(own ? item.event?.color : color)}>
                          <button
                            disabled={own || !other}
                            onClick={(press) =>
                              isLoose(other)
                                ? ctx.nameTime(
                                    sessions.length ? sessions : [current!.id],
                                    press.currentTarget,
                                  )
                                : other && ctx.selectTask(other)
                            }
                            onContextMenu={(press) => other && ctx.taskMenu(press, other)}
                          >
                            <i />
                            <b>{own ? '이 일정' : other?.title || '보관한 업무'}</b>
                            <span>{ms < MINUTE ? '1분 미만' : span(ms / 1000)}</span>
                          </button>
                        </li>
                      ))}
                      {some.length < others.length && <li>외 {others.length - some.length}개</li>}
                    </>
                  );
                })()}
              </ul>
            </div>
          );
        })()}
        {(seconds > 0 || timed || passed || due) && (
          <p className="day-sum num">
            {passed || due ? (
              <span>{due ? '아직 시작 전' : '기록 없음'}</span>
            ) : (
              <span>
                {timed && <em>{running ? '집중 중' : '잠시 멈춤'}</em>}
                <strong>{duration(seconds)}</strong>
              </span>
            )}
            {did && <small>{did}</small>}
            {/* A low capsule has no room under its name: what else was done in it is said here. */}
            {others.length > 0 && place.lines < 3 && (
              <small>
                {others.find((one) => !one.own)!.task?.title || '보관한 업무'}
                {others.length > 1 && ` 외 ${others.length - 1}개`}
              </small>
            )}
          </p>
        )}
        {item.kind === 'plan' && task && (
          <button
            className="day-check"
            role="checkbox"
            aria-checked={plan ? planDone(data, plan, task) : task.completed}
            aria-label={`${task.title} 완료`}
            title={(plan ? planDone(data, plan, task) : task.completed) ? '완료 취소' : '완료'}
            onClick={() => complete(task, plan)}
          >
            <i className="check-ring">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path pathLength={1} d="M7 12.5l3.5 3.5 6.5-7.5" />
              </svg>
            </i>
          </button>
        )}
      </div>
    );
  };
  // An empty stretch, dashed: on a day still to be planned it takes a plan where it is pressed.
  const [ghost, setGhost] = useState<{ time: number; y: number } | null>(null);
  const free = (key: string, top: number, height: number, from: number, to: number) => {
    const first = Math.ceil(Math.max(from, isToday ? now : 0) / (15 * MINUTE)) * 15 * MINUTE,
      last = Math.floor((to - 15 * MINUTE) / (15 * MINUTE)) * 15 * MINUTE,
      open = !isMac && day >= today && last >= first && !carry && !search,
      // The hours gone by take none.
      start = isToday && now > from ? Math.min(nowY, top + height) : top;
    const spot = (event: MouseEvent) => {
      const { top: edge } = event.currentTarget.parentElement!.getBoundingClientRect(),
        y = event.clientY - edge,
        time = Math.round(line.time(y) / (15 * MINUTE)) * 15 * MINUTE;
      // Its button keeps clear of the capsules at both ends, where the stretch has the room.
      const clear = Math.min(17, (top + height - start) / 2);
      return {
        time: Math.min(last, Math.max(first, time)),
        y: Math.min(top + height - clear, Math.max(start + clear, y)),
      };
    };
    const done = Math.min(height, Math.max(0, nowY - top));
    return (
      <Fragment key={key}>
        <i
          className="day-dash"
          style={{ top, height, '--done': `${done}px` } as React.CSSProperties}
        />
        {open && (
          <button
            className="day-free num"
            style={{ top: start, height: top + height - start }}
            tabIndex={-1}
            aria-label={`${timeOf(first)}부터 빈 시간에 계획 넣기`}
            onPointerMove={(event) => setGhost(spot(event))}
            onPointerLeave={() => setGhost(null)}
            onContextMenu={(event) => {
              const { time } = spot(event);
              ctx.menu(event, `${timeOf(time)}부터`, [
                { label: '시간 계획', onSelect: () => ctx.open({ type: 'plan', startAt: time }) },
                {
                  label: '새 일정',
                  onSelect: () => ctx.open({ type: 'event', start: time, end: time + 3600000 }),
                },
                {
                  label: '집중 기록 추가',
                  onSelect: () => ctx.open({ type: 'addSession' }),
                },
              ]);
            }}
            onClick={(event) => {
              setGhost(null);
              ctx.open({ type: 'plan', startAt: spot(event).time });
            }}
          />
        )}
      </Fragment>
    );
  };
  const joins = line.rows.map((place, index) => {
    if (!place.after) return null;
    const { height, clash, free: ms } = place.after,
      top = place.top + place.height,
      // The one it overlaps can be further up, so it is named by when it begins.
      other = shownItems.find((item) => item.key === place.after!.with);
    if (ms) {
      const to = shownItems[index + 1].from;
      return free(`free:${place.key}`, top, height, to - ms, to);
    }
    return (
      <i
        key={`join:${place.key}`}
        className={`day-join${clash ? ' clash' : ''}${top + GAP / 2 <= nowY ? ' past' : ''}`}
        style={{ top, height }}
      >
        {/* It goes from the one's colour over into the other's. */}
        {[shownItems[index], shownItems[index + 1]].map(({ key, task, event }) => (
          <i key={key} className="pc" style={pc(event?.color || ctx.project(task)?.color)} />
        ))}
        {clash >= MINUTE && other && (
          <span className="num">
            {timeOf(other.from)} {other.kind === 'event' ? '일정' : '계획'}과 {span(clash / 1000)}{' '}
            겹쳐요
          </span>
        )}
      </i>
    );
  });
  const mark = line.now && {
    y: line.now.y,
    row: line.rows.find((place) => place.key === line.now!.row),
  };
  // Inside a capsule the pointer stops at its edge, and never beside one of its round ends' tips.
  // Something that goes on past its planned end has now right under it.
  const under = !!mark?.row && mark.y >= mark.row.top + mark.row.height - 0.5,
    nowAt = mark
      ? mark.row && !under
        ? Math.min(mark.row.top + mark.row.height - 9, Math.max(mark.row.top + 9, mark.y))
        : mark.y
      : 0,
    inset = under
      ? CAP / 2
      : mark?.row
        ? (() => {
            const end = Math.min(
              nowAt - mark.row.top,
              mark.row.top + mark.row.height - nowAt,
              CAP / 2,
            );
            return CAP / 2 - Math.sqrt((CAP / 2) ** 2 - (CAP / 2 - end) ** 2);
          })()
        : 0;

  return (
    <>
      <header className="day-head" ref={top}>
        <div className="day-date" title={`@${day.replaceAll('-', '').slice(2)} · 날짜 고르기`}>
          <h1>
            {date.getMonth() + 1}월 {date.getDate()}일 <span>{WEEKDAYS[date.getDay()]}요일</span>
          </h1>
          {phone ? (
            // The whole title is the button: it opens a month to jump to a day.
            <button
              type="button"
              className="day-jump"
              aria-label={`${date.getMonth() + 1}월 ${date.getDate()}일, 날짜 고르기`}
              onClick={() => setJump(true)}
            >
              <ChevronRight size={22} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              className="day-jump"
              aria-label="날짜 고르기"
              aria-haspopup="dialog"
              ref={jumpAt}
              onClick={() => setJump(!jump)}
            />
          )}
          {!phone && jump && (
            <Float
              anchor={jumpAt}
              className="date-float"
              label="날짜 고르기"
              onClose={() => setJump(false)}
            >
              <MonthGrid
                value={day}
                onPick={(next) => {
                  setDay(next);
                  setJump(false);
                }}
              />
            </Float>
          )}
          {phone && jump && (
            <DaySheet
              title="날짜 고르기"
              value={day}
              onPick={(next) => {
                setDay(next);
                setJump(false);
              }}
              onClose={() => setJump(false)}
            />
          )}
        </div>
        <div className="day-move">
          <button aria-label="이전 날" title="이전 날" onClick={() => shift(-1)}>
            <svg viewBox="0 0 8 14" aria-hidden="true">
              <path d="M7 1L1 7l6 6" />
            </svg>
          </button>
          <button className={isToday ? 'here' : ''} onClick={() => setDay(recordDay(Date.now()))}>
            오늘
          </button>
          <button aria-label="다음 날" title="다음 날" onClick={() => shift(1)}>
            <svg viewBox="0 0 8 14" aria-hidden="true">
              <path d="M1 1l6 6-6 6" />
            </svg>
          </button>
        </div>
        {day <= today && (
          <IconButton
            label="기록 스티커"
            className="day-sticker"
            onClick={() => ctx.open({ type: 'sticker', day })}
          >
            <Sticker />
          </IconButton>
        )}
        <div className="day-meter">
          <p className="num">
            <span>
              {/* On a phone the line stands under the date by itself: a zero there says too little. */}
              {phone && !focus && !planned && !goalMeter ? (
                isToday ? (
                  '아직 시작 전이에요'
                ) : day < today ? (
                  '기록이 없는 날이에요'
                ) : (
                  '아직 비어 있는 날이에요'
                )
              ) : (
                <>
                  {planned > 0 && !beside && <>계획 {span(planned)} 중 </>}
                  <strong
                    className="day-focus"
                    aria-label={`선택한 날짜의 집중 시간 ${span(focus)}`}
                  >
                    {span(focus)}
                  </strong>{' '}
                  집중
                  {beside ? ` · 계획 ${span(planned)} 중 ${span(kept)}` : ''}
                  {/* On a wider window the goal has the column beside for itself. */}
                  {goalMeter &&
                    (phone ? !unnamed.length : !planned) &&
                    ` · 목표 ${goal || `${goalMeter.value}/${goalMeter.target}${goalMeter.type === 'sessions' ? '세션' : '개'}`}`}
                </>
              )}
            </span>
            {unnamed.length > 0 && (
              <button
                className="day-unnamed"
                title="차례로 이름 붙이기"
                {...{ [SWITCH]: 'name' }}
                onClick={(press) =>
                  ctx.nameTime(
                    [...unnamed]
                      .sort((a, b) => a.startedAt - b.startedAt)
                      .map((session) => session.id),
                    press.currentTarget,
                  )
                }
              >
                이름 없는 기록 {unnamed.length}개
              </button>
            )}
          </p>
          {/* The day's goal has its own bar in the column beside: two at one height say the same. */}
          {!planned &&
            !goalMeter &&
            // Nothing was set beforehand, so there is nothing to fall short of: what the time went to.
            focus > 0 && (
              <div className="made">
                {/* Shares of the whole: less than one in all would leave the bar short of its end. */}
                {todayBars.map(({ id, color, seconds }) => (
                  <i
                    key={id}
                    className="pc"
                    style={{ ...pc(color), flexGrow: seconds / todaySum }}
                  />
                ))}
              </div>
            )}
        </div>
      </header>
      <div
        className="day-week"
        role="group"
        aria-label="이번 주"
        ref={strip}
        onPointerLeave={ctx.cards.leave}
      >
        {days.map((d) => (
          <button
            key={d.key}
            className={`${d.key === day ? 'on' : ''}${d.key === today ? ' today' : ''}${d.total ? '' : ' off'}`}
            aria-pressed={d.key === day}
            data-day={d.key}
            aria-label={`${d.date.getMonth() + 1}월 ${d.date.getDate()}일 ${WEEKDAYS[d.date.getDay()]}요일, 집중 ${span(d.total)}`}
            data-card-at="under"
            // Another day of the week says what is on it before it is gone to.
            onPointerEnter={(event) => {
              if (event.pointerType !== 'mouse') return;
              if (d.key === day) ctx.cards.leave();
              else ctx.cards.look(event.currentTarget, d.key);
            }}
            onClick={() => {
              ctx.cards.close();
              setDay(d.key);
            }}
          >
            <span className="num">
              {WEEKDAYS[d.date.getDay()]} <b>{d.date.getDate()}</b>
            </span>
            <i>
              {d.bars.map(({ id, color, seconds }) => (
                <u
                  key={id}
                  className="pc"
                  style={{ ...pc(color), width: `${(seconds / busiest) * 100}%` }}
                />
              ))}
            </i>
          </button>
        ))}
      </div>
      <div className="day-tools">
        {!isMac && (
          <button onClick={() => ctx.open({ type: 'plan' })}>
            <CalendarClock className="tool-icon" />
            시간 계획
          </button>
        )}
        <button
          onClick={() => {
            const start = freeAt();
            ctx.open({ type: 'event', start, end: start + 3600000 });
          }}
        >
          <CalendarPlus className="tool-icon" />새 일정
        </button>
        <button onClick={() => ctx.open({ type: 'addSession' })}>
          <Clock className="tool-icon" />
          기록 추가
        </button>
        <button onClick={() => newTask()}>
          <Plus className="tool-icon" />새 업무
        </button>
        <input
          ref={searchRef}
          type="search"
          aria-label="업무 검색"
          placeholder="업무, 태그 검색"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <p className="day-legend">
          <i className="light" />
          계획
          <i />
          집중한 시간
        </p>
      </div>
      {allDay.length > 0 && (
        <p className="all-day">
          <span>종일</span>
          {allDay.map((event) => (
            <button
              key={event.id}
              className="pc"
              style={pc(event.color)}
              data-event={event.id}
              data-card-at="under"
              onContextMenu={(press) => {
                const held = ctx.book.of(day).find((one) => one.id === event.id),
                  { currentTarget } = press;
                if (held)
                  eventMenu(ctx, held, day, () => ctx.cards.hold(currentTarget, day, event.id))(
                    press,
                  );
              }}
              onClick={(press) => ctx.cards.hold(press.currentTarget, day, event.id)}
            >
              {event.title}
            </button>
          ))}
        </p>
      )}
      <div className="day-scroll" ref={scroller}>
        {phone ? (
          <PhoneLine
            items={items}
            ctx={ctx}
            isToday={isToday}
            past={day < today}
            search={search}
            onMenu={itemMenu}
            onCheck={complete}
          />
        ) : (
          <div
            className={`day-line${ctx.carried ? ' taking' : ''}`}
            onDragOver={(event) => {
              if (!ctx.carried || day < today) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              const y = event.clientY - event.currentTarget.getBoundingClientRect().top,
                first = isToday ? Math.ceil(now / (15 * MINUTE)) * 15 * MINUTE : range.start,
                time = Math.max(first, Math.round(line.time(y) / (15 * MINUTE)) * 15 * MINUTE);
              if (ghost?.time !== time) setGhost({ time, y: Math.max(y, isToday ? nowY : 0) });
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setGhost(null);
            }}
            onDrop={(event) => {
              if (!ctx.carried || !ghost) return;
              event.preventDefault();
              ctx.planTask(ctx.carried, ghost.time);
              ctx.carry(null);
              setGhost(null);
            }}
            style={{ height: waiting ? Math.max(line.height, firstY + 80) : line.height }}
          >
            {line.marks.map(({ time, y, soft }, index) =>
              mark && Math.abs(y - nowAt) < 19 ? null : (
                <time key={index} className={`num${soft ? ' soft' : ''}`} style={{ top: y }}>
                  {timeOf(time)}
                </time>
              ),
            )}
            {line.lead.height > 0 &&
              free('lead', 0, line.lead.height, line.lead.from, line.lead.to)}
            {joins}
            {line.tail.height > 0 &&
              free(
                'tail',
                line.height - line.tail.height,
                line.tail.height,
                line.tail.from,
                line.tail.to,
              )}
            {line.rows.map(row)}
            {aimed && (
              <div className="day-land num" style={{ top: line.place(aimed.from) }}>
                <time>{timeOf(aimed.from)}</time>
              </div>
            )}
            {ghost && ctx.carried && (
              <div className="day-land num" style={{ top: ghost.y }}>
                <time>{timeOf(ghost.time)}</time>
              </div>
            )}
            {ghost && !ctx.carried && (
              <div className="day-ghost num" style={{ top: ghost.y }} aria-hidden="true">
                <i>
                  <svg viewBox="0 0 12 12">
                    <path d="M6 1v10M1 6h10" />
                  </svg>
                </i>
                {timeOf(ghost.time)}에 계획 넣기
              </div>
            )}
            {waiting ? (
              // What the day is waiting for stands on it already: pressed, it is given a name.
              <button
                className="day-first num"
                style={{ top: firstY }}
                onClick={() => ctx.open({ type: 'plan', startAt: firstAt })}
              >
                <i aria-hidden="true">
                  <Plus />
                </i>
                <span>
                  {timeOf(firstAt)} – {clockOf(firstAt + 3600000)} · 1시간
                </span>
                <b>{isToday ? '무엇부터 할까요?' : '이날은 무엇부터 할까요?'}</b>
                <span>눌러서 할 일과 시간을 정해요</span>
              </button>
            ) : (
              items.length === 0 && (
                <p className="day-empty" style={{ top: wordsY + 28 }}>
                  <b>
                    {search
                      ? `‘${search.trim()}’ 업무는 이날 없어요`
                      : isToday
                        ? '무엇부터 할까요?'
                        : day < today
                          ? '쉬어 간 날이에요'
                          : '아직 아무것도 안 잡은 날이에요'}
                  </b>
                  {search
                    ? ''
                    : day < today
                      ? '계획도 기록도 없어요. 깜빡한 게 있다면 위의 ‘기록 추가’로 넣어도 돼요.'
                      : '오른쪽에 할 일을 적으면 여기에 시간을 정할 수 있어요.'}
                </p>
              )
            )}
            {mark && (
              <div
                className={`day-now${mark.row ? ' in' : ''}`}
                style={{ top: nowAt, '--inset': `${inset}px` } as React.CSSProperties}
              >
                <time className="num">{timeOf(now)}</time>
                {!mark.row && <i />}
              </div>
            )}
          </div>
        )}
        {pill}
        {finished.length > 0 && (
          <section className="day-finished" aria-label="시간 계획 없이 끝낸 업무">
            <h2>시간 계획 없이 끝낸 업무</h2>
            {finished.map((task) => (
              <button key={task.id} onClick={() => ctx.selectTask(task)}>
                <b>{task.title}</b>
                <span>
                  {ctx.projectName(task)}
                  {task.completedAt ? '' : ' · 마감일 기준'}
                </span>
              </button>
            ))}
          </section>
        )}
        {records.length > 0 && (
          <section className="day-records" aria-label="집중 기록">
            <h2>
              집중 기록 <em className="num">{records.length}</em>
            </h2>
            {records.map((session) => {
              const task = taskOf(session.taskId),
                title = task?.title || '보관한 업무',
                step = stepLabel(task, session.stepId, session.stepTitle);
              return (
                <div key={session.id} className={`day-record${isLoose(task) ? ' unnamed' : ''}`}>
                  <button
                    className="open"
                    title={title}
                    onClick={(press) =>
                      isLoose(task)
                        ? ctx.nameTime([session.id], press.currentTarget)
                        : task && ctx.selectTask(task)
                    }
                    onContextMenu={(event) =>
                      isLoose(task)
                        ? unnamedMenu(event, session)
                        : task
                          ? taskMenu(event, task, recordEntries(session))
                          : ctx.menu(
                              event,
                              title,
                              recordEntries(session).filter((entry) => entry),
                            )
                    }
                  >
                    <time className="num">
                      {timeOf(session.startedAt)}–{timeOf(session.endedAt)}
                    </time>
                    <span>
                      <b>{title}</b>
                      <small>
                        {ctx.projectName(task) && `${ctx.projectName(task)} · `}
                        {session.mode === 'manual'
                          ? '직접 추가'
                          : session.mode === 'pomo'
                            ? '뽀모도로'
                            : '자율 측정'}
                        {step && ` · ${step}`}
                      </small>
                    </span>
                    <strong className="num">{duration(secondsInDay(session, day))}</strong>
                  </button>
                  <button
                    aria-label={`${title} ${timeOf(session.startedAt)} 집중 기록 수정`}
                    onClick={() => ctx.open({ type: 'editSession', session })}
                  >
                    수정
                  </button>
                  <button
                    aria-label={`${title} ${timeOf(session.startedAt)} 집중 기록 삭제`}
                    onClick={() => void removeSession(session)}
                  >
                    삭제
                  </button>
                </div>
              );
            })}
          </section>
        )}
      </div>
    </>
  );
}
