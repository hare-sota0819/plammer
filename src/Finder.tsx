import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  FileText,
  Folder,
  ListPlus,
  Search,
  Settings,
  Sticker,
  Timer,
} from 'lucide-react';
import type { Ctx } from './ctx';
import type { CalendarEvent, Project, Task } from './types';
import { calendarEvents, dayName, away, freeHour, type DayBook } from './day-items';
import { OVERLAY, swallowTap } from './overlay';
import { useDimmed, usePhone } from './phone';
import { isMac, settingsLabel } from './platform';
import { readDay } from './read-day';
import { isLoose, projectIn, subjectOf } from './subjects';
import { dayKey, periodText, projectTitle, recordDay, span, timeOf } from './utils';
import './finder.css';

type Found = {
  key: string;
  group: string;
  label: string;
  note?: string;
  /** What stands at its right end. */
  end?: string;
  color?: string;
  icon?: ReactNode;
  done?: boolean;
  /** Time that has no name yet. */
  unnamed?: boolean;
  go: () => void;
};
const DAY = 86400000,
  MOST = 7;
const plain = (text: string) => text.toLowerCase().replace(/\s+/g, '');
/** How well a name fits what was typed: its beginning best, then a word's, then anywhere. */
function fit(name: string, words: string) {
  const text = plain(name),
    at = text.indexOf(plain(words));
  if (at < 0) return 0;
  if (!at) return 3;
  return name.toLowerCase().includes(` ${words.toLowerCase()}`) ? 2 : 1;
}

/**
 * One box that finds anything: a task whatever project it is in, an event, a project, a day by
 * its name, when something was worked on. With nothing typed it offers what was worked on last and what can be made.
 */
export default function Finder({
  ctx,
  book,
  close,
  go,
}: {
  ctx: Ctx;
  book: DayBook;
  close: () => void;
  go: {
    day: (day: string) => void;
    event: (event: CalendarEvent) => void;
    project: (project: Project) => void;
    away: (task: Task) => void;
    newTask: (title?: string) => void;
    settings: () => void;
  };
}) {
  const { data, today, now } = ctx,
    phone = usePhone();
  const [text, setText] = useState(''),
    [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null),
    field = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);
  useDimmed(phone);
  const words = text.trim();
  const colourOf = (id: string) =>
    data.projects.find((project) => project.id === id)?.color || '#8a8a88';
  /** All the focus there has been on it, where there is any to speak of. */
  const focusOf = (task?: Task) => {
    const seconds = task ? ctx.taskSeconds(task.id) : 0;
    return seconds >= 60 ? span(seconds) : '';
  };
  const ofTask = (task: Task, group: string): Found => {
    const project = data.projects.find((one) => one.id === task.projectId),
      put = task.archived || project?.archived;
    return {
      key: `task:${task.id}`,
      group,
      label: task.title,
      note: [projectTitle(project), put ? '보관함' : task.completed ? '완료' : periodText(task)]
        .filter(Boolean)
        .join(' · '),
      end: focusOf(task),
      color: colourOf(task.projectId),
      done: task.completed,
      go: () => (put ? go.away(task) : ctx.selectTask(task)),
    };
  };
  const making = (title?: string): Found[] => {
    const key = ctx.day >= today ? ctx.day : today,
      from = freeHour(book.of(key), key, now, today);
    return [
      {
        key: 'new-task',
        group: title ? '새로 만들기' : '만들기',
        label: title ? `‘${title}’ 업무 만들기` : '새 업무',
        icon: <ListPlus />,
        go: () => go.newTask(title),
      },
      {
        key: 'new-event',
        group: title ? '새로 만들기' : '만들기',
        label: title ? `‘${title}’ 일정 만들기` : '새 일정',
        icon: <CalendarPlus />,
        go: () =>
          ctx.open({
            type: 'event',
            start: from,
            end: from + 3600000,
            title,
          }),
      },
      ...(title || isMac
        ? []
        : [
            {
              key: 'new-plan',
              group: '만들기',
              label: '시간 계획 추가',
              icon: <CalendarClock />,
              go: () => ctx.open({ type: 'plan' }),
            },
            {
              key: 'new-record',
              group: '만들기',
              label: '집중 기록 추가',
              icon: <Timer />,
              go: () => ctx.open({ type: 'addSession' }),
            },
          ]),
    ];
  };
  const found = useMemo((): Found[] => {
    if (!words) {
      const seen = new Set<string>(),
        recent = [...data.sessions]
          .sort((a, b) => b.endedAt - a.endedAt)
          .filter(({ taskId }) => !seen.has(taskId) && seen.add(taskId))
          .map(({ taskId }) => data.tasks.find((task) => task.id === taskId))
          .filter(
            (task): task is Task =>
              !!task &&
              !task.completed &&
              !task.archived &&
              !data.projects.find((project) => project.id === task.projectId)?.archived,
          )
          .slice(0, 5);
      return [...recent.map((task) => ofTask(task, '최근 업무')), ...making()];
    }
    const out: Found[] = [],
      day = readDay(words, dayKey(new Date(now)));
    if (day)
      out.push({
        key: `day:${day}`,
        group: '날짜',
        label: dayName(day),
        note: away(day, today),
        icon: <CalendarDays />,
        go: () => go.day(day),
      });
    const best = <T,>(all: T[], read: (one: T) => string, more: (one: T) => string = () => '') =>
      all
        .map((one) => ({ one, how: fit(read(one), words) || (fit(more(one), words) ? 0.5 : 0) }))
        .filter(({ how }) => how > 0)
        .sort((a, b) => b.how - a.how);
    const resting = (task: Task) =>
      task.archived || !!data.projects.find((one) => one.id === task.projectId)?.archived;
    const tasks = best(
      [...data.tasks].sort((a, b) => +resting(a) - +resting(b) || +a.completed - +b.completed),
      (task) => task.title,
      (task) => `${task.tags.map((tag) => `#${tag}`).join(' ')} ${task.notes}`,
    ).slice(0, MOST);
    out.push(...tasks.map(({ one }) => ofTask(one, '업무')));
    // An event that comes round again is offered once: its next time, or else the last one.
    const events = new Map<string, CalendarEvent>();
    for (const event of calendarEvents(data, now - 365 * DAY, now + 365 * DAY)) {
      const name = event.repeats ? `${event.calendarId} ${event.title}` : event.id,
        other = events.get(name);
      if (!other || (other.end <= now && event.start > other.start)) events.set(name, event);
    }
    out.push(
      ...best(
        [...events.values()].sort(
          (a, b) =>
            +(a.end <= now) - +(b.end <= now) || Math.abs(a.start - now) - Math.abs(b.start - now),
        ),
        (event) => event.title,
        (event) => `${event.place || ''} ${event.notes || ''}`,
      )
        .slice(0, MOST)
        .map(({ one }) => ({
          key: `event:${one.id}`,
          group: '일정',
          label: one.title,
          note: `${dayName(one.allDay ? dayKey(new Date(one.start)) : recordDay(one.start))}${one.allDay ? '' : ` ${timeOf(one.start)}`}`,
          end: focusOf(subjectOf(data, one)),
          color: one.color,
          go: () => go.event(one),
        })),
    );
    out.push(
      ...best(
        data.projects.filter((project) => !project.isInbox),
        (project) => project.name,
      )
        .slice(0, 5)
        .map(({ one }) => ({
          key: `project:${one.id}`,
          group: '프로젝트',
          label: one.name,
          note: one.archived ? '보관함' : '',
          color: one.color,
          icon: <Folder />,
          go: () => go.project(one),
        })),
    );
    // When it was last worked on: each record leads to its day.
    const named = new Map<string, Task>(
      [...tasks, ...best(data.subjects, (subject) => subject.title)]
        .filter(({ how }) => how >= 1)
        .map(({ one }) => [one.id, one]),
    );
    out.push(
      ...data.sessions
        .filter(({ taskId, seconds }) => named.has(taskId) && seconds >= 60)
        .sort((a, b) => b.endedAt - a.endedAt)
        .slice(0, 5)
        .map((session) => ({
          key: `record:${session.id}`,
          group: '집중 기록',
          label: named.get(session.taskId)!.title,
          note: `${dayName(recordDay(session.startedAt))} ${timeOf(session.startedAt)} – ${timeOf(session.endedAt)}`,
          end: span(session.seconds),
          color: projectIn(data, named.get(session.taskId))?.color || '#8a8a88',
          unnamed: isLoose(named.get(session.taskId)),
          go: () => go.day(recordDay(session.startedAt)),
        })),
    );
    if (fit('주간보고 초안', words) || fit('주간보고서', words))
      out.push({
        key: 'report',
        group: '화면',
        label: '주간보고 초안',
        icon: <FileText />,
        go: () => ctx.open({ type: 'report' }),
      });
    if (fit('기록 스티커', words))
      out.push({
        key: 'sticker',
        group: '화면',
        label: '기록 스티커',
        icon: <Sticker />,
        go: () => ctx.open({ type: 'sticker', day: ctx.day > ctx.today ? ctx.today : ctx.day }),
      });
    if (fit(settingsLabel, words))
      out.push({
        key: 'settings',
        group: '화면',
        label: settingsLabel,
        icon: <Settings />,
        go: go.settings,
      });
    return [...out, ...making(words)];
  }, [words, data, today]);
  const active = Math.min(at, found.length - 1);

  useLayoutEffect(() => {
    const panel = box.current!,
      before = document.activeElement as HTMLElement | null;
    panel.showPopover?.();
    field.current?.focus();
    const outside = (event: PointerEvent) => {
      if (panel.contains(event.target as Node)) return;
      close();
      if (phone) swallowTap();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      const held = document.activeElement;
      if (!held || held === document.body || panel.contains(held)) before?.focus?.();
    };
  }, []);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, words]);
  const choose = (one?: Found) => {
    if (!one) return;
    close();
    one.go();
  };
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' || (event.code === 'KeyK' && (event.ctrlKey || event.metaKey))) {
      event.stopPropagation();
      close();
    } else if (event.key === 'ArrowDown') setAt(active >= found.length - 1 ? 0 : active + 1);
    else if (event.key === 'ArrowUp') setAt(active <= 0 ? found.length - 1 : active - 1);
    else if (event.key === 'Enter') choose(found[active]);
    else return;
    event.preventDefault();
  };
  return (
    <div
      ref={box}
      popover="manual"
      className="finder"
      role="dialog"
      aria-label="찾기"
      onKeyDown={keys}
      {...{ [OVERLAY]: '' }}
    >
      <label className="finder-box">
        <Search aria-hidden="true" />
        <input
          ref={field}
          role="combobox"
          aria-label="무엇이든 찾기"
          aria-expanded="true"
          aria-controls="finder-rows"
          aria-activedescendant={found.length ? `finder-row-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="업무, 일정, 기록, 날짜 찾기"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setAt(0);
          }}
        />
        {phone && (
          <button type="button" onClick={close}>
            닫기
          </button>
        )}
      </label>
      <div id="finder-rows" className="finder-rows" role="listbox" aria-label="찾은 것" ref={list}>
        {found.map((one, index) => (
          <div key={one.key} role="presentation">
            {one.group !== found[index - 1]?.group && <h3 aria-hidden="true">{one.group}</h3>}
            <button
              type="button"
              id={`finder-row-${index}`}
              role="option"
              aria-selected={index === active}
              tabIndex={-1}
              className={`finder-row pc${one.done ? ' done' : ''}${one.unnamed ? ' unnamed' : ''}`}
              style={{ '--pc': one.color || '#8a8a88' } as CSSProperties}
              onPointerMove={(event) =>
                event.pointerType === 'mouse' && index !== active && setAt(index)
              }
              onClick={() => choose(one)}
            >
              <i aria-hidden="true">{one.icon || <b />}</i>
              <span>
                <strong>{one.key.startsWith('new-') ? one.label : marked(one.label, words)}</strong>
                {one.note && <small className="num">{one.note}</small>}
              </span>
              {one.end && <em className="num">{one.end}</em>}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
/** The name with what was typed drawn over by the marker. */
function marked(name: string, words: string) {
  const at = words ? name.toLowerCase().indexOf(words.toLowerCase()) : -1;
  if (at < 0) return name;
  return (
    <>
      {name.slice(0, at)}
      <mark>{name.slice(at, at + words.length)}</mark>
      {name.slice(at + words.length)}
    </>
  );
}
