// LUMEN DEEP — diver movement, lantern/oxygen economy and the break/place verbs.
// Kept free of DOM so the rules can be tested headlessly.
import {
  WX, WZ, WY, WATER, MAX_LIGHT, MAX_OXYGEN, BLOCK, GATE, START, clamp, smoothstep,
  LANTERN_DRAIN, LANTERN_DRAIN_DEEP, GLOW_REACH, GLOW_RECHARGE_MIN, GLOW_RECHARGE_MAX,
  GLOW_BLOCK_COST,
} from './config.js';
import { raycast } from './world.js';
import { applyCurrents } from './currents.js';

export function createPlayer() {
  return {
    x: START.x,
    y: START.y,
    z: START.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: START.yaw,
    pitch: START.pitch,
    bob: 0,
    move: 0,
    radius: 0.29,
  };
}

export function createRunState() {
  return {
    mode: 'title', // title | playing | won | lost
    light: MAX_LIGHT,
    oxygen: MAX_OXYGEN,
    pearls: 0,
    elapsed: 0,
    reason: '',
    shake: 0,
    flash: 0,
    flashCool: 0,
    toast: '',
    toastT: 0,
    recharge: 0,
    nearGate: false,
    lastPearl: null,
    deepest: 0,
  };
}

export function addToast(state, text, seconds = 2.4) {
  state.toast = text;
  state.toastT = seconds;
}

export function addShake(state, amount) {
  state.shake = Math.min(1, state.shake + amount);
}

// Frame-rate independent damping.
function damp(current, target, rate, dt) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

export function updatePlayer(player, world, input, dt, currents = null) {
  const f = input.forward ? 1 : input.back ? -1 : 0;
  const s = input.right ? 1 : input.left ? -1 : 0;
  const u = input.up ? 1 : input.down ? -1 : 0;

  const cy = Math.cos(player.yaw);
  const sy = Math.sin(player.yaw);
  const cp = Math.cos(player.pitch);
  const sp = Math.sin(player.pitch);

  // Swim along the gaze, with absolute up/down for fine control.
  let wx = (sy * cp * f + cy * s) * 8.2;
  let wy = (sp * f) * 8.2 + u * 6.4;
  let wz = (cy * cp * f - sy * s) * 8.2;

  const len = Math.hypot(wx, wy, wz);
  if (len > 8.6) {
    wx = (wx / len) * 8.6;
    wy = (wy / len) * 8.6;
    wz = (wz / len) * 8.6;
  }

  player.vx = damp(player.vx, wx, 7.5, dt);
  player.vy = damp(player.vy, wy, 7.5, dt);
  player.vz = damp(player.vz, wz, 7.5, dt);

  // Deep-water currents push the diver's velocity; the solid checks below still
  // decide where the water lets them go.
  if (currents) applyCurrents(player, currents, dt);

  const r = player.radius;
  const solidAt = (x, y, z) => {
    const x0 = Math.floor(x - r);
    const x1 = Math.floor(x + r);
    const y0 = Math.floor(y - r);
    const y1 = Math.floor(y + r);
    const z0 = Math.floor(z - r);
    const z1 = Math.floor(z + r);
    for (let yy = y0; yy <= y1; yy++) {
      for (let zz = z0; zz <= z1; zz++) {
        for (let xx = x0; xx <= x1; xx++) {
          if (world.isSolid(xx, yy, zz)) return true;
        }
      }
    }
    return false;
  };

  const nx = player.x + player.vx * dt;
  if (!solidAt(nx, player.y, player.z)) player.x = nx;
  else player.vx *= 0.25;

  const ny = player.y + player.vy * dt;
  if (!solidAt(player.x, ny, player.z)) player.y = ny;
  else player.vy *= 0.25;

  const nz = player.z + player.vz * dt;
  if (!solidAt(player.x, player.y, nz)) player.z = nz;
  else player.vz *= 0.25;

  player.x = clamp(player.x, 0.6, WX - 0.6);
  player.z = clamp(player.z, 0.6, WZ - 0.6);
  player.y = clamp(player.y, 0.6, WY - 2);

  const speed = Math.hypot(player.vx, player.vy, player.vz);
  player.move = damp(player.move, Math.min(1, speed / 7), 5, dt);
  player.bob += dt * (2.2 + player.move * 5.4);
}

export function eye(player) {
  return {
    x: player.x,
    y: player.y + Math.sin(player.bob) * 0.035 * player.move,
    z: player.z,
  };
}

export function lookVectors(yaw, pitch) {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return {
    fwd: [sy * cp, sp, cy * cp],
    right: [cy, 0, -sy],
    up: [-sy * sp, cp, -cy * sp],
  };
}

// 0 at the edge of a glow block's reach, 1 right against it. Only placed light
// counts: the gate and wild glow fans are landmarks, not fuel.
export function glowRecharge(world, player) {
  if (!world.placed || world.placed.length === 0) return 0;
  let best = 0;
  for (const p of world.placed) {
    const dx = p.x + 0.5 - player.x;
    const dy = p.y + 0.5 - player.y;
    const dz = p.z + 0.5 - player.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= GLOW_REACH) continue;
    const strength = 1 - d / GLOW_REACH;
    if (strength > best) best = strength;
  }
  return best;
}

// The whole resource loop in one place: lantern drains, nearby placed light
// recharges it, oxygen refills only at the surface; then win/lose is settled.
export function tickRun(state, player, world, dt) {
  if (state.mode !== 'playing') return;

  state.elapsed += dt;
  const depth = Math.max(0, WATER - player.y);
  state.deepest = Math.max(state.deepest, depth);

  const recharge = glowRecharge(world, player);
  state.recharge = recharge;

  const drain = LANTERN_DRAIN + smoothstep(12, 40, depth) * LANTERN_DRAIN_DEEP;
  const gain = recharge > 0
    ? GLOW_RECHARGE_MIN + (GLOW_RECHARGE_MAX - GLOW_RECHARGE_MIN) * recharge
    : 0;
  state.light = clamp(state.light - (drain - gain) * dt, 0, MAX_LIGHT);

  if (player.y < WATER - 0.7) {
    state.oxygen = clamp(state.oxygen - 1.85 * dt, 0, MAX_OXYGEN);
  } else {
    state.oxygen = clamp(state.oxygen + 30 * dt, 0, MAX_OXYGEN);
  }

  state.nearGate = Math.hypot(player.x - GATE.x, player.y - GATE.y, player.z - GATE.z) < 4.6;

  if (state.light <= 0) {
    state.light = 0;
    state.mode = 'lost';
    state.reason = 'Your lantern went dark.';
    state.shake = 1;
  } else if (state.oxygen <= 0) {
    state.oxygen = 0;
    state.mode = 'lost';
    state.reason = 'Your air ran out.';
    state.shake = 1;
  } else if (state.pearls >= 6 && state.nearGate) {
    state.mode = 'won';
    state.reason = 'All six Sun Pearls are home.';
  }
}

export function collectPearls(state, player, world) {
  let got = 0;
  for (const pearl of world.pearls) {
    if (pearl.taken) continue;
    const dx = pearl.x - player.x;
    const dy = pearl.y - player.y;
    const dz = pearl.z - player.z;
    if (dx * dx + dy * dy + dz * dz < 3.2) {
      pearl.taken = true;
      state.pearls++;
      got++;
      state.lastPearl = pearl;
      state.light = clamp(state.light + 34, 0, MAX_LIGHT);
      state.flash = 0.9;
      addShake(state, 0.22);
      const zoneNames = ['Sunlit Shelf', 'Twilight Reef', 'Deep Garden', 'Midnight Abyss', 'The Trench'];
      addToast(state, `Sun Pearl ${state.pearls} / 6 · ${zoneNames[pearl.zone]}`, 3);
    }
  }
  if (got > 0) world.recomputeLight();
  return got;
}

export function aimBlock(world, player, maxDist = 5.4) {
  const e = eye(player);
  const { fwd } = lookVectors(player.yaw, player.pitch);
  return raycast(world, e.x, e.y, e.z, fwd[0], fwd[1], fwd[2], maxDist);
}

export function breakBlock(world, player, state) {
  const hit = aimBlock(world, player);
  if (!hit.hit || hit.block === BLOCK.GATE) return { ok: false, reason: 'gate' };
  const type = hit.block;
  world.set(hit.x, hit.y, hit.z, BLOCK.WATER);
  if (type === BLOCK.GLOWFAN) {
    world.flora = world.flora.filter((f) => !(f.x === hit.x && f.y === hit.y && f.z === hit.z));
  }
  if (type === BLOCK.GLOWBLOCK) {
    world.placed = world.placed.filter((p) => !(p.x === hit.x && p.y === hit.y && p.z === hit.z));
  }
  world.recomputeLight();
  addShake(state, 0.12);
  state.flash = Math.max(state.flash, 0.2);
  return { ok: true, hit, type };
}

export function placeBlock(world, player, state) {
  if (state.light < GLOW_BLOCK_COST + 2) {
    addToast(state, 'Too little lantern light to spin a glow block.', 2);
    return { ok: false, reason: 'light' };
  }
  const hit = aimBlock(world, player);
  if (!hit.hit) return { ok: false, reason: 'aim' };
  let x = hit.x;
  let y = hit.y;
  let z = hit.z;
  if (hit.axis === 0) x += hit.sign;
  else if (hit.axis === 1) y += hit.sign;
  else z += hit.sign;
  if (!world.inBounds(x, y, z) || world.get(x, y, z) !== BLOCK.WATER) {
    return { ok: false, reason: 'space' };
  }
  const dx = player.x - (x + 0.5);
  const dy = player.y - (y + 0.5);
  const dz = player.z - (z + 0.5);
  if (dx * dx + dy * dy + dz * dz < 0.8) {
    return { ok: false, reason: 'self' };
  }
  world.set(x, y, z, BLOCK.GLOWBLOCK);
  world.placed.push({ x, y, z });
  world.recomputeLight();
  state.light = Math.max(0, state.light - GLOW_BLOCK_COST);
  state.flash = Math.max(state.flash, 0.25);
  addShake(state, 0.16);
  return { ok: true, x, y, z };
}
