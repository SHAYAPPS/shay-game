import type { World } from '../World';
import { h } from './dom';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Goes down while the crew moves to another venue: building one takes a moment and is no sight. */
export class Curtain {
  private readonly el = h('div', { class: 'veil', 'aria-hidden': 'true' });
  /** What stands behind it, as a word that says whether anything has to change. */
  private room: string;

  constructor(private readonly world: World, room: string) {
    this.room = room;
    document.getElementById('view')!.after(this.el);
  }
  /** Resolves when the new room can be seen, or at once when it already stands. */
  async change(room: string, job: () => void) {
    if (room === this.room) return;
    this.room = room;
    const { world } = this;
    this.el.classList.add('down');
    await wait(300);
    if (room !== this.room) return;
    world.hold = true;
    job();
    // Let the page breathe between building and drawing.
    await wait(0);
    await world.warm();
    if (room !== this.room) return;
    world.hold = false;
    await wait(60);
    this.el.classList.remove('down');
  }
  /** The place looks different now, whatever it is called. */
  is(room: string) {
    return this.room === room;
  }
}
