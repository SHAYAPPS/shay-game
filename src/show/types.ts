import type { RGB } from '../core/math';
import type { GroupName } from '../venue/Rig';
import type { SectionKind, Style } from '../audio/analysis/types';

export type By = 'u' | 'abs' | 'n' | 'row' | 'ring';
export type Wave = 'sin' | 'tri' | 'snap' | 'step' | 'rand' | 'hold';
export type FocusPoint = 'dj' | 'bstage' | 'sky' | 'mid' | 'crowd' | 'ball';

/**
 * Where heads point, in the natural frame of each group (floor lamps start pointing up, roof lamps
 * down and out, rings along their own axis). Angles in radians, rates in cycles per beat.
 */
export interface Move {
  spread: number;
  tilt: number;
  sa: number;
  sb: number;
  rate: number;
  ph: number;
  wave: Wave;
  /** Phase between sideways and up-down movement: 0.25 draws circles. */
  quad: number;
  mirror: boolean;
  by: By;
  /** Extra tilt and spread gained over the length of the section. */
  riseTilt: number;
  riseSpread: number;
  focus: number;
  focusRise: number;
  at: FocusPoint;
}

export type DimKind =
  | 'on' | 'pulse' | 'chase' | 'bounce' | 'alt' | 'thirds' | 'rand' | 'wave' | 'center' | 'kick' | 'snare' | 'hat' | 'eq' | 'fill' | 'strobe' | 'roll' | 'bar';
export interface Dim {
  p: DimKind;
  rate: number;
  w: number;
  ph: number;
  floor: number;
  by: By;
}

export type ColKind = 'solid' | 'alt' | 'split' | 'grad' | 'flip' | 'chase' | 'rainbow' | 'rows' | 'heat';
export interface Col {
  p: ColKind;
  a: number;
  b: number;
  rate: number;
}

export interface Layer {
  lv: number;
  mv: Move;
  dm: Dim;
  cl: Col;
  zoom: number;
  prism: number;
  gobo: number;
  spin: number;
}

export type LaserKind = 'off' | 'fan' | 'sheet' | 'tunnel' | 'grid' | 'scan' | 'burst' | 'cage' | 'wave';
export interface Laser {
  p: LaserKind;
  lv: number;
  c: number;
  rate: number;
  spread: number;
  dm: 'on' | 'kick' | 'alt' | 'chase' | 'eighth';
}

/** Lights that stay on for as long as they are wanted: a finger on the desk, or a place in somebody's plan. */
export type FlashKind = 'strobe' | 'blind' | 'white' | 'black' | Exclude<LaserKind, 'off'>;
export interface Hold {
  t: number;
  end: number;
  what: FlashKind;
  power: number;
}

export type StrobeKind = 'off' | 'snare' | 'kick' | 'eighth' | 'roll' | 'random' | 'ladder' | 'down';
export interface Hit {
  p: StrobeKind;
  lv: number;
  /** Palette index for the coloured plates; -1 is white. */
  c: number;
}

export interface Strip {
  mode: number;
  rate: number;
  dens: number;
  lv: number;
  a: number;
  b: number;
}

export interface Mood {
  sway: number;
  bounce: number;
  jump: number;
  hands: number;
  clap: number;
  wave: number;
  phone: number;
}

export interface HaloPose {
  /** Height offsets and tilts per ring, plus how they breathe. */
  y: [number, number, number];
  tilt: [number, number, number];
  swing: number;
  rate: number;
  rise: number;
}

export type VisualFamily = 'title' | 'ambient' | 'flow' | 'groove' | 'peak' | 'build' | 'organic' | 'retro' | 'finale';

export interface Look {
  name: string;
  g: Partial<Record<GroupName, Layer>>;
  laser: Laser[];
  strobe: Hit;
  blind: Hit;
  strips: Partial<Record<'arch' | 'halo' | 'wing' | 'riser' | 'runway' | 'frame' | 'bowl', Strip>>;
  /** A family to choose from, or the name of one picture. */
  screens: VisualFamily | (string & {});
  wrist: Strip;
  torch: number;
  mood: Mood;
  halo: HaloPose;
  /** Mirror ball level. */
  ball: number;
  /** Drone formation index, 0 = grounded. */
  drones: number;
  /** Outside skin of the stadium. */
  facade: number;
}

export interface Palette {
  name: string;
  c: [RGB, RGB, RGB, RGB];
  warm: number;
  bright: number;
}

export type ShotStyle = 'epic' | 'close' | 'float' | 'crowd' | 'rush' | 'reveal' | 'intimate' | 'finale';

export interface Cue {
  t: number;
  end: number;
  beat: number;
  beats: number;
  look: Look;
  pal: Palette;
  kind: SectionKind;
  section: number;
  /** Progress through the section at the start and end of this cue. */
  p0: number;
  p1: number;
  /** Fade in, beats. 0 is a hard hit. */
  fade: number;
  energy: number;
  visual: number;
  shots: ShotStyle;
  /** What the last bar does before the next cue. */
  fill: 'none' | 'black' | 'strobe' | 'white' | 'chase';
  /** How much of the look is used, 0..1. */
  share?: number;
  /** Written on the big screens all through this cue. */
  say?: string;
  /** Somebody has chosen the picture on the screens: nothing is written over it. */
  plain?: boolean;
  /** Cues with the same key are the same: nothing on stage has to change. */
  key?: string;
}

export type FxKind = 'flame' | 'fireball' | 'spark' | 'co2' | 'confetti' | 'streamer' | 'firework' | 'comet' | 'waterfall' | 'blackout' | 'whiteout';
export interface FxEvent {
  t: number;
  kind: FxKind;
  /** Pattern: which positions fire. */
  pat: 'all' | 'odd' | 'even' | 'chase' | 'chaseback' | 'center' | 'sides' | 'runway';
  dur: number;
  power: number;
  /** Seconds between neighbours in a chase. */
  gap: number;
  seed: number;
}

/** Colours by name, or three of one's own as #rrggbb. */
export type Tint = string | [string, string, string];
/** Wishes for the show of one particular song, from somebody who knows it. */
export interface ShowNotes {
  colours?: Partial<Record<'main' | 'peak' | 'peak2' | 'calm', Tint>>;
  /** Names of looks for a kind of section, in the order in which they come. */
  looks?: Partial<Record<SectionKind, string[]>>;
  /** Names of pictures (or families of them) for the big screens, likewise. */
  screens?: Partial<Record<SectionKind, string[]>>;
  /** What the screens write when the song peaks, in place of its title. */
  words?: string[];
  /** More or less of an effect than usual: 0 for never, 2 for twice as often. */
  taste?: Partial<Record<FxKind, number>>;
  /** Effects at moments picked by hand: seconds, kind, places, how long, how strong. */
  fx?: [t: number, kind: FxKind, pat?: FxEvent['pat'], dur?: number, power?: number][];
}

export interface ShowPlan {
  seed: number;
  style: Style;
  cues: Cue[];
  fx: FxEvent[];
  palettes: Palette[];
  /** For the big screens, when the song peaks. */
  words?: string[];
  /** Somebody has made this one themselves, colours and all. */
  own?: boolean;
  /** Strobes, blinders, lasers, white and dark, by hand-made plan. */
  holds?: Hold[];
}
