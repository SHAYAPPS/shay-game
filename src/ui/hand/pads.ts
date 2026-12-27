import type { Item } from '../../show/catalogue';
import { h } from '../dom';
import { picture, tintPaint } from '../studio/pics';
import { cap } from './keys';

export interface PadStyle {
  /** The key on the keyboard. */
  code?: string;
  /** Only on while it is held. */
  flash?: boolean;
  /** What is written on it, when it is not the usual name. */
  name?: string;
  /** Looks carry a picture, colours are a swatch, everything else is a plain key with a lamp. */
  face?: 'picture' | 'swatch' | 'plain';
}
/** How a pad is lit. */
export interface Lamp {
  on: boolean;
  /** A finger is on it. */
  down: boolean;
  /** Something held has pushed it aside; it comes back. */
  waits: boolean;
  /** The show underneath is doing this by itself. */
  self: boolean;
}

/** A picture that covers a key of any shape without being squashed. */
export const face = (...pic: Node[]) => h('span', { class: 'face' }, h('span', { class: 'cover' }, ...pic));

/** One key of the desk. */
export class Pad {
  readonly el: HTMLButtonElement;
  readonly flash: boolean;
  private readonly kbd: HTMLElement | null;
  private lit = '';

  constructor(readonly item: Item, private readonly style: PadStyle = {}) {
    const { code, face: look = 'plain', name = item.name } = style;
    this.flash = !!style.flash;
    this.kbd = code ? h('kbd', { 'aria-hidden': 'true' }, cap(code)) : null;
    // "Laser" goes without saying where all the lasers are.
    const [, kind, rest] = /^(Laser )?(.+)$/.exec(name)!;
    const words = h('b', null, kind ? h('i', null, kind) : null, h('span', null, rest));
    this.el = h(
      'button',
      { type: 'button', class: `hk ${look}`, style: { '--led': item.led }, 'data-what': item.what, 'aria-label': name, 'aria-pressed': this.flash || item.row === 'fx' ? null : 'false' },
      look === 'picture' ? face(picture(item.row, item.what)) : look === 'swatch' ? h('span', { class: 'face', style: { background: tintPaint(item.what) } }) : null,
      h('u', { 'aria-hidden': 'true' }),
      look === 'swatch' ? null : words,
      this.kbd,
    );
    this.print();
  }
  /** Write the letters of the keyboard on it. */
  print() {
    const { code } = this.style;
    const { note, name } = this.item;
    const key = code ? cap(code) : '';
    if (this.kbd) this.kbd.textContent = key;
    if (key) this.el.setAttribute('aria-keyshortcuts', key);
    this.el.title = `${this.item.row === 'tint' ? name : note}${key ? ` (${key})` : ''}`;
  }
  light({ on, down, waits, self }: Lamp) {
    const lit = `${on ? 'on ' : ''}${down ? 'down ' : ''}${waits ? 'waits ' : ''}${self ? 'self' : ''}`;
    if (lit === this.lit) return;
    this.lit = lit;
    const c = this.el.classList;
    c.toggle('on', on);
    c.toggle('down', down);
    c.toggle('waits', waits);
    c.toggle('self', self);
    if (this.el.hasAttribute('aria-pressed')) this.el.setAttribute('aria-pressed', String(on));
  }
}
/** A place on a bank with nothing on it. */
export const blank = () => h('span', { class: 'hk blank', 'aria-hidden': 'true' });
