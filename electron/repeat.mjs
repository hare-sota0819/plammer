// How things come round again: "every other Tuesday until June 20". One small rule for events,
// tasks and time plans, read by the main process and by the interface alike, which is why this
// file is a module and not .cjs. Days are 'YYYY-MM-DD' throughout and counted without a clock, so
// no time zone or summer time can move them.
//
//   { every: 'day' | 'week' | 'month' | 'year', interval, days, nth, until }
//
// `days` (0 Sunday to 6 Saturday) are the weekdays of a weekly rule; `nth` makes a monthly one go
// by the weekday the first day has in its month ("셋째 화요일") rather than by its date; `until` is
// the last day it may fall on, '' for no end. A month without the date is left out, as calendars do.

const DAY = 86400000;
const EVERY = ['day', 'week', 'month', 'year'];
const NAMES = '일월화수목금토';
const NTH = ['', '첫째', '둘째', '셋째', '넷째'];
const pad = (value) => String(value).padStart(2, '0');
const isDay = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const at = (key) => Date.parse(key);
const key = (time) => new Date(time).toISOString().slice(0, 10);
const make = (year, month, date) => {
  const time = Date.UTC(year, month, date);
  return new Date(time).getUTCMonth() === ((month % 12) + 12) % 12 ? key(time) : '';
};
export const shift = (day, by) => key(at(day) + by * DAY);
export const between = (from, to) => Math.round((at(to) - at(from)) / DAY);
export const weekday = (day) => new Date(at(day)).getUTCDay();
/** Which one of its weekday a day is in its month: 1 to 4, or -1 for a fifth, which is "the last". */
const place = (day) => {
  const nth = Math.ceil(Number(day.slice(8)) / 7);
  return nth > 4 ? -1 : nth;
};
function nthOf(year, month, nth, name) {
  if (nth < 0) {
    const last = Date.UTC(year, month + 1, 0),
      back = (new Date(last).getUTCDay() - name + 7) % 7;
    return key(last - back * DAY);
  }
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return key(Date.UTC(year, month, 1 + ((name - first + 7) % 7) + (nth - 1) * 7));
}

/** A rule as it is kept, checked; null for one that does not repeat. Throws for nonsense. */
export function cleanRepeat(value, start = '') {
  if (value === null || value === undefined || value === '' || value === 'none') return null;
  const fail = () => {
    throw new Error('반복 설정을 확인해 주세요.');
  };
  if (typeof value !== 'object' || Array.isArray(value) || !EVERY.includes(value.every)) fail();
  const interval = value.interval ?? 1,
    until = value.until || '';
  if (!Number.isInteger(interval) || interval < 1 || interval > 99) fail();
  if (until && !isDay(until)) fail();
  if (until && start && until < start) throw new Error('반복이 끝나는 날이 시작보다 빨라요.');
  const rule = { every: value.every, interval, until };
  if (rule.every === 'week') {
    const days = [...new Set(value.days || [])].sort();
    if (days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) fail();
    rule.days = days.length ? days : start ? [weekday(start)] : fail();
  }
  if (rule.every === 'month' && value.nth) rule.nth = true;
  return rule;
}
export function sameRepeat(a, b) {
  const text = (rule) =>
    rule
      ? [rule.every, rule.interval, (rule.days || []).join(), !!rule.nth, rule.until].join('|')
      : '';
  return text(a) === text(b);
}

/**
 * The days a rule that begins on `start` falls on, from `from` to `to` (both included). The first
 * day always counts, whatever the rule says of it, as in every calendar.
 */
export function daysOf(rule, start, from, to, most = 2000) {
  const found = [];
  if (!rule) return start >= from && start <= to ? [start] : found;
  const end = rule.until && rule.until < to ? rule.until : to;
  if (end < start) return start >= from && start <= to ? [start] : found;
  const take = (day) => {
    if (day && day > start && day >= from && day <= end) found.push(day);
  };
  if (start >= from && start <= to) found.push(start);
  const { interval } = rule;
  if (rule.every === 'day') {
    const first = Math.max(1, Math.ceil(between(start, from) / interval));
    for (let day = shift(start, first * interval); day <= end; day = shift(day, interval)) {
      take(day);
      if (found.length >= most) break;
    }
  } else if (rule.every === 'week') {
    const sunday = shift(start, -weekday(start)),
      first = Math.max(0, Math.floor(between(sunday, from) / 7 / interval));
    for (let week = first * interval; ; week += interval) {
      const base = shift(sunday, week * 7);
      if (base > end || found.length >= most) break;
      for (const name of rule.days) take(shift(base, name));
    }
  } else {
    const [year, month, date] = start.split('-').map(Number),
      step = rule.every === 'year' ? 12 * interval : interval,
      [toYear, toMonth] = end.split('-').map(Number),
      [fromYear, fromMonth] = from.split('-').map(Number),
      ahead = (fromYear - year) * 12 + fromMonth - month,
      first = Math.max(1, Math.floor(ahead / step)),
      last = (toYear - year) * 12 + toMonth - month;
    for (let turn = first; turn * step <= last; turn++) {
      const months = month - 1 + turn * step,
        y = year + Math.floor(months / 12),
        m = months % 12;
      take(rule.nth ? nthOf(y, m, place(start), weekday(start)) : make(y, m, date));
      if (found.length >= most) break;
    }
  }
  return found;
}
/** The next day it falls on after `after`; '' when it is over. */
export function nextOf(rule, start, after) {
  if (!rule) return '';
  if (after < start) return start;
  // Looked for a stretch at a time: a daily rule is found at once, February 29 takes some years.
  let from = shift(after, 1);
  for (const reach of [40, 400, 4000, 15000]) {
    const to = shift(after, reach * Math.max(1, rule.every === 'year' ? 1 : rule.interval)),
      [day] = daysOf(rule, start, from, to, 1);
    if (day) return day;
    if (rule.until && rule.until < to) return '';
    from = shift(to, 1);
  }
  return '';
}
/** The rule for the same thing begun `by` days later: its weekdays and its last day go along. */
export function shiftRepeat(rule, by) {
  if (!rule || !by) return rule;
  return {
    ...rule,
    until: rule.until && shift(rule.until, by),
    ...(rule.days ? { days: rule.days.map((day) => (((day + by) % 7) + 7) % 7).sort() } : {}),
  };
}

/** "매일", "평일", "2주마다 화, 목", "매월 셋째 화요일": how a rule is said. */
export function repeatText(rule, start, { until = true } = {}) {
  if (!rule) return '반복 안 함';
  const { interval } = rule,
    many = (unit) => (interval === 1 ? '' : `${interval}${unit}마다`);
  let text;
  if (rule.every === 'day') text = many('일') || '매일';
  else if (rule.every === 'week') {
    const days = rule.days.join('');
    if (days === '0123456') text = many('주') ? `${many('주')} 매일` : '매일';
    else if (days === '12345') text = `${many('주')} 평일`.trim();
    else if (days === '06') text = `${many('주')} 주말`.trim();
    else {
      // The week is read from Monday, the way it is said aloud.
      const names = [...rule.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      text = `${many('주') || '매주'} ${names.length === 1 ? `${NAMES[names[0]]}요일` : names.map((day) => NAMES[day]).join(', ')}`;
    }
  } else if (rule.every === 'month')
    text = `${many('개월') || '매월'} ${rule.nth ? `${place(start) < 0 ? '마지막' : NTH[place(start)]} ${NAMES[weekday(start)]}요일` : `${Number(start.slice(8))}일`}`;
  else text = `${many('년') || '매년'} ${Number(start.slice(5, 7))}월 ${Number(start.slice(8))}일`;
  if (until && rule.until)
    text += ` · ${between(start, rule.until) > 365 ? `${rule.until.slice(0, 4)}년 ` : ''}${Number(rule.until.slice(5, 7))}월 ${Number(rule.until.slice(8))}일까지`;
  return text;
}

// ---- Google Calendar's way of writing the same thing (RFC 5545) ----------------------------

const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
/**
 * @param until the end of the last day, as the calendar wants it: a date for whole days, a moment
 *   in UTC for anything with hours. `endOf` turns a day into milliseconds where it is needed.
 */
export function toRRule(rule, start, { allDay, endOf }) {
  const parts = [
    `FREQ=${{ day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[rule.every]}`,
  ];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.every === 'week') {
    if (rule.interval > 1) parts.push('WKST=SU');
    parts.push(`BYDAY=${rule.days.map((day) => CODES[day]).join(',')}`);
  }
  if (rule.every === 'month' && rule.nth)
    parts.push(`BYDAY=${place(start)}${CODES[weekday(start)]}`);
  if (rule.until)
    parts.push(
      `UNTIL=${
        allDay
          ? rule.until.replaceAll('-', '')
          : new Date(endOf(rule.until)).toISOString().replace(/[-:]|\.\d+/g, '')
      }`,
    );
  return `RRULE:${parts.join(';')}`;
}
/**
 * Google's rule as one of these, or null when it says something these cannot (a count, two rules,
 * the last working day…): such an event is left the way it repeats.
 */
export function fromRRule(lines, start, { dayOf }) {
  const rules = (lines || []).filter((line) => line.startsWith('RRULE'));
  if (rules.length !== 1 || lines.some((line) => line.startsWith('RDATE'))) return null;
  const parts = Object.fromEntries(
    rules[0]
      .replace(/^RRULE:/, '')
      .split(';')
      .map((part) => part.split('=')),
  );
  const every = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[parts.FREQ];
  const known = ['FREQ', 'INTERVAL', 'WKST', 'BYDAY', 'UNTIL', 'BYMONTHDAY', 'BYMONTH'];
  if (!every || Object.keys(parts).some((name) => !known.includes(name))) return null;
  const rule = { every, interval: Number(parts.INTERVAL || 1), until: '' };
  if (parts.UNTIL) {
    const [, y, m, d, time] = /^(\d{4})(\d{2})(\d{2})(T\d{6}Z?)?$/.exec(parts.UNTIL) || [];
    if (!y) return null;
    rule.until = time
      ? dayOf(
          Date.parse(`${y}-${m}-${d}T${time.slice(1, 3)}:${time.slice(3, 5)}:${time.slice(5, 7)}Z`),
        )
      : `${y}-${m}-${d}`;
  }
  const names = parts.BYDAY ? parts.BYDAY.split(',') : [];
  if (every === 'week') {
    rule.days = names.length ? names.map((name) => CODES.indexOf(name)) : [weekday(start)];
    if (rule.days.includes(-1)) return null;
    rule.days.sort();
  } else if (every === 'month' && names.length) {
    if (names.length > 1 || names[0] !== `${place(start)}${CODES[weekday(start)]}`) return null;
    rule.nth = true;
  } else if (names.length) return null;
  if (parts.BYMONTHDAY && Number(parts.BYMONTHDAY) !== Number(start.slice(8))) return null;
  if (parts.BYMONTH && Number(parts.BYMONTH) !== Number(start.slice(5, 7))) return null;
  try {
    return cleanRepeat(rule, start);
  } catch {
    return null;
  }
}
