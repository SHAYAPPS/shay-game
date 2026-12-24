import type { FxEvent, ShotStyle } from '../show/types';

export interface Frame {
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
export type Move = (k: number, t: number, s: number, r: number, o: Frame) => void;

export const put = (o: Frame, x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number, shake = 0.1, roll = 0) => {
  o.x = x; o.y = y; o.z = z; o.tx = tx; o.ty = ty; o.tz = tz; o.fov = fov; o.shake = shake; o.roll = roll;
};
export const frame = (x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number, shake = 0.1): Frame => ({ x, y, z, tx, ty, tz, fov, roll: 0, shake });

export type Vantage = 'foh' | 'crowd' | 'stage' | 'stands' | 'sky';

/** The camera crew of one venue. */
export interface CameraPlan {
  moves: Record<string, Move>;
  style: Record<ShotStyle, string[]>;
  /** What to point at when something is about to go off. */
  event: Partial<Record<FxEvent['kind'], string[]>>;
  /** Drones are up: look there. */
  drones: string[];
  /** Close pictures of dancers and flames in the middle of a drop. */
  detail: string[];
  /** Too lively for people who feel sick easily. */
  busy: string[];
  /** Steady pictures of the whole stage, for when somebody is playing the lights. */
  play: string[];
  /** Vantage points people can pick for themselves. */
  fixed: Record<Vantage, () => Frame>;
  /** The slow turn of the vantage point high above. */
  orbit: { r: number; z: number } | null;
  /** How far the free camera may fly. */
  lo: readonly [number, number, number];
  hi: readonly [number, number, number];
}
