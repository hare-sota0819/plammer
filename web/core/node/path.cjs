// node:path for spaces.cjs and extras.cjs. Their file commands all stop at a cancelled dialog here.
module.exports = {
  join: (...parts) => parts.filter(Boolean).join('/'),
  basename: (name, tail = '') => {
    const last = name.slice(name.lastIndexOf('/') + 1);
    return tail && last.endsWith(tail) ? last.slice(0, -tail.length) : last;
  },
  extname: (name) => /[^/.](\.[^/.]*)$/.exec(name)?.[1] || '',
};
