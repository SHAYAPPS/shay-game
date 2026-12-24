/**
 * Learns songs beforehand and writes what was learned beside the recordings, so the show can start at once.
 *   node tools/pack.ts                  the songs that come with the page: public/music/*.json
 *   node tools/pack.ts private FOLDER   the songs of a private copy: their notes are in private/songs.ts, the
 *                                       recordings in FOLDER, and everything the page needs goes to private/out
 * Needs ffmpeg.
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { analyzeSong } from '../src/audio/analysis/analyze.ts';
import type { SongMap, SongNotes } from '../src/audio/analysis/types.ts';
import { inShort, pack, probe, type Sheet, type Sound } from '../src/audio/sheet.ts';
import type { ShowNotes } from '../src/show/types.ts';

const HERE = fileURLToPath(new URL('..', import.meta.url));
const OWN = ['afterglow', 'neon-avenue', 'hold-the-light', 'breaker'];

function decode(file: string): Sound {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-f', 'f32le', '-ac', '2', '-ar', '44100', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`${file}: ${r.stderr}`);
  const x = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length >> 2);
  const n = x.length >> 1;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    left[i] = x[2 * i];
    right[i] = x[2 * i + 1];
  }
  return { left, right, sampleRate: 44100 };
}

/** The stretch with the most going on is the easiest to recognise. */
function lively(m: SongMap): number {
  let best = 0;
  let at = 5;
  for (let t = 5; t < Math.min(m.duration - 12, 90); t += 1) {
    let v = 0;
    for (const [list, w] of [[m.kicks, 1], [m.snares, 1], [m.hats, 0.3]] as const) for (const k of list) if (k > t && k < t + 8) v += w;
    if (v > best) [best, at] = [v, t];
  }
  return at;
}

async function learn(file: string, out: string, notes: SongNotes, show?: ShowNotes) {
  const s = decode(file);
  const map = await analyzeSong({ left: s.left, right: s.right!, sampleRate: s.sampleRate }, undefined, notes);
  const sheet: Sheet = { version: map.version, map: pack(map), probe: probe(s, lively(map)), ...(show && { show }) };
  writeFileSync(out, JSON.stringify(sheet));
  return map;
}

const [mode, folder, only] = process.argv.slice(2);
if (only) {
  // One song, in a process of its own.
  const own = mode === 'own';
  const song = own ? null : (await import('../private/songs.ts')).SONGS.find((q) => q.id === only)!;
  const from = `${folder}/${only}.mp3`;
  const to = own ? folder : `${HERE}private/out/music`;
  const m = await learn(from, `${to}/${only}.json`, song?.notes ?? {}, song?.show);
  if (song) {
    copyFileSync(from, `${to}/${only}.mp3`);
    const jpg = `${to}/${only}.jpg`;
    if (song.cover) {
      const [x, y, s] = song.cover === true ? [0, 0, 1] : song.cover;
      spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', from, '-an', '-frames:v', '1', '-vf', `crop=iw*${s}:ih*${s}:iw*${x}:ih*${y},crop=min(iw\\,ih):min(iw\\,ih),scale=512:512:flags=lanczos`, '-q:v', '3', jpg]);
    }
    const fact = {
      id: `pack-${only}`, title: song.title, artist: song.artist, album: song.album ?? '', duration: m.duration, seed: song.seed, url: `music/${only}.mp3`, sheet: `music/${only}.json`,
      ...(song.cover && existsSync(jpg) && { cover: `music/${only}.jpg` }), ...(song.show.colours?.main && { tint: song.show.colours.main }), ...(song.sing && { sing: true }), ...(song.dates && { dates: song.dates }),
      learned: inShort(m),
    };
    writeFileSync(`${to}/../${only}.fact`, JSON.stringify(fact));
  }
  console.log(`${only}: ${m.bpm} BPM, ${m.style}, ${m.sections.map((q) => `${q.kind} ${q.start.toFixed(1)}`).join(', ')}; drops ${m.drops.map((d) => d.toFixed(2)).join(' ')}; marks ${JSON.stringify(m.marks ?? {})}`);
} else {
  const own = mode !== 'private';
  if (!own) mkdirSync(`${HERE}private/out/music`, { recursive: true });
  const ids = own ? OWN : (await import('../private/songs.ts')).SONGS.map((q) => q.id);
  const from = own ? `${HERE}public/music` : folder;
  const left = [...ids];
  let failed = 0;
  const worker = async () => {
    for (let id = left.shift(); id; id = left.shift())
      await new Promise<void>((done) => {
        spawn(process.execPath, ['--no-warnings', fileURLToPath(import.meta.url), own ? 'own' : 'private', from, id!], { stdio: 'inherit' }).on('exit', (c) => {
          if (c) failed++;
          done();
        });
      });
  };
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 1) }, worker));
  if (failed) process.exit(1);
  if (!own) writeFileSync(`${HERE}private/out/pack.json`, JSON.stringify(ids.map((id) => JSON.parse(readFileSync(`${HERE}private/out/${id}.fact`, 'utf8')))));
}
