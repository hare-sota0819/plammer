import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Check, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { CalendarEvent, Snapshot, Task } from './types';
import { calendarEvents } from './day-items';
import { arrangeProjects } from './order';
import { OVERLAY } from './overlay';
import { useDimmed, usePhone, usePullDown, useSlideOut } from './phone';
import { usePickerBox } from './picker-box';
import { eventInput } from './subjects';
import { inboxId, projectTitle, timeOf } from './utils';

/** What time without a name turns out to have been: a task there is, a new one, or an event. */
export type Naming = {
  taskId?: string;
  newTask?: { title: string; projectId: string };
  event?: ReturnType<typeof eventInput>;
};
/** What it is called and coloured, to be said before it is saved and after. */
export type Named = { input: Naming; title: string; project: string; color: string };

// Work named afterwards is mostly for the project it was for the last time.
const PROJECT_KEY = 'archive:name-project';
const lastProject = () => {
  try {
    return localStorage.getItem(PROJECT_KEY) || '';
  } catch {
    return '';
  }
};
/** How many tasks are offered before anything is typed, and after. */
const RECENT = 7,
  FOUND = 30;

type Row =
  | { kind: 'event'; event: CalendarEvent }
  | { kind: 'task'; task: Task }
  | { kind: 'new' }
  | { kind: 'back' }
  | { kind: 'project'; id: string; name: string; color: string };

/**
 * Says what time without a name was for: by a few letters of something there is, or by a new name.
 * Before anything is typed it offers what was worked on last.
 */
export default function NamePicker({
  data,
  anchor,
  title,
  when,
  from,
  to,
  running = false,
  skip,
  pick,
  close,
}: {
  data: Snapshot;
  anchor: HTMLElement | null;
  /** The question: "무엇을 했나요?" */
  title: string;
  /** Which time it is about, said over the list. */
  when?: string;
  from: number;
  to: number;
  /** It is still being timed: only what can go on is offered. */
  running?: boolean;
  /** Leaves this one without a name and goes on to the next. */
  skip?: () => void;
  pick: (named: Named) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState(''),
    [cursor, setCursor] = useState(0),
    // The projects are listed instead, to say where the new task goes.
    [placing, setPlacing] = useState(false),
    [home, setHome] = useState(lastProject);
  const box = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    grip = useRef<HTMLElement>(null),
    phone = usePhone();
  usePullDown(grip, box, close, phone);
  useSlideOut(box, phone);
  useDimmed(phone);

  const name = query.trim(),
    words = name.toLowerCase();
  const projectOf = (id: string) => data.projects.find((one) => one.id === id),
    // Work in no project has one of its own, which may not be there yet.
    inbox = inboxId(data.projects),
    places = [
      ...arrangeProjects(
        data.projects.filter((one) => !one.archived && !one.isInbox),
        data.settings.projectSort,
      ).map((one) => ({ id: one.id, name: one.name, color: one.color })),
      { id: inbox, name: '미분류', color: projectOf(inbox)?.color || '' },
    ],
    place = places.find((one) => one.id === home) || places.at(-1)!;
  const last = new Map<string, number>();
  for (const { taskId, endedAt } of data.sessions)
    last.set(taskId, Math.max(last.get(taskId) || 0, endedAt));
  const over = (task: Task) =>
      task.completed || task.archived || !!projectOf(task.projectId)?.archived,
    fits = (task: Task) =>
      !words ||
      `${task.title} ${task.tags.join(' ')} ${projectTitle(projectOf(task.projectId))}`
        .toLowerCase()
        .includes(words);
  const tasks = data.tasks
    .filter((task) => !(over(task) && (running || !words)) && fits(task))
    .sort(
      (a, b) =>
        +over(a) - +over(b) ||
        // The ones never worked on follow, as they come: the last changed first.
        (last.get(b.id) || 0) - (last.get(a.id) || 0),
    )
    .slice(0, words ? FOUND : RECENT);
  // What was in the calendar at the time is a likely answer.
  const events = calendarEvents(data, from, to).filter(
    (event) =>
      !event.planId && !event.allDay && (!words || event.title.toLowerCase().includes(words)),
  );
  const rows: Row[] = placing
    ? [{ kind: 'back' }, ...places.map((one): Row => ({ kind: 'project', ...one }))]
    : [
        ...events.map((event): Row => ({ kind: 'event', event })),
        ...tasks.map((task): Row => ({ kind: 'task', task })),
        ...(name ? [{ kind: 'new' } as Row] : []),
      ];
  const active = Math.min(cursor, rows.length - 1);

  const type = () => {
    // On a phone the list itself takes the keys, or the keyboard would come up over it.
    if (phone) box.current?.focus({ preventScroll: true });
    else input.current?.focus();
  };
  const show = (projects: boolean) => {
    setPlacing(projects);
    // Back on the new task, which is the last of the rows.
    setCursor(
      projects
        ? 1 +
            Math.max(
              0,
              places.findIndex((one) => one.id === place.id),
            )
        : 999,
    );
    type();
  };
  const choose = (row?: Row) => {
    if (!row) return;
    if (row.kind === 'back') return show(false);
    if (row.kind === 'project') {
      setHome(row.id);
      try {
        localStorage.setItem(PROJECT_KEY, row.id);
      } catch {
        /* it is asked for again next time */
      }
      return show(false);
    }
    if (row.kind === 'event')
      return pick({
        input: { event: eventInput(row.event) },
        title: row.event.title,
        project: row.event.calendar,
        color: row.event.color || '',
      });
    if (row.kind === 'task') {
      const project = projectOf(row.task.projectId);
      return pick({
        input: { taskId: row.task.id },
        title: row.task.title,
        project: projectTitle(project),
        color: project?.color || '',
      });
    }
    pick({
      input: { newTask: { title: name.slice(0, 500), projectId: place.id } },
      title: name,
      project: place.name,
      color: place.color,
    });
  };

  usePickerBox({ box, input, anchor, phone, close }, [placing, rows.length, when]);
  useEffect(() => {
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, placing, words]);

  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) {
      // Enter that only finishes a Korean syllable must not choose anything yet.
      if (event.key === 'Enter') event.preventDefault();
      return;
    }
    const end = rows.length - 1,
      row = rows[active],
      field = input.current,
      // The caret is at the end of what was typed: the arrow has nowhere to go in it.
      atEnd = !field || field.selectionStart === query.length;
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (placing) show(false);
      else close();
    } else if (event.key === 'Tab') {
      // Out of the list and out of its field at once, except onto the buttons in it.
      if (skip && !placing) return;
      close();
    } else if (event.key === 'ArrowDown') setCursor(active >= end ? 0 : active + 1);
    else if (event.key === 'ArrowUp') setCursor(active <= 0 ? end : active - 1);
    else if (event.key === 'Enter') {
      if ((event.target as Element).closest('.picker-skip')) return;
      choose(row);
    } else if (event.key === 'ArrowRight' && row?.kind === 'new' && atEnd) show(true);
    else if (event.key === 'ArrowLeft' && placing) show(false);
    else return;
    event.preventDefault();
  };
  const option = (index: number) => ({
    id: `name-row-${index}`,
    role: 'option',
    'aria-selected': index === active,
    tabIndex: -1,
    onPointerMove: () => {
      if (index !== active) setCursor(index);
    },
    onClick: () => choose(rows[index]),
  });
  const dot = (color?: string) => (
    <i>
      <b className="pc picker-dot" style={{ '--pc': color || '#8a8a88' } as CSSProperties} />
    </i>
  );
  const heading = placing ? '새 업무를 넣을 프로젝트' : when || (words ? '' : '최근에 한 업무');

  return (
    <div
      ref={box}
      popover="manual"
      className="task-picker name-picker"
      role="dialog"
      aria-label={title}
      tabIndex={-1}
      onKeyDown={keys}
      {...{ [OVERLAY]: '' }}
    >
      {phone && (
        <header ref={grip} className="picker-top">
          <h2>{title}</h2>
        </header>
      )}
      <input
        ref={input}
        role="combobox"
        aria-label={title}
        aria-expanded="true"
        aria-controls="name-rows"
        aria-activedescendant={rows.length ? `name-row-${active}` : undefined}
        autoComplete="off"
        maxLength={500}
        placeholder={phone ? '이름을 적거나 아래에서 고르기' : title}
        value={query}
        readOnly={placing}
        onChange={(event) => {
          setQuery(event.target.value);
          setCursor(0);
        }}
      />
      {(heading || skip) && (
        <div className="picker-heading">
          <span className="num">{heading}</span>
          {skip && !placing && (
            <button type="button" className="picker-skip push" onClick={skip}>
              건너뛰기
            </button>
          )}
        </div>
      )}
      <div
        id="name-rows"
        className="picker-rows"
        role="listbox"
        aria-label={placing ? '프로젝트' : '업무'}
      >
        {rows.map((row, index) =>
          row.kind === 'back' ? (
            <button type="button" key="back" className="picker-row tool" {...option(index)}>
              <i>
                <ChevronLeft size={13} />
              </i>
              돌아가기
            </button>
          ) : row.kind === 'project' ? (
            <button
              type="button"
              key={row.id}
              className={`picker-row${row.id === place.id ? ' here' : ''}`}
              {...option(index)}
            >
              {dot(row.color)}
              <span className="row-title">{row.name}</span>
              {row.id === place.id && (
                <span className="picker-note push">
                  <Check size={12} />
                </span>
              )}
            </button>
          ) : row.kind === 'event' ? (
            <button type="button" key={row.event.id} className="picker-row" {...option(index)}>
              {dot(row.event.color)}
              <span className="row-title">{row.event.title}</span>
              <span className="picker-note push num">
                {timeOf(row.event.start)}–{timeOf(row.event.end)} 일정
              </span>
            </button>
          ) : row.kind === 'task' ? (
            <button
              type="button"
              key={row.task.id}
              className={`picker-row${over(row.task) ? ' later' : ''}`}
              {...option(index)}
            >
              {dot(projectOf(row.task.projectId)?.color)}
              <span className="row-title" title={row.task.title}>
                {row.task.title}
              </span>
              {over(row.task) && (
                <span className="picker-note">{row.task.completed ? '완료' : '보관됨'}</span>
              )}
              <span className="picker-note push">
                {projectTitle(projectOf(row.task.projectId))}
              </span>
            </button>
          ) : (
            // Two things to press: the new task itself, and the project it goes in.
            <div key="new" className="picker-new" role="presentation">
              <button type="button" className="picker-row tool" {...option(index)}>
                <i>
                  <Plus size={13} />
                </i>
                <span className="row-title">‘{name}’</span>
                <span className="picker-made">새 업무로</span>
              </button>
              <button
                type="button"
                className="picker-place"
                tabIndex={-1}
                aria-label={`프로젝트: ${place.name}`}
                title="다른 프로젝트에 넣기"
                onClick={() => show(true)}
              >
                {dot(place.color)}
                <span>{place.name}</span>
                <ChevronRight size={12} />
              </button>
            </div>
          ),
        )}
        {!rows.length && (
          <p className="picker-empty">이름을 적으면 새 업무로 만들어 이 시간을 넣어요.</p>
        )}
      </div>
      <p className="picker-hint">
        {placing
          ? '↑↓ 고르기 · Enter 정하기 · ← 돌아가기'
          : name
            ? '↑↓ 고르기 · Enter 이름 붙이기 · → 새 업무의 프로젝트'
            : '↑↓ 고르기 · Enter 이름 붙이기'}
      </p>
    </div>
  );
}
