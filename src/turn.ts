import { useEffect, useRef } from 'react';

const TURN = 'archive:turn';
/** Asks the screen that is shown to go a day, a week or a month back (-1) or on (1), or to today (0). */
export const askTurn = (step: number) =>
  window.dispatchEvent(new CustomEvent(TURN, { detail: step }));
/** Answers the arrow keys while a screen with days is shown. */
export function useTurn(turn: (step: number) => void) {
  const latest = useRef(turn);
  latest.current = turn;
  useEffect(() => {
    const on = (event: Event) => latest.current((event as CustomEvent<number>).detail);
    window.addEventListener(TURN, on);
    return () => window.removeEventListener(TURN, on);
  }, []);
}
