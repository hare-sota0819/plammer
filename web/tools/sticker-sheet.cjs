// The day's sticker in each of its designs, laid over a light and a dark photo at a story's size,
// to be looked at side by side.
// usage: npm run build:web && ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a node web/tools/sticker-sheet.cjs <outDir>
//   Photos are read from <outDir>/photos/light.jpg and dark.jpg (1080 x 1920). DAY=-3 takes another
//   day of the demo, BUSY=1 a crowded one with long names; PLAIN=1 leaves the water to the drawing for machines without WebGL.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { _electron: electron } = require('@playwright/test');
const { serve, FOLDER } = require('./serve.cjs');

const root = path.resolve(__dirname, '../..'),
  out = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'sticker-shots')),
  days = Number(process.env.DAY || 0),
  busy = !!process.env.BUSY,
  tail = busy ? '-busy' : days ? `-day${days}` : '';
// The demo day is drawn around the early afternoon, whatever the hour here.
const shift = 14 - new Date().getUTCHours();
const TZ = shift ? `Etc/GMT${shift > 0 ? '-' : '+'}${Math.abs(shift)}` : 'Etc/GMT';

/** The renderer by itself: the app shows only the one design, and has no way in to the others. */
async function renderer() {
  const { build } = await import('vite'),
    entry = path.join(os.tmpdir(), `sticker-entry-${process.pid}.ts`),
    from = (file) => JSON.stringify(path.join(root, 'src', file));
  fs.writeFileSync(
    entry,
    `import { dayRecord } from ${from('sticker-data.ts')};
     import { drawSticker, STICKERS } from ${from('sticker-draw.ts')};
     import { dayKey, recordDay, setDayStartHour, withColours } from ${from('utils.ts')};
     Object.assign(window, { stickers: { dayRecord, drawSticker, STICKERS, dayKey, recordDay, setDayStartHour, withColours } });`,
  );
  try {
    const built = await build({
      configFile: false,
      logLevel: 'error',
      root,
      define: { __APP_NAME__: '"Plammer"', __APP_FILE__: '"plammer"', __APP_VERSION__: '"0"' },
      build: { write: false, minify: false, lib: { entry, formats: ['iife'], name: 'x' } },
    });
    return [built].flat()[0].output[0].code;
  } finally {
    fs.rmSync(entry, { force: true });
  }
}

async function main() {
  const code = await renderer(),
    server = await serve(false, { next: false, unplugged: false }),
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sticker-sheet-'));
  const app = await electron.launch({
    args: [
      path.join(__dirname, 'window.cjs'),
      `--user-data-dir=${profile}`,
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
    cwd: root,
    env: { ...process.env, TZ },
    timeout: 30000,
  });
  try {
    const page = await app.firstWindow();
    page.on('pageerror', (error) => console.log('pageerror', error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}${FOLDER}?seed=demo`);
    await page.getByText('RLC 회로 과제').first().waitFor({ state: 'attached' });
    if (!process.env.PLAIN)
      // The app keeps to the plain drawing without a graphics chip, since it has to move. This has
      // all the time it needs, so the shader runs on the processor.
      await page.evaluate(() => {
        for (const kind of [OffscreenCanvas, HTMLCanvasElement]) {
          const { getContext } = kind.prototype;
          kind.prototype.getContext = function (type, how) {
            const { failIfMajorPerformanceCaveat: _, ...rest } = how || {};
            const got = getContext.call(this, type, rest);
            if (type === 'webgl2') window.shaded = !!got;
            return got;
          };
        }
      });
    await page.evaluate(code);
    const photo = (name) =>
      `data:image/jpeg;base64,${fs.readFileSync(path.join(out, 'photos', `${name}.jpg`), 'base64')}`;
    const { files, shaded } = await page.evaluate(
      async ({ photos, days, busy }) => {
        const { dayRecord, drawSticker, STICKERS, dayKey, ...utils } = window.stickers,
          data = utils.withColours(await window.focusdesk.command('snapshot'));
        utils.setDayStartHour(data.settings.dayStartHour);
        const now = Date.now(),
          date = new Date(now);
        date.setDate(date.getDate() + days);
        const day = dayKey(date),
          files = {};
        if (busy) {
          // Ten stretches from eight in the morning, half an hour apart.
          data.settings.dailyGoalType = 'none';
          data.goalLog = [];
          let at = new Date(date).setHours(8, 0, 0, 0);
          data.sessions = Array.from({ length: 10 }, (_, i) => {
            const one = { id: `b${i}`, taskId: data.tasks[i % 6].id, seconds: (35 + i * 7) * 60 },
              start = at;
            at += one.seconds * 1000;
            const segments = [{ start, end: at }];
            at += (20 + (i % 3) * 25) * 60000;
            return { ...one, startedAt: start, endedAt: at, segments };
          });
          data.tasks[1].title = '거다이맥스 최고급 밤식빵 납품 계약서 다시 검토하기';
        }
        const pictures = {};
        for (const [name, source] of Object.entries(photos)) {
          pictures[name] = new Image();
          pictures[name].src = source;
          await pictures[name].decode();
        }
        const sheet = (across, down) => {
          const canvas = document.createElement('canvas');
          canvas.width = across * 1080 + (across + 1) * 40;
          canvas.height = down * 1920 + (down + 1) * 40;
          const ink = canvas.getContext('2d');
          ink.fillStyle = '#8b8b89';
          ink.fillRect(0, 0, canvas.width, canvas.height);
          return { canvas, ink };
        };
        // Where someone would put it: a tall one beside the desk's things, a flat one over them.
        const WIDTH = { capsule: 0.46, day: 0.62, tag: 0.78 },
          PLACE = {
            capsule: { light: [0.5, 0.36], dark: [0.4, 0.34] },
            day: { light: [0.5, 0.34], dark: [0.5, 0.33] },
            tag: { light: [0.5, 0.36], dark: [0.5, 0.26] },
          };
        const story = (ink, column, row, photo, sticker, style) => {
          const x = 40 + column * 1120,
            y = 40 + row * 1960;
          ink.imageSmoothingQuality = 'high';
          ink.drawImage(pictures[photo], x, y, 1080, 1920);
          const w = 1080 * WIDTH[style],
            h = (w * sticker.height) / sticker.width,
            [cx, cy] = PLACE[style][photo];
          ink.drawImage(sticker, x + 1080 * cx - w / 2, y + Math.max(120, 1920 * cy - h / 2), w, h);
        };
        const all = sheet(3, 2),
          named = sheet(3, 2);
        for (const [at, { id, ink: own = 'light' }] of STICKERS.entries()) {
          const one = sheet(4, 1);
          for (const [i, names] of ['none', 'task'].entries()) {
            const drawn = {};
            for (const ink of ['light', 'dark'])
              drawn[ink] = await drawSticker(dayRecord(data, day, now, { names }), {
                style: id,
                names,
                ink,
                scale: 2,
              });
            files[`${id}${names === 'none' ? '' : '-names'}`] = drawn[own].toDataURL();
            // The lettering a person would choose for that photo, where there is a choice.
            const best = (photo) =>
              id === 'day' ? drawn[photo === 'light' ? 'dark' : 'light'] : drawn[own];
            story(one.ink, i * 2, 0, 'light', best('light'), id);
            story(one.ink, i * 2 + 1, 0, 'dark', best('dark'), id);
            const both = names === 'none' ? all : named;
            story(both.ink, at, 0, 'light', best('light'), id);
            story(both.ink, at, 1, 'dark', best('dark'), id);
            if (id !== 'capsule' && names === 'none') {
              // The other way round: the lettering nobody chose, on the photo that suits it least.
              const turned = sheet(2, 1);
              story(turned.ink, 0, 0, 'light', drawn.light, id);
              story(turned.ink, 1, 0, 'dark', drawn.dark, id);
              files[`sheet-${id}-other-ink`] = turned.canvas.toDataURL('image/jpeg', 0.9);
            }
          }
          files[`sheet-${id}`] = one.canvas.toDataURL('image/jpeg', 0.9);
        }
        files['sheet-all'] = all.canvas.toDataURL('image/jpeg', 0.9);
        files['sheet-all-names'] = named.canvas.toDataURL('image/jpeg', 0.9);
        return { files, shaded: !!window.shaded };
      },
      { photos: { light: photo('light'), dark: photo('dark') }, days, busy },
    );
    for (const [name, data] of Object.entries(files)) {
      const [head, body] = data.split(',');
      fs.writeFileSync(
        path.join(out, `${name}${tail}.${head.includes('png') ? 'png' : 'jpg'}`),
        Buffer.from(body, 'base64'),
      );
    }
    console.log(`water: ${shaded ? 'the shader' : 'the plain drawing'}. ${out}`);
  } finally {
    await app.close().catch(() => {});
    server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
