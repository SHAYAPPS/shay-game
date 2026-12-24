import * as THREE from 'three';
import { pick, U } from '../render/shared';
import { G_COMMON, G_DEPTH } from '../render/glsl';

/**
 * What a lens does when a lamp points into it: hot core, halo, star and a faint horizontal
 * streak. Occlusion is tested against the depth buffer at the lamp itself.
 */
export class Flares {
  readonly mesh: THREE.Mesh;
  private count = 0;
  /** Small rooms bring the camera close to the lamps: hold the glare back there. */
  gain = 1;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly p: Float32Array;
  private readonly d: Float32Array;
  private readonly c: Float32Array;
  private readonly attrs: THREE.InstancedBufferAttribute[] = [];
  private readonly mat: THREE.ShaderMaterial;

  constructor(private readonly cap = 1800) {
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
    this.p = add('iP'); // position, lens radius
    this.d = add('iD'); // direction, beam half angle (rad)
    this.c = add('iC'); // colour, kind (0 lens, 1 omni)
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...pick('tDepth', 'uNearFar', 'uCam', 'uRes'), uGain: { value: 1 } },
      vertexShader: /* glsl */ `
        precision highp float;
        ${G_COMMON}${G_DEPTH}
        in vec4 iP; in vec4 iD; in vec4 iC;
        uniform vec3 uCam; uniform vec2 uRes; uniform float uGain;
        out vec2 q; flat out vec3 col; flat out vec2 k;
        void main(){
          vec3 to = uCam - iP.xyz; float dist = length(to); to /= dist;
          vec4 c = projectionMatrix*viewMatrix*vec4(iP.xyz, 1.);
          gl_Position = vec4(2.,2.,2.,1.);
          if(c.w < .3) return;
          vec2 n = c.xy/c.w;
          if(any(greaterThan(abs(n), vec2(1.12)))) return;
          float ca = dot(iD.xyz, to);
          float ang = acos(clamp(ca,-1.,1.));
          float I;
          if(iC.w < .5){
            float hot = exp(-pow(ang/(iD.w*1.7+.035), 2.));
            float skirt = exp(-ang*3.6)*.075;
            I = hot*2.4 + skirt*step(0.,ca) + .010*max(ca,0.);
          } else I = .4 + .6*max(ca,0.);
          // Closer lamps subtend more of the sensor.
          float near = clamp(22./dist, .35, 2.2);
          vec3 cc = iC.rgb*I*near*uGain;
          float l = max(cc.r,max(cc.g,cc.b));
          if(l < .004) return;
          vec2 uv = n*.5+.5; float vis = 0.;
          vec2 px = 1.6/uRes;
          float pr = clamp(iP.w*uRes.y/dist, 1.5, 14.);
          for(int i=0;i<5;i++){
            vec2 o = i==0 ? vec2(0.) : vec2(cos(float(i)*1.5708+.6), sin(float(i)*1.5708+.6))*pr*.5/uRes;
            float z = linDepth(textureLod(tDepth, clamp(uv+o, px, 1.-px), 0.).r);
            vis += step(c.w - .55, z);
          }
          vis *= .2; if(vis <= 0.) return;
          float size = clamp(.030 + .085*pow(l,.42), .02, .62);
          k = vec2(size, hash11(iP.x*13.1+iP.y*7.7+iP.z*3.3));
          col = cc*vis;
          q = position.xy;
          gl_Position = vec4(n + q*vec2(size*uRes.y/uRes.x, size), 0., 1.);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float; ${G_COMMON}
        in vec2 q; flat in vec3 col; flat in vec2 k; out vec4 o;
        void main(){
          float r = length(q); if(r > 1.) discard;
          float edge = (1.-r); edge *= edge;
          float s = k.x*14.;
          float core = exp(-r*r*s*s*60.);
          float halo = .010/(r*r*s + .012)*edge;
          float a = atan(q.y,q.x) + k.y*.5;
          float star = pow(abs(cos(a*3.)), 90.)*edge*edge*.35/(r*6.+.25);
          float streak = exp(-abs(q.y)*70.)*edge*.22;
          float f = core*5. + halo*.55 + (star + streak)*smoothstep(.06,.28,k.x);
          vec3 c = col*f;
          float l = max(c.r,max(c.g,c.b));
          c = mix(c, vec3(l), .55*smoothstep(.7,5.,l));
          o = vec4(min(c,vec3(90.)), 0.);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
  }

  get resolution() {
    return U.uRes.value;
  }

  setGain(g: number) {
    this.mat.uniforms.uGain.value = g;
  }

  begin() {
    this.count = 0;
  }

  push(px: number, py: number, pz: number, rad: number, dx: number, dy: number, dz: number, angle: number, r: number, g: number, b: number, kind = 0) {
    if (this.count >= this.cap) return;
    const i = this.count++ * 4;
    this.p[i] = px; this.p[i + 1] = py; this.p[i + 2] = pz; this.p[i + 3] = rad;
    this.d[i] = dx; this.d[i + 1] = dy; this.d[i + 2] = dz; this.d[i + 3] = angle;
    this.c[i] = r * this.gain; this.c[i + 1] = g * this.gain; this.c[i + 2] = b * this.gain; this.c[i + 3] = kind;
  }

  end() {
    this.geo.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const a of this.attrs) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * 4);
      a.needsUpdate = true;
    }
  }
}
