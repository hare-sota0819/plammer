import type { Ctx } from './ctx';
import type { TimerState } from './types';
import { dayGoal } from './day-goal';
import { isLoose, isSubject, taskIn } from './subjects';
import { SWITCH } from './picker-box';
import { recordDay, span, timeOf } from './utils';
import './slip.css';

/** A slip of paper the timer prints when a session is over: what was done, and the day so far. */
export default function Slip({ ctx }: { ctx: Ctx }) {
  const { data, finished, clearFinished } = ctx;
  if (!finished) return null;
  const { session, total } = finished,
    task = taskIn(data, session.taskId),
    // Timed with nothing chosen: the slip asks, and is an ordinary one once it has been told.
    loose = isLoose(task),
    // Only a goal set in hours can be read off the day's sum; without one the sum stands alone.
    goal = dayGoal(data, recordDay(session.endedAt - 1), total),
    met = goal?.type === 'time' && goal.reached;
  // Stopped a moment too soon: the last one can be gone on with, as if it had only been paused.
  const latest = !data.sessions.some((other) => other.endedAt > session.endedAt),
    open =
      latest &&
      !data.timer &&
      !!task &&
      !task.completed &&
      !task.archived &&
      ['pomo', 'free'].includes(session.mode) &&
      ctx.now - session.endedAt < 3600000;
  return (
    <div className="slip-well">
      <section className={`slip${met ? ' met' : ''}`} key={session.id} role="status">
        {loose ? (
          <button
            className="slip-ask"
            aria-haspopup="dialog"
            {...{ [SWITCH]: 'name' }}
            onClick={(press) => ctx.nameTime([session.id], press.currentTarget)}
          >
            무엇을 했나요?
          </button>
        ) : (
          <header>
            <b>{task?.title || '보관한 업무'}</b>
            <span>{ctx.projectName(task)}</span>
          </header>
        )}
        <strong>{session.seconds < 60 ? '1분 미만' : span(session.seconds)}</strong>
        <dl className="num">
          <div>
            <dt>시작</dt>
            <dd>{timeOf(session.startedAt)}</dd>
          </div>
          <div>
            <dt>끝</dt>
            <dd>{timeOf(session.endedAt)}</dd>
          </div>
          <div className="sum">
            <dt>오늘</dt>
            <dd>
              <mark>{total < 60 ? '1분 미만' : span(total)}</mark>
            </dd>
          </div>
        </dl>
        {/* The day's goal is met: the moment to show it to someone. */}
        {met && (
          <p className="slip-met">
            하루 목표를 채웠어요
            <button
              onClick={() => {
                clearFinished();
                ctx.open({ type: 'sticker', day: recordDay(session.endedAt - 1) });
              }}
            >
              스티커 만들기
            </button>
          </p>
        )}
        <footer>
          {open && (
            <button
              onClick={() =>
                void ctx.run<TimerState>('timer:reopen', { id: session.id }).then((done) => {
                  if (!done) return;
                  if (!isSubject(task)) ctx.selectTask(task!);
                  clearFinished();
                  // Its event had ended it: it goes on from there, and that is said.
                  if (done.event && (done.segmentStart ?? Infinity) < session.endedAt)
                    ctx.toast(`${timeOf(session.endedAt)}부터 이어서 재고 있어요.`);
                })
              }
            >
              이어서 재기
            </button>
          )}
          <button
            onClick={() => {
              clearFinished();
              ctx.open({ type: 'editSession', session });
            }}
          >
            고치기
          </button>
          <button onClick={clearFinished}>{loose ? '나중에' : '닫기'}</button>
        </footer>
      </section>
    </div>
  );
}
