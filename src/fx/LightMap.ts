import * as THREE from 'three';
import { LMAP } from '../venue/layout';
import { U } from '../render/shared';

/**
 * A live, top-down map of where light lands. Every beam stamps its footprint into it and the
 * floor, stands and crowd read it back, so tens of thousands of people are lit by real beams.
 */
export class LightMap {
  readonly rt: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.Camera();
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly a: Float32Array;
  private readonly b: Float32Array;
  private readonly c: Float32Array;
  private readonly attrs: THREE.InstancedBufferAttribute[] = [];
  private count = 0;

  constructor(gobo: THREE.Texture, res = 512, private readonly cap = 2200) {
    const aspect = (LMAP.z1 - LMAP.z0) / (LMAP.x1 - LMAP.x0);
    this.rt = new THREE.WebGLRenderTarget(res, Math.round(res * aspect), {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    U.uLightMap.value = this.rt.texture;
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    const add = (name: string) => {
      const arr = new Float32Array(cap * 4);
      const at = new THREE.InstancedBufferAttribute(arr, 4);
      at.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, at);
      this.attrs.push(at);
      return arr;
    };
    this.a = add('iA'); // x, z, axis x, axis z (length = long radius)
    this.b = add('iB'); // r, g, b, short radius
    this.c = add('iC'); // kind, softness, gobo, rotation
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { uLmRect: U.uLmRect, uGobo: { value: gobo } },
      vertexShader: /* glsl */ `
        in vec4 iA; in vec4 iB; in vec4 iC; uniform vec4 uLmRect;
        out vec2 q; flat out vec3 col; flat out vec4 k;
        void main(){
          q = position.xy; col = iB.rgb; k = iC;
          float lr = max(length(iA.zw), .001); vec2 ax = iA.zw/lr; vec2 bx = vec2(-ax.y, ax.x);
          vec2 w = iA.xy + ax*(q.x*lr) + bx*(q.y*iB.w);
          vec2 uv = (w - uLmRect.xy)*uLmRect.zw;
          gl_Position = vec4(uv*2.-1., 0., 1.);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float; in vec2 q; flat in vec3 col; flat in vec4 k; uniform sampler2D uGobo; out vec4 o;
        void main(){
          float r2 = dot(q,q); if(r2 > 1.) discard;
          float f;
          if(k.x < .5){ f = 1.-smoothstep(1.-k.y, 1., sqrt(r2)); }
          else if(k.x < 1.5){ float g = 1.+r2*24.; f = (1.-r2)*(1.-r2)/(g*sqrt(g)); }
          else {
            float c = cos(k.w), s = sin(k.w); vec2 p = vec2(c*q.x-s*q.y, s*q.x+c*q.y);
            vec2 cell = vec2(mod(k.z,4.), floor(k.z/4.));
            f = textureLod(uGobo, (cell + clamp(p*.49+.5,.01,.99))*.25, 1.).r;
          }
          o = vec4(col*f, 1.);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    const m = new THREE.Mesh(this.geo, mat);
    m.frustumCulled = false;
    this.scene.add(m);
  }

  begin() {
    this.count = 0;
  }

  private put(x: number, z: number, ax: number, az: number, r: number, g: number, b: number, short: number, kind: number, soft: number, gobo: number, rot: number) {
    if (this.count >= this.cap) return;
    const i = this.count++ * 4;
    this.a[i] = x; this.a[i + 1] = z; this.a[i + 2] = ax; this.a[i + 3] = az;
    this.b[i] = r; this.b[i + 1] = g; this.b[i + 2] = b; this.b[i + 3] = short;
    this.c[i] = kind; this.c[i + 1] = soft; this.c[i + 2] = gobo; this.c[i + 3] = rot;
  }

  /** Elliptical footprint of a beam landing at (x, z) with direction d. */
  spot(x: number, z: number, dx: number, dy: number, dz: number, radius: number, r: number, g: number, b: number, soft: number, gobo = -1, rot = 0) {
    const h = Math.hypot(dx, dz);
    const cos = Math.max(Math.abs(dy), 0.22);
    const rad = Math.max(radius, 0.45);
    const long = rad / cos;
    const ux = h > 1e-3 ? dx / h : 1;
    const uz = h > 1e-3 ? dz / h : 0;
    const k = (radius * radius) / (rad * rad);
    this.put(x, z, ux * long, uz * long, r * k, g * k, b * k, rad, gobo >= 0 ? 2 : 0, soft, gobo, rot);
  }

  /** Soft pool from a lamp-like source hanging at height h. */
  glow(x: number, z: number, h: number, r: number, g: number, b: number) {
    const R = h * 5;
    this.put(x, z, R, 0, r, g, b, R, 1, 1, 0, 0);
  }

  render(renderer: THREE.WebGLRenderer) {
    this.geo.instanceCount = this.count;
    for (const a of this.attrs) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * 4);
      a.needsUpdate = true;
    }
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, false, false);
    if (this.count) renderer.render(this.scene, this.cam);
  }
}
