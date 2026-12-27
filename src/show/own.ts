import type { Section, SongMap } from '../audio/analysis/types';
import { clamp } from '../core/math';
import { alone, itemOf, type Item, type Row } from './catalogue';

/** Where fire comes from, and in which order. */
export type Pattern = 'all' | 'alt' | 'center' | 'sides' | 'runway' | 'chase' | 'chaseback';
/** One thing in somebody's own show, from one moment of the song to another. Never changed, only replaced. */
export interface Clip {
  id: number;
  row: Row;
  /** What it is, as the catalogue calls it. */
  what: string;
  /** Seconds. */
  t: number;
  end: number;
  /** How much of it, 0..1: lamps of a look, height of fire, brightness of a laser. Full when missing. */
  power?: number;
  /** Lights come up softly over so many beats. When missing, the kind of look decides; 0 is a hard start. */
  fade?: number;
  pat?: Pattern;
  /** How often a shot that is stretched out goes off. When missing, the catalogue decides. */
  every?: 'beat' | 'bar';
  /** Own colours, as three of #rrggbb. */
  c?: [string, string, string];
  /** For the big screens. */
  text?: string;
}
/** A show somebody has made for one song. */
export interface OwnShow {
  v: 1;
  /** The song it belongs to. */
  id: string;
  clips: Clip[];
  /** Played when the song comes up, in place of the automatic show. */
  on: boolean;
  /** Time of the last change. */
  saved: number;
}

/** Shorter than this nothing can be seen, or grabbed. */
export const LEAST = 0.08;
const EPS = 0.004;

/** The beats and bars of one song, for finding places in it. */
export class Grid {
  readonly map: SongMap;
  constructor(map: SongMap) {
    this.map = map;
  }
  get beatLen() {
    return 60 / this.map.bpm;
  }
  get barLen() {
    return this.beatLen * this.map.meter;
  }
  private static at(list: Float32Array, t: number): number {
    let a = -1;
    let b = list.length;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (list[m] <= t + EPS) a = m;
      else b = m;
    }
    return a;
  }
  /** Beats from the first downbeat, with fractions; goes on evenly beyond both ends. */
  beat(t: number): number {
    const b = this.map.beats;
    const n = b.length;
    if (n < 2) return t / this.beatLen;
    const i = Grid.at(b, t);
    const v = i < 0 ? (t - b[0]) / this.beatLen : i >= n - 1 ? n - 1 + (t - b[n - 1]) / this.beatLen : i + (t - b[i]) / (b[i + 1] - b[i]);
    return v - this.map.downbeat;
  }
  /** The moment of a beat. */
  time(beat: number): number {
    const b = this.map.beats;
    const n = b.length;
    const x = beat + this.map.downbeat;
    if (n < 2) return x * this.beatLen;
    if (x <= 0) return b[0] + x * this.beatLen;
    if (x >= n - 1) return b[n - 1] + (x - n + 1) * this.beatLen;
    const i = Math.floor(x);
    return b[i] + (x - i) * (b[i + 1] - b[i]);
  }
  /** Which bar this is, counted from 0; below 0 before the first one. */
  bar(t: number): number {
    return Grid.at(this.map.bars, t);
  }
  /** Start of a bar, also of those before the first and after the last. */
  barTime(i: number): number {
    const b = this.map.bars;
    if (!b.length) return i * this.barLen;
    if (i < 0) return b[0] + i * this.barLen;
    if (i >= b.length) return b[b.length - 1] + (i - b.length + 1) * this.barLen;
    return b[i];
  }
  /** So many bars on from here, along the real bars of the song. */
  bars(t: number, n: number): number {
    const beats = n * this.map.meter;
    return this.time(this.beat(t) + beats);
  }
  /** The nearest place where something sounds right. `off` leaves the time alone. */
  snap(t: number, to: 'bar' | 'beat' | 'half' | 'off'): number {
    const D = this.map.duration;
    if (to === 'off') return clamp(t, 0, D);
    let v: number;
    if (to === 'bar') {
      const i = this.bar(t);
      const a = this.barTime(i);
      const b = this.barTime(i + 1);
      v = t - a <= b - t ? a : b;
    } else {
      const k = to === 'half' ? 2 : 1;
      v = this.time(Math.round(this.beat(t) * k) / k);
    }
    return clamp(v, 0, D);
  }
  section(t: number): Section | null {
    const S = this.map.sections;
    return S.find((s) => t >= s.start - EPS && t < s.end - EPS) ?? S[S.length - 1] ?? null;
  }
}

export const byTime = (a: Clip, b: Clip) => a.t - b.t || a.id - b.id;
export const nextId = (clips: Clip[]) => clips.reduce((m, c) => Math.max(m, c.id), 0) + 1;

/** Put a clip in, or put it somewhere else. Where only one thing can be on at a time, the others make room. */
export function put(clips: Clip[], c: Clip): Clip[] {
  const out: Clip[] = [];
  let id = Math.max(nextId(clips), c.id + 1);
  for (const q of clips) {
    if (q.id === c.id) continue;
    const inTheWay = q.row === c.row && (alone(c.row) || (q.what === c.what && !itemOf(q.row, q.what)?.shot)) && q.end > c.t + EPS && q.t < c.end - EPS;
    if (!inTheWay) {
      out.push(q);
      continue;
    }
    const before = c.t - q.t > LEAST;
    const after = q.end - c.end > LEAST;
    if (before) out.push({ ...q, end: c.t });
    if (after) out.push({ ...q, id: before ? id++ : q.id, t: c.end });
  }
  out.push(c);
  return out.sort(byTime);
}
export const without = (clips: Clip[], ids: number[]) => clips.filter((c) => !ids.includes(c.id));
export const change = (clips: Clip[], id: number, what: Partial<Omit<Clip, 'id' | 'row'>>): Clip[] => clips.map((c) => (c.id === id ? { ...c, ...what } : c)).sort(byTime);
/** Move a clip so that it starts at another moment, or lies in the same row at another length. */
export function move(clips: Clip[], id: number, t: number, duration: number): Clip[] {
  const c = clips.find((q) => q.id === id);
  if (!c) return clips;
  const len = c.end - c.t;
  const at = clamp(t, 0, Math.max(0, duration - Math.min(len, LEAST)));
  return put(clips, { ...c, t: at, end: Math.min(duration, at + len) });
}
/** Pull one end of a clip somewhere else. */
export function stretch(clips: Clip[], id: number, edge: 't' | 'end', to: number, duration: number): Clip[] {
  const c = clips.find((q) => q.id === id);
  if (!c) return clips;
  const v = edge === 't' ? clamp(to, 0, c.end - LEAST) : clamp(to, c.t + LEAST, duration);
  return put(clips, { ...c, [edge]: v });
}

/** The clip that is on in a row at a moment, if there is one. */
export const onAt = (clips: Clip[], row: Row, t: number) => clips.find((c) => c.row === row && t >= c.t - EPS && t < c.end - EPS) ?? null;

/**
 * How long something should last when it is dropped here. It fills the rest of what lies there already, or the rest of
 * this part of the song, and never runs into its neighbour.
 */
export function fit(grid: Grid, clips: Clip[], item: Item, t: number): number {
  const D = grid.map.duration;
  if (item.shot) return Math.min(D, t + item.shot.seconds);
  const natural = item.bars >= 1 ? grid.bars(t, item.bars) : grid.time(grid.beat(t) + item.bars * grid.map.meter);
  if (!alone(item.row)) {
    const s = grid.section(t);
    // A laser that starts inside a part of the song ends with it at the latest.
    return Math.min(D, s && item.bars >= 2 && s.end - t > grid.barLen ? Math.min(natural, s.end) : natural);
  }
  const here = onAt(clips, item.row, t);
  if (here) return here.end;
  const s = grid.section(t);
  let end = natural;
  if (s) {
    const rest = s.end - t;
    // Close to the end of a part it is meant for the next one as well.
    end = rest > grid.barLen * 1.5 ? s.end : (grid.section(s.end + 0.01)?.end ?? natural);
    if (end - t > grid.barLen * 32) end = grid.bars(t, 16);
  }
  const next = clips.filter((c) => c.row === item.row && c.t > t + EPS).sort(byTime)[0];
  if (next && next.t - t > grid.beatLen && next.t < end) end = next.t;
  return Math.min(D, Math.max(end, t + LEAST));
}
/** A new clip of something from the catalogue at this moment. */
export function make(grid: Grid, clips: Clip[], item: Item, t: number, more: Partial<Clip> = {}): Clip {
  return { id: nextId(clips), row: item.row, what: item.what, t, end: fit(grid, clips, item, t), ...more };
}

/** Steps back and forward again. */
export class History<T> {
  private readonly past: T[] = [];
  private readonly future: T[] = [];
  now: T;
  constructor(now: T) {
    this.now = now;
  }
  do(next: T) {
    if (next === this.now) return;
    this.past.push(this.now);
    if (this.past.length > 200) this.past.shift();
    this.future.length = 0;
    this.now = next;
  }
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  undo(): T {
    if (this.past.length) {
      this.future.push(this.now);
      this.now = this.past.pop()!;
    }
    return this.now;
  }
  redo(): T {
    if (this.future.length) {
      this.past.push(this.now);
      this.now = this.future.pop()!;
    }
    return this.now;
  }
}

/**
 * Writes down what is played by hand, so that it can be kept as a plan. `on` and `off` take the moment of the song;
 * going back in the song and playing on writes over what was there.
 */
export class Take {
  private clips: Clip[] = [];
  private readonly open = new Map<string, Clip>();
  private id = 1;
  /** Moments between which something was played at all. */
  private from = Infinity;
  private to = 0;
  get size() {
    return this.clips.length + this.open.size;
  }
  private slot(row: Row, what: string) {
    return alone(row) ? row : `${row}/${what}`;
  }
  on(item: Item, t: number, more: Partial<Clip> = {}) {
    this.off(item.row, item.what, t);
    this.from = Math.min(this.from, t);
    this.to = Math.max(this.to, t);
    const c: Clip = { id: this.id++, row: item.row, what: item.what, t, end: t, ...more };
    if (item.shot) {
      this.clips = put(this.clips, { ...c, end: t + item.shot.seconds });
      return;
    }
    this.open.set(this.slot(item.row, item.what), c);
  }
  /** Something stops. In rows where only one thing can be on, whatever is on stops. */
  off(row: Row, what: string, t: number) {
    const k = this.slot(row, what);
    const c = this.open.get(k);
    if (!c) return;
    this.open.delete(k);
    this.to = Math.max(this.to, t);
    if (t - c.t > 0.03) this.clips = put(this.clips, { ...c, end: Math.max(t, c.t + LEAST) });
  }
  /** Everything stops, for example because the song jumps to another place. */
  stop(t: number) {
    for (const c of [...this.open.values()]) this.off(c.row, c.what, t);
  }
  /** The same things go on at another place in the song. */
  jump(from: number, to: number) {
    const were = [...this.open.values()];
    this.stop(from);
    for (const c of were) this.open.set(this.slot(c.row, c.what), { ...c, id: this.id++, t: to, end: to });
  }
  /** Everything so far, tidied up: what was meant for the beat is put on the beat. */
  done(grid: Grid, t: number): Clip[] {
    let clips = this.clips;
    for (const c of this.open.values()) if (t - c.t > 0.03) clips = put(clips, { ...c, end: t });
    const near = Math.min(0.14, grid.beatLen * 0.3);
    const tidy = (x: number, to: 'beat' | 'half') => {
      const v = grid.snap(x, to);
      return Math.abs(v - x) < near ? v : x;
    };
    return clips
      .map((c) => {
        const to = alone(c.row) ? 'beat' : 'half';
        const a = tidy(c.t, to);
        const long = !itemOf(c.row, c.what)?.shot;
        const b = long ? tidy(c.end, to) : a + (c.end - c.t);
        return { ...c, t: a, end: b - a < LEAST ? a + Math.max(LEAST, c.end - c.t) : b };
      })
      .sort(byTime);
  }
  /** The stretch of the song this was played over. */
  get span(): [number, number] | null {
    return this.size ? [this.from, this.to] : null;
  }
}
/** Lay a take over a plan. Rows in which something was played are played anew over that stretch; the others stay. */
export function overdub(plan: Clip[], take: Clip[], span: [number, number]): Clip[] {
  const rows = new Set(take.map((c) => c.row));
  let out: Clip[] = [];
  let id = nextId(plan);
  for (const c of plan) {
    if (!rows.has(c.row) || c.end <= span[0] || c.t >= span[1]) {
      out.push(c);
      continue;
    }
    const before = span[0] - c.t > LEAST;
    if (before) out.push({ ...c, end: span[0] });
    if (c.end - span[1] > LEAST) out.push({ ...c, id: before ? id++ : c.id, t: span[1] });
  }
  for (const c of take) out = put(out, { ...c, id: id++ });
  return out.sort(byTime);
}

/** A show from an older or damaged file is better left out than half read. */
export function readShow(x: unknown): OwnShow | null {
  const s = x as OwnShow | null;
  if (!s || s.v !== 1 || typeof s.id !== 'string' || !Array.isArray(s.clips)) return null;
  const clips = s.clips.filter((c) => c && typeof c.t === 'number' && typeof c.end === 'number' && c.end > c.t && typeof c.what === 'string' && (itemOf(c.row, c.what) || (c.row === 'tint' && Array.isArray(c.c))));
  return { v: 1, id: s.id, clips: clips.map((c, i) => ({ ...c, id: i + 1 })).sort(byTime), on: s.on !== false, saved: typeof s.saved === 'number' ? s.saved : 0 };
}
