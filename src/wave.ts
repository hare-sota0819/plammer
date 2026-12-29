// How water moves in a small tank, as numbers only: water.ts disturbs it and water-paint.ts draws it.

/** Points across the surface, and rows from the front glass to the back. */
export const COLS = 80,
  ROWS = 6;

type Mode = { n: number; m: number; k: number; kx: number; kz: number; a: number; v: number };

/**
 * The surface of the water in a tank `W` across and `H` high, in pixels. It is the sum of the
 * tank's own standing waves, each ringing and dying out at the rate a wave of its length has, so a
 * dent spreads, meets the walls, comes back and settles without any of that being drawn by hand.
 */
export class Tank {
  /** Heights above the level, ROWS rows of COLS. */
  readonly heights = new Float32Array(COLS * ROWS);
  private modes: Mode[] = [];
  private across: Float32Array[];
  private back: Float32Array[];
  /** From the front glass to the back, in pixels. */
  private deep: number;
  private gives = new Map<string, number>();

  readonly W: number;
  readonly H: number;

  constructor(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.deep = Math.max(6, Math.min(W * 0.35, H * 0.9));
    const many = Math.min(24, Math.max(7, Math.round(W / 9))),
      rows = 3;
    for (let n = 0; n <= many; n++)
      for (let m = 0; m <= rows; m++) {
        if (!n && !m) continue;
        const kx = (n * Math.PI) / W,
          kz = (m * Math.PI) / this.deep;
        this.modes.push({ n, m, kx, kz, k: Math.hypot(kx, kz), a: 0, v: 0 });
      }
    const cosines = (points: number, waves: number) =>
      Array.from({ length: points }, (_, i) =>
        Float32Array.from({ length: waves + 1 }, (_, n) =>
          Math.cos((n * Math.PI * i) / (points - 1)),
        ),
      );
    this.across = cosines(COLS, many);
    this.back = cosines(ROWS, rows);
  }
  /** Pushes a spot `size` wide at `x` pixels and `z` (0 front, 1 back) down by `deep` pixels, or up. */
  dent(x: number, z: number, size: number, deep: number, depth: number) {
    const key = `${size.toFixed(1)}:${Math.round(depth / 4)}`;
    let give = this.gives.get(key);
    // How far one unit of push gets, found once by trying it in the middle of still water.
    if (!give) {
      const kept = this.modes.map(({ a, v }) => [a, v]);
      this.still();
      this.push(this.W / 2, z, size, 1);
      give = 1e-6;
      for (let i = 0; i < 48; i++) {
        this.step(1 / 240, depth);
        let at = 0;
        for (const { n, a } of this.modes) at += a * Math.cos((n * Math.PI) / 2);
        give = Math.max(give, at);
      }
      this.gives.set(key, give);
      this.modes.forEach((wave, i) => ([wave.a, wave.v] = kept[i]));
    }
    this.push(x, z, size, -deep / give);
  }
  private push(x: number, z: number, size: number, speed: number) {
    for (const wave of this.modes)
      wave.v +=
        speed *
        (wave.n ? 2 : 1) *
        (wave.m ? 2 : 1) *
        // Water pushed aside stands up around the dent.
        (0.3 + (wave.k * size) ** 2) *
        Math.exp(-0.5 * (wave.k * size) ** 2) *
        Math.cos(wave.kx * x) *
        Math.cos(wave.kz * z * this.deep);
  }
  /**
   * The tank itself is moved: its speed to the right changes by so many pixels a second. The
   * water lags behind, so it stands up at the left.
   */
  shove(speed: number, depth: number) {
    for (const wave of this.modes)
      if (!wave.m && wave.n % 2)
        wave.v += (speed * 2 * Math.tanh(wave.k * Math.max(4, depth))) / (wave.n * Math.PI);
  }
  step(dt: number, depth: number) {
    const under = Math.max(3, depth);
    for (const wave of this.modes) {
      const { k, a, v } = wave;
      // Gravity carries the long waves and the water's skin the short ones, which also tire first.
      const rate = (2600 * k + 26000 * k ** 3) * Math.tanh(k * under),
        loss = 1.15 + 130 * k * k,
        fade = Math.exp(-loss * dt),
        ring = rate - loss * loss;
      if (ring <= 0) {
        wave.a = a * fade;
        wave.v = v * fade;
        continue;
      }
      const w = Math.sqrt(ring),
        cos = Math.cos(w * dt),
        sin = Math.sin(w * dt);
      wave.a = fade * (a * cos + ((v + loss * a) / w) * sin);
      wave.v = fade * (v * cos - ((rate * a + loss * v) / w) * sin);
    }
  }
  still() {
    for (const wave of this.modes) wave.a = wave.v = 0;
  }
  /** Works the heights out, none of them past `most`. */
  surface(most: number) {
    const { heights } = this;
    heights.fill(0);
    for (const { n, m, a } of this.modes) {
      if (Math.abs(a) < 0.001) continue;
      for (let j = 0; j < ROWS; j++) {
        const row = a * this.back[j][m];
        for (let i = 0; i < COLS; i++) heights[j * COLS + i] += row * this.across[i][n];
      }
    }
    let high = 0;
    for (let i = 0; i < heights.length; i++) {
      heights[i] = most * Math.tanh(heights[i] / most);
      high = Math.max(high, Math.abs(heights[i]));
    }
    return high;
  }
  /** How much is still going on, in pixels. */
  stir() {
    let most = 0;
    for (const { a, v } of this.modes) most = Math.max(most, Math.abs(a), Math.abs(v) / 30);
    return most;
  }
}
