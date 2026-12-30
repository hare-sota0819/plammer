import { useLayoutEffect, type RefObject } from 'react';
import { placeInWindow, swallowTap } from './overlay';

/** Marks the controls that open a list, so pressing one again closes it instead of reopening. */
export const SWITCH = 'data-switch';

/**
 * What the lists to choose from have in common (TaskPicker, NamePicker): they lie over the window
 * by the control that opened them, close at a press outside, and give the keyboard back.
 */
export function usePickerBox(
  {
    box,
    input,
    anchor,
    phone,
    close,
  }: {
    box: RefObject<HTMLDivElement | null>;
    input: RefObject<HTMLInputElement | null>;
    anchor: HTMLElement | null;
    phone: boolean;
    close: () => void;
  },
  /** What its height depends on. */
  shape: unknown[],
) {
  useLayoutEffect(() => {
    const panel = box.current;
    if (!panel) return;
    const before = document.activeElement as HTMLElement | null;
    panel.showPopover?.();
    // A phone's keyboard would cover half the list before it has been looked at.
    if (phone) panel.focus({ preventScroll: true });
    else input.current?.focus();
    const outside = (event: PointerEvent) => {
      const target = event.target as Element;
      // The control that opened it closes it by itself.
      if (panel.contains(target) || (!phone && target.closest?.(`[${SWITCH}]`))) return;
      close();
      if (phone) swallowTap();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      // Back to where the keyboard was, unless something else has taken the focus meanwhile.
      // (The search box is still in the page at this point, and still holds it.)
      const now = document.activeElement;
      if (!now || now === document.body || panel.contains(now)) before?.focus?.();
    };
  }, []);
  // Under the control that opened it and as wide as the panel around that control. Without one in
  // sight (the shortcut, with the timer folded away) it sits at the top of the window instead.
  useLayoutEffect(() => {
    const panel = box.current;
    // On a phone it is a sheet, placed by the stylesheet.
    if (!panel || phone) return;
    const place = () => {
      const edge = 8,
        shown = anchor?.isConnected && anchor.offsetParent ? anchor : null,
        frame = shown?.closest<HTMLElement>('.task-panel, .task-fold');
      const rect = shown?.getBoundingClientRect(),
        outer = frame?.getBoundingClientRect(),
        pad = frame ? parseFloat(getComputedStyle(frame).paddingLeft) || 0 : 0;
      const width = Math.min(
          innerWidth - edge * 2,
          outer
            ? Math.max(264, outer.width - pad * 2)
            : shown?.matches('.name-field')
              ? Math.max(320, rect!.width)
              : 400,
        ),
        top = rect ? rect.bottom + 4 : 60;
      panel.style.width = `${width}px`;
      // The list scrolls inside whatever room there is below, so it never jumps above its control.
      // Only the timer along the bottom has none there: its list opens upwards.
      const below = innerHeight - edge - top,
        room = rect && below < 168 ? Math.max(below, rect.top - 60) : below;
      panel.style.maxHeight = `${Math.max(168, Math.min(440, room))}px`;
      // Over the timer's bar, not across it.
      const bar = shown?.closest('.bar-task')
        ? shown.closest('.timer-bar')?.getBoundingClientRect().top
        : undefined;
      // Something that looks like a field becomes the box that is typed in.
      const field = shown?.matches('.slip-ask, .name-field');
      const at = placeInWindow(
        { width, height: panel.offsetHeight },
        rect
          ? {
              left: outer ? outer.left + pad : rect.left,
              top: bar === undefined ? rect.top : bar - 4,
              bottom: field ? undefined : rect.bottom,
            }
          : { left: (innerWidth - width) / 2, top },
      );
      panel.style.left = `${at.left}px`;
      panel.style.top = `${at.top}px`;
    };
    place();
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
    };
  }, [anchor, phone, ...shape]);
}
