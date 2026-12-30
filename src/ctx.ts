import type { MouseEvent } from 'react';
import type {
  CalendarEvent,
  DialogState,
  Plan,
  Project,
  Session,
  Snapshot,
  Task,
  TimerState,
} from './types';
import type { MenuEntry } from './ContextMenu';
import type { DayCards } from './DayCard';
import type { DayBook } from './day-items';

type Run = <T = unknown>(name: string, payload?: unknown) => Promise<T | undefined>;
/**
 * The session that has just been saved, by 종료 or by reaching its target. `total` is the focus of
 * the day it ended on, in seconds, and `at` when it was seen to end.
 */
export type Finished = { session: Session; total: number; at: number };
/** What a note at the bottom of the window lets be done about it, such as taking it back. */
export type Way = { label: string; run: () => void };
/** What the parts of the workspace outside App need to draw themselves and to act. */
export type Ctx = {
  data: Snapshot;
  now: number;
  /** The day being looked at, and the day it is now. */
  day: string;
  today: string;
  current: TimerState | null;
  selectedId: string | null;
  /** The running clock as a short label, e.g. "18:42". */
  chip: string;
  /** For a few seconds after a session is saved, or until it is cleared; null otherwise. */
  finished: Finished | null;
  clearFinished: () => void;
  project: (task?: Task | null) => Project | undefined;
  projectName: (task?: Task | null) => string;
  selectTask: (task: Task) => void;
  startTask: (task: Task) => void;
  /** Starts timing an event, one of the app's own or a connected calendar's. */
  startEvent: (event: CalendarEvent) => void;
  /** Goes to an event on its day and opens it. */
  openEvent: (id: string, day: string) => void;
  open: (dialog: DialogState) => void;
  /** Opens a menu at the pointer, for a right-click or a menu button. */
  menu: (event: MouseEvent, label: string, items: MenuEntry[]) => void;
  /** Everything that can be done with a task, wherever it stands; `first` goes at the top. */
  taskMenu: (event: MouseEvent, task: Task, first?: MenuEntry[]) => void;
  /** The task being dragged from a list, to be let go on a day's hours. */
  carried: Task | null;
  carry: (task: Task | null) => void;
  /** Sets an hour aside for a task, from then on. */
  planTask: (task: Task, startAt: number) => void;
  /** Opens the list for moving to another task, under the control that asks: a project's tasks, or the projects. */
  pick: (anchor: HTMLElement | null, projectId?: string) => void;
  /**
   * Asks what time without a name was for, under the control that asks: a record, or the session
   * being timed, by their ids. With several, one after another.
   */
  nameTime: (ids: string[], anchor: HTMLElement | null) => void;
  run: Run;
  toast: (message: string, way?: Way) => void;
  /** Says what was done, with the way to take it back: the steps it was done in (journal.cjs). */
  undoable: (message: string, ...steps: (number | undefined)[]) => void;
  /** Ticks a task off or takes the tick back; with a plan that repeats, only that time of it. */
  finish: (task: Task, done: boolean, plan?: Plan) => void;
  /** What each day holds. */
  book: DayBook;
  /** The card that says what a day holds, and lets it be changed there. */
  cards: DayCards;
  /** Points out where a thing has gone, on the day it is on now. */
  point: (id: string, day: string) => void;
  taskSeconds: (id: string) => number;
  dayTaskSeconds: (id: string) => number;
  projectSeconds: (id: string) => number;
};
