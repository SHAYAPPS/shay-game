// The light desk by hand: pads by mouse, key and finger, held or tapped, and what becomes of what was played.
import { fixture, ok, open, same } from './harness.mjs';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** Longer than a tap. */
const LONG = 480;

/** Open the desk with a song that is playing. */
async function desk(options) {
  const it = await open(options);
  const { app, until, start, page } = it;
  page.setDefaultTimeout(8000);
  await start();
  await app(() => {
    window.headliner.set('quality', 'low');
    // Everything that is set off, by whom ever.
    const { fx } = window.headliner.world;
    const trigger = fx.trigger.bind(fx);
    window.shots = [];
    fx.trigger = (kind, ...more) => (window.shots.push([kind, window.headliner.sig.beat]), trigger(kind, ...more));
  });
  // K opens it, and is a laser once it is open.
  if (options.touch) await app(() => void window.studio.open('hand'));
  else await page.keyboard.press('k', { delay: 60 });
  await until('the desk opens', () => window.studio.name === 'hand' && document.querySelectorAll('.bank:not([hidden]) .hk[data-what]').length === 10 && !document.getElementById('studio').getAnimations().length);
  const on = () => app(() => {
    const { hand } = window.headliner;
    return { look: hand.names.look, tint: hand.names.tint, flash: [...hand.on], wall: hand.names.wall };
  });
  const seek = (t) => app((t) => window.headliner.seek(t), t);
  const looks = () => app(() => [...document.querySelectorAll('.bank:not([hidden]) .hk[data-what]')].map((e) => e.dataset.what));
  return { ...it, on, seek, looks };
}

// ================================================================ on a computer
async function computer() {
  const it = await desk({ w: 1280, h: 720 });
  const { page, app, until, on, looks } = it;
  const { keyboard, mouse } = page;
  const tap = (k) => keyboard.press(k, { delay: 40 });
  const over = async (sel) => {
    const b = await page.locator(sel).first().boundingBox();
    await mouse.move(b.x + b.width / 2, b.y + b.height * 0.7);
  };
  const pad = (what) => `.bank:not([hidden]) .hk[data-what="${what}"]`;

  // ------------------------------------------------------------ nothing by itself
  same('nothing is on at the start, not even what the key that opened it stands for', await on(), { look: null, tint: null, flash: [], wall: null });
  await until('and the stage is dark but for the screens', () => window.headliner.world.runner.cue?.look.name === 'Only screens');
  ok('no lamp is lit on a pad', await app(() => !document.querySelector('.bank .on, .lasers .on, .flashes .on, .swatch.on')));
  const [a, b, c] = await looks();
  const all = await app(() => new Set([...document.querySelectorAll('.bank .hk[data-what]')].map((e) => e.dataset.what)).size);
  same('all 28 looks are on the banks', all, 28);

  // Both rooms are on one page. In the finished build all styles are in one sheet, so there this finds nothing.
  same('no styles of the other rooms reach the desk', await app(() => {
    const mine = [...document.querySelectorAll('.hand, .hand *, .hand-tools *')];
    const out = [];
    const walk = (rules) => {
      for (const r of rules) {
        if (r.selectorText?.includes('.') && mine.some((e) => e.matches(r.selectorText))) out.push(r.selectorText);
        if (r.cssRules?.length) walk(r.cssRules);
      }
    };
    for (const s of document.styleSheets) if (/\/(plan|tour)\//.test(s.ownerNode.dataset.viteDevId ?? '')) walk(s.cssRules);
    return out;
  }), []);

  // ------------------------------------------------------------ mouse
  await over(pad(a));
  await mouse.down();
  same('a look comes on while the button is still down', (await on()).look, a);
  await mouse.up();
  await until('and is on stage', (a) => window.headliner.world.runner.cue?.look.name === a, a);
  ok('its lamp is lit', await app((s) => document.querySelector(s).getAttribute('aria-pressed') === 'true', pad(a)));
  await over(pad(b));
  await mouse.down();
  await mouse.up();
  same('another one takes its place', (await on()).look, b);
  await over(pad(c));
  await mouse.down();
  await pause(LONG);
  same('one that is held is on', (await on()).look, c);
  ok('the one before is waiting', await app((s) => document.querySelector(s).classList.contains('waits'), pad(b)));
  await mouse.up();
  same('when it is let go, the one before comes back', (await on()).look, b);
  await over(pad(b));
  await mouse.down();
  await mouse.up();
  same('pressed again it goes off', (await on()).look, null);
  ok('the keyboard is not stuck on a pad', await app(() => !document.activeElement?.closest?.('.hand')));

  // ------------------------------------------------------------ without a mouse
  await page.focus(pad(a));
  await tap('Enter');
  same('Enter presses the pad with the focus', (await on()).look, a);
  await tap('Space');
  ok('so does Space, and the music goes on', (await on()).look === null && (await app(() => window.headliner.phase === 'playing')));
  await app((s) => document.querySelector(s).click(), pad(b));
  same('and a screen reader', (await on()).look, b);
  await app((s) => (document.querySelector(s).click(), document.activeElement.blur()), pad(b));
  await page.focus('#hand-nothing');
  await tap('ArrowRight');
  ok('arrows move inside a switch', await app(() => document.activeElement.id === 'hand-show' && !window.headliner.hand.alone));
  await tap('ArrowLeft');
  ok('and back', await app(() => window.headliner.hand.alone && (document.activeElement.blur(), true)));
  const told = await page.locator('.hand').ariaSnapshot();
  ok('groups, switches and pads say what they are', ['group "Flashes, on while you hold them"', 'button "Laser flash"', 'group "A good mix for this song"', 'slider "Master"', 'radio "Normal" [checked]', 'button "Inferno"', 'group "Big screens"'].every((w) => told.includes(w)));
  ok('every key has a name', await app(() => [...document.querySelectorAll('.hand button, .hand-tools button')].every((b) => (b.getAttribute('aria-label') ?? b.textContent).trim())));

  // ------------------------------------------------------------ keys
  await tap('q');
  same('Q is the first look', (await on()).look, a);
  await keyboard.down('w');
  await pause(LONG);
  await keyboard.down('w');
  same('a key that repeats changes nothing', (await on()).look, b);
  await keyboard.up('w');
  same('and works like a finger', (await on()).look, a);
  await keyboard.down('e');
  await pause(LONG);
  await tap('w');
  await keyboard.up('e');
  same('the latest press counts', (await on()).look, b);
  await tap('ArrowDown');
  const second = await looks();
  ok('the arrow keys turn to the next bank', second[0] !== a && (await app(() => document.querySelector('.banks [aria-pressed="true"]').dataset.bank)) === 'big');
  await tap('q');
  same('where Q is another look', (await on()).look, second[0]);
  await tap('BracketLeft');
  same('and back', (await looks())[0], a);

  await tap('x');
  same('X is a set of colours', (await on()).tint, 'Inferno');
  await until('and the lamps take them', () => window.headliner.world.runner.pal.name === 'Inferno');
  await keyboard.down('v');
  await pause(LONG);
  same('colours can be held as well', (await on()).tint, 'Acid');
  await keyboard.up('v');
  same('and come back', (await on()).tint, 'Inferno');
  // One set of colours for every automatic show, from the settings, must not cover what is pressed.
  await app(() => window.headliner.set('colours', 'Emerald'));
  await pause(120);
  same('they win over the colours of the evening', await app(() => window.headliner.world.runner.pal.name), 'Inferno');
  await page.click('#tint-song');
  same('from the song', (await on()).tint, null);
  await until('which is where the colours of the evening count', () => window.headliner.world.runner.pal.name === 'Emerald');
  await app(() => window.headliner.set('colours', 'auto'));

  // ------------------------------------------------------------ lasers
  await tap('a');
  await tap('s');
  same('two lasers at once', (await on()).flash, ['fan', 'sheet']);
  await tap('d');
  same('a third one replaces the oldest', (await on()).flash, ['sheet', 'tunnel']);
  await keyboard.down('f');
  await pause(LONG);
  same('held, it does so for a while', (await on()).flash.sort(), ['grid', 'tunnel']);
  await keyboard.up('f');
  same('then both are back', (await on()).flash.sort(), ['sheet', 'tunnel']);
  await tap('s');
  await tap('d');
  same('pressed again they go off', (await on()).flash, []);

  // ------------------------------------------------------------ flashes
  for (const [k, what] of [['1', 'strobe'], ['2', 'blind'], ['3', 'fan'], ['4', 'white'], ['5', 'black']]) {
    await keyboard.down(k);
    const during = (await on()).flash;
    await pause(130);
    await keyboard.up(k);
    ok(`${k} is ${what}, for as long as it is held`, during.join() === what && !(await on()).flash.length, during);
  }
  await keyboard.down('1');
  await keyboard.up('1');
  await until('the shortest tap ends too', () => !window.headliner.hand.on.length);
  await keyboard.down('1');
  await keyboard.down('5');
  await keyboard.down('t');
  same('many keys at once', (await on()).flash, ['strobe', 'black']);
  await app(() => window.dispatchEvent(new Event('blur')));
  const left = await on();
  ok('when the window loses the keyboard, everything held is let go', !left.flash.length && left.look === second[0], left);
  for (const k of ['1', '5', 't']) await keyboard.up(k);
  same('late key releases change nothing', await on(), left);

  // ------------------------------------------------------------ fire
  const lamp = (what) => app((what) => document.querySelector(`.fires [data-what="${what}"]`).classList.contains('on'), what);
  await app(() => (window.shots.length = 0));
  await tap('6');
  ok('the lamp of the flames burns with them', await lamp('flame'));
  await pause(800);
  ok('and goes out with them', !(await lamp('flame')));
  same('one press, one row of flames', await app(() => window.shots.map((s) => s[0])), ['flame']);
  await app(() => (window.shots.length = 0));
  await keyboard.down('6');
  await pause(2100);
  await keyboard.up('6');
  const shots = await app(() => window.shots.map((s) => s[1]));
  ok('held, they come on every beat', shots.length >= 4 && shots.length <= 6 && shots.slice(1).every((b) => Math.abs(b - Math.round(b)) < 0.3), shots.map((b) => +b.toFixed(2)));
  await pause(700);
  same('and stop with the finger', await app(() => window.shots.length), shots.length);
  await app(() => window.headliner.set('pyro', false));
  await until('without pyro the flames are off the desk, paper is not', () => document.querySelector('.fires [data-what="flame"]').disabled && !document.querySelector('.fires [data-what="confetti"]').disabled);
  await app(() => (window.shots.length = 0));
  await tap('6');
  same('and their key does nothing', await app(() => window.shots.length), 0);
  await app(() => window.headliner.set('pyro', true));

  // ------------------------------------------------------------ screens
  await tap('Slash');
  await until('forty pictures', () => document.querySelector('.gallery:popover-open')?.querySelectorAll('.tile').length === 40);
  await page.click('.tile[data-what="ocean"]');
  same('one of them is on the screens', (await on()).wall, 'ocean');
  ok('and the pictures are out of the way', await app(() => !document.querySelector('.gallery:popover-open')));
  await tap('Period');
  await page.waitForSelector('.writer:popover-open input');
  await keyboard.type('Hello q 1');
  same('letters are written, not played', await on(), { ...left, wall: 'ocean' });
  await keyboard.press('Enter');
  await until('own words are on the screens', () => window.headliner.world.runner.cue?.say === 'Hello q 1');
  await tap('Comma');
  same('back to automatic', (await on()).wall, null);
  await tap('Slash');
  await page.click('.gallery [aria-label="Close the pictures"]');
  ok('the pictures can be closed without choosing one', await app(() => !document.querySelector('.gallery:popover-open') && window.headliner.hand.names.wall === null));
  await tap('Slash');
  await keyboard.press('Escape');
  ok('escape closes the pictures, not the desk', await app(() => window.studio.name === 'hand' && !document.querySelector('.gallery:popover-open')));

  // ------------------------------------------------------------ master
  const fader = await page.locator('.fader').boundingBox();
  await mouse.move(fader.x + fader.width / 2, fader.y + 22);
  await mouse.down();
  await mouse.move(fader.x + fader.width / 2, fader.y + fader.height / 2, { steps: 4 });
  await mouse.up();
  const level = await app(() => window.headliner.hand.level);
  ok('the fader dims everything', level > 0.3 && level < 0.7, level);
  await page.dblclick('.fader');
  same('a double-click opens it again', await app(() => window.headliner.hand.level), 1);
  await page.click('[data-pace="2"]');
  same('fast', await app(() => window.headliner.hand.pace), 2);
  await page.click('[data-pace="1"]');
  await tap('a');
  await tap('x');
  await tap('Backspace');
  same('everything off', await on(), { look: null, tint: null, flash: [], wall: null });
  await until('softly', () => window.headliner.world.runner.cue?.look.name === 'Only screens');

  // ------------------------------------------------------------ the show underneath
  await page.click('#hand-show');
  await until('the show runs underneath', () => { const h = window.headliner; return h.world.fx.auto && h.world.runner.cue === h.plan.cues.find((c) => h.sig.t >= c.t && h.sig.t < c.end); });
  await until('and shows on the desk what it uses', () => { const w = window.headliner.world.runner.cue.look.name; return [...document.querySelectorAll('.bank .self')].some((e) => e.dataset.what === w); });
  await tap('q');
  await until('what is pressed lies on top', (a) => window.headliner.world.runner.cue?.look.name === a, a);
  await tap('q');
  const plan = await app(() => ((window.was = window.headliner.auto), true));
  await page.click('#hand-take');
  await until('a new take of it', () => window.headliner.auto !== window.was);
  await page.click('#hand-nothing');
  ok('and nothing by itself again', plan && (await app(() => window.headliner.hand.alone && !window.headliner.world.fx.auto)));

  // ------------------------------------------------------------ somebody else changes what is on
  const lit = () => app(() => ['.bank:not([hidden]) .on', '.tints .swatch.on', '.lasers .on', '.flashes .on', '.walls .on'].map((s) => [...document.querySelectorAll(s)].map((e) => e.dataset.what ?? e.id).join()));
  const third = (await looks())[2];
  await app((what) => {
    const { hand } = window.headliner;
    const item = (row, what) => ({ row, what, shelf: '', bars: 8 });
    for (const [row, w] of [['look', what], ['tint', 'Gold'], ['flash', 'cage'], ['flash', 'strobe'], ['wall', 'nebula']]) hand.put(item(row, w));
    hand.level = 0.5;
  }, third);
  await until('the desk follows', () => document.querySelector('.fader').getAttribute('aria-valuenow') === '50' && document.querySelector('.flashes .on'));
  same('every lamp shows what is really on', await lit(), [third, 'Gold', 'cage', 'strobe', 'screens-pictures']);
  await tap('d');
  same('a press adds to it', (await on()).flash.sort(), ['cage', 'strobe', 'tunnel']);
  await tap('1');
  await until('and a flash somebody has left on can be ended', () => !window.headliner.hand.on.includes('strobe'));
  await app(() => window.headliner.hand.reset());
  await until('nothing is on, so nothing is lit', () => !document.querySelector('.bank .on, .swatch.on, .lasers .on, .flashes .on') && document.querySelector('.fader').getAttribute('aria-valuenow') === '100');

  // ------------------------------------------------------------ while the music stands still
  await keyboard.press('Space');
  await until('space pauses', () => window.headliner.phase === 'paused');
  const sixth = (await looks())[5];
  await tap('y');
  await until('pads work in the silence', (w) => window.headliner.world.runner.cue?.look.name === w, sixth);
  await tap('Backspace');
  await keyboard.press('Space');
  await until('and it plays again', () => window.headliner.phase === 'playing');
  return it;
}

// ================================================================ keeping what was played
async function keeping() {
  const it = await desk({ w: 1440, h: 900 });
  const { page, app, until, on, seek, looks } = it;
  const { keyboard } = page;
  const tap = (k) => keyboard.press(k, { delay: 30 });
  const id = await app(() => window.headliner.track.id);
  const clips = () => app((id) => window.headliner.shows.get(id)?.clips ?? null, id);
  ok('nothing to keep at first', await app(() => document.getElementById('hand-keep').disabled));

  await keyboard.press('p', { delay: LONG });
  ok('a first press that is long is explained', await app(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('Held down'))));
  await tap('Backspace');

  await seek(20);
  await pause(300);
  await tap('q');
  await tap('x');
  await pause(900);
  await tap('w');
  await keyboard.down('1');
  await pause(500);
  await keyboard.up('1');
  await tap('9');
  await pause(600);
  // Somewhere else in the song, with the second look still on.
  await seek(60);
  await pause(1300);
  await tap('w');
  const [a, b] = await looks();
  await until('it offers to keep what was played', () => !document.getElementById('hand-keep').disabled);
  await page.click('#hand-keep');
  await until('and opens the plan with it', () => window.studio.name === 'plan');
  // What was held at the very beginning is in there too.
  let kept = (await clips()).filter((c) => c.t > 10);
  const of = (row) => kept.filter((c) => c.row === row).map((c) => c.what);
  same('the looks, one after the other, and once more after the jump', of('look'), [a, b, b]);
  const [l1, l2, l3] = kept.filter((c) => c.row === 'look');
  ok('at the moments they were played', Math.abs(l1.t - 20.3) < 0.6 && l1.end <= l2.t + 0.01 && l2.end < 25 && Math.abs(l3.t - 60) < 0.4 && l3.end - l3.t > 0.8 && l3.end - l3.t < 2.6, [l1, l2, l3].map((c) => [+c.t.toFixed(2), +c.end.toFixed(2)]));
  same('colours, strobe and confetti as well', [of('tint'), of('flash'), of('fx')], [['Inferno', 'Inferno'], ['strobe'], ['confetti']]);

  // ------------------------------------------------------------ on top of it
  await app(() => window.studio.go('hand'));
  await until('back at the desk', () => window.studio.name === 'hand' && document.querySelector('.bank'));
  same('where nothing is on', await on(), { look: null, tint: null, flash: [], wall: null });
  const was = await clips();
  await app(() => window.headliner.phase === 'paused' && window.headliner.toggle());
  await seek(100);
  await pause(250);
  await tap('p');
  await pause(500);
  await tap('p');
  await tap('6');
  await pause(200);
  await until('something new to keep', () => !document.getElementById('hand-keep').disabled);
  await page.click('#hand-keep');
  await page.waitForSelector('.hand-ask');
  await page.click('.hand-ask .btn');
  same('a change of mind keeps what was there', await clips(), was);
  ok('and the desk open', await app(() => window.studio.name === 'hand' && !document.querySelector('.hand-ask')));
  await page.click('#hand-keep');
  await page.click('[data-way="lay"]');
  await until('laid on top', () => window.studio.name === 'plan');
  kept = await clips();
  ok('the plan has both', of('look').length === was.filter((c) => c.row === 'look').length + 1 && of('fx').includes('flame') && of('fx').includes('confetti'), of('look'));

  // ------------------------------------------------------------ with the show underneath, and instead of the plan
  await app(() => { window.studio.go('hand'); window.headliner.useOwn(false); });
  await until('once more', () => window.studio.name === 'hand' && document.querySelector('.bank'));
  await page.click('#hand-show');
  await app(() => window.headliner.phase === 'paused' && window.headliner.toggle());
  await seek(30);
  await pause(250);
  await tap('o');
  await pause(1100);
  await tap('o');
  await tap('v');
  await tap('v');
  const o = (await looks())[8];
  await until('something to keep', () => !document.getElementById('hand-keep').disabled);
  await page.click('#hand-keep');
  await page.click('[data-way="new"]');
  await until('in place of the plan', () => window.studio.name === 'plan');
  kept = await clips();
  const mine = kept.filter((c) => c.row === 'look' && c.t > 29 && c.end < 32.5);
  ok('what was pressed, with the show that ran underneath around it', mine.some((c) => c.what === o) && kept.length > 20 && !of('flash').includes('strobe') === !of('flash').includes('strobe'), kept.length);

  // ------------------------------------------------------------ the next song
  await app(() => { window.studio.go('hand'); window.headliner.set('gap', 'none'); });
  await until('and again', () => window.studio.name === 'hand' && document.querySelector('.bank'));
  await page.click('#hand-nothing');
  await app(() => window.headliner.phase === 'paused' && window.headliner.toggle());
  await tap('i');
  await tap('a');
  await tap('c');
  const before = { on: await on(), bank: await looks() };
  await app(() => {
    // The desk must never go away on the way.
    window.gone = 0;
    window.watch = setInterval(() => document.querySelector('#studio .hand') || window.gone++, 30);
    void window.headliner.next();
  });
  await until('the next song comes on', (id) => window.headliner.track.id !== id && window.headliner.phase === 'playing' && window.headliner.map, id, 60000);
  await until('the first bank follows it', (was) => [...document.querySelectorAll('.bank:not([hidden]) .hk[data-what]')].map((e) => e.dataset.what).join() !== was, before.bank.join());
  same('what was on stays on', await on(), before.on);
  same('and the desk was there all the time', await app(() => window.gone), 0);
  ok('what was played on the last song is not lost', await app(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('is not kept yet'))));
  await keyboard.press('Escape');
  await until('escape goes back to the show', () => !window.studio.on && window.headliner.over.hand === null && window.headliner.world.fx.auto);

  // ------------------------------------------------------------ in the break between two songs
  await app(() => { window.headliner.set('gap', 'cheer'); window.studio.go('hand'); });
  await until('at the desk with another song', () => window.studio.name === 'hand' && document.querySelector('.bank') && window.headliner.phase === 'playing');
  const old = await app(() => { const h = window.headliner; h.seek(h.duration - 3); return h.track.id; });
  await pause(300);
  for (const k of ['e', 'b', 'd']) await tap(k);
  await until('its last chord', () => window.headliner.phase === 'between', null, 15000);
  await page.click('#hand-keep');
  await until('what was played is kept for the song it was played on', (id) => window.headliner.shows.get(id)?.clips.some((c) => c.what === 'tunnel'), old);
  ok('and the desk stays for the next one', await app((id) => window.studio.name === 'hand' && window.headliner.track.id !== id && !window.headliner.shows.get(window.headliner.track.id), old));
  await until('which comes on', () => window.headliner.phase === 'playing' && window.headliner.map, null, 30000);
  await keyboard.press('Escape');

  // ------------------------------------------------------------ changed one's mind after leaving
  await app(() => window.studio.go('hand'));
  await until('one last time', () => window.studio.name === 'hand' && document.querySelector('.bank'));
  for (const k of ['q', 'z', 's']) await tap(k);
  await pause(700);
  await app(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  await keyboard.press('Escape');
  await page.click('.toast button');
  await until('it can still be kept, and runs at once', () => { const h = window.headliner; return h.shows.get(h.track.id)?.clips.some((c) => c.what === 'sheet') && h.ownOn() && h.plan !== h.auto; });
  return it;
}

// ================================================================ with fingers
async function fingers() {
  const it = await desk({ w: 390, h: 844, touch: true, context: { reducedMotion: 'reduce' } });
  const { page, app, until, on, looks, ctx } = it;
  const cdp = await ctx.newCDPSession(page);
  const at = async (sel) => {
    const b = await page.locator(sel).first().boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const [a, b] = await looks();
  const A = { ...(await at(`.bank:not([hidden]) [data-what="${a}"]`)), id: 1 };
  const B = { ...(await at(`.bank:not([hidden]) [data-what="${b}"]`)), id: 1 };
  const strobe = { ...(await at('.flashes [data-what="strobe"]')), id: 2 };
  const flame = { ...(await at('.fires [data-what="flame"]')), id: 3 };
  ok('lights, flashes and fire are all in sight', [A, strobe, flame, await at('.fires [data-what="streamer"]'), await at('#all-off')].every((p) => p.y > 300 && p.y < 844));
  ok('no letters of a keyboard on a touch screen', await app(() => [...document.querySelectorAll('.hand kbd')].every((k) => !k.offsetParent)));
  await touch('touchStart', [A]);
  same('a finger puts a look on at once', (await on()).look, a);
  await touch('touchEnd', []);
  same('and it stays', (await on()).look, a);
  await touch('touchStart', [strobe]);
  await touch('touchStart', [strobe, flame]);
  await touch('touchStart', [strobe, flame, { ...B, id: 4 }]);
  let now = await on();
  ok('three fingers at once', now.flash.join() === 'strobe' && now.look === b && (await app(() => window.shots.some((s) => s[0] === 'flame'))), now);
  await pause(LONG);
  same('a lamp that waits does not blink for people who want less motion', await app(() => getComputedStyle(document.querySelector('.bank .waits u')).animationName), 'none');
  // These two are lifted, the third stays.
  await touch('touchEnd', [flame, { ...B, id: 4 }]);
  now = await on();
  ok('each goes by itself', now.flash.join() === 'strobe' && now.look === a, now);
  await touch('touchCancel', []);
  await until('and nothing gets stuck when the phone interrupts', () => !window.headliner.hand.on.length);
  same('the page has not moved', await app(() => [scrollY, Math.round(visualViewport.scale * 100)]), [0, 100]);
  ok('somebody who has only ever held is told that a tap stays, somebody who has tapped is not', await app(() => ![...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('Held down'))));
  await page.tap('[data-tab="tints"]');
  await page.tap('.tints [data-what="Acid"]');
  same('colours are one tap away', (await on()).tint, 'Acid');
  await page.tap('[data-tab="master"]');
  await page.tap('#hand-show');
  ok('and so is the show underneath', await app(() => !window.headliner.hand.alone));
  const share = await app(() => document.getElementById('studio').offsetHeight / innerHeight);
  ok('the stage keeps its share', share <= 0.605, share.toFixed(3));
  await page.setViewportSize({ width: 844, height: 390 });
  await until('turned on its side the desk rearranges itself', () => document.querySelector('.hand').dataset.shape === 'side');
  ok('with everything in reach', await app(() => ['.bank:not([hidden]) .hk', '.flashes .hk', '.fires .hk', '#all-off'].every((s) => [...document.querySelectorAll(s)].every((e) => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 36 && r.bottom <= innerHeight && r.right <= innerWidth; }))));
  return it;
}

// ================================================================ live sound
async function live() {
  const wav = fixture.song('desk.wav', { from: 'afterglow', at: 60, len: 40, codec: ['-ac', '1', '-ar', '48000'] });
  const it = await open({ args: [`--use-file-for-fake-audio-capture=${wav}`] });
  const { page, app, until, start, click } = it;
  await start();
  await click('#word-songs');
  await pause(300);
  await click('#live-mic');
  await until('the microphone is live', () => window.headliner.source === 'mic');
  await app(() => {
    const { fx } = window.headliner.world;
    const trigger = fx.trigger.bind(fx);
    window.shots = [];
    fx.trigger = (kind, ...more) => (window.shots.push(kind), trigger(kind, ...more));
    void window.studio.open('hand');
  });
  await until('the desk opens for live sound', () => window.studio.name === 'hand' && document.querySelectorAll('.bank:not([hidden]) .hk[data-what]').length === 10);
  await until('music is heard', () => window.headliner.sig.playing, null, 15000);
  await page.keyboard.press('p', { delay: 30 });
  await page.keyboard.press('a', { delay: 30 });
  await until('pads work', () => { const r = window.headliner.world.runner; return r.cue?.look.name === window.headliner.hand.names.look && r.lasers.some((l) => l.kind === 'fan' && l.lv > 0.3); });
  ok('there is nothing to write down', await app(() => document.getElementById('hand-keep').disabled && getComputedStyle(document.querySelector('.keeping')).visibility === 'hidden'));
  await until('the desk says what it hears', () => /BPM|Finding/.test(document.getElementById('hand-ahead').textContent));
  await until('the drop is felt', () => window.headliner.ear.moment === 'peak', null, 40000);
  await pause(900);
  same('and nothing goes off by itself', await app(() => window.shots), []);
  await page.click('#studio-play');
  await until('stop lets go of the microphone', () => window.headliner.source === 'songs');
  return it;
}

// Every part has a page of its own, so they run side by side. A name after the address runs only that one.
const only = process.argv[3];
const parts = Object.entries({ computer, keeping, fingers, live }).filter(([n]) => !only || only === n);
const done = await Promise.all(parts.map(async ([name, run]) => {
  try {
    return await run();
  } catch (e) {
    ok(`${name} runs to its end`, false, e.message.split('\n').slice(0, 3).join(' '));
    return null;
  }
}));
const [last, ...others] = done.filter(Boolean);
if (!last) process.exit(1);
for (const d of others) {
  last.errors.push(...d.errors);
  await d.browser.close();
}
await last.finish();
