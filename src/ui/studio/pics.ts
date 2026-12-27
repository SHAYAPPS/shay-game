import type { Row } from '../../show/catalogue';
import { itemOf } from '../../show/catalogue';
import { tintNamed } from '../../show/direct';
import { MOMENTS } from '../../show/moments';
import type { Clip } from '../../show/own';
import { css, readable } from '../colour';
import { h } from '../dom';
import { SHEETS } from './sheets';

/** The colours of a tint as a CSS background. */
export const tintPaint = (what: string, c?: Clip['c']) => {
  const [a, b, d] = tintNamed(what, c).c.map((q) => css(readable(q, 0.12)));
  return `linear-gradient(100deg, ${a} 0 42%, ${b} 58% 74%, ${d} 88%)`;
};

/** The size of one picture on a sheet, and how much of its edge is left out so that its neighbours never show. */
const [W, H, TRIM] = [240, 135, 2];
/**
 * One picture from a sheet, large enough to cover the box around it: what does not fit is cut off, nothing is stretched.
 * The browser fetches a sheet when something from it is on the page for the first time; until then, or if that fails,
 * whatever lies underneath can be seen.
 */
function cut(sheet: string, name: string): HTMLElement | null {
  const s = SHEETS[sheet];
  const i = s ? s.names.indexOf(name) : -1;
  if (!s || i < 0) return null;
  const [wide, high] = [W - 2 * TRIM, H - 2 * TRIM];
  const [all, tall] = [W * s.cols, H * s.rows];
  const pc = (v: number) => `${(v * 100).toFixed(3)}%`;
  const at = `${pc(((i % s.cols) * W + TRIM) / (all - wide))} ${pc((Math.floor(i / s.cols) * H + TRIM) / (tall - high))}`;
  return h('span', {
    // A pixel more all around hides uneven edges. Browsers that cannot measure the box fill it as it is.
    style: {
      display: 'block', position: 'absolute', left: '50%', top: '50%', 'min-width': '100%', 'min-height': '100%', width: 'calc(max(100cqw, 177.78cqh) + 2px)', height: 'calc(max(100cqh, 56.25cqw) + 2px)', translate: '-50% -50%',
      background: `url("pics/${s.file}") ${at} / ${pc(all / wide)} ${pc(tall / high)} no-repeat`,
    },
  });
}
const card = (background: string, inside: HTMLElement | null = null) =>
  h('span', { class: 'pic', 'aria-hidden': 'true', style: { display: 'block', width: '100%', height: '100%', contain: 'strict', 'container-type': 'size', background } }, inside);
/** Ends a pixel early: at uneven sizes it would shine through at the edge of the picture that lies on it. */
const glow = (led = '#888') => `radial-gradient(120% 90% at 50% 100%, ${led}, #1a1918 75%) 0 0 / calc(100% - 1px) calc(100% - 1px) no-repeat #1a1918`;

/** Which sheet a row is on. Colours are painted. */
const SHEET: Partial<Record<Row, string>> = { look: 'look', flash: 'fx', fx: 'fx', wall: 'wall' };
/** A picture of what something from the catalogue looks like on stage. It fills the box it is put in, whatever its shape. */
export function picture(row: Row, what: string, c?: Clip['c']): HTMLElement {
  if (row === 'tint') return card(tintPaint(what, c));
  return card(glow(itemOf(row, what)?.led), cut(SHEET[row]!, what));
}
/** The same for a moment, at its best second. */
export const momentPicture = (id: string): HTMLElement => card(glow(MOMENTS.find((m) => m.id === id)?.led), cut('moment', id));
