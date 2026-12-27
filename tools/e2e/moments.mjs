// The ready-made moments: they fit into a part of any length, at any speed, and one can be tried after the other.
// Reads the source of the page, so it needs the address of the development server.
import { ok, open, same } from './harness.mjs';

const { app, finish } = await open();
const r = await app(async () => {
  const load = (f) => import(`/src/show/${f}.ts`);
  const [{ MOMENTS, lay, momentsFor, room }, { Grid }, { itemOf }] = [await load('moments'), await load('own'), await load('catalogue')];
  /** A song with one part of so many bars, and something before and after it. */
  const song = (bpm, meter, bars) => {
    const beat = 60 / bpm;
    const total = bars + 5;
    const at = Float32Array.from({ length: total + 1 }, (_, i) => 0.31 + i * meter * beat);
    const part = (kind, a, z) => ({ kind, start: a ? at[a] : 0, end: at[z], bar: a, bars: z - a, energy: 0.9 });
    return { duration: at[total], bpm, meter, downbeat: 0, bars: at, beats: Float32Array.from({ length: total * meter + 1 }, (_, i) => 0.31 + i * beat), sections: [part('build', 0, 2), part('drop', 2, 2 + bars), part('outro', 2 + bars, total)], from: at[2] };
  };
  const plain = (clips) => JSON.stringify(clips.map((c) => [c.row, c.what, c.t.toFixed(3), c.end.toFixed(3), c.pat ?? '', c.power ?? 1]).sort());
  const wrong = { unknown: [], outside: [], holes: [], double: [], twice: [], traces: [], words: [] };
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
      if (plain(lay(grid, clips, next, t).filter((c) => c.t < over - 0.01)) !== plain(lay(grid, [], next, t))) wrong.traces.push(id);
      const said = { id: 900, row: 'wall', what: 'words', text: 'Hello', t: t + 0.2, end: t + 0.9 };
      if (!lay(grid, [said], m, t).some((c) => c.what === 'words' && c.t === said.t && c.end === said.end)) wrong.words.push(id);
    });
  }
  return { n, wrong, few: ['intro', 'verse', 'build', 'drop', 'chorus', 'break', 'bridge', 'outro'].filter((k) => momentsFor(k).length < 2), ids: MOMENTS.length - new Set(MOMENTS.map((m) => m.id)).size };
});
const none = (what, list) => ok(what, list.length === 0, list.length ? list.slice(0, 4) : '');
ok('moments were put into parts of 1 to 33 bars', r.n > 2000, r.n);
none('everything in them is in the catalogue', r.wrong.unknown);
none('nothing sticks out of its place', r.wrong.outside);
none('lights, colours and screens have no holes', r.wrong.holes);
none('no two rows of flames at once', r.wrong.double);
none('twice is the same as once', r.wrong.twice);
none('the next one leaves no traces of the last', r.wrong.traces);
none('words on the screens stay', r.wrong.words);
same('there are at least two for every kind of part', r.few, []);
same('every one has a name of its own', r.ids, 0);
await finish();
