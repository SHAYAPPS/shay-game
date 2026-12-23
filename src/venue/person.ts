import * as THREE from 'three';

/** Body parts, used by the vertex shader to bend the figure. */
const P = { torso: 0, head: 1, armL: 2, foreL: 3, armR: 4, foreR: 5, legs: 6 } as const;
/** Colour slots. Long hair, cap brim and bare arms are only shown on some people. */
const S = { skin: 0, top: 1, pants: 2, hair: 3, shoe: 4, mane: 5, brim: 6, arm: 7 } as const;

type Ring = [y: number, rx: number, rz: number, x?: number, z?: number];

class Builder {
  p: number[] = [];
  n: number[] = [];
  t: number[] = [];
  idx: number[] = [];

  loft(rings: Ring[], seg: number, part: number, slot: number, capTop = true, capBottom = false) {
    const base = this.p.length / 3;
    const k = rings.length;
    for (let j = 0; j < k; j++) {
      const [y, rx, rz, cx = 0, cz = 0] = rings[j];
      const a = rings[Math.max(0, j - 1)];
      const b = rings[Math.min(k - 1, j + 1)];
      const dy = b[0] - a[0] || 1e-3;
      const slope = (b[1] - a[1] + (b[2] - a[2])) / 2 / Math.abs(dy);
      for (let i = 0; i < seg; i++) {
        const an = ((i + 0.5) / seg) * Math.PI * 2;
        const cs = Math.cos(an), sn = Math.sin(an);
        this.p.push(cx + cs * rx, y, cz + sn * rz);
        const nx = cs / Math.max(rx, 0.01), nz = sn / Math.max(rz, 0.01);
        const l = Math.hypot(nx, nz);
        const ny = -slope * Math.sign(dy);
        const m = Math.hypot(1, ny);
        this.n.push(nx / l / m, ny / m, nz / l / m);
        this.t.push(part, slot);
      }
    }
    const up = rings[k - 1][0] > rings[0][0];
    for (let j = 0; j < k - 1; j++)
      for (let i = 0; i < seg; i++) {
        const i2 = (i + 1) % seg;
        const a = base + j * seg + i, b = base + j * seg + i2, c = a + seg, d = b + seg;
        if (up) this.idx.push(a, c, d, a, d, b);
        else this.idx.push(a, d, c, a, b, d);
      }
    const cap = (j: number, dir: number) => {
      const [y, rx, , cx = 0, cz = 0] = rings[j];
      const c = this.p.length / 3;
      this.p.push(cx, y + dir * rx * 0.35, cz);
      this.n.push(0, dir, 0);
      this.t.push(part, slot);
      for (let i = 0; i < seg; i++) {
        const a = base + j * seg + i, b = base + j * seg + ((i + 1) % seg);
        if (dir > 0) this.idx.push(c, b, a);
        else this.idx.push(c, a, b);
      }
    };
    if (capTop) cap(up ? k - 1 : 0, 1);
    if (capBottom) cap(up ? 0 : k - 1, -1);
  }

  ball(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, seg: number, rows: number, part: number, slot: number, from = -1, to = 1) {
    const rings: Ring[] = [];
    for (let j = 0; j <= rows; j++) {
      const v = from + ((to - from) * j) / rows;
      const a = (v * Math.PI) / 2;
      const c = Math.max(Math.cos(a), 0.04);
      rings.push([cy + Math.sin(a) * ry, rx * c, rz * c, cx, cz]);
    }
    this.loft(rings, seg, part, slot, true, true);
  }

  /** Any grid of points, normals taken from the surface itself. */
  grid(nu: number, nv: number, part: number, slot: number, f: (u: number, v: number) => [number, number, number], wrap: boolean) {
    const base = this.p.length / 3;
    const at = (i: number, j: number) => f(wrap ? (((i % nu) + nu) % nu) / nu : Math.min(1, Math.max(0, i / (nu - 1))), Math.min(1, Math.max(0, j / (nv - 1))));
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const q = at(i, j);
        const a = at(i + 1, j), b = at(i - 1, j), c = at(i, j + 1), d = at(i, j - 1);
        const ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2];
        const vx = c[0] - d[0], vy = c[1] - d[1], vz = c[2] - d[2];
        let nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        this.p.push(...q);
        this.n.push(nx, ny, nz);
        this.t.push(part, slot);
      }
    for (let j = 0; j < nv - 1; j++)
      for (let i = 0; i < (wrap ? nu : nu - 1); i++) {
        const a = base + j * nu + i, b = base + j * nu + ((i + 1) % nu), c = a + nu, d = b + nu;
        this.idx.push(a, c, d, a, d, b);
      }
  }

  /** Short hair: a shell over the skull that follows a real hairline and thins out at its edge. */
  hairShell(nu: number, nv: number) {
    this.grid(nu, nv, P.head, S.hair, (u, v) => {
      const az = u * Math.PI * 2;
      // 1 at the face, -1 at the back of the head.
      const f = Math.sin(az);
      const low = f > 0.25 ? 0.18 + 0.55 * Math.min(1, (f - 0.25) / 0.5) : f > -0.35 ? 0.18 - 0.28 * (0.25 - f) / 0.6 : -0.1 - 0.72 * Math.min(1, (-0.35 - f) / 0.5);
      const el = low + (Math.PI / 2 - low) * v;
      const t = 0.021 * Math.min(1, v * 3.2 + 0.05) + 0.006 * Math.max(0, f) * v;
      const c = Math.cos(el), y = Math.sin(el);
      const nape = Math.max(0, -y) * 0.3;
      return [Math.cos(az) * c * (0.073 + t - nape * 0.05), 1.662 + y * (0.105 + t), -0.004 + Math.sin(az) * c * (0.096 + t) + nape * 0.045];
    }, true);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.t, 2));
    g.setIndex(this.idx);
    return g;
  }
}

/** A standing figure 1.75 m tall, facing +Z, arms at its sides. 0 = close-up, 3 = far away. */
export function buildPerson(lod: 0 | 1 | 2 | 3): THREE.BufferGeometry {
  const b = new Builder();
  if (lod === 0) {
    const s = 16;
    b.loft([[0.84, 0.158, 0.118], [0.93, 0.162, 0.12], [1.04, 0.15, 0.108], [1.14, 0.155, 0.112], [1.25, 0.172, 0.12], [1.34, 0.182, 0.118], [1.4, 0.176, 0.104, 0, -0.004], [1.44, 0.138, 0.086, 0, -0.008], [1.472, 0.088, 0.072, 0, -0.01], [1.492, 0.066, 0.064, 0, -0.008]], s, P.torso, S.top, false, true);
    b.loft([[1.45, 0.06, 0.06, 0, -0.012], [1.5, 0.053, 0.055, 0, -0.012], [1.55, 0.05, 0.054, 0, -0.008], [1.6, 0.052, 0.058, 0, -0.004]], 12, P.head, S.skin, false);
    b.loft([[1.543, 0.024, 0.026, 0, 0.055], [1.556, 0.043, 0.048, 0, 0.038], [1.58, 0.057, 0.068, 0, 0.021], [1.612, 0.066, 0.084, 0, 0.009], [1.645, 0.071, 0.093, 0, 0.002], [1.68, 0.073, 0.096], [1.712, 0.069, 0.091, 0, -0.002], [1.74, 0.056, 0.074, 0, -0.003], [1.758, 0.035, 0.047, 0, -0.004]], 14, P.head, S.skin);
    b.ball(0, 1.632, 0.099, 0.012, 0.02, 0.016, 6, 3, P.head, S.skin);
    for (const sd of [1, -1]) b.ball(sd * 0.0755, 1.642, -0.004, 0.009, 0.03, 0.019, 6, 4, P.head, S.skin);
    b.hairShell(22, 9);
    // Long hair falls behind the shoulders; the shader hides it, or gathers it into a ponytail.
    b.loft([[1.31, 0.05, 0.012, 0, -0.118], [1.34, 0.082, 0.024, 0, -0.112], [1.42, 0.098, 0.036, 0, -0.098], [1.5, 0.1, 0.045, 0, -0.078], [1.58, 0.096, 0.056, 0, -0.056], [1.66, 0.09, 0.066, 0, -0.038], [1.71, 0.074, 0.056, 0, -0.03]], 14, P.head, S.mane, true, true);
    b.grid(9, 3, P.head, S.brim, (u, v) => { const a = -Math.PI * (0.08 + 0.84 * u); const r = 0.098 + 0.075 * v; return [Math.cos(a) * r * 0.86, 1.668 - 0.018 * v * v - 0.012 * Math.cos(a) ** 2, -0.012 + Math.sin(a) * r]; }, false);
    for (const sd of [1, -1]) {
      const up = sd > 0 ? P.armL : P.armR;
      const fo = sd > 0 ? P.foreL : P.foreR;
      const x = sd * 0.205;
      b.ball(x * 0.93, 1.385, -0.002, 0.063, 0.066, 0.062, 10, 6, up, S.top);
      b.loft([[1.195, 0.059, 0.06, x], [1.2, 0.062, 0.063, x], [1.27, 0.058, 0.059, x], [1.34, 0.057, 0.058, x * 0.985], [1.4, 0.05, 0.052, x * 0.95]], 10, up, S.top, false, true);
      b.loft([[1.1, 0.038, 0.04, x], [1.15, 0.04, 0.042, x], [1.22, 0.045, 0.047, x], [1.28, 0.046, 0.048, x]], 10, up, S.arm, false, true);
      b.loft([[0.862, 0.024, 0.02, x], [0.885, 0.0245, 0.021, x], [0.94, 0.03, 0.028, x], [1.02, 0.04, 0.038, x], [1.08, 0.041, 0.04, x], [1.14, 0.038, 0.04, x]], 10, fo, S.arm, true);
      // A hand with separate fingers, palm facing the body.
      b.loft([[0.782, 0.012, 0.037, x], [0.8, 0.0145, 0.041, x], [0.83, 0.0165, 0.039, x], [0.872, 0.0185, 0.024, x]], 9, fo, S.skin, true, true);
      for (let i = 0; i < 4; i++) {
        const z = (i - 1.5) * 0.0205;
        const l = [0.062, 0.076, 0.082, 0.068][i];
        const lean = z * 0.28;
        b.loft([[0.79 - l, 0.0055, 0.006, x - sd * 0.012, z + lean], [0.79 - l * 0.55, 0.0082, 0.0085, x - sd * 0.004, z + lean * 0.6], [0.8, 0.0092, 0.0098, x, z]], 5, fo, S.skin, false, true);
      }
      b.loft([[0.773, 0.006, 0.0065, x - sd * 0.016, 0.066], [0.8, 0.0095, 0.0098, x - sd * 0.01, 0.055], [0.835, 0.012, 0.014, x - sd * 0.002, 0.032]], 5, fo, S.skin, false, true);
      b.loft([[0.9, 0.092, 0.1, sd * 0.082], [0.7, 0.078, 0.085, sd * 0.092], [0.5, 0.056, 0.062, sd * 0.095], [0.36, 0.056, 0.062, sd * 0.096], [0.1, 0.038, 0.044, sd * 0.098]], 9, P.legs, S.pants, false, true);
      b.ball(sd * 0.1, 0.05, 0.05, 0.05, 0.055, 0.125, 8, 3, P.legs, S.shoe);
    }
  } else if (lod === 1) {
    b.loft([[0.45, 0.15, 0.1], [0.95, 0.165, 0.12], [1.1, 0.148, 0.105], [1.32, 0.19, 0.122], [1.42, 0.18, 0.1], [1.49, 0.07, 0.065]], 7, P.torso, S.top, true);
    b.ball(0, 1.645, 0.01, 0.078, 0.125, 0.094, 6, 4, P.head, S.skin);
    b.hairShell(9, 4);
    b.loft([[1.33, 0.06, 0.02, 0, -0.114], [1.46, 0.1, 0.042, 0, -0.088], [1.6, 0.094, 0.058, 0, -0.052], [1.71, 0.07, 0.054, 0, -0.03]], 6, P.head, S.mane, true, true);
    for (const sd of [1, -1]) {
      const up = sd > 0 ? P.armL : P.armR;
      const fo = sd > 0 ? P.foreL : P.foreR;
      const x = sd * 0.205;
      b.loft([[1.44, 0.05, 0.05, x], [1.28, 0.052, 0.052, x], [1.11, 0.041, 0.042, x]], 5, up, S.top, true);
      b.loft([[1.14, 0.039, 0.039, x], [0.9, 0.028, 0.03, x], [0.79, 0.022, 0.036, x]], 5, fo, S.arm, false, true);
    }
  } else if (lod === 2) {
    b.loft([[0.6, 0.15, 0.1], [1.3, 0.19, 0.12], [1.47, 0.08, 0.07]], 5, P.torso, S.top, true);
    b.ball(0, 1.65, 0, 0.082, 0.13, 0.096, 4, 2, P.head, S.hair);
    for (const sd of [1, -1]) {
      const x = sd * 0.205;
      b.loft([[1.44, 0.05, 0.05, x], [1.12, 0.044, 0.044, x]], 3, sd > 0 ? P.armL : P.armR, S.top, false);
      b.loft([[1.14, 0.042, 0.042, x], [0.79, 0.03, 0.034, x]], 3, sd > 0 ? P.foreL : P.foreR, S.skin, false);
    }
  } else {
    b.loft([[0.7, 0.17, 0.11], [1.44, 0.16, 0.1]], 4, P.torso, S.top, true);
    b.ball(0, 1.65, 0, 0.088, 0.135, 0.1, 3, 2, P.head, S.hair);
    for (const sd of [1, -1]) {
      const x = sd * 0.205;
      const i = b.p.length / 3;
      const up = sd > 0 ? P.armL : P.armR;
      const fo = sd > 0 ? P.foreL : P.foreR;
      const v = (dx: number, y: number, part: number, slot: number) => {
        b.p.push(x + dx, y, 0);
        b.n.push(0, 0.3, 1);
        b.t.push(part, slot);
      };
      v(-0.055, 1.44, up, S.top); v(0.055, 1.44, up, S.top); v(0.05, 1.12, up, S.top); v(-0.05, 1.12, up, S.top);
      v(-0.05, 1.13, fo, S.skin); v(0.05, 1.13, fo, S.skin); v(0.036, 0.79, fo, S.skin); v(-0.036, 0.79, fo, S.skin);
      b.idx.push(i, i + 2, i + 1, i, i + 3, i + 2, i + 4, i + 6, i + 5, i + 4, i + 7, i + 6);
    }
  }
  return b.build();
}

/** Bones of a performer: rest position of each joint. */
export const BONES = {
  torso: 0, head: 1, armL: 2, foreL: 3, armR: 4, foreR: 5, hips: 6, thighL: 7, shinL: 8, thighR: 9, shinR: 10,
} as const;
/** Extra colour slots for performers. */
export const SLOT_HELMET = 8;

/** A performer with bending legs. The DJ gets a helmet with a screen for a face. */
export function buildPerformer(dj: boolean): THREE.BufferGeometry {
  const b = new Builder();
  const B = BONES;
  b.loft([[0.95, 0.15, 0.112], [1.04, 0.146, 0.106], [1.14, 0.157, 0.112], [1.25, 0.176, 0.122], [1.34, 0.187, 0.12], [1.4, 0.18, 0.106, 0, -0.004], [1.44, 0.14, 0.088, 0, -0.008], [1.472, 0.09, 0.074, 0, -0.01], [1.5, 0.068, 0.066, 0, -0.008]], 20, B.torso, S.top, true, true);
  b.ball(0, 0.94, 0, 0.158, 0.105, 0.118, 18, 8, B.hips, S.pants);
  if (dj) {
    b.loft([[1.45, 0.06, 0.06, 0, -0.012], [1.56, 0.055, 0.058, 0, -0.008]], 12, B.head, S.top, false);
    b.ball(0, 1.662, 0.008, 0.112, 0.142, 0.13, 30, 20, B.head, SLOT_HELMET);
  } else {
    b.loft([[1.45, 0.06, 0.06, 0, -0.012], [1.5, 0.053, 0.055, 0, -0.012], [1.6, 0.052, 0.058, 0, -0.004]], 12, B.head, S.skin, false);
    b.loft([[1.543, 0.024, 0.026, 0, 0.055], [1.556, 0.043, 0.048, 0, 0.038], [1.58, 0.057, 0.068, 0, 0.021], [1.612, 0.066, 0.084, 0, 0.009], [1.645, 0.071, 0.093, 0, 0.002], [1.68, 0.073, 0.096], [1.712, 0.069, 0.091, 0, -0.002], [1.74, 0.056, 0.074, 0, -0.003], [1.758, 0.035, 0.047, 0, -0.004]], 14, B.head, S.skin);
    b.ball(0, 1.632, 0.099, 0.012, 0.02, 0.016, 6, 3, B.head, S.skin);
    b.hairShell(22, 9);
    b.loft([[1.36, 0.02, 0.012, 0, -0.15], [1.44, 0.032, 0.026, 0, -0.15], [1.56, 0.036, 0.032, 0, -0.136], [1.66, 0.024, 0.026, 0, -0.112]], 9, B.head, S.hair, true, true);
  }
  for (const sd of [1, -1]) {
    const up = sd > 0 ? B.armL : B.armR;
    const fo = sd > 0 ? B.foreL : B.foreR;
    const th = sd > 0 ? B.thighL : B.thighR;
    const sh = sd > 0 ? B.shinL : B.shinR;
    const x = sd * 0.205;
    b.ball(x * 0.95, 1.388, -0.002, 0.06, 0.062, 0.06, 12, 7, up, S.top);
    b.loft([[1.1, 0.044, 0.046, x], [1.16, 0.045, 0.047, x], [1.26, 0.05, 0.052, x], [1.36, 0.052, 0.054, x]], 12, up, S.top, false, true);
    b.ball(x, 1.125, 0, 0.045, 0.045, 0.046, 10, 6, fo, S.top);
    b.loft([[0.862, 0.026, 0.024, x], [0.9, 0.03, 0.029, x], [1.0, 0.04, 0.039, x], [1.12, 0.044, 0.045, x]], 12, fo, S.top, false, true);
    b.loft([[0.782, 0.012, 0.037, x], [0.8, 0.0145, 0.041, x], [0.83, 0.0165, 0.039, x], [0.872, 0.0185, 0.024, x]], 9, fo, dj ? S.shoe : S.skin, true, true);
    for (let i = 0; i < 4; i++) {
      const z = (i - 1.5) * 0.0205;
      const l = [0.062, 0.076, 0.082, 0.068][i];
      b.loft([[0.79 - l, 0.0055, 0.006, x - sd * 0.012, z * 1.28], [0.79 - l * 0.55, 0.0082, 0.0085, x - sd * 0.004, z * 1.17], [0.8, 0.0092, 0.0098, x, z]], 5, fo, dj ? S.shoe : S.skin, false, true);
    }
    b.loft([[0.773, 0.006, 0.0065, x - sd * 0.016, 0.066], [0.8, 0.0095, 0.0098, x - sd * 0.01, 0.055], [0.835, 0.012, 0.014, x - sd * 0.002, 0.032]], 5, fo, dj ? S.shoe : S.skin, false, true);
    const lx = sd * 0.09;
    b.loft([[0.48, 0.056, 0.062, lx], [0.6, 0.068, 0.073, lx], [0.76, 0.083, 0.09, lx], [0.9, 0.088, 0.096, lx * 0.95]], 14, th, S.pants, true, true);
    b.ball(lx, 0.49, 0.002, 0.057, 0.06, 0.063, 12, 6, sh, S.pants);
    b.loft([[0.09, 0.042, 0.046, lx], [0.2, 0.045, 0.05, lx], [0.34, 0.054, 0.062, lx, -0.006], [0.47, 0.055, 0.061, lx]], 14, sh, S.pants, false, true);
    b.ball(lx, 0.052, 0.045, 0.047, 0.056, 0.128, 12, 6, sh, S.shoe);
  }
  return b.build();
}

/**
 * How a figure moves. Shared by the crowd at every distance, their phones and their wristbands,
 * so a light on a wrist stays on that wrist.
 *
 * R = four random numbers per person. moodA = sway, bounce, jump, hands. moodB = clap, wave, phone, energy.
 */
export const G_POSE = /* glsl */ `
uniform vec4 uMoodA; uniform vec4 uMoodB; uniform float uBeat; uniform float uTime;
struct Pose { float rL,sL,eL, rR,sR,eR, y, leanZ, leanX, nod, phone; };
vec3 rX(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(p.x, p.y*c-p.z*s, p.y*s+p.z*c); }
vec3 rY(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(p.x*c+p.z*s, p.y, -p.x*s+p.z*c); }
vec3 rZ(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(p.x*c-p.y*s, p.x*s+p.y*c, p.z); }
float onFor(float amount, float r){ return smoothstep(r-.05, r+.07, amount*1.1); }
Pose crowdPose(vec4 R){
  Pose q;
  float b = uBeat + (R.x-.5)*.17;
  float tap = .5+.5*cos(b*6.2831853);
  float e = uMoodB.w;
  float slow = sin(uTime*(.5+.5*R.z) + R.x*40.);
  q.rL = .10+.12*R.z; q.sL = .10+.06*R.w; q.eL = .25+.55*R.y;
  q.rR = .10+.12*R.w; q.sR = .10+.06*R.z; q.eR = .25+.55*R.x;
  q.y = 0.; q.leanZ = 0.; q.leanX = 0.; q.phone = 0.;
  q.nod = uMoodA.y*.16*tap*(.4+R.y);
  q.leanZ += uMoodA.x*(.035+.05*R.w)*sin(b*3.14159 + R.z*1.2) + slow*.012;
  q.y -= uMoodA.y*(.018+.04*R.z)*tap;

  float h = onFor(uMoodA.w, R.y);
  float both = step(.38, R.z);
  float up = 2.35+.6*R.w;
  float pump = mix(.35, 1., R.x);
  q.rR = mix(q.rR, up + .25*tap*pump, h); q.eR = mix(q.eR, 1.15 - (.95*tap)*pump + .15*slow, h); q.sR = mix(q.sR, .10+.28*R.x, h);
  q.rL = mix(q.rL, up + .22*tap*pump - .1, h*both); q.eL = mix(q.eL, 1.2 - .95*tap*pump, h*both); q.sL = mix(q.sL, .12+.28*R.y, h*both);

  float c = onFor(uMoodB.x, R.z*.95);
  float cl = pow(tap, 2.5);
  q.rL = mix(q.rL, 2.45, c); q.rR = mix(q.rR, 2.45, c);
  q.eL = mix(q.eL, .75, c); q.eR = mix(q.eR, .75, c);
  q.sL = mix(q.sL, mix(.42,-.17,cl), c); q.sR = mix(q.sR, mix(.42,-.17,cl), c);

  float w = onFor(uMoodB.y, R.x*.9);
  float sw = sin(uBeat*1.5707963 + (R.x-.5)*.5);
  q.rL = mix(q.rL, 2.95, w*both); q.rR = mix(q.rR, 2.95, w);
  q.eL = mix(q.eL, .22, w*both); q.eR = mix(q.eR, .22, w);
  q.sL = mix(q.sL, .12 + sw*.42, w*both); q.sR = mix(q.sR, .12 - sw*.42, w);
  q.leanZ += w*sw*-.075;

  float p = onFor(uMoodB.z, fract(R.w*7.31+R.y));
  q.phone = p;
  q.rR = mix(q.rR, 1.62+.22*R.x, p); q.eR = mix(q.eR, .95+.2*R.z, p); q.sR = mix(q.sR, -.22, p);
  q.rL = mix(q.rL, mix(.3,1.5,both), p*.8); q.eL = mix(q.eL, 1.1, p*.8); q.sL = mix(q.sL, -.2, p*.8);

  float j = onFor(uMoodA.z, R.w*.92)*(1.-.75*p);
  float f = fract(b+.02);
  q.y += j*(.13+.20*R.x)*(.65+.35*e)*4.*f*(1.-f);
  q.leanX += j*.05;
  return q;
}
/** Bend one vertex. part: 0 torso 1 head 2/3 left arm 4/5 right arm 6 legs. */
void bend(inout vec3 p, inout vec3 n, float part, Pose q){
  if(part > 1.5 && part < 5.5){
    float sd = part < 3.5 ? 1. : -1.;
    float r = sd > 0. ? q.rL : q.rR, s = sd > 0. ? q.sL : q.sR, e = sd > 0. ? q.eL : q.eR;
    vec3 S = vec3(sd*.205,1.40,0.);
    if((part > 2.5 && part < 3.5) || part > 4.5){ vec3 E = vec3(sd*.205,1.125,0.); p = rX(p-E,-e)+E; n = rX(n,-e); }
    p = rZ(rX(p-S,-r), sd*s*(r > 1.57 ? -1. : 1.)) + S; n = rZ(rX(n,-r), sd*s*(r > 1.57 ? -1. : 1.));
  } else if(part > .5 && part < 1.5){
    vec3 K = vec3(0.,1.49,0.); p = rX(p-K, q.nod)+K; n = rX(n, q.nod);
  }
  float k = smoothstep(.3,1.3,p.y);
  p = rZ(p, q.leanZ*k); p = rX(p, q.leanX*k);
  if(part < 5.5) p.y += q.y; else p.y += max(q.y, 0.);
}
/** 0 long hair, 1 ponytail, 2 cap worn backwards, 3 short. */
float hairStyle(vec4 R){ float k = fract(R.y*5.31+R.z*9.17); return k < .36 ? 0. : k < .52 ? 1. : k < .62 ? 2. : 3.; }
/** Give each person their own haircut by reshaping the shared one. */
void groom(inout vec3 p, float slot, float style){
  if(slot > 4.5 && slot < 5.5){
    if(style > 1.5){ p = vec3(0.,1.66,0.); return; }
    if(style > .5){ float k = smoothstep(1.70,1.60,p.y); p.x *= mix(1.,.30,k); p.z = mix(p.z, -.125 - .02*sin((1.64-p.y)*9.) + (p.z+.09)*.55, k); }
  } else if(slot > 5.5 && slot < 6.5 && abs(style-2.) > .5) p = vec3(0.,1.66,0.);
}
/** World-space offset of the right hand. */
vec3 handOf(Pose q){ vec3 p = vec3(-.205,.80,0.), n = vec3(0.,1.,0.); bend(p, n, 5., q); return p; }
`;
