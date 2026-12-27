import { h } from '../dom';
import type { Frame, Room } from '../studio/room';

/** Stand-in until the pads are here. */
export class HandRoom implements Room {
  readonly name = 'hand';
  readonly body = h('div', { class: 'hand' });
  readonly tools = h('div', null);
  constructor(private readonly frame: Frame) {}
  enter() {
    this.frame.show.handsOn(true, true);
    this.body.textContent = `By hand for ${this.frame.show.track?.title ?? 'live sound'}`;
  }
  leave() {}
  tick() {}
  render() {}
  key() {
    return false;
  }
  letGo() {}
}
