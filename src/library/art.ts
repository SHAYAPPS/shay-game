import { hashString, Rng, type RGB } from '../core/math';
import { PALETTES, punch } from '../show/palettes';
import type { Palette } from '../show/types';

/**
 * The part of a cover that is really a picture. Covers taken from videos often come with bars above and below, or all
 * around. A bar has one colour and ends in a straight edge right across, unlike the empty space on a plain cover.
 */
function inside(bmp: ImageBitmap): { x: number; y: number; w: number; h: number } {
  const N = 100;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data;
  const box = { x0: 0, y0: 0, x1: N, y1: N };
  const apart = (a: number, b: number) => [0, 1, 2, 3].some((k) => Math.abs(d[4 * a + k] - d[4 * b + k]) > 22);
  /** How deep the bars on two opposite sides are. */
  const depth = (upright: boolean) => {
    const [a0, a1, b0, b1] = upright ? [box.y0, box.y1, box.x0, box.x1] : [box.x0, box.x1, box.y0, box.y1];
    const spot = (line: number, q: number) => (upright ? line * N + q : q * N + line);
    /** The share of a line that looks different from another line, or from one spot. */
    const differ = (line: number, than: (q: number) => number) => {
      let n = 0;
      for (let q = b0; q < b1; q++) if (apart(spot(line, q), than(q))) n++;
      return n / (b1 - b0);
    };
    const one = (from: number, step: number) => {
      const bar = spot(from, (b0 + b1) >> 1);
      let k = 0;
      while (k < (a1 - a0) * 0.36 && differ(from + k * step, () => bar) < 0.03) k++;
      // The line where it ends may be a mixture of the bar and the picture, so look at the ones on either side of it.
      return k && differ(from + (k + 1) * step, (q) => spot(from + (k - 1) * step, q)) > 0.6 ? k + 1 : 0;
    };
    const [p, q] = [one(a0, 1), one(a1 - 1, -1)];
    return p && q && Math.abs(p - q) <= 3 ? Math.max(p, q) : 0;
  };
  for (let pass = 0; pass < 3; pass++) {
    const y = depth(true);
    box.y0 += y;
    box.y1 -= y;
    const x = depth(false);
    box.x0 += x;
    box.x1 -= x;
    if (!x && !y) break;
  }
  const { width: W, height: H } = bmp;
  return { x: (box.x0 / N) * W, y: (box.y0 / N) * H, w: ((box.x1 - box.x0) / N) * W, h: ((box.y1 - box.y0) / N) * H };
}

/** Make a cover square, and shrink it to something sensible to keep. */
export async function shrink(b: Blob, side = 512): Promise<Blob> {
  const bmp = await createImageBitmap(b);
  const p = inside(bmp);
  const s = Math.min(p.w, p.h);
  if (s <= side && b.size < 200_000 && s === bmp.width && s === bmp.height) {
    bmp.close();
    return b;
  }
  const c = document.createElement('canvas');
  c.width = c.height = Math.max(1, Math.round(Math.min(side, s)));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, p.x + (p.w - s) / 2, p.y + (p.h - s) / 2, s, s, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((r) => c.toBlob((o) => r(o ?? b), 'image/jpeg', 0.86));
}

const lin = (v: number) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4);

/** Three stage colours from a cover, or null when the cover is black and white. */
export async function coverColours(b: Blob): Promise<Palette | null> {
  const bmp = await createImageBitmap(b);
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, 48, 48);
  bmp.close();
  const d = g.getImageData(0, 0, 48, 48).data;
  // Vote for hues, weighted by how colourful each pixel is.
  const BINS = 36;
  const votes = new Float32Array(BINS);
  const sum: RGB[] = Array.from({ length: BINS }, () => [0, 0, 0]);
  let total = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], bb = d[i + 2];
    const mx = Math.max(r, gg, bb);
    const mn = Math.min(r, gg, bb);
    const ch = mx - mn;
    if (mx < 28 || ch < 18) continue;
    const h = (mx === r ? ((gg - bb) / ch + 6) % 6 : mx === gg ? (bb - r) / ch + 2 : (r - gg) / ch + 4) / 6;
    const w = (ch / 255) ** 1.4 * (0.4 + 0.6 * (mx / 255));
    const k = Math.floor(h * BINS) % BINS;
    votes[k] += w;
    total += w;
    sum[k][0] += lin(r) * w;
    sum[k][1] += lin(gg) * w;
    sum[k][2] += lin(bb) * w;
  }
  if (total < 18) return null;
  const soft = votes.map((_, i) => votes[i] + 0.6 * (votes[(i + 1) % BINS] + votes[(i + BINS - 1) % BINS]));
  const taken: number[] = [];
  const out: RGB[] = [];
  for (let n = 0; n < 3; n++) {
    let best = -1;
    for (let i = 0; i < BINS; i++) {
      const near = taken.some((t) => Math.min(Math.abs(t - i), BINS - Math.abs(t - i)) < 4);
      if (!near && (best < 0 || soft[i] > soft[best])) best = i;
    }
    if (best < 0 || soft[best] < total * 0.05) break;
    taken.push(best);
    const v: RGB = [0, 0, 0];
    for (const k of [best - 1, best, best + 1]) for (let q = 0; q < 3; q++) v[q] += sum[(k + BINS) % BINS][q];
    // Printed colours are dull; lamps are not. Push them out from grey.
    const mx = Math.max(...v, 1e-6);
    const s = v.map((x) => (x / mx) ** 1.7) as RGB;
    out.push(punch(s));
  }
  if (!out.length) return null;
  const warmth = (c: RGB) => (c[0] - c[2]) / Math.max(c[0], c[1], c[2], 1e-3);
  while (out.length < 3) out.push(out.length === 1 ? punch([out[0][0] * 0.4 + out[0][1] * 0.6, out[0][1] * 0.4 + out[0][2] * 0.6, out[0][2] * 0.4 + out[0][0] * 0.6]) : [1, 1, 1]);
  const warm = Math.min(1, Math.max(0, 0.5 + 0.5 * warmth(out[0])));
  return { name: 'From the cover', c: [out[0], out[1], out[2], warm > 0.5 ? [1, 0.7, 0.38] : [0.72, 0.84, 1]], warm, bright: 0.6 };
}

/** A cover for songs that came without one: a small light show of its own, always the same for the same song. */
export function drawCover(c: HTMLCanvasElement, key: string, pal?: Palette | null) {
  const g = c.getContext('2d')!;
  const w = c.width;
  const h = c.height;
  const r = new Rng(hashString(key));
  const p = pal ?? r.pick(PALETTES);
  const css = (k: number, a: number) => {
    const q = p.c[k];
    const m = Math.max(...q, 1);
    return `rgba(${q.map((v) => Math.round(255 * Math.min(1, v / m) ** 0.45)).join(',')},${a})`;
  };
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#0b0a0d';
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'lighter';
  const n = r.int(4, 7);
  const fan = r.range(0.5, 1.15);
  const y = h * r.range(0.86, 1.02);
  const split = r.chance(0.5);
  for (let i = 0; i < n; i++) {
    const u = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
    const x = w * (0.5 + u * 0.42);
    const a = u * fan * (split ? -1 : 1);
    const L = h * 1.5;
    const half = r.range(0.05, 0.1);
    const gr = g.createLinearGradient(x, y, x + Math.sin(a) * L, y - Math.cos(a) * L);
    gr.addColorStop(0, css(i % 2, 0.95));
    gr.addColorStop(0.5, css(i % 2, 0.34));
    gr.addColorStop(1, css(i % 2, 0));
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(x - 1, y);
    g.lineTo(x + Math.sin(a - half) * L, y - Math.cos(a - half) * L);
    g.lineTo(x + Math.sin(a + half) * L, y - Math.cos(a + half) * L);
    g.lineTo(x + 1, y);
    g.fill();
  }
  const glow = g.createRadialGradient(w / 2, y, 0, w / 2, y, w * 0.8);
  glow.addColorStop(0, css(2, 0.5));
  glow.addColorStop(1, css(2, 0));
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
}
