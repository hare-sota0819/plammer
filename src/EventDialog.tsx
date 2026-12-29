import { useEffect, useMemo } from 'react';
import type { Ctx } from './ctx';
import type { DialogState, Plan } from './types';
import type { DayBook } from './day-items';
import ItemEditor, { freshItem } from './ItemEditor';
import { Modal } from './ui';
import { fromDay, recordDay } from './utils';

/** A new event in a window of its own, for wherever there is no day to stand it beside. */
export default function EventDialog({
  ctx,
  book,
  ask,
  close,
}: {
  ctx: Ctx;
  book: DayBook;
  ask: Extract<DialogState, { type: 'event' }>;
  close: () => void;
}) {
  const { like, title } = ask;
  const item = useMemo(() => {
    if (like?.day1) {
      const at = (day: string, time: string) =>
        like.allDay ? fromDay(day).getTime() : new Date(`${day}T${time}`).getTime();
      return freshItem(
        at(like.day1, like.time1),
        at(like.day2 || like.day1, like.time2) + (like.allDay ? 86400000 : 0),
        like.allDay,
      );
    }
    const start = ask.start ?? fromDay(ctx.day).getTime() + 9 * 3600000;
    return freshItem(start, ask.end ?? start + 3600000, ask.allDay);
  }, []);
  return (
    <Modal title="새 일정" className="event-modal" onClose={close}>
      <ItemEditor
        ctx={ctx}
        item={item}
        like={like || (title ? { title } : undefined)}
        day={item.days ? item.days[0] : recordDay(item.at!)}
        book={book}
        onDone={(id, day) => {
          close();
          if (id) ctx.point(id, day);
        }}
        onLeave={close}
        close={close}
      />
    </Modal>
  );
}

/** A plan there is already, open in a window: what a day's own card shows, where there is no card. */
export function PlanDialog({
  ctx,
  book,
  plan,
  close,
}: {
  ctx: Ctx;
  book: DayBook;
  plan: Plan;
  close: () => void;
}) {
  // As it is now, in case it has been moved since the button for it was drawn.
  const item = book.find(`plan:${plan.id}`);
  useEffect(() => {
    if (!item) close();
  }, [!item]);
  if (!item) return null;
  return (
    <Modal title="시간 계획" className="event-modal" onClose={close}>
      <ItemEditor
        ctx={ctx}
        item={item}
        day={recordDay(item.at!)}
        book={book}
        onDone={(id, day) => {
          close();
          if (id) ctx.point(id, day);
        }}
        onLeave={close}
        close={close}
      />
    </Modal>
  );
}
