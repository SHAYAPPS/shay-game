import type { SectionKind } from '../audio/analysis/types';
import { clamp } from '../core/math';
import { alone, itemOf, WORDS, type Row } from './catalogue';
import { LEAST, nextId, put, type Clip, type Grid, type Pattern } from './own';

/** Where a moment is being put, and how much room it has. */
export interface Place {
  grid: Grid;
  t: number;
  end: number;
}
/** Several things at once, composed by the crew: drop it on the song, and a whole scene is there. */
export interface Moment {
  id: string;
  name: string;
  note: string;
  led: string;
  /** Kinds of parts it was made for. */
  kinds: SectionKind[];
  /** Bars it lasts at most; it ends with the part of the song it starts in. */
  bars: number;
  make(p: Place): Omit<Clip, 'id'>[];
}

/**
 * The beat from which a scene counts its bars. That is where it is put, unless the song has not found its beat yet:
 * then it is the first bar line to come.
 */
function counted(grid: Grid, t: number): number {
  const b = grid.beat(t);
  const { meter } = grid.map;
  return b < -0.02 ? Math.ceil(b / meter - 0.01) * meter : b;
}

/**
 * What happens when, written down in bars. A place is a number of bars from the start, or below zero back from the end;
 * `beat` is the length of a beat, also in bars.
 */
class Score {
  readonly clips: Omit<Clip, 'id'>[] = [];
  /** How many bars there are. */
  readonly bars: number;
  readonly beat: number;
  private readonly p: Place;
  private readonly from: number;
  constructor(p: Place) {
    this.p = p;
    this.beat = 1 / p.grid.map.meter;
    this.from = counted(p.grid, p.t);
    this.bars = Math.max(1, Math.round((p.grid.beat(p.end) - this.from) * this.beat));
  }
  private at(bar: number): number {
    const { grid, t, end } = this.p;
    return clamp(grid.time((bar < 0 ? grid.beat(end) : this.from) + bar / this.beat), t, end);
  }
  /** Something from one place to another, or to the end. */
  on(row: Row, what: string, from = 0, to = this.bars, more: Partial<Clip> = {}) {
    // Lights, colours and screens are there from the very start, even before the first beat.
    const [t, end] = [from === 0 && alone(row) ? this.p.t : this.at(from), to >= this.bars ? this.p.end : this.at(to)];
    if (end - t > LEAST) this.clips.push({ row, what, t, end, ...more });
    return this;
  }
  /** Looks that take turns, each for a phrase of so many bars. The first one hits hard. */
  looks(list: string[], phrase = 8) {
    // Less than half a phrase at the end is not worth a change.
    const n = Math.max(1, Math.round(this.bars / phrase - 0.01));
    for (let i = 0; i < n; i++) this.on('look', list[i % list.length], i * phrase, i === n - 1 ? this.bars : (i + 1) * phrase, i ? {} : { fade: 0 });
    return this;
  }
  /** One bang of fire or paper. */
  bang(what: string, bar = 0, pat: Pattern = 'all', power = 1) {
    const t = this.at(bar);
    this.clips.push({ row: 'fx', what, t, end: Math.min(this.p.end, t + itemOf('fx', what)!.shot!.seconds), ...(pat !== 'all' && { pat }), ...(power < 1 && { power }) });
    return this;
  }
  /** Do something at a bar, and again every so many bars, for as long as `room` bars are left. */
  every(step: number, from: number, room: number, f: (bar: number, i: number) => void) {
    for (let b = from, i = 0; b <= this.bars - room + 0.01; b += step, i++) f(b, i);
    return this;
  }
}
const scene = (f: (s: Score) => void) => (p: Place) => {
  const s = new Score(p);
  f(s);
  return s.clips;
};

export const MOMENTS: Moment[] = [
  // ---------------------------------------------------------------- drops
  {
    id: 'drop', name: 'Big drop', note: 'A white flash, then flames, fog and every beam at once', led: '#ff8a2a', kinds: ['drop', 'chorus'], bars: 32,
    make: scene((s) => {
      s.looks(['Supernova', 'Crossfire']).on('tint', 'Inferno').on('wall', 'terrain');
      s.on('flash', 'white', 0, s.beat / 2).bang('comet');
      s.every(8, 0, 2, (b) => s.bang('flame', b).bang('co2', b));
      s.every(8, 4, 2, (b) => s.bang('flame', b, 'chase'));
      if (s.bars >= 4) s.on('fx', 'flame', -1, s.bars, { pat: 'alt' });
    }),
  },
  {
    id: 'ice', name: 'Ice cold', note: 'A drop without fire: long blue beams and white fog', led: '#8fd0ff', kinds: ['drop', 'chorus'], bars: 32,
    make: scene((s) => {
      s.looks(['Sweepers', 'Pistons']).on('tint', 'Arctic').on('wall', 'bolt');
      s.on('flash', 'white', 0, s.beat / 2);
      s.every(4, 0, 1, (b, i) => s.bang('co2', b, (['all', 'sides', 'center'] as const)[i % 3]));
      s.every(16, 8, 4, (b) => s.on('flash', 'cage', b, b + 4));
    }),
  },
  {
    id: 'techno', name: 'Warehouse', note: 'Hard, red and white, with strobes and sudden dark', led: '#ff3b4e', kinds: ['drop'], bars: 32,
    make: scene((s) => {
      s.looks(['Machine gun', 'Pistons']).on('tint', 'Blood moon').on('wall', 'blocks');
      s.every(8, 0, 2, (b) => s.bang('co2', b, 'center'));
      // Every fourth bar ends in strobes, and in a beat of nothing.
      s.every(4, 4, 0, (b) => s.on('flash', 'strobe', b - 3 * s.beat, b - s.beat).on('flash', 'black', b - s.beat, b));
    }),
  },
  {
    id: 'fire', name: 'Fire show', note: 'Low red light, and flames that run, jump and explode', led: '#ff5a1f', kinds: ['drop', 'chorus'], bars: 16,
    make: scene((s) => {
      s.on('look', 'Columns', 0, s.bars, { fade: 0 }).on('tint', 'Ember').on('wall', 'smoke');
      const figures: ((b: number) => void)[] = [
        (b) => s.bang('fireball', b).bang('flame', b).bang('flame', b + 2 * s.beat, 'sides'),
        (b) => s.bang('flame', b, 'chase'),
        (b) => s.bang('flame', b, 'chaseback'),
        (b) => s.on('fx', 'flame', b, b + 1, { pat: 'alt' }),
        (b) => s.bang('fireball', b, 'center').bang('comet', b),
        (b) => s.on('fx', 'flame', b, b + 1, { pat: 'sides' }),
        (b) => s.bang('fireball', b, 'sides').on('fx', 'flame', b, b + 1, { pat: 'center' }),
      ];
      s.every(1, 0, 2, (b, i) => figures[i % figures.length](b));
      s.every(4, 1, 2, (b) => s.on('fx', 'spark', b, b + 1));
      s.on('fx', 'flame', -1);
    }),
  },
  {
    id: 'lasers', name: 'Laser show', note: 'A dark stage, and a new laser picture every few bars', led: '#56ff7a', kinds: ['drop', 'break', 'bridge', 'chorus'], bars: 32,
    make: scene((s) => {
      s.on('look', 'Only screens', 0, s.bars, { fade: 0 }).on('tint', 'Acid').on('wall', 'beasts');
      const step = s.bars > 16 ? 4 : s.bars > 3 ? 2 : 1;
      const n = Math.max(1, Math.floor(s.bars / step));
      s.every(step, 0, step, (b, i) => s.on('flash', i === n - 1 ? 'burst' : ['fan', 'cage', 'sheet', 'grid', 'tunnel', 'scan', 'wave'][i % 7], b, i === n - 1 ? s.bars : b + step));
    }),
  },
  {
    id: 'white', name: 'White-out', note: 'Nothing but white light and white fog, for one huge moment', led: '#ffffff', kinds: ['drop', 'chorus'], bars: 8,
    make: scene((s) => {
      s.on('look', 'Cathedral', 0, s.bars, { fade: 0 }).on('tint', 'White heat').on('wall', 'rays');
      s.every(2, 0, 1, (b) => s.on('flash', 'white', b, b + (b ? 1 : 2) * s.beat));
      s.every(4, 0, 2, (b) => s.bang('co2', b));
      if (s.bars >= 4) s.on('flash', 'strobe', -1);
    }),
  },
  // ---------------------------------------------------------------- choruses
  {
    id: 'sing', name: 'Everybody sings', note: 'Big, warm and golden, with light on the crowd', led: '#ffc64a', kinds: ['chorus'], bars: 32,
    make: scene((s) => {
      s.looks(['Anthem', 'Golden hour']).on('tint', 'Gold').on('wall', 'gold');
      s.every(4, 0, 1, (b) => s.on('flash', 'blind', b, b + 2 * s.beat));
      s.on('fx', 'confetti', 0, 2);
      if (s.bars >= 8) s.on('fx', 'spark', -4);
    }),
  },
  {
    id: 'party', name: 'Carnival', note: 'Ribbons, confetti and every colour there is', led: '#ff5fae', kinds: ['chorus', 'drop'], bars: 32,
    make: scene((s) => {
      s.looks(['Golden hour', 'Big wave']).on('tint', 'Miami').on('wall', 'kaleido');
      // Paper only shows its colours with light on it from the front.
      s.every(8, 0, 2, (b) => s.bang('streamer', b).on('fx', 'confetti', b + s.beat, b + 3).on('flash', 'blind', b, b + 2));
      s.every(8, 4, 2, (b) => s.bang('comet', b));
    }),
  },
  {
    id: 'finale', name: 'Grand finale', note: 'Fireworks, a waterfall of sparks, and paper to the last beat', led: '#ffe28a', kinds: ['chorus', 'drop', 'outro'], bars: 32,
    make: scene((s) => {
      const half = s.bars / 2;
      // The second half leaves the sky to the fireworks.
      s.on('look', 'Cathedral', 0, half, { fade: 0 }).on('look', 'Golden hour', half).on('tint', 'Royal').on('wall', 'shells');
      s.on('flash', 'white', 0, s.beat / 2).bang('flame').bang('comet');
      s.on('fx', 'firework', half).on('fx', 'waterfall', half).on('fx', 'confetti', half);
      s.bang('flame', -s.beat).bang('comet', -s.beat);
    }),
  },
  // ---------------------------------------------------------------- on the way there
  {
    id: 'build', name: 'Build-up', note: 'Everything closes in, faster and faster, then one beat of dark', led: '#ff9a3d', kinds: ['build'], bars: 16,
    make: scene((s) => {
      const half = s.bars >= 8 ? s.bars / 2 : 0;
      s.on('look', 'Rise', 0, half).on('wall', 'iris', 0, half).on('look', 'Converge', half).on('wall', 'riser', half);
      s.on('tint', 'Sunset');
      if (s.bars >= 4) s.on('fx', 'spark', -2, s.bars - s.beat, { pat: 'runway' });
      s.on('flash', 'strobe', -1, s.bars - s.beat).on('flash', 'black', -s.beat);
    }),
  },
  {
    id: 'breath', name: 'Hold your breath', note: 'Less and less light, then a whole bar of nothing', led: '#ff2d55', kinds: ['build', 'bridge', 'break'], bars: 16,
    make: scene((s) => {
      const half = s.bars / 2;
      const quiet = s.bars >= 4 ? 1 : 2 * s.beat;
      s.on('look', 'Halo', 0, half).on('look', 'Only screens', half).on('tint', 'Blood moon').on('wall', 'iris');
      s.on('flash', 'scan', half, s.bars - quiet).on('flash', 'black', -quiet);
    }),
  },
  // ---------------------------------------------------------------- verses and calm parts
  {
    id: 'drive', name: 'Night drive', note: 'Neon lights that roll along with the bass', led: '#a25bff', kinds: ['verse'], bars: 32,
    make: scene((s) => {
      s.looks(['Pulse', 'Chaser']).on('tint', 'Ultraviolet').on('wall', 'sun');
    }),
  },
  {
    id: 'phones', name: 'Phones up', note: 'Moonlight, stars, and thousands of little lights', led: '#5f9bff', kinds: ['break', 'bridge', 'verse'], bars: 32,
    make: scene((s) => {
      s.on('look', 'Moonlight').on('tint', 'Deep sea').on('wall', 'stars');
    }),
  },
  {
    id: 'north', name: 'Northern lights', note: 'Slow waves of green, and drones above the stage', led: '#3dffa8', kinds: ['break', 'bridge', 'intro'], bars: 32,
    make: scene((s) => {
      s.on('look', 'Aurora').on('tint', 'Emerald').on('wall', 'aurora');
      if (s.bars >= 8) s.on('fx', 'spark', -4, s.bars, { pat: 'runway', power: 0.4 });
    }),
  },
  // ---------------------------------------------------------------- first and last
  {
    id: 'open', name: 'Curtain up', note: 'A dark stage, a few searchlights, and there it is', led: '#dff1ff', kinds: ['intro'], bars: 16,
    make: scene((s) => {
      const half = s.bars / 2;
      // It starts in black and white; the colours arrive with the stage.
      s.on('look', 'Searchlights', 0, half, { fade: 0 }).on('tint', 'White heat', 0, half).on('wall', 'stars', 0, half);
      s.on('look', 'Reveal', half).on('tint', 'Midnight', half).on('wall', 'nebula', half);
      s.bang('comet', -s.beat);
    }),
  },
  {
    id: 'bye', name: 'Last goodbye', note: 'Warm light that goes out lamp by lamp', led: '#ffb27a', kinds: ['outro'], bars: 32,
    make: scene((s) => {
      const q = s.bars / 4;
      s.on('look', 'Farewell', 0, 2 * q).on('look', 'Farewell', 2 * q, 3 * q, { power: 0.4 }).on('look', 'Only screens', 3 * q);
      s.on('tint', 'Rose').on('wall', 'dust');
      s.on('fx', 'waterfall', 0, 2 * q).on('flash', 'black', -s.beat);
    }),
  },
];

/** How long a moment would last here. */
export function room(grid: Grid, m: Moment, t: number): number {
  const s = grid.section(t);
  const most = grid.time(counted(grid, t) + m.bars * grid.map.meter);
  return Math.min(grid.map.duration, s && s.end - t > grid.barLen ? Math.min(most, s.end) : most);
}
/** Take some rows out of a stretch of the plan. What began just before it may finish. */
function clear(clips: Clip[], rows: Row[], from: number, to: number): Clip[] {
  const out: Clip[] = [];
  let id = nextId(clips);
  for (const c of clips) {
    if (!rows.includes(c.row) || c.end <= from + 0.004 || c.t >= to - 0.004 || (c.t < from - 0.004 && c.end - c.t < 1.5)) {
      out.push(c);
      continue;
    }
    const before = from - c.t > LEAST;
    if (before) out.push({ ...c, end: from });
    if (c.end - to > LEAST) out.push({ ...c, id: before ? id++ : c.id, t: to });
  }
  return out;
}
/**
 * Put a whole moment into a plan. It is a scene of its own: fire and flashes that were in its place make room for it, so
 * that one moment can be tried after the other. Only words somebody has written stay on the screens.
 */
export function lay(grid: Grid, clips: Clip[], m: Moment, t: number): Clip[] {
  const p: Place = { grid, t, end: room(grid, m, t) };
  let out = clear(clips, ['flash', 'fx'], p.t, p.end);
  // Numbers of clips that are gone are not used again, so that everybody can tell the new ones.
  const first = nextId(clips);
  for (const c of m.make(p)) if (c.end - c.t > 0.02 && c.t < p.end - 0.02) out = put(out, { ...c, id: Math.max(first, nextId(out)) });
  for (const c of clips) if (c.what === WORDS && c.end > p.t && c.t < p.end) out = put(out, c);
  return out;
}
export const momentsFor = (kind: SectionKind) => MOMENTS.filter((m) => m.kinds.includes(kind));
