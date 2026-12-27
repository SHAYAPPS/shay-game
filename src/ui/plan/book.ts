import type { Show } from '../../app/Show';
import type { SongMap } from '../../audio/analysis/types';
import { OWN_TINT } from '../../show/catalogue';
import { ghosts, recommend } from '../../show/direct';
import { Grid, History, type Clip } from '../../show/own';
import type { ShowPlan } from '../../show/types';
import { titleOf } from './words';

/** What is still moving is put on stage no more often than this, in milliseconds. */
const PACE = 100;

/**
 * The plan for one song while somebody works on it. Every change goes through here: what is still in the hand is only
 * shown (`draft`), what has been let go of is kept and can be taken back (`keep`).
 */
export class Book {
  /** The song it belongs to. */
  readonly id: string;
  readonly map: SongMap;
  readonly grid: Grid;
  private readonly steps: History<Clip[]>;
  private moving: Clip[] | null = null;
  private auto: ShowPlan | null = null;
  /** What the crew would do with the whole song. */
  recommended: Clip[] = [];
  /** The recommendations for places that are still empty. */
  ideas: Clip[] = [];
  /** Show these on the timeline. */
  hints = true;
  /** The person has decided how to start. */
  begun: boolean;
  /** Colours that came with the song or its cover. */
  private readonly songs = new Set<string>();
  private stagedAt = 0;
  private soon = 0;

  constructor(private readonly show: Show, private readonly changed: () => void) {
    this.id = show.track!.id;
    this.map = show.map!;
    this.grid = new Grid(this.map);
    const own = show.shows.get(this.id);
    this.steps = new History<Clip[]>(own?.clips ?? []);
    this.begun = own !== null;
    this.study();
  }

  /** What is to be seen: the plan, or what it will be when the hand lets go. */
  get clips(): Clip[] {
    return this.moving ?? this.steps.now;
  }
  /** What is kept. */
  get kept(): Clip[] {
    return this.steps.now;
  }
  get canUndo() {
    return this.steps.canUndo;
  }
  get canRedo() {
    return this.steps.canRedo;
  }
  /** Colours that belong to this song: nobody has mixed them. */
  ofSong(c: Clip): boolean {
    return c.what === OWN_TINT && this.songs.has(String(c.c));
  }
  /** What a clip is called. */
  name(c: Clip): string {
    return this.ofSong(c) ? 'From this song' : titleOf(c);
  }
  /** The person has chosen the automatic show, although there is a plan. */
  get off(): boolean {
    const s = this.show.shows.get(this.id);
    return s !== null && !s.on;
  }

  /** Something is in the hand: show what the plan would be. `null` puts everything back. */
  draft(clips: Clip[] | null) {
    if (clips === this.moving) return;
    this.moving = clips;
    this.think();
    this.stage(this.clips);
    this.changed();
  }
  /** A finished change. With `same` it belongs to the step before. */
  keep(clips: Clip[], same = false) {
    if (same) this.steps.undo();
    const was = this.steps.now;
    const held = this.moving !== null;
    this.moving = null;
    if (clips === was) {
      if (same) return this.write();
      if (held) this.stage(was);
      return this.settle();
    }
    this.steps.do(clips);
    this.write(same);
  }
  /** Start with nothing. */
  begin() {
    this.begun = true;
    this.light();
    this.settle();
  }
  undo() {
    if (!this.canUndo) return;
    this.moving = null;
    this.steps.undo();
    this.write();
  }
  redo() {
    if (!this.canRedo) return;
    this.moving = null;
    this.steps.redo();
    this.write();
  }
  private write(more = false) {
    this.begun = true;
    this.show.shows.set(this.id, this.steps.now);
    // A key that is held down changes the plan faster than the stage has to follow.
    this.stage(this.steps.now, !more);
    this.settle();
  }
  private settle() {
    this.think();
    this.changed();
  }

  /** Put the plan on stage as it is, for example when the room is opened. */
  light() {
    if (this.begun && !this.off) this.stage(this.clips, true);
  }
  private stage(clips: Clip[], now = false) {
    clearTimeout(this.soon);
    const left = now ? 0 : PACE - (performance.now() - this.stagedAt);
    const go = () => {
      this.stagedAt = performance.now();
      this.show.stage(clips);
    };
    if (left <= 0) go();
    else this.soon = window.setTimeout(go, left);
  }
  /** Nothing may come on stage any more: the room is being left. */
  close() {
    clearTimeout(this.soon);
    this.moving = null;
  }

  /** The show has changed: perhaps there is a new design, or the plan was changed on another device. */
  look() {
    const { show } = this;
    let news = false;
    if (show.auto !== this.auto) {
      this.study();
      // A new design puts itself on stage where nothing is planned yet.
      if (this.begun && !this.kept.length) this.light();
      news = true;
    }
    const theirs = show.shows.get(this.id)?.clips ?? [];
    if (!this.moving && theirs !== this.kept && (theirs.length || this.kept.length)) {
      this.steps.do(theirs);
      this.begun = true;
      this.think();
      news = true;
    }
    return news;
  }
  private study() {
    this.auto = this.show.auto;
    this.recommended = this.auto ? recommend(this.map, this.auto) : [];
    // Also those of earlier designs: what somebody has taken over from them is still not their own mix.
    for (const c of this.recommended) if (c.what === OWN_TINT) this.songs.add(String(c.c));
    this.think();
  }
  private think() {
    this.ideas = ghosts(this.clips, this.recommended, this.grid);
  }
}
