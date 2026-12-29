// Where the databases of the workspaces are: files in the browser's own file system or, where it
// has none a worker can use, bytes in memory that the worker writes out (see saver in worker.ts).
// No value imports: tests load this file directly with Node.
import type { Database, SAHPoolUtil, Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import type { Disk } from './node/fs.cjs';

export type Shelf = Omit<Disk, 'keep'> & {
  open(name: string): Database;
  put(name: string, data: Uint8Array): Promise<unknown> | void;
  /** Called before one more is made. */
  room(): Promise<unknown>;
};
/** The first workspace has been under this name since there was only one. */
const FIRST = 'focusdesk.sqlite',
  KEPT_AS = '/plammer.sqlite';
export const pathOf = (name: string) => (name === FIRST ? KEPT_AS : `/${name}`);
const nameOf = (path: string) => (path === KEPT_AS ? FIRST : path.slice(1));

export function poolShelf(pool: SAHPoolUtil): Shelf {
  return {
    names: () => pool.getFileNames().map(nameOf),
    open: (name) => new pool.OpfsSAHPoolDb(pathOf(name)),
    remove: (name) => void pool.unlink(pathOf(name)),
    put: (name, data) => pool.importDb(pathOf(name), data),
    // Each database wants a second file while it is written to.
    room: () => pool.reserveMinimumCapacity(pool.getFileNames().length + 6),
  };
}

export type Bytes = Map<string, Uint8Array>;
/**
 * @param files what was kept, by path; `gather` brings the ones that are open up to date in it
 *   and says which they are
 * @param changed told which path has been closed, removed or laid down
 */
export function memoryShelf(
  sqlite3: Sqlite3Static,
  files: Bytes,
  changed: (path: string) => void = () => {},
): Shelf & { gather(): string[] } {
  const { capi, wasm, oo1 } = sqlite3,
    opened = new Map<string, Database>();
  const gather = () => {
    for (const [path, db] of opened) files.set(path, capi.sqlite3_js_db_export(db));
    return [...opened.keys()];
  };
  return {
    gather,
    names: () => [...new Set([...files.keys(), ...opened.keys()])].map(nameOf),
    open(name) {
      const path = pathOf(name),
        db = new oo1.DB(':memory:', 'c'),
        bytes = files.get(path);
      if (bytes) {
        const pointer = wasm.allocFromTypedArray(bytes);
        db.checkRc(
          capi.sqlite3_deserialize(
            db.pointer!,
            'main',
            pointer,
            bytes.byteLength,
            bytes.byteLength,
            capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE,
          ),
        );
      }
      opened.set(path, db);
      const close = db.close.bind(db);
      db.close = () => {
        // The one that is open last is the one the bytes are taken from.
        if (opened.get(path) === db) {
          files.set(path, capi.sqlite3_js_db_export(db));
          opened.delete(path);
          changed(path);
        }
        close();
      };
      return db;
    },
    remove(name) {
      files.delete(pathOf(name));
      opened.delete(pathOf(name));
      changed(pathOf(name));
    },
    put(name, data) {
      files.set(pathOf(name), data);
      changed(pathOf(name));
    },
    room: async () => {},
  };
}
