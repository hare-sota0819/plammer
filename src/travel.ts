import { useEffect, useRef } from 'react';

export type Screen = 'timeline' | 'calendar' | 'tasks' | 'stats' | 'archive';
type Place = { view: Screen; day: string };
const MOST = 50;

/**
 * Where one has been: the screens and days looked at, to go back to and on again, as a browser
 * does with its pages. A mouse's side buttons do it too.
 */
export function useTravel(view: Screen, day: string, go: (place: Place) => void) {
  const back = useRef<Place[]>([]),
    on = useRef<Place[]>([]),
    here = useRef<Place>({ view, day }),
    travelling = useRef(false),
    latest = useRef(go);
  latest.current = go;
  useEffect(() => {
    const before = here.current;
    if (before.view === view && before.day === day) return;
    here.current = { view, day };
    if (travelling.current) return void (travelling.current = false);
    // Another day while a screen without one is shown is not a place of its own.
    if (before.view === view && view !== 'timeline') return;
    back.current = [...back.current.slice(1 - MOST), before];
    on.current = [];
  }, [view, day]);
  const move = (by: 1 | -1) => {
    const from = by < 0 ? back : on,
      to = by < 0 ? on : back,
      place = from.current.pop();
    if (!place) return false;
    to.current.push(here.current);
    travelling.current = true;
    latest.current(place);
    return true;
  };
  const mover = useRef(move);
  mover.current = move;
  useEffect(() => {
    const press = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      if (event.type === 'mouseup') mover.current(event.button === 3 ? -1 : 1);
    };
    window.addEventListener('mouseup', press);
    window.addEventListener('mousedown', press);
    return () => {
      window.removeEventListener('mouseup', press);
      window.removeEventListener('mousedown', press);
    };
  }, []);
  return { back: () => move(-1), on: () => move(1) };
}
