import { RealFFT } from './fft.ts';

export const SR = 22050;
export const HOP = 256;
export const FPS = SR / HOP;
export const NB = 36;

/** Windowed-sinc resampler, good enough for analysis and quick. */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (Math.abs(from - to) < 1) return x;
  const ratio = from / to;
  const n = Math.floor(x.length / ratio);
  const out = new Float32Array(n);
  const cutoff = Math.min(1, to / from) * 0.94;
  const half = Math.ceil(7 / cutoff);
  // Tabulated kernel.
  const RES = 256;
  const size = half * RES + 2;
  const table = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const t = i / RES;
    const s = t === 0 ? 1 : Math.sin(Math.PI * t * cutoff) / (Math.PI * t * cutoff);
    const w = 0.5 + 0.5 * Math.cos((Math.PI * Math.min(t, half)) / half);
    table[i] = s * w * cutoff;
  }
  for (let i = 0; i < n; i++) {
    const p = i * ratio;
    const c = Math.floor(p);
    let a = Math.max(0, c - half + 1);
    const b = Math.min(x.length - 1, c + half);
    let s = 0;
    for (; a <= b; a++) s += x[a] * table[(Math.abs(p - a) * RES + 0.5) | 0];
    out[i] = s;
  }
  return out;
}

export interface Features {
  n: number;
  /** log band energies, NB per frame */
  bands: Float32Array;
  rms: Float32Array;
  sub: Float32Array;
  low: Float32Array;
  mid: Float32Array;
  high: Float32Array;
  centroid: Float32Array;
  flat: Float32Array;
  onset: Float32Array;
  onLow: Float32Array;
  onMid: Float32Array;
  onHigh: Float32Array;
  /** 12 per frame, at a slower rate */
  chroma: Float32Array;
  bassChroma: Float32Array;
  chromaHop: number;
  chromaN: number;
  spec16: Float32Array;
}

const melEdges = (n: number, f0: number, f1: number) => {
  const m = (f: number) => 1127 * Math.log(1 + f / 700);
  const im = (v: number) => 700 * (Math.exp(v / 1127) - 1);
  const a = m(f0);
  const b = m(f1);
  return Array.from({ length: n + 2 }, (_, i) => im(a + ((b - a) * i) / (n + 1)));
};

export async function extract(x: Float32Array, tick: (p: number) => void | Promise<void>): Promise<Features> {
  const N = 1024;
  const fft = new RealFFT(N);
  const n = Math.max(1, Math.floor(x.length / HOP));
  const bins = N / 2;
  const mag = new Float32Array(bins);
  const f: Features = {
    n,
    bands: new Float32Array(n * NB),
    rms: new Float32Array(n),
    sub: new Float32Array(n),
    low: new Float32Array(n),
    mid: new Float32Array(n),
    high: new Float32Array(n),
    centroid: new Float32Array(n),
    flat: new Float32Array(n),
    onset: new Float32Array(n),
    onLow: new Float32Array(n),
    onMid: new Float32Array(n),
    onHigh: new Float32Array(n),
    chroma: new Float32Array(0),
    bassChroma: new Float32Array(0),
    chromaHop: 2048,
    chromaN: 0,
    spec16: new Float32Array(n * 16),
  };

  // Triangular bands, plus three extra low ones so kicks and basslines separate.
  const edges = melEdges(NB, 28, 10500);
  const hz = SR / N;
  const tri: { a: number; w: number[] }[] = [];
  for (let b = 0; b < NB; b++) {
    const [l, c, r] = [edges[b], edges[b + 1], edges[b + 2]];
    const a = Math.max(1, Math.floor(l / hz));
    const e = Math.min(bins - 1, Math.ceil(r / hz));
    const w: number[] = [];
    let sum = 0;
    for (let k = a; k <= e; k++) {
      const q = k * hz;
      const v = Math.max(0, q < c ? (q - l) / (c - l) : (r - q) / (r - c));
      w.push(v);
      sum += v;
    }
    if (sum < 0.5) {
      w.length = 0;
      w.push(1);
      tri.push({ a: Math.max(1, Math.round(c / hz)), w });
    } else tri.push({ a, w: w.map((v) => v / Math.max(1, sum * 0.35)) });
  }
  const logEdges = Array.from({ length: 17 }, (_, i) => Math.round((32 * Math.pow(10400 / 32, i / 16)) / hz));
  for (let i = 1; i < 17; i++) if (logEdges[i] <= logEdges[i - 1]) logEdges[i] = logEdges[i - 1] + 1;
  const bin = (q: number) => Math.max(1, Math.round(q / hz));
  const B = { sub: [bin(25), bin(62)], low: [bin(40), bin(150)], mid: [bin(300), bin(3000)], high: [bin(4500), bin(10800)] };

  for (let i = 0; i < n; i++) {
    const start = i * HOP - N / 2;
    fft.mag(x, start, mag);
    for (let b = 0; b < NB; b++) {
      const t = tri[b];
      let s = 0;
      for (let k = 0; k < t.w.length; k++) s += mag[t.a + k] * t.w[k];
      f.bands[i * NB + b] = Math.log1p(s * 900);
    }
    let e = 0;
    const a0 = Math.max(0, i * HOP - HOP);
    const a1 = Math.min(x.length, i * HOP + HOP);
    for (let k = a0; k < a1; k++) e += x[k] * x[k];
    f.rms[i] = Math.sqrt(e / Math.max(1, a1 - a0));
    const sum = (r: number[]) => {
      let s = 0;
      for (let k = r[0]; k < r[1]; k++) s += mag[k] * mag[k];
      return Math.sqrt(s);
    };
    f.sub[i] = sum(B.sub);
    f.low[i] = sum(B.low);
    f.mid[i] = sum(B.mid);
    f.high[i] = sum(B.high);
    let num = 0;
    let den = 1e-9;
    let ls = 0;
    let as = 1e-9;
    for (let k = 4; k < bins; k++) {
      num += mag[k] * k * hz;
      den += mag[k];
      ls += Math.log(mag[k] + 1e-7);
      as += mag[k];
    }
    f.centroid[i] = num / den;
    f.flat[i] = Math.exp(ls / (bins - 4)) / (as / (bins - 4));
    for (let k = 0; k < 16; k++) {
      let m = 0;
      for (let j = logEdges[k]; j < Math.min(bins, logEdges[k + 1]); j++) m = Math.max(m, mag[j]);
      f.spec16[i * 16 + k] = m * (1 + k * 0.42);
    }
    if ((i & 2047) === 2047) await tick((i / n) * 0.7);
  }

  // Onset strength: rises in each band compared with a slightly blurred past frame.
  const lag = 2;
  for (let i = lag; i < n; i++) {
    let all = 0;
    let lo = 0;
    let mi = 0;
    let hi = 0;
    const c = i * NB;
    const p = (i - lag) * NB;
    for (let b = 0; b < NB; b++) {
      const ref = Math.max(f.bands[p + b], b > 0 ? f.bands[p + b - 1] : 0, b < NB - 1 ? f.bands[p + b + 1] : 0);
      const d = f.bands[c + b] - (b < 4 ? f.bands[p + b] : ref);
      if (d > 0) {
        all += d;
        if (b < 4) lo += d;
        else if (b >= 12 && b < 27) mi += d;
        else if (b >= 28) hi += d;
      }
    }
    // The flux of frame i describes a change centred between the two frames.
    const at = i - 1;
    f.onset[at] = all;
    f.onLow[at] = lo;
    f.onMid[at] = mi;
    f.onHigh[at] = hi;
  }

  // Chroma from a longer window.
  const NC = 4096;
  const fc = new RealFFT(NC);
  const mc = new Float32Array(NC / 2);
  const cn = Math.max(1, Math.floor(x.length / f.chromaHop));
  f.chromaN = cn;
  f.chroma = new Float32Array(cn * 12);
  f.bassChroma = new Float32Array(cn * 12);
  const hzc = SR / NC;
  const pc: { k: number; c: number; w: number; bass: boolean }[] = [];
  for (let k = bin2(55, hzc); k < bin2(2100, hzc); k++) {
    const midi = 69 + 12 * Math.log2((k * hzc) / 440);
    const near = Math.round(midi);
    const w = Math.exp(-Math.pow((midi - near) / 0.32, 2));
    pc.push({ k, c: ((near % 12) + 12) % 12, w, bass: k * hzc < 220 });
  }
  for (let i = 0; i < cn; i++) {
    fc.mag(x, i * f.chromaHop - NC / 2, mc);
    let s = 1e-6;
    let sb = 1e-6;
    for (const q of pc) {
      // Only spectral peaks carry pitch.
      const v = mc[q.k];
      if (v < mc[q.k - 1] || v < mc[q.k + 1]) continue;
      const a = Math.sqrt(v) * q.w;
      if (q.bass) {
        f.bassChroma[i * 12 + q.c] += a;
        sb += a;
      } else {
        f.chroma[i * 12 + q.c] += a;
        s += a;
      }
    }
    for (let c = 0; c < 12; c++) {
      f.chroma[i * 12 + c] /= s;
      f.bassChroma[i * 12 + c] /= sb;
    }
    if ((i & 255) === 255) await tick(0.7 + (i / cn) * 0.3);
  }
  return f;
}

const bin2 = (q: number, hz: number) => Math.max(1, Math.round(q / hz));

/** Subtract a moving average and normalise, so quiet passages still count. */
export function whiten(o: Float32Array, half = 26): Float32Array {
  const n = o.length;
  const out = new Float32Array(n);
  const cum = new Float64Array(n + 1);
  const cum2 = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    cum[i + 1] = cum[i] + o[i];
    cum2[i + 1] = cum2[i] + o[i] * o[i];
  }
  let g = 0;
  for (let i = 0; i < n; i++) g += o[i];
  g = (g / n) * 0.35 + 1e-6;
  const wide = half * 9;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n, i + half + 1);
    const m = (cum[b] - cum[a]) / (b - a);
    const c = Math.max(0, i - wide);
    const d = Math.min(n, i + wide + 1);
    const m2 = (cum[d] - cum[c]) / (d - c);
    const sd = Math.sqrt(Math.max(0, (cum2[d] - cum2[c]) / (d - c) - m2 * m2));
    out[i] = Math.max(0, o[i] - m) / (sd + g);
  }
  return out;
}
