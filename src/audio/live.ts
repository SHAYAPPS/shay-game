import { clamp, damp, fract, mod, sat } from '../core/math.ts';
import { quietSignals, type Signals } from '../show/signals.ts';
import { FPS } from './analysis/features.ts';
import { RealFFT } from './analysis/fft.ts';

export type Moment = 'quiet' | 'calm' | 'groove' | 'build' | 'peak';

/** The part of an AnalyserNode this needs; tests feed it recorded audio instead. */
export interface Tap {
  readonly fftSize: number;
  getFloatTimeDomainData(out: Float32Array<ArrayBuffer>): void;
}

/** A second opinion on tempo from the full song analyser, which is too slow to run between two frames. */
export interface Excerpt {
  onset: Float32Array;
  low: Float32Array;
  mid: Float32Array;
  high: Float32Array;
  seconds: number;
}
export interface Verdict {
  bpm: number;
  confidence: number;
  /** The last beat, in seconds before the end of the excerpt. */
  last: number;
}

const N = 1024;
const HOP = 256;
const NB = 24;
/** Seconds of the past kept for the second opinion, and used for the quick look. */
const PAST = 22;
const QUICK = 9;

/** A ring of recent values, newest last. */
class Ring {
  readonly d: Float32Array;
  i = 0;
  n = 0;
  readonly size: number;
  constructor(size: number) {
    this.size = size;
    this.d = new Float32Array(size);
  }
  push(v: number) {
    this.d[this.i] = v;
    this.i = (this.i + 1) % this.size;
    if (this.n < this.size) this.n++;
  }
  /** `k` steps ago; 0 is the newest. */
  ago(k: number) {
    return k < this.n ? this.d[(this.i - 1 - k + this.size * 2) % this.size] : 0;
  }
  mean(k: number) {
    const m = Math.min(k, this.n);
    let s = 0;
    for (let j = 0; j < m; j++) s += this.ago(j);
    return m ? s / m : 0;
  }
}

/** Turns a stream of onset strengths into hits. */
class Hits {
  env = 0;
  private last = 1e9;
  private top = 0;
  private readonly k: number;
  private readonly gap: number;
  private readonly tau: number;
  constructor(k: number, gap: number, tau: number) {
    this.k = k;
    this.gap = gap;
    this.tau = tau;
  }
  /** Looks one step back, so a hit is only called at its peak. */
  step(r: Ring, dt: number) {
    this.last += dt;
    const v = r.ago(1);
    this.top = Math.max(this.top * Math.exp(-dt / 12), v);
    const hit = v > r.ago(0) && v >= r.ago(2) && this.last > this.gap && v > r.mean(150) * this.k + this.top * 0.13;
    if (hit) {
      this.env = 1;
      this.last = 0;
    } else this.env *= Math.exp(-dt / this.tau);
    return hit;
  }
}

/**
 * Follows music it has never heard: finds the beat, counts bars and senses what the song is up to.
 * Used for microphones, other browser tabs and recordings too long to learn.
 */
export class LiveEar {
  readonly out: Signals = quietSignals();
  bpm = 0;
  /** 0..1 how sure it is about the beat. */
  confidence = 0;
  moment: Moment = 'quiet';
  /** Seconds since the moment last changed. */
  since = 0;
  /** True for one frame when the music slams back in. */
  drop = false;
  /** Slow and sparse: treat it as a ballad. */
  soft = false;
  /** Run this many seconds ahead of what is heard, to make up for the time it takes to listen. */
  lead = 0;
  /** Set this to have the tempo double-checked every few seconds. */
  study: ((e: Excerpt) => Promise<Verdict>) | null = null;

  private readonly buf: Float32Array<ArrayBuffer>;
  private readonly fps: number;
  private readonly fft = new RealFFT(N);
  private readonly mag = new Float32Array(N / 2);
  private readonly frame = new Float32Array(N);
  private readonly edges: number[] = [];
  private readonly spec: number[] = [];
  private readonly cur = new Float32Array(NB);
  private readonly p1 = new Float32Array(NB);
  private readonly p2 = new Float32Array(NB);
  private readonly onset: Ring;
  private readonly lows: Ring;
  private readonly mids: Ring;
  private readonly highs: Ring;
  private readonly kick = new Hits(1.7, 0.13, 0.13);
  private readonly snare = new Hits(2.2, 0.13, 0.12);
  private readonly hat = new Hits(1.4, 0.075, 0.06);
  private readonly tops = { low: 1e-4, mid: 1e-4, high: 1e-4, loud: 1e-3 };
  private readonly specTop = new Float32Array(16).fill(1e-3);
  private readonly grid = new Float32Array(221);
  private lastT = -1;
  private rest = 0;
  private wait = 0;
  private miss = 0;
  private clock = 0;
  private lock = 0;
  private lockAt = -99;
  private askAt = 6;
  private asking = false;
  private spb = 0.5;
  private beat = 0;
  private readonly bar = new Float32Array(4);
  private lastBeat = -1;
  private silent = 0;
  private ref = -60;
  private slam = false;
  private heard = 0;
  private thump = 0;
  private bassTop = 0;
  private flip = 0;
  private full = 0;
  private full30 = 0;
  private fullTop = 0;
  private half = 0;
  private loud3 = -60;
  private bass = 0;
  private bass4 = 0;
  private bright = 0;
  private bright8 = 0;
  private rate = 0;
  private rate20 = 0;
  private want: Moment = 'quiet';
  private wantFor = 0;

  private readonly tap: Tap;
  private readonly sampleRate: number;
  constructor(tap: Tap, sampleRate: number) {
    this.tap = tap;
    this.sampleRate = sampleRate;
    this.buf = new Float32Array(tap.fftSize);
    const sr = sampleRate / 2;
    this.fps = sr / HOP;
    const size = Math.ceil(PAST * this.fps);
    this.onset = new Ring(size);
    this.lows = new Ring(size);
    this.mids = new Ring(size);
    this.highs = new Ring(size);
    const hz = sr / N;
    for (let i = 0; i <= NB; i++) this.edges.push(Math.max(1 + i, Math.round((38 * (10000 / 38) ** (i / NB)) / hz)));
    for (let i = 0; i <= 16; i++) this.spec.push(Math.max(1 + i, Math.round((32 * (10400 / 32) ** (i / 16)) / hz)));
  }

  /** `time` is the audio clock in seconds: it says how much sound is new since the last frame. */
  update(time: number, dt: number): Signals {
    const o = this.out;
    this.drop = false;
    if (this.lastT < 0 || time < this.lastT) this.lastT = time;
    let fresh = Math.round((time - this.lastT) * this.sampleRate) + this.rest;
    this.lastT = time;
    fresh = Math.min(fresh, this.buf.length - 2);
    if (fresh >= HOP * 2) {
      this.tap.getFloatTimeDomainData(this.buf);
      const hops = Math.floor(fresh / (HOP * 2));
      this.rest = fresh - hops * HOP * 2;
      const end = this.buf.length - this.rest;
      for (let h = hops; h > 0; h--) this.hop(end - (h - 1) * HOP * 2);
    } else this.rest = fresh;

    this.wait -= dt;
    this.clock += dt;
    if (this.wait <= 0 && this.onset.n > this.fps * 2.5) {
      this.wait = 0.35;
      this.track();
    }
    if (this.study && !this.asking && this.clock > this.askAt && this.silent < 1 && this.onset.n > this.fps * 5.5) this.ask();
    const quiet = this.silent > 1.2;
    if (!quiet) this.beat += dt / this.spb;
    this.count();
    this.sense(dt, quiet);

    o.t += dt;
    o.playing = !quiet;
    o.beat = this.beat + this.lead / this.spb;
    o.spb = this.spb;
    o.meter = 4;
    o.energy = damp(o.energy, quiet ? 0 : this.level(), 3, dt);
    return o;
  }

  /** One 11 ms step; `end` is one past the newest sample to use. */
  private hop(end: number) {
    const x = this.buf;
    const y = this.frame;
    const a = end - N * 2;
    let e = 0;
    for (let i = 0; i < N; i++) {
      const k = a + i * 2;
      // Halve the rate with a short filter, keeping the drums crisp.
      const v = k > 0 && k + 2 < x.length ? 0.25 * x[k - 1] + 0.5 * x[k] + 0.25 * x[k + 1] : 0;
      y[i] = v;
      if (i >= N - HOP * 2) e += v * v;
    }
    const rms = Math.sqrt(e / (HOP * 2));
    this.fft.mag(y, 0, this.mag);
    const m = this.mag;
    const dt = 1 / this.fps;
    this.heard += dt;
    let all = 0;
    let lo = 0;
    let mi = 0;
    let hi = 0;
    for (let b = 0; b < NB; b++) {
      let s = 0;
      const z = Math.max(this.edges[b] + 1, this.edges[b + 1]);
      for (let k = this.edges[b]; k < z; k++) s += m[k];
      const v = Math.log1p((s / Math.sqrt(z - this.edges[b])) * 900);
      const d = v - this.p2[b];
      if (d > 0) {
        all += d;
        if (b < 5) lo += d;
        else if (b >= 9 && b < 18) mi += d;
        else if (b >= 18) hi += d;
      }
      this.cur[b] = v;
    }
    this.p2.set(this.p1);
    this.p1.set(this.cur);
    this.onset.push(all + lo * 1.2);
    this.lows.push(lo);
    this.mids.push(mi * 0.7 + hi * 0.6);
    this.highs.push(hi);
    const o = this.out;
    const hit = this.kick.step(this.lows, dt);
    const s = this.snare.step(this.mids, dt);
    const h = this.hat.step(this.highs, dt);
    this.rate = damp(this.rate, (s ? 1 : 0) + (h ? 1 : 0), 0.7, dt);

    const sum = (f0: number, f1: number) => {
      const hz = this.sampleRate / 2 / N;
      let q = 0;
      for (let k = Math.max(1, Math.round(f0 / hz)); k < f1 / hz && k < N / 2; k++) q += m[k] * m[k];
      return Math.sqrt(q);
    };
    const T = this.tops;
    const rel = (key: keyof typeof T, v: number, pow: number) => {
      T[key] = Math.max(T[key] * Math.exp(-dt / 25), v, 1e-4);
      return sat(v / T[key]) ** pow;
    };
    o.low = rel('low', sum(40, 150), 0.95);
    o.mid = rel('mid', sum(300, 3000), 0.8);
    o.high = rel('high', sum(4500, 10800), 0.8);
    o.loud = rel('loud', rms, 0.9);
    o.kick = this.kick.env * sat(o.low * 1.6 + 0.15);
    o.snare = this.snare.env * sat(o.mid * 1.5 + 0.1);
    o.hat = this.hat.env * sat(o.high * 1.6 + 0.1);
    let top = 1e-4;
    for (let k = 0; k < 16; k++) top = Math.max(top, this.specTop[k]);
    for (let k = 0; k < 16; k++) {
      let q = 0;
      for (let j = this.spec[k]; j < Math.min(N / 2, Math.max(this.spec[k] + 1, this.spec[k + 1])); j++) q = Math.max(q, m[j]);
      q *= 1 + k * 0.42;
      this.specTop[k] = Math.max(this.specTop[k] * Math.exp(-dt / 20), q);
      o.spec[k] = sat(q / (this.specTop[k] * 0.85 + top * 0.03)) ** 0.62;
    }

    const db = 20 * Math.log10(rms + 1e-6);
    this.silent = db < -58 ? this.silent + dt : 0;
    if (this.silent > 0.3) return;
    this.loud3 = damp(this.loud3, db, 0.9, dt);
    this.ref = Math.max(this.ref - dt * 0.12, this.loud3);
    this.bassTop = Math.max(this.bassTop * Math.exp(-dt / 60), this.bass4);
    if (hit && o.low > 0.45) {
      const gap = this.heard - this.thump;
      if (gap > Math.max(0.85, this.spb * 1.8) && this.bass4 < this.bassTop * 0.72 && db > this.ref - 5 && this.onset.ago(1) > this.onset.mean(Math.round(this.fps * 3)) * 1.9) this.slam = true;
      this.thump = this.heard;
    }
    this.bass = damp(this.bass, o.low, 4, dt);
    this.bass4 = damp(this.bass4, o.low, 0.45, dt);
    this.bright = damp(this.bright, o.high, 1.6, dt);
    this.bright8 = damp(this.bright8, o.high, 0.16, dt);
    this.rate20 = damp(this.rate20, this.rate, 0.08, dt);
  }

  private ask() {
    this.asking = true;
    const m = this.onset.n;
    const n = Math.floor((m / this.fps) * FPS);
    const take = (r: Ring) =>
      Float32Array.from({ length: n }, (_, i) => {
        const p = m - 1 - ((n - 1 - i) * this.fps) / FPS;
        const a = Math.floor(p);
        const u = p - a;
        return r.ago(m - 1 - a) * (1 - u) + r.ago(Math.max(0, m - 2 - a)) * u;
      });
    const sent = this.clock;
    this.study!({ onset: take(this.onset), low: take(this.lows), mid: take(this.mids), high: take(this.highs), seconds: n / FPS })
      .then((v) => {
        if (v.confidence < 0.12 || !v.bpm) return;
        // Half or double the current count is a matter of taste: do not keep changing it.
        const r = v.bpm / this.lock;
        if (this.lock && (Math.abs(r - 2) < 0.05 || Math.abs(r - 0.5) < 0.02) && ++this.half < 4) v.bpm = this.lock;
        else this.half = 0;
        const same = Math.abs(this.lock / v.bpm - 1) < 0.02;
        this.lock = v.bpm;
        this.lockAt = this.clock;
        this.confidence = Math.max(this.confidence, sat(v.confidence * 1.4));
        // Follow at once: this answer has heard far more music than the quick look.
        if (Math.abs(this.bpm / v.bpm - 1) > 0.02) {
          this.bpm = v.bpm;
          this.spb = 60 / v.bpm;
          this.grid.fill(0);
        }
        const past = (this.clock - sent + v.last) / this.spb;
        // On the beat or between the beats? Changing its mind about that takes three answers in a row.
        const off = Math.abs(fract(past - fract(this.beat) + 0.5) - 0.5) > 0.22;
        this.flip = off ? this.flip + 1 : 0;
        if (!same || !off || this.flip > 2) this.align(past, 1);
      })
      .catch(() => {})
      .finally(() => {
        this.asking = false;
        this.askAt = this.clock + (this.onset.n < this.onset.size ? 3 : 5);
      });
  }

  /** `past` beats ago there was a beat: nudge the clock towards that. */
  private align(past: number, trust: number) {
    const err = fract(past - fract(this.beat) + 0.5) - 0.5;
    if (Math.abs(err) < 0.22) {
      this.miss = 0;
      this.beat += err * 0.4;
    } else if (++this.miss * trust > 2 || trust >= 1) {
      // A big disagreement has to repeat before the show follows it, unless it comes from the full analysis.
      this.miss = 0;
      this.beat += err;
    }
  }

  /** Find the tempo and where the beats fall in the last few seconds. */
  private track() {
    const n = Math.min(this.onset.n, Math.round(QUICK * this.fps));
    const f = this.fps;
    const w = new Float32Array(n);
    // Subtract a moving average, so only the attacks are left.
    const half = Math.round(f * 0.3);
    const x = Float32Array.from({ length: n }, (_, i) => this.onset.ago(n - 1 - i));
    let run = 0;
    for (let i = 0; i < Math.min(n, half); i++) run += x[i];
    let power = 1e-6;
    for (let i = 0; i < n; i++) {
      if (i + half < n) run += x[i + half];
      if (i - half - 1 >= 0) run -= x[i - half - 1];
      w[i] = Math.max(0, x[i] - (run / Math.min(half * 2 + 1, n)) * 1.05);
      power += w[i] * w[i];
    }
    const locked = this.lock > 0 && this.clock - this.lockAt < 14;
    let bpm = this.lock;
    let best = 0;
    if (!locked) {
    const maxLag = Math.min(n - 10, Math.ceil(f * 3.6));
    const ac = new Float32Array(maxLag + 2);
    for (let l = Math.floor(f * 0.2); l <= maxLag; l++) {
      let s = 0;
      for (let i = l; i < n; i++) s += w[i] * w[i - l];
      ac[l] = (s / power) * (n / (n - l));
    }
    const at = (l: number) => {
      const i = Math.floor(l);
      return i + 1 <= maxLag ? ac[i] + (ac[i + 1] - ac[i]) * (l - i) : 0;
    };
    let bestV = 0;
    let mean = 0;
    const G = this.grid;
    for (let i = 0; i < G.length; i++) {
      const bpm = 70 + i / 2;
      const T = (60 / bpm) * f;
      const v = at(T) + 0.9 * at(2 * T) + 0.5 * at(3 * T) + 0.8 * at(4 * T) + 0.35 * at(T / 2);
      const prior = Math.exp(-0.5 * (Math.log2(bpm / 122) / 0.55) ** 2);
      // Staying with a tempo that works beats chasing every fill.
      const stay = this.bpm && Math.abs(bpm - this.bpm) < 1.6 ? 1.12 : 1;
      G[i] = G[i] * 0.78 + v * prior * stay * 0.22;
      mean += G[i] / G.length;
      if (G[i] > bestV) {
        bestV = G[i];
        best = i;
      }
    }
    // Between the grid points.
    const a = G[Math.max(0, best - 1)];
    const c = G[Math.min(G.length - 1, best + 1)];
    const off = a + c - 2 * bestV < -1e-9 ? clamp((0.5 * (a - c)) / (a - 2 * bestV + c), -0.5, 0.5) : 0;
    bpm = 70 + (best + off) / 2;
    this.confidence = damp(this.confidence, sat((bestV / (mean + 1e-6) - 1.25) / 1.1) * 0.7, 1.2, 0.35);
    }

    // Refine tempo and phase together: which evenly spaced comb of beats collects the most attacks?
    let top = -1;
    let phase = 0;
    const span = locked ? 0.4 : 1;
    for (let d = -span; d <= span + 0.001; d += span / 4) {
      const T = (60 / (bpm + d)) * f;
      const beats = Math.min(16, Math.floor((n - 2) / T));
      for (let p = 0; p < T; p += 1) {
        let s = 0;
        for (let k = 0; k < beats; k++) {
          const q = n - 1 - p - k * T;
          const i = Math.floor(q);
          if (i < 1) break;
          const u = q - i;
          s += Math.max(w[i] * (1 - u) + (w[i + 1] ?? 0) * u, 0.6 * w[i - 1], 0.6 * (w[i + 1] ?? 0)) * 0.95 ** k;
        }
        s *= 1 - Math.abs(d) * 0.03;
        if (s > top) {
          top = s;
          phase = p;
          best = d;
        }
      }
    }
    bpm += best;
    this.bpm = this.bpm && Math.abs(bpm - this.bpm) < 3 ? this.bpm + (bpm - this.bpm) * 0.3 : bpm;
    this.spb = 60 / this.bpm;
    // Attacks show up about half a window late; `phase` frames ago there was a beat.
    // Once the full analysis has spoken, this only fine-tunes.
    this.align((phase + 1.4) / f / this.spb, locked ? 0 : 0.99);
  }

  /** Work out which beat is the "one". */
  private count() {
    const b = Math.floor(this.beat);
    if (b === this.lastBeat) return;
    this.lastBeat = b;
    // The beat that just ended: how hard did it hit?
    const k = Math.round(this.spb * this.fps);
    let hit = 0;
    for (let j = Math.max(0, k - 5); j <= k + 5; j++) hit = Math.max(hit, this.onset.ago(j));
    const i = mod(b - 1, 4);
    this.bar[i] = this.bar[i] * 0.9 + (hit / (this.onset.mean(400) + 1e-3)) * 0.1;
    let best = 0;
    for (let q = 1; q < 4; q++) if (this.bar[q] > this.bar[best]) best = q;
    if (best && this.bar[best] > this.bar[0] * 1.14) this.shift(best);
  }
  /** Move the "one" by whole beats. */
  private shift(q: number) {
    const o = Float32Array.from(this.bar);
    for (let i = 0; i < 4; i++) this.bar[i] = o[(i + q) % 4];
    this.beat -= q;
    this.lastBeat -= q;
  }

  /** How much is going on, against the most this source has done lately. */
  private level() {
    return sat(0.25 + 0.75 * sat((this.full / Math.max(0.2, this.fullTop) - 0.55) / 0.4));
  }

  private sense(dt: number, quiet: boolean) {
    this.since += dt;
    this.soft = this.bpm > 0 && this.bpm < 96 && this.rate20 < 0.05;
    if (quiet) {
      this.slam = false;
      if (this.moment !== 'quiet') this.set('quiet');
      return;
    }
    // Loud, bassy and bright all at once is what a chorus sounds like, whatever the music.
    const f = 0.35 * sat(1 + (this.loud3 - this.ref) / 6) + 0.3 * sat(this.bass * 1.3) + 0.35 * this.bright;
    this.full = this.full ? damp(this.full, f, 2.5, dt) : f;
    this.full30 = this.full30 ? damp(this.full30, this.full, 1 / 30, dt) : this.full;
    this.fullTop = Math.max(damp(this.fullTop, this.full, 1 / 80, dt), this.full);
    const bar = this.spb * 4;

    // The music slams in after a stretch without bass: that is the drop, and nobody waits for the bar line.
    if (this.slam) {
      this.slam = false;
      if (this.since > 3 || this.moment === 'build' || this.moment === 'calm') {
        this.drop = true;
        this.set('peak');
        const near = Math.round(this.beat);
        if (Math.abs(this.beat - near) < 0.35) {
          // A drop is always on the one.
          const q = mod(near, 4);
          if (q) this.shift(q);
          const top = Math.max(...this.bar);
          for (let i = 0; i < 4; i++) this.bar[i] = i ? Math.min(this.bar[i], top * 0.7) : top;
        }
        return;
      }
    }
    const rel = this.full / Math.max(0.2, this.fullTop);
    const hollow = this.bass < 0.27;
    const rising = this.bright > this.bright8 * 1.18 + 0.03 || this.rate > this.rate20 * 1.5 + 0.012;
    let m: Moment = this.moment;
    switch (this.moment) {
      case 'quiet':
        m = 'groove';
        break;
      case 'peak':
        // Even the best chorus has to end some time.
        if (rel < 0.72 || (hollow && this.bass4 < 0.3)) m = 'calm';
        else if (rel < 0.86 || this.since > bar * 28) m = 'groove';
        break;
      case 'groove':
        if (hollow && rising && this.since > bar * 4) m = 'build';
        else if (rel < 0.74 || (hollow && this.bass4 < 0.26)) m = 'calm';
        else if (this.clock > 30 && (this.full > this.full30 + 0.08 || (this.since > bar * 16 && rel > 0.9))) m = 'peak';
        break;
      case 'calm':
        if (hollow && rising && this.since > bar * 2) m = 'build';
        else if (rel > 0.84 && !hollow) m = this.full > this.full30 + 0.08 && this.clock > 30 ? 'peak' : 'groove';
        break;
      case 'build':
        if (rel > 0.84 && !hollow) m = 'groove';
        else if (this.since > bar * 16 || (!rising && this.since > bar * 8)) m = 'calm';
        break;
    }
    if (m === this.moment) {
      this.wantFor = 0;
      return;
    }
    if (m !== this.want) {
      this.want = m;
      this.wantFor = 0;
    }
    this.wantFor += dt;
    if (this.moment === 'quiet') {
      if (this.wantFor > 0.2) this.set(m);
      return;
    }
    // Change on the bar line, once it is clear the change is real.
    const phase = fract(this.beat / 4);
    if (this.wantFor > (m === 'peak' ? bar * 0.5 : bar) && this.since > bar * 2 && phase < 0.1) this.set(m);
  }
  private set(m: Moment) {
    this.moment = m;
    this.since = 0;
    this.wantFor = 0;
  }
}
