import * as THREE from 'three';
import { damp, fract, hash1, lerp, sat, smooth, TAU } from '../core/math';
import { pick } from '../render/shared';
import { G_COMMON, G_LIGHT } from '../render/glsl';
import { site } from './site';
import { BONES, buildPerformer, G_FACE } from './person';
import { spectrumUniform } from './Crowd';
import type { Runner } from '../show/runner';
import type { Signals } from '../show/signals';

const DANCERS = 10;
const FIG = DANCERS + 1;
const NB = 11;

type V = [number, number, number];

/** Hands and feet are placed; elbows and knees follow. Everything is relative to where the figure stands. */
interface Pose {
  hip: V;
  twist: number;
  lean: number;
  bend: number;
  nod: number;
  turn: number;
  L: V;
  R: V;
  /** Feet: sideways, forward, lifted. */
  fl: V;
  fr: V;
}
const rest = (): Pose => ({ hip: [0, 0, 0], twist: 0, lean: 0, bend: 0, nod: 0, turn: 0, L: [0.27, 0.98, 0.08], R: [-0.27, 0.98, 0.08], fl: [0.13, 0, 0], fr: [-0.13, 0, 0] });

type P = Partial<Pose>;
const mirror = (p: P): P => ({
  ...p,
  hip: p.hip ? [-p.hip[0], p.hip[1], p.hip[2]] : undefined,
  twist: -(p.twist ?? 0),
  lean: -(p.lean ?? 0),
  turn: -(p.turn ?? 0),
  L: p.R ? [-p.R[0], p.R[1], p.R[2]] : undefined,
  R: p.L ? [-p.L[0], p.L[1], p.L[2]] : undefined,
  fl: p.fr ? [-p.fr[0], p.fr[1], p.fr[2]] : undefined,
  fr: p.fl ? [-p.fl[0], p.fl[1], p.fl[2]] : undefined,
});
const full = (p: P): Pose => {
  const r = rest();
  for (const k in p) if (p[k as keyof P] !== undefined) (r as any)[k] = p[k as keyof P];
  return r;
};
const phrase = (half: P[]) => [...half, ...half.map(mirror)].map(full);

/** Eight-count routines. The second half mirrors the first. */
const ROUTINES: Pose[][] = [
  // Big V, cross, punch.
  phrase([
    { hip: [0.14, -0.05, 0], lean: 0.1, L: [0.55, 1.95, 0.1], R: [-0.5, 1.92, 0.1], fl: [0.36, 0, 0], fr: [-0.14, 0, 0], nod: -0.15 },
    { hip: [0.16, -0.1, 0], lean: -0.05, bend: 0.2, L: [-0.12, 1.2, 0.34], R: [0.12, 1.12, 0.36], fl: [0.3, 0, 0], fr: [0.05, 0.05, 0.02], nod: 0.2 },
    { hip: [0, -0.04, 0], twist: 0.4, R: [-0.2, 2.05, 0.16], L: [0.3, 1.12, 0.12], fl: [0.24, 0.04, 0], fr: [-0.2, -0.05, 0], turn: 0.2 },
    { hip: [0, -0.16, 0], bend: 0.3, L: [0.24, 1.32, 0.52], R: [-0.24, 1.32, 0.52], fl: [0.3, 0, 0], fr: [-0.3, 0, 0], nod: 0.15 },
  ]),
  // Hip-hop bounce.
  phrase([
    { hip: [0.08, -0.17, 0], lean: 0.14, bend: 0.28, twist: 0.3, L: [0.42, 1.3, 0.3], R: [-0.1, 1.02, 0.4], fl: [0.32, 0.08, 0], fr: [-0.26, -0.06, 0] },
    { hip: [-0.02, -0.06, 0], bend: 0.1, twist: -0.1, L: [0.2, 1.62, 0.36], R: [-0.34, 0.92, 0.06], fl: [0.3, 0, 0], fr: [-0.24, 0, 0], nod: 0.2 },
    { hip: [0.1, -0.2, 0], lean: -0.1, bend: 0.32, twist: -0.35, L: [0.12, 1.02, 0.44], R: [-0.46, 1.34, 0.26], fl: [0.34, 0, 0], fr: [-0.3, 0.05, 0] },
    { hip: [0, -0.04, 0], bend: -0.1, L: [0.62, 1.42, 0.04], R: [-0.62, 1.42, 0.04], fl: [0.2, 0, 0], fr: [-0.2, 0, 0], nod: -0.2 },
  ]),
  // Jumps and overhead claps.
  phrase([
    { hip: [0, -0.18, 0], bend: 0.26, L: [0.3, 0.9, -0.1], R: [-0.3, 0.9, -0.1], fl: [0.2, 0, 0], fr: [-0.2, 0, 0] },
    { hip: [0, 0.3, 0], bend: -0.12, L: [0.07, 2.1, 0.1], R: [-0.07, 2.1, 0.1], fl: [0.36, -0.05, 0.28], fr: [-0.36, -0.05, 0.28], nod: -0.25 },
    { hip: [0, -0.2, 0], bend: 0.2, L: [0.5, 1.5, 0.3], R: [-0.5, 1.5, 0.3], fl: [0.32, 0, 0], fr: [-0.32, 0, 0] },
    { hip: [0.12, -0.05, 0], lean: 0.16, twist: 0.25, L: [0.68, 1.75, 0.05], R: [-0.4, 1.12, 0.2], fl: [0.34, 0, 0], fr: [-0.1, 0, 0], turn: 0.3 },
  ]),
  // Kicks and reaches.
  phrase([
    { hip: [-0.05, 0, 0], lean: -0.12, bend: -0.12, L: [0.6, 1.35, 0.15], R: [-0.6, 1.5, 0.1], fl: [0.12, 0.62, 0.62], fr: [-0.1, 0, 0], nod: -0.1 },
    { hip: [0, -0.14, 0.05], bend: 0.2, L: [0.2, 1.1, 0.4], R: [-0.2, 1.1, 0.4], fl: [0.2, 0.14, 0], fr: [-0.2, -0.12, 0] },
    { hip: [0.16, -0.12, 0], lean: 0.22, twist: 0.5, L: [0.5, 1.02, 0.3], R: [0.1, 2.05, 0.2], fl: [0.42, 0, 0], fr: [-0.16, 0, 0], turn: 0.35 },
    { hip: [0, -0.04, 0], twist: -0.2, L: [0.24, 1.98, 0.16], R: [-0.36, 1.0, 0.1], fl: [0.16, 0, 0], fr: [-0.16, 0, 0] },
  ]),
  // Slow arms for big melodies.
  phrase([
    { hip: [0.1, -0.03, 0], lean: 0.12, L: [0.62, 1.85, 0.1], R: [-0.22, 1.98, 0.14], fl: [0.24, 0, 0], fr: [-0.2, 0, 0], nod: -0.2 },
    { hip: [0.06, -0.06, 0], lean: 0.05, L: [0.66, 1.4, 0.16], R: [-0.1, 1.5, 0.42], fl: [0.24, 0, 0], fr: [-0.2, 0, 0] },
    { hip: [0, -0.1, 0], bend: 0.16, L: [0.3, 1.12, 0.36], R: [-0.3, 1.12, 0.36], fl: [0.22, 0, 0], fr: [-0.22, 0, 0], nod: 0.15 },
    { hip: [0, 0, 0], bend: -0.1, L: [0.3, 2.02, 0.1], R: [-0.3, 2.02, 0.1], fl: [0.18, 0, 0], fr: [-0.18, 0, 0], nod: -0.25 },
  ]),
];

const mixV = (a: V, b: V, k: number, o: V) => {
  o[0] = a[0] + (b[0] - a[0]) * k;
  o[1] = a[1] + (b[1] - a[1]) * k;
  o[2] = a[2] + (b[2] - a[2]) * k;
};
const mixPose = (a: Pose, b: Pose, k: number, o: Pose) => {
  mixV(a.hip, b.hip, k, o.hip);
  mixV(a.L, b.L, k, o.L);
  mixV(a.R, b.R, k, o.R);
  mixV(a.fl, b.fl, k, o.fl);
  mixV(a.fr, b.fr, k, o.fr);
  o.twist = lerp(a.twist, b.twist, k);
  o.lean = lerp(a.lean, b.lean, k);
  o.bend = lerp(a.bend, b.bend, k);
  o.nod = lerp(a.nod, b.nod, k);
  o.turn = lerp(a.turn, b.turn, k);
};

const ARM_A = 0.275;
const ARM_B = 0.29;
const LEG_A = 0.41;
const LEG_B = 0.41;

/** The DJ and a troupe of dancers. Hands and feet go where the choreography says; joints are solved. */
export class Performers {
  readonly group = new THREE.Group();
  /** Follow-spot light on the DJ. */
  readonly key = { value: new THREE.Vector3() };
  /** How much of the troupe is on stage, 0..1. */
  presence = 0;
  readonly djHead = new THREE.Vector3(0, 6.3, -47.6);
  /** Where each dancer's face is, for the camera crew. */
  readonly faces = Array.from({ length: DANCERS }, () => new THREE.Vector3(0, -50, 0));
  private readonly data = new Float32Array(FIG * NB * 3 * 4);
  private readonly tex: THREE.DataTexture;
  private readonly m: THREE.Matrix4[] = Array.from({ length: NB }, () => new THREE.Matrix4());
  private readonly dj = rest();
  private readonly djWant = rest();
  private readonly cur: Pose[] = Array.from({ length: DANCERS }, rest);
  private readonly line = { value: new THREE.Vector4(1, 1, 1, 0) };
  private readonly line2 = { value: new THREE.Vector3(1, 1, 1) };
  private readonly face = { value: new THREE.Vector4(0, 0, 0, 0) };
  /** The follow spots shine from here. */
  private readonly keyAt = { value: new THREE.Vector3(0, 26, 30) };
  private readonly dancers: THREE.Mesh;
  private readonly lift = new Float32Array(DANCERS);
  private readonly sway = Array.from({ length: DANCERS }, () => [0, 0]);
  private readonly tmp = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3(), e: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), r: new THREE.Matrix4(), t: new THREE.Matrix4() };

  constructor() {
    this.tex = new THREE.DataTexture(this.data, NB * 3, FIG, THREE.RGBAFormat, THREE.FloatType);
    const make = (dj: boolean) => {
      const g = new THREE.InstancedBufferGeometry();
      const b = buildPerformer(dj);
      g.index = b.index;
      for (const k of ['position', 'normal', 'aPart']) g.setAttribute(k, b.attributes[k]);
      g.instanceCount = dj ? 1 : DANCERS;
      const mesh = new THREE.Mesh(g, this.material(dj));
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    make(true);
    this.dancers = make(false);
  }

  private material(dj: boolean) {
    return new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      side: THREE.DoubleSide,
      uniforms: {
        ...pick('uLightMap', 'uLmRect', 'uScreenAvg', 'uSrcPos', 'uSrcCol', 'uAmbient', 'uCam', 'uTime', 'uBeat', 'uNoise3'),
        tB: { value: this.tex }, uRow: { value: dj ? 0 : 1 }, uKey: this.key, uKeyAt: this.keyAt, uLine: this.line, uLine2: this.line2, uFace: this.face, uSpec: spectrumUniform,
      },
      vertexShader: /* glsl */ `
        precision highp float; in vec2 aPart; uniform highp sampler2D tB; uniform int uRow;
        out vec3 vP; out vec3 vN; out vec3 vO; out vec3 vB; flat out float vS; flat out float vI; flat out float vPart;
        void main(){
          int b = int(aPart.x+.5)*3, r = gl_InstanceID + uRow; vec4 a0 = texelFetch(tB, ivec2(b,r),0), a1 = texelFetch(tB, ivec2(b+1,r),0), a2 = texelFetch(tB, ivec2(b+2,r),0);
          vec4 p = vec4(position,1.); if(aPart.y > 4.5 && aPart.y < 5.5 && fract(float(r)*.618+.1) > .55) p.xyz = vec3(0.,1.66,0.); vP = vec3(dot(a0,p),dot(a1,p),dot(a2,p)); vN = vec3(dot(a0.xyz,normal),dot(a1.xyz,normal),dot(a2.xyz,normal));
          vO = position; vB = normal; vS = aPart.y; vPart = aPart.x; vI = float(r); gl_Position = projectionMatrix*viewMatrix*vec4(vP,1.);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float; precision highp sampler3D; ${G_COMMON}${G_LIGHT}
        in vec3 vP; in vec3 vN; in vec3 vO; in vec3 vB; flat in float vS; flat in float vI; flat in float vPart; out vec4 o;
        uniform vec3 uCam; uniform sampler3D uNoise3; uniform vec3 uKey; uniform vec3 uKeyAt; uniform vec4 uLine; uniform vec3 uLine2; uniform vec4 uFace; uniform float uSpec[16]; uniform float uTime; uniform float uBeat;
        ${G_FACE}
        float led(float d, float w){ return smoothstep(w, w*.35, abs(d)); }
        void main(){
          vec3 N = normalize(vN); if(!gl_FrontFacing) N = -N; vec3 V = normalize(uCam-vP); vec3 al = vec3(.02,.02,.024), emi = vec3(0.); float gl = 24., sp = .5;
          vec3 q = vO*1. + vI*3.7; float aa = length(vec2(dFdx(vO.y),dFdy(vO.y)));
          if(vS < .5){
            float k = hash11(vI*3.1), shine = 0.; al = mix(vec3(.50,.30,.20), vec3(.13,.065,.04), k); sp = .12;
            if(vPart > .5 && vPart < 1.5) drawFace(al, shine, vO, aa, vec4(hash11(vI*5.3),hash11(vI*7.9),hash11(vI*2.7),hash11(vI*9.1)), .25+.25*sin(uTime*5.+vI*2.), vec3(.02,.014,.01), uTime, false);
            sp += shine;
          }
          else if((vS > 2.5 && vS < 3.5) || (vS > 4.5 && vS < 5.5)){
            float k = hash11(vI*4.7); al = k < .5 ? vec3(.02,.014,.01) : k < .68 ? vec3(.42,.36,.26) : k < .84 ? vec3(.10,.045,.02) : mix(uLine.rgb, uLine2, .5)*.3+.02; sp = .5; gl = 34.;
            // Strands, darker between them and at the roots.
            float st = texture(uNoise3, vec3(q.x*3.1,q.y*.35,q.z*3.1)).r, s2 = texture(uNoise3, vec3(q.x*9.,q.y*.7,q.z*9.)).r; N = normalize(N + (vec3(st,s2,st*s2*2.)-.5)*1.1); al *= .25 + 1.9*st*s2*(1.+smoothstep(1.66,1.76,vO.y));
          }
          else if(vS > 7.5){ al = vec3(.012); sp = 2.6; gl = 90.; }
          else {
            vec3 f = q*vec3(1.7,.75,1.7); float e = .03; float n0 = texture(uNoise3,f).r; vec3 g = vec3(texture(uNoise3,f+vec3(e,0.,0.)).r, texture(uNoise3,f+vec3(0.,e,0.)).r, texture(uNoise3,f+vec3(0.,0.,e)).r)-n0; N = normalize(N-g*2.1);
            if(vI < .5) al = vS > 3.5 ? vec3(.015) : vec3(.075,.075,.085);
            else if(vS > 3.5) al = vO.y < .028 ? vec3(.62) : mix(vec3(.5), vec3(.06), step(.075,vO.y)*step(vO.z,.09));
            else {
              // Dancers wear pale jackets that take on the colour of the lights, with dark yokes and cuffs, over darker trousers.
              al = vec3(.36,.37,.39);
              bool dark = vPart < .5 ? vO.y > 1.452 || vO.y < .978 || (vO.y > 1.345 + .10*abs(vO.x) && vO.z > -.03) : vPart < 5.5 ? vO.y < .902 || (vPart > 2.5 && vPart < 3.5) || vPart > 4.5 && vO.y < .902 : false;
              if(vS > 1.5) al = vec3(.105,.108,.118); else if(dark) al = vec3(.028,.028,.034);
              // Zip, seams and ribbed cuffs.
              if(vPart < .5 && vO.z > .02){ float zip = abs(vO.x); al *= 1.-.55*smoothstep(.0045,.002,zip); if(!dark) al *= 1.-.35*smoothstep(.004,.0,abs(zip-.105)*step(vO.y,1.12)*step(1.02,vO.y)+step(1.12,vO.y)+step(vO.y,1.02)); }
              if((vPart < .5 && vO.y < .978) || (vPart > 1.5 && vPart < 5.5 && vO.y < .902)) al *= .7+.6*step(.5,fract(atan(vB.z,vB.x)*9.));
            }
            // Light piping sewn into the costume.
            vec3 b = normalize(vB); float w = 0.; float sd = vPart > 6.5 ? (vPart < 8.5 ? 1. : -1.) : (vPart < 3.5 ? 1. : -1.);
            if(vPart > 1.5 && vPart < 5.5) w = led(b.z-.05, .20)*step(.3, b.x*sd);
            else if(vPart > 6.5) w = led(b.z, .15)*step(.3, b.x*sd)*step(.1,vO.y);
            else if(vPart < .5 && vI < .5){ float ch = abs(abs(vO.x)*.75 + 1.18 - vO.y); w = led(ch,.011)*step(vO.y,1.40) + led(vO.y-1.466,.009); w += led(vO.y - .986, .008); }
            else if(vPart < .5) w = led(vO.y-1.345-.10*abs(vO.x), .008)*step(-.03,vO.z) + led(vO.y-.986, .007);
            float run = .65 + .35*sin(vO.y*14. - uBeat*TAU + vI);
            emi = mix(uLine.rgb, uLine2, step(.5, fract(vI*.5)))*uLine.w*w*run*(vI < .5 ? 1.6 : 6.);
          }
          vec3 K = normalize(uKeyAt-vP);
          vec3 E = uAmbient*(1.+.3*N.y) + fromSources(vP, N, .25) + fromAbove(vP)*.22*(.4+.6*max(N.y,0.));
          E += (vI < .5 ? uKey*1.7 + luma(uLine.rgb)*.12 : uKey*.6 + uLine.rgb*.30*uLine.w + luma(uLine.rgb)*.25 + srcCol(5)*.16)*max(dot(N,K)+.2,0.)/1.2;
          vec3 c = al*E*1.35 + specSources(vP,N,V,gl)*sp*(.2+al) + emi;
          float rim = pow(1.-max(dot(N,V),0.),3.); c += (srcCol(0)*.05+srcCol(5)*.09)*rim*(.05+al);
          if(vS > 7.5){
            vec3 d = normalize((vO-vec3(0.,1.655,.008))/vec3(.112,.142,.13)); vec2 u = vec2(atan(d.x,d.z)/1.12, (asin(clamp(d.y,-1.,1.))-.06)/.36);
            float inside = smoothstep(1.02,.98,length(vec2(pow(abs(u.x),3.), pow(abs(u.y),3.)))); 
            if(d.z > 0. && inside > 0.){
              vec2 px = vec2(46.,17.); vec2 id = floor((u*.5+.5)*px), f = fract((u*.5+.5)*px)-.5; vec2 p = (id+.5)/px*2.-1.; float on = 0.; vec3 k = uLine.rgb; float m = uFace.x;
              if(m < .5){ float bl = uFace.y; vec2 e = vec2(abs(p.x)-.45, p.y-.05); on = step(abs(e.x), .17)*step(abs(e.y), .62*bl+.06)*step(length(max(abs(e)-vec2(.08,.5*bl),0.)), .13); }
              else if(m < 1.5){ int i = int(clamp(abs(p.x)*13.,0.,15.)); on = step(abs(p.y), uSpec[i]*.95); k = mix(uLine.rgb,uLine2,abs(p.y)); }
              else if(m < 2.5){ vec2 e = vec2((abs(p.x)-.45)*3.4, p.y*1.25+.1); e *= 1.15-.18*uFace.y; float a = e.x*e.x+e.y*e.y-.55; on = step(a*a*a - e.x*e.x*e.y*e.y*e.y*1.6, 0.); k = vec3(1.,.12,.25); }
              else if(m < 3.5){ on = step(p.x*.5+.5, uFace.z)*step(abs(p.y),.55); k = mix(uLine2, vec3(1.), .5); on = max(on, step(.55,abs(p.y))*step(abs(p.y),.7)); }
              else { vec2 e = abs(vec2(abs(p.x)-.45, p.y*.6)); on = step(abs(e.x-e.y), .085)*step(max(e.x,e.y), .36); k = mix(uLine.rgb, vec3(1.), .35*uFace.y); }
              float dotm = smoothstep(.5,.28,max(abs(f.x),abs(f.y))); c = mix(c*.35, vec3(0.), .5*inside) + k*on*dotm*inside*3.2 + uLine.rgb*.02*inside;
            } else c += uLine.rgb*uLine.w*.5*led(length(vec2(pow(abs(u.x),3.), pow(abs(u.y),3.)))-1.12,.05)*step(0.,d.z);
          }
          o = vec4(c,1.);
        }`,
    });
  }

  /** Two bones reaching for a point. Returns nothing; writes the two matrices. */
  private limb(J: THREE.Vector3, T: THREE.Vector3, pole: THREE.Vector3, a: number, b: number, bindA: V, bindB: V, ia: number, ib: number, sign: number) {
    const { c: dir, d: perp, e: E, x, y, z } = this.tmp;
    dir.subVectors(T, J);
    const D = Math.min(a + b - 0.004, Math.max(0.09, dir.length()));
    dir.normalize();
    perp.copy(pole).addScaledVector(dir, -pole.dot(dir));
    if (perp.lengthSq() < 1e-6) perp.set(0.01, 0, 1);
    perp.normalize();
    const ca = Math.min(1, Math.max(-1, (a * a + D * D - b * b) / (2 * a * D)));
    E.copy(J).addScaledVector(dir, a * ca).addScaledVector(perp, a * Math.sqrt(1 - ca * ca));
    const set = (from: THREE.Vector3, to: THREE.Vector3, bind: V, i: number) => {
      y.subVectors(from, to).normalize();
      z.copy(perp).multiplyScalar(sign).addScaledVector(y, -sign * perp.dot(y)).normalize();
      x.crossVectors(y, z);
      const m = this.m[i];
      m.makeBasis(x, y, z);
      const e = m.elements;
      e[12] = from.x - (e[0] * bind[0] + e[4] * bind[1] + e[8] * bind[2]);
      e[13] = from.y - (e[1] * bind[0] + e[5] * bind[1] + e[9] * bind[2]);
      e[14] = from.z - (e[2] * bind[0] + e[6] * bind[1] + e[10] * bind[2]);
    };
    const W = this.tmp.b.copy(J).addScaledVector(dir, D);
    set(J, E, bindA, ia);
    set(E, W, bindB, ib);
  }

  private solve(row: number, p: Pose, wx: number, wy: number, wz: number, yaw: number, scale: number) {
    const { a, r, t } = this.tmp;
    const m = this.m;
    const hipY = 0.93 + p.hip[1];
    // Hips and spine.
    m[BONES.hips].makeTranslation(p.hip[0], hipY - 0.94, p.hip[2]).multiply(r.makeTranslation(0, 0.94, 0)).multiply(r.makeRotationY(p.twist * 0.35)).multiply(r.makeTranslation(0, -0.94, 0));
    const T = m[BONES.torso];
    T.makeTranslation(p.hip[0], hipY + 0.04, p.hip[2]).multiply(r.makeRotationY(p.twist)).multiply(r.makeRotationZ(-p.lean)).multiply(r.makeRotationX(p.bend)).multiply(r.makeTranslation(0, -0.97, 0));
    const H = m[BONES.head];
    H.copy(T).multiply(r.makeTranslation(0, 1.49, -0.008)).multiply(r.makeRotationY(p.turn - p.twist * 0.7)).multiply(r.makeRotationX(p.nod - p.bend * 0.7)).multiply(r.makeTranslation(0, -1.49, 0.008));
    const J = new THREE.Vector3();
    const pole = new THREE.Vector3();
    for (const sd of [1, -1]) {
      const h = sd > 0 ? p.L : p.R;
      J.set(sd * 0.2, 1.395, 0).applyMatrix4(T);
      a.set(h[0] + p.hip[0], h[1] + p.hip[1] * 0.9, h[2] + p.hip[2]);
      // Elbows fall out and back when hands are low, out and slightly forward when they are high.
      const up = sat((h[1] - 1.3) * 1.6);
      pole.set(sd * (0.55 + 0.5 * up), -0.75 + 0.35 * up, -0.7 + 0.75 * up);
      this.limb(J, a, pole, ARM_A, ARM_B, [sd * 0.205, 1.4, 0], [sd * 0.205, 1.125, 0], sd > 0 ? BONES.armL : BONES.armR, sd > 0 ? BONES.foreL : BONES.foreR, -1);
      const f = sd > 0 ? p.fl : p.fr;
      J.set(sd * 0.088, 0.9, 0).applyMatrix4(m[BONES.hips]);
      a.set(f[0], 0.085 + f[2], f[1]);
      pole.set(sd * 0.22 + (f[0] - sd * 0.12) * 0.5, 0, 1);
      this.limb(J, a, pole, LEG_A, LEG_B, [sd * 0.09, 0.9, 0], [sd * 0.09, 0.49, 0], sd > 0 ? BONES.thighL : BONES.thighR, sd > 0 ? BONES.shinL : BONES.shinR, 1);
    }
    t.makeTranslation(wx, wy, wz).multiply(r.makeRotationY(yaw)).multiply(r.makeScale(scale, scale, scale));
    for (let i = 0; i < NB; i++) {
      const e = r.multiplyMatrices(t, m[i]).elements;
      const o = (row * NB + i) * 12 + 0;
      this.data[o] = e[0]; this.data[o + 1] = e[4]; this.data[o + 2] = e[8]; this.data[o + 3] = e[12];
      this.data[o + 4] = e[1]; this.data[o + 5] = e[5]; this.data[o + 6] = e[9]; this.data[o + 7] = e[13];
      this.data[o + 8] = e[2]; this.data[o + 9] = e[6]; this.data[o + 10] = e[10]; this.data[o + 11] = e[14];
      if (row === 0 && i === BONES.head) this.djHead.set(0, 1.66, 0).applyMatrix4(r);
    }
  }

  /** Take up places on the current stage. */
  enter() {
    const [x, y, z] = site.dj.at;
    this.djHead.set(x, y + 1.66 * site.dj.scale, z + 0.1);
    this.keyAt.value.set(...site.dj.key);
    this.presence = 0;
    this.lift.fill(0);
    (this.dancers.geometry as THREE.InstancedBufferGeometry).instanceCount = site.dancers.n;
    this.faces.length = site.dancers.n;
    for (let i = 0; i < site.dancers.n; i++) this.faces[i] ??= new THREE.Vector3(0, -50, 0);
  }

  update(sig: Signals, run: Runner, dt: number, time: number) {
    const cue = run.cue;
    const b = run.beat;
    const live = sig.playing && cue !== null;
    const spb = live ? sig.spb : 0.6;
    const kind = cue?.kind;
    const peak = kind === 'drop' || kind === 'chorus';
    const soft = run.style === 'ballad' || run.style === 'ambient';
    // Dance at a human speed: half time for fast songs.
    const pace = spb < 0.4 ? 0.5 : 1;
    const c = run.pal.c;
    const lineLv = (live ? 1.1 + 1.6 * sig.kick : 0.9) * run.master;
    this.line.value.set(c[0][0], c[0][1], c[0][2], lineLv);
    this.line2.value.set(c[1][0], c[1][1], c[1][2]);

    // ------------------------------------------------------------ the DJ
    const w = this.djWant;
    const x = fract(b);
    const hit = Math.exp(-x * 3.4);
    const ph = cue ? Math.floor((b - cue.beat) / 8) : 0;
    const pickOne = hash1((cue?.visual ?? 0) * 0.73 + ph * 3.1);
    const twist = Math.sin(b * Math.PI * 0.5) * 0.12;
    w.hip[0] = Math.sin(b * Math.PI * 0.5) * 0.05;
    w.hip[1] = -0.035 * hit - 0.02;
    w.hip[2] = 0;
    w.twist = twist;
    w.lean = Math.sin(b * Math.PI * 0.5) * 0.05;
    w.bend = 0.12;
    w.nod = 0.12 + 0.2 * hit * (live ? 1 : 0.2);
    w.turn = Math.sin(b * 0.19) * 0.25;
    w.fl = [0.2, 0.05, 0];
    w.fr = [-0.2, -0.05, 0];
    const mixL: V = [0.24 + 0.03 * Math.sin(b * 1.7), 0.95 + 0.015 * Math.sin(b * 3.1), 0.55 + 0.04 * Math.cos(b * 0.9)];
    const mixR: V = [-0.22 + 0.05 * Math.sin(b * 1.1 + 1), 0.95 + 0.015 * Math.cos(b * 2.7), 0.55 + 0.05 * Math.sin(b * 0.7)];
    let l: V = mixL;
    let r: V = mixR;
    let rate = 11;
    if (live && cue) {
      if (peak && sig.energy > 0.45) {
        const jump = 4 * fract(x + 0.02) * (1 - fract(x + 0.02));
        if (pickOne < 0.3) {
          // Both hands up, jumping.
          l = [0.42, 1.95 + 0.1 * hit, 0.12];
          r = [-0.42, 1.95 + 0.1 * hit, 0.12];
          w.hip[1] = spb > 0.4 ? 0.2 * jump - 0.03 : -0.05 * hit;
          if (spb > 0.4) {
            w.fl = [0.2, 0.05, 0.2 * jump];
            w.fr = [-0.2, -0.05, 0.2 * jump];
          }
          w.nod = -0.12;
        } else if (pickOne < 0.62) {
          // One fist in the air.
          r = [-0.24, 1.72 + 0.34 * (1 - hit), 0.26];
          w.nod = 0.05 + 0.12 * hit;
        } else if (pickOne < 0.82) {
          const k = Math.pow(0.5 + 0.5 * Math.cos(x * TAU), 2.2);
          l = [0.42 - 0.35 * k, 2.0, 0.18];
          r = [-0.42 + 0.35 * k, 2.0, 0.18];
          w.nod = -0.1;
          rate = 22;
        } else r = [-0.34 + 0.2 * Math.sin(b * 0.8), 1.56 + 0.06 * hit, 0.6];
      } else if (kind === 'build') {
        // Riding the filter with one hand while the other climbs.
        const p = run.screen.p;
        r = [-0.3 - 0.08 * p, 1.0 + 1.06 * smooth(0.1, 1, p), 0.5 - 0.32 * p];
        w.bend = 0.2 - 0.25 * p;
      } else if (kind === 'break' || kind === 'bridge' || kind === 'intro' || kind === 'outro') {
        if (pickOne < 0.4) {
          const s = Math.sin(b * Math.PI * 0.25);
          r = [-0.3 + 0.24 * s, 1.98, 0.16];
          if (pickOne < 0.18) l = [0.3 + 0.24 * s, 1.98, 0.16];
          rate = 6;
        } else if (pickOne < 0.7) r = [-0.15, 1.68, 0.03];
      } else if (pickOne < 0.35) r = [-0.15, 1.68, 0.03];
      else if (pickOne < 0.6) r = [-0.26, 1.62 + 0.26 * (1 - hit), 0.32];
    }
    w.L = l;
    w.R = r;
    const D = this.dj;
    const k = 1 - Math.exp(-dt * rate);
    const kh = 1 - Math.exp(-dt * 26);
    for (let i = 0; i < 3; i++) {
      D.L[i] += (w.L[i] - D.L[i]) * k;
      D.R[i] += (w.R[i] - D.R[i]) * k;
      D.hip[i] += (w.hip[i] - D.hip[i]) * kh;
      D.fl[i] += (w.fl[i] - D.fl[i]) * kh;
      D.fr[i] += (w.fr[i] - D.fr[i]) * kh;
    }
    for (const q of ['twist', 'lean', 'bend', 'nod', 'turn'] as const) D[q] += (w[q] - D[q]) * kh;
    const [djx, djy, djz] = site.dj.at;
    this.solve(0, D, djx, djy, djz, 0, site.dj.scale);
    const f = this.face.value;
    const blink = fract(time * 0.23) > 0.965 ? 0.05 : 1 - 0.45 * (live ? sig.kick : 0);
    f.x = !live ? 0 : kind === 'build' ? 3 : peak ? (pickOne > 0.75 ? 4 : 1) : (kind === 'break' || kind === 'bridge') && pickOne > 0.45 ? 2 : 0;
    f.y = f.x === 0 ? blink : live ? sig.kick : 0;
    f.z = run.screen.p;

    // ------------------------------------------------------------ dancers
    const next = run.next;
    const rem = cue ? (cue.end - sig.t) / spb : 99;
    const wants = (q: typeof cue) => !!q && !soft && (q.kind === 'drop' || q.kind === 'chorus') && q.energy > 0.42;
    const N = site.dancers.n;
    const on = live && N > 0 && (wants(cue) || (wants(next) && rem < 0.35));
    this.presence = damp(this.presence, on ? 1 : 0, on ? 9 : 1.6, dt);
    if (this.presence < 0.004) {
      this.dancers.visible = false;
    } else {
      this.dancers.visible = true;
      const R = ROUTINES[Math.floor(hash1((cue?.visual ?? 0) * 0.37 + (cue?.section ?? 0)) * (soft ? 1 : ROUTINES.length)) % ROUTINES.length];
      const cb = (cue ? b - cue.beat : b) * pace;
      const canon = hash1((cue?.visual ?? 0) * 1.91) < 0.3;
      const drop = site.dancers.drop;
      for (let i = 0; i < N; i++) {
        const u = N > 1 ? (i - (N - 1) / 2) / ((N - 1) / 2) : 0;
        const bb = cb - (canon ? Math.abs(u) * 1.5 : 0) + 64;
        const n = Math.floor(bb);
        const q = fract(bb) + (hash1(i * 5.3) - 0.5) * 0.05;
        const A = R[(n - 1) & 7];
        const B = R[n & 7];
        const e = smooth(0, 0.44, q);
        const o = this.cur[i];
        // A little overshoot makes the hits land.
        mixPose(A, B, e + 0.1 * Math.sin(Math.min(1, q * 1.7) * Math.PI) * e, o);
        if ((i & 1) === 1 && !canon) {
          const s = full(mirror(o));
          mixPose(s, s, 0, o);
        }
        this.lift[i] = on ? damp(this.lift[i], 1, 8 - 2 * Math.abs(u), dt) : damp(this.lift[i], 0, 1.5, dt);
        const [px, py, pz] = site.dancers.at(i, N);
        const y = py - drop * (1 - this.lift[i]) + (on && this.lift[i] < 0.98 ? 0.25 * Math.sin(this.lift[i] * Math.PI) : 0);
        const scale = 0.98 + 0.1 * hash1(i * 7.1);
        this.solve(i + 1, o, px, y, pz, -u * 0.22, scale);
        // Rides the lift, but averages the steps, so that the picture floats instead of jerking.
        const S = this.sway[i];
        const near = 1 - Math.exp(-dt * 3);
        S[0] += (o.hip[0] - S[0]) * near;
        S[1] += (o.hip[1] - S[1]) * near;
        this.faces[i].set(px + S[0], y + (1.62 + S[1] * 0.8) * scale, pz);
      }
    }
    this.tex.needsUpdate = true;
  }
}
