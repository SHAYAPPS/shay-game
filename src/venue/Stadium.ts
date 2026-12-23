import * as THREE from 'three';
import { BOWL, bowlAt, bowlLength } from './layout';
import { Geo, V3 } from './geo';
import { venueMaterial } from './material';
import { STRIP, StripBuilder } from './Strips';
import { G_COMMON } from '../render/glsl';
import { pick } from '../render/shared';
import { Rng, type RGB } from '../core/math';

/** Bowl cross-sections are swept along the same horseshoe the seats sit on. */
const SEG = 132;

function sweep(d: number): { x: number; z: number; nx: number; nz: number }[] {
  const L = bowlLength(d);
  const straight = BOWL.zc - BOWL.zStart;
  const arc = L - 2 * straight;
  const out: { x: number; z: number; nx: number; nz: number }[] = [];
  const ns = 16;
  const na = SEG - 2 * ns;
  for (let i = 0; i <= SEG; i++) {
    const s = i < ns ? (i / ns) * straight : i <= ns + na ? straight + ((i - ns) / na) * arc : straight + arc + ((i - ns - na) / ns) * straight;
    out.push({ ...bowlAt(Math.min(s, L - 1e-3), d) });
  }
  return out;
}

export class Stadium {
  readonly group = new THREE.Group();
  readonly city: THREE.Mesh;
  readonly sky: THREE.Mesh;

  constructor() {
    this.build();
    this.buildGround();
    this.city = this.buildCity();
    this.sky = this.buildSky();
    this.group.add(this.city, this.sky);
  }

  private build() {
    const g = new Geo();
    const CONC: RGB = [0.10, 0.10, 0.108];
    const SEAT: RGB = [0.035, 0.045, 0.085];
    const WALL: RGB = [0.045, 0.047, 0.055];

    const band = (d0: number, y0: number, d1: number, y1: number, flip = false) => {
      const a = sweep(d0);
      const b = sweep(d1);
      for (let i = 0; i < SEG; i++) {
        const p0 = [a[i].x, y0, a[i].z];
        const p1 = [a[i + 1].x, y0, a[i + 1].z];
        const q0 = [b[i].x, y1, b[i].z];
        const q1 = [b[i + 1].x, y1, b[i + 1].z];
        if (flip) g.quad(p1, p0, q0, q1);
        else g.quad(p0, p1, q1, q0);
      }
    };

    // Stepped terraces.
    for (const t of [BOWL.t1, BOWL.t2, BOWL.t3]) {
      const dd = (t.d1 - t.d0) / t.rows;
      const dy = (t.y1 - t.y0) / t.rows;
      for (let r = 0; r < t.rows; r++) {
        const d = t.d0 + r * dd;
        const y = t.y0 + r * dy;
        g.set(SEAT, 12, 0.12);
        band(d, y, d + dd, y);
        g.set(CONC, 8, 0.06);
        band(d + dd, y, d + dd, y + dy);
      }
    }
    // Pitch-side wall and undersides.
    g.set(WALL, 12, 0.15);
    band(BOWL.t1.d0, 0, BOWL.t1.d0, BOWL.t1.y0 + 0.9);
    band(BOWL.t1.d1, BOWL.t1.y1, BOWL.t1.d1, 17.2);
    band(BOWL.t2.d0, 17.2, BOWL.t2.d0, 19.4);
    band(BOWL.t1.d1 + 0.4, 17.2, BOWL.t2.d0, 17.2, true);
    band(BOWL.t3.d0, 28.0, BOWL.t3.d0, 30.5);
    band(BOWL.t2.d1 + 3, 28.0, BOWL.t3.d0, 28.0, true);
    band(BOWL.t2.d1 + 0.2, 24.2, BOWL.t2.d1 + 0.2, 25.1);
    // Outer shell with ribs.
    g.set([0.055, 0.057, 0.066], 20, 0.2);
    band(61.5, 0, 62.4, 9, true);
    g.set([0.055, 0.057, 0.066], 20, 0.2, -2);
    band(62.4, 9, 65.5, 30, true);
    band(65.5, 30, 64.5, 53, true);
    g.set([0.055, 0.057, 0.066], 20, 0.2);
    band(BOWL.t3.d1, BOWL.t3.y1, 64.5, 53);

    // Roof canopy.
    const { roof } = BOWL;
    g.set([0.05, 0.052, 0.06], 16, 0.15, -1);
    band(roof.d0, roof.y0 + 0.5, roof.d1, roof.y1 + 0.5);
    g.set([0.05, 0.052, 0.058], 12, 0.12, -1);
    band(roof.d0, roof.y0 - 0.4, roof.d1, roof.y1 - 0.4, true);
    g.set([0.035, 0.036, 0.042], 12, 0.12);
    band(roof.d0, roof.y0 - 0.4, roof.d0, roof.y0 + 0.5);

    // Closed ends of the horseshoe.
    g.set(WALL, 10, 0.1);
    const z = BOWL.zStart;
    for (const s of [-1, 1]) {
      const X = (d: number) => s * (BOWL.A + d);
      const q = (a: number[], b: number[], c: number[], d: number[]) => (s < 0 ? g.quad(b, a, d, c) : g.quad(a, b, c, d));
      const t1 = BOWL.t1, t2 = BOWL.t2, t3 = BOWL.t3;
      const zz = z - 0.05;
      q([X(t1.d1), 0, zz], [X(t1.d0), 0, zz], [X(t1.d0), t1.y0 + 1, zz], [X(t1.d1), t1.y1 + 1, zz]);
      q([X(t2.d1), 17.2, zz], [X(t2.d0), 17.2, zz], [X(t2.d0), t2.y0 + 1, zz], [X(t2.d1), t2.y1 + 1, zz]);
      q([X(t3.d1), 28, zz], [X(t3.d0), 28, zz], [X(t3.d0), t3.y0 + 1, zz], [X(t3.d1), t3.y1 + 1, zz]);
      q([X(t3.d1 + 1), 0, zz], [X(t1.d1), 0, zz], [X(t1.d1), 28, zz], [X(t3.d1 + 1), 28, zz]);
    }

    // Roof structure: masts and radial trusses.
    g.set([0.12, 0.123, 0.135], 30, 0.4);
    const inner = sweep(roof.d0 + 0.6);
    const outer = sweep(roof.d1 - 1);
    for (let i = 0; i <= SEG; i += 6) {
      const a = inner[i];
      const b = outer[i];
      g.truss([V3(a.x, roof.y0 - 1.6, a.z), V3(b.x, roof.y1 - 1.8, b.z)], 1.6, 4.2, 0.09, 0.045);
    }
    g.truss(inner.map((p) => V3(p.x, roof.y0 - 1.4, p.z)), 1.5, 3.2, 0.09, 0.045);

    const mesh = new THREE.Mesh(
      g.build(),
      venueMaterial({
        lightMap: true,
        side: THREE.DoubleSide,
        uniforms: facade,
        fragmentHead: /* glsl */ `uniform vec3 uFacA; uniform vec3 uFacB; uniform vec4 uFac;
          float along(vec3 P){ const float R = 112.; float zc = ${BOWL.zc.toFixed(1)}; return P.z > zc ? atan(P.x, P.z-zc)*R : sign(P.x)*(1.5707963*R + zc - P.z); }`,
        fragmentBody: /* glsl */ `
          if(vM.z < -.5){
            emi = vec3(0.); float u = along(vP);
            if(vM.z < -1.5){
              // Cushioned outer skin, lit from inside like the big football grounds.
              vec2 p = vec2(u/7.6, (vP.y-9.)/7.3); vec2 q = vec2(p.x+p.y, p.x-p.y); vec2 id = floor(q); vec2 f = abs(fract(q)-.5)*2.;
              float edge = max(f.x,f.y); float cushion = (1.-smoothstep(.80,.97,edge))*(.55+.45*(1.-edge*edge));
              float r = hash21(id);
              float wave = .5+.5*sin(u*.045 - uBeat*uFac.y*6.2831853 + vP.y*.09);
              vec3 c = mix(uFacA, uFacB, smoothstep(.3,.7,wave));
              float k = mix(1., step(.55, fract(r*7.1 + uBeat*.5)), uFac.z);
              emi = c*cushion*uFac.x*k*(.75+.5*r);
              alb *= .5+.5*cushion;
            } else {
              // Stretched membrane roof, glowing with whatever is happening underneath.
              float d = length(vec2(vP.x, max(vP.z-${BOWL.zc.toFixed(1)},0.)));
              float t = clamp((d-${(BOWL.A + BOWL.roof.d0).toFixed(1)})/${(BOWL.roof.d1 - BOWL.roof.d0).toFixed(1)}, 0., 1.);
              vec2 g = vec2(u/9.2, t*5.); vec2 f = abs(fract(g)-.5)*2.;
              float frame = (1.-smoothstep(.88,.96,f.x))*(1.-smoothstep(.90,.98,f.y));
              float cushion = .5+.5*(1.-f.x*f.x)*(1.-f.y*f.y);
              vec3 glow = srcCol(5)*.55 + uSrcCol[7]*.20 + uSrcCol[6]*.02 + uFacA*uFac.x*.05;
              // Brightest at the lip, where the light escapes from the bowl.
              emi = glow*(.018+.62*exp(-t*3.6))*frame*cushion*(.6+.8*hash21(floor(g)+3.));
              alb *= .35+.65*frame;
            }
          }`,
      }),
    );
    mesh.frustumCulled = false;
    this.group.add(mesh);

    this.buildSuites();
    this.buildRibbons();
  }

  /** Lit hospitality boxes between the tiers: tiny warm windows that sell the scale. */
  private buildSuites() {
    const a = sweep(BOWL.t2.d1 + 0.6);
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let len = 0;
    a.forEach((p, i) => {
      if (i) len += Math.hypot(p.x - a[i - 1].x, p.z - a[i - 1].z);
      pos.push(p.x, 25.1, p.z, p.x, 27.9, p.z);
      uv.push(len, 0, len, 1);
      if (i) {
        const b = (i - 1) * 2;
        idx.push(b, b + 2, b + 3, b, b + 3, b + 1);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        side: THREE.DoubleSide,
        uniforms: { uHouse: houseLight },
        vertexShader: `out vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*viewMatrix*vec4(position,1.); }`,
        fragmentShader: /* glsl */ `
          precision highp float; ${G_COMMON} in vec2 vUv; uniform float uHouse; out vec4 o;
          void main(){
            float w = vUv.x/5.2; float id = floor(w); vec2 q = vec2(fract(w), vUv.y);
            float fr = step(.03,q.x)*step(q.x,.97)*step(.06,q.y)*step(q.y,.9);
            float mull = smoothstep(.008,.014,abs(fract(q.x*4.)-.5)-.46+.02);
            float r = hash11(id*1.7);
            vec3 warm = mix(vec3(1.,.62,.3), vec3(.75,.85,1.), step(.8,r));
            float lvl = (.02 + .16*r*r)*(.35+.65*uHouse);
            float people = step(q.y, .22 + .22*hash11(floor(vUv.x*1.6)+3.)*step(.35,hash11(floor(vUv.x*1.6))));
            vec3 c = warm*lvl*fr*(1.-.75*people)*(.5+.7*q.y);
            o = vec4(c + .004, 1.);
          }`,
      }),
    );
    m.frustumCulled = false;
    this.group.add(m);
  }

  private buildRibbons() {
    const s = new StripBuilder();
    const Y = V3(0, 1, 0);
    const ribbon = (d: number, y: number, h: number) => s.path(sweep(d).map((p) => V3(p.x, y, p.z)), h, STRIP.bowl, Y);
    ribbon(BOWL.t1.d0 - 0.06, 1.9, 0.8);
    ribbon(BOWL.t2.d0 - 0.06, 18.3, 1.15);
    ribbon(BOWL.t3.d0 - 0.06, 29.2, 1.15);
    ribbon(BOWL.roof.d0 - 0.05, BOWL.roof.y0 + 0.05, 0.35);
    this.group.add(s.build());
  }

  private buildGround() {
    const g = new Geo().set([0.028, 0.029, 0.032], 14, 0.12);
    const y = -0.02;
    g.quad([-1800, y, 1800], [1800, y, 1800], [1800, y, -1800], [-1800, y, -1800]);
    const m = new THREE.Mesh(
      g.build(),
      venueMaterial({
        fragmentBody: /* glsl */ `
          vec2 uvL = (vP.xz - uLmRect.xy)*uLmRect.zw;
          bool inside = all(greaterThan(uvL, vec2(0.))) && all(lessThan(uvL, vec2(1.)));
          vec3 lm = inside ? fromAbove(vP) : vec3(0.);
          // Floor panels laid over the grass.
          vec2 t = vP.xz/vec2(1.2,2.4); vec2 q = fract(t); float ln = smoothstep(.0,.03,min(min(q.x,1.-q.x),min(q.y,1.-q.y)*2.));
          float dist = length(uCam - vP);
          alb *= mix(1., (.75+.5*hash21(floor(t)))*(.6+.4*ln), smoothstep(90.,30.,dist));
          emi += alb*lm;
          float far = length(vP.xz);
          // Streets, car parks and street lights beyond the walls.
          if(far > 150.){
            vec2 r = vP.xz/62.; vec2 rf = abs(fract(r)-.5);
            float road = smoothstep(.452,.462,max(rf.x,rf.y));
            alb *= mix(1.,.6,road);
            vec2 lp = fract(vP.xz/vec2(20.67))-.5; float lampR = dot(lp,lp);
            float edge = smoothstep(.40,.452,max(rf.x,rf.y));
            emi += vec3(1.,.60,.27)*edge*(exp(-lampR*26.)*.055 + exp(-lampR*900.)*1.6)*exp(-far*.0011)*smoothstep(150.,190.,far);
            // Traffic: white one way, red the other.
            bool ns = rf.x > rf.y; float lane = ns ? fract(r.x)-.5 : fract(r.y)-.5; float al = ns ? vP.z : vP.x; float side = sign(lane);
            float car = fract(al/27. + side*uTime*.35 + hash11(floor(ns ? r.x : r.y))*7.);
            float on = step(.46,abs(lane))*step(abs(lane),.482)*step(.35,hash21(vec2(floor(al/27. + side*uTime*.35 + hash11(floor(ns ? r.x : r.y))*7.), side)));
            emi += (side > 0. ? vec3(1.,.95,.85) : vec3(1.,.06,.03))*on*exp(-pow((car-.5)*17.,2.))*.5*exp(-far*.0012);
          }`,
      }),
    );
    m.frustumCulled = false;
    this.group.add(m);
  }

  private buildCity(): THREE.Mesh {
    const rng = new Rng(77);
    const base = new THREE.BoxGeometry(1, 1, 1);
    base.translate(0, 0.5, 0);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('normal', base.attributes.normal);
    const pos: number[] = [];
    const size: number[] = [];
    for (let i = 0; i < 2100; i++) {
      const a = rng.next() * Math.PI * 2;
      const r = 250 + Math.pow(rng.next(), 0.8) * 1350;
      let x = Math.cos(a) * r;
      let z = Math.sin(a) * r;
      x = Math.round(x / 62) * 62 + rng.range(-17, 17);
      z = Math.round(z / 62) * 62 + rng.range(-17, 17);
      if (Math.hypot(x, z) < 235) continue;
      // Downtown sits behind the stage, so the skyline frames the show.
      const down = Math.exp(-(Math.pow((x + 120) / 420, 2) + Math.pow((z + 900) / 330, 2)));
      const h = rng.range(9, 26) + down * Math.pow(rng.next(), 1.6) * 250;
      pos.push(x, z, rng.next());
      size.push(rng.range(14, 26), h, rng.range(14, 26));
    }
    g.setAttribute('iP', new THREE.InstancedBufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('iS', new THREE.InstancedBufferAttribute(new Float32Array(size), 3));
    g.instanceCount = pos.length / 3;
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...pick('uCam', 'uTime') },
        vertexShader: /* glsl */ `
          in vec3 iP; in vec3 iS; out vec3 vL; out vec3 vN; flat out vec3 vI; flat out vec3 vS; out vec3 vP;
          void main(){ vec3 p = position*iS + vec3(iP.x,0.,iP.y); vP = p; vL = position*iS; vN = normal; vI = iP; vS = iS; gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`,
        fragmentShader: /* glsl */ `
          precision highp float; ${G_COMMON}
          in vec3 vL; in vec3 vN; flat in vec3 vI; flat in vec3 vS; in vec3 vP; uniform vec3 uCam; uniform float uTime; out vec4 o;
          void main(){
            float u = abs(vN.x) > .5 ? vL.z : vL.x; vec2 w = vec2(u, vL.y)/vec2(2.7,3.3);
            vec2 id = floor(w), q = fract(w);
            float fw = max(fwidth(w.x),fwidth(w.y));
            float r = hash21(id + vI.z*91.7 + vN.x*13.);
            float lit = step(.62 + .22*vI.z, r);
            float win = step(.18,q.x)*step(q.x,.82)*step(.25,q.y)*step(q.y,.8);
            win = mix(win, .36, smoothstep(.35,.9,fw)); lit = mix(lit, .28, smoothstep(.6,1.6,fw));
            vec3 tint = mix(vec3(1.,.66,.34), vec3(.7,.86,1.), step(.72, hash21(id*1.3+5.)));
            vec3 c = vec3(.004,.005,.008);
            if(vN.y < .5) c += tint*lit*win*(.10+.32*r*r);
            // Warning lights on the tall ones.
            if(vS.y > 120. && vN.y > .5) c += vec3(1.,.05,.03)*(.5+.5*sin(uTime*2.+vI.z*20.))*.7;
            float d = length(vP-uCam); float f = exp(-d*.00085);
            c = mix(vec3(.0075,.0085,.014), c, f);
            o = vec4(c, 1.);
          }`,
      }),
    );
    m.frustumCulled = false;
    return m;
  }

  private buildSky(): THREE.Mesh {
    const g = new THREE.SphereGeometry(1700, 48, 24);
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { ...pick('uCam', 'uTime', 'uNoise3', 'uSrcCol', 'uSrcPos', 'uScreenAvg'), uSkyGlow: skyGlow },
        vertexShader: `out vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix*viewMatrix*vec4(position + vec3(cameraPosition.x,0.,cameraPosition.z), 1.); gl_Position = p; }`,
        fragmentShader: /* glsl */ `
          precision highp float; precision highp sampler3D; ${G_COMMON}
          in vec3 vD; uniform vec3 uCam; uniform float uTime; uniform sampler3D uNoise3; uniform vec3 uSkyGlow; out vec4 o;
          void main(){
            vec3 d = normalize(vD); float h = max(d.y, 0.);
            vec3 c = mix(vec3(.0125,.0120,.0185), vec3(.0016,.0022,.0058), pow(h,.42));
            c += vec3(.030,.0165,.0085)*exp(-h*9.);
            // Stars, hidden by the glow near the horizon.
            vec3 q = d*210.; vec3 id = floor(q); vec3 f = fract(q)-.5;
            float r = hash21(id.xy + id.z*37.7);
            float s = step(.985,r)*exp(-dot(f,f)*38.)*smoothstep(.08,.5,h);
            c += s*mix(vec3(.7,.82,1.),vec3(1.,.86,.7),fract(r*91.))*(.25+.9*fract(r*517.))*.55;
            // Thin cloud deck catching light from the show below.
            if(d.y > .02){
              vec3 p = uCam + d*((640.-uCam.y)/d.y);
              float n = texture(uNoise3, vec3(p.xz*.00052, .2) + vec3(uTime*.0011,0.,0.)).r*.6 + texture(uNoise3, vec3(p.xz*.0021, .7) + vec3(uTime*.0016,0.,0.)).r*.4;
              float cl = smoothstep(.47,.74,n)*smoothstep(.02,.3,d.y);
              float near = exp(-dot(p.xz - vec2(0.,-40.), p.xz - vec2(0.,-40.))/(520.*520.));
              c = mix(c, c*.75 + vec3(.0085,.0078,.0092), cl*.8);
              c += uSkyGlow*cl*near*.35;
            }
            o = vec4(c, 1.);
          }`,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = -10;
    return m;
  }
}

/** The glowing outer skin. uFac = level, speed, sparkle, unused. */
export const facade = {
  uFacA: { value: new THREE.Vector3(0.05, 0.25, 1) },
  uFacB: { value: new THREE.Vector3(1, 0.05, 0.35) },
  uFac: { value: new THREE.Vector4(0.5, 0.125, 0, 0) },
};

/** Stadium house lights, 1 before the show and near 0 during it. */
export const houseLight = { value: 1 };
export const skyGlow = { value: new THREE.Vector3() };
