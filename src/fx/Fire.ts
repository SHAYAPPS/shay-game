import * as THREE from 'three';
import fireUrl from '../assets/fire.webp';
import co2Url from '../assets/co2.webp';
import { pick } from '../render/shared';
import { G_COMMON, G_DEPTH, G_LIGHT } from '../render/glsl';
import { sat, smooth } from '../core/math';
import type { LightMap } from './LightMap';

/** Seconds covered by one flame sprite and one CO2 sprite. */
const FIRE_LEN = 1;
const CO2_LEN = 48 / 26;

interface Puff {
  kind: 0 | 1;
  x: number;
  y: number;
  z: number;
  lx: number;
  lz: number;
  t0: number;
  /** First frame of the sequence in the atlas. */
  base: number;
  scale: number;
  flip: number;
  power: number;
  speed: number;
}

const load = (url: string) => {
  const t = new THREE.TextureLoader().load(url);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.colorSpace = THREE.NoColorSpace;
  return t;
};

const VERT = /* glsl */ `
in vec4 iPos; in vec4 iPar; in vec4 iLean;
uniform vec3 uCam;
out vec2 q; out vec3 vW; flat out vec4 k; flat out float fSeed; out float vZ;
void main(){
  vec3 to = uCam - iPos.xyz; to.y *= .25; to = normalize(to);
  vec3 up = normalize(vec3(iLean.x, 1., iLean.y));
  vec3 right = normalize(cross(up, to));
  // Seen from high up, tip the sprite back a little so it keeps its body.
  vec3 cu = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  up = normalize(mix(up, cu, .22));
  float H = iPos.w;
  vec3 w = iPos.xyz + right*(position.x*H*.1875*iPar.z) + up*(position.y*H);
  q = vec2(position.x*.5+.5, position.y); k = iPar; fSeed = iLean.z; vW = w;
  vec4 mv = viewMatrix*vec4(w,1.); vZ = -mv.z; gl_Position = projectionMatrix*mv;
}`;

const HEAD = /* glsl */ `
precision highp float; precision highp sampler3D;
in vec2 q; in vec3 vW; flat in vec4 k; flat in float fSeed; in float vZ; out vec4 o;
uniform sampler2D tAtlas; uniform highp sampler3D uNoise3; uniform float uTime; uniform vec2 uVolScale; uniform vec2 uGrid;
${G_COMMON}${G_DEPTH}
float cell(float f, vec2 u){ f = floor(f); vec2 c = vec2(mod(f,uGrid.x), floor(f/uGrid.x)); u = clamp(u, vec2(.012), vec2(.988)); return texture(tAtlas, vec2((c.x+u.x)/uGrid.x, 1.-(c.y+1.-u.y)/uGrid.y)).r; }
float frame(vec2 u){ float f = k.x; return mix(cell(k.y+f,u), cell(k.y+min(f+1., k.w),u), fract(f)); }
float softness(float d){ float zs = linDepth(texelFetch(tDepth, ivec2(gl_FragCoord.xy*uVolScale), 0).r); return sat((zs-vZ)/d); }
`;

const FIRE = /* glsl */ `${HEAD}
uniform float uBright;
void main(){
  // Turbulence finer than the simulation, carried upwards with the gas.
  vec3 np = vW*vec3(.42,.30,.42) + vec3(fSeed, -uTime*1.9, fSeed*.7);
  float n1 = texture(uNoise3, np*.5).r, n2 = texture(uNoise3, np*1.7).r;
  vec2 u = q + vec2(n2-.5, n1-.5)*vec2(.055,.018);
  float e = frame(u); if(e < .012) discard;
  float i = e*e; i *= smoothstep(-.05,.62, i*1.5 + (n1*.6+n2*.4) - .34)*1.18;
  float s = softness(1.4);
  // Soot radiates orange; only the densest gas goes white in camera.
  vec3 c = vec3(1.,.27,.045)*i*6.5 + vec3(1.,.52,.15)*i*i*12. + vec3(1.,.80,.50)*i*i*i*7.;
  o = vec4(c*uBright*s*iPow(), sat(i*1.5)*.35*s);
}`;

const CO2 = /* glsl */ `${HEAD}${G_LIGHT}
void main(){
  vec3 np = vW*vec3(.55,.42,.55) + vec3(fSeed, -uTime*.9, fSeed*.7);
  float n = texture(uNoise3, np*.6).r*.6 + texture(uNoise3, np*1.9).r*.4;
  vec2 u = q + vec2(n-.5)*vec2(.05,.016);
  float e = frame(u); if(e < .02) discard;
  float d = e*e*(.55+.9*n);
  float a = (1.-exp(-d*5.5))*softness(1.5);
  // The billows shade themselves: compare the density a little to each side.
  vec2 g = vec2(frame(u-vec2(.035,0.))-frame(u+vec2(.035,0.)), frame(u-vec2(0.,.014))-frame(u+vec2(0.,.014)));
  vec3 r = vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), up = vec3(0.,1.,0.);
  vec3 N = normalize(r*g.x*3. + up*(g.y*3.+.25) + vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2])*.6);
  vec3 L = fromSources(vW, N, .7)*.62 + fromAbove(vW)*.55 + uAmbient*7.;
  L += luma(L)*.35;
  o = vec4(L*(.62+.6*n)*a, a*.82);
}`;

/** Stage flames, fireballs and CO2 jets, drawn from pre-computed fluid simulations. */
export class Fire {
  readonly group = new THREE.Group();
  /** Light given off by all the fire right now, and where it comes from. */
  readonly light = { r: 0, g: 0, b: 0, x: 0, y: 7, z: -36, level: 0 };
  /** Height of the flames compared with the stadium's: short ones burn faster and light less. */
  size = 1;
  private puffs: Puff[] = [];
  private readonly sheets: { mesh: THREE.Mesh; geo: THREE.InstancedBufferGeometry; a: Float32Array; b: Float32Array; c: Float32Array; at: THREE.InstancedBufferAttribute[]; mat: THREE.ShaderMaterial }[] = [];
  private readonly order: { p: Puff; d: number }[] = [];

  constructor(private readonly cap = 140) {
    for (const cold of [false, true]) {
      const geo = new THREE.InstancedBufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
      geo.setIndex([0, 1, 2, 0, 2, 3]);
      const at: THREE.InstancedBufferAttribute[] = [];
      const add = (n: string) => {
        const arr = new Float32Array(cap * 4);
        const q = new THREE.InstancedBufferAttribute(arr, 4);
        q.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute(n, q);
        at.push(q);
        return arr;
      };
      const a = add('iPos');
      const b = add('iPar');
      const c = add('iLean');
      const mat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: {
          ...pick('tDepth', 'uNearFar', 'uNoise3', 'uCam', 'uVolScale', 'uTime', 'uLightMap', 'uLmRect', 'uScreenAvg', 'uSrcPos', 'uSrcCol', 'uAmbient'),
          tAtlas: { value: load(cold ? co2Url : fireUrl) },
          uGrid: { value: new THREE.Vector2(16, cold ? 3 : 6) },
          uBright: { value: 1 },
        },
        vertexShader: cold ? VERT : VERT.replace('out float vZ;', 'out float vZ; flat out float fPow;').replace('vW = w;', 'vW = w; fPow = iLean.w;'),
        fragmentShader: cold ? CO2 : FIRE.replace('uniform float uBright;', 'uniform float uBright; flat in float fPow; float iPow(){ return fPow; }'),
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      // Smoke sits behind the beams, fire in front of them.
      mesh.renderOrder = cold ? -500 : 500;
      this.group.add(mesh);
      this.sheets.push({ mesh, geo, a, b, c, at, mat });
    }
  }

  clear() {
    this.puffs.length = 0;
  }

  /** A gas jet; `height` in metres. Long bursts are several overlapping ones. */
  jet(t: number, x: number, y: number, z: number, height: number, dur: number, seed: number) {
    const n = Math.max(1, Math.round(dur / 0.3));
    const quick = this.size < 0.6 ? 1.35 : 1;
    for (let i = 0; i < n; i++) {
      const big = (seed + i) % 2;
      this.add({ kind: 0, x, y, z, lx: 0, lz: 0, t0: t + i * 0.3, base: big ? 32 : 0, scale: height * (0.94 + 0.12 * Math.sin(seed * 3.7 + i)) * (i ? 0.94 : 1), flip: (seed * 7 + i) % 2 ? 1 : -1, power: 1, speed: 1.12 * quick });
    }
  }

  ball(t: number, x: number, y: number, z: number, height: number, seed: number) {
    this.add({ kind: 0, x, y, z, lx: 0, lz: 0, t0: t, base: 64, scale: height, flip: seed % 2 ? 1 : -1, power: 1.15, speed: 0.92 });
    this.add({ kind: 0, x, y, z, lx: 0, lz: 0, t0: t + 0.06, base: 64, scale: height * 0.8, flip: seed % 2 ? -1 : 1, power: 0.7, speed: 1 });
  }

  jetCo2(t: number, x: number, y: number, z: number, height: number, dur: number, lx: number, lz: number, seed: number) {
    const n = Math.max(1, Math.round(dur / 0.45));
    for (let i = 0; i < n; i++) this.add({ kind: 1, x, y, z, lx, lz, t0: t + i * 0.45, base: 0, scale: height * (0.95 + 0.1 * Math.sin(seed * 2.3 + i * 1.7)), flip: (seed + i) % 2 ? 1 : -1, power: 1, speed: 1.05 + 0.1 * Math.sin(seed + i) });
  }

  private add(p: Puff) {
    if (this.puffs.length < this.cap * 1.5) this.puffs.push(p);
  }

  update(t: number, cam: THREE.Vector3, map: LightMap | null) {
    const L = this.light;
    L.r = L.g = L.b = L.level = 0;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    this.puffs = this.puffs.filter((p) => (t - p.t0) * p.speed < (p.kind ? CO2_LEN : FIRE_LEN));
    this.order.length = 0;
    for (const p of this.puffs) if (t >= p.t0) this.order.push({ p, d: (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2 });
    this.order.sort((a, b) => b.d - a.d);
    const n = [0, 0];
    for (const { p } of this.order) {
      const S = this.sheets[p.kind];
      if (n[p.kind] >= this.cap) continue;
      const i = n[p.kind]++ * 4;
      const age = (t - p.t0) * p.speed;
      const frames = p.kind ? 48 : 32;
      const f = Math.min(frames - 1, age * (p.kind ? 26 : 32));
      S.a[i] = p.x;
      S.a[i + 1] = p.y;
      S.a[i + 2] = p.z;
      S.a[i + 3] = p.scale;
      S.b[i] = f;
      S.b[i + 1] = p.base;
      S.b[i + 2] = p.flip;
      S.b[i + 3] = frames - 1;
      S.c[i] = p.lx;
      S.c[i + 1] = p.lz;
      S.c[i + 2] = Math.abs(Math.sin(p.t0 * 12.9 + p.x)) * 10;
      S.c[i + 3] = p.power;
      if (!p.kind) {
        const h = p.scale / (10 * this.size);
        const e = smooth(0, 0.14, age) * (1 - smooth(0.42, 0.9, age)) * h * h * p.power * (0.86 + 0.14 * Math.sin(t * 47 + p.x));
        L.level += e;
        sx += p.x * e;
        sy += (p.y + p.scale * (0.2 + 0.4 * sat(age * 2))) * e;
        sz += p.z * e;
        map?.glow(p.x, p.z + 3 * this.size, p.y + p.scale * 0.55, 1.15 * e, 0.42 * e, 0.11 * e);
      }
    }
    if (L.level > 0.001) {
      L.x = sx / L.level;
      L.y = sy / L.level;
      L.z = sz / L.level + 3 * this.size;
      L.r = L.level;
      L.g = L.level * 0.42;
      L.b = L.level * 0.12;
    }
    this.sheets.forEach((S, k) => {
      S.geo.instanceCount = n[k];
      S.mesh.visible = n[k] > 0;
      if (n[k])
        for (const a of S.at) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, n[k] * 4);
          a.needsUpdate = true;
        }
    });
  }
}
