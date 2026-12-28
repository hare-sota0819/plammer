import './water.css';

/** One project's share of a time, in its colour. */
export type Layer = { id: string; color: string; seconds: number };

const WIDTH = 120;
/**
 * A surface that repeats twice across, so that it can slide by half its width without a seam. Each
 * layer's wave starts somewhere else, or they would read as one pattern.
 */
function wave(top: number, size: number, turn: number, bottom: number) {
  const points = Array.from({ length: 49 }, (_, i) => {
    const u = i / 24;
    return `${((u * WIDTH) / 1).toFixed(1)} ${(top + size * Math.sin(2 * Math.PI * (u + turn))).toFixed(2)}`;
  });
  return `M${points.join('L')}V${bottom}H0Z`;
}

/**
 * Time as water standing in the box it is put in, from the floor up, one project over another.
 * `share` is how full the box is. Pointing at the box makes the water move.
 */
export default function Layers({
  layers,
  share,
  height,
  size = 2.2,
  lit,
}: {
  layers: Layer[];
  share: number;
  /** The box's own height in pixels; the drawing stretches across but not up. */
  height: number;
  size?: number;
  /** The one layer that is pointed at elsewhere. */
  lit?: string;
}) {
  const total = layers.reduce((sum, layer) => sum + layer.seconds, 0);
  if (!total || share <= 0) return null;
  let top = height;
  const drawn = layers.map((layer, index) => {
    top -= (layer.seconds / total) * share * height;
    return { ...layer, d: wave(top, size, index * 0.37 + 0.1, height + 2) };
  });
  return (
    <svg
      className="layers"
      viewBox={`0 0 ${WIDTH * 2} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {drawn.reverse().map((layer, index) => (
        <path
          key={layer.id}
          className={`pc${lit === undefined ? '' : lit === layer.id ? ' lit' : ' dim'}`}
          style={{ '--pc': layer.color, '--turn': index } as React.CSSProperties}
          d={layer.d}
        />
      ))}
    </svg>
  );
}
