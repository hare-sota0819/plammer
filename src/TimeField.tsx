import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { OVERLAY, placeInWindow } from './overlay';
import { span } from './utils';

const pad = (value: number) => String(value).padStart(2, '0');
const clockOf = (minutes: number) => {
  const all = ((minutes % 1440) + 1440) % 1440;
  return `${pad(Math.floor(all / 60))}:${pad(all % 60)}`;
};
export const minutesOf = (time: string) => {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
};

/** A time the way people type one: 14:30, 1430, 9, 오후 2시 반, 2pm. Null when it is none. */
export function readTime(text: string): string | null {
  let rest = text.trim().toLowerCase().replace(/\s+/g, '');
  const late = /오후|저녁|밤|pm/.test(rest),
    early = /오전|아침|새벽|am/.test(rest);
  rest = rest
    .replace(/오전|오후|아침|저녁|새벽|밤|낮|am|pm/g, '')
    .replace('시반', ':30')
    .replace('시', ':')
    .replace('분', '')
    .replace(/[.;]/, ':')
    .replace(/:$/, '');
  if (/^\d{3,4}$/.test(rest)) rest = `${rest.slice(0, -2)}:${rest.slice(-2)}`;
  const found = /^(\d{1,2})(?::(\d{1,2}))?$/.exec(rest);
  if (!found) return null;
  let hour = Number(found[1]);
  const minute = Number(found[2] || 0);
  if (late && hour < 12) hour += 12;
  if (early && hour === 12) hour = 0;
  return hour > 24 || minute > 59 ? null : clockOf(hour * 60 + minute);
}

/**
 * A time of day that is typed or picked. It is written like any other word until it is pressed;
 * then it can be typed over, and the times to choose from come up under it. With `from` they go
 * on from there, each with how long that would make it.
 */
export default function TimeField({
  label,
  value,
  from,
  to,
  disabled,
  empty,
  onChange,
}: {
  label: string;
  value: string;
  from?: string;
  /** No time after this one is offered: a record cannot end later than now. */
  to?: string;
  disabled?: boolean;
  /** What stands in it with no time set, where it may be left without one. */
  empty?: string;
  onChange: (time: string) => void;
}) {
  const [text, setText] = useState<string | null>(null),
    [at, setAt] = useState(-1);
  const field = useRef<HTMLInputElement>(null),
    list = useRef<HTMLUListElement>(null);
  const open = text !== null;
  const start = from ? minutesOf(from) : 0;
  const times = from
    ? [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480]
        .map((length) => ({
          time: clockOf(start + length),
          length,
        }))
        .filter(({ length }, index) => !index || !to || start + length <= minutesOf(to))
    : Array.from({ length: 48 }, (_, index) => ({ time: clockOf(index * 30), length: 0 }));
  // Where the list stands before anything was chosen in it: at the time that is set, or after it.
  const near = Math.max(
    0,
    from
      ? times.findIndex(({ length }) => length >= (minutesOf(value) - start + 1440) % 1440)
      : times.findIndex(({ time }) => time >= (value || '09:00')),
  );
  useLayoutEffect(() => {
    const box = list.current,
      input = field.current;
    if (!box || !input) return;
    box.showPopover?.();
    const rect = input.getBoundingClientRect(),
      spot = placeInWindow(
        { width: box.offsetWidth, height: box.offsetHeight },
        { left: rect.left - 8, top: rect.top, bottom: rect.bottom },
      );
    box.style.left = `${spot.left}px`;
    box.style.top = `${spot.top}px`;
    const row = box.children[near + (empty !== undefined && value ? 1 : 0)] as
      HTMLElement | undefined;
    if (row) box.scrollTop = row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2;
  }, [open]);
  const settle = (time: string | null) => {
    setText(null);
    setAt(-1);
    if ((time || (time === '' && empty !== undefined)) && time !== value) onChange(time);
  };
  /** What was typed; cleared, it is no time at all. */
  const typed = () => (text?.trim() ? readTime(text) : '');
  const step = (by: number) => {
    const next = Math.min(times.length - 1, Math.max(0, (at < 0 ? near : at) + (at < 0 ? 0 : by)));
    setAt(next);
    setText(times[next].time);
    list.current
      ?.querySelectorAll('[role="option"]:not(.none)')
      [next]?.scrollIntoView({ block: 'nearest' });
  };
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp')
      step(event.key === 'ArrowDown' ? 1 : -1);
    else if (event.key === 'Enter') {
      if (!open) return;
      settle(typed());
      field.current?.blur();
    } else if (event.key === 'Escape') {
      if (!open) return;
      settle(null);
      field.current?.blur();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <>
      <input
        ref={field}
        className={`time-field num${value ? '' : ' none'}`}
        aria-label={label}
        placeholder={empty}
        value={text ?? value}
        disabled={disabled}
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        onFocus={(event) => {
          setText(value);
          event.target.select();
        }}
        // The first press chooses all of it; the browser would put the caret there instead.
        onMouseUp={(event) => at < 0 && text === value && event.preventDefault()}
        onChange={(event) => {
          setText(event.target.value);
          setAt(-1);
        }}
        onKeyDown={keys}
        onBlur={() => open && settle(typed())}
      />
      {open && (
        <ul
          ref={list}
          popover="manual"
          className="time-list num"
          role="listbox"
          aria-label={`${label} 고르기`}
          {...{ [OVERLAY]: '' }}
        >
          {empty !== undefined && value && (
            <li
              className="none"
              role="option"
              aria-selected={false}
              onPointerDown={(event) => {
                event.preventDefault();
                settle('');
                field.current?.blur();
              }}
            >
              시각 없이
            </li>
          )}
          {times.map(({ time, length }, index) => (
            <li
              key={length || time}
              role="option"
              aria-selected={index === at || (at < 0 && time === value)}
              // Before the field loses the focus, which would settle what was typed.
              onPointerDown={(event) => {
                event.preventDefault();
                settle(time);
                field.current?.blur();
              }}
            >
              {time}
              {length > 0 && <small>{span(length * 60)}</small>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
