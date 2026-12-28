// The shape of a liquid's surface, as numbers only: water.ts moves it and draws it.

const clamp = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value));

export type Motion = {
  /** Seconds, on any clock of its own. */
  time: number;
  /** 0 to 1: how much of its running wave it shows. At rest it keeps a slow curve and stands still. */
  run: number;
  /** What a knock adds, in pixels: the first two ways a liquid sloshes in a cup, and the first one's speed. */
  k1: number;
  k2: number;
  v1: number;
};
export type Surface = (u: number) => number;

/**
 * The edge of a liquid that has filled `at` of `H` pixels in a vessel `W` across. `front` is its
 * edge and `back` a paler wave just ahead of it.
 */
export function surfaces(W: number, H: number, at: number, m: Motion) {
  // No play in the rounded ends, and none once it is full: done is calm.
  const room = clamp(Math.min(at, H - at) / clamp(W * 0.3, 6, 24), 0, 1),
    ease = room * room * (3 - 2 * room),
    // A small vessel needs a higher wave to show one at all: about a seventh of its width at 44 px.
    size = clamp(2.2 + W * 0.095, 3.6, 15) / 2,
    alive = 0.62 + 0.38 * m.run;
  const wave = (lag: number, length: number) => {
    const go = 2 * Math.PI * (0.3 * m.time + lag),
      sway = 0.82 + 0.18 * Math.sin(2 * Math.PI * 0.11 * m.time + lag * 5);
    return (u: number) =>
      sway * Math.sin((2 * Math.PI * u) / length + go) +
      0.34 *
        Math.sin((2 * Math.PI * u) / (length * 0.86) - 2 * Math.PI * (0.19 * m.time + lag) + 1);
  };
  const edge = (lag: number, grow: number, ahead: number): Surface => {
    const shape = wave(lag, 1.15),
      limit = Math.min(at, H - at) * 0.9,
      m1 = (m.k1 * grow - (lag ? m.v1 * 0.035 : 0)) * ease,
      m2 = m.k2 * grow * ease;
    return (u) =>
      at +
      ahead * ease +
      clamp(
        alive * size * ease * shape(u) +
          m1 * Math.cos(Math.PI * u) +
          m2 * Math.cos(2 * Math.PI * u),
        -limit,
        limit,
      );
  };
  return {
    front: edge(0, 1, 0),
    back: edge(0.17, 1.15, clamp(W * 0.06, 1.2, 5)),
  };
}

/**
 * More waves inside the liquid, behind its surface: up to `mid` it is its own colour, and beyond it
 * paler where there is a surface to catch the light, or deeper where it has gone all the way
 * (water.css). A large vessel has a second one further in, `deep`. Null where there is no room.
 */
export function depths(
  W: number,
  at: number,
  m: Motion,
  /** It holds words or nothing: in one with a picture a second wave would run through that. */
  large: boolean,
): { mid: Surface | null; deep: Surface | null } {
  const under = (back: number, high: number, lag: number, drag: number): Surface => {
    const go = 2 * Math.PI * (0.16 * drag * m.time + lag),
      // A calm one keeps its curve, and no curve reaches the surface or the end.
      swing = Math.min(high, back * 0.3),
      tip = (m.k1 * 0.7 - m.v1 * 0.05 * drag) * Math.min(1, back / 20);
    return (u) =>
      at -
      back +
      swing * Math.sin(2 * Math.PI * u * 0.8 + go) +
      0.3 * swing * Math.sin(2 * Math.PI * u * 1.5 - go * 0.7 + lag * 4) +
      tip * Math.cos(Math.PI * u);
  };
  const near = clamp(W * 0.25, 5, 42),
    far = clamp(W * 0.6, 12, 104);
  return {
    mid: at > near * 0.8 ? under(Math.min(near, at * 0.42), W * 0.075, 0.3, 1) : null,
    deep: large && at > far * 1.6 ? under(far, W * 0.095, 0.05, 0.7) : null,
  };
}
