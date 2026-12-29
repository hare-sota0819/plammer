import './icons.css';

// The app's own icons: one solid shape in ink and one part of it in the app's colour, the way a
// highlighter marks a page. Drawn on a grid of 18, the size they are used at, so that every straight
// edge falls on a whole pixel at 100% as well; gaps and lines are one or two units, corners 1.5 to 3.
/** A box: x, y, width, height, corner. */
const box = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1-${r} ${r}h-${w - 2 * r}a${r} ${r} 0 0 1-${r}-${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r}-${r}z`;
const disc = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0-${2 * r} 0z`;

/** The body (what lies inside it twice is cut out) and the marked part. */
const drawings = {
  // The day's page: today's capsule on the day's line, and what is written beside it.
  today: [
    `${box(1, 1, 16, 16, 3)}M5 1h2v2H5zM5 15h2v2H5z${box(10, 5, 4, 2, 1)}${box(10, 9, 3, 2, 1)}`,
    box(4, 4, 4, 10, 2),
  ],
  calendar: [
    `M4 1a1 1 0 0 1 2 0v1h6V1a1 1 0 0 1 2 0v1a3 3 0 0 1 3 3v1H1V5a3 3 0 0 1 3-3zM1 7h16v7a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3z${[
      [4, 9],
      [8, 9],
      [4, 13],
      [8, 13],
    ]
      .map(([x, y]) => box(x, y, 2, 2, 0.5))
      .join('')}`,
    box(11, 9, 4, 6, 1.25),
  ],
  // The round tick of a task.
  tasks: [
    disc(9, 9, 8),
    'M4.7 9.9a1.1 1.1 0 0 1 1.56-1.56l1.65 1.65 3.85-4.2a1.1 1.1 0 0 1 1.62 1.49l-4.62 5.05a1.1 1.1 0 0 1-1.59.03z',
  ],
  stats: [
    box(1, 10, 4, 7, 1.5) + box(7, 6, 4, 11, 1.5) + box(13, 1, 4, 16, 1.5),
    box(14, 8, 2, 8, 0.75),
  ],
  archive: [
    'M2.5 2h13A1.5 1.5 0 0 1 17 3.5V6H1V3.5A1.5 1.5 0 0 1 2.5 2zM2 7h14v7a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 2 14z',
    box(6, 9, 6, 2, 1),
  ],
  guide: [
    'M5 1h9a1.5 1.5 0 0 1 1.5 1.5V12H5a3.4 3.4 0 0 0-2.5 1V3.5A2.5 2.5 0 0 1 5 1zM5 13h10.5v2.5A1.5 1.5 0 0 1 14 17H5a2 2 0 0 1 0-4z',
    'M9 1h3v6l-1.5-1.2L9 7z',
  ],
  settings: [
    box(1, 4, 7, 2, 1) + disc(12, 5, 3.5) + box(10, 12, 7, 2, 1) + disc(6, 13, 3.5),
    disc(12, 5, 1.5) + disc(6, 13, 1.5),
  ],
  // The tasks beside a screen: lines of a list, the first of them the one at hand.
  side: [
    `${box(1, 1, 16, 16, 3)}${box(4, 4, 10, 3, 1)}${box(4, 9, 7, 2, 1)}${box(4, 12, 5, 2, 1)}`,
    box(4, 4, 10, 3, 1),
  ],
  // Everything there is no tab for.
  more: [disc(9, 9, 8), disc(5, 9, 1.5) + disc(9, 9, 1.5) + disc(13, 9, 1.5)],
} satisfies Record<string, [body: string, spot: string]>;
export type IconName = keyof typeof drawings;

/** Beside words that say the same, so it is never read out. */
export function Icon({
  name,
  size = 18,
  lit = true,
}: {
  name: IconName;
  size?: number;
  lit?: boolean;
}) {
  const [body, spot] = drawings[name];
  return (
    <svg className="icon" viewBox="0 0 18 18" width={size} height={size} aria-hidden="true">
      {/* Unlit, the marked part is cut out of the body instead. */}
      <path className="icon-body" fillRule="evenodd" stroke="none" d={lit ? body : body + spot} />
      {lit && <path className="icon-spot" stroke="none" d={spot} />}
    </svg>
  );
}
