import { useRef } from 'react';
import type { Ctx } from './ctx';
import { isWeb, usePhone, usePullDown } from './phone';
import type { CalendarEvent, Task } from './types';
import { SWITCH } from './picker-box';
import Digits from './Digits';
import Fill from './Fill';
import Slip from './Slip';
import { beginsIn, isLoose, isSubject, taskIn } from './subjects';
import { clock, countdownStep, elapsed, span, timeOf } from './utils';

/**
 * The timer, along the bottom of the window in every view. While a session is open it shows that
 * session's task; otherwise it is ready to start the selected one.
 */
export default function TimerBar({
  ctx,
  selected,
  event,
  mode,
  setMode,
  minutes,
  setMinutes,
  validMinutes,
  busy,
  onToggle,
  onOpen,
  sheet = false,
  setSheet = () => {},
}: {
  ctx: Ctx;
  selected?: Task;
  /** An event that is on: with no task chosen the timer is ready for that. */
  event?: CalendarEvent;
  mode: 'pomo' | 'free';
  setMode: (mode: 'pomo' | 'free') => void;
  minutes: string;
  setMinutes: (minutes: string) => void;
  validMinutes: boolean;
  busy: boolean;
  /** Starts the selected task, or pauses and resumes the open session. */
  onToggle: () => void;
  /** Brings the bar's task into view. */
  onOpen: (task: Task) => void;
  /** On a phone: whether the bar is opened into a sheet, and the way to say so. */
  sheet?: boolean;
  setSheet?: (open: boolean) => void;
}) {
  const { data, now, current, run } = ctx,
    settings = data.settings;
  // On a phone the bar is one line; pressing it opens the whole timer as a sheet.
  const phone = usePhone(),
    open = phone && sheet;
  const bar = useRef<HTMLElement>(null),
    grip = useRef<HTMLButtonElement>(null);
  usePullDown(grip, bar, () => setSheet(false), open);
  const task = current ? taskIn(data, current.taskId) : selected,
    // An event that is on: its focus goes on until it is over.
    until = current?.until || 0,
    rest = current ? null : data.rest,
    pending = current || rest ? null : data.pendingRest,
    ready = current || rest || selected ? undefined : event,
    // Begun with nothing chosen: where a task would stand it asks what this is.
    loose = !!current && isLoose(task),
    // The phone's one line has room for no more than this.
    ask = phone && !open ? '무엇을 하나요?' : '무엇을 하고 있나요?';
  const running = current?.status === 'running',
    shownMode = current ? current.mode : ready ? 'free' : mode,
    spent = elapsed(current, now),
    target = current ? current.targetSeconds : Math.max(1, Number(minutes) || 30) * 60;
  const step = rest
    ? countdownStep(rest.remainingSeconds - (now - rest.serverNow) / 1000, rest.seconds)
    : countdownStep(target - spent, target);
  const countdown = !!rest || shownMode === 'pomo';
  // How far the countdown has come, for the water: the numerals go by whole seconds, and water
  // that did would be seen to rise in jerks, one a second, where the time is short.
  const left = rest ? rest.remainingSeconds - (now - rest.serverNow) / 1000 : target - spent,
    whole = rest ? rest.seconds : target,
    come = whole > 0 ? 1 - Math.max(0, Math.min(whole, left)) / whole : 0;
  // The water is the colour of what is timed, or about to be: which it is can be told at a glance.
  // Time without a name has none, and is the app's own.
  const tint = rest
    ? ''
    : current
      ? loose
        ? ''
        : ctx.project(task)?.color || ''
      : ready
        ? ready.color || ''
        : ctx.project(selected)?.color || '';
  // 'elapsed' counts a pomodoro up; 'hidden' keeps only the line so the clock is no distraction.
  const hidden = !rest && settings.clockDisplay === 'hidden',
    digits = hidden
      ? '· · ·'
      : countdown
        ? clock(
            !rest && settings.clockDisplay === 'elapsed' ? target - step.remaining : step.remaining,
          )
        : clock(spent);
  const breakAfter =
    settings.breakMode === 'fixed'
      ? ` 뒤 ${settings.breakMinutes}분 쉬기`
      : settings.breakMode === 'ratio'
        ? ' 뒤 쉬기'
        : '';
  // Past an hour the numerals are two more, and the phone's large ones are set smaller for it.
  const long = digits.length > 5 && !hidden ? ' long' : '';
  // How far a countdown has come, and what it counts toward.
  const past = current?.overtimeFrom ? `+ ${span(spent - current.overtimeFrom)}` : '';
  const goal = rest
    ? `${Math.round(rest.seconds / 60)}분 휴식`
    : countdown
      ? `${Math.round(target / 60)}분 집중${breakAfter}`
      : until || ready
        ? `${timeOf(until || ready!.end)}까지`
        : current?.overtimeFrom
          ? `${current.event ? '일정' : '목표'} ${span(current.overtimeFrom)} ${past}`
          : '경과 시간';
  /** What is going on, and after it the detail a one-line bar can do without. */
  const status = (): [string, string?] => {
    if (rest)
      return [
        `${rest.long ? '긴 휴식' : '휴식'} 중`,
        ` · ${timeOf(now + step.remaining * 1000)}에 끝나요`,
      ];
    // Not said to be on before it is: begun now, the minutes until then are still its own. The
    // phone's one line has room for when, and not for whose calendar it is.
    if (ready) {
      const when = beginsIn(ready, now) || '지금 일정';
      return [
        phone && !open ? when : `${ready.calendar} · ${when}`,
        ` · ${timeOf(ready.end)}에 끝나요`,
      ];
    }
    if (!task) return [''];
    const project = ctx.projectName(task),
      name = project && `${project} · `;
    if (!current) return [project, ` · 이 업무 누적 ${span(ctx.taskSeconds(task.id))}`];
    if (!running) return [`${name}잠시 멈춤`];
    if (until) return [`${name}집중 중`, ` · ${timeOf(until)}에 끝나요`];
    if (current.overtimeFrom && current.event)
      return phone
        ? [`일정 ${span(current.overtimeFrom)} ${past}`]
        : [`${name}집중 중`, ' · 일정 시간이 끝났어요'];
    if (current.overtimeFrom)
      return phone
        ? [`목표 ${span(current.overtimeFrom)} ${past}`]
        : [`${name}집중 중`, ` · 목표 ${Math.round(current.overtimeFrom / 60)}분 넘김`];
    return current.mode === 'pomo'
      ? [
          `${name}집중 중`,
          ` · ${timeOf(now + step.remaining * 1000)}에 끝나${breakAfter ? '고 쉬어요' : '요'}`,
        ]
      : [`${name}집중 중`];
  };
  const [state, detail] = status();
  // Which step of the task the session counts toward, said on a phone's opened timer.
  const stepId = current ? current.stepId : task?.activeStep,
    stepTitle = task?.steps.find((item) => item.id === stepId)?.title.split('\n')[0];
  const blocked =
    busy ||
    (!current &&
      !ready &&
      (task?.completed || task?.archived || (mode === 'pomo' && !validMinutes)));
  return (
    <>
      {/* The sheet leaves the bar's place in the row; the gap keeps what is above from jumping. */}
      {open && (
        <button className="bar-scrim" aria-label="타이머 접기" onClick={() => setSheet(false)} />
      )}
      {open && <div className="bar-gap" />}
      <section
        ref={bar}
        className={`timer-bar${open ? ' open' : ''}${current ? ' busy' : ''}${rest ? ' resting' : ''}`}
        aria-label="집중 타이머"
      >
        {open && (
          <button
            ref={grip}
            className="sheet-grab"
            aria-label="타이머 접기"
            onClick={() => setSheet(false)}
          >
            <i />
          </button>
        )}
        {!open && <Slip ctx={ctx} />}
        <div
          className="bar-task pc"
          style={
            {
              '--pc': ctx.project(task)?.color || ready?.color || 'var(--bar-2)',
            } as React.CSSProperties
          }
        >
          {task ? (
            <button
              className={`bar-open${loose ? ' ask' : ''}`}
              title={loose ? '이름 붙이기' : task.title}
              aria-expanded={phone && !(loose && open) ? open : undefined}
              {...(loose ? { [SWITCH]: 'any', 'aria-haspopup': 'dialog' as const } : {})}
              onClick={(press) => {
                if (phone && !open) return setSheet(true);
                if (loose) return ctx.nameTime([current!.id], press.currentTarget);
                setSheet(false);
                onOpen(task);
              }}
            >
              <i />
              <span>
                <b>{loose ? ask : task.title}</b>
                <small className="num">
                  {state}
                  {detail && <em>{detail}</em>}
                </small>
              </span>
              {/* Another task is being looked at: the way back to the one being timed. */}
              {!phone && current && !loose && task.id !== ctx.selectedId && <u>열기</u>}
            </button>
          ) : ready ? (
            // What it is ready for can still be another thing: pressed, it lists the others.
            <button
              className="bar-open"
              title={ready.title}
              aria-haspopup="dialog"
              {...{ [SWITCH]: 'any' }}
              onClick={(press) => ctx.pick(press.currentTarget)}
            >
              <i />
              <span>
                <b>{ready.title}</b>
                <small className="num">
                  {state}
                  {detail && <em>{detail}</em>}
                </small>
              </span>
            </button>
          ) : (
            <button
              className="bar-open bar-none"
              aria-haspopup="dialog"
              {...{ [SWITCH]: 'any' }}
              onClick={(event) => ctx.pick(event.currentTarget)}
            >
              {state ? (
                <>
                  {state}
                  {detail}
                </>
              ) : phone ? (
                '집중할 업무 고르기'
              ) : (
                '업무를 고르거나 바로 시작해요'
              )}
            </button>
          )}
        </div>
        <div className="bar-clock">
          <button
            className={`bar-play${running ? ' on' : ''}`}
            aria-label={running ? '일시정지' : '시작'}
            title={running ? '일시정지' : current ? '계속하기' : '시작'}
            disabled={blocked}
            onClick={onToggle}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              {/* The triangle is two halves, which draw apart into the two bars. */}
              <path d={running ? 'M2 1L6 1L6 15L2 15Z' : 'M3 0.5L9.2 4.4L9.2 11.6L3 15.5Z'} />
              <path d={running ? 'M10 1L14 1L14 15L10 15Z' : 'M9 4.25L15 8L15 8L9 11.75Z'} />
            </svg>
          </button>
          {/* The time, and beside it water that has risen as far as the session has come: bright
              while it runs, colourless and still while it waits, plain for a break. */}
          <div
            className={`bar-time${rest ? ' rest' : running ? ' on' : current ? ' held' : ''}${tint ? ' tinted' : ''}`}
            style={tint ? ({ '--pc': tint } as React.CSSProperties) : undefined}
          >
            <div className="bar-face">
              <Digits
                className={`timer-digits num${long}`}
                text={digits}
                seconds={countdown ? step.remaining : spent}
              />
              <small className="num">{goal}</small>
              {past && <small className="bar-past num">{past}</small>}
            </div>
            {countdown ? (
              <div
                className="bar-water timer-progress"
                role="progressbar"
                aria-label={rest ? '휴식' : '집중'}
                aria-valuemin={0}
                aria-valuemax={rest ? rest.seconds : target}
                aria-valuenow={(rest ? rest.seconds : target) - step.remaining}
                data-remaining-seconds={step.remaining}
              >
                <Fill
                  glass
                  level={come}
                  running={running || !!rest}
                  counting={!!current || !!rest}
                  knock={Math.floor(step.remaining / 60)}
                />
              </div>
            ) : (
              /* An event's fills by its end. With nothing to count towards it does once an hour. */
              <div className="bar-water">
                <Fill
                  glass
                  level={
                    !current
                      ? 0
                      : until
                        ? Math.min(1, (now - current.startedAt) / (until - current.startedAt))
                        : (spent % 3600) / 3600
                  }
                  running={running}
                  counting={!!current}
                  knock={Math.floor(spent / 60)}
                />
              </div>
            )}
          </div>
        </div>
        {open && task && current && !loose && (
          <dl className="bar-facts">
            {stepTitle && (
              <div>
                <dt>지금 할 단계</dt>
                <dd>{stepTitle}</dd>
              </div>
            )}
            <div>
              <dt>{isSubject(task) ? '이 일정' : '이 업무'} 누적</dt>
              <dd className="num">{span(ctx.taskSeconds(task.id))}</dd>
            </div>
          </dl>
        )}
        <div className="bar-options">
          {rest && (
            <button className="bar-skip" onClick={() => void run('break:skip')}>
              휴식 건너뛰기
            </button>
          )}
          {pending && (
            <>
              <button className="strong bar-rest" onClick={() => void run('break:start')}>
                {pending.long ? '긴 휴식' : '휴식'} {Math.round(pending.seconds / 60)}분 시작
              </button>
              <button className="bar-skip" onClick={() => void run('break:skip')}>
                휴식 건너뛰기
              </button>
            </>
          )}
          {current && (
            <button
              className="strong bar-stop"
              aria-label="세션 종료"
              disabled={busy}
              onClick={() => void run('timer:stop')}
            >
              종료
            </button>
          )}
          {(current?.mode === 'pomo' || !!until) && (
            <button className="bar-extend" onClick={() => void run('timer:extend', { minutes: 5 })}>
              5분 연장
            </button>
          )}
          <div className="bar-mode" role="group" aria-label="측정 모드">
            <button
              aria-pressed={shownMode === 'pomo'}
              disabled={!!current || !!ready}
              onClick={() => setMode('pomo')}
            >
              뽀모도로
            </button>
            {shownMode === 'pomo' && (
              <label className={validMinutes ? '' : 'wrong'}>
                <input
                  aria-label="집중 시간 (분)"
                  aria-invalid={!validMinutes}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={3}
                  value={current ? current.targetSeconds / 60 : minutes}
                  disabled={!!current || !!ready}
                  onChange={(event) => {
                    if (/^\d{0,3}$/.test(event.target.value)) setMinutes(event.target.value);
                  }}
                />
                {validMinutes ? '분' : '1–240분으로'}
              </label>
            )}
            <button
              aria-pressed={shownMode === 'free'}
              disabled={!!current || !!ready}
              onClick={() => setMode('free')}
            >
              자율 측정
            </button>
          </div>
          {!isWeb && (
            <button title="플로팅 위젯 열기" onClick={() => void run('widget:show')}>
              미니 타이머
            </button>
          )}
        </div>
      </section>
    </>
  );
}
