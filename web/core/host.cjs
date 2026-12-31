// The app's main process without Electron: the same commands on the same store and timer, for a
// place with no windows, tray, files or system integrations (a Web Worker, or a test).
// What changes the records is the same code (electron/data.cjs); a command that main.cjs answers
// itself and that is about more than windows or files belongs here too.
const { randomUUID } = require('node:crypto');
const { Spaces } = require('../../electron/spaces.cjs');
const { Timer } = require('../../electron/timer.cjs');
const { createExtras } = require('../../electron/extras.cjs');
const { createData, text } = require('../../electron/data.cjs');
const { withDefaults } = require('../../electron/prefs.cjs');
const brand = require('../../electron/brand.cjs');
const { writeZip, readZip } = require('./zip.cjs');
const {
  exportRecords,
  previewRecords,
  importRecords,
  validateRecords,
  MAX_BYTES,
} = require('../../electron/records.cjs');

// Commands about windows, updates, connected calendars and folders. There is nothing here to act
// on, so they do nothing rather than fail.
const DESKTOP_ONLY = /^(widget|main|update|apple|google|data):/;
/** A name that every file system takes, for the backup a workspace is written to. */
const fileName = (name) =>
  name
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 40) || 'space';

/**
 * @param {object} options
 * @param {string} options.dir the folder the workspaces are in, '' in a browser
 * @param {(store: object) => Uint8Array} [options.dump] a whole copy of a database, where
 *   electron/spaces.cjs cannot make one itself
 * @param {(file: string, data: Uint8Array) => unknown} [options.put] lays a database down
 * @param {() => Promise<unknown>} [options.room] makes room for one more database
 * @param {() => number} [options.now]
 * @param {(kind: 'state' | 'sound' | 'notice' | 'notify', value: unknown) => void} [options.emit]
 * @param {boolean} [options.keepRunning] a session keeps counting while the app is gone, instead
 *   of being paused where it was last seen running
 * @param {string} [options.version]
 * @param {(store: object) => void} [options.seed] fills a workspace nobody has used yet
 */
function createHost({
  dir,
  dump,
  put,
  room = async () => {},
  now = Date.now,
  emit = () => {},
  keepRunning = false,
  version = '',
  seed,
}) {
  const spaces = new Spaces(dir, { now }),
    { store } = spaces;
  if (dump) spaces.dump = dump;
  // The workspaces a backup has been made of since the app was opened.
  const backups = new Set();
  let timer, extras, data;
  let pendingRecordImport = null;

  if (seed && !store.getSetting('onboarded') && !store.projects().length) seed(store);

  const preferences = () => withDefaults(store.getSetting('preferences', {}));
  function snapshot() {
    const base = store.snapshot();
    return {
      ...base,
      settings: withDefaults(base.settings),
      ...extras.snapshot(),
      timer: timer.snapshot(),
      apple: {
        available: false,
        connected: false,
        lists: [],
        calendars: [],
        events: [],
        lastSync: null,
        error: null,
        busy: false,
      },
      google: {
        available: false,
        ownClient: false,
        connected: false,
        account: '',
        accounts: [],
        calendars: [],
        events: [],
        lastSync: null,
        error: null,
        waiting: false,
        busy: false,
      },
      update: {
        mode: 'none',
        status: 'idle',
        current: version,
        latest: '',
        progress: 0,
        error: '',
        url: '',
        checkedAt: 0,
      },
      widgetVisible: false,
      spaces: { current: spaces.index.current, stats: spaces.stats(), list: spaces.list() },
    };
  }
  const broadcast = () => {
    if (timer && extras) emit('state', snapshot());
  };
  const notice = (message) => emit('notice', message);
  const play = (kind) => emit('sound', kind);
  function notify(title, body) {
    if (!store.getSetting('preferences', { notifications: true }).notifications) return;
    // An in-app sound replaces the system one, so the notification itself stays quiet.
    emit('notify', { title, body, silent: preferences().sound !== 'system' });
  }
  function stopSession() {
    const session = timer.stop();
    if (session) {
      extras.onSessionEnd(session, { completed: false });
      broadcast();
    }
    return session;
  }
  /** Opens another workspace, as electron/main.cjs does: a session being timed is saved first. */
  function openSpace(id) {
    if (id === spaces.index.current) return false;
    if (!spaces.find(id)) throw new Error('워크스페이스를 찾을 수 없어요.');
    const saved = !!(timer.state && stopSession());
    extras.clearBreak();
    pendingRecordImport = null;
    spaces.open(id);
    timer.load();
    return saved;
  }
  /** What a notification begins with: the task's name, if what was timed has been given one. */
  const named = (taskId) =>
    store.isLoose(taskId) ? '' : `${store.task(taskId)?.title || '업무'} · `;
  function onOvertime(state) {
    notify(
      state.event ? '일정 끝' : '목표 시간 도달',
      `${named(state.taskId)}계속 측정하고 있어요.`,
    );
    play('complete');
    notice(
      state.event
        ? '일정이 끝났어요. 종료할 때까지 계속 측정해요.'
        : '목표 시간을 채웠어요. 종료할 때까지 계속 측정해요.',
    );
  }

  const passedTarget = keepRunning && carryOn(store, now(), preferences().overtime);
  timer = new Timer(store, {
    now,
    onChange: broadcast,
    overtime: () => preferences().overtime,
    onOvertime,
    onComplete: (session) => {
      notify(
        '집중 완료',
        `${named(session.taskId)}${Math.round(session.seconds / 60)}분 집중했어요.`,
      );
      play('complete');
      notice(
        session.event
          ? '일정이 끝나서 집중 기록을 저장했어요.'
          : '집중 시간이 끝났어요. 세션을 저장했어요.',
      );
      extras.onSessionEnd(session, { completed: true });
      broadcast();
    },
  });
  extras = createExtras({
    // Files and the clipboard belong to the page (web/bridge.ts); here every dialog is cancelled.
    app: { isPackaged: false, getPath: () => '', setLoginItemSettings() {} },
    dialog: {
      showSaveDialog: async () => ({ canceled: true }),
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    },
    clipboard: { writeText() {} },
    // A page cannot tell how long the person has been away, so it never pauses for that.
    powerMonitor: { getSystemIdleTime: () => 0 },
    globalShortcut: { register() {}, unregisterAll() {} },
    toggleWidget() {},
    mainWindow: () => null,
    store,
    timer,
    notify,
    notice,
    play,
    broadcast,
    stopSession,
    now,
  });
  data = createData({ store, timer, extras, now });
  extras.applyPrefs();
  if (timer.state?.recovered) {
    // The event it was on ended while the page was away: so did the session, then and there.
    if (keepRunning && timer.state.until && timer.state.until <= now()) {
      const session = timer.stop();
      // By the calendar and not by hand: taken up again soon, it goes on from where it was cut.
      if (timer.last) timer.last.closed = true;
      if (session.seconds >= 0.1) notice('일정이 끝나서 집중 기록을 저장했어요.');
    } else if (keepRunning) {
      timer.resume();
      mergeRestart(timer);
      if (passedTarget) onOvertime(timer.snapshot());
      timer.tick();
    } else notice('앱이 종료되기 전 세션을 일시정지 상태로 복구했어요.');
  }

  // Resolves to {result} for a command that changed something, {result, quiet} for one that did not.
  async function run(command, p) {
    let result;
    switch (command) {
      case 'snapshot':
        return { result: snapshot(), quiet: true };
      case 'timer:start':
        extras.clearBreak();
        result = timer.start(text(p.taskId), p.mode, p.minutes);
        break;
      case 'timer:pause':
        timer.pause();
        break;
      case 'timer:resume':
        timer.resume();
        break;
      case 'timer:stop':
        result = stopSession();
        break;
      case 'timer:reopen':
        extras.clearBreak();
        result = timer.reopen(text(p.id));
        break;
      case 'onboarding:done':
      case 'profile:update':
        result = store.updateProfile(p, { completeOnboarding: command === 'onboarding:done' });
        store.adoptGoal();
        break;
      case 'settings:update':
        result = store.updatePreferences(p);
        extras.applyPrefs();
        break;
      // The file itself is the page's part: it saves what this returns under the suggested name.
      case 'records:export': {
        const records = exportRecords(store);
        const stamp = new Date(now()).toLocaleDateString('sv-SE');
        return {
          result: {
            records,
            fileName: `${brand.file}-focus-${stamp}.json`,
            count: records.sessions.length,
          },
          quiet: true,
        };
      }
      // Takes the text of the file the page let the person choose.
      case 'records:preview': {
        pendingRecordImport = null;
        if (typeof p.text !== 'string' || Buffer.byteLength(p.text) > MAX_BYTES)
          throw new Error('20MB 이하의 집중 기록 파일을 선택해 주세요.');
        let records;
        try {
          records = JSON.parse(p.text);
        } catch {
          throw new Error('기록 파일을 읽을 수 없어요. 원래 앱에서 다시 내보내 주세요.');
        }
        validateRecords(records);
        const preview = previewRecords(store, records),
          token = randomUUID();
        pendingRecordImport = { token, records };
        return { result: { ...preview, token }, quiet: true };
      }
      case 'records:import':
        if (!pendingRecordImport || p.token !== pendingRecordImport.token)
          throw new Error('가져올 기록 파일을 다시 선택해 주세요.');
        result = store.step('기록 가져오기', () =>
          importRecords(store, pendingRecordImport.records, p.mappings),
        );
        pendingRecordImport = null;
        break;
      case 'records:cancel':
        pendingRecordImport = null;
        return { result: null, quiet: true };
      case 'space:open':
        result = { saved: openSpace(text(p.id, 100)) };
        break;
      case 'space:add':
        await room();
        result = spaces.begin(p, openSpace);
        break;
      case 'space:rename':
        result = spaces.rename(text(p.id, 100), p.name);
        break;
      // The file is the page's part: it saves the bytes under the suggested name.
      case 'space:export': {
        const id = text(p.id, 100),
          { name, files } = spaces.pack(id, { version }),
          stamp = new Date(now()).toLocaleDateString('sv-SE');
        const bytes = await writeZip(files);
        backups.add(id);
        return {
          result: { name, fileName: `${brand.file}-${fileName(name)}-${stamp}.zip`, bytes },
          quiet: true,
        };
      }
      case 'space:import': {
        await room();
        const files = await readZip(p.bytes).catch(() => new Map()),
          words = files.get('space.json'),
          database = files.get('space.sqlite');
        result = await spaces.take(words ? new TextDecoder().decode(words) : '', (file) =>
          put(file, database),
        );
        break;
      }
      case 'space:delete': {
        const id = text(p.id, 100);
        // The backup comes first. Only a space with nothing in it goes without one.
        if (!spaces.list().find((space) => space.id === id)?.empty && !backups.has(id))
          throw new Error('먼저 이 워크스페이스를 ZIP 파일로 내보내 주세요.');
        await spaces.remove(id);
        backups.delete(id);
        break;
      }
      case 'space:stats': {
        const chosen = spaces.setStats(p.ids);
        broadcast();
        return { result: spaces.records(chosen), quiet: true };
      }
      case 'project:send': {
        const id = text(p.id);
        result = spaces.send(id, text(p.spaceId, 100), () => {
          if (store.task(timer.state?.taskId || '')?.projectId === id) timer.stop();
        });
        break;
      }
      default: {
        if (DESKTOP_ONLY.test(command)) return { result: null, quiet: true };
        const extra = (await data.command(command, p)) || (await extras.command(command, p));
        if (!extra) throw new Error('지원하지 않는 요청이에요.');
        return extra;
      }
    }
    return { result };
  }

  return {
    snapshot,
    async command(name, payload) {
      try {
        const { result, quiet } = await run(name, payload ?? {});
        if (!quiet) broadcast();
        return result;
      } catch (error) {
        broadcast();
        throw new Error(error.message);
      }
    },
    /** Once a second, and whenever the app comes back into view. */
    tick() {
      timer.tick();
      extras.tick();
    },
    close() {
      extras.dispose();
      if (!keepRunning && timer.state) timer.pause();
      spaces.close();
    },
  };
}

// The timer pauses a session it finds running where it was last seen, its heartbeat. Moving the
// heartbeat to now makes that the present, so nothing is cut off. Returns whether a pomodoro went
// past its target meanwhile and is to keep counting as a free session, as Timer.tick would have
// made it had the app been there: closing it as it was would drop everything after the target.
function carryOn(store, at, overtime) {
  const saved = store.getSetting('activeTimer');
  if (saved?.status !== 'running') return false;
  const past = saved.segments.reduce((sum, part) => sum + (part.end - part.start) / 1000, 0);
  // An event that ended while the app was away ended there: nobody was looking to go on past it
  // (as Timer.tick has it for a computer that slept through the end).
  const over = !!saved.until && at >= saved.until,
    passed =
      overtime &&
      !over &&
      saved.mode === 'pomo' &&
      past + (at - saved.segmentStart) / 1000 >= saved.targetSeconds;
  store.setSetting('activeTimer', {
    ...saved,
    ...(passed ? { mode: 'free', targetSeconds: 0, overtimeFrom: saved.targetSeconds } : {}),
    lastHeartbeat: at,
  });
  return passed;
}
// Coming back is not a pause: the part closed on the way in and the one just opened are one.
// Otherwise a session would gain a segment with every reload, and records allow only so many.
function mergeRestart(timer) {
  const { segments, segmentStart } = timer.state;
  if (segments.at(-1)?.end !== segmentStart) return;
  timer.state.segmentStart = segments.pop().start;
  timer.persist();
}

module.exports = { createHost };
