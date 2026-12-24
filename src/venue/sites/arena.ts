import * as THREE from 'three';
import { clamp, lerp, smooth, type RGB } from '../../core/math';
import { frame, put, type Move } from '../../camera/moves';
import { Geo, V3 } from '../geo';
import { venueMaterial } from '../material';
import type { GroupName, Rig } from '../Rig';
import { faceOf, march, rowOf, type Built, type Kit, type P3, type Room, type Site, type Spot } from '../site';
import { STRIP, StripBuilder } from '../Strips';
import type { Dress } from './club';
import { ALU, barrier, BLACK, bulbs, canvasFor, DARK, djTable, feedScreens, haloRings, hang as hangTruss, ledWalls, lineArray, marquee, mirrorOf, paint, paStack, printed, STEEL, TYPE, wedge, type Bulb, type Wall } from './parts';

/** Seats in a horseshoe around the floor. `d` is the distance from the edge of the floor. */
const HX = 15, ZC = 40, R0 = 11.5, Z0 = -10;
const T1 = { d0: 1.4, d1: 15.4, rows: 17, y0: 1.5, y1: 8.9 };
const T2 = { d0: 16.6, d1: 32.6, rows: 19, y0: 13.6, y1: 25.4 };
const DOUT = 33.4;
const ROOF = 32;
const ROOM: Room = { x0: -(HX + R0 + DOUT), x1: HX + R0 + DOUT, z0: -21, z1: ZC + R0 + DOUT, y1: ROOF };
const DECK = 2.0;
const HALF = 16.5;
const BACK = -17;
const RISER = { half: 6, y: 3.2, z0: -12.6, z1: -7.4 };
const FEET: P3 = [0, RISER.y + 0.06, -10];
const WALK = { half: 1.6, y: DECK, z1: 13 };
const BST = { z: 15.4, r: 3.7 };
const CUBE = { y: 23.4, z: 25, w: 9.6, h: 5.4 };

const distOut = (x: number, z: number) => Math.hypot(Math.max(Math.abs(x) - HX, 0), Math.max(z - ZC, 0)) - R0;
const tierAt = (d: number): number => {
  for (const t of [T2, T1]) if (d >= t.d0) return d <= t.d1 ? t.y0 + (Math.floor(((d - t.d0) / (t.d1 - t.d0)) * t.rows) * (t.y1 - t.y0)) / t.rows : t === T1 ? T1.y1 : T2.y1;
  return 0;
};
const onStage = (x: number, z: number): number => {
  if (z < 0 && z > BACK && Math.abs(x) < HALF) return Math.abs(x) < RISER.half && z > RISER.z0 && z < RISER.z1 ? RISER.y : DECK;
  if ((z < WALK.z1 && z >= 0 && Math.abs(x) < WALK.half) || Math.hypot(x, z - BST.z) < BST.r) return DECK;
  return 0;
};
const solid = (x: number, y: number, z: number): boolean => {
  if (y < 0 || y > ROOF || z < ROOM.z0) return true;
  const d = distOut(x, z);
  if (z > Z0 && d > T1.d0) {
    if (y < tierAt(d) + (d < T1.d1 || d > T2.d0 ? 1.1 : 0)) return true;
    if (d > T1.d1 && y < T2.y0 && y > 11) return true;
  } else if (z <= Z0 && d > 6) return true;
  if (d > DOUT) return true;
  const s = onStage(x, z);
  if (s > 0) return y < s;
  if (z > 1.4 && z < 50 && d < -0.6 && y < 1.35) return true;
  return Math.abs(x) < CUBE.w / 2 && Math.abs(z - CUBE.z) < CUBE.w / 2 && Math.abs(y - CUBE.y) < CUBE.h / 2;
};

/** Points along the horseshoe: 0 at the left end of the seats, 1 at the right end. */
const NOM = 8;
const SEG = [ZC - Z0, (Math.PI / 2) * (R0 + NOM), HX * 2, (Math.PI / 2) * (R0 + NOM), ZC - Z0];
const LEN = SEG.reduce((a, b) => a + b, 0);
function curve(u: number, d: number): { x: number; z: number; nx: number; nz: number } {
  let s = clamp(u, 0, 1) * LEN;
  const r = R0 + d;
  if (s <= SEG[0]) return { x: -HX - r, z: Z0 + s, nx: 1, nz: 0 };
  s -= SEG[0];
  if (s <= SEG[1]) { const a = Math.PI - (s / SEG[1]) * (Math.PI / 2); return { x: -HX + Math.cos(a) * r, z: ZC + Math.sin(a) * r, nx: -Math.cos(a), nz: -Math.sin(a) }; }
  s -= SEG[1];
  if (s <= SEG[2]) return { x: -HX + s, z: ZC + r, nx: 0, nz: -1 };
  s -= SEG[2];
  if (s <= SEG[3]) { const a = Math.PI / 2 - (s / SEG[3]) * (Math.PI / 2); return { x: HX + Math.cos(a) * r, z: ZC + Math.sin(a) * r, nx: -Math.cos(a), nz: -Math.sin(a) }; }
  s -= SEG[3];
  return { x: HX + r, z: ZC - s, nx: -1, nz: 0 };
}
const seat = (u: number, d: number, up = 1.7) => { const p = curve(u, d); return { x: p.x, y: tierAt(d) + up, z: p.z }; };

const CITIES: { seat: RGB; trim: RGB; sign: string }[] = [
  { seat: [0.018, 0.034, 0.11], trim: [0.06, 0.14, 0.42], sign: 'HARBOUR ARENA' },
  { seat: [0.1, 0.014, 0.018], trim: [0.42, 0.06, 0.05], sign: 'IRON HALL' },
  { seat: [0.016, 0.07, 0.06], trim: [0.05, 0.34, 0.28], sign: 'THE DOME' },
];

const HEAD = 'float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x), mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x), f.y); }';
const BODY = /* glsl */ `
  if(vM.z < -.5){
    emi = vec3(0.);
    if(vM.z > -1.5){
      // Floor panels laid over the ice.
      vec2 t = fract(vP.xz/vec2(1.22,2.44)); vec2 e = min(t,1.-t)*vec2(1.22,2.44); alb = vC*(.6+.4*smoothstep(.003,.012+fwidth(vP.x),min(e.x,e.y)))*(.75+.5*vn(vP.xz*1.7)); gl = 60.; sp = .35;
    } else if(vM.z > -2.5){
      // Stage deck, polished every afternoon.
      vec2 t = fract(vP.xz/vec2(1.22,2.44)); vec2 e = min(t,1.-t)*vec2(1.22,2.44); alb = vC*(.5+.5*smoothstep(.003,.010+fwidth(vP.x),min(e.x,e.y)))*(.8+.4*vn(vP.xz*2.6)); gl = 90.; sp = .7;
      if(N.y > .5) emi += mirrorWall(vP, V, normalize(N+vec3(vn(vP.xz*9.)-.5,0.,vn(vP.zx*9.)-.5)*.02), .04)*(.05+.8*pow(1.-max(dot(N,V),0.),4.));
    } else if(vM.z > -3.5){
      // Rows of folded seats: vL.x runs along the row in vC.b's place, so colour carries the pattern.
      float s = vSeat.x/.55; float q = fract(s); float gap = smoothstep(.08,.16,q)*smoothstep(.92,.84,q); float up = smoothstep(.06,.2,vSeat.y)*smoothstep(1.,.86,vSeat.y); float seen = smoothstep(1.1,.35,fwidth(s));
      alb = mix(vC*.62, mix(vec3(.02), vC*(.8+.4*hash11(floor(s)+floor(vSeat.z)*57.)), gap*up), seen); gl = 24.; sp = .22;
    } else {
      // Corrugated roof deck high above.
      float r = .5+.5*cos(vP.x*TAU/.6); alb = vC*(.7+.5*r*smoothstep(1.2,.3,fwidth(vP.x)))*(.8+.4*vn(vP.xz*.3)); sp = .05;
    }
  }`;

/** Sixteen thousand seats, steel above, and the biggest rig that fits indoors. */
export function arena(d: Dress): Site {
  const { kit } = d;
  const has = (g: Parameters<Kit['has']>[0]) => kit.has(g);
  const city = CITIES[(d.variant ?? 0) % CITIES.length];
  const wall: Wall | null = has('wall') ? { x: 0, y: 9.0, z: -16, w: 25, h: 11.6 } : null;
  const canvas = canvasFor(0, 3.2, 25);
  const sides: Wall[] = [-1, 1].map((k) => ({ x: k * 24.5, y: 12.4, z: -6.5, w: 11.4, h: 6.6, yaw: -k * 0.28 }));
  const rings = has('halos');

  const build = (): Built => {
    const group = new THREE.Group();
    const add = (...o: THREE.Object3D[]) => {
      for (const q of o) q.frustumCulled = false;
      group.add(...o);
    };
    const m = mirrorOf(wall, canvas);
    const N = 104;
    const us = Array.from({ length: N + 1 }, (_, i) => i / N);

    // Floor, deck, seats, roof.
    const s = new Geo();
    const along: number[] = [];
    const mark = (a: number, b: number, v0: number, v1: number, row: number) => along.push(a, v0, row, b, v0, row, b, v1, row, a, v1, row);
    const flat = (...q: number[][]) => { s.quad(q[0], q[1], q[2], q[3]); mark(0, 0, 0, 0, 0); };
    s.set([0.04, 0.04, 0.044], 50, 0.3, -1);
    flat([ROOM.x0, 0, ROOM.z1], [ROOM.x1, 0, ROOM.z1], [ROOM.x1, 0, ROOM.z0], [ROOM.x0, 0, ROOM.z0]);
    s.set([0.013, 0.013, 0.015], 90, 0.7, -2);
    flat([-HALF, DECK, 0], [HALF, DECK, 0], [HALF, DECK, BACK], [-HALF, DECK, BACK]);
    flat([-RISER.half, RISER.y, RISER.z1], [RISER.half, RISER.y, RISER.z1], [RISER.half, RISER.y, RISER.z0], [-RISER.half, RISER.y, RISER.z0]);
    flat([-WALK.half, DECK, WALK.z1], [WALK.half, DECK, WALK.z1], [WALK.half, DECK, 0], [-WALK.half, DECK, 0]);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * 6.2832, b = ((i + 1) / 28) * 6.2832;
      const p = (t: number, r: number): number[] => [Math.cos(t) * r, DECK + 0.004, BST.z + Math.sin(t) * r];
      flat(p(b, BST.r), p(a, BST.r), p(a, 0.001), p(b, 0.001));
    }
    s.set([0.045, 0.046, 0.05], 8, 0.05, -4);
    flat([ROOM.x0, ROOF, ROOM.z0], [ROOM.x1, ROOF, ROOM.z0], [ROOM.x1, ROOF, ROOM.z1], [ROOM.x0, ROOF, ROOM.z1]);
    let total = 0;
    for (const t of [T1, T2]) {
      const dd = (t.d1 - t.d0) / t.rows;
      const dy = (t.y1 - t.y0) / t.rows;
      for (let r = 0; r < t.rows; r++) {
        const a = t.d0 + r * dd, y = t.y0 + r * dy;
        for (let i = 0; i < N; i++) {
          const p = curve(us[i], a), q = curve(us[i + 1], a), P = curve(us[i], a + dd), Q = curve(us[i + 1], a + dd);
          const l0 = us[i] * LEN * 1.1, l1 = us[i + 1] * LEN * 1.1;
          s.set([0.03, 0.03, 0.033], 10, 0.08, 0);
          s.quad([p.x, y, p.z], [P.x, y, P.z], [Q.x, y, Q.z], [q.x, y, q.z]);
          mark(0, 0, 0, 0, 0);
          // Seat backs stand on the step behind, a little lower than the riser is high.
          s.set(city.seat, 20, 0.2, -3);
          const h = Math.max(dy, 0.62);
          s.quad([q.x, y, q.z].map((v, k) => (k === 1 ? v : v + (k === 0 ? -q.nx : -q.nz) * dd * 0.72)), [p.x, y, p.z].map((v, k) => (k === 1 ? v : v + (k === 0 ? -p.nx : -p.nz) * dd * 0.72)), [P.x, y + h, P.z].map((v, k) => (k === 1 ? v : v + (k === 0 ? P.nx : P.nz) * dd * 0.12)), [Q.x, y + h, Q.z].map((v, k) => (k === 1 ? v : v + (k === 0 ? Q.nx : Q.nz) * dd * 0.12)));
          mark(l1, l0, 0, 1, r + total);
        }
      }
      total += t.rows;
    }
    const sg = s.build();
    sg.setAttribute('aSeat', new THREE.Float32BufferAttribute(along, 3));
    add(new THREE.Mesh(sg, venueMaterial({ lightMap: true, walls: true, side: THREE.DoubleSide, uniforms: m.uniforms, vertexHead: 'in vec3 aSeat; out vec3 vSeat;', vertexBody: 'vSeat = aSeat;', fragmentHead: 'in vec3 vSeat;' + m.head + HEAD, fragmentBody: BODY })));

    const g = new Geo();
    const band = (dA: number, yA: number, dB: number, yB: number) => {
      for (let i = 0; i < N; i++) {
        const p = curve(us[i], dA), q = curve(us[i + 1], dA), P = curve(us[i], dB), Q = curve(us[i + 1], dB);
        g.quad([q.x, yA, q.z], [p.x, yA, p.z], [P.x, yB, P.z], [Q.x, yB, Q.z]);
      }
    };
    // Rink boards, fascia with suites, back wall.
    g.set([0.05, 0.05, 0.055], 20, 0.2);
    band(T1.d0 - 0.05, 0, T1.d0 - 0.05, T1.y0 + 0.85);
    g.set([0.035, 0.036, 0.04], 16, 0.2);
    band(T1.d1 + 0.05, T1.y1 - 0.4, T1.d1 + 0.05, 11.2);
    g.set([0.05, 0.05, 0.056], 20, 0.25);
    band(T1.d1 - 0.5, 11.2, T1.d1 - 0.7, 13.0);
    band(T1.d1 - 0.7, 13.0, T2.d0 - 0.1, T2.y0 + 0.85);
    g.set([0.016, 0.016, 0.018], 10, 0.05);
    band(T2.d1, T2.y1, T2.d1 + 0.1, ROOF);
    // Glass fronts of the suites, some of them lit.
    for (let i = 0; i < N; i++) {
      const on = (i * 7) % 5 < 2;
      const p = curve(us[i] + 0.0012, T1.d1 - 0.02), q = curve(us[i + 1] - 0.0012, T1.d1 - 0.02);
      g.set(on ? [0.6, 0.4, 0.2] : [0.05, 0.06, 0.075], 60, 0.9, on ? 0.24 : 0);
      g.quad([q.x, 9.35, q.z], [p.x, 9.35, p.z], [p.x, 10.85, p.z], [q.x, 10.85, q.z]);
    }
    // Stairs between the blocks and the handrails beside them.
    for (const t of [T1, T2])
      for (let k = 1; k < 17; k++) {
        const u = k / 17;
        const a = curve(u, t.d0), b = curve(u, t.d1);
        const w = 0.62;
        const tx = -a.nz, tz = a.nx;
        g.set([0.12, 0.12, 0.125], 12, 0.1);
        const dy = (t.y1 - t.y0) / t.rows;
        g.quad([a.x - tx * w, t.y0 + 0.34, a.z - tz * w], [a.x + tx * w, t.y0 + 0.34, a.z + tz * w], [b.x + tx * w, t.y1 + 0.34 - dy * 0, b.z + tz * w], [b.x - tx * w, t.y1 + 0.34 - dy * 0, b.z - tz * w]);
        g.set([0.5, 0.45, 0.1], 30, 0.4).bar(V3(a.x, t.y0 + 1.2, a.z), V3(b.x, t.y1 + 1.2, b.z), 0.03, 5);
      }
    // The closed end behind the stage: a wall of black cloth.
    g.set([0.008, 0.008, 0.009], 4, 0.02).box(0, ROOF / 2, -19.6, 74, ROOF, 0.1);
    for (const k of [-1, 1]) g.box(k * 33, ROOF / 2, -14.6, 0.1, ROOF, 10).box(k * 45, ROOF / 2, Z0 - 0.1, 30, ROOF, 0.1);
    // Roof steel.
    g.set([0.075, 0.077, 0.083], 24, 0.25);
    for (let z = -14; z < ROOM.z1; z += 11) g.truss([V3(ROOM.x0, 29.6, z), V3(ROOM.x1, 29.6, z)], 2.6, 3.4, 0.13, 0.06);
    for (const x of [-36, -18, 0, 18, 36]) g.truss([V3(x, 29.9, ROOM.z0), V3(x, 29.9, ROOM.z1)], 1.8, 3.6, 0.1, 0.05, false, V3(1, 0, 0));
    for (const k of [-1, 1]) g.set([0.12, 0.122, 0.128], 30, 0.35).bar(V3(k * 27, 28.3, -12), V3(k * 27, 28.3, ROOM.z1), 0.6, 12);

    // Stage body, riser, speakers, table.
    g.set([0.016, 0.016, 0.018], 14, 0.12).box(0, DECK / 2 - 0.02, -0.02, HALF * 2, DECK - 0.04, 0.04);
    for (const k of [-1, 1]) {
      g.box(k * HALF, DECK / 2 - 0.02, BACK / 2, 0.04, DECK - 0.04, -BACK).box(k * (WALK.half - 0.02), DECK / 2 - 0.02, WALK.z1 / 2, 0.04, DECK - 0.04, WALK.z1);
    }
    g.lathe(0, 0, BST.z, [[BST.r, 0], [BST.r, DECK - 0.03]], 40);
    g.set([0.02, 0.02, 0.024], 30, 0.3).box(0, (RISER.y + DECK) / 2, (RISER.z0 + RISER.z1) / 2, RISER.half * 2 - 0.02, RISER.y - DECK - 0.01, RISER.z1 - RISER.z0 - 0.02);
    djTable(g, FEET, 1.08, 4.0, RISER.y);
    for (const k of [-1, 1]) {
      lineArray(g, k * 17.6, 19.4, 0.8, has('sound') ? 18 : 14, -k * 0.1, 1.0);
      lineArray(g, k * 21.2, 18.8, -0.6, has('sound') ? 16 : 12, -k * 0.75, 0.95);
      for (const q of [17.6, 21.2]) g.set(DARK, 20, 0.3).bar(V3(k * q, 19.5, q === 17.6 ? 0.7 : -0.7), V3(k * q, 29, q === 17.6 ? 0.7 : -0.7), 0.03, 4);
      for (let i = 0; i < 4; i++) paStack(g, k * (4.4 + i * 3.1), 0, 0.7, 0, 1.3, 2, 0);
      wedge(g, k * 3.4, DECK, -1.0, Math.PI + k * 0.2, 1.2);
      wedge(g, k * 2.6, RISER.y, -9.6, k * 1.9, 1);
      // Screens beside the stage, on chains.
      const p = sides[k < 0 ? 0 : 1];
      g.set(BLACK, 12, 0.1).box(p.x - Math.sin(p.yaw!) * 0.25, p.y, p.z - Math.cos(p.yaw!) * 0.25, p.w + 0.3, p.h + 0.3, 0.4, p.yaw);
      for (const q of [-3.6, 3.6]) g.set(DARK, 20, 0.3).bar(V3(p.x + q * Math.cos(p.yaw!), p.y + p.h / 2, p.z - q * Math.sin(p.yaw!)), V3(p.x + q * Math.cos(p.yaw!), 29, p.z - q * Math.sin(p.yaw!)), 0.03, 4);
    }
    for (const [z, y] of [[-2.2, 17.4], [-6.4, 18.0], [-10.6, 18.6], [-14.6, 19.2]]) hangTruss(g, -15.6, 15.6, y, z, 0.55, 29);
    // Two long trusses reach out over the audience.
    for (const k of [-1, 1]) {
      g.set(ALU, 40, 0.5).truss([V3(k * 17, 20.6, 4), V3(k * 17, 20.6, 40)], 0.55, 0.9, 0.034, 0.016, false, V3(1, 0, 0));
      for (let z = 6; z < 40; z += 8) g.set(DARK, 20, 0.3).bar(V3(k * 17, 20.8, z), V3(k * 17, 29, z), 0.02, 4);
    }
    if (has('heads')) for (const k of [-1, 1]) for (const x of [12.9, 15.2]) g.set(ALU, 40, 0.5).truss([V3(k * x, DECK, -12.6 + (x - 12.9) * 0.9), V3(k * x, 15.4, -12.6 + (x - 12.9) * 0.9)], 0.42, 0.8, 0.028, 0.013, false, V3(1, 0, 0));
    if (wall) g.set(BLACK, 12, 0.1).box(0, wall.y, wall.z - 0.25, wall.w + 0.4, wall.h + 0.4, 0.42);
    // Centre-hung cube.
    g.set([0.02, 0.02, 0.023], 20, 0.25).box(0, CUBE.y, CUBE.z, CUBE.w - 0.1, CUBE.h + 0.5, CUBE.w - 0.1);
    g.set(STEEL, 40, 0.5);
    for (const a of [-1, 1]) for (const b of [-1, 1]) g.bar(V3(a * 3.6, CUBE.y + CUBE.h / 2, CUBE.z + b * 3.6), V3(a * 3.6, 29, CUBE.z + b * 3.6), 0.06, 5);
    g.set(ALU, 40, 0.5).truss([V3(-4.6, CUBE.y - CUBE.h / 2 - 0.6, CUBE.z - 4.6), V3(4.6, CUBE.y - CUBE.h / 2 - 0.6, CUBE.z - 4.6), V3(4.6, CUBE.y - CUBE.h / 2 - 0.6, CUBE.z + 4.6), V3(-4.6, CUBE.y - CUBE.h / 2 - 0.6, CUBE.z + 4.6)], 0.4, 0.8, 0.03, 0.014, true, V3(0, 1, 0));
    // Barriers around the stage and runway, mixing desk at the end of the floor.
    for (const k of [-1, 1]) {
      barrier(g, k * 3.6, k * 24.6, 1.5, 1.15);
      for (let z = 1.6; z < 12; z += 1.05) g.set(ALU, 40, 0.5).bar(V3(k * 3.6, 0, z), V3(k * 3.6, 1.15, z), 0.022, 5);
      g.bar(V3(k * 3.6, 1.15, 1.5), V3(k * 3.6, 1.15, 12.2), 0.03, 6).set([0.05, 0.051, 0.056], 24, 0.3).box(k * 3.6, 0.55, 6.8, 0.02, 1.0, 10.6);
    }
    for (let i = 0; i < 26; i++) { const a = -Math.PI * 0.18 + (i / 25) * Math.PI * 1.36; g.set(ALU, 40, 0.5).bar(V3(Math.cos(a) * 5.2, 0, BST.z + Math.sin(a) * 5.2), V3(Math.cos(a) * 5.2, 1.15, BST.z + Math.sin(a) * 5.2), 0.022, 5); if (i) { const b = -Math.PI * 0.18 + ((i - 1) / 25) * Math.PI * 1.36; g.bar(V3(Math.cos(a) * 5.2, 1.15, BST.z + Math.sin(a) * 5.2), V3(Math.cos(b) * 5.2, 1.15, BST.z + Math.sin(b) * 5.2), 0.03, 5); } }
    g.set([0.022, 0.022, 0.025], 16, 0.2).box(0, 0.55, 44, 9, 1.1, 3).set([0.2, 0.42, 0.7], 10, 0, 0.6);
    for (const x of [-3, -1.5, 0.4, 2.4]) g.box(x, 1.42, 43.4, 0.8, 0.42, 0.03);
    if (has('lasers')) for (let i = 0; i < 6; i++) g.set([0.02, 0.02, 0.024], 40, 0.6).box(-12.5 + i * 5, 18.3, -14.2, 0.5, 0.28, 0.55);
    if (has('sparks')) for (const x of [-15.4, -12.4, -9.4, -6.4, -3.4, 3.4, 6.4, 9.4, 12.4, 15.4]) g.set([0.022, 0.022, 0.025], 34, 0.5).box(x, DECK + 0.15, -0.4, 0.3, 0.3, 0.3);
    if (has('co2')) for (const x of [-13.9, -10.9, -7.9, 7.9, 10.9, 13.9]) g.set([0.12, 0.122, 0.13], 40, 0.6).cyl(x, DECK, -0.5, 0.09, 0.36, 10);
    if (has('flames')) for (const x of [-14.8, -11.8, -8.8, -5.8, 5.8, 8.8, 11.8, 14.8]) g.set([0.03, 0.03, 0.033], 30, 0.5).box(x, DECK + 0.22, -1.2, 0.5, 0.44, 0.5);
    if (has('ball')) g.set(DARK, 20, 0.4).bar(V3(0, 18.6, 8), V3(0, 29, 8), 0.02, 5);
    add(new THREE.Mesh(g.build(), venueMaterial({ lightMap: true, walls: true, side: THREE.DoubleSide })));

    // Screens.
    if (wall) add(ledWalls([wall], canvas, 0.038));
    else {
      add(marquee(d.name.toUpperCase(), [0, 9.2, -15.8], 23, 6.4, 0.3, [6, 4.6, 2.4], 0.095).mesh);
      const star: Bulb[] = [];
      for (let i = 0; i < 420; i++) star.push({ p: [(((i * 0.618034) % 1) * 2 - 1) * 16, 3 + ((i * 0.754877) % 1) * 14.6, -16.6], c: [1.5, 1.7, 2.3], r: 0.022 });
      add(bulbs(star, 'twinkle').mesh);
    }
    const four: Wall[] = [0, 1, 2, 3].map((i) => { const a = (i * Math.PI) / 2; return { x: Math.sin(a) * (CUBE.w / 2 + 0.02), y: CUBE.y, z: CUBE.z + Math.cos(a) * (CUBE.w / 2 + 0.02), w: CUBE.w - 0.2, h: CUBE.h, yaw: a }; });
    add(feedScreens(has('sides') ? [...sides, ...four] : four, 0.04));
    if (!has('sides')) {
      const sign = paint(1024, 590, (c, w, h) => {
        c.fillStyle = '#0b0b0e';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#f3efe6';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        const words = (d.sign ?? city.sign).toUpperCase().split(' ');
        c.font = `900 ${words.length > 1 ? 250 : 330}px ${TYPE}`;
        words.forEach((q, i) => c.fillText(q, w / 2, h / 2 + (i - (words.length - 1) / 2) * 236 + 14, w * 0.9));
      });
      add(printed(sign, sides.map((p) => ({ at: [p.x, p.y, p.z] as P3, w: p.w, h: p.h, yaw: p.yaw })), { map: false, glow: 0.035 }));
    }

    // Light tape and the ribbon boards around the bowl.
    const t = new StripBuilder();
    const X = V3(1, 0, 0), Y = V3(0, 1, 0);
    const ring = (dd: number, y: number, h: number) => t.path(us.map((u) => { const p = curve(u, dd); return V3(p.x, y, p.z); }), h, STRIP.bowl, Y);
    ring(T1.d1 - 0.74, 12.1, 1.15);
    ring(T1.d0 - 0.1, 1.75, 0.6);
    t.line(-HALF, DECK - 0.18, 0.03, HALF, DECK - 0.18, 0.03, 0.12, STRIP.riser, Y);
    for (const y of [RISER.y - 0.12, DECK + 0.3]) t.line(-RISER.half, y, RISER.z1 + 0.01, RISER.half, y, RISER.z1 + 0.01, 0.1, STRIP.riser, Y);
    for (const k of [-1, 1]) t.line(k * (WALK.half - 0.06), DECK + 0.012, 0, k * (WALK.half - 0.06), DECK + 0.012, WALK.z1, 0.1, STRIP.runway, X);
    t.path(Array.from({ length: 41 }, (_, i) => { const a = -Math.PI / 2 + 0.45 + (i / 40) * (Math.PI * 2 - 0.9); return V3(Math.cos(a) * BST.r, DECK - 0.14, BST.z + Math.sin(a) * BST.r); }), 0.16, STRIP.runway, Y);
    if (has('heads')) for (const k of [-1, 1]) for (const x of [12.9, 15.2]) for (const q of [-0.23, 0.23]) t.line(k * x + q, DECK + 0.1, -12.3 + (x - 12.9) * 0.9, k * x + q, 15.4, -12.3 + (x - 12.9) * 0.9, 0.08, STRIP.wing, X);
    if (wall) {
      const a = wall.y - wall.h / 2, b = wall.y + wall.h / 2;
      for (const k of [-1, 1]) t.line(k * (wall.w / 2 + 0.12), a, wall.z + 0.05, k * (wall.w / 2 + 0.12), b, wall.z + 0.05, 0.12, STRIP.frame, X);
      t.line(-wall.w / 2, b + 0.12, wall.z + 0.05, wall.w / 2, b + 0.12, wall.z + 0.05, 0.12, STRIP.frame, Y);
    }
    add(t.build());

    const hr = rings ? haloRings([3.1, 5.2, 7.4], 15.2, -4.6, group) : { halos: [], update: undefined };
    // Work lights in the roof.
    const lamps: Bulb[] = [];
    for (const x of [-27, -9, 9, 27]) for (let z = 0; z < 80; z += 11) lamps.push({ p: [x, 28.2, z + 2], c: [9, 9.4, 10], r: 0.32 });
    const lit = bulbs(lamps);
    add(lit.mesh);

    return {
      group,
      feed: [group],
      halos: hr.halos,
      updateHalos: hr.update,
      light(map, house) {
        const h = house * house;
        lit.level.value = h;
        if (h > 0.004) {
          for (const x of [-27, -9, 9, 27]) for (let z = 0; z < 80; z += 11) map.glow(x, z + 2, 9, h * 0.62, h * 0.64, h * 0.68);
          map.wallGlow(4, 0, ROOF, 30, 12, h * 0.05, h * 0.05, h * 0.055);
        }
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
        const f = rig.add(k === 'beam' ? 'roof' : k, k, u * 14.8, y - 0.56, z, DN, u, row / 3);
        f.col = i;
        f.row = row;
      }
    };
    bar(-2.2, 17.4, 9, ['wash', 'spot'], 0);
    bar(-6.4, 18.0, big ? 16 : 9, ['beam'], 1);
    bar(-10.6, 18.6, 9, ['wash', 'beam'], 2);
    bar(-14.6, 19.2, big ? 16 : 8, ['beam'], 3);
    if (rings)
      [6, 10, 14].forEach((n, k) => {
        for (let i = 0; i < n; i++) {
          const a = ((i + 0.5) / n) * Math.PI * 2;
          const r = [3.1, 5.2, 7.4][k];
          const f = rig.add(`halo${k}` as GroupName, 'beam', Math.cos(a) * r, 15, Math.sin(a) * r - 4.6, DN, Math.cos(a), k / 2, 1.1);
          f.a = a;
          f.col = i;
          f.row = k;
        }
      });
    if (big)
      for (const k of [-1, 1])
        [12.9, 15.2].forEach((x, c) => {
          for (let r = 0; r < 6; r++) {
            const f = rig.add('ladder', 'beam', k * x, 3.8 + r * 2.1, -12.2 + (x - 12.9) * 0.9, [0, 0, 1], k * (0.8 + c * 0.16), r / 5);
            f.row = r;
            f.col = k < 0 ? 1 - c : 2 + c;
          }
        });
    const fx = big ? [-15.6, -13.4, -11.2, -9, -7.2, 7.2, 9, 11.2, 13.4, 15.6] : [-14.6, -11, -7.6, 7.6, 11, 14.6];
    fx.forEach((x, i) => (rig.add('floor', 'beam', x, DECK + 0.36, -3.2 - 0.1 * Math.abs(x), UP, x / 16, 0).col = i));
    const ri = big ? [-5.4, -4.3, -3.2, -2.1, 2.1, 3.2, 4.3, 5.4] : [-5, -3.4, 3.4, 5];
    ri.forEach((x, i) => (rig.add('riser', 'beam', x, RISER.y + 0.36, -12.1, UP, x / 6, 0).col = i));
    for (const k of [-1, 1])
      for (let i = 0; i < 7; i++) {
        const f = rig.add('rim', 'beam', k * 17, 20.1, 5.5 + i * 5.4, DN, k * (0.4 + i * 0.09), 0.5);
        f.a = k < 0 ? Math.PI : 0;
        f.col = i;
      }
    for (const k of [-1, 1]) for (let i = 0; i < 5; i++) { const f = rig.add('runway', 'beam', k * (WALK.half + 0.5), 0.9, 1.6 + i * 2.5, UP, k * 0.2, i / 8); f.col = i; }
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + 0.7 + (i / 7) * (Math.PI * 2 - 1.4);
      const f = rig.add('runway', 'beam', Math.cos(a) * (BST.r + 0.6), 0.9, BST.z + Math.sin(a) * (BST.r + 0.6), UP, Math.cos(a) * 0.35, 1);
      f.a = a;
      f.row = 1;
      f.col = i;
    }
    if (has('skybeams')) for (const k of [-1, 1]) for (let i = 0; i < 3; i++) rig.add('sky', 'sky', k * (18.4 + i * 2.2), 0.8, -10 - i * 1.4, UP, k * (0.6 + i * 0.2), 0, 0.5).col = i;
    for (const [x, z, y] of [[-17, 66, 27.4], [17, 66, 27.4], [-34, 30, 27.4], [34, 30, 27.4]]) rig.add('follow', 'follow', x, y, z, DN, Math.sign(x), 0, 0.35);

    for (let i = 0; i < 9; i++) rig.strobe(-13.6 + i * 3.4, 17.55, -1.86, 0, 0.32, 'roof', (i - 4) / 4, 0, 0.85, 0.4);
    if (has('strobes')) for (const k of [-1, 1]) for (let r = 0; r < 6; r++) for (const q of [0, 1]) rig.strobe(k * (14.05 + q * 2.3), 3.9 + r * 2.1, -11.6 + q * 1.6, 0, 0, 'ladder', k * (0.8 + q * 0.14), r / 5, 0.9, 0.44);
    for (let i = 0; i < 5; i++) rig.blinder(-12 + i * 6, 18.35, -1.8, 0, 0.42, 'roof', (i - 2) / 2, 0, 1.1, 0.6);
    for (const k of [-1, 1]) for (let i = 0; i < 2; i++) rig.blinder(k * 18.1, 8.6 + i * 3.6, -5.6, -k * 0.3, 0.1, 'tower', k, i, 1.1, 0.6);
  };

  const DZ = FEET[2];
  const moves: Record<string, Move> = {
    front: (k, t, s, _r, o) => put(o, s * lerp(2.4, -1.3, k), 6.4 + 0.3 * Math.sin(t * 0.25), lerp(27.5, 23, k), 0, lerp(9.4, 8.6, k), -8, lerp(54, 50, k), 0.12),
    wide: (k, _t, s, _r, o) => put(o, s * lerp(5, 3, k), lerp(13.4, 12.8, k), lerp(57, 53, k), 0, 9.4, -8, lerp(46, 43, k), 0.06),
    crane: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(-14, 10, e), lerp(2.8, 11.6, e), lerp(7, 15, e), 0, lerp(7, 8.4, e), -9, 60, 0.08, s * 0.03); },
    craneDown: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(12, -7, e), lerp(14, 3, e), lerp(22, 6, e), 0, 7.4, -9, lerp(55, 62, e), 0.08); },
    flight: (k, _t, s, _r, o) => { const e = k * 0.7 + 0.3 * smooth(0, 1, k); put(o, s * (6 + Math.sin(e * 2.2) * 4), lerp(18, 6, e), lerp(50, 5, e), 0, lerp(8.5, 7.6, e), -9, lerp(54, 66, e), 0.1, s * Math.cos(e * 3) * 0.05); },
    floor: (_k, t, s, r, o) => put(o, s * (6 + 9 * r) + 0.12 * Math.sin(t * 0.5), 2.0, 7 + 12 * ((r * 7.7) % 1), s * 1, 7.4, -9, 60, 1.25),
    far: (_k, t, s, r, o) => put(o, s * (6 + 8 * r) + 0.12 * Math.sin(t * 0.4), 2.05, 30 + 9 * ((r * 5.7) % 1), 0, 9, -8, 50, 0.9),
    pit: (k, t, s, r, o) => put(o, s * lerp(11 + 3 * r, 7.6 + 3 * r, k), 2.35, 1.9, s * 1, 8.2 + 0.2 * Math.sin(t * 0.4), -11, 74, 0.6, s * 0.05),
    dj: (k, _t, s, _r, o) => put(o, s * lerp(2.8, 1.5, k), 5.0, lerp(DZ + 5.8, DZ + 4.9, k), 0, 4.85, DZ, lerp(32, 27, k), 0.45),
    djSide: (k, _t, s, _r, o) => put(o, s * lerp(5.2, 4.5, k), 5.3, lerp(DZ - 2.4, DZ - 1.8, k), s * -3.4, 4.4, DZ + 3.6, 50, 0.55),
    behind: (k, t, s, _r, o) => put(o, s * lerp(3, 1.1, k), lerp(6.6, 6.0, k), DZ - 3.6, s * -0.8, 7.4, 14, lerp(64, 70, k), 0.25 + 0.05 * Math.sin(t)),
    faces: (k, _t, s, r, o) => put(o, s * lerp(5 + 7 * r, 8 + 7 * r, k), 3.5, -0.5, s * lerp(10 + 8 * r, 9 + 7 * r, k), 1.9, 12, lerp(50, 43, k), 0.4),
    runway: (k, t, s, _r, o) => put(o, s * 0.6 + 0.2 * Math.sin(t * 0.3), lerp(3.3, 4.2, k), lerp(17.6, 11, k), 0, lerp(8.6, 9.6, k), -11, lerp(58, 64, k), 0.2),
    dancers: (k, _t, s, _r, o) => put(o, s * lerp(8.5, 11.6, k), 2.9, 2.0, s * lerp(6.5, 9.4, k), 3.3, -3.4, 50, 0.4),
    side: (k, _t, s, _r, o) => put(o, s * lerp(-33, -31, k), lerp(9, 8.2, k), lerp(16, 19, k), s * 2, 8.4, -7, lerp(54, 50, k), 0.08),
    stands: (k, _t, s, r, o) => { const p = seat(0.5 + s * lerp(0.1 + 0.16 * r, 0.07 + 0.16 * r, k), 25); put(o, p.x, p.y + 0.5, p.z, 0, 9, -4, lerp(48, 44, k), 0.1); },
    lower: (k, _t, s, r, o) => { const p = seat(0.5 + s * lerp(0.2 + 0.12 * r, 0.23 + 0.12 * r, k), 9); put(o, p.x, p.y + 0.6, p.z, 0, 9.4, -7, lerp(52, 47, k), 0.25); },
    rig: (k, _t, s, _r, o) => put(o, s * lerp(-10, -5, k), lerp(18.9, 19.6, k), -4, s * 4, 2, lerp(9, 14, k), 70, 0.05, s * 0.05),
    roof: (k, t, s, _r, o) => put(o, s * lerp(-22, -14, k), lerp(27, 26.4, k), lerp(46, 40, k), 0, 2, 0, 62, 0.03, s * 0.02 * Math.sin(t * 0.2)),
    house: (k, _t, s, _r, o) => put(o, s * lerp(-12, -7, k), lerp(5, 8, k), -2.4, s * lerp(6, 10, k), 9.6, 34, 66, 0.1),
    lookUp: (k, t, s, _r, o) => put(o, s * 4, 2.2, lerp(12, 9, k), 0, 17, 1, 76, 0.35, t * 0.012 * s),
  };

  return {
    id: 'arena',
    key: `arena ${[...kit].sort().join()} ${d.variant ?? 0} ${d.name} ${d.sign ?? ''}`,
    lmap: { x0: ROOM.x0, x1: ROOM.x1, z0: ROOM.z0, z1: ROOM.z1 },
    room: ROOM,
    surfaceY(x, z) {
      const q = onStage(x, z);
      if (q > 0) return q;
      return z > Z0 ? tierAt(distOut(x, z)) : 0;
    },
    castBeam: march(solid, () => false, 1, 2.2),
    face: (x, y, z) => (y > ROOF - 0.4 ? 4 : z < ROOM.z0 + 0.5 ? faceOf(ROOM, x, y, z) : -1),
    src: {
      main: [0, 9, -15.4, 7],
      wingL: [-9, 7, -13, 4],
      wingR: [9, 7, -13, 4],
      imagL: [-24.5, 12.4, -5.6, 4],
      imagR: [24.5, 12.4, -5.6, 4],
      rig: [0, 15.5, -7, 9],
      pyro: [0, 4.6, -0.5, 5],
      flash: [0, 11.5, -9, 9],
      sky: [0, 24, 20, 12],
    },
    screens: { main: wall ? 2.9 : 0, side: has('sides') ? 1.7 : 0 },
    gain: { beam: 1, spot: 1, rig: 2.1, flash: 1.6, bounce: 1.3, flare: 0.85 },
    optics: {
      beam: { r0: 0.075, tan: 0.0178, flux: 0.5, len: 110, decay: 0.0095, size: 0.82 },
      spot: { r0: 0.09, tan: 0.106, flux: 1.25, len: 100, decay: 0.011, size: 0.88 },
      wash: { r0: 0.15, tan: 0.25, flux: 1.45, len: 70, decay: 0.018, size: 0.95 },
      sky: { r0: 0.24, tan: 0.0095, flux: 0.7, len: 90, decay: 0.006, size: 1.5 },
      follow: { r0: 0.12, tan: 0.011, flux: 0.12, len: 110, decay: 0.002, size: 1.1 },
    },
    ambient: [0.0058, 0.0062, 0.0082],
    day: [0.05, 0.052, 0.056],
    air: { fog: 1.7, grain: 1.35, thinY: 26, thin: 0.014 },
    strips: { pitch: 0.8, pace: 1.4 },
    points: { dj: [0, 4.95, DZ], bstage: [0, 3.2, BST.z], sky: [0, 60, 10], mid: [0, 8, 18], crowd: [0, 2.2, 28], ball: [0, 18, 8] },
    star: [0, 4.85, DZ],
    elev: { roof: -0.42, spot: -0.5, wash: -1.05, ladder: 0.05, rim: -0.62 },
    borrow: {
      roof: ['arch', 'halo2', 'halo1', 'ladder'],
      ladder: ['arch', 'roof', 'halo2'],
      halo0: [], halo1: [], halo2: [],
      wash: ['spot', 'halo1'],
      spot: ['roof', 'halo0'],
      rim: ['delay', 'arch', 'sky'],
      floor: ['riser', 'ladder'],
      riser: ['floor', 'ladder'],
    },
    dj: { at: FEET, scale: 1.08, key: [0, 26, 60] },
    dancers: {
      n: has('dancers2') ? 10 : has('dancers') ? 6 : 0,
      at: (i, n) => {
        const u = (i - (n - 1) / 2) / ((n - 1) / 2);
        return [u * (n > 6 ? 13.4 : 11) + Math.sign(u) * 1.4, DECK, -2.6 - (i & 1) * 1.5 - 0.8 * Math.abs(u)];
      },
      drop: 2.7,
    },
    feed: true,
    fx: {
      size: 0.74,
      flames: has('flames') ? rowOf([-14.8, -11.8, -8.8, -5.8, 5.8, 8.8, 11.8, 14.8], DECK + 0.46, -1.2, 15.6) : [],
      flamesUp: has('flames') ? rowOf([-9.6, -7.4, 7.4, 9.6], DECK + 0.4, -13.4, 15.6) : [],
      co2: has('co2') ? rowOf([-13.9, -10.9, -7.9, 7.9, 10.9, 13.9], DECK + 0.36, -0.5, 15.6) : [],
      sparks: has('sparks') ? rowOf([-15.4, -12.4, -9.4, -6.4, -3.4, 3.4, 6.4, 9.4, 12.4, 15.4], DECK + 0.32, -0.4, 15.6) : [],
      runway: has('sparks') ? [...[-1, 1].flatMap((k) => [2, 5.4, 8.8].map((z): Spot => ({ x: k * (WALK.half - 0.2), y: DECK + 0.15, z, u: k * 0.4 }))), ...Array.from({ length: 7 }, (_, i): Spot => { const a = Math.PI * (-0.2 + (1.4 * i) / 6); return { x: Math.cos(a) * (BST.r - 0.3), y: DECK + 0.15, z: BST.z + Math.sin(a) * (BST.r - 0.3), u: Math.cos(a) }; })] : [],
      balls: has('fireballs') ? rowOf([-12, -5.4, 5.4, 12], DECK + 0.3, -4.4, 15.6) : [],
      comets: [],
      guns: has('confetti')
        ? [...[-15, -9, -4.4, 4.4, 9, 15].map((x) => ({ at: [x, DECK + 0.4, 0.2] as const, to: [-x * 0.02, 1, 0.7] as const })), ...[-1, 1].map((k) => ({ at: [k * 4.2, DECK, BST.z] as const, to: [k * 0.6, 1, 0.25] as const }))]
        : [],
      fall: has('sparks') ? { half: 13, z: -1.4, glowY: 10, y: () => 17 } : null,
      shells: null,
    },
    lasers: {
      top: [-12.5, -7.5, -2.5, 2.5, 7.5, 12.5].map((x) => [x, 18.2, -13.8] as const),
      mid: [-12, -8.4, -6.6, 6.6, 8.4, 12].map((x) => [x, DECK + 0.6, -11.4] as const),
      out: [-15.4, -12.6, 12.6, 15.4].map((x) => [x, Math.abs(x) > 14 ? 7.2 : 13.4, -10.4] as const),
      burst: [[-2.0, 4.9, DZ + 0.6], [2.0, 4.9, DZ + 0.6]],
      grid: { half: 15, y: DECK + 0.05, z: -0.8, high: 30, rungX: 19, rungZ: -2, rungY: 4, rungStep: 2.8 },
      cage: { x: 0, y: DECK, z: BST.z, r: BST.r + 0.2, open: 7, high: 28 },
      reach: 130,
      gain: has('lasers') ? (has('lasers2') ? 0.95 : 0.7) : 0,
      near: [3, 13],
    },
    ball: has('ball') ? { at: [0, 18, 8], r: 0.95, reach: 90, gain: 0.5 } : null,
    drones: null,
    bands: has('wrist'),
    crowd: {
      fill(place, rng) {
        const step = 0.68;
        for (let z = 2.2; z < ZC + R0 - 0.8; z += step)
          for (let x = -26; x < 26.1; x += step) {
            const px = x + rng.range(-0.24, 0.24);
            const pz = z + rng.range(-0.24, 0.24);
            if (distOut(px, pz) > -0.7 || !rng.chance(0.95 - 0.35 * Math.max(0, (z - 14) / 38))) continue;
            if (Math.abs(px) < 3.9 && pz < 12.6) continue;
            if (Math.hypot(px, pz - BST.z) < 5.5) continue;
            if (Math.abs(px) < 5.2 && Math.abs(pz - 44) < 2.4) continue;
            const near = Math.abs(px) < 13 && pz < BST.z + 5;
            place(`f${Math.floor((px + 30) / 6)}_${Math.floor(pz / 6)}`, true, px, 0, pz, Math.atan2(-px * (near ? 0.6 : 0.85), DZ - pz) + rng.range(-0.2, 0.2));
          }
        [T1, T2].forEach((t, ti) => {
          const dd = (t.d1 - t.d0) / t.rows;
          const dy = (t.y1 - t.y0) / t.rows;
          for (let r = 0; r < t.rows; r++) {
            const q = t.d0 + (r + 0.4) * dd;
            const L = LEN + Math.PI * (q - NOM);
            for (let s = 0.6; s < L - 0.6; s += 0.55) {
              const u = s / L;
              if (Math.abs(((u * 17 + 0.5) % 1) - 0.5) < 0.05 || rng.chance(0.05)) continue;
              const p = curve(u, q);
              place(`t${ti}_${Math.floor(u * 22)}`, false, p.x + rng.range(-0.07, 0.07), t.y0 + r * dy, p.z + rng.range(-0.07, 0.07), Math.atan2(-p.x * 0.85, DZ + 4 - p.z) + rng.range(-0.1, 0.1));
            }
          }
        });
      },
      front: [15, 12.4, -8],
      back: [13, 9.6, 70, 110],
      wrist: [0, 6, 1.5, 34],
    },
    camera: {
      moves,
      style: {
        epic: ['front', 'wide', 'stands', 'flight', 'crane', 'lower'],
        close: ['dj', 'djSide', 'pit', 'runway', 'dancers'],
        float: ['crane', 'stands', 'side', 'roof', 'lower'],
        crowd: ['floor', 'faces', 'behind', 'far', 'house'],
        rush: ['flight', 'pit', 'floor', 'behind', 'craneDown', 'rig', 'faces'],
        reveal: ['stands', 'wide', 'roof', 'house', 'crane'],
        intimate: ['dj', 'runway', 'lower', 'far', 'side'],
        finale: ['wide', 'behind', 'stands', 'house', 'lookUp'],
      },
      event: {
        flame: ['front', 'wide', 'pit', 'lower', 'side'], fireball: ['front', 'wide', 'stands'], spark: ['front', 'runway', 'crane', 'pit', 'dj'], co2: ['front', 'behind', 'pit'],
        confetti: ['behind', 'floor', 'house', 'front'], streamer: ['behind', 'front', 'floor'], waterfall: ['front', 'wide', 'runway'],
      },
      drones: ['wide'],
      detail: has('dancers') ? ['dancers', 'djSide'] : ['djSide', 'faces'],
      busy: ['floor', 'pit', 'flight', 'lookUp'],
      play: ['front', 'wide', 'crane', 'lower', 'stands'],
      fixed: {
        foh: () => frame(0, 7.4, 29, 0, 9.2, -8, 54, 0.15),
        crowd: () => frame(6.4, 2.05, 9, 0.6, 7.4, -9, 62, 1.1),
        stage: () => frame(2.4, 6.4, DZ - 3.4, -0.4, 7.6, 14, 68, 0.2),
        stands: () => { const p = seat(0.62, 25); return frame(p.x, p.y + 0.5, p.z, 0, 9, -4, 48, 0.08); },
        sky: () => frame(-24, 27, 52, 2, 3, 0, 62, 0.02),
      },
      orbit: null,
      lo: [-52, 0.6, -18.6],
      hi: [52, 28, 78],
    },
    sound: { room: 'arena', stage: [0, 8, -8], sky: [0, 26, 16] },
    build,
    hang,
  };
}
