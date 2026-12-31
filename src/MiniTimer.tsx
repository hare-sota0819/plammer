import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Coffee, MoreHorizontal } from 'lucide-react';
import Fill from './Fill';
import type { Snapshot } from './types';
import { beginsIn, calendarName, eventAtHand, isSubject, projectIn, taskIn } from './subjects';
import { calendarEvents } from './day-items';
import { EARLY } from '../electron/at-hand.mjs';
import { clock, countdownStep, elapsed, recordDay, secondsInDay, segments, timeOf } from './utils';

type Props = {
  data: Snapshot;
  now: number;
  error: string;
  command: (name: string, payload?: unknown) => void;
  clearError: () => void;
};

const api = window.focusdesk;
// The bar is drawn at this height and zoomed to whatever the window is.
const HEIGHT = 40;
/** Keeps the bar's look at any window size: everything grows and shrinks together. */
function useZoom() {
  useLayoutEffect(() => {
    const apply = () => {
      document.documentElement.style.zoom = String(innerHeight / HEIGHT);
    };
    apply();
    addEventListener('resize', apply);
    return () => removeEventListener('resize', apply);
  }, []);
  // Ctrl + wheel grows or shrinks it, keeping the shape.
  useEffect(() => {
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      void api.command('widget:scale', { factor: event.deltaY < 0 ? 1.05 : 1 / 1.05, save: true });
    };
    addEventListener('wheel', wheel, { passive: false });
    return () => removeEventListener('wheel', wheel);
  }, []);
}

/**
 * Whether the bar is folded to its mark, and how far along the bar the mark is drawn (it moves
 * in from an end that hangs off the screen). The main process decides, from where the pointer
 * is, and says so; here only what is drawn changes.
 */
function useFold() {
  const [fold, setFold] = useState<{ shift: number } | null>(null);
  useEffect(() => api.onFold(setFold), []);
  return fold;
}
/** The bar stays open while the keyboard is in it, and while it has an error to show. */
function useHold(error: string) {
  const [keys, setKeys] = useState(false);
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        setKeys(false);
      } else if (/^(Tab|Enter| |Arrow.+)$/.test(event.key)) setKeys(true);
    };
    const off = () => setKeys(false);
    addEventListener('keydown', down);
    addEventListener('pointerdown', off);
    addEventListener('blur', off);
    return () => {
      removeEventListener('keydown', down);
      removeEventListener('pointerdown', off);
      removeEventListener('blur', off);
    };
  }, []);
  const on = keys || !!error;
  useEffect(() => {
    void api.command('widget:hold', { on });
  }, [on]);
}

const EDGES = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'] as const;
/** Every edge and corner resizes the window, as a window's frame would. */
function Edges() {
  const drag = (edge: (typeof EDGES)[number]) => (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget,
      from = { x: screenX, y: screenY, width: innerWidth, height: innerHeight },
      startX = event.screenX,
      startY = event.screenY;
    handle.setPointerCapture(event.pointerId);
    let frame = 0,
      dx = 0,
      dy = 0;
    const send = (save: boolean) => void api.command('widget:resize', { edge, from, dx, dy, save });
    const move = (next: PointerEvent) => {
      dx = next.screenX - startX;
      dy = next.screenY - startY;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => send(false));
    };
    const end = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener('pointermove', move);
      send(true);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end, { once: true });
    handle.addEventListener('pointercancel', end, { once: true });
  };
  return (
    <>
      {EDGES.map((edge) => (
        <span
          key={edge}
          className={`mini-edge ${edge}`}
          data-edge={edge}
          title="끌어서 크기 조절"
          onPointerDown={drag(edge)}
        />
      ))}
    </>
  );
}

export default function MiniTimer({ data, now, error, command, clearError }: Props) {
  useZoom();
  useHold(error);
  const fold = useFold(),
    folded = !!fold;
  const timer = data.timer;
  const task = taskIn(data, timer?.taskId);
  const project = projectIn(data, task);
  const projectName = project
    ? project.isEvents && isSubject(task)
      ? calendarName(task, data)
      : project.isInbox
        ? '미분류'
        : project.name.replace('[Coursework] ', '')
    : '';
  const measured = elapsed(timer, now);
  const display = data.settings.clockDisplay;
  const seconds =
    timer?.mode === 'pomo' && display !== 'elapsed'
      ? Math.ceil(Math.max(0, timer.targetSeconds - measured))
      : measured;
  // With no session running, a break in progress takes over the readout.
  const rest = timer ? null : data.rest;
  const restSeconds = rest ? Math.max(0, rest.remainingSeconds - (now - rest.serverNow) / 1000) : 0;
  const running = timer?.status === 'running';
  const today = recordDay(now);
  const completed = data.sessions.filter((session) => secondsInDay(session, today) > 0);
  const total =
    completed.reduce((sum, session) => sum + secondsInDay(session, today), 0) +
    secondsInDay({ segments: segments(timer, now) }, today);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const remainingFraction =
    timer?.mode === 'pomo'
      ? countdownStep(timer.targetSeconds - measured, timer.targetSeconds).fraction
      : 0;
  // How far the pomodoro or the break has come. Without a goal the water
  // fills once an hour.
  const done = rest
    ? 1 - restSeconds / Math.max(1, rest.seconds)
    : timer?.mode === 'pomo'
      ? // Not by whole seconds, as the numerals go: the water would rise in jerks.
        Math.min(1, measured / Math.max(1, timer.targetSeconds))
      : timer?.until
        ? // On an event it is full when that is over.
          Math.min(1, (now - timer.startedAt) / (timer.until - timer.startedAt))
        : timer
          ? (measured % 3600) / 3600
          : 0;
  const tone = rest ? ' rest' : running ? ' on' : timer ? ' held' : '';
  // With nothing going on: the event that is on, which the button here begins as the window's does.
  const idle = !timer && !rest,
    ready = useMemo(
      () => (idle ? eventAtHand(data, calendarEvents(data, now, now + EARLY + 1), now) : undefined),
      // The clock moves four times a second; which event is on changes with the minute.
      [data, idle, Math.floor(now / 5000)],
    );
  // The water, the ring and the mark are the colour of what is timed, or about to be.
  const colour = rest ? '' : timer ? project?.color || '' : ready?.color || '';
  const digits = rest
    ? clock(restSeconds)
    : !timer
      ? '00:00'
      : display === 'hidden'
        ? '· · ·'
        : // Past its goal, how far past: the goal itself is known.
          timer.overtimeFrom
          ? `+${clock(Math.max(0, measured - timer.overtimeFrom))}`
          : clock(seconds);
  const readyNote = ready ? beginsIn(ready, now) || '지금 일정' : '',
    begin = ready ? `${ready.title} 시작` : '바로 시작';
  const timingLabel = !timer
    ? '준비'
    : timer.status === 'paused'
      ? '일시정지'
      : timer.mode === 'pomo' && display !== 'elapsed'
        ? '남은 시간'
        : timer.overtimeFrom
          ? timer.event
            ? '일정을 넘긴 시간'
            : '목표를 넘긴 시간'
          : timer.until
            ? `${timeOf(timer.until)}까지`
            : '경과 시간';

  return (
    <div
      className={`mini-timer-window${folded ? ' folded' : ''}`}
      // Sent in screen units; the page is zoomed by the window's height.
      style={{ '--shift': `${((fold?.shift || 0) * HEIGHT) / innerHeight}px` } as CSSProperties}
    >
      <div
        className={`mini-timer-bar pc${colour ? ' tinted' : ''}`}
        style={{ '--pc': colour || project?.color || 'var(--bar-2)' } as CSSProperties}
        aria-label="미니 타이머"
        inert={folded}
      >
        <div className="mini-play">
          {timer?.mode === 'pomo' && (
            <svg
              className={`mini-pomo-circle${running ? '' : ' held'}`}
              viewBox="0 0 28 28"
              role="img"
              aria-label={`남은 시간 ${Math.round(remainingFraction * 100)}%`}
            >
              <circle cx="14" cy="14" r="13" />
              <circle cx="14" cy="14" r="13" pathLength={1} strokeDasharray={`${done} 1`} />
            </svg>
          )}
          <button
            className={running ? 'on' : undefined}
            aria-label={running ? '일시정지' : timer ? '계속하기' : begin}
            title={running ? '일시정지' : timer ? '계속하기' : begin}
            onClick={() => command(running ? 'timer:pause' : timer ? 'timer:resume' : 'timer:bare')}
          >
            <svg className={running ? '' : 'play'} viewBox="0 0 16 16" aria-hidden="true">
              {running ? <path d="M2 1h4v14H2zM10 1h4v14h-4z" /> : <path d="M3 0.5v15l12-7.5z" />}
            </svg>
          </button>
          {/* What the folded bar shows: what is going on, without a number that moves. */}
          <span className="mini-mark" aria-hidden="true">
            {rest ? (
              <Coffee />
            ) : !timer ? (
              <i className="idle" />
            ) : running ? (
              <i className="on" />
            ) : (
              <svg viewBox="0 0 16 16">
                <path d="M3 2h3.5v12H3zM9.5 2H13v12H9.5z" />
              </svg>
            )}
          </span>
        </div>
        <button
          className="mini-session"
          aria-label="메인 앱 열기"
          title={
            task
              ? `${task.title}${projectName ? ` · ${projectName}` : ''} · ${timingLabel} · 메인 앱 열기 · 우클릭: 업무 바꾸기`
              : ready
                ? `${ready.title} · ${readyNote} · 메인 앱 열기 · 우클릭: 업무 고르기`
                : '업무 선택 · 메인 앱 열기 · 우클릭: 업무 고르기'
          }
          onClick={() => command('main:show')}
          // The task's name is also where to move on from: its menu lists the tasks to switch to.
          onContextMenu={(event) => {
            event.preventDefault();
            command('widget:tasks');
          }}
        >
          {/* The time, and water that has risen as far as it has come, as in the main window. */}
          <span className={`mini-time${tone}`}>
            <strong className="mini-session-time">{digits}</strong>
            <span className="mini-water">
              <Fill
                glass
                level={done}
                running={running || !!rest}
                counting={!!timer || !!rest}
                knock={digits.slice(0, -3)}
              />
            </span>
          </span>
          <span className="mini-task-line">
            <span className="mini-task-name">
              {rest ? (rest.long ? '긴 휴식' : '휴식') : task?.title || ready?.title || '업무 선택'}
            </span>
            {!rest && task && projectName && (
              <span className="mini-project-name">{projectName}</span>
            )}
            {ready && <span className="mini-project-name">{readyNote}</span>}
          </span>
        </button>

        <div className="mini-total" title="오늘 실제 집중한 시간 · 일시정지 시간 제외">
          <span className="mini-metric-label">오늘</span>
          <strong>
            {hours > 0 && (
              <>
                {hours}
                <span>h </span>
              </>
            )}
            {minutes}
            <span>m</span>
          </strong>
        </div>

        {error && (
          <button className="mini-error" role="alert" title={error} onClick={clearError}>
            !
          </button>
        )}
        <div className="mini-controls">
          <button
            aria-label="세션 종료"
            title="세션 종료"
            disabled={!timer}
            onClick={() => command('timer:stop')}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="3" y="3" width="10" height="10" rx="1" />
            </svg>
          </button>
          <button aria-label="위젯 메뉴" title="위젯 메뉴" onClick={() => command('widget:menu')}>
            <MoreHorizontal />
          </button>
        </div>
      </div>
      {folded ? (
        // The pointer resting on the mark opens the bar; so do a click and a tap. From the
        // keyboard, the first key that moves around opens it (see useHold).
        <button
          className="mini-unfold"
          aria-label="미니 타이머 펼치기"
          onClick={() => command('widget:open')}
        />
      ) : (
        <Edges />
      )}
    </div>
  );
}
