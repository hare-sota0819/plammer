// Study features that sit around the core timer: breaks, the free-session cap,
// idle auto-pause, global shortcuts, start at login and stats exports.
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { withDefaults } = require('./prefs.cjs');
const { dayOf, moment } = require('./events.cjs');
const brand = require('./brand.cjs');

const SHORTCUTS = {
  toggle: 'CommandOrControl+Alt+Shift+P',
  stop: 'CommandOrControl+Alt+Shift+E',
  widget: 'CommandOrControl+Alt+Shift+M',
};
const EXPORT_NAME = /^[\w.-]{1,80}\.(csv|json|md)$/;
const MAX_EXPORT = 20 * 1024 * 1024;
/** How every PNG begins. */
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function createExtras({
  app,
  store,
  timer,
  dialog,
  clipboard,
  ClipboardItem,
  powerMonitor,
  globalShortcut,
  notify,
  notice,
  play,
  broadcast,
  stopSession,
  // Begins timing with nothing chosen, as the window's own start button does: an event that is
  // on, where there is one. Without it, time without a name.
  startBare = null,
  toggleWidget,
  mainWindow,
  // The connected calendars' events, for announcing them.
  calendarEvents = () => [],
  testing = false,
  now = Date.now,
}) {
  let rest = null; // a running break: {startedAt, endsAt, seconds, long, taskId, mode, minutes}
  let pending = null; // a break that was earned but not started yet
  let pomodoros = 0; // completed pomodoros in a row, for the long break
  let cappedSession = null;
  const announcedPlans = new Set(); // plans whose start has already been notified
  let alertsTo = now(), // up to when events and deadlines have been announced
    grownOn = ''; // the day repeating plans were last laid out on
  const hhmm = (timestamp) =>
    new Date(timestamp).toLocaleTimeString('ko-KR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  const prefs = () => withDefaults(store.getSetting('preferences', {}));
  const pad = (value) => String(value).padStart(2, '0');
  // The record day, as the renderer counts it: hours before the day start belong to the day before.
  const today = () => {
    const date = new Date(now() - prefs().dayStartHour * 3600000);
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  };
  // The first unfinished task in today's queue that is not the one being timed.
  function nextQueued(skip = '') {
    const p = prefs(),
      day = today(),
      projects = new Map(store.projects().map((project) => [project.id, project]));
    return store
      .tasks()
      .filter(
        (task) =>
          !task.archived &&
          !task.completed &&
          task.id !== timer.state?.taskId &&
          task.id !== skip &&
          projects.get(task.projectId) &&
          !projects.get(task.projectId).archived &&
          (task.queueDay === day ||
            (p.queueCarryOver && !!task.queueDay && task.queueDay < day && task.priority > 0)),
      )
      .sort((a, b) => a.queuedAt - b.queuedAt)[0];
  }
  function startNext(skip = '') {
    const task = nextQueued(skip);
    if (!task) throw new Error('오늘 큐에 남은 업무가 없어요.');
    const p = prefs();
    if (timer.state) stopSession();
    clearBreak();
    return timer.start(task.id, p.defaultMode, p.defaultMinutes);
  }

  /** Starts timing with nothing chosen: what it was for is said later, or never. */
  function startLoose({ mode, minutes } = {}) {
    const p = prefs();
    if (timer.state) throw new Error('현재 세션을 종료한 후 새 세션을 시작해 주세요.');
    const { id } = store.ensureLoose();
    clearBreak();
    return timer.start(id, mode || p.defaultMode, minutes ?? p.defaultMinutes);
  }
  /** The time before the break has been given a name: what goes on after it is that, too. */
  function renameBreak(from, to) {
    for (const one of [rest, pending]) if (one?.taskId === from) one.taskId = to;
  }

  function onSessionEnd(session, { completed = false } = {}) {
    const p = prefs();
    if (!session || p.breakMode === 'off' || session.seconds < 60) return;
    // What comes after an event is not for the app to say, and a class is no pomodoro.
    if (session.event) return;
    // A pomodoro that ran into overtime still counts as a finished pomodoro.
    const overtime = session.overtimeFrom || 0;
    const finished = completed || overtime > 0;
    let long = false,
      seconds;
    if (p.breakMode === 'fixed') {
      if (finished) pomodoros += 1;
      long = finished && pomodoros % p.longBreakEvery === 0;
      seconds = (long ? p.longBreakMinutes : p.breakMinutes) * 60;
    } else {
      seconds = Math.min(3600, Math.max(60, Math.round(session.seconds / p.breakRatio / 60) * 60));
    }
    pending = {
      seconds,
      long,
      taskId: session.taskId,
      mode: session.mode === 'pomo' || overtime ? 'pomo' : 'free',
      minutes: Math.round((overtime || session.targetSeconds) / 60) || p.defaultMinutes,
    };
    if (p.autoStartBreak) startBreak();
  }
  function startBreak() {
    if (!pending) return;
    rest = { ...pending, startedAt: now(), endsAt: now() + pending.seconds * 1000 };
    pending = null;
  }
  /** Puts a plan at other times. At its new time it is announced again. */
  function movePlan(id, times) {
    const plan = store.movePlan(id, times, { now: now() });
    announcedPlans.delete(plan.id);
    return plan;
  }
  /** It was moved along with others: it is announced again at its new time. */
  function forgetPlan(id) {
    announcedPlans.delete(id);
  }
  function clearBreak() {
    rest = null;
    pending = null;
  }

  function tick() {
    const p = prefs();
    if (rest && now() >= rest.endsAt) {
      const finished = rest;
      rest = null;
      notify('휴식 끝', '다시 집중할 시간이에요.');
      play('break');
      notice('휴식이 끝났어요.');
      const task = store.task(finished.taskId);
      // Resume the same task only when it can still be timed and nothing else started meanwhile.
      if (p.autoStartNext && !timer.state && task && !task.completed && !task.archived) {
        try {
          timer.start(finished.taskId, finished.mode, finished.minutes);
        } catch {
          /* the task is no longer startable */
        }
      }
      broadcast();
    }
    // A plan announces itself once when its time comes, or some minutes ahead of it, unless that
    // task is already being timed.
    if (p.planAlert >= 0)
      for (const plan of store.plansStarting(
        now() + p.planAlert * 60000 - 60000,
        now() + p.planAlert * 60000,
      )) {
        if (announcedPlans.has(plan.id)) continue;
        announcedPlans.add(plan.id);
        const task = store.task(plan.taskId);
        if (!task || task.completed || task.archived || timer.state?.taskId === plan.taskId)
          continue;
        if (store.projects().find((project) => project.id === task.projectId)?.archived) continue;
        const ahead = p.planAlert ? `${minutesText(p.planAlert)} 뒤 시작` : '';
        notify(ahead || '계획한 시간', `${task.title} · ${hhmm(plan.startAt)}–${hhmm(plan.endAt)}`);
        play('plan');
        notice(ahead ? `${ahead}이에요: ${task.title}` : `계획한 시간이에요: ${task.title}`);
      }
    // The others need no more than a look every quarter of a minute.
    if (now() - alertsTo >= 15000) announce(p);
    const day = today();
    if (grownOn !== day) {
      grownOn = day;
      if (store.growSeries(now()).length) broadcast();
    }
    const active = timer.snapshot();
    if (!active || active.status !== 'running') return;
    if (
      active.mode === 'free' &&
      !active.until &&
      p.freeCapMinutes > 0 &&
      active.elapsedSeconds >= p.freeCapMinutes * 60 &&
      cappedSession !== active.id
    ) {
      cappedSession = active.id;
      notify('상한 시간 도달', `${p.freeCapMinutes}분을 넘겼어요. 쉬어 갈 때예요.`);
      play('cap');
      notice(`자율 측정이 ${p.freeCapMinutes}분을 넘었어요.`);
    }
    // Nobody types all through a class or a meeting: on an event it goes on until that is over.
    if (p.idleMinutes > 0 && !active.until && !testing) {
      const idle = powerMonitor.getSystemIdleTime();
      if (idle >= p.idleMinutes * 60) {
        // Stop the record where the input stopped, not where it was noticed.
        timer.pauseAt(Math.max(active.event?.end || 0, now() - idle * 1000));
        notify('자동 일시정지', `${p.idleMinutes}분 동안 입력이 없어 측정을 멈췄어요.`);
        notice(
          `${p.idleMinutes}분 동안 입력이 없어 일시정지했어요. 자리 비운 시간은 기록에서 뺐어요.`,
        );
      }
    }
  }

  const minutesText = (minutes) =>
    minutes % 1440 === 0
      ? `${minutes / 1440}일`
      : minutes % 60 === 0
        ? `${minutes / 60}시간`
        : minutes > 60
          ? `${Math.floor(minutes / 60)}시간 ${minutes % 60}분`
          : `${minutes}분`;
  /** When each event of the next days is to be announced, and each deadline with an hour. */
  function alerts(p, from, to) {
    const found = [],
      put = (at, title, body, text) => {
        if (at > from && at <= to) found.push({ at, title, body, text });
      };
    const reach = 41 * 86400000;
    const events = [
      ...store.eventsBetween(from, to + reach).map((event) => ({
        key: `own:${event.id}`,
        title: event.title,
        allDay: event.allDay,
        start: event.startAt,
        end: event.endAt,
        place: event.place,
        alert: event.alert,
      })),
      ...calendarEvents(),
    ];
    // The event that is being focused on already needs no telling.
    const timed = timer.state && store.subjectOf({ id: timer.state.taskId })?.event.key;
    for (const event of events) {
      if (timed && event.key === timed && !event.allDay) continue;
      // A whole day is announced at nine, on the day or as many days before as its own setting says.
      const lead = event.alert ?? (p.eventAlert < 0 ? -1 : event.allDay ? 0 : p.eventAlert);
      if (lead < 0) continue;
      const start = event.allDay ? moment(dayOf(event.start), 9 * 60) : event.start;
      if (start - lead * 60000 <= from || start - lead * 60000 > to) continue;
      const when = event.allDay
        ? lead
          ? `${minutesText(lead)} 뒤`
          : '오늘'
        : `${hhmm(event.start)}–${hhmm(event.end)}`;
      put(
        start - lead * 60000,
        event.allDay ? `${when} 일정` : lead ? `${minutesText(lead)} 뒤 일정` : '일정 시작',
        [event.title, event.allDay ? '' : when, event.place].filter(Boolean).join(' · '),
        `${event.allDay ? when : lead ? `${minutesText(lead)} 뒤` : '지금'} 일정이 있어요: ${event.title}`,
      );
    }
    if (p.dueAlert >= 0) {
      const open = new Set(
        store
          .projects()
          .filter((project) => !project.archived)
          .map((project) => project.id),
      );
      for (const task of store.tasks()) {
        if (!task.dueTime || task.completed || task.archived || !open.has(task.projectId)) continue;
        const [h, m] = task.dueTime.split(':').map(Number);
        put(
          moment(task.dueDate, h * 60 + m) - p.dueAlert * 60000,
          p.dueAlert ? `마감 ${minutesText(p.dueAlert)} 전` : '지금 마감',
          `${task.title} · ${task.dueTime}까지`,
          p.dueAlert
            ? `마감이 ${minutesText(p.dueAlert)} 남았어요: ${task.title}`
            : `지금이 마감이에요: ${task.title}`,
        );
      }
    }
    return found.sort((a, b) => a.at - b.at);
  }
  function announce(p) {
    const to = now(),
      // Woken after hours away, only what was just missed is still worth saying.
      from = Math.max(alertsTo, to - 10 * 60000);
    alertsTo = to;
    for (const { title, body, text } of alerts(p, from, to)) {
      notify(title, body);
      play('plan');
      notice(text);
    }
  }

  function snapshot() {
    return {
      rest: rest
        ? { ...rest, remainingSeconds: Math.max(0, (rest.endsAt - now()) / 1000), serverNow: now() }
        : null,
      pendingRest: pending,
      shortcuts: SHORTCUTS,
    };
  }

  function applyPrefs() {
    if (testing) return;
    const p = prefs();
    globalShortcut.unregisterAll();
    if (p.shortcuts) {
      // A combination another app already owns simply fails to register.
      globalShortcut.register(SHORTCUTS.toggle, () => {
        if (timer.state?.status === 'running') timer.pause();
        else if (timer.state) timer.resume();
        else {
          (startBare || startLoose)();
          broadcast();
        }
      });
      globalShortcut.register(SHORTCUTS.stop, () => stopSession());
      globalShortcut.register(SHORTCUTS.widget, () => toggleWidget());
    }
    // Only an installed build may register itself; a development run would register electron.exe.
    if (app.isPackaged)
      app.setLoginItemSettings({ openAtLogin: p.openAtLogin, args: ['--hidden'] });
  }

  function writeFile(file, content) {
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, content, { flag: 'wx', mode: 0o600 });
      fs.renameSync(temporary, file);
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }
  function exportFile(file) {
    if (
      !file ||
      typeof file.name !== 'string' ||
      !EXPORT_NAME.test(file.name) ||
      typeof file.content !== 'string' ||
      Buffer.byteLength(file.content) > MAX_EXPORT
    )
      throw new Error('내보낼 파일을 확인해 주세요.');
    return file;
  }

  /** The sticker's picture as the page drew it: checked to be one before it goes anywhere. */
  function picture(bytes) {
    if (
      !(bytes instanceof Uint8Array) ||
      bytes.length > MAX_EXPORT ||
      PNG.some((byte, at) => bytes[at] !== byte)
    )
      throw new Error('스티커 이미지를 확인해 주세요.');
    return Buffer.from(bytes);
  }

  // Returns {result} for commands handled here and undefined for unknown ones.
  async function command(name, p = {}) {
    switch (name) {
      case 'timer:extend':
        return { result: timer.extend(p.minutes ?? 5) };
      case 'break:start':
        startBreak();
        return { result: null };
      case 'break:skip':
        clearBreak();
        return { result: null };
      case 'queue:order':
        store.setQueueOrder(p.ids);
        return { result: null };
      // The project list as it was arranged: the projects, and the tasks inside any of them.
      case 'order:set': {
        // Arranging by hand always wins: whatever automatic order was on gives way to this one.
        if (p.projects !== undefined) {
          store.setProjectOrder(p.projects);
          store.updatePreferences({ projectSort: 'manual' });
        }
        if (p.tasks !== undefined) {
          if (!p.tasks || typeof p.tasks !== 'object' || Array.isArray(p.tasks))
            throw new Error('업무 순서를 확인해 주세요.');
          for (const [projectId, ids] of Object.entries(p.tasks))
            store.setTaskOrder(projectId, ids);
          store.updatePreferences({ listSort: 'manual' });
        }
        return { result: null };
      }
      case 'template:save':
        return { result: store.saveTemplate(String(p.projectId || ''), p.name) };
      case 'template:apply':
        return { result: store.applyTemplate(String(p.id || ''), String(p.projectId || '')) };
      case 'task:dates':
        store.setTaskDates(p.items);
        return { result: null };
      case 'template:delete':
        store.deleteTemplate(String(p.id || ''));
        return { result: null };
      case 'queue:next':
        return { result: startNext(String(p.skip || '')) };
      case 'session:update':
        return {
          result: store.updateSession(String(p.id || ''), {
            taskId: p.taskId,
            newTask: p.newTask,
            startedAt: p.startedAt,
            endedAt: p.endedAt,
          }),
        };
      case 'task:extras': {
        const result = store.updateTaskExtras(String(p.id || ''), p);
        // Choosing a step while this task is being timed relabels the session that is running.
        if (p.activeStep !== undefined && timer.state?.taskId === result.id)
          timer.setStep(result.activeStep);
        return { result };
      }
      case 'export:save': {
        const file = exportFile(p);
        const extension = path.extname(file.name).slice(1);
        const chosen = await dialog.showSaveDialog(mainWindow(), {
          title: '통계 내보내기',
          defaultPath: path.join(app.getPath('documents'), file.name),
          filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
        });
        if (chosen.canceled || !chosen.filePath) return { result: null };
        writeFile(chosen.filePath, file.content);
        return { result: { path: chosen.filePath } };
      }
      case 'export:copy': {
        if (typeof p.text !== 'string' || Buffer.byteLength(p.text) > MAX_EXPORT)
          throw new Error('내보낼 파일을 확인해 주세요.');
        clipboard.writeText(p.text);
        return { result: null, quiet: true };
      }
      case 'sticker:save': {
        const image = picture(p.bytes);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(p.day)) throw new Error('스티커 이미지를 확인해 주세요.');
        const chosen = await dialog.showSaveDialog(mainWindow(), {
          title: '기록 스티커 저장',
          defaultPath: path.join(app.getPath('pictures'), `${brand.file}-${p.day}.png`),
          filters: [{ name: 'PNG', extensions: ['png'] }],
        });
        if (chosen.canceled || !chosen.filePath) return { result: null, quiet: true };
        writeFile(chosen.filePath, image);
        return { result: { path: chosen.filePath }, quiet: true };
      }
      case 'sticker:copy': {
        const image = new Blob([picture(p.bytes)], { type: 'image/png' });
        await clipboard.write([new ClipboardItem({ [image.type]: image })]);
        return { result: null, quiet: true };
      }
      case 'export:pickDir': {
        const chosen = await dialog.showOpenDialog(mainWindow(), {
          title: '자동 내보내기 폴더',
          properties: ['openDirectory', 'createDirectory'],
        });
        if (chosen.canceled || !chosen.filePaths.length) return { result: null };
        store.updatePreferences({ autoExportDir: chosen.filePaths[0] });
        return { result: { dir: chosen.filePaths[0] } };
      }
      case 'export:auto': {
        const dir = prefs().autoExportDir;
        if (!dir || !Array.isArray(p.files) || p.files.length > 8)
          return { result: null, quiet: true };
        // The folder may live on a drive that is unplugged; skip quietly until it is back.
        if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory())
          return { result: null, quiet: true };
        for (const file of p.files.map(exportFile)) {
          writeFile(path.join(dir, file.name), file.content);
          // Under a name the app had before, the same file would be an older copy that nothing
          // writes any more, and easy to mistake for this one.
          if (file.name.startsWith(`${brand.file}-`))
            for (const earlier of brand.before.file)
              if (earlier !== brand.file)
                fs.rmSync(path.join(dir, `${earlier}${file.name.slice(brand.file.length)}`), {
                  force: true,
                });
        }
        return { result: { dir }, quiet: true };
      }
      default:
        return undefined;
    }
  }

  return {
    prefs,
    onSessionEnd,
    startBreak,
    clearBreak,
    movePlan,
    forgetPlan,
    tick,
    snapshot,
    applyPrefs,
    nextQueued,
    startNext,
    startLoose,
    renameBreak,
    command,
    dispose: () => {
      if (!testing) globalShortcut.unregisterAll();
    },
  };
}

module.exports = { createExtras, SHORTCUTS };
