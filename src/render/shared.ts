import * as THREE from 'three';

/**
 * Light sources that shine on the whole venue. The first five are LED walls, whose colour is
 * read straight from the picture they are showing, so the crowd is lit by the actual visuals.
 */
export const SRC = {
  main: 0,
  wingL: 1,
  wingR: 2,
  imagL: 3,
  imagR: 4,
  rig: 5,
  pyro: 6,
  flash: 7,
  sky: 8,
} as const;
export const NS = 9;

const vecs4 = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());
const vecs3 = (n: number) => Array.from({ length: n }, () => new THREE.Vector3());

/** Uniforms shared by reference between every material in the venue. */
export const U = {
  uTime: { value: 0 },
  uBeat: { value: 0 },
  uCam: { value: new THREE.Vector3() },
  uCamFwd: { value: new THREE.Vector3() },
  uNearFar: { value: new THREE.Vector2(0.1, 2000) },
  uLightMap: { value: null as THREE.Texture | null },
  uLmRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  /** Light on the walls and ceiling of a closed room, and the box it belongs to. */
  uWallMap: { value: null as THREE.Texture | null },
  uRoomA: { value: new THREE.Vector4(0, 0, 0, 0) },
  uRoomB: { value: new THREE.Vector4(1, 1, 1, 0) },
  uNoise3: { value: null as THREE.Texture | null },
  uScreenAvg: { value: null as THREE.Texture | null },
  uSrcPos: { value: vecs4(NS) },
  uSrcCol: { value: vecs3(NS) },
  uAmbient: { value: new THREE.Vector3(0.006, 0.007, 0.011) },
  uHaze: { value: 1 },
  uWind: { value: new THREE.Vector3() },
  /** Size of the haze clouds (bigger is finer), the height and rate at which they thin out, and how quickly they hide things. */
  uAir: { value: new THREE.Vector4(1, 22, 0.014, 1) },
  tDepth: { value: null as THREE.Texture | null },
  /** Full resolution divided by volumetric resolution. */
  uVolScale: { value: new THREE.Vector2(2, 2) },
  uRes: { value: new THREE.Vector2(1, 1) },
  /** Picture on the LED walls, and the live camera feed on the side screens. */
  uContent: { value: null as THREE.Texture | null },
  uImag: { value: null as THREE.Texture | null },
  uScreenGain: { value: 2.1 },
};

export type SharedUniforms = typeof U;

export const pick = <K extends keyof SharedUniforms>(...keys: K[]): Pick<SharedUniforms, K> => {
  const o = {} as Pick<SharedUniforms, K>;
  for (const k of keys) o[k] = U[k];
  return o;
};

/** Tileable 3D fractal noise: the haze that makes beams visible. */
export function makeNoise3D(n = 64): THREE.Data3DTexture {
  const data = new Uint8Array(n * n * n);
  const layers = [
    { p: 4, a: 0.5 },
    { p: 8, a: 0.27 },
    { p: 16, a: 0.15 },
    { p: 32, a: 0.08 },
  ];
  let seed = 1337;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const acc = new Float32Array(n * n * n);
  for (const { p, a } of layers) {
    const g = new Float32Array(p * p * p * 3);
    for (let i = 0; i < p * p * p; i++) {
      const z = rnd() * 2 - 1;
      const t = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      g[i * 3] = r * Math.cos(t);
      g[i * 3 + 1] = r * Math.sin(t);
      g[i * 3 + 2] = z;
    }
    const s = p / n;
    // Per-axis lookup tables keep this quick.
    const i0 = new Int32Array(n);
    const i1 = new Int32Array(n);
    const fr = new Float32Array(n);
    const fd = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = (i + 0.5) * s;
      i0[i] = Math.floor(v) % p;
      i1[i] = (i0[i] + 1) % p;
      fr[i] = v - Math.floor(v);
      fd[i] = fr[i] * fr[i] * fr[i] * (fr[i] * (fr[i] * 6 - 15) + 10);
    }
    let o = 0;
    for (let z = 0; z < n; z++) {
      const z0 = i0[z] * p * p, z1 = i1[z] * p * p, fz = fr[z], wz = fd[z];
      for (let y = 0; y < n; y++) {
        const y0 = i0[y] * p, y1 = i1[y] * p, fy = fr[y], wy = fd[y];
        const a00 = (z0 + y0) * 3, a10 = (z0 + y1) * 3, a01 = (z1 + y0) * 3, a11 = (z1 + y1) * 3;
        for (let x = 0; x < n; x++) {
          const x0 = i0[x] * 3, x1 = i1[x] * 3, fx = fr[x], wx = fd[x];
          const d = (b: number, dx: number, dy: number, dz: number) => g[b] * dx + g[b + 1] * dy + g[b + 2] * dz;
          const c000 = d(a00 + x0, fx, fy, fz), c100 = d(a00 + x1, fx - 1, fy, fz);
          const c010 = d(a10 + x0, fx, fy - 1, fz), c110 = d(a10 + x1, fx - 1, fy - 1, fz);
          const c001 = d(a01 + x0, fx, fy, fz - 1), c101 = d(a01 + x1, fx - 1, fy, fz - 1);
          const c011 = d(a11 + x0, fx, fy - 1, fz - 1), c111 = d(a11 + x1, fx - 1, fy - 1, fz - 1);
          const x00 = c000 + (c100 - c000) * wx, x10 = c010 + (c110 - c010) * wx;
          const x01 = c001 + (c101 - c001) * wx, x11 = c011 + (c111 - c011) * wx;
          const yy0 = x00 + (x10 - x00) * wy, yy1 = x01 + (x11 - x01) * wy;
          acc[o++] += (yy0 + (yy1 - yy0) * wz) * a;
        }
      }
    }
  }
  let mn = 1e9, mx = -1e9;
  for (let i = 0; i < acc.length; i++) {
    if (acc[i] < mn) mn = acc[i];
    if (acc[i] > mx) mx = acc[i];
  }
  for (let i = 0; i < acc.length; i++) data[i] = Math.round(((acc[i] - mn) / (mx - mn)) * 255);
  const t = new THREE.Data3DTexture(data, n, n, n);
  t.format = THREE.RedFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
