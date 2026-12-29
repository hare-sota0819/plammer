import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { DayItem } from './day-items';
import { dayRange, span, timeOf } from './utils';

const MINUTE = 60000,
  STEP = 15 * MINUTE,
  HOUR = 60 * MINUTE;

/**
 * One day lying down: what is on it already, and the thing that is open, which is taken along the
 * day by its middle and made longer or shorter by its ends.
 */
export default function DayStrip({
  day,
  start,
  end,
  color,
  others,
  colourOf,
  least = STEP,
  onChange,
}: {
  day: string;
  start: number;
  end: number;
  color: string;
  /** What else is on that day. */
  others: DayItem[];
  colourOf: (item: DayItem) => string;
  /** The shortest it may be. */
  least?: number;
  onChange: (start: number, end: number) => void;
}) {
  const track = useRef<HTMLDivElement>(null),
    [held, setHeld] = useState<'' | 'move' | 'from' | 'to'>('');
  const range = dayRange(day),
    timed = others.filter((item) => item.at !== undefined);
  // From seven in the morning to midnight, and wider where something is outside of that.
  const all = [...timed.map((item) => [item.at!, item.to!]), [start, end]],
    first = Math.min(range.start + 7 * HOUR, ...all.map(([at]) => Math.max(range.start, at))),
    from = range.start + Math.floor((first - range.start) / HOUR) * HOUR,
    to = range.end;
  // It does not get wider or narrower under the finger.
  const scale = useRef({ from, to });
  if (!held) scale.current = { from, to };
  const { from: left, to: right } = scale.current;
  const x = (time: number) =>
    `${(100 * (Math.min(right, Math.max(left, time)) - left)) / (right - left)}%`;
  const piece = (a: number, b: number) =>
    ({ left: x(a), width: `calc(${x(b)} - ${x(a)})` }) as CSSProperties;
  const grab = (kind: 'move' | 'from' | 'to') => (event: PointerEvent<HTMLElement>) => {
    if (event.button) return;
    event.preventDefault();
    event.stopPropagation();
    const width = track.current!.getBoundingClientRect().width,
      began = event.clientX,
      element = event.currentTarget;
    element.setPointerCapture(event.pointerId);
    setHeld(kind);
    let last = 0;
    const move = (next: globalThis.PointerEvent) => {
      const by = Math.round((((next.clientX - began) / width) * (right - left)) / STEP) * STEP;
      if (by === last) return;
      last = by;
      const length = end - start;
      if (kind === 'move') {
        const at = Math.min(right - length, Math.max(left, start + by));
        onChange(at, at + length);
      } else if (kind === 'from') onChange(Math.min(end - least, Math.max(left, start + by)), end);
      else onChange(start, Math.max(start + least, Math.min(right, end + by)));
    };
    const drop = () => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', drop);
      element.removeEventListener('pointercancel', drop);
      setHeld('');
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', drop);
    element.addEventListener('pointercancel', drop);
  };
  const clash = timed
    .map((item) => ({ item, shared: Math.min(end, item.to!) - Math.max(start, item.at!) }))
    .filter(({ shared }) => shared >= MINUTE)
    .sort((a, b) => b.shared - a.shared)[0];
  const hours = [6, 12, 18]
    .map((hour) => ({ hour, time: new Date(range.start).setHours(hour, 0, 0, 0) }))
    .filter(({ time }) => time >= left && time < right);
  return (
    <div className={`day-strip${held ? ' held' : ''}`} aria-hidden="true">
      <div className="strip-track" ref={track}>
        {hours.map(({ hour, time }) => (
          <i key={hour} className="strip-hour" style={{ left: x(time) }} />
        ))}
        {timed.map((item) => (
          <i
            key={item.id}
            className={`strip-other pc ${item.kind}`}
            style={
              { ...piece(item.at!, item.to!), '--pc': colourOf(item) || '#8a8a88' } as CSSProperties
            }
            title={`${item.label}\n${timeOf(item.at!)} – ${timeOf(item.to!)}`}
          />
        ))}
        <span
          className={`strip-mine pc${color ? '' : ' plain'}`}
          style={{ ...piece(start, end), '--pc': color || '#8a8a88' } as CSSProperties}
          onPointerDown={grab('move')}
        >
          <i onPointerDown={grab('from')} />
          <i onPointerDown={grab('to')} />
        </span>
      </div>
      <p className="strip-hours num">
        {hours.map(({ hour, time }) => (
          <span key={hour} style={{ left: x(time) }}>
            {hour}시
          </span>
        ))}
      </p>
      {clash && (
        <p className="strip-clash">
          <b>{clash.item.label}</b> {clash.item.kind === 'event' ? '일정' : '계획'}과{' '}
          {span(clash.shared / 1000)} 겹쳐요
        </p>
      )}
    </div>
  );
}
