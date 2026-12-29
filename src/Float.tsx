import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { OVERLAY, placeInWindow } from './overlay';
import './float.css';

/**
 * A small panel that opens under a control: a month to pick a day from, a few settings. It lies
 * over everything, keeps inside the window, and goes away by Escape or a press outside it.
 */
export default function Float({
  anchor,
  onClose,
  label,
  className = '',
  children,
  keepFocus = false,
}: {
  anchor: RefObject<HTMLElement | null>;
  onClose: (escaped?: boolean) => void;
  label: string;
  className?: string;
  children: ReactNode;
  /** The control it belongs to is typed in: a press in the panel leaves the caret there. */
  keepFocus?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null),
    close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const panel = box.current,
      at = anchor.current;
    if (!panel || !at) return;
    panel.showPopover?.();
    const place = () => {
      if (!at.isConnected) return close.current();
      const rect = at.getBoundingClientRect(),
        spot = placeInWindow(
          { width: panel.offsetWidth, height: panel.offsetHeight },
          { left: rect.left - 4, top: rect.top, bottom: rect.bottom },
        );
      panel.style.left = `${spot.left}px`;
      panel.style.top = `${spot.top}px`;
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(panel);
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!panel.contains(target) && !at.contains(target)) close.current();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close.current(true);
    };
    const moved = (event: Event) => {
      if (!(event.target instanceof Node && panel.contains(event.target))) place();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('scroll', moved, true);
    window.addEventListener('resize', place);
    return () => {
      watch.disconnect();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', place);
    };
  }, []);
  useEffect(() => {
    if (keepFocus) return;
    box.current?.querySelector<HTMLElement>('[data-first], button, input')?.focus();
    return () => anchor.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={box}
      popover="manual"
      className={`float ${className}`}
      role="dialog"
      aria-label={label}
      onPointerDown={keepFocus ? (event) => event.preventDefault() : undefined}
      {...{ [OVERLAY]: '' }}
    >
      {children}
    </div>
  );
}
