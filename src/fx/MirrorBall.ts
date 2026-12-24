import * as THREE from 'three';
import { pick } from '../render/shared';
import { G_COMMON, G_LIGHT } from '../render/glsl';
import { site, type Face } from '../venue/site';
import { hash1 } from '../core/math';
import type { Beams } from './Beams';
import type { LightMap } from './LightMap';

/** Radius of the model; the site scales it. */
const R = 1.25;
const N = 150;

/** A mirror ball that really scatters light: every facet beam is traced to where it lands. */
export class MirrorBall {
  readonly mesh: THREE.Group = new THREE.Group();
  private readonly dirs: [number, number, number, number][] = [];
  private readonly mat: THREE.ShaderMaterial;

  constructor() {
    for (let i = 0; i < N; i++) {
      const y = 1 - ((i + 0.5) / N) * 1.72;
      const a = i * 2.399963 + hash1(i) * 0.3;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      this.dirs.push([Math.cos(a) * r, y, Math.sin(a) * r, 0.5 + hash1(i * 3.3)]);
    }
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...pick('uTime', 'uCam', 'uLightMap', 'uLmRect', 'uScreenAvg', 'uSrcPos', 'uSrcCol', 'uAmbient'), uCol: { value: new THREE.Vector3() } },
      vertexShader: 'out vec3 vN; out vec3 vP; out vec3 vL; void main(){ vL = position; vec4 w = modelMatrix*vec4(position,1.); vP = w.xyz; vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*viewMatrix*w; }',
      fragmentShader: /* glsl */ `
        precision highp float; ${G_COMMON}${G_LIGHT} in vec3 vN; in vec3 vP; in vec3 vL; uniform vec3 uCam; uniform vec3 uCol; uniform float uTime; out vec4 o;
        void main(){
          vec3 l = normalize(vL); float la = asin(clamp(l.y,-1.,1.)); float rows = 22.; float r = floor(la/PI*rows); float cy = (r+.5)*PI/rows; float n = max(3., floor(cos(cy)*rows*2.)); float lo = atan(l.z,l.x)/TAU*n;
          vec2 f = vec2(fract(lo), fract(la/PI*rows)); float edge = step(.07,f.x)*step(.07,f.y); vec2 id = vec2(floor(lo), r); vec3 h = vec3(hash22(id),hash21(id+7.))-.5; 
          vec3 N = normalize(vN + h*.16); vec3 V = normalize(uCam-vP); vec3 R = reflect(-V,N);
          // Each tile mirrors a different patch of the show.
          vec3 env = vec3(0.); for(int i=0;i<NS;i++){ vec3 d = normalize(uSrcPos[i].xyz-vP); env += srcCol(i)*pow(max(dot(R,d),0.),28.)*1.4; }
          float sp = step(.965, hash21(id + floor(dot(R,vec3(3.1,5.7,4.3))*7.)));
          vec3 c = env + uCol*(.05 + sp*5.) + uAmbient; o = vec4(c*mix(.12,1.,edge), 1.);
        }`,
    });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 24), this.mat);
    ball.name = 'ball';
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 4, 5), new THREE.MeshBasicMaterial({ color: 0x050506 }));
    rope.position.y = R + 2;
    rope.name = 'rope';
    this.mesh.add(ball, rope);
    this.mesh.visible = false;
  }

  emit(level: number, t: number, col: readonly number[], beams: Beams, map: LightMap) {
    const B = site.ball;
    this.mesh.visible = !!B && (level > 0.01 || B.r < 1);
    if (!B || !this.mesh.visible) return;
    const P = B.at;
    const r = B.r;
    const size = r / R;
    const wide = B.reach < 60 ? 0.35 : 1;
    this.mesh.position.set(P[0], P[1], P[2]);
    this.mesh.scale.setScalar(size);
    this.mesh.children[0].rotation.y = -t * 0.35;
    this.mat.uniforms.uCol.value.set(col[0] * level, col[1] * level, col[2] * level);
    const a = t * 0.35;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const k = level * 0.95;
    if (level < 0.01) return;
    for (const [x, y, z, w] of this.dirs) {
      const dx = x * ca - z * sa;
      const dz = x * sa + z * ca;
      const len = site.castBeam(P[0], P[1], P[2], dx, y, dz, B.reach);
      const g = k * w * 0.62 * B.gain;
      beams.push(P[0] + dx * r, P[1] + y * r, P[2] + dz * r, dx, y, dz, col[0] * g, col[1] * g, col[2] * g, B.r * 0.04 * (B.reach < 60 ? 1.4 : 1), 0.0022, len, 0.5, 0.9, 0.009);
      const hx = P[0] + dx * len;
      const hy = P[1] + y * len;
      const hz = P[2] + dz * len;
      const face = site.face ? site.face(hx, hy, hz) : -1;
      const s = k * w * 2.2 * (B.reach < 60 ? 2 : 1);
      if (face >= 0) map.wall(face as Face, hx, hy, hz, dx, y, dz, 0.035 + len * 0.006, col[0] * s, col[1] * s, col[2] * s, 0.4);
      else if (len < B.reach - 1 && y < 0.15 && Math.abs(hy - site.surfaceY(hx, hz)) < 3) map.spot(hx, hz, dx, y, dz, 0.5 * wide * wide + len * 0.006, col[0] * s, col[1] * s, col[2] * s, 0.4);
    }
  }
}
