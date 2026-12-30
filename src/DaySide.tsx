import type { ReactNode } from 'react';
import { CalendarClock, Clock, Pencil, Tag, X } from 'lucide-react';
import type { Ctx } from './ctx';
import type { Task } from './types';
import { TimerExtras } from './StudyPanels';
import { isLoose, taskIn } from './subjects';
import { SWITCH } from './picker-box';
import Empty from './Empty';
import { usePhone } from './phone';
import { isMac, keyLabel } from './platform';
import {
  compareDue,
  dayKey,
  daysBetween,
  dayRange,
  duration,
  fromDay,
  notStarted,
  periodText,
  shortDay,
  span,
  timeOf,
} from './utils';

const pc = (color?: string) => ({ '--pc': color || 'var(--text-3)' }) as React.CSSProperties;

/** The selected task: what it is, how far along it is, and what can be done with it. */
export function TaskPanel({
  ctx,
  task,
  onNext,
  onFold,
  onTag,
  onFocus,
  onStart,
  length,
}: {
  ctx: Ctx;
  task: Task;
  onNext: () => void;
  onFold: () => void;
  onTag: (tag: string) => void;
  /** On a phone, where the panel is a sheet: starts this task, or opens its running timer. */
  onFocus?: () => void;
  /** Starts this task, saving the session of another one that is open. */
  onStart: () => void;
  /** How it would be timed: "30분", or "자율 측정". */
  length: string;
}) {
  const { data, run } = ctx,
    range = dayRange(ctx.day),
    calendarDay = dayKey(new Date(ctx.now));
  const plans = data.plans
    .filter(
      (plan) => plan.taskId === task.id && plan.endAt > range.start && plan.startAt < range.end,
    )
    .sort((a, b) => a.startAt - b.startAt);
  const period = [periodText(task, calendarDay), task.needsDate ? '날짜 미정' : '']
    .filter(Boolean)
    .join(' · ');
  // In a phone's sheet every row starts with a small picture of what it is.
  const lead = (icon: ReactNode) =>
    onFocus ? (
      <i className="row-icon" aria-hidden="true">
        {icon}
      </i>
    ) : null;
  return (
    <section className="task-panel" aria-label="선택한 업무">
      <div className="task-panel-top">
        {/* The project and the task are also where to move on from: each opens the list to pick another. */}
        <button
          type="button"
          className="switch pc"
          style={pc(ctx.project(task)?.color)}
          aria-haspopup="dialog"
          aria-label={`프로젝트 바꾸기: ${ctx.projectName(task)}`}
          title="다른 프로젝트의 업무 고르기"
          {...{ [SWITCH]: 'project' }}
          onClick={(event) => ctx.pick(event.currentTarget)}
        >
          <i />
          <span>{ctx.projectName(task)}</span>
        </button>
        <button
          className={`quiet${onFocus ? ' round' : ''}`}
          aria-label="선택한 업무 수정"
          onClick={() => ctx.open({ type: 'task', task })}
        >
          {onFocus ? <Pencil size={18} /> : '수정'}
        </button>
        <button
          className={`quiet${onFocus ? ' round' : ''}`}
          aria-label={onFocus ? '닫기' : '업무 접기'}
          onClick={onFold}
        >
          {onFocus ? <X size={20} /> : '접기'}
        </button>
      </div>
      <h2 className="task-name">
        <button
          type="button"
          className="switch"
          aria-haspopup="dialog"
          aria-label={`업무 바꾸기: ${task.title}`}
          title={`${task.title} · 이 프로젝트의 다른 업무 고르기 (${keyLabel('P')})`}
          {...{ [SWITCH]: 'task' }}
          onClick={(event) => ctx.pick(event.currentTarget, task.projectId)}
        >
          {task.title}
        </button>
      </h2>
      {!task.completed && period && <p className="task-period num">{period}</p>}
      {onFocus && !task.completed && (
        <button className="primary task-focus" onClick={onFocus}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3.5 1.2v13.6L14.5 8z" />
          </svg>
          {ctx.current?.taskId === task.id
            ? ctx.current.status === 'running'
              ? `집중 중 · ${ctx.chip}`
              : `잠시 멈춤 · ${ctx.chip}`
            : '집중 시작'}
        </button>
      )}
      {/* The bar below is busy with another task; this is where timing moves over to this one. */}
      {!onFocus && !task.completed && ctx.current && ctx.current.taskId !== task.id && (
        <button
          className="task-start num"
          title={`‘${taskIn(data, ctx.current.taskId)?.title || '재던 업무'}’ 기록은 저장하고 이 업무를 재요`}
          onClick={onStart}
        >
          <svg viewBox="0 0 13 16" aria-hidden="true">
            <path d="M0 0v16l13-8z" />
          </svg>
          집중 시작 <small>{length}</small>
        </button>
      )}
      <TimerExtras
        data={data}
        task={task}
        day={ctx.today}
        run={run}
        seconds={ctx.taskSeconds}
        onNext={onNext}
        onToast={ctx.toast}
      />
      <div className="side-row">
        <span>{lead(<Clock size={20} />)}이 업무 누적</span>
        <b className="num">{duration(ctx.taskSeconds(task.id))}</b>
        <button
          aria-label="이 업무에 기록 추가"
          title="타이머 없이 한 시간을 적어요"
          onClick={() => ctx.open({ type: 'addSession', taskId: task.id })}
        >
          기록 추가
        </button>
      </div>
      {isMac ? (
        <div className="side-row">
          <span>작업 시간</span>
          <button onClick={() => ctx.open({ type: 'schedule', task })}>작업 시간 예약</button>
        </div>
      ) : (
        (plans.length > 0 || !task.completed) && (
          <div className="side-row">
            <span>{lead(<CalendarClock size={20} />)}시간 계획</span>
            {plans.map((plan) => (
              <button
                key={plan.id}
                className="num"
                aria-label={`${timeOf(plan.startAt)}–${timeOf(plan.endAt)} 계획 열기`}
                onClick={() => ctx.open({ type: 'planDetail', plan })}
              >
                {timeOf(plan.startAt)}–{timeOf(plan.endAt)}
              </button>
            ))}
            {!task.completed && (
              <button
                aria-label="시간 계획 추가"
                onClick={() => ctx.open({ type: 'plan', taskId: task.id })}
              >
                추가
              </button>
            )}
          </div>
        )
      )}
      {task.tags.length > 0 && (
        <div className="side-row">
          <span>{lead(<Tag size={20} />)}태그</span>
          {task.tags.map((tag) => (
            <button key={tag} onClick={() => onTag(tag)}>
              #{tag}
            </button>
          ))}
        </div>
      )}
      {task.notes && <p className="task-memo">{task.notes}</p>}
      {task.reminderId && (
        <p className="task-memo">미리알림 연결됨{task.dirty ? ' · 변경 대기' : ''}</p>
      )}
      <button
        className="secondary wide task-finish"
        onClick={() => ctx.finish(task, !task.completed)}
      >
        {task.completed ? '완료 취소' : '업무 완료'}
      </button>
    </section>
  );
}

const amount = (seconds: number) => (seconds < 60 ? duration(seconds) : span(seconds));
/** "마감 내일", "마감 12월 30일": near and missed deadlines stand out. */
function due(date: string, today: string): ReactNode {
  const left = daysBetween(today, date);
  if (left > 1) {
    const at = fromDay(date);
    return `마감 ${at.getMonth() + 1}월 ${at.getDate()}일`;
  }
  return (
    <>
      마감 <strong>{left === 1 ? '내일' : left === 0 ? '오늘' : `${-left}일 지남`}</strong>
    </>
  );
}

/**
 * Unfinished work with no time set on the day being looked at, the nearest deadline first and what
 * is not to be started yet at the end. A day gone by says first what was done on it.
 */
export function Unscheduled({
  ctx,
  tasks,
  matches,
  newTask,
}: {
  ctx: Ctx;
  tasks: Task[];
  matches: (task: Task) => boolean;
  newTask: (title?: string) => void;
}) {
  const phone = usePhone(),
    range = dayRange(ctx.day),
    calendarDay = dayKey(new Date(ctx.now));
  const planned = new Set(
    ctx.data.plans
      .filter((plan) => plan.endAt > range.start && plan.startAt < range.end)
      .map((plan) => plan.taskId),
  );
  // On a day ahead, work that starts by then can be given a time.
  const from = ctx.day > calendarDay ? ctx.day : calendarDay,
    waiting = (task: Task) => notStarted(task, from);
  const list = tasks
      .filter((task) => !planned.has(task.id))
      .sort((a, b) => Number(waiting(a)) - Number(waiting(b)) || compareDue(a, b)),
    count = list.filter((task) => !waiting(task)).length;
  const worked =
    ctx.day < ctx.today
      ? [...ctx.data.tasks, ...ctx.data.subjects]
          .filter((task) => ctx.dayTaskSeconds(task.id) >= 1 && matches(task))
          .sort((a, b) => ctx.dayTaskSeconds(b.id) - ctx.dayTaskSeconds(a.id))
      : [];
  return (
    <>
      {worked.length > 0 && (
        <section className="unscheduled day-worked" aria-label="이날 한 일">
          <h2>
            이날 한 일<em className="num">{worked.length}</em>
          </h2>
          <ul>
            {worked.map((task) => (
              <li
                key={task.id}
                className={`pc${ctx.selectedId === task.id ? ' selected' : ''}${isLoose(task) ? ' unnamed' : ''}`}
                style={pc(ctx.project(task)?.color)}
                onContextMenu={(event) => ctx.taskMenu(event, task)}
              >
                <i />
                <button className="un-open" title={task.title} onClick={() => ctx.selectTask(task)}>
                  <b>{task.title}</b>
                  <span>
                    {ctx.projectName(task)}
                    {task.completed && ' · 완료'}
                  </span>
                </button>
                <b className="un-time num">{amount(ctx.dayTaskSeconds(task.id))}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="unscheduled" aria-label="시간을 안 정한 업무">
        {/* With no work at all the words under it say so, and larger. */}
        {(!phone || list.length > 0 || planned.size > 0) && (
          <h2>
            시간을 안 정한 업무<em className="num">{count}</em>
          </h2>
        )}
        {count > 0 && (
          <p className="side-hint">
            {phone || isMac || ctx.day < ctx.today ? (
              <>
                <b>+</b> 버튼을 누르면 {ctx.day === ctx.today ? '오늘' : '이날'} 시간표에 넣을 수
                있어요
              </>
            ) : (
              <>
                시간표로 끌어다 놓거나 <b>+</b>를 누르면 시간이 정해져요
              </>
            )}
          </p>
        )}
        <button className="new-task" onClick={() => newTask()}>
          새 업무 추가<span aria-hidden="true">＋</span>
        </button>
        {!list.length &&
          (ctx.data.tasks.some((task) => !task.archived && !task.completed) ? (
            <Empty small title={planned.size ? '모두 제자리를 찾았어요' : '여기에는 없어요'}>
              {planned.size && '남은 업무에 빠짐없이 시간이 정해져 있어요.'}
            </Empty>
          ) : (
            <Empty
              small={!phone}
              title={phone ? '머릿속에 있는 일부터 적어 볼까요?' : '아직 적어 둔 게 없어요'}
              first={!phone ? undefined : ctx.data.settings.useMode === 'work' ? 'work' : 'study'}
              onFirst={newTask}
            >
              {phone
                ? '적어 두면 잠깐 잊고 있어도 돼요.'
                : '하나만 적어도 바로 시작하거나 시간표에 놓을 수 있어요.'}
            </Empty>
          ))}
        <ul>
          {list.map((task) => (
            <li
              key={task.id}
              className={`pc${ctx.selectedId === task.id ? ' selected' : ''}`}
              style={pc(ctx.project(task)?.color)}
              onContextMenu={(event) => ctx.taskMenu(event, task)}
              // Dragged onto the day, it gets its time where it is let go.
              draggable={!phone && !isMac}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', task.title);
                ctx.carry(task);
              }}
              onDragEnd={() => ctx.carry(null)}
            >
              <i />
              <button className="un-open" title={task.title} onClick={() => ctx.selectTask(task)}>
                <b>{task.title}</b>
                <span>
                  {ctx.projectName(task)}
                  {waiting(task) ? (
                    <> · {shortDay(task.startDate)}부터</>
                  ) : (
                    task.dueDate && <> · {due(task.dueDate, calendarDay)}</>
                  )}
                </span>
              </button>
              <button
                className="un-add"
                aria-label={`${task.title} 시간 정하기`}
                title="시간 정하기"
                onClick={() =>
                  ctx.open(isMac ? { type: 'schedule', task } : { type: 'plan', taskId: task.id })
                }
              >
                <svg viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M6 1v10M1 6h10" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
