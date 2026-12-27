import * as THREE from 'three';
import { pick, U } from '../render/shared';
import { G_COMMON, G_DEPTH, G_HAZE } from '../render/glsl';
import { fract, hash1, smooth, TAU, tri } from '../core/math';
import { site, type P3 } from '../venue/site';
import type { LaserState } from '../show/runner';
import type { Beams } from './Beams';
import type { Flares } from './Flares';

const SEGS = 72;
const GAIN = 0.42;
const CAP = 24;

/** Diode lasers: razor-thin beams plus continuous sheets and cones carved out of the haze. */
export class Lasers {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly arr: Record<'iPos' | 'iFwd' | 'iUp' | 'iCol' | 'iPar', Float32Array>;
  private readonly at: THREE.InstancedBufferAttribute[] = [];
  private n = 0;

  constructor() {
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= SEGS; i++) pos.push(i / SEGS, 0, 0, i / SEGS, 0.12, 0, i / SEGS, 1, 0);
    for (let i = 0; i < SEGS; i++)
      for (let k = 0; k < 2; k++) {
        const a = i * 3 + k;
        idx.push(a, a + 1, a + 4, a, a + 4, a + 3);
      }
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setIndex(idx);
    const add = (name: string) => {
      const a = new Float32Array(CAP * 4);
      const q = new THREE.InstancedBufferAttribute(a, 4);
      q.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, q);
      this.at.push(q);
      return a;
    };
    this.arr = { iPos: add('iPos'), iFwd: add('iFwd'), iUp: add('iUp'), iCol: add('iCol'), iPar: add('iPar') };
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(
      this.geo,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: pick('tDepth', 'uNearFar', 'uNoise3', 'uWind', 'uHaze', 'uAir', 'uCam', 'uCamFwd', 'uVolScale', 'uTime'),
        vertexShader: /* glsl */ `
          precision highp float; ${G_COMMON}
          in vec4 iPos; in vec4 iFwd; in vec4 iUp; in vec4 iCol; in vec4 iPar;
          out vec3 vW; out float vA; flat out vec3 fO; flat out vec4 fC; flat out vec4 fP; flat out float fK; out float vZ;
          void main(){
            float a = position.x; vec3 F = iFwd.xyz, U = iUp.xyz, R = normalize(cross(U,F)); vec3 d;
            if(iUp.w < .5){ float g = (a-.5)*iFwd.w; d = normalize(F*cos(g) + R*sin(g) + U*iPar.x*sin(a*iPar.y*TAU + iPar.z)); }
            else { float g = a*TAU; float rr = 1. + iPar.x*sin(g*iPar.y + iPar.z); d = normalize(F + (R*cos(g)+U*sin(g))*tan(iFwd.w)*rr); }
            vec3 w = iPos.xyz + d*(position.y*iPos.w); vW = w; vA = a; fO = iPos.xyz; fC = iCol; fP = iPar; fK = iUp.w;
            vec4 mv = viewMatrix*vec4(w,1.); vZ = -mv.z; gl_Position = projectionMatrix*mv;
          }`,
        fragmentShader: /* glsl */ `
          precision highp float; precision highp sampler3D; ${G_COMMON}${G_DEPTH}${G_HAZE}
          in vec3 vW; in float vA; flat in vec3 fO; flat in vec4 fC; flat in vec4 fP; flat in float fK; in float vZ; out vec4 o;
          uniform vec3 uCam; uniform vec2 uVolScale; uniform float uTime;
          void main(){
            float zs = linDepth(texelFetch(tDepth, ivec2(gl_FragCoord.xy*uVolScale), 0).r); if(vZ > zs) discard;
            vec3 N = normalize(cross(dFdx(vW), dFdy(vW))); vec3 V = uCam - vW; float dv = length(V); V /= dv; float r = distance(vW, fO);
            // Looking along the sheet you see through much more lit smoke.
            float graze = min(1./max(abs(dot(N,V)), .07), 9.);
            vec3 p = vW*uAir.x; float n = texture(uNoise3, p*vec3(.055,.075,.055) + uWind*7.).r; float m = texture(uNoise3, p*vec3(.17,.21,.17) + uWind*15. + n*.12).r;
            float s = smoothstep(.34,.72, n*.55+m*.45); s = .06 + 1.9*s*s;
            float edge = fK < .5 ? smoothstep(0.,.015,vA)*smoothstep(1.,.985,vA) : 1.;
            // Chop the scan into moving segments when asked to.
            float chop = fP.w > .5 ? smoothstep(.42,.5, abs(fract(vA*fP.w + uTime*.12)-.5)*1.35+.1) : 1.;
            vec3 L = normalize(vW - fO); float ph = hazePhase(dot(L, V)*1.);
            vec3 c = fC.rgb*fC.w*s*uHaze*ph*graze*edge*chop*exp(-r*.007)*sat((zs-vZ)*.6)*(.55/(1.+r*.045))*smoothstep(.6,3.,dv);
            o = vec4(min(c, vec3(30.)), 0.);
          }`,
        side: THREE.DoubleSide,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 200;
  }

  private sheet(p: P3, yaw: number, pitch: number, roll: number, angle: number, cone: boolean, col: readonly number[], lv: number, a: number, b: number, c: number, chop: number) {
    if (this.n >= CAP) return;
    const i = this.n++ * 4;
    const cp = Math.cos(pitch);
    const f = [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp];
    // Right-hand frame around the throw direction, rolled.
    const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    // A sheet of light going straight through the lens would fill the whole picture: dim it as it comes close.
    const cam = U.uCam.value;
    const q = [cam.x - p[0], cam.y - p[1], cam.z - p[2]];
    const along = q[0] * f[0] + q[1] * f[1] + q[2] * f[2];
    if (along > 0) {
      const n = [u[0] * cr + r[0] * sr, u[1] * cr + r[1] * sr, u[2] * cr + r[2] * sr];
      const off = cone
        ? Math.hypot(q[0] - f[0] * along, q[1] - f[1] * along, q[2] - f[2] * along) * Math.cos(angle) - along * Math.sin(angle)
        : q[0] * n[0] + q[1] * n[1] + q[2] * n[2];
      // Inside a tunnel there is light in every direction, however far its wall is.
      lv *= Math.min(cone && off < 0 ? 0.3 : 1, 0.1 + 0.9 * smooth(0, 1, Math.abs(off) / (0.7 + site.lasers.reach * 0.06)));
    }
    const A = this.arr;
    A.iPos.set([p[0], p[1], p[2], site.lasers.reach], i);
    A.iFwd.set([f[0], f[1], f[2], angle], i);
    A.iUp.set([u[0] * cr + r[0] * sr, u[1] * cr + r[1] * sr, u[2] * cr + r[2] * sr, cone ? 1 : 0], i);
    A.iCol.set([col[0], col[1], col[2], lv], i);
    A.iPar.set([a, b, c, chop], i);
  }

  emit(states: LaserState[], beat: number, spb: number, beams: Beams, flares: Flares, power: number) {
    this.n = 0;
    const L = site.lasers;
    if (L.gain <= 0) {
      this.mesh.visible = false;
      return;
    }
    const { top: TOP, mid: MID, out: OUT } = L;
    const mid = TOP[TOP.length >> 1];
    const across = (j: number, n: number) => (n > 1 ? (j / (n - 1)) * 2 - 1 : 0);
    const wide = Math.max(...MID.map((p) => Math.abs(p[0])), 1e-3);
    // Thin beams for small rooms.
    const fine = L.reach < 60 ? 0.45 : 1;
    // Very fast tempos turn at half speed.
    const b = spb < 0.42 ? beat * 0.5 : beat;
    for (const s of states) {
      if (s.kind === 'off' || s.lv <= 0) continue;
      const c = s.color;
      const k = s.lv * power * L.gain;
      const sp = s.spread;
      // Next to a camera the operator turns them down: up close they only burn the picture out.
      const cam = U.uCam.value;
      const near = (p: P3) => 0.1 + 0.9 * smooth(L.near[0], L.near[1], Math.hypot(p[0] - cam.x, p[1] - cam.y, p[2] - cam.z));
      const ray = (p: P3, yaw: number, pitch: number, v = 1, len = L.reach) => {
        const cp = Math.cos(pitch);
        const g = GAIN * k * v * near(p);
        beams.push(p[0], p[1], p[2], Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp, c[0] * g, c[1] * g, c[2] * g, 0.011 * fine, 0.0003, len, 0.35, 0.95, 0.004);
      };
      const eye = (p: P3, yaw: number, pitch: number, v = 1) => {
        const cp = Math.cos(pitch);
        const g = k * v * near(p);
        flares.push(p[0], p[1], p[2] + 0.1, 0.1, Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp, 0.12, c[0] * g, c[1] * g, c[2] * g);
      };
      const x = b * s.rate;
      switch (s.kind) {
        case 'fan': {
          const open = 0.3 + 0.7 * smooth(0, 1, tri(x * 0.5));
          TOP.forEach((p, j) => {
            const u = across(j, TOP.length);
            const pitch = 0.08 + 0.2 * Math.sin(TAU * x * 0.5 + j * 0.5);
            const yaw = u * 0.3 + 0.12 * Math.sin(TAU * x * 0.25);
            for (let i = 0; i < 9; i++) ray(p, yaw + (i / 8 - 0.5) * 1.25 * sp * open, pitch);
            eye(p, yaw, pitch);
          });
          MID.forEach((p, j) => {
            const u = p[0] / wide;
            const pitch = 0.34 + 0.18 * Math.sin(TAU * x * 0.5 + 2 + j);
            for (let i = 0; i < 5; i++) ray(p, u * 0.35 + (i / 4 - 0.5) * 0.9 * sp * open, pitch, 0.8);
            eye(p, u * 0.35, pitch, 0.6);
          });
          break;
        }
        case 'wave':
          TOP.forEach((p, j) => {
            const u = across(j, TOP.length);
            for (let i = 0; i < 9; i++) {
              const q = i / 8 - 0.5;
              ray(p, u * 0.35 + q * 1.3 * sp, 0.1 + 0.19 * Math.sin(TAU * x + (j * 9 + i) * 0.42));
            }
            eye(p, u * 0.35, 0.1, 0.8);
          });
          break;
        case 'burst':
          for (const p of L.burst) {
            const side = p[0] < 0 ? -1 : 1;
            for (let i = 0; i < 30; i++) {
              const a = (i / 30) * TAU + side * x * 0.7;
              const r = (0.28 + 0.62 * ((i % 3) / 2)) * sp;
              const y = Math.sin(a) * r;
              if (y < -0.12) continue;
              ray(p, Math.cos(a) * r, y + 0.1, 0.95);
            }
            eye(p, 0, 0.2, 1.4);
          }
          break;
        case 'grid': {
          const sway = 0.12 * Math.sin(TAU * x * 0.25);
          // Beams are only drawn right when their direction has length one.
          const line = (px: number, py: number, pz: number, dx: number, dy: number, dz: number, len: number, fall: number) => {
            const m = Math.hypot(dx, dy, dz);
            beams.push(px, py, pz, dx / m, dy / m, dz / m, c[0] * GAIN * k, c[1] * GAIN * k, c[2] * GAIN * k, 0.022 * fine, 0.0005, len, 0.35, 0.95, fall);
          };
          for (let i = 0; i < 12; i++) {
            const u = (i / 11) * 2 - 1;
            // A wall of verticals, and rungs shot across the stage from both sides.
            line(u * L.grid.half, L.grid.y, L.grid.z, sway * 0.6 + u * 0.04, 1, 0.1 + 0.1 * Math.cos(TAU * x * 0.25), L.grid.high, 0.012);
          }
          for (let i = 0; i < 7; i++) {
            const y = L.grid.rungY + i * L.grid.rungStep + L.grid.rungStep * 0.2857 * Math.sin(TAU * x * 0.5 + i);
            const l = i & 1 ? -1 : 1;
            line(l * L.grid.rungX, y, L.grid.rungZ, -l, -0.02 + sway * 0.12, 0.05, L.grid.rungX * 2, 0.006);
          }
          break;
        }
        case 'cage': {
          const n = 30;
          const tw = 1.1 + 0.9 * Math.sin(TAU * x * 0.25);
          for (let i = 0; i < n; i++) {
            const a = (i / n) * TAU + x * 0.6;
            const a2 = a + tw;
            const G = L.cage;
            const r1 = G.open * (sp + 0.26667);
            const px = G.x + Math.cos(a) * G.r;
            const pz = G.z + Math.sin(a) * G.r;
            let dx = G.x + Math.cos(a2) * r1 - px;
            let dy = G.high;
            let dz = G.z + Math.sin(a2) * r1 - pz;
            const m = Math.hypot(dx, dy, dz);
            dx /= m; dy /= m; dz /= m;
            beams.push(px, G.y, pz, dx, dy, dz, c[0] * GAIN * k, c[1] * GAIN * k, c[2] * GAIN * k, 0.022 * fine, 0.0005, G.high * 2.0652, 0.35, 0.95, 0.008);
          }
          break;
        }
        case 'scan': {
          const st = Math.floor(b * 2);
          const f = smooth(0, 0.35, fract(b * 2));
          [...TOP, ...OUT].forEach((p, j) => {
            for (let i = 0; i < 3; i++) {
              const h = (q: number, m: number) => hash1(j * 7.3 + i * 3.1 + q * 1.71 + m) * 2 - 1;
              const yaw = (h(st - 1, 0) * (1 - f) + h(st, 0) * f) * 0.75 * sp;
              const pitch = 0.12 + (h(st - 1, 9) * (1 - f) + h(st, 9) * f) * 0.24;
              ray(p, yaw, pitch, 1.3);
            }
            eye(p, 0, 0.1, 0.8);
          });
          break;
        }
        case 'sheet': {
          const col = c;
          const pt = 0.03 + 0.09 * Math.sin(TAU * x * 0.25);
          this.sheet(mid, 0.1 * Math.sin(TAU * x * 0.13), pt, 0.1 * Math.sin(TAU * x * 0.21), 1.9 * sp, false, col, 2.6 * k, 0.05, 1.5, TAU * x * 0.5, 0);
          this.sheet(OUT[0], 0.55, pt * 0.8 + 0.1, 0.2, 1.1 * sp, false, col, 1.5 * k, 0.03, 1, TAU * x * 0.4, 0);
          this.sheet(OUT[3], -0.55, pt * 0.8 + 0.1, -0.2, 1.1 * sp, false, col, 1.5 * k, 0.03, 1, TAU * x * 0.4 + 2, 0);
          eye(mid, 0, pt, 1.2);
          break;
        }
        case 'tunnel': {
          const r = (0.16 + 0.12 * tri(x * 0.5)) * (0.6 + 0.8 * sp);
          this.sheet(mid, 0.14 * Math.sin(TAU * x * 0.25), 0.02 + 0.06 * Math.cos(TAU * x * 0.2), x * 0.8, r, true, c, 2.4 * k, 0.12, 5, TAU * x, 7);
          this.sheet(OUT[1], 0.32, 0.12, -x, r * 0.7, true, c, 1.7 * k, 0, 1, 0, 5);
          this.sheet(OUT[2], -0.32, 0.12, x, r * 0.7, true, c, 1.7 * k, 0, 1, 0, 5);
          eye(mid, 0, 0.02, 1.2);
          break;
        }
      }
    }
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n)
      for (const a of this.at) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.n * 4);
        a.needsUpdate = true;
      }
  }
}
