// LUMEN DEEP — shared constants, palette and block vocabulary.
// Everything here is original to this game: a reef trench called the Lumen Deep,
// its Sun Pearls, its Surface Gate and the glow-block twist.

export const WX = 96;
export const WZ = 96;
export const WY = 56;
export const WATER = 47;
export const MAX_LIGHT = 240;
export const MAX_OXYGEN = 100;

// Lantern economy. A glow block refills the lantern faster than it drains, but
// only inside a tight radius and at a falling rate: built light is a local
// safety net, not a free refuel. Before this was a flat +3.2/s within 6.5
// blocks, which made the whole dive slack.
export const LANTERN_DRAIN = 1.15; // seconds of light lost per second at the shelf
export const LANTERN_DRAIN_DEEP = 0.45; // extra drain at full depth
export const GLOW_REACH = 5.6; // blocks: how far placed light reaches the diver
export const GLOW_RECHARGE_MIN = 1.8; // refill/s at the edge of reach
export const GLOW_RECHARGE_MAX = 3.0; // refill/s right against the block
export const GLOW_BLOCK_COST = 10; // light spent to place one glow block

// Surface Gate arch: thickness of the stone band in blocks. The arch is
// rasterised from supersampled coverage so the curve stays round at voxel scale.
export const GATE_THICKNESS = 1.7;

export const WORLD_SEED = 0x1a2b3c4d;

// Internal raycast buffer. The display canvas is 1920x1080 (2x of 960x540),
// so the scene is softly upscaled and all HUD/post work stays razor sharp.
export const SCENE_W = 480;
export const SCENE_H = 270;
export const HQ_SCENE_W = 960;
export const HQ_SCENE_H = 540;

export const BLOCK = {
  WATER: 0,
  SILT: 1,
  REEF: 2,
  DEEPSTONE: 3,
  BASALT: 4,
  CORAL: 5,
  GLOWFAN: 6,
  GLOWBLOCK: 7,
  GATE: 8,
};

// Coherent cold palette + the one warm accent. No saturated red/green pair.
export const PALETTE = {
  deepWater: [11, 30, 51],
  midWater: [15, 46, 77],
  teal: [20, 96, 107],
  warm: [255, 180, 84],
  warmPale: [255, 217, 138],
  farWarm: [255, 217, 138],
  coral: [255, 122, 122],
  pearl: [242, 247, 250],
  ink: [6, 18, 30],
  mist: [150, 196, 206],
};

// Base block colours, kept muted and cool; the warmth comes from light, not paint.
export const BLOCK_COLORS = [
  [0, 0, 0], // water
  [96, 110, 108], // silt — cold sand
  [44, 80, 94], // reefstone
  [30, 54, 70], // deepstone
  [22, 38, 52], // basalt
  [150, 98, 104], // coral (rare, dusty rose)
  [30, 64, 68], // glow fan: dark teal stem, warm lit top added by the renderer
  [255, 180, 84], // placed glow block
  [128, 154, 164], // gate stone — pale steel, never white
];

export const BLOCK_NAMES = [
  'water', 'silt', 'reefstone', 'deepstone', 'basalt', 'coral', 'glow fan', 'glow block', 'gate stone',
];

export const ZONES = [
  { name: 'Sunlit Shelf', top: 47, bottom: 33, amb: 0.56, fog: 0.028 },
  { name: 'Twilight Reef', top: 33, bottom: 25, amb: 0.28, fog: 0.043 },
  { name: 'Deep Garden', top: 25, bottom: 17, amb: 0.14, fog: 0.058 },
  { name: 'Midnight Abyss', top: 17, bottom: 9, amb: 0.07, fog: 0.076 },
  { name: 'The Trench', top: 9, bottom: 0, amb: 0.035, fog: 0.094 },
];

export function zoneAt(y) {
  for (let i = 0; i < ZONES.length; i++) {
    const z = ZONES[i];
    if (y >= z.bottom) return i;
  }
  return ZONES.length - 1;
}

// Six Sun Pearls spread across the five depth zones (the trench holds two).
export const PEARL_SPECS = [
  { angle: 0.7, radius: 30, y: 38 },
  { angle: 2.5, radius: 23, y: 30 },
  { angle: 4.2, radius: 16, y: 23 },
  { angle: 5.6, radius: 11, y: 16 },
  { angle: 1.6, radius: 5, y: 8 },
  { angle: 3.9, radius: 2.6, y: 5.4 },
];

// The Surface Gate sits on a shallow shelf near the west edge. `y` is the
// springline where the straight legs meet the semicircular crown; `lookY` is
// the visual centre of the opening, which is what cameras and halos aim at.
export const GATE = { x: 8, z: 48, y: 41, radius: 5, lookY: 38.6 };

export function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export const START = { x: 15.5, y: 42, z: 48, yaw: Math.PI / 2, pitch: -0.06 };

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
