import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import type { Ctx } from './ctx';
import { colourOf, whenOf, type DayBook, type DayItem } from './day-items';
import { itemMenu } from './item-menu';
import { isLoose, projectIn, taskIn } from './subjects';
import { putItem, shiftItem } from './item-move';
import Mark from './Mark';
import { useMonthDrag } from './month-drag';
import { usePhone } from './phone';
import {
  dayRange,
  daysBetween,
  fromDay,
  getDayStartHour,
  hm,
  secondsInDay,
  segments,
  span,
  timeOf,
} from './utils';
import './week.css';

const MINUTE = 60000,
  HOUR = 60 * MINUTE,
  /** How high an hour is, in pixels: four lines of text, as the calendars people know have it. */
  TALL = 52,
  STEP = 15 * MINUTE,
  LEAST = 20,
  SLOP = 4,
  EDGE = 40;
const NAMES = '일월화수목금토';
const pc = (color: string) => ({ '--pc': color || '#8a8a88' }) as CSSProperties;

type Block = { item: DayItem; from: number; to: number; lane: number; lanes: number };
/** Things at the same time stand side by side, each as wide as the crowd lets it be. */
function sideBySide(items: DayItem[], start: number, end: number): Block[] {
  const blocks = items.map((item) => ({
      item,
      from: Math.max(start, item.at!),
      to: Math.min(end, Math.max(item.to!, item.at! + 20 * MINUTE)),
      lane: 0,
      lanes: 1,
    })),
    out: Block[] = [];
  blocks.sort((a, b) => a.from - b.from || b.to - a.to);
  let crowd: Block[] = [],
    until = -Infinity;
  const settle = () => {
    const lanes = Math.max(1, ...crowd.map((block) => block.lane + 1));
    for (const block of crowd) block.lanes = lanes;
    out.push(...crowd);
    crowd = [];
  };
  for (const block of blocks) {
    if (block.from >= until) settle();
    const taken = crowd.filter((other) => other.to > block.from).map((other) => other.lane);
    while (taken.includes(block.lane)) block.lane++;
    crowd.push(block);
    until = Math.max(until, block.to);
  }
  settle();
  return out;
}

/** What is being drawn, moved or made longer, and where it would be. */
type Held = {
  id: string;
  kind: 'make' | 'move' | 'from' | 'to';
  start: number;
  end: number;
  copy?: boolean;
  /** Let go: it stays there until the records say so too. */
  dropped?: boolean;
};

/**
 * A week by the hour: what is planned and what is on, day beside day, with what was actually done
 * down the left edge of each. An empty hour pressed or drawn over becomes an event; what is there
 * is taken to another time by the mouse, or made longer by its edges.
 */
export default function WeekView({
  ctx,
  book,
  days,
  flash,
  openDay,
  shell,
}: {
  ctx: Ctx;
  book: DayBook;
  days: string[];
  flash: { id: string; day: string } | null;
  openDay: (day: string) => void;
  /** The whole of it, for the finger that turns to other days. */
  shell: RefObject<HTMLDivElement | null>;
}) {
  const phone = usePhone();
  const { data, now, today, cards } = ctx;
  const scroller = useRef<HTMLDivElement>(null),
    grid = useRef<HTMLDivElement>(null),
    [held, setHeld] = useState<Held | null>(null),
    [spot, setSpot] = useState<{ day: string; at: number } | null>(null),
    // The stretch a new event was drawn on: it stays while its card is open.
    [fresh, setFresh] = useState<{ day: string; start: number; end: number } | null>(null),
    freshAt = useRef<HTMLDivElement>(null),
    stop = useRef<() => void>(undefined),
    dragged = useRef(false);
  useEffect(() => () => stop.current?.(), []);
  useLayoutEffect(() => {
    if (fresh && freshAt.current) cards.make(freshAt.current, fresh.day, fresh);
  }, [fresh]);
  const making = !!cards.shown?.make;
  useEffect(() => {
    if (!making) setFresh(null);
  }, [making]);
  const first = getDayStartHour(),
    holds = days.map((key) => book.of(key)),
    ranges = days.map(dayRange),
    height = 24 * TALL;
  // The week opens at now, or at the first thing of it, with the early morning above.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const at = days.includes(today)
        ? ((now - dayRange(today).start) / HOUR) * TALL - box.clientHeight * 0.4
        : (8 - first) * TALL - 12,
      begun = Math.min(
        ...holds.flatMap((items, index) =>
          items
            .filter((item) => item.at !== undefined)
            .map((item) => ((item.at! - ranges[index].start) / HOUR) * TALL),
        ),
        Infinity,
      );
    box.scrollTop = Math.max(
      0,
      days.includes(today) ? Math.min(at, (9 - first) * TALL) : Math.min(at, begun - 24),
    );
  }, [days[0]]);

  // ---- Whole days: bands across, deadlines under the day they are on ----
  const lanes: string[] = [],
    lane = new Map<string, number>();
  holds.forEach((items, index) => {
    for (const item of items) {
      if (item.at !== undefined && !item.days) continue;
      const key = `${item.id}`;
      if (lane.has(key)) continue;
      let free = lanes.findIndex((until) => until < days[index]);
      if (free < 0) free = lanes.length;
      lanes[free] = item.days ? item.days[1] : days[index];
      lane.set(key, free);
    }
  });
  const whole = useMonthDrag({
    allowed: (item) =>
      item.past || item.ahead
        ? '이미 끝냈거나 아직 오지 않은 차례라 옮길 수 없어요.'
        : item.event && item.event.held !== ''
          ? '보기만 할 수 있는 일정이라 옮길 수 없어요.'
          : '',
    begin: cards.close,
    drop: (item, day, to, refused, copy) => {
      if (refused) return ctx.toast(refused);
      void shiftItem(ctx, item, daysBetween(day, to), copy).then((where) => {
        const cell = document.querySelector<HTMLElement>(`.week-whole [data-day="${to}"]`);
        if (where === 'ask' && cell) cards.hold(cell, to, item.id, true);
      });
    },
  });

  // ---- The hours ----
  const y = (time: number, index: number) => ((time - ranges[index].start) / HOUR) * TALL;
  /** The day and the time under the pointer. */
  const under = (x: number, clientY: number) => {
    const box = grid.current!.getBoundingClientRect(),
      wide = box.width / days.length,
      index = Math.min(days.length - 1, Math.max(0, Math.floor((x - box.left) / wide)));
    return {
      index,
      time: ranges[index].start + ((clientY - box.top) / TALL) * HOUR,
    };
  };
  const snap = (time: number, start: number) => start + Math.round((time - start) / STEP) * STEP;
  /** Follows the pointer from a press until it is let go, scrolling at the edges. */
  const follow = (
    event: ReactPointerEvent<HTMLElement>,
    move: (at: ReturnType<typeof under>, alt: boolean) => void,
    end: (moved: boolean, kept: boolean, last: PointerEvent | null) => void,
  ) => {
    const from = { x: event.clientX, y: event.clientY };
    let moved = false,
      frame = 0,
      at = from,
      alt = false;
    const roll = () => {
      frame = 0;
      const box = scroller.current;
      if (!box || !moved) return;
      const { top, bottom } = box.getBoundingClientRect(),
        speed =
          at.y < top + EDGE ? at.y - top - EDGE : at.y > bottom - EDGE ? at.y - bottom + EDGE : 0;
      if (speed) {
        box.scrollTop += speed * 0.2;
        move(under(at.x, at.y), alt);
        frame = requestAnimationFrame(roll);
      }
    };
    const go = (next: PointerEvent) => {
      at = { x: next.clientX, y: next.clientY };
      alt = next.altKey;
      if (!moved && Math.hypot(at.x - from.x, at.y - from.y) < SLOP) return;
      moved = true;
      dragged.current = true;
      move(under(at.x, at.y), alt);
      frame ||= requestAnimationFrame(roll);
    };
    const finish = (kept: boolean, last: PointerEvent | null) => {
      stop.current = undefined;
      cancelAnimationFrame(frame);
      removeEventListener('pointermove', go);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
      removeEventListener('keydown', key, true);
      document.documentElement.classList.remove('carrying', 'drawing-out');
      end(moved, kept, last);
      // The press that ends a drag is not a press on what lies under it.
      setTimeout(() => (dragged.current = false));
    };
    const up = (last: PointerEvent) => finish(true, last),
      cancel = () => finish(false, null),
      key = (press: KeyboardEvent) => {
        if (press.key !== 'Escape') return;
        press.preventDefault();
        press.stopPropagation();
        finish(false, null);
      };
    addEventListener('pointermove', go);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    addEventListener('keydown', key, true);
    stop.current = cancel;
  };
  /** An empty stretch, pressed or drawn over: an event goes there. */
  const draw = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button || event.pointerType === 'touch' || held) return;
    const at = under(event.clientX, event.clientY),
      day = days[at.index],
      { start, end } = ranges[at.index],
      half = start + Math.floor((at.time - start) / (30 * MINUTE)) * 30 * MINUTE,
      begun = snap(at.time, start);
    const open = !!cards.shown;
    let drawn = { start: half, end: Math.min(end, half + HOUR) };
    event.preventDefault();
    setSpot(null);
    follow(
      event,
      ({ time }) => {
        document.documentElement.classList.add('drawing-out');
        const other = Math.min(end, Math.max(start, snap(time, start)));
        drawn = {
          start: Math.min(begun, other),
          end: Math.max(begun, other, Math.min(begun, other) + STEP),
        };
        if (cards.shown) cards.close();
        setHeld({ id: 'new', kind: 'make', ...drawn });
      },
      (moved, kept) => {
        setHeld(null);
        // A press beside an open card only puts the card away.
        if (!kept || (!moved && open)) return moved ? undefined : cards.close();
        setFresh({ day, ...drawn });
      },
    );
  };
  const take = (
    event: ReactPointerEvent<HTMLElement>,
    item: DayItem,
    kind: 'move' | 'from' | 'to',
  ) => {
    if (event.button || event.pointerType === 'touch') return;
    event.stopPropagation();
    const fixed = item.event && item.event.held !== '',
      from = under(event.clientX, event.clientY),
      { start, end } = { start: item.event?.start ?? item.at!, end: item.event?.end ?? item.to! },
      home = days.findIndex((_, index) => start < ranges[index].end && end > ranges[index].start);
    let to: Held | null = null,
      told = false;
    follow(
      event,
      (at, alt) => {
        if (fixed) {
          if (!told) ctx.toast('보기만 할 수 있는 일정이라 옮길 수 없어요.');
          told = true;
          return;
        }
        if (cards.shown) cards.close();
        document.documentElement.classList.add(kind === 'move' ? 'carrying' : 'drawing-out');
        if (kind === 'move') {
          const range = ranges[at.index],
            by = at.time - range.start - (from.time - ranges[from.index].start),
            clock = snap(start - ranges[home].start + by, 0) + range.start,
            top = Math.min(range.end - STEP, Math.max(range.start, clock));
          to = { id: item.id, kind, start: top, end: top + (end - start), copy: alt };
        } else if (kind === 'to')
          to = {
            id: item.id,
            kind,
            start,
            end: Math.min(
              ranges[home].end,
              Math.max(
                start + STEP,
                snap(ranges[home].start + at.time - ranges[at.index].start, ranges[home].start),
              ),
            ),
          };
        else
          to = {
            id: item.id,
            kind,
            end,
            start: Math.max(
              ranges[home].start,
              Math.min(
                end - STEP,
                snap(ranges[home].start + at.time - ranges[at.index].start, ranges[home].start),
              ),
            ),
          };
        setHeld(to);
      },
      (moved, kept) => {
        if (!moved || !kept || !to || (to.start === start && to.end === end)) return setHeld(null);
        const put = { ...to, dropped: true };
        setHeld(put);
        const index = days.findIndex(
          (_, at) => put.start >= ranges[at].start && put.start < ranges[at].end,
        );
        void putItem(
          ctx,
          item,
          { allDay: false, start: put.start, end: put.end },
          { copy: !!put.copy, timed: true },
        ).then((where) => {
          setHeld((old) => (old === put ? null : old));
          const cell = grid.current?.children[index] as HTMLElement | undefined;
          if (where === 'ask' && cell) cards.hold(cell, days[index], item.id, true);
        });
      },
    );
  };
  const press = (event: React.MouseEvent<HTMLElement>, item: DayItem, day: string) => {
    event.stopPropagation();
    if (dragged.current) return;
    cards.hold(event.currentTarget, day, item.id);
  };
  const running = { taskId: data.timer?.taskId || '', segments: segments(data.timer, now) },
    colourFor = (taskId: string) => projectIn(data, taskIn(data, taskId))?.color || '';
  return (
    <div
      className="week"
      ref={shell}
      style={{ '--days': days.length } as CSSProperties}
      onPointerLeave={() => setSpot(null)}
    >
      <div className="week-head" role="row">
        <span className="week-gutter" />
        {days.map((key) => {
          const date = fromDay(key),
            spent =
              data.sessions.reduce((sum, session) => sum + secondsInDay(session, key), 0) +
              secondsInDay(running, key);
          return (
            <button
              key={key}
              type="button"
              className={`${key === today ? 'today' : ''}${key < today ? ' past' : ''}`}
              title="이날 하루 보기"
              aria-label={`${date.getMonth() + 1}월 ${date.getDate()}일 ${NAMES[date.getDay()]}요일 하루 보기`}
              onClick={() => openDay(key)}
            >
              <span>{NAMES[date.getDay()]}</span>
              <b className="num">{date.getDate()}</b>
              {spent >= 60 && <small className="num">{hm(spent)}</small>}
            </button>
          );
        })}
      </div>
      <div className="week-whole" style={{ '--lanes': Math.max(1, lanes.length) } as CSSProperties}>
        <span className="week-gutter">종일</span>
        {days.map((key, column) => (
          <div
            key={key}
            className={`week-cell month-day${key === today ? ' today' : ''}${whole.carried?.to && key >= whole.carried.to[0] && key <= whole.carried.to[1] ? ' target' : ''}`}
            data-day={key}
            data-card-at=""
            onClick={(event) => {
              if (whole.dragged.current) return void (whole.dragged.current = false);
              if (cards.shown?.held) return cards.close();
              const start = fromDay(key).getTime();
              if (phone)
                return ctx.open({ type: 'event', start, end: start + 86400000, allDay: true });
              cards.make(event.currentTarget, key, {
                start,
                end: start + 86400000,
                allDay: true,
              });
            }}
          >
            {holds[column]
              .filter((item) => item.days || item.at === undefined)
              .map((item) => {
                const [began, ended] = item.days || [key, key];
                if (began < key && column > 0) return null;
                const right = days.length - 1 - column,
                  reach = Math.min(right, daysBetween(key, ended)) + 1;
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={`week-band pc ${item.kind}${item.days ? ' band' : ''}${began < key ? ' from' : ''}${daysBetween(key, ended) > right ? ' on' : ''}${item.done ? ' done' : ''}${item.ahead ? ' ahead' : ''}${ended < today ? ' past' : ''}${whole.carried?.id === item.id ? ' away' : ''}${cards.shown?.item === item.id ? ' lit' : ''}${flash?.id === item.id ? ' just' : ''}`}
                    data-item={item.id}
                    data-card-at=""
                    style={
                      {
                        ...pc(colourOf(item, data)),
                        '--lane': lane.get(item.id),
                        '--reach': reach,
                      } as CSSProperties
                    }
                    aria-label={`${item.label}, ${whenOf(item, key)}`}
                    onPointerDown={(event) => whole.grab(event, item, key)}
                    onContextMenu={itemMenu(ctx, item, key, () =>
                      cards.hold(
                        document.querySelector<HTMLElement>(`.week-whole [data-day="${key}"]`)!,
                        key,
                        item.id,
                      ),
                    )}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (whole.dragged.current) return void (whole.dragged.current = false);
                      cards.hold(event.currentTarget, key, item.id);
                    }}
                  >
                    {!item.days && <Mark item={item} data={data} />}
                    <span>{item.label}</span>
                    {item.task?.dueTime && !item.past && item.kind === 'due' && (
                      <small className="num">{item.task.dueTime}</small>
                    )}
                  </button>
                );
              })}
          </div>
        ))}
      </div>
      <div className="week-scroll" ref={scroller}>
        <div className="week-hours num" aria-hidden="true" style={{ height }}>
          {Array.from({ length: 23 }, (_, index) => {
            const at = (index + 1) * TALL,
              nowY = days.includes(today) ? ((now - dayRange(today).start) / HOUR) * TALL : -99;
            return Math.abs(at - nowY) < 13 ? null : (
              <time key={index} style={{ top: at }}>
                {`${String((first + index + 1) % 24).padStart(2, '0')}:00`}
              </time>
            );
          })}
          {days.includes(today) && (
            <time className="now" style={{ top: ((now - dayRange(today).start) / HOUR) * TALL }}>
              {timeOf(now)}
            </time>
          )}
        </div>
        <div
          className={`week-grid${held ? ' busy' : ''}`}
          ref={grid}
          style={{ height, '--tall': `${TALL}px` } as CSSProperties}
          onDragOver={(event) => {
            if (!ctx.carried) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            const at = under(event.clientX, event.clientY),
              range = ranges[at.index],
              start = Math.min(range.end - HOUR, Math.max(range.start, snap(at.time, range.start)));
            setHeld((old) =>
              old?.start === start ? old : { id: 'new', kind: 'make', start, end: start + HOUR },
            );
          }}
          onDragLeave={(event) => {
            if (ctx.carried && !event.currentTarget.contains(event.relatedTarget as Node | null))
              setHeld(null);
          }}
          onDrop={(event) => {
            if (!ctx.carried || !held) return;
            event.preventDefault();
            ctx.planTask(ctx.carried, held.start);
            ctx.carry(null);
            setHeld(null);
          }}
          onPointerMove={(event) => {
            if (event.pointerType !== 'mouse' || held || event.buttons) return;
            if ((event.target as Element).closest('.week-block')) return setSpot(null);
            const at = under(event.clientX, event.clientY),
              { start } = ranges[at.index],
              time = start + Math.floor((at.time - start) / (30 * MINUTE)) * 30 * MINUTE;
            setSpot((old) =>
              old?.day === days[at.index] && old.at === time
                ? old
                : { day: days[at.index], at: time },
            );
          }}
        >
          {days.map((key, index) => {
            const { start, end } = ranges[index],
              timedItems = holds[index].filter((item) => item.at !== undefined && !item.days),
              blocks = sideBySide(timedItems, start, end);
            const riding =
              held && held.start < end && held.end > start
                ? { from: Math.max(start, held.start), to: Math.min(end, held.end) }
                : null;
            const holding = held && held.id !== 'new' ? book.find(held.id) : undefined;
            return (
              <div
                key={key}
                className={`week-day${key === today ? ' today' : ''}${key < today ? ' past' : ''}`}
                data-day={key}
                data-card-at=""
                onPointerDown={draw}
                // A finger scrolls, so it draws nothing: it puts an event where it is laid down.
                onClick={(event) => {
                  if (!phone || (event.target as Element).closest('.week-block')) return;
                  const at = under(event.clientX, event.clientY),
                    from = start + Math.floor((at.time - start) / (30 * MINUTE)) * 30 * MINUTE;
                  ctx.open({ type: 'event', start: from, end: from + HOUR });
                }}
              >
                {[...data.sessions, running].flatMap((session, at) =>
                  session.segments
                    .filter((part) => part.end > start && part.start < end)
                    .map((part, piece) => (
                      <i
                        key={`${at}:${piece}`}
                        className={`week-did pc${isLoose(taskIn(data, session.taskId)) ? ' unnamed' : ''}`}
                        style={{
                          ...pc(colourFor(session.taskId)),
                          top: y(Math.max(start, part.start), index),
                          height: Math.max(
                            2,
                            ((Math.min(end, part.end) - Math.max(start, part.start)) / HOUR) * TALL,
                          ),
                        }}
                        title={`${taskIn(data, session.taskId)?.title || '보관한 업무'}\n${timeOf(part.start)} – ${timeOf(part.end)} 집중`}
                      />
                    )),
                )}
                {spot?.day === key && !cards.shown?.held && (
                  <div className="week-spot num" style={{ top: y(spot.at, index) }}>
                    {timeOf(spot.at)}
                  </div>
                )}
                {blocks.map(({ item, from, to, lane, lanes }) => {
                  const tall = Math.max(LEAST, ((to - from) / HOUR) * TALL),
                    short = tall < 38,
                    away = held?.id === item.id && !held.copy;
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      className={`week-block pc ${item.kind}${item.done ? ' done' : ''}${item.to! <= now ? ' past' : ''}${short ? ' short' : ''}${away ? ' away' : ''}${cards.shown?.item === item.id ? ' lit' : ''}${flash?.id === item.id ? ' just' : ''}`}
                      data-item={item.id}
                      data-card-at=""
                      style={
                        {
                          ...pc(colourOf(item, data)),
                          top: y(from, index),
                          height: tall - 2,
                          '--lane': lane,
                          '--lanes': lanes,
                          '--rows': Math.floor((tall - 7) / 16),
                        } as CSSProperties
                      }
                      aria-label={`${item.label}, ${whenOf(item, key)}`}
                      title={`${item.label}\n${whenOf(item, key)}${item.event?.place ? `\n${item.event.place}` : ''}`}
                      onPointerDown={(event) => take(event, item, 'move')}
                      onContextMenu={itemMenu(ctx, item, key, () => {
                        const block = grid.current?.querySelector<HTMLElement>(
                          `[data-item="${CSS.escape(item.id)}"]`,
                        );
                        if (block) cards.hold(block, key, item.id);
                      })}
                      onClick={(event) => press(event, item, key)}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        cards.hold(event.currentTarget, key, item.id);
                      }}
                    >
                      <b>{item.label}</b>
                      <span className="num">
                        {timeOf(item.at!)}
                        {!short && lanes === 1 && <em>–{timeOf(item.to!)}</em>}
                      </span>
                      {tall > 74 && item.event?.place && <span>{item.event.place}</span>}
                      <i
                        className="grip from"
                        onPointerDown={(event) => take(event, item, 'from')}
                      />
                      <i className="grip to" onPointerDown={(event) => take(event, item, 'to')} />
                    </div>
                  );
                })}
                {riding && held && (
                  <div
                    className={`week-block pc riding ${held.id === 'new' ? 'fresh' : holding?.kind || ''}`}
                    style={{
                      ...pc(holding ? colourOf(holding, data) : ''),
                      top: y(riding.from, index),
                      height: Math.max(LEAST, ((riding.to - riding.from) / HOUR) * TALL) - 2,
                    }}
                  >
                    <b>{holding?.label || ctx.carried?.title || '새 일정'}</b>
                    <span className="num">
                      {timeOf(held.start)} – {timeOf(held.end)}
                      {held.kind !== 'move' && ` · ${span((held.end - held.start) / 1000)}`}
                    </span>
                  </div>
                )}
                {fresh?.day === key && !held && (
                  <div
                    ref={freshAt}
                    className="week-block pc fresh"
                    data-card-at=""
                    style={{
                      top: y(fresh.start, index),
                      height:
                        Math.max(LEAST, ((Math.min(end, fresh.end) - fresh.start) / HOUR) * TALL) -
                        2,
                    }}
                  >
                    <b>새 일정</b>
                    <span className="num">
                      {timeOf(fresh.start)} – {timeOf(fresh.end)}
                    </span>
                  </div>
                )}
                {key === today && (
                  <i className="week-now" style={{ top: y(now, index) }} aria-hidden="true" />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
