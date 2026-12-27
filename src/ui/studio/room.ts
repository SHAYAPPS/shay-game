import type { Show } from '../../app/Show';
import type { Interface } from '../Interface';

export type RoomName = 'plan' | 'hand';

/** What the studio offers to the rooms in it. */
export interface Frame {
  readonly show: Show;
  /** For `ui.toast(…)`. */
  readonly ui: Interface;
  /** Go to the other room, or back to the show with `null`. */
  go(to: RoomName | null): void;
  /** Call this when the panel has become taller or lower by itself; the stage moves to where it can be seen. */
  fit(): void;
}

/**
 * One of the two places where somebody makes a show of their own. The studio opens it with a song on stage, draws the
 * header with the transport, and passes on keys. All a room has to do is fill its `body`.
 */
export interface Room {
  readonly name: RoomName;
  /** Everything below the header. */
  readonly body: HTMLElement;
  /** Controls of this room in the header. */
  readonly tools: HTMLElement;
  /**
   * There is a song on stage to work on: `show.track`, `show.map`, `show.auto` and `show.plan` are set. Called when the
   * room is opened, and again whenever another song has come on stage. In "by hand" the map can be missing: then the
   * lights are following live sound, or a recording too long to be learned.
   */
  enter(): void;
  leave(): void;
  /** Every frame while the room is open. */
  tick(dt: number): void;
  /** Something about the show has changed: phase, plan, settings. */
  render(): void;
  /** A key was pressed or let go, before the studio looks at it. Return true when the room has used it. */
  key(e: KeyboardEvent, down: boolean): boolean;
  /** The window has lost the keyboard: nothing may stay stuck. */
  letGo(): void;
}
