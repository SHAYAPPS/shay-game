import * as THREE from 'three';
import { clamp, lerp, Rng, smooth, type RGB } from '../../core/math';
import { frame, put, type Move } from '../../camera/moves';
import { pick } from '../../render/shared';
import { G_COMMON } from '../../render/glsl';
import { Geo, V3 } from '../geo';
import { venueMaterial } from '../material';
import type { Rig } from '../Rig';
import { march, rowOf, type Built, type Kit, type P3, type Site } from '../site';
import { STRIP, StripBuilder } from '../Strips';
import type { Dress } from './club';
import { ALU, barrier, bulbs, canvasFor, djTable, feedScreens, festoon, fitType, flags, ledWalls, lineArray, marquee, mirrorOf, paint, paStack, printed, sheet, STEEL, wedge, type Bulb, type Flag, type Wall } from './parts';

/** The stage is a tunnel of arches, like a sun half way under the horizon. */
const DECK = 1.8;
const CY = 1.2;
const ARCHES = [{ z: 0.5, r: 14.4 }, { z: -2.9, r: 13.7 }, { z: -6.3, r: 13.0 }, { z: -9.7, r: 12.3 }, { z: -12.8, r: 11.7 }] as const;
const HALF = 14;
const BACK = -13.2;
const RISER = { half: 4.4, y: 2.9, z0: -9.4, z1: -5.2 };
const FEET: P3 = [0, RISER.y + 0.06, -7.2];
const FOH = { z: 34, hw: 3.6, hd: 2.6, h: 8.6 };
const RAYS = Array.from({ length: 15 }, (_, i) => ({ a: lerp(166, 14, i / 14) * (Math.PI / 180), r: i % 2 ? 19.2 : 22.4 }));
const PA = 20.6;

const inShell = (x: number, y: number, z: number) => {
  if (z > ARCHES[0].z || z < BACK) return false;
  const k = (ARCHES[0].z - z) / (ARCHES[0].z - BACK);
  const r = lerp(ARCHES[0].r, ARCHES[4].r, k);
  const q = Math.hypot(x, y - CY);
  return q > r - 0.1 && q < r + 0.5;
};
const solid = (x: number, y: number, z: number): boolean => {
  if (y < 0) return true;
  if (z < 0.4 && z > BACK - 0.4 && Math.abs(x) < HALF) {
    if (y < DECK || (y < RISER.y && Math.abs(x) < RISER.half && z > RISER.z0 && z < RISER.z1)) return true;
    if (z < BACK + 0.2 && Math.hypot(x, y - CY) < 12) return true;
  }
  if (z > 1.6 && z < 74 && Math.abs(x) < 38 && y < 1.35 && !(Math.abs(x) < 5 && Math.abs(z - FOH.z) < 4)) return true;
  if (Math.abs(x) < FOH.hw && Math.abs(z - FOH.z) < FOH.hd && y < FOH.h) return true;
  return inShell(x, y, z);
};

/** Sky and cloth of each edition: towards the sun, away from it, overhead, and the band above the horizon. */
const YEARS: { sun: RGB; far: RGB; top: RGB; band: RGB; rays: RGB[]; name: string; dark: number }[] = [
  { sun: [0.62, 0.2, 0.05], far: [0.07, 0.045, 0.085], top: [0.006, 0.0105, 0.034], band: [0.17, 0.045, 0.06], rays: [[0.62, 0.15, 0.06], [0.72, 0.36, 0.06], [0.5, 0.08, 0.13]], name: 'SUNDOWN', dark: 0.42 },
  { sun: [0.2, 0.17, 0.2], far: [0.03, 0.045, 0.085], top: [0.004, 0.009, 0.03], band: [0.05, 0.06, 0.12], rays: [[0.05, 0.24, 0.42], [0.42, 0.44, 0.48], [0.1, 0.36, 0.38]], name: 'NORTH FIELD', dark: 0.4 },
  { sun: [0.6, 0.12, 0.09], far: [0.075, 0.03, 0.075], top: [0.009, 0.006, 0.03], band: [0.2, 0.03, 0.1], rays: [[0.6, 0.07, 0.24], [0.66, 0.4, 0.09], [0.28, 0.06, 0.36]], name: 'HIGH SUN', dark: 0.42 },
];

function dusk(y: (typeof YEARS)[number], level: { value: number }): THREE.Mesh {
  const v = (c: RGB) => ({ value: new THREE.Vector3(...c) });
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(1700, 48, 24),
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { ...pick('uCam', 'uTime', 'uNoise3'), uSun: v(y.sun), uFar: v(y.far), uTop: v(y.top), uBand: v(y.band), uUp: level },
      vertexShader: 'out vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix*viewMatrix*vec4(position + vec3(cameraPosition.x,0.,cameraPosition.z), 1.); }',
      fragmentShader: /* glsl */ `
        precision highp float; precision highp sampler3D; ${G_COMMON}
        in vec3 vD; uniform vec3 uCam; uniform float uTime; uniform sampler3D uNoise3; uniform vec3 uSun, uFar, uTop, uBand; uniform float uUp; out vec4 o;
        float n1(float x){ float i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(hash11(i), hash11(i+1.), f); }
        void main(){
          vec3 d = normalize(vD); float h = max(d.y, 0.); vec2 az = normalize(d.xz + 1e-5);
          float s = .5+.5*dot(az, normalize(vec2(-.80,-1.)));
          float s3 = s*s*s;
          vec3 low = mix(uFar, uSun, s3*s);
          vec3 c = mix(uTop, low, exp(-h*mix(6.,7.5,s)));
          c += uBand*exp(-pow((h-.13)/.11,2.))*(.25+.75*s3);
          c += uSun*2.2*exp(-h*22.)*pow(s,12.);
          // Stars come out overhead first.
          vec3 q = d*210.; vec3 id = floor(q); vec3 f = fract(q)-.5; float r = hash21(id.xy + id.z*37.7);
          c += step(.985,r)*exp(-dot(f,f)*38.)*smoothstep(.18,.6,h)*mix(vec3(.7,.82,1.),vec3(1.,.86,.7),fract(r*91.))*(.25+.9*fract(r*517.))*.5*(1.-.8*uUp);
          if(d.y > .015){
            vec3 p = uCam + d*((900.-uCam.y)/d.y);
            vec2 w = p.xz*vec2(.00026,.00052);
            float n = texture(uNoise3, vec3(w, .2) + vec3(uTime*.0007,0.,0.)).r*.6 + texture(uNoise3, vec3(w*3.7, .7) + vec3(uTime*.001,0.,0.)).r*.4;
            float cl = smoothstep(.50,.78,n)*smoothstep(.015,.16,d.y)*(1.-.5*smoothstep(.5,1.,h));
            // Their undersides still see the sun.
            float lit = exp(-h*4.)*(.12+.88*s3);
            vec3 cc = mix(uTop*1.6 + uFar*.25, mix(uBand, uSun, .55)*1.35, lit);
            c = mix(c, cc, cl*.75);
          }
          c *= mix(.30, 2.1, uUp*uUp);
          // Hills, then trees, in the last of the light.
          float a = atan(d.x, d.z)*57.3; float aa = fwidth(d.y)*1.2 + 1e-4;
          float hill = .020 + .034*n1(a*.031+4.) + .014*n1(a*.09);
          float tree = .013 + .013*n1(a*.21+9.) + .012*n1(a*.9) + .006*n1(a*3.1) + .003*n1(a*9.);
          vec3 hc = mix(low, uTop, .55)*.42*mix(.30, 2.1, uUp*uUp);
          c = mix(c, hc, smoothstep(aa, -aa, d.y-hill));
          c = mix(c, vec3(.0016,.0021,.0024) + low*.012, smoothstep(aa, -aa, d.y-tree));
          o = vec4(c, 1.);
        }`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}

const GROUND = /* glsl */ `
  if(vM.z < -.5){
    emi = vec3(0.);
    vec2 w = vP.xz; float a = vn(w*.11)*.6 + vn(w*.37+5.)*.4; float b = vn(w*1.9)*.55 + vn(w*6.3+2.)*.45;
    vec3 grass = mix(vec3(.034,.052,.016), vec3(.066,.078,.026), a)*(.55+.9*b); vec3 dirt = mix(vec3(.085,.062,.040), vec3(.13,.10,.066), b);
    // Trampled where people stand, and along the walkways.
    float used = smoothstep(46., 30., abs(w.x))*smoothstep(82., 60., w.y)*smoothstep(-4., 2., w.y); used = max(used, smoothstep(4.5, 2.5, abs(abs(w.x)-45.)));
    alb = mix(grass, dirt, smoothstep(.35,.75, used*.75 + (a-.5)*.7 + (b-.5)*.25)*.85);
    float far = smoothstep(90., 330., length(w)); alb = mix(alb, vec3(.012,.016,.009), far); N = normalize(N + (1.-far)*vec3(b-.5,0.,a-.5)*.5); sp = .05; gl = 8.;
    if(vM.z < -1.5){ vec2 t = fract(w/vec2(1.22,2.44)); vec2 e = min(t,1.-t)*vec2(1.22,2.44); alb = vC*(.5+.5*smoothstep(.003,.012+fwidth(w.x),min(e.x,e.y)))*(.75+.5*b); sp = .6; gl = 80.; N = normalize(vN); if(N.y > .5) emi += mirrorWall(vP, V, normalize(N+vec3(b-.5,0.,a-.5)*.02), .05)*(.05+.7*pow(1.-max(dot(N,V),0.),4.)); }
  }`;
const NOISE = 'float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x), mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x), f.y); }';

/** A field, a summer evening and nine thousand people. */
export function festival(d: Dress): Site {
  const { kit } = d;
  const has = (g: Parameters<Kit['has']>[0]) => kit.has(g);
  const year = YEARS[(d.variant ?? 0) % YEARS.length];
  const title = (d.sign ?? year.name).toUpperCase();
  const wall: Wall | null = has('wall') ? { x: 0, y: 6.75, z: -12.4, w: 15, h: 7.0 } : null;
  const canvas = canvasFor(0, 3.25, 15);
  const sides: Wall[] = [-1, 1].map((k) => ({ x: k * 28, y: 8.4, z: 0.4, w: 7.4, h: 10.6, yaw: -k * 0.2 }));
  const wheel = { x: -58, y: 21, z: -30, r: 18 };

  const build = (): Built => {
    const group = new THREE.Group();
    const add = (...o: THREE.Object3D[]) => {
      for (const q of o) q.frustumCulled = false;
      group.add(...o);
    };
    const up = { value: 1 };
    add(dusk(year, up));
    const m = mirrorOf(wall, canvas);
    const s = new Geo();
    s.set([0.05, 0.06, 0.02], 8, 0.05, -1).quad([-420, 0, 420], [420, 0, 420], [420, 0, -420], [-420, 0, -420]);
    s.set([0.014, 0.014, 0.016], 80, 0.6, -2);
    s.quad([-HALF, DECK, 0], [HALF, DECK, 0], [HALF, DECK, BACK], [-HALF, DECK, BACK]);
    s.quad([-RISER.half, RISER.y, RISER.z1], [RISER.half, RISER.y, RISER.z1], [RISER.half, RISER.y, RISER.z0], [-RISER.half, RISER.y, RISER.z0]);
    add(new THREE.Mesh(s.build(), venueMaterial({ lightMap: true, uniforms: m.uniforms, fragmentHead: m.head + NOISE, fragmentBody: GROUND })));

    // Arches with cloth between them.
    const g = new Geo();
    const arc = (r: number, z: number, n: number, a0 = 0, a1 = Math.PI) => Array.from({ length: n + 1 }, (_, i) => { const a = lerp(a0, a1, i / n); return V3(Math.cos(a) * r, CY + Math.sin(a) * r, z); });
    ARCHES.forEach((a, i) => {
      g.set(ALU, 40, 0.5).truss(arc(a.r - 0.05, a.z, 34), 0.5, 1.1, 0.03, 0.015, false, V3(0, 0, 1));
      const b = ARCHES[i + 1];
      if (!b) return;
      g.set([0.3, 0.29, 0.28], 10, 0.08);
      sheet(g, (u, v) => {
        const t = Math.PI * u;
        // Tight cloth dips a little between its ribs.
        const r = lerp(a.r, b.r, v) + 0.32 + 0.3 * Math.sin(Math.PI * clamp(v, 0, 1));
        return [Math.cos(t) * r, CY + Math.sin(t) * r, lerp(a.z, b.z, v)];
      }, 44, 6, (p) => [-p[0], CY - p[1], 0]);
    });
    g.set([0.012, 0.012, 0.014], 6, 0.03);
    sheet(g, (u, v) => { const t = Math.PI * u; return [Math.cos(t) * 12.4 * (1 - v), CY + Math.sin(t) * 12.4 * (1 - v), BACK]; }, 32, 3, () => [0, 0, 1]);
    // The face of the sun.
    g.set(year.rays[1], 14, 0.15);
    sheet(g, (u, v) => { const t = Math.PI * u; const r = lerp(14.55, 15.7, v); return [Math.cos(t) * r, CY + Math.sin(t) * r, 0.86]; }, 60, 1, () => [0, 0, 1]);
    g.set(STEEL, 30, 0.4);
    sheet(g, (u, v) => { const t = Math.PI * u; return [Math.cos(t) * 15.7, CY + Math.sin(t) * 15.7, lerp(0.86, 0.1, v)]; }, 60, 1, (p) => [p[0], p[1] - CY, 0]);
    const t = new StripBuilder();
    RAYS.forEach((ray, i) => {
      const c = Math.cos(ray.a), sn = Math.sin(ray.a);
      const P = (r: number, w: number, z: number): number[] => [c * r - sn * w, CY + sn * r + c * w, z];
      const a = 16.0, b = ray.r, wa = 1.18, wb = 0.3;
      g.set(year.rays[i % 3], 14, 0.15);
      g.quad(P(a, -wa, 0.7), P(b, -wb, 0.7), P(b, wb, 0.7), P(a, wa, 0.7));
      g.set([0.03, 0.03, 0.034], 14, 0.15);
      g.quad(P(a, wa, 0.3), P(b, wb, 0.3), P(b, -wb, 0.3), P(a, -wa, 0.3));
      g.quad(P(a, wa, 0.7), P(b, wb, 0.7), P(b, wb, 0.3), P(a, wa, 0.3));
      g.quad(P(a, -wa, 0.3), P(b, -wb, 0.3), P(b, -wb, 0.7), P(a, -wa, 0.7));
      const l = (w: number) => { const p = P(a + 0.15, w * wa, 0.73), q = P(b - 0.15, w * wb, 0.73); t.line(p[0], p[1], p[2], q[0], q[1], q[2], 0.13, STRIP.wing, V3(-sn, c, 0)); };
      l(0.82);
      l(-0.82);
    });
    for (const [i, a] of ARCHES.entries()) {
      const n = 60;
      const ring = (r: number, w: number, z: number, grp: number) => t.path(arc(r, z, n), w, grp, (k) => V3(Math.cos((k / n) * Math.PI), Math.sin((k / n) * Math.PI), 0));
      ring(a.r - 0.36, 0.13, a.z + 0.27, STRIP.arch);
      if (i === 0) {
        ring(14.72, 0.2, 0.9, STRIP.wing);
        ring(15.5, 0.2, 0.9, STRIP.wing);
      }
    }

    // Deck, riser, steps, floor furniture.
    g.set([0.02, 0.02, 0.023], 14, 0.12).box(0, DECK / 2 - 0.02, -0.02, HALF * 2, DECK - 0.04, 0.04);
    for (const k of [-1, 1]) g.box(k * HALF, DECK / 2 - 0.02, BACK / 2, 0.04, DECK - 0.04, -BACK);
    g.set([0.02, 0.02, 0.024], 30, 0.3).box(0, (RISER.y + DECK) / 2, (RISER.z0 + RISER.z1) / 2, RISER.half * 2 - 0.02, RISER.y - DECK - 0.01, RISER.z1 - RISER.z0 - 0.02);
    g.set(ALU, 40, 0.4).box(0, DECK - 0.02, 0.02, HALF * 2, 0.05, 0.06);
    djTable(g, FEET, 1.06, 3.4, RISER.y);
    for (const k of [-1, 1]) {
      wedge(g, k * 3, DECK, -1.0, Math.PI + k * 0.2, 1.2);
      wedge(g, k * 2.5, RISER.y, -6.8, k * 1.9, 1);
      // Loudspeaker towers and what hangs on them.
      g.set(ALU, 40, 0.5).truss([V3(k * PA, 0, 0.2), V3(k * PA, 16, 0.2)], 0.85, 1.2, 0.05, 0.024, false, V3(1, 0, 0));
      g.truss([V3(k * PA, 15.8, -0.2), V3(k * PA, 15.8, 2.2)], 0.6, 0.8, 0.04, 0.02, false, V3(1, 0, 0));
      lineArray(g, k * PA, 14.9, 1.7, has('sound') ? 16 : 12, -k * 0.12, has('sound') ? 1.0 : 0.9);
      paStack(g, k * 16.6, 0, 1.6, 0, 1.35, 3, 0);
      paStack(g, k * 18.2, 0, 1.6, 0, 1.35, 3, 0);
      if (has('sound')) for (const q of [-12.4, -10.8, -9.2]) paStack(g, k * -q, 0, 1.25, 0, 1.3, 1, 0);
      // Side screens or banners on their own towers.
      const w = sides[k < 0 ? 0 : 1];
      for (const q of [-1, 1]) g.set(ALU, 40, 0.5).truss([V3(w.x + q * 4.3, 0, w.z - 0.7 - q * k * 0.85), V3(w.x + q * 4.3, 15, w.z - 0.7 - q * k * 0.85)], 0.6, 1.0, 0.04, 0.018, false, V3(1, 0, 0));
      g.truss([V3(w.x - 4.6, 14.6, w.z - 0.7 + k * 0.9), V3(w.x + 4.6, 14.6, w.z - 0.7 - k * 0.9)], 0.6, 1.0, 0.04, 0.018, false, V3(0, 0, 1));
    }
    barrier(g, -36, 36, 1.75, 1.15);
    barrier(g, -36, 36, 36.8 + 4, 1.1);
    // Mixing tower in the middle of the field.
    g.set([0.02, 0.02, 0.023], 12, 0.1).box(0, 0.6, FOH.z, FOH.hw * 2, 1.2, FOH.hd * 2);
    g.box(0, FOH.h - 0.1, FOH.z, FOH.hw * 2 + 0.6, 0.22, FOH.hd * 2 + 0.6).box(0, 4.6, FOH.z, FOH.hw * 2, 0.16, FOH.hd * 2);
    g.box(0, 2.9, FOH.z + FOH.hd, FOH.hw * 2, 3.4, 0.06);
    for (const k of [-1, 1]) for (const q of [-1, 1]) g.set(ALU, 40, 0.5).truss([V3(k * FOH.hw, 0, FOH.z + q * FOH.hd), V3(k * FOH.hw, FOH.h, FOH.z + q * FOH.hd)], 0.34, 0.7, 0.024, 0.012, false, V3(1, 0, 0));
    g.set([0.2, 0.45, 0.8], 10, 0, 0.7).box(-1.2, 2.0, FOH.z - 0.4, 0.8, 0.42, 0.03).box(0.2, 2.0, FOH.z - 0.4, 0.8, 0.42, 0.03).box(1.5, 2.0, FOH.z - 0.4, 0.7, 0.4, 0.03);
    // Delay towers for the people at the back.
    for (const k of [-1, 1]) {
      g.set(ALU, 40, 0.5).truss([V3(k * 24, 0, 44), V3(k * 24, 11.5, 44)], 0.7, 1.1, 0.04, 0.02, false, V3(1, 0, 0));
      lineArray(g, k * 24, 10.9, 43.2, 7, -k * 0.1 + Math.PI * 0, 0.8);
    }
    if (has('lasers')) for (const a of [30, 60, 90, 120, 150]) { const q = (a * Math.PI) / 180; g.set([0.02, 0.02, 0.024], 40, 0.6).box(Math.cos(q) * 11.8, CY + Math.sin(q) * 11.8, -9.3, 0.44, 0.26, 0.5); }
    if (has('sparks')) for (const x of [-12.8, -9.8, -6.8, -3.8, 3.8, 6.8, 9.8, 12.8]) g.set([0.022, 0.022, 0.025], 34, 0.5).box(x, DECK + 0.15, -0.4, 0.3, 0.3, 0.3);
    if (has('co2')) for (const x of [-11.3, -8.3, -5.3, 5.3, 8.3, 11.3]) g.set([0.12, 0.122, 0.13], 40, 0.6).cyl(x, DECK, -0.5, 0.08, 0.34, 10);
    if (has('flames')) for (const x of [-13.2, -10.5, -7.5, -4.5, 4.5, 7.5, 10.5, 13.2]) g.set([0.03, 0.03, 0.033], 30, 0.5).box(x, DECK + 0.2, -1.1, 0.46, 0.4, 0.46);

    add(new THREE.Mesh(g.build(), venueMaterial({ side: THREE.DoubleSide })));
    const low = new Geo();
    // Tents and stalls along both sides, trees behind them.
    const rng = new Rng(77 + (d.variant ?? 0) * 13);
    const glow: Bulb[] = [];
    const warm: RGB = [4.6, 2.5, 0.85];
    for (const k of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const x = k * (53 + 1.5 * (i % 2));
        const z = 6 + i * 12.2;
        const c = rng.pick([[0.62, 0.6, 0.55], [0.62, 0.6, 0.55], [0.5, 0.12, 0.08], [0.55, 0.36, 0.08], [0.09, 0.26, 0.34]] as RGB[]);
        low.set(c, 10, 0.08);
        const h = 2.7;
        for (let q = 0; q < 4; q++) {
          const a = (q / 4) * Math.PI * 2 + Math.PI / 4, b = a + Math.PI / 2;
          const A = [x + Math.cos(a) * 5.6, h, z + Math.sin(a) * 5.6], B = [x + Math.cos(b) * 5.6, h, z + Math.sin(b) * 5.6];
          sheet(low, (u, v) => { const l = 1 - clamp(v, 0, 1); const e = l * l * 0.55 + l * 0.45; const px = lerp(A[0], B[0], u), pz = lerp(A[2], B[2], u); return [lerp(x, px, l), h + 3.4 * (1 - e) , lerp(z, pz, l)]; }, 2, 6, (p) => [p[0] - x, 2, p[2] - z]);
          low.quad(A, B, [B[0], h - 0.5, B[2]], [A[0], h - 0.5, A[2]]);
          low.quad(B, A, [A[0], h - 0.5, A[2]], [B[0], h - 0.5, B[2]]);
        }
        low.set([0.1, 0.1, 0.1], 20, 0.3);
        for (const a of [-3.9, 3.9]) for (const b of [-3.9, 3.9]) low.bar(V3(x + a, 0, z + b), V3(x + a, h, z + b), 0.05, 5);
        low.set([0.09, 0.055, 0.03], 20, 0.2).box(x - k * 2.8, 0.55, z, 0.6, 1.1, 6.4);
        for (let q = 0; q < 7; q++) glow.push({ p: [x - k * 3.7, 2.35, z - 3.3 + q * 1.1], c: warm, r: 0.075 });
      }
      for (let i = 0; i < 24; i++) {
        const x = k * rng.range(66, 104), z = rng.range(-40, 108);
        if (k < 0 && Math.hypot(x - wheel.x, z - wheel.z) < 27) continue;
        const h = rng.range(8, 15);
        low.set([0.02, 0.014, 0.01], 6, 0.03).bar(V3(x, 0, z), V3(x, h * 0.5, z), 0.24, 6);
        for (let q = 0; q < 4; q++) {
          const r = h * rng.range(0.17, 0.27);
          low.set([0.014 + rng.range(0, 0.012), 0.026 + rng.range(0, 0.014), 0.01], 5, 0.03).lathe(x + rng.range(-1, 1) * h * 0.14, h * rng.range(0.5, 0.82), z + rng.range(-1, 1) * h * 0.14, [[0.05, -r], [r * 0.8, -r * 0.6], [r * 1.05, 0], [r * 0.75, r * 0.62], [0.05, r]], 8);
        }
      }
      // Poles with strings of lamps between them.
      for (let i = 0; i < 7; i++) {
        const z = 4 + i * 11;
        low.set([0.06, 0.06, 0.065], 20, 0.3).bar(V3(k * 41, 0, z), V3(k * 41, 6.2, z), 0.06, 6);
        if (i < 6) festoon([k * 41, 6.1, z], [k * 41, 6.1, z + 11], 13, 0.9, warm, 0.075, glow, low);
        if (i % 2 === 0) festoon([k * 41, 6.1, z], [k * 51, 4.9, z + 2], 11, 0.7, warm, 0.075, glow, low);
      }
    }
    const fl: Flag[] = [];
    for (const k of [-1, 1]) for (let i = 0; i < 7; i++) fl.push({ x: k * (39 - (i % 2)), y: 0, z: 9 + i * 10, pole: 9.5, w: 1.5, h: 6.2, yaw: 0.25 + k * 0.1, a: year.rays[i % 3], b: year.rays[(i + 1) % 3] });
    // The ones people bring themselves.
    for (let i = 0; i < 11; i++) fl.push({ x: (rng.chance(0.5) ? 1 : -1) * rng.range(8, 30), y: 1.1, z: rng.range(9, 56), pole: rng.range(2.6, 3.7), w: rng.range(1.3, 1.9), h: rng.range(0.9, 1.25), yaw: 0.3, a: rng.pick([[0.6, 0.1, 0.1], [0.65, 0.5, 0.1], [0.1, 0.25, 0.55], [0.1, 0.42, 0.2], [0.6, 0.58, 0.55]] as RGB[]), b: rng.pick([[0.6, 0.58, 0.55], [0.05, 0.05, 0.06], [0.62, 0.3, 0.05]] as RGB[]) });
    add(flags(fl.filter((f) => !(Math.abs(f.x) < 6 && Math.abs(f.z - FOH.z) < 6)), low));

    // Ferris wheel and drop tower.
    const w = wheel;
    for (const q of [-1.5, 1.5]) for (const k of [-1, 1]) low.set([0.4, 0.4, 0.42], 30, 0.4).bar(V3(w.x + k * 8, 0, w.z + q * 2.4), V3(w.x, w.y, w.z + q), 0.28, 8);
    low.set([0.4, 0.4, 0.42], 30, 0.4).bar(V3(w.x, w.y, w.z - 2), V3(w.x, w.y, w.z + 2), 0.7, 12);
    const T: P3 = [57, 0, -36];
    low.set([0.35, 0.35, 0.37], 40, 0.5).truss([V3(...T), V3(T[0], 43, T[2])], 1.5, 1.8, 0.09, 0.04, false, V3(1, 0, 0));
    low.set([0.45, 0.07, 0.05], 30, 0.4).cyl(T[0], 42.6, T[2], 1.7, 1.2, 14).cyl(T[0], 0, T[2], 4.4, 0.7, 20);
    add(new THREE.Mesh(low.build(), venueMaterial({ lightMap: true, side: THREE.DoubleSide })));

    const turning = new THREE.Group();
    turning.position.set(w.x, w.y, w.z);
    const wg = new Geo().set([0.42, 0.42, 0.44], 30, 0.4);
    const wb: Bulb[] = [];
    const tint: RGB[] = [[4.5, 1.1, 0.35], [4.2, 2.6, 0.7], [3.6, 0.5, 1.4], [0.6, 2.2, 3.6]];
    const N = 16;
    for (const q of [-1.1, 1.1]) {
      const rim = Array.from({ length: 64 }, (_, i) => V3(Math.cos((i / 64) * 6.2832) * w.r, Math.sin((i / 64) * 6.2832) * w.r, q));
      rim.forEach((p, i) => wg.bar(p, rim[(i + 1) % 64], 0.1, 5));
      for (let i = 0; i < N; i++) {
        const a = (i / N) * 6.2832;
        wg.bar(V3(0, 0, q), V3(Math.cos(a) * w.r, Math.sin(a) * w.r, q), 0.055, 4);
        if (q > 0) {
          wg.bar(V3(Math.cos(a) * w.r, Math.sin(a) * w.r, -1.1), V3(Math.cos(a) * w.r, Math.sin(a) * w.r, 1.1), 0.07, 5);
          for (let j = 1; j < 11; j++) wb.push({ p: [(Math.cos(a) * w.r * j) / 11, (Math.sin(a) * w.r * j) / 11, 1.24], c: tint[(year.name.length + j) % 4], r: 0.12 });
        }
      }
    }
    for (let i = 0; i < 96; i++) wb.push({ p: [Math.cos((i / 96) * 6.2832) * w.r, Math.sin((i / 96) * 6.2832) * w.r, 1.28], c: tint[i & 1], r: 0.15 });
    const wheelLit = bulbs(wb, 'run');
    const wm = new THREE.Mesh(wg.build(), venueMaterial());
    turning.add(wm, wheelLit.mesh);
    const cab = new Geo().set([0.5, 0.12, 0.07], 30, 0.4).lathe(0, -1.5, 0, [[0.05, -0.55], [0.85, -0.5], [0.95, 0.1], [0.9, 0.12]], 10).set([0.6, 0.55, 0.45], 20, 0.2).lathe(0, 0, 0, [[1.05, -0.35], [0.05, 0.1]], 10).set([0.2, 0.2, 0.2], 20, 0.2).bar(V3(0.7, -1.4, 0), V3(0.7, -0.3, 0), 0.04, 4).bar(V3(-0.7, -1.4, 0), V3(-0.7, -0.3, 0), 0.04, 4).build();
    const cabs = Array.from({ length: N }, (_, i) => {
      const c = new THREE.Mesh(cab, wm.material);
      c.position.set(Math.cos((i / N) * 6.2832) * w.r, Math.sin((i / N) * 6.2832) * w.r, 0);
      c.frustumCulled = false;
      turning.add(c);
      return c;
    });
    turning.traverse((o) => (o.frustumCulled = false));
    group.add(turning);
    const tw: Bulb[] = [];
    for (let i = 0; i < 44; i++) for (const [a, b] of [[-0.95, 0.95], [0.95, 0.95]]) tw.push({ p: [T[0] + a, 1.4 + i * 0.93, T[2] + b], c: i % 2 ? [4.4, 0.7, 0.4] : [4, 3, 1.2], r: 0.13 });
    add(bulbs(tw, 'run').mesh);

    // The picture at the back: LED when the crew owns it, a painted sun until then.
    if (wall) add(ledWalls([wall], canvas, 0.03));
    else {
      const sun = paint(1024, 1024, (c, W) => {
        const q = c.createLinearGradient(0, 0, 0, W);
        q.addColorStop(0, '#ffd23e');
        q.addColorStop(0.5, '#ff6a2b');
        q.addColorStop(1, '#d81f5a');
        c.fillStyle = q;
        c.beginPath();
        c.arc(W / 2, W / 2, W / 2 - 4, 0, 7);
        c.fill();
        c.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < 6; i++) c.fillRect(0, W * (0.5 + i * 0.083), W, 5 + i * 7);
      });
      add(printed(sun, [{ at: [0, 7.0, -12.7], w: 10.4, h: 10.4 }], { map: false, glow: 0.05 }));
      add(marquee(d.name.toUpperCase(), [0, 6.4, -12.45], 12.6, 3.3, 0.17, [6, 4.4, 2.1], 0.052).mesh);
    }
    if (has('sides')) add(feedScreens(sides, 0.034));
    else {
      const banner = paint(512, 736, (c, W, H) => {
        const q = c.createLinearGradient(0, 0, 0, H);
        const css = (r: RGB) => `rgb(${r.map((v) => Math.round(255 * Math.pow(v * 1.2, 1 / 2.2))).join(',')})`;
        q.addColorStop(0, css(year.rays[1]));
        q.addColorStop(1, css(year.rays[0]));
        c.fillStyle = q;
        c.fillRect(0, 0, W, H);
        c.fillStyle = css(year.rays[2]);
        for (let i = 0; i < 9; i++) {
          c.beginPath();
          c.moveTo(W / 2, H * 0.94);
          c.arc(W / 2, H * 0.94, 420, Math.PI * (1 + (i * 2) / 18), Math.PI * (1 + (i * 2 + 1) / 18));
          c.fill();
        }
        c.fillStyle = '#fff6e4';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        const words = title.split(' ');
        words.forEach((wd, i) => { const z = fitType(c, wd, 900, 250, W * 0.86); c.fillText(wd, W / 2, H * (0.2 + i * 0.25) + z * 0.05); });
      });
      add(printed(banner, sides.map((p) => ({ at: [p.x, p.y, p.z] as P3, w: p.w, h: p.h, yaw: p.yaw })), { map: false, glow: 0.02 }));
    }
    const X = V3(1, 0, 0), Y = V3(0, 1, 0);
    t.line(-HALF, DECK - 0.16, 0.03, HALF, DECK - 0.16, 0.03, 0.09, STRIP.riser, Y);
    t.line(-RISER.half, RISER.y - 0.1, RISER.z1 + 0.01, RISER.half, RISER.y - 0.1, RISER.z1 + 0.01, 0.09, STRIP.riser, Y);
    for (const k of [-1, 1]) t.line(k * (FOH.hw + 0.2), 0.4, FOH.z - FOH.hd - 0.2, k * (FOH.hw + 0.2), FOH.h, FOH.z - FOH.hd - 0.2, 0.09, STRIP.frame, X);
    if (wall) {
      const a = wall.y - wall.h / 2, b = wall.y + wall.h / 2;
      for (const k of [-1, 1]) t.line(k * 7.62, a, wall.z + 0.05, k * 7.62, b, wall.z + 0.05, 0.1, STRIP.frame, X);
    }
    add(t.build());
    const lit = bulbs(glow);
    add(lit.mesh);

    let turn = 0;
    return {
      group,
      feed: [group],
      halos: [],
      tick(_time, dt) {
        turn += dt * 0.09;
        turning.rotation.z = turn;
        for (const c of cabs) c.rotation.z = -turn;
      },
      light(map, house) {
        up.value = lerp(year.dark, 1, house);
        for (const k of [-1, 1])
          for (let i = 0; i < 6; i++) {
            map.glow(k * 49.5, 6 + i * 12.2, 2.6, 0.5, 0.27, 0.1);
            map.glow(k * 41, 9 + i * 11, 3, 0.2, 0.11, 0.045);
          }
        map.glow(w.x + 6, w.z + 10, 9, 0.34, 0.12, 0.1);
      },
    };
  };

  const hang = (rig: Rig) => {
    const DN = [0, -1, 0] as const;
    const UP = [0, 1, 0] as const;
    const big = has('heads');
    // Along an arch, hanging inwards.
    const along = (k: number, n: number, a0: number, kind: 'beam' | 'wash' | 'spot', group: 'roof' | 'wash' | 'spot' | 'arch', row: number) => {
      const A = ARCHES[k];
      for (let i = 0; i < n; i++) {
        const a = lerp(180 - a0, a0, i / (n - 1)) * (Math.PI / 180);
        const r = A.r - 0.85;
        const f = rig.add(group, kind, Math.cos(a) * r, CY + Math.sin(a) * r, A.z, group === 'arch' ? [-Math.cos(a), -Math.sin(a), 0] : DN, Math.cos(a), row / 3);
        f.a = a;
        f.col = i;
        f.row = row;
      }
    };
    along(0, 8, 34, 'wash', 'wash', 0);
    along(1, big ? 16 : 8, 26, 'beam', 'roof', 1);
    along(2, 6, 40, 'spot', 'spot', 2);
    along(3, big ? 14 : 7, 24, 'beam', 'roof', 3);
    if (big) along(4, 18, 12, 'beam', 'arch', 4);
    RAYS.forEach((r, i) => {
      if (!big && i % 2) return;
      const f = rig.add('tower', 'beam', Math.cos(r.a) * (r.r + 0.3), CY + Math.sin(r.a) * (r.r + 0.3), 0.5, UP, Math.cos(r.a), 1);
      f.col = 1.5;
      f.a = r.a;
    });
    const fl = big ? [-13, -11, -9, -7, -5.6, 5.6, 7, 9, 11, 13] : [-12, -9, -6, 6, 9, 12];
    fl.forEach((x, i) => (rig.add('floor', 'beam', x, DECK + 0.32, -3.4 - 0.12 * Math.abs(x), UP, x / 13, 0).col = i));
    const ri = big ? [-4, -3, -2, 2, 3, 4] : [-3.6, -2.2, 2.2, 3.6];
    ri.forEach((x, i) => (rig.add('riser', 'beam', x, RISER.y + 0.32, -8.9, UP, x / 4.4, 0).col = i));
    for (const k of [-1, 1])
      for (let i = 0; i < 3; i++) {
        const f = rig.add('delay', 'beam', k * 24 + (i - 1) * 0.9, 12.1, 44, UP, k, 1);
        f.col = (k < 0 ? 0 : 3) + i;
        f.row = 1;
      }
    if (has('skybeams')) for (let i = 0; i < 8; i++) rig.add('sky', 'sky', lerp(-34, 34, i / 7), 1.2, -20 - 5 * Math.sin((i / 7) * Math.PI), UP, (i - 3.5) / 3.5, 0, 0.5).col = i;
    for (const x of [-2.4, 2.4]) rig.add('follow', 'follow', x, FOH.h - 1.2, FOH.z - 1.6, DN, Math.sign(x), 0, 0.35);

    for (let i = 0; i < 9; i++) {
      const a = lerp(150, 30, i / 8) * (Math.PI / 180);
      rig.strobe(Math.cos(a) * 13.0, CY + Math.sin(a) * 13.0, -2.55, 0, 0.25, 'roof', Math.cos(a), 0, 0.8, 0.36);
    }
    if (has('strobes')) for (const k of [-1, 1]) for (let r = 0; r < 6; r++) for (const q of [0, 1]) rig.strobe(k * (8.6 + q * 0.95), 3.0 + r * 1.05, -12.1, 0, 0, 'ladder', k * (0.7 + q * 0.12), r / 5, 0.82, 0.4);
    for (let i = 0; i < 6; i++) {
      const a = lerp(148, 32, i / 5) * (Math.PI / 180);
      rig.blinder(Math.cos(a) * 13.5, CY + Math.sin(a) * 13.5, 1.0, 0, 0.34, 'arch', Math.cos(a), Math.sin(a), 1.0, 0.54);
    }
    for (const k of [-1, 1]) for (let i = 0; i < 2; i++) rig.blinder(k * 23.2, 8 + i * 4, 0.7, -k * 0.2, 0.05, 'tower', k, i);
  };

  const DZ = FEET[2];
  const moves: Record<string, Move> = {
    front: (k, t, s, _r, o) => put(o, s * lerp(2.2, -1.2, k), 5.2 + 0.3 * Math.sin(t * 0.25), lerp(25, 21, k), 0, lerp(8.4, 7.8, k), -4, lerp(56, 52, k), 0.12),
    wide: (k, _t, s, _r, o) => put(o, s * lerp(9, 7, k), lerp(13.6, 12.8, k), lerp(50, 46, k), 0, 8.4, -4, lerp(49, 46, k), 0.06),
    field: (k, _t, s, _r, o) => put(o, s * lerp(33, 30, k), lerp(12, 14, k), lerp(52, 47, k), s * -8, 7.5, -6, lerp(52, 48, k), 0.06),
    crane: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(-13, 9, e), lerp(2.6, 11, e), lerp(5, 13, e), 0, lerp(6.2, 7.6, e), -5, 60, 0.08, s * 0.03); },
    craneDown: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(11, -6, e), lerp(13.5, 2.8, e), lerp(19, 4.4, e), 0, 6.6, -5, lerp(55, 62, e), 0.08); },
    flight: (k, _t, s, _r, o) => { const e = k * 0.7 + 0.3 * smooth(0, 1, k); put(o, s * Math.sin(e * 2.3) * 8, lerp(17, 5, e), lerp(56, 4, e), 0, lerp(7.5, 6.5, e), -6, lerp(54, 66, e), 0.1, s * Math.cos(e * 3) * 0.05); },
    floor: (_k, t, s, r, o) => put(o, s * (3 + 9 * r) + 0.12 * Math.sin(t * 0.5), 2.0, 6 + 11 * ((r * 7.7) % 1), s * 0.8, 6.8, -5, 60, 1.25),
    far: (_k, t, s, r, o) => put(o, s * (8 + 12 * r) + 0.15 * Math.sin(t * 0.4), 2.1, 42 + 12 * ((r * 5.7) % 1), 0, 8.4, -4, 46, 0.9),
    pit: (k, t, s, r, o) => put(o, s * lerp(9 + 3 * r, 6 + 3 * r, k), 1.5, 1.2, s * 1, 7.4 + 0.2 * Math.sin(t * 0.4), -7, 76, 0.6, s * 0.05),
    dj: (k, _t, s, _r, o) => put(o, s * lerp(2.6, 1.4, k), 4.6, lerp(DZ + 5.4, DZ + 4.6, k), 0, 4.5, DZ, lerp(33, 28, k), 0.45),
    djSide: (k, _t, s, _r, o) => put(o, s * lerp(5, 4.4, k), 4.9, lerp(DZ - 2.4, DZ - 1.8, k), s * -3, 4.0, DZ + 3.4, 50, 0.55),
    behind: (k, t, s, _r, o) => put(o, s * lerp(2.8, 1.1, k), lerp(6.2, 5.6, k), DZ - 3.4, s * -0.5, 4.4, 14, lerp(64, 70, k), 0.25 + 0.05 * Math.sin(t)),
    faces: (k, _t, s, r, o) => put(o, s * lerp(4 + 6 * r, 7 + 6 * r, k), 3.3, -0.5, s * lerp(8 + 7 * r, 7 + 6 * r, k), 1.8, 12, lerp(50, 43, k), 0.4),
    dancers: (k, _t, s, _r, o) => put(o, s * lerp(7, 9.6, k), 2.7, 2.2, s * lerp(5, 7.6, k), 3.1, -3, 50, 0.4),
    aerial: (k, t, s, _r, o) => { const a = s * (0.5 + t * 0.02); put(o, Math.sin(a) * 92, lerp(58, 50, k), 16 + Math.cos(a) * 92, 0, 3, 8, lerp(50, 46, k), 0.02); },
    back: (k, t, s, _r, o) => put(o, s * lerp(30, 20, k), lerp(29, 26, k) + Math.sin(t * 0.3) * 0.3, -25, s * -4, 0, 30, 62, 0.04),
    lookUp: (k, _t, s, _r, o) => put(o, s * lerp(6, 3, k), 2.2, lerp(22, 17, k), 0, lerp(17, 21, k), -20, 74, 0.35),
    lookUpFar: (k, _t, s, _r, o) => put(o, s * lerp(18, 14, k), 6, lerp(66, 62, k), 0, lerp(21, 24, k), -20, 62, 0.1),
  };

  return {
    id: 'festival',
    key: `festival ${[...kit].sort().join()} ${d.variant ?? 0} ${d.name} ${d.sign ?? ''}`,
    lmap: { x0: -60, x1: 60, z0: -18, z1: 84 },
    room: null,
    surfaceY(x, z) {
      if (z < 0.2 && z > BACK && Math.abs(x) < HALF) return Math.abs(x) < RISER.half && z > RISER.z0 && z < RISER.z1 ? RISER.y : DECK;
      return 0;
    },
    castBeam: march(solid, (x, y, z, dy) => (y > 25 && dy > 0) || Math.abs(x) > 190 || z > 190 || z < -120, 1, 2.6),
    src: {
      main: [0, 6.7, -11.8, 5],
      wingL: [-7, 6, -9, 3],
      wingR: [7, 6, -9, 3],
      imagL: [-28, 8.4, 1.2, 4],
      imagR: [28, 8.4, 1.2, 4],
      rig: [0, 11, -4, 7],
      pyro: [0, 4, -0.5, 4],
      flash: [0, 9, -7, 7.5],
      sky: [0, 42, -40, 28],
    },
    screens: { main: wall ? 2.8 : 0, side: has('sides') ? 1.8 : 0 },
    gain: { beam: 1, spot: 1, rig: 2.7, flash: 1.8, bounce: 1.0, flare: 0.8 },
    optics: {
      beam: { r0: 0.068, tan: 0.0178, flux: 0.44, len: 120, decay: 0.0105, size: 0.74 },
      spot: { r0: 0.08, tan: 0.107, flux: 1.1, len: 90, decay: 0.012, size: 0.8 },
      wash: { r0: 0.14, tan: 0.26, flux: 1.3, len: 60, decay: 0.02, size: 0.86 },
      sky: { r0: 0.26, tan: 0.0075, flux: 0.62, len: 420, decay: 0.004, size: 1.7 },
      follow: { r0: 0.11, tan: 0.0115, flux: 0.1, len: 80, decay: 0.003, size: 1 },
    },
    ambient: [0.0095, 0.0085, 0.0145],
    day: [0.055, 0.042, 0.05],
    air: { fog: 1.7, grain: 1.7, thinY: 12, thin: 0.012 },
    strips: { pitch: 0.7, pace: 1.6 },
    points: { dj: [0, 4.6, DZ], bstage: [0, 3.2, -1.8], sky: [0, 90, -20], mid: [0, 7, 14], crowd: [0, 2, 24], ball: [0, 11.4, -3.5] },
    star: [0, 4.5, DZ],
    elev: { roof: -0.3, spot: -0.46, wash: -0.95, arch: -0.16 },
    borrow: {
      roof: ['arch', 'halo2', 'halo1', 'ladder', 'rim'],
      floor: ['riser', 'runway', 'ladder'],
      riser: ['floor', 'runway', 'ladder'],
      arch: ['ladder', 'halo2', 'rim'],
      wash: ['spot', 'halo1', 'roof'],
      spot: ['roof', 'halo0'],
      tower: ['sky', 'rim', 'arch', 'ladder'],
      delay: ['rim', 'tower'],
    },
    dj: { at: FEET, scale: 1.06, key: [0, 8, 32] },
    dancers: {
      n: has('dancers2') ? 10 : has('dancers') ? 6 : 0,
      at: (i, n) => {
        const u = (i - (n - 1) / 2) / ((n - 1) / 2);
        return [u * (n > 6 ? 11 : 9) + Math.sign(u) * 1.2, DECK, -2.2 - (i & 1) * 1.3 - 0.6 * Math.abs(u)];
      },
      drop: 2.7,
    },
    feed: has('sides'),
    fx: {
      size: 0.62,
      flames: has('flames') ? rowOf([-13.2, -10.5, -7.5, -4.5, 4.5, 7.5, 10.5, 13.2], DECK + 0.42, -1.1, 13.2) : [],
      flamesUp: has('flames') ? RAYS.filter((_, i) => i % 2 === 0 && i > 2 && i < 12).map((r) => ({ x: Math.cos(r.a) * r.r, y: CY + Math.sin(r.a) * r.r + 0.5, z: 0.4, u: Math.cos(r.a) })) : [],
      co2: has('co2') ? rowOf([-11.3, -8.3, -5.3, 5.3, 8.3, 11.3], DECK + 0.34, -0.5, 13) : [],
      sparks: has('sparks') ? rowOf([-12.8, -9.8, -6.8, -3.8, 3.8, 6.8, 9.8, 12.8], DECK + 0.32, -0.4, 13) : [],
      runway: [],
      balls: has('fireballs') ? rowOf([-10, -4.6, 4.6, 10], DECK + 0.3, -3, 13) : [],
      comets: has('fireworks') ? rowOf([-26, -19, -11, 11, 19, 26], 0.6, -16, 26) : [],
      guns: has('confetti') ? [-13, -8, -3.6, 3.6, 8, 13].map((x) => ({ at: [x, DECK + 0.4, 0.2] as const, to: [-x * 0.02, 1, 0.66] as const })) : [],
      fall: has('sparks') ? { half: 9.5, z: 0.9, glowY: 9, y: (x: number) => CY + Math.sqrt(Math.max(1, 14.2 ** 2 - x * x)) - 0.6 } : null,
      shells: has('fireworks') ? { z: -62, y: 56, half: 52 } : null,
    },
    lasers: {
      top: [30, 60, 90, 120, 150].map((a) => [-Math.cos((a * Math.PI) / 180) * 11.7, CY + Math.sin((a * Math.PI) / 180) * 11.7, -9.0] as const),
      mid: [-10.5, -6.5, 6.5, 10.5].map((x) => [x, DECK + 0.5, -8.4] as const),
      out: [-12.6, -10.2, 10.2, 12.6].map((x) => [x, Math.abs(x) > 11 ? 5.6 : 8.6, -1.6] as const),
      burst: [[-1.9, 4.5, DZ + 0.5], [1.9, 4.5, DZ + 0.5]],
      grid: { half: 12, y: DECK + 0.05, z: -0.6, high: 40, rungX: 16, rungZ: -1.2, rungY: 3.4, rungStep: 2.2 },
      cage: { x: 0, y: DECK, z: -2.6, r: 3.2, open: 6, high: 26 },
      reach: 120,
      gain: has('lasers') ? (has('lasers2') ? 0.85 : 0.7) : 0,
      near: [2.5, 11],
    },
    ball: has('ball') ? { at: [0, 11.4, -3.5], r: 0.75, reach: 70, gain: 0.35 } : null,
    drones: has('drones') ? { at: [0, 48, -58], size: 0.62 } : null,
    bands: has('wrist'),
    crowd: {
      fill(place, rng) {
        const step = 0.74;
        for (let z = 2.5; z < 75; z += step)
          for (let x = -37.5; x < 37.6; x += step) {
            const far = Math.hypot(x * 0.75, z) / 75;
            if (!rng.chance(1.0 - 0.52 * far * far - 0.12 * Math.max(0, (Math.abs(x) - 26) / 11))) continue;
            const px = x + rng.range(-0.27, 0.27);
            const pz = z + rng.range(-0.27, 0.27);
            if (Math.abs(px) < 4.6 && Math.abs(pz - FOH.z) < 3.8) continue;
            if (pz > 39.8 && pz < 41.4) continue;
            if (Math.abs(Math.abs(px) - 24) < 1.2 && Math.abs(pz - 44) < 1.4) continue;
            place(`f${Math.floor((px + 40) / 6)}_${Math.floor(pz / 6)}`, true, px, 0, pz, Math.atan2(-px * 0.8, DZ - pz) + rng.range(-0.25, 0.25));
          }
        for (let i = 0; i < 260; i++) {
          const k = rng.chance(0.5) ? 1 : -1;
          const x = k * rng.range(42.4, 48.6);
          const z = rng.range(4, 72);
          place(`w${k}_${Math.floor(z / 12)}`, true, x, 0, z, rng.chance(0.5) ? k * (Math.PI / 2) + rng.range(-0.6, 0.6) : rng.range(-3, 3));
        }
      },
      front: [11.5, 9.4, -4],
      back: [10, 7.4, 46, 72],
      wrist: [0, DZ, 1.7, 40],
    },
    camera: {
      moves,
      style: {
        epic: ['front', 'wide', 'field', 'flight', 'crane'],
        close: ['dj', 'djSide', 'pit', 'dancers'],
        float: ['crane', 'field', 'back', 'far'],
        crowd: ['floor', 'faces', 'behind', 'far'],
        rush: ['flight', 'pit', 'floor', 'behind', 'craneDown', 'faces'],
        reveal: ['aerial', 'wide', 'field', 'crane'],
        intimate: ['dj', 'far', 'floor', 'front'],
        finale: ['wide', 'lookUp', 'aerial', 'back', 'lookUpFar'],
      },
      event: {
        firework: ['lookUp', 'lookUpFar', 'wide', 'aerial', 'field'], flame: ['front', 'wide', 'pit', 'field'], fireball: ['front', 'wide', 'field'], spark: ['front', 'crane', 'pit', 'dj'],
        co2: ['front', 'behind', 'pit'], confetti: ['behind', 'floor', 'front', 'faces'], streamer: ['behind', 'front', 'floor'], comet: ['wide', 'front', 'lookUp'], waterfall: ['front', 'wide'],
      },
      drones: ['lookUpFar', 'lookUp', 'wide'],
      detail: has('dancers') ? ['dancers', 'djSide'] : ['djSide', 'faces'],
      busy: ['floor', 'pit', 'flight', 'lookUp'],
      play: ['front', 'wide', 'crane', 'field', 'flight'],
      fixed: {
        foh: () => frame(0, 6.2, 27, 0, 8.4, -4, 56, 0.15),
        crowd: () => frame(3.4, 2.05, 9, 0.5, 7, -5, 60, 1.1),
        stage: () => frame(2.2, 6, DZ - 3.2, -0.3, 4.6, 14, 68, 0.2),
        stands: () => frame(31, 13, 50, -8, 7.5, -6, 50, 0.08),
        sky: () => frame(-52, 44, 78, 2, 3, 8, 50, 0.02),
      },
      orbit: null,
      lo: [-110, 0.6, -70],
      hi: [110, 95, 130],
    },
    sound: { room: 'field', stage: [0, 7, -3], sky: [0, 50, -58] },
    build,
    hang,
  };
}
