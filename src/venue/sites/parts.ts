import * as THREE from 'three';
import type { RGB } from '../../core/math';
import { hash1, lerp, Rng } from '../../core/math';
import { pick, U } from '../../render/shared';
import { G_COMMON } from '../../render/glsl';
import { ledMaterial, ledPanel, mergePanels, type Canvas } from '../../screens/surface';
import { Geo, V3 } from '../geo';
import { venueMaterial } from '../material';
import type { HaloRing, P3 } from '../site';
import { STRIP, StripBuilder } from '../Strips';

/** Everything a touring crew unloads from the trucks, plus a few things every venue has lying around. */
export const BLACK: RGB = [0.012, 0.012, 0.014];
export const STEEL: RGB = [0.16, 0.165, 0.18];
export const ALU: RGB = [0.3, 0.31, 0.33];
export const DARK: RGB = [0.03, 0.031, 0.036];
export const CASE: RGB = [0.02, 0.02, 0.022];

export const TYPE = '"Sofia Sans Extra Condensed Variable", "Arial Narrow", sans-serif';

/** Loudspeaker cabinet standing on y, facing +z before turning. */
export function cabinet(g: Geo, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) {
  g.set(CASE, 16, 0.3).box(x, y + h / 2, z, w, h, d, yaw);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  g.set([0.045, 0.045, 0.05], 26, 0.35).box(x + s * (d / 2 + 0.008), y + h / 2, z + c * (d / 2 + 0.008), w * 0.92, h * 0.9, 0.016, yaw);
}

/** Subs on the floor with tops on them. */
export function paStack(g: Geo, x: number, y: number, z: number, yaw: number, k = 1, subs = 1, tops = 2) {
  let h = y;
  for (let i = 0; i < subs; i++) {
    cabinet(g, x, h, z, 1.05 * k, 0.68 * k, 0.8 * k, yaw);
    h += 0.7 * k;
  }
  for (let i = 0; i < tops; i++) {
    cabinet(g, x, h, z, 0.62 * k, 0.82 * k, 0.56 * k, yaw);
    h += 0.84 * k;
  }
}

/** Curved hang of loudspeakers. */
export function lineArray(g: Geo, x: number, top: number, z: number, n: number, yaw: number, k = 1) {
  let y = top;
  let zz = 0;
  let tilt = 0;
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    tilt += 0.004 + i * 0.0019;
    m.makeRotationY(yaw).multiply(new THREE.Matrix4().makeTranslation(0, 0, zz)).multiply(new THREE.Matrix4().makeRotationX(tilt));
    m.elements[12] += x;
    m.elements[13] += y;
    m.elements[14] += z;
    g.transform(m);
    g.set(CASE, 18, 0.35).box(0, 0, 0, 1.3 * k, 0.35 * k, 0.6 * k);
    g.set([0.05, 0.05, 0.055], 30, 0.3).box(0, 0, 0.31 * k, 1.18 * k, 0.26 * k, 0.03 * k);
    y -= 0.39 * k * Math.cos(tilt);
    zz -= 0.39 * k * Math.sin(tilt);
  }
  g.transform(null);
}

/** Table with two players and a mixer. `at` is where the DJ's feet are. */
export function djTable(g: Geo, at: P3, k: number, w = 2.6, floor = at[1]) {
  const [x, y, z] = at;
  const top = y + 0.79 * k;
  g.set([0.014, 0.014, 0.017], 30, 0.4).box(x, (top + floor) / 2 - 0.02, z + 0.9 * k, w, top - floor - 0.04, 0.72 * k);
  g.set([0.02, 0.02, 0.024], 80, 0.7).box(x, top - 0.015, z + 0.86 * k, w + 0.14, 0.03, 0.92 * k);
  for (const [dx, dw] of [[-0.62, 0.4], [0, 0.34], [0.62, 0.4]]) {
    const cx = x + dx * k;
    g.set([0.03, 0.03, 0.035], 50, 0.6).box(cx, top + 0.055 * k, z + 0.8 * k, dw * k, 0.11 * k, 0.44 * k);
    if (dx) {
      // Platter ring and screen.
      g.set([0.1, 0.5, 1.0], 10, 0, 1.2).cyl(cx, top + 0.111 * k, z + 0.74 * k, 0.115 * k, 0.004, 20);
      g.set([0.02, 0.02, 0.022], 40, 0.6).cyl(cx, top + 0.113 * k, z + 0.74 * k, 0.098 * k, 0.006, 20);
      g.set([0.3, 0.75, 1.0], 10, 0, 1.3).box(cx, top + 0.135 * k, z + 0.97 * k, 0.2 * k, 0.03 * k, 0.1 * k);
      g.set([1.0, 0.45, 0.1], 10, 0, 2).box(cx - 0.13 * k, top + 0.114 * k, z + 0.62 * k, 0.03 * k, 0.012, 0.03 * k);
      g.set([0.1, 1.0, 0.3], 10, 0, 1.6).box(cx - 0.085 * k, top + 0.114 * k, z + 0.62 * k, 0.03 * k, 0.012, 0.03 * k);
    } else {
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) g.set(j === 0 && i % 2 ? [1, 0.3, 0.1] : [0.6, 0.65, 0.7], 20, 0.4, j === 0 ? 1.1 : 0.08).cyl(cx + (i - 1.5) * 0.07 * k, top + 0.11 * k, z + (0.68 + j * 0.075) * k, 0.013 * k, 0.018 * k, 8);
    }
  }
}

/** Monitor wedge on the floor, tilted back at the performer. */
export function wedge(g: Geo, x: number, y: number, z: number, yaw: number, k = 1) {
  const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  g.transform(m).set(CASE, 16, 0.3);
  const w = 0.3 * k, h = 0.36 * k, d = 0.26 * k;
  g.quad([-w, 0, d], [w, 0, d], [w, h, -d * 0.2], [-w, h, -d * 0.2]);
  g.quad([w, 0, -d], [-w, 0, -d], [-w, h, -d * 0.2], [w, h, -d * 0.2]);
  g.quad([w, 0, d], [w, 0, -d], [w, h, -d * 0.2], [w, h, -d * 0.2]);
  g.quad([-w, 0, -d], [-w, 0, d], [-w, h, -d * 0.2], [-w, h, -d * 0.2]);
  g.transform(null);
}

/** Steel crowd barrier along x. */
export function barrier(g: Geo, x0: number, x1: number, z: number, h = 1.1) {
  g.set(ALU, 40, 0.5);
  g.bar(V3(x0, h, z), V3(x1, h, z), 0.03, 6);
  const n = Math.max(1, Math.round(Math.abs(x1 - x0) / 1.05));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    g.bar(V3(x, 0, z), V3(x, h, z), 0.022, 5);
    g.bar(V3(x, h * 0.9, z), V3(x, 0.02, z - 0.75), 0.018, 4);
  }
  g.set([0.05, 0.051, 0.056], 24, 0.3).box((x0 + x1) / 2, h * 0.48, z, Math.abs(x1 - x0), h * 0.86, 0.02);
}

/** Straight truss with its hanging points. */
export function hang(g: Geo, x0: number, x1: number, y: number, z: number, size: number, roof: number) {
  g.set(ALU, 40, 0.5).truss([V3(x0, y, z), V3(x1, y, z)], size, size * 1.6, size * 0.055, size * 0.028);
  g.set(DARK, 20, 0.3);
  const n = Math.max(2, Math.round((x1 - x0) / 5) + 1);
  for (let i = 0; i < n; i++) {
    const x = x0 + ((x1 - x0) * (i + 0.5)) / n;
    g.bar(V3(x, y + size / 2, z), V3(x, roof, z), 0.012 + size * 0.012, 4);
  }
}

/** The part of the picture that belongs behind the DJ, stretched to a wall of this size. */
export function canvasFor(cx: number, y0: number, w: number): Canvas {
  const s = w / 36;
  return [cx - 42 * s, cx + 42 * s, y0 - 2.8 * s, y0 + 22.2 * s];
}

export interface Wall {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  yaw?: number;
}
/** LED panels sharing one picture. */
export function ledWalls(list: Wall[], canvas: Canvas, pitch: number): THREE.Mesh {
  const m = new THREE.Mesh(mergePanels(list.map((p) => ledPanel(p.x, p.y, p.z, p.w, p.h, p.yaw ?? 0, 'world', canvas))), ledMaterial('content', pitch));
  m.frustumCulled = false;
  return m;
}
/** Side screens with the camera feed. */
export function feedScreens(list: Wall[], pitch: number): THREE.Mesh {
  const m = new THREE.Mesh(mergePanels(list.map((p) => ledPanel(p.x, p.y, p.z, p.w, p.h, p.yaw ?? 0, 'local'))), ledMaterial('imag', pitch));
  m.frustumCulled = false;
  return m;
}

/** Shader pieces for polished floors that mirror one LED wall. */
export function mirrorOf(w: Wall | null, canvas: Canvas) {
  return {
    uniforms: {
      uContent: U.uContent,
      uScreenGain: U.uScreenGain,
      uMirA: { value: w ? new THREE.Vector4(w.x - w.w / 2, w.y - w.h / 2, w.x + w.w / 2, w.y + w.h / 2) : new THREE.Vector4(0, 0, -1, -1) },
      uMirB: { value: new THREE.Vector4(canvas[0], canvas[2], 1 / (canvas[1] - canvas[0]), 1 / (canvas[3] - canvas[2])) },
      uMirZ: { value: w ? w.z : 0 },
    },
    head: /* glsl */ `
      uniform sampler2D uContent; uniform float uScreenGain; uniform vec4 uMirA; uniform vec4 uMirB; uniform float uMirZ;
      vec3 mirrorWall(vec3 P, vec3 V, vec3 N, float rough){
        if(uMirA.z < uMirA.x) return vec3(0.);
        vec3 R = reflect(-V, N); if(R.z > -1e-3) return vec3(0.);
        float t = (uMirZ - P.z)/R.z; if(t < 0.) return vec3(0.);
        vec2 p = P.xy + R.xy*t; float s = .02 + rough*t;
        vec2 a = smoothstep(uMirA.xy-s, uMirA.xy+s, p)*smoothstep(uMirA.zw+s, uMirA.zw-s, p);
        float lod = log2(max(s*uMirB.z*1024., 1.));
        return textureLod(uContent, (p-uMirB.xy)*uMirB.zw, lod).rgb*uScreenGain*a.x*a.y;
      }`,
  };
}

const drawn: (() => void)[] = [];
let ready = false;
/** Lettering looks right only once the typeface has arrived. */
function withType(f: () => void) {
  f();
  if (ready) return;
  drawn.push(f);
  if (drawn.length === 1)
    void Promise.all(['900 80px ' + TYPE, '700 80px ' + TYPE].map((q) => document.fonts.load(q)))
      .then(() => {
        ready = true;
        for (const q of drawn.splice(0)) q();
      })
      .catch(() => {});
}

export function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, mips = true): THREE.CanvasTexture {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  const c = el.getContext('2d')!;
  const t = new THREE.CanvasTexture(el);
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.anisotropy = 4;
  withType(() => {
    c.save();
    c.clearRect(0, 0, w, h);
    draw(c, w, h);
    c.restore();
    t.needsUpdate = true;
  });
  return t;
}

/** Shrink the type until the words fit the width. */
export function fitType(c: CanvasRenderingContext2D, text: string, weight: number, size: number, max: number) {
  let s = size;
  do {
    c.font = `${weight} ${s}px ${TYPE}`;
    if (c.measureText(text).width <= max) break;
    s *= 0.94;
  } while (s > 8);
  return s;
}

/** Bent glass tubes: lettering that glows, with the odd flicker. Lies flat on whatever is behind it. */
export function neon(text: string, x: number, y: number, z: number, w: number, color: RGB, yaw = 0, lv = 1): THREE.Mesh {
  const W = 1024;
  const H = 256;
  const t = paint(W, H, (c) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, W, H);
    const s = fitType(c, text, 700, 176, W * 0.86);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.globalCompositeOperation = 'lighter';
    // Red carries the glow, green the tube itself. Only the shadows are drawn, which every browser blurs alike.
    const cy = H / 2 + s * 0.04;
    c.shadowOffsetX = W * 2;
    for (const [blur, a, lw] of [[80, 0.9, 16], [34, 0.8, 9], [10, 0.8, 6]] as const) {
      c.shadowColor = `rgba(255,0,0,${a})`;
      c.shadowBlur = blur;
      c.strokeStyle = '#000';
      c.lineWidth = lw;
      c.strokeText(text, W / 2 - W * 2, cy);
    }
    c.shadowColor = 'transparent';
    c.shadowOffsetX = 0;
    c.strokeStyle = 'rgb(0,255,0)';
    c.lineWidth = Math.max(3, s * 0.026);
    c.strokeText(text, W / 2, cy);
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, (w * H) / W),
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { t: { value: t }, uCol: { value: new THREE.Vector3(...color) }, uLv: { value: lv }, uTime: U.uTime, uSeed: { value: hash1(x * 3.1 + z) } },
      vertexShader: 'out vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */ `
        precision highp float; ${G_COMMON} in vec2 vU; uniform sampler2D t; uniform vec3 uCol; uniform float uLv; uniform float uTime; uniform float uSeed; out vec4 o;
        void main(){
          vec2 k = texture(t, vU).rg; float q = floor(uTime*17. + uSeed*50.);
          float on = 1.-.75*step(.94, hash11(floor(uTime*.21)+uSeed*9.))*step(.5, hash11(q));
          o = vec4((uCol*k.r*k.r*.6 + mix(uCol, vec3(1.), .34)*k.g*3.)*uLv*on, 1.);
        }`,
    }),
  );
  m.position.set(x, y, z);
  m.rotation.y = yaw;
  m.renderOrder = 3;
  return m;
}

/** A flat printed thing (cloth, paper, board) lit by the room. Emissive when `glow` is set. */
export function printed(t: THREE.Texture, quads: { at: P3; w: number; h: number; yaw?: number; roll?: number; uv?: readonly [number, number, number, number] }[], o: { walls?: boolean; map?: boolean; glow?: number; gloss?: number; side?: THREE.Side; body?: string } = {}): THREE.Mesh {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], mat: number[] = [], idx: number[] = [];
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  for (const q of quads) {
    m.makeRotationY(q.yaw ?? 0).multiply(new THREE.Matrix4().makeRotationZ(q.roll ?? 0));
    const b = pos.length / 3;
    const [u0, v0, u1, v1] = q.uv ?? [0, 0, 1, 1];
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      v.set((sx * q.w) / 2, (sy * q.h) / 2, 0).applyMatrix4(m);
      pos.push(v.x + q.at[0], v.y + q.at[1], v.z + q.at[2]);
      v.set(0, 0, 1).transformDirection(m);
      nor.push(v.x, v.y, v.z);
      uv.push(sx < 0 ? u0 : u1, sy < 0 ? v0 : v1);
      col.push(1, 1, 1);
      mat.push(o.gloss ?? 10, 0.1, 0);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aMat', new THREE.Float32BufferAttribute(mat, 3));
  g.setIndex(idx);
  return new THREE.Mesh(
    g,
    venueMaterial({
      walls: o.walls,
      lightMap: o.map,
      side: o.side,
      uniforms: { tMap: { value: t }, uGlow: { value: o.glow ?? 0 } },
      vertexHead: 'out vec2 vT;',
      vertexBody: 'vT = uv;',
      fragmentHead: 'in vec2 vT; uniform sampler2D tMap; uniform float uGlow;',
      fragmentBody: `vec4 tx = texture(tMap, vT); if(tx.a < .4) discard; alb = pow(tx.rgb, vec3(2.2))*.82; emi = alb*uGlow; ${o.body ?? ''}`,
    }),
  );
}

export interface Bulb {
  p: P3;
  c: RGB;
  /** Radius in metres. */
  r: number;
}
export type BulbGroup = { mesh: THREE.Mesh; level: { value: number } };
/** Lots of little lamps: fairy lights, marquee bulbs, bottles behind a bar. They twinkle or run if asked to. */
export function bulbs(list: Bulb[], mode: 'steady' | 'twinkle' | 'run' = 'steady', gain = 1): BulbGroup {
  const g = new THREE.InstancedBufferGeometry();
  const s = new THREE.IcosahedronGeometry(1, 1);
  g.setAttribute('position', s.attributes.position);
  g.setAttribute('normal', s.attributes.normal);
  const at = new Float32Array(list.length * 4);
  const co = new Float32Array(list.length * 4);
  list.forEach((b, i) => {
    at.set([...b.p, b.r], i * 4);
    co.set([...b.c, i], i * 4);
  });
  g.setAttribute('iA', new THREE.InstancedBufferAttribute(at, 4));
  g.setAttribute('iB', new THREE.InstancedBufferAttribute(co, 4));
  g.instanceCount = list.length;
  const level = { value: gain };
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...pick('uTime', 'uBeat', 'uCam', 'uRes'), uLv: level, uMode: { value: mode === 'steady' ? 0 : mode === 'twinkle' ? 1 : 2 } },
      vertexShader: /* glsl */ `
        precision highp float; ${G_COMMON} in vec4 iA; in vec4 iB; uniform float uTime; uniform float uBeat; uniform vec3 uCam; uniform vec2 uRes; uniform float uLv; uniform int uMode; out vec3 vC; out vec3 vN; out vec3 vV;
        void main(){
          float d = length(uCam - (modelMatrix*vec4(iA.xyz, 1.)).xyz); float r0 = iA.w; float px = d*1.1/(uRes.y*projectionMatrix[1][1]);
          // Never thinner than a pixel: dim instead of flickering.
          float r = max(r0, px); float k = (r0*r0)/(r*r);
          float a = uMode == 0 ? 1. : uMode == 1 ? .55+.45*sin(uTime*(1.+hash11(iB.w))*2.+iB.w*2.4) : .25+.75*step(.5, fract(iB.w/6. - uBeat));
          vC = iB.rgb*uLv*a*k; vN = normal; vec3 p = (modelMatrix*vec4(iA.xyz, 1.)).xyz + position*r; vV = normalize(uCam - p);
          gl_Position = projectionMatrix*viewMatrix*vec4(p,1.);
        }`,
      fragmentShader: `precision highp float; in vec3 vC; in vec3 vN; in vec3 vV; out vec4 o; void main(){ float c = max(dot(normalize(vN), normalize(vV)), 0.); o = vec4(vC*(.35+.65*c*c), 1.); }`,
    }),
  );
  mesh.frustumCulled = false;
  return { mesh, level };
}

/** A rope of lamps sagging between points. */
export function festoon(a: P3, b: P3, n: number, sag: number, c: RGB, r: number, out: Bulb[], g?: Geo) {
  const P = (t: number) => V3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t);
  for (let i = 0; i < n; i++) {
    const p = P((i + 0.5) / n);
    out.push({ p: [p.x, p.y - r, p.z], c, r });
  }
  if (g) {
    g.set([0.01, 0.01, 0.011], 8, 0.05);
    const m = Math.max(4, Math.round(n / 3));
    for (let i = 0; i < m; i++) g.bar(P(i / m), P((i + 1) / m), 0.012, 3);
  }
}

const BANDS = ['NIGHT BUS', 'VELVET STATIC', 'PAPER TIGERS', 'LOW TIDE', 'THE SPARE KEYS', 'MOTH CLUB', 'HOT WIRES', 'SALT & SMOKE', 'TINY RIOTS', 'GHOST TRAM', 'DESERT RADIO', 'SECOND SUN'];
const PAPERS = ['#e9e2cf', '#f2c230', '#e4552f', '#1f2a44', '#d9d9d6', '#2d6a4f', '#c43c5d', '#efe7dc'];
/** Four by two sheet of gig posters. */
export function posterSheet(name: string, seed = 5): THREE.CanvasTexture {
  return paint(1024, 1024, (c) => {
    const r = new Rng(seed);
    for (let i = 0; i < 8; i++) {
      const x = (i % 4) * 256;
      const y = Math.floor(i / 4) * 512;
      const w = 256;
      const h = 362;
      c.save();
      c.beginPath();
      c.rect(x, y, w, h);
      c.clip();
      const bg = PAPERS[(i * 3 + seed) % PAPERS.length];
      const light = !['#1f2a44', '#2d6a4f', '#c43c5d', '#e4552f'].includes(bg);
      const ink = light ? '#17161a' : '#f3ecdc';
      c.fillStyle = bg;
      c.fillRect(x, y, w, h);
      const acc = light ? ['#d5321f', '#1c4fa3', '#17161a'][i % 3] : ['#f2c230', '#f3ecdc'][i % 2];
      c.fillStyle = acc;
      const kind = (i + seed) % 5;
      if (kind === 0) for (let k = 0; k < 9; k++) c.fillRect(x + 18, y + 120 + k * 15, 220 * (0.35 + 0.65 * Math.abs(Math.sin(k * 1.3))), 7);
      else if (kind === 1) { c.beginPath(); c.arc(x + 128, y + 190, 74, 0, 7); c.fill(); c.fillStyle = bg; c.beginPath(); c.arc(x + 152, y + 172, 60, 0, 7); c.fill(); }
      else if (kind === 2) for (let k = 0; k < 7; k++) { c.beginPath(); c.arc(x + 128, y + 260, 20 + k * 20, Math.PI, 0); c.lineWidth = 8; c.strokeStyle = k % 2 ? acc : ink; c.stroke(); }
      else if (kind === 3) { c.beginPath(); for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 - 1.57; const q = k % 2 ? 34 : 86; c.lineTo(x + 128 + Math.cos(a) * q, y + 196 + Math.sin(a) * q); } c.fill(); }
      else for (let k = 0; k < 26; k++) c.fillRect(x + r.range(14, 226), y + r.range(110, 268), r.range(6, 30), r.range(6, 30));
      c.fillStyle = ink;
      c.textAlign = 'left';
      c.textBaseline = 'alphabetic';
      const band = i === 0 ? name.toUpperCase() : BANDS[(i * 5 + seed * 3) % BANDS.length];
      const s = fitType(c, band, 900, 92, 224);
      c.fillText(band, x + 16, y + 24 + s * 0.72);
      c.font = `700 26px ${TYPE}`;
      c.fillText(i === 0 ? 'TONIGHT, DOORS 21:00' : `${['FRI', 'SAT', 'THU'][i % 3]} ${r.int(2, 28)} ${['OCT', 'NOV', 'DEC', 'JAN'][i % 4]}, 22:00`, x + 16, y + h - 46);
      c.font = `500 20px ${TYPE}`;
      c.fillText(i === 0 ? 'ONE NIGHT ONLY' : ['ALL NIGHT LONG', 'TICKETS AT THE DOOR', 'WITH GUESTS', 'FREE BEFORE 11'][i % 4], x + 16, y + h - 20);
      // Creases and wear.
      c.globalAlpha = 0.16;
      c.strokeStyle = light ? '#6b6353' : '#000';
      c.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        c.beginPath();
        const q = r.range(0.2, 0.8);
        if (k % 2) { c.moveTo(x, y + h * q); c.lineTo(x + w, y + h * q + r.range(-10, 10)); }
        else { c.moveTo(x + w * q, y); c.lineTo(x + w * q + r.range(-8, 8), y + h); }
        c.stroke();
      }
      c.restore();
    }
  });
}
/** Where poster i sits on the sheet. */
export const posterUV = (i: number): readonly [number, number, number, number] => {
  const u = (i % 4) / 4;
  const v = Math.floor(i / 4) / 2;
  return [u + 0.002, 1 - v - 362 / 1024 + 0.002, u + 0.248, 1 - v - 0.002];
};

/** Letters made of light bulbs, the way showmen have always done it. */
export function marquee(text: string, at: P3, w: number, h: number, gap: number, c: RGB, r: number, mode: 'steady' | 'twinkle' | 'run' = 'steady'): BulbGroup {
  const nx = Math.floor(w / gap);
  const ny = Math.floor(h / gap);
  const list: Bulb[] = Array.from({ length: Math.round(nx * ny * 0.62) }, () => ({ p: [at[0], -50, at[2]], c, r }));
  const group = bulbs(list, mode);
  const el = document.createElement('canvas');
  const q = 6;
  el.width = nx * q;
  el.height = ny * q;
  const k = el.getContext('2d', { willReadFrequently: true })!;
  withType(() => {
    k.clearRect(0, 0, el.width, el.height);
    const s = fitType(k, text, 900, el.height * 1.28, el.width);
    k.textAlign = 'center';
    k.textBaseline = 'middle';
    k.fillText(text, el.width / 2, el.height / 2 + s * 0.05);
    const px = k.getImageData(0, 0, el.width, el.height).data;
    const a = group.mesh.geometry.getAttribute('iA') as THREE.InstancedBufferAttribute;
    let n = 0;
    for (let j = 0; j < ny && n < list.length; j++)
      for (let i = 0; i < nx && n < list.length; i++) {
        if (px[((j * q + q / 2) * el.width + i * q + q / 2) * 4 + 3] < 128) continue;
        a.setXYZW(n++, at[0] + (i - (nx - 1) / 2) * gap, at[1] - (j - (ny - 1) / 2) * gap, at[2], r);
      }
    (group.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    a.needsUpdate = true;
  });
  return group;
}

/** Motorised light rings, smaller sisters of the stadium's. */
export function haloRings(radii: number[], y: number, z: number, into: THREE.Group): { halos: HaloRing[]; update: () => void } {
  const halos: HaloRing[] = [];
  const steel = venueMaterial();
  radii.forEach((r, k) => {
    const group = new THREE.Group();
    const n = 40 + k * 12;
    const at = (i: number, rr: number, yy: number) => V3(Math.cos((i / n) * Math.PI * 2) * rr, yy, Math.sin((i / n) * Math.PI * 2) * rr);
    const g = new Geo().set(ALU, 40, 0.5).truss(Array.from({ length: n }, (_, i) => at(i, r, 0)), 0.32, 0.55, 0.02, 0.01, true, V3(0, 1, 0));
    const s = new StripBuilder();
    s.path(Array.from({ length: n }, (_, i) => at(i, r + 0.22, 0)), 0.17, STRIP.halo, V3(0, 1, 0), true);
    s.path(Array.from({ length: n }, (_, i) => at(i, r - 0.22, 0)), 0.17, STRIP.halo, V3(0, 1, 0), true);
    s.path(Array.from({ length: n }, (_, i) => at(i, r, -0.21)), 0.12, STRIP.halo, (i) => at(i, 1, 0), true);
    const m = new THREE.Mesh(g.build(), steel);
    const l = s.build();
    m.frustumCulled = l.frustumCulled = false;
    group.add(m, l);
    into.add(group);
    halos.push({ group, radius: r, y: 0, tilt: 0.42, roll: 0 });
  });
  const update = () => {
    for (const h of halos) {
      h.group.position.set(0, y + h.y * 0.5, z);
      h.group.rotation.set(-h.tilt, 0, h.roll);
      h.group.updateMatrixWorld();
    }
  };
  update();
  return { halos, update };
}

/** Cloth on a pole, moving in the wind. `y` is the foot of the pole. */
export interface Flag {
  x: number;
  y: number;
  z: number;
  pole: number;
  w: number;
  h: number;
  yaw: number;
  a: RGB;
  b: RGB;
}
export function flags(list: Flag[], poles: Geo): THREE.Mesh {
  const nx = 7, ny = 10;
  const pos: number[] = [], nor: number[] = [], col: number[] = [], mat: number[] = [], base: number[] = [], idx: number[] = [];
  list.forEach((f, k) => {
    poles.set([0.2, 0.2, 0.21], 30, 0.3).bar(V3(f.x, f.y, f.z), V3(f.x, f.y + f.pole, f.z), 0.022 + f.pole * 0.002, 5);
    const o = pos.length / 3;
    const cx = Math.cos(f.yaw), sz = -Math.sin(f.yaw);
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const u = i / nx, v = j / ny;
        // The tail of the flag is cut at an angle.
        pos.push(u * f.w, f.y + f.pole - v * f.h * (1 - 0.18 * u), v);
        nor.push(-sz, 0, cx);
        const c = v < 0.72 - 0.25 * u ? f.a : f.b;
        col.push(...c);
        mat.push(8, 0.05, 0);
        base.push(f.x, f.z, f.yaw, k + 1);
      }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = o + j * (nx + 1) + i; idx.push(q, q + nx + 1, q + 1, q + 1, q + nx + 1, q + nx + 2); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aMat', new THREE.Float32BufferAttribute(mat, 3));
  g.setAttribute('aF', new THREE.Float32BufferAttribute(base, 4));
  g.setIndex(idx);
  const m = new THREE.Mesh(
    g,
    venueMaterial({
      lightMap: true,
      side: THREE.DoubleSide,
      vertexHead: 'in vec4 aF;',
      vertexBody: /* glsl */ `
        float u = p.x, w = uTime*(3.1+.6*sin(aF.w*7.)) + aF.w*2.4; float gust = .65+.35*sin(uTime*.5+aF.w);
        float s = sin(u*2.6 - w + p.z*1.6), q = (.10+.16*u)*gust; float e = aF.z + .16*sin(uTime*.35+aF.w*3.);
        vec2 dir = vec2(cos(e), -sin(e)); vec2 off = vec2(-dir.y, dir.x);
        n = normalize(vec3(off.x, 0., off.y) - vec3(dir.x,0.,dir.y)*cos(u*2.6 - w + p.z*1.6)*q*2.6);
        p.y -= (.10 + .06*sin(w*.5))*u*u*(1.-gust*.6);
        p = vec4(aF.x + dir.x*u*.96 + off.x*s*q, p.y, aF.y + dir.y*u*.96 + off.y*s*q, 1.);`,
      // Thin cloth lets the light through.
      fragmentBody: 'emi = alb*(fromSources(vP, -N, .3)*.45 + uAmbient*.5);',
    }),
  );
  m.frustumCulled = false;
  return m;
}

/** Spread a list of flags along a line. */
export const flagRow = (n: number, f: (i: number, t: number) => Flag): Flag[] => Array.from({ length: n }, (_, i) => f(i, n > 1 ? i / (n - 1) : 0.5));
export const mixRGB = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** A curved surface given as a function of two parameters. `face` says which side is the front. */
export function sheet(g: Geo, pt: (u: number, v: number) => P3, nu: number, nv: number, face: (p: P3) => P3) {
  const base = g.vertexCount;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  let flip = false;
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const p = pt(i / nu, j / nv);
      const e = 0.35;
      const q0 = pt((i - e) / nu, j / nv), q1 = pt((i + e) / nu, j / nv), r0 = pt(i / nu, (j - e) / nv), r1 = pt(i / nu, (j + e) / nv);
      a.set(q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]);
      b.set(r1[0] - r0[0], r1[1] - r0[1], r1[2] - r0[2]);
      n.crossVectors(a, b).normalize();
      const f = face(p);
      const back = n.x * f[0] + n.y * f[1] + n.z * f[2] < 0;
      if (back) n.negate();
      if (i === nu >> 1 && j === nv >> 1) flip = back;
      g.vert(p[0], p[1], p[2], n.x, n.y, n.z);
    }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const o = base + j * (nu + 1) + i;
      const c = o + nu + 1;
      if (flip) {
        g.tri(o, c + 1, o + 1);
        g.tri(o, c, c + 1);
      } else {
        g.tri(o, o + 1, c + 1);
        g.tri(o, c + 1, c);
      }
    }
}
