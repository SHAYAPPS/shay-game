// The tour, the way somebody plays it: a new tour, a show by hand, a break, money, gear, and coming back later.
import { ok, onTour, open, same } from './harness.mjs';

const it = await open();
const { page, app, until, ready, finish } = it;
const { view, state, plays, hands, jump } = onTour(it);

// ---------------------------------------------------------------- a new tour
await page.click('#on-tour');
await page.waitForSelector('#tour-name');
await page.fill('#tour-name', 'Nova Test');
await page.fill('#tour-home', 'Haifa');
await page.click('#tour-begin');
await view('dates', 'the poster is up');
same('with the name of the tour', await app(() => document.querySelector('.poster h1').textContent), 'Nova Test');
same('the first show is at home', await app(() => [document.querySelector('.tonight h2').textContent, document.querySelector('.date[aria-pressed="true"] b').textContent]), ['Haifa', 'Haifa']);
await page.click('#set-song-0');
const other = await app(() => { const b = [...document.querySelectorAll('.pick-song:not(:disabled):not([aria-current])')][0]; const t = b.querySelector('b').textContent; b.click(); return t; });
await until('another song is in the set', (t) => document.querySelector('#set-song-0 b').textContent === t, other);
await page.click('.levels button:has-text("Hard")');
same('how hard it is can be chosen', await app(() => window.tour.s.level), 'hard');
await page.click('.levels button:has-text("Normal")');

// ---------------------------------------------------------------- a show by hand
await page.click('#play-gig');
await page.waitForSelector('.doors');
await page.waitForSelector('#lights-down:not([hidden])', { timeout: 60000 });
// Which key does what is written on the screen: "F Beams".
const desk = await app(() => [...document.querySelectorAll('.tonight-desk li:not(.wide)')].map((li) => { const k = li.querySelector('kbd').textContent; return [li.textContent.slice(k.length), k]; }));
ok('the desk says which key does what', desk.length >= 1, desk.map((q) => q.join(' ')).join(', '));
await page.keyboard.press('Enter');
await plays('the show starts');
const KEYS = { Beams: 'F', Strobes: 'J', Lasers: 'K', Pyro: 'D', ...Object.fromEntries(desk) };
await hands(['Beams', 'Strobes', 'Lasers', 'Pyro'].map((n) => `Key${KEYS[n]}`));
await page.waitForTimeout(12000);
const good = await app(() => { const j = window.tour.perf.judge; return { score: j.score, ...j.count, crowd: +j.crowd.toFixed(2), streak: j.streak }; });
ok('presses on the beat are perfect', good.perfect >= 6 && good.perfect > 4 * (good.good + good.missed), good);
ok('and the crowd likes it', good.crowd > 0.36 && good.score > 0, good.crowd);

// Nobody touches anything for a moment: the crowd notices.
await app(() => (window.idle = true));
await until('missed notes cost the streak', () => window.tour.perf.judge.streak === 0 && window.tour.perf.judge.count.missed > 0);
await app(() => (window.idle = false));

// ---------------------------------------------------------------- a break
const at = await app(() => window.headliner.clock);
await page.keyboard.press('Escape');
await page.waitForSelector('.pause-box[open]');
await until('the music stops', () => window.headliner.phase === 'paused');
await page.waitForTimeout(500);
const held = await app(() => window.headliner.clock);
await page.click('#go-on-playing');
await until('and goes on where it was', () => window.headliner.phase === 'playing');
ok('nothing is lost', Math.abs(held - at) < 0.6, `${at.toFixed(2)} s, ${held.toFixed(2)} s`);

// ---------------------------------------------------------------- the end of the song, money and fans
await jump(3);
await view('between', 'the song ends');
same('the card shows the song', await app(() => document.querySelector('.song-card h2').textContent), other);
await page.click('#go-on');
await view('review', 'the newspaper has written about it');
const after = await state();
ok('there are new fans and money', after.fans > 40 && after.money > 0, after);
same('the show counts', [after.shows, after.songs.length], [['c1'], 1]);
await page.click('#review-on');
await view('dates');
same('the next date is marked', await app(() => document.querySelector('.date[aria-pressed="true"] .state')?.textContent), 'Next');

// ---------------------------------------------------------------- leaving early
await page.click('#play-gig');
await plays('the next show starts');
await page.click('#pause');
await page.click('#quit-song');
await view('dates', 'one can leave');
same('and it does not count', await state(), after);

// ---------------------------------------------------------------- gear
await app(() => { window.tour.s.money = 100000; });
await page.click('#open-truck');
await page.waitForSelector('.truck');
const bought = await app(() => { const b = document.querySelector('.truck button[id^="buy-"]:not(:disabled)'); b.click(); return b.id.slice(4); });
await until('new gear is on the truck', (id) => window.tour.s.gear.includes(id) && !document.querySelector('.veil.down'), bought);
const rich = await state();
ok('and paid for', rich.money < 100000, bought);

// ---------------------------------------------------------------- another day
await page.reload();
await ready();
await until('the start page knows about the tour', () => document.getElementById('on-tour').textContent === 'Continue the tour');
await page.click('#on-tour');
await view('dates', 'the tour goes on');
same('with everything won so far', await state(), rich);

await finish();
