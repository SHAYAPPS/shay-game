import type { CamMode } from '../camera/Director';
import type { SiteId } from '../venue/site';
import type { Tier } from './quality';

export interface Settings {
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: 'all' | 'one' | 'off';
  /** What happens between two songs. */
  gap: 'cheer' | 'none' | 'mix';
  pyro: boolean;
  /** Reduce flashing. */
  safe: boolean;
  /** Slower, steadier camera. */
  calm: boolean;
  haze: number;
  /** 'auto', or the name of a palette. */
  colours: string;
  crowd: number;
  effects: number;
  echo: number;
  /** Far-away cameras sound far away. */
  follow: boolean;
  /** Milliseconds the lights run ahead of the sound. */
  timing: number;
  /** Shown on the stage screens. */
  name: string;
  quality: 'auto' | Tier;
  camera: CamMode;
  /** Where the show that runs by itself takes place. */
  venue: SiteId;
  /** On tour, play long songs to their very end. */
  whole: boolean;
  list: string;
  track: string;
}

const gentle = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const DEFAULTS: Settings = {
  volume: 0.85, muted: false, shuffle: false, repeat: 'all', gap: 'cheer', pyro: true, safe: gentle, calm: gentle, haze: 1, colours: 'auto', crowd: 0.55, effects: 0.55, echo: 0.3, follow: true, timing: 0,
  name: '', quality: 'auto', camera: 'auto', venue: 'stadium', whole: false, list: 'house', track: '',
};
