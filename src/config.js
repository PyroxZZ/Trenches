// World scale: one grid cell is roughly 0.7 m. Soldiers are drawn about one cell wide.
export const CELL = 8;          // world units per grid cell
// Map size: 120x70 by default; ?map=small, ?map=medium or ?map=large for other fields.
const SIZES = { small: [100, 60], normal: [120, 70], medium: [140, 80], large: [240, 120] };
const MAP = (typeof location !== 'undefined' && SIZES[new URLSearchParams(location.search).get('map')]) || SIZES.normal;
export const GW = MAP[0]; // grid width in cells (the front runs left to right)
export const GH = MAP[1]; // grid height in cells
export const TS = 2;            // terrain texture pixels per world unit
export const WORLD_W = GW * CELL;
export const WORLD_H = GH * CELL;

// Team 0 holds the left, team 1 the right. No man's land is the band between.
export const NML_START = 0.36;  // fraction of map width where no man's land begins (team 0 side)
export const NML_END = 0.64;    // and ends (team 1 side)
export const BUILD_LIMIT = 0.5; // a team may plan works up to the middle of the map

export const DEPTH = {
  crawl: 0.45,   // shallow crawl trench, quick to dig
  trench: 1.0,   // full fire trench
  dugout: 1.35,  // deep shelter
  post: 0.9,     // MG / mortar emplacement pit
};

export const TURN_TIME = 40;     // seconds of simulation per turn
export const START_SQUADS = 2;
export const MAX_SQUADS = 6;
export const REINFORCE_EVERY = 3; // turns

export const RANGE = { rifle: 26, mg: 40, mortar: 70 }; // in cells (field guns reach anywhere)
export const GUN_RELOAD = 2; // turns between barrages from one gun
export const POST_TYPES = new Set(['mg', 'mortar', 'gun', 'obs']); // crewed pits
export const SPOT_RANGE = 30;  // an observation post spots for mortars and guns this far around it
export const AMMO_RANGE = 16;  // posts this close to an ammunition store fire and reload faster

// Cells at least this deep count as trench: walking between trench and open ground means climbing.
export const TRENCH_DEPTH = 0.55;

export const STRUCT = {
  dugout: { w: 4, h: 3, depth: 1.35 },
  hq: { w: 3, h: 3, depth: 1.35 }, // the small supply bunker
  mg: { w: 2, h: 2, depth: 0.9 },
  mortar: { w: 2, h: 2, depth: 0.9 },
  gun: { w: 3, h: 3, depth: 0.7 },  // field gun: fires the artillery barrages
  obs: { w: 2, h: 2, depth: 0.9 },  // observation post: one spotter with field glasses
  ammo: { w: 3, h: 2, depth: 1.0 }, // ammunition store: dug-in crates of shells and belts
  fob: { w: 3, h: 3, depth: 1.35 }, // forward base: claims the ground around it, men come up through it
};

// Direction each team faces (towards the enemy).
export const fwd = (team) => (team === 0 ? 0 : Math.PI);
export const fwdX = (team) => (team === 0 ? 1 : -1);

// ---- Supply. Everything costs supply; each side earns some every turn.
export const SUPPLY_START = 150;
export const SUPPLY_INCOME = 50;      // per turn from the supply bunker
export const SUPPLY_PER_FOB = 15;     // per turn for each forward base held
export const COST = {
  trench: 0.4, crawl: 0.2, wire: 0.3, // per square
  dugout: 15, mg: 30, ammo: 20, fob: 60,
};
// Sections you can buy at night. They arrive at your most forward base.
export const UNITS = {
  rifle: { name: 'Rifles', cost: 60, men: 9 },
  assault: { name: 'Assault', cost: 75, men: 8 },
  engineer: { name: 'Engineers', cost: 45, men: 6 },
};
export const FOB_R = 16;   // a forward base claims the ground this many squares around it
export const FOB_TAKE = 10; // seconds the enemy must hold a forward base, unopposed, to wreck it
