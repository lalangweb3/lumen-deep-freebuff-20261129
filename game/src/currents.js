// LUMEN DEEP — Abyssal Currents. The Midnight Abyss and The Trench are not
// still water: a pair of deep bands swirl around the trench bowl, dragging the
// diver sideways and (in the trench) lifting them toward the shelf. Currents are
// only force + streaks, so the rules stay headless and testable.
import { WX, WZ, BLOCK, WATER, clamp, smoothstep } from './config.js';

// Each band is an annulus in plan view: full strength inside `core`, easing to
// nothing at `radius`, with a vertical window so the flow has a top and bottom.
export const CURRENT_BANDS = [
  {
    name: 'Midnight Abyss',
    yMin: 8.6,
    yMax: 17.6,
    radius: 40,
    core: 26,
    strength: 5.4,
    swirl: 1,
    lift: -0.5,
    phase: 0.7,
  },
  {
    name: 'The Trench',
    yMin: 0.8,
    yMax: 8.8,
    radius: 26,
    core: 15,
    strength: 7.6,
    swirl: -1,
    lift: 1.2,
    phase: 2.9,
  },
];

export function createCurrents(world) {
  const cx = WX / 2;
  const cz = WZ / 2;
  return {
    zones: CURRENT_BANDS.map((b) => ({ ...b, cx, cz, seed: world ? world.seed : 0 })),
    streaks: [],
    time: 0,
    spawnT: 0,
  };
}

// The force at a point, in blocks/s of push. Zero outside every band, so the
// shelf and the pearl gardens stay calm.
export function currentAt(currents, x, y, z, time = 0) {
  let fx = 0;
  let fy = 0;
  let fz = 0;
  for (const zn of currents.zones) {
    if (y < zn.yMin || y > zn.yMax) continue;
    const dx = x - zn.cx;
    const dz = z - zn.cz;
    const r = Math.hypot(dx, dz);
    if (r > zn.radius || r < 0.0001) continue;
    // Strong in the core of the band, feathered at both rims.
    const radial = smoothstep(zn.radius, zn.core, r);
    const vertical = smoothstep(zn.yMin - 2.6, zn.yMin + 2.2, y)
      * smoothstep(zn.yMax + 2.6, zn.yMax - 2.0, y);
    if (radial <= 0 || vertical <= 0) continue;
    // Slow breathing so the flow never looks like a conveyor belt.
    const breathe = 0.72 + 0.28 * Math.sin(time * 0.55 + zn.phase + r * 0.19);
    const s = zn.strength * radial * vertical * breathe;
    // Tangential swirl around the trench axis, plus the band's lift/downdraft.
    fx += (-dz / r) * s * zn.swirl;
    fz += (dx / r) * s * zn.swirl;
    fy += zn.lift * s * 0.55 * (0.6 + 0.4 * Math.sin(time * 0.9 + zn.phase));
  }
  return { x: fx, y: fy, z: fz };
}

export function currentSpeed(currents, x, y, z, time = 0) {
  const c = currentAt(currents, x, y, z, time);
  return Math.hypot(c.x, c.y, c.z);
}

// Currents push the diver's velocity, never their position directly: the normal
// solid-check integration in updatePlayer still decides what the water allows.
export const CURRENT_DRAG = 3.2;

export function applyCurrents(player, currents, dt) {
  const c = currentAt(currents, player.x, player.y, player.z, currents.time);
  if (c.x === 0 && c.y === 0 && c.z === 0) return c;
  player.vx += c.x * CURRENT_DRAG * dt;
  player.vy += c.y * CURRENT_DRAG * dt;
  player.vz += c.z * CURRENT_DRAG * dt;
  return c;
}

// --- particle streaks -------------------------------------------------------
// Motes of silt dragged by the flow. They only exist around the diver and only
// while they are in deep water, so the shelf stays clean and the cost stays low.

function spawnStreak(currents, world, player) {
  // Seed around the diver, not around the whole band: the streaks are a local
  // read on the water, and most of the annulus sits inside the trench walls.
  const angle = Math.random() * Math.PI * 2;
  const r = 5 + Math.sqrt(Math.random()) * 24;
  const x = player.x + Math.cos(angle) * r;
  const z = player.z + Math.sin(angle) * r;
  const y = clamp(player.y + (Math.random() - 0.5) * 11, 0.7, WATER - 0.8);
  if (world && world.get(Math.floor(x), Math.floor(y), Math.floor(z)) !== BLOCK.WATER) return;
  const c = currentAt(currents, x, y, z, currents.time);
  const speed = Math.hypot(c.x, c.y, c.z);
  if (speed < 0.15) return;
  const life = 1.1 + Math.random() * 1.6;
  currents.streaks.push({
    x, y, z,
    dx: c.x / speed,
    dy: c.y / speed,
    dz: c.z / speed,
    len: 0.5 + Math.random() * 1.1,
    life,
    max: life,
    warm: Math.random() < 0.18,
  });
}

export function updateCurrentStreaks(currents, world, player, dt) {
  currents.time += dt;

  // No streaks on the shelf: the current bands are a deep-water read.
  if (player.y > 21) {
    if (currents.streaks.length) currents.streaks.length = 0;
    return;
  }

  currents.spawnT -= dt;
  while (currents.spawnT <= 0 && currents.streaks.length < 90) {
    currents.spawnT += 0.05;
    spawnStreak(currents, world, player);
    if (currents.streaks.length >= 90) break;
  }
  if (currents.spawnT < 0) currents.spawnT = 0;

  let w = 0;
  for (const s of currents.streaks) {
    const c = currentAt(currents, s.x, s.y, s.z, currents.time);
    s.x += c.x * 1.5 * dt;
    s.y += c.y * 1.5 * dt;
    s.z += c.z * 1.5 * dt;
    s.life -= dt;
    const speed = Math.hypot(c.x, c.y, c.z);
    if (speed > 0.05) {
      s.dx = c.x / speed;
      s.dy = c.y / speed;
      s.dz = c.z / speed;
      s.len = 0.5 + speed * 0.16;
    }
    const solid = world && world.get(Math.floor(s.x), Math.floor(s.y), Math.floor(s.z)) !== BLOCK.WATER;
    const far = Math.hypot(s.x - player.x, s.y - player.y, s.z - player.z) > 46;
    if (s.life <= 0 || solid || far) continue;
    currents.streaks[w++] = s;
  }
  currents.streaks.length = w;
}

// Streaks are drawn on the display canvas with the same projection the renderer
// uses for its sprites, so they sit in the scene instead of on top of it.
export function drawCurrentStreaks(ctx, currents, view) {
  if (!currents.streaks.length) return;
  const { project, width, height, scale } = view;
  if (!project) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const s of currents.streaks) {
    const head = project({ x: s.x, y: s.y, z: s.z });
    if (!head || head.z > 40) continue;
    const tail = project({
      x: s.x - s.dx * s.len,
      y: s.y - s.dy * s.len,
      z: s.z - s.dz * s.len,
    });
    if (!tail) continue;
    if (head.x < -30 || head.y < -30 || head.x > width + 30 || head.y > height + 30) continue;
    const fade = clamp(s.life / s.max, 0, 1);
    const near = clamp(1 - head.z / 40, 0, 1);
    const alpha = fade * near * 0.4;
    if (alpha <= 0.012) continue;
    ctx.strokeStyle = s.warm
      ? `rgba(255, 217, 138, ${alpha})`
      : `rgba(160, 224, 222, ${alpha})`;
    ctx.lineWidth = Math.max(1, (s.warm ? 1.6 : 1.2) * scale * (0.6 + near));
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.lineTo(head.x, head.y);
    ctx.stroke();
  }
  ctx.restore();
}

// Small helper for the HUD-free current read: how strongly the water is moving
// on the diver right now, 0..1. Used for the camera's subtle lean only.
export function currentInfluence(currents, player) {
  if (!currents) return 0;
  const s = currentSpeed(currents, player.x, player.y, player.z, currents.time);
  return clamp(s / 7.6, 0, 1);
}

export function waterDepthBand(y) {
  if (y < 9) return 'The Trench';
  if (y < 17.6) return 'Midnight Abyss';
  if (y < WATER) return 'open water';
  return 'surface';
}
