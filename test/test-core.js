// LUMEN DEEP — headless core tests. No DOM, no browser: worldgen, light,
// pearls, break/place, lantern/oxygen loss and the gate win are all testable.
import assert from 'node:assert/strict';
import { World, raycast, zoneOf } from '../game/src/world.js';
import {
  createPlayer, createRunState, tickRun, collectPearls, placeBlock, breakBlock, aimBlock,
} from '../game/src/player.js';
import {
  WX, WZ, WY, WATER, BLOCK, GATE, MAX_LIGHT, MAX_OXYGEN, PEARL_SPECS,
  GLOW_REACH, GLOW_RECHARGE_MAX,
} from '../game/src/config.js';
import { mulberry32, fbm2 } from '../game/src/random.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`ok ${passed} — ${name}`);
  } catch (e) {
    console.error(`not ok — ${name}`);
    console.error(e);
    process.exit(1);
  }
}

test('mulberry32 is deterministic and stays in [0,1)', () => {
  const a = mulberry32(12345);
  const b = mulberry32(12345);
  for (let i = 0; i < 100; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
  assert.notEqual(mulberry32(1)(), mulberry32(2)());
  assert.ok(fbm2(1.5, 2.5, 7) >= 0 && fbm2(1.5, 2.5, 7) <= 1);
});

test('the seeded trench generates the same voxels twice', () => {
  const a = new World(777);
  const b = new World(777);
  assert.equal(a.vox.length, WX * WZ * WY);
  let diff = 0;
  for (let i = 0; i < a.vox.length; i++) if (a.vox[i] !== b.vox[i]) diff++;
  assert.equal(diff, 0);
  const c = new World(778);
  let cdiff = 0;
  for (let i = 0; i < a.vox.length; i += 37) if (a.vox[i] !== c.vox[i]) cdiff++;
  assert.ok(cdiff > 0, 'a different seed changes the trench');
});

test('the world has a deep trench, a shelf and open water above the floor', () => {
  const w = new World(7);
  let minFloor = 99;
  let maxFloor = 0;
  let solids = 0;
  let airColumns = 0;
  let floorSolid = 0;
  for (let z = 0; z < WZ; z++) {
    for (let x = 0; x < WX; x++) {
      const f = w.floorAt(x, z);
      minFloor = Math.min(minFloor, f);
      maxFloor = Math.max(maxFloor, f);
      if (w.get(x, f, z) !== BLOCK.WATER) floorSolid++;
      if (f + 1 < WATER && w.get(x, f + 1, z) === BLOCK.WATER) airColumns++;
      for (let y = 0; y <= f; y++) if (w.get(x, y, z) !== BLOCK.WATER) solids++;
    }
  }
  assert.ok(floorSolid > WX * WZ * 0.95, `the seafloor is solid except carved pockets (${floorSolid})`);
  assert.ok(airColumns > WX * WZ * 0.9, `most columns open above the floor (${airColumns})`);
  assert.ok(minFloor <= 4, `trench floor should reach ${minFloor}`);
  assert.ok(maxFloor >= 40, `shelf floor should reach ${maxFloor}`);
  assert.ok(maxFloor - minFloor >= 30);
  assert.ok(solids > 100000);
  assert.equal(w.get(20, 50, 20), BLOCK.WATER);
});

test('six Sun Pearls sit in the five depth zones, two in the trench', () => {
  const w = new World(7);
  assert.equal(w.pearls.length, 6);
  assert.equal(PEARL_SPECS.length, 6);
  const zones = new Set();
  for (const p of w.pearls) {
    assert.ok(p.x > 0 && p.x < WX && p.y > 0 && p.y < WATER && p.z > 0 && p.z < WZ);
    assert.equal(p.taken, false);
    zones.add(p.zone);
    assert.equal(w.get(p.cell.x, p.cell.y, p.cell.z), BLOCK.WATER, 'pearl pocket is open water');
    assert.equal(zoneOf(p.cell.y), p.zone);
  }
  assert.deepEqual([...zones].sort(), [0, 1, 2, 3, 4]);
  assert.equal(w.pearls.filter((p) => p.zone === 4).length, 2);
});

test('the Surface Gate is a standable arch near the shelf', () => {
  const w = new World(7);
  assert.equal(w.get(GATE.x, Math.round(GATE.y + GATE.radius), GATE.z), BLOCK.GATE, 'the crown is stone');
  assert.equal(w.get(GATE.x, GATE.y, GATE.z), BLOCK.WATER, 'the gate mouth is swimmable');
  assert.equal(w.get(GATE.x, Math.floor(GATE.lookY), GATE.z), BLOCK.WATER, 'the portal centre is open');
  assert.ok(w.get(GATE.x, GATE.y - 6, GATE.z) !== BLOCK.WATER, 'the arch stands on the ledge');
  assert.ok(w.lightAt(GATE.x, GATE.lookY, GATE.z) > 0, 'the gate is lit');
});

test('the Surface Gate arch is a smooth crown on two straight legs', () => {
  const w = new World(7);
  const g = GATE;
  const steps = 16;
  let hit = 0;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI; // the semicircle above the springline
    const cx = Math.round(g.x + Math.cos(a) * g.radius);
    const cy = Math.round(g.y + Math.sin(a) * g.radius);
    let found = false;
    for (let dy = -1; dy <= 1 && !found; dy++) {
      for (let dx = -1; dx <= 1 && !found; dx++) {
        if (w.get(cx + dx, cy + dy, g.z) === BLOCK.GATE) found = true;
      }
    }
    if (found) hit++;
  }
  assert.ok(hit >= steps, `the crown is continuous (${hit}/${steps + 1})`);

  // Straight legs from the springline down to the ledge, on both sides.
  const rightX = Math.round(g.x + g.radius);
  const leftX = Math.round(g.x - g.radius);
  for (let y = Math.floor(g.y - g.radius); y <= g.y - 1; y++) {
    const right = w.get(rightX, y, g.z) === BLOCK.GATE || w.get(rightX - 1, y, g.z) === BLOCK.GATE;
    const left = w.get(leftX, y, g.z) === BLOCK.GATE || w.get(leftX + 1, y, g.z) === BLOCK.GATE;
    assert.ok(right, `the right leg stands at y=${y}`);
    assert.ok(left, `the left leg stands at y=${y}`);
  }

  // The stone band hugs the ideal line and both depths of the arch agree: that
  // is what keeps the silhouette curved instead of slab-like.
  let voxels = 0;
  let offLine = 0;
  let depthMismatch = 0;
  for (let y = Math.floor(g.y - g.radius); y <= Math.ceil(g.y + g.radius); y++) {
    for (let x = Math.floor(g.x - g.radius - 2); x <= Math.ceil(g.x + g.radius + 2); x++) {
      if (w.get(x, y, g.z) !== BLOCK.GATE) continue;
      voxels++;
      const dx = x + 0.5 - g.x;
      const dy = y + 0.5 - g.y;
      const d = dy >= 0 ? Math.abs(Math.hypot(dx, dy) - g.radius) : Math.abs(Math.abs(dx) - g.radius);
      if (d > 1.5) offLine++;
      if (w.get(x, y, g.z - 1) !== BLOCK.GATE) depthMismatch++;
    }
  }
  assert.ok(voxels >= 40, `the arch has mass (${voxels} voxels)`);
  assert.equal(offLine, 0, 'every arch voxel sits on the drawn arch');
  assert.equal(depthMismatch, 0, 'the arch is two voxels thick everywhere');

  // The opening is a real hole, not a filled slab: no stone on the centre line.
  for (let y = g.lookY - 1.5; y <= g.y; y++) {
    assert.equal(w.get(g.x, Math.floor(y), g.z), BLOCK.WATER, `portal open at y=${Math.floor(y)}`);
  }
});

test('placed glow blocks feed the light field and it decays with distance', () => {
  const w = new World(7);
  const x = 20;
  const y = 40;
  const z = 40;
  for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
    w.set(x + dx, y + dy, z + dz, BLOCK.WATER);
  }
  const before = w.lightAt(x + 1, y, z);
  w.set(x, y, z, BLOCK.GLOWBLOCK);
  w.placed.push({ x, y, z });
  w.recomputeLight();
  const near = w.lightAt(x + 1, y, z);
  const far = w.lightAt(x + 5, y, z);
  assert.ok(near > before, 'light appears next to a glow block');
  assert.ok(near >= far, 'light is strongest near its source');
  assert.ok(far > 0, 'static light reaches at least five blocks');
});

test('raycast finds a placed test block from above', () => {
  const w = new World(7);
  const bx = 30;
  const by = 38;
  const bz = 30;
  for (let dy = -4; dy <= 6; dy++) for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
    w.set(bx + dx, by + dy, bz + dz, BLOCK.WATER);
  }
  w.set(bx, by, bz, BLOCK.REEF);
  const hit = raycast(w, bx + 0.5, by + 3.5, bz + 0.5, 0, -1, 0, 8);
  assert.ok(hit.hit);
  assert.equal(hit.block, BLOCK.REEF);
  assert.equal(hit.y, by);
  assert.equal(hit.axis, 1);
  assert.ok(hit.dist > 2 && hit.dist < 3);
});

test('placing a glow block costs lantern light and creates permanent light', () => {
  const w = new World(7);
  const p = createPlayer();
  const s = createRunState();
  s.mode = 'playing';
  const bx = 30;
  const by = 38;
  const bz = 30;
  for (let dy = -4; dy <= 4; dy++) for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
    w.set(bx + dx, by + dy, bz + dz, BLOCK.WATER);
  }
  w.set(bx, by, bz, BLOCK.REEF);
  p.x = bx + 0.5;
  p.y = by + 2.6;
  p.z = bz + 0.5;
  p.yaw = 0;
  p.pitch = -Math.PI / 2;
  const aimed = aimBlock(w, p);
  assert.ok(aimed.hit && aimed.y === by, 'looking down finds the test block');
  const lightBefore = s.light;
  const res = placeBlock(w, p, s);
  assert.ok(res.ok, JSON.stringify(res));
  assert.equal(w.get(bx, by + 1, bz), BLOCK.GLOWBLOCK);
  assert.ok(s.light < lightBefore);
  assert.ok(w.lightAt(bx + 1, by + 1, bz) > 0);
  assert.equal(w.countPlaced(), 1);
  const broke = breakBlock(w, p, s);
  assert.ok(broke.ok);
  assert.equal(w.get(bx, by + 1, bz), BLOCK.WATER);
  assert.equal(w.countPlaced(), 0);
});

test('lantern drains, nearby built light recharges it', () => {
  const s = createRunState();
  const p = createPlayer();
  s.mode = 'playing';
  p.y = 20;
  const fakeWorld = { placed: [{ x: 100, y: 100, z: 100 }] };
  const before = s.light;
  tickRun(s, p, fakeWorld, 1);
  assert.ok(s.light < before, 'lantern drains away from light');

  const s2 = createRunState();
  s2.mode = 'playing';
  s2.light = 100;
  const fakeNear = { placed: [{ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) }] };
  const drained = s2.light;
  tickRun(s2, p, fakeNear, 1);
  assert.ok(s2.light > drained, 'near a glow block the lantern refills');

  // The recharge is deliberately tight: it beats the drain, but only by about
  // two seconds per second at point blank, and not at all from far away.
  const net = s2.light - drained;
  assert.ok(net > 1.2 && net < 2, `recharge nets a tight gain (${net.toFixed(2)}/s)`);
  assert.ok(net < GLOW_RECHARGE_MAX, 'recharge never exceeds the point-blank rate');
  assert.ok(s2.recharge > 0.85 && s2.recharge <= 1, `recharge strength normalised (${s2.recharge})`);

  const s3 = createRunState();
  s3.mode = 'playing';
  s3.light = 100;
  const fakeEdge = { placed: [{ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) - 8 }] };
  tickRun(s3, p, fakeEdge, 1);
  assert.equal(s3.recharge, 0, `light ${GLOW_REACH} blocks away does not reach`);
  assert.ok(s3.light < 100, 'a glow block outside reach does not refill the lantern');

  // Deeper water burns the lantern faster than the shelf does.
  const shelf = createRunState();
  shelf.mode = 'playing';
  const shelfP = createPlayer();
  shelfP.y = WATER - 1;
  tickRun(shelf, shelfP, fakeWorld, 1);
  const deep = createRunState();
  deep.mode = 'playing';
  const deepP = createPlayer();
  deepP.y = 3;
  tickRun(deep, deepP, fakeWorld, 1);
  const shelfLoss = MAX_LIGHT - shelf.light;
  const deepLoss = MAX_LIGHT - deep.light;
  assert.ok(deepLoss > shelfLoss, `depth costs more light (${deepLoss.toFixed(2)} vs ${shelfLoss.toFixed(2)})`);
  assert.ok(shelfLoss > 0.9, 'the lantern always drains a little');
});

test('oxygen drains underwater and refills at the surface', () => {
  const s = createRunState();
  const p = createPlayer();
  s.mode = 'playing';
  p.y = 20;
  const fake = { placed: [] };
  tickRun(s, p, fake, 1);
  assert.ok(s.oxygen < MAX_OXYGEN);
  assert.ok(Math.abs(s.oxygen - (MAX_OXYGEN - 1.85)) < 0.001);

  p.y = WATER + 1;
  const before = s.oxygen;
  tickRun(s, p, fake, 1);
  assert.ok(s.oxygen > before);
});

test('losing all lantern light or all oxygen ends the dive', () => {
  const fake = { placed: [] };
  const p = createPlayer();
  const s1 = createRunState();
  s1.mode = 'playing';
  s1.light = 0.2;
  tickRun(s1, p, fake, 1);
  assert.equal(s1.mode, 'lost');
  assert.match(s1.reason, /lantern/i);

  const s2 = createRunState();
  s2.mode = 'playing';
  s2.oxygen = 0.2;
  tickRun(s2, p, fake, 1);
  assert.equal(s2.mode, 'lost');
  assert.match(s2.reason, /air/i);
});

test('six pearls at the Surface Gate win the dive', () => {
  const s = createRunState();
  s.mode = 'playing';
  s.pearls = 6;
  s.light = 100;
  s.oxygen = 50;
  const p = createPlayer();
  p.x = GATE.x;
  p.y = GATE.y;
  p.z = GATE.z;
  tickRun(s, p, { placed: [] }, 0.016);
  assert.equal(s.mode, 'won');
  assert.ok(s.nearGate);
});

test('swimming into a pearl collects it and awards light', () => {
  const w = new World(7);
  const s = createRunState();
  s.mode = 'playing';
  const p = createPlayer();
  const pearl = w.pearls[0];
  p.x = pearl.x;
  p.y = pearl.y;
  p.z = pearl.z;
  s.light = 20;
  collectPearls(s, p, w);
  assert.equal(s.pearls, 1);
  assert.equal(pearl.taken, true);
  assert.ok(s.light > 20);
  assert.ok(Math.abs(s.light - (20 + 34)) < 0.001);
  assert.equal(collectPearls(s, p, w), 0, 'a taken pearl is not collected twice');
});

test('five zones map from depth exactly once each', () => {
  assert.equal(zoneOf(46), 0);
  assert.equal(zoneOf(33), 0);
  assert.equal(zoneOf(32), 1);
  assert.equal(zoneOf(25), 1);
  assert.equal(zoneOf(24), 2);
  assert.equal(zoneOf(17), 2);
  assert.equal(zoneOf(16), 3);
  assert.equal(zoneOf(9), 3);
  assert.equal(zoneOf(8), 4);
  assert.equal(zoneOf(0), 4);
});

test('MAX_LIGHT really is 240 seconds and spawn is clear', () => {
  assert.equal(MAX_LIGHT, 240);
  const w = new World(7);
  const p = createPlayer();
  assert.equal(w.get(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)), BLOCK.WATER);
  assert.equal(w.get(Math.floor(p.x), Math.floor(p.y) + 1, Math.floor(p.z)), BLOCK.WATER);
  assert.ok(Math.hypot(p.x - GATE.x, p.z - GATE.z) < 12);
});

test('every Sun Pearl and the Surface Gate are reachable through water from spawn', () => {
  const w = new World(7);
  const idx = (x, y, z) => x + WX * (z + WZ * y);
  const seen = new Uint8Array(WX * WZ * WY);
  const queue = [];
  const push = (x, y, z) => {
    if (x < 0 || y < 0 || z < 0 || x >= WX || y >= WY || z >= WZ) return;
    const i = idx(x, y, z);
    if (seen[i] || w.vox[i] !== BLOCK.WATER) return;
    seen[i] = 1;
    queue.push([x, y, z]);
  };
  const p = createPlayer();
  push(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));
  for (let h = 0; h < queue.length; h++) {
    const [x, y, z] = queue[h];
    push(x + 1, y, z); push(x - 1, y, z);
    push(x, y + 1, z); push(x, y - 1, z);
    push(x, y, z + 1); push(x, y, z - 1);
  }
  for (const pearl of w.pearls) {
    assert.ok(seen[idx(pearl.cell.x, pearl.cell.y, pearl.cell.z)], `pearl in zone ${pearl.zone} is sealed in rock`);
  }
  assert.ok(seen[idx(GATE.x, GATE.y, GATE.z)], 'the Surface Gate mouth is sealed');
});

// --- Sonar Pulse -----------------------------------------------------------
import {
  SONAR_COOLDOWN, SONAR_DURATION, createSonar, nearestPearl, emitSonar, tickSonar,
  sonarStrength, sonarBearing,
} from '../game/src/sonar.js';
import {
  createCurrents, currentAt, currentSpeed, applyCurrents, updateCurrentStreaks,
} from '../game/src/currents.js';

test('the sonar ping locks the nearest uncollected pearl and has a cooldown', () => {
  const w = new World(7);
  const p = createPlayer();
  const s = createSonar();
  const near = nearestPearl(w, p);
  assert.ok(near, 'a fresh world has a pearl to find');
  assert.equal(near.pearl.taken, false);

  const fired = emitSonar(s, w, p);
  assert.equal(fired.ok, true);
  assert.equal(fired.found, true);
  assert.equal(s.target, near.pearl);
  assert.equal(s.cool, SONAR_COOLDOWN);
  assert.equal(s.t, SONAR_DURATION);
  assert.ok(sonarStrength(s) > 0.99);

  const again = emitSonar(s, w, p);
  assert.equal(again.ok, false, 'a second ping inside the cooldown is refused');
  assert.match(again.reason, /cooldown/);

  tickSonar(s, SONAR_DURATION + 0.1);
  assert.equal(s.t, 0, 'the ring is temporary, never a persistent marker');
  assert.equal(sonarStrength(s), 0);
  assert.ok(s.cool > 0 && s.cool < SONAR_COOLDOWN, 'the cooldown keeps counting');

  // A collected pearl is skipped: the pulse always answers with a live one.
  near.pearl.taken = true;
  const nextNear = nearestPearl(w, p);
  assert.ok(nextNear && nextNear.pearl !== near.pearl);
});

test('the sonar bearing is relative to the gaze and points at the pearl', () => {
  const w = new World(7);
  const pearl = w.pearls[0];
  const p = createPlayer();
  p.x = pearl.x - 5;
  p.y = pearl.y;
  p.z = pearl.z;
  p.yaw = Math.PI / 2; // looking along +x
  p.pitch = 0;
  const s = createSonar();
  emitSonar(s, w, p);
  s.target = pearl;
  const b = sonarBearing(s, p);
  assert.ok(Math.abs(b.bearing) < 0.001, `straight ahead reads zero bearing (${b.bearing})`);
  assert.ok(Math.abs(b.dist - 5) < 0.001);
});

// --- Abyssal Currents ------------------------------------------------------

test('currents flow only in the deep bands, tangentially, with a lift', () => {
  const w = new World(7);
  const cur = createCurrents(w);
  assert.equal(cur.zones.length, 2);

  // The spawn shelf is calm water.
  const shelf = createPlayer();
  const calm = currentAt(cur, shelf.x, shelf.y, shelf.z, 0);
  assert.equal(Math.hypot(calm.x, calm.y, calm.z), 0, 'the shelf does not push the diver');

  // Inside the abyss band the flow is strong and tangential to the trench axis.
  const cx = WX / 2;
  const cz = WZ / 2;
  const x = cx + 10;
  const z = cz;
  const y = 13;
  const flow = currentAt(cur, x, y, z, 0);
  const speed = Math.hypot(flow.x, flow.y, flow.z);
  assert.ok(speed > 1, `the abyss current pushes (${speed.toFixed(2)})`);
  assert.ok(Math.abs(flow.x) < 1e-6, 'the push at +x is tangential, not radial');
  assert.ok(Math.abs(flow.z) > 1, 'the push runs along z at the +x rim');
  assert.ok(currentSpeed(cur, x, y, z, 0) === speed);

  // The trench band lifts, the abyss band sinks: the flow has a vertical read.
  const trench = currentAt(cur, cx + 6, 4, cz, 0);
  const abyss = currentAt(cur, cx + 6, 15, cz, 0);
  assert.ok(trench.y > 0.05, 'the trench current lifts toward the shelf');
  assert.ok(abyss.y < -0.02, 'the abyss current sinks toward the trench');

  // Far above both bands the water is still.
  assert.ok(currentSpeed(cur, x, 34, z, 0) === 0);
});

test('currents push the diver velocity and spawn streaks only in deep water', () => {
  const w = new World(7);
  const cur = createCurrents(w);
  const p = createPlayer();
  p.x = WX / 2 + 10;
  p.y = 13;
  p.z = WZ / 2;
  applyCurrents(p, cur, 0.5);
  assert.ok(Math.abs(p.vz) > 0.1, `the diver is pushed by the band (${p.vz.toFixed(3)})`);

  const deep = createPlayer();
  deep.x = WX / 2 + 10;
  deep.y = 13;
  deep.z = WZ / 2;
  for (let i = 0; i < 40; i++) updateCurrentStreaks(cur, w, deep, 0.05);
  assert.ok(cur.streaks.length > 0, 'silt streaks drift in the current');
  for (const s of cur.streaks) {
    assert.ok(w.get(Math.floor(s.x), Math.floor(s.y), Math.floor(s.z)) === BLOCK.WATER);
    assert.ok(s.life > 0 && s.life <= s.max);
  }

  // Surfacing clears the deep-water particles instead of leaking them upward.
  deep.y = 42;
  updateCurrentStreaks(cur, w, deep, 0.05);
  assert.equal(cur.streaks.length, 0);
});

console.log(`\n${passed} tests passed`);
process.exit(0);
