import { sat, type RGB } from '../core/math';

const enc = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const lum = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** A stage colour made readable on a dark page: deep blues are lifted until they can be seen. */
export function readable(c: RGB, least = 0.3): RGB {
  const m = Math.max(c[0], c[1], c[2], 1e-3);
  let o: RGB = [c[0] / m, c[1] / m, c[2] / m];
  const l = lum(o);
  if (l < least) {
    const k = (least - l) / (1 - l);
    o = o.map((v) => v + (1 - v) * k) as RGB;
  }
  return o;
}
export const css = (c: RGB, a = 1) => `rgb(${c.map((v) => Math.round(255 * enc(sat(v)))).join(' ')} / ${a})`;
/** Black or white, whichever reads better on this colour. */
export const inkOn = (c: RGB) => (lum(c) > 0.2 ? '#101012' : '#ffffff');
