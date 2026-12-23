/**
 * Every measurement of the venue lives here, in metres.
 * The stage sits at negative Z and faces +Z. Y is up. X is left/right seen from the crowd.
 *
 * The stands are a horseshoe: straight sides joined by a half circle, open behind the stage.
 * That shape has an exact offset distance, so rows, seats, light footprints and beam
 * collisions can all be computed from the same two numbers (s along the bowl, d outwards).
 */

export const DECK = { y: 2.2, front: -36, back: -63, half: 42 };
export const CATWALK = { half: 2.6, front: -9, y: 1.8 };
export const BSTAGE = { x: 0, z: -4, r: 6.2, y: 1.8 };

export const SCREEN = {
  /** Main LED wall. */
  z: -60,
  halfW: 18,
  y0: 5.4,
  y1: 25.4,
  /** World rectangle that the content canvas is stretched across. */
  cx0: -42,
  cx1: 42,
  cy0: 2.6,
  cy1: 27.6,
};

/** LED columns that step down and forward on each side of the main wall. */
export const WING = {
  count: 6,
  x0: 20.7,
  step: 3.9,
  w: 2.7,
  y0: 3.6,
  tops: [24.6, 22.0, 19.0, 16.0, 13.2, 10.6],
  z0: -59.4,
  zStep: 1.75,
};

export const IMAG = { x: 51.5, y: 14.5, z: -43, w: 11.5, h: 16, yaw: 0.34 };

export const ARCH = { frontZ: -44, backZ: -58, half: 47, top: 39 };
export const HALO = { y: 26.4, z: -42.5, r: [4.2, 7.4, 10.8], n: [12, 20, 30] };
export const ROOF_TRUSS = { y: 30.5, half: 21, z: [-44.5, -49, -53.5, -57.6] };
export const LADDER = { count: 7, x0: 18.7, step: 3.9, rows: 5 };

export const RISER1 = { half: 20, z0: -58, z1: -46.4, y: 3.4 };
export const RISER2 = { half: 7.5, z0: -55, z1: -45.6, y: 4.6 };
export const DJ = { x: 0, y: 4.6, z: -48.1 };

export const FOH = { x: 0, z: 27, w: 9, d: 7, h: 1.0 };
export const DELAY = [
  { x: -25, z: 14 },
  { x: 25, z: 14 },
];

export const BOWL = {
  A: 50,
  zc: 14,
  zStart: -36,
  t1: { d0: 3, d1: 24.4, y0: 2.0, y1: 12.8, rows: 26 },
  t2: { d0: 23.2, d1: 32.0, y0: 18.6, y1: 24.2, rows: 10 },
  t3: { d0: 32.4, d1: 60.0, y0: 29.6, y1: 51.4, rows: 32 },
  roof: { d0: 20, d1: 66, y0: 61, y1: 55 },
};

export interface BowlPoint {
  x: number;
  z: number;
  /** Unit vector pointing outwards, away from the pitch. */
  nx: number;
  nz: number;
}

export const bowlLength = (d: number) => 2 * (BOWL.zc - BOWL.zStart) + Math.PI * (BOWL.A + d);

/** Position along the bowl at arc length `s` and outward offset `d`. */
export function bowlAt(s: number, d: number, out: BowlPoint = { x: 0, z: 0, nx: 0, nz: 0 }): BowlPoint {
  const straight = BOWL.zc - BOWL.zStart;
  const R = BOWL.A + d;
  if (s < straight) {
    out.x = -R;
    out.z = BOWL.zStart + s;
    out.nx = -1;
    out.nz = 0;
    return out;
  }
  s -= straight;
  const arc = Math.PI * R;
  if (s < arc) {
    const a = Math.PI - s / R;
    out.nx = Math.cos(a);
    out.nz = Math.sin(a);
    out.x = out.nx * R;
    out.z = BOWL.zc + out.nz * R;
    return out;
  }
  s -= arc;
  out.x = R;
  out.z = BOWL.zc - s;
  out.nx = 1;
  out.nz = 0;
  return out;
}

/** Outward distance from the inner edge of the bowl. Negative on the pitch. */
export function bowlDist(x: number, z: number): number {
  if (z <= BOWL.zc) return Math.abs(x) - BOWL.A;
  return Math.hypot(x, z - BOWL.zc) - BOWL.A;
}

/** Height of the surface seen from above (floor, deck, stands), without the roof. */
export function surfaceY(x: number, z: number): number {
  if (z < BOWL.zStart) {
    if (z > DECK.back && Math.abs(x) < DECK.half) return DECK.y;
    return 0;
  }
  const d = bowlDist(x, z);
  if (d < BOWL.t1.d0) {
    if (z < CATWALK.front && Math.abs(x) < CATWALK.half) return CATWALK.y;
    if (Math.hypot(x - BSTAGE.x, z - BSTAGE.z) < BSTAGE.r) return BSTAGE.y;
    return 0;
  }
  const { t1, t2, t3 } = BOWL;
  if (d < t2.d0) return t1.y0 + ((d - t1.d0) / (t1.d1 - t1.d0)) * (t1.y1 - t1.y0);
  if (d < t3.d0) return t2.y0 + ((d - t2.d0) / (t2.d1 - t2.d0)) * (t2.y1 - t2.y0);
  if (d < t3.d1) return t3.y0 + ((d - t3.d0) / (t3.d1 - t3.d0)) * (t3.y1 - t3.y0);
  return 0;
}

export function roofY(x: number, z: number): number {
  if (z < BOWL.zStart) return -1;
  const d = bowlDist(x, z);
  const r = BOWL.roof;
  if (d < r.d0 || d > r.d1) return -1;
  return r.y0 + ((d - r.d0) / (r.d1 - r.d0)) * (r.y1 - r.y0);
}

const solid = (x: number, y: number, z: number): boolean => {
  const top = surfaceY(x, z);
  // The crowd adds about a metre of height wherever people stand or sit.
  const people = z > DECK.front + 4 && Math.abs(top - BSTAGE.y) > 0.01 ? 1.3 : 0;
  if (y < top + people) return true;
  const roof = roofY(x, z);
  return roof > 0 && Math.abs(y - roof) < 1.6;
};

/**
 * Follow a beam through the venue and return the distance to the first thing it lands on,
 * or `maxLen` when it leaves into the sky.
 */
export function castBeam(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxLen: number,
): number {
  let prev = 1.2;
  let t = 1.2;
  let step = 2;
  for (let i = 0; i < 80 && t < maxLen; i++) {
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
    if ((y > 70 && dy > 0) || Math.abs(x) > 180 || z < -240 || z > 180) return maxLen;
    prev = t;
    t += step;
    step = Math.min(step * 1.1, 5);
  }
  return Math.min(t, maxLen);
}

/** World rectangle covered by the top-down light map. */
export const LMAP = { x0: -118, x1: 118, z0: -70, z1: 132 };

/** Is this spot on the pitch free for standing crowd? */
export function crowdAllowed(x: number, z: number): boolean {
  if (z < DECK.front + 4.6) return false;
  if (bowlDist(x, z) > -1.6) return false;
  if (z < CATWALK.front + 1 && Math.abs(x) < CATWALK.half + 1.9) return false;
  if (Math.hypot(x - BSTAGE.x, z - BSTAGE.z) < BSTAGE.r + 1.9) return false;
  if (Math.abs(x - FOH.x) < FOH.w / 2 + 1.2 && Math.abs(z - FOH.z) < FOH.d / 2 + 1.2) return false;
  for (const d of DELAY) if (Math.abs(x - d.x) < 2.4 && Math.abs(z - d.z) < 2.4) return false;
  return true;
}
