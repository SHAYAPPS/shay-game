import type { Section, SectionKind, SongMap } from '../audio/analysis/types';
import { hashString, linToCss, Rng } from '../core/math';
import { isLaser, itemOf, ITEMS, OWN_TINT, WORDS, type Item, type Row } from './catalogue';
import { BY_NAME, swap, vary } from './designer';
import { DARK, hold } from './looks';
import { byTime, Grid, LEAST, type Clip, type Pattern } from './own';
import { PALETTES, tint } from './palettes';
import type { Cue, FxEvent, FxKind, Hold, FlashKind, Look, Palette, ShowPlan } from './types';

/** Beats over which a kind of look comes up when nobody says otherwise. */
const SOFT: Record<string, number> = { 'Big moments': 0, 'Building up': 1, Grooves: 1, Calm: 4, 'Start and end': 2 };
export const softness = (what: string) => SOFT[itemOf('look', what)?.shelf ?? ''] ?? 1;

/** Build a look by its name. The same `seed` gives the same variant. */
export function lookNamed(what: string, energy = 0.9, seed = 1): Look {
  const m = BY_NAME.get(what);
  if (!m) return DARK;
  const big = itemOf('look', what)?.shelf === 'Big moments';
  return m(new Rng(hashString(`${what}/${seed}`)), big ? Math.max(energy, 0.9) : Math.max(energy, 0.5));
}
export const tintNamed = (what: string, c?: Clip['c']): Palette => (c ? tint(c, 'Your own colours') : (PALETTES.find((p) => p.name === what) ?? PALETTES[0]));

const cueAt = (p: ShowPlan, t: number): Cue | null => {
  let best: Cue | null = null;
  for (const c of p.cues) {
    if (c.t > t + 0.004) break;
    best = c;
  }
  return best ?? p.cues[0] ?? null;
};

/**
 * Turn somebody's clips into a show the stage can run. Where no light is planned it stays dark. Colours and pictures
 * nobody has chosen follow the automatic show `auto`, and so do the cameras. Cues that have not changed since `was` are
 * the very same objects, so nothing on stage flinches while the plan is being edited.
 */
export function direct(map: SongMap, clips: Clip[], auto: ShowPlan, was: ShowPlan | null = null): ShowPlan {
  const grid = new Grid(map);
  const D = map.duration;
  const row = (r: Row) => clips.filter((c) => c.row === r).sort(byTime);
  const looks = row('look');
  const tints = row('tint');
  const walls = row('wall');
  const old = new Map((was?.cues ?? []).map((c) => [c.key, c]));

  // Every moment at which something may change.
  const marks: number[] = [0, D];
  for (const c of [...looks, ...tints, ...walls]) marks.push(c.t, Math.min(D, c.end));
  for (const s of map.sections) marks.push(s.start);
  // The screens go on by themselves where nobody has chosen a picture, so they change where the automatic show does.
  for (const c of auto.cues) marks.push(c.t);
  const lively = (c: Clip) => ['Big moments', 'Grooves'].includes(itemOf('look', c.what)?.shelf ?? '');
  // Long looks answer themselves every four bars, or they would grow stale.
  for (const c of looks) if (lively(c)) for (let k = 1; k < 64; k++) {
    const t = grid.bars(c.t, 4 * k);
    if (t > c.end - grid.barLen) break;
    marks.push(t);
  }
  marks.sort((a, b) => a - b);
  const cuts = marks.filter((t, i) => i === 0 || t - marks[i - 1] > 0.03);
  if (D - cuts[cuts.length - 1] > 0.001) cuts[cuts.length - 1] = D;

  const over = (list: Clip[], t: number) => list.find((c) => t >= c.t && t < c.end) ?? null;
  const cues: Cue[] = [];
  let before: { look: Clip | null; tint: Clip | null } = { look: null, tint: null };
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i];
    const b = cuts[i + 1];
    const mid = (a + b) / 2;
    const L = over(looks, mid);
    const T = over(tints, mid);
    const W = over(walls, mid);
    const si = Math.max(0, map.sections.findIndex((s) => mid >= s.start && mid < s.end));
    const s = map.sections[si] as Section | undefined;
    const q = cueAt(auto, a);
    const part = L && lively(L) ? Math.max(0, Math.floor((grid.beat(a) - grid.beat(L.t)) / (4 * map.meter) + 0.05)) : 0;
    const big = L ? itemOf('look', L.what)?.shelf === 'Big moments' : false;
    const fresh = L?.id !== before.look?.id;
    const fade = i === 0 ? 0 : fresh ? (L ? (L.fade ?? softness(L.what)) : 1) : T?.id !== before.tint?.id ? 1 : L && part && Math.abs(a - grid.bars(L.t, 4 * part)) < 0.05 ? (big ? 0.25 : 2) : 1;
    before = { look: L, tint: T };
    const from = L ? L.t : a;
    const to = L ? L.end : b;
    const say = W?.what === WORDS ? (W.text ?? '').trim() || undefined : undefined;
    const pal = T ? tintNamed(T.what, T.c) : (q?.pal ?? PALETTES[0]);
    const key = [L ? `${L.id} ${L.what} ${L.power ?? 1} ${part}` : '-', T ? `${T.what} ${T.c ?? ''}` : `= ${q?.visual} ${pal.name} ${pal.c[0]}`, W ? `${W.what} ${say ?? ''}` : '-', a.toFixed(3), b.toFixed(3), from.toFixed(3), to.toFixed(3), fade].join('|');
    const same = old.get(key);
    if (same) {
      cues.push(same);
      continue;
    }
    let look = q ? { ...DARK, screens: q.look.screens } : DARK;
    if (L) {
      const e = s?.energy ?? 0.7;
      look = hold(lookNamed(L.what, e, L.id), L.power ?? 1);
      if (part % 2) look = vary(look, new Rng(L.id * 131 + part), big);
    }
    const beat = Math.round(grid.beat(a)) + map.downbeat;
    cues.push({
      t: a,
      end: b,
      beat,
      beats: Math.max(1, Math.round(grid.beat(b)) + map.downbeat - beat),
      look: W && !say ? { ...look, screens: W.what === WORDS ? look.screens : W.what } : look,
      pal: big && part % 2 && !T?.c ? swap(pal) : pal,
      kind: s?.kind ?? 'verse',
      section: si,
      p0: (a - from) / Math.max(0.01, to - from),
      p1: (b - from) / Math.max(0.01, to - from),
      fade,
      energy: s?.energy ?? 0.5,
      // The variant of a picture that is on its card.
      visual: W && W.what !== WORDS ? 7 : (q?.visual ?? 0),
      shots: q?.shots ?? 'float',
      fill: 'none',
      say,
      plain: W !== null && !say,
      key,
    });
  }

  const fx: FxEvent[] = [];
  for (const c of row('fx')) fx.push(...shots(grid, c));
  fx.sort((a, b) => a.t - b.t);
  const holds: Hold[] = row('flash').map((c) => ({ t: c.t, end: c.end, what: c.what as FlashKind, power: c.power ?? 1 }));
  return { seed: auto.seed, style: auto.style, cues, fx, palettes: auto.palettes, words: auto.words, own: true, holds };
}

/** Everything one clip of fire or paper sets off. */
export function shots(grid: Grid, c: Clip): FxEvent[] {
  const item = itemOf('fx', c.what);
  if (!item) return [];
  const kind = c.what as FxKind;
  const power = c.power ?? 1;
  const beat = grid.beatLen;
  const out: FxEvent[] = [];
  const add = (t: number, pat: FxEvent['pat'], dur: number) => out.push({ t, kind, pat, dur, power, gap: pat === 'chase' || pat === 'chaseback' ? beat / 4 : 0, seed: (hashString(`${c.id}/${kind}`) + out.length * 97) % 1e6 });
  const len = c.end - c.t;
  const pat = c.pat ?? 'all';
  const plain = pat === 'alt' ? 'all' : pat;
  if (!item.shot) {
    // Paper cannons are empty after a few seconds: load them again.
    const n = kind === 'confetti' ? Math.max(1, Math.ceil(len / 7)) : 1;
    for (let i = 0; i < n; i++) add(c.t + (len * i) / n, plain, len / n);
    return out;
  }
  const every = c.every ?? item.shot.every;
  const step = every === 'bar' ? grid.barLen : beat;
  if (len < Math.max(item.shot.seconds, beat) * 1.25) {
    add(c.t, pat === 'alt' ? 'odd' : pat, Math.min(len, item.shot.seconds));
    if (pat === 'alt') add(grid.time(grid.beat(c.t) + 0.5), 'even', Math.min(len, item.shot.seconds));
    return out;
  }
  const first = grid.beat(c.t);
  const dur = Math.min(item.shot.seconds, step * 0.9);
  for (let i = 0; i < 2000; i++) {
    const t = grid.time(first + i * (every === 'bar' ? grid.map.meter : 1));
    if (t > c.end - Math.min(0.12, step * 0.3)) break;
    add(t, pat === 'alt' ? (i % 2 ? 'even' : 'odd') : pat, dur);
  }
  return out;
}

const hexOf = (p: Palette): [string, string, string] => {
  const f = (c: readonly number[]) => `#${linToCss([c[0], c[1], c[2]]).match(/\d+/g)!.map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
  return [f(p.c[0]), f(p.c[1]), f(p.c[2])];
};

/** The automatic show, written as clips: what the crew recommends for this song. */
export function recommend(map: SongMap, auto: ShowPlan): Clip[] {
  const grid = new Grid(map);
  const out: Clip[] = [];
  let id = 1;
  const add = (row: Row, what: string, t: number, end: number, more: Partial<Clip> = {}) => {
    // Two reasons for the same flash at the same moment are still one flash.
    const twin = row === 'flash' ? out.findIndex((c) => c.row === row && c.what === what && c.t < end + 0.03 && c.end > t - 0.03) : -1;
    if (twin >= 0) out[twin] = { ...out[twin], t: Math.min(out[twin].t, Math.max(0, t)), end: Math.max(out[twin].end, Math.min(map.duration, end)) };
    else if (end - t > 0.02) out.push({ id: id++, row, what, t: Math.max(0, t), end: Math.min(map.duration, Math.max(end, t + LEAST)), ...more });
  };
  // Lights: one clip for as long as a look stays on inside one part of the song.
  for (let i = 0; i < auto.cues.length; ) {
    const c = auto.cues[i];
    let j = i + 1;
    while (j < auto.cues.length && auto.cues[j].look.name === c.look.name && auto.cues[j].section === c.section) j++;
    const last = auto.cues[j - 1];
    const share = Math.max(...auto.cues.slice(i, j).map((q) => q.share ?? 1));
    add('look', c.look.name, c.t, last.end, share < 0.97 ? { power: Math.round(share * 20) / 20 } : {});
    i = j;
  }
  // Colours: one clip for as long as they stay. The same colours in another order are still the same colours.
  const mix = (p: Palette) => `${p.name} ${hexOf(p).sort().join()}`;
  for (let i = 0; i < auto.cues.length; ) {
    const { pal } = auto.cues[i];
    let j = i + 1;
    while (j < auto.cues.length && mix(auto.cues[j].pal) === mix(pal)) j++;
    const known = PALETTES.some((p) => p.name === pal.name);
    add('tint', known ? pal.name : OWN_TINT, auto.cues[i].t, auto.cues[j - 1].end, known ? {} : { c: hexOf(pal) });
    i = j;
  }
  // What happens in the last beat before a change.
  const beat = grid.beatLen;
  for (const c of auto.cues) {
    if (c.fill === 'black') add('flash', 'black', c.end - beat * (beat < 0.4 ? 2 : 1), c.end);
    else if (c.fill === 'white') add('flash', 'white', c.end - beat, c.end);
    else if (c.fill === 'strobe') add('flash', 'strobe', c.end - beat, c.end);
  }
  for (const f of auto.fx) {
    if (f.kind === 'blackout') add('flash', 'black', f.t, f.t + f.dur);
    else if (f.kind === 'whiteout') add('flash', 'white', f.t, f.t + f.dur);
  }
  // Fire: shots that follow each other in step become one clip.
  const kinds = new Set(auto.fx.map((f) => f.kind));
  for (const kind of kinds) {
    const item = itemOf('fx', kind);
    if (!item) continue;
    const list = auto.fx.filter((f) => f.kind === kind);
    for (let i = 0; i < list.length; ) {
      const f = list[i];
      const step = (a: FxEvent, b: FxEvent): 'beat' | 'bar' | null => (Math.abs(b.t - a.t - beat) < beat * 0.12 ? 'beat' : Math.abs(b.t - a.t - grid.barLen) < beat * 0.2 ? 'bar' : null);
      let j = i + 1;
      const every = item.shot && list[j] ? step(f, list[j]) : null;
      if (every) while (j < list.length && step(list[j - 1], list[j]) === every) j++;
      const n = j - i;
      const last = list[j - 1];
      const pat: Pattern = n > 1 && list.slice(i, j).every((q) => q.pat === 'odd' || q.pat === 'even') ? 'alt' : f.pat === 'odd' || f.pat === 'even' ? 'alt' : f.pat;
      const power = Math.round(Math.max(...list.slice(i, j).map((q) => q.power)) * 20) / 20;
      const more: Partial<Clip> = { ...(pat !== 'all' && { pat }), ...(power < 0.97 && { power }) };
      if (n > 1 && every) add('fx', kind, f.t, last.t + (every === 'bar' ? grid.barLen : beat) * 0.85, { ...more, ...(every !== item.shot!.every && { every }) });
      else add('fx', kind, f.t, f.t + (item.shot ? item.shot.seconds : f.dur), more);
      i = j;
    }
  }
  return out.sort(byTime);
}

/** Recommendations for the places that are still empty. */
export function ghosts(clips: Clip[], from: Clip[], grid: Grid): Clip[] {
  const out: Clip[] = [];
  const beat = grid.beatLen;
  for (const g of from) {
    if (g.row === 'flash' || g.row === 'fx') {
      if (!clips.some((c) => c.row === g.row && c.what === g.what && c.t < g.end + beat && c.end > g.t - beat)) out.push(g);
      continue;
    }
    // Cut out what is taken; scraps are not worth showing.
    let free: [number, number][] = [[g.t, g.end]];
    for (const c of clips) if (c.row === g.row) free = free.flatMap(([a, b]): [number, number][] => (c.end <= a || c.t >= b ? [[a, b]] : [[a, Math.max(a, c.t)], [Math.min(b, c.end), b]]));
    free.filter(([a, b]) => b - a > Math.min(grid.barLen * 0.9, (g.end - g.t) * 0.6)).forEach(([a, b], i) => out.push({ ...g, id: g.id + i * 100000, t: a, end: b }));
  }
  return out;
}
/** Take recommendations into a plan as real clips. */
export function accept(clips: Clip[], from: Clip[]): Clip[] {
  let id = clips.reduce((m, c) => Math.max(m, c.id), 0) + 1;
  return [...clips, ...from.map((c) => ({ ...c, id: id++ }))].sort(byTime);
}

/** What suits a kind of part, beside what the crew has chosen for it. */
const SUITS: Record<SectionKind, string[]> = {
  intro: ['Start and end', 'Calm'], verse: ['Grooves', 'Calm'], build: ['Building up'], drop: ['Big moments'], chorus: ['Big moments'], break: ['Calm', 'Grooves'], bridge: ['Calm', 'Building up'], outro: ['Start and end', 'Calm'],
};
const LASERS: Partial<Record<SectionKind, string[]>> = { drop: ['fan', 'burst', 'grid', 'tunnel'], chorus: ['fan', 'wave', 'sheet'], build: ['scan', 'burst'], break: ['sheet', 'wave'], verse: ['cage', 'fan'], intro: ['sheet'], outro: ['wave'] };
export interface Pick {
  item: Item;
  /** Where and how it would go in. */
  clip: Omit<Clip, 'id'>;
  /** The crew has planned exactly this here; the others are ideas in the same spirit. */
  first: boolean;
}
/** Good choices for the part of the song around this moment, the best ones first. */
export function picks(grid: Grid, from: Clip[], t: number): Pick[] {
  const s = grid.section(t);
  if (!s) return [];
  const out: Pick[] = [];
  const add = (item: Item | undefined, clip: Omit<Clip, 'id'>, first: boolean) => {
    if (item && !out.some((p) => p.item === item)) out.push({ item, clip, first });
  };
  const { map } = grid;
  for (const row of ['look', 'fx', 'flash', 'tint'] as const)
    for (const c of from)
      if (c.row === row && c.t < s.end - 0.05 && (row === 'look' || row === 'tint' ? c.end > s.start + 0.05 : c.t > s.start - 0.05)) {
        const { id: _, ...clip } = c;
        add(itemOf(row, c.what), clip, true);
      }
  const soft = map.style === 'ballad' || map.style === 'ambient';
  const span = { t: s.start, end: s.end };
  for (const shelf of SUITS[s.kind]) for (const i of ITEMS) if (i.row === 'look' && i.shelf === shelf) add(i, { row: 'look', what: i.what, ...span }, false);
  if (!soft || s.kind === 'chorus') for (const w of LASERS[s.kind] ?? []) add(itemOf('flash', w), { row: 'flash', what: w, t: s.start, end: Math.min(s.end, grid.bars(s.start, 8)) }, false);
  const bang = (w: FxKind | FlashKind, row: 'fx' | 'flash', at: number, len: number) => add(itemOf(row, w), { row, what: w, t: at, end: at + len }, false);
  if (s.kind === 'drop' || s.kind === 'chorus') {
    if (!soft) for (const w of ['flame', 'co2', 'fireball', 'comet'] as const) bang(w, 'fx', s.start, itemOf('fx', w)!.shot!.seconds);
    bang('spark', 'fx', s.start, grid.barLen * 2);
    bang('confetti', 'fx', s.start, grid.barLen * 2);
    bang('firework', 'fx', s.start, 0.4);
    if (!soft) bang('blind', 'flash', s.start, grid.beatLen * 2);
  } else if (s.kind === 'build') {
    bang('strobe', 'flash', grid.bars(s.end, -1), grid.barLen);
    bang('black', 'flash', grid.time(grid.beat(s.end) - 1), grid.beatLen);
    bang('spark', 'fx', grid.bars(s.end, -2), grid.barLen * 2);
  } else bang('spark', 'fx', s.start, grid.barLen * 4);
  return out;
}

export { isLaser };
