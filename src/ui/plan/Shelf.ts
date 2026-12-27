import type { Item } from '../../show/catalogue';
import { OWN_TINT, WORDS } from '../../show/catalogue';
import { picks } from '../../show/direct';
import { MOMENTS, momentsFor, room } from '../../show/moments';
import type { Clip } from '../../show/own';
import { h } from '../dom';
import type { Book } from './book';
import type { Load } from './carry';
import { coarse } from './help';
import { crewLoad, itemLoad, momentLoad, pickLoad, shelfOf } from './loads';
import type { Tryout } from './tryout';
import { advice, barText, spanText } from './words';

type Tab = 'part' | 'moments' | 'look' | 'tint' | 'laser' | 'flash' | 'fx' | 'wall';
/** With a shorter name for where there is little room. */
const TABS: [Tab, string, string?][] = [
  ['part', 'For this part', 'This part'],
  ['moments', 'Moments'],
  ['look', 'Lights'],
  ['tint', 'Colours'],
  ['laser', 'Lasers'],
  ['flash', 'Flashes'],
  ['fx', 'Fire and confetti', 'Fire'],
  ['wall', 'Screens'],
];

/** Stands beside the tabs while nothing is pointed at. */
const HOW = `Drag a card onto the song, or ${coarse() ? 'tap' : 'click'} to put it at the playhead`;

export interface Shelves {
  /** Clicked, tapped or Enter: put it in. */
  put(load: Load): void;
  /** A pointer has gone down on it. */
  grab(e: PointerEvent, card: HTMLElement, load: Load): void;
  /** Colours to start from when somebody mixes their own. */
  colours(): [string, string, string];
}

/** Everything ready-made, in drawers. The first one holds what the crew would take for the part that is on now. */
export class Shelf {
  readonly el: HTMLElement;
  private readonly tabs = h('div', { class: 'plan-tabs', role: 'tablist', 'aria-label': 'Shelf' });
  private readonly cards = h('div', { class: 'plan-cards', id: 'plan-cards', role: 'tabpanel', 'aria-description': 'The arrow keys go from card to card, Enter puts one into your show' });
  /** What the thing under the pointer does. */
  private readonly hint = h('p', { class: 'plan-hint', 'aria-hidden': 'true' }, HOW);
  private readonly buttons = new Map<Tab, HTMLButtonElement>();
  private readonly loads = new WeakMap<Element, Load>();
  /** Drawers that do not depend on the song stay as they are. */
  private readonly full = new Map<Tab, HTMLElement[]>();
  private tab: Tab = 'part';
  private book: Book | null = null;
  private part = '';
  private over: Element | null = null;
  /** Something is being carried from here. */
  private held = false;
  /** When a pointer has last moved over the cards. */
  private busy = -1e9;
  private t = 0;

  constructor(private readonly tryout: Tryout, private readonly ask: Shelves) {
    for (const [id, name, brief] of TABS) {
      const b = h('button', { type: 'button', class: 'plan-tab', id: `plan-tab-${id}`, role: 'tab', 'aria-label': name, 'aria-controls': 'plan-cards', onclick: () => this.open(id) }, brief ? [h('span', { class: 'long' }, name), h('span', { class: 'brief' }, brief)] : name);
      this.buttons.set(id, b);
      this.tabs.append(b);
    }
    this.tabs.addEventListener('keydown', (e) => {
      const list = TABS.map((q) => q[0]);
      const i = list.indexOf(this.tab);
      const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      const tab = list[(to + list.length) % list.length];
      this.open(tab);
      this.buttons.get(tab)!.focus();
    });
    this.el = h('section', { class: 'plan-shelf', 'aria-label': 'Shelf' }, h('div', { class: 'plan-top' }, this.tabs, this.hint), this.cards);

    const { cards } = this;
    const card = (e: Event) => (e.target as Element).closest<HTMLElement>('.card');
    cards.addEventListener('click', (e) => {
      const load = this.load(card(e));
      if (load) ask.put(load);
    });
    cards.addEventListener('pointerdown', (e) => {
      const c = card(e);
      const load = this.load(c);
      if (c && load) ask.grab(e, c, load);
    });
    cards.addEventListener('contextmenu', (e) => e.preventDefault());
    cards.addEventListener('dragstart', (e) => e.preventDefault());
    // Pointing at a card tries it out on stage.
    cards.addEventListener('pointerover', (e) => e.pointerType === 'mouse' && !e.buttons && this.point(card(e)));
    cards.addEventListener('pointerleave', () => {
      this.point(null);
      this.busy = -1e9;
    });
    cards.addEventListener('pointermove', () => (this.busy = performance.now()));
    cards.addEventListener('focusin', (e) => {
      const c = card(e);
      if (!c) return;
      this.stop(c);
      if (c.matches(':focus-visible')) this.point(c);
    });
    cards.addEventListener('focusout', () => this.point(null));
    cards.addEventListener('wheel', (e) => {
      if (this.side || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      cards.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 18 : 1);
    }, { passive: false });
    // The arrows go from card to card.
    cards.addEventListener('keydown', (e) => {
      const all = [...cards.querySelectorAll<HTMLElement>('.card')];
      const i = all.indexOf(document.activeElement as HTMLElement);
      if (i < 0) return;
      const wide = all.filter((c) => c.offsetTop === all[0].offsetTop).length;
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: this.side ? i + wide : i + 1, ArrowUp: this.side ? i - wide : i - 1, Home: 0, End: all.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      all[Math.max(0, Math.min(all.length - 1, to))].focus();
    });
  }
  /** The tab key stops at one card only; from there the arrows go to the others. */
  private stop(at: Element | null) {
    for (const c of this.cards.querySelectorAll<HTMLElement>('.card')) c.tabIndex = c === at ? 0 : -1;
  }
  private load(card: Element | null) {
    return card ? this.loads.get(card) : undefined;
  }
  /** The shelf stands beside the timeline and scrolls from top to bottom. */
  get side() {
    return getComputedStyle(this.cards).getPropertyValue('--side').trim() === '1';
  }

  private point(card: Element | null) {
    if (card === this.over) return;
    this.over = card;
    const load = this.load(card);
    if (load) load.show();
    else this.tryout.clear();
    this.hint.textContent = load?.note ?? HOW;
    // Without a place for the note beside the tabs it comes as a tooltip.
    if (card instanceof HTMLElement) card.title = this.side ? (load?.note ?? '') : '';
  }
  /** Whatever is being tried out has been taken away by somebody else. */
  forget() {
    this.over = null;
    this.hint.textContent = HOW;
  }

  enter(book: Book) {
    this.book = book;
    this.part = '';
    this.full.clear();
    this.open(this.tab);
  }
  open(tab: Tab) {
    this.point(null);
    this.tab = tab;
    for (const [id, b] of this.buttons) {
      b.setAttribute('aria-selected', String(id === tab));
      b.tabIndex = id === tab ? 0 : -1;
    }
    this.cards.setAttribute('aria-labelledby', `plan-tab-${tab}`);
    this.buttons.get(tab)!.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    this.part = '';
    // The song may be in another part than the last time, and then other scenes come first.
    this.full.delete('moments');
    this.fill();
  }
  private fill() {
    const { book, tab } = this;
    if (!book) return;
    let list = this.full.get(tab);
    if (!list) {
      list = tab === 'part' ? this.forPart(book) : tab === 'moments' ? this.moments(book) : this.drawer(book, tab);
      if (tab !== 'part') this.full.set(tab, list);
    }
    this.cards.replaceChildren(...list);
    this.stop(this.cards.querySelector('.card'));
    this.cards.scrollLeft = this.cards.scrollTop = 0;
    this.cards.classList.toggle('advice', tab === 'part');
  }

  /** `place` says where the crew would put it, in long and in short. */
  private card(load: Load, [place, brief]: [string, string] = ['', '']) {
    const b = h('button', { type: 'button', class: 'card', style: { '--led': load.led }, 'aria-label': `${load.name}. ${place ? `${place}. ` : ''}${load.note}` },
      h('span', { class: 'shot' }, load.face(), place ? h('em', null, h('span', { class: 'long' }, place), h('span', { class: 'brief' }, brief)) : null),
      h('b', { dir: 'auto' }, load.name),
    );
    this.loads.set(b, load);
    return b;
  }
  /** A strip of tape that says what follows. */
  private strip(text: string, led: string) {
    return h('span', { class: 'kind', style: { '--led': led } }, h('span', null, text));
  }
  private drawer(book: Book, tab: Tab): HTMLElement[] {
    const test: Partial<Record<Tab, (i: Item) => boolean>> = {
      look: (i) => i.row === 'look', tint: (i) => i.row === 'tint', laser: (i) => i.shelf === 'Lasers', flash: (i) => i.shelf === 'Flashes', fx: (i) => i.row === 'fx', wall: (i) => i.row === 'wall',
    };
    const out: HTMLElement[] = [];
    let shelf = '';
    for (const i of shelfOf(test[tab]!)) {
      // Lights are many: a strip of tape says which kind follows.
      if (tab === 'look' && i.shelf !== shelf) out.push(this.strip((shelf = i.shelf), i.led));
      out.push(this.card(itemLoad(i, book, this.tryout)));
    }
    if (tab === 'tint') {
      const own: Item = { row: 'tint', what: OWN_TINT, name: 'Mix your own', note: 'Three colours of your choice', shelf: 'Colours', bars: 8, led: '#ffffff' };
      const mix: Partial<Clip> = { c: this.ask.colours() };
      out.unshift(this.card({ ...itemLoad(own, book, this.tryout, mix), name: own.name, note: own.note }));
    }
    return out;
  }
  private moments(book: Book): HTMLElement[] {
    const s = book.grid.section(this.t);
    // Those that suit this part come first.
    const list = s ? [...momentsFor(s.kind), ...MOMENTS.filter((m) => !m.kinds.includes(s.kind))] : MOMENTS;
    return list.map((m) => this.card(momentLoad(m, book, this.tryout, s?.start ?? 0, false)));
  }
  private forPart(book: Book): HTMLElement[] {
    const { grid } = book;
    const s = grid.section(this.t);
    const say = advice(grid, this.t);
    if (!s || !say) return [];
    const note = h('div', { class: 'crew' }, h('div', null, h('b', null, say.title), h('i', null, say.where), h('p', null, say.text)));
    const place = (c: { t: number; end: number }): [string, string] => {
      const text = c.end - c.t > grid.barLen * 1.5 ? spanText(grid, c) : barText(grid, c.t);
      return [text, text.replace(/, beat.*/, '').replace(/Bars (\d+) to /, '$1–')];
    };
    const list = picks(grid, book.recommended, this.t).filter((p) => p.item.what !== WORDS);
    const some = (first: boolean) => list.filter((p) => p.first === first).map((p) => this.card(pickLoad(p, book, this.tryout), place(p.clip)));
    const scenes = momentsFor(s.kind).map((m) => this.card(momentLoad(m, book, this.tryout, s.start, true), place({ t: s.start, end: room(grid, m, s.start) })));
    const ours = some(true);
    if (ours.length > 1) ours.unshift(this.card(crewLoad(book, this.tryout, s.start, s.end), place({ t: s.start, end: s.end })));
    const groups: [string, string, HTMLElement[]][] = [['Our picks', '#ffe14a', ours], ['Scenes', '#f6f4ef', scenes], ['Also good', '#a9a49a', some(false)]];
    return [note, ...groups.flatMap(([name, led, cards]) => (cards.length ? [this.strip(name, led), ...cards] : []))];
  }

  /** Once a frame: when the song comes to another part, the advice changes with it. */
  tick(t: number) {
    // On the first beat of a part it is that part that counts, also when the clock is a hair early.
    this.t = t + 0.03;
    this.advise();
  }
  private advise() {
    const { book } = this;
    if (!book || this.held || (this.tab !== 'part' && this.tab !== 'moments')) return;
    // Nothing may move away under a hand that is choosing, or from under the keyboard.
    const a = document.activeElement;
    if (performance.now() - this.busy < 4000 || (a && this.cards.contains(a) && a.matches(':focus-visible'))) return;
    const s = book.grid.section(this.t);
    const key = `${s?.start} ${this.tab} ${this.tab === 'part' ? (book.recommended[0]?.what ?? '') + book.recommended.length : ''}`;
    if (key === this.part) return;
    const first = !this.part;
    this.part = key;
    if (first && this.cards.childElementCount) return;
    this.full.delete('moments');
    this.fill();
  }
  /** Keep everything where it is while something is carried from here. */
  hold(yes: boolean) {
    this.held = yes;
    if (!yes) this.forget();
  }
}
