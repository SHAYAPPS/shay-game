import { extract, FPS, NB, resample, SR, whiten, type Features } from './features.ts';
import { countBy, smoothCurve, trackBeats } from './tempo.ts';
import { GRID, MAP_VERSION, type Section, type SectionKind, type SongMap, type SongNotes, type Style } from './types.ts';

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

function percentile(a: ArrayLike<number>, p: number): number {
  const s = Float32Array.from(a).sort();
  if (!s.length) return 0;
  const i = clamp01(p) * (s.length - 1);
  const j = Math.floor(i);
  return s[j] + ((s[j + 1] ?? s[j]) - s[j]) * (i - j);
}

const norm = (a: Float32Array | number[], lo = 0.06, hi = 0.94): Float32Array => {
  const l = percentile(a, lo);
  const h = percentile(a, hi);
  return Float32Array.from(a, (v) => clamp01((v - l) / (h - l + 1e-9)));
};

const db = (x: number) => 20 * Math.log10(x + 1e-6);

function peaks(o: Float32Array, k: number, gap: number): number[] {
  // Adaptive threshold: stand out from the last couple of seconds.
  const half = Math.round(FPS * 1.6);
  const n = o.length;
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + o[i];
  const g = percentile(o, 0.97);
  const out: number[] = [];
  let last = -1e9;
  for (let i = 1; i < n - 1; i++) {
    if (o[i] < o[i - 1] || o[i] <= o[i + 1]) continue;
    const a = Math.max(0, i - half);
    const b = Math.min(n, i + half);
    const m = (cum[b] - cum[a]) / (b - a);
    if (o[i] < m * k + g * 0.13) continue;
    if (i - last < gap) {
      if (o[i] > o[last]) {
        out[out.length - 1] = i;
        last = i;
      }
      continue;
    }
    out.push(i);
    last = i;
  }
  return out;
}

const cosine = (a: Float32Array, i: number, b: Float32Array, j: number, d: number) => {
  let x = 0;
  let p = 1e-9;
  let q = 1e-9;
  for (let k = 0; k < d; k++) {
    const u = a[i + k];
    const v = b[j + k];
    x += u * v;
    p += u * u;
    q += v * v;
  }
  return x / Math.sqrt(p * q);
};

/** Integrated loudness: bass counts less than it measures, and pauses do not count at all. */
function loudness(left: Float32Array, right: Float32Array | null, sr: number): number {
  const hop = Math.round(sr * 0.4);
  const n = Math.floor(left.length / hop);
  const p = new Float64Array(Math.max(1, n));
  for (const x of right ? [left, right] : [left, left]) {
    const k = Math.exp((-2 * Math.PI * 60) / sr);
    const s = Math.exp((-2 * Math.PI * 1500) / sr);
    let hp = 0;
    let last = 0;
    let lp = 0;
    for (let b = 0; b < n; b++) {
      let e = 0;
      for (let i = b * hop, z = i + hop; i < z; i++) {
        hp = k * (hp + x[i] - last);
        last = x[i];
        lp = hp + (lp - hp) * s;
        // Highs up by about 4 dB above 1.5 kHz.
        const y = hp + (hp - lp) * 0.58;
        e += y * y;
      }
      p[b] += e / hop;
    }
  }
  const mean = (min: number) => {
    let s = 0;
    let c = 0;
    for (const v of p) if (v > min) { s += v; c++; }
    return c ? s / c : 1e-9;
  };
  const db10 = (v: number) => -2.8 + 10 * Math.log10(v + 1e-12);
  return db10(mean(mean(1e-7) * 0.1));
}

export interface AnalyzeInput {
  left: Float32Array;
  right: Float32Array | null;
  sampleRate: number;
}

/** Listen to the whole song and write down everything a lighting director would want to know. */
export async function analyzeSong(
  inp: AnalyzeInput,
  progress: (p: number, step: string) => void | Promise<void> = () => {},
  notes: SongNotes = {},
): Promise<SongMap> {
  await progress(0.02, 'Listening');
  const { left, right } = inp;
  const mono = new Float32Array(left.length);
  if (right) for (let i = 0; i < mono.length; i++) mono[i] = (left[i] + right[i]) * 0.5;
  else mono.set(left);
  let x = resample(mono, inp.sampleRate, SR);
  let pk = 1e-6;
  for (let i = 0; i < x.length; i += 7) pk = Math.max(pk, Math.abs(x[i]));
  const gain = 0.9 / pk;
  x = x.map((v) => v * gain);
  const duration = left.length / inp.sampleRate;
  await progress(0.1, 'Listening');
  const f = await extract(x, (p) => progress(0.1 + p * 0.6, 'Listening'));

  await progress(0.72, 'Finding the beat');
  const on = whiten(f.onset);
  const onLow = whiten(f.onLow);
  const onMid = whiten(f.onMid);
  const onHigh = whiten(f.onHigh);
  const counted = notes.tempo ? countBy(notes.tempo, on, onLow, duration) : null;
  const beat = counted ?? trackBeats(on, onLow, onMid, onHigh, duration);
  const beats = beat.times;

  await progress(0.82, 'Counting bars');
  const { meter, phase } = counted ? { meter: 4, phase: counted.phase } : findBars(f, beats, on, onLow, onMid, onHigh);
  const barsList: number[] = [];
  for (let i = phase; i < beats.length; i += meter) barsList.push(beats[i]);
  if (!barsList.length) barsList.push(0);
  const barLen = (meter * 60) / beat.bpm;
  const nBars = barsList.length;
  const barEnd = (i: number) => (i + 1 < nBars ? barsList[i + 1] : Math.min(duration, barsList[i] + barLen));

  await progress(0.88, 'Mapping sections');
  const kicksF = peaks(onLow, 1.7, Math.round(FPS * 0.13));
  const midHigh = new Float32Array(f.n);
  for (let i = 0; i < f.n; i++) midHigh[i] = onMid[i] * 0.7 + onHigh[i] * 0.6;
  const snaresF = peaks(midHigh, 2.3, Math.round(FPS * 0.13));
  const hatsF = peaks(onHigh, 1.35, Math.round(FPS * 0.075));
  // Drum hits per second in each bar.
  const hitsIn = (list: number[], a: number, b: number) => {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (list[m] < a) lo = m + 1;
      else hi = m;
    }
    let c = 0;
    while (lo + c < list.length && list[lo + c] < b) c++;
    return c;
  };
  // One row of numbers per bar.
  const loudDb = f.rms.map((v) => Math.max(-60, db(v)));
  const raw = { loud: [] as number[], low: [] as number[], mid: [] as number[], high: [] as number[], busy: [] as number[], bright: [] as number[] };
  const D = 12 + 12 + 4;
  const feat = new Float32Array(nBars * D);
  for (let i = 0; i < nBars; i++) {
    const a = Math.max(0, Math.min(f.n - 1, Math.round(barsList[i] * FPS)));
    const b = Math.max(a + 1, Math.min(f.n, Math.round(barEnd(i) * FPS)));
    let l = 0, p = 0, lo = 0, mi = 0, hi = 0, br = 0, ol = 0, om = 0, oh = 0;
    for (let k = a; k < b; k++) {
      l += loudDb[k];
      p += f.rms[k] ** 2;
      lo += f.low[k] + f.sub[k] * 0.8;
      mi += f.mid[k];
      hi += f.high[k];
      br += f.centroid[k];
      ol += Math.min(onLow[k], 4);
      om += Math.min(onMid[k], 4);
      oh += Math.min(onHigh[k], 4);
      for (let q = 0; q < NB; q++) feat[i * D + Math.floor(q / 3)] += f.bands[k * NB + q] / 3;
    }
    const m = b - a;
    // By power, so one beat of silence does not make a loud bar look quiet.
    raw.loud.push(Math.max(-60, 10 * Math.log10(p / m + 1e-9)));
    raw.low.push(db(lo / m));
    raw.mid.push(db(mi / m));
    raw.high.push(db(hi / m));
    raw.busy.push(((hitsIn(kicksF, a, b) * 0.7 + hitsIn(snaresF, a, b) + hitsIn(hatsF, a, b)) * FPS) / m);
    raw.bright.push(br / m);
    for (let q = 0; q < 12; q++) feat[i * D + q] /= m;
    const ca = Math.max(0, Math.floor((barsList[i] * SR) / f.chromaHop));
    const cb = Math.max(ca + 1, Math.min(f.chromaN, Math.floor((barEnd(i) * SR) / f.chromaHop)));
    for (let c = ca; c < Math.min(cb, f.chromaN); c++)
      for (let q = 0; q < 12; q++) feat[i * D + 12 + q] += (f.chroma[c * 12 + q] + 0.5 * f.bassChroma[c * 12 + q]) / (cb - ca);
    feat[i * D + 24] = ol / m;
    feat[i * D + 25] = om / m;
    feat[i * D + 26] = oh / m;
    feat[i * D + 27] = l / m;
  }
  // Standardise columns; weight harmony a little lower than texture.
  for (let q = 0; q < D; q++) {
    let m = 0;
    let s = 0;
    for (let i = 0; i < nBars; i++) m += feat[i * D + q];
    m /= nBars;
    for (let i = 0; i < nBars; i++) s += (feat[i * D + q] - m) ** 2;
    s = Math.sqrt(s / nBars) + (q < 12 ? 0.08 : q < 24 ? 0.02 : 0.05);
    const w = q < 12 ? 1 : q < 24 ? 0.62 : q === 27 ? 1.6 : 1.2;
    for (let i = 0; i < nBars; i++) feat[i * D + q] = ((feat[i * D + q] - m) / s) * w;
  }

  const floorDb = Math.max(-50, percentile(raw.loud, 0.9) - 26);
  const loudN = norm(raw.loud.map((v) => Math.max(v, floorDb)));
  const lowTop = percentile(raw.low, 0.92);
  const lowN = Float32Array.from(raw.low, (v) => clamp01((v - (lowTop - 20)) / 20));
  const busyN = norm(raw.busy);
  const highN = norm(raw.high.map((v) => Math.max(v, percentile(raw.high, 0.92) - 24)));
  // A groove can be as loud as a chorus; what a chorus adds is a full middle: chords, voices, leads.
  const midN = norm(raw.mid.map((v) => Math.max(v, percentile(raw.mid, 0.92) - 18)));
  const brightN = norm(raw.bright);
  const barE = new Float32Array(nBars);
  for (let i = 0; i < nBars; i++) barE[i] = loudN[i] * 0.32 + lowN[i] * 0.23 + midN[i] * 0.18 + busyN[i] * 0.12 + highN[i] * 0.15;

  const nearestBar = (t: number) => {
    let i = 0;
    while (i + 1 < nBars && Math.abs(barsList[i + 1] - t) < Math.abs(barsList[i] - t)) i++;
    return i;
  };
  const hand = notes.parts?.map(([t, kind, energy], i) => ({ bar: i ? nearestBar(t) : 0, kind, energy }));
  const bounds = hand ? [...hand.map((p) => p.bar), nBars] : segment(feat, D, nBars, barE, lowN);
  // How regular is the kick on every beat?
  let hits = 0;
  let strongBeats = 0;
  const kickSet = kicksF.map((k) => k / FPS);
  let kp = 0;
  const loudBars = barE.map((e) => (e > 0.5 ? 1 : 0));
  for (let b = 0; b < beats.length; b++) {
    const bar = Math.floor((b - phase) / meter);
    if (bar < 0 || bar >= nBars || !loudBars[bar]) continue;
    strongBeats++;
    while (kp < kickSet.length && kickSet[kp] < beats[b] - 0.06) kp++;
    if (kp < kickSet.length && Math.abs(kickSet[kp] - beats[b]) < 0.06) hits++;
  }
  const four = strongBeats ? hits / strongBeats : 0;

  const { key, minor } = findKey(f);
  const style = notes.style ?? findStyle(f, beat.bpm, beat.confidence, beat.steady, four, raw, on, duration);
  const heard = label(bounds, { feat, D, nBars, barE, lowN, busyN, brightN, highN, loudN }, barsList, barEnd, duration, style, hand);
  const { sections } = heard;
  const drops = notes.drops ? notes.drops.map((t) => barsList[nearestBar(t)]) : heard.drops;

  await progress(0.95, 'Marking the big moments');
  const stops = findStops(f, duration, beat.bpm, drops);
  const accents = findAccents(on, onHigh, onLow, beat.bpm);

  // Curves for the visuals.
  const step = 2;
  const fps = FPS / step;
  const m = Math.floor(f.n / step);
  const curve = (src: Float32Array, pTop: number, pow: number) => {
    const top = percentile(src, pTop) + 1e-9;
    const out = new Uint8Array(m);
    for (let i = 0; i < m; i++) out[i] = Math.round(255 * clamp01(Math.pow(Math.max(src[i * step], src[i * step + 1] ?? 0) / top, pow)));
    return out;
  };
  const lowAll = f.low.map((v, i) => v + f.sub[i] * 0.7);
  const spec = new Uint8Array(m * 16);
  const tops = Array.from({ length: 16 }, (_, k) => {
    const c = new Float32Array(Math.ceil(m / 4));
    for (let i = 0; i < c.length; i++) c[i] = f.spec16[i * 4 * step * 16 + k] ?? 0;
    return percentile(c, 0.985) + 1e-6;
  });
  const allTop = Math.max(...tops);
  for (let i = 0; i < m; i++)
    for (let k = 0; k < 16; k++) spec[i * 16 + k] = Math.round(255 * clamp01(Math.pow(f.spec16[i * step * 16 + k] / (tops[k] * 0.85 + allTop * 0.03), 0.62)));

  // Slow energy curve: the bar energies, eased, plus a little of the moment.
  const en = new Float32Array(Math.ceil(duration * 10) + 1);
  const topE = percentile(barE, 0.95) + 1e-6;
  for (let i = 0, b = 0; i < en.length; i++) {
    const t = i / 10;
    while (b + 1 < nBars && barsList[b + 1] <= t) b++;
    en[i] = t < barsList[0] - 0.05 ? barE[0] * 0.6 : clamp01(barE[b] / topE);
  }
  const energy = smoothCurve(en, 3);

  const grid = new Uint8Array(beats.length * GRID * 3);
  const late = new Int8Array(beats.length * GRID);
  const every = new Float32Array(f.n);
  for (let i = 0; i < f.n; i++) every[i] = onLow[i] + onMid[i] + onHigh[i];
  for (let b = 0; b < beats.length; b++) {
    const T = b + 1 < beats.length ? beats[b + 1] - beats[b] : 60 / beat.bpm;
    // Frames that belong to one step. The onset of a frame is heard a moment after its start.
    const half = Math.max(1, ((T / GRID) * FPS) / 2);
    for (let s = 0; s < GRID; s++) {
      const c = (beats[b] + (T * s) / GRID - 0.0085) * FPS;
      for (let q = 0; q < 3; q++) {
        const o = q === 0 ? onLow : q === 1 ? onMid : onHigh;
        let top = 0;
        for (let k = Math.max(0, Math.round(c - half)); k <= c + half && k < o.length; k++) top = Math.max(top, o[k]);
        grid[(b * GRID + s) * 3 + q] = Math.round(255 * clamp01(top / 6));
      }
      // Where exactly does the hit fall? The strongest one close by, with a liking for the near ones.
      const reach = Math.min(0.05, (T / GRID) * 0.95) * FPS;
      let at = -1;
      let v = 1.6;
      for (let k = Math.max(1, Math.ceil(c - reach)); k <= c + reach && k < f.n - 1; k++) {
        if (every[k] < every[k - 1] || every[k] <= every[k + 1]) continue;
        const w = every[k] * (1 - (0.4 * Math.abs(k - c)) / reach);
        if (w > v) [v, at] = [w, k];
      }
      if (at > 0) {
        const [l, m2, r] = [every[at - 1], every[at], every[at + 1]];
        const peak = at + (0.5 * (l - r)) / (l - 2 * m2 + r - 1e-9);
        late[b * GRID + s] = Math.round(Math.max(-50, Math.min(50, ((peak - c) / FPS) * 1000)));
      }
    }
  }

  const cols = 1400;
  const wave = new Uint8Array(cols);
  const waveLow = new Uint8Array(cols);
  const rTop = percentile(f.rms, 0.995) + 1e-6;
  for (let c = 0; c < cols; c++) {
    const a = Math.floor((c / cols) * f.n);
    const b = Math.max(a + 1, Math.floor(((c + 1) / cols) * f.n));
    let p = 0;
    let l = 0;
    let h = 1e-9;
    for (let k = a; k < b && k < f.n; k++) {
      p = Math.max(p, f.rms[k]);
      l += lowAll[k];
      h += lowAll[k] + f.mid[k] * 1.6 + f.high[k] * 6;
    }
    wave[c] = Math.round(255 * clamp01(Math.pow(p / rTop, 0.8)));
    waveLow[c] = Math.round(255 * clamp01(l / h));
  }

  const meanBright = percentile(f.centroid, 0.5);
  const drive = clamp01(0.45 * clamp01(percentile(raw.busy, 0.7) / 11) + 0.3 * beat.confidence + 0.25 * clamp01((percentile(raw.loud, 0.7) + 30) / 20));
  const mood = notes.mood ?? clamp01((minor ? 0.32 : 0.66) + (beat.bpm - 115) / 320 + (meanBright - 2300) / 9000);
  const toT = (a: number[]) => Float32Array.from(a, (i) => Math.max(0, i / FPS + 0.0085));

  await progress(1, 'Ready');
  return {
    version: MAP_VERSION,
    duration,
    level: loudness(left, right, inp.sampleRate),
    bpm: Math.round(beat.bpm * 100) / 100,
    beatConfidence: beat.confidence,
    steady: beat.steady,
    meter,
    beats,
    downbeat: phase,
    bars: Float32Array.from(barsList),
    sections,
    drops,
    stops,
    accents: toT(accents),
    kicks: toT(kicksF),
    snares: toT(snaresF),
    hats: toT(hatsF),
    key,
    minor,
    style,
    mood,
    drive,
    fps,
    loud: curve(f.rms, 0.99, 0.9),
    low: curve(lowAll, 0.985, 0.95),
    mid: curve(f.mid, 0.985, 0.8),
    high: curve(f.high, 0.985, 0.8),
    spec,
    energy,
    grid,
    late,
    ...(notes.rests && { rests: notes.rests }),
    ...(notes.marks && { marks: Object.fromEntries(Object.entries(notes.marks).map(([k, t]) => [k, barsList[nearestBar(t)]])) }),
    wave,
    waveLow,
  };
}

/** Three or four beats to the bar, and which beat is the "one". */
export function findBars(f: Features, beats: Float32Array, on: Float32Array, onLow: Float32Array, onMid: Float32Array, onHigh: Float32Array) {
  const n = beats.length;
  if (n < 12) return { meter: 4, phase: 0 };
  const peakAt = (o: Float32Array, t: number) => {
    const c = Math.round(t * FPS);
    let m = 0;
    for (let k = c - 4; k <= c + 4; k++) if (k >= 0 && k < o.length) m = Math.max(m, o[k]);
    return m;
  };
  const kick = new Float32Array(n);
  const snare = new Float32Array(n);
  const harm = new Float32Array(n);
  const bass = new Float32Array(n);
  const jump = new Float32Array(n);
  const chromaMean = (src: Float32Array, t0: number, t1: number) => {
    const a = Math.max(0, Math.round((t0 * SR) / f.chromaHop));
    const b = Math.max(a + 1, Math.round((t1 * SR) / f.chromaHop));
    const v = new Float32Array(12);
    for (let i = a; i < b && i < f.chromaN; i++) for (let c = 0; c < 12; c++) v[c] += src[i * 12 + c];
    return v;
  };
  const bandMean = (t0: number, t1: number) => {
    const a = Math.max(0, Math.round(t0 * FPS));
    const b = Math.max(a + 1, Math.min(f.n, Math.round(t1 * FPS)));
    const v = new Float32Array(NB);
    for (let i = a; i < b; i++) for (let c = 0; c < NB; c++) v[c] += f.bands[i * NB + c] / (b - a);
    return v;
  };
  const period = (beats[n - 1] - beats[0]) / (n - 1);
  for (let b = 0; b < n; b++) {
    const t = beats[b];
    kick[b] = Math.min(6, peakAt(onLow, t));
    snare[b] = Math.min(6, peakAt(onMid, t) * 0.6 + peakAt(onHigh, t) * 0.6);
    // A new chord tends to land on the one.
    const p = period;
    harm[b] =
      1 - cosine(chromaMean(f.chroma, t - 2 * p, t - 0.02), 0, chromaMean(f.chroma, t + 0.02, t + 2 * p), 0, 12) +
      0.5 * (1 - cosine(chromaMean(f.chroma, t - p, t - 0.02), 0, chromaMean(f.chroma, t + 0.02, t + p), 0, 12));
    bass[b] = 1 - cosine(chromaMean(f.bassChroma, t - p, t - 0.02), 0, chromaMean(f.bassChroma, t + 0.03, t + p), 0, 12);
    const x = bandMean(t - 4 * p, t - 0.03);
    const y = bandMean(t + 0.01, t + 4 * p);
    let d = 0;
    for (let c = 0; c < NB; c++) d += Math.abs(x[c] - y[c]);
    jump[b] = d / NB;
  }
  // Keep only the sharpest texture changes: that is where sections start.
  const jp = new Float32Array(n);
  const thr = percentile(jump, 0.86);
  for (let b = 1; b < n - 1; b++) if (jump[b] >= jump[b - 1] && jump[b] >= jump[b + 1] && jump[b] > thr) jp[b] = (jump[b] - thr) / (percentile(jump, 0.99) - thr + 1e-6);

  const tstat = (v: Float32Array, m: number, p: number) => {
    let mu = 0;
    for (const q of v) mu += q;
    mu /= n;
    let s = 0;
    for (const q of v) s += (q - mu) ** 2;
    s = Math.sqrt(s / n) + 1e-6;
    let a = 0;
    let c = 0;
    for (let b = p; b < n; b += m) {
      a += v[b];
      c++;
    }
    return ((a / c - mu) / s) * Math.sqrt(c);
  };
  const sq = (z: number, k: number) => Math.tanh(z / k);
  const score = (m: number, p: number) => {
    let s = 1.15 * sq(tstat(harm, m, p), 4) + 0.95 * sq(tstat(bass, m, p), 4) + 0.75 * sq(tstat(kick, m, p), 5) + 1.5 * sq(tstat(jp, m, p), 2.6) + 0.3 * sq(tstat(on2, m, p), 5);
    if (m === 4) s += 0.35 * (sq(tstat(snare, m, (p + 1) % 4), 5) + sq(tstat(snare, m, (p + 3) % 4), 5)) - 0.35 * sq(tstat(snare, m, p), 5);
    return s;
  };
  const on2 = new Float32Array(n);
  for (let b = 0; b < n; b++) on2[b] = Math.min(6, peakAt(on, beats[b]));
  let best = { meter: 4, phase: 0, s: -1e9 };
  for (let p = 0; p < 4; p++) {
    const s = score(4, p);
    if (s > best.s) best = { meter: 4, phase: p, s };
  }
  // Waltz time only when the evidence is clear.
  const auto = (v: Float32Array, l: number) => {
    let mu = 0;
    for (const q of v) mu += q;
    mu /= n;
    let a = 0;
    let b = 1e-9;
    for (let i = 0; i < n; i++) {
      b += (v[i] - mu) ** 2;
      if (i >= l) a += (v[i] - mu) * (v[i - l] - mu);
    }
    return a / b;
  };
  const three = [kick, harm, bass, snare].reduce((s, v) => s + auto(v, 3) + 0.7 * auto(v, 6), 0);
  const four = [kick, harm, bass, snare].reduce((s, v) => s + Math.max(auto(v, 4), auto(v, 2)) + 0.7 * auto(v, 8), 0);
  if (three > four + 0.5 && three > 0.7) {
    let b3 = { meter: 3, phase: 0, s: -1e9 };
    for (let p = 0; p < 3; p++) {
      const s = score(3, p);
      if (s > b3.s) b3 = { meter: 3, phase: p, s };
    }
    best = b3;
  }
  return { meter: best.meter, phase: best.phase };
}

/** Split the bars into sections: where the music changes, at sensible phrase lengths. */
function segment(feat: Float32Array, D: number, n: number, e: Float32Array, low: Float32Array): number[] {
  if (n < 6) return [0, n];
  const sim = new Float32Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = i; j < n; j++) sim[i * n + j] = sim[j * n + i] = cosine(feat, i * D, feat, j * D, D);
  const nov = new Float32Array(n + 1);
  for (const K of [2, 4, 8]) {
    const w = K === 2 ? 0.5 : K === 4 ? 1 : 0.9;
    const tmp = new Float32Array(n + 1);
    let mx = 1e-6;
    for (let b = 1; b < n; b++) {
      let s = 0;
      let c = 0;
      for (let i = -K; i < K; i++)
        for (let j = -K; j < K; j++) {
          const a = b + i;
          const d = b + j;
          if (a < 0 || d < 0 || a >= n || d >= n) continue;
          const g = Math.exp(-((i + 0.5) ** 2 + (j + 0.5) ** 2) / (K * K * 0.9));
          s += sim[a * n + d] * (i < 0 === j < 0 ? 1 : -1) * g;
          c += g;
        }
      tmp[b] = Math.max(0, s / c);
      mx = Math.max(mx, tmp[b]);
    }
    for (let b = 1; b < n; b++) nov[b] += (tmp[b] / mx) * w;
  }
  // Energy steps matter most for a light show.
  for (let b = 1; b < n; b++) {
    const mean = (v: Float32Array, a: number, c: number) => {
      let s = 0;
      let k = 0;
      for (let i = Math.max(0, a); i < Math.min(n, c); i++, k++) s += v[i];
      return k ? s / k : 0;
    };
    const d = Math.abs(mean(e, b, b + 4) - mean(e, b - 4, b)) + 0.6 * Math.abs(mean(low, b, b + 2) - mean(low, b - 2, b));
    nov[b] += d * 2.4;
  }
  // Only local maxima can be boundaries.
  const top = percentile(nov.subarray(1, n), 0.97) + 1e-6;
  const v = new Float32Array(n + 1);
  for (let b = 1; b < n; b++) {
    const isMax = nov[b] >= (nov[b - 1] ?? 0) && nov[b] >= (nov[b + 1] ?? 0);
    v[b] = Math.min(1.25, nov[b] / top) * (isMax ? 1 : 0.35);
  }
  // Phrases usually sit on a grid of four or eight bars; find its offset.
  let po = 0;
  let pb = -1;
  for (let o = 0; o < 4; o++) {
    let s = 0;
    for (let b = o; b < n; b += 4) s += v[b] ** 2;
    if (s > pb) {
      pb = s;
      po = o;
    }
  }
  const lenScore = (l: number) => {
    if (l < 2) return -2.2;
    if (l === 2) return -1.1;
    if (l === 3) return -0.9;
    if (l === 4) return -0.12;
    if (l === 8) return 0.3;
    if (l === 16) return 0.26;
    if (l === 12) return 0.08;
    if (l === 24 || l === 32) return 0.02;
    if (l > 32) return -0.3 - (l - 32) * 0.03;
    return l % 4 === 0 ? 0 : l % 2 === 0 ? -0.22 : -0.42;
  };
  const best = new Float32Array(n + 1).fill(-1e9);
  const prev = new Int32Array(n + 1);
  best[0] = 0;
  for (let b = 1; b <= n; b++)
    for (let a = Math.max(0, b - 48); a < b; a++) {
      const edge = b === n ? 0 : v[b] * 1.75 - 0.86 + ((b - po) % 4 === 0 ? 0.14 : -0.1);
      const l = b - a;
      const ls = (a === 0 || b === n) && l < 4 ? -0.2 : lenScore(l);
      const s = best[a] + edge + ls;
      if (s > best[b]) {
        best[b] = s;
        prev[b] = a;
      }
    }
  const out = [n];
  for (let b = n; b > 0; ) {
    b = prev[b];
    out.push(b);
  }
  return out.reverse();
}

interface BarData {
  feat: Float32Array;
  D: number;
  nBars: number;
  barE: Float32Array;
  lowN: Float32Array;
  busyN: Float32Array;
  brightN: Float32Array;
  highN: Float32Array;
  loudN: Float32Array;
}

function label(bounds: number[], d: BarData, bars: number[], barEnd: (i: number) => number, duration: number, style: Style, hand?: { kind: SectionKind; energy?: number }[]) {
  const avg = (v: Float32Array, a: number, b: number) => {
    let s = 0;
    for (let i = a; i < b; i++) s += v[i];
    return b > a ? s / (b - a) : 0;
  };
  const trend = (v: Float32Array, a: number, b: number) => {
    const m = Math.max(1, Math.floor((b - a) / 3));
    return avg(v, b - m, b) - avg(v, a, a + m);
  };
  type Seg = { a: number; b: number; kind: SectionKind | null; e: number; low: number; told?: number };
  const mk = (a: number, b: number): Seg => ({ a, b, kind: null, e: avg(d.barE, a, b), low: avg(d.lowN, a, b) });
  let segs: Seg[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) if (bounds[i + 1] > bounds[i]) segs.push(mk(bounds[i], bounds[i + 1]));

  const eTop = percentile(d.barE, 0.92);
  const eLow = percentile(d.barE, 0.1);
  const rel = (e: number) => clamp01((e - eLow) / (eTop - eLow + 1e-6));
  const range = eTop - eLow;
  const danceable = style === 'electronic' || style === 'hiphop';

  // The peaks of the song: loud, and close to the loudest part there is.
  const summit = Math.max(...segs.filter((s) => s.b - s.a >= 4).map((s) => rel(s.e)), 0);
  const high = (s: Seg) => rel(s.e) > Math.max(0.62, summit * 0.8) && s.low > 0.5;
  const dropBars: { bar: number; power: number }[] = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (!high(s) || range < 0.1) continue;
    const p = segs[i - 1];
    if (!p) {
      s.kind = danceable ? 'drop' : 'chorus';
      continue;
    }
    // Compare with the bars just before, where a build pulls the bass out.
    const k = Math.min(4, p.b - p.a);
    const dE = s.e - avg(d.barE, p.b - k, p.b);
    const dL = avg(d.lowN, s.a, Math.min(s.b, s.a + 4)) - avg(d.lowN, p.b - Math.min(k, 2), p.b);
    const power = dE * 1.3 + dL * 0.8;
    s.kind = danceable ? 'drop' : 'chorus';
    if (high(p) && power < 0.2) s.kind = p.kind ?? s.kind;
    else dropBars.push({ bar: s.a, power });
  }

  if (hand) segs.forEach((s, i) => ([s.kind, s.told] = [hand[i].kind, hand[i].energy]));

  // Tension before each peak: rising noise and brightness, or the bass pulled away.
  for (const { bar } of dropBars) {
    const i = segs.findIndex((s) => s.a === bar);
    if (i < 1 || segs[i - 1].kind) continue;
    // A build may run through several stretches, but never back into an earlier peak.
    let from = i - 1;
    while (from > 0 && !segs[from - 1].kind) from--;
    const start = segs[from].a;
    if (start === 0 && bar <= 4) continue;
    const after = avg(d.lowN, bar, Math.min(segs[i].b, bar + 4));
    let bestL = 0;
    let bestS = 0.16;
    for (const L of [4, 8, 16]) {
      const a = bar - L;
      if (a < start) continue;
      const rise = trend(d.brightN, a, bar) * 0.8 + trend(d.busyN, a, bar) * 0.8 + trend(d.highN, a, bar) * 0.9 + trend(d.loudN, a, bar) * 0.5;
      const hollow = Math.max(0, after - avg(d.lowN, a, bar));
      // A real build starts where something else begins.
      const edge = segs.some((s) => s.a === a) ? 0.08 : 0;
      // Missing bass alone is just a quiet verse; tension has to climb.
      if (rise < (danceable ? 0.1 : 0.22)) continue;
      const v = rise * 0.6 + Math.min(0.5, hollow) * 0.45 + (L === 8 ? 0.06 : L === 16 ? -0.2 : 0) + edge;
      if (v > bestS) {
        bestS = v;
        bestL = L;
      }
    }
    if (!bestL) continue;
    let a = bar - bestL;
    // Do not leave a crumb of a section in front.
    for (const s of segs) if (s.a > a - 3 && s.a < a && s.a >= start) a = s.a;
    const build = mk(a, bar);
    build.kind = 'build';
    const before = segs.slice(0, i).filter((s) => s.a < a).map((s) => (s.b > a ? { ...mk(s.a, a), kind: s.kind } : s));
    segs = [...before, build, ...segs.slice(i)];
  }

  segs.forEach((s, i) => {
    if (s.kind) return;
    const r = rel(s.e);
    const first = i === 0;
    const last = i === segs.length - 1;
    const pos = (s.a + s.b) / 2 / d.nBars;
    if (first && (r < 0.66 || s.b - s.a <= 8)) s.kind = 'intro';
    else if (last && (r < 0.7 || trend(d.barE, s.a, s.b) < -0.05)) s.kind = 'outro';
    else if (r < 0.36) s.kind = pos < 0.12 ? 'intro' : pos > 0.9 ? 'outro' : 'break';
    else if (pos > 0.6 && r < 0.6 && segs.slice(i + 1).some((q) => q.kind === 'chorus' || q.kind === 'drop')) s.kind = 'bridge';
    else s.kind = 'verse';
  });
  // A second quiet stretch right after the intro still belongs to the opening.
  if (segs.length > 2 && segs[0].kind === 'intro' && segs[1].kind === 'break' && segs[1].b < d.nBars * 0.16) segs[1].kind = 'intro';

  // Letters for sections that sound alike.
  const D = d.D;
  const cents: Float32Array[] = [];
  const kinds: SectionKind[] = [];
  const seen: number[] = [];
  const sections: Section[] = segs.map((s) => {
    const c = new Float32Array(D);
    for (let i = s.a; i < s.b; i++) for (let q = 0; q < D; q++) c[q] += d.feat[i * D + q] / (s.b - s.a);
    let g = -1;
    let gs = 0.72;
    cents.forEach((o, i) => {
      if (kinds[i] !== s.kind) return;
      const v = cosine(o, 0, c, 0, D);
      if (v > gs) {
        gs = v;
        g = i;
      }
    });
    if (g < 0) {
      g = cents.length;
      cents.push(c);
      kinds.push(s.kind!);
      seen.push(0);
    } else seen[g]++;
    return {
      kind: s.kind!,
      start: s.a === 0 ? 0 : bars[s.a],
      end: s.b >= d.nBars ? duration : barEnd(s.b - 1),
      bar: s.a,
      bars: s.b - s.a,
      energy: s.told ?? rel(s.e),
      bass: s.low,
      busy: avg(d.busyN, s.a, s.b),
      bright: avg(d.brightN, s.a, s.b),
      slope: trend(d.barE, s.a, s.b),
      group: g,
      repeat: seen[g],
    };
  });

  dropBars.sort((a, b) => b.power - a.power);
  const strong = dropBars.filter((q) => q.power > 0.13).slice(0, 8);
  const drops = strong.map((q) => bars[q.bar]).sort((a, b) => a - b);
  return { sections, drops };
}

function findStops(f: Features, duration: number, bpm: number, drops: number[]): [number, number][] {
  const out: [number, number][] = [];
  const n = f.n;
  const w = Math.round(FPS * 2.5);
  const minLen = Math.max(0.16, (60 / bpm) * 0.4);
  let i = w >> 1;
  while (i < n - 4) {
    // Loudness just before.
    let m = 0;
    for (let k = Math.max(0, i - w); k < i; k++) m += f.rms[k];
    m /= Math.min(i, w);
    if (m > 0.05 && f.rms[i] < m * 0.12) {
      let j = i;
      while (j < n && f.rms[j] < m * 0.16) j++;
      const len = (j - i) / FPS;
      let after = 0;
      for (let k = j; k < Math.min(n, j + Math.round(FPS * 0.4)); k++) after = Math.max(after, f.rms[k]);
      if (len >= minLen && len < 3.2 && after > m * 0.5 && j / FPS < duration - 1) out.push([i / FPS, j / FPS]);
      i = j + 1;
    } else i++;
  }
  // The held breath before a drop is the most important silence of all, even when an echo hangs in it.
  const beat = 60 / bpm;
  for (const d of drops) {
    if (out.some((s) => s[1] > d - beat && s[0] < d + 0.1)) continue;
    const e = Math.round(d * FPS);
    const from = Math.max(0, e - Math.round(FPS * beat * 12));
    const near = Math.max(0, e - Math.round(FPS * beat * 4));
    let m = 0;
    for (let k = from; k < near; k++) m += f.rms[k] / Math.max(1, near - from);
    let j = e - 2;
    while (j > near && f.rms[j] > m * 0.3 && e - j < FPS * 0.1) j--;
    let i0 = j;
    while (i0 > near && f.rms[i0 - 1] < m * 0.3) i0--;
    if (m > 0.04 && (j - i0) / FPS >= Math.max(0.14, beat * 0.35)) out.push([i0 / FPS, d]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

function findAccents(on: Float32Array, hi: Float32Array, lo: Float32Array, bpm: number): number[] {
  const v = new Float32Array(on.length);
  for (let i = 0; i < v.length; i++) v[i] = on[i] * (0.5 + 0.25 * Math.min(3, hi[i]) + 0.25 * Math.min(3, lo[i]));
  const p = peaks(v, 2.6, Math.round(FPS * (60 / bpm) * 0.9));
  const t = percentile(p.map((i) => v[i]), 0.88);
  const gap = FPS * (60 / bpm) * 3.5;
  const out: number[] = [];
  for (const i of p) if (v[i] >= t && (!out.length || i - out[out.length - 1] > gap)) out.push(i);
  return out;
}

function findKey(f: Features): { key: number; minor: boolean } {
  const c = new Float32Array(12);
  for (let i = 0; i < f.chromaN; i++) for (let k = 0; k < 12; k++) c[k] += f.chroma[i * 12 + k] + 0.8 * f.bassChroma[i * 12 + k];
  const M = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const m = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const corr = (p: number[], r: number) => {
    const mp = p.reduce((a, b) => a + b, 0) / 12;
    let mc = 0;
    for (const v of c) mc += v / 12;
    let a = 0;
    let b = 1e-9;
    let d = 1e-9;
    for (let i = 0; i < 12; i++) {
      const x = c[(i + r) % 12] - mc;
      const y = p[i] - mp;
      a += x * y;
      b += x * x;
      d += y * y;
    }
    return a / Math.sqrt(b * d);
  };
  let best = { key: 0, minor: false, s: -2 };
  for (let r = 0; r < 12; r++) {
    const a = corr(M, r);
    const b = corr(m, r);
    if (a > best.s) best = { key: r, minor: false, s: a };
    if (b > best.s) best = { key: r, minor: true, s: b };
  }
  return { key: best.key, minor: best.minor };
}

function findStyle(f: Features, bpm: number, conf: number, steady: boolean, four: number, raw: { loud: number[]; low: number[]; busy: number[] }, on: Float32Array, duration: number): Style {
  let hits = 0;
  for (let i = 1; i < on.length - 1; i++) if (on[i] > 1.1 && on[i] >= on[i - 1] && on[i] > on[i + 1]) hits++;
  const density = hits / duration;
  const flat = percentile(f.flat, 0.6);
  const quiet = percentile(raw.loud, 0.6);
  const sub = percentile(f.sub, 0.7) / (percentile(f.mid, 0.7) + 1e-6);
  const slow = bpm > 128 ? bpm / 2 : bpm;
  // Distorted guitars leave an unbroken, noisy wall of mids; club music leaves gaps and has more sub.
  const gate = percentile(f.rms, 0.5);
  const wallAt = percentile(f.mid, 0.9) * 0.42;
  let loud = 0;
  let noisy = 0;
  let wall = 0;
  for (let i = 8; i < f.n; i++) {
    if (f.rms[i] <= gate) continue;
    loud++;
    noisy += f.flat[i];
    if (f.mid[i] > wallAt) wall++;
  }
  const walls = loud ? wall / loud : 0;
  const hiss = loud ? noisy / loud : 0;
  if (hiss > 0.42 && walls > 0.86 && sub < 1 && density > 2.6) return 'rock';
  if (walls > 0.93 && sub < 0.6 && density > 2.8 && flat > 0.3) return 'rock';
  if (conf < 0.1 && density < 1.7) return 'ambient';
  if (bpm <= 86 && density < 2 && hiss < 0.33) return 'ballad';
  if ((slow < 88 || conf < 0.2) && density < 2.6 && flat < 0.16 && quiet < -15) return 'ballad';
  if (steady && four > 0.72 && bpm > 108) return 'electronic';
  // Drum and bass never plays four to the floor.
  if (steady && bpm >= 160 && bpm <= 182 && sub > 0.6) return 'electronic';
  if (steady && sub > 1.1 && four < 0.72) return 'hiphop';
  if (steady && four > 0.6 && sub > 0.3) return 'electronic';
  if (flat > 0.13 || (!steady && density > 3)) return 'rock';
  return 'pop';
}

