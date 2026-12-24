import { FPS, whiten } from './features.ts';

const TAU = Math.PI * 2;

export interface Beats {
  bpm: number;
  confidence: number;
  steady: boolean;
  /** seconds */
  times: Float32Array;
}

function smooth(o: Float32Array, sigma: number): Float32Array {
  const r = Math.ceil(sigma * 3);
  const k = Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / sigma) ** 2));
  const s = k.reduce((a, b) => a + b, 0);
  const out = new Float32Array(o.length);
  for (let i = 0; i < o.length; i++) {
    let v = 0;
    for (let j = -r; j <= r; j++) {
      const q = i + j;
      if (q >= 0 && q < o.length) v += o[q] * k[j + r];
    }
    out[i] = v / s;
  }
  return out;
}

/** Strength and phase of one exact frequency in the onset curve. */
function tone(o: Float32Array, hz: number, a = 0, b = o.length): [number, number] {
  const w = (TAU * hz) / FPS;
  // Rotate a phasor instead of calling sin/cos per frame.
  let cr = Math.cos(w * a);
  let ci = -Math.sin(w * a);
  const dr = Math.cos(w);
  const di = -Math.sin(w);
  let re = 0;
  let im = 0;
  for (let i = a; i < b; i++) {
    re += o[i] * cr;
    im += o[i] * ci;
    const t = cr * dr - ci * di;
    ci = cr * di + ci * dr;
    cr = t;
    if ((i & 1023) === 1023) {
      const m = Math.hypot(cr, ci);
      cr /= m;
      ci /= m;
    }
  }
  return [re, im];
}

/** How hard the drums hit at a moment, forgiving a frame or two. */
function hitAt(o: Float32Array, t: number): number {
  const c = Math.round(t * FPS);
  let m = 0;
  for (let k = c - 2; k <= c + 2; k++) if (k >= 0 && k < o.length) m = Math.max(m, o[k]);
  return Math.min(m, 5);
}

/**
 * Is the count twice too fast or twice too slow? A drummer answers that: when kick and snare only ever land on
 * every other beat and nothing happens in between, the real beat is half as fast.
 */
function octave(times: Float32Array, bpm: number, low: Float32Array, mid: Float32Array, high: Float32Array): 0.5 | 1 | 2 {
  const n = times.length;
  if (n < 24) return 1;
  let on = 1e-6;
  let between = 0;
  let drumsOn = 1e-6;
  let drumsBetween = 0;
  const side = [1e-6, 1e-6];
  for (let i = 0; i + 1 < n; i++) {
    const t = times[i];
    const h = (t + times[i + 1]) / 2;
    const d = hitAt(low, t) + hitAt(mid, t);
    const e = hitAt(low, h) + hitAt(mid, h);
    drumsOn += d;
    drumsBetween += e;
    on += d + hitAt(high, t);
    between += e + hitAt(high, h);
    side[i & 1] += d;
  }
  const alternate = Math.abs(side[0] - side[1]) / (side[0] + side[1]);
  if (bpm >= 128) {
    const empty = 0.35 - between / on;
    if (alternate + empty * 0.8 + Math.max(0, bpm - 150) * 0.005 > 0.42) return 0.5;
  }
  // Drum and bass counted at half speed: a kick, then nothing, with the snares falling in the gaps.
  if (bpm <= 93 && (drumsBetween / drumsOn > 0.95 || (alternate > 0.45 && drumsBetween / drumsOn > 0.45))) return 2;
  return 1;
}

export function trackBeats(onset: Float32Array, onLow: Float32Array, onMid: Float32Array, onHigh: Float32Array, duration: number): Beats {
  const n = onset.length;
  const mix = new Float32Array(n);
  for (let i = 0; i < n; i++) mix[i] = onset[i] + onLow[i] * 0.7;
  const env = smooth(mix, 1.1);

  // 1. Rough tempo from how well the song lines up with itself.
  const maxLag = Math.min(n - 1, Math.round(FPS * 4.2));
  const ac = new Float32Array(maxLag + 1);
  for (let l = 0; l <= maxLag; l++) {
    let s = 0;
    for (let i = l; i < n; i++) s += env[i] * env[i - l];
    ac[l] = s / (n - l);
  }
  let mean = 0;
  for (let l = 20; l <= maxLag; l++) mean += ac[l];
  mean /= Math.max(1, maxLag - 19);
  const at = (p: number) => {
    const i = Math.floor(p);
    if (i + 1 > maxLag) return 0;
    return (ac[i] + (ac[i + 1] - ac[i]) * (p - i) - mean) / (ac[0] - mean + 1e-9);
  };
  const cands: { bpm: number; s: number }[] = [];
  const score = (bpm: number) => {
    const p = (60 * FPS) / bpm;
    const comb = at(p) + at(2 * p) * 0.7 + at(3 * p) * 0.3 + at(4 * p) * 0.75 - 0.35 * (at(p * 1.5) + at(p * 2.5));
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 124) / 0.62) ** 2);
    return comb * (0.35 + 0.65 * prior);
  };
  const curve: number[] = [];
  const b0 = 62;
  const db = 0.5;
  for (let b = b0; b <= 192; b += db) curve.push(score(b));
  for (let i = 1; i < curve.length - 1; i++)
    if (curve[i] >= curve[i - 1] && curve[i] > curve[i + 1]) cands.push({ bpm: b0 + i * db, s: curve[i] });
  cands.sort((a, b) => b.s - a.s);
  if (!cands.length) cands.push({ bpm: 120, s: 0 });

  // 2. Refine each candidate to a thousandth of a BPM over the whole song.
  const refine = (bpm: number) => {
    const f0 = bpm / 60;
    const step = 0.2 / Math.max(20, duration);
    let best = 0;
    let bf = f0;
    for (let f = f0 * 0.978; f <= f0 * 1.022; f += step) {
      const [a, b] = tone(env, f);
      const [c, d] = tone(env, f * 2);
      const v = Math.hypot(a, b) + 0.6 * Math.hypot(c, d);
      if (v > best) {
        best = v;
        bf = f;
      }
    }
    const val = (f: number) => {
      const [a, b] = tone(env, f);
      const [c, d] = tone(env, f * 2);
      const [e, g] = tone(env, f * 4);
      return Math.hypot(a, b) + 0.6 * Math.hypot(c, d) + 0.3 * Math.hypot(e, g);
    };
    let w = step;
    for (let k = 0; k < 9; k++) {
      const l = val(bf - w);
      const m = val(bf);
      const r = val(bf + w);
      if (l > m && l > r) bf -= w;
      else if (r > m) bf += w;
      w *= 0.55;
    }
    return bf;
  };
  let total = 1e-9;
  for (let i = 0; i < n; i++) total += env[i];

  // Producers work in whole (or half) BPM; snap when the whole song agrees.
  const snap = (f: number) => {
    const rough = f * 60;
    for (const target of [Math.round(rough), Math.round(rough * 2) / 2]) {
      const drift = Math.abs(target / 60 - f) * duration * (1 / f);
      if (Math.abs(target - rough) < 0.09 && drift < 0.045) return target / 60;
    }
    return f;
  };

  // 3. Does one fixed grid fit from start to end?
  const line = (f: number) => {
    const win = Math.round(FPS * 9);
    const hop = Math.round(FPS * 3);
    let sr = 0;
    let si = 0;
    let sw = 1e-9;
    let local = 0;
    let localN = 1e-9;
    for (let a = 0; a + win / 2 < n; a += hop) {
      const b = Math.min(n, a + win);
      const [re, im] = tone(env, f, a, b);
      const m = Math.hypot(re, im);
      let e = 1e-9;
      for (let i = a; i < b; i++) e += env[i];
      const coh = m / e;
      const w = m * coh;
      sr += (re / (m + 1e-9)) * w;
      si += (im / (m + 1e-9)) * w;
      sw += w;
      local += coh * e;
      localN += e;
    }
    return { agree: Math.hypot(sr, si) / sw, coherence: local / localN };
  };
  // Drum patterns can shift their weight between beats, so eighths and sixteenths get a say too. On those a live
  // drummer drifts apart within seconds while a machine stays locked.
  const fit = (f: number) => {
    const a = line(f);
    const b = line(f * 2);
    const c = line(f * 4);
    const d = line(f * 8);
    const agree = Math.max(a.agree, b.coherence > 0.1 ? b.agree : 0, c.coherence > 0.1 ? c.agree : 0, d.coherence > 0.1 ? d.agree : 0);
    const coherence = Math.max(a.coherence, 0.62 * b.coherence, 0.5 * c.coherence);
    const locked = (b.agree > 0.9 && c.agree > 0.9) || (d.agree > 0.9 && d.coherence > 0.1);
    const human = c.coherence > 0.1 && c.agree < 0.6;
    return { agree, steady: locked || (a.agree > 0.86 && !human), confidence: Math.max(0, Math.min(1, (coherence - 0.12) * 2.6)) * (0.55 + 0.45 * agree) };
  };

  let pick = { f: 2, s: -1 };
  for (const c of cands.slice(0, 5)) {
    const f = snap(refine(c.bpm));
    const [a, b] = tone(env, f);
    // The right count stays in step from the first bar to the last.
    const s = Math.max(0, c.s) * (0.6 + Math.min(1, (Math.hypot(a, b) / total) * 2.4)) * (0.45 + 0.55 * fit(f).agree);
    if (s > pick.s) pick = { f, s };
  }
  const first = follow(pick.f);
  const o = octave(first.times, pick.f * 60, onLow, onMid, onHigh);
  return o === 1 ? first : follow(pick.f * o);

  function follow(f: number): Beats {
    const T = 1 / f;
    const { steady, confidence } = fit(f);

    // Phase: fold the song onto one beat and find where the hits land.
    const foldPhase = (env2: Float32Array, freq: number) => {
      const H = 96;
      const hist = new Float32Array(H);
      for (let i = 0; i < n; i++) {
        const p = (i / FPS) * freq;
        const q = (p - Math.floor(p)) * H;
        const j = Math.floor(q);
        const u = q - j;
        hist[j % H] += env2[i] * (1 - u);
        hist[(j + 1) % H] += env2[i] * u;
      }
      const s = new Float32Array(H);
      for (let i = 0; i < H; i++) for (let k = -3; k <= 3; k++) s[i] += hist[(i + k + H) % H] * Math.exp(-0.5 * (k / 1.5) ** 2);
      let bi = 0;
      for (let i = 0; i < H; i++) if (s[i] > s[bi]) bi = i;
      const l = s[(bi + H - 1) % H];
      const r = s[(bi + 1) % H];
      const off = (0.5 * (l - r)) / (l - 2 * s[bi] + r - 1e-9);
      return (bi + Math.max(-0.5, Math.min(0.5, off))) / H / freq;
    };
    const kick = smooth(onLow, 1.0);
    const forPhase = new Float32Array(n);
    for (let i = 0; i < n; i++) forPhase[i] = env[i] * 0.5 + kick[i] * 1.1;

    // Flux peaks a touch before the ear hears the hit; measured against click tracks.
    const LATENCY = -0.0085;
    if (steady) {
      let t0 = foldPhase(forPhase, f) - LATENCY;
      t0 = ((t0 % T) + T) % T;
      // A song that starts right on the beat must not lose its first bar to rounding.
      if (t0 > T - 0.04) t0 -= T;
      const count = Math.max(1, Math.floor((duration - t0) / T) + 1);
      const times = new Float32Array(count);
      for (let i = 0; i < count; i++) times[i] = Math.max(0, t0 + i * T);
      return { bpm: f * 60, confidence, steady, times };
    }

    // 4. Human timing: follow the drummer with dynamic programming.
    const P = FPS * T;
    const back = new Int32Array(n);
    const cum = new Float32Array(n);
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, forPhase[i]);
    const tight = 90;
    const lo = Math.max(1, Math.round(P * 0.62));
    const hi = Math.round(P * 1.5);
    const pen = new Float32Array(hi + 1);
    for (let d = lo; d <= hi; d++) pen[d] = -tight * Math.log(d / P) ** 2;
    for (let i = 0; i < n; i++) {
      let b = -1e9;
      let bj = -1;
      for (let d = lo; d <= hi && d <= i; d++) {
        const v = cum[i - d] + pen[d];
        if (v > b) {
          b = v;
          bj = i - d;
        }
      }
      const own = (forPhase[i] / (peak + 1e-9)) * 5;
      if (bj < 0 || b < 0) {
        cum[i] = own;
        back[i] = -1;
      } else {
        cum[i] = own + b * 0.998;
        back[i] = bj;
      }
    }
    let end = n - 1;
    for (let i = Math.max(0, n - Math.round(P * 1.5)); i < n; i++) if (cum[i] > cum[end]) end = i;
    const frames: number[] = [];
    for (let i = end; i >= 0; i = back[i]) {
      frames.push(i);
      if (back[i] < 0) break;
    }
    frames.reverse();
    const t: number[] = frames.map((i) => {
      let b = i;
      for (let k = -2; k <= 2; k++) if (i + k >= 0 && i + k < n && forPhase[i + k] > forPhase[b]) b = i + k;
      return b / FPS - LATENCY;
    });
    // Light smoothing removes frame quantisation without flattening real pushes and pulls.
    for (let pass = 0; pass < 2; pass++)
      for (let i = 1; i < t.length - 1; i++) t[i] = t[i] * 0.6 + (t[i - 1] + t[i + 1]) * 0.2;
    while (t.length > 1 && t[0] - (t[1] - t[0]) > 0) t.unshift(t[0] - (t[1] - t[0]));
    while (t.length > 1 && t[t.length - 1] + T < duration) t.push(t[t.length - 1] + (t[t.length - 1] - t[t.length - 2] || T));
    if (t.length < 2) for (let k = 0; k * T < duration; k++) t[k] = k * T;
    const span = t[t.length - 1] - t[0];
    return { bpm: span > 0 ? (60 * (t.length - 1)) / span : f * 60, confidence, steady, times: Float32Array.from(t) };
  }
}

/**
 * Beats from a tempo somebody wrote down, for songs that change it on the way. Listening only fixes where exactly the
 * bars begin. Between two tempos the last bar is stretched a little, so that the count of bars goes on unbroken.
 */
export function countBy(parts: { from: number; bpm: number; one: number }[], onset: Float32Array, onLow: Float32Array, duration: number): Beats & { phase: number } {
  const n = onset.length;
  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) v[i] = Math.min(5, onset[i]) + Math.min(5, onLow[i]) * 1.2;
  const env = smooth(v, 0.9);
  const at = (t: number) => {
    const p = (t - 0.0085) * FPS;
    const i = Math.floor(p);
    return i < 0 || i + 1 >= n ? 0 : env[i] + (env[i + 1] - env[i]) * (p - i);
  };
  const times: number[] = [];
  let phase = 0;
  parts.forEach(({ from, bpm, one }, i) => {
    const T = 60 / bpm;
    const until = parts[i + 1]?.from ?? duration;
    // Move the count by a few milliseconds to where the hits are.
    let shift = 0;
    let top = -1;
    for (let d = -0.04; d <= 0.0401; d += 0.002) {
      let s = 0;
      for (let k = Math.ceil((from - one - d) / (T / 2)); one + d + (k * T) / 2 < until; k++) s += at(one + d + (k * T) / 2) * (k % 2 ? 0.5 : 1);
      if (s > top) [top, shift] = [s, d];
    }
    const o = one + shift;
    if (!i) {
      const first = Math.ceil((from - o) / T - 0.02);
      phase = ((-first % 4) + 4) % 4;
      for (let k = first; o + k * T < until; k++) times.push(Math.max(0, o + k * T));
      return;
    }
    // The first bar of the new tempo, and the last one of the old.
    const start = o + Math.ceil((from - o) / (4 * T) - 0.02) * 4 * T;
    while (times.length && ((times.length - 1 - phase) % 4 !== 0 || start - times[times.length - 1] < 2.6 * T)) times.pop();
    const last = times[times.length - 1];
    const beats = Math.max(1, Math.round((start - last) / (4 * T))) * 4;
    for (let k = 1; k < beats; k++) times.push(last + ((start - last) * k) / beats);
    for (let t = start; t < until; t += T) times.push(t);
  });
  const longest = parts.map((p, i) => ({ bpm: p.bpm, len: (parts[i + 1]?.from ?? duration) - p.from })).sort((a, b) => b.len - a.len)[0];
  return { bpm: longest.bpm, confidence: 0.9, steady: parts.length === 1, times: Float32Array.from(times), phase };
}

export { smooth as smoothCurve };

/** The tempo of an excerpt from a live source: same method, but it only has to hold for the last few seconds. */
export function hearTempo(e: { onset: Float32Array; low: Float32Array; mid: Float32Array; high: Float32Array; seconds: number }) {
  const b = trackBeats(whiten(e.onset), whiten(e.low), whiten(e.mid), whiten(e.high), e.seconds);
  const T = 60 / b.bpm;
  let last = b.times[b.times.length - 1] ?? 0;
  while (last + T <= e.seconds) last += T;
  return { bpm: b.bpm, confidence: b.confidence, last: e.seconds - last };
}
