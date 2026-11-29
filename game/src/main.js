// LUMEN DEEP — boot. Query params:
//   ?shot=title|play|gate|end  deterministic screenshot setups
//   ?hq=0                      drop the ray buffer back to 480x270
//   ?seed=<int>                a different trench
import { Game } from './game.js';
import { WORLD_SEED } from './config.js';

const canvas = document.getElementById('view');
const params = new URLSearchParams(location.search);

// A typo in ?seed used to become seed 0 silently: read it strictly and fall
// back to the shipped trench instead of generating a different world.
const seedRaw = params.get('seed');
const seedNum = seedRaw == null ? NaN : Number(seedRaw);
const seed = Number.isInteger(seedNum) && seedNum >= 0 ? seedNum >>> 0 : WORLD_SEED;
const game = new Game(canvas, { seed });

const SHOTS = new Set(['title', 'play', 'gate', 'end']);
const shot = params.get('shot');
if (shot && !SHOTS.has(shot)) console.warn(`[lumen] unknown shot '${shot}', starting normally`);
const activeShot = shot && SHOTS.has(shot) ? shot : null;
if (activeShot) {
  game.applyShot(activeShot);
  if (params.get('hq') === '0') game.renderer.setQuality(false);
  document.body.dataset.shot = activeShot;
}
if (params.get('hq') === '1' && !activeShot) game.renderer.setQuality(true);

// A tiny handle for the screenshot script and curious players.
window.__lumen = game;
