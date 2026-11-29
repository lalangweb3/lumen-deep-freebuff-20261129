// LUMEN DEEP — the world: a seeded reef trench, its six Sun Pearls, the
// Surface Gate, and the static light field that every glow block feeds.
import {
  WX, WZ, WY, WATER, BLOCK, GATE, GATE_THICKNESS, PEARL_SPECS, WORLD_SEED, clamp01,
} from './config.js';
import { mulberry32, fbm2, hashBlock } from './random.js';

export class World {
  constructor(seed = WORLD_SEED) {
    this.seed = seed | 0;
    this.vox = new Uint8Array(WX * WZ * WY);
    this.light = new Uint8Array(WX * WZ * WY);
    this.floor = new Int16Array(WX * WZ);
    this.pearls = [];
    this.flora = [];
    this.gate = { ...GATE };
    this.placed = [];
    this.generate();
    this.recomputeLight();
  }

  idx(x, y, z) {
    return x + WX * (z + WZ * y);
  }

  inBounds(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < WX && y < WY && z < WZ;
  }

  get(x, y, z) {
    if (!this.inBounds(x, y, z)) return BLOCK.BASALT;
    return this.vox[this.idx(x, y, z)];
  }

  set(x, y, z, v) {
    if (!this.inBounds(x, y, z)) return false;
    this.vox[this.idx(x, y, z)] = v;
    return true;
  }

  isSolid(x, y, z) {
    if (!this.inBounds(x, y, z)) return true;
    return this.vox[this.idx(x, y, z)] !== BLOCK.WATER;
  }

  isSolidAt(px, py, pz) {
    return this.isSolid(Math.floor(px), Math.floor(py), Math.floor(pz));
  }

  floorAt(x, z) {
    if (x < 0 || z < 0 || x >= WX || z >= WZ) return WATER;
    return this.floor[x + WX * z];
  }

  generate() {
    const rng = mulberry32(this.seed);
    const cx = WX / 2;
    const cz = WZ / 2;
    const seed = this.seed;

    for (let z = 0; z < WZ; z++) {
      for (let x = 0; x < WX; x++) {
        const dx = x - cx;
        const dz = z - cz;
        const r = Math.sqrt(dx * dx + dz * dz);
        const bowl = Math.pow(Math.max(0, 1 - r / 55), 1.1);
        const rolling = (fbm2(x * 0.072, z * 0.072, seed) - 0.5) * 3.6;
        let f = Math.round(49 - 50 * bowl + rolling);
        f += rng() < 0.045 ? 1 : 0;
        f = Math.max(2, Math.min(44, f));
        this.floor[x + WX * z] = f;

        for (let y = 0; y <= f; y++) {
          const depth = f - y;
          let type;
          if (depth === 0) {
            type = f >= 33 ? BLOCK.SILT : f >= 17 ? BLOCK.REEF : BLOCK.DEEPSTONE;
          } else if (depth <= 2) {
            type = f >= 24 ? BLOCK.REEF : BLOCK.DEEPSTONE;
          } else {
            type = y < 7 ? BLOCK.BASALT : BLOCK.DEEPSTONE;
          }
          this.vox[this.idx(x, y, z)] = type;
        }
      }
    }

    // Coral thickets and reef spires: a little vertical structure to read depth by.
    for (let z = 2; z < WZ - 2; z++) {
      for (let x = 2; x < WX - 2; x++) {
        const f = this.floor[x + WX * z];
        const roll = hashBlock(x, 7, z);
        if (roll < 0.022 && f < 39) {
          const h = 2 + Math.floor(hashBlock(x, 9, z) * 5);
          for (let k = 1; k <= h && f + k < WATER - 1; k++) {
            this.vox[this.idx(x, f + k, z)] = BLOCK.REEF;
          }
        } else if (roll > 0.994 && f >= 20) {
          // A rare rose accent, grown two tall so it reads as coral, not confetti.
          this.vox[this.idx(x, f, z)] = BLOCK.CORAL;
          if (f + 1 < WATER - 1) this.vox[this.idx(x, f + 1, z)] = BLOCK.CORAL;
        }
      }
    }

    // Warm glow fans: permanent, seed-placed beacons that make the trench explorable.
    for (let z = 1; z < WZ - 1; z++) {
      for (let x = 1; x < WX - 1; x++) {
        const f = this.floor[x + WX * z];
        if (f + 1 >= WATER - 1) continue;
        const h = hashBlock(x, 21, z);
        if (h < 0.014) {
          this.set(x, f + 1, z, BLOCK.GLOWFAN);
          this.flora.push({ x, y: f + 1, z, light: 8 });
        }
      }
    }

    // The Surface Gate: a ring of pale stone standing on the shallow west shelf.
    const g = this.gate;
    for (let y = g.y - 7; y <= g.y + 7; y++) {
      for (let x = g.x - 7; x <= g.x + 7; x++) {
        for (let z = g.z - 5; z <= g.z + 5; z++) {
          if (this.inBounds(x, y, z)) this.vox[this.idx(x, y, z)] = BLOCK.WATER;
        }
      }
    }
    // A real arch, not a stone donut: two straight legs below the springline and
    // a semicircular crown above it. Each voxel is decided by 3x3 supersampled
    // coverage of the stone band, so the curve keeps its line instead of
    // stair-stepping at voxel scale (a single centre test read as a square).
    const R = g.radius;
    const spring = g.y;
    const foot = spring - R;
    const stone = (sx, sy) => {
      const dx = sx - g.x;
      const dy = sy - spring;
      if (dy >= 0) {
        return Math.abs(Math.hypot(dx, dy) - R) <= GATE_THICKNESS * 0.5;
      }
      if (sy < foot) return false;
      // Legs thicken slightly toward the foot, the way cut stone is stacked.
      const half = GATE_THICKNESS * 0.5 + 0.28 * clamp01(-dy / R);
      return Math.abs(Math.abs(dx) - R) <= half;
    };
    for (let y = Math.floor(foot); y <= Math.ceil(spring + R); y++) {
      for (let x = Math.floor(g.x - R - 2); x <= Math.ceil(g.x + R + 2); x++) {
        let cover = 0;
        for (let sub = 0; sub < 9 && cover < 5; sub++) {
          const sx = x + (sub % 3) / 3 + 1 / 6;
          const sy = y + Math.floor(sub / 3) / 3 + 1 / 6;
          if (stone(sx, sy)) cover++;
        }
        if (cover < 5) continue;
        this.set(x, y, g.z, BLOCK.GATE);
        this.set(x, y, g.z - 1, BLOCK.GATE);
      }
    }
    // A small ledge so the gate reads as architecture, not a floating hoop.
    for (let x = g.x - 5; x <= g.x + 5; x++) {
      for (let z = g.z - 2; z <= g.z + 2; z++) {
        if (this.get(x, g.y - 6, z) === BLOCK.WATER) this.set(x, g.y - 6, z, BLOCK.DEEPSTONE);
      }
    }
    this.set(g.x - 2, g.y - 5, g.z, BLOCK.GLOWFAN);
    this.set(g.x + 2, g.y - 5, g.z, BLOCK.GLOWFAN);

    // Six Sun Pearls, one per depth zone and a second in the trench.
    for (let i = 0; i < PEARL_SPECS.length; i++) {
      const s = PEARL_SPECS[i];
      let x = Math.round(cx + Math.cos(s.angle) * s.radius);
      let z = Math.round(cz + Math.sin(s.angle) * s.radius);
      x = Math.max(3, Math.min(WX - 4, x));
      z = Math.max(3, Math.min(WZ - 4, z));
      const f = this.floor[x + WX * z];
      let y = Math.max(s.y, f + 2);
      y = Math.min(WATER - 3, Math.round(y));
      // A pocket of open water so every pearl is swimmable from above.
      for (let dy = -2; dy <= 2; dy++) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (dx * dx + dy * dy + dz * dz <= 5) this.set(x + dx, y + dy, z + dz, BLOCK.WATER);
          }
        }
      }
      this.pearls.push({
        x: x + 0.5, y: y + 0.5, z: z + 0.5,
        cell: { x, y, z },
        zone: zoneOf(y),
        taken: false,
        phase: i * 1.37,
      });

      // Each pearl sleeps inside its own small bioluminescent garden: coral rim,
      // warm glow fans, and enough light to find the pocket once you are close.
      for (let dz = -7; dz <= 7; dz++) {
        for (let dx = -7; dx <= 7; dx++) {
          const d2 = dx * dx + dz * dz;
          if (d2 < 7 || d2 > 49) continue;
          const fx = x + dx;
          const fz = z + dz;
          if (fx < 1 || fz < 1 || fx >= WX - 1 || fz >= WZ - 1) continue;
          const ff = this.floor[fx + WX * fz];
          if (ff + 1 >= WATER - 1) continue;
          if (this.get(fx, ff + 1, fz) !== BLOCK.WATER) continue;
          const h = hashBlock(fx, 41 + i * 13, fz);
          if (h < 0.12) {
            this.set(fx, ff + 1, fz, BLOCK.GLOWFAN);
            this.flora.push({ x: fx, y: ff + 1, z: fz, light: 8 });
            if (h < 0.035 && ff + 2 < WATER - 1) this.set(fx, ff + 2, fz, BLOCK.GLOWFAN);
          } else if (h < 0.19) {
            this.set(fx, ff + 1, fz, BLOCK.CORAL);
            if (h < 0.035 && ff + 2 < WATER - 1) this.set(fx, ff + 2, fz, BLOCK.CORAL);
          }
        }
      }
      for (const a of [0.4, 3.4]) {
        const fx = Math.round(x + Math.cos(a) * 3.6);
        const fz = Math.round(z + Math.sin(a) * 3.6);
        const ff = this.floor[fx + WX * fz];
        if (this.get(fx, ff + 1, fz) === BLOCK.WATER) {
          this.set(fx, ff + 1, fz, BLOCK.GLOWFAN);
          this.flora.push({ x: fx, y: ff + 1, z: fz, light: 8 });
        }
      }
    }

    // Clear the spawn pocket just outside the gate, without eating the arch: the
    // bigger gate's right leg stands inside this box.
    for (let y = g.y - 3; y <= g.y + 2; y++) {
      for (let x = 12; x <= 19; x++) {
        for (let z = g.z - 3; z <= g.z + 3; z++) {
          if (this.get(x, y, z) === BLOCK.GATE) continue;
          this.set(x, y, z, BLOCK.WATER);
        }
      }
    }
  }

  recomputeLight() {
    const light = this.light;
    light.fill(0);
    const queue = new Int32Array(WX * WZ * WY * 2);
    let head = 0;
    let tail = 0;
    const push = (x, y, z, level) => {
      if (!this.inBounds(x, y, z)) return;
      const i = this.idx(x, y, z);
      if (level <= light[i] || tail >= queue.length) return;
      light[i] = level;
      queue[tail++] = i;
    };

    for (const f of this.flora) push(f.x, f.y, f.z, f.light);
    const g = this.gate;
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      push(
        Math.round(g.x + Math.cos(a) * g.radius),
        Math.round(g.y + Math.sin(a) * g.radius),
        g.z, 12,
      );
    }
    for (const p of this.pearls) {
      if (!p.taken) push(p.cell.x, p.cell.y, p.cell.z, 11);
    }
    for (const p of this.placed) push(p.x, p.y, p.z, 12);

    const strides = [1, -1, WX, -WX, WX * WZ, -WX * WZ];
    while (head < tail) {
      const i = queue[head++];
      const level = light[i];
      if (level <= 1) continue;
      const y = (i / (WX * WZ)) | 0;
      const rem = i - y * WX * WZ;
      const z = (rem / WX) | 0;
      const x = rem - z * WX;
      const next = level - 1;
      for (let d = 0; d < 6; d++) {
        const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0);
        const nz = z + (d === 2 ? 1 : d === 3 ? -1 : 0);
        const ny = y + (d === 4 ? 1 : d === 5 ? -1 : 0);
        if (nx < 0 || ny < 0 || nz < 0 || nx >= WX || ny >= WY || nz >= WZ) continue;
        const ni = i + strides[d];
        if (light[ni] >= next || tail >= queue.length) continue;
        if (this.vox[ni] !== BLOCK.WATER && this.vox[ni] !== BLOCK.GLOWFAN) continue;
        light[ni] = next;
        queue[tail++] = ni;
      }
    }
    this.lightVersion = (this.lightVersion || 0) + 1;
  }

  lightAt(px, py, pz) {
    const x = Math.floor(px);
    const y = Math.floor(py);
    const z = Math.floor(pz);
    if (!this.inBounds(x, y, z)) return 0;
    return this.light[this.idx(x, y, z)];
  }

  setPlaced(x, y, z, type) {
    const old = this.get(x, y, z);
    if (!this.set(x, y, z, type)) return false;
    if (type === BLOCK.WATER) {
      this.placed = this.placed.filter((p) => !(p.x === x && p.y === y && p.z === z));
    } else if (type === BLOCK.GLOWBLOCK) {
      this.placed.push({ x, y, z });
    }
    this.recomputeLight();
    return old;
  }

  countPlaced() {
    return this.placed.length;
  }
}

export function zoneOf(y) {
  if (y >= 33) return 0;
  if (y >= 25) return 1;
  if (y >= 17) return 2;
  if (y >= 9) return 3;
  return 4;
}

// A tiny DDA raycast used by both the renderer (per pixel) and the player's
// break/place aim. Returns the first solid voxel and the face we entered.
export function raycast(world, ox, oy, oz, dx, dy, dz, maxDist = 6) {
  let x = Math.floor(ox);
  let y = Math.floor(oy);
  let z = Math.floor(oz);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const stepZ = dz > 0 ? 1 : -1;
  const tDeltaX = Math.abs(1 / dx);
  const tDeltaY = Math.abs(1 / dy);
  const tDeltaZ = Math.abs(1 / dz);
  let tMaxX = ((stepX > 0 ? x + 1 - ox : ox - x)) * tDeltaX;
  let tMaxY = ((stepY > 0 ? y + 1 - oy : oy - y)) * tDeltaY;
  let tMaxZ = ((stepZ > 0 ? z + 1 - oz : oz - z)) * tDeltaZ;
  let t = 0;
  let axis = 0;
  let sign = 1;
  let px = x;
  let py = y;
  let pz = z;
  for (let i = 0; i < 128 && t <= maxDist; i++) {
    if (world.isSolid(x, y, z)) {
      return {
        hit: true, dist: t, x, y, z, px, py, pz, axis, sign,
        block: world.get(x, y, z),
      };
    }
    px = x;
    py = y;
    pz = z;
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX;
      t = tMaxX;
      tMaxX += tDeltaX;
      axis = 0;
      sign = -stepX;
    } else if (tMaxY < tMaxZ) {
      y += stepY;
      t = tMaxY;
      tMaxY += tDeltaY;
      axis = 1;
      sign = -stepY;
    } else {
      z += stepZ;
      t = tMaxZ;
      tMaxZ += tDeltaZ;
      axis = 2;
      sign = -stepZ;
    }
  }
  return { hit: false, dist: maxDist };
}
