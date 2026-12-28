import { depths, surfaces, type Surface } from './wave';

/**
 * A fill whose leading edge behaves like the surface of a liquid in a cup: it rocks from side to
 * side, is calm when nothing is running, and answers a knock. It clips the layers it is given and
 * draws only while something moves. The shapes themselves are in wave.ts.
 */
export type WaterDir = 'down' | 'up' | 'right';
type Layers = {
  front: HTMLElement;
  back: HTMLElement;
  /** What is further in, and furthest; children of `front`, so that the edge cuts them too. */
  mid: HTMLElement;
  deep: HTMLElement;
  ink?: () => HTMLElement | null;
};

const clamp = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value));
const live = new Set<Water>();
let frame = 0,
  last = 0;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function tick(now: number) {
  // A session runs for an hour at a time, so the slow wave is drawn at half the rate; only a knock
  // or a moving level needs every frame.
  if (last && now - last < 30 && ![...live].some((water) => water.quick())) {
    frame = requestAnimationFrame(tick);
    return;
  }
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
  last = now;
  // Two small steps for each frame keep the springs steady at any frame rate.
  for (const water of [...live]) {
    water.step(dt / 2);
    const moving = water.step(dt / 2);
    water.draw();
    if (!moving) live.delete(water);
  }
  frame = live.size ? requestAnimationFrame(tick) : 0;
}

export class Water {
  /** Where the surface is and where it is going, in the host's own pixels. */
  private level = -1;
  private target = 0;
  private speed = 0;
  private running = false;
  /** Eased from 0 to 1: how alive the surface is. */
  private run = 0;
  /** What a knock adds: the first two ways a liquid sloshes, each with its speed. */
  private k1 = 0;
  private v1 = 0;
  private k2 = 0;
  private v2 = 0;
  private time: number;
  private watch: ResizeObserver;

  constructor(
    private host: HTMLElement,
    private dir: WaterDir,
    private layers: Layers,
    /** 0 to 1: which water this is. The same one always looks the same at rest. */
    turn: number,
  ) {
    this.time = turn * 37;
    this.watch = new ResizeObserver(() => this.draw());
    this.watch.observe(host);
  }
  stop() {
    this.watch.disconnect();
    live.delete(this);
  }
  /** Moves the surface to a share of the host, 0 to 1. The first time it is simply there. */
  set(share: number, running: boolean) {
    const target = clamp(share, 0, 1);
    if (this.level < 0) this.level = target;
    this.target = target;
    if (running && !this.running) this.poke(0.5);
    this.running = running;
    this.wake();
  }
  /** Whether something faster than its own slow wave is moving it. */
  quick() {
    return Math.abs(this.speed) > 0.01 || Math.abs(this.v1) + Math.abs(this.v2) > 4;
  }
  /** A knock: the surface tips towards a side (-1 or 1) and rocks until it settles. */
  poke(strength = 1, side = Math.random() < 0.5 ? -1 : 1) {
    if (still()) return;
    const across = this.across();
    this.v1 += side * strength * clamp(across * 1.5, 26, 190);
    this.v2 += side * strength * clamp(across * 0.7, 12, 90);
    this.wake();
  }
  private across() {
    return this.dir === 'right' ? this.host.clientHeight : this.host.clientWidth;
  }
  private along() {
    return this.dir === 'right' ? this.host.clientWidth : this.host.clientHeight;
  }
  private wake() {
    live.add(this);
    if (!frame) {
      last = 0;
      frame = requestAnimationFrame(tick);
    }
  }
  /** One step of time. False once everything has come to rest. */
  step(dt: number) {
    const calm = still();
    this.time += dt;
    this.run += clamp((this.running && !calm ? 1 : 0) - this.run, -dt / 0.55, dt / 0.8);
    const gap = this.target - this.level;
    if (!calm && (Math.abs(gap) > 0.0004 || Math.abs(this.speed) > 0.0004)) {
      const w = 2 * Math.PI * 1.5,
        before = this.speed;
      this.speed += (w * w * gap - 1.24 * w * this.speed) * dt;
      this.level = clamp(this.level + this.speed * dt, 0, 1);
      // Liquid that is moved keeps rocking.
      this.v1 += (this.speed - before) * Math.min(this.along(), this.across() * 1.6) * 0.6;
    } else {
      this.level = this.target;
      this.speed = 0;
    }
    const ring = (at: number, speed: number, hz: number, loss: number) => {
      const w = 2 * Math.PI * hz,
        next = speed + (-w * w * at - 2 * loss * w * speed) * dt;
      return [at + next * dt, next] as const;
    };
    if (calm) this.k1 = this.v1 = this.k2 = this.v2 = 0;
    else {
      [this.k1, this.v1] = ring(this.k1, this.v1, 1.15, 0.13);
      [this.k2, this.v2] = ring(this.k2, this.v2, 1.9, 0.17);
      const most = this.across() * 0.2;
      this.k1 = clamp(this.k1, -most, most);
      this.k2 = clamp(this.k2, -most / 2, most / 2);
    }
    return (
      this.running ||
      this.run > 0.002 ||
      this.level !== this.target ||
      Math.abs(this.k1) + Math.abs(this.k2) > 0.05 ||
      Math.abs(this.v1) + Math.abs(this.v2) > 0.5
    );
  }
  draw() {
    const W = this.across(),
      H = this.along();
    if (!W || !H || this.level < 0) return;
    const at = this.level * H,
      motion = { time: this.time, run: this.run, k1: this.k1, k2: this.k2, v1: this.v1 },
      { front, back } = surfaces(W, H, at, motion),
      edged = at > 0.5 && at < H - 0.5;
    this.layers.front.style.clipPath = this.shape(front, W, H);
    this.layers.back.style.clipPath = edged ? this.shape(back, W, H) : 'inset(100%)';
    const { mid, deep } = depths(W, at, motion, this.dir === 'right' || W > 60);
    this.layers.mid.style.clipPath = mid ? this.shape(mid, W, H) : 'inset(100%)';
    this.layers.deep.style.clipPath = deep ? this.shape(deep, W, H) : 'inset(100%)';
    // Figures over the fill change colour with the paler wave too, so none is ever pale on pale.
    this.host.classList.toggle('full', !edged && at > 0.5);
    this.host.style.setProperty('--at', `${at.toFixed(1)}px`);
    const ink = this.layers.ink?.();
    if (ink) ink.style.clipPath = this.shape((u) => Math.max(front(u), back(u)), W, H);
  }
  private at(across: number, along: number, H: number) {
    const [x, y] =
      this.dir === 'right' ? [along, across] : [across, this.dir === 'down' ? along : H - along];
    return `${x.toFixed(1)}px ${y.toFixed(1)}px`;
  }
  private edge(surface: Surface, W: number, H: number) {
    const count = Math.max(8, Math.min(18, Math.round(W / 4)));
    return Array.from({ length: count + 1 }, (_, i) =>
      this.at((i / count) * W, surface(i / count), H),
    );
  }
  /** The filled side of the surface as a polygon. */
  private shape(surface: Surface, W: number, H: number) {
    return `polygon(${[this.at(0, 0, H), ...this.edge(surface, W, H), this.at(W, 0, H)].join(',')})`;
  }
}
