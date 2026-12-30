import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import type { Plugin } from 'postcss';
import type { Plugin as VitePlugin } from 'vite';

// The app's names are kept in one place, electron/brand.cjs; the interface gets them from here.
const brand: { name: string; file: string; web: string } = createRequire(import.meta.url)(
  './electron/brand.cjs',
);
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** Whether a selector says :hover outside any brackets, as in `a:hover:not(:disabled)`. */
const hovers = (selector: string) => {
  let depth = 0,
    bare = '';
  for (const letter of selector) {
    if (letter === '(') depth++;
    else if (letter === ')') depth--;
    else if (!depth) bare += letter;
  }
  return bare.includes(':hover');
};
/**
 * A finger leaves :hover stuck on the last thing it touched, until something else is touched. So
 * in the web app a hover style is only for a pointer that can hover; pressing has its own (:active).
 */
const hoverNeedsPointer: Plugin = {
  postcssPlugin: 'hover-needs-pointer',
  Rule(rule, { AtRule }) {
    const inside = rule.parent;
    if (inside?.type === 'atrule' && (inside as { params?: string }).params === '(hover: hover)')
      return;
    const hover = rule.selectors.filter(hovers);
    if (!hover.length) return;
    const rest = rule.selectors.filter((selector) => !hovers(selector));
    const media = new AtRule({ name: 'media', params: '(hover: hover)' });
    media.append(rule.clone({ selectors: hover }));
    rule.after(media);
    if (rest.length) rule.selectors = rest;
    else rule.remove();
  },
};
/** Writes the app's name into the page, and the built files' names into the service worker. */
const finish: VitePlugin = {
  name: 'plammer-web-finish',
  transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', brand.name),
  closeBundle() {
    const out = at('./dist-web'),
      worker = `${out}/sw.js`,
      files = ['assets', 'icons']
        .flatMap((folder) => readdirSync(`${out}/${folder}`).map((name) => `${folder}/${name}`))
        .concat('manifest.webmanifest')
        .sort(),
      build = createHash('sha256');
    for (const file of ['index.html', ...files]) build.update(readFileSync(`${out}/${file}`));
    const text = readFileSync(worker, 'utf8')
      .replace('%BUILD%', build.digest('hex').slice(0, 12))
      .replace('%FILES%', ['./', ...files].join(' '));
    if (text.includes('%BUILD%') || !text.includes('assets/'))
      throw new Error('sw.js is not filled in');
    writeFileSync(worker, text);
  },
};
// The web app: the same interface, with electron/*.cjs running in a worker (web/core/worker.ts).
// Build it to run it: those files are CommonJS, which Vite bundles but its dev server cannot serve.
export default defineConfig({
  root: at('./web'),
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_NAME__: JSON.stringify(brand.name),
    __APP_FILE__: JSON.stringify(brand.file),
    __APP_WEB__: JSON.stringify(brand.web),
  },
  plugins: [react(), finish],
  css: { postcss: { plugins: [hoverNeedsPointer] } },
  resolve: {
    alias: {
      'node:stream/promises': at('./web/core/node/none.cjs'),
      'node:zlib': at('./web/core/node/none.cjs'),
      ...Object.fromEntries(
        ['sqlite', 'crypto', 'path', 'fs'].map((name) => [
          `node:${name}`,
          at(`./web/core/node/${name}.cjs`),
        ]),
      ),
    },
  },
  worker: { format: 'es' },
  build: { outDir: at('./dist-web'), emptyOutDir: true },
  preview: { host: '127.0.0.1', port: 4173 },
});
