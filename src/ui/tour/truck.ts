import { SHOP, type Gear } from '../../game/gear';
import { ACTS, actOf, type TourState } from '../../game/tour';
import { BUTTONS } from './hud';
import { h, icon } from '../dom';
import { cash, list } from './bits';

/** A name in the middle of a sentence. */
export const lowly = (n: string) => n.replace(/^[A-Z](?=[a-z-])/, (c) => c.toLowerCase());
const pc = (v: number) => `${Math.round(v * 100)}%`;
function worth(g: Gear): string {
  if (g.money) return `Earns ${pc(g.money)} more`;
  if (g.draw) return `${pc(g.draw)} more people at the door`;
  return g.fans ? `${pc(g.fans)} more new fans` : '';
}

/** Everything the crew can load, by the size of the places you play. */
export function truck(s: TourState, buy: (g: Gear, from: HTMLElement) => void): HTMLElement {
  const act = actOf(s);
  return h(
    'section',
    { class: 'truck', 'aria-label': 'The truck', tabindex: '-1' },
    h('h2', null, 'The truck'),
    h('p', { class: 'route' }, s.gear.length ? `${s.gear.length} of ${SHOP.length} things on board. They come along to every show.` : 'Empty, apart from a few old lamps. What you buy comes along to every show.'),
    // The newest things first; what comes next is only a promise.
    ACTS.map((a, i) => ({ a, i, all: SHOP.filter((g) => g.act === i) })).filter((q) => q.i <= act).reverse().map(({ a, i, all }) => {
      return h('div', null, h('h3', null, i ? `For ${a.name.toLowerCase()} and up` : 'For every stage'), h('ul', null, all.map((g) => {
        const own = s.gear.includes(g.id);
        const can = s.money >= g.price;
        const b = own
          ? h('span', { class: 'own' }, icon('check', 18), 'On board')
          : h('button', { type: 'button', class: 'buy', id: `buy-${g.id}`, disabled: !can, 'aria-label': `Buy ${g.name} for ${cash(g.price)}`, onclick: (e: Event) => buy(g, e.currentTarget as HTMLElement) }, cash(g.price));
        return h('li', { class: own ? 'has' : can ? '' : 'poor' },
          h('div', null, h('b', null, g.lane !== undefined ? h('span', { class: 'led', style: { '--led': BUTTONS[g.lane].led } }) : null, g.name), h('p', null, g.what), h('small', null, worth(g), !own && !can ? `, ${cash(g.price - s.money)} short` : '')),
          b);
      })));
    }),
    ACTS[act + 1] ? h('p', { class: 'more' }, `More when you play ${ACTS[act + 1].name.toLowerCase()}: ${list(SHOP.filter((g) => g.act === act + 1).map((g) => lowly(g.name)))}.`) : null,
  );
}
