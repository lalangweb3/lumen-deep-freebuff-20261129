// LUMEN DEEP — game shell: title, dive, break/build, win/lose, restart, shots.
import {
  WORLD_SEED, MAX_LIGHT, MAX_OXYGEN, WATER, GATE, BLOCK,
} from './config.js';
import { World } from './world.js';
import {
  createPlayer, createRunState, updatePlayer, tickRun, collectPearls,
  breakBlock, placeBlock, addToast, aimBlock, eye,
} from './player.js';
import { Renderer } from './render.js';
import { Sound } from './audio.js';
import { createSonar, emitSonar, tickSonar, drawSonarPulse } from './sonar.js';
import {
  createCurrents, updateCurrentStreaks, drawCurrentStreaks,
} from './currents.js';

function lookAt(player, x, y, z) {
  const dx = x - player.x;
  const dy = y - player.y;
  const dz = z - player.z;
  player.yaw = Math.atan2(dx, dz);
  player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
}

export class Game {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.seed = opts.seed ?? WORLD_SEED;
    this.sound = new Sound();
    this.time = 0;
    this.prev = 0;
    this.keys = new Set();
    this.shot = null;
    this.titleTime = 0;
    this.hintTimer = 0;
    this.world = null;
    this.player = null;
    this.state = null;
    this.sonar = createSonar();
    this.currents = null;
    this.mode = 'title';
    this.renderer = new Renderer(canvas, null);
    this.ui = {
      title: document.getElementById('title'),
      end: document.getElementById('end'),
      endTitle: document.getElementById('end-title'),
      endEyebrow: document.getElementById('end-eyebrow'),
      endReason: document.getElementById('end-reason'),
      lantern: document.getElementById('lantern-val'),
      lanternFill: document.getElementById('lantern-fill'),
      lanternPill: document.getElementById('pill-lantern'),
      oxygen: document.getElementById('oxygen-val'),
      oxygenFill: document.getElementById('oxygen-fill'),
      oxygenPill: document.getElementById('pill-oxygen'),
      pearlVal: document.getElementById('pearl-val'),
      dots: Array.from(document.querySelectorAll('#pearl-dots .dot')),
      toast: document.getElementById('toast'),
      firstRun: document.getElementById('firstrun'),
      statPearls: document.getElementById('stat-pearls'),
      statDepth: document.getElementById('stat-depth'),
      statLight: document.getElementById('stat-light'),
      statGlow: document.getElementById('stat-glow'),
    };
    this.bindInput();
    this.showTitle();
    requestAnimationFrame((t) => this.frame(t));
  }

  bindInput() {
    const start = document.getElementById('start');
    start.addEventListener('click', () => this.startRun(true));
    document.getElementById('again').addEventListener('click', () => this.startRun(true));
    document.getElementById('to-title').addEventListener('click', () => this.showTitle());

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' && this.mode === 'title') {
        this.startRun(true);
        return;
      }
      if (e.code === 'KeyR' && this.mode !== 'title') {
        this.startRun(true);
        return;
      }
      if (e.code === 'Escape') return;
      if (e.code === 'KeyE' && this.mode === 'playing') {
        this.doPing();
        return;
      }
      if (this.mode === 'playing' && (e.code === 'Space' || e.code.startsWith('Arrow'))) e.preventDefault();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.mode !== 'playing') return;
      if (document.pointerLockElement !== this.canvas) this.lockPointer();
      if (e.button === 0) this.doBreak();
      else if (e.button === 2) this.doPlace();
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.canvas || this.mode !== 'playing') return;
      const sens = 0.0022;
      this.player.yaw += e.movementX * sens;
      this.player.pitch = Math.max(-1.42, Math.min(1.42, this.player.pitch - e.movementY * sens));
    });

    // Keep the dive centered on the stage, regardless of window size.
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    // The stage is always 16:9. Keep a 1920x1080 backing store (2x of 960x540)
    // so screenshots and HUD stay sharp while the scene keeps its soft upscale.
    if (this.canvas.width !== 1920 || this.canvas.height !== 1080) {
      this.canvas.width = 1920;
      this.canvas.height = 1080;
    }
  }

  lockPointer() {
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch {
      /* pointer lock is a nicety, not a requirement */
    }
  }

  showTitle() {
    this.mode = 'title';
    this.world = new World(this.seed);
    this.player = createPlayer();
    this.state = createRunState();
    this.sonar = createSonar();
    this.currents = createCurrents(this.world);
    this.renderer.world = this.world;
    // A warm trail of built light leads the eye to the gate on the title card.
    const trail = [[20, 40, 57], [18, 40, 54], [16, 39, 51], [14, 39, 48], [12, 40, 45], [10, 43, 44], [5, 44, 52], [3, 40, 49]];
    for (const [x, y, z] of trail) {
      this.carve(x, y, z, 1.4);
      this.addGlow(x, y, z);
    }
    for (const [x, y, z] of [[4, 38, 47], [12, 39, 49], [10, 44, 46], [6, 43, 51], [13, 36, 45]]) {
      this.addGlow(x, y, z);
    }
    // Open a corridor of water to the gate so the title card frames the goal.
    this.carveTube(GATE.x + 2.4, GATE.y + 4.2, GATE.z + 21, GATE.x + 0.5, GATE.y, GATE.z + 5.5, 5.2);
    this.world.recomputeLight();
    this.titleTime = 0;
    this.keys.clear();
    document.body.dataset.mode = 'title';
    this.ui.title.classList.remove('hidden');
    this.ui.end.classList.add('hidden');
    this.ui.toast.classList.remove('show');
    this.ui.firstRun.classList.remove('show');
    if (document.pointerLockElement) document.exitPointerLock();
    this.resize();
  }

  startRun(fromGesture = false) {
    this.world = new World(this.seed);
    this.player = createPlayer();
    this.state = createRunState();
    this.state.mode = 'playing';
    this.sonar = createSonar();
    this.currents = createCurrents(this.world);
    this.renderer.world = this.world;
    this.renderer.setQuality(Boolean(this.shot));
    this.renderer.particles.length = 0;
    this.mode = 'playing';
    document.body.dataset.mode = 'playing';
    this.ui.title.classList.add('hidden');
    this.ui.end.classList.add('hidden');
    this.resize();
    if (fromGesture) {
      this.sound.resume();
      this.lockPointer();
    }
    addToast(this.state, 'Your lantern is lit. Six Sun Pearls sleep below.', 3.4);
    this.showFirstRunHint();
  }

  // The twist is invisible until you place a block, so a player's very first
  // dive gets one short line explaining the verb. It is shown once (stored
  // locally), only on a real first dive, and never on the title/end screens.
  showFirstRunHint() {
    const el = this.ui.firstRun;
    if (!el) return;
    if (this.shot && this.shot !== 'play') {
      el.classList.remove('show');
      return;
    }
    let seen = false;
    try {
      seen = window.localStorage.getItem('lumen.deep.firstdive') === '1';
    } catch {
      seen = false; // private mode / file://: treat as a first dive
    }
    if (seen) {
      el.classList.remove('show');
      return;
    }
    el.classList.add('show');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => el.classList.remove('show'), 9000);
    try {
      window.localStorage.setItem('lumen.deep.firstdive', '1');
    } catch {
      /* nothing to persist, the hint simply shows again next time */
    }
  }

  doBreak() {
    if (!this.world || !this.player) return;
    const res = breakBlock(this.world, this.player, this.state);
    if (res.ok) {
      this.sound.build();
      const hit = res.hit;
      this.renderer.burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, [120, 170, 175], 10, 2.4);
      this.renderer.burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, [255, 180, 84], 4, 1.6);
    } else if (res.reason === 'gate') {
      addToast(this.state, 'The Surface Gate will not break.', 1.8);
    }
  }

  // Sonar Pulse: one ping, one ring, one bearing. Eight seconds of silence buy
  // a temporary answer, never a permanent waypoint.
  doPing() {
    if (!this.world || !this.player || !this.sonar) return;
    const res = emitSonar(this.sonar, this.world, this.player);
    if (!res.ok) return;
    if (res.found) {
      addToast(this.state, `Sonar: a Sun Pearl answers, ${Math.round(res.dist)} m off.`, 2.2);
      this.sound.build();
    } else {
      addToast(this.state, 'Sonar: the trench answers with silence.', 2);
    }
  }

  doPlace() {
    if (!this.world || !this.player) return;
    const res = placeBlock(this.world, this.player, this.state);
    if (res.ok) {
      this.sound.build();
      this.renderer.burst(res.x + 0.5, res.y + 0.5, res.z + 0.5, [255, 217, 138], 14, 2.2);
    }
  }

  tickPlaying(dt) {
    const input = {
      forward: this.keys.has('KeyW'),
      back: this.keys.has('KeyS'),
      left: this.keys.has('KeyA'),
      right: this.keys.has('KeyD'),
      up: this.keys.has('Space'),
      down: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyQ'),
    };
    updatePlayer(this.player, this.world, input, dt, this.currents);
    tickSonar(this.sonar, dt);
    if (this.currents) updateCurrentStreaks(this.currents, this.world, this.player, dt);
    tickRun(this.state, this.player, this.world, dt);
    if (this.state.mode === 'playing') {
      const got = collectPearls(this.state, this.player, this.world);
      if (got) {
        this.sound.pickup();
        const p = this.state.lastPearl;
        if (p) this.renderer.burst(p.x, p.y, p.z, [255, 217, 138], 26, 2.6);
      }
    } else {
      this.onEnd();
    }
  }

  onEnd() {
    this.mode = this.state.mode;
    document.body.dataset.mode = this.mode;
    const won = this.mode === 'won';
    this.sound.end(won);
    if (document.pointerLockElement) document.exitPointerLock();
    this.ui.end.classList.remove('hidden');
    this.ui.end.classList.toggle('win', won);
    this.ui.end.classList.toggle('lose', !won);
    this.ui.endEyebrow.textContent = won ? 'The Surface Gate' : 'The dive is over';
    this.ui.endTitle.textContent = won ? 'THE GATE OPENS' : 'THE DEEP KEPT YOU';
    this.ui.endReason.textContent = won
      ? 'All six Sun Pearls are home. The trench lets you go.'
      : this.state.reason;
    this.ui.statPearls.textContent = `${this.state.pearls} / 6`;
    this.ui.statDepth.textContent = `${Math.round(this.state.deepest)} m`;
    this.ui.statLight.textContent = `${Math.ceil(this.state.light)} s`;
    this.ui.statGlow.textContent = String(this.world.countPlaced());
    this.ui.toast.classList.remove('show');
    this.ui.firstRun.classList.remove('show');
    if (won) {
      for (let i = 0; i < 5; i++) {
        this.renderer.burst(GATE.x + (Math.random() - 0.5) * 5, GATE.y + (Math.random() - 0.5) * 4, GATE.z + (Math.random() - 0.5) * 5, [255, 217, 138], 16, 2.2);
      }
    }
  }

  updateUI() {
    const s = this.state;
    if (!s) return;
    this.ui.lantern.textContent = `${Math.ceil(s.light)}s`;
    this.ui.lanternFill.style.width = `${Math.max(0, Math.min(100, (s.light / MAX_LIGHT) * 100))}%`;
    this.ui.lanternPill.classList.toggle('low', s.light < 48);

    this.ui.oxygen.textContent = `${Math.round(s.oxygen)}%`;
    this.ui.oxygenFill.style.width = `${Math.max(0, Math.min(100, s.oxygen))}%`;
    this.ui.oxygenPill.classList.toggle('low', s.oxygen < 24);

    this.ui.pearlVal.textContent = `${s.pearls} / 6`;
    this.ui.dots.forEach((d, i) => d.classList.toggle('on', i < s.pearls));

    if (s.toastT > 0) {
      if (this.ui.toast.textContent !== s.toast) this.ui.toast.textContent = s.toast;
      this.ui.toast.classList.add('show');
    } else {
      this.ui.toast.classList.remove('show');
    }
  }

  frame(ts) {
    const dt = this.prev ? Math.min(0.05, (ts - this.prev) / 1000) : 0.016;
    this.prev = ts;
    this.time += dt;

    if (this.state) {
      this.state.shake = Math.max(0, this.state.shake - dt * 2.4);
      this.state.flash = Math.max(0, this.state.flash - dt * 2.6);
      this.state.toastT = Math.max(0, this.state.toastT - dt);
    }

    if (this.mode === 'title') {
      this.updateTitleCamera(dt);
    } else if (this.mode === 'playing') {
      this.tickPlaying(dt);
    }

    this.updateUI();
    if (this.world && this.state && this.player) {
      this.renderer.render(
        this.player, this.state, dt, this.time,
        { cinematic: this.mode !== 'playing', clear: false },
      );
      this.drawSystems();
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  // Overlays that belong to the scene rather than the DOM: current streaks and
  // the sonar ring. Both are drawn after the atmosphere pass, on the display
  // canvas, so they stay sharp and never add a fourth HUD pill.
  drawSystems() {
    const r = this.renderer;
    const ctx = r.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const scale = W / 960;
    const cam = eye(this.player);
    const project = (pos) => r.project(pos, cam, this.player.yaw, this.player.pitch, W, H);
    if (this.currents && this.mode === 'playing') {
      drawCurrentStreaks(ctx, this.currents, {
        project, width: W, height: H, scale, time: this.time,
      });
    }
    if (this.sonar && this.sonar.t > 0) {
      drawSonarPulse(ctx, this.sonar, {
        project, player: this.player, width: W, height: H, scale, time: this.time,
      });
    }
  }

  updateTitleCamera(dt) {
    this.titleTime += dt;
    const t = this.titleTime;
    const p = this.player;
    p.x = GATE.x + 2.4 + Math.sin(t * 0.11) * 0.9;
    p.y = GATE.y + 4.2 + Math.sin(t * 0.16) * 0.25;
    p.z = GATE.z + 21 + Math.cos(t * 0.09) * 0.6;
    lookAt(p, GATE.x + 0.6, GATE.lookY + 0.4, GATE.z);
    p.yaw += Math.sin(t * 0.07) * 0.02;
    p.pitch += 0.015;
    this.state.light = MAX_LIGHT;
    this.state.oxygen = MAX_OXYGEN;
  }

  // Deterministic setups for the four screenshots, all from the real game code.
  applyShot(name) {
    this.shot = name;
    if (name === 'title') {
      this.showTitle();
      this.renderer.setQuality(true);
      this.updateTitleCamera(0);
      return;
    }
    this.startRun(false);
    this.renderer.setQuality(true);

    if (name === 'play') {
      this.setupPlayShot();
    } else if (name === 'gate') {
      this.setupGateShot();
    } else if (name === 'end') {
      this.setupEndShot();
    }
  }

  carve(x, y, z, r = 2.6) {
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
      for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++) {
        for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
          if (dx * dx + dy * dy + dz * dz > r * r) continue;
          this.world.set(x + dx, y + dy, z + dz, BLOCK.WATER);
        }
      }
    }
  }

  addGlow(x, y, z) {
    if (!this.world.inBounds(x, y, z)) return;
    if (this.world.get(x, y, z) !== BLOCK.WATER) return;
    this.world.set(x, y, z, BLOCK.GLOWBLOCK);
    this.world.placed.push({ x, y, z });
  }

  carveTube(x0, y0, z0, x1, y1, z1, r = 1.25) {
    const dist = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const steps = Math.max(2, Math.ceil(dist * 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.carve(
        Math.floor(x0 + (x1 - x0) * t),
        Math.floor(y0 + (y1 - y0) * t),
        Math.floor(z0 + (z1 - z0) * t),
        r,
      );
    }
  }

  setupPlayShot() {
    const pearl = this.world.pearls[1];
    const p = this.player;
    p.x = pearl.x - 5.4;
    p.y = pearl.y + 1.6;
    p.z = pearl.z - 4.6;
    lookAt(p, pearl.x, pearl.y, pearl.z);
    this.carve(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z), 3.0);
    this.carveTube(p.x, p.y, p.z, pearl.x, pearl.y, pearl.z, 1.15);
    this.carve(Math.floor(pearl.x), Math.floor(pearl.y), Math.floor(pearl.z), 2.2);
    const bx = Math.floor(p.x) - 2;
    const by = Math.floor(p.y) - 1;
    const bz = Math.floor(p.z) - 1;
    this.addGlow(bx, by, bz);
    this.addGlow(bx - 1, by - 2, bz - 2);
    this.addGlow(bx + 2, by + 2, bz + 1);
    this.addGlow(Math.floor(pearl.x) - 3, Math.floor(pearl.y) - 2, Math.floor(pearl.z) + 2);
    this.world.recomputeLight();
    this.state.light = 192;
    this.state.oxygen = 63;
    this.state.pearls = 2;
    this.state.elapsed = 74;
    this.state.deepest = 27;
    addToast(this.state, 'Two pearls home. Four still sleep below.', 6);
    this.renderer.burst(pearl.x, pearl.y, pearl.z, [255, 217, 138], 22, 1.5);
    this.renderer.burst(bx + 0.5, by + 0.5, bz + 0.5, [255, 217, 138], 12, 1.2);
  }

  setupGateShot() {
    const p = this.player;
    // Stand back far enough that the whole arch (legs, crown and the ledge it
    // stands on) is inside the frame instead of filling it edge to edge.
    p.x = GATE.x + 1.2;
    p.y = GATE.y + 1.6;
    p.z = GATE.z + 22;
    lookAt(p, GATE.x, GATE.lookY + 0.4, GATE.z);
    this.carveTube(p.x, p.y, p.z, GATE.x + 0.5, GATE.y - 1, GATE.z + 6.5, 5.8);
    this.carve(GATE.x + 0.5, GATE.y, GATE.z + 7.5, 4.2);
    this.addGlow(GATE.x - 6, GATE.y - 5, GATE.z + 4);
    this.addGlow(GATE.x + 6, GATE.y - 5, GATE.z + 3);
    this.world.recomputeLight();
    this.state.light = 201;
    this.state.oxygen = 82;
    this.state.pearls = 6;
    this.state.elapsed = 101;
    this.state.deepest = 36;
    addToast(this.state, 'Six Sun Pearls. The Surface Gate is awake.', 6);
    for (let i = 0; i < 3; i++) {
      this.renderer.burst(GATE.x - 2 + i * 2, GATE.y, GATE.z, [242, 247, 250], 10, 1.4);
    }
  }

  setupEndShot() {
    const p = this.player;
    const pearl = this.world.pearls[4];
    p.x = pearl.x - 3.2;
    p.y = pearl.y + 0.9;
    p.z = pearl.z - 3.2;
    lookAt(p, pearl.x, pearl.y + 3.5, pearl.z);
    this.carve(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z), 3);
    this.addGlow(Math.floor(p.x) - 2, Math.floor(p.y) - 2, Math.floor(p.z) - 1);
    this.addGlow(Math.floor(p.x) + 2, Math.floor(p.y) - 3, Math.floor(p.z) + 1);
    this.addGlow(Math.floor(p.x) - 1, Math.floor(p.y) - 4, Math.floor(p.z) + 2);
    this.world.recomputeLight();
    this.state.pearls = 3;
    this.state.elapsed = 138;
    this.state.deepest = 41;
    this.state.light = 21;
    this.state.oxygen = 0;
    this.state.reason = 'Your air ran out.';
    this.state.mode = 'lost';
    this.state.toastT = 0;
    this.onEnd();
  }
}
