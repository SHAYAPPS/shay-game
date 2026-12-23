/**
 * Checks the song analyser against music with a known answer.
 *   node tools/test-analysis.ts              synthetic ground truth
 *   node tools/test-analysis.ts a.mp3 b.ogg  print what it learns about real files (needs ffmpeg)
 */
import { spawn, spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeSong } from '../src/audio/analysis/analyze.ts';
import type { SongMap } from '../src/audio/analysis/types.ts';

const SR = 44100;
let seed = 7;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) * 2 - 1;

type Part = { bars: number; kick: number; snare: number; hat: number; bass: number; pad: number; rise?: number; roll?: number };

function synth(bpm: number, offset: number, parts: Part[], opt: { swing?: number; drift?: number; meter?: number; four?: boolean } = {}) {
  const meter = opt.meter ?? 4;
  const four = opt.four ?? true;
  const bars = parts.reduce((s, p) => s + p.bars, 0);
  const T = 60 / bpm;
  const len = Math.ceil((offset + bars * meter * T + 2) * SR);
  const x = new Float32Array(len);
  const beats: number[] = [];
  let t = offset;
  for (let b = 0; b < bars * meter + 1; b++) {
    beats.push(t);
    t += T * (1 + (opt.drift ?? 0) * Math.sin(b * 0.21) + (opt.swing ?? 0) * rnd());
  }
  const add = (time: number, dur: number, f: (s: number, n: number) => number) => {
    const a = Math.round(time * SR);
    const n = Math.round(dur * SR);
    for (let i = 0; i < n && a + i < len; i++) x[a + i] += f(i / SR, i);
  };
  const roots = [57, 53, 60, 55];
  let bar = 0;
  const starts: number[] = [];
  for (const p of parts) {
    starts.push(beats[bar * meter]);
    for (let b = 0; b < p.bars; b++, bar++) {
      const root = roots[bar % 4];
      const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
      const t0 = beats[bar * meter];
      const barLen = beats[(bar + 1) * meter] - t0;
      if (p.pad) add(t0, barLen, (s) => [0, 3, 7].reduce((v, k) => v + Math.sin(2 * Math.PI * hz(root + k) * s) + 0.4 * Math.sin(4 * Math.PI * hz(root + k) * s), 0) * 0.05 * p.pad * Math.min(1, s * 20) * Math.min(1, (barLen - s) * 20));
      for (let k = 0; k < meter; k++) {
        const bt = beats[bar * meter + k];
        const half = (beats[bar * meter + k + 1] - bt) / 2;
        if (p.kick && (four || k % 2 === 0)) add(bt, 0.28, (s) => Math.sin(2 * Math.PI * (48 * s + 9 * (1 - Math.exp(-s * 32)))) * Math.exp(-s * 13) * 0.85 * p.kick);
        if (p.snare && (meter === 3 ? k > 0 : k % 2 === 1)) add(bt, 0.2, (s) => (rnd() * 0.5 + Math.sin(2 * Math.PI * 190 * s) * 0.4) * Math.exp(-s * 20) * 0.5 * p.snare);
        if (p.hat) for (const h of [0, half]) add(bt + h, 0.05, (s) => rnd() * Math.exp(-s * 80) * 0.16 * p.hat);
        if (p.bass) add(bt + half * 0.5, half * 1.4, (s) => Math.sin(2 * Math.PI * hz(root - 24) * s) * 0.42 * p.bass * Math.min(1, s * 80));
        if (p.roll) {
          const prog = (b + k / meter) / p.bars;
          const div = prog > 0.75 ? 8 : prog > 0.5 ? 4 : 2;
          for (let q = 0; q < div; q++) add(bt + (half * 2 * q) / div, 0.09, (s) => rnd() * Math.exp(-s * 45) * (0.12 + 0.3 * prog) * p.roll!);
        }
      }
      if (p.rise) add(t0, barLen, () => rnd() * 0.14 * p.rise! * ((b + 0.5) / p.bars) ** 1.5);
    }
  }
  return { x, beats, starts };
}

const beatErr = (m: SongMap, truth: number[]) => {
  const e = truth.slice(4, -4).map((t) => {
    let b = 1e9;
    for (const q of m.beats) b = Math.abs(q - t) < Math.abs(b) ? q - t : b;
    return b;
  });
  const mean = e.reduce((a, b) => a + b, 0) / e.length;
  const worst = Math.max(...e.map(Math.abs));
  return { mean, worst };
};

let bad = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) bad++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${msg}`);
};

const show = (m: SongMap) =>
  m.sections.map((s) => `${s.kind}${String.fromCharCode(65 + s.group)}@${s.start.toFixed(1)}(${s.bars}b e${s.energy.toFixed(2)})`).join(' ');

const full: Part = { bars: 16, kick: 1, snare: 1, hat: 1, bass: 1, pad: 1 };
const quiet: Part = { bars: 8, kick: 0, snare: 0, hat: 0, bass: 0, pad: 1 };
const build: Part = { bars: 8, kick: 0, snare: 0, hat: 0.4, bass: 0, pad: 0.8, rise: 1, roll: 1 };
const verse: Part = { bars: 16, kick: 1, snare: 0.4, hat: 0.5, bass: 0.35, pad: 0.4 };
const arrangement = [{ ...verse, bars: 8, bass: 0, pad: 0 }, verse, quiet, build, full, { ...quiet, bars: 16 }, build, full, { ...verse, bars: 8, bass: 0, pad: 0 }];

const club = (bpm: number, off: number) => async () => {
  const s = synth(bpm, off, arrangement);
  const t0 = performance.now();
  const m = await analyzeSong({ left: s.x, right: null, sampleRate: SR });
  const ms = performance.now() - t0;
  const e = beatErr(m, s.beats);
  check(Math.abs(m.bpm - bpm) < 0.05, `${bpm} BPM -> ${m.bpm} (conf ${m.beatConfidence.toFixed(2)}, steady ${m.steady}, ${m.style}) in ${ms.toFixed(0)} ms`);
  check(e.worst < 0.012, `   beat error mean ${(e.mean * 1000).toFixed(1)} ms, worst ${(e.worst * 1000).toFixed(1)} ms`);
  const near = (t: number) => Math.min(...Array.from(m.bars, (b) => Math.abs(b - t)));
  check(s.starts.every((t) => near(t) < 0.05), '   bar lines land on the real downbeats');
  const want = [s.starts[4], s.starts[7]];
  check(want.every((w) => m.drops.some((d) => Math.abs(d - w) < 0.03)) && m.drops.length <= 3, `   drops at ${m.drops.map((d) => d.toFixed(2)).join(', ')} (true ${want.map((d) => d.toFixed(2)).join(', ')})`);
  check(m.sections.filter((q) => q.kind === 'build').length === 2, `   ${show(m)}`);
};

const cases: (() => Promise<void>)[] = [
  club(87.5, 0.63),
  club(100, 0.4),
  club(128, 0.21),
  club(124, 0),
  club(140, 1.37),
  club(174, 0.1),
  club(126.4, 0.33),
  async () => {
    const s = synth(112, 0.5, [{ ...quiet, bars: 8 }, { ...full, bars: 16, pad: 0.6 }, { ...verse, bars: 8 }, { ...full, bars: 16 }], { drift: 0.018, swing: 0.012, four: false });
    const m = await analyzeSong({ left: s.x, right: null, sampleRate: SR });
    const e = beatErr(m, s.beats.slice(32));
    check(Math.abs(m.bpm - 112) < 2.5 && e.worst < 0.12, `human drummer 112 -> ${m.bpm}, steady ${m.steady}, mean ${(e.mean * 1000).toFixed(0)} ms worst ${(e.worst * 1000).toFixed(0)} ms, ${m.style}`);
  },
  async () => {
    const s = synth(96, 0.3, [{ ...full, bars: 16 }, { ...verse, bars: 16 }, { ...full, bars: 24 }], { meter: 3, four: false });
    const m = await analyzeSong({ left: s.x, right: null, sampleRate: SR });
    check(Math.abs(m.bpm - 96) < 0.1 && m.meter === 3, `waltz 96 -> ${m.bpm} BPM, ${m.meter} beats to the bar`);
  },
];

/** Run each job in its own process, a few at a time, printing results in order. */
async function parallel(jobs: string[][]) {
  const out: Promise<number>[] = [];
  const self = fileURLToPath(import.meta.url);
  const slots: Promise<unknown>[] = Array.from({ length: Math.min(jobs.length, availableParallelism()) }, () => Promise.resolve());
  let fails = 0;
  jobs.forEach((args, i) => {
    const k = i % slots.length;
    const p = slots[k].then(
      () =>
        new Promise<number>((done) => {
          let text = '';
          const c = spawn(process.execPath, ['--no-warnings', self, ...args]);
          c.stdout.on('data', (d) => (text += d));
          c.stderr.on('data', (d) => (text += d));
          c.on('close', (code) => {
            process.stdout.write(text);
            done(code ?? 1);
          });
        }),
    );
    slots[k] = p;
    out.push(p);
  });
  for (const r of await Promise.all(out)) if (r) fails++;
  return fails;
}

async function real(files: string[]) {
  for (const file of files) {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', String(SR), '-'], { maxBuffer: 1 << 30 });
    if (r.status !== 0) {
      console.log(basename(file), 'decode failed', r.stderr.toString().slice(0, 200));
      continue;
    }
    const x = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length >> 2);
    const t0 = performance.now();
    const m = await analyzeSong({ left: x, right: null, sampleRate: SR });
    console.log(`\n${basename(file)}  ${m.duration.toFixed(0)}s  ${m.bpm} BPM ${m.steady ? 'steady' : 'loose'} conf ${m.beatConfidence.toFixed(2)}  ${m.meter}/4  ${m.style}  drive ${m.drive.toFixed(2)} mood ${m.mood.toFixed(2)}  [${(performance.now() - t0).toFixed(0)} ms]`);
    console.log('  ' + show(m));
    console.log(`  drops ${m.drops.map((d) => d.toFixed(1)).join(', ') || '-'} | stops ${m.stops.map((s) => s[0].toFixed(1)).join(', ') || '-'} | kicks ${m.kicks.length} snares ${m.snares.length} hats ${m.hats.length} accents ${m.accents.length}`);
  }
}

const args = process.argv.slice(2);
if (args[0] === '--case') {
  await cases[+args[1]]();
  process.exitCode = bad ? 1 : 0;
} else if (args[0] === '--file') await real([args[1]]);
else if (args.length) await parallel(args.map((f) => ['--file', f]));
else {
  const fails = await parallel(cases.map((_, i) => ['--case', String(i)]));
  console.log(fails ? `\n${fails} case(s) failed` : '\nAll checks passed');
  process.exitCode = fails ? 1 : 0;
}
