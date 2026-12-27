import { clamp } from '../../core/math';
import { alone, ROWS, type Row } from '../../show/catalogue';
import type { Clip } from '../../show/own';
import { clockText, h, icon } from '../dom';
import type { Book } from './book';
import { tool } from './glyphs';
import { coarse } from './help';
import { Piece, spread, type Span } from './piece';
import { drawRuler, type Sign } from './ruler';
import { barText, HOLLOW, SHORT } from './words';

/** The parts of the song that fit beside each other at first, in bars. */
const BARS = 16;
/** How tall a row is beside the others, and how much it grows with things lying on top of each other. */
const TALL: Record<Row, number> = { look: 1.08, tint: 0.86, flash: 1, fx: 1, wall: 1 };
const GROWS = [1, 1, 1.32, 1.62, 1.85];
const LANES = 4;
/** Room after the last note. */
const TAIL = 14;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Track {
  row: Row;
  el: HTMLElement;
  name: HTMLElement;
  /** Says what happens while nothing lies here. */
  hollow: HTMLElement;
  lanes: number;
  top: number;
  tall: number;
}

/**
 * The timeline: the song from left to right, with a row for each kind of thing. It draws what lies in the book and
 * knows which moment is where on the screen. What hands do with it is not its business.
 */
export class Board {
  readonly el: HTMLElement;
  /** Everything that moves sideways. */
  readonly scroll = h('div', { class: 'plan-scroll' });
  readonly ruler = h('div', { class: 'plan-ruler', role: 'slider', tabindex: '0', 'aria-label': 'Position in the song', 'aria-valuemin': '0' });
  /** Pixels for one second. */
  pps = 40;
  /** Width of the window onto the song, in pixels. */
  w = 0;
  /** How far it has been scrolled. */
  x = 0;
  /** The clips that are in the hand right now. */
  held: ReadonlySet<number> = new Set();
  /** Follow the song. Whoever scrolls away wants to stay where they are. */
  private follow = true;
  private readonly long = h('div', { class: 'plan-long' });
  private readonly canvas = h('canvas', { class: 'plan-lines', 'aria-hidden': 'true' });
  private readonly line = h('div', { class: 'plan-now', 'aria-hidden': 'true' }, h('i', null));
  /** Its text is changed letter by letter: exchanging nodes makes the browser check far more than this one. */
  private readonly words = document.createTextNode('');
  private readonly tag = h('span', null, this.words);
  private readonly mark = h('div', { class: 'plan-mark', hidden: true, 'aria-hidden': 'true' }, this.tag);
  /** Widths of tags by their number of letters; to measure one in the middle of a frame is slow. */
  private readonly wide = new Map<number, number>();
  private readonly band = h('div', { class: 'plan-band', hidden: true, 'aria-hidden': 'true' });
  private readonly there = h('button', { type: 'button', class: 'plan-there', hidden: true, 'aria-label': 'Go to where the song is', title: 'Go to where the song is', onclick: () => this.home() }, tool('there', 22));
  private readonly less = h('button', { type: 'button', class: 'ic', 'aria-label': 'See more of the song', title: 'See more of the song (−)', onclick: () => this.zoomBy(1 / 1.7) }, tool('minus', 20));
  private readonly more = h('button', { type: 'button', class: 'ic', 'aria-label': 'Zoom in', title: 'Zoom in (+)', onclick: () => this.zoomBy(1.7) }, icon('plus', 20));
  private readonly corner = h('div', { class: 'plan-corner' });
  private readonly rows: Track[];
  private readonly pieces = new Map<number, Piece>();
  private readonly ideas = new Map<number, Piece>();
  private book: Book | null = null;
  private h = 0;
  private top = 34;
  private least = 20;
  private dirty = true;
  private t = 0;
  private spot = -1;
  private aria = -1;
  private signs: Sign[] = [];
  private glide: { from: number; to: number; at: number; pps?: [number, number]; keep?: [t: number, px: number] } | null = null;
  /** The colour the stage has at a moment, for the ruler. */
  tint: (t: number) => string = () => '#888';
  /** The window onto the song has moved. */
  onView: () => void = () => {};

  constructor() {
    this.rows = ROWS.map(({ row, name }) => ({
      row,
      el: h('div', { class: 'plan-row', role: 'group', 'aria-label': name, 'data-row': row }),
      name: h('div', { class: 'plan-name', 'data-row': row }, h('span', { class: 'long' }, name), h('span', { class: 'brief', 'aria-hidden': 'true' }, SHORT[row])),
      hollow: h('p', { class: 'plan-hollow' }, HOLLOW[row]),
      lanes: 1,
      top: 0,
      tall: 0,
    }));
    for (const r of this.rows) r.el.append(r.hollow);
    this.long.append(this.canvas, this.ruler, ...this.rows.map((r) => r.el), this.line, this.mark, this.band);
    this.scroll.append(this.long);
    this.el = h('section', { class: 'plan-time', 'aria-label': 'Timeline', 'aria-description': 'The left and right arrows move a selected piece, up and down go to the other rows, Enter opens its settings' },
      h('div', { class: 'plan-side' }, this.corner, ...this.rows.map((r) => r.name)),
      this.scroll,
      this.there,
    );
    this.scroll.addEventListener('scroll', () => {
      if (Math.abs(this.scroll.scrollLeft - this.x) < 1.5) return;
      // The browser has moved it by itself, to show what has the keyboard.
      this.x = this.scroll.scrollLeft;
      this.moved(true);
    });
    new ResizeObserver(() => this.resize()).observe(this.scroll);
  }

  /** Where the buttons for the size belong; without a place of their own they are above the names of the rows. */
  zooms(to: HTMLElement | null) {
    (to ?? this.corner).append(this.less, this.more);
  }

  // ------------------------------------------------------------------ where things are
  get duration() {
    return this.book?.map.duration ?? 1;
  }
  timeAt(clientX: number): number {
    return (clientX - this.scroll.getBoundingClientRect().left + this.x) / this.pps;
  }
  /** Seconds at the left and the right edge. */
  get view(): [number, number] {
    return [this.x / this.pps, Math.min(this.duration, (this.x + this.w) / this.pps)];
  }
  /** What things snap to at this size. */
  get unit(): 'bar' | 'beat' | 'half' {
    const beat = (this.book?.grid.beatLen ?? 1) * this.pps;
    return beat < 22 ? 'bar' : beat < 110 ? 'beat' : 'half';
  }
  /** Is this point over the timeline? */
  over(x: number, y: number) {
    const r = this.el.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  /** How hard a pointer near one of the edges pushes the song along, in pixels per second. */
  push(clientX: number): number {
    const r = this.scroll.getBoundingClientRect();
    const zone = Math.min(56, r.width * 0.12);
    const hard = (into: number) => 1100 * clamp(into / zone, 0, 1) ** 1.6;
    return hard(clientX - (r.right - zone)) - hard(r.left + zone - clientX);
  }
  /** The start of the part whose name stands at this point of the ruler. */
  partAt(clientX: number): number | null {
    const x = clientX - this.scroll.getBoundingClientRect().left;
    return this.signs.find((s) => x >= s.from && x <= s.to)?.start ?? null;
  }
  /** Light up the rows where something in the hand will lie. */
  aim(rows: Row[]) {
    for (const r of this.rows) for (const el of [r.el, r.name]) el.classList.toggle('aim', rows.includes(r.row));
  }
  piece(id: number) {
    return this.pieces.get(id) ?? null;
  }
  idea(id: number) {
    return this.ideas.get(id)?.clip ?? null;
  }
  rowAt(clientY: number): Row | null {
    const y = clientY - this.scroll.getBoundingClientRect().top;
    return this.rows.find((r) => y >= r.top && y < r.top + r.tall)?.row ?? null;
  }
  /** All clips that touch a rectangle, in client pixels. */
  within(x0: number, y0: number, x1: number, y1: number): number[] {
    const hit: number[] = [];
    for (const [id, p] of this.pieces) {
      const r = p.el.getBoundingClientRect();
      if (r.left < Math.max(x0, x1) && r.right > Math.min(x0, x1) && r.top < Math.max(y0, y1) && r.bottom > Math.min(y0, y1)) hit.push(id);
    }
    return hit;
  }

  // ------------------------------------------------------------------ moving about
  private get narrowest() {
    return Math.max(0.1, (this.w - TAIL) / this.duration);
  }
  private get widest() {
    return Math.max(this.narrowest, 150 / (this.book?.grid.beatLen ?? 0.5));
  }
  /** Another song, or the room has just been opened. */
  open(book: Book, t: number) {
    const back = book === this.book && this.w > 0;
    this.book = book;
    this.glide = null;
    this.follow = true;
    this.t = t;
    this.spot = -1;
    // Whoever comes back finds everything as it was.
    if (back) {
      this.render();
      return this.reveal(t);
    }
    for (const p of [...this.pieces.values(), ...this.ideas.values()]) p.el.remove();
    this.pieces.clear();
    this.ideas.clear();
    this.ruler.setAttribute('aria-valuemax', String(Math.round(book.map.duration)));
    this.start();
  }
  private start() {
    const { book } = this;
    if (!book || !this.w) return;
    const bars = this.w > 640 ? BARS : 8;
    this.set(this.w / (book.grid.barLen * bars), 0, 0);
    const s = book.grid.section(this.t);
    // A part that has just begun is seen from its beginning.
    this.to(Math.max(0, (s && (this.t - s.start) * this.pps < this.w * 0.7 ? s.start : this.t) * this.pps - this.w * 0.06));
    this.render();
  }
  private resize() {
    const r = this.scroll.getBoundingClientRect();
    if (!r.width || (Math.abs(r.width - this.w) < 0.5 && Math.abs(r.height - this.h) < 0.5)) return;
    const fresh = !this.w;
    const t = this.x / this.pps;
    this.w = r.width;
    this.h = r.height;
    this.top = this.ruler.offsetHeight;
    this.least = coarse() ? 28 : 20;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    if (fresh) return this.start();
    this.set(this.pps, t, 0);
    this.arrange();
  }
  /** Show the song at this size, with the moment `t` so many pixels from the left edge. */
  private set(pps: number, t: number, px: number) {
    this.pps = clamp(pps, this.narrowest, this.widest);
    this.long.style.width = `${Math.ceil(this.duration * this.pps) + TAIL}px`;
    this.less.disabled = this.pps <= this.narrowest * 1.001;
    this.more.disabled = this.pps >= this.widest * 0.999;
    this.place();
    this.to(t * this.pps - px);
  }
  private to(x: number) {
    const most = Math.max(0, Math.ceil(this.duration * this.pps) + TAIL - this.w);
    this.x = clamp(x, 0, most);
    this.scroll.scrollLeft = this.x;
    this.moved(false);
  }
  private moved(byHand: boolean) {
    this.dirty = true;
    if (byHand) {
      this.glide = null;
      this.follow = this.seen;
    }
    this.onView();
  }
  /** Is the playhead in sight? */
  private get seen() {
    const px = this.t * this.pps - this.x;
    return px >= -1 && px <= this.w + 1;
  }
  /** Somebody pushes the song sideways. */
  pan(dx: number) {
    const was = this.x;
    this.to(this.x + dx);
    this.moved(true);
    return this.x !== was;
  }
  /** Put a moment into the middle of the window. */
  centre(t: number) {
    this.glide = null;
    this.to(t * this.pps - this.w / 2);
    this.follow = this.seen;
  }
  /** Make the picture larger or smaller around a point of the screen, or around the playhead. */
  zoom(f: number, clientX: number) {
    const px = clientX - this.scroll.getBoundingClientRect().left;
    const t = (this.x + px) / this.pps;
    this.glide = null;
    this.set(this.pps * f, t, px);
    this.follow = this.seen;
  }
  /** The same in one smooth step, for buttons and keys. */
  zoomBy(f: number) {
    const from = this.glide?.pps ? this.glide.pps[1] : this.pps;
    const to = clamp(from * f, this.narrowest, this.widest);
    const px = this.seen ? this.t * this.pps - this.x : this.w / 2;
    const keep: [number, number] = [(this.x + px) / this.pps, px];
    if (calm()) this.set(to, ...keep);
    else this.glide = { from: 0, to: 0, at: 0, pps: [this.pps, to], keep };
  }
  /** Pinched with two fingers: the moment that was between them stays between them. */
  pinch(pps: number, t: number, clientX: number) {
    this.glide = null;
    this.set(pps, t, clientX - this.scroll.getBoundingClientRect().left);
    this.follow = this.seen;
  }
  /** Bring a stretch of the song into sight, if it is not there already. */
  reveal(t: number, end = t) {
    const a = t * this.pps - this.x;
    const b = end * this.pps - this.x;
    if (a >= 0 && (b <= this.w || a <= this.w * 0.6)) return;
    this.sail(t * this.pps - this.w * 0.22);
  }
  /** Back to where the song is. */
  private home() {
    this.follow = true;
    this.sail(this.t * this.pps - this.w * 0.3);
  }
  private sail(x: number) {
    const most = Math.max(0, Math.ceil(this.duration * this.pps) + TAIL - this.w);
    const to = clamp(x, 0, most);
    if (calm() || !this.w) this.to(to);
    else if (Math.abs(to - this.x) > 1) this.glide = { from: this.x, to, at: 0 };
  }

  // ------------------------------------------------------------------ drawing
  /** Draw what is in the book. Only what has changed is touched, so this may be called as often as a hand moves. */
  render(picked: ReadonlySet<number> = this.lit) {
    const { book } = this;
    if (!book || !this.w) return;
    this.lit = picked;
    this.match(this.pieces, book.clips, false);
    this.match(this.ideas, book.hints || !book.begun ? book.ideas : [], true);
    for (const [id, p] of this.pieces) {
      const on = picked.has(id);
      if (on !== p.el.classList.contains('sel')) {
        p.el.classList.toggle('sel', on);
        p.el.setAttribute('aria-pressed', String(on));
      }
      p.el.classList.toggle('held', this.held.has(id));
    }
    this.el.classList.toggle('faint', book.off);
    this.arrange();
    this.dirty = true;
  }
  private lit: ReadonlySet<number> = new Set();
  private match(have: Map<number, Piece>, clips: Clip[], idea: boolean) {
    const { book } = this;
    const want = new Set(clips.map((c) => c.id));
    for (const [id, p] of have) if (!want.has(id)) {
      p.el.remove();
      have.delete(id);
    }
    for (const c of clips) {
      let p = have.get(c.id);
      if (p && p.clip.row !== c.row) {
        p.el.remove();
        p = undefined;
      }
      if (p) p.show(c, book!.grid);
      else {
        have.set(c.id, (p = new Piece(c, idea, book!.grid)));
        this.rows.find((r) => r.row === c.row)!.hollow.before(p.el);
      }
      p.place(this.pps, this.narrow(c.row), book!.grid);
    }
  }
  /** In rows with one thing at a time a short one must not hide its neighbours. */
  private narrow(row: Row) {
    return alone(row) ? 9 : this.least;
  }
  private place() {
    const { book } = this;
    if (!book) return;
    for (const list of [this.pieces, this.ideas]) for (const p of list.values()) p.place(this.pps, this.narrow(p.clip.row), book.grid);
    this.arrange();
    this.dirty = true;
  }
  /** Share out the height: rows in which things lie on top of each other get more of it. */
  private arrange() {
    if (!this.h) return;
    for (const r of this.rows) {
      const span = (p: Piece) => ({ p, x: p.x, w: p.w, lane: 0, of: 1 });
      const own = [...this.pieces.values()].filter((p) => p.clip.row === r.row).map(span);
      const ideas = [...this.ideas.values()].filter((p) => p.clip.row === r.row).map(span);
      const byStart = (a: Span & { p: Piece }, b: Span & { p: Piece }) => a.x - b.x || a.p.clip.id - b.p.clip.id;
      const list = [...own.filter((s) => !this.held.has(s.p.clip.id)).sort(byStart), ...own.filter((s) => this.held.has(s.p.clip.id)).sort(byStart), ...ideas.sort(byStart)];
      if (r.hollow.hidden !== list.length > 0) r.hollow.hidden = list.length > 0;
      r.lanes = alone(r.row) ? 1 : spread(list, LANES);
      this.strips.set(r.row, list);
    }
    const all = this.h - this.top;
    const sum = this.rows.reduce((s, r) => s + TALL[r.row] * GROWS[r.lanes], 0);
    const one = (all / sum) * 1.08 - 5;
    let y = this.top;
    let k = 0;
    for (const r of this.rows) {
      k += (TALL[r.row] * GROWS[r.lanes]) / sum;
      const end = Math.round(this.top + all * k);
      if (r.top !== y || r.tall !== end - y) {
        r.top = y;
        r.tall = end - y;
        for (const el of [r.el, r.name]) {
          el.style.top = `${y}px`;
          el.style.height = `${r.tall}px`;
        }
      }
      const pad = r.tall > 28 ? 3 : 2;
      const room = r.tall - 1 - 2 * pad;
      for (const s of this.strips.get(r.row)!) {
        const each = (room - 1.5 * (s.of - 1)) / s.of;
        // Alone in a high row it need not be higher than in the others.
        s.p.lay(pad + s.lane * (each + 1.5), s.of > 1 ? each : Math.min(each, one));
      }
      y = end;
    }
  }
  private readonly strips = new Map<Row, (Span & { p: Piece })[]>();
  /** Put the pieces into the order of the song, for keyboards and screen readers. Not while something is in the hand. */
  sort() {
    const at = document.activeElement as HTMLElement | null;
    for (const r of this.rows) {
      const list = [...this.pieces.values(), ...this.ideas.values()].filter((p) => p.clip.row === r.row).sort((a, b) => a.clip.t - b.clip.t || a.clip.id - b.clip.id);
      let before: Element | null = r.hollow;
      for (const p of list.reverse()) {
        if (p.el.nextElementSibling !== before) r.el.insertBefore(p.el, before);
        before = p.el;
      }
    }
    if (at && at !== document.activeElement && this.el.contains(at)) at.focus({ preventScroll: true });
  }
  /** These have just been stuck on. */
  stick(ids: Iterable<number>) {
    for (const id of ids) {
      const el = this.pieces.get(id)?.el;
      if (!el) continue;
      el.classList.remove('new');
      void el.offsetWidth;
      el.classList.add('new');
      setTimeout(() => el.classList.remove('new'), 400);
    }
  }
  /** Say where something will lie: a line through all rows, and a tag with the place. `null` takes it away. */
  point(t: number | null, text = '') {
    this.mark.hidden = t === null;
    if (t === null) return;
    const x = t * this.pps;
    this.mark.style.transform = `translateX(${Math.round(x)}px)`;
    if (this.words.data !== text) this.words.data = text;
    // The tag stays inside the window.
    let wide = this.wide.get(text.length);
    if (!wide) this.wide.set(text.length, (wide = this.tag.offsetWidth));
    this.tag.style.transform = `translateX(${clamp(-wide / 2, this.x - x + 4, Math.max(this.x - x + 4, this.x + this.w - x - wide - 4))}px)`;
  }
  /** The rectangle somebody draws around several clips. */
  frame(x0: number, y0: number, x1: number, y1: number): void;
  frame(none: null): void;
  frame(x0: number | null, y0 = 0, x1 = 0, y1 = 0) {
    this.band.hidden = x0 === null;
    if (x0 === null) return;
    const r = this.scroll.getBoundingClientRect();
    Object.assign(this.band.style, { left: `${Math.min(x0, x1) - r.left + this.x}px`, top: `${Math.min(y0, y1) - r.top}px`, width: `${Math.abs(x1 - x0)}px`, height: `${Math.abs(y1 - y0)}px` });
  }
  /** The colours of the stage have changed. */
  repaint() {
    this.dirty = true;
  }

  /** Every frame. `still` keeps the window where it is because something is in the hand. */
  tick(dt: number, t: number, playing: boolean, still: boolean) {
    const { book } = this;
    if (!book || !this.w) return;
    const jumped = Math.abs(t - this.t) > (playing ? 0.5 : 0.01);
    this.t = t;
    const g = this.glide;
    if (g) {
      g.at = Math.min(1, g.at + dt / (g.pps ? 0.2 : 0.42));
      const k = g.at * g.at * (3 - 2 * g.at);
      if (g.pps) this.set(g.pps[0] * (g.pps[1] / g.pps[0]) ** k, ...g.keep!);
      else this.to(g.from + (g.to - g.from) * k);
      if (g.at >= 1) this.glide = null;
      this.dirty = true;
    } else if (!still) {
      const px = t * this.pps - this.x;
      if (jumped && !this.seen) {
        this.follow = true;
        this.sail(t * this.pps - this.w * 0.3);
      } else if (playing && this.follow && (px > this.w * 0.88 || px < 0)) this.sail(t * this.pps - this.w * 0.12);
      else if (this.seen) this.follow = true;
    }
    const at = Math.round(t * this.pps * 4) / 4;
    if (at !== this.spot) {
      this.spot = at;
      this.line.style.transform = `translateX(${at}px)`;
    }
    const off = !this.glide && !this.seen && !still;
    if (this.there.hidden === off) this.there.hidden = !off;
    if (off) this.there.classList.toggle('left', t * this.pps < this.x);
    // Nobody needs to hear this more than a few times a second.
    const said = Math.floor(t * 4);
    if (said !== this.aria) {
      this.aria = said;
      this.ruler.setAttribute('aria-valuenow', String(Math.round(t)));
      this.ruler.setAttribute('aria-valuetext', `${clockText(t)}, ${barText(book.grid, t)}`);
    }
    if (!this.dirty) return;
    this.dirty = false;
    if (!this.glide) for (const list of [this.pieces, this.ideas]) for (const p of list.values()) p.reach(this.x, this.x + this.w);
    const c = this.canvas.getContext('2d')!;
    const k = this.canvas.width / this.w;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    this.signs = drawRuler(c, { grid: book.grid, pps: this.pps, from: this.x / this.pps, w: this.w, h: this.h, top: this.top, tint: this.tint });
  }
}
