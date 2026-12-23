import * as THREE from 'three';
import { clamp, damp, fract, lerp, noise1, Rng, smooth, TAU } from '../core/math';
import { BOWL, surfaceY } from '../venue/layout';
import type { Runner } from '../show/runner';
import type { Signals } from '../show/signals';
import type { Cue, FxEvent, ShotStyle, ShowPlan } from '../show/types';

export type CamMode = 'auto' | 'foh' | 'crowd' | 'stage' | 'stands' | 'sky' | 'free';

interface Frame {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  fov: number;
  roll: number;
  /** How much it shakes: 0 on a crane, 1 in someone's hand. */
  shake: number;
}

/** `k` runs 0..1 over the planned length of the shot, `t` is seconds, `s` is -1 or 1, `r` 0..1 random. */
type Move = (k: number, t: number, s: number, r: number, o: Frame) => void;

const put = (o: Frame, x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number, shake = 0.1, roll = 0) => {
  o.x = x; o.y = y; o.z = z; o.tx = tx; o.ty = ty; o.tz = tz; o.fov = fov; o.shake = shake; o.roll = roll;
};
/** A point in the stands by angle: 0 is straight opposite the stage, ±90 the sides. */
const stand = (deg: number, d: number) => {
  const a = (deg * Math.PI) / 180;
  const R = BOWL.A + d;
  const x = Math.sin(a) * R;
  const z = BOWL.zc + Math.cos(a) * R;
  return { x, y: surfaceY(x, z) + 1.7, z };
};

const MOVES: Record<string, Move> = {
  front: (k, t, s, _r, o) => put(o, s * lerp(2.6, -1.4, k), 7.4 + 0.5 * Math.sin(t * 0.2), lerp(21.5, 17, k), 0, lerp(14.6, 13.2, k), -50, lerp(63, 57, k), 0.12),
  frontWide: (k, _t, s, _r, o) => put(o, s * lerp(7, 4, k), lerp(19, 17.5, k), lerp(76, 70, k), 0, 15, -50, lerp(47, 43, k), 0.06),
  crane: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(-19, 13, e), lerp(3.3, 14.5, e), lerp(4, 11, e), s * lerp(-2, 1, e), lerp(9, 12, e), -50, lerp(60, 56, e), 0.08, s * lerp(0.05, -0.03, e)); },
  craneDown: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(15, -8, e), lerp(17, 3.4, e), lerp(18, 1, e), 0, lerp(11, 10, e), -49, lerp(54, 62, e), 0.08); },
  flight: (k, _t, s, _r, o) => { const e = k * 0.75 + 0.25 * smooth(0, 1, k); put(o, s * Math.sin(e * 2.2) * 9, lerp(21, 8.6, e), lerp(46, -19, e), 0, lerp(8, 10.5, e), -50, lerp(56, 68, e), 0.1, s * Math.cos(e * 3) * 0.06); },
  flightOut: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(2, 16, e), lerp(9, 25, e), lerp(-16, 40, e), 0, lerp(10, 13, e), -50, lerp(66, 55, e), 0.08); },
  behind: (k, t, s, _r, o) => put(o, s * lerp(3.4, -1.2, k), lerp(8.9, 7.7, k), -54.6, s * -1.5 * k, lerp(7.2, 9, k), 4, lerp(62, 68, k), 0.25 + 0.05 * Math.sin(t)),
  behindHigh: (k, _t, s, _r, o) => put(o, s * lerp(-15, 11, smooth(0, 1, k)), lerp(17, 13.5, k), -56.2, 0, 4, 0, 66, 0.08),
  dj: (k, _t, s, _r, o) => put(o, s * lerp(2.7, 1.2, k), 6.25 + 0.3 * k, lerp(-41.2, -42.2, k), s * -0.2, 6.35, -47.6, lerp(31, 26, k), 0.45),
  djLow: (k, _t, s, _r, o) => put(o, s * lerp(-4.4, -3, k), 5.2, -41.4, 0, 6.55, -47.6, 40, 0.5, s * 0.05),
  djSide: (k, _t, s, _r, o) => put(o, s * lerp(5.6, 4.8, k), 7.1, lerp(-51.6, -50.9, k), s * -4.2, 6.1, -43.6, 50, 0.6),
  djBack: (k, _t, s, _r, o) => put(o, s * lerp(1.7, 1.2, k), 7.3, -50.2, s * -1.1, 6.6, -40, lerp(56, 62, k), 0.6),
  pit: (k, t, s, r, o) => put(o, s * lerp(12 + 8 * r, 8 + 5 * r, k), 1.7, -31.6, s * lerp(5, 2, k), 13.5 + Math.sin(t * 0.3), -52, 78, 0.6, s * 0.06),
  pitCentre: (k, _t, s, _r, o) => put(o, s * lerp(4.4, 5.4, k), 2.9, lerp(-24, -30, k), 0, 12, -50, 74, 0.45),
  handheld: (_k, t, s, r, o) => put(o, s * (5.2 + 7 * r) + 0.2 * Math.sin(t * 0.5), 2.06, 4.5 + 9 * fract(r * 7.7), s * 1.5, 9.4, -50, 62, 1.25),
  handheldFar: (_k, t, s, r, o) => put(o, s * (14 + 9 * r) + 0.2 * Math.sin(t * 0.5), 2.1, 24 + 14 * fract(r * 5.7), 0, 12.5, -50, 50, 1),
  faces: (k, _t, s, r, o) => put(o, s * lerp(5 + 9 * r, 8 + 9 * r, k), 4.4, -33.6, s * lerp(15 + 10 * r, 13 + 8 * r, k), 2.0, -14, lerp(48, 42, k), 0.4),
  facesWide: (k, _t, s, _r, o) => put(o, s * lerp(-34, -20, smooth(0, 1, k)), lerp(6, 8.5, k), -38, s * lerp(8, 18, k), 4, 18, 62, 0.15),
  runway: (k, t, s, _r, o) => put(o, s * 0.9 + 0.3 * Math.sin(t * 0.3), lerp(3.1, 4.2, k), lerp(4.6, -3.2, k), 0, lerp(10, 11.5, k), -50, lerp(62, 68, k), 0.2),
  runwayPull: (k, _t, s, _r, o) => put(o, s * -1.2, lerp(3.6, 6.8, k), lerp(-15, 10, smooth(0, 1, k)), 0, lerp(8, 12, k), -50, 63, 0.15),
  flames: (k, _t, s, _r, o) => put(o, s * lerp(-34, 4, k), lerp(4.1, 4.7, k), -40.8, s * lerp(-14, 34, k), 6.2, -38.2, 64, 0.35),
  dancers: (k, _t, s, _r, o) => put(o, s * lerp(9, 16, k), 3.0, -32.4, s * lerp(11.5, 19, k), 3.7, -41, 44, 0.4),
  side: (k, _t, s, _r, o) => put(o, s * lerp(-52, -48, k), lerp(19, 16, k), lerp(4, 9, k), s * 3, 11, -46, lerp(56, 52, k), 0.08),
  sideLow: (k, _t, s, _r, o) => put(o, s * lerp(-36, -31, k), 3.6, lerp(-25, -21, k), s * 6, 11, -48, 66, 0.35),
  rig: (k, _t, s, _r, o) => put(o, s * lerp(-17, -9, k), lerp(33.5, 35, k), -38.5, s * lerp(6, 2, k), 2, lerp(-12, -4, k), 70, 0.05, s * 0.05),
  halos: (k, t, s, _r, o) => put(o, s * 5 * Math.cos(t * 0.12), 7.3, -34 + 2 * k, 0, 27, -43.5, 72, 0.1, t * 0.03 * s),
  top: (k, t, s, _r, o) => put(o, 0, lerp(56, 47, k), lerp(-8, -12, k), 0, 0, lerp(-12.6, -16.6, k), 72, 0.02, s * (0.3 + t * 0.045)),
  standsHigh: (k, _t, s, r, o) => { const p = stand(s * lerp(24 + 22 * r, 18 + 22 * r, k), 46); put(o, p.x, p.y + 0.4, p.z, 0, 9, -38, lerp(47, 42, k), 0.12); },
  standsMid: (k, _t, s, r, o) => { const p = stand(s * lerp(34 + 24 * r, 40 + 24 * r, k), 13); put(o, p.x, p.y + 0.8, p.z, 0, 12, -46, lerp(52, 47, k), 0.3); },
  aerial: (k, t, s, _r, o) => { const a = s * (0.45 + t * 0.022); put(o, Math.sin(a) * 155, lerp(142, 126, k), 10 + Math.cos(a) * 155, 0, 3, -16, lerp(47, 43, k), 0.02); },
  skyline: (k, t, s, _r, o) => { const a = s * (0.62 - t * 0.014); put(o, Math.sin(a) * 268, lerp(54, 66, k), Math.cos(a) * 268, 0, 40, -40, lerp(44, 40, k), 0.02); },
  lookUp: (k, _t, s, _r, o) => put(o, s * lerp(5, 2, k), 5.2, lerp(17, 13, k), 0, lerp(34, 42, k), -78, 76, 0.15),
  lookUpStands: (k, _t, s, _r, o) => { const p = stand(s * lerp(14, 9, k), 20); put(o, p.x, p.y + 1.4, p.z, 0, lerp(32, 38, k), -80, 62, 0.1); },
};
type MoveName = keyof typeof MOVES;

const STYLE: Record<ShotStyle, MoveName[]> = {
  epic: ['front', 'frontWide', 'flightOut', 'standsHigh', 'flight', 'crane'],
  close: ['dj', 'djLow', 'djSide', 'pit', 'runway', 'pitCentre', 'djBack'],
  float: ['crane', 'standsHigh', 'side', 'runwayPull', 'standsMid', 'halos', 'behindHigh'],
  crowd: ['handheld', 'faces', 'behind', 'handheldFar', 'facesWide', 'runway'],
  rush: ['flight', 'pit', 'handheld', 'behind', 'craneDown', 'sideLow', 'rig', 'pitCentre'],
  reveal: ['skyline', 'aerial', 'standsHigh', 'frontWide', 'crane'],
  intimate: ['runway', 'dj', 'standsMid', 'side', 'crane', 'handheldFar'],
  finale: ['frontWide', 'lookUp', 'aerial', 'top', 'behindHigh', 'flightOut', 'skyline'],
};
/** What to point at when something is about to go off. */
const EVENT: Partial<Record<FxEvent['kind'], MoveName[]>> = {
  firework: ['lookUp', 'lookUpStands', 'skyline', 'aerial', 'frontWide'],
  flame: ['front', 'flames', 'pit', 'frontWide', 'pitCentre', 'side'],
  fireball: ['front', 'frontWide', 'side', 'standsMid'],
  co2: ['front', 'pit', 'behind', 'sideLow'],
  confetti: ['handheld', 'behind', 'facesWide', 'front', 'top'],
  streamer: ['behind', 'handheld', 'front'],
  comet: ['front', 'frontWide', 'lookUp', 'standsHigh'],
  waterfall: ['front', 'frontWide', 'runwayPull', 'side'],
  spark: ['runway', 'front', 'crane', 'dj', 'pitCentre'],
};

/** Vantage points people can pick for themselves. */
const FIXED: Record<Exclude<CamMode, 'auto' | 'free'>, () => Frame> = {
  foh: () => frame(0, 7.6, 21, 0, 14, -50, 62),
  crowd: () => frame(5.6, 2.08, 5.4, 0.5, 9.4, -50, 64, 1.1),
  stage: () => frame(2.4, 8.4, -54.6, 0, 7.4, 4, 66, 0.2),
  stands: () => { const p = stand(26, 44); return frame(p.x, p.y + 0.4, p.z, 0, 9, -38, 48); },
  sky: () => frame(-78, 118, 128, 0, 2, -16, 50, 0.02),
};
function frame(x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number, shake = 0.1): Frame {
  return { x, y, z, tx, ty, tz, fov, roll: 0, shake };
}

/** Cuts the show like a live broadcast, or hands the camera to the person watching. */
export class Director {
  mode: CamMode = 'auto';
  /** Name of the current shot, for the interface. */
  shot: MoveName = 'skyline';
  /** Less movement for people who feel sick easily. */
  calm = false;
  yaw = 0;
  pitch = 0;
  zoom = 1;
  readonly keys = new Set<string>();
  private readonly pos = new THREE.Vector3(0, 9, 30);
  private readonly vel = new THREE.Vector3();
  private f = frame(0, 7.6, 21, 0, 14, -50, 62);
  private t0 = 0;
  private endBeat = 0;
  private startBeat = 0;
  private cue: Cue | null = null;
  private idleAt = 0;
  private side = 1;
  private r = 0.3;
  private n = 0;
  private recent: MoveName[] = [];
  private rng = new Rng(7);
  private plan: ShowPlan | null = null;
  private shakeE = 0;
  private wantYaw = 0;
  private wantPitch = 0;
  private wantZoom = 1;

  setPlan(p: ShowPlan | null) {
    this.plan = p;
    this.rng = new Rng((p?.seed ?? 1) + 99);
    this.cue = null;
    this.endBeat = -1e9;
  }

  setMode(m: CamMode, cam: THREE.PerspectiveCamera) {
    if (m === 'free' && this.mode !== 'free') {
      // Take over from wherever the camera is now.
      this.pos.copy(cam.position);
      const d = cam.getWorldDirection(new THREE.Vector3());
      this.yaw = this.wantYaw = Math.atan2(d.x, -d.z);
      this.pitch = this.wantPitch = Math.asin(clamp(d.y, -1, 1));
      this.vel.set(0, 0, 0);
      this.zoom = this.wantZoom = 1;
    } else if (m !== this.mode) {
      this.yaw = this.pitch = this.wantYaw = this.wantPitch = 0;
      this.zoom = this.wantZoom = 1;
    }
    this.mode = m;
    this.endBeat = -1e9;
  }

  drag(dx: number, dy: number, fov: number) {
    const k = (fov / 60) * 0.0032;
    this.wantYaw -= dx * k;
    this.wantPitch = clamp(this.wantPitch + dy * k, -1.45, 1.45);
  }
  pinch(f: number) {
    this.wantZoom = clamp(this.wantZoom * f, 0.35, 2.2);
  }
  /** Looking around during a broadcast is a glance: the picture goes back to the director's framing. */
  settle() {
    if (this.mode === 'free') return;
    this.wantYaw = this.wantPitch = 0;
    this.wantZoom = 1;
  }

  /** Something big fires in this window? Then the camera should be on it. */
  private event(a: number, b: number): FxEvent | null {
    let best: FxEvent | null = null;
    const rank: Partial<Record<FxEvent['kind'], number>> = { firework: 6, fireball: 5, confetti: 4.5, flame: 4, comet: 3.5, waterfall: 3.4, streamer: 3, co2: 2.6, spark: 2 };
    for (const e of this.plan?.fx ?? []) {
      if (e.t < a) continue;
      if (e.t > b) break;
      if ((rank[e.kind] ?? 0) > (best ? rank[best.kind]! : 0)) best = e;
    }
    return best;
  }

  private cut(run: Runner, sig: Signals, time: number, fresh: boolean) {
    const c = run.cue;
    const b = run.beat;
    let len = 32;
    let list: MoveName[] = STYLE.reveal;
    if (c) {
      const peak = c.kind === 'drop' || c.kind === 'chorus';
      const m = sig.meter;
      const fast = sig.spb < 0.42 ? 2 : 1;
      const bars = peak ? this.rng.pick([2, 2, 1, 2, 4]) : c.kind === 'build' ? (run.screen.p > 0.5 ? 1 : 2) : c.kind === 'verse' ? this.rng.pick([2, 4, 4]) : this.rng.pick([4, 4, 8]);
      len = bars * m * fast * (this.calm ? 2 : 1);
      const tEnd = sig.t + len * sig.spb;
      const e = this.event(sig.t - 0.1, tEnd - 0.6);
      list = STYLE[c.shots];
      if (fresh && peak && (c.fade === 0 || c.p0 === 0)) list = c.shots === 'finale' ? STYLE.finale : STYLE.epic;
      // Follow the pyro most of the time, but keep some surprise.
      if (e && this.rng.chance(fresh ? 0.75 : 0.62)) list = EVENT[e.kind] ?? list;
      else if (run.drones > 0 && this.rng.chance(0.3)) list = ['lookUp', 'lookUpStands', 'aerial'];
      else if (peak && !fresh && this.rng.chance(0.2) && run.style !== 'ballad' && run.style !== 'ambient') list = ['dancers', 'flames'];
      // Cut on the bar line.
      const into = b - c.beat;
      const next = Math.ceil((into + 0.5) / m) * m;
      len = Math.max(m, next + len - m - into);
    }
    if (this.calm) list = list.filter((q) => !['handheld', 'pit', 'flames', 'flight', 'top', 'halos'].includes(q as string));
    if (!list.length) list = STYLE.epic;
    this.shot = this.rng.pickFresh(list, this.recent, 5);
    this.side = this.rng.chance(0.5) ? 1 : -1;
    this.r = this.rng.next();
    this.n++;
    this.t0 = time;
    this.startBeat = b;
    this.endBeat = b + len;
    this.idleAt = time;
  }

  update(cam: THREE.PerspectiveCamera, run: Runner, sig: Signals, dt: number, time: number) {
    const soft = 1 - Math.exp(-dt * 14);
    this.yaw += (this.wantYaw - this.yaw) * soft;
    this.pitch += (this.wantPitch - this.pitch) * soft;
    this.zoom += (this.wantZoom - this.zoom) * soft;
    if (this.mode === 'free') return this.fly(cam, dt);

    const o = this.f;
    if (this.mode === 'auto') {
      const live = sig.playing && run.cue !== null;
      const newCue = live && run.cue !== this.cue;
      // Every section starts with a new picture; inside it, cut on the planned bar.
      const hard = newCue && (run.cue!.p0 === 0 || run.cue!.fade < 1 || !this.cue || this.cue.section !== run.cue!.section);
      if (live ? hard || run.beat >= this.endBeat || run.beat < this.startBeat - 1 : time - this.idleAt > 14 || this.endBeat < -1e8) this.cut(run, sig, time, newCue);
      this.cue = live ? run.cue : null;
      if (!live && this.endBeat > 0 && this.cue === null) this.endBeat = 0;
      const t = time - this.t0;
      const k = live ? clamp((run.beat - this.startBeat) / Math.max(1, this.endBeat - this.startBeat), 0, 1) : clamp(t / 14, 0, 1);
      MOVES[this.shot](k, t, this.side, this.r, o);
    } else {
      Object.assign(o, FIXED[this.mode]());
      if (this.mode === 'sky') {
        const a = time * 0.02;
        o.x = Math.sin(a - 0.55) * 150;
        o.z = 10 + Math.cos(a - 0.55) * 150;
      }
    }

    // Handheld drift, plus the bass moving whatever the camera stands on.
    const calm = this.calm ? 0.25 : 1;
    this.shakeE = damp(this.shakeE, sig.playing ? sig.kick * (0.4 + 0.6 * sig.energy) : 0, 22, dt);
    const h = o.shake * calm;
    const s = time * 1.1 + this.n * 17;
    const n = (q: number) => noise1(s * (0.7 + q * 0.13) + q * 31.7) * 2 - 1;
    const dist = Math.hypot(o.tx - o.x, o.ty - o.y, o.tz - o.z);
    const ang = h * 0.012;
    const kick = this.shakeE * h * 0.0065;
    const jig = fract(run.beat) * TAU;
    o.y += h * 0.05 * n(1) + (o.shake > 0.9 && sig.playing ? 0.035 * calm * run.mood.jump * Math.sin(jig) : 0);
    cam.position.set(o.x + h * 0.05 * n(2), o.y, o.z + h * 0.04 * n(3));
    cam.up.set(0, 1, 0);
    cam.lookAt(o.tx + dist * ang * n(4), o.ty + dist * (ang * n(5) + kick * Math.sin(time * 61)), o.tz);
    if (this.shot === 'top' && this.mode === 'auto') {
      cam.up.set(0, 0, -1);
      cam.lookAt(o.tx, o.ty, o.tz);
    }
    if (o.roll) cam.rotateZ(o.roll * calm);
    cam.rotateZ(h * 0.006 * n(6));
    if (this.yaw || this.pitch) {
      cam.rotateOnWorldAxis(UP, this.yaw);
      cam.rotateX(this.pitch);
    }
    // Portrait phones need a wider lens to hold the stage.
    const fit = cam.aspect < 1.2 ? lerp(1.42, 1, clamp((cam.aspect - 0.45) / 0.75, 0, 1)) : 1;
    const fov = clamp(o.fov * fit * this.zoom, 12, 100);
    if (Math.abs(cam.fov - fov) > 0.001) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  private fly(cam: THREE.PerspectiveCamera, dt: number) {
    const k = this.keys;
    const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const side = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const up = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    const sp = k.has('ShiftLeft') || k.has('ShiftRight') ? 46 : 15;
    const cp = Math.cos(this.pitch);
    const f = new THREE.Vector3(Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    const r = new THREE.Vector3(Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const want = f.multiplyScalar(fwd).addScaledVector(r, side).addScaledVector(UP, up);
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(sp);
    this.vel.lerp(want, 1 - Math.exp(-dt * 5));
    this.pos.addScaledVector(this.vel, dt);
    const g = surfaceY(this.pos.x, this.pos.z) + 1.2;
    if (this.pos.y < g) this.pos.y = g;
    this.pos.clamp(LO, HI);
    cam.position.copy(this.pos);
    cam.up.copy(UP);
    cam.rotation.set(this.pitch, -this.yaw, 0, 'YXZ');
    const fov = clamp(60 * this.zoom, 12, 100);
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }

  /** Touch users fly by dragging with two fingers. */
  nudge(forward: number, side: number) {
    const cp = Math.cos(this.pitch);
    this.pos.x += Math.sin(this.yaw) * cp * forward + Math.cos(this.yaw) * side;
    this.pos.y += Math.sin(this.pitch) * forward;
    this.pos.z += -Math.cos(this.yaw) * cp * forward + Math.sin(this.yaw) * side;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const LO = new THREE.Vector3(-320, 1, -260);
const HI = new THREE.Vector3(320, 220, 340);
/** How many different camera positions the director cuts between. */
export const CAMERAS = Object.keys(MOVES).length;
/** Set up one named shot directly; used by the developer page. */
export function poseShot(name: string, k: number, side: number, r: number): Frame {
  const o = frame(0, 0, 0, 0, 0, 0, 50);
  MOVES[name](k, k * 8, side, r, o);
  return o;
}
