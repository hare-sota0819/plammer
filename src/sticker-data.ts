// What a day's sticker may show: how long, of what colours, and the shape of the day. A pure
// function of the records. A name that was not asked for is not in it at all, so that no drawing
// can let one out. It imports by full file name because the tests load this file with Node.
import { goalOn } from './statistics.ts';
import { isLoose, isSubject, projectIn, shares, taskIn } from './subjects.ts';
import type { Segment, Snapshot, Task } from './types';
import {
  dayKey,
  dayName,
  dayRange,
  projectTitle,
  secondsInDay,
  segments as timed,
  timeOf,
} from './utils.ts';

export type StickerNames = 'none' | 'project' | 'task';
export type StickerPart = { color: string; seconds: number };
/** One project's focus, or that of an event which is in none. */
export type StickerLayer = StickerPart & { id: string; name?: string };
/** A stretch of the day, pauses under ten minutes among it. */
export type StickerBlock = StickerPart & {
  start: number;
  end: number;
  /** What it was made of, the most first: more than one only where a crowded day was gathered. */
  parts: StickerPart[];
  title?: string;
  project?: string;
};
export type DayRecord = {
  day: string;
  /** "12월 30일 수요일" */
  date: string;
  seconds: number;
  /** In the order of the project list. */
  layers: StickerLayer[];
  blocks: StickerBlock[];
  /** When the first stretch began and the last one ended, by the clock; '' on an empty day. */
  first: string;
  last: string;
  /** The day's goal, where it is one of time. */
  goalSeconds: number | null;
  /** Projects or tasks with their time, the most first; only where names were asked for. */
  rows?: (StickerPart & { name: string })[];
};
type Source = Pick<
  Snapshot,
  'sessions' | 'tasks' | 'subjects' | 'projects' | 'eventProject' | 'settings' | 'goalLog' | 'timer'
>;

const NEAR = 10 * 60000,
  MOST_BLOCKS = 8,
  /** Less than this was a slip of the finger: no stretch of the day, though its time counts. */
  SLIP = 60,
  NEUTRAL = '#8a8a88',
  EVENTS = '일정',
  GONE = '보관한 업무';
/** A name may hold anything that was pasted into it; here it is one line. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

type Stretch = Segment & { of: Map<string, number> };
const most = (of: Map<string, number>) => [...of].sort((a, b) => b[1] - a[1]);
function join(a: Stretch, b: Stretch): Stretch {
  const of = new Map(a.of);
  for (const [id, seconds] of b.of) of.set(id, (of.get(id) || 0) + seconds);
  return { start: a.start, end: Math.max(a.end, b.end), of };
}

export function dayRecord(
  data: Source,
  day: string,
  now: number,
  { names }: { names: StickerNames },
): DayRecord {
  const { start, end } = dayRange(day),
    { colours, of } = shares(data),
    colourOf = new Map(colours),
    colour = (taskId: string) => colourOf.get(of(taskId)) || NEUTRAL;
  const nameOf = (task: Task | undefined) => {
    // Focus that was given no name goes by the words the app has for it, not as an event.
    if (isLoose(task)) return oneLine(task!.title);
    const project = projectIn(data, task);
    // What the focus on events is filed under is the app's own affair and no project of anyone's.
    return !project || project.isEvents
      ? isSubject(task)
        ? EVENTS
        : ''
      : oneLine(projectTitle(project));
  };

  const totals = new Map<string, number>(),
    parts: Stretch[] = [];
  for (const one of [
    ...data.sessions,
    { taskId: data.timer?.taskId || '', segments: timed(data.timer, now) },
  ]) {
    const seconds = secondsInDay(one, day);
    if (seconds > 0) totals.set(one.taskId, (totals.get(one.taskId) || 0) + seconds);
    for (const part of one.segments) {
      const from = Math.max(start, part.start),
        to = Math.min(end, part.end);
      if (to > from)
        parts.push({ start: from, end: to, of: new Map([[one.taskId, (to - from) / 1000]]) });
    }
  }
  parts.sort((a, b) => a.start - b.start || a.end - b.end);

  let stretches: Stretch[] = [];
  for (const part of parts) {
    const last = stretches.at(-1);
    if (last && part.start - last.end < NEAR && last.of.has([...part.of.keys()][0]))
      stretches[stretches.length - 1] = join(last, part);
    else stretches.push(part);
  }
  const worked = stretches.filter(({ of }) => most(of).reduce((sum, [, s]) => sum + s, 0) >= SLIP);
  if (worked.length) stretches = worked;
  while (stretches.length > MOST_BLOCKS) {
    let at = 1;
    const gap = (i: number) => stretches[i].start - stretches[i - 1].end;
    for (let i = 2; i < stretches.length; i++) if (gap(i) < gap(at)) at = i;
    stretches.splice(at - 1, 2, join(stretches[at - 1], stretches[at]));
  }

  const layerSeconds = new Map<string, number>(),
    layerTask = new Map<string, string>();
  for (const [taskId, seconds] of totals) {
    const id = of(taskId) || 'none';
    layerSeconds.set(id, (layerSeconds.get(id) || 0) + seconds);
    layerTask.set(id, taskId);
  }
  const layers = [...colours.map(([id]) => id), 'none']
    .filter((id, i, all) => layerSeconds.has(id) && all.indexOf(id) === i)
    .map((id): StickerLayer => {
      const name = names === 'none' ? '' : nameOf(taskIn(data, layerTask.get(id)));
      return {
        id,
        color: colourOf.get(id) || NEUTRAL,
        seconds: layerSeconds.get(id)!,
        ...(name && { name }),
      };
    });

  const record: DayRecord = {
    day,
    date: dayName(day, dayKey(new Date(now))),
    seconds: [...totals.values()].reduce((sum, seconds) => sum + seconds, 0),
    layers,
    blocks: stretches.map((one): StickerBlock => {
      const byColour = new Map<string, number>();
      for (const [id, seconds] of one.of)
        byColour.set(colour(id), (byColour.get(colour(id)) || 0) + seconds);
      const [[main]] = most(one.of),
        task = taskIn(data, main),
        project = names === 'none' ? '' : nameOf(task);
      return {
        start: one.start,
        end: one.end,
        seconds: most(one.of).reduce((sum, [, seconds]) => sum + seconds, 0),
        color: colour(main),
        parts: most(byColour).map(([color, seconds]) => ({ color, seconds })),
        ...(names === 'task' && { title: oneLine(task?.title || GONE) }),
        ...(project && { project }),
      };
    }),
    first: parts.length ? timeOf(parts[0].start) : '',
    last: parts.length ? timeOf(Math.max(...parts.map((part) => part.end))) : '',
    goalSeconds: null,
  };
  const goal = goalOn(data.settings, data.goalLog, day);
  if (goal.dailyGoalType === 'time' && goal.dailyGoalTarget > 0)
    record.goalSeconds = goal.dailyGoalTarget * 60;
  if (names !== 'none') {
    const rows = new Map<string, StickerPart & { name: string }>();
    // Events that are in no project are one row there: they have only that word in common.
    for (const [taskId, seconds] of [...totals].sort((a, b) => b[1] - a[1])) {
      const task = taskIn(data, taskId),
        name = names === 'task' ? oneLine(task?.title || GONE) : nameOf(task) || GONE,
        key = names === 'task' ? taskId : name === EVENTS ? EVENTS : of(taskId),
        row = rows.get(key);
      if (row) row.seconds += seconds;
      else rows.set(key, { name, color: colour(taskId), seconds });
    }
    record.rows = [...rows.values()].sort((a, b) => b.seconds - a.seconds);
  }
  return record;
}

/** Less than a minute is nothing to put on a picture. */
export const isBlank = (record: Pick<DayRecord, 'seconds'>) => record.seconds < 60;

/**
 * What a day's water is measured against, in seconds: its goal, or else the next even number of
 * hours above it, so that a day without a goal is never full and a short one never looks it.
 */
export function measure({ seconds, goalSeconds }: Pick<DayRecord, 'seconds' | 'goalSeconds'>) {
  return goalSeconds || Math.max(4, Math.floor(seconds / 7200) * 2 + 2) * 3600;
}
/** How full a day's water stands against that, 0 to 1. */
export function fullness(record: Pick<DayRecord, 'seconds' | 'goalSeconds'>) {
  return Math.min(1, record.seconds / measure(record));
}
