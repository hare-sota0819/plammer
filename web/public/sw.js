// Keeps the app's files on the device, so it opens without a network once it has been opened
// with one. The records themselves never pass through here: they live in the browser's storage.
// Which files there are, and which build they are from: written in by vite.web.config.ts.
const BUILD = '%BUILD%';
const FILES = '%FILES%'.split(' ');
// Other sites of the same owner share this address's caches: only the ones with this name are ours.
const OURS = 'plammer-';
const CACHE = OURS + BUILD;
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all(
          // The files without their contents in their names are asked for anew.
          FILES.map((file) =>
            fetch(file, file.startsWith('assets/') ? {} : { cache: 'reload' }).then((response) => {
              if (!response.ok) throw new Error(`${file}: ${response.status}`);
              return cache.put(new URL(file, self.registration.scope).href, response);
            }),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (event) => {
  // A new version brings its own files; the ones before it are no longer needed.
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith(OURS) && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
const keep = (request, response) => {
  if (response.ok) {
    const copy = response.clone();
    void caches.open(CACHE).then((cache) => cache.put(request, copy));
  }
  return response;
};
self.addEventListener('fetch', (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    // The page: from the network, so a new version arrives; the kept copy when there is none.
    event.respondWith(
      fetch(request)
        .then((response) => keep(url.origin + url.pathname, response))
        .catch(() =>
          caches.match(url.origin + url.pathname).then((hit) => hit || Response.error()),
        ),
    );
    return;
  }
  // Built files have their contents in their names and never change: the kept copy first.
  event.respondWith(
    caches
      .match(request)
      .then((hit) => hit || fetch(request).then((response) => keep(request, response))),
  );
});
// A notification that is pressed brings the app back, or opens it.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((pages) => (pages[0] ? pages[0].focus() : self.clients.openWindow('./'))),
  );
});
