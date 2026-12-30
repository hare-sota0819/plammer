import { useState, type FormEvent } from 'react';
import { Clock } from 'lucide-react';
import type { Session, Snapshot } from './types';
import { taskIn } from './subjects';
import { DateTimeRow } from './PhoneField';
import { usePhone } from './phone';
import TimeField from './TimeField';
import { dayKey, errors, span, timeOf } from './utils';

const MINUTE = 60000;
const local = (time: number) => `${dayKey(new Date(time))}T${timeOf(time)}`;
/** Each half has to hold a minute of focus. */
export const canSplit = (session: Session) => session.seconds >= 120;

/** Where one record becomes two. It begins in the middle and shows what each half would be. */
export default function SplitForm({
  data,
  session,
  close,
  onSave,
}: {
  data: Snapshot;
  session: Session;
  close: () => void;
  onSave: (at: number) => Promise<void>;
}) {
  const { startedAt, endedAt } = session,
    phone = usePhone();
  const [at, setAt] = useState(() => Math.round((startedAt + endedAt) / 2 / MINUTE) * MINUTE),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  /** A time of day inside the record: past midnight it is on the day after. */
  const put = (time: string) => {
    const [hour, minute] = time.split(':').map(Number),
      date = new Date(startedAt);
    date.setHours(hour, minute, 0, 0);
    if (+date < startedAt) date.setDate(date.getDate() + 1);
    setAt(+date);
    setError('');
  };
  const halves = [
      { start: startedAt, end: Math.min(at, endedAt) },
      { start: Math.max(at, startedAt), end: endedAt },
    ].map((half) => ({
      ...half,
      // Pauses are in neither half.
      seconds: session.segments.reduce(
        (sum, part) =>
          sum + Math.max(0, Math.min(part.end, half.end) - Math.max(part.start, half.start)) / 1000,
        0,
      ),
    })),
    problem =
      at <= startedAt || at >= endedAt
        ? `${timeOf(startedAt)}과 ${timeOf(endedAt)} 사이에서 골라 주세요.`
        : halves.some((half) => half.seconds < 60)
          ? '나눈 양쪽에 집중한 시간이 1분은 있어야 해요.'
          : '';
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || problem) return;
    setBusy(true);
    try {
      await onSave(at);
    } catch (failure) {
      setError(errors(failure));
      setBusy(false);
    }
  }
  return (
    <form className="split-form" onSubmit={(event) => void submit(event)}>
      <p className="split-what">
        <b>{taskIn(data, session.taskId)?.title || '보관한 업무'}</b>
        <span className="num">
          {timeOf(startedAt)} – {timeOf(endedAt)} · {span(session.seconds)}
        </span>
      </p>
      {phone ? (
        <div className="field-rows">
          <DateTimeRow
            label="나누는 시각"
            title="나누는 시각"
            icon={<Clock size={20} />}
            required
            disabled={busy}
            value={local(at)}
            onChange={(value) => {
              setAt(new Date(value).getTime());
              setError('');
            }}
          />
        </div>
      ) : (
        <div className="field">
          <span>나누는 시각</span>
          <TimeField
            label="나누는 시각"
            value={timeOf(at)}
            from={timeOf(startedAt)}
            to={
              dayKey(new Date(startedAt)) === dayKey(new Date(endedAt))
                ? timeOf(endedAt)
                : undefined
            }
            disabled={busy}
            onChange={put}
          />
        </div>
      )}
      <ol className="split-halves num" aria-live="polite">
        {!problem &&
          halves.map((half) => (
            <li key={half.start}>
              {timeOf(half.start)} – {timeOf(half.end)}
              <b>{span(half.seconds)}</b>
            </li>
          ))}
      </ol>
      {(error || problem) && (
        <p className="field-error" role="alert">
          {error || problem}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" className="secondary" disabled={busy} onClick={close}>
          취소
        </button>
        <button className="primary" disabled={busy || !!problem}>
          둘로 나누기
        </button>
      </div>
    </form>
  );
}
