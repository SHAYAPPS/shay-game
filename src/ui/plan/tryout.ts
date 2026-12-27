import type { Show } from '../../app/Show';
import { itemOf } from '../../show/catalogue';
import { trial } from '../../show/hand';
import { onAt, type Clip } from '../../show/own';
import type { FxKind } from '../../show/types';

type Part = Omit<Clip, 'id'>;
/** Whole scenes are tried out in this many seconds. */
const TRAILER = 3.4;
/** A look that builds up does so in this many beats while somebody is only trying it. */
const QUICK = 10;

/** Shows things on the real stage while somebody points at them, without putting them into the plan. */
export class Tryout {
  private readonly later: number[] = [];
  private on = false;

  constructor(private readonly show: Show, private readonly clips: () => Clip[]) {}

  /** One thing. `wait` in milliseconds keeps a mouse that only passes by from setting off fireworks. */
  one(c: Part, wait = 0) {
    this.clear();
    this.on = true;
    this.at(wait, () => {
      const { hand } = this.show;
      if (c.row === 'fx') {
        // Fire shines by itself, and best in the dark. Paper and fog need some light to be seen in.
        if (['confetti', 'streamer', 'co2'].includes(c.what)) this.light('Cross light');
        return this.fire(c);
      }
      trial(hand, c.row, c.what, c);
      if (c.row === 'look' && itemOf('look', c.what)?.shelf === 'Building up') hand.beats = QUICK;
      // Colours need lamps to be seen on.
      if (c.row === 'tint') this.light();
    });
  }
  /** Several things that belong together: the whole scene in a few seconds, like a trailer. */
  scene(list: Part[], wait = 0) {
    this.clear();
    if (!list.length) return;
    this.on = true;
    const { hand } = this.show;
    const from = Math.min(...list.map((c) => c.t));
    const long = Math.max(0.1, Math.max(...list.map((c) => c.end)) - from);
    // Something short is shown as it is.
    const k = Math.min(1, TRAILER / long) * 1000;
    for (const c of list) {
      const item = itemOf(c.row, c.what);
      const at = wait + (c.t - from) * k;
      if (c.row === 'fx') this.at(at, () => this.fire(c));
      else if (c.row === 'flash') {
        this.at(at, () => item && hand.put(item, c));
        this.at(at + Math.max(260, Math.min(1200, (c.end - c.t) * k)), () => hand.drop('flash', c.what));
      } else if (item) {
        this.at(at, () => {
          hand.put(item, c);
          if (c.row === 'look') hand.beats = QUICK;
        });
      }
    }
  }
  /** Everything back to the plan. */
  clear() {
    for (const id of this.later.splice(0)) clearTimeout(id);
    if (!this.on) return;
    this.on = false;
    this.show.hand.clear();
  }

  private at(ms: number, run: () => void) {
    if (ms <= 0) run();
    else this.later.push(window.setTimeout(run, ms));
  }
  /** Lamps for something that cannot be seen without them, where none are planned. */
  private light(look = 'Anthem') {
    if (!onAt(this.clips(), 'look', this.show.position)) this.show.hand.put(itemOf('look', look)!);
  }
  fire(c: Part) {
    this.show.fire(c.what as FxKind, c.pat === 'alt' ? 'odd' : (c.pat ?? 'all'), c.power ?? 1);
  }
}
