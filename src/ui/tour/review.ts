import type { Track } from '../../library/library';
import type { Result } from '../../game/judge';
import { GIGS, cityOf, mostStars, totalStars, WISHES, type Evening, type Gig, type TourState } from '../../game/tour';
import { h, icon, plural } from '../dom';
import { ahead } from './board';
import { cash, dateOf, fit, list, num, runUp } from './bits';
import { starRow } from './stars';

export interface Played {
  track: Track;
  result: Result;
  /** Better than ever with this song. */
  best: boolean;
}

const hits = (r: Result) => r.perfect + r.great + r.good;
const facts = (r: Result) => `${num(hits(r))} of ${num(r.total)} hit, ${num(r.best)} in a row at best`;

/** After a song: how it went, while the crowd is still cheering. */
export function songCard(p: Played, opt: { before?: Played[]; next: Track | null; go: () => void; label: string; tip: HTMLElement | null; other?: { label: string; run: () => void } }): HTMLElement {
  const r = starRow(innerWidth < 560 ? 48 : 60);
  const el = h(
    'section',
    { class: 'song-card', 'aria-label': `${p.track.title}: ${p.result.stars} of 5 stars`, tabindex: '-1' },
    h('h2', { dir: 'auto' }, p.track.title),
    r.el,
    h('p', { class: 'points' }, `${num(p.result.score)} points`, p.best ? h('b', null, 'Your best yet') : null),
    h('p', null, `${facts(p.result)}.`),
    opt.before?.length ? h('ul', { class: 'earlier', 'aria-label': 'Earlier tonight' }, opt.before.map((q) => { const s = starRow(18); s.set(q.result.stars); return h('li', null, h('span', { dir: 'auto' }, q.track.title), s.el); })) : null,
    opt.tip,
    h('div', { class: 'go' },
      h('button', { type: 'button', class: 'big', id: 'go-on', onclick: opt.go }, opt.label),
      opt.other ? h('button', { type: 'button', class: 'big quiet', id: 'go-back', onclick: opt.other.run }, opt.other.label) : null),
    opt.next ? h('p', { class: 'up-next' }, 'Next: ', h('b', { dir: 'auto' }, opt.next.title)) : null,
  );
  // The stars come in one after another.
  const t0 = performance.now();
  const f = () => {
    const k = Math.min(1, Math.max(0, (performance.now() - t0 - 250) / (170 * Math.max(1, p.result.stars))));
    r.set(p.result.stars * k);
    if (k < 1) requestAnimationFrame(f);
  };
  f();
  return el;
}

function headline(s: TourState, g: Gig, e: Evening): string {
  const roof = g.site === 'club' || g.site === 'theatre' || g.site === 'arena';
  const me = s.artist;
  const at = g.venue.startsWith('The ') ? g.venue : roof || g.site === 'festival' ? g.venue : `the ${g.venue}`;
  if (e.stars >= 4.5) return roof ? `${me} blows the roof off ${at}` : `${me} lights up the sky over ${cityOf(s, g)}`;
  if (e.stars >= 3.5) return `${cityOf(s, g)} cannot get enough of ${me}`;
  if (e.stars >= 2.5) return `${me} gives ${cityOf(s, g)} a night to remember`;
  if (e.stars >= 1.5) return `${me} finds the beat, most of the time`;
  if (e.stars >= 0.5) return 'Nice lights, shame about the timing';
  return `${me} loses the crowd`;
}

/** The morning after, in the local paper. */
export function review(s: TourState, g: Gig, e: Evening, set: Played[], buttons: HTMLElement, tip: HTMLElement | null): HTMLElement {
  const big = starRow(38);
  big.set(e.stars);
  const top = [...set].sort((a, b) => b.result.best - a.result.best)[0];
  const love = [...set].sort((a, b) => b.result.share - a.result.share)[0];
  const boiled = set.reduce((q, p) => q + p.result.showtimes, 0);
  const wish = g.wish ? WISHES[g.wish].text : '';
  const fans = h('dd', null);
  const money = h('dd', null);
  const points = h('dd', null);
  const el = h(
    'section',
    { class: 'news', 'aria-label': 'Review', tabindex: '-1' },
    h('div', { class: 'scroll' },
    h('header', null, h('span', { dir: 'auto' }, `${cityOf(s, g)} Morning Post`), h('span', null, dateOf(s.since, g.day + 1))),
    h('h1', { dir: 'auto' }, headline(s, g, e)),
    h('div', { class: 'verdict' }, big.el, h('p', null, e.full ? `Every one of the ${num(g.places)} places was taken.` : `${num(e.people)} people came to ${g.venue}, and ${num(g.places - e.people)} places stayed empty.`)),
    h('div', { class: 'story' },
      h('p', null,
        `The high point: ${num(top.result.best)} hits in a row in “${top.track.title}”. `,
        set.length > 1 && love.track !== top.track ? `The song of the night was “${love.track.title}”. ` : '',
        boiled ? `The crowd boiled over ${boiled === 1 ? 'once' : boiled === 2 ? 'twice' : `${boiled} times`}. ` : 'The crowd never quite boiled over. ',
        wish ? (e.wish ? `They had hoped for ${wish}, and they got it.` : `They had hoped for ${wish}, and went home without it.`) : ''),
      set.length > 1 ? h('table', null, h('tbody', null, set.map((p) => { const r = starRow(16); r.set(p.result.stars); return h('tr', null, h('td', { dir: 'auto' }, p.track.title), h('td', null, r.el), h('td', null, num(p.result.score))); }))) : null,
    ),
    h('dl', null,
      h('div', null, h('dt', null, 'New fans'), fans),
      h('div', null, h('dt', null, 'Earned'), money),
      h('div', null, h('dt', null, e.record && e.again ? 'Points, a new record' : 'Points'), points)),
    e.opened.length ? h('p', { class: 'open' }, `${list(e.opened.map((q) => (q.full ? 'the National Stadium' : cityOf(s, q))))} ${e.opened.length > 1 ? 'want' : 'wants'} to book you.`.replace(/^the/, 'The')) : h('p', { class: 'ahead' }, ahead(s)),
    tip,
    buttons),
  );
  runUp(fans, 0, e.fans, (n) => `+${num(n)}`, 1300, 500);
  runUp(money, 0, e.money, cash, 1300, 700);
  runUp(points, 0, e.score, num, 1300, 300);
  return el;
}

/** The end of the road: names over fireworks. */
export function credits(s: TourState, songs: { track: Track; plays: number }[], out: () => void): HTMLElement {
  const shows = Object.values(s.gigs).reduce((q, g) => q + g.plays, 0);
  const many = Object.values(s.songs).reduce((q, g) => q + g.plays, 0);
  const points = Object.values(s.gigs).reduce((q, g) => q + g.score, 0);
  const roll = h(
    'div',
    { class: 'roll' },
    h('h1', { class: 'fit', dir: 'auto', style: fit(s.artist, Math.min(900, innerWidth * 0.86), Math.min(230, innerHeight * 0.34)) }, s.artist),
    h('p', { class: 'say' }, `${num(GIGS[GIGS.length - 1].places)} people, and not one empty place.`),
    h('h2', null, 'The tour'),
    h('ul', null, GIGS.filter((g) => s.gigs[g.id]).map((g) => { const r = starRow(20); r.set(s.gigs[g.id].stars); return h('li', null, h('span', { dir: 'auto' }, `${cityOf(s, g)}, ${g.venue}`), r.el); })),
    h('h2', null, 'The songs'),
    h('ul', null, songs.map((q) => h('li', null, h('span', { dir: 'auto' }, [q.track.title, q.track.artist].filter(Boolean).join(', ')), h('span', null, q.plays === 1 ? 'once' : `${q.plays} times`)))),
    h('p', { class: 'say' }, `${plural(shows, 'show')}, ${plural(many, 'song')}, ${num(points)} points and ${totalStars(s)} of ${mostStars} stars.`),
    h('p', { class: 'thanks' }, 'Thank you for playing.'),
  );
  return h('section', { class: 'credits', 'aria-label': 'The end' }, h('div', { class: 'reel' }, roll), h('button', { type: 'button', class: 'soft', id: 'credits-out', onclick: out }, icon('back', 20), 'Back to the tour'));
}
