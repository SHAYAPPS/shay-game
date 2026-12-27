import { itemOf, WORDS, type Item } from './catalogue';
import { lookNamed, tintNamed } from './direct';
import type { Clip } from './own';
import type { FlashKind, Look, Palette } from './types';

/**
 * What somebody has put on stage by hand, on top of whatever plan is running. The stage reads it every frame; `n` goes
 * up with every change.
 */
export class Hand {
  n = 1;
  /** Nothing else is lit: the plan underneath only tells the crowd, the cameras and the screens how the song goes. */
  alone = false;
  look: Look | null = null;
  /** Beats over which the look comes up. */
  fade = 0;
  /** Beats over which a look that builds does so; other looks do not care. */
  beats = 32;
  pal: Palette | null = null;
  wall: string | null = null;
  say: string | null = null;
  /** The grand master: how bright everything is, 0..1. */
  level = 1;
  /** How fast lamps and patterns move: 0.5, 1 or 2. */
  pace = 1;
  /** Lasers, strobe, blinders, white and black that are on now, the latest last. */
  readonly on: FlashKind[] = [];
  private seed = 1;

  /** Names of what is on, for buttons. */
  names: { look: string | null; tint: string | null; wall: string | null } = { look: null, tint: null, wall: null };

  setAlone(yes: boolean) {
    if (this.alone === yes) return;
    this.alone = yes;
    this.n++;
  }
  /** Put something on. Shots are not for here: `Show.fire` does those. */
  put(item: Item, more: Partial<Clip> = {}) {
    if (item.row === 'look') {
      this.look = lookNamed(item.what, 0.95, ++this.seed);
      this.names.look = item.what;
      this.fade = more.fade ?? (item.shelf === 'Big moments' ? 0 : item.shelf === 'Calm' ? 1.5 : 0.5);
      this.beats = item.bars * 4;
    } else if (item.row === 'tint') {
      this.pal = tintNamed(item.what, more.c);
      this.names.tint = item.what;
    } else if (item.row === 'wall') {
      this.say = item.what === WORDS ? more.text?.trim() || null : null;
      this.wall = item.what === WORDS ? null : item.what;
      this.names.wall = item.what;
    } else if (item.row === 'flash') {
      const k = item.what as FlashKind;
      if (!this.on.includes(k)) this.on.push(k);
    }
    this.n++;
  }
  /** Take something off again. For lights, colours and screens the name does not matter: only one can be on. */
  drop(row: Item['row'], what?: string) {
    if (row === 'look') this.look = this.names.look = null;
    else if (row === 'tint') this.pal = this.names.tint = null;
    else if (row === 'wall') this.wall = this.say = this.names.wall = null;
    else if (row === 'flash') {
      const i = this.on.indexOf(what as FlashKind);
      if (i < 0) return;
      this.on.splice(i, 1);
    }
    this.n++;
  }
  clear() {
    this.look = this.pal = this.wall = this.say = null;
    this.names = { look: null, tint: null, wall: null };
    this.on.length = 0;
    this.n++;
  }
  /** Everything off, and the master and the speed back to normal. */
  reset() {
    this.clear();
    this.level = this.pace = 1;
  }
  get empty() {
    return !this.look && !this.pal && !this.wall && !this.say && !this.on.length;
  }
}
/** Try something out without putting it into the plan. */
export function trial(hand: Hand, row: Item['row'], what: string, more: Partial<Clip> = {}) {
  hand.clear();
  const item = itemOf(row, what);
  if (item) hand.put(item, more);
  else if (row === 'tint' && more.c) {
    hand.pal = tintNamed(what, more.c);
    hand.names.tint = what;
    hand.n++;
  }
}
