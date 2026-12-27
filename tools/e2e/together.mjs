// The parts of a show of one's own together: played by hand, kept, planned on, mixed, in another venue, and never on tour.
import { ok, onTour, open, same } from './harness.mjs';

const it = await open();
const { page, app, until, click, finish } = it;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const look = () => app(() => window.headliner.world.runner.cue?.look.name);
await app(() => window.headliner.play('demo-afterglow', 'house'));
await click('#begin').catch(() => {});
await until('a song plays', () => window.headliner.phase === 'playing' && window.headliner.track.id === 'demo-afterglow' && window.headliner.map);

// ---------------------------------------------------------------- by hand, and kept
await app(() => window.studio.open('hand'));
await until('the desk is open', () => window.studio.name === 'hand' && document.querySelector('.hand'));
await app(() => window.headliner.seek(20));
await pause(300);
const tap = async (key) => { await page.keyboard.down(key); await pause(40); await page.keyboard.up(key); };
await tap('KeyQ');
const first = await app(() => window.headliner.hand.names.look);
await until('a key puts a look on stage', (n) => window.headliner.world.runner.cue?.look.name === n, first);
await pause(900);
await tap('KeyA');
await pause(700);
await tap('Digit6');
await pause(700);
await tap('KeyP');
const second = await app(() => window.headliner.hand.names.look);
await pause(1500);
await page.click('button:has-text("Keep")');
await pause(300);
if (await page.locator('.menu button, dialog[open] button').count()) await page.locator('.menu button, dialog[open] button').first().click();
await until('keeping it opens the plan', () => window.studio.name === 'plan' && window.studio.room?.name === 'plan', null, 15000);
const kept = await app(() => window.headliner.shows.get('demo-afterglow').clips.map((c) => `${c.row}/${c.what}`));
ok('with what was played', kept.includes(`look/${first}`) && kept.includes(`look/${second}`) && kept.includes('fx/flame') && kept.some((k) => k.startsWith('flash/')), kept.join(' '));

// ---------------------------------------------------------------- the plan underneath the hands
await app(() => { const s = window.headliner; s.shows.set('demo-afterglow', [{ id: 1, row: 'look', what: 'Aurora', t: 0, end: s.map.duration }, { id: 2, row: 'tint', what: 'Toxic', t: 0, end: s.map.duration }]); s.stage(null); });
await app(() => window.studio.open('hand'));
await until('the desk again', () => window.studio.room?.name === 'hand');
await app(() => { const h = window.headliner; h.handsOn(true, false); });
await until('the own show runs underneath', () => window.headliner.world.runner.cue?.look.name === 'Aurora' && window.headliner.world.runner.pal.name === 'Toxic');
await page.keyboard.press('Escape');
await until('back in the player it goes on', () => !window.studio.on && window.headliner.world.runner.cue?.look.name === 'Aurora');

// ---------------------------------------------------------------- another venue, less flashing
await app(() => { window.headliner.set('venue', 'club'); });
await click('#word-settings');
await page.selectOption('#set-venue', 'theatre');
await until('in the theatre the same plan runs', () => window.headliner.world.site.id === 'theatre' && !document.querySelector('.veil.down') && window.headliner.world.runner.cue?.look.name === 'Aurora', null, 60000);
await page.selectOption('#set-venue', 'stadium');
await until('and back home', () => window.headliner.world.site.id === 'stadium' && !document.querySelector('.veil.down'), null, 60000);
await page.keyboard.press('Escape');

// ---------------------------------------------------------------- mixed into the next song
await app(() => { const s = window.headliner; s.set('gap', 'mix'); s.shows.set('demo-neon-avenue', [{ id: 1, row: 'look', what: 'Halo', t: 0, end: 400 }]); });
await app(() => window.headliner.prepare(window.headliner.upNext).then(() => {}));
await app(() => window.headliner.seek(window.headliner.duration - 26));
await until('the next song brings its own show into the mix', () => window.headliner.track.id === 'demo-neon-avenue' && window.headliner.phase === 'playing' && window.headliner.world.runner.cue?.look.name === 'Halo', null, 40000);
await app(() => window.headliner.play('demo-breaker', 'house'));
await until('a song without a plan has the automatic show', () => window.headliner.track.id === 'demo-breaker' && window.headliner.phase === 'playing' && window.headliner.plan === window.headliner.auto);

// ---------------------------------------------------------------- on tour nothing of this
const t = onTour(it);
await app(() => { window.headliner.leave(0); window.tour.enter(); });
await t.view('new');
await page.click('#tour-begin');
await t.view('dates');
await app(() => { window.tour.set = ['demo-afterglow']; window.tour.s.seen.push('desk'); window.tour.doors(); });
await t.plays('the first show of the tour starts');
ok('it is the crew\'s show, not the own one', (await app(() => window.headliner.plan === window.headliner.auto && window.headliner.track.id === 'demo-afterglow')) && (await look()) !== 'Aurora');
same('and nothing is in hand', await app(() => [window.headliner.over.hand, window.headliner.rehearse]), [null, false]);
await finish();
