import type { Ctx } from './ctx';
import type { MenuEntry } from './ContextMenu';
import type { Project, Task } from './types';
import { nextMonday, shiftDay } from './DateInput';
import { arrangeProjects } from './order';
import { PRIORITIES } from './StudyPanels';
import { after, dayKey, fromDay, inboxId, span } from './utils';

/** What one or several tasks are changed to at once (tasks:change in data.cjs). */
type Change = {
  projectId?: string;
  dueDate?: string;
  queueDay?: string;
  priority?: number;
  completed?: boolean;
  archived?: boolean;
  delete?: true;
};
/** "업무", or "업무 3개": what a note says something was done to. */
const called = (tasks: Task[]) => (tasks.length > 1 ? `업무 ${tasks.length}개` : '업무');

export async function changeTasks(ctx: Ctx, tasks: Task[], change: Change, said: string) {
  const result = await ctx.run<{ undo?: number }>('tasks:change', {
    ids: tasks.map((task) => task.id),
    ...change,
  });
  if (result) ctx.undoable(said, result.undo);
}
/** Takes tasks away, with what was recorded on them. They can be had back for thirty days. */
export function deleteTasks(ctx: Ctx, tasks: Task[]) {
  const seconds = tasks.reduce((sum, task) => sum + ctx.taskSeconds(task.id), 0);
  void changeTasks(
    ctx,
    tasks,
    { delete: true },
    seconds >= 60
      ? `${called(tasks)}와 집중 기록 ${after(span(seconds), '을', '를')} 삭제했어요.`
      : `${called(tasks)}를 삭제했어요.`,
  );
}
export function archiveTasks(ctx: Ctx, tasks: Task[]) {
  void changeTasks(
    ctx,
    tasks,
    { archived: true },
    `${called(tasks)}를 보관했어요. 집중 기록은 그대로예요.`,
  );
}

const NAMES = '일월화수목금토';
const dayNote = (key: string) => {
  const date = fromDay(key);
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${NAMES[date.getDay()]}`;
};
/** The days people put things off to, by the names they call them. */
function comingDays(today: string): [label: string, day: string][] {
  const days: [string, string][] = [['내일', shiftDay(today, 1)]];
  for (let by = 2; by <= 6; by++) {
    const day = shiftDay(today, by);
    days.push([by === 2 ? '모레' : `${NAMES[fromDay(day).getDay()]}요일`, day]);
  }
  return days;
}

/** The parts of a task's menu that go for one task or several alike. */
export function taskChanges(ctx: Ctx, tasks: Task[]) {
  const { data, today } = ctx,
    calendarDay = dayKey(new Date(ctx.now)),
    same = <T>(read: (task: Task) => T) =>
      tasks.every((task) => read(task) === read(tasks[0])) ? read(tasks[0]) : undefined;
  const due = same((task) => task.dueDate),
    queue = same((task) => task.queueDay),
    home = same((task) => task.projectId),
    priority = same((task) => task.priority);
  const setDue = (day: string, words: string) => () =>
    void changeTasks(
      ctx,
      tasks,
      { dueDate: day },
      day ? `마감일을 ${words}로 바꿨어요.` : '마감일을 없앴어요.',
    );
  const monday = nextMonday(calendarDay),
    days: [string, string][] = [
      ['오늘', calendarDay],
      ['내일', shiftDay(calendarDay, 1)],
      ['다음 주 월요일', monday],
    ];
  const dueDate: MenuEntry = {
    label: '마감일',
    more: [
      ...days.map(([label, day]) => ({
        label,
        keys: dayNote(day),
        checked: due === day,
        onSelect: setDue(day, dayNote(day).slice(0, -2)),
      })),
      {
        label: '날짜 고르기…',
        checked: false,
        onSelect: () => ctx.open({ type: 'dates', taskIds: tasks.map((task) => task.id) }),
      },
      null,
      {
        label: '없음',
        checked: due === '',
        onSelect: setDue('', ''),
      },
    ],
  };
  const queueLater = {
    label: '다른 날 큐에 담기',
    more: comingDays(today).map(([label, day]) => ({
      label,
      keys: dayNote(day),
      checked: queue === day,
      onSelect: () =>
        void changeTasks(ctx, tasks, { queueDay: day }, `${dayNote(day)}요일 큐에 담았어요.`),
    })),
  };
  // For several at once the days are all in one list.
  const queueDays: MenuEntry = {
    label: '큐에 담기',
    more: [
      {
        label: '오늘',
        keys: dayNote(today),
        checked: queue === today,
        onSelect: () => void changeTasks(ctx, tasks, { queueDay: today }, '오늘 큐에 담았어요.'),
      },
      ...queueLater.more!,
      null,
      {
        label: '큐에서 빼기',
        checked: false,
        onSelect: () => void changeTasks(ctx, tasks, { queueDay: '' }, '큐에서 뺐어요.'),
      },
    ],
  };
  const importance: MenuEntry = {
    label: '중요도',
    more: PRIORITIES.map(({ value, label }) => ({
      label,
      checked: priority === value,
      onSelect: () => void changeTasks(ctx, tasks, { priority: value }, '중요도를 바꿨어요.'),
    })),
  };
  const inbox = inboxId(data.projects),
    projects = arrangeProjects(
      data.projects.filter((project) => !project.archived && !project.isInbox),
      data.settings.projectSort,
    ),
    go = (project: Pick<Project, 'id' | 'name'>) => () =>
      void changeTasks(
        ctx,
        tasks,
        { projectId: project.id },
        `${called(tasks)}를 ${after(`‘${project.name}’`, '으로', '로')} 옮겼어요.`,
      );
  const move: MenuEntry = {
    label: '다른 프로젝트로',
    disabled: !projects.length,
    more: [
      ...projects.map((project) => ({
        label: project.name,
        color: project.color || '#8a8a88',
        checked: home === project.id,
        onSelect: go(project),
      })),
      null,
      {
        label: '미분류',
        color: '#8a8a88',
        checked: home === inbox,
        onSelect: go({ id: inbox, name: '미분류' }),
      },
    ],
  };
  return { dueDate, queueLater, queueDays, importance, move };
}
