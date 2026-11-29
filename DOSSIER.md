# LUMEN DEEP — design dossier

**Pitch.** *1 reef trench, 5 depth zones, 6 Sun Pearls, 1 Surface Gate, 240 seconds of lantern light.*

**The one sentence.** You dive to collect six Sun Pearls and return them to the Surface Gate while your
lantern light drains — and the only way to keep the dark back is to build light yourself.

## The twist

Light is a resource you build. The world is genuinely dark; the lantern is a small moving radius. Each
block you place becomes a **glow block**: permanent light in the static light field, a warm landmark you can
see from across the trench. Placed light also refills your lantern when you swim near it, so a corridor of
glow blocks is both a map and a way to survive the return trip. Placement costs 10 seconds of lantern
light up front, which is exactly the tension: spend light now to make the path home.

This replaces the genre's torch-and-cave loop with a *build-the-light* loop. There is no hotbar, no
inventory, no crafting tree — one verb (build light) and one loss condition (the lantern).

## Structure

- One seeded reef trench, 96×96×56 voxels, five depth zones separated by ambient light and fog:
  Sunlit Shelf → Twilight Reef → Deep Garden → Midnight Abyss → The Trench.
- Six Sun Pearls: one in each zone, two in the deepest trench. Each pearl sits in a small bioluminescent
  garden of glow fans and coral so it is findable without a minimap.
- The Surface Gate: a solid circular stone arch on the shallow west shelf, lit from within. All six pearls
  must be at the gate to win.
- Loss: lantern at zero, or oxygen at zero (oxygen only refills at the surface, so the dive has a rhythm of
  going down and coming back up).

## Visual direction

Coherent cold palette — `#0B1E33`, `#0F2E4D`, `#14606B` — plus one warm accent for light (`#FFB454`,
`#FFD98A`) and rare dusty-rose coral. No saturated red/green adjacency, no grid on the floor.

The renderer is a software DDA raymarcher into a small buffer, then a full-resolution atmosphere pass at
1920×1080: directional per-face shading with bevels and per-voxel grain, depth fog per zone, radial
lantern falloff, permanent glow-block light from the flood-filled field, bloom, animated god rays,
caustic ribbons, marine snow, a warm lantern pool, cool depth grade, vignette and baked grain to stop
banding. The diver's lantern and light ring sit at the bottom-centre of the frame so the player is always
anchored; the HUD is exactly three pills (Lantern, Oxygen, Sun Pearls).

## Screenshots

1. `01-title.jpg` — title card: one trench, five zones, six pearls, 240 seconds; the gate corridor behind.
2. `02-midplay.jpg` — mid-dive action: lantern radius, a placed glow block, pearl garden, HUD in play.
3. `03-gate.jpg` — 6/6 pearls at the lit Surface Gate: the win condition.
4. `04-end.jpg` — end screen after running out of air, with stats and a one-press restart.

## Audio

Three original WebAudio voices, generated at runtime (no samples, no files, no network): a pearl pickup
(rising sine pair), a glow-block build (short triangle thump plus filtered noise), and an end sting
(major arpeggio for the win, falling tone cluster for the loss).

## Cuts (jam scope)

Kept: core loop, twist, title, three-pill HUD, lose/restart, screenshots, tests.
Cut, in this order: extra SFX beyond the three cues, particles beyond lantern bursts, decorative fish,
animated god rays (static gradients remain). Five depth zones were affordable, so none were merged.

## Originality

All names, systems, palette, geometry, audio and code are original to this entry. No Minecraft name, art
or asset is used; the game is built on plain ES modules and the 2D canvas API.
