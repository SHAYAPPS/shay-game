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
 * One picture from a sheet as a layer of a CSS background, at any size. The browser fetches a sheet when something from
 * it is on the page for the first time; until then, or if that fails, whatever lies underneath can be seen.
 */
function cut(sheet: string, name: string): string {
  const s = SHEETS[sheet];
  const i = s ? s.names.indexOf(name) : -1;
  if (!s || i < 0) return '';
  const [w, h] = [W - 2 * TRIM, H - 2 * TRIM];
  const [all, tall] = [W * s.cols, H * s.rows];
  const pc = (v: number) => `${(v * 100).toFixed(3)}%`;
  return `url("pics/${s.file}") ${pc(((i % s.cols) * W + TRIM) / (all - w))} ${pc((Math.floor(i / s.cols) * H + TRIM) / (tall - h))} / ${pc(all / w)} ${pc(tall / h)} no-repeat, `;
}
const card = (background: string) => h('span', { class: 'pic', 'aria-hidden': 'true', style: { display: 'block', width: '100%', height: '100%', background } });
/** Ends a pixel early: at uneven sizes it would shine through below the picture that lies on it. */
const glow = (led: string) => `radial-gradient(120% 90% at 50% 100%, ${led}, #1a1918 75%) 0 0 / calc(100% - 1px) calc(100% - 1px) no-repeat #1a1918`;

/** Which sheet a row is on. Colours are painted. */
const SHEET: Partial<Record<Row, string>> = { look: 'look', flash: 'fx', fx: 'fx', wall: 'wall' };
/** A picture of what something from the catalogue looks like on stage. It fills the box it is put in, which should be 16:9. */
export function picture(row: Row, what: string, c?: Clip['c']): HTMLElement {
  if (row === 'tint') return card(tintPaint(what, c));
  return card(cut(SHEET[row]!, what) + glow(itemOf(row, what)?.led ?? '#888'));
}
/** The same for a moment, at its best second. */
export const momentPicture = (id: string): HTMLElement => card(cut('moment', id) + glow(MOMENTS.find((m) => m.id === id)?.led ?? '#888'));
