type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, unknown>;

/** Make an element. Strings always become text, never markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'style' && typeof v === 'object') for (const [p, q] of Object.entries(v as Record<string, string>)) el.style.setProperty(p, q);
    else if (k in el && typeof v !== 'string') (el as unknown as Props)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  put(el, children);
  return el;
}
function put(el: Element, c: Child) {
  if (Array.isArray(c)) c.forEach((q) => put(el, q));
  else if (c instanceof Node) el.append(c);
  else if (c !== null && c !== undefined && c !== false) el.append(String(c));
}

const S = (d: string, fill = false) => ({ d, fill });
const ICONS = {
  play: S('M7 4.6v14.8c0 .8.9 1.3 1.6.8l11-7.4c.6-.4.6-1.2 0-1.6l-11-7.4c-.7-.5-1.6 0-1.6.8z', true),
  pause: S('M7 4h3.4v16H7zM13.6 4H17v16h-3.4z', true),
  next: S('M5 5.2v13.6c0 .8.9 1.3 1.6.8l9.4-6.6V19h2.6V5H16v6L6.6 4.4C5.9 3.9 5 4.4 5 5.2z', true),
  prev: S('M19 5.2v13.6c0 .8-.9 1.3-1.6.8L8 13V19H5.4V5H8v6l9.4-6.6c.7-.5 1.6 0 1.6.8z', true),
  shuffle: S('M3 6.5h3.2c1.6 0 3 .8 3.9 2.1l3.8 6c.9 1.3 2.3 2.1 3.9 2.1H21M3 17.5h3.2c1.4 0 2.7-.6 3.6-1.7M13.8 8.6c.9-1.3 2.4-2.1 4-2.1H21M18.5 3.8 21.2 6.5l-2.7 2.7M18.5 14l2.7 2.7-2.7 2.7'),
  repeat: S('M4 11V9.5C4 7.6 5.6 6 7.5 6H19M16.2 3.2 19 6l-2.8 2.8M20 13v1.5c0 1.9-1.6 3.5-3.5 3.5H5M7.8 20.8 5 18l2.8-2.8'),
  repeatOne: S('M4 11V9.5C4 7.6 5.6 6 7.5 6H19M16.2 3.2 19 6l-2.8 2.8M20 13v1.5c0 1.9-1.6 3.5-3.5 3.5H5M7.8 20.8 5 18l2.8-2.8M11 10.2l1.4-.9v5.6'),
  songs: S('M4 6h11M4 11h11M4 16h6M18.5 17.2V6.6l2.7.9M18.5 17.2a2.3 2.3 0 1 1-2.3-2.2c1.3 0 2.3.9 2.3 2.2z'),
  pads: S('M4 4h6.4v6.4H4zM13.6 4H20v6.4h-6.4zM4 13.6h6.4V20H4zM13.6 13.6H20V20h-6.4z'),
  settings: S('M4 7h9M17 7h3M4 17h3M11 17h9M13 4.8h4v4.4h-4zM7 14.8h4v4.4H7z'),
  volume: S('M4 9.4v5.2h3.4L12 18.6V5.4L7.4 9.4zM15.4 9.2a4 4 0 0 1 0 5.6M17.9 6.6a7.6 7.6 0 0 1 0 10.8'),
  mute: S('M4 9.4v5.2h3.4L12 18.6V5.4L7.4 9.4zM16 9.6l5 5M21 9.6l-5 5'),
  full: S('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5'),
  exit: S('M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5'),
  record: S('M12 5.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z', true),
  stop: S('M6.5 6.5h11v11h-11z', true),
  plus: S('M12 5v14M5 12h14'),
  close: S('M6 6l12 12M18 6 6 18'),
  more: S('M5.5 12h.01M12 12h.01M18.5 12h.01'),
  grip: S('M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01'),
  mic: S('M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3'),
  tab: S('M3.5 5.5h17v13h-17zM3.5 9.5h17M10 5.5v4'),
  folder: S('M3.5 6.5h6l2 2.3h9v10.7h-17z'),
  search: S('M10.8 5a5.8 5.8 0 1 0 0 11.6 5.8 5.8 0 0 0 0-11.6zM15.2 15.2 20 20'),
  check: S('M5 12.5l4.6 4.6L19 7.5'),
  again: S('M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.8 3.8v4.4h-4.4'),
  back: S('M14.5 5.5 8 12l6.5 6.5'),
  lock: S('M6.5 11h11v8.5h-11zM9 11V8a3 3 0 0 1 6 0v3'),
};
export type IconName = keyof typeof ICONS;
export function icon(name: IconName, size = 24): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const { d, fill } = ICONS[name];
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', String(size));
  s.setAttribute('height', String(size));
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  if (fill) p.setAttribute('fill', 'currentColor');
  else {
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', name === 'more' || name === 'grip' ? '2.6' : '1.8');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
  }
  s.append(p);
  return s;
}
/** Swap the picture on a button. */
export function setIcon(b: Element, name: IconName, size = 24) {
  if ((b as HTMLElement).dataset.icon === name) return;
  (b as HTMLElement).dataset.icon = name;
  b.querySelector('svg')?.replaceWith(icon(name, size));
}

export const clockText = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  const hrs = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const q = String(t % 60).padStart(2, '0');
  return hrs ? `${hrs}:${String(m).padStart(2, '0')}:${q}` : `${m}:${q}`;
};
export const spoken = (s: number) => {
  const m = Math.round(s / 60);
  const hrs = Math.floor(m / 60);
  return hrs ? `${hrs} h ${m % 60} min` : `${Math.max(1, m)} min`;
};
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
