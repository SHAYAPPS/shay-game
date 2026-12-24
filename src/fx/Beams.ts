import * as THREE from 'three';
import { pick } from '../render/shared';
import { G_COMMON, G_DEPTH, G_HAZE } from '../render/glsl';

function unitCone(sides: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  const pos: number[] = [];
  const idx: number[] = [];
  for (let e = 0; e < 2; e++)
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pos.push(Math.cos(a), Math.sin(a), e);
    }
  pos.push(0, 0, 0, 0, 0, 1);
  const c0 = sides * 2;
  const c1 = c0 + 1;
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    idx.push(i, j, sides + j, i, sides + j, sides + i);
    idx.push(c0, j, i, c1, sides + i, sides + j);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

const VERT = /* glsl */ `
in vec3 iPos; in vec3 iDir; in vec3 iCol; in vec4 iPar; in vec4 iExt;
uniform float uPx; uniform vec3 uCam; uniform vec3 uCamFwd;
flat out vec3 fPos; flat out vec3 fDir; flat out vec3 fCol; flat out vec4 fPar; flat out vec4 fExt;
flat out vec3 fS; flat out vec3 fT;
out vec3 vW;
void main(){
  vec3 d = iDir;
  vec3 up = abs(d.y) < .95 ? vec3(0.,1.,0.) : vec3(1.,0.,0.);
  vec3 s = normalize(cross(up,d)); vec3 t = cross(d,s);
  float L = iPar.z;
  // Never let a beam get thinner than a pixel: widen it and let the energy spread out instead.
  float z0 = max(dot(iPos-uCam,uCamFwd), .5), z1 = max(dot(iPos+d*L-uCam,uCamFwd), .5);
  float R0 = max(iPar.x, uPx*z0), R1 = max(iPar.x + iPar.y*L, uPx*z1);
  float tn = max((R1-R0)/L, .0003);
  fPar = vec4(R0, tn, L, iPar.w);
  // A camera standing inside a cone would see nothing but its colour. Ease that light off instead.
  float a0 = R0/tn; vec3 q = uCam - iPos + d*a0; float hq = dot(q,d);
  float inside = (1.-smoothstep(.5,1.5,length(q-d*hq)/(tn*max(hq,.1))))*smoothstep(a0,a0+3.,hq)*(1.-smoothstep(a0+L*.7,a0+L,hq));
  // A narrow beam right beside the lens is out of focus and thin: softer edges, less solid.
  float hc = clamp(hq,a0,a0+L);
  float close = smoothstep(.014,.075,tn*hc/max(length(q-d*hc),.01))*(1.-smoothstep(.03,.09,tn));
  fPar.w = mix(fPar.w, max(fPar.w,1.5), close);
  fPos = iPos; fDir = d; fCol = iCol*(1.-.75*inside)*(1.-.5*close); fExt = iExt; fS = s; fT = t;
  float r = (R0 + tn*L*position.z)*1.09 + .01;
  vec3 w = iPos + d*(position.z*L) + (s*position.x + t*position.y)*r;
  vW = w;
  gl_Position = projectionMatrix*viewMatrix*vec4(w,1.);
}`;

/** Exact entry and exit of the view ray through a cone, clipped by the scene's depth. */
const CONE = /* glsl */ `
flat in vec3 fPos; flat in vec3 fDir; flat in vec3 fCol; flat in vec4 fPar; flat in vec4 fExt;
flat in vec3 fS; flat in vec3 fT;
in vec3 vW;
uniform vec3 uCam; uniform vec3 uCamFwd; uniform vec2 uVolScale; uniform float uTime;
out vec4 outColor;
struct Hit { float ta, tb, h, dv, ww, wv, vv; vec3 C, v, w, vp; };
bool cone(out Hit H){
  vec3 v = normalize(vW-uCam);
  float tn = fPar.y, h0 = fPar.x/tn, h1 = h0 + fPar.z;
  vec3 A = fPos - fDir*h0;
  vec3 ca = A - uCam; float dv = dot(fDir,v);
  float tc = clamp((dot(ca,v) - dv*dot(ca,fDir))/max(1.-dv*dv,1e-5), 0., 2500.);
  vec3 C = uCam + v*tc;
  vec3 co = C - A; float h = dot(co,fDir); vec3 w = co - fDir*h; vec3 vp = v - fDir*dv;
  float k = tn*tn, vv = dot(vp,vp), wv = dot(w,vp), ww = dot(w,w);
  float a = vv - k*dv*dv, b = wv - k*h*dv, c = ww - k*h*h;
  float disc = b*b - a*c; if(disc <= 0.) return false;
  float sq = sqrt(disc), ta, tb;
  if(a > 0.){ ta = (-b-sq)/a; tb = (-b+sq)/a; }
  else { a = min(a,-1e-9); float t1 = (-b+sq)/a, t2 = (-b-sq)/a; if(dv > 0.){ ta = t2; tb = 1e5; } else { ta = -1e5; tb = t1; } }
  float inv = 1./(abs(dv) < 1e-5 ? 1e-5 : dv);
  float p0 = (h0-h)*inv, p1 = (h1-h)*inv;
  ta = max(ta, min(p0,p1)); tb = min(tb, max(p0,p1));
  float zs = linDepth(texelFetch(tDepth, ivec2(gl_FragCoord.xy*uVolScale), 0).r);
  float ts = zs/max(dot(v,uCamFwd),1e-3);
  ta = max(ta, -tc); tb = min(tb, ts - tc);
  if(tb <= ta) return false;
  H.ta=ta; H.tb=tb; H.h=h; H.dv=dv; H.ww=ww; H.wv=wv; H.vv=vv; H.C=C; H.v=v; H.w=w; H.vp=vp;
  return true;
}`;

const FRAG = /* glsl */ `
precision highp float; precision highp sampler3D;
uniform float uWhite;
${G_COMMON}${G_DEPTH}${G_HAZE}${CONE}
void main(){
  Hit H; if(!cone(H)) discard;
  float tn = fPar.y;
  float ha = H.h + H.ta*H.dv, hb = H.h + H.tb*H.dv;
  float len = H.tb - H.ta;
  // Closed-form integral of inverse-square light along the chord.
  float I = len/max(ha*hb, 1e-6);
  float ts = clamp(-H.wv/max(H.vv,1e-6), H.ta, H.tb);
  float hm = H.h + ts*H.dv;
  float x2 = sat((H.ww + 2.*ts*H.wv + ts*ts*H.vv)/max(tn*tn*hm*hm,1e-8));
  float prof = pow(1.-x2, fPar.w)*(1.+fPar.w*.5);
  vec3 pm = H.C + H.v*mix(H.ta,H.tb,.5);
  float dens;
  if(len < 3.5) dens = hazeAt(pm);
  else {
    // Weight samples towards the lens, where most of the light is.
    float ia = 1./ha, ib = 1./hb;
    float s1 = 1./mix(ia,ib,.2), s2 = 1./mix(ia,ib,.5), s3 = 1./mix(ia,ib,.8);
    float dn = abs(H.dv) < 1e-3 ? 0. : 1./H.dv;
    vec3 q1 = dn == 0. ? H.C + H.v*mix(H.ta,H.tb,.2) : H.C + H.v*clamp((s1-H.h)*dn,H.ta,H.tb);
    vec3 q2 = dn == 0. ? pm : H.C + H.v*clamp((s2-H.h)*dn,H.ta,H.tb);
    vec3 q3 = dn == 0. ? H.C + H.v*mix(H.ta,H.tb,.8) : H.C + H.v*clamp((s3-H.h)*dn,H.ta,H.tb);
    dens = (hazeAt(q1)+hazeAt(q2)+hazeAt(q3))/3.;
  }
  dens = mix(uHaze*.75, dens, fExt.x);
  float along = hm - fPar.x/tn;
  float fade = exp(-along*fExt.y)*smoothstep(1.,.82,along/fPar.z);
  float cam = exp(-max(dot(pm-uCam,H.v),0.)*.0016);
  vec3 c = fCol*(I/(tn*tn*PI))*prof*dens*hazePhase(-H.dv)*fade*cam;
  // Near the lens the light is dense enough to burn towards white.
  float l = max(c.r,max(c.g,c.b));
  c = mix(c, vec3(l), uWhite*smoothstep(1.2,9.,l));
  outColor = vec4(min(c, vec3(60.)), 0.);
}`;

const FRAG_GOBO = /* glsl */ `
precision highp float; precision highp sampler3D;
uniform sampler2D uGobo;
${G_COMMON}${G_DEPTH}${G_HAZE}${CONE}
float gobo(vec2 q, float id, float lod){
  if(dot(q,q) > 1.) return 0.;
  vec2 cell = vec2(mod(id,4.), floor(id/4.));
  return textureLod(uGobo, (cell + clamp(q*.49+.5, .01, .99))*.25, lod).r;
}
void main(){
  Hit H; if(!cone(H)) discard;
  float tn = fPar.y;
  const int N = 14;
  float j = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
  float dt = (H.tb-H.ta)/float(N);
  float sum = 0.;
  float cr = cos(fExt.w), sr = sin(fExt.w);
  for(int i=0;i<N;i++){
    float t = H.ta + (float(i)+j)*dt;
    float h = H.h + t*H.dv; float R = tn*h;
    vec3 w = H.w + H.vp*t;
    vec2 q = vec2(dot(w,fS), dot(w,fT))/R;
    q = vec2(cr*q.x - sr*q.y, sr*q.x + cr*q.y);
    sum += gobo(q, fExt.z, 1.5)/(h*h);
  }
  float I = sum*dt;
  vec3 pm = H.C + H.v*mix(H.ta,H.tb,.5);
  float dens = mix(uHaze*.75, .5*(hazeAt(pm)+hazeAt(H.C+H.v*mix(H.ta,H.tb,.2))), fExt.x);
  float hm = H.h + mix(H.ta,H.tb,.5)*H.dv;
  float along = hm - fPar.x/tn;
  float fade = exp(-along*fExt.y)*smoothstep(1.,.82,along/fPar.z);
  vec3 c = fCol*(I/(tn*tn*PI))*dens*hazePhase(-H.dv)*fade;
  outColor = vec4(min(c, vec3(60.)), 0.);
}`;

export class Beams {
  readonly mesh: THREE.Mesh;
  count = 0;
  private readonly pos: Float32Array;
  private readonly dir: Float32Array;
  private readonly col: Float32Array;
  private readonly par: Float32Array;
  private readonly ext: Float32Array;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly attrs: THREE.InstancedBufferAttribute[] = [];

  /** `full` beams are drawn over the finished picture at full resolution, which keeps lasers razor sharp. */
  constructor(readonly cap: number, gobo: THREE.Texture | null = null, sides = 10, full = false) {
    this.geo = unitCone(sides);
    const add = (name: string, size: number) => {
      const arr = new Float32Array(cap * size);
      const at = new THREE.InstancedBufferAttribute(arr, size);
      at.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, at);
      this.attrs.push(at);
      return arr;
    };
    this.pos = add('iPos', 3);
    this.dir = add('iDir', 3);
    this.col = add('iCol', 3);
    this.par = add('iPar', 4);
    this.ext = add('iExt', 4);
    this.geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        ...pick('tDepth', 'uNearFar', 'uNoise3', 'uWind', 'uHaze', 'uAir', 'uCam', 'uCamFwd', 'uVolScale', 'uTime'),
        ...(full ? { uVolScale: { value: new THREE.Vector2(1, 1) } } : {}),
        uPx: { value: 0.001 },
        uWhite: { value: full ? 0.12 : 0.35 },
        ...(gobo ? { uGobo: { value: gobo } } : {}),
      },
      vertexShader: VERT,
      fragmentShader: gobo ? FRAG_GOBO : FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
  }

  setPixelSize(px: number) {
    this.mat.uniforms.uPx.value = px;
  }

  begin() {
    this.count = 0;
  }

  /**
   * @param flux   brightness already multiplied into the colour
   * @param r0     lens radius
   * @param tan    tangent of the half angle
   * @param soft   0 = hard edged beam, 2+ = soft wash
   * @param patchy how much the haze texture shows (0..1)
   * @param decay  extinction per metre
   */
  push(
    px: number, py: number, pz: number,
    dx: number, dy: number, dz: number,
    r: number, g: number, b: number,
    r0: number, tan: number, len: number, soft: number,
    patchy: number, decay: number, gobo = 0, rot = 0,
  ) {
    const i = this.count;
    if (i >= this.cap) return;
    const i3 = i * 3;
    const i4 = i * 4;
    this.pos[i3] = px; this.pos[i3 + 1] = py; this.pos[i3 + 2] = pz;
    this.dir[i3] = dx; this.dir[i3 + 1] = dy; this.dir[i3 + 2] = dz;
    this.col[i3] = r; this.col[i3 + 1] = g; this.col[i3 + 2] = b;
    this.par[i4] = r0; this.par[i4 + 1] = tan; this.par[i4 + 2] = len; this.par[i4 + 3] = soft;
    this.ext[i4] = patchy; this.ext[i4 + 1] = decay; this.ext[i4 + 2] = gobo; this.ext[i4 + 3] = rot;
    this.count++;
  }

  end() {
    this.geo.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const a of this.attrs) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
  }
}

/** 4 x 4 atlas of gobo patterns, drawn once on a canvas. */
export function makeGoboAtlas(): THREE.Texture {
  const S = 1024;
  const C = S / 4;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  const T = Math.PI * 2;
  const R = C * 0.49;
  const draw = (i: number, f: () => void) => {
    g.save();
    g.translate((i % 4) * C + C / 2, Math.floor(i / 4) * C + C / 2);
    g.beginPath();
    g.arc(0, 0, R, 0, T);
    g.clip();
    g.fillStyle = g.strokeStyle = '#fff';
    f();
    g.restore();
  };
  const dot = (x: number, y: number, r: number) => {
    g.beginPath();
    g.arc(x * R, y * R, r * R, 0, T);
    g.fill();
  };
  // 0 ring of dots, 1 spokes, 2 spiral, 3 shards, 4 bars, 5 star, 6 big dots, 7 triangles,
  // 8 concentric rings, 9 leaves, 10 honeycomb, 11 lines, 12 vortex, 13 stars, 14 cracks, 15 open
  draw(0, () => { for (let i = 0; i < 9; i++) dot(Math.cos((i / 9) * T) * 0.7, Math.sin((i / 9) * T) * 0.7, 0.13); dot(0, 0, 0.15); });
  draw(1, () => { for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, (i / 12) * T, ((i + 0.42) / 12) * T); g.fill(); } });
  draw(2, () => { g.lineWidth = R * 0.12; for (let k = 0; k < 4; k++) { g.beginPath(); for (let i = 0; i <= 40; i++) { const t = i / 40; const a = (k / 4) * T + t * 2.6; g.lineTo(Math.cos(a) * t * R, Math.sin(a) * t * R); } g.stroke(); } });
  draw(3, () => { for (let i = 0; i < 16; i++) { const a = i * 2.4, r = 0.25 + ((i * 0.37) % 0.6); g.save(); g.rotate(a); g.translate(r * R, 0); g.rotate(i * 1.7); g.beginPath(); g.moveTo(-0.14 * R, 0.1 * R); g.lineTo(0.17 * R, 0.02 * R); g.lineTo(-0.02 * R, -0.13 * R); g.fill(); g.restore(); } });
  draw(4, () => { for (let i = -3; i <= 3; i++) g.fillRect(i * 0.28 * R - 0.06 * R, -R, 0.12 * R, 2 * R); });
  draw(5, () => { g.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * T; const r = i % 2 ? 0.3 : 0.95; g.lineTo(Math.cos(a) * r * R, Math.sin(a) * r * R); } g.fill(); });
  draw(6, () => { for (let i = 0; i < 5; i++) dot(Math.cos((i / 5) * T) * 0.55, Math.sin((i / 5) * T) * 0.55, 0.22); });
  draw(7, () => { for (let i = 0; i < 6; i++) { g.save(); g.rotate((i / 6) * T); g.beginPath(); g.moveTo(0.3 * R, 0); g.lineTo(0.9 * R, 0.2 * R); g.lineTo(0.9 * R, -0.2 * R); g.fill(); g.restore(); } });
  draw(8, () => { g.lineWidth = R * 0.09; for (let i = 1; i < 5; i++) { g.beginPath(); g.arc(0, 0, R * i * 0.22, 0, T); g.stroke(); } });
  draw(9, () => { for (let i = 0; i < 22; i++) { const a = i * 2.39996, r = Math.sqrt(i / 22) * 0.9; g.save(); g.translate(Math.cos(a) * r * R, Math.sin(a) * r * R); g.rotate(a * 3); g.beginPath(); g.ellipse(0, 0, 0.15 * R, 0.06 * R, 0, 0, T); g.fill(); g.restore(); } });
  draw(10, () => { for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const px = (x + (y & 1 ? 0.5 : 0)) * 0.32, py = y * 0.28; g.beginPath(); for (let k = 0; k < 6; k++) { const a = ((k + 0.5) / 6) * T; g.lineTo((px + Math.cos(a) * 0.135) * R, (py + Math.sin(a) * 0.135) * R); } g.fill(); } });
  draw(11, () => { for (let i = 0; i < 24; i++) { g.save(); g.rotate((i / 24) * T); g.fillRect(0.35 * R, -0.018 * R, 0.6 * R, 0.036 * R); g.restore(); } dot(0, 0, 0.12); });
  draw(12, () => { for (let k = 0; k < 7; k++) { g.save(); g.rotate((k / 7) * T); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(0.5 * R, -0.35 * R, R, 0.1 * R); g.quadraticCurveTo(0.5 * R, 0.0 * R, 0, 0); g.fill(); g.restore(); } });
  draw(13, () => { for (let i = 0; i < 40; i++) { const a = i * 2.39996, r = Math.sqrt(i / 40) * 0.95; dot(Math.cos(a) * r, Math.sin(a) * r, 0.02 + (i % 4) * 0.014); } });
  draw(14, () => { g.lineWidth = R * 0.05; for (let i = 0; i < 9; i++) { g.beginPath(); let a = i * 2.2, x = 0, y = 0; g.moveTo(0, 0); for (let k = 0; k < 6; k++) { a += Math.sin(i * 7 + k * 3.1) * 0.8; x += Math.cos(a) * 0.2 * R; y += Math.sin(a) * 0.2 * R; g.lineTo(x, y); } g.stroke(); } });
  draw(15, () => dot(0, 0, 0.97));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.flipY = false;
  return t;
}
