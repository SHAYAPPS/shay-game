/** Which picture lies where on the sheets in public/pics. Written by tools/pictures.mjs. */
export const SHEETS: Partial<Record<string, { file: string; cols: number; rows: number; names: string[] }>> = {
  "look": {
    "file": "look-78ae46.webp",
    "cols": 7,
    "rows": 4,
    "names": ["Supernova", "Sweepers", "Machine gun", "Vortex", "Pistons", "Crossfire", "Cathedral", "Equaliser", "Anthem", "Golden hour", "Big wave", "Converge", "Rise", "Shutter", "Pulse", "Columns", "Spot dance", "Cross light", "Chaser", "Moonlight", "Halo", "Mirror ball", "Liquid sky", "Aurora", "Only screens", "Searchlights", "Reveal", "Farewell"]
  },
  "fx": {
    "file": "fx-d26265.webp",
    "cols": 7,
    "rows": 3,
    "names": ["strobe", "blind", "white", "black", "fan", "sheet", "tunnel", "grid", "scan", "burst", "cage", "wave", "flame", "fireball", "co2", "spark", "waterfall", "confetti", "streamer", "firework", "comet"]
  },
  "moment": {
    "file": "moment-4461e8.webp",
    "cols": 4,
    "rows": 4,
    "names": ["drop", "ice", "techno", "fire", "lasers", "white", "sing", "party", "finale", "build", "breath", "drive", "phones", "north", "open", "bye"]
  },
  "wall": {
    "file": "wall-f8b7b4.webp",
    "cols": 7,
    "rows": 6,
    "names": ["words", "silk", "aurora", "ocean", "nebula", "dust", "contours", "ribbons", "smoke", "equaliser", "rings", "stripes", "truchet", "halftone", "plane", "bricks", "tunnel", "kaleido", "burst", "blocks", "terrain", "squares", "eye", "bolt", "chrome", "lattice", "warp", "iris", "riser", "glints", "sun", "rays", "triangles", "gold", "shells", "stars", "dunes", "palms", "beasts", "mosaic", "artwork"]
  }
};
