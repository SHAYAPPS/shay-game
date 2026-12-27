import type { SectionKind, SongMap } from '../../audio/analysis/types';
import { itemOf, nameOf, OWN_TINT, WORDS, type Row } from '../../show/catalogue';
import { softness } from '../../show/direct';
import type { Clip, Grid, Pattern } from '../../show/own';
import { clockText } from '../dom';
import { SECTION } from '../timeline';

/** Names of the rows where there is little room. */
export const SHORT: Record<Row, string> = { look: 'Lights', tint: 'Colours', flash: 'Lasers', fx: 'Fire', wall: 'Screens' };

/** What happens in a row while nothing lies in it. */
export const HOLLOW: Record<Row, string> = {
  look: 'No lights yet: the stage stays dark',
  tint: 'Nothing here: the lamps take the colours of the automatic show',
  flash: 'Lasers, strobes and blackouts go here',
  fx: 'Flames, sparks and confetti go here',
  wall: 'Nothing here: the screens choose for themselves',
};

/** Where fire comes from, in plain words. */
export const PLACES: [Pattern, string][] = [
  ['all', 'Everywhere'],
  ['center', 'In the middle'],
  ['sides', 'At the sides'],
  ['runway', 'Along the runway'],
  ['alt', 'Taking turns'],
  ['chase', 'Left to right'],
  ['chaseback', 'Right to left'],
];
/** Fire that comes from a row of places; the rest has only one. */
const PLACED = ['flame', 'fireball', 'co2', 'spark', 'comet'];
export const hasPlaces = (c: Clip) => c.row === 'fx' && PLACED.includes(c.what);

/** How lights come up. */
export const STARTS: [beats: number, name: string][] = [[0, 'Hard'], [1, 'Soft'], [4, 'Slow']];
export const startOf = (c: Clip): number => {
  const f = c.fade ?? softness(c.what);
  return f < 0.5 ? 0 : f < 3 ? 1 : 4;
};

/** What a clip is called on its piece of tape. */
export const titleOf = (c: Pick<Clip, 'row' | 'what' | 'text'>) => (c.what === WORDS ? c.text?.trim() || 'Your own words' : c.what === OWN_TINT ? 'Own mix' : nameOf(c.row, c.what));

/** "Bar 33", or "Bar 33, beat 3" away from the start of a bar. */
export function barText(grid: Grid, t: number): string {
  const i = grid.bar(t + 0.02);
  if (i < 0) return 'Before bar 1';
  // The half beat that has begun; the fifth beat of four is the next bar.
  const beats = Math.min(grid.map.meter - 0.5, Math.floor(2 * (grid.beat(t) - grid.beat(grid.barTime(i))) + 0.1) / 2);
  return beats > 0 ? `Bar ${i + 1}, beat ${Math.floor(beats) + 1}${beats % 1 ? '½' : ''}` : `Bar ${i + 1}`;
}
/** The same with the clock, for something that is being moved. */
export const spotText = (grid: Grid, t: number) => `${barText(grid, t)}, ${clockText(t + 0.02)}`;
/** Where something lies: "Bars 41 to 56". */
export function spanText(grid: Grid, c: { t: number; end: number }): string {
  if (c.end - c.t < grid.barLen * 0.9) return barText(grid, c.t);
  const a = Math.max(0, grid.bar(c.t + 0.02)) + 1;
  const b = Math.max(0, grid.bar(c.end - 0.05)) + 1;
  return a === b ? `Bar ${a}` : `Bars ${a} to ${b}`;
}

const NTH = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'];
export interface Advice {
  title: string;
  where: string;
  text: string;
}
/** What the crew says about the part of the song around this moment. */
export function advice(grid: Grid, t: number): Advice | null {
  const map: SongMap = grid.map;
  const S = map.sections;
  const s = grid.section(t);
  if (!s) return null;
  // Neighbours of the same kind count as one.
  const heads = S.filter((q, i) => q.kind === s.kind && S[i - 1]?.kind !== q.kind);
  const nth = heads.filter((q) => q.start <= s.start + 0.01).length - 1;
  const name = SECTION[s.kind].toLowerCase();
  const last = heads.length > 1 && nth === heads.length - 1;
  const title = heads.length === 1 ? `The ${name}` : last && heads.length > 2 ? `The last ${name}` : `The ${NTH[nth] ?? 'next'} ${name}`;
  const after = S.slice(S.indexOf(s) + 1);
  const next = after.find((q) => q.kind !== s.kind);
  const more = after.some((q) => q.kind === 'drop' || q.kind === 'chorus');
  const been = S.slice(0, S.indexOf(s)).some((q) => q.kind === 'drop' || q.kind === 'chorus');
  const say: Record<SectionKind, string> = {
    intro: 'Let them wait in the dark. Something slow, and not too much of it.',
    verse: been ? 'Let it settle. Fewer lamps, so that the next big moment has room.' : 'Keep something back for later. Fewer lamps, one or two colours.',
    build: next ? `Climb to bar ${Math.max(0, grid.bar(next.start + 0.02)) + 1}. One beat of dark before it makes the ${SECTION[next.kind].toLowerCase()} twice as big.` : 'Climb all the way to the end.',
    drop: more ? 'Open up on the first beat. Save the fireworks for the last big moment.' : 'The last big one. Nothing is too much now.',
    chorus: more ? 'Wide and bright: they want to sing. Keep a little for the last chorus.' : 'The last time they sing it. Give them everything you have left.',
    break: 'Let everybody breathe. Slow light, cool colours, phones in the air.',
    bridge: 'Show them something they have not seen yet, just this once.',
    outro: 'Bring it down lamp by lamp. The last one goes out with the last note.',
  };
  return { title, where: spanText(grid, { t: s.start, end: s.end }), text: say[s.kind] };
}

/** Can this one be stronger or weaker? */
export const hasPower = (c: Clip) => c.row === 'look' || c.row === 'fx' || (c.row === 'flash' && (c.what === 'white' || itemOf('flash', c.what)?.shelf === 'Lasers'));
