import { h } from '../dom';

export const num = (n: number) => Math.round(n).toLocaleString('en-US');
export const cash = (n: number) => `$${num(n)}`;
export const list = (w: string[]) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`);

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
export const dateOf = (since: number, days: number) => day.format(new Date(since + days * 864e5));

/** A number that runs up to its value, like on an old counter. */
export function runUp(el: HTMLElement, from: number, to: number, show: (n: number) => string, ms = 1100, wait = 0) {
  el.textContent = show(from);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || from === to) {
    el.textContent = show(to);
    return;
  }
  const t0 = performance.now() + wait;
  const f = () => {
    if (!el.isConnected && performance.now() > t0 + 200) return;
    const k = Math.min(1, Math.max(0, (performance.now() - t0) / ms));
    el.textContent = show(from + (to - from) * (1 - (1 - k) ** 3));
    if (k < 1) requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}

/** The biggest type that still fits a line of `width` pixels. The style sheet may shrink it further. */
export const fit = (text: string, width: number, most: number, least = 30) => ({ '--fit': `${Math.max(least, Math.min(most, width / (Math.max(3, text.length) * 0.405))).toFixed(1)}px` });
/** Room for one page at a time only: a phone held upright. */
export const narrow = () => matchMedia('(max-width: 620px), (max-width: 900px) and (orientation: portrait)').matches;

export const lines = (...p: (string | null | false | undefined)[]) => p.filter((q): q is string => !!q).map((q) => h('p', null, q));
