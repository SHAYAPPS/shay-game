import './tour.css';
import type { Ready, Show, Solo } from '../../app/Show';
import type { SongMap } from '../../audio/analysis/types';
import { LEARN_LIMIT } from '../../audio/engine';
import { ending, onBar } from '../../audio/mix';
import { clamp } from '../../core/math';
import { cutFor, DESK, type Lane, type Level } from '../../game/chart';
import { boost, lanesOf, SHOP, type Gear } from '../../game/gear';
import { Performance } from '../../game/performance';
import {
  buy, canBuy, cityOf, FINAL, flows, further, GIGS, isOpen, newTour, nextGig, readTour, settle, suggest, turnout, WISHES, type Facts, type Gig, type TourState,
} from '../../game/tour';
import { Kept } from '../../library/kept';
import { isBuiltIn, type Incoming, type Track } from '../../library/library';
import { FULL_KIT, type GearId, type Kit } from '../../venue/site';
import { venue } from '../../venue/sites';
import { type Curtain } from '../curtain';
import { h, icon, plural } from '../dom';
import type { Interface } from '../Interface';
import { openMenu } from '../menu';
import { LEVELS, poster, tonight } from './board';
import { cash, narrow, num } from './bits';
import { BUTTONS, Hud } from './hud';
import { pickSong } from './picker';
import { credits, review, songCard, type Played } from './review';
import { freeShow } from '../venues';
import { lowly, truck } from './truck';

type View = 'off' | 'new' | 'dates' | 'truck' | 'doors' | 'play' | 'between' | 'review' | 'credits' | 'busy';
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const touch = () => matchMedia('(pointer: coarse)').matches;
/** Seconds of darkness in which the first notes roll in. */
const LEAD_IN = 3.2;

/** Where somebody lives, going by the clock of the computer. */
function homeTown(): string {
  const z = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  if (/Jerusalem|Tel_Aviv/.test(z)) return 'Tel Aviv';
  const city = z.split('/').pop()!.replace(/_/g, ' ');
  return !city || /^(UTC|GMT|Etc|Universal|Zulu)/.test(city) ? 'Tel Aviv' : city;
}

/** The campaign: from date to date, with everything that happens between them. */
export class Tour {
  readonly el = h('div', { id: 'tour', hidden: true });
  readonly hud: Hud;
  private readonly page = h('div', { class: 'page' });
  private readonly fans = h('b', null);
  private readonly money = h('b', null);
  private readonly bTruck = h('button', { type: 'button', class: 'soft', id: 'open-truck', onclick: () => this.showTruck() });
  private readonly bMore = h('button', { type: 'button', class: 'ic', id: 'tour-more', 'aria-label': 'More', 'aria-haspopup': 'menu', onclick: () => this.menu() }, icon('more', 26));
  private readonly purse = h('header', { class: 'purse' }, h('p', null, this.fans, ' fans'), h('p', null, this.money), this.bTruck, this.bMore);

  private s: TourState | null = null;
  private view: View = 'off';
  private gig: Gig = GIGS[0];
  /** Tonight's songs, by id. */
  private set: string[] = [];
  private played: Played[] = [];
  private perf: Performance | null = null;
  private ready: Ready | null = null;
  /** Counts up whenever something new starts, so that late answers are ignored. */
  private run = 0;
  /** One song by hand, outside the tour. */
  private single = false;
  private pauseBox: HTMLDialogElement | null = null;
  private readonly kept = new Kept('tour', (x, first) => this.found(readTour(x), first));
  /** A tour from another device that came in during a show. */
  private other: TourState | null = null;
  /** There is a tour to go on with after all. */
  onFound: (() => void) | null = null;

  constructor(private readonly show: Show, private readonly ui: Interface, private readonly curtain: Curtain) {
    this.hud = new Hud(show);
    this.hud.onPause = () => this.pause();
    this.hud.onLearnt = (id) => {
      if (!this.s || this.s.seen.includes(id)) return;
      this.s.seen.push(id);
      this.save();
    };
    this.el.append(this.page, this.purse, this.hud.el);
    document.getElementById('ui')!.before(this.el);
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => this.hud.letGo());
    document.addEventListener('visibilitychange', () => document.hidden && this.pause());
  }

  /** Is there a tour to go on with? */
  get begun() {
    return this.s !== null;
  }
  get on() {
    return this.view !== 'off';
  }
  async open() {
    this.s = readTour(await this.show.library.store.get('prefs', 'tour'));
    void this.kept.open();
  }
  private save() {
    if (!this.s) return;
    this.s.saved = Date.now();
    this.keep();
    this.kept.keep(this.s);
  }
  private keep() {
    void this.show.library.store.put('prefs', 'tour', structuredClone(this.s));
  }
  /** What another device left, or this browser before it forgot. */
  private found(other: TourState | null, first: boolean) {
    const best = further(this.s, other);
    if (!best) return;
    if (best === this.s) {
      if (first && other?.saved !== best.saved) this.kept.keep(best);
    } else if (['off', 'new', 'dates', 'truck'].includes(this.view)) this.goOn(best);
    else this.other = best;
  }
  private goOn(s: TourState) {
    this.s = s;
    this.other = null;
    this.keep();
    this.onFound?.();
    if (this.view === 'off') return;
    this.pick(this.upNext());
    this.dates();
    this.ui.toast('Here is your tour, just as you left it.');
  }
  private upNext(): Gig {
    const s = this.s!;
    return nextGig(s) ?? [...GIGS].reverse().find((g) => isOpen(s, g))!;
  }

  // ------------------------------------------------------------------ coming and going
  async enter() {
    if (this.on) return;
    this.view = 'busy';
    this.takeOver();
    if (!this.s) {
      // It may still be on its way from another device.
      const note = window.setTimeout(() => this.put('busy', h('section', { class: 'doors' }, h('p', { class: 'step', role: 'status' }, 'Looking for your tour…'))), 350);
      await Promise.race([this.kept.answered, wait(6000)]);
      clearTimeout(note);
      if (this.view !== 'busy') return;
      if (this.other) return this.goOn(this.other);
    }
    if (this.s) {
      this.pick(this.upNext());
      this.dates();
    } else this.fresh();
  }
  private takeOver() {
    const { show, ui } = this;
    void show.engine.wake();
    ui.begin();
    ui.lend({ files: (f) => void this.bring(f) });
    show.leave(0.8);
    show.over.palette = null;
    show.director.setMode('auto', show.world.cam);
    show.director.facing = true;
    this.el.hidden = false;
    document.body.classList.add('touring');
  }
  /** Back to the show that runs by itself. */
  async leave() {
    const { show, ui } = this;
    this.run++;
    this.view = 'off';
    this.hud.stop();
    this.page.replaceChildren();
    show.leave(0.5);
    show.keepOnly([]);
    const d = show.director;
    d.facing = false;
    d.aside = d.lift = 0;
    show.world.dark = false;
    document.body.classList.remove('touring');
    this.el.hidden = true;
    show.restore();
    await freeShow(show, this.curtain);
    ui.lend(null);
  }

  private async travel(g: Gig) {
    const s = this.s!;
    const key = [g.site, g.variant, g.sign ?? '', s.artist, ...[...s.gear].sort()].join('|');
    this.show.world.screens.setBrand(s.artist);
    if (this.curtain.is(key)) return this.show.admit(0);
    await this.curtain.change(key, () => this.show.visit(venue(g.site, { kit: new Set(s.gear), name: s.artist, variant: g.variant, sign: g.sign ?? '' }), 0));
  }

  private put(view: View, ...what: Node[]) {
    this.view = view;
    this.el.dataset.view = view;
    this.page.replaceChildren(...what);
    this.purse.hidden = !(view === 'dates' || view === 'truck');
    const d = this.show.director;
    const wide = !narrow();
    d.aside = !wide ? 0 : view === 'dates' ? -0.04 : view === 'truck' || view === 'new' ? 0.34 : 0;
    // Text at the bottom: the stage belongs above it.
    d.lift = view === 'doors' ? 0.42 : view === 'between' ? 0.3 : !wide && (view === 'truck' || view === 'dates') ? 0.5 : 0;
    this.paintPurse();
  }
  private paintPurse() {
    const s = this.s;
    if (!s) return;
    this.fans.textContent = num(s.fans);
    this.money.textContent = cash(s.money);
    const n = SHOP.filter((g) => canBuy(s, g.id)).length;
    if (this.view === 'truck') this.bTruck.replaceChildren(icon('back', 20), 'Dates');
    else this.bTruck.replaceChildren('Truck', n ? h('span', { class: 'badge' }, String(n)) : '');
    this.bTruck.setAttribute('aria-label', this.view === 'truck' ? 'Back to the dates' : n ? `The truck. You can afford ${plural(n, 'thing')}` : 'The truck');
  }

  // ------------------------------------------------------------------ a new tour
  private fresh() {
    const old = this.s;
    let level: Level = old?.level ?? 'normal';
    const name = h('input', { type: 'text', id: 'tour-name', maxlength: '24', autocomplete: 'off', placeholder: 'Headliner', dir: 'auto' });
    name.value = old?.artist ?? this.show.settings.name;
    const home = h('input', { type: 'text', id: 'tour-home', maxlength: '24', autocomplete: 'off', dir: 'auto' });
    home.value = old?.home ?? homeTown();
    const note = h('p', { class: 'how' });
    const picks = LEVELS.map(([l, label]) => h('button', { type: 'button', role: 'radio', id: `new-${l}`, onclick: () => ((level = l), paint()) }, label));
    const paint = () => {
      picks.forEach((b, i) => b.setAttribute('aria-checked', String(LEVELS[i][0] === level)));
      note.textContent = LEVELS.find((q) => q[0] === level)![2];
    };
    paint();
    const form = h(
      'form',
      {
        class: 'fresh-tour',
        'aria-label': 'A new tour',
        onsubmit: (e: Event) => {
          e.preventDefault();
          this.s = newTour(name.value.trim() || 'Headliner', home.value.trim() || homeTown(), level, Date.now());
          this.save();
          this.pick(GIGS[0]);
          this.dates();
        },
      },
      h('h2', null, old ? 'A new tour' : 'Your first tour'),
      h('p', null, `It starts in a cellar with room for ${GIGS[0].places} people. You play the lights, the lasers and the fire by hand, on the beat. Every good night brings more fans, bigger rooms and money for more gear, until ${num(FINAL.places)} people fill the stadium.`),
      h('label', { for: 'tour-name' }, 'Your stage name'),
      name,
      h('label', { for: 'tour-home' }, 'Your home town'),
      home,
      h('span', { class: 'label', id: 'level-label' }, 'How hard'),
      h('div', { class: 'levels', role: 'radiogroup', 'aria-labelledby': 'level-label' }, picks),
      note,
      h('button', { type: 'submit', class: 'big', id: 'tour-begin' }, 'Hit the road'),
    );
    this.put('new', form);
    const g = GIGS[0];
    void this.curtain.change('new', () => this.show.visit(venue(g.site, { kit: new Set<GearId>(), name: name.value || 'Headliner', variant: g.variant, sign: g.sign }), 0));
    if (!touch()) name.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------ the dates
  /** Everything there is to play, the person's own songs first. */
  private songs(): Track[] {
    const { library } = this.show;
    const ids = new Set<string>();
    for (const l of [...library.lists.filter((q) => !q.fixed), ...library.lists.filter((q) => q.fixed)]) for (const id of l.tracks) ids.add(id);
    return [...ids].map((id) => library.tracks.get(id)!).filter((t) => t && t.duration <= LEARN_LIMIT);
  }
  private facts(t: Track): Facts | null {
    const k = t.learned ?? t.hint;
    return k ? { bpm: k.bpm, drops: k.drops, style: k.style, sing: t.sing, ways: t.learned?.ways } : null;
  }
  private pick(g: Gig) {
    const s = this.s!;
    this.gig = g;
    this.set = suggest(s, g, this.songs().map((t) => ({ id: t.id, facts: this.facts(t), own: !isBuiltIn(t.id), dates: t.dates })));
  }
  private picked(): Track[] {
    return this.set.map((id) => this.show.library.tracks.get(id)).filter((t): t is Track => !!t);
  }
  /** Will the first one run into the second on the beat? */
  private blends(a: Track, b: Track): boolean {
    return flows(this.facts(a), this.facts(b));
  }
  private granted(): Track | null {
    const { wish } = this.gig;
    return (wish && this.picked().find((t) => WISHES[wish].ok(this.facts(t), this.s!.songs[t.id]))) || null;
  }

  private dates(sheet = this.el.classList.contains('sheet-up')) {
    if (this.other && further(this.s, this.other) === this.other) return this.goOn(this.other);
    const s = this.s!;
    const { show } = this;
    show.world.dark = false;
    this.single = false;
    const top = this.page.querySelector('.poster .scroll')?.scrollTop;
    const focus = document.activeElement?.id;
    const g = this.gig;
    this.el.classList.toggle('sheet-up', sheet);
    const left = poster(s, g, (q) => {
      if (q !== this.gig) this.pick(q);
      this.dates(true);
    });
    this.put('dates', left, tonight(s, g, {
      songs: this.picked(),
      granted: this.granted(),
      cover: (t) => show.library.cover(t),
      blends: (a, b) => this.blends(a, b),
      best: (t) => s.songs[t.id]?.stars ?? 0,
      swap: (i) => void this.swap(i),
      level: (l) => {
        s.level = l;
        this.save();
        this.dates();
      },
      start: () => void this.doors(),
      back: () => this.dates(false),
    }));
    if (top !== undefined) left.querySelector('.scroll')!.scrollTop = top;
    else left.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' });
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
    void this.travel(g);
  }
  private async swap(i: number) {
    const s = this.s!;
    const g = this.gig;
    const { library } = this.show;
    const id = await pickSong(
      () => {
        const set = this.picked();
        return this.songs().map((t) => ({
          track: t, stars: s.songs[t.id]?.stars ?? 0, wish: !!g.wish && WISHES[g.wish].ok(this.facts(t), s.songs[t.id]), used: this.set.includes(t.id),
          bpm: this.facts(t)?.bpm ?? 0, blends: [...set.slice(Math.max(0, i - 1), i).filter((q) => q !== t && this.blends(q, t)), ...set.slice(i + 1, i + 2).filter((q) => q !== t && this.blends(t, q))],
        }));
      },
      (t) => library.cover(t),
      this.set[i],
      (f) => this.bring(f),
    );
    if (!id || this.view !== 'dates' || g !== this.gig) return;
    this.set[i] = id;
    this.dates();
  }
  /** Songs from the person's computer, from the chooser or dropped on the page. */
  private async bring(files: Incoming[]) {
    const { ui, show } = this;
    const note = ui.toast('Reading your files…', undefined, 0);
    try {
      const r = await show.library.add(files, null, (d, n) => note.say(n > 1 ? `Adding song ${d} of ${n}` : 'Adding your song'));
      note.gone();
      void navigator.storage?.persist?.().catch(() => {});
      if (r.tracks.length) ui.toast(r.tracks.length === 1 ? `“${r.tracks[0].title}” is ready for the tour.` : `${plural(r.tracks.length, 'song')} are ready for the tour.`);
      if (r.refused.length) ui.toast(r.refused.length === 1 ? `“${r.refused[0]}” is not a sound file this page can read.` : `${r.refused.length} files are not sound files this page can read.`);
      else if (!r.tracks.length) ui.toast('No songs found in there.');
      if (r.fleeting) ui.toast('This browser has no room to keep these songs, so they stay only until the page closes.', undefined, 9000);
      if (this.view !== 'play') show.studyAhead(r.tracks);
    } catch {
      note.gone();
      ui.toast('Those files could not be read.');
    }
  }

  private menu() {
    openMenu(this.bMore, [
      { label: 'Settings', run: () => this.ui.openSettings() },
      ...(document.fullscreenEnabled ? [{ label: document.fullscreenElement ? 'Leave full screen' : 'Full screen', run: () => this.ui.fullscreen() }] : []),
      { label: 'Just watch a show', note: 'Your tour waits here', run: () => void this.leave() },
      null,
      { label: 'Start a new tour', run: () => this.again() },
    ], 'More');
  }
  private again() {
    const d = h(
      'dialog',
      { 'aria-label': 'Start a new tour?' },
      h('h3', null, 'Start a new tour?'),
      h('p', null, `Your ${num(this.s!.fans)} fans, your money and everything in the truck will be gone. The songs you added stay.`),
      h('div', { class: 'pair' },
        h('button', { type: 'button', class: 'btn', autofocus: true, onclick: () => d.close() }, 'Keep this one'),
        h('button', { type: 'button', class: 'btn main', onclick: () => (d.close(), this.fresh()) }, 'Start a new tour')),
    );
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    d.showModal();
  }

  // ------------------------------------------------------------------ the truck
  private showTruck() {
    if (this.view === 'truck') return this.dates();
    this.put('truck', truck(this.s!, (g, from) => void this.load(g, from)));
  }
  private async load(g: Gear, _from: HTMLElement) {
    const s = this.s!;
    if (!buy(s, g.id)) return;
    this.save();
    const el = this.page.querySelector('.truck');
    const top = el?.scrollTop ?? 0;
    this.put('truck', truck(s, (q, from) => void this.load(q, from)));
    this.page.querySelector('.truck')!.scrollTop = top;
    // A new site for tonight's songs: more lanes may have opened.
    await this.travel(this.gig);
    if (this.view === 'truck') this.demo(g);
  }
  /** Switch the new toy on, just once, in the empty room. */
  private demo(g: Gear) {
    const { show } = this;
    const { fx } = show.world;
    const go: Partial<Record<GearId, () => void>> = {
      sparks: () => fx.trigger('spark', 'all', 1, 1.8),
      co2: () => fx.trigger('co2', 'all', 1, 1),
      flames: () => fx.trigger('flame', 'all', 1, 0.7),
      confetti: () => (fx.trigger('confetti', 'all', 1, 2.5), fx.trigger('streamer', 'all', 1, 0.3)),
      fireworks: () => fx.trigger('firework', 'all', 1, 0.3),
      fireballs: () => fx.trigger('fireball', 'all', 1, 0.3),
      lasers: () => this.flick('laser', 2600),
      lasers2: () => this.flick('laser', 2600),
      strobes: () => show.settings.safe || this.flick('strobe', 420),
    };
    void wait(500).then(() => this.view === 'truck' && go[g.id]?.());
  }
  private flick(what: 'laser' | 'strobe', ms: number) {
    const { over } = this.show;
    over[what] = true;
    setTimeout(() => (over[what] = false), ms);
  }

  // ------------------------------------------------------------------ show time
  private get kit(): Kit {
    return this.single ? FULL_KIT : new Set(this.s?.gear ?? []);
  }
  private get level(): Level {
    return this.s?.level ?? 'normal';
  }

  /** People come in while the first song is being got ready. */
  private async doors() {
    const { show } = this;
    const s = this.s!;
    const g = this.gig;
    const songs = this.picked();
    if (!songs.length || this.view === 'busy') return;
    void show.engine.wake();
    const run = ++this.run;
    this.played = [];
    show.keepOnly(songs.slice(0, 2).map((t) => t.id));
    const first = show.prepare(songs[0]);
    first.catch(() => {});
    const people = turnout(s, g);
    const share = people / show.world.crowd.total;
    const count = h('b', null, '0');
    const step = h('p', { class: 'step' });
    const lanes = lanesOf(s.gear);
    let go: () => void = () => {};
    const asked = new Promise<void>((r) => (go = r));
    const bGo = h('button', { type: 'button', class: 'big', id: 'lights-down', hidden: true, onclick: () => go() }, 'Lights down');
    this.put('doors', h(
      'section',
      { class: 'doors', 'aria-label': 'The doors are open', tabindex: '-1' },
      h('p', { class: 'when' }, `${g.venue}, ${cityOf(s, g)}`),
      h('h2', null, 'Doors are open'),
      h('p', { class: 'crowd' }, count, ` of ${num(people)} people are in`),
      this.desk(lanes),
      step,
      bGo,
    ));
    const t0 = performance.now();
    const LET_IN = 2600;
    const says = () => {
      const l = show.progress(songs[0].id);
      step.textContent = l && l.p < 0.97 ? `Learning “${songs[0].title}”: ${Math.round(100 * l.p)}%` : '';
    };
    for (let last = false; !last; ) {
      await wait(90);
      if (run !== this.run) return;
      const k = clamp((performance.now() - t0) / LET_IN, 0, 1);
      last = k >= 1;
      show.admit(share * k, !last);
      count.textContent = num(people * k);
      says();
    }
    let r: Ready;
    try {
      const tell = window.setInterval(says, 200);
      r = await first.finally(() => clearInterval(tell));
    } catch (e) {
      if (run === this.run) this.trouble(songs[0], e as Error);
      return;
    }
    if (run !== this.run) return;
    step.textContent = '';
    if (!s.seen.includes('desk')) {
      // The very first time there is no hurry: find your keys first.
      bGo.hidden = false;
      bGo.focus({ preventScroll: true });
      await asked;
      if (run !== this.run) return;
      s.seen.push('desk');
      this.save();
    }
    await this.play(0, r);
  }
  /** Which key does what tonight. */
  private desk(lanes: Lane[]) {
    const t = touch();
    return h('ul', { class: 'tonight-desk' },
      DESK.filter((l) => lanes.includes(l)).map((l) => h('li', { style: { '--led': BUTTONS[l].led } }, t ? null : h('kbd', null, BUTTONS[l].key), BUTTONS[l].name)),
      h('li', { class: 'wide' }, t ? null : h('kbd', null, 'Space'), t ? 'Yellow tape: tap anywhere' : 'The big moments'));
  }
  private trouble(t: Track, e: Error) {
    const offline = /download|fetch|network|load failed/i.test(e.message);
    this.ui.toast(offline ? `“${t.title}” could not be fetched. Check the connection and try again.` : e.message === 'missing' ? `“${t.title}” is no longer stored in this browser. Add the file again.` : `This browser cannot open “${t.title}”. Try it as an MP3 or WAV.`);
    this.show.admit(this.single ? 1 : 0);
    if (this.single) void this.backToFree();
    else this.dates();
  }

  /** Where a song stops tonight: long ones at a good moment, and in a set where the next one can take over. */
  private leaving(i: number, m: SongMap): number | null {
    const { whole } = this.show.settings;
    if (this.single || i >= this.picked().length - 1) return whole ? null : cutFor(m);
    return onBar(m, whole ? ending(m) : (m.marks?.out ?? cutFor(m) ?? ending(m)));
  }
  /** Somebody at the desk for one song. */
  private hands(i: number, m: SongMap, mix: { start?: number; begin?: number; after?: Performance } = {}) {
    const { kit } = this;
    return new Performance(this.show, m, { level: this.level, lanes: lanesOf(kit), bars: 8 + boost(kit).bars, end: this.leaving(i, m), ...mix });
  }
  /** Points of the songs before this one. */
  private get points() {
    return this.played.reduce((q, p) => q + p.result.score, 0);
  }

  private async play(i: number, r: Ready) {
    const { show, hud } = this;
    const s = this.s;
    const run = ++this.run;
    if (!r.map) return this.trouble(r.track, new Error('long'));
    this.ready = r;
    const perf = this.hands(i, r.map);
    perf.onDone = () => void this.songOver(i, perf, r);
    this.perf = perf;
    show.world.dark = true;
    show.world.screens.setSong(r.track.title, r.track.artist, r.art);
    await Promise.race([show.world.screens.prepare(show.world.renderer, r.plan), wait(1200)]);
    if (run !== this.run) return;
    this.put('play');
    const g = this.gig;
    await show.perform(r, perf, LEAD_IN);
    if (run !== this.run) return;
    hud.learnt = new Set(this.single ? ['desk'] : s?.seen);
    hud.start(perf, r.track.title, r.track.artist, this.single ? '' : `${g.venue}, ${cityOf(s!, g)}`, this.points);
    this.lineUp(i, perf, r);
  }
  /** Get the next song of the set ready while this one is played, so that one can grow into the other. */
  private lineUp(i: number, perf: Performance, r: Ready) {
    const { show, hud, run } = this;
    const next = this.single ? null : this.picked()[i + 1];
    if (!next) return;
    void wait(9000)
      .then(() => (run === this.run ? show.prepare(next) : null))
      .then((q) => {
        if (!q?.map || run !== this.run) return;
        show.queue(q, perf.end!, (s) => {
          const p = this.hands(i + 1, q.map!, { start: s.first, begin: s.into, after: perf });
          p.onDone = () => void this.songOver(i + 1, p, q);
          perf.onDone = () => this.handOver(i, perf, r, p, q);
          hud.coming(p, next.title);
          return p;
        });
      }, () => {});
  }
  /** The next song has taken over, and nobody has stopped dancing. */
  private handOver(i: number, perf: Performance, r: Ready, next: Performance, q: Ready) {
    const { show, hud } = this;
    const { track, result, best } = this.count(perf, r.track);
    this.perf = next;
    this.ready = q;
    hud.next(next, q.track.title, q.track.artist, { title: track.title, stars: result.stars, score: result.score, best });
    show.keepOnly([q.track.id, this.picked()[i + 2]?.id ?? '']);
    this.lineUp(i + 1, next, q);
  }
  /** Write down how a song went, and let the crowd say what it thinks. */
  private count(perf: Performance, track: Track): Played {
    const { show } = this;
    const result = perf.judge.result();
    const was = this.single ? null : this.s!.songs[track.id];
    const p: Played = { track, result, best: !!was && result.score > was.score };
    this.played.push(p);
    show.audience.cheer(0.45 + 0.11 * result.stars);
    if (result.stars >= 4) void wait(700).then(() => show.audience.cheer(0.8));
    return p;
  }

  private async songOver(i: number, perf: Performance, r: Ready) {
    const { show, hud } = this;
    hud.stop();
    this.perf = null;
    const run = ++this.run;
    const p = this.count(perf, r.track);
    const songs = this.picked();
    const next = this.single ? null : (songs[i + 1] ?? null);
    const tip = this.timing(perf);
    if (this.single) {
      this.put('between', songCard(p, { next: null, label: 'Play it again', tip, go: () => void this.play(0, r), other: { label: 'Back to the show', run: () => void this.backToFree() } }));
      return;
    }
    const go = async () => {
      if (run !== this.run || this.view !== 'between') return;
      if (!next) return this.morning();
      const b = this.page.querySelector<HTMLButtonElement>('#go-on');
      const tell = window.setInterval(() => {
        const l = show.progress(next.id);
        if (b && l) b.textContent = `Learning the next song: ${Math.round(100 * l.p)}%`;
      }, 200);
      if (b) b.disabled = true;
      try {
        const q = await show.prepare(next).finally(() => clearInterval(tell));
        if (run === this.run) {
          show.keepOnly([next.id]);
          await this.play(i + 1, q);
        }
      } catch (e) {
        if (run === this.run) this.trouble(next, e as Error);
      }
    };
    this.put('between', songCard(p, { before: this.played.slice(0, -1), next, label: next ? 'Next song' : this.gig === FINAL ? 'Take a bow' : 'Read the review', tip, go: () => void go() }));
    // Fingers may still be on the keys: give the button a moment before the space bar can press it.
    await wait(1100);
    if (run === this.run && this.view === 'between') this.page.querySelector<HTMLElement>('#go-on')?.focus({ preventScroll: true });
  }

  /** Presses that are always early or always late are the fault of the speakers, not of the player. */
  private timing(perf: Performance): HTMLElement | null {
    const o = perf.offs;
    if (o.length < 24) return null;
    const mean = o.reduce((a, b) => a + b, 0) / o.length;
    const dev = Math.sqrt(o.reduce((a, b) => a + (b - mean) ** 2, 0) / o.length);
    if (Math.abs(mean) < 0.026 || dev > 0.075) return null;
    const { show } = this;
    const ms = Math.round(mean * 1000);
    const to = clamp(Math.round((show.settings.timing - ms) / 5) * 5, -200, 200);
    if (to === show.settings.timing) return null;
    const b = h('button', { type: 'button', class: 'soft', id: 'fix-timing', onclick: () => {
      show.set('timing', to);
      box.replaceChildren(h('span', null, 'Done. The notes now come when you hear them.'));
    } }, 'Move the notes');
    const box = h('p', { class: 'timing' }, h('span', null, `Your presses came ${Math.abs(ms)} ms ${ms > 0 ? 'late' : 'early'} on average, ${ms > 0 ? 'which wireless headphones and TVs often cause' : 'so the notes may be running behind the sound'}.`), b);
    return box;
  }

  /** The money, the new fans and the newspaper. */
  private morning() {
    const s = this.s!;
    const g = this.gig;
    const first = !s.done && g === FINAL;
    const set = this.played;
    const wish = !!g.wish && set.some((p) => WISHES[g.wish!].ok(this.facts(p.track), s.songs[p.track.id]));
    const e = settle(s, g, set.map((p) => ({ id: p.track.id, stars: p.result.stars, score: p.result.score, hits: p.result.total ? 1 - p.result.missed / p.result.total : 0, streak: p.result.best })), wish);
    this.save();
    const can = SHOP.filter((q) => canBuy(s, q.id)).sort((a, b) => b.price - a.price)[0];
    const on = () => {
      this.pick(nextGig(s) ?? this.gig);
      this.dates(false);
    };
    const buttons = first
      ? h('div', { class: 'pair' }, h('button', { type: 'button', class: 'pb main', id: 'review-on', onclick: () => void this.bow() }, 'Roll the credits'))
      : h('div', { class: 'pair' },
        can ? h('button', { type: 'button', class: 'pb line', id: 'review-truck', onclick: () => (on(), this.showTruck()) }, 'Load the truck') : null,
        h('button', { type: 'button', class: 'pb main', id: 'review-on', onclick: on }, 'On with the tour'));
    const tip = can && !first ? h('p', { class: 'gear-tip' }, `You have ${cash(s.money)}. That is enough for the ${lowly(can.name)}.`) : null;
    this.show.world.dark = true;
    this.put('review', review(s, g, e, set, buttons, tip));
    this.page.querySelector<HTMLElement>('#review-on')?.focus({ preventScroll: true });
  }

  /** The stadium was full. Fireworks and names. */
  private async bow() {
    const { show } = this;
    const s = this.s!;
    const run = ++this.run;
    const r = this.ready;
    const songs = Object.entries(s.songs).map(([id, q]) => ({ track: show.library.tracks.get(id)!, plays: q.plays })).filter((q) => q.track).sort((a, b) => b.plays - a.plays);
    const out = () => {
      if (run !== this.run) return;
      this.run++;
      show.leave(1.2);
      show.director.facing = true;
      this.pick(FINAL);
      this.dates(false);
    };
    this.put('credits', credits(s, songs, out));
    show.director.facing = false;
    if (!r?.map) return;
    const solo: Solo = { touch: null, frame: () => {}, done: () => {} };
    await show.perform(r, solo, 0.6);
  }

  // ------------------------------------------------------------------ one song by hand, in the free show
  async playOne(t: Track) {
    if (this.on) return;
    if (t.duration > LEARN_LIMIT) return void this.ui.toast('Only songs of up to fifteen minutes can be played by hand.');
    this.single = true;
    this.view = 'busy';
    this.takeOver();
    const { show } = this;
    const run = ++this.run;
    this.played = [];
    const step = h('p', { class: 'step' });
    this.put('doors', h('section', { class: 'doors', tabindex: '-1' }, h('h2', { dir: 'auto' }, t.title), this.desk(lanesOf(FULL_KIT)), step));
    const tell = window.setInterval(() => {
      const l = show.progress(t.id);
      step.textContent = l && l.p < 0.99 ? `Learning the song: ${Math.round(100 * l.p)}%` : '';
    }, 200);
    try {
      const [r] = await Promise.all([show.prepare(t).finally(() => clearInterval(tell)), wait(1500)]);
      if (run === this.run) await this.play(0, r);
    } catch (e) {
      if (run === this.run) this.trouble(t, e as Error);
    }
  }
  private async backToFree() {
    this.single = false;
    const t = this.ready?.track;
    await this.leave();
    if (t) void this.show.play(t.id);
  }

  // ------------------------------------------------------------------ hands
  private key(e: KeyboardEvent, down: boolean) {
    if (!this.on) return;
    // The key that opened the menu may still be down: it must not close it again.
    if (this.pauseBox && down && e.repeat && e.code === 'Escape') e.preventDefault();
    if (this.pauseBox || (e.target as HTMLElement).closest?.('dialog, .menu, input, select')) return;
    if (this.view === 'play') {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (this.hud.key(e, down)) e.preventDefault();
      else if (down && !e.repeat && (e.code === 'Escape' || e.code === 'KeyP')) {
        e.preventDefault();
        this.pause();
      }
      return;
    }
    if (down && e.code === 'Escape' && this.view === 'truck') this.dates();
  }

  private pause() {
    const { show, perf } = this;
    if (this.view !== 'play' || !perf || this.pauseBox || show.phase !== 'playing') return;
    this.hud.letGo();
    void show.toggle();
    const s = show.settings;
    let then: () => void = () => void show.toggle(1.7);
    const pick = (f: () => void) => () => {
      then = f;
      d.close();
    };
    const r = this.ready!;
    const i = this.played.length;
    const slide = (k: 'volume' | 'timing', label: string, note: string, min: number, max: number, step: number) => {
      const el = h('input', { type: 'range', id: `pause-${k}`, min: String(min), max: String(max), step: String(step) });
      const paint = () => {
        el.value = String(s[k]);
        el.style.setProperty('--v', `${(100 * (s[k] - min)) / (max - min)}%`);
      };
      el.addEventListener('input', () => (show.set(k, Number(el.value)), paint()));
      paint();
      return h('div', { class: 'row' }, h('span', null, h('label', { for: `pause-${k}` }, label), note ? h('small', null, note) : null), el);
    };
    const d = (this.pauseBox = h(
      'dialog',
      { class: 'pause-box', 'aria-label': 'Paused' },
      h('h3', null, 'Paused'),
      h('div', { class: 'stack' },
        h('button', { type: 'button', class: 'btn main', id: 'go-on-playing', autofocus: true, onclick: () => d.close() }, 'Go on'),
        h('button', { type: 'button', class: 'btn', id: 'play-over', onclick: pick(() => void this.play(i, r)) }, 'Start the song again'),
        h('button', { type: 'button', class: 'btn', id: 'quit-song', onclick: pick(() => this.quit()) }, this.single ? 'Back to the show' : 'Leave the show', this.single ? null : h('small', null, 'Tonight will not count'))),
      slide('volume', 'Volume', '', 0, 1, 0.01),
      slide('timing', 'Note timing', 'Later or earlier, for wireless speakers', -200, 200, 5),
    ));
    d.addEventListener('close', () => {
      d.remove();
      this.pauseBox = null;
      then();
    });
    document.body.append(d);
    d.showModal();
  }
  private quit() {
    this.run++;
    this.hud.stop();
    this.perf = null;
    this.show.leave(0.6);
    if (this.single) void this.backToFree();
    else {
      this.show.admit(0);
      this.dates(true);
    }
  }

  /** Every frame. */
  tick(dt: number) {
    if (this.view === 'play') this.hud.tick(dt);
  }
}
