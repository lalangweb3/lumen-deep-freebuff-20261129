// LUMEN DEEP — the make.fun hand-in (Node 22+, standard library only).
// Copies game/ and screenshots/ into /output (or MAKEFUN_OUTPUT_DIR), writes
// /output/dossier.json with the kit's vendored library, then checks every rule
// this entry can check itself: file caps, screenshot sizes, offline references
// and byte-identical dossier output on a second build.

import {
  cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const failures: string[] = [];

function pass(label: string, detail: string) {
  console.log(`  PASS  ${label.padEnd(24)} ${detail}`);
}

function fail(label: string, detail: string) {
  failures.push(`${label}: ${detail}`);
  console.log(`  FAIL  ${label.padEnd(24)} ${detail}`);
}

function walk(dir: string): { files: string[]; dirs: string[] } {
  const files: string[] = [];
  const dirs: string[] = [];
  if (!existsSync(dir)) return { files, dirs };
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      dirs.push(full);
      const sub = walk(full);
      files.push(...sub.files);
      dirs.push(...sub.dirs);
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return { files, dirs };
}

// Minimal, dependency-free JPEG/PNG header reader for screenshot dimensions.
function imageSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
      }
      i += 2 + len;
    }
  }
  return null;
}

console.log('LUMEN DEEP — hand-in checks');

mkdirSync(out, { recursive: true });

// Build in a clean tree so a second run cannot inherit stale output.
for (const name of ['game', 'screenshots']) {
  rmSync(join(out, name), { recursive: true, force: true });
}

const gameSrc = join(here, 'game');
const shotsSrc = join(here, 'screenshots');
if (!existsSync(join(gameSrc, 'index.html'))) fail('game/index.html', 'missing');
else pass('game/index.html', `${statSync(join(gameSrc, 'index.html')).size} bytes`);

cpSync(gameSrc, join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(shotsSrc)) cpSync(shotsSrc, join(out, 'screenshots'), { recursive: true });

const game = walk(join(out, 'game'));
const gameFiles = game.files;
const entries = game.files.length + game.dirs.length;
const bytes = gameFiles.reduce((n, f) => n + statSync(f).size, 0);
if (entries <= 993 && bytes <= 48 * 1024 * 1024) pass('game caps', `${entries} entries, ${bytes} bytes`);
else fail('game caps', `${entries} entries, ${bytes} bytes`);

const badPath = gameFiles.find((f) => Buffer.byteLength(relative(join(out, 'game'), f).split(sep).join('/')) > 1000);
if (badPath) fail('game paths', badPath);
else pass('game paths', 'all under 1000 bytes');

const indexPath = join(out, 'game', 'index.html');
const html = readFileSync(indexPath, 'utf8');
if (Buffer.byteLength(html) <= 1024 * 1024) pass('index.html cap', `${Buffer.byteLength(html)} bytes`);
else fail('index.html cap', `${Buffer.byteLength(html)} bytes`);

// Offline references: no http(s), protocol-relative URLs or bare imports.
const jsFiles = gameFiles.filter((f) => f.endsWith('.js') || f.endsWith('.mjs'));
let refProblem = '';
for (const f of [indexPath, ...jsFiles]) {
  const text = readFileSync(f, 'utf8');
  const url = text.match(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i);
  if (url) { refProblem = `${relative(here, f)} -> ${url[0]}`; break; }
  if (f.endsWith('.js')) {
    const spec = /(?:from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = spec.exec(text))) {
      const s = m[1];
      if (s.startsWith('node:') || s.startsWith('data:')) continue;
      if (!s.startsWith('.') && !s.startsWith('/')) {
        refProblem = `${relative(here, f)} bare import '${s}'`;
        break;
      }
    }
    if (refProblem) break;
  }
}
if (refProblem) fail('offline references', refProblem);
else pass('offline references', `${jsFiles.length} scripts, no network URLs`);

// Every local file the build names must be inside the build. A missing module or
// asset still serves a 200 on index.html, so it only shows up as a blank page.
const missing: string[] = [];
const htmlRefs = /\b(?:src|href)\s*=\s*["']([^"'#?]+)["']/g;
for (const m of html.matchAll(htmlRefs)) {
  const spec = m[1];
  if (/^(?:data:|https?:|mailto:|#)/.test(spec)) continue;
  const target = spec.startsWith('/') ? join(out, 'game', spec) : resolve(dirname(indexPath), spec);
  if (!existsSync(target)) missing.push(`index.html -> ${spec}`);
}
for (const f of jsFiles) {
  const text = readFileSync(f, 'utf8');
  const specs = /(?:from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g;
  for (const m of text.matchAll(specs)) {
    const spec = m[1];
    if (/^(?:node:|data:|https?:)/.test(spec) || !(spec.startsWith('.') || spec.startsWith('/'))) continue;
    const target = spec.startsWith('/') ? join(out, 'game', spec) : resolve(dirname(f), spec);
    if (!existsSync(target)) missing.push(`${relative(join(out, 'game'), f)} -> ${spec}`);
  }
}
if (missing.length) fail('file references', missing.slice(0, 3).join(' | '));
else pass('file references', 'every local import and asset resolves');

const shotFiles = existsSync(join(out, 'screenshots'))
  ? readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).sort()
  : [];
if (shotFiles.length >= 3 && shotFiles.length <= 4) pass('screenshots count', `${shotFiles.length} files`);
else fail('screenshots count', `${shotFiles.length} files (need 3 or 4)`);

for (const name of shotFiles) {
  const full = join(out, 'screenshots', name);
  const size = statSync(full).size;
  const dims = imageSize(readFileSync(full));
  const goodName = /^[A-Za-z0-9._-]{1,128}$/.test(name) && !name.startsWith('-');
  const goodSize = size <= 256 * 1024;
  const goodDims = dims && Math.max(dims.w, dims.h) <= 1280 && Math.min(dims.w, dims.h) >= 480;
  if (goodName && goodSize && goodDims) {
    pass(`shot ${name}`, `${dims!.w}x${dims!.h}, ${size} bytes`);
  } else {
    fail(`shot ${name}`, `${dims ? `${dims.w}x${dims.h}` : 'unknown dims'}, ${size} bytes, name ${goodName ? 'ok' : 'bad'}`);
  }
}

// The dossier: build twice and require identical bytes.
const dossierOptions = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
const dossier = buildDossier(out, dossierOptions);
const dossierAgain = buildDossier(out, dossierOptions);
if (Buffer.from(dossier).equals(Buffer.from(dossierAgain))) pass('dossier stable', `${Buffer.byteLength(dossier)} bytes`);
else fail('dossier stable', 'second build differs');

if (Buffer.byteLength(dossier) <= 1.5 * 1024 * 1024) pass('dossier cap', `${Buffer.byteLength(dossier)} bytes`);
else fail('dossier cap', `${Buffer.byteLength(dossier)} bytes`);

try {
  const parsed = JSON.parse(Buffer.from(dossier).toString('utf8'));
  pass('dossier json', `${Object.keys(parsed).length} top-level keys`);
} catch (e) {
  fail('dossier json', String(e));
}

writeFileSync(join(out, 'dossier.json'), dossier);
pass('output written', out);

if (failures.length) {
  console.error(`\n${failures.length} CHECK(S) FAILED`);
  for (const f of failures) console.error(`- ${f}`);
  process.exit(1);
}
console.log('\nALL CHECKS PASSED');
