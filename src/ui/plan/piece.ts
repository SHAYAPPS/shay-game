import { itemOf, WORDS } from '../../show/catalogue';
import { tintNamed } from '../../show/direct';
import type { Clip, Grid } from '../../show/own';
import { css, readable } from '../colour';
import { h } from '../dom';
import { picture } from '../studio/pics';
import type { Book } from './book';
import { sign } from './glyphs';
import { hasPower, spanText, startOf } from './words';

/** Every tenth of a pixel is enough, and spares the browser work. */
const px = (v: number) => `${Math.round(v * 10) / 10}px`;

/**
 * The three colours of a tint as tape. All of them are on at once and nothing changes over time, so they lie beside each
 * other over the whole length: the first one is the tape itself, the others are two stripes along its lower edge.
 */
function stripes(what: string, c?: Clip['c']): string {
  const [a, b, d] = tintNamed(what, c).c.map((q) => css(readable(q, 0.12)));
  return `linear-gradient(to top, ${d} 0 15%, ${b} 15% 30%, ${a} 30%)`;
}

/** One clip on the timeline: a piece of tape with its name on it. It touches the page only where the clip has changed. */
export class Piece {
  readonly el: HTMLElement;
  clip!: Clip;
  /** Left edge and width as they are drawn. */
  x = NaN;
  w = NaN;
  private y = NaN;
  private tall = NaN;
  private step = NaN;
  private readonly tape = h('div', { class: 'tape' });
  private readonly tag = h('div', { class: 'tag' });
  private readonly name = h('b', { dir: 'auto' });
  private readonly share = h('small', null);

  constructor(clip: Clip, readonly idea: boolean, book: Book) {
    this.tape.append(this.tag);
    this.el = h('div', { class: idea ? 'piece idea' : 'piece', role: 'button', tabindex: '0', 'data-id': clip.id, 'data-row': clip.row }, this.tape, idea ? null : [h('i', { class: 'grip a' }), h('i', { class: 'grip b' })]);
    this.show(clip, book);
  }

  /** The same clip in another state. */
  show(clip: Clip, book: Book) {
    const was = this.clip as Clip | undefined;
    if (was === clip) return;
    this.clip = clip;
    if (!was || was.what !== clip.what || was.c !== clip.c) this.dress();
    const name = book.name(clip);
    if (!was || this.name.textContent !== name) {
      this.name.textContent = name;
      // Nobody has given these a name, so they only show one when they are selected.
      this.el.classList.toggle('nameless', book.ofSong(clip));
    }
    if (!was || was.power !== clip.power) this.share.textContent = (clip.power ?? 1) < 0.995 && hasPower(clip) ? `${Math.round(100 * clip.power!)}%` : '';
    const span = spanText(book.grid, clip);
    const text = `${name}, ${span[0].toLowerCase()}${span.slice(1)}`;
    this.el.setAttribute('aria-label', this.idea ? `Recommended: ${text}. Use it` : text);
    this.el.title = this.idea ? `${text}\nRecommended. Click to use it` : text;
  }
  private dress() {
    const { row, what, c } = this.clip;
    const s = this.el.style;
    s.setProperty('--led', itemOf(row, what)?.led ?? '#f6f4ef');
    if (row === 'tint') s.setProperty('--paint', stripes(what, c));
    this.tag.replaceChildren(
      ...(row === 'look' || (row === 'wall' && what !== WORDS) ? [h('span', { class: 'thumb' }, picture(row, what))] : row === 'flash' || row === 'fx' ? [sign(what)] : []),
      this.name,
      this.share,
    );
  }

  /** Put it where its time is. `least` keeps one bang wide enough to be seen and grabbed. */
  place(pps: number, least: number, grid: Grid) {
    const { clip, el } = this;
    const x = clip.t * pps;
    const w = Math.max(least, (clip.end - clip.t) * pps - 1);
    if (x !== this.x) el.style.left = px((this.x = x));
    if (w !== this.w) {
      el.style.width = px((this.w = w));
      // Too narrow for a name: then the picture or the sign has the piece for itself.
      el.classList.toggle('slim', w < (clip.row === 'tint' ? 40 : clip.row === 'flash' || clip.row === 'fx' ? 62 : 92));
      el.classList.toggle('short', w < 104);
      el.classList.toggle('least', w === least);
    }
    // A mark for every bang of a row of them, and a soft edge as long as the lights take to come up.
    const shot = clip.row === 'fx' ? itemOf('fx', clip.what)?.shot : undefined;
    const every = shot && clip.end - clip.t > Math.max(shot.seconds, grid.beatLen) * 1.25 ? ((clip.every ?? shot.every) === 'bar' ? grid.barLen : grid.beatLen) : clip.row === 'look' ? startOf(clip) * grid.beatLen : 0;
    const step = every * pps;
    if (step === this.step) return;
    this.step = step;
    el.classList.toggle('many', step > 0 && shot !== undefined);
    el.classList.toggle('eases', step > 0 && !shot);
    el.style.setProperty('--step', px(step));
  }
  /** Only what is in sight can be reached with the tab key, or it would take ages to get past a whole song. */
  reach(from: number, to: number) {
    const tab = this.x < to - 8 && this.x + this.w > from + 8 ? 0 : -1;
    if (this.el.tabIndex !== tab) this.el.tabIndex = tab;
  }
  /** Which strip of its row it lies on. */
  lay(y: number, tall: number) {
    if (y !== this.y) this.el.style.top = px((this.y = y));
    if (tall === this.tall) return;
    this.el.style.height = px((this.tall = tall));
    this.el.style.setProperty('--tall', px(tall));
    // Lower than this no name can be read: then its sign has to do.
    this.el.classList.toggle('flat', tall < 14);
  }
}

/** Something that takes up room in a row: its lane, and how many lanes there are where it lies. */
export interface Span {
  x: number;
  w: number;
  lane: number;
  of: number;
}
const apart = (a: Span, b: Span) => a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5;
/**
 * Spread things that would cover each other over lanes. Those that come first in the list keep the upper ones, so what
 * is in the hand should come last. Whatever lies alone has the whole height for itself. Returns the most lanes there
 * are anywhere.
 */
export function spread(list: Span[], most: number): number {
  const lanes: Span[][] = [[]];
  for (const s of list) {
    const free = lanes.findIndex((l) => l.every((q) => apart(q, s)));
    if (free >= 0) s.lane = free;
    else if (lanes.length < most) s.lane = lanes.push([]) - 1;
    // No room at all: cover the one that starts furthest away, so that something of both can be seen.
    else s.lane = lanes.map((l, i) => [Math.min(...l.map((q) => (apart(q, s) ? 1e9 : Math.abs(q.x - s.x)))), i]).sort((a, b) => b[0] - a[0])[0][1];
    lanes[s.lane].push(s);
  }
  // Things that touch each other, directly or through others, share the height among them.
  let group: Span[] = [];
  let end = -1;
  let top = 1;
  const close = () => {
    const of = Math.max(...group.map((s) => s.lane)) + 1;
    for (const s of group) s.of = of;
    top = Math.max(top, of);
  };
  for (const s of [...list].sort((a, b) => a.x - b.x)) {
    if (group.length && s.x >= end - 0.5) {
      close();
      group = [];
    }
    group.push(s);
    end = group.length === 1 ? s.x + s.w : Math.max(end, s.x + s.w);
  }
  if (group.length) close();
  return top;
}
