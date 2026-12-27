import * as THREE from 'three';
import { clamp, hash1, Rng, sat, type RGB } from '../core/math';
import { site, type Spot } from '../venue/site';
import { SRC, U } from '../render/shared';
import type { Runner } from '../show/runner';
import type { Signals } from '../show/signals';
import type { FxEvent, FxKind, ShowPlan } from '../show/types';
import type { Beams } from './Beams';
import type { Flares } from './Flares';
import type { LightMap } from './LightMap';
import { Confetti } from './Confetti';
import { Drones } from './Drones';
import { Fire } from './Fire';
import { Lasers } from './Lasers';
import { MirrorBall } from './MirrorBall';
import { BREAK, SPARK, Sparks } from './Sparks';

const GOLD: RGB = [1, 0.62, 0.22];
const SILVER: RGB = [0.95, 0.93, 0.9];

/** How early the crew has to press the button so the effect lands on the beat. */
const LEAD: Partial<Record<FxKind, number>> = { firework: 1.5, flame: 0.06, fireball: 0.1, co2: 0.05, comet: 0.03 };

interface Glow {
  t0: number;
  end: number;
  fall: number;
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  sky: boolean;
}

export type FxSound = (kind: FxKind, power: number, delay: number, pan: number) => void;

/** Fires pyro, confetti, lasers and the rest, from the show file or from the pads. */
export class Effects {
  readonly fire = new Fire();
  readonly sparks = new Sparks();
  readonly confetti = new Confetti();
  readonly lasers = new Lasers();
  readonly ball = new MirrorBall();
  readonly drones = new Drones();
  /** The person can switch pyro off for the whole show. */
  pyro = true;
  /** Fire the planned effects. Off while somebody fires them by hand. */
  auto = true;
  /** The song is standing still while its lights are rehearsed: what is planned for this moment has been fired already. */
  waiting = false;
  /** Smoke left hanging in the air, 0..1. */
  smoke = 0;
  sound: FxSound | null = null;
  private queue: { at: number; e: FxEvent }[] = [];
  private qi = 0;
  private lastT = 0;
  private now = 0;
  private glows: Glow[] = [];
  private pal: RGB[] = [[1, 0.2, 0.1], [1, 0.6, 0.2], [0.2, 0.4, 1], [1, 1, 1]];
  private n = 0;

  setPlan(p: ShowPlan | null) {
    this.queue = (p?.fx ?? [])
      .filter((e) => e.kind !== 'blackout' && e.kind !== 'whiteout')
      .map((e) => ({ at: e.t - (LEAD[e.kind] ?? 0), e }))
      .sort((a, b) => a.at - b.at);
    this.seek(0);
  }

  private seek(t: number) {
    this.qi = this.queue.findIndex((q) => q.at >= t);
    if (this.qi < 0) this.qi = this.queue.length;
    this.lastT = t;
  }

  clear() {
    this.fire.clear();
    this.sparks.clear();
    this.confetti.clear();
    this.glows.length = 0;
  }

  step(sig: Signals, dt: number, time: number, run: Runner) {
    this.now = time;
    this.pal = run.pal.c;
    if (sig.playing && !this.waiting) {
      if (sig.t < this.lastT - 0.05 || sig.t > this.lastT + 0.7) this.seek(sig.t);
      while (this.qi < this.queue.length && this.queue[this.qi].at <= sig.t) {
        const { at, e } = this.queue[this.qi++];
        if (this.auto) this.trigger(e.kind, e.pat, e.power, e.dur, e.gap, e.seed, at - sig.t);
      }
      this.lastT = sig.t;
    }
    this.smoke *= Math.exp(-dt / 11);
    this.drones.update(run.drones, time, dt, sig.kick, run.pal.c[0], run.pal.c[1]);
  }

  /** Is there anything on this stage that can do it? */
  can(kind: FxKind): boolean {
    const F = site.fx;
    switch (kind) {
      case 'flame': return F.flames.length > 0;
      case 'fireball': return F.balls.length > 0;
      case 'co2': return F.co2.length > 0;
      case 'spark': return F.sparks.length > 0;
      case 'waterfall': return F.fall !== null;
      case 'comet': return F.comets.length > 0;
      case 'firework': return F.shells !== null;
      case 'confetti':
      case 'streamer': return F.guns.length > 0;
      default: return true;
    }
  }

  /** `delay` in seconds; negative means it should have started a moment ago. */
  trigger(kind: FxKind, pat: FxEvent['pat'] = 'all', power = 1, dur = 0.5, gap = 0, seed = this.n++, delay = 0) {
    const isPyro = kind !== 'confetti' && kind !== 'streamer' && kind !== 'co2';
    if ((isPyro && !this.pyro) || !this.can(kind)) return;
    const t = this.now + delay;
    const r = new Rng(seed + 17);
    const F = site.fx;
    // Small rooms get small effects: height goes with size, speed and time with its root.
    const H = F.size;
    const S = Math.sqrt(H);
    const each = (list: Spot[], f: (s: Spot, t: number, i: number) => void) => {
      const L = pat === 'runway' ? F.runway : list;
      L.forEach((s, i) => {
        const a = Math.abs(s.u);
        if (pat === 'odd' && i % 2 === 0) return;
        if (pat === 'even' && i % 2 === 1) return;
        if (pat === 'center' && a > 0.5) return;
        if (pat === 'sides' && a < 0.55) return;
        const g = pat === 'chase' ? i * gap : pat === 'chaseback' ? (L.length - 1 - i) * gap : 0;
        f(s, t + g, i);
      });
    };
    const c = this.pal;
    switch (kind) {
      case 'flame': {
        const big = power > 0.85 && pat === 'all';
        each(F.flames, (s, at, i) => this.fire.jet(at, s.x, s.y, s.z, (10.5 + 8 * power) * H, dur, seed + i));
        if (big || pat === 'center') F.flamesUp.forEach((s, i) => this.fire.jet(t + 0.02, s.x, s.y, s.z, (11 + 7 * power) * H, dur, seed + i + 5));
        this.smoke = sat(this.smoke + 0.08);
        break;
      }
      case 'fireball':
        each(F.balls, (s, at, i) => this.fire.ball(at, s.x, s.y, s.z, (19 + 7 * power) * H, seed + i));
        this.smoke = sat(this.smoke + 0.12);
        break;
      case 'co2':
        each(F.co2, (s, at, i) => this.fire.jetCo2(at, s.x, s.y, s.z, (12.5 + 6 * power) * H, dur, s.u * 0.1, 0.06, seed + i));
        this.smoke = sat(this.smoke + 0.14);
        break;
      case 'spark': {
        const small = pat === 'runway';
        const cold = hash1(seed * 0.37) < 0.35;
        each(F.sparks, (s, at, i) => {
          this.sparks.add({
            kind: SPARK.fountain, x: s.x, y: s.y, z: s.z, dx: small ? 0 : s.u * 0.06, dy: 1, dz: 0.03, t0: at, end: at + dur, color: cold ? SILVER : [1, 0.68, 0.3], color2: GOLD,
            speed: (small ? 12 : 18.5) * (0.62 + 0.5 * power) * S, spread: 0.15, life: (small ? 1 : 1.35) * S, drag: 1.05 / S, gravity: 0.85, trail: 0.055, width: 0.017, bright: 3.4, count: small ? 210 : 300, seed: seed + i * 13,
          });
          this.glow(at, at + dur, 0.35, s.x, s.y + 4 * H, s.z, [1, 0.66, 0.32], (small ? 0.16 : 0.26) * power, false);
        });
        break;
      }
      case 'waterfall': {
        const W = F.fall;
        if (!W) return;
        for (let i = 0; i < 12; i++) {
          const x = -W.half + (2 * W.half * (i + 0.5)) / 12;
          const y = W.y(x);
          this.sparks.add({
            kind: SPARK.line, x, y, z: W.z, dx: (W.half * 2.6) / 30, dy: 0, dz: 0, t0: t + Math.abs(i - 5.5) * 0.09, end: t + dur, color: [1, 0.78, 0.46], color2: GOLD,
            speed: 0, spread: 0, life: 2.7 * S, drag: 0.55, gravity: 0.62, trail: 0.07, width: 0.02, bright: 2.7, count: 300, seed: seed + i * 7,
          });
          this.glow(t, t + dur, 0.8, x, W.glowY, W.z + 0.4, [1, 0.74, 0.4], 0.32, false);
        }
        this.smoke = sat(this.smoke + 0.15);
        break;
      }
      case 'comet': {
        const col = r.chance(0.5) ? GOLD : c[1];
        each(F.comets, (s, at, i) => {
          const lean = s.u * (pat === 'center' ? 0.9 : 0.5);
          this.sparks.add({
            kind: SPARK.comet, x: s.x, y: s.y, z: s.z, dx: lean, dy: 1, dz: -0.08, t0: at + i * gap, end: at + i * gap + 1.5 * S, color: i % 2 ? col : SILVER, color2: GOLD,
            speed: 44 * (0.8 + 0.25 * power) * S, spread: 0, life: 1.5 * S, drag: 0.55 / S, gravity: 0.7, trail: 0.12, width: 0.06, bright: 5, count: 260, seed: seed + i * 11,
          });
          this.glow(at, at + 0.5, 0.5, s.x + lean * 20 * H, 20 * H, s.z, col, 0.35, false);
        });
        break;
      }
      case 'firework':
        this.volley(t, power, r, seed);
        break;
      case 'confetti':
      case 'streamer': {
        this.confetti.setColors([c[0], c[1], c[2]]);
        const paper = kind === 'confetti';
        F.guns.forEach((g, i) => {
          if (g.paperOnly && !paper) return;
          this.confetti.shoot(paper ? 'flakes' : 'ribbons', {
            x: g.at[0], y: g.at[1], z: g.at[2], dx: g.to[0], dy: g.to[1], dz: g.to[2], t0: t + (paper ? 0 : r.range(0, 0.12)), dur: paper ? Math.max(0.3, dur) : 0.12, speed: (paper ? 25 + 7 * power : 27) * S, seed: seed + i * 29, count: Math.round((paper ? 850 : 28) * Math.min(1, 14 / F.guns.length)),
          });
        });
        break;
      }
    }
    this.sound?.(kind, power, Math.max(0, delay), 0);
  }

  private volley(t: number, power: number, r: Rng, seed: number) {
    const V = site.fx.shells;
    if (!V) return;
    const n = Math.round(3 + 4 * power);
    const c = this.pal;
    const theme = r.int(0, 7);
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
      const x = u * r.range((V.half * 62) / 104, V.half);
      const z = V.z - r.range(0, 46);
      const y = V.y + r.range(-8, 26) * (1 - 0.35 * Math.abs(u));
      const at = t + 1.5 + (i ? r.range(0, 0.5) * (theme === 6 ? 0 : 1) : 0);
      const pat = theme === 0 ? BREAK.willow : theme === 1 ? (i % 2 ? BREAK.ring : BREAK.peony) : theme === 2 ? BREAK.chrysanthemum : theme === 3 ? BREAK.palm : theme === 4 ? BREAK.crackle : theme === 5 && i === Math.floor(n / 2) ? BREAK.heart : r.pick([BREAK.peony, BREAK.chrysanthemum, BREAK.ring, BREAK.peony]);
      const col: RGB = pat === BREAK.willow ? GOLD : r.pick([c[0], c[1], c[2], c[0]]);
      const col2: RGB = r.pick([c[3], c[1], GOLD, SILVER]);
      const soft = pat === BREAK.willow || pat === BREAK.palm;
      // The shell climbs on a thin tail, slowing as it goes.
      const x0 = x * 0.72;
      const rise = 1.5;
      const k = 0.62;
      const e = (1 - Math.exp(-k * rise)) / k;
      const g = 9.8 * 0.25;
      const vt = g / k;
      const vx = (x - x0) / e;
      const vy = (y + vt * (rise - e)) / e;
      const sp = Math.hypot(vx, vy);
      this.sparks.add({
        kind: SPARK.comet, x: x0, y: 0, z, dx: vx / sp, dy: vy / sp, dz: 0, t0: at - rise, end: at, color: GOLD, color2: GOLD, speed: sp, spread: 0, life: rise, drag: k, gravity: 0.25, trail: 0.14, width: 0.1, bright: 3.2, count: 110, seed: seed + i * 3,
      });
      const size = (i === Math.floor(n / 2) ? 1.25 : 1) * r.range(0.85, 1.12) * (0.8 + 0.25 * power);
      this.sparks.add({
        kind: SPARK.shell, x, y, z, dx: r.range(-0.6, 0.6), dy: r.range(-0.3, 1), dz: 0.8, t0: at, end: pat, color: col, color2: col2,
        speed: (soft ? 46 : 60) * size, spread: 0, life: pat === BREAK.willow ? 4.6 : soft ? 3.1 : 2.4, drag: soft ? 1.25 : 1.75, gravity: soft ? 0.5 : 0.3,
        trail: pat === BREAK.willow ? 0.85 : pat === BREAK.chrysanthemum ? 0.5 : pat === BREAK.palm ? 0.7 : 0.16, width: pat === BREAK.palm ? 0.34 : 0.21, bright: soft ? 6.5 : 9.5, count: pat === BREAK.palm ? 170 : 300, seed: seed + i * 5,
      });
      this.glow(at, at + 0.03, 0.55, x, y, z, [col[0] * 0.7 + 0.3, col[1] * 0.7 + 0.3, col[2] * 0.7 + 0.3], 1, true);
    }
  }

  private glow(t0: number, end: number, fall: number, x: number, y: number, z: number, c: readonly number[], k: number, sky: boolean) {
    if (this.glows.length > 160) this.glows.shift();
    this.glows.push({ t0, end, fall, x, y, z, r: c[0] * k, g: c[1] * k, b: c[2] * k, sky });
  }

  /** Per-frame drawing: anything that depends on the camera or lights other things. */
  emit(time: number, cam: THREE.PerspectiveCamera, height: number, run: Runner, spb: number, beams: Beams, map: LightMap, flares: Flares) {
    const px = (Math.tan((cam.fov * Math.PI) / 360) * 1.4) / height;
    const H = site.fx.size;
    this.fire.size = H;
    this.fire.update(time, cam.position, map);
    this.sparks.update(time, px);
    this.confetti.update(time, px);
    this.lasers.emit(run.lasers, run.beat, spb, beams, flares, 1);
    const p = run.pal;
    const w: RGB = [p.c[3][0] * 0.7 + 0.3, p.c[3][1] * 0.7 + 0.3, p.c[3][2] * 0.7 + 0.3];
    this.ball.emit(run.ball, time, w, beams, map);

    const L = this.fire.light;
    let r = L.r * 0.42;
    let g = L.g * 0.42;
    let b = L.b * 0.42;
    let wx = L.x * L.level;
    let wy = L.y * L.level;
    let wz = L.z * L.level;
    let ws = L.level;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let ss = 0;
    this.glows = this.glows.filter((q) => time < q.end + q.fall * 5);
    for (const q of this.glows) {
      if (time < q.t0) continue;
      const e = time < q.end ? sat((time - q.t0) * 9) * (0.85 + 0.15 * hash1(Math.floor(time * 24) + q.x)) : Math.exp(-(time - q.end) / q.fall);
      const l = Math.max(q.r, q.g, q.b) * e;
      if (q.sky) {
        sr += q.r * e;
        sg += q.g * e;
        sb += q.b * e;
        sx += q.x * l;
        sy += q.y * l;
        sz += q.z * l;
        ss += l;
      } else {
        r += q.r * e;
        g += q.g * e;
        b += q.b * e;
        wx += q.x * l;
        wy += q.y * l;
        wz += q.z * l;
        ws += l;
        map.glow(q.x, q.z + 2 * H, 7 * H, q.r * e * 0.9, q.g * e * 0.9, q.b * e * 0.9);
      }
    }
    const P = U.uSrcPos.value;
    const C = U.uSrcCol.value;
    C[SRC.pyro].set(r, g, b);
    if (ws > 0.001) P[SRC.pyro].set(clamp(wx / ws, -30 * H, 30 * H), clamp(wy / ws, 4 * H, 24 * H), wz / ws, site.src.pyro[3]);
    C[SRC.sky].set(sr, sg, sb).multiplyScalar(0.9);
    if (ss > 0.001) P[SRC.sky].set(sx / ss, sy / ss, sz / ss, 42);
  }
}
