import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import type { Ctx } from './ctx';
import { long, type DayLine } from './day-layout';
import type { Item } from './DayView';
import { movePlan } from './item-menu';
import { after, span, timeOf } from './utils';

const MINUTE = 60000,
  STEP = 5 * MINUTE,
  // A folded hour is dropped on in steps that a hand can still tell apart.
  STEPS = [5, 10, 15, 30, 60].map((minutes) => minutes * MINUTE),
  APART = 3,
  // This far before a press is taken for carrying.
  SLOP = 4,
  // The scroller's edge where carrying on scrolls it.
  EDGE = 48;

export type Carry = {
  key: string;
  /** Its end is being drawn out, instead of all of it being moved. */
  end: boolean;
  from: number;
  to: number;
  /** Let go: it stays there until the store says so too. */
  dropped?: boolean;
};

/**
 * Taking a plan by its capsule with the mouse and putting it at another time, or drawing its lower
 * end to make it longer or shorter. A carried capsule rides with the pointer while the day under
 * it stands still, and lands at the time its top is beside. `carry` is where it would be. Escape
 * puts it back.
 */
export function useCarry({
  scroller,
  range,
  line,
  ctx,
}: {
  scroller: RefObject<HTMLElement | null>;
  range: { start: number; end: number };
  /** The day as it is laid out. */
  line: RefObject<DayLine | null>;
  ctx: Ctx;
}) {
  const [carry, setCarry] = useState<Carry | null>(null);
  const ghost = useRef<HTMLDivElement>(null),
    /** The capsule as it was taken, and where in it the pointer has it. */
    taken = useRef<{ cap: HTMLElement; style: string; x: number; y: number } | null>(null),
    pointer = useRef({ x: 0, y: 0 }),
    stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);

  const place = () => {
    const { x, y } = pointer.current,
      { x: dx, y: dy } = taken.current ?? { x: -18, y: 0 };
    if (ghost.current) ghost.current.style.transform = `translate(${x - dx}px, ${y - dy}px)`;
  };
  const grab = (event: ReactPointerEvent<HTMLElement>, item: Item, end: boolean) => {
    const plan = item.plan,
      row = event.currentTarget.closest<HTMLElement>('.day-item'),
      cap = row?.querySelector<HTMLElement>('.day-cap'),
      page = row?.parentElement;
    if (event.button !== 0 || event.pointerType === 'touch' || !plan || (carry && !carry.dropped))
      return;
    if (!row || !cap || !page) return;
    event.stopPropagation();
    const from = { x: event.clientX, y: event.clientY },
      held = cap.getBoundingClientRect(),
      hold = { x: from.x - held.left, y: from.y - held.top },
      box = [scroller.current, scroller.current?.closest<HTMLElement>('.main-content')].find(
        (el) =>
          el &&
          el.scrollHeight > el.clientHeight + 1 &&
          getComputedStyle(el).overflowY !== 'visible',
      ),
      length = item.end - item.start,
      top = row.offsetTop;
    let now: Carry | null = null,
      frame = 0;
    const update = () => {
      // Where its top is on the day, which may have been scrolled under it.
      const y = pointer.current.y - hold.y - page.getBoundingClientRect().top;
      if (end) {
        // Past two hours a capsule grows slower, so its steps are longer.
        const time = long(held.height + y - top),
          step = time > 120 * MINUTE ? 2 * STEP : STEP,
          to = item.start + Math.round(time / step) * step;
        now = {
          key: item.key,
          end,
          from: item.start,
          to: Math.min(range.end, Math.max(item.start + STEP, to)),
        };
      } else {
        const day = line.current!,
          pace = Math.max(1, (day.time(y + 4) - day.time(y - 4)) / 8),
          step = STEPS.find((ms) => ms / pace >= APART) ?? STEPS.at(-1)!,
          start = Math.abs(y - top) < SLOP ? item.start : Math.round(day.time(y) / step) * step,
          kept = Math.min(range.end - length, Math.max(range.start, start));
        now = { key: item.key, end, from: kept, to: kept + length };
      }
      const next = now;
      setCarry((old) =>
        old && !old.dropped && old.from === next.from && old.to === next.to ? old : next,
      );
      place();
    };
    const roll = () => {
      frame = 0;
      if (!box || !now) return;
      const { top, bottom } = box.getBoundingClientRect(),
        y = pointer.current.y,
        // Only on the way to an edge: one taken near it does not run off at once.
        speed =
          y < Math.min(top + EDGE, from.y)
            ? y - top - EDGE
            : y > Math.max(bottom - EDGE, from.y)
              ? y - bottom + EDGE
              : 0;
      if (!speed) return;
      box.scrollTop += speed * 0.18;
      update();
      frame = requestAnimationFrame(roll);
    };
    const move = (next: PointerEvent) => {
      pointer.current = { x: next.clientX, y: next.clientY };
      if (!now && Math.hypot(next.clientX - from.x, next.clientY - from.y) < SLOP) return;
      if (!now) {
        taken.current = end
          ? null
          : { cap: cap.cloneNode(true) as HTMLElement, style: row.style.cssText, ...hold };
        document.documentElement.classList.add(end ? 'drawing-out' : 'carrying');
      }
      update();
      frame ||= requestAnimationFrame(roll);
    };
    // The press that carried something is not also a click on it.
    const swallow = (click: MouseEvent) => {
      click.stopPropagation();
      click.preventDefault();
    };
    const finish = (keep: boolean) => {
      stop.current = undefined;
      cancelAnimationFrame(frame);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
      removeEventListener('keydown', key, true);
      document.documentElement.classList.remove('carrying', 'drawing-out');
      if (!now) return;
      addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', swallow, true), 0);
      const to = now;
      if (!keep || (to.from === item.start && to.to === item.end)) return setCarry(null);
      // The others make room for it, and are seen doing so.
      document.documentElement.classList.add('settling');
      setTimeout(() => document.documentElement.classList.remove('settling'), 400);
      const dropped = { ...to, dropped: true };
      setCarry(dropped);
      // By then something may have been taken again, and that is not to be let go of.
      void movePlan(
        ctx,
        plan,
        { startAt: to.from, endAt: to.to },
        end
          ? `계획을 ${after(span((to.to - to.from) / 1000), '으로', '로')} 바꿨어요.`
          : `계획을 ${after(timeOf(to.from), '으로', '로')} 옮겼어요.`,
      ).finally(() =>
        setCarry((old) => (old === dropped ? null : old)),
      );
    };
    const up = () => finish(true),
      cancel = () => finish(false),
      key = (next: KeyboardEvent) => {
        if (next.key !== 'Escape') return;
        next.stopPropagation();
        finish(false);
      };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    addEventListener('keydown', key, true);
    stop.current = cancel;
  };
  const riding = carry && !carry.dropped,
    held = taken.current;
  return {
    carry,
    grab,
    pill:
      riding &&
      createPortal(
        <div
          className="day-ride"
          ref={(element) => {
            ghost.current = element;
            place();
          }}
        >
          {!carry.end && held && (
            <div
              className="pc"
              ref={(element) => {
                element?.setAttribute('style', held.style);
                element?.replaceChildren(held.cap);
              }}
            />
          )}
          <p className="day-pill num" style={{ top: held && !carry.end ? held.y : -14 }}>
            <b>
              {timeOf(carry.from)} – {timeOf(carry.to)}
            </b>
            {carry.end && ` ${span((carry.to - carry.from) / 1000)}`}
          </p>
        </div>,
        document.querySelector('.desktop-app') ?? document.body,
      ),
  };
}
