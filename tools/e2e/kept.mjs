// Inside Claude the tour is kept with the page: it outlasts the browser's memory and goes on from another device.
import { ok, onTour, open, same } from './harness.mjs';

/** What lies there, shared by every "device" of this test. */
const place = { doc: null, writes: 0, answer: Promise.resolve() };
/** A stand-in for the page's host, with the same promises. */
const host = async (ctx) => {
  await ctx.exposeFunction('fakeGet', async () => {
    await place.answer;
    return JSON.stringify(place.doc);
  });
  await ctx.exposeFunction('fakeSet', (path, s) => {
    place.path = path;
    place.doc = JSON.parse(s);
    place.writes++;
  });
  await ctx.addInitScript(() => {
    const ears = [];
    const meta = (hasPendingWrites, fromCache = false) => ({ hasPendingWrites, fromCache });
    const snap = (x, m) => ({ exists: x !== null, data: () => (x === null ? undefined : Object.freeze(x)), metadata: m });
    const doc = (path) => ({
      onSnapshot(next) {
        ears.push(next);
        setTimeout(() => next(snap(null, meta(false, true))), 5);
        window.fakeGet().then((s) => next(snap(JSON.parse(s), meta(false))));
        return () => {};
      },
      async set(v) {
        if (window.writing) throw new Error('two writes at the same time');
        window.writing = true;
        const s = JSON.stringify(v);
        for (const f of ears) f(snap(JSON.parse(s), meta(true)));
        await new Promise((r) => setTimeout(r, 120));
        await window.fakeSet(path, s);
        window.writing = false;
        for (const f of ears) f(snap(JSON.parse(s), meta(false)));
      },
    });
    window.fakeNews = (x) => ears.forEach((f) => f(snap(x, meta(false))));
    window.claude = { use: async (n) => (n === 'db' ? { doc } : n === 'user' ? { id: async () => 'u_1' } : null) };
  });
};
const kept = () => place.doc && { artist: place.doc.artist, fans: place.doc.fans, shows: Object.keys(place.doc.gigs).length };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// The first device: a new tour, one evening played.
let one = await open({ before: host });
let t = onTour(one);
await one.page.click('#on-tour');
await t.view('new', 'without a tour it begins with a new one');
same('nothing is written before there is a tour', place.writes, 0);
await one.page.fill('#tour-name', 'Kept Safe');
await one.page.click('#tour-begin');
await t.view('dates');
await pause(400);
same('a new tour is kept', kept(), { artist: 'Kept Safe', fans: 40, shows: 0 });
ok('in a place of its own for this person', place.path === 'data/users/u_1/tour', place.path);
await one.app(() => {
  Object.assign(window.tour.s, { fans: 5000, money: 90000 });
  for (const id of ['c1', 'c2', 'c3']) window.tour.s.gigs[id] = { plays: 1, stars: 4, score: 9000, crowd: 200 };
  for (let i = 0; i < 5; i++) window.tour.save();
});
await pause(700);
same('and so is everything after that', kept(), { artist: 'Kept Safe', fans: 5000, shows: 3 });
ok('a burst of changes takes two writes', place.writes === 3, `${place.writes} in all`);
await one.browser.close();

// The second device knows nothing yet, and the answer takes a while.
let answer;
place.answer = new Promise((r) => (answer = r));
one = await open({ before: host });
t = onTour(one);
await one.page.click('#on-tour');
await one.until('another device looks for the tour', () => /Looking for your tour/.test(document.getElementById('tour').textContent), null, 3000);
answer();
await t.view('dates', 'and goes on with it');
same('with everything in it', (await t.state()).fans, 5000);
const before = place.writes;
await one.app(() => window.fakeNews({ ...structuredClone(window.tour.s), fans: 6500, saved: Date.now() + 1000, gigs: { ...window.tour.s.gigs, t1: { plays: 1, stars: 5, score: 1, crowd: 1 } } }));
await one.until('news from the first device arrives while it is open', () => window.tour.s.fans === 6500 && window.tour.view === 'dates');
await one.app(() => window.fakeNews({ ...structuredClone(window.tour.s), fans: 70, saved: Date.now() + 9000, gigs: {} }));
ok('something older changes nothing', (await t.state()).fans === 6500);
await pause(400);
ok('and reading writes nothing', place.writes === before, `${place.writes - before} writes`);
await one.browser.close();

// A third time the start page already knows.
one = await open({ before: host });
await one.until('the start page says so when it knows in time', () => document.getElementById('on-tour').textContent === 'Continue the tour');
await one.browser.close();

// The answer never comes: a new tour begins, but what may lie there is not touched.
place.answer = new Promise(() => {});
const safe = JSON.stringify(place.doc);
one = await open({ before: host });
t = onTour(one);
await one.page.click('#on-tour');
await t.view('new', 'without an answer the evening goes on');
await one.page.click('#tour-begin');
await t.view('dates');
await pause(500);
same('and nothing is overwritten unseen', JSON.stringify(place.doc), safe);
await one.app((s) => window.fakeNews(JSON.parse(s)), safe);
await one.until('a late answer brings the old tour back', () => window.tour.s.fans === 5000 && window.tour.view === 'dates');
await one.finish();
