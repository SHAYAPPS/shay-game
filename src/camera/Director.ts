import * as THREE from 'three';
import { clamp, damp, fract, lerp, noise1, Rng, TAU } from '../core/math';
import { site } from '../venue/site';
import type { Runner } from '../show/runner';
import type { Signals } from '../show/signals';
import type { Cue, FxEvent, ShowPlan } from '../show/types';
import { frame, type Frame, type Vantage } from './moves';

export type CamMode = 'auto' | Vantage | 'free';
type MoveName = string;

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
  /** Somebody is playing the show: steady pictures of the whole stage, with room for the notes in front. */
  playing = false;
  /** While nothing plays: look at the stage, not at the surroundings. */
  facing = false;
  /** Where the middle of the stage belongs, as a share of half the picture's height above its centre. */
  lift = 0;
  /** The same sideways: positive moves the stage to the right. */
  aside = 0;
  /** A wider lens, for when only a part of the picture can be seen. */
  wide = 1;
  private widened = 1;
  private lifted = 0;
  private moved = 0;
  private punch = 0;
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

  /** The plan is being edited while it runs: keep the picture. */
  swapPlan(p: ShowPlan | null) {
    this.plan = p;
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

  /** A blow that goes through the whole picture. */
  hit(power: number) {
    this.punch = Math.max(this.punch, power);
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
    const { style: STYLE, event: EVENT, busy, drones, detail } = site.camera;
    let len = 32;
    let list: MoveName[] = this.facing ? site.camera.play : STYLE.reveal;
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
      else if (run.drones > 0 && this.rng.chance(0.3)) list = drones;
      else if (peak && !fresh && this.rng.chance(0.2) && run.style !== 'ballad' && run.style !== 'ambient') list = detail;
      if (this.playing) {
        // Hands and eyes are busy: long, calm pictures, and never the same one twice in a row.
        list = site.camera.play;
        len = m * fast * (peak ? 4 : 8);
      }
      // Cut on the bar line. Cues count their beats from the start of the recording.
      const into = b + run.zero - c.beat;
      const next = Math.ceil((into + 0.5) / m) * m;
      len = Math.max(m, next + len - m - into);
    }
    if (this.calm) list = list.filter((q) => !busy.includes(q));
    if (!list.length) list = STYLE.epic;
    this.shot = this.rng.pickFresh(list, this.recent, this.playing ? 2 : 5);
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
      const hard = newCue && (run.cue!.p0 === 0 || run.cue!.fade < 1 || !this.cue || this.cue.section !== run.cue!.section) && !(this.playing && run.beat < this.startBeat + sig.meter * 2);
      // A new venue has its own camera positions.
      const lost = !(this.shot in site.camera.moves);
      if (lost || live ? lost || hard || run.beat >= this.endBeat || run.beat < this.startBeat - 1 : time - this.idleAt > 14 || this.endBeat < -1e8) this.cut(run, sig, time, newCue);
      this.cue = live ? run.cue : null;
      if (!live && this.endBeat > 0 && this.cue === null) this.endBeat = 0;
      const t = time - this.t0;
      const k = live ? clamp((run.beat - this.startBeat) / Math.max(1, this.endBeat - this.startBeat), 0, 1) : clamp(t / 14, 0, 1);
      site.camera.moves[this.shot](k, t, this.side, this.r, o);
    } else {
      Object.assign(o, site.camera.fixed[this.mode]());
      const orbit = site.camera.orbit;
      if (this.mode === 'sky' && orbit) {
        const a = time * 0.02;
        o.x = Math.sin(a - 0.55) * orbit.r;
        o.z = orbit.z + Math.cos(a - 0.55) * orbit.r;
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
    this.punch *= Math.exp(-dt * 5.5);
    const kick = (this.shakeE * h + this.punch * 1.6 * calm) * 0.0065;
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
    // Make room for the desk by tilting down, which moves the stage up in the picture.
    this.lifted = damp(this.lifted, this.lift, 3, dt);
    const half = Math.tan((cam.fov * Math.PI) / 360);
    if (this.lifted > 0.001) cam.rotateX(-Math.atan(this.lifted * half));
    this.moved = damp(this.moved, this.aside, 3, dt);
    if (Math.abs(this.moved) > 0.001) cam.rotateY(Math.atan(this.moved * half * cam.aspect));
    // Portrait phones need a wider lens to hold the stage.
    const fit = cam.aspect < 1.2 ? lerp(1.42, 1, clamp((cam.aspect - 0.45) / 0.75, 0, 1)) : 1;
    this.widened = damp(this.widened, this.wide, 3, dt);
    const fov = clamp(o.fov * fit * this.zoom * this.widened * (1 - 0.05 * this.punch * calm), 12, 104);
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
    const g = site.surfaceY(this.pos.x, this.pos.z) + 1.2;
    if (this.pos.y < g) this.pos.y = g;
    const { lo, hi } = site.camera;
    this.pos.set(clamp(this.pos.x, lo[0], hi[0]), clamp(this.pos.y, lo[1], hi[1]), clamp(this.pos.z, lo[2], hi[2]));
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
/** Set up one named shot directly; used by the developer page. */
export function poseShot(name: string, k: number, side: number, r: number): Frame {
  const o = frame(0, 0, 0, 0, 0, 0, 50);
  site.camera.moves[name](k, k * 8, side, r, o);
  return o;
}
