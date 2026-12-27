/**
 * Takes the pictures of everything in the catalogue, for the cards and pads of the studio. Each one is staged on the
 * developer page, drawn large, made small, and put on one of a few sheets in public/pics. Start the page first
 * (npx vite --port 5199), then:
 *   node tools/pictures.mjs                         all of them
 *   node tools/pictures.mjs look moment             whole sheets: look, fx, wall, moment
 *   node tools/pictures.mjs look/Vortex fx/flame    only these; the others stay as they are
 * --url says where the page is, --pages how many are drawn at once. The small originals are kept in
 * node_modules/.cache/pictures, which is the place to look at them one by one.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'public/pics');
const KEPT = join(ROOT, 'node_modules/.cache/pictures');
const INDEX = join(ROOT, 'src/ui/studio/sheets.ts');
const CELL = [240, 135];
/** Pictures side by side on a sheet, and how carefully it is packed. */
const SHEETS = { look: { cols: 7, q: 0.5 }, fx: { cols: 7, q: 0.5 }, wall: { cols: 7, q: 0.46 }, moment: { cols: 4, q: 0.52 } };

// ---------------------------------------------------------------- where the camera stands
const cam = (x, y, z, tx, ty, tz, fov) => ({ pos: [x, y, z], look: [tx, ty, tz], fov });
const FRONT = cam(0, 7.6, 21.5, 0, 25, -50, 44);
const NEAR = cam(0, 6, 10, 0, 24, -50, 54);
const FLOOR = cam(6, 3.2, 12, 0, 17, -50, 58);
const HANDS = cam(4, 2.2, 8, 0, 11, -34, 56);
/** Along the edge of the stage, where the fire comes from. */
const EDGE = cam(-37, 5, -12, 4, 10.5, -40, 44);
const ARENA = { site: 'arena' };
/** The theatre shows its lamps best, the cellar its paper. */
const THEATRE = { site: 'theatre', ...cam(0, 2.6, 11, 0, 5.6, -4, 46) };
const CLUB = { site: 'club', ...cam(0, 2, 8, 0, 3, -4, 54) };
const SMALL = [480, 270];

// ---------------------------------------------------------------- what to show
/** The moment, the angle and the colours in which each look is easiest to recognise. */
const look = {
  Supernova: { pal: 'Inferno', beat: 16.12, ...FRONT },
  Sweepers: { pal: 'Ultraviolet', beat: 18.05, e: 0.8, rays: 0, ...FRONT },
  'Machine gun': { pal: 'Blood moon', beat: 16.1, ...FRONT },
  Vortex: { pal: 'Miami', beat: 16.12, ...FRONT },
  Pistons: { pal: 'Royal', beat: 16.1, ...FRONT },
  Crossfire: { pal: 'Neon noir', beat: 16.12, ...FRONT },
  Cathedral: { pal: 'Arctic', beat: 16.1, ...NEAR },
  Equaliser: { pal: 'Acid', beat: 17.05, rays: 0, wall: 'equaliser', ...cam(0, 8, 20, 0, 18, -50, 40) },
  Anthem: { pal: 'Rose', beat: 18.1, wall: 'rays', ...NEAR },
  'Golden hour': { pal: 'Gold', beat: 16.1, ...FRONT },
  'Big wave': { pal: 'Lagoon', beat: 20.6, rays: 0.4, wall: 'ribbons', ...FRONT },
  Converge: { pal: 'Blood moon', beat: 28.1, p: 0.5, wall: 'warp', ...FRONT },
  Rise: { pal: 'Inferno', beat: 28.1, p: 0.35, rays: 0, wall: 'riser', ...FRONT },
  Shutter: { pal: 'White heat', beat: 28.1, p: 0.6, ...FRONT },
  Pulse: { pal: 'Royal', beat: 16.08, wall: 'rings', ...NEAR },
  Columns: { pal: 'Emerald', beat: 18.3, wall: 'contours', ...NEAR },
  'Spot dance': { pal: 'Miami', beat: 19.1, seed: 2, wall: 'halftone', wallLevel: 0.7, ...NEAR },
  'Cross light': { pal: 'Sunset', beat: 19.3, wall: 'ribbons', ...NEAR },
  Chaser: { pal: 'Toxic', beat: 17.4, wall: 'lattice', wallLevel: 0.6, ...FRONT },
  Moonlight: { pal: 'Deep sea', beat: 22.3, steps: 150, wall: 'ocean', ...FLOOR },
  Halo: { pal: 'Ultraviolet', beat: 18.3, ...cam(4, 5.2, -16, 0, 24, -46, 60) },
  'Mirror ball': { pal: 'Rose', beat: 18.3, ...FRONT },
  'Liquid sky': { pal: 'Emerald', beat: 18.3, wall: 'silk', ...FLOOR },
  Aurora: { pal: 'Emerald', beat: 18.3, wall: 'aurora', ...cam(0, 16, 62, 0, 36, -60, 48) },
  'Only screens': { pal: 'Deep sea', beat: 18.3, wall: 'ocean', ...FRONT },
  Searchlights: { pal: 'White heat', beat: 17.3, wall: 'silk', ...cam(0, 14, 56, 0, 36, -60, 50) },
  Reveal: { pal: 'Midnight', beat: 18.3, p: 0.5, wall: 'nebula', ...FRONT },
  Farewell: { pal: 'Ember', beat: 18.3, p: 0.5, wall: 'silk', ...FRONT },
};

/** Lasers alone in the dark. */
const ray = (what, pal, view, o = {}) => ({ light: 'Only screens', on: [what], pal, beat: 18.3, wallLevel: 0, ...view, ...o });
/** Fire and paper: `fx` is a list of [kind, places, power, seconds, gap, how long ago, seed]. */
const fire = (fx, pal, view, o = {}) => ({ light: 'Only screens', fx, pal, beat: 16.1, wallLevel: 0, ...view, ...o });
const LIT = { on: ['strobe', 'blind'], strobes: 0.5 };
const fx = {
  strobe: ray('strobe', 'Deep sea', THEATRE, { haze: 0.15, strobes: 2.5, bloom: 8 }),
  blind: ray('blind', 'Gold', THEATRE, { haze: 0.2, bloom: 12 }),
  white: { light: 'Cathedral', on: ['white'], pal: 'White heat', beat: 16.1, wallLevel: 0.6, ...FRONT },
  black: ray('black', 'Deep sea', cam(0, 12, 40, 0, 24, -50, 40), { exposure: 2 }),
  fan: ray('fan', 'Acid', FRONT, { beat: 20 }),
  sheet: ray('sheet', 'Deep sea', FLOOR),
  tunnel: ray('tunnel', 'Ultraviolet', FRONT),
  grid: ray('grid', 'Toxic', FRONT, { beat: 17.3, size: SMALL }),
  scan: ray('scan', 'Blood moon', FRONT),
  burst: ray('burst', 'Inferno', FRONT),
  cage: ray('cage', 'Lagoon', cam(0, 3, 17, 0, 17, -4, 62)),
  wave: ray('wave', 'Lagoon', FRONT),
  flame: fire([['flame', 'all', 1, 0.55, 0, 0.42, 3]], 'Inferno', cam(-35, 4.4, -15, 6, 10, -40, 48)),
  fireball: fire([['fireball', 'all', 1, 0.6, 0, 0.75, 3]], 'Inferno', EDGE),
  co2: fire([['co2', 'all', 1, 1.1, 0, 1.1, 3]], 'Arctic', EDGE, { light: 'Cathedral', wallLevel: 1 }),
  spark: fire([['spark', 'all', 1, 4, 0, 2, 3]], 'Gold', cam(0, 4.6, -4, 0, 10, -40, 38), { size: SMALL, haze: 0.35, bloom: 3 }),
  waterfall: fire([['waterfall', 'all', 1, 8, 0, 5, 3]], 'Gold', cam(0, 4.5, 19, 0, 9, -12, 42), { ...ARENA, size: [320, 180], haze: 0.3, bloom: 3 }),
  confetti: fire([['confetti', 'all', 1, 3, 0, 3.6, 3], ['confetti', 'all', 1, 3, 0, 2.2, 8], ['confetti', 'all', 1, 3, 0, 5, 12]], 'Miami', CLUB, { ...LIT, wallLevel: 0.3, size: SMALL }),
  streamer: fire([['streamer', 'all', 1, 0.4, 0, 1.3, 3], ['streamer', 'all', 1, 0.4, 0, 0.9, 9], ['streamer', 'all', 1, 0.4, 0, 1.7, 14]], 'Miami', cam(1, 8.4, -53.5, 0, 11, 10, 56), { ...LIT, haze: 0.4, wallLevel: 0.2, size: [320, 180] }),
  firework: fire([['firework', 'all', 1, 0.4, 0, 2.3, 8]], 'Royal', cam(0, 16, 72, 0, 56, -100, 42), { light: 'Searchlights', wallLevel: 1, size: SMALL }),
  comet: fire([['comet', 'all', 1, 0.3, 0, 0.6, 3], ['comet', 'all', 1, 0.3, 0, 0.45, 6], ['comet', 'all', 1, 0.3, 0, 0.3, 9]], 'Gold', cam(-34, 4, -16, 6, 18, -40, 58), { size: CELL, haze: 0.3, bloom: 3.5 }),
};

/** Where the parts of the house songs begin that the moments are put into, and how long a bar is there. */
const PART = { drop: ['afterglow', 75.03, 1.875], fast: ['breaker', 110.37, 1.379], disco: ['neon-avenue', 46.18, 2.3077], last: ['neon-avenue', 129.26, 2.3077], slow: ['hold-the-light', 51.92, 3.243], break: ['afterglow', 120.03, 1.875], build: ['afterglow', 60.03, 1.875], long: ['breaker', 88.3, 1.379], verse: ['afterglow', 15.03, 1.875], soft: ['hold-the-light', 77.86, 3.243], first: ['neon-avenue', 0.003, 2.3077], end: ['hold-the-light', 168.67, 3.243] };
const LOW = cam(0, 7.6, 24, 0, 17, -50, 46);
const CROWD = cam(-7, 2.3, 14, 0, 15, -45, 54);
/** Each moment as it really is in a song: which part, how many bars into it, and from where. */
const moment = {
  drop: ['drop', 0.2, LOW],
  ice: ['disco', 4.4, CROWD],
  techno: ['fast', 9.3, FRONT],
  fire: ['disco', 0.22, LOW],
  lasers: ['break', 9, CROWD],
  white: ['drop', 0.35, { ...HANDS, look: [0, 14, -40], fov: 58 }],
  sing: ['slow', 4.2, CROWD],
  party: ['last', 0.5, { ...HANDS, look: [0, 14, -40], fov: 58 }, { size: [480, 270] }],
  finale: ['last', 15.45, cam(0, 9, 30, 0, 30, -60, 52), { size: SMALL, run: 9 }],
  build: ['build', 7.4, LOW],
  breath: ['long', 14.1, FRONT],
  drive: ['verse', 9.5, LOW],
  phones: ['soft', 4.2, cam(0, 9, -52, 0, 9, 10, 62), { run: 8 }],
  north: ['break', 6, cam(0, 16, 62, 0, 34, -60, 46), { run: 9 }],
  open: ['first', 4.12, LOW],
  bye: ['end', 1.1, LOW, { size: SMALL }],
};
const during = (id) => {
  const [part, bar, view, o] = moment[id] ?? ['drop', 0.5, LOW];
  const [song, from, len] = PART[part];
  const t = from + bar * len;
  return { fn: 'song', args: [song, t, 'x'], o: { moment: id, from: from + 0.001, run: Math.min(5, t), words: false, ...view, ...o } };
};

/**
 * The big screens, seen flat: the colours, and a moment at which the picture explains itself. They are taken in the
 * variant that comes on when somebody chooses a picture by hand.
 */
const wall = {
  words: { fn: 'nebula', pal: 'Deep sea', say: 'YOUR WORDS' },
  silk: { pal: 'Deep sea' }, aurora: { pal: 'Emerald' }, ocean: { pal: 'Deep sea' }, nebula: { pal: 'Ultraviolet' }, dust: { pal: 'Miami' }, contours: { pal: 'Lagoon' }, ribbons: { pal: 'Miami', time: 104 }, smoke: { pal: 'Sunset' },
  equaliser: { pal: 'Acid' }, rings: { pal: 'Royal' }, stripes: { pal: 'Toxic' }, truchet: { pal: 'Neon noir' }, halftone: { pal: 'Miami' }, plane: { pal: 'Lagoon' }, bricks: { pal: 'Inferno' }, tunnel: { pal: 'Neon noir' },
  kaleido: { pal: 'Miami', time: 110 }, burst: { pal: 'Inferno' }, blocks: { pal: 'Royal' }, terrain: { pal: 'Ultraviolet' }, squares: { pal: 'Miami' }, eye: { pal: 'Emerald' }, bolt: { pal: 'Ultraviolet', beat: 43.6 }, chrome: { pal: 'Rose' },
  lattice: { pal: 'Neon noir' }, warp: { pal: 'Arctic' }, iris: { pal: 'Blood moon' }, riser: { pal: 'Ember' }, glints: { pal: 'Rose' }, sun: { pal: 'Sunset' }, rays: { pal: 'Inferno' }, triangles: { pal: 'Neon noir' }, gold: { pal: 'Gold' },
  shells: { pal: 'Royal', beat: 43.2 }, stars: { pal: 'Deep sea' }, dunes: { pal: 'Ember' }, palms: { pal: 'Sunset' }, beasts: { pal: 'Acid' }, mosaic: { pal: 'Lagoon' }, artwork: { pal: 'Ultraviolet', cover: 'Neon Avenue' },
};
const flat = (name) => {
  const { fn = name, ...o } = wall[name] ?? {};
  return { fn: 'visual', args: [fn], o: { main: true, kind: 'verse', v: 7, ...o } };
};

const RECIPES = { look: (n) => ({ fn: 'shot', o: { light: n, ...look[n] } }), fx: (n) => ({ fn: 'shot', o: fx[n] ?? {} }), wall: flat, moment: during };

// ---------------------------------------------------------------- the camera
/** Runs in the page: stage something, then make the picture small. Averaged as light, thin beams keep their strength. */
async function take({ fn, args, cell: [w, h] }) {
  await window.dev[fn](...args);
  const view = document.getElementById('view');
  const [W, H] = [view.width, view.height];
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(view, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  const lin = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4));
  const out = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  const kernel = (x) => (x === 0 ? 1 : Math.abs(x) >= 2 ? 0 : (2 * Math.sin(Math.PI * x) * Math.sin((Math.PI * x) / 2)) / (Math.PI * x) ** 2);
  /** For every new pixel: where its old ones begin, and what each of them counts. */
  const weights = (from, to) => Array.from({ length: to }, (_, i) => {
    const k = Math.max(1, from / to);
    const at = ((i + 0.5) * from) / to - 0.5;
    const a = Math.max(0, Math.ceil(at - 2 * k));
    const list = [];
    for (let j = a; j <= Math.min(from - 1, Math.floor(at + 2 * k)); j++) list.push(kernel((j - at) / k));
    const sum = list.reduce((p, q) => p + q, 0);
    return [a, list.map((v) => v / sum)];
  });
  const across = weights(W, w);
  const down = weights(H, h);
  const mid = new Float32Array(w * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
    const [a, k] = across[x];
    for (let q = 0; q < 3; q++) {
      let v = 0;
      for (let j = 0; j < k.length; j++) v += lin[d[(y * W + a + j) * 4 + q]] * k[j];
      mid[(y * w + x) * 3 + q] = v;
    }
  }
  const small = new ImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [a, k] = down[y];
    for (let q = 0; q < 3; q++) {
      let v = 0;
      for (let j = 0; j < k.length; j++) v += mid[((a + j) * w + x) * 3 + q] * k[j];
      small.data[(y * w + x) * 4 + q] = out(Math.min(1, Math.max(0, v)));
    }
    small.data[(y * w + x) * 4 + 3] = 255;
  }
  c.width = w;
  c.height = h;
  g.putImageData(small, 0, 0);
  return c.toDataURL('image/png');
}
/** Runs in the page: lay small pictures out on one sheet. Those that are missing are cut from the sheet there was before. */
async function lay({ list, was, cols, q, cell: [w, h] }) {
  const load = async (src) => createImageBitmap(await (await fetch(src)).blob());
  const old = was && (await load(was.src));
  const c = document.createElement('canvas');
  c.width = w * cols;
  c.height = h * Math.ceil(list.length / cols);
  const g = c.getContext('2d');
  g.fillStyle = '#1a1918';
  g.fillRect(0, 0, c.width, c.height);
  for (const [i, p] of list.entries()) {
    const [x, y] = [(i % cols) * w, Math.floor(i / cols) * h];
    if (p.src) g.drawImage(await load(p.src), x, y);
    else if (old && p.at >= 0) g.drawImage(old, (p.at % was.cols) * w, Math.floor(p.at / was.cols) * h, w, h, x, y, w, h);
  }
  return c.toDataURL('image/webp', q);
}

const bytes = (url) => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
const fileOf = (sheet, name) => join(KEPT, sheet, `${name.replace(/[^\w-]+/g, '-')}.png`);

let chromium;
for (const from of [import.meta.url, '/opt/node22/lib/node_modules/']) {
  try {
    ({ chromium } = createRequire(from)('playwright'));
    break;
  } catch {
    // Try the next place.
  }
}
const args = process.argv.slice(2);
const option = (name, or) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : or);
const url = new URL('dev.html', option('--url', 'http://127.0.0.1:5199/')).href;
const pages = Number(option('--pages', Math.max(1, availableParallelism() - 1)));

const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const open = async () => {
  const p = await browser.newPage();
  p.on('pageerror', (e) => console.error('page:', e.message));
  p.on('console', (m) => m.type() === 'error' && console.error('page:', m.text().slice(0, 800)));
  await p.goto(url);
  await p.waitForFunction('window.ready', null, { timeout: 120000 });
  return p;
};
const first = await open();
const names = await first.evaluate(() => window.dev.names);
const all = { look: [], fx: [], wall: [], moment: names.moments };
for (const [row, what] of names.items) all[row === 'flash' ? 'fx' : row].push(what);

// ---------------------------------------------------------------- take the pictures
const jobs = [];
for (const [sheet, list] of Object.entries(all))
  for (const name of list) {
    const asked = !args.length || args.includes(sheet) || args.includes(`${sheet}/${name}`);
    const r = asked && RECIPES[sheet](name);
    if (r) jobs.push({ sheet, name, ...r });
  }
for (const a of args) if (!jobs.some((j) => j.sheet === a || `${j.sheet}/${j.name}` === a)) console.error(`There is nothing called ${a}.`);
console.log(`${jobs.length} pictures`);
const touched = new Set(jobs.map((j) => j.sheet));
const work = async (page) => {
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const { size = [960, 540], ...o } = j.o;
    const opt = { site: 'stadium', kit: 'all', vol: 1, house: 0, grain: 0, time: 100, ...o };
    const src = await page.evaluate(take, { fn: j.fn, args: [...(j.args ?? ['x']), ...size, opt], cell: CELL });
    const f = fileOf(j.sheet, j.name);
    mkdirSync(join(KEPT, j.sheet), { recursive: true });
    writeFileSync(f, bytes(src));
  }
};
const more = await Promise.all(Array.from({ length: Math.min(pages, jobs.length) - 1 }, open));
await Promise.all([first, ...more].map(work));

// ---------------------------------------------------------------- put them on their sheets
mkdirSync(OUT, { recursive: true });
/** What is on the sheets now. The index is only data, so it can be read without a compiler. */
const now = existsSync(INDEX) ? JSON.parse(/= (\{[\s\S]*\});/.exec(readFileSync(INDEX, 'utf8'))?.[1] ?? '{}') : {};
for (const sheet of touched) {
  const { cols, q } = SHEETS[sheet];
  const was = now[sheet];
  const list = all[sheet].map((name) => {
    const f = fileOf(sheet, name);
    return existsSync(f) ? { src: `data:image/png;base64,${readFileSync(f, 'base64')}` } : { at: was?.names.indexOf(name) ?? -1 };
  });
  const old = was && existsSync(join(OUT, was.file)) ? { src: `data:image/webp;base64,${readFileSync(join(OUT, was.file), 'base64')}`, cols: was.cols } : null;
  const data = bytes(await first.evaluate(lay, { list, was: old, cols, q, cell: CELL }));
  // A name of its own for every version: nobody ever sees an old sheet with a new index.
  const file = `${sheet}-${createHash('sha1').update(data).digest('hex').slice(0, 6)}.webp`;
  for (const f of readdirSync(OUT)) if (f.startsWith(`${sheet}-`)) rmSync(join(OUT, f));
  writeFileSync(join(OUT, file), data);
  now[sheet] = { file, cols, rows: Math.ceil(list.length / cols), names: all[sheet] };
  console.log(`${file}: ${list.length} pictures, ${Math.round(data.length / 1024)} KB`);
}
writeFileSync(INDEX, `/** Which picture lies where on the sheets in public/pics. Written by tools/pictures.mjs. */
export const SHEETS: Partial<Record<string, { file: string; cols: number; rows: number; names: string[] }>> = ${JSON.stringify(now, null, 2).replace(/\[\s+([^\]]+?)\s+\]/g, (_, s) => `[${s.replace(/\s*\n\s*/g, ' ')}]`)};
`);
await browser.close();
