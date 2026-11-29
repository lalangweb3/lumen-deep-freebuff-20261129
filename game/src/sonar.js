// LUMEN DEEP — Sonar Pulse. Press E for a short acoustic ping that reveals the
// bearing to the nearest uncollected Sun Pearl: a fading ring plus a chevron.
// Deliberately temporary feedback only — no HUD pill, no map, no marker that
// survives the pulse. Kept DOM-free so the rules stay testable.
import { clamp } from './config.js';

export const SONAR_COOLDOWN = 8;   // seconds between pulses
export const SONAR_DURATION = 2.4; // how long the ring and chevron stay up
export const SONAR_REACH = 110;    // blocks: how far a pulse can find a pearl

export function createSonar() {
  return { cool: 0, t: 0, found: false, dist: 0, target: null, pulses: 0 };
}

export function nearestPearl(world, player) {
  let best = null;
  let bestDist = Infinity;
  for (const pearl of world.pearls) {
    if (pearl.taken) continue;
    const dx = pearl.x - player.x;
    const dy = pearl.y - player.y;
    const dz = pearl.z - player.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < bestDist) {
      bestDist = d;
      best = pearl;
    }
  }
  if (!best || bestDist > SONAR_REACH) return null;
  return { pearl: best, dist: bestDist };
}

export function emitSonar(sonar, world, player) {
  if (sonar.cool > 0) return { ok: false, reason: 'cooldown', cool: sonar.cool };
  const near = nearestPearl(world, player);
  sonar.cool = SONAR_COOLDOWN;
  sonar.t = SONAR_DURATION;
  sonar.found = Boolean(near);
  sonar.target = near ? near.pearl : null;
  sonar.dist = near ? near.dist : 0;
  sonar.pulses++;
  return { ok: true, found: Boolean(near), dist: sonar.dist };
}

export function tickSonar(sonar, dt) {
  sonar.cool = Math.max(0, sonar.cool - dt);
  sonar.t = Math.max(0, sonar.t - dt);
}

export function sonarStrength(sonar) {
  return sonar.t > 0 ? clamp(sonar.t / SONAR_DURATION, 0, 1) : 0;
}

// Live bearing to the pearl, relative to where the diver is looking. The
// chevron keeps tracking the pearl while the pulse lasts, so turning is useful.
export function sonarBearing(sonar, player) {
  if (!sonar.target) return null;
  const dx = sonar.target.x - player.x;
  const dy = sonar.target.y - player.y;
  const dz = sonar.target.z - player.z;
  let bearing = Math.atan2(dx, dz) - player.yaw;
  while (bearing > Math.PI) bearing -= Math.PI * 2;
  while (bearing < -Math.PI) bearing += Math.PI * 2;
  const flat = Math.hypot(dx, dz);
  return { bearing, elev: Math.atan2(dy, flat) - player.pitch, dist: Math.hypot(dx, dy, dz) };
}

function chevron(ctx, x, y, angle, size, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle + Math.PI / 2);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = 'rgba(255,217,138,0.95)';
  ctx.lineWidth = Math.max(1.4, size * 0.22);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-size * 0.62, size * 0.30);
  ctx.lineTo(0, -size * 0.52);
  ctx.lineTo(size * 0.62, size * 0.30);
  ctx.stroke();
  ctx.restore();
}

// Draw on the display canvas (not the ray buffer): the ring has to stay crisp
// while the scene underneath keeps its soft upscale.
export function drawSonarPulse(ctx, sonar, view) {
  const k = sonarStrength(sonar);
  if (k <= 0) return;
  const { width, height, scale, player } = view;
  const cx = width / 2;
  const cy = height / 2;
  const grow = 1 - k;
  const maxR = Math.min(width, height) * 0.46;
  const ring = 34 * scale + grow * maxR;
  const fade = k * (0.35 + 0.65 * k);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // The pulse itself: a ring leaving the diver's own lantern and dying out.
  ctx.globalAlpha = 0.5 * fade;
  ctx.strokeStyle = 'rgba(160, 224, 222, 0.85)';
  ctx.lineWidth = Math.max(1.2, 3.2 * scale * k);
  ctx.beginPath();
  ctx.ellipse(cx, cy, ring, ring * 0.72, 0, 0, Math.PI * 2);
  ctx.stroke();

  // A second echo a beat behind, so the wave reads as sound not as UI.
  const echo = Math.max(0, ring - 52 * scale * (0.4 + k));
  if (echo > 8) {
    ctx.globalAlpha = 0.22 * fade;
    ctx.lineWidth = Math.max(1, 1.6 * scale);
    ctx.beginPath();
    ctx.ellipse(cx, cy, echo, echo * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const b = sonarBearing(sonar, player);
  if (sonar.found && b) {
    const ax = clamp(cx + Math.tan(clamp(b.bearing, -1.15, 1.15)) * width * 0.30, 44 * scale, width - 44 * scale);
    const ay = clamp(cy - Math.tan(clamp(b.elev, -1.15, 1.15)) * height * 0.32, 58 * scale, height - 84 * scale);

    // A faint spoke from the diver toward the answer.
    ctx.globalAlpha = 0.16 * fade;
    ctx.strokeStyle = 'rgba(160, 224, 222, 0.9)';
    ctx.lineWidth = Math.max(1, 1.3 * scale);
    ctx.setLineDash([8 * scale, 12 * scale]);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ax, ay);
    ctx.stroke();
    ctx.setLineDash([]);

    // The direction chevron, brightening as the pulse peaks.
    chevron(ctx, ax, ay, Math.atan2(ay - cy, ax - cx), 15 * scale, 0.5 + 0.5 * k);

    // Distance callout: metres of open water between the diver and the pearl.
    ctx.globalAlpha = 0.55 + 0.4 * k;
    ctx.fillStyle = '#FFD98A';
    ctx.font = `600 ${Math.round(13 * scale)}px "Avenir Next", "Segoe UI", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${Math.round(b.dist)} m`, ax, ay + 22 * scale);

    // If the pearl is actually in frame, ring it so the bearing resolves to a
    // place rather than only a direction.
    const p = view.project(sonar.target);
    if (p && p.z > 0.4 && p.x > 0 && p.y > 0 && p.x < width && p.y < height) {
      ctx.globalAlpha = 0.35 + 0.5 * k;
      ctx.strokeStyle = 'rgba(255,217,138,0.9)';
      ctx.lineWidth = Math.max(1.2, 1.8 * scale);
      const r = Math.max(9 * scale, 0.55 * p.scale);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * (0.55 + 0.45 * grow), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.restore();
}
