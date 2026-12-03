// World scale: one grid cell is roughly 0.7 m. Soldiers are drawn about one cell wide.
export const CELL = 8;          // world units per grid cell
export const GW = 180;          // grid width in cells
export const GH = 120;          // grid height in cells
export const TS = 2;            // terrain texture pixels per world unit
export const WORLD_W = GW * CELL;
export const WORLD_H = GH * CELL;

// The enemy is at the top of the map (north). Shell fire and parapets face north.
export const NO_MANS_LAND = 0.26; // fraction of map height that is no man's land

export const DEPTH = {
  crawl: 0.45,   // shallow crawl trench, quick to dig
  trench: 1.0,   // full fire trench
  dugout: 1.35,  // deep shelter
};
