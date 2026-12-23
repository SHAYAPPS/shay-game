/** Renders the crowd and the pyro into public/sound/arena.mp3. Usage: node tools/compose/arena-sounds.ts [--out DIR] (needs ffmpeg) */
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARENA, ARENA_LENGTH, type ArenaSound } from '../../src/audio/arena.ts';
import { Bus, clamp, clap, convolve, db, eq, filter, room, seeded, SR, Svf, wav } from './synth.ts';

const TAU = Math.PI * 2;
type Vowel = [number, number, number];
const OO: Vowel = [340, 780, 2500];
const AH: Vowel = [800, 1220, 2800];
const EH: Vowel = [560, 1800, 2600];
const EE: Vowel = [320, 2250, 2950];
const VOW = [OO, AH, EH, EE, [480, 860, 2500] as Vowel];

interface Shout {
  t: number;
  len: number;
  /** Pitch at start, peak and end. */
  p0: number;
  p1: number;
  p2: number;
  a: Vowel;
  b: Vowel;
  g: number;
  pan: number;
  breath: number;
  att?: number;
}
/** One person making one noise. */
function shout(out: Bus, s: Shout, rnd: () => number) {
  const i0 = Math.round(s.t * SR);
  const n = Math.min(out.n - i0, Math.ceil(s.len * SR));
  if (n <= 0 || i0 < 0) return;
  const f = [new Svf(), new Svf(), new Svf()];
  const size = 0.92 + 0.2 * rnd();
  const wob = 4 + rnd() * 3;
  const wp = rnd() * TAU;
  const gl = Math.cos(((s.pan + 1) * Math.PI) / 4) * s.g;
  const gr = Math.sin(((s.pan + 1) * Math.PI) / 4) * s.g;
  const att = s.att ?? 0.06;
  let p = rnd();
  let dt = 0;
  let e = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const k = t / s.len;
    if ((i & 31) === 0) {
      const hz = k < 0.3 ? s.p0 + (s.p1 - s.p0) * Math.sin((k / 0.3) * Math.PI * 0.5) : s.p1 + (s.p2 - s.p1) * ((k - 0.3) / 0.7) ** 1.3;
      dt = (hz * (1 + 0.012 * Math.sin(TAU * wob * t + wp) + 0.008 * (rnd() - 0.5))) / SR;
      const m = clamp(k * 1.8, 0, 1);
      for (let q = 0; q < 3; q++) f[q].set((s.a[q] + (s.b[q] - s.a[q]) * m) * size, [6, 8, 9][q]);
      e = Math.min(1, t / att) * Math.min(1, ((1 - k) * s.len) / 0.18) * (0.75 + 0.25 * Math.cos(k * 3));
    }
    p += dt;
    if (p >= 1) p -= 1;
    const x = (2 * p - 1) * (1 - s.breath) + (rnd() * 2 - 1) * s.breath * 1.3;
    f[0].run(x);
    f[1].run(x);
    f[2].run(x);
    const y = (f[0].bp + f[1].bp * 0.6 + f[2].bp * 0.3) * e;
    out.L[i0 + i] += y * gl;
    out.R[i0 + i] += y * gr;
  }
}
function whistle(out: Bus, t: number, g: number, pan: number, rnd: () => number) {
  const len = 0.35 + rnd() * 0.7;
  const f0 = 1700 + rnd() * 900;
  const f1 = f0 * (1.15 + rnd() * 0.45);
  const i0 = Math.round(t * SR);
  let p = 0;
  const bend = rnd() < 0.5;
  for (let i = 0; i < len * SR && i0 + i < out.n; i++) {
    const k = i / (len * SR);
    const f = bend ? f0 + (f1 - f0) * Math.sin(k * Math.PI) : f0 + (f1 - f0) * k ** 0.6;
    p += f / SR;
    const y = (Math.sin(TAU * p) + (rnd() - 0.5) * 0.25) * Math.min(1, k * 14) * Math.min(1, (1 - k) * 9) * g;
    out.L[i0 + i] += y * (1 - pan) * 0.5;
    out.R[i0 + i] += y * (1 + pan) * 0.5;
  }
}
/** A stadium full of people. `when` says how eager they are at each moment, 0..1. */
function crowd(sec: number, voices: number, when: (t: number) => number, o: { seed: number; scream: number; whistles: number; claps?: number }) {
  const rnd = seeded(o.seed);
  const near = new Bus(sec);
  const far = new Bus(sec);
  let made = 0;
  for (let tries = 0; made < voices && tries < voices * 40; tries++) {
    const t = rnd() * sec;
    if (rnd() > when(t)) continue;
    made++;
    const high = rnd() < 0.5;
    const base = high ? 330 + rnd() * 330 : 170 + rnd() * 190;
    const kind = rnd();
    const pan = (rnd() * 2 - 1) * 0.95;
    const g = 0.25 + 0.75 * rnd() ** 2;
    const s: Shout =
      kind < 0.42
        ? { t, len: 0.8 + rnd() * 1.7, p0: base * 0.8, p1: base * (1.25 + rnd() * 0.4), p2: base * 0.9, a: OO, b: rnd() < 0.5 ? OO : [420, 900, 2500], g, pan, breath: 0.14 }
        : kind < 0.75
          ? { t, len: 0.6 + rnd() * 1.1, p0: base * 1.05, p1: base * 1.25, p2: base * 0.72, a: EE, b: AH, g: g * 0.8, pan, breath: 0.2 }
          : { t, len: 0.7 + rnd() * 1.6, p0: base * 1.3, p1: base * (1.6 + rnd() * o.scream), p2: base * 1.3, a: AH, b: rnd() < 0.5 ? AH : EH, g: g * 0.6, pan, breath: 0.35 };
    shout(rnd() < 0.3 ? near : far, s, rnd);
  }
  for (let i = 0; i < o.whistles; i++) {
    const t = rnd() * (sec - 1);
    if (rnd() < when(t)) whistle(far, t, 0.5 + rnd(), (rnd() * 2 - 1) * 0.9, rnd);
  }
  for (let i = 0; i < (o.claps ?? 0); i++) {
    const t = rnd() * (sec - 0.3);
    if (rnd() < when(t)) handClap(far, t, 0.7 * rnd(), (rnd() * 2 - 1) * 0.9, rnd);
  }
  filter(far, 'lp', 4600);
  filter(near, 'lp', 7500);
  const wet = convolve(far.copy().gain(0.9).add(near, 0.5), room(2.8, { bright: 5200, dark: 1500, pre: 0.04, seed: o.seed + 5 }));
  return near.gain(0.5).add(far, 0.65).add(wet, 1.1);
}
function handClap(out: Bus, t: number, g: number, pan: number, rnd: () => number) {
  const i0 = Math.round(t * SR);
  const f = new Svf().set(900 + rnd() * 1500, 1.6);
  const d = 0.004 + rnd() * 0.006;
  for (let i = 0; i < SR * 0.05 && i0 + i < out.n; i++) {
    if (i0 + i < 0) continue;
    f.run((rnd() * 2 - 1) * Math.exp(-i / SR / d));
    out.L[i0 + i] += f.bp * g * (1 - pan) * 1.4;
    out.R[i0 + i] += f.bp * g * (1 + pan) * 1.4;
  }
}
/** People talking and waiting. */
function murmur(sec: number) {
  const rnd = seeded(808);
  const b = new Bus(sec);
  for (let v = 0; v < 190; v++) {
    const f0 = rnd() < 0.5 ? 175 + rnd() * 70 : 95 + rnd() * 50;
    const pan = (rnd() * 2 - 1) * 0.95;
    const g = 0.2 + 0.8 * rnd() ** 2.5;
    let t = rnd() * 2 - 1;
    while (t < sec) {
      const words = 3 + Math.floor(rnd() * 14);
      for (let w = 0; w < words && t < sec; w++) {
        const len = 0.1 + rnd() * 0.16;
        const p = f0 * (1.15 - (0.3 * w) / words + 0.12 * (rnd() - 0.5));
        shout(b, { t, len: len + 0.05, p0: p, p1: p * 1.06, p2: p * 0.93, a: VOW[Math.floor(rnd() * 5)], b: VOW[Math.floor(rnd() * 5)], g: g * (0.6 + 0.4 * rnd()), pan, breath: 0.22, att: 0.02 }, rnd);
        t += len * (0.95 + 0.3 * rnd());
      }
      t += 0.3 + rnd() * 2.6;
    }
  }
  filter(b, 'lp', 2900);
  const wet = convolve(b, room(2.4, { bright: 3800, dark: 1100, seed: 3 }));
  return b.gain(0.5).add(wet, 1.2);
}

function noise(sec: number, f: (t: number) => number, shape: (b: Bus) => Bus, seed: number) {
  const rnd = seeded(seed);
  const b = new Bus(sec);
  for (let i = 0; i < b.n; i++) {
    const e = f(i / SR);
    b.L[i] = (rnd() * 2 - 1) * e;
    b.R[i] = (rnd() * 2 - 1) * e;
  }
  return shape(b);
}
const outdoors = (b: Bus, wet: number, seed = 60) => b.add(convolve(b, room(3, { bright: 3000, dark: 700, pre: 0.09, seed, low: 60 })), wet);
const thump = (sec: number, f0: number, f1: number, fall: number, dec: number) => {
  const b = new Bus(sec);
  let p = 0;
  for (let i = 0; i < b.n; i++) {
    const t = i / SR;
    p += (f0 + f1 * Math.exp(-t / fall)) / SR;
    b.L[i] = b.R[i] = Math.sin(TAU * p) * Math.exp(-t / dec) * Math.min(1, t / 0.001);
  }
  return b;
};

const MAKE: Record<ArenaSound, () => Bus> = {
  murmur: () => murmur(16),
  roar: () => crowd(16, 420, () => 1, { seed: 11, scream: 0.5, whistles: 16, claps: 700 }),
  cheer1: () => crowd(7.5, 330, (t) => (t < 0.25 ? t * 2 : t < 2 ? 1 : Math.max(0, 1 - (t - 2) / 3.6) ** 1.6), { seed: 21, scream: 0.6, whistles: 14, claps: 500 }),
  cheer2: () => crowd(7.5, 300, (t) => (t < 1.4 ? (t / 1.4) ** 1.5 : t < 2.6 ? 1 : Math.max(0, 1 - (t - 2.6) / 3.2) ** 1.6), { seed: 31, scream: 0.9, whistles: 10, claps: 260 }),
  cheer3: () => crowd(5.5, 230, (t) => (t < 0.15 ? 1 : Math.max(0, 1 - t / 4) ** 1.8), { seed: 41, scream: 0.4, whistles: 8, claps: 200 }),
  hey: () => {
    const rnd = seeded(51);
    const b = new Bus(1.8);
    for (let i = 0; i < 260; i++) {
      const base = rnd() < 0.45 ? 270 + rnd() * 160 : 150 + rnd() * 110;
      shout(b, { t: 0.03 + (rnd() + rnd()) * 0.035, len: 0.2 + rnd() * 0.12, p0: base * 1.1, p1: base * 1.3, p2: base * 0.85, a: EH, b: EE, g: 0.3 + 0.7 * rnd() ** 2, pan: (rnd() * 2 - 1) * 0.95, breath: 0.25, att: 0.015 }, rnd);
    }
    filter(b, 'lp', 4800);
    return b.add(convolve(b, room(2.2, { bright: 4500, dark: 1200, seed: 52 })), 0.8);
  },
  clap: () => {
    const rnd = seeded(61);
    const b = new Bus(1.2);
    for (let i = 0; i < 420; i++) handClap(b, 0.03 + (rnd() + rnd() + rnd() - 1.5) * 0.02, rnd(), (rnd() * 2 - 1) * 0.95, rnd);
    clap(b, 0.03, 0.5);
    filter(b, 'lp', 5200);
    return b.add(convolve(b, room(1.4, { bright: 4000, dark: 1200, seed: 62 })), 0.6);
  },
  flame: () => {
    const b = noise(1.9, (t) => Math.min(1, t / 0.03) * Math.exp(-t / 0.42), (x) => filter(x, 'lp', (t) => 240 + 2300 * Math.exp(-t / 0.2), 0.8), 71);
    // The flicker in a big flame is slow enough to hear.
    b.shape((t) => 0.75 + 0.25 * Math.sin(TAU * 13 * t + 2 * Math.sin(TAU * 3.1 * t)));
    return b.add(thump(1.9, 38, 40, 0.06, 0.3), 0.5);
  },
  fireball: () => outdoors(noise(2.9, (t) => Math.min(1, t / 0.02) * Math.exp(-t / 0.6), (x) => filter(x, 'lp', (t) => 180 + 2900 * Math.exp(-t / 0.22), 0.8), 72).add(thump(2.9, 32, 60, 0.05, 0.6), 0.9), 0.4),
  co2: () => noise(1.9, (t) => Math.min(1, t / 0.008) * (0.35 * Math.exp(-t / 0.06) + (t < 0.45 ? 0.75 : 0.75 * Math.exp(-(t - 0.45) / 0.22))), (x) => filter(eq(x, 'peak', 5200, 6, 0.6), 'hp', 1500), 73),
  lift: () => {
    const b = outdoors(thump(1.9, 60, 120, 0.02, 0.11).add(noise(1.9, (t) => Math.exp(-t / 0.05), (x) => filter(x, 'lp', 900), 74), 0.7), 0.35);
    const rnd = seeded(75);
    let p = 0;
    for (let i = 0; i < 1.3 * SR; i++) {
      const t = i / SR;
      p += (1500 + 1100 * t - 500 * t * t + 30 * Math.sin(TAU * 21 * t)) / SR;
      const y = (Math.sin(TAU * p) + (rnd() - 0.5) * 0.5) * 0.05 * Math.min(1, t * 6) * Math.max(0, 1 - t / 1.3);
      b.L[i] += y;
      b.R[i] += y;
    }
    return b;
  },
  boom: () => outdoors(thump(3.9, 34, 90, 0.035, 0.5).add(noise(3.9, (t) => Math.exp(-t / 0.012) * 1.2 + 0.5 * Math.exp(-t / 0.35), (x) => filter(x, 'lp', (t) => 260 + 6500 * Math.exp(-t / 0.05)), 76), 0.9), 0.75, 61),
  crackle: () => {
    const rnd = seeded(77);
    const b = new Bus(3.4);
    for (let i = 0; i < 420; i++) {
      const t = 0.1 + rnd() ** 1.5 * 2.6;
      const i0 = Math.round(t * SR);
      const d = 0.0012 + rnd() * 0.003;
      const g = 0.3 + 0.7 * rnd() ** 2;
      const pan = rnd();
      for (let k = 0; k < SR * 0.018; k++) {
        const y = (rnd() * 2 - 1) * Math.exp(-k / SR / d) * g;
        b.L[i0 + k] += y * pan;
        b.R[i0 + k] += y * (1 - pan);
      }
    }
    return outdoors(filter(b, 'hp', 700), 0.3);
  },
  spark: () => noise(2.6, (t) => Math.min(1, t / 0.05) * Math.exp(-Math.max(0, t - 1.2) / 0.4) * 0.8, (x) => {
    const rnd = seeded(79);
    let g = 1;
    for (let i = 0; i < x.n; i++) {
      if ((i & 63) === 0) g = 0.55 + 0.75 * rnd() ** 3;
      x.L[i] *= g;
      x.R[i] *= g;
    }
    return filter(x, 'hp', 2600);
  }, 78),
  confetti: () => outdoors(thump(1.9, 70, 160, 0.015, 0.07).add(noise(1.9, (t) => Math.exp(-t / 0.02) + 0.35 * Math.exp(-t / 0.22), (x) => filter(x, 'hp', 400), 80), 0.8), 0.25),
  comet: () => noise(1.9, (t) => Math.min(1, t / 0.02) * Math.exp(-t / 0.5), (x) => filter(x, 'bp', (t) => 2600 * Math.exp(-t / 0.8) + 500, 1.2), 81).add(thump(1.9, 60, 120, 0.02, 0.09), 0.8),
};
/** Peak level of each sound in the file; the app sets the rest. */
const PEAK: Partial<Record<ArenaSound, number>> = { murmur: -8, roar: -3, spark: -6 };

const args = process.argv.slice(2);
const dir = args[0] === '--out' ? args[1] : fileURLToPath(new URL('../../public/sound', import.meta.url));
mkdirSync(dir, { recursive: true });
const all = new Bus(ARENA_LENGTH);
for (const name of Object.keys(ARENA) as ArenaSound[]) {
  const [at, len] = ARENA[name];
  const t0 = Date.now();
  const b = MAKE[name]();
  filter(b, 'hp', 30);
  let pk = 1e-9;
  // Ignore the very rarest peaks, then let the soft knee catch them.
  const s = Float32Array.from({ length: Math.floor(b.n / 4) }, (_, i) => Math.max(Math.abs(b.L[i * 4]), Math.abs(b.R[i * 4]))).sort();
  pk = s[Math.floor(s.length * 0.9995)];
  const g = db(PEAK[name] ?? -1.5) / pk;
  const n = Math.min(b.n, Math.round((name === 'murmur' || name === 'roar' ? len + 1 : len) * SR));
  const i0 = Math.round(at * SR);
  for (let i = 0; i < n && i0 + i < all.n; i++) {
    const e = Math.min(1, (n - i) / (0.02 * SR));
    all.L[i0 + i] = Math.tanh(b.L[i] * g * e * 0.95);
    all.R[i0 + i] = Math.tanh(b.R[i] * g * e * 0.95);
  }
  console.log(`${name} ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
const tmp = join(tmpdir(), `arena-${process.pid}.wav`);
writeFileSync(tmp, wav(all));
const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-c:a', 'libmp3lame', '-b:a', '112k', join(dir, 'arena.mp3')], { stdio: 'inherit' });
rmSync(tmp);
if (r.status) throw new Error('ffmpeg failed');
