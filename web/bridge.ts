// The page's side of the worker: what electron/preload.cjs is to the desktop app, plus the few
// things only a page can do (files, the clipboard, notifications).
import type { API, Snapshot } from '../src/types';
import type { Reply, Request, Storage } from './core/messages';

const MAX_BYTES = 20 * 1024 * 1024,
  MAX_BACKUP = 300 * 1024 * 1024;

function download(name: string, content: string | Uint8Array<ArrayBuffer>, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
/** Lets the person choose a file; null when they change their mind. */
function pickFile(accept: string) {
  return new Promise<File | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    // Safari opens the picker only for an input that is on the page.
    input.hidden = true;
    const done = () => {
      input.remove();
      resolve(input.files?.[0] ?? null);
    };
    input.addEventListener('change', done);
    input.addEventListener('cancel', done);
    document.body.append(input);
    input.click();
  });
}

function listeners<T>() {
  const all = new Set<(value: T) => void>();
  // What is said before anyone listens, e.g. that a session ended while the page was closed.
  let early: T[] = [];
  return {
    say(value: T, keep = false) {
      if (all.size) for (const callback of all) callback(value);
      else if (keep) early.push(value);
    },
    on(callback: (value: T) => void) {
      all.add(callback);
      const missed = early;
      early = [];
      missed.forEach(callback);
      return () => void all.delete(callback);
    },
  };
}

export function createBridge({ seed = '' } = {}): { api: API; storage: Promise<Storage> } {
  const worker = new Worker(new URL('./core/worker.ts', import.meta.url), { type: 'module' });
  const post = (request: Request) => worker.postMessage(request);
  const waiting = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  const state = listeners<Snapshot>(),
    sound = listeners<string>(),
    notice = listeners<string>();
  let count = 0,
    failure: string | null = null;
  let settle: { resolve: (storage: Storage) => void; reject: (error: Error) => void };
  const storage = new Promise<Storage>((resolve, reject) => (settle = { resolve, reject }));
  storage.catch(() => {});

  // Nothing can work after this, so everything asked, now or later, says why.
  function fail(message: string) {
    failure = message;
    settle.reject(new Error(message));
    for (const { reject } of waiting.values()) reject(new Error(message));
    waiting.clear();
  }
  function notify({ title, body, silent }: { title: string; body: string; silent: boolean }) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    // A phone shows them only from the service worker; a page without one, by itself.
    const plain = () => {
      try {
        new Notification(title, { body, silent });
      } catch {
        // The notice in the app remains.
      }
    };
    void (navigator.serviceWorker?.getRegistration() ?? Promise.resolve(undefined))
      .then((worker) =>
        worker?.active
          ? worker.showNotification(title, { body, silent, icon: './icons/icon-192.png' })
          : plain(),
      )
      .catch(plain);
  }
  worker.addEventListener('message', ({ data }: MessageEvent<Reply>) => {
    if (data.type === 'ready') settle.resolve(data.storage);
    else if (data.type === 'failed') {
      // Another tab has the records: what came with this one's address goes on to it (received.ts).
      if (data.reason === 'locked') document.documentElement.dataset.locked = '';
      fail(data.message);
    } else if (data.type === 'event') {
      if (data.kind === 'state') state.say(data.value as Snapshot);
      else if (data.kind === 'sound') sound.say(data.value as string);
      else if (data.kind === 'notice') notice.say(data.value as string, true);
      else notify(data.value as Parameters<typeof notify>[0]);
    } else {
      const call = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.type === 'result') call?.resolve(data.result);
      else call?.reject(new Error(data.message));
    }
  });
  // The worker catches its own errors, so this is one that never loaded.
  worker.addEventListener('error', (event) => {
    console.error(event.message);
    fail('앱을 시작하지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.');
  });

  const ask = <T>(name: string, payload?: unknown) =>
    new Promise<T>((resolve, reject) => {
      if (failure !== null) return reject(new Error(failure));
      const id = ++count;
      waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
      post({ type: 'command', id, name, payload });
    });

  // Commands that end in a file or the clipboard. Each begins in the tap that asked for it: later
  // on a browser may refuse to open a picker or to copy.
  const onPage: Record<string, (payload: any) => Promise<unknown>> = {
    async 'records:export'() {
      const { records, fileName, count } = await ask<{
        records: unknown;
        fileName: string;
        count: number;
      }>('records:export');
      download(fileName, JSON.stringify(records), 'application/json');
      return { count };
    },
    async 'records:preview'() {
      const file = await pickFile('.json,application/json');
      if (!file) return null;
      if (file.size > MAX_BYTES) throw new Error('20MB 이하의 집중 기록 파일을 선택해 주세요.');
      return ask('records:preview', { text: await file.text() });
    },
    async 'space:export'({ id }: { id: string }) {
      const { name, fileName, bytes } = await ask<{
        name: string;
        fileName: string;
        bytes: Uint8Array<ArrayBuffer>;
      }>('space:export', { id });
      download(fileName, bytes, 'application/zip');
      return { name, path: fileName };
    },
    async 'space:import'() {
      const file = await pickFile('.zip,application/zip');
      if (!file) return null;
      if (file.size > MAX_BACKUP)
        throw new Error('300MB 이하의 워크스페이스 파일을 선택해 주세요.');
      return ask('space:import', { bytes: new Uint8Array(await file.arrayBuffer()) });
    },
    async 'export:save'({ name, content }: { name: string; content: string }) {
      if (!/^[\w.-]{1,80}\.(csv|json|md)$/.test(name) || content.length > MAX_BYTES)
        throw new Error('내보낼 파일을 확인해 주세요.');
      download(name, content, 'text/plain');
      return { path: name };
    },
    async 'export:copy'({ text }: { text: string }) {
      await navigator.clipboard.writeText(text);
      return null;
    },
    async 'sticker:save'({ day, bytes }: { day: string; bytes: Uint8Array<ArrayBuffer> }) {
      const path = `${__APP_FILE__}-${day}.png`;
      download(path, bytes, 'image/png');
      return { path };
    },
    async 'sticker:copy'({ bytes }: { bytes: Uint8Array<ArrayBuffer> }) {
      try {
        const image = new Blob([bytes], { type: 'image/png' });
        await navigator.clipboard.write([new ClipboardItem({ [image.type]: image })]);
      } catch {
        // Some browsers copy only words, and some ask first and are told no.
        throw new Error('이 브라우저에서는 이미지를 복사할 수 없어요. 저장해서 써 주세요.');
      }
      return null;
    },
  };

  post({ type: 'start', seed });
  // A phone freezes a page it is not showing: catch up the moment it is back, and save on the way out.
  const seen = () => post({ type: document.visibilityState === 'visible' ? 'visible' : 'hidden' });
  document.addEventListener('visibilitychange', seen);
  window.addEventListener('pageshow', seen);
  window.addEventListener('pagehide', () => post({ type: 'hidden' }));
  // Asks the browser not to clear the workspace when it runs short of space.
  void navigator.storage?.persist?.().catch(() => false);

  return {
    storage,
    api: {
      platform: 'web',
      command: <T>(name: string, payload?: unknown) =>
        (Object.hasOwn(onPage, name) ? onPage[name](payload) : ask(name, payload)) as Promise<T>,
      onState: state.on,
      onSound: sound.on,
      onNotice: notice.on,
      // The floating mini timer is the desktop's; nothing ever folds here.
      onFold: () => () => undefined,
    },
  };
}
