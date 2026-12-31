const {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  nativeImage,
  Notification,
  powerMonitor,
  screen,
  shell,
  dialog,
  globalShortcut,
  clipboard,
  ClipboardItem,
  nativeTheme,
  safeStorage,
  net,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { Spaces } = require('./spaces.cjs');
const { Timer } = require('./timer.cjs');
const { atHand, EARLY } = require('./at-hand.mjs');
const { AppleBridge } = require('./apple.cjs');
const { GoogleAccounts } = require('./google-accounts.cjs');
const { Updater } = require('./updater.cjs');
const { spawn } = require('node:child_process');
const {
  exportRecords,
  previewRecords,
  importRecords,
  validateRecords,
  MAX_BYTES,
} = require('./records.cjs');
const { createExtras } = require('./extras.cjs');
const { createData, text } = require('./data.cjs');
const { withDefaults } = require('./prefs.cjs');
const { createFold, inside } = require('./mini.cjs');
const brand = require('./brand.cjs');
const { adopt, sweep } = require('./adopt.cjs');
const { repoint } = require('./shortcuts.cjs');
app.setName(brand.name);
// Windows goes by this for the taskbar button, pins and starting at login. Electron would make
// it up from the name; it is given so that it stays the same when the name changes.
if (process.platform === 'win32') app.setAppUserModelId(brand.id);
const testing = !!process.env.FOCUSDESK_TEST;
// The rename test starts the app on a folder of its own in place of the system's one.
if (testing && process.env.ARCHIVE_APP_DATA) app.setPath('appData', process.env.ARCHIVE_APP_DATA);
// The public app uses a separate data directory from the personal build.
app.setPath('userData', path.join(app.getPath('appData'), brand.data));
if (process.env.FOCUSDESK_DATA_DIR) app.setPath('userData', process.env.FOCUSDESK_DATA_DIR);
// macOS keeps its menu-bar timer and the EventKit bridge. Windows (and Linux)
// get native caption buttons, a tray icon and no Apple integration.
const isMac = process.platform === 'darwin';
const iconFile = path.join(
  __dirname,
  '..',
  'assets',
  process.platform === 'win32' ? 'archive.ico' : 'archive.png',
);
const appleOn = () => isMac && !!store.getSetting('preferences', {}).appleEnabled;
let spaces,
  store,
  timer,
  apple,
  google,
  updater,
  extras,
  data,
  mainWindow,
  widget,
  tray,
  quitting = false,
  tickHandle,
  syncHandle;
// Started at login: stay in the tray until the user opens the window.
let startHidden = process.argv.includes('--hidden');
let pendingRecordImport = null;
// Spaces that were written to a backup file since the app started, and where: a space can only
// be deleted once its backup is there.
const backups = new Map();
/**
 * Records kept under an earlier name of the app come along the first time this name starts. If
 * they cannot be brought over the app closes instead of opening empty, which would look like
 * everything was lost; they are still where they were, and the next start tries again.
 */
function carryOver() {
  if (process.env.FOCUSDESK_DATA_DIR) return true;
  try {
    adopt({ root: app.getPath('appData'), to: brand.data, from: brand.before.data });
    return true;
  } catch (error) {
    dialog.showErrorBox(
      brand.name,
      `예전 기록을 새 폴더로 가져오지 못해 앱을 닫아요. 기록은 원래 폴더에 그대로 있어요. 잠시 뒤 다시 실행해 주세요.\n\n${error?.message || error}`,
    );
    return false;
  }
}
if (!app.requestSingleInstanceLock()) app.quit();
else if (!carryOver()) app.exit(1);
else {
  app.on('second-instance', (_event, argv) => {
    showMain();
    if (argv.includes('--show-widget')) showWidget();
  });
  app
    .whenReady()
    .then(() => {
      fs.mkdirSync(app.getPath('userData'), { recursive: true });
      // The records are kept in spaces; `store` is always the one that is open.
      spaces = new Spaces(app.getPath('userData'));
      store = spaces.store;
      apple = new AppleBridge(store, app.getAppPath());
      google = new GoogleAccounts(store, {
        userData: app.getPath('userData'),
        appPath: app.getAppPath(),
        safeStorage,
        testing,
        onChange: () => broadcast(),
        // Through the extras, so that a plan moved in Google is announced at its new time.
        movePlan: (id, times) => extras.movePlan(id, times),
        // Tests have no browser: they follow Google's redirect back to the app themselves.
        open: (url) =>
          testing && process.env.ARCHIVE_GOOGLE_BASE
            ? fetch(url).then(() => undefined)
            : shell.openExternal(url),
      });
      // Updates: downloaded and applied on Windows, announced on macOS. Development runs and tests
      // never ask GitHub; tests point it at a fake one.
      const fakeUpdates = testing ? process.env.ARCHIVE_UPDATE_BASE : '';
      const updatePlatform = (testing && process.env.ARCHIVE_UPDATE_PLATFORM) || process.platform;
      updater = new Updater({
        version: app.getVersion(),
        userData: app.getPath('userData'),
        target: (testing && process.env.ARCHIVE_UPDATE_TARGET) || path.dirname(process.execPath),
        // The program as it is installed. It is this version's own name unless the person has
        // renamed the file, and then it is that file the update has to replace.
        program:
          app.isPackaged && !testing
            ? path.basename(process.execPath, path.extname(process.execPath))
            : brand.program,
        mode:
          !app.isPackaged && !fakeUpdates
            ? 'none'
            : updatePlatform === 'win32'
              ? 'auto'
              : updatePlatform === 'darwin'
                ? 'manual'
                : 'none',
        base: fakeUpdates || undefined,
        fetch: testing ? globalThis.fetch : (url, options) => net.fetch(url, options),
        spawn: testing ? null : spawn,
        onChange: () => broadcast(),
      });
      timer = new Timer(store, {
        onChange: broadcast,
        overtime: () => !!extras?.prefs().overtime,
        onOvertime: (state) => {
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
        },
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
          extras?.onSessionEnd(session, { completed: true });
          broadcast();
        },
      });
      extras = createExtras({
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
        startBare: () => startBare(),
        toggleWidget: () => (widget && !widget.isDestroyed() ? widget.close() : showWidget()),
        mainWindow: () => mainWindow,
        calendarEvents: () => google.upcoming(),
        testing,
      });
      data = createData({ store, timer, extras });
      applyAppearance();
      nativeTheme.on('updated', syncChrome);
      setupIPC();
      createMain();
      createTray();
      extras.applyPrefs();
      // Pinned icons and shortcuts to the program's earlier name go on opening the app.
      if (process.platform === 'win32' && app.isPackaged && !testing)
        repoint({
          shell,
          program: process.execPath,
          earlier: brand.before.program,
          appData: app.getPath('appData'),
          desktop: app.getPath('desktop'),
        });
      // What an earlier name of the app had downloaded is cleared once the helper that put this
      // version in place has had time to close.
      if (!process.env.FOCUSDESK_DATA_DIR)
        setTimeout(
          () => sweep({ root: app.getPath('appData'), to: brand.data, from: brand.before.data }),
          5000,
        ).unref();
      if (process.argv.includes('--show-widget')) showWidget();
      if (appleOn())
        apple
          .sync()
          .then(broadcast)
          .catch(() => broadcast());
      syncGoogle(true);
      // A quarter of a minute after starting, then every six hours.
      if (!testing) {
        const look = () => {
          if (withDefaults(store.getSetting('preferences', {})).autoUpdate) void updater.check();
        };
        setTimeout(look, 15000);
        setInterval(look, 6 * 60 * 60 * 1000);
      }
      if (timer.state?.recovered) notice('앱이 종료되기 전 세션을 일시정지 상태로 복구했어요.');
      tickHandle = setInterval(() => {
        timer.tick();
        extras.tick();
        updateTray();
        updateTaskbar();
        checkDue();
      }, 1000);
      syncHandle = setInterval(() => {
        if (appleOn())
          apple
            .sync()
            .then(broadcast)
            .catch(() => broadcast());
        syncGoogle();
      }, 60000);
      powerMonitor.on('suspend', () => {
        // A class goes on while the computer sleeps in a bag, as it does while nobody types: the
        // focus on an event ends when the event does (timer.cjs closes it there on waking).
        if (timer.state?.status === 'running' && timer.state.until > Date.now()) return;
        timer.pause();
        notice(
          isMac
            ? 'Mac이 잠자기에 들어가 세션을 일시정지했어요.'
            : 'PC가 절전 모드에 들어가 세션을 일시정지했어요.',
        );
      });
      app.on('activate', showMain);
    })
    .catch((error) => {
      console.error(error);
      app.quit();
    });
}
// The layout folds down to a single column, so the window may be made narrow enough to sit
// beside another app.
const MIN_SIZE = { width: 360, height: 420 };
// The workspace is light or dark as chosen in settings, or as the system is: ink for the caption
// buttons, paper behind the page. ARCHIVE_THEME=light or dark wins, e.g. for taking pictures of both.
const ink = () => (nativeTheme.shouldUseDarkColors ? '#adadab' : '#666664');
const paper = () => (nativeTheme.shouldUseDarkColors ? '#1d1d1d' : '#ffffff');
// The strip along the top that moves the window; the caption buttons sit in it.
const STRIP = 32;
function applyAppearance() {
  const forced = process.env.ARCHIVE_THEME;
  // Every window's page follows this, the mini timer's too.
  nativeTheme.themeSource = ['light', 'dark'].includes(forced)
    ? forced
    : withDefaults(store.getSetting('preferences', {})).theme;
  syncChrome();
}
function syncChrome() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBackgroundColor(paper());
    if (!isMac)
      mainWindow.setTitleBarOverlay({ color: '#00000000', symbolColor: ink(), height: strip() });
  }
}
/** How large the main window is drawn, as chosen in the settings: 1 for as it was designed. */
const drawn = () => withDefaults(store.getSetting('preferences', {})).textSize / 100;
/** The strip the window is dragged by; Windows' own buttons sit in it, so they keep its height. */
const strip = () => Math.round(STRIP * drawn());
function applySize() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.setZoomFactor(drawn());
  syncChrome();
}
function snapshot() {
  const base = store.snapshot();
  return {
    ...base,
    settings: withDefaults(base.settings),
    ...(extras ? extras.snapshot() : {}),
    timer: timer.snapshot(),
    endedByEvent: timer.endedByEvent,
    apple: { ...apple.state, busy: apple.busy },
    google: google.publicState(),
    update: updater.publicState(),
    widgetVisible: !!widget && !widget.isDestroyed() && widget.isVisible(),
    spaces: { current: spaces.index.current, stats: spaces.stats(), list: spaces.list() },
  };
}
// Google Calendar is read every five minutes, and at once after a change made in the app.
function syncGoogle(force = false, minAge) {
  if (google?.enabled())
    google
      .sync({ force, minAge })
      .then(copyAhead)
      .then(renewEvents)
      .then(broadcast)
      .catch(() => broadcast());
}
/** The connected calendars' events, by the names their subjects have (electron/subjects.cjs). */
const connectedEvents = () => [
  ...(google.enabled() ? google.publicState().events : []),
  ...(appleOn() ? apple.state.events || [] : []).map((event) => ({
    ...event,
    key: `apple:${event.id}`,
  })),
];
/**
 * After the calendars were read: the focus on their events goes by what they are called now, and
 * the one being timed ends when it now ends.
 */
function renewEvents() {
  const events = connectedEvents(),
    on = timer.state?.event,
    now = on && events.find((event) => event.id === on.id);
  store.renewSubjects(events);
  if (now && !now.allDay && (now.start !== on.start || now.end !== on.end))
    timer.aim({ event: { id: now.id, start: now.start, end: now.end } });
}
/**
 * What is kept here about an event of Google's follows a change to it: `before` and `event` are
 * how it was and is, `from` the moment from which it is the new one, where it was cut in two.
 */
function followGoogle({ before, event, from }, { projectId } = {}) {
  if (!event?.key) return;
  if (before?.key && before.key !== event.key) {
    const moved = store.splitSubject(before.key, event, from ? { after: from } : {});
    if (moved && timer.state?.taskId === moved.from && timer.state.startedAt >= (from || 0))
      timer.aim({ taskId: moved.to });
  } else {
    const subject = store.subjectOf({ key: event.key });
    if (subject && before && !before.repeats) store.renewSubject(subject, event);
  }
  if (projectId !== undefined && (projectId || store.subjectOf({ key: event.key })))
    store.setSubject(store.ensureSubject(event).id, { projectId });
  const on = timer.state?.event;
  if (on && before && on.id === before.id && !event.allDay)
    timer.aim({ event: { id: event.id, start: event.start, end: event.end } });
}
// How far ahead the times of a repeating plan are copied into Google Calendar; the rest follow as
// the days go by.
const COPY_DAYS = 30;
let copying = null;
async function copyAhead() {
  if (copying || !google.enabled()) return copying;
  const wanted = new Set(
      store
        .allSeries()
        .filter((series) => series.google)
        .map((series) => series.id),
    ),
    now = Date.now();
  const due = store
    .plans()
    .filter(
      (plan) =>
        wanted.has(plan.seriesId) &&
        !plan.googleEventId &&
        plan.endAt > now &&
        plan.startAt < now + COPY_DAYS * 86400000,
    );
  if (!due.length) return undefined;
  copying = (async () => {
    for (const { id } of due) {
      if (!store.plan(id)) continue;
      const { googleError, googleLater } = await google.carryPlan(id);
      if (googleError) notice(`Google 캘린더에 계획을 넣지 못했어요. ${googleError}`);
      if (googleError || googleLater) break;
    }
  })().finally(() => (copying = null));
  return copying;
}
/** What is to be held against what a command makes of the plans, for their copies in Google. */
const planned = () =>
  google.enabled()
    ? {
        plans: new Map(store.plans().map((plan) => [plan.id, plan])),
        titles: new Map(store.tasks().map((task) => [task.id, task.title])),
      }
    : null;
/**
 * Brings the copies of the plans in Google Calendar to what a command, or taking one back, has
 * made of the plans here. Resolves to what became of it, for one or two; more go on by themselves.
 */
async function settlePlans(before, copyNew = false) {
  if (!before) return {};
  const after = store.plans(),
    there = new Set(after.map((plan) => plan.id)),
    owed = google.owed().plans,
    near = Date.now() + COPY_DAYS * 86400000,
    jobs = [];
  for (const plan of before.plans.values())
    if (!there.has(plan.id) && plan.googleEventId) jobs.push(() => google.forgetPlan(plan));
  for (const plan of after) {
    const old = before.plans.get(plan.id);
    const moved =
      !old ||
      old.startAt !== plan.startAt ||
      old.endAt !== plan.endAt ||
      old.taskId !== plan.taskId;
    if (moved && (plan.googleEventId || owed[plan.id] || (copyNew && !old && plan.startAt < near)))
      jobs.push(() => google.carryPlan(plan.id));
  }
  for (const task of store.tasks()) {
    const title = before.titles.get(task.id);
    // The copies of its plans go by its name.
    if (title !== undefined && title !== task.title) jobs.push(() => google.renamePlans(task.id));
  }
  if (!jobs.length) return {};
  const run = async () => {
    let told = {};
    for (const job of jobs) {
      const answer = await job();
      if (answer.googleError || answer.googleLater) told = answer;
    }
    syncGoogle(true);
    return told;
  };
  if (jobs.length <= 2) return run();
  void run()
    .then(({ googleError }) => {
      if (googleError) notice(`Google 캘린더에 다 반영하지 못했어요. ${googleError}`);
    })
    .catch(() => {});
  return {};
}
/** Puts an event into another calendar: the app's own (''), or one of Google's. */
async function carryEvent(id, calendarId) {
  const [kind, rest] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)],
    before = kind === 'google' ? google.event(id) : null;
  if (kind === 'google' && calendarId) {
    const made = await google.moveEvent(id, calendarId);
    followGoogle({ before, event: made.event });
    return made;
  }
  if (kind === 'google') {
    const { skips, ...whole } = await google.wholeOf(id);
    // No step of the journal: taken back here alone, the event would be in both places or neither.
    const event = store.addEvent(whole);
    if (skips.length) store.writeEvent({ ...event, skips });
    google.deleteEvent({ id, scope: 'all', notify: false });
    if (before) store.splitSubject(before.key, store.subjectInput(event));
    return { event: { id: `own:${event.id}` } };
  }
  const own = store.event(rest.split('@')[0]);
  if (!own) throw new Error('일정을 찾을 수 없어요.');
  const made = await google.createEvent(
    {
      ...own,
      start: own.allDay ? own.startDay : own.startAt,
      end: own.allDay ? own.endDay : own.endAt,
      calendarId,
    },
    { skips: own.skips },
  );
  store.splitSubject(`own:${own.id}`, made.event);
  const rows = store.rowsOf({ events: [own.id] });
  store.dropRows(rows);
  store.journal.lose(rows);
  return made;
}
function broadcast() {
  if (!store || !timer) return;
  const state = snapshot();
  for (const win of BrowserWindow.getAllWindows())
    if (!win.isDestroyed()) win.webContents.send('focusdesk:state', state);
  updateTray();
  updateTaskbar();
}
// How far the session has come, under the app's icon in the taskbar: it can be read there while
// another app is in front. A session without an aim has nothing to show there.
let barShown = '';
function updateTaskbar() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const t = timer.snapshot(),
    share = t?.targetSeconds > 0 ? Math.min(1, t.elapsedSeconds / t.targetSeconds) : -1,
    mode = t?.status === 'paused' ? 'paused' : 'normal',
    step = `${mode} ${Math.round(share * 200)}`;
  if (step === barShown) return;
  barShown = step;
  mainWindow.setProgressBar(share, { mode });
}
function notice(message) {
  for (const win of BrowserWindow.getAllWindows())
    if (!win.isDestroyed()) win.webContents.send('focusdesk:notice', message);
}
function notify(title, body) {
  if (testing || !store.getSetting('preferences', { notifications: true }).notifications) return;
  // An in-app sound replaces the system one, so the notification itself stays quiet.
  const quiet = withDefaults(store.getSetting('preferences', {})).sound !== 'system';
  // Windows toasts need a Start Menu shortcut that a portable ZIP does not have; tray balloons do not.
  // A failed balloon must not break the timer tick that raised it, so fall back to a toast.
  if (process.platform === 'win32' && tray && !tray.isDestroyed()) {
    try {
      tray.displayBalloon({
        iconType: 'custom',
        icon: iconFile,
        title,
        content: body,
        noSound: quiet,
      });
      return;
    } catch (error) {
      console.error(error);
    }
  }
  if (Notification.isSupported()) new Notification({ title, body, silent: quiet }).show();
}
/** What a notification begins with: the task's name, if what was timed has been given one. */
const named = (taskId) =>
  store.isLoose(taskId) ? '' : `${store.task(taskId)?.title || '업무'} · `;
// The main window plays the chosen in-app sound; it keeps running while hidden in the tray.
function play(kind) {
  if (testing || !mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('focusdesk:sound', kind);
}
// Ending a session by hand can earn a break, exactly like a finished pomodoro.
function stopSession() {
  const session = timer.stop();
  if (session) {
    extras?.onSessionEnd(session, { completed: false });
    broadcast();
  }
  return session;
}
/**
 * Opens another space. A session being timed belongs to the space it was started in, so it is
 * saved there first, as it is when another task is chosen. Returns whether one was saved.
 */
function openSpace(id) {
  if (id === spaces.index.current) return false;
  if (!spaces.find(id)) throw new Error('워크스페이스를 찾을 수 없어요.');
  // What Apple's reminders bring in belongs to the space the sync began in.
  if (apple.busy)
    throw new Error('미리알림을 맞추는 중이에요. 끝난 뒤에 워크스페이스를 바꿔 주세요.');
  const saved = !!(timer.state && stopSession());
  extras.clearBreak();
  pendingRecordImport = null;
  spaces.open(id);
  timer.load();
  // Apple's lists and calendars are tied to a space; one that has none shows none.
  if (appleOn())
    apple
      .sync()
      .then(broadcast)
      .catch(() => broadcast());
  else apple.state = { ...apple.state, events: [], lastSync: null, error: null };
  return saved;
}
/** A name that every file system takes, for the backup a space is written to. */
const fileName = (name) =>
  name
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 40) || 'space';
function load(win, isWidget = false) {
  const dev = process.env.FOCUSDESK_DEV_URL;
  if (dev) win.loadURL(dev + (isWidget ? '?widget=1' : ''));
  else
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
      query: isWidget ? { widget: '1' } : {},
    });
}
function secure(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('did-finish-load', () => {
    broadcast();
  });
}
function createMain() {
  // Scaled Windows laptops can have a work area smaller than the macOS default size.
  const area = screen.getPrimaryDisplay().workAreaSize;
  const frame = isMac
    ? {
        width: 1440,
        height: 960,
        minWidth: MIN_SIZE.width,
        minHeight: MIN_SIZE.height,
        titleBarStyle: 'hiddenInset',
        trafficLightPosition: { x: 20, y: 20 },
      }
    : {
        width: Math.min(1440, area.width),
        height: Math.min(960, area.height),
        minWidth: Math.min(MIN_SIZE.width, area.width),
        minHeight: Math.min(MIN_SIZE.height, area.height),
        titleBarStyle: 'hidden',
        titleBarOverlay: { color: '#00000000', symbolColor: ink(), height: strip() },
        icon: iconFile,
      };
  // Reopen where the window was left, unless that monitor is gone.
  const saved = store.getSetting('windowBounds');
  const restored =
    saved &&
    screen
      .getAllDisplays()
      .some(
        (d) =>
          saved.x >= d.workArea.x - 20 &&
          saved.y >= d.workArea.y - 20 &&
          saved.x + saved.width <= d.workArea.x + d.workArea.width + 20 &&
          saved.y + saved.height <= d.workArea.y + d.workArea.height + 20,
      )
      ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height }
      : {};
  barShown = '';
  mainWindow = new BrowserWindow({
    ...frame,
    ...restored,
    show: false,
    title: brand.name,
    backgroundColor: paper(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  secure(mainWindow);
  // By itself: the mini timer is the same page and is as large as its window.
  mainWindow.webContents.setZoomMode('isolated');
  mainWindow.webContents.on('dom-ready', applySize);
  load(mainWindow);
  mainWindow.once('ready-to-show', () => {
    if (!startHidden) mainWindow.show();
    startHidden = false;
  });
  // Coming back to the app after a minute or more brings Google Calendar up to date.
  mainWindow.on('focus', () => syncGoogle(false, 60000));
  mainWindow.on('close', (event) => {
    if (!mainWindow.isMinimized()) store.setSetting('windowBounds', mainWindow.getNormalBounds());
    if (!quitting) {
      event.preventDefault();
      mainWindow.hide();
      if (timer.state) showWidget();
    }
  });
}
function showMain() {
  if (!mainWindow || mainWindow.isDestroyed()) createMain();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}
// Menus opened from the mini timer. Tests read the last one instead of a native pop-up.
let lastWidgetMenu = [];
const menuText = (value, length = 40) => {
  const short = value.length > length ? `${value.slice(0, length - 1)}…` : value;
  // Windows reads '&' in a menu label as a keyboard hint; doubled it shows as itself.
  return isMac ? short : short.replace(/&/g, '&&');
};
function popupWidgetMenu(template) {
  if (!widget || widget.isDestroyed()) return;
  const flat = (items) =>
    items.map((item) =>
      item.type === 'separator'
        ? '—'
        : item.submenu
          ? { label: item.label, items: flat(item.submenu) }
          : `${item.checked ? '✓ ' : ''}${item.label}${item.enabled === false ? ' (안내)' : ''}`,
    );
  lastWidgetMenu = flat(template);
  if (testing) return;
  // The pointer leaves the bar for the menu: the bar waits for the menu to close.
  fold.hold('menu', true);
  Menu.buildFromTemplate(template).popup({
    window: widget,
    callback: () => fold.hold('menu', false),
  });
}
const widgetHint = () =>
  timer.snapshot() ? '고르면 지금 세션을 저장하고 바로 시작해요' : '고르면 바로 시작해요';
/** A project's open tasks, in the order the list shows them, each starting the timer. */
function widgetTasks(projectId) {
  const active = timer.snapshot();
  const tasks = store
    .tasks()
    .filter((task) => task.projectId === projectId && !task.archived && !task.completed)
    .sort((a, b) => a.position - b.position);
  return tasks.length
    ? tasks.map((task) => ({
        label: menuText(task.title),
        type: 'radio',
        checked: active?.taskId === task.id,
        click: () => {
          try {
            widgetStart(task.id);
          } catch (error) {
            notice(error.message);
          }
        },
      }))
    : [{ label: '남은 업무가 없어요', enabled: false }];
}
/**
 * The events with hours that are on or still to come, the first of them first: those of today,
 * or as far ahead as `until`.
 */
function eventsAhead(until) {
  const now = Date.now(),
    midnight = until || new Date(now).setHours(24, 0, 0, 0);
  return [
    ...store.eventsBetween(now, midnight).map((event) => ({
      ...store.subjectInput(event),
      id: `own:${event.id}${event.repeat ? `@${event.startDay}` : ''}`,
      start: event.startAt,
      end: event.endAt,
      allDay: event.allDay,
    })),
    ...connectedEvents().filter(
      (event) => !event.planId && event.end > now && event.start < midnight,
    ),
  ]
    .filter((event) => !event.allDay)
    .sort((a, b) => a.start - b.start);
}
/**
 * The event the timer is ready for with nothing chosen (at-hand.mjs), as the main window's bar
 * says it: the tray, the shortcut and the mini timer begin the same thing the bar would.
 */
const eventAtHand = () =>
  // By the clock and not by the day: a class at midnight is at hand ten minutes before it.
  atHand(eventsAhead(Date.now() + EARLY + 1), Date.now(), (event) => store.eventLetGo(event));
/** Begins timing with nothing chosen: the event that is on, or time without a name. */
function startBare() {
  if (timer.state) throw new Error('현재 세션을 종료한 후 새 세션을 시작해 주세요.');
  const event = eventAtHand();
  if (!event) return extras.startLoose();
  try {
    const subject = store.ensureSubject(event);
    extras.clearBreak();
    return timer.start(subject.id, 'free', undefined, {
      event: { id: event.id, start: event.start, end: event.end },
    });
  } catch {
    // What the event is kept under cannot be timed, its project put away say. The press came
    // from the tray or a key, with nowhere to say so: the time is taken without a name.
    return extras.startLoose();
  }
}
/** Each of them starting the timer too. */
function widgetEvents() {
  const clock = (time) =>
    new Date(time).toLocaleTimeString('ko-KR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  return eventsAhead()
    .slice(0, 20)
    .map((event) => ({
      label: menuText(`${clock(event.start)} ${event.title}`),
      type: 'radio',
      checked: !!timer.state && store.subjectOf({ key: event.key })?.id === timer.state.taskId,
      click: () => {
        try {
          if (timer.state) {
            if (store.subjectOf({ key: event.key })?.id === timer.state.taskId) return;
            stopSession();
          }
          void data.command('timer:event', { event }).then(broadcast);
        } catch (error) {
          notice(error.message);
        }
      },
    }));
}
function widgetProjects() {
  const active = store.task(timer.snapshot()?.taskId || ''),
    events = widgetEvents();
  const projects = store
    .projects()
    .filter(
      (project) =>
        !project.archived &&
        (!project.isInbox || store.tasks().some((task) => task.projectId === project.id)),
    );
  return [
    ...(events.length ? [{ label: '오늘 일정', submenu: events }, { type: 'separator' }] : []),
    ...(projects.length
      ? projects.map((project) => ({
          label: `${active?.projectId === project.id ? '● ' : ''}${menuText(project.isInbox ? '미분류' : project.name)}`,
          submenu: widgetTasks(project.id),
        }))
      : [{ label: '프로젝트가 없어요. 메인 창에서 만들어 주세요.', enabled: false }]),
  ];
}
/**
 * Pauses the session, goes on with it, or begins one with nothing chosen where there is none: the
 * event that is on, by its name, or time without one.
 */
function playItem(state) {
  const event = state ? null : eventAtHand();
  return {
    label: state
      ? state.status === 'running'
        ? '일시정지'
        : '계속하기'
      : event
        ? menuText(`${event.title} 시작`)
        : '바로 시작',
    click: () => {
      if (timer.state?.status === 'running') timer.pause();
      else if (timer.state) timer.resume();
      else {
        startBare();
        broadcast();
      }
    },
  };
}
/**
 * Starts timing a task from the mini timer. A session already running is saved first and the
 * new one keeps its way of measuring; otherwise the defaults from settings apply.
 */
function widgetStart(taskId) {
  const active = timer.snapshot();
  if (active?.taskId === taskId) return active;
  const prefs = withDefaults(store.getSetting('preferences', {}));
  const mode = active ? active.mode : prefs.defaultMode,
    minutes =
      active?.mode === 'pomo' ? Math.round(active.targetSeconds / 60) : prefs.defaultMinutes;
  if (active) stopSession();
  extras.clearBreak();
  const result = timer.start(taskId, mode, minutes);
  broadcast();
  return result;
}
/**
 * Keeps the mini timer above other windows. Windows needs the highest topmost level and a nudge
 * back to the top of that band; macOS floats it above ordinary windows, below menus.
 */
function keepOnTop() {
  if (!widget || widget.isDestroyed()) return;
  widget.setAlwaysOnTop(true, isMac ? 'floating' : 'screen-saver');
  if (!isMac && widget.isVisible()) widget.moveTop();
}
/**
 * The Windows taskbar is topmost too and comes up over anything when it is clicked, without the
 * mini timer ever losing focus. While the timer reaches over the taskbar or a screen's edge it
 * takes its place back every second; inside the usable area nothing needs doing.
 */
let topGuard = null;
function guardTop() {
  clearInterval(topGuard);
  topGuard = null;
  if (isMac) return;
  topGuard = setInterval(() => {
    if (!widget || widget.isDestroyed()) {
      clearInterval(topGuard);
      topGuard = null;
      return;
    }
    if (!widget.isVisible()) return;
    const bounds = widget.getBounds(),
      area = screen.getDisplayMatching(bounds).workArea;
    if (
      bounds.x < area.x ||
      bounds.y < area.y ||
      bounds.x + bounds.width > area.x + area.width ||
      bounds.y + bounds.height > area.y + area.height
    )
      widget.moveTop();
  }, 1000);
}
// The mini timer is a bar, 320 × 40 as it was designed. Any edge or corner drags it to another
// size: its height sets how big everything in it is drawn, extra width goes to the task's name.
const WIDGET = { width: 320, height: 40 },
  // Never drawn smaller than it was designed: only a little shorter along its length.
  WIDGET_MIN = { width: 288, height: 40 },
  WIDGET_MAX = { width: 1440, height: 120 },
  // The bar's parts need this much width for each unit of height, and gain nothing past the other.
  WIDGET_NARROWEST = 7.2,
  WIDGET_WIDEST = 16,
  // Pushed past a screen's edge, this much of it stays on the screen so it can be pulled back.
  WIDGET_VISIBLE = 48;
const clampSize = (value, min, max) => Math.round(Math.min(max, Math.max(min, value)));
/** A size the bar can be drawn at: tall enough to read, and long enough for its height. */
function widgetSize(width, height) {
  const tall = clampSize(height, WIDGET_MIN.height, WIDGET_MAX.height);
  return {
    width: clampSize(
      width,
      Math.max(WIDGET_MIN.width, tall * WIDGET_NARROWEST),
      Math.min(WIDGET_MAX.width, tall * WIDGET_WIDEST),
    ),
    height: tall,
  };
}
/** Keeps a part of the mini timer on the screen it is mostly on; the rest may hang off. */
function reachable(bounds) {
  const area = screen.getDisplayMatching(bounds).bounds;
  return {
    ...bounds,
    x: Math.min(
      Math.max(bounds.x, area.x - bounds.width + WIDGET_VISIBLE),
      area.x + area.width - WIDGET_VISIBLE,
    ),
    // The top stays on the screen: that is where it is picked up again.
    y: Math.min(Math.max(bounds.y, area.y), area.y + area.height - WIDGET_VISIBLE),
  };
}
/**
 * The size kept from last time. Sizes of the earlier mini timer, which had another shape, are
 * kept under another name and are not read: the bar starts at the size it was designed at.
 */
function savedWidgetSize() {
  const saved = store.getSetting('miniBounds');
  if (saved && Number.isFinite(saved.width) && Number.isFinite(saved.height))
    return widgetSize(saved.width, saved.height);
  return { ...WIDGET };
}
/**
 * Folding. While the pointer is away only the bar's left end is drawn: a mark, 42 wide for every
 * 40 of height. The window keeps its size and place, so nothing jumps when the bar opens under
 * the pointer; folded, it lets clicks through to whatever is under its see-through part.
 */
const MARK = 42 / 40,
  // Around the mark the window takes clicks again a little before the pointer arrives.
  MARK_REACH = 12,
  LOOK_MS = 50;
const fold = createFold();
let looking = null,
  clickThrough = false,
  // Tests put the pointer where they need it; until they do, nothing folds under them.
  testPointer = null;
const pointer = () => (testing ? testPointer : screen.getCursorScreenPoint());
const foldingOn = () => withDefaults(store.getSetting('preferences', {})).miniFold;
/** Where the mark is drawn for a bar: its left end, or the screen's edge if that end hangs off. */
function markOf(bounds) {
  const width = Math.round(bounds.height * MARK),
    area = screen.getDisplayMatching(bounds).bounds;
  return {
    x: Math.min(Math.max(bounds.x, area.x), bounds.x + bounds.width - width),
    y: bounds.y,
    width,
    height: bounds.height,
  };
}
/** Tells the mini timer's page what to draw: the bar, or the mark and how far along the bar. */
function drawFold() {
  if (!widget || widget.isDestroyed()) return;
  const bounds = widget.getBounds();
  widget.webContents.send(
    'focusdesk:fold',
    fold.open ? null : { shift: markOf(bounds).x - bounds.x },
  );
}
/** Opens the bar now and keeps it for a moment: it has just appeared, or was asked for. */
function greetWidget() {
  fold.greet();
  drawFold();
  lookAtPointer();
}
function lookAtPointer() {
  if (!widget || widget.isDestroyed()) return;
  const point = pointer(),
    bounds = widget.getBounds(),
    mark = markOf(bounds);
  if (widget.isVisible() && fold.look(point, bounds, mark)) drawFold();
  const through = !fold.open && !fold.folding && !inside(mark, point, MARK_REACH);
  if (through === clickThrough) return;
  clickThrough = through;
  widget.setIgnoreMouseEvents(through);
}
function watchPointer() {
  clearInterval(looking);
  clickThrough = false;
  fold.hold('pinned', !foldingOn());
  looking = setInterval(lookAtPointer, LOOK_MS);
}
function saveWidgetBounds() {
  if (!widget || widget.isDestroyed()) return;
  store.setSetting('miniBounds', widget.getBounds());
}
function setWidgetBounds(bounds, save) {
  if (!widget || widget.isDestroyed()) return;
  widget.setBounds(reachable(bounds));
  // Folded, the mark is drawn where the bar's left end is now.
  drawFold();
  keepOnTop();
  if (save) saveWidgetBounds();
}
/**
 * Drags an edge or corner: `edge` names the sides that move (n, e, s, w), `from` is the window as
 * the drag began, dx and dy how far the pointer has gone. The opposite sides stay where they are.
 */
function resizeWidget(edge, from, dx, dy, save) {
  if (
    !widget ||
    widget.isDestroyed() ||
    typeof edge !== 'string' ||
    !/^[nesw]{1,2}$/.test(edge) ||
    !from ||
    ![from.x, from.y, from.width, from.height, dx, dy].every(Number.isFinite)
  )
    return;
  // The bar stays open while an edge is dragged, wherever the pointer goes meanwhile.
  fold.hold('resize', !save);
  let width = from.width,
    height = from.height;
  if (edge.includes('e')) width += dx;
  if (edge.includes('w')) width -= dx;
  if (edge.includes('s')) height += dy;
  if (edge.includes('n')) height -= dy;
  ({ width, height } = widgetSize(width, height));
  setWidgetBounds(
    {
      x: Math.round(edge.includes('w') ? from.x + from.width - width : from.x),
      y: Math.round(edge.includes('n') ? from.y + from.height - height : from.y),
      width,
      height,
    },
    save,
  );
}
/** Ctrl + wheel and the menu: a new size from the top-left corner, keeping the shape. */
function scaleWidget(factor, save) {
  if (!widget || widget.isDestroyed() || !Number.isFinite(factor)) return;
  const bounds = widget.getBounds();
  const ratio = Math.min(
    Math.max(factor, WIDGET_MIN.width / bounds.width, WIDGET_MIN.height / bounds.height),
    WIDGET_MAX.width / bounds.width,
    WIDGET_MAX.height / bounds.height,
  );
  setWidgetBounds({ ...bounds, ...widgetSize(bounds.width * ratio, bounds.height * ratio) }, save);
}
/** Back to the bar it was designed as, where it is; closed, it opens that size next time. */
function resetWidgetSize() {
  if (widget && !widget.isDestroyed()) setWidgetBounds({ ...widget.getBounds(), ...WIDGET }, true);
  else store.setSetting('miniBounds', { ...(store.getSetting('miniBounds') || {}), ...WIDGET });
}
function showWidget() {
  if (widget && !widget.isDestroyed()) {
    widget.show();
    greetWidget();
    keepOnTop();
    broadcast();
    return;
  }
  // Default corner: under the macOS menu bar, or above the Windows taskbar clear of other apps' caption buttons.
  const area = screen.getPrimaryDisplay().workArea,
    size = savedWidgetSize();
  // Where it was left; the earlier mini timer's place stands in until this one has been moved.
  const saved =
    store.getSetting('miniBounds') ||
    store.getSetting('widgetBounds') ||
    store.getSetting('widgetPosition');
  // Where it was left, even hanging off an edge, as long as enough of it is on a screen still
  // connected; otherwise the default corner.
  const visible = (d) =>
    Math.min(saved.x + size.width, d.bounds.x + d.bounds.width) - Math.max(saved.x, d.bounds.x) >=
      WIDGET_VISIBLE &&
    saved.y >= d.bounds.y &&
    saved.y <= d.bounds.y + d.bounds.height - WIDGET_VISIBLE;
  const candidate =
    saved &&
    Number.isFinite(saved.x) &&
    Number.isFinite(saved.y) &&
    screen.getAllDisplays().some(visible)
      ? { x: saved.x, y: saved.y }
      : {
          x: area.x + area.width - size.width - 16,
          y: isMac ? area.y + 12 : area.y + area.height - size.height - 12,
        };
  widget = new BrowserWindow({
    ...size,
    x: candidate.x,
    y: candidate.y,
    resizable: false,
    minimizable: false,
    maximizable: false,
    frame: false,
    // The bar has rounded corners, so the window around them is see-through. macOS draws its
    // shadow from the visible shape; Windows draws none for a see-through window.
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: isMac,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  keepOnTop();
  widget.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  secure(widget);
  load(widget, true);
  fold.greet();
  watchPointer();
  widget.once('ready-to-show', () => {
    widget.showInactive();
    // Open for a moment from when it can be seen; then it folds to its mark.
    fold.greet();
    keepOnTop();
    broadcast();
  });
  widget.on('moved', () => {
    if (!widget || widget.isDestroyed()) return;
    // It may hang off a screen's edge, over the taskbar too (it stays above it); pushed so far
    // that it would be lost, a strip of it is brought back.
    const bounds = widget.getBounds(),
      kept = reachable(bounds);
    if (kept.x !== bounds.x || kept.y !== bounds.y) widget.setPosition(kept.x, kept.y);
    drawFold();
    saveWidgetBounds();
    keepOnTop();
  });
  // Another app taking the focus can push a topmost window down on Windows; take the place back.
  widget.on('blur', keepOnTop);
  guardTop();
  widget.on('closed', () => {
    clearInterval(topGuard);
    topGuard = null;
    clearInterval(looking);
    looking = null;
    fold.reset();
    widget = null;
    broadcast();
  });
}
function createTray() {
  // macOS shows the running time as menu-bar text; other platforms need a visible icon.
  if (isMac) {
    const image = nativeImage.createFromDataURL(
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAKElEQVQ4T2NkoBAwUqifYdQAhsEwYMTE/////2NgYGAAsdEACjQgBgAAdFEEH2mQ9b0AAAAASUVORK5CYII=',
    );
    image.setTemplateImage(true);
    tray = new Tray(image);
  } else tray = new Tray(iconFile);
  tray.setToolTip(brand.name);
  tray.on('click', showMain);
  updateTray();
}
let trayTip, trayMenuState, trayIdle;
function updateTray() {
  if (!tray || !timer) return;
  const t = timer.snapshot();
  const sec = t
    ? t.mode === 'pomo'
      ? Math.max(0, t.targetSeconds - t.elapsedSeconds)
      : t.elapsedSeconds
    : 0;
  if (isMac)
    tray.setTitle(
      t
        ? `${t.status === 'paused' ? 'Ⅱ ' : ''}${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
        : '◷',
    );
  else {
    // A tooltip does not refresh while it is open, so keep minute precision and only touch it when the text changes.
    const tip = t
      ? `${brand.name} · ${(store.task(t.taskId)?.title || '업무').slice(0, 40)} · ${t.status === 'paused' ? '일시정지 · ' : ''}${t.mode === 'pomo' ? `${Math.ceil(sec / 60)}분 남음` : `${Math.floor(sec / 60)}분 경과`}`
      : brand.name;
    if (tip !== trayTip) {
      trayTip = tip;
      tray.setToolTip(tip);
    }
  }
  // Rebuild the menu only when its labels change; replacing it every second would close a menu the user has open.
  // With nothing timed, the first item names the event it would begin, which changes with the
  // minute and with what was just ended: looked up then, and not every second.
  const minute = Math.floor(Date.now() / 60000);
  if (!t && (!trayIdle || trayIdle.minute !== minute || trayIdle.timed)) {
    const event = eventAtHand();
    trayIdle = { minute, name: event ? `${event.id} ${event.title}` : '' };
  } else if (t) trayIdle = { minute, name: '', timed: true };
  const menuState = t ? t.status : `idle ${trayIdle.name}`;
  if (menuState === trayMenuState) return;
  trayMenuState = menuState;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `${brand.name} 열기`, click: showMain },
      { label: '미니 타이머', click: showWidget },
      { type: 'separator' },
      playItem(t),
      { label: '세션 종료', enabled: !!t, click: () => stopSession() },
      { type: 'separator' },
      { label: `${brand.name} 종료`, click: () => app.quit() },
    ]),
  );
}
function checkDue() {
  const now = new Date();
  if (now.getSeconds() !== 0) return;
  const day = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  for (const task of store
    .tasks()
    .filter(
      (t) =>
        !t.archived &&
        !store.projects().find((p) => p.id === t.projectId)?.archived &&
        !t.completed &&
        t.dueDate &&
        t.dueDate <= day,
    )) {
    const key = `due:${day}:${task.id}`;
    if (!store.getSetting(key)) {
      notify(task.dueDate < day ? '마감이 지난 업무' : '오늘 마감', task.title);
      store.setSetting(key, true);
    }
  }
}
function setupIPC() {
  ipcMain.handle('focusdesk:command', async (event, command, p = {}) => {
    if (![mainWindow?.webContents.id, widget?.webContents.id].includes(event.sender.id))
      throw new Error('허용되지 않은 창입니다.');
    try {
      let result;
      switch (command) {
        case 'snapshot':
          return snapshot();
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
        // From the mini timer, which knows of no events: what the main window's bar would begin.
        case 'timer:bare':
          result = startBare();
          break;
        case 'widget:show':
          showWidget();
          break;
        case 'widget:hide':
          widget?.close();
          break;
        case 'widget:menu': {
          if (!widget || widget.isDestroyed()) break;
          const active = timer.snapshot(),
            resting = active ? {} : extras.snapshot();
          popupWidgetMenu([
            { label: '메인 앱 열기', click: showMain },
            { type: 'separator' },
            playItem(active),
            { label: '세션 종료', enabled: !!active, click: () => stopSession() },
            {
              label: '+5분 연장',
              enabled:
                !!active?.until || (active?.mode === 'pomo' && active.targetSeconds + 300 <= 14400),
              click: () => timer.extend(5),
            },
            // A break that is running or waiting: only then is there one to start or leave out.
            ...(resting.pendingRest
              ? [
                  {
                    label: `${resting.pendingRest.long ? '긴 휴식' : '휴식'} ${Math.round(resting.pendingRest.seconds / 60)}분 시작`,
                    click: () => {
                      extras.startBreak();
                      broadcast();
                    },
                  },
                ]
              : []),
            ...(resting.rest || resting.pendingRest
              ? [
                  {
                    label: '휴식 건너뛰기',
                    click: () => {
                      extras.clearBreak();
                      broadcast();
                    },
                  },
                ]
              : []),
            {
              label: '다음 업무 시작',
              enabled: !!extras.nextQueued(),
              click: () => {
                extras.startNext();
                broadcast();
              },
            },
            // Moving on to another task without opening the main window.
            { label: '업무 바꾸기', submenu: [...widgetProjects()] },
            { type: 'separator' },
            {
              label: '항상 펼쳐 두기',
              type: 'checkbox',
              checked: !foldingOn(),
              click: () => {
                store.updatePreferences({ miniFold: !foldingOn() });
                fold.hold('pinned', !foldingOn());
                broadcast();
              },
            },
            { label: '기본 크기로 되돌리기', click: resetWidgetSize },
            { label: '위젯 숨기기', click: () => widget?.close() },
          ]);
          break;
        }
        // The square switches project, the task's name another task of the same project.
        case 'widget:projects':
          popupWidgetMenu([
            { label: widgetHint(), enabled: false },
            { type: 'separator' },
            ...(timer.state ? [] : [playItem(null)]),
            ...widgetProjects(),
          ]);
          break;
        case 'widget:tasks': {
          const task = store.task(timer.snapshot()?.taskId || '');
          const project = task && store.projects().find((item) => item.id === task.projectId);
          popupWidgetMenu(
            project
              ? [
                  {
                    label: `${menuText(project.isInbox ? '미분류' : project.name)} · ${widgetHint()}`,
                    enabled: false,
                  },
                  { type: 'separator' },
                  ...widgetTasks(project.id),
                ]
              : [
                  { label: widgetHint(), enabled: false },
                  { type: 'separator' },
                  ...(timer.state ? [] : [playItem(null)]),
                  ...widgetProjects(),
                ],
          );
          break;
        }
        case 'widget:start':
          if (event.sender.id !== widget?.webContents.id && !testing) break;
          result = widgetStart(text(p.taskId));
          break;
        case 'test:widget-menu':
          if (!testing) throw new Error('지원하지 않는 요청이에요.');
          return lastWidgetMenu;
        // Tests stand in for the pointer: a point on the screen, or nothing for one that cannot
        // be read. The answer says how the mini timer stands.
        case 'test:pointer':
          if (!testing) throw new Error('지원하지 않는 요청이에요.');
          if ('x' in p || 'clear' in p)
            testPointer = Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null;
          return { folded: !fold.open, clickThrough };
        // The mark was clicked, or reached with the keyboard.
        case 'widget:open':
          if (event.sender.id !== widget?.webContents.id) break;
          if (fold.openNow()) drawFold();
          lookAtPointer();
          return null;
        // The page keeps the bar open while the keyboard is in it or it shows an error.
        case 'widget:hold':
          if (event.sender.id !== widget?.webContents.id) break;
          fold.hold('page', !!p.on);
          return null;
        case 'main:show':
          showMain();
          break;
        // Dragging an edge or a corner sends sizes as it goes and saves the last one.
        case 'widget:resize':
          if (event.sender.id !== widget?.webContents.id) break;
          resizeWidget(p.edge, p.from, Number(p.dx), Number(p.dy), !!p.save);
          return null;
        case 'widget:scale':
          if (event.sender.id !== widget?.webContents.id) break;
          scaleWidget(Number(p.factor), !!p.save);
          return null;
        case 'widget:reset-size':
          resetWidgetSize();
          break;
        case 'update:check':
          result = await updater.check({ manual: true });
          break;
        // Quits and comes back as the new version. A session being timed is paused first, as on
        // any quit, and can be resumed after.
        case 'update:apply': {
          if (event.sender.id !== mainWindow?.webContents.id) break;
          if (updater.state.status !== 'ready') throw new Error('적용할 새 버전이 없어요.');
          if (timer.state?.status === 'running' && !testing) {
            const { response } = await dialog.showMessageBox(mainWindow, {
              type: 'question',
              buttons: ['다시 시작', '나중에'],
              defaultId: 0,
              cancelId: 1,
              message: `${updater.state.latest} 버전으로 다시 시작할까요?`,
              detail: '측정 중인 세션은 일시정지해 두고, 다시 켜지면 이어서 측정할 수 있어요.',
            });
            if (response !== 0) return null;
          }
          const plan = updater.apply({ relaunch: true });
          if (testing) return plan;
          if (plan)
            setImmediate(() => {
              app.quit();
              // The new version is copied in only once this one is gone. Everything worth
              // keeping is saved as quitting starts, so a quit that stalls is cut short.
              setTimeout(() => app.exit(0), 8000);
            });
          return null;
        }
        case 'update:open':
          void shell.openExternal(updater.state.url);
          return null;
        case 'onboarding:done':
        case 'profile:update': {
          if (event.sender.id !== mainWindow?.webContents.id)
            throw new Error('메인 앱에서 사용자 정보를 설정해 주세요.');
          result = store.updateProfile(p, { completeOnboarding: command === 'onboarding:done' });
          store.adoptGoal();
          break;
        }
        case 'settings:update':
          result = store.updatePreferences(p);
          extras.applyPrefs();
          applyAppearance();
          if (p.textSize !== undefined) applySize();
          fold.hold('pinned', !foldingOn());
          if (p.autoUpdate === true && !testing) void updater.check();
          break;
        case 'apple:connect':
          result = await apple.connect();
          break;
        case 'google:connect': {
          if (event.sender.id !== mainWindow?.webContents.id)
            throw new Error('메인 앱에서 Google 캘린더를 연결해 주세요.');
          result = await google.connect();
          store.updatePreferences({ googleEnabled: true });
          showMain();
          syncGoogle(true);
          break;
        }
        // One permission more, for the colours chosen here to be the same in Google.
        case 'google:colours': {
          if (event.sender.id !== mainWindow?.webContents.id)
            throw new Error('메인 앱에서 허락해 주세요.');
          result = await google.allowColours(String(p.calendarId || ''));
          showMain();
          syncGoogle(true);
          break;
        }
        case 'google:cancel':
          google.cancel();
          break;
        case 'google:sync':
          result = await google.sync({ force: true });
          renewEvents();
          break;
        // The calendar has been turned to a month outside what is read.
        case 'google:look':
          if (google.enabled()) await google.look({ start: p.start, end: p.end }).catch(() => {});
          return null;
        // An event is one of Google's or the app's own; what is asked for is the same.
        case 'event:add': {
          if (!p.calendarId) {
            result = (await data.command(command, p)).result;
            break;
          }
          if (!google.enabled()) throw new Error('Google 캘린더가 연결되어 있지 않아요.');
          result = await google.createEvent(p, { skips: p.skips || [] });
          followGoogle(result, { projectId: p.projectId || undefined });
          if (result.repeats) syncGoogle(true);
          break;
        }
        case 'event:edit': {
          if (event.sender.id !== mainWindow?.webContents.id)
            throw new Error('메인 앱에서 일정을 고쳐 주세요.');
          if (!String(p.id).startsWith('google:')) {
            result = (await data.command(command, p)).result;
            break;
          }
          if (!google.enabled()) throw new Error('Google 캘린더가 연결되어 있지 않아요.');
          result = await google.editEvent(p);
          if (result.event) followGoogle(result, p);
          // Its other days are changed too; they are read again.
          if (result.repeats) syncGoogle(true);
          break;
        }
        case 'event:delete':
          result = String(p.id).startsWith('google:')
            ? google.deleteEvent(p)
            : (await data.command(command, p)).result;
          break;
        case 'event:keep':
          google.keepEvent(text(p.held));
          break;
        case 'event:carry':
          result = await carryEvent(text(p.id, 2000), String(p.calendarId || ''));
          if (result?.repeats) syncGoogle(true);
          break;
        // How a series of Google's repeats is asked for once it is opened.
        case 'event:rule':
          return { repeat: (await google.ruleOf(p.id)) ?? null };
        case 'google:open': {
          const page = p.place ? google.placeOf(p.id) : google.pageOf(p.id);
          if (page) void shell.openExternal(page);
          return null;
        }
        case 'google:disconnect':
          result = await google.disconnect(p.slot);
          if (!result.connected) store.updatePreferences({ googleEnabled: false });
          break;
        case 'google:client': {
          if (event.sender.id !== mainWindow?.webContents.id)
            throw new Error('메인 앱에서 연결 정보를 넣어 주세요.');
          result = google.setClient(p);
          break;
        }
        case 'apple:sync':
          result = await apple.sync();
          break;
        case 'apple:schedule': {
          if (
            !Number.isFinite(Date.parse(p.start)) ||
            !Number.isFinite(Date.parse(p.end)) ||
            Date.parse(p.end) <= Date.parse(p.start)
          )
            throw new Error('예약 시간을 확인해 주세요.');
          result = await apple.schedule(p);
          await apple.sync();
          break;
        }
        case 'data:show':
          await shell.openPath(app.getPath('userData'));
          break;
        case 'records:export': {
          if (event.sender.id !== mainWindow?.webContents.id)
            throw new Error('메인 앱에서 기록을 내보내 주세요.');
          const stamp = new Date().toLocaleDateString('sv-SE');
          const chosen = await dialog.showSaveDialog(mainWindow, {
            title: '집중 기록 내보내기',
            defaultPath: path.join(app.getPath('documents'), `${brand.file}-focus-${stamp}.json`),
            filters: [{ name: '집중 기록', extensions: ['json'] }],
          });
          if (chosen.canceled || !chosen.filePath) return null;
          const records = exportRecords(store),
            temporary = chosen.filePath + '.' + randomUUID() + '.tmp';
          try {
            fs.writeFileSync(temporary, JSON.stringify(records), { flag: 'wx', mode: 0o600 });
            fs.renameSync(temporary, chosen.filePath);
          } finally {
            if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
          }
          return { count: records.sessions.length };
        }
        case 'records:preview': {
          if (event.sender.id !== mainWindow?.webContents.id)
            throw new Error('메인 앱에서 기록을 가져와 주세요.');
          pendingRecordImport = null;
          const chosen = await dialog.showOpenDialog(mainWindow, {
            title: '집중 기록 가져오기',
            properties: ['openFile'],
            filters: [{ name: '집중 기록', extensions: ['json'] }],
          });
          if (chosen.canceled || !chosen.filePaths.length) return null;
          const file = chosen.filePaths[0],
            stat = fs.statSync(file);
          if (!stat.isFile() || stat.size > MAX_BYTES)
            throw new Error('20MB 이하의 집중 기록 파일을 선택해 주세요.');
          let records;
          try {
            records = JSON.parse(fs.readFileSync(file, 'utf8'));
          } catch {
            throw new Error('기록 파일을 읽을 수 없어요. 원래 앱에서 다시 내보내 주세요.');
          }
          validateRecords(records);
          const preview = previewRecords(store, records),
            token = randomUUID();
          pendingRecordImport = { token, records };
          return { ...preview, token };
        }
        case 'records:import': {
          if (
            event.sender.id !== mainWindow?.webContents.id ||
            !pendingRecordImport ||
            p.token !== pendingRecordImport.token
          )
            throw new Error('가져올 기록 파일을 다시 선택해 주세요.');
          result = store.step('기록 가져오기', () =>
            importRecords(store, pendingRecordImport.records, p.mappings),
          );
          pendingRecordImport = null;
          break;
        }
        case 'records:cancel':
          pendingRecordImport = null;
          return null;
        // Spaces are made, opened and removed from the main window only.
        case 'space:open':
        case 'space:add':
        case 'space:rename':
        case 'space:export':
        case 'space:import':
        case 'space:delete':
        case 'space:stats': {
          if (event.sender.id !== mainWindow?.webContents.id)
            throw new Error('메인 앱에서 워크스페이스를 바꿔 주세요.');
          if (command === 'space:open') result = { saved: openSpace(text(p.id, 100)) };
          else if (command === 'space:add') {
            result = spaces.begin(p, openSpace);
          } else if (command === 'space:rename') result = spaces.rename(text(p.id, 100), p.name);
          else if (command === 'space:export') {
            const space = spaces.find(text(p.id, 100));
            if (!space) throw new Error('워크스페이스를 찾을 수 없어요.');
            const stamp = new Date().toLocaleDateString('sv-SE');
            const chosen = await dialog.showSaveDialog(mainWindow, {
              title: '워크스페이스 내보내기',
              defaultPath: path.join(
                app.getPath('documents'),
                `${brand.file}-${fileName(space.name)}-${stamp}.zip`,
              ),
              filters: [{ name: `${brand.name} 워크스페이스`, extensions: ['zip'] }],
            });
            if (chosen.canceled || !chosen.filePath) return null;
            spaces.exportTo(space.id, chosen.filePath, { version: app.getVersion() });
            backups.set(space.id, chosen.filePath);
            return { name: space.name, path: chosen.filePath };
          } else if (command === 'space:import') {
            const chosen = await dialog.showOpenDialog(mainWindow, {
              title: '워크스페이스 가져오기',
              properties: ['openFile'],
              filters: [{ name: `${brand.name} 워크스페이스`, extensions: ['zip'] }],
            });
            if (chosen.canceled || !chosen.filePaths.length) return null;
            result = await spaces.importFrom(chosen.filePaths[0]);
          } else if (command === 'space:delete') {
            const id = text(p.id, 100),
              backup = backups.get(id);
            // The backup comes first, and has to be there still. Only a space with nothing in
            // it goes without one.
            if (
              !spaces.list().find((space) => space.id === id)?.empty &&
              (!backup || !fs.existsSync(backup))
            )
              throw new Error('먼저 이 워크스페이스를 ZIP 파일로 내보내 주세요.');
            // Into the recycle bin, where the system keeps it a while longer.
            await spaces.remove(id, testing ? undefined : (file) => shell.trashItem(file));
            backups.delete(id);
            result = null;
          } else {
            const chosen = spaces.setStats(p.ids);
            broadcast();
            return spaces.records(chosen);
          }
          break;
        }
        // A whole project goes to another workspace, with its tasks, plans and records.
        case 'project:send': {
          const id = text(p.id);
          result = spaces.send(id, text(p.spaceId, 100), () => {
            if (store.task(timer.state?.taskId || '')?.projectId === id) timer.stop();
          });
          break;
        }
        default: {
          // A plan is kept, moved or deleted here even when Google is out of reach or refuses; the
          // renderer says so, and what Google missed is told to it later.
          const before = planned(),
            kept = await data.command(command, p);
          if (kept?.quiet) return kept.result;
          if (kept) {
            const told = await settlePlans(before, command === 'plan:add' && !!p.google);
            if (command === 'plan:add' && p.google && p.repeat) void copyAhead();
            result =
              Object.keys(told).length && !Array.isArray(kept.result)
                ? { ...kept.result, ...told }
                : kept.result;
            // The window says whether it is in Google as well, which is known only now.
            if (command === 'plan:add' && store.plan(result.id)?.googleEventId)
              result = { ...result, googleEventId: store.plan(result.id).googleEventId };
            break;
          }
          const extra = await extras.command(command, p);
          if (!extra) throw new Error('지원하지 않는 요청이에요.');
          if (extra.quiet) return extra.result;
          result = extra.result;
        }
      }
      broadcast();
      if (
        [
          'task:add',
          'task:update',
          'task:complete',
          'tasks:change',
          'project:update',
          'project:archive',
          'undo',
          'redo',
        ].includes(command) &&
        appleOn()
      )
        void apple
          .sync()
          .then(broadcast)
          .catch(() => broadcast());
      return result;
    } catch (error) {
      broadcast();
      throw new Error(error.message);
    }
  });
}
let told = false;
app.on('before-quit', (event) => {
  // Events that were just deleted are deleted in Google too before the app is gone.
  if (!told && google?.waits()) {
    told = true;
    event.preventDefault();
    void Promise.race([google.flush(), new Promise((resolve) => setTimeout(resolve, 3000))]).then(
      () => app.quit(),
    );
    return;
  }
  quitting = true;
  // A new version waiting is put in place as the app closes; it opens next time it is started.
  if (!testing && updater?.state.status === 'ready') updater.apply({ relaunch: false });
  extras?.dispose();
  if (timer?.state) timer.pause();
  clearInterval(tickHandle);
  clearInterval(syncHandle);
});
app.on('will-quit', () => {
  spaces?.close();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
