// Serves dist-web to the checks that open it in a browser.
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');

const site = path.resolve(__dirname, '../../dist-web');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};
// It is put in a folder of its address, as GitHub Pages does, so a path from the root finds nothing.
const FOLDER = '/plammer/';
/**
 * Plain static hosting: no special headers. `withoutOpfs` serves a worker that finds no OPFS, and
 * `served.next` a build after this one.
 */
function serve(withoutOpfs = false, served = {}) {
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    if (pathname === '/favicon.ico') {
      response.writeHead(204).end();
      return;
    }
    const file = path.join(
      site,
      pathname === FOLDER
        ? 'index.html'
        : pathname.startsWith(FOLDER)
          ? pathname.slice(FOLDER.length)
          : '-',
    );
    if (!file.startsWith(site + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404).end();
      return;
    }
    let body = fs.readFileSync(file);
    if (withoutOpfs && /^worker-.*\.js$/.test(path.basename(file)))
      body = `${body}\ndelete FileSystemFileHandle.prototype.createSyncAccessHandle;`;
    if (served.next && path.basename(file) === 'sw.js')
      body = String(body).replace(/BUILD = '\w+'/, "BUILD = 'next'");
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
    response.end(body);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

module.exports = { serve, FOLDER, site };
