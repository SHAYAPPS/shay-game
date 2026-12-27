import type { SectionKind } from '../audio/analysis/types';
import type { LiveEar, Moment } from '../audio/live';
import { Rng } from '../core/math';
import type { Effects } from '../fx/Effects';
import { rotate, swap, vary } from './designer';
import { hold, LOOKS, type LookMaker } from './looks';
import { choosePalettes, type PaletteSet } from './palettes';
import type { Signals } from './signals';
import type { Cue, Look, Palette, ShotStyle, ShowPlan } from './types';

const FAMILY: Record<Exclude<Moment, 'quiet'>, keyof typeof LOOKS> = { calm: 'calm', groove: 'groove', build: 'build', peak: 'peak' };
const KIND: Record<Exclude<Moment, 'quiet'>, SectionKind> = { calm: 'break', groove: 'verse', build: 'build', peak: 'drop' };
const SHOTS: Record<Exclude<Moment, 'quiet'>, ShotStyle[]> = {
  calm: ['float', 'intimate'],
  groove: ['float', 'close', 'crowd'],
  build: ['rush'],
  peak: ['epic', 'rush', 'crowd', 'close'],
};

/** Runs the lights by ear, the way an operator busks a festival set they were not sent in advance. */
export class LiveShow {
  readonly plan: ShowPlan;
  private readonly rng: Rng;
  private set: PaletteSet;
  private readonly used: Record<string, LookMaker[]> = {};
  private moment: Moment = 'quiet';
  private base: Look | null = null;
  private pal: Palette;
  private nextAt = 0;
  private part = 0;
  private peaks = 0;
  private lastFx = -99;
  private lastConfetti = -99;
  private lastShell = -99;

  constructor(seed: number, art: Palette | null = null) {
    this.rng = new Rng(seed);
    this.set = choosePalettes(this.rng, 0.5, 0.7, art);
    this.pal = this.set.main;
    this.plan = { seed, style: 'electronic', cues: [], fx: [], palettes: [this.set.main, this.set.peak, this.set.peak2, this.set.calm] };
  }

  private push(sig: Signals, look: Look, pal: Palette, kind: SectionKind, bars: number, fade: number, shots: ShotStyle, p0: number, p1: number) {
    const list = this.plan.cues;
    const beat = Math.round(sig.beat);
    const last = list[list.length - 1];
    if (last) last.end = Math.min(last.end, sig.t);
    const cue: Cue = {
      t: sig.t, end: sig.t + bars * 4 * sig.spb + 0.5, beat, beats: bars * 4, look, pal, kind, section: this.peaks * 10 + this.part, p0, p1, fade, energy: sig.energy,
      visual: this.rng.int(0, 9999), shots, fill: 'none',
    };
    list.push(cue);
    // Old cues are of no use to anyone.
    if (list.length > 40) list.splice(0, 20);
    this.nextAt = beat + bars * 4;
  }

  update(ear: LiveEar, sig: Signals, fx: Effects) {
    const m = ear.moment;
    this.plan.style = ear.soft ? 'ballad' : 'electronic';
    if (m === 'quiet') {
      if (this.moment !== 'quiet') {
        // The song is over: fresh colours for the next one.
        this.set = choosePalettes(this.rng, this.rng.next(), 0.7, null);
        this.plan.cues.length = 0;
      }
      this.moment = m;
      return;
    }
    const fresh = m !== this.moment || !this.base;
    if (!fresh && sig.beat < this.nextAt - 0.03) return this.feed(ear, sig, fx);
    const r = this.rng;
    const e = Math.max(0.25, sig.energy);
    const fast = sig.spb < 0.4 ? 2 : 1;
    if (fresh) {
      this.moment = m;
      this.part = 0;
      if (m === 'peak') this.peaks++;
      const family = m === 'peak' && ear.soft ? 'chorus' : FAMILY[m];
      const list = LOOKS[family] as LookMaker[];
      const make = r.pickFresh(list, (this.used[family] ??= []), Math.min(3, list.length - 1));
      this.base = hold(make(r, e), m === 'peak' ? Math.min(1, 0.74 + this.peaks * 0.07) : m === 'build' ? 1 : 0.7 + 0.3 * e);
      this.pal = m === 'peak' ? [this.set.peak, this.set.main, this.set.peak2][this.peaks % 3] : m === 'calm' ? this.set.calm : this.set.main;
      this.push(sig, this.base, this.pal, KIND[m], (m === 'peak' ? 4 : 8) * fast, m === 'peak' ? 0 : m === 'build' ? 2 : 1, r.pick(SHOTS[m]), 0, m === 'build' ? 1 : 0.5);
      if (ear.drop || (m === 'peak' && ear.confidence > 0.3)) this.hit(ear, sig, fx, ear.drop);
      return;
    }
    // Same moment, next phrase: answer it, or bring something new.
    this.part++;
    if (this.part % 4 === 0) {
      const family = m === 'peak' && ear.soft ? 'chorus' : FAMILY[m];
      this.base = hold((r.pickFresh(LOOKS[family] as LookMaker[], (this.used[family] ??= []), 3))(r, e), 0.9);
    }
    const look = this.part % 2 ? vary(this.base!, r, m === 'peak') : this.base!;
    if (this.part % 2 === 0) this.pal = rotate(this.pal);
    this.push(sig, look, this.part % 2 ? swap(this.pal) : this.pal, KIND[m], (m === 'peak' ? 4 : 8) * fast, m === 'peak' ? 0.25 : 2, r.pick(SHOTS[m]), 0.5, 1);
    if (m === 'peak') this.accent(sig, fx);
  }

  /** Everything at once, for the drop. */
  private hit(ear: LiveEar, sig: Signals, fx: Effects, hard: boolean) {
    // Somebody has the fire in their own hands.
    if (!fx.auto) return;
    const p = Math.min(1, 0.72 + this.peaks * 0.05);
    this.lastFx = sig.t;
    if (ear.soft) {
      fx.trigger('spark', 'all', p, sig.spb * 16);
      return;
    }
    fx.trigger('co2', 'all', p, 1.2);
    if (hard || this.rng.chance(0.5)) fx.trigger('flame', 'all', p, 0.55);
    if (this.peaks > 1 && this.rng.chance(0.6)) fx.trigger('comet', 'all', 1, 0.2);
    if (this.peaks > 1 && sig.t - this.lastConfetti > 70 && this.rng.chance(0.7)) {
      fx.trigger('confetti', 'all', 1, 6);
      this.lastConfetti = sig.t;
    }
    if (this.peaks > 1 && sig.t - this.lastShell > 40) {
      fx.trigger('firework', 'all', 0.9, 0.3);
      this.lastShell = sig.t;
    }
  }

  /** Something on the first beat of a new phrase. */
  private accent(sig: Signals, fx: Effects) {
    if (!fx.auto || sig.t - this.lastFx < 5) return;
    this.lastFx = sig.t;
    const r = this.rng;
    const q = r.next();
    if (q < 0.4) fx.trigger('flame', r.pick(['chase', 'odd', 'center', 'sides', 'all'] as const), 0.85, 0.45, sig.spb / 4);
    else if (q < 0.6) fx.trigger('co2', r.pick(['sides', 'center'] as const), 0.8, 0.9);
    else if (q < 0.8) fx.trigger('spark', r.pick(['all', 'runway'] as const), 0.8, sig.spb * 8);
    else if (sig.t - this.lastShell > 25) {
      fx.trigger('firework', 'all', 0.8, 0.3);
      this.lastShell = sig.t;
    }
  }

  /** Between cues: a flame now and then when the build is about to break. */
  private feed(ear: LiveEar, sig: Signals, fx: Effects) {
    if (fx.auto && this.moment === 'build' && ear.since > sig.spb * 12 && sig.t - this.lastFx > sig.spb * 4 && sig.kick > 0.9) {
      this.lastFx = sig.t;
      fx.trigger('spark', 'runway', 0.7, sig.spb * 3);
    }
  }
}
