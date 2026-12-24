import * as THREE from 'three';
import { site, type Face } from '../venue/site';
import { U } from '../render/shared';

const FOOTPRINT = /* glsl */ `
  float r2 = dot(q,q); if(r2 > 1.) discard;
  float f;
  if(k.x < .5){ f = 1.-smoothstep(1.-k.y, 1., sqrt(r2)); }
  else if(k.x < 1.5){ float g = 1.+r2*24.; f = (1.-r2)*(1.-r2)/(g*sqrt(g)); }
  else {
    float c = cos(k.w), s = sin(k.w); vec2 p = vec2(c*q.x-s*q.y, s*q.x+c*q.y);
    vec2 cell = vec2(mod(k.z,4.), floor(k.z/4.));
    f = textureLod(uGobo, (cell + clamp(p*.49+.5,.01,.99))*.25, 1.).r;
  }
  o = vec4(col*f, 1.);`;

/** A stack of light footprints, stamped into one texture every frame. */
class Stamps {
  readonly scene = new THREE.Scene();
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly a: Float32Array;
  private readonly b: Float32Array;
  private readonly c: Float32Array;
  private readonly f: Float32Array | null;
  private readonly attrs: THREE.InstancedBufferAttribute[] = [];
  count = 0;

  constructor(gobo: THREE.Texture, private readonly cap: number, walls: boolean) {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    const add = (name: string, size = 4) => {
      const arr = new Float32Array(cap * size);
      const at = new THREE.InstancedBufferAttribute(arr, size);
      at.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, at);
      this.attrs.push(at);
      return arr;
    };
    this.a = add('iA'); // centre in metres, long axis (length = long radius)
    this.b = add('iB'); // r, g, b, short radius
    this.c = add('iC'); // kind, softness, gobo, rotation
    this.f = walls ? add('iF', 1) : null;
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { uLmRect: U.uLmRect, uRoomB: U.uRoomB, uGobo: { value: gobo } },
      vertexShader: /* glsl */ `
        in vec4 iA; in vec4 iB; in vec4 iC; ${walls ? 'in float iF; uniform vec4 uRoomB; out vec2 vT;' : 'uniform vec4 uLmRect;'}
        out vec2 q; flat out vec3 col; flat out vec4 k;
        void main(){
          q = position.xy; col = iB.rgb; k = iC;
          float lr = max(length(iA.zw), .001); vec2 ax = iA.zw/lr; vec2 bx = vec2(-ax.y, ax.x);
          vec2 w = iA.xy + ax*(q.x*lr) + bx*(q.y*iB.w);
          ${
            walls
              ? /* glsl */ `int f = int(iF+.5); vec2 t = w*(f < 2 ? uRoomB.zy : f < 4 ? uRoomB.xy : uRoomB.xz); vT = t; vec2 uv;
          if(f < 2) uv = vec2(float(f)*.5 + t.x*.5, t.y*.25); else if(f < 4) uv = vec2(float(f-2)*.5 + t.x*.5, .25 + t.y*.25); else uv = vec2(t.x, .5 + t.y*.5);`
              : 'vec2 uv = (w - uLmRect.xy)*uLmRect.zw;'
          }
          gl_Position = vec4(uv*2.-1., 0., 1.);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float; in vec2 q; flat in vec3 col; flat in vec4 k; ${walls ? 'in vec2 vT;' : ''} uniform sampler2D uGobo; out vec4 o;
        void main(){ ${walls ? 'if(any(lessThan(vT,vec2(0.))) || any(greaterThan(vT,vec2(1.)))) discard;' : ''} ${FOOTPRINT} }`,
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

  put(x: number, z: number, ax: number, az: number, r: number, g: number, b: number, short: number, kind: number, soft: number, gobo: number, rot: number, face = 0) {
    if (this.count >= this.cap) return;
    const n = this.count++;
    const i = n * 4;
    this.a[i] = x; this.a[i + 1] = z; this.a[i + 2] = ax; this.a[i + 3] = az;
    this.b[i] = r; this.b[i + 1] = g; this.b[i + 2] = b; this.b[i + 3] = short;
    this.c[i] = kind; this.c[i + 1] = soft; this.c[i + 2] = gobo; this.c[i + 3] = rot;
    if (this.f) this.f[n] = face;
  }

  render(renderer: THREE.WebGLRenderer, cam: THREE.Camera, target: THREE.WebGLRenderTarget) {
    this.geo.instanceCount = this.count;
    for (const a of this.attrs) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, false, false);
    if (this.count) renderer.render(this.scene, cam);
  }
}

const target = (w: number, h: number) =>
  new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });

/**
 * A live, top-down map of where light lands. Every beam stamps its footprint into it and the
 * floor, stands and crowd read it back, so tens of thousands of people are lit by real beams.
 * Closed rooms have a second map for their walls and ceiling.
 */
export class LightMap {
  readonly rt: THREE.WebGLRenderTarget;
  private readonly walls = target(1024, 1024);
  private readonly cam = new THREE.Camera();
  private readonly flat: Stamps;
  private readonly side: Stamps;

  constructor(gobo: THREE.Texture, private readonly res = 512) {
    this.rt = target(res, res);
    U.uLightMap.value = this.rt.texture;
    U.uWallMap.value = this.walls.texture;
    this.flat = new Stamps(gobo, 2200, false);
    this.side = new Stamps(gobo, 1400, true);
  }

  /** The current site has a different shape. */
  fit() {
    const m = site.lmap;
    this.rt.setSize(this.res, Math.round((this.res * (m.z1 - m.z0)) / (m.x1 - m.x0)));
  }

  begin() {
    this.flat.count = this.side.count = 0;
  }

  /** Elliptical footprint of a beam landing at (x, z) with direction d. */
  spot(x: number, z: number, dx: number, dy: number, dz: number, radius: number, r: number, g: number, b: number, soft: number, gobo = -1, rot = 0) {
    const h = Math.hypot(dx, dz);
    const cos = Math.max(Math.abs(dy), 0.22);
    const rad = Math.max(radius, site.room ? 0.09 : 0.45);
    const long = rad / cos;
    const ux = h > 1e-3 ? dx / h : 1;
    const uz = h > 1e-3 ? dz / h : 0;
    const k = (radius * radius) / (rad * rad);
    this.flat.put(x, z, ux * long, uz * long, r * k, g * k, b * k, rad, gobo >= 0 ? 2 : 0, soft, gobo, rot);
  }

  /** The same on a wall or the ceiling. */
  wall(face: Face, x: number, y: number, z: number, dx: number, dy: number, dz: number, radius: number, r: number, g: number, b: number, soft: number, gobo = -1, rot = 0) {
    const R = site.room!;
    const n = face < 2 ? Math.abs(dx) : face < 4 ? Math.abs(dz) : Math.abs(dy);
    const pu = face < 2 ? z - R.z0 : x - R.x0;
    const pv = face < 4 ? y : z - R.z0;
    const du = face < 2 ? dz : dx;
    const dv = face < 4 ? dy : dz;
    const h = Math.hypot(du, dv);
    const cos = Math.max(n, 0.2);
    const rad = Math.max(radius, 0.05);
    const long = rad / cos;
    const k = ((radius * radius) / (rad * rad)) * (0.35 + 0.65 * n);
    this.side.put(pu, pv, (h > 1e-3 ? du / h : 1) * long, (h > 1e-3 ? dv / h : 0) * long, r * k, g * k, b * k, rad, gobo >= 0 ? 2 : 0, soft, gobo, rot, face);
  }

  /** Soft pool from a lamp-like source hanging at height h. */
  glow(x: number, z: number, h: number, r: number, g: number, b: number) {
    const R = h * 5;
    this.flat.put(x, z, R, 0, r, g, b, R, 1, 1, 0, 0);
  }

  /** Soft glow on a wall from a lamp hanging h metres in front of it. */
  wallGlow(face: Face, x: number, y: number, z: number, h: number, r: number, g: number, b: number) {
    const R = site.room!;
    this.side.put(face < 2 ? z - R.z0 : x - R.x0, face < 4 ? y : z - R.z0, h * 5, 0, r, g, b, h * 5, 1, 1, 0, 0, face);
  }

  render(renderer: THREE.WebGLRenderer) {
    this.flat.render(renderer, this.cam, this.rt);
    if (site.room) this.side.render(renderer, this.cam, this.walls);
  }
}
