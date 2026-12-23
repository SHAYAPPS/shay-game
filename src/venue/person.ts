import * as THREE from 'three';

/** Body parts, used by the vertex shader to bend the figure. */
const P = { torso: 0, head: 1, armL: 2, foreL: 3, armR: 4, foreR: 5, legs: 6 } as const;
/** Colour slots. */
const S = { skin: 0, top: 1, pants: 2, hair: 3, shoe: 4 } as const;

type Ring = [y: number, rx: number, rz: number, x?: number, z?: number];

class Builder {
  p: number[] = [];
  n: number[] = [];
  t: number[] = [];
  idx: number[] = [];

  loft(rings: Ring[], seg: number, part: number, slot: number, capTop = true, capBottom = false) {
    const base = this.p.length / 3;
    const k = rings.length;
    for (let j = 0; j < k; j++) {
      const [y, rx, rz, cx = 0, cz = 0] = rings[j];
      const a = rings[Math.max(0, j - 1)];
      const b = rings[Math.min(k - 1, j + 1)];
      const dy = b[0] - a[0] || 1e-3;
      const slope = (b[1] - a[1] + (b[2] - a[2])) / 2 / Math.abs(dy);
      for (let i = 0; i < seg; i++) {
        const an = ((i + 0.5) / seg) * Math.PI * 2;
        const cs = Math.cos(an), sn = Math.sin(an);
        this.p.push(cx + cs * rx, y, cz + sn * rz);
        const nx = cs / Math.max(rx, 0.01), nz = sn / Math.max(rz, 0.01);
        const l = Math.hypot(nx, nz);
        const ny = -slope * Math.sign(dy);
        const m = Math.hypot(1, ny);
        this.n.push(nx / l / m, ny / m, nz / l / m);
        this.t.push(part, slot);
      }
    }
    const up = rings[k - 1][0] > rings[0][0];
    for (let j = 0; j < k - 1; j++)
      for (let i = 0; i < seg; i++) {
        const i2 = (i + 1) % seg;
        const a = base + j * seg + i, b = base + j * seg + i2, c = a + seg, d = b + seg;
        if (up) this.idx.push(a, c, d, a, d, b);
        else this.idx.push(a, d, c, a, b, d);
      }
    const cap = (j: number, dir: number) => {
      const [y, rx, , cx = 0, cz = 0] = rings[j];
      const c = this.p.length / 3;
      this.p.push(cx, y + dir * rx * 0.35, cz);
      this.n.push(0, dir, 0);
      this.t.push(part, slot);
      for (let i = 0; i < seg; i++) {
        const a = base + j * seg + i, b = base + j * seg + ((i + 1) % seg);
        if (dir > 0) this.idx.push(c, b, a);
        else this.idx.push(c, a, b);
      }
    };
    if (capTop) cap(up ? k - 1 : 0, 1);
    if (capBottom) cap(up ? 0 : k - 1, -1);
  }

  ball(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, seg: number, rows: number, part: number, slot: number, from = -1, to = 1) {
    const rings: Ring[] = [];
    for (let j = 0; j <= rows; j++) {
      const v = from + ((to - from) * j) / rows;
      const a = (v * Math.PI) / 2;
      const c = Math.max(Math.cos(a), 0.04);
      rings.push([cy + Math.sin(a) * ry, rx * c, rz * c, cx, cz]);
    }
    this.loft(rings, seg, part, slot, true, true);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.t, 2));
    g.setIndex(this.idx);
    return g;
  }
}

/** A standing figure 1.75 m tall, facing +Z, arms at its sides. 0 = close-up, 3 = far away. */
export function buildPerson(lod: 0 | 1 | 2 | 3): THREE.BufferGeometry {
  const b = new Builder();
  if (lod === 0) {
    const s = 12;
    b.loft([[0.86, 0.15, 0.115], [0.96, 0.172, 0.125], [1.08, 0.15, 0.108], [1.2, 0.165, 0.115], [1.32, 0.19, 0.125], [1.4, 0.196, 0.112], [1.455, 0.15, 0.09], [1.49, 0.075, 0.07]], s, P.torso, S.top, true, true);
    b.loft([[1.46, 0.056, 0.058], [1.57, 0.05, 0.055, 0, 0.012]], 8, P.head, S.skin, false);
    b.ball(0, 1.652, 0.012, 0.076, 0.118, 0.094, 10, 7, P.head, S.skin);
    b.ball(0, 1.675, -0.012, 0.086, 0.118, 0.1, 10, 5, P.head, S.hair, -0.12, 1);
    b.loft([[1.55, 0.075, 0.05, 0, -0.045], [1.62, 0.082, 0.06, 0, -0.045], [1.7, 0.08, 0.06, 0, -0.04]], 8, P.head, S.hair, true, true);
    b.ball(0, 1.638, 0.104, 0.014, 0.022, 0.016, 6, 3, P.head, S.skin);
    for (const sd of [1, -1]) {
      const up = sd > 0 ? P.armL : P.armR;
      const fo = sd > 0 ? P.foreL : P.foreR;
      const x = sd * 0.205;
      b.ball(x * 0.95, 1.39, 0, 0.062, 0.06, 0.06, 8, 4, up, S.top);
      b.loft([[1.4, 0.055, 0.055, x], [1.26, 0.05, 0.05, x], [1.12, 0.041, 0.042, x]], 8, up, S.top, true, true);
      b.loft([[1.14, 0.04, 0.04, x], [1.05, 0.038, 0.038, x], [0.9, 0.027, 0.029, x]], 8, fo, S.skin, true, true);
      b.ball(x, 0.845, 0.004, 0.022, 0.05, 0.038, 8, 4, fo, S.skin);
      b.loft([[0.9, 0.092, 0.1, sd * 0.085], [0.7, 0.078, 0.085, sd * 0.092], [0.5, 0.056, 0.062, sd * 0.095], [0.36, 0.056, 0.062, sd * 0.096], [0.1, 0.038, 0.044, sd * 0.098]], 8, P.legs, S.pants, false, true);
      b.ball(sd * 0.1, 0.05, 0.05, 0.05, 0.055, 0.125, 8, 3, P.legs, S.shoe);
    }
  } else if (lod === 1) {
    b.loft([[0.45, 0.15, 0.1], [0.95, 0.165, 0.12], [1.1, 0.148, 0.105], [1.32, 0.19, 0.122], [1.42, 0.18, 0.1], [1.49, 0.07, 0.065]], 7, P.torso, S.top, true);
    b.ball(0, 1.645, 0.01, 0.078, 0.125, 0.094, 6, 4, P.head, S.skin);
    b.ball(0, 1.675, -0.014, 0.088, 0.118, 0.1, 6, 3, P.head, S.hair, -0.25, 1);
    for (const sd of [1, -1]) {
      const up = sd > 0 ? P.armL : P.armR;
      const fo = sd > 0 ? P.foreL : P.foreR;
      const x = sd * 0.205;
      b.loft([[1.44, 0.05, 0.05, x], [1.28, 0.052, 0.052, x], [1.11, 0.041, 0.042, x]], 5, up, S.top, true);
      b.loft([[1.14, 0.039, 0.039, x], [0.9, 0.028, 0.03, x], [0.79, 0.022, 0.036, x]], 5, fo, S.skin, false, true);
    }
  } else if (lod === 2) {
    b.loft([[0.6, 0.15, 0.1], [1.3, 0.19, 0.12], [1.47, 0.08, 0.07]], 5, P.torso, S.top, true);
    b.ball(0, 1.65, 0, 0.082, 0.13, 0.096, 4, 2, P.head, S.hair);
    for (const sd of [1, -1]) {
      const x = sd * 0.205;
      b.loft([[1.44, 0.05, 0.05, x], [1.12, 0.044, 0.044, x]], 3, sd > 0 ? P.armL : P.armR, S.top, false);
      b.loft([[1.14, 0.042, 0.042, x], [0.79, 0.03, 0.034, x]], 3, sd > 0 ? P.foreL : P.foreR, S.skin, false);
    }
  } else {
    b.loft([[0.7, 0.17, 0.11], [1.44, 0.16, 0.1]], 4, P.torso, S.top, true);
    b.ball(0, 1.65, 0, 0.088, 0.135, 0.1, 3, 2, P.head, S.hair);
    for (const sd of [1, -1]) {
      const x = sd * 0.205;
      const i = b.p.length / 3;
      const up = sd > 0 ? P.armL : P.armR;
      const fo = sd > 0 ? P.foreL : P.foreR;
      const v = (dx: number, y: number, part: number, slot: number) => {
        b.p.push(x + dx, y, 0);
        b.n.push(0, 0.3, 1);
        b.t.push(part, slot);
      };
      v(-0.055, 1.44, up, S.top); v(0.055, 1.44, up, S.top); v(0.05, 1.12, up, S.top); v(-0.05, 1.12, up, S.top);
      v(-0.05, 1.13, fo, S.skin); v(0.05, 1.13, fo, S.skin); v(0.036, 0.79, fo, S.skin); v(-0.036, 0.79, fo, S.skin);
      b.idx.push(i, i + 2, i + 1, i, i + 3, i + 2, i + 4, i + 6, i + 5, i + 4, i + 7, i + 6);
    }
  }
  return b.build();
}

/**
 * How a figure moves. Shared by the crowd at every distance, their phones and their wristbands,
 * so a light on a wrist stays on that wrist.
 *
 * R = four random numbers per person. moodA = sway, bounce, jump, hands. moodB = clap, wave, phone, energy.
 */
export const G_POSE = /* glsl */ `
uniform vec4 uMoodA; uniform vec4 uMoodB; uniform float uBeat; uniform float uTime;
struct Pose { float rL,sL,eL, rR,sR,eR, y, leanZ, leanX, nod, phone; };
vec3 rX(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(p.x, p.y*c-p.z*s, p.y*s+p.z*c); }
vec3 rY(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(p.x*c+p.z*s, p.y, -p.x*s+p.z*c); }
vec3 rZ(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(p.x*c-p.y*s, p.x*s+p.y*c, p.z); }
float onFor(float amount, float r){ return smoothstep(r-.05, r+.07, amount*1.1); }
Pose crowdPose(vec4 R){
  Pose q;
  float b = uBeat + (R.x-.5)*.17;
  float tap = .5+.5*cos(b*6.2831853);
  float e = uMoodB.w;
  float slow = sin(uTime*(.5+.5*R.z) + R.x*40.);
  q.rL = .10+.12*R.z; q.sL = .10+.06*R.w; q.eL = .25+.55*R.y;
  q.rR = .10+.12*R.w; q.sR = .10+.06*R.z; q.eR = .25+.55*R.x;
  q.y = 0.; q.leanZ = 0.; q.leanX = 0.; q.phone = 0.;
  q.nod = uMoodA.y*.16*tap*(.4+R.y);
  q.leanZ += uMoodA.x*(.035+.05*R.w)*sin(b*3.14159 + R.z*1.2) + slow*.012;
  q.y -= uMoodA.y*(.018+.04*R.z)*tap;

  float h = onFor(uMoodA.w, R.y);
  float both = step(.38, R.z);
  float up = 2.35+.6*R.w;
  float pump = mix(.35, 1., R.x);
  q.rR = mix(q.rR, up + .25*tap*pump, h); q.eR = mix(q.eR, 1.15 - (.95*tap)*pump + .15*slow, h); q.sR = mix(q.sR, .10+.28*R.x, h);
  q.rL = mix(q.rL, up + .22*tap*pump - .1, h*both); q.eL = mix(q.eL, 1.2 - .95*tap*pump, h*both); q.sL = mix(q.sL, .12+.28*R.y, h*both);

  float c = onFor(uMoodB.x, R.z*.95);
  float cl = pow(tap, 2.5);
  q.rL = mix(q.rL, 2.45, c); q.rR = mix(q.rR, 2.45, c);
  q.eL = mix(q.eL, .75, c); q.eR = mix(q.eR, .75, c);
  q.sL = mix(q.sL, mix(.42,-.17,cl), c); q.sR = mix(q.sR, mix(.42,-.17,cl), c);

  float w = onFor(uMoodB.y, R.x*.9);
  float sw = sin(uBeat*1.5707963 + (R.x-.5)*.5);
  q.rL = mix(q.rL, 2.95, w*both); q.rR = mix(q.rR, 2.95, w);
  q.eL = mix(q.eL, .22, w*both); q.eR = mix(q.eR, .22, w);
  q.sL = mix(q.sL, .12 + sw*.42, w*both); q.sR = mix(q.sR, .12 - sw*.42, w);
  q.leanZ += w*sw*-.075;

  float p = onFor(uMoodB.z, fract(R.w*7.31+R.y));
  q.phone = p;
  q.rR = mix(q.rR, 1.62+.22*R.x, p); q.eR = mix(q.eR, .95+.2*R.z, p); q.sR = mix(q.sR, -.22, p);
  q.rL = mix(q.rL, mix(.3,1.5,both), p*.8); q.eL = mix(q.eL, 1.1, p*.8); q.sL = mix(q.sL, -.2, p*.8);

  float j = onFor(uMoodA.z, R.w*.92)*(1.-.75*p);
  float f = fract(b+.02);
  q.y += j*(.13+.20*R.x)*(.65+.35*e)*4.*f*(1.-f);
  q.leanX += j*.05;
  return q;
}
/** Bend one vertex. part: 0 torso 1 head 2/3 left arm 4/5 right arm 6 legs. */
void bend(inout vec3 p, inout vec3 n, float part, Pose q){
  if(part > 1.5 && part < 5.5){
    float sd = part < 3.5 ? 1. : -1.;
    float r = sd > 0. ? q.rL : q.rR, s = sd > 0. ? q.sL : q.sR, e = sd > 0. ? q.eL : q.eR;
    vec3 S = vec3(sd*.205,1.40,0.);
    if((part > 2.5 && part < 3.5) || part > 4.5){ vec3 E = vec3(sd*.205,1.125,0.); p = rX(p-E,-e)+E; n = rX(n,-e); }
    p = rZ(rX(p-S,-r), sd*s*(r > 1.57 ? -1. : 1.)) + S; n = rZ(rX(n,-r), sd*s*(r > 1.57 ? -1. : 1.));
  } else if(part > .5 && part < 1.5){
    vec3 K = vec3(0.,1.49,0.); p = rX(p-K, q.nod)+K; n = rX(n, q.nod);
  }
  float k = smoothstep(.3,1.3,p.y);
  p = rZ(p, q.leanZ*k); p = rX(p, q.leanX*k);
  if(part < 5.5) p.y += q.y; else p.y += max(q.y, 0.);
}
/** World-space offset of the right hand. */
vec3 handOf(Pose q){ vec3 p = vec3(-.205,.80,0.), n = vec3(0.,1.,0.); bend(p, n, 5., q); return p; }
`;
