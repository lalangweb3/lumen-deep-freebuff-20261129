# lumen-deep-freebuff-20261129

[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/lalangweb3/lumen-deep-freebuff-20261129/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/lalangweb3/lumen-deep-freebuff-20261129/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

**LUMEN DEEP** — 1 reef trench, 5 depth zones, 6 Sun Pearls, 1 Surface Gate, 240 seconds of lantern light.

A first-person voxel dive built for make.fun's *Make Minecraft (with a twist!)* bounty. The twist is the
light itself: the trench is dark, your lantern has a radius, and **every block you place becomes a glow
block that burns forever**. You do not find your way through the Lumen Deep — you build it.

## Run it

```sh
node serve.ts          # serves game/ on http://localhost:8080
npm test               # headless core tests (worldgen, light, economy, win/lose)
npm run check          # full hand-in build + checks (writes ./out)
npm run shot           # regenerate the four screenshots in a real browser
```

No build step, no CDN, no network at play time: plain ES modules, a software voxel raymarcher on a
2D canvas, and original WebAudio bleeps.

## Play

| Input | Action |
| --- | --- |
| **WASD** | swim |
| **Space / Shift** | rise / sink |
| **Mouse** | look (click to lock the pointer) |
| **LMB** | break a block |
| **RMB** | build a permanent glow block (costs 10 s of lantern light) |
| **E** | sonar pulse: a fading ring and arrow point at the nearest Sun Pearl (8 s cooldown) |
| **R** | restart the dive |
| **Enter** | begin from the title |

## Rules

- Collect **6 Sun Pearls** from all five depth zones (the trench at the bottom holds two).
- Return them to the **Surface Gate** on the shallow west shelf.
- The **lantern** drains constantly and faster the deeper you swim. Placing glow blocks costs light, but
  standing near your own built light refills it — so a lit path pays for itself.
- **Oxygen** drains underwater and only refills at the surface.
- Lantern out or air out ends the dive. The end screen shows pearls, deepest depth, remaining light and
  how many glow blocks you built, with a one-press restart.

## How it is made

- `game/src/world.js` — seeded reef trench (mulberry32 + value-noise fBm), pearls, the Surface Gate and a
  flood-filled static light field.
- `game/src/render.js` — per-pixel DDA raymarcher at 960×270 or 960×540, upscaled to a 1920×1080 canvas,
  then bloom, god rays, caustics, marine snow, colour grade and vignette.
- `game/src/player.js` — dive physics, lantern/oxygen economy, break and build verbs (DOM-free, testable).
- `game/src/game.js` — title, dive, end and restart flow plus deterministic screenshot states.
- `game/src/sonar.js` — the Sonar Pulse: nearest-pearl bearing, an 8 s cooldown and a temporary
  fading ring plus chevron drawn on the display canvas (no HUD pill).
- `game/src/currents.js` — Abyssal Currents: swirling flow zones in the Midnight Abyss and The Trench,
  a force on the diver's velocity and drifting silt streaks.
- `game/src/audio.js` — three original WebAudio cues: pearl pickup, glow build, end sting.
- `test/test-core.js` — headless tests for the whole non-visual rule set.
- `main.ts` — builds `./out` and checks caps, dimensions, offline references and dossier stability.

Seeded with 7 in the screenshots, 0x1a2b3c4d in play. Visual decisions and the cut list are in
[DOSSIER.md](DOSSIER.md).

MIT licensed.
