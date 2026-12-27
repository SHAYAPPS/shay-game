import { clamp } from '../../core/math';
import { itemOf } from '../../show/catalogue';
import { LEAST, put, stretch, without, type Clip, type Grid } from '../../show/own';
import type { Board } from './Board';
import type { Book } from './book';
import { spotText } from './words';

/** What hands on the timeline ask of the room. */
export interface Asks {
  /** The song should be here. `done` is false while the finger is still moving; `null` calls that off. */
  seek(t: number | null, done: boolean): void;
  pick(ids: number[], how: 'only' | 'toggle' | 'add'): void;
  /** Somebody has clicked a clip, at this moment of the song. */
  tapped(clip: Clip, t: number): void;
  /** A recommendation should become part of the plan. */
  take(idea: Clip): void;
  picked(): ReadonlySet<number>;
  /** The mouse rests on a recommendation, or has left it. */
  show(idea: Clip | null): void;
  /** The other mouse button on a clip. */
  menu(id: number, x: number, y: number): void;
  say(text: string): void;
}

/** How far a pointer may slip before it is meant as a movement. */
const SLIP = { mouse: 4, pen: 5, touch: 9 } as Record<string, number>;
const HOLD = 360;

type Act =
  | { is: 'press'; on: 'piece' | 'grip' | 'idea' | 'empty'; id: number; edge: 't' | 'end'; more: boolean; late: number }
  | { is: 'pan'; last: number; v: number; at: number }
  | { is: 'pinch'; t: number; gap: number; pps: number }
  | { is: 'scrub'; name: number | null }
  | { is: 'move'; grab: Clip; ids: number[]; off: number; at: number }
  | { is: 'stretch'; grab: Clip; edge: 't' | 'end'; off: number; at: number }
  | { is: 'band'; from: number; had: number[] };

/** One bang of fire lasts as long as it lasts; everything else is measured in beats. */
export const isBang = (grid: Grid, c: Clip) => !!itemOf(c.row, c.what)?.shot && c.end - c.t < grid.beatLen * 1.5;

/**
 * Take clips to another place in the song. The one in the hand goes to `t`, the others keep their distance to it in
 * beats. What lies in the way makes room.
 */
export function carryTo(grid: Grid, clips: Clip[], ids: number[], grab: Clip, t: number): Clip[] {
  const D = grid.map.duration;
  const some = clips.filter((c) => ids.includes(c.id));
  const first = Math.min(...some.map((c) => grid.beat(c.t)));
  const last = Math.max(...some.map((c) => grid.beat(c.end)));
  let by = Math.max(grid.beat(t) - grid.beat(grab.t), grid.beat(0) - first);
  // At the end of the song a single one may be cut short. Several would pile up there, so they stop together.
  if (some.length > 1) by = Math.min(by, grid.beat(D) - last);
  let out = without(clips, ids);
  // The highest number first: what is cut off a neighbour gets a number above all that are still to come.
  for (const c of some.sort((a, b) => b.id - a.id)) {
    const at = clamp(grid.time(grid.beat(c.t) + by), 0, D - LEAST);
    out = put(out, { ...c, t: at, end: Math.min(D, isBang(grid, c) ? at + c.end - c.t : Math.max(at + LEAST, grid.time(grid.beat(c.end) + by))) });
  }
  return out;
}

/** Mouse, pen and fingers on the timeline: look around, pinch, scrub, pick, move and stretch. */
export class Hands {
  private readonly down = new Map<number, { x: number; y: number; x0: number; y0: number; type: string }>();
  private act: Act | null = null;
  /** The pointer that does it. */
  private by = -1;
  private free = false;
  /** The song still rolls after the finger has gone, in pixels per second. */
  private roll = 0;

  constructor(private readonly board: Board, private readonly book: () => Book | null, private readonly ask: Asks) {
    const el = board.scroll;
    el.addEventListener('pointerdown', (e) => this.press(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerup', (e) => this.lift(e));
    el.addEventListener('pointercancel', (e) => {
      this.down.delete(e.pointerId);
      if (e.pointerId === this.by || !this.down.size) this.cancel();
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const p = (e.target as Element).closest<HTMLElement>('.piece:not(.idea)');
      // A long press sends the same event, but then a finger is down.
      if (p && !this.down.size) this.ask.menu(Number(p.dataset.id), e.clientX, e.clientY);
    });
    // Resting on a recommendation shows it on stage.
    let over: Element | null = null;
    const rest = (p: HTMLElement | null) => {
      if (p === over) return;
      over = p;
      this.ask.show(p ? board.idea(Number(p.dataset.id)) : null);
    };
    el.addEventListener('pointerover', (e) => rest(e.pointerType === 'mouse' && !e.buttons ? (e.target as Element).closest<HTMLElement>('.idea') : null));
    el.addEventListener('pointerleave', () => rest(null));
    // Safari tells about two fingers on a trackpad in its own way.
    let from = 1;
    el.addEventListener('gesturestart', (e) => (e.preventDefault(), (from = 1)));
    el.addEventListener('gesturechange', (e) => {
      const g = e as Event & { scale: number; clientX: number };
      g.preventDefault();
      if (this.down.size) return;
      board.zoom(g.scale / from, g.clientX);
      from = g.scale;
    });
  }

  /** The wheel moves and zooms the song wherever in the room the mouse is, but not over things that scroll by themselves. */
  turn(room: HTMLElement) {
    room.addEventListener('wheel', (e) => {
      const free = (e.target as Element).closest('.plan-cards, .plan-tabs, .plan-clip');
      if (!free || e.ctrlKey || e.metaKey) this.wheel(e);
    }, { passive: false });
  }

  /** Is something in the hand, so that the window should keep still? */
  get busy() {
    return this.act !== null && this.act.is !== 'press';
  }

  // ------------------------------------------------------------------ pointers
  private press(e: PointerEvent) {
    const book = this.book();
    if (!book || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.roll = 0;
    // The first finger of a new touch: whatever was left of an earlier one is long gone.
    if (e.isPrimary) this.down.clear();
    this.down.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, type: e.pointerType });
    this.free = e.altKey;
    if (this.down.size === 2) return this.pinch();
    if (this.down.size > 2) return;
    this.by = e.pointerId;
    this.board.scroll.setPointerCapture(e.pointerId);
    const at = e.target as HTMLElement;
    const el = at.closest<HTMLElement>('.piece');
    const id = Number(el?.dataset.id ?? -1);
    if (at.closest('.plan-ruler')) {
      // A click on the name of a part goes to its first beat; pulled along, it is a ruler like everywhere else.
      this.act = { is: 'scrub', name: this.board.partAt(e.clientX) };
      if (this.act.name === null) this.scrub(false);
      return;
    }
    // With Shift an end is as good as the middle: somebody is selecting.
    const more = e.shiftKey || e.ctrlKey || e.metaKey;
    const grip = more ? null : at.closest('.grip');
    const on = !el ? 'empty' : el.classList.contains('idea') ? 'idea' : grip ? 'grip' : 'piece';
    const late = e.pointerType === 'mouse' || on !== 'piece' ? 0 : window.setTimeout(() => this.lifted(id), HOLD);
    this.act = { is: 'press', on, id, edge: grip?.classList.contains('a') ? 't' : 'end', more, late };
  }
  /** One end of a clip is being pulled. */
  private pull(id: number, edge: 't' | 'end', x0: number) {
    const c = this.book()?.kept.find((q) => q.id === id);
    if (!c) return void (this.act = null);
    if (!this.ask.picked().has(id)) this.ask.pick([id], 'only');
    // A short bang is drawn wider than it is: what counts is the edge that can be seen.
    const drawn = edge === 't' ? c.t : Math.max(c.end, c.t + this.board.piece(id)!.w / this.board.pps);
    this.act = { is: 'stretch', grab: c, edge, off: this.board.timeAt(x0) - drawn, at: c[edge] };
    this.board.held = new Set([id]);
    document.body.classList.add('plan-pulling');
  }
  /** A finger has rested on a clip: now it comes along. */
  private lifted(id: number) {
    const p = this.down.get(this.by);
    if (!p || this.act?.is !== 'press') return;
    navigator.vibrate?.(8);
    if (!this.ask.picked().has(id)) this.ask.pick([id], 'only');
    this.grab(id, p.x0);
  }
  private grab(id: number, x0: number) {
    const c = this.book()?.kept.find((q) => q.id === id);
    if (!c) return void (this.act = null);
    const had = this.ask.picked();
    const ids = had.has(id) ? [...had] : [id];
    if (!had.has(id)) this.ask.pick([id], 'only');
    this.act = { is: 'move', grab: c, ids, off: this.board.timeAt(x0) - c.t, at: c.t };
    this.board.held = new Set(ids);
    document.body.classList.add('plan-moving');
  }

  private move(e: PointerEvent) {
    const p = this.down.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    this.free = e.altKey;
    const { act } = this;
    if (!act || (e.pointerId !== this.by && act.is !== 'pinch')) return;
    if (act.is === 'press') {
      if (Math.hypot(p.x - p.x0, p.y - p.y0) < (SLIP[p.type] ?? 6)) return;
      clearTimeout(act.late);
      const mine = act.on === 'piece' && (p.type === 'mouse' || this.ask.picked().has(act.id));
      if (act.on === 'grip') this.pull(act.id, act.edge, p.x0);
      else if (mine) this.grab(act.id, p.x0);
      else if (p.type === 'mouse') this.act = { is: 'band', from: this.board.timeAt(p.x0), had: act.more ? [...this.ask.picked()] : [] };
      else this.act = { is: 'pan', last: p.x, v: 0, at: performance.now() };
      return;
    }
    if (act.is === 'pan') {
      const now = performance.now();
      const dx = p.x - act.last;
      const ms = Math.max(1, now - act.at);
      act.v += ((dx / ms) * 1000 - act.v) * Math.min(1, ms / 60);
      act.last = p.x;
      act.at = now;
      this.board.pan(-dx);
    } else if (act.is === 'pinch') this.squeeze(act);
    else if (act.is === 'scrub' && Math.abs(p.x - p.x0) > 4) act.name = null;
    // Everything else follows once a frame, see `tick`.
  }

  private lift(e: PointerEvent) {
    const p = this.down.get(e.pointerId);
    this.down.delete(e.pointerId);
    const { act } = this;
    if (!p || !act) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (act.is === 'pinch') {
      // One finger stays: go on moving the song with it.
      const [id, rest] = [...this.down][0] ?? [];
      this.act = rest ? { is: 'pan', last: rest.x, v: 0, at: performance.now() } : null;
      this.by = id ?? -1;
      return;
    }
    if (e.pointerId !== this.by) return;
    if (act.is === 'move' || act.is === 'stretch' || act.is === 'scrub') {
      this.down.set(e.pointerId, p);
      this.follow();
      this.down.delete(e.pointerId);
    }
    this.end();
    const book = this.book()!;
    switch (act.is) {
      case 'press': {
        clearTimeout(act.late);
        const t = this.board.timeAt(p.x);
        if (act.on === 'idea') {
          const c = this.board.idea(act.id);
          if (c) this.ask.take(c);
        } else if (act.on === 'piece' || act.on === 'grip') {
          const c = book.kept.find((q) => q.id === act.id);
          if (!c) break;
          this.ask.pick([act.id], act.more ? 'toggle' : 'only');
          if (!act.more) this.ask.tapped(c, t);
        } else {
          if (!act.more) this.ask.pick([], 'only');
          this.ask.seek(clamp(book.grid.snap(t, this.free ? 'off' : 'beat'), 0, book.map.duration), true);
        }
        break;
      }
      case 'pan':
        if (performance.now() - act.at < 60) this.roll = -clamp(act.v, -5000, 5000);
        break;
      case 'scrub':
        if (act.name !== null) this.ask.seek(act.name, true);
        else this.scrub(true, p.x);
        break;
      case 'move':
      case 'stretch': {
        const c = book.clips.find((q) => q.id === act.grab.id);
        book.keep(book.clips);
        if (!c || act.at === (act.is === 'move' ? act.grab.t : act.grab[act.edge])) break;
        this.ask.say(`Now at ${spotText(book.grid, act.is === 'move' ? c.t : c[act.edge])}`);
        if (act.is === 'move') this.ask.tapped(c, c.t);
      }
    }
  }
  /** Nothing is in the hand any more. */
  private end() {
    this.act = null;
    this.by = -1;
    this.board.held = new Set();
    this.board.point(null);
    this.board.frame(null);
    document.body.classList.remove('plan-moving', 'plan-pulling');
  }
  /** Put everything back. Returns whether there was something. */
  cancel(): boolean {
    const { act } = this;
    if (act?.is === 'press') clearTimeout(act.late);
    this.roll = 0;
    if (!act) return false;
    this.end();
    if (act.is === 'scrub') this.ask.seek(null, true);
    this.book()?.draft(null);
    return act.is !== 'press';
  }

  // ------------------------------------------------------------------ two fingers and the wheel
  private pinch() {
    const { act } = this;
    if (act?.is === 'press') clearTimeout(act.late);
    if (act && act.is !== 'press' && act.is !== 'pan') this.cancel();
    const [a, b] = [...this.down.values()];
    this.act = { is: 'pinch', t: this.board.timeAt((a.x + b.x) / 2), gap: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)), pps: this.board.pps };
  }
  private squeeze(act: Act & { is: 'pinch' }) {
    const [a, b] = [...this.down.values()];
    if (b) this.board.pinch((act.pps * Math.max(24, Math.hypot(a.x - b.x, a.y - b.y))) / act.gap, act.t, (a.x + b.x) / 2);
  }
  private wheel(e: WheelEvent) {
    e.preventDefault();
    this.roll = 0;
    const k = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 300 : 1;
    const r = this.board.scroll.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) this.board.zoom(Math.exp(-clamp(e.deltaY * k, -60, 60) * 0.0075), clamp(e.clientX, r.left, r.right));
    else this.board.pan((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * k);
  }

  // ------------------------------------------------------------------ once a frame
  tick(dt: number) {
    if (this.roll) {
      this.roll *= Math.exp(-dt / 0.33);
      if (Math.abs(this.roll) < 12 || !this.board.pan(this.roll * dt)) this.roll = 0;
    }
    this.follow(dt);
  }
  /** The thing in the hand goes where the pointer is. */
  private follow(dt = 0) {
    const { act, board } = this;
    const book = this.book();
    const p = this.down.get(this.by);
    if (!act || !book || !p) return;
    if (act.is === 'scrub') return act.name === null ? this.scrub(false) : undefined;
    if (act.is !== 'move' && act.is !== 'stretch' && act.is !== 'band') return;
    // Close to the edges the song comes along.
    if (dt) {
      const push = board.push(p.x);
      if (push) board.pan(push * dt);
    }
    if (act.is === 'band') {
      const x0 = p.x + (act.from - board.timeAt(p.x)) * board.pps;
      board.frame(x0, p.y0, p.x, p.y);
      this.ask.pick([...act.had, ...board.within(x0, p.y0, p.x, p.y)], 'add');
      return;
    }
    const { grid } = book;
    if (act.is === 'move') {
      const t = this.near(grid, board.timeAt(p.x) - act.off, act.grab.t);
      if (t === act.at) return;
      act.at = t;
      const next = t === act.grab.t ? book.kept : carryTo(grid, book.kept, act.ids, act.grab, t);
      book.draft(next);
      const c = next.find((q) => q.id === act.grab.id)!;
      board.point(c.t, spotText(grid, c.t));
      return;
    }
    // Something short grows by beats, also where the song is seen from far away.
    const short = act.grab.end - act.grab.t < grid.barLen * 1.1;
    const unit = this.free ? 'off' : short && board.unit === 'bar' ? 'beat' : board.unit;
    const t = grid.snap(board.timeAt(p.x) - act.off, unit);
    if (t === act.at) return;
    act.at = t;
    book.draft(stretch(book.kept, act.grab.id, act.edge, t, book.map.duration));
    const c = book.clips.find((q) => q.id === act.grab.id)!;
    board.point(c[act.edge], spotText(grid, c[act.edge]));
  }
  /** The nearest good place: on the lines, or as far beside them as it lay before. */
  private near(grid: Grid, t: number, from: number): number {
    const D = grid.map.duration;
    if (this.free) return clamp(t, 0, D);
    const { unit } = this.board;
    const on = grid.snap(t, unit);
    const off = grid.beat(from) - grid.beat(grid.snap(from, unit));
    if (Math.abs(off) < 0.02) return on;
    const beside = clamp(grid.time(grid.beat(grid.snap(grid.time(grid.beat(t) - off), unit)) + off), 0, D);
    // Exactly where it was, and not a hair beside it.
    const there = Math.abs(beside - from) < 0.002 ? from : beside;
    return Math.abs(there - t) < Math.abs(on - t) ? there : on;
  }
  private scrub(done: boolean, x = this.down.get(this.by)?.x) {
    const book = this.book();
    if (!book || x === undefined) return;
    const t = book.grid.snap(this.board.timeAt(x), this.free ? 'off' : 'beat');
    this.ask.seek(t, done);
  }
}
