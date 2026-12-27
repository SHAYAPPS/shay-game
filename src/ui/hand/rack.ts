/** Pressed for longer than this, something lasts only as long as the finger stays on it. Milliseconds. */
export const HOLD = 340;

interface Finger {
  /** Which finger, or which key. */
  by: string;
  what: string;
  /** Pressing something that is on takes it off. */
  on: boolean;
  at: number;
  /** It never stays, however short the press. */
  flash: boolean;
}

/**
 * Things of which only a few can be on at once: one look, one set of colours, two lasers. Every press works at once. A
 * tap stays; a long press is undone when the finger is lifted, and what was on before comes back.
 */
export class Rack {
  /** On without a finger, the latest last. */
  stays: string[] = [];
  private fingers: Finger[] = [];
  constructor(private readonly room: number) {}

  /** What is on now, the latest last. */
  get on(): string[] {
    let list = this.stays;
    for (const f of this.fingers) {
      list = list.filter((w) => w !== f.what);
      if (f.on) list.push(f.what);
    }
    return list.slice(-this.room);
  }
  /** Every finger that is on something here. */
  get hands() {
    return this.fingers.map((f) => f.by);
  }
  isDown(what: string, flash = false) {
    return this.fingers.some((f) => f.what === what && f.flash === flash);
  }
  /** Made room for something that is only held, and will be back. */
  waits(what: string) {
    return this.stays.includes(what) && !this.on.includes(what) && !this.fingers.some((f) => f.what === what);
  }

  press(what: string, by: string, at: number, flash = false) {
    this.fingers.push({ by, what, on: flash || !this.on.includes(what), at, flash });
  }
  /**
   * @param lost the finger was not lifted: the window went away, or the browser took it for something else
   * @returns what the press has turned out to be, or null when this finger was not on anything here
   */
  release(by: string, at: number, lost = false): 'tap' | 'hold' | 'gone' | null {
    const i = this.fingers.findIndex((f) => f.by === by);
    if (i < 0) return null;
    const [f] = this.fingers.splice(i, 1);
    if (lost || f.flash) return 'gone';
    if (at - f.at >= HOLD) return 'hold';
    this.stays = this.stays.filter((w) => w !== f.what);
    if (f.on) this.stays.push(f.what);
    this.stays = this.stays.slice(-this.room);
    // The latest press counts: fingers that were there before have been overtaken.
    if (this.room === 1) this.fingers.splice(0, i);
    return 'tap';
  }
  clear() {
    this.stays = [];
    this.fingers = [];
  }
}
