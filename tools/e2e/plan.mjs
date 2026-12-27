// Planning the lights of a song on the timeline: with the mouse, the keyboard and a finger.
import { ok, open, same } from './harness.mjs';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** The numbers of the bars are those of this song, whatever else lies in front of it in the list. */
const SONG = 'demo-afterglow';
const afterglow = async ({ app, page }) => {
  await app((id) => window.headliner.play(id, 'house'), SONG);
  await page.waitForFunction((id) => window.headliner.phase === 'playing' && window.headliner.track.id === id && window.headliner.map, SONG, { timeout: 60000 });
};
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
  await afterglow(it);
  await click('#word-plan');
  const { plan, seen, at, card, piece, tab, drag, view } = await planning(it);
  const songId = SONG;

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
  const mix = await app(() => { const e = document.querySelector('.piece[data-row="tint"].sel'); return { name: e.querySelector('b').textContent, colours: getComputedStyle(e.querySelector('.tape')).backgroundImage.split('linear-gradient(').filter((q) => q.startsWith('to top') || /rgb/.test(q)).at(-1).match(/rgba?\([^)]*\)/g).filter((v, i, l) => l.indexOf(v) === i).length }; });
  same('all three lie beside each other on the tape, under a name of their own', mix, { name: 'Own mix', colours: 3 });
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
  await afterglow(it);
  ok('the plan is there again', await app((id) => window.headliner.ownOn() && window.headliner.shows.get(id).clips.length > 4, songId));
  await app(() => window.headliner.seek(window.headliner.map.bars[41]));
  await until('and it plays', () => window.headliner.world.runner.cue?.look.name === 'Anthem');
  await click('#word-plan');
  const again = await planning(it);
  same('in the room it is the same', await again.plan(), mine);
  if (process.argv[3] === 'desk') return it.finish();
  ok('no errors in the console', !it.errors.length, it.errors.slice(0, 3));
  await it.browser.close();
}

// ================================================================ what the crew knows
async function crew() {
  const it = await open({ w: 1280, h: 720 });
  const { page, app, until, start, click } = it;
  await start();
  await afterglow(it);
  await click('#word-plan');
  const { plan, at, card, piece, tab, drag, view } = await planning(it);
  /** To a bar, and wait until the view has come to rest there. */
  ok('the camera belongs to the header here', await app(() => document.getElementById('studio-camera').offsetWidth > 0));
  const go = async (bar) => {
    await app((b) => window.headliner.seek(window.t.time(b)), bar);
    await pause(60);
    await page.waitForFunction(() => window.studio.room.board.glide === null);
  };
  await page.click('.start:not(.main)');

  // -------------------------------------------------------------- advice for the part that is on
  await go(36);
  await until('the crew speaks about the part at the playhead', () => document.querySelector('.crew b').textContent === 'The first build' && document.querySelector('.crew p').textContent.includes('bar 41'));
  await page.click('.plan-cards .card >> text=Blackout');
  same('a pick goes where the crew would put it', await plan(), ['black 40.75-41']);
  await page.mouse.move(640, 150);
  await go(41);
  await until('the advice changes with the song', () => document.querySelector('.crew b').textContent === 'The first drop');
  await page.click('.plan-cards .card >> text=All of our picks');
  const whole = await plan();
  ok('one card brings everything the crew would do in this part', whole.length > 8 && whole.includes('Supernova 41-49') && whole.includes('Vortex 49-57') && !(await app(() => [...document.querySelectorAll('.piece.idea')].some((e) => { const c = window.studio.room.board.idea(Number(e.dataset.id)); return c.t > window.t.time(41) + 0.1 && c.end < window.t.time(57) - 0.1; }))), `${whole.length} pieces`);
  const shares = () => app(() => [...document.querySelectorAll('.piece .tag small')].filter((e) => e.textContent && getComputedStyle(e).display !== 'none').map((e) => e.closest('.piece').classList.contains('sel')));
  same('how much of a look is used is not said everywhere', await shares(), []);
  await app(() => { const { book } = window.studio.room; window.studio.room.pick([book.kept.find((c) => c.what === 'Supernova').id]); });
  same('but on the piece that is selected', await shares(), [true]);
  await app(() => window.studio.room.pick([]));
  await page.keyboard.press('Control+z');
  const idea = await app(() => { const e = document.querySelector('.plan-row[data-row="look"] .idea[aria-label*="Supernova"]').getBoundingClientRect(); return { x: e.left + 50, y: e.top + e.height / 2 }; });
  await page.mouse.move(idea.x, idea.y);
  await until('resting on a recommendation shows it on stage', () => window.headliner.hand.names.look === 'Supernova');
  await page.mouse.move(640, 150);
  await until('and takes it away again', () => window.headliner.hand.empty);

  // -------------------------------------------------------------- a whole scene
  await tab('moments');
  const c = await card('Big drop');
  await page.mouse.move(c.x, c.y);
  await until('pointing at a moment plays it like a trailer', () => window.headliner.hand.names.look !== null);
  const to = await at(41, 'tint');
  await drag(c, { x: to.x + 6, y: to.y });
  const scene = await app(() => { const { book } = window.studio.room; const list = book.kept.filter((q) => q.what !== 'black'); return { rows: new Set(list.map((q) => q.row)).size, n: list.length, first: Math.min(...list.map((q) => window.t.bar(q.t))), last: Math.max(...list.map((q) => window.t.bar(q.end))), sel: document.querySelectorAll('.piece.sel').length, name: document.querySelector('.plan-clip .who b').textContent }; });
  ok('a moment lays down a whole scene in one go', scene.rows >= 3 && scene.n >= 5 && scene.first === 41 && scene.last <= 57, scene);
  ok('its pieces are selected together', scene.sel === scene.n && scene.name === `${scene.n} pieces`);
  await page.keyboard.press('Shift+ArrowRight');
  same('and move together', await app(() => Math.min(...window.studio.room.book.kept.filter((q) => q.what !== 'black').map((q) => window.t.bar(q.t)))), 42);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  same('one step back takes all of it away', await plan(), ['black 40.75-41']);

  // -------------------------------------------------------------- only the keyboard
  await app(() => document.getElementById('plan-tab-look').focus());
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await until('a card with the keyboard on it is tried out, too', () => document.activeElement.classList.contains('card') && window.headliner.hand.names.look === document.activeElement.querySelector('b').textContent || window.headliner.hand.names.look !== null);
  await go(41);
  await tab('tint');
  await app(() => document.getElementById('plan-tab-tint').focus());
  await page.keyboard.press('Tab');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  const name = await app(() => document.activeElement.querySelector('b').textContent);
  await page.keyboard.press('Enter');
  same('Enter puts it at the playhead', await plan('tint'), [`${name} 41-57`]);
  ok('it is said aloud', await app((n) => document.querySelector('.plan [role="status"]').textContent === `${n} is now at bar 41.`, name));

  await app(() => window.studio.room.board.ruler.focus());
  await page.keyboard.press('Tab');
  while (!(await app(() => document.activeElement.classList.contains('piece') && !document.activeElement.classList.contains('idea')))) await page.keyboard.press('Tab');
  ok('getting to a piece with the tab key selects it', await app(() => document.activeElement.classList.contains('sel')));
  await page.keyboard.press('Enter');
  ok('Enter goes to its settings', await app(() => !!document.activeElement.closest('.plan-clip')));
  await page.keyboard.press('Escape');
  ok('Escape lets go of it, and the keyboard stays there', await app(() => document.querySelector('.plan-clip').hidden && document.activeElement.classList.contains('piece') && !document.querySelector('.piece.sel')));
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  same('Delete means the piece that has the keyboard, and can be undone', [(await plan()).length, await app(() => window.studio.room.book.canRedo)], [2, true]);
  await app(() => document.activeElement.blur());
  await app(() => window.studio.room.pick([]));

  // -------------------------------------------------------------- moving through the song
  await page.mouse.move(640, 150);
  const x = await app(() => { const { board } = window.studio.room; board.centre(75); return board.scroll.getBoundingClientRect().left + window.headliner.map.sections[5].start * board.pps - board.x; });
  await pause(100);
  await page.mouse.click(x + 16, (await app(() => document.querySelector('.plan-ruler').getBoundingClientRect().top)) + 12);
  same('a click on the name of a part goes to its first beat', await app(() => window.t.bar(window.headliner.position)), 41);
  const p = await piece(name);
  const edge = await app(() => document.querySelector('.plan-scroll').getBoundingClientRect().right);
  const x0 = await app(() => window.studio.room.board.x);
  await page.mouse.move(p.x + 40, p.y);
  await page.mouse.down();
  await page.mouse.move(edge - 14, p.y, { steps: 5 });
  await pause(500);
  ok('near the edge the song comes along', (await app(() => window.studio.room.board.x)) > x0 + 60);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  same('and nothing has moved', await plan('tint'), [`${name} 41-57`]);
  await page.keyboard.press('Escape');
  await go(40);
  await until('the view goes back to the song', () => { const { board } = window.studio.room; const q = window.headliner.position * board.pps - board.x; return q > 0 && q < board.w; });
  await app(() => { const { board } = window.studio.room; window.headliner.seek(board.view[1] - 2.2); void window.headliner.toggle(); });
  const x1 = await app(() => window.studio.room.board.x);
  await until('while it plays the view follows', (q) => window.studio.room.board.x > q + 300, x1, 8000);
  const m = await at(1, 'wall');
  await page.mouse.move(700, m.y);
  await page.mouse.wheel(0, 3000);
  await pause(700);
  ok('unless somebody has scrolled away', await app(() => { const { board } = window.studio.room; return window.headliner.position * board.pps < board.x && !document.querySelector('.plan-there').hidden; }));
  await page.click('.plan-there');
  await until('one click leads back', () => { const { board } = window.studio.room; const q = window.headliner.position * board.pps - board.x; return q > 0 && q < board.w && document.querySelector('.plan-there').hidden; });
  await page.keyboard.press('Space');
  await until('space pauses', () => window.headliner.phase === 'paused');

  const stood = await app(() => window.headliner.position);
  const ruler = await app(() => { const r = document.querySelector('.plan-ruler').getBoundingClientRect(); const { board } = window.studio.room; return { x: board.scroll.getBoundingClientRect().left + board.w * 0.8, y: r.top + 26 }; });
  await page.mouse.move(ruler.x, ruler.y);
  await page.mouse.down();
  await page.mouse.move(ruler.x - 120, ruler.y, { steps: 5 });
  await pause(150);
  const pulled = await app(() => window.headliner.position);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await pause(80);
  ok('the playhead can be pulled along the ruler, and escape puts it back', Math.abs(pulled - stood) > 1 && (await app((t) => Math.abs(window.headliner.position - t) < 0.05 && Math.abs(window.studio.room.board.t - t) < 0.05, stood)));

  // -------------------------------------------------------------- the automatic show, and another song
  const menu = async (label) => { await page.click('#plan-more'); await page.click(`.menu button >> text="${label}"`); };
  await menu('Play the automatic show');
  await until('the automatic show is a click away', () => window.headliner.plan === window.headliner.auto && document.querySelector('.plan-time').classList.contains('faint'));
  await page.click('.plan-off button');
  await until('and so is the own one', () => window.headliner.plan !== window.headliner.auto && !document.querySelector('.plan-time').classList.contains('faint'));
  const first = await app(() => window.studio.room.book.recommended.map((q) => q.what).join());
  await menu('New recommendations');
  await until('the crew can think again', (f) => window.studio.room.book.recommended.map((q) => q.what).join() !== f, first);
  ok('what is planned stays', (await plan('tint'))[0] === `${name} 41-57`);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await app(() => window.studio.open('plan', [...window.headliner.library.tracks.values()].find((t) => t.id === 'demo-breaker')));
  await until('another song', () => window.studio.room?.book.id === 'demo-breaker' && window.headliner.phase === 'paused', null, 60000);
  await go(25);
  await page.keyboard.press('Control+v');
  same('pasted into a faster song they lie on the same beats', await plan(), ['black 25-25.25', `${name} 25.25-41.25`]);
  ok('the first song has kept its plan', await app(() => window.headliner.shows.get('demo-afterglow').clips.length === 2));
  await menu('Clear everything');
  same('everything can be cleared', await plan(), []);
  await page.click('.toast button');
  same('and be brought back', (await plan()).length, 2);
  if (process.argv[3] === 'crew') return it.finish();
  ok('no errors in the console', !it.errors.length, it.errors.slice(0, 3));
  await it.browser.close();
}

// ================================================================ nothing gets lost, whatever comes between
async function care() {
  const it = await open({ w: 1280, h: 720 });
  const { page, app, until, start, click } = it;
  await start();
  await afterglow(it);
  await click('#word-plan');
  const { plan, seen, at, card, piece, tab, drag, view } = await planning(it);
  const auto = () => app(() => window.headliner.plan === window.headliner.auto);
  const menu = async (label) => { await page.click('#plan-more'); await page.click(`.menu button >> text="${label}"`); };
  const go = (bar) => app((b) => window.headliner.seek(window.t.time(b)), bar);

  // -------------------------------------------------------------- called off
  await tab('look');
  const calledOff = async () => {
    const [from, to] = [await card('Supernova'), await at(43, 'look')];
    const during = await drag(from, to, { drop: false, look: async () => (await pause(80), auto()) });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await pause(150);
    return [during, await auto()];
  };
  await view(44);
  same('called off before a start is chosen, the automatic show is back on stage', await calledOff(), [false, true]);
  ok('and there is still the choice how to begin', (await plan()).length === 0 && (await app(() => !document.querySelector('.plan-offer').hidden)));
  await page.click('.start:not(.main)');
  await go(41);
  await page.click('.plan-cards .card >> text=Supernova');
  await menu('Play the automatic show');
  same('the same while the automatic show is on', await calledOff(), [false, true]);
  await page.click('.plan-off button');
  ok('and one click brings the own show', !(await auto()));

  // -------------------------------------------------------------- the strip with the whole song
  await go(41);
  const strip = await app(() => { const r = document.querySelector('.plan-over').getBoundingClientRect(); return { l: r.left, w: r.width, y: r.top + r.height / 2 }; });
  const stood = await app(() => window.headliner.position);
  await page.mouse.move(strip.l + strip.w * 0.85, strip.y);
  await page.mouse.down();
  await page.mouse.move(strip.l + strip.w * 0.9, strip.y, { steps: 4 });
  await pause(120);
  const pulled = await app(() => window.headliner.position);
  await page.keyboard.press('Escape');
  await page.mouse.move(strip.l + strip.w * 0.7, strip.y, { steps: 3 });
  await page.mouse.up();
  await page.mouse.move(strip.l + strip.w * 0.6, strip.y, { steps: 3 });
  await pause(120);
  ok('escape in the overview puts the song back, and the studio stays', pulled > stood + 20 && (await app((t) => window.studio.name === 'plan' && Math.abs(window.headliner.position - t) < 0.05, stood)), [stood, pulled]);

  // -------------------------------------------------------------- a click is not a pull
  await tab('fx');
  await go(43);
  await page.click('.plan-cards .card >> text=Flames');
  await view(44);
  await pause(60);
  const kept = await plan();
  await app(() => void (window.kept = window.studio.room.book.kept));
  let p = await piece('flame');
  await page.mouse.click(p.x + p.w / 2, p.y);
  await page.mouse.click(p.right + 7, p.y);
  same('a click on the end of a piece only selects it', [await plan(), await app(() => window.kept === window.studio.room.book.kept), (await piece('flame')).cls.includes('sel')], [kept, true, true]);
  p = await piece('Supernova');
  await page.keyboard.down('Shift');
  await page.mouse.click(p.x + 3, p.y);
  await page.keyboard.up('Shift');
  same('with Shift the end of another one adds it', await app(() => document.querySelectorAll('.piece.sel').length), 2);
  await page.keyboard.press('Escape');

  // -------------------------------------------------------------- at the ends of the song
  await tab('look');
  await go(3);
  await page.click('.plan-cards .card >> text=Aurora');
  await view(5);
  await pause(60);
  p = await piece('Aurora');
  await page.mouse.click(p.x + 40, p.y);
  const long = await app(() => { const c = window.studio.room.book.kept.find((q) => q.what === 'Aurora'); return window.t.bar(c.end) - window.t.bar(c.t); });
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ArrowRight');
  same('pushed against the beginning, one step leads away from it again', (await plan('look'))[0], `Aurora 1.25-${1.25 + long}`);
  await page.keyboard.press('Control+z');
  same('all of it is one step back', (await plan('look'))[0], `Aurora 3-${3 + long}`);
  const bars = await app(() => window.headliner.map.bars.length);
  await go(bars - 2);
  await page.click('.plan-cards .card >> text=Vortex');
  const sizes = () => app(() => window.studio.room.book.kept.map((c) => `${c.what} ${(c.end - c.t).toFixed(2)}`).sort());
  const were = await sizes();
  await page.keyboard.press('Control+a');
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowRight');
  same('several stop together at the end, and none gets shorter or lost', await sizes(), were);
  await page.keyboard.press('Escape');

  // -------------------------------------------------------------- the keyboard is never lost
  await go(41);
  await app(() => window.studio.room.board.ruler.focus());
  const has = (what) => app((w) => document.activeElement?.matches(w) ?? false, what);
  while (!(await has('.piece.idea'))) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  ok('taken with Enter, the keyboard is on the new piece', await has('.piece:not(.idea)'));
  const count = (await plan()).length;
  await page.keyboard.press('Delete');
  ok('deleted, it is on a neighbour or on the ruler', (await plan()).length === count - 1 && (await has('.piece:not(.idea), .plan-ruler')));
  while (!(await has('.piece:not(.idea)'))) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await app(() => document.querySelector('.plan-clip [aria-label="Done with this piece"]').focus());
  await page.keyboard.press('Enter');
  ok('done with the settings, it is back on the piece', (await has('.piece:not(.idea)')) && (await app(() => document.querySelector('.plan-clip').hidden)));
  await app(() => document.activeElement.blur());

  // -------------------------------------------------------------- another device, another song
  await view(44);
  await pause(60);
  p = await piece('Supernova');
  await page.mouse.click(p.x + 60, p.y);
  const ours = await plan();
  await app((id) => window.headliner.shows.found(new Map([[id, { v: 1, id, on: true, saved: Date.now() + 5000, clips: [{ id: 1, row: 'look', what: 'Anthem', t: window.t.time(41), end: window.t.time(45) }] }]]), false), SONG);
  await until('a plan from another device is there, and on stage', () => window.t.plan().join() === 'Anthem 41-45' && window.headliner.plan.cues.some((c) => c.look.name === 'Anthem') && !window.headliner.plan.cues.some((c) => c.look.name === 'Supernova'));
  ok('nothing of it is selected by accident', await app(() => !document.querySelector('.piece.sel') && document.querySelector('.plan-clip').hidden));
  await page.keyboard.press('Control+z');
  same('and one step leads back to ours', await plan(), ours);

  await app(() => window.headliner.seek(window.t.time(41)));
  p = await piece('Supernova');
  await page.mouse.move(p.x + 60, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 160, p.y, { steps: 4 });
  await pause(60);
  ok('a piece is in the hand', (await seen()).join() !== ours.join());
  await app(() => void window.headliner.next());
  for (let i = 0; i < 20; i++) {
    await page.mouse.move(p.x + 160 + 4 * i, p.y);
    await pause(30);
  }
  await until('meanwhile the next song comes on', (id) => window.headliner.track.id !== id && window.headliner.map && window.studio.room?.book.id === window.headliner.track.id, SONG, 60000);
  await page.mouse.move(p.x + 300, p.y, { steps: 3 });
  await page.mouse.up();
  await pause(150);
  ok('it has nothing of the last one', (await auto()) && (await app(() => window.headliner.shows.get(window.headliner.track.id) === null && window.studio.room.book.kept.length === 0 && !document.body.classList.contains('plan-moving'))));
  same('whose plan is as it was', await app((id) => window.headliner.shows.get(id).clips.length, SONG), ours.length);

  await app((id) => window.studio.open('plan', window.headliner.library.tracks.get(id)), SONG);
  await until('back to the first song', (id) => window.studio.room?.book.id === id, SONG, 60000);
  await menu('Clear everything');
  await app(() => void (window.undo = document.querySelector('.toast button')));
  await app(() => window.studio.go(null));
  await app(() => window.headliner.play('demo-breaker', 'house'));
  await until('the plan is cleared, and another song plays', () => window.headliner.phase === 'playing' && window.headliner.track.id === 'demo-breaker' && window.headliner.map && !window.headliner.shows.get('demo-afterglow'), null, 60000);
  await app(() => window.undo.click());
  ok('taking that back gives the first song its plan, and leaves the stage alone', (await app((id) => window.headliner.shows.get(id)?.clips.length, SONG)) === ours.length && (await auto()));
  if (process.argv[3] === 'care') return it.finish();
  ok('no errors in the console', !it.errors.length, it.errors.slice(0, 3));
  await it.browser.close();
}

// ================================================================ with a finger
async function phone() {
  const it = await open({ w: 390, h: 844, touch: true });
  const { page, app, until } = it;
  await page.tap('#begin');
  await page.waitForFunction(() => window.headliner.phase === 'playing', null, { timeout: 60000 });
  await afterglow(it);
  await app(() => window.studio.open('plan'));
  const { plan, seen, at, card, piece } = await planning(it);
  const cdp = await it.ctx.newCDPSession(page);
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })) });
  /** One finger along a way; it rests `hold` milliseconds first. */
  const swipe = async (from, to, { hold = 0, steps = 8, look = async () => {}, up = true } = {}) => {
    await touch('touchStart', from);
    if (hold) await pause(hold);
    for (let i = 1; i <= steps; i++) {
      await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
      await pause(16);
    }
    await pause(80);
    const saw = await look();
    if (up) await touch('touchEnd');
    await pause(80);
    return saw;
  };
  const x0 = () => app(() => window.studio.room.board.x);

  await page.tap('.start:not(.main)');
  await until('starting empty by touch', () => document.querySelector('.plan-offer').hidden);
  ok('the camera has moved into the menu', await app(() => document.getElementById('studio-camera').offsetWidth === 0));
  ok('the panel leaves the larger part of an upright phone to the stage', await app(() => document.getElementById('studio').offsetHeight / innerHeight <= 0.605 && document.documentElement.scrollWidth <= innerWidth));
  await app(() => { window.headliner.seek(window.t.time(41)); });
  await until('the view goes along when the song jumps', () => { const b = window.studio.room.board; const x = window.t.x(41); return x > b.scroll.getBoundingClientRect().left && x < innerWidth; });
  await pause(500);
  await page.tap('#plan-tab-look');
  const nova = await card('Supernova');
  await page.touchscreen.tap(nova.x, nova.y);
  same('a tap puts a card at the playhead', await plan(), ['Supernova 41-57']);
  ok('and the shelf stays open for the next one', await app(() => document.querySelector('.plan-clip').hidden));

  // -------------------------------------------------------------- looking around
  const row = await at(43, 'wall');
  let was = await x0();
  await swipe({ x: 300, y: row.y }, { x: 160, y: row.y });
  ok('one finger moves the song', (await x0()) > was + 100, `${Math.round((await x0()) - was)} px`);
  await until('it rolls on and comes to rest', () => { const { board } = window.studio.room; const same = window.last === board.x; window.last = board.x; return same; });
  const pps = await app(() => window.studio.room.board.pps);
  const mid = await app(() => window.studio.room.board.timeAt(220));
  await touch('touchStart', { x: 190, y: row.y }, { x: 250, y: row.y });
  for (let i = 1; i <= 8; i++) {
    await touch('touchMove', { x: 190 - i * 7, y: row.y }, { x: 250 + i * 7, y: row.y });
    await pause(16);
  }
  await touch('touchEnd');
  await pause(80);
  ok('two fingers make it larger, around the place between them', await app(([p, t]) => { const { board } = window.studio.room; return board.pps > p * 1.8 && Math.abs(board.timeAt(220) - t) * board.pps < 12; }, [pps, mid]), await app(([p]) => (window.studio.room.board.pps / p).toFixed(2), [pps]));
  await touch('touchStart', { x: 134, y: row.y }, { x: 306, y: row.y });
  for (let i = 1; i <= 8; i++) {
    await touch('touchMove', { x: 134 + i * 7, y: row.y }, { x: 306 - i * 7, y: row.y });
    await pause(16);
  }
  await touch('touchEnd');
  await app(() => window.studio.room.board.centre(window.t.time(44)));
  await pause(100);
  const free = await at(43, 'wall');
  await page.touchscreen.tap(free.x + 2, free.y);
  await pause(60);
  same('a tap on an empty place goes there', await app(() => window.t.bar(window.headliner.position)), 43);

  // -------------------------------------------------------------- moving
  let p = await piece('Supernova');
  const grab = { x: Math.max(p.x, 60) + 70, y: p.y };
  was = await x0();
  await swipe(grab, { x: grab.x - 60, y: grab.y });
  ok('a finger on a piece that is not selected still moves the song', (await x0()) > was + 30 && (await plan())[0] === 'Supernova 41-57');
  await app(() => window.studio.room.board.centre(window.t.time(44)));
  await pause(400);
  p = await piece('Supernova');
  await page.touchscreen.tap(p.x + 80, p.y);
  await until('a tap selects it, with its settings in place of the shelf', () => !document.querySelector('.plan-clip').hidden && document.querySelector('.piece.sel b').textContent === 'Supernova');
  const step = (await at(43, 'look')).x - (await at(41, 'look')).x;
  p = await piece('Supernova');
  await swipe({ x: p.x + 80, y: p.y }, { x: p.x + 80 + step, y: p.y });
  same('then a finger moves it', await plan(), ['Supernova 43-59']);
  await page.tap('.plan-clip [aria-label="Done with this piece"]');

  // -------------------------------------------------------------- from the shelf
  await page.tap('#plan-tab-fx');
  const flames = await card('Flames');
  const spot = await at(42, 'fx');
  const saw = await swipe(flames, spot, { look: async () => ({ seen: await seen('fx'), carried: await app(() => document.body.classList.contains('plan-carrying')) }) });
  same('pulled upwards a card comes off the shelf', saw, { seen: ['flame 42-42.29'], carried: true });
  same('and stays where it is let go', await plan('fx'), ['flame 42-42.29']);
  await page.tap('.plan-clip [aria-label="Done with this piece"]');
  const balls = await card('Fireballs');
  await swipe(balls, { x: balls.x - 90, y: balls.y });
  same('along the shelf the finger only scrolls it', await plan('fx'), ['flame 42-42.29']);
  const jets = await card('CO₂ jets');
  await swipe(jets, await at(44, 'fx'), { hold: 450 });
  same('a long press takes a card in the hand, too', await plan('fx'), ['flame 42-42.29', 'co2 44-44.59']);
  await page.tap('#plan-undo');
  same('undo by touch', await plan('fx'), ['flame 42-42.29']);
  p = await piece('flame');
  await swipe({ x: p.x + p.w / 2, y: p.y }, { x: p.x + p.w / 2 + step, y: p.y }, { hold: 480 });
  same('a long press on a piece picks it up', await plan('fx'), ['flame 44-44.29']);

  // -------------------------------------------------------------- words, and then something else without leaving the field first
  await app(() => window.studio.room.pick([]));
  await page.tap('#plan-tab-wall');
  const own = await card('Your own words');
  await page.touchscreen.tap(own.x, own.y);
  const said = () => app(() => window.studio.room.book.kept.map((c) => [c.what, c.text ?? null]).filter((c) => c[1] !== null));
  ok('for words the keyboard is there at once', await app(() => document.activeElement.id === 'plan-words'));
  await page.keyboard.type('Hello');
  await app(() => window.studio.room.board.centre(window.t.time(44)));
  await pause(100);
  const beside = await at(42, 'wall');
  await page.touchscreen.tap(beside.x, beside.y);
  await pause(80);
  same('a tap on an empty place keeps what was typed', await said(), [['words', 'Hello']]);
  p = await piece('words');
  await page.touchscreen.tap(Math.max(p.x, 60) + 40, p.y);
  await page.tap('#plan-words');
  await page.keyboard.type(' everybody');
  p = await piece('Supernova');
  await page.touchscreen.tap(Math.max(p.x, 60) + 80, p.y);
  await pause(80);
  same('a tap on another piece as well, and that one is left alone', [await said(), await app(() => document.querySelector('.piece.sel b').textContent)], [[['words', 'Hello everybody']], 'Supernova']);
  p = await piece('words');
  await page.touchscreen.tap(Math.max(p.x, 60) + 40, p.y);
  await page.tap('#plan-words');
  await page.keyboard.type('!');
  await app(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  same('and so does another app that comes to the front', await said(), [['words', 'Hello everybody!']]);
  await page.keyboard.type('!');
  await page.tap('#plan-undo');
  same('undo takes back what was typed last, and only that', await said(), [['words', 'Hello everybody!']]);
  await it.finish();
}

// One part alone: node tools/e2e/plan.mjs <address> desk, crew, care or phone
const only = process.argv[3];
if (!only || only === 'desk') await desk();
if (!only || only === 'crew') await crew();
if (!only || only === 'care') await care();
if (!only || only === 'phone') await phone();
