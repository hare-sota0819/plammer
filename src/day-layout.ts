// Where each thing of a day stands on its line. No React and no DOM here, so the tests can read it.
//
// The line is not to scale. A capsule is as tall as its thing is long, but never lower than it is
// wide, so five minutes still carry their picture and their words, and there is always a gap to
// the next one, also where one begins as the other ends. Things that share a time follow one
// another in the order they begin, and the line between them says that they overlap. What is left
// of the height goes to the empty hours: on a day with room they keep their true length, and on a
// full one they fold up. The clock beside the line says the times.
//
// The line goes from the day's first minute to its last, whatever is on it: any hour that is still
// to come can be pressed to plan something there, so none of those folds until it can't be hit.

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
/** Hours asleep are not worth a screen: an empty stretch between two things stops growing here, and
    one before the first or after the last at the second. */
const FAR = 168,
  EDGE = 250;
/** But an hour still to come is never lower than this: its time stands beside it with air around it,
    and a quarter of it is wide enough to press. A day whose hours would have to be is a full one. */
const OPEN = 34;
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

/** Spent past a plan or an event, where it is enough to be worth showing. */
export function overOf(item: {
  kind: string;
  length: number;
  parts: { start: number; end: number }[];
}) {
  const over = item.parts.reduce((sum, part) => sum + part.end - part.start, -item.length);
  return item.kind !== 'loose' && over >= 5 * MINUTE ? over : 0;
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
  // Past the surface its face still shows, and the water rocks. A low capsule may only have the
  // room to keep clear of the surface itself.
  for (const spare of [8, 4]) {
    const spots = [at - half - spare, at + half + spare];
    if (middle <= spots[0] || middle >= spots[1]) return middle;
    const fits = spots.filter((y) => y - half >= 6 && y + half <= height - 6);
    if (fits.length) return fits.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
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
  opts: {
    from: number;
    to: number;
    now?: number;
    /** From when on something can still be planned: now, or all of the day, or none of it. */
    open: number;
    /** The hours a day is mostly about: it is these that are to fit on a screen. */
    padFrom: number;
    padTo: number;
  },
): DayLine {
  const { from, to, now, open } = opts,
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
  const pace = (start: number, stop: number) =>
    Math.min(WIDE, Math.max(0, (VIEW - busy) / Math.max(0.5, spans(start, stop))));
  let px = pace(
    Math.max(from, Math.min(opts.padFrom, floor(first), ...known.map(floor))),
    Math.min(to, Math.max(opts.padTo, ceil(last), ...known.map((time) => ceil(time + HOUR)))),
  );
  if (px < OPEN) px = pace(Math.min(first, ...known), Math.max(last, ...known));
  // With nothing on it a day is a ruler: every hour the same. One gone by takes a screen and no more.
  if (!all.length) px = open >= to ? (VIEW / (to - from)) * HOUR : WIDE;
  /** An empty stretch: how high it is, and how far down it now is. */
  const empty = (start: number, stop: number, most: number, spare = 0) => {
    if (stop <= start) return { gone: 0, height: 0 };
    const past = Math.max(0, Math.min(stop, open) - start) / HOUR,
      ahead = (stop - start) / HOUR - past;
    if (!all.length) return { gone: past * px, height: (past + ahead) * px };
    const gone = Math.min(most, past * px),
      rest = Math.max(Math.min(most, ahead * px), ahead * OPEN),
      height = Math.max(gone + rest, spare + least(stop - start)),
      // The pointer keeps clear of what is above and under it.
      clear = 0.35 * Math.min(height, 40);
    return {
      gone: Math.min(height - clear, Math.max(clear, (gone / Math.max(1, gone + rest)) * height)),
      height,
    };
  };

  const before = empty(from, first, EDGE),
    lead = { from, to: first, height: before.height },
    rows: Row[] = [],
    marks: DayLine['marks'] = [],
    points: { time: number; y: number }[] = [{ time: from, y: 0 }];
  const point = (time: number, y: number) => {
    if (time > points.at(-1)!.time) points.push({ time, y });
  };
  // The hours gone by can be closer together than those to come: the line bends at now.
  const bend = (start: number, stop: number, y: number, gone: number) => {
    if (open > start && open < stop) point(open, y + gone);
  };
  bend(from, first, 0, before.gone);
  let y = lead.height,
    here: DayLine['now'] = null;
  if (now !== undefined && now < first) here = { y: before.gone, row: '' };
  all.forEach((slot, index) => {
    const height = high(slot),
      next = between[index],
      gap = next?.free ? empty(reach[index], reach[index] + next.free, FAR, GAP) : null,
      after = next ? { ...next, height: gap?.height ?? joins[index] } : null;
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
        here = { y: y + (gap?.gone ?? 0.35 * after.height), row: '' };
      if (gap) bend(reach[index], reach[index] + after.free, y, gap.gone);
      // When it ended is in the words too: beside the line it is there where there is room for it.
      if (after.free >= 25 * MINUTE && height >= CAP + 8 && slot.to === reach[index])
        marks.push({ time: reach[index], y, soft: false });
      y += after.height;
    }
  });
  const after = empty(last, to, EDGE),
    tail = { from: last, to, height: after.height };
  if (all.length && rows.at(-1)!.height >= CAP + 8 && all.at(-1)!.to === last)
    marks.push({ time: last, y, soft: false });
  if (now !== undefined && now >= first && !here)
    here = { y: y + (all.length ? after.gone : 0), row: '' };
  bend(last, to, y, after.gone);
  point(to, y + tail.height);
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
  // Where the day ends and begins, then whole hours beside the empty stretches, as far apart as
  // reads well and clear of the other times.
  const say = (time: number, y: number) => {
    if (marks.every((mark) => Math.abs(mark.y - y) >= 22)) marks.push({ time, y, soft: true });
  };
  say(to, y);
  say(from, 0);
  const parts = [
    lead,
    tail,
    ...rows.map((_, i) => ({ from: reach[i], to: all[i + 1]?.from ?? 0 })),
  ];
  for (const part of parts.flatMap(({ from, to }) =>
    open > from && open < to
      ? [
          { from, to: open },
          { from: open, to },
        ]
      : [{ from, to }],
  )) {
    const height = at(part.to, 'time', 'y') - at(part.from, 'time', 'y');
    if (part.to <= part.from || height < 26) continue;
    const hour = (HOUR / (part.to - part.from)) * height,
      step = [1, 2, 3, 6].find((n) => n * hour >= 26) ?? 6;
    for (let time = floor(part.from); time <= part.to; time += HOUR) {
      if (time >= part.from && !(new Date(time).getHours() % step))
        say(time, at(time, 'time', 'y'));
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
