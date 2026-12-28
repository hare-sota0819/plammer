import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { Water, type WaterDir } from './water';
import './water.css';

/**
 * Something filling up like water, laid over the box it is put in. `level` is the share that is
 * filled and `running` keeps the surface moving. Moving the pointer into the box knocks it.
 */
export default function Fill({
  level,
  dir,
  running,
  ink,
}: {
  level: number;
  dir: WaterDir;
  running: boolean;
  /** A copy of what is written on the box, seen only where the fill has reached. */
  ink?: RefObject<HTMLElement | null>;
}) {
  const host = useRef<HTMLSpanElement>(null),
    front = useRef<HTMLElement>(null),
    back = useRef<HTMLElement>(null),
    water = useRef<Water>(null);
  useLayoutEffect(() => {
    const box = host.current!,
      made = new Water(box, dir, {
        front: front.current!,
        back: back.current!,
        ink: () => ink?.current || null,
      });
    water.current = made;
    const knock = (event: PointerEvent) => {
      const { left, width, top, height } = box.getBoundingClientRect();
      made.poke(
        0.7,
        (dir === 'right' ? event.clientY - top > height / 2 : event.clientX - left > width / 2)
          ? 1
          : -1,
      );
    };
    const parent = box.parentElement!;
    parent.addEventListener('pointerenter', knock);
    return () => {
      parent.removeEventListener('pointerenter', knock);
      made.stop();
    };
  }, [dir]);
  useEffect(() => water.current?.set(level, running), [level, running, dir]);
  return (
    <span className="water" ref={host} aria-hidden="true">
      <i className="w-back" ref={back} />
      <i className="w-front" ref={front} />
    </span>
  );
}
