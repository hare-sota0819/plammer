import type { CSSProperties } from 'react';
import type { Snapshot } from './types';
import { colourOf, type DayItem } from './day-items';

/**
 * What kind of thing it is, in the shapes the month has: a deadline is a dot, a first day a ring,
 * a time plan the day's upright bar, a calendar's event the same bar with nothing in it.
 */
export default function Mark({ item, data }: { item: DayItem; data: Snapshot }) {
  return (
    <i
      className={`month-mark pc ${item.kind}${item.days ? ' whole' : ''}`}
      style={{ '--pc': colourOf(item, data) || '#8a8a88' } as CSSProperties}
      aria-hidden="true"
    />
  );
}
