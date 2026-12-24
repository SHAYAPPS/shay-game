import * as THREE from 'three';
import { U, pick } from './shared';
import { G_COMMON, G_DEPTH, G_HAZE, G_LIGHT, V_FULLSCREEN } from './glsl';

export interface PipelineQuality {
  /** Hardware multisampling for the main picture. */
  samples: number;
  /** Beams, smoke and fire render at 1 / volDiv resolution. */
  volDiv: number;
  bloomLevels: number;
}

const rt = (opts: Partial<THREE.RenderTargetOptions> = {}) =>
  new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    generateMipmaps: false,
    ...opts,
  });

const pass = (frag: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: V_FULLSCREEN,
    fragmentShader: 'precision highp float; precision highp sampler3D;\n' + frag,
    depthTest: false,
    depthWrite: false,
    ...extra,
  });

/** Light scattered by the haze around every big source (exact integral per pixel). */
export function makeAirlight(): THREE.Mesh {
  const m = pass(
    /* glsl */ `
    ${G_COMMON}${G_DEPTH}${G_HAZE}${G_LIGHT}
    in vec2 vUv; out vec4 o;
    uniform vec3 uCam; uniform vec3 uCamFwd; uniform mat4 uInvVP; uniform vec2 uVolScale; uniform float uFog;
    void main(){
      vec4 f = uInvVP*vec4(vUv*2.-1., 1., 1.); vec3 v = normalize(f.xyz/f.w - uCam);
      float zs = linDepth(texelFetch(tDepth, ivec2(gl_FragCoord.xy*uVolScale), 0).r);
      float T = min(zs/max(dot(v,uCamFwd),1e-3), 420.);
      vec3 sum = vec3(0.);
      for(int i=0;i<NS;i++){
        vec3 so = uSrcPos[i].xyz - uCam; float r = uSrcPos[i].w;
        float b = dot(so,v); float D = sqrt(max(dot(so,so) - b*b, 0.) + r*r);
        float I = (atan((T-b)/D) + atan(b/D))/D;
        // The LED walls throw light forwards only.
        if(i < 5) I *= smoothstep(-.35,.5, (uCam.z + v.z*clamp(b,0.,T) - uSrcPos[i].z)/r*.5 + .3);
        sum += srcCol(i)*I*r*(i == 5 ? .25 : i == 6 ? .45 : i == 8 ? .14 : 1.);
      }
      float n = hazeNoise(uCam + v*min(T*.5, 34.))*.5 + hazeNoise(uCam + v*min(T*.8, 78.))*.5;
      float t2 = smoothstep(.25,.75,n);
      // Distance haze lifts the far stands off black.
      o = vec4(sum*uFog*uHaze*(.45 + 1.1*t2), 1.-exp(-T*.0011*uAir.w*uHaze));
      o.rgb += vec3(.0022,.0026,.0042)*o.a;
      o.a *= .55;
    }`,
    {
      ...pick('tDepth', 'uNearFar', 'uNoise3', 'uWind', 'uHaze', 'uAir', 'uLightMap', 'uLmRect', 'uScreenAvg', 'uSrcPos', 'uSrcCol', 'uAmbient', 'uCam', 'uCamFwd', 'uVolScale'),
      uInvVP: { value: new THREE.Matrix4() },
      uFog: { value: 0.011 },
    },
    { blending: THREE.NoBlending },
  );
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

export class Pipeline {
  readonly sceneRT: THREE.WebGLRenderTarget;
  private readonly volRT: THREE.WebGLRenderTarget;
  private readonly hdrRT: THREE.WebGLRenderTarget;
  private readonly down: THREE.WebGLRenderTarget[] = [];
  private readonly up: THREE.WebGLRenderTarget[] = [];
  private adapt = [rt(), rt()];
  private q: PipelineQuality = { samples: 4, volDiv: 2, bloomLevels: 7 };
  private readonly quad: THREE.Mesh;
  private readonly fsScene = new THREE.Scene();
  private readonly fsCam = new THREE.Camera();
  private readonly mComposite: THREE.ShaderMaterial;
  private readonly mDown: THREE.ShaderMaterial;
  private readonly mUp: THREE.ShaderMaterial;
  private readonly mAdapt: THREE.ShaderMaterial;
  private readonly mFinal: THREE.ShaderMaterial;
  readonly airlight = makeAirlight();
  private readonly vp = new THREE.Matrix4();
  w = 4;
  h = 4;
  /** Where the final image goes; null is the canvas. */
  output: THREE.WebGLRenderTarget | null = null;
  exposure = 1;
  bloom = 1;
  grain = 1;
  /** Extra white-out from strobes and pyro, 0..1. */
  flash = 0;
  autoExposure = true;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    depth.format = THREE.DepthFormat;
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.sceneRT = rt({ depthBuffer: true, samples: 4 });
    this.sceneRT.depthTexture = depth;
    U.tDepth.value = depth;
    this.volRT = rt();
    this.hdrRT = rt();

    this.mComposite = pass(
      /* glsl */ `
      ${G_COMMON}${G_DEPTH}
      in vec2 vUv; out vec4 o;
      uniform sampler2D tScene; uniform sampler2D tVol; uniform vec2 uVolRes; uniform vec2 uVolScale;
      vec4 volume(vec2 uv, float D){
        vec2 p = uv*uVolRes - .5; ivec2 b = ivec2(floor(p)); vec2 f = p - vec2(b);
        ivec2 mx = ivec2(uVolRes) - 1;
        vec4 acc = vec4(0.); float ws = 0.;
        for(int i=0;i<4;i++){
          ivec2 k = ivec2(i&1, i>>1); ivec2 q = clamp(b+k, ivec2(0), mx);
          float dh = linDepth(texelFetch(tDepth, ivec2((vec2(q)+.5)*uVolScale), 0).r);
          vec2 bw = mix(1.-f, f, vec2(k));
          // Reject only real jumps in depth. A crowd is all small ones, and light in front of it does not care.
          float w = (bw.x*bw.y + 1e-3)/(.004 + smoothstep(.12, .7, abs(dh-D)/min(dh,D)));
          acc += texelFetch(tVol, q, 0)*w; ws += w;
        }
        return acc/ws;
      }
      void main(){
        float D = linDepth(textureLod(tDepth, vUv, 0.).r);
        vec4 v = volume(vUv, D);
        vec3 c = texture(tScene, vUv).rgb;
        c = min(c, vec3(120.));
        if(!(c.r+c.g+c.b >= 0.)) c = vec3(0.);
        o = vec4(c*(1.-sat(v.a)) + max(v.rgb,0.), 1.);
      }`,
      {
        ...pick('tDepth', 'uNearFar', 'uVolScale'),
        tScene: { value: this.sceneRT.texture },
        tVol: { value: this.volRT.texture },
        uVolRes: { value: new THREE.Vector2() },
      },
      { blending: THREE.NoBlending },
    );

    this.mDown = pass(
      /* glsl */ `
      in vec2 vUv; out vec4 o; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst;
      vec3 S(vec2 d){ return textureLod(tSrc, vUv + d*uTexel, 0.).rgb; }
      float kw(vec3 c){ return uFirst > .5 ? 1./(1.+max(c.r,max(c.g,c.b))*.35) : 1.; }
      void main(){
        vec3 a=S(vec2(-2,2)), b=S(vec2(0,2)), c=S(vec2(2,2)), d=S(vec2(-2,0)), e=S(vec2(0)), f=S(vec2(2,0)),
             g=S(vec2(-2,-2)), h=S(vec2(0,-2)), i=S(vec2(2,-2)), j=S(vec2(-1,1)), k=S(vec2(1,1)), l=S(vec2(-1,-1)), m=S(vec2(1,-1));
        vec3 g0=(j+k+l+m)*.25, g1=(a+b+d+e)*.25, g2=(b+c+e+f)*.25, g3=(d+e+g+h)*.25, g4=(e+f+h+i)*.25;
        float w0=.5*kw(g0), w1=.125*kw(g1), w2=.125*kw(g2), w3=.125*kw(g3), w4=.125*kw(g4);
        vec3 r = (g0*w0+g1*w1+g2*w2+g3*w3+g4*w4)/(w0+w1+w2+w3+w4);
        o = vec4(max(r, 0.), 1.);
      }`,
      { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } },
      { blending: THREE.NoBlending },
    );
    this.mUp = pass(
      /* glsl */ `
      in vec2 vUv; out vec4 o; uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 uTexel; uniform float uW;
      vec3 S(vec2 d){ return textureLod(tSrc, vUv + d*uTexel, 0.).rgb; }
      void main(){
        vec3 r = S(vec2(0))*4. + (S(vec2(1,0))+S(vec2(-1,0))+S(vec2(0,1))+S(vec2(0,-1)))*2.
               + S(vec2(1,1))+S(vec2(-1,1))+S(vec2(1,-1))+S(vec2(-1,-1));
        o = vec4(r/16.*uW + textureLod(tAdd, vUv, 0.).rgb, 1.);
      }`,
      { tSrc: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() }, uW: { value: 1 } },
      { blending: THREE.NoBlending },
    );
    this.mAdapt = pass(
      /* glsl */ `
      ${G_COMMON}
      out vec4 o; uniform sampler2D tLum; uniform sampler2D tPrev; uniform float uK; uniform float uAuto;
      void main(){
        float l = 0.;
        for(int y=0;y<4;y++) for(int x=0;x<4;x++) l += log(max(luma(textureLod(tLum, (vec2(x,y)+.5)/4., 0.).rgb), 1e-4));
        l = exp(l/16.);
        float target = uAuto > .5 ? clamp(pow(.085/max(l,.002), .46), .44, 1.75) : 1.;
        float prev = texelFetch(tPrev, ivec2(0), 0).r;
        if(!(prev > .1 && prev < 10.)) prev = target;
        // Eyes and cameras stop down fast and open up slowly.
        o = vec4(mix(prev, target, target < prev ? sat(uK*2.6) : sat(uK)), l, 0., 1.);
      }`,
      { tLum: { value: null }, tPrev: { value: null }, uK: { value: 1 }, uAuto: { value: 1 } },
      { blending: THREE.NoBlending },
    );
    this.mFinal = pass(
      /* glsl */ `
      ${G_COMMON}
      in vec2 vUv; out vec4 o;
      uniform sampler2D tHdr; uniform sampler2D tBloom; uniform sampler2D tAdapt;
      uniform float uExposure; uniform float uBloom; uniform float uGrain; uniform float uTime; uniform vec2 uRes; uniform float uFlash; uniform float uNorm;
      const mat3 IN = mat3(.59719,.07600,.02840, .35458,.90834,.13383, .04823,.01566,.83777);
      const mat3 OUT = mat3(1.60475,-.10208,-.00327, -.53108,1.10813,-.07276, -.07367,-.00605,1.07602);
      vec3 aces(vec3 v){ v = IN*v; vec3 a = v*(v+.0245786)-.000090537; vec3 b = v*(.983729*v+.4329510)+.238081; return clamp(OUT*(a/b),0.,1.); }
      vec3 oetf(vec3 c){ return mix(c*12.92, 1.055*pow(max(c,1e-5),vec3(1./2.4))-.055, step(.0031308,c)); }
      void main(){
        vec2 d = vUv - .5; float r2 = dot(d,d);
        vec2 ca = d*r2*.0065;
        vec3 c = vec3(textureLod(tHdr, vUv+ca, 0.).r, textureLod(tHdr, vUv, 0.).g, textureLod(tHdr, vUv-ca, 0.).b);
        vec3 b = textureLod(tBloom, vUv, 0.).rgb*uNorm;
        c = c*(1.-.06*uBloom) + b*uBloom;
        float ex = texelFetch(tAdapt, ivec2(0), 0).r*uExposure;
        c *= ex;
        c *= 1. - r2*.62;
        c += vec3(uFlash)*vec3(1.,.985,.95);
        c = aces(c*1.12);
        // A touch of saturation back after the film curve, and a cool toe.
        float l = luma(c); c = max(mix(vec3(l), c, 1.14), 0.);
        c = oetf(c);
        float n = hash21(gl_FragCoord.xy + fract(uTime)*vec2(913.,517.)) + hash21(gl_FragCoord.yx + fract(uTime*1.37)*vec2(311.,719.)) - 1.;
        c += n*(.018*uGrain*(1.-.6*l) + .0035);
        o = vec4(c, 1.);
      }`,
      {
        tHdr: { value: this.hdrRT.texture },
        tBloom: { value: null },
        tAdapt: { value: null },
        uExposure: { value: 1 },
        uBloom: { value: 1 },
        uGrain: { value: 1 },
        uTime: U.uTime,
        uRes: U.uRes,
        uFlash: { value: 0 },
        uNorm: { value: 1 },
      },
      { blending: THREE.NoBlending },
    );
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mComposite);
    this.quad.frustumCulled = false;
    this.fsScene.add(this.quad);
  }

  setQuality(q: PipelineQuality) {
    this.q = q;
    if (this.sceneRT.samples !== q.samples) {
      this.sceneRT.samples = q.samples;
      this.sceneRT.dispose();
    }
    this.resize(this.w, this.h, true);
  }

  resize(w: number, h: number, force = false) {
    w = Math.max(16, Math.round(w));
    h = Math.max(16, Math.round(h));
    if (!force && w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.sceneRT.setSize(w, h);
    this.hdrRT.setSize(w, h);
    const vw = Math.max(8, Math.ceil(w / this.q.volDiv));
    const vh = Math.max(8, Math.ceil(h / this.q.volDiv));
    this.volRT.setSize(vw, vh);
    U.uRes.value.set(w, h);
    U.uVolScale.value.set(w / vw, h / vh);
    this.mComposite.uniforms.uVolRes.value.set(vw, vh);
    for (const t of [...this.down, ...this.up]) t.dispose();
    this.down.length = this.up.length = 0;
    let bw = w;
    let bh = h;
    for (let i = 0; i < this.q.bloomLevels; i++) {
      bw = Math.max(2, Math.floor(bw / 2));
      bh = Math.max(2, Math.floor(bh / 2));
      const a = rt();
      a.setSize(bw, bh);
      this.down.push(a);
      if (i < this.q.bloomLevels - 1) {
        const b = rt();
        b.setSize(bw, bh);
        this.up.push(b);
      }
      if (Math.min(bw, bh) <= 4) break;
    }
    if (this.up.length === this.down.length) this.up.pop()?.dispose();
  }

  /** Pixel footprint at one metre, in the volumetric buffer. */
  volPixel(cam: THREE.PerspectiveCamera) {
    return (Math.tan((cam.fov * Math.PI) / 360) / (this.h / this.q.volDiv)) * 0.85;
  }

  /** Pixel footprint at one metre in the finished picture. */
  pixel(cam: THREE.PerspectiveCamera) {
    return (Math.tan((cam.fov * Math.PI) / 360) / this.h) * 1.15;
  }

  private blit(m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.fsScene, this.fsCam);
  }

  syncCamera(cam: THREE.PerspectiveCamera) {
    cam.updateMatrixWorld();
    U.uCam.value.setFromMatrixPosition(cam.matrixWorld);
    cam.getWorldDirection(U.uCamFwd.value);
    U.uNearFar.value.set(cam.near, cam.far);
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
    (this.airlight.material as THREE.ShaderMaterial).uniforms.uInvVP.value.copy(this.vp);
  }

  render(scene: THREE.Scene, vol: THREE.Scene, flares: THREE.Scene, cam: THREE.PerspectiveCamera, dt: number) {
    const r = this.renderer;
    r.autoClear = false;
    this.syncCamera(cam);

    r.setRenderTarget(this.sceneRT);
    r.setClearColor(0x000000, 1);
    r.clear(true, true, false);
    r.render(scene, cam);

    r.setRenderTarget(this.volRT);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    r.render(vol, cam);

    this.blit(this.mComposite, this.hdrRT);
    r.render(flares, cam);

    // Bloom: a pyramid of blurs, so glow falls off like a real lens.
    const n = this.down.length;
    let src: THREE.WebGLRenderTarget = this.hdrRT;
    for (let i = 0; i < n; i++) {
      this.mDown.uniforms.tSrc.value = src.texture;
      this.mDown.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.mDown.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.blit(this.mDown, this.down[i]);
      src = this.down[i];
    }
    let acc = 1;
    for (let i = n - 2; i >= 0; i--) {
      this.mUp.uniforms.tSrc.value = src.texture;
      this.mUp.uniforms.tAdd.value = this.down[i].texture;
      this.mUp.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      const w = 0.86;
      this.mUp.uniforms.uW.value = w;
      acc = acc * w + 1;
      this.blit(this.mUp, this.up[i]);
      src = this.up[i];
    }

    const [prev, next] = this.adapt;
    this.mAdapt.uniforms.tLum.value = this.down[n - 1].texture;
    this.mAdapt.uniforms.tPrev.value = prev.texture;
    this.mAdapt.uniforms.uK.value = 1 - Math.exp(-dt * 1.5);
    this.mAdapt.uniforms.uAuto.value = this.autoExposure ? 1 : 0;
    if (next.width !== 1) next.setSize(1, 1);
    if (prev.width !== 1) prev.setSize(1, 1);
    this.blit(this.mAdapt, next);
    this.adapt = [next, prev];

    const f = this.mFinal.uniforms;
    f.tBloom.value = src.texture;
    f.tAdapt.value = next.texture;
    f.uExposure.value = this.exposure;
    f.uBloom.value = this.bloom;
    f.uNorm.value = 0.62 / acc;
    f.uGrain.value = this.grain;
    f.uFlash.value = this.flash;
    this.blit(this.mFinal, this.output);
    r.setRenderTarget(null);
  }
}
