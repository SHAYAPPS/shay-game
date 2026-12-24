import * as THREE from 'three';
import { pick } from '../render/shared';
import { G_COMMON } from '../render/glsl';

/** Groups of pixel tape and LED ribbon that the lighting director can address separately. */
export const STRIP = { arch: 0, halo: 1, wing: 2, riser: 3, runway: 4, frame: 5, bowl: 6 } as const;
export const STRIP_GROUPS = 7;
export const STRIP_MODE = { solid: 0, chase: 1, flow: 2, sparkle: 3, vu: 4, rainbow: 5, blocks: 6, breathe: 7, comet: 8 } as const;

export const stripUniforms = {
  /** mode, speed (cycles per beat), density, level */
  uStrip: { value: Array.from({ length: STRIP_GROUPS }, () => new THREE.Vector4(0, 0.5, 1, 0)) },
  uStripA: { value: Array.from({ length: STRIP_GROUPS }, () => new THREE.Vector3(1, 1, 1)) },
  uStripB: { value: Array.from({ length: STRIP_GROUPS }, () => new THREE.Vector3(1, 1, 1)) },
  uVu: { value: 0 },
  /** Pixel spacing and pattern length: small rooms have finer tape and shorter runs. */
  uStripK: { value: new THREE.Vector2(1, 1) },
};

let mat: THREE.ShaderMaterial | null = null;

export function stripMaterial(): THREE.ShaderMaterial {
  if (mat) return mat;
  mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: { ...pick('uTime', 'uBeat', 'uCam'), ...stripUniforms },
    vertexShader: /* glsl */ `
      in vec4 aS; // metres along, length, group, across (-1..1)
      flat out vec2 vG; out vec2 vU; out vec3 vP;
      void main(){ vec4 p = modelMatrix*vec4(position,1.); vP = p.xyz; vG = aS.yz; vU = aS.xw; gl_Position = projectionMatrix*viewMatrix*p; }`,
    fragmentShader: /* glsl */ `
      precision highp float; ${G_COMMON}
      uniform float uTime; uniform float uBeat; uniform float uVu; uniform vec2 uStripK; uniform vec3 uCam;
      uniform vec4 uStrip[${STRIP_GROUPS}]; uniform vec3 uStripA[${STRIP_GROUPS}]; uniform vec3 uStripB[${STRIP_GROUPS}];
      flat in vec2 vG; in vec2 vU; in vec3 vP; out vec4 o;
      vec3 hue(float h){ return sat(abs(fract(h+vec3(0.,.667,.333))*6.-3.)-1.); }
      void main(){
        int g = int(vG.y+.5); vec4 s = uStrip[g]; vec3 A = uStripA[g], B = uStripB[g];
        float pitch = (vG.y > 5.5 ? .5 : .16)*uStripK.x;
        float id = floor(vU.x/pitch); float m = (id+.5)*pitch; float u = m/vG.x;
        float t = uBeat*s.y; float cyc = m*.045*uStripK.y*s.z;
        float mode = s.x; vec3 c;
        if(mode < .5) c = A;
        else if(mode < 1.5){ float k = fract(cyc - t); c = mix(B*.12, A, pow(1.-k, 3.)); }
        else if(mode < 2.5){ float k = .5+.5*sin((cyc - t)*TAU); c = mix(A,B,k); }
        else if(mode < 3.5){ float k = hash21(vec2(id+vG.x*3.1, floor(uBeat*4.))); c = mix(A*.05, mix(A,B,hash11(id)), step(1.-.16*s.z, k)); }
        else if(mode < 4.5){ float k = abs(u*2.-1.); c = k < uVu ? mix(A,B,k) : A*.03; }
        else if(mode < 5.5) c = hue(cyc*.5 - t*.5);
        else if(mode < 6.5){ float k = step(.5, fract(cyc*1.5 - floor(t*2.)*.5)); c = mix(B*.08, A, k); }
        else if(mode < 7.5) c = A*(.35+.65*(.5+.5*cos(t*TAU)));
        else { float k = fract(cyc*.6 - t); c = A*pow(max(1.-k*2.2,0.),2.)*1.6 + B*.06; }
        float e = 1.-smoothstep(.55,1.,abs(vU.y));
        float fw = fwidth(vU.x/pitch);
        float gap = mix(smoothstep(.5,.34,abs(fract(vU.x/pitch)-.5)), .72, smoothstep(.25,.7,fw));
        o = vec4(c*s.w*(.3+.7*e)*gap + .002, 1.);
      }`,
  });
  return mat;
}

/** Collects ribbons of pixels along paths into one mesh. */
export class StripBuilder {
  private p: number[] = [];
  private s: number[] = [];
  private idx: number[] = [];

  /** `across` is the direction of the ribbon's width. */
  path(pts: THREE.Vector3[], width: number, group: number, across: THREE.Vector3 | ((i: number) => THREE.Vector3), closed = false) {
    const src = closed ? [...pts, pts[0]] : pts;
    let len = 0;
    const at = [0];
    for (let i = 1; i < src.length; i++) at.push((len += src[i].distanceTo(src[i - 1])));
    const base = this.p.length / 3;
    for (let i = 0; i < src.length; i++) {
      const a = typeof across === 'function' ? across(closed ? i % pts.length : i) : across;
      for (const k of [-1, 1]) {
        this.p.push(src[i].x + a.x * width * 0.5 * k, src[i].y + a.y * width * 0.5 * k, src[i].z + a.z * width * 0.5 * k);
        this.s.push(at[i], len, group, k);
      }
    }
    for (let i = 0; i < src.length - 1; i++) {
      const a = base + i * 2;
      this.idx.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
    return this;
  }

  line(ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, group: number, across: THREE.Vector3) {
    return this.path([new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz)], width, group, across);
  }

  build(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('aS', new THREE.Float32BufferAttribute(this.s, 4));
    g.setIndex(this.idx);
    const m = new THREE.Mesh(g, stripMaterial());
    m.frustumCulled = false;
    return m;
  }
}
