import type { CalendarEvent, Project, Snapshot, Subject, Task } from './types';
import { calendarWords, OWN_CALENDAR, OWN_COLOUR } from './own-events.ts';
import { dayRange, recordDay } from './utils.ts';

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
/** Whatever a record can be of: a task, or an event through its subject. */
export const taskIn = (data: Kept, id?: string | null) => known(data).tasks.get(id || '');
const EARLY = 10 * 60000;
/** Whether an event is on, from a little before it: its focus then goes on until it is over. */
export const isOn = (event: CalendarEvent, now: number) =>
  !event.allDay && now < event.end && now >= event.start - EARLY;
/** Whether an event can be begun to focus on: any time of the day it is on, until it is over. */
export const canBegin = (event: CalendarEvent, now: number) =>
  now < event.end && event.start < dayRange(recordDay(now)).end;
/** What an event is known by on every one of its days. */
export const keyOf = (event: Pick<CalendarEvent, 'id' | 'key'>) => event.key || `apple:${event.id}`;
export const subjectOf = (data: Kept, event: Pick<CalendarEvent, 'id' | 'key'>) =>
  known(data).events.get(keyOf(event));

/** The project of a task. For an event that is in none it is the events' own, in its colour. */
export function projectIn(data: Kept, task?: Task | null): Project | undefined {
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
    const project = projectIn(data, task);
    of.set(task.id, project?.isEvents ? task.id : task.projectId);
    if (project?.isEvents) colours.set(task.id, project.color);
  }
  return { colours: [...colours], of: (id?: string) => of.get(id || '') || '' };
}
/** Which calendar an event's focus is from, said where a task says its project. */
export const calendarName = (subject: Subject, data: Pick<Snapshot, 'google'>) =>
  subject.event.calendar ? calendarWords(subject.event.calendar, data.google) : OWN_CALENDAR;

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

/** Records with the tasks and projects they can be of, the events' among them: for statistics. */
export const withSubjects = <T extends Kept>(data: T) => ({
  ...data,
  tasks: [...data.tasks, ...(data.subjects || [])] as Task[],
  projects: data.eventProject ? [...data.projects, data.eventProject] : data.projects,
});
