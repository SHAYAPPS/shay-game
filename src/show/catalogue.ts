import { VISUALS } from '../screens/visuals';
import { LOOKS, SPECIAL } from './looks';
import { Rng } from '../core/math';
import { PALETTES } from './palettes';
import type { FlashKind, FxKind } from './types';

/** The rows of a plan, from top to bottom. In some only one thing can be on at a time. */
export type Row = 'look' | 'tint' | 'flash' | 'fx' | 'wall';
export const ROWS: { row: Row; name: string; alone: boolean }[] = [
  { row: 'look', name: 'Lights', alone: true },
  { row: 'tint', name: 'Colours', alone: true },
  { row: 'flash', name: 'Lasers and flashes', alone: false },
  { row: 'fx', name: 'Fire and confetti', alone: false },
  { row: 'wall', name: 'Screens', alone: true },
];
export const alone = (r: Row) => r === 'look' || r === 'tint' || r === 'wall';

/** Something ready-made that can be put into a song, or started by hand. */
export interface Item {
  row: Row;
  /** What the show calls it. */
  what: string;
  name: string;
  /** One line that says what happens. */
  note: string;
  /** The shelf it lies on. */
  shelf: string;
  /** How long it lasts when nobody says otherwise, in bars; shots last this many seconds. */
  bars: number;
  /** One bang. Made longer, it bangs again on every beat or bar. */
  shot?: { seconds: number; every: 'beat' | 'bar' };
  /** The little lamp on its button. */
  led: string;
}

const NOTES: Record<string, string> = {
  Supernova: 'Everything opens up at once',
  Sweepers: 'Long beams swing from side to side',
  'Machine gun': 'Fast, wild flashes',
  Vortex: 'Beams and rings whirl around',
  Pistons: 'Rows of light punch up and down',
  Crossfire: 'Two walls of beams cross each other',
  Cathedral: 'Straight columns up into the sky',
  Equaliser: 'The lamps dance with bass and treble',
  Converge: 'All beams close in on the stage',
  Rise: 'Light climbs from the floor to the sky',
  Shutter: 'Rows blink faster and faster',
  Moonlight: 'Soft patterns and phone lights',
  Halo: 'Only the rings glow and turn',
  'Mirror ball': 'Little lights drift over everybody',
  'Liquid sky': 'A sheet of light above the crowd',
  Aurora: 'Slow waves of colour, and drones',
  Pulse: 'The lamps breathe with the kick',
  Columns: 'Narrow pillars, one after the other',
  'Spot dance': 'Patterns stroll across the stage',
  'Cross light': 'Calm light from both sides',
  Chaser: 'One light runs after the other',
  Anthem: 'Wide and bright, to sing along',
  'Golden hour': 'Big, warm and wide open',
  'Big wave': 'The beams roll like the sea',
  Searchlights: 'A few beams look for the sky',
  Reveal: 'The stage appears bit by bit',
  Farewell: 'Slowly down to the last lamp',
  'Only screens': 'Dark, except for the screens',
};
const SHELF: Record<keyof typeof LOOKS, string> = {
  peak: 'Big moments', chorus: 'Big moments', build: 'Building up', groove: 'Grooves', calm: 'Calm', intro: 'Start and end', outro: 'Start and end',
};
const LED: Record<string, string> = { 'Big moments': '#ffe14a', 'Building up': '#ff9a3d', Grooves: '#7cc8ff', Calm: '#b9a6ff', 'Start and end': '#dff1ff' };

const looks: Item[] = [];
for (const [family, list] of Object.entries(LOOKS) as [keyof typeof LOOKS, (typeof LOOKS)['peak']][])
  for (const make of list) {
    const what = make(new Rng(1), 0.9).name;
    if (!looks.some((q) => q.what === what)) looks.push({ row: 'look', what, name: what, note: NOTES[what] ?? '', shelf: SHELF[family], bars: 8, led: LED[SHELF[family]] });
  }
for (const make of SPECIAL) {
  const what = make(new Rng(1), 0.9).name;
  looks.push({ row: 'look', what, name: what, note: NOTES[what] ?? '', shelf: 'Calm', bars: 4, led: LED.Calm });
}
const rank = Object.keys(LED);
looks.sort((a, b) => rank.indexOf(a.shelf) - rank.indexOf(b.shelf));

const tints: Item[] = PALETTES.map((p) => ({ row: 'tint', what: p.name, name: p.name, note: 'Every lamp takes these colours', shelf: 'Colours', bars: 8, led: '#ffffff' }));

const flash = (what: FlashKind, name: string, note: string, shelf: string, bars: number, led: string): Item => ({ row: 'flash', what, name, note, shelf, bars, led });
const flashes: Item[] = [
  flash('strobe', 'Strobe', 'Fast white flashes', 'Flashes', 1, '#ffffff'),
  flash('blind', 'Blinders', 'Warm light into the crowd', 'Flashes', 0.5, '#ffcf8a'),
  flash('white', 'All white', 'Every lamp at full, in white', 'Flashes', 0.25, '#ffffff'),
  flash('black', 'Blackout', 'Everything goes dark', 'Flashes', 0.25, '#ff4d40'),
  flash('fan', 'Laser fan', 'Rays open and close like a fan', 'Lasers', 4, '#56ff7a'),
  flash('sheet', 'Laser sheet', 'A flat ceiling of light', 'Lasers', 4, '#56ff7a'),
  flash('tunnel', 'Laser tunnel', 'A tube of light around the crowd', 'Lasers', 4, '#56ff7a'),
  flash('grid', 'Laser grid', 'Crossing lines', 'Lasers', 4, '#56ff7a'),
  flash('scan', 'Laser scan', 'One line sweeps across', 'Lasers', 4, '#56ff7a'),
  flash('burst', 'Laser burst', 'Rays shoot out from the middle', 'Lasers', 2, '#56ff7a'),
  flash('cage', 'Laser cage', 'Upright bars of light', 'Lasers', 4, '#56ff7a'),
  flash('wave', 'Laser wave', 'A rolling carpet of light', 'Lasers', 4, '#56ff7a'),
];

const fire = (what: FxKind, name: string, note: string, led: string, bars: number, shot?: Item['shot']): Item => ({ row: 'fx', what, name, note, shelf: 'Fire and confetti', bars, shot, led });
const fires: Item[] = [
  fire('flame', 'Flames', 'A row of flames. Longer: on every beat', '#ff9a3d', 0, { seconds: 0.55, every: 'beat' }),
  fire('fireball', 'Fireballs', 'The stage explodes', '#ff6a2d', 0, { seconds: 0.6, every: 'bar' }),
  fire('co2', 'CO₂ jets', 'White columns of cold fog', '#dff1ff', 0, { seconds: 1.1, every: 'bar' }),
  fire('spark', 'Sparks', 'Fountains along the stage', '#ffd27a', 2),
  fire('waterfall', 'Waterfall', 'Sparks rain down from the roof', '#ffd27a', 4),
  fire('confetti', 'Confetti', 'It rains paper on everybody', '#ff8fc7', 2),
  fire('streamer', 'Streamers', 'Long ribbons over the crowd', '#ff8fc7', 0, { seconds: 0.4, every: 'bar' }),
  fire('firework', 'Fireworks', 'Shells above the stage. Longer: on every bar', '#ffe28a', 0, { seconds: 0.4, every: 'bar' }),
  fire('comet', 'Comets', 'Glowing trails shoot up', '#ffe28a', 0, { seconds: 0.3, every: 'beat' }),
];

const WALL: Record<string, [name: string, note: string]> = {
  silk: ['Silk', 'Folds of colour that flow very slowly'],
  aurora: ['Northern lights', 'Curtains of light in the night sky'],
  ocean: ['Moonlit sea', 'A full moon over dark, glittering water'],
  nebula: ['Nebula', 'Clouds of colour between the stars'],
  dust: ['Bubbles', 'Soft lights that rise like bubbles'],
  contours: ['Contour lines', 'Like the lines on a map of the mountains'],
  ribbons: ['Ribbons', 'Fine threads of light that sway'],
  smoke: ['Smoke', 'Thick, glowing smoke that rolls upwards'],
  equaliser: ['Equaliser', 'Bars that jump with every sound'],
  rings: ['Rings', 'A new ring spreads out on every beat'],
  stripes: ['Stripes', 'Bold stripes that turn on every bar'],
  truchet: ['Maze', 'Winding paths that keep joining up anew'],
  halftone: ['Dots', 'Printed dots that swell in waves'],
  plane: ['Endless hall', 'A flight between a floor and a ceiling of light'],
  bricks: ['Bricks', 'Other stones light up on every beat'],
  tunnel: ['Tunnel', 'A fast ride through a round tunnel'],
  kaleido: ['Kaleidoscope', 'A mirrored star that never looks the same'],
  burst: ['Burst', 'Comic-book rays that jump twice a beat'],
  blocks: ['Blocks', 'Big and small blocks that flash twice a beat'],
  terrain: ['Mountains', 'A night flight over glowing ridges'],
  squares: ['Squares', 'Frames that turn and fly towards you'],
  eye: ['Eye', 'It watches, it blinks, and it feels the kick'],
  bolt: ['Lightning', 'It strikes twice on every beat'],
  chrome: ['Liquid metal', 'Shiny drops that melt into each other'],
  lattice: ['Neon tubes', 'Crossing bars of light that slide and turn'],
  warp: ['Warp speed', 'Stars race past, faster and faster'],
  iris: ['Closing in', 'Frames that shrink, faster and faster'],
  riser: ['Rising bars', 'They grow and grow as the part goes on'],
  glints: ['Sequins', 'Little squares that catch the light'],
  sun: ['Retro sun', 'An eighties sunset over a neon grid'],
  rays: ['Sunbeams', 'Wide rays, like on an old circus poster'],
  triangles: ['Triangles', 'Neon triangles that fly towards you'],
  gold: ['Glitter rain', 'Glitter pours down in front of wide rays'],
  shells: ['Screen fireworks', 'For rooms where the real ones are not allowed'],
  stars: ['Starry sky', 'And now and then a shooting star'],
  dunes: ['Dunes', 'A desert under a low, bright moon'],
  palms: ['Palm trees', 'A big sun by the sea, and palms that sway'],
  beasts: ['Eyes in the dark', 'Animals that blink, and claws on the snare'],
  mosaic: ['Mosaic', 'Star-shaped tiles that turn with the beat'],
  artwork: ['Cover of the song', 'The picture that came with the song, if it has one'],
};
/** The person's own words on the big screens; what to write is in the clip. */
export const WORDS = 'words';
const walls: Item[] = [
  { row: 'wall', what: WORDS, name: 'Your own words', note: 'Write anything on the big screens', shelf: 'Screens', bars: 2, led: '#ffffff' },
  ...Object.keys(VISUALS).map((what): Item => ({ row: 'wall', what, name: WALL[what]?.[0] ?? what, note: WALL[what]?.[1] ?? 'On the big screens', shelf: 'Screens', bars: 8, led: '#8ad4ff' })),
];

export const ITEMS: Item[] = [...looks, ...tints, ...flashes, ...fires, ...walls];
const INDEX = new Map(ITEMS.map((i) => [`${i.row}/${i.what}`, i]));
export const itemOf = (row: Row, what: string): Item | undefined => INDEX.get(`${row}/${what}`);
/** Colours that are not in the catalogue: from the cover of the song, or mixed by hand. */
export const OWN_TINT = 'own';
export const nameOf = (row: Row, what: string) => (row === 'tint' && what === OWN_TINT ? 'Your own colours' : itemOf(row, what)?.name ?? what);
export const isLaser = (what: string) => itemOf('flash', what)?.shelf === 'Lasers';
