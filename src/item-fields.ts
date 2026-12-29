import type { Preferences } from './types';
import type { DayItem } from './day-items';
import { dayKey } from './utils';

const pad = (value: number) => String(value).padStart(2, '0');
const clockOf = (time: number) => {
  const date = new Date(time);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
/** What an event without a name is shown as. */
export const NAMELESS = '(제목 없음)';

/** What can be changed about a thing, whatever kind it is. Days are calendar dates. */
export type Fields = {
  title: string;
  allDay: boolean;
  day1: string;
  time1: string;
  day2: string;
  time2: string;
};
export function fieldsOf(item: DayItem, settings: Preferences): Fields {
  if (item.kind === 'goal')
    return {
      title: item.label,
      allDay: true,
      day1: settings.goalDate || '',
      time1: '',
      day2: settings.goalEndDate || '',
      time2: '',
    };
  if (item.kind === 'due' || item.kind === 'start')
    return {
      title: item.label,
      allDay: true,
      day1: item.task!.startDate,
      time1: '',
      day2: item.task!.dueDate,
      time2: '',
    };
  return {
    title: item.label === NAMELESS ? '' : item.label,
    allDay: !!item.days,
    ...timesOf(item.event?.start ?? item.at!, item.event?.end ?? item.to!, !!item.days),
  };
}
export const timesOf = (start: number, end: number, allDay: boolean) => ({
  day1: dayKey(new Date(start)),
  time1: allDay ? '09:00' : clockOf(start),
  // An all-day event ends with the last day it covers.
  day2: dayKey(new Date(allDay ? end - 1 : end)),
  time2: allDay ? '10:00' : clockOf(end),
});
