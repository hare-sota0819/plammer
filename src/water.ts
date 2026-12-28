/**
 * A fill whose leading edge behaves like the surface of a liquid in a cup: it rocks from side to
 * side, is calm when nothing is running, and answers a knock. It clips the layers it is given and
 * draws only while something moves.
 *
 * The size of the wave was measured on a water app's cup: trough to crest 4 to 5.6% of the width,
 * one wave a little longer than the cup is wide, travelling 0.4 widths a second.
 */
export type WaterDir = 'down' | 'up' | 'right';
type Layers = { front: HTMLElement; back: HTMLElement; ink?: () => HTMLElement | null };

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
  private time = Math.random() * 20;
  private watch: ResizeObserver;

  constructor(
    private host: HTMLElement,
    private dir: WaterDir,
    private layers: Layers,
  ) {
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
    const at = this.level * H;
    // No play in the rounded ends, and none once it is full: done is calm.
    const room = clamp(Math.min(at, H - at) / Math.min(W * 0.5, 34), 0, 1),
      ease = room * room * (3 - 2 * room),
      size = Math.max(W * 0.058, 3.6) / 2,
      limit = Math.min(at, H - at) * 0.9;
    const surface = (lag: number, grow: number, ahead: number) => {
      const go = 2 * Math.PI * (0.33 * this.time + lag),
        sway = 0.82 + 0.18 * Math.sin(2 * Math.PI * 0.11 * this.time + lag * 5),
        m1 = (this.k1 * grow - (lag ? this.v1 * 0.035 : 0)) * ease,
        m2 = this.k2 * grow * ease;
      return (u: number) =>
        at +
        ahead * ease +
        clamp(
          this.run *
            size *
            ease *
            (sway * Math.sin((2 * Math.PI * u) / 1.1 + go) +
              0.45 *
                Math.sin((2 * Math.PI * u) / 0.95 - 2 * Math.PI * (0.21 * this.time + lag) + 1)) +
            m1 * Math.cos(Math.PI * u) +
            m2 * Math.cos(2 * Math.PI * u),
          -limit,
          limit,
        );
    };
    const front = surface(0, 1, 0),
      back = surface(0.13, 1.12, clamp(W * 0.008, 0.3, 2));
    this.layers.front.style.clipPath = this.shape(front, W, H);
    this.layers.back.style.clipPath =
      at > 0.5 && at < H - 0.5 ? this.shape(back, W, H) : 'inset(100%)';
    // Figures over the fill change colour with the paler wave too, so none is ever pale on pale.
    const ink = this.layers.ink?.();
    if (ink) ink.style.clipPath = this.shape((u) => Math.max(front(u), back(u)), W, H);
  }
  /** The filled side of the surface as a polygon. */
  private shape(surface: (u: number) => number, W: number, H: number) {
    const count = Math.max(6, Math.min(18, Math.round(W / 6))),
      at = (across: number, along: number) => {
        const [x, y] =
          this.dir === 'right'
            ? [along, across]
            : [across, this.dir === 'down' ? along : H - along];
        return `${x.toFixed(1)}px ${y.toFixed(1)}px`;
      };
    const points = [at(0, 0)];
    for (let i = 0; i <= count; i++) points.push(at((i / count) * W, surface(i / count)));
    points.push(at(W, 0));
    return `polygon(${points.join(',')})`;
  }
}
