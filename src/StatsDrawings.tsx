import type { CSSProperties } from 'react';
import { usePhone } from './phone';
import { studyDayStart, type DayTotal } from './statistics';
import { fromDay, hm, span, timeOf } from './utils';

const HOUR = 3600000;

/** The period adding up, and the one before it in grey. */
export function Rise({ now, before }: { now: number[]; before: number[] }) {
  const W = 300,
    H = 104,
    most = Math.max(1, now[now.length - 1], before[before.length - 1] || 0);
  const x = (index: number) => 8 + (index * (W - 18)) / Math.max(1, now.length - 1),
    y = (seconds: number) => H - 8 - (seconds / most) * (H - 18);
  const line = (sums: number[]) =>
    sums
      .map(
        (seconds, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(seconds).toFixed(1)}`,
      )
      .join('');
  const end = now.length - 1,
    compared = before.length > 0 && before[end] >= 60;
  return (
    <svg className="stats-rise" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {compared && <path className="then" d={line(before)} />}
      {compared && <circle className="then" cx={x(end)} cy={y(before[end])} r="4" />}
      <path d={line(now)} />
      <circle cx={x(end)} cy={y(now[end])} r="6" />
    </svg>
  );
}

export type Stretch = {
  start: number;
  end: number;
  project: string;
  color: string;
  title: string;
};

const NOTHING: Stretch = { start: 0, end: 0, project: '', color: '', title: '' };

/**
 * Every day of the period as the line the day view draws, side by side: when the work was done,
 * how long it was and what it was for. A day without a record is a line and nothing more.
 */
export function DayLines({
  days,
  parts,
  startHour,
  today,
  met,
  lit,
  onPoint,
  onOpen,
}: {
  days: DayTotal[];
  parts: Stretch[];
  startHour: number;
  today: string;
  /** The days that met the daily goal. */
  met: Set<string>;
  /** The project pointed at elsewhere. */
  lit?: string;
  onPoint: (day?: string) => void;
  onOpen: (day: string) => void;
}) {
  const many = days.length > 7,
    // On a phone the days' names and hours are to stand over the timer without being scrolled to.
    H = usePhone() ? 260 : 300;
  // Each stretch on each day it touches, in hours from that day's beginning.
  const drawn = days.map(({ day }) => {
    const begins = studyDayStart(day, startHour),
      ends = begins + 24 * HOUR;
    return parts
      .filter((part) => part.end > begins && part.start < ends)
      .map((part) => ({
        ...part,
        from: (Math.max(part.start, begins) - begins) / HOUR,
        to: (Math.min(part.end, ends) - begins) / HOUR,
      }));
  });
  // Only the hours that were used, and never fewer than twelve of them.
  const all = drawn.flat();
  if (!all.length) all.push({ ...NOTHING, from: 9.5, to: 20.5 });
  let top = Math.floor((Math.min(...all.map((part) => part.from)) - 0.5) / 3) * 3,
    foot = Math.ceil((Math.max(...all.map((part) => part.to)) + 0.5) / 3) * 3;
  top = Math.max(0, top);
  foot = Math.min(24, foot);
  while (foot - top < 12) {
    if (foot < 24) foot += 3;
    if (foot - top < 12 && top > 0) top -= 3;
  }
  const y = (hour: number) => ((hour - top) / (foot - top)) * H,
    step = foot - top > 15 ? 6 : 3,
    hours = Array.from({ length: Math.floor((foot - top) / step) + 1 }, (_, i) => top + i * step),
    most = Math.max(1, ...days.map((day) => day.seconds));
  const label = (day: string, index: number) => {
    if (day === today) return '오늘';
    const date = fromDay(day);
    if (!many) return `${'일월화수목금토'[date.getDay()]} ${date.getDate()}`;
    const left = days.length - 1 - index;
    if (days.length <= 45)
      return left % 7 || left < 3 ? '' : `${date.getMonth() + 1}.${date.getDate()}`;
    return date.getDate() === 1 ? `${date.getMonth() + 1}월` : '';
  };
  return (
    <div
      className={`stats-days${many ? ' many' : ''}${days.length > 45 ? ' most' : ''}`}
      style={{ '--h': `${H}px` } as CSSProperties}
    >
      <div className="stats-hours" aria-hidden="true">
        {hours.map((hour) => (
          <time key={hour} className="num" style={{ top: y(hour) }}>
            {(hour + startHour) % 24}시
          </time>
        ))}
      </div>
      <div className="stats-lines" onPointerLeave={() => onPoint(undefined)}>
        {days.map((day, index) => (
          <button
            key={day.day}
            className={`${day.day === today ? 'today' : ''}${day.seconds ? '' : ' off'}${met.has(day.day) ? ' met' : ''}`}
            aria-label={`${fromDay(day.day).getMonth() + 1}월 ${fromDay(day.day).getDate()}일, ${day.seconds ? span(day.seconds) : '기록 없음'} · 하루 보기`}
            onPointerEnter={() => onPoint(day.day)}
            onFocus={() => onPoint(day.day)}
            onBlur={() => onPoint(undefined)}
            onClick={() => onOpen(day.day)}
          >
            <span className="line">
              {drawn[index].map((part) => (
                <i
                  key={part.start}
                  className={`pc${lit && lit !== part.project ? ' dim' : ''}`}
                  title={`${part.title}\n${timeOf(part.start)}–${timeOf(part.end)}`}
                  style={
                    {
                      '--pc': part.color,
                      top: y(part.from),
                      height: Math.max(many ? 4 : 6, y(part.to) - y(part.from)),
                    } as CSSProperties
                  }
                />
              ))}
            </span>
            {many && (
              <span className="sum">
                <u style={{ height: `${(day.seconds / most) * 100}%` }} />
              </span>
            )}
            <span className="name num">{label(day.day, index)}</span>
            {!many && (
              <b className="num">
                {day.seconds >= 60
                  ? hm(day.seconds)
                  : day.seconds
                    ? '1분 미만'
                    : days.some((other) => other.seconds)
                      ? '–'
                      : ''}
              </b>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
