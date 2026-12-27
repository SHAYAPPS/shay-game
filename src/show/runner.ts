import { damp, fract, hash1, hsv, lerp, sat, smooth, TAU, tri, type RGB } from '../core/math';
import type { Fixture, GroupName, Panel, Rig } from '../venue/Rig';
import { site, type HaloRing } from '../venue/site';
import { STRIP, stripUniforms } from '../venue/Strips';
import { crowdUniforms, spectrumUniform } from '../venue/Crowd';
import { facade } from '../venue/Stadium';
import type { Hand } from './hand';
import { DARK, PRESHOW } from './looks';
import { PALETTES } from './palettes';
import type { Signals } from './signals';
import type { By, Col, Cue, Dim, FlashKind, Hit, Hold, LaserKind, Layer, Look, Mood, Move, Palette, ShowPlan, StrobeKind, Wave } from './types';

export interface LaserState {
  kind: LaserKind;
  lv: number;
  color: RGB;
  rate: number;
  spread: number;
}

/** One laser picture lit by hand. */
export interface LaserTouch {
  kind: LaserKind;
  lv: number;
  /** Palette index. */
  c: number;
  rate: number;
  spread: number;
}

/**
 * What the person playing the show has just set alight. The planned look stays underneath as the work of the crew:
 * colours, positions and screens. Every accent on top comes from a hit.
 */
export interface Touch {
  /** How much of the planned look the crew keeps alive, 0..1. */
  base: number;
  /** Glow of the last beam hit, 0..1, and which lamps answered it. */
  beams: number;
  part: number;
  /** Beats that hits have pushed the movement on. */
  moves: number;
  strobe: number;
  blind: number;
  white: number;
  lasers: LaserTouch[];
  /** The rig falters for a moment after a miss, 0..1. */
  dip: number;
  /** The mood of the crowd, 0..1. */
  crowd: number;
  /** Showtime: the crew runs the full planned show as well, 0..1. */
  show: number;
}
export const noTouch = (): Touch => ({
  base: 0.4, beams: 0, part: 0, moves: 0, strobe: 0, blind: 0, white: 0, dip: 0, crowd: 0.3, show: 0,
  lasers: [{ kind: 'off', lv: 0, c: 1, rate: 0.25, spread: 0.8 }, { kind: 'off', lv: 0, c: 1, rate: 0.25, spread: 0.8 }],
});

/** Things the person at the desk is holding down, plus global settings. */
export interface Overrides {
  strobe: boolean;
  blind: boolean;
  black: boolean;
  white: boolean;
  laser: boolean;
  /** Replace the show's colours. */
  palette: Palette | null;
  /** Reduce flashing: no strobes, slower changes. */
  safe: boolean;
  /** Somebody plays the show by hand. */
  play: Touch | null;
  /** Lights somebody has put on by hand, or is trying out. */
  hand?: Hand | null;
}

export interface ScreenCue {
  family: Look['screens'];
  index: number;
  pal: Palette;
  /** 0 when blacked out. */
  level: number;
  /** Progress through the section. */
  p: number;
  kind: Cue['kind'] | 'idle';
}

interface State {
  look: Look;
  pal: Palette;
  cue: Cue | null;
}

/** A laser that is not part of a look. */
interface Ray {
  what: LaserKind;
  power: number;
}
const RAY: Partial<Record<LaserKind, [rate: number, spread: number, colour: number]>> = {
  fan: [0.25, 1, 1], sheet: [0.125, 1.1, 1], tunnel: [0.25, 0.6, 0], grid: [0.5, 0.8, 1], scan: [0.5, 0.8, 0], burst: [0.5, 0.9, 1], cage: [0.25, 0.8, 0], wave: [0.25, 1, 1],
};
const NOTHING: Cue = { t: 0, end: 1e9, beat: 0, beats: 1, look: DARK, pal: PALETTES[0], kind: 'verse', section: 0, p0: 0, p1: 1, fade: 1, energy: 0.6, visual: 0, shots: 'float', fill: 'none' };

const STEPS = [-1, 0.35, 1, -0.35];
const osc = (w: Wave, x: number, id: number): number => {
  switch (w) {
    case 'sin': return Math.sin(TAU * x);
    case 'tri': return tri(x + 0.25) * 2 - 1;
    case 'snap': return fract(x) < 0.5 ? 1 : -1;
    case 'step': return STEPS[Math.floor(fract(x) * 4) & 3];
    case 'rand': return hash1(Math.floor(x) * 3.17 + id * 1.913) * 2 - 1;
    default: return 0;
  }
};

const WARM: RGB = [1, 0.5, 0.17];

export class Runner {
  readonly lasers: LaserState[] = Array.from({ length: 4 }, () => ({ kind: 'off' as LaserKind, lv: 0, color: [1, 1, 1] as RGB, rate: 0.25, spread: 0.7 }));
  readonly screen: ScreenCue = { family: 'title', index: 0, pal: PALETTES[0], level: 1, p: 0, kind: 'idle' };
  /** The beat clock every moving pattern follows; it idles gently when no music plays. */
  beat = 0;
  ball = 0;
  drones = 0;
  /** 0..1 grand master after blackouts. */
  master = 1;
  /** The grand master of somebody at the desk, 0..1. */
  private gm = 1;
  /** 0..1 how white the room is right now. */
  white = 0;
  cue: Cue | null = null;
  pal: Palette = PALETTES[0];
  readonly mood: Mood & { energy: number } = { ...PRESHOW.mood, energy: 0.2 };

  private cur: State = { look: PRESHOW, pal: PALETTES[0], cue: null };
  private old: State | null = null;
  private since = 99;
  private fadeSec = 1;
  private idle = 0;
  private plan: ShowPlan | null = null;
  /** What the big screens may write, if somebody has chosen it for this song. */
  get words() {
    return this.plan?.words;
  }
  /** Beats before the first downbeat; cues count from the start of the recording. */
  private beatZero = 0;
  private ci = 0;
  private holds: Hold[] = [];
  /** Lights held on right now, by the desk or by a plan. */
  private readonly held = { strobe: false, blind: false, white: 0, black: false };
  private readonly rays: Ray[] = [];
  /** Which laser each of the two spare machines is showing. */
  private readonly rayOf: (LaserKind | null)[] = [null, null];
  /** The cue as it looks with everything put on top by hand, and what it was made from. */
  private made: { from: Cue | null; n: number; cue: Cue } | null = null;
  /** Seconds for which the song has been standing still while its lights are rehearsed. */
  private stood = 0;
  /** Beats since the look that was put on by hand came on. */
  private handBeats = 0;
  /** How far the last cue had got when it ended. */
  private oldP = 1;
  private lastP = 1;
  private blacks: [number, number][] = [];
  private whites: [number, number, number][] = [];
  private lastT = 0;
  private readonly d = { x: 0, y: 0, z: 0 };
  private readonly c: RGB = [0, 0, 0];
  private readonly c2: RGB = [0, 0, 0];
  private readonly laserEnv = [0, 0, 0, 0];
  private readonly haloY = [0, 0, 0];
  private readonly haloT = [0.4, 0.4, 0.4];

  private rig!: Rig;
  private halos: HaloRing[] = [];
  private setHalos: () => void = () => {};

  /** Take the desk at a new venue. */
  use(rig: Rig, halos: HaloRing[] = [], setHalos: () => void = () => {}) {
    this.rig = rig;
    this.halos = halos;
    this.setHalos = setHalos;
    this.old = null;
  }

  setPlan(p: ShowPlan | null, downbeat = 0) {
    this.plan = p;
    this.ci = 0;
    this.beatZero = downbeat;
    this.blacks = (p?.fx ?? []).filter((f) => f.kind === 'blackout').map((f) => [f.t, f.t + f.dur]);
    this.whites = (p?.fx ?? []).filter((f) => f.kind === 'whiteout').map((f) => [f.t, f.t + f.dur, f.power]);
    this.holds = p?.holds ?? [];
  }
  /** Beats from the start of the recording to the first downbeat. */
  get zero() {
    return this.beatZero;
  }

  /** The plan with what somebody has put on top of it. */
  private withHand(from: Cue | null, h: Hand): Cue {
    const was = this.made;
    if (was && was.from === from && was.n === h.n) return was.cue;
    const c = from ?? NOTHING;
    const base = h.look ?? (h.alone ? DARK : c.look);
    const screens = h.wall ?? (h.look ? h.look.screens : c.look.screens);
    const look = screens === base.screens ? base : { ...base, screens };
    const changed = !was || (h.look ?? null) !== this.handLook;
    if (changed) this.handBeats = 0;
    this.handLook = h.look;
    const cue: Cue = {
      ...c, look, pal: h.pal ?? c.pal, fill: h.alone || h.look ? 'none' : c.fill, fade: changed ? (h.look ? h.fade : 1) : h.look || h.alone ? 1 : c.fade,
      visual: h.wall ? 7 : c.visual, say: h.say ?? (h.wall || h.alone || h.look ? undefined : c.say), plain: h.wall !== null || (!h.say && !h.look && !h.alone && c.plain),
    };
    this.made = { from, n: h.n, cue };
    return cue;
  }
  private handLook: Look | null = null;

  /** Everything that is held on at this moment. */
  private hold(t: number, live: boolean, o: Overrides) {
    const H = this.held;
    H.strobe = o.strobe;
    H.blind = o.blind;
    H.white = o.white ? 1 : 0;
    H.black = o.black;
    const rays = this.rays;
    rays.length = 0;
    if (o.laser) rays.push({ what: 'fan', power: 1 });
    const on = (what: FlashKind, power: number) => {
      if (what === 'strobe') H.strobe = true;
      else if (what === 'blind') H.blind = true;
      else if (what === 'white') H.white = Math.max(H.white, power);
      else if (what === 'black') H.black = true;
      else if (!rays.some((r) => r.what === what)) rays.push({ what, power });
    };
    const h = o.hand;
    if (h) for (const w of h.on) on(w, 1);
    if (!live || h?.alone) return;
    for (const q of this.holds) {
      // A short flash passes by even while the song is paused right on it. Otherwise nobody could see what comes with it.
      const at = q.end - q.t < 2 ? t + this.stood : t;
      if (t < q.t || at >= q.end) continue;
      // A long white burns down over its last moments instead of being cut off.
      const burn = q.what === 'white' ? Math.min(1, ((q.end - at) / Math.min(0.3, (q.end - q.t) * 0.8)) ** 0.7) : 1;
      on(q.what, q.power * burn);
    }
  }

  private find(t: number): Cue | null {
    const c = this.plan?.cues;
    if (!c?.length) return null;
    if (this.ci >= c.length || c[this.ci].t > t) this.ci = 0;
    while (this.ci + 1 < c.length && c[this.ci + 1].t <= t) this.ci++;
    return c[this.ci];
  }
  /** Musical style of the song on stage. */
  get style() {
    return this.plan?.style ?? 'electronic';
  }

  /** The cue after the current one. */
  get next(): Cue | null {
    return this.plan?.cues[this.ci + 1] ?? null;
  }

  update(sig: Signals, dt: number, o: Overrides) {
    this.idle += dt;
    const hand = o.hand ?? null;
    const live = sig.playing && (this.plan !== null || hand !== null);
    const planned = live ? this.find(sig.t) : null;
    const cue = live && hand && (hand.alone || !hand.empty) ? this.withHand(planned, hand) : planned;
    if (cue === planned) this.made = null;
    this.handBeats += dt / Math.max(0.2, sig.spb);
    this.stood = live && sig.t === this.lastT ? this.stood + dt : 0;
    this.hold(sig.t, live, o);
    const jumped = live && Math.abs(sig.t - this.lastT) > 0.5;
    this.lastT = sig.t;
    if (cue !== this.cur.cue) {
      this.old = this.cur;
      this.oldP = this.lastP;
      this.cur = cue ? { look: cue.look, pal: cue.pal, cue } : { look: PRESHOW, pal: this.cur.pal, cue: null };
      this.since = 0;
      this.fadeSec = cue ? (this.old.cue ? cue.fade * sig.spb : Math.min(1.2, Math.max(0.05, cue.fade * sig.spb))) : 3.5;
      if (jumped) this.fadeSec = 0.12;
    } else this.since += dt;
    this.cue = cue;
    const look = this.cur.look;
    // One set of colours for the whole evening is for automatic shows. What somebody has chosen for this song wins.
    const all = hand?.pal || this.plan?.own ? null : o.palette;
    const pal = (this.pal = all ?? this.cur.pal);
    const b = (this.beat = live ? sig.beat : this.idle * 1.7);
    const spb = live ? sig.spb : 0.6;
    const p = hand?.look && cue !== planned ? sat(this.handBeats / hand.beats) : cue ? lerp(cue.p0, cue.p1, sat((sig.t - cue.t) / Math.max(0.01, cue.end - cue.t))) : 0.5;
    this.lastP = p;
    const rem = cue ? (cue.end - sig.t) / spb : 99;
    const k = this.fadeSec > 0.01 ? smooth(0, 1, this.since / this.fadeSec) : 1;
    if (k >= 1) this.old = null;
    const peak = cue ? cue.kind === 'drop' || cue.kind === 'chorus' : false;
    // Very fast songs move in half time, very slow ones in double time, so heads always look musical.
    const pace = (spb < 0.4 ? 0.5 : spb > 0.86 ? 2 : 1) * (hand?.pace ?? 1);

    const T = live ? o.play : null;
    /** How much of the planned accents runs by itself. */
    const auto = T ? T.show : 1;

    // ---------------------------------------------------------- blackouts and full white
    let black = this.held.black ? 1 : 0;
    let white = this.held.white;
    if (live) {
      if (!hand?.alone) for (const [a, z] of this.blacks) if (sig.t >= a && sig.t < z) black = 1;
      if (auto > 0.5 && !hand?.alone) for (const [a, z, w] of this.whites) if (sig.t >= a && sig.t < z) white = Math.max(white, w * (1 - (sig.t - a) / (z - a)) ** 0.7);
      if (cue?.fill === 'black' && rem < (spb < 0.4 ? 2 : 1)) black = 1;
      if (cue?.fill === 'white' && rem < 1 && auto > 0.5) white = Math.max(white, 1 - rem);
      if (T) white = Math.max(white, T.white);
    }
    if (o.safe) {
      white *= 0.35;
      this.white = damp(this.white, white, 5, dt);
      this.master = damp(this.master, 1 - black * 0.8, 5, dt);
    } else {
      this.white = white > this.white ? white : damp(this.white, white, 14, dt);
      this.master = damp(this.master, 1 - black, black > 0 ? 60 : 90, dt);
    }
    this.gm = damp(this.gm, hand?.level ?? 1, 12, dt);
    const master = this.master * this.gm * (T ? 1 - (o.safe ? 0.25 : 0.6) * T.dip : 1);
    const chaseFill = live && cue?.fill === 'chase' && rem < 2 && auto > 0.5 ? (2 - rem) / 2 : -1;
    const strobeFill = live && cue?.fill === 'strobe' && rem < 1 && auto > 0.5;
    const crew = T ? lerp(T.base, 1, T.show) : 1;
    const mb = b + (T ? T.moves : 0);

    // ---------------------------------------------------------- moving lights
    this.rig.motor = damp(this.rig.motor, peak || !cue || cue.kind === 'build' ? 1 : 0.42, 3, dt);
    const nx = this.next;
    const pre = nx && rem < 2.2 ? nx : null;
    const groups = this.rig.groups;
    for (const name in groups) {
      const g = name as GroupName;
      const list = groups[g];
      if (!list.length) continue;
      const A = this.part(look, g);
      const B = this.old ? this.part(this.old.look, g) : undefined;
      const N = pre ? this.part(pre.look, g) : undefined;
      for (const f of list) {
        let la = 0;
        let lb = 0;
        const n = list.length;
        if (A) la = A.lv * this.dim(A.dm, f, n, b * pace, b, p, sig, o.safe) * k;
        if (B && k < 1) lb = B.lv * this.dim(B.dm, f, n, b * pace, b, this.oldP, sig, o.safe) * (1 - k);
        let L = la + lb;
        const main = la >= lb && A ? A : B ?? A;
        if (peak && main && main.dm.p === 'on') L *= 0.8 + 0.34 * sig.kick;
        if (chaseFill >= 0) L *= 0.1 + 1.1 * sat(1 - Math.abs(Math.abs(f.u) - fract(chaseFill * 4)) * 3);
        if (strobeFill && !o.safe) L *= fract(b * 4) < 0.5 ? 1.15 : 0.08;
        let hot = 0;
        if (T && g !== 'follow') {
          L *= crew;
          // A hit throws open every lamp this look uses, wherever its own pattern is at.
          hot = T.beams * this.answers(T.part, f);
          const lv = main ? main.lv : 0;
          if (hot > 0.01) L = Math.max(L, Math.min(1.2, 0.25 + lv) * (lv > 0 ? 1 : 0) * hot);
        }
        if (this.white > 0.01) L = Math.max(L, this.white * (g === 'follow' || g === 'delay' ? 0 : 0.95));
        L *= master;

        if (main) {
          this.paint(main.cl, f, n, b, p, main === A ? pal : all ?? this.old?.pal ?? pal, this.c);
          if (A && B && main === A && lb > 0.02) {
            this.paint(B.cl, f, n, b, this.oldP, all ?? this.old?.pal ?? pal, this.c2);
            const w = lb / (la + lb);
            for (let i = 0; i < 3; i++) this.c[i] = lerp(this.c[i], this.c2[i], w);
          }
          const pale = Math.max(this.white * 0.85, hot * hot * 0.3);
          if (pale > 0.01) for (let i = 0; i < 3; i++) this.c[i] = lerp(this.c[i], 1, pale);
          f.r = this.c[0];
          f.g = this.c[1];
          f.b = this.c[2];
          f.zoom = main.zoom;
          f.gobo = main.gobo;
          f.prism = main.prism;
          f.rot = main.spin * b * TAU;
        } else if (this.white > 0.01) {
          // Lamps this look has no use for join in, and they have to be white as well.
          f.r = f.g = f.b = f.zoom = 1;
          f.gobo = -1;
          f.prism = 0;
        }
        f.level = L;

        // Dark lamps travel to where the next cue needs them, so nobody sees the move.
        if (L < 0.012 && N && pre) this.point(f, g, n, N.mv, pre.beat - this.beatZero, pace, 0);
        else if (A && (la >= lb || !B)) this.point(f, g, n, A.mv, mb, pace, p);
        else if (B && lb > 0) this.point(f, g, n, B.mv, mb, pace, this.oldP);
        else if (A) this.point(f, g, n, A.mv, mb, pace, p);
      }
    }
    if (jumped) this.rig.snap();

    // ---------------------------------------------------------- strobes and blinders
    const { strobe, blind } = this.held;
    const strobeHit: Hit = strobe ? { p: 'random', lv: 1, c: -1 } : strobeFill ? { p: 'roll', lv: 1, c: -1 } : look.strobe;
    const blindHit: Hit = blind ? { p: 'down', lv: 1, c: -1 } : look.blind;
    this.flash(this.rig.strobes, strobeHit, sig, b, p, pal, dt, o, false, k * auto, T ? T.strobe : 0);
    this.flash(this.rig.blinders, blindHit, sig, b, p, pal, dt, o, true, k * auto, T ? T.blind : 0);

    // ---------------------------------------------------------- pixel tape
    for (const key in STRIP) {
      const i = STRIP[key as keyof typeof STRIP];
      const s = look.strips[key as keyof typeof STRIP];
      const v = stripUniforms.uStrip.value[i];
      const lv = (s ? s.lv : 0) * (live ? 0.8 + 0.35 * sig.kick : 1) * master * (T ? Math.min(1.2, lerp(0.45, 1, crew) + 0.45 * T.beams) : 1);
      if (s) {
        v.x = s.mode;
        v.y = s.rate;
        v.z = s.dens;
        const ca = pal.c[s.a];
        const cb = pal.c[s.b];
        const w = this.white * 0.8;
        stripUniforms.uStripA.value[i].set(lerp(ca[0], 1, w), lerp(ca[1], 1, w), lerp(ca[2], 1, w));
        stripUniforms.uStripB.value[i].set(lerp(cb[0], 1, w), lerp(cb[1], 1, w), lerp(cb[2], 1, w));
      }
      v.w = damp(v.w, Math.max(lv, this.white * 0.9 * master), master < 0.5 ? 60 : o.safe ? 5 : 18, dt);
    }
    stripUniforms.uVu.value = damp(stripUniforms.uVu.value, live ? sat(sig.low * 0.55 + sig.kick * 0.6) : 0.3 + 0.15 * Math.sin(this.idle), 26, dt);

    // ---------------------------------------------------------- lasers
    // The two spare machines keep the picture they are showing for as long as it is wanted.
    for (let j = 0; j < 2; j++) if (this.rayOf[j] && !this.rays.some((r) => r.what === this.rayOf[j])) this.rayOf[j] = null;
    for (const r of this.rays) if (!this.rayOf.includes(r.what)) {
      const j = this.rayOf.indexOf(null);
      if (j >= 0) this.rayOf[j] = r.what;
    }
    for (let i = 0; i < 4; i++) {
      const l = this.lasers[i];
      const s = i < 2 ? look.laser[i] : undefined;
      const own = i >= 2 && T ? T.lasers[i - 2] : undefined;
      const ray = i >= 2 && !T ? this.rays.find((r) => r.what === this.rayOf[i - 2]) : undefined;
      let want = 0;
      if (s) {
        const x = fract(b);
        const gate = s.dm === 'kick' ? Math.max(sig.kick, 0.12) : s.dm === 'alt' ? ((Math.floor(b * 2) + i) & 1 ? 1 : 0.06) : s.dm === 'eighth' ? (fract(b * 2) < 0.55 ? 1 : 0.05) : s.dm === 'chase' ? 0.3 + 0.7 * (1 - x) : 1;
        want = s.lv * (o.safe && s.dm !== 'on' ? 0.6 : gate) * auto;
        l.kind = s.p;
        l.rate = s.rate;
        l.spread = s.spread;
        const c = pal.c[s.c];
        l.color[0] = c[0];
        l.color[1] = c[1];
        l.color[2] = c[2];
      } else if (own) {
        want = own.lv;
        if (want > 0.01) {
          l.kind = own.kind;
          l.rate = own.rate;
          l.spread = own.spread;
          const c = pal.c[own.c];
          l.color[0] = c[0];
          l.color[1] = c[1];
          l.color[2] = c[2];
        }
      } else if (ray) {
        const [rate, spread, ci] = RAY[ray.what]!;
        l.kind = ray.what;
        l.rate = rate;
        l.spread = spread;
        const c = pal.c[ci];
        l.color[0] = c[0];
        l.color[1] = c[1];
        l.color[2] = c[2];
        want = 1.1 * ray.power;
      }
      const env = (this.laserEnv[i] = damp(this.laserEnv[i], want * master * (i < 2 ? k : 1), want > this.laserEnv[i] ? 50 : 24, dt));
      l.lv = env < 0.01 ? 0 : env;
    }

    // ---------------------------------------------------------- halo rings, ball, drones, façade
    const h = look.halo;
    for (let i = 0; i < this.halos.length; i++) {
      const ring = this.halos[i];
      this.haloY[i] = damp(this.haloY[i], h.y[i] + h.rise * (p - 0.5) * 2 * (cue ? 1 : 0), 0.8, dt);
      this.haloT[i] = damp(this.haloT[i], h.tilt[i], 0.9, dt);
      const ph = b * pace * h.rate * TAU + i * 1.1;
      ring.y = this.haloY[i] + Math.sin(ph * 0.5 + i) * h.swing * 1.4;
      ring.tilt = this.haloT[i] + Math.sin(ph) * h.swing;
      ring.roll = Math.cos(ph * 0.73 + i * 2.1) * h.swing;
    }
    this.setHalos();
    this.ball = damp(this.ball, look.ball * master * k * (T ? lerp(0.55, 1, crew) : 1), 4, dt);
    this.drones = look.drones;
    const f0 = pal.c[0];
    const f1 = pal.c[1];
    facade.uFacA.value.set(f0[0], f0[1], f0[2]);
    facade.uFacB.value.set(f1[0], f1[1], f1[2]);
    facade.uFac.value.x = damp(facade.uFac.value.x, look.facade * (live ? 0.75 + 0.4 * sig.kick : 0.8), 9, dt);
    facade.uFac.value.y = peak ? 0.5 : 0.12;
    facade.uFac.value.z = damp(facade.uFac.value.z, peak ? 0.6 : 0.15, 2, dt);

    // ---------------------------------------------------------- crowd
    const w = look.wrist;
    const cu = crowdUniforms;
    cu.uWrist.value.x = w.lv > 0 ? w.mode : cu.uWrist.value.x;
    cu.uWrist.value.y = w.rate;
    cu.uWrist.value.z = w.dens;
    cu.uWrist.value.w = damp(cu.uWrist.value.w, Math.max(w.lv * (live ? 0.75 + 0.45 * sig.kick : 1) * (T ? lerp(0.3, 1.1, T.crowd) : 1), this.white * 1.2) * (0.25 + 0.75 * master) * (site.bands ? 1 : 0), 9, dt);
    cu.uWristA.value.set(...pal.c[w.a]);
    cu.uWristB.value.set(...pal.c[w.b]);
    cu.uTorch.value.x = damp(cu.uTorch.value.x, look.torch, 0.7, dt);
    for (let i = 0; i < 16; i++) spectrumUniform.value[i] = damp(spectrumUniform.value[i], sig.spec[i], 30, dt);
    const M = this.mood;
    const m = look.mood;
    const rate = peak ? 5 : 1.4;
    // The room reads the song: people join in only as far as the music carries them.
    const drive = (cue ? 0.55 + 0.45 * sig.energy : 1) * (T ? lerp(0.3, 1.15, T.crowd) : 1);
    const wild = T ? smooth(0.22, 0.7, T.crowd) : 1;
    M.sway = damp(M.sway, m.sway, rate, dt);
    M.bounce = damp(M.bounce, m.bounce * drive, rate, dt);
    M.jump = damp(M.jump, m.jump * wild * (cue ? smooth(0.35, 0.8, sig.energy + (peak ? 0.2 : 0)) : 1), rate, dt);
    M.hands = damp(M.hands, m.hands * drive, rate, dt);
    M.clap = damp(M.clap, m.clap * wild, rate, dt);
    M.wave = damp(M.wave, m.wave, 1.2, dt);
    M.phone = damp(M.phone, m.phone, 0.9, dt);
    M.energy = damp(M.energy, cue ? sat(cue.energy * 0.5 + sig.energy * 0.6) : 0.2, 2, dt);
    cu.uMoodA.value.set(M.sway, M.bounce, M.jump, M.hands);
    cu.uMoodB.value.set(M.clap, M.wave, M.phone, M.energy);

    // ---------------------------------------------------------- screens
    const s = this.screen;
    s.family = look.screens;
    s.index = cue ? cue.visual : 0;
    s.pal = pal;
    s.p = p;
    s.kind = cue ? cue.kind : 'idle';
    s.level = master;
  }

  /** What a group of lamps does in this look. In a small rig, lamps with nothing to do take over a part nobody plays. */
  private part(look: Look, g: GroupName): Layer | undefined {
    const own = look.g[g];
    if (own) return own;
    const from = site.borrow[g];
    if (from) for (const q of from) if (look.g[q]) return look.g[q];
    return undefined;
  }

  /** Which lamps light up for a hit: everything for a perfect one, a pattern for the others. */
  private answers(part: number, f: Fixture): number {
    switch (part) {
      case 1: return f.n & 1 ? 1 : 0.4;
      case 2: return f.n & 1 ? 0.4 : 1;
      case 3: return Math.abs(f.u) > 0.45 ? 1 : 0.35;
      case 4: return Math.abs(f.u) > 0.45 ? 0.35 : 1;
      default: return 1;
    }
  }

  private key(by: By, f: Fixture, n: number): number {
    return by === 'u' ? f.u : by === 'abs' ? Math.abs(f.u) : by === 'row' ? f.row : by === 'ring' ? f.a / TAU : f.n / n;
  }

  private dim(d: Dim, f: Fixture, n: number, mb: number, b: number, p: number, sig: Signals, safe: boolean): number {
    const key = this.key(d.by, f, n);
    const idx = d.by === 'row' ? f.row : f.n;
    let v = 1;
    const x = d.rate * mb;
    switch (d.p) {
      case 'on': return 1;
      case 'pulse': v = Math.exp(-fract(x + d.ph * key) * (1.1 + 2.1 / d.w)); break;
      case 'chase': {
        const q = fract(key - x + d.ph);
        v = q > 1 - d.w ? smooth(1 - d.w, 1, q) : 0;
        break;
      }
      case 'bounce': {
        const at = tri(x * 0.5);
        const kk = d.by === 'abs' ? key : d.by === 'row' ? f.row / 4 : f.n / (n - 1);
        v = sat(1.25 - Math.abs(kk - at) / d.w);
        break;
      }
      case 'alt': {
        const s = Math.floor(x);
        v = (idx + s) & 1 ? 0 : 1 - 0.45 * fract(x);
        break;
      }
      case 'thirds': {
        const s = Math.floor(x);
        v = (((idx + s) % 3) + 3) % 3 === 0 ? 1 - 0.4 * fract(x) : 0;
        break;
      }
      case 'rand': {
        const r = safe ? Math.min(d.rate, 1) * mb : x;
        v = hash1(Math.floor(r) * 1.37 + f.id * 3.71) < d.w ? 1 - 0.6 * fract(r) : 0;
        break;
      }
      case 'wave': v = Math.pow(0.5 + 0.5 * Math.sin(TAU * (d.rate * b + d.ph * key)), 1.6); break;
      case 'center': v = sat(1.2 - Math.abs(Math.abs(f.u) - fract(x) * (1 + d.w)) / d.w); break;
      case 'kick': v = sat(sig.kick * 0.9 + sig.low * 0.18); break;
      case 'snare': v = sig.snare; break;
      case 'hat': v = sig.hat; break;
      case 'eq': {
        const s = sig.spec[Math.min(15, Math.floor(Math.abs(f.u) * 13.99))];
        v = f.group === 'ladder' ? sat(s * 6.2 - f.row) : Math.pow(s, 1.5) * 1.1;
        break;
      }
      case 'fill': {
        const kk = d.by === 'row' ? f.row / 4.01 : d.by === 'n' ? f.n / n : key;
        v = sat((p * 1.12 - kk) * 9) * (0.75 + 0.25 * sig.kick);
        break;
      }
      case 'strobe': v = fract(b * (safe ? 1 : 6)) < 0.5 ? 1 : 0; break;
      case 'roll': {
        // Subdivides faster and faster as the section runs out: quarters, eighths, sixteenths.
        const r = p < 0.5 ? 1 : p < 0.75 || safe ? 2 : p < 0.92 || sig.spb < 0.42 ? 4 : 8;
        const y = b * r * Math.abs(d.rate);
        const s = Math.floor(y);
        const q = fract(y);
        if (d.by === 'row') v = (((d.rate < 0 ? -s : s) % 5) + 5) % 5 === f.row ? 1 - 0.5 * q : 0;
        else if (d.by === 'ring') {
          const z = fract(key - (d.rate < 0 ? -1 : 1) * y * 0.25);
          v = z > 1 - d.w ? smooth(1 - d.w, 1, z) : 0;
        } else if (d.by === 'abs') v = sat(1.2 - Math.abs(key - q * 1.2) / d.w);
        else v = (idx + s) & 1 ? 0 : 1 - 0.55 * q;
        v *= 0.55 + 0.5 * p;
        break;
      }
      case 'bar': v = Math.exp(-(((b % sig.meter) + sig.meter) % sig.meter) * 1.5); break;
    }
    return d.floor + (1 - d.floor) * v;
  }

  private paint(c: Col, f: Fixture, n: number, b: number, p: number, pal: Palette, out: RGB) {
    const A = pal.c[c.a];
    const B = pal.c[c.b];
    let w = 0;
    switch (c.p) {
      case 'alt': w = f.n & 1; break;
      case 'split': w = f.u < 0 ? 0 : 1; break;
      case 'grad': w = 0.5 + 0.5 * Math.sin(f.u * 1.5 + b * 0.06); break;
      case 'flip': w = Math.floor(b * c.rate) & 1; break;
      case 'chase': w = fract(f.n / n - b * c.rate) < 0.35 ? 1 : 0; break;
      case 'rows': w = f.row & 1; break;
      case 'heat': w = p * p; break;
      case 'rainbow': {
        const h = hsv(f.n / n + b * c.rate, 1, 1);
        out[0] = h[0]; out[1] = h[1]; out[2] = h[2];
        return;
      }
    }
    out[0] = lerp(A[0], B[0], w);
    out[1] = lerp(A[1], B[1], w);
    out[2] = lerp(A[2], B[2], w);
  }

  /** Turn a movement program into a direction for one lamp, in that lamp's own frame. */
  private point(f: Fixture, g: GroupName, n: number, m: Move, b: number, pace: number, p: number) {
    if (g === 'follow') {
      // Follow spots have a person behind them: they drift a little.
      const q = b * 0.11 + f.n * 2.3;
      const S = site.star;
      f.aimAt(S[0] + Math.sin(q) * 0.35, S[1] + Math.sin(q * 1.7) * 0.2, S[2]);
      return;
    }
    const key = m.by === 'row' ? f.row : m.by === 'n' ? f.n / n : m.by === 'abs' ? Math.abs(f.u) : m.by === 'ring' ? f.a / TAU : f.u;
    const x = m.rate * pace * b + m.ph * key;
    let sa = m.sa * osc(m.wave, x, f.id);
    if (m.mirror && f.u < 0) sa = -sa;
    const sb = m.sb * osc(m.wave, x + m.quad, f.id + 71);
    const e = smooth(0, 1, p);
    const spread = m.spread + m.riseSpread * e;
    const T = m.tilt + m.riseTilt * e + sb;
    const d = this.d;

    if (g === 'halo0' || g === 'halo1' || g === 'halo2') {
      const el = this.halos[f.row].group.matrixWorld.elements;
      const ca = Math.cos(f.a);
      const s1 = Math.sin(f.a);
      const S = spread + sa;
      const cs = Math.cos(S) * Math.cos(T);
      const ss = Math.sin(S) * Math.cos(T);
      const st = Math.sin(T);
      // Ring axes in the world: X and Z span the ring, -Y looks down through it.
      const rx = el[0] * ca + el[8] * s1, ry = el[1] * ca + el[9] * s1, rz = el[2] * ca + el[10] * s1;
      const tx = -el[0] * s1 + el[8] * ca, ty = -el[1] * s1 + el[9] * ca, tz = -el[2] * s1 + el[10] * ca;
      d.x = -el[4] * cs + rx * ss + tx * st;
      d.y = -el[5] * cs + ry * ss + ty * st;
      d.z = -el[6] * cs + rz * ss + tz * st;
    } else if ((g === 'sky' && f.row === 1) || (g === 'runway' && f.row === 1)) {
      // Crown: leaning outwards around a curve.
      const lean = spread * 0.75 + sa;
      const tang = T * 0.8;
      const ca = Math.cos(f.a);
      const s1 = Math.sin(f.a);
      d.x = ca * Math.sin(lean) - s1 * Math.sin(tang);
      d.y = Math.cos(lean) * Math.cos(tang);
      d.z = s1 * Math.sin(lean) + ca * Math.sin(tang);
    } else if (g === 'rim') {
      const E = (site.elev.rim ?? -0.46) + T;
      const A = spread * 0.25 * Math.sin(f.n * 1.7) + sa;
      const nx = -Math.cos(f.a);
      const nz = -Math.sin(f.a);
      const ce = Math.cos(E);
      d.x = ce * (nx * Math.cos(A) - nz * Math.sin(A));
      d.y = Math.sin(E);
      d.z = ce * (nx * Math.sin(A) + nz * Math.cos(A));
    } else if (site.elev[g] !== undefined) {
      const A = spread * f.u + sa;
      const E = (g === 'wash' && f.row === 9 ? -0.72 : site.elev[g]!) + T;
      const ce = Math.cos(E);
      d.x = Math.sin(A) * ce;
      d.y = Math.sin(E);
      d.z = Math.cos(A) * ce;
    } else {
      const down = g === 'delay' && f.row === 0 ? -1 : 1;
      const u = g === 'delay' ? ((f.col % 3) - 1) * 0.6 + f.u * 0.5 : g === 'tower' ? f.u + ((f.col - 1.5) / 1.5) * 0.35 : f.u;
      const A = spread * u + sa;
      const t = down < 0 ? 0.75 + T * 0.5 : T;
      d.x = Math.sin(A);
      d.y = Math.cos(A) * Math.cos(t) * down;
      d.z = Math.cos(A) * Math.sin(t);
    }

    const F = sat(m.focus + m.focusRise * e);
    if (F > 0.001) {
      const P = site.points[m.at];
      let qx = P[0] - f.x, qy = P[1] - f.y, qz = P[2] - f.z;
      const l = Math.hypot(qx, qy, qz) || 1;
      qx /= l; qy /= l; qz /= l;
      d.x = lerp(d.x, qx, F);
      d.y = lerp(d.y, qy, F);
      d.z = lerp(d.z, qz, F);
    }
    f.aim(d.x, d.y, d.z);
  }

  /** `own` is a flash fired by hand, on top of the pattern. */
  private flash(list: Panel[], hit: Hit, sig: Signals, b: number, p: number, pal: Palette, dt: number, o: Overrides, bulb: boolean, k: number, own = 0) {
    const col: RGB = bulb ? WARM : hit.c >= 0 ? pal.c[hit.c] : [1, 1, 1];
    const meter = sig.meter;
    const bar = ((b % meter) + meter) % meter;
    const phrase = ((b % (meter * 4)) + meter * 4) % (meter * 4);
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      let v = 0;
      switch (hit.p as StrobeKind) {
        case 'snare': v = sig.snare > 0.45 ? sig.snare : 0; break;
        case 'kick': v = sig.kick > 0.4 ? sig.kick : 0; break;
        case 'eighth': v = (i + Math.floor(b * 2)) & 1 && fract(b * 2) < 0.3 ? 1 : 0; break;
        case 'roll': {
          const r = p < 0.4 ? 1 : p < 0.7 ? 2 : p < 0.9 || sig.spb < 0.42 ? 4 : 8;
          v = fract(b * r) < 0.32 && (p > 0.7 || hash1(i + Math.floor(b * r) * 7.7) < 0.5) ? 0.35 + 0.65 * p : 0;
          break;
        }
        case 'random': v = hash1(i * 5.1 + Math.floor((this.held.strobe ? this.idle : b * sig.spb) * 15) * 1.7) > 0.72 ? 1 : 0; break;
        case 'ladder': v = sat(1.1 - Math.abs(Math.abs(q.u) - fract(b) * 1.3) / 0.16) * (fract(b * 8) < 0.6 ? 1 : 0.2); break;
        case 'down': v = this.held.blind && bulb ? 1 : bulb ? Math.exp(-phrase * 0.9) + 0.4 * Math.exp(-bar * 1.6) : Math.exp(-bar * 2.4); break;
      }
      v = Math.min(1, v * hit.lv) * k;
      // By hand: the panels flicker at random while the burst lasts, the bulbs simply glow up.
      if (own > 0.01) v = Math.max(v, bulb ? own : list.length < 4 || hash1(i * 5.1 + Math.floor(this.idle * 22) * 1.7) > 0.42 ? own : 0);
      if (this.white > 0.02) v = Math.max(v, this.white);
      v *= this.master * this.gm;
      if (o.safe) q.level = damp(q.level, v * (bulb ? 0.35 : 0.08), 4, dt);
      // Tungsten lamps glow on after the hit; LED strobes stop dead.
      else if (bulb) q.level = v > q.level ? damp(q.level, v, 40, dt) : damp(q.level, v, 6.5, dt);
      else q.level = v > q.level ? v : damp(q.level, v, 45, dt);
      if (q.level < 0.004) q.level = 0;
      if (bulb) {
        // Dimming a filament makes it redder.
        const w = q.level;
        q.r = 1;
        q.g = 0.3 + 0.28 * w;
        q.b = 0.06 + 0.16 * w;
      } else {
        q.r = lerp(col[0], 1, this.white);
        q.g = lerp(col[1], 1, this.white);
        q.b = lerp(col[2], 1, this.white);
      }
    }
  }
}
