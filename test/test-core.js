// LUMEN DEEP — headless core tests. No DOM, no browser: worldgen, light,
// pearls, break/place, lantern/oxygen loss and the gate win are all testable.
import assert from 'node:assert/strict';
import { World, raycast, zoneOf } from '../game/src/world.js';
import {
  createPlayer, createRunState, tickRun, collectPearls, placeBlock, breakBlock, aimBlock,
} from '../game/src/player.js';
import {
  WX, WZ, WY, WATER, BLOCK, GATE, MAX_LIGHT, MAX_OXYGEN, PEARL_SPECS,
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

test('the Surface Gate is a standable ring near the shelf', () => {
  const w = new World(7);
  assert.ok(w.get(GATE.x, GATE.y + Math.round(GATE.radius), GATE.z) === BLOCK.GATE
    || w.get(GATE.x + Math.round(GATE.radius), GATE.y, GATE.z) === BLOCK.GATE);
  assert.equal(w.get(GATE.x, GATE.y, GATE.z), BLOCK.WATER, 'the gate mouth is swimmable');
  assert.ok(w.lightAt(GATE.x, GATE.y, GATE.z) > 0, 'the gate is lit');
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

console.log(`\n${passed} tests passed`);
process.exit(0);
