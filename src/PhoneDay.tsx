import { Fragment, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Ctx } from './ctx';
import type { Item } from './DayView';
import { useHold } from './phone-drag';
import Capsule, { Appointment, turnOf } from './Capsule';
import { extra, overlap, overOf, tall } from './day-layout';
import Empty from './Empty';
import { Picture, projectPicture } from './pictures';
import type { Task } from './types';
import { dayRange, duration, firstStart, span, timeOf } from './utils';

const NEUTRAL = 'var(--text-3)',
  MINUTE = 60000,
  // A break shorter than this is a pause between two things, not free time worth naming.
  GAP = 10 * MINUTE;
const pc = (color?: string) => ({ '--pc': color || NEUTRAL }) as React.CSSProperties;
/** How much room a stretch with nothing in it gets: enough to read as a pause, never an hour's worth. */
const room = (ms: number) => Math.round(Math.min(84, 44 + (ms / MINUTE / 60) * 14));
// A time's label is a line of 16px; two closer than this would sit on each other.
const NEAR = 20;
/** A capsule's width here. */
const CAP = 48;
const until = (ms: number) =>
  // The clock leaves the seconds out, so what is left of the minute counts as one.
  ms < MINUTE ? '곧' : `${span(Math.ceil(ms / MINUTE) * 60)} 뒤에`;
// A plan carried by a finger moves five minutes for every few pixels: about a row for an hour.
const STEP = 5 * MINUTE,
  PX_PER_STEP = 7;

/**
 * The day on a phone: its plans, records and events one under another in the order of their
 * times. A capsule is pale until it is worked on and fills with its project's colour as the focus
 * adds up; the hours in between are folded into a short dashed stretch that says how long they are.
 */
export default function PhoneLine({
  items,
  ctx,
  isToday,
  past,
  search,
  onMenu,
  onCheck,
}: {
  items: Item[];
  ctx: Ctx;
  isToday: boolean;
  /** A day before today: all of its line is behind. */
  past: boolean;
  search: string;
  onMenu: (item: Item) => (event: MouseEvent) => void;
  onCheck: (task: Task) => void;
}) {
  const { now, current, day } = ctx;
  // A plan being carried to another time: the day is drawn as it would be with the plan there.
  const [drag, setDrag] = useState<{ key: string; shift: number; dropped?: boolean } | null>(null);
  const carried = drag && items.find((item) => item.key === drag.key && item.kind === 'plan');
  const list = items
    .map((item) =>
      item === carried
        ? {
            ...item,
            start: item.start + drag!.shift,
            end: item.end + drag!.shift,
            from: item.start + drag!.shift,
            to: item.end + drag!.shift,
            parts: drag!.dropped ? item.parts : [],
          }
        : item,
    )
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const here = useRef<HTMLElement | null>(null),
    top = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLDivElement | null>(null),
    fingerY = useRef(0);
  const placePill = () => {
    if (pill.current) pill.current.style.transform = `translate3d(0, ${fingerY.current}px, 0)`;
  };
  /** How far a carried plan has gone, in whole steps and never out of its day. */
  const shiftOf = (item: Item, dy: number) => {
    const range = dayRange(day),
      start = Math.round((item.start + (dy / PX_PER_STEP) * STEP) / STEP) * STEP;
    return Math.min(range.end - (item.end - item.start), Math.max(range.start, start)) - item.start;
  };
  const planOf = (row: HTMLElement) =>
    items.find((item) => item.key === row.dataset.key && item.kind === 'plan' && item.plan);
  useHold(
    top,
    '.pd-row.plan[data-key]',
    {
      lift: (row) => !!planOf(row) && !drag,
      move: (row, dy, y) => {
        const item = planOf(row);
        if (!item) return;
        fingerY.current = y;
        placePill();
        const shift = shiftOf(item, dy);
        setDrag((old) =>
          old?.key === item.key && old.shift === shift ? old : { key: item.key, shift },
        );
      },
      drop: (row, dy) => {
        const item = planOf(row),
          shift = item ? shiftOf(item, dy) : 0;
        if (!item?.plan || !shift) return setDrag(null);
        // It stays where it was put until the store says so too.
        setDrag({ key: item.key, shift, dropped: true });
        void ctx
          .run('plan:move', {
            id: item.plan.id,
            startAt: item.plan.startAt + shift,
            endAt: item.plan.endAt + shift,
          })
          .then(() => setDrag(null));
      },
      rest: () => setDrag(null),
    },
    true,
    `${day} ${list.length > 0}`,
  );
  const setHere = (element: HTMLElement | null) => {
    here.current = element;
  };
  // Which way the day was turned, so the new one can come in from that side.
  const [turn, setTurn] = useState({ day, from: '' });
  if (turn.day !== day) setTurn({ day, from: day > turn.day ? ' from-next' : ' from-prev' });
  // Now sits in view, with what was done above it and what is next below.
  useLayoutEffect(() => {
    const scroller = top.current?.closest('.main-content');
    if (!scroller) return;
    if (!here.current) scroller.scrollTo({ top: 0 });
    else {
      const box = here.current.getBoundingClientRect(),
        frame = scroller.getBoundingClientRect();
      scroller.scrollTop += box.top - frame.top - frame.height * 0.42;
    }
  }, [day]);

  /** The moment it is now, on a stretch of the line `height` tall that runs from `from` to `to`. */
  const mark = (from: number, to: number, height: number) => {
    const y = Math.round(
      Math.min(height - NEAR, Math.max(NEAR, ((now - from) / Math.max(1, to - from)) * height)),
    );
    return (
      <time className="pd-here num" ref={setHere} style={{ top: y }}>
        {timeOf(now)}
      </time>
    );
  };
  if (!list.length) {
    // A day gone by with nothing on it, or nothing on it that was looked for, is only said so.
    if (search || past)
      return (
        <div className={`pd-line empty${turn.from}`} key={day} ref={top}>
          {search ? (
            <Empty title={`‘${search.trim()}’ 업무는 이날 없어요`} />
          ) : (
            <Empty
              title="쉬어 간 날이에요"
              action="기록 넣기"
              onAction={() => ctx.open({ type: 'addSession' })}
            >
              계획도 기록도 없어요. 깜빡한 게 있다면 지금 넣어도 돼요.
            </Empty>
          )}
        </div>
      );
    const start = firstStart(day, now);
    return (
      <div className={`pd-line blank${turn.from}`} key={day} ref={top}>
        {isToday && (
          <div className="pd-gap lead">
            <i className="now" />
            <time className="pd-here num" ref={setHere}>
              {timeOf(now)}
            </time>
          </div>
        )}
        <button
          className="pd-row pd-first"
          onClick={() => ctx.open({ type: 'plan', startAt: start })}
        >
          <time className="pd-at num">{timeOf(start)}</time>
          <i className="pd-cap" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </i>
          <span className="pd-text num">
            <span className="w">
              {timeOf(start)} – {timeOf(start + 60 * MINUTE)} · 1시간
            </span>
            <b>{isToday ? '무엇부터 할까요?' : '이날은 무엇부터 할까요?'}</b>
            <span className="s">눌러서 할 일과 시간을 정해요</span>
          </span>
        </button>
        {/* What the day will look like: the same rows, only their shapes, fading as they go. */}
        {[48, 72, 48].map((height, index) => (
          <Fragment key={index}>
            <div className="pd-join" aria-hidden="true" />
            <div
              className="pd-row pd-pale"
              style={{ '--h': `${height}px`, '--i': index } as React.CSSProperties}
              aria-hidden="true"
            >
              <i className="pd-cap" />
              <span className="pd-text">
                <s />
                <s />
              </span>
            </div>
          </Fragment>
        ))}
      </div>
    );
  }
  const first = list[0],
    close = dayRange(day).end;
  /** When something can still go in an empty stretch: from its beginning, or from now on. */
  const roomFrom = (from: number, to: number) => {
    const step = 15 * MINUTE,
      start = Math.ceil(Math.max(from, isToday ? now : 0) / step) * step;
    return !past && !search && to - start >= step ? start : 0;
  };
  /** All of the stretch takes a plan where it is pressed; its plus stands under the circles. */
  const free = (start: number) =>
    start > 0 &&
    !drag && (
      <button
        className="pd-free"
        aria-label={`${timeOf(start)}부터 빈 시간에 계획 넣기`}
        onClick={() => ctx.open({ type: 'plan', startAt: start })}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 6v12M6 12h12" />
        </svg>
      </button>
    );
  // How far the day has been spoken for by each point: one long plan can outlast those after it.
  let far = 0;
  // Now is in or after the last thing that has begun, or in what is being timed (day-layout.ts).
  const timing = list.findIndex((item) => isToday && item.parts.some((part) => part.running)),
    at = !isToday || timing >= 0 ? timing : list.filter((item) => item.from <= now).length - 1;
  const reach = list.map((item) => (far = Math.max(far, item.to))),
    plain = list.map(({ key, from, to, kind }) => ({ key, from, to, fixed: kind !== 'loose' }));
  return (
    <div className={`pd-line${turn.from}`} key={day} ref={top}>
      {isToday && now < first.from && (
        <div className="pd-gap lead">
          <i className="now" />
          <time className="pd-here num" ref={setHere}>
            {timeOf(now)}
          </time>
          <span>{until(first.from - now)} 첫 일정</span>
          {free(roomFrom(now, first.from))}
        </div>
      )}
      {list.map((item, index) => {
        const { task } = item,
          next = list[index + 1],
          seconds = item.parts.reduce((sum, part) => sum + (part.end - part.start) / 1000, 0),
          live = isToday && item.parts.some((part) => part.running),
          over = overOf(item),
          height = tall(item.length, CAP) + extra(item.length, over, CAP);
        const project = ctx.project(task),
          picture = projectPicture(project, task?.title);
        // Without a plan or a countdown there is nothing to fall short of: it is all of itself.
        const share =
          item.kind === 'event'
            ? 0
            : item.kind === 'loose' && !(live && item.length > seconds * 1000 + MINUTE)
              ? 1
              : (seconds * 1000) / Math.max(MINUTE, item.length);
        const end = reach[index],
          gap = next ? next.from - end : 0,
          inside = index === at && (live || now < item.to),
          between = index === at && !inside,
          behind = past || (isToday && item.to <= now);
        // Two things planned for the same time: said, since only one of them can be done.
        const shared = next ? overlap(plain, index + 1) : null,
          clash = shared?.clash ?? 0,
          other = list.find((thing) => thing.key === shared?.with);
        const nowY = inside ? Math.min(1, (now - item.from) / (item.to - item.from)) * height : -1;
        // Its hour has begun, or gone by, and nothing was done in it.
        const untouched = item.kind === 'plan' && !item.parts.length && !task?.completed,
          waits =
            untouched && behind
              ? '기록 없음'
              : untouched && isToday && item.start <= now
                ? '아직 시작 전'
                : '';
        // Something being worked on ends at this very minute: its end and now are one time.
        const fresh = between && now >= end && now - end < MINUTE;
        const title =
          item.kind === 'loose'
            ? [...new Set(item.parts.map((part) => part.task?.title || '보관한 업무'))].join(', ')
            : task?.title || item.event?.title;
        const words = (
          <Words
            item={item}
            title={title}
            seconds={seconds}
            live={live}
            waits={waits}
            current={current}
          />
        );
        // After the last one the day goes on to its end.
        const start = roomFrom(end, next ? next.from : close),
          stop = next ? next.from : start ? close : 0,
          rest = stop ? room(stop - end) : 44,
          nowTop = stop
            ? Math.min(rest - NEAR, Math.max(NEAR, ((now - end) / Math.max(1, stop - end)) * rest))
            : rest - NEAR;
        // Where a carried plan would land: an empty outline, with its times beside it.
        const slot = !!drag && !drag.dropped && item.key === drag.key;
        return (
          <Fragment key={item.key}>
            <div
              className={`pd-row ${item.kind} pc${task?.completed ? ' done' : ''}${live ? ' live' : ''}${behind ? ' behind' : ''}${behind && waits ? ' passed' : ''}${inside ? ' inside' : ''}${height > 110 ? ' high' : ''}${slot ? ' slot' : ''}`}
              style={{ ...pc(project?.color), '--h': `${height}px` } as React.CSSProperties}
              data-key={item.kind === 'plan' && item.plan ? item.key : undefined}
              data-hold={item.kind === 'plan' && item.plan ? '' : undefined}
            >
              {/* Its start, unless now is so close under it that the two would overlap. */}
              {(slot || !(inside && nowY < NEAR)) && (
                <time className="pd-at num">
                  {timeOf(item.kind === 'plan' ? item.start : item.from)}
                </time>
              )}
              {slot && <time className="pd-at to num">{timeOf(item.end)}</time>}
              {inside && !slot && mark(item.from, item.to, height)}
              {inside && !slot && (
                <i
                  className="pd-tick"
                  style={{ top: Math.round(Math.min(height - NEAR, Math.max(NEAR, nowY))) }}
                />
              )}
              <div className="pd-hold">
                <button
                  className={`pd-cap cap${item.kind === 'event' ? ' event' : ''}${item.kind === 'plan' && !item.parts.length && behind && !task?.completed ? ' passed' : ''}`}
                  tabIndex={-1}
                  aria-hidden="true"
                  onClick={() => task && ctx.selectTask(task)}
                  onContextMenu={onMenu(item)}
                >
                  <Capsule
                    share={share}
                    height={height}
                    live={live}
                    running={live && current?.status === 'running'}
                    turn={turnOf(item.key)}
                    end={over && !slot ? tall(item.length, CAP) : undefined}
                    knock={task?.completed}
                    picture={
                      item.kind === 'event' ? (
                        <Appointment />
                      ) : (
                        picture && <Picture name={picture} size={20} />
                      )
                    }
                  />
                </button>
              </div>
              {task ? (
                <button
                  className="pd-text num"
                  onClick={() => ctx.selectTask(task)}
                  onContextMenu={onMenu(item)}
                >
                  {words}
                </button>
              ) : (
                <div className="pd-text num">{words}</div>
              )}
              {item.kind === 'plan' && task && (
                <button
                  className="pd-check"
                  role="checkbox"
                  aria-checked={task.completed}
                  aria-label={`${task.title} 완료`}
                  onClick={() => onCheck(task)}
                >
                  <i className="check-ring">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path pathLength={1} d="M7 12.5l3.5 3.5 6.5-7.5" />
                    </svg>
                  </i>
                </button>
              )}
            </div>
            {next && gap < GAP && !between ? (
              <div
                className={`pd-join${behind ? ' behind' : ''}${clash >= MINUTE ? ' clash' : ''}`}
              >
                {[item, next].map(({ kind, key, task }) => (
                  <i
                    key={key}
                    className={kind === 'event' ? 'pc event' : 'pc'}
                    style={pc(ctx.project(task)?.color)}
                  />
                ))}
                {clash >= MINUTE && other && (
                  <span className="num">
                    {timeOf(other.from)} {other.kind === 'event' ? '일정' : '계획'}과{' '}
                    {span(clash / 1000)} 겹쳐요
                  </span>
                )}
              </div>
            ) : (
              <div
                className={`pd-gap${stop ? '' : ' end'}${behind && !between ? ' behind' : ''}${between && !fresh ? ' now' : ''}`}
                style={{ '--h': `${rest}px`, '--now': `${nowTop}px` } as React.CSSProperties}
              >
                {!fresh && !(slot && end === item.to) && !(between && now < end) && (
                  <time className="pd-at num">{timeOf(end)}</time>
                )}
                {fresh ? (
                  <time className="pd-here num" ref={setHere}>
                    {timeOf(now)}
                  </time>
                ) : (
                  between && (
                    <>
                      <i className="now" style={{ height: nowTop }} />
                      {stop ? (
                        mark(end, stop, rest)
                      ) : (
                        <time className="pd-here num" ref={setHere} style={{ top: nowTop }}>
                          {timeOf(now)}
                        </time>
                      )}
                    </>
                  )
                )}
                {next ? (
                  <span>
                    {between
                      ? `${until(next.from - now)} 다음 일정`
                      : `빈 시간 ${span(gap / 1000)}`}
                  </span>
                ) : between ? (
                  <span>
                    {stop
                      ? `오늘은 ${span((stop - now) / 1000)} 남았어요`
                      : '오늘 계획은 여기까지예요'}
                  </span>
                ) : (
                  stop > 0 && <span>빈 시간 {span((stop - end) / 1000)}</span>
                )}
                {!next && stop > 0 && <time className="pd-at to num">{timeOf(stop)}</time>}
                {free(start)}
              </div>
            )}
          </Fragment>
        );
      })}
      {carried &&
        !drag!.dropped &&
        createPortal(
          <div
            className="pd-pill pc"
            style={pc(ctx.project(carried.task)?.color)}
            ref={(element) => {
              pill.current = element;
              placePill();
            }}
          >
            <i>
              <Picture
                name={projectPicture(ctx.project(carried.task), carried.task?.title)}
                size={22}
              />
            </i>
            <span className="num">
              <small>
                {timeOf(carried.start + drag!.shift)} – {timeOf(carried.end + drag!.shift)} ·{' '}
                {span((carried.end - carried.start) / 1000)}
              </small>
              <b>{carried.task?.title}</b>
            </span>
          </div>,
          document.querySelector('.desktop-app') ?? document.body,
        )}
    </div>
  );
}

function Words({
  item,
  title,
  seconds,
  live,
  waits,
  current,
}: {
  item: Item;
  title?: string;
  seconds: number;
  live: boolean;
  waits: string;
  current: Ctx['current'];
}) {
  const over = overOf(item),
    // A plan that goes on past midnight is said with all of its time, not only this day's part.
    { plan } = item,
    whole = plan && plan.endAt - plan.startAt > item.end - item.start ? plan : null;
  const times = whole
    ? `${whole.startAt < item.start ? '전날 ' : ''}${timeOf(whole.startAt)} – ${whole.endAt > item.end ? '다음 날 ' : ''}${timeOf(whole.endAt)}`
    : live && item.kind === 'loose'
      ? `${timeOf(item.from)}부터`
      : `${timeOf(item.kind === 'plan' ? item.start : item.from)} – ${timeOf(item.kind === 'plan' ? item.end : item.to)}`;
  return (
    <>
      <span className="w">
        {times}
        {item.kind === 'plan' &&
          ` · ${span((whole ? whole.endAt - whole.startAt : item.end - item.start) / 1000)}`}
        {item.kind === 'event' && item.event?.calendar && ` · ${item.event.calendar}`}
      </span>
      <b>{title}</b>
      {waits && <span className="s">{waits}</span>}
      {(seconds > 0 || live) && (
        <span className="s">
          <strong>
            {live && current
              ? `${current.status === 'running' ? '지금 집중 중' : '잠시 멈춤'} · ${duration(seconds)}`
              : `${duration(seconds)} 집중`}
            {over > 0 && ` · ${span(over / 1000)} 넘김`}
          </strong>
        </span>
      )}
    </>
  );
}
