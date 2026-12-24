import { clamp, hex, Rng, type RGB } from '../core/math';
import type { Palette, Tint } from './types';

const P = (name: string, a: string, b: string, c: string, w: string, warm: number, bright: number): Palette => ({
  name,
  c: [punch(hex(a)), punch(hex(b)), punch(hex(c)), hex(w)],
  warm,
  bright,
});

/** Scale to full output and lift dark hues a little, the way LED fixtures are calibrated. */
export function punch(c: RGB): RGB {
  const m = Math.max(c[0], c[1], c[2], 1e-4);
  const n: RGB = [c[0] / m, c[1] / m, c[2] / m];
  const l = 0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2];
  const k = l < 0.16 ? 1 + (0.16 - l) * 2.6 : l > 0.6 ? 1 - (l - 0.6) * 0.55 : 1;
  return [n[0] * k, n[1] * k, n[2] * k];
}

const COOL = '#dcecff';
const WARM = '#ffd9a6';

export const PALETTES: Palette[] = [
  P('Deep sea', '#0a3cff', '#00c8ff', '#6a28ff', COOL, 0.05, 0.4),
  P('Inferno', '#ff2400', '#ff8a00', '#ffcf40', WARM, 1, 0.7),
  P('Ultraviolet', '#5a14ff', '#ff14b4', '#1c8cff', COOL, 0.35, 0.55),
  P('Acid', '#a8ff00', '#00ff78', '#00c8ff', COOL, 0.4, 0.9),
  P('Blood moon', '#ff0014', '#ff2460', '#ffffff', WARM, 0.9, 0.25),
  P('Arctic', '#5ab4ff', '#0a34ff', '#dff2ff', COOL, 0.0, 0.6),
  P('Sunset', '#ff3a24', '#ff9430', '#b41cff', WARM, 0.85, 0.7),
  P('Emerald', '#00ff78', '#00b4a8', '#d0ff50', COOL, 0.3, 0.65),
  P('Gold', '#ffaa30', '#ffdc96', '#ff5a14', WARM, 1, 0.85),
  P('Miami', '#ff1c8c', '#00dcff', '#ffe040', COOL, 0.55, 0.95),
  P('Rose', '#ff4678', '#8c5aff', '#ffb4c8', WARM, 0.7, 0.75),
  P('Midnight', '#2800ff', '#8c00ff', '#ff0046', COOL, 0.2, 0.15),
  P('White heat', '#ffffff', '#b4d4ff', '#ffc88c', COOL, 0.5, 0.8),
  P('Toxic', '#3cff14', '#ff00a0', '#ffffff', COOL, 0.45, 0.5),
  P('Ember', '#ff5000', '#c81400', '#ffc070', WARM, 0.95, 0.35),
  P('Lagoon', '#00ffc8', '#0064ff', '#a0fff0', COOL, 0.1, 0.8),
  P('Royal', '#2830ff', '#ffaa1e', '#ff2850', WARM, 0.5, 0.6),
  P('Neon noir', '#ff0a5a', '#0a50ff', '#00ffe0', COOL, 0.4, 0.45),
];

export const byName = (n: string) => PALETTES.find((p) => p.name === n)!;
/** A palette by its name, or made of three colours somebody has picked for a song. */
export function tint(t: Tint, name: string): Palette {
  if (typeof t === 'string') return byName(t) ?? PALETTES[0];
  const [r, , b] = hex(t[0]);
  const warm = clamp(0.5 + (r - b) * 0.6, 0, 1);
  return P(name, t[0], t[1], t[2], warm > 0.55 ? WARM : COOL, warm, 0.7);
}

export interface PaletteSet {
  calm: Palette;
  main: Palette;
  peak: Palette;
  peak2: Palette;
  tension: Palette;
}

/** Where the leading colour sits on the colour wheel, 0..1. */
function hue(p: Palette): number {
  const [r, g, b] = p.c[0];
  const m = Math.max(r, g, b);
  const d = m - Math.min(r, g, b);
  if (d < 1e-3) return 0;
  const h = m === r ? (g - b) / d : m === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return (((h / 6) % 1) + 1) % 1;
}
/** 0 for the same hue, 1 for opposite ones. */
const apart = (a: Palette, b: Palette) => {
  const d = Math.abs(hue(a) - hue(b));
  return Math.min(d, 1 - d) * 2;
};

/** Choose colours that suit the song: warm for warm keys, cold for dark ones, artwork first. */
export function choosePalettes(rng: Rng, mood: number, drive: number, art: Palette | null): PaletteSet {
  // Fit counts, but so does contrast with what the song already uses, or every section looks the same.
  const top = (warm: number, bright: number, not: Palette[]) =>
    PALETTES.filter((p) => !not.includes(p) && p.name !== 'White heat')
      .map((p) => ({
        p,
        s: -Math.abs(p.warm - warm) * 1.1 - Math.abs(p.bright - bright) + rng.range(0, 0.8) + 0.5 * Math.min(1, ...not.map((q) => apart(p, q))),
      }))
      .sort((a, b) => b.s - a.s)[0].p;
  const lean = rng.chance(0.5) ? 1 : -1;
  const main = art ?? top(mood * 0.7 + rng.range(0, 0.35), mood, []);
  const peak = top(1 - main.warm + rng.range(-0.15, 0.15), 0.45 + drive * 0.4, [main]);
  const peak2 = top(main.warm + lean * 0.25, 0.55 + mood * 0.35, [main, peak]);
  const calm = top(main.warm * 0.4, 0.4 + mood * 0.25, [main, peak, peak2]);
  return { calm, main, peak, peak2, tension: byName('White heat') };
}
