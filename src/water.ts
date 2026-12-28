import { Tank } from './wave';
import { paint, whenLost, type Tones } from './water-paint';
import { read, tonesOf } from './water-tones';

/**
 * Water in a vessel of the page. It lies still until something moves it: a pointer drawn
 * through it, a press, a minute going by, its level changing, the window being dragged. Then it
 * rocks and settles by itself (wave.ts). It draws only while something moves.
 */
export type WaterDir = 'down' | 'up';
export type WaterMake = {
  dir: WaterDir;
  /** The dark block of a timer, with white words over deep water. */
  glass: boolean;
  /** 0 to 1: which water this is, so that no two move as one. */
  turn: number;
  /** What holds the water, and the time written over it. */
  vessel: HTMLElement;
};

const clamp = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const all = new Set<Water>(),
  live = new Set<Water>();
let frame = 0,
  last = 0;

function tick(now: number) {
  // A session runs for an hour at a time. Its slow swell needs few pictures; a wave needs them all.
  if (last && now - last < 44 && ![...live].some((water) => water.quick())) {
    frame = requestAnimationFrame(tick);
    return;
  }
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
  last = now;
  carried();
  for (const water of [...live]) {
    water.step(dt / 2);
    const moving = water.step(dt / 2);
    water.draw();
    if (!moving) live.delete(water);
  }
  frame = live.size ? requestAnimationFrame(tick) : 0;
}

/** Where the window was and how fast it went: dragging it moves the water in it. */
let place = { x: 0, at: 0, speed: 0 },
  watch = 0;
function carried() {
  const now = performance.now(),
    x = window.screenX;
  if (now - place.at < 12) return;
  const speed = place.at ? (x - place.x) / ((now - place.at) / 1000) : 0,
    change = clamp(speed - place.speed, -900, 900);
  place = { x, at: now, speed };
  if (Math.abs(change) > 60) for (const water of all) water.shove(change * 0.2);
}

export class Water {
  /** Where the surface is and where it is going, in pixels from where the water stands. */
  private level = -1;
  private target = 0;
  private speed = 0;
  private share = 0;
  private counting = false;
  private running = false;
  /** Eased from 0 to 1: how much of its slow swell shows. */
  private run = 0;
  private tank: Tank | null = null;
  private time: number;
  private tones: Tones | null = null;
  /** Seconds for which its colour may still be changing. */
  private tinting = 0;
  private words = [0, 0, 0, 0, 0, 0, 0, 0];
  private size = { W: 0, H: 0, w: 0, h: 0, round: 0 };
  private sizes: ResizeObserver;
  private seen: IntersectionObserver;
  private shown = true;
  /** Filled to the brim, and about to run out. */
  private brim = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private make: WaterMake,
  ) {
    this.time = make.turn * 60;
    this.sizes = new ResizeObserver((entries) => this.measure(entries));
    try {
      this.sizes.observe(canvas, { box: 'device-pixel-content-box' });
    } catch {
      this.sizes.observe(canvas);
    }
    this.seen = new IntersectionObserver(([entry]) => {
      this.shown = entry.isIntersecting;
      if (this.shown) this.wake();
      else live.delete(this);
    });
    this.seen.observe(canvas);
    all.add(this);
    watch ||= window.setInterval(() => !document.hidden && !frame && carried(), 160);
  }
  stop() {
    this.sizes.disconnect();
    this.seen.disconnect();
    all.delete(this);
    live.delete(this);
    if (all.size) return;
    clearInterval(watch);
    watch = 0;
  }
  private measure(entries: ResizeObserverEntry[]) {
    const { canvas } = this,
      W = canvas.clientWidth,
      H = canvas.clientHeight,
      box = entries.at(-1)?.devicePixelContentBoxSize?.[0],
      w = box?.inlineSize ?? Math.round(W * devicePixelRatio),
      h = box?.blockSize ?? Math.round(H * devicePixelRatio);
    if (!W || !H) return;
    const round = Math.min(
      parseFloat(getComputedStyle(canvas).borderTopLeftRadius) || 0,
      W / 2,
      H / 2,
    );
    if (!this.tank || this.tank.W !== W || this.tank.H !== H) this.tank = new Tank(W, H);
    this.size = { W, H, w, h, round };
    const target = this.stand();
    if (this.level < 0 || H !== this.size.H) this.level = target;
    this.target = target;
    this.level = clamp(this.level, 0, H);
    this.read();
    this.wake();
  }
  /** Finds the time written over it, and the small print: they may have moved, or grown longer. */
  private read() {
    const { W } = this.size,
      { glass, vessel } = this.make;
    if (!glass || !W) return;
    const box = this.canvas.getBoundingClientRect(),
      zoom = W / box.width;
    this.words = ['strong', 'small'].flatMap((kind) => {
      const at = vessel.querySelector(kind)?.getBoundingClientRect();
      if (!at?.width) return [0, 0, 0, 0];
      // A line is higher than the letters on it.
      const spare = at.height * 0.2;
      return [
        at.left - box.left,
        at.right - box.left,
        box.bottom - at.bottom + spare,
        box.bottom - at.top - spare,
      ].map((side) => side * zoom);
    });
    // Between the two, where one stands under the other, no strip of light is left.
    const [left, right, bottom, , under, over] = this.words;
    if (under < right && over > left) this.words[7] = Math.max(this.words[7], bottom);
  }
  /** Its colour has changed, or is changing. */
  tint() {
    this.tinting = 0.5;
    this.wake();
  }
  /** Where the share it was given puts its surface: while time is counted there always is one. */
  private stand() {
    const { H } = this.size;
    if (!this.make.glass || !this.counting) return this.share * H;
    const low = Math.max(clamp(H * 0.15, 3, 6.5), H * 0.06),
      high = clamp(H * 0.075, 3.2, 20);
    return low + clamp(this.share, 0, 1) * (H - low - high);
  }
  /** Moves the surface to a share of the vessel, 0 to 1. The first time it is simply there. */
  set(share: number, running: boolean, counting = running) {
    const was = this.share,
      ended = this.make.glass && this.counting && !counting && was > 0.985 && share < 0.02,
      started = running && !this.running;
    this.share = clamp(share, 0, 1);
    this.counting = counting;
    this.running = running;
    if (this.size.H) {
      const target = this.stand();
      if (this.level < 0) this.level = target;
      // Coming to its end it is full for once, and then runs out.
      if (ended && !calm()) this.brim = 1.1;
      const change = target - this.target;
      this.target = target;
      if (Math.abs(change) > 2.5)
        this.dent(Math.random() < 0.5 ? 0.2 : 0.8, 1.4, change > 0 ? -1 : 1);
    }
    this.read();
    if (started) this.dent(0.7, 1, 0.9);
    this.wake();
  }
  /** Whether something faster than its slow swell is moving it. */
  quick() {
    return Math.abs(this.speed) > 6 || (this.tank?.stir() ?? 0) > 0.35 || this.tinting > 0;
  }
  /**
   * Pushes the surface down at a share of its width, or up. `deep` of 1 is as far as a push can be
   * seen without the level being lost sight of, and `wide` of 1 is a finger's.
   */
  dent(across: number, wide: number, deep: number) {
    const { W, H } = this.size;
    if (calm() || !this.tank || this.level < 1.5 || this.level > H - 1.5) return;
    // In a tall vessel there is room for a broader wave, that is seen past the numerals.
    const broad = clamp(W * 0.045, 4, 15) * (1 + 0.7 * clamp((H - 60) / 200, 0, 1));
    this.tank.dent(across * W, 0.3, wide * broad, deep * this.most(), this.level);
    this.wake();
  }
  /** The highest a wave here gets, in pixels. */
  private most() {
    const { W, H } = this.size;
    const small = Math.min(H, W);
    return Math.min(small * 0.17, 0.94 * Math.sqrt(small));
  }
  /** The vessel's own speed changes, or something draws the water along the other way. */
  shove(speed: number) {
    const { H } = this.size;
    if (calm() || !this.tank || !this.shown || this.level < 1.5 || this.level > H - 1.5) return;
    this.tank.shove(speed, this.level);
    this.wake();
  }
  wake() {
    if (!this.shown) return;
    live.add(this);
    if (frame) return;
    last = 0;
    frame = requestAnimationFrame(tick);
  }
  /** One step of time. False once everything has come to rest. */
  step(dt: number) {
    const { tank } = this;
    if (!tank) return false;
    const quiet = calm();
    this.time += dt;
    this.run += clamp((this.running && !quiet ? 1 : 0) - this.run, -dt / 0.8, dt / 1.2);
    if (this.brim > 0) this.brim -= dt;
    if (this.tinting > 0) this.tinting -= dt;
    const target = this.brim > 0 ? this.size.H : this.target,
      gap = target - this.level;
    if (quiet) {
      this.level = target;
      this.speed = 0;
      tank.still();
    } else if (Math.abs(gap) > 0.02 || Math.abs(this.speed) > 0.05) {
      const w = this.brim > 0 || gap > 0 ? 7 : 5;
      this.speed += (w * w * gap - 1.9 * w * this.speed) * dt;
      this.level = clamp(this.level + this.speed * dt, 0, this.size.H);
    } else {
      this.level = target;
      this.speed = 0;
    }
    tank.step(dt, this.level);
    return (
      this.running ||
      this.run > 0.002 ||
      this.brim > 0 ||
      this.tinting > 0 ||
      this.level !== target ||
      tank.stir() > 0.04
    );
  }
  draw() {
    const { tank, canvas, make, time } = this,
      { W, H, w, h, round } = this.size;
    if (!tank || this.level < 0) return;
    if (!this.tones || this.tinting > 0)
      this.tones = tonesOf(read(getComputedStyle(canvas).color), make.glass);
    // Full or empty, it goes past the end, so that no edge of it shows there.
    const at = this.level > H - 0.3 ? H + 2 : this.level < 0.3 ? -9 : this.level;
    tank.surface(
      Math.max(
        0.5,
        Math.min(this.most() * (W < 60 ? 1.6 : 1.25), Math.abs(at) * 0.85, Math.abs(H - at) * 0.85),
      ),
    );
    // While time is counted the surface is never quite still: long, slow and about a pixel high.
    const swell = this.run * clamp(W * 0.004, 0.45, 1.5) * clamp(Math.min(H - at, at) / 6, 0, 1),
      { heights } = tank,
      rows = heights.length / 80;
    if (swell > 0.01)
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < 80; i++) {
          const u = i / 79;
          heights[j * 80 + i] +=
            swell *
            (0.6 * Math.sin(4.1 * u - 1.05 * time + j * 0.16) +
              0.4 * Math.sin(7.3 * u + 0.83 * time + j * 0.28));
        }
    paint(canvas, {
      W,
      H,
      w,
      h,
      round,
      at,
      tilt: make.glass ? 2.2 + H * 0.02 : 2.4,
      flip: make.dir === 'down',
      glass: make.glass,
      time,
      heights,
      tones: this.tones,
      words: this.words,
    });
  }
}
whenLost(() => all.forEach((water) => water.wake()));
