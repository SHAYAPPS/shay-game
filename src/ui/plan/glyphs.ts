const NS = 'http://www.w3.org/2000/svg';

/** Lines are drawn with `d`, solid shapes with `f`. */
interface Sign {
  d?: string;
  f?: string;
}

/** The signs the crew writes on small pieces of tape, where no name would fit. */
const SIGNS: Record<string, Sign> = {
  strobe: { f: 'M13.8 1.5 4.6 13.6h5.6L8.6 22.5l10.2-13h-5.7z' },
  blind: { f: 'M7 3.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6zM17 3.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6zM7 13.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6zM17 13.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z' },
  white: { f: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z', d: 'M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4M4.8 4.8l1.7 1.7M17.5 17.5l1.7 1.7M19.2 4.8l-1.7 1.7M6.5 17.5l-1.7 1.7' },
  black: { d: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM6 18 18 6' },
  fan: { d: 'M12 21.5 2.5 7M12 21.5 7.2 3.5M12 21.5V2.5M12 21.5l4.8-18M12 21.5 21.5 7' },
  sheet: { f: 'M12 20 1.8 8.5h20.4z', d: 'M2 5h20' },
  tunnel: { d: 'M12 2.8a9.2 9.2 0 1 0 0 18.4 9.2 9.2 0 0 0 0-18.4zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z' },
  grid: { d: 'M3 8.5h18M3 15.5h18M8.5 3v18M15.5 3v18' },
  scan: { d: 'M5.5 21.5 16 3.5M3 11.5c1-3.5 3-6 6-7.5M9.5 7.8 9.2 3.9l-3.8.6' },
  burst: { d: 'M12 1.8v6M12 16.2v6M1.8 12h6M16.2 12h6M4.8 4.8l4.2 4.2M15 15l4.2 4.2M19.2 4.8 15 9M9 15l-4.2 4.2' },
  cage: { d: 'M4 3v18M9.3 3v18M14.7 3v18M20 3v18' },
  wave: { d: 'M1.8 9.5c3.4-6 6.8-6 10.2 0s6.8 6 10.2 0M1.8 16.5c3.4-6 6.8-6 10.2 0s6.8 6 10.2 0' },
  flame: { f: 'M12.6 1.5c.6 4.3 6.4 6.9 6.4 13a7 7 0 0 1-14 0c0-3 1.5-4.9 3-6.3.2 1.9.9 3 2 3.5-.3-3.9.4-7.5 2.6-10.2z' },
  fireball: { f: 'M12 1.5l2.3 5.6 5.4-2.8-2.6 5.5 5.7 2.2-5.7 2.2 2.6 5.5-5.4-2.8L12 22.5l-2.3-5.6-5.4 2.8 2.6-5.5L1.2 12l5.7-2.2-2.6-5.5 5.4 2.8z' },
  co2: { f: 'M7 22 2.8 4.8C4 2.5 10 2.5 11.2 4.8zM17 22 12.8 4.8c1.2-2.3 7.2-2.3 8.4 0z' },
  spark: { d: 'M12 22V10.5M12 11c0-4.5-2.8-7-7-6.5M12 11c0-4.5 2.8-7 7-6.5M12 14.5c-1-4-5-5.5-9-2.5M12 14.5c1-4 5-5.5 9-2.5M12 7V2.5' },
  waterfall: { d: 'M2.5 3.5h19M5 7.5v11M9.7 7v5M9.7 15.5v5M14.3 7v9.5M19 7v4M19 14.5v7' },
  confetti: { f: 'M3 5.5 7.5 3 9 7 4.5 9.5zM13.5 2l4.5 1.5-1.5 4L12 6zM17 10.5l4.5-1 .8 4.2-4.5 1zM8.5 11.5l4.5.8-.8 4.2-4.5-.8zM2.5 16l4 2-2 3.8-4-2zM14.5 17.5l4-1.5 1.8 4-4 1.5z' },
  streamer: { d: 'M6.5 1.8c4.5 1.2 4.5 5 .8 6.4s-3.7 5.2.8 6.4 4.5 5.4.8 7.6M15 1.8c4.5 1.2 4.5 5 .8 6.4s-3.7 5.2.8 6.4 4.5 5.4.8 7.6' },
  firework: { d: 'M12 9V5.5M12 18.5V15M9 12H5.5M18.5 12H15M9.9 9.9 7.4 7.4M16.6 16.6l-2.5-2.5M14.1 9.9l2.5-2.5M7.4 16.6l2.5-2.5', f: 'M12 1a1.4 1.4 0 1 0 0 2.8A1.4 1.4 0 0 0 12 1zM12 20.2a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM2.4 10.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM21.6 10.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM5.2 3.8a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM18.8 17.4a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM18.8 3.8a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM5.2 17.4a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8z' },
  comet: { f: 'M17.2 2.2a4.7 4.7 0 1 0 0 9.4 4.7 4.7 0 0 0 0-9.4z', d: 'M11.5 7.5 3 16M13 13 4.5 21.5M17 14.5l-5 5' },
};

/** Pictures on the buttons of this room, in the hand of the others. */
const TOOLS = {
  undo: 'M8.5 4.5 4 9l4.5 4.5M4.3 9H14a5.5 5.5 0 0 1 0 11H8.5',
  redo: 'M15.5 4.5 20 9l-4.5 4.5M19.7 9H10a5.5 5.5 0 0 0 0 11h5.5',
  bulb: 'M9.5 17.8h5M10.2 20.7h3.6M12 3.3a6.2 6.2 0 0 0-3.8 11.1c.8.7 1.2 1.3 1.3 2.1v1.3h5v-1.3c.1-.8.5-1.4 1.3-2.1A6.2 6.2 0 0 0 12 3.3z',
  minus: 'M5 12h14',
  bin: 'M4.5 7h15M9.5 7V4.5h5V7M6.7 7l.9 12.5h8.8L17.3 7M10.3 10.5v5.5M13.7 10.5v5.5',
  copy: 'M8.5 8.5h11v11h-11zM15.5 8.2V4.5h-11v11h3.7',
  swap: 'M4 8.5h14M14.5 5 18 8.5 14.5 12M20 15.5H6M9.5 12 6 15.5 9.5 19',
  whole: 'M3.5 5v14M20.5 5v14M7 12h10M9.8 9.2 7 12l2.8 2.8M14.2 9.2 17 12l-2.8 2.8',
  there: 'M9.5 5.5 16 12l-6.5 6.5',
};
export type ToolName = keyof typeof TOOLS;

function svg(size: number | null) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  if (size) {
    s.setAttribute('width', String(size));
    s.setAttribute('height', String(size));
  }
  s.setAttribute('aria-hidden', 'true');
  return s;
}
function path(d: string, line: string | null) {
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  p.setAttribute('fill', line ? 'none' : 'currentColor');
  if (line) {
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', line);
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
  }
  return p;
}
/** The sign for a laser, a flash or a kind of fire; its size comes from the style sheet. */
export function sign(what: string): SVGSVGElement {
  const s = svg(null);
  s.setAttribute('class', 'sign');
  const q = SIGNS[what];
  if (q?.f) s.append(path(q.f, null));
  if (q?.d) s.append(path(q.d, '2.4'));
  return s;
}
export function tool(name: ToolName, size = 24): SVGSVGElement {
  const s = svg(size);
  s.append(path(TOOLS[name], '1.8'));
  return s;
}
