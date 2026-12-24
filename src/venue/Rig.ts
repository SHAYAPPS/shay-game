import * as THREE from 'three';
import { site, type Face, type HaloRing, type P3 } from './site';
import { pick } from '../render/shared';
import { G_COMMON, G_LIGHT } from '../render/glsl';
import type { Beams } from '../fx/Beams';
import type { LightMap } from '../fx/LightMap';
import type { Flares } from '../fx/Flares';
import { clamp, hash1 } from '../core/math';

export const GROUPS = [
  'halo0', 'halo1', 'halo2', 'roof', 'spot', 'wash', 'ladder', 'floor', 'riser', 'arch', 'sky', 'rim', 'delay', 'runway', 'tower', 'follow',
] as const;
export type GroupName = (typeof GROUPS)[number];
export type Kind = 'beam' | 'spot' | 'wash' | 'sky' | 'follow';

export interface Optics {
  r0: number;
  tan: number;
  soft: number;
  flux: number;
  len: number;
  patchy: number;
  decay: number;
  size: number;
}
export const OPTICS: Record<Kind, Optics> = {
  beam: { r0: 0.085, tan: 0.0175, soft: 0.15, flux: 0.62, len: 190, patchy: 0.9, decay: 0.0085, size: 0.92 },
  spot: { r0: 0.1, tan: 0.105, soft: 0.2, flux: 1.5, len: 120, patchy: 0.85, decay: 0.01, size: 1.0 },
  wash: { r0: 0.17, tan: 0.24, soft: 1.8, flux: 1.7, len: 80, patchy: 0.9, decay: 0.016, size: 1.1 },
  sky: { r0: 0.36, tan: 0.0068, soft: 0.3, flux: 0.8, len: 620, patchy: 0.55, decay: 0.0032, size: 2.1 },
  follow: { r0: 0.14, tan: 0.011, soft: 0.4, flux: 0.24, len: 170, patchy: 0.9, decay: 0.002, size: 1.3 },
};

export class Fixture {
  // Where it is.
  x = 0; y = 0; z = 0;
  /** -1 (left) to 1 (right). */
  u = 0;
  /** 0..1 from front/bottom to back/top. */
  v = 0;
  /** Angle around a ring, radians. */
  a = 0;
  col = 0;
  row = 0;
  // Direction it hangs from: base towards head.
  mx = 0; my = 1; mz = 0;
  // Where it points now, and where the show wants it.
  dx = 0; dy = 1; dz = 0;
  tx = 0; ty = 1; tz = 0;
  w = 0;
  // Light.
  level = 0;
  r = 1; g = 1; b = 1;
  zoom = 1;
  gobo = -1;
  rot = 0;
  prism = 0;
  rnd: number;
  constructor(readonly group: GroupName, readonly kind: Kind, readonly n: number, readonly id: number, readonly speed: number) {
    this.rnd = hash1(id * 7.13 + 3.7);
  }
  aim(x: number, y: number, z: number) {
    const l = Math.hypot(x, y, z) || 1;
    this.tx = x / l;
    this.ty = y / l;
    this.tz = z / l;
  }
  aimAt(x: number, y: number, z: number) {
    this.aim(x - this.x, y - this.y, z - this.z);
  }
}

export interface Panel {
  x: number; y: number; z: number;
  yaw: number; pitch: number;
  w: number; h: number;
  kind: 0 | 1;
  u: number;
  v: number;
  zone: 'ladder' | 'roof' | 'arch' | 'riser' | 'delay' | 'tower';
  level: number;
  r: number; g: number; b: number;
}

export class Rig {
  readonly all: Fixture[] = [];
  readonly groups = {} as Record<GroupName, Fixture[]>;
  readonly strobes: Panel[] = [];
  readonly blinders: Panel[] = [];
  readonly bodies: THREE.Mesh;
  readonly panels: THREE.Mesh;
  private readonly aPos: THREE.InstancedBufferAttribute;
  private readonly aDir: THREE.InstancedBufferAttribute;
  private readonly aMount: THREE.InstancedBufferAttribute;
  private readonly aLens: THREE.InstancedBufferAttribute;
  private readonly aPanel: THREE.InstancedBufferAttribute;
  private readonly tmp = new THREE.Vector3();
  /** How many extra beams prisms may add in total. */
  prismLimit = 900;
  /** Motor speed: 1 is flat out, lower is graceful. */
  motor = 1;
  private readonly optics = {} as Record<Kind, Optics>;

  /** `hang` puts every lamp of the current site in its place. */
  constructor(hang: (rig: Rig) => void, private readonly halos: HaloRing[] = []) {
    for (const g of GROUPS) this.groups[g] = [];
    for (const k in OPTICS) this.optics[k as Kind] = { ...OPTICS[k as Kind], ...site.optics?.[k as Kind] };
    hang(this);
    for (const g of GROUPS) {
      const list = this.groups[g];
      list.forEach((f) => (f.v = clamp(f.v, 0, 1)));
    }

    const n = this.all.length;
    const geo = bodyGeometry();
    const attr = (size: number) => {
      const at = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
      at.setUsage(THREE.DynamicDrawUsage);
      return at;
    };
    this.aPos = attr(4);
    this.aDir = attr(3);
    this.aMount = attr(3);
    this.aLens = attr(3);
    geo.setAttribute('iPos', this.aPos);
    geo.setAttribute('iDir', this.aDir);
    geo.setAttribute('iMount', this.aMount);
    geo.setAttribute('iLens', this.aLens);
    geo.instanceCount = n;
    this.bodies = new THREE.Mesh(geo, bodyMaterial());
    this.bodies.frustumCulled = false;

    const panels = [...this.strobes, ...this.blinders];
    const pg = panelGeometry();
    const pp = new Float32Array(panels.length * 4);
    const pq = new Float32Array(panels.length * 4);
    panels.forEach((p, i) => {
      pp.set([p.x, p.y, p.z, p.kind], i * 4);
      pq.set([p.yaw, p.pitch, p.w, p.h], i * 4);
    });
    pg.setAttribute('iP', new THREE.InstancedBufferAttribute(pp, 4));
    pg.setAttribute('iQ', new THREE.InstancedBufferAttribute(pq, 4));
    this.aPanel = new THREE.InstancedBufferAttribute(new Float32Array(panels.length * 4), 4);
    this.aPanel.setUsage(THREE.DynamicDrawUsage);
    pg.setAttribute('iC', this.aPanel);
    pg.instanceCount = panels.length;
    this.panels = new THREE.Mesh(pg, panelMaterial());
    this.panels.frustumCulled = false;
  }

  add(group: GroupName, kind: Kind, x: number, y: number, z: number, mount: P3, u: number, v = 0, speed = 1): Fixture {
    const f = new Fixture(group, kind, this.groups[group].length, this.all.length, speed);
    f.x = x; f.y = y; f.z = z;
    f.u = u; f.v = v;
    [f.mx, f.my, f.mz] = mount;
    f.dx = f.tx = mount[0];
    f.dy = f.ty = mount[1];
    f.dz = f.tz = mount[2] + 0.02;
    this.groups[group].push(f);
    this.all.push(f);
    return f;
  }
  /** LED strobe plate. */
  strobe(x: number, y: number, z: number, yaw: number, pitch: number, zone: Panel['zone'], u: number, v: number, w = 0.72, h = 0.34) {
    this.strobes.push({ x, y, z, yaw, pitch, w, h, kind: 0, zone, u, v, level: 0, r: 1, g: 1, b: 1 });
  }
  /** Pair of tungsten blinders. */
  blinder(x: number, y: number, z: number, yaw: number, pitch: number, zone: Panel['zone'], u: number, v: number, w = 1.15, h = 0.62) {
    this.blinders.push({ x, y, z, yaw, pitch, w, h, kind: 1, zone, u, v, level: 0, r: 1, g: 0.55, b: 0.2 });
  }

  /** Move heads towards their targets with real motor limits, and carry the halo lights along. */
  update(dt: number) {
    const v = this.tmp;
    for (let k = 0; k < this.halos.length; k++) {
      const ring = this.halos[k];
      const m = ring.group.matrixWorld;
      const e = m.elements;
      for (const f of this.groups[`halo${k}` as GroupName]) {
        v.set(Math.cos(f.a) * ring.radius, -0.74, Math.sin(f.a) * ring.radius).applyMatrix4(m);
        f.x = v.x; f.y = v.y; f.z = v.z;
        f.mx = -e[4]; f.my = -e[5]; f.mz = -e[6];
      }
    }
    const step = Math.min(dt, 0.1);
    for (const f of this.all) {
      const dot = clamp(f.dx * f.tx + f.dy * f.ty + f.dz * f.tz, -1, 1);
      const ang = Math.acos(dot);
      if (ang < 1e-4) { f.w *= 0.5; continue; }
      const sp = f.speed * this.motor;
      const max = 7.5 * sp;
      f.w = Math.min(f.w + 46 * sp * step, max, ang * (5 + 10 * this.motor));
      const move = Math.min(ang, f.w * step);
      if (ang > 3.1) {
        // Opposite directions: nudge sideways so the head has somewhere to turn.
        f.dx += 0.05; f.dz += 0.03;
      }
      const s = Math.sin(ang) || 1e-6;
      const a = Math.sin(ang - move) / s;
      const b = Math.sin(move) / s;
      f.dx = f.dx * a + f.tx * b;
      f.dy = f.dy * a + f.ty * b;
      f.dz = f.dz * a + f.tz * b;
      const l = Math.hypot(f.dx, f.dy, f.dz) || 1;
      f.dx /= l; f.dy /= l; f.dz /= l;
    }
  }

  /** Jump straight to the targets (used after seeking). */
  snap() {
    for (const f of this.all) {
      f.dx = f.tx; f.dy = f.ty; f.dz = f.tz; f.w = 0;
    }
  }

  /** Turn every lit fixture into a beam in the air, a pool on the ground and a glint in the lens. */
  emit(beams: Beams, gobos: Beams, map: LightMap, flares: Flares) {
    const pos = this.aPos.array as Float32Array;
    const dir = this.aDir.array as Float32Array;
    const mnt = this.aMount.array as Float32Array;
    const len = this.aLens.array as Float32Array;
    let prisms = 0;
    let rr = 0, rg = 0, rb = 0;
    const gain = site.gain;
    for (const f of this.all) {
      const i = f.id;
      const o = this.optics[f.kind];
      pos[i * 4] = f.x; pos[i * 4 + 1] = f.y; pos[i * 4 + 2] = f.z; pos[i * 4 + 3] = o.size;
      dir[i * 3] = f.dx; dir[i * 3 + 1] = f.dy; dir[i * 3 + 2] = f.dz;
      mnt[i * 3] = f.mx; mnt[i * 3 + 1] = f.my; mnt[i * 3 + 2] = f.mz;
      const L = f.level;
      if (L < 0.004) {
        len[i * 3] = len[i * 3 + 1] = len[i * 3 + 2] = 0;
        continue;
      }
      len[i * 3] = f.r * L; len[i * 3 + 1] = f.g * L; len[i * 3 + 2] = f.b * L;
      const lens = 0.29 * o.size;
      const px = f.x + f.dx * lens, py = f.y + f.dy * lens, pz = f.z + f.dz * lens;
      const tan = o.tan * f.zoom;
      const reach = site.castBeam(px, py, pz, f.dx, f.dy, f.dz, o.len);
      const flux = o.flux * L * gain.beam;
      const R = f.r * flux, G = f.g * flux, B = f.b * flux;
      rr += f.r * L * o.flux; rg += f.g * L * o.flux; rb += f.b * L * o.flux;

      const land = (dx: number, dy: number, dz: number, rch: number, r: number, g: number, b: number, tn: number, gobo: number) => {
        if (rch >= o.len) return;
        const hx = px + dx * rch, hy = py + dy * rch, hz = pz + dz * rch;
        const rad = o.r0 + tn * rch;
        const wide = f.kind === 'wash';
        const face = site.face ? site.face(hx, hy, hz) : -1;
        const air = Math.exp(-rch * o.decay * 0.35) / (Math.PI * Math.max(rad * rad, 0.09));
        if (face >= 0) {
          const k = Math.min(air, 1.6) * (wide ? 9 : 5) * gain.spot;
          map.wall(face as Face, hx, hy, hz, dx, dy, dz, rad * (wide ? 1.15 : 1), r * k, g * k, b * k, wide ? 0.95 : 0.35, gobo, f.rot);
          return;
        }
        const up = site.surfaceY(hx, hz) > 1 ? 0.8 : 1;
        const k = Math.min(Math.max(Math.abs(dy), 0.3) * up * air, 1.6) * (wide ? 9 : 5) * gain.spot;
        map.spot(hx, hz, dx, dy, dz, rad * (wide ? 1.15 : 1), r * k, g * k, b * k, wide ? 0.95 : 0.35, gobo, f.rot);
      };

      if (f.prism > 1 && f.kind === 'beam' && prisms + f.prism < this.prismLimit) {
        const n = f.prism;
        prisms += n;
        const spread = 0.085 + 0.02 * f.zoom;
        // Any basis perpendicular to the beam will do.
        let ax = -f.dz, ay = 0, az = f.dx;
        let l = Math.hypot(ax, az);
        if (l < 0.05) { ax = 1; az = 0; l = 1; }
        ax /= l; az /= l;
        const bx = f.dy * az - f.dz * ay, by = f.dz * ax - f.dx * az, bz = f.dx * ay - f.dy * ax;
        const share = 1.15 / Math.pow(n, 0.9);
        for (let k = 0; k < n; k++) {
          const an = f.rot + (k / n) * Math.PI * 2;
          const c = Math.cos(an) * spread, s = Math.sin(an) * spread;
          let dx = f.dx + ax * c + bx * s, dy = f.dy + ay * c + by * s, dz = f.dz + az * c + bz * s;
          const m = Math.hypot(dx, dy, dz);
          dx /= m; dy /= m; dz /= m;
          const rch = site.castBeam(px, py, pz, dx, dy, dz, o.len);
          beams.push(px, py, pz, dx, dy, dz, R * share, G * share, B * share, o.r0 * 0.6, tan * 0.62, Math.min(rch, o.len), o.soft, o.patchy, o.decay);
          land(dx, dy, dz, rch, R * share, G * share, B * share, tan * 0.62, -1);
        }
      } else if (f.kind === 'spot' && f.gobo >= 0) {
        gobos.push(px, py, pz, f.dx, f.dy, f.dz, R, G, B, o.r0, tan, reach, o.soft, o.patchy, o.decay, f.gobo, f.rot);
        land(f.dx, f.dy, f.dz, reach, R, G, B, tan, f.gobo);
      } else {
        beams.push(px, py, pz, f.dx, f.dy, f.dz, R, G, B, o.r0, tan, reach, o.soft, o.patchy, o.decay);
        land(f.dx, f.dy, f.dz, reach, R, G, B, tan, -1);
      }
      const fl = f.kind === 'wash' ? 0.8 : 1;
      flares.push(px, py, pz, o.r0, f.dx, f.dy, f.dz, Math.atan(tan) + 0.02, f.r * L * fl, f.g * L * fl, f.b * L * fl);
    }
    for (const a of [this.aPos, this.aDir, this.aMount, this.aLens]) a.needsUpdate = true;

    const pan = this.aPanel.array as Float32Array;
    let k = 0;
    let sr = 0, sg = 0, sb = 0;
    for (const list of [this.strobes, this.blinders])
      for (const p of list) {
        pan[k * 4] = p.r * p.level; pan[k * 4 + 1] = p.g * p.level; pan[k * 4 + 2] = p.b * p.level; pan[k * 4 + 3] = p.level;
        k++;
        if (p.level > 0.01) {
          const cp = Math.cos(p.pitch);
          const dx = Math.sin(p.yaw) * cp, dy = -Math.sin(p.pitch), dz = Math.cos(p.yaw) * cp;
          const g = p.kind ? 3.4 : 2.1;
          flares.push(p.x + dx * 0.2, p.y + dy * 0.2, p.z + dz * 0.2, 0.3, dx, dy, dz, p.kind ? 0.7 : 0.55, p.r * p.level * g, p.g * p.level * g, p.b * p.level * g, 1);
          const w = p.kind ? 2.4 : 0.8;
          sr += p.r * p.level * w; sg += p.g * p.level * w; sb += p.b * p.level * w;
        }
      }
    this.aPanel.needsUpdate = true;
    return { rig: [rr, rg, rb] as const, flash: [sr, sg, sb] as const };
  }
}

/** Moving head: base, yoke, head with cooling fins, and a lens. */
function bodyGeometry(): THREE.InstancedBufferGeometry {
  const p: number[] = [], n: number[] = [], t: number[] = [], idx: number[] = [];
  const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, part: number) => {
    const b = new THREE.BoxGeometry(sx, sy, sz);
    const base = p.length / 3;
    const bp = b.attributes.position, bn = b.attributes.normal;
    for (let i = 0; i < bp.count; i++) {
      p.push(bp.getX(i) + cx, bp.getY(i) + cy, bp.getZ(i) + cz);
      n.push(bn.getX(i), bn.getY(i), bn.getZ(i));
      t.push(part);
    }
    for (const i of b.index!.array) idx.push(base + i);
  };
  const tube = (z0: number, z1: number, r0: number, r1: number, seg: number, part: number, cap: number) => {
    const base = p.length / 3;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      for (const [z, r] of [[z0, r0], [z1, r1]]) {
        p.push(Math.cos(a) * r, Math.sin(a) * r, z);
        n.push(Math.cos(a), Math.sin(a), 0);
        t.push(part);
      }
    }
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      idx.push(base + i * 2, base + j * 2, base + j * 2 + 1, base + i * 2, base + j * 2 + 1, base + i * 2 + 1);
    }
    for (const [z, r, dir, pt] of [[z1, r1, 1, cap], [z0, r0, -1, part]]) {
      const c = p.length / 3;
      p.push(0, 0, z); n.push(0, 0, dir); t.push(pt);
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        p.push(Math.cos(a) * r, Math.sin(a) * r, z); n.push(0, 0, dir); t.push(pt);
      }
      for (let i = 0; i < seg; i++) {
        const j = (i + 1) % seg;
        if (dir > 0) idx.push(c, c + 1 + i, c + 1 + j);
        else idx.push(c, c + 1 + j, c + 1 + i);
      }
    }
  };
  // Base and yoke use Y as the mount axis with the head pivot at the origin.
  box(0, -0.44, 0, 0.4, 0.16, 0.34, 0);
  box(0, -0.33, 0, 0.44, 0.07, 0.14, 1);
  box(-0.2, -0.12, 0, 0.045, 0.42, 0.13, 1);
  box(0.2, -0.12, 0, 0.045, 0.42, 0.13, 1);
  tube(-0.24, 0.02, 0.125, 0.15, 10, 2, 2);
  tube(0.02, 0.26, 0.15, 0.135, 10, 2, 3);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1));
  g.setIndex(idx);
  return g;
}

function bodyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...pick('uLightMap', 'uLmRect', 'uScreenAvg', 'uSrcPos', 'uSrcCol', 'uAmbient', 'uCam') },
    vertexShader: /* glsl */ `
      in float aT; in vec4 iPos; in vec3 iDir; in vec3 iMount; in vec3 iLens;
      out vec3 vP; out vec3 vN; flat out vec3 vL; out vec2 vQ;
      void main(){
        vec3 m = normalize(iMount); vec3 f = iDir - m*dot(iDir,m);
        f = dot(f,f) < 1e-4 ? (abs(m.y) > .9 ? vec3(0.,0.,1.) : vec3(0.,1.,0.)) : normalize(f);
        vec3 x = normalize(cross(m,f));
        vec3 p, n;
        if(aT < 1.5){ vec3 q = position*iPos.w; vec3 z = aT < .5 ? (abs(m.y) > .9 ? vec3(0.,0.,1.) : vec3(0.,1.,0.)) : f; vec3 xx = aT < .5 ? normalize(cross(m,z)) : x; p = xx*q.x + m*q.y + z*q.z; n = xx*normal.x + m*normal.y + z*normal.z; }
        else { vec3 d = normalize(iDir); vec3 y = cross(d,x); vec3 q = position*iPos.w; p = x*q.x + y*q.y + d*q.z; n = x*normal.x + y*normal.y + d*normal.z; }
        vP = p + iPos.xyz; vN = n; vL = aT > 2.5 ? iLens : vec3(0.); vQ = position.xy/.135;
        gl_Position = projectionMatrix*viewMatrix*vec4(vP,1.);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; ${G_COMMON}${G_LIGHT}
      uniform vec3 uCam; in vec3 vP; in vec3 vN; flat in vec3 vL; in vec2 vQ; out vec4 o;
      void main(){
        vec3 N = normalize(vN), V = normalize(uCam-vP);
        vec3 c = vec3(.022)*(uAmbient + fromSources(vP,N,.1)) + specSources(vP,N,V,30.)*.10;
        float f = max(dot(N,V),0.);
        c += vL*(.6 + 5.*pow(f,3.))*(1.-smoothstep(.75,1.,length(vQ)))*1.6;
        o = vec4(c,1.);
      }`,
  });
}

function panelGeometry(): THREE.InstancedBufferGeometry {
  const b = new THREE.BoxGeometry(1, 1, 0.22);
  const g = new THREE.InstancedBufferGeometry();
  g.index = b.index;
  g.setAttribute('position', b.attributes.position);
  g.setAttribute('normal', b.attributes.normal);
  return g;
}

function panelMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...pick('uLightMap', 'uLmRect', 'uScreenAvg', 'uSrcPos', 'uSrcCol', 'uAmbient', 'uCam') },
    vertexShader: /* glsl */ `
      in vec4 iP; in vec4 iQ; in vec4 iC; out vec3 vP; out vec3 vN; out vec3 vL; flat out vec4 vC; flat out float vK;
      void main(){
        vec3 p = position*vec3(iQ.z,iQ.w,1.); vec3 n = normal; vL = position*2.*vec3(1.,1.,.0) + vec3(0.,0.,normal.z);
        float c = cos(iQ.y), s = sin(iQ.y); p.yz = vec2(p.y*c - p.z*s, p.y*s + p.z*c); n.yz = vec2(n.y*c - n.z*s, n.y*s + n.z*c);
        c = cos(iQ.x); s = sin(iQ.x); p.xz = vec2(p.x*c + p.z*s, -p.x*s + p.z*c); n.xz = vec2(n.x*c + n.z*s, -n.x*s + n.z*c);
        vP = p + iP.xyz; vN = n; vC = iC; vK = iP.w; gl_Position = projectionMatrix*viewMatrix*vec4(vP,1.);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; ${G_COMMON}${G_LIGHT}
      uniform vec3 uCam; in vec3 vP; in vec3 vN; in vec3 vL; flat in vec4 vC; flat in float vK; out vec4 o;
      void main(){
        vec3 N = normalize(vN), V = normalize(uCam-vP);
        vec3 c = vec3(.02)*(uAmbient + fromSources(vP,N,.1)) + specSources(vP,N,V,24.)*.06;
        if(vL.z > .5){
          vec2 q = vL.xy;
          if(vK < .5){
            // LED strobe: a white tube line between coloured plates.
            float tube = exp(-q.y*q.y*60.); float cells = .75+.25*step(.12,fract(q.x*6.));
            c += (vC.rgb*cells*.9 + vec3(vC.a)*tube*1.6)*7.*step(max(abs(q.x),abs(q.y)),.94);
          } else {
            vec2 g = vec2(q.x*2., q.y) ; vec2 id = fract(g*.5*vec2(1.,1.)+.5)*2.-1.; id = fract(vec2(q.x*2.,q.y*1.)*.5+vec2(0.,.0))*2.-1.;
            vec2 k = vec2(fract((q.x+1.)*2.)-.5, fract((q.y+1.))-.5)*vec2(1.,1.); float r = length(k*vec2(1.,1.05));
            c += vC.rgb*(exp(-r*r*18.)*22. + .5*smoothstep(.48,.40,r)*3.) + vec3(.018)*smoothstep(.47,.44,r);
          }
        }
        o = vec4(c,1.);
      }`,
  });
}

