import { useRef, useState, type PointerEvent } from 'react';
import { nextDay, type DayItem } from './day-items';
import { daysBetween } from './utils';

/**
 * Taking a thing of the month to another day. It is lifted off its square after a few pixels, a
 * copy of it goes along with the mouse, and the day under it is marked. A finger scrolls the page
 * and changes days in the thing's own card instead.
 */
export function useMonthDrag({
  allowed,
  begin,
  drop,
}: {
  /** Why it cannot be taken anywhere, or '' when it can. */
  allowed: (item: DayItem) => string;
  begin: () => void;
  /** Let go over another day; `refused` says why it may not go, `copy` that Alt was held. */
  drop: (item: DayItem, from: string, to: string, refused: string, copy: boolean) => void;
}) {
  const [carried, setCarried] = useState<{
    id: string;
    /** The first and last day it would lie on; none while it is where it was, or may not go. */
    to: [first: string, last: string] | null;
  } | null>(null);
  // The press that ends a drag is not a press on what lies under it.
  const dragged = useRef(false);
  const grab = (event: PointerEvent<HTMLElement>, item: DayItem, from: string) => {
    dragged.current = false;
    if (event.button || event.pointerType === 'touch') return;
    const row = event.currentTarget,
      box = row.getBoundingClientRect(),
      start = { x: event.clientX, y: event.clientY },
      refused = allowed(item);
    let ghost: HTMLElement | null = null,
      over = from;
    const move = (next: globalThis.PointerEvent) => {
      const dx = next.clientX - start.x,
        dy = next.clientY - start.y;
      if (!ghost) {
        if (Math.hypot(dx, dy) < 5) return;
        begin();
        dragged.current = true;
        ghost = row.cloneNode(true) as HTMLElement;
        ghost.className += ` month-ghost${refused ? ' refused' : ''}`;
        ghost.removeAttribute('id');
        Object.assign(ghost.style, {
          left: `${box.left}px`,
          top: `${box.top}px`,
          width: `${Math.max(box.width, 72)}px`,
        });
        (row.closest('.month-view') || document.body).append(ghost);
        ghost.style.setProperty('--pc', row.style.getPropertyValue('--pc'));
        document.documentElement.classList.add(refused ? 'refusing' : 'carrying');
      }
      ghost.style.transform = `translate(${dx}px, ${dy}px)`;
      const cell = document
        .elementsFromPoint(next.clientX, next.clientY)
        .find((one) => one instanceof HTMLElement && one.dataset.day && one.matches('.month-day'));
      over = (cell as HTMLElement | undefined)?.dataset.day || from;
      const by = daysBetween(from, over),
        [first, last] = item.days || [from, from];
      setCarried({
        id: item.id,
        to: refused || !by ? null : [nextDay(first, by), nextDay(last, by)],
      });
    };
    const end = (last: Event) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', key, true);
      document.documentElement.classList.remove('carrying', 'refusing');
      setCarried(null);
      if (!ghost) return;
      const gone = ghost;
      const landed = last.type === 'pointerup' && over !== from;
      // Let go where it may not stay, it goes back to where it was.
      if (!landed || refused)
        gone.animate([{}, { transform: 'none' }], {
          duration: 180,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        }).onfinish = () => gone.remove();
      else gone.remove();
      setTimeout(() => gone.remove(), 400);
      if (landed) drop(item, from, over, refused, (last as globalThis.PointerEvent).altKey);
    };
    const key = (press: KeyboardEvent) => {
      if (press.key !== 'Escape') return;
      press.preventDefault();
      press.stopPropagation();
      end(press);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', key, true);
  };
  return { carried, grab, dragged };
}
