import * as THREE from 'three';
import { ARCH, BSTAGE, CATWALK, DECK, DELAY, DJ, FOH, HALO, IMAG, LADDER, RISER1, RISER2, ROOF_TRUSS, SCREEN, WING } from './layout';
import { Geo, V3 } from './geo';
import { venueMaterial } from './material';
import { STRIP, StripBuilder } from './Strips';
import { G_LEDMASK, ledMaterial, ledPanel, mergePanels } from '../screens/surface';
import { U } from '../render/shared';
import type { RGB } from '../core/math';

const BLACK: RGB = [0.012, 0.012, 0.014];
const STEEL: RGB = [0.16, 0.165, 0.18];
const ALU: RGB = [0.3, 0.31, 0.33];
const DARK: RGB = [0.03, 0.031, 0.036];

export const archY = (x: number, top = ARCH.top, half = ARCH.half) =>
  top * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / half, 2.6)), 1 / 2.2);

export const ladderX = (k: number) => LADDER.x0 + k * LADDER.step;
export const ladderTop = (k: number) => (k < WING.count ? WING.tops[k] : 9.4) + 1.5;
export const ladderZ = (k: number) => WING.z0 + (k - 0.5) * WING.zStep + 0.5;

export interface HaloRing {
  group: THREE.Group;
  radius: number;
  /** Set by the show: height offset and tilt. */
  y: number;
  tilt: number;
  roll: number;
}

export class Stage {
  readonly group = new THREE.Group();
  readonly halos: HaloRing[] = [];

  constructor() {
    this.buildStructure();
    this.buildDeck();
    this.buildScreens();
    this.buildHalos();
  }

  private archPath(z: number, top: number, half: number): THREE.Vector3[] {
    const pts: THREE.Vector3[] = [];
    // Sample by angle so the steep feet get enough points.
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI;
      const c = Math.cos(a);
      const x = -Math.sign(c) * half * Math.pow(Math.abs(c), 2 / 2.6);
      pts.push(V3(x, archY(x, top, half), z));
    }
    return pts;
  }

  private buildStructure() {
    const g = new Geo();

    // Twin arches carrying the whole roof.
    const front = this.archPath(ARCH.frontZ, ARCH.top, ARCH.half);
    const back = this.archPath(ARCH.backZ, ARCH.top - 2, ARCH.half - 2);
    g.set(STEEL, 40, 0.5);
    g.truss(front, 1.7, 1.7, 0.075, 0.035);
    g.truss(back, 1.4, 1.7, 0.065, 0.032);
    for (const x of [-34, -25, -13, 0, 13, 25, 34])
      g.truss([V3(x, archY(x) - 0.4, ARCH.frontZ), V3(x * 0.96, archY(x * 0.96, ARCH.top - 2, ARCH.half - 2) - 0.4, ARCH.backZ)], 0.8, 1.4, 0.04, 0.02, false, V3(1, 0, 0));

    // Lighting trusses hung on chains.
    for (const z of ROOF_TRUSS.z) {
      const h = ROOF_TRUSS.half;
      g.set(ALU, 40, 0.5).truss([V3(-h, ROOF_TRUSS.y, z), V3(h, ROOF_TRUSS.y, z)], 0.62, 1.0, 0.032, 0.016);
      g.set(DARK, 20, 0.3);
      for (const x of [-18, -9, 9, 18]) g.bar(V3(x, ROOF_TRUSS.y + 0.3, z), V3(x, archY(x) - 1, z), 0.018, 3);
    }

    // Back wall frame and column frames.
    g.set(BLACK, 12, 0.1);
    const sw = SCREEN.halfW;
    g.box(0, (SCREEN.y0 + SCREEN.y1) / 2, SCREEN.z - 0.32, sw * 2 + 0.5, SCREEN.y1 - SCREEN.y0 + 0.5, 0.5);
    for (const s of [-1, 1])
      for (let i = 0; i < WING.count; i++) {
        const x = s * (WING.x0 + i * WING.step);
        const z = WING.z0 + i * WING.zStep;
        const h = WING.tops[i] - WING.y0;
        g.box(x, WING.y0 + h / 2, z - 0.28, WING.w + 0.24, h + 0.24, 0.42, -s * (0.05 + i * 0.05));
      }
    // Vertical light ladders between the columns.
    for (const s of [-1, 1])
      for (let k = 0; k < LADDER.count; k++) {
        const x = s * ladderX(k);
        const z = ladderZ(k);
        g.set(ALU, 40, 0.5).truss([V3(x, DECK.y, z), V3(x, ladderTop(k), z)], 0.46, 0.9, 0.028, 0.014, false, V3(1, 0, 0));
      }

    // Black drape masking the back of the stage.
    g.set([0.006, 0.006, 0.007], 4, 0.02);
    g.quad([-44, 0, -61.6], [44, 0, -61.6], [44, 9, -61.6], [-44, 9, -61.6]);

    // Side screen towers.
    for (const s of [-1, 1]) {
      const { x, y, z, w, h, yaw } = IMAG;
      const m = new THREE.Matrix4().makeRotationY(-s * yaw).setPosition(s * x, 0, z);
      g.transform(m);
      g.set(BLACK, 12, 0.1).box(0, y, -0.35, w + 0.4, h + 0.4, 0.5);
      g.set(STEEL, 40, 0.5);
      for (const sx of [-1, 1]) g.truss([V3((sx * w) / 2 + sx * 0.7, 0, -0.9), V3((sx * w) / 2 + sx * 0.7, y + h / 2 + 2.6, -0.9)], 0.9, 1.3, 0.045, 0.022, false, V3(1, 0, 0));
      g.truss([V3(-w / 2 - 1, y + h / 2 + 2.2, -0.9), V3(w / 2 + 1, y + h / 2 + 2.2, -0.9)], 0.9, 1.3, 0.045, 0.022);
      g.set(DARK, 14, 0.2);
      for (const sx of [-1, 1]) g.box((sx * w) / 2 + sx * 0.7, 0.6, -0.9, 2.6, 1.2, 2.6);
      g.transform(null);
    }

    // Line arrays: curved hangs of loudspeakers, plus out-fills.
    for (const s of [-1, 1]) {
      for (const [px, pz, n, top, yaw] of [[44.4, -38.6, 18, 25, 0.1], [46.8, -40.4, 12, 22, 0.8]] as const) {
        g.set(STEEL, 40, 0.5).truss([V3(s * px, 0, pz - 2.1), V3(s * px, top + 2.4, pz - 2.1)], 0.6, 1.1, 0.034, 0.018, false, V3(1, 0, 0));
        g.bar(V3(s * px, top + 2, pz - 2.1), V3(s * px, top + 0.7, pz), 0.05, 4);
        let y = top;
        let z = pz;
        let tilt = 0;
        for (let i = 0; i < n; i++) {
          tilt += 0.0035 + i * 0.0013;
          const m = new THREE.Matrix4()
            .makeRotationY(-s * yaw)
            .multiply(new THREE.Matrix4().makeRotationX(tilt))
            .setPosition(s * px, y, z);
          g.transform(m);
          g.set([0.02, 0.02, 0.022], 18, 0.35).box(0, 0, 0, 1.36, 0.37, 0.62);
          g.set([0.05, 0.05, 0.055], 30, 0.3).box(0, 0, 0.32, 1.24, 0.27, 0.03);
          y -= 0.41 * Math.cos(tilt);
          z -= 0.41 * Math.sin(tilt);
        }
        g.transform(null);
      }
    }

    // Subwoofers along the front of the stage.
    for (let x = -39; x <= 39.01; x += 1.5) {
      if (Math.abs(x) < CATWALK.half + 0.9) continue;
      g.set([0.016, 0.016, 0.018], 16, 0.25).box(x, 0.62, DECK.front + 1.2, 1.36, 1.2, 1.0);
      g.set([0.035, 0.035, 0.04], 30, 0.25).box(x, 0.62, DECK.front + 1.71, 1.2, 1.02, 0.03);
    }

    // Risers and the DJ booth.
    g.set(BLACK, 60, 0.5);
    g.box(0, (DECK.y + RISER1.y) / 2, (RISER1.z0 + RISER1.z1) / 2, RISER1.half * 2, RISER1.y - DECK.y, RISER1.z1 - RISER1.z0);
    g.box(0, (RISER1.y + RISER2.y) / 2, (RISER2.z0 + RISER2.z1) / 2, RISER2.half * 2, RISER2.y - RISER1.y, RISER2.z1 - RISER2.z0);
    g.set([0.02, 0.02, 0.024], 80, 0.7).box(0, DJ.y + 0.55, DJ.z + 1.5, 7.2, 1.1, 1.0);
    g.box(0, DJ.y + 1.12, DJ.z + 1.45, 7.4, 0.06, 1.2);
    // Decks, mixer and little lights on the booth.
    for (const [x, w] of [[-1.35, 0.42], [-0.86, 0.42], [0, 0.6], [0.86, 0.42], [1.35, 0.42]]) {
      g.set([0.03, 0.03, 0.035], 50, 0.6).box(x, DJ.y + 1.21, DJ.z + 1.35, w, 0.12, 0.44);
      g.set([0.25, 0.6, 1.0], 10, 0, 1.4).box(x, DJ.y + 1.3, DJ.z + 1.18, w * 0.7, 0.012, 0.06);
      g.set([1.0, 0.45, 0.1], 10, 0, 1.6).box(x - w * 0.2, DJ.y + 1.28, DJ.z + 1.5, 0.04, 0.012, 0.04);
    }
    for (const s of [-1, 1]) {
      g.set([0.02, 0.02, 0.022], 18, 0.35).box(s * 2.7, DJ.y + 1.55, DJ.z + 0.6, 0.62, 0.95, 0.5, s * 0.6);
      g.box(s * 13.5, RISER1.y + 0.85, -51, 1.3, 1.7, 1.1);
      g.box(s * 15.2, RISER1.y + 0.85, -51, 1.3, 1.7, 1.1);
    }

    // Runway and B-stage.
    g.set(BLACK, 60, 0.5);
    g.box(0, CATWALK.y / 2, (DECK.front + CATWALK.front) / 2, CATWALK.half * 2, CATWALK.y, CATWALK.front - DECK.front);
    g.cyl(BSTAGE.x, 0, BSTAGE.z, BSTAGE.r, BSTAGE.y - 0.01, 56);

    // Crowd barrier.
    g.set(ALU, 50, 0.6);
    const zb = DECK.front + 4;
    const rail = (x0: number, z0: number, x1: number, z1: number) => {
      g.bar(V3(x0, 1.15, z0), V3(x1, 1.15, z1), 0.03, 5);
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 1.1));
      for (let i = 0; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n;
        const z = z0 + ((z1 - z0) * i) / n;
        g.bar(V3(x, 0, z), V3(x, 1.15, z), 0.022, 3);
      }
      g.set([0.07, 0.07, 0.075], 20, 0.3).quad([x0, 0.1, z0], [x1, 0.1, z1], [x1, 0.95, z1], [x0, 0.95, z0]).set(ALU, 50, 0.6);
    };
    const cw = CATWALK.half + 1.6;
    rail(-46, zb, -cw, zb);
    rail(cw, zb, 46, zb);
    const zc = CATWALK.front + 0.4;
    rail(-cw, zc, -cw, zb);
    rail(cw, zb, cw, zc);
    const br = BSTAGE.r + 1.6;
    let prev: [number, number] | null = null;
    for (let i = 0; i <= 26; i++) {
      const a = -Math.PI / 2 + 0.66 + (i / 26) * (Math.PI * 2 - 1.32);
      const p: [number, number] = [BSTAGE.x + Math.cos(a) * br, BSTAGE.z + Math.sin(a) * br];
      if (prev) rail(prev[0], prev[1], p[0], p[1]);
      prev = p;
    }

    // Front of house: the tent where the show is mixed.
    const { x: fx, z: fz, w: fw, d: fd, h: fh } = FOH;
    g.set(DARK, 14, 0.2).box(fx, fh / 2, fz, fw, fh, fd);
    g.set(STEEL, 40, 0.5);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.truss([V3(fx + (sx * fw) / 2, fh, fz + (sz * fd) / 2), V3(fx + (sx * fw) / 2, 6.2, fz + (sz * fd) / 2)], 0.3, 0.7, 0.024, 0.012, false, V3(1, 0, 0));
    g.set([0.014, 0.014, 0.017], 10, 0.1).box(fx, 6.45, fz, fw + 1, 0.3, fd + 1);
    g.set([0.03, 0.03, 0.035], 30, 0.4);
    for (let i = -1; i <= 1; i++) {
      g.set([0.03, 0.03, 0.035], 30, 0.4).box(fx + i * 2.6, fh + 0.5, fz - 1.6, 2.1, 1.0, 0.9);
      g.set([0.2, 0.42, 0.7], 10, 0, 0.55).box(fx + i * 2.6, fh + 1.28, fz - 1.98, 1.2, 0.42, 0.03);
    }

    // Delay towers.
    for (const d of DELAY) {
      g.set(STEEL, 40, 0.5).truss([V3(d.x, 0, d.z), V3(d.x, 15.5, d.z)], 1.0, 1.3, 0.05, 0.024, false, V3(1, 0, 0));
      g.set(DARK, 14, 0.2).box(d.x, 0.5, d.z, 2.8, 1, 2.8);
      g.set([0.02, 0.02, 0.022], 18, 0.35);
      for (let i = 0; i < 9; i++) g.box(d.x, 14.2 - i * 0.34, d.z + 1.0 - i * i * 0.004, 1.1, 0.31, 0.55);
      g.set(ALU, 40, 0.5).truss([V3(d.x - 2.4, 15.9, d.z), V3(d.x + 2.4, 15.9, d.z)], 0.5, 0.8, 0.028, 0.014);
    }

    const mesh = new THREE.Mesh(g.build(), venueMaterial());
    mesh.frustumCulled = false;
    this.group.add(mesh);

    // Pixel tape outlining the structure.
    const s = new StripBuilder();
    const f2 = this.archPath(ARCH.frontZ, ARCH.top, ARCH.half);
    const inward = f2.map((_, i) => {
      const a = f2[Math.max(0, i - 1)], b = f2[Math.min(f2.length - 1, i + 1)];
      const t = b.clone().sub(a).normalize();
      return V3(t.y, -t.x, 0);
    });
    s.path(f2.map((p, i) => p.clone().addScaledVector(inward[i], 0.95).add(V3(0, 0, 0.86))), 0.26, STRIP.arch, (i) => inward[i]);
    s.path(f2.map((p, i) => p.clone().addScaledVector(inward[i], -0.95).add(V3(0, 0, 0.86))), 0.16, STRIP.arch, (i) => inward[i]);
    const X = V3(1, 0, 0);
    const Y = V3(0, 1, 0);
    const Z = V3(0, 0, 1);
    for (const sd of [-1, 1])
      for (let k = 0; k < LADDER.count; k++) {
        const x = sd * ladderX(k);
        const z = ladderZ(k) + 0.27;
        s.line(x - 0.3, DECK.y + 0.4, z, x - 0.3, ladderTop(k), z, 0.09, STRIP.wing, X);
        s.line(x + 0.3, DECK.y + 0.4, z, x + 0.3, ladderTop(k), z, 0.09, STRIP.wing, X);
      }
    s.line(-RISER1.half, RISER1.y - 0.16, RISER1.z1 + 0.03, RISER1.half, RISER1.y - 0.16, RISER1.z1 + 0.03, 0.2, STRIP.riser, Y);
    s.line(-RISER2.half, RISER2.y - 0.16, RISER2.z1 + 0.03, RISER2.half, RISER2.y - 0.16, RISER2.z1 + 0.03, 0.2, STRIP.riser, Y);
    s.line(-DECK.half, DECK.y - 0.14, DECK.front + 0.03, DECK.half, DECK.y - 0.14, DECK.front + 0.03, 0.2, STRIP.riser, Y);
    s.line(-DECK.half, DECK.y - 0.72, DECK.front + 0.03, DECK.half, DECK.y - 0.72, DECK.front + 0.03, 0.12, STRIP.riser, Y);
    for (const sd of [-1, 1]) {
      s.line(sd * (CATWALK.half + 0.02), CATWALK.y - 0.12, DECK.front, sd * (CATWALK.half + 0.02), CATWALK.y - 0.12, CATWALK.front - 0.6, 0.18, STRIP.runway, Y);
      s.line(sd * (CATWALK.half - 0.16), CATWALK.y + 0.012, DECK.front, sd * (CATWALK.half - 0.16), CATWALK.y + 0.012, CATWALK.front - 0.2, 0.12, STRIP.runway, X);
    }
    const ring: THREE.Vector3[] = [];
    const ringTop: THREE.Vector3[] = [];
    const rad: THREE.Vector3[] = [];
    for (let i = 0; i < 80; i++) {
      const a = (i / 80) * Math.PI * 2;
      ring.push(V3(BSTAGE.x + Math.cos(a) * (BSTAGE.r + 0.02), BSTAGE.y - 0.12, BSTAGE.z + Math.sin(a) * (BSTAGE.r + 0.02)));
      ringTop.push(V3(BSTAGE.x + Math.cos(a) * (BSTAGE.r - 0.2), BSTAGE.y + 0.012, BSTAGE.z + Math.sin(a) * (BSTAGE.r - 0.2)));
      rad.push(V3(Math.cos(a), 0, Math.sin(a)));
    }
    s.path(ring, 0.18, STRIP.runway, Y, true);
    s.path(ringTop, 0.14, STRIP.runway, (i) => rad[i], true);
    // Frames around the side screens.
    for (const sd of [-1, 1]) {
      const m = new THREE.Matrix4().makeRotationY(-sd * IMAG.yaw).setPosition(sd * IMAG.x, IMAG.y, IMAG.z + 0.02);
      const w = IMAG.w / 2 + 0.2;
      const h = IMAG.h / 2 + 0.2;
      const c = [V3(-w, -h, 0), V3(w, -h, 0), V3(w, h, 0), V3(-w, h, 0)].map((p) => p.applyMatrix4(m));
      const ax = X.clone().transformDirection(m);
      s.path([c[0], c[3]], 0.16, STRIP.frame, ax).path([c[1], c[2]], 0.16, STRIP.frame, ax).path([c[3], c[2]], 0.16, STRIP.frame, Y).path([c[0], c[1]], 0.16, STRIP.frame, Y);
    }
    // Outline of the main wall.
    const mw = SCREEN.halfW + 0.16;
    s.line(-mw, SCREEN.y0, SCREEN.z + 0.02, -mw, SCREEN.y1, SCREEN.z + 0.02, 0.14, STRIP.frame, X);
    s.line(mw, SCREEN.y0, SCREEN.z + 0.02, mw, SCREEN.y1, SCREEN.z + 0.02, 0.14, STRIP.frame, X);
    s.line(-mw, SCREEN.y1 + 0.14, SCREEN.z + 0.02, mw, SCREEN.y1 + 0.14, SCREEN.z + 0.02, 0.14, STRIP.frame, Y);
    for (const d of DELAY) for (const sx of [-1, 1]) s.line(d.x + sx * 0.52, 1.2, d.z + 0.52, d.x + sx * 0.52, 15, d.z + 0.52, 0.08, STRIP.frame, Z);
    this.group.add(s.build());
  }

  /** Polished black deck that mirrors the LED walls. */
  private buildDeck() {
    const g = new Geo().set([0.010, 0.010, 0.012], 90, 0.7);
    const { half, y, back, front } = DECK;
    g.quad([-half, y, front], [half, y, front], [half, y, back], [-half, y, back]);
    g.quad([-half, 0, front], [half, 0, front], [half, y, front], [-half, y, front]);
    g.quad([-half, 0, back], [-half, 0, front], [-half, y, front], [-half, y, back]);
    g.quad([half, 0, front], [half, 0, back], [half, y, back], [half, y, front]);
    const top = (x0: number, x1: number, z0: number, z1: number, yy: number) => g.quad([x0, yy, z1], [x1, yy, z1], [x1, yy, z0], [x0, yy, z0]);
    top(-RISER1.half, RISER1.half, RISER1.z0, RISER1.z1, RISER1.y + 0.004);
    top(-RISER2.half, RISER2.half, RISER2.z0, RISER2.z1, RISER2.y + 0.004);
    top(-CATWALK.half, CATWALK.half, DECK.front, CATWALK.front + 0.6, CATWALK.y + 0.004);
    const c = g.vert(BSTAGE.x, BSTAGE.y, BSTAGE.z, 0, 1, 0);
    const b = g.vertexCount;
    for (let i = 0; i <= 56; i++) {
      const a = (i / 56) * Math.PI * 2;
      g.vert(BSTAGE.x + Math.cos(a) * BSTAGE.r, BSTAGE.y, BSTAGE.z + Math.sin(a) * BSTAGE.r, 0, 1, 0);
    }
    for (let i = 0; i < 56; i++) g.tri(c, b + i + 1, b + i);
    const m = new THREE.Mesh(
      g.build(),
      venueMaterial({
        lightMap: true,
        uniforms: { uContent: U.uContent, uScreenGain: U.uScreenGain },
        fragmentHead: G_LEDMASK,
        fragmentBody: /* glsl */ `
          if(N.y > .5){
            vec2 tile = fract(vP.xz/vec2(2.44,1.22)); vec2 e = min(tile,1.-tile)*vec2(2.44,1.22);
            float line = smoothstep(.004,.014,min(e.x,e.y));
            alb *= .6 + .5*hash21(floor(vP.xz/vec2(2.44,1.22)));
            vec3 I = -V; float fres = .045 + .75*pow(1.-max(dot(N,V),0.),4.5);
            vec2 wob = (vec2(hash21(floor(vP.xz*3.)),hash21(floor(vP.zx*3.)))-.5)*.004;
            vec3 R = reflect(I, normalize(N + vec3(wob.x,0.,wob.y)));
            if(R.z < -1e-3){
              float t = (${(SCREEN.z + 0.1).toFixed(2)} - vP.z)/R.z; vec2 h = vP.xy + R.xy*t;
              float rough = clamp(t*.05,.15,5.);
              float lod = clamp(log2(1.+t*.55), 0., 6.);
              emi += contentAt(h, lod)*ledMask(h, rough)*fres*line;
            }
            sp *= .5 + .5*line;
          }`,
      }),
    );
    m.frustumCulled = false;
    this.group.add(m);
  }

  private buildScreens() {
    const content: THREE.BufferGeometry[] = [
      ledPanel(0, (SCREEN.y0 + SCREEN.y1) / 2, SCREEN.z, SCREEN.halfW * 2, SCREEN.y1 - SCREEN.y0, 0, 'world'),
      // The front of the booth is a screen too.
      ledPanel(0, DJ.y + 0.55, DJ.z + 2.03, 7.0, 0.98, 0, 'world'),
    ];
    for (const s of [-1, 1])
      for (let i = 0; i < WING.count; i++) {
        const h = WING.tops[i] - WING.y0;
        content.push(ledPanel(s * (WING.x0 + i * WING.step), WING.y0 + h / 2, WING.z0 + i * WING.zStep, WING.w, h, -s * (0.05 + i * 0.05), 'world'));
      }
    const a = new THREE.Mesh(mergePanels(content), ledMaterial('content'));
    a.frustumCulled = false;
    const b = new THREE.Mesh(
      mergePanels([-1, 1].map((s) => ledPanel(s * IMAG.x, IMAG.y, IMAG.z, IMAG.w, IMAG.h, -s * IMAG.yaw, 'local'))),
      ledMaterial('imag'),
    );
    b.frustumCulled = false;
    this.group.add(a, b);
  }

  /** Three motorised light rings that fly, tilt and spin above the stage. */
  private buildHalos() {
    HALO.r.forEach((r, k) => {
      const group = new THREE.Group();
      const g = new Geo().set(ALU, 40, 0.5);
      const pts: THREE.Vector3[] = [];
      const n = 48 + k * 16;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        pts.push(V3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      g.truss(pts, 0.46, 0.75, 0.026, 0.013, true, V3(0, 1, 0));
      group.add(new THREE.Mesh(g.build(), venueMaterial()));
      const s = new StripBuilder();
      const mk = (rr: number, y: number, w: number, dir: 'y' | 'r') => {
        const p: THREE.Vector3[] = [];
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          p.push(V3(Math.cos(a) * rr, y, Math.sin(a) * rr));
        }
        s.path(p, w, STRIP.halo, dir === 'y' ? V3(0, 1, 0) : (i) => V3(Math.cos((i / n) * Math.PI * 2), 0, Math.sin((i / n) * Math.PI * 2)), true);
      };
      mk(r + 0.3, 0, 0.24, 'y');
      mk(r - 0.3, 0, 0.24, 'y');
      mk(r, -0.3, 0.16, 'r');
      group.add(s.build());
      this.group.add(group);
      this.halos.push({ group, radius: r, y: 0, tilt: 0.42, roll: 0 });
    });
    this.updateHalos();
  }

  updateHalos() {
    for (const h of this.halos) {
      h.group.position.set(0, HALO.y + h.y, HALO.z);
      h.group.rotation.set(-h.tilt, 0, h.roll);
      h.group.updateMatrixWorld();
    }
  }
}
