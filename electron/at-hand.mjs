// Which event the timer is ready for while nothing is chosen. One small rule, read by the main
// process (the tray, the shortcut, the mini timer) and by the interface alike, which is why this
// file is a module and not .cjs.
//
// An event is what was planned, and its focus is what happened. The focus begins when it is begun
// and ends when it is ended, whatever the calendar says: sitting down a few minutes early is still
// the class, and a class let out early is over.

/** How long before an event its focus can begin and still be the event's. */
export const EARLY = 10 * 60000;
/** Focus shorter than this was a slip of the hand: it says nothing about the event being over. */
const MEANT = 60;

/** Whether an event is on, from a little before it: its focus then goes on until it is over. */
export const isOn = (event, now) =>
  !event.allDay &&
  Number.isFinite(event.start) &&
  Number.isFinite(event.end) &&
  now >= event.start - EARLY &&
  now < event.end;

/**
 * Whether the focus on an event was ended before the event was: then it is over, as far as the
 * timer goes, and is begun again only where it is asked for by name. `records` are those of the
 * event's subject, each { endedAt, seconds }.
 */
export const letGo = (event, records) =>
  records.some(
    (record) =>
      record.seconds >= MEANT &&
      record.endedAt >= event.start - EARLY &&
      record.endedAt < event.end,
  );

/**
 * The event to begin with nothing chosen. One that has begun comes before one that is about to,
 * the latest of those where there are two; of several about to begin, the first. `over` says which
 * of them have been let go.
 */
export function atHand(events, now, over = () => false) {
  const on = events.filter((event) => isOn(event, now) && !over(event)),
    begun = on.filter((event) => event.start <= now).sort((a, b) => b.start - a.start)[0];
  return begun || on.sort((a, b) => a.start - b.start)[0];
}
