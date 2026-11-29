// scripts/shot.js — real-browser screenshots of LUMEN DEEP.
// Serves the repository, opens the game at a deterministic shot state and
// captures four 960x540 JPEGs under screenshots/ (each <= 256 KiB).
// Exits non-zero on any page error or failed check.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'screenshots');

let playwright;
try {
  playwright = require('playwright');
} catch {
  try {
    playwright = require('/home/hatch/muse-web3-bot/node_modules/playwright');
  } catch (e) {
    console.error('Playwright not found:', e.message);
    process.exit(2);
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
};

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'game/index.html' : urlPath.replace(/^\/+/, '');
      const file = path.resolve(ROOT, rel);
      if (!file.startsWith(ROOT)) {
        res.writeHead(403);
        res.end();
        return;
      }
      fs.readFile(file, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// `dots` is the number of lit Sun Pearl pips the HUD must show for that state:
// a shot that claims the goal has to carry the goal on screen.
const SHOT_LIST = [
  { name: '01-title.jpg', query: '?shot=title&hq=1&seed=7', mode: 'title', dots: 0 },
  { name: '02-midplay.jpg', query: '?shot=play&hq=1&seed=7', mode: 'playing', dots: 2 },
  { name: '03-gate.jpg', query: '?shot=gate&hq=1&seed=7', mode: 'playing', dots: 6 },
  { name: '04-end.jpg', query: '?shot=end&hq=1&seed=7', mode: 'lost', dots: 3 },
];

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await playwright.chromium.launch({ headless: true });
const problems = [];
let ok = 0;

try {
  for (const shot of SHOT_LIST) {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
    page.on('console', (msg) => {
      if (msg.type() === 'error') problems.push(`${shot.name} console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => problems.push(`${shot.name} pageerror: ${err.message}`));
    // A missing module or stylesheet 404s while the page still "loads", so the
    // old script produced a plausible-looking but broken screenshot.
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().endsWith('/favicon.ico')) {
        problems.push(`${shot.name} HTTP ${res.status()} ${res.url()}`);
      }
    });
    page.on('requestfailed', (req) => {
      if (!req.url().endsWith('/favicon.ico')) problems.push(`${shot.name} request failed ${req.url()}`);
    });
    const res = await page.goto(base + '/game/index.html' + shot.query, { waitUntil: 'load', timeout: 30000 });
    if (!res || !res.ok()) problems.push(`${shot.name} HTTP ${res && res.status()}`);
    await page.waitForFunction(() => Boolean(window.__lumen), { timeout: 20000 });
    await page.waitForTimeout(2800);
    const info = await page.evaluate(() => ({
      mode: document.body.dataset.mode,
      shot: document.body.dataset.shot,
      lights: document.querySelectorAll('#pearl-dots .dot.on').length,
      hint: document.getElementById('firstrun').classList.contains('show'),
      toast: document.getElementById('toast').textContent,
      titleVisible: !document.getElementById('title').classList.contains('hidden'),
      endVisible: !document.getElementById('end').classList.contains('hidden'),
      canvas: [document.getElementById('view').width, document.getElementById('view').height],
      size: [document.getElementById('view').getBoundingClientRect().width, document.getElementById('view').getBoundingClientRect().height],
    }));
    if (info.mode !== shot.mode) problems.push(`${shot.name} mode ${info.mode} != ${shot.mode}`);
    if (info.canvas[0] !== 1920 || info.canvas[1] !== 1080) problems.push(`${shot.name} canvas ${info.canvas}`);
    if (shot.mode === 'title' && !info.titleVisible) problems.push(`${shot.name} title hidden`);
    if (shot.mode === 'lost' && !info.endVisible) problems.push(`${shot.name} end hidden`);
    if (shot.mode === 'playing' && (info.titleVisible || info.endVisible)) problems.push(`${shot.name} overlay visible in play`);
    if (info.lights !== shot.dots) problems.push(`${shot.name} ${info.lights} lit pearls != ${shot.dots}`);
    if (shot.name === '02-midplay.jpg' && !info.hint) problems.push(`${shot.name} first-run hint not shown`);

    const out = path.join(SHOTS, shot.name);
    let quality = 80;
    for (;;) {
      await page.screenshot({ path: out, type: 'jpeg', quality });
      const size = fs.statSync(out).size;
      if (size <= 256 * 1024) {
        console.log(`${shot.name}: ${size} bytes, q${quality}, mode=${info.mode}, canvas=${info.canvas.join('x')}, css=${info.size.join('x')}, dots=${info.lights}, hint=${info.hint}`);
        break;
      }
      if (quality <= 45) {
        problems.push(`${shot.name} stayed ${size} bytes at q${quality}`);
        break;
      }
      quality -= 8;
    }
    ok++;
    await page.close();
  }
} catch (e) {
  problems.push(String(e && e.stack ? e.stack : e));
} finally {
  await browser.close();
  server.close();
}

if (problems.length) {
  console.error('\nSCREENSHOT FAILURES:');
  for (const p of problems) console.error('- ' + p);
  process.exit(1);
}
console.log(`\n${ok}/${SHOT_LIST.length} screenshots written to screenshots/`);
