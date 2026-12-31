import type { Repeat } from '../electron/repeat.mjs';
import type { Fields } from './item-fields';
export type { Repeat };

export type Project = {
  id: string;
  name: string;
  /** '' when no colour was chosen, otherwise #rrggbb. */
  color: string;
  /** Its picture on the day: "pic:" and a name, "pic:" for none; anything else follows its name. */
  mark: string;
  createdAt: number;
  archived: boolean;
  isInbox: boolean;
  /** Where it sits in the project list. */
  position: number;
  /** Where the focus on events is that is in no project; in no list of projects. */
  isEvents?: boolean;
};
export type Task = {
  id: string;
  projectId: string;
  title: string;
  notes: string;
  tags: string[];
  dueDate: string;
  /** The time of day it is due by, '' for any time that day. */
  dueTime: string;
  /** How it comes round again: done, it is due the next time. */
  repeat: Repeat | null;
  /** The first day it is meant to be worked on; '' when only a deadline was set. */
  startDate: string;
  completed: boolean;
  completedAt: number | null;
  archived: boolean;
  reminderId: string | null;
  reminderListId: string | null;
  dirty: boolean;
  progressDone: number;
  progressTotal: number;
  /** What the amount counts (문제, 쪽, 강…); '' for a bare number. */
  progressUnit: string;
  /** Loaded from a saved make-up that had dates there; its own are still to be set. */
  needsDate: boolean;
  reviewCount: number;
  stuck: boolean;
  queueDay: string;
  queuedAt: number;
  /** 2 must, 1 normal, 0 optional. */
  priority: number;
  postponed: number;
  steps: Step[];
  /** The step the next session counts toward; '' when none was chosen. */
  activeStep: string;
  /** Where it sits inside its project. */
  position: number;
};
/** What an event's focus is kept under: a task that is in no list (electron/subjects.cjs). */
export type Subject = Task & {
  event: {
    /** Which event, on whatever day: CalendarEvent's `key`. */
    key: string;
    color: string;
    /** A colour it has here alone; '' for none. */
    tint: string;
    /** The calendar it is in, '' for the app's own. */
    calendar: string;
  };
};
export type Step = { id: string; title: string; done: boolean };
/** A project's saved make-up, as it is listed: the tasks themselves stay in the main process. */
export type TemplateSummary = {
  id: string;
  name: string;
  savedAt: number;
  taskCount: number;
  stepCount: number;
};
export type Plan = {
  id: string;
  taskId: string;
  startAt: number;
  endAt: number;
  /** The repeating plan it is one time of; '' for a plan by itself. */
  seriesId: string;
  /** The Google Calendar event the plan was copied to, if any. */
  googleEventId?: string;
  googleCalendarId?: string;
  // Shown nowhere yet: kept to tell later which projects usually take longer than planned
  // ("이 프로젝트는 보통 계획보다 오래 걸려요"). null is "not known": the plan is from before this
  // was written down.
  /** When the plan was made. */
  createdAt: number | null;
  /** The time it was first given. */
  firstStartAt: number | null;
  firstEndAt: number | null;
  /** How often it was given another start since, not counting the first ten minutes. */
  moves: number;
};
/** Time set aside again and again: how, and from when. */
export type PlanSeries = { id: string; taskId: string; repeat: Repeat; startDay: string };
/** One of the app's own events, as it is kept: one that repeats is there once, with its rule. */
export type OwnEvent = {
  id: string;
  title: string;
  allDay: boolean;
  startDay: string;
  endDay: string;
  startAt: number;
  endAt: number;
  repeat: Repeat | null;
  /** The days it leaves out. */
  skips: string[];
  place: string;
  notes: string;
  color: string;
  /** Minutes ahead; null for the usual time, -1 for not at all. */
  alert: number | null;
};
/** One time something that repeats was done. */
export type Done = {
  id: string;
  taskId: string;
  planId: string;
  due: string;
  next: string;
  at: number;
};
export type Goal = {
  id: string;
  name: string;
  date: string;
  endDate: string;
  /** Kept at the top, whatever comes sooner. */
  pinned: boolean;
};
/** Something that was deleted and can still be put back. */
export type Trashed = {
  id: string;
  kind: 'project' | 'task' | 'session' | 'event' | 'goal' | 'template';
  title: string;
  detail: { tasks?: number; sessions?: number; seconds?: number; startedAt?: number };
  deletedAt: number;
};
export type Segment = { start: number; end: number };
export type Session = {
  id: string;
  taskId: string;
  mode: 'pomo' | 'free' | 'manual';
  targetSeconds: number;
  startedAt: number;
  endedAt: number;
  seconds: number;
  segments: Segment[];
  /** The step it was spent on, if one was chosen. The title outlives the step itself. */
  stepId: string;
  stepTitle: string;
};
export type TimerState = {
  id: string;
  taskId: string;
  stepId?: string;
  mode: 'pomo' | 'free';
  targetSeconds: number;
  startedAt: number;
  status: 'running' | 'paused';
  segments: Segment[];
  segmentStart: number | null;
  elapsedSeconds: number;
  serverNow: number;
  recovered: boolean;
  overtimeFrom?: number;
  /** The day of an event that is being focused on. */
  event?: { id: string; start: number; end: number };
  /** When the session ends by itself, because the event does; 0 once it goes on past that. */
  until?: number;
};
export type CalendarEvent = {
  id: string;
  /** The same on every day of one that repeats: what its focus is kept under. */
  key?: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  calendar: string;
  /** Google events made from one of this app's time plans carry the plan's ID. */
  planId?: string;
  /** The calendar it is in: one of Google's, or '' for the app's own. */
  calendarId?: string;
  /** The calendar's colour, or the event's own. */
  color?: string;
  /** The event's own colour, '' where it goes by its calendar's. */
  ownColor?: string;
  calendarColor?: string;
  /** Minutes ahead it is announced; null for the usual time, -1 for not at all. */
  alert?: number | null;
  /** What is written about it was dressed up in Google: it is only shown here. */
  notesHeld?: boolean;
  /** How one of the app's own repeats. Google's is asked for (event:rule). */
  repeat?: Repeat | null;
  // What Google says about an event besides; Apple's come without.
  place?: string;
  notes?: string;
  guests?: { name: string; answer: string }[];
  /** One day of an event that repeats. */
  repeats?: boolean;
  /** Who made it, where that was somebody else. */
  by?: string;
  /** Why it can only be looked at here; '' when it can be changed. */
  held?: '' | 'calendar' | 'invited' | 'kind';
  /** The version that was read: a change is only written over that one. */
  tag?: string;
};
/** What becomes of a change to an event (electron/google-events.cjs, editEvent; events.cjs). */
export type EventEdit = {
  event?: CalendarEvent | OwnEvent;
  /** The day of a repeating event of the app's own that was changed, as it is now. */
  day?: string;
  /** The step to take it back by, for the app's own. */
  undo?: number;
  /** A series of Google's was changed: its days are read again. */
  repeats?: boolean;
  /** Deleted in Google some seconds from now, unless it is kept (event:keep). */
  held?: string;
  before?: CalendarEvent;
  /** Something only the user can say. */
  ask?: 'repeat' | 'guests';
  /** Changed in Google meanwhile: what it is now. */
  changed?: CalendarEvent;
  gone?: boolean;
};
/** What became of a plan's copy in Google: refused, or to be done once Google is in reach. */
export type Carried = { googleError?: string; googleLater?: boolean };
export type ReminderLink = { listId: string; projectId: string };
// Study options. The main process fills in defaults, so these are always present in a snapshot.
export type StudyPreferences = {
  useMode: '' | 'study' | 'work';
  studyStyle: '' | 'pomodoro' | 'quota' | 'free';
  defaultMode: 'pomo' | 'free';
  defaultMinutes: number;
  overtime: boolean;
  breakMode: 'off' | 'fixed' | 'ratio';
  breakMinutes: number;
  longBreakMinutes: number;
  longBreakEvery: number;
  breakRatio: number;
  autoStartBreak: boolean;
  autoStartNext: boolean;
  freeCapMinutes: number;
  clockDisplay: 'default' | 'elapsed' | 'hidden';
  sound: 'system' | 'chime' | 'bell' | 'soft' | 'none';
  soundVolume: number;
  idleMinutes: number;
  dayStartHour: number;
  dailyGoalType: 'none' | 'time' | 'sessions' | 'tasks';
  dailyGoalTarget: number;
  dailyGoalMin: number;
  queueCarryOver: boolean;
  shortcuts: boolean;
  openAtLogin: boolean;
  autoExportDir: string;
  queueSort: 'added' | 'priority';
  /** How large everything is drawn, in percent. */
  textSize: number;
  /** The day a week begins on: 0 Sunday, 1 Monday. */
  weekStart: 0 | 1;
  /** Which of its two shapes the calendar was left in. */
  calendarView: 'month' | 'week';
  /** Minutes ahead things are announced: a plan, an event, a deadline with a time. -1 for never. */
  planAlert: number;
  eventAlert: number;
  dueAlert: number;
  /** A small sound for finishing a task and for starting the timer. */
  tapSound: boolean;
  taskSort: 'recent' | 'priority' | 'due';
  projectSort: 'manual' | 'name' | 'created';
  listSort: 'manual' | 'due' | 'priority' | 'name' | 'recent';
  googlePlans: boolean;
  /** Look for a new version now and then, and download it on Windows. */
  autoUpdate: boolean;
  /** Light or dark, or whichever the computer is set to. */
  theme: 'system' | 'light' | 'dark';
  /** The mini timer folds to its mark while the pointer is away. */
  miniFold: boolean;
  /** The colour the app marks with in this workspace. */
  pointColor: PointColour;
};
/** One of the app's own markers by name, or any colour as #rrggbb. */
export type PointColour =
  'lime' | 'yellow' | 'orange' | 'pink' | 'violet' | 'sky' | 'mint' | `#${string}`;
export type Preferences = StudyPreferences & {
  username?: string;
  reminderLinks?: ReminderLink[];
  goalName?: string;
  goalDate?: string;
  /** Set when the goal runs over several days; goalDate is then its first day. */
  goalEndDate?: string;
  notifications: boolean;
  reminderListId: string;
  eventCalendarId: string;
  appleEnabled: boolean;
  googleEnabled?: boolean;
  /** The calendar whose events are shown. Empty: every calendar ticked in Google Calendar. */
  googleCalendarId?: string;
  /** Calendars shown or hidden here, whatever is ticked in Google. */
  googleCalendars?: Record<string, boolean>;
  /** The calendar time plans are copied to. Empty: the account's own. */
  googlePlanCalendarId?: string;
};
export type Rest = {
  seconds: number;
  long: boolean;
  taskId: string;
  mode: 'pomo' | 'free';
  minutes: number;
};
/** One of the separate sets of records kept in the app, with what it holds in a few numbers. */
export type Space = {
  id: string;
  name: string;
  createdAt: number;
  /** The one that is open. */
  current: boolean;
  projects: number;
  tasks: number;
  sessions: number;
  seconds: number;
  /** When its first record began and its last one ended. */
  firstAt: number | null;
  lastAt: number | null;
  goalName: string;
  goalDate: string;
  goalEndDate: string;
  pointColor: PointColour;
  /** Nothing in it at all: it can be deleted without a backup. */
  empty: boolean;
};
/** The records of a space that is not open, as statistics over several spaces read them. */
export type SpaceRecords = {
  id: string;
  name: string;
  projects: Project[];
  tasks: Task[];
  subjects: Subject[];
  eventProject: Project | null;
  sessions: Session[];
  dones: Done[];
};
export type Snapshot = {
  /** The spaces, the open one, and the ones statistics count. */
  spaces: { current: string; stats: string[]; list: Space[] };
  projects: Project[];
  tasks: Task[];
  /** What the focus on events is kept under. */
  subjects: Subject[];
  eventProject: Project | null;
  sessions: Session[];
  plans: Plan[];
  series: PlanSeries[];
  /** The app's own events. */
  events: OwnEvent[];
  dones: Done[];
  goals: Goal[];
  /** What was deleted in the last thirty days, the latest first. */
  trash: Trashed[];
  /** The daily goal of earlier days, where it was another one: from when, and what. */
  goalLog: { from: string; type: string; target: number; min: number }[];
  /** What would be taken back next; '' for nothing. */
  undo: string;
  templates: TemplateSummary[];
  settings: Preferences;
  onboarded: boolean;
  timer: TimerState | null;
  /** The record that its event's end closed and nobody did, where that was the last one; else ''. */
  endedByEvent: string;
  widgetVisible: boolean;
  rest:
    | (Rest & { startedAt: number; endsAt: number; remainingSeconds: number; serverNow: number })
    | null;
  pendingRest: Rest | null;
  shortcuts: { toggle: string; stop: string; widget: string };
  apple: {
    available: boolean;
    connected: boolean;
    lists: { id: string; title: string }[];
    calendars: { id: string; title: string; writable: boolean }[];
    events: CalendarEvent[];
    lastSync: number | null;
    error: string | null;
    busy: boolean;
  };
  google: {
    /** An OAuth client is at hand, shipped with the build or typed into settings. */
    available: boolean;
    ownClient: boolean;
    connected: boolean;
    account: string;
    /** Every account that is signed in. */
    accounts: { slot: number; account: string; error: string | null }[];
    calendars: {
      id: string;
      title: string;
      writable: boolean;
      primary: boolean;
      selected: boolean;
      color: string;
      /** The own calendar of its account, where there are several accounts. */
      own?: boolean;
      /** Which account it is of (`accounts`). */
      slot?: number;
      /** The user's own, so that colours can be added to it. */
      mine?: boolean;
      /** Whether that was allowed: any colour is then the same in Google. */
      exact?: boolean;
    }[];
    events: CalendarEvent[];
    /** From when to when they were read. */
    range?: { start: number; end: number } | null;
    lastSync: number | null;
    error: string | null;
    busy: boolean;
    /** Waiting for the sign-in in the browser. */
    waiting: boolean;
  };
  update: UpdateState;
};
/** New versions from GitHub. */
export type UpdateState = {
  /** auto: downloaded and applied (Windows); manual: only announced (macOS); none: never asked. */
  mode: 'auto' | 'manual' | 'none';
  status: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'error';
  current: string;
  latest: string;
  /** 0 to 1 while downloading. */
  progress: number;
  error: string;
  /** The release's page. */
  url: string;
  checkedAt: number;
};
export type API = {
  platform: string;
  command: <T = unknown>(name: string, payload?: unknown) => Promise<T>;
  onState: (callback: (state: Snapshot) => void) => () => void;
  onNotice: (callback: (message: string) => void) => () => void;
  onSound: (callback: (kind: string) => void) => () => void;
  /** Null while the mini timer's bar is open; folded, how far along the bar its mark is drawn. */
  onFold: (callback: (fold: { shift: number } | null) => void) => () => void;
};
declare global {
  interface Window {
    focusdesk: API;
  }
}

export type SettingsPage =
  | 'screen'
  | 'study'
  | 'timer'
  | 'rest'
  | 'alerts'
  | 'sound'
  | 'goal'
  | 'desktop'
  | 'spaces'
  | 'records'
  | 'apple'
  | 'google'
  | 'update'
  | 'about';
/** The window opened over the workspace, if any. */
export type DialogState =
  // `title`, `dueDate`: what to begin with.
  | { type: 'task'; task?: Task; projectId?: string; title?: string; dueDate?: string }
  // `remove`: only to say yes to deleting it.
  | { type: 'project'; project?: Project; remove?: boolean }
  // `taskId`: the task it is for; the selected one when left out.
  // `event`: the event it is for, instead.
  | { type: 'addSession'; taskId?: string; event?: CalendarEvent }
  // `title`: what a new one is called; `minutes`: how long it is, to begin with.
  | { type: 'plan'; taskId?: string; startAt?: number; title?: string; minutes?: number }
  // A new event: when, or everything about another one to begin with.
  | {
      type: 'event';
      start?: number;
      end?: number;
      allDay?: boolean;
      like?: Fields;
      title?: string;
    }
  | { type: 'planDetail'; plan: Plan }
  | { type: 'editSession'; session: Session }
  | { type: 'splitSession'; session: Session }
  // `goal`: the one to change; left out, all of them are listed.
  | { type: 'goal'; goal?: Goal; fresh?: boolean }
  | { type: 'settings'; page?: SettingsPage }
  | { type: 'profile' }
  | { type: 'guide' }
  | { type: 'report' }
  // A day's focus as a picture to lay over a photo.
  | { type: 'sticker'; day: string }
  | { type: 'keys' }
  // A project to be moved to another workspace: asked for first, since its records go along.
  | { type: 'sendProject'; project: Project; space: Space }
  | { type: 'schedule'; task: Task }
  | { type: 'template'; mode: 'save' | 'load'; project: Project }
  // A make-up to be sent as a link: a saved one, or a project's as it is now.
  | { type: 'sendMakeUp'; from: { id?: string; projectId?: string } }
  // One to be taken in from a link that is pasted.
  | { type: 'receive' }
  | { type: 'dates'; taskIds: string[] }
  // `back`: opened from the settings, which come back when it closes.
  | { type: 'space'; back?: boolean }
  | { type: 'spaceDelete'; space: Space }
  | null;
