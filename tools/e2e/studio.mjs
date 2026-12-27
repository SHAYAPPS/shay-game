// Shows of one's own, without their controls: what is planned is what plays, it is kept, and hands lie on top.
import { fixture, ok, open, same } from './harness.mjs';

/** What lies with the page, shared by every "device" of this test. */
const place = { shows: {}, writes: 0 };
const host = async (ctx) => {
  await ctx.exposeFunction('fakeGet', () => JSON.stringify(place.shows));
  await ctx.exposeFunction('fakeSet', (path, id, s) => {
    place.path = path;
    place.shows[id] = JSON.parse(s);
    place.writes++;
  });
  await ctx.addInitScript(() => {
    const meta = { hasPendingWrites: false, fromCache: false };
    const collection = (path) => ({
      onSnapshot(next) {
        window.fakeGet().then((s) => next({ docs: Object.entries(JSON.parse(s)).map(([id, v]) => ({ id, data: () => v })), metadata: meta }));
        return () => {};
      },
      doc: (id) => ({ set: (v) => window.fakeSet(path, id, JSON.stringify(v)) }),
    });
    const doc = () => ({ onSnapshot: (next) => (setTimeout(() => next({ exists: false, data: () => undefined, metadata: meta }), 5), () => {}), set: async () => {} });
    window.claude = { use: async (n) => (n === 'db' ? { doc, collection } : n === 'user' ? { id: async () => 'u_1' } : null) };
  });
};

let it = await open({ before: host });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let { app, until, start, click } = it;
await start();
const songId = await app(() => window.headliner.track.id);

// ---------------------------------------------------------------- planning
await click('#word-plan');
await until('the studio opens with the song on stage', () => window.studio.name === 'plan' && document.getElementById('studio').contains(document.querySelector('.plan')));
ok('the music goes on', await app(() => window.headliner.phase === 'playing'));
ok('the stage moves up, seen from the front', await app(() => window.headliner.director.lift > 0.05 && window.headliner.director.mode === 'foh'));
await it.page.keyboard.press('Space');
await until('space pauses', () => window.headliner.phase === 'paused');
const beat = await app(() => window.headliner.world.runner.beat);
await pause(700);
ok('the lights go on in the silence', await app((b) => window.headliner.world.runner.cue !== null && window.headliner.world.runner.beat > b + 0.5, beat));
await app(() => {
  const s = window.headliner;
  const D = s.map.duration;
  window.mine = [
    { id: 1, row: 'look', what: 'Vortex', t: 0, end: 40 },
    { id: 2, row: 'tint', what: 'Emerald', t: 0, end: D },
    { id: 3, row: 'flash', what: 'tunnel', t: 10, end: 30 },
    { id: 4, row: 'flash', what: 'black', t: 30, end: 32 },
    { id: 5, row: 'fx', what: 'flame', t: 20, end: 20.5 },
  ];
  s.stage(window.mine);
  s.seek(20.2);
});
const now = () => app(() => { const r = window.headliner.world.runner; return { look: r.cue?.look.name, colours: r.pal.name, laser: r.lasers.filter((l) => l.lv > 0.3).map((l) => l.kind), dark: r.master < 0.2 }; });
await until('clips are on stage at once', () => window.headliner.world.runner.cue?.look.name === 'Vortex' && window.headliner.world.runner.lasers.some((l) => l.kind === 'tunnel' && l.lv > 0.3));
same('with their colours', (await now()).colours, 'Emerald');
await app(() => window.headliner.set('colours', 'Acid'));
await pause(200);
same('which win over the colours for every automatic show', (await now()).colours, 'Emerald');
await app(() => window.headliner.set('colours', 'auto'));
await app(() => window.headliner.seek(31));
await until('a planned blackout is dark', () => window.headliner.world.runner.master < 0.1);
await pause(600);
ok('and stays dark while the song is paused on it', await app(() => window.headliner.world.runner.master < 0.1));
await app(() => { const s = window.headliner; s.stage([...window.mine, { id: 7, row: 'flash', what: 'white', t: 36, end: 36.25 }]); window.flashed = 0; const r = s.world.runner; const see = () => { window.flashed = Math.max(window.flashed, r.white); if (s.position === 36.02) requestAnimationFrame(see); }; s.seek(36.02); see(); });
await until('a short flash passes even then, so the lights with it can be seen', () => window.flashed > 0.5 && window.headliner.world.runner.white < 0.05);
await app(() => window.headliner.seek(60));
await until('where nothing is planned only the screens are on', () => window.headliner.world.runner.cue?.look.name === 'Only screens');
const cue = await app(() => { window.cue = window.headliner.world.runner.cue; window.headliner.stage([...window.mine, { id: 9, row: 'look', what: 'Aurora', t: 100, end: 120 }]); return true; });
await pause(200);
ok('editing elsewhere does not touch what is on stage', cue && (await app(() => window.headliner.world.runner.cue === window.cue)));
await app(() => window.headliner.stage(null));
await until('and nothing is kept by itself', () => window.headliner.plan === window.headliner.auto);

// ---------------------------------------------------------------- keeping it
await app(() => window.headliner.shows.set(window.headliner.track.id, window.mine));
await app(() => window.headliner.stage(null));
ok('a plan that is kept belongs to the song', await app(() => window.headliner.ownOn() && window.headliner.plan !== window.headliner.auto));
await it.page.keyboard.press('Escape');
await until('escape goes back to the show', () => !window.studio.on && !document.getElementById('ui').classList.contains('away'));
ok('the camera is the director again', await app(() => window.headliner.director.mode === 'auto' && window.headliner.director.lift === 0));
await app(() => window.headliner.useOwn(false));
ok('it can be switched off', await app(() => window.headliner.plan === window.headliner.auto));
await app(() => window.headliner.useOwn(true));
await pause(1000);
same('it lies with the page, in a place of its own', [place.path, Object.keys(place.shows)], ['data/users/u_1/lists/shows', [songId]]);

// ---------------------------------------------------------------- the end of the song
await click('#word-plan');
await until('the studio again', () => window.studio.name === 'plan');
if (await app(() => window.headliner.phase !== 'playing')) await it.page.keyboard.press('Space');
await until('it plays', () => window.headliner.phase === 'playing');
await app(() => window.headliner.seek(window.headliner.duration - 0.8));
await until('at the end it waits at the beginning of the same song', () => window.headliner.phase === 'paused' && window.headliner.position < 0.1, null, 15000);
ok('it is still the same song', (await app(() => window.headliner.track.id)) === songId);

// ---------------------------------------------------------------- by hand
await app(() => window.studio.go('hand'));
await until('the other room', () => window.studio.name === 'hand');
await app(() => window.headliner.director.setMode('auto', window.headliner.world.cam));
await until('the cameras keep the stage in view', () => { const s = window.headliner; return s.director.playing && s.world.site.camera.play.includes(s.director.shot); });
await until('nothing comes on by itself', () => window.headliner.world.runner.cue?.look.name === 'Only screens' && window.headliner.world.fx.auto === false);
await app(async () => { const h = window.headliner.hand; const item = (row, what) => ({ row, what, shelf: '', bars: 8 }); h.put(item('look', 'Anthem')); h.put(item('tint', 'Acid')); h.put(item('flash', 'grid')); });
await until('what is pressed comes on', () => { const r = window.headliner.world.runner; return r.cue?.look.name === 'Anthem' && r.pal.name === 'Acid' && r.lasers.some((l) => l.kind === 'grid' && l.lv > 0.3); });
const white = await app(async () => {
  const s = window.headliner;
  const item = (row, what) => ({ row, what, shelf: '', bars: 8 });
  const frames = (n) => new Promise((r) => { const f = () => (n-- ? requestAnimationFrame(f) : r()); f(); });
  s.hand.put(item('look', 'Supernova'));
  s.hand.put(item('tint', 'Emerald'));
  await frames(20);
  s.hand.clear();
  await frames(40);
  s.hand.put(item('flash', 'white'));
  await frames(12);
  const lamps = Object.entries(s.world.rig.groups).filter(([g]) => g !== 'follow' && g !== 'delay').flatMap(([, l]) => l).filter((f) => f.level > 0.3);
  const out = { lit: lamps.length, green: lamps.filter((f) => Math.min(f.r, f.g, f.b) < 0.7).length };
  s.hand.clear();
  return out;
});
ok('all white is white for every lamp', white.lit > 200 && white.green === 0, white);
const wall = await app(async () => {
  const s = window.headliner;
  const { screens } = s.world;
  const one = ['palms', 'dunes', 'beasts', 'eye'].find((n) => !screens.ready.has(n));
  const old = screens.current;
  s.hand.put({ row: 'wall', what: one, shelf: '', bars: 8 });
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { one, kept: screens.current === old || screens.ready.has(one) };
});
ok('a new picture is made ready while the old one stays', wall.one && wall.kept, wall);
await until('and then it is there', (n) => window.headliner.world.screens.current === n, wall.one);
await app(() => window.headliner.hand.setAlone(false));
await app(() => window.headliner.hand.clear());
await until('without hands the plan underneath runs', () => window.headliner.world.runner.cue === window.headliner.plan.cues.find((c) => window.headliner.sig.t >= c.t && window.headliner.sig.t < c.end));
await app(() => window.studio.go(null));
ok('and hands are off again', await app(() => window.headliner.over.hand === null && window.headliner.world.fx.auto === true && !window.headliner.director.playing && !window.headliner.director.facing));

// ---------------------------------------------------------------- opening it from anywhere
await app(() => { window.headliner.set('repeat', 'off'); window.entered = []; const r = window.studio.rooms.plan; const f = r.enter.bind(r); r.enter = () => (window.entered.push(window.headliner.track.title), f()); });
await app(() => window.studio.open('plan', window.headliner.library.tracks.get('demo-neon-avenue')));
await until('another song comes on stage and waits', () => window.studio.name === 'plan' && window.headliner.track.id === 'demo-neon-avenue' && window.headliner.phase === 'paused' && window.headliner.map !== null);
same('the room never sees the old one', await app(() => window.entered), ['Neon Avenue']);
await app(() => window.studio.go(null));
await app(() => window.headliner.leave(0));
await until('nothing is on stage', () => window.headliner.phase === 'idle' && window.headliner.map === null);
await app(() => window.studio.open('plan'));
await until('planning works then as well', () => window.studio.on && window.studio.name === 'plan' && window.headliner.phase === 'paused' && window.headliner.map !== null);
await app(() => { const s = window.studio; s.open('plan', window.headliner.library.tracks.get('demo-breaker')); s.go(null); });
await pause(1500);
ok('going away while a song is on its way stays away', await app(() => !window.studio.on && !document.body.classList.contains('in-studio')));
await it.browser.close();

// ---------------------------------------------------------------- another device
it = await open({ before: host });
({ app, until, start, click } = it);
await until('the show has come along', (id) => window.headliner.shows.get(id)?.clips.length === 5, songId);
await start();
await until('and plays when the song comes up', () => window.headliner.world.runner.cue?.look.name === 'Vortex');
const writes = place.writes;
await pause(900);
same('reading writes nothing', place.writes, writes);

// ---------------------------------------------------------------- a new song
await it.page.setInputFiles('#song-files', [fixture.song('fresh.mp3', { len: 20, tags: { title: 'Fresh One', artist: 'Nobody' } })]);
await until('a new song can be planned right away', () => [...document.querySelectorAll('.toast button')].map((b) => b.textContent).join() === 'Play now,Plan the lights');
await it.page.click('.toast button:has-text("Plan the lights")');
await until('it is learned, on stage, and waits', () => { const s = window.headliner; return window.studio.name === 'plan' && s.track.title === 'Fresh One' && s.map !== null && s.phase === 'paused' && s.auto !== null; }, null, 45000);
await it.page.keyboard.press('Escape');
await app((id) => window.headliner.play(id), songId);
await until('own shows are marked in the set list', () => /Your own show/.test(document.getElementById('now-facts').textContent) && window.headliner.phase === 'playing');
await it.finish();
