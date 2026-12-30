// A project's make-up as a link. All of it is in the link itself, after the #, which a browser
// keeps to itself: no server is asked for it, and none is told.
//
//   https://…/plammer/#add=1.<payload>
//
// 1. the JSON below → UTF-8 → deflate-raw → base64url
// 0. the same without deflate-raw, from a browser that cannot do it
//
// { v: 1, n: name, c?: colour, m?: picture, t: tasks }, a task being
// { t: title, s?: steps, p?: priority (0–2, 1 unless said), g?: tags, a?: amount, u?: its unit,
//   d?: 1 when it had dates, m?: notes }
//
// A link is anyone's writing. What is read from one goes through the limits here and through
// cleanMakeUp (electron/make-up.mjs) before anything of it is shown.
import { cleanMakeUp, type MakeUp, type MakeUpTask } from '../electron/make-up.mjs';

export type { MakeUp, MakeUpTask };
/** Longer than this some messengers cut a link, or do not see that it is one. */
export const LONG = 2000;
/** Longer than this none is made, and none is read. */
export const MOST = 8000,
  MOST_READ = 16000;
/** A few letters can unpack to gigabytes: reading stops here. */
const MOST_BYTES = 256 * 1024;
const VERSION = 1;

const WORDS = {
  none: `${__APP_NAME__} 구성 링크가 아니에요. 받은 링크를 그대로 붙여 넣어 주세요.`,
  broken: '링크가 중간에 잘렸거나 망가졌어요. 보낸 사람에게 다시 받아 주세요.',
  large: '담긴 내용이 너무 커서 열지 않았어요.',
  later: `더 새로운 ${__APP_NAME__}에서 만든 링크예요. 업데이트한 뒤 다시 열어 주세요.`,
  old: '이 브라우저에서는 열 수 없는 링크예요. 브라우저를 업데이트해 주세요.',
};
const fail = (why: keyof typeof WORDS): never => {
  throw new Error(WORDS[why]);
};

function toText(bytes: Uint8Array) {
  let letters = '';
  for (const byte of bytes) letters += String.fromCharCode(byte);
  return btoa(letters).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function toBytes(text: string) {
  const letters = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(letters, (letter) => letter.charCodeAt(0));
}
/** Everything a stream of bytes gives, or nothing at all once it is more than `most`. */
async function gather(stream: ReadableStream<Uint8Array>, most: number) {
  const reader = stream.getReader(),
    parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > most) {
      void reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}
const through = (bytes: Uint8Array, change: CompressionStream | DecompressionStream) =>
  new Blob([bytes as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(change as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>);

const small = (task: MakeUpTask, notes: boolean) => ({
  t: task.title,
  ...(task.steps.length ? { s: task.steps } : {}),
  ...(task.priority === 1 ? {} : { p: task.priority }),
  ...(task.tags.length ? { g: task.tags } : {}),
  ...(task.progressTotal ? { a: task.progressTotal } : {}),
  ...(task.progressTotal && task.progressUnit ? { u: task.progressUnit } : {}),
  ...(task.dated ? { d: 1 } : {}),
  ...(notes && task.notes.trim() ? { m: task.notes } : {}),
});
/** What follows `#add=`: the make-up, with its notes only when they are asked for. */
export async function encodeMakeUp(made: MakeUp, { notes = false } = {}): Promise<string> {
  const { name, color, mark, tasks } = cleanMakeUp(made);
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      v: VERSION,
      n: name,
      ...(color ? { c: color } : {}),
      ...(mark ? { m: mark } : {}),
      t: tasks.map((task) => small(task, notes)),
    }),
  );
  if (bytes.length > MOST_BYTES) fail('large');
  if (typeof CompressionStream === 'undefined') return `0.${toText(bytes)}`;
  const packed = await gather(through(bytes, new CompressionStream('deflate-raw')), Infinity);
  return `1.${toText(packed!)}`;
}
export const linkOf = (code: string) => `${__APP_WEB__}#add=${code}`;

/**
 * The part of a pasted text that holds a make-up: a link to the app's own address, alone or among
 * other words, or only what follows its #. '' when there is none, a link to anywhere else included.
 */
export function codeIn(text: string): string {
  if (text.length > MOST_READ * 4) fail('large');
  const home = new URL(__APP_WEB__);
  for (const word of text.split(/\s+/)) {
    const at = word.search(/https?:\/\//i),
      cut = word.indexOf('#');
    if (at < 0) {
      const [, code] = /^#?add=(\d.*)$/.exec(word) || [];
      if (code) return code;
      continue;
    }
    if (cut < at || !word.slice(cut).startsWith('#add=')) continue;
    let url: URL;
    try {
      url = new URL(word.slice(at, cut));
    } catch {
      continue;
    }
    const folder = url.pathname.replace(/index\.html$/, '').replace(/\/?$/, '/');
    if (url.origin === home.origin && folder === home.pathname && !url.username)
      return word.slice(cut + 5);
  }
  return '';
}

/** Reads a make-up out of what follows `#add=`. Throws one sentence a person can go by. */
export async function decodeMakeUp(code: string): Promise<MakeUp> {
  if (code.length > MOST_READ) fail('large');
  const [, version, payload] =
    // A full stop or a bracket after a link in a sentence is not part of it.
    /^(\d{1,4})\.([\w-]+)[.,)\]>"'!?…”’」]*$/.exec(code) || fail('broken');
  if (Number(version) > 1) fail('later');
  let value: { v?: unknown; [key: string]: unknown };
  try {
    let bytes: Uint8Array | null = toBytes(payload);
    if (version !== '0') {
      if (typeof DecompressionStream === 'undefined') fail('old');
      bytes = await gather(through(bytes, new DecompressionStream('deflate-raw')), MOST_BYTES);
      if (!bytes) fail('large');
    }
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes!));
  } catch (error) {
    if (Object.values(WORDS).includes((error as Error).message)) throw error;
    return fail('broken');
  }
  if (typeof value?.v === 'number' && value.v > VERSION) fail('later');
  if (value?.v !== VERSION || !Array.isArray(value.t)) fail('broken');
  try {
    return cleanMakeUp({
      name: value.n,
      color: value.c,
      mark: value.m,
      // Only what is named here is looked at, whatever else is in there.
      tasks: (value.t as Record<string, unknown>[]).slice(0, 1000).map((task) => ({
        title: task?.t,
        steps: task?.s,
        priority: task?.p,
        tags: task?.g,
        progressTotal: task?.a,
        progressUnit: task?.u,
        dated: task?.d === 1,
        notes: task?.m,
      })),
    });
  } catch {
    return fail('broken');
  }
}
/** The make-up in a text someone pasted. */
export async function readLink(text: string): Promise<{ code: string; made: MakeUp }> {
  const code = codeIn(text) || fail('none');
  return { code, made: await decodeMakeUp(code) };
}
