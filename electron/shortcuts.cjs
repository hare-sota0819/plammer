'use strict';
// Shortcuts to the app name its program's file. When that file gets another name, the ones a
// person has made (pinned to the taskbar, on the desktop, in the Start menu) would point at
// nothing. The first start under the new name points them at the new file. Windows only.
const fs = require('node:fs');
const path = require('node:path');

/** Where Windows keeps a person's own shortcuts. `deep`: folders inside are looked into too. */
const places = ({ appData, desktop }) => [
  { dir: path.join(appData, 'Microsoft/Internet Explorer/Quick Launch'), deep: true },
  { dir: path.join(appData, 'Microsoft/Windows/Start Menu/Programs'), deep: true },
  { dir: desktop, deep: false },
];

function links(dir, deep, level = 0) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return []; // Not there, or not this person's to read.
  }
  return entries.flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return deep && level < 4 ? links(file, deep, level + 1) : [];
    return /\.lnk$/i.test(entry.name) ? [file] : [];
  });
}
/**
 * A file's one full path. Windows can write the same folder in two ways (C:\\Users\\RUNNER~1 for
 * C:\\Users\\runneradmin), and a shortcut may hold either. The file itself may be gone by now, so
 * it is its folder that is looked up.
 */
function full(file) {
  try {
    return path.join(fs.realpathSync.native(path.dirname(file)), path.basename(file));
  } catch {
    return path.resolve(file);
  }
}
/** Windows takes no notice of case in a path. */
const same = (a, b) => !!a && !!b && full(a).toLowerCase() === full(b).toLowerCase();

/**
 * Points every shortcut to this app's program under an earlier name at the program as it is now.
 * Only a shortcut to that very file, in this app's own folder, is changed, and only where it
 * points: another copy of the app elsewhere keeps its shortcuts. Never throws. Returns the
 * shortcuts that were changed.
 *
 * @param {object} options
 * @param {{readShortcutLink: Function, writeShortcutLink: Function}} options.shell Electron's
 * @param {string} options.program the running program, whole path
 * @param {string[]} options.earlier earlier names of the program, without .exe
 */
function repoint({ shell, program, earlier = [], appData, desktop }) {
  const old = earlier
    .map((name) => path.join(path.dirname(program), `${name}.exe`))
    .filter((file) => !same(file, program));
  const changed = [];
  if (!old.length) return changed;
  for (const { dir, deep } of places({ appData, desktop }))
    for (const file of links(dir, deep))
      try {
        const link = shell.readShortcutLink(file);
        if (!old.some((target) => same(target, link.target))) continue;
        const next = { target: program };
        // The picture was the old program's own; the new one carries the same.
        if (old.some((target) => same(target, link.icon)))
          Object.assign(next, { icon: program, iconIndex: link.iconIndex || 0 });
        if (shell.writeShortcutLink(file, 'update', next)) changed.push(file);
      } catch {
        // A shortcut that cannot be read or written stays as it is.
      }
  return changed;
}

module.exports = { repoint };
