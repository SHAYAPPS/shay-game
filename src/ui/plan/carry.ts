import type { Row } from '../../show/catalogue';
import type { Clip } from '../../show/own';
import { h } from '../dom';
import type { Board } from './Board';
import type { Book } from './book';
import { spotText } from './words';

/** A plan with something new in it: `fresh` are the numbers of the new clips. */
export interface Laid {
  clips: Clip[];
  fresh: number[];
}
/** Something from the shelf that can be put into a plan. */
export interface Load {
  name: string;
  note: string;
  /** The colour of its tape. */
  led: string;
  /** The rows it will lie in. */
  rows: Row[];
  /** What it looks like. */
  face(): HTMLElement;
  /** Put it into a plan, from this moment on. */
  lay(clips: Clip[], t: number): Laid;
  /** Show it on the real stage, until it is taken away again. */
  show(): void;
  /** Where the crew would put it, and how exactly. */
  best?: { t: number; lay(clips: Clip[]): Laid };
}

/** How far a card is pulled before it comes off the shelf, and how long a finger has to rest on it instead. */
const PULL = 6;
const HOLD = 340;

/** Carries a card from the shelf to the timeline, with the mouse or with a finger. */
export class Carry {
  private load: Load | null = null;
  private readonly ghost = h('div', { class: 'plan-ghost', 'aria-hidden': 'true' });
  private x = 0;
  private y = 0;
  private free = false;
  /** Where it would lie now; not a number while it is somewhere else. */
  private at = NaN;
  private laid: Laid = { clips: [], fresh: [] };
  private off: () => void = () => {};
  /** A click right after carrying belongs to it. */
  just = false;

  constructor(
    private readonly board: Board,
    private readonly book: () => Book | null,
    /** Let go over the timeline: these are the new clips. */
    private readonly landed: (load: Load, fresh: number[]) => void,
    /** Started or stopped, for whatever has to wait meanwhile. */
    private readonly on: (yes: boolean) => void,
  ) {}
  get busy() {
    return this.load !== null;
  }

  /**
   * A finger or the mouse has gone down on a card. It becomes a drag when it is pulled away; along the shelf a finger
   * scrolls instead. `side` says that the shelf runs from top to bottom, beside the timeline.
   */
  press(e: PointerEvent, card: HTMLElement, load: Load, side: () => boolean) {
    if (e.button || this.load) return;
    const touch = e.pointerType !== 'mouse';
    const [x0, y0] = [e.clientX, e.clientY];
    let going = false;
    const go = () => {
      if (going) return;
      going = true;
      clearTimeout(rest);
      // Also when the mouse is let go outside of the window, that is heard here.
      if (!touch) card.setPointerCapture(e.pointerId);
      window.addEventListener('pointerup', after, true);
      window.addEventListener('pointercancel', after, true);
      this.begin(load, card, touch);
    };
    // The click that comes with letting go belongs to the carrying, also when that was called off before.
    const after = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      window.removeEventListener('pointerup', after, true);
      window.removeEventListener('pointercancel', after, true);
      this.just = true;
      setTimeout(() => (this.just = false), 60);
    };
    const rest = touch
      ? window.setTimeout(() => {
          navigator.vibrate?.(8);
          go();
        }, HOLD)
      : 0;
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      this.x = m.clientX;
      this.y = m.clientY;
      this.free = m.altKey;
      if (going) return;
      const dx = Math.abs(m.clientX - x0);
      const dy = Math.abs(m.clientY - y0);
      if (!touch) return void (Math.hypot(dx, dy) > PULL && go());
      const [out, along] = side() ? [dx, dy] : [dy, dx];
      if (out > PULL + 3 && out > along) go();
      else if (along > PULL + 3) stop();
    };
    const up = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      stop();
      if (!going || !this.load) return;
      this.x = m.clientX;
      this.y = m.clientY;
      this.end(m.type === 'pointerup');
    };
    // Once it is in the hand the shelf must not scroll under it.
    const hold = (t: TouchEvent) => going && t.cancelable && t.preventDefault();
    const stop = () => {
      clearTimeout(rest);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      card.removeEventListener('touchmove', hold);
    };
    [this.x, this.y] = [x0, y0];
    this.off = stop;
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    card.addEventListener('touchmove', hold, { passive: false });
  }

  private begin(load: Load, card: HTMLElement, touch: boolean) {
    const book = this.book();
    if (!book) return;
    this.load = load;
    this.at = NaN;
    this.ghost.style.setProperty('--led', load.led);
    this.ghost.classList.toggle('touch', touch);
    this.ghost.style.width = `${Math.min(150, card.querySelector('.shot')?.getBoundingClientRect().width ?? 120)}px`;
    this.ghost.replaceChildren(h('span', { class: 'shot' }, load.face()), h('b', { dir: 'auto' }, load.name));
    document.body.append(this.ghost);
    document.body.classList.add('plan-carrying');
    this.board.aim(load.rows);
    this.on(true);
    // A finger has not shown it on stage before; the mouse has.
    if (touch) load.show();
    this.follow(0);
  }
  /** Everything stops; let go over the timeline it stays there. */
  private end(drop: boolean) {
    const { load } = this;
    const book = this.book();
    if (!load) return;
    if (drop) this.follow(0);
    this.off();
    this.load = null;
    this.ghost.remove();
    this.board.held = new Set();
    this.board.point(null);
    this.board.aim([]);
    document.body.classList.remove('plan-carrying');
    const { clips, fresh } = this.laid;
    const there = drop && Number.isFinite(this.at) && fresh.length > 0;
    if (there) book?.keep(clips);
    else book?.draft(null);
    this.on(false);
    if (there) this.landed(load, fresh);
  }
  /** Called off. Returns whether something was in the hand. */
  cancel(): boolean {
    if (!this.load) return false;
    this.end(false);
    return true;
  }

  /** Once a frame: the ghost goes with the pointer, the timeline shows where the card would lie. */
  follow(dt: number) {
    const { load, board, x, y } = this;
    const book = this.book();
    if (!load || !book) return;
    this.ghost.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    const over = board.over(x, y);
    this.ghost.classList.toggle('over', over);
    if (!over) {
      if (!Number.isFinite(this.at)) return;
      this.at = NaN;
      board.held = new Set();
      board.point(null);
      return book.draft(null);
    }
    const push = dt ? board.push(x) : 0;
    if (push) board.pan(push * dt);
    const D = book.map.duration;
    const t = Math.min(D - 0.1, book.grid.snap(board.timeAt(x), this.free ? 'off' : board.unit));
    if (t === this.at) return;
    this.at = t;
    this.laid = load.lay(book.kept, t);
    board.held = new Set(this.laid.fresh);
    book.draft(this.laid.clips);
    board.point(t, spotText(book.grid, t));
  }
}
