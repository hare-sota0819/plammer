import { createBridge } from './bridge';
import '../src/phone.css';
import '../src/phone-day.css';
import '../src/phone-sheets.css';
import '../src/phone-lists.css';
import '../src/phone-fields.css';
import '../src/phone-welcome.css';

const { api, storage } = createBridge({
  seed: new URLSearchParams(location.search).get('seed') || '',
});
window.focusdesk = api;
// Where the workspace is kept: opfs, indexeddb, memory, or failed.
const root = document.documentElement;
storage.then(
  (kind) => (root.dataset.storage = kind),
  () => (root.dataset.storage = 'failed'),
);
// The app reads window.focusdesk as its files load, so it may load only now.
void import('../src/main');
void import('../src/phone').then(({ installLongPress, installKeyboard }) => {
  installLongPress();
  installKeyboard();
});
// Keeps the app's files for opening without a network. Only where it is served for real. The file
// itself changes with every build, which is how the browser knows there is a new one.
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  void navigator.serviceWorker.register('./sw.js').catch(() => {});
