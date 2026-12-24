import type { Engine } from '../audio/engine';
import { hash1, lerp, mod, sat } from '../core/math';
import type { Runner } from '../show/runner';
import type { Signals } from '../show/signals';
import type { Cue } from '../show/types';

/** Fifty thousand people who chat before the show, roar at the drops, clap along and shout on the beat. */
export class Audience {
  private cue: Cue | null = null;
  private lastCheer = -99;
  private done = -1e9;
  private excite = 0;
  private now = 0;
  /** While somebody plays the show by hand: how much the crowd loves it, 0..1. */
  hype: number | null = null;

  constructor(private readonly e: Engine) {}

  cheer(size: number) {
    this.lastCheer = this.now;
    this.excite = Math.max(this.excite, size);
    this.e.cheer(size);
  }

  /**
   * `ahead` gives the beat number a moment from now and the audio-clock time at which any beat will
   * sound, so that a whole crowd clapping lands exactly on it.
   */
  update(dt: number, sig: Signals, run: Runner, waiting: boolean, ahead: { beat: number; at: (beat: number) => number } | null) {
    this.now += dt;
    this.excite *= Math.exp(-dt / 2.6);
    const c = run.cue;
    const m = run.mood;
    let murmur = 0.8;
    let roar = 0.1;
    if (sig.playing && c) {
      const peak = c.kind === 'drop' || c.kind === 'chorus';
      murmur = peak ? 0 : 0.14;
      roar = peak ? 0.24 + 0.22 * c.energy : c.kind === 'build' ? lerp(0.12, 0.5, run.screen.p ** 2) : c.kind === 'intro' ? 0.26 : c.kind === 'outro' ? 0.3 : 0.1 + 0.12 * c.energy;
      if (run.style === 'ballad' || run.style === 'ambient') roar *= 0.55;
      const h = this.hype;
      if (h !== null) {
        // Bored people talk; happy people drown out the band.
        murmur = lerp(0.62, 0, sat(h * 2.4));
        roar = roar * lerp(0.15, 1.25, h) + 0.34 * h * h;
      }
      if (h === null && c !== this.cue && peak && (c.p0 === 0 || c.fade === 0) && this.now - this.lastCheer > 12) this.cheer(0.55 + 0.45 * c.energy);
    } else if (waiting) {
      murmur = 0.5;
      roar = 0.26;
    }
    this.cue = c;
    this.e.crowd(murmur, sat(roar + this.excite * 0.6));

    if (!ahead || !sig.playing || !c) return;
    const b = Math.floor(ahead.beat);
    if (b <= this.done && b > this.done - 8) return;
    const skipped = b - this.done > 2;
    this.done = b;
    if (skipped) return;
    const t = ahead.at(b);
    const fast = sig.spb < 0.42;
    const beat = mod(b, sig.meter);
    const lively = run.style !== 'ballad' && run.style !== 'ambient';
    // Some phrases of a big moment turn into a chant.
    const h = this.hype;
    const odds = h === null ? 0.38 : h < 0.55 ? 0 : h * 0.8;
    const chant = lively && (c.kind === 'drop' || c.kind === 'chorus') && c.energy > 0.7 && hash1(c.visual * 0.37 + c.section) < odds;
    if (chant && (!fast || beat % 2 === 0)) this.e.play('hey', 0.62, t, 0.96 + 0.08 * hash1(b), 'people');
    else if (m.clap > 0.42 && beat % 2 === 1) this.e.play('clap', 0.5 * m.clap, t, 0.96 + 0.08 * hash1(b), 'people');
  }
}
