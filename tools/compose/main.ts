/** Renders the demo songs to MP3. Usage: node tools/compose/main.ts [song ...] [--out DIR] (needs ffmpeg) */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loudness, wav } from './synth.ts';
import { SONGS } from './songs.ts';

const args = process.argv.slice(2);
const at = args.indexOf('--out');
const out = at >= 0 ? args.splice(at, 2)[1] : fileURLToPath(new URL('../../public/music', import.meta.url));
mkdirSync(out, { recursive: true });
if (args.length !== 1) {
  // One process per song.
  const names = args.length ? args : SONGS.map((s) => s.file);
  for (const n of names) spawn(process.execPath, [fileURLToPath(import.meta.url), n, '--out', out], { stdio: 'inherit' });
} else {
  const s = SONGS.find((x) => x.file === args[0]);
  if (!s) throw new Error(`No song called ${args[0]}. Songs: ${SONGS.map((x) => x.file).join(', ')}`);
  const t = Date.now();
  const b = s.render();
  const tmp = join(tmpdir(), `${s.file}-${process.pid}.wav`);
  writeFileSync(tmp, wav(b));
  const mp3 = join(out, `${s.file}.mp3`);
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-c:a', 'libmp3lame', '-b:a', '192k', '-id3v2_version', '3', '-metadata', `title=${s.title}`, '-metadata', 'artist=The House Band', '-metadata', 'album=Headliner', '-metadata', `TBPM=${s.bpm}`, mp3], { stdio: 'inherit' });
  rmSync(tmp);
  if (r.status) throw new Error('ffmpeg failed');
  console.log(`${s.title}: ${(b.n / 44100).toFixed(0)} s, ${loudness(b).toFixed(1)} LUFS, ${(statSync(mp3).size / 1e6).toFixed(1)} MB, rendered in ${((Date.now() - t) / 1000).toFixed(0)} s`);
}
