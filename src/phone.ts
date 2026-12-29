import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { platform } from './platform';

/** The app opened in a browser instead of in the desktop window. */
export const isWeb = platform === 'web';
// One column; it must match the stylesheet and App's SINGLE.
const PHONE = '(max-width: 719px)';

/** A phone-sized browser: one column, a tab bar along the bottom and the timer as a sheet. */
export function usePhone() {
  const [phone, setPhone] = useState(() => isWeb && matchMedia(PHONE).matches);
  useEffect(() => {
    if (!isWeb) return;
    const media = matchMedia(PHONE),
      update = () => setPhone(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return phone;
}

/**
 * A finger has no right button: holding still on something for half a second asks for its menu,
 * the way a right-click does. Moving, lifting or scrolling before that calls it off.
 */
export function installLongPress() {
  if (!isWeb) return;
  let timer: number | undefined,
    start = { x: 0, y: 0 },
    fired = 0;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  document.addEventListener(
    'touchstart',
    (event) => {
      cancel();
      fired = 0;
      if (event.touches.length !== 1) return;
      const touch = event.touches[0],
        target = event.target as Element | null;
      // Text being edited keeps the system's own press-and-hold; a row that can be carried has its own.
      if (!target || target.closest('input, textarea, select, [contenteditable], [data-hold]'))
        return;
      start = { x: touch.clientX, y: touch.clientY };
      timer = window.setTimeout(() => {
        fired = performance.now();
        target.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: start.x,
            clientY: start.y,
          }),
        );
      }, 500);
    },
    { passive: true },
  );
  document.addEventListener(
    'touchmove',
    (event) => {
      const touch = event.touches[0];
      if (touch && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) cancel();
    },
    { passive: true },
  );
  document.addEventListener('touchend', cancel, { passive: true });
  document.addEventListener('touchcancel', cancel, { passive: true });
  document.addEventListener('scroll', cancel, { passive: true, capture: true });
  // The tap that ends a long press must not also press what is under the finger.
  document.addEventListener(
    'click',
    (event) => {
      // Only the click of that same touch: a later one, by a mouse say, is its own.
      const mine = fired && performance.now() - fired < 1200;
      fired = 0;
      if (!mine) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
}

/**
 * A phone's keyboard lies over the page instead of making it shorter, and what is held to the
 * bottom of the screen, a sheet's button say, goes under it. How much is left to see is told to
 * the stylesheets: --view-h and --view-top for the part in sight, --kb for what is covered.
 */
export function installKeyboard() {
  const view = window.visualViewport,
    root = document.documentElement;
  if (!isWeb || !view) return;
  const read = () => {
    const covered = Math.round(root.clientHeight - view.height - view.offsetTop),
      typing = document.activeElement?.matches('input, textarea, [contenteditable]');
    // Zoomed in, less of the page is in sight too; and the address bar's coming and going is small.
    const up = !!typing && view.scale < 1.05 && root.clientHeight - view.height > 120;
    if (!up) {
      if (root.dataset.keyboard) window.scrollTo(0, 0);
      delete root.dataset.keyboard;
      for (const name of ['--view-h', '--view-top', '--kb']) root.style.removeProperty(name);
      return;
    }
    const shown = !!root.dataset.keyboard;
    root.dataset.keyboard = 'up';
    root.style.setProperty('--view-h', `${Math.round(view.height)}px`);
    root.style.setProperty('--view-top', `${Math.round(view.offsetTop)}px`);
    root.style.setProperty('--kb', `${Math.max(0, covered)}px`);
    // Safari has already moved the field into sight, but by the page's old height.
    if (!shown) document.activeElement?.scrollIntoView({ block: 'nearest' });
  };
  view.addEventListener('resize', read);
  view.addEventListener('scroll', read);
  document.addEventListener('focusin', read);
  document.addEventListener('focusout', () => setTimeout(read, 60));
}

/**
 * A sideways flick across something turns it: 1 for the next one (finger moving left), -1 for the
 * one before. Slow drags and anything more down than across are left to scrolling.
 */
export function useSwipe(
  ref: RefObject<HTMLElement | null>,
  turn: (step: 1 | -1) => void,
  active = true,
) {
  const latest = useRef(turn);
  latest.current = turn;
  useEffect(() => {
    const element = ref.current;
    if (!element || !active) return;
    let x = 0,
      y = 0,
      at = 0;
    const down = (event: TouchEvent) => {
      at = event.touches.length === 1 ? event.timeStamp : 0;
      if (at) ({ clientX: x, clientY: y } = event.touches[0]);
    };
    const up = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!at || !touch) return;
      const dx = touch.clientX - x,
        dy = touch.clientY - y;
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 2 && event.timeStamp - at < 600)
        latest.current(dx < 0 ? 1 : -1);
      at = 0;
    };
    element.addEventListener('touchstart', down, { passive: true });
    element.addEventListener('touchend', up, { passive: true });
    return () => {
      element.removeEventListener('touchstart', down);
      element.removeEventListener('touchend', up);
    };
  }, [ref, active]);
}

/**
 * A sheet is pulled down by its handle: it follows the finger, and let go far enough down (or
 * flicked) it closes; otherwise it settles back.
 */
export function usePullDown(
  handle: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  close: () => void,
  active = true,
) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const grip = handle.current,
      sheet = panel.current;
    if (!grip || !sheet || !active) return;
    let from = 0,
      at = 0,
      pulled = 0,
      held = false;
    const down = (event: TouchEvent) => {
      // A menu longer than the screen is scrolled by the same finger.
      held = grip !== sheet || sheet.scrollHeight <= sheet.clientHeight + 1;
      if (!held) return;
      from = event.touches[0].clientY;
      at = event.timeStamp;
      pulled = 0;
      sheet.style.transition = 'none';
    };
    const move = (event: TouchEvent) => {
      if (!held) return;
      pulled = Math.max(0, event.touches[0].clientY - from);
      sheet.style.transform = `translateY(${pulled}px)`;
      // The page behind must not scroll along.
      if (event.cancelable) event.preventDefault();
    };
    const up = (event: TouchEvent) => {
      if (!held) return;
      const fast = pulled > 24 && pulled / Math.max(1, event.timeStamp - at) > 0.6;
      const settle = () => {
        sheet.style.transition = '';
        sheet.style.transform = '';
      };
      if (pulled > 96 || fast) {
        // It goes on down from where the finger left it, not from the top again.
        latest.current();
        requestAnimationFrame(settle);
      } else settle();
      pulled = 0;
    };
    grip.addEventListener('touchstart', down, { passive: true });
    grip.addEventListener('touchmove', move, { passive: false });
    grip.addEventListener('touchend', up);
    grip.addEventListener('touchcancel', up);
    return () => {
      grip.removeEventListener('touchstart', down);
      grip.removeEventListener('touchmove', move);
      grip.removeEventListener('touchend', up);
      grip.removeEventListener('touchcancel', up);
    };
  }, [handle, panel, active]);
}

/**
 * A sheet that is taken away, whatever took it away, goes down the way it came: a copy of it that
 * cannot be touched stays behind for the moment that takes.
 */
export function useSlideOut(
  panel: RefObject<HTMLElement | null>,
  active: boolean,
  /** It has gone down by itself already. */
  gone?: RefObject<boolean>,
) {
  useLayoutEffect(() => {
    const sheet = panel.current;
    if (!sheet || !active) return;
    return () => {
      const app = sheet.closest('.phone');
      if (!app || gone?.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const veil = document.createElement('div'),
        copy = sheet.cloneNode(true) as HTMLElement,
        from = sheet.style.transform || 'none';
      veil.className = 'sheet-gone';
      veil.setAttribute('aria-hidden', 'true');
      veil.inert = true;
      copy.removeAttribute('popover');
      copy.removeAttribute('role');
      for (const named of [copy, ...copy.querySelectorAll('[id]')]) named.removeAttribute('id');
      veil.append(copy);
      app.append(veil);
      copy.scrollTop = sheet.scrollTop;
      const timing = {
        duration: 200,
        easing: 'cubic-bezier(0.4, 0, 1, 1)',
        fill: 'forwards',
      } as const;
      veil.animate([{}, { backgroundColor: 'transparent' }], timing);
      copy.animate([{ transform: from }, { transform: 'translateY(100%)' }], timing).onfinish =
        () => veil.remove();
      // A page put to sleep in the middle of it never hears that it finished.
      setTimeout(() => veil.remove(), 600);
    };
  }, [panel, active]);
}

let dims = 0;
/**
 * While a sheet dims the page, the strip the phone draws over it, with the clock in it, is dimmed
 * along: left white it cuts across the top.
 */
export function useDimmed(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const theme = () => document.head.querySelector<HTMLMetaElement>('meta[data-dimmed]');
    if (!dims++) {
      const meta = document.createElement('meta'),
        probe = document.createElement('i');
      // The scrim laid over the page's own colour, worked out by the browser.
      document.querySelector('.phone')?.append(probe);
      const [page, scrim] = ['--main', '--scrim'].map((name) => {
        probe.style.backgroundColor = `var(${name})`;
        return (
          getComputedStyle(probe)
            .backgroundColor.match(/[\d.]+/g)
            ?.map(Number) || []
        );
      });
      probe.remove();
      if (page.length < 3 || scrim.length < 3) return () => void dims--;
      const a = scrim[3] ?? 1;
      meta.name = 'theme-color';
      meta.dataset.dimmed = '';
      meta.content = `rgb(${[0, 1, 2].map((i) => Math.round(page[i] * (1 - a) + scrim[i] * a)).join(', ')})`;
      document.head.prepend(meta);
    }
    return () => {
      if (!--dims) theme()?.remove();
    };
  }, [active]);
}
