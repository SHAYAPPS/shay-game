import { clamp, sat } from '../core/math.ts';
import { BIG, type Chart, type Lane, type Level, type Note } from './chart.ts';

export type Grade = 'perfect' | 'great' | 'good';
export const GRADES: Grade[] = ['perfect', 'great', 'good'];

/** How far off a press may be, in seconds, for each grade. */
export const WINDOWS: Record<Level, [number, number, number]> = {
  easy: [0.062, 0.11, 0.155],
  normal: [0.05, 0.092, 0.135],
  hard: [0.043, 0.08, 0.115],
};
const POINTS: Record<Grade, number> = { perfect: 100, great: 75, good: 45 };
const BIG_POINTS: Record<Grade, number> = { perfect: 600, great: 480, good: 320 };
/** Points per second while a long note is held. */
const HOLD = 90;
/** Hits in a row needed for double, triple and quadruple points. */
export const STEPS = [10, 25, 50];
export const multiplier = (streak: number) => 1 + STEPS.filter((s) => streak >= s).length;

/** What a hit is worth for the stars. Points have multipliers and are for showing off; stars only ask how well it was played. */
const WORTH: Record<Grade, number> = { perfect: 1, great: 0.92, good: 0.66 };
const BIG_WORTH = 6;
/** Hits during Showtime count this much more. */
const SHOW_WORTH = 1.4;
/** Share of everything in the song that earns each star. */
export const STARS = [0.35, 0.55, 0.72, 0.87, 1];
export const starsFor = (share: number) => STARS.filter((s) => share >= s).length;

export type Happening =
  | { kind: 'hit'; note: Note; grade: Grade; off: number; points: number }
  | { kind: 'miss'; note: Note }
  /** Let go too early. */
  | { kind: 'drop'; note: Note }
  | { kind: 'held'; note: Note }
  /** A press with nothing there. */
  | { kind: 'stray'; lane: Lane | typeof BIG }
  | { kind: 'streak'; streak: number }
  | { kind: 'lost'; streak: number }
  | { kind: 'full' }
  | { kind: 'showtime'; on: boolean };

export interface Result {
  score: number;
  /** How well it was played, about 0..1. */
  share: number;
  stars: number;
  perfect: number;
  great: number;
  good: number;
  missed: number;
  /** Everything there was to hit. */
  total: number;
  bigs: number;
  bigTotal: number;
  best: number;
  showtimes: number;
}

type State = 0 | 1 | 2 | 3;
const WAITING: State = 0;
const HOLDING: State = 1;
const DONE: State = 2;
const GONE: State = 3;

/** A long note is worth a tap, plus this much for holding it to the end. */
const HELD_WORTH = 1;
const worth = (n: Note) => (n.lane === BIG ? BIG_WORTH : 1) + (n.end > n.t ? HELD_WORTH : 0);

/** Keeps score of one performance. Knows nothing about screens or sound, only about times. */
export class Judge {
  readonly notes: Note[];
  /** Waiting, being held, done or missed, one per note. */
  readonly state: Uint8Array;
  score = 0;
  streak = 0;
  best = 0;
  /** The mood of the crowd, 0..1. */
  crowd = 0.34;
  /** The crowd is at boiling point and Showtime can start. */
  full = false;
  /** Seconds when Showtime ends; before that every point counts double. */
  showEnd = -1;
  readonly count = { perfect: 0, great: 0, good: 0, missed: 0, bigs: 0, showtimes: 0 };
  /** Everything there is to earn, and what has been earned so far. */
  private readonly par: number;
  private earned = 0;
  readonly out: Happening[] = [];

  /** Seconds. */
  private readonly long: number;
  /** A slip costs one step of the multiplier, not the whole streak. */
  private readonly gentle: boolean;
  private readonly windows: [number, number, number];
  private readonly lists: number[][] = [[], [], [], [], []];
  private readonly next = [0, 0, 0, 0, 0];
  private readonly holding = [-1, -1, -1, -1];
  private readonly step: number;
  private wild = 0;
  private wildAt = 0;
  private at = -1;
  /** Points already given for the note being held, per lane. */
  private readonly given = [0, 0, 0, 0];

  /** @param bar length of a bar in seconds, @param bars how many of them Showtime lasts */
  constructor(chart: Chart, bar: number, bars = 8) {
    this.long = bar * bars;
    this.notes = chart.notes;
    this.state = new Uint8Array(chart.notes.length);
    this.windows = WINDOWS[chart.level];
    chart.notes.forEach((n, i) => this.lists[n.lane].push(i));
    // Good playing brings the crowd to the boil three times or so in a song.
    this.step = 1 / clamp(chart.notes.length * 0.3, 20, 170);
    this.gentle = chart.level === 'easy';
    this.par = chart.notes.reduce((s, n) => s + worth(n), 0);
  }

  get showing() {
    return this.at < this.showEnd;
  }
  /** What the next hit is multiplied by. */
  get times() {
    return multiplier(this.streak) * (this.showing ? 2 : 1);
  }
  get share() {
    return this.par ? this.earned / this.par : 0;
  }
  get finished() {
    return this.state.every((s) => s >= DONE);
  }
  /** Which note this lane is holding down, or -1. */
  held(lane: Lane) {
    return this.holding[lane];
  }

  private cheer(v: number) {
    const was = this.crowd;
    this.crowd = clamp(this.crowd + v * this.step, this.showing ? 0.92 : 0, 1);
    if (this.crowd >= 1 && !this.full && !this.showing) {
      this.full = true;
      this.out.push({ kind: 'full' });
    }
    // Once it boils it stays ready for a while, even through a slip or two.
    if (this.full && was >= 0.72 && this.crowd < 0.72) this.full = false;
  }
  private lose() {
    if (this.streak >= STEPS[0]) this.out.push({ kind: 'lost', streak: this.streak });
    this.streak = this.gentle ? (STEPS[multiplier(this.streak) - 3] ?? 0) : 0;
  }

  /** A button goes down at a moment of the song. */
  press(lane: Lane | typeof BIG, t: number) {
    this.advance(t);
    const list = this.lists[lane];
    const [w1, w2, w3] = this.windows;
    let i = this.next[lane];
    while (i < list.length && this.state[list[i]] !== WAITING) i++;
    this.next[lane] = i;
    // Two notes close together: a late press belongs to the nearer one.
    if (i + 1 < list.length) {
      const a = this.notes[list[i]].t;
      const b = this.notes[list[i + 1]].t;
      if (t - a > w2 && Math.abs(t - b) < t - a && this.state[list[i + 1]] === WAITING) {
        this.miss(list[i]);
        i++;
        this.next[lane] = i;
      }
    }
    const id = i < list.length ? list[i] : -1;
    const n = id >= 0 ? this.notes[id] : null;
    const off = n ? t - n.t : 9;
    if (!n || Math.abs(off) > w3) {
      this.stray(lane, t);
      return false;
    }
    const d = Math.abs(off);
    const grade: Grade = d <= w1 ? 'perfect' : d <= w2 ? 'great' : 'good';
    this.count[grade]++;
    this.streak++;
    this.best = Math.max(this.best, this.streak);
    const m = this.times;
    const points = (n.lane === BIG ? BIG_POINTS[grade] * (0.5 + 0.5 * n.power) : POINTS[grade]) * m;
    this.score += points;
    this.earned += (n.lane === BIG ? BIG_WORTH : 1) * WORTH[grade] * (this.showing ? SHOW_WORTH : 1);
    if (n.lane === BIG) this.count.bigs++;
    this.cheer((grade === 'perfect' ? 1.15 : grade === 'great' ? 1 : 0.6) * (n.lane === BIG ? 6 : 1));
    if (n.end > n.t) {
      this.state[id] = HOLDING;
      this.holding[lane] = id;
      this.given[lane] = n.t;
    } else this.state[id] = DONE;
    this.out.push({ kind: 'hit', note: n, grade, off, points });
    if (STEPS.includes(this.streak) || (this.streak >= 100 && this.streak % 50 === 0)) this.out.push({ kind: 'streak', streak: this.streak });
    return true;
  }

  /** A button comes up. */
  release(lane: Lane, t: number) {
    this.advance(t);
    const id = this.holding[lane];
    if (id < 0) return;
    this.holding[lane] = -1;
    const n = this.notes[id];
    this.state[id] = DONE;
    // Letting go a touch early is fine.
    if (t < n.end - 0.22) {
      this.cheer(-0.8);
      this.out.push({ kind: 'drop', note: n });
    } else this.out.push({ kind: 'held', note: n });
  }

  /** The crowd is boiling: spend it on eight bars of everything. */
  showtime(t: number) {
    if (!this.full || this.showing) return false;
    this.full = false;
    this.crowd = 1;
    this.at = Math.max(this.at, t);
    this.showEnd = t + this.long;
    this.count.showtimes++;
    this.out.push({ kind: 'showtime', on: true });
    return true;
  }

  private stray(lane: Lane | typeof BIG, t: number) {
    this.wild = this.wild * Math.exp(-(t - this.wildAt) / 1.2) + 1;
    this.wildAt = t;
    this.cheer(-0.5);
    // One nervous finger costs little; hammering on everything does.
    if (this.wild > 3.2) this.lose();
    this.out.push({ kind: 'stray', lane });
  }
  private miss(id: number) {
    const n = this.notes[id];
    this.state[id] = GONE;
    this.count.missed++;
    this.lose();
    this.cheer(n.lane === BIG ? -6 : -2);
    this.out.push({ kind: 'miss', note: n });
  }

  /** The song has moved on to `t`. */
  advance(t: number) {
    if (t <= this.at) return;
    const was = this.at;
    const late = this.windows[2];
    for (let lane = 0; lane < 5; lane++) {
      const list = this.lists[lane];
      let i = this.next[lane];
      while (i < list.length) {
        const id = list[i];
        if (this.state[id] === WAITING) {
          if (t <= this.notes[id].t + late) break;
          this.miss(id);
        }
        i++;
      }
      this.next[lane] = i;
    }
    for (let lane = 0; lane < 4; lane++) {
      const id = this.holding[lane];
      if (id < 0) continue;
      const n = this.notes[id];
      const to = Math.min(t, n.end);
      const dt = to - this.given[lane];
      if (dt > 0) {
        this.score += HOLD * dt * multiplier(this.streak) * (was < this.showEnd ? 2 : 1);
        this.earned += (dt / (n.end - n.t)) * HELD_WORTH * (was < this.showEnd ? SHOW_WORTH : 1);
        this.given[lane] = to;
        this.cheer(dt * 0.9);
      }
      if (t >= n.end) {
        this.holding[lane] = -1;
        this.state[id] = DONE;
        this.out.push({ kind: 'held', note: n });
      }
    }
    this.at = t;
    if (this.showEnd > 0 && was < this.showEnd && t >= this.showEnd) {
      this.crowd = 0.42;
      this.out.push({ kind: 'showtime', on: false });
    }
  }

  result(): Result {
    const c = this.count;
    const share = sat(this.share);
    return {
      score: Math.round(this.score),
      share: this.share,
      stars: starsFor(share),
      perfect: c.perfect,
      great: c.great,
      good: c.good,
      missed: c.missed,
      total: this.notes.length,
      bigs: c.bigs,
      bigTotal: this.lists[BIG].length,
      best: this.best,
      showtimes: c.showtimes,
    };
  }
}
