// Hands on: desk, cameras, looking around, hiding, settings, keyboard, filming.
import { ok, open, same } from './harness.mjs';

const { page, app, until, start, ready, finish, click } = await open();
await start();
const over = () => app(() => { const o = window.headliner.over; return ['strobe', 'blind', 'laser', 'white', 'black'].filter((k) => o[k]); });

// Desk keys by keyboard, held and let go.
await page.keyboard.down('1');
await page.keyboard.down('3');
same('holding keys holds lights', await over(), ['strobe', 'laser']);
await page.keyboard.up('1');
same('each lets go by itself', await over(), ['laser']);
await page.evaluate(() => window.dispatchEvent(new Event('blur')));
same('nothing stays on when the window loses focus', await over(), []);
await page.keyboard.up('3');
const fired = await app(() => { const l = []; const f = window.headliner.world.fx; const t = f.trigger.bind(f); f.trigger = (...a) => (l.push(a[0]), t(...a)); window.fired = l; return l.length; });
for (const k of ['6', '7', '8', '9', '0']) await page.keyboard.press(k);
same('number keys fire effects', (await app(() => window.fired)).slice(fired), ['flame', 'co2', 'spark', 'confetti', 'firework']);

// The same by mouse.
await click('#word-desk');
await page.waitForTimeout(300);
const b = await page.locator('.key', { hasText: 'Blackout' }).boundingBox();
await page.mouse.move(b.x + 20, b.y + 30);
await page.mouse.down();
same('a desk key works while the mouse is down', await over(), ['black']);
await page.mouse.up();
same('and stops with it', await over(), []);
await click('.key:has-text("Comets")');
same('effects without a number', await app(() => window.fired.at(-1)), 'comet');
await click('.ink[title="Inferno"]');
await until('one palette for the whole show', () => window.headliner.world.runner.pal.name === 'Inferno');
await click('.auto');
await until('and back to automatic', () => window.headliner.over.palette === null);
await until('the desk says what is on', () => [...document.querySelectorAll('#desk dd')].every((e) => e.textContent));

// Settings.
await click('#word-settings');
await page.waitForTimeout(300);
await click('#set-pyro');
ok('pyro can be switched off', await app(() => window.headliner.world.fx.pyro === false));
await click('#set-safe');
ok('flashing can be reduced', await app(() => window.headliner.over.safe === true));
await page.fill('#set-name', 'Festival 26');
await page.selectOption('#set-gap', 'mix');
await page.selectOption('#set-quality', 'medium');
same('quality can be chosen', await app(() => window.headliner.quality.tier), 'medium');
await page.focus('#set-haze');
await page.keyboard.press('End');
ok('sliders work by keyboard', await app(() => window.headliner.world.haze === 1.8));
await page.keyboard.press('Escape');
await until('escape closes the panel', () => !document.querySelector('.pop.open'));

// Cameras.
for (const [label, mode] of [['In the crowd', 'crowd'], ['From the air', 'sky'], ['Fly yourself', 'free']]) {
  await click('#word-camera');
  await click(`.menu button:has-text("${label}")`);
  same(`camera: ${label}`, await app(() => window.headliner.director.mode), mode);
}
const pos = () => app(() => window.headliner.world.cam.position.toArray());
const p0 = await pos();
await page.keyboard.down('KeyW');
await page.waitForTimeout(700);
await page.keyboard.up('KeyW');
const p1 = await pos();
ok('W flies', Math.hypot(...p1.map((v, i) => v - p0[i])) > 2);
await app(() => window.headliner.setCamera('auto'));
const yaw = () => app(() => window.headliner.director.yaw);
await page.mouse.move(640, 200);
await page.mouse.down();
await page.mouse.move(840, 240, { steps: 5 });
await page.waitForTimeout(250);
ok('dragging looks around', Math.abs(await yaw()) > 0.2);
await page.mouse.up();
await page.waitForFunction(() => Math.abs(window.headliner.director.yaw) < 0.02, null, { timeout: 8000 }).then(() => ok('and the director takes the picture back', true), () => ok('and the director takes the picture back', false));

// The controls get out of the way.
await page.mouse.move(400, 200);
await until('controls hide while the show runs', () => document.getElementById('ui').classList.contains('idle'), null, 15000);
await page.keyboard.press('6');
ok('desk keys do not bring them back', await app(() => document.getElementById('ui').classList.contains('idle')));
await page.mouse.move(420, 220);
await until('moving the mouse does', () => !document.getElementById('ui').classList.contains('idle'));

// Volume and mute.
await page.keyboard.press('KeyM');
ok('mute', await app(() => window.headliner.engine.muted));
await page.keyboard.press('KeyM');
await page.keyboard.press('ArrowDown');
ok('volume by keyboard', await app(() => Math.abs(window.headliner.engine.volume - 0.8) < 0.001));

// Film a few seconds, small and rough: this machine draws without a graphics card.
if (await page.evaluate(() => typeof MediaRecorder !== 'undefined')) {
  await page.setViewportSize({ width: 420, height: 260 });
  await app(() => (window.headliner.set('quality', 'low'), window.drawing(true)));
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(4000);
  const saved = page.waitForEvent('download', { timeout: 20000 });
  await page.keyboard.press('KeyR');
  const d = await saved;
  const { statSync } = await import('node:fs');
  const size = statSync(await d.path()).size;
  ok('the show can be filmed and saved', d.suggestedFilename().replace(/\.(webm|mp4)$/, '') === `Headliner ${await app(() => window.headliner.track.title)}` && size > 5000, `${d.suggestedFilename()}, ${size} bytes`);
  await app(() => (window.drawing(false), window.headliner.set('quality', 'medium')));
}

// Settings survive.
await page.waitForTimeout(600);
await page.reload();
await ready();
const s = await app(() => window.headliner.settings);
ok('settings survive a reload', s.pyro === false && s.safe === true && s.name === 'Festival 26' && s.gap === 'mix' && s.quality === 'medium' && s.haze === 1.8, s);
ok('the start screen shows it', await page.isChecked('#soft'));
await finish();
