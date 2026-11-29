// LUMEN DEEP — boot. Query params:
//   ?shot=title|play|gate|end  deterministic screenshot setups
//   ?hq=0                      drop the ray buffer back to 480x270
//   ?seed=<int>                a different trench
import { Game } from './game.js';
import { WORLD_SEED } from './config.js';

const canvas = document.getElementById('view');
const params = new URLSearchParams(location.search);
const seedRaw = params.get('seed');
const seed = seedRaw != null ? Number(seedRaw) >>> 0 : WORLD_SEED;
const game = new Game(canvas, { seed });
const shot = params.get('shot');
if (shot) {
  game.applyShot(shot);
  if (params.get('hq') === '0') game.renderer.setQuality(false);
  document.body.dataset.shot = shot;
}
if (params.get('hq') === '1' && !shot) game.renderer.setQuality(true);

// A tiny handle for the screenshot script and curious players.
window.__lumen = game;
