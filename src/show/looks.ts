import type { Rng } from '../core/math';
import type { GroupName } from '../venue/Rig';
import { STRIP_MODE as SM } from '../venue/Strips';
import { WRIST_MODE as WM } from '../venue/Crowd';
import type { Col, ColKind, Dim, DimKind, HaloPose, Hit, Laser, LaserKind, Layer, Look, Mood, Move, Strip, StrobeKind } from './types';

// ---------------------------------------------------------------- short-hand builders

const mv = (o: Partial<Move> = {}): Move => ({
  spread: 0.5, tilt: 0.1, sa: 0, sb: 0, rate: 0.125, ph: 0, wave: 'sin', quad: 0.25, mirror: false, by: 'u',
  riseTilt: 0, riseSpread: 0, focus: 0, focusRise: 0, at: 'dj', ...o,
});
const dm = (p: DimKind = 'on', rate = 1, o: Partial<Dim> = {}): Dim => ({ p, rate, w: 0.35, ph: 0, floor: 0, by: 'n', ...o });
const cl = (p: ColKind = 'solid', a = 0, b = 1, rate = 0.25): Col => ({ p, a, b, rate });
const L = (lv: number, m: Move, d: Dim = dm(), c: Col = cl(), o: Partial<Layer> = {}): Layer => ({ lv, mv: m, dm: d, cl: c, zoom: 1, prism: 0, gobo: -1, spin: 0, ...o });
const laser = (p: LaserKind, lv = 1, o: Partial<Laser> = {}): Laser => ({ p, lv, c: 1, rate: 0.25, spread: 0.7, dm: 'on', ...o });
const hit = (p: StrobeKind = 'off', lv = 1, c = -1): Hit => ({ p, lv, c });
const strip = (mode: number, lv: number, rate = 0.5, dens = 1, a = 0, b = 1): Strip => ({ mode, lv, rate, dens, a, b });
const mood = (o: Partial<Mood> = {}): Mood => ({ sway: 0.5, bounce: 0.2, jump: 0, hands: 0.08, clap: 0, wave: 0, phone: 0.07, ...o });
const halo = (y: [number, number, number], tilt: [number, number, number], swing = 0, rate = 0.0625, rise = 0): HaloPose => ({ y, tilt, swing, rate, rise });

const FLAT = halo([1.6, 0.4, -0.6], [0.42, 0.42, 0.42], 0.05);
const STACK = halo([-3.4, -0.4, 2.2], [0.2, 0.26, 0.32], 0.04);
const GYRO = halo([0, 0, 0], [0.95, -0.35, 0.4], 0.42, 0.0625);
const EYE = halo([0.4, 0.4, 0.4], [0.75, 0.75, 0.75], 0.08);
const HIGH = halo([2.4, 2.0, 1.6], [0.25, 0.25, 0.25], 0.03);

function look(name: string, o: Partial<Look>): Look {
  return {
    name, g: {}, laser: [], strobe: hit(), blind: hit(), strips: {}, screens: 'groove',
    wrist: strip(WM.off, 0), torch: 0, mood: mood(), halo: FLAT, ball: 0, drones: 0, facade: 0.6, ...o,
  };
}
/** Same layer on several groups. */
const on = (names: GroupName[], l: Layer): Partial<Record<GroupName, Layer>> => Object.fromEntries(names.map((n) => [n, l]));
const HALOS: GroupName[] = ['halo0', 'halo1', 'halo2'];

export type LookMaker = (r: Rng, e: number) => Look;

// ---------------------------------------------------------------- peaks

const supernova: LookMaker = (r, e) =>
  look('Supernova', {
    g: {
      ...on(HALOS, L(1, mv({ spread: 0.95, sa: 0.34, rate: 0.25, ph: 0, quad: 0 }), dm('pulse', 1, { w: 1.5, floor: 0.35, by: 'row', ph: 0.33 }), cl('rows', 0, 1))),
      ladder: L(1, mv({ spread: 1.05, tilt: 0.16, sa: 0.12, sb: 0.2, rate: 0.25, ph: 0.5, mirror: true }), dm('alt', 1, { floor: 0.12 }), cl('alt', 0, 1)),
      floor: L(1, mv({ spread: 0.75, tilt: 0.3, sb: 0.28, rate: 0.25, ph: 1 }), dm('pulse', 1, { w: 1.2, floor: 0.4 }), cl('split', 1, 0), { prism: e > 0.8 ? 6 : 0, spin: 0.12 }),
      riser: L(0.95, mv({ spread: 0.85, tilt: 0.12, sb: 0.2, rate: 0.25, ph: 0.5 }), dm('on'), cl('solid', 0)),
      arch: L(0.9, mv({ spread: -0.35, tilt: -0.18, sb: 0.26, rate: 0.25, ph: 2 }), dm('chase', 0.5, { w: 0.55, floor: 0.12 }), cl('grad', 0, 1)),
      rim: L(0.75, mv({ tilt: 0.12, sa: 0.3, sb: 0.22, rate: 0.125, ph: 3 }), dm('alt', 1, { floor: 0.2 }), cl('alt', 0, 1)),
      sky: L(1, mv({ spread: 0.5, sa: 0.16, rate: 0.125, ph: 0.5 }), dm('on'), cl('solid', 3)),
      tower: L(0.9, mv({ spread: -0.5, tilt: 0.5, sa: 0.4, rate: 0.25, mirror: true }), dm('on'), cl('solid', 1)),
      roof: L(0.8, mv({ spread: 0.7, tilt: 0.25, sb: 0.3, rate: 0.25, ph: 0.6 }), dm('kick', 1, { floor: 0.2 }), cl('solid', 3)),
      wash: L(0.9, mv({ spread: 0.4, tilt: 0.1 }), dm('kick', 1, { floor: 0.4 }), cl('solid', 0)),
    },
    laser: [laser(r.pick(['fan', 'burst', 'wave'] as const), 1, { spread: 0.9, rate: 0.5 })],
    strobe: hit('snare', 0.9, -1),
    blind: hit('down', 0.8),
    strips: { arch: strip(SM.chase, 1.1, 1, 1), halo: strip(SM.blocks, 1.2, 1), wing: strip(SM.chase, 1, 2, 1.5), riser: strip(SM.vu, 1.1), runway: strip(SM.chase, 1, 1, 2), frame: strip(SM.solid, 1), bowl: strip(SM.chase, 1.1, 0.5, 1) },
    screens: 'peak',
    wrist: strip(WM.rings, 1.1, 0.5, 1.4),
    mood: mood({ bounce: 0.6, jump: 0.95, hands: 0.72, sway: 0.2, phone: 0.12 }),
    halo: r.pick([EYE, GYRO, STACK]),
    facade: 1,
  });

const sweepers: LookMaker = (r, e) =>
  look('Sweepers', {
    g: {
      ladder: L(1, mv({ spread: 0.12, tilt: 0.1, sa: 0.85, rate: 0.125, wave: 'tri', by: 'row', ph: 0.16 }), dm('on'), cl('rows', 0, 1)),
      floor: L(1, mv({ spread: 0.05, tilt: 0.22, sa: 0.7, rate: 0.125, wave: 'tri', ph: 0.12 }), dm('thirds', 2, { floor: 0.18 }), cl('flip', 0, 1, 0.25)),
      riser: L(1, mv({ spread: 0.1, tilt: 0.05, sa: -0.7, rate: 0.125, wave: 'tri' }), dm('on'), cl('flip', 1, 0, 0.25)),
      arch: L(0.9, mv({ spread: 0, tilt: -0.1, sa: 0.55, rate: 0.125, wave: 'tri', ph: 0.2 }), dm('pulse', 1, { w: 1.1, floor: 0.35 }), cl('flip', 0, 1, 0.25)),
      rim: L(0.8, mv({ tilt: 0, sa: 0.55, rate: 0.125, wave: 'tri' }), dm('chase', 1, { w: 0.5, floor: 0.1 }), cl('solid', 1)),
      ...on(HALOS, L(0.9, mv({ spread: 0.5, sb: 0.6, rate: 0.125, wave: 'tri', quad: 0 }), dm('alt', 2, { floor: 0.2 }), cl('solid', 3))),
      sky: L(1, mv({ spread: 0.15, sa: 0.42, rate: 0.0625, wave: 'tri' }), dm('on'), cl('solid', 0)),
      runway: L(0.8, mv({ spread: 0.4, tilt: 0, sa: 0.5, rate: 0.25, wave: 'tri', mirror: true }), dm('kick', 1, { floor: 0.2 }), cl('solid', 1)),
      delay: L(0.8, mv({ spread: 0.2, tilt: 0.3, sa: 0.5, rate: 0.125, wave: 'tri' }), dm('on'), cl('solid', 0)),
      wash: L(0.7, mv({ spread: 0.3 }), dm('kick', 1, { floor: 0.3 }), cl('solid', 1)),
    },
    laser: [laser('sheet', 0.9, { spread: 1, rate: 0.125 }), ...(e > 0.85 ? [laser('fan', 0.8, { c: 0, rate: 0.5 })] : [])],
    strobe: hit('kick', 0.55, 0),
    blind: hit('down', 0.6),
    strips: { arch: strip(SM.flow, 1, 0.5, 1), halo: strip(SM.chase, 1.1, 1), wing: strip(SM.blocks, 1, 1), riser: strip(SM.chase, 1, 1, 0.5), runway: strip(SM.flow, 1, 1), frame: strip(SM.solid, 0.8), bowl: strip(SM.flow, 1, 0.5) },
    screens: 'peak',
    wrist: strip(WM.sweep, 1.1, 0.25, 1),
    mood: mood({ bounce: 0.6, jump: 0.85, hands: 0.6, sway: 0.4, phone: 0.1 }),
    halo: r.pick([FLAT, STACK]),
    facade: 0.95,
  });

const machine: LookMaker = (r, e) =>
  look('Machine gun', {
    g: {
      ladder: L(1.1, mv({ spread: 0.7, tilt: 0.1, sa: 0.55, sb: 0.35, rate: 1, wave: 'rand' }), dm('rand', 4, { w: 0.42 }), cl('solid', 3)),
      floor: L(1.1, mv({ spread: 0.5, tilt: 0.25, sa: 0.5, sb: 0.4, rate: 1, wave: 'step', ph: 2 }), dm('alt', 2, { floor: 0.05 }), cl('flip', 0, 3, 1)),
      riser: L(1, mv({ spread: 0.6, tilt: 0.1, sa: 0.5, rate: 1, wave: 'snap' }), dm('alt', 2), cl('solid', 0)),
      arch: L(1, mv({ spread: -0.2, tilt: -0.15, sa: 0.3, sb: 0.3, rate: 0.5, wave: 'step', ph: 1 }), dm('rand', 4, { w: 0.35 }), cl('alt', 0, 1)),
      ...on(HALOS, L(1.1, mv({ spread: 0.6, sa: 0.5, rate: 0.5, wave: 'snap' }), dm('chase', 2, { w: 0.25, by: 'ring' }), cl('solid', 3))),
      rim: L(0.8, mv({ tilt: 0.05, sa: 0.5, sb: 0.3, rate: 0.5, wave: 'rand' }), dm('rand', 2, { w: 0.4 }), cl('solid', 0)),
      roof: L(1, mv({ spread: 0.5, tilt: 0.3, sb: 0.4, rate: 1, wave: 'snap' }), dm('alt', 4), cl('solid', 3)),
      sky: L(1, mv({ spread: 0.4, sa: 0.25, rate: 0.25, wave: 'step' }), dm('alt', 1, { floor: 0.2 }), cl('solid', 3)),
      tower: L(1, mv({ spread: -0.4, tilt: 0.4, sa: 0.5, rate: 1, wave: 'snap' }), dm('alt', 2), cl('solid', 1)),
    },
    laser: [laser(r.pick(['grid', 'cage', 'burst'] as const), 1.1, { rate: 1, dm: 'eighth' })],
    strobe: hit('eighth', 1, -1),
    blind: hit('kick', 0.4),
    strips: { arch: strip(SM.blocks, 1.3, 2, 2), halo: strip(SM.sparkle, 1.6, 1, 1.4), wing: strip(SM.blocks, 1.3, 2, 2), riser: strip(SM.sparkle, 1.4, 1, 1.6), runway: strip(SM.blocks, 1.2, 2), frame: strip(SM.blocks, 1.2, 2), bowl: strip(SM.blocks, 1.2, 1, 1) },
    screens: 'peak',
    wrist: strip(WM.sparkle, 1.4, 1, 1.6),
    mood: mood({ bounce: 0.7, jump: 1, hands: 0.55, sway: 0.1, phone: 0.06 }),
    halo: r.pick([GYRO, EYE]),
    facade: 1.1 * e,
  });

const cathedral: LookMaker = (_r, e) =>
  look('Cathedral', {
    g: {
      floor: L(1.1, mv({ spread: 0.02, tilt: 0.02 }), dm('kick', 1, { floor: 0.35 }), cl('solid', 3)),
      riser: L(1.1, mv({ spread: 0.03, tilt: 0 }), dm('on'), cl('solid', 0)),
      sky: L(1.1, mv({ spread: 0.12, riseSpread: 0.2 }), dm('on'), cl('solid', 3)),
      arch: L(1, mv({ spread: -0.55, tilt: -0.75 }), dm('on'), cl('solid', 0)),
      runway: L(1, mv({ spread: 0.02, tilt: 0 }), dm('pulse', 1, { w: 1.2, floor: 0.3 }), cl('solid', 3)),
      ladder: L(0.9, mv({ spread: 0.18, tilt: 0.55 }), dm('kick', 1, { floor: 0.25 }), cl('grad', 0, 1)),
      ...on(HALOS, L(1, mv({ spread: 0.12 }), dm('on'), cl('rows', 3, 0))),
      delay: L(0.9, mv({ spread: 0.1, tilt: 0.05 }), dm('on'), cl('solid', 3)),
      rim: L(0.7, mv({ tilt: 0.5, sb: 0.1, rate: 0.125, ph: 2 }), dm('on'), cl('solid', 1)),
      wash: L(1, mv({ spread: 0.3, tilt: -0.2 }), dm('kick', 1, { floor: 0.5 }), cl('solid', 0)),
      tower: L(1, mv({ spread: 0, tilt: 0.05 }), dm('on'), cl('solid', 3)),
    },
    laser: e > 0.7 ? [laser('fan', 0.9, { c: 1, rate: 0.125, spread: 1.1 })] : [],
    strobe: hit('snare', 0.7, -1),
    blind: hit('down', 1),
    strips: { arch: strip(SM.breathe, 1.2, 1), halo: strip(SM.breathe, 1.3, 1), wing: strip(SM.vu, 1.2), riser: strip(SM.solid, 1.1), runway: strip(SM.breathe, 1.1, 1), frame: strip(SM.solid, 1, 0, 1, 3, 3), bowl: strip(SM.breathe, 1.1, 0.5) },
    screens: 'finale',
    wrist: strip(WM.pulse, 1.2, 1),
    mood: mood({ bounce: 0.5, jump: 0.75, hands: 0.85, sway: 0.2, phone: 0.18 }),
    halo: HIGH,
    facade: 1,
  });

const vortex: LookMaker = (r, e) =>
  look('Vortex', {
    g: {
      halo0: L(1, mv({ spread: 0.3, tilt: 0.7, sa: 0.15, rate: 0.25 }), dm('chase', 1, { w: 0.5, by: 'ring', floor: 0.1 }), cl('solid', 3)),
      halo1: L(1, mv({ spread: 0.7, tilt: -0.7, sa: 0.15, rate: 0.25 }), dm('chase', -1, { w: 0.5, by: 'ring', floor: 0.1 }), cl('solid', 0)),
      halo2: L(1, mv({ spread: 1.05, tilt: 0.6, sa: 0.15, rate: 0.25 }), dm('chase', 0.5, { w: 0.6, by: 'ring', floor: 0.15 }), cl('solid', 1)),
      ladder: L(1, mv({ spread: 0.35, tilt: 0.1, sa: 0.42, sb: 0.42, rate: 0.25, ph: 0.5 }), dm('on'), cl('alt', 0, 1)),
      floor: L(1, mv({ spread: 0.3, tilt: 0.25, sa: 0.45, sb: 0.45, rate: 0.25, ph: 1 }), dm('pulse', 1, { w: 1, floor: 0.4 }), cl('grad', 0, 1)),
      arch: L(0.9, mv({ spread: -0.2, tilt: -0.2, sa: 0.35, sb: 0.35, rate: 0.25, ph: 1.5 }), dm('on'), cl('alt', 1, 0)),
      rim: L(0.85, mv({ tilt: 0.1, sa: 0.4, sb: 0.25, rate: 0.25, ph: 4, by: 'n' }), dm('chase', 0.5, { w: 0.45, floor: 0.05 }), cl('solid', 0)),
      sky: L(1, mv({ spread: 0.2, sa: 0.3, sb: 0.3, rate: 0.125, ph: 1 }), dm('on'), cl('solid', 1)),
      runway: L(0.8, mv({ spread: 0.5, sa: 0.3, sb: 0.3, rate: 0.25, ph: 1, by: 'n' }), dm('chase', 1, { w: 0.4 }), cl('solid', 3)),
    },
    laser: [laser('tunnel', 1, { rate: 0.25, spread: 0.55 }), ...(e > 0.88 ? [laser('wave', 0.8, { c: 0 })] : [])],
    strobe: hit('ladder', 0.8, 0),
    blind: hit('down', 0.6),
    strips: { arch: strip(SM.comet, 1.4, 0.5, 1), halo: strip(SM.comet, 1.7, 1, 1.4), wing: strip(SM.flow, 1, 1), riser: strip(SM.comet, 1.3, 0.5), runway: strip(SM.comet, 1.4, 1), frame: strip(SM.comet, 1.2, 1), bowl: strip(SM.comet, 1.4, 0.5, 0.6) },
    screens: 'peak',
    wrist: strip(WM.sweep, 1.2, 0.5, 2),
    mood: mood({ bounce: 0.6, jump: 0.9, hands: 0.6, sway: 0.3, phone: 0.1 }),
    halo: r.pick([GYRO, GYRO, EYE]),
    facade: 1,
  });

const pistons: LookMaker = (r, _e) =>
  look('Pistons', {
    g: {
      ladder: L(1.1, mv({ spread: 0.3, tilt: 0.08, sb: 0.25, rate: 0.5, wave: 'snap' }), dm('bounce', 1, { w: 0.3, by: 'row' }), cl('solid', 0)),
      floor: L(1.1, mv({ spread: 0.15, tilt: 0.1, sb: 0.45, rate: 0.5, wave: 'snap', ph: 13, by: 'n' }), dm('alt', 1), cl('alt', 0, 1)),
      riser: L(1, mv({ spread: 0.2, tilt: 0.05 }), dm('alt', 1), cl('solid', 3)),
      arch: L(0.9, mv({ spread: -0.3, tilt: -0.3 }), dm('center', 1, { w: 0.35, by: 'abs' }), cl('solid', 1)),
      roof: L(1, mv({ spread: 0.3, tilt: 0.4 }), dm('center', 2, { w: 0.4, by: 'abs' }), cl('solid', 3)),
      ...on(HALOS, L(1, mv({ spread: 0.45, sa: 0.4, rate: 0.5, wave: 'snap' }), dm('alt', 1, { by: 'row' }), cl('rows', 0, 1))),
      sky: L(1, mv({ spread: 0.35 }), dm('center', 0.5, { w: 0.5, by: 'abs', floor: 0.15 }), cl('solid', 3)),
      rim: L(0.8, mv({ tilt: 0.1, sb: 0.2, rate: 0.5, wave: 'snap' }), dm('thirds', 1), cl('alt', 0, 1)),
      runway: L(1, mv({ spread: 0.2 }), dm('chase', 1, { w: 0.35, by: 'row' }), cl('solid', 1)),
      wash: L(0.8, mv(), dm('kick', 1, { floor: 0.2 }), cl('solid', 0)),
    },
    laser: [laser(r.pick(['fan', 'grid'] as const), 1, { dm: 'alt', rate: 0.5 })],
    strobe: hit('ladder', 1, -1),
    blind: hit('kick', 0.35),
    strips: { arch: strip(SM.vu, 1.3), halo: strip(SM.blocks, 1.3, 1), wing: strip(SM.vu, 1.4), riser: strip(SM.blocks, 1.2, 1), runway: strip(SM.chase, 1.3, 1), frame: strip(SM.solid, 1), bowl: strip(SM.vu, 1.3) },
    screens: 'peak',
    wrist: strip(WM.blocks, 1.2, 1, 1),
    mood: mood({ bounce: 0.7, jump: 0.9, hands: 0.5, sway: 0.2, phone: 0.08 }),
    halo: STACK,
    facade: 1,
  });

const crossfire: LookMaker = (r, e) =>
  look('Crossfire', {
    g: {
      ladder: L(1, mv({ spread: -0.75, tilt: 0.12, sa: 0.35, rate: 0.25, mirror: true, wave: 'tri' }), dm('on'), cl('split', 0, 1)),
      arch: L(0.6, mv({ spread: -0.62, tilt: -0.2, sb: 0.25, rate: 0.25, ph: 0 }), dm('pulse', 1, { w: 1, floor: 0.3 }), cl('split', 1, 0)),
      floor: L(1, mv({ spread: -0.6, tilt: 0.28, sa: 0.35, rate: 0.25, mirror: true, wave: 'tri' }), dm('pulse', 2, { w: 1.4, floor: 0.2 }), cl('split', 1, 0), { prism: 8, spin: 0.2 }),
      tower: L(1, mv({ spread: -0.9, tilt: 0.35, sa: 0.2, rate: 0.25, mirror: true }), dm('on'), cl('solid', 3), { prism: 6, spin: 0.25 }),
      riser: L(0.9, mv({ spread: 0.9, tilt: 0.1 }), dm('kick', 1, { floor: 0.3 }), cl('solid', 3)),
      sky: L(1, mv({ spread: -0.35, sa: 0.25, rate: 0.125, mirror: true }), dm('on'), cl('split', 0, 1)),
      ...on(HALOS, L(0.95, mv({ spread: -0.5, sa: 0.5, rate: 0.125 }), dm('on'), cl('solid', 3))),
      rim: L(0.8, mv({ tilt: 0, sa: 0.7, rate: 0.125, wave: 'tri', ph: 26, by: 'n' }), dm('on'), cl('alt', 0, 1)),
      delay: L(1, mv({ spread: -0.8, tilt: 0.2, sa: 0.3, rate: 0.25, mirror: true }), dm('on'), cl('solid', 1)),
    },
    laser: [laser(r.pick(['cage', 'fan'] as const), 1, { rate: 0.25, spread: 0.8 }), ...(e > 0.8 ? [laser('sheet', 0.6, { c: 0 })] : [])],
    strobe: hit('snare', 0.8, 1),
    blind: hit('down', 0.7),
    strips: { arch: strip(SM.flow, 1.1, 1, 2), halo: strip(SM.flow, 1.2, 1, 1), wing: strip(SM.chase, 1.1, 1, 1), riser: strip(SM.flow, 1.1, 1), runway: strip(SM.chase, 1.1, 1), frame: strip(SM.solid, 1), bowl: strip(SM.flow, 1.1, 0.5, 2) },
    screens: 'peak',
    wrist: strip(WM.split, 1.1),
    mood: mood({ bounce: 0.6, jump: 0.85, hands: 0.7, sway: 0.2, phone: 0.12 }),
    halo: r.pick([EYE, FLAT]),
    facade: 1,
  });

const equaliser: LookMaker = (_r, _e) =>
  look('Equaliser', {
    g: {
      ladder: L(1.1, mv({ spread: 0.3, tilt: 0.12 }), dm('eq', 1), cl('heat', 0, 1)),
      floor: L(1.1, mv({ spread: 0.22, tilt: 0.12 }), dm('eq', 1, { floor: 0.03 }), cl('grad', 0, 1)),
      riser: L(1, mv({ spread: 0.3, tilt: 0.05 }), dm('eq', 1), cl('grad', 1, 0)),
      arch: L(1, mv({ spread: -0.35, tilt: -0.35 }), dm('eq', 1), cl('grad', 0, 1)),
      sky: L(1, mv({ spread: 0.3 }), dm('eq', 1, { floor: 0.1 }), cl('solid', 3)),
      ...on(HALOS, L(1, mv({ spread: 0.6, tilt: 0.2, sb: 0.4, rate: 0.125 }), dm('kick', 1, { floor: 0.12 }), cl('rows', 1, 0))),
      rim: L(0.8, mv({ tilt: 0.1, sb: 0.25, rate: 0.25, ph: 4 }), dm('eq', 1), cl('solid', 1)),
      runway: L(1, mv({ spread: 0.2 }), dm('kick', 1), cl('solid', 0)),
      wash: L(0.8, mv(), dm('kick', 1, { floor: 0.2 }), cl('solid', 0)),
    },
    laser: [laser('fan', 0.8, { dm: 'kick', rate: 0.25 })],
    strobe: hit('snare', 0.7, 0),
    blind: hit('down', 0.5),
    strips: { arch: strip(SM.vu, 1.4), halo: strip(SM.vu, 1.4), wing: strip(SM.vu, 1.5), riser: strip(SM.vu, 1.4), runway: strip(SM.vu, 1.4), frame: strip(SM.solid, 0.9), bowl: strip(SM.vu, 1.4) },
    screens: 'groove',
    wrist: strip(WM.spectrum, 1.4),
    mood: mood({ bounce: 0.6, jump: 0.7, hands: 0.55, sway: 0.3 }),
    halo: FLAT,
    facade: 0.9,
  });

// ---------------------------------------------------------------- tension

const converge: LookMaker = (_r, _e) =>
  look('Converge', {
    g: {
      ladder: L(0.9, mv({ spread: 0.9, tilt: 0.2, focusRise: 0.85, at: 'mid' }), dm('roll', 1, { w: 0.4, by: 'n', floor: 0.05 }), cl('heat', 0, 3)),
      arch: L(0.9, mv({ spread: 0.3, tilt: 0.2, focusRise: 1, at: 'dj' }), dm('roll', 1, { w: 0.5, floor: 0.05 }), cl('heat', 0, 3)),
      floor: L(0.8, mv({ spread: 0.6, tilt: 0.55, riseTilt: -0.45, riseSpread: -0.5 }), dm('roll', 1, { w: 0.45, by: 'n' }), cl('heat', 1, 3)),
      roof: L(0.8, mv({ spread: 0.6, focusRise: 1, at: 'dj' }), dm('on'), cl('heat', 0, 3)),
      ...on(HALOS, L(0.8, mv({ spread: 1.1, riseSpread: -1.0 }), dm('roll', 1, { by: 'ring', w: 0.35 }), cl('solid', 3))),
      rim: L(0.5, mv({ tilt: 0.3, focusRise: 0.7, at: 'dj' }), dm('roll', 0.5, { w: 0.5 }), cl('solid', 0)),
      sky: L(0.9, mv({ spread: 0.6, riseSpread: -0.55 }), dm('on'), cl('solid', 3)),
      follow: L(0.9, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    laser: [laser('scan', 0.8, { rate: 0.5, dm: 'on' })],
    strobe: hit('roll', 0.8, -1),
    strips: { arch: strip(SM.chase, 0.9, 2, 1), halo: strip(SM.chase, 1, 2, 1), wing: strip(SM.chase, 0.9, 2), riser: strip(SM.chase, 0.9, 2), runway: strip(SM.chase, 1, 2), frame: strip(SM.breathe, 0.8, 1), bowl: strip(SM.chase, 0.9, 1) },
    screens: 'build',
    wrist: strip(WM.rings, 0.9, -1, 1.6),
    mood: mood({ clap: 0.72, bounce: 0.35, hands: 0.3, sway: 0.2, phone: 0.12 }),
    halo: halo([2.4, 0.8, -0.8], [0.3, 0.45, 0.6], 0.05, 0.125, -3.5),
    facade: 0.7,
  });

const riseUp: LookMaker = (_r, _e) =>
  look('Rise', {
    g: {
      floor: L(0.95, mv({ spread: 0.35, tilt: 1.15, riseTilt: -1.25, sb: 0.06, rate: 1 }), dm('roll', 1, { w: 0.6, by: 'abs', floor: 0.1 }), cl('heat', 0, 3)),
      riser: L(0.9, mv({ spread: 0.5, tilt: 1.0, riseTilt: -1.0 }), dm('on'), cl('heat', 1, 3)),
      runway: L(0.9, mv({ spread: 0.3, tilt: 0.9, riseTilt: -0.9 }), dm('roll', 1, { by: 'row', w: 0.4 }), cl('solid', 3)),
      ladder: L(0.8, mv({ spread: 0.5, tilt: -0.3, riseTilt: 0.9 }), dm('fill', 1, { by: 'row' }), cl('heat', 0, 3)),
      sky: L(0.9, mv({ spread: 0.05, riseSpread: 0.55 }), dm('fill', 1, { by: 'abs' }), cl('solid', 3)),
      delay: L(0.8, mv({ tilt: 0.9, riseTilt: -0.8 }), dm('roll', 1, { w: 0.5 }), cl('solid', 0)),
      ...on(HALOS, L(0.7, mv({ spread: 0.2, riseSpread: 0.8 }), dm('roll', 1, { by: 'ring', w: 0.4 }), cl('solid', 1))),
      wash: L(0.6, mv({ spread: 0.3 }), dm('snare', 1, { floor: 0.2 }), cl('solid', 0)),
    },
    laser: [laser('sheet', 0.7, { rate: 0.25 })],
    strobe: hit('roll', 0.9, -1),
    strips: { arch: strip(SM.chase, 0.8, 1), halo: strip(SM.chase, 1, 1), wing: strip(SM.chase, 1, 2), riser: strip(SM.chase, 1, 2), runway: strip(SM.chase, 1, 2), bowl: strip(SM.chase, 0.8, 1) },
    screens: 'build',
    wrist: strip(WM.pulse, 0.9, 1),
    mood: mood({ clap: 0.55, bounce: 0.4, hands: 0.45, sway: 0.2, phone: 0.12 }),
    halo: halo([-3.5, -3.5, -3.5], [0.35, 0.35, 0.35], 0.03, 0.125, 5.5),
    facade: 0.7,
  });

const shutter: LookMaker = (_r, _e) =>
  look('Shutter', {
    g: {
      ladder: L(1, mv({ spread: 0.25, tilt: 0.1 }), dm('roll', 1, { by: 'row', w: 0.3 }), cl('solid', 3)),
      arch: L(0.5, mv({ spread: -0.4, tilt: -0.5, riseTilt: 0.6 }), dm('fill', 1, { by: 'abs' }), cl('heat', 0, 3)),
      riser: L(0.8, mv({ spread: 0.05, tilt: 0 }), dm('roll', 1, { w: 0.35 }), cl('solid', 0)),
      halo2: L(0.9, mv({ spread: 0.1, riseSpread: 0.9 }), dm('roll', 1, { by: 'ring', w: 0.25 }), cl('solid', 3)),
      halo1: L(0.9, mv({ spread: 0.1, riseSpread: 0.6 }), dm('roll', -1, { by: 'ring', w: 0.25 }), cl('solid', 0)),
      rim: L(0.6, mv({ tilt: 0.6, riseTilt: -0.5 }), dm('fill', 1, { by: 'n' }), cl('solid', 1)),
      follow: L(1, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    laser: [laser('burst', 0.7, { rate: 0.5, spread: 0.4 })],
    strobe: hit('roll', 1, -1),
    strips: { arch: strip(SM.blocks, 1, 1), halo: strip(SM.sparkle, 1.2, 1), wing: strip(SM.blocks, 1, 2), riser: strip(SM.blocks, 1, 2), runway: strip(SM.chase, 1, 2), bowl: strip(SM.sparkle, 1.1, 1) },
    screens: 'build',
    wrist: strip(WM.sparkle, 1.1, 1, 1.4),
    mood: mood({ clap: 0.8, bounce: 0.3, hands: 0.2, sway: 0.1 }),
    halo: halo([1, 0, -1], [0.5, 0.5, 0.5], 0.1, 0.25, 0),
    facade: 0.6,
  });

// ---------------------------------------------------------------- calm

const moonlight: LookMaker = (r, _e) =>
  look('Moonlight', {
    g: {
      spot: L(0.8, mv({ spread: 0.5, tilt: 0.15, sa: 0.12, sb: 0.12, rate: 0.03, ph: 0.4 }), dm('on'), cl('solid', 0), { gobo: r.pick([3, 9, 13, 14]), spin: 0.02, zoom: 1.2 }),
      wash: L(0.9, mv({ spread: 0.2, tilt: 0.0 }), dm('wave', 0.0625, { floor: 0.6 }), cl('grad', 0, 1)),
      sky: L(0.5, mv({ spread: 0.35, sa: 0.12, rate: 0.03, ph: 0.4 }), dm('wave', 0.0625, { floor: 0.4 }), cl('solid', 0)),
      halo2: L(0.5, mv({ spread: 0.05, sa: 0.12, rate: 0.03 }), dm('wave', 0.125, { by: 'ring', floor: 0.2 }), cl('solid', 3)),
      follow: L(0.9, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    strips: { arch: strip(SM.breathe, 0.35, 0.125), halo: strip(SM.flow, 0.5, 0.125), riser: strip(SM.breathe, 0.35, 0.125), runway: strip(SM.flow, 0.35, 0.125), bowl: strip(SM.flow, 0.4, 0.125) },
    screens: 'ambient',
    torch: 0.42,
    mood: mood({ wave: 0.45, sway: 0.9, bounce: 0.05, hands: 0.05, phone: 0.16 }),
    halo: HIGH,
    facade: 0.35,
  });

const haloSolo: LookMaker = (_r, _e) =>
  look('Halo', {
    g: {
      halo0: L(0.9, mv({ spread: -0.15, sa: 0.2, rate: 0.0625 }), dm('wave', 0.125, { by: 'ring', floor: 0.35 }), cl('solid', 3)),
      halo1: L(0.9, mv({ spread: 0.15, sa: 0.25, rate: 0.0625, quad: 0 }), dm('wave', 0.125, { by: 'ring', floor: 0.3, ph: 1 }), cl('solid', 0)),
      halo2: L(0.9, mv({ spread: 0.45, sa: 0.3, rate: 0.0625, quad: 0 }), dm('wave', 0.125, { by: 'ring', floor: 0.3, ph: 2 }), cl('solid', 1)),
      riser: L(0.35, mv({ spread: 0.9, tilt: 0.1 }), dm('on'), cl('solid', 0)),
      rim: L(0.3, mv({ tilt: 0.4, sb: 0.15, rate: 0.0625, ph: 2 }), dm('wave', 0.0625, { floor: 0.1 }), cl('solid', 1)),
      wash: L(0.6, mv(), dm('on'), cl('solid', 1)),
      follow: L(0.8, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    strips: { halo: strip(SM.flow, 1.1, 0.25), riser: strip(SM.breathe, 0.4, 0.125), runway: strip(SM.breathe, 0.4, 0.125), bowl: strip(SM.breathe, 0.35, 0.125) },
    screens: 'flow',
    wrist: strip(WM.rings, 0.7, 0.125, 1),
    mood: mood({ wave: 0.3, sway: 0.8, hands: 0.1, phone: 0.2 }),
    halo: halo([-5.5, -3, -0.5], [0.12, 0.2, 0.3], 0.14, 0.03, 0),
    facade: 0.4,
  });

const glitter: LookMaker = (_r, _e) =>
  look('Mirror ball', {
    g: {
      wash: L(0.7, mv({ spread: 0.2 }), dm('on'), cl('solid', 1)),
      riser: L(0.4, mv({ spread: 0.7, tilt: 0.05, sa: 0.1, rate: 0.03 }), dm('on'), cl('solid', 0)),
      halo0: L(0.5, mv({ focus: 1, at: 'ball' }), dm('on'), cl('solid', 3)),
      tower: L(0.4, mv({ focus: 1, at: 'ball' }), dm('on'), cl('solid', 3)),
      follow: L(0.8, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    ball: 1,
    strips: { arch: strip(SM.sparkle, 0.6, 0.5, 0.5, 3, 0), halo: strip(SM.sparkle, 0.6, 0.5, 0.6, 3, 0), riser: strip(SM.breathe, 0.35, 0.125), runway: strip(SM.sparkle, 0.5, 0.5, 0.6), bowl: strip(SM.sparkle, 0.6, 0.5, 0.5, 3, 0) },
    screens: 'organic',
    wrist: strip(WM.sparkle, 0.7, 0.5, 0.5, 3, 0),
    torch: 0.12,
    mood: mood({ wave: 0.35, sway: 0.9, phone: 0.24, hands: 0.08 }),
    halo: HIGH,
    facade: 0.4,
  });

const liquidSky: LookMaker = (_r, _e) =>
  look('Liquid sky', {
    g: {
      halo1: L(0.35, mv({ spread: 0.2, sa: 0.1, rate: 0.03 }), dm('on'), cl('solid', 0)),
      rim: L(0.4, mv({ tilt: 0.35, sb: 0.2, rate: 0.0625, ph: 3 }), dm('wave', 0.125, { floor: 0.05 }), cl('solid', 0)),
      wash: L(0.4, mv(), dm('on'), cl('solid', 0)),
      follow: L(0.6, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    laser: [laser('sheet', 1.2, { rate: 0.0625, spread: 1.2, c: 1 })],
    strips: { arch: strip(SM.breathe, 0.3, 0.125), halo: strip(SM.breathe, 0.5, 0.125), bowl: strip(SM.breathe, 0.3, 0.125) },
    screens: 'flow',
    wrist: strip(WM.rings, 0.5, 0.125, 0.6),
    torch: 0.05,
    mood: mood({ hands: 0.4, sway: 0.7, wave: 0.15, phone: 0.22 }),
    halo: FLAT,
    facade: 0.4,
  });

const aurora: LookMaker = (_r, _e) =>
  look('Aurora', {
    g: {
      rim: L(0.7, mv({ tilt: 0.55, sb: 0.3, rate: 0.0625, ph: 2.5, by: 'n' }), dm('wave', 0.0625, { floor: 0.25, ph: 3 }), cl('grad', 0, 1)),
      sky: L(0.6, mv({ spread: 0.3, sa: 0.2, rate: 0.03, ph: 0.7 }), dm('wave', 0.0625, { floor: 0.3 }), cl('grad', 0, 1)),
      floor: L(0.45, mv({ spread: 0.5, tilt: 0.05, sa: 0.12, rate: 0.03, ph: 0.6 }), dm('wave', 0.0625, { floor: 0.2, ph: 2 }), cl('grad', 1, 0)),
      wash: L(0.7, mv(), dm('wave', 0.0625, { floor: 0.5 }), cl('grad', 0, 1)),
      follow: L(0.8, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    strips: { arch: strip(SM.flow, 0.6, 0.0625, 0.5), halo: strip(SM.flow, 0.7, 0.0625, 0.6), wing: strip(SM.flow, 0.4, 0.125), riser: strip(SM.flow, 0.4, 0.125), runway: strip(SM.flow, 0.4, 0.125), bowl: strip(SM.flow, 0.7, 0.0625, 0.5) },
    screens: 'ambient',
    wrist: strip(WM.sweep, 0.9, 0.0625, 0.7),
    drones: 1,
    mood: mood({ wave: 0.55, sway: 0.9, phone: 0.18, hands: 0.08 }),
    halo: HIGH,
    facade: 0.5,
  });

// ---------------------------------------------------------------- grooves and verses

const pulseGroove: LookMaker = (_r, e) =>
  look('Pulse', {
    g: {
      ladder: L(0.8, mv({ spread: 0.5, tilt: 0.05, sb: 0.15, rate: 0.125, ph: 0.5 }), dm('kick', 1, { floor: 0.06, by: 'row' }), cl('solid', 0)),
      floor: L(0.7, mv({ spread: 0.55, tilt: 0.18, sa: 0.12, rate: 0.125 }), dm('alt', 0.5, { floor: 0.05 }), cl('solid', 1)),
      riser: L(0.7, mv({ spread: 0.8, tilt: 0.05 }), dm('on'), cl('solid', 0)),
      halo2: L(0.6, mv({ spread: 0.5, sa: 0.2, rate: 0.125 }), dm('chase', 0.5, { by: 'ring', w: 0.5 }), cl('solid', 1)),
      wash: L(0.6, mv(), dm('kick', 1, { floor: 0.35 }), cl('solid', 0)),
      follow: L(0.7, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
      ...(e > 0.55 ? { sky: L(0.6, mv({ spread: 0.35, sa: 0.12, rate: 0.0625 }), dm('on'), cl('solid', 1)) } : {}),
    },
    strips: { arch: strip(SM.chase, 0.6, 0.5), halo: strip(SM.chase, 0.7, 0.5), wing: strip(SM.vu, 0.7), riser: strip(SM.vu, 0.7), runway: strip(SM.chase, 0.6, 0.5), bowl: strip(SM.chase, 0.5, 0.25) },
    screens: 'groove',
    wrist: strip(WM.pulse, 0.5, 1),
    mood: mood({ bounce: 0.6, hands: 0.2, sway: 0.5, jump: 0.1 }),
    halo: FLAT,
    facade: 0.55,
  });

const columns: LookMaker = (_r, _e) =>
  look('Columns', {
    g: {
      riser: L(0.85, mv({ spread: 0.03, tilt: 0 }), dm('chase', 0.25, { w: 0.5, floor: 0.1 }), cl('solid', 0)),
      floor: L(0.6, mv({ spread: 0.03, tilt: 0.03 }), dm('thirds', 0.5, { floor: 0.03 }), cl('solid', 1)),
      runway: L(0.6, mv({ spread: 0.03, tilt: 0 }), dm('chase', 0.5, { w: 0.35, by: 'row' }), cl('solid', 3)),
      arch: L(0.5, mv({ spread: -0.4, tilt: -0.6 }), dm('alt', 0.25, { floor: 0.03 }), cl('solid', 0)),
      wash: L(0.6, mv(), dm('on'), cl('solid', 1)),
      follow: L(0.7, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    strips: { arch: strip(SM.solid, 0.35), halo: strip(SM.breathe, 0.5, 0.25), wing: strip(SM.chase, 0.6, 0.5), riser: strip(SM.chase, 0.6, 0.5), runway: strip(SM.chase, 0.6, 0.5), bowl: strip(SM.breathe, 0.4, 0.25) },
    screens: 'groove',
    mood: mood({ bounce: 0.5, sway: 0.6, hands: 0.14 }),
    halo: STACK,
    facade: 0.5,
  });

const spotDance: LookMaker = (r, _e) =>
  look('Spot dance', {
    g: {
      spot: L(1, mv({ spread: 0.55, tilt: 0.2, sa: 0.3, sb: 0.22, rate: 0.125, ph: 0.5 }), dm('on'), cl('alt', 0, 1), { gobo: r.pick([0, 5, 6, 7, 11]), spin: 0.12 }),
      riser: L(0.7, mv({ spread: 0.6, tilt: 0.1, sa: 0.15, rate: 0.125 }), dm('alt', 0.5, { floor: 0.1 }), cl('solid', 1)),
      tower: L(0.6, mv({ spread: -0.4, tilt: 0.5, sa: 0.3, rate: 0.125, mirror: true }), dm('on'), cl('solid', 0)),
      halo0: L(0.6, mv({ spread: 0.5, sa: 0.2, rate: 0.125 }), dm('alt', 1, { by: 'ring' }), cl('solid', 3)),
      wash: L(0.7, mv(), dm('kick', 1, { floor: 0.5 }), cl('solid', 0)),
      follow: L(0.8, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    strips: { arch: strip(SM.flow, 0.5, 0.25), halo: strip(SM.flow, 0.6, 0.25), wing: strip(SM.flow, 0.5, 0.25), riser: strip(SM.flow, 0.6, 0.25), runway: strip(SM.flow, 0.5, 0.25), bowl: strip(SM.flow, 0.4, 0.125) },
    screens: 'groove',
    mood: mood({ bounce: 0.5, sway: 0.6, hands: 0.18 }),
    halo: FLAT,
    facade: 0.5,
  });

const sideways: LookMaker = (_r, e) =>
  look('Cross light', {
    g: {
      tower: L(0.8, mv({ spread: -0.7, tilt: 0.4, sa: 0.18, rate: 0.0625, mirror: true }), dm('on'), cl('solid', 0)),
      delay: L(0.7, mv({ spread: -0.4, tilt: 0.3, sa: 0.2, rate: 0.0625, mirror: true }), dm('on'), cl('solid', 1)),
      ladder: L(0.65, mv({ spread: -0.4, tilt: 0.25, sa: 0.2, rate: 0.125, mirror: true }), dm('chase', 0.5, { w: 0.4, by: 'abs', floor: 0.04 }), cl('split', 0, 1)),
      roof: L(0.5, mv({ spread: 0.5, tilt: -0.1, sb: 0.1, rate: 0.0625 }), dm('on'), cl('solid', 3)),
      wash: L(0.6, mv(), dm('on'), cl('split', 0, 1)),
      rim: L(e > 0.5 ? 0.35 : 0, mv({ tilt: 0.3, sb: 0.15, rate: 0.0625, ph: 3 }), dm('thirds', 0.25), cl('solid', 1)),
      follow: L(0.7, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    strips: { arch: strip(SM.flow, 0.5, 0.125), halo: strip(SM.breathe, 0.5, 0.25), wing: strip(SM.flow, 0.6, 0.25), riser: strip(SM.breathe, 0.5, 0.25), runway: strip(SM.flow, 0.5, 0.25), bowl: strip(SM.flow, 0.45, 0.125) },
    screens: 'flow',
    mood: mood({ bounce: 0.45, sway: 0.7, hands: 0.16 }),
    halo: EYE,
    facade: 0.5,
  });

const chaser: LookMaker = (_r, _e) =>
  look('Chaser', {
    g: {
      arch: L(0.85, mv({ spread: -0.3, tilt: -0.25, sb: 0.12, rate: 0.125, ph: 1 }), dm('bounce', 0.25, { w: 0.22 }), cl('grad', 0, 1)),
      ladder: L(0.75, mv({ spread: 0.4, tilt: 0.1 }), dm('bounce', 0.5, { w: 0.22 }), cl('solid', 0)),
      halo1: L(0.7, mv({ spread: 0.35 }), dm('chase', 1, { by: 'ring', w: 0.3 }), cl('solid', 1)),
      floor: L(0.6, mv({ spread: 0.5, tilt: 0.2 }), dm('bounce', 0.25, { w: 0.25 }), cl('solid', 1)),
      wash: L(0.6, mv(), dm('kick', 1, { floor: 0.4 }), cl('solid', 0)),
      follow: L(0.7, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    strips: { arch: strip(SM.comet, 0.8, 0.25), halo: strip(SM.comet, 0.9, 0.5), wing: strip(SM.chase, 0.6, 1), riser: strip(SM.comet, 0.8, 0.5), runway: strip(SM.comet, 0.8, 0.5), bowl: strip(SM.comet, 0.7, 0.25) },
    screens: 'groove',
    wrist: strip(WM.rings, 0.45, 0.25, 1),
    mood: mood({ bounce: 0.6, sway: 0.5, hands: 0.2, jump: 0.08 }),
    halo: STACK,
    facade: 0.6,
  });

// ---------------------------------------------------------------- choruses

const anthem: LookMaker = (_r, e) =>
  look('Anthem', {
    g: {
      ladder: L(0.95, mv({ spread: 0.95, tilt: 0.22, sb: 0.1, rate: 0.0625, ph: 0.4 }), dm('on'), cl('alt', 0, 3)),
      arch: L(0.9, mv({ spread: 0.35, tilt: 0.0, sb: 0.16, rate: 0.125, ph: 1 }), dm('on'), cl('solid', 0)),
      floor: L(0.9, mv({ spread: 0.7, tilt: 0.25, sb: 0.14, rate: 0.125, ph: 0.5 }), dm('pulse', 0.5, { w: 0.7, floor: 0.5 }), cl('solid', 1)),
      riser: L(0.9, mv({ spread: 0.7, tilt: 0.1 }), dm('on'), cl('solid', 3)),
      sky: L(1, mv({ spread: 0.5, sa: 0.12, rate: 0.0625 }), dm('on'), cl('solid', 3)),
      ...on(HALOS, L(0.85, mv({ spread: 0.7, sa: 0.18, rate: 0.125 }), dm('on'), cl('rows', 0, 3))),
      rim: L(0.7, mv({ tilt: 0.1, sb: 0.2, rate: 0.125, ph: 3 }), dm('on'), cl('alt', 0, 1)),
      wash: L(1, mv({ spread: 0.4, tilt: 0.1 }), dm('on'), cl('solid', 0)),
      roof: L(0.7, mv({ spread: 0.5, tilt: 0.3, sb: 0.12, rate: 0.125 }), dm('on'), cl('solid', 3)),
      follow: L(0.9, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    laser: e > 0.85 ? [laser('fan', 0.7, { rate: 0.125 })] : [],
    strobe: hit('snare', 0.35, 0),
    blind: hit('down', 1),
    strips: { arch: strip(SM.flow, 0.9, 0.25), halo: strip(SM.flow, 1, 0.25), wing: strip(SM.flow, 0.8, 0.5), riser: strip(SM.vu, 0.9), runway: strip(SM.flow, 0.9, 0.5), frame: strip(SM.solid, 0.8), bowl: strip(SM.flow, 0.9, 0.25) },
    screens: 'groove',
    wrist: strip(WM.solid, 1),
    mood: mood({ hands: 0.62, bounce: 0.6, jump: 0.3, sway: 0.4, phone: 0.14 }),
    halo: EYE,
    facade: 0.85,
  });

const golden: LookMaker = (r, _e) =>
  look('Golden hour', {
    g: {
      floor: L(1, mv({ spread: 0.85, tilt: 0.4 }), dm('on'), cl('solid', 3)),
      riser: L(1, mv({ spread: 1.0, tilt: 0.25 }), dm('on'), cl('solid', 3)),
      ladder: L(0.9, mv({ spread: 1.1, tilt: 0.15 }), dm('kick', 1, { floor: 0.45 }), cl('solid', 0)),
      arch: L(0.8, mv({ spread: -0.2, tilt: -0.3, sb: 0.08, rate: 0.125 }), dm('on'), cl('solid', 1)),
      spot: L(0.9, mv({ spread: 0.7, tilt: 0.3, sb: 0.12, rate: 0.125, ph: 0.4 }), dm('on'), cl('solid', 3), { gobo: r.pick([1, 5, 11]), spin: 0.06 }),
      sky: L(0.9, mv({ spread: 0.55 }), dm('on'), cl('solid', 3)),
      wash: L(1, mv({ spread: 0.3 }), dm('on'), cl('solid', 0)),
      rim: L(0.6, mv({ tilt: 0.15 }), dm('on'), cl('solid', 0)),
      follow: L(0.9, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    strobe: hit('off'),
    blind: hit('kick', 0.7),
    strips: { arch: strip(SM.solid, 0.9), halo: strip(SM.solid, 1), wing: strip(SM.breathe, 0.8, 0.5), riser: strip(SM.solid, 0.9), runway: strip(SM.solid, 0.9), frame: strip(SM.solid, 0.8), bowl: strip(SM.breathe, 0.8, 0.25) },
    screens: 'retro',
    wrist: strip(WM.pulse, 1, 0.5),
    mood: mood({ hands: 0.7, bounce: 0.6, jump: 0.35, sway: 0.4, phone: 0.12 }),
    halo: FLAT,
    facade: 0.9,
  });

const bigWave: LookMaker = (_r, _e) =>
  look('Big wave', {
    g: {
      ladder: L(0.95, mv({ spread: 0.5, tilt: 0.15, sb: 0.45, rate: 0.25, ph: 1 }), dm('on'), cl('grad', 0, 1)),
      floor: L(0.95, mv({ spread: 0.3, tilt: 0.35, sb: 0.4, rate: 0.25, ph: 1 }), dm('on'), cl('grad', 1, 0)),
      arch: L(0.9, mv({ spread: -0.1, tilt: -0.15, sb: 0.35, rate: 0.25, ph: 1.4 }), dm('on'), cl('grad', 0, 1)),
      rim: L(0.8, mv({ tilt: 0.1, sb: 0.4, rate: 0.25, ph: 3, by: 'n' }), dm('on'), cl('grad', 1, 0)),
      sky: L(0.95, mv({ spread: 0.3, sb: 0.2, rate: 0.125, ph: 1 }), dm('on'), cl('solid', 3)),
      ...on(HALOS, L(0.9, mv({ spread: 0.7, sa: 0.4, rate: 0.25, ph: 2, by: 'ring' }), dm('on'), cl('rows', 0, 1))),
      wash: L(0.9, mv(), dm('on'), cl('grad', 0, 1)),
      follow: L(0.8, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    laser: [laser('wave', 0.7, { rate: 0.25 })],
    strobe: hit('snare', 0.3, 0),
    blind: hit('down', 0.8),
    strips: { arch: strip(SM.flow, 1, 0.5), halo: strip(SM.flow, 1.1, 0.5), wing: strip(SM.flow, 0.9, 0.5), riser: strip(SM.flow, 1, 0.5), runway: strip(SM.flow, 1, 0.5), frame: strip(SM.solid, 0.8), bowl: strip(SM.flow, 1, 0.5) },
    screens: 'flow',
    wrist: strip(WM.sweep, 1, 0.25, 1.4),
    mood: mood({ wave: 0.35, hands: 0.5, bounce: 0.5, jump: 0.2, sway: 0.6, phone: 0.12 }),
    halo: EYE,
    facade: 0.9,
  });

// ---------------------------------------------------------------- openings and endings

const searchlights: LookMaker = (_r, _e) =>
  look('Searchlights', {
    g: {
      sky: L(0.75, mv({ spread: 0.4, sa: 0.38, sb: 0.12, rate: 0.03, ph: 0.8, by: 'n' }), dm('on'), cl('solid', 3)),
      halo2: L(0.35, mv({ spread: 0.1, riseSpread: 0.5 }), dm('fill', 1, { by: 'ring' }), cl('solid', 0)),
      riser: L(0.4, mv({ spread: 0.8, tilt: 0.05 }), dm('on'), cl('solid', 0)),
      rim: L(0.35, mv({ tilt: 0.6, sb: 0.2, rate: 0.03, ph: 2 }), dm('wave', 0.0625, { floor: 0.05 }), cl('solid', 0)),
      wash: L(0.4, mv(), dm('on'), cl('solid', 0)),
    },
    strips: { arch: strip(SM.breathe, 0.3, 0.125), halo: strip(SM.breathe, 0.6, 0.125), riser: strip(SM.breathe, 0.3, 0.125), runway: strip(SM.chase, 0.4, 0.25), bowl: strip(SM.breathe, 0.35, 0.125) },
    screens: 'title',
    mood: mood({ sway: 0.5, hands: 0.24, phone: 0.3, clap: 0.1 }),
    halo: halo([-2, -1, 0], [0.3, 0.35, 0.4], 0.03, 0.03, 2),
    facade: 0.5,
  });

const reveal: LookMaker = (_r, _e) =>
  look('Reveal', {
    g: {
      riser: L(0.7, mv({ spread: 0.9, tilt: 0.05 }), dm('fill', 1, { by: 'abs' }), cl('solid', 0)),
      ladder: L(0.6, mv({ spread: 0.7, tilt: 0.05 }), dm('fill', 1, { by: 'row' }), cl('solid', 1)),
      floor: L(0.5, mv({ spread: 0.2, tilt: 0.1, riseSpread: 0.5 }), dm('chase', 0.25, { w: 0.3 }), cl('solid', 0)),
      sky: L(0.6, mv({ spread: 0.1, riseSpread: 0.4 }), dm('fill', 1, { by: 'abs' }), cl('solid', 3)),
      halo1: L(0.5, mv({ spread: 0.2 }), dm('chase', 0.5, { by: 'ring', w: 0.4 }), cl('solid', 3)),
      wash: L(0.4, mv(), dm('kick', 1, { floor: 0.3 }), cl('solid', 0)),
    },
    strips: { arch: strip(SM.comet, 0.7, 0.25), halo: strip(SM.comet, 0.8, 0.5), wing: strip(SM.chase, 0.5, 0.5), riser: strip(SM.comet, 0.6, 0.5), runway: strip(SM.comet, 0.7, 0.5), bowl: strip(SM.comet, 0.6, 0.25) },
    screens: 'title',
    mood: mood({ bounce: 0.35, sway: 0.5, hands: 0.25, phone: 0.24, clap: 0.18 }),
    halo: halo([-4.5, -3, -1.5], [0.2, 0.25, 0.3], 0.03, 0.03, 5),
    facade: 0.6,
  });

const farewell: LookMaker = (_r, _e) =>
  look('Farewell', {
    g: {
      sky: L(0.6, mv({ spread: 0.5, riseSpread: -0.4, sa: 0.08, rate: 0.03 }), dm('on'), cl('solid', 3)),
      ladder: L(0.45, mv({ spread: 0.8, tilt: 0.25, riseTilt: -0.7 }), dm('wave', 0.0625, { floor: 0.35 }), cl('solid', 0)),
      halo2: L(0.6, mv({ spread: 0.3, riseSpread: -0.3 }), dm('on'), cl('solid', 3)),
      riser: L(0.4, mv({ spread: 0.7 }), dm('on'), cl('solid', 1)),
      wash: L(0.7, mv(), dm('on'), cl('solid', 0)),
      follow: L(0.9, mv({ focus: 1 }), dm('on'), cl('solid', 3)),
    },
    strips: { arch: strip(SM.breathe, 0.5, 0.125), halo: strip(SM.breathe, 0.7, 0.125), riser: strip(SM.breathe, 0.4, 0.125), runway: strip(SM.breathe, 0.5, 0.125), bowl: strip(SM.breathe, 0.5, 0.125) },
    screens: 'title',
    torch: 0.35,
    wrist: strip(WM.rings, 0.5, 0.125),
    mood: mood({ wave: 0.4, clap: 0.3, sway: 0.7, hands: 0.2, phone: 0.2 }),
    halo: FLAT,
    facade: 0.5,
  });

/** What the stadium looks like when nothing is playing. */
export const PRESHOW: Look = look('Doors open', {
  g: {
    sky: L(0.5, mv({ spread: 0.4, sa: 0.2, sb: 0.08, rate: 0.03, ph: 0.6, by: 'n' }), dm('on'), cl('solid', 3)),
    riser: L(0.45, mv({ spread: 0.9, tilt: 0.1, sa: 0.06, rate: 0.03 }), dm('wave', 0.0625, { floor: 0.5 }), cl('grad', 0, 1)),
    ladder: L(0.35, mv({ spread: 0.85, tilt: 0.18, sb: 0.08, rate: 0.03, ph: 0.6 }), dm('wave', 0.0625, { floor: 0.35, by: 'abs', ph: 1 }), cl('grad', 0, 1)),
    halo2: L(0.45, mv({ spread: 0.35, sa: 0.15, rate: 0.03 }), dm('wave', 0.125, { by: 'ring', floor: 0.25 }), cl('solid', 1)),
    halo0: L(0.4, mv({ spread: 0.1 }), dm('on'), cl('solid', 3)),
    wash: L(0.7, mv(), dm('on'), cl('grad', 0, 1)),
    rim: L(0.22, mv({ tilt: 0.5, sb: 0.2, rate: 0.03, ph: 2 }), dm('wave', 0.0625, { floor: 0.2, ph: 2 }), cl('grad', 1, 0)),
  },
  strips: { arch: strip(SM.flow, 0.55, 0.0625, 0.5), halo: strip(SM.flow, 0.8, 0.125), wing: strip(SM.breathe, 0.35, 0.125), riser: strip(SM.flow, 0.5, 0.125), runway: strip(SM.flow, 0.5, 0.125), frame: strip(SM.solid, 0.4), bowl: strip(SM.flow, 0.55, 0.0625, 0.4) },
  screens: 'title',
  wrist: strip(WM.rings, 0.35, 0.0625, 0.7),
  torch: 0.03,
  mood: mood({ sway: 0.4, bounce: 0.06, hands: 0.05, phone: 0.1 }),
  halo: FLAT,
  facade: 0.6,
});

export const LOOKS = {
  peak: [supernova, sweepers, machine, vortex, pistons, crossfire, cathedral, equaliser],
  build: [converge, riseUp, shutter],
  calm: [moonlight, haloSolo, glitter, liquidSky, aurora],
  groove: [pulseGroove, columns, spotDance, sideways, chaser],
  chorus: [anthem, golden, bigWave, crossfire, cathedral, sweepers],
  intro: [searchlights, reveal],
  outro: [farewell],
} satisfies Record<string, LookMaker[]>;

/** Everything dark but the screens: for a bar of silence, or a single voice. Only used when somebody asks for it. */
const onlyScreens: LookMaker = (_r, _e) =>
  look('Only screens', {
    g: {},
    strips: { frame: strip(SM.solid, 0.12), riser: strip(SM.breathe, 0.12, 0.25) },
    screens: 'ambient',
    mood: mood({ sway: 0.2, phone: 0.12 }),
    facade: 0,
  });
export const SPECIAL: LookMaker[] = [onlyScreens];
/** Nobody has put any light on. */
export const DARK: Look = onlyScreens(null as unknown as Rng, 0);

/** Trim a look down to a lower budget, so the first chorus never empties the tank. */
export function hold(l: Look, share: number): Look {
  if (share >= 0.99) return l;
  const keep: GroupName[] = ['ladder', 'floor', 'halo2', 'halo1', 'riser', 'wash', 'follow', 'arch', 'spot', 'sky', 'halo0', 'roof', 'tower', 'rim', 'delay', 'runway'];
  const used = keep.filter((k) => l.g[k]);
  const n = Math.max(3, Math.ceil(used.length * share));
  const g: Look['g'] = {};
  for (const k of used.slice(0, n)) g[k] = l.g[k];
  return { ...l, g, laser: share > 0.7 ? l.laser : l.laser.slice(0, share > 0.5 ? 1 : 0) };
}

