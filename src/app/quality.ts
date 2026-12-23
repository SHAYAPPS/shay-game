import type { World } from '../World';
import { clamp } from '../core/math';

export type Tier = 'low' | 'medium' | 'high' | 'ultra';
interface Spec {
  /** Most pixels per CSS pixel. */
  scale: number;
  samples: number;
  volDiv: number;
  bloom: number;
  crowd: number;
  lod: number;
  bits: number;
  screens: [number, number];
}
const SPEC: Record<Tier, Spec> = {
  low: { scale: 0.75, samples: 0, volDiv: 3, bloom: 5, crowd: 0.35, lod: 0.55, bits: 0.4, screens: [840, 250] },
  medium: { scale: 1, samples: 2, volDiv: 2, bloom: 6, crowd: 0.65, lod: 0.75, bits: 0.7, screens: [1260, 375] },
  high: { scale: 1.5, samples: 4, volDiv: 2, bloom: 7, crowd: 1, lod: 1, bits: 1, screens: [1680, 500] },
  ultra: { scale: 2, samples: 4, volDiv: 1.5, bloom: 7, crowd: 1, lod: 1.6, bits: 1.3, screens: [2100, 625] },
};
const ORDER: Tier[] = ['low', 'medium', 'high', 'ultra'];

/** Keeps the picture smooth: first by drawing fewer pixels, then by drawing fewer people and particles. */
export class Quality {
  tier: Tier = 'high';
  /** Share of the full resolution in use. */
  share = 1;
  auto = true;
  /** No graphics card: the browser is drawing with the processor. */
  readonly software: boolean;
  fps = 60;
  private w = 1280;
  private h = 720;
  private times: number[] = [];
  private grace = 4;
  private good = 0;
  private ceiling = 1;
  private ceilingFor = 0;
  private tried = 0;
  private readonly first: Tier;

  constructor(private readonly world: World) {
    const gl = world.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    this.software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
    const touch = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
    const modest = /intel(?!.*arc)|mali|adreno|powervr|radeon.*(vega|graphics)\b/i.test(name);
    this.first = this.software ? 'low' : touch || modest ? 'medium' : 'high';
  }

  set(choice: 'auto' | Tier) {
    this.auto = choice === 'auto';
    this.share = this.software ? 0.6 : 1;
    this.ceiling = 1;
    this.use(choice === 'auto' ? this.first : choice);
  }

  private use(t: Tier) {
    this.tier = t;
    const q = SPEC[t];
    const { pipe, crowd, fx, screens } = this.world;
    pipe.setQuality({ samples: q.samples, volDiv: q.volDiv, bloomLevels: q.bloom });
    crowd.setQuality(q.crowd, q.lod);
    fx.sparks.density = q.bits;
    fx.confetti.density = q.bits;
    screens.setSize(...q.screens);
    this.apply();
  }

  resize(w: number, h: number) {
    this.w = Math.max(2, w);
    this.h = Math.max(2, h);
    this.apply();
  }
  private apply() {
    const q = SPEC[this.tier];
    // Nobody can tell 4K from a little less once there is haze in the air.
    const most = Math.sqrt((this.tier === 'ultra' ? 8.5e6 : 4.2e6) / (this.w * this.h));
    const k = Math.min(q.scale, window.devicePixelRatio || 1, most) * this.share;
    const w = Math.round(this.w * k);
    const h = Math.round(this.h * k);
    const r = this.world.renderer;
    r.setPixelRatio(1);
    r.setSize(w, h, false);
    this.world.pipe.resize(w, h);
    this.world.cam.aspect = this.w / this.h;
    this.world.cam.updateProjectionMatrix();
    this.times.length = 0;
    this.grace = Math.max(this.grace, 0.5);
  }

  /** `ms` between the last two frames. */
  tick(ms: number) {
    if (ms > 400 || document.hidden) return;
    this.fps += (1000 / ms - this.fps) * 0.05;
    this.grace -= ms / 1000;
    if (this.grace > 0) return;
    this.times.push(ms);
    this.ceilingFor -= ms / 1000;
    if (this.times.length < 45) return;
    const mid = [...this.times].sort((a, b) => a - b)[22];
    this.times.length = 0;
    if (!this.auto) return;
    const floor = this.software ? 0.42 : 0.55;
    if (mid > 21) {
      this.good = 0;
      if (this.tried) {
        // That last step up was one too many.
        this.ceiling = this.tried;
        this.ceilingFor = 60;
        this.tried = 0;
      }
      if (this.share > floor + 0.01) {
        this.share = clamp(this.share * Math.max(0.72, Math.sqrt(17.5 / mid)), floor, 1);
        this.apply();
      } else if (this.tier !== 'low' && mid > 26) {
        this.share = 0.8;
        this.use(ORDER[ORDER.indexOf(this.tier) - 1]);
        this.grace = 1.5;
      }
      return;
    }
    if (mid < 18.5) {
      const top = this.ceilingFor > 0 ? this.ceiling : 1;
      if (++this.good >= 6 && this.share < top - 0.02) {
        this.good = 0;
        this.tried = this.share;
        this.share = Math.min(top, this.share * 1.1);
        this.apply();
      } else if (this.good > 2) this.tried = 0;
    }
  }
}
