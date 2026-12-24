import * as THREE from 'three';
import type { CrowdPlan } from './site';
import { buildPerson, G_FACE, G_POSE } from './person';
import { pick } from '../render/shared';
import { G_COMMON, G_LIGHT } from '../render/glsl';
import { Rng } from '../core/math';

interface Cell {
  mesh: THREE.Mesh;
  geos: (THREE.InstancedBufferGeometry | null)[];
  pos: THREE.InstancedBufferAttribute;
  rnd: THREE.InstancedBufferAttribute;
  /** Drawn, fitting in, and really there. */
  count: number;
  full: number;
  here: number;
  cx: number;
  cy: number;
  cz: number;
  r: number;
  floor: boolean;
}

export const crowdUniforms = {
  uMoodA: { value: new THREE.Vector4(0.6, 0.2, 0, 0) },
  uMoodB: { value: new THREE.Vector4(0, 0, 0.05, 0.3) },
  /** mode, speed, density, level */
  uWrist: { value: new THREE.Vector4(0, 0.5, 1, 0) },
  uWristA: { value: new THREE.Vector3(1, 1, 1) },
  uWristB: { value: new THREE.Vector3(1, 1, 1) },
  /** Share of people holding up a phone torch, and its brightness. */
  uTorch: { value: new THREE.Vector2(0, 1) },
  /** Where the stage light comes from: half width, height, z. Then half width, height, gain and falloff of the glow behind heads. */
  uFront: { value: new THREE.Vector3(34, 25, -47) },
  uBack: { value: new THREE.Vector4(30, 20, 190, 260) },
  /** Centre of the wristband patterns (x, z), scale, height of the top row. */
  uWristC: { value: new THREE.Vector4(0, -40, 1, 52) },
};
export const WRIST_MODE = { off: 0, solid: 1, rings: 2, sparkle: 3, sweep: 4, blocks: 5, pulse: 6, rainbow: 7, spectrum: 8, split: 9 } as const;

const G_STAGE = 'uniform vec3 uFront; uniform vec4 uBack;';
const PEOPLE = /* glsl */ `
${G_STAGE}
vec3 topColor(vec4 R){
  float r = fract(R.x*17.31+R.z*3.7), k = fract(R.y*29.17);
  if(r < .44) return mix(vec3(.012), vec3(.05), k);
  if(r < .60) return mix(vec3(.35), vec3(.62), k);
  if(r < .70) return vec3(.05,.075,.16)*(.6+k);
  if(r < .78) return vec3(.36,.03,.03)*(.6+.8*k);
  if(r < .85) return vec3(.05,.17,.24)*(.6+.8*k);
  if(r < .92) return vec3(.42,.27,.05)*(.5+.8*k);
  return vec3(.33,.07,.22)*(.6+.8*k);
}
vec3 skinColor(vec4 R){ float k = fract(R.w*11.73+R.y); return mix(vec3(.53,.31,.21), vec3(.09,.045,.028), k*k); }
vec3 hairColor(vec4 R){ float k = fract(R.z*23.7+R.x); return k < .7 ? vec3(.018,.012,.009)*(1.+k) : mix(vec3(.16,.08,.035), vec3(.36,.25,.12), (k-.7)*3.3); }
/** How far a mouth is open: more people sing along the louder it gets. */
float singing(vec4 R){
  float e = uMoodB.w, on = smoothstep(.0,.12, .10+.85*e - fract(R.x*7.7+R.z*3.1));
  float s = sin(uTime*(6.+4.*R.y)+R.w*40.)*.5 + sin(uTime*(3.1+2.*R.z)+R.x*17.)*.5;
  return on*clamp(.35+.45*e+.55*s, 0., 1.);
}
vec3 slotColor(float slot, vec4 R){
  if(slot < .5) return skinColor(R);
  if(slot < 1.5) return topColor(R);
  if(slot < 2.5) return mix(vec3(.018,.022,.035), vec3(.03), R.z);
  if(slot < 3.5) return hairStyle(R) > 1.5 && hairStyle(R) < 2.5 ? topColor(R.yzwx)*.8 : hairColor(R);
  if(slot < 4.5) return vec3(.12);
  if(slot < 5.5) return hairColor(R);
  if(slot < 6.5) return topColor(R.yzwx)*.6;
  // Bare arms in summer, long sleeves on some.
  return fract(R.x*9.7+R.w*3.3) < .24 ? topColor(R)*.95 : skinColor(R);
}
vec3 crowdLight(vec3 P, vec3 N){
  vec3 E = uAmbient*1.1 + fromSources(P, N, .22);
  vec3 L = normalize(vec3(clamp(P.x,-uFront.x,uFront.x), uFront.yz) - P);
  float nl = max((dot(N,L)+.3)/1.3, 0.);
  return E*1.5 + fromAbove(P)*(.22 + 2.6*nl*nl);
}
/** Stage light catching hair and shoulders from behind when you look towards the show. */
vec3 backLight(vec3 P, vec3 N, vec3 V){
  float b = max(dot(-V, normalize(vec3(clamp(P.x,-uBack.x,uBack.x), uBack.y, uFront.z) - P)), 0.);
  return (srcCol(5) + srcCol(0)*.35 + uSrcCol[6]*.8 + uSrcCol[7])*b*b*(.4+.6*max(N.y,0.))*uBack.z/(dot(P.xz-vec2(0.,uFront.z+1.),P.xz-vec2(0.,uFront.z+1.)) + uBack.w);
}`;

/** Nobody stands where the camera is: an arm across the lens is only a shapeless blob. */
const G_ROOM = /* glsl */ `
bool inTheWay(vec3 p){ vec3 d = cameraPosition - p; return dot(d.xz,d.xz) < 1.1 && d.y > -.5 && d.y < 3.2; }
`;

const vert = (lod: number) => /* glsl */ `
precision highp float;
${lod < 2 ? 'out vec3 vO; flat out float vS; flat out vec4 vR; flat out vec3 vH; flat out float vM;' : ''}${lod === 0 ? 'out vec3 vT;' : ''}
in vec2 aPart; in vec4 iP; in vec4 iR; uniform vec3 uCam;
${G_COMMON}${G_LIGHT}${G_POSE}${PEOPLE}${G_ROOM}
out vec3 vP; out vec3 vN; flat out vec3 vC; out float vAo;
void main(){
  vec3 p = position, n = normal;
  Pose q = crowdPose(iR);
  ${lod < 2 ? 'groom(p, aPart.y, hairStyle(iR));' : ''}
  ${lod < 2 ? 'vO = p; vS = aPart.y; vR = iR; vH = hairColor(iR); vM = singing(iR);' : ''}
  ${lod === 0 ? 'vec3 tq = vec3(0.,0.,0.), tn = vec3(0.,1.,0.); bend(tq, tn, aPart.x, q); vT = rY(tn, iP.w);' : ''}
  bend(p, n, aPart.x, q);
  float s = .93 + .15*fract(iR.x*13.7+iR.w*5.1);
  p = rY(p*s, iP.w); n = rY(n, iP.w);
  vec3 w = p + iP.xyz;
  vP = w; vN = n;
  vec3 col = slotColor(aPart.y, iR);
  // Bodies packed together shade each other below the shoulders.
  float ao = .16 + .84*smoothstep(.75, 1.55, position.y - (aPart.x > 1.5 && aPart.x < 5.5 ? -.5 : 0.));
  vAo = ao;
  ${lod >= 2 ? 'vec3 nn = normalize(n); vC = (col*crowdLight(w, nn) + (.012+.22*col)*backLight(w, nn, normalize(uCam-w)))*ao;' : 'vC = col;'}
  gl_Position = inTheWay(iP.xyz) ? vec4(2.,2.,2.,1.) : projectionMatrix*viewMatrix*vec4(w, 1.);
}`;

const frag = (lod: number) => /* glsl */ `
precision highp float; precision highp sampler3D;
${G_COMMON}${G_LIGHT}${G_STAGE}
${lod < 2 ? `in vec3 vO; flat in float vS; flat in vec4 vR; flat in vec3 vH; flat in float vM; uniform float uTime;${G_FACE}` : ''}
${lod === 0 ? 'in vec3 vT; uniform sampler3D uNoise3;' : ''}
vec3 crowdLight(vec3 P, vec3 N){
  vec3 E = uAmbient*1.1 + fromSources(P, N, .22);
  vec3 L = normalize(vec3(clamp(P.x,-uFront.x,uFront.x), uFront.yz) - P);
  float nl = max((dot(N,L)+.3)/1.3, 0.);
  return E*1.5 + fromAbove(P)*(.22 + 2.6*nl*nl);
}
vec3 backLight(vec3 P, vec3 N, vec3 V){
  float b = max(dot(-V, normalize(vec3(clamp(P.x,-uBack.x,uBack.x), uBack.y, uFront.z) - P)), 0.);
  return (srcCol(5) + srcCol(0)*.35 + uSrcCol[6]*.8 + uSrcCol[7])*b*b*(.4+.6*max(N.y,0.))*uBack.z/(dot(P.xz-vec2(0.,uFront.z+1.),P.xz-vec2(0.,uFront.z+1.)) + uBack.w);
}
in vec3 vP; in vec3 vN; flat in vec3 vC; in float vAo; out vec4 o;
uniform vec3 uCam;
void main(){
  ${
    lod >= 2
      ? 'o = vec4(vC, 1.);'
      : lod === 1
        ? `vec3 N = normalize(vN); vec3 V = normalize(uCam-vP); vec3 al = vC; float aa = length(vec2(dFdx(vO.y),dFdy(vO.y))), shine = 0.;
  if(vS < .5) drawFace(al, shine, vO, aa, vR, vM, vH, uTime, fract(vR.y*5.31+vR.z*9.17) >= .52);
  vec3 c = al*crowdLight(vP, N);
  // Backlight wrapping around hair and shoulders.
  float rim = pow(1.-max(dot(N,V),0.), 3.);
  c += (.03+.35*al)*rim*fromSources(vP + N*.4, normalize(N*.4 - V), 0.)*.8 + (.02+.3*al)*rim*backLight(vP, N, V)*2.2;
  o = vec4(c*vAo, 1.);`
        : `vec3 N = normalize(vN); vec3 V = normalize(uCam-vP); vec3 al = vC; float ao = vAo; vec3 q = vO + vR.xyz*7.; float rimK = 1., aa = length(vec2(dFdx(vO.y),dFdy(vO.y))), shine = 0.;
  bool cloth = (vS > .5 && vS < 1.5) || (vS > 1.5 && vS < 2.5), hair = (vS > 2.5 && vS < 3.5) || (vS > 4.5 && vS < 5.5), cap = hair && fract(vR.y*5.31+vR.z*9.17) >= .52 && fract(vR.y*5.31+vR.z*9.17) < .62 && vS < 3.5;
  if(cap) cloth = true;
  if(cloth){
    // Folds: tilt the surface along the slope of a smooth noise.
    vec3 f = q*vec3(1.15,.62,1.15); float e = .035; float n0 = texture(uNoise3, f).r;
    vec3 g = vec3(texture(uNoise3, f+vec3(e,0.,0.)).r, texture(uNoise3, f+vec3(0.,e,0.)).r, texture(uNoise3, f+vec3(0.,0.,e)).r) - n0;
    N = normalize(N - g*(cap ? 1.2 : 4.2)); al *= .82 + .36*n0; rimK = .55;
    if(vS < 1.5 && !cap){
      float k = fract(vR.x*31.7+vR.y*11.3); bool dark = dot(vC, vec3(1.)) < .3;
      // Tour shirts: a band name and the list of dates.
      if(k < .5 && vO.z < -.05 && abs(vO.x) < .105){
        float ink = 0.; float y = (1.365-vO.y);
        if(y > 0. && y < .055) ink = step(.28, hash21(vec2(floor(vO.x*62.+vR.z*50.), 3.)))*step(.004,abs(fract(vO.x*62.+vR.z*50.)-.5)*.02)*step(abs(vO.x),.088);
        else if(k < .34 && y > .075 && y < .30){ float r = floor(y*78.); float w = .035 + .05*hash21(vec2(r, vR.x*90.)); ink = step(.42, fract(y*78.))*step(abs(vO.x), w)*step(.22, hash21(vec2(floor(vO.x*190.), r))); }
        al = mix(al, dark ? vec3(.62) : vec3(.05), ink*.85);
      }
    }
  } else if(hair){
    float st = texture(uNoise3, vec3(q.x*2.6, q.y*.22, q.z*2.6)).r; float s2 = texture(uNoise3, vec3(q.x*7.5, q.y*.4, q.z*7.5)).r;
    N = normalize(N + (vec3(st,s2,st*s2*2.)-.5)*.9); al *= .45 + 1.1*st*s2*2.2; 
  } else {
    al *= 1. + .12*(texture(uNoise3, q*3.).r-.5); rimK = .8;
    if(vS < .5) drawFace(al, shine, vO, aa, vR, vM, vH, uTime, fract(vR.y*5.31+vR.z*9.17) >= .52);
  }
  vec3 c = al*crowdLight(vP, N);
  float rim = pow(1.-max(dot(N,V),0.), 3.);
  vec3 back = backLight(vP, N, V);
  c += (.03+.35*al)*rim*fromSources(vP + N*.4, normalize(N*.4 - V), 0.)*.8*rimK + (.02+.3*al)*rim*back*2.2*rimK;
  if(hair && !cap){ vec3 T = normalize(vT); vec3 H = normalize(normalize(vec3(0.,uFront.y-1.,uFront.z+1.)-vP)+V); float th = dot(T,H); c += (al*.5+.02)*pow(max(1.-th*th,0.), 22.)*back*1.6; }
  if(shine > .01){ vec3 K = normalize(vec3(clamp(vP.x,-uBack.x,uBack.x),uBack.y*.8,uFront.z)-vP); c += back*(shine*pow(max(dot(N,normalize(K+V)),0.), 60.)*1.2); }
  o = vec4(c*ao, 1.);`
  }
}`;

let people: { base: THREE.BufferGeometry[]; mats: THREE.ShaderMaterial[] } | null = null;
/** Four levels of detail of one person, shared by every venue. */
const cast = () =>
  (people ??= {
    base: [buildPerson(0), buildPerson(1), buildPerson(2), buildPerson(3)],
    mats: [0, 1, 2, 3].map(
      (l) =>
        new THREE.ShaderMaterial({
          glslVersion: THREE.GLSL3,
          side: l === 3 || l === 0 ? THREE.DoubleSide : THREE.FrontSide,
          uniforms: {
            ...pick('uLightMap', 'uLmRect', 'uScreenAvg', 'uSrcPos', 'uSrcCol', 'uAmbient', 'uCam', 'uTime', 'uBeat', 'uNoise3'),
            ...crowdUniforms,
          },
          vertexShader: vert(l),
          fragmentShader: frag(l),
        }),
    ),
  });

export class Crowd {
  readonly group = new THREE.Group();
  /** Glowing things people hold: wristbands and torches. Drawn additively. */
  readonly lights: THREE.Points;
  readonly phones: THREE.Mesh;
  /** How many people fit. */
  readonly total: number;
  /** How many came. */
  here: number;
  private readonly cells: Cell[] = [];
  private readonly mats: THREE.ShaderMaterial[];
  private density = 1;
  private lodScale = 1;

  constructor(private readonly plan: CrowdPlan) {
    const { base, mats } = cast();
    this.mats = mats;

    const rng = new Rng(4242);
    const buckets = new Map<string, { p: number[]; r: number[]; floor: boolean }>();
    let total = 0;
    plan.fill((key, floor, x, y, z, yaw) => {
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { p: [], r: [], floor }));
      b.p.push(x, y, z, yaw);
      b.r.push(rng.next(), rng.next(), rng.next(), rng.next());
      total++;
    }, rng);
    this.total = this.here = total;

    for (const [, b] of buckets) {
      const n = b.p.length / 4;
      // Shuffle so that trimming the count for speed thins the crowd evenly.
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        for (let k = 0; k < 4; k++) {
          [b.p[i * 4 + k], b.p[j * 4 + k]] = [b.p[j * 4 + k], b.p[i * 4 + k]];
        }
      }
      const pos = new THREE.InstancedBufferAttribute(new Float32Array(b.p), 4);
      const rnd = new THREE.InstancedBufferAttribute(new Float32Array(b.r), 4);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let i = 0; i < n; i++) {
        x0 = Math.min(x0, b.p[i * 4]); x1 = Math.max(x1, b.p[i * 4]);
        y0 = Math.min(y0, b.p[i * 4 + 1]); y1 = Math.max(y1, b.p[i * 4 + 1]);
        z0 = Math.min(z0, b.p[i * 4 + 2]); z1 = Math.max(z1, b.p[i * 4 + 2]);
      }
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + 1, cz = (z0 + z1) / 2;
      const r = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 1.6;
      const geos: (THREE.InstancedBufferGeometry | null)[] = base.map((g) => {
        const ig = new THREE.InstancedBufferGeometry();
        ig.index = g.index;
        ig.setAttribute('position', g.attributes.position);
        ig.setAttribute('normal', g.attributes.normal);
        ig.setAttribute('aPart', g.attributes.aPart);
        ig.setAttribute('iP', pos);
        ig.setAttribute('iR', rnd);
        ig.instanceCount = n;
        ig.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), r);
        return ig;
      });
      const mesh = new THREE.Mesh(geos[3]!, this.mats[3]);
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.cells.push({ mesh, geos, pos, rnd, count: n, full: n, here: n, cx, cy, cz, r, floor: b.floor });
    }

    this.lights = this.makeLights();
    this.phones = this.makePhones();
    this.relight();
    this.group.add(this.phones);
  }

  /** The stage light of this venue is what people are lit by from now on. */
  enter() {
    const { front, back, wrist } = this.plan;
    crowdUniforms.uFront.value.set(...front);
    crowdUniforms.uBack.value.set(...back);
    crowdUniforms.uWristC.value.set(...wrist);
  }

  /** Let in only a share of the people: they fill up from the front. `quick` leaves out their lights. */
  admit(share: number, quick = false) {
    const [, , z0] = this.plan.front;
    const want = Math.round(Math.min(1, Math.max(0, share)) * this.total);
    const far = Math.max(...this.cells.map((c) => Math.hypot(c.cx, c.cz - z0) + c.cy));
    const soft = far * 0.35;
    const at = (c: Cell, d: number) => Math.min(1, Math.max(0, (d - Math.hypot(c.cx, c.cz - z0) - c.cy) / soft + 0.5));
    let lo = -soft;
    let hi = far + soft;
    for (let i = 0; i < 24; i++) {
      const d = (lo + hi) / 2;
      let sum = 0;
      for (const c of this.cells) sum += c.full * at(c, d);
      if (sum < want) lo = d;
      else hi = d;
    }
    let sum = 0;
    for (const c of this.cells) {
      c.here = share >= 0.999 ? c.full : Math.round(c.full * at(c, hi));
      sum += c.here;
    }
    this.here = sum;
    this.setQuality(this.density, this.lodScale);
    if (!quick) this.relight();
  }

  /** @param density share of the crowd to draw, @param lod bigger keeps detail further away. */
  setQuality(density: number, lod: number) {
    this.density = density;
    this.lodScale = lod;
    for (const c of this.cells) {
      c.count = c.here ? Math.max(1, Math.round(c.here * density)) : 0;
      c.mesh.visible = c.count > 0;
      for (const g of c.geos) if (g) g.instanceCount = c.count;
    }
    this.trim();
  }

  private trim() {
    const n = this.lights.geometry.attributes.position?.count ?? 0;
    this.lights.geometry.setDrawRange(0, Math.round(n * Math.min(1, this.density * 1.25)));
  }

  update(cam: THREE.Vector3) {
    const k = this.lodScale;
    for (const c of this.cells) {
      const d = Math.hypot(cam.x - c.cx, cam.y - c.cy, cam.z - c.cz) - c.r * 0.7;
      const l = d < 7 * k ? 0 : d < 26 * k ? 1 : d < 68 * k ? 2 : 3;
      if (c.mesh.geometry !== c.geos[l]) {
        c.mesh.geometry = c.geos[l]!;
        c.mesh.material = this.mats[l];
      }
    }
  }

  /** Hand out wristbands, torches and phones to everybody who is here. */
  private relight() {
    const n = this.cells.reduce((k, c) => k + c.here, 0);
    const m = this.cells.reduce((k, c) => k + (c.floor ? c.here : 0), 0);
    const P4 = new Float32Array(n * 4);
    const R4 = new Float32Array(n * 4);
    const FP = new Float32Array(m * 4);
    const FR = new Float32Array(m * 4);
    let i0 = 0;
    let f0 = 0;
    for (const c of this.cells) {
      const p = (c.pos.array as Float32Array).subarray(0, c.here * 4);
      const r = (c.rnd.array as Float32Array).subarray(0, c.here * 4);
      P4.set(p, i0);
      R4.set(r, i0);
      i0 += p.length;
      if (c.floor) {
        FP.set(p, f0);
        FR.set(r, f0);
        f0 += p.length;
      }
    }
    // Shuffle so the draw range can be cut anywhere.
    const rng = new Rng(9);
    const tmp = new Float32Array(4);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      for (const a of [P4, R4]) {
        tmp.set(a.subarray(i * 4, i * 4 + 4));
        a.copyWithin(i * 4, j * 4, j * 4 + 4);
        a.set(tmp, j * 4);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('iP', new THREE.BufferAttribute(P4, 4));
    g.setAttribute('iR', new THREE.BufferAttribute(R4, 4));
    this.lights.geometry.dispose();
    this.lights.geometry = g;
    this.trim();

    const q = new THREE.InstancedBufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    q.setIndex([0, 1, 2, 0, 2, 3]);
    q.setAttribute('iP', new THREE.InstancedBufferAttribute(FP, 4));
    q.setAttribute('iR', new THREE.InstancedBufferAttribute(FR, 4));
    q.instanceCount = m;
    this.phones.geometry.dispose();
    this.phones.geometry = q;
    this.phones.visible = m > 0;
  }

  private makeLights(): THREE.Points {
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...pick('uTime', 'uBeat', 'uRes', 'uCam'), ...crowdUniforms, uSpec: spectrumUniform },
      vertexShader: /* glsl */ `
        precision highp float;
        in vec4 iP; in vec4 iR; uniform vec2 uRes; uniform vec3 uCam;
        uniform vec4 uWrist; uniform vec3 uWristA; uniform vec3 uWristB; uniform vec2 uTorch; uniform vec4 uWristC; uniform vec3 uFront; uniform float uSpec[16];
        ${G_COMMON}${G_POSE}${G_ROOM}
        flat out vec3 vCol; flat out float vT;
        vec3 hue(float h){ return sat(abs(fract(h+vec3(0.,.667,.333))*6.-3.)-1.); }
        void main(){
          Pose q = crowdPose(iR);
          vec3 h = rY(handOf(q), iP.w) + iP.xyz;
          float dist = length(iP.xz - uWristC.xy)*uWristC.z; float ang = atan(iP.x-uWristC.x, iP.z-uWristC.y);
          float t = uBeat*uWrist.y; float m = uWrist.x; vec3 c = vec3(0.);
          if(m > .5 && uWrist.w > .001){
            if(m < 1.5) c = mix(uWristA, uWristB, step(.7, iR.x));
            else if(m < 2.5){ float k = fract(dist*.011*uWrist.z - t); c = mix(uWristB*.06, uWristA, smoothstep(.55,.95,k)); }
            else if(m < 3.5){ float k = hash21(vec2(iR.x*511., floor(uBeat*4.)+iR.y*91.)); c = mix(uWristA,uWristB,iR.z)*step(1.-.14*uWrist.z, k)*1.5; }
            else if(m < 4.5){ float k = fract(ang*.55*uWrist.z - t); c = mix(uWristB*.12, uWristA, smoothstep(.45,.9,k)); }
            else if(m < 5.5){ float s = floor((ang+3.2)*5.) + floor(iP.y*uWristC.z*.09); float k = mod(s + floor(t*2.), 2.); c = mix(uWristB*.10, uWristA, k); }
            else if(m < 6.5){ float k = exp(-fract(uBeat - dist*.0025)*3.2); c = mix(uWristB*.15, uWristA, k); }
            else if(m < 7.5) c = hue(dist*.006*uWrist.z - t*.4 + iR.x*.04);
            else if(m < 8.5){ int b = int(clamp(abs(ang)/3.0*16.,0.,15.)); float lv = uSpec[b]*1.15; float ht = iP.y < 1. ? dist*.0075 : iP.y/uWristC.w; c = ht < lv ? mix(uWristA,uWristB,ht) : uWristB*.02; }
            else c = iP.x < 0. ? uWristA : uWristB;
            c *= uWrist.w*(.55+.75*iR.y);
          }
          float tw = step(iR.z, uTorch.x);
          vT = 0.;
          vec3 to = normalize(uCam - h);
          if(tw > .5){
            // Torches face the stage, so they blaze from there and only glint from behind.
            vec3 f = normalize(vec3(-iP.x*.5, uFront.y*.4, uFront.z+1.-iP.z));
            float a = .10 + 1.9*pow(max(dot(f,to)*.5+.5,0.), 5.);
            float tw2 = .75+.25*sin(uTime*(2.+3.*iR.x)+iR.w*50.);
            c = mix(c*.4, vec3(1.,.96,.88)*a*tw2*uTorch.y*1.5, .85); vT = 1.;
          }
          vCol = c;
          vec4 v = viewMatrix*vec4(h,1.);
          gl_Position = max(c.r,max(c.g,c.b)) < .003 || inTheWay(iP.xyz) ? vec4(2.,2.,2.,1.) : projectionMatrix*v;
          float px = uRes.y*projectionMatrix[1][1]*.5/max(-v.z,.3);
          float s = px*(tw > .5 ? .16 : .115);
          gl_PointSize = clamp(s, 1.6, 26.);
          vCol *= clamp(s/1.6, .28, 1.);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float; flat in vec3 vCol; flat in float vT; out vec4 o;
        void main(){ vec2 q = gl_PointCoord*2.-1.; float r = dot(q,q); if(r > 1.) discard; float k = 1.-r; o = vec4(vCol*(k*k*2.4 + exp(-r*18.)*3.), 0.); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    const pts = new THREE.Points(new THREE.BufferGeometry(), m);
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    return pts;
  }

  /** Little bright rectangles above the heads: everyone filming. */
  private makePhones(): THREE.Mesh {
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      side: THREE.DoubleSide,
      uniforms: { ...pick('uTime', 'uBeat', 'uScreenAvg', 'uContent'), ...crowdUniforms },
      vertexShader: /* glsl */ `
        precision highp float; in vec4 iP; in vec4 iR; ${G_COMMON}${G_POSE}${G_ROOM}
        out vec2 vUv; flat out float vR; out float vF;
        void main(){
          Pose q = crowdPose(iR);
          gl_Position = vec4(2.,2.,2.,1.);
          if(q.phone < .4 || inTheWay(iP.xyz)) return;
          vec3 h = handOf(q) + vec3(.0,.075,.035);
          bool land = iR.x > .55; vec2 sz = land ? vec2(.082,.04) : vec2(.038,.078);
          vec3 l = h + vec3(position.xy*sz, 0.);
          vec3 w = rY(l, iP.w) + iP.xyz;
          vUv = position.xy*.5+.5; vR = iR.y;
          vec3 back = rY(vec3(0.,0.,-1.), iP.w); vF = dot(back, normalize(cameraPosition - w));
          gl_Position = projectionMatrix*viewMatrix*vec4(w,1.);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float; ${G_COMMON} in vec2 vUv; flat in float vR; in float vF; uniform sampler2D uContent; uniform sampler2D uScreenAvg; out vec4 o;
        void main(){
          vec2 e = min(vUv,1.-vUv); float b = step(.04,min(e.x,e.y));
          if(vF < 0.){ o = vec4(vec3(.012),1.); return; }
          // A tiny picture of the stage: dark sky, bright wall, dark crowd.
          vec2 q = (vUv-.5)*vec2(1.6,1.3); float wall = step(abs(q.x),.42)*step(abs(q.y-.08),.2);
          vec3 c = texture(uContent, vec2(.5)+q*vec2(.8,1.8), 2.).rgb*wall*1.3 + texelFetch(uScreenAvg, ivec2(0),0).rgb*.35*exp(-dot(q,q)*3.) + vec3(.02,.022,.03);
          o = vec4(c*b*(.7+.9*vR)*1.5 + .01, 1.);
        }`,
    });
    const mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), m);
    mesh.frustumCulled = false;
    return mesh;
  }
}

/** 16 band levels, for wristbands acting as a giant equaliser. */
export const spectrumUniform = { value: new Array<number>(16).fill(0) };
