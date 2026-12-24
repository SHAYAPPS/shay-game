import { clamp, sat } from '../core/math.ts';
import type { SongMap } from '../audio/analysis/types.ts';

/** Everything the show needs to know about "right now", whether from a learned song or a live input. */
export interface Signals {
  t: number;
  playing: boolean;
  /** Counts beats from the first downbeat; whole numbers are on the beat. */
  beat: number;
  /** Seconds per beat right now. */
  spb: number;
  meter: number;
  /** Envelopes, 0..1. */
  kick: number;
  snare: number;
  hat: number;
  /** Smoothed levels, 0..1. */
  low: number;
  mid: number;
  high: number;
  loud: number;
  energy: number;
  spec: Float32Array;
}

export const quietSignals = (): Signals => ({
  t: 0, playing: false, beat: 0, spb: 0.5, meter: 4, kick: 0, snare: 0, hat: 0, low: 0, mid: 0, high: 0, loud: 0, energy: 0, spec: new Float32Array(16),
});

/** Last value in a sorted list that is <= t, as an index (-1 if none). */
function before(list: Float32Array, t: number, hint: number): number {
  let i = hint;
  if (i >= list.length) i = list.length - 1;
  if (i >= 0 && list[i] <= t && (i + 1 >= list.length || list[i + 1] > t)) return i;
  if (i >= 0 && i + 1 < list.length && list[i + 1] <= t && (i + 2 >= list.length || list[i + 2] > t)) return i + 1;
  let a = -1;
  let b = list.length;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (list[m] <= t) a = m;
    else b = m;
  }
  return a;
}

/** Reads a learned song at any time, forwards or backwards. */
export class SongReader {
  readonly out = quietSignals();
  private ik = 0;
  private is = 0;
  private ih = 0;
  private ib = 0;
  readonly map: SongMap;
  constructor(map: SongMap) {
    this.map = map;
    this.out.meter = map.meter;
    this.out.spb = 60 / map.bpm;
  }

  beatAt(t: number): number {
    const b = this.map.beats;
    const n = b.length;
    const T = 60 / this.map.bpm;
    if (n < 2) return t / T;
    this.ib = before(b, t, this.ib);
    const i = this.ib;
    const v = i < 0 ? (t - b[0]) / T : i >= n - 1 ? n - 1 + (t - b[n - 1]) / T : i + (t - b[i]) / (b[i + 1] - b[i]);
    return v - this.map.downbeat;
  }

  read(t: number, playing: boolean): Signals {
    const o = this.out;
    const m = this.map;
    o.t = t;
    o.playing = playing;
    o.beat = this.beatAt(t);
    const i = this.ib;
    o.spb = i >= 0 && i + 1 < m.beats.length ? clamp(m.beats[i + 1] - m.beats[i], 0.2, 1.5) : 60 / m.bpm;
    this.ik = before(m.kicks, t, this.ik);
    this.is = before(m.snares, t, this.is);
    this.ih = before(m.hats, t, this.ih);
    const env = (list: Float32Array, k: number, tau: number) => (k < 0 ? 0 : Math.exp(-(t - list[k]) / tau));
    const f = clamp(t * m.fps, 0, m.loud.length - 1);
    const a = Math.floor(f);
    const b = Math.min(a + 1, m.loud.length - 1);
    const w = f - a;
    const mix = (c: Uint8Array) => (c[a] * (1 - w) + c[b] * w) / 255;
    o.low = mix(m.low);
    o.mid = mix(m.mid);
    o.high = mix(m.high);
    o.loud = mix(m.loud);
    // Detected hits, scaled by how much is really there in that band.
    o.kick = env(m.kicks, this.ik, 0.13) * sat(o.low * 1.6 + 0.15);
    o.snare = env(m.snares, this.is, 0.12) * sat(o.mid * 1.5 + 0.1);
    o.hat = env(m.hats, this.ih, 0.06) * sat(o.high * 1.6 + 0.1);
    for (let k = 0; k < 16; k++) o.spec[k] = (m.spec[a * 16 + k] * (1 - w) + m.spec[b * 16 + k] * w) / 255;
    const e = clamp(t * 10, 0, m.energy.length - 1.001);
    const ea = Math.floor(e);
    o.energy = m.energy[ea] + ((m.energy[ea + 1] ?? m.energy[ea]) - m.energy[ea]) * (e - ea);
    if (!playing) o.kick = o.snare = o.hat = 0;
    return o;
  }
}
