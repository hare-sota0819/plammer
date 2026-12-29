import { useRef, useState, type FormEvent } from 'react';
import { CalendarDays, ListChecks, LoaderCircle, PenLine } from 'lucide-react';
import type { Repeat, Snapshot } from './types';
import DateInput from './DateInput';
import RepeatField from './RepeatField';
import TimeField from './TimeField';
import { dayKey, errors, firstStart, inboxId, projectTitle, span } from './utils';
import { usePhone } from './phone';
import { MinutesInput } from './LengthField';
import { ChoiceRow, DateRow, Segments, Select, StartWheel } from './PhoneField';

export type PlanInput = {
  taskId?: string;
  /** A task named here, made along with its plan. */
  newTask?: { title: string; projectId: string };
  startAt: number;
  endAt: number;
  repeat: Repeat | null;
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

/** Reserves a block of time for a task. A plan is an intention; it never counts as focus time. */
export default function PlanForm({
  data,
  day,
  taskId,
  startAt: from,
  title: named = '',
  minutes: long = 60,
  onSwitch,
  close,
  onSave,
}: {
  data: Snapshot;
  day: string;
  taskId?: string;
  /** Where on the day it was asked for. */
  startAt?: number;
  /** What it is for, where that is no task yet, and how long it is to begin with. */
  title?: string;
  minutes?: number;
  /** It is to be something else after all: an event, or a deadline. */
  onSwitch: (kind: 'event' | 'task', as: { title: string; start: number; end: number }) => void;
  close: () => void;
  onSave: (input: PlanInput) => Promise<void>;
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
  const [first] = useState(() => from || firstStart(day, Date.now()));
  const [selected, setSelected] = useState(
    named ? NEW : open.find((task) => task.id === taskId)?.id || open[0]?.id || NEW,
  );
  // With no work to choose from, or none that fits, what the time is for is named here.
  const naming = selected === NEW,
    [title, setTitle] = useState(named),
    [repeat, setRepeat] = useState<Repeat | null>(null);
  const [date, setDate] = useState(dayKey(new Date(first))),
    [start, setStart] = useState(timeText(first)),
    // As typed: any number of minutes, with the usual lengths a press away.
    [length, setLength] = useState(String(long));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const saving = useRef(false);
  const minutes = Number(length),
    fits = minutes >= 5 && minutes <= 1440;
  const startAt = new Date(`${date}T${start}`).getTime(),
    endAt = startAt + minutes * 60000;
  const valid = Number.isFinite(startAt) && (naming ? !!title.trim() : !!selected) && fits;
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
        repeat,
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
  const again = (
    <RepeatField
      value={repeat}
      day={date}
      disabled={busy}
      onChange={setRepeat}
      line={(label, children, more) => (
        <div key={label || String(more)} className={`field${more ? ' repeat-line' : ''}`}>
          <span>{label}</span>
          {children}
        </div>
      )}
    />
  );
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
        {open.length > 0 && (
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
        {again}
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
      <div className="segmented item-switch" role="group" aria-label="무엇을 넣을까요">
        {(
          [
            ['event', '일정'],
            ['plan', '시간 계획'],
            ['task', '마감 업무'],
          ] as const
        ).map(([kind, label]) => (
          <button
            type="button"
            key={kind}
            aria-pressed={kind === 'plan'}
            onClick={() =>
              kind !== 'plan' &&
              onSwitch(kind, {
                title: naming ? title : '',
                start: Number.isFinite(startAt) ? startAt : first,
                end: Number.isFinite(startAt) && fits ? endAt : first + 3600000,
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      {fields}
      {!phone && (
        <>
          {open.length > 0 && (
            <label className="field">
              <span>업무</span>
              <Select
                name="계획할 업무"
                required
                value={selected}
                disabled={busy}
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
            </label>
          )}
          {nameField}
          <div className="form-grid plan-time-fields">
            <div className="field">
              <span>날짜</span>
              <DateInput
                label="계획 날짜"
                required
                value={date}
                disabled={busy}
                onChange={setDate}
              />
            </div>
            <div className="field">
              <span>시작</span>
              <TimeField label="시작 시각" value={start} disabled={busy} onChange={setStart} />
            </div>
            <div className="field">
              <span>길이</span>
              <div className="length-field">
                <Select
                  name="계획 길이"
                  value={LENGTHS.some(([value]) => value === minutes) ? String(minutes) : ''}
                  disabled={busy}
                  onChange={setLength}
                  empty="직접 적기"
                  options={LENGTHS.map(([value, label]) => ({ value: String(value), label }))}
                />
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
            {again}
          </div>
        </>
      )}
      {googleOn && (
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
      {!fits && <p className="field-error">길이는 5분부터 24시간까지 정할 수 있어요.</p>}
      <p className="form-hint">
        시작 시각이 되면 알려 드려요. 계획만으로는 집중 기록이 쌓이지 않아요.
      </p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" className="secondary" disabled={busy} onClick={close}>
          취소
        </button>
        <button className="primary" disabled={busy || !valid}>
          {busy && <LoaderCircle className="spin" size={15} />}
          계획 저장
        </button>
      </div>
    </form>
  );
}
