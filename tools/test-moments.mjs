// The ready-made moments: they fit into a part of any length, at any speed, and one can be tried after the other.
// Run with: node tools/test-moments.mjs
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const load = (f) => vite.ssrLoadModule(`/src/show/${f}.ts`);
const [{ MOMENTS, lay, momentsFor, room }, { Grid }, { itemOf }] = await Promise.all(['moments', 'own', 'catalogue'].map(load));
let bad = 0;
const ok = (what, pass, extra = '') => {
  console.log(`${pass ? '  ok ' : 'FAIL '} ${what}${extra === '' ? '' : ` (${typeof extra === 'string' ? extra : JSON.stringify(extra)})`}`);
  if (!pass) bad++;
};
const none = (what, list) => ok(what, list.length === 0, list.length ? list.slice(0, 4) : '');

/** A song with one part of so many bars, and something before and after it. */
const song = (bpm, meter, bars) => {
  const beat = 60 / bpm;
  const total = bars + 5;
  const at = Float32Array.from({ length: total + 1 }, (_, i) => 0.31 + i * meter * beat);
  const part = (kind, a, z) => ({ kind, start: a ? at[a] : 0, end: at[z], bar: a, bars: z - a, energy: 0.9 });
  return { duration: at[total], bpm, meter, downbeat: 0, bars: at, beats: Float32Array.from({ length: total * meter + 1 }, (_, i) => 0.31 + i * beat), sections: [part('build', 0, 2), part('drop', 2, 2 + bars), part('outro', 2 + bars, total)], from: at[2] };
};
const plain = (clips) => JSON.stringify(clips.map((c) => [c.row, c.what, c.t.toFixed(3), c.end.toFixed(3), c.pat ?? '', c.power ?? 1]).sort());
const wrong = { unknown: [], outside: [], holes: [], double: [], twice: [], traces: [], numbers: [], words: [] };
let n = 0;
for (const [bpm, meter] of [[128, 4], [74, 4], [174, 4], [92, 3]]) for (let bars = 1; bars <= 33; bars++) {
  const map = song(bpm, meter, bars);
  const grid = new Grid(map);
  const t = map.from;
  MOMENTS.forEach((m, i) => {
    n++;
    const id = `${m.id}, ${bars} bars at ${bpm}`;
    const end = room(grid, m, t);
    const clips = lay(grid, [], m, t);
    if (clips.some((c) => !itemOf(c.row, c.what))) wrong.unknown.push(id);
    if (!clips.length || clips.some((c) => c.t < t - 0.002 || c.end > end + 0.002 || c.end - c.t < 0.05)) wrong.outside.push(id);
    // Lights, colours and screens are there from the first moment to the last, one at a time.
    for (const row of ['look', 'tint', 'wall']) {
      let x = t;
      for (const c of clips.filter((q) => q.row === row).sort((a, b) => a.t - b.t)) x = Math.abs(c.t - x) < 0.003 ? c.end : NaN;
      if (!(Math.abs(x - end) < 0.003)) wrong.holes.push(`${id}: ${row}`);
    }
    const bangs = clips.filter((c) => c.row === 'fx' && c.what === 'flame').sort((a, b) => a.t - b.t);
    if (bangs.some((c, k) => k && c.t < bangs[k - 1].end - 0.01)) wrong.double.push(id);
    if (plain(lay(grid, clips, m, t)) !== plain(clips)) wrong.twice.push(id);
    const next = MOMENTS[(i + 5) % MOMENTS.length];
    const over = room(grid, next, t);
    const [had, now] = [new Map(clips.map((c) => [c.id, plain([c])])), lay(grid, clips, next, t)];
    if (new Set(now.map((c) => c.id)).size < now.length || now.some((c) => had.has(c.id) && had.get(c.id) !== plain([c]) && c.t < over - 0.01 && c.end <= over + 0.01)) wrong.numbers.push(id);
    if (plain(now.filter((c) => c.t < over - 0.01)) !== plain(lay(grid, [], next, t))) wrong.traces.push(id);
    const said = { id: 900, row: 'wall', what: 'words', text: 'Hello', t: t + 0.2, end: t + 0.9 };
    if (!lay(grid, [said], m, t).some((c) => c.what === 'words' && c.t === said.t && c.end === said.end)) wrong.words.push(id);
  });
}
// The very beginning of a song, before its first beat: everything waits for the beat, but the lights are there at once.
const early = { late: [], holes: [], long: [] };
for (const [bpm, meter] of [[128, 4], [92, 3]]) for (const bars of [4, 16, 20]) {
  const map = song(bpm, meter, bars + 2);
  const part = (kind, bar, z, start) => ({ kind, start, end: map.bars[z], bar, bars: z - bar, energy: 0.5 });
  map.sections = [part('intro', 0, bars, 0), part('drop', bars, bars + 7, map.bars[bars])];
  const grid = new Grid(map);
  for (const m of MOMENTS) {
    const id = `${m.id}, ${bars} bars at ${bpm}`;
    const end = room(grid, m, 0);
    const clips = lay(grid, [], m, 0);
    const off = (x) => Math.abs(grid.beat(x) * 4 - Math.round(grid.beat(x) * 4)) > 0.02;
    if (clips.some((c) => (c.t > 0 ? off(c.t) : !['look', 'tint', 'wall'].includes(c.row)))) early.late.push(id);
    if (['look', 'tint', 'wall'].some((row) => clips.some((c) => c.row === row) && !clips.some((c) => c.row === row && c.t === 0))) early.holes.push(id);
    if (Math.abs(end - map.bars[Math.min(bars, m.bars)]) > 0.002) early.long.push(`${id}: ${end}`);
  }
}
none('before the first beat of a song everything waits for it', early.late);
none('only lights, colours and screens are there at once', early.holes);
none('and it ends on a bar line', early.long);
ok('moments were put into parts of 1 to 33 bars', n > 2000, String(n));
none('everything in them is in the catalogue', wrong.unknown);
none('nothing sticks out of its place', wrong.outside);
none('lights, colours and screens have no holes', wrong.holes);
none('no two rows of flames at once', wrong.double);
none('twice is the same as once', wrong.twice);
none('the next one leaves no traces of the last', wrong.traces);
none('new clips have numbers of their own', wrong.numbers);
none('words on the screens stay', wrong.words);
none('there are at least two for every kind of part', ['intro', 'verse', 'build', 'drop', 'chorus', 'break', 'bridge', 'outro'].filter((k) => momentsFor(k).length < 2));
ok('every one has a name of its own', new Set(MOMENTS.map((m) => m.id)).size === MOMENTS.length && new Set(MOMENTS.map((m) => m.name)).size === MOMENTS.length);
await vite.close();
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
