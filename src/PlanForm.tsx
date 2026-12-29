import { useRef, useState, type FormEvent } from 'react';
import { CalendarDays, ListChecks, LoaderCircle, PenLine } from 'lucide-react';
import type { Plan, Snapshot } from './types';
import { dayKey, errors, fromDay, inboxId, projectTitle, recordDay, span } from './utils';
import { usePhone } from './phone';
import { MinutesInput } from './LengthField';
import { ChoiceRow, DateRow, Segments, StartWheel } from './PhoneField';

export type PlanInput = {
  taskId?: string;
  /** A task named here, made along with its plan. */
  newTask?: { title: string; projectId: string };
  startAt: number;
  endAt: number;
  google: boolean;
};
/** Stands for a task that is still to be named, among the tasks to choose from. */
const NEW = 'new';
const pad = (value: number) => String(value).padStart(2, '0');
const timeText = (timestamp: number) => {
  const date = new Date(timestamp);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const LENGTHS = [
  [30, '30분'],
  [45, '45분'],
  [60, '1시간'],
  [90, '1시간 30분'],
  [120, '2시간'],
  [180, '3시간'],
] as const;
// The same lengths, short enough to stand side by side on a phone.
const SHORT: Record<number, string> = { 90: '1.5시간' };

/**
 * Reserves a block of time for a task. A plan is an intention; it never counts as focus time.
 * With `plan`, the form puts that one at another time or gives it another length.
 */
export default function PlanForm({
  data,
  day,
  taskId,
  startAt: from,
  plan,
  close,
  onSave,
  onDelete,
  onOpen,
}: {
  data: Snapshot;
  day: string;
  taskId?: string;
  /** Where on the day it was asked for. */
  startAt?: number;
  plan?: Plan;
  close: () => void;
  onSave: (input: PlanInput) => Promise<void>;
  /** With a plan: takes it away, and opens the task it is of. */
  onDelete?: () => void;
  onOpen?: () => void;
}) {
  const projects = data.projects.filter((project) => !project.archived);
  // With Google Calendar connected the plan can be copied into it, as the settings choose by default.
  const googleOn = !!data.settings.googleEnabled && data.google.connected;
  const [google, setGoogle] = useState(data.settings.googlePlans);
  const open = data.tasks.filter(
    (task) =>
      !task.archived &&
      !task.completed &&
      projects.some((project) => project.id === task.projectId),
  );
  // Today starts at the next half hour; any other day at 9:00.
  const [first] = useState(() =>
    plan
      ? plan.startAt
      : from
        ? from
        : day === recordDay(Date.now())
          ? Math.ceil((Date.now() + 60000) / 1800000) * 1800000
          : fromDay(day).getTime() + 9 * 3600000,
  );
  const [selected, setSelected] = useState(
    plan?.taskId || open.find((task) => task.id === taskId)?.id || open[0]?.id || NEW,
  );
  // With no work to choose from, or none that fits, what the time is for is named here.
  const naming = !plan && selected === NEW,
    [title, setTitle] = useState('');
  const [date, setDate] = useState(dayKey(new Date(first))),
    [start, setStart] = useState(timeText(first)),
    // As typed: any number of minutes, with the usual lengths a press away.
    [length, setLength] = useState(
      String(plan ? Math.round((plan.endAt - plan.startAt) / 60000) : 60),
    );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const saving = useRef(false);
  const minutes = Number(length),
    fits = minutes >= 5 && minutes <= 1440;
  const startAt = new Date(`${date}T${start}`).getTime(),
    endAt = startAt + minutes * 60000;
  const changed =
    !plan ||
    date !== dayKey(new Date(first)) ||
    start !== timeText(first) ||
    minutes !== Math.round((plan.endAt - plan.startAt) / 60000);
  const valid =
    Number.isFinite(startAt) && (naming ? !!title.trim() : !!selected) && fits && changed;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.current || !valid) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave({
        ...(naming
          ? {
              newTask: {
                title: title.trim(),
                projectId: projects.find((project) => !project.isInbox)?.id || inboxId(projects),
              },
            }
          : { taskId: selected }),
        startAt,
        endAt,
        google: googleOn && google,
      });
    } catch (error) {
      setError(errors(error));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const phone = usePhone();
  const task = plan && data.tasks.find((item) => item.id === plan.taskId);
  const nameField = naming && (
    <label className="field">
      <span>
        {phone && open.length > 0 && (
          <i className="field-row-icon" aria-hidden="true">
            <PenLine size={20} />
          </i>
        )}
        업무 이름
      </span>
      <input
        value={title}
        maxLength={500}
        required
        disabled={busy}
        placeholder="무엇을 할까요?"
        onChange={(event) => setTitle(event.target.value)}
      />
    </label>
  );
  const fields = phone ? (
    <>
      {!open.length && nameField}
      <div className="field-rows">
        {!plan && open.length > 0 && (
          <ChoiceRow
            label="업무"
            title="계획할 업무"
            icon={<ListChecks size={20} />}
            required
            disabled={busy}
            value={selected}
            onChange={setSelected}
            options={[
              { value: NEW, label: '새 업무 이름 적기' },
              ...projects.flatMap((project) =>
                open
                  .filter((task) => task.projectId === project.id)
                  .map((task) => ({
                    value: task.id,
                    label: task.title,
                    group: project.isInbox ? '미분류' : project.name,
                    color: project.color,
                  })),
              ),
            ]}
          />
        )}
        {open.length > 0 && nameField}
        <DateRow
          label="날짜"
          title="계획 날짜"
          icon={<CalendarDays size={20} />}
          required
          disabled={busy}
          value={date}
          onChange={setDate}
        />
      </div>
      <h3 className="field-title">언제 할까요?</h3>
      <div className="field-card">
        <StartWheel label="시작 시각" value={start} minutes={minutes || 0} onChange={setStart} />
      </div>
      <h3 className="field-title">얼마나 할까요?</h3>
      <Segments
        label="계획 길이"
        disabled={busy}
        value={String(minutes)}
        onChange={setLength}
        options={LENGTHS.map(([value, label]) => ({
          value: String(value),
          label: SHORT[value] || label,
        }))}
      />
      <div className="field-rows">
        <div className="field">
          <span>직접 적기</span>
          <div className="length-field">
            <MinutesInput value={length} disabled={busy} onChange={setLength} />
          </div>
        </div>
      </div>
    </>
  ) : null;
  return (
    <form className="manual-session-form" onSubmit={(event) => void submit(event)}>
      {plan && (
        <h3 className="form-subject">
          {task?.title || '업무'}
          <small>{projectTitle(data.projects.find((item) => item.id === task?.projectId))}</small>
        </h3>
      )}
      {fields}
      {!phone && (
        <>
          {!plan && open.length > 0 && (
            <label className="field">
              <span>업무</span>
              <select
                aria-label="계획할 업무"
                required
                value={selected}
                disabled={busy}
                onChange={(event) => setSelected(event.target.value)}
              >
                <option value={NEW}>새 업무 이름 적기</option>
                {projects.map((project) => {
                  const tasks = open.filter((task) => task.projectId === project.id);
                  return tasks.length ? (
                    <optgroup key={project.id} label={project.isInbox ? '미분류' : project.name}>
                      {tasks.map((task) => (
                        <option key={task.id} value={task.id}>
                          {task.title}
                        </option>
                      ))}
                    </optgroup>
                  ) : null;
                })}
              </select>
            </label>
          )}
          {nameField}
          <div className="form-grid plan-time-fields">
            <label className="field">
              <span>날짜</span>
              <input
                type="date"
                aria-label="계획 날짜"
                required
                value={date}
                disabled={busy}
                onChange={(event) => setDate(event.target.value)}
              />
            </label>
            <label className="field">
              <span>시작</span>
              <input
                type="time"
                aria-label="시작 시각"
                required
                value={start}
                disabled={busy}
                onChange={(event) => setStart(event.target.value)}
              />
            </label>
            <div className="field">
              <span>길이</span>
              <div className="length-field">
                <select
                  aria-label="계획 길이"
                  value={LENGTHS.some(([value]) => value === minutes) ? minutes : ''}
                  disabled={busy}
                  onChange={(event) => setLength(event.target.value)}
                >
                  {!LENGTHS.some(([value]) => value === minutes) && (
                    <option value="" disabled>
                      직접 적기
                    </option>
                  )}
                  {LENGTHS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <MinutesInput value={length} disabled={busy} onChange={setLength} />
              </div>
            </div>
            <div className="field manual-session-duration" aria-live="polite">
              <span>계획한 시간</span>
              <strong>
                {Number.isFinite(startAt) && fits
                  ? `${timeText(startAt)} – ${timeText(endAt)} · ${span(minutes * 60)}`
                  : '—'}
              </strong>
            </div>
          </div>
        </>
      )}
      {googleOn && !plan && (
        <label className="completed-visibility">
          <input
            type="checkbox"
            aria-label="Google 캘린더에도 넣기"
            checked={google}
            disabled={busy}
            onChange={(event) => setGoogle(event.target.checked)}
          />
          Google 캘린더에도 넣기
        </label>
      )}
      {plan?.googleEventId && (
        <p className="form-hint">
          Google 캘린더에도 넣은 계획이에요. 옮기거나 삭제하면 Google 캘린더의 일정도 같이 바뀌어요.
        </p>
      )}
      {!fits && <p className="field-error">길이는 5분부터 24시간까지 정할 수 있어요.</p>}
      {!plan && (
        <p className="form-hint">
          시작 시각이 되면 알려 드려요. 계획만으로는 집중 기록이 쌓이지 않아요.
        </p>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        {plan ? (
          <>
            <button type="button" className="danger-link" disabled={busy} onClick={onDelete}>
              계획 삭제
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={onOpen}>
              업무 열기
            </button>
          </>
        ) : (
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            취소
          </button>
        )}
        <button className="primary" disabled={busy || !valid}>
          {busy && <LoaderCircle className="spin" size={15} />}
          {plan ? '저장' : '계획 저장'}
        </button>
      </div>
    </form>
  );
}
