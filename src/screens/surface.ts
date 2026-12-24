import * as THREE from 'three';
import { pick } from '../render/shared';
import { G_COMMON, G_LIGHT } from '../render/glsl';
import { SCREEN, WING } from '../venue/layout';

const f = (n: number) => n.toFixed(4);

/** Which parts of the plane behind the stage are LED. Used for reflections in the deck. */
export const G_LEDMASK = /* glsl */ `
uniform sampler2D uContent; uniform float uScreenGain;
const float TOPS[${WING.count}] = float[${WING.count}](${WING.tops.map(f).join(',')});
const vec4 CANVAS = vec4(${f(SCREEN.cx0)}, ${f(SCREEN.cy0)}, ${f(1 / (SCREEN.cx1 - SCREEN.cx0))}, ${f(1 / (SCREEN.cy1 - SCREEN.cy0))});
float ledMask(vec2 p, float s){
  float m = smoothstep(${f(SCREEN.halfW)}+s, ${f(SCREEN.halfW)}-s, abs(p.x))*smoothstep(${f(SCREEN.y0)}-s, ${f(SCREEN.y0)}+s, p.y)*smoothstep(${f(SCREEN.y1)}+s, ${f(SCREEN.y1)}-s, p.y);
  float i = floor((abs(p.x) - ${f(WING.x0 - WING.step / 2)})/${f(WING.step)});
  if(i >= 0. && i < ${f(WING.count)}){
    float cx = ${f(WING.x0)} + i*${f(WING.step)};
    float top = TOPS[int(i)];
    m = max(m, smoothstep(${f(WING.w / 2)}+s, ${f(WING.w / 2)}-s, abs(abs(p.x)-cx))*smoothstep(${f(WING.y0)}-s, ${f(WING.y0)}+s, p.y)*smoothstep(top+s, top-s, p.y));
  }
  return m;
}
vec3 contentAt(vec2 p, float lod){ return textureLod(uContent, (p-CANVAS.xy)*CANVAS.zw, lod).rgb*uScreenGain; }
`;

/** An LED wall: visible diodes up close, slight cabinet mismatch, dimmer from the side. */
export function ledMaterial(source: 'content' | 'imag', pitch = 0.045): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      ...pick('uContent', 'uImag', 'uScreenGain', 'uCam', 'uLightMap', 'uLmRect', 'uScreenAvg', 'uSrcPos', 'uSrcCol', 'uAmbient'),
      uPitch: { value: pitch },
    },
    vertexShader: /* glsl */ `
      in vec2 aLocal;
      out vec3 vP; out vec2 vL; out vec2 vUv; out vec3 vN;
      void main(){ vec4 p = modelMatrix*vec4(position,1.); vP = p.xyz; vL = aLocal; vUv = uv; vN = mat3(modelMatrix)*normal; gl_Position = projectionMatrix*viewMatrix*p; }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${G_COMMON}${G_LIGHT}
      uniform sampler2D uContent; uniform sampler2D uImag; uniform float uScreenGain; uniform vec3 uCam; uniform float uPitch;
      in vec3 vP; in vec2 vL; in vec2 vUv; in vec3 vN; out vec4 o;
      void main(){
        vec2 px = vL/uPitch; vec2 cell = (floor(px)+.5)*uPitch - vL;
        float fw = max(fwidth(px.x), fwidth(px.y));
        float close = 1.-smoothstep(.22,.6,fw);
        // Snap to the diode grid when near enough to see it.
        vec2 uv = vUv + (dFdx(vUv)*0.) ;
        vec3 c = ${source === 'content' ? 'texture(uContent, uv).rgb' : 'texture(uImag, uv).rgb'};
        // A diode cannot be brighter than full on; keep its colour when the picture asks for more.
        float mx = max(c.r, max(c.g, c.b)); if(mx > .55) c *= (.55 + .45*(1.-exp((.55-mx)/.45)))/mx;
        vec2 q = fract(px)-.5; float r = length(q);
        float dotm = smoothstep(.46,.22,r)*2.3;
        c *= mix(1., dotm, close*.85);
        vec2 cab = vL/1.0; vec2 cid = floor(cab); vec2 cf = fract(cab);
        c *= .955 + .09*hash21(cid+7.3);
        float seamW = clamp(max(fwidth(cab.x),fwidth(cab.y)), .006, .5);
        float seam = smoothstep(0., seamW*1.2, min(min(cf.x,1.-cf.x),min(cf.y,1.-cf.y)));
        c *= mix(1., seam, .30*(1.-smoothstep(.04,.25,seamW)));
        vec3 V = normalize(uCam-vP); vec3 N = normalize(vN);
        float nv = max(dot(N,V),0.);
        c *= uScreenGain*(.45+.55*smoothstep(0.,.55,nv));
        vec3 E = uAmbient + fromSources(vP, N, 0.)*.5;
        c += E*.012;
        o = vec4(c, 1.);
      }`,
  });
}

/** The rectangle on stage that the picture is stretched across: left, right, bottom, top. */
export type Canvas = readonly [number, number, number, number];
const STADIUM_CANVAS: Canvas = [SCREEN.cx0, SCREEN.cx1, SCREEN.cy0, SCREEN.cy1];

/** LED panel as a flat rectangle, UV-mapped by its place in the world so visuals span the stage. */
export function ledPanel(cx: number, cy: number, cz: number, w: number, h: number, yaw: number, mode: 'world' | 'local', canvas = STADIUM_CANVAS): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const p = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const loc = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const lx = p.getX(i);
    const ly = p.getY(i);
    loc[i * 2] = lx + w / 2;
    loc[i * 2 + 1] = ly + h / 2;
    if (mode === 'world')
      uv.setXY(i, (cx + lx - canvas[0]) / (canvas[1] - canvas[0]), (cy + ly - canvas[2]) / (canvas[3] - canvas[2]));
  }
  g.setAttribute('aLocal', new THREE.BufferAttribute(loc, 2));
  g.rotateY(yaw);
  g.translate(cx, cy, cz);
  return g;
}

export function mergePanels(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const names = ['position', 'normal', 'uv', 'aLocal'];
  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const size = list[0].attributes[n].itemSize;
    const data: number[] = [];
    for (const g of list) data.push(...(g.attributes[n].array as Float32Array));
    out.setAttribute(n, new THREE.Float32BufferAttribute(data, size));
  }
  const idx: number[] = [];
  let base = 0;
  for (const g of list) {
    for (const i of g.index!.array) idx.push(i + base);
    base += g.attributes.position.count;
  }
  out.setIndex(idx);
  return out;
}
