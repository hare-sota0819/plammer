// The app's main process on the web: SQLite, the store and the timer, away from the page's thread
// (OPFS files can only be used directly from a worker).
import './node/buffer';
import sqlite3InitModule, { type Database, type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import wasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import { configure } from './node/sqlite.cjs';
import { configure as configureFiles } from './node/fs.cjs';
import { memoryShelf, poolShelf, type Bytes, type Shelf } from './disk';
import { createHost, type Host } from './host.cjs';
import { openKept, type Kept } from './kept';
import type { Reply, Request, Storage } from './messages';

const LOCKED = `다른 탭에서 ${__APP_NAME__}가 열려 있어요. 그 탭을 닫고 새로고침해 주세요.`;
const send = (reply: Reply) => postMessage(reply);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class Locked extends Error {}
/** Held until this worker is gone, so that only one tab ever has the database open. */
async function lock() {
  if (!navigator.locks) return;
  const take = () =>
    new Promise<boolean>((resolve, reject) => {
      navigator.locks
        .request('plammer-database', { ifAvailable: true }, (held) => {
          resolve(!!held);
          return held ? new Promise(() => {}) : undefined;
        })
        .catch(reject);
    });
  // On a reload the page before this one may need a moment to let go.
  for (let tries = 0; tries < 10; tries++) {
    if (await take()) return;
    await pause(200);
  }
  throw new Locked(LOCKED);
}

type Opened = {
  storage: Storage;
  shelf: Shelf;
  /** Writes the databases out, where they do not do so themselves. */
  save?: () => Promise<void>;
};
async function openOpfs(sqlite3: Sqlite3Static): Promise<Opened> {
  const options = {
    name: 'plammer-pool',
    // Without this a second try only repeats the first one's answer.
    forceReinitIfPreviouslyFailed: true,
  };
  const pool = await sqlite3.installOpfsSAHPoolVfs(options);
  return { storage: 'opfs', shelf: poolShelf(pool) };
}
/** The first database has a place of its own in what is kept; the others go by their paths. */
const placeOf = (path: string) => (path === '/plammer.sqlite' ? 'database' : `database:${path}`);
async function openInMemory(sqlite3: Sqlite3Static, kept: Kept | null): Promise<Opened> {
  const files: Bytes = new Map(),
    stale = new Set<string>();
  const paths = ['/plammer.sqlite', ...((await kept?.get<string[]>('databases')) ?? [])];
  for (const path of paths) {
    const bytes = await kept?.get<Uint8Array>(placeOf(path));
    if (bytes) files.set(path, bytes);
  }
  const shelf = memoryShelf(sqlite3, files, (path) => stale.add(path));
  return {
    storage: kept ? 'indexeddb' : 'memory',
    shelf,
    save:
      kept &&
      (async () => {
        const open = shelf.gather();
        const due = new Set([...open, ...stale]);
        stale.clear();
        for (const path of due) await kept.set(placeOf(path), files.get(path));
        await kept.set(
          'databases',
          [...files.keys()].filter((path) => path !== '/plammer.sqlite'),
        );
      }),
  } as Opened;
}
async function openStorage(sqlite3: Sqlite3Static, kept: Kept | null): Promise<Opened> {
  const before = await kept?.get<Storage>('storage');
  // A browser stays with the storage it began with. Falling back from OPFS just because it failed
  // once would show an empty workspace in place of the real one.
  if (before === 'indexeddb') return openInMemory(sqlite3, kept);
  for (let tries = 0; ; tries++)
    try {
      const opened = await openOpfs(sqlite3);
      if (!before) await kept?.set('storage', 'opfs');
      return opened;
    } catch (error) {
      if (before !== 'opfs') {
        console.warn('OPFS is not available; keeping the workspace in IndexedDB.', error);
        const opened = await openInMemory(sqlite3, kept);
        await kept?.set('storage', opened.storage);
        return opened;
      }
      if (tries === 5) {
        console.error(error);
        throw new Error('저장된 기록을 열지 못했어요. 잠시 뒤 새로고침해 주세요.');
      }
      await pause(300);
    }
}

/** Saves soon after a change, one write at a time; the last change always gets written. */
function saver(write: () => Promise<void>, failed: () => void) {
  let due: ReturnType<typeof setTimeout> | undefined,
    dueAt = Infinity,
    writing = Promise.resolve();
  const flush = () => {
    clearTimeout(due);
    dueAt = Infinity;
    writing = writing.then(write).catch((error) => {
      console.error(error);
      failed();
    });
  };
  return {
    flush,
    within(ms: number) {
      const when = Date.now() + ms;
      if (when >= dueAt) return;
      clearTimeout(due);
      dueAt = when;
      due = setTimeout(flush, ms);
    },
  };
}

let host: Host, saving: ReturnType<typeof saver> | undefined;
function tick() {
  host.tick();
  // While a session runs the only news is its heartbeat, which can wait: on the way back in the
  // clock, not the heartbeat, says how long it ran.
  saving?.within(30000);
}
async function start(wanted: string) {
  await lock();
  // Its other OPFS file systems need headers a plain static host does not send.
  Object.assign(globalThis, {
    sqlite3ApiConfig: { disable: { vfs: { opfs: true, 'opfs-vfs': true, 'opfs-wl': true } } },
  });
  const load = sqlite3InitModule as (options: object) => Promise<Sqlite3Static>;
  const sqlite3 = await load({ locateFile: () => new URL(wasmUrl, import.meta.url).href });
  const kept = await openKept().catch(() => null),
    opened = await openStorage(sqlite3, kept),
    { shelf } = opened;
  configure(sqlite3, shelf.open);
  // The list of workspaces. Without it, it is made again from the databases themselves.
  configureFiles(
    { ...shelf, keep: (list) => void kept?.set('spaces', list).catch(console.error) },
    await kept?.get<string>('spaces'),
  );
  await shelf.room();
  const notice = (value: string) => send({ type: 'event', kind: 'notice', value });
  let warned = false;
  if (opened.save)
    saving = saver(opened.save, () => {
      if (!warned) notice('기록을 저장하지 못했어요. 브라우저의 저장 공간을 확인해 주세요.');
      warned = true;
    });
  // A made-up workspace to look at (?seed=demo); it only ever fills a database nobody has used.
  const seed = wanted ? (await import('./demo-seed.cjs')).SEEDS[wanted] : undefined;
  host = createHost({
    dir: '',
    dump: (store) => sqlite3.capi.sqlite3_js_db_export(store.db.db as Database),
    put: shelf.put,
    room: shelf.room,
    keepRunning: true,
    version: __APP_VERSION__,
    seed,
    emit(kind, value) {
      send({ type: 'event', kind, value });
      // A session finished or a break ended by itself.
      if (kind !== 'state') saving?.within(200);
    },
  });
  saving?.flush();
  setInterval(tick, 1000);
  send({ type: 'ready', storage: opened.storage });
  if (opened.storage === 'memory')
    notice('이 브라우저에는 기록이 저장되지 않아요. 탭을 닫으면 사라져요.');
}

let ready: Promise<void>;
addEventListener('message', async ({ data }: MessageEvent<Request>) => {
  if (data.type === 'start') {
    ready = start(data.seed);
    ready.catch((error: Error) => {
      if (!(error instanceof Locked)) console.error(error);
      send({
        type: 'failed',
        reason: error instanceof Locked ? 'locked' : 'error',
        message: error.message,
      });
    });
    return;
  }
  // The page answers for a start that failed: see 'failed' in bridge.ts.
  const started = await ready.then(
    () => true,
    () => false,
  );
  if (!started) return;
  if (data.type === 'visible') tick();
  else if (data.type === 'hidden') saving?.flush();
  else
    try {
      const result = await host.command(data.name, data.payload);
      if (data.name !== 'snapshot') saving?.within(200);
      send({ type: 'result', id: data.id, result });
    } catch (error) {
      send({ type: 'error', id: data.id, message: (error as Error).message });
    }
});
