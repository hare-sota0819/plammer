import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { Water, type WaterDir } from './water';
import './water.css';

/**
 * Something filling up like water, laid over the box it is put in. `level` is the share that is
 * filled and `running` keeps the surface moving. Moving the pointer into the box knocks it, and so
 * does `knock` when it changes.
 */
export default function Fill({
  level,
  dir,
  running,
  ink,
  turn = 0.4,
  knock,
}: {
  level: number;
  dir: WaterDir;
  running: boolean;
  /** A copy of what is written on the box, seen only where the fill has reached. */
  ink?: RefObject<HTMLElement | null>;
  /** 0 to 1: which water this is, so that no two beside each other look cut from one sheet. */
  turn?: number;
  knock?: unknown;
}) {
  const host = useRef<HTMLSpanElement>(null),
    front = useRef<HTMLElement>(null),
    back = useRef<HTMLElement>(null),
    mid = useRef<HTMLElement>(null),
    deep = useRef<HTMLElement>(null),
    water = useRef<Water>(null);
  useLayoutEffect(() => {
    const box = host.current!,
      layers = {
        front: front.current!,
        back: back.current!,
        mid: mid.current!,
        deep: deep.current!,
        ink: () => ink?.current || null,
      },
      made = new Water(box, dir, layers, turn);
    water.current = made;
    const touch = (event: PointerEvent) => {
      const { left, width, top, height } = box.getBoundingClientRect();
      made.poke(
        0.7,
        (dir === 'right' ? event.clientY - top > height / 2 : event.clientX - left > width / 2)
          ? 1
          : -1,
      );
    };
    const parent = box.parentElement!;
    parent.addEventListener('pointerenter', touch);
    return () => {
      parent.removeEventListener('pointerenter', touch);
      made.stop();
    };
  }, [dir, turn]);
  // Before the first paint: the observer in Water then draws it once everything is in place.
  useLayoutEffect(() => water.current?.set(level, running), [level, running, dir, turn]);
  const seen = useRef(knock);
  useEffect(() => {
    if (seen.current !== knock) water.current?.poke(1);
    seen.current = knock;
  }, [knock]);
  return (
    <span className={`water ${dir}`} ref={host} aria-hidden="true">
      <i className="w-back" ref={back} />
      <i className="w-front" ref={front}>
        <i className="w-mid" ref={mid} />
        <i className="w-deep" ref={deep} />
      </i>
    </span>
  );
}
