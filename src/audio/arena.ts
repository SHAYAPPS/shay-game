/** Where each sound sits inside sound/arena.mp3: start and length in seconds. Written by tools/compose/arena-sounds.ts. */
export const ARENA = {
  murmur: [0, 15],
  roar: [16, 15],
  cheer1: [32, 7.5],
  cheer2: [40, 7.5],
  cheer3: [48, 5.5],
  hey: [54, 1.8],
  clap: [56, 1.2],
  flame: [58, 1.9],
  fireball: [60, 2.9],
  co2: [63, 1.9],
  lift: [65, 1.9],
  boom: [67, 3.9],
  crackle: [71, 3.4],
  spark: [75, 2.6],
  confetti: [78, 1.9],
  comet: [80, 1.9],
} satisfies Record<string, [number, number]>;
export type ArenaSound = keyof typeof ARENA;
export const ARENA_LENGTH = 82;
