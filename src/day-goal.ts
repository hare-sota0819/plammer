import type { Snapshot } from './types';
import { countsAsSession, goalOn, goalProgress } from './statistics';
import { recordDay } from './utils';

/** How many tasks were finished on a day, each time of one that repeats among them. */
export const finishedOn = (data: Pick<Snapshot, 'tasks' | 'dones'>, day: string) =>
  data.tasks.filter(
    (task) => task.completed && task.completedAt && recordDay(task.completedAt) === day,
  ).length + data.dones.filter((done) => recordDay(done.at) === day).length;
/** How far a day has come toward the goal it had; null without one. */
export function dayGoal(data: Snapshot, day: string, seconds: number) {
  return goalProgress(goalOn(data.settings, data.goalLog, day), {
    seconds,
    sessions: data.sessions.filter(
      (session) => countsAsSession(session) && recordDay(session.startedAt) === day,
    ).length,
    tasksCompleted: finishedOn(data, day),
  });
}
