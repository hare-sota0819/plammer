import type { Carried, EventEdit, Plan } from './types';
import type { Ctx } from './ctx';
import { nextDay, type DayItem } from './day-items';
import { keepDraft } from './draft';
import { fieldsOf } from './item-fields';
import { dayKey, errors, fromDay, recordDay } from './utils';

/**
 * Moves a thing by whole days, as it is when it is dragged onto another one, and says so with the
 * way back. 'ask' when something about it has to be answered first: which days of a repeating
 * event are meant, whether its guests are told. Its card then opens with the new day filled in.
 */
export async function shiftItem(ctx: Ctx, item: DayItem, by: number): Promise<'' | 'ask'> {
  if (!by) return '';
  const command = <T>(name: string, payload: unknown) => window.focusdesk.command<T>(name, payload),
    { event, plan, task, kind } = item,
    { settings } = ctx.data;
  /** The same clock time so many days on, whatever the clocks do in between. */
  const later = (time: number) => {
    const date = new Date(time);
    date.setDate(date.getDate() + by);
    return date.getTime();
  };
  const tell = (day: string, words: string, undo: () => Promise<unknown>) => {
    const date = fromDay(day);
    ctx.point(item.id, day);
    ctx.toast(`${date.getMonth() + 1}월 ${date.getDate()}일로 옮겼어요.${words}`, {
      label: '되돌리기',
      run: () =>
        void undo().then(
          () => ctx.toast('원래대로 되돌렸어요.'),
          (problem) => ctx.toast(errors(problem)),
        ),
    });
  };
  try {
    if (event) {
      const at = (one: typeof event, move = (time: number) => time) =>
        one.allDay
          ? {
              allDay: true,
              start: dayKey(new Date(move(one.start))),
              end: dayKey(new Date(move(one.end - 1))),
            }
          : { allDay: false, start: move(one.start), end: move(one.end) };
      if (event.repeats || event.guests?.length) {
        const fields = fieldsOf(item, settings);
        keepDraft(`day:${item.id}`, fields, {
          ...fields,
          day1: nextDay(fields.day1, by),
          day2: nextDay(fields.day2, by),
        });
        return 'ask';
      }
      const result = await command<EventEdit>('google:edit', {
        id: event.id,
        was: event,
        ...at(event, later),
      });
      if (result.gone) ctx.toast('Google 캘린더에서 지워진 일정이에요.');
      else if (!result.event)
        ctx.toast('그 사이 Google에서 바뀐 일정이라 옮기지 않았어요. 지금 내용을 불러왔어요.');
      else {
        const now = result.event;
        tell(recordDay(now.start), '', async () => {
          const back = await command<EventEdit>('google:edit', {
            id: now.id,
            was: now,
            ...at(event),
          });
          if (!back.event) throw new Error('그 사이 Google에서 바뀌어서 되돌리지 않았어요.');
        });
      }
    } else if (plan) {
      const move = (startAt: number, endAt: number) =>
        command<Plan & Carried>('plan:move', { id: plan.id, startAt, endAt });
      const told = await move(later(plan.startAt), later(plan.endAt));
      tell(
        recordDay(told.startAt),
        told.googleError
          ? ` Google 캘린더의 일정은 바꾸지 못했어요. ${told.googleError}`
          : told.googleLater
            ? ' 인터넷이 이어지면 Google 캘린더도 맞출게요.'
            : '',
        () => move(plan.startAt, plan.endAt),
      );
    } else if (task) {
      const { id, title, projectId, notes, tags, dueDate, startDate } = task,
        write = (days: object) =>
          command('task:update', {
            id,
            title,
            projectId,
            notes,
            tags,
            dueDate,
            startDate,
            ...days,
          });
      const due = kind === 'due' ? nextDay(dueDate, by) : dueDate,
        start = kind === 'start' ? nextDay(startDate, by) : startDate;
      // A first day after the deadline, or a deadline before the first day, takes the other along.
      const days =
        start && due && start > due
          ? { dueDate: kind === 'due' ? due : start, startDate: kind === 'due' ? '' : start }
          : { dueDate: due, startDate: start };
      await write(days);
      tell(kind === 'due' ? due : start, '', () => write({}));
    } else if (kind === 'goal') {
      const { goalName: name, goalDate: date = '', goalEndDate: endDate = '' } = settings;
      const write = (days: object) => command('goal:update', { name, date, endDate, ...days });
      const first = nextDay(date, by);
      await write({ date: first, endDate: endDate && nextDay(endDate, by) });
      tell(first, '', () => write({}));
    }
  } catch (problem) {
    ctx.toast(errors(problem));
  }
  return '';
}
