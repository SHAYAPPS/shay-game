// Playing: the clock, seeking, moving between songs in every way, and the show following along.
import { fixture, ok, open, same } from './harness.mjs';

const { page, app, until, start, finish } = await open();
await page.waitForFunction(() => window.headliner.library.tracks.get('demo-afterglow').learned, null, { timeout: 60000 });
await start();
await until('the first song starts', () => window.headliner.track.id === 'demo-afterglow' && window.headliner.position > 0.2);

// The show's clock against the sound itself.
await app(() => window.headliner.seek(70));
await page.waitForTimeout(900);
const drift = await app(async () => {
  const s = window.headliner;
  const out = [];
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    out.push(s.position - s.deck.position());
  }
  return Math.max(...out.map(Math.abs));
});
ok('lights and sound share a clock', drift < 0.07, `${(drift * 1000).toFixed(0)} ms apart at most`);
await until('the countdown names the drop', () => /Drop in/.test(document.getElementById('countdown').textContent));
await until('the drop arrives', () => window.headliner.world.runner.cue?.kind === 'drop', null, 15000);
ok('pyro is loaded for this song', await app(() => window.headliner.plan.fx.length > 10));

await page.keyboard.press('Space');
await until('space pauses', () => window.headliner.phase === 'paused');
const held = await app(() => window.headliner.position);
await page.waitForTimeout(500);
ok('a paused song stays put', Math.abs((await app(() => window.headliner.position)) - held) < 0.02);
await page.keyboard.press('ArrowRight');
ok('seeking while paused', Math.abs((await app(() => window.headliner.position)) - held - 5) < 0.1);
await page.click('#play');
await until('and goes on from there', (h) => window.headliner.phase === 'playing' && window.headliner.position > h + 5.2, held);

// Click in the middle of the timeline.
const tl = await page.locator('#timeline').boundingBox();
await page.mouse.click(tl.x + tl.width / 2, tl.y + 30);
await until('clicking the timeline moves there', () => Math.abs(window.headliner.position / window.headliner.duration - 0.5) < 0.02);

// Next song, and back.
await page.click('#next');
await until('next song', () => window.headliner.track.id === 'demo-neon-avenue' && window.headliner.phase === 'playing', null, 60000);
await app(() => window.headliner.seek(10));
await page.waitForTimeout(200);
await page.click('#prev');
await page.waitForTimeout(300);
ok('previous first goes back to the start', await app(() => window.headliner.track.id === 'demo-neon-avenue' && window.headliner.position < 2));
await page.click('#prev');
await until('then to the song before', () => window.headliner.track.id === 'demo-afterglow' && window.headliner.phase === 'playing', null, 60000);

// Every way of getting from one song to the next.
await app(() => window.headliner.prepare(window.headliner.library.tracks.get('demo-neon-avenue')).then(() => {}));
await app(() => window.headliner.seek(window.headliner.duration - 1.2));
await until('at the end the crowd gets a moment', () => window.headliner.phase === 'between', null, 15000);
const t0 = Date.now();
await until('and the next song starts by itself', () => window.headliner.track.id === 'demo-neon-avenue' && window.headliner.phase === 'playing', null, 20000);
ok('after about four seconds', Date.now() - t0 > 2500 && Date.now() - t0 < 9000, `${Date.now() - t0} ms`);
await app(() => window.headliner.set('gap', 'mix'));
await app(() => window.headliner.prepare(window.headliner.upNext).then(() => {}));
await app(() => window.headliner.seek(window.headliner.duration - 12));
await until('blending starts the next song early', () => window.headliner.track.id === 'demo-hold-the-light' && window.headliner.phase === 'playing', null, 20000);
await app(() => window.headliner.set('gap', 'none'));
await app(() => window.headliner.prepare(window.headliner.upNext).then(() => {}));
await app(() => window.headliner.seek(window.headliner.duration - 4));
await until('straight on goes to the next song', () => window.headliner.track.id === 'demo-breaker' && window.headliner.phase === 'playing', null, 20000);
await until('the list starts over', () => window.headliner.upNext.id === 'demo-afterglow');
await app(() => (window.headliner.set('gap', 'cheer'), window.headliner.set('repeat', 'off')));
same('unless repeat is off', await app(() => window.headliner.upNext), null);
await app(() => window.headliner.seek(window.headliner.duration - 0.8));
await until('then the evening ends', () => window.headliner.phase === 'idle' && document.getElementById('countdown').textContent === 'That was the last song', null, 20000);
await page.click('#play');
await until('and play starts it again', () => window.headliner.phase === 'playing', null, 20000);

// A different show for the same song.
const looks = () => app(() => window.headliner.plan.cues.map((c) => `${c.look.name}/${c.pal.name}`).join());
const a = await looks();
await app(() => window.headliner.restage());
ok('a new take designs a different show', (await looks()) !== a);

// Shuffle plays everything once.
await app(() => (window.headliner.set('repeat', 'all'), window.headliner.set('shuffle', true)));
ok('shuffle keeps the current song first', await app(() => window.headliner.order[0] === window.headliner.track.id && new Set(window.headliner.order).size === 4));
await finish();
