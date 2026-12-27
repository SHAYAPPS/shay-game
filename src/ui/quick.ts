import type { Show } from '../app/Show';
import type { Overrides } from '../show/runner';
import type { FxKind } from '../show/types';

type Light = 'strobe' | 'blind' | 'laser' | 'white' | 'black';
const KEYS: Record<string, Light | FxKind> = { 1: 'strobe', 2: 'blind', 3: 'laser', 4: 'white', 5: 'black', 6: 'flame', 7: 'co2', 8: 'spark', 9: 'confetti', 0: 'firework' };
const LIGHTS = new Set<string>(['strobe', 'blind', 'laser', 'white', 'black']);

/** The number keys: a little extra on top of the show at any time, without opening anything. */
export class QuickKeys {
  private readonly held = new Map<string, Light>();
  private readonly show: Show;
  constructor(show: Show) {
    this.show = show;
  }
  /** `by` tells apart the two rows of digits on a big keyboard. */
  press(digit: string, by: string) {
    const k = KEYS[digit];
    if (!LIGHTS.has(k)) return this.show.fire(k as FxKind);
    this.held.set(by, k as Light);
    this.light();
  }
  release(by: string) {
    if (this.held.delete(by)) this.light();
  }
  /** The window lost the keyboard: nothing may stay stuck on. */
  letGo() {
    this.held.clear();
    this.light();
  }
  private light() {
    const on = new Set(this.held.values());
    const o: Overrides = this.show.over;
    for (const k of ['strobe', 'blind', 'laser', 'white', 'black'] as const) o[k] = on.has(k);
  }
}
