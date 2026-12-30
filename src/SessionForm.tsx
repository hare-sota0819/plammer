import { useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  CalendarDays,
  Clock,
  Flag,
  Folder,
  Hourglass,
  ListChecks,
  LoaderCircle,
  PenLine,
} from 'lucide-react';
import type { CalendarEvent, Session, Snapshot } from './types';
import NamePicker, { type Named } from './NamePicker';
import { SWITCH } from './picker-box';
import { canSplit } from './SplitForm';
import { calendarEvents } from './day-items';
import { eventInput, isLoose, isSubject, keyOf, taskIn } from './subjects';
import {
  dayKey,
  dayRange,
  duration,
  errors,
  inboxId,
  projectTitle,
  recordDay,
  recordSlot,
  segments,
  span,
  timeOf,
} from './utils';
import { usePhone } from './phone';
import { HoursMinutes } from './LengthField';
import { ChoiceRow, DateRow, DateTimeRow } from './PhoneField';
import DateInput from './DateInput';
import TimeField from './TimeField';

/** A record as the form gives it: for a task there is, or for one to be made along with it. */
export type SessionInput = {
  taskId?: string;
  newTask?: { title: string; projectId: string };
  /** The event it is for, instead of a task. */
  event?: ReturnType<typeof eventInput>;
  startedAt: number;
  endedAt: number;
};
/** Stands for a task that is still to be named, among the tasks to choose from. */
const NEW = 'new';
/** And this for the events of the day, among the projects. */
const EVENTS = 'events';
// By its start and end, or only by how long it was: the way used last comes back.
type Way = 'times' | 'length';
const WAY_KEY = 'archive:record-way';
const lastWay = (): Way => {
  try {
    return localStorage.getItem(WAY_KEY) === 'length' ? 'length' : 'times';
  } catch {
    return 'times';
  }
};
function localDateTime(date: Date) {
  return `${dayKey(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
/** The longest stretch of an event that has gone by without a record. */
function openPart(event: CalendarEvent, data: Snapshot, now: number) {
  const to = Math.min(event.end, now);
  if (event.allDay || event.start >= to) return null;
  const taken = [...data.sessions.flatMap((one) => one.segments), ...segments(data.timer, now)]
    .filter((part) => part.end > event.start && part.start < to)
    .sort((a, b) => a.start - b.start);
  let at = event.start,
    best = { start: at, end: at };
  for (const part of [...taken, { start: to, end: to }]) {
    if (part.start - at > best.end - best.start) best = { start: at, end: part.start };
    at = Math.max(at, part.end);
  }
  return best.end - best.start >= 60000 ? best : { start: event.start, end: to };
}
/** A moment as its day and its time, each typed or picked like everywhere else. */
function DayAndTime({
  name,
  value,
  from,
  disabled,
  onChange,
}: {
  name: string;
  value: string;
  from?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [day, time] = value.split('T');
  return (
    <div className="field">
      <span>{name}</span>
      <div className="day-and-time">
        <DateInput
          label={`${name} 날짜`}
          required
          max={dayKey(new Date())}
          value={day}
          disabled={disabled}
          onChange={(next) => onChange(`${next}T${time}`)}
        />
        <TimeField
          label={`${name} 시각`}
          value={time}
          from={from}
          to={day === dayKey(new Date()) ? timeOf(Date.now()) : undefined}
          disabled={disabled}
          onChange={(next) => onChange(`${day}T${next}`)}
        />
      </div>
    </div>
  );
}

// With `session`, the form corrects that record's task, start and end instead of adding a new one.
export default function SessionForm({
  data,
  day,
  taskId,
  event,
  session,
  close,
  onSave,
  onSplit,
}: {
  data: Snapshot;
  day: string;
  taskId?: string;
  /** The event it is about: what there is of it without a record is filled in. */
  event?: CalendarEvent;
  session?: Session;
  close: () => void;
  onSave: (input: SessionInput) => Promise<void>;
  /** Goes on to making two of the record that is corrected here. */
  onSplit?: () => void;
}) {
  const recorded = session && taskIn(data, session.taskId),
    // The event a record is of, which may be gone from the calendar by now.
    loose = isLoose(recorded),
    subject = isSubject(recorded) && !loose ? recorded : undefined;
  // What a record without a name turns out to have been, once it is said; it can stay without.
  const [named, setNamed] = useState<Named | null>(null),
    [asking, setAsking] = useState(false),
    askAt = useRef<HTMLButtonElement>(null);
  const initialTask =
    data.tasks.find((task) => task.id === (session?.taskId || taskId)) ||
    data.tasks.find(
      (task) =>
        !task.archived &&
        !task.completed &&
        data.projects.some((project) => project.id === task.projectId && !project.archived),
    ) ||
    data.tasks[0];
  // Work that is in no project has one of its own, made when something is first put in it.
  const inbox = inboxId(data.projects),
    projects = [
      ...data.projects.map((project) => ({
        id: project.id,
        name: projectTitle(project),
        color: project.color,
        archived: project.archived,
      })),
      ...(inbox === 'inbox' ? [{ id: inbox, name: '미분류', color: '', archived: false }] : []),
    ];
  const tasksOf = (id: string) => data.tasks.filter((task) => task.projectId === id);
  const [title, setTitle] = useState('');
  const [way, setWay] = useState<Way>(() => (session || event ? 'times' : lastWay()));
  const [open] = useState(() => event && openPart(event, data, Date.now()));
  const [initialEnd] = useState(() =>
    session || open
      ? new Date(session ? session.endedAt : open!.end)
      : day === recordDay(Date.now())
        ? new Date(Math.floor(Date.now() / 60000) * 60000)
        : new Date(`${day}T09:30`),
  );
  const [initialStart] = useState(() =>
    localDateTime(new Date(session?.startedAt ?? open?.start ?? initialEnd.getTime() - 30 * 60000)),
  );
  const [start, setStart] = useState(initialStart);
  const [end, setEnd] = useState(() => localDateTime(initialEnd));
  const today = recordDay(Date.now());
  const [date, setDate] = useState(day > today ? today : day),
    [length, setLength] = useState({ hours: '1', minutes: '' });
  // The events of the day it is on can be what it was for, too.
  const on = way === 'length' ? date : start.slice(0, 10),
    { start: dawn, end: night } = dayRange(on || today),
    events = calendarEvents(data, dawn, night)
      .filter((one) => !one.planId)
      .sort((a, b) => +a.allDay - +b.allDay || a.start - b.start);
  const its = subject && events.find((one) => keyOf(one) === subject.event.key);
  const [projectId, setProjectId] = useState(
    event || subject ? EVENTS : initialTask?.projectId || inbox,
  );
  const [selectedTaskId, setSelectedTaskId] = useState(
    event?.id || its?.id || subject?.id || initialTask?.id || NEW,
  );
  const forEvent = projectId === EVENTS,
    chosen = forEvent
      ? events.find((one) => one.id === selectedTaskId) ||
        (event?.id === selectedTaskId ? event : undefined)
      : undefined;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const saving = useRef(false);
  // The length alone finds its own place among the day's records.
  const seconds = (Number(length.hours) || 0) * 3600 + (Number(length.minutes) || 0) * 60,
    place =
      way === 'length' && date && date <= today
        ? recordSlot(
            [
              ...data.sessions.flatMap((item) => item.segments),
              ...segments(data.timer, Date.now()),
            ],
            date,
            Math.max(1, seconds) * 1000,
            Date.now(),
          )
        : null;
  // The fields hold minutes; an untouched field keeps the record's exact second so it cannot drift into a neighbour.
  const startedAt =
      way === 'length'
        ? (place?.slot?.start ?? NaN)
        : session && start === initialStart
          ? session.startedAt
          : new Date(start).getTime(),
    endedAt =
      way === 'length'
        ? (place?.slot?.end ?? NaN)
        : session && end === localDateTime(initialEnd)
          ? session.endedAt
          : new Date(end).getTime();
  const validDates =
    Number.isFinite(startedAt) &&
    Number.isFinite(endedAt) &&
    localDateTime(new Date(startedAt)) === start &&
    localDateTime(new Date(endedAt)) === end;
  const lengthProblem = () => {
    if (!date) return '날짜를 정해 주세요.';
    if (date > today) return '아직 지나지 않은 날에는 기록할 수 없어요.';
    if (!seconds) return '얼마나 했는지 적어 주세요.';
    if (place?.slot) return '';
    const room = Math.floor((place?.longest || 0) / 60000);
    return room
      ? `${date === today ? '오늘' : '이날'}은 비어 있는 시간이 모자라요. 한 번에 ${span(room * 60)}까지 넣을 수 있어요.`
      : `${date === today ? '오늘' : '이날'}은 비어 있는 시간이 없어요.`;
  };
  const validation =
    way === 'length'
      ? lengthProblem()
      : !validDates
        ? '시작과 끝을 정해 주세요.'
        : endedAt <= startedAt
          ? '끝은 시작보다 뒤여야 해요.'
          : endedAt > Date.now()
            ? '아직 지나지 않은 시간은 기록할 수 없어요.'
            : '';
  // A task can be named here when there is none to choose, or none that fits.
  const canName =
      !loose &&
      !forEvent &&
      !projects.find((project) => project.id === projectId && project.archived),
    naming = canName && selectedTaskId === NEW;
  const hasTask = loose
    ? true
    : forEvent
      ? !!chosen || selectedTaskId === subject?.id
      : naming
        ? !!title.trim()
        : data.tasks.some((task) => task.id === selectedTaskId && task.projectId === projectId);
  function changeProject(id: string) {
    setProjectId(id);
    if (id === EVENTS) {
      // The one its times are in, if they are in one.
      const at = way === 'times' ? new Date(start).getTime() : NaN;
      setSelectedTaskId(
        (events.find((one) => !one.allDay && one.start <= at && one.end > at) || events[0])?.id ||
          '',
      );
      return setError('');
    }
    const tasks = tasksOf(id);
    setSelectedTaskId(
      (tasks.find((task) => !task.completed && !task.archived) || tasks[0])?.id || NEW,
    );
    setError('');
  }
  function changeWay(next: Way) {
    setWay(next);
    setError('');
    try {
      localStorage.setItem(WAY_KEY, next);
    } catch {
      /* the other way simply comes first next time */
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.current || validation || !hasTask) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave({
        ...(loose
          ? named?.input
          : chosen
            ? { event: eventInput(chosen) }
            : naming
              ? { newTask: { title: title.trim(), projectId } }
              : { taskId: selectedTaskId }),
        startedAt,
        endedAt,
      });
    } catch (error) {
      setError(errors(error));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const phone = usePhone(),
    sameDay = start.slice(0, 10) === end.slice(0, 10);
  // With nothing made yet there is nothing to choose between: only the name is asked for.
  const bare = !data.projects.length && !events.length && !subject;
  const projectOptions = [
    ...projects,
    ...(events.length || forEvent
      ? [{ id: EVENTS, name: '일정', color: '', archived: false }]
      : []),
  ];
  const eventOptions = [
    ...events.map((one) => ({
      value: one.id,
      label: `${one.allDay ? '종일' : timeOf(one.start)} ${one.title}`,
      note: '',
    })),
    // One that is on another day, or gone.
    ...(event && !events.some((one) => one.id === event.id)
      ? [{ value: event.id, label: event.title, note: '' }]
      : []),
    ...(subject && !its ? [{ value: subject.id, label: subject.title, note: '' }] : []),
  ];
  const what = forEvent ? '일정' : '업무';
  const taskOptions = forEvent
    ? eventOptions
    : [
        ...tasksOf(projectId).map((task) => ({
          value: task.id,
          label: task.title,
          note: task.archived ? '보관됨' : task.completed ? '완료' : '',
        })),
        ...(canName ? [{ value: NEW, label: '새 업무 이름 적기', note: '' }] : []),
      ];
  const nameField = naming && (
    <label className="field">
      <span>
        {phone && !bare && (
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
        placeholder="무엇을 했나요?"
        onChange={(event) => {
          setTitle(event.target.value);
          setError('');
        }}
      />
    </label>
  );
  const nameless = loose && (
    <div className="field">
      <span>
        {phone && (
          <i className="field-row-icon" aria-hidden="true">
            <PenLine size={20} />
          </i>
        )}
        한 일
      </span>
      <button
        ref={askAt}
        type="button"
        className={`name-field${named ? '' : ' none'}`}
        aria-haspopup="dialog"
        disabled={busy}
        {...{ [SWITCH]: 'name' }}
        onClick={() => setAsking(!asking)}
      >
        {named ? (
          <>
            <i className="pc" style={{ '--pc': named.color || '#8a8a88' } as CSSProperties} />
            <b>{named.title}</b>
            <small>{named.project}</small>
          </>
        ) : (
          '무엇을 했나요?'
        )}
      </button>
      {asking && (
        <NamePicker
          data={data}
          anchor={askAt.current}
          title="무엇을 했나요?"
          from={startedAt || session!.startedAt}
          to={endedAt || session!.endedAt}
          pick={(next) => {
            setNamed(next);
            setAsking(false);
          }}
          close={() => setAsking(false)}
        />
      )}
    </div>
  );
  const split = session && onSplit && canSplit(session) && (
    <button
      type="button"
      className="muted-button"
      // What was changed here would be lost on the way.
      disabled={
        busy ||
        !!named ||
        startedAt !== session.startedAt ||
        endedAt !== session.endedAt ||
        (!loose && !subject && selectedTaskId !== session.taskId)
      }
      onClick={onSplit}
    >
      둘로 나누기
    </button>
  );
  const ways = !session && (
    <div className="field">
      <div className="segmented" role="group" aria-label="적는 방법">
        <button type="button" aria-pressed={way === 'length'} onClick={() => changeWay('length')}>
          길이로 적기
        </button>
        <button type="button" aria-pressed={way === 'times'} onClick={() => changeWay('times')}>
          시각으로 적기
        </button>
      </div>
    </div>
  );
  const slotNote = way === 'length' && !validation && (
    <p className="slot-note num" aria-live="polite">
      {timeOf(startedAt)}–{timeOf(endedAt)}에 넣어요
    </p>
  );
  const lengthInput = (
    <HoursMinutes
      {...length}
      disabled={busy}
      onChange={(next) => {
        setLength(next);
        setError('');
      }}
    />
  );
  const fields = phone ? (
    <>
      {bare && nameField}
      {ways}
      <div className="field-rows">
        {nameless}
        {!bare && !loose && (
          <ChoiceRow
            label="프로젝트"
            title="프로젝트"
            icon={<Folder size={20} />}
            required
            disabled={busy}
            empty="프로젝트 없음"
            value={projectId}
            onChange={changeProject}
            options={projectOptions.map((project) => ({
              value: project.id,
              label: project.name,
              color: project.color,
              note: project.archived ? '보관됨' : '',
            }))}
          />
        )}
        {!bare && !loose && (
          <ChoiceRow
            label={what}
            title={what}
            icon={<ListChecks size={20} />}
            required
            disabled={busy || !taskOptions.length}
            empty={`${what} 없음`}
            value={selectedTaskId}
            onChange={(value) => {
              setSelectedTaskId(value);
              setError('');
            }}
            options={taskOptions}
          />
        )}
        {!bare && nameField}
        {way === 'length' ? (
          <>
            <DateRow
              label="날짜"
              title="기록할 날"
              icon={<CalendarDays size={20} />}
              required
              disabled={busy}
              max={today}
              value={date}
              onChange={(value) => {
                setDate(value);
                setError('');
              }}
            />
            <div className="field">
              <span>
                <i className="field-row-icon" aria-hidden="true">
                  <Hourglass size={20} />
                </i>
                길이
              </span>
              {lengthInput}
            </div>
          </>
        ) : (
          <>
            <DateTimeRow
              label="시작"
              title="시작한 때"
              icon={<Clock size={20} />}
              required
              disabled={busy}
              max={localDateTime(new Date())}
              value={start}
              onChange={(value) => {
                setStart(value);
                setError('');
              }}
            />
            <DateTimeRow
              label="끝"
              title="끝난 때"
              icon={<Flag size={20} />}
              required
              disabled={busy}
              max={localDateTime(new Date())}
              value={end}
              onChange={(value) => {
                setEnd(value);
                setError('');
              }}
            />
            <div className="field manual-session-duration" aria-live="polite">
              <span>
                <i className="field-row-icon" aria-hidden="true">
                  <Hourglass size={20} />
                </i>
                집중 시간
              </span>
              <strong>
                {validDates && endedAt > startedAt ? duration((endedAt - startedAt) / 1000) : '—'}
              </strong>
            </div>
          </>
        )}
      </div>
      {slotNote}
    </>
  ) : null;
  return (
    <form className="manual-session-form" onSubmit={(event) => void submit(event)}>
      {fields}
      {!phone && (
        <>
          {nameless}
          {!bare && !loose && (
            <div className="form-grid">
              <label className="field">
                <span>프로젝트</span>
                <select
                  aria-label="프로젝트"
                  required
                  value={projectId}
                  disabled={busy}
                  onChange={(event) => changeProject(event.target.value)}
                >
                  {projectOptions.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                      {project.archived ? ' · 보관됨' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{what}</span>
                <select
                  aria-label={what}
                  required
                  value={selectedTaskId}
                  disabled={busy || !taskOptions.length}
                  onChange={(event) => {
                    setSelectedTaskId(event.target.value);
                    setError('');
                  }}
                >
                  {!taskOptions.length && <option value={selectedTaskId}>{what} 없음</option>}
                  {taskOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                      {option.note ? ` · ${option.note}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {nameField}
          {ways}
          {way === 'length' ? (
            <>
              <div className="form-grid">
                <div className="field">
                  <span>날짜</span>
                  <DateInput
                    label="기록할 날"
                    required
                    max={today}
                    value={date}
                    disabled={busy}
                    onChange={(value) => {
                      setDate(value);
                      setError('');
                    }}
                  />
                </div>
                <div className="field">
                  <span>길이</span>
                  {lengthInput}
                </div>
              </div>
              {slotNote}
            </>
          ) : (
            <>
              <div className="form-grid">
                <DayAndTime
                  name="시작"
                  value={start}
                  disabled={busy}
                  onChange={(value) => {
                    setStart(value);
                    // A record of another day ends on that day as well, unless it was over midnight.
                    if (value.slice(0, 10) !== start.slice(0, 10) && sameDay)
                      setEnd(value.slice(0, 11) + end.slice(11));
                    setError('');
                  }}
                />
                <DayAndTime
                  name="끝"
                  value={end}
                  from={sameDay ? start.slice(11) : undefined}
                  disabled={busy}
                  onChange={(value) => {
                    setEnd(value);
                    setError('');
                  }}
                />
              </div>
              <div className="field manual-session-duration" aria-live="polite">
                <span>집중 시간</span>
                <strong>
                  {validDates && endedAt > startedAt ? duration((endedAt - startedAt) / 1000) : '—'}
                </strong>
              </div>
            </>
          )}
        </>
      )}
      <p className="form-hint">
        {session
          ? '업무를 잘못 골랐거나, 끄는 걸 잊었거나 늦게 켠 기록을 고쳐 주세요. 시각을 고치면 일시정지 구간 없이 한 구간으로 저장돼요.'
          : way === 'length'
            ? '언제 했는지 몰라도 돼요. 다른 기록과 겹치지 않는 자리를 찾아 넣어 둘게요.'
            : '타이머 켜는 걸 깜빡한 시간을 넣어 주세요. 자정을 넘기면 날짜별로 나눠 세요.'}
      </p>
      {!hasTask && !naming && (
        <p className="field-error">
          {forEvent
            ? taskOptions.length
              ? '어느 일정이었는지 골라 주세요.'
              : '이날은 일정이 없어요. 날짜를 바꾸거나 프로젝트를 골라 주세요.'
            : '이 프로젝트에는 업무가 없어요. 다른 프로젝트를 골라 주세요.'}
        </p>
      )}
      {(error || validation) && (
        <p className="field-error" role="alert">
          {error || validation}
        </p>
      )}
      <div className="modal-actions">
        {split}
        <button type="button" className="secondary" disabled={busy} onClick={close}>
          취소
        </button>
        <button className="primary" disabled={busy || !!validation || !hasTask}>
          {busy && <LoaderCircle className="spin" size={15} />}기록 저장
        </button>
      </div>
    </form>
  );
}
