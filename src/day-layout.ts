// Where each thing of a day stands on its line. No React and no DOM here, so the tests can read it.
//
// The line is not to scale. A capsule is as tall as its thing is long, but never lower than it is
// wide, so five minutes still carry their picture and their words, and there is always a gap to
// the next one, also where one begins as the other ends. Things that share a time follow one
// another in the order they begin, and the line between them says that they overlap. What is left
// of the height goes to the empty hours: on a day with room they keep their true length, and on a
// full one they fold up. The clock beside the line says the times.

const MINUTE = 60000,
  HOUR = 60 * MINUTE;
/** A capsule's width, which is also the least it is high. */
export const CAP = 44;
/** Between two capsules that touch in time. */
export const GAP = 10;
/** The line between two that overlap is long enough to say so. */
const CLASH = 36;
/** And one with now on it, to hold the pointer. */
const BESIDE = 30;
/** An hour with nothing in it on a day with room, and the height a day has before they fold. */
const WIDE = 62,
  VIEW = 620;
/** Hours asleep are not worth a screen: no empty stretch between two things is higher than this,
    and none before the first or after the last higher than the second. */
const FAR = 168,
  EDGE = 250;
/** The least an empty stretch takes: enough to be seen as one, and a little more for a longer one. */
const least = (ms: number) => (ms < 5 * MINUTE ? 0 : 16 + Math.min(6, ms / HOUR) * 12);
/** Words of three lines, and of four, need a capsule this tall. */
const THREE = 66,
  FOUR = 88;

/** How tall a capsule is for a length of time: round up to a quarter of an hour, then growing, and
    slower past two hours so that one long block does not push the day off the screen. */
export function tall(ms: number, width = CAP) {
  const minutes = Math.max(0, ms / MINUTE - 15);
  return Math.round(
    width + Math.min(105, minutes) * 0.82 + Math.max(0, Math.min(180, minutes - 105)) * 0.36,
  );
}

/** Spent past a plan, where it is enough to be worth showing. */
export function overOf(item: {
  kind: string;
  length: number;
  parts: { start: number; end: number }[];
}) {
  const over = item.parts.reduce((sum, part) => sum + part.end - part.start, -item.length);
  return item.kind === 'plan' && over >= 5 * MINUTE ? over : 0;
}
/** What a capsule has below the end of its plan: as much as the time spent past it is long, and
    never so little that it is lost in the round end. */
export const extra = (ms: number, over: number, width = CAP) =>
  over > 0 ? Math.max(10, tall(ms + over, width) - tall(ms, width)) : 0;

/** The length a capsule of such a height stands for, five minutes at the least: `tall` back again,
    for one that is drawn out by hand. Below its round shape a pixel is a minute. */
export function long(height: number, width = CAP) {
  const over = height - width,
    minutes =
      over < 0
        ? 15 + over
        : over < 105 * 0.82
          ? 15 + over / 0.82
          : 120 + (over - 105 * 0.82) / 0.36;
  return Math.max(5, minutes) * MINUTE;
}

/** How far down the water stands in a capsule. A little of it always shows, and while the thing is
    being timed there is always a surface with room under it. */
export function waterline(share: number, height: number, live: boolean) {
  if (share <= 0 && !live) return 0;
  if (share >= 0.95 && !live) return height;
  return Math.min(height - 9, Math.max(10, share * height));
}
/** Where a capsule's picture stands: in the middle, or as near it as keeps all of it on one side of
    the water's surface. Where neither side has the room it stays in the middle. */
export function pictureSpot(height: number, at: number, size = 20) {
  const middle = height / 2,
    half = size / 2;
  if (at <= 0 || at >= height) return middle;
  // Over the surface comes the paler wave behind it (wave.ts), which would cross the picture too;
  // a low capsule may only have the room to keep clear of the surface itself.
  for (const over of [half + 15, half + 4]) {
    if (middle >= at + half + 4 || middle <= at - over) return middle;
    const spots = [at - over, at + half + 4].filter((y) => y - half >= 6 && y + half <= height - 6);
    if (spots.length) return spots.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  }
  return middle;
}

export type Slot = {
  key: string;
  from: number;
  to: number;
  /** What its height comes from: the length planned, or spent where nothing was planned. */
  length: number;
  /** Spent past what was planned. */
  over?: number;
  /** Planned or in a calendar, so that sharing a time with another such thing is worth saying. */
  fixed: boolean;
  /** Being timed right now. */
  live?: boolean;
};
export type Row = {
  key: string;
  /** Of the capsule. */
  top: number;
  height: number;
  lines: 2 | 3 | 4;
  /** The line down to the next capsule: joined, empty for so long, or overlapping by so much. The
      next one can overlap an earlier one than this; `with` is the key of it. */
  after: { height: number; clash: number; free: number; with: string } | null;
};
export type DayLine = {
  height: number;
  rows: Row[];
  /** Clock times beside the line; `soft` ones only say how the hours pass. */
  marks: { time: number; y: number; soft: boolean }[];
  /** Before the first thing and after the last one. */
  lead: { from: number; to: number; height: number };
  tail: { from: number; to: number; height: number };
  /** The time it is, and the row it falls in when it falls in one. */
  now: { y: number; row: string } | null;
  /** The time a height stands for, for something dropped there, and the height of a time. */
  time: (y: number) => number;
  place: (time: number) => number;
};

/** How long a thing shares with those before it in the list, and which of them lasts longest. */
export function overlap(all: Pick<Slot, 'key' | 'from' | 'to' | 'fixed'>[], index: number) {
  const slot = all[index];
  let clash = 0,
    other = '';
  for (const before of slot.fixed ? all.slice(0, index) : []) {
    const ms = Math.min(before.to, slot.to) - slot.from;
    if (before.fixed && ms > 0 && ms >= clash) {
      clash = ms;
      other = before.key;
    }
  }
  return { clash, with: other };
}

export function dayLine(
  slots: Slot[],
  opts: { from: number; to: number; now?: number; padFrom: number; padTo: number },
): DayLine {
  const { from, to, now } = opts,
    all = [...slots].sort((a, b) => a.from - b.from || b.to - a.to),
    first = all[0]?.from ?? now ?? opts.padFrom,
    // How far the day has been spoken for by each point: one long thing can outlast those after it.
    reach: number[] = [];
  for (const slot of all) reach.push(Math.max(reach.at(-1) ?? 0, slot.to));
  const last = reach.at(-1) ?? first;
  const between = all.slice(1).map((slot, i) => ({
    free: Math.max(0, slot.from - reach[i]),
    ...overlap(all, i + 1),
  }));
  // The last thing that has begun: now is in it or after it, so that beside the line the time never
  // stands above one that has passed. What is being timed comes before that.
  const timing = all.findIndex((slot) => slot.live),
    current =
      timing >= 0 || now === undefined ? timing : all.filter((slot) => slot.from <= now).length - 1,
    inside = current >= 0 && (all[current].live || now! < all[current].to);
  const joins: number[] = between.map((b, i) =>
    b.free ? 0 : b.clash >= MINUTE ? CLASH : i === current && !inside ? BESIDE : GAP,
  );
  const known = now === undefined || (now >= first && now <= last) ? [] : [now],
    floor = (time: number) => from + Math.floor((time - from) / HOUR) * HOUR,
    ceil = (time: number) => from + Math.ceil((time - from) / HOUR) * HOUR;
  const high = (slot: Slot) => tall(slot.length) + extra(slot.length, slot.over ?? 0);
  // A day with room shows its usual hours around what is in it; a full one only itself.
  const busy = all.reduce((sum, slot) => sum + high(slot), 0) + joins.reduce((a, b) => a + b, 0),
    spans = (start: number, stop: number) =>
      [first - start, ...between.map((b) => b.free), stop - last].reduce((a, b) => a + b, 0) / HOUR;
  let start = Math.max(from, Math.min(opts.padFrom, floor(first), ...known.map(floor))),
    stop = Math.min(
      to,
      Math.max(opts.padTo, ceil(last), ...known.map((time) => ceil(time + HOUR))),
    ),
    px = Math.min(WIDE, (VIEW - busy) / Math.max(0.5, spans(start, stop)));
  if (all.length && px < 34) {
    start = Math.max(from, Math.min(first, ...known));
    stop = Math.min(to, Math.max(last, ...known));
    px = Math.min(WIDE, Math.max(0, (VIEW - busy) / Math.max(0.5, spans(start, stop))));
  }
  const empty = (ms: number) =>
    ms <= 0 ? 0 : GAP + Math.max(Math.min(FAR, (ms / HOUR) * px) - GAP, least(ms));
  const edge = (ms: number) =>
    ms <= 0 ? 0 : Math.max(Math.min(all.length ? EDGE : Infinity, (ms / HOUR) * px), least(ms));

  const lead = { from: start, to: first, height: edge(first - start) },
    rows: Row[] = [],
    marks: DayLine['marks'] = [],
    points: { time: number; y: number }[] = [{ time: start, y: 0 }];
  const point = (time: number, y: number) => {
    const before = points.at(-1)!;
    if (time > before.time) points.push({ time, y });
  };
  let y = lead.height,
    here: DayLine['now'] = null;
  if (now !== undefined && now < first)
    here = { y: ((now - start) / Math.max(1, first - start)) * lead.height, row: '' };
  all.forEach((slot, index) => {
    const height = high(slot),
      next = between[index],
      after = next ? { ...next, height: next.free ? empty(next.free) : joins[index] } : null;
    rows.push({
      key: slot.key,
      top: y,
      height,
      lines: height >= FOUR ? 4 : height >= THREE ? 3 : 2,
      after,
    });
    marks.push({ time: slot.from, y: y + CAP / 2 - 13, soft: false });
    point(slot.from, y);
    if (now !== undefined && index === current && inside)
      here = {
        y: y + Math.min(1, (now - slot.from) / Math.max(1, slot.to - slot.from)) * height,
        row: slot.key,
      };
    point(slot.to, y + height);
    y += height;
    if (after) {
      if (now !== undefined && index === current && !inside)
        // Something longer above it may still go on: then now is a little way down.
        here = {
          y:
            y +
            Math.max(
              0.35 * Math.min(after.height, 40),
              after.free && ((now - reach[index]) / after.free) * after.height,
            ),
          row: '',
        };
      // When it ended is in the words too: beside the line it is there where there is room for it.
      if (after.free >= 25 * MINUTE && height >= CAP + 8 && slot.to === reach[index])
        marks.push({ time: reach[index], y, soft: false });
      y += after.height;
    }
  });
  const tail = { from: last, to: stop, height: edge(stop - last) };
  if (all.length && rows.at(-1)!.height >= CAP + 8 && all.at(-1)!.to === last)
    marks.push({ time: last, y, soft: false });
  if (now !== undefined && now >= first && !here)
    here = {
      y: y + (Math.max(0, now - last) / Math.max(1, stop - last)) * tail.height,
      row: '',
    };
  point(stop, y + tail.height);
  y += tail.height;

  const at = (value: number, a: 'time' | 'y', b: 'time' | 'y') => {
    if (value <= points[0][a]) return points[0][b];
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1],
        q = points[i];
      if (value <= q[a])
        return p[b] + ((value - p[a]) / Math.max(1e-9, q[a] - p[a])) * (q[b] - p[b]);
    }
    return points.at(-1)![b];
  };
  // Whole hours beside the empty stretches, as far apart as reads well and clear of the other times.
  const open = [
    lead,
    tail,
    ...rows.map((row, i) => ({
      from: reach[i],
      to: all[i + 1]?.from ?? 0,
      height: row.after?.free ? row.after.height : 0,
    })),
  ];
  for (const part of open) {
    if (part.height < 26) continue;
    const hour = (HOUR / (part.to - part.from)) * part.height,
      step = [1, 2, 3, 6].find((n) => n * hour >= 26) ?? 6;
    for (let time = floor(part.from); time <= part.to; time += HOUR) {
      const place = at(time, 'time', 'y');
      if (time < part.from || new Date(time).getHours() % step) continue;
      if (marks.every((mark) => Math.abs(mark.y - place) >= 22))
        marks.push({ time, y: place, soft: true });
    }
  }
  marks.sort((a, b) => a.y - b.y);
  return {
    height: y,
    rows,
    marks,
    lead,
    tail,
    now: here,
    time: (value) => at(value, 'y', 'time'),
    place: (value) => at(value, 'time', 'y'),
  };
}
