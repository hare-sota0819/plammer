type Timed = { start: number; end: number; allDay?: boolean };
export const EARLY: number;
export function isOn(event: Timed, now: number): boolean;
export function letGo(event: Timed, records: { endedAt: number; seconds: number }[]): boolean;
export function atHand<T extends Timed>(
  events: T[],
  now: number,
  over?: (event: T) => boolean,
): T | undefined;
