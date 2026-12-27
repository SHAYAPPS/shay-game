import * as THREE from 'three';
import { damp, hash1, smooth } from '../core/math';
import { U } from '../render/shared';
import { V_FULLSCREEN } from '../render/glsl';
import type { Runner } from '../show/runner';
import type { Signals } from '../show/signals';
import type { ShowPlan, VisualFamily } from '../show/types';
import { FAMILIES, VISUALS, visualSource } from './visuals';
import { DISPLAY, TextLayer } from './text';

const TEXT = { none: 0, title: 1, rows: 2, stamp: 3, count: 4 } as const;

interface Slot {
  name: string;
  mesh: THREE.Mesh;
  u: {
    uAlpha: { value: number };
    uLevel: { value: number };
    uS: { value: number };
    uFx: { value: number };
    cA: { value: THREE.Vector3 };
    cB: { value: THREE.Vector3 };
    cC: { value: THREE.Vector3 };
    cW: { value: THREE.Vector3 };
  };
  mats: Map<string, THREE.ShaderMaterial>;
}

/** The picture on the LED walls. Also measures its own average colour, which then lights the venue. */
export class Screens {
  readonly rt: THREE.WebGLRenderTarget;
  readonly avg: THREE.WebGLRenderTarget;
  readonly text = new TextLayer();
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.Camera();
  private readonly quad = new THREE.PlaneGeometry(2, 2);
  private readonly shared = {
    uT: { value: 0 },
    uB: { value: 0 },
    uK: { value: 0 },
    uSn: { value: 0 },
    uHh: { value: 0 },
    uL: { value: 0 },
    uM: { value: 0 },
    uHi: { value: 0 },
    uE: { value: 0 },
    uP: { value: 0 },
    uSpec: { value: new Array(16).fill(0) as number[] },
    uArt: { value: null as THREE.Texture | null },
    uHasArt: { value: 0 },
  };
  private readonly slots: [Slot, Slot];
  private active = 0;
  private key = '';
  private mix = 1;
  private mixTime = 0.3;
  private readonly over: THREE.ShaderMaterial;
  private readonly media: THREE.ShaderMaterial;
  private readonly avgScene = new THREE.Scene();
  private readonly avgMat: THREE.ShaderMaterial;
  private mediaTex: THREE.Texture | null = null;
  private mediaAlways = true;
  private mediaMix = 0;
  private brand = 'Headliner';
  private title = '';
  private artist = '';
  private blockFor = '';
  private rowFor = '';
  private wordsFor: string[] | undefined;
  private sayFor = '';
  private textOn = 0;
  private textMode: number = TEXT.none;
  private tCue = 0;
  /** Seconds for which the name of a new song still has to be up. */
  private news = 0;
  /** What is on the wall now, for the interface. */
  current = '';
  /** Rather show an old picture a little longer than wait for a new one. */
  patient = false;
  private renderer: THREE.WebGLRenderer | null = null;
  /** Pictures the graphics card knows, and those it is working on. */
  private readonly ready = new Set<string>();
  private readonly coming = new Map<string, Promise<void>>();

  constructor(width = 1680, height = 500) {
    this.rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
      anisotropy: 8,
    });
    U.uContent.value = this.rt.texture;
    this.avg = new THREE.WebGLRenderTarget(4, 1, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false,
    });
    U.uScreenAvg.value = this.avg.texture;
    const slot = (i: number): Slot => {
      const mesh = new THREE.Mesh(this.quad);
      mesh.frustumCulled = false;
      mesh.renderOrder = i;
      this.scene.add(mesh);
      return {
        name: '',
        mesh,
        u: {
          uAlpha: { value: 1 }, uLevel: { value: 1 }, uS: { value: 0 }, uFx: { value: 0 },
          cA: { value: new THREE.Vector3(0, 0.1, 1) }, cB: { value: new THREE.Vector3(0, 0.6, 1) }, cC: { value: new THREE.Vector3(0.2, 0, 1) }, cW: { value: new THREE.Vector3(1, 1, 1) },
        },
        mats: new Map(),
      };
    };
    this.slots = [slot(0), slot(1)];

    this.media = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { tM: { value: null }, uFit: { value: new THREE.Vector2(1, 1) }, uAlpha: { value: 0 }, uLevel: { value: 1 }, uK: this.shared.uK },
      vertexShader: V_FULLSCREEN,
      fragmentShader: /* glsl */ `
        precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tM; uniform vec2 uFit; uniform float uAlpha, uLevel, uK;
        vec3 lin(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055, vec3(2.4)), step(.04045,c)); }
        void main(){
          vec2 q = vec2((vUv.x-.5)*8.4, (vUv.y-.5)*2.5-.03); vec2 u = q*uFit*(1.-.02*uK)+.5;
          // The picture fills the main wall; its mirrored edges run out over the side columns.
          vec2 m = vec2(1.-abs(mod(u.x,2.)-1.), u.y); float main_ = step(0.,u.x)*step(u.x,1.);
          vec3 c = lin(texture(tM, vec2(m.x, clamp(m.y,0.,1.))).rgb); o = vec4(c*mix(.55,1.,main_)*uLevel*1.05, uAlpha);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const mm = new THREE.Mesh(this.quad, this.media);
    mm.frustumCulled = false;
    mm.renderOrder = 3;
    mm.visible = false;
    mm.name = 'media';
    this.scene.add(mm);

    this.over = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        ...this.shared,
        tBlock: { value: this.text.tBlock }, tRow: { value: this.text.tRow }, tDigits: { value: this.text.tDigits },
        uMode: { value: 0 }, uOn: { value: 0 }, uAge: { value: 0 }, uRowAspect: { value: 4 }, uDigit: { value: 0 }, uLevel: { value: 1 }, uGlitch: { value: 1 },
        cA: this.slots[0].u.cA, cW: this.slots[0].u.cW,
      },
      vertexShader: V_FULLSCREEN,
      fragmentShader: /* glsl */ `
        precision highp float; in vec2 vUv; out vec4 o;
        uniform sampler2D tBlock, tRow, tDigits; uniform int uMode; uniform float uOn, uAge, uRowAspect, uDigit, uLevel, uGlitch, uT, uB, uK, uSn; uniform vec3 cA, cW;
        float h1(float p){ p = fract(p*.1031); p *= p+33.33; p *= p+p; return fract(p); }
        float cell(sampler2D t, vec2 u){ return u.x < 0. || u.x > 1. || u.y < 0. || u.y > 1. ? 0. : texture(t, u).a; }
        void main(){
          vec2 q = vec2((vUv.x-.5)*8.4, (vUv.y-.5)*2.5-.03); float a = 0.; vec3 c = vec3(1.);
          if(uMode == 1){
            // Title: slides together line by line, then breathes with the kick.
            float s = floor((q.y+1.)*18.); float k = 1.-smoothstep(0., 1.1, uAge); vec2 p = q; p.x += (h1(s)-.5)*5.*k*k*k; p /= 1.+.018*uK;
            vec2 u = p/vec2(3.5,1.94)+.5; a = cell(tBlock, u);
            float sw = smoothstep(.16,.0,abs(fract(u.x*.45+u.y*.12-uT*.16)-.5)); c = mix(vec3(.92), cW*1.7, sw*.6); 
            // Darken the picture behind so the words stay readable.
            o = vec4(c*a*1.5*uLevel, max(a, .42*smoothstep(2.6,.6,length(q*vec2(1.,1.5))))*uOn); return;
          } else if(uMode == 2){
            float rows = 4.; float r = floor((q.y+1.28)/2.5*rows); float f = fract((q.y+1.28)/2.5*rows); float dir = mod(r,2.) < .5 ? 1. : -1.;
            float b = floor(uB) + 1.-pow(1.-fract(uB),3.); float h = 2.5/rows; vec2 u = vec2(q.x/(h*uRowAspect) + dir*(b*.13 + uT*.03) + r*.31, f);
            a = texture(tRow, u).a; float fill = mod(r + floor(uB*.5), 2.); float e = a - texture(tRow, u+vec2(.0035,.02)).a; 
            c = mix(cA*1.3, cW*1.2, fill); a = mix(max(abs(e)*1.4, a*.16), a, fill); a *= .9;
          } else if(uMode == 3){
            float z = 1.25 - .16*uK; vec2 p = q*z; float s = floor(q.y*13.); p.x += (h1(s+floor(uB*8.))-.5)*.55*smoothstep(.5,1.,uSn)*uGlitch;
            vec2 u = p/vec2(3.5,1.94)+.5; float d = .012+.02*uK; float r = cell(tBlock,u+vec2(d,0.)), g = cell(tBlock,u), b = cell(tBlock,u-vec2(d,0.));
            c = vec3(r,g,b)*1.35; a = max(r,max(g,b)); c /= max(a,.01);
          } else if(uMode == 4){
            float k = fract(uB); float z = .62+.55*k; vec2 u = q*z/vec2(2.,2.)+.5; float d = uDigit;
            if(u.x > 0. && u.x < 1. && u.y > 0. && u.y < 1.) a = texture(tDigits, vec2((d+u.x)*.25, u.y)).a; a *= 1.-k*k*.8; c = mix(cW,vec3(1.),.5)*1.5;
          }
          o = vec4(c*a*1.2*uLevel, a*uOn);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const om = new THREE.Mesh(this.quad, this.over);
    om.frustumCulled = false;
    om.renderOrder = 5;
    om.name = 'text';
    this.scene.add(om);

    this.avgMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { uContent: U.uContent, uImag: U.uImag, uLod: { value: 6 } },
      vertexShader: V_FULLSCREEN,
      fragmentShader: /* glsl */ `
        precision highp float; out vec4 o; uniform sampler2D uContent, uImag; uniform float uLod;
        vec3 area(float x0, float x1){ vec3 s = vec3(0.); for(int j=0;j<2;j++) for(int i=0;i<4;i++) s += textureLod(uContent, vec2(mix(x0,x1,(float(i)+.5)/4.), .28+.36*float(j)), uLod).rgb; return s/8.; }
        void main(){
          int i = int(gl_FragCoord.x); vec3 c;
          if(i == 0) c = area(.286,.714); else if(i == 1) c = area(.04,.26); else if(i == 2) c = area(.74,.96);
          else { c = vec3(0.); for(int k=0;k<6;k++) c += textureLod(uImag, vec2(.25+.5*float(k&1), .2+.3*float(k>>1)), 6.).rgb/6.; }
          o = vec4(c, 1.);
        }`,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    const am = new THREE.Mesh(this.quad, this.avgMat);
    am.frustumCulled = false;
    this.avgScene.add(am);
  }

  /** Is there writing on the main wall? */
  get words() {
    return this.textOn > 0;
  }

  setSize(w: number, h: number) {
    if (this.rt.width === w) return;
    this.rt.setSize(w, h);
    this.avgMat.uniforms.uLod.value = Math.max(3, Math.log2(h / 8));
  }

  /** Letters beyond plain Latin come in font files of their own, which are fetched when they are first needed. */
  private letters(text: string) {
    if (/^[\0-\xff\u2010-\u2026]*$/.test(text)) return;
    document.fonts.load(`900 200px ${DISPLAY}`, text).then(() => (this.blockFor = this.rowFor = ''), () => {});
  }
  /** Fonts must be loaded before this draws, or the walls fall back to a system face. */
  setSong(title: string, artist: string, art: THREE.Texture | null) {
    this.title = title;
    this.artist = artist;
    this.letters(title + artist);
    this.shared.uArt.value = art;
    this.shared.uHasArt.value = art ? 1 : 0;
    this.blockFor = this.rowFor = '';
  }

  /** The song came in through the back door, in the middle of a mix: write its name on the wall all the same. */
  announce() {
    this.news = 9;
  }

  setBrand(name: string) {
    this.brand = name.trim() || 'Headliner';
    this.letters(this.brand);
    this.blockFor = this.rowFor = '';
  }

  redrawText() {
    this.blockFor = this.rowFor = '';
    this.text.setDigits();
  }

  /** The person's own picture or video. `always` keeps it on the main wall for the whole show. */
  setMedia(tex: THREE.Texture | null, w: number, h: number, always: boolean) {
    this.mediaTex = tex;
    this.mediaAlways = always;
    this.media.uniforms.tM.value = tex;
    // Cover the 3.6 x 2 main wall.
    const a = w / Math.max(1, h);
    const wall = 1.8;
    this.media.uniforms.uFit.value.set(a > wall ? 1 / (2 * a) : 1 / 3.6, a > wall ? 1 / 2 : a / 3.6);
  }

  private material(slot: Slot, name: string): THREE.ShaderMaterial {
    let m = slot.mats.get(name);
    if (!m) {
      m = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...this.shared, ...slot.u },
        vertexShader: V_FULLSCREEN,
        fragmentShader: visualSource(name),
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      slot.mats.set(name, m);
    }
    return m;
  }

  private static choose(family: string, index: number, hasArt: boolean): string {
    if (family in VISUALS) return family;
    const list = (FAMILIES[family as VisualFamily] ?? FAMILIES.groove).filter((n) => n !== 'artwork' || hasArt);
    return list[Math.floor(hash1(index * 0.731 + 11.3) * list.length) % list.length];
  }

  /** Compile what a show will need ahead of time, so nothing stutters at the first drop. */
  async prepare(renderer: THREE.WebGLRenderer, plan: ShowPlan | null, art = this.shared.uHasArt.value > 0) {
    this.renderer = renderer;
    const names = new Set<string>(['silk']);
    for (const c of plan?.cues ?? []) names.add(Screens.choose(c.look.screens, c.visual, art));
    const mine = this.compile([...names]);
    await Promise.all([mine, ...[...names].map((n) => this.coming.get(n))]);
  }
  /** Have the graphics card make pictures ready in the background. */
  private async compile(names: string[]) {
    const fresh = names.filter((n) => !this.ready.has(n) && !this.coming.has(n));
    if (!fresh.length || !this.renderer) return;
    const s = new THREE.Scene();
    for (const n of fresh) {
      const m = new THREE.Mesh(this.quad, this.material(this.slots[0], n));
      m.frustumCulled = false;
      s.add(m);
      this.material(this.slots[1], n);
    }
    // Where this fails, the picture is made when it is first drawn.
    const job = this.renderer.compileAsync(s, this.cam).then(() => {}, () => {}).then(() => {
      for (const n of fresh) {
        this.ready.add(n);
        this.coming.delete(n);
      }
    });
    for (const n of fresh) this.coming.set(n, job);
    await job;
  }

  update(run: Runner, sig: Signals, dt: number, time: number, safe: boolean) {
    const S = this.shared;
    const cue = run.cue;
    const live = sig.playing && cue !== null;
    S.uT.value = time;
    S.uB.value = run.beat;
    S.uK.value = damp(S.uK.value, safe ? sig.kick * 0.4 : sig.kick, 40, dt);
    S.uSn.value = safe ? 0 : sig.snare;
    S.uHh.value = sig.hat;
    S.uL.value = damp(S.uL.value, live ? sig.low : 0.25, 18, dt);
    S.uM.value = damp(S.uM.value, live ? sig.mid : 0.25, 12, dt);
    S.uHi.value = damp(S.uHi.value, live ? sig.high : 0.2, 12, dt);
    S.uE.value = sig.energy;
    S.uP.value = run.screen.p;
    for (let i = 0; i < 16; i++) S.uSpec.value[i] = damp(S.uSpec.value[i], sig.spec[i], sig.spec[i] > S.uSpec.value[i] ? 40 : 12, dt);

    // Which picture, and how to get to it.
    const sc = run.screen;
    const key = `${sc.family}/${sc.index}`;
    const name = key === this.key ? this.current : Screens.choose(sc.family, sc.index, S.uHasArt.value > 0);
    // Somebody may ask for a picture nobody has prepared. The old one stays until it is there, or the whole stage would stutter.
    const late = this.patient && this.current !== '' && !this.ready.has(name);
    if (late) void this.compile([name]);
    if (key !== this.key && !late) {
      this.key = key;
      const seed = (sc.index % 97) + 3.7;
      this.active ^= 1;
      const s = this.slots[this.active];
      s.name = name;
      s.mesh.material = this.material(s, name);
      s.u.uS.value = seed;
      const r = hash1(sc.index * 1.931 + 5.1);
      const wild = sc.kind === 'drop' || sc.kind === 'chorus' || sc.kind === 'build';
      s.u.uFx.value = r < 0.42 ? 0 : wild ? [6, 2, 3, 4, 5, 6][Math.floor(r * 97) % 6] : r > 0.8 ? 1 : 0;
      this.current = name;
      this.mix = 0;
      const fade = cue ? cue.fade * sig.spb : 1.6;
      this.mixTime = wild ? 0.05 : Math.max(0.25, Math.min(3, fade));
      this.tCue = 0;
    }
    this.tCue += dt;
    this.mix = Math.min(1, this.mix + dt / this.mixTime);
    const on = this.slots[this.active];
    const off = this.slots[this.active ^ 1];
    on.mesh.renderOrder = 1;
    off.mesh.renderOrder = 0;
    const p = run.pal.c;
    const w = run.white;
    on.u.cA.value.set(p[0][0], p[0][1], p[0][2]);
    on.u.cB.value.set(p[1][0], p[1][1], p[1][2]);
    on.u.cC.value.set(p[2][0], p[2][1], p[2][2]);
    on.u.cW.value.set(p[3][0], p[3][1], p[3][2]);
    this.over.uniforms.cA.value = on.u.cA.value;
    this.over.uniforms.cW.value = on.u.cW.value;
    const lv = sc.level * (1 + (safe ? 0.15 : 0.8) * w) * (live ? 0.9 : 0.62);
    on.u.uLevel.value = off.u.uLevel.value = lv;
    on.u.uAlpha.value = smooth(0, 1, this.mix);
    off.u.uAlpha.value = 1;
    on.mesh.visible = true;
    off.mesh.visible = this.mix < 1 && off.name !== '';

    // The person's own picture.
    const mm = this.scene.getObjectByName('media') as THREE.Mesh;
    const wantMedia = this.mediaTex && (this.mediaAlways || (cue ? (hash1(sc.index * 3.3) < 0.45 && sc.kind !== 'build' ? 1 : 0) : 1)) ? 1 : 0;
    this.mediaMix = damp(this.mediaMix, wantMedia, 5, dt);
    mm.visible = this.mediaTex !== null && this.mediaMix > 0.01;
    this.media.uniforms.uAlpha.value = this.mediaMix;
    this.media.uniforms.uLevel.value = lv;

    // Words.
    let mode: number = TEXT.none;
    let title = this.title;
    let sub = this.artist;
    let digit = 0;
    /** Words chosen for a song are written exactly as they were given. */
    let exact = false;
    if (!live) {
      mode = TEXT.title;
      title = this.brand;
      sub = '';
    } else if (cue) {
      const into = (sig.t - cue.t) / sig.spb;
      const left = (cue.end - sig.t) / sig.spb;
      const r = hash1(cue.visual * 0.37 + cue.section * 5.1);
      const { words } = run;
      if (words !== this.wordsFor) this.letters((this.wordsFor = words)?.join('') ?? '');
      if (words?.length) {
        title = words[0];
        exact = true;
      }
      if (cue.say) {
        // Somebody's own words, for as long as they are planned.
        if (cue.say !== this.sayFor) this.letters((this.sayFor = cue.say));
        mode = TEXT.title;
        title = cue.say;
        sub = '';
        exact = true;
      } else if (cue.plain) mode = TEXT.none;
      else if (cue.kind === 'intro' && cue.section === 0 && this.title) mode = into > 1 && left > 1 ? TEXT.title : TEXT.none;
      else if (cue.kind === 'outro' && this.title) mode = into > 4 && left > 2 ? TEXT.title : TEXT.none;
      else if (cue.kind === 'build' && cue.p1 > 0.99 && left < sig.meter && cue.beats >= 16 && cue.fill !== 'none') {
        mode = TEXT.count;
        digit = Math.min(3, Math.floor(left));
      } else if ((cue.kind === 'drop' || cue.kind === 'chorus') && into < 16) {
        if (words?.length) {
          // Somebody has chosen what to write, and the start of the section is the moment for it.
          if (cue.p0 === 0) {
            mode = r < 0.5 ? TEXT.rows : TEXT.stamp;
            title = words[(cue.section >> 1) % words.length];
          }
        } else {
          if (r < 0.2) mode = TEXT.rows;
          else if (r < 0.36) mode = TEXT.stamp;
          if (r < 0.1 || (r > 0.28 && r < 0.36)) title = this.brand;
        }
      }
      if (this.news > 0 && this.news < 8.6 && !cue.say && !cue.plain && (mode === TEXT.none || mode === TEXT.rows)) {
        mode = TEXT.title;
        title = words?.[0] ?? this.title;
      }
      if (cue.fill === 'black' && left < 1) mode = TEXT.none;
      this.news = Math.max(0, this.news - dt);
    }
    if (this.mediaMix > 0.5 && mode !== TEXT.count) mode = TEXT.none;
    if (!exact) title = title.toUpperCase();
    const wantBlock = `${title}|${mode === TEXT.title ? sub : ''}`;
    if ((mode === TEXT.title || mode === TEXT.stamp) && wantBlock !== this.blockFor) {
      this.text.setBlock(title, mode === TEXT.title ? sub : '');
      this.blockFor = wantBlock;
    }
    if (mode === TEXT.rows && title !== this.rowFor) {
      this.text.setRow(title);
      this.rowFor = title;
    }
    const ou = this.over.uniforms;
    if (mode !== this.textMode && mode !== TEXT.none) {
      ou.uAge.value = 0;
      this.textMode = mode;
    }
    ou.uAge.value += dt;
    this.textOn = mode === TEXT.none ? Math.max(0, this.textOn - dt / 0.25) : Math.min(1, this.textOn + dt / (mode === TEXT.title ? 0.7 : 0.05));
    ou.uMode.value = this.textMode;
    ou.uOn.value = smooth(0, 1, this.textOn);
    ou.uRowAspect.value = this.text.rowAspect;
    ou.uDigit.value = digit;
    ou.uLevel.value = sc.level;
    ou.uGlitch.value = safe ? 0 : 1;
    (this.scene.getObjectByName('text') as THREE.Mesh).visible = this.textOn > 0.003;
  }

  render(renderer: THREE.WebGLRenderer) {
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, false, false);
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(this.avg);
    renderer.render(this.avgScene, this.cam);
  }
}
