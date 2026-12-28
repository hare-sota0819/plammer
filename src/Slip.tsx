import type { Ctx } from './ctx';
import { span, timeOf } from './utils';
import './slip.css';

/** A slip of paper the timer prints when a session is over: what was done, and the day so far. */
export default function Slip({ ctx }: { ctx: Ctx }) {
  const { data, finished, clearFinished } = ctx;
  if (!finished) return null;
  const { session, total } = finished,
    task = data.tasks.find((item) => item.id === session.taskId),
    settings = data.settings;
  // Only a goal set in hours can be read off the day's sum; without one the sum stands alone.
  const met = settings.dailyGoalType === 'time' && total >= settings.dailyGoalTarget * 60;
  return (
    <div className="slip-well">
      <section className={`slip${met ? ' met' : ''}`} key={session.id} role="status">
        <header>
          <b>{task?.title || '보관한 업무'}</b>
          <span>{ctx.projectName(task)}</span>
        </header>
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
        <footer>
          <button
            onClick={() => {
              clearFinished();
              ctx.open({ type: 'editSession', session });
            }}
          >
            고치기
          </button>
          <button onClick={clearFinished}>닫기</button>
        </footer>
      </section>
    </div>
  );
}
