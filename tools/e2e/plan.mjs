// Planning the lights of a song on the timeline: with the mouse, the keyboard and a finger.
import { ok, open, same } from './harness.mjs';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** Hands for one page with the room open. */
async function planning({ page, app, until }) {
  await until('the room opens', () => window.studio.name === 'plan' && document.querySelector('.plan-long')?.offsetWidth > 100, null, 60000);
  await app(() => {
    const s = window.headliner;
    if (s.phase === 'playing') void s.toggle();
    const room = () => window.studio.room;
    window.t = {
      /** What is kept, short: "Supernova 41-57" in bars, counted from 1. */
      plan: (row) => room().book.kept.filter((c) => !row || c.row === row).map((c) => `${c.what} ${window.t.bar(c.t)}-${window.t.bar(c.end)}`),
      seen: (row) => room().book.clips.filter((c) => !row || c.row === row).map((c) => `${c.what} ${window.t.bar(c.t)}-${window.t.bar(c.end)}`),
      bar: (t) => { const g = room().book.grid; return Math.round(((g.beat(t) / g.map.meter) + 1) * 100) / 100; },
      time: (bar) => { const g = room().book.grid; return g.time((bar - 1) * g.map.meter); },
      /** Where a bar is on the screen. */
      x: (bar) => { const b = room().board; return b.scroll.getBoundingClientRect().left + window.t.time(bar) * b.pps - b.x; },
      row: (row) => { const r = document.querySelector(`.plan-row[data-row="${row}"]`).getBoundingClientRect(); return r.top + r.height / 2; },
      piece: (what, n = 0) => { const c = room().book.clips.filter((q) => q.what === what)[n]; const e = document.querySelector(`.piece:not(.idea)[data-id="${c.id}"]`); const r = e.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width, right: r.right, cls: e.className }; },
      card: (name) => { const e = [...document.querySelectorAll('.plan-cards .card')].find((c) => c.querySelector('b').textContent === name); e.scrollIntoView({ block: 'nearest', inline: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 3 }; },
    };
  });
  const plan = (row) => app((r) => window.t.plan(r), row);
  const seen = (row) => app((r) => window.t.seen(r), row);
  const at = async (bar, row) => ({ x: await app((b) => window.t.x(b), bar), y: await app((r) => window.t.row(r), row) });
  const card = (name) => app((n) => window.t.card(n), name);
  const piece = (what, n) => app(([w, i]) => window.t.piece(w, i), [what, n]);
  const tab = (name) => page.click(`#plan-tab-${name}`);
  /** Drag in small steps, and look at what is there before letting go. */
  const drag = async (from, to, { look = async () => {}, drop = true, key } = {}) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    if (key) await page.keyboard.down(key);
    for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
    await pause(120);
    const saw = await look();
    if (drop) await page.mouse.up();
    if (key) await page.keyboard.up(key);
    await pause(60);
    return saw;
  };
  const view = (bar) => app((b) => { const { board } = window.studio.room; board.centre(window.t.time(b)); }, bar);
  return { plan, seen, at, card, piece, tab, drag, view };
}

// ================================================================ with the mouse
async function desk() {
  const it = await open({ w: 1440, h: 900 });
  const { page, app, until, start, click } = it;
  await start();
  await click('#word-plan');
  const { plan, seen, at, card, piece, tab, drag, view } = await planning(it);
  const songId = await app(() => window.headliner.track.id);

  // -------------------------------------------------------------- how to begin
  ok('two ways to begin', await app(() => !document.querySelector('.plan-offer').hidden && document.querySelectorAll('.plan-offer .start').length === 2));
  ok('the automatic show goes on meanwhile', await app(() => window.headliner.plan === window.headliner.auto));
  await page.click('.start:not(.main)');
  await until('an empty plan is dark', () => window.headliner.plan !== window.headliner.auto && window.headliner.plan.cues.every((c) => c.look.name === 'Only screens'));
  ok('recommendations lie there as faint pieces', await app(() => document.querySelectorAll('.piece.idea').length > 10 && document.querySelector('.plan-offer').hidden));
  same('and nothing is kept yet', await plan(), []);

  // -------------------------------------------------------------- from the shelf
  // A little further away, so that everything happens far from the edges.
  await page.click('.plan-corner [aria-label="See more of the song"]');
  await until('the song can be made smaller', () => window.studio.room.board.unit === 'bar' && window.t.x(27) - window.t.x(1) < 1290);
  await view(50);
  await tab('look');
  const c = await card('Supernova');
  await page.mouse.move(c.x, c.y);
  await until('pointing at a card tries it out', () => window.headliner.hand.names.look === 'Supernova');
  const to = await at(41, 'fx');
  const saw = await drag(c, { x: to.x + 9, y: to.y }, { look: async () => ({ seen: await seen('look'), mark: await app(() => document.querySelector('.plan-mark span').textContent), ghost: await app(() => !!document.querySelector('.plan-ghost')) }) });
  same('a card snaps to the bar, in its own row', saw, { seen: ['Supernova 41-57'], mark: 'Bar 41, 1:15', ghost: true });
  same('it lies there after letting go', await plan(), ['Supernova 41-57']);
  ok('it is selected, with its settings', await app(() => !document.querySelector('.plan-clip').hidden && document.querySelector('.plan-clip .who b').textContent === 'Supernova'));
  await until('the stage shows it', () => window.headliner.world.runner.cue?.look.name === 'Supernova' && window.headliner.hand.empty);
  ok('it is kept', await app((id) => window.headliner.shows.get(id)?.clips.length === 1, songId));
  await page.keyboard.press('Escape');
  await drag(await card('Vortex'), { x: (await at(49, 'look')).x, y: (await at(49, 'look')).y }, {});
  same('neighbours make room', await plan(), ['Supernova 41-49', 'Vortex 49-57']);
  await page.keyboard.press('Escape');
  await drag(await card('Aurora'), { x: 300, y: 200 }, {});
  same('let go elsewhere, nothing happens', await plan(), ['Supernova 41-49', 'Vortex 49-57']);
  const home = await card('Aurora');
  const half = await at(45, 'look');
  same('the neighbours can be seen making room', await drag(home, half, { drop: false, look: () => seen('look') }), ['Supernova 41-45', 'Aurora 45-49', 'Vortex 49-57']);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  same('escape calls it off', [await plan(), await seen()], [['Supernova 41-49', 'Vortex 49-57'], ['Supernova 41-49', 'Vortex 49-57']]);
  ok('and the studio stays', await app(() => window.studio.name === 'plan' && !document.querySelector('.plan-ghost')));

  // -------------------------------------------------------------- on the timeline
  let p = await piece('Vortex');
  await drag({ x: p.x + 60, y: p.y }, { x: p.x + 60 + ((await at(53, 'look')).x - (await at(49, 'look')).x), y: p.y });
  same('a piece moves by bars', await plan(), ['Supernova 41-49', 'Vortex 53-61']);
  p = await piece('Vortex');
  await drag({ x: p.x + 60, y: p.y }, { x: p.x + 60 + ((await at(45, 'look')).x - (await at(53, 'look')).x), y: p.y });
  same('moved over a neighbour, that one gives way', await plan(), ['Supernova 41-45', 'Vortex 45-53']);
  p = await piece('Vortex');
  await drag({ x: p.right - 3, y: p.y }, { x: (await at(57, 'look')).x, y: p.y });
  same('its end can be pulled', await plan(), ['Supernova 41-45', 'Vortex 45-57']);
  p = await piece('Vortex');
  await drag({ x: p.x + 3, y: p.y }, { x: (await at(47, 'look')).x, y: p.y });
  same('and its beginning', await plan(), ['Supernova 41-45', 'Vortex 47-57']);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  same('undo', await plan(), ['Supernova 41-45', 'Vortex 45-53']);
  await page.click('#plan-redo');
  await page.keyboard.press('Control+Shift+z');
  same('redo', await plan(), ['Supernova 41-45', 'Vortex 47-57']);
  p = await piece('Supernova');
  await page.mouse.click(p.x + 30, p.y);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  same('arrow keys move by beats and bars', await plan(), ['Supernova 43.25-47.25', 'Vortex 47.25-57']);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  same('back again, the neighbour gets back what it gave', await plan(), ['Supernova 41-45', 'Vortex 47-57']);
  await page.keyboard.press('Control+d');
  same('duplicate', await plan(), ['Supernova 41-45', 'Supernova 45-49', 'Vortex 49-57']);
  await page.keyboard.press('Delete');
  same('delete', await plan(), ['Supernova 41-45', 'Vortex 49-57']);
  const [a, b] = [await piece('Supernova'), await piece('Vortex')];
  await page.mouse.click(a.x + 20, a.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(b.x + 40, b.y);
  await page.keyboard.up('Shift');
  await page.keyboard.press('Control+c');
  const empty = await at(60, 'wall');
  await page.mouse.click(empty.x, empty.y);
  same('a click on an empty place goes there', await app(() => Math.round(window.t.bar(window.headliner.position) * 100) / 100), 60);
  await page.keyboard.press('Control+v');
  same('several can be copied and pasted at the playhead', await plan(), ['Supernova 41-45', 'Vortex 49-57', 'Supernova 60-64', 'Vortex 68-76']);
  await page.keyboard.press('Control+z');

  // -------------------------------------------------------------- recommendations
  const n = await app(() => document.querySelectorAll('.piece.idea').length);
  await view(35);
  await pause(50);
  const idea = await app(() => { const e = document.querySelector('.plan-row[data-row="tint"] .idea'); const all = [...document.querySelectorAll('.plan-row[data-row="tint"] .idea')].map((q) => q.getBoundingClientRect()); const r = all.find((q) => q.right > 400 && q.left < 1000); return e && r ? { x: Math.max(r.left, 300) + 20, y: r.top + r.height / 2 } : null; });
  await page.mouse.click(idea.x, idea.y);
  ok('one click makes a recommendation real', (await plan('tint')).length === 1 && (await app(() => document.querySelectorAll('.piece.idea').length)) < n);
  await page.click('#plan-hints');
  same('they can be hidden', await app(() => document.querySelectorAll('.piece.idea').length), 0);
  await page.click('#plan-hints');
  const before = (await plan()).length;
  await page.click('#plan-all');
  ok('or all be taken at once', (await plan()).length > before + 20 && (await app(() => document.querySelectorAll('.piece.idea').length)) === 0, `${before} to ${(await plan()).length}`);
  await page.keyboard.press('Control+z');
  same('which is one step', (await plan()).length, before);

  // -------------------------------------------------------------- settings of a piece
  await page.mouse.move(700, 200);
  p = await piece('Supernova');
  await view(43);
  p = await piece('Supernova');
  await page.mouse.click(p.x + 30, p.y);
  await page.locator('.plan-clip input[type="range"]').evaluate((el) => { el.value = '0.5'; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
  await page.click('.plan-clip [role="radio"][data-v="4"]');
  same('how much, and a slow start', await app(() => { const c = window.studio.room.book.kept.find((q) => q.what === 'Supernova'); return [c.power, c.fade]; }), [0.5, 4]);
  await page.click('.plan-clip [aria-label="Replace"]');
  await page.click('.plan-swap [data-what="Anthem"]');
  same('something else in its place keeps the settings', await app(() => { const c = window.studio.room.book.kept.find((q) => q.what === 'Anthem'); return [window.t.bar(c.t), window.t.bar(c.end), c.power]; }), [41, 45, 0.5]);
  await page.keyboard.press('Escape');
  await tab('fx');
  await drag(await card('Flames'), await at(41, 'fx'));
  p = await piece('flame');
  await drag({ x: p.right + 7, y: p.y }, { x: (await at(43, 'fx')).x + 7, y: p.y });
  same('a flame that is pulled longer', await plan('fx'), ['flame 41-43']);
  await page.selectOption('.plan-clip select', 'sides');
  await page.click('.plan-clip [role="radio"][data-v="bar"]');
  ok('goes off on every bar, at the sides', await app(() => { const s = window.headliner; const f = s.plan.fx.filter((q) => q.kind === 'flame'); return f.length === 2 && f.every((q) => q.pat === 'sides'); }));
  await page.keyboard.press('Escape');
  await tab('tint');
  await app(() => window.headliner.seek(window.t.time(41)));
  await page.click('.plan-cards .card >> text=Mix your own');
  await page.locator('.plan-clip input[type="color"]').first().evaluate((el) => { el.value = '#ff0000'; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
  await until('own colours are on stage', () => { const c = window.headliner.world.runner.pal.c[0]; return c[0] > 0.9 && c[1] < 0.05 && c[2] < 0.05; });
  await page.keyboard.press('Escape');
  await tab('wall');
  await page.click('.plan-cards .card >> text=Your own words');
  await page.keyboard.type('שלום');
  await page.keyboard.press('Enter');
  await until('own words are on the screens', () => window.headliner.world.runner.cue?.say === 'שלום');
  ok('and on their piece of tape', await app(() => [...document.querySelectorAll('.piece[data-row="wall"] b')].some((e) => e.textContent === 'שלום' && getComputedStyle(e).direction === 'rtl')));

  // -------------------------------------------------------------- it stays, and it plays
  const mine = await plan();
  await pause(900);
  await page.reload();
  await it.ready();
  await start();
  ok('the plan is there again', await app((id) => window.headliner.ownOn() && window.headliner.shows.get(id).clips.length > 4, songId));
  await app(() => window.headliner.seek(window.headliner.map.bars[41]));
  await until('and it plays', () => window.headliner.world.runner.cue?.look.name === 'Anthem');
  await click('#word-plan');
  const again = await planning(it);
  same('in the room it is the same', await again.plan(), mine);
  await it.finish();
}
await desk();
