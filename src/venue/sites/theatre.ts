import * as THREE from 'three';
import { lerp, smooth, type RGB } from '../../core/math';
import { frame, put, type Move } from '../../camera/moves';
import { Geo, V3 } from '../geo';
import { venueMaterial } from '../material';
import type { Rig } from '../Rig';
import { faceOf, march, rowOf, type Built, type Kit, type P3, type Room, type Site } from '../site';
import { STRIP, StripBuilder } from '../Strips';
import type { Dress } from './club';
import { ALU, BLACK, bulbs, canvasFor, DARK, djTable, fitType, hang as hangTruss, ledWalls, lineArray, mirrorOf, paint, paStack, printed, sheet, STEEL, wedge, type Bulb, type Wall } from './parts';

/** The auditorium. The stage house behind the arch is a black box of its own. */
const ROOM: Room = { x0: -15, x1: 15, z0: -0.5, z1: 31, y1: 19 };
const DECK = 1.1;
const OPEN = { half: 9, top: 11.4 };
const BACK = -12.6;
const RISER = { half: 3.6, y: 2.0, z0: -8.6, z1: -4.9 };
const FEET: P3 = [0, RISER.y + 0.06, -6.6];
const BAL = [
  { y: 6.5, z: 17, rows: 14, rise: 0.36, deep: 0.94, curve: 5.2 },
  { y: 12.4, z: 22.4, rows: 8, rise: 0.52, deep: 0.96, curve: 5.4 },
] as const;
const edge = (b: (typeof BAL)[number], x: number) => b.z - b.curve * Math.pow(Math.abs(x) / 15, 2.6);
const BOXES = [
  { z: 3.6, y: 4.1 },
  { z: 7.4, y: 4.4 },
  { z: 3.6, y: 8.6 },
  { z: 7.4, y: 8.9 },
] as const;
const BOX_R = 1.55;

const balconyAt = (x: number, y: number, z: number, heads: number): boolean => {
  for (const b of BAL) {
    const d = z - edge(b, x);
    if (d < 0) continue;
    const top = b.y + (Math.min(d / b.deep, b.rows) - 0.2) * b.rise;
    if (y < top + (d > 0.4 ? heads : 0.5) && y > top - 1.5) return true;
  }
  return false;
};
const solid = (x: number, y: number, z: number): boolean => {
  if (z < -0.5) {
    if (y < DECK || (y < RISER.y && Math.abs(x) < RISER.half && z > RISER.z0 && z < RISER.z1)) return true;
    if (z > -1.2) return Math.abs(x) > OPEN.half || y > OPEN.top;
    return Math.abs(x) > 12 || y > 16 || z < BACK;
  }
  if (y < (z < 0 && Math.abs(x) < 10 ? DECK : z > 1 && Math.abs(x) < 14 ? 1.4 : 0)) return true;
  if (Math.abs(x) > 15 || y > 19 || z > 31) return true;
  if (Math.abs(x) > 13.4) for (const b of BOXES) if (Math.abs(z - b.z) < 1.3 && y > b.y - 0.3 && y < b.y + 1.9) return true;
  return balconyAt(x, y, z, 1.2);
};

const TOWNS: { wall: RGB; velvet: RGB; stone: RGB }[] = [
  { wall: [0.115, 0.018, 0.022], velvet: [0.2, 0.012, 0.016], stone: [0.3, 0.25, 0.18] },
  { wall: [0.022, 0.05, 0.075], velvet: [0.02, 0.06, 0.11], stone: [0.32, 0.27, 0.2] },
  { wall: [0.028, 0.068, 0.05], velvet: [0.13, 0.014, 0.05], stone: [0.31, 0.26, 0.17] },
];
const GOLD: RGB = [0.44, 0.27, 0.085];

const HEAD = /* glsl */ `
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x), mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x), f.y); }
  float damask(vec2 p){ p.x += .5*mod(floor(p.y),2.); vec2 q = fract(p)-.5; q.x = abs(q.x); float a = atan(q.x,q.y), r = length(q*vec2(1.,.82)); float f = r - (.20 + .10*cos(a*5.) + .05*cos(a*9.)); float v = abs(q.x - .47 + .10*sin(p.y*TAU)) - .018; float w = fwidth(p.x)*1.5; return max(smoothstep(w,-w,abs(f)-.028), max(smoothstep(w,-w,r-.07), smoothstep(w,-w,v))); }`;
const BODY = /* glsl */ `
  if(vM.z < -.5){
    emi = vec3(0.);
    if(vM.z > -1.5){
      // Damask paper above dark panelling, with a gilded rail between.
      vec2 w = abs(N.x) > .5 ? vP.zy : vP.xy; float d = damask(w/vec2(.82,1.12)); float seen = smoothstep(.11,.03,fwidth(w.x));
      alb = vC*(.8+.3*vn(w*.8)); alb = mix(alb, alb*2.1 + vec3(.05,.03,.01), d*(.25+.45*seen)); gl = 26.; sp = .1 + .35*d;
      float y = vP.y;
      if(y < 1.5){ vec2 p = vec2(fract(w.x/1.1)-.5, (y-.78)/1.2); float in1 = max(abs(p.x)*1.1-.43, abs(p.y)-.44); alb = vec3(.05,.024,.012)*(1.-.45*smoothstep(.03,.0,abs(in1)))*(.8+.4*vn(w*vec2(1.,14.))); gl = 40.; sp = .5; }
      if(abs(y-1.55) < .05 || abs(y-11.3) < .16){ alb = vec3(.44,.27,.085); gl = 34.; sp = 1.2; }
      // Pilasters every few metres.
      float px = abs(fract((w.x-1.7)/3.85)-.5)*3.85; float pil = smoothstep(1.66,1.67,px);
      if(abs(N.x) > .5 && y > 1.6 && y < 17.4 && pil > .5){ float fl = .5+.5*cos((px-1.795)*TAU/.075); alb = vec3(.30,.25,.18)*(.72+.35*fl); if(y > 16.6 || y < 2.1) alb = vec3(.44,.27,.085); sp = .4; gl = 26.; }
    } else if(vM.z > -2.5){
      // Plaster ceiling: gilt coffers around a painted dome.
      float r = length((vP.xz - vec2(0.,13.))*vec2(1.,.92)); vec2 c = fract(vP.xz/2.4)-.5; float cof = max(abs(c.x),abs(c.y));
      alb = vC*(.8+.3*vn(vP.xz*2.)); float rib = smoothstep(.36,.40,cof); alb = mix(alb*.55, alb, rib); alb = mix(alb, vec3(.44,.27,.085), smoothstep(.03,.015,abs(cof-.385)));
      if(r < 7.6){ float a = atan(vP.x, vP.z-13.); alb = mix(vec3(.05,.10,.19), vec3(.22,.20,.24), .5+.5*vn(vec2(a*3.,r*.9)+vn(vP.xz*.7)*2.)); alb = mix(alb, vec3(.44,.27,.085), smoothstep(.05,.02,abs(abs(r-7.3)-.14)) + smoothstep(.05,.0,abs(fract(a/TAU*16.)-.5)*r*.4-.01)*step(2.,r)*.8); }
      sp = .25;
    } else if(vM.z > -3.5){
      // Worn boards under the crowd.
      float bd = vP.x/.14; float id = floor(bd); float ln = smoothstep(.0,.08+fwidth(bd),abs(fract(bd)-.5)); alb = vC*(.55+.7*hash11(id))*(.7+.5*vn(vec2(vP.z*.6+id*7.,id)))*(.7+.3*(1.-smoothstep(.40,.5,abs(fract(bd)-.5)))); gl = 46.; sp = .4;
    } else if(vM.z > -4.5){
      vec2 t = fract(vP.xz/vec2(1.22,2.44)); vec2 e = min(t,1.-t)*vec2(1.22,2.44); float ln = smoothstep(.003,.010+fwidth(vP.x),min(e.x,e.y)); alb = vC*(.55+.45*ln)*(.75+.5*vn(vP.xz*2.6)); gl = 80.; sp = .65;
      if(N.y > .5) emi += mirrorWall(vP, V, normalize(N+vec3(vn(vP.xz*9.)-.5,0.,vn(vP.zx*9.)-.5)*.02), .045)*(.05+.75*pow(1.-max(dot(N,V),0.),4.));
    } else {
      // Gilded balcony fronts: garlands between shields.
      vec2 w = vec2(atan(vP.x, 26.-vP.z)*21., vP.y); float u = fract(w.x/2.2)-.5; float v = fract(vL.y);
      alb = vC*(.85+.25*vn(w*3.));
    }
  }`;

/** Red velvet and gilt for eighteen hundred. */
export function theatre(d: Dress): Site {
  const { kit } = d;
  const has = (g: Parameters<Kit['has']>[0]) => kit.has(g);
  const town = TOWNS[(d.variant ?? 0) % TOWNS.length];
  const wall: Wall | null = has('wall') ? { x: 0, y: 6.05, z: -11.2, w: 12.6, h: 7.0 } : null;
  const canvas = canvasFor(0, 2.55, 12.6);

  const build = (): Built => {
    const group = new THREE.Group();
    const add = (...o: THREE.Object3D[]) => {
      for (const q of o) q.frustumCulled = false;
      group.add(...o);
    };
    const { x0, x1, z0, z1, y1 } = ROOM;
    const m = mirrorOf(wall, canvas);

    const s = new Geo();
    s.set(town.wall, 26, 0.15, -1);
    s.quad([x0, 0, z1], [x0, 0, z0], [x0, y1, z0], [x0, y1, z1]);
    s.quad([x1, 0, z0], [x1, 0, z1], [x1, y1, z1], [x1, y1, z0]);
    s.quad([x1, 0, z1], [x0, 0, z1], [x0, y1, z1], [x1, y1, z1]);
    s.set([0.3, 0.27, 0.22], 14, 0.2, -2).quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]);
    s.set([0.06, 0.03, 0.018], 46, 0.4, -3).quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0]);
    s.set([0.013, 0.013, 0.015], 70, 0.6, -4);
    s.quad([-11.8, DECK, 0], [11.8, DECK, 0], [11.8, DECK, BACK], [-11.8, DECK, BACK]);
    s.quad([-RISER.half, RISER.y, RISER.z1], [RISER.half, RISER.y, RISER.z1], [RISER.half, RISER.y, RISER.z0], [-RISER.half, RISER.y, RISER.z0]);
    // Around the arch.
    s.set(town.stone, 20, 0.2);
    const { half: oh, top: ot } = OPEN;
    s.quad([x0, 0, z0], [-oh, 0, z0], [-oh, y1, z0], [x0, y1, z0]);
    s.quad([oh, 0, z0], [x1, 0, z0], [x1, y1, z0], [oh, y1, z0]);
    s.quad([-oh, ot, z0], [oh, ot, z0], [oh, y1, z0], [-oh, y1, z0]);
    add(new THREE.Mesh(s.build(), venueMaterial({ lightMap: true, walls: true, uniforms: m.uniforms, fragmentHead: m.head + HEAD, fragmentBody: BODY })));

    const g = new Geo();
    // Three nested gilt frames.
    for (const [o, w, p] of [[0.16, 0.34, 0.24], [0.62, 0.2, 0.14], [1.1, 0.42, 0.2]] as const) {
      g.set(GOLD, 34, 1.3);
      for (const k of [-1, 1]) g.box(k * (oh + o), (ot + o) / 2, z0 + p / 2, w, ot + o + w / 2, p);
      g.box(0, ot + o, z0 + p / 2, (oh + o) * 2 + w, w, p);
    }
    // Crest above the arch.
    g.set(GOLD, 34, 1.3).lathe(0, ot + 1.7, z0 + 0.1, [[0.9, -0.5], [1.15, 0], [0.9, 0.5], [0.3, 0.9], [0.05, 1.3]], 20);
    for (const k of [-1, 1]) for (let i = 1; i < 6; i++) g.lathe(k * (0.9 + i * 0.75), ot + 1.55 - i * 0.05, z0 + 0.12, [[0.05, -0.3], [0.4 - i * 0.045, 0], [0.05, 0.42]], 10);
    // Stage lip and steps, black legs and the drape at the back.
    g.set([0.016, 0.015, 0.016], 16, 0.15).box(0, DECK / 2 - 0.02, 0.01, 24, DECK - 0.04, 0.04);
    g.set(GOLD, 34, 1).box(0, DECK - 0.03, 0.03, 24, 0.07, 0.08);
    g.set([0.02, 0.02, 0.024], 30, 0.3).box(0, (RISER.y + DECK) / 2, (RISER.z0 + RISER.z1) / 2, RISER.half * 2 - 0.02, RISER.y - DECK - 0.01, RISER.z1 - RISER.z0 - 0.02);
    g.set([0.007, 0.007, 0.008], 4, 0.02);
    for (const z of [-2.4, -5.8, -9.2]) for (const k of [-1, 1]) g.box(k * 11, 7.5, z, 3.2, 13, 0.06);
    g.quad([-12, 0, BACK], [12, 0, BACK], [12, 16, BACK], [-12, 16, BACK]);
    for (const k of [-1, 1]) g.box(k * 12, 8, BACK / 2, 0.1, 16, -BACK);
    for (const z of [-1.6, -7.4]) g.box(0, 13.2, z, 24, 3.4, 0.06);

    // Balconies.
    const N = 40;
    for (const b of BAL) {
      const xs = Array.from({ length: N + 1 }, (_, i) => lerp(x0, x1, i / N));
      const strip = (za: (x: number) => number, ya: number, zb: (x: number) => number, yb: number, flip = false) => {
        for (let i = 0; i < N; i++) {
          const a = xs[i], c = xs[i + 1];
          const p0 = [a, ya, za(a)], p1 = [c, ya, za(c)], q1 = [c, yb, zb(c)], q0 = [a, yb, zb(a)];
          if (flip) g.quad(p1, p0, q0, q1);
          else g.quad(p0, p1, q1, q0);
        }
      };
      const E = (off: number) => (x: number) => edge(b, x) + off;
      // Parapet: plinth, swelling front, rail.
      g.set(town.stone, 20, 0.35);
      strip(E(0.1), b.y - 1.25, E(-0.16), b.y - 0.95, true);
      strip(E(-0.16), b.y - 0.95, E(-0.24), b.y - 0.35, true);
      strip(E(-0.24), b.y - 0.35, E(-0.05), b.y + 0.1, true);
      strip(E(-0.05), b.y + 0.1, E(-0.05), b.y + 0.42, true);
      g.set(GOLD, 34, 1.3);
      strip(E(-0.12), b.y + 0.42, E(-0.12), b.y + 0.54, true);
      strip(E(-0.2), b.y - 0.98, E(-0.2), b.y - 0.9, true);
      strip(E(-0.27), b.y - 0.4, E(-0.27), b.y - 0.3, true);
      for (let i = 0; i < N; i++) {
        const x = (xs[i] + xs[i + 1]) / 2;
        g.lathe(x, b.y - 0.64, edge(b, x) - 0.2, i % 2 ? [[0.02, -0.26], [0.2, -0.05], [0.16, 0.12], [0.02, 0.24]] : [[0.02, -0.1], [0.1, 0], [0.02, 0.1]], 8);
      }
      g.set(town.velvet, 10, 0.15);
      strip(E(-0.15), b.y + 0.54, E(0.12), b.y + 0.55, true);
      // Steps for the seats, and the plaster underneath.
      for (let r = 0; r < b.rows; r++) {
        g.set([0.05, 0.02, 0.02], 10, 0.08);
        strip(E(r * b.deep + b.deep), b.y - 0.35 + r * b.rise, E(r * b.deep), b.y - 0.35 + r * b.rise);
        g.set([0.07, 0.055, 0.04], 10, 0.08);
        strip(E((r + 1) * b.deep), b.y - 0.35 + r * b.rise, E((r + 1) * b.deep), b.y - 0.35 + (r + 1) * b.rise, true);
      }
      g.set([0.2, 0.17, 0.13], 14, 0.15);
      strip(E(0.1), b.y - 1.25, E(b.rows * b.deep), b.y - 1.25 + b.rows * b.rise * 0.7);
    }
    // Side boxes with their little curtains.
    for (const k of [-1, 1])
      for (const b of BOXES) {
        const x = k * 14.6;
        g.set(town.stone, 20, 0.35).lathe(x, b.y, b.z, [[0.3, -1.1], [0.9, -0.8], [BOX_R, -0.35], [BOX_R + 0.08, 0.2], [BOX_R, 0.75]], 28);
        g.set(GOLD, 34, 1.3).lathe(x, b.y, b.z, [[BOX_R + 0.02, 0.72], [BOX_R + 0.12, 0.79], [BOX_R + 0.02, 0.86]], 28).lathe(x, b.y, b.z, [[BOX_R + 0.02, -0.4], [BOX_R + 0.1, -0.35], [BOX_R + 0.02, -0.28]], 28);
        g.set([0.04, 0.018, 0.018], 8, 0.05).cyl(x, b.y - 0.36, b.z, BOX_R, 0.3, 24);
        g.set([0.012, 0.008, 0.008], 6, 0.03).box(k * 14.96, b.y + 1.6, b.z, 0.06, 3.0, 2.7);
        g.set(GOLD, 34, 1.3).box(k * 14.9, b.y + 3.2, b.z, 0.14, 0.16, 3.1);
        for (const q of [-1, 1]) {
          g.set(GOLD, 34, 1.3).box(k * 14.9, b.y + 1.6, b.z + q * 1.5, 0.12, 3.2, 0.14);
          g.set(town.velvet, 10, 0.2);
          for (let i = 0; i < 4; i++) g.bar(V3(k * 14.86, b.y + 3.1, b.z + q * (1.4 - i * 0.12)), V3(k * 14.84, b.y + 0.2, b.z + q * (1.42 - i * 0.03)), 0.09, 6);
        }
      }

    // Velvet: gathered at the sides, swagged across the top.
    const cloth = (pt: (u: number, v: number) => P3, nu: number, nv: number) => sheet(g, pt, nu, nv, () => [0, 0, 1]);
    g.set(town.velvet, 12, 0.3);
    for (const k of [-1, 1])
      cloth((u, v) => {
        const y = lerp(DECK, ot + 0.2, v);
        const tie = Math.exp(-(((y - 4.3) / 1.5) ** 2));
        const w = lerp(2.5 + 0.5 * v, 0.95, tie);
        return [k * (oh + 0.1 - u * w), y, -0.95 + 0.2 * Math.sin(u * 44) * (1 - 0.55 * tie)];
      }, 88, 22);
    g.set(GOLD, 34, 1.2);
    for (const k of [-1, 1]) g.bar(V3(k * (oh + 0.1), 4.35, -0.72), V3(k * (oh - 0.95), 4.2, -0.7), 0.07, 8);
    const swags = 5;
    for (let i = 0; i < swags; i++) {
      const xa = -oh + (i * 2 * oh) / swags;
      const w = (2 * oh) / swags;
      g.set(town.velvet, 12, 0.3);
      cloth((u, v) => {
        const h = 1.0 + 1.0 * Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
        return [xa + u * w, ot + 0.2 - v * h, -0.72 + 0.13 * Math.sin(v * 20 + Math.cos((u - 0.5) * Math.PI) * 5)];
      }, 18, 22);
      g.set(GOLD, 30, 0.9);
      cloth((u, v) => {
        const h = 1.0 + 1.0 * Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
        return [xa + u * w, ot + 0.2 - h - v * 0.2, -0.7 + 0.02 * Math.sin(u * 150)];
      }, 40, 2);
    }

    // The show: table, speakers, trusses, monitors.
    djTable(g, FEET, 1.04, 3.0, RISER.y);
    for (const k of [-1, 1]) {
      paStack(g, k * 9.9, DECK, -0.1 + 0.55, -k * 0.12, 1.15, 2, 0);
      lineArray(g, k * 9.9, 9.6, 0.5, 9, -k * 0.1, 0.72);
      g.set(DARK, 20, 0.3).bar(V3(k * 9.9, 9.7, 0.4), V3(k * 9.9, 19, 0.4), 0.02, 4);
      wedge(g, k * 2.4, DECK, -1.1, Math.PI + k * 0.2, 1.1);
      wedge(g, k * 2.3, RISER.y, -6.3, k * 1.9, 1);
    }
    for (const [z, y] of [[-2.5, 9.9], [-5.9, 10.3], [-9.3, 10.6]]) hangTruss(g, -8.6, 8.6, y, z, 0.4, 16);
    if (has('heads')) for (const k of [-1, 1]) g.set(ALU, 40, 0.5).truss([V3(k * 8.1, DECK, -7.6), V3(k * 8.1, 9.2, -7.6)], 0.36, 0.6, 0.022, 0.011, false, V3(1, 0, 0));
    if (wall) {
      g.set(BLACK, 12, 0.1).box(0, wall.y, wall.z - 0.2, wall.w + 0.3, wall.h + 0.3, 0.34);
      g.set(STEEL, 40, 0.5);
      for (const x of [-4, 0, 4]) g.truss([V3(x, DECK, wall.z - 0.7), V3(x, wall.y + wall.h / 2, wall.z - 0.7)], 0.4, 0.8, 0.02, 0.01, false, V3(1, 0, 0));
    }
    if (has('lasers')) for (const x of [-5.5, -1.9, 1.9, 5.5]) g.set([0.02, 0.02, 0.024], 40, 0.6).box(x, 10.0, -9.0, 0.4, 0.22, 0.44);
    if (has('sparks')) for (const x of [-7.6, -5.4, -3.2, 3.2, 5.4, 7.6]) g.set([0.022, 0.022, 0.025], 34, 0.5).box(x, DECK + 0.14, -0.45, 0.28, 0.28, 0.28);
    if (has('co2')) for (const x of [-6.5, -4.3, 4.3, 6.5]) g.set([0.12, 0.122, 0.13], 40, 0.6).cyl(x, DECK, -0.8, 0.07, 0.3, 10);
    if (has('flames')) for (const x of [-7, -2.6, 2.6, 7]) g.set([0.03, 0.03, 0.033], 30, 0.5).box(x, DECK + 0.16, -1.3, 0.36, 0.32, 0.36);
    if (has('ball')) g.set(DARK, 20, 0.4).bar(V3(0, 12.6, 4.5), V3(0, y1, 4.5), 0.014, 5);
    // Sound desk under the balcony.
    g.set([0.022, 0.022, 0.025], 16, 0.2).box(0, 0.5, 19.4, 4.2, 1.0, 1.0);
    g.set([0.2, 0.42, 0.7], 10, 0, 0.55).box(-0.9, 1.3, 19.1, 0.7, 0.36, 0.02).box(0.9, 1.3, 19.1, 0.7, 0.36, 0.02);
    add(new THREE.Mesh(g.build(), venueMaterial({ lightMap: true, walls: false, side: THREE.DoubleSide })));
    if (wall) add(ledWalls([wall], canvas, 0.024));
    else {
      // No screens yet: a painted cloth with the name on it does the job.
      const t = paint(2048, 768, (c, w, h) => {
        c.fillStyle = '#08080a';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#f3efe6';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        const q = fitType(c, d.name.toUpperCase(), 900, 560, w * 0.9);
        c.fillText(d.name.toUpperCase(), w / 2, h / 2 + q * 0.05);
        c.fillStyle = '#e8402c';
        c.fillRect(w * 0.05, h * 0.9, w * 0.9, 14);
        c.fillRect(w * 0.05, h * 0.07, w * 0.9, 14);
      });
      add(printed(t, [{ at: [0, 6.2, -10.6], w: 11.6, h: 4.35 }], { map: false, glow: 0.02 }));
      const star: Bulb[] = [];
      for (let i = 0; i < 260; i++) {
        const u = ((i * 0.618034) % 1) * 2 - 1;
        const v = (i * 0.754877) % 1;
        star.push({ p: [u * 9.4, 2.4 + v * 9.6, BACK + 0.08], c: [1.6, 1.8, 2.4], r: 0.014 });
      }
      add(bulbs(star, 'twinkle', 1).mesh);
    }

    const t = new StripBuilder();
    const X = V3(1, 0, 0);
    const Y = V3(0, 1, 0);
    t.line(-oh, DECK - 0.12, 0.055, oh, DECK - 0.12, 0.055, 0.05, STRIP.riser, Y);
    t.line(-RISER.half, RISER.y - 0.08, RISER.z1 + 0.01, RISER.half, RISER.y - 0.08, RISER.z1 + 0.01, 0.06, STRIP.riser, Y);
    for (const k of [-1, 1]) if (has('heads')) for (const q of [-0.2, 0.2]) t.line(k * 8.1 + q, DECK + 0.1, -7.4, k * 8.1 + q, 9.2, -7.4, 0.05, STRIP.wing, X);
    if (wall) {
      const w = wall.w / 2 + 0.08, a = wall.y - wall.h / 2, b = wall.y + wall.h / 2;
      t.line(-w, a, wall.z + 0.03, -w, b, wall.z + 0.03, 0.06, STRIP.frame, X).line(w, a, wall.z + 0.03, w, b, wall.z + 0.03, 0.06, STRIP.frame, X).line(-w, b, wall.z + 0.03, w, b, wall.z + 0.03, 0.06, STRIP.frame, Y);
    }
    add(t.build());

    // Lamps of the house: chandelier, balcony fronts, sconces.
    const warm: RGB = [5.2, 3.1, 1.25];
    const lamps: Bulb[] = [];
    const ch = new Geo().set(GOLD, 40, 1.4);
    const C = V3(0, 14.4, 13);
    ch.bar(V3(0, 15.6, 13), V3(0, y1, 13), 0.05, 6).lathe(C.x, C.y, C.z, [[0.05, -1.3], [0.35, -1.0], [0.18, -0.5], [0.3, 0], [0.12, 0.8], [0.2, 1.2]], 14);
    for (const [r, y, n] of [[2.5, -0.35, 30], [1.8, 0.35, 22], [1.1, 0.95, 14], [1.6, -0.95, 18]] as const) {
      for (let i = 0; i < 40; i++) ch.bar(V3(C.x + Math.cos((i / 40) * 6.2832) * r, C.y + y, C.z + Math.sin((i / 40) * 6.2832) * r), V3(C.x + Math.cos(((i + 1) / 40) * 6.2832) * r, C.y + y, C.z + Math.sin(((i + 1) / 40) * 6.2832) * r), 0.035, 5);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.2832;
        if (i % 3 === 0) ch.bar(V3(C.x, C.y + y + 0.35, C.z), V3(C.x + Math.cos(a) * r, C.y + y, C.z + Math.sin(a) * r), 0.018, 4);
        lamps.push({ p: [C.x + Math.cos(a) * r, C.y + y + 0.16, C.z + Math.sin(a) * r], c: warm, r: 0.06 });
        lamps.push({ p: [C.x + Math.cos(a + 0.06) * r * 0.97, C.y + y - 0.22, C.z + Math.sin(a + 0.06) * r * 0.97], c: [0.9, 0.85, 0.75], r: 0.035 });
      }
    }
    add(new THREE.Mesh(ch.build(), venueMaterial()));
    for (const b of BAL) for (let i = 0; i < 74; i++) { const x = lerp(-14.7, 14.7, i / 73); lamps.push({ p: [x, b.y + 0.26, edge(b, x) - 0.12], c: warm, r: 0.034 }); }
    for (const k of [-1, 1]) for (let i = 0; i < 4; i++) for (const q of [-0.12, 0.12]) lamps.push({ p: [k * 14.78, 3.1, 11.3 + i * 3.85 + q], c: warm, r: 0.05 });
    for (let i = 0; i < 40; i++) for (const k of [-1, 1]) lamps.push({ p: [k * (oh + 0.62), 0.6 + (i / 39) * (ot + 0.1), z0 + 0.2], c: warm, r: 0.032 });
    for (let i = 0; i < 62; i++) lamps.push({ p: [lerp(-oh - 0.4, oh + 0.4, i / 61), ot + 0.62, z0 + 0.2], c: warm, r: 0.032 });
    const lit = bulbs(lamps);
    add(lit.mesh);

    return {
      group,
      feed: [group],
      halos: [],
      light(map, house) {
        const b = 0.1 + 0.9 * house;
        lit.level.value = 0.16 + 0.84 * house;
        const w: RGB = [1, 0.66, 0.34];
        const h = house * house * 1.9;
        if (h > 0.004) {
          for (const [x, z] of [[0, 5], [-7, 12], [7, 12], [0, 20], [-8, 26], [8, 26]]) map.glow(x, z, 7, h * w[0], h * w[1], h * w[2]);
          map.wallGlow(4, 0, 19, 13, 2.6, h * w[0] * 1.3, h * w[1] * 1.3, h * w[2] * 1.3);
          for (const f of [0, 1] as const) for (const z of [4, 14, 24]) map.wallGlow(f, f ? x1 : x0, 9, z, 3, h * w[0], h * w[1], h * w[2]);
          map.wallGlow(2, 0, 14, z0, 3, h * w[0], h * w[1], h * w[2]);
        }
        for (const f of [0, 1] as const)
          for (let i = 0; i < 4; i++) map.wallGlow(f, f ? x1 : x0, 3.2, 11.3 + i * 3.85, 0.34, 0.75 * b * w[0], 0.75 * b * w[1], 0.75 * b * w[2]);
        for (const k of [-1, 1]) for (let i = 0; i < 4; i++) map.wallGlow(2, k * (oh + 0.8), 1.5 + i * 3.2, z0, 0.42, 0.3 * b * w[0], 0.3 * b * w[1], 0.3 * b * w[2]);
        for (let i = 0; i < 5; i++) map.wallGlow(2, -8 + i * 4, ot + 0.8, z0, 0.42, 0.3 * b * w[0], 0.3 * b * w[1], 0.3 * b * w[2]);
      },
    };
  };

  const hang = (rig: Rig) => {
    const DN = [0, -1, 0] as const;
    const UP = [0, 1, 0] as const;
    const big = has('heads');
    const bar = (z: number, y: number, n: number, kinds: ('beam' | 'wash' | 'spot')[], row: number) => {
      for (let i = 0; i < n; i++) {
        const u = (i / (n - 1)) * 2 - 1;
        const k = kinds[i % kinds.length];
        const f = rig.add(k === 'beam' ? 'roof' : k, k, u * 7.9, y - 0.42, z, DN, u, row / 2);
        f.col = i;
        f.row = row;
      }
    };
    bar(-2.5, 9.9, 7, ['wash', 'spot'], 0);
    bar(-5.9, 10.3, big ? 12 : 6, ['beam'], 1);
    bar(-9.3, 10.6, big ? 10 : 5, big ? ['beam'] : ['beam', 'wash'], 2);
    const fl = big ? [-8, -6.4, -4.9, 4.9, 6.4, 8] : [-7.4, 7.4, -5, 5];
    fl.forEach((x, i) => (rig.add('floor', 'beam', x, DECK + 0.24, -4.2 - 0.3 * Math.abs(x), UP, x / 8, 0).col = i));
    for (const x of big ? [-3.2, -2.2, 2.2, 3.2] : [-2.8, 2.8]) rig.add('riser', 'beam', x, RISER.y + 0.24, -8.0, UP, x / 4, 0);
    if (big)
      for (const k of [-1, 1])
        for (let r = 0; r < 5; r++) {
          const f = rig.add('ladder', 'beam', k * 8.1, 2.6 + r * 1.5, -7.3, [0, 0, 1], k * 0.9, r / 4);
          f.row = r;
          f.col = k < 0 ? 0 : 1;
        }
    // Lamps on the balcony front reach back over everybody's heads.
    for (const x of [-10, -6, 6, 10]) rig.add('rim', 'beam', x, 5.05, edge(BAL[0], x) - 0.35, DN, x / 10, 0.5).a = Math.PI / 2;
    for (const x of [-3.4, 3.4]) rig.add('follow', 'follow', x, 17.6, 29.6, DN, Math.sign(x), 0, 0.35);

    for (let i = 0; i < 5; i++) rig.strobe(-6 + i * 3, 10.42, -5.62, 0, 0.25, 'roof', (i - 2) / 2, 0, 0.6, 0.26);
    if (has('strobes')) for (const k of [-1, 1]) for (let r = 0; r < 5; r++) for (const q of [0, 1]) rig.strobe(k * (7.0 - q * 0.66 + (wall ? 0.35 : 0)), 3.0 + r * 1.5, -10.4, 0, 0, 'ladder', k * (0.8 - q * 0.1), r / 4, 0.56, 0.28);
    for (let i = 0; i < 4; i++) rig.blinder(-6 + i * 4, 10.05, -2.2, 0, 0.42, 'roof', (i - 1.5) / 1.5, 0, 0.7, 0.4);
    for (const x of [-12, 12]) rig.blinder(x, 5.6, edge(BAL[0], x) - 0.4, Math.PI, 0.1, 'tower', Math.sign(x), 0, 0.6, 0.34);
  };

  const DZ = FEET[2];
  const moves: Record<string, Move> = {
    front: (k, t, s, _r, o) => put(o, s * lerp(1.6, -0.9, k), 3.7 + 0.15 * Math.sin(t * 0.3), lerp(14.5, 12.2, k), 0, 5.0, -5, lerp(52, 49, k), 0.12),
    wide: (k, _t, s, _r, o) => put(o, s * lerp(3.4, 2, k), lerp(8.9, 8.5, k), lerp(18.4, 17.6, k), 0, 5.9, -3, lerp(54, 51, k), 0.06),
    gods: (k, _t, s, _r, o) => put(o, s * lerp(5, 3.4, k), lerp(16.6, 16.2, k), lerp(27.2, 26.4, k), 0, 6.2, 0, lerp(50, 47, k), 0.1),
    crane: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(-7.5, 5, e), lerp(2.6, 7.6, e), lerp(5.5, 9.5, e), 0, lerp(4.4, 5.2, e), -5, 58, 0.1, s * 0.03); },
    flight: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * Math.sin(e * 2.4) * 3.4, lerp(10.4, 3.6, e), lerp(16.5, 2.8, e), 0, lerp(5, 4, e), -6, lerp(56, 66, e), 0.12); },
    floor: (_k, t, s, r, o) => put(o, s * (2 + 5 * r) + 0.08 * Math.sin(t * 0.5), 1.78, 4.5 + 6 * ((r * 7.7) % 1), s * 0.6, 4.4, -5, 60, 1.2),
    pit: (k, t, s, r, o) => put(o, s * lerp(5 + 2 * r, 3.2 + 2 * r, k), 1.35, 0.7, s * 0.5, 5 + 0.1 * Math.sin(t * 0.4), -6.5, 74, 0.6, s * 0.05),
    dj: (k, _t, s, _r, o) => put(o, s * lerp(2.4, 1.5, k), 3.6, lerp(DZ + 4.4, DZ + 3.8, k), 0, 3.6, DZ, lerp(34, 29, k), 0.45),
    djSide: (k, _t, s, _r, o) => put(o, s * lerp(4.4, 3.8, k), 4.0, lerp(DZ - 2.2, DZ - 1.7, k), s * -2, 3.1, DZ + 2.4, 50, 0.5),
    behind: (k, t, s, _r, o) => put(o, s * lerp(2.2, 0.9, k), lerp(4.9, 4.4, k), DZ - 2.6, s * -0.5, 4.6, 14, lerp(66, 72, k), 0.25 + 0.05 * Math.sin(t)),
    faces: (k, _t, s, r, o) => put(o, s * lerp(2 + 4 * r, 3.5 + 4 * r, k), 2.5, -0.6, s * lerp(4 + 4 * r, 3.4 + 4 * r, k), 1.6, 8, lerp(50, 43, k), 0.4),
    house: (k, _t, s, _r, o) => put(o, s * lerp(-7, -4.5, k), lerp(3.4, 5, k), -1.8, s * lerp(3, 5, k), 7.4, 20, 68, 0.12),
    dancers: (k, _t, s, _r, o) => put(o, s * lerp(5.4, 7, k), 1.9, 1.7, s * lerp(3, 4.4, k), 2.2, -2.8, 50, 0.4),
    box: (k, _t, s, _r, o) => put(o, s * lerp(12.3, 11.9, k), 6.4, lerp(11.4, 10.6, k), s * -1.6, 4.8, -3, lerp(56, 52, k), 0.15),
    rig: (k, _t, s, _r, o) => put(o, s * lerp(-6, -3, k), 10.9, -3.6, s * 2, 2, lerp(5, 8, k), 72, 0.05, s * 0.05),
    lookUp: (k, t, s, _r, o) => put(o, s * 1.4, 1.7, lerp(7, 5.4, k), 0, 9.5, 0.5, 78, 0.4, t * 0.015 * s),
  };

  return {
    id: 'theatre',
    key: `theatre ${[...kit].sort().join()} ${d.variant ?? 0} ${d.name}`,
    lmap: { x0: -16, x1: 16, z0: -13, z1: 32 },
    room: ROOM,
    surfaceY: (x, z) => {
      if (z < 0) return Math.abs(x) < RISER.half && z > RISER.z0 && z < RISER.z1 ? RISER.y : DECK;
      return 0;
    },
    castBeam: march(solid, () => false, 0.7, 1.4),
    face(x, y, z) {
      if (z < -0.4) return -1;
      const f = faceOf(ROOM, x, y, z);
      return f;
    },
    src: {
      main: [0, 6, -10.6, 4],
      wingL: [-5, 5, -10.6, 2],
      wingR: [5, 5, -10.6, 2],
      imagL: [-6, 5, -10.4, 1.5],
      imagR: [6, 5, -10.4, 1.5],
      rig: [0, 9.6, -5.4, 5.5],
      pyro: [0, 3, -1, 3],
      flash: [0, 8, -8, 5.5],
      sky: [0, 12, 8, 6],
    },
    screens: { main: wall ? 2.8 : 0, side: wall ? 1.2 : 0 },
    gain: { beam: 1, spot: 1.1, rig: 5, flash: 3, bounce: 2.6, flare: 0.7 },
    optics: {
      beam: { r0: 0.058, tan: 0.0185, flux: 0.36, len: 60, decay: 0.014, size: 0.6 },
      spot: { r0: 0.065, tan: 0.11, flux: 0.85, len: 60, decay: 0.015, size: 0.66 },
      wash: { r0: 0.11, tan: 0.3, flux: 1.05, len: 40, decay: 0.026, size: 0.68 },
      follow: { r0: 0.1, tan: 0.012, flux: 0.05, len: 60, decay: 0.004, size: 0.9 },
    },
    ambient: [0.0085, 0.008, 0.009],
    day: [0.05, 0.036, 0.022],
    air: { fog: 4, grain: 2.7, thinY: 14, thin: 0.014 },
    strips: { pitch: 0.42, pace: 2.4 },
    points: { dj: [0, 3.7, DZ], bstage: [0, 2.6, -1.8], sky: [0, 60, 2], mid: [0, 5, 8], crowd: [0, 1.6, 14], ball: [0, 12, 4.5] },
    star: [0, 3.55, DZ],
    elev: { roof: -0.34, spot: -0.5, wash: -0.9, ladder: 0.05, rim: 0.3 },
    borrow: {
      roof: ['arch', 'halo2', 'halo1', 'ladder', 'rim', 'tower'],
      floor: ['riser', 'runway', 'ladder'],
      riser: ['floor', 'runway', 'ladder'],
      ladder: ['arch', 'roof', 'halo2'],
      wash: ['spot', 'halo1', 'roof'],
      spot: ['roof', 'tower', 'halo0'],
      rim: ['delay', 'arch'],
    },
    dj: { at: FEET, scale: 1.04, key: [0, 17, 29] },
    dancers: {
      n: has('dancers2') ? 8 : has('dancers') ? 4 : 0,
      at: (i, n) => {
        const u = (i - (n - 1) / 2) / ((n - 1) / 2);
        return [u * (n > 4 ? 7.2 : 5.6) + Math.sign(u) * 0.7, DECK, -2.6 - (i & 1) * 1.1 - 0.5 * Math.abs(u)];
      },
      drop: 2.4,
    },
    feed: false,
    fx: {
      size: 0.34,
      flames: has('flames') ? rowOf([-7, -2.6, 2.6, 7], DECK + 0.34, -1.3, 8) : [],
      flamesUp: [],
      co2: has('co2') ? rowOf([-6.5, -4.3, 4.3, 6.5], DECK + 0.3, -0.8, 8) : [],
      sparks: has('sparks') ? rowOf([-7.6, -5.4, -3.2, 3.2, 5.4, 7.6], DECK + 0.3, -0.45, 8) : [],
      runway: [],
      balls: has('fireballs') ? rowOf([-4.6, 4.6], DECK + 0.2, -3.4, 8) : [],
      comets: [],
      guns: has('confetti') ? [-8.2, -4.4, 4.4, 8.2].map((x) => ({ at: [x, DECK + 0.4, 0.1] as const, to: [-x * 0.03, 1, 0.72] as const })) : [],
      fall: null,
      shells: null,
    },
    lasers: {
      top: [-5.5, -1.9, 1.9, 5.5].map((x) => [x, 9.95, -8.7] as const),
      mid: [-6.6, -4.2, 4.2, 6.6].map((x) => [x, DECK + 0.4, -7.6] as const),
      out: [-7.9, -6, 6, 7.9].map((x) => [x, 8.6, -7.2] as const),
      burst: [[-1.7, 3.3, DZ + 0.4], [1.7, 3.3, DZ + 0.4]],
      grid: { half: 8, y: DECK + 0.05, z: -0.7, high: 9.6, rungX: 8.6, rungZ: -0.9, rungY: 2.2, rungStep: 1.3 },
      cage: { x: 0, y: DECK, z: -3.2, r: 2.6, open: 3, high: 9 },
      reach: 60,
      gain: has('lasers') ? 0.8 : 0,
      near: [1.6, 7],
    },
    ball: has('ball') ? { at: [0, 12, 4.5], r: 0.55, reach: 48, gain: 0.1 } : null,
    drones: null,
    bands: has('wrist'),
    crowd: {
      fill(place, rng) {
        const step = 0.66;
        for (let z = 1.2; z < 29.6; z += step)
          for (let x = -13.6; x < 13.7; x += step) {
            if (!rng.chance(0.93 - 0.3 * Math.max(0, (z - 8) / 22) - 0.25 * Math.max(0, (Math.abs(x) - 10) / 4))) continue;
            const px = x + rng.range(-0.22, 0.22);
            const pz = z + rng.range(-0.22, 0.22);
            if (Math.abs(px) < 2.8 && pz > 18.2 && pz < 20.8) continue;
            place(`f${Math.floor((px + 15) / 5)}_${Math.floor(pz / 5)}`, true, px, 0, pz, Math.atan2(-px * 0.8, DZ - pz) + rng.range(-0.2, 0.2));
          }
        BAL.forEach((b, bi) => {
          for (let r = 0; r < b.rows; r++)
            for (let x = -14.3; x < 14.4; x += 0.6) {
              if (Math.abs(Math.abs(x) - 5) < 0.45 || rng.chance(0.07)) continue;
              const z = edge(b, x) + (r + 0.5) * b.deep;
              if (z > 30.6) continue;
              place(`b${bi}_${Math.floor((x + 15) / 5)}`, false, x + rng.range(-0.06, 0.06), b.y - 0.35 + r * b.rise, z, Math.atan2(-x * 0.9, DZ - z) + rng.range(-0.1, 0.1));
            }
        });
        for (const k of [-1, 1]) for (const b of BOXES) for (const q of [-0.75, 0, 0.75]) place('box', false, k * (13.75 + 0.4 * Math.abs(q)), b.y - 0.06, b.z + q, Math.atan2(-k * 13, DZ - b.z) + rng.range(-0.15, 0.15));
      },
      front: [7, 9.4, -5.4],
      back: [6, 7.6, 22, 32],
      wrist: [0, DZ, 2.6, 17],
    },
    camera: {
      moves,
      style: {
        epic: ['front', 'wide', 'gods', 'flight', 'crane', 'box'],
        close: ['dj', 'djSide', 'pit', 'dancers'],
        float: ['crane', 'box', 'wide', 'gods', 'rig'],
        crowd: ['floor', 'faces', 'behind', 'house'],
        rush: ['flight', 'pit', 'floor', 'behind', 'rig', 'faces'],
        reveal: ['gods', 'wide', 'house', 'crane'],
        intimate: ['dj', 'box', 'floor', 'front'],
        finale: ['front', 'behind', 'gods', 'house', 'lookUp'],
      },
      event: { flame: ['front', 'wide', 'box', 'pit'], fireball: ['front', 'wide'], spark: ['front', 'crane', 'pit', 'dj'], co2: ['front', 'behind', 'pit', 'box'], confetti: ['behind', 'house', 'floor', 'front'], streamer: ['behind', 'front'] },
      drones: ['wide'],
      detail: has('dancers') ? ['dancers', 'djSide'] : ['djSide', 'faces'],
      busy: ['floor', 'pit', 'flight', 'lookUp'],
      play: ['front', 'wide', 'crane', 'gods', 'box'],
      fixed: {
        foh: () => frame(0, 4.2, 14.6, 0, 5.1, -5, 52, 0.15),
        crowd: () => frame(2.6, 1.78, 7, 0.3, 4.4, -5, 60, 1.1),
        stage: () => frame(1.7, 4.9, DZ - 2.4, -0.3, 4.6, 14, 70, 0.2),
        stands: () => frame(4.4, 16.7, 27, 0, 6.2, 0, 50, 0.1),
        sky: () => frame(-9, 17.6, 14, 2, 1, 2, 70, 0.03),
      },
      orbit: null,
      lo: [-14.4, 0.5, -11.8],
      hi: [14.4, 18.4, 30.4],
    },
    sound: { room: 'hall', stage: [0, 5, -4], sky: [0, 14, 8] },
    build,
    hang,
  };
}
