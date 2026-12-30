import type { CalendarEvent, Carried, EventEdit, Plan } from './types';
import type { Ctx } from './ctx';
import { dayName, nextDay, type DayItem } from './day-items';
import { keepDraft } from './draft';
import { fieldsOf, seriesOf, timesOf } from './item-fields';
import { movePlan } from './item-menu';
import { linkOf } from './subjects';
import { after, dayKey, errors, fromDay, recordDay, span, timeOf } from './utils';

const command = <T>(name: string, payload: unknown) => window.focusdesk.command<T>(name, payload);
type Undone = { undo?: number };
const dayText = (day: string) => {
  const date = fromDay(day);
  return `${date.getMonth() + 1}월 ${date.getDate()}일`;
};
/** Where something with hours, or whole days, is to be: both ends in milliseconds. */
export type Place = { allDay: boolean; start: number; end: number };
/** The same as Google and the app take it: whole days by their first and last. */
const timesFor = ({ allDay, start, end }: Place) =>
  allDay
    ? { allDay, start: dayKey(new Date(start)), end: dayKey(new Date(end - 1)) }
    : { allDay, start, end };

/**
 * Puts an event or a plan at another time, as it is when it is dragged there, and says so with the
 * way back. 'ask' when something about it has to be answered first: which days of a repeating one
 * are meant, whether its guests are told. Its card then opens with the new time filled in.
 * With `copy` it stays where it is and one like it is put there.
 */
export async function putItem(
  ctx: Ctx,
  item: DayItem,
  to: Place,
  { copy = false, timed = false } = {},
): Promise<'' | 'ask'> {
  const { event, plan } = item,
    day = to.allDay ? dayKey(new Date(to.start)) : recordDay(to.start),
    where = `${dayText(day)}${timed && !to.allDay ? ` ${timeOf(to.start)}` : ''}`,
    said = `${where}${timed && !to.allDay ? '으로' : '로'} ${copy ? '복제했어요.' : '옮겼어요.'}`;
  const from = event && { allDay: event.allDay, start: event.start, end: event.end };
  const length = to.end - to.start,
    old = event ? event.end - event.start : plan ? plan.endAt - plan.startAt : length;
  // Only its end was moved: that is not going anywhere.
  const words =
    !copy && to.start === (event?.start ?? plan?.startAt) && length !== old
      ? '길이를 바꿨어요.'
      : said;
  try {
    if (event && copy) {
      const made = await command<CalendarEvent & Undone & { event?: CalendarEvent }>('event:add', {
        title: event.title,
        place: event.place || '',
        notes: event.notes || '',
        alert: event.alert ?? null,
        color: event.ownColor || '',
        projectId: linkOf(ctx.data, event),
        calendarId: event.calendarId || '',
        ...timesFor(to),
      });
      ctx.point(made.event?.id || `own:${made.id}`, day);
      if (!made.event) ctx.undoable(words, made.undo);
      else
        ctx.toast(words, {
          label: '되돌리기',
          run: () => void ctx.run('event:delete', { id: made.event!.id, notify: false }),
        });
    } else if (event) {
      if (event.repeats || event.guests?.length) {
        const fields = fieldsOf(item, ctx.data);
        keepDraft(`day:${item.id}`, fields, {
          ...fields,
          allDay: to.allDay,
          ...timesOf(to.start, to.end, to.allDay),
        });
        return 'ask';
      }
      const result = await command<EventEdit>('event:edit', {
        id: event.id,
        was: event,
        ...timesFor(to),
      });
      if (result.gone) ctx.toast('Google 캘린더에서 지워진 일정이에요.');
      else if (!result.event)
        ctx.toast('그 사이 Google에서 바뀐 일정이라 옮기지 않았어요. 지금 내용을 불러왔어요.');
      else if (event.id.startsWith('own:')) {
        ctx.point(event.id, day);
        ctx.undoable(words, result.undo);
      } else {
        const now = result.event as CalendarEvent;
        ctx.point(now.id, day);
        ctx.toast(words, {
          label: '되돌리기',
          run: () =>
            void command<EventEdit>('event:edit', { id: now.id, was: now, ...timesFor(from!) })
              .then((back) => {
                if (!back.event) throw new Error('그 사이 Google에서 바뀌어서 되돌리지 않았어요.');
                ctx.toast('원래대로 되돌렸어요.');
              })
              .catch((problem) => ctx.toast(errors(problem))),
        });
      }
    } else if (plan) {
      const times = { id: plan.id, startAt: to.start, endAt: to.end };
      if (!copy && seriesOf(plan.seriesId, ctx.data)) {
        const fields = fieldsOf(item, ctx.data);
        keepDraft(`day:${item.id}`, fields, {
          ...fields,
          ...timesOf(to.start, to.end, false),
        });
        return 'ask';
      }
      const told = await command<Plan & Carried & Undone>(copy ? 'plan:copy' : 'plan:move', times);
      ctx.point(copy ? `plan:${told.id}` : item.id, day);
      ctx.undoable(
        words +
          (told.googleError
            ? ` Google 캘린더의 일정은 바꾸지 못했어요. ${told.googleError}`
            : told.googleLater
              ? ' 인터넷이 이어지면 Google 캘린더도 맞출게요.'
              : ''),
        told.undo,
      );
    }
  } catch (problem) {
    ctx.toast(errors(problem));
  }
  return '';
}

/**
 * Puts a plan or an event of a day at other hours, or on another day with `to.day`. What has to be
 * answered first about an event is asked in its card, beside `at`.
 */
export async function placeItem(
  ctx: Ctx,
  { plan, event }: { plan?: Plan; event?: CalendarEvent },
  to: { start: number; end: number; day?: string; longer?: boolean },
  at: HTMLElement | null,
) {
  if (plan)
    return void (await movePlan(
      ctx,
      plan,
      { startAt: to.start, endAt: to.end },
      to.day
        ? `계획을 ${dayName(to.day)}로 옮겼어요.`
        : to.longer
          ? `계획을 ${after(span((to.end - to.start) / 1000), '으로', '로')} 바꿨어요.`
          : `계획을 ${after(timeOf(to.start), '으로', '로')} 옮겼어요.`,
    ));
  const item = event && ctx.book.find(event.id);
  if (!item) return;
  const asks = await putItem(
    ctx,
    item,
    { allDay: false, start: to.start, end: to.end },
    { timed: !to.day },
  );
  if (asks && at?.isConnected) ctx.cards.hold(at, recordDay(to.start), item.id, true);
}

/** Moves a thing by whole days, as it is when it is dragged onto another one in the month. */
export async function shiftItem(
  ctx: Ctx,
  item: DayItem,
  by: number,
  copy = false,
): Promise<'' | 'ask'> {
  if (!by) return '';
  const { event, plan, task, kind, goal } = item;
  /** The same clock time so many days on, whatever the clocks do in between. */
  const later = (time: number) => {
    const date = new Date(time);
    date.setDate(date.getDate() + by);
    return date.getTime();
  };
  if (event)
    return putItem(
      ctx,
      item,
      { allDay: event.allDay, start: later(event.start), end: later(event.end) },
      { copy },
    );
  if (plan)
    return putItem(
      ctx,
      item,
      { allDay: false, start: later(plan.startAt), end: later(plan.endAt) },
      { copy },
    );
  try {
    if (task) {
      const { id, title, projectId, notes, tags, dueDate, startDate, dueTime } = task;
      const due = kind === 'due' ? nextDay(dueDate, by) : dueDate,
        start = kind === 'start' ? nextDay(startDate, by) : startDate;
      // A first day after the deadline, or a deadline before the first day, takes the other along.
      const days =
        start && due && start > due
          ? { dueDate: kind === 'due' ? due : start, startDate: kind === 'due' ? '' : start }
          : { dueDate: due, startDate: start };
      const { undo } = await command<Undone>('task:update', {
        id,
        title,
        projectId,
        notes,
        tags,
        dueTime,
        ...days,
      });
      const day = kind === 'due' ? due : start;
      ctx.point(item.id, day);
      ctx.undoable(`${dayText(day)}로 옮겼어요.`, undo);
    } else if (goal) {
      const first = nextDay(goal.date, by);
      const { undo } = await command<Undone>('goal:save', {
        id: goal.id,
        name: goal.name,
        date: first,
        endDate: goal.endDate && nextDay(goal.endDate, by),
      });
      ctx.point(item.id, first);
      ctx.undoable(`${dayText(first)}로 옮겼어요.`, undo);
    }
  } catch (problem) {
    ctx.toast(errors(problem));
  }
  return '';
}
