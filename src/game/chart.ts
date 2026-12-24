import { clamp, lerp, mod, sat } from '../core/math.ts';
import { GRID, type Section, type SectionKind, type SongMap } from '../audio/analysis/types.ts';

/** Beams, strobes, lasers, pyro. */
export type Lane = 0 | 1 | 2 | 3;
/**
 * The desk from left to right. Beams and strobes lie under the two strongest fingers; what the crew buys later
 * goes to the outside, so no button ever changes its place.
 */
export const DESK: readonly Lane[] = [3, 0, 1, 2];
const leftHand = (l: Lane) => l === 3 || l === 0;
/** The big button, across all lanes. */
export const BIG = 4;
export type Level = 'easy' | 'normal' | 'hard';
export const LEVELS: Level[] = ['easy', 'normal', 'hard'];

export interface Note {
  /** Seconds. */
  t: number;
  /** Same as `t` for a tap; later for a note that is held. */
  end: number;
  lane: Lane | typeof BIG;
  kind: SectionKind;
  /** 0..1 how much this moment weighs in the music. */
  power: number;
}

export interface Chart {
  level: Level;
  lanes: Lane[];
  /** In order of time. */
  notes: Note[];
}

interface Rules {
  /** Notes per second in an ordinary stretch. */
  rate: number;
  /** Finest step, in parts of a tap unit. */
  split: 1 | 2 | 4;
  /** Closest two notes may come, in seconds. */
  gap: number;
  /** Closest two notes in one lane may come. */
  same: number;
  /** Most steps in a row. */
  run: number;
  /** Share of strong moments played with two hands. */
  pairs: number;
}
const RULES: Record<Level, Rules> = {
  easy: { rate: 1.05, split: 1, gap: 0.34, same: 0.34, run: 8, pairs: 0 },
  normal: { rate: 1.95, split: 2, gap: 0.16, same: 0.2, run: 4, pairs: 0.3 },
  hard: { rate: 3.3, split: 4, gap: 0.088, same: 0.15, run: 5, pairs: 0.75 },
};

/** How busy each part of a song should feel, compared with a verse. */
const BUSY: Record<SectionKind, number> = { intro: 0.66, verse: 0.94, build: 1, drop: 1.22, chorus: 1.18, break: 0.56, bridge: 0.66, outro: 0.62 };
const isPeak = (k: SectionKind) => k === 'drop' || k === 'chorus';

export interface ChartOptions {
  /** The song is joined here, in the middle of a mix: nothing to do before. */
  start?: number;
  /** The song stops here, on one last big moment. */
  end?: number | null;
  level: Level;
  /** Which lanes the crew has gear for. */
  lanes: Lane[];
}

/**
 * Turn a learned song into something to play. Notes sit on the beat grid where the music really has something. The
 * rhythm of a section comes from all its repeats together, so a returning chorus plays like the chorus, bent a little
 * towards what each bar does by itself.
 */
export function writeChart(map: SongMap, opt: ChartOptions): Chart {
  const rules = RULES[opt.level];
  const lanes = [...opt.lanes].sort((a, b) => a - b);
  const desk = DESK.filter((l) => lanes.includes(l));
  const { beats, meter, downbeat } = map;
  const nb = beats.length;
  const T = 60 / map.bpm;
  // Count so that one tap lasts about half a second, whatever the tempo says.
  const unit = T < 0.36 && meter % 2 === 0 ? 2 : T >= 0.72 ? 0.5 : 1;
  const U = unit * T;
  const timeOf = (beat: number) => {
    const i = clamp(Math.floor(beat), 0, nb - 1);
    const next = i + 1 < nb ? beats[i + 1] : beats[i] + T;
    return beats[i] + (beat - i) * (next - beats[i]);
  };
  /** Where the hit at this place in the count really falls. A machine is on time; a drummer leans a little. */
  const lean = (beat: number) => {
    const d = map.late?.[Math.round(beat * GRID)] ?? 0;
    return (d / 1000) * sat((Math.abs(d) - 7) / 9);
  };
  const when = (beat: number) => timeOf(beat) + lean(beat);

  // ---------------------------------------------------------------- what the music does at each step
  const top = [1, 1, 1];
  for (let q = 0; q < 3; q++) {
    const v: number[] = [];
    for (let i = 0; i < nb; i++) v.push(map.grid[i * GRID * 3 + q]);
    v.sort((a, b) => a - b);
    top[q] = Math.max(24, v[Math.floor(v.length * 0.86)] ?? 24);
  }
  /** Strength of band q around a place in the song, looking `w` steps to each side. */
  const hit = (beat: number, q: number, w: number) => {
    const c = Math.round(beat * GRID);
    let m = 0;
    for (let k = -w; k <= w; k++) {
      const i = c + k;
      if (i < 0 || i >= nb * GRID) continue;
      m = Math.max(m, map.grid[i * 3 + q] * (1 - (0.3 * Math.abs(k)) / (w + 1)));
    }
    return Math.min(1.15, m / top[q]);
  };
  const weigh = (beat: number, w: number) => 0.4 * hit(beat, 0, w) + 0.34 * hit(beat, 1, w) + 0.26 * hit(beat, 2, w);
  const loudAt = (t: number) => map.loud[clamp(Math.round(t * map.fps), 0, map.loud.length - 1)] ?? 0;
  const stopped = (t: number) => map.stops.some(([a, b]) => t > a - 0.04 && t < b - 0.05) || !!map.rests?.some(([a, b]) => t > a && t < b);
  // Nothing before the ears and hands are ready.
  let first = opt.start ?? 2.4;
  while (!opt.start && first < map.duration * 0.5 && loudAt(first) < 14) first += 0.1;
  let final = map.duration - 0.8;
  while (final > map.duration * 0.6 && loudAt(final) < 12) final -= 0.1;

  const notes: Note[] = [];
  const S = map.sections;

  // ---------------------------------------------------------------- the big moments
  const bigs: number[] = [];
  const big = (t: number, kind: SectionKind, power: number, room: number) => {
    if (t < first || t > final - 0.5 || stopped(t) || bigs.some((b) => Math.abs(b - t) < room)) return;
    let i = 0;
    while (i + 1 < nb && beats[i + 1] <= t + 0.01) i++;
    if (Math.abs(beats[i] - t) < 0.02) t += lean(i);
    bigs.push(t);
    notes.push({ t, end: t, lane: BIG, kind, power });
  };
  const partAt = (t: number) => S.find((s) => t >= s.start - 0.05 && t < s.end - 0.05) ?? S[S.length - 1];
  for (const d of map.drops) big(d, partAt(d)?.kind ?? 'drop', 1, 4);
  S.forEach((s, i) => {
    if (isPeak(s.kind) && i > 0) big(s.start, s.kind, isPeak(S[i - 1].kind) ? 0.7 : 0.9, 7);
  });
  // Long peaks get another one wherever a new phrase really lands.
  for (const s of S) {
    if (!isPeak(s.kind)) continue;
    const every = T * meter * 8 > 11 ? 8 : 16;
    for (let b = every; b < s.bars - 2; b += every) {
      const at = downbeat + (s.bar + b) * meter;
      if (weigh(at, 1) > 0.62) big(timeOf(at), s.kind, 0.6, 10);
    }
  }
  const nearBig = (t: number, before: number, after: number) => bigs.some((b) => t > b - before && t < b + after);

  // ---------------------------------------------------------------- section by section
  /** What sections that sound alike usually do, two bars at a time. */
  const shared = new Map<string, Float32Array>();
  let turn = 0;

  S.forEach((s, si) => {
    const b0 = downbeat + s.bar * meter;
    const { step, thirds } = pickStep(s);
    const w = step * GRID >= 6 ? 1 : 0;
    const size = thirds || meter % 2 ? 6 : 8;
    const len = size * step;
    const total = s.bars * meter;
    const span = Math.max(len, 2 * meter);
    const per = Math.round(span / step);
    const split = Math.round(unit / step);
    const stepT = step * T;

    const key = `${s.kind}${s.group}/${per}`;
    let usual = shared.get(key);
    if (!usual) {
      usual = new Float32Array(per);
      let n = 0;
      for (const o of S) {
        if (o.group !== s.group || o.kind !== s.kind) continue;
        for (let b = 0; b + span <= o.bars * meter; b += span, n++) for (let k = 0; k < per; k++) usual[k] += weigh(downbeat + o.bar * meter + b + k * step, w);
      }
      for (let k = 0; k < per; k++) usual[k] /= Math.max(1, n);
      shared.set(key, usual);
    }

    const soft = !isPeak(s.kind) && s.kind !== 'build' && (s.energy < 0.34 || ((s.kind === 'break' || s.kind === 'bridge') && s.energy < 0.6));
    const winding = s.kind === 'build' && !!S[si + 1] && isPeak(S[si + 1].kind);
    const windBeats = Math.max(meter, Math.round(1.7 / T));

    // Long notes carry the quiet parts: one hand holds, the other one plays.
    const held: { lane: Lane; t: number; end: number }[] = [];
    if (soft || (s.kind === 'build' && opt.level !== 'easy')) {
      const reach = Math.max(meter, Math.ceil(3.4 / T / meter) * meter);
      const until = s.kind === 'build' ? total / 2 : total;
      for (let b = 0; b + reach * 0.6 < until; b += reach) {
        const own = lanes.length > 2 ? [0, 2] : [0, 1];
        const lane = lanes[own[turn % own.length]];
        const t = when(b0 + b);
        const end = Math.min(timeOf(b0 + b + Math.min(reach, total - b) * 0.75), final);
        if (end - t < 0.9 || t < first || stopped(t) || stopped(end) || nearBig(end, 0.6, 0.1) || nearBig(t, 0.5, 0.5) || loudAt(t + 0.1) < 10) continue;
        turn++;
        held.push({ lane, t, end });
        notes.push({ t, end, lane, kind: s.kind, power: 0.5 });
      }
    }
    const holding = (t: number, room = 0.25) => held.find((h) => t > h.t - room && t < h.end + room);

    let back: Lane | -1 = -1;
    let backT = -9;
    let runs = 0;
    let before = 0;
    const kept: number[] = [];
    for (let b = 0, ci = 0; b < total - 0.01; b += len, ci++) {
      const from = b0 + b;
      const steps = Math.min(size, Math.round((total - b) / step));
      const p = b / total;
      let rate = rules.rate * BUSY[s.kind] * lerp(0.74, 1.12, s.energy);
      if (s.kind === 'build') rate *= lerp(0.65, 1.3, p);
      if (soft) rate *= opt.level === 'easy' ? 0.45 : 0.72;
      const want = rate * steps * stepT;

      const v: number[] = [];
      for (let k = 0; k < steps; k++) {
        const beat = from + k * step;
        const t = timeOf(beat);
        const bad =
          t < first || t > final || stopped(t) || nearBig(t, U * (opt.level === 'hard' ? 0.45 : 0.95), U * 0.45) ||
          (winding && b + k * step >= total - windBeats - 0.01) || (held.some((h) => Math.abs(h.t - t) < 0.05) && opt.level !== 'hard') ||
          (opt.level === 'easy' && !!holding(t, 0.2));
        const mine = weigh(beat, w);
        const often = usual[Math.round(b / step + k) % per];
        // Silence stays silent.
        v.push(bad || (mine < 0.08 && often < 0.3) ? -9 : 0.55 * often + 0.5 * mine);
      }
      const pick = figure(v, {
        want, split, rules, thirds, tight: stepT < rules.gap, before, last: kept[ci - Math.round(span / len)] ?? -1,
        one: (k) => mod(b + k * step, meter) < 0.01,
      });
      kept[ci] = pick;
      before = (pick >> (steps - 1)) & 1;
      const taken: { beat: number; t: number }[] = [];
      for (let k = 0; k < steps; k++) if ((pick >> k) & 1) taken.push({ beat: from + k * step, t: when(from + k * step) });
      if (winding && b + len >= total - 0.01) wind(b0 + total, taken);

      // ------------------------------------------------------------ which button?
      for (const c of taken) {
        const lo = hit(c.beat, 0, w);
        const mi = hit(c.beat, 1, w);
        const hi = hit(c.beat, 2, w);
        const at = c.beat - b0;
        const pos = mod(at, meter);
        const even = Math.abs(pos / unit - Math.round(pos / unit)) < 0.01;
        const odd = Math.round(pos / unit) % 2 === 1;
        // The start of a phrase, a kick, a snare, or something in between.
        const role = even ? (mod(at, meter * 2) < 0.01 ? 3 : odd && mi + hi > lo * 0.8 ? 1 : 0) : 2;
        const dt = c.t - backT;
        const phrase = Math.floor(at / (meter * 4));
        let lane = laneFor(role, isPeak(s.kind), phrase + s.group, lanes, lo, hi);
        if (back >= 0 && dt < 0.19) {
          // Quick runs roll across the desk.
          const i = desk.indexOf(back as Lane);
          const dir = phrase % 2 ? -1 : 1;
          lane = desk[mod(i + dir, desk.length)];
        }
        const h = holding(c.t);
        if (h && h.lane === lane) lane = other(lane, lanes, [h.lane]);
        if (lane === back) {
          runs++;
          if (dt < rules.same || (runs >= 3 && dt < 0.5) || runs >= 6) {
            lane = other(lane, lanes, h ? [h.lane] : []);
            runs = 0;
          }
        } else runs = 0;
        if (h && h.lane === lane) continue;
        const n: Note = { t: c.t, end: c.t, lane, kind: s.kind, power: sat(0.35 * lo + 0.35 * mi + 0.3 * hi) };
        notes.push(n);
        // Strong moments of a peak are for two hands.
        if (rules.pairs && isPeak(s.kind) && !h && lanes.length > 2 && dt > rules.same && (role === 3 || (opt.level === 'hard' && role === 1))) {
          const chance = role === 3 ? rules.pairs + 0.2 : rules.pairs * 0.6;
          if (hashOf(s.group, Math.round(mod(at, span) * 4)) < chance) notes.push({ ...n, lane: pairOf(lane, lanes) });
        }
        back = lane;
        backT = c.t;
      }
    }
  });

  let list = tidy(notes, rules);
  const { end } = opt;
  if (end) {
    list = list.filter((n) => n.t < end - 0.3).map((n) => ({ ...n, end: Math.min(n.end, end - 0.25) }));
    list.push({ t: end, end, lane: BIG, kind: 'drop', power: 1 });
  }
  return { level: opt.level, lanes, notes: list };

  /** Straight or swung: does this section fall into halves or into thirds? In beats. */
  function pickStep(q: Section) {
    const fine = unit / rules.split;
    if (rules.split === 1) return { step: fine, thirds: false };
    let third = 0;
    let half = 0;
    let quarter = 0;
    for (let b = q.bar * meter; b < (q.bar + q.bars) * meter; b += unit) {
      const at = downbeat + b;
      if (at + unit > nb) break;
      third += Math.max(weigh(at + (unit * 2) / 3, 0), 0.6 * weigh(at + unit / 3, 0));
      half += weigh(at + unit / 2, 0);
      quarter += Math.max(weigh(at + unit / 4, 0), weigh(at + (unit * 3) / 4, 0));
    }
    const thirds = third > half * 1.25 && third > quarter * 1.1;
    return { step: thirds ? unit / 3 : fine, thirds };
  }
  /** Winding up to a drop: taps that come closer and closer. */
  function wind(end: number, taken: { beat: number; t: number }[]) {
    const bar = Math.max(meter, Math.round(1.7 / T));
    const a = end - bar;
    const parts = opt.level === 'easy' ? [unit, unit] : opt.level === 'normal' ? [unit, unit / 2] : [unit / 2, unit / 4];
    for (let half = 0; half < 2; half++)
      for (let q = a + (half * bar) / 2; q < a + ((half + 1) * bar) / 2 - 0.01; q += parts[half]) {
        const t = timeOf(q);
        if (t < first || stopped(t) || nearBig(t, Math.max(U * 0.7, 0.32), 0.2)) continue;
        taken.push({ beat: q, t });
      }
  }
}

interface Shape {
  want: number;
  split: number;
  rules: Rules;
  thirds: boolean;
  /** Neighbouring steps are too close together for this level. */
  tight: boolean;
  /** The step just before was played. */
  before: number;
  /** What the same place in the last phrase had, or -1. */
  last: number;
  one(k: number): boolean;
}
/**
 * Choose the rhythm of one bar: out of every possible one, the best mix of following the music, being about as busy as
 * wanted, repeating what came before, and lying well under the hands. One bit per step.
 */
function figure(v: number[], o: Shape): number {
  const n = v.length;
  let best = 0;
  let top = -1e9;
  for (let f = 0; f < 1 << n; f++) {
    let s = 0;
    let c = 0;
    let run = o.before;
    for (let k = 0; k < n; k++) {
      if (!((f >> k) & 1)) {
        run = 0;
        continue;
      }
      if (v[k] < -1) {
        s = -1e9;
        break;
      }
      const prev = k ? (f >> (k - 1)) & 1 : o.before;
      const next = (f >> (k + 1)) & 1;
      if (o.tight && prev) {
        s = -1e9;
        break;
      }
      const main = k % o.split === 0;
      const half = o.split === 4 && k % 2 === 0;
      s += v[k] - 0.5 + (main ? (o.split === 1 ? 0.27 : 0.4) : half ? 0.14 : 0) + (o.one(k) ? 0.22 : 0);
      // A note off the beat wants company, or a clear reason.
      if (!main && !prev && !next && !o.tight) s -= half ? 0.12 : k >= 3 && (f >> (k - 3)) & 1 && v[k] > 0.62 ? 0.1 : 0.6;
      if (++run > o.rules.run) s -= 0.35;
      c++;
    }
    if (s < -1e8) continue;
    s -= 0.13 * (c - o.want) ** 2;
    if (o.last >= 0) {
      const same = ~(f ^ o.last);
      for (let k = 0; k < n; k++) if ((same >> k) & 1) s += 0.09;
    }
    if (s > top) {
      top = s;
      best = f;
    }
  }
  return best;
}

const hashOf = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Buttons for a kick, a snare, what lies between, and the start of a phrase, for four phrases in a row. */
const QUIET: Lane[][] = [[0, 1, 2, 3], [0, 1, 2, 0], [0, 2, 1, 3], [0, 1, 2, 0]];
const LOUD: Lane[][] = [[0, 1, 2, 3], [3, 1, 0, 3], [0, 2, 1, 3], [3, 1, 2, 3]];
const THREE: Lane[][] = [[0, 1, 2, 0], [0, 1, 2, 2], [0, 2, 1, 0], [2, 1, 0, 2]];
/** Which button suits this kind of hit, among those there are. */
function laneFor(role: number, loud: boolean, phrase: number, lanes: Lane[], low: number, high: number): Lane {
  const n = lanes.length;
  if (n === 1) return lanes[0];
  if (n === 2) return lanes[role === 1 ? 1 : role === 2 ? (high > low ? 1 : 0) : 0];
  const p = phrase % 4;
  if (n === 3) return lanes[THREE[p][role]];
  return (loud ? LOUD : QUIET)[p][role];
}
/** The next free button, on the other hand if possible. */
function other(lane: Lane, lanes: Lane[], busy: Lane[]): Lane {
  const left = leftHand(lane);
  const free = lanes.filter((l) => l !== lane && !busy.includes(l));
  return free.find((l) => leftHand(l) !== left) ?? free[0] ?? lane;
}
function pairOf(lane: Lane, lanes: Lane[]): Lane {
  const want: Lane[] = lane === 0 ? [2, 1] : lane === 1 ? [0, 3] : lane === 2 ? [0, 3] : [1, 2];
  return want.find((l) => lanes.includes(l)) ?? lanes[0];
}

/** Long recordings stop at a good moment: the end of a peak, about four minutes in at most. */
export function cutFor(map: SongMap, most = 255): number | null {
  if (map.marks?.cut) return map.marks.cut;
  if (map.duration <= most + 20) return null;
  let best: number | null = null;
  let top = -1;
  const look = (t: number, v: number) => {
    if (t < 140 || t > most) return;
    const q = v + (0.8 * t) / most;
    if (q > top) [top, best] = [q, t];
  };
  map.sections.forEach((s, i) => {
    const was = map.sections[i - 1];
    if (was) look(s.start, (isPeak(was.kind) ? 1 : 0) - (isPeak(s.kind) ? 0.4 : 0));
    if (isPeak(s.kind)) for (let b = 16; b < s.bars - 4; b += 16) if (s.bar + b < map.bars.length) look(map.bars[s.bar + b], 0.75);
  });
  return best;
}

/** Put notes in order and make sure hands can do it. */
function tidy(notes: Note[], r: Rules): Note[] {
  notes.sort((a, b) => a.t - b.t || b.end - a.end || a.lane - b.lane);
  const free = [-9, -9, -9, -9, -9];
  const out: Note[] = [];
  // Nothing crowds a big moment, and what lies too close together loses its weaker half.
  const bigs = notes.filter((n) => n.lane === BIG).map((n) => n.t);
  const near = Math.max(0.094, r.gap * 0.86);
  const crowded = (n: Note) => n.lane !== BIG && bigs.some((b) => Math.abs(b - n.t) < near);
  for (const n of notes) {
    if (n.t < free[n.lane] || crowded(n)) continue;
    const was = out[out.length - 1];
    if (was && n.t - was.t > 0.01 && n.t - was.t < near && was.lane !== BIG && n.lane !== BIG) {
      if (was.end > was.t || n.end > n.t || was.power >= n.power || (out[out.length - 2]?.t ?? -9) > was.t - 0.01) continue;
      out.pop();
      free[was.lane] = -9;
    }
    let same = 0;
    let clash = false;
    for (let i = out.length - 1; i >= 0 && n.t - out[i].t < 0.01; i--) {
      same++;
      clash ||= out[i].lane === BIG || out[i].lane === n.lane;
    }
    if (same >= 2 || clash) continue;
    out.push(n);
    free[n.lane] = n.end + (n.end > n.t ? 0.24 : r.same * 0.98);
  }
  return out;
}
