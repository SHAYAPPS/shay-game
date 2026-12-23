import * as THREE from 'three';
import type { RGB } from '../core/math';

/** Collects simple solids into one mesh, so the whole stage is a handful of draw calls. */
export class Geo {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  /** gloss, specular strength, emissive amount */
  private m: number[] = [];
  private idx: number[] = [];
  private readonly mat = new THREE.Matrix4();
  private readonly nm = new THREE.Matrix3();
  private readonly v = new THREE.Vector3();
  color: RGB = [0.03, 0.03, 0.035];
  gloss = 24;
  spec = 0.25;
  emissive = 0;

  set(color: RGB, gloss = 24, spec = 0.25, emissive = 0) {
    this.color = color;
    this.gloss = gloss;
    this.spec = spec;
    this.emissive = emissive;
    return this;
  }

  transform(m: THREE.Matrix4 | null) {
    if (m) this.mat.copy(m);
    else this.mat.identity();
    this.nm.getNormalMatrix(this.mat);
    return this;
  }

  get vertexCount() {
    return this.p.length / 3;
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    const v = this.v;
    v.set(x, y, z).applyMatrix4(this.mat);
    this.p.push(v.x, v.y, v.z);
    v.set(nx, ny, nz).applyMatrix3(this.nm).normalize();
    this.n.push(v.x, v.y, v.z);
    this.c.push(this.color[0], this.color[1], this.color[2]);
    this.m.push(this.gloss, this.spec, this.emissive);
    return this.p.length / 3 - 1;
  }

  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  /** Counter-clockwise quad with a flat normal. */
  quad(a: number[], b: number[], c: number[], d: number[]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const i = this.vert(a[0], a[1], a[2], nx, ny, nz);
    this.vert(b[0], b[1], b[2], nx, ny, nz);
    this.vert(c[0], c[1], c[2], nx, ny, nz);
    this.vert(d[0], d[1], d[2], nx, ny, nz);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    return this;
  }

  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, ry = 0) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const cs = Math.cos(ry), sn = Math.sin(ry);
    const P = (x: number, y: number, z: number) => [cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs];
    this.quad(P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz));
    this.quad(P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz));
    this.quad(P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz));
    this.quad(P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz));
    this.quad(P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz));
    this.quad(P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, -hy, hz), P(-hx, -hy, hz));
    return this;
  }

  /** Thin bar between two points. */
  bar(a: THREE.Vector3, b: THREE.Vector3, r: number, sides = 4, smoothN = true) {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    if (len < 1e-5) return this;
    d.divideScalar(len);
    const up = Math.abs(d.y) < 0.95 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const s = new THREE.Vector3().crossVectors(up, d).normalize();
    const t = new THREE.Vector3().crossVectors(d, s);
    if (smoothN) {
      const base = this.vertexCount;
      for (let i = 0; i < sides; i++) {
        const an = (i / sides) * Math.PI * 2 + 0.4;
        const nx = s.x * Math.cos(an) + t.x * Math.sin(an);
        const ny = s.y * Math.cos(an) + t.y * Math.sin(an);
        const nz = s.z * Math.cos(an) + t.z * Math.sin(an);
        this.vert(a.x + nx * r, a.y + ny * r, a.z + nz * r, nx, ny, nz);
        this.vert(b.x + nx * r, b.y + ny * r, b.z + nz * r, nx, ny, nz);
      }
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const a0 = base + i * 2, a1 = base + j * 2;
        this.idx.push(a0, a1, a1 + 1, a0, a1 + 1, a0 + 1);
      }
    }
    return this;
  }

  /** Surface of revolution around Y. profile = [radius, y][] from bottom to top. */
  lathe(cx: number, cy: number, cz: number, profile: [number, number][], seg = 24) {
    const base = this.vertexCount;
    const k = profile.length;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const cs = Math.cos(a), sn = Math.sin(a);
      for (let j = 0; j < k; j++) {
        const p0 = profile[Math.max(0, j - 1)], p1 = profile[Math.min(k - 1, j + 1)];
        const dr = p1[0] - p0[0], dy = p1[1] - p0[1];
        const l = Math.hypot(dr, dy) || 1;
        this.vert(cx + cs * profile[j][0], cy + profile[j][1], cz + sn * profile[j][0], (cs * dy) / l, -dr / l, (sn * dy) / l);
      }
    }
    for (let i = 0; i < seg; i++)
      for (let j = 0; j < k - 1; j++) {
        const a = base + i * k + j, b = a + k;
        this.idx.push(a, a + 1, b + 1, a, b + 1, b);
      }
    return this;
  }

  cyl(cx: number, y0: number, cz: number, r: number, h: number, seg = 24, cap = true) {
    this.lathe(cx, y0, cz, [[r, 0], [r, h]], seg);
    if (cap) {
      const c = this.vert(cx, y0 + h, cz, 0, 1, 0);
      const base = this.vertexCount;
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        this.vert(cx + Math.cos(a) * r, y0 + h, cz + Math.sin(a) * r, 0, 1, 0);
      }
      for (let i = 0; i < seg; i++) this.idx.push(c, base + i + 1, base + i);
    }
    return this;
  }

  /**
   * Box truss along a path: four chords plus zig-zag lacing, as used on every big stage.
   * `side` is a hint for the orientation of the cross-section.
   */
  truss(path: THREE.Vector3[], size: number, bay = 1.1, chord = 0.032, lace = 0.016, closed = false, side = new THREE.Vector3(0, 0, 1)) {
    const pts = resample(path, bay, closed);
    const n = pts.length;
    const corners: THREE.Vector3[][] = [];
    const tan = new THREE.Vector3();
    const u = new THREE.Vector3();
    const w = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
      const b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      tan.subVectors(b, a).normalize();
      u.crossVectors(tan, side);
      if (u.lengthSq() < 1e-4) u.crossVectors(tan, new THREE.Vector3(1, 0, 0));
      u.normalize();
      w.crossVectors(tan, u).normalize();
      const h = size / 2;
      corners.push([
        pts[i].clone().addScaledVector(u, h).addScaledVector(w, h),
        pts[i].clone().addScaledVector(u, -h).addScaledVector(w, h),
        pts[i].clone().addScaledVector(u, -h).addScaledVector(w, -h),
        pts[i].clone().addScaledVector(u, h).addScaledVector(w, -h),
      ]);
    }
    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const a = corners[i], b = corners[(i + 1) % n];
      for (let k = 0; k < 4; k++) {
        this.bar(a[k], b[k], chord, 5);
        const k2 = (k + 1) % 4;
        if ((i + k) & 1) this.bar(a[k], b[k2], lace, 3);
        else this.bar(a[k2], b[k], lace, 3);
        if (i % 2 === 0) this.bar(a[k], a[k2], lace, 3);
      }
    }
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.m, 3));
    g.setIndex(this.idx);
    return g;
  }
}

function resample(path: THREE.Vector3[], step: number, closed: boolean): THREE.Vector3[] {
  const src = closed ? [...path, path[0]] : path;
  const len: number[] = [0];
  for (let i = 1; i < src.length; i++) len.push(len[i - 1] + src[i].distanceTo(src[i - 1]));
  const total = len[len.length - 1];
  const n = Math.max(1, Math.round(total / step));
  const out: THREE.Vector3[] = [];
  let k = 0;
  for (let i = 0; i <= n; i++) {
    if (closed && i === n) break;
    const t = (i / n) * total;
    while (k < src.length - 2 && len[k + 1] < t) k++;
    const f = (t - len[k]) / (len[k + 1] - len[k] || 1);
    out.push(src[k].clone().lerp(src[k + 1], f));
  }
  return out;
}

export const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
