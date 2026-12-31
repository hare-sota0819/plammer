import type { CalendarEvent, Project, Snapshot, Subject, Task } from './types';
import { calendarWords, OWN_CALENDAR, OWN_COLOUR } from './own-events.ts';
import { dayRange, recordDay, secondsInDay } from './utils.ts';
import { atHand, isOn, letGo } from '../electron/at-hand.mjs';

/** What is kept apart from the lists: the focus on events, and the project of what is in none. */
type Kept = Pick<Snapshot, 'tasks' | 'projects'> &
  Partial<Pick<Snapshot, 'subjects' | 'eventProject'>>;
type Known = {
  tasks: Map<string, Task>;
  projects: Map<string, Project>;
  events: Map<string, Subject>;
};
const read = new WeakMap<object, Known>();
/** Everything by its name, worked out once for every state of the records. */
function known(data: Kept): Known {
  let found = read.get(data);
  if (!found) {
    const subjects = data.subjects || [],
      { eventProject } = data;
    read.set(
      data,
      (found = {
        tasks: new Map([...subjects, ...data.tasks].map((task) => [task.id, task])),
        projects: new Map(
          [...(eventProject ? [eventProject] : []), ...data.projects].map((one) => [one.id, one]),
        ),
        events: new Map(subjects.map((subject) => [subject.event.key, subject])),
      }),
    );
  }
  return found;
}

/** The subject of an event (electron/subjects.cjs) rather than a task of the lists. */
export const isSubject = (task?: Task | null): task is Subject => !!task && 'event' in task;
/** What time is recorded under until it is said what it was for: a subject that is of no event. */
export const LOOSE_KEY = 'loose';
export const isLoose = (task?: Task | null) => isSubject(task) && task.event.key === LOOSE_KEY;
/** The grey such time is drawn in where every share has a colour of its own. */
const NO_COLOUR = '#8a8a88';
/** The records of a day that have no name yet, the earliest first. */
export const unnamedOn = (data: Snapshot, day: string) =>
  data.sessions
    .filter((one) => isLoose(taskIn(data, one.taskId)) && secondsInDay(one, day) > 0)
    .sort((a, b) => a.startedAt - b.startedAt);
/** Whatever a record can be of: a task, or an event through its subject. */
export const taskIn = (data: Kept, id?: string | null) => known(data).tasks.get(id || '');
/** Whether an event is on, from a little before it: its focus then goes on until it is over. */
export { isOn };
/** Whether an event can be begun to focus on: any time of the day it is on, until it is over. */
export const canBegin = (event: CalendarEvent, now: number) =>
  now < event.end && event.start < dayRange(recordDay(now)).end;
/** What an event is known by on every one of its days. */
export const keyOf = (event: Pick<CalendarEvent, 'id' | 'key'>) => event.key || `apple:${event.id}`;
export const subjectOf = (data: Kept, event: Pick<CalendarEvent, 'id' | 'key'>) =>
  known(data).events.get(keyOf(event));

/**
 * The project of a task. For an event that is in none it is the events' own, in its colour. Time
 * without a name is in none at all.
 */
export function projectIn(data: Kept, task?: Task | null): Project | undefined {
  if (isLoose(task)) return undefined;
  const project = known(data).projects.get(task?.projectId || '');
  return project?.isEvents && isSubject(task)
    ? { ...project, color: task.event.tint || task.event.color || OWN_COLOUR }
    : project;
}
/**
 * What a record counts for where the day's time is drawn by project, and in which colour: the
 * project it is in, or for an event that is in none the event itself. In the order of the projects.
 */
export function shares(data: Kept) {
  const colours = new Map(data.projects.map((one) => [one.id, one.color])),
    of = new Map<string, string>();
  for (const task of [...(data.subjects || []), ...data.tasks]) {
    const project = projectIn(data, task),
      loose = isLoose(task);
    of.set(task.id, loose || project?.isEvents ? task.id : task.projectId);
    if (loose || project?.isEvents) colours.set(task.id, project?.color || NO_COLOUR);
  }
  return { colours: [...colours], of: (id?: string) => of.get(id || '') || '' };
}
/** Which calendar an event's focus is from, said where a task says its project. */
export const calendarName = (subject: Subject, data: Pick<Snapshot, 'google'>) =>
  subject.event.calendar ? calendarWords(subject.event.calendar, data.google) : OWN_CALENDAR;

/**
 * Whether the focus on an event was ended before the event was (electron/at-hand.mjs): it is over
 * then, whatever the calendar says, and the timer no longer stands ready for it by itself.
 */
export function wasLetGo(data: Kept & Pick<Snapshot, 'sessions'>, event: CalendarEvent) {
  const subject = subjectOf(data, event);
  return (
    !!subject &&
    letGo(
      event,
      data.sessions.filter((one) => one.taskId === subject.id),
    )
  );
}
/** The event the timer is ready for while nothing is chosen, of those of a day. */
export const eventAtHand = (
  data: Kept & Pick<Snapshot, 'sessions'>,
  events: CalendarEvent[],
  now: number,
) => atHand(events, now, (event) => wasLetGo(data, event));
/** "6분 뒤 시작" for an event that is about to begin, '' once it has. */
export const beginsIn = (event: CalendarEvent, now: number) =>
  now < event.start ? `${Math.ceil((event.start - now) / 60000)}분 뒤 시작` : '';

/** The project an event's focus counts for, '' for none. */
export function linkOf(data: Kept, event: Pick<CalendarEvent, 'id' | 'key'>) {
  const subject = subjectOf(data, event);
  return subject && !known(data).projects.get(subject.projectId)?.isEvents ? subject.projectId : '';
}
/**
 * An event in the colour it is drawn in here: its own, then that of the project its focus counts
 * for, then its calendar's. One that can only be looked at may have been given one for here alone.
 */
export function coloured(data: Kept, event: CalendarEvent): CalendarEvent {
  const subject = subjectOf(data, event);
  if (!subject) return event;
  const color =
    (event.held !== '' && subject.event.tint) ||
    event.ownColor ||
    known(data).projects.get(linkOf(data, event))?.color ||
    event.color;
  return color === event.color ? event : { ...event, color };
}

/** An event as the commands about its focus take it (electron/subjects.cjs, cleanSubject). */
export const eventInput = (event: CalendarEvent) => {
  const own = event.id.startsWith('own:');
  return {
    id: event.id,
    key: keyOf(event),
    title: event.title,
    // Its own or its calendar's: what it is drawn in here may be its project's.
    color: event.ownColor || (own ? '' : event.calendarColor || event.color || ''),
    calendar: own ? '' : event.calendar,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
  };
};

/**
 * Records with the tasks and projects they can be of, the events' among them: for statistics. Time
 * without a name is a share of its own there, as a project would be, and not one of the events'.
 */
export const withSubjects = <T extends Kept>(data: T) => {
  const loose = data.subjects?.find(isLoose);
  return {
    ...data,
    tasks: [
      ...data.tasks,
      ...(data.subjects || []).map((one) =>
        one === loose ? { ...one, projectId: LOOSE_KEY } : one,
      ),
    ] as Task[],
    projects: [
      ...data.projects,
      ...(data.eventProject ? [data.eventProject] : []),
      ...(loose
        ? [
            {
              id: LOOSE_KEY,
              name: loose.title,
              color: NO_COLOUR,
              mark: '',
              createdAt: 0,
              position: 0,
              archived: false,
              isInbox: false,
            },
          ]
        : []),
    ] as Project[],
  };
};
