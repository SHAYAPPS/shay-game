import type { Show, Solo } from '../app/Show';
import type { SongMap } from '../audio/analysis/types';
import { damp, lerp, mod, sat } from '../core/math';
import { noTouch, type Touch } from '../show/runner';
import type { Signals } from '../show/signals';
import type { FxEvent, FxKind, LaserKind } from '../show/types';
import { BIG, writeChart, type Chart, type ChartOptions, type Lane, type Note } from './chart';
import { Judge, WINDOWS, type Grade, type Happening } from './judge';

type Pat = FxEvent['pat'];
const GLOW: Record<Grade, number> = { perfect: 1, great: 0.84, good: 0.58 };
const isPeak = (n: Note) => n.kind === 'drop' || n.kind === 'chorus';
/** Sheets of light fill the room much more than single beams do. */
const SOLID: Partial<Record<LaserKind, number>> = { sheet: 0.5, tunnel: 0.5 };
/** Which laser pictures suit which part of a song. */
const PICTURES: Record<Note['kind'], LaserKind[]> = {
  intro: ['fan', 'wave'], verse: ['fan', 'wave', 'scan'], build: ['scan', 'fan'], drop: ['burst', 'scan', 'cage', 'fan', 'grid'], chorus: ['fan', 'burst', 'wave', 'cage'],
  break: ['sheet', 'tunnel', 'wave'], bridge: ['tunnel', 'sheet', 'fan'], outro: ['wave', 'fan'],
};

/** One song played by hand: presses go in, and the rig, the pyro, the crowd and the score answer. */
export class Performance implements Solo {
  readonly chart: Chart;
  readonly judge: Judge;
  readonly touch: Touch;
  readonly end: number | null;
  /** How far presses were from the beat, in seconds, to find out whether the timing setting fits. */
  readonly offs: number[] = [];
  /** For whoever draws the desk. */
  onEvent: (h: Happening) => void = () => {};
  onDone: () => void = () => {};
  /** The latest moment of the song on screen. */
  t = 0;
  /** Where the song began for the crowd; later than 0 when it grew out of another one. */
  readonly begin: number;

  private readonly bigs: Note[];
  private pushed = 0;
  private strobeEnd = -9;
  private slot = 0;
  private hits = 0;
  private fires = 0;
  private refill = -9;
  private paperAt = -99;
  private shellsAt = -99;
  private readonly down = [false, false, false, false];

  /** The next song in the same set. The crowd is still warm, and the streak goes on. */
  private heir: Performance | null = null;

  /** @param opt `bars`: how long Showtime lasts, `begin`: where the song takes over in a mix, `after`: from whom */
  constructor(private readonly show: Show, readonly map: SongMap, opt: ChartOptions & { bars?: number; begin?: number; after?: Performance }) {
    this.end = opt.end ?? null;
    this.begin = opt.begin ?? 0;
    if (opt.after) opt.after.heir = this;
    this.touch = opt.after?.touch ?? noTouch();
    this.chart = writeChart(map, opt);
    this.judge = new Judge(this.chart, (60 / map.bpm) * map.meter, opt.bars);
    this.bigs = this.chart.notes.filter((n) => n.lane === BIG);
    this.touch.crowd = this.judge.crowd;
  }

  /** The moment of the song people heard when a key went down. */
  at(stamp: number) {
    const s = this.show;
    // Some browsers give events the time of the last frame at best; never count that as early.
    return this.t + Math.min(0.12, Math.max(-0.12, (stamp - s.heardAt) / 1000));
  }
  get running(): boolean {
    return this.show.solo === this && this.show.phase === 'playing';
  }

  /** @param finger pressed on a touch screen, where there is no space bar */
  press(lane: Lane, stamp: number, finger = false) {
    if (!this.running || this.down[lane]) return;
    this.down[lane] = true;
    const t = this.at(stamp);
    if (finger && this.bigNear(t, WINDOWS[this.chart.level][2])) this.judge.press(BIG, t);
    else this.judge.press(lane, t);
    this.react();
  }
  release(lane: Lane, stamp: number) {
    if (!this.down[lane]) return;
    this.down[lane] = false;
    if (this.show.solo !== this) return;
    this.judge.release(lane, this.at(stamp));
    this.react();
  }
  isDown(lane: Lane) {
    return this.down[lane];
  }
  /** The big button: big moments, and Showtime. */
  space(stamp: number) {
    if (!this.running) return;
    const t = this.at(stamp);
    if (this.bigNear(t, WINDOWS[this.chart.level][2])) this.judge.press(BIG, t);
    // A little too eager before a big moment: keep what the crowd has given for a better time.
    else if (this.bigNear(t + 0.6, 0.75)) this.judge.press(BIG, t);
    else if (!this.judge.showtime(t)) this.judge.press(BIG, t);
    this.react();
  }
  private bigNear(t: number, w: number) {
    return this.bigs.some((n) => Math.abs(n.t - t) <= w && this.judge.state[this.chart.notes.indexOf(n)] === 0);
  }

  /** The notes can be seen coming while the song before is still on. */
  soon(t: number) {
    this.t = t;
  }
  /** The song before hands over the desk. */
  private inherit(p: Performance) {
    const a = p.judge;
    const b = this.judge;
    b.crowd = a.crowd;
    b.full = a.full;
    b.streak = b.best = a.streak;
    if (a.showing) b.showEnd = this.t + a.showEnd - p.t;
    this.offs.push(...p.offs);
    p.down.forEach((d, i) => (this.down[i] = d));
  }

  frame(t: number, sig: Signals, dt: number) {
    const { touch: T, judge: J } = this;
    // Notes roll in before the first sound, so this can be below zero.
    this.t = t;
    if (sig.playing) J.advance(t);
    this.react();

    const held = (l: Lane) => J.held(l) >= 0;
    const wave = 0.5 + 0.5 * Math.sin(sig.beat * Math.PI);
    T.beams = held(0) ? damp(T.beams, 0.72 + 0.28 * wave, 12, dt) : T.beams * Math.exp(-dt / 0.3);
    if (held(0)) this.pushed += dt * 0.7;
    T.moves += (this.pushed - T.moves) * (1 - Math.exp(-dt * 9));
    T.strobe = held(1) ? 0.62 : t < this.strobeEnd ? T.strobe : T.strobe * Math.exp(-dt / 0.05);
    T.blind = held(1) ? damp(T.blind, 0.8, 1.6, dt) : T.blind * Math.exp(-dt / 0.24);
    T.white *= Math.exp(-dt / 0.1);
    T.dip *= Math.exp(-dt / 0.22);
    T.lasers.forEach((l, i) => {
      const on = held(2) && i === this.slot;
      l.lv = on ? damp(l.lv, SOLID[l.kind] ?? 1, 8, dt) : l.lv * Math.exp(-dt / 0.2);
    });
    // Fire that is held keeps burning.
    if (held(3) && t > this.refill) {
      this.refill = t + 0.42;
      this.show.world.fx.trigger(this.show.world.fx.can('spark') ? 'spark' : 'co2', 'all', 0.8, 0.5);
    }
    T.show = damp(T.show, J.showing ? 1 : 0, 4, dt);
    this.show.world.fx.auto = J.showing;
    T.crowd = damp(T.crowd, J.crowd, 2.2, dt);
    T.base = lerp(0.26, 0.62, T.crowd);
    this.show.audience.hype = T.crowd;
  }

  done() {
    this.heir?.inherit(this);
    this.judge.advance(this.map.duration + 9);
    this.react();
    this.onDone();
  }

  // ------------------------------------------------------------------ what a hit does
  private react() {
    const out = this.judge.out;
    if (!out.length) return;
    for (const h of out.splice(0)) {
      if (h.kind === 'hit') {
        this.offs.push(h.off);
        this.light(h.note, h.grade);
      } else if (h.kind === 'miss') this.touch.dip = Math.max(this.touch.dip, h.note.lane === BIG ? 1 : 0.55);
      else if (h.kind === 'streak') this.show.audience.cheer(h.streak >= 50 ? 0.6 : 0.4);
      else if (h.kind === 'full') this.show.audience.cheer(0.85);
      else if (h.kind === 'showtime' && h.on) this.boil();
      this.onEvent(h);
    }
  }

  private light(n: Note, grade: Grade) {
    const T = this.touch;
    const v = GLOW[grade];
    const count = this.hits++;
    switch (n.lane) {
      case 0:
        T.beams = Math.max(T.beams, v);
        T.part = grade === 'perfect' ? 0 : 1 + (count % 4);
        this.pushed += grade === 'good' ? 0.5 : 1;
        break;
      case 1:
        T.strobe = v;
        this.strobeEnd = n.t + (isPeak(n) ? 0.13 : 0.08);
        if (isPeak(n) || n.power > 0.6) T.blind = Math.max(T.blind, 0.75 * v);
        break;
      case 2: {
        const phrase = Math.floor(this.show.sig.beat / (this.map.meter * 2));
        const list = PICTURES[n.kind];
        this.slot ^= 1;
        const l = T.lasers[this.slot];
        l.kind = n.end > n.t ? (phrase & 1 ? 'wave' : 'tunnel') : list[mod(phrase, list.length)];
        l.lv = 1.1 * v * (SOLID[l.kind] ?? 1);
        l.c = (count % 3 === 2 ? 2 : 1);
        l.rate = 0.25;
        l.spread = isPeak(n) ? 1 : 0.8;
        break;
      }
      case 3: this.pyro(n, grade); break;
      default: this.boom(n, grade);
    }
  }

  private fire(kind: FxKind, pat: Pat, power: number, dur: number, gap = 0) {
    this.show.world.fx.trigger(kind, pat, power, dur, gap);
  }
  /** What is in the truck decides what burns; the part of the song decides how much. */
  private pyro(n: Note, grade: Grade) {
    const fx = this.show.world.fx;
    const c = this.fires++;
    const s = this.show.sig;
    const power = (grade === 'good' ? 0.45 : 0.7) + (isPeak(n) ? 0.25 : 0);
    const wheel: FxKind[] = isPeak(n) ? ['flame', 'spark', 'flame', 'co2', 'comet'] : n.kind === 'build' ? ['co2', 'spark'] : ['spark', 'spark', 'co2'];
    const have = wheel.filter((k) => fx.can(k));
    if (!have.length) return this.fire('co2', 'all', power, 0.3);
    const kind = have[mod(Math.floor(s.beat / (this.map.meter * 4)), have.length)];
    const pats: Pat[] = isPeak(n) && grade === 'perfect' ? ['all', 'sides', 'all', 'center'] : ['odd', 'even'];
    const pat = pats[c % pats.length];
    this.refill = n.t + 0.4;
    this.fire(kind, kind === 'co2' && pat === 'center' ? 'all' : pat, power, kind === 'spark' ? 0.55 : kind === 'co2' ? 0.4 : 0.32);
  }
  /** A big moment, hit right on time. */
  private boom(n: Note, grade: Grade) {
    const T = this.touch;
    const v = GLOW[grade];
    const fx = this.show.world.fx;
    const t = n.t;
    T.white = v;
    T.strobe = v;
    this.strobeEnd = t + 0.3;
    T.blind = T.beams = 1;
    T.part = 0;
    this.pushed += 2;
    this.slot ^= 1;
    Object.assign(T.lasers[this.slot], { kind: 'burst', lv: 1.4 * v, c: 1, rate: 0.5, spread: 1 });
    const flames = fx.can('flame');
    if (flames) this.fire('flame', 'all', 1, 0.9);
    else this.fire('co2', 'all', 1, 1.1);
    if (fx.can('fireball') && n.power > 0.75) this.fire('fireball', 'all', 1, 0.3);
    if (!flames || n.power < 0.75) this.fire('spark', 'all', 1, 1.6);
    if (n.power > 0.8) this.fire('comet', 'all', 1, 0.3, 0.05);
    if (t > this.paperAt + 32) {
      this.paperAt = t;
      this.fire('confetti', 'all', 1, 2.4);
      this.fire('streamer', 'all', 1, 0.3);
    }
    if (t > this.shellsAt + 14) {
      this.shellsAt = t;
      this.fire('firework', 'all', 0.6 + 0.4 * n.power, 0.3);
    }
    this.show.director.hit(0.5 + 0.7 * v);
    this.show.audience.cheer(sat(0.35 + 0.65 * this.judge.crowd));
  }
  /** The crowd boils over: the crew throws in everything. */
  private boil() {
    this.touch.white = 0.8;
    this.touch.beams = this.touch.blind = 1;
    this.touch.part = 0;
    this.fire('spark', 'all', 1, 2.2);
    this.fire('co2', 'all', 1, 1);
    if (this.t > this.paperAt + 12) {
      this.paperAt = this.t;
      this.fire('confetti', 'all', 1, 2.5);
    }
    this.show.director.hit(0.8);
    this.show.audience.cheer(1);
  }
}
