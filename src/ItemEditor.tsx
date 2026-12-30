import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  Bell,
  CalendarDays,
  Clock,
  Copy,
  MapPin,
  Folder,
  Palette,
  Play,
  StickyNote,
  Sun,
  Trash2,
} from 'lucide-react';
import type { CalendarEvent, Carried, EventEdit, Plan, Repeat } from './types';
import type { Ctx } from './ctx';
import { colourOf, nextDay, whenOf, whereOf, type DayBook, type DayItem } from './day-items';
import DateInput from './DateInput';
import { Choice, ChoiceRow, DateRow, DateTimeRow, TimeRow, type Option } from './PhoneField';
import DayStrip from './DayStrip';
import EventColour, { GOOGLE_COLOURS } from './EventColour';
import Mark from './Mark';
import RepeatField from './RepeatField';
import TimeField, { minutesOf } from './TimeField';
import { useDraft } from './draft';
import { ASKED, fieldsOf, NAMELESS, ruleOf, ruleText, timesOf, type Fields } from './item-fields';
import { calendarWords, EVENT_COLOURS, OWN_CALENDAR, OWN_COLOUR, ownOn } from './own-events';
import { canBegin, eventInput, subjectOf } from './subjects';
import { usePhone } from './phone';
import './item.css';
import { isMac } from './platform';
import {
  dayKey,
  daysBetween,
  errors,
  fromDay,
  projectTitle,
  recordDay,
  secondsInDay,
  segments,
  span,
  timeOf,
} from './utils';

const MINUTE = 60000,
  DAY = 86400000;
const timeAt = (day: string, clock: string) => new Date(`${day}T${clock}`).getTime();
/** "12월 31일 목", with the year only where it could be taken for another one's. */
const dayWords = (key: string) => {
  const date = fromDay(key),
    now = new Date(),
    year =
      date.getFullYear() === now.getFullYear() || Math.abs(daysBetween(dayKey(now), key)) < 120
        ? ''
        : `${date.getFullYear()}년 `;
  return `${year}${date.getMonth() + 1}월 ${date.getDate()}일 ${'일월화수목금토'[date.getDay()]}`;
};
const eventWords = (event: CalendarEvent) =>
  `${dayWords(dayKey(new Date(event.start)))} ${event.allDay ? '하루 종일' : `${timeOf(event.start)} – ${timeOf(event.end)}`}`;

const HELD = {
  calendar: () => '보기만 할 수 있는 캘린더예요.',
  invited: (by: string) =>
    `${by ? `${by} 님이` : '다른 사람이'} 보낸 일정이라 여기서는 보기만 돼요.`,
  kind: () => 'Google이 따로 만드는 일정이라 여기서는 보기만 돼요.',
  apple: () => 'Apple 캘린더의 일정은 여기서 보기만 돼요.',
};
const answered = (answer: string) =>
  answer === 'declined' ? ' (못 옴)' : answer === 'accepted' ? '' : ' (답 없음)';

const ALERTS: [string, string][] = [
  ['-1', '안 함'],
  ['0', '시작할 때'],
  ['5', '5분 전'],
  ['10', '10분 전'],
  ['30', '30분 전'],
  ['60', '1시간 전'],
  ['1440', '하루 전'],
];
const alertWords = (minutes: number) =>
  ALERTS.find(([value]) => Number(value) === minutes)?.[1] || `${span(minutes * 60)} 전`;

/** Where the last event was put, for the next one. */
const LAST = 'archive:event-calendar',
  HERE = 'here';
/** Where a new event goes to begin with: where the last one went, or else to Google. */
function firstCalendar(options: Option[]) {
  let last = '';
  try {
    last = localStorage.getItem(LAST) || '';
  } catch {
    /* as if there had been none */
  }
  if (last === HERE) return '';
  return (options.find((one) => one.value === last && last) || options[0]).value;
}
const keepCalendar = (id: string) => {
  try {
    localStorage.setItem(LAST, id || HERE);
  } catch {
    /* the next one simply starts in the app's own calendar */
  }
};
/** Where an event can be kept, each said as what choosing it does. An account's own one is first. */
export function calendarsOf(data: Ctx['data']): Option[] {
  const { google, settings } = data,
    on = settings.googleEnabled && google.connected,
    many = google.accounts.length > 1;
  return [
    ...(on
      ? google.calendars
          .filter((calendar) => calendar.writable)
          .sort((a, b) => +!!b.own - +!!a.own)
          .map((calendar) => {
            const name = calendarWords(calendar.title, google);
            return {
              value: calendar.id,
              label:
                calendar.own && !many
                  ? 'Google 캘린더에 저장'
                  : calendar.own
                    ? `${name}에 저장`
                    : `‘${name}’에 저장`,
              color: calendar.color,
            };
          })
      : []),
    { value: '', label: `${OWN_CALENDAR}에만 저장`, color: OWN_COLOUR },
  ];
}
/** An event still to be made, as a thing of the day it is for. */
export const freshItem = (start: number, end: number, allDay = false): DayItem => ({
  id: 'new',
  kind: 'event',
  label: '',
  ...(allDay
    ? { days: [dayKey(new Date(start)), dayKey(new Date(end - 1))], at: start, to: end }
    : { at: start, to: end }),
});

const Line = ({
  label,
  children,
  className = '',
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) => (
  <div className={`item-line ${className}`}>
    <span>{label}</span>
    <div>{children}</div>
  </div>
);

type Scope = 'one' | 'after' | 'all';
type Answers = { scope?: Scope; notify?: boolean; over?: boolean };

/**
 * One thing of a day, open: everything known about it, and all of it to be changed where it
 * stands. A new event is made in the same card. Nothing is written until 저장 is pressed, and what
 * only the user can say (which days of a repeating event, whether the guests are told) is asked
 * first, in its place.
 */
export default function ItemEditor({
  ctx,
  item,
  day,
  book,
  asks = false,
  like,
  onDone,
  onLeave,
  close = onLeave,
}: {
  ctx: Ctx;
  item: DayItem;
  /** The day it was opened from. */
  day: string;
  book: DayBook;
  /** It was dropped on this day, and only the question about it is left. */
  asks?: boolean;
  /** What a new one has in it to begin with. */
  like?: Partial<Fields>;
  /** It was changed: what it is called and the day it is on now. */
  onDone: (id: string, day: string) => void;
  /** Something else is opened in the card's place. */
  onLeave: () => void;
  /** Put away without making anything. */
  close?: () => void;
}) {
  const { data } = ctx,
    { event, plan, task, kind } = item,
    phone = usePhone(),
    making = item.id === 'new',
    google = !!event && event.id.startsWith('google:'),
    own = making || !!event?.id.startsWith('own:');
  const held = event ? (event.held === undefined ? 'apple' : event.held || undefined) : undefined,
    fixed = !!held || !!item.past,
    // An event that is somebody else's to change still has a colour and a project here.
    apart = !!held && !item.past;
  const calendars = calendarsOf(data);
  // What it was when it was opened: a change is measured against that, not against what a sync
  // may bring meanwhile.
  const [was, setWas] = useState(item),
    [start0] = useState(() => {
      const fields = fieldsOf(was, data);
      if (making) fields.calendar = firstCalendar(calendars);
      return making ? { ...fields, ...like } : fields;
    }),
    base = making ? start0 : fieldsOf(was, data),
    draft = useDraft<Fields>(making ? `day:new:${base.day1}` : `day:${item.id}`, base),
    form = draft.value,
    dirty = (draft.dirty || making) && (!fixed || apart);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    // What is being asked, and about what: a change, or taking it away.
    [ask, setAsk] = useState<'' | 'repeat' | 'guests' | 'changed'>(''),
    [doing, setDoing] = useState<'save' | 'delete'>('save'),
    [answers, setAnswers] = useState<Answers>({}),
    [met, setMet] = useState<CalendarEvent | null>(null);
  // How a series of Google's repeats is asked for when it is opened.
  const [asked, setAsked] = useState<Repeat | null | undefined>(undefined);
  useEffect(() => {
    if (!google || !event?.repeats) return;
    let on = true;
    void window.focusdesk
      .command<{ repeat: Repeat | null }>('event:rule', { id: event.id })
      .then(({ repeat }) => on && setAsked(repeat))
      .catch(() => on && setAsked(null));
    return () => {
      on = false;
    };
  }, []);
  const set = (patch: Partial<Fields>) => {
    draft.set(patch);
    setError('');
    setAsk('');
    setAnswers({});
  };

  const timed = (kind === 'event' || kind === 'plan') && !form.allDay,
    start = timed ? timeAt(form.day1, form.time1) : NaN,
    end = timed ? timeAt(form.day2, form.time2) : NaN,
    moved =
      form.allDay !== base.allDay ||
      form.day1 !== base.day1 ||
      form.day2 !== base.day2 ||
      ((timed || kind === 'due' || kind === 'start') &&
        (form.time1 !== base.time1 || form.time2 !== base.time2)),
    renamed = form.title.trim() !== base.title.trim(),
    ruled = form.repeat !== base.repeat,
    carried = kind === 'event' && !making && form.calendar !== base.calendar,
    reworded = form.place !== base.place || form.notes !== base.notes || form.alert !== base.alert,
    worded = reworded || (!apart && form.color !== base.color),
    // What is kept about an event here, and written in no calendar.
    kept = form.project !== base.project || (apart && form.color !== base.color);
  /** Times go together: what starts later ends later by as much. */
  const setTimes = (from: number, to: number) => set(timesOf(from, to, false));
  const setStart = (dayOf: string, clock: string) => {
    if (!dayOf || !clock) return;
    const from = timeAt(dayOf, clock);
    setTimes(from, from + Math.max(5 * MINUTE, end - start || 60 * MINUTE));
  };
  const setEnd = (dayOf: string, clock: string) => {
    if (!dayOf || !clock) return;
    let to = timeAt(dayOf, clock);
    // An end before the start is meant for the night after.
    if (to <= start && dayOf === form.day1) to = timeAt(nextDay(dayOf), clock);
    setTimes(start, to);
  };
  const setFirst = (first: string) => {
    if (kind === 'due' || kind === 'start') return set({ day1: first });
    if (!first) return;
    const length = form.day2 ? fromDay(form.day2).getTime() - fromDay(form.day1).getTime() : 0;
    set({
      day1: first,
      day2: form.day2 ? dayKey(new Date(fromDay(first).getTime() + length + DAY / 24)) : '',
    });
  };

  const problem = !form.title.trim()
    ? kind === 'event' && !base.title && !renamed && !making
      ? ''
      : '이름을 적어 주세요.'
    : timed && !(end > start)
      ? '끝나는 때가 시작보다 늦어야 해요.'
      : kind === 'plan' && end - start > DAY
        ? '계획은 하루를 넘길 수 없어요.'
        : kind === 'plan' && end - start < 5 * MINUTE
          ? '계획은 5분 이상이어야 해요.'
          : form.day1 && form.day2 && form.day2 < form.day1
            ? '끝이 시작보다 늦어야 해요.'
            : kind === 'goal' && !form.day1
              ? '목표 날짜를 골라 주세요.'
              : '';

  const command = <T,>(name: string, payload: unknown) =>
    window.focusdesk.command<T>(name, payload);
  /** Says what was done, with the way back where Google is told of it. */
  const tell = (words: string, undo: () => Promise<unknown>) =>
    ctx.toast(words, {
      label: '되돌리기',
      run: () =>
        void undo().then(
          () => ctx.toast('원래대로 되돌렸어요.'),
          (problem) => ctx.toast(errors(problem)),
        ),
    });
  const where = timed
    ? `${dayWords(form.day1)}요일 ${form.time1}`
    : `${dayWords(form.day1 || form.day2)}요일`;
  const said = moved
    ? renamed
      ? '이름과 때를 바꿨어요.'
      : `${where}으로 옮겼어요.`.replace('일으로', '일로')
    : renamed && !worded && !ruled
      ? '이름을 바꿨어요.'
      : ruled && !renamed && !worded
        ? form.repeat
          ? '반복을 바꿨어요.'
          : '이제 반복하지 않아요.'
        : form.color !== base.color && !renamed && !ruled && !reworded
          ? '색을 바꿨어요.'
          : '일정을 고쳤어요.';
  const later = ({ googleError, googleLater }: Carried) =>
    googleError
      ? ` Google 캘린더의 일정은 바꾸지 못했어요. ${googleError}`
      : googleLater
        ? ' 인터넷이 이어지면 Google 캘린더도 맞출게요.'
        : '';
  const times = () => ({
    allDay: form.allDay,
    start: form.allDay ? form.day1 : start,
    end: form.allDay ? form.day2 : end,
  });
  const alert = form.alert === '' ? null : Number(form.alert);
  /** The name one of the app's own events goes by, on the day it is on. */
  const nameOf = (result: EventEdit) => {
    const made = result.event as { id: string; repeat?: Repeat | null; startDay?: string };
    return made.id.includes(':')
      ? made.id
      : `own:${made.id}${made.repeat ? `@${result.day || made.startDay}` : ''}`;
  };

  async function makeEvent() {
    const made = await command<CalendarEvent & { event?: CalendarEvent; undo?: number }>(
      'event:add',
      {
        title: form.title.trim(),
        ...times(),
        place: form.place,
        notes: form.notes,
        alert,
        color: form.color,
        projectId: form.project,
        repeat: ruleOf(form.repeat),
        calendarId: form.calendar,
      },
    );
    keepCalendar(form.calendar);
    draft.clear();
    const id = made.event?.id || `own:${made.id}${ruleOf(form.repeat) ? `@${form.day1}` : ''}`,
      to = form.allDay ? form.day1 : recordDay(start);
    onDone(id, to);
    const words = `${dayWords(to)}요일에 일정을 넣었어요.`;
    if (made.event) {
      const { event: there } = made;
      ctx.toast(words, {
        label: '되돌리기',
        run: () =>
          void ctx.run('event:delete', {
            id: there.id,
            scope: 'all',
            notify: false,
          }),
      });
    } else ctx.undoable(words, made.undo);
  }
  /** Keeps the project, and the colour of one that can only be looked at, for an event. */
  const keepEvent = async (of: CalendarEvent) =>
    (
      await command<{ undo?: number } | null>('event:subject', {
        event: eventInput(of),
        ...(form.project !== base.project ? { projectId: form.project } : {}),
        ...(apart && form.color !== base.color ? { tint: form.color } : {}),
      })
    )?.undo;
  async function saveEvent(more: Answers) {
    let id = event!.id,
      result: EventEdit | null = null,
      step: number | undefined;
    if (apart) {
      step = await keepEvent(event!);
      draft.clear();
      onDone('', day);
      return ctx.undoable(
        form.project === base.project
          ? '색을 바꿨어요. 이 앱에서만 바뀌어 보여요.'
          : form.color === base.color
            ? '프로젝트를 바꿨어요.'
            : '색과 프로젝트를 바꿨어요.',
        step,
      );
    }
    if (renamed || moved || ruled || worded) {
      result = await command<EventEdit>('event:edit', {
        id,
        was: was.event,
        ...(renamed ? { title: form.title } : {}),
        ...(moved ? times() : {}),
        ...(ruled ? { repeat: ruleOf(form.repeat) } : {}),
        ...(form.place !== base.place ? { place: form.place } : {}),
        ...(form.notes !== base.notes ? { notes: form.notes } : {}),
        ...(form.alert !== base.alert ? { alert } : {}),
        ...(form.color !== base.color ? { color: form.color } : {}),
        ...more,
      });
      if (result.ask) {
        setDoing('save');
        return setAsk(result.ask);
      }
      if (result.changed) {
        setMet(result.changed);
        return setAsk('changed');
      }
      if (result.gone) {
        draft.clear();
        ctx.toast('Google 캘린더에서 지워진 일정이에요.');
        return onDone('', day);
      }
      id = nameOf(result);
    }
    if (kept) {
      const made = result?.event;
      step = await keepEvent(!made ? event! : 'startDay' in made ? ownOn(made, result!.day) : made);
    }
    if (carried) {
      const there = await command<EventEdit>('event:carry', { id, calendarId: form.calendar });
      draft.clear();
      onDone(there.repeats ? '' : there.event!.id, form.allDay ? form.day1 : recordDay(start));
      const to = data.google.calendars.find((one) => one.id === form.calendar);
      return ctx.toast(
        to
          ? `${calendarWords(to.title, data.google).replace(/^(?!Google)(.*)$/, '‘$1’ 캘린더')}로 옮겼어요.`
          : `${OWN_CALENDAR}로 옮겼어요. Google 캘린더에는 이제 없어요.`,
      );
    }
    draft.clear();
    if (!result) {
      onDone('', day);
      return kept ? ctx.undoable('프로젝트를 바꿨어요.', step) : undefined;
    }
    onDone(id, form.allDay ? form.day1 : recordDay(start));
    if (!google) return ctx.undoable(said, result.undo, step);
    const now = result.event as CalendarEvent,
      { before } = result;
    // A whole series given other days cannot be put back from here in one go.
    if (
      !before ||
      (more.scope && more.scope !== 'one' && (moved || ruled)) ||
      (result.repeats && ruled)
    )
      return ctx.toast(said);
    tell(said, async () => {
      const back = await command<EventEdit>('event:edit', {
        id: now.id,
        was: more.scope && more.scope !== 'one' ? undefined : now,
        ...(renamed ? { title: before.title } : {}),
        ...(form.place !== base.place ? { place: before.place } : {}),
        ...(form.notes !== base.notes ? { notes: before.notes } : {}),
        ...(form.alert !== base.alert ? { alert: before.alert } : {}),
        ...(form.color !== base.color ? { color: before.ownColor || '' } : {}),
        ...(moved
          ? {
              allDay: before.allDay,
              start: before.allDay ? dayKey(new Date(before.start)) : before.start,
              end: before.allDay ? dayKey(new Date(before.end - 1)) : before.end,
            }
          : {}),
        scope: more.scope,
        notify: more.notify,
      });
      if (!back.event) throw new Error('그 사이 Google에서 바뀌어서 되돌리지 않았어요.');
      if (step !== undefined) await command('undo', { step });
    });
  }
  const taskFields = (more: object) => ({
    id: task!.id,
    title: task!.title,
    projectId: task!.projectId,
    notes: task!.notes,
    tags: task!.tags,
    dueDate: task!.dueDate,
    startDate: task!.startDate,
    dueTime: task!.dueTime,
    ...more,
  });
  type Undone = { undo?: number };
  async function savePlan(more: Answers) {
    // One time of a repeating plan, or that and the ones after it.
    if (moved && !ruled && plan!.seriesId && base.repeat && !more.scope) {
      setDoing('save');
      return setAsk('repeat');
    }
    const steps: (number | undefined)[] = [];
    let told: Carried = {};
    if (renamed)
      steps.push(
        (await command<Undone>('task:update', taskFields({ title: form.title.trim() })))?.undo,
      );
    if (moved) {
      const result = await command<Plan & Carried & Undone>('plan:move', {
        id: plan!.id,
        startAt: start,
        endAt: end,
        scope: more.scope,
      });
      told = result;
      steps.push(result.undo);
    }
    if (ruled)
      steps.push(
        (
          await command<Undone>('plan:repeat', {
            id: plan!.id,
            repeat: ruleOf(form.repeat),
          })
        )?.undo,
      );
    draft.clear();
    onDone(item.id, moved ? recordDay(start) : day);
    ctx.undoable((said === '일정을 고쳤어요.' ? '계획을 고쳤어요.' : said) + later(told), ...steps);
  }
  async function save(more: Answers = {}) {
    if (busy || problem) return;
    setBusy(true);
    setError('');
    const all = { ...answers, ...more };
    setAnswers({ scope: all.scope, notify: all.notify });
    try {
      if (making) return await makeEvent();
      if (kind === 'event') return await saveEvent(all);
      if (kind === 'plan') return await savePlan(all);
      const title = form.title.trim();
      if (kind === 'goal') {
        const { undo } = await command<Undone>('goal:save', {
          id: item.goal!.id,
          name: title,
          date: form.day1,
          endDate: form.day2,
        });
        draft.clear();
        onDone(item.id, form.day1);
        return ctx.undoable('목표를 바꿨어요.', undo);
      }
      const { undo } = await command<Undone>(
        'task:update',
        taskFields({
          title,
          startDate: form.day1,
          dueDate: form.day2,
          dueTime: form.time2,
          ...(ruled ? { repeat: ruleOf(form.repeat) } : {}),
        }),
      );
      draft.clear();
      onDone(`${kind}:${task!.id}`, (kind === 'due' ? form.day2 : form.day1) || day);
      ctx.undoable(
        moved
          ? renamed
            ? '이름과 날짜를 바꿨어요.'
            : '날짜를 바꿨어요.'
          : renamed
            ? '이름을 바꿨어요.'
            : '반복을 바꿨어요.',
        undo,
      );
    } catch (problem) {
      setError(errors(problem));
    } finally {
      setBusy(false);
    }
  }
  /** Takes it away, once it is known which of its days are meant and whether guests are told. */
  async function remove(more: Answers = {}) {
    if (busy) return;
    setBusy(true);
    setError('');
    const all = { ...answers, ...more };
    setAnswers({ scope: all.scope, notify: all.notify });
    setDoing('delete');
    try {
      if (kind === 'plan') {
        if (base.repeat && !all.scope) return setAsk('repeat');
        const told = await command<(Carried & Undone) | null>('plan:delete', {
          id: plan!.id,
          scope: all.scope,
        });
        draft.clear();
        onDone('', day);
        return ctx.undoable(
          `${all.scope === 'after' ? '이날부터의 계획을' : '계획을'} 삭제했어요.${told?.googleError ? ` Google 캘린더의 일정은 삭제하지 못했어요. ${told.googleError}` : told?.googleLater ? ' 인터넷이 이어지면 Google 캘린더에서도 삭제할게요.' : ''}`,
          told?.undo,
        );
      }
      if (kind === 'goal') {
        const { undo } = await command<Undone>('goal:delete', { id: item.goal!.id });
        draft.clear();
        onDone('', day);
        return ctx.undoable('목표를 삭제했어요.', undo);
      }
      const result = await command<EventEdit>('event:delete', { id: event!.id, ...all });
      if (result?.ask) return setAsk(result.ask);
      draft.clear();
      onDone('', day);
      const words = '일정을 삭제했어요.';
      if (result?.held)
        ctx.toast(words, {
          label: '되돌리기',
          run: () => void ctx.run('event:keep', { held: result.held }),
        });
      else ctx.undoable(words, result?.undo);
    } catch (problem) {
      setError(errors(problem));
    } finally {
      setBusy(false);
    }
  }

  const cancel = () => (asks ? onDone('', day) : (setAsk(''), setAnswers({})));
  useEffect(() => {
    if (!asks) return;
    if (dirty) void save();
    // Put down without an answer, it is still where it was.
    return draft.clear;
  }, []);

  // The name takes as many lines as it needs, and so do the notes.
  const name = useRef<HTMLTextAreaElement>(null),
    notes = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    for (const area of [name.current, notes.current]) {
      if (!area) continue;
      area.style.height = '0';
      area.style.height = `${area.scrollHeight}px`;
    }
  }, [form.title, form.notes, phone]);
  // A new one is given its name first. On a phone the keyboard waits until it is asked for.
  useEffect(() => {
    if (making && !phone) name.current?.focus({ preventScroll: true });
  }, []);
  // A question comes up where the button was: the keyboard goes on from there.
  const foot = useRef<HTMLElement>(null);
  useEffect(() => {
    if (ask) foot.current?.querySelector<HTMLElement>('.item-ask button')?.focus();
  }, [ask]);

  const projects = data.projects.filter(
      (project) => (!project.archived && !project.isInbox) || project.id === form.project,
    ),
    linked = projects.find((project) => project.id === form.project),
    calendarColour = apart
      ? event!.calendarColor || event!.color || OWN_COLOUR
      : form.calendar
        ? calendars.find((one) => one.value === form.calendar)?.color || OWN_COLOUR
        : OWN_COLOUR,
    // What it is drawn in without a colour of its own: its project's, then its calendar's.
    plain = (apart && event!.ownColor) || linked?.color || calendarColour,
    color = kind === 'event' ? form.color || plain : colourOf(item, data),
    place = whereOf(item, data);
  const dateRow = (
    label: string,
    title: string,
    value: string,
    change: (day: string) => void,
    more: { min?: string; required?: boolean; empty?: string } = {},
    after?: ReactNode,
  ) =>
    phone ? (
      <DateRow label={label} title={title} value={value} onChange={change} {...more} />
    ) : (
      <Line label={label}>
        <DateInput
          label={title}
          empty="없음"
          words={dayWords}
          value={value}
          onChange={change}
          disabled={busy}
          {...more}
        />
        {after}
      </Line>
    );
  const guests = event?.guests || [],
    shared = !!event?.by && !fixed;
  const rule = form.repeat === ASKED ? (asked ?? null) : ruleOf(form.repeat),
    // Google's own way of repeating, which cannot be said here.
    odd = form.repeat === ASKED && asked === null;
  const repeatRow =
    kind === 'goal' ||
    (kind === 'due' && !form.day2) ||
    (kind === 'start' && !form.day2) ? null : form.repeat === ASKED && asked === undefined ? (
      !phone && (
        <Line label="반복">
          <span className="item-quiet">읽는 중</span>
        </Line>
      )
    ) : odd ? (
      <Line label="반복">
        <span className="item-quiet">Google 캘린더에서 정한 대로</span>
      </Line>
    ) : (
      <RepeatField
        value={rule}
        day={kind === 'due' || kind === 'start' ? form.day2 : form.day1}
        disabled={busy}
        onChange={(next) => set({ repeat: ruleText(next) })}
        line={(label, children, more) => (
          <Line key={label} label={label} className={more ? 'part' : ''}>
            {children}
          </Line>
        )}
      />
    );
  const usualAlert = form.allDay
    ? data.settings.eventAlert < 0
      ? '안 함'
      : '당일 아침'
    : alertWords(data.settings.eventAlert);
  const alertOptions: Option[] = [
    {
      value: '',
      label: form.calendar ? '캘린더 설정대로' : usualAlert,
      note: form.calendar ? '' : '기본',
    },
    ...ALERTS.map(([value, label]) => ({
      value,
      label: form.allDay && value === '0' ? '당일 아침' : label,
    })),
    ...(form.alert && !ALERTS.some(([value]) => value === form.alert)
      ? [{ value: form.alert, label: alertWords(Number(form.alert)) }]
      : []),
  ];
  // An event with guests stays in its account: taken out of it, it would be gone from their calendars.
  const accountOf = (id?: string) => data.google.calendars.find((one) => one.id === id)?.slot;
  const calendarOptions = guests.length
    ? calendars.filter((one) => one.value && accountOf(one.value) === accountOf(event?.calendarId))
    : calendars;
  const there = data.google.calendars.find((one) => one.id === form.calendar),
    // One of the user's own colours is the nearest of Google's eleven there, until Google is
    // allowed to take more of them.
    near = !!form.calendar && !!form.color && !there?.exact && !GOOGLE_COLOURS.includes(form.color);
  const swatches = kind === 'event' && !item.past && (
    <>
      <EventColour
        value={form.color}
        plain={plain}
        plainName={
          linked && plain === linked.color
            ? '프로젝트 색'
            : form.calendar || apart
              ? '캘린더 색'
              : '기본 색'
        }
        google={!!form.calendar || (apart && google)}
        made={[
          ...data.events.map((one) => one.color),
          ...data.google.events.map((one) => one.ownColor || ''),
          ...data.subjects.map((one) => one.event.tint),
        ]
          .reverse()
          .filter((one) => !EVENT_COLOURS.includes(one) && !GOOGLE_COLOURS.includes(one))}
        disabled={busy}
        onChange={(color) => set({ color })}
      />
      {near && (
        <p className="item-hint">
          Google 캘린더에서는 가장 비슷한 기본색으로 보여요.{' '}
          {there?.mine && (
            <button
              type="button"
              className="item-link"
              onClick={() => void ctx.run('google:colours', { calendarId: form.calendar })}
            >
              Google에서도 이 색으로
            </button>
          )}
        </p>
      )}
      {apart && <p className="item-hint">이 앱에서만 바뀌어 보여요.</p>}
    </>
  );
  const projectOptions: Option[] = [
    { value: '', label: '없음' },
    ...projects.map((project) => ({
      value: project.id,
      label: projectTitle(project),
      color: project.color,
    })),
  ];
  const projectRow =
    kind === 'event' &&
    projects.length > 0 &&
    (phone ? (
      <ChoiceRow
        label="프로젝트"
        title="프로젝트"
        icon={<Folder size={20} />}
        required
        disabled={busy}
        value={form.project}
        onChange={(project) => set({ project })}
        options={projectOptions}
      />
    ) : (
      <Line label="프로젝트">
        <Choice
          title="프로젝트"
          disabled={busy}
          value={form.project}
          onChange={(project) => set({ project })}
          options={projectOptions}
        />
      </Line>
    ));
  const colourRow =
    swatches &&
    (phone ? (
      <div className="field colours">
        <span>
          <i className="field-row-icon" aria-hidden="true">
            <Palette size={20} />
          </i>
          색
        </span>
        <div>{swatches}</div>
      </div>
    ) : (
      <Line label="색" className="tall colours">
        {swatches}
      </Line>
    ));
  const link = /^https:\/\/\S+$/.test(form.place) && google && form.place === base.place;
  const words = !fixed && kind === 'event' && (
    <>
      {phone ? (
        <>
          {calendarOptions.length > 1 && (
            <ChoiceRow
              label="저장할 곳"
              title="저장할 곳"
              icon={<CalendarDays size={20} />}
              required
              disabled={busy}
              value={form.calendar}
              onChange={(calendar) => set({ calendar })}
              options={calendarOptions}
            />
          )}
          <ChoiceRow
            label="알림"
            title="알림"
            icon={<Bell size={20} />}
            required
            disabled={busy}
            value={form.alert}
            onChange={(alert) => set({ alert })}
            options={alertOptions}
          />
          {projectRow}
          {colourRow}
          <label className="field">
            <span>
              <i className="field-row-icon" aria-hidden="true">
                <MapPin size={20} />
              </i>
              <em className="sr-only">장소</em>
            </span>
            <input
              className="row-text"
              value={form.place}
              maxLength={1000}
              placeholder="장소"
              disabled={busy}
              onChange={(change) => set({ place: change.target.value })}
            />
          </label>
          {!event?.notesHeld && (
            <label className="field">
              <span>
                <i className="field-row-icon" aria-hidden="true">
                  <StickyNote size={20} />
                </i>
                <em className="sr-only">메모</em>
              </span>
              <textarea
                ref={notes}
                className="row-text"
                rows={1}
                value={form.notes}
                maxLength={8000}
                placeholder="메모"
                disabled={busy}
                onChange={(change) => set({ notes: change.target.value })}
              />
            </label>
          )}
        </>
      ) : (
        <>
          {calendarOptions.length > 1 && (
            <Line label="저장할 곳">
              <Choice
                title="저장할 곳"
                disabled={busy}
                value={form.calendar}
                onChange={(calendar) => set({ calendar })}
                options={calendarOptions}
              />
            </Line>
          )}
          <Line label="알림">
            <Choice
              title="일정 알림"
              disabled={busy}
              value={form.alert}
              onChange={(alert) => set({ alert })}
              options={alertOptions}
            />
          </Line>
          <Line label="장소">
            <input
              className="item-text"
              aria-label="장소"
              value={form.place}
              maxLength={1000}
              placeholder="없음"
              disabled={busy}
              onChange={(change) => set({ place: change.target.value })}
            />
            {link && (
              <button
                type="button"
                className="item-link"
                onClick={() => void ctx.run('google:open', { id: event!.id, place: true })}
              >
                열기
              </button>
            )}
          </Line>
          {!event?.notesHeld && (
            <Line label="메모" className="tall">
              <textarea
                ref={notes}
                className="item-text"
                aria-label="메모"
                rows={1}
                value={form.notes}
                maxLength={8000}
                placeholder="없음"
                disabled={busy}
                onChange={(change) => set({ notes: change.target.value })}
              />
            </Line>
          )}
          {projectRow}
          {colourRow}
        </>
      )}
    </>
  );
  const wholeDay = (
    <input
      type="checkbox"
      className="toggle"
      role="switch"
      aria-label="하루 종일"
      checked={form.allDay}
      disabled={busy}
      onChange={(change) =>
        // From hours to whole days and back: the hours that were set are still there.
        set({ allDay: change.target.checked })
      }
    />
  );
  const another = () => {
    onLeave();
    if (kind === 'plan')
      ctx.open({
        type: 'plan',
        taskId: plan!.taskId,
        startAt: plan!.startAt,
        minutes: Math.round((plan!.endAt - plan!.startAt) / MINUTE),
      });
    else ctx.open({ type: 'event', like: { ...form, repeat: ruleText(rule) } });
  };
  const doneId = item.past?.id;
  // The focus on it: on the day it was opened from, and on all of its days.
  const subject = event && subjectOf(data, event),
    spent = subject
      ? [
          ...data.sessions,
          { taskId: data.timer?.taskId || '', segments: segments(data.timer, ctx.now) },
        ].filter((session) => session.taskId === subject.id)
      : [],
    thatDay = spent.reduce((sum, session) => sum + secondsInDay(session, day), 0),
    focused = spent.reduce(
      (sum, session) =>
        sum + session.segments.reduce((all, part) => all + (part.end - part.start) / 1000, 0),
      0,
    ),
    timing = !!subject && ctx.current?.taskId === subject.id,
    // It is focused on during the day it is on, and written down from when it has begun.
    startable = !!event && !timing && canBegin(event, ctx.now),
    begun = !!event && event.start <= ctx.now;

  return (
    <form
      className={`item-open pc${fixed ? ' fixed' : ''}${making ? ' making' : ''}`}
      style={{ '--pc': color || '#8a8a88' } as React.CSSProperties}
      onSubmit={(submit) => {
        submit.preventDefault();
        if (dirty && !ask) void save();
      }}
    >
      {making ? (
        <div className="item-switch segmented" role="group" aria-label="무엇을 넣을까요">
          <button type="button" aria-pressed>
            일정
          </button>
          {!isMac && (
            <button
              type="button"
              aria-pressed={false}
              onClick={() => {
                draft.clear();
                onLeave();
                ctx.open({
                  type: 'plan',
                  startAt: timed ? start : timeAt(form.day1, form.time1 || '09:00'),
                  title: form.title,
                  minutes: timed ? Math.min(1440, Math.round((end - start) / MINUTE)) : undefined,
                });
              }}
            >
              시간 계획
            </button>
          )}
          <button
            type="button"
            aria-pressed={false}
            onClick={() => {
              draft.clear();
              onLeave();
              ctx.open({ type: 'task', dueDate: form.day1, title: form.title });
            }}
          >
            마감 업무
          </button>
        </div>
      ) : (
        <p className="item-kind">
          <Mark item={item} data={data} />
          {item.past
            ? '끝낸 업무'
            : kind === 'plan'
              ? base.repeat
                ? '반복 계획'
                : '시간 계획'
              : kind === 'due' || kind === 'start'
                ? whenOf(item, day)
                : kind === 'goal'
                  ? '목표'
                  : event?.repeats
                    ? '반복 일정'
                    : '일정'}
          {place && kind !== 'goal' && ` · ${place}`}
        </p>
      )}
      {fixed ? (
        <h3 className="item-name">{item.label}</h3>
      ) : (
        <textarea
          ref={name}
          className={`item-name${item.done ? ' done' : ''}`}
          aria-label={kind === 'goal' ? '목표 이름' : kind === 'event' ? '일정 이름' : '업무 이름'}
          rows={1}
          maxLength={kind === 'goal' ? 60 : 500}
          placeholder={making ? '제목' : NAMELESS}
          value={form.title}
          disabled={busy}
          onChange={(change) => set({ title: change.target.value.replace(/\n/g, ' ') })}
          onKeyDown={(key) => {
            if (key.key !== 'Enter' || key.nativeEvent.isComposing) return;
            key.preventDefault();
            if (dirty) void save();
            else name.current?.blur();
          }}
        />
      )}
      {fixed ? (
        event && (
          <div className="item-lines">
            <Line label="때">
              {event.allDay
                ? `${dayWords(form.day1)}${form.day2 !== form.day1 ? ` – ${dayWords(form.day2)}` : ''} · 하루 종일`
                : `${dayWords(form.day1)} ${form.time1} – ${form.day2 !== form.day1 ? `${dayWords(form.day2)} ` : ''}${form.time2}`}
            </Line>
            {!phone && projectRow}
            {!phone && colourRow}
          </div>
        )
      ) : kind === 'event' || kind === 'plan' ? (
        <div className={phone ? 'field-rows' : 'item-lines'}>
          {phone ? (
            <>
              {kind === 'event' && (
                <div className="field">
                  <span>
                    <i className="field-row-icon" aria-hidden="true">
                      <Sun size={20} />
                    </i>
                    하루 종일
                  </span>
                  {wholeDay}
                </div>
              )}
              {form.allDay ? (
                <>
                  <DateRow
                    label="시작"
                    icon={<Clock size={20} />}
                    title="시작하는 날"
                    required
                    value={form.day1}
                    onChange={setFirst}
                  />
                  <DateRow
                    label="끝"
                    icon={<></>}
                    title="끝나는 날"
                    required
                    min={form.day1}
                    value={form.day2}
                    onChange={(value) => set({ day2: value })}
                  />
                </>
              ) : (
                <>
                  <DateTimeRow
                    label="시작"
                    icon={<Clock size={20} />}
                    title="시작하는 때"
                    required
                    value={`${form.day1}T${form.time1}`}
                    onChange={(value) => setStart(value.slice(0, 10), value.slice(11, 16))}
                  />
                  <DateTimeRow
                    label="끝"
                    icon={<></>}
                    title="끝나는 때"
                    required
                    value={`${form.day2}T${form.time2}`}
                    onChange={(value) => setEnd(value.slice(0, 10), value.slice(11, 16))}
                  />
                </>
              )}
            </>
          ) : (
            <>
              <Line label="시작">
                <DateInput
                  label="시작하는 날"
                  words={dayWords}
                  required
                  value={form.day1}
                  disabled={busy}
                  onChange={(value) =>
                    form.allDay ? setFirst(value) : setStart(value, form.time1)
                  }
                />
                {!form.allDay && (
                  <TimeField
                    label="시작 시각"
                    value={form.time1}
                    disabled={busy}
                    onChange={(time) => setStart(form.day1, time)}
                  />
                )}
                {kind === 'event' && (
                  <label className="item-whole">
                    종일
                    {wholeDay}
                  </label>
                )}
              </Line>
              <Line label="끝">
                <DateInput
                  label="끝나는 날"
                  words={dayWords}
                  required
                  className={form.day2 === form.day1 && !form.allDay ? 'faint' : ''}
                  value={form.day2}
                  min={form.day1}
                  disabled={busy}
                  onChange={(value) =>
                    value && (form.allDay ? set({ day2: value }) : setEnd(value, form.time2))
                  }
                />
                {!form.allDay && (
                  <>
                    <TimeField
                      label="끝 시각"
                      value={form.time2}
                      from={form.time1}
                      disabled={busy}
                      onChange={(time) => {
                        const by = (minutesOf(time) - minutesOf(form.time1) + 1440) % 1440;
                        setTimes(start, start + (by || 1440) * MINUTE);
                      }}
                    />
                    <small>{end > start ? span((end - start) / 1000) : ''}</small>
                  </>
                )}
              </Line>
            </>
          )}
          {repeatRow}
          {words}
        </div>
      ) : kind === 'goal' ? (
        <div className={phone ? 'field-rows' : 'item-lines'}>
          {dateRow('첫날', '목표 날짜', form.day1, setFirst, { required: true })}
          {dateRow('끝날', '끝나는 날', form.day2, (value) => set({ day2: value }), {
            min: form.day1,
            empty: '하루만',
          })}
        </div>
      ) : (
        <div className={phone ? 'field-rows' : 'item-lines'}>
          {dateRow(
            '마감',
            '마감일',
            form.day2,
            (value) => set({ day2: value, ...(value ? {} : { time2: '', repeat: '' }) }),
            { min: form.day1 || undefined },
            form.day2 && (
              <TimeField
                label="마감 시각"
                empty="시각"
                value={form.time2}
                disabled={busy}
                onChange={(time2) => set({ time2 })}
              />
            ),
          )}
          {phone && form.day2 && (
            <TimeRow
              label="마감 시각"
              title="마감 시각"
              value={form.time2}
              onChange={(time2) => set({ time2 })}
            />
          )}
          {dateRow('시작', '시작일', form.day1, setFirst)}
          {repeatRow}
        </div>
      )}
      {timed &&
        !fixed &&
        end > start &&
        end - start <= DAY &&
        recordDay(start) === recordDay(end - 1) && (
          <DayStrip
            day={recordDay(start)}
            start={start}
            end={end}
            color={color}
            others={book.of(recordDay(start)).filter((one) => one.id !== item.id)}
            colourOf={(one) => colourOf(one, data)}
            onChange={setTimes}
          />
        )}
      {event &&
        ((fixed && event.place) ||
          ((fixed || event.notesHeld) && event.notes) ||
          guests.length > 0) && (
          <div className="item-lines more">
            {fixed && event.place && (
              <Line label="장소">
                {/^https:\/\/\S+$/.test(event.place) ? (
                  <button
                    type="button"
                    className="item-link"
                    onClick={() => void ctx.run('google:open', { id: event.id, place: true })}
                  >
                    {event.place.slice(8)}
                  </button>
                ) : (
                  event.place
                )}
              </Line>
            )}
            {guests.length > 0 && (
              <Line label="손님">
                {guests
                  .slice(0, 4)
                  .map((guest) => guest.name + answered(guest.answer))
                  .join(', ')}
                {guests.length > 4 && ` 외 ${guests.length - 4}명`}
              </Line>
            )}
            {(fixed || event.notesHeld) && event.notes && (
              <Line label="메모" className="notes">
                {event.notes}
              </Line>
            )}
          </div>
        )}
      {plan?.googleEventId && kind === 'plan' && (
        <div className="item-lines more">
          <Line label="캘린더">
            {calendarWords(
              data.google.calendars.find(
                (one) =>
                  one.id === plan.googleCalendarId ||
                  (one.primary && (plan.googleCalendarId || 'primary') === 'primary'),
              )?.title || 'Google 캘린더',
              data.google,
            )}
            에도 있어요
          </Line>
        </div>
      )}
      {apart && phone && (
        <div className="field-rows">
          {projectRow}
          {colourRow}
        </div>
      )}
      {event && (focused > 0 || timing || startable || begun) && (
        <div className="item-lines more">
          <Line label="집중" className="focus">
            <span className="num">
              {thatDay >= 60 ? span(thatDay) : thatDay > 0 || timing ? '1분 미만' : '아직 없음'}
              {/* Of one that comes round again, all of its days too. */}
              {focused - thatDay >= 60 && <small>모두 더해 {span(focused)}</small>}
            </span>
            {timing ? (
              <em>{ctx.current!.status === 'running' ? '집중 중' : '잠시 멈춤'}</em>
            ) : (
              startable && (
                <button
                  type="button"
                  className="begin"
                  disabled={busy || dirty}
                  onClick={() => {
                    onLeave();
                    ctx.startEvent(event);
                  }}
                >
                  <Play size={11} fill="currentColor" aria-hidden="true" />
                  집중 시작
                </button>
              )
            )}
            {begun && (
              <button
                type="button"
                disabled={busy || dirty}
                onClick={() => {
                  onLeave();
                  ctx.open({ type: 'addSession', event });
                }}
              >
                기록 추가
              </button>
            )}
          </Line>
        </div>
      )}
      {held && <p className="item-held">{HELD[held](event!.by || '')}</p>}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <footer ref={foot} className={`item-foot${dirty ? ' dirty' : ''}`}>
        {ask === 'repeat' ? (
          <div className="item-ask scopes" role="group" aria-label="반복되는 일정">
            <p>
              <b>{kind === 'plan' ? '반복되는 계획이에요.' : '반복되는 일정이에요.'}</b> 어디까지{' '}
              {doing === 'delete' ? '삭제할까요?' : '바꿀까요?'}
            </p>
            {(
              [
                ['one', kind === 'plan' ? '이 계획만' : '이 일정만'],
                ['after', kind === 'plan' ? '이 계획과 이후 모두' : '이 일정과 이후 모두'],
                ['all', '반복되는 모든 날'],
              ] as [Scope, string][]
            )
              // Another way of repeating is never for one day alone.
              .filter(
                ([scope]) =>
                  !(scope === 'one' && ruled && doing === 'save') &&
                  !(scope === 'all' && kind === 'plan'),
              )
              .map(([scope, words]) => (
                <button
                  type="button"
                  key={scope}
                  className="secondary"
                  onClick={() => void (doing === 'delete' ? remove({ scope }) : save({ scope }))}
                >
                  {words}
                </button>
              ))}
            <button type="button" className="text-button" onClick={cancel}>
              취소
            </button>
          </div>
        ) : ask === 'guests' ? (
          <div className="item-ask" role="group" aria-label="손님이 있는 일정">
            <p>
              <b>
                손님 {guests.length}명의 캘린더에서도 {doing === 'delete' ? '사라져요' : '바뀌어요'}
                .
              </b>{' '}
              {doing === 'delete' ? '취소됐다고' : '바뀐 것을'} 메일로 알릴까요?
            </p>
            <div>
              <button type="button" className="secondary" onClick={cancel}>
                취소
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  void (doing === 'delete' ? remove({ notify: true }) : save({ notify: true }))
                }
              >
                메일로 알리기
              </button>
              <button
                type="button"
                className="primary"
                onClick={() =>
                  void (doing === 'delete' ? remove({ notify: false }) : save({ notify: false }))
                }
              >
                알리지 않기
              </button>
            </div>
          </div>
        ) : ask === 'changed' && met ? (
          <div className="item-ask" role="group" aria-label="Google에서 바뀐 일정">
            <p>
              <b>그 사이 Google에서 바뀌었어요.</b> 지금은 ‘{met.title}’, {eventWords(met)}이에요.
            </p>
            <div>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  // As Google has it: what was typed here is let go.
                  draft.clear();
                  setWas(book.find(item.id) || item);
                  onDone('', day);
                }}
              >
                그대로 두기
              </button>
              <button type="button" className="primary" onClick={() => void save({ over: true })}>
                내가 적은 대로
              </button>
            </div>
          </div>
        ) : dirty ? (
          <>
            {shared && (
              <p className="item-note">
                {event!.by} 님이 만든 일정이에요. 이 캘린더를 함께 보는 사람에게도 바뀌어 보여요.
              </p>
            )}
            {kind === 'plan' && renamed && (
              <p className="item-note">
                업무 이름이 바뀌어요. 다른 날의 계획도 같이 바뀌어 보여요.
              </p>
            )}
            <div>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  if (!making) return draft.reset();
                  draft.clear();
                  close();
                }}
              >
                {making ? '취소' : '되돌리기'}
              </button>
              <button className="primary" disabled={busy || !!problem} title={problem}>
                {busy ? '저장하는 중…' : '저장'}
              </button>
            </div>
            {problem && !(making && !form.title) && <p className="field-error">{problem}</p>}
          </>
        ) : (
          <div className="item-ways">
            {doneId && (
              <button
                type="button"
                onClick={async () => {
                  const told = await ctx.run<Undone>('done:remove', { id: doneId });
                  if (!told) return;
                  onDone('', day);
                  ctx.undoable('완료를 취소했어요.', told.undo);
                }}
              >
                완료 취소
              </button>
            )}
            {google && (
              <button type="button" onClick={() => void ctx.run('google:open', { id: event!.id })}>
                Google에서 열기
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            )}
            {task && (
              <button
                type="button"
                onClick={() => {
                  onLeave();
                  ctx.selectTask(task);
                }}
              >
                업무 열기
              </button>
            )}
            {task && !item.past && (kind === 'due' || kind === 'start') && (
              <button
                type="button"
                onClick={() => {
                  onLeave();
                  ctx.open({ type: 'task', task });
                }}
              >
                업무 수정
              </button>
            )}
            {((kind === 'event' && !fixed) || kind === 'plan') && (
              <button type="button" onClick={another}>
                <Copy size={14} aria-hidden="true" />
                복제
              </button>
            )}
            {((kind === 'event' && !fixed) || kind === 'plan' || kind === 'goal') && (
              <button type="button" className="danger" data-delete="" onClick={() => void remove()}>
                <Trash2 size={14} aria-hidden="true" />
                삭제
              </button>
            )}
          </div>
        )}
      </footer>
    </form>
  );
}
