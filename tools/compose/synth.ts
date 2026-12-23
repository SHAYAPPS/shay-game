/** A small offline synthesizer. Everything the demo songs and the crowd are made of. */
export const SR = 44100;
const TAU = Math.PI * 2;

/** Repeatable randomness, so a song renders the same every time. */
export function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const db = (x: number) => 10 ** (x / 20);

/** A stereo track. */
export class Bus {
  readonly L: Float32Array;
  readonly R: Float32Array;
  readonly n: number;
  constructor(sec: number | { n: number }) {
    this.n = typeof sec === 'number' ? Math.ceil(sec * SR) : sec.n;
    this.L = new Float32Array(this.n);
    this.R = new Float32Array(this.n);
  }
  add(b: Bus, g = 1) {
    for (let i = 0; i < this.n; i++) {
      this.L[i] += b.L[i] * g;
      this.R[i] += b.R[i] * g;
    }
    return this;
  }
  gain(g: number) {
    for (let i = 0; i < this.n; i++) {
      this.L[i] *= g;
      this.R[i] *= g;
    }
    return this;
  }
  /** Multiply by a curve. */
  shape(f: (t: number) => number) {
    let v = f(0);
    for (let i = 0; i < this.n; i += 32) {
      const w = f((i + 32) / SR);
      for (let k = 0; k < 32 && i + k < this.n; k++) {
        const g = v + ((w - v) * k) / 32;
        this.L[i + k] *= g;
        this.R[i + k] *= g;
      }
      v = w;
    }
    return this;
  }
  mulCurve(c: Float32Array) {
    for (let i = 0; i < this.n; i++) {
      this.L[i] *= c[i];
      this.R[i] *= c[i];
    }
    return this;
  }
  copy() {
    const b = new Bus({ n: this.n });
    b.L.set(this.L);
    b.R.set(this.R);
    return b;
  }
  drive(k: number) {
    const m = 1 / Math.tanh(k);
    for (let i = 0; i < this.n; i++) {
      this.L[i] = Math.tanh(this.L[i] * k) * m;
      this.R[i] = Math.tanh(this.R[i] * k) * m;
    }
    return this;
  }
}

/** Filter that stays stable while its cutoff moves (state variable, zero-delay feedback). */
export class Svf {
  a = 0;
  b = 0;
  g = 0;
  k = 1;
  h = 0;
  lp = 0;
  bp = 0;
  hp = 0;
  set(fc: number, q = 0.707) {
    this.g = Math.tan((Math.PI * clamp(fc, 12, SR * 0.46)) / SR);
    this.k = 1 / q;
    this.h = 1 / (1 + this.g * (this.g + this.k));
    return this;
  }
  run(x: number) {
    const hp = (x - (this.g + this.k) * this.a - this.b) * this.h;
    const v = this.g * hp;
    const bp = v + this.a;
    this.a = bp + v;
    const w = this.g * bp;
    const lp = w + this.b;
    this.b = lp + w;
    this.lp = lp;
    this.bp = bp;
    this.hp = hp;
    return lp;
  }
}
export type Mode = 'lp' | 'hp' | 'bp';
/** Filter a whole track; the cutoff may move. */
export function filter(b: Bus, mode: Mode, fc: number | ((t: number) => number), q = 0.707, slope = 1) {
  for (const ch of [b.L, b.R]) {
    for (let s = 0; s < slope; s++) {
      const f = new Svf().set(typeof fc === 'number' ? fc : fc(0), q);
      for (let i = 0; i < b.n; i++) {
        if (typeof fc !== 'number' && (i & 31) === 0) f.set(fc(i / SR), q);
        f.run(ch[i]);
        ch[i] = mode === 'lp' ? f.lp : mode === 'hp' ? f.hp : f.bp * f.k;
      }
    }
  }
  return b;
}
/** Peak or shelf equalizer. */
export function eq(b: Bus, kind: 'peak' | 'low' | 'high', f0: number, gain: number, q = 0.8) {
  const A = 10 ** (gain / 40);
  const w = (TAU * f0) / SR;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (kind === 'peak') {
    b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A;
  } else {
    const s = kind === 'low' ? 1 : -1;
    const r = 2 * Math.sqrt(A) * al;
    b0 = A * (A + 1 - s * (A - 1) * c + r);
    b1 = s * 2 * A * (A - 1 - s * (A + 1) * c);
    b2 = A * (A + 1 - s * (A - 1) * c - r);
    a0 = A + 1 + s * (A - 1) * c + r;
    a1 = -s * 2 * (A - 1 + s * (A + 1) * c);
    a2 = A + 1 + s * (A - 1) * c - r;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  for (const ch of [b.L, b.R]) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < b.n; i++) {
      const x = ch[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      ch[i] = y;
    }
  }
  return b;
}

/** Attack, decay, sustain, release in seconds; `t` since the note began, `len` until it is let go. */
export function adsr(t: number, len: number, a: number, d: number, s: number, r: number) {
  const on = t < a ? t / a : s + (1 - s) * Math.exp(-(t - a) / d);
  if (t < len) return on;
  const at = len < a ? len / a : s + (1 - s) * Math.exp(-(len - a) / d);
  const x = (t - len) / r;
  return x >= 1 ? 0 : at * Math.exp(-x * 4) * (1 - x);
}

export interface Note {
  t: number;
  len: number;
  m: number;
  v?: number;
}
export type Wave = 'saw' | 'square' | 'pulse' | 'tri' | 'sine';
export interface Voice {
  wave?: Wave;
  voices?: number;
  /** Cents from the middle to the outer voices. */
  detune?: number;
  width?: number;
  gain?: number;
  a?: number;
  d?: number;
  s?: number;
  r?: number;
  /** Filter cutoff in hertz at a song time, and how far the envelope opens it in octaves. */
  cut?: number | ((t: number) => number);
  q?: number;
  envOct?: number;
  envD?: number;
  /** Follow the keyboard, 0..1. */
  track?: number;
  sub?: number;
  vib?: number;
  vibHz?: number;
  glide?: number;
  drift?: number;
  noise?: number;
  pw?: number;
  two?: boolean;
}

/** Band-limited step for clean saws and squares. */
function blep(p: number, dt: number) {
  if (p < dt) {
    const x = p / dt;
    return x + x - x * x - 1;
  }
  if (p > 1 - dt) {
    const x = (p - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

/** Play notes on a subtractive synth with any number of detuned oscillators. */
export function synth(out: Bus, notes: Note[], v: Voice, seed = 1) {
  const rnd = seeded(seed * 7919);
  const nv = v.voices ?? 1;
  const w = v.width ?? 0.8;
  const wave = v.wave ?? 'saw';
  const a = v.a ?? 0.004;
  const d = v.d ?? 0.2;
  const s = v.s ?? 0.7;
  const r = v.r ?? 0.1;
  const pw = v.pw ?? 0.5;
  const fl = new Svf();
  const fr = new Svf();
  const fl2 = new Svf();
  const fr2 = new Svf();
  const ph = new Float64Array(nv);
  const inc = new Float64Array(nv);
  const gl = new Float64Array(nv);
  const gr = new Float64Array(nv);
  const dr = new Float64Array(nv);
  let last = 0;
  for (const nt of notes) {
    const f = hz(nt.m);
    const from = v.glide && last ? last : f;
    last = f;
    const vel = nt.v ?? 1;
    const i0 = Math.round(nt.t * SR);
    const n = Math.min(out.n - i0, Math.ceil((nt.len + r) * SR));
    for (let k = 0; k < nv; k++) {
      const u = nv === 1 ? 0 : (k / (nv - 1)) * 2 - 1;
      const cents = (v.detune ?? 0) * Math.sign(u) * Math.abs(u) ** 1.35 + (rnd() - 0.5) * 1.2;
      inc[k] = (f * 2 ** (cents / 1200)) / SR;
      ph[k] = rnd();
      const side = nv === 1 ? 0 : (k & 1 ? 1 : -1) * Math.abs(u) * w;
      const an = ((side + 1) * Math.PI) / 4;
      const c = Math.abs(u) < 0.05 ? 1 : 0.82;
      gl[k] = Math.cos(an) * c;
      gr[k] = Math.sin(an) * c;
      dr[k] = rnd() * TAU;
    }
    const lv = ((v.gain ?? 1) * vel * 1.1) / Math.sqrt(nv);
    fl.a = fl.b = fr.a = fr.b = fl2.a = fl2.b = fr2.a = fr2.b = 0;
    let sp = 0;
    // Keep the sub where big speakers can play it: 41 to 82 Hz.
    let fs = f;
    while (fs > 82) fs /= 2;
    while (fs < 41) fs *= 2;
    let bend = 1;
    let env = 0;
    let envStep = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      if ((i & 15) === 0) {
        const e1 = adsr(t + 16 / SR, nt.len, a, d, s, r);
        if (i === 0) env = 0;
        envStep = (e1 - env) / 16;
        bend = 1;
        if (v.vib) bend *= 2 ** ((v.vib * Math.min(1, Math.max(0, t - 0.18) * 3) * Math.sin(TAU * (v.vibHz ?? 5.3) * t)) / 1200);
        if (v.glide && from !== f) bend *= (from / f) ** Math.exp(-t / v.glide);
        if (v.cut !== undefined) {
          const base = typeof v.cut === 'number' ? v.cut : v.cut(nt.t + t);
          const fc = base * 2 ** ((v.envOct ?? 0) * Math.exp(-t / (v.envD ?? 0.15)) * (0.6 + 0.4 * vel)) * (f / 262) ** (v.track ?? 0.25);
          fl.set(fc, v.q ?? 0.8);
          fr.set(fc, v.q ?? 0.8);
          if (v.two) {
            fl2.set(fc, 0.6);
            fr2.set(fc, 0.6);
          }
        }
      }
      env += envStep;
      let L = 0;
      let R = 0;
      for (let k = 0; k < nv; k++) {
        const dt = inc[k] * bend * (v.drift ? 1 + v.drift * 0.0006 * Math.sin(dr[k] + t * (1.1 + k * 0.37)) : 1);
        let p = ph[k] + dt;
        if (p >= 1) p -= 1;
        ph[k] = p;
        let x: number;
        if (wave === 'saw') x = 2 * p - 1 - blep(p, dt);
        else if (wave === 'sine') x = Math.sin(TAU * p);
        else if (wave === 'tri') x = 4 * Math.abs(p - 0.5) - 1;
        else {
          const w2 = wave === 'square' ? 0.5 : pw;
          let q = p + 1 - w2;
          if (q >= 1) q -= 1;
          x = (p < w2 ? 1 : -1) + blep(p, dt) - blep(q, dt) - (2 * w2 - 1);
        }
        L += x * gl[k];
        R += x * gr[k];
      }
      if (v.sub) {
        sp += (fs * bend) / SR;
        const y = Math.sin(TAU * sp) * v.sub;
        L += y;
        R += y;
      }
      if (v.noise) {
        L += (rnd() * 2 - 1) * v.noise;
        R += (rnd() * 2 - 1) * v.noise;
      }
      if (v.cut !== undefined) {
        L = fl.run(L);
        R = fr.run(R);
        if (v.two) {
          L = fl2.run(L);
          R = fr2.run(R);
        }
      }
      const g = env * lv;
      out.L[i0 + i] += L * g;
      out.R[i0 + i] += R * g;
    }
  }
  return out;
}

const VOWELS: Record<string, [number, number, number][]> = {
  ah: [[760, 1, 7], [1180, 0.55, 9], [2750, 0.22, 11], [3700, 0.1, 12]],
  oh: [[470, 1, 7], [830, 0.5, 9], [2650, 0.1, 11], [3500, 0.05, 12]],
  oo: [[330, 1, 7], [720, 0.28, 9], [2500, 0.05, 11], [3400, 0.03, 12]],
  ee: [[300, 1, 7], [2250, 0.4, 11], [2950, 0.3, 12], [3700, 0.12, 12]],
};
/** Voices singing vowels: a glottal buzz through moving resonances. */
export function choir(out: Bus, notes: Note[], o: { vowel?: string; to?: string; singers?: number; gain?: number; a?: number; r?: number; vib?: number; glide?: number; breath?: number; width?: number; seed?: number }) {
  const rnd = seeded((o.seed ?? 3) * 104729);
  const A = VOWELS[o.vowel ?? 'ah'];
  const B = VOWELS[o.to ?? o.vowel ?? 'ah'];
  const ns = o.singers ?? 3;
  let last = 0;
  for (const nt of notes) {
    const f0 = hz(nt.m);
    const from = o.glide && last ? last : f0;
    last = f0;
    for (let q = 0; q < ns; q++) {
      const r = o.r ?? 0.25;
      const i0 = Math.max(0, Math.round((nt.t + rnd() * 0.018 * (ns > 1 ? 1 : 0)) * SR));
      const n = Math.min(out.n - i0, Math.ceil((nt.len + r) * SR));
      const cents = (rnd() - 0.5) * (ns > 1 ? 22 : 4);
      const vr = 4.9 + rnd() * 0.9;
      const vp = rnd() * TAU;
      const fs = A.map(() => new Svf());
      const pan = ns > 1 ? ((q / (ns - 1)) * 2 - 1) * (o.width ?? 0.7) : 0;
      const an = ((pan + 1) * Math.PI) / 4;
      const gl = Math.cos(an);
      const gr = Math.sin(an);
      const lv = ((o.gain ?? 1) * (nt.v ?? 1) * 1.8) / Math.sqrt(ns);
      const size = 1 + (rnd() - 0.5) * 0.09 + (nt.m - 64) * 0.0045;
      let p = rnd();
      let dt = f0 / SR;
      let e = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        if ((i & 15) === 0) {
          const vb = (o.vib ?? 22) * Math.min(1, Math.max(0, t - 0.2) * 2.5) * Math.sin(TAU * vr * t + vp);
          let f = f0 * 2 ** ((cents + vb) / 1200);
          if (o.glide && from !== f0) f *= (from / f0) ** Math.exp(-t / o.glide);
          f *= 1 - 0.03 * Math.exp(-t / 0.035);
          dt = f / SR;
          const m = Math.min(1, t / Math.max(0.08, nt.len * 0.6));
          for (let k = 0; k < fs.length; k++) fs[k].set((A[k][0] + (B[k][0] - A[k][0]) * m) * size, A[k][2]);
          e = adsr(t, nt.len, o.a ?? 0.05, 0.6, 0.82, r);
        }
        p += dt;
        if (p >= 1) p -= 1;
        const x = (2 * p - 1 - blep(p, dt)) * 0.9 + (rnd() * 2 - 1) * (o.breath ?? 0.1);
        let y = 0;
        for (let k = 0; k < fs.length; k++) {
          fs[k].run(x);
          y += fs[k].bp * A[k][1];
        }
        y *= e * lv;
        out.L[i0 + i] += y * gl;
        out.R[i0 + i] += y * gr;
      }
    }
  }
  return out;
}

/** Struck strings: stretched partials with two-stage decay. Tones are cached by key and touch. */
export class Piano {
  private readonly cache = new Map<string, [Float32Array, Float32Array]>();
  private tone(m: number, hard: number) {
    const key = `${m}:${hard}`;
    const c = this.cache.get(key);
    if (c) return c;
    const rnd = seeded(m * 131 + hard);
    const f = hz(m);
    const sec = clamp(6.5 - (m - 40) * 0.075, 1.6, 7);
    const n = Math.ceil(sec * SR);
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    const B = 0.00022 * 2 ** ((m - 48) / 14);
    const top = Math.min(34, Math.floor(9500 / f));
    const bright = [0.55, 0.8, 1.05][hard];
    for (let h = 1; h <= top; h++) {
      const fr = f * h * Math.sqrt(1 + B * h * h);
      if (fr > 15000) break;
      const amp = (Math.abs(Math.sin((h * Math.PI) / 7.3)) + 0.12) * h ** -(1.55 - 0.45 * bright) * Math.exp((-fr * (1.15 - bright)) / 2600);
      const slow = clamp(4.6 / (1 + 0.32 * h) / 2 ** ((m - 60) / 26), 0.12, 6);
      for (const [cents, side] of [[-0.55, -1], [0.5, 1]] as const) {
        const w = (TAU * fr * 2 ** ((cents * (1 + 0.3 * rnd())) / 1200)) / SR;
        const cw = Math.cos(w);
        const sw = Math.sin(w);
        const p = rnd() * TAU;
        let x = Math.cos(p);
        let y = Math.sin(p);
        const pan = clamp((m - 62) / 60 + side * 0.32, -0.8, 0.8);
        const gl = Math.cos(((pan + 1) * Math.PI) / 4) * amp;
        const gr = Math.sin(((pan + 1) * Math.PI) / 4) * amp;
        const k1 = Math.exp(-1 / (slow * 0.22 * SR));
        const k2 = Math.exp(-1 / (slow * SR));
        let e1 = 0.62;
        let e2 = 0.38;
        for (let i = 0; i < n; i++) {
          const nx = x * cw - y * sw;
          y = x * sw + y * cw;
          x = nx;
          e1 *= k1;
          e2 *= k2;
          const v = y * (e1 + e2);
          L[i] += v * gl;
          R[i] += v * gr;
        }
      }
    }
    // The felt hitting the string.
    const th = new Svf().set(180 + m * 9, 1.1);
    for (let i = 0; i < SR * 0.06; i++) {
      th.run((rnd() * 2 - 1) * Math.exp(-i / (SR * 0.011)));
      const v = th.lp * (0.16 + 0.16 * hard);
      L[i] += v;
      R[i] += v;
    }
    for (let i = 0; i < 60; i++) {
      L[i] *= i / 60;
      R[i] *= i / 60;
    }
    this.cache.set(key, [L, R]);
    return [L, R] as [Float32Array, Float32Array];
  }
  play(out: Bus, notes: Note[], gain = 1, pedal = 0.5) {
    for (const nt of notes) {
      const v = nt.v ?? 0.7;
      const [L, R] = this.tone(nt.m, v < 0.5 ? 0 : v < 0.8 ? 1 : 2);
      const i0 = Math.round(nt.t * SR);
      const hold = nt.len * SR;
      const rel = 1 / (pedal * SR);
      const n = Math.min(L.length, out.n - i0, Math.ceil(hold + pedal * 5 * SR));
      const g = gain * (0.25 + 0.75 * v) * 0.42;
      for (let i = 0; i < n; i++) {
        const e = i < hold ? g : g * Math.exp(-(i - hold) * rel);
        out.L[i0 + i] += L[i] * e;
        out.R[i0 + i] += R[i] * e;
      }
    }
    return out;
  }
}

// ------------------------------------------------------------------ drums
function hit(out: Bus, t: number, sec: number, f: (t: number, i: number) => number | [number, number], g = 1, pan = 0) {
  const i0 = Math.round(t * SR);
  const n = Math.min(out.n - i0, Math.ceil(sec * SR));
  const gl = g * Math.min(1, 1 - pan);
  const gr = g * Math.min(1, 1 + pan);
  for (let i = 0; i < n; i++) {
    if (i0 + i < 0) continue;
    const v = f(i / SR, i);
    if (typeof v === 'number') {
      out.L[i0 + i] += v * gl;
      out.R[i0 + i] += v * gr;
    } else {
      out.L[i0 + i] += v[0] * gl;
      out.R[i0 + i] += v[1] * gr;
    }
  }
}
export interface KickOpt {
  f0?: number;
  punch?: number;
  decay?: number;
  click?: number;
  drive?: number;
  gain?: number;
}
export function kick(out: Bus, t: number, o: KickOpt = {}) {
  const rnd = seeded(77);
  const f0 = o.f0 ?? 46;
  const dec = o.decay ?? 0.3;
  const dr = o.drive ?? 1.9;
  let p = 0;
  const hp = new Svf().set(2600, 0.7);
  hit(out, t, dec * 2.6, (x) => {
    p += (f0 + (o.punch ?? 170) * Math.exp(-x / 0.028) + 1900 * Math.exp(-x / 0.0036)) / SR;
    const env = Math.min(1, x / 0.0008) * (x < 0.045 ? 1 : Math.exp(-(x - 0.045) / (dec * 0.55)));
    hp.run((rnd() * 2 - 1) * Math.exp(-x / 0.0035));
    return Math.tanh(Math.sin(TAU * p) * env * dr) * 0.86 + hp.hp * (o.click ?? 0.4);
  }, o.gain ?? 1);
}
export function clap(out: Bus, t: number, g = 1, seed = 5) {
  const rnd = seeded(seed * 31);
  const a = new Svf().set(1250, 1.1);
  const b = new Svf().set(1600, 1);
  const h1 = new Svf().set(600);
  const h2 = new Svf().set(600);
  hit(out, t, 0.42, (x) => {
    let e = 0;
    for (const d of [0, 0.0105, 0.021]) if (x >= d) e = Math.max(e, Math.exp(-(x - d) / 0.0042));
    if (x > 0.028) e = Math.max(e, 0.75 * Math.exp(-(x - 0.028) / 0.075));
    a.run((rnd() * 2 - 1) * e);
    b.run((rnd() * 2 - 1) * e);
    h1.run(a.bp * 1.7 + a.hp * 0.3);
    h2.run(b.bp * 1.7 + b.hp * 0.3);
    return [h1.hp, h2.hp];
  }, g * 1.25);
}
export function snare(out: Bus, t: number, o: { g?: number; f?: number; dec?: number; noise?: number; tone?: number; bright?: number; seed?: number } = {}) {
  const rnd = seeded((o.seed ?? 9) * 57);
  const f = o.f ?? 192;
  const dec = o.dec ?? 0.13;
  let p1 = 0;
  let p2 = 0;
  const h = new Svf().set(o.bright ?? 1500, 0.7);
  const h2 = new Svf().set(o.bright ?? 1500, 0.7);
  const l = new Svf().set(11000, 0.7);
  const l2 = new Svf().set(11000, 0.7);
  hit(out, t, dec * 6, (x) => {
    p1 += (f * (1 + 0.9 * Math.exp(-x / 0.012))) / SR;
    p2 += (f * 1.78) / SR;
    const tone = (Math.sin(TAU * p1) * Math.exp(-x / (dec * 0.62)) + 0.45 * Math.sin(TAU * p2) * Math.exp(-x / (dec * 0.35))) * (o.tone ?? 0.75);
    const e = (Math.exp(-x / dec) * 0.8 + 0.6 * Math.exp(-x / 0.008)) * (o.noise ?? 0.8) * Math.min(1, x / 0.0006);
    h.run((rnd() * 2 - 1) * e);
    h2.run((rnd() * 2 - 1) * e);
    l.run(h.hp);
    l2.run(h2.hp);
    return [Math.tanh((tone + l.lp) * 1.6) * 0.8, Math.tanh((tone + l2.lp) * 1.6) * 0.8];
  }, o.g ?? 1);
}
const METAL = [1, 1.342, 1.2312, 1.6532, 1.9523, 2.1523];
export function hat(out: Bus, t: number, o: { g?: number; dec?: number; pan?: number; f?: number; seed?: number } = {}) {
  const rnd = seeded((o.seed ?? 11) * 91 + Math.round(t * 1000));
  const dec = o.dec ?? 0.028;
  const ph = METAL.map(() => rnd());
  const h = new Svf().set(o.f ?? 8200, 0.9);
  const h2 = new Svf().set((o.f ?? 8200) * 0.9, 0.7);
  hit(out, t, dec * 7, (x) => {
    let m = 0;
    for (let k = 0; k < 6; k++) {
      ph[k] += (METAL[k] * 3170) / SR;
      if (ph[k] >= 1) ph[k] -= Math.floor(ph[k]);
      m += ph[k] < 0.5 ? 1 : -1;
    }
    h.run((m / 6) * 0.55 + (rnd() * 2 - 1) * 0.75);
    h2.run(h.hp);
    return h2.hp * Math.exp(-x / dec) * Math.min(1, x / 0.0005);
  }, (o.g ?? 1) * 0.8, o.pan ?? 0);
}
export function crash(out: Bus, t: number, g = 1, dec = 1.5, seed = 13) {
  const rnd = seeded(seed * 73);
  const a = new Svf().set(3300, 0.6);
  const b = new Svf().set(3700, 0.6);
  const ph = METAL.map(() => rnd());
  hit(out, t, dec * 3.2, (x) => {
    let m = 0;
    for (let k = 0; k < 6; k++) {
      ph[k] += (METAL[k] * 1740) / SR;
      if (ph[k] >= 1) ph[k] -= Math.floor(ph[k]);
      m += ph[k] < 0.5 ? 1 : -1;
    }
    const e = Math.exp(-x / dec) * 0.8 + 0.5 * Math.exp(-x / 0.04);
    a.run(rnd() * 2 - 1 + m * 0.12);
    b.run(rnd() * 2 - 1 - m * 0.12);
    return [a.hp * e, b.hp * e];
  }, g * 0.42);
}
export function tom(out: Bus, t: number, f: number, g = 1, pan = 0, dec = 0.24) {
  const rnd = seeded(Math.round(f));
  let p = 0;
  const l = new Svf().set(900);
  hit(out, t, dec * 5, (x) => {
    p += (f * (1 + 0.7 * Math.exp(-x / 0.03))) / SR;
    l.run((rnd() * 2 - 1) * Math.exp(-x / 0.02));
    return Math.tanh((Math.sin(TAU * p) * Math.exp(-x / dec) + l.lp * 0.7) * 1.5) * 0.8;
  }, g, pan);
}
/** Low boom for the start of a big section. */
export function impact(out: Bus, t: number, g = 1, dec = 1.3) {
  const rnd = seeded(4242);
  let p = 0;
  const a = new Svf().set(700, 0.6);
  const b = new Svf().set(760, 0.6);
  hit(out, t, dec * 3.5, (x) => {
    p += (31 + 70 * Math.exp(-x / 0.07)) / SR;
    const e = Math.exp(-x / 0.5);
    a.set(300 + 5200 * Math.exp(-x / 0.12), 0.6);
    b.set(320 + 5000 * Math.exp(-x / 0.12), 0.6);
    a.run((rnd() * 2 - 1) * e);
    b.run((rnd() * 2 - 1) * e);
    const s = Math.tanh(Math.sin(TAU * p) * Math.exp(-x / dec) * 1.7) * 0.7;
    return [s + a.lp * 0.5, s + b.lp * 0.5];
  }, g);
}
/** Rising noise before a drop, or falling noise after one. */
export function sweep(out: Bus, t: number, sec: number, f0: number, f1: number, g = 1, curve = 2, q = 1.4) {
  const rnd = seeded(Math.round(t * 100) + 17);
  const a = new Svf();
  const b = new Svf();
  hit(out, t, sec, (x, i) => {
    const k = x / sec;
    if ((i & 15) === 0) {
      const f = f0 * (f1 / f0) ** k;
      a.set(f, q);
      b.set(f * 1.04, q);
    }
    const e = (f1 > f0 ? k ** curve : (1 - k) ** curve) * Math.min(1, x / 0.01) * Math.min(1, (sec - x) / 0.008);
    a.run((rnd() * 2 - 1) * e);
    b.run((rnd() * 2 - 1) * e);
    return [a.bp * 0.8 + a.hp * 0.25, b.bp * 0.8 + b.hp * 0.25];
  }, g * 0.8);
}

// ------------------------------------------------------------------ effects
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1;
    const c = new Float64Array(h);
    const s = new Float64Array(h);
    for (let k = 0; k < h; k++) {
      c[k] = Math.cos((TAU * k) / len);
      s[k] = -Math.sin((TAU * k) / len);
    }
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < h; k++) {
        const a = i + k;
        const b = a + h;
        const xr = re[b] * c[k] - im[b] * s[k];
        const xi = re[b] * s[k] + im[b] * c[k];
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}
/** Impulse response of a big room: dense noise that darkens as it dies away. */
export function room(sec: number, o: { pre?: number; bright?: number; dark?: number; early?: number; seed?: number; low?: number } = {}): Bus {
  const rnd = seeded(o.seed ?? 991);
  const b = new Bus(sec * 1.25 + (o.pre ?? 0.02));
  const pre = Math.round((o.pre ?? 0.02) * SR);
  let el = 0;
  let er = 0;
  for (let i = pre; i < b.n; i++) {
    const t = (i - pre) / SR;
    const fc = (o.dark ?? 1500) + ((o.bright ?? 9000) - (o.dark ?? 1500)) * Math.exp((-t * 3.2) / sec);
    const k = 1 - Math.exp((-TAU * fc) / SR);
    const e = Math.exp((-6.9 * t) / sec) * Math.min(1, t / 0.012 + 0.15);
    el += ((rnd() * 2 - 1) * e - el) * k;
    er += ((rnd() * 2 - 1) * e - er) * k;
    b.L[i] = el;
    b.R[i] = er;
  }
  for (let k = 0; k < 14; k++) {
    const i = pre + Math.round((0.004 + 0.075 * rnd() ** 1.4) * SR);
    const g = (o.early ?? 1) * (rnd() < 0.5 ? -1 : 1) * (0.9 - k * 0.045);
    if (rnd() < 0.5) b.L[i] += g;
    else b.R[i] += g;
  }
  filter(b, 'hp', o.low ?? 170);
  let sum = 0;
  for (let i = 0; i < b.n; i++) sum += b.L[i] ** 2 + b.R[i] ** 2;
  return b.gain(Math.SQRT1_2 / Math.sqrt(sum / 2) );
}
export function convolve(x: Bus, ir: Bus): Bus {
  const out = new Bus({ n: x.n });
  let N = 1;
  while (N < ir.n * 2) N <<= 1;
  N = Math.max(N, 1 << 16);
  const hop = N - ir.n;
  // Left and right travel together as the real and imaginary parts.
  const Hr = new Float64Array(N);
  const Hi = new Float64Array(N);
  const Gr = new Float64Array(N);
  const Gi = new Float64Array(N);
  Hr.set(ir.L);
  fft(Hr, Hi);
  Gr.set(ir.R);
  fft(Gr, Gi);
  for (let o = 0; o < x.n; o += hop) {
    const re = new Float64Array(N);
    const im = new Float64Array(N);
    let any = false;
    for (let i = 0; i < hop && o + i < x.n; i++) {
      re[i] = x.L[o + i];
      im[i] = x.R[o + i];
      if (re[i] || im[i]) any = true;
    }
    if (!any) continue;
    fft(re, im);
    const yr = new Float64Array(N);
    const yi = new Float64Array(N);
    for (let k = 0; k < N; k++) {
      const j = (N - k) & (N - 1);
      // Split the packed spectrum into its two real signals, filter each, and pack again.
      const lr = (re[k] + re[j]) / 2;
      const li = (im[k] - im[j]) / 2;
      const rr = (im[k] + im[j]) / 2;
      const ri = (re[j] - re[k]) / 2;
      const ar = lr * Hr[k] - li * Hi[k];
      const ai = lr * Hi[k] + li * Hr[k];
      const br = rr * Gr[k] - ri * Gi[k];
      const bi = rr * Gi[k] + ri * Gr[k];
      yr[k] = ar - bi;
      yi[k] = -(ai + br);
    }
    fft(yr, yi);
    for (let i = 0; i < N && o + i < x.n; i++) {
      out.L[o + i] += yr[i] / N;
      out.R[o + i] -= yi[i] / N;
    }
  }
  return out;
}
/** Echoes that bounce from side to side. */
export function pingPong(x: Bus, time: number, fb = 0.45, tone = 4200): Bus {
  const out = new Bus({ n: x.n });
  const d = Math.round(time * SR);
  const a = new Svf().set(tone);
  const b = new Svf().set(tone);
  const h1 = new Svf().set(260);
  const h2 = new Svf().set(260);
  for (let i = d; i < x.n; i++) {
    a.run((x.L[i - d] + x.R[i - d]) * 0.5 + out.R[i - d] * fb);
    b.run(out.L[i - d]);
    h1.run(a.lp);
    h2.run(b.lp);
    out.L[i] = h1.hp;
    out.R[i] = h2.hp;
  }
  return out;
}
/** Two slowly moving copies that widen a sound. */
export function chorus(x: Bus, depth = 0.0032, rate = 0.55, mix = 0.5): Bus {
  const out = x.copy();
  for (const [src, dst, ph] of [[x.L, out.L, 0], [x.R, out.R, 1.7]] as const) {
    for (let i = 0; i < x.n; i++) {
      const p = i - (0.011 + depth * Math.sin((TAU * rate * i) / SR + ph)) * SR;
      if (p < 1) continue;
      const k = Math.floor(p);
      const f = p - k;
      dst[i] = src[i] * (1 - mix * 0.35) + (src[k] * (1 - f) + src[k + 1] * f) * mix;
    }
  }
  return out;
}
/** How much everything else ducks when a kick lands. */
export function duck(n: number, kicks: number[], depth = 0.85, hold = 0.04, rel = 0.2): Float32Array {
  const c = new Float32Array(n).fill(1);
  for (const t of kicks) {
    const i0 = Math.round(t * SR);
    const m = Math.ceil((hold + rel * 2.2) * SR);
    for (let i = -160; i < m; i++) {
      const j = i0 + i;
      if (j < 0 || j >= n) continue;
      const x = i / SR;
      const g = i < 0 ? 1 - depth * (1 + i / 160) : x < hold ? 1 - depth : 1 - depth * Math.exp(-(((x - hold) / rel) ** 1.5) * 2.4);
      if (g < c[j]) c[j] = g;
    }
  }
  return c;
}
/** Even out the level of a whole mix. */
export function glue(b: Bus, thresh = -14, ratio = 2.2, att = 0.012, rel = 0.16, make = 0) {
  let e = 0;
  const ka = Math.exp(-1 / (att * SR));
  const kr = Math.exp(-1 / (rel * SR));
  const th = db(thresh);
  const m = db(make);
  let sl = 0;
  let sr = 0;
  const k = 1 - Math.exp((-TAU * 90) / SR);
  for (let i = 0; i < b.n; i++) {
    // Do not let the sub alone pull everything down.
    sl += (b.L[i] - sl) * k;
    sr += (b.R[i] - sr) * k;
    const x = Math.max(Math.abs(b.L[i] - sl * 0.6), Math.abs(b.R[i] - sr * 0.6));
    e = x > e ? ka * e + (1 - ka) * x : kr * e + (1 - kr) * x;
    const g = e > th ? (e / th) ** (1 / ratio - 1) * m : m;
    b.L[i] *= g;
    b.R[i] *= g;
  }
  return b;
}
/** Integrated loudness in LUFS. */
export function loudness(b: Bus): number {
  const c = b.copy();
  eq(c, 'high', 1680, 4, 0.71);
  filter(c, 'hp', 38, 0.5);
  const w = Math.round(0.4 * SR);
  const h = Math.round(0.1 * SR);
  const e: number[] = [];
  for (let i = 0; i + w <= c.n; i += h) {
    let s = 0;
    for (let k = 0; k < w; k++) s += c.L[i + k] ** 2 + c.R[i + k] ** 2;
    e.push(s / w);
  }
  const L = (x: number) => -0.691 + 10 * Math.log10(x + 1e-12);
  const mean = (a: number[]) => a.reduce((p, q) => p + q, 0) / Math.max(1, a.length);
  const g1 = e.filter((x) => L(x) > -70);
  const th = L(mean(g1)) - 10;
  return L(mean(g1.filter((x) => L(x) > th)));
}
/** Bring a mix to a loudness without letting peaks through. */
export function master(b: Bus, lufs = -10, ceil = -1) {
  filter(b, 'hp', 32, 0.7);
  const c = db(ceil);
  let pre = db(lufs - loudness(b));
  let out = b;
  for (let pass = 0; pass < 3; pass++) {
    out = b.copy().gain(pre);
    // Rounded peaks first, then a limiter that sees 5 ms ahead.
    for (let i = 0; i < out.n; i++) {
      for (const ch of [out.L, out.R]) {
        const x = ch[i];
        const a = Math.abs(x);
        if (a > 0.7) ch[i] = Math.sign(x) * (0.7 + 0.75 * Math.tanh((a - 0.7) / 0.75));
      }
    }
    const la = Math.round(0.005 * SR);
    const need = new Float32Array(out.n);
    for (let i = 0; i < out.n; i++) need[i] = Math.min(1, c / Math.max(1e-9, Math.abs(out.L[i]), Math.abs(out.R[i])));
    // Lowest gain needed within the window ahead.
    const q = new Int32Array(out.n);
    let qh = 0;
    let qt = 0;
    const kr = 1 - Math.exp(-1 / (0.09 * SR));
    let g = 1;
    const line = new Float32Array(la);
    let sum = la;
    line.fill(1);
    for (let i = 0; i < out.n + la; i++) {
      if (i < out.n) {
        while (qt > qh && need[q[qt - 1]] >= need[i]) qt--;
        q[qt++] = i;
      }
      while (qt > qh && q[qh] < i - la) qh++;
      const lo = qt > qh ? need[q[qh]] : 1;
      g = lo < g ? lo : g + (lo - g) * kr;
      const p = i % la;
      sum += g - line[p];
      line[p] = g;
      const j = i - la;
      if (j >= 0) {
        const s = sum / la;
        out.L[j] = clamp(out.L[j] * s, -c, c);
        out.R[j] = clamp(out.R[j] * s, -c, c);
      }
    }
    const got = loudness(out);
    if (Math.abs(got - lufs) < 0.3) break;
    pre *= db((lufs - got) * 1.1);
  }
  b.L.set(out.L);
  b.R.set(out.R);
  return b;
}
export function wav(b: Bus): Buffer {
  const buf = Buffer.alloc(44 + b.n * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + b.n * 4, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(b.n * 4, 40);
  const rnd = seeded(5);
  for (let i = 0; i < b.n; i++) {
    const dl = (rnd() - rnd()) / 32768;
    const dr = (rnd() - rnd()) / 32768;
    buf.writeInt16LE(Math.round(clamp(b.L[i] + dl, -1, 1) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(clamp(b.R[i] + dr, -1, 1) * 32767), 46 + i * 4);
  }
  return buf;
}
