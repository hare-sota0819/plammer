// What the interface can ask to be done to the records: projects, tasks, plans, events, goals,
// focus records, and taking any of it back. The desktop app (main.cjs) and the web app
// (web/core/host.cjs) both answer from here; what only a desktop has, windows and calendars and
// files, is added by main.cjs around it.
const { cleanRepeat } = require('./repeat.mjs');
const { dayOf, isDay } = require('./events.cjs');

// Every command that changes records is one step, and this is what the step is called when it is
// taken back: "업무 지우기를 되돌렸어요."
const STEPS = {
  'project:add': '새 프로젝트',
  'project:update': '프로젝트 수정',
  'project:archive': '프로젝트 보관',
  'project:delete': '프로젝트 삭제',
  'project:copy': '프로젝트 복제',
  'task:add': '새 업무',
  'task:update': '업무 수정',
  'task:complete': '업무 완료',
  'task:archive': '업무 보관',
  'task:delete': '업무 삭제',
  'task:copy': '업무 복제',
  'tasks:change': '업무 여러 개 바꾸기',
  'task:dates': '날짜 정하기',
  'task:extras': '업무 바꾸기',
  'queue:order': '순서 바꾸기',
  'order:set': '순서 바꾸기',
  'done:remove': '완료 취소',
  'plan:add': '시간 계획 추가',
  'plan:move': '계획 옮기기',
  'plan:copy': '계획 복제',
  'plan:done': '계획 완료',
  'plan:repeat': '계획 반복',
  'plan:delete': '계획 삭제',
  'event:add': '새 일정',
  'event:edit': '일정 수정',
  'event:subject': '일정 수정',
  'event:delete': '일정 삭제',
  'goal:save': '목표 저장',
  'goal:update': '목표 저장',
  'goal:delete': '목표 삭제',
  'session:add': '기록 추가',
  'session:update': '기록 수정',
  'session:split': '기록 나누기',
  'session:delete': '기록 삭제',
  'timer:name': '새 업무',
  'template:save': '구성 저장',
  'template:apply': '구성 불러오기',
  'template:take': '구성 받기',
  'template:rename': '구성 이름 바꾸기',
  'template:delete': '구성 삭제',
  'trash:restore': '되살리기',
  'trash:empty': '최근 삭제한 항목 비우기',
};

function text(value, max = 500) {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new Error('입력 내용을 확인해 주세요.');
  return value.trim();
}
const isTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
/** "own:<id>" or, for one day of a repeating event, "own:<id>@<day>". */
function ownEvent(value) {
  const [, id, day] = /^own:([^@]+)(?:@(\d{4}-\d{2}-\d{2}))?$/.exec(String(value || '')) || [];
  if (!id) throw new Error('일정을 찾을 수 없어요.');
  return { id, day };
}

// How long before an event its focus can begin and still be the event's: it ends when that does.
const EARLY = 10 * 60000;

function createData({ store, timer, extras, now = Date.now }) {
  const today = () => dayOf(now());

  /** Whether an event is on, or about to begin: only then does it say when to stop. */
  const isOn = (event) =>
    !event.allDay &&
    Number.isFinite(event.start) &&
    Number.isFinite(event.end) &&
    now() >= event.start - EARLY &&
    now() < event.end;
  /** Starts timing an event, one of the app's own or a connected calendar's. */
  function startEvent(p) {
    const event = p.event || {},
      id = text(event.id, 2000),
      { defaultMode, defaultMinutes } = extras.prefs();
    if (timer.state) throw new Error('현재 세션을 종료한 후 새 세션을 시작해 주세요.');
    const subject = store.ensureSubject(event);
    extras.clearBreak();
    return isOn(event)
      ? timer.start(subject.id, 'free', undefined, {
          event: { id, start: event.start, end: event.end },
        })
      : timer.start(subject.id, p.mode || defaultMode, p.minutes || defaultMinutes);
  }
  /**
   * The timer goes along with an event that is changed while it is timed: to the subject it has
   * now, and to when it now ends. `day` is the day of it that was changed.
   */
  function followEvent({ event, day, subject }) {
    const on = timer.state;
    if (!on?.event || !event) return;
    const now = store.eventOn(event, day),
      mine =
        subject?.from === on.taskId ||
        store.subjectOf({ key: `own:${event.id}` })?.id === on.taskId;
    // Another day of it, or one put on another day: what is being timed is still this one.
    if (!mine || dayOf(on.event.start) !== day || now.allDay) return;
    timer.aim({
      taskId: subject?.to,
      event: {
        id: event.repeat ? `own:${event.id}@${day}` : `own:${event.id}`,
        start: now.startAt,
        end: now.endAt,
      },
    });
  }

  /**
   * Says what the session being timed is for, once it was begun without a name: a task there is, a
   * new one, or an event. Only a new task is a step; `back` takes any of them away again.
   */
  function nameTimer(p) {
    const on = timer.state;
    if (!on) throw new Error('지금 재고 있는 시간이 없어요.');
    if (p.back) {
      if (!store.isLoose(on.before)) throw new Error('되돌릴 것이 없어요.');
      timer.aim({ taskId: on.before });
      return { taskId: on.taskId };
    }
    if (!store.isLoose(on.taskId)) throw new Error('지금 재는 시간에는 이미 이름이 있어요.');
    let taskId = p.event ? store.ensureSubject(p.event).id : String(p.taskId || ''),
      undo;
    if (p.newTask) {
      const title = store.checkNewTask(p.newTask);
      taskId = store.step(
        STEPS['timer:name'],
        () => store.addLocalTask({ title, projectId: store.projectId(p.newTask.projectId) }).id,
      );
      undo = store.journal.top()?.step;
    }
    const task = store.task(taskId);
    if (!task || task.archived || task.completed)
      throw new Error('진행 중인 업무를 선택해 주세요.');
    timer.aim({ taskId });
    return { taskId, ...(undo ? { undo } : {}) };
  }

  function taskInput(p) {
    if (!p || typeof p !== 'object') throw new Error('업무 정보를 확인해 주세요.');
    const title = text(p.title);
    if (
      p.projectId !== 'inbox' &&
      !store.projects().some((x) => x.id === p.projectId && !x.archived)
    )
      throw new Error('프로젝트를 선택해 주세요.');
    let date = p.dueDate || '';
    const start = p.startDate || '',
      time = p.dueTime || '';
    if (date && !isDay(date)) throw new Error('마감일을 확인해 주세요.');
    if (start && !isDay(start)) throw new Error('시작일을 확인해 주세요.');
    if (time && !isTime(time)) throw new Error('마감 시각을 확인해 주세요.');
    // What repeats is due some day: without one it begins today.
    if (p.repeat && !date) date = start > today() ? start : today();
    if (start && date && start > date) throw new Error('시작일은 마감일보다 늦을 수 없어요.');
    if (
      typeof p.notes !== 'string' ||
      p.notes.length > 20000 ||
      !Array.isArray(p.tags) ||
      p.tags.length > 20 ||
      p.tags.some((x) => typeof x !== 'string' || x.length > 50)
    )
      throw new Error('메모와 태그를 확인해 주세요.');
    return {
      title,
      projectId: store.projectId(p.projectId),
      notes: p.notes,
      tags: [...new Set(p.tags.map((x) => x.trim()).filter(Boolean))],
      dueDate: date,
      // A start on the deadline itself says nothing more than the deadline does.
      startDate: start === date ? '' : start,
      dueTime: date ? time : '',
      // Left out by a form that knows nothing of it, the rule stays as it is.
      ...(p.repeat === undefined ? {} : { repeat: cleanRepeat(p.repeat, date) }),
    };
  }
  /** The timer lets go of a task before it is finished, put away or deleted. */
  function letGo(matches) {
    const task = store.task(timer.state?.taskId || '');
    if (task && matches(task)) timer.stop();
  }
  const ids = (value) => {
    const list = [...new Set(Array.isArray(value) ? value : [])];
    if (!list.length || list.length > 500 || list.some((id) => !store.task(String(id))))
      throw new Error('업무를 찾을 수 없어요.');
    return list;
  };
  /** One change to several tasks at once. */
  function changeTasks(p) {
    const list = ids(p.ids);
    if (p.projectId !== undefined) {
      const projectId = store.projectId(p.projectId);
      if (!store.projects().some((project) => project.id === projectId && !project.archived))
        throw new Error('프로젝트를 선택해 주세요.');
      for (const id of list)
        if (store.task(id).projectId !== projectId) store.updateTask(id, { projectId });
    }
    if (p.dueDate !== undefined || p.dueTime !== undefined) {
      if (p.dueDate && !isDay(p.dueDate)) throw new Error('마감일을 확인해 주세요.');
      if (p.dueTime && !isTime(p.dueTime)) throw new Error('마감 시각을 확인해 주세요.');
      for (const id of list) {
        const task = store.task(id),
          dueDate = p.dueDate ?? task.dueDate;
        store.updateTask(id, {
          dueDate,
          ...(p.dueTime === undefined ? {} : { dueTime: p.dueTime }),
          startDate: dueDate && task.startDate >= dueDate ? '' : task.startDate,
          ...(dueDate ? {} : { repeat: null }),
          needsDate: false,
        });
      }
    }
    if (p.queueDay !== undefined || p.priority !== undefined)
      for (const id of list)
        store.updateTaskExtras(id, { queueDay: p.queueDay, priority: p.priority });
    if (p.addTag !== undefined) {
      const tag = text(p.addTag, 50);
      for (const id of list) {
        const { tags } = store.task(id);
        if (!tags.includes(tag) && tags.length < 20) store.updateTask(id, { tags: [...tags, tag] });
      }
    }
    if (p.completed !== undefined)
      for (const id of list)
        if (store.task(id).completed !== !!p.completed)
          store.completeTask(id, !!p.completed, { now: now() });
    if (p.archived !== undefined)
      for (const id of list) store.updateTask(id, { archived: !!p.archived });
    if (p.delete === true) for (const id of list) store.deleteTask(id);
    return { count: list.length };
  }

  // Each answers at once: the step it is done in ends when it returns.
  const commands = {
    'project:add': (p) => store.addProject(projectInput(p)),
    'project:update': (p) => void store.updateProject(text(p.id), projectInput(p)),
    'project:archive': (p) => void store.archiveProject(text(p.id), !!p.archived),
    'project:delete': (p) => void store.deleteProject(text(p.id)),
    'project:copy': (p) => store.copyProject(text(p.id)),
    'task:add': (p) => {
      const task = store.addLocalTask(taskInput(p));
      return p.priority === undefined
        ? task
        : store.updateTaskExtras(task.id, { priority: p.priority });
    },
    'task:update': (p) => {
      // Saving the task's own window settles its dates, set or not.
      const task = store.updateTask(text(p.id), { ...taskInput(p), needsDate: false });
      return p.priority === undefined
        ? task
        : store.updateTaskExtras(task.id, { priority: p.priority });
    },
    'task:complete': (p) => store.completeTask(text(p.id), !!p.completed, { now: now() }),
    'task:archive': (p) => store.updateTask(text(p.id), { archived: !!p.archived }),
    'task:delete': (p) => void store.deleteTask(text(p.id)),
    'task:copy': (p) => store.copyTask(text(p.id)),
    'tasks:change': changeTasks,
    'done:remove': (p) => void store.removeDone(text(p.id)),
    'plan:add': (p) => {
      const plan = store.addPlan(
        {
          taskId: String(p.taskId || ''),
          startAt: p.startAt,
          endAt: p.endAt,
          newTask: p.newTask,
        },
        { now: now() },
      );
      return p.repeat
        ? store.repeatPlan(plan.id, p.repeat, { google: !!p.google, now: now() })
        : plan;
    },
    'plan:move': (p) => {
      const times = { startAt: p.startAt, endAt: p.endAt },
        id = String(p.id || '');
      if (p.scope !== 'after') return extras.movePlan(id, times);
      store
        .movePlans(id, times, 'after', { now: now() })
        .forEach((plan) => extras.forgetPlan(plan.id));
      return store.plan(id);
    },
    'plan:copy': (p) =>
      store.copyPlan(String(p.id || ''), { startAt: p.startAt, endAt: p.endAt }, { now: now() }),
    'plan:done': (p) => store.completePlan(String(p.id || ''), !!p.done, { now: now() }),
    'plan:repeat': (p) =>
      store.repeatPlan(String(p.id || ''), p.repeat, {
        google: !!store.plan(String(p.id || ''))?.googleEventId,
        now: now(),
      }),
    'plan:delete': (p) => void store.deletePlans(String(p.id || ''), p.scope),
    'event:add': (p) => {
      const event = store.addEvent(p);
      if (p.projectId)
        store.setSubject(store.ensureSubject(store.subjectInput(event)).id, {
          projectId: p.projectId,
        });
      return event;
    },
    'event:edit': (p) => {
      const { id, day } = ownEvent(p.id);
      const { title, allDay, start, end, place, notes, color, alert, repeat } = p;
      const result = store.editEvent(
        id,
        { title, allDay, start, end, place, notes, color, alert, repeat },
        { day, scope: p.scope },
      );
      if (result.event) {
        if (p.projectId !== undefined) {
          const subject = store.subjectOf({ key: `own:${result.event.id}` });
          if (subject || p.projectId)
            store.setSubject(
              (subject || store.ensureSubject(store.subjectInput(result.event))).id,
              { projectId: p.projectId },
            );
        }
        followEvent(result);
      }
      return result;
    },
    // What the app keeps about an event for itself, a connected calendar's above all.
    'event:subject': (p) => store.setSubject(p.subjectId, { projectId: p.projectId, tint: p.tint }),
    'event:delete': (p) => {
      const { id, day } = ownEvent(p.id);
      return store.deleteEvent(id, { day, scope: p.scope });
    },
    'goal:save': (p) => store.saveGoal(p, today()),
    'goal:delete': (p) => void store.deleteGoal(text(p.id), today()),
    // The goal at the top, changed in place: the only one there was before there could be several.
    'goal:update': (p) => {
      const goal = store.validateGoal(p.name, p.date, p.endDate ?? ''),
        main = store.mainGoal(today());
      if (goal.name)
        store.saveGoal(
          { id: main?.id, name: goal.name, date: goal.date, endDate: goal.endDate },
          today(),
        );
      else if (main) store.deleteGoal(main.id, today());
    },
    'session:add': (p) => store.addManualSession(p, { now: now() }),
    'session:split': (p) => store.splitSession(text(p.id), p.at),
    'session:delete': (p) => void store.deleteSession(text(p.id)),
    'template:take': (p) => store.takeTemplate({ pack: p.pack, keep: p.keep === true }),
    'template:rename': (p) => void store.renameTemplate(String(p.id || ''), p.name),
    'trash:restore': (p) => store.restoreTrash(text(p.id)),
    'trash:empty': (p) => void store.emptyTrash(p.id),
  };
  // Kept with the breaks and the queue (extras.cjs), but changes to the records like the rest.
  const FROM_EXTRAS = new Set([
    'queue:order',
    'order:set',
    'template:save',
    'template:apply',
    'template:delete',
    'task:dates',
    'session:update',
    'task:extras',
  ]);
  function projectInput(p) {
    return {
      name: text(p.name, 100),
      // No colour is the default; a chosen one is always stored as #rrggbb.
      color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color.toLowerCase() : '',
      mark: typeof p.mark === 'string' ? p.mark : '',
    };
  }
  /**
   * What has to happen to the timer first. It is no part of the step: the time was spent. Nor is it
   * that an event has a subject (subjects.cjs) from now on: that is nothing to see, or to take back.
   */
  function before(name, p) {
    if (name === 'event:subject') p.subjectId = store.ensureSubject(p.event).id;
    if (p.event && (name === 'session:add' || name === 'session:update'))
      p.taskId = store.ensureSubject(p.event).id;
    if (name === 'project:archive' || name === 'project:delete')
      letGo((task) => task.projectId === p.id);
    else if (name === 'task:complete' || name === 'task:archive' || name === 'task:delete')
      letGo((task) => task.id === p.id);
    else if (name === 'tasks:change' && (p.completed || p.archived || p.delete))
      letGo((task) => Array.isArray(p.ids) && p.ids.includes(task.id));
    else if (name === 'plan:done' && p.done) {
      const plan = store.plan(String(p.id || ''));
      if (plan && !plan.seriesId) letGo((task) => task.id === plan.taskId);
    }
  }

  /** Resolves to { result } for a command known here, with the step it can be taken back by. */
  async function command(name, p = {}) {
    if (name === 'undo' || name === 'redo') {
      const done = name === 'undo' ? store.journal.undo(p.step ?? undefined) : store.journal.redo();
      // A task being timed that is gone again takes its session along; an event that had become
      // another one is the one it was.
      if (timer.state && !store.task(timer.state.taskId)) {
        const { before: was } = timer.state;
        if (was && store.task(was)) timer.aim({ taskId: was });
        else timer.drop();
      }
      return { result: { name: done } };
    }
    // Only read, to be put in a link.
    if (name === 'template:pack')
      return {
        result: store.packTemplate({
          id: String(p.id || ''),
          projectId: String(p.projectId || ''),
        }),
        quiet: true,
      };
    // No step: an event has a subject from now on, and the timer runs, whatever is taken back.
    if (name === 'timer:event') return { result: startEvent(p) };
    if (name === 'timer:loose') return { result: extras.startLoose(p) };
    if (name === 'timer:name') return { result: nameTimer(p) };
    const own = commands[name];
    if (!own && !FROM_EXTRAS.has(name)) return undefined;
    before(name, p);
    const was =
      name === 'session:update' &&
      store.sessions().find((session) => session.id === String(p.id || ''))?.taskId;
    const last = store.journal.top()?.step;
    let result = store.step(STEPS[name] || name, () => (own ? own(p) : extras.command(name, p)));
    if (!own) result = (await result)?.result;
    if (was && store.isLoose(was) && result.taskId !== was) extras.renameBreak(was, result.taskId);
    const step = store.journal.top()?.step;
    if (step === last) return { result: result ?? null };
    return {
      result: result === undefined || result === null ? { undo: step } : { ...result, undo: step },
    };
  }
  return { command, taskInput };
}

module.exports = { createData, text };
