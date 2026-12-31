import MiniTimer from './MiniTimer';
import DayView from './DayView';
import TimerBar from './TimerBar';
import PhoneNav, { type PhoneTab } from './PhoneNav';
import PhoneSheet from './PhoneSheet';
import { Choice, DateTimeRow } from './PhoneField';
import { isWeb, usePhone } from './phone';
import { TaskPanel, Unscheduled } from './DaySide';
import SessionForm from './SessionForm';
import PlanForm from './PlanForm';
import DateInput from './DateInput';
import TimeField from './TimeField';
import Onboarding from './Onboarding';
import UsageGuide from './UsageGuide';
import Stats from './Stats';
import WeeklyReport from './WeeklyReport';
import Sticker from './Sticker';
import { useAutoExport } from './autoExport';
import StudySettings, { modeDefaults, Section } from './StudySettings';
import SettingsNav from './SettingsNav';
import { DayPlan } from './StudyPanels';
import TemplateDialog, { DatesDialog } from './TemplateDialog';
import { MakeUps, ReceivedPage, useReceivedPage } from './MakeUp';
import NamePicker, { type Named } from './NamePicker';
import SplitForm from './SplitForm';
import TaskPicker, { type PickerState } from './TaskPicker';
import { SWITCH } from './picker-box';
import GoogleSettings from './GoogleSettings';
import UpdateSettings, { updateLine } from './UpdateSettings';
import CalendarView from './CalendarView';
import DayCard, { useDayCards } from './DayCard';
import { calendarEvents, dayBook, eventsNear, freeHour, type DayBook } from './day-items';
import {
  calendarName,
  eventInput,
  eventAtHand,
  isLoose,
  isSubject,
  keyOf,
  projectIn,
  subjectOf,
  taskIn,
  unnamedOn,
} from './subjects';
import EventDialog, { PlanDialog } from './EventDialog';
import Finder from './Finder';
import GoalDialog from './GoalDialog';
import ProjectBoard from './ProjectBoard';
import ProjectDialog from './ProjectDialog';
import Shortcuts from './Shortcuts';
import TaskDialog from './TaskDialog';
import { archiveTasks, changeTasks, deleteTasks, taskChanges } from './task-menu';
import { askTurn } from './turn';
import { useTravel } from './travel';
import ViewHead from './ViewHead';
import {
  DeleteSpaceDialog,
  NewSpaceDialog,
  SendProjectDialog,
  SpaceButton,
  SpaceSettings,
  spaceMenuItems,
} from './Spaces';
import ContextMenu, { menuPoint, type MenuEntry, type MenuState } from './ContextMenu';
import { forgetDrafts } from './draft';
import { overlayOpen } from './overlay';
import { dayQueue } from './queue';
import { arrangeProjects, arrangeTasks, PROJECT_ORDERS, TASK_ORDERS } from './order';
import { IconButton, Modal } from './ui';
import Hello from './Hello';
import { called } from './greeting';
import { drawPage, nextSize } from './size';
import { playSound, tap } from './sound';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type FormEvent,
  type MouseEvent,
} from 'react';
import {
  CalendarArrowUp,
  CalendarDays,
  ChevronRight,
  Flag,
  Folder,
  LayoutTemplate,
  LoaderCircle,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Target,
  X,
} from 'lucide-react';
import type {
  CalendarEvent,
  Project,
  Subject,
  Task,
  Snapshot,
  Plan,
  Preferences,
  Carried,
  DialogState,
  SettingsPage,
  Space,
  TemplateSummary,
} from './types';
import type { Ctx, Way } from './ctx';
import { dayGoal } from './day-goal';
import { goalAmount } from './statistics';
import { isMac, deviceName, keyLabel, settingsLabel } from './platform';
import { Icon } from './icons';
import { Picture, projectPicture } from './pictures';
import { applyPoint } from './Point';
import {
  after,
  clock,
  dayKey,
  dayRange,
  inboxId,
  projectTitle,
  fromDay,
  duration,
  elapsed,
  segments,
  secondsInDay,
  timeOf,
  errors,
  completionDay,
  taskVisibleOnDay,
  goalCountdown,
  goalPeriod,
  recordDay,
  setDayStartHour,
  setWeekStart,
  sortTasks,
  notStarted,
  periodText,
  amountText,
  shortDay,
  span,
  withColours,
  MORE_COLOURS,
  PROJECT_COLOURS,
} from './utils';
const api = window.focusdesk;
const isWidget = new URLSearchParams(location.search).has('widget');
/** What loading a make-up reports: how many tasks, and which still need their dates. */
type Loaded = { added: number; undated: string[] };
// Below this width the project list is a drawer; it must match the stylesheet.
const NARROW = '(max-width: 999px)',
  SINGLE = '(max-width: 719px)';
const HIDDEN_KEY = 'archive:sidebar-hidden';
// The record whose slip a phone has shown on opening, so that it is shown once.
const SLIP_KEY = 'archive:slip-shown';
const wasShown = (id: string) => {
  try {
    return localStorage.getItem(SLIP_KEY) === id;
  } catch {
    return false;
  }
};
const shown = (id: string) => {
  try {
    localStorage.setItem(SLIP_KEY, id);
  } catch {
    // Storage that cannot be written to: the slip is shown again, which harms nothing.
  }
};
function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query),
      update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}
/** The keys that work whichever program is in front, with what they do. */
const globalKeys = (data: Snapshot) => {
  const said = (keys: string) => keys.replace('CommandOrControl', isMac ? '⌘' : 'Ctrl');
  return [
    `타이머 시작 · 일시정지 · 계속|${said(data.shortcuts.toggle)}`,
    `타이머 종료|${said(data.shortcuts.stop)}`,
    `미니 타이머|${said(data.shortcuts.widget)}`,
  ];
};
const colors = [...PROJECT_COLOURS, ...MORE_COLOURS];
// What each of the six is called, for a pointer resting on it and for a screen reader.
export default function App() {
  const [data, setData] = useState<Snapshot | null>(null),
    [error, setError] = useState(''),
    [note, setNote] = useState<{ text: string; way?: Way } | null>(null),
    // Where a thing of the calendar has just gone, for a moment.
    [flash, setFlash] = useState<{ id: string; day: string } | null>(null),
    [now, setNow] = useState(Date.now()),
    [selectedId, setSelectedId] = useState<string | null>(null),
    [openFolders, setOpenFolders] = useState<Set<string>>(new Set()),
    [showTimer, setShowTimer] = useState(true),
    // A phone's timer, opened from its bar into a sheet.
    [timerSheet, setTimerSheet] = useState(false),
    // In a one-column window: the task list in the workspace's place, with no task chosen.
    [showList, setShowList] = useState(false),
    [mode, setMode] = useState<'pomo' | 'free'>('pomo'),
    [minutes, setMinutes] = useState('30'),
    // The minutes set by hand, by task: they stay ahead of what the task's plan would offer.
    [typed, setTyped] = useState<Record<string, string>>({}),
    // The session that has just been saved, while the bar says so.
    [ended, setEnded] = useState<{ id: string; at: number } | null>(null),
    [goalNote, setGoalNote] = useState(''),
    [day, setDay] = useState(dayKey(new Date())),
    [dialog, setDialog] = useState<DialogState>(null),
    [search, setSearch] = useState(''),
    [view, setView] = useState<'timeline' | 'calendar' | 'tasks' | 'stats' | 'archive'>('timeline'),
    [busy, setBusy] = useState(false),
    [showPastCompleted, setShowPastCompleted] = useState(false),
    // The project list as a drawer over the workspace: in a narrow window, or when it was put
    // away. 'hover' is a look that goes away by itself; 'pinned' stays until it is closed.
    [sidebar, setSidebar] = useState<false | 'hover' | 'pinned'>(false),
    [sidebarHidden, setSidebarHidden] = useState(() => {
      try {
        return localStorage.getItem(HIDDEN_KEY) === '1';
      } catch {
        return false;
      }
    }),
    [menu, setMenu] = useState<MenuState | null>(null),
    [finding, setFinding] = useState(false),
    // Several tasks are being chosen in the list of all of them.
    [picking, setPicking] = useState(false),
    // The list for moving to another task, while it is open.
    [picker, setPicker] = useState<PickerState | null>(null),
    // The times that are being asked about, and the control the question stands by.
    [naming, setNaming] = useState<{ ids: string[]; anchor: HTMLElement | null } | null>(null),
    // What is being dragged in the project list, and the row it would land before or after.
    [drag, setDrag] = useState<{ kind: 'project' | 'task'; id: string; home: string } | null>(null),
    [over, setOver] = useState<{ id: string; after: boolean; into?: boolean } | null>(null);
  const setToast = useCallback(
    (text: string, way?: Way) => setNote(text ? { text, way } : null),
    [],
  );
  const cards = useDayCards();
  const travel = useTravel(view, day, (place) => {
    setView(place.view);
    setDay(place.day);
    setDialog(null);
  });
  // A session started outside this window (the mini timer, the queue) brings its task into view.
  const timedTask = useRef<string | null>(null);
  useEffect(() => {
    const id = data?.timer?.taskId || null;
    // An event has no place among the tasks: what was being looked at stays there.
    if (id && id !== timedTask.current && !isWidget && data?.tasks.some((t) => t.id === id))
      setSelectedId(id);
    timedTask.current = id;
  }, [data?.timer?.taskId]);
  // Another space has other projects and records: its day starts from today, with nothing chosen.
  const openSpace = useRef<string | null>(null);
  useEffect(() => {
    const id = data?.spaces.current || null;
    if (id && openSpace.current && id !== openSpace.current && !isWidget) {
      setSelectedId(data?.timer?.taskId || null);
      setOpenFolders(new Set(data?.projects.map((p) => p.id)));
      setDay(recordDay(Date.now()));
      setView('timeline');
      setSearch('');
      setShowPastCompleted(false);
      setPicker(null);
      setNaming(null);
      forgetDrafts();
    }
    openSpace.current = id;
  }, [data?.spaces.current]);
  // Left open past the end of the day, a window showing today goes on to the new one.
  const recordToday = data ? recordDay(now) : '',
    lastToday = useRef('');
  useEffect(() => {
    const before = lastToday.current;
    lastToday.current = recordToday;
    if (!before || !recordToday || before === recordToday) return;
    if (day === before) setDay(recordToday);
    setTyped({});
  }, [recordToday]);
  // A session is over once its timer is gone and a record with its name is there. One that was
  // too short to keep leaves none.
  const openTimer = useRef<string | null>(null),
    opened = useRef(false);
  useEffect(() => {
    if (!data || isWidget) return;
    const before = openTimer.current,
      first = !opened.current;
    openTimer.current = data.timer?.id || null;
    opened.current = true;
    if (before && before !== openTimer.current && data.sessions.some((s) => s.id === before)) {
      setEnded({ id: before, at: Date.now() });
      if (isWeb && before === data.endedByEvent) shown(before);
    }
    // A phone is in a pocket when the class ends, its page gone: the record was closed at the
    // event's end with nobody there (web/core/host.cjs). Opened while the class can still be
    // said to have run late, it is shown what was kept, to go on with if it did. Once: a phone
    // opens its page anew many times in twenty minutes.
    const kept = data.sessions.find((session) => session.id === data.endedByEvent);
    if (
      isWeb &&
      first &&
      !data.timer &&
      kept &&
      Date.now() - kept.endedAt <= 20 * 60000 &&
      !wasShown(kept.id)
    ) {
      setEnded({ id: kept.id, at: Date.now() });
      shown(kept.id);
    }
  }, [data]);
  // The slip goes by itself, but not while it still asks what the time was for.
  const endedRecord = data?.sessions.find((session) => session.id === ended?.id),
    asking = !!data && !!endedRecord && isLoose(taskIn(data, endedRecord.taskId)),
    byEvent = !!data && !!endedRecord && data.endedByEvent === endedRecord.id;
  useEffect(() => {
    // The slip stands on the bar, which a phone's opened timer has in it.
    if (asking) setTimerSheet(false);
    if (!ended || asking) return;
    const gone = () => setEnded(null);
    if (!byEvent) {
      const timeout = setTimeout(gone, 12000);
      return () => clearTimeout(timeout);
    }
    // The calendar ended this one, and nobody may have been looking: whoever was in that class
    // comes back to it later, and may know that it went on for longer. So it waits to be seen,
    // for as long as the event can still be said to have run late (electron/timer.cjs, LATE), and
    // goes as any other does once somebody is there.
    let timeout = setTimeout(gone, Math.max(12000, endedRecord!.endedAt + 20 * 60000 - Date.now()));
    const signs = ['pointermove', 'pointerdown', 'keydown'] as const,
      seen = () => {
        signs.forEach((sign) => window.removeEventListener(sign, seen));
        clearTimeout(timeout);
        timeout = setTimeout(gone, 12000);
      };
    signs.forEach((sign) => window.addEventListener(sign, seen, { passive: true }));
    return () => {
      signs.forEach((sign) => window.removeEventListener(sign, seen));
      clearTimeout(timeout);
    };
  }, [ended, asking, byEvent]);
  // The daily goal is told once a day, when it is passed with the app open: not when it had been
  // reached already, nor because the goal itself was changed.
  const goalSeen = useRef({ key: '', reached: false, told: '' });
  useEffect(() => {
    if (!data || isWidget) return;
    const at = Date.now(),
      today = recordDay(at);
    const worked = data.sessions.filter((session) => secondsInDay(session, today) > 0);
    const goal = dayGoal(
      data,
      today,
      worked.reduce((sum, session) => sum + secondsInDay(session, today), 0) +
        secondsInDay({ segments: segments(data.timer, at) }, today),
    );
    const seen = goalSeen.current,
      date = `${data.spaces.current} ${today}`,
      key = goal ? `${date} ${goal.type} ${goal.target}` : '',
      reached = !!goal?.reached;
    if (goal && reached && key === seen.key && !seen.reached && seen.told !== date)
      setGoalNote(
        // Said to them by name: it is the one thing here worth being called over for.
        `${called(data.settings.username)}오늘 목표 ${goal.type === 'tasks' ? '업무 ' : ''}${goalAmount(goal.type, goal.target)}${goal.type === 'tasks' ? '를' : '을'} 채웠어요.`,
      );
    goalSeen.current = { key, reached, told: reached ? date : seen.told };
  }, [data]);
  useEffect(() => {
    if (!goalNote) return;
    const timeout = setTimeout(() => setGoalNote(''), 5500);
    return () => clearTimeout(timeout);
  }, [goalNote]);
  const read = useRef<{ data: Snapshot; search: string; book: DayBook } | null>(null);
  const soundRef = useRef({ sound: 'system', volume: 60 });
  const narrow = useMedia(NARROW),
    // One column: the workspace and the timer take turns.
    single = useMedia(SINGLE),
    // In a phone's browser: tabs along the bottom instead of the two-way switch.
    phone = usePhone(),
    drawer = narrow || sidebarHidden;
  const toggleRef = useRef<HTMLButtonElement>(null),
    searchRef = useRef<HTMLInputElement>(null),
    hoverTimer = useRef<number | undefined>(undefined),
    shortcut = useRef<(event: KeyboardEvent) => void>(() => {});
  // The day boundary and alert sound follow the settings in every snapshot, before anything renders from it.
  useEffect(() => {
    if (!api) {
      setError('데스크톱 앱에서 실행해 주세요.');
      return;
    }
    const update = (s: Snapshot) => {
      setDayStartHour(s.settings.dayStartHour);
      setWeekStart(s.settings.weekStart);
      soundRef.current = { sound: s.settings.sound, volume: s.settings.soundVolume };
      applyPoint(s.settings.pointColor);
      if (!isWidget) drawPage(s.settings.textSize);
      setData(withColours(s));
      setNow(Date.now());
    };
    const off = api.onState(update),
      notice = api.onNotice(setToast),
      sound = isWidget
        ? () => {}
        : api.onSound(() => playSound(soundRef.current.sound, soundRef.current.volume));
    api
      .command<Snapshot>('snapshot')
      .then((s) => {
        update(s);
        setDay(recordDay(Date.now()));
        setOpenFolders(new Set(s.projects.map((p) => p.id)));
        if (s.timer) {
          if (s.tasks.some((task) => task.id === s.timer?.taskId)) setSelectedId(s.timer.taskId);
          setMode(s.timer.mode);
          setMinutes(String(s.timer.targetSeconds / 60 || 30));
        }
      })
      .catch((e) => setError(errors(e)));
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => {
      off();
      notice();
      sound();
      clearInterval(interval);
    };
  }, []);
  useEffect(() => {
    if (
      data &&
      selectedId &&
      !data.tasks.some(
        (t) =>
          t.id === selectedId &&
          !t.archived &&
          data.projects.some((p) => p.id === t.projectId && !p.archived),
      )
    )
      setSelectedId(null);
  }, [data, selectedId]);
  useEffect(() => {
    if (selectedId && showTimer) document.querySelector('.insights')?.scrollTo({ top: 0 });
  }, [selectedId, showTimer]);
  useEffect(() => {
    if (!note) return;
    // One that can still be answered stays a little longer.
    const timeout = setTimeout(() => setNote(null), note.way ? 8000 : 5500);
    return () => clearTimeout(timeout);
  }, [note]);
  useEffect(() => {
    if (!flash) return;
    const timeout = setTimeout(() => setFlash(null), 1600);
    return () => clearTimeout(timeout);
  }, [flash]);
  // The start form follows the default mode and length from settings until a session is running.
  useEffect(() => {
    if (data && !data.timer) {
      setMode(data.settings.defaultMode);
      setMinutes(String(data.settings.defaultMinutes));
    }
  }, [data?.settings.defaultMode, data?.settings.defaultMinutes]);
  useEffect(() => {
    if (!sidebar) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !overlayOpen()) setSidebar(false);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [sidebar]);
  // A drawer opened by resting the pointer on its button closes by itself, but only once the
  // pointer is well clear of it: overshooting the edge by a little must not take the list away.
  useEffect(() => {
    if (sidebar !== 'hover') return;
    const SLACK = 72;
    let timer: number | undefined;
    const near = (x: number, y: number) =>
      // A menu opened from the list keeps it there.
      overlayOpen() ||
      [document.querySelector('.sidebar'), toggleRef.current].some((element) => {
        const rect = element?.getBoundingClientRect();
        return (
          !!rect &&
          x >= rect.left - SLACK &&
          x <= rect.right + SLACK &&
          y >= rect.top - SLACK &&
          y <= rect.bottom + SLACK
        );
      });
    const stay = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const leave = (after: number) => {
      if (timer === undefined)
        timer = window.setTimeout(
          () => setSidebar((now) => (now === 'hover' ? false : now)),
          after,
        );
    };
    const move = (event: PointerEvent) =>
      near(event.clientX, event.clientY) ? stay() : leave(280);
    // Out of the window altogether, e.g. over the title bar: wait a little longer.
    const out = () => leave(700);
    document.addEventListener('pointermove', move);
    document.documentElement.addEventListener('pointerleave', out);
    return () => {
      stay();
      document.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', out);
    };
  }, [sidebar]);
  useEffect(() => {
    if (!drawer) setSidebar(false);
  }, [drawer]);
  // Choosing a screen or opening a window from the drawer puts the drawer away; in a one-column
  // window the chosen screen takes the timer's place.
  const shownView = useRef(view);
  useEffect(() => {
    if (shownView.current === view) return;
    shownView.current = view;
    setSidebar(false);
    setShowList(false);
    if (single) setShowTimer(false);
    // Statistics have no search box, so nothing stays filtered there with no way to say so.
    if (view === 'stats') setSearch('');
    setPicking(false);
  }, [view]);
  useEffect(() => {
    // On a phone 더보기 is a page: a window opened from it closes back onto it.
    if (dialog && !phone) setSidebar(false);
  }, [dialog]);
  useEffect(() => {
    try {
      localStorage.setItem(HIDDEN_KEY, sidebarHidden ? '1' : '0');
    } catch {
      /* the list simply comes back next time */
    }
  }, [sidebarHidden]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => shortcut.current(event);
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  useAutoExport(isWidget ? null : data);
  const receivedPage = useReceivedPage(data, error);
  // The timer set going, however it was: a small sound for those who asked for one.
  const measuring = data?.timer?.id,
    measured = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!data) return;
    const { tapSound, soundVolume } = data.settings;
    if (measuring && measured.current === '' && tapSound && !isWidget) tap('start', soundVolume);
    measured.current = measuring || '';
  }, [measuring, !!data]);
  async function run<T = unknown>(name: string, payload?: unknown): Promise<T | undefined> {
    try {
      return await api.command<T>(name, payload);
    } catch (e) {
      setError(errors(e));
      return undefined;
    }
  }
  /** Runs one action at a time and resolves to whether it went through. */
  async function act(fn: () => Promise<void>) {
    if (busy) return false;
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(errors(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  if (receivedPage) return <ReceivedPage error={data ? '' : error} />;
  if (!data)
    return (
      <div className="loading">
        <h1>{__APP_NAME__}</h1>
        <p>{error || '워크스페이스를 여는 중…'}</p>
      </div>
    );
  const settings = data.settings,
    current = data.timer,
    selected = data.tasks.find((t) => t.id === selectedId),
    activeTask = taskIn(data, current?.taskId),
    project = data.projects.find((p) => p.id === selected?.projectId),
    activeProject = projectIn(data, activeTask),
    currentElapsed = elapsed(current, now);
  const activeProjects = data.projects.filter((p) => !p.archived && !p.isInbox);
  const allTasks = data.tasks.filter(
      (t) => !t.archived && data.projects.some((p) => p.id === t.projectId && !p.archived),
    ),
    pendingTasks = allTasks.filter((t) => !t.completed),
    matching = (t: Task) =>
      `${t.title} ${t.tags.join(' ')} ${projectTitle(data.projects.find((p) => p.id === t.projectId))}`
        .toLowerCase()
        .includes(search.toLowerCase());
  const activeSegments = segments(current, now),
    sessionsOn = (key: string) => data.sessions.filter((s) => secondsInDay(s, key) > 0),
    liveOn = (key: string) => secondsInDay({ segments: activeSegments }, key),
    sessionsToday = sessionsOn(day),
    liveToday = liveOn(day);
  const secondsOn = (key: string) =>
    sessionsOn(key).reduce((sum, s) => sum + secondsInDay(s, key), 0) + liveOn(key);
  const workedIds = new Set(sessionsToday.map((s) => s.taskId));
  if (current && liveToday > 0) workedIds.add(current.taskId);
  const visibleOnDay = (t: Task) => taskVisibleOnDay(t, day, workedIds.has(t.id));
  const taskSecondsOn = (id: string, key: string) =>
    data.sessions.filter((s) => s.taskId === id).reduce((sum, s) => sum + secondsInDay(s, key), 0) +
    (current?.taskId === id ? liveOn(key) : 0);
  const dayTaskSeconds = (id: string) => taskSecondsOn(id, day);
  const taskSeconds = (id: string) =>
    data.sessions.filter((s) => s.taskId === id).reduce((sum, s) => sum + s.seconds, 0) +
    (current?.taskId === id ? currentElapsed : 0);
  const projectSeconds = (id: string) =>
    sessionsToday.reduce(
      (sum, s) => sum + (taskIn(data, s.taskId)?.projectId === id ? secondsInDay(s, day) : 0),
      0,
    ) + (activeProject?.id === id ? liveToday : 0);
  // With a plan for the selected task now or later today, a pomodoro is offered as long as what is
  // left of it, unless the minutes were set by hand for that task.
  function planLeft(taskId: string) {
    const end = dayRange(recordDay(now)).end;
    const plan = data?.plans
      .filter((p) => p.taskId === taskId && p.endAt > now && p.startAt < end)
      .sort((a, b) => a.startAt - b.startAt)[0];
    return plan
      ? Math.min(240, Math.max(1, Math.ceil((plan.endAt - Math.max(now, plan.startAt)) / 60000)))
      : null;
  }
  const left = selected ? planLeft(selected.id) : null,
    offered = selected && left ? (typed[selected.id] ?? String(left)) : minutes;
  const validMinutes =
      Number.isInteger(Number(offered)) && Number(offered) >= 1 && Number(offered) <= 240,
    // A length half typed for this task must not cost the session that is stopped for it.
    startMinutes = validMinutes ? Number(offered) : data?.settings.defaultMinutes || 30,
    startLength = mode === 'pomo' ? `${startMinutes}분` : '자율 측정';
  /** Goes to an event on the day it is on, and opens its card there. */
  function openEvent(id: string, on: string) {
    setView('timeline');
    setDay(on);
    if (single) setShowTimer(false);
    if (!phone) setSidebar(false);
    // The day is drawn first; what is opened stands beside its place there.
    let tries = 0;
    const look = () => {
      const row = [...document.querySelectorAll<HTMLElement>('[data-key], [data-event]')].find(
        (one) => one.dataset.key === `event:${id}` || one.dataset.event === id,
      );
      if (row) {
        row.scrollIntoView({ block: 'nearest' });
        cards.hold(row, on, id);
      } else if (++tries < 20) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }
  /** The day of an event that is meant by its focus: the one timed now, or the last one there was. */
  function openSubject(t: Subject) {
    if (!data) return;
    const { timer } = data,
      timed = timer?.taskId === t.id ? timer.event : undefined,
      last = data.sessions.find((s) => s.taskId === t.id),
      at = timed?.start ?? last?.startedAt ?? now,
      near = calendarEvents(data, at - 86400000 * 2, at + 86400000 * 2)
        .filter((event) => keyOf(event) === t.event.key)
        .sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at)),
      found = near.find((event) => event.id === timed?.id) || near[0];
    if (found)
      return openEvent(found.id, found.allDay ? dayKey(new Date(at)) : recordDay(found.start));
    // The event itself is gone; its focus still stands on the day it was.
    setView('timeline');
    setDay(recordDay(at));
  }
  // Moves on to an event, one of the app's own or a connected calendar's.
  async function startEvent(event: CalendarEvent) {
    await act(async () => {
      if (current && current.taskId === subjectOf(data!, event)?.id) return;
      if (current) {
        await api.command('timer:stop');
        setToast('이전 업무의 집중 기록을 저장했어요.');
      }
      await api.command('timer:event', { event: eventInput(event) });
    });
  }
  /** Asks what each of these times was for: the session being timed, or records without a name. */
  function nameTime(ids: string[], anchor: HTMLElement | null) {
    setPicker(null);
    // Pressing the control that asked puts the question away again.
    setNaming((old) => (old && anchor && old.anchor === anchor ? null : { ids, anchor }));
  }
  /** Those of the day that is looked at, the one being timed among them. */
  const unnamedHere = () => {
    if (!data) return [];
    const { timer } = data;
    return [
      ...unnamedOn(data, day).map((session) => session.id),
      ...(timer && isLoose(taskIn(data, timer.taskId)) && recordDay(now) === day ? [timer.id] : []),
    ];
  };
  /** Keeps the answer, and goes on to the next time that is asked about. */
  async function giveName(id: string, { input, title }: Named) {
    const running = data?.timer?.id === id;
    setNaming((old) => (old && old.ids.length > 1 ? { ...old, ids: old.ids.slice(1) } : null));
    const named = await run<{ undo?: number }>(
      running ? 'timer:name' : 'session:update',
      running ? input : { id, ...input },
    );
    if (!named) return;
    const said = after(`‘${title}’`, '으로', '로');
    if (running && named.undo === undefined)
      setToast(`${said} 재고 있어요.`, {
        label: '되돌리기',
        run: () => void run('timer:name', { back: true }),
      });
    else undoable(running ? `${said} 재고 있어요.` : `${said} 적었어요.`, named.undo);
  }
  function selectTask(t: Task) {
    if (isLoose(t)) return nameTime(unnamedHere(), null);
    if (isSubject(t)) return openSubject(t);
    if (t.archived || data?.projects.find((p) => p.id === t.projectId)?.archived) {
      setView('archive');
      return;
    }
    // Only looked at: a session being timed goes on with its own task.
    setSelectedId(t.id);
    setShowTimer(true);
    // A phone shows the task as a sheet over whatever page is open, 더보기 included.
    if (!phone) setSidebar(false);
    setOpenFolders((old) => new Set([...old, t.projectId]));
  }
  // "바로 시작" in a menu: open the task and start it with the default mode and length.
  async function startTask(t: Task) {
    if (t.completed || t.archived || !data) return;
    await act(async () => {
      if (current && current.taskId !== t.id) {
        await api.command('timer:stop');
        setToast('이전 업무의 집중 기록을 저장했어요.');
      }
      setSelectedId(t.id);
      setShowTimer(true);
      // A phone shows the task as a sheet over whatever page is open, 더보기 included.
      if (!phone) setSidebar(false);
      setOpenFolders((old) => new Set([...old, t.projectId]));
      if (current?.taskId !== t.id)
        await api.command('timer:start', {
          taskId: t.id,
          mode: data.settings.defaultMode,
          minutes: planLeft(t.id) ?? data.settings.defaultMinutes,
        });
    });
  }
  // Moves on to the first unfinished task in today's queue that is not the one on screen.
  async function startNext() {
    if (!data) return;
    const next = dayQueue(data, recordDay(now), recordDay(now)).find(
      (t) => !t.completed && t.id !== selectedId && t.id !== current?.taskId,
    );
    if (!next) return;
    await act(async () => {
      await api.command('queue:next', { skip: selectedId || '' });
      if (current) setToast('이전 업무의 집중 기록을 저장했어요.');
      setSelectedId(next.id);
      setShowTimer(true);
      setOpenFolders((old) => new Set([...old, next.projectId]));
    });
  }
  async function toggleTimer() {
    await act(async () => {
      if (current?.taskId === selectedId)
        await api.command(current.status === 'running' ? 'timer:pause' : 'timer:resume');
      else if (selected && !selected.completed) {
        if (current) {
          await api.command('timer:stop');
          setToast('이전 업무의 집중 기록을 저장했어요.');
        }
        await api.command('timer:start', { taskId: selected.id, mode, minutes: startMinutes });
      }
      // Nothing chosen: the time runs, and what it was for can be said whenever they like.
      else if (!selected && !current)
        await api.command('timer:loose', { mode, minutes: startMinutes });
    });
  }
  const openSettings = () => setDialog({ type: 'settings' });
  // Without a project the task goes in 미분류, so that the first day can begin with a task.
  const newTask = (title?: string) =>
    setDialog({
      type: 'task',
      title,
      projectId:
        (!project?.isInbox ? project?.id : undefined) ||
        activeProjects[0]?.id ||
        inboxId(data.projects),
    });
  /** An event on the day that is looked at, at its first free hour. */
  const newEvent = () => {
    const today = recordDay(now),
      key = view === 'timeline' ? day : today,
      start = freeHour(read.current?.book.of(key) || [], key, now, today);
    setDialog({ type: 'event', start, end: start + 3600000 });
  };
  // Ctrl+B (or the button): shows and hides the project list, whichever form it is in.
  const toggleSidebar = (byKeyboard = false) => {
    clearTimeout(hoverTimer.current);
    if (!narrow) {
      setSidebarHidden(!sidebarHidden);
      setSidebar(false);
      return;
    }
    const open = sidebar !== 'pinned';
    setSidebar(open ? 'pinned' : false);
    if (open && byKeyboard)
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('.sidebar .project-tree button')?.focus(),
      );
  };
  // The day screen has its own row of tools; the other views share this one.
  const newTaskTool = (
    <button onClick={() => newTask()}>
      <Plus className="tool-icon" />새 업무
    </button>
  );
  const viewTools = (
    <>
      {newTaskTool}
      <span className="search-box">
        <input
          ref={searchRef}
          aria-label="업무 검색"
          placeholder="업무, 태그 검색"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {search && (
          <IconButton label="검색 지우기" onClick={() => setSearch('')}>
            <X />
          </IconButton>
        )}
      </span>
    </>
  );
  const views = ['timeline', 'calendar', 'tasks', 'stats', 'archive'] as const;
  shortcut.current = (event) => {
    if (isWidget || !data.onboarded) return;
    const mod = isMac ? event.metaKey : event.ctrlKey,
      typing = (event.target as Element).matches?.(
        'input:not([type="checkbox"], [type="radio"], [type="range"]), textarea, select, [contenteditable]',
      );
    // Back and on again through what was looked at, from anywhere but a window that is open.
    const back = isMac
        ? mod && event.code === 'BracketLeft'
        : event.altKey && event.key === 'ArrowLeft',
      on = isMac
        ? mod && event.code === 'BracketRight'
        : event.altKey && event.key === 'ArrowRight';
    if ((back || on) && !dialog && !overlayOpen()) {
      event.preventDefault();
      cards.close();
      if (back) travel.back();
      else travel.on();
      return;
    }
    if (dialog || overlayOpen()) return;
    if (!mod && !event.altKey && !typing && !event.shiftKey) {
      if (view !== 'timeline' && view !== 'calendar') return;
      // A thing that has the arrow keys for itself keeps them.
      if ((event.target as Element).closest?.('[role="listbox"], [role="menu"], [role="slider"]'))
        return;
      if (cards.shown?.held) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
        askTurn(event.key === 'ArrowLeft' ? -1 : 1);
      else if (event.code === 'KeyT') askTurn(0);
      else return;
      return event.preventDefault();
    }
    if (!mod || event.altKey) return;
    // Larger, smaller and back, as in a browser. A browser does this by itself.
    if (!isWeb && ['=', '+', '-', '0'].includes(event.key)) {
      event.preventDefault();
      const { textSize } = data.settings;
      return void run('settings:update', {
        textSize: event.key === '0' ? 100 : nextSize(textSize, event.key === '-' ? -1 : 1),
      });
    }
    if (event.code === 'KeyZ' || (event.code === 'KeyY' && !isMac)) {
      // In a box of text it is the text that is meant.
      if (typing) return;
      event.preventDefault();
      cards.close();
      return void stepBack(event.shiftKey || event.code === 'KeyY');
    }
    if (event.shiftKey) {
      if (event.code !== 'KeyN') return;
      event.preventDefault();
      return newEvent();
    }
    const digit = /^Digit([1-5])$/.exec(event.code);
    if (event.code === 'KeyB') toggleSidebar(true);
    else if (event.code === 'KeyN') newTask();
    else if (event.code === 'KeyK') setFinding(true);
    else if (event.code === 'Slash') setDialog({ type: 'keys' });
    else if (event.code === 'KeyF') {
      // Statistics have nothing to search; every task does.
      if (view === 'stats') setView('tasks');
      // In a one-column window the search box is behind the timer.
      if (!searchRef.current?.offsetParent) {
        setShowTimer(false);
        setShowList(false);
      }
      requestAnimationFrame(() => {
        searchRef.current?.focus();
        searchRef.current?.select();
      });
    } else if (event.code === 'Comma') openSettings();
    else if (event.code === 'KeyE' && selected) setDialog({ type: 'task', task: selected });
    else if (event.code === 'KeyP') {
      // Under the task's name when the timer shows one, otherwise at the top of the window.
      setShowTimer(true);
      setSidebar(false);
      requestAnimationFrame(() => {
        const anchor = [
          ...document.querySelectorAll<HTMLElement>(`[${SWITCH}="task"], [${SWITCH}="any"]`),
        ].find((element) => element.offsetParent);
        setPicker({
          anchor: anchor || null,
          projectId: anchor?.getAttribute(SWITCH) === 'task' ? selected?.projectId : undefined,
        });
      });
    } else if (digit) setView(views[Number(digit[1]) - 1]);
    else return;
    event.preventDefault();
  };
  if (isWidget)
    return (
      <MiniTimer
        data={data}
        now={now}
        error={error}
        command={(name, payload) => void run(name, payload)}
        clearError={() => setError('')}
      />
    );
  if (!data.onboarded)
    return (
      <Onboarding
        data={data}
        onFinish={async ({ useMode, ...profile }) => {
          await api.command('settings:update', modeDefaults(useMode));
          await api.command('onboarding:done', profile);
        }}
      />
    );
  const today = recordDay(now),
    calendarDay = dayKey(new Date(now));
  const chip = !current
    ? ''
    : data.settings.clockDisplay === 'hidden'
      ? '· · ·'
      : clock(
          current.mode === 'pomo' && data.settings.clockDisplay !== 'elapsed'
            ? Math.ceil(current.targetSeconds - currentElapsed)
            : currentElapsed,
        );
  // Read from the records each time, so that one corrected or deleted meanwhile is not shown as it was.
  const endedSession = ended && data.sessions.find((s) => s.id === ended.id),
    endedDay = endedSession ? recordDay(endedSession.endedAt - 1) : '';
  const finished =
    ended && endedSession
      ? { session: endedSession, total: secondsOn(endedDay), at: ended.at }
      : null;
  /** Says what was done, with the way to take it back, however many steps it took. */
  const undoable = (message: string, ...steps: (number | undefined)[]) => {
    const real = steps.filter((step): step is number => step !== undefined);
    setToast(
      message,
      real.length
        ? {
            label: '되돌리기',
            run: () =>
              void (async () => {
                for (const step of real.reverse()) if (!(await run('undo', { step }))) return;
                setToast('원래대로 되돌렸어요.');
              })(),
          }
        : undefined,
    );
  };
  /** Ticks a task off, or one time of a plan that comes round again; and takes the tick back. */
  const finish = async (task: Task, done: boolean, plan?: Plan) => {
    if (done && settings.tapSound) tap('done', settings.soundVolume);
    if (plan?.seriesId) {
      const result = await run<{ undo?: number }>('plan:done', { id: plan.id, done });
      if (result) undoable(done ? '계획 하나를 끝냈어요.' : '완료를 취소했어요.', result.undo);
      return;
    }
    const result = await run<Task & { undo?: number }>('task:complete', {
      id: task.id,
      completed: done,
    });
    if (!result) return;
    // One that repeats goes on to its next day instead of leaving the list.
    const next =
      done && task.repeat && result.dueDate && result.dueDate !== task.dueDate
        ? ` 다음은 ${shortDay(result.dueDate)}이에요.`
        : '';
    undoable(done ? `업무를 끝냈어요.${next}` : '완료를 취소했어요.', result.undo);
  };
  /** The last change taken back, or done again: what Ctrl+Z means outside a box of text. */
  const stepBack = async (forward = false) => {
    // What has just been said to be done is what is meant, where it has a way of its own.
    if (!forward && note?.way?.label === '되돌리기') {
      const { way } = note;
      setNote(null);
      return way.run();
    }
    if (!forward && !data.undo) return setToast('되돌릴 것이 없어요.');
    const done = await run<{ name: string }>(forward ? 'redo' : 'undo');
    if (done?.name)
      setToast(
        `${forward ? '다시 했어요' : '되돌렸어요'}: ${done.name}`,
        forward ? undefined : { label: '다시 실행', run: () => void stepBack(true) },
      );
  };
  const projectOf = (task?: Task | null) => projectIn(data, task);
  // What each day holds, as far as the calendar's search lets it through. It is read again only
  // when the records are other ones: the clock redraws the window four times a second.
  const looked = view === 'calendar' ? search : '';
  if (read.current?.data !== data || read.current.search !== looked)
    read.current = {
      data,
      search: looked,
      book: dayBook(data, looked ? { search: looked, matches: matching } : {}),
    };
  const { book } = read.current;
  // The event that is on, and not let go of: what the timer begins with nothing chosen.
  const onNow = eventAtHand(data, eventsNear(data, now), now);
  const ctx: Ctx = {
    data,
    now,
    day,
    today,
    current,
    selectedId,
    chip,
    finished,
    clearFinished: () => setEnded(null),
    project: projectOf,
    projectName: (task) => {
      const found = projectOf(task);
      if (found?.isEvents && isSubject(task)) return calendarName(task, data);
      return projectTitle(found).replace('[Coursework] ', '');
    },
    selectTask,
    startTask: (task) => void startTask(task),
    startEvent: (event) => void startEvent(event),
    openEvent,
    open: (next) => {
      // On a phone 더보기 is a page, and what opens over it leads back to it.
      if (!phone) setSidebar(false);
      setDialog(next);
    },
    menu: (event, label, items) => {
      event.preventDefault();
      setMenu({ ...menuPoint(event), label, items });
    },
    taskMenu: (event, task, first) => {
      const p = projectOf(task);
      // What an event's focus is kept under has nothing to be done with but its records.
      if (isLoose(task))
        ctx.menu(event, task.title, [
          { label: '이름 붙이기', onSelect: () => ctx.nameTime(unnamedHere(), null) },
          ...(first?.length ? [null, ...first] : []),
        ]);
      else if (isSubject(task))
        ctx.menu(event, task.title, [
          { label: '일정 열기', onSelect: () => openSubject(task) },
          null,
          ...(first || []),
        ]);
      else if (p) taskMenu(event, p, task, first, false);
    },
    // On a Mac time is set aside in Apple's own calendar.
    carried: (!isMac && drag?.kind === 'task' && data.tasks.find((t) => t.id === drag.id)) || null,
    carry: (task) =>
      task ? setDrag({ kind: 'task', id: task.id, home: task.projectId }) : endDrag(),
    planTask: (task, startAt) =>
      void run<Plan & { undo?: number }>('plan:add', {
        taskId: task.id,
        startAt,
        endAt: startAt + 3600000,
        google: settings.googlePlans && data.google.connected && !!settings.googleEnabled,
      }).then((plan) => {
        if (!plan) return;
        if (view === 'calendar') setFlash({ id: `plan:${plan.id}`, day: recordDay(startAt) });
        undoable(`${timeOf(startAt)}에 한 시간 계획을 넣었어요.`, plan.undo);
      }),
    // Pressing the control that opened the list closes it again.
    pick: (anchor, projectId) => {
      setNaming(null);
      setPicker((old) => (old && old.anchor === anchor ? null : { anchor, projectId }));
    },
    nameTime,
    run,
    toast: setToast,
    undoable,
    finish: (task, done, plan) => void finish(task, done, plan),
    book,
    cards,
    point: (id, on) => {
      setFlash({ id, day: on });
      // On the day screen a thing that went to another day is followed there.
      if (view === 'timeline') setDay(on);
    },
    taskSeconds,
    dayTaskSeconds,
    projectSeconds,
  };
  // The first of the times asked about that still has no name. One that was being timed when it was
  // asked about may be a record by now.
  const asked = naming?.ids.flatMap((id) => {
    if (current?.id === id && isLoose(activeTask))
      return [{ id, running: true, from: current.startedAt, to: now, when: '' }];
    const session = data.sessions.find((one) => one.id === id);
    if (!session || !isLoose(taskIn(data, session.taskId))) return [];
    const { startedAt, endedAt, seconds } = session,
      on = recordDay(startedAt);
    return [
      {
        id,
        running: false,
        from: startedAt,
        to: endedAt,
        when: `${on === today ? '' : `${shortDay(on)} `}${timeOf(startedAt)} – ${timeOf(endedAt)} · ${seconds < 60 ? '1분 미만' : span(seconds)}`,
      },
    ];
  })[0];
  // The project list: in the order it is set to, with rows that can be dragged to a new place.
  const shownProjects = arrangeProjects(activeProjects, settings.projectSort),
    listed = (p: Project) =>
      arrangeTasks(
        allTasks.filter((t) => t.projectId === p.id && visibleOnDay(t) && matching(t)),
        settings.listSort,
      );
  const queue = dayQueue(data, today, today);
  const moved = (ids: string[], id: string, targetId: string, after: boolean) => {
    const rest = ids.filter((item) => item !== id);
    rest.splice(rest.indexOf(targetId) + (after ? 1 : 0), 0, id);
    return rest;
  };
  // Moving anything by hand makes the arrangement on screen the saved one, with that item in its
  // new place. The main process switches the list to the hand-made order in the same step.
  const placeProject = (id: string, targetId: string, after: boolean) =>
    void run('order:set', {
      projects: moved(
        shownProjects.map((p) => p.id),
        id,
        targetId,
        after,
      ),
    });
  const placeTask = (p: Project, id: string, targetId: string, after: boolean) => {
    const tasks: Record<string, string[]> = {};
    if (settings.listSort !== 'manual')
      for (const other of activeProjects) tasks[other.id] = listed(other).map((t) => t.id);
    tasks[p.id] = moved(
      listed(p).map((t) => t.id),
      id,
      targetId,
      after,
    );
    void run('order:set', { tasks });
  };
  const dropClass = (id: string) =>
    `${drag?.id === id ? ' dragging' : ''}${over?.id === id ? (over.into ? ' drop-into' : over.after ? ' drop-after' : ' drop-before') : ''}`;
  const hoverRow = (event: DragEvent<HTMLElement>, id: string) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect(),
      after = event.clientY > rect.top + rect.height / 2;
    if (over?.id !== id || over.after !== after) setOver({ id, after });
  };
  const endDrag = () => {
    setDrag(null);
    setOver(null);
  };
  const sortMenu = (event: MouseEvent) =>
    ctx.menu(event, '목록 정렬', [
      { heading: '프로젝트 순서' },
      ...PROJECT_ORDERS.map(([value, label]) => ({
        label,
        checked: settings.projectSort === value,
        onSelect: () => void run('settings:update', { projectSort: value }),
      })),
      null,
      { heading: '업무 순서' },
      ...TASK_ORDERS.map(([value, label]) => ({
        label,
        checked: settings.listSort === value,
        onSelect: () => void run('settings:update', { listSort: value }),
      })),
    ]);
  const otherSpaces = data.spaces.list.filter((space) => !space.current);
  const projectMenu = (event: MouseEvent, p: Project) => {
    const at = shownProjects.indexOf(p),
      // Loaded from a make-up and still without the dates they had there.
      undated = data.tasks.filter(
        (t) => t.projectId === p.id && t.needsDate && !t.archived && !t.completed,
      );
    ctx.menu(event, p.name, [
      { label: '프로젝트 수정', onSelect: () => ctx.open({ type: 'project', project: p }) },
      { label: '업무 추가', onSelect: () => ctx.open({ type: 'task', projectId: p.id }) },
      null,
      // The project's tasks and steps, kept under a name for the next project like it.
      {
        label: '구성 저장',
        disabled: !data.tasks.some((t) => t.projectId === p.id && !t.archived),
        onSelect: () => ctx.open({ type: 'template', mode: 'save', project: p }),
      },
      {
        label: '구성 불러오기',
        onSelect: () => ctx.open({ type: 'template', mode: 'load', project: p }),
      },
      {
        label: '구성 링크 보내기',
        disabled: !data.tasks.some((t) => t.projectId === p.id && !t.archived),
        onSelect: () => ctx.open({ type: 'sendMakeUp', from: { projectId: p.id } }),
      },
      ...(undated.length
        ? [
            {
              label: `날짜 정하기 (${undated.length})`,
              onSelect: () => ctx.open({ type: 'dates', taskIds: undated.map((t) => t.id) }),
            },
          ]
        : []),
      null,
      ...(at >= 0 && shownProjects.length > 1
        ? [
            {
              label: '위로 옮기기',
              disabled: at <= 0,
              onSelect: () => placeProject(p.id, shownProjects[at - 1].id, false),
            },
            {
              label: '아래로 옮기기',
              disabled: at >= shownProjects.length - 1,
              onSelect: () => placeProject(p.id, shownProjects[at + 1].id, true),
            },
            null,
          ]
        : []),
      {
        label: '프로젝트 복제',
        onSelect: () =>
          void run<Project & { undo?: number }>('project:copy', { id: p.id }).then((copy) => {
            if (!copy) return;
            setOpenFolders((old) => new Set([...old, copy.id]));
            undoable(`${after(`‘${copy.name}’`, '을', '를')} 만들었어요.`, copy.undo);
          }),
      },
      ...(otherSpaces.length
        ? [
            {
              label: '다른 워크스페이스로',
              more: otherSpaces.map((space) => ({
                label: space.name,
                onSelect: () => ctx.open({ type: 'sendProject', project: p, space }),
              })),
            },
          ]
        : []),
      {
        label: p.archived ? '프로젝트 복원' : '프로젝트 보관',
        onSelect: () =>
          void run<{ undo?: number }>('project:archive', {
            id: p.id,
            archived: !p.archived,
          }).then(
            (result) =>
              result &&
              undoable(
                p.archived
                  ? '프로젝트를 복원했어요.'
                  : '프로젝트를 보관했어요. 아카이브에서 복원할 수 있어요.',
                result.undo,
              ),
          ),
      },
      {
        label: '프로젝트 삭제',
        danger: true,
        onSelect: () => ctx.open({ type: 'project', project: p, remove: true }),
      },
    ]);
  };
  const taskMenu = (
    event: MouseEvent,
    p: Project,
    task: Task,
    first: MenuEntry[] = [],
    // On a day tasks stand by their times: there is no place in a list to move them to.
    listedHere = true,
  ) => {
    const open = listed(p).filter((t) => !t.completed),
      at = open.findIndex((t) => t.id === task.id),
      queued = queue.some((t) => t.id === task.id),
      changes = taskChanges(ctx, [task]);
    // Under what can be done with a plan or a record, it is said that these are about the task.
    const its = first.length ? '업무 ' : '';
    const entries: MenuEntry[] = [
      ...first,
      { label: `${its}수정`, onSelect: () => ctx.open({ type: 'task', task }) },
    ];
    if (!task.completed) {
      if (current?.taskId !== task.id)
        entries.push({ label: '바로 시작', onSelect: () => void startTask(task) });
      entries.push({
        label: queued ? '오늘 큐에서 빼기' : '오늘 큐에 담기',
        onSelect: () => {
          void changeTasks(
            ctx,
            [task],
            { queueDay: queued ? '' : today },
            queued ? '오늘 큐에서 뺐어요.' : '오늘 큐에 담았어요.',
          );
        },
      });
    }
    entries.push({
      label: task.completed ? '완료 취소' : '업무 완료',
      onSelect: () => void finish(task, !task.completed),
    });
    if (task.completed) entries.push(null, changes.move);
    else entries.push(null, changes.dueDate, changes.queueLater, changes.importance, changes.move);
    if (listedHere && !task.completed && at >= 0)
      entries.push(
        null,
        {
          label: '위로 옮기기',
          disabled: at <= 0,
          onSelect: () => placeTask(p, task.id, open[at - 1].id, false),
        },
        {
          label: '아래로 옮기기',
          disabled: at >= open.length - 1,
          onSelect: () => placeTask(p, task.id, open[at + 1].id, true),
        },
      );
    entries.push(
      null,
      {
        label: `${its}복제`,
        onSelect: () =>
          void run<Task & { undo?: number }>('task:copy', { id: task.id }).then(
            (copy) => copy && undoable('업무를 복제했어요.', copy.undo),
          ),
      },
      { label: `${its}보관`, onSelect: () => archiveTasks(ctx, [task]) },
      { label: `${its}삭제`, danger: true, onSelect: () => deleteTasks(ctx, [task]) },
    );
    ctx.menu(event, task.title, entries);
  };
  const openDay = (key: string) => {
    setDay(key);
    setView('timeline');
  };
  // Under the name of the open space: the others to move to, and the way to a new one. The
  // user's own name is the app's, not a space's, and is changed from here too.
  const enterSpace = (space: Space) =>
    void act(async () => {
      const result = await api.command<{ saved: boolean }>('space:open', { id: space.id });
      setToast(
        `‘${space.name}’ 워크스페이스를 열었어요.${result.saved ? ' 측정 중이던 세션은 저장했어요.' : ''}`,
      );
    });
  const spaceMenu: Pick<MenuState, 'label' | 'items'> = {
    label: '워크스페이스',
    items: spaceMenuItems({
      data,
      enter: enterSpace,
      open: ctx.open,
      title: data.settings.username ? `${data.settings.username}님` : '',
    }),
  };
  // The lists beside a screen that shows no day of its own are today's.
  const panelDay = view === 'timeline' ? day : today;
  // On a phone the selected task comes up as a sheet, and the lists are a screen of their own.
  const sideShown = phone ? showList : showList || !!(showTimer && selected);
  const phoneTab: PhoneTab | null = sideShown
    ? 'tasks'
    : view === 'timeline'
      ? 'today'
      : view === 'calendar' || view === 'stats'
        ? view
        : null;
  // What the open screen is called: as the list of screens names it, or the day that is shown.
  const shownDate = fromDay(day);
  const screenName =
    view === 'timeline'
      ? day === today
        ? '오늘'
        : `${shownDate.getMonth() + 1}월 ${shownDate.getDate()}일`
      : { calendar: '달력', tasks: '모든 업무', stats: '통계', archive: '아카이브' }[view];
  return (
    <div
      className={`desktop-app${phone ? ' phone' : ''}${sideShown ? '' : ' panel-closed'}${sidebar ? ' sidebar-open' : ''}${sidebar === 'pinned' ? ' sidebar-pinned' : ''}${sidebarHidden ? ' sidebar-hidden' : ''}`}
    >
      <header className="titlebar">
        {/* The project list's button, only while the list is a drawer or put away. */}
        <button
          ref={toggleRef}
          className="icon-button sidebar-toggle"
          aria-label="프로젝트 목록"
          aria-expanded={drawer ? !!sidebar : true}
          title={`프로젝트 목록 (${keyLabel('B')})`}
          onPointerEnter={(event) => {
            // Resting on the button is enough; passing over it on the way elsewhere is not.
            if (event.pointerType !== 'mouse' || sidebar || !drawer) return;
            clearTimeout(hoverTimer.current);
            hoverTimer.current = window.setTimeout(() => setSidebar((now) => now || 'hover'), 120);
          }}
          onPointerLeave={() => clearTimeout(hoverTimer.current)}
          onClick={() => toggleSidebar()}
        >
          <PanelLeft />
        </button>
      </header>
      <div className="app-layout">
        <aside className="sidebar">
          {phone && <h1 className="phone-title">더보기</h1>}
          <div className="side-me">
            <SpaceButton
              space={data.spaces.list.find((space) => space.current)}
              onOpen={(at) => setMenu({ x: at.left, y: at.bottom + 4, ...spaceMenu })}
            />
            <button
              className="goal-button"
              aria-label="목표 수정"
              title={
                data.settings.goalDate
                  ? `${data.settings.goalName} · ${goalPeriod(data.settings.goalDate, data.settings.goalEndDate)} · 클릭하여 수정`
                  : '목표명과 목표 날짜 설정'
              }
              onClick={() => setDialog({ type: 'goal' })}
            >
              {data.settings.goalName && data.settings.goalDate ? (
                <>
                  <strong>{data.settings.goalName}</strong>
                  <b>
                    {goalCountdown(
                      data.settings.goalDate,
                      dayKey(new Date(now)),
                      data.settings.goalEndDate,
                    )}
                  </b>
                  {/* The other days counted down to are a press away. */}
                  {data.goals.length > 1 && <em className="num">+{data.goals.length - 1}</em>}
                </>
              ) : (
                <span>목표 설정</span>
              )}
            </button>
          </div>
          <nav className="main-nav">
            <button
              className={view === 'timeline' ? 'active' : ''}
              data-nav="timeline"
              onClick={() => {
                setView('timeline');
                setDay(recordDay(Date.now()));
              }}
            >
              {!phone && <Icon name="today" />}
              오늘
            </button>
            <button
              className={view === 'calendar' ? 'active' : ''}
              data-nav="calendar"
              onClick={() => setView('calendar')}
            >
              {!phone && <Icon name="calendar" />}
              달력
            </button>
            {phone && (
              <button onClick={() => setFinding(true)}>
                <i className="more-tile" aria-hidden="true">
                  <Search size={17} />
                </i>
                찾기
                <ChevronRight className="more-go" size={18} aria-hidden="true" />
              </button>
            )}
            <button className={view === 'tasks' ? 'active' : ''} onClick={() => setView('tasks')}>
              {phone ? (
                <i className="more-tile" aria-hidden="true">
                  <Icon name="tasks" />
                </i>
              ) : (
                <Icon name="tasks" />
              )}
              모든 업무<span>{pendingTasks.length || ''}</span>
              {phone && <ChevronRight className="more-go" size={18} aria-hidden="true" />}
            </button>
            <button
              className={view === 'stats' ? 'active' : ''}
              data-nav="stats"
              onClick={() => setView('stats')}
            >
              {!phone && <Icon name="stats" />}
              통계
            </button>
            <button
              className={view === 'archive' ? 'active' : ''}
              onClick={() => setView('archive')}
            >
              {phone ? (
                <i className="more-tile" aria-hidden="true">
                  <Icon name="archive" />
                </i>
              ) : (
                <Icon name="archive" />
              )}
              아카이브
              {phone && <ChevronRight className="more-go" size={18} aria-hidden="true" />}
            </button>
          </nav>
          <div className="sidebar-section-title">
            <span>프로젝트</span>
            <button
              className="icon-button sidebar-sort"
              aria-label="목록 정렬"
              aria-haspopup="menu"
              title="목록 순서"
              onClick={sortMenu}
            >
              순서
            </button>
            <IconButton label="새 프로젝트" onClick={() => setDialog({ type: 'project' })}>
              <Plus />
            </IconButton>
          </div>
          <div className="project-tree">
            {activeProjects.length === 0 && (
              <button
                className="project-empty-start"
                onClick={() => setDialog({ type: 'project' })}
              >
                아직 프로젝트가 없어요.
                <span>
                  <Plus size={13} />첫 프로젝트 만들기
                </span>
              </button>
            )}
            {shownProjects.map((p) => (
              <div
                className={`project-group${dropClass(p.id)}`}
                key={p.id}
                onDragOver={(event) => {
                  if (drag?.kind === 'project' && drag.id !== p.id) hoverRow(event, p.id);
                  // A task let go anywhere on another project becomes one of its own.
                  if (drag?.kind === 'task' && drag.home !== p.id) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    if (over?.id !== p.id) setOver({ id: p.id, after: false, into: true });
                  }
                }}
                onDrop={(event) => {
                  if (!drag || over?.id !== p.id) return;
                  event.preventDefault();
                  if (drag.kind === 'project') placeProject(drag.id, p.id, over.after);
                  else {
                    const task = data.tasks.find((t) => t.id === drag.id);
                    if (task) {
                      void changeTasks(
                        ctx,
                        [task],
                        { projectId: p.id },
                        `업무를 ‘${p.name}’ 프로젝트로 옮겼어요.`,
                      );
                      setOpenFolders((old) => new Set([...old, p.id]));
                    }
                  }
                  endDrag();
                }}
              >
                <div
                  className="project-row"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', p.name);
                    setDrag({ kind: 'project', id: p.id, home: '' });
                  }}
                  onDragEnd={endDrag}
                  onContextMenu={(event) => projectMenu(event, p)}
                >
                  <button
                    className="project-toggle"
                    aria-expanded={openFolders.has(p.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Delete')
                        setDialog({ type: 'project', project: p, remove: true });
                    }}
                    onClick={() =>
                      setOpenFolders((old) => {
                        const next = new Set(old);
                        next.has(p.id) ? next.delete(p.id) : next.add(p.id);
                        return next;
                      })
                    }
                  >
                    {phone ? (
                      // The same picture the project's capsules carry on the day.
                      <b className="more-tile pc" style={{ '--pc': p.color } as CSSProperties}>
                        {projectPicture(p) ? (
                          <Picture name={projectPicture(p)} size={18} />
                        ) : (
                          [...p.name.trim()][0]
                        )}
                      </b>
                    ) : (
                      <i className="pc" style={{ '--pc': p.color } as CSSProperties} />
                    )}
                    <span title={p.name}>{p.name}</span>
                    <em>{pendingTasks.filter((t) => t.projectId === p.id).length || ''}</em>
                  </button>
                  <IconButton
                    label={`${p.name} 수정`}
                    className="project-edit"
                    onClick={() => setDialog({ type: 'project', project: p })}
                  >
                    <MoreHorizontal />
                  </IconButton>
                  <IconButton
                    label={`${p.name}에 업무 추가`}
                    onClick={() => setDialog({ type: 'task', projectId: p.id })}
                  >
                    <Plus />
                  </IconButton>
                </div>
                {openFolders.has(p.id) && (
                  <div className="project-tasks">
                    {listed(p).map((t) => {
                      // A task whose first day is still ahead waits, dimmed, until then.
                      const waiting = !t.completed && notStarted(t, calendarDay);
                      return (
                        <button
                          className={`task-tree-row ${selectedId === t.id ? 'selected' : ''} ${t.completed ? 'completed' : ''}${waiting ? ' upcoming' : ''}${dropClass(t.id)}`}
                          key={t.id}
                          draggable={!t.completed}
                          onClick={() => selectTask(t)}
                          onContextMenu={(event) => taskMenu(event, p, t)}
                          onKeyDown={(event) => {
                            if (event.key === 'Delete') deleteTasks(ctx, [t]);
                          }}
                          onDragStart={(event) => {
                            event.stopPropagation();
                            event.dataTransfer.effectAllowed = 'move';
                            event.dataTransfer.setData('text/plain', t.title);
                            setDrag({ kind: 'task', id: t.id, home: p.id });
                          }}
                          onDragEnd={endDrag}
                          onDragOver={(event) => {
                            // Tasks are reordered inside their own project, among the unfinished ones.
                            if (
                              drag?.kind === 'task' &&
                              drag.home === p.id &&
                              drag.id !== t.id &&
                              !t.completed
                            )
                              hoverRow(event, t.id);
                          }}
                          onDrop={(event) => {
                            if (drag?.kind !== 'task' || over?.id !== t.id) return;
                            event.preventDefault();
                            event.stopPropagation();
                            placeTask(p, drag.id, t.id, over.after);
                            endDrag();
                          }}
                        >
                          <span title={t.title}>{t.title}</span>
                          <small>
                            {current?.taskId === t.id ? (
                              <b className={current.status === 'running' ? 'on' : ''}>
                                {current.status === 'running' ? '집중 중' : '멈춤'}
                              </b>
                            ) : waiting ? (
                              `${shortDay(t.startDate)}부터`
                            ) : t.dueDate ? (
                              t.dueDate.slice(5).replace('-', '.')
                            ) : t.needsDate ? (
                              '날짜 미정'
                            ) : null}
                          </small>
                        </button>
                      );
                    })}
                    {!data.tasks.some((t) => t.projectId === p.id) && (
                      <button
                        className="empty-project"
                        onClick={() => setDialog({ type: 'task', projectId: p.id })}
                      >
                        + 첫 업무 추가
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="side-foot">
            {/* A new version: ready to put in place, or (on a Mac) out on GitHub. */}
            {(data.update.status === 'ready' || data.update.status === 'available') && (
              <button
                className="update-button"
                title={updateLine(data.update)}
                onClick={() =>
                  void run(
                    data.update.status === 'ready' && data.update.mode === 'auto'
                      ? 'update:apply'
                      : 'update:open',
                  )
                }
              >
                {data.update.status === 'ready' && data.update.mode === 'auto'
                  ? `새 버전 ${data.update.latest} 적용`
                  : `새 버전 ${data.update.latest}`}
              </button>
            )}
            <button onClick={() => setDialog({ type: 'guide' })}>
              {phone ? (
                <i className="more-tile" aria-hidden="true">
                  <Icon name="guide" />
                </i>
              ) : (
                <Icon name="guide" lit={false} />
              )}
              사용 안내
              {phone && <ChevronRight className="more-go" size={18} aria-hidden="true" />}
            </button>
            <button onClick={openSettings}>
              {phone ? (
                <i className="more-tile" aria-hidden="true">
                  <Icon name="settings" />
                </i>
              ) : (
                <Icon name="settings" lit={false} />
              )}
              {settingsLabel}
              {phone && <ChevronRight className="more-go" size={18} aria-hidden="true" />}
            </button>
          </div>
        </aside>
        <main
          key={view}
          className={`main-content ${view === 'timeline' ? 'day-main' : `view-main view-${view}`}`}
        >
          {view === 'timeline' ? (
            <DayView
              ctx={ctx}
              setDay={setDay}
              search={search}
              setSearch={setSearch}
              searchRef={searchRef}
              matches={matching}
              events={book.of(day).flatMap((item) => (item.event ? [item.event] : []))}
              startSelected={() => void toggleTimer()}
              newTask={newTask}
            />
          ) : view === 'calendar' ? (
            <CalendarView ctx={ctx} tools={viewTools} book={book} flash={flash} openDay={openDay} />
          ) : view === 'stats' ? (
            <Stats
              data={data}
              now={now}
              tools={newTaskTool}
              onToast={setToast}
              onError={setError}
              openReport={() => setDialog({ type: 'report' })}
              openDay={(key) => {
                setDay(key);
                setView('timeline');
              }}
            />
          ) : (
            <>
              <ViewHead
                title={view === 'tasks' ? '모든 업무' : '아카이브'}
                // With nothing to look through there is nothing to look for, or to put in order.
                tools={
                  data.tasks.some((task) => task.archived === (view === 'archive')) ||
                  data.projects.some((project) => project.archived && view === 'archive') ||
                  search
                    ? viewTools
                    : null
                }
                back={phone ? { label: '더보기', onClick: () => setSidebar('pinned') } : undefined}
              >
                {view === 'tasks' && data.tasks.some((task) => !task.archived) && (
                  <div className="task-filters">
                    <button
                      type="button"
                      className="task-choose"
                      aria-pressed={picking}
                      onClick={() => setPicking(!picking)}
                    >
                      {phone
                        ? picking
                          ? '그만'
                          : '고르기'
                        : picking
                          ? '그만 고르기'
                          : '여러 개 고르기'}
                    </button>
                    <label className="completed-visibility">
                      <input
                        type="checkbox"
                        checked={showPastCompleted}
                        onChange={(e) => setShowPastCompleted(e.target.checked)}
                      />
                      {phone ? '지난 완료 포함' : '지난 완료 업무 포함'}
                    </label>
                    <Choice
                      title="업무 정렬"
                      value={data.settings.taskSort}
                      onChange={(taskSort) => void run('settings:update', { taskSort })}
                      options={[
                        { value: 'recent', label: '목록 순서' },
                        { value: 'priority', label: '중요도순' },
                        { value: 'due', label: '마감순' },
                      ]}
                    />
                  </div>
                )}
              </ViewHead>
              <ProjectBoard
                key={view}
                ctx={ctx}
                search={search}
                newTask={newTask}
                archived={view === 'archive'}
                sort={view === 'archive' ? 'recent' : data.settings.taskSort}
                picking={picking}
                setPicking={setPicking}
                onMenu={(event, p, t) => taskMenu(event, p, t)}
                onProjectMenu={projectMenu}
                matching={(t) =>
                  matching(t) &&
                  (view === 'archive' ||
                    showPastCompleted ||
                    !t.completed ||
                    completionDay(t) === recordDay(now))
                }
              />
            </>
          )}
        </main>
        <aside className="insights">
          {phone && <h1 className="phone-title">업무</h1>}
          {phone ? null : selected && showTimer ? (
            <TaskPanel
              ctx={ctx}
              task={selected}
              onNext={() => void startNext()}
              onFold={() => setShowTimer(false)}
              onTag={setSearch}
              onStart={() => void toggleTimer()}
              length={startLength}
            />
          ) : (
            selected && (
              <button
                className="task-fold"
                {...{ [SWITCH]: 'any' }}
                onClick={() => setShowTimer(true)}
              >
                {selected.title} 펼치기
              </button>
            )
          )}
          <DayPlan
            data={data}
            day={panelDay}
            today={today}
            seconds={secondsOn(panelDay)}
            onOpen={selectTask}
            ctx={ctx}
            run={run}
            menu={phone ? ctx.menu : undefined}
          />
          <Unscheduled
            ctx={{
              ...ctx,
              day: panelDay,
              dayTaskSeconds: (id) => taskSecondsOn(id, panelDay),
            }}
            tasks={pendingTasks.filter(matching)}
            matches={matching}
            newTask={newTask}
          />
          {isMac && (
            <button className="connection-status" onClick={openSettings}>
              <span>
                Apple 연동
                <small>
                  {data.apple.error
                    ? '연결 상태 확인 필요'
                    : data.settings.appleEnabled
                      ? '미리알림 · 캘린더 연결됨'
                      : '미리알림과 캘린더 연결하기'}
                </small>
              </span>
            </button>
          )}
          {/* Google Calendar, wherever it can be connected: on Windows it stands in for Apple's. */}
          {(settings.googleEnabled || (!isMac && data.google.available)) && (
            <button
              className="connection-status"
              onClick={() => setDialog({ type: 'settings', page: 'google' })}
            >
              <span>
                Google 캘린더
                <small>
                  {!settings.googleEnabled
                    ? 'Google 캘린더 연결하기'
                    : data.google.error || !data.google.connected
                      ? '연결 상태 확인 필요'
                      : data.google.busy
                        ? '동기화 중…'
                        : data.google.lastSync
                          ? `캘린더 연결됨 · 동기화 ${timeOf(data.google.lastSync)}`
                          : '캘린더 연결됨'}
                </small>
              </span>
            </button>
          )}
        </aside>
      </div>
      <button
        className="sidebar-backdrop"
        aria-label="프로젝트 목록 닫기"
        onClick={() => setSidebar(false)}
      />
      {/* In a single-column window the workspace and the tasks take turns; this is the switch. */}
      {phone ? (
        <PhoneNav
          tab={sidebar ? null : phoneTab}
          more={!!sidebar || (!sideShown && (view === 'tasks' || view === 'archive'))}
          onTab={(tab) => {
            setSidebar(false);
            if (tab === 'today' && phoneTab === 'today') setDay(recordDay(Date.now()));
            setShowTimer(false);
            setShowList(tab === 'tasks');
            if (tab !== 'tasks') setView(tab === 'today' ? 'timeline' : tab);
          }}
          onMore={() => toggleSidebar()}
          onAdd={(event) =>
            ctx.menu(event, '추가', [
              { label: '새 업무', onSelect: () => newTask() },
              { label: '새 일정', onSelect: newEvent },
              { label: '시간 계획 추가', onSelect: () => setDialog({ type: 'plan' }) },
              { label: '집중 기록 추가', onSelect: () => setDialog({ type: 'addSession' }) },
              null,
              { label: '새 프로젝트', onSelect: () => setDialog({ type: 'project' }) },
              { label: '구성 링크로 받기', onSelect: () => setDialog({ type: 'receive' }) },
              { label: '새 목표', onSelect: () => setDialog({ type: 'goal', fresh: true }) },
            ])
          }
        />
      ) : (
        // In a single-column window the open screen and the tasks take turns; this is the switch.
        // Its first button carries the name of the screen it brings back.
        <nav className="fold-switch" aria-label="화면 전환">
          <button
            aria-pressed={!sideShown}
            onClick={() => {
              setShowTimer(false);
              setShowList(false);
            }}
          >
            <Icon
              name={view === 'timeline' ? 'today' : view === 'tasks' ? 'tasks' : view}
              lit={!sideShown}
            />
            {screenName}
          </button>
          <button
            aria-pressed={sideShown}
            onClick={() => {
              setShowTimer(true);
              setShowList(true);
            }}
          >
            <Icon name="side" lit={sideShown} />
            업무
          </button>
        </nav>
      )}
      <TimerBar
        ctx={ctx}
        selected={selected}
        event={onNow}
        mode={mode}
        setMode={setMode}
        minutes={offered}
        setMinutes={(next) => {
          setMinutes(next);
          if (selected) setTyped((old) => ({ ...old, [selected.id]: next }));
        }}
        validMinutes={validMinutes}
        busy={busy}
        onToggle={() =>
          // An open session comes first, even while another (finished) task is being looked at.
          current
            ? void act(async () => {
                await api.command(current.status === 'running' ? 'timer:pause' : 'timer:resume');
              })
            : !selected && onNow
              ? void startEvent(onNow)
              : void toggleTimer()
        }
        onOpen={selectTask}
        sheet={timerSheet}
        setSheet={setTimerSheet}
      />
      {phone && selected && showTimer && (
        <PhoneSheet
          label={selected.title}
          className="task-sheet"
          onClose={() => setShowTimer(false)}
        >
          <TaskPanel
            ctx={ctx}
            task={selected}
            onNext={() => void startNext()}
            onFold={() => setShowTimer(false)}
            onTag={(tag) => {
              setSearch(tag);
              setShowTimer(false);
            }}
            onStart={() => void toggleTimer()}
            length={startLength}
            onFocus={() => {
              // Its own session is opened; anything else is started with the bar's settings.
              if (current?.taskId !== selected.id) void toggleTimer();
              setShowTimer(false);
              setTimerSheet(true);
            }}
          />
        </PhoneSheet>
      )}
      <DayCard ctx={ctx} cards={cards} book={book} openDay={openDay} />
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <IconButton label="오류 닫기" onClick={() => setError('')}>
            <X />
          </IconButton>
        </div>
      )}
      {(goalNote || note) && (
        <div className={`toast${!goalNote && note?.way ? ' answer' : ''}`} role="status">
          {goalNote || note!.text}
          {!goalNote && note?.way && (
            <button
              type="button"
              onClick={() => {
                const { run } = note.way!;
                setNote(null);
                run();
              }}
            >
              {note.way.label}
            </button>
          )}
        </div>
      )}
      {dialog?.type === 'guide' && (
        <Modal title="사용 안내" size="guide" onClose={() => setDialog(null)}>
          <UsageGuide />
        </Modal>
      )}
      {dialog?.type === 'profile' && (
        <ProfileDialog
          username={data.settings.username || ''}
          busy={busy}
          close={() => setDialog(null)}
          save={(username) =>
            act(async () => {
              await api.command('profile:update', { username });
              setDialog(null);
            })
          }
        />
      )}
      {dialog?.type === 'addSession' && (
        <Modal title="집중 기록 추가" onClose={() => setDialog(null)}>
          <SessionForm
            data={data}
            day={panelDay}
            taskId={dialog.taskId || selectedId || undefined}
            event={dialog.event}
            close={() => setDialog(null)}
            onSave={async (fields) => {
              const added = await api.command<{ undo?: number }>('session:add', fields);
              setDay(recordDay(fields.startedAt));
              setDialog(null);
              undoable('집중 기록을 추가했어요.', added?.undo);
            }}
          />
        </Modal>
      )}
      {dialog?.type === 'editSession' && (
        <Modal title="집중 기록 수정" onClose={() => setDialog(null)}>
          <SessionForm
            data={data}
            day={day}
            session={dialog.session}
            close={() => setDialog(null)}
            onSave={async (fields) => {
              const changed = await api.command<{ undo?: number }>('session:update', {
                id: dialog.session.id,
                taskId: fields.taskId,
                newTask: fields.newTask,
                event: fields.event,
                startedAt: fields.startedAt,
                endedAt: fields.endedAt,
              });
              setDialog(null);
              undoable('집중 기록을 수정했어요.', changed?.undo);
            }}
            onSplit={() => setDialog({ type: 'splitSession', session: dialog.session })}
          />
        </Modal>
      )}
      {dialog?.type === 'splitSession' && (
        <Modal title="기록 나누기" size="confirm" onClose={() => setDialog(null)}>
          <SplitForm
            data={data}
            session={dialog.session}
            close={() => setDialog(null)}
            onSave={async (at) => {
              const split = await api.command<{ undo?: number }>('session:split', {
                id: dialog.session.id,
                at,
              });
              setDialog(null);
              undoable('기록을 둘로 나눴어요.', split?.undo);
            }}
          />
        </Modal>
      )}
      {dialog?.type === 'plan' && (
        <Modal title="시간 계획 추가" onClose={() => setDialog(null)}>
          <PlanForm
            data={data}
            day={panelDay}
            taskId={dialog.taskId || selectedId || undefined}
            startAt={dialog.startAt}
            title={dialog.title}
            minutes={dialog.minutes}
            onSwitch={(kind, { title, start, end }) =>
              setDialog(
                kind === 'event'
                  ? { type: 'event', title, start, end }
                  : { type: 'task', title, dueDate: dayKey(new Date(start)) },
              )
            }
            close={() => setDialog(null)}
            onSave={async (fields) => {
              const plan = await api.command<Plan & Carried & { undo?: number }>(
                'plan:add',
                fields,
              );
              // Added from the calendar, it is pointed out there.
              if (view === 'calendar')
                setFlash({ id: `plan:${plan.id}`, day: recordDay(fields.startAt) });
              else openDay(recordDay(fields.startAt));
              setDialog(null);
              undoable(
                plan.googleError
                  ? `시간 계획은 저장했지만 Google 캘린더에는 넣지 못했어요. ${plan.googleError}`
                  : plan.googleLater
                    ? '시간 계획을 추가했어요. 인터넷이 이어지면 Google 캘린더에도 넣을게요.'
                    : plan.googleEventId
                      ? '시간 계획을 추가하고 Google 캘린더에도 넣었어요.'
                      : '시간 계획을 추가했어요.',
                plan.undo,
              );
            }}
          />
        </Modal>
      )}
      {dialog?.type === 'planDetail' && (
        <PlanDialog ctx={ctx} book={book} plan={dialog.plan} close={() => setDialog(null)} />
      )}
      {dialog?.type === 'task' && (
        <TaskDialog
          key={dialog.task?.id || 'new'}
          task={dialog.task}
          projectId={dialog.projectId}
          title={dialog.title}
          dueDate={dialog.dueDate}
          data={data}
          close={() => setDialog(null)}
          notify={setToast}
          onSave={(fields, progress) =>
            act(async () => {
              const task = await api.command<Task & { undo?: number }>(
                dialog.task ? 'task:update' : 'task:add',
                { ...fields, ...(dialog.task ? { id: dialog.task.id } : {}) },
              );
              const more = await api.command<{ undo?: number } | null>('task:extras', {
                id: task.id,
                ...progress,
              });
              setSelectedId(task.id);
              setShowTimer(true);
              setOpenFolders((old) => new Set([...old, task.projectId]));
              setDialog(null);
              undoable(
                dialog.task ? '업무를 저장했어요.' : '업무를 추가했어요.',
                task.undo,
                more?.undo,
              );
              // Written on the calendar, it is pointed out there.
              if (view === 'calendar' && fields.dueDate)
                setFlash({ id: `due:${task.id}`, day: fields.dueDate });
            })
          }
          onArchive={async () => {
            if (dialog.task) {
              setDialog(null);
              archiveTasks(ctx, [dialog.task]);
            }
          }}
          onDelete={() => {
            if (!dialog.task) return;
            setDialog(null);
            deleteTasks(ctx, [dialog.task]);
          }}
          busy={busy}
        />
      )}
      {dialog?.type === 'project' && (
        <ProjectDialog
          key={dialog.project?.id || 'new'}
          project={dialog.project}
          remove={dialog.remove}
          fresh={
            colors.find((c) => !data.projects.some((p) => !p.archived && p.color === c)) ||
            colors[data.projects.length % colors.length]
          }
          taskCount={data.tasks.filter((t) => t.projectId === dialog.project?.id).length}
          sessionCount={
            data.sessions.filter((s) =>
              data.tasks.some((t) => t.id === s.taskId && t.projectId === dialog.project?.id),
            ).length
          }
          close={() => setDialog(null)}
          notify={setToast}
          busy={busy}
          templates={data.templates}
          openTemplate={(mode) =>
            dialog.project && setDialog({ type: 'template', mode, project: dialog.project })
          }
          onReceive={() => setDialog({ type: 'receive' })}
          onSave={({ template, ...fields }) =>
            act(async () => {
              const result = await api.command<Project>(
                dialog.project ? 'project:update' : 'project:add',
                { ...fields, ...(dialog.project ? { id: dialog.project.id } : {}) },
              );
              if (result) setOpenFolders((old) => new Set([...old, result.id]));
              // A new project can start from a saved make-up.
              if (result && template && !dialog.project) {
                const loaded = await api.command<Loaded>('template:apply', {
                  id: template,
                  projectId: result.id,
                });
                setToast(`업무 ${loaded.added}개를 불러왔어요.`);
                // Tasks that had dates come back without them: ask for this round's.
                setDialog(
                  loaded.undated.length ? { type: 'dates', taskIds: loaded.undated } : null,
                );
              } else setDialog(null);
            })
          }
          onArchive={() =>
            act(async () => {
              if (!dialog.project) return;
              const result = await api.command<{ undo?: number }>('project:archive', {
                id: dialog.project.id,
                archived: !dialog.project.archived,
              });
              setDialog(null);
              undoable(
                dialog.project.archived
                  ? '프로젝트를 복원했어요.'
                  : '프로젝트를 보관했어요. 아카이브에서 복원할 수 있어요.',
                result?.undo,
              );
            })
          }
          onDelete={() =>
            act(async () => {
              if (!dialog.project) return;
              const result = await api.command<{ undo?: number }>('project:delete', {
                id: dialog.project.id,
              });
              setDialog(null);
              undoable('프로젝트를 삭제했어요.', result?.undo);
            })
          }
        />
      )}
      {dialog?.type === 'goal' && (
        <GoalDialog
          key={dialog.goal?.id || 'goals'}
          ctx={ctx}
          goal={dialog.goal}
          fresh={dialog.fresh}
          close={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'event' && (
        <EventDialog ctx={ctx} book={book} ask={dialog} close={() => setDialog(null)} />
      )}
      {dialog?.type === 'keys' && (
        <Shortcuts
          close={() => setDialog(null)}
          global={settings.shortcuts ? globalKeys(data) : []}
        />
      )}
      {dialog?.type === 'settings' && (
        <SettingsDialog
          data={data}
          initialPage={dialog.page}
          close={() => setDialog(null)}
          onError={setError}
          open={setDialog}
          toast={setToast}
        />
      )}
      {dialog?.type === 'space' && (
        <NewSpaceDialog
          data={data}
          close={() => setDialog(dialog.back ? { type: 'settings', page: 'spaces' } : null)}
          done={(message) => {
            setDialog(null);
            setToast(message);
          }}
        />
      )}
      {dialog?.type === 'spaceDelete' && (
        <DeleteSpaceDialog
          space={dialog.space}
          close={() => setDialog({ type: 'settings', page: 'spaces' })}
          done={(message) => {
            setDialog({ type: 'settings', page: 'spaces' });
            setToast(message);
          }}
        />
      )}
      {dialog?.type === 'schedule' && (
        <ScheduleDialog
          task={dialog.task}
          connected={data.settings.appleEnabled}
          close={() => setDialog(null)}
          onSettings={openSettings}
          onSave={async (fields) => {
            await act(async () => {
              await api.command('apple:schedule', { taskId: dialog.task.id, ...fields });
              setDialog(null);
              setToast('애플 캘린더에 작업 시간을 예약했어요.');
            });
          }}
          busy={busy}
        />
      )}
      {dialog?.type === 'template' && (
        <TemplateDialog
          mode={dialog.mode}
          project={dialog.project}
          taskCount={
            data.tasks.filter((t) => t.projectId === dialog.project.id && !t.archived).length
          }
          templates={data.templates}
          busy={busy}
          close={() => setDialog(null)}
          onSave={(name) =>
            act(async () => {
              const saved = await api.command<TemplateSummary>('template:save', {
                projectId: dialog.project.id,
                name,
              });
              setDialog(null);
              setToast(`‘${saved.name}’ 구성을 저장했어요. 업무 ${saved.taskCount}개`);
            })
          }
          onLoad={(id) =>
            act(async () => {
              const loaded = await api.command<Loaded>('template:apply', {
                id,
                projectId: dialog.project.id,
              });
              setOpenFolders((old) => new Set([...old, dialog.project.id]));
              setDialog(loaded.undated.length ? { type: 'dates', taskIds: loaded.undated } : null);
              setToast(`업무 ${loaded.added}개를 불러왔어요.`);
            })
          }
          onSend={(id) => setDialog({ type: 'sendMakeUp', from: { id } })}
          onReceive={() => setDialog({ type: 'receive' })}
          onRename={(id, name) => run('template:rename', { id, name })}
          onDelete={(template) =>
            void run<{ undo?: number }>('template:delete', { id: template.id }).then(
              (result) => result && undoable(`‘${template.name}’ 구성을 삭제했어요.`, result.undo),
            )
          }
        />
      )}
      {dialog?.type === 'report' && (
        <WeeklyReport
          data={data}
          now={now}
          close={() => setDialog(null)}
          onCopy={(text) =>
            act(async () => {
              await api.command('export:copy', { text });
              setToast('주간보고를 복사했어요.');
            })
          }
          onError={setError}
        />
      )}
      {dialog?.type === 'sticker' && (
        <Sticker
          key={dialog.day}
          data={data}
          now={now}
          day={dialog.day}
          close={() => setDialog(null)}
          toast={setToast}
        />
      )}
      <MakeUps
        data={data}
        dialog={dialog}
        setDialog={setDialog}
        toast={setToast}
        undoable={undoable}
        onError={setError}
        show={(id) => {
          setOpenFolders((old) => new Set([...old, id]));
          setView('tasks');
          setShowTimer(false);
          setShowList(false);
          setSidebar(false);
          requestAnimationFrame(() =>
            document.querySelector(`[data-project="${id}"]`)?.scrollIntoView({ block: 'start' }),
          );
        }}
      />
      {dialog?.type === 'dates' && (
        <DatesDialog
          tasks={dialog.taskIds
            .map((id) => data.tasks.find((t) => t.id === id))
            .filter((t): t is Task => !!t && !t.archived)}
          busy={busy}
          close={() => {
            setDialog(null);
            setToast('날짜를 안 정한 업무는 목록에 ‘날짜 미정’으로 보여요.');
          }}
          onSave={(items) =>
            act(async () => {
              await api.command('task:dates', { items });
              setDialog(null);
              setToast(
                items.some((item) => item.dueDate || item.startDate)
                  ? '날짜를 정했어요.'
                  : '날짜 없이 두었어요.',
              );
            })
          }
        />
      )}
      {dialog?.type === 'sendProject' && (
        <SendProjectDialog
          project={dialog.project}
          space={dialog.space}
          tasks={data.tasks.filter((t) => t.projectId === dialog.project.id).length}
          close={() => setDialog(null)}
          done={setToast}
        />
      )}
      {finding && (
        <Finder
          ctx={ctx}
          book={book}
          close={() => setFinding(false)}
          go={{
            day: openDay,
            event: (event) => {
              const on = event.allDay ? dayKey(new Date(event.start)) : recordDay(event.start);
              setSearch('');
              setView('calendar');
              setFlash({ id: event.id, day: on });
            },
            project: (project) => {
              setView(project.archived ? 'archive' : 'tasks');
              setSearch(project.name);
            },
            away: (task) => {
              setView('archive');
              setSearch(task.title);
            },
            newTask,
            settings: openSettings,
          }}
        />
      )}
      {menu && <ContextMenu menu={menu} close={() => setMenu(null)} />}
      {picker && (
        <TaskPicker
          key={picker.projectId || 'projects'}
          ctx={ctx}
          {...picker}
          close={() => setPicker(null)}
        />
      )}
      {asked && (
        <NamePicker
          key={asked.id}
          data={data}
          anchor={naming!.anchor}
          title={asked.running ? '무엇을 하고 있나요?' : '무엇을 했나요?'}
          when={asked.when}
          from={asked.from}
          to={asked.to}
          running={asked.running}
          skip={
            naming!.ids.length > 1
              ? () => setNaming({ ...naming!, ids: naming!.ids.slice(1) })
              : undefined
          }
          pick={(named) => void giveName(asked.id, named)}
          close={() => setNaming(null)}
        />
      )}
    </div>
  );
}
function ProfileDialog({
  username,
  busy,
  close,
  save,
}: {
  username: string;
  busy: boolean;
  close: () => void;
  save: (username: string) => Promise<unknown>;
}) {
  const [name, setName] = useState(username);
  return (
    <Modal title="이름 바꾸기" onClose={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save(name);
        }}
      >
        <Hello name={name} level={2} />
        <label className="field">
          <span>이름</span>
          <input
            autoFocus
            required
            maxLength={40}
            autoComplete="nickname"
            spellCheck={false}
            placeholder="이름이나 별명"
            value={name}
            onChange={(event) => setName(event.target.value.replace(/^\s*@+/, ''))}
          />
        </label>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={close}>
            취소
          </button>
          <button className="primary" disabled={busy || !name.trim().replace(/^@+/, '').trim()}>
            저장
          </button>
        </div>
      </form>
    </Modal>
  );
}
function SettingsDialog({
  data,
  close,
  onError,
  initialPage,
  open,
  toast,
}: {
  data: Snapshot;
  close: () => void;
  onError: (s: string) => void;
  /** The part to bring into view when the window opens from a link to it. */
  initialPage?: SettingsPage;
  /** Opens another window in this one's place. */
  open: (dialog: DialogState) => void;
  toast: (message: string) => void;
}) {
  const work = data.settings.useMode === 'work';
  const pages: [SettingsPage, string][] = [
    ['screen', '화면'],
    ['study', work ? '작업 방식' : '공부 방식'],
    ['timer', '타이머'],
    ['rest', '휴식'],
    ['alerts', '알림'],
    ['sound', '알림음 · 기록'],
    ['goal', '하루 목표'],
    ['desktop', '데스크톱'],
    ['spaces', '워크스페이스'],
    ['records', '집중 기록'],
    ...(isMac ? [['apple', 'Apple 연동'] as [SettingsPage, string]] : []),
    ['google', 'Google 캘린더'],
    ['update', '업데이트'],
    ['about', '정보'],
  ];
  const [busy, setBusy] = useState(false),
    [list, setList] = useState(data.settings.reminderListId || ''),
    [links, setLinks] = useState<{ listId: string; projectId: string; newProjectName?: string }[]>(
      data.settings.reminderLinks || [],
    ),
    [calendar, setCalendar] = useState(data.settings.eventCalendarId || ''),
    [message, setMessage] = useState(''),
    [failure, setFailure] = useState('');
  async function perform(fn: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    setFailure('');
    try {
      await fn();
    } catch (e) {
      setFailure(errors(e));
    } finally {
      setBusy(false);
    }
  }
  const problem = failure || (!message && data.apple.error) || '';
  return (
    <Modal title={settingsLabel} size="settings" onClose={close}>
      <SettingsNav pages={pages} initial={initialPage} />
      <div className="settings-content">
        <StudySettings data={data} onError={onError} />
        <SpaceSettings data={data} open={open} toast={toast} />
        <RecordTransfer data={data} />
        {isMac && (
          <Section
            page="apple"
            title="Apple 미리알림 · 캘린더"
            status={problem ? '연결 오류' : data.settings.appleEnabled ? '연결됨' : '미연결'}
            tone={problem ? 'bad' : data.settings.appleEnabled ? 'ok' : undefined}
          >
            <p className="settings-description">
              계획과 실행을 한곳에서 이어가세요. 새 업무는 기본 미리알림 목록에 저장돼요. 프로젝트별
              연동을 지정하면 해당 프로젝트의 새 업무는 지정한 별도 목록에 저장돼요. 제목은
              [생성일–마감일] [프로젝트명] 업무명 형식이며, 마감일이 없으면 생성일만 표시해요.
              제목·메모·마감일·완료 상태를 양방향으로 동기화해요.
            </p>
            {!data.apple.available && (
              <p className="field-error">
                애플 연동 모듈이 준비되지 않았어요. 앱 빌드 상태를 확인해 주세요.
              </p>
            )}
            <div className="setting-row">
              <span>접근 권한</span>
              <button
                className="secondary"
                disabled={busy || !data.apple.available}
                onClick={() =>
                  void perform(async () => {
                    await api.command('apple:connect');
                    setMessage('권한이 연결됐어요. 연동할 목록을 선택해 주세요.');
                  })
                }
              >
                {data.apple.connected ? '권한 및 목록 새로고침' : 'Apple 접근 권한 연결'}
              </button>
            </div>
            {data.apple.connected && (
              <>
                <label className="setting-row study-field">
                  <span>기본으로 연동할 미리알림 목록</span>
                  <select value={list} onChange={(e) => setList(e.target.value)}>
                    <option value="">미리알림 연동 안 함</option>
                    {data.apple.lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="reminder-project-links">
                  <div className="setting-row">
                    <span>
                      프로젝트별 미리알림 연동
                      <small>
                        예: 과제 목록 ↔ 과제 프로젝트. 가져온 업무의 수정·마감일·완료 상태를
                        양방향으로 반영해요.
                      </small>
                    </span>
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={() => setLinks([...links, { listId: '', projectId: '' }])}
                    >
                      + 연동 추가
                    </button>
                  </div>
                  {links.map((link, index) => (
                    <div className="reminder-link-row" key={index}>
                      <label className="field">
                        <span>미리알림 목록</span>
                        <select
                          aria-label={`별도 미리알림 목록 ${index + 1}`}
                          disabled={busy}
                          value={link.listId}
                          onChange={(e) =>
                            setLinks(
                              links.map((l, i) =>
                                i === index ? { ...l, listId: e.target.value } : l,
                              ),
                            )
                          }
                        >
                          <option value="">목록 선택</option>
                          {data.apple.lists.map((l) => (
                            <option
                              key={l.id}
                              value={l.id}
                              disabled={
                                l.id === list ||
                                links.some((r, i) => i !== index && r.listId === l.id)
                              }
                            >
                              {l.title}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span>앱 프로젝트</span>
                        <select
                          aria-label={`연결할 프로젝트 ${index + 1}`}
                          disabled={busy}
                          value={
                            link.projectId || (link.newProjectName !== undefined ? '__new__' : '')
                          }
                          onChange={(e) =>
                            setLinks(
                              links.map((l, i) =>
                                i === index
                                  ? {
                                      ...l,
                                      projectId: e.target.value === '__new__' ? '' : e.target.value,
                                      newProjectName: e.target.value === '__new__' ? '' : undefined,
                                    }
                                  : l,
                              ),
                            )
                          }
                        >
                          <option value="">프로젝트 선택</option>
                          {data.projects
                            .filter((p) => !p.isInbox && (!p.archived || p.id === link.projectId))
                            .map((p) => (
                              <option
                                key={p.id}
                                value={p.id}
                                disabled={links.some((r, i) => i !== index && r.projectId === p.id)}
                              >
                                {p.name}
                                {p.archived ? ' (보관됨)' : ''}
                              </option>
                            ))}
                          <option value="__new__">+ 새 프로젝트 만들기</option>
                        </select>
                      </label>
                      <IconButton
                        label={`연동 ${index + 1} 제거`}
                        disabled={busy}
                        onClick={() => setLinks(links.filter((_, i) => i !== index))}
                      >
                        <X />
                      </IconButton>
                      {link.newProjectName !== undefined && (
                        <label className="field new-link-project">
                          <span>새 프로젝트 이름</span>
                          <input
                            aria-label={`새 연결 프로젝트 이름 ${index + 1}`}
                            maxLength={100}
                            disabled={busy}
                            placeholder="예: 과제"
                            value={link.newProjectName}
                            onChange={(e) =>
                              setLinks(
                                links.map((l, i) =>
                                  i === index ? { ...l, newProjectName: e.target.value } : l,
                                ),
                              )
                            }
                          />
                        </label>
                      )}
                    </div>
                  ))}
                  <p className="form-hint">연동을 제거해도 가져온 업무와 Apple 원본은 유지돼요.</p>
                </div>
                <label className="setting-row study-field">
                  <span>표시할 캘린더</span>
                  <select value={calendar} onChange={(e) => setCalendar(e.target.value)}>
                    <option value="">전체 보기 · 기본 캘린더에 예약</option>
                    {data.apple.calendars.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                        {c.writable ? '' : ' (읽기 전용)'}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="settings-buttons">
                  {data.apple.lastSync && (
                    <span>
                      마지막 동기화 {new Date(data.apple.lastSync).toLocaleString('ko-KR')}
                    </span>
                  )}
                  {data.settings.appleEnabled && (
                    <button
                      className="muted-button"
                      onClick={() =>
                        void perform(async () => {
                          await api.command('settings:update', { appleEnabled: false });
                          setMessage('자동 연동을 중지했어요. 가져온 업무는 유지돼요.');
                        })
                      }
                    >
                      연동 중지
                    </button>
                  )}
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void perform(async () => {
                        const saved = await api.command<Preferences>('settings:update', {
                          appleEnabled: true,
                          reminderListId: list,
                          eventCalendarId: calendar,
                          reminderLinks: links,
                        });
                        setLinks(saved.reminderLinks || []);
                        await api.command('apple:sync');
                        setMessage('동기화했어요. 이후 1분마다 자동으로 확인해요.');
                      })
                    }
                  >
                    저장하고 동기화
                  </button>
                </div>
              </>
            )}
            {(problem || message) && (
              <p className={`settings-message ${problem ? 'bad' : ''}`} role="status">
                {problem || message}
              </p>
            )}
            <p className="settings-description">
              원본에서도 수정된 업무는 자동으로 덮어쓰지 않고 충돌을 알려줘요. 앱의 ‘보관’은 애플
              미리알림을 삭제하지 않아요.
            </p>
          </Section>
        )}
        <GoogleSettings data={data} />
        <UpdateSettings data={data} />
        <Section page="about" title="정보">
          <div className="setting-row">
            <span>
              이 {deviceName}에 안전하게 보관
              <small>
                {isWeb
                  ? '프로젝트와 집중 기록은 이 브라우저 안에만 저장돼요.'
                  : `프로젝트와 집중 기록은 이 ${deviceName} 안에만 저장돼요.`}
              </small>
            </span>
            {!isWeb && (
              <button
                className="secondary"
                onClick={() => void api.command('data:show').catch((e) => onError(errors(e)))}
              >
                저장 폴더
              </button>
            )}
          </div>
          <div className="setting-row">
            <span>버전</span>
            <p className="version">
              {__APP_NAME__} v{__APP_VERSION__.split('.')[1]} · {__APP_VERSION__}
            </p>
          </div>
        </Section>
      </div>
    </Modal>
  );
}
type RecordPreview = {
  token: string;
  count: number;
  skipped: number;
  seconds: number;
  tasks: {
    id: string;
    title: string;
    projectName: string;
    targetTaskId: string;
    count: number;
    seconds: number;
    /** The focus on an event rather than on a task. */
    event?: boolean;
    /** Time that was never given a name. */
    loose?: boolean;
  }[];
};
function RecordTransfer({ data }: { data: Snapshot }) {
  const [busy, setBusy] = useState(false),
    [preview, setPreview] = useState<RecordPreview | null>(null),
    [targets, setTargets] = useState<Record<string, string>>({}),
    [message, setMessage] = useState(''),
    [failure, setFailure] = useState('');
  useEffect(
    () => () => {
      void api.command('records:cancel').catch(() => {});
    },
    [],
  );
  async function perform(fn: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    setFailure('');
    try {
      await fn();
    } catch (error) {
      setFailure(errors(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section
      page="records"
      title="집중 기록 옮기기"
      label="집중 기록 옮기기"
      className="record-transfer"
    >
      <div className="setting-row">
        <span>
          내보내기
          <small>종료한 세션만 내보내요. 측정 중이라면 세션을 종료한 뒤 내보내 주세요.</small>
        </span>
        <button
          className="secondary"
          disabled={busy || !!preview}
          onClick={() =>
            void perform(async () => {
              const result = await api.command<{ count: number } | null>('records:export');
              if (result) setMessage(`집중 기록 ${result.count}개를 내보냈어요.`);
            })
          }
        >
          기록 내보내기
        </button>
      </div>
      <div className="setting-row">
        <span>
          가져오기
          <small>
            {isMac ? '다른 Mac에서' : '다른 PC나 Mac에서'} 내보낸 파일을 가져와 집중 기록을 합쳐요.
            이미 가져온 기록과 이 {deviceName}에서 삭제한 기록은 건너뛰어요.
          </small>
        </span>
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            void perform(async () => {
              setPreview(null);
              const result = await api.command<RecordPreview | null>('records:preview');
              if (result) {
                setPreview(result);
                setTargets(Object.fromEntries(result.tasks.map((t) => [t.id, t.targetTaskId])));
              }
            })
          }
        >
          기록 가져오기
        </button>
      </div>
      {preview && (
        <div className="record-import-preview">
          <strong>
            추가할 기록 {preview.count}개 · {duration(preview.seconds)}
          </strong>
          <p>
            기존·삭제 기록 {preview.skipped}개 제외. 연결할 업무를 확인해 주세요.{' '}
            {isMac
              ? '새 업무는 원래 프로젝트에 추가되며 미리알림에는 자동 생성되지 않아요.'
              : '새 업무는 원래 프로젝트에 추가돼요.'}
          </p>
          <div className="record-import-tasks">
            {preview.tasks.map((t) => (
              <label className="setting-row study-field" key={t.id}>
                <span>
                  {t.title}
                  <small>
                    {t.projectName && `${t.projectName} · `}
                    {t.count}개 · {duration(t.seconds)}
                  </small>
                </span>
                <select
                  aria-label={`${t.title} 기록을 연결할 업무`}
                  disabled={busy}
                  value={targets[t.id] || ''}
                  onChange={(e) => setTargets({ ...targets, [t.id]: e.target.value })}
                >
                  <option
                    value=""
                    disabled={[...data.tasks, ...data.subjects].some((task) => task.id === t.id)}
                  >
                    {t.loose
                      ? '이름 없는 기록으로 추가'
                      : t.event
                        ? '일정의 기록으로 추가'
                        : '새 업무로 추가'}
                  </option>
                  {data.subjects.filter(isLoose).map((one) => (
                    <option value={one.id} key={one.id}>
                      {one.title}
                    </option>
                  ))}
                  {data.subjects.some((one) => !isLoose(one)) && (
                    <optgroup label="일정">
                      {data.subjects
                        .filter((one) => !isLoose(one))
                        .map((one) => (
                          <option value={one.id} key={one.id}>
                            {one.title}
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {data.projects.map((p) => (
                    <optgroup label={p.name + (p.archived ? ' (보관됨)' : '')} key={p.id}>
                      {data.tasks
                        .filter((task) => task.projectId === p.id)
                        .map((task) => (
                          <option value={task.id} key={task.id}>
                            {task.title}
                            {task.archived ? ' (보관됨)' : ''}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="settings-buttons">
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  await api.command('records:cancel');
                  setPreview(null);
                })
              }
            >
              취소
            </button>
            <button
              className="primary"
              disabled={busy || preview.count === 0}
              onClick={() =>
                void perform(async () => {
                  const result = await api.command<{ added: number; skipped: number }>(
                    'records:import',
                    {
                      token: preview.token,
                      mappings: preview.tasks.map((t) => ({
                        sourceTaskId: t.id,
                        targetTaskId: targets[t.id] || '',
                      })),
                    },
                  );
                  setPreview(null);
                  setMessage(
                    `집중 기록 ${result.added}개를 추가했어요. 기존·삭제 기록 ${result.skipped}개는 건너뛰었어요.`,
                  );
                })
              }
            >
              {busy ? <LoaderCircle size={14} className="spin" /> : null}기록 합치기
            </button>
          </div>
        </div>
      )}
      {(failure || message) && (
        <p className={`settings-message ${failure ? 'bad' : ''}`} role="status">
          {failure || message}
        </p>
      )}
    </Section>
  );
}
function ScheduleDialog({
  task,
  connected,
  close,
  onSettings,
  onSave,
  busy,
}: {
  task: Task;
  connected: boolean;
  close: () => void;
  onSettings: () => void;
  onSave: (fields: { start: string; end: string }) => Promise<void>;
  busy: boolean;
}) {
  const initial = new Date();
  initial.setMinutes(Math.ceil(initial.getMinutes() / 15) * 15, 0, 0);
  const [start, setStart] = useState(
      `${dayKey(initial)}T${String(initial.getHours()).padStart(2, '0')}:${String(initial.getMinutes()).padStart(2, '0')}`,
    ),
    [minutes, setMinutes] = useState('60');
  return (
    <Modal title="작업 시간 예약" onClose={close}>
      {connected ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const begin = new Date(start);
            void onSave({
              start: begin.toISOString(),
              end: new Date(begin.getTime() + Number(minutes) * 60000).toISOString(),
            });
          }}
        >
          <div className="schedule-task">
            <strong>{task.title}</strong>
          </div>
          <div className="field">
            <span>시작</span>
            <div className="day-and-time">
              <DateInput
                label="예약할 날"
                required
                value={start.slice(0, 10)}
                onChange={(day) => setStart(`${day}T${start.slice(11)}`)}
              />
              <TimeField
                label="시작 시각"
                value={start.slice(11)}
                onChange={(time) => setStart(`${start.slice(0, 11)}${time}`)}
              />
            </div>
          </div>
          <label className="field">
            <span>예정 시간 (분)</span>
            <input
              type="number"
              required
              min="1"
              max="1440"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
          <p className="form-hint">
            선택한 애플 캘린더에 일정이 생성돼요. 집중 기록은 타이머로 측정하거나 별도로 직접 추가할
            수 있어요.
          </p>
          <div className="modal-actions">
            <button type="button" className="secondary" onClick={close}>
              취소
            </button>
            <button className="primary" disabled={busy}>
              캘린더에 예약
            </button>
          </div>
        </form>
      ) : (
        <div className="connect-prompt">
          <h3>먼저 캘린더를 연결해 주세요.</h3>
          <p>시간을 예약하고, 실제 집중 기록과 나란히 볼 수 있어요.</p>
          <button className="primary" onClick={onSettings}>
            설정에서 연결
          </button>
        </div>
      )}
    </Modal>
  );
}
