/** The house set list. Four original songs written for this show, played by the synthesizer next door. */
import {
  Bus, chorus, choir, clap, convolve, crash, db, duck, eq, filter, glue, hat, impact, kick, master, Piano, pingPong, room, seeded, snare, SR, sweep, synth, tom, type Note, type Voice,
} from './synth.ts';

export interface Song {
  file: string;
  title: string;
  bpm: number;
  key: string;
  render(): Bus;
}

/** Turns bars and sixteenths into seconds. */
class Grid {
  readonly step: number;
  readonly bar: number;
  readonly bars: number;
  readonly sec: number;
  constructor(bpm: number, bars: number, tail = 3.5) {
    this.step = 60 / bpm / 4;
    this.bar = this.step * 16;
    this.bars = bars;
    this.sec = bars * this.bar + tail;
  }
  at(bar: number, step = 0) {
    return bar * this.bar + step * this.step + 0.02;
  }
}
/** [step, length in steps, pitch, loudness] */
type Bar = [number, number, number, number?][];
const line = (g: Grid, bar: number, bars: Bar[], tr = 0, vel = 1): Note[] => bars.flatMap((b, i) => b.map(([s, l, m, v = 1]) => ({ t: g.at(bar + i, s), len: l * g.step * 0.98, m: m + tr, v: v * vel })));
const span = (a: number, b: number, step = 1) => Array.from({ length: Math.ceil((b - a) / step) }, (_, i) => a + i * step);
/** 0 before `a`, 1 after `b`. */
const ramp = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));

/** Set a track by how loud its busy passages are, so the balance is known without hearing it. */
function level(b: Bus, dbfs: number) {
  const w = Math.round(0.2 * SR);
  const e: number[] = [];
  for (let i = 0; i + w < b.n; i += w) {
    let s = 0;
    for (let k = 0; k < w; k++) s += b.L[i + k] ** 2 + b.R[i + k] ** 2;
    if (s > 1e-7 * w) e.push(s / w / 2);
  }
  e.sort((p, q) => p - q);
  const r = Math.sqrt(e[Math.floor(e.length * 0.88)] ?? 0);
  return r > 0 ? b.gain(db(dbfs) / r) : b;
}
interface Part {
  bus: Bus;
  db: number;
  rev?: number;
  dly?: number;
  duck?: Float32Array;
}
function mixdown(g: Grid, parts: Part[], ir: Bus, echo: number, o: { lufs: number; duckRev?: Float32Array; fade?: number; gaps?: [number, number][] }) {
  const out = new Bus(g.sec);
  const rev = new Bus(g.sec);
  const dly = new Bus(g.sec);
  for (const p of parts) {
    level(p.bus, p.db);
    if (p.rev) rev.add(p.bus, p.rev);
    if (p.dly) dly.add(p.bus, p.dly);
    if (p.duck) p.bus.mulCurve(p.duck);
    out.add(p.bus);
  }
  const wetD = pingPong(dly, echo, 0.42);
  rev.add(wetD, 0.35);
  const wet = convolve(rev, ir);
  if (o.duckRev) {
    wet.mulCurve(o.duckRev);
    wetD.mulCurve(o.duckRev);
  }
  out.add(wetD).add(wet);
  glue(out, -13, 2, 0.02, 0.18);
  eq(out, 'high', 10500, -2);
  eq(out, 'peak', 320, -1.2, 0.8);
  // The breath before a drop: everything stops, room and all.
  for (const [a, b] of o.gaps ?? []) {
    for (let i = Math.round(a * SR); i < b * SR && i < out.n; i++) {
      const t = i / SR;
      const v = Math.min(1, Math.exp(-(t - a) / 0.03) + 0.02 + ramp(t, b - 0.004, b));
      out.L[i] *= v;
      out.R[i] *= v;
    }
  }
  if (o.fade) out.shape((t) => 1 - ramp(t, g.sec - o.fade!, g.sec - 0.05) ** 1.5);
  return master(out, o.lufs);
}

const SUPER: Voice = { wave: 'saw', voices: 7, detune: 19, width: 0.95, a: 0.003, d: 0.35, s: 0.75, r: 0.12, cut: 8800, q: 0.6, track: 0.1 };
const PLUCK: Voice = { wave: 'saw', voices: 3, detune: 9, width: 0.6, a: 0.002, d: 0.13, s: 0.05, r: 0.1, cut: 700, q: 1.3, envOct: 2.6, envD: 0.07, track: 0.5 };
const PAD: Voice = { wave: 'saw', voices: 6, detune: 15, width: 1, a: 0.5, d: 1, s: 0.85, r: 1, cut: 1300, q: 0.6, drift: 1.2 };

// ---------------------------------------------------------------- 1. Afterglow
/** Progressive house built around one big singalong hook. */
const afterglow: Song = {
  file: 'afterglow', title: 'Afterglow', bpm: 128, key: 'F minor',
  render() {
    const g = new Grid(128, 112);
    const S = { intro: 0, verse: 8, brk: 24, build: 32, drop: 40, post: 56, brk2: 64, build2: 80, drop2: 88, outro: 104 };
    const kicks: number[] = [];
    const k = new Bus(g.sec);
    const dr = new Bus(g.sec);
    const tops = new Bus(g.sec);
    const fx = new Bus(g.sec);
    const beat = (bar: number, s: number, gain = 1) => {
      kicks.push(g.at(bar, s));
      kick(k, g.at(bar, s), { f0: 43.6, punch: 165, decay: 0.3, drive: 2.1, click: 0.45, gain });
    };
    const four = (a: number, b: number, o: { clap?: boolean; hats?: number; ride?: boolean; fill?: boolean; soft?: number } = {}) => {
      for (const bar of span(a, b)) {
        const last = (bar - a) % 8 === 7;
        for (const s of [0, 4, 8, 12]) if (!(last && o.fill && s === 12)) beat(bar, s, o.soft ?? 1);
        if (o.clap !== false) for (const s of [4, 12]) clap(dr, g.at(bar, s), 0.9 * (o.soft ?? 1));
        const h = o.hats ?? 1;
        if (h > 0) {
          for (const s of [2, 6, 10, 14]) hat(tops, g.at(bar, s), { g: 0.75 * h, dec: 0.085, f: 7600 });
          for (const s of span(0, 16)) hat(tops, g.at(bar, s) + (s & 1 ? 0.006 : 0), { g: h * [0.32, 0.16, 0.26, 0.2][s & 3], dec: 0.018, pan: s & 1 ? 0.35 : -0.25, f: 9200 });
        }
        if (o.ride) for (const s of [0, 4, 8, 12]) hat(tops, g.at(bar, s), { g: 0.55, dec: 0.2, f: 5600, pan: 0.2 });
        if (last && o.fill) for (const s of [12, 13, 14, 15]) snare(dr, g.at(bar, s), { g: 0.5 + 0.12 * (s - 12), f: 200, dec: 0.09 });
      }
    };
    for (const bar of span(4, 8)) for (const s of [0, 4, 8, 12]) beat(bar, s, 0.55);
    four(S.verse, S.brk, { hats: 0.55, fill: true, soft: 0.62 });
    four(S.drop, S.post, { fill: true });
    four(S.post, S.brk2, { hats: 0.6, soft: 0.7 });
    four(S.drop2, S.outro, { ride: true, fill: true });
    four(S.outro, S.outro + 6, { hats: 0.5, soft: 0.6 });
    for (const b of [S.verse, S.drop, S.drop + 8, S.post, S.drop2, S.drop2 + 8, S.outro]) crash(tops, g.at(b), b === S.drop || b === S.drop2 ? 1 : 0.65, 1.7);
    for (const b of [S.drop, S.drop2]) {
      impact(fx, g.at(b), 1.1, 1.5);
      sweep(fx, g.at(b), g.bar * 2, 9000, 500, 0.5, 1.6);
    }
    for (const b of [S.brk, S.brk2, S.outro + 6]) {
      impact(fx, g.at(b), 0.55, 1.6);
      sweep(fx, g.at(b), g.bar * 2, 7000, 300, 0.35, 1.6);
    }
    // Snare rolls that double in speed, then nothing at all for one beat.
    for (const b of [S.build, S.build2]) {
      for (const bar of span(0, 8)) {
        const every = bar < 4 ? 4 : bar < 6 ? 2 : bar < 7 ? 1 : 0.5;
        for (const s of span(0, bar === 7 ? 12 : 16, every)) {
          const p = (bar + s / 16) / 8;
          snare(dr, g.at(b + bar, s), { g: 0.22 + 0.62 * p, f: 180 + 170 * p * p, dec: 0.075, bright: 1100 + 1800 * p, seed: 9 + (s % 2) });
        }
        if (bar < 6) for (const s of [0, 4, 8, 12]) beat(b + bar, s, 0.7);
      }
      sweep(fx, g.at(b), g.bar * 8 - g.step * 4, 300, 9500, 0.85, 2.2);
      synth(fx, [{ t: g.at(b), len: g.bar * 8 - g.step * 4, m: 77, v: 0.6 }], { wave: 'saw', voices: 5, detune: 25, a: g.bar * 6, s: 1, r: 0.03, cut: (t) => 500 + 7000 * ramp(t, g.at(b), g.at(b + 8)) ** 2, glide: g.bar * 4 }, 5);
    }

    const D = [49, 56, 61, 65, 68, 72];
    const E = [51, 58, 63, 67, 70, 75];
    const F = [53, 60, 65, 68, 72, 75];
    const A = [48, 56, 60, 63, 68, 72];
    const G = [55, 58, 63, 67, 70, 75];
    const prog = [D, E, F, A, D, E, F, G];
    const roots = [37, 39, 41, 36, 37, 39, 41, 43];
    const hook: Bar[] = [
      [[0, 3, 72], [3, 3, 72], [6, 2, 68], [8, 3, 72], [11, 3, 73], [14, 2, 72]],
      [[0, 3, 70], [3, 3, 70], [6, 2, 67], [8, 3, 70], [11, 3, 72], [14, 2, 70]],
      [[0, 3, 68], [3, 3, 68], [6, 2, 65], [8, 3, 68], [11, 3, 72], [14, 2, 75]],
      [[0, 6, 75], [6, 2, 73], [8, 5, 72], [14, 2, 70]],
      [[0, 3, 77], [3, 3, 77], [6, 2, 75], [8, 3, 72], [11, 3, 75], [14, 2, 77]],
      [[0, 3, 79], [3, 3, 77], [6, 2, 75], [8, 3, 70], [11, 3, 75], [14, 2, 79]],
      [[0, 3, 80], [3, 3, 79], [6, 2, 77], [8, 3, 72], [11, 3, 77], [14, 2, 79]],
      [[0, 6, 79], [6, 2, 77], [8, 8, 75]],
    ];
    const song: Bar[] = [
      [[0, 6, 72], [6, 2, 68], [8, 8, 72]],
      [[0, 10, 70], [12, 4, 67]],
      [[0, 6, 68], [6, 2, 70], [8, 8, 72]],
      [[0, 8, 75], [8, 4, 73], [12, 4, 72]],
      [[0, 6, 77], [6, 2, 75], [8, 8, 72]],
      [[0, 8, 75], [8, 4, 70], [12, 4, 72]],
      [[0, 6, 72], [6, 2, 73], [8, 4, 75], [12, 4, 77]],
      [[0, 14, 79]],
    ];
    const chord = (bar: number, steps: [number, number][], v = 1): Note[] => prog[bar & 7].flatMap((m) => steps.map(([s, l]) => ({ t: g.at(bar, s), len: l * g.step, m, v })));

    const saws = new Bus(g.sec);
    const stab: [number, number][] = [[0, 2.6], [3, 2.6], [6, 1.6], [8, 2.6], [11, 2.6], [14, 1.6]];
    for (const [a, n] of [[S.drop, 16], [S.drop2, 16]]) for (const bar of span(a, a + n)) synth(saws, chord(bar, bar % 4 === 3 ? [[0, 5.5], [6, 1.6], [8, 7]] : stab), SUPER, bar);
    const sus = new Bus(g.sec);
    for (const bar of [...span(S.drop, S.post), ...span(S.drop2, S.outro)]) synth(sus, chord(bar, [[0, 16]], 0.8), { ...SUPER, cut: 3600, voices: 5 }, bar + 50);
    // The same chords climbing out of a filter during the builds.
    for (const b of [S.build, S.build2]) for (const bar of span(0, 8)) synth(sus, chord(b + bar, bar < 4 ? [[0, 16]] : bar < 7 ? span(0, 16, 2).map((s) => [s, 1.5]) : span(0, 12).map((s) => [s, 0.8]), 0.75), { ...SUPER, cut: (t) => 350 * 22 ** ramp(t, g.at(b), g.at(b + 8)), voices: 5 }, bar + 90);
    for (const bar of span(S.post, S.brk2)) synth(sus, chord(bar, [[2, 1.6], [6, 1.6], [10, 1.6], [14, 1.6]], 0.7), { ...SUPER, cut: 2400, voices: 5 }, bar + 70);
    filter(saws, 'hp', 170);
    filter(sus, 'hp', 150);

    const lead = new Bus(g.sec);
    const hk = [...line(g, S.drop, hook), ...line(g, S.drop + 8, hook), ...line(g, S.drop2, hook), ...line(g, S.drop2 + 8, hook)];
    synth(lead, hk, { ...SUPER, detune: 13, voices: 7, cut: 9800, r: 0.16 }, 7);
    synth(lead, hk.map((n) => ({ ...n, m: n.m + 12, v: 0.45 })), { ...SUPER, voices: 5, detune: 22 }, 8);
    synth(lead, hk.map((n) => ({ ...n, v: 0.5 })), { wave: 'square', voices: 2, detune: 6, cut: 3200, a: 0.004, d: 0.3, s: 0.7, r: 0.1 }, 9);
    filter(lead, 'hp', 260);

    const vox = new Bus(g.sec);
    choir(vox, [...line(g, S.verse + 8, song, 0, 0.8), ...line(g, S.brk, song), ...line(g, S.brk2, song, 0, 0.9), ...line(g, S.brk2 + 8, song)], { vowel: 'oh', to: 'ah', singers: 4, a: 0.05, glide: 0.05, vib: 20, r: 0.35, seed: 4 });
    choir(vox, line(g, S.brk2 + 8, song, -12, 0.55), { vowel: 'oh', to: 'ah', singers: 3, a: 0.06, seed: 6 });
    filter(vox, 'hp', 190);
    // The whole field singing the hook in the last chorus.
    const gang = new Bus(g.sec);
    choir(gang, [...line(g, S.drop2 + 8, hook, -12), ...line(g, S.drop + 8, hook, -12, 0.7)], { vowel: 'oh', singers: 9, a: 0.03, vib: 10, breath: 0.25, width: 1, r: 0.12, seed: 9 });
    filter(gang, 'hp', 220);

    const pl = new Bus(g.sec);
    const arp = [0, 2, 4, 3, 5, 4, 2, 3, 1, 3, 5, 4, 2, 4, 3, 5];
    const pn: Note[] = [];
    for (const bar of [...span(0, S.brk), ...span(S.brk, S.build), ...span(S.post, S.build2), ...span(S.outro, S.outro + 7)]) for (const s of span(0, 16)) pn.push({ t: g.at(bar, s), len: g.step * 0.8, m: prog[bar & 7][arp[s]] + 12, v: [1, 0.55, 0.75, 0.6][s & 3] });
    synth(pl, pn, { ...PLUCK, cut: (t) => 380 + 900 * ramp(t, 0, g.at(S.verse + 8)) - 500 * ramp(t, g.at(S.outro), g.at(S.outro + 6)) }, 12);
    filter(pl, 'hp', 240);

    const pad = new Bus(g.sec);
    for (const bar of [...span(0, S.drop), ...span(S.brk2, S.drop2), ...span(S.outro, g.bars)]) synth(pad, chord(bar, [[0, 16]], 0.8), { ...PAD, cut: (t) => 700 + 900 * ramp(t, g.at(S.brk2), g.at(S.build2)) }, bar + 200);
    const padW = chorus(pad);
    filter(padW, 'hp', 130);
    const pi = new Bus(g.sec);
    const P = new Piano();
    for (const [a, n] of [[S.brk, 8], [S.brk2, 16]]) {
      for (const i of span(0, n)) {
        const c = prog[i & 7];
        P.play(pi, [{ t: g.at(a + i), len: g.bar, m: roots[i & 7], v: 0.7 }, ...c.slice(1).map((m, q) => ({ t: g.at(a + i) + q * 0.008, len: g.bar * 0.9, m, v: 0.55 })), ...[6, 10, 14].map((s, q) => ({ t: g.at(a + i, s), len: g.step * 3, m: c[3 + (q % 3)] + 12, v: 0.42 }))]);
      }
    }

    const bass = new Bus(g.sec);
    const bn: Note[] = [];
    for (const bar of [...span(S.verse, S.brk), ...span(S.post, S.brk2), ...span(S.outro, S.outro + 6)]) for (const s of [2, 6, 10, 14]) bn.push({ t: g.at(bar, s), len: g.step * 1.7, m: roots[bar & 7], v: 0.52 });
    for (const bar of [...span(S.drop, S.post), ...span(S.drop2, S.outro)]) for (const [s, l] of [[2, 1.8], [4.8, 3], [10, 1.8], [12.8, 3]]) bn.push({ t: g.at(bar, s), len: l * g.step, m: roots[bar & 7], v: 1 });
    synth(bass, bn, { wave: 'saw', voices: 3, detune: 8, width: 0.25, sub: 1.1, a: 0.004, d: 0.25, s: 0.8, r: 0.05, cut: 420, q: 0.9, envOct: 1.6, envD: 0.09 }, 21);
    bass.drive(1.4);

    const dk = duck(k.n, kicks, 0.85, 0.05, 0.2);
    const soft = duck(k.n, kicks, 0.5, 0.03, 0.16);
    return mixdown(g, [
      { bus: k, db: -13 }, { bus: dr, db: -18, rev: 0.14 }, { bus: tops, db: -26.5, rev: 0.05 }, { bus: fx, db: -21, rev: 0.25 },
      { bus: saws, db: -14.5, rev: 0.16, duck: dk }, { bus: sus, db: -18.5, rev: 0.2, duck: dk }, { bus: lead, db: -15, rev: 0.2, dly: 0.16, duck: soft },
      { bus: vox, db: -18, rev: 0.42, dly: 0.2, duck: soft }, { bus: gang, db: -23.5, rev: 0.5, duck: soft }, { bus: pl, db: -23.5, rev: 0.25, dly: 0.3, duck: dk },
      { bus: padW, db: -24.5, rev: 0.3, duck: dk }, { bus: pi, db: -20.5, rev: 0.25, duck: soft }, { bus: bass, db: -15.5, duck: dk },
    ], room(2.6, { bright: 8500, dark: 1600 }), g.step * 3, { lufs: -9.5, duckRev: duck(k.n, kicks, 0.55, 0.05, 0.22), fade: 2.5, gaps: [[g.at(S.drop - 1, 12) + 0.02, g.at(S.drop) - 0.004], [g.at(S.drop2 - 1, 12) + 0.02, g.at(S.drop2) - 0.004]] });
  },
};

// ---------------------------------------------------------------- 2. Neon Avenue
/** Synthwave: running bass, gated snare, a lead that takes its time. */
const avenue: Song = {
  file: 'neon-avenue', title: 'Neon Avenue', bpm: 104, key: 'A minor',
  render() {
    const g = new Grid(104, 80);
    const S = { intro: 0, v1: 8, p1: 16, c1: 20, v2: 28, p2: 36, c2: 40, br: 48, c3: 56, out: 72 };
    const dr = new Bus(g.sec);
    const sn = new Bus(g.sec);
    const tops = new Bus(g.sec);
    const fx = new Bus(g.sec);
    const kicks: number[] = [];
    const K = (bar: number, s: number, v = 1) => {
      kicks.push(g.at(bar, s));
      kick(dr, g.at(bar, s), { f0: 50, punch: 130, decay: 0.2, drive: 1.6, click: 0.5, gain: v });
    };
    const drums = (a: number, b: number, o: { full?: boolean; last?: boolean } = {}) => {
      for (const bar of span(a, b)) {
        const end = bar === b - 1;
        for (const s of o.full ? [0, 6, 8, 14] : [0, 8]) K(bar, s, s === 6 || s === 14 ? 0.8 : 1);
        for (const s of [4, 12]) if (!(end && s === 12 && o.last)) snare(sn, g.at(bar, s), { g: 1, f: 178, dec: 0.16, bright: 900, tone: 0.9 });
        for (const s of span(0, 16, o.full ? 1 : 2)) hat(tops, g.at(bar, s), { g: [0.8, 0.35, 0.6, 0.4][s & 3], dec: s % 8 === 6 ? 0.11 : 0.026, f: 7800, pan: 0.15 });
        if (end) {
          const f = [210, 210, 165, 165, 130, 130, 98, 98];
          for (let i = 0; i < 8; i++) tom(sn, g.at(bar, 8 + i), f[i], 0.75, (i - 3.5) / 6, 0.2);
        }
      }
    };
    for (const bar of span(4, 8)) for (const s of [0, 8]) K(bar, s, 0.8);
    for (let i = 0; i < 8; i++) tom(sn, g.at(7, 8 + i), [220, 220, 170, 170, 130, 130, 100, 100][i], 0.7, (i - 3.5) / 6);
    drums(S.v1, S.p1);
    drums(S.p1, S.c1, { last: true });
    drums(S.c1, S.v2, { full: true });
    drums(S.v2, S.p2);
    drums(S.p2, S.c2, { last: true });
    drums(S.c2, S.br, { full: true });
    for (const bar of span(S.br + 4, S.c3)) {
      if (bar < S.c3 - 1) for (const s of [0, 8]) K(bar, s, 0.5);
      if (bar >= S.br + 6) for (const s of span(0, bar === S.c3 - 1 ? 14 : 16, bar === S.c3 - 1 ? 1 : 2)) snare(sn, g.at(bar, s), { g: 0.25 + (0.55 * ((bar - S.br - 6) * 16 + s)) / 32, f: 178, dec: 0.1, bright: 1000 });
    }
    drums(S.c3, S.c3 + 8, { full: true });
    drums(S.c3 + 8, S.out, { full: true });
    drums(S.out, S.out + 4);
    for (const b of [S.v1, S.c1, S.v2, S.c2, S.br, S.c3, S.c3 + 8, S.out]) crash(tops, g.at(b), 1.3, 1.9);
    for (const b of [S.c1, S.c2, S.c3]) {
      sweep(fx, g.at(b - 2), g.bar * 2, 400, 8000, 0.8, 2);
      impact(fx, g.at(b), 0.8, 1);
    }
    impact(fx, g.at(S.br), 0.7, 1.8);

    // Gated room: huge for a moment, then slammed shut.
    const gate = convolve(sn, room(1.6, { bright: 7000, dark: 2600, pre: 0.004, seed: 31 }));
    const gc = new Float32Array(gate.n);
    for (const bar of span(0, g.bars)) for (const s of span(0, 16)) {
      const i0 = Math.round(g.at(bar, s) * SR);
      if (s % 8 !== 4) continue;
      for (let i = 0; i < 0.24 * SR && i0 + i < gate.n; i++) gc[i0 + i] = i < 0.2 * SR ? 1 : 1 - (i - 0.2 * SR) / (0.04 * SR);
    }
    gate.mulCurve(gc);

    const Am = [57, 60, 64, 69], F = [53, 57, 60, 65], C = [55, 60, 64, 67], G = [55, 59, 62, 67], Dm = [53, 57, 62, 65], Em = [55, 59, 64, 67], CE = [52, 60, 64, 67];
    const plan: [number, number[][], number[]][] = [
      [0, [Am, Am, F, F, C, C, G, G], [33, 33, 29, 29, 36, 36, 31, 31]],
      [S.v1, [Am, Am, F, F, C, C, G, G], [33, 33, 29, 29, 36, 36, 31, 31]],
      [S.p1, [Dm, Em, F, G], [38, 40, 41, 43]],
      [S.c1, [F, G, Am, CE, F, G, Am, Am], [29, 31, 33, 28, 29, 31, 33, 33]],
      [S.v2, [Am, Am, F, F, C, C, G, G], [33, 33, 29, 29, 36, 36, 31, 31]],
      [S.p2, [Dm, Em, F, G], [38, 40, 41, 43]],
      [S.c2, [F, G, Am, CE, F, G, Am, G], [29, 31, 33, 28, 29, 31, 33, 31]],
      [S.br, [F, F, Dm, Dm, Am, Am, G, G], [29, 29, 38, 38, 33, 33, 31, 31]],
      [S.c3, [F, G, Am, CE, F, G, Am, Am, F, G, Am, CE, F, G, Am, Am], [29, 31, 33, 28, 29, 31, 33, 33, 29, 31, 33, 28, 29, 31, 33, 33]],
      [S.out, [F, G, Am, Am, F, G, Am, Am], [29, 31, 33, 33, 29, 31, 33, 33]],
    ];
    const bass = new Bus(g.sec);
    const pad = new Bus(g.sec);
    const arp = new Bus(g.sec);
    const bn: Note[] = [];
    const an: Note[] = [];
    for (const [at, ch, root] of plan) {
      ch.forEach((c, i) => {
        const bar = at + i;
        const big = (at === S.c1 || at === S.c2 || at === S.c3) as boolean;
        synth(pad, c.map((m) => ({ t: g.at(bar), len: g.bar * 0.99, m, v: 0.8 })).concat(big ? c.map((m) => ({ t: g.at(bar), len: g.bar * 0.99, m: m + 12, v: 0.4 })) : []), { ...PAD, a: 0.09, r: 0.5, cut: big ? 3200 : at === S.br ? 1500 : 1100 }, bar);
        const quiet = at === S.br || (at === S.out && i > 5);
        if (!quiet) for (const s of span(0, 16)) bn.push({ t: g.at(bar, s), len: g.step * 0.72, m: root[i] + (s % 4 === 2 || (big && s % 8 === 7) ? 12 : 0), v: [1, 0.7, 0.85, 0.72][s & 3] * (big ? 1 : 0.68) });
        const pat = [0, 1, 2, 3, 2, 1, 2, 3, 0, 2, 3, 2, 1, 2, 3, 1];
        if (big || at === S.br || at === S.v2 || at === 0) for (const s of span(0, 16)) an.push({ t: g.at(bar, s), len: g.step * 0.7, m: c[pat[s]] + 12, v: s % 4 === 0 ? 0.9 : 0.6 });
      });
    }
    synth(bass, bn, { wave: 'saw', voices: 2, detune: 7, width: 0.15, sub: 0.7, a: 0.002, d: 0.1, s: 0.45, r: 0.03, cut: (t) => 330 + 420 * ramp(t, 0, g.at(S.v1)) + (t > g.at(S.c1) && t < g.at(S.v2) ? 260 : 0) + (t > g.at(S.c2) && t < g.at(S.br) ? 260 : 0) + (t > g.at(S.c3) ? 320 : 0), q: 1.5, envOct: 1.7, envD: 0.06, track: 0.2 }, 3);
    bass.drive(1.3);
    synth(arp, an, { ...PLUCK, wave: 'pulse', pw: 0.32, voices: 2, cut: (t) => 700 + 700 * ramp(t, g.at(S.br), g.at(S.c3)), d: 0.1 }, 5);
    filter(arp, 'hp', 300);
    const padW = chorus(pad, 0.004, 0.45, 0.7);
    filter(padW, 'hp', 160);

    const verse: Bar[] = [
      [[4, 2, 69], [6, 2, 71], [8, 6, 72]], [[0, 4, 71], [4, 8, 69]], [[4, 2, 69], [6, 2, 71], [8, 6, 72]], [[0, 4, 74], [4, 10, 72]],
      [[4, 2, 72], [6, 2, 74], [8, 6, 76]], [[0, 4, 74], [4, 8, 72]], [[4, 2, 71], [6, 2, 72], [8, 6, 74]], [[0, 12, 71]],
    ];
    const big: Bar[] = [
      [[0, 6, 72], [6, 2, 69], [8, 4, 72], [12, 4, 74]], [[0, 6, 74], [6, 2, 71], [8, 4, 74], [12, 4, 76]], [[0, 8, 76], [8, 4, 72], [12, 4, 69]], [[0, 4, 67], [4, 4, 72], [8, 8, 76]],
      [[0, 6, 77], [6, 2, 76], [8, 8, 72]], [[0, 6, 79], [6, 2, 77], [8, 8, 74]], [[0, 4, 76], [4, 8, 81], [12, 4, 79]], [[0, 15, 76]],
    ];
    const solo: Bar[] = [
      [[0, 4, 84], [4, 2, 81], [6, 2, 79], [8, 4, 77], [12, 4, 81]], [[0, 4, 83], [4, 2, 79], [6, 2, 77], [8, 8, 79]], [[0, 2, 81], [2, 2, 84], [4, 4, 88], [8, 4, 86], [12, 4, 84]], [[0, 6, 83], [6, 2, 84], [8, 8, 79]],
      [[0, 2, 77], [2, 2, 81], [4, 4, 84], [8, 2, 86], [10, 2, 84], [12, 4, 81]], [[0, 4, 86], [4, 4, 83], [8, 8, 79]], [[0, 4, 81], [4, 4, 84], [8, 8, 88]], [[0, 15, 93]],
    ];
    const lead = new Bus(g.sec);
    const ln = [...line(g, S.c1, big), ...line(g, S.c2, big), ...line(g, S.c3, big), ...line(g, S.c3 + 8, solo)];
    synth(lead, ln, { wave: 'saw', voices: 3, detune: 10, width: 0.5, a: 0.012, d: 0.4, s: 0.8, r: 0.22, cut: 3600, q: 0.9, envOct: 0.8, envD: 0.2, vib: 16, vibHz: 5.4, glide: 0.035 }, 7);
    synth(lead, ln.map((n) => ({ ...n, m: n.m - 12, v: 0.6 })), { wave: 'pulse', pw: 0.3, voices: 2, detune: 8, a: 0.01, d: 0.4, s: 0.8, r: 0.2, cut: 2600, vib: 14, glide: 0.03 }, 8);
    synth(lead, line(g, S.v2, verse, 0, 0.8), { wave: 'square', voices: 2, detune: 7, a: 0.02, d: 0.5, s: 0.7, r: 0.3, cut: 1900, vib: 12, glide: 0.03 }, 9);
    filter(lead, 'hp', 240);
    const vox = new Bus(g.sec);
    choir(vox, [...line(g, S.v1, verse, -12), ...line(g, S.br, [[[0, 16, 72]], [[0, 16, 72]], [[0, 16, 74]], [[0, 12, 77], [12, 4, 76]], [[0, 16, 76]], [[0, 16, 76]], [[0, 16, 74]], [[0, 14, 79]]])], { vowel: 'oo', to: 'ah', singers: 5, a: 0.1, r: 0.6, glide: 0.06, seed: 12 });
    choir(vox, line(g, S.c3, big, -12, 0.7), { vowel: 'ah', singers: 6, a: 0.05, r: 0.3, seed: 15, width: 1 });
    filter(vox, 'hp', 180);

    const dk = duck(dr.n, kicks, 0.45, 0.03, 0.12);
    return mixdown(g, [
      { bus: dr, db: -14.5 }, { bus: sn, db: -17.5, rev: 0.1 }, { bus: gate, db: -21 }, { bus: tops, db: -26, rev: 0.06 }, { bus: fx, db: -23, rev: 0.25 },
      { bus: bass, db: -15.5, duck: dk }, { bus: padW, db: -20, rev: 0.25, duck: dk }, { bus: arp, db: -24.5, rev: 0.22, dly: 0.35, duck: dk },
      { bus: lead, db: -17.5, rev: 0.28, dly: 0.24 }, { bus: vox, db: -20.5, rev: 0.45, dly: 0.12 },
    ], room(2.4, { bright: 6500, dark: 1500, seed: 77 }), g.step * 3, { lufs: -11, fade: 3 });
  },
};

// ---------------------------------------------------------------- 3. Hold the Light
/** The one everybody gets their phone out for. Last chorus goes up a tone. */
const light: Song = {
  file: 'hold-the-light', title: 'Hold the Light', bpm: 74, key: 'D major',
  render() {
    const g = new Grid(74, 56, 5);
    const S = { intro: 0, v1: 4, p1: 12, c1: 16, v2: 24, p2: 28, c2: 32, br: 40, c3: 44, out: 52 };
    const P = new Piano();
    const pi = new Bus(g.sec);
    const pad = new Bus(g.sec);
    const str = new Bus(g.sec);
    const bass = new Bus(g.sec);
    const vox = new Bus(g.sec);
    const gang = new Bus(g.sec);
    const dr = new Bus(g.sec);
    const sn = new Bus(g.sec);
    const tops = new Bus(g.sec);
    const fx = new Bus(g.sec);
    // Left hand, then the chord above it.
    const D = [38, 57, 62, 66], AC = [37, 57, 61, 64], Bm = [35, 59, 62, 66], G = [43, 59, 62, 67], Em = [40, 59, 64, 67], A = [45, 57, 61, 64], A4 = [45, 57, 62, 64], B = [47, 59, 63, 66];
    const up = (c: number[]) => c.map((m) => m + 2);
    const plan: [number, number[][], number][] = [
      [S.intro, [D, AC, Bm, G], 0], [S.v1, [D, AC, Bm, G, D, AC, Bm, G], 1], [S.p1, [Em, G, A4, A], 2], [S.c1, [G, D, A, Bm, G, D, A4, A], 3],
      [S.v2, [D, AC, Bm, G], 2], [S.p2, [Em, G, A4, A], 2], [S.c2, [G, D, A, Bm, G, D, A4, A], 4], [S.br, [Bm, G, Em, B], 1],
      [S.c3, [G, D, A, Bm, G, D, A4, A].map(up), 5], [S.out, [G, D, A4, D].map(up), 0],
    ];
    const bn: Note[] = [];
    for (const [at, ch, big] of plan) {
      ch.forEach((c, i) => {
        const bar = at + i;
        const v = 0.45 + big * 0.09;
        const n: Note[] = [{ t: g.at(bar), len: g.bar, m: c[0], v }, { t: g.at(bar), len: g.bar, m: c[0] + 12, v: v * 0.8 }];
        const pat = big >= 3 ? [[0, 1], [0, 2], [0, 3], [2, 2], [4, 1], [4, 2], [4, 3], [6, 2], [8, 1], [8, 2], [8, 3], [10, 2], [12, 1], [12, 2], [12, 3], [14, 3]] : [[0, 1], [2, 2], [4, 3], [6, 2], [8, 1], [10, 2], [12, 3], [14, 2]];
        for (const [s, k] of pat) n.push({ t: g.at(bar, s) + (k - 1) * 0.006, len: g.step * 6, m: c[k] + (big >= 4 && k === 3 ? 12 : 0), v: v * (s % 8 === 0 ? 1 : 0.76) });
        if (big === 0 || big === 1) n.push({ t: g.at(bar, 8), len: g.step * 8, m: c[2] + 12, v: 0.4 });
        P.play(pi, n, 1, 0.6);
        if (big >= 1) synth(pad, c.slice(1).map((m) => ({ t: g.at(bar), len: g.bar, m, v: 0.7 })), { ...PAD, a: 0.7, r: 1.4, cut: 800 + big * 170 }, bar);
        if (big >= 2) {
          const top = c.slice(1).map((m) => ({ t: g.at(bar), len: g.bar * 1.01, m: m + (big >= 3 ? 12 : 0), v: 0.8 }));
          synth(str, [...top, { t: g.at(bar), len: g.bar, m: c[1], v: 0.7 }], { wave: 'saw', voices: 5, detune: 13, width: 0.9, a: 0.28, d: 1, s: 0.9, r: 0.7, cut: 1500 + big * 420, q: 0.5, vib: 9, vibHz: 5.1, drift: 2 }, bar + 60);
        }
        if (big >= 2) bn.push({ t: g.at(bar), len: g.step * 7.5, m: c[0], v: 0.9 }, { t: g.at(bar, 8), len: g.step * 7.5, m: c[0], v: 0.8 });
      });
    }
    synth(bass, bn, { wave: 'saw', voices: 2, detune: 5, width: 0.1, sub: 1, a: 0.02, d: 0.6, s: 0.8, r: 0.15, cut: 330, q: 0.7, envOct: 0.8, envD: 0.2 }, 4);
    P.play(pi, [38, 50, 57, 62, 66, 69].map((m, i) => ({ t: g.at(S.out + 3) + i * 0.045, len: 6, m: m + 2, v: 0.5 })), 1, 1.4);

    const verse: Bar[] = [
      [[4, 2, 66], [6, 2, 66], [8, 4, 69], [12, 4, 66]], [[0, 7, 64], [8, 2, 64], [10, 2, 66], [12, 4, 64]], [[0, 4, 62], [4, 4, 66], [8, 6, 71], [14, 2, 69]], [[0, 6, 69], [6, 2, 67], [8, 7, 62]],
      [[4, 2, 66], [6, 2, 66], [8, 4, 69], [12, 4, 71]], [[0, 7, 69], [8, 2, 64], [10, 2, 66], [12, 4, 64]], [[0, 4, 62], [4, 4, 66], [8, 6, 74], [14, 2, 73]], [[0, 6, 71], [6, 2, 69], [8, 8, 67]],
    ];
    const pre: Bar[] = [[[0, 4, 67], [4, 4, 71], [8, 8, 71]], [[0, 4, 71], [4, 4, 74], [8, 8, 74]], [[0, 6, 73], [6, 2, 74], [8, 8, 76]], [[0, 4, 76], [4, 4, 74], [8, 4, 73], [12, 4, 71]]];
    const chor: Bar[] = [
      [[0, 6, 71], [6, 2, 71], [8, 4, 74], [12, 4, 71]], [[0, 8, 69], [8, 4, 66], [12, 4, 69]], [[0, 6, 73], [6, 2, 73], [8, 4, 76], [12, 4, 73]], [[0, 10, 74], [12, 4, 71]],
      [[0, 6, 71], [6, 2, 74], [8, 4, 79], [12, 4, 78]], [[0, 8, 78], [8, 4, 76], [12, 4, 74]], [[0, 8, 76], [8, 4, 74], [12, 4, 73]], [[0, 10, 73], [10, 2, 74], [12, 4, 76]],
    ];
    const bridge: Bar[] = [[[0, 8, 66], [8, 8, 71]], [[0, 8, 74], [8, 8, 71]], [[0, 6, 76], [6, 2, 74], [8, 8, 71]], [[0, 4, 75], [4, 4, 78], [8, 7, 83]]];
    const v: Parameters<typeof choir>[2] = { vowel: 'oh', to: 'ah', singers: 2, width: 0.25, a: 0.05, r: 0.3, glide: 0.055, vib: 26, breath: 0.14, seed: 21 };
    choir(vox, [...line(g, S.v1, verse, 0, 0.75), ...line(g, S.v2, verse.slice(4), 0, 0.8)], { ...v, vowel: 'oo', to: 'oh' });
    choir(vox, [...line(g, S.p1, pre, 0, 0.85), ...line(g, S.p2, pre, 0, 0.9), ...line(g, S.c1, chor), ...line(g, S.c2, chor), ...line(g, S.br, bridge, 0, 0.8), ...line(g, S.c3, chor, 2, 1.05)], v);
    choir(vox, [...line(g, S.c2, chor, -5, 0.35), ...line(g, S.c3, chor, -3, 0.4)], { ...v, singers: 3, width: 0.8, seed: 25 });
    filter(vox, 'hp', 200);
    choir(gang, [...line(g, S.c2, chor, -12, 0.8), ...line(g, S.c3, chor, -10), ...line(g, S.c3, chor, 2, 0.5)], { vowel: 'oh', to: 'ah', singers: 10, width: 1, breath: 0.3, vib: 12, a: 0.07, r: 0.3, seed: 31 });
    for (const [at, ch, big] of plan) if (big >= 3) ch.forEach((c, i) => choir(gang, c.slice(1).map((m) => ({ t: g.at(at + i), len: g.bar, m, v: 0.4 })), { vowel: 'ah', singers: 3, width: 1, a: 0.3, r: 0.6, seed: 40 + i }));
    filter(gang, 'hp', 230);

    const kicks: number[] = [];
    const K = (bar: number, s: number, gain = 1) => {
      kicks.push(g.at(bar, s));
      kick(dr, g.at(bar, s), { f0: 46, punch: 110, decay: 0.34, drive: 1.5, click: 0.25, gain });
    };
    for (const [a, b, big] of [[S.c1, S.v2, 1], [S.v2, S.c2, 0], [S.c2, S.br, 1], [S.c3, S.out, 2]]) {
      for (const bar of span(a, b)) {
        K(bar, 0);
        K(bar, big ? 10 : 8, 0.85);
        if (big === 2) K(bar, 6, 0.7);
        for (const s of [4, 12]) snare(sn, g.at(bar, s), { g: big ? 1 : 0.55, f: 172, dec: 0.17, bright: 800, tone: 0.95 });
        for (const s of span(0, 16, big ? 2 : 4)) hat(tops, g.at(bar, s), { g: s % 4 ? 0.5 : 0.8, dec: big === 2 ? 0.12 : 0.04, f: 7000, pan: 0.2 });
        if (big && (bar - a) % 4 === 3) [12, 13, 14, 15].forEach((s, i) => tom(sn, g.at(bar, s), [180, 150, 120, 92][i], 0.8, (i - 1.5) / 3, 0.3));
      }
    }
    for (const b of [S.c1, S.c1 + 4, S.c2, S.c2 + 4, S.c3, S.c3 + 4, S.out]) crash(tops, g.at(b), 1.5, 2.4);
    for (const b of [S.c1, S.c2, S.c3]) {
      sweep(fx, g.at(b - 1), g.bar, 500, 7000, 0.6, 2.4);
      impact(fx, g.at(b), 0.9, 1.6);
    }
    // Timpani into the last chorus.
    for (const s of span(0, 14)) tom(sn, g.at(S.c3 - 1, s), 82, 0.15 + 0.05 * s, 0, 0.35);

    return mixdown(g, [
      { bus: pi, db: -19, rev: 0.28 }, { bus: pad, db: -25, rev: 0.3 }, { bus: str, db: -20.5, rev: 0.38 }, { bus: bass, db: -17.5 },
      { bus: vox, db: -17, rev: 0.32, dly: 0.12 }, { bus: gang, db: -21.5, rev: 0.55 }, { bus: dr, db: -17 }, { bus: sn, db: -19, rev: 0.4 }, { bus: tops, db: -28, rev: 0.12 }, { bus: fx, db: -25, rev: 0.4 },
    ], room(3.6, { bright: 7000, dark: 1300, pre: 0.035, seed: 5 }), g.step * 4, { lufs: -12.5, fade: 3.5 });
  },
};

// ---------------------------------------------------------------- 4. Breaker
/** Drum and bass with a bassline that talks back. */
const breaker: Song = {
  file: 'breaker', title: 'Breaker', bpm: 174, key: 'E minor',
  render() {
    const g = new Grid(174, 124);
    const S = { intro: 0, b1: 16, d1: 24, brk: 56, b2: 72, d2: 80, out: 112 };
    const rnd = seeded(174);
    const kicks: number[] = [];
    const k = new Bus(g.sec);
    const sn = new Bus(g.sec);
    const tops = new Bus(g.sec);
    const fx = new Bus(g.sec);
    const two = (a: number, b: number, o: { light?: boolean; ride?: boolean } = {}) => {
      for (const bar of span(a, b)) {
        const i = bar - a;
        const last = i % 8 === 7;
        for (const s of i % 2 ? [0, 10] : [0, 10, ...(i % 4 === 2 ? [7] : [])]) {
          kicks.push(g.at(bar, s));
          kick(k, g.at(bar, s), { f0: 52, punch: 190, decay: 0.16, drive: 2.2, click: 0.7, gain: s === 7 ? 0.7 : 1 });
        }
        if (!o.light) for (const s of [4, 12]) {
          snare(sn, g.at(bar, s), { g: 1, f: 205, dec: 0.12, bright: 1500, tone: 0.95 });
          clap(sn, g.at(bar, s), 0.35);
        }
        for (const s of [7, 9, 15]) if (!o.light && rnd() < 0.7) snare(sn, g.at(bar, s), { g: 0.14 + 0.1 * rnd(), f: 220, dec: 0.05, bright: 2200 });
        for (const s of span(0, 16)) hat(tops, g.at(bar, s) + (s & 1 ? 0.004 : 0), { g: [0.75, 0.3, 0.55, 0.34][s & 3] * (o.light ? 0.6 : 1), dec: s % 4 === 2 ? 0.05 : 0.016, f: 8200, pan: s & 1 ? 0.4 : -0.2 });
        if (o.ride) for (const s of span(0, 16, 2)) hat(tops, g.at(bar, s), { g: 0.5, dec: 0.16, f: 5200, pan: -0.3 });
        if (last && !o.light) for (const s of [10, 11, 13, 14, 15]) snare(sn, g.at(bar, s), { g: 0.4 + 0.08 * (s - 10), f: 205, dec: 0.07, bright: 1700 });
      }
    };
    two(8, 16, { light: true });
    two(S.d1, S.brk);
    two(S.d2, S.out, { ride: true });
    two(S.out, S.out + 8, { light: true });
    for (const b of [S.b1, S.b2]) {
      for (const bar of span(0, 8)) for (const s of span(0, bar === 7 ? 8 : 16, bar < 4 ? 4 : bar < 6 ? 2 : 1)) snare(sn, g.at(b + bar, s), { g: 0.2 + 0.07 * bar, f: 190 + bar * 14, dec: 0.07, bright: 1200 + bar * 200 });
      sweep(fx, g.at(b), g.bar * 7.5, 300, 10000, 0.9, 2);
      synth(fx, [{ t: g.at(b), len: g.bar * 7.5, m: 88, v: 0.5 }], { wave: 'saw', voices: 5, detune: 30, a: g.bar * 6, s: 1, r: 0.02, cut: (t) => 600 + 7000 * ramp(t, g.at(b), g.at(b + 8)) ** 2, glide: g.bar * 3 }, 3);
    }
    for (const b of [S.d1, S.d1 + 16, S.d2, S.d2 + 16]) {
      crash(tops, g.at(b), 1.2, 1.5);
      impact(fx, g.at(b), b === S.d1 || b === S.d2 ? 1.2 : 0.6, 1.1);
    }
    for (const b of [0, S.brk, S.out]) impact(fx, g.at(b), 0.8, 2);

    // Bass: a wide growl whose vowel moves with every note, over a clean sub.
    const phrase: Bar[] = [
      [[0, 3, 40], [3, 3, 40], [6, 2, 43], [10, 4, 40], [14, 2, 38]], [[0, 2, 40], [2, 2, 40], [6, 4, 47], [10, 2, 45], [12, 4, 43]],
      [[0, 3, 40], [3, 3, 40], [6, 2, 43], [10, 4, 40], [14, 2, 38]], [[0, 6, 36], [6, 2, 36], [8, 6, 38], [14, 2, 39]],
    ];
    const roll: Bar[] = [[[0, 6, 40], [6, 4, 40], [10, 6, 43]], [[0, 6, 36], [6, 4, 36], [10, 6, 38]], [[0, 6, 40], [6, 4, 47], [10, 6, 45]], [[0, 4, 43], [4, 4, 42], [8, 8, 38]]];
    const growl = new Bus(g.sec);
    const sub = new Bus(g.sec);
    const notes: Note[] = [];
    for (const [d, alt] of [[S.d1, 0], [S.d1 + 16, 1], [S.d2, 0], [S.d2 + 16, 1]]) for (const q of span(0, 16, 4)) notes.push(...line(g, d + q, alt && q % 8 === 0 ? roll : phrase));
    synth(growl, notes.map((n) => ({ ...n, m: n.m })), { wave: 'saw', voices: 5, detune: 32, width: 0.9, a: 0.002, d: 0.4, s: 0.9, r: 0.03, drift: 3 }, 13);
    synth(growl, notes.map((n) => ({ ...n, m: n.m - 12, v: 0.8 })), { wave: 'square', voices: 2, detune: 10, a: 0.002, d: 0.4, s: 0.9, r: 0.03 }, 14);
    {
      const lfo = (t: number) => {
        const x = (Math.max(0, t - 0.02) / g.step / 2) % 8;
        const speed = [1, 1, 2, 1, 3, 1, 2, 4][Math.floor(x)];
        return 0.5 - 0.5 * Math.cos(Math.PI * 2 * ((x % 1) * speed));
      };
      const a = growl.copy();
      const b = growl.copy();
      filter(a, 'bp', (t) => 260 + 900 * lfo(t), 2.4);
      filter(b, 'bp', (t) => 900 + 2300 * lfo(t) ** 1.4, 3);
      filter(growl, 'lp', (t) => 240 + 1500 * lfo(t), 1.1);
      growl.add(a, 1.3).add(b, 1.1);
      level(growl, -12);
      growl.drive(3.4);
      filter(growl, 'hp', 110);
      filter(growl, 'lp', 7800);
    }
    synth(sub, notes.map((n) => ({ ...n, m: n.m - 12 < 28 ? n.m : n.m - 12 })), { wave: 'sine', a: 0.004, d: 1, s: 1, r: 0.03 }, 15);
    sub.drive(1.5);

    const Em = [52, 59, 64, 67, 71, 74], C = [48, 55, 60, 64, 67, 71], G = [55, 59, 62, 67, 71, 74], D = [50, 57, 62, 66, 69, 74], Am = [45, 57, 60, 64, 67, 72], B = [47, 59, 63, 66, 69, 75];
    const prog = [Em, C, G, D, Em, C, Am, B];
    const at2 = (bar: number) => prog[Math.floor(bar / 2) & 7];
    const pad = new Bus(g.sec);
    for (const bar of [...span(0, S.d1, 2), ...span(S.brk, S.d2, 2), ...span(S.d2 + 16, S.out, 2), ...span(S.out, 124, 2)]) synth(pad, at2(bar).map((m) => ({ t: g.at(bar), len: g.bar * 2, m, v: 0.8 })), { ...PAD, cut: bar >= S.brk && bar < S.d2 ? 1700 : 900, a: 0.35 }, bar);
    const padW = chorus(pad);
    filter(padW, 'hp', 170);
    const mel: Bar[] = [
      [[0, 6, 79], [6, 4, 78], [10, 6, 74]], [[0, 12, 71], [12, 4, 74]], [[0, 6, 76], [6, 4, 74], [10, 6, 71]], [[0, 14, 67]],
      [[0, 6, 74], [6, 4, 76], [10, 6, 78]], [[0, 12, 79], [12, 4, 81]], [[0, 6, 78], [6, 4, 76], [10, 6, 74]], [[0, 14, 69]],
      [[0, 6, 79], [6, 4, 81], [10, 6, 83]], [[0, 12, 86], [12, 4, 83]], [[0, 6, 84], [6, 4, 83], [10, 6, 79]], [[0, 14, 76]],
      [[0, 6, 76], [6, 4, 79], [10, 6, 81]], [[0, 12, 84], [12, 4, 81]], [[0, 6, 83], [6, 4, 81], [10, 6, 78]], [[0, 14, 75]],
    ];
    const vox = new Bus(g.sec);
    choir(vox, line(g, S.brk, mel, -5 + 5), { vowel: 'ah', to: 'oh', singers: 3, a: 0.04, glide: 0.05, r: 0.4, seed: 51 });
    filter(vox, 'hp', 220);
    const lead = new Bus(g.sec);
    synth(lead, [...line(g, S.d2 + 16, mel), ...line(g, S.d2 + 16, mel, 12, 0.4)], { ...SUPER, voices: 7, detune: 17, cut: 7500, r: 0.2 }, 18);
    filter(lead, 'hp', 280);
    const chop = new Bus(g.sec);
    for (const d of [S.d1, S.d2]) for (const bar of span(d, d + 32, 4)) choir(chop, line(g, bar, [[], [], [], [[4, 1.5, 76], [6, 1.5, 76], [8, 1, 79], [10, 1.5, 74], [12, 3, 71]]]), { vowel: 'ee', to: 'ah', singers: 2, a: 0.004, r: 0.05, vib: 0, seed: 55 });
    const pl = new Bus(g.sec);
    const pn: Note[] = [];
    for (const bar of [...span(0, S.d1), ...span(S.brk, S.d2), ...span(S.out, 122)]) for (const s of [0, 3, 6, 8, 11, 14]) pn.push({ t: g.at(bar, s), len: g.step * 1.2, m: at2(bar)[[1, 3, 4, 2, 5, 3][[0, 3, 6, 8, 11, 14].indexOf(s)]] + 12, v: s % 8 === 0 ? 1 : 0.7 });
    synth(pl, pn, { ...PLUCK, cut: (t) => 420 + 1100 * ramp(t, 0, g.at(S.d1)) }, 19);
    filter(pl, 'hp', 260);

    const dk = duck(k.n, kicks, 0.75, 0.03, 0.09);
    const intro = (t: number) => 250 + 9000 * ramp(t, g.at(8), g.at(16)) ** 2.5;
    for (const b of [k, tops]) {
      // The first drums come in from behind a closed door.
      const a = new Bus({ n: b.n });
      const n = Math.round(g.at(16) * SR);
      a.L.set(b.L.subarray(0, n));
      a.R.set(b.R.subarray(0, n));
      filter(a, 'lp', intro);
      b.L.set(a.L.subarray(0, n));
      b.R.set(a.R.subarray(0, n));
    }
    return mixdown(g, [
      { bus: k, db: -12.5 }, { bus: sn, db: -14.5, rev: 0.12 }, { bus: tops, db: -23.5, rev: 0.04 }, { bus: fx, db: -20.5, rev: 0.2 },
      { bus: growl, db: -15.5, rev: 0.03, duck: dk }, { bus: sub, db: -14, duck: dk }, { bus: padW, db: -22.5, rev: 0.3, duck: duck(k.n, kicks, 0.35, 0.02, 0.1) },
      { bus: vox, db: -18, rev: 0.45, dly: 0.25 }, { bus: lead, db: -18, rev: 0.25, dly: 0.15 }, { bus: chop, db: -21, rev: 0.2, dly: 0.4 }, { bus: pl, db: -21.5, rev: 0.25, dly: 0.35 },
    ], room(2.1, { bright: 8000, dark: 1700, seed: 8 }), g.step * 6, { lufs: -9, fade: 2.5, gaps: [[g.at(S.d1 - 1, 8) + 0.02, g.at(S.d1) - 0.004], [g.at(S.d2 - 1, 8) + 0.02, g.at(S.d2) - 0.004]] });
  },
};

export const SONGS: Song[] = [afterglow, avenue, light, breaker];
