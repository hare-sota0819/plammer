import {
  fullness,
  measure,
  type DayRecord,
  type StickerBlock,
  type StickerNames,
  type StickerPart,
} from './sticker-data';
import { Tank } from './wave';
import { paint } from './water-paint';
import { read, tonesOf } from './water-tones';
import { hm, span } from './utils';

/**
 * A day's focus as a picture with nothing behind it, to be laid over a photo. Three designs, one
 * function: each draws what dayRecord (sticker-data.ts) gave it and works out nothing of its own.
 * All lengths are in the picture's own units; `scale` says how many pixels one of them gets.
 */
export type StickerStyle = 'capsule' | 'day' | 'tag';
export type StickerInk = 'light' | 'dark';
export type StickerOptions = {
  style: StickerStyle;
  names: StickerNames;
  /** Light or dark lettering, for the styles that have a choice. */
  ink: StickerInk;
  scale?: number;
};
export const STICKERS: {
  id: StickerStyle;
  label: string;
  /** Whether its lettering can be light or dark, and which it is to begin with. */
  ink?: StickerInk;
}[] = [
  { id: 'capsule', label: '캡슐 하나' },
  { id: 'day', label: '하루 줄기', ink: 'light' },
  { id: 'tag', label: '꼬리표', ink: 'dark' },
];

const FONT = '"Pretendard Variable", "Pretendard", system-ui, sans-serif',
  LABEL = '집중',
  WHITE = '#ffffff',
  BLACK = '#141414';
type Ink = CanvasRenderingContext2D;
type Box = { x: number; y: number; W: number; H: number; round: number };

/* ---- Lettering ---- */
type Face = { size: number; weight: number; /** Between letters, in ems. */ tight?: number };
function face(ink: Ink, { size, weight, tight = 0 }: Face) {
  ink.font = `${weight} ${size}px ${FONT}`;
  // Safari before 18.4 sets it as wide as the font has it; it is measured the same way.
  if ('letterSpacing' in ink) ink.letterSpacing = `${(tight * size).toFixed(2)}px`;
}
const wide = (ink: Ink, text: string, as: Face) => {
  face(ink, as);
  return ink.measureText(text).width;
};
/** The same lettering, no wider than there is room for. */
function fit(ink: Ink, texts: string[], as: Face, room: number): Face {
  const most = Math.max(...texts.map((text) => wide(ink, text, as)));
  return most > room ? { ...as, size: Math.floor((as.size * room) / most) } : as;
}
/** What there is room for of a name, cut off with an ellipsis. */
function short(ink: Ink, text: string, as: Face, room: number) {
  if (wide(ink, text, as) <= room) return text;
  const letters = [...text];
  while (letters.length && wide(ink, `${letters.join('').trimEnd()}…`, as) > room) letters.pop();
  return `${letters.join('').trimEnd()}…`;
}
function say(
  ink: Ink,
  text: string,
  x: number,
  y: number,
  as: Face,
  colour: string,
  align: CanvasTextAlign = 'left',
) {
  face(ink, as);
  ink.textAlign = align;
  ink.textBaseline = 'alphabetic';
  ink.fillStyle = colour;
  // The room after the last letter would push a centred line aside.
  ink.fillText(text, x - (align === 'center' ? ((as.tight || 0) * as.size) / 2 : 0), y);
}
const alpha = (colour: string, by: number) =>
  `${colour}${Math.round(by * 255)
    .toString(16)
    .padStart(2, '0')}`;
/** A soft shadow, or light, under all that is drawn in it. It does not grow with the picture by itself. */
function under(
  ink: Ink,
  { colour, blur, down = 0 }: { colour: string; blur: number; down?: number },
  draw: () => void,
) {
  const scale = ink.getTransform().a;
  ink.save();
  ink.shadowColor = colour;
  ink.shadowBlur = blur * scale;
  ink.shadowOffsetY = down * scale;
  draw();
  ink.restore();
}

/** The shadow of a box around it and not under it, so that its glass lets the photo through. */
function around(ink: Ink, { x, y, W, H, round }: Box, shadow: Parameters<typeof under>[1]) {
  ink.save();
  ink.beginPath();
  ink.rect(0, 0, x * 2 + W, y * 2 + H);
  ink.roundRect(x, y, W, H, round);
  ink.clip('evenodd');
  under(ink, shadow, () => {
    ink.beginPath();
    // A little smaller than the box: its own edge must not show beside the box's.
    ink.roundRect(x + 1, y + 1, W - 2, H - 2, round - 1);
    ink.fillStyle = BLACK;
    ink.fill();
  });
  ink.restore();
}

/* ---- Water ---- */
/** A surface that was stirred a moment ago: never flat, and no two the same. */
function surface(W: number, H: number, at: number, turn: number) {
  const tank = new Tank(W, H),
    high = Math.min(W * 0.03, 9);
  tank.dent(W * (turn % 2 ? 0.24 : 0.72), 0.3, W * 0.12, high * 1.6, at);
  for (let i = 0; i < 40 + turn * 23; i++) tank.step(1 / 120, at);
  tank.surface(Math.max(0.5, Math.min(high, at * 0.5, (H - at) * 0.5 + 0.5)));
  return tank.heights;
}
/** Glass with water in it, one colour standing on another, `share` of it full. */
function vessel(
  ink: Ink,
  { x, y, W, H, round }: Box,
  parts: StickerPart[],
  share: number,
  {
    glass,
    rim,
    turn = 0,
    least = 0,
  }: { glass: string; rim: string; turn?: number; least?: number },
) {
  // Seen from the side only the topmost water shows the face of its surface: one standing under
  // another meets it in a line. Each with a face of its own reads as stripes, not as water.
  let top = true;
  const scale = ink.getTransform().a,
    w = Math.round(W * scale),
    h = Math.round(H * scale),
    total = parts.reduce((sum, part) => sum + part.seconds, 0);
  ink.save();
  ink.beginPath();
  ink.roundRect(x, y, W, H, round);
  ink.fillStyle = glass;
  ink.fill();
  ink.clip();
  // Even a few minutes are a band that can be seen, as far as there is room for them all.
  const full = share * H,
    thin = Math.min(least, full / Math.max(1, parts.length)),
    spare = full - thin * parts.length;
  let at = 0;
  const layers = [...parts]
    .sort((a, b) => b.seconds - a.seconds)
    .map((part, index) => {
      at += thin + (part.seconds / total) * spare;
      return { part, at: Math.min(at, H), turn: turn + index };
    });
  // From the top one down: each hides what the one above it has below its own floor.
  for (const layer of layers.reverse()) {
    const canvas = document.createElement('canvas');
    // Full or empty, it goes past the end, so that no edge of it shows there.
    const level = layer.at > H - 0.5 ? H + 2 : layer.at;
    paint(canvas, {
      W,
      H,
      w,
      h,
      round: Math.min(round, W / 2, H / 2),
      at: level,
      tilt: top ? 2 + Math.min(H * 0.014, W * 0.05) : 0,
      flip: false,
      glass: true,
      time: layer.turn * 7,
      heights: surface(W, H, layer.at, layer.turn),
      tones: tonesOf(read(layer.part.color)),
    });
    ink.drawImage(canvas, x, y, W, H);
    top = false;
  }
  ink.restore();
  ink.beginPath();
  ink.roundRect(x + 0.75, y + 0.75, W - 1.5, H - 1.5, Math.max(0, round - 0.75));
  ink.lineWidth = 1.5;
  ink.strokeStyle = rim;
  ink.stroke();
}
function dot(ink: Ink, x: number, y: number, size: number, colour: string, ring = '') {
  ink.beginPath();
  ink.arc(x, y, size / 2, 0, Math.PI * 2);
  ink.fillStyle = colour;
  ink.fill();
  if (!ring) return;
  // It may stand over water of its own colour.
  ink.lineWidth = size * 0.17;
  ink.strokeStyle = ring;
  ink.stroke();
}
/** "5시간 20분", or its two halves for one over the other. */
const halves = (seconds: number) => span(seconds).split(' ');

type Drawn = {
  size: [W: number, H: number];
  draw: (ink: Ink) => void;
};

/* ---- A: one capsule, the day's water in it. It is its own backing. ---- */
const CAPSULE = {
  W: 360,
  H: 720,
  /** Room around it, for its shadow. */
  pad: 28,
  glass: alpha(BLACK, 0.92),
  rim: alpha(WHITE, 0.2),
  shadow: { colour: 'rgba(0, 0, 0, 0.22)', blur: 22, down: 6 },
  /** The least a colour gets of the height, where there are several. */
  least: 16,
  /**
   * The water never stands higher than this share of the glass, nor into the lettering: there it
   * is when the day has come to what it is measured against, and a mark on the glass says so.
   */
  line: 0.5,
  /** From the lettering down to that mark. */
  lineRoom: 26,
  notch: { long: 18, width: 3, alpha: 0.5 },
  notchSays: { size: 21, weight: 650, tight: -0.01 },
  notchAlpha: 0.6,
  /** Around what the mark says once the day's goal is reached: the app's own highlighter. */
  reached: { x: 9, y: 6, round: 9 },
  /** From the walls to the lettering. */
  side: 34,
  namedSide: 38,
  date: { size: 25, weight: 600, tight: -0.015 },
  dateY: 100,
  dateAlpha: 0.72,
  time: { size: 98, weight: 780, tight: -0.045 },
  timeY: 196,
  /** With names there is one line for it, so that they stand above the water of most days. */
  timeNamedY: 166,
  /** From the hours to the minutes under them, in the lettering's own size. */
  timeLine: 0.98,
  label: { size: 26, weight: 650, tight: -0.01 },
  labelDown: 44,
  labelAlpha: 0.86,
  row: { size: 24, weight: 650, tight: -0.02 },
  rowsDown: 50,
  rowLine: 37,
  rowDot: 15,
  mark: { size: 25, weight: 800, tight: -0.035 },
  markUp: 50,
  markAlpha: 0.95,
  /** Under the lettering, so that it holds over light water too. */
  text: { colour: 'rgba(0, 0, 0, 0.42)', blur: 14, down: 1 },
};
function capsule(record: DayRecord): Drawn {
  const A = CAPSULE,
    x = A.pad,
    y = A.pad,
    middle = x + A.W / 2,
    against = measure(record),
    reached = !!record.goalSeconds && record.seconds >= record.goalSeconds;
  return {
    size: [A.W + A.pad * 2, A.H + A.pad * 2],
    draw(ink) {
      const named = !!record.rows,
        lines = named ? [span(record.seconds)] : halves(record.seconds),
        time = fit(ink, lines, A.time, A.W - (named ? A.namedSide : A.side) * 2),
        timeY = named ? A.timeNamedY : A.timeY,
        lastLine = timeY + (lines.length - 1) * time.size * A.timeLine,
        labelY = lastLine + A.labelDown,
        rows = (record.rows || []).slice(0, 3),
        more = (record.rows?.length || 0) - rows.length,
        bottom =
          labelY + (rows.length ? A.rowsDown + (rows.length - (more ? 0 : 1)) * A.rowLine : 0),
        // Lower where names take the room.
        line = Math.min(A.line, 1 - (bottom + A.lineRoom) / A.H),
        share = Math.min(1, record.seconds / against) * line;

      around(ink, { x, y, W: A.W, H: A.H, round: A.W / 2 }, A.shadow);
      vessel(ink, { x, y, W: A.W, H: A.H, round: A.W / 2 }, record.layers, share, {
        glass: A.glass,
        rim: A.rim,
        least: A.least,
      });

      // The glass is marked where the water stands when the day is done, as a measure is.
      const at = y + A.H * (1 - line),
        wall = x + A.W,
        says = span(against),
        saysEnd = wall - A.notch.long - 12,
        saysWide = wide(ink, says, A.notchSays);
      if (reached) {
        const { x: side, y: over, round } = A.reached,
          point = getComputedStyle(document.documentElement);
        ink.beginPath();
        ink.roundRect(
          saysEnd - saysWide - side,
          at - A.notchSays.size / 2 - over,
          saysWide + side * 2,
          A.notchSays.size + over * 2,
          round,
        );
        ink.fillStyle = point.getPropertyValue('--point').trim() || '#cbfe42';
        ink.fill();
        say(
          ink,
          says,
          saysEnd,
          at + A.notchSays.size * 0.36,
          A.notchSays,
          point.getPropertyValue('--point-ink').trim() || BLACK,
          'right',
        );
      } else if (!named)
        // Beside a column of names and their times it would read as one more of them.
        say(
          ink,
          says,
          saysEnd,
          at + A.notchSays.size * 0.36,
          A.notchSays,
          alpha(WHITE, A.notchAlpha),
          'right',
        );
      ink.beginPath();
      ink.moveTo(wall - 2, at);
      ink.lineTo(wall - 2 - A.notch.long, at);
      ink.lineWidth = A.notch.width;
      ink.lineCap = 'round';
      ink.strokeStyle = alpha(WHITE, reached ? 0.9 : A.notch.alpha);
      ink.stroke();

      under(ink, A.text, () => {
        say(ink, record.date, middle, y + A.dateY, A.date, alpha(WHITE, A.dateAlpha), 'center');
        lines.forEach((line, i) =>
          say(ink, line, middle, y + timeY + i * time.size * A.timeLine, time, WHITE, 'center'),
        );
        say(ink, LABEL, middle, y + labelY, A.label, alpha(WHITE, A.labelAlpha), 'center');
        const left = x + A.namedSide - 4,
          right = x + A.W - A.namedSide + 4;
        rows.forEach((row, i) => {
          const at = y + labelY + A.rowsDown + i * A.rowLine,
            took = hm(row.seconds),
            room = right - left - A.rowDot - 12 - wide(ink, took, A.row) - 14;
          dot(ink, left + A.rowDot / 2, at - A.row.size * 0.36, A.rowDot, row.color, WHITE);
          say(ink, short(ink, row.name, A.row, room), left + A.rowDot + 12, at, A.row, WHITE);
          say(ink, took, right, at, A.row, alpha(WHITE, 0.8), 'right');
        });
        if (more > 0)
          say(
            ink,
            `+${more}개 더`,
            left + A.rowDot + 12,
            y + labelY + A.rowsDown + rows.length * A.rowLine,
            A.row,
            alpha(WHITE, 0.66),
          );
        say(
          ink,
          __APP_NAME__,
          middle,
          y + A.H - A.markUp,
          A.mark,
          alpha(WHITE, A.markAlpha),
          'center',
        );
      });
    },
  };
}

/* ---- B: the shape of the day, with nothing behind it. ---- */
const DAY = {
  pad: 36,
  /** A capsule's width, and its height by its length: so much, and so much a minute. */
  cap: 84,
  base: 92,
  minute: 1.15,
  low: 106,
  high: 208,
  /** The line between two of them, by how long it was. */
  gap: 34,
  gapMinute: 0.24,
  gapMost: 78,
  /** The whole line is never longer than this: a crowded day is drawn smaller. */
  tall: 700,
  /** How full they stand, so that the water's surface shows. */
  full: 0.88,
  glass: { light: alpha(BLACK, 0.5), dark: alpha(WHITE, 0.62) },
  rim: { light: alpha(WHITE, 0.34), dark: alpha(BLACK, 0.16) },
  dash: { width: 6, long: 9, room: 13, alpha: 0.9 },
  clock: { size: 25, weight: 650, tight: -0.01 },
  clockRoom: 20,
  /** From the capsules to what is written beside them. */
  beside: 40,
  label: { size: 32, weight: 650, tight: -0.01 },
  time: { size: 116, weight: 780, tight: -0.045 },
  timeLine: 0.98,
  date: { size: 28, weight: 600, tight: -0.015 },
  mark: { size: 29, weight: 800, tight: -0.035 },
  name: { size: 28, weight: 650, tight: -0.02 },
  nameRoom: 380,
  /** The opposite tone, wide and faint: once around the lettering and once far around it. */
  halo: {
    light: [
      { colour: 'rgba(0, 0, 0, 0.42)', blur: 30 },
      { colour: 'rgba(0, 0, 0, 0.4)', blur: 7 },
    ],
    dark: [
      { colour: 'rgba(255, 255, 255, 0.6)', blur: 30 },
      { colour: 'rgba(255, 255, 255, 0.55)', blur: 8 },
    ],
  },
};
function day(record: DayRecord, { ink: tone }: StickerOptions): Drawn {
  const B = DAY,
    colour = tone === 'light' ? WHITE : BLACK,
    { blocks } = record,
    named = !!record.rows,
    minutes = (ms: number) => Math.max(0, ms) / 60000;
  const caps = blocks.map((one) =>
      Math.min(B.high, Math.max(B.low, B.base + (one.seconds / 60) * B.minute)),
    ),
    gaps = blocks
      .slice(1)
      .map((one, i) =>
        Math.min(B.gapMost, B.gap + minutes(one.start - blocks[i].end) * B.gapMinute),
      ),
    long = [...caps, ...gaps].reduce((sum, one) => sum + one, 0),
    small = Math.min(1, B.tall / long),
    slim = Math.max(0.56, small),
    cap = B.cap * slim,
    dash = { width: B.dash.width * slim, long: B.dash.long * slim, room: B.dash.room * slim },
    lines = halves(record.seconds),
    facts = named
      ? // With names beside the line, the day's sum stands over it.
        B.label.size + 14 + B.time.size * 0.86 + 16 + B.date.size + 34
      : 0,
    edge = B.clock.size + B.clockRoom,
    stem = long * small,
    H = B.pad * 2 + facts + edge * 2 + stem + (named ? B.mark.size + 26 : 0),
    // Its times are wider than its capsules on a crowded day.
    centre = B.pad + Math.max(cap, 70) / 2,
    beside = centre + cap / 2 + B.beside,
    right = named ? B.nameRoom : 300;
  const written = (ink: Ink, draw: () => void) => {
    for (const halo of B.halo[tone]) under(ink, halo, draw);
    draw();
  };
  return {
    size: [beside + right + B.pad, H],
    draw(ink) {
      const top = B.pad + facts + edge;
      let y = top;
      const placed = blocks.map((one, i) => {
        const at = { one, y, h: caps[i] * small };
        y += at.h + (gaps[i] || 0) * small;
        return at;
      });
      written(ink, () => {
        ink.strokeStyle = alpha(colour, B.dash.alpha);
        ink.lineWidth = dash.width;
        ink.lineCap = 'round';
        placed.slice(1).forEach((next, i) => {
          const from = placed[i].y + placed[i].h + dash.width * 1.6,
            room = next.y - from - dash.width * 1.6;
          if (room < dash.long) return;
          // A whole number of dashes, so that it ends as it began.
          const many = Math.max(1, Math.floor((room + dash.room) / (dash.long + dash.room))),
            pitch = many > 1 ? (room - dash.long) / (many - 1) : 0,
            first = many > 1 ? from : from + (room - dash.long) / 2;
          for (let n = 0; n < many; n++) {
            ink.beginPath();
            ink.moveTo(centre, first + n * pitch);
            ink.lineTo(centre, first + n * pitch + dash.long);
            ink.stroke();
          }
        });
        say(ink, record.first, centre, top - B.clockRoom, B.clock, colour, 'center');
        say(
          ink,
          record.last,
          centre,
          top + stem + B.clockRoom + B.clock.size * 0.72,
          B.clock,
          colour,
          'center',
        );
      });
      // A wide soft shadow of their own: they are the one thing that has to be seen from afar.
      under(ink, { colour: 'rgba(0, 0, 0, 0.3)', blur: 20, down: 3 }, () => {
        for (const { y: at, h } of placed) {
          ink.beginPath();
          ink.roundRect(centre - cap / 2 + 1, at + 1, cap - 2, h - 2, Math.min(cap, h) / 2);
          ink.fillStyle = B.glass[tone];
          ink.fill();
        }
      });
      placed.forEach(({ one, y: at, h }, i) =>
        vessel(
          ink,
          { x: centre - cap / 2, y: at, W: cap, H: h, round: Math.min(cap, h) / 2 },
          one.parts,
          B.full,
          { glass: B.glass[tone], rim: B.rim[tone], turn: i, least: 8 },
        ),
      );
      if (named) {
        const time = span(record.seconds),
          big = fit(ink, [time], B.time, right + beside - B.pad);
        written(ink, () => {
          let at = B.pad + B.label.size * 0.86;
          say(ink, LABEL, B.pad, at, B.label, colour);
          at += 14 + big.size * 0.86;
          say(ink, time, B.pad - 4, at, big, colour);
          at += 16 + B.date.size;
          say(ink, record.date, B.pad, at, B.date, colour);
          for (const { one, y: from, h } of placed)
            say(
              ink,
              short(ink, nameOf(one), B.name, right),
              beside - 12,
              from + h / 2 + B.name.size * 0.35,
              B.name,
              colour,
            );
          say(ink, __APP_NAME__, B.pad, H - B.pad, B.mark, colour);
        });
        return;
      }
      const big = fit(ink, lines, B.time, right),
        block =
          B.label.size + 12 + big.size * (0.8 + (lines.length - 1) * B.timeLine) + 26 + B.date.size;
      written(ink, () => {
        // In the middle of the line, and never over its lower end, where the name of the app is.
        let at = Math.max(B.pad, H / 2 - block / 2) + B.label.size * 0.86;
        say(ink, LABEL, beside, at, B.label, colour);
        at += 12 + big.size * 0.86;
        lines.forEach((line, i) => {
          say(ink, line, beside - 5, at, big, colour);
          if (i < lines.length - 1) at += big.size * B.timeLine;
        });
        at += 26 + B.date.size * 0.8;
        say(ink, record.date, beside, at, B.date, colour);
        say(ink, __APP_NAME__, beside, Math.max(at + 54, H - B.pad - 2), B.mark, colour);
      });
    },
  };
}
const nameOf = (one: StickerBlock) => one.title || one.project || '';

/* ---- C: a tag with its own backing. ---- */
const TAG = {
  W: 860,
  H: 280,
  pad: 34,
  round: 44,
  card: { dark: alpha(WHITE, 0.97), light: alpha(BLACK, 0.94) },
  shadow: { colour: 'rgba(0, 0, 0, 0.2)', blur: 26, down: 6 },
  cap: { x: 40, y: 34, W: 112 },
  glass: { dark: '#1c1c1c', light: '#2b2b2b' },
  rim: { dark: alpha(BLACK, 0.5), light: alpha(WHITE, 0.2) },
  /** From the card's left to the lettering, and from the lettering to its right. */
  left: 196,
  right: 44,
  label: { size: 31, weight: 650, tight: -0.015 },
  labelY: 74,
  time: { size: 116, weight: 780, tight: -0.045 },
  timeY: 178,
  date: { size: 30, weight: 600, tight: -0.02 },
  dateY: 235,
  mark: { size: 28, weight: 800, tight: -0.035 },
  row: { size: 27, weight: 620, tight: -0.02 },
  rowDot: 14,
  rowRoom: 26,
  quiet: { dark: '#6a6a68', light: '#b4b4b2' },
};
function tag(record: DayRecord, { ink: tone }: StickerOptions): Drawn {
  const C = TAG,
    x = C.pad,
    y = C.pad,
    left = x + C.left,
    right = x + C.W - C.right,
    strong = tone === 'dark' ? BLACK : WHITE,
    quiet = C.quiet[tone],
    rows = (record.rows || []).slice(0, 3);
  return {
    size: [C.W + C.pad * 2, C.H + C.pad * 2],
    draw(ink) {
      around(ink, { x, y, W: C.W, H: C.H, round: C.round }, C.shadow);
      ink.beginPath();
      ink.roundRect(x, y, C.W, C.H, C.round);
      ink.fillStyle = C.card[tone];
      ink.fill();
      const H = C.H - C.cap.y * 2;
      vessel(
        ink,
        { x: x + C.cap.x, y: y + C.cap.y, W: C.cap.W, H, round: C.cap.W / 2 },
        record.layers,
        fullness(record),
        { glass: C.glass[tone], rim: C.rim[tone], least: 8 },
      );
      const time = span(record.seconds),
        big = fit(ink, [time], C.time, right - left);
      say(ink, __APP_NAME__, right, y + C.labelY, C.mark, strong, 'right');
      say(ink, time, left - 4, y + C.timeY, big, strong);
      if (!rows.length) {
        say(ink, LABEL, left, y + C.labelY, C.label, quiet);
        say(ink, record.date, left, y + C.dateY, C.date, quiet);
        return;
      }
      // With names the date goes up beside the label: the card stays as high as it was.
      say(ink, `${LABEL} · ${record.date}`, left, y + C.labelY, C.label, quiet);
      const more = (record.rows?.length || 0) - rows.length,
        rest = more > 0 ? `+${more}개 더` : '',
        restRoom = rest ? wide(ink, rest, C.row) + C.rowRoom : 0,
        dotRoom = C.rowDot + 9,
        room = right - left - restRoom - (rows.length - 1) * C.rowRoom - rows.length * dotRoom;
      // Names that are short leave their room to the long ones.
      const widths = rows.map((row) => wide(ink, row.name, C.row));
      let spare = room,
        open = widths.length;
      const gets = new Map<number, number>();
      for (const [i, width] of [...widths.entries()].sort((a, b) => a[1] - b[1])) {
        const got = Math.min(width, spare / open--);
        gets.set(i, got);
        spare -= got;
      }
      let at = left;
      rows.forEach((row, i) => {
        dot(ink, at + C.rowDot / 2, y + C.dateY - C.row.size * 0.35, C.rowDot, row.color);
        at += dotRoom;
        const name = short(ink, row.name, C.row, gets.get(i)! + 0.5);
        say(ink, name, at, y + C.dateY, C.row, strong);
        at += wide(ink, name, C.row) + C.rowRoom;
      });
      if (rest) say(ink, rest, at, y + C.dateY, C.row, quiet);
    },
  };
}

const DRAW = { capsule, day, tag };
/** The sticker on a canvas of its own, transparent wherever nothing was drawn. */
export async function drawSticker(record: DayRecord, options: StickerOptions) {
  const { scale = 1, style } = options;
  // A canvas draws with whatever is loaded: the weights it needs are asked for first.
  await Promise.all(
    [550, 600, 650, 780, 800].map((weight) =>
      document.fonts.load(`${weight} 40px "Pretendard Variable"`, `${LABEL}0`),
    ),
  );
  const { size, draw } = DRAW[style](record, options),
    canvas = document.createElement('canvas');
  canvas.width = Math.round(size[0] * scale);
  canvas.height = Math.round(size[1] * scale);
  const ink = canvas.getContext('2d')!;
  ink.scale(scale, scale);
  draw(ink);
  return canvas;
}
