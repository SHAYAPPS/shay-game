import * as THREE from 'three';
import { lerp, smooth, type RGB } from '../../core/math';
import { frame, put, type Move } from '../../camera/moves';
import { Rng } from '../../core/math';
import { Geo, V3 } from '../geo';
import { venueMaterial } from '../material';
import type { Rig } from '../Rig';
import { castBox, castRoom, faceOf, rowOf, type Box, type Built, type Kit, type Room, type Site } from '../site';
import { STRIP, StripBuilder } from '../Strips';
import { ALU, BLACK, bulbs, canvasFor, DARK, djTable, hang as hangTruss, ledWalls, mirrorOf, neon, paint, paStack, posterSheet, posterUV, printed, STEEL, TYPE, fitType, wedge, type Bulb, type Wall } from './parts';

export interface Dress {
  kit: Kit;
  /** The artist on the poster. */
  name: string;
  /** Which town: changes colours and signs. */
  variant?: number;
  /** The name over the door. */
  sign?: string;
}

const ROOM: Room = { x0: -7.8, x1: 7.8, z0: -4.7, z1: 13.6, y1: 4.35 };
const DECK = 0.62;
const HALF = 4.7;
const FEET = [0, DECK + 0.13, -2.35] as const;
const TRUSS = 3.78;
const BAR: Box = [6.05, 6.75, 0, 1.12, 5.4, 11.6];
const DESK: Box = [-3.4, -0.9, 0, 1.0, 11.4, 12.4];
const COLUMNS = [[-5.1, 4.4], [-5.1, 9.0]] as const;
const SOLID: Box[] = [
  [-HALF, HALF, 0, DECK, ROOM.z0, 0],
  [-1.5, 1.5, DECK, DECK + 0.9, -2.0, -1.2],
  // Heads and shoulders on the dance floor.
  [-6.1, 5.7, 0, 1.42, 0.75, 10.4],
  BAR,
  DESK,
];
/** Paint on the bricks, door sign and neon for each town. */
const TOWNS: { wall: RGB; dado: RGB; neon: RGB; bar: RGB }[] = [
  { wall: [0.062, 0.058, 0.062], dado: [0.018, 0.018, 0.021], neon: [1, 0.1, 0.24], bar: [1, 0.5, 0.16] },
  { wall: [0.115, 0.05, 0.036], dado: [0.03, 0.017, 0.015], neon: [0.12, 0.55, 1], bar: [1, 0.42, 0.12] },
  { wall: [0.04, 0.066, 0.068], dado: [0.013, 0.019, 0.021], neon: [1, 0.42, 0.08], bar: [0.95, 0.6, 0.3] },
];

const SHELL_HEAD = /* glsl */ `
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x), mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x), f.y); }
  float fbm2(vec2 p){ return vn(p)*.5 + vn(p*2.1+7.)*.27 + vn(p*4.3+19.)*.15 + vn(p*8.7+3.)*.08; }`;
const SHELL_BODY = /* glsl */ `
  if(vM.z < -.5){
    emi = vec3(0.);
    if(vM.z > -1.5){
      // Painted brick, worn where people lean on it.
      vec2 w = abs(N.x) > .5 ? vP.zy : vP.xy; const vec2 S = vec2(.232,.077);
      vec2 b = w/S; b.x += .5*mod(floor(b.y),2.); vec2 id = floor(b), q = fract(b); vec2 e = min(q,1.-q)*S;
      float fw = max(fwidth(w.x),fwidth(w.y)); float seen = smoothstep(.05,.012,fw);
      float joint = 1.-smoothstep(.003,.010+fw,min(e.x,e.y)); float r = hash21(id);
      float grime = fbm2(w*.9); float wear = smoothstep(.60,.80, fbm2(w*vec2(1.7,2.3)+31.) + .10*r);
      alb = vC*(.62+.75*r)*(.6+.8*grime);
      alb = mix(alb, vec3(.17,.062,.036)*(.6+.8*r), wear*step(.45,r)*.8);
      alb *= 1.-.62*joint*seen;
      // Lit from above and in front, the lower edge of every brick catches a little shade.
      vec3 tn = abs(N.x) > .5 ? vec3(0.,0.,1.) : vec3(1.,0.,0.);
      N = normalize(N + seen*(tn*(r-.5)*.10 + vec3(0.,1.,0.)*((hash21(id+3.)-.5)*.12 + .35*(smoothstep(.010,.0,(1.-q.y)*S.y)-smoothstep(.010,.0,q.y*S.y)))));
      gl = 22.; sp = .16*(1.-joint*seen);
    } else if(vM.z > -2.5){
      // Raw concrete ceiling painted black years ago.
      float n = fbm2(vP.xz*1.3); alb = vC*(.5+n); float s = min(abs(fract(vP.x/1.2)-.5), abs(fract(vP.z/2.4)-.5)); alb *= .75+.25*smoothstep(.0,.012+fwidth(vP.x),.5-s); sp = .04;
    } else if(vM.z > -3.5){
      // Sealed concrete, sticky and scuffed.
      float n = fbm2(vP.xz*.7), m = fbm2(vP.xz*3.1+11.); alb = vC*(.55+.7*n)*(.8+.4*m);
      float crack = smoothstep(.012+fwidth(vP.x)*.5,.0,abs(fbm2(vP.xz*.55+3.)-.5)); alb *= 1.-.5*crack;
      float wet = smoothstep(.40,.72,n); gl = mix(18.,110.,wet); sp = mix(.18,1.1,wet);
      emi += mirrorWall(vP, V, normalize(N+vec3(m-.5,0.,n-.5)*.03), .06)*(.03+.5*pow(1.-max(dot(N,V),0.),4.))*(.35+.65*wet);
    } else {
      // Stage deck.
      vec2 t = fract(vP.xz/vec2(1.22,1.22)); vec2 e = min(t,1.-t)*1.22; float ln = smoothstep(.003,.010+fwidth(vP.x),min(e.x,e.y)); alb = vC*(.55+.45*ln)*(.75+.5*fbm2(vP.xz*2.6)); gl = 60.; sp = .55;
      if(N.y > .5) emi += mirrorWall(vP, V, normalize(N+vec3(vn(vP.xz*9.)-.5,0.,vn(vP.zx*9.)-.5)*.025), .05)*(.05+.7*pow(1.-max(dot(N,V),0.),4.));
    }
  }`;

/** A basement for two hundred people: low ceiling, brick walls, and light everywhere you look. */
export function club(d: Dress): Site {
  const { kit } = d;
  const has = (g: Parameters<Kit['has']>[0]) => kit.has(g);
  const town = TOWNS[(d.variant ?? 0) % TOWNS.length];
  const wall: Wall | null = has('wall') ? { x: 0, y: 2.62, z: -4.42, w: 4.4, h: 2.45 } : null;
  const canvas = canvasFor(0, wall ? wall.y - wall.h / 2 : 1.4, wall ? wall.w : 4.4);

  const build = (): Built => {
    const group = new THREE.Group();
    const add = (...o: THREE.Object3D[]) => {
      for (const q of o) q.frustumCulled = false;
      group.add(...o);
    };
    const { x0, x1, z0, z1, y1 } = ROOM;

    // Walls, floor, ceiling.
    const s = new Geo();
    s.set(town.wall, 22, 0.16, -1);
    s.quad([x0, 0, z1], [x0, 0, z0], [x0, y1, z0], [x0, y1, z1]);
    s.quad([x1, 0, z0], [x1, 0, z1], [x1, y1, z1], [x1, y1, z0]);
    s.quad([x0, 0, z0], [x1, 0, z0], [x1, y1, z0], [x0, y1, z0]);
    s.quad([x1, 0, z1], [x0, 0, z1], [x0, y1, z1], [x1, y1, z1]);
    for (const [x, z] of COLUMNS) s.box(x, y1 / 2, z, 0.44, y1, 0.44);
    s.set([0.024, 0.024, 0.027], 10, 0.04, -2).quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]);
    for (let z = 0.9; z < z1; z += 3.05) s.box(0, y1 - 0.14, z, x1 - x0, 0.28, 0.24);
    s.set([0.052, 0.05, 0.049], 40, 0.4, -3).quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0]);
    s.set([0.014, 0.014, 0.016], 60, 0.5, -4);
    s.quad([-HALF, DECK, 0], [HALF, DECK, 0], [HALF, DECK, z0], [-HALF, DECK, z0]);
    s.quad([-1.7, FEET[1], -1.1], [1.7, FEET[1], -1.1], [1.7, FEET[1], -3.3], [-1.7, FEET[1], -3.3]);
    const m = mirrorOf(wall, canvas);
    add(new THREE.Mesh(s.build(), venueMaterial({ lightMap: true, walls: true, uniforms: m.uniforms, fragmentHead: m.head + SHELL_HEAD, fragmentBody: SHELL_BODY })));

    // The lower part of the walls is painted dark, with a line where the brush stopped.
    const g = new Geo();
    g.set([0.02, 0.02, 0.023], 14, 0.12);
    g.box(0, DECK / 2 - 0.02, 0.006, HALF * 2, DECK - 0.04, 0.03);
    for (const k of [-1, 1]) g.box(k * HALF, DECK / 2 - 0.02, z0 / 2, 0.03, DECK - 0.04, -z0);
    g.set([0.03, 0.03, 0.034], 30, 0.3).box(0, (DECK + FEET[1]) / 2, -1.09, 3.4, FEET[1] - DECK, 0.02);
    g.set(ALU, 40, 0.4).box(0, DECK - 0.012, 0.012, HALF * 2, 0.026, 0.045);
    djTable(g, FEET, 1, 2.4, DECK);
    for (const k of [-1, 1]) {
      paStack(g, k * 5.55, 0, -0.45, -k * 0.16, 1, 1, 2);
      paStack(g, k * 6.55, 0, -0.55, -k * 0.16, 1, 1, 0);
      wedge(g, k * 1.62, DECK, -2.1, k * 1.9, 1);
      // Flight cases waiting beside the stage.
      g.set([0.018, 0.018, 0.02], 20, 0.25).box(k * 6.7, 0.42, -3.3, 1.1, 0.84, 0.7, k * 0.1);
      g.set(ALU, 40, 0.5);
      for (const y of [0.02, 0.82]) g.box(k * 6.7, y, -3.3, 1.13, 0.035, 0.73, k * 0.1);
    }
    hangTruss(g, -4.45, 4.45, TRUSS, 0.55, 0.26, y1);
    hangTruss(g, -4.45, 4.45, TRUSS, -3.55, 0.26, y1);
    if (has('strobes')) for (const k of [-1, 1]) g.set(ALU, 40, 0.5).truss([V3(k * 3.45, DECK, -3.75), V3(k * 3.45, 3.5, -3.75)], 0.24, 0.4, 0.014, 0.008, false, V3(1, 0, 0));
    // Air ducts, pipes and cable trays.
    g.set([0.11, 0.112, 0.118], 34, 0.45).bar(V3(-6.35, 3.72, 0.4), V3(-6.35, 3.72, z1), 0.27, 14);
    g.set([0.07, 0.071, 0.076], 34, 0.4);
    for (let z = 1.4; z < z1; z += 1.5) g.bar(V3(-6.35, 3.72, z), V3(-6.35, 3.72, z + 0.05), 0.288, 14);
    g.set([0.11, 0.112, 0.118], 34, 0.45).bar(V3(-6.35, 3.72, 7.4), V3(-2.2, 3.72, 7.4), 0.2, 12);
    g.set([0.09, 0.02, 0.016], 24, 0.3).bar(V3(4.9, 3.95, z0), V3(4.9, 3.95, z1), 0.035, 8).bar(V3(4.9, 3.95, 3.2), V3(-7.6, 3.95, 3.2), 0.022, 6);
    g.set(STEEL, 30, 0.4).box(5.4, 3.86, 4.5, 0.32, 0.05, 18);
    g.set([0.01, 0.01, 0.012], 10, 0.1);
    for (let i = 0; i < 5; i++) g.bar(V3(5.28 + i * 0.05, 3.9, z0), V3(5.28 + i * 0.05, 3.9, z1), 0.018, 5);

    // The bar.
    const [bx0, bx1, , by, bz0, bz1] = BAR;
    const bz = (bz0 + bz1) / 2;
    g.set([0.05, 0.026, 0.014], 30, 0.35).box((bx0 + bx1) / 2 + 0.05, by / 2 - 0.03, bz, bx1 - bx0 - 0.1, by - 0.06, bz1 - bz0);
    g.set([0.1, 0.055, 0.03], 70, 0.8).box((bx0 + bx1) / 2, by - 0.02, bz, bx1 - bx0 + 0.08, 0.05, bz1 - bz0 + 0.12);
    g.set(STEEL, 50, 0.6).bar(V3(bx0 - 0.1, 0.22, bz0), V3(bx0 - 0.1, 0.22, bz1), 0.025, 8);
    for (let z = bz0 + 0.12; z < bz1; z += 0.42) g.set([0.03, 0.016, 0.009], 24, 0.25).box(bx0 + 0.04, by / 2, z, 0.02, by - 0.24, 0.36);
    g.set([0.028, 0.017, 0.012], 24, 0.3).box(x1 - 0.17, 1.55, bz, 0.34, 3.1, bz1 - bz0);
    const rng = new Rng(31 + (d.variant ?? 0));
    const lamps: Bulb[] = [];
    for (let i = 0; i < 3; i++) {
      const y = 1.28 + i * 0.52;
      g.set([1, 0.62, 0.28], 10, 0, 0.55).box(x1 - 0.42, y - 0.012, bz, 0.16, 0.014, bz1 - bz0 - 0.2);
      for (let z = bz0 + 0.2; z < bz1 - 0.15; z += rng.range(0.1, 0.17)) {
        const h = rng.range(0.24, 0.33);
        const r = rng.range(0.03, 0.043);
        const c = rng.pick([[0.55, 0.24, 0.04], [0.5, 0.3, 0.08], [0.1, 0.42, 0.14], [0.55, 0.55, 0.5], [0.08, 0.2, 0.5], [0.6, 0.12, 0.08], [0.6, 0.42, 0.12]] as RGB[]);
        g.set([c[0] * 0.4, c[1] * 0.4, c[2] * 0.4], 60, 1.4, rng.range(0.4, 1.3)).lathe(x1 - 0.42, y, z, [[r, 0], [r, h * 0.62], [r * 0.38, h * 0.76], [r * 0.34, h]], 8);
      }
    }
    for (let i = 0; i < 4; i++) {
      const z = lerp(bz0 + 0.7, bz1 - 0.7, i / 3);
      g.set([0.02, 0.02, 0.022], 20, 0.3).bar(V3(6.38, 2.5, z), V3(6.38, y1, z), 0.008, 4).lathe(6.38, 2.3, z, [[0.17, 0], [0.13, 0.12], [0.04, 0.2], [0.03, 0.24]], 14);
      lamps.push({ p: [6.38, 2.31, z], c: [town.bar[0] * 7, town.bar[1] * 7, town.bar[2] * 7], r: 0.055 });
    }
    // Sound desk at the back.
    const [dx0, dx1, , dy, dz0, dz1] = DESK;
    g.set([0.022, 0.022, 0.025], 16, 0.2).box((dx0 + dx1) / 2, dy / 2, (dz0 + dz1) / 2, dx1 - dx0, dy, dz1 - dz0);
    g.set([0.03, 0.03, 0.036], 40, 0.5).box((dx0 + dx1) / 2 - 0.3, dy + 0.08, 11.8, 1.3, 0.12, 0.62);
    for (let i = 0; i < 26; i++) g.set(i % 5 === 0 ? [1, 0.3, 0.1] : [0.2, 0.8, 0.45], 10, 0, 0.9).box(dx0 + 0.42 + (i % 13) * 0.085, dy + 0.146, 11.62 + Math.floor(i / 13) * 0.17, 0.02, 0.008, 0.02);
    g.set([0.18, 0.4, 0.75], 10, 0, 0.5).box(dx1 - 0.45, dy + 0.28, 11.72, 0.42, 0.26, 0.015, 0.15);
    // Door, frame and the green sign above it.
    g.set([0.05, 0.05, 0.055], 24, 0.3).box(x0 + 0.03, 1.05, 11.6, 0.07, 2.1, 1.6);
    g.set([0.09, 0.09, 0.095], 30, 0.4);
    for (const k of [-1, 1]) g.box(x0 + 0.05, 1.07, 11.6 + k * 0.84, 0.12, 2.16, 0.08);
    g.box(x0 + 0.05, 2.17, 11.6, 0.12, 0.08, 1.76);
    g.set(ALU, 40, 0.6).bar(V3(x0 + 0.13, 1.0, 11.05), V3(x0 + 0.13, 1.0, 12.15), 0.02, 8);
    // Laser and spark machines, when the crew brought them.
    if (has('lasers')) for (const x of [-2.6, 0, 2.6]) g.set([0.02, 0.02, 0.024], 40, 0.6).box(x, 3.46, -3.36, 0.3, 0.16, 0.34);
    if (has('sparks')) for (const x of [-3.9, -2.7, 2.7, 3.9]) g.set([0.022, 0.022, 0.025], 34, 0.5).box(x, DECK + 0.12, -0.26, 0.24, 0.24, 0.24);
    if (has('co2')) for (const x of [-4.3, 4.3]) g.set([0.12, 0.122, 0.13], 40, 0.6).cyl(x, DECK, -0.5, 0.05, 0.26, 10);
    if (has('confetti')) for (const k of [-1, 1]) g.set([0.03, 0.03, 0.034], 30, 0.4).bar(V3(k * 5.0, 0, 0.3), V3(k * 4.86, 0.8, 0.5), 0.06, 10);
    if (wall) g.set(BLACK, 12, 0.1).box(0, wall.y, wall.z - 0.09, wall.w + 0.14, wall.h + 0.14, 0.16);
    if (has('ball')) g.set(DARK, 20, 0.4).bar(V3(0, 3.85, 3.4), V3(0, y1, 3.4), 0.012, 5);
    add(new THREE.Mesh(g.build(), venueMaterial({ walls: false })));
    if (wall) add(ledWalls([wall], canvas, 0.0125));

    // Light tape: the lip of the stage always, the table and the ceiling once there is money for it.
    const t = new StripBuilder();
    const X = V3(1, 0, 0);
    const Y = V3(0, 1, 0);
    t.line(-HALF, DECK - 0.05, 0.036, HALF, DECK - 0.05, 0.036, 0.03, STRIP.riser, Y);
    t.line(-1.2, FEET[1] + 0.7, -1.082, 1.2, FEET[1] + 0.7, -1.082, 0.022, STRIP.riser, Y);
    if (has('heads')) {
      for (const x of [-3.3, -1.1, 1.1, 3.3]) t.line(x, y1 - 0.31, 1.0, x, y1 - 0.31, z1 - 0.8, 0.05, STRIP.arch, X);
      for (const k of [-1, 1]) t.line(k * HALF, DECK, z0 + 0.12, k * HALF, y1 - 0.1, z0 + 0.12, 0.05, STRIP.wing, X);
    }
    if (wall) {
      const w = wall.w / 2 + 0.05;
      t.line(-w, wall.y - wall.h / 2, -4.39, -w, wall.y + wall.h / 2, -4.39, 0.03, STRIP.frame, X);
      t.line(w, wall.y - wall.h / 2, -4.39, w, wall.y + wall.h / 2, -4.39, 0.03, STRIP.frame, X);
    }
    add(t.build());

    // Paper on the walls.
    const sheet = posterSheet(d.name, 5 + (d.variant ?? 0) * 3);
    const papers: Parameters<typeof printed>[1] = [];
    const pr = new Rng(7);
    const stick = (x: number, z: number, yaw: number, n: number, dir: number) => {
      for (let i = 0; i < n; i++)
        for (const y of [1.95, 1.05]) {
          if (y < 1.5 && pr.chance(0.35)) continue;
          papers.push({ at: [x + (yaw === 0 ? i * 0.66 * dir : 0), y + pr.range(-0.05, 0.05), z + (yaw === 0 ? 0 : i * 0.66 * dir)], w: 0.58, h: 0.82, yaw, roll: pr.range(-0.03, 0.03), uv: posterUV(y > 1.5 && i % 3 === 1 ? 0 : pr.int(1, 7)) });
        }
    };
    stick(x0 + 0.012, 5.4, Math.PI / 2, 5, 1);
    stick(x1 - 0.012, 1.4, -Math.PI / 2, 5, 1);
    add(printed(sheet, papers, { walls: true, map: true }));

    // The artist's name on the front of the table.
    const cloth = paint(1024, 256, (c, w, h) => {
      c.fillStyle = '#0b0b0d';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#f3efe6';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const q = fitType(c, d.name.toUpperCase(), 900, 210, w * 0.88);
      c.fillText(d.name.toUpperCase(), w / 2, h / 2 + q * 0.05);
    });
    add(printed(cloth, [{ at: [0, DECK + 0.42, -1.084], w: 2.2, h: 0.55 }], { glow: 0.16 }));
    const exit = paint(256, 96, (c, w, h) => {
      c.fillStyle = '#00a651';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#eafff2';
      c.font = `800 78px ${TYPE}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('EXIT', w / 2, h / 2 + 5);
    });
    add(printed(exit, [{ at: [x0 + 0.1, 2.42, 11.6], w: 0.5, h: 0.19, yaw: Math.PI / 2 }], { glow: 1.5 }));

    // Glass tubes.
    const sign = (d.sign ?? 'THE BASEMENT').toUpperCase();
    if (wall) add(neon(sign, x1 - 0.36, 3.2, bz, 3.0, town.neon, -Math.PI / 2, 0.8));
    else {
      add(neon(sign, 0, 2.78, z0 + 0.1, 4.6, town.neon));
      add(neon('BAR', x1 - 0.36, 3.2, bz, 1.7, [1, 0.62, 0.2], -Math.PI / 2, 0.8));
    }
    const lit = bulbs(lamps);
    add(lit.mesh);

    return {
      group,
      feed: [group],
      halos: [],
      light(map, house) {
        const b = 0.05 + 0.55 * house;
        const c = town.bar;
        lit.level.value = 0.35 + 0.65 * house;
        for (let i = 0; i < 4; i++) {
          const z = lerp(bz0 + 0.7, bz1 - 0.7, i / 3);
          map.glow(6.2, z, 0.55, c[0] * b * 1.5, c[1] * b * 1.5, c[2] * b * 1.5);
          map.wallGlow(1, x1, 2.1, z, 0.5, c[0] * b, c[1] * b, c[2] * b);
        }
        // House lights: two rows of tired bulkheads.
        const h = house * house * 2.4;
        if (h > 0.004) for (let i = 0; i < 6; i++) map.glow((i % 2 ? 1 : -1) * 2.8, 2 + Math.floor(i / 2) * 4.2, 3.4, h, h * 0.78, h * 0.55);
        const n = town.neon;
        if (wall) map.wallGlow(1, x1, 3.2, bz, 0.35, n[0] * 0.35, n[1] * 0.35, n[2] * 0.35);
        else {
          for (const x of [-1.4, 0, 1.4]) map.wallGlow(2, x, 2.78, z0, 0.32, n[0] * 0.55, n[1] * 0.55, n[2] * 0.55);
          map.glow(0, -4.0, 1.4, n[0] * 0.22, n[1] * 0.22, n[2] * 0.22);
        }
        map.wallGlow(0, x0, 2.42, 11.6, 0.16, 0.0, 0.4, 0.16);
        map.glow(x0 + 0.5, 11.6, 1.2, 0.0, 0.05, 0.02);
      },
    };
  };

  const hang = (rig: Rig) => {
    const DN = [0, -1, 0] as const;
    const UP = [0, 1, 0] as const;
    const n = has('heads') ? 8 : 4;
    for (let i = 0; i < n; i++) {
      const u = (i / (n - 1)) * 2 - 1;
      const f = rig.add('roof', 'beam', u * 4.0, TRUSS - 0.24, -3.55, DN, u, 1);
      f.col = f.row = i;
      f.row = Math.abs(Math.round(u * 2));
    }
    for (let i = 0; i < 4; i++) {
      const u = (i / 3) * 2 - 1;
      rig.add('wash', 'wash', u * 3.4, TRUSS - 0.26, 0.55, DN, u, 0).col = i;
    }
    for (const k of [-1, 1]) rig.add('spot', 'spot', k * 1.9, TRUSS - 0.26, 0.55, DN, k, 0);
    const xs = has('heads') ? [-4.25, -3.2, -2.2, 2.2, 3.2, 4.25] : [-4.1, 4.1];
    xs.forEach((x, i) => {
      const f = rig.add('floor', 'beam', x, DECK + 0.17, -3.9 + 0.35 * Math.abs(Math.abs(x) - 3.2), UP, x / 4.25, 0);
      f.col = i;
    });
    if (has('heads')) for (const x of [-1.9, 1.9]) rig.add('riser', 'beam', x, FEET[1] + 0.17, -3.2, UP, x / 2.4, 0);
    rig.add('follow', 'follow', 0.4, 4.1, 9.4, DN, 0, 0, 0.35);

    for (const k of [-1, 1]) rig.strobe(k * 1.1, TRUSS - 0.08, -3.36, 0, 0.12, 'roof', k * 0.5, 0, 0.44, 0.2);
    if (has('strobes'))
      for (const k of [-1, 1])
        for (let r = 0; r < 5; r++) rig.strobe(k * 3.45, 1.05 + r * 0.53, -3.6, 0, 0, 'ladder', k * (0.7 + r * 0.05), r / 4, 0.42, 0.2);
    for (const k of [-1, 1]) rig.blinder(k * 3.0, TRUSS - 0.02, 0.74, 0, 0.32, 'roof', k, 0, 0.42, 0.24);
  };

  const eye = 1.72;
  const moves: Record<string, Move> = {
    front: (k, t, s, _r, o) => put(o, s * lerp(0.9, -0.5, k), 2.12 + 0.04 * Math.sin(t * 0.4), lerp(7.6, 6.2, k), 0, 1.98, -2.6, lerp(58, 55, k), 0.35),
    wide: (k, _t, s, _r, o) => put(o, s * lerp(-3.4, -2.2, k), lerp(3.2, 3.05, k), lerp(12.2, 11.4, k), s * 0.3, 1.6, -2.4, lerp(58, 55, k), 0.1),
    crane: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(-3.8, 2.6, e), lerp(1.7, 3.25, e), lerp(3.6, 6.4, e), 0, lerp(1.9, 1.7, e), -2.6, 62, 0.12); },
    floor: (_k, t, s, r, o) => put(o, s * (0.9 + 2.4 * r) + 0.05 * Math.sin(t * 0.6), eye, 3.4 + 3.4 * ((r * 7.7) % 1), s * 0.3, 2.05, -2.5, 60, 1.25),
    pit: (k, t, s, r, o) => put(o, s * lerp(2.9 + r, 1.9 + r, k), 1.08, 0.75, s * 0.2, 2.25 + 0.05 * Math.sin(t * 0.5), -2.8, 74, 0.7, s * 0.05),
    dj: (k, _t, s, _r, o) => put(o, s * lerp(1.7, 1.2, k), 2.2, lerp(0.5, 0.1, k), 0, 2.16, -2.3, lerp(36, 32, k), 0.5),
    djLow: (k, _t, s, _r, o) => put(o, s * lerp(-1.5, -1.0, k), 1.75, -0.35, 0, 2.3, -2.4, 46, 0.55, s * 0.05),
    djSide: (k, _t, s, _r, o) => put(o, s * lerp(2.9, 2.5, k), 2.35, lerp(-3.4, -3.1, k), s * -0.9, 1.85, -1.5, 50, 0.6),
    behind: (k, t, s, _r, o) => put(o, s * lerp(1.0, 0.5, k), lerp(2.75, 2.55, k), -4.15, s * -0.3, 1.35, 3.6, lerp(66, 72, k), 0.35 + 0.05 * Math.sin(t)),
    faces: (k, _t, s, r, o) => put(o, s * lerp(1.0 + 2 * r, 1.7 + 2 * r, k), 1.72, -0.25, s * lerp(2.2 + 2 * r, 1.9 + 2 * r, k), 1.45, 4.4, lerp(50, 44, k), 0.5),
    ceiling: (k, _t, s, _r, o) => put(o, s * lerp(-4.0, -2.4, k), 3.86, lerp(2.0, 2.8, k), s * 1.4, 0.9, lerp(1.0, 3.0, k), 72, 0.1, s * 0.05),
    bar: (k, _t, s, _r, o) => put(o, lerp(5.5, 5.1, k), 1.95, lerp(10.2, 9.4, k), s * 0.2 - 0.6, 1.95, -2.2, lerp(50, 46, k), 0.4),
    lookUp: (k, t, s, _r, o) => put(o, s * 0.8, 1.35, lerp(3.2, 2.6, k), 0, 3.7, 0.2, 78, 0.5, t * 0.02 * s),
  };

  return {
    id: 'club',
    key: `club ${[...kit].sort().join()} ${d.variant ?? 0} ${d.name} ${d.sign ?? ''}`,
    lmap: { x0: ROOM.x0, x1: ROOM.x1, z0: ROOM.z0, z1: ROOM.z1 },
    room: ROOM,
    surfaceY: (x, z) => (z < 0 && Math.abs(x) < HALF ? DECK : 0),
    castBeam(ox, oy, oz, dx, dy, dz, maxLen) {
      let t = castRoom(ROOM, ox, oy, oz, dx, dy, dz);
      if (dy < 0) t = Math.min(t, -oy / dy);
      for (const b of SOLID) t = Math.min(t, castBox(b, ox, oy, oz, dx, dy, dz));
      return Math.min(t, maxLen - 0.01);
    },
    face: (x, y, z) => faceOf(ROOM, x, y, z),
    src: {
      main: [0, 2.6, -4.2, 1.35],
      wingL: [-2, 2.6, -4.2, 0.6],
      wingR: [2, 2.6, -4.2, 0.6],
      imagL: [-3, 2.6, -4.2, 0.5],
      imagR: [3, 2.6, -4.2, 0.5],
      rig: [0, 3.5, -1.4, 2.4],
      pyro: [0, 1.6, 0, 1.4],
      flash: [0, 3.2, -3.2, 2.2],
      sky: [0, 3, 6, 2],
    },
    screens: { main: wall ? 2.6 : 0, side: wall ? 1 : 0 },
    gain: { beam: 1, spot: 1.5, rig: 16, flash: 6, bounce: 7, flare: 0.5 },
    optics: {
      beam: { r0: 0.036, tan: 0.02, flux: 0.21, len: 26, decay: 0.03, size: 0.44 },
      spot: { r0: 0.04, tan: 0.13, flux: 0.5, len: 26, decay: 0.03, size: 0.48 },
      wash: { r0: 0.07, tan: 0.42, flux: 0.62, len: 18, decay: 0.05, size: 0.46 },
      follow: { r0: 0.045, tan: 0.02, flux: 0.008, len: 26, decay: 0.01, size: 0.5 },
    },
    ambient: [0.011, 0.0105, 0.013],
    day: [0.03, 0.024, 0.018],
    air: { fog: 9, grain: 6.5, thinY: 9, thin: 0.014 },
    strips: { pitch: 0.17, pace: 5 },
    points: { dj: [0, 2.2, -2.3], bstage: [0, 1.2, 3.4], sky: [0, 14, 2], mid: [0, 2.4, 4], crowd: [0, 1.4, 5.5], ball: [0, 3.55, 3.4] },
    star: [0, 2.05, -2.35],
    elev: { roof: -0.38, spot: -0.55, wash: -0.95 },
    borrow: {
      roof: ['ladder', 'arch', 'halo2', 'halo1', 'rim', 'tower'],
      floor: ['riser', 'runway', 'ladder'],
      riser: ['floor', 'runway', 'ladder'],
      wash: ['roof', 'spot', 'halo2'],
      spot: ['roof', 'tower', 'arch'],
    },
    dj: { at: FEET, scale: 1, key: [0.4, 4.1, 9.4] },
    dancers: { n: 0, at: () => [0, 0, 0], drop: 1 },
    feed: false,
    fx: {
      size: 0.15,
      flames: [],
      flamesUp: [],
      co2: has('co2') ? rowOf([-4.3, 4.3], DECK + 0.26, -0.5, HALF) : [],
      sparks: has('sparks') ? rowOf([-3.9, -2.7, 2.7, 3.9], DECK + 0.26, -0.26, HALF) : [],
      runway: [],
      balls: [],
      comets: [],
      guns: has('confetti') ? [-1, 1].map((k) => ({ at: [k * 4.85, 0.85, 0.52] as const, to: [-k * 0.35, 1, 0.75] as const })) : [],
      fall: null,
      shells: null,
    },
    lasers: {
      top: [-2.6, 0, 2.6].map((x) => [x, 3.44, -3.18] as const),
      mid: [-3.9, 3.9].map((x) => [x, DECK + 0.3, -3.4] as const),
      out: [-4.3, -2.6, 2.6, 4.3].map((x) => [x, 3.44, -3.2] as const),
      burst: [[-1.35, 1.75, -2.2], [1.35, 1.75, -2.2]],
      grid: { half: 4.2, y: DECK + 0.05, z: -0.1, high: 3.6, rungX: 4.4, rungZ: -0.2, rungY: 1.1, rungStep: 0.5 },
      cage: { x: 0, y: 0.05, z: 3.4, r: 2.1, open: 1.4, high: 4.2 },
      reach: 26,
      gain: has('lasers') ? 0.62 : 0,
      near: [0.8, 3.5],
    },
    ball: has('ball') ? { at: [0, 3.55, 3.4], r: 0.26, reach: 24, gain: 0.02 } : null,
    drones: null,
    bands: has('wrist'),
    crowd: {
      fill(place, rng) {
        const step = 0.56;
        for (let z = 0.95; z < 10.6; z += step)
          for (let x = -6.6; x < 6.0; x += step) {
            const back = Math.max(0, z - 5) / 5.6;
            const edge = Math.max(0, Math.abs(x + 0.3) - 4.4) / 2;
            if (!rng.chance(0.94 - 0.42 * back - 0.4 * edge)) continue;
            const px = x + rng.range(-0.18, 0.18);
            const pz = z + rng.range(-0.18, 0.18);
            if (px > 5.7 && pz > 5) continue;
            if (COLUMNS.some(([cx, cz]) => Math.abs(px - cx) < 0.5 && Math.abs(pz - cz) < 0.5)) continue;
            place(`f${Math.floor((px + 8) / 4)}_${Math.floor(pz / 4)}`, true, px, 0, pz, Math.atan2(-px * 0.75, -2.4 - pz) + rng.range(-0.25, 0.25));
          }
        // A few at the bar, half turned to the stage.
        for (let z = 5.8; z < 11.4; z += 0.62) if (rng.chance(0.7)) place('bar', true, 5.62 + rng.range(-0.1, 0.1), 0, z, lerp(Math.PI / 2, Math.atan2(-5.6, -2.4 - z) + Math.PI * 2, 0.75) + rng.range(-0.3, 0.3));
        place('desk', true, -2.4, 0, 12.75, Math.atan2(2.4, -15.1));
      },
      front: [3.2, 3.3, -2.4],
      back: [2.8, 2.5, 3.0, 4.6],
      wrist: [0, -2.35, 7.5, 4],
    },
    camera: {
      moves,
      style: {
        epic: ['front', 'wide', 'crane', 'floor', 'ceiling'],
        close: ['dj', 'djLow', 'djSide', 'pit'],
        float: ['crane', 'wide', 'bar', 'ceiling'],
        crowd: ['floor', 'faces', 'behind', 'pit'],
        rush: ['pit', 'floor', 'behind', 'djLow', 'lookUp', 'faces'],
        reveal: ['wide', 'bar', 'crane'],
        intimate: ['dj', 'bar', 'floor', 'crane'],
        finale: ['front', 'behind', 'wide', 'lookUp'],
      },
      event: { spark: ['front', 'pit', 'crane', 'dj'], co2: ['front', 'behind', 'pit'], confetti: ['behind', 'floor', 'front'], streamer: ['behind', 'front'] },
      drones: ['wide'],
      detail: ['djSide', 'faces'],
      busy: ['floor', 'pit', 'lookUp', 'ceiling'],
      play: ['front', 'crane', 'wide', 'bar'],
      fixed: {
        foh: () => frame(0.2, 2.2, 7.4, 0, 1.95, -2.6, 58, 0.3),
        crowd: () => frame(1.5, eye, 4.2, 0.1, 2.0, -2.5, 60, 1.1),
        stage: () => frame(0.9, 2.65, -4.1, -0.2, 1.35, 3.6, 70, 0.2),
        stands: () => frame(5.2, 1.95, 9.8, -0.5, 1.9, -2.2, 50, 0.3),
        sky: () => frame(-4.6, 3.9, 12.6, 0.4, 1.2, 0, 66, 0.05),
      },
      orbit: null,
      lo: [ROOM.x0 + 0.4, 0.4, ROOM.z0 + 0.35],
      hi: [ROOM.x1 - 0.5, ROOM.y1 - 0.35, ROOM.z1 - 0.4],
    },
    sound: { room: 'club', stage: [0, 2, -1], sky: [0, 4, 3] },
    build,
    hang,
  };
}
