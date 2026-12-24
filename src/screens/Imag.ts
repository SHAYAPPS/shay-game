import * as THREE from 'three';
import { hash1 } from '../core/math';
import { U } from '../render/shared';
import { G_COMMON, V_FULLSCREEN } from '../render/glsl';
import { site } from '../venue/site';
import type { Performers } from '../venue/Performers';
import type { Runner } from '../show/runner';
import type { Signals } from '../show/signals';

export const FEED_LAYER = 1;

/** The camera crew: a live close-up of the stage, treated and sent to the side screens. */
export class Imag {
  private readonly raw: THREE.WebGLRenderTarget;
  readonly out: THREE.WebGLRenderTarget;
  private readonly cam = new THREE.PerspectiveCamera(30, 0.72, 0.2, 200);
  private readonly post = new THREE.Scene();
  private readonly ocam = new THREE.Camera();
  private readonly mat: THREE.ShaderMaterial;
  private shot = 0;
  private key = -1;
  private t0 = 0;
  private odd = 0;
  private readonly aim = new THREE.Vector3(0, 6, -47);
  private readonly saveCam = new THREE.Vector3();
  private readonly saveFwd = new THREE.Vector3();
  enabled = true;

  constructor(w = 360, h = 500) {
    this.raw = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, samples: 2 });
    this.out = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false });
    U.uImag.value = this.out.texture;
    this.cam.layers.set(FEED_LAYER);
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        tR: { value: this.raw.texture }, uContent: U.uContent, uTime: U.uTime, uBeat: U.uBeat,
        uMode: { value: 0 }, uA: { value: new THREE.Vector3(1, 1, 1) }, uB: { value: new THREE.Vector3(1, 1, 1) }, uW: { value: new THREE.Vector3(1, 1, 1) },
        uK: { value: 0 }, uAside: { value: 0 }, uLevel: { value: 1 }, uHazeCol: { value: new THREE.Vector3() },
      },
      vertexShader: V_FULLSCREEN,
      fragmentShader: /* glsl */ `
        precision highp float; ${G_COMMON} in vec2 vUv; out vec4 o;
        uniform sampler2D tR, uContent; uniform int uMode; uniform vec3 uA, uB, uW, uHazeCol; uniform float uK, uLevel, uTime, uBeat, uAside;
        vec3 feed(vec2 u){
          vec3 c = texture(tR, u).rgb;
          // Beams crossing the haze between the camera and the stage.
          float b = 0., up = 1.08-u.y;
          for(int i=0; i<5; i++){ float f = float(i); float x = .02+.24*f + ((f-2.)*.16 + .30*sin(uTime*(.33+.05*f)+f*2.1))*up; float w = .010+.055*up; float d = (u.x-x)/w; b += exp(-d*d)*(.35+.65*u.y)*(.6+.4*sin(f*3.7+1.)); }
          c += uHazeCol*((.35+.65*u.y) + 2.3*b);
          // Exposed for the performers: flames and strobes must not burn them out.
          c *= 1.25/(1.+.95*luma(c));
          vec2 q = u-.5; return max(c*1.12-.022, 0.)*(1.-.85*dot(q,q));
        }
        void main(){
          vec2 u = vUv; vec3 c;
          if(uMode == 0) c = feed(u)*1.25;
          else if(uMode == 1){ float l = pow(sat(luma(feed(u))*1.12), .85); c = mix(uA*.035, uA*.95, smoothstep(.02,.60,l)); c = mix(c, uW*1.25, smoothstep(.55,1.05,l)); }
          else if(uMode == 2){
            vec2 g = vUv*vec2(79.,110.); mat2 m = rot2(.45); vec2 q = m*g; vec2 id = floor(q)+.5; vec2 cu = (transpose(m)*id)/vec2(79.,110.); vec2 h = vec2(.0045,.0032); float l = .25*(luma(feed(cu+h))+luma(feed(cu-h))+luma(feed(cu+vec2(h.x,-h.y)))+luma(feed(cu+vec2(-h.x,h.y)))); l = pow(sat(l*1.3), 1.1);
            float d = length(q-id); c = mix(uA*.045, mix(uA,uW,l*l), smoothstep(.10,-.10, d-.66*sqrt(l)));
          } else if(uMode == 3){
            // Split and slipped into strips on the beat.
            float s = floor(u.y*9.); float k = (hash21(vec2(s, floor(uBeat*2.)))-.5)*.22*uK; vec2 v = vec2(fract(u.x+k), u.y); c = vec3(feed(v+vec2(.014*uK,0.)).r, feed(v).g, feed(v-vec2(.014*uK,0.)).b)*1.3;
          } else if(uMode == 4){ vec2 v = vec2(abs(u.x-.5)*2., u.y); v.x = v.x*.5; c = feed(vec2(.25+v.x, u.y))*1.25; }
          else { vec2 v = vec2(.5 + uAside*.355 + (u.x-.5)*.27, u.y*.8+.1); c = texture(uContent, v).rgb*.95; }
          o = vec4(max(c,0.)*uLevel*.62, 1.);
        }`,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    q.frustumCulled = false;
    this.post.add(q);
  }

  /** `words`: the main wall is showing text right now. */
  update(run: Runner, sig: Signals, time: number, safe: boolean, words: boolean) {
    // A new shot every eight beats, sooner at a peak.
    const cue = run.cue;
    const peak = cue?.kind === 'drop' || cue?.kind === 'chorus';
    const k = Math.floor(run.beat / (peak ? 4 : 8)) + (cue?.visual ?? 0) * 13;
    if (k !== this.key) {
      this.key = k;
      this.shot = hash1(k * 1.37);
      this.t0 = time;
      const r = hash1(k * 2.11 + 4);
      this.mat.uniforms.uMode.value = !sig.playing ? 5 : r < 0.42 ? 0 : r < 0.6 ? 1 : r < 0.68 ? 2 : r < 0.78 ? (safe ? 0 : 3) : r < 0.88 ? 4 : 5;
    }
    const u = this.mat.uniforms;
    const p = run.pal.c;
    u.uA.value.set(p[0][0], p[0][1], p[0][2]);
    u.uB.value.set(p[1][0], p[1][1], p[1][2]);
    u.uW.value.set(p[3][0], p[3][1], p[3][2]);
    u.uK.value = sig.kick;
    u.uAside.value = words ? 1 : 0;
    u.uLevel.value = run.screen.level * (sig.playing ? 1 : 0.8);
    const s = U.uSrcCol.value[5];
    u.uHazeCol.value.set(s.x, s.y, s.z).multiplyScalar(0.045);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, perf: Performers, time: number) {
    const mode = this.mat.uniforms.uMode.value as number;
    // Half rate: nobody can tell on an LED wall, and it saves a scene pass.
    this.odd ^= 1;
    if (this.enabled && mode !== 5 && this.odd) {
      const c = this.cam;
      const h = perf.djHead;
      // Everything is measured from where the DJ stands.
      const [ox, , oz] = site.dj.at;
      const t = time - this.t0;
      const s = this.shot;
      const wob = (a: number, b: number) => Math.sin(time * a + b) * 0.05 + Math.sin(time * a * 2.3 + b * 2) * 0.02;
      if (perf.presence > 0.7 && s > 0.55) {
        // One dancer at a time: a face, or the body with the arms.
        const f = perf.faces[Math.floor(((s * 7.3) % 1) * perf.faces.length)];
        const side = f.x > 0 ? 1 : -1;
        const close = (s * 23.7) % 1 < 0.45;
        c.position.set(f.x * 0.86 + (t * 0.16 - 0.6) * side, f.y - (close ? 0.12 : 0.6), f.z + 7.4);
        this.aim.set(f.x, f.y - (close ? 0.1 : 0.14), f.z);
        c.fov = close ? 8.6 : 18.5;
      } else if (s < 0.2) {
        c.position.set(ox + 1.6 + t * 0.06, h.y - 0.1, oz + 7.08);
        this.aim.set(h.x * 0.6, h.y - 0.3, h.z);
        c.fov = 15;
      } else if (s < 0.4) {
        c.position.set(ox - 3.6 + t * 0.05, h.y + 0.5, oz + 4.78);
        this.aim.set(h.x * 0.6 + 0.1, h.y - 0.34, h.z);
        c.fov = 23;
      } else if (s < 0.6) {
        c.position.set(ox + 4.4 - t * 0.08, h.y - 0.7, oz + 6.58);
        this.aim.set(ox, h.y - 0.25, h.z);
        c.fov = 19;
      } else if (s < 0.8) {
        c.position.set(ox + 0.3, h.y - 1.0 + t * 0.05, oz + 8.38);
        this.aim.set(ox, h.y - 0.35, h.z);
        c.fov = 17 - Math.min(4, t * 0.5);
      } else {
        c.position.set(ox - 2.2, h.y + 1.7, oz + 2.88);
        this.aim.set(ox, h.y - 0.5, h.z + 0.4);
        c.fov = 36;
      }
      const shake = c.fov / 30;
      this.aim.x += wob(0.7, 1) * shake;
      this.aim.y += wob(0.9, 3) * shake;
      c.lookAt(this.aim);
      c.updateProjectionMatrix();
      c.updateMatrixWorld();
      this.saveCam.copy(U.uCam.value);
      this.saveFwd.copy(U.uCamFwd.value);
      U.uCam.value.copy(c.position);
      c.getWorldDirection(U.uCamFwd.value);
      renderer.setRenderTarget(this.raw);
      renderer.setClearColor(0x000000, 1);
      renderer.clear(true, true, false);
      renderer.render(scene, c);
      U.uCam.value.copy(this.saveCam);
      U.uCamFwd.value.copy(this.saveFwd);
    }
    renderer.setRenderTarget(this.out);
    renderer.render(this.post, this.ocam);
  }
}
