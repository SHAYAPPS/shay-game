import * as THREE from 'three';
import { pick } from '../render/shared';
import { G_COMMON, G_DEPTH } from '../render/glsl';
import type { RGB } from '../core/math';

const SLOTS = 128;
const TEXELS = 6;
const SEG = 4;

export const SPARK = { fountain: 0, line: 1, shell: 2, comet: 3 } as const;
/** Shapes a shell can break into. */
export const BREAK = { peony: 0, chrysanthemum: 1, willow: 2, ring: 3, palm: 4, crackle: 5, heart: 6 } as const;

export interface Emitter {
  kind: number;
  x: number;
  y: number;
  z: number;
  /** Launch direction; for `line` the half width of the curtain in x and z. */
  dx: number;
  dy: number;
  dz: number;
  t0: number;
  /** End of emission, or the break pattern for shells. */
  end: number;
  color: RGB;
  color2: RGB;
  speed: number;
  spread: number;
  life: number;
  drag: number;
  gravity: number;
  /** Seconds of streak behind each spark. */
  trail: number;
  /** Half thickness in metres. */
  width: number;
  bright: number;
  count: number;
  seed: number;
}

const VERT = /* glsl */ `
precision highp float; precision highp sampler2D;
${G_COMMON}
in vec2 iId;
uniform sampler2D tE; uniform float uTime; uniform vec3 uCam; uniform float uPx;
out vec2 q; flat out vec3 col; out float vZ; out float vFade;
vec3 P0, V0, G; float K;
vec3 at(float a){ vec3 vt = G/K; return P0 + vt*a + (V0-vt)*(1.-exp(-K*a))/K; }
vec3 sphere(vec2 h){ float z = h.x*2.-1., t = h.y*TAU, r = sqrt(max(1.-z*z,0.)); return vec3(r*cos(t), z, r*sin(t)); }
void main(){
  int e = int(iId.x+.5); float id = iId.y;
  vec4 A = texelFetch(tE, ivec2(0,e), 0), B = texelFetch(tE, ivec2(1,e), 0), C = texelFetch(tE, ivec2(2,e), 0),
       D = texelFetch(tE, ivec2(3,e), 0), E = texelFetch(tE, ivec2(4,e), 0), F = texelFetch(tE, ivec2(5,e), 0);
  gl_Position = vec4(2.,2.,2.,1.); col = vec3(0.); q = vec2(0.); vZ = 0.; vFade = 0.;
  int kind = int(C.w+.5); float t = uTime - A.w; if(t < 0.) return;
  vec4 h = hash41(id*1.17 + F.w*7.31); vec4 g = hash41(id*2.71 + F.w*3.17 + 91.);
  float life = D.z, age, b = 1., heat = 0.; float trail = E.y; float wide = E.z; vec3 cc = C.rgb;
  K = max(D.w, .02); G = vec3(0.,-9.8,0.)*E.x; P0 = A.xyz;
  if(kind == 2){
    // One break: every star leaves at the same instant.
    age = t; int pat = int(B.w+.5); life *= .72 + .42*h.w; if(age > life) return;
    vec3 d = sphere(h.xy); float sp = D.x*(.88+.18*h.z);
    if(pat == 0){ if(g.x < .22){ sp *= .46; cc = F.rgb; } }
    else if(pat == 1){ if(g.x < .3) cc = F.rgb; }
    else if(pat == 2){ d.y = d.y*.7+.25; }
    else if(pat == 3){ float a = h.x*TAU; vec3 n = normalize(vec3(B.x,B.y,B.z)); vec3 s = normalize(cross(n, vec3(.31,.2,.93))); d = s*cos(a) + cross(n,s)*sin(a); sp = D.x*(.98+.04*h.z); if(g.x < .35){ d = sphere(h.yz); sp *= .3; cc = F.rgb; } }
    else if(pat == 4){ float n = 13.; float k = floor(h.x*n); d = sphere(hash22(vec2(k, F.w))); d.y = d.y*.6+.45; d = normalize(d); sp *= .35 + .65*g.y; }
    else if(pat == 6){ float a = h.x*TAU; vec2 p = vec2(16.*pow(sin(a),3.), 13.*cos(a)-5.*cos(2.*a)-2.*cos(3.*a)-cos(4.*a))/17.; d = vec3(p.x, p.y+.12, (h.y-.5)*.12); sp = D.x*(.97+.05*h.z); }
    V0 = d*sp; float x = age/life;
    b = exp(-age*9.)*5. + 1.25*(1.-smoothstep(.5,1.,x)); heat = exp(-age*7.);
    if(pat == 5) b *= x > .42 ? step(.62, hash21(vec2(id, floor(uTime*24.))))*4.2*(1.-smoothstep(.8,1.,x)) : .8;
    if(pat == 2){ b *= .9 + .5*hash21(vec2(id, floor(uTime*18.))); cc = mix(cc, vec3(1.,.42,.1), x*.8); }
    trail *= smoothstep(0.,.35,age);
  } else {
    // Continuous: each spark is reborn on its own clock while the emitter runs.
    float per = life*1.45; float s = t/per - h.y; float n = floor(s); age = fract(s)*per;
    float born = t - age; if(n < -.5+.5*step(h.y,0.) || born < 0. || born > B.w - A.w) return;
    vec4 r = hash41(id*1.93 + n*17.7 + F.w); life *= .5 + .95*r.x; 
    if(kind == 0){
      if(age > life) return;
      vec3 d = normalize(B.xyz); vec3 u = normalize(cross(d, vec3(.13,.2,.97))); vec3 w = cross(d,u);
      float a = r.y*TAU, m = sqrt(r.z)*D.y; float ramp = smoothstep(0.,.25,born)*(.9+.1*sin(born*23.+F.w));
      V0 = (d + (u*cos(a)+w*sin(a))*m)*D.x*(.62+.45*r.w)*ramp; P0 += (u*cos(a)+w*sin(a))*.06;
      float x = age/life; b = (1.-smoothstep(.55,1.,x))*(1.7-1.1*x); heat = 1.-smoothstep(0.,.55,x); cc = mix(cc, vec3(1.,.33,.06), smoothstep(.35,1.,x)*.85);
      b *= .75 + .6*hash21(vec2(id, floor(uTime*32.)));
    } else if(kind == 1){
      if(age > life) return;
      P0 += vec3(B.x*(r.y*2.-1.), B.y*(1.-pow(abs(r.y*2.-1.),2.)), B.z*(r.y*2.-1.)) + vec3(0.,0.,(r.z-.5)*.5);
      V0 = vec3((r.z-.5)*1.6, -r.w*2., (r.w-.3)*2.4); float x = age/life;
      b = (1.-smoothstep(.6,1.,x))*(.65+.8*hash21(vec2(id, floor(uTime*26.)))); heat = 1.-smoothstep(0.,.3,x);
    } else {
      // Rising star with a tail of embers shed along its path.
      vec3 d = normalize(B.xyz); V0 = d*D.x; float flight = D.z*1.0;
      if(id < .5){ age = t; if(age > flight) return; b = 6.*(1.-smoothstep(.75,1.,age/flight)); heat = 1.; wide *= 2.2; trail = .10; }
      else {
        if(born > flight) return; float tl = E.w > 0. ? .85 : .5; if(age > tl*(.4+.9*r.x)) return;
        vec3 at0 = at(born); vec3 v = (at(born+.02)-at0)/.02; P0 = at0; V0 = v*.10 + (r.yzw-.5)*3.2; G = vec3(0.,-9.8,0.)*.35; K = 2.4; trail = .05;
        float x = age/(tl*(.4+.9*r.x)); b = (1.-x)*1.5*(1.-smoothstep(.8,1.,born/flight)); heat = 1.-x; cc = mix(cc, vec3(1.,.4,.1), x*.5);
      }
    }
  }
  float s = position.x; float ta = max(age - s*trail, 0.);
  vec3 p = at(ta), p2 = at(ta + .012); vec3 dir = p2 - p; vec3 to = uCam - p; float dist = length(to);
  vec3 side = cross(dir, to); float sl = length(side); side = sl > 1e-6 ? side/sl : vec3(1.,0.,0.);
  float minw = uPx*dist; float w = max(wide, minw); float thin = wide/w;
  // Extend past the head so a short streak is still a round dot.
  p += normalize(dir+1e-6)*w*(s < .01 ? 1. : 0.);
  p += side*position.y*w;
  cc = mix(cc, vec3(1.,.93,.80)*1.25, heat*.75);
  col = cc*b*E.w*mix(1., thin, .72); q = vec2(s, position.y); vFade = 1.;
  vec4 mv = viewMatrix*vec4(p,1.); vZ = -mv.z; gl_Position = projectionMatrix*mv;
}`;

/** Every spark, star and ember, computed on the graphics card from a handful of emitters. */
export class Sparks {
  readonly mesh: THREE.Mesh;
  private emitters: Emitter[] = [];
  private readonly data = new Float32Array(SLOTS * TEXELS * 4);
  private readonly tex: THREE.DataTexture;
  private readonly ids: Float32Array;
  private readonly idAttr: THREE.InstancedBufferAttribute;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly mat: THREE.ShaderMaterial;
  private dirty = true;
  /** Share of sparks drawn, for slower machines. */
  density = 1;

  constructor(private readonly cap = 26000) {
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= SEG; i++) pos.push(i / SEG, -1, 0, i / SEG, 1, 0);
    for (let i = 0; i < SEG; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setIndex(idx);
    this.ids = new Float32Array(cap * 2);
    this.idAttr = new THREE.InstancedBufferAttribute(this.ids, 2);
    this.idAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('iId', this.idAttr);
    this.geo.instanceCount = 0;
    this.tex = new THREE.DataTexture(this.data, TEXELS, SLOTS, THREE.RGBAFormat, THREE.FloatType);
    this.tex.needsUpdate = true;
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...pick('uTime', 'uCam', 'tDepth', 'uNearFar'), tE: { value: this.tex }, uPx: { value: 0.001 } },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        precision highp float; ${G_COMMON}${G_DEPTH}
        in vec2 q; flat in vec3 col; in float vZ; in float vFade; out vec4 o;
        void main(){
          float z = linDepth(texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r); if(vZ > z + .25) discard;
          float a = (1.-q.y*q.y); a *= a; float t = 1.-q.x; o = vec4(min(col*a*t*t, vec3(80.)), 0.);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
  }

  clear() {
    this.emitters.length = 0;
    this.dirty = true;
  }

  add(e: Emitter) {
    if (this.emitters.length >= SLOTS) this.emitters.shift();
    this.emitters.push(e);
    this.dirty = true;
  }

  private static ends(e: Emitter) {
    return e.kind === SPARK.shell ? e.t0 + e.life * 1.2 : e.end + e.life * 1.5;
  }

  /** `px` is the size of one pixel at one metre. */
  update(t: number, px: number) {
    const n0 = this.emitters.length;
    this.emitters = this.emitters.filter((e) => t < Sparks.ends(e));
    if (this.emitters.length !== n0) this.dirty = true;
    this.mat.uniforms.uPx.value = px;
    if (!this.dirty) return;
    this.dirty = false;
    let c = 0;
    const d = this.data;
    this.emitters.forEach((e, i) => {
      const o = i * TEXELS * 4;
      d[o] = e.x; d[o + 1] = e.y; d[o + 2] = e.z; d[o + 3] = e.t0;
      d[o + 4] = e.dx; d[o + 5] = e.dy; d[o + 6] = e.dz; d[o + 7] = e.end;
      d[o + 8] = e.color[0]; d[o + 9] = e.color[1]; d[o + 10] = e.color[2]; d[o + 11] = e.kind;
      d[o + 12] = e.speed; d[o + 13] = e.spread; d[o + 14] = e.life; d[o + 15] = e.drag;
      d[o + 16] = e.gravity; d[o + 17] = e.trail; d[o + 18] = e.width; d[o + 19] = e.bright;
      d[o + 20] = e.color2[0]; d[o + 21] = e.color2[1]; d[o + 22] = e.color2[2]; d[o + 23] = e.seed;
      const m = Math.min(this.cap - c, Math.max(1, Math.round(e.count * this.density)));
      for (let k = 0; k < m; k++) {
        this.ids[c * 2] = i;
        this.ids[c * 2 + 1] = k;
        c++;
      }
    });
    this.tex.needsUpdate = true;
    this.geo.instanceCount = c;
    this.mesh.visible = c > 0;
    if (c) {
      this.idAttr.clearUpdateRanges();
      this.idAttr.addUpdateRange(0, c * 2);
      this.idAttr.needsUpdate = true;
    }
  }
}
