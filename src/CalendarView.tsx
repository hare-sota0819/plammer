import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { Ctx } from './ctx';
import { Plus } from 'lucide-react';
import { usePhone, useSwipe } from './phone';
import { isMac } from './platform';
import { useTurn } from './turn';
import ViewHead from './ViewHead';
import Layers from './Layers';
import Mark from './Mark';
import { dayGoal } from './day-goal';
import {
  colourOf,
  dayName,
  freeHour,
  nextDay,
  whenOf,
  type DayBook,
  type DayItem,
} from './day-items';
import { itemMenu } from './item-menu';
import { projectIn } from './subjects';
import WeekView from './WeekView';
import { useMonthDrag } from './month-drag';
import { shiftItem } from './item-move';
import {
  dayKey,
  daysBetween,
  fromDay,
  getWeekStart,
  hm,
  secondsInDay,
  segments,
  timeOf,
} from './utils';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// The height a day's water is drawn at; it stretches to the cell's own.
const WELL = 100,
  // How far up the fullest day of the month comes, and the least a day with a record shows.
  BRIM = 0.8,
  FLOOR = 0.07,
  // A month whose fullest day is short is not drawn as if it were full.
  FULL = 2 * 3600;

// A square: the least it is high, the number at its top, the time at its foot, one line.
const LOW = 82,
  NUMBER = 34,
  FOOT = 24,
  LINE = 20,
  // A thing's name comes first: its hour is written where there is room for both, and in a narrow
  // square the name runs to the very edge.
  TIMED = 132,
  TIGHT = 100,
  // On a phone and in a very narrow window a line is a little lower too.
  SMALL = 68,
  SMALL_LINE = 17;

const monthOf = (key: string) => key.slice(0, 7);
/** The first day of the week a day is in. */
const weekOf = (key: string) => nextDay(key, -((fromDay(key).getDay() - getWeekStart() + 7) % 7));
const shiftMonth = (month: string, by: number) => {
  const [year, value] = month.split('-').map(Number),
    date = new Date(year, value - 1 + by, 1);
  return dayKey(date).slice(0, 7);
};

/** How wide a day's square is and how high, so that as much is written in it as there is room for. */
function useSquares(grid: React.RefObject<HTMLDivElement | null>, weeks: number) {
  const [size, setSize] = useState({ width: 100, height: LOW });
  useEffect(() => {
    const element = grid.current;
    if (!element) return;
    const read = () => {
      const names = element.firstElementChild?.getBoundingClientRect().height || 0,
        width = Math.round(element.clientWidth / 7),
        height = Math.max(LOW, Math.floor((element.clientHeight - names) / weeks));
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(element);
    return () => watch.disconnect();
  }, [weeks]);
  return size;
}

/** Things that lie across days get a line of their own for as long as they last, week by week. */
function lanesOf(week: DayItem[][], days: string[]) {
  const lanes: string[] = [],
    lane = new Map<string, number>();
  week.forEach((items, index) => {
    for (const item of items) {
      if (!item.days || lane.has(item.id)) continue;
      let free = lanes.findIndex((until) => until < days[index]);
      if (free < 0) free = lanes.length;
      lanes[free] = item.days[1];
      lane.set(item.id, free);
    }
  });
  return lane;
}

/**
 * The month at a glance, for planning: each day's deadlines, time plans, calendar events and
 * the goal. The time recorded that day stands in its cell as water, from the floor up. What a day
 * holds comes up beside it when the mouse rests there, and is opened and changed where it stands.
 */
export default function CalendarView({
  ctx,
  tools,
  book,
  flash,
  openDay,
}: {
  ctx: Ctx;
  tools: ReactNode;
  /** What each day holds, as far as the search lets it through. */
  book: DayBook;
  /** A thing that has just been changed, and the day it is on now. */
  flash: { id: string; day: string } | null;
  openDay: (day: string) => void;
}) {
  const { data, day, today, now, cards } = ctx,
    settings = data.settings;
  const [month, setMonth] = useState(monthOf(day)),
    // A finger turns the month as it turns the day.
    phone = usePhone(),
    byWeek = settings.calendarView === 'week';
  // A phone has room for three days by the hour, from any day on.
  const stretch = phone ? 3 : 7,
    fromOf = (key: string) => (phone ? key : weekOf(key)),
    [weekFrom, setWeek] = useState(fromOf(day));
  const grid = useRef<HTMLDivElement>(null),
    hours = useRef<HTMLDivElement>(null);
  const turn = (step: number) =>
    byWeek
      ? setWeek((shown) => (step ? nextDay(shown, step * stretch) : fromOf(today)))
      : setMonth((shown) => (step ? shiftMonth(shown, step) : monthOf(today)));
  useSwipe(grid, turn, phone && !byWeek);
  useSwipe(hours, turn, phone && byWeek);
  useTurn(turn);
  const first = fromDay(`${month}-01`),
    lead = (first.getDay() - getWeekStart() + 7) % 7,
    start = nextDay(`${month}-01`, -lead);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0),
    weeks = Math.ceil((lead + last.getDate()) / 7);
  const days = byWeek
    ? Array.from({ length: stretch }, (_, index) => nextDay(weekFrom, index))
    : Array.from({ length: weeks * 7 }, (_, index) => nextDay(start, index));
  /** From the month to the week that was looked at in it, and back to that week's month. */
  const look = (view: 'month' | 'week') => {
    if (view === settings.calendarView) return;
    if (view === 'week') setWeek(fromOf(monthOf(day) === month ? day : `${month}-01`));
    else setMonth(monthOf(nextDay(weekFrom, Math.floor(stretch / 2))));
    void ctx.run('settings:update', { calendarView: view });
  };
  const square = useSquares(grid, weeks),
    small = square.width < SMALL,
    shape = `${small ? ' small' : ''}${square.width < TIGHT ? ' tight' : ''}${square.width >= TIMED ? ' timed' : ''}`;
  // A card belongs to the month it was opened over.
  useEffect(() => {
    cards.close();
  }, [month, weekFrom, byWeek]);
  // What went to another month is shown there.
  useEffect(() => {
    if (!flash || days.includes(flash.day)) return;
    if (byWeek) setWeek(fromOf(flash.day));
    else setMonth(monthOf(flash.day));
  }, [flash]);
  // Google's events are read around today; a month further off is asked for when it is turned to.
  const googleOn = !!settings.googleEnabled && data.google.connected,
    from = fromDay(days[0]).getTime(),
    until = fromDay(nextDay(days.at(-1)!)).getTime(),
    { range } = data.google,
    unread = googleOn && !!range && (from < range.start - 86400000 || until > range.end + 86400000);
  useEffect(() => {
    if (unread) void ctx.run('google:look', { start: from, end: until });
  }, [days[0], unread]);

  // The day something was just put on is left to be seen until the mouse has gone elsewhere.
  const landed = useRef('');
  const { carried, grab, dragged } = useMonthDrag({
    allowed: (item) =>
      item.event && item.event.held !== ''
        ? '보기만 할 수 있는 일정이라 옮길 수 없어요.'
        : item.past || item.ahead
          ? '반복 업무는 지금 차례의 마감일을 옮겨 주세요.'
          : '',
    begin: cards.close,
    drop: (item, day, to, refused, copy) => {
      landed.current = to;
      if (refused) return ctx.toast(refused);
      void shiftItem(ctx, item, daysBetween(day, to), copy).then((where) => {
        const cell = grid.current?.querySelector<HTMLElement>(`[data-day="${to}"]`);
        // Something has to be said about it first: its card asks, with the new day in it.
        if (where === 'ask' && cell) cards.hold(cell, to, item.id, true);
      });
    },
  });

  // Empty squares drawn over become an event of so many days.
  const [span, setSpan] = useState<[string, string] | null>(null),
    making = !!cards.shown?.make;
  useEffect(() => {
    if (!making) setSpan(null);
  }, [making]);
  const newOn = (cell: HTMLElement, key: string) => {
    const from = freeHour(book.of(key), key, now, today);
    cards.make(cell, key, { start: from, end: from + 3600000 });
  };
  const drawOver = (event: PointerEvent<HTMLElement>, from: string) => {
    if (event.button || event.pointerType === 'touch') return;
    if ((event.target as Element).closest('button')) return;
    let reach: [string, string] | null = null,
      cell: HTMLElement | null = null;
    const move = (next: globalThis.PointerEvent) => {
      const under = document
        .elementsFromPoint(next.clientX, next.clientY)
        .find((one): one is HTMLElement => one instanceof HTMLElement && one.matches('.month-day'));
      const to = under?.dataset.day;
      if (!to || (to === from && !reach)) return;
      if (!reach) cards.close();
      cell = under;
      reach = to < from ? [to, from] : [from, to];
      dragged.current = true;
      setSpan(reach);
    };
    const end = (last: Event) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (!reach || !cell) return;
      // The press that ends it is not a press on the day under it.
      setTimeout(() => (dragged.current = false));
      if (last.type !== 'pointerup') return setSpan(null);
      cards.make(cell, reach[0], {
        start: fromDay(reach[0]).getTime(),
        end: fromDay(nextDay(reach[1])).getTime(),
        allDay: true,
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };
  /** What a right-click on a day itself offers. */
  const dayMenu = (event: MouseEvent<HTMLElement>, key: string) => {
    const cell = event.currentTarget;
    ctx.menu(event, dayName(key), [
      { label: '새 일정', onSelect: () => newOn(cell, key) },
      ...(isMac
        ? []
        : [
            {
              label: '시간 계획 추가',
              onSelect: () =>
                ctx.open({ type: 'plan', startAt: freeHour(book.of(key), key, now, today) }),
            },
          ]),
      { label: '마감 업무 추가', onSelect: () => ctx.open({ type: 'task', dueDate: key }) },
      null,
      { label: '하루 보기', onSelect: () => openDay(key) },
    ]);
  };

  // Focus recorded per day and project, the running session included. An event that is in no
  // project counts by itself, in its own colour.
  const running = { taskId: data.timer?.taskId, segments: segments(data.timer, now) },
    layers = new Map(data.projects.map((one) => [one.id, one.color])),
    owner = new Map<string, string>();
  for (const task of [...data.tasks, ...data.subjects]) {
    const project = projectIn(data, task);
    owner.set(task.id, project?.isEvents ? task.id : task.projectId);
    if (project?.isEvents) layers.set(task.id, project.color);
  }
  const spent = new Map(
    days.map((key) => {
      const projects = new Map<string, number>();
      for (const session of [...data.sessions, running]) {
        const seconds = secondsInDay(session, key),
          id = owner.get(session.taskId || '') || '';
        if (seconds) projects.set(id, (projects.get(id) || 0) + seconds);
      }
      return [key, projects];
    }),
  );
  const focus = new Map(
    days.map((key) => [key, [...spent.get(key)!.values()].reduce((sum, value) => sum + value, 0)]),
  );
  const inMonth = byWeek ? days : days.filter((key) => monthOf(key) === month);
  // How full a day is drawn: against the month's longest day, or the daily goal where one is set.
  const goalSeconds = settings.dailyGoalType === 'time' ? settings.dailyGoalTarget * 60 : 0,
    most = Math.max(FULL, goalSeconds, ...inMonth.map((key) => focus.get(key) || 0));
  const amount = (seconds: number) => (seconds < 60 ? '1분 미만' : hm(seconds));
  /** Whether the day met its goal, whatever the goal counts. */
  const met = (key: string) => key <= today && !!dayGoal(data, key, focus.get(key) || 0)?.reached;
  const monthFocus = inMonth.reduce((sum, key) => sum + (focus.get(key) || 0), 0),
    monthDue = book.tasks.filter(
      (task) => task.dueDate && inMonth.includes(task.dueDate) && !task.completed,
    ).length;

  const [year, number] = month.split('-').map(Number),
    name = byWeek ? (phone ? '3일' : '주') : '달',
    here = days.includes(today) && (byWeek || month === monthOf(today));
  // A week is told by its month, or by both it is in; the days themselves head the columns.
  const [shownYear, shownMonths] = byWeek
    ? [
        days[0].slice(0, 4),
        [...new Set([days[0], days.at(-1)!].map((key) => `${fromDay(key).getMonth() + 1}월`))].join(
          ' – ',
        ),
      ]
    : [year, `${number}월`];
  return (
    <section
      className="month-view"
      aria-label="달력"
      onKeyDown={(event) => {
        if (event.key === 'PageUp' || event.key === 'PageDown') {
          event.preventDefault();
          turn(event.key === 'PageUp' ? -1 : 1);
        }
      }}
    >
      <ViewHead
        title={
          <>
            <h1 className="sr-only">달력</h1>
            <h2 className="month-title">
              {shownYear}년 {shownMonths}
            </h2>
            <div className="day-move">
              <button aria-label={`이전 ${name}`} onClick={() => turn(-1)}>
                <svg viewBox="0 0 7 12" aria-hidden="true">
                  <path d="M6 1 1 6l5 5" />
                </svg>
              </button>
              <button className={here ? 'here' : ''} onClick={() => turn(0)}>
                이번 {name}
              </button>
              <button aria-label={`다음 ${name}`} onClick={() => turn(1)}>
                <svg viewBox="0 0 7 12" aria-hidden="true">
                  <path d="m1 1 5 5-5 5" />
                </svg>
              </button>
            </div>
            <div className="segmented calendar-look" role="group" aria-label="달력 보기">
              {(['month', 'week'] as const).map((view) => (
                <button
                  key={view}
                  aria-pressed={(view === 'week') === byWeek}
                  onClick={() => look(view)}
                >
                  {view === 'month' ? '월' : phone ? '3일' : '주'}
                </button>
              ))}
            </div>
            <p className="month-summary">
              {unread && data.google.busy && 'Google 일정을 읽는 중 · '}
              {byWeek ? '이 주' : '이달'} 집중 <b>{hm(monthFocus)}</b> · 남은 마감{' '}
              <b>{monthDue}개</b>
            </p>
          </>
        }
        tools={
          <>
            <button
              onClick={(event) => {
                const key = days.includes(today) ? today : inMonth[0],
                  from = freeHour(book.of(key), key, now, today);
                void event;
                ctx.open({ type: 'event', start: from, end: from + 3600000 });
              }}
            >
              <Plus className="tool-icon" />새 일정
            </button>
            {tools}
          </>
        }
      >
        <p className="month-legend" aria-hidden="true">
          <i className={`month-mark ${byWeek ? 'did' : 'well'}`} />
          집중한 시간
          {days.some((key) => (focus.get(key) || 0) > 0 && met(key)) && (
            <>
              <i className="month-mark met" />
              목표 채운 날
            </>
          )}
          <i className="month-mark due" />
          마감
          <i className="month-mark plan" />
          시간 계획
          <i className="month-mark event" />
          일정
        </p>
      </ViewHead>
      {byWeek ? (
        <WeekView ctx={ctx} book={book} days={days} flash={flash} openDay={openDay} shell={hours} />
      ) : (
        <div
          className={`month-grid${shape}${carried ? ' carrying' : ''}`}
          ref={grid}
          role="grid"
          aria-label={`${year}년 ${number}월`}
          style={{ '--low': `${LOW}px` } as CSSProperties}
          onPointerLeave={cards.leave}
        >
          <div className="month-week" role="row">
            {WEEKDAYS.map((_, index) => (
              <span key={index} className="month-weekday" role="columnheader">
                {WEEKDAYS[(index + getWeekStart()) % 7]}
              </span>
            ))}
          </div>
          {Array.from({ length: weeks }, (_, week) => {
            const keys = days.slice(week * 7, week * 7 + 7),
              holds = keys.map((key) => book.of(key)),
              lane = lanesOf(holds, keys);
            return (
              <div className="month-week" role="row" key={week}>
                {keys.map((key, column) => {
                  const date = fromDay(key),
                    items = holds[column],
                    seconds = focus.get(key) || 0,
                    reached = met(key),
                    level = Math.max(FLOOR, Math.min(1, seconds / most) * BRIM);
                  // As many lines as the square is high; the last one counts what is left out.
                  const room = Math.max(
                      1,
                      Math.floor(
                        (square.height - NUMBER - (seconds ? FOOT : 4)) /
                          (small ? SMALL_LINE : LINE),
                      ),
                    ),
                    bands = items.filter((item) => item.days),
                    rows: (DayItem | null)[] = [];
                  for (const band of bands) {
                    const at = lane.get(band.id)!;
                    while (rows.length < at) rows.push(null);
                    rows[at] = band;
                  }
                  // What is still ahead has the room first, then what is over, then what is done.
                  const rank = (item: DayItem) =>
                    item.done ? 2 : item.to !== undefined && item.to <= now ? 1 : 0;
                  rows.push(
                    ...items.filter((item) => !item.days).sort((a, b) => rank(a) - rank(b)),
                  );
                  while (rows.length && rows.at(-1) === null) rows.pop();
                  // With room for one line only, the count stands up beside the number instead.
                  const beside = room === 1 && rows.length > 1,
                    cut = beside ? 1 : rows.length > room ? room - 1 : rows.length,
                    drawn = rows.slice(0, cut),
                    hidden = items.length - drawn.filter(Boolean).length;
                  const card = cards.shown?.day === key ? cards.shown : null;
                  const press = (event: MouseEvent<HTMLElement>, id?: string) => {
                    event.stopPropagation();
                    if (dragged.current) return void (dragged.current = false);
                    const cell = event.currentTarget.closest<HTMLElement>('.month-day')!;
                    // Nothing is on it yet: something new goes there.
                    if (!items.length && !seconds) newOn(cell, key);
                    else cards.hold(cell, key, id);
                  };
                  return (
                    <div
                      key={key}
                      role="gridcell"
                      className={`month-day${monthOf(key) === month ? '' : ' other'}${key === today ? ' today' : ''}${key === day ? ' picked' : ''}${seconds ? ' wet' : ''}${card ? (card.held ? ' held' : ' looked') : ''}${(carried?.to && key >= carried.to[0] && key <= carried.to[1]) || (span && key >= span[0] && key <= span[1]) ? ' target' : ''}`}
                      data-day={key}
                      data-card-at=""
                      onPointerDown={(event) => drawOver(event, key)}
                      onContextMenu={(event) => dayMenu(event, key)}
                      onDoubleClick={(event) => {
                        if (!phone && !(event.target as Element).closest('button'))
                          newOn(event.currentTarget, key);
                      }}
                      onClick={press}
                      onPointerOver={(event) => {
                        if (phone || event.pointerType !== 'mouse' || carried || event.buttons)
                          return;
                        if (landed.current === key) return;
                        landed.current = '';
                        const row = (event.target as Element).closest<HTMLElement>('[data-item]');
                        if (items.length || seconds)
                          cards.look(event.currentTarget, key, row?.dataset.item);
                        else cards.leave();
                      }}
                    >
                      <button
                        className="month-date"
                        aria-label={`${date.getMonth() + 1}월 ${date.getDate()}일 ${WEEKDAYS[date.getDay()]}요일${seconds ? `, 집중 ${amount(seconds)}${reached ? ', 목표 채움' : ''}` : ''}${items.length ? `, ${items.length}개` : ''} · ${phone ? '보기' : '타임라인 열기'}`}
                        title={phone ? undefined : '이날 하루 보기'}
                        onClick={(event) => {
                          // On a phone the whole square is the day, and says what is on it first.
                          if (phone) return press(event);
                          event.stopPropagation();
                          openDay(key);
                        }}
                      >
                        <b>{date.getDate()}</b>
                      </button>
                      {seconds > 0 && (
                        <span
                          className={`month-well${key === today && ctx.current?.status === 'running' ? ' stirs' : ''}`}
                          aria-hidden="true"
                        >
                          <Layers
                            height={WELL}
                            share={level}
                            layers={[...layers].flatMap(([id, color]) => {
                              const part = spent.get(key)!.get(id);
                              return part ? [{ id, color, seconds: part }] : [];
                            })}
                          />
                          <span className={`month-focus${reached ? ' met' : ''}`}>
                            {amount(seconds)}
                          </span>
                        </span>
                      )}
                      {/* A goal counted in tasks can be met on a day nothing was timed on. */}
                      {reached && !seconds && (
                        <span className="month-focus met">
                          {dayGoal(data, key, 0)?.value}
                          {settings.dailyGoalType === 'sessions' ? '세션' : '개'}
                        </span>
                      )}
                      <ul className="month-items">
                        {drawn.map((item, index) => {
                          if (!item) return <li key={`gap${index}`} aria-hidden="true" />;
                          const [began, ended] = item.days || [key, key],
                            // Where the band begins to be drawn: its first day, or the week's.
                            leads = began >= key || column === 0,
                            reach = item.days
                              ? Math.min(6 - column, daysBetween(key, ended)) + 1
                              : 1,
                            // Over: what is still ahead stands out from it.
                            past = item.days
                              ? ended < today
                              : item.to !== undefined && item.to <= now;
                          return (
                            <li key={item.id}>
                              {item.days && leads && (
                                <span
                                  className={`month-band pc ${item.kind}${began < key ? ' from' : ''}${daysBetween(key, ended) > 6 - column ? ' on' : ''}${past ? ' past' : ''}${carried?.id === item.id ? ' away' : ''}${flash?.id === item.id ? ' just' : ''}`}
                                  style={
                                    {
                                      '--pc': colourOf(item, data) || '#8a8a88',
                                      width: reach * square.width - 9,
                                    } as CSSProperties
                                  }
                                  aria-hidden="true"
                                >
                                  {item.label}
                                </span>
                              )}
                              <button
                                className={`month-item ${item.kind}${item.days ? ' band' : ''}${item.done ? ' done' : ''}${item.ahead ? ' ahead' : ''}${past ? ' past' : ''}${carried?.id === item.id ? ' away' : ''}${card?.item === item.id ? ' lit' : ''}${!item.days && flash?.id === item.id && flash.day === key ? ' just' : ''}`}
                                data-item={item.id}
                                aria-label={`${item.label}, ${whenOf(item, key)}`}
                                style={
                                  { '--pc': colourOf(item, data) || '#8a8a88' } as CSSProperties
                                }
                                onPointerDown={(event) => grab(event, item, key)}
                                onContextMenu={itemMenu(ctx, item, key, () =>
                                  cards.hold(
                                    grid.current!.querySelector<HTMLElement>(
                                      `[data-day="${key}"]`,
                                    )!,
                                    key,
                                    item.id,
                                  ),
                                )}
                                // A finger is wider than a line: it is the day that is pressed.
                                onClick={(event) => press(event, phone ? undefined : item.id)}
                              >
                                {!item.days && <Mark item={item} data={data} />}
                                {item.at !== undefined && square.width >= TIMED && (
                                  <span className="month-time">{timeOf(item.at)}</span>
                                )}
                                <span className="month-label">{item.label}</span>
                                {item.kind === 'start' && !small && (
                                  <span className="month-tag">시작</span>
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {hidden > 0 && (
                        <button className={`month-more${beside ? ' beside' : ''}`} onClick={press}>
                          +{hidden}
                          {!small && !beside && '개 더'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
