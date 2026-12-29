import type { Repeat, Snapshot } from './types';
import type { DayItem } from './day-items';
import { dayKey } from './utils';

const pad = (value: number) => String(value).padStart(2, '0');
const clockOf = (time: number) => {
  const date = new Date(time);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
/** What an event without a name is shown as. */
export const NAMELESS = '(제목 없음)';
/** A rule that has still to be asked for: a series of Google's is read one day at a time. */
export const ASKED = '?';

/** What can be changed about a thing, whatever kind it is. Days are calendar dates. */
export type Fields = {
  title: string;
  allDay: boolean;
  day1: string;
  time1: string;
  day2: string;
  time2: string;
  /** How it repeats, as text: '' for not at all. */
  repeat: string;
  /** The Google calendar it is in; '' for the app's own. */
  calendar: string;
  place: string;
  notes: string;
  /** Minutes ahead, '' for the usual time. */
  alert: string;
  color: string;
};
const PLAIN = { repeat: '', calendar: '', place: '', notes: '', alert: '', color: '' };
export const ruleText = (repeat?: Repeat | null) => (repeat ? JSON.stringify(repeat) : '');
export const ruleOf = (text: string): Repeat | null =>
  text && text !== ASKED ? (JSON.parse(text) as Repeat) : null;

export function fieldsOf(item: DayItem, data: Pick<Snapshot, 'series' | 'events'>): Fields {
  if (item.kind === 'goal')
    return {
      ...PLAIN,
      title: item.label,
      allDay: true,
      day1: item.goal!.date,
      time1: '',
      day2: item.goal!.endDate,
      time2: '',
    };
  if (item.kind === 'due' || item.kind === 'start')
    return {
      ...PLAIN,
      title: item.label,
      allDay: true,
      day1: item.task!.startDate,
      time1: '',
      day2: item.task!.dueDate,
      time2: item.task!.dueTime,
      repeat: ruleText(item.task!.repeat),
    };
  const { event, plan } = item;
  return {
    ...PLAIN,
    title: item.label === NAMELESS ? '' : item.label,
    allDay: !!item.days,
    ...timesOf(event?.start ?? item.at!, event?.end ?? item.to!, !!item.days),
    ...(plan ? { repeat: ruleText(seriesOf(plan.seriesId, data)) } : {}),
    ...(event
      ? {
          repeat: !event.repeats ? '' : event.repeat ? ruleText(event.repeat) : ASKED,
          calendar: event.calendarId || '',
          place: event.place || '',
          notes: event.notes || '',
          alert: event.alert === null || event.alert === undefined ? '' : String(event.alert),
          color: data.events.find((one) => event.id.startsWith(`own:${one.id}`))?.color || '',
        }
      : {}),
  };
}
/** How a repeating plan comes round, while it still does. */
export function seriesOf(id: string, data: Pick<Snapshot, 'series'>): Repeat | null {
  return (id && data.series.find((one) => one.id === id)?.repeat) || null;
}
export const timesOf = (start: number, end: number, allDay: boolean) => ({
  day1: dayKey(new Date(start)),
  time1: allDay ? '09:00' : clockOf(start),
  // An all-day event ends with the last day it covers.
  day2: dayKey(new Date(allDay ? end - 1 : end)),
  time2: allDay ? '10:00' : clockOf(end),
});
