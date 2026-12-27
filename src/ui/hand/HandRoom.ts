import './hand.css';
import type { SongMap } from '../../audio/analysis/types';
import type { Track } from '../../library/library';
import { itemOf, ITEMS } from '../../show/catalogue';
import type { ShowPlan } from '../../show/types';
import { h, icon } from '../dom';
import type { Frame, Room } from '../studio/room';
import { BANKS, songBank, TEN, type Bank } from './banks';
import { Fader } from './fader';
import { ALL_OFF, BANK_DOWN, BANK_UP, cap, FIRE_KEYS, FLASH_KEYS, LASER_KEYS, LOOK_KEYS, plain, readKeyboard, SCREENS_AUTO, SCREENS_PICTURES, SCREENS_WORDS, TINT_KEYS } from './keys';
import { blank, Pad, type Lamp } from './pads';
import { Play } from './play';
import { choose, quoted, Strip } from './strip';
import { Takes, type Reel } from './takes';
import { Walls } from './walls';

const PACE: [number, string, string][] = [[2, 'Fast', '2×'], [1, 'Normal', '1×'], [0.5, 'Slow', '½×']];
const TABS = [['rays', 'Lasers'], ['tints', 'Colours'], ['walls', 'Screens'], ['master', 'Master']] as const;
type Tab = (typeof TABS)[number][0];
/** A desk on a computer or tablet, on a phone held upright, or on a phone lying on its side. */
type Shape = 'wide' | 'up' | 'side';
const LOW = matchMedia('(max-height: 520px)');
const NARROW = matchMedia('(max-width: 900px)');

/** The desk by hand: nothing happens until somebody presses it. */
export class HandRoom implements Room {
  readonly name = 'hand';
  readonly body: HTMLElement;
  readonly tools: HTMLElement;
  private readonly takes: Takes;
  private readonly play: Play;
  private readonly strip: Strip;
  private readonly walls: Walls;

  /** Every key of the desk, and which button belongs to which. */
  private pads: Pad[] = [];
  private readonly padOf = new Map<Element, Pad>();
  private readonly byKey = new Map<string, Pad>();
  /** The banks from the first to the last: this song, then every look there is. */
  private banks: Bank[] = [];
  private bankPads: Pad[][] = [];
  private bank = 0;
  private readonly looks = h('div', { class: 'looks' });
  private readonly bankKeys = h('div', { class: 'banks', role: 'group', 'aria-label': 'Banks of looks' });

  private readonly bSong = h('button', { type: 'button', class: 'hk plain', id: 'tint-song', style: { '--led': '#ffffff' }, title: 'The colours the crew has chosen for this song', onclick: () => this.play.bare() }, h('u', { 'aria-hidden': 'true' }), h('b', null, 'From the song'));
  private readonly fader = new Fader('Master', (v) => (this.show.hand.level = v));
  private readonly paces = PACE.map(([v, name, short]) => h('button', { type: 'button', class: 'hk plain', role: 'radio', 'data-pace': String(v), title: `${name} movement`, onclick: () => this.pace(v) }, h('u', { 'aria-hidden': 'true' }), h('b', { 'data-short': short }, name)));
  private readonly bOff = h('button', { type: 'button', class: 'hk plain', id: 'all-off', style: { '--led': '#ff4d40' }, title: `Everything you have put on goes off (${cap(ALL_OFF)})`, onclick: () => this.play.allOff() }, h('u', { 'aria-hidden': 'true' }), h('b', null, 'Everything off'), h('kbd', { 'aria-hidden': 'true' }, cap(ALL_OFF)));
  private readonly bNothing = this.choice('hand-nothing', 'Nothing', 'Only what you press comes on', true);
  private readonly bShow = this.choice('hand-show', 'The show', 'The show runs, and what you press lies on top', false);
  private readonly bTake = h('button', { type: 'button', class: 'soft', id: 'hand-take', title: 'Design a different show for this song', hidden: true, onclick: () => void this.show.restage() }, icon('again', 20), 'New take');
  private readonly either = h('div', { class: 'hand-either', role: 'radiogroup', 'aria-label': 'What runs by itself' }, this.bNothing, this.bShow);
  private readonly tabs = TABS.map(([id, name]) => h('button', { type: 'button', role: 'tab', 'data-tab': id, onclick: () => this.turn(id) }, name));
  private readonly tabBar = h('div', { class: 'hand-tabs', role: 'tablist', 'aria-label': 'More of the desk' }, this.tabs);
  private readonly bMore = h('button', { type: 'button', class: 'hk plain', id: 'tint-more', title: 'More colours', onclick: () => this.tints.classList.toggle('second') }, h('b', null, 'More'));
  private readonly flashes: HTMLElement;
  private readonly hits: HTMLElement;
  private readonly tints: HTMLElement;
  private readonly master: HTMLElement;
  private shape: Shape | '' = '';

  /** The room is open, and since when. */
  private on = false;
  private since = 0;
  /** Nothing runs by itself. */
  private alone = true;
  private map: SongMap | null = null;
  private auto: ShowPlan | null = null;
  private track: Track | null = null;
  private slow = 0;
  /** What the show underneath is using, a look and colours, and how fast everything moves. */
  private self = { look: '', tint: '', pace: 1 };

  constructor(private readonly frame: Frame) {
    const { show } = frame;
    this.takes = new Takes(show);
    this.play = new Play(show, this.takes);
    this.strip = new Strip(show, this.takes, (r) => void this.keep(r));
    this.walls = new Walls(show, this.play);

    const flashes = FLASH_KEYS.map(([code, what]) => this.pad(new Pad(itemOf('flash', what)!, { code, flash: true, name: what === 'fan' ? 'Laser flash' : undefined }), code));
    const fires = FIRE_KEYS.map(([code, what]) => this.pad(new Pad(itemOf('fx', what)!, { code }), code));
    const lasers = ITEMS.filter((i) => i.shelf === 'Lasers').map((i, k) => this.pad(new Pad(i, { code: LASER_KEYS[k], face: 'picture' }), LASER_KEYS[k]));
    const tints = ITEMS.filter((i) => i.row === 'tint').map((i, k) => this.pad(new Pad(i, { code: TINT_KEYS[k], face: 'swatch' }), TINT_KEYS[k]));
    this.flashes = h('div', { class: 'flashes', role: 'group', 'aria-label': 'Flashes, on while you hold them' }, flashes);
    this.hits = h('div', { class: 'hits' }, this.flashes, h('div', { class: 'fires', role: 'group', 'aria-label': 'Fire and paper' }, fires));
    this.tints = h('div', { class: 'tints', role: 'group', 'aria-label': 'Colours' }, this.bSong, tints, this.bMore);
    this.master = h('div', { class: 'master', role: 'group', 'aria-label': 'Master' }, this.fader.el, h('div', { class: 'paces', role: 'radiogroup', 'aria-label': 'Speed of the movement' }, this.paces));
    this.body = h('div', { class: 'hand' }, this.strip.el, this.bankKeys, this.looks, this.hits, h('div', { class: 'rays' }, h('div', { class: 'lasers', role: 'group', 'aria-label': 'Lasers' }, lasers), this.walls.el), this.tints, this.master);
    this.tools = h('div', { class: 'hand-tools' });
    this.turn('rays');
    this.arrange();
    for (const m of [LOW, NARROW]) m.addEventListener('change', () => this.arrange());
    this.play.onChange = () => this.paint();
    this.play.onHeld = () => frame.ui.toast('Held down, it goes with your finger. Tap it and it stays on.');
    this.hands();
    void readKeyboard(() => {
      for (const p of this.pads) p.print();
      this.walls.print();
    });
  }
  private get show() {
    return this.frame.show;
  }
  private pad(p: Pad, code?: string) {
    this.pads.push(p);
    this.padOf.set(p.el, p);
    if (code) this.byKey.set(code, p);
    return p.el;
  }
  private choice(id: string, name: string, note: string, alone: boolean) {
    return h('button', { type: 'button', role: 'radio', id, title: note, onclick: () => this.setAlone(alone) }, name);
  }

  // ------------------------------------------------------------------ coming and going
  enter() {
    if (!this.on) {
      this.on = true;
      this.since = performance.now();
      this.play.reset();
      this.show.handsOn(true, this.alone);
      this.fader.value = 1;
      this.bank = 0;
      document.body.dataset.hand = this.shape;
    }
    this.setUp();
  }
  leave() {
    if (!this.on) return;
    this.on = false;
    delete document.body.dataset.hand;
    const r = this.takes.close();
    this.play.reset();
    this.walls.leave();
    this.offer(r);
  }
  letGo() {
    this.play.letGo();
  }
  /** A song is on stage, or live sound. What was on stays on. */
  private setUp() {
    const { show } = this;
    const before = this.takes.now;
    this.map = show.map;
    this.auto = show.auto;
    this.track = show.track;
    this.takes.begin();
    this.play.carryOn();
    if (before && before.track !== this.takes.now?.track) this.offer(before);
    this.fillBanks();
    this.render();
  }
  /** What was played on a song that is not on stage any more is not lost. */
  private offer(r: Reel | null) {
    if (Takes.worth(r)) this.frame.ui.toast(`What you played on ${quoted(r.track.title)} is not kept yet.`, { label: 'Keep it', run: () => void this.keep(r) });
  }

  // ------------------------------------------------------------------ keeping it
  private async keep(r: Reel) {
    const { show, frame } = this;
    const name = quoted(r.track.title);
    let lay = false;
    if (show.shows.get(r.track.id)) {
      const way = await choose(`You already have a show for ${name}`, 'What should happen with what you have just played?', [
        ['lay', 'Add to my show', 'It changes only where you have played'],
        ['new', 'Replace my show', 'What you had planned before is gone'],
      ]);
      if (!way) return;
      lay = way === 'lay';
    }
    // Between two songs the next one has been announced already, and the plan would open with that.
    const here = this.on && this.takes.now === r && show.track === r.track && !!show.map;
    this.takes.keep(r, lay);
    if (here) frame.go('plan');
    else show.useOwn(true, r.track);
    frame.ui.toast(here ? 'Kept. Here you can change every bit of it.' : `Kept. This is your show for ${name} now.`);
  }

  // ------------------------------------------------------------------ banks
  private fillBanks() {
    const { show } = this;
    this.pads = this.pads.filter((p) => p.item.row !== 'look');
    for (const p of this.bankPads[0] ?? []) this.padOf.delete(p.el);
    this.banks = [songBank(show.map, show.auto), ...BANKS];
    const page = (b: Bank) => b.looks.map((i, k) => new Pad(i, { code: LOOK_KEYS[k], face: 'picture' }));
    // Only the first one changes with the song.
    this.bankPads = [page(this.banks[0]), ...(this.bankPads.length ? this.bankPads.slice(1) : BANKS.map(page))];
    this.looks.replaceChildren(...this.banks.map((b, i) => h('div', { class: 'bank', role: 'group', 'aria-label': b.note, 'data-bank': b.id }, this.bankPads[i].map((p) => this.pad(p)), Array.from({ length: TEN - this.bankPads[i].length }, blank))));
    const first = this.bankKeys.firstElementChild?.querySelector('b');
    if (first) first.textContent = this.banks[0].name;
    else this.bankKeys.append(...this.banks.map((b, i) => h('button', { type: 'button', class: 'hk plain', 'data-bank': b.id, title: `${b.note} (↑ ↓)`, onclick: () => this.flip(i) }, h('u', { 'aria-hidden': 'true' }), h('b', null, b.name), h('kbd', { 'aria-hidden': 'true' }))));
    this.flip(this.bank);
  }
  private flip(to: number) {
    this.bank = (to + this.banks.length) % this.banks.length;
    [...this.looks.children].forEach((el, i) => ((el as HTMLElement).hidden = i !== this.bank));
    const n = this.banks.length;
    [...this.bankKeys.children].forEach((el, i) => {
      el.setAttribute('aria-pressed', String(i === this.bank));
      // The arrows stand on the keys they lead to.
      el.querySelector('kbd')!.textContent = i === (this.bank + 1) % n ? '↓' : i === (this.bank + n - 1) % n ? '↑' : '';
    });
    LOOK_KEYS.forEach((code, k) => {
      const p = this.bankPads[this.bank][k];
      if (p) this.byKey.set(code, p);
      else this.byKey.delete(code);
    });
    this.paint();
  }

  // ------------------------------------------------------------------ the other controls
  private pace(v: number) {
    this.show.hand.pace = v;
    this.paint();
  }
  private setAlone(yes: boolean) {
    this.alone = yes;
    this.show.hand.setAlone(yes);
    this.show.world.fx.auto = !yes;
    this.play.dawn();
    this.render();
  }
  /** Put the few things that move about where this screen has room for them. */
  private arrange() {
    const shape: Shape = LOW.matches ? 'side' : NARROW.matches ? 'up' : 'wide';
    if (shape === this.shape) return;
    this.shape = this.body.dataset.shape = shape;
    // The header and the messages of the page make room as well.
    if (this.on) document.body.dataset.hand = shape;
    if (shape === 'wide') {
      this.tools.replaceChildren(this.bTake, h('span', { class: 'by', 'aria-hidden': 'true' }, 'Runs by itself'), this.either);
      this.master.append(this.bOff);
      this.tabBar.remove();
      return;
    }
    this.master.append(this.either, this.bTake);
    if (shape === 'side') {
      this.flashes.append(this.bOff);
      this.tools.replaceChildren(this.tabBar);
    } else {
      this.hits.append(this.bOff);
      this.tools.replaceChildren();
      this.looks.after(this.tabBar);
    }
  }
  /** Phones have room for one of the smaller groups at a time. */
  private turn(tab: Tab) {
    this.body.dataset.tab = tab;
    for (const b of this.tabs) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  }

  // ------------------------------------------------------------------ hands
  private hands() {
    const { body, play } = this;
    const padAt = (e: Event) => {
      const el = (e.target as Element).closest?.<HTMLButtonElement>('.hk');
      const p = el && !el.disabled ? this.padOf.get(el) : undefined;
      return p && { el: el!, p };
    };
    body.addEventListener('pointerdown', (e) => {
      const q = padAt(e);
      if (!q || e.button) return;
      play.press(q.p.item, `p${e.pointerId}`, q.p.flash, e.timeStamp);
      q.el.setPointerCapture(e.pointerId);
      if (e.pointerType === 'touch') navigator.vibrate?.(8);
    });
    window.addEventListener('pointerup', (e) => play.release(`p${e.pointerId}`, false, e.timeStamp));
    window.addEventListener('pointercancel', (e) => play.release(`p${e.pointerId}`, true, e.timeStamp));
    // A mouse must not leave the keyboard stuck on a pad.
    body.addEventListener('mousedown', (e) => padAt(e) && e.preventDefault());
    body.addEventListener('contextmenu', (e) => e.preventDefault());
    body.addEventListener('click', (e) => {
      const q = padAt(e);
      if (e.detail > 0) return void (document.activeElement instanceof HTMLButtonElement && body.contains(document.activeElement) && document.activeElement.blur());
      if (!q) return;
      // Neither a finger nor a key: something like a screen reader has pressed it.
      play.press(q.p.item, 'click', q.p.flash);
      if (q.p.flash || q.p.item.row === 'fx') setTimeout(() => play.release('click'), 400);
      else play.release('click');
    });
  }
  key(e: KeyboardEvent, down: boolean): boolean {
    const code = plain(e.code);
    if (!down) return this.play.release(code, false, e.timeStamp);
    // The key that has opened this room is not meant for the desk.
    if (e.timeStamp < this.since) return true;
    // While the command key is held, a Mac does not tell when other keys are let go.
    if (e.key === 'Meta') this.play.letGo();
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const t = e.target instanceof Element ? e.target : document.body;
    if (this.fader.el.contains(t) && this.fader.key(code)) return true;
    const among = t.closest('[role="radio"], [role="tab"]');
    if (among && code.startsWith('Arrow')) {
      const all = [...among.parentElement!.children] as HTMLElement[];
      const to = all[(all.indexOf(among as HTMLElement) + (code === 'ArrowRight' || code === 'ArrowDown' ? 1 : -1) + all.length) % all.length];
      to.click();
      to.focus();
      return true;
    }
    const focused = code === 'Enter' || code === 'Space' ? this.padOf.get(t.closest('.hk') ?? this.body) : undefined;
    const pad = focused ?? this.byKey.get(code);
    if (pad) {
      // Somebody has a keyboard after all: show them its letters.
      this.body.classList.add('typed');
      if (!e.repeat && !pad.el.disabled) this.play.press(pad.item, code, pad.flash, e.timeStamp);
      return true;
    }
    if (code === 'Escape') return this.walls.close();
    const run = BANK_UP.includes(code) ? () => this.flip(this.bank - 1)
      : BANK_DOWN.includes(code) ? () => this.flip(this.bank + 1)
      : code === ALL_OFF ? () => this.play.allOff()
      : code === SCREENS_AUTO ? () => this.play.screen(null)
      : code === SCREENS_WORDS ? () => this.walls.words()
      : code === SCREENS_PICTURES ? () => this.walls.pictures()
      : null;
    if (!run) return false;
    if (!e.repeat) run();
    return true;
  }

  // ------------------------------------------------------------------ drawing
  render() {
    if (!this.on) return;
    const { show } = this;
    for (const p of this.pads) if (p.item.row === 'fx') p.el.disabled = !this.play.can(p.item);
    this.bNothing.setAttribute('aria-checked', String(this.alone));
    this.bShow.setAttribute('aria-checked', String(!this.alone));
    const own = show.ownOn();
    this.bShow.textContent = own ? 'My show' : 'The show';
    // A new design makes no difference to a show somebody has planned.
    this.bTake.hidden = this.alone || own || !show.map;
    this.strip.set(this.alone);
    this.paint();
  }
  /** Light the lamps. */
  private paint() {
    const { play, show, self } = this;
    const rack = { look: play.looks, tint: play.tints, flash: play.lasers };
    for (const p of this.pads) {
      const { row, what, shelf } = p.item;
      const down = play.isDown(p.item, p.flash);
      const lamp: Lamp = { on: down, down, waits: false, self: false };
      if (row === 'fx') lamp.on = down || play.burns(p.item);
      else if (shelf === 'Flashes') lamp.on = show.hand.on.some((w) => w === what);
      else if (!p.flash) {
        const r = rack[row as 'look' | 'tint' | 'flash'];
        lamp.on = r.on.includes(what);
        lamp.waits = r.waits(what);
        lamp.self = !r.on.length && ((row === 'look' && self.look === what) || (row === 'tint' && self.tint === what));
      }
      p.light(lamp);
    }
    const look = play.looks.on[0];
    [...this.bankKeys.children].forEach((el, i) => el.classList.toggle('on', !!look && this.banks[i].looks.some((l) => l.what === look)));
    const plainColours = !play.tints.on.length;
    this.bSong.classList.toggle('on', plainColours);
    this.bSong.setAttribute('aria-pressed', String(plainColours));
    for (const b of this.paces) {
      const on = Number(b.dataset.pace) === show.hand.pace;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
    this.walls.render();
  }

  tick(dt: number) {
    const { show } = this;
    const busy = show.phase === 'loading' || show.phase === 'between';
    if (!busy && (show.map !== this.map || show.track !== this.track)) this.setUp();
    const jumped = this.takes.tick();
    this.play.tick(jumped);
    this.strip.tick(dt);
    this.slow -= dt;
    if (this.slow > 0) return;
    this.slow = 0.2;
    // A new take of the automatic show uses other looks.
    if (show.auto !== this.auto && show.map) {
      this.auto = show.auto;
      this.fillBanks();
    }
    const { runner } = show.world;
    const look = this.alone || !runner.cue ? '' : runner.cue.look.name;
    const tint = runner.pal.name;
    const { pace, level, alone } = show.hand;
    if (look !== this.self.look || tint !== this.self.tint || pace !== this.self.pace) {
      this.self = { look, tint, pace };
      this.paint();
    }
    // The other controls show what is true as well.
    if (level !== this.fader.value) this.fader.value = level;
    if (alone !== this.alone) {
      this.alone = alone;
      this.render();
    }
    this.walls.tick();
  }
}
