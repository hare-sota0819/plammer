const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoint } = require('../electron/shortcuts.cjs');

/** Stands in for Electron's shell: a shortcut is a JSON file. */
const shell = {
  readShortcutLink: (file) => JSON.parse(fs.readFileSync(file, 'utf8')),
  writeShortcutLink: (file, operation, change) => {
    assert.equal(operation, 'update');
    fs.writeFileSync(file, JSON.stringify({ ...shell.readShortcutLink(file), ...change }));
    return true;
  },
};
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-shortcuts-')),
    appData = path.join(root, 'Roaming'),
    desktop = path.join(root, 'Desktop'),
    folder = path.join(root, 'Apps', 'app-win32-x64');
  const link = (dir, name, value) => {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, name);
    fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
    return file;
  };
  return {
    appData,
    desktop,
    link,
    old: path.join(folder, 'before.exe'),
    program: path.join(folder, 'After.exe'),
    pinned: path.join(appData, 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar'),
    start: path.join(appData, 'Microsoft/Windows/Start Menu/Programs'),
  };
}

test('shortcuts to the program under its earlier name are pointed at the new one, and no others', () => {
  const f = fixture();
  const taskbar = f.link(f.pinned, 'before.lnk', {
    target: f.old,
    icon: f.old,
    iconIndex: 0,
    appUserModelId: 'kept.id',
  });
  const menu = f.link(path.join(f.start, 'Study'), 'Timer.lnk', {
    target: f.old.toUpperCase(),
    args: '--hidden',
    icon: 'C:/my/own.ico',
  });
  const desk = f.link(f.desktop, 'timer.LNK', { target: f.old });
  // Another copy of the app, another program, a broken shortcut, a file that is none, and a
  // folder on the desktop, which is the person's own.
  const others = [
    f.link(f.desktop, 'other copy.lnk', { target: path.join(f.desktop, 'x', 'before.exe') }),
    f.link(f.desktop, 'notes.lnk', { target: 'C:/Windows/notepad.exe' }),
    f.link(f.desktop, 'broken.lnk', 'not a shortcut'),
    f.link(f.desktop, 'before.txt', { target: f.old }),
    f.link(path.join(f.desktop, 'folder'), 'inside.lnk', { target: f.old }),
  ];
  const untouched = others.map((file) => fs.readFileSync(file, 'utf8'));
  const run = () => repoint({ shell, ...f, earlier: ['before', 'After'] });
  assert.deepEqual(run().sort(), [taskbar, menu, desk].sort());
  assert.deepEqual(shell.readShortcutLink(taskbar), {
    target: f.program,
    icon: f.program,
    iconIndex: 0,
    appUserModelId: 'kept.id',
  });
  // Its own picture and what it passes on stay.
  assert.deepEqual(shell.readShortcutLink(menu), {
    target: f.program,
    args: '--hidden',
    icon: 'C:/my/own.ico',
  });
  assert.equal(shell.readShortcutLink(desk).target, f.program);
  assert.deepEqual(
    others.map((file) => fs.readFileSync(file, 'utf8')),
    untouched,
  );
  // Nothing is left to do the next time.
  assert.deepEqual(run(), []);
});

test('a folder that has another way of writing it is still the same folder', () => {
  const f = fixture();
  fs.mkdirSync(path.dirname(f.program), { recursive: true });
  // As C:\\Users\\RUNNER~1 and C:\\Users\\runneradmin are on Windows.
  const other = path.join(path.dirname(path.dirname(f.program)), 'the-same-folder');
  fs.symlinkSync(path.dirname(f.program), other, 'junction');
  const pinned = f.link(f.pinned, 'before.lnk', { target: path.join(other, 'before.exe') });
  assert.deepEqual(repoint({ shell, ...f, earlier: ['before'] }), [pinned]);
  assert.equal(shell.readShortcutLink(pinned).target, f.program);
});

test('with no earlier name, no such folders, or a shortcut that cannot be written, nothing breaks', () => {
  const f = fixture();
  assert.deepEqual(repoint({ shell, ...f, earlier: ['before'] }), []);
  const pinned = f.link(f.pinned, 'before.lnk', { target: f.old });
  assert.deepEqual(repoint({ shell, ...f, earlier: [] }), []);
  const refusing = {
    ...shell,
    writeShortcutLink: () => {
      throw new Error('denied');
    },
  };
  assert.deepEqual(repoint({ shell: refusing, ...f, earlier: ['before'] }), []);
  assert.deepEqual(
    repoint({ shell: { ...shell, writeShortcutLink: () => false }, ...f, earlier: ['before'] }),
    [],
  );
  assert.equal(shell.readShortcutLink(pinned).target, f.old);
});
