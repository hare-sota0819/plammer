import type { MouseEvent } from 'react';
import type { Ctx } from './ctx';
import type { MenuEntry } from './ContextMenu';
import type { DayItem } from './day-items';
import type { Carried, EventEdit, Plan } from './types';
import { fieldsOf, seriesOf } from './item-fields';
import { errors } from './utils';
import { planDone } from './day-items';

/** What a right-click on a thing of the calendar offers. What needs an answer opens its card. */
export function itemMenu(ctx: Ctx, item: DayItem, day: string, open: () => void) {
  return (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const { plan, task, event: at } = item,
      held = at && at.held !== '',
      series = plan && seriesOf(plan.seriesId, ctx.data);
    const items: MenuEntry[] = [{ label: '열기', onSelect: open }];
    if (plan && task) {
      const done = planDone(ctx.data, plan, task);
      items.push(
        {
          label: done ? '완료 취소' : '완료',
          onSelect: () => ctx.finish(task, !done, plan),
        },
        {
          label: '계획 복제',
          onSelect: () =>
            ctx.open({
              type: 'plan',
              taskId: plan.taskId,
              startAt: plan.startAt,
              minutes: Math.round((plan.endAt - plan.startAt) / 60000),
            }),
        },
        null,
        {
          label: '계획 삭제',
          danger: true,
          onSelect: series ? open : () => void dropPlan(ctx, plan),
        },
      );
    } else if (at && !held) {
      items.push(
        {
          label: '일정 복제',
          onSelect: () =>
            ctx.open({
              type: 'event',
              like: { ...fieldsOf(item, ctx.data), ...(at.repeat ? {} : { repeat: '' }) },
            }),
        },
        null,
        {
          label: '일정 삭제',
          danger: true,
          onSelect: at.repeats || at.guests?.length ? open : () => void dropEvent(ctx, at.id),
        },
      );
    } else if (task && !item.past)
      items.push(
        {
          label: task.completed ? '완료 취소' : '업무 완료',
          onSelect: () => ctx.finish(task, !task.completed),
        },
        { label: '업무 수정', onSelect: () => ctx.open({ type: 'task', task }) },
      );
    ctx.menu(event, item.label, items);
  };
}
/** Takes away a plan that is by itself. */
export async function dropPlan(ctx: Ctx, plan: Plan) {
  const told = await ctx.run<(Carried & { undo?: number }) | null>('plan:delete', { id: plan.id });
  if (told === undefined) return;
  ctx.undoable(
    `계획을 삭제했어요.${told?.googleError ? ` Google 캘린더의 일정은 삭제하지 못했어요. ${told.googleError}` : ''}`,
    told?.undo,
  );
}
/** Takes away an event that does not repeat and has no guests. */
export async function dropEvent(ctx: Ctx, id: string) {
  try {
    const result = await window.focusdesk.command<EventEdit>('event:delete', { id });
    if (result?.held)
      ctx.toast('일정을 삭제했어요.', {
        label: '되돌리기',
        run: () => void ctx.run('event:keep', { held: result.held }),
      });
    else ctx.undoable('일정을 삭제했어요.', result?.undo);
  } catch (problem) {
    ctx.toast(errors(problem));
  }
}
