// node:zlib and node:stream/promises, which electron/zip.cjs and unzip.cjs ask for. Neither runs in
// a browser: web/core/zip.cjs reads and writes the same files there.
module.exports = {};
