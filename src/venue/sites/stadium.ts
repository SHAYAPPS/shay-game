import * as THREE from 'three';
import { clamp, fract, lerp, smooth } from '../../core/math';
import { frame, put, type CameraPlan, type Move } from '../../camera/moves';
import {
  ARCH, BOWL, BSTAGE, bowlAt, bowlLength, castBeam, CATWALK, crowdAllowed, DECK, DELAY, DJ, HALO, IMAG, LADDER, LMAP, RISER1, RISER2, ROOF_TRUSS, surfaceY,
} from '../layout';
import type { GroupName, Kind, Rig } from '../Rig';
import { GEAR, rowOf, type Built, type CrowdPlan, type GearId, type Kit, type Site, type Spot } from '../site';
import { archY, ladderTop, ladderX, ladderZ, Stage } from '../Stage';
import { Stadium } from '../Stadium';

/** A point in the stands by angle: 0 is straight opposite the stage, ±90 the sides. */
const stand = (deg: number, d: number) => {
  const a = (deg * Math.PI) / 180;
  const R = BOWL.A + d;
  const x = Math.sin(a) * R;
  const z = BOWL.zc + Math.cos(a) * R;
  return { x, y: surfaceY(x, z) + 1.7, z };
};

const MOVES: Record<string, Move> = {
  front: (k, t, s, _r, o) => put(o, s * lerp(2.6, -1.4, k), 7.4 + 0.5 * Math.sin(t * 0.2), lerp(21.5, 17, k), 0, lerp(14.6, 13.2, k), -50, lerp(63, 57, k), 0.12),
  frontWide: (k, _t, s, _r, o) => put(o, s * lerp(7, 4, k), lerp(19, 17.5, k), lerp(76, 70, k), 0, 15, -50, lerp(47, 43, k), 0.06),
  crane: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(-19, 13, e), lerp(3.3, 14.5, e), lerp(4, 11, e), s * lerp(-2, 1, e), lerp(9, 12, e), -50, lerp(60, 56, e), 0.08, s * lerp(0.05, -0.03, e)); },
  craneDown: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(15, -8, e), lerp(17, 3.4, e), lerp(18, 1, e), 0, lerp(11, 10, e), -49, lerp(54, 62, e), 0.08); },
  flight: (k, _t, s, _r, o) => { const e = k * 0.75 + 0.25 * smooth(0, 1, k); put(o, s * Math.sin(e * 2.2) * 9, lerp(21, 8.6, e), lerp(46, -19, e), 0, lerp(8, 10.5, e), -50, lerp(56, 68, e), 0.1, s * Math.cos(e * 3) * 0.06); },
  flightOut: (k, _t, s, _r, o) => { const e = smooth(0, 1, k); put(o, s * lerp(2, 16, e), lerp(9, 25, e), lerp(-16, 40, e), 0, lerp(10, 13, e), -50, lerp(66, 55, e), 0.08); },
  behind: (k, t, s, _r, o) => put(o, s * lerp(3.4, -1.2, k), lerp(8.9, 7.7, k), -54.6, s * -1.5 * k, lerp(7.2, 9, k), 4, lerp(62, 68, k), 0.25 + 0.05 * Math.sin(t)),
  behindHigh: (k, _t, s, _r, o) => put(o, s * lerp(-15, 11, smooth(0, 1, k)), lerp(17, 13.5, k), -56.2, 0, 4, 0, 66, 0.08),
  dj: (k, _t, s, _r, o) => put(o, s * lerp(2.7, 1.2, k), 6.25 + 0.3 * k, lerp(-41.2, -42.2, k), s * -0.2, 6.35, -47.6, lerp(31, 26, k), 0.45),
  djLow: (k, _t, s, _r, o) => put(o, s * lerp(-4.4, -3, k), 5.2, -41.4, 0, 6.55, -47.6, 40, 0.5, s * 0.05),
  djSide: (k, _t, s, _r, o) => put(o, s * lerp(5.6, 4.8, k), 7.1, lerp(-51.6, -50.9, k), s * -4.2, 6.1, -43.6, 50, 0.6),
  djBack: (k, _t, s, _r, o) => put(o, s * lerp(1.7, 1.2, k), 7.3, -50.2, s * -1.1, 6.6, -40, lerp(56, 62, k), 0.6),
  pit: (k, t, s, r, o) => put(o, s * lerp(12 + 8 * r, 8 + 5 * r, k), 1.7, -31.6, s * lerp(5, 2, k), 13.5 + Math.sin(t * 0.3), -52, 78, 0.6, s * 0.06),
  pitCentre: (k, _t, s, _r, o) => put(o, s * lerp(4.4, 5.4, k), 2.9, lerp(-24, -30, k), 0, 12, -50, 74, 0.45),
  handheld: (_k, t, s, r, o) => put(o, s * (5.2 + 7 * r) + 0.2 * Math.sin(t * 0.5), 2.06, 4.5 + 9 * fract(r * 7.7), s * 1.5, 9.4, -50, 62, 1.25),
  handheldFar: (_k, t, s, r, o) => put(o, s * (14 + 9 * r) + 0.2 * Math.sin(t * 0.5), 2.1, 24 + 14 * fract(r * 5.7), 0, 12.5, -50, 50, 1),
  faces: (k, _t, s, r, o) => put(o, s * lerp(5 + 9 * r, 8 + 9 * r, k), 4.4, -33.6, s * lerp(15 + 10 * r, 13 + 8 * r, k), 2.0, -14, lerp(48, 42, k), 0.4),
  facesWide: (k, _t, s, _r, o) => put(o, s * lerp(-34, -20, smooth(0, 1, k)), lerp(6, 8.5, k), -38, s * lerp(8, 18, k), 4, 18, 62, 0.15),
  runway: (k, t, s, _r, o) => put(o, s * 0.9 + 0.3 * Math.sin(t * 0.3), lerp(3.1, 4.2, k), lerp(4.6, -3.2, k), 0, lerp(10, 11.5, k), -50, lerp(62, 68, k), 0.2),
  runwayPull: (k, _t, s, _r, o) => put(o, s * -1.2, lerp(3.6, 6.8, k), lerp(-15, 10, smooth(0, 1, k)), 0, lerp(8, 12, k), -50, 63, 0.15),
  flames: (k, _t, s, _r, o) => put(o, s * lerp(-34, 4, k), lerp(4.1, 4.7, k), -40.8, s * lerp(-14, 34, k), 6.2, -38.2, 64, 0.35),
  dancers: (k, _t, s, _r, o) => put(o, s * lerp(9, 16, k), 3.0, -32.4, s * lerp(11.5, 19, k), 3.7, -41, 44, 0.4),
  side: (k, _t, s, _r, o) => put(o, s * lerp(-52, -48, k), lerp(19, 16, k), lerp(4, 9, k), s * 3, 11, -46, lerp(56, 52, k), 0.08),
  sideLow: (k, _t, s, _r, o) => put(o, s * lerp(-36, -31, k), 3.6, lerp(-25, -21, k), s * 6, 11, -48, 66, 0.35),
  rig: (k, _t, s, _r, o) => put(o, s * lerp(-17, -9, k), lerp(33.5, 35, k), -38.5, s * lerp(6, 2, k), 2, lerp(-12, -4, k), 70, 0.05, s * 0.05),
  halos: (k, t, s, _r, o) => put(o, s * 5 * Math.cos(t * 0.12), 7.3, -34 + 2 * k, 0, 27, -43.5, 72, 0.1, t * 0.03 * s),
  top: (k, t, s, _r, o) => put(o, 0, lerp(56, 47, k), lerp(-8, -12, k), 0, 0, lerp(-12.6, -16.6, k), 72, 0.02, s * (0.3 + t * 0.045)),
  standsHigh: (k, _t, s, r, o) => { const p = stand(s * lerp(24 + 22 * r, 18 + 22 * r, k), 46); put(o, p.x, p.y + 0.4, p.z, 0, 9, -38, lerp(47, 42, k), 0.12); },
  standsMid: (k, _t, s, r, o) => { const p = stand(s * lerp(34 + 24 * r, 40 + 24 * r, k), 13); put(o, p.x, p.y + 0.8, p.z, 0, 12, -46, lerp(52, 47, k), 0.3); },
  aerial: (k, t, s, _r, o) => { const a = s * (0.45 + t * 0.022); put(o, Math.sin(a) * 155, lerp(142, 126, k), 10 + Math.cos(a) * 155, 0, 3, -16, lerp(47, 43, k), 0.02); },
  skyline: (k, t, s, _r, o) => { const a = s * (0.62 - t * 0.014); put(o, Math.sin(a) * 268, lerp(54, 66, k), Math.cos(a) * 268, 0, 40, -40, lerp(44, 40, k), 0.02); },
  lookUp: (k, _t, s, _r, o) => put(o, s * lerp(5, 2, k), 5.2, lerp(17, 13, k), 0, lerp(34, 42, k), -78, 76, 0.15),
  lookUpStands: (k, _t, s, _r, o) => { const p = stand(s * lerp(14, 9, k), 20); put(o, p.x, p.y + 1.4, p.z, 0, lerp(32, 38, k), -80, 62, 0.1); },
};

const STYLE: CameraPlan['style'] = {
  epic: ['front', 'frontWide', 'flightOut', 'standsHigh', 'flight', 'crane'],
  close: ['dj', 'djLow', 'djSide', 'pit', 'runway', 'pitCentre', 'djBack'],
  float: ['crane', 'standsHigh', 'side', 'runwayPull', 'standsMid', 'halos', 'behindHigh'],
  crowd: ['handheld', 'faces', 'behind', 'handheldFar', 'facesWide', 'runway'],
  rush: ['flight', 'pit', 'handheld', 'behind', 'craneDown', 'sideLow', 'rig', 'pitCentre'],
  reveal: ['skyline', 'aerial', 'standsHigh', 'frontWide', 'crane'],
  intimate: ['runway', 'dj', 'standsMid', 'side', 'crane', 'handheldFar'],
  finale: ['frontWide', 'lookUp', 'aerial', 'top', 'behindHigh', 'flightOut', 'skyline'],
};
/** What to point at when something is about to go off. */
const EVENT: CameraPlan['event'] = {
  firework: ['lookUp', 'lookUpStands', 'skyline', 'aerial', 'frontWide'],
  flame: ['front', 'flames', 'pit', 'frontWide', 'pitCentre', 'side'],
  fireball: ['front', 'frontWide', 'side', 'standsMid'],
  co2: ['front', 'pit', 'behind', 'sideLow'],
  confetti: ['handheld', 'behind', 'facesWide', 'front', 'top'],
  streamer: ['behind', 'handheld', 'front'],
  comet: ['front', 'frontWide', 'lookUp', 'standsHigh'],
  waterfall: ['front', 'frontWide', 'runwayPull', 'side'],
  spark: ['runway', 'front', 'crane', 'dj', 'pitCentre'],
};

/** Vantage points people can pick for themselves. */
const FIXED: CameraPlan['fixed'] = {
  foh: () => frame(0, 7.6, 21, 0, 14, -50, 62),
  crowd: () => frame(5.6, 2.08, 5.4, 0.5, 9.4, -50, 64, 1.1),
  stage: () => frame(2.4, 8.4, -54.6, 0, 7.4, 4, 66, 0.2),
  stands: () => { const p = stand(26, 44); return frame(p.x, p.y + 0.4, p.z, 0, 9, -38, 48); },
  sky: () => frame(-78, 118, 128, 0, 2, -16, 50, 0.02),
};

function hang(rig: Rig, has: (g: GearId) => boolean = () => true) {
  const UP: [number, number, number] = [0, 1, 0];
  const DN: [number, number, number] = [0, -1, 0];

  if (has('halos')) HALO.r.forEach((r, k) => {
    const n = HALO.n[k];
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      const f = rig.add(`halo${k}` as GroupName, 'beam', Math.cos(a) * r, 0, Math.sin(a) * r, DN, Math.cos(a), k / 2, 1.1);
      f.a = a;
      f.col = i;
      f.row = k;
    }
  });

  ROOF_TRUSS.z.forEach((z, t) => {
    for (let i = 0; i < 12; i++) {
      const x = -19.25 + i * 3.5;
      const u = x / 19.25;
      const y = ROOF_TRUSS.y - 0.85;
      const mixed = t === 0 || t === 2;
      const g: GroupName = mixed ? (i % 2 ? 'spot' : 'wash') : 'roof';
      const f = rig.add(g, g === 'roof' ? 'beam' : (g as Kind), x, y, z, DN, u, t / 3);
      f.col = i;
      f.row = t;
    }
  });

  for (const s of [-1, 1])
    for (let k = 0; k < LADDER.count; k++) {
      const top = ladderTop(k) - 0.6;
      for (let r = 0; r < LADDER.rows; r++) {
        const y = 4.4 + ((top - 4.4) * r) / (LADDER.rows - 1);
        const f = rig.add('ladder', 'beam', s * ladderX(k), y, ladderZ(k) + 0.62, [0, 0, 1], (s * (k + 1)) / LADDER.count, r / (LADDER.rows - 1));
        f.col = s < 0 ? LADDER.count - 1 - k : LADDER.count + k;
        f.row = r;
      }
    }

  for (let i = 0; i < 26; i++) {
    const s = i < 13 ? -1 : 1;
    const k = i < 13 ? 12 - i : i - 13;
    const x = s * (3.6 + k * 2.95);
    const f = rig.add('floor', 'beam', x, DECK.y + 0.42, -39.6 - Math.abs(x) * 0.02, UP, x / 39, 0);
    f.col = i;
  }

  for (let i = 0; i < 8; i++) {
    const s = i < 4 ? -1 : 1;
    const x = s * (9.4 + (i % 4) * 3.1);
    const f = rig.add('riser', 'beam', x, RISER1.y + 0.42, RISER1.z1 - 0.7, UP, x / 20, 0);
    f.col = i;
  }
  for (let i = 0; i < 16; i++) {
    const x = -18.75 + i * 2.5;
    const f = rig.add('riser', 'beam', x, RISER1.y + 0.42 + (Math.abs(x) < 7.5 ? 1.2 : 0), -57.2 + (Math.abs(x) < 7.5 ? 2.6 : 0), UP, x / 19, 1);
    f.col = i;
    f.row = 1;
  }

  const NA = 40;
  for (let i = 0; i < NA; i++) {
    // Even spacing along the arch, not along x.
    const t = (i + 0.5) / NA;
    const a = Math.PI * (0.035 + 0.93 * t);
    const c = Math.cos(a);
    const x = -Math.sign(c) * ARCH.half * Math.pow(Math.abs(c), 2 / 2.6);
    const y = archY(x);
    const l = Math.hypot(x / ARCH.half, (y / ARCH.top) * 0.9) || 1;
    const nx = -(x / ARCH.half) / l;
    const ny = (-(y / ARCH.top) * 0.9) / l;
    const f = rig.add('arch', 'beam', x + nx * 1.5, y + ny * 1.5, ARCH.frontZ + 0.3, [nx, ny, 0], x / ARCH.half, y / ARCH.top);
    f.a = a;
    f.col = i;
  }

  if (has('skybeams')) for (let i = 0; i < 16; i++) {
    const u = (i - 7.5) / 7.5;
    const f = rig.add('sky', 'sky', u * 62, 1.9, -74 - 12 * (1 - u * u), UP, u, 0, 0.5);
    f.col = i;
  }
  const Lr = bowlLength(BOWL.roof.d1 - 3);
  if (has('skybeams')) for (let i = 0; i < 14; i++) {
    const s = ((i + 0.5) / 14) * Lr;
    const b = bowlAt(s, BOWL.roof.d1 - 3);
    const f = rig.add('sky', 'sky', b.x, BOWL.roof.y1 + 2, b.z, UP, clamp(b.x / 110, -1, 1), 1, 0.5);
    f.a = Math.atan2(b.nz, b.nx);
    f.col = i;
    f.row = 1;
  }

  const Li = bowlLength(BOWL.roof.d0 + 1.2);
  for (let i = 0; i < 52; i++) {
    const s = 4 + ((i + 0.5) / 52) * (Li - 8);
    const b = bowlAt(s, BOWL.roof.d0 + 1.2);
    const f = rig.add('rim', 'beam', b.x, BOWL.roof.y0 - 3, b.z, DN, (i - 25.5) / 25.5, 0.5);
    f.a = Math.atan2(b.nz, b.nx);
    f.col = i;
  }

  DELAY.forEach((d, k) => {
    for (let i = 0; i < 6; i++) {
      const x = d.x - 2.1 + (i % 3) * 2.1;
      const up = i < 3;
      const f = rig.add('delay', 'beam', x, up ? 16.85 : 15.0, d.z, up ? UP : DN, k ? 1 : -1, up ? 1 : 0);
      f.col = k * 3 + (i % 3);
      f.row = up ? 1 : 0;
    }
  });

  for (const s of [-1, 1])
    for (let i = 0; i < 8; i++) {
      const z = -34.4 + i * 3.1;
      const f = rig.add('runway', 'beam', s * (CATWALK.half + 0.62), 1.2, z, UP, s * 0.2, i / 11);
      f.col = i;
    }
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI / 2 + 0.62 + (i / 11) * (Math.PI * 2 - 1.24);
    const f = rig.add('runway', 'beam', BSTAGE.x + Math.cos(a) * (BSTAGE.r + 0.7), 1.2, BSTAGE.z + Math.sin(a) * (BSTAGE.r + 0.7), UP, Math.cos(a) * 0.35, 1);
    f.a = a;
    f.row = 1;
    f.col = i;
  }

  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const x = s * (IMAG.x - 4.5 + i * 3);
      const f = rig.add('tower', 'beam', x, IMAG.y + IMAG.h / 2 + 3.6, IMAG.z - 0.9, UP, s * (0.9 + i * 0.03), 1);
      f.col = i;
    }
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const f = rig.add('wash', 'wash', s * (IMAG.x - 4.5 + i * 3), IMAG.y + IMAG.h / 2 + 1.0, IMAG.z + 0.1, DN, s, 1);
      f.row = 9;
      f.col = i;
    }

  for (const [x, z] of [[-24, 77], [24, 77], [-58, 44], [58, 44]]) rig.add('follow', 'follow', x, 54, z, DN, Math.sign(x), 0, 0.35);

  // Strobe and blinder panels.
  if (has('strobes')) for (const s of [-1, 1])
    for (let k = 0; k < LADDER.count; k++) {
      const top = ladderTop(k) - 0.6;
      for (let r = 0; r < 4; r++) {
        const y = 4.4 + ((top - 4.4) * (r + 0.5)) / 4;
        rig.strobe(s * ladderX(k), y, ladderZ(k) + 0.42, 0, 0, 'ladder', (s * (k + 1)) / LADDER.count, r / 3);
      }
    }
  for (let i = 0; i < 11; i++) rig.strobe(-17.5 + i * 3.5, ROOF_TRUSS.y - 0.6, ROOF_TRUSS.z[0] + 0.3, 0, 0.35, 'roof', (i - 5) / 5, 0);
  for (let i = 0; i < 13; i++) {
    const x = -39 + i * 6.5;
    rig.strobe(x, archY(x) - 1.35, ARCH.frontZ + 1.0, 0, 0.3, 'arch', x / 39, archY(x) / ARCH.top, 0.9, 0.42);
  }
  for (let i = 0; i < 10; i++) {
    const x = -18 + i * 4;
    if (Math.abs(x) < 8) continue;
    rig.strobe(x, RISER1.y - 0.62, RISER1.z1 + 0.12, 0, 0, 'riser', x / 18, 0);
  }
  for (let i = 0; i < 6; i++) rig.blinder(-15 + i * 6, ROOF_TRUSS.y + 0.9, ROOF_TRUSS.z[0] + 0.4, 0, 0.42, 'roof', (i - 2.5) / 2.5, 0);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) rig.blinder(s * (IMAG.x - 7.1), 9 + i * 4.4, IMAG.z + 0.2, -s * 0.2, 0.05, 'tower', s, i / 2);
    for (let i = 0; i < 3; i++) rig.blinder(s * (IMAG.x + 7.1), 9 + i * 4.4, IMAG.z - 1.4, -s * 0.5, 0.05, 'tower', s, i / 2);
    const ax = 27;
    rig.blinder(s * ax, archY(ax) - 1.9, ARCH.frontZ + 1.1, 0, 0.35, 'arch', s * 0.6, 1);
    rig.blinder(s * 40, archY(40) - 1.9, ARCH.frontZ + 1.1, 0, 0.3, 'arch', s * 0.9, 0.6);
  }
  for (const d of DELAY) for (const k of [-1, 1]) rig.blinder(d.x + k * 1.6, 15.9, d.z + 0.4, 0, 0.3, 'delay', Math.sign(d.x), 0);
}

const crowd: CrowdPlan = {
  fill(put, rng) {
    const look = (x: number, z: number) => {
      // Most people watch the stage; those beside the runway turn towards whoever is on it.
      const near = Math.abs(x) < 16 && z < BSTAGE.z + 3;
      const tx = near ? x * 0.35 : x * 0.12;
      const tz = near ? z - 14 : -52;
      return Math.atan2(tx - x, tz - z);
    };
    // Standing crowd on the pitch, thinning slightly towards the back.
    const step = 0.64;
    for (let z = -32; z < 63; z += step)
      for (let x = -49; x < 49; x += step) {
        const thin = 0.97 - 0.42 * Math.max(0, (z - 8) / 60) - 0.1 * Math.max(0, (Math.abs(x) - 30) / 20);
        if (!rng.chance(thin)) continue;
        const px = x + rng.range(-0.23, 0.23);
        const pz = z + rng.range(-0.23, 0.23);
        if (!crowdAllowed(px, pz)) continue;
        put(`f${Math.floor((px + 60) / 6)}_${Math.floor((pz + 60) / 6)}`, true, px, 0, pz, look(px, pz) + rng.range(-0.2, 0.2));
      }
    // Seats, with the aisles left empty.
    [BOWL.t1, BOWL.t2, BOWL.t3].forEach((t, ti) => {
      const dd = (t.d1 - t.d0) / t.rows;
      const dy = (t.y1 - t.y0) / t.rows;
      for (let r = 0; r < t.rows; r++) {
        const d = t.d0 + (r + 0.42) * dd;
        const y = t.y0 + r * dy;
        const L = bowlLength(d);
        const L0 = bowlLength(t.d0);
        for (let s = 1; s < L - 1; s += 0.56) {
          const u = s / L;
          const aisle = ((u * L0) % 15.4) / 15.4;
          if (aisle < 0.075) continue;
          if (rng.chance(0.055)) continue;
          const b = bowlAt(s, d);
          const x = b.x + rng.range(-0.08, 0.08);
          const z = b.z + rng.range(-0.08, 0.08);
          put(`t${ti}_${Math.floor(u * 26)}`, false, x, y, z, Math.atan2(-x * 0.7, -46 - z) + rng.range(-0.1, 0.1));
        }
      }
    });
  },
  front: [34, 25, -47],
  back: [30, 20, 190, 260],
  wrist: [0, -40, 1, 52],
};

const runway: Spot[] = [];
for (let i = 0; i < 5; i++) for (const s of [-1, 1]) runway.push({ x: s * (CATWALK.half - 0.25), y: CATWALK.y + 0.2, z: -32 + i * 4.6, u: s * 0.4 });
for (let i = 0; i < 8; i++) {
  const a = Math.PI * (-0.22 + (1.44 * i) / 7);
  runway.push({ x: BSTAGE.x + Math.cos(a) * (BSTAGE.r - 0.35), y: BSTAGE.y + 0.2, z: BSTAGE.z + Math.sin(a) * (BSTAGE.r - 0.35), u: Math.cos(a) });
}

/** The big one: 53,309 people around a stage as wide as the pitch. The free show uses all of it. */
export const stadium: Site = {
  id: 'stadium',
  key: 'stadium',
  lmap: LMAP,
  room: null,
  surfaceY,
  castBeam,
  src: {
    main: [0, 15, -58, 11],
    wingL: [-30, 11, -54, 8],
    wingR: [30, 11, -54, 8],
    imagL: [-51, 14, -42, 6],
    imagR: [51, 14, -42, 6],
    rig: [0, 26, -46, 14],
    pyro: [0, 7, -36, 8],
    flash: [0, 18, -44, 16],
    sky: [0, 90, -90, 60],
  },
  screens: { main: 3, side: 2 },
  gain: { beam: 1, spot: 1, rig: 1, flash: 1, bounce: 1, flare: 1 },
  ambient: [0.006, 0.007, 0.011],
  air: { fog: 1, grain: 1, thinY: 22, thin: 0.014 },
  strips: { pitch: 1, pace: 1 },
  points: { dj: [0, 6.3, -48], bstage: [0, 3, -4], sky: [0, 130, -50], mid: [0, 11, 12], crowd: [0, 3, 34], ball: [0, 21.6, -42.5] },
  star: [0, 6.2, -48.1],
  elev: { ladder: 0.05, arch: -0.34, roof: -0.6, spot: -0.5, wash: -1.2, rim: -0.46 },
  borrow: {},
  dj: { at: [0, RISER2.y + 0.36, DJ.z + 0.52], scale: 1.08, key: [0, 26, 30] },
  dancers: {
    n: 10,
    at: (i, n) => {
      const u = (i - (n - 1) / 2) / ((n - 1) / 2);
      return [u * 25 + Math.sign(u) * 2.2, DECK.y, -40.4 - (i & 1) * 1.7 - 1.4 * Math.abs(u)];
    },
    drop: 2.7,
  },
  feed: true,
  fx: {
    size: 1,
    flames: rowOf([-37.5, -32, -26.5, -21, -15.5, -10, 10, 15.5, 21, 26.5, 32, 37.5], DECK.y + 0.35, DECK.front - 0.8, 38),
    flamesUp: rowOf([-17.5, -11.5, 11.5, 17.5], RISER1.y + 0.3, -57.2, 38),
    co2: rowOf([-34.5, -29, -23.5, -18, -12.5, -7, 7, 12.5, 18, 23.5, 29, 34.5], DECK.y + 0.3, DECK.front - 0.5, 38),
    sparks: rowOf([-39, -33.4, -27.8, -22.2, -16.6, -11, -5.5, 5.5, 11, 16.6, 22.2, 27.8, 33.4, 39], DECK.y + 0.3, DECK.front - 0.6, 39),
    runway,
    balls: rowOf([-29, -13, 13, 29], DECK.y + 0.4, DECK.front - 5, 38),
    comets: rowOf([-38, -30, -22, -14, -6, 6, 14, 22, 30, 38], DECK.y + 0.4, DECK.front - 1.5, 38),
    guns: [
      { at: [-34, 2.6, -36], to: [0.22, 1, 0.62] },
      { at: [34, 2.6, -36], to: [-0.22, 1, 0.62] },
      { at: [-21, 2.6, -36], to: [0.05, 1, 0.75] },
      { at: [21, 2.6, -36], to: [-0.05, 1, 0.75] },
      { at: [-9, 2.6, -36], to: [-0.12, 1, 0.85] },
      { at: [9, 2.6, -36], to: [0.12, 1, 0.85] },
      { at: [-5.8, 2, -4], to: [-0.7, 1, 0.1] },
      { at: [5.8, 2, -4], to: [0.7, 1, 0.1] },
      { at: [-3.6, 2, 0.6], to: [-0.4, 1, 0.55] },
      { at: [3.6, 2, 0.6], to: [0.4, 1, 0.55] },
      { at: [-25, 13.2, 14], to: [-0.45, 1, 0.3], paperOnly: true },
      { at: [25, 13.2, 14], to: [0.45, 1, 0.3], paperOnly: true },
      { at: [-25, 13.2, 14], to: [0.4, 1, -0.3], paperOnly: true },
      { at: [25, 13.2, 14], to: [-0.4, 1, -0.3], paperOnly: true },
    ],
    fall: { half: 30, z: -43.4, glowY: 20, y: (x) => 38.2 * Math.sqrt(1 - (x / 47) ** 2) - 0.8 },
    shells: { z: -128, y: 92, half: 104 },
  },
  lasers: {
    top: [-17.2, -11.5, -5.8, 0, 5.8, 11.5, 17.2].map((x) => [x, 27.9, -58.4] as const),
    mid: [-17, -11, -6, 6, 11, 17].map((x) => [x, 3.75, -46.1] as const),
    out: [-41, -31, 31, 41].map((x) => [x, Math.abs(x) > 35 ? 11.6 : 17.2, -53] as const),
    burst: [[-2.2, 6.3, -46.4], [2.2, 6.3, -46.4]],
    grid: { half: 32, y: 2.6, z: -37.6, high: 60, rungX: 45, rungZ: -41.5, rungY: 6, rungStep: 4.2 },
    cage: { x: BSTAGE.x, y: 1.9, z: BSTAGE.z, r: BSTAGE.r + 0.5, open: 15, high: 46 },
    reach: 170,
    gain: 1,
    near: [5, 19],
  },
  ball: { at: [0, 21.6, -42.5], r: 1.25, reach: 120, gain: 1 },
  drones: { at: [0, 78, -118], size: 1 },
  bands: true,
  crowd,
  camera: {
    moves: MOVES,
    style: STYLE,
    event: EVENT,
    drones: ['lookUp', 'lookUpStands', 'aerial'],
    detail: ['dancers', 'flames'],
    busy: ['handheld', 'pit', 'flames', 'flight', 'top', 'halos'],
    play: ['front', 'frontWide', 'crane', 'side', 'standsHigh', 'standsMid', 'runwayPull', 'flightOut'],
    fixed: FIXED,
    orbit: { r: 150, z: 10 },
    lo: [-320, 1, -260],
    hi: [320, 220, 340],
  },
  sound: { room: 'stadium', stage: [0, 8, -40], sky: [0, 105, -150] },
  build: () => build(true),
  hang,
};

function build(rings: boolean): Built {
  const stage = new Stage(rings);
  const group = new THREE.Group();
  group.add(new Stadium().group, stage.group);
  return { group, feed: [stage.group], halos: stage.halos, updateHalos: () => stage.updateHalos() };
}

/** The same place with only what a touring crew owns. Walls, trusses and side screens belong to the stadium. */
export function stadiumWith({ kit }: { kit: Kit }): Site {
  const has = (g: GearId) => kit.has(g);
  if (GEAR.every(has)) return stadium;
  const F = stadium.fx;
  const rings = has('halos');
  return {
    ...stadium,
    key: rings ? 'stadium' : 'stadium without rings',
    dancers: { ...stadium.dancers, n: has('dancers2') ? 10 : has('dancers') ? 6 : 0 },
    fx: {
      ...F,
      flames: has('flames') ? F.flames : [],
      flamesUp: has('flames') ? F.flamesUp : [],
      co2: has('co2') ? F.co2 : [],
      sparks: has('sparks') ? F.sparks : [],
      runway: has('sparks') ? F.runway : [],
      fall: has('sparks') ? F.fall : null,
      balls: has('fireballs') ? F.balls : [],
      comets: has('fireworks') ? F.comets : [],
      shells: has('fireworks') ? F.shells : null,
      guns: has('confetti') ? F.guns : [],
    },
    lasers: { ...stadium.lasers, gain: has('lasers') ? (has('lasers2') ? 1 : 0.72) : 0 },
    ball: has('ball') ? stadium.ball : null,
    drones: has('drones') ? stadium.drones : null,
    bands: has('wrist'),
    camera: { ...stadium.camera, drones: has('drones') ? stadium.camera.drones : [], detail: has('dancers') ? stadium.camera.detail : ['djSide', 'faces'] },
    build: () => build(rings),
    hang: (rig) => hang(rig, has),
  };
}
