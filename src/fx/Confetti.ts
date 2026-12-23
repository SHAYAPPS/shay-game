import * as THREE from 'three';
import { pick } from '../render/shared';
import { G_COMMON, G_LIGHT } from '../render/glsl';
import type { RGB } from '../core/math';

const GUNS = 40;

export interface Gun {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  t0: number;
  dur: number;
  speed: number;
  seed: number;
  count: number;
}

const LAUNCH = /* glsl */ `
uniform sampler2D tE; uniform float uTime; uniform vec3 uCam; uniform float uPx; uniform vec3 uPal[6];
vec3 P0, V0; float K, VT; float uSeed;
/** Shot out hard, stopped by the air, then drifting down. */
vec3 at(float a){
  float e = (1.-exp(-K*a))/K; vec3 p = P0 + V0*e; p.y -= VT*(a-e);
  float w = smoothstep(1.,5.,a);
  p.x += w*(sin(p.y*.21 + uTime*.31 + uSeed)*1.7 + sin(a*.7+uSeed*3.)*.8); p.z += w*(cos(p.y*.17 + uTime*.27 + uSeed*2.)*1.5) + w*a*.12;
  return p;
}
void gun(int e, float id, out float t0, out vec4 h){
  vec4 A = texelFetch(tE, ivec2(0,e), 0), B = texelFetch(tE, ivec2(1,e), 0), C = texelFetch(tE, ivec2(2,e), 0);
  h = hash41(id*1.31 + C.y*5.77); vec4 g = hash41(id*2.17 + C.y*3.3 + 47.); t0 = A.w + h.x*h.x*B.w; P0 = A.xyz;
  vec3 d = normalize(B.xyz); vec3 u = normalize(cross(d, vec3(.31,.1,.94))); vec3 w = cross(d,u); float a = g.x*TAU, m = pow(g.y,.7)*.34;
  V0 = normalize(d + (u*cos(a)+w*sin(a))*m)*C.x*(.35+.75*g.z); uSeed = h.y*TAU;
}
`;

/** Paper confetti: thousands of lit, tumbling flakes. */
export class Confetti {
  readonly group = new THREE.Group();
  private guns: { flakes: Gun[]; ribbons: Gun[] } = { flakes: [], ribbons: [] };
  private readonly parts: Record<'flakes' | 'ribbons', { geo: THREE.InstancedBufferGeometry; ids: Float32Array; at: THREE.InstancedBufferAttribute; data: Float32Array; tex: THREE.DataTexture; mesh: THREE.Mesh; mat: THREE.ShaderMaterial; cap: number; life: number }>;
  private readonly dirty = { flakes: true, ribbons: true };
  private readonly pal = Array.from({ length: 6 }, () => new THREE.Vector3(1, 1, 1));
  density = 1;

  constructor(flakes = 11000, ribbons = 420) {
    const make = (cap: number, geo: THREE.InstancedBufferGeometry, vert: string, life: number) => {
      const ids = new Float32Array(cap * 2);
      const at = new THREE.InstancedBufferAttribute(ids, 2);
      at.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('iId', at);
      geo.instanceCount = 0;
      const data = new Float32Array(GUNS * 3 * 4);
      const tex = new THREE.DataTexture(data, 3, GUNS, THREE.RGBAFormat, THREE.FloatType);
      tex.needsUpdate = true;
      const mat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...pick('uTime', 'uCam', 'uLightMap', 'uLmRect', 'uScreenAvg', 'uSrcPos', 'uSrcCol', 'uAmbient'), tE: { value: tex }, uPx: { value: 0.001 }, uPal: { value: this.pal } },
        vertexShader: `precision highp float; precision highp sampler2D; ${G_COMMON}${G_LIGHT}${LAUNCH}${vert}`,
        fragmentShader: 'precision highp float; in vec3 vC; out vec4 o; void main(){ o = vec4(vC, 1.); }',
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return { geo, ids, at, data, tex, mesh, mat, cap, life };
    };
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const strip = new THREE.InstancedBufferGeometry();
    const N = 30;
    const p: number[] = [];
    const ix: number[] = [];
    for (let i = 0; i <= N; i++) p.push(i / N, -1, 0, i / N, 1, 0);
    for (let i = 0; i < N; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
    strip.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    strip.setIndex(ix);

    const lit = /* glsl */ `
      vec3 light(vec3 P, vec3 N, vec3 base, float foil){
        vec3 V = normalize(uCam-P); if(dot(N,V) < 0.) N = -N;
        // Paper lets some light through, foil throws it back as glints.
        vec3 d = fromSources(P, N, .55) + fromAbove(P)*(.35+.65*abs(N.y)) + uAmbient*2.;
        vec3 s = specSources(P, N, V, 34.);
        return base*d*1.25 + mix(vec3(1.),base,.4)*s*foil;
      }`;
    this.parts = {
      flakes: make(flakes, quad, /* glsl */ `
        in vec2 iId; out vec3 vC; ${lit}
        void main(){
          gl_Position = vec4(2.,2.,2.,1.); vC = vec3(0.); int e = int(iId.x+.5); float id = iId.y, t0; vec4 h; gun(e, id, t0, h);
          float a = uTime - t0; if(a < 0.) return; K = .95+.5*h.z; VT = .95+1.15*h.w; vec3 P = at(a); if(P.y < .35 || a > 26.) return;
          vec4 r = hash41(id*3.7+5.); vec3 ax = normalize(r.xyz-.5); float sp = (3.+9.*r.w)*(h.w > .5 ? 1. : -1.); float an = uSeed + a*sp;
          vec3 u = normalize(cross(ax, vec3(.2,.9,.37))); vec3 w = cross(ax,u); vec3 U = u*cos(an) + w*sin(an); vec3 N = cross(ax,U);
          float dist = distance(uCam,P); float s = .052 + .02*r.x; float mn = uPx*dist*1.15; float k = max(s, mn)/s; vec3 q = P + ax*position.x*s*k*1.5 + U*position.y*s*k*.85;
          int c = int(floor(hash11(id*.77)*6.)); vec3 base = uPal[min(c,5)]; vC = light(P, N, base, c > 3 ? 2.2 : .5)/mix(1., k*k, .55);
          gl_Position = projectionMatrix*viewMatrix*vec4(q,1.);
        }`, 26),
      ribbons: make(ribbons, strip, /* glsl */ `
        in vec2 iId; out vec3 vC; ${lit}
        vec3 pt(float a, float s, vec4 h){
          float lag = min(a*.55, .62)*s; vec3 p = at(max(a-lag, 0.)); float w = smoothstep(.15,2.2,a);
          p.y -= s*w*.9*(.4+h.z); float q = s*11. + uSeed + a*2.1; p += vec3(sin(q), cos(q*.8)*.5, cos(q*1.1))*(.06+.30*w)*(.3+s); return p;
        }
        void main(){
          gl_Position = vec4(2.,2.,2.,1.); vC = vec3(0.); int e = int(iId.x+.5); float id = iId.y, t0; vec4 h; gun(e, id, t0, h);
          float a = uTime - t0; if(a < 0. || a > 17.) return; K = .8+.3*h.z; VT = 1.0+.8*h.w; V0 *= 1.15; float s = position.x;
          vec3 P = pt(a,s,h), D = normalize(pt(a,s+.02,h)-P+1e-5); if(P.y < .5) P.y = .5; vec3 V = normalize(uCam-P);
          float tw = s*16. + uSeed*3. + a*1.4; vec3 u = normalize(cross(D, vec3(.1,.98,.15))); vec3 W = u*cos(tw) + cross(D,u)*sin(tw); vec3 N = normalize(cross(D,W));
          float dist = distance(uCam,P); float wd = .035; float mn = uPx*dist*.9; float k = max(wd,mn)/wd; W = normalize(mix(W, normalize(cross(D,V)), sat(k-1.)));
          int c = int(floor(hash11(id*.77+e_f(e))*6.)); vec3 base = uPal[min(c,5)]; float g = 1.-smoothstep(14.,17.,a);
          vC = light(P, N, base, c > 3 ? 1.6 : .4)/mix(1.,k,.7); gl_Position = projectionMatrix*viewMatrix*vec4(P + W*position.y*wd*k*g, 1.);
        }`.replace('+e_f(e)', '+float(e)*13.1'), 17),
    };
  }

  clear() {
    this.guns.flakes.length = this.guns.ribbons.length = 0;
    this.dirty.flakes = this.dirty.ribbons = true;
  }

  shoot(kind: 'flakes' | 'ribbons', g: Gun) {
    const l = this.guns[kind];
    if (l.length >= GUNS) l.shift();
    l.push(g);
    this.dirty[kind] = true;
  }

  setColors(c: RGB[]) {
    const mix = [c[0], c[1], c[2], [0.92, 0.92, 0.92], [0.95, 0.72, 0.28], [0.85, 0.88, 0.95]];
    mix.forEach((q, i) => {
      // Lift saturated stage colours towards paper dye, or they go black in white light.
      const m = i < 3 ? 0.14 : 0;
      this.pal[i].set(q[0] * (1 - m) + m, q[1] * (1 - m) + m, q[2] * (1 - m) + m);
    });
  }

  update(t: number, px: number) {
    for (const kind of ['flakes', 'ribbons'] as const) {
      const P = this.parts[kind];
      const n0 = this.guns[kind].length;
      this.guns[kind] = this.guns[kind].filter((g) => t < g.t0 + g.dur + P.life);
      if (n0 !== this.guns[kind].length) this.dirty[kind] = true;
      P.mat.uniforms.uPx.value = px;
      if (!this.dirty[kind]) continue;
      this.dirty[kind] = false;
      let c = 0;
      const total = this.guns[kind].reduce((a, g) => a + g.count, 0) * this.density;
      const share = Math.min(1, P.cap / Math.max(1, total));
      this.guns[kind].forEach((g, i) => {
        P.data.set([g.x, g.y, g.z, g.t0, g.dx, g.dy, g.dz, g.dur, g.speed, g.seed, 0, 0], i * 12);
        const m = Math.min(P.cap - c, Math.round(g.count * this.density * share));
        for (let k = 0; k < m; k++) {
          P.ids[c * 2] = i;
          P.ids[c * 2 + 1] = k;
          c++;
        }
      });
      P.tex.needsUpdate = true;
      P.geo.instanceCount = c;
      P.mesh.visible = c > 0;
      if (c) {
        P.at.clearUpdateRanges();
        P.at.addUpdateRange(0, c * 2);
        P.at.needsUpdate = true;
      }
    }
  }
}
