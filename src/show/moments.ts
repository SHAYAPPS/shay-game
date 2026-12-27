import type { SectionKind } from '../audio/analysis/types';
import { itemOf } from './catalogue';
import { nextId, put, type Clip, type Grid } from './own';

/** Where a moment is being put, and how much room it has. */
export interface Place {
  grid: Grid;
  t: number;
  end: number;
}
/** Several things at once, composed by the crew: drop it on the song, and a whole scene is there. */
export interface Moment {
  id: string;
  name: string;
  note: string;
  led: string;
  /** Kinds of parts it was made for. */
  kinds: SectionKind[];
  /** Bars it lasts at most; it ends with the part of the song it starts in. */
  bars: number;
  make(p: Place): Omit<Clip, 'id'>[];
}

const shot = (what: string) => itemOf('fx', what)!.shot!.seconds;
const beats = (p: Place, n: number) => p.grid.time(p.grid.beat(p.t) + n);
/** Counted back from the end of the moment. */
const back = (p: Place, n: number) => Math.max(p.t, p.grid.time(p.grid.beat(p.end) - n));

export const MOMENTS: Moment[] = [
  {
    id: 'drop', name: 'Big drop', note: 'White flash, flames, fog and every beam at once', led: '#ffe14a', kinds: ['drop', 'chorus'], bars: 16,
    make: (p) => [
      { row: 'look', what: 'Supernova', t: p.t, end: p.end, fade: 0 },
      { row: 'tint', what: 'Inferno', t: p.t, end: p.end },
      { row: 'flash', what: 'white', t: p.t, end: beats(p, 0.5) },
      { row: 'fx', what: 'flame', t: p.t, end: p.t + shot('flame') },
      { row: 'fx', what: 'co2', t: p.t, end: p.t + shot('co2') },
      { row: 'fx', what: 'comet', t: p.t, end: p.t + shot('comet') },
    ],
  },
  {
    id: 'build', name: 'Build-up', note: 'Everything closes in, faster and faster, then one beat of dark', led: '#ff9a3d', kinds: ['build'], bars: 16,
    make: (p) => [
      { row: 'look', what: 'Converge', t: p.t, end: p.end },
      { row: 'fx', what: 'spark', t: back(p, 8), end: back(p, 1), pat: 'runway' },
      { row: 'flash', what: 'strobe', t: back(p, 4), end: back(p, 1) },
      { row: 'flash', what: 'black', t: back(p, 1), end: p.end },
    ],
  },
  {
    id: 'phones', name: 'Phones up', note: 'Moonlight and thousands of little lights', led: '#b9a6ff', kinds: ['break', 'bridge', 'verse'], bars: 16,
    make: (p) => [
      { row: 'look', what: 'Moonlight', t: p.t, end: p.end },
      { row: 'tint', what: 'Deep sea', t: p.t, end: p.end },
    ],
  },
  {
    id: 'finale', name: 'Grand finale', note: 'Fireworks, a waterfall of sparks and paper everywhere', led: '#ffe28a', kinds: ['chorus', 'drop', 'outro'], bars: 16,
    make: (p) => [
      { row: 'look', what: 'Cathedral', t: p.t, end: p.end, fade: 0 },
      { row: 'tint', what: 'Gold', t: p.t, end: p.end },
      { row: 'fx', what: 'firework', t: p.t, end: p.end },
      { row: 'fx', what: 'waterfall', t: beats(p, 16), end: p.end },
      { row: 'fx', what: 'confetti', t: p.t, end: beats(p, 16) },
    ],
  },
];

/** How long a moment would last here. */
export function room(grid: Grid, m: Moment, t: number): number {
  const s = grid.section(t);
  const most = grid.bars(t, m.bars);
  return Math.min(grid.map.duration, s && s.end - t > grid.barLen ? Math.min(most, s.end) : most);
}
/** Put a whole moment into a plan. */
export function lay(grid: Grid, clips: Clip[], m: Moment, t: number): Clip[] {
  const p: Place = { grid, t, end: room(grid, m, t) };
  let out = clips;
  for (const c of m.make(p)) if (c.end - c.t > 0.02 && c.t < p.end) out = put(out, { ...c, id: nextId(out) });
  return out;
}
export const momentsFor = (kind: SectionKind) => MOMENTS.filter((m) => m.kinds.includes(kind));
