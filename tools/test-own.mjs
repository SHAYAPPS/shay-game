// The rules of plans: placing, moving, stretching, playing in by hand, and turning clips into a show.
// Run with: node tools/test-own.mjs
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const load = (f) => vite.ssrLoadModule(`/src/${f}.ts`);
const [O, D, C, M, S, G, H] = await Promise.all(['show/own', 'show/direct', 'show/catalogue', 'show/moments', 'audio/sheet', 'show/designer', 'show/hand'].map(load));
let bad = 0;
const ok = (what, pass, extra = '') => {
  console.log(`${pass ? '  ok ' : 'FAIL '} ${what}${extra === '' ? '' : ` (${typeof extra === 'string' ? extra : JSON.stringify(extra)})`}`);
  if (!pass) bad++;
};
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want) ? '' : { got, want });
const brief = (list) => list.map((c) => `${c.what} ${+c.t.toFixed(2)}-${+c.end.toFixed(2)}`);

const songs = ['afterglow', 'neon-avenue', 'hold-the-light', 'breaker'].map((id) => {
  const sheet = JSON.parse(readFileSync(new URL(`../public/music/${id}.json`, import.meta.url), 'utf8'));
  const map = S.unpack(sheet.map);
  const auto = G.designShow(map, { seed: 5 });
  return { id, map, auto, grid: new O.Grid(map), rec: D.recommend(map, auto) };
});
const { map, auto, grid, rec } = songs[0];
const item = (row, what) => C.itemOf(row, what);

// ---------------------------------------------------------------- places in a song
ok('bars and beats agree', Math.abs(grid.time(grid.beat(50)) - 50) < 1e-3 && Math.abs(grid.barTime(grid.bar(50) + 1) - grid.barTime(grid.bar(50)) - grid.barLen) < 0.02);
const on = map.bars[20];
same('a time near a bar goes onto it', [grid.snap(on + 0.3, 'bar'), grid.snap(on - 0.3, 'bar')], [on, on]);
ok('or onto a beat', Math.abs(grid.snap(on + grid.beatLen * 1.2, 'beat') - grid.time(grid.beat(on) + 1)) < 1e-6);
ok('and never out of the song', grid.snap(-3, 'bar') === 0 && grid.snap(1e5, 'beat') === map.duration);

// ---------------------------------------------------------------- one thing at a time
const L = (id, what, t, end, more) => ({ id, row: 'look', what, t, end, ...more });
let p = [L(1, 'Pulse', 10, 20), L(2, 'Anthem', 20, 40)];
same('a new clip in the middle splits what is there', brief(O.put(p, L(3, 'Vortex', 25, 30))), ['Pulse 10-20', 'Anthem 20-25', 'Vortex 25-30', 'Anthem 30-40']);
ok('and every piece has a name of its own', new Set(O.put(p, L(3, 'Vortex', 25, 30)).map((c) => c.id)).size === 4);
same('it covers what is shorter', brief(O.put(p, L(3, 'Vortex', 5, 25))), ['Vortex 5-25', 'Anthem 25-40']);
same('moving makes room as well', brief(O.move(p, 1, 28, 100)), ['Anthem 20-28', 'Pulse 28-38', 'Anthem 38-40']);
same('stretching pushes the neighbour back', brief(O.stretch(p, 1, 'end', 25, 100)), ['Pulse 10-25', 'Anthem 25-40']);
same('but not beyond the end of the song', brief(O.stretch(p, 2, 'end', 1e3, 90)), ['Pulse 10-20', 'Anthem 20-90']);
const F = (id, what, t, end, more) => ({ id, row: 'fx', what, t, end, ...more });
same('fire may overlap', O.put([F(1, 'flame', 5, 5.5)], F(2, 'co2', 5, 6)).length, 2);
same('two of the same sparks become one row', brief(O.put([F(1, 'spark', 5, 15)], F(2, 'spark', 10, 20))), ['spark 5-10', 'spark 10-20']);

// ---------------------------------------------------------------- how long things last
const drop = map.sections.find((s) => s.kind === 'drop');
const put = (row, what, t, clips = []) => { const c = O.make(grid, clips, item(row, what), t); return [c.t, c.end]; };
same('lights fill the part of the song they are dropped on', put('look', 'Supernova', drop.start), [drop.start, drop.end]);
const half = grid.snap((drop.start + drop.end) / 2, 'bar');
same('or the rest of it', put('look', 'Supernova', half), [half, drop.end]);
same('dropped on a clip they take the rest of that clip', put('look', 'Vortex', 25, p), [25, 40]);
same('they stop before the next one', put('look', 'Vortex', drop.start, [L(1, 'Pulse', drop.start + 8, drop.start + 30)]), [drop.start, drop.start + 8]);
for (const s of songs) {
  const over = [...s.map.bars].slice(2, -2).filter((x) => O.fit(s.grid, [L(1, 'Pulse', x, x + 8)], item('look', 'Vortex'), s.grid.time(s.grid.beat(x) - 1)) > x + 0.02);
  same(`${s.id}: one beat before the next one there is room for a beat, everywhere`, over.length, 0);
}
same('one bang is one bang', put('fx', 'flame', 30), [30, 30.55]);

// ---------------------------------------------------------------- shots
const n = (c) => D.shots(grid, c);
same('a flame goes off once', n(F(1, 'flame', on, on + 0.55)).length, 1);
const long = n(F(1, 'flame', on, on + grid.barLen, { pat: 'alt' }));
same('stretched over a bar it goes off on every beat, left and right in turn', long.map((f) => f.pat), ['odd', 'even', 'odd', 'even']);
ok('on the beat', long.every((f, i) => Math.abs(f.t - grid.time(grid.beat(on) + i)) < 1e-6));
same('fireworks on every bar', n(F(1, 'firework', on, on + grid.barLen * 4)).length, 4);
same('or on every beat if asked', n(F(1, 'firework', on, on + grid.barLen, { every: 'beat' })).length, 4);
ok('a long rain of paper is loaded again', n(F(1, 'confetti', 10, 40)).length === 5);

// ---------------------------------------------------------------- from clips to a show
for (const s of songs) {
  const plan = D.direct(s.map, s.rec, s.auto);
  let looks = 0;
  let all = 0;
  const at = (pl, t) => pl.cues.filter((c) => c.t <= t).at(-1);
  for (let t = 0.1; t < s.map.duration; t += 0.5) {
    all++;
    if (at(plan, t).look.name === at(s.auto, t).look.name) looks++;
  }
  ok(`${s.id}: the recommended show is the automatic one`, looks === all, `${looks} of ${all}`);
  ok(`${s.id}: no holes and no overlaps`, plan.cues.every((c, i) => c.end > c.t && (!i || Math.abs(c.t - plan.cues[i - 1].end) < 1e-6)) && plan.cues[0].t === 0 && plan.cues.at(-1).end === s.map.duration);
  const flashes = s.rec.filter((c) => c.row === 'flash');
  ok(`${s.id}: no flash is recommended twice`, !flashes.some((a) => flashes.some((c) => c !== a && c.what === a.what && c.t < a.end && c.end > a.t)), `${flashes.length} flashes`);
  same(`${s.id}: nothing is recommended where everything is planned`, D.ghosts(D.accept([], s.rec), s.rec, s.grid).length, 0);
}
const plan = D.direct(map, rec, auto);
const far = rec.filter((c) => c.row === 'look').at(-1);
const next = D.direct(map, O.change(rec, far.id, { what: 'Aurora' }), auto, plan);
ok('a change at the end leaves the beginning untouched', next.cues[0] === plan.cues[0] && next.cues.filter((c) => plan.cues.includes(c)).length >= plan.cues.length - 4);
const empty = D.direct(map, [], auto);
ok('and the screens go on by themselves', empty.cues.every((c) => c.look.screens === auto.cues.filter((q) => q.t <= c.t + 0.01).at(-1).look.screens));
ok('an empty plan is dark but follows the song', empty.cues.every((c) => c.look.name === 'Only screens') && map.sections.every((s) => empty.cues.some((c) => Math.abs(c.t - s.start) < 0.04)) && !empty.fx.length && !empty.holds.length);
const words = D.direct(map, [{ id: 1, row: 'wall', what: 'words', t: 10, end: 20, text: ' שלום ' }], auto);
same('own words are on the screens while they are planned', [words.cues.find((c) => c.t === 10).say, words.cues.find((c) => c.t === 0).say], ['שלום', undefined]);
const { runs } = await load('screens/text');
same('Hebrew runs from right to left on the screens, with its marks', ['שלום!', '"שלום"', '3, 2, 1, קדימה!', 'Shalom (שלום)', 'Hello!', '1, 2, 3'].map(runs), ['rtl', 'rtl', 'rtl', 'ltr', 'ltr', 'ltr']);
const wall = D.direct(map, [{ id: 1, row: 'wall', what: 'shells', t: 10, end: 20 }], auto);
same('nothing is written over a picture somebody has chosen', [wall.cues.find((c) => c.t === 10).plain, wall.cues.find((c) => c.t === 0).plain, words.cues.find((c) => c.t === 10).plain], [true, false, false]);
const own = D.direct(map, [{ id: 1, row: 'tint', what: 'own', t: 0, end: 30, c: ['#ff0000', '#00ff00', '#0000ff'] }], auto).cues[0].pal;
ok('own colours too', own.c[0][0] > 0.9 && own.c[0][1] < 0.01 && own.c[1][1] > 0.7);

// ---------------------------------------------------------------- recommendations
const some = D.ghosts([L(1, 'Pulse', drop.start, drop.end)], rec, grid);
ok('recommendations leave out what is taken', !some.some((c) => c.row === 'look' && c.t < drop.end - 0.1 && c.end > drop.start + 0.1) && some.some((c) => c.row === 'look'));
const good = D.picks(grid, rec, drop.start + 1);
ok('good choices for the drop, the crew\'s own first', good[0].first && good[0].item.row === 'look' && good.length > 12 && new Set(good.map((q) => q.item)).size === good.length, good.slice(0, 6).map((q) => q.item.name).join(', '));
for (const m of M.MOMENTS) for (const s of songs) {
  const part = s.map.sections.find((q) => m.kinds.includes(q.kind)) ?? s.map.sections[1];
  const list = M.lay(s.grid, [], m, part.start);
  const end = M.room(s.grid, m, part.start);
  if (!list.length || list.some((c) => c.t < part.start - 0.01 || c.t >= end || c.end <= c.t || !item(c.row, c.what))) ok(`${m.name} fits into ${s.id}`, false, brief(list));
}
ok(`${M.MOMENTS.length} ready-made moments fit into every song`, true);

// ---------------------------------------------------------------- played by hand
const take = new O.Take();
const b = (k) => grid.time(grid.beat(on) + k);
take.on(item('look', 'Pulse'), b(0) + 0.05);
take.on(item('flash', 'strobe'), b(6) - 0.04);
take.off('flash', 'strobe', b(8) + 0.03);
take.on(item('look', 'Supernova'), b(8) - 0.06);
take.on(item('fx', 'flame'), b(8) + 0.02);
take.off('look', 'Supernova', b(16) + 0.05);
same('what is played by hand is put onto the beat', take.done(grid, b(20)).map((c) => [c.what, Math.round(grid.beat(c.t) - grid.beat(on)), Math.round(grid.beat(c.end) - grid.beat(on))]), [['Pulse', 0, 8], ['strobe', 6, 8], ['Supernova', 8, 16], ['flame', 8, 9]]);
const both = O.overdub([L(1, 'Aurora', 0, map.duration), F(2, 'spark', b(2), b(4))], take.done(grid, b(20)));
same('over a plan it replaces only what was played over', both.filter((c) => c.row === 'look').map((c) => c.what), ['Aurora', 'Pulse', 'Supernova', 'Aurora']);
same('fire is added to what was planned', both.filter((c) => c.row === 'fx').map((c) => c.what), ['spark', 'flame']);

const hand = new H.Hand();
hand.put(item('look', 'Vortex'));
hand.put(item('flash', 'fan'));
hand.put(item('flash', 'grid'));
hand.drop('flash', 'fan');
same('hands know what is on', [hand.names.look, hand.on], ['Vortex', ['grid']]);
hand.clear();
ok('and what is off', hand.empty);

// ---------------------------------------------------------------- steps back
const h = new O.History([]);
h.do([1]);
h.do([1, 2]);
same('undo and redo', [h.undo(), h.undo(), h.redo(), h.canRedo], [[1], [], [1], true]);
h.do([9]);
ok('a new step forgets the old future', !h.canRedo && h.undo().length === 1);
same('damaged plans are read as far as they make sense', O.readShow({ v: 1, id: 'x', clips: [{ row: 'look', what: 'Vortex', t: 1, end: 2 }, { row: 'look', what: 'Nonsense', t: 1, end: 2 }, null], on: true }).clips.map((c) => c.what), ['Vortex']);

await vite.close();
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
