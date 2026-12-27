import { h } from '../dom';
import type { Frame, Room } from '../studio/room';

/** Stand-in until the timeline is here. */
export class Plan implements Room {
  readonly name = 'plan';
  readonly body = h('div', { class: 'plan' });
  readonly tools = h('div', null);
  constructor(private readonly frame: Frame) {}
  enter() {
    this.body.textContent = `Plan for ${this.frame.show.track?.title}`;
  }
  leave() {}
  tick() {}
  render() {}
  key() {
    return false;
  }
  letGo() {}
}
