import * as THREE from 'three';
import { pick } from '../render/shared';
import { G_COMMON, G_DEPTH } from '../render/glsl';
import { damp, hash1, smooth, TAU, type RGB } from '../core/math';
import { site } from '../venue/site';

const N = 420;

type Shape = (i: number, t: number, o: Float32Array) => void;
const golden = Math.PI * (3 - Math.sqrt(5));

/** Formations, each returning a point in metres around the centre plus a colour position 0..1. */
const SHAPES: Shape[] = [
  // Grounded behind the stage.
  (i, _t, o) => { o[0] = ((i % 30) - 14.5) * 3; o[1] = -78; o[2] = Math.floor(i / 30) * 3 - 20; o[3] = 0; },
  // Turning globe.
  (i, t, o) => { const y = 1 - ((i + 0.5) / N) * 2; const r = Math.sqrt(1 - y * y); const a = i * golden + t * 0.25; o[0] = Math.cos(a) * r * 27; o[1] = y * 27; o[2] = Math.sin(a) * r * 27; o[3] = 0.5 + 0.5 * y; },
  // Rolling sheet.
  (i, t, o) => { const u = (i % 30) / 29 - 0.5; const v = Math.floor(i / 30) / 13 - 0.5; o[0] = u * 120; o[2] = v * 46; o[1] = Math.sin(u * 7 + t * 0.9) * 7 + Math.cos(v * 6 + t * 0.7) * 4 + 4; o[3] = 0.5 + o[1] / 24; },
  // Double helix.
  (i, t, o) => { const s = i % 2; const v = i / N - 0.5; const a = v * 15 + t * 0.6 + s * Math.PI; o[0] = v * 120; o[1] = Math.sin(a) * 13; o[2] = Math.cos(a) * 13; o[3] = s; },
  // Heart, slowly turning.
  (i, t, o) => { const a = (i / N) * TAU * 4; const k = 0.55 + 0.15 * Math.floor((i / N) * 4); const x = 16 * Math.sin(a) ** 3; const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a); const r = Math.sin(t * 0.3) * 0.7; o[0] = x * k * 2 * Math.cos(r); o[2] = x * k * 2 * Math.sin(r); o[1] = y * k * 2 + 3; o[3] = k; },
  // Star.
  (i, t, o) => { const m = i % 3; const n = Math.floor(i / 3); const f = (n / (N / 3)) * 10; const e = Math.floor(f); const q = f - e; const p = (j: number) => { const a = (j / 10) * TAU + Math.PI / 2; const r = j % 2 ? 13 : 32; return [Math.cos(a) * r, Math.sin(a) * r]; }; const A = p(e); const B = p(e + 1); const k = 1 - m * 0.22; const x = (A[0] + (B[0] - A[0]) * q) * k; const w = t * 0.35; o[0] = x * Math.cos(w); o[2] = x * Math.sin(w); o[1] = (A[1] + (B[1] - A[1]) * q) * k; o[3] = m / 2; },
  // Rings within rings.
  (i, t, o) => { const r = i % 3; const n = Math.floor(i / 3); const a = (n / (N / 3)) * TAU + t * (0.3 + r * 0.12) * (r % 2 ? -1 : 1); const R = 15 + r * 9; const w = t * 0.4 + r * 1.1; const x = Math.cos(a) * R; const y = Math.sin(a) * R; o[0] = x; o[1] = y * Math.cos(w); o[2] = y * Math.sin(w); o[3] = r / 2; },
];

/** Lit drones that fly formations in the open sky behind the stage. */
export class Drones {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(N * 3);
  private readonly col = new Float32Array(N * 3);
  private readonly at: THREE.InstancedBufferAttribute[];
  private shape = 0;
  private prev = 0;
  private k = 1;
  private level = 0;
  private readonly a = new Float32Array(4);
  private readonly b = new Float32Array(4);
  private readonly geo = new THREE.InstancedBufferGeometry();

  constructor() {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = (['iPos', 'iCol'] as const).map((n, i) => {
      const q = new THREE.InstancedBufferAttribute(i ? this.col : this.pos, 3);
      q.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(n, q);
      return q;
    });
    this.geo.instanceCount = N;
    this.mesh = new THREE.Mesh(
      this.geo,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: pick('tDepth', 'uNearFar', 'uRes'),
        vertexShader: `in vec3 iPos; in vec3 iCol; uniform vec2 uRes; out vec2 q; out vec3 c; out float vZ; void main(){ q = position.xy; vec4 p = projectionMatrix*viewMatrix*vec4(iPos,1.); vZ = p.w; float s = max(2.4*projectionMatrix[1][1]/max(p.w,1.), 5.5/uRes.y); c = iCol; p.xy += position.xy*vec2(s*uRes.y/uRes.x, s)*p.w; gl_Position = dot(iCol,vec3(1.)) < .004 ? vec4(2.,2.,2.,1.) : p; }`,
        fragmentShader: `precision highp float; ${G_COMMON}${G_DEPTH} in vec2 q; in vec3 c; in float vZ; out vec4 o; void main(){ float r = length(q); if(r > 1. || vZ > linDepth(texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r)) discard; float k = exp(-r*r*26.)*9. + pow(1.-r,3.)*.55; o = vec4(mix(c, vec3(max(c.r,max(c.g,c.b))), exp(-r*r*40.)*.7)*k, 0.); }`,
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
    this.mesh.visible = false;
  }

  update(want: number, t: number, dt: number, beatPulse: number, c0: RGB, c1: RGB) {
    const D = site.drones;
    const w = D ? want % SHAPES.length : 0;
    if (w !== this.shape && this.k >= 1) {
      this.prev = this.shape;
      this.shape = w;
      this.k = 0;
    }
    this.k = Math.min(1, this.k + dt / 6);
    this.level = damp(this.level, this.shape > 0 ? 1 : 0, this.shape > 0 ? 0.9 : 0.5, dt);
    this.mesh.visible = this.level > 0.01;
    if (!D) this.mesh.visible = false;
    if (!this.mesh.visible || !D) return;
    const C = D.at;
    const K = D.size;
    const A = this.a;
    const B = this.b;
    for (let i = 0; i < N; i++) {
      SHAPES[this.shape](i, t, B);
      const d = hash1(i * 1.7) * 0.35;
      const k = smooth(d, d + 0.65, this.k);
      if (k < 1) {
        SHAPES[this.prev](i, t, A);
        // Everyone takes a slightly different arc, so nobody collides.
        const arc = Math.sin(k * Math.PI);
        B[0] = A[0] + (B[0] - A[0]) * k + arc * (hash1(i * 3.1) - 0.5) * 16;
        B[1] = A[1] + (B[1] - A[1]) * k + arc * (hash1(i * 4.7) - 0.3) * 12;
        B[2] = A[2] + (B[2] - A[2]) * k + arc * (hash1(i * 5.9) - 0.5) * 16;
        B[3] = A[3] + (B[3] - A[3]) * k;
      }
      const o = i * 3;
      this.pos[o] = C[0] + B[0] * K + Math.sin(t * 1.3 + i) * 0.12;
      this.pos[o + 1] = C[1] + B[1] * K + Math.cos(t * 1.1 + i * 2) * 0.12;
      this.pos[o + 2] = C[2] + B[2] * K;
      const m = Math.max(0, Math.min(1, B[3]));
      const l = this.level * (0.75 + 0.45 * beatPulse) * 0.62;
      this.col[o] = (c0[0] + (c1[0] - c0[0]) * m) * l;
      this.col[o + 1] = (c0[1] + (c1[1] - c0[1]) * m) * l;
      this.col[o + 2] = (c0[2] + (c1[2] - c0[2]) * m) * l;
    }
    for (const q of this.at) q.needsUpdate = true;
  }
}
