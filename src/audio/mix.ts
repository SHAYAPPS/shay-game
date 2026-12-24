import { clamp } from '../core/math.ts';
import type { SongMap } from './analysis/types.ts';

/** Points with straight lines between them: [seconds from the change, value]. */
export type Curve = [number, number][];
/** What a DJ does with one channel: volume 0..1, and the bass and everything below the treble in decibels. */
export interface Channel {
  level: Curve;
  bass: Curve;
  body: Curve;
  /** The last beat before the change goes on as an echo: its length in seconds. */
  echo?: number;
}

/**
 * How one song of a set turns into the next. Everything is counted from the change: the beat on which the new song
 * takes over, its bass comes in and the lights begin to follow it.
 */
export interface Segue {
  /** Both run on one beat for a while, or the old one stops dead and the new one drops in. */
  kind: 'blend' | 'cut';
  /** The moment of the change in the old song, and where the new one is just then. */
  out: number;
  into: number;
  /** When the new song can first be heard: before the change in a blend, right on it in a cut. */
  start: number;
  /** When the old one is gone. */
  tail: number;
  /** The moments both songs are at, as they bend towards each other's speed. */
  a: Curve;
  b: Curve;
  mixA: Channel;
  mixB: Channel;
  /** Seconds, as they are heard at the change. */
  beat: number;
  bar: number;
  /** The first moment of the new song at which somebody could be asked to do something. */
  first: number;
}

/** More than this and voices begin to sound wrong, even when each song goes half the way. */
const REACH = 0.075;
const QUIET = -40;
/** Beats over which a song leans towards another speed, and finds back to its own. */
const GLIDE = 32;

const barLine = (m: SongMap, t: number) => {
  let best = 0;
  m.bars.forEach((b, i) => {
    if (Math.abs(b - t) < Math.abs(m.bars[best] - t)) best = i;
  });
  return best;
};
/** The number of the beat a bar begins with. */
const beatOf = (m: SongMap, bar: number) => clamp(m.downbeat + bar * m.meter, 0, m.beats.length - 1);
/** Beats before the first or after the last one that was found go on at the same speed. */
const beatTime = (m: SongMap, i: number): number => {
  const b = m.beats;
  const n = b.length;
  const T = 60 / m.bpm;
  if (i < 0) return b[0] + i * T;
  if (i >= n - 1) return b[n - 1] + (i - n + 1) * T;
  const k = Math.floor(i);
  return b[k] + (i - k) * (b[k + 1] - b[k]);
};
const loudAt = (m: SongMap, t: number) => m.loud[clamp(Math.round(t * m.fps), 0, m.loud.length - 1)] ?? 0;
const firstSound = (m: SongMap) => {
  let i = 0;
  while (i < m.loud.length - 1 && m.loud[i] < 8) i++;
  return Math.max(0, i / m.fps - 0.04);
};
const lastSound = (m: SongMap) => {
  let i = m.loud.length - 1;
  while (i > 0 && m.loud[i] < 7) i--;
  return i / m.fps;
};

/** The start of the nearest bar. */
export const onBar = (m: SongMap, t: number) => beatTime(m, beatOf(m, barLine(m, t)));

/** Where a song hands over when it is played to the end: as its ending begins. */
export function ending(m: SongMap): number {
  if (m.marks?.out && m.marks.out > m.duration * 0.8) return m.marks.out;
  const S = m.sections;
  let i = S.length;
  const late = m.duration * (m.duration < 100 ? 0.75 : 0.55);
  while (i > 1 && S[i - 1].kind === 'outro' && S[i - 1].start > late) i--;
  if (i < S.length) return m.bars[S[i].bar] ?? S[i].start;
  // No ending of its own: the last bar that is still music.
  const stop = lastSound(m) - 0.5;
  let b = m.bars.length - 1;
  while (b > 0 && m.bars[b] > stop) b--;
  return m.bars[b];
}

/** Where a song takes over: after an opening the last song can end on, and best where something happens. */
export function entry(m: SongMap): number {
  if (m.marks?.into) return m.marks.into;
  let best = -1;
  let top = 0;
  // Most of a short song should still be to come.
  const latest = Math.min(42, m.duration * 0.3);
  m.sections.forEach((s, i) => {
    const t = m.bars[s.bar] ?? s.start;
    if (!i || t < 6 || t > latest) return;
    const v = 1.2 * (s.energy - m.sections[i - 1].energy) + (s.kind === 'drop' || s.kind === 'chorus' ? 0.4 : 0) - Math.abs(t - 17) / 40;
    if (best < 0 || v > top) [best, top] = [t, v];
  });
  if (best >= 0) return best;
  // One long stretch: let four bars or so go by.
  let b = 0;
  while (b < m.bars.length - 1 && m.bars[b] < firstSound(m) + Math.min(7, m.duration * 0.15)) b++;
  return m.bars[b];
}

/** Songs in the same key, or a fifth apart, can sound at the same time. `bent`: how much faster, and so higher, the second one runs. */
export function friends(a: SongMap, b: SongMap, bent = 1): boolean {
  const major = (m: SongMap) => m.key + (m.minor ? 3 : 0);
  const d = (((major(b) - major(a) + 12 * Math.log2(bent)) % 12) + 12) % 12;
  return [0, 5, 7, 12].some((q) => Math.abs(d - q) < 0.36);
}

/** Beats of the first song for each beat of the second, and how much faster the second one runs. */
function match(da: number, db: number) {
  let best = { k: 1, q: 99 };
  for (const k of [0.5, 1, 2]) {
    const q = (k * da) / db;
    if (Math.abs(Math.log(q)) < Math.abs(Math.log(best.q))) best = { k, q };
  }
  return best;
}
/** Will two tempos run together? For telling people beforehand; 0 is a song without a steady beat there. */
export const fits = (a: number, b: number) => a > 0 && b > 0 && Math.abs(match(60 / a, 60 / b).q - 1) <= REACH;

/** Seconds per beat in the bars before a place, and how many beats there keep to it. */
function steady(m: SongMap, at: number): { T: number; run: number } {
  const n = Math.max(1, Math.min(16, Math.floor(at)));
  const gaps = Array.from({ length: n }, (_, i) => beatTime(m, at - i) - beatTime(m, at - i - 1)).sort((a, b) => a - b);
  const T = gaps[n >> 1];
  let run = 0;
  while (run < 64 && at - run - 1 >= 0 && Math.abs(beatTime(m, at) - beatTime(m, at - run - 1) - (run + 1) * T) < 0.045 + 0.004 * run) run++;
  return { T, run };
}

/** Beats a minute where a song can be joined and where it can be left; 0 where the beat is not steady enough for a mix. */
export function ways(m: SongMap): [number, number] {
  const at = (t: number) => {
    const { T, run } = steady(m, beatOf(m, barLine(m, t)));
    return run >= m.meter * 2 ? Math.round(600 / T) / 10 : 0;
  };
  return [at(entry(m)) || (m.marks?.cold ? at(m.marks.cold) : 0), at(m.marks?.out ?? ending(m))];
}

/** @param now where the first song is already; nothing may happen before that */
export function segue(a: SongMap, out: number, b: SongMap, now = 0): Segue {
  const ia = beatOf(a, barLine(a, out));
  for (const from of [entry(b), b.marks?.cold]) {
    const s = from === undefined ? null : blend(a, ia, b, beatOf(b, barLine(b, from)), now);
    if (s) return s;
  }
  return cut(a, ia, b);
}

/** Both on one beat: the new song creeps in under the old one, takes over the bass, and the old one leaves. */
function blend(a: SongMap, ia: number, b: SongMap, ib: number, now: number): Segue | null {
  const at = beatTime(a, ia);
  const into = beatTime(b, ib);
  const { T: da, run: runA } = steady(a, ia);
  const { T: db, run: runB } = steady(b, ib);
  const { k, q } = match(da, db);
  if (Math.abs(q - 1) > REACH || a.meter !== b.meter || loudAt(a, at - 1) < 6) return null;

  // How many beats of the new song can run underneath: whole pairs of bars, as many as both have room for.
  const near = friends(a, b, 1 / q);
  const D = Math.sqrt(k * da * db);
  const two = b.meter * 2;
  const room = Math.min(runB, runA / k, ib - Math.max(0, Math.ceil((firstSound(b) - b.beats[0]) / db)), (at - now - 0.5) / (k * da));
  const long = Math.round((near ? 15.5 : 8) / D / two) * two;
  const J = Math.floor(Math.min(room, Math.max(two, long)) / two) * two;
  if (J < two) return null;
  const ra = (k * da) / D;
  const rb = db / D;
  const G = Math.min(GLIDE, Math.floor((beatTime(a, ia - J * k) - now - 0.4) / da));
  if (G < 8 && Math.abs(ra - 1) > 0.008) return null;
  const bar = D * b.meter;

  // The old song leans towards the common speed over the eight bars before.
  const A: Curve = [[0, at]];
  let t = 0;
  const back = (i: number, speed: number) => {
    t -= (beatTime(a, i + 1) - beatTime(a, i)) / speed;
    A.unshift([t, beatTime(a, i)]);
  };
  for (let i = 1; i <= J * k; i++) back(ia - i, ra);
  if (Math.abs(ra - 1) > 0.0015) for (let i = 0; i < G; i++) back(ia - J * k - 1 - i, ra + ((1 - ra) * (i + 0.5)) / G);
  const tail = Math.min(bar * (near ? 4 : 1.5), (a.duration - at) / ra - 0.05);
  A.push([tail, at + tail * ra]);

  // The new one is laid onto it beat by beat, and finds its own speed once it is alone. The small push and pull of a
  // drummer is smoothed out, so that the speed never jerks.
  const even = (m: SongMap, i: number, z: number, T: number) => {
    let s = 0;
    for (let d = -2; d <= 2; d++) s += i + d > z ? beatTime(m, z) + (i + d - z) * T : beatTime(m, i + d);
    return s / 5;
  };
  const a0 = at - even(a, ia, ia, da);
  const b0 = into - even(b, ib, ib, db);
  const B: Curve = [];
  for (let j = -J; j <= 0; j++) B.push([reach(A, even(a, ia + j * k, ia, da) + a0), even(b, ib + j, ib, db) + b0]);
  t = tail;
  let s = into + tail * rb;
  B.push([t, s]);
  if (Math.abs(rb - 1) > 0.0015)
    for (let i = 0; i < GLIDE; i++) {
      s += db;
      t += db / (rb + ((1 - rb) * (i + 0.5)) / GLIDE);
      B.push([t, s]);
    }

  const lead = -B[0][0];
  const snap = 0.02;
  return {
    kind: 'blend', out: at, into, start: -lead, tail, a: A, b: B, beat: D / k, bar, first: into + Math.max(0.65, db),
    mixA: {
      level: [[0, 1], [0.03, 0.85], [tail * 0.6, near ? 0.42 : 0.3], [tail, 0]],
      bass: [[-snap, 0], [0, QUIET]],
      body: [[-bar, 0], [-snap, near ? -4 : -6], [0.03, near ? -8 : -14], [tail, -26]],
    },
    mixB: {
      level: [[-lead, 0], [-lead * 0.55, 0.75], [0, 1]],
      bass: [[-snap, QUIET], [0, 0]],
      body: [[-lead, near ? -16 : -24], [-bar, near ? -8 : -14], [-snap, near ? -6 : -10], [0, 0]],
    },
  };
}

/** Speeds that do not go together: thin the old song out, let its last beat echo, and drop the new one right on the one. */
function cut(a: SongMap, ia: number, b: SongMap): Segue {
  const at = beatTime(a, ia);
  const { T: da } = steady(a, ia);
  const ib = beatOf(b, barLine(b, b.marks?.cold ?? entry(b)));
  const into = beatTime(b, ib);
  const bar = da * a.meter;
  return {
    kind: 'cut', out: at, into, start: 0, tail: 0.02, a: [], b: [[0, into]], beat: da, bar,
    // A new count needs a moment to get used to.
    first: into + Math.max(1.1, (beatTime(b, ib + 2) - into) * 0.98),
    mixA: {
      level: [[0, 1], [0.012, 0]],
      bass: [[-bar, 0], [-0.02, -20]],
      body: [[-bar, 0], [-0.02, -13]],
      echo: da,
    },
    mixB: { level: [], bass: [], body: [] },
  };
}

/** The value of a curve at a moment; outside it stays as it is at that end. */
export function valueAt(c: Curve, t: number): number {
  if (!c.length) return 0;
  if (t <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) if (t < c[i][0]) return c[i - 1][1] + ((c[i][1] - c[i - 1][1]) * (t - c[i - 1][0])) / (c[i][0] - c[i - 1][0]);
  return c[c.length - 1][1];
}
/** Where a recording is at a moment, following a path; outside it the recording runs at its own speed. */
export function along(c: Curve, t: number): number {
  const z = c[c.length - 1];
  return t <= c[0][0] ? c[0][1] + t - c[0][0] : t >= z[0] ? z[1] + t - z[0] : valueAt(c, t);
}
/** And the other way round: when a recording reaches a place. */
export function reach(c: Curve, s: number): number {
  const z = c[c.length - 1];
  if (s <= c[0][1]) return c[0][0] + s - c[0][1];
  if (s >= z[1]) return z[0] + s - z[1];
  let i = 1;
  while (c[i][1] < s) i++;
  return c[i - 1][0] + ((s - c[i - 1][1]) * (c[i][0] - c[i - 1][0])) / (c[i][1] - c[i - 1][1]);
}
