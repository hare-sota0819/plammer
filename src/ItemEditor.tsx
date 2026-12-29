import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { CalendarEvent, Carried, EventEdit, Plan } from './types';
import type { Ctx } from './ctx';
import { colourOf, nextDay, whenOf, whereOf, type DayBook, type DayItem } from './day-items';
import { DateField, DateRow, DateTimeRow } from './PhoneField';
import DayStrip from './DayStrip';
import Mark from './Mark';
import TimeField, { minutesOf } from './TimeField';
import { useDraft } from './draft';
import { fieldsOf, NAMELESS, timesOf, type Fields } from './item-fields';
import { usePhone } from './phone';
import { dayKey, errors, fromDay, recordDay, span, timeOf } from './utils';

const MINUTE = 60000,
  DAY = 86400000;
const timeAt = (day: string, clock: string) => new Date(`${day}T${clock}`).getTime();
const dayWords = (key: string) => {
  const date = fromDay(key);
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${'일월화수목금토'[date.getDay()]}`;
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

/** A day as it is written; pressed, it opens the system's own calendar to pick another. */
function DayValue({
  label,
  value,
  min,
  empty = '없음',
  quiet,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  empty?: string;
  quiet?: boolean;
  disabled?: boolean;
  onChange: (day: string) => void;
}) {
  return (
    <span className={`day-value num${quiet || !value ? ' faint' : ''}`}>
      {value ? dayWords(value) : empty}
      <input
        type="date"
        aria-label={label}
        value={value}
        min={min}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onClick={(event) => {
          try {
            event.currentTarget.showPicker();
          } catch {
            /* typed instead */
          }
        }}
      />
    </span>
  );
}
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

/**
 * One thing of a day, open: everything known about it, and its name, day and hours to be changed
 * where they stand. Nothing is written until 저장 is pressed, and what only the user can say
 * (which days of a repeating event, whether the guests are told) is asked first, in its place.
 */
export default function ItemEditor({
  ctx,
  item,
  day,
  book,
  asks = false,
  onDone,
  onLeave,
}: {
  ctx: Ctx;
  item: DayItem;
  /** The day it was opened from. */
  day: string;
  book: DayBook;
  /** It was dropped on this day, and only the question about it is left. */
  asks?: boolean;
  /** It was changed: what it is called and the day it is on now. */
  onDone: (id: string, day: string) => void;
  /** Something else is opened in the card's place. */
  onLeave: () => void;
}) {
  const { data } = ctx,
    { event, plan, task, kind } = item,
    phone = usePhone();
  const held = event ? (event.held === undefined ? 'apple' : event.held || undefined) : undefined,
    fixed = !!held;
  // What it was when it was opened: a change is measured against that, not against what a sync
  // may bring meanwhile.
  const [was, setWas] = useState(item),
    base = fieldsOf(was, data.settings),
    draft = useDraft<Fields>(`day:${item.id}`, base),
    form = draft.value,
    dirty = draft.dirty && !fixed;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [ask, setAsk] = useState<'' | 'repeat' | 'guests' | 'changed'>(''),
    [answers, setAnswers] = useState<{ scope?: 'one' | 'all'; notify?: boolean }>({}),
    [met, setMet] = useState<CalendarEvent | null>(null);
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
      (timed && (form.time1 !== base.time1 || form.time2 !== base.time2)),
    renamed = form.title.trim() !== base.title.trim();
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
    ? kind === 'event' && !base.title && !renamed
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
  /** Says what was done, with the way back. */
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
    : '이름을 바꿨어요.';
  const later = ({ googleError, googleLater }: Carried) =>
    googleError
      ? ` Google 캘린더의 일정은 바꾸지 못했어요. ${googleError}`
      : googleLater
        ? ' 인터넷이 이어지면 Google 캘린더도 맞출게요.'
        : '';

  async function saveEvent(more: { scope?: 'one' | 'all'; notify?: boolean; over?: boolean }) {
    const change = {
      id: event!.id,
      was: was.event,
      ...(renamed ? { title: form.title } : {}),
      ...(moved
        ? {
            allDay: form.allDay,
            start: form.allDay ? form.day1 : start,
            end: form.allDay ? form.day2 : end,
          }
        : {}),
      ...more,
    };
    const result = await command<EventEdit>('google:edit', change);
    if (result.ask) return setAsk(result.ask);
    if (result.changed) {
      setMet(result.changed);
      return setAsk('changed');
    }
    draft.clear();
    if (result.gone) {
      ctx.toast('Google 캘린더에서 지워진 일정이에요.');
      return onDone('', day);
    }
    const now = result.event!,
      before = result.before!;
    onDone(now.id, recordDay(now.start));
    tell(said, async () => {
      const back = await command<EventEdit>('google:edit', {
        id: now.id,
        was: more.scope === 'all' ? undefined : now,
        ...(renamed ? { title: before.title } : {}),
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
    ...more,
  });
  async function save(more: { scope?: 'one' | 'all'; notify?: boolean; over?: boolean } = {}) {
    if (busy || problem) return;
    setBusy(true);
    setError('');
    const all = { ...answers, ...more };
    setAnswers({ scope: all.scope, notify: all.notify });
    try {
      if (kind === 'event') return await saveEvent(all);
      const title = form.title.trim();
      if (kind === 'goal') {
        const { goalName, goalDate, goalEndDate } = data.settings;
        await command('goal:update', { name: title, date: form.day1, endDate: form.day2 });
        draft.clear();
        onDone(item.id, form.day1);
        tell('목표를 바꿨어요.', () =>
          command('goal:update', { name: goalName, date: goalDate, endDate: goalEndDate || '' }),
        );
        return;
      }
      if (kind === 'plan') {
        let told: Carried = {};
        if (renamed) await command('task:update', taskFields({ title }));
        if (moved)
          told = await command<Plan & Carried>('plan:move', {
            id: plan!.id,
            startAt: start,
            endAt: end,
          });
        draft.clear();
        onDone(item.id, moved ? recordDay(start) : day);
        tell(said + later(told), async () => {
          if (renamed) await command('task:update', taskFields({}));
          if (moved)
            await command('plan:move', {
              id: plan!.id,
              startAt: plan!.startAt,
              endAt: plan!.endAt,
            });
        });
        return;
      }
      await command('task:update', taskFields({ title, startDate: form.day1, dueDate: form.day2 }));
      draft.clear();
      onDone(item.id, (kind === 'due' ? form.day2 : form.day1) || day);
      tell(
        moved ? (renamed ? '이름과 날짜를 바꿨어요.' : '날짜를 바꿨어요.') : '이름을 바꿨어요.',
        () => command('task:update', taskFields({})),
      );
    } catch (problem) {
      setError(errors(problem));
    } finally {
      setBusy(false);
    }
  }

  const cancel = () => (asks ? onDone('', day) : setAsk(''));
  useEffect(() => {
    if (!asks) return;
    if (dirty) void save();
    // Put down without an answer, it is still where it was.
    return draft.clear;
  }, []);

  // The name takes as many lines as it needs.
  const name = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const area = name.current;
    if (!area) return;
    area.style.height = '0';
    area.style.height = `${area.scrollHeight}px`;
  }, [form.title, phone]);
  // A question comes up where the button was: the keyboard goes on from there.
  const foot = useRef<HTMLElement>(null);
  useEffect(() => {
    if (ask) foot.current?.querySelector<HTMLElement>('.item-ask button')?.focus();
  }, [ask]);

  const color = colourOf(item, data),
    place = whereOf(item, data);
  const dateRow = (
    label: string,
    title: string,
    value: string,
    change: (day: string) => void,
    more = {},
  ) =>
    phone ? (
      <DateRow label={label} title={title} value={value} onChange={change} {...more} />
    ) : (
      <Line label={label}>
        <DayValue label={title} value={value} onChange={change} disabled={busy} {...more} />
        {value && !('required' in more) && (
          <button
            type="button"
            className="item-clear"
            aria-label={`${title} 지우기`}
            onClick={() => change('')}
          >
            ×
          </button>
        )}
      </Line>
    );
  const guests = event?.guests || [],
    shared = !!event?.by && !fixed;

  return (
    <form
      className={`item-open pc${fixed ? ' fixed' : ''}`}
      onSubmit={(submit) => {
        submit.preventDefault();
        if (dirty) void save();
      }}
    >
      <p className="item-kind">
        <Mark item={item} data={data} />
        {kind === 'plan'
          ? '시간 계획'
          : kind === 'due' || kind === 'start'
            ? whenOf(item, day)
            : kind === 'goal'
              ? '목표'
              : event?.repeats
                ? '반복 일정'
                : '일정'}
        {place && kind !== 'goal' && ` · ${place}`}
      </p>
      {fixed ? (
        <h3 className="item-name">{item.label}</h3>
      ) : (
        <textarea
          ref={name}
          className={`item-name${item.done ? ' done' : ''}`}
          aria-label={kind === 'goal' ? '목표 이름' : kind === 'event' ? '일정 이름' : '업무 이름'}
          rows={1}
          maxLength={kind === 'goal' ? 60 : 500}
          placeholder={NAMELESS}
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
        <div className="item-lines">
          <Line label="때">
            {event!.allDay
              ? `${dayWords(form.day1)}${form.day2 !== form.day1 ? ` – ${dayWords(form.day2)}` : ''} · 하루 종일`
              : `${dayWords(form.day1)} ${form.time1} – ${form.day2 !== form.day1 ? `${dayWords(form.day2)} ` : ''}${form.time2}`}
          </Line>
        </div>
      ) : kind === 'event' || kind === 'plan' ? (
        <div className={phone ? 'field-rows' : 'item-lines'}>
          {phone ? (
            form.allDay ? (
              <>
                <DateRow
                  label="시작"
                  title="시작하는 날"
                  required
                  value={form.day1}
                  onChange={setFirst}
                />
                <DateRow
                  label="끝"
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
                  title="시작하는 때"
                  required
                  value={`${form.day1}T${form.time1}`}
                  onChange={(value) => setStart(value.slice(0, 10), value.slice(11, 16))}
                />
                <DateTimeRow
                  label="끝"
                  title="끝나는 때"
                  required
                  value={`${form.day2}T${form.time2}`}
                  onChange={(value) => setEnd(value.slice(0, 10), value.slice(11, 16))}
                />
              </>
            )
          ) : (
            <>
              <Line label="시작">
                <DayValue
                  label="시작하는 날"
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
              </Line>
              <Line label="끝">
                <DayValue
                  label="끝나는 날"
                  value={form.day2}
                  min={form.day1}
                  quiet={form.day2 === form.day1 && !form.allDay}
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
              {kind === 'event' && (
                <Line label="종일">
                  <input
                    type="checkbox"
                    className="toggle"
                    role="switch"
                    aria-label="하루 종일"
                    checked={form.allDay}
                    disabled={busy}
                    onChange={(change) => set({ allDay: change.target.checked })}
                  />
                </Line>
              )}
            </>
          )}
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
          {dateRow('마감', '마감일', form.day2, (value) => set({ day2: value }), {
            min: form.day1 || undefined,
          })}
          {dateRow('시작', '시작일', form.day1, setFirst)}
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
      {event && (event.place || event.notes || guests.length > 0) && (
        <div className="item-lines more">
          {event.place && (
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
          {event.notes && (
            <Line label="메모" className="notes">
              {event.notes}
            </Line>
          )}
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
          <div className="item-ask" role="group" aria-label="반복되는 일정">
            <p>
              <b>반복되는 일정이에요.</b>{' '}
              {moved
                ? '이번 한 번만 옮겨요. 모든 날의 시각은 Google 캘린더에서 바꿀 수 있어요.'
                : '어디까지 바꿀까요?'}
            </p>
            <div>
              <button type="button" className="secondary" onClick={cancel}>
                취소
              </button>
              {!moved && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => void save({ scope: 'all' })}
                >
                  반복되는 모든 날
                </button>
              )}
              <button type="button" className="primary" onClick={() => void save({ scope: 'one' })}>
                이번만
              </button>
            </div>
          </div>
        ) : ask === 'guests' ? (
          <div className="item-ask" role="group" aria-label="손님이 있는 일정">
            <p>
              <b>손님 {guests.length}명의 캘린더에서도 바뀌어요.</b> 바뀐 것을 메일로 알릴까요?
            </p>
            <div>
              <button type="button" className="secondary" onClick={cancel}>
                취소
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => void save({ notify: true })}
              >
                메일로 알리기
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => void save({ notify: false })}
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
              <button type="button" className="secondary" disabled={busy} onClick={draft.reset}>
                되돌리기
              </button>
              <button className="primary" disabled={busy || !!problem} title={problem}>
                {busy ? '저장하는 중…' : '저장'}
              </button>
            </div>
            {problem && <p className="field-error">{problem}</p>}
          </>
        ) : (
          <div className="item-ways">
            {event && event.held !== undefined && (
              <button type="button" onClick={() => void ctx.run('google:open', { id: event.id })}>
                Google 캘린더에서 열기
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
            {task && (kind === 'due' || kind === 'start') && (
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
            {plan && (
              <button
                type="button"
                className="danger"
                onClick={async () => {
                  const told = await ctx.run<Carried | null>('plan:delete', { id: plan.id });
                  if (told === undefined) return;
                  draft.clear();
                  onDone('', day);
                  ctx.toast(
                    `계획을 지웠어요.${told?.googleError ? ` Google 캘린더의 일정은 지우지 못했어요. ${told.googleError}` : told?.googleLater ? ' 인터넷이 이어지면 Google 캘린더에서도 지울게요.' : ''}`,
                    {
                      label: '되돌리기',
                      run: () =>
                        void ctx.run('plan:add', {
                          taskId: plan.taskId,
                          startAt: plan.startAt,
                          endAt: plan.endAt,
                          google: !!plan.googleEventId,
                        }),
                    },
                  );
                }}
              >
                계획 지우기
              </button>
            )}
          </div>
        )}
      </footer>
    </form>
  );
}
