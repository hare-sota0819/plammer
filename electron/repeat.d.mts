/** How something comes round again. See repeat.mjs. */
export type Repeat = {
  every: 'day' | 'week' | 'month' | 'year';
  interval: number;
  /** 0 Sunday to 6 Saturday, for a weekly one. */
  days?: number[];
  /** A monthly one that goes by the weekday ("셋째 화요일") rather than the date. */
  nth?: boolean;
  /** The last day it may fall on; '' for no end. */
  until: string;
};
export function shift(day: string, by: number): string;
export function between(from: string, to: string): number;
export function weekday(day: string): number;
export function cleanRepeat(value: unknown, start?: string): Repeat | null;
export function sameRepeat(a: Repeat | null, b: Repeat | null): boolean;
export function daysOf(
  rule: Repeat | null,
  start: string,
  from: string,
  to: string,
  most?: number,
): string[];
export function nextOf(rule: Repeat | null, start: string, after: string): string;
export function shiftRepeat<T extends Repeat | null>(rule: T, by: number): T;
export function repeatText(
  rule: Repeat | null,
  start: string,
  options?: { until?: boolean },
): string;
export function toRRule(
  rule: Repeat,
  start: string,
  options: { allDay: boolean; endOf: (day: string) => number },
): string;
export function fromRRule(
  lines: string[] | undefined,
  start: string,
  options: { dayOf: (time: number) => string },
): Repeat | null;
