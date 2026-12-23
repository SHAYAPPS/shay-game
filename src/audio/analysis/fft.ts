/** Real FFT of a power-of-two size, returning magnitudes. No allocations per call. */
export class RealFFT {
  readonly n: number;
  private readonly h: number;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly tc: Float64Array;
  private readonly ts: Float64Array;
  private readonly rev: Uint32Array;
  readonly window: Float32Array;

  constructor(n: number) {
    this.n = n;
    const h = (this.h = n >> 1);
    this.re = new Float64Array(h);
    this.im = new Float64Array(h);
    this.cos = new Float64Array(h / 2);
    this.sin = new Float64Array(h / 2);
    for (let i = 0; i < h / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / h);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / h);
    }
    this.tc = new Float64Array(h);
    this.ts = new Float64Array(h);
    for (let i = 0; i < h; i++) {
      this.tc[i] = Math.cos((2 * Math.PI * i) / n);
      this.ts[i] = -Math.sin((2 * Math.PI * i) / n);
    }
    this.rev = new Uint32Array(h);
    const bits = Math.log2(h);
    for (let i = 0; i < h; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.window = new Float32Array(n);
    for (let i = 0; i < n; i++) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n);
  }

  /** Magnitude spectrum (n/2 bins) of a windowed frame that starts at `start` (may run off either end). */
  mag(x: Float32Array, start: number, out: Float32Array) {
    const { h, re, im, rev, window: w, n } = this;
    const len = x.length;
    for (let i = 0; i < h; i++) {
      const a = start + 2 * i;
      const r = rev[i];
      re[r] = a >= 0 && a < len ? x[a] * w[2 * i] : 0;
      im[r] = a + 1 >= 0 && a + 1 < len ? x[a + 1] * w[2 * i + 1] : 0;
    }
    for (let size = 2; size <= h; size <<= 1) {
      const half = size >> 1;
      const step = h / size;
      for (let i = 0; i < h; i += size)
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j;
          const b = a + half;
          const tr = re[b] * this.cos[k] - im[b] * this.sin[k];
          const ti = re[b] * this.sin[k] + im[b] * this.cos[k];
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
    }
    const scale = 2 / n;
    for (let k = 0; k < h; k++) {
      const m = k === 0 ? 0 : h - k;
      const ar = 0.5 * (re[k] + re[m]);
      const ai = 0.5 * (im[k] - im[m]);
      const br = 0.5 * (im[k] + im[m]);
      const bi = -0.5 * (re[k] - re[m]);
      const xr = ar + br * this.tc[k] - bi * this.ts[k];
      const xi = ai + br * this.ts[k] + bi * this.tc[k];
      out[k] = Math.sqrt(xr * xr + xi * xi) * scale;
    }
  }
}
