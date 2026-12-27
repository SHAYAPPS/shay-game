import { clamp } from '../../core/math';
import type { SongMap } from '../../audio/analysis/types';
import { itemOf } from '../../show/catalogue';
import type { Clip } from '../../show/own';
import type { ShowPlan } from '../../show/types';
import { css, readable } from '../colour';
import { h } from '../dom';
import { parts, SECTION } from '../timeline';

const DARK = 'rgb(246 244 239 / .3)';
/** The colour the stage has at every moment, in one pass from left to right. */
export function painter(plan: ShowPlan | null): (t: number) => string {
  const cues = plan?.cues ?? [];
  const known = new Map<object, string>();
  let i = 0;
  return (t) => {
    if (!cues.length) return DARK;
    if (cues[i].t > t) i = 0;
    while (i + 1 < cues.length && cues[i + 1].t <= t) i++;
    const c = cues[i];
    // Where no lights are planned there is no colour either.
    if (c.look.name === 'Only screens') return DARK;
    let s = known.get(c.pal);
    if (!s) known.set(c.pal, (s = css(readable(c.pal.c[0], 0.34))));
    return s;
  };
}

/** The whole song in one strip: what is to be seen below, and where the song is. Press or drag to go somewhere. */
export class Overview {
  readonly el: HTMLElement;
  private readonly canvas = h('canvas', { 'aria-hidden': 'true' });
  private readonly pane = h('i', { class: 'pane-of' });
  private readonly line = h('i', { class: 'spot' });
  private map: SongMap | null = null;
  private plan: ShowPlan | null = null;
  private clips: Clip[] | null = null;
  private w = 0;
  private hgt = 0;
  private fresh = false;
  private at = -1;
  /** A pointer is down: it moves the song, or only the window with this offset. */
  private grab: { off: number | null; far: number; x: number } | null = null;

  constructor(private readonly go: (t: number | null, done: boolean) => void, private readonly look: (t: number) => void) {
    this.el = h('div', { class: 'plan-over', 'aria-hidden': 'true' }, this.canvas, this.pane, this.line);
    const { el } = this;
    const time = (e: PointerEvent) => {
      const r = this.canvas.getBoundingClientRect();
      return clamp((e.clientX - r.left) / r.width, 0, 1) * (this.map?.duration ?? 0);
    };
    el.addEventListener('pointerdown', (e) => {
      if (!this.map || e.button) return;
      el.setPointerCapture(e.pointerId);
      const t = time(e);
      const [a, b] = this.window;
      const on = t >= a && t <= b;
      this.grab = { off: on ? t - (a + b) / 2 : null, far: 0, x: e.clientX };
      if (!on) this.go(t, false);
    });
    el.addEventListener('pointermove', (e) => {
      const g = this.grab;
      if (!g) return;
      g.far = Math.max(g.far, Math.abs(e.clientX - g.x));
      if (g.off === null) this.go(time(e), false);
      else if (g.far > 3) this.look(time(e) - g.off);
    });
    const up = (e: PointerEvent) => {
      const g = this.grab;
      this.grab = null;
      if (g && (g.off === null || g.far <= 3)) this.go(e.type === 'pointerup' ? time(e) : null, true);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    new ResizeObserver(() => this.size()).observe(el);
  }
  private window: [number, number] = [0, 1];
  get busy() {
    return this.grab !== null;
  }
  /** Called off. Returns whether something was in the hand. */
  cancel(): boolean {
    const g = this.grab;
    this.grab = null;
    if (g?.off === null) this.go(null, true);
    return g !== null;
  }

  set(map: SongMap, plan: ShowPlan | null, clips: Clip[]) {
    if (map === this.map && plan === this.plan && clips === this.clips) return;
    this.map = map;
    this.plan = plan;
    this.clips = clips;
    this.fresh = true;
  }
  /** What is to be seen on the timeline, in seconds. */
  frame(a: number, b: number) {
    this.window = [a, b];
    const D = this.map?.duration;
    if (!D || !this.w) return;
    const l = Math.max(0, (a / D) * this.w);
    const r = Math.min(this.w, (b / D) * this.w);
    this.pane.style.transform = `translateX(${l.toFixed(1)}px)`;
    this.pane.style.width = `${Math.max(6, r - l).toFixed(1)}px`;
    this.pane.classList.toggle('all', r - l > this.w - 3);
  }
  private size() {
    const r = this.el.getBoundingClientRect();
    if (!r.width || (Math.abs(r.width - this.w) < 0.5 && Math.abs(r.height - this.hgt) < 0.5)) return;
    this.w = r.width;
    this.hgt = r.height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.fresh = true;
    this.at = -1;
    this.frame(...this.window);
  }

  tick(t: number) {
    if (!this.map || !this.w) return;
    const x = Math.round((t / this.map.duration) * this.w * 2) / 2;
    if (x !== this.at) this.line.style.transform = `translateX(${(this.at = x)}px)`;
    if (this.fresh) {
      this.fresh = false;
      this.paint(this.map);
    }
  }
  private paint(map: SongMap) {
    const { w, hgt } = this;
    const g = this.canvas.getContext('2d')!;
    const k = this.canvas.width / w;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, hgt);
    const D = map.duration;
    const foot = 14;
    const top = 5;
    const H = hgt - foot - top;
    const n = Math.floor(w / 3);
    const tint = painter(this.plan);
    // Loud modern masters are flat, and some songs keep one level all through: draw the differences larger than they are.
    const energy = Array.from({ length: n }, (_, i) => map.energy[Math.min(map.energy.length - 1, Math.floor(((i + 0.5) / n) * D * 10))] ?? 0.5);
    const order = [...energy].sort((a, b) => a - b);
    const [low, high] = [order[Math.floor(n * 0.04)], order[Math.floor(n * 0.96)]];
    const wide = Math.max(0.12, high - low);
    const wave = energy.map((e, i) => {
      const a = Math.floor((i / n) * map.wave.length);
      const b = Math.max(a + 1, Math.floor(((i + 1) / n) * map.wave.length));
      return (Math.max(...map.wave.subarray(a, b)) / 255) * (0.3 + 0.7 * clamp((e - high + wide) / wide, 0, 1));
    });
    const most = [...wave].sort((a, b) => a - b)[Math.floor(n * 0.985)] || 1;
    wave.forEach((v, i) => {
      const y = clamp(v / most, 0.07, 1) * H;
      g.fillStyle = tint(((i + 0.5) / n) * D);
      g.fillRect(i * 3, top + H - y, 2, y);
    });
    // Fire, as dots above the wave.
    let used = -9;
    for (const c of this.clips ?? []) {
      const x = (c.t / D) * w;
      if (c.row !== 'fx' || x - used < 5) continue;
      used = x;
      g.fillStyle = itemOf('fx', c.what)?.led ?? '#fff';
      g.beginPath();
      g.arc(Math.max(2, x), 3, 1.7, 0, 7);
      g.fill();
    }
    g.font = '700 14px "Sofia Sans Extra Condensed Variable", "Arial Narrow", sans-serif';
    g.textBaseline = 'alphabetic';
    let free = -1;
    for (const q of parts(map)) {
      const x = (q.start / D) * w;
      const z = (q.end / D) * w;
      const name = SECTION[q.kind];
      const tw = g.measureText(name).width;
      if (x > 1) {
        g.fillStyle = 'rgb(246 244 239 / .3)';
        g.fillRect(Math.round(x), hgt - foot + 3, 1, foot - 3);
      }
      if (tw + 7 < z - x && x > free) {
        g.fillStyle = 'rgb(246 244 239 / .78)';
        g.fillText(name, x + (x > 1 ? 5 : 1), hgt - 3);
        free = x + tw + 8;
      }
    }
  }
}
