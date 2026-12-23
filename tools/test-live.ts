/**
 * Plays songs into the live beat follower, frame by frame, and compares it with the full analysis.
 *   node --experimental-transform-types tools/test-live.ts song.mp3 ...   (needs ffmpeg)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { analyzeSong } from '../src/audio/analysis/analyze.ts';
import { hearTempo } from '../src/audio/analysis/tempo.ts';
import { MAP_VERSION, type SongMap } from '../src/audio/analysis/types.ts';
import { LiveEar } from '../src/audio/live.ts';

const SR = 48000;
for (const file of process.argv.slice(2)) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', String(SR), '-'], { maxBuffer: 1 << 30 });
  const pcm = new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + (r.stdout.byteLength & ~3)));
  const cache = join(tmpdir(), `headliner-map-${MAP_VERSION}-${statSync(file).size}.bin`);
  const map: SongMap = existsSync(cache) ? deserialize(readFileSync(cache)) : await analyzeSong({ left: pcm, right: null, sampleRate: SR });
  if (!existsSync(cache)) writeFileSync(cache, serialize(map));
  let head = 0;
  const tap = {
    fftSize: 16384,
    getFloatTimeDomainData(out: Float32Array) {
      const a = head - out.length;
      for (let i = 0; i < out.length; i++) out[i] = a + i >= 0 ? pcm[a + i] : 0;
    },
  };
  const ear = new LiveEar(tap, SR);
  let spent = 0;
  let asks = 0;
  ear.study = async (e) => {
    const t0 = performance.now();
    const v = hearTempo(e);
    spent += performance.now() - t0;
    asks++;
    return v;
  };
  const errs: number[] = [];
  let right = 0;
  let frames = 0;
  const ones: number[] = [];
  const moments: string[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let last = '';
  let t = 0;
  let cost = 0;
  while (t < map.duration - 1) {
    // Frames of uneven length, as a busy browser delivers them.
    const dt = rnd() < 0.05 ? 0.05 : 0.0167 * (0.8 + 0.4 * rnd());
    t += dt;
    head = Math.floor((t * SR) / 128) * 128;
    const t0 = performance.now();
    const s = ear.update(head / SR, dt);
    cost += performance.now() - t0;
    await null;
    if (ear.moment !== last || ear.drop) {
      moments.push(`${ear.moment}${ear.drop ? '!' : ''}@${t.toFixed(1)}`);
      last = ear.moment;
    }
    if (t > 10 && s.playing) {
      frames++;
      const q = ear.bpm / map.bpm;
      if ([0.5, 1, 2].some((k) => Math.abs(q / k - 1) < 0.02)) right++;
      // Distance to the nearest true beat, in milliseconds.
      let a = 0;
      let b = map.beats.length - 1;
      while (b - a > 1) {
        const m = (a + b) >> 1;
        if (map.beats[m] <= t) a = m;
        else b = m;
      }
      const T = map.beats[b] - map.beats[a];
      if (t >= map.beats[a] && t <= map.beats[b]) {
        const truth = (t - map.beats[a]) / T;
        let e = s.beat - Math.floor(s.beat) - truth;
        e -= Math.round(e);
        errs.push(e * T * 1000);
        ones.push((((Math.floor(s.beat + 0.5) - (a + Math.round(truth) - map.downbeat)) % 4) + 4) % 4);
      }
    }
  }
  const abs = errs.map(Math.abs).sort((x, y) => x - y);
  const mean = errs.reduce((x, y) => x + y, 0) / errs.length;
  const q = (p: number) => abs[Math.floor(abs.length * p)]?.toFixed(0);
  const one = [0, 1, 2, 3].map((k) => Math.round((100 * ones.filter((x) => x === k).length) / ones.length));
  console.log(`${basename(file)}: true ${map.bpm} BPM, live ${ear.bpm.toFixed(1)} (right ${((100 * right) / frames).toFixed(0)}% of the time) | off by ${mean.toFixed(0)} ms, median ${q(0.5)}, 90% ${q(0.9)} | bar offset 0/1/2/3: ${one.join('/')}% | ${((cost / (t * 60)) * 1).toFixed(2)} ms/frame, ${(spent / Math.max(1, asks)).toFixed(0)} ms/check`);
  console.log(`   heard:  ${moments.join(' ')}`);
  console.log(`   learned: ${map.sections.map((s) => `${s.kind}@${s.start.toFixed(1)}`).join(' ')} | level ${map.level.toFixed(1)}`);
}
