import { useEffect, useLayoutEffect, useRef } from 'react';
import { Water, type WaterDir } from './water';
import './water.css';

/**
 * Something filling up with water, laid over the box it is put in (or the nearest one marked with
 * data-vessel, where words stand between it and the pointer). `level` is the share that is
 * filled, and while it is `running` the water is never quite still. A pointer drawn through the box
 * moves the water, a press strikes it, and so does `knock` when it changes.
 */
export default function Fill({
  level,
  dir = 'up',
  running,
  counting = running,
  glass = false,
  turn = 0.4,
  knock,
}: {
  level: number;
  dir?: WaterDir;
  running: boolean;
  /** Time is being counted towards an end, or waits in the middle of it. */
  counting?: boolean;
  /** It is a timer's dark block, with white words over it. */
  glass?: boolean;
  /** 0 to 1: which water this is, so that no two beside each other move as one. */
  turn?: number;
  knock?: unknown;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    water = useRef<Water>(null);
  useLayoutEffect(() => {
    const box = canvas.current!,
      vessel = box.closest<HTMLElement>('[data-vessel]') || box.parentElement!,
      made = new Water(box, { dir, glass, turn, vessel });
    water.current = made;
    let from = { x: 0, at: 0 };
    const share = (event: PointerEvent) => {
      const { left, width } = box.getBoundingClientRect();
      return (event.clientX - left) / width;
    };
    const enter = (event: PointerEvent) => (from = { x: event.clientX, at: event.timeStamp });
    // A small vessel is crossed in a moment, and should still be seen to answer.
    const narrow = () => Math.max(1, Math.min(2, 115 / box.clientWidth));
    // As fast as the pointer goes, so deep is the furrow.
    const move = (event: PointerEvent) => {
      const time = Math.max(4, event.timeStamp - from.at),
        speed = Math.abs(event.clientX - from.x) / time;
      if (time < 90) {
        made.dent(share(event), 1.9, Math.min(0.42, speed * 0.5) * narrow());
        // and it takes some of the water along.
        const drawn = ((event.clientX - from.x) / time) * 26 * narrow();
        made.shove(-Math.max(-40, Math.min(40, drawn)));
      }
      from = { x: event.clientX, at: event.timeStamp };
    };
    const press = (event: PointerEvent) =>
      made.dent(share(event), 1.1 * Math.sqrt(narrow()), 1.2 * narrow());
    const tint = () => made.tint();
    vessel.addEventListener('pointerenter', enter);
    vessel.addEventListener('pointermove', move);
    vessel.addEventListener('pointerdown', press);
    for (const kind of ['transitionrun', 'transitionend'] as const)
      box.addEventListener(kind, tint);
    return () => {
      vessel.removeEventListener('pointerenter', enter);
      vessel.removeEventListener('pointermove', move);
      vessel.removeEventListener('pointerdown', press);
      made.stop();
    };
  }, [dir, glass, turn]);
  useLayoutEffect(
    () => water.current?.set(level, running, counting),
    [level, running, counting, dir, glass, turn],
  );
  const seen = useRef(knock);
  useEffect(() => {
    // Over a timer it is only a minute that went by: a low wave, from one wall to the other.
    if (seen.current !== knock)
      if (glass) water.current?.dent(Math.random() < 0.5 ? 0.06 : 0.94, 2.4, 0.5);
      else water.current?.dent(0.3, 1.2, 1.1);
    seen.current = knock;
  }, [knock, glass]);
  return <canvas className="water" ref={canvas} aria-hidden="true" />;
}
