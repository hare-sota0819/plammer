// A make-up that came with the address the page was opened at. It is kept in localStorage until it
// is added or turned down, so that the first run, a reload or a closed tab does not lose it, and
// it is there for every tab: the one that opened the link may not be the one with the records.
import { useSyncExternalStore } from 'react';
import { codeIn, decodeMakeUp, type MakeUp } from './share-link';
import { isWeb } from './platform';

const KEY = 'plammer:received',
  STARTED = 'plammer:started';
/** To become a project, or only a saved make-up. */
export type Want = 'project' | 'keep';
type Kept = {
  code: string;
  /** What was chosen before it could be done: it happens by itself once it can. */
  want?: Want;
  /** Sent on to the tab that has the app open, which asks again there. */
  handed?: boolean;
};
export type Received = Partial<Kept> & {
  state: 'none' | 'reading' | 'ready' | 'problem' | 'gone';
  made?: MakeUp;
  problem?: string;
};

let now: Received = { state: 'none' };
const listening = new Set<() => void>();
function say(next: Received) {
  now = next;
  for (const tell of listening) tell();
}
function stored(): Kept | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || 'null');
    return typeof kept?.code === 'string' ? kept : null;
  } catch {
    return null;
  }
}
function store(kept: Kept | null) {
  try {
    if (kept) localStorage.setItem(KEY, JSON.stringify(kept));
    else localStorage.removeItem(KEY);
  } catch {
    // It is still here for as long as the page is.
  }
}

// Only the last one asked for counts: another link may be opened while one is being read.
let asked = 0;
async function show({ code, want, handed }: Kept, then?: () => void) {
  const mine = ++asked;
  if (now.state !== 'ready') say({ state: 'reading' });
  try {
    const made = await decodeMakeUp(code);
    if (mine === asked) say({ state: 'ready', code, made, want, handed });
  } catch (error) {
    if (mine !== asked) return;
    say({ state: 'problem', problem: (error as Error).message });
    if (stored()?.code === code) store(null);
  }
  then?.();
}
function fromAddress() {
  if (!location.hash.startsWith('#add')) return false;
  const code = codeIn(location.hash.replace('%3D', '='));
  const clear = () => history.replaceState(history.state, '', location.pathname + location.search);
  if (!code) {
    // Nothing after the = is a link that was cut off right there.
    say({ state: 'problem', problem: '링크가 중간에 잘렸어요. 보낸 사람에게 다시 받아 주세요.' });
    clear();
    return true;
  }
  // The address keeps it until it is kept here.
  void show({ code }, () => {
    if (now.state === 'ready' && now.code === code) store({ code });
    clear();
  });
  return true;
}
/** What another tab has put there for this one, or taken away. */
function fromStorage() {
  const kept = stored();
  if (!kept) {
    if (now.state === 'ready') say({ state: now.handed ? 'gone' : 'none' });
  } else if (kept.handed && (kept.code !== now.code || !now.handed)) void show(kept);
}
// Before anything is drawn. A desktop's window has no address to be sent to.
if (isWeb) {
  if (!fromAddress()) {
    const kept = stored();
    if (kept) void show(kept);
  }
  // With the app open already, a link opened in its tab changes only what follows the #.
  addEventListener('hashchange', fromAddress);
  addEventListener('storage', (event) => event.key === KEY && fromStorage());
  // A phone does not tell a tab it has put to sleep.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && now.state !== 'problem') fromStorage();
  });
}

export const useReceived = () =>
  useSyncExternalStore(
    (tell) => {
      listening.add(tell);
      return () => void listening.delete(tell);
    },
    () => now,
  );
export function forget() {
  asked++;
  store(null);
  say({ state: 'none' });
}
/** Keeps the choice until it can be done: after the first run, or in the tab with the records. */
export function choose(want: Want | undefined, handed = false) {
  if (!now.code) return;
  store({ code: now.code, want, handed });
  say({ ...now, want, handed });
}

/** Whether this browser has the app in use, as far as can be told before the records are open. */
export function started(yes?: boolean) {
  try {
    if (yes) localStorage.setItem(STARTED, '1');
    return !!localStorage.getItem(STARTED);
  } catch {
    return false;
  }
}
