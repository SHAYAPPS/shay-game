// A set of two songs that runs through like a DJ set, one song by hand in the free show, and a tour started over.
import { ok, onTour, open, same } from './harness.mjs';

const it = await open();
const { page, app, until, finish } = it;
const { view, state, plays, hands, jump } = onTour(it);

// ---------------------------------------------------------------- two songs in one mix
await page.click('#on-tour');
await page.waitForSelector('#tour-name');
await page.fill('#tour-name', 'Nova Test');
await page.click('#tour-begin');
await view('dates', 'the poster is up');
await app(() => {
  const s = window.tour.s;
  s.fans = 900;
  s.seen.push('desk');
  for (const id of ['c1', 'c2', 'c3', 't1']) s.gigs[id] = { plays: 1, stars: 4, score: 50000, crowd: 200 };
  window.tour.dates();
});
await page.click('#gig-t2');
await until('a set of two songs', () => document.querySelectorAll('.set button').length === 2);
ok('which says how they go together', /blends into|cuts to/.test(await app(() => document.querySelector('.join').textContent)));
await page.click('#play-gig');
await plays('the show starts');
await hands();
const one = await app(() => window.headliner.track.title);
await until('the next song gets ready while this one plays', () => window.headliner.heir, null, 60000);
await jump(16);
await until('the change is coming', () => window.headliner.change);
await app(() => { window.gone = []; setInterval(() => { const s = window.headliner; if (window.tour.view !== 'play' || s.phase !== 'playing') window.gone.push(window.tour.view); }, 20); });
await until('the next song takes over', () => window.tour.played.length === 1, null, 40000);
const two = await app(() => ({ title: window.headliner.track.title, shown: document.querySelector('.song-now h2').textContent, score: window.tour.played[0].result.score }));
ok('without a break', (await app(() => window.gone.length)) === 0 && two.title !== one && two.shown === two.title, two);
await until('and the score runs on', (n) => n > 0 && +document.querySelector('.tally .score').textContent.replace(/\D/g, '') >= n, two.score);
await page.waitForTimeout(2500);
await jump(3);
await view('between', 'the set ends');
same('both songs have their stars', await app(() => [document.querySelectorAll('.earlier li').length, document.querySelector('.song-card h2').textContent]), [1, two.title]);
await page.click('#go-on');
await view('review');
await page.click('#review-on');
await view('dates');
const later = await state();
ok('the show in Rome counts', later.shows.includes('t2') && later.fans > 900, later.fans);

// ---------------------------------------------------------------- the free show, one song by hand
await page.click('#tour-more');
await page.click('.menu button:has-text("Just watch a show")');
await until('back in the free show', () => window.tour.view === 'off' && !document.querySelector('.veil.down'));
await page.mouse.move(400, 300);
await page.click('#word-play');
await page.click('.menu button >> nth=0');
await plays('one song by hand');
same('with all four buttons', await app(() => window.tour.perf.chart.lanes.length), 4);
await page.keyboard.press('KeyP');
await page.click('#quit-song');
await until('and back to the show', () => window.tour.view === 'off' && window.headliner.phase === 'playing');

// ---------------------------------------------------------------- once more from the start
await page.mouse.move(420, 320);
await page.click('#word-play');
await page.click('.menu button:has-text("Go on tour")');
await view('dates');
await page.click('#tour-more');
await page.click('.menu button:has-text("Start a new tour")');
await page.click('dialog button:has-text("Start a new tour")');
await page.waitForSelector('#tour-begin');
await page.fill('#tour-name', 'Second');
await page.click('#tour-begin');
await view('dates');
same('a new tour starts with nothing', await app(() => { const s = window.tour.s; return [s.artist, s.fans, s.money, s.gear.length, Object.keys(s.gigs).length]; }), ['Second', 40, 0, 0, 0]);
await finish();
