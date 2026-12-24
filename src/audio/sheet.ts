import { MAP_VERSION, type SongMap } from './analysis/types.ts';
import { ways } from './mix.ts';
import type { ShowNotes } from '../show/types.ts';

/** What a list of songs has to know about one of them. */
export interface Learned {
  version: number;
  bpm: number;
  key: number;
  minor: boolean;
  style: string;
  drops: number;
  steady: boolean;
  /** Beats a minute where it can be joined and left in a mix; 0 where the beat is not steady enough. */
  ways?: [number, number];
}
export const inShort = (m: SongMap): Learned => ({
  version: m.version, bpm: m.bpm, key: m.key, minor: m.minor, style: m.style, drops: m.drops.length, steady: m.steady, ways: ways(m),
});

/**
 * The sheet music for the lights: a song that was learned beforehand and maybe tuned by hand, stored beside the
 * recording. Browsers decode an MP3 with a few milliseconds more or less at its start, so a short stretch of the
 * loudness curve comes along to line the two up.
 */
export interface Sheet {
  version: number;
  map: Record<string, unknown>;
  probe: { t: number; env: string };
  show?: ShowNotes;
}

const KINDS = { f32: Float32Array, u8: Uint8Array, i8: Int8Array } as const;
type Kind = keyof typeof KINDS;

function toText(a: Float32Array | Uint8Array | Int8Array): string {
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
}
function toBytes(s: string): Uint8Array<ArrayBuffer> {
  const t = atob(s);
  const b = new Uint8Array(t.length);
  for (let i = 0; i < b.length; i++) b[i] = t.charCodeAt(i);
  return b;
}

export function pack(map: SongMap): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(map)) {
    const kind = (Object.keys(KINDS) as Kind[]).find((q) => v instanceof KINDS[q]);
    out[k] = kind ? { [kind]: toText(v as Uint8Array) } : v;
  }
  return out;
}
export function unpack(o: Record<string, unknown>): SongMap {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    const kind = v && typeof v === 'object' ? (Object.keys(KINDS) as Kind[]).find((q) => q in v) : undefined;
    out[k] = kind ? new KINDS[kind](toBytes((v as Record<Kind, string>)[kind]).buffer) : v;
  }
  return out as unknown as SongMap;
}

export interface Sound {
  left: Float32Array;
  right: Float32Array | null;
  sampleRate: number;
}
/** Seconds of loudness curve to compare, and how far apart two decoders may be. */
const SPAN = 8;
const REACH = 0.12;
const RATE = 1000;
/** Loudness a thousand times a second. */
function curve(s: Sound, from: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  const step = s.sampleRate / RATE;
  for (let i = 0; i < out.length; i++) {
    const a = Math.round((from * RATE + i) * step);
    const b = Math.round((from * RATE + i + 1) * step);
    let m = 0;
    for (let k = Math.max(0, a); k < b && k < s.left.length; k++) m += Math.abs(s.left[k]) + Math.abs((s.right ?? s.left)[k]);
    out[i] = m / Math.max(1, b - a);
  }
  return out;
}
export function probe(s: Sound, t: number): Sheet['probe'] {
  const c = curve(s, t, SPAN);
  const top = Math.max(...c) || 1;
  return { t, env: toText(Uint8Array.from(c, (v) => Math.round((255 * v) / top))) };
}

/** How many seconds later this recording runs than the one the sheet was written for, or null if they do not match. */
export function offset(p: Sheet['probe'], s: Sound): number | null {
  const a = toBytes(p.env);
  const r = Math.round(REACH * RATE);
  const b = curve(s, p.t - REACH, SPAN + 2 * REACH);
  const n = a.length;
  let ma = 0;
  for (const v of a) ma += v / n;
  let best = -1;
  let at = 0;
  for (let lag = 0; lag <= 2 * r; lag++) {
    let mb = 0;
    for (let i = 0; i < n; i++) mb += b[i + lag] / n;
    let ab = 0;
    let aa = 1e-9;
    let bb = 1e-9;
    for (let i = 0; i < n; i++) {
      const x = a[i] - ma;
      const y = b[i + lag] - mb;
      ab += x * y;
      aa += x * x;
      bb += y * y;
    }
    const c = ab / Math.sqrt(aa * bb);
    if (c > best) [best, at] = [c, lag];
  }
  return best > 0.7 ? (at - r) / RATE : null;
}

/** Move everything in a song by a few milliseconds. */
export function shift(m: SongMap, d: number): SongMap {
  if (Math.abs(d) < 0.0025) return m;
  const f = (a: Float32Array) => a.map((t) => Math.max(0, t + d));
  const pair = ([a, b]: [number, number]): [number, number] => [a + d, b + d];
  return {
    ...m,
    beats: f(m.beats), bars: f(m.bars), accents: f(m.accents), kicks: f(m.kicks), snares: f(m.snares), hats: f(m.hats),
    sections: m.sections.map((s, i) => ({ ...s, start: i ? s.start + d : 0, end: i < m.sections.length - 1 ? s.end + d : s.end })),
    drops: m.drops.map((t) => t + d),
    stops: m.stops.map(pair),
    ...(m.rests && { rests: m.rests.map(pair) }),
    ...(m.marks && { marks: Object.fromEntries(Object.entries(m.marks).map(([k, t]) => [k, t + d])) }),
  };
}

/** The learned song, lined up with a recording as this browser hears it. Null if the sheet does not fit. */
export function read(sheet: Sheet, s: Sound): SongMap | null {
  if (sheet.version !== MAP_VERSION) return null;
  const d = offset(sheet.probe, s);
  return d === null ? null : shift(unpack(sheet.map), d);
}
