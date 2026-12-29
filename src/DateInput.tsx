import { useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Float from './Float';
import { readDay } from './read-day';
import { dayKey, fromDay, getWeekStart } from './utils';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
/** 12월 27일 (일), with the year when it is not this one. */
export function dayText(day: string) {
  const date = fromDay(day);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear() === new Date().getFullYear() ? '' : `${date.getFullYear()}년 `;
  return `${year}${date.getMonth() + 1}월 ${date.getDate()}일 (${WEEK[date.getDay()]})`;
}
export const shiftDay = (day: string, days: number) => {
  const date = fromDay(day);
  date.setDate(date.getDate() + days);
  return dayKey(date);
};
/** The Monday after this week. */
export const nextMonday = (today: string) =>
  shiftDay(today, 7 - ((fromDay(today).getDay() + 6) % 7));

/** A month to press a day in. */
export function MonthGrid({
  value,
  min,
  max,
  className = '',
  onPick,
}: {
  value: string;
  min?: string;
  max?: string;
  className?: string;
  onPick: (day: string) => void;
}) {
  const today = dayKey(new Date()),
    monthOf = (day: string) => day.slice(0, 7);
  const [state, setState] = useState({ value, month: monthOf(value || today) });
  // A day typed meanwhile is shown in its month.
  if (state.value !== value) setState({ value, month: monthOf(value || state.month) });
  const [year, month] = state.month.split('-').map(Number),
    from = getWeekStart(),
    lead = (new Date(year, month - 1, 1).getDay() - from + 7) % 7,
    count = new Date(year, month, 0).getDate();
  const turn = (by: number) =>
    setState({ value, month: monthOf(dayKey(new Date(year, month - 1 + by, 1))) });
  return (
    <div className={`mini ${className}`}>
      <div className="mini-head">
        <b className="num">
          {year}년 {month}월
        </b>
        <button type="button" aria-label="이전 달" onClick={() => turn(-1)}>
          <ChevronLeft size={16} />
        </button>
        <button type="button" aria-label="다음 달" onClick={() => turn(1)}>
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="mini-week" aria-hidden="true">
        {WEEK.map((_, index) => (
          <span key={index}>{WEEK[(index + from) % 7]}</span>
        ))}
      </div>
      <div className="mini-grid num">
        {Array.from({ length: lead }, (_, index) => (
          <i key={`lead${index}`} />
        ))}
        {Array.from({ length: count }, (_, index) => {
          const day = dayKey(new Date(year, month - 1, index + 1));
          return (
            <button
              type="button"
              key={day}
              tabIndex={-1}
              className={`${day === value ? 'on' : ''}${day === today ? ' today' : ''}`}
              aria-label={dayText(day)}
              aria-pressed={day === value}
              disabled={(!!min && day < min) || (!!max && day > max)}
              onClick={() => onPick(day)}
            >
              {index + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * A day that is typed or picked. It reads like a word; pressed, it can be typed over (12/29, 내일,
 * 다음 주 금) and a month comes up under it with the days asked for most.
 */
export default function DateInput({
  label,
  value,
  onChange,
  min,
  max,
  required,
  disabled,
  empty = '',
  words = dayText,
  className = '',
}: {
  label?: string;
  value: string;
  onChange: (day: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  /** What stands in it while there is no day. */
  empty?: string;
  /** How the day is written while it is not being typed in. */
  words?: (day: string) => string;
  className?: string;
}) {
  const [text, setText] = useState<string | null>(null),
    [shown, setShown] = useState(value);
  const field = useRef<HTMLInputElement>(null),
    open = text !== null,
    today = dayKey(new Date());
  const fits = (day: string) => (!min || day >= min) && (!max || day <= max);
  const settle = (day: string) => {
    setText(null);
    if (day !== value && (day ? fits(day) : !required)) onChange(day);
  };
  const pick = (day: string) => {
    settle(day);
    field.current?.blur();
  };
  /** What stands in the field, as a day: what was typed, or '' for nothing. */
  const meant = () => {
    if (text === null) return value;
    if (!text.trim()) return required ? value : '';
    // Left as it was written, or not a day at all: what was there stays.
    return text === words(value) ? value : readDay(text, today) || value;
  };
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || !open) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const next = shiftDay(shown || value || today, event.key === 'ArrowDown' ? 1 : -1);
      if (fits(next)) {
        setShown(next);
        setText(words(next) || next);
        latest.current = next;
      }
    } else if (event.key === 'Enter') pick(chosen());
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  // A day gone to by the arrow keys is written in words, which is not how it is read back.
  const latest = useRef('');
  const chosen = () =>
    latest.current && text === words(latest.current) ? latest.current : meant();
  const quick = [
    ['오늘', today],
    ['내일', shiftDay(today, 1)],
    ['다음 주', nextMonday(today)],
  ].filter(([, day]) => fits(day));
  return (
    <>
      <input
        ref={field}
        type="text"
        className={`date-input num${value ? '' : ' none'} ${className}`}
        aria-label={label}
        data-day={value}
        value={text ?? (value ? words(value) : '')}
        placeholder={empty}
        required={required}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        onFocus={(event) => {
          latest.current = '';
          setShown(value);
          setText(value ? words(value) : '');
          event.target.select();
        }}
        // Pressed again after a day was chosen, it opens again.
        onClick={() => !open && setText(value ? words(value) : '')}
        onMouseUp={(event) => text === (value ? words(value) : '') && event.preventDefault()}
        onChange={(event) => {
          const typed = event.target.value,
            day = readDay(typed, today);
          setText(typed);
          setShown(day || value);
          // Written out in full there is nothing more to wait for.
          if (/^\d{4}-\d{2}-\d{2}$/.test(typed) && day && day !== value && fits(day)) onChange(day);
          else if (!typed && !required && value) onChange('');
        }}
        onKeyDown={keys}
        onBlur={() => open && settle(chosen())}
      />
      {open && (
        <Float
          anchor={field}
          label={label ? `${label} 고르기` : '날짜 고르기'}
          className="date-float"
          keepFocus
          onClose={(escaped) => {
            if (escaped) setText(null);
            else settle(chosen());
            field.current?.blur();
          }}
        >
          <div className="float-quick">
            {quick.map(([word, day]) => (
              <button
                type="button"
                key={word}
                tabIndex={-1}
                aria-pressed={day === value}
                onClick={() => pick(day)}
              >
                {word}
              </button>
            ))}
            {!required && value && (
              <button type="button" tabIndex={-1} className="quiet" onClick={() => pick('')}>
                지우기
              </button>
            )}
          </div>
          <MonthGrid value={shown} min={min} max={max} onPick={pick} />
        </Float>
      )}
    </>
  );
}
