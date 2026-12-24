import { fits } from '../audio/mix.ts';
import { clamp, lerp } from '../core/math.ts';
import type { GearId, SiteId } from '../venue/site.ts';
import type { Level } from './chart.ts';
import { boost, gearOf } from './gear.ts';

/** What the audience hopes for tonight. */
export type WishId = 'fast' | 'slow' | 'drop' | 'sing' | 'new' | 'hit';
export interface Facts {
  bpm: number;
  drops: number;
  style: string;
  /** Known to be sung along to. */
  sing?: boolean;
  /** Beats a minute where it can be joined and left in a mix, for songs that do not keep to one speed. */
  ways?: [number, number];
}
/** Will one song run into the other on the beat? */
export const flows = (a: Facts | null | undefined, b: Facts | null | undefined) => !!a && !!b && fits(a.ways?.[1] ?? a.bpm, b.ways?.[0] ?? b.bpm);
export const WISHES: Record<WishId, { text: string; ok: (f: Facts | null, song: SongRecord | undefined) => boolean }> = {
  fast: { text: 'something fast, 124 beats a minute or more', ok: (f) => !!f && f.bpm >= 123.5 },
  slow: { text: 'a slower one, under 112 beats a minute', ok: (f) => !!f && f.bpm < 112 },
  drop: { text: 'a song with a real drop', ok: (f) => !!f && f.style === 'electronic' && f.drops > 0 },
  sing: { text: 'something they can sing along to', ok: (f) => !!f && (f.sing ?? f.style !== 'electronic') },
  new: { text: 'a song you have not played on this tour yet', ok: (_, s) => !s?.plays },
  hit: { text: 'a song you have already played with four stars or more', ok: (_, s) => (s?.stars ?? 0) >= 4 },
};

export interface Act {
  name: string;
  /** Fans needed before anyone books you. */
  fans: number;
  /** People who come anyway, whoever plays. */
  regulars: number;
  /** What every guest leaves behind. */
  fee: number;
}
export const ACTS: Act[] = [
  { name: 'Clubs', fans: 0, regulars: 60, fee: 6 },
  { name: 'Theatres', fans: 400, regulars: 250, fee: 8 },
  { name: 'Festivals', fans: 3000, regulars: 2600, fee: 7 },
  { name: 'Arenas', fans: 11000, regulars: 0, fee: 10 },
  { name: 'Stadiums', fans: 32000, regulars: 0, fee: 12 },
];

export interface Gig {
  id: string;
  act: number;
  site: SiteId;
  variant: number;
  /** Empty: the player's home town. */
  city: string;
  venue: string;
  /** What the building has written on it; the venue has its own when this is empty. */
  sign?: string;
  /** Every place is a person you can see. */
  places: number;
  songs: number;
  wish?: WishId;
  /** Days after the start of the tour. */
  day: number;
  /** Only opens when enough fans can fill it. */
  full?: boolean;
}
export const GIGS: Gig[] = [
  { id: 'c1', act: 0, site: 'club', variant: 0, city: '', venue: 'The Cellar', sign: 'THE CELLAR', places: 180, songs: 1, day: 2 },
  { id: 'c2', act: 0, site: 'club', variant: 1, city: 'Lisbon', venue: 'Blue Door', sign: 'BLUE DOOR', places: 240, songs: 1, wish: 'new', day: 9 },
  { id: 'c3', act: 0, site: 'club', variant: 2, city: 'Berlin', venue: 'Halle 9', sign: 'HALLE 9', places: 317, songs: 1, wish: 'drop', day: 16 },
  { id: 't1', act: 1, site: 'theatre', variant: 0, city: 'Paris', venue: 'The Grand Orpheum', places: 1400, songs: 1, wish: 'sing', day: 37 },
  { id: 't2', act: 1, site: 'theatre', variant: 1, city: 'Rome', venue: 'Teatro Aurora', places: 1900, songs: 2, wish: 'hit', day: 44 },
  { id: 't3', act: 1, site: 'theatre', variant: 2, city: 'London', venue: 'The Regal', places: 2357, songs: 2, wish: 'slow', day: 51 },
  { id: 'f1', act: 2, site: 'festival', variant: 0, city: 'Barcelona', venue: 'Sundown Festival', places: 5200, songs: 2, wish: 'fast', day: 93 },
  { id: 'f2', act: 2, site: 'festival', variant: 1, city: 'Gothenburg', venue: 'North Field', places: 6400, songs: 2, wish: 'new', day: 107 },
  { id: 'f3', act: 2, site: 'festival', variant: 2, city: 'San Juan', venue: 'High Sun', places: 7748, songs: 2, wish: 'sing', day: 121 },
  { id: 'a1', act: 3, site: 'arena', variant: 0, city: 'New York', venue: 'Harbour Arena', places: 12000, songs: 2, wish: 'hit', day: 163 },
  { id: 'a2', act: 3, site: 'arena', variant: 1, city: 'Chicago', venue: 'Iron Hall', places: 14000, songs: 2, wish: 'drop', day: 170 },
  { id: 'a3', act: 3, site: 'arena', variant: 2, city: 'Tokyo', venue: 'The Dome', places: 16211, songs: 2, wish: 'fast', day: 184 },
  { id: 's1', act: 4, site: 'stadium', variant: 0, city: 'São Paulo', venue: 'Estádio do Sol', places: 40000, songs: 3, wish: 'slow', day: 226 },
  { id: 's2', act: 4, site: 'stadium', variant: 0, city: '', venue: 'National Stadium', places: 53309, songs: 3, day: 254, full: true },
];
export const FINAL = GIGS[GIGS.length - 1];

export interface GigRecord {
  plays: number;
  /** Best evening so far: stars on average, 0..5. */
  stars: number;
  score: number;
  /** Most people in the room. */
  crowd: number;
}
export interface SongRecord {
  plays: number;
  stars: number;
  score: number;
}
export interface TourState {
  v: 1;
  artist: string;
  home: string;
  level: Level;
  /** When the tour began, for the dates on the poster. */
  since: number;
  fans: number;
  money: number;
  gear: GearId[];
  gigs: Record<string, GigRecord>;
  songs: Record<string, SongRecord>;
  /** Things that have been explained. */
  seen: string[];
  /** The stadium has been filled and played. */
  done: boolean;
  /** Time of the last change. */
  saved?: number;
}
export const START_FANS = 40;
export const newTour = (artist: string, home: string, level: Level, now: number): TourState => ({
  v: 1, artist, home, level, since: now, fans: START_FANS, money: 0, gear: [], gigs: {}, songs: {}, seen: [], done: false,
});

export const cityOf = (s: TourState, g: Gig) => g.city || s.home;
/** Fans needed before this date can be played. */
export const needs = (g: Gig) => (g.full ? g.places : ACTS[g.act].fans);
export const isOpen = (s: TourState, g: Gig) => s.fans >= needs(g);
/** How far the tour has come: the last act anybody would book. */
export const actOf = (s: TourState) => ACTS.reduce((k, a, i) => (s.fans >= a.fans ? i : k), 0);
/** The next date that has not been played yet, if it is open. */
export const nextGig = (s: TourState) => GIGS.find((g) => !s.gigs[g.id]?.plays && isOpen(s, g)) ?? null;
/** The first date that is still closed. */
export const goal = (s: TourState) => GIGS.find((g) => !isOpen(s, g)) ?? null;

/** How many people will come tonight. */
export function turnout(s: TourState, g: Gig): number {
  const a = ACTS[g.act];
  if (g.full) return g.places;
  return Math.min(g.places, Math.round((a.regulars + s.fans * 0.95) * boost(s.gear).draw));
}

export interface SongResult {
  id: string;
  stars: number;
  score: number;
  /** Hits of everything there was to hit, 0..1. */
  hits: number;
  streak: number;
}
export interface Evening {
  people: number;
  full: boolean;
  /** Average over the set. */
  stars: number;
  score: number;
  fans: number;
  money: number;
  wish: boolean;
  /** Played here before: most of them are fans already. */
  again: boolean;
  /** Better than ever before in this place. */
  record: boolean;
  /** Dates that opened with this show. */
  opened: Gig[];
}
/** What share of the people in the room goes home as a fan, by stars. */
const WON = [0.04, 0.14, 0.3, 0.46, 0.64, 0.85];
const won = (stars: number) => {
  const i = clamp(Math.floor(stars), 0, 4);
  return lerp(WON[i], WON[i + 1], clamp(stars - i, 0, 1));
};
const BRAVE: Record<Level, number> = { easy: 1, normal: 1.1, hard: 1.25 };

/** Count the money and the new fans after a show, and write everything down. */
export function settle(s: TourState, g: Gig, set: SongResult[], wish: boolean): Evening {
  const b = boost(s.gear);
  const people = turnout(s, g);
  const stars = set.reduce((q, r) => q + r.stars, 0) / Math.max(1, set.length);
  const score = set.reduce((q, r) => q + r.score, 0);
  const was = s.gigs[g.id];
  const again = !!was?.plays;
  const fans = Math.round(people * won(stars) * b.fans * BRAVE[s.level] * (wish ? 1.25 : 1) * (again ? 0.5 : 1));
  const money = Math.round((people * ACTS[g.act].fee * b.money * BRAVE[s.level] * (0.6 + 0.1 * stars)) / 10) * 10;
  const closed = GIGS.filter((q) => !isOpen(s, q));
  s.fans += fans;
  s.money += money;
  s.gigs[g.id] = { plays: (was?.plays ?? 0) + 1, stars: Math.max(was?.stars ?? 0, stars), score: Math.max(was?.score ?? 0, score), crowd: Math.max(was?.crowd ?? 0, people) };
  for (const r of set) {
    const q = s.songs[r.id];
    s.songs[r.id] = { plays: (q?.plays ?? 0) + 1, stars: Math.max(q?.stars ?? 0, r.stars), score: Math.max(q?.score ?? 0, r.score) };
  }
  if (g === FINAL) s.done = true;
  return { people, full: people >= g.places, stars, score, fans, money, wish, again, record: score > (was?.score ?? 0), opened: closed.filter((q) => isOpen(s, q)) };
}

export const canBuy = (s: TourState, id: GearId) => !s.gear.includes(id) && gearOf(id).act <= actOf(s) && s.money >= gearOf(id).price;
export function buy(s: TourState, id: GearId): boolean {
  if (!canBuy(s, id)) return false;
  s.money -= gearOf(id).price;
  s.gear.push(id);
  return true;
}
/** Stars of the whole tour, out of five for every date. */
export const totalStars = (s: TourState) => GIGS.reduce((q, g) => q + Math.floor((s.gigs[g.id]?.stars ?? 0) + 1e-6), 0);
export const mostStars = GIGS.length * 5;

export interface Candidate {
  id: string;
  facts: Facts | null;
  /** The person added it: they will want to hear it soon. */
  own?: boolean;
  /** Dates it goes especially well with, and its place in that evening's set. */
  dates?: Record<string, number>;
}
/**
 * Songs for tonight: one the crowd wishes for, best at the end, then those that belong to this date, then whatever has
 * been played least. Songs that can run into each other on the beat go together.
 */
export function suggest(s: TourState, g: Gig, songs: Candidate[]): string[] {
  const n = g.songs;
  const wished = songs.map((q) => !!g.wish && WISHES[g.wish].ok(q.facts, s.songs[q.id]));
  const bare = (i: number, place: number) => {
    const { id, own, dates } = songs[i];
    const plays = s.songs[id]?.plays ?? 0;
    return Math.min(plays, 8) * 1.5 + i * 0.001 - (own && !plays ? 21 : 0) - (dates?.[g.id] === place ? 20 : 0);
  };
  // Looking at every order of a whole record collection would take ages: the best few for each place are enough.
  const pool = new Set<number>();
  for (let p = 0; p < n; p++)
    for (const extra of [0, 25]) songs.map((_, i) => ({ i, v: bare(i, p) - (wished[i] ? extra : 0) })).sort((a, b) => a.v - b.v).slice(0, 9).forEach((q) => pool.add(q.i));
  let best: number[] = [];
  let least = Infinity;
  const walk = (set: number[], cost: number) => {
    if (set.length === n) {
      const k = set.map((i) => wished[i]).lastIndexOf(true);
      const v = cost - (k < 0 ? 0 : k === n - 1 ? 27 : 25);
      if (v < least) [best, least] = [set, v];
      return;
    }
    for (const i of pool) {
      const last = songs[set[set.length - 1]]?.facts;
      const now = songs[i].facts;
      walk([...set, i], cost + bare(i, set.length) + (set.includes(i) ? 100 : 0) - (flows(last, now) ? 2 : 0));
    }
  };
  if (songs.length) walk([], 0);
  return best.map((i) => songs[i].id);
}

/** Evenings played so far. */
export const evenings = (s: TourState) => Object.values(s.gigs).reduce((q, g) => q + g.plays, 0);
/** Two copies of a tour, from two devices: which one goes on? */
export function further(a: TourState | null, b: TourState | null): TourState | null {
  if (!a || !b) return a ?? b;
  const x = evenings(a);
  const y = evenings(b);
  // The same tour: the one that got further. Different ones: never one without a single show over one that has been on the road.
  if (a.since === b.since ? x !== y : !x !== !y) return x > y ? a : b;
  return (b.saved ?? 0) > (a.saved ?? 0) ? b : a;
}

/** A saved tour from an older or damaged file is better started anew than half read. */
export function readTour(x: unknown): TourState | null {
  const s = x as TourState | null;
  if (!s || s.v !== 1 || typeof s.fans !== 'number' || typeof s.money !== 'number' || !Array.isArray(s.gear) || !s.gigs || !s.songs) return null;
  return { ...newTour(s.artist, s.home, s.level, s.since), ...s, gear: s.gear.filter((id) => gearOf(id)) };
}
