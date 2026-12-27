import { lerp, Rng, sat } from '../core/math';
import type { Section, SongMap, Style } from '../audio/analysis/types';
import { hold, LOOKS, SPECIAL, type LookMaker } from './looks';
import { choosePalettes, tint } from './palettes';
import type { Cue, FxEvent, FxKind, Layer, Look, Palette, ShotStyle, ShowNotes, ShowPlan } from './types';

export interface DesignOptions {
  /** Same seed, same show. Change it for a new take on the same song. */
  seed: number;
  /** Colours taken from the album art. */
  art?: Palette | null;
  /** Wishes for this very song. */
  notes?: ShowNotes | null;
}

type Taste = Partial<Record<FxKind, number>>;
const TASTE: Record<Style, Taste> = {
  electronic: { flame: 1, co2: 1, spark: 0.55, confetti: 0.9, streamer: 0.5, firework: 0.9, comet: 0.8, waterfall: 0.4, fireball: 0.6 },
  hiphop: { flame: 0.9, co2: 1.2, spark: 0.4, confetti: 0.6, streamer: 0.3, firework: 0.6, comet: 0.5, fireball: 0.9 },
  rock: { flame: 1.25, co2: 0.25, spark: 0.6, confetti: 0.6, streamer: 0.4, firework: 0.95, comet: 0.9, waterfall: 0.4, fireball: 1.1 },
  pop: { flame: 0.55, co2: 0.6, spark: 1, confetti: 1.2, streamer: 1.1, firework: 0.9, comet: 0.6, waterfall: 0.7, fireball: 0.2 },
  ballad: { flame: 0.12, co2: 0, spark: 1, confetti: 1, streamer: 0.5, firework: 0.8, comet: 0.2, waterfall: 1.1, fireball: 0 },
  ambient: { flame: 0, co2: 0, spark: 0.4, confetti: 0.3, streamer: 0, firework: 0.4, comet: 0, waterfall: 0.7, fireball: 0 },
};

const isPeak = (s: Section) => s.kind === 'drop' || s.kind === 'chorus';

/** Every look by the name it goes by. */
export const BY_NAME = new Map([...Object.values(LOOKS).flat(), ...SPECIAL].map((m: LookMaker) => [m(new Rng(1), 0.9).name, m]));

/**
 * Write a complete cue sheet for a song: which look runs when, in which colours, how each phrase
 * ends, and where the pyro goes. Everything lands on bar lines the analyser found.
 */
export function designShow(map: SongMap, opt: DesignOptions): ShowPlan {
  const rng = new Rng(opt.seed);
  const wish = opt.notes ?? {};
  const set = choosePalettes(rng, map.mood, map.drive, opt.art ?? null);
  for (const k of ['main', 'peak', 'peak2', 'calm'] as const) if (wish.colours?.[k]) set[k] = tint(wish.colours[k], 'Made for this song');
  const taste = { ...TASTE[map.style], ...wish.taste };
  const soft = map.style === 'ballad' || map.style === 'ambient';
  const beatT = 60 / map.bpm;
  const barT = beatT * map.meter;
  const lastBar = map.bars.length - 1;
  const barAt = (i: number) => (i <= lastBar ? map.bars[Math.max(0, i)] : map.bars[lastBar] + (i - lastBar) * barT);
  const beatOf = (t: number) => {
    let a = 0;
    let b = map.beats.length - 1;
    if (b < 1 || t <= map.beats[0]) return 0;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (map.beats[m] <= t + 0.01) a = m;
      else b = m;
    }
    return t - map.beats[a] > map.beats[b] - t ? b : a;
  };

  const S = map.sections;
  const peaks = S.filter(isPeak);
  const finale = peaks[peaks.length - 1] ?? null;
  const biggest = peaks.reduce<Section | null>((a, s) => (!a || s.energy * (1 + 0.12 * (s.start / map.duration)) > a.energy * (1 + 0.12 * (a.start / map.duration)) ? s : a), null);
  const peakRank = (s: Section) => (peaks.length > 1 ? peaks.indexOf(s) / (peaks.length - 1) : 1);
  const isDropMark = (t: number) => map.drops.some((d) => Math.abs(d - t) < 0.4);

  // Each kind of section keeps its signature, so a returning chorus is recognised as the chorus.
  const sign = new Map<number, { make: LookMaker[]; pal: Palette; visual: number }>();
  const used: Record<string, LookMaker[]> = {};
  const fresh = (family: keyof typeof LOOKS, memory: number) => rng.pickFresh(LOOKS[family] as LookMaker[], (used[family] ??= []), memory);

  /** How many different sections of a kind there have been so far. */
  const groups: Partial<Record<Section['kind'], number>> = {};
  const shown: Partial<Record<Section['kind'], number>> = {};
  const peakPals = [set.peak, set.main, set.peak2];
  let peakPal = 0;
  const signature = (s: Section) => {
    let v = sign.get(s.group);
    if (v) return v;
    let family: keyof typeof LOOKS;
    let pal: Palette;
    switch (s.kind) {
      case 'drop':
        family = map.style === 'ambient' ? 'chorus' : 'peak';
        pal = peakPals[peakPal++ % 3];
        break;
      case 'chorus':
        family = 'chorus';
        pal = peakPals[peakPal++ % 3];
        break;
      case 'build':
        family = 'build';
        pal = set.main;
        break;
      case 'break':
      case 'bridge':
        family = 'calm';
        pal = set.calm;
        break;
      case 'intro':
        family = 'intro';
        pal = set.main;
        break;
      case 'outro':
        family = 'outro';
        pal = set.calm;
        break;
      default:
        family = (soft && s.energy < 0.5) || s.energy < 0.22 ? 'calm' : 'groove';
        pal = set.main;
    }
    const n = LOOKS[family].length;
    v = { make: [fresh(family, Math.min(3, n - 1)), fresh(family, Math.min(3, n - 1)), fresh(family, Math.min(3, n - 1))], pal, visual: rng.int(0, 9999) };
    const asked = (wish.looks?.[s.kind] ?? []).map((q) => BY_NAME.get(q)).filter((q): q is LookMaker => !!q);
    if (asked.length) {
      const k = (groups[s.kind] = (groups[s.kind] ?? -1) + 1);
      v.make = [0, 1, 2].map((i) => asked[(k + i) % asked.length]);
    }
    sign.set(s.group, v);
    return v;
  };

  const cues: Cue[] = [];
  const fast = map.bpm > 148;

  S.forEach((s, si) => {
    const sig = signature(s);
    const next = S[si + 1];
    const peak = isPeak(s);
    const intoPeak = !!next && isPeak(next) && !peak;
    // Hold something back early on; spend everything at the end.
    const share = peak ? lerp(0.74, 1, Math.max(peakRank(s), s === biggest ? 1 : 0)) : s.kind === 'build' ? 1 : lerp(0.7, 1, s.energy);

    // Break long sections into phrases.
    const size = s.kind === 'build' ? 16 : fast ? 16 : 8;
    const parts: number[] = [];
    let left = s.bars;
    while (left > 0) {
      const n = left >= size * 1.5 ? size : left;
      parts.push(n);
      left -= n;
    }

    let bar = s.bar;
    parts.forEach((n, pi) => {
      const make = sig.make[Math.min(peak ? pi + (s.repeat % 2 ? 1 : 0) : Math.floor(pi / 2), 2) % 3];
      const base = hold(make(rng, s.energy), share);
      const walls = wish.screens?.[s.kind];
      const wall = walls?.length ? walls[(shown[s.kind] = (shown[s.kind] ?? -1) + 1) % walls.length] : null;
      let pal = sig.pal;
      if (s === finale && pi === parts.length - 1 && peaks.length > 1 && !soft) pal = pi ? set.peak2 : pal;
      if (peak && pi % 2 === 1) pal = rotate(pal);
      if (s.kind === 'verse' && pi % 2 === 1) pal = swap(pal);

      // Inside a peak the second half of each phrase answers the first.
      const halves = (peak && n >= 6) || (s.kind === 'verse' && n >= 8 && s.energy > 0.4) ? [Math.ceil(n / 2 / 2) * 2, n - Math.ceil(n / 2 / 2) * 2].filter((x) => x > 0) : [n];
      halves.forEach((hn, hi) => {
        const start = bar === s.bar ? s.start : barAt(bar);
        const endBar = bar + hn;
        const lastOfSection = endBar >= s.bar + s.bars;
        const end = lastOfSection ? s.end : barAt(endBar);
        const lastOfPhrase = hi === halves.length - 1;
        const look = hi ? vary(base, rng, peak) : base;
        const firstOfSection = bar === s.bar;
        let fill: Cue['fill'] = 'none';
        if (lastOfSection && intoPeak) fill = quietBefore(map, end, beatT) ? 'black' : soft ? 'none' : rng.chance(0.55) ? 'black' : 'white';
        else if (peak && lastOfPhrase && !soft) fill = rng.pick(['strobe', 'strobe', 'chase', 'black', 'none'] as const);
        else if (s.kind === 'verse' && lastOfPhrase && !soft && s.energy > 0.35 && rng.chance(0.4)) fill = 'chase';
        const fade = s.bars <= 2 ? 0 : peak ? (firstOfSection ? 0 : hi ? 0.25 : 0) : s.kind === 'build' ? 2 : s.kind === 'verse' ? (firstOfSection ? 1 : 2) : si === 0 ? 0 : 4;
        cues.push({
          t: start,
          end,
          beat: beatOf(start),
          beats: Math.max(1, beatOf(end) - beatOf(start)),
          look: { ...look, screens: si === 0 && pi === 0 ? 'title' : (wall ?? screensFor(s, look, s === finale)) },
          pal: hi && peak ? swap(pal) : pal,
          kind: s.kind,
          section: si,
          p0: (bar - s.bar) / Math.max(1, s.bars),
          p1: (endBar - s.bar) / Math.max(1, s.bars),
          fade,
          energy: s.energy,
          visual: sig.visual + pi * 7 + (peak ? hi * 3 : 0),
          shots: shotsFor(s, pi, hi, s === finale, rng),
          fill,
          share,
        });
        bar = endBar;
      });
    });
  });
  if (cues.length) cues[cues.length - 1].end = map.duration;

  // ------------------------------------------------------------------ pyro and effects
  const fx: FxEvent[] = [];
  const add = (kind: FxKind, t: number, pat: FxEvent['pat'], power = 1, dur = 0.5, gap = 0) => {
    if (kind !== 'blackout' && kind !== 'whiteout' && !(taste[kind] ?? 0)) return;
    if (t < 0 || t > map.duration + 2) return;
    fx.push({ t, kind, pat, dur, power, gap, seed: rng.int(0, 1e6) });
  };
  const want = (k: FxKind, base = 1) => rng.chance(Math.min(1, (taste[k] ?? 0) * base));

  for (const [a, b] of map.stops) add('blackout', a, 'all', 1, b - a);

  let confettiAt = -1e9;
  S.forEach((s) => {
    const rank = isPeak(s) ? peakRank(s) : 0;
    const big = s === biggest;
    const last = s === finale;
    const fourBars = barT * 4;
    if (isPeak(s)) {
      const hitHard = isDropMark(s.start) || big || last || rank === 0;
      const p = 0.7 + 0.3 * rank;
      if (hitHard) {
        if (!soft) add('whiteout', s.start, 'all', 0.8 + 0.2 * rank, beatT * 0.5);
        if (want('co2', 1.1)) add('co2', s.start, 'all', p, soft ? 0.8 : 1.3);
        if (want('flame', 1.1)) add('flame', s.start, 'all', p, 0.55);
        if (want('fireball', 0.7 + 0.5 * rank)) add('fireball', s.start, rank > 0.5 ? 'all' : 'sides', p, 0.6);
        if (big || last) {
          if (want('comet', 1.4)) add('comet', s.start, 'all', 1, 0.2, 0);
          if (s.start - confettiAt > 45 && want('confetti', 1.5)) {
            add('confetti', s.start + beatT * 0.5, 'all', 1, Math.min(9, s.bars * barT * 0.5));
            confettiAt = s.start;
          }
          if (want('streamer', 1.2)) add('streamer', s.start, 'all', 1, 0.2);
        }
        if (want('spark', soft ? 1.2 : 0.7)) add('spark', s.start, soft ? 'all' : 'runway', 0.7 + 0.3 * rank, Math.min(barT * (soft ? 8 : 4), s.end - s.start));
      }
      // Keep feeding the peak: something every four bars, more often towards the end of the show.
      const len = s.end - s.start;
      let k = 0;
      for (let t = s.start + fourBars; t < s.end - barT * 0.5; t += fourBars, k++) {
        const at = snapBar(map, t);
        const r = rng.next();
        if (r < 0.34 && want('flame')) {
          const pat = rng.pick(['chase', 'chaseback', 'odd', 'center', 'sides'] as const);
          add('flame', at, pat, p, 0.45, beatT / 4);
          if (pat === 'odd') add('flame', at + beatT, 'even', p, 0.45);
        } else if (r < 0.56 && want('co2')) add('co2', at, rng.pick(['sides', 'center', 'all'] as const), p, 0.9);
        else if (r < 0.76 && want('spark')) add('spark', at, rng.pick(['all', 'runway', 'sides'] as const), p, barT * 2);
        else if (want('flame', 0.9)) for (let b = 0; b < map.meter; b++) add('flame', at + b * beatT, b % 2 ? 'even' : 'odd', p * 0.9, 0.35);
        if (last && k % 2 === 1 && want('firework', 1.2)) add('firework', at, 'all', 0.8, 0.3);
      }
      // Alternating flame hits through the last bar of a big peak.
      if (rank > 0.4 && !soft && len > barT * 7 && want('flame', 0.8)) {
        const t = snapBar(map, s.end - barT);
        for (let b = 0; b < map.meter; b++) add('flame', t + b * beatT, b % 2 ? 'even' : 'odd', 0.9, 0.3);
      }
      if (last) {
        if (want('firework', 1.4)) {
          const step = Math.max(barT, 1.8);
          for (let t = s.start + (len > 24 ? len * 0.35 : 0); t < s.end; t += step) add('firework', snapBeat(map, t), 'all', 0.75 + 0.25 * sat((t - s.start) / len), 0.3);
        }
        if (want('waterfall', 1.1)) add('waterfall', s.start + Math.min(len * 0.5, barT * 8), 'all', 1, Math.min(14, len * 0.5));
        if (len > 40 && want('confetti')) add('confetti', s.end - Math.min(12, len * 0.3), 'all', 0.8, 7);
      }
    } else if (s.kind === 'build') {
      const n = Math.min(4, s.bars);
      const t0 = s.end - n * barT;
      if (want('spark', 0.8)) for (let b = 0; b < n; b++) add('spark', t0 + b * barT, b < n / 2 ? 'runway' : 'all', 0.45 + (0.55 * b) / n, barT * 0.9);
      if (want('comet', 0.7)) for (let b = 0; b < map.meter; b++) add('comet', s.end - barT + b * beatT, b % 2 ? 'sides' : 'center', 0.7, 0.1);
      else if (want('flame', 0.4)) for (let b = 0; b < map.meter; b++) add('flame', s.end - barT + b * beatT, b % 2 ? 'even' : 'odd', 0.45 + b * 0.12, 0.2);
    } else if ((s.kind === 'break' || s.kind === 'bridge') && s.bars >= 8 && want('spark', soft ? 0.5 : 0.28)) {
      add('spark', snapBar(map, s.start + barT * 4), 'runway', 0.35, barT * 4);
    }
  });

  // Stand-out hits in the music get a flame of their own, if nothing else is going on.
  let lastAccent = -99;
  for (const a of map.accents) {
    const s = S.find((q) => a >= q.start && a < q.end);
    if (!s || !isPeak(s) || a - lastAccent < barT * 5) continue;
    if (fx.some((f) => f.kind !== 'spark' && Math.abs(f.t - a) < barT * 1.5)) continue;
    if (!want('flame', 0.8)) continue;
    add('flame', a, rng.pick(['sides', 'center', 'all'] as const), 0.75, 0.4);
    lastAccent = a;
  }

  // The last chord.
  const outro = S[S.length - 1];
  if (finale && outro) {
    const hard = outro === finale || (outro.kind === 'outro' && outro.energy > 0.45);
    const t = outro === finale ? finale.end - beatT : finale.end;
    if (hard && t < map.duration + 0.5) {
      add('firework', t, 'all', 1, 0.4);
      add('comet', t, 'all', 1, 0.2);
      if (!soft) add('flame', t, 'all', 1, 0.7);
    } else if (want('firework', 0.9)) add('firework', finale.end, 'all', 0.9, 0.3);
  }

  // What was picked by hand takes the place of anything alike close by.
  for (const [t, kind, pat = 'all', dur = 0.5, power = 1] of wish.fx ?? []) {
    for (let i = fx.length - 1; i >= 0; i--) if (fx[i].kind === kind && Math.abs(fx[i].t - t) < 0.7) fx.splice(i, 1);
    fx.push({ t: Math.abs(snapBeat(map, t) - t) < 0.12 ? snapBeat(map, t) : t, kind, pat, dur, power, gap: pat === 'chase' || pat === 'chaseback' ? beatT / 4 : 0, seed: rng.int(0, 1e6) });
  }

  fx.sort((a, b) => a.t - b.t);
  return { seed: opt.seed, style: map.style, cues, fx, palettes: [set.main, set.peak, set.peak2, set.calm], words: wish.words };
}

// -------------------------------------------------------------------- helpers

export const rotate = (p: Palette): Palette => ({ ...p, c: [p.c[1], p.c[2], p.c[0], p.c[3]] });
export const swap = (p: Palette): Palette => ({ ...p, c: [p.c[1], p.c[0], p.c[2], p.c[3]] });

function snapTo(times: Float32Array, t: number): number {
  let best = t;
  let d = 1e9;
  let a = 0;
  let b = times.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (times[m] <= t) a = m;
    else b = m;
  }
  for (const i of [a, b])
    if (i >= 0 && Math.abs(times[i] - t) < d) {
      d = Math.abs(times[i] - t);
      best = times[i];
    }
  return d < 1.2 ? best : t;
}
const snapBar = (m: SongMap, t: number) => snapTo(m.bars, t);
const snapBeat = (m: SongMap, t: number) => snapTo(m.beats, t);

/** Does the music itself drop out just before this moment? */
function quietBefore(map: SongMap, t: number, beatT: number): boolean {
  const at = (x: number) => map.loud[Math.min(map.loud.length - 1, Math.max(0, Math.round(x * map.fps)))] ?? 0;
  const mean = (a: number, b: number) => {
    let s = 0;
    let n = 0;
    for (let x = a; x < b; x += 0.03) {
      s += at(x);
      n++;
    }
    return n ? s / n : 0;
  };
  return mean(t - beatT * 0.8, t - 0.03) < mean(t - beatT * 9, t - beatT * 2) * 0.62;
}

function screensFor(s: Section, look: Look, finale: boolean): Look['screens'] {
  if (finale && s.energy > 0.8 && look.screens === 'peak') return s.repeat % 2 ? 'finale' : 'peak';
  return look.screens;
}

function shotsFor(s: Section, part: number, half: number, finale: boolean, rng: Rng): ShotStyle {
  switch (s.kind) {
    case 'drop':
    case 'chorus':
      if (part === 0 && half === 0) return 'epic';
      if (finale) return rng.pick(['finale', 'epic', 'crowd', 'finale'] as const);
      return rng.pick(['rush', 'crowd', 'epic', 'close', 'rush'] as const);
    case 'build':
      return 'rush';
    case 'break':
    case 'bridge':
      return part % 2 ? 'float' : 'intimate';
    case 'intro':
      return 'reveal';
    case 'outro':
      return 'float';
    default:
      return rng.pick(['float', 'close', 'crowd'] as const);
  }
}

/** A sibling of a look: same lamps, answering movement. */
export function vary(l: Look, r: Rng, peak: boolean): Look {
  const g: Look['g'] = {};
  const mode = r.int(0, 3);
  for (const k of Object.keys(l.g) as (keyof Look['g'])[]) {
    const a = l.g[k] as Layer;
    const mv = { ...a.mv, sa: -a.mv.sa, sb: -a.mv.sb };
    const dm = { ...a.dm };
    if (mode === 0 && Math.abs(mv.spread) > 0.15) mv.spread *= -0.8;
    else if (mode === 1) mv.tilt += k === 'ladder' || k === 'arch' ? 0.16 : k === 'floor' || k === 'riser' ? -0.14 : 0;
    else if (mode === 2 && peak) dm.rate *= 2;
    else mv.rate *= peak ? 1.5 : 1;
    if (dm.p === 'chase' || dm.p === 'bounce') dm.rate = -dm.rate;
    g[k] = { ...a, mv, dm };
  }
  return { ...l, g };
}
