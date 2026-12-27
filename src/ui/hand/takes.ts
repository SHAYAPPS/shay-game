import type { Show } from '../../app/Show';
import { clamp } from '../../core/math';
import type { Track } from '../../library/library';
import type { Item, Row } from '../../show/catalogue';
import { recommend } from '../../show/direct';
import { Grid, overdub, Take, type Clip } from '../../show/own';
import type { ShowPlan } from '../../show/types';

/** What somebody has played on one song. */
export interface Reel {
  track: Track;
  grid: Grid;
  /** The automatic show that was on stage then. */
  auto: ShowPlan;
  take: Take;
  /** The person has pressed something, and how often they did so while the music was playing. */
  touched: boolean;
  presses: number;
  /** A show ran underneath when something was last pressed. */
  over: boolean;
  /** Moment of the song, and of the clock, when somebody last looked. */
  at: number;
  seen: number;
  /** Goes up whenever something new has been written down. */
  n: number;
}

/** Writes down everything that is played, song by song, until the page closes. */
export class Takes {
  /** The song on stage. Live sound cannot be written down. */
  now: Reel | null = null;
  private readonly reels = new Map<string, Reel>();
  constructor(private readonly show: Show) {}

  /** The moment of the song the lights are at. `when` is the time of a key press, on the clock of the page. */
  time(when = performance.now()): number {
    const { show } = this;
    return show.phase === 'playing' ? Math.max(0, show.sig.t + clamp((when - show.heardAt) / 1000, -0.1, 0.1)) : show.sig.t;
  }
  /** Another song is on stage. Coming back to one goes on where it was left. */
  begin() {
    this.close();
    const { track, map, auto } = this.show;
    if (!track || !map || !auto) return;
    let r = this.reels.get(track.id);
    if (r?.grid.map !== map) r = { track, grid: new Grid(map), auto, take: new Take(), touched: false, presses: 0, over: false, at: 0, seen: 0, n: 0 };
    r.at = this.time();
    r.seen = performance.now();
    this.now = r;
    this.reels.set(track.id, r);
  }
  /** The song has gone, or the desk is being left. */
  close(): Reel | null {
    const r = this.now;
    this.now = null;
    if (!r) return null;
    r.take.stop(r.at);
    r.n++;
    // An evening can have many songs. Only those on which something was played are remembered.
    const { id } = r.track;
    if (!Takes.worth(r)) this.reels.delete(id);
    return r;
  }
  /** @returns true when the song has jumped to another place */
  tick(): boolean {
    const r = this.now;
    const { show } = this;
    if (!r || show.map !== r.grid.map) return false;
    if (show.auto) r.auto = show.auto;
    const now = performance.now();
    const t = this.time(now);
    const went = show.phase === 'playing' ? (now - r.seen) / 1000 : 0;
    const jumped = Math.abs(t - r.at - went) > 0.6;
    if (jumped) (r.take.jump(r.at, t), r.n++);
    r.at = t;
    r.seen = now;
    return jumped;
  }

  on(item: Item, t: number, more: Partial<Clip> = {}) {
    if (this.now) (this.now.take.on(item, t, more), this.now.n++);
  }
  off(row: Row, what: string, t: number) {
    if (this.now) (this.now.take.off(row, what, t), this.now.n++);
  }
  /** Everything that is on ends here. */
  cut() {
    if (this.now) (this.now.take.stop(this.time()), this.now.n++);
  }
  /** A stretch that is over already, like fire that went off again on every beat. */
  stretch(item: Item, t: number, end: number) {
    const r = this.now;
    if (!r) return;
    r.take.on({ ...item, shot: undefined }, t);
    r.take.off(item.row, item.what, Math.min(r.grid.map.duration, end));
    r.n++;
  }
  pressed(over: boolean) {
    const r = this.now;
    if (!r) return;
    r.touched = true;
    if (this.show.phase === 'playing') r.presses++;
    r.over = over;
  }

  /** Everything played on a song so far. */
  static clips = (r: Reel) => r.take.done(r.grid, r.at);
  /** Enough to be worth keeping: a few things, or one that has been on for a while. */
  static worth(r: Reel | null): r is Reel {
    if (!r?.touched || !r.take.size) return false;
    const [from, to] = r.take.span!;
    return r.presses > 2 || Math.max(to, r.at) - from > 8;
  }
  /**
   * Make it the person's own show for this song. `lay` puts it over the show they have already. When the automatic show
   * ran underneath, that comes along: what was seen is what is kept.
   */
  keep(r: Reel, lay: boolean) {
    const { show } = this;
    const played = Takes.clips(r);
    if (!played.length) return;
    const own = show.shows.get(r.track.id);
    const under = lay && own ? own.clips : r.over && !own?.on ? recommend(r.grid.map, r.auto) : [];
    show.shows.set(r.track.id, overdub(under, played));
    this.drop(r);
  }
  drop(r: Reel) {
    this.reels.delete(r.track.id);
    if (this.now === r) this.now = null;
  }
}
