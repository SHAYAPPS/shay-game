export type SectionKind = 'intro' | 'verse' | 'build' | 'drop' | 'chorus' | 'break' | 'bridge' | 'outro';
export type Style = 'electronic' | 'rock' | 'hiphop' | 'pop' | 'ballad' | 'ambient';

export interface Section {
  kind: SectionKind;
  start: number;
  end: number;
  /** First bar and number of bars. */
  bar: number;
  bars: number;
  /** 0..1 within this song. */
  energy: number;
  bass: number;
  /** Notes and hits per second, 0..1 within this song. */
  busy: number;
  bright: number;
  /** Rising (+) or falling (-) through the section. */
  slope: number;
  /** Sections that sound alike share a letter, so a returning chorus gets a returning look. */
  group: number;
  /** How many times this group has appeared before. */
  repeat: number;
}

/** Everything the lighting director knows about a song before the first note plays. */
export interface SongMap {
  version: number;
  duration: number;
  /** Loudness as people hear it, in LUFS (roughly), so every song can be played equally loud. */
  level: number;
  bpm: number;
  /** 0..1: how steady and certain the beat is. */
  beatConfidence: number;
  steady: boolean;
  meter: number;
  beats: Float32Array;
  /** Index into beats of the first downbeat. */
  downbeat: number;
  /** Bar start times. */
  bars: Float32Array;
  sections: Section[];
  /** Moments when everything should hit at once. */
  drops: number[];
  /** Short silences, as start/end pairs. */
  stops: [number, number][];
  /** Stand-out accents (crashes, orchestral hits). */
  accents: Float32Array;
  kicks: Float32Array;
  snares: Float32Array;
  hats: Float32Array;
  key: number;
  minor: boolean;
  style: Style;
  /** 0 dark .. 1 bright and happy. */
  mood: number;
  /** Overall drive of the track, 0..1. */
  drive: number;
  /** Curves sampled at `fps`. Values 0..255. */
  fps: number;
  loud: Uint8Array;
  low: Uint8Array;
  mid: Uint8Array;
  high: Uint8Array;
  /** 16 bands per frame, for equaliser-style visuals. */
  spec: Uint8Array;
  /** Slow energy curve at 10 values per second, 0..1. */
  energy: Float32Array;
  /**
   * How strongly something starts at every twelfth of a beat (so sixteenths and triplets both fit),
   * as low, middle and high, 0..255. This is what the notes of the game are made from.
   */
  grid: Uint8Array;
  /** How many milliseconds later (or earlier) than that twelfth the hit really falls. People are not machines. */
  late: Int8Array;
  /** Stretches with too loose a beat to play along with, as start/end pairs. */
  rests?: [number, number][];
  marks?: Marks;
  /** Waveform for the timeline: peak and low-band share per column. */
  wave: Uint8Array;
  waveLow: Uint8Array;
}

/** Steps per beat in `grid`. */
export const GRID = 12;
export const MAP_VERSION = 9;

/** Good places to change songs, in seconds, each at the start of a bar. */
export interface Marks {
  /** Here a long song may stop when it is played by hand. */
  cut?: number;
  /** In a set, the next song takes over here. */
  out?: number;
  /** In a set, this song takes over here; what comes before runs under the end of the last one. */
  into?: number;
  /** After a hard switch it starts here, not at its very beginning. */
  cold?: number;
}
/** What somebody who knows the song has written down for the analyser. */
export interface SongNotes {
  /**
   * The tempo from a moment on, for songs that change it, or hide it well. `one` is the start of any bar in that
   * stretch, give or take 40 ms.
   */
  tempo?: { from: number; bpm: number; one: number }[];
  style?: Style;
  /** Every section: where it starts (the nearest bar counts), what it is, and its energy if the numbers mislead. */
  parts?: [start: number, kind: SectionKind, energy?: number][];
  /** The moments when everything should hit at once. */
  drops?: number[];
  rests?: [number, number][];
  marks?: Marks;
  mood?: number;
}
export const KEY_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
