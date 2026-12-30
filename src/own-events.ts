import type { CalendarEvent, OwnEvent, Snapshot } from './types';
import { between, daysOf, shift } from '../electron/repeat.mjs';
import { dayKey, fromDay } from './utils.ts';

/** What the app's own events are filed under, and their colour while they have none of their own. */
export const OWN_CALENDAR = 'Plammer',
  OWN_COLOUR = '#5b7bb4';
/** Colours an event can be given, in the order they are offered. */
export const EVENT_COLOURS = [
  OWN_COLOUR,
  '#7a68c4',
  '#c2587f',
  '#cf5b45',
  '#d08a1f',
  '#3f8f5f',
  '#2b8c98',
  '#6f7680',
];

/**
 * A connected calendar as it is called here. An account's own one is named after its address in
 * Google, which says nothing about being a calendar.
 */
export const calendarWords = (name: string, google: Pick<Snapshot['google'], 'accounts'>) =>
  !/^\S+@\S+$/.test(name)
    ? name
    : google.accounts.length > 1
      ? `Google · ${name.split('@')[0]}`
      : 'Google 캘린더';

const minuteOf = (time: number) => {
  const date = new Date(time);
  return date.getHours() * 60 + date.getMinutes();
};
const moment = (day: string, minutes = 0) => {
  const date = fromDay(day);
  date.setMinutes(minutes);
  return date.getTime();
};
/** One day of an event as the calendar draws it. A repeating one is named with its day. */
export function ownOn(event: OwnEvent, day = event.startDay): CalendarEvent {
  const by = between(event.startDay, day),
    start = event.allDay ? moment(day) : by ? moment(day, minuteOf(event.startAt)) : event.startAt;
  return {
    id: `own:${event.id}${event.repeat ? `@${day}` : ''}`,
    key: `own:${event.id}`,
    title: event.title,
    start,
    end: event.allDay ? moment(shift(event.endDay, by + 1)) : start + (event.endAt - event.startAt),
    allDay: event.allDay,
    calendar: OWN_CALENDAR,
    calendarId: '',
    color: event.color || OWN_COLOUR,
    ownColor: event.color,
    alert: event.alert,
    place: event.place,
    notes: event.notes,
    repeats: !!event.repeat,
    repeat: event.repeat,
    held: '',
  };
}
/** Every one of the app's own events that touches a stretch of time, repeating ones day by day. */
export function ownBetween(events: OwnEvent[], from: number, to: number): CalendarEvent[] {
  const found: CalendarEvent[] = [];
  for (const event of events) {
    if (event.startAt >= to || (!event.repeat && event.endAt <= from)) continue;
    const length = Math.ceil((event.endAt - event.startAt) / 86400000);
    for (const day of daysOf(
      event.repeat,
      event.startDay,
      shift(dayKey(new Date(from)), -length),
      dayKey(new Date(to)),
    )) {
      if (event.skips.includes(day)) continue;
      const one = ownOn(event, day);
      if (one.start < to && one.end > from) found.push(one);
    }
  }
  return found;
}
/** One of the app's own events by its name in the calendar, on the day that name says. */
export function ownById(events: OwnEvent[], id: string): CalendarEvent | undefined {
  const [, name, day] = /^own:([^@]+)(?:@(.+))?$/.exec(id) || [],
    event = name && events.find((one) => one.id === name);
  if (!event) return undefined;
  if (day && event.repeat && event.skips.includes(day)) return undefined;
  return ownOn(event, event.repeat ? day || event.startDay : event.startDay);
}
