import type * as THREE from 'three';
import { SRC, U } from '../render/shared';
import type { CameraPlan } from '../camera/moves';
import type { Room as Echo } from '../audio/engine';
import type { Rng } from '../core/math';
import type { FocusPoint } from '../show/types';
import type { GroupName, Kind, Optics, Rig } from './Rig';
import { stripUniforms } from './Strips';
import type { LightMap } from '../fx/LightMap';

/**
 * A place to play. The show itself (looks, cues, choreography, pyro patterns) knows nothing about
 * rooms: it asks the current site where its lamps, jets, cameras and people are.
 */
export type SiteId = 'club' | 'theatre' | 'festival' | 'arena' | 'stadium';
export type P3 = readonly [number, number, number];

/** Everything a crew can bring along. What is missing simply is not on stage. */
export const GEAR = [
  'lasers', 'sparks', 'heads', 'ball', 'merch',
  'co2', 'wall', 'dancers', 'street', 'strobes',
  'flames', 'sides', 'confetti', 'sound', 'fireworks',
  'halos', 'lasers2', 'dancers2', 'skybeams',
  'drones', 'fireballs', 'wrist',
] as const;
export type GearId = (typeof GEAR)[number];
export type Kit = ReadonlySet<GearId>;
/** The free stadium show has the lot. */
export const FULL_KIT: Kit = new Set(GEAR);

/** A place where an effect goes off, with its position across the stage from -1 to 1. */
export interface Spot {
  x: number;
  y: number;
  z: number;
  u: number;
}
export const rowOf = (xs: number[], y: number, z: number, half: number): Spot[] => xs.map((x) => ({ x, y, z, u: x / half }));

export interface FxPlaces {
  /** Heights and throws compared with the stadium. */
  size: number;
  flames: Spot[];
  /** These join in on the biggest hits. */
  flamesUp: Spot[];
  co2: Spot[];
  sparks: Spot[];
  /** Small fountains along the runway, if there is one. */
  runway: Spot[];
  balls: Spot[];
  comets: Spot[];
  /** Confetti cannons: where they stand and where they point. `paperOnly` ones do not shoot ribbons. */
  guns: { at: P3; to: P3; paperOnly?: boolean }[];
  /** A curtain of sparks falling from the roof. */
  fall: { half: number; z: number; glowY: number; y: (x: number) => number } | null;
  /** Shells break here. Nowhere, when there is a roof. */
  shells: { z: number; y: number; half: number } | null;
}

export interface LaserPlaces {
  top: P3[];
  mid: P3[];
  /** Outer and inner pairs, left to right. */
  out: P3[];
  /** Eyes beside the DJ, for bursts. */
  burst: P3[];
  grid: { half: number; y: number; z: number; high: number; rungX: number; rungZ: number; rungY: number; rungStep: number };
  cage: { x: number; y: number; z: number; r: number; open: number; high: number };
  reach: number;
  gain: number;
  /** Between these distances from the camera the operator turns them up. */
  near: readonly [number, number];
}

export interface CrowdPlan {
  /** Puts down everyone who fits, floor first. Keys group neighbours that are drawn together. */
  fill(put: (key: string, floor: boolean, x: number, y: number, z: number, yaw: number) => void, rng: Rng): void;
  /** Where the stage light on people comes from: half width, height, z. */
  front: P3;
  /** The glow behind heads seen from the audience: half width, height, gain, falloff. */
  back: readonly [number, number, number, number];
  /** Centre of wristband patterns (x, z), their scale, and the height of the top row. */
  wrist: readonly [number, number, number, number];
}

/** Walls and ceiling of a closed room, so beams can land on them. */
export interface Room {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y1: number;
}
/** left, right, behind the stage, behind the audience, ceiling */
export type Face = 0 | 1 | 2 | 3 | 4;

/** Motorised light rings above the stage. */
export interface HaloRing {
  group: THREE.Group;
  radius: number;
  /** Set by the show: height offset and tilt. */
  y: number;
  tilt: number;
  roll: number;
}

export interface Built {
  group: THREE.Group;
  /** What the side-screen cameras can see, besides the performers. */
  feed: THREE.Object3D[];
  halos: HaloRing[];
  /** Put the rings where the show wants them. */
  updateHalos?(): void;
  /** Flags, wheels and other things that move by themselves. */
  tick?(time: number, dt: number): void;
  /** Lamps that belong to the building: neon, bar, chandelier. `house` is 1 before the show and near 0 during it. */
  light?(map: LightMap, house: number, time: number): void;
}

export interface Site {
  id: SiteId;
  /** Same key, same building: it can be kept and used again. */
  key: string;
  /** World rectangle covered by the top-down light map. */
  lmap: { x0: number; x1: number; z0: number; z1: number };
  room: Room | null;
  /** Height of the surface seen from above (floor, deck, stands), without the roof. */
  surfaceY(x: number, z: number): number;
  /** Distance to the first thing a beam lands on, or `maxLen` when it leaves into the sky. */
  castBeam(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxLen: number): number;
  /** Which wall a landing point is on; -1 for anything seen from above. */
  face?(x: number, y: number, z: number): Face | -1;

  /** Position and size of the light sources everything is lit by. */
  src: Record<keyof typeof SRC, readonly [number, number, number, number]>;
  /** Strength of the LED walls as lamps. */
  screens: { main: number; side: number };
  /** Brightness of lamps in this space compared with the stadium. */
  gain: { beam: number; spot: number; rig: number; flash: number; bounce: number; flare: number };
  optics?: Partial<Record<Kind, Partial<Optics>>>;
  ambient: P3;
  /** Extra light on everything while the house lights are up, or before the sun is gone. */
  day?: P3;
  air: { fog: number; grain: number; thinY: number; thin: number };
  strips: { pitch: number; pace: number };

  points: Record<FocusPoint, P3>;
  /** What the follow spots follow. */
  star: P3;
  /** Resting elevation of lamps that hang and look outwards. */
  elev: Partial<Record<GroupName, number>>;
  /** Small rigs have fewer kinds of lamps: whose part do these play when their own is empty? */
  borrow: Partial<Record<GroupName, GroupName[]>>;

  /** Where the DJ stands, and where the follow spots shine from. */
  dj: { at: P3; scale: number; key: P3 };
  dancers: { n: number; at(i: number, n: number): P3; drop: number };
  /** There are screens that show the camera feed. */
  feed: boolean;

  fx: FxPlaces;
  lasers: LaserPlaces;
  ball: { at: P3; r: number; reach: number; gain: number } | null;
  drones: { at: P3; size: number } | null;
  /** The audience was given wristbands that light up. */
  bands: boolean;
  crowd: CrowdPlan;
  camera: CameraPlan;
  sound: { room: Echo; stage: P3; sky: P3 };

  build(): Built;
  hang(rig: Rig): void;
}

/** The place we are playing right now. */
export let site!: Site;

export function enterSite(s: Site) {
  site = s;
  const m = s.lmap;
  U.uLmRect.value.set(m.x0, m.z0, 1 / (m.x1 - m.x0), 1 / (m.z1 - m.z0));
  const P = U.uSrcPos.value;
  for (const k in s.src) P[SRC[k as keyof typeof SRC]].set(...s.src[k as keyof typeof SRC]);
  const C = U.uSrcCol.value;
  C[SRC.main].setScalar(s.screens.main);
  for (const i of [SRC.wingL, SRC.wingR, SRC.imagL, SRC.imagR]) C[i].setScalar(s.screens.side);
  U.uAir.value.set(s.air.grain, s.air.thinY, s.air.thin, s.air.fog);
  stripUniforms.uStripK.value.set(s.strips.pitch, s.strips.pace);
  const r = s.room;
  if (r) {
    U.uRoomA.value.set(r.x0, 0, r.z0, 1);
    U.uRoomB.value.set(1 / (r.x1 - r.x0), 1 / r.y1, 1 / (r.z1 - r.z0), 0);
  } else U.uRoomA.value.w = 0;
}

/** Where a ray leaves a box-shaped room: distance and wall. Floors and people are left to the caller. */
export function castRoom(r: Room, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
  let t = 1e9;
  if (dx < -1e-6) t = Math.min(t, (r.x0 - ox) / dx);
  else if (dx > 1e-6) t = Math.min(t, (r.x1 - ox) / dx);
  if (dz < -1e-6) t = Math.min(t, (r.z0 - oz) / dz);
  else if (dz > 1e-6) t = Math.min(t, (r.z1 - oz) / dz);
  if (dy > 1e-6) t = Math.min(t, (r.y1 - oy) / dy);
  return Math.max(0.05, t);
}
export function faceOf(r: Room, x: number, y: number, z: number): Face | -1 {
  const e = 0.12;
  if (y > r.y1 - e) return 4;
  if (x < r.x0 + e) return 0;
  if (x > r.x1 - e) return 1;
  if (z < r.z0 + e) return 2;
  if (z > r.z1 - e) return 3;
  return -1;
}

/** A solid thing in a room: x0, x1, y0, y1, z0, z1. */
export type Box = readonly [number, number, number, number, number, number];
/** Distance to a box, or 1e9. Rays that start inside do not see it. */
export function castBox(b: Box, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
  let near = 0;
  let far = 1e9;
  for (let k = 0; k < 3; k++) {
    const o = k === 0 ? ox : k === 1 ? oy : oz;
    const d = k === 0 ? dx : k === 1 ? dy : dz;
    const a = b[k * 2];
    const c = b[k * 2 + 1];
    if (Math.abs(d) < 1e-6) {
      if (o < a || o > c) return 1e9;
      continue;
    }
    const t0 = (a - o) / d;
    const t1 = (c - o) / d;
    near = Math.max(near, Math.min(t0, t1));
    far = Math.min(far, Math.max(t0, t1));
  }
  return near > 0.02 && near < far ? near : 1e9;
}

/** Walk along a beam through any shape. `solid` says whether a point is inside something. */
export function march(solid: (x: number, y: number, z: number) => boolean, out: (x: number, y: number, z: number, dy: number) => boolean, first: number, most: number) {
  return (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxLen: number): number => {
    let prev = first * 0.6;
    let t = prev;
    let step = first;
    for (let i = 0; i < 90 && t < maxLen; i++) {
      const x = ox + dx * t;
      const y = oy + dy * t;
      const z = oz + dz * t;
      if (solid(x, y, z)) {
        let a = prev;
        let b = t;
        for (let k = 0; k < 6; k++) {
          const m = (a + b) * 0.5;
          if (solid(ox + dx * m, oy + dy * m, oz + dz * m)) b = m;
          else a = m;
        }
        return b;
      }
      if (out(x, y, z, dy)) return maxLen;
      prev = t;
      t += step;
      step = Math.min(step * 1.1, most);
    }
    return Math.min(t, maxLen);
  };
}
