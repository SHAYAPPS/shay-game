import type { SectionKind, SongMap } from '../audio/analysis/types';
import { clamp } from '../core/math';
import type { FxKind, ShowPlan } from '../show/types';
import { css, readable } from './colour';
import { clockText, h } from './dom';

export const SECTION: Record<SectionKind, string> = { intro: 'Intro', verse: 'Verse', build: 'Build', drop: 'Drop', chorus: 'Chorus', break: 'Break', bridge: 'Bridge', outro: 'Outro' };
export interface Part {
  kind: SectionKind;
  start: number;
  end: number;
}
/** Neighbouring sections of the same kind read as one. */
export function parts(m: SongMap): Part[] {
  const out: Part[] = [];
  for (const { kind, start, end } of m.sections) {
    const last = out[out.length - 1];
    if (last?.kind === kind) last.end = end;
    else out.push({ kind, start, end });
  }
  return out;
}
const MARK: Partial<Record<FxKind, { name: string; colour: string }>> = {
  flame: { name: 'flames', colour: '#ff9a3d' },
  fireball: { name: 'fireballs', colour: '#ff9a3d' },
  firework: { name: 'fireworks', colour: '#ffe28a' },
  comet: { name: 'comets', colour: '#ffe28a' },
  confetti: { name: 'confetti', colour: '#ff8fc7' },
  streamer: { name: 'streamers', colour: '#ff8fc7' },
  co2: { name: 'CO₂', colour: '#dff1ff' },
  spark: { name: 'sparks', colour: '#ffd27a' },
  waterfall: { name: 'a waterfall of sparks', colour: '#ffd27a' },
};

/**
 * The song as the crew sees it: its shape, its sections in the colours the rig will use for each,
 * and a dot wherever pyro is loaded. Click or drag to move through it.
 */
export class Timeline {
  readonly el: HTMLElement;
  private readonly canvas = document.createElement('canvas');
  private readonly tip = h('div', { class: 'tip', hidden: true });
  private map: SongMap | null = null;
  private plan: ShowPlan | null = null;
  private duration = 0;
  private w = 0;
  private hgt = 0;
  private dpr = 1;
  private base: HTMLCanvasElement | null = null;
  private lit: HTMLCanvasElement | null = null;
  private colours: string[] = [];
  private parts: Part[] = [];
  private grab: number | null = null;
  private over: number | null = null;
  private last = '';
  /** Grows from 0 to 1 when a newly learned song is drawn in. */
  private reveal = 1;
  /** Following live sound: the last minute, newest on the right. */
  private tail: { v: number; c: string }[] | null = null;
  private tick = 0;
  private peak = 0;

  constructor(private readonly seek: (t: number) => void) {
    this.el = h('div', { class: 'timeline', id: 'timeline', tabindex: '0', role: 'slider', 'aria-label': 'Position in the song', 'aria-valuemin': '0' }, this.canvas, this.tip);
    const at = (e: PointerEvent) => {
      const r = this.canvas.getBoundingClientRect();
      return clamp((e.clientX - r.left) / r.width, 0, 1) * this.duration;
    };
    this.el.addEventListener('pointerdown', (e) => {
      if (!this.duration || this.tail || e.button) return;
      this.el.setPointerCapture(e.pointerId);
      this.grab = at(e);
      this.hint(this.grab);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!this.duration || this.tail) return;
      if (this.grab !== null) this.grab = at(e);
      this.over = at(e);
      this.hint(this.over);
    });
    const drop = (e: PointerEvent) => {
      if (this.grab !== null && e.type === 'pointerup') this.seek(this.grab);
      this.grab = null;
      if (e.pointerType !== 'mouse') this.leave();
    };
    this.el.addEventListener('pointerup', drop);
    this.el.addEventListener('pointercancel', drop);
    this.el.addEventListener('pointerleave', () => this.grab === null && this.leave());
    new ResizeObserver(() => this.size()).observe(this.el);
  }
  private leave() {
    this.over = null;
    this.tip.hidden = true;
  }

  /** Live sound has no future to show, so draw where it has been. */
  live(on: boolean) {
    if (on === (this.tail !== null)) return;
    this.tail = on ? [] : null;
    this.el.classList.toggle('is-live', on);
    this.el.tabIndex = on ? -1 : 0;
    this.paint();
  }
  feed(level: number, colour: string, dt: number) {
    if (!this.tail) return;
    this.peak = Math.max(this.peak, level);
    this.tick += dt;
    if (this.tick < 0.12) return;
    this.tick = 0;
    this.tail.push({ v: this.peak, c: colour });
    this.peak = 0;
    const step = 4 * this.dpr;
    const n = Math.floor(this.canvas.width / step);
    if (this.tail.length > n) this.tail.splice(0, this.tail.length - n);
    const g = this.canvas.getContext('2d')!;
    const { width: W, height: H } = this.canvas;
    const h0 = H - 29 * this.dpr;
    g.clearRect(0, 0, W, H);
    this.tail.forEach((q, i) => {
      const x = W - (this.tail!.length - i) * step;
      const y = Math.max(2 * this.dpr, q.v * h0);
      g.fillStyle = q.c;
      g.globalAlpha = 0.35 + 0.65 * (i / this.tail!.length) ** 2;
      g.fillRect(x, H - 20 * this.dpr - y, step - 1.25 * this.dpr, y);
    });
    g.globalAlpha = 1;
  }

  set(map: SongMap | null, plan: ShowPlan | null, duration: number) {
    if (map === this.map && plan === this.plan && duration === this.duration) return;
    if (map && map !== this.map) this.reveal = 0;
    this.map = map;
    this.plan = plan;
    this.duration = duration;
    this.parts = map ? parts(map) : [];
    this.colours = map ? map.sections.map((_, i) => css(readable(plan?.cues.find((c) => c.section === i)?.pal.c[0] ?? [1, 1, 1], 0.34))) : [];
    this.el.setAttribute('aria-valuemax', String(Math.round(duration)));
    this.leave();
    this.paint();
  }

  private size() {
    const r = this.el.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (Math.abs(r.width - this.w) < 0.5 && Math.abs(r.height - this.hgt) < 0.5 && dpr === this.dpr) return;
    this.w = r.width;
    this.hgt = r.height;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.paint();
  }

  /** Draw both versions once, played and unplayed; each frame only copies pieces of them. */
  private paint() {
    this.last = '';
    if (!this.w) return;
    const layer = (bright: boolean) => {
      const c = document.createElement('canvas');
      c.width = this.canvas.width;
      c.height = this.canvas.height;
      const g = c.getContext('2d')!;
      g.scale(this.dpr, this.dpr);
      this.draw(g, bright);
      return c;
    };
    this.base = layer(false);
    this.lit = layer(true);
  }

  private draw(g: CanvasRenderingContext2D, bright: boolean) {
    const { w, hgt, map } = this;
    const foot = 20;
    const top = 9;
    const H = hgt - foot - top;
    const y0 = top + H;
    if (!map) {
      g.fillStyle = bright ? '#ffffff' : 'rgb(255 255 255 / .26)';
      g.beginPath();
      g.roundRect(0, y0 - 5, w, 4, 2);
      g.fill();
      return;
    }
    const D = this.duration || map.duration;
    const step = w < 520 ? 3 : 4;
    const bar = step - 1.25;
    const n = Math.floor(w / step);
    let s = 0;
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n) * D;
      while (s + 1 < map.sections.length && t >= map.sections[s].end) s++;
      const a = Math.floor((i / n) * map.wave.length);
      const b = Math.max(a + 1, Math.floor(((i + 1) / n) * map.wave.length));
      let v = 0;
      for (let k = a; k < b; k++) v = Math.max(v, map.wave[k]);
      // Loud modern masters are flat; let the energy of the section shape them.
      const e = map.energy[Math.min(map.energy.length - 1, Math.floor(t * 10))] ?? 0.5;
      const q = Math.max(0.035, (v / 255) * (0.34 + 0.66 * e));
      g.globalAlpha = bright ? 1 : 0.42;
      g.fillStyle = this.colours[s];
      g.beginPath();
      g.roundRect(i * step, y0 - q * H, bar, q * H, 1);
      g.fill();
    }
    g.globalAlpha = 1;
    g.font = '600 13px "Sofia Sans Variable", system-ui, sans-serif';
    g.textBaseline = 'alphabetic';
    let free = -1;
    for (const q of this.parts) {
      const x = (q.start / D) * w;
      const z = (q.end / D) * w;
      const name = SECTION[q.kind];
      const tw = g.measureText(name).width;
      if (x > 1) {
        g.fillStyle = 'rgb(255 255 255 / .3)';
        g.fillRect(x - 0.5, y0 + 3, 1, 5);
      }
      if (tw + 8 < z - x && x > free) {
        g.fillStyle = bright ? 'rgb(245 244 241 / .95)' : 'rgb(245 244 241 / .62)';
        g.fillText(name, x + (x > 1 ? 5 : 0), hgt - 5);
        free = x + tw + 10;
      }
    }
    let used = -9;
    for (const f of this.plan?.fx ?? []) {
      const m = MARK[f.kind];
      if (!m || f.kind === 'spark') continue;
      const x = (f.t / D) * w;
      if (x - used < 5 || x > w) continue;
      used = x;
      g.globalAlpha = bright ? 1 : 0.8;
      g.fillStyle = m.colour;
      g.beginPath();
      g.arc(Math.max(2, x), 4, 1.9, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  /** Every frame, but only touches the screen when something moved. */
  update(t: number, dt: number) {
    if (!this.base || !this.lit || !this.w || this.tail) return;
    if (this.reveal < 1) this.reveal = Math.min(1, this.reveal + dt / 0.9);
    const D = this.duration || 1;
    const now = this.grab ?? t;
    const x = Math.round(clamp(now / D, 0, 1) * this.canvas.width);
    const cut = Math.round(this.canvas.width * (1 - (1 - this.reveal) ** 3));
    const ghost = this.over === null ? -1 : Math.round((this.over / D) * this.canvas.width);
    const key = `${x}/${cut}/${ghost}`;
    if (key === this.last) return;
    this.last = key;
    const g = this.canvas.getContext('2d')!;
    const { width: W, height: H } = this.canvas;
    g.clearRect(0, 0, W, H);
    if (cut > x) g.drawImage(this.base, x, 0, cut - x, H, x, 0, cut - x, H);
    if (x > 0) g.drawImage(this.lit, 0, 0, Math.min(x, cut), H, 0, 0, Math.min(x, cut), H);
    if (this.duration) {
      const foot = 20 * this.dpr;
      g.fillStyle = '#fff';
      g.fillRect(clamp(x - this.dpr, 0, W - 2 * this.dpr), 9 * this.dpr, 2 * this.dpr, H - foot - 6 * this.dpr);
      if (ghost >= 0 && this.grab === null) {
        g.fillStyle = 'rgb(255 255 255 / .5)';
        g.fillRect(ghost, 9 * this.dpr, this.dpr, H - foot - 6 * this.dpr);
      }
    }
    const s = Math.round(t);
    if (this.el.getAttribute('aria-valuenow') !== String(s)) {
      this.el.setAttribute('aria-valuenow', String(s));
      this.el.setAttribute('aria-valuetext', `${clockText(t)} of ${clockText(this.duration)}`);
    }
  }

  private hint(t: number) {
    const D = this.duration;
    const s = this.parts.find((q) => t >= q.start && t < q.end);
    const near = [...new Set((this.plan?.fx ?? []).filter((f) => MARK[f.kind] && Math.abs(f.t - t) < D / 110).map((f) => MARK[f.kind]!.name))].slice(0, 3);
    const text = near.join(', ');
    this.tip.replaceChildren(h('b', null, s ? `${SECTION[s.kind]} ` : ''), clockText(t), text ? h('span', null, text[0].toUpperCase() + text.slice(1)) : '');
    this.tip.hidden = false;
    const half = this.tip.offsetWidth / 2;
    this.tip.style.left = `${clamp((t / D) * this.w, half, Math.max(half, this.w - half))}px`;
  }
}
