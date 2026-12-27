import type { Grid } from '../../show/own';
import { parts, SECTION, type Part } from '../timeline';

/** The piece of the song that is to be drawn. */
export interface Sight {
  grid: Grid;
  /** Pixels for one second. */
  pps: number;
  /** Seconds at the left edge. */
  from: number;
  w: number;
  h: number;
  /** Height of the ruler above the rows. */
  top: number;
  /** The colour of the stage at a moment. */
  tint: (t: number) => string;
}

const known = new WeakMap<object, Part[]>();
const partsOf = (grid: Grid) => {
  let p = known.get(grid.map);
  if (!p) known.set(grid.map, (p = parts(grid.map)));
  return p;
};
const INK = (a: number) => `rgb(246 244 239 / ${a})`;

/** Where the name of a part stands on the ruler, and when that part begins. */
export interface Sign {
  from: number;
  to: number;
  start: number;
}
/** The ruler with the parts of the song and the numbers of the bars, and the lines behind the rows. */
export function drawRuler(g: CanvasRenderingContext2D, s: Sight): Sign[] {
  const { grid, pps, from, w, h, top } = s;
  const x = (t: number) => (t - from) * pps;
  const to = from + w / pps;
  const line = (at: number, y: number, tall: number, a: number) => {
    g.fillStyle = INK(a);
    g.fillRect(Math.round(at), y, 1, tall);
  };
  const beatPx = grid.beatLen * pps;
  const barPx = grid.barLen * pps;
  /** On low screens names and numbers share one line. */
  const low = top < 32;
  const seen = partsOf(grid).filter((p) => p.end > from && p.start < to);

  // Every other part lies on slightly lighter ground.
  for (const p of seen) {
    if (partsOf(grid).indexOf(p) % 2 === 0) continue;
    g.fillStyle = INK(0.035);
    g.fillRect(x(p.start), top, x(p.end) - x(p.start), h - top);
  }

  // Beats, once there is room for them.
  if (beatPx >= 11) {
    const fine = beatPx >= 64 ? 0.5 : 1;
    const a = Math.min(1, (beatPx - 11) / 14);
    const last = Math.ceil(grid.beat(to)) + 1;
    for (let b = Math.floor(grid.beat(from)) - 1; b <= last; b += fine) line(x(grid.time(b)), top, h - top, (b % 1 ? 0.03 : 0.055) * a);
  }

  // The parts, each under a strip in the colour the stage has at that time.
  const names: Sign[] = [];
  g.textBaseline = 'alphabetic';
  g.font = `800 ${low ? 17 : 19}px "Sofia Sans Extra Condensed Variable", "Arial Narrow", sans-serif`;
  for (const p of seen) {
    const l = x(p.start);
    const r = x(p.end);
    const name = SECTION[p.kind];
    const wide = g.measureText(name).width;
    g.fillStyle = s.tint(Math.max(p.start, Math.min(p.end, from)) + 0.05);
    g.fillRect(l + 1, 0, r - l - 1, 3);
    if (r - Math.max(0, l) > wide + 10) {
      // The name stays in sight for as long as its part does.
      const at = Math.min(Math.max(l, 0) + 6, r - wide - 8);
      g.fillStyle = '#f6f4ef';
      g.fillText(name, at, low ? top - 6 : 18);
      names.push({ from: at - 4, to: at + wide + 7, start: p.start });
    }
    if (l > 0) line(l, 0, h, 0.34);
  }

  // Bars. Their numbers stand as close as they can be read.
  const step = [1, 2, 4, 8, 16, 32].find((n) => n * barPx >= 38) ?? 64;
  const last = Math.min(grid.map.bars.length - 1, grid.bar(to) + 1);
  g.font = `600 ${low ? 11.5 : 12.5}px "Sofia Sans Variable", system-ui, sans-serif`;
  for (let i = Math.max(0, grid.bar(from) - 1); i <= last; i++) {
    const l = x(grid.barTime(i));
    const big = i % 4 === 0;
    if (barPx >= 7 || big) line(l, top, h - top, big ? 0.13 : 0.075);
    if (i % step) {
      if (barPx >= 6) line(l, top - 4, 4, 0.22);
      continue;
    }
    const text = String(i + 1);
    const wide = g.measureText(text).width;
    // Where both would stand in the same place, the name of a part is worth more than a number.
    if (low && names.some((n) => l + 4 < n.to && l + 5 + wide > n.from)) continue;
    line(l, top - (low ? 5 : 13), low ? 5 : 13, 0.3);
    g.fillStyle = INK(0.62);
    g.fillText(text, l + 4, top - (low ? 6 : 4));
  }
  g.fillStyle = INK(0.14);
  g.fillRect(0, top - 1, w, 1);
  return names;
}
