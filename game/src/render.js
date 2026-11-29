// LUMEN DEEP — software voxel renderer + full-resolution atmosphere pass.
// The world is ray-marched per pixel into a small buffer; the display canvas is
// 1920x1080, where bloom, god rays, caustics, marine snow and grading stay smooth.
import {
  SCENE_W, SCENE_H, HQ_SCENE_W, HQ_SCENE_H, WX, WZ, WY, WATER, MAX_LIGHT, BLOCK,
  BLOCK_COLORS, GATE, PALETTE, ZONES, zoneAt, clamp,
} from './config.js';
import { hashBlock } from './random.js';
import { lookVectors, eye } from './player.js';

const FOV = 1.02; // ~58 degrees vertical

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.world = world;
    this.sw = SCENE_W;
    this.sh = SCENE_H;
    this.scene = document.createElement('canvas');
    this.scene.width = this.sw;
    this.scene.height = this.sh;
    this.sctx = this.scene.getContext('2d');
    this.image = this.sctx.createImageData(this.sw, this.sh);
    this.depth = new Float32Array(this.sw * this.sh);
    this.bloom = document.createElement('canvas');
    this.bloom.width = this.sw;
    this.bloom.height = this.sh;
    this.bctx = this.bloom.getContext('2d');
    this.time = 0;
    this.snow = [];
    for (let i = 0; i < 150; i++) {
      this.snow.push({
        x: Math.random() * 2 - 1,
        y: Math.random() * 2 - 1,
        z: 0.25 + Math.random() * 0.95,
        drift: Math.random() * Math.PI * 2,
        size: 0.5 + Math.random() * 1.7,
      });
    }
    this.grain = this.makeGrain();
    this.particles = [];
    this.wake = 0;
    this.hq = false;
  }

  setQuality(hq) {
    const sw = hq ? HQ_SCENE_W : SCENE_W;
    const sh = hq ? HQ_SCENE_H : SCENE_H;
    if (sw === this.sw) return;
    this.sw = sw;
    this.sh = sh;
    this.scene.width = sw;
    this.scene.height = sh;
    this.image = this.sctx.createImageData(sw, sh);
    this.depth = new Float32Array(sw * sh);
    this.bloom.width = sw;
    this.bloom.height = sh;
  }

  makeGrain() {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 160;
    const g = c.getContext('2d');
    const img = g.createImageData(160, 160);
    for (let i = 0; i < 160 * 160; i++) {
      const v = Math.random() * 255;
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 16;
    }
    g.putImageData(img, 0, 0);
    return this.ctx.createPattern(c, 'repeat');
  }

  burst(x, y, z, color, count = 14, speed = 3) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.random() * Math.PI - Math.PI / 2;
      this.particles.push({
        x, y, z,
        vx: Math.cos(a) * Math.cos(b) * speed * (0.3 + Math.random()),
        vy: Math.sin(b) * speed * (0.3 + Math.random()) + 0.7,
        vz: Math.sin(a) * Math.cos(b) * speed * (0.3 + Math.random()),
        life: 0.6 + Math.random() * 0.8,
        max: 1.4,
        color,
        size: 0.6 + Math.random() * 1.4,
      });
    }
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.94;
      p.vy = p.vy * 0.94 + 0.25 * dt;
      p.vz *= 0.94;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  renderScene(player, state, time, opts = {}) {
    const W = this.sw;
    const H = this.sh;
    const data = this.image.data;
    const depth = this.depth;
    const cam = eye(player);
    const shake = state.shake * state.shake;
    const shakeX = Math.sin(time * 31.7) * shake * 0.012;
    const shakeY = Math.sin(time * 27.3 + 1.2) * shake * 0.012;
    const yaw = player.yaw + shakeX;
    const pitch = clamp(player.pitch + shakeY, -1.45, 1.45);
    const { fwd, right, up } = lookVectors(yaw, pitch);
    const tanHalf = Math.tan(FOV / 2);
    const aspect = W / H;
    const vox = this.world.vox;
    const lightField = this.world.light;
    const zone = ZONES[zoneAt(cam.y)];
    const power = clamp(state.light / MAX_LIGHT, 0, 1);
    const lanternRadius = 4.2 + 13.5 * power;
    const camUnder = cam.y < WATER;
    const fogDensity = zone.fog * (opts.clear ? 0.72 : 1);
    const exposure = 1.02;
    const WXZ = WX * WZ;

    for (let py = 0; py < H; py++) {
      const sy = (1 - (2 * (py + 0.5)) / H) * tanHalf;
      const row = py * W;
      for (let px = 0; px < W; px++) {
        const sx = ((2 * (px + 0.5)) / W - 1) * tanHalf * aspect;
        let dx = fwd[0] + right[0] * sx + up[0] * sy;
        let dy = fwd[1] + right[1] * sx + up[1] * sy;
        let dz = fwd[2] + right[2] * sx + up[2] * sy;
        const inv = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
        dx *= inv;
        dy *= inv;
        dz *= inv;

        let x = Math.floor(cam.x);
        let y = Math.floor(cam.y);
        let z = Math.floor(cam.z);
        const stepX = dx > 0 ? 1 : -1;
        const stepY = dy > 0 ? 1 : -1;
        const stepZ = dz > 0 ? 1 : -1;
        const adx = Math.abs(1 / dx);
        const ady = Math.abs(1 / dy);
        const adz = Math.abs(1 / dz);
        let tmx = (stepX > 0 ? x + 1 - cam.x : cam.x - x) * adx;
        let tmy = (stepY > 0 ? y + 1 - cam.y : cam.y - y) * ady;
        let tmz = (stepZ > 0 ? z + 1 - cam.z : cam.z - z) * adz;
        let t = 0;
        let axis = 0;
        let sign = 1;
        let prevIndex = -1;
        let hitType = 0;
        let steps = 0;
        const maxDist = 62;

        while (t <= maxDist && steps++ < 150) {
          if (x < 0 || y < 0 || z < 0 || x >= WX || y >= WY || z >= WZ) break;
          const idx = x + WX * (z + WZ * y);
          const type = vox[idx];
          if (type !== 0) {
            hitType = type;
            break;
          }
          prevIndex = idx;
          if (tmx < tmy && tmx < tmz) {
            x += stepX;
            t = tmx;
            tmx += adx;
            axis = 0;
            sign = -stepX;
          } else if (tmy < tmz) {
            y += stepY;
            t = tmy;
            tmy += ady;
            axis = 1;
            sign = -stepY;
          } else {
            z += stepZ;
            t = tmz;
            tmz += adz;
            axis = 2;
            sign = -stepZ;
          }
        }

        let r;
        let g;
        let b;
        const dith = (((px * 7 + py * 13) & 3) - 1.5) * 0.9;

        if (hitType !== 0) {
          const base = BLOCK_COLORS[hitType];
          const grain = (hashBlock(x, y, z) - 0.5) * 0.18;
          let shade;
          if (axis === 1) shade = sign > 0 ? 1.16 : 0.44;
          else if (axis === 0) shade = sign > 0 ? 0.88 : 0.66;
          else shade = sign > 0 ? 0.78 : 0.58;
          shade *= 1 + grain;

          // Face coordinates give each voxel a beveled edge and a subtle grain,
          // so the reef reads as cut stone instead of flat colour fields.
          const hx = cam.x + dx * t;
          const hy = cam.y + dy * t;
          const hz = cam.z + dz * t;
          let u = 0;
          let v = 0;
          if (axis === 0) { u = hy - Math.floor(hy); v = hz - Math.floor(hz); }
          else if (axis === 1) { u = hx - Math.floor(hx); v = hz - Math.floor(hz); }
          else { u = hx - Math.floor(hx); v = hy - Math.floor(hy); }
          const edge = Math.min(u, 1 - u, v, 1 - v);
          const bevel = 0.80 + 0.20 * Math.min(1, edge / 0.065);
          const su = Math.floor(u * 4);
          const sv = Math.floor(v * 4);
          const texCoord = axis === 0
            ? hashBlock(x * 4, y * 4 + su, z * 4 + sv)
            : axis === 1
              ? hashBlock(x * 4 + su, y * 4, z * 4 + sv)
              : hashBlock(x * 4 + su, y * 4 + sv, z * 4);
          shade *= bevel * (0.94 + texCoord * 0.12);

          let ambient = zone.amb * (axis === 1 && sign > 0 ? 1.12 : 0.86);
          ambient *= 0.58 + 0.42 * clamp((y - 4) / 42, 0, 1);
          let lantern = power * Math.max(0, 1 - t / lanternRadius);
          lantern = lantern * lantern * 1.28;
          const staticLight = prevIndex >= 0 ? lightField[prevIndex] / 12 : 0;
          let glow = staticLight * staticLight * 0.78;

          let lr = 0.72;
          let lg = 0.9;
          let lb = 1.12;
          if (hitType === BLOCK.GLOWBLOCK) {
            lr = 1.18; lg = 1.0; lb = 0.76;
            glow += 0.46;
          } else if (hitType === BLOCK.GATE) {
            lr = 0.94; lg = 1.0; lb = 1.03;
            glow += 0.16;
          } else if (hitType === BLOCK.CORAL) {
            lr = 1.14; lg = 0.94; lb = 0.96;
          }

          const lum = ambient + glow + lantern;
          r = base[0] * lum * shade * lr;
          g = base[1] * lum * shade * lg;
          b = base[2] * lum * shade * lb;
          if (hitType === BLOCK.GLOWFAN) {
            // Glow fans are a warm accent in the dark: force them amber instead of
            // letting a cold base colour multiplied by light drift into green.
            const tip = 0.62 + 0.38 * clamp((lightField[prevIndex] || 0) / 12, 0, 1);
            r = (base[0] * ambient * 0.5 + 214 * tip) * shade;
            g = (base[1] * ambient * 0.5 + 140 * tip) * shade;
            b = (base[2] * ambient * 0.5 + 54 * tip) * shade;
          }
          if (hitType === BLOCK.GATE) {
            r *= 0.82; g *= 0.86; b *= 0.9;
          }

          // Water depth fog toward the background colour of this ray.
          const bg = this.backgroundAt(dx, dy, dz, cam, camUnder, lanternRadius, time);
          const fog = 1 - Math.exp(-t * fogDensity * (1.18 - power * 0.2));
          r = r * (1 - fog) + bg[0] * fog;
          g = g * (1 - fog) + bg[1] * fog;
          b = b * (1 - fog) + bg[2] * fog;
          depth[row + px] = t;
        } else {
          const bg = this.backgroundAt(dx, dy, dz, cam, camUnder, lanternRadius, time);
          r = bg[0];
          g = bg[1];
          b = bg[2];
          depth[row + px] = 999;
        }

        const o = (row + px) * 4;
        data[o] = 255 * (1 - Math.exp(-(r + dith) / 255 * exposure));
        data[o + 1] = 255 * (1 - Math.exp(-(g + dith) / 255 * exposure));
        data[o + 2] = 255 * (1 - Math.exp(-(b + dith) / 255 * exposure));
        data[o + 3] = 255;
      }
    }

    this.sctx.putImageData(this.image, 0, 0);
    this.drawSprites(player, state, time, cam, yaw, pitch, power);
    return { cam, yaw, pitch, power };
  }

  backgroundAt(dx, dy, dz, cam, camUnder, lanternRadius, time) {
    const zone = ZONES[zoneAt(cam.y)];
    if (camUnder && dy > 0.015) {
      const planeDist = (WATER - cam.y) / dy;
      if (planeDist < 70) {
        const shimmer = 0.5 + 0.5 * Math.sin((dx * 7.3 + dz * 5.1 + time * 0.35) * 2.2);
        const teal = PALETTE.teal;
        const deep = PALETTE.midWater;
        const col = mix(deep, teal, 0.30 + shimmer * 0.34);
        const pale = PALETTE.warmPale;
        const glint = Math.pow(shimmer, 8) * 22;
        const fade = clamp(1 - planeDist / 70, 0.25, 1);
        return [
          (col[0] + pale[0] * 0.06 * shimmer * fade + glint) * 0.82,
          (col[1] + pale[1] * 0.04 * shimmer * fade + glint * 0.8) * 0.82,
          (col[2] + pale[2] * 0.02 * shimmer * fade + glint * 0.5) * 0.82,
        ];
      }
    }
    const upness = clamp(0.5 + dy * 0.78, 0, 1);
    const base = mix(PALETTE.deepWater, PALETTE.midWater, upness);
    const surfaceBleed = camUnder ? clamp((cam.y - 22) / 30, 0, 1) : 1;
    const horizon = Math.pow(clamp(1 - Math.abs(dy), 0, 1), 3) * surfaceBleed * 9;
    const glowNear = clamp(1 - Math.hypot(cam.x - GATE.x, cam.z - GATE.z) / 70, 0, 1) * 2;
    return [
      base[0] * (0.86 + zone.amb * 0.3) + horizon * 0.9 + glowNear,
      base[1] * (0.9 + zone.amb * 0.26) + horizon + glowNear * 0.8,
      base[2] * (1.0 + zone.amb * 0.18) + horizon * 0.75 + glowNear * 0.5,
    ];
  }

  // Depth of the ray buffer at a screen point, clamped to the buffer. Sprites
  // used to index this array unclamped, so a pearl off-screen (or one pixel
  // outside the frame) still drew over the reef instead of being occluded.
  depthAt(px, py) {
    const x = clamp(Math.floor(px), 0, this.sw - 1);
    const y = clamp(Math.floor(py), 0, this.sh - 1);
    const d = this.depth[y * this.sw + x];
    return d > 0 ? d : 999;
  }

  project(pos, cam, yaw, pitch, W = this.sw, H = this.sh) {
    const { fwd, right, up } = lookVectors(yaw, pitch);
    const rx = pos.x - cam.x;
    const ry = pos.y - cam.y;
    const rz = pos.z - cam.z;
    const cz = rx * fwd[0] + ry * fwd[1] + rz * fwd[2];
    if (cz <= 0.18) return null;
    const cx = rx * right[0] + ry * right[1] + rz * right[2];
    const cy = rx * up[0] + ry * up[1] + rz * up[2];
    const tanHalf = Math.tan(FOV / 2);
    const sx = (cx / cz / (tanHalf * (W / H))) * (W / 2) + W / 2;
    const sy = H / 2 - (cy / cz / tanHalf) * (H / 2);
    return { x: sx, y: sy, z: cz, scale: H / 2 / tanHalf / cz };
  }

  drawSprites(player, state, time, cam, yaw, pitch, power) {
    const w = this.world;
    const ctx = this.sctx;
    const W = this.sw;
    const H = this.sh;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const softOrb = (sx, sy, radius, inner, outer, alpha) => {
      if (sx < -radius || sy < -radius || sx > W + radius || sy > H + radius) return;
      const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, radius);
      grad.addColorStop(0, inner);
      grad.addColorStop(0.35, outer);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = alpha;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fill();
    };

    for (const pearl of w.pearls) {
      if (pearl.taken) continue;
      const p = this.project({ x: pearl.x, y: pearl.y + Math.sin(time * 1.6 + pearl.phase) * 0.12, z: pearl.z }, cam, yaw, pitch);
      if (!p) continue;
      if (p.z > this.depthAt(p.x, p.y) + 0.8) continue;
      const bob = 1 + Math.sin(time * 2.2 + pearl.phase) * 0.12;
      softOrb(p.x, p.y, Math.max(5, 1.05 * p.scale * 0.32 * bob), 'rgba(255,247,232,0.8)', 'rgba(255,180,84,0.3)', 0.8);
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = '#F2F7FA';
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.4, 0.17 * p.scale), 0, Math.PI * 2);
      ctx.fill();
    }

    // Gate halo: a pale ring and a warm core that is visible from across the shelf.
    const gp = this.project({ x: GATE.x, y: GATE.lookY, z: GATE.z }, cam, yaw, pitch);
    if (gp) {
      const vis = gp.z < this.depthAt(gp.x, gp.y) + 1.5 ? 1 : 0.38;
      // A warm portal core inside the stone hoop: the gate should read as lit
      // from within, not as a pale ring of bricks.
      softOrb(gp.x, gp.y, Math.max(18, gp.scale * 4.4), 'rgba(255,248,228,0.16)', 'rgba(255,180,84,0.07)', 0.5 * vis);
      softOrb(gp.x, gp.y, Math.max(10, gp.scale * 2.5), 'rgba(255,236,200,0.34)', 'rgba(255,180,84,0.16)', 0.62 * vis);
      ctx.globalAlpha = 0.34 * vis;
      ctx.strokeStyle = 'rgba(255,217,138,0.75)';
      ctx.lineWidth = Math.max(1, gp.scale * 0.07);
      ctx.beginPath();
      ctx.arc(gp.x, gp.y, Math.max(8, gp.scale * 3.3), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Glow blocks and fans: warm points that make your own lit path readable.
    const sources = w.placed;
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      const p = this.project({ x: s.x + 0.5, y: s.y + 0.5, z: s.z + 0.5 }, cam, yaw, pitch);
      if (!p || p.z > 45) continue;
      if (p.z > this.depthAt(p.x, p.y) + 0.9) continue;
      softOrb(p.x, p.y, Math.max(5, 0.85 * p.scale), 'rgba(255,217,138,0.34)', 'rgba(255,180,84,0.14)', 0.44);
    }
    for (const f of w.flora) {
      const p = this.project({ x: f.x + 0.5, y: f.y + 0.5, z: f.z + 0.5 }, cam, yaw, pitch);
      if (!p || p.z > 34) continue;
      softOrb(p.x, p.y, Math.max(2.5, 0.42 * p.scale), 'rgba(255,217,138,0.36)', 'rgba(255,180,84,0.14)', 0.3);
    }

    for (const p of this.particles) {
      const sp = this.project(p, cam, yaw, pitch);
      if (!sp) continue;
      softOrb(sp.x, sp.y, Math.max(1.5, 0.14 * p.size * sp.scale), 'rgba(255,232,190,0.45)', 'rgba(255,180,84,0.16)', Math.min(0.6, p.life));
    }
    ctx.restore();
  }

  render(player, state, dt, time, opts = {}) {
    this.time = time;
    this.updateParticles(dt);
    const W = this.sw;
    const H = this.sh;
    const info = this.renderScene(player, state, time, opts);
    const c = this.ctx;
    const CW = this.canvas.width;
    const CH = this.canvas.height;
    const scale = CW / 960;

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.fillStyle = '#06121E';
    c.fillRect(0, 0, CW, CH);

    const shake = state.shake * state.shake;
    const ox = Math.sin(time * 31.7) * shake * 10 * scale;
    const oy = Math.sin(time * 27.3 + 1.1) * shake * 7 * scale;

    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    c.drawImage(this.scene, ox, oy, CW, CH);

    // Soft bloom from the ray buffer.
    const b = this.bctx;
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.globalCompositeOperation = 'source-over';
    b.clearRect(0, 0, W, H);
    b.filter = 'blur(4px) brightness(1.06)';
    b.drawImage(this.scene, 0, 0, W, H);
    b.filter = 'none';
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.17;
    c.drawImage(this.bloom, ox, oy, CW, CH);
    c.globalAlpha = 1;

    this.postAtmosphere(c, CW / 2, CH / 2, scale, player, state, time, opts);
    if (!opts.cinematic) {
      this.drawDiver(c, scale, time, player, state, info.power);
      this.drawReticle(c, scale, state);
    }
    c.globalCompositeOperation = 'source-over';
  }

  postAtmosphere(c, cx, cy, scale, player, state, time, opts) {
    const CW = this.canvas.width;
    const CH = this.canvas.height;
    const camY = player.y;
    const nearSurface = clamp((camY - 12) / 32, 0, 1);

    // God rays from the surface, strongest in the sunlit shelf.
    if (nearSurface > 0.01 && !opts.noRays) {
      c.save();
      c.globalCompositeOperation = 'screen';
      for (let i = 0; i < 7; i++) {
        const sway = Math.sin(time * 0.16 + i * 1.7) * 90 * scale;
        const x = (i / 6) * CW + sway;
        const w = (60 + (i % 3) * 34) * scale;
        const lean = (i % 2 === 0 ? 1 : -1) * 120 * scale;
        const grad = c.createLinearGradient(0, 0, 0, CH * 0.9);
        grad.addColorStop(0, `rgba(255,217,138,${0.075 * nearSurface})`);
        grad.addColorStop(0.55, `rgba(196,224,220,${0.03 * nearSurface})`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = grad;
        c.beginPath();
        c.moveTo(x - w / 2, 0);
        c.lineTo(x + w / 2, 0);
        c.lineTo(x + w * 0.8 + lean, CH);
        c.lineTo(x - w * 0.4 + lean, CH);
        c.closePath();
        c.fill();
      }
      c.restore();
    }

    // Caustic ribbons on the surface band.
    if (nearSurface > 0.02) {
      c.save();
      c.globalCompositeOperation = 'screen';
      c.lineWidth = 1.4 * scale;
      for (let i = 0; i < 6; i++) {
        const y0 = (60 + i * 52) * scale;
        c.strokeStyle = `rgba(210,240,235,${0.028 * nearSurface})`;
        c.beginPath();
        for (let x = 0; x <= CW; x += 18 * scale) {
          const y = y0 + Math.sin(x * 0.006 + time * 0.5 + i * 1.4) * (10 + i * 2) * scale
            + Math.sin(x * 0.013 - time * 0.3) * 5 * scale;
          if (x === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
      }
      c.restore();
    }

    // Marine snow: drifting motes with a little parallax.
    c.save();
    c.globalCompositeOperation = 'lighter';
    const drag = Math.sin(player.yaw) * 30;
    const tilt = Math.sin(player.pitch) * 18;
    for (const s of this.snow) {
      const x = ((((s.x + 1) / 2 + Math.sin(time * 0.03 + s.drift) * 0.02) * CW + drag * s.z) % CW + CW) % CW;
      const y = ((((s.y + 1) / 2 + time * 0.006 * s.z) % 1 + 1) % 1) * CH + tilt * s.z;
      const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(time * 0.5 + s.drift));
      c.fillStyle = `rgba(190,225,228,${0.11 * twinkle / s.z})`;
      c.beginPath();
      c.arc(x, y, s.size * s.z * scale, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();

    // Warm lantern pool + cool depth grade.
    const pool = c.createRadialGradient(cx, cy + CH * 0.1, 0, cx, cy + CH * 0.1, CH * 0.72);
    pool.addColorStop(0, 'rgba(255,196,120,0.055)');
    pool.addColorStop(0.45, 'rgba(255,170,90,0.018)');
    pool.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalCompositeOperation = 'screen';
    c.fillStyle = pool;
    c.fillRect(0, 0, CW, CH);

    const grade = c.createLinearGradient(0, 0, 0, CH);
    grade.addColorStop(0, 'rgba(20,96,107,0.025)');
    grade.addColorStop(0.55, 'rgba(11,30,51,0.0)');
    grade.addColorStop(1, 'rgba(6,18,30,0.16)');
    c.fillStyle = grade;
    c.fillRect(0, 0, CW, CH);

    // Vignette keeps the diver's pool of light centred.
    const vig = c.createRadialGradient(cx, cy, CH * 0.24, cx, cy, CH * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.7, 'rgba(4,13,22,0.24)');
    vig.addColorStop(1, 'rgba(3,9,16,0.62)');
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = vig;
    c.fillRect(0, 0, CW, CH);

    // Baked grain hides banding in the big gradients.
    c.globalAlpha = 0.55;
    c.fillStyle = this.grain;
    c.fillRect(0, 0, CW, CH);
    c.globalAlpha = 1;

    // Warm pulse on damage states.
    const danger = Math.max(0, 1 - Math.min(state.light / MAX_LIGHT, state.oxygen / 100) / 0.28);
    if (danger > 0 && state.mode === 'playing') {
      const pulse = 0.5 + 0.5 * Math.sin(time * 5);
      const dg = c.createRadialGradient(cx, cy, CH * 0.3, cx, cy, CH * 0.78);
      dg.addColorStop(0, 'rgba(0,0,0,0)');
      dg.addColorStop(1, `rgba(255,122,122,${0.11 * danger * pulse})`);
      c.fillStyle = dg;
      c.fillRect(0, 0, CW, CH);
    }

    if (state.flash > 0.01) {
      c.fillStyle = `rgba(255,226,180,${state.flash * 0.16})`;
      c.fillRect(0, 0, CW, CH);
    }
  }

  drawDiver(c, scale, time, player, state, power) {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const bob = Math.sin(player.bob) * 5 * scale * player.move;
    const breathe = Math.sin(time * 1.4) * 2 * scale;
    const cx = W / 2;
    const baseY = H + 34 * scale + bob;

    c.save();
    c.translate(0, breathe);
    c.globalCompositeOperation = 'source-over';

    // Two gloved hands and a lantern, low in frame so the reef stays readable.
    c.fillStyle = 'rgba(5,15,25,0.9)';
    c.beginPath();
    c.moveTo(cx - 94 * scale, baseY);
    c.bezierCurveTo(cx - 78 * scale, baseY - 44 * scale, cx - 52 * scale, baseY - 36 * scale, cx - 36 * scale, baseY - 58 * scale);
    c.bezierCurveTo(cx - 22 * scale, baseY - 76 * scale, cx - 6 * scale, baseY - 58 * scale, cx - 14 * scale, baseY - 26 * scale);
    c.lineTo(cx - 20 * scale, baseY + 16 * scale);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(cx + 94 * scale, baseY);
    c.bezierCurveTo(cx + 78 * scale, baseY - 44 * scale, cx + 52 * scale, baseY - 36 * scale, cx + 36 * scale, baseY - 58 * scale);
    c.bezierCurveTo(cx + 22 * scale, baseY - 76 * scale, cx + 6 * scale, baseY - 58 * scale, cx + 14 * scale, baseY - 26 * scale);
    c.lineTo(cx + 20 * scale, baseY + 16 * scale);
    c.closePath();
    c.fill();

    c.strokeStyle = 'rgba(80,150,160,0.26)';
    c.lineWidth = 1.4 * scale;
    c.beginPath();
    c.moveTo(cx - 80 * scale, baseY - 6 * scale);
    c.bezierCurveTo(cx - 70 * scale, baseY - 42 * scale, cx - 46 * scale, baseY - 36 * scale, cx - 32 * scale, baseY - 58 * scale);
    c.moveTo(cx + 80 * scale, baseY - 6 * scale);
    c.bezierCurveTo(cx + 70 * scale, baseY - 42 * scale, cx + 46 * scale, baseY - 36 * scale, cx + 32 * scale, baseY - 58 * scale);
    c.stroke();

    const ly = baseY - 70 * scale;
    c.fillStyle = '#0A1B29';
    c.beginPath();
    c.ellipse(cx, ly, 17 * scale, 13 * scale, 0, 0, Math.PI * 2);
    c.fill();
    const glow = c.createRadialGradient(cx, ly, 0, cx, ly, (70 + power * 46) * scale);
    glow.addColorStop(0, `rgba(255,240,200,${0.24 + power * 0.16})`);
    glow.addColorStop(0.2, 'rgba(255,196,110,0.20)');
    glow.addColorStop(0.55, 'rgba(255,166,80,0.05)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = glow;
    c.fillRect(cx - 150 * scale, ly - 150 * scale, 300 * scale, 300 * scale);
    c.fillStyle = 'rgba(242,247,250,0.9)';
    c.beginPath();
    c.ellipse(cx, ly, 5 * scale, 4.4 * scale, 0, 0, Math.PI * 2);
    c.fill();

    // The lantern ring answers built light: standing in your own glow widens and
    // brightens it, so the recharge has a readable tell instead of a silent tick.
    c.globalCompositeOperation = 'source-over';
    const feed = state.recharge || 0;
    c.strokeStyle = `rgba(255,217,138,${0.22 + power * 0.16 + feed * 0.3})`;
    c.lineWidth = (1.2 + feed * 0.9) * scale;
    c.beginPath();
    c.arc(cx, ly, (25 + feed * 4) * scale, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  drawReticle(c, scale, state) {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const cx = W / 2;
    const cy = H / 2;
    const pulse = 0.7 + 0.3 * Math.sin(this.time * 2.5);
    c.save();
    c.globalCompositeOperation = 'lighter';
    const glow = c.createRadialGradient(cx, cy, 0, cx, cy, 34 * scale);
    glow.addColorStop(0, 'rgba(255,225,170,0.16)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = glow;
    c.beginPath();
    c.arc(cx, cy, 34 * scale, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = `rgba(255,225,170,${0.5 * pulse + 0.2})`;
    c.lineWidth = 1.5 * scale;
    c.beginPath();
    c.arc(cx, cy, 11 * scale, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = 'rgba(255,240,210,0.85)';
    c.beginPath();
    c.arc(cx, cy, 1.7 * scale, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
}
