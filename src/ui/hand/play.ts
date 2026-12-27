import type { Show } from '../../app/Show';
import { itemOf, WORDS, type Item } from '../../show/catalogue';
import { lookNamed } from '../../show/direct';
import type { FlashKind, FxKind, Look } from '../../show/types';
import { Rack } from './rack';
import type { Takes } from './takes';

/** Even the quickest tap on a flash has to be seen. Milliseconds. */
const BLINK = 110;
/** Beats over which the lamps go down when everything is switched off. */
const DUSK = 4;
/** A shell climbs for so many seconds before it bursts, and the burst is the moment that counts in a plan. */
const CLIMB: Partial<Record<FxKind, number>> = { firework: 1.5 };
/** Beats until something without a rhythm of its own has to be set off again to go on. */
const AGAIN: Partial<Record<FxKind, number>> = { spark: 6, waterfall: 12, confetti: 8 };
/** For so long something can be seen once it has been set off: seconds, or beats where it keeps time with the song. */
const LASTS: Partial<Record<FxKind, number>> = { flame: 0.6, fireball: 1, co2: 1, confetti: 3.5, streamer: 2.5, firework: 3.5, comet: 1.5 };
const DARK = 'Only screens';
/** Stands for the finger on things that were not put on here. */
const ELSEWHERE = '';

interface Flash {
  by: string;
  what: string;
  at: number;
  /** When it goes out; not before the finger is lifted. */
  end: number;
}
interface Fire {
  by: string;
  item: Item;
  /** Beats from one shot to the next, and the beat of the next one. */
  step: number;
  next: number;
  /** Moments of the song of the first and the latest shot. */
  from: number;
  last: number;
  shots: number;
}

/** The hands on the desk: what is pressed, what stays on, and what that means for the stage. */
export class Play {
  readonly looks = new Rack(1);
  readonly tints = new Rack(1);
  readonly lasers = new Rack(2);
  private readonly racks = [this.looks, this.tints, this.lasers];
  /** The picture or the words that were put on the big screens. */
  wall: { what: string; text?: string } | null = null;
  /** Something on the desk has to look different. */
  onChange: () => void = () => {};
  /** Somebody has held something down who has never tapped anything: perhaps they expected it to stay. */
  onHeld: () => void = () => {};
  private tapped = false;
  private flashes: Flash[] = [];
  private fires: Fire[] = [];
  /** Until when every kind of fire can be seen. */
  private readonly burning = new Map<string, number>();
  /** The last variant of every look, so that the one that comes back is the one that was there. */
  private readonly variants = new Map<string, Look>();
  /** When the lamps have gone down after "everything off". */
  private dusk = 0;
  /** The state of the stage the desk was last compared with. */
  private seen = 0;

  constructor(private readonly show: Show, private readonly takes: Takes) {}

  // ------------------------------------------------------------------ fingers
  /** @param flash never stays on, whatever it is */
  press(item: Item, by: string, flash = false, at = performance.now()) {
    if (this.holds(by) || !this.can(item)) return;
    this.follow();
    this.takes.pressed(!this.show.hand.alone);
    const { what } = item;
    if (item.row === 'fx') this.light(item, by, at);
    else if (item.row === 'look') this.looks.press(what, by, at, flash);
    else if (item.row === 'tint') this.tints.press(what, by, at, flash);
    else if (item.shelf === 'Lasers') this.lasers.press(what, by, at, flash);
    else this.flashes.push({ by, what, at, end: Infinity });
    this.sync(at);
  }
  /** @returns whether this finger was on anything */
  release(by: string, lost = false, at = performance.now()): boolean {
    const f = this.flashes.find((q) => q.by === by && q.end === Infinity);
    const fire = this.fires.find((q) => q.by === by);
    if (f) {
      f.end = f.at + BLINK;
      // Pressing it also ends a flash that somebody else has left on.
      this.flashes = this.flashes.filter((q) => q.end > at && (q.by !== ELSEWHERE || q.what !== f.what));
    }
    if (fire) this.burnt(fire);
    const press = this.racks.map((r) => r.release(by, at, lost)).find((q) => q);
    if (!press && !f && !fire) return false;
    if (press === 'hold' && !this.tapped) this.onHeld();
    // Told once, or found out.
    this.tapped ||= press === 'tap' || press === 'hold';
    this.sync(at);
    return true;
  }
  private holds(by: string) {
    return this.flashes.some((q) => q.by === by && q.end === Infinity) || this.fires.some((q) => q.by === by) || this.racks.some((r) => r.hands.includes(by));
  }
  /** Nobody touches anything any more. What stays on without a finger stays. */
  letGo() {
    const at = performance.now();
    for (const r of this.racks) for (const by of r.hands) r.release(by, at, true);
    this.flashes.length = 0;
    for (const f of [...this.fires]) this.burnt(f);
    this.sync(at);
  }
  isDown(item: Item, flash = false) {
    if (item.row === 'fx') return this.fires.some((f) => f.item === item);
    if (item.shelf === 'Flashes') return this.flashes.some((f) => f.what === item.what);
    return (item.row === 'look' ? this.looks : item.row === 'tint' ? this.tints : this.lasers).isDown(item.what, flash);
  }
  /** Fire that was set off here can still be seen. */
  burns(item: Item) {
    return this.burning.has(item.what);
  }
  /** Is there anything on this stage that can do it, and is it allowed to? */
  can(item: Item) {
    if (item.row !== 'fx') return true;
    const cold = item.what === 'confetti' || item.what === 'streamer' || item.what === 'co2';
    return (cold || this.show.settings.pyro) && this.show.world.fx.can(item.what as FxKind);
  }

  // ------------------------------------------------------------------ the big screens
  screen(what: string | null, text?: string) {
    this.takes.pressed(!this.show.hand.alone);
    this.wall = what ? { what, text } : null;
    const { hand } = this.show;
    const t = this.takes.time();
    if (this.wall) {
      const item = itemOf('wall', what!)!;
      hand.put(item, { text });
      this.takes.on(item, t, text ? { text } : {});
    } else {
      this.takes.off('wall', '', t);
      hand.drop('wall');
    }
    this.onChange();
  }

  // ------------------------------------------------------------------ fire and paper
  private light(item: Item, by: string, at: number) {
    const { meter } = this.show.sig;
    const step = item.shot ? (item.shot.every === 'bar' ? meter : 1) : (AGAIN[item.what as FxKind] ?? meter * 2);
    const f: Fire = { by, item, step, next: 0, from: 0, last: 0, shots: 0 };
    this.fires.push(f);
    this.shoot(f, at);
    // From here it goes on in step with the song, wherever between two beats the first one was.
    f.next = Math.round(this.show.sig.beat) + step;
  }
  private shoot(f: Fire, at = performance.now()) {
    const kind = f.item.what as FxKind;
    this.show.fire(kind);
    const { spb } = this.show.sig;
    this.burning.set(kind, at + 1000 * (LASTS[kind] ?? AGAIN[kind]! * spb));
    // While the music stands still this is only trying things out.
    if (this.show.phase !== 'playing') return;
    const t = this.takes.time(at) + (CLIMB[kind] ?? 0);
    if (!f.shots++) f.from = t;
    f.last = t;
  }
  /** The finger is gone: write down what it did as one piece. */
  private burnt(f: Fire) {
    this.fires = this.fires.filter((q) => q !== f);
    this.note(f);
  }
  private note(f: Fire) {
    if (!f.shots) return;
    const { spb } = this.show.sig;
    if (f.item.shot && f.shots === 1) this.takes.on(f.item, f.from);
    else this.takes.stretch(f.item, f.from, f.last + f.step * spb * (f.item.shot ? 0.85 : 1));
    f.shots = 0;
  }

  // ------------------------------------------------------------------ everything off
  /** All that was put on goes, and the lamps go down softly. */
  allOff() {
    const { hand, world } = this.show;
    const lit = hand.alone && hand.look !== null && hand.names.look !== null;
    for (const r of this.racks) r.clear();
    this.flashes.length = 0;
    for (const f of [...this.fires]) this.burnt(f);
    if (this.wall) this.screen(null);
    this.sync();
    if (!lit) return;
    // A dark look that comes up slowly, with the screens left as they are.
    hand.look = { ...lookNamed(DARK), screens: world.runner.cue?.look.screens ?? 'groove' };
    hand.fade = DUSK;
    hand.n++;
    this.dusk = performance.now() + DUSK * this.show.sig.spb * 1000 + 400;
  }

  /** The lamps have gone down, or nobody wants to wait for that. */
  dawn() {
    if (this.dusk && !this.show.hand.names.look) this.show.hand.drop('look');
    this.dusk = 0;
  }

  /** Back to the colours of the song. */
  bare() {
    this.takes.pressed(!this.show.hand.alone);
    this.tints.clear();
    this.sync();
  }

  // ------------------------------------------------------------------ the stage
  /** Bring the stage in line with the desk, and write down every change. */
  private sync(at = performance.now()) {
    const { show, takes } = this;
    const { hand } = show;
    const t = takes.time(at);
    const [look = null] = this.looks.on;
    if (look !== hand.names.look) {
      if (look) {
        const back = this.looks.stays.includes(look) ? this.variants.get(look) : undefined;
        const item = itemOf('look', look)!;
        hand.put(item);
        if (back) hand.look = back;
        else this.variants.set(look, hand.look!);
        takes.on(item, t, hand.fade ? { fade: hand.fade } : {});
      } else {
        takes.off('look', hand.names.look!, t);
        hand.drop('look');
      }
      this.dusk = 0;
    }
    const [tint = null] = this.tints.on;
    if (tint !== hand.names.tint) {
      if (tint) {
        const item = itemOf('tint', tint)!;
        hand.put(item);
        takes.on(item, t);
      } else {
        takes.off('tint', hand.names.tint!, t);
        hand.drop('tint');
      }
    }
    const want = new Set([...this.lasers.on, ...this.flashes.map((f) => f.what)]);
    for (const w of [...hand.on]) if (!want.has(w)) {
      hand.drop('flash', w);
      takes.off('flash', w, t);
    }
    for (const w of want) if (!hand.on.includes(w as FlashKind)) {
      const item = itemOf('flash', w)!;
      hand.put(item);
      takes.on(item, t);
    }
    this.onChange();
  }
  /** Whoever has changed what is on, the desk shows what is true, and writes it down as well. */
  private follow() {
    const { hand } = this.show;
    if (hand.n === this.seen) return;
    this.seen = hand.n;
    const { look, tint, wall } = hand.names;
    const flashes = hand.on.filter((w) => itemOf('flash', w)?.shelf === 'Flashes');
    const lasers = hand.on.filter((w) => itemOf('flash', w)?.shelf === 'Lasers');
    const list = (...all: (string | null | undefined)[]) => all.map((w) => w ?? '').sort().join();
    const here = [list(this.looks.on[0]), list(this.tints.on[0]), list(this.wall?.what), list(...this.lasers.on), list(...new Set(this.flashes.map((f) => f.what)))];
    if (here.join('|') === [list(look), list(tint), list(wall), list(...lasers), list(...flashes)].join('|')) return;
    this.takes.cut();
    for (const r of this.racks) r.clear();
    this.looks.stays = look ? [look] : [];
    this.tints.stays = tint ? [tint] : [];
    this.lasers.stays = lasers;
    this.flashes = flashes.map((what) => ({ by: ELSEWHERE, what, at: performance.now(), end: Infinity }));
    this.wall = wall ? { what: wall, text: hand.say ?? undefined } : null;
    this.carryOn();
    this.onChange();
  }
  /** Another song: what is on goes on, and is written down for that song from here. */
  carryOn() {
    const { hand } = this.show;
    const t = this.takes.time();
    if (hand.names.look) this.takes.on(itemOf('look', hand.names.look)!, t);
    if (hand.names.tint) this.takes.on(itemOf('tint', hand.names.tint)!, t);
    if (this.wall) this.takes.on(itemOf('wall', this.wall.what)!, t, this.wall.what === WORDS ? { text: this.wall.text } : {});
    for (const w of hand.on) this.takes.on(itemOf('flash', w)!, t);
  }
  /** Leave the desk: everything is off, at once. */
  reset() {
    for (const r of this.racks) r.clear();
    this.flashes.length = 0;
    this.fires.length = 0;
    this.wall = null;
    this.dusk = 0;
    this.burning.clear();
    this.variants.clear();
  }

  /** @param jumped the song has just gone to another place */
  tick(jumped: boolean) {
    const now = performance.now();
    this.follow();
    if (this.flashes.some((f) => f.end <= now)) {
      this.flashes = this.flashes.filter((f) => f.end > now);
      this.sync(now);
    }
    if (this.dusk && now > this.dusk) this.dawn();
    const { beat } = this.show.sig;
    let out = false;
    for (const [what, end] of this.burning) if (end <= now) out = this.burning.delete(what);
    if (out) this.onChange();
    for (const f of this.fires) {
      if (jumped) this.note(f);
      // The beat has gone back: another place in the song, or live sound that is counted anew.
      if (jumped || f.next - beat > f.step * 1.6) f.next = Math.ceil(beat);
      if (beat < f.next) continue;
      this.shoot(f, now);
      f.next += f.step * (1 + Math.floor((beat - f.next) / f.step));
    }
  }
}
