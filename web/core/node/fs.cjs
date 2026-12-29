// node:fs for spaces.cjs and extras.cjs. A browser has no folders: the databases are kept by the
// worker (its `disk`, see worker.ts), and the one other file, the list of workspaces, is a text
// that is handed to it. Everything else that would write a file stops at a cancelled dialog.
const missing = () => {
  throw new Error('이 환경에서는 파일을 쓸 수 없어요.');
};
let disk = { names: () => [], remove() {}, keep() {} };
const texts = new Map();
/** @param given the databases there are, how one is removed, and where the list is kept */
function configure(given, list) {
  disk = given;
  texts.clear();
  if (list) texts.set('spaces.json', list);
}
const remove = (file) => {
  if (texts.delete(file)) return;
  if (disk.names().includes(file)) disk.remove(file);
};
module.exports = {
  configure,
  mkdirSync() {},
  existsSync: (file) => texts.has(file) || disk.names().includes(file),
  readdirSync: (folder) =>
    disk
      .names()
      .filter((name) => name.startsWith(`${folder}/`))
      .map((name) => name.slice(folder.length + 1)),
  readFileSync: (file) => texts.get(file) ?? missing(),
  writeFileSync(file, text) {
    if (typeof text !== 'string') missing();
    texts.set(file, text);
  },
  renameSync(from, to) {
    if (!texts.has(from)) missing();
    texts.set(to, texts.get(from));
    texts.delete(from);
    if (to === 'spaces.json') disk.keep(texts.get(to));
  },
  unlinkSync: remove,
  rmSync: remove,
  statSync: missing,
};
