import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { Ctx } from './ctx';
import {
  away,
  dayFocus,
  dayName,
  freeHour,
  soon,
  whenOf,
  whereOf,
  type DayBook,
  type DayItem,
} from './day-items';
import ItemEditor, { freshItem } from './ItemEditor';
import Mark from './Mark';
import { OVERLAY } from './overlay';
import { usePhone } from './phone';
import { isMac } from './platform';
import PhoneSheet from './PhoneSheet';
import { inboxId, span } from './utils';
import './day-card.css';

export type CardState = {
  day: string;
  /** What it stands beside: a square of the month, a thing on the day. */
  at: HTMLElement;
  /** The one thing that was pointed at or pressed. */
  item?: string;
  /** Pressed: it stays, and can be pressed itself. */
  held: boolean;
  /** Something was dropped there that has to be answered for first. */
  asks?: boolean;
  /** An event is to be made there: when it is, to begin with. */
  make?: { start: number; end: number; allDay?: boolean };
  /** Which card it is: the same thing opened again is opened afresh, as it is by then. */
  turn: number;
};
export type DayCards = {
  shown: CardState | null;
  /** The mouse has come to a day, or to one thing of it. */
  look: (at: HTMLElement, day: string, item?: string) => void;
  leave: () => void;
  /** It was pressed. */
  hold: (at: HTMLElement, day: string, item?: string, asks?: boolean) => void;
  /** A new event is to go there. */
  make: (at: HTMLElement, day: string, when: NonNullable<CardState['make']>) => void;
  close: () => void;
};

// How long the mouse rests on a day before it is told what is there. From one day to the next
// there is no wait: whoever has begun to look goes on looking.
const REST = 180,
  WARM = 320;

/** The one card over the window, whichever screen asks for it. */
export function useDayCards(): DayCards {
  const [shown, set] = useState<CardState | null>(null);
  const actions = useRef<Omit<DayCards, 'shown'>>(null);
  if (!actions.current) {
    let now: CardState | null = null,
      timer = 0,
      turn = 0,
      left = -Infinity;
    const show = (next: CardState | null) => {
      clearTimeout(timer);
      if (now && !next) left = performance.now();
      now = next;
      set(next);
    };
    actions.current = {
      look(at, day, item) {
        if (now?.held) return;
        clearTimeout(timer);
        if (now && now.at === at && now.day === day && now.item === item) return;
        const next = { at, day, item, held: false, turn: 0 };
        if (now || performance.now() - left < WARM) show(next);
        else timer = window.setTimeout(() => show(next), REST);
      },
      leave() {
        if (now?.held) return;
        clearTimeout(timer);
        timer = window.setTimeout(() => show(null), 90);
      },
      hold: (at, day, item, asks) => show({ at, day, item, asks, held: true, turn: ++turn }),
      make: (at, day, make) => show({ at, day, make, held: true, turn: ++turn }),
      close: () => show(null),
    };
  }
  return { shown, ...actions.current };
}

const EDGE = 8,
  GAP = 9;
type Side = 'right' | 'left' | 'below' | 'above';
/** Beside what it is about, on whichever side there is room, and over or under it where there is none. */
function beside(at: DOMRect, width: number, height: number, under = false) {
  const top = 36,
    bar = document.querySelector('.timer-bar')?.getBoundingClientRect().top ?? innerHeight,
    foot = Math.max(top + 200, Math.min(innerHeight, bar) - EDGE);
  const side: Side =
    !under && at.right + GAP + width <= innerWidth - EDGE
      ? 'right'
      : !under && at.left - GAP - width >= EDGE
        ? 'left'
        : at.bottom + GAP + height <= foot || at.top - GAP - height < top
          ? 'below'
          : 'above';
  const clamp = (value: number, low: number, high: number) =>
    Math.max(low, Math.min(high, Math.max(low, value)));
  if (side === 'right' || side === 'left') {
    const middle = at.top + Math.min(at.height, 44) / 2,
      y = clamp(middle - 34, top, foot - height);
    return {
      side,
      x: side === 'right' ? at.right + GAP : at.left - GAP - width,
      y,
      tip: clamp(middle - y, 18, height - 18),
    };
  }
  const middle = at.left + Math.min(at.width, 200) / 2,
    x = clamp(middle - width / 2, EDGE, innerWidth - EDGE - width),
    y = side === 'below' ? Math.min(at.bottom + GAP, foot - height) : at.top - GAP - height;
  return {
    // With no room under it either it lies over what it is about, and points at nothing.
    side: side === 'below' && y < at.bottom ? ('over' as const) : side,
    x,
    y,
    tip: clamp(middle - x, 18, width - 18),
  };
}

/**
 * What is on a day, beside the day. While the mouse passes over days it only shows, and moves
 * along; once a day is pressed it stays, and each thing in it can be opened and changed there.
 */
export default function DayCard({
  ctx,
  cards,
  book,
  openDay,
}: {
  ctx: Ctx;
  cards: DayCards;
  book: DayBook;
  openDay: (day: string) => void;
}) {
  const phone = usePhone();
  // It takes a moment to leave, and is drawn as it was until then.
  const [last, setLast] = useState<CardState | null>(null),
    shown = cards.shown || last,
    leaving = !cards.shown && !!last;
  useEffect(() => {
    if (cards.shown) return setLast(cards.shown);
    const timer = setTimeout(() => setLast(null), 120);
    return () => clearTimeout(timer);
  }, [cards.shown]);
  // Which thing is open in it: the one that was pressed, or one chosen from the day's list.
  const [open, setOpen] = useState<{ card: CardState; id: string; from: 'list' | 'day' } | null>(
    null,
  );
  const inside =
    shown?.held && open?.card === shown
      ? open
      : shown?.held && shown.item
        ? { card: shown, id: shown.item, from: 'day' as const }
        : null;
  // A thing whose day was changed elsewhere is still the thing that is open.
  const items = shown ? book.of(shown.day) : [],
    fresh = useMemo(
      () => shown?.make && freshItem(shown.make.start, shown.make.end, shown.make.allDay),
      [shown?.make],
    ),
    item =
      fresh ||
      (inside?.id ? items.find((one) => one.id === inside.id) || book.find(inside.id) : undefined);
  const view = item ? item.id : 'list';

  const box = useRef<HTMLDivElement>(null),
    frame = useRef<HTMLDivElement>(null),
    page = useRef<HTMLDivElement>(null),
    before = useRef<{ card: CardState; view: string; x: number; y: number } | null>(null);
  const fit = () => {
    const card = box.current;
    if (!card || !shown || !page.current || !frame.current) return;
    if (!shown.at.isConnected) return cards.close();
    const width = card.offsetWidth,
      room = innerHeight - 36 - EDGE - 40,
      height = Math.min(page.current.offsetHeight, room),
      // Of days in a row the next one stays in sight.
      spot = beside(
        shown.at.getBoundingClientRect(),
        width,
        height,
        shown.at.dataset.cardAt === 'under',
      );
    frame.current.style.height = `${height}px`;
    card.style.transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px)`;
    card.style.setProperty('--tip', `${Math.round(spot.tip)}px`);
    card.dataset.side = spot.side;
    return spot;
  };
  useLayoutEffect(() => {
    const spot = fit(),
      card = box.current;
    if (!spot || !card || !shown) return;
    const old = before.current;
    before.current = { card: shown, view, x: spot.x, y: spot.y };
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!old) {
      // It is first drawn where it belongs, then slides from there on.
      requestAnimationFrame(() => (card.dataset.live = ''));
      return;
    }
    if (still || (old.card.day === shown.day && old.view === view)) return;
    // What is new comes in from the side it lies on.
    const deeper = old.card.day === shown.day,
      dx = deeper ? (view === 'list' ? -1 : 1) : Math.sign(Math.round(spot.x - old.x)),
      dy = deeper || dx ? 0 : Math.sign(spot.y - old.y);
    page.current?.animate(
      [{ opacity: 0.15, transform: `translate(${dx * 12}px, ${dy * 8}px)` }, {}],
      { duration: 170, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
  });
  useEffect(() => {
    if (!shown) before.current = null;
  }, [shown]);
  const held = !!cards.shown?.held;
  const latest = useRef({ fit, back: () => {} });
  const back = () => {
    if (inside?.from === 'list') setOpen(null);
    else {
      const { at } = shown!;
      cards.close();
      (at.matches('button') ? at : at.querySelector<HTMLElement>('button'))?.focus({
        preventScroll: true,
      });
    }
  };
  latest.current = { fit, back };
  useEffect(() => {
    if (!shown || phone) return;
    const moved = (event: Event) => {
      if (box.current?.contains(event.target as Node)) return;
      if (held) latest.current.fit();
      else cards.close();
    };
    const resized = () => latest.current.fit();
    document.addEventListener('scroll', moved, true);
    window.addEventListener('resize', resized);
    return () => {
      document.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', resized);
    };
  }, [shown, held, phone]);
  useEffect(() => {
    if (!held || phone) return;
    // Something in it may have asked for the caret already.
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      const target = event.target as Element | null;
      // Its own lists and menus lie over it, and another day pressed takes the card along.
      if (!target?.closest?.(`.day-card, [${OVERLAY}], [data-card-at], .toast`)) cards.close();
    };
    const key = (event: KeyboardEvent) => {
      const typing = (event.target as Element).matches?.('input, textarea, select');
      if ((event.key === 'Delete' || event.key === 'Backspace') && !typing) {
        box.current?.querySelector<HTMLElement>('[data-delete]')?.click();
        return;
      }
      // What is open over it is put away first.
      if (event.key !== 'Escape' || document.querySelector('.time-list, .float, select:open'))
        return;
      event.preventDefault();
      event.stopPropagation();
      latest.current.back();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [held, phone]);

  if (!shown || (phone && !shown.held)) return null;
  const content = item ? (
    <>
      {!fresh && (inside!.from === 'list' || items.length > 1) && (
        <button
          type="button"
          className="card-back"
          onClick={() => {
            if (inside!.from === 'list') setOpen(null);
            else cards.hold(shown.at, shown.day);
          }}
        >
          <ChevronLeft size={15} aria-hidden="true" />
          {dayName(shown.day)}
        </button>
      )}
      <ItemEditor
        key={`${item.id} ${shown.turn}`}
        ctx={ctx}
        item={item}
        day={shown.day}
        book={book}
        asks={shown.asks && inside?.from === 'day'}
        onLeave={cards.close}
        onDone={(id, day) => {
          if (id) {
            cards.close();
            ctx.point(id, day);
          } else if (inside?.from === 'list') setOpen(null);
          else cards.close();
        }}
      />
    </>
  ) : (
    <DayList
      ctx={ctx}
      day={shown.day}
      items={items}
      held={shown.held}
      lit={shown.held ? undefined : shown.item}
      onOpen={(id) => setOpen({ card: shown, id, from: 'list' })}
      onMake={(start, end) => cards.make(shown.at, shown.day, { start, end })}
      openDay={() => {
        cards.close();
        openDay(shown.day);
      }}
      onLeave={cards.close}
    />
  );
  if (phone)
    return (
      <PhoneSheet label={dayName(shown.day)} className="day-sheet" onClose={cards.close}>
        {content}
      </PhoneSheet>
    );
  return (
    <div
      ref={box}
      className={`day-card${shown.held ? ' held' : ''}${leaving ? ' leaving' : ''}`}
      role={shown.held ? 'dialog' : undefined}
      aria-label={dayName(shown.day)}
      aria-hidden={shown.held ? undefined : true}
      tabIndex={-1}
      {...(held ? { [OVERLAY]: '' } : {})}
    >
      <i className="card-tip" aria-hidden="true" />
      <div className="card-frame" ref={frame}>
        <div className="card-page" ref={page} key={shown.held ? 'held' : 'look'}>
          {content}
        </div>
      </div>
    </div>
  );
}

// How many things a passing look lists; the rest are only counted.
const GLANCE = 7;

/** The day itself: its things in their order, and what its time went to. */
function DayList({
  ctx,
  day,
  items,
  held,
  lit,
  onOpen,
  onMake,
  openDay,
  onLeave,
}: {
  ctx: Ctx;
  day: string;
  items: DayItem[];
  held: boolean;
  /** The one the mouse is on. */
  lit?: string;
  onOpen: (id: string) => void;
  onMake: (start: number, end: number) => void;
  openDay: () => void;
  onLeave: () => void;
}) {
  const { data, now, today } = ctx,
    focus = dayFocus(data, day, now),
    total = focus.reduce((sum, one) => sum + one.seconds, 0),
    shown = held ? items : items.slice(0, GLANCE),
    phone = usePhone();
  const next = day === today ? items.find((item) => soon(item, now)) : undefined;
  return (
    <div className="card-day">
      <header>
        <h3>{dayName(day)}</h3>
        <span className="num">{away(day, today)}</span>
      </header>
      {items.length > 0 ? (
        <ul className="card-rows">
          {shown.map((item) => {
            const where = whereOf(item, data);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={`card-row${item.done ? ' done' : ''}${item.ahead ? ' ahead' : ''}${lit === item.id ? ' lit' : ''}`}
                  tabIndex={held ? 0 : -1}
                  onClick={() => onOpen(item.id)}
                >
                  <Mark item={item} data={data} />
                  <span>
                    <b>{item.label}</b>
                    <small className="num">
                      {whenOf(item, day)}
                      {where && ` · ${where}`}
                    </small>
                  </span>
                  {item === next && (
                    <em className={`num${soon(item, now) === '지금' ? ' now' : ''}`}>
                      {soon(item, now)}
                    </em>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        !total && (
          <p className="card-none">
            {day < today ? '아무것도 없던 날이에요.' : '아직 비어 있어요.'}
          </p>
        )
      )}
      {items.length > shown.length && (
        <p className="card-more num">외 {items.length - shown.length}개</p>
      )}
      {total > 0 && (
        <section className="card-focus">
          <p>
            집중 <b className="num">{total < 60 ? '1분 미만' : span(total)}</b>
          </p>
          <div className="focus-line" aria-hidden="true">
            {focus.map((one) => (
              <i
                key={one.id}
                className="pc"
                style={{ '--pc': one.color || '#8a8a88', flexGrow: one.seconds } as CSSProperties}
              />
            ))}
          </div>
          {focus.slice(0, 3).map((one) => (
            <p key={one.id} className={`focus-task${one.unnamed ? ' unnamed' : ''}`}>
              <span>{one.title}</span>
              <span className="num">{one.seconds < 60 ? '1분 미만' : span(one.seconds)}</span>
            </p>
          ))}
        </section>
      )}
      {held && (
        <footer>
          <button
            type="button"
            onClick={() => {
              const start = freeHour(items, day, now, today);
              onMake(start, start + 3600000);
            }}
          >
            <Plus size={phone ? 18 : 14} aria-hidden="true" />
            일정
          </button>
          {!isMac && (
            <button
              type="button"
              onClick={() => {
                onLeave();
                ctx.open({ type: 'plan', startAt: freeHour(items, day, now, today) });
              }}
            >
              <Plus size={phone ? 18 : 14} aria-hidden="true" />
              계획
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onLeave();
              ctx.open({ type: 'task', projectId: inboxOrFirst(ctx), dueDate: day });
            }}
          >
            <Plus size={phone ? 18 : 14} aria-hidden="true" />
            마감
          </button>
          <button type="button" className="go" onClick={openDay}>
            하루 보기
            <ChevronRight size={phone ? 18 : 14} aria-hidden="true" />
          </button>
        </footer>
      )}
    </div>
  );
}
const inboxOrFirst = ({ data }: Ctx) =>
  data.projects.find((project) => !project.archived && !project.isInbox)?.id ||
  inboxId(data.projects);
