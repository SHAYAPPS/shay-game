/** Which picture lies where on the sheets in public/pics. Written by tools/pictures.mjs. */
export const SHEETS: Partial<Record<string, { file: string; cols: number; rows: number; names: string[] }>> = {
  "look": {
    "file": "look-91e594.webp",
    "cols": 7,
    "rows": 4,
    "names": ["Supernova", "Sweepers", "Machine gun", "Vortex", "Pistons", "Crossfire", "Cathedral", "Equaliser", "Anthem", "Golden hour", "Big wave", "Converge", "Rise", "Shutter", "Pulse", "Columns", "Spot dance", "Cross light", "Chaser", "Moonlight", "Halo", "Mirror ball", "Liquid sky", "Aurora", "Only screens", "Searchlights", "Reveal", "Farewell"]
  },
  "fx": {
    "file": "fx-a13b22.webp",
    "cols": 7,
    "rows": 3,
    "names": ["strobe", "blind", "white", "black", "fan", "sheet", "tunnel", "grid", "scan", "burst", "cage", "wave", "flame", "fireball", "co2", "spark", "waterfall", "confetti", "streamer", "firework", "comet"]
  },
  "moment": {
    "file": "moment-b4770e.webp",
    "cols": 4,
    "rows": 4,
    "names": ["drop", "ice", "techno", "fire", "lasers", "white", "sing", "party", "finale", "build", "breath", "drive", "phones", "north", "open", "bye"]
  }
};
