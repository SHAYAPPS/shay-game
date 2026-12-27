import type { Track } from '../../library/library';
import type { Level } from '../../game/chart';
import { ACTS, cityOf, FINAL, GIGS, isOpen, mostStars, needs, nextGig, totalStars, turnout, WISHES, type Gig, type TourState } from '../../game/tour';
import { h, icon } from '../dom';
import { dateOf, fit, list, num } from './bits';
import { starRow } from './stars';

export const LEVELS: [Level, string, string][] = [
  ['easy', 'Easy', 'Fewer notes, and a miss costs little.'],
  ['normal', 'Normal', 'Two hands on the beat. A few more people become fans.'],
  ['hard', 'Hard', 'Fast rhythms. Every show brings a quarter more fans and money.'],
];

/** The tour poster: every date, and how it went. */
export function poster(s: TourState, chosen: Gig, pick: (g: Gig) => void): HTMLElement {
  const next = nextGig(s);
  const rows = ACTS.map((a, i) => {
    const gigs = GIGS.filter((g) => g.act === i);
    if (s.fans < a.fans)
      return h('li', { class: 'later' }, h('h3', null, a.name), h('p', { class: 'towns', dir: 'auto' }, gigs.map((g) => cityOf(s, g)).join(', ')), h('p', null, `They will book you when you have ${num(a.fans)} fans.`));
    return h(
      'li',
      null,
      h('h3', null, a.name),
      h('ol', null, gigs.map((g) => {
        const was = s.gigs[g.id];
        const open = isOpen(s, g);
        const row = starRow(17);
        row.set(was?.stars ?? 0);
        const state = was ? row.el : h('span', { class: 'state' }, g === next ? 'Next' : open ? 'Open' : h('span', null, icon('lock', 17), `${num(needs(g))} fans`));
        return h('li', null, h('button', { type: 'button', class: `date${g === next ? ' next' : ''}${open ? '' : ' shut'}`, id: `gig-${g.id}`, 'aria-pressed': String(g === chosen), onclick: () => pick(g) },
          h('time', null, dateOf(s.since, g.day)), h('b', { dir: 'auto' }, cityOf(s, g)), h('i', null, g.venue), state));
      })),
    );
  });
  const stars = totalStars(s);
  return h(
    'section',
    { class: 'paper poster', 'aria-label': 'Tour dates', tabindex: '-1' },
    h('div', { class: 'scroll' },
      h('h1', { class: 'fit', dir: 'auto', style: fit(s.artist, 346, 112) }, s.artist),
      h('p', { class: 'route' }, stars ? `${stars} of ${mostStars} stars` : 'From the cellar to the stadium'),
      h('ol', { class: 'acts' }, rows)),
  );
}

export interface Tonight {
  songs: Track[];
  /** The wish is granted by this song. */
  granted: Track | null;
  cover: (t: Track) => string;
  /** Will the first one run into the second on the beat? */
  blends: (a: Track, b: Track) => boolean;
  best: (t: Track) => number;
  swap: (i: number, from: HTMLElement) => void;
  level: (l: Level) => void;
  start: () => void;
  back: () => void;
}
/** Everything about the chosen date, over the empty venue. */
export function tonight(s: TourState, g: Gig, o: Tonight): HTMLElement {
  const open = isOpen(s, g);
  const was = s.gigs[g.id];
  const people = turnout(s, g);
  const wish = g.wish ? WISHES[g.wish].text : '';
  const n = g.songs;
  const crowd = g === FINAL ? `All ${num(g.places)} places are sold.` : people >= g.places ? `Sold out: ${num(g.places)} people.` : `${num(people)} people are coming. There is room for ${num(g.places)}.`;
  return h(
    'section',
    { class: `tonight${open && n > 2 ? ' long' : ''}`, 'aria-label': 'The show', tabindex: '-1' },
    h('button', { type: 'button', class: 'ic to-dates', 'aria-label': 'Back to the dates', onclick: o.back }, icon('back', 26)),
    h('p', { class: 'when' }, `${dateOf(s.since, g.day)}, ${g.venue}`),
    h('h2', { class: 'fit', dir: 'auto', style: fit(cityOf(s, g), 420, 124, 52) }, cityOf(s, g)),
    open
      ? [
          h('p', { class: 'crowd' }, crowd),
          wish ? h('p', { class: 'wish' }, `They hope for ${wish}. `, o.granted ? h('b', null, icon('check', 18), `“${o.granted.title}” it is.`) : 'That would bring 25% more new fans.') : null,
          h('h3', null, n > 1 ? 'Your set' : 'Your song'),
          h('ol', { class: 'set' }, o.songs.map((t, i) => {
            const r = starRow(15);
            r.set(o.best(t));
            const next = o.songs[i + 1];
            return h('li', { class: next ? 'joined' : null }, h('button', { type: 'button', id: `set-song-${i}`, 'aria-label': `${t.title}. Choose another song`, onclick: (e: Event) => o.swap(i, e.currentTarget as HTMLElement) },
              h('img', { src: o.cover(t), alt: '', width: '48', height: '48' }), h('span', null, h('b', { dir: 'auto' }, t.title), h('i', { dir: 'auto' }, t.artist || 'Unknown artist')), o.best(t) ? r.el : null, h('em', null, 'Change')),
              next ? h('p', { class: 'join' }, o.blends(t, next) ? 'blends into' : 'cuts to') : null);
          })),
          h('div', { class: 'levels', role: 'radiogroup', 'aria-label': 'How hard' }, LEVELS.map(([l, name]) => h('button', { type: 'button', role: 'radio', id: `level-${l}`, 'aria-checked': String(s.level === l), onclick: () => o.level(l) }, name))),
          h('p', { class: 'how' }, LEVELS.find((q) => q[0] === s.level)![2]),
          h('button', { type: 'button', class: 'big', id: 'play-gig', onclick: o.start }, was ? 'Play it again' : 'Start the show'),
          was ? h('p', { class: 'how' }, 'Most people here know you already, so a second show brings half as many new fans.') : null,
        ]
      : h('p', { class: 'crowd' }, g === FINAL ? `${num(g.places)} places. They will open the gates when you have as many fans: ${num(g.places - s.fans)} to go.` : `Nobody books you here yet. ${num(needs(g) - s.fans)} more fans are needed.`),
  );
}

/** What stands between now and the next big thing. */
export function ahead(s: TourState): string {
  const shut = GIGS.find((g) => !isOpen(s, g));
  if (!shut) return s.done ? 'Every door is open.' : 'The stadium is sold out. They are waiting for you.';
  const left = num(needs(shut) - s.fans);
  if (shut.full) return `${left} more fans fill the National Stadium.`;
  return `${left} more fans and ${ACTS[shut.act].name.toLowerCase()} will book you: ${list(GIGS.filter((g) => g.act === shut.act && !g.full).map((g) => cityOf(s, g)))}.`;
}
