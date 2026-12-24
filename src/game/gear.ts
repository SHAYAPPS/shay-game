import type { GearId } from '../venue/site.ts';
import type { Lane } from './chart.ts';

export interface Gear {
  id: GearId;
  name: string;
  /** What it does, in one breath. */
  what: string;
  price: number;
  /** For sale from this act of the tour on. */
  act: number;
  /** Share of extra new fans per show, because the show is worth talking about. */
  fans?: number;
  /** Share of extra income. */
  money?: number;
  /** Share of extra people at the door. */
  draw?: number;
  /** Bars added to Showtime. */
  bars?: number;
  /** Opens a row of notes on the desk. */
  lane?: Lane;
}

export const SHOP: Gear[] = [
  { id: 'lasers', name: 'Lasers', what: 'Opens the Lasers button: one more row of notes to play.', price: 350, act: 0, fans: 0.06, lane: 2 },
  { id: 'sparks', name: 'Spark fountains', what: 'Opens the Pyro button. Cold sparks are fine even under a low ceiling.', price: 500, act: 0, fans: 0.06, lane: 3 },
  { id: 'ball', name: 'Mirror ball', what: 'Little lights sweep across the room in the quiet parts.', price: 250, act: 0, fans: 0.04 },
  { id: 'merch', name: 'T-shirt stand', what: 'Every show earns more.', price: 400, act: 0, money: 0.3 },
  { id: 'heads', name: 'Moving lights', what: 'Many more beams, and they dance.', price: 800, act: 0, fans: 0.08 },

  { id: 'co2', name: 'CO₂ jets', what: 'White columns of cold fog on the big hits.', price: 4000, act: 1, fans: 0.05 },
  { id: 'street', name: 'Street team', what: 'Posters in every town, so more people come.', price: 5000, act: 1, draw: 0.2 },
  { id: 'dancers', name: 'Dancers', what: 'They know every drop by heart.', price: 6000, act: 1, fans: 0.06 },
  { id: 'strobes', name: 'Strobe wall', what: 'The Strobes button hits much harder.', price: 7000, act: 1, fans: 0.05 },
  { id: 'wall', name: 'LED wall', what: 'A screen behind you, with pictures for every song.', price: 10000, act: 1, fans: 0.09 },

  { id: 'confetti', name: 'Confetti cannons', what: 'It rains paper on the biggest moments.', price: 18000, act: 2, fans: 0.06 },
  { id: 'flames', name: 'Flame throwers', what: 'Real fire on the Pyro button. The first rows feel the heat.', price: 26000, act: 2, fans: 0.09 },
  { id: 'sound', name: 'Bigger sound system', what: 'Showtime lasts four bars longer.', price: 30000, act: 2, fans: 0.03, bars: 4 },
  { id: 'sides', name: 'Side screens', what: 'Now the people at the back can see you too.', price: 36000, act: 2, fans: 0.07 },
  { id: 'fireworks', name: 'Fireworks', what: 'Shells over the stage on the big moments, wherever there is no roof.', price: 48000, act: 2, fans: 0.09 },

  { id: 'dancers2', name: 'Full dance crew', what: 'Ten people who never miss a step.', price: 60000, act: 3, fans: 0.06 },
  { id: 'skybeams', name: 'Sky beams', what: 'The biggest lamps there are, straight up.', price: 85000, act: 3, fans: 0.07 },
  { id: 'lasers2', name: 'Laser wall', what: 'Lasers from one end of the stage to the other.', price: 110000, act: 3, fans: 0.08 },
  { id: 'halos', name: 'Halo rings', what: 'Three rings of light that tilt and fly above the stage.', price: 150000, act: 3, fans: 0.1 },

  { id: 'fireballs', name: 'Fireballs', what: 'The stage exploding, on purpose, right on the drop.', price: 200000, act: 4, fans: 0.09 },
  { id: 'wrist', name: 'LED wristbands', what: 'Every single person becomes part of the light show.', price: 300000, act: 4, fans: 0.1 },
  { id: 'drones', name: 'Drone show', what: '420 drones draw pictures in the sky.', price: 400000, act: 4, fans: 0.12 },
];
export const gearOf = (id: GearId) => SHOP.find((g) => g.id === id)!;
/** What everything in the truck adds up to. */
export function boost(kit: Iterable<GearId>) {
  const b = { fans: 1, money: 1, draw: 1, bars: 0 };
  for (const id of kit) {
    const g = gearOf(id);
    b.fans += g.fans ?? 0;
    b.money += g.money ?? 0;
    b.draw += g.draw ?? 0;
    b.bars += g.bars ?? 0;
  }
  return b;
}
/** Beams and strobes come with every venue; the rest of the desk is bought. */
export const lanesOf = (kit: Iterable<GearId>): Lane[] => {
  const l: Lane[] = [0, 1];
  for (const id of kit) {
    const n = gearOf(id).lane;
    if (n !== undefined) l.push(n);
  }
  return l.sort((a, b) => a - b);
};
