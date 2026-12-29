import { isWeb } from './platform';

/**
 * How large everything is drawn, in percent. In the desktop window the page is zoomed by
 * electron/main.cjs, as Ctrl and + does in a browser. A phone has nothing below the usual size:
 * its letters are as small as they should get, and Safari zooms in on a smaller field by itself.
 */
export const SIZES: [number, string][] = [
  ...(isWeb ? [] : ([[90, '작게']] as [number, string][])),
  [100, '보통'],
  [112, '크게'],
  [125, '더 크게'],
];
/** The next size up or down from this one. */
export function nextSize(size: number, by: 1 | -1) {
  const sizes = SIZES.map(([value]) => value);
  return by > 0
    ? (sizes.find((value) => value > size) ?? size)
    : (sizes.filter((value) => value < size).at(-1) ?? size);
}
/** On a phone the page is laid out as if the screen were narrower and then fills it. */
export function drawPage(size: number) {
  if (!isWeb) return;
  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]'),
    content = `${size === 100 ? 'width=device-width, ' : ''}initial-scale=${Math.max(100, size) / 100}, viewport-fit=cover`;
  if (viewport && viewport.content !== content) viewport.content = content;
}
