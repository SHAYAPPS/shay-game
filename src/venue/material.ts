import * as THREE from 'three';
import { pick } from '../render/shared';
import { G_COMMON, G_LIGHT, G_WALLS } from '../render/glsl';

interface Opts {
  /** Read the live light map (floor, stands). Structures only use the big sources. */
  lightMap?: boolean;
  /** Read the light that lands on the walls and ceiling of a closed room. */
  walls?: boolean;
  side?: THREE.Side;
  vertexHead?: string;
  vertexBody?: string;
  fragmentHead?: string;
  /** Runs before lighting. Can change `alb`, `N`, `emi`, `gl`, `sp`. */
  fragmentBody?: string;
  uniforms?: Record<string, THREE.IUniform>;
}

/** One lighting model for every solid thing in the venue. */
export function venueMaterial(o: Opts = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexColors: true,
    side: o.side ?? THREE.FrontSide,
    uniforms: {
      ...pick('uLightMap', 'uLmRect', 'uScreenAvg', 'uSrcPos', 'uSrcCol', 'uAmbient', 'uCam', 'uTime', 'uBeat'),
      ...(o.walls ? pick('uWallMap', 'uRoomA', 'uRoomB') : {}),
      ...o.uniforms,
    },
    vertexShader: /* glsl */ `
      precision highp float;
      in vec3 aMat;
      uniform float uTime; uniform float uBeat;
      out vec3 vP; out vec3 vN; out vec3 vC; out vec3 vM; out vec3 vL;
      ${o.vertexHead ?? ''}
      void main(){
        vec4 p = vec4(position, 1.); vec3 n = normal; vC = color; vM = aMat; vL = position;
        ${o.vertexBody ?? ''}
        #ifdef USE_INSTANCING
          p = instanceMatrix*p; n = mat3(instanceMatrix)*n;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vC *= instanceColor;
        #endif
        p = modelMatrix*p; n = mat3(modelMatrix)*n;
        vP = p.xyz; vN = n;
        gl_Position = projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${G_COMMON}${G_LIGHT}${o.walls ? G_WALLS : ''}
      uniform vec3 uCam; uniform float uTime; uniform float uBeat;
      in vec3 vP; in vec3 vN; in vec3 vC; in vec3 vM; in vec3 vL;
      out vec4 outColor;
      ${o.fragmentHead ?? ''}
      void main(){
        vec3 N = normalize(vN); if(!gl_FrontFacing) N = -N;
        vec3 V = normalize(uCam - vP);
        vec3 alb = vC; vec3 emi = vC*vM.z; float gl = vM.x, sp = vM.y;
        ${o.fragmentBody ?? ''}
        vec3 E = uAmbient*(.65+.35*N.y) + fromSources(vP, N, .12);
        ${o.lightMap ? 'E += fromAbove(vP)*(.25+.75*max(N.y,0.));' : ''}
        ${o.walls ? 'E += fromWalls(vP, N);' : ''}
        vec3 c = alb*E + specSources(vP, N, V, gl)*sp*(.25+alb*.75) + emi;
        outColor = vec4(c, 1.);
      }`,
  });
}
