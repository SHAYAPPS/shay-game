import * as THREE from 'three';

/** Words for the LED walls, drawn once and then animated by a shader. */
export const DISPLAY = "'Sofia Sans Extra Condensed Variable', 'Arial Narrow', Impact, sans-serif";

/** Hebrew and Arabic run from right to left, and their full stops and exclamation marks with them. The first letter decides. */
export const runs = (text: string): 'rtl' | 'ltr' => (/^[^\p{L}]*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u.test(text) ? 'rtl' : 'ltr');

const texture = (c: HTMLCanvasElement) => {
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
};

export class TextLayer {
  private readonly block = document.createElement('canvas');
  private readonly row = document.createElement('canvas');
  private readonly digits = document.createElement('canvas');
  readonly tBlock: THREE.CanvasTexture;
  readonly tRow: THREE.CanvasTexture;
  readonly tDigits: THREE.CanvasTexture;
  /** Width over height of the repeating row. */
  rowAspect = 4;

  constructor() {
    this.block.width = 1440;
    this.block.height = 800;
    this.row.width = 2048;
    this.row.height = 256;
    this.digits.width = 1024;
    this.digits.height = 256;
    this.tBlock = texture(this.block);
    this.tRow = texture(this.row);
    this.tDigits = texture(this.digits);
  }

  /** Lay a title out as large as it fits on up to three lines, with a smaller line below. */
  setBlock(title: string, sub: string) {
    const c = this.block;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.direction = runs(title);
    g.fillStyle = '#fff';
    const words = title.trim().split(/\s+/).slice(0, 14);
    const maxW = c.width * 0.94;
    const maxH = c.height * (sub ? 0.76 : 0.94);
    let best = { size: 0, lines: [title] };
    for (let n = 1; n <= Math.min(3, words.length); n++) {
      for (const lines of splits(words, n)) {
        g.font = `900 200px ${DISPLAY}`;
        const w = Math.max(...lines.map((l) => g.measureText(l).width));
        const size = Math.min((maxW / w) * 200, maxH / (n * 0.86));
        if (size > best.size) best = { size, lines };
      }
    }
    const { size, lines } = best;
    g.font = `900 ${size}px ${DISPLAY}`;
    const lh = size * 0.84;
    const subSize = sub ? 74 : 0;
    const total = lh * lines.length + (sub ? subSize * 1.5 : 0);
    let y = (c.height - total) / 2 + size * 0.74;
    for (const l of lines) {
      g.fillText(l, c.width / 2, y);
      y += lh;
    }
    if (sub) {
      g.font = `600 ${subSize}px ${DISPLAY}`;
      const w = g.measureText(sub).width;
      if (w > maxW) g.font = `600 ${(subSize * maxW) / w}px ${DISPLAY}`;
      g.direction = runs(sub);
      g.fillText(sub, c.width / 2, y - lh + subSize * 1.5);
    }
    this.tBlock.needsUpdate = true;
  }

  setRow(text: string) {
    const c = this.row;
    const g = c.getContext('2d')!;
    const t = text.trim() || 'HEADLINER';
    g.font = `900 270px ${DISPLAY}`;
    const one = g.measureText(t).width + 120;
    const reps = Math.max(1, Math.round(1500 / one));
    c.width = Math.min(4096, Math.max(512, Math.round(one * reps)));
    g.font = `900 270px ${DISPLAY}`;
    g.fillStyle = '#fff';
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    g.direction = runs(t);
    const k = c.width / (one * reps);
    g.setTransform(k, 0, 0, 1, 0, 0);
    for (let i = 0; i < reps; i++) g.fillText(t, i * one + 60, 226);
    g.setTransform(1, 0, 0, 1, 0, 0);
    this.rowAspect = c.width / c.height;
    this.tRow.dispose();
    this.tRow.needsUpdate = true;
  }

  setDigits() {
    const g = this.digits.getContext('2d')!;
    g.clearRect(0, 0, 1024, 256);
    g.font = `900 300px ${DISPLAY}`;
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    for (let i = 0; i < 4; i++) g.fillText(String(i + 1), 128 + i * 256, 238);
    this.tDigits.needsUpdate = true;
  }
}

function splits(w: string[], n: number): string[][] {
  if (n === 1) return [[w.join(' ')]];
  const out: string[][] = [];
  if (n === 2) for (let i = 1; i < w.length; i++) out.push([w.slice(0, i).join(' '), w.slice(i).join(' ')]);
  else for (let i = 1; i < w.length - 1; i++) for (let j = i + 1; j < w.length; j++) out.push([w.slice(0, i).join(' '), w.slice(i, j).join(' '), w.slice(j).join(' ')]);
  return out;
}
