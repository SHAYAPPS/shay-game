import './plan.css';
import { clamp } from '../../core/math';
import { alone, OWN_TINT, WORDS, type Item } from '../../show/catalogue';
import { accept } from '../../show/direct';
import { change, fit, nextId, onAt, put, without, type Clip, type Grid } from '../../show/own';
import { h, icon } from '../dom';
import { CAMS } from '../Interface';
import { openMenu, type Item as Choice } from '../menu';
import type { Frame, Room } from '../studio/room';
import { SECTION } from '../timeline';
import { Board } from './Board';
import { Book } from './book';
import { Carry, type Load } from './carry';
import { tool } from './glyphs';
import { carryTo, Hands, isBang } from './hands';
import { coarse, MOD, showHelp } from './help';
import { hexes, Inspector } from './Inspector';
import { Overview, painter } from './Overview';
import { Shelf } from './Shelf';
import { Tryout } from './tryout';
import { barText, spanText } from './words';

/** Settings that are not there any more must not be kept as empty places. */
const clean = (c: Clip): Clip => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) as unknown as Clip;

/** A phone held upright; the style sheet asks the same. */
const UPRIGHT = '(max-width: 599px) and (max-aspect-ratio: 1/1)';

/** Where the lights of a song are planned: the song from left to right, and a shelf full of ready-made things to put on it. */
export class Plan implements Room {
  readonly name = 'plan';
  readonly body: HTMLElement;
  readonly tools: HTMLElement;
  book: Book | null = null;
  readonly board = new Board();
  private readonly over: Overview;
  private readonly shelf: Shelf;
  private readonly clip: Inspector;
  private readonly carry: Carry;
  private readonly hands: Hands;
  private readonly tryout: Tryout;
  private picked = new Set<number>();
  private hints = true;
  /** Copied clips, and the song they are from: in another one they keep their beats, not their seconds. */
  private stash: { list: Clip[]; grid: Grid } | null = null;
  /** A message that offers to take back the last step. */
  private said: { gone(): void; about: Clip[] } | null = null;
  /** The keyboard goes back to a piece without selecting it again. */
  private quiet = false;
  /** Steps with the arrow keys belong together until something else happens. */
  private walk: { base: Clip[]; now: Clip[]; ids: number[]; by: number } | null = null;
  /** Another song is on its way to the stage; everything here still belongs to the last one. */
  private adrift = false;
  /** Where a finger holds the song right now, and where it was before. */
  private scrub: number | null = null;
  private before = 0;
  private sought = 0;
  private painted: unknown = null;

  private readonly bUndo = h('button', { type: 'button', class: 'ic', id: 'plan-undo', 'aria-label': 'Undo', title: `Undo (${MOD}Z)`, onclick: () => this.back() }, tool('undo'));
  private readonly bRedo = h('button', { type: 'button', class: 'ic', id: 'plan-redo', 'aria-label': 'Redo', title: `Redo (${MOD}Y)`, onclick: () => this.forth() }, tool('redo'));
  private readonly bHints = h('button', { type: 'button', class: 'ic toggle', id: 'plan-hints', 'aria-label': 'Show recommendations', title: 'Show what the crew recommends where nothing is planned', onclick: () => this.hint(!this.hints) }, tool('bulb'));
  private readonly bAll = h('button', { type: 'button', class: 'soft', id: 'plan-all', title: 'Take all recommendations into your show', onclick: () => this.takeAll() });
  private readonly bMore = h('button', { type: 'button', class: 'ic', id: 'plan-more', 'aria-label': 'More', 'aria-haspopup': 'menu', title: 'More', onclick: () => this.menu() }, icon('more'));
  private readonly bar = h('div', { class: 'plan-bar' });
  private readonly note = h('div', { class: 'plan-off', hidden: true }, h('span', null, 'The automatic show is on stage.'), h('button', { type: 'button', class: 'btn main', onclick: () => this.frame.show.useOwn(true) }, 'Play my show'));
  private readonly offer = h('div', { class: 'plan-offer', hidden: true });
  private readonly live = h('p', { class: 'sr', role: 'status' });

  constructor(private readonly frame: Frame) {
    const { show } = frame;
    const book = () => this.book;
    this.tryout = new Tryout(show, () => this.book?.clips ?? []);
    this.shelf = new Shelf(this.tryout, {
      put: (load) => this.carry.just || this.put(load),
      grab: (e, card, load) => this.carry.press(e, card, load, () => this.shelf.side),
      colours: () => {
        const c = this.book && onAt(this.book.clips, 'tint', show.position);
        return hexes(c?.what ?? show.world.runner.pal.name, c?.c);
      },
    });
    this.clip = new Inspector({
      change: (id, what, done) => this.set(id, what, done),
      replace: (item) => this.replace(item),
      duplicate: () => this.duplicate(),
      remove: () => this.remove(),
      close: () => this.done(),
      try: (item) => {
        const c = this.one;
        if (item && c) this.tryout.one({ ...c, what: item.what, c: undefined }, item.row === 'fx' ? 160 : 45);
        else this.tryout.clear();
      },
    });
    this.carry = new Carry(this.board, book, (load, fresh) => this.landed(load, fresh), (yes) => {
      this.shelf.hold(yes);
      if (!yes) this.tryout.clear();
    });
    this.hands = new Hands(this.board, book, {
      seek: (t, done) => this.seek(t, done),
      pick: (ids, how) => this.pick(how === 'toggle' ? (this.picked.has(ids[0]) ? [...this.picked].filter((q) => q !== ids[0]) : [...this.picked, ...ids]) : ids),
      tapped: (c, t) => this.visit(c, t),
      take: (idea) => this.take(idea),
      picked: () => this.picked,
      show: (idea) => (idea ? this.tryout.one(idea, 260) : this.tryout.clear()),
      menu: (id, x, y) => this.context(id, x, y),
      say: (text) => this.say(text),
    });
    this.over = new Overview((t, done) => {
      if (t !== null) this.board.centre(t);
      this.seek(t === null ? null : (this.book?.grid.snap(t, 'beat') ?? t), done);
    }, (t) => this.board.centre(t));
    this.board.onView = () => this.over.frame(...this.board.view);

    this.body = h('div', { class: 'plan' }, this.over.el, this.bar, this.board.el, this.shelf.el, this.clip.el, this.live);
    this.board.el.append(this.offer, this.note);
    this.hands.turn(this.body);
    // How much of the panel the header takes, so that all of it together is as high as it should be.
    new ResizeObserver(() => this.measure()).observe(this.body);
    this.tools = h('div', { class: 'plan-tools' });
    const narrow = matchMedia(UPRIGHT);
    const settle = () => {
      (narrow.matches ? this.bar : this.tools).append(this.bUndo, this.bRedo, this.bHints, this.bAll);
      this.board.zooms(narrow.matches ? this.bar : null);
      this.tools.append(this.bMore);
    };
    narrow.addEventListener('change', settle);
    settle();
    // What somebody is still typing counts before anything else is touched: a finger does not take the keyboard away by itself.
    for (const el of [this.body, this.tools]) el.addEventListener('pointerdown', (e) => this.clip.el.contains(e.target as Node) || this.clip.finish(), true);
    // The page may not come back: this has to be said before everything is written down.
    window.addEventListener('visibilitychange', () => this.clip.settle(), true);
    // A click should not leave the keyboard stuck on a button: space plays the song.
    for (const el of [this.body, this.tools]) el.addEventListener('click', (e) => {
      const a = document.activeElement;
      if (e.detail > 0 && a instanceof HTMLButtonElement && el.contains(a)) a.blur();
    });
    this.board.el.addEventListener('focusin', (e) => {
      const el = (e.target as Element).closest<HTMLElement>('.piece:not(.idea)');
      // Whoever comes with the keyboard selects by getting there.
      if (el?.matches(':focus-visible') && !this.quiet && !this.hands.busy && !this.picked.has(Number(el.dataset.id))) this.pick([Number(el.dataset.id)]);
    });
  }

  // ------------------------------------------------------------------ the room
  private measure() {
    if (this.body.isConnected) this.body.style.setProperty('--head', `${this.body.offsetTop}px`);
  }
  enter() {
    const { show } = this.frame;
    // Asking for these with :has() would make the browser look at the whole page again whenever a piece moves.
    document.body.classList.add('plan-open');
    this.measure();
    this.letGo();
    this.adrift = false;
    if (!this.book || this.book.id !== show.track!.id || this.book.map !== show.map) this.book = new Book(show, () => this.draw());
    const { book } = this;
    book.hints = this.hints;
    book.look();
    this.picked.clear();
    this.walk = null;
    this.painted = null;
    this.shelf.tick(show.position);
    this.shelf.enter(book);
    this.offerStart();
    this.board.open(book, show.position);
    book.light();
    this.draw();
  }
  leave() {
    this.clip.finish();
    this.letGo();
    this.pick([]);
    this.book?.close();
    document.body.classList.remove('plan-open', 'plan-chosen');
  }
  letGo() {
    this.clip.settle();
    this.hands.cancel();
    this.carry.cancel();
    this.over.cancel();
    this.tryout.clear();
    this.shelf.forget();
    this.scrub = null;
  }
  tick(dt: number) {
    const { show } = this.frame;
    if (!this.book) return;
    if (show.map !== this.book.map) {
      // The song has gone under the hand.
      if (!this.adrift) this.letGo();
      return void (this.adrift = true);
    }
    const t = this.scrub ?? show.position;
    this.hands.tick(dt);
    this.carry.follow(dt);
    this.board.tick(dt, t, show.phase === 'playing' && this.scrub === null, this.hands.busy || this.carry.busy || this.over.busy);
    this.over.tick(t);
    this.shelf.tick(t);
  }
  render() {
    const { book } = this;
    const { show } = this.frame;
    if (!book || show.map !== book.map) return;
    const news = book.look();
    // Numbers mean something else in a plan from another device.
    if (news === 'plan') {
      this.picked.clear();
      this.walk = null;
    }
    if (news || this.note.hidden === book.off) this.draw();
    if (this.painted !== show.plan) {
      this.painted = show.plan;
      this.board.tint = painter(show.plan);
      this.board.repaint();
      this.over.set(book.map, show.plan, book.clips);
    }
  }

  /** Something in the book has changed. */
  private draw() {
    const { book } = this;
    if (!book) return;
    if (this.said && this.said.about !== book.kept) {
      this.said.gone();
      this.said = null;
    }
    for (const id of this.picked) if (!book.clips.some((c) => c.id === id)) this.picked.delete(id);
    this.board.render(this.picked);
    if (!this.hands.busy && !this.carry.busy) this.board.sort();
    this.clip.show(book.clips.filter((c) => this.picked.has(c.id)), book);
    document.body.classList.toggle('plan-chosen', this.picked.size > 0);
    this.over.set(book.map, this.frame.show.plan, book.clips);
    // The rest does not change while something is in the hand.
    if (this.hands.busy || this.carry.busy) return;
    this.offer.hidden = book.begun;
    this.bUndo.disabled = !book.canUndo;
    this.bRedo.disabled = !book.canRedo;
    this.bHints.setAttribute('aria-pressed', String(this.hints));
    const n = book.begun && this.hints ? book.ideas.length : 0;
    this.bAll.hidden = !n;
    if (n) this.bAll.replaceChildren(`Use all ${n}`, h('span', { class: 'ideas' }, n === 1 ? ' idea' : ' ideas'));
    this.note.hidden = !book.off;
  }
  /** Tell what has happened to many things at once, for as long as it can be undone in one step. */
  private tell(text: string) {
    const book = this.book!;
    const run = () => {
      book.undo();
      this.say('Undone.');
    };
    const { gone } = this.frame.ui.toast(text, { label: 'Undo', run });
    this.said = { gone, about: book.kept };
  }
  private say(text: string) {
    this.live.textContent = this.live.textContent === text ? `${text}.` : text;
  }

  // ------------------------------------------------------------------ how to begin
  private offerStart() {
    const { book } = this;
    if (!book || book.begun) return;
    const choice = (name: string, note: string, main: boolean, run: () => void) => h('button', {
      type: 'button',
      class: main ? 'start main' : 'start',
      onclick: (e: MouseEvent) => {
        run();
        // Chosen with the keyboard: it goes on at the timeline.
        if (!e.detail) this.board.ruler.focus({ preventScroll: true });
      },
    }, h('b', null, name), h('span', null, note));
    this.offer.replaceChildren(
      choice('Start with the recommended show', 'Everything is laid out. Change what you like', true, () => {
        book.keep(accept([], book.recommended));
        this.say('The recommended show is laid out.');
      }),
      choice('Start empty', 'With the crew’s ideas as faint pieces', false, () => {
        book.begin();
        this.say('Your show is empty.');
      }),
    );
  }

  // ------------------------------------------------------------------ the song
  private seek(t: number | null, done: boolean) {
    const { show } = this.frame;
    // The song that was meant has gone.
    if (show.map !== this.book?.map) return void (this.scrub = null);
    const now = performance.now();
    if (this.scrub === null) this.before = show.position;
    const held = this.scrub !== null;
    this.scrub = done ? null : t;
    // Called off: while the music waits the stage has gone along, and goes back.
    if (t === null) return void (held && show.phase !== 'playing' && show.seek(this.before));
    // While it plays the music jumps only once, when the finger lets go.
    if (!done && (show.phase === 'playing' || now - this.sought < 90)) return;
    this.sought = now;
    show.seek(t);
  }
  /** Somebody looks at a clip: while the music waits, the stage shows it. */
  private visit(c: Clip, t = c.t) {
    const { show } = this.frame;
    if (show.phase === 'playing') return;
    const { position } = show;
    if (position < c.t - 0.01 || position > c.end - 0.02) this.seek(clamp(this.book!.grid.snap(t, 'beat'), c.t, Math.max(c.t, c.end - 0.05)), true);
    if (c.row === 'fx') this.tryout.fire(c);
  }

  // ------------------------------------------------------------------ putting things in
  /** Where something from the shelf goes when nobody says where. */
  private get here() {
    const { show } = this.frame;
    const { grid } = this.book!;
    return Math.min(grid.map.duration - 0.2, grid.snap(show.position, show.phase === 'playing' ? 'bar' : 'beat'));
  }
  private put(load: Load) {
    const { book } = this;
    if (!book) return;
    const { clips, fresh } = load.best ? load.best.lay(book.kept) : load.lay(book.kept, this.here);
    if (!fresh.length) return this.say(`${load.name} is there already.`);
    book.keep(clips);
    const first = clips.find((c) => c.id === fresh[0])!;
    this.board.stick(fresh);
    this.board.reveal(first.t, Math.max(...clips.filter((c) => fresh.includes(c.id)).map((c) => c.end)));
    this.say(`${load.name} is now at ${barText(book.grid, first.t).toLowerCase()}.`);
    if (first.what === WORDS || first.what === OWN_TINT) return this.edit(first);
    // Without a mouse nobody has seen it yet.
    if (coarse()) {
      load.show();
      setTimeout(() => this.carry.busy || this.tryout.clear(), first.row === 'fx' ? 300 : 1300);
    }
  }
  /** Let go over the timeline. */
  private landed(load: Load, fresh: number[]) {
    const { book } = this;
    if (!book) return;
    const list = book.kept.filter((c) => fresh.includes(c.id));
    this.pick(fresh);
    this.board.stick(fresh);
    this.visit(list[0]);
    this.say(`${load.name} is now at ${barText(book.grid, list[0].t).toLowerCase()}.`);
    if (list.length === 1 && list[0].what === WORDS) this.edit(list[0]);
  }
  /** Something that needs a word or a colour from the person first. */
  private edit(c: Clip) {
    this.pick([c.id]);
    this.clip.focus();
  }
  private take(idea: Clip) {
    const { book } = this;
    if (!book) return;
    this.tryout.clear();
    const keys = document.activeElement?.matches('.idea:focus-visible');
    const next = accept(book.kept, [idea]);
    const fresh = next.filter((c) => !book.kept.includes(c));
    book.keep(next);
    this.board.stick(fresh.map((c) => c.id));
    this.visit(fresh[0]);
    if (keys) this.to(this.board.piece(fresh[0].id)!.el);
    this.say(`${book.name(idea)} is now part of your show.`);
  }
  private takeAll() {
    const { book } = this;
    if (!book?.ideas.length) return;
    const n = book.ideas.length;
    book.keep(accept(book.kept, book.ideas));
    this.tell(`${n} recommendations taken in`);
  }
  private hint(on: boolean) {
    this.hints = on;
    if (!this.book) return;
    this.book.hints = on;
    this.draw();
  }

  // ------------------------------------------------------------------ what is selected
  private get chosen(): Clip[] {
    return this.book?.kept.filter((c) => this.picked.has(c.id)) ?? [];
  }
  private get one(): Clip | null {
    return this.picked.size === 1 ? (this.chosen[0] ?? null) : null;
  }
  private pick(ids: number[]) {
    if (ids.length === this.picked.size && ids.every((id) => this.picked.has(id))) return;
    this.clip.finish();
    this.picked = new Set(ids);
    this.walk = null;
    this.draw();
  }
  /** Nothing is selected any more; the keyboard goes back to where the piece lies. */
  private done() {
    const back = this.clip.el.contains(document.activeElement) ? this.board.piece([...this.picked][0]) : null;
    this.pick([]);
    if (back) this.to(back.el);
  }
  /** Give the keyboard to a piece without selecting it. */
  private to(el: HTMLElement) {
    this.quiet = true;
    el.focus({ preventScroll: true });
    this.quiet = false;
  }
  private set(id: number, what: Partial<Clip>, done: boolean) {
    const { book } = this;
    const was = book?.kept.find((c) => c.id === id);
    if (!book || !was) return;
    // Nothing new after all: then there is no step to take back either.
    if (done && Object.entries(what).every(([k, v]) => String(was[k as keyof Clip] ?? '') === String(v ?? ''))) return book.draft(null);
    const next = change(book.kept, id, what).map((c) => (c.id === id ? clean(c) : c));
    if (!done) return book.draft(next);
    book.keep(next);
    const c = next.find((q) => q.id === id);
    if (c?.row === 'fx' && this.frame.show.phase !== 'playing') this.tryout.fire(c);
  }
  private replace(item: Item) {
    this.clip.finish();
    const { book, one: c } = this;
    if (!book || !c) return;
    const to: Partial<Clip> = { what: item.what, c: undefined, text: undefined, every: undefined };
    // One bang is too short for something that goes on.
    if (c.row === 'fx' && !item.shot && c.end - c.t < book.grid.barLen * 0.9) to.end = fit(book.grid, without(book.kept, [c.id]), item, c.t);
    this.set(c.id, to, true);
    this.say(`${item.name} is there now.`);
    if (item.what === WORDS) this.clip.focus();
  }
  private remove() {
    const { book } = this;
    const list = this.chosen;
    if (!book || !list.length) return;
    // Whoever works with the keyboard goes on at the neighbour.
    const a = document.activeElement;
    const keys = a?.matches(':focus-visible') && (this.board.el.contains(a) || this.clip.el.contains(a));
    const row = book.kept.filter((c) => c.row === list[0].row).sort((p, q) => p.t - q.t);
    const left = row.filter((c) => !this.picked.has(c.id));
    const next = left.find((c) => c.t > list[0].t) ?? left.at(-1);
    book.keep(without(book.kept, list.map((c) => c.id)));
    this.pick([]);
    this.say(list.length === 1 ? `${book.name(list[0])} deleted.` : `${list.length} pieces deleted.`);
    if (keys) this.to((next && this.board.piece(next.id)?.el) ?? this.board.ruler);
  }
  /** Put copies in, the first of them at `t`. `from` is the song they were copied from. */
  private lay(list: Clip[], t: number, from: Grid) {
    const { book } = this;
    if (!book || !list.length) return;
    const { grid } = book;
    const by = grid.beat(t) - from.beat(Math.min(...list.map((c) => c.t)));
    let clips = book.kept;
    const fresh: number[] = [];
    for (const c of list) {
      const at = grid.time(from.beat(c.t) + by);
      const end = Math.min(grid.map.duration, isBang(from, c) ? at + c.end - c.t : grid.time(from.beat(c.end) + by));
      if (end - at < 0.05) continue;
      const id = nextId(clips);
      clips = put(clips, { ...c, id, t: at, end });
      fresh.push(id);
    }
    if (!fresh.length) return this.say('There is no room left in the song.');
    book.keep(clips);
    this.pick(fresh);
    this.board.stick(fresh);
    const first = clips.find((c) => c.id === fresh[0])!;
    this.board.reveal(first.t);
    if (this.board.el.contains(document.activeElement)) this.board.piece(first.id)?.el.focus({ preventScroll: true });
    this.say(`Copied to ${barText(grid, first.t).toLowerCase()}.`);
  }
  private duplicate() {
    this.clip.finish();
    const { book } = this;
    const list = this.chosen;
    if (!book || !list.length) return;
    const { grid } = book;
    const a = grid.beat(Math.min(...list.map((c) => c.t)));
    const long = grid.beat(Math.max(...list.map((c) => c.end))) - a;
    // One bang comes again on the next bar, anything longer right after itself.
    const by = long < grid.map.meter * 0.9 && list.every((c) => !alone(c.row)) ? grid.map.meter : Math.max(1, Math.round(long));
    this.lay(list, grid.time(a + by), grid);
  }
  private copy() {
    const list = this.chosen;
    this.stash = { list, grid: this.book!.grid };
    this.say(list.length === 1 ? `${this.book!.name(list[0])} copied.` : `${list.length} pieces copied.`);
  }
  /** One step with the arrow keys. Neighbours get back what they gave when it goes back again. `held`: the key is held down. */
  private step(beats: number, held: boolean) {
    const { book } = this;
    const list = this.chosen;
    if (!book || !list.length) return;
    const { grid } = book;
    if (!this.walk || this.walk.now !== book.kept) this.walk = { base: book.kept, now: book.kept, ids: list.map((c) => c.id), by: 0 };
    const w = this.walk;
    const { ids } = w;
    const some = w.base.filter((c) => ids.includes(c.id));
    const grab = some.find((c) => c.id === ids[0])!;
    // Never further than the song goes: a step that leads nowhere must not have to be taken back.
    const least = grid.beat(0) - Math.min(...some.map((c) => grid.beat(c.t)));
    const most = Math.max(0, grid.beat(grid.map.duration) - Math.max(...some.map((c) => grid.beat(c.end))));
    // The very start or end of the song may lie between two beats: from there it goes on to the next one that is a real step away.
    const from = beats > 0 ? Math.floor(w.by + 0.25) : Math.ceil(w.by - 0.25);
    const by = clamp(from + beats, least, most);
    if (Math.abs(by - w.by) < 0.01) return this.say('It cannot go any further.');
    const next = Math.abs(by) > 0.01 ? carryTo(grid, w.base, ids, grab, grid.time(grid.beat(grab.t) + by)) : w.base;
    book.keep(next, w.now !== w.base);
    this.walk = { ...w, now: book.kept, by };
    const c = book.kept.find((q) => q.id === ids[0])!;
    this.board.reveal(c.t, c.end);
    if (!held) this.visit(c);
    this.say(barText(grid, c.t));
  }
  private back() {
    this.book?.undo();
    this.say('Undone.');
  }
  private forth() {
    this.book?.redo();
    this.say('Done again.');
  }

  // ------------------------------------------------------------------ the menu
  private menu() {
    const { book } = this;
    const { show, ui } = this.frame;
    if (!book) return;
    const list: (Choice | null)[] = [];
    if (book.kept.length) list.push(
      { label: 'Play my show', note: 'Whenever this song comes on', checked: !book.off, run: () => show.useOwn(true) },
      { label: 'Play the automatic show', note: 'What you have planned is kept', checked: book.off, run: () => show.useOwn(false) },
      null,
    );
    if (book.begun && this.hints && book.ideas.length) list.push({ label: 'Use all recommendations', note: `${book.ideas.length} pieces, wherever nothing is planned yet`, run: () => this.takeAll() });
    if (matchMedia(UPRIGHT).matches) list.push({ label: 'Camera', note: 'Where you see the stage from', run: () => this.cameras() });
    list.push({ label: 'New recommendations', note: 'Another design for this song. Your own pieces stay', run: () => void show.restage().then(() => ui.toast('The crew has thought of something new')) });
    list.push({ label: 'Play the lights by hand', note: 'Start everything yourself while the song plays', run: () => this.frame.go('hand') });
    if (book.kept.length) list.push({
      label: 'Clear everything',
      note: 'You can undo this',
      run: () => {
        book.keep([]);
        this.tell('Your plan is empty now');
      },
    });
    list.push(null, { label: coarse() ? 'What fingers can do' : 'Keys', run: showHelp });
    openMenu(this.bMore, list, 'More');
  }
  /** What can be done with a piece, right where the mouse is. */
  private context(id: number, x: number, y: number) {
    const { book } = this;
    if (!book) return;
    if (!this.picked.has(id)) this.pick([id]);
    const c = this.one;
    const s = c && book.grid.section((c.t + c.end) / 2);
    const at = h('i', { style: { position: 'fixed', left: `${x}px`, top: `${y}px` } });
    document.body.append(at);
    openMenu(at, [
      ...(c && s && alone(c.row) && (Math.abs(c.t - s.start) > 0.05 || Math.abs(c.end - s.end) > 0.05) ? [{ label: `Fill the whole ${SECTION[s.kind].toLowerCase()}`, note: spanText(book.grid, { t: s.start, end: s.end }), run: () => book.keep(put(book.kept, { ...c, t: s.start, end: s.end })) }] : []),
      { label: 'Copy', run: () => this.copy() },
      { label: 'Duplicate', run: () => this.duplicate() },
      { label: 'Delete', run: () => this.remove() },
    ], 'Piece', () => at.remove());
  }
  private cameras() {
    const { director, world } = this.frame.show;
    openMenu(this.bMore, CAMS.filter((c) => c[0] !== 'free').map(([mode, label, note]) => ({ label, note, checked: mode === director.mode, run: () => director.setMode(mode, world.cam) })), 'Camera');
  }

  // ------------------------------------------------------------------ keys
  key(e: KeyboardEvent, down: boolean): boolean {
    const { book } = this;
    if (!down || !book || this.frame.show.map !== book.map) return false;
    const t = e.target as HTMLElement;
    if (e.key === 'Escape') {
      if (this.carry.cancel() || this.hands.cancel() || this.over.cancel()) return true;
      if (!this.picked.size) return false;
      this.done();
      return true;
    }
    if (this.carry.busy || this.hands.busy || this.over.busy) return e.code === 'Space';
    // Letters by what is printed on the key, or by where it is when the keyboard writes another script.
    const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.replace('Key', '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      switch (letter) {
        case 'z': e.shiftKey ? this.forth() : this.back(); return true;
        case 'y': this.forth(); return true;
        case 'c': if (this.picked.size) this.copy(); return this.picked.size > 0;
        case 'x': if (this.picked.size) (this.copy(), this.remove()); return true;
        case 'v': if (this.stash) this.lay(this.stash.list, this.here, this.stash.grid); return true;
        case 'd': this.duplicate(); return true;
        case 'a': this.pick(book.kept.map((c) => c.id)); return true;
        default: return false;
      }
    }
    if (e.altKey) return false;
    const board = this.board.el.contains(t);
    /** The piece that has the keyboard. Where nothing is selected, keys mean this one. */
    const el = t.closest<HTMLElement>('.piece');
    const mine = () => {
      if (el && !this.picked.size && !el.classList.contains('idea')) this.pick([Number(el.dataset.id)]);
    };
    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        mine();
        this.remove();
        return true;
      case 'ArrowLeft':
      case 'ArrowRight': {
        const way = e.key === 'ArrowLeft' ? -1 : 1;
        if (this.picked.size && t !== this.board.ruler) this.step(way * (e.shiftKey ? book.grid.map.meter : 1), e.repeat);
        else {
          const { grid } = book;
          const { position } = this.frame.show;
          const i = grid.bar(position + 0.03);
          // From the middle of a bar the first step back goes to its beginning.
          this.seek(Math.max(0, grid.barTime(way > 0 ? i + 1 : position - grid.barTime(i) > 0.2 ? i : i - 1)), true);
        }
        return true;
      }
      case 'ArrowUp':
      case 'ArrowDown': return board && this.jump(t, e.key === 'ArrowUp' ? -1 : 1);
      case 'Enter': {
        if (!el) return false;
        const idea = el.classList.contains('idea') ? this.board.idea(Number(el.dataset.id)) : null;
        if (idea) return this.take(idea), true;
        mine();
        this.clip.focus();
        return true;
      }
      case '?': showHelp(); return true;
      case '+':
      case '=': this.board.zoomBy(1.7); return true;
      case '-': this.board.zoomBy(1 / 1.7); return true;
      case ' ':
        if (!board || t.matches('button')) return false;
        if (!e.repeat) void this.frame.show.toggle();
        return true;
      default: return false;
    }
  }
  /** From a piece of tape to the one above or below it. */
  private jump(from: HTMLElement, way: number): boolean {
    const el = from.closest<HTMLElement>('.piece');
    if (!el) return false;
    const rows = [...this.board.el.querySelectorAll<HTMLElement>('.plan-row')];
    const x = el.offsetLeft;
    for (let i = rows.indexOf(el.parentElement!) + way; i >= 0 && i < rows.length; i += way) {
      const best = ([...rows[i].querySelectorAll('.piece')] as HTMLElement[]).sort((a, b) => Math.abs(a.offsetLeft - x) - Math.abs(b.offsetLeft - x))[0];
      if (!best) continue;
      best.focus();
      break;
    }
    return true;
  }
}
