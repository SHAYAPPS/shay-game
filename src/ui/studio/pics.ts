import type { Row } from '../../show/catalogue';
import { itemOf } from '../../show/catalogue';
import { tintNamed } from '../../show/direct';
import type { Clip } from '../../show/own';
import { css, readable } from '../colour';
import { h } from '../dom';

/** The colours of a tint as a CSS background. */
export const tintPaint = (what: string, c?: Clip['c']) => {
  const [a, b, d] = tintNamed(what, c).c.map((q) => css(readable(q, 0.12)));
  return `linear-gradient(100deg, ${a} 0 42%, ${b} 58% 74%, ${d} 88%)`;
};
/** A small picture of what something from the catalogue looks like on stage. It fills the box it is put in. */
export function picture(row: Row, what: string, c?: Clip['c']): HTMLElement {
  if (row === 'tint') return h('span', { class: 'pic', style: { background: tintPaint(what, c) } });
  const led = itemOf(row, what)?.led ?? '#888';
  return h('span', { class: 'pic', style: { background: `radial-gradient(120% 90% at 50% 100%, ${led}, #1a1918 75%)` } });
}
