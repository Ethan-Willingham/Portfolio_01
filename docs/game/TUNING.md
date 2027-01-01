# TUNING.md — Sluice visual & performance levers

The complete catalogue of every adjustable visual / quality / performance knob
in the game — what it does, its current value, a sensible range, and how to
change it. This is the reference for tuning fidelity up and cost down.

**Values are as of v14.15.** They drift — if a number here looks wrong, re-grep
the source. Locations are given as **grep targets** (banner comments), never
line numbers (those drift every session).

---

## How to read this doc

Every lever has a **tier** — how you change it today:

| Tier | Meaning |
|---|---|
| **`live`** | Exposed on `window`, read fresh every frame. Change it in the **browser console** and see it instantly — no reload. (`window.smokeTune`, `window.fireplaceTune`.) |
| **`edit`** | A `var` in the source. Change the value, reload the page. |
| **`edit²`** | Like `edit`, but the value is **duplicated in `js/liquid-wgpu.js`** — change BOTH copies or the GPU sim drifts from the CPU reference. |

> **Phase 2 will widen the `live` set.** A planned `window.gm` facade will make most
> `edit` levers console-tunable with their side-effects (cache flush, resize,
> pipeline rebuild) wired in. Until then, `edit` = source change + reload.

**Changing `edit` levers:** edit `js/sluice.js` (or `js/liquid-wgpu.js`),
**bump `GAME_VERSION`** (grep `GAME_VERSION`), reload. The owner playtests the
build, so the version must be visible in the HUD.

**Catalogue size:** ~220 named levers below, plus the `smokeTune` / `fireplaceTune`
/ `rocketTune` objects which expand to **300+ individual fields**.

---

# 1 · SMOKE

The diesel-exhaust + chimney fluid sim (Pavel-Dobryakov solver, now WebGPU).

## 1.1 `smokeTune` — master smoke control · tier `live`

`window.smokeTune` (grep `var smokeTune = {`). Read every frame — tweak in the
console. **This is the main smoke tuning surface.**

### Toggles / mode
| Lever | Now | Range | Effect |
|---|---|---|---|
| `enabled` | `true` | bool | Master smoke on/off |
| `diesel_enabled` | `true` | bool | Miner diesel-exhaust plume on/off |
| `thruster_enabled` | `false` | bool | Jetpack-thruster smoke source on/off |
| `world_lock` | `true` | bool | Smoke field scrolls with the camera (stays attached to the tunnel) vs. screen-locked |

### Diesel emission rate / radius (plume volume)
| Lever | Now | Range | Effect |
|---|---|---|---|
| `diesel_rate_active` | `0.05` | 0–0.2 | Dye injected/frame while drilling |
| `diesel_rate_moving` | `0.085` | 0–0.2 | Dye injected/frame while moving |
| `diesel_rate_idle` | `0` | 0–0.1 | Dye injected/frame while idle |
| `diesel_rad_active` | `0.105` | 0–0.5 | Plume spread while drilling |
| `diesel_rad_moving` | `0.165` | 0–0.5 | Plume spread while moving |
| `diesel_rad_idle` | `0.215` | 0–0.5 | Plume spread while idle |

### Diesel motion / velocity
| Lever | Now | Range | Effect |
|---|---|---|---|
| `diesel_velY_active` | `2.75` | 0–8 | Upward splat velocity while drilling |
| `diesel_velY_idle` | `0.5` | 0–4 | Upward splat velocity while idle |
| `diesel_shed_amp` | `1.31` | 0–4 | Vortex-shedding side-jet amplitude (plume wobble) |
| `diesel_shed_freq` | `10.8` | 0–30 | Vortex-shedding frequency (Hz) |
| `diesel_dir_force` | `1.57` | 0–4 | Horizontal push opposite player facing |
| `diesel_vx_coupling` | `0.0375` | 0–0.2 | How much player vx drags the smoke |
| `diesel_motion_scale` | `0.34` | 0.02–2 | Global multiplier on shed + buoyancy (overall liveliness) |
| `diesel_rise_cap` | `1.36` | 0.1–999 | Cap on upward rise velocity |

### Diesel colour (added to the dye field — keep small or it whites out)
| Lever | Now | Range | Effect |
|---|---|---|---|
| `diesel_color_r` | `0.14` | 0–0.3 | Red component (× rate) |
| `diesel_color_g` | `0.13` | 0–0.3 | Green component |
| `diesel_color_b` | `0.11` | 0–0.3 | Blue component |
| `diesel_color_jitter` | `0` | 0–0.05 | Per-splat random RGB jitter (±) |

### Diesel source / bloom geometry
| Lever | Now | Range | Effect |
|---|---|---|---|
| `diesel_source_lift` | `1.4` | 0–15 | World-px lift of the source splat |
| `diesel_source_radius` | `0.014` | 0.001–0.05 | Classic Gaussian area, about 9.5-world-px mouth and 13.4-world-px source |
| `diesel_bloom_lift` | `3.6` | 0–15 | World-px lift of the secondary bloom splat |
| `diesel_bloom_radius` | `0.078` | 0.002–0.1 | Classic Gaussian area, about 31.7-world-px bloom |
| `diesel_bloom_amount` | `0.82` | 0–1.5 | Bloom colour multiplier |

The broad stock source and nozzle airflow are restored from the pre-cosmetics
behavior in `0d25a49` (v28.27). The pipe still anchors emission, but the cloud
extends across the rig. Smoke passes across the chassis as it did originally;
slimes retain their moving fluid boundaries. The source rates and slow source
motion match that version, without the later narrowing, travel pulses or
constructed wake eddies. Purchased sources use their original material scale.

Each nozzle pushes a broad air column up to 24 tiles below the rig, using ten
velocity samples beginning at the nozzle itself. Its roughly 18-world-px throat
overlaps smoke above and around the rig, drawing ceiling smoke downward.
Pressure, advection and vorticity in the fluid solver produce the rolling flow.
The original widths are calibrated to a 1344 by 960 world-pixel domain so zoom
does not change them. Forces use elapsed time and compensate for each field's
simulation clock. Both ambient and purchased smoke receive them. Terrain and
slimes stop the column, and releasing thrust stops new impulses. At most twenty
velocity splats are needed per field; offscreen samples are skipped.

### Wind bias
| Lever | Now | Range | Effect |
|---|---|---|---|
| `wind_x` | `0` | -1–1 | Horizontal wind — **overwritten live by the surface-wind state machine (§1.4)** |
| `wind_y` | `3.35` | 0–8 | Constant vertical updraft bias |

### Pulse modulation
| Lever | Now | Range | Effect |
|---|---|---|---|
| `pulse_rate` | `0` | 0–4 | Emission-rate pulsing frequency, Hz (0 = off) |
| `pulse_depth` | `0` | 0–1 | Pulse modulation depth |

### Buoyancy (wide upward velocity splat)
| Lever | Now | Range | Effect |
|---|---|---|---|
| `buoyancy_strength` | `0.35` | 0–2 | Extra upward push at the exhaust |
| `buoyancy_radius` | `0.1` | 0.02–0.3 | Buoyancy splat radius |

### Sim physics — the solver tunables
These are mirrored into the active backend's config every frame, so they are
the *effective* sim settings on both WebGPU and WebGL.
| Lever | Now | Range | Effect |
|---|---|---|---|
| `sim_time_scale` | `0.22` | 0.02–2 | Sim-step dt multiplier (how fast smoke evolves) |
| `sim_density_dissipation` | `1.5` | 0.1–3 | Dye fade rate — ↑ = thinner, faster-fading smoke |
| `sim_velocity_dissipation` | `0.03` | 0–1 | Velocity-field damping |
| `sim_curl` | `28.5` | 0–50 | **Vorticity confinement — crispness of swirls. ↑ = sharper, more turbulent** |
| `sim_pressure` | `0.24` | 0–0.99 | Pressure-decay coefficient |
| `sim_pressure_iters` | `17` | 1–30 | **Jacobi pressure iterations — bulk of the sim cost.** Perf knob |
| `sim_splat_radius` | `0.255` | 0.05–0.5 | Global splat radius — **↑ = blurrier/softer smoke** |

### Runtime material physics (v28.22)

`gm.smokePhysics(profile, transitionSeconds)` applies heat, cooling, buoyancy,
smoke weight, velocity diffusion and signed edge circulation to the current
WebGL domain. `gm.smokePhysics()` reads the target profile. All forces default
to zero. Switching preserves existing fields and needs no restart, allocation
or shader compilation. The default transition is 0.35 simulation seconds.
This API is independent of the legacy `smokeTune` assignments above.

See [Exhaust physics experiments](../SMOKE_PRESETS.md) for coefficient ranges,
the eight demo recipes, export format, solver details and the remaining
rig-only cosmetic integration boundary. These forces currently affect the
whole smoke domain. The shop is not connected to the demo exports yet.

## 1.2 Smoke resolution / sharpness · tier `edit`

grep `function smokeFluidScaledRes` and `SMOKE_RENDER_SCALE_DESKTOP`. **These
drive how blurry the smoke reads** — see the deblur recipe in §9.
| Lever | Now | Range | Effect / cost |
|---|---|---|---|
| `smokeFluidScaledRes` desktop `sim` | `160` | 96–256 | Desktop velocity/pressure grid. Perf: ~quadratic |
| `smokeFluidScaledRes` desktop `dye` | `shortAxis×0.62`, clamp 384–672 | 384–1024 | **Desktop dye (colour) field — the #2 sharpness lever.** Perf: ~quadratic |
| `smokeFluidScaledRes` mobile `sim` | `96` | 64–160 | Mobile velocity grid |
| `smokeFluidScaledRes` mobile `dye` | `256` | 192–512 | Mobile dye field |
| `SMOKE_RENDER_SCALE_DESKTOP` | `0.6` | 0.5–1.0 | **#1 deblur lever** — smoke canvas renders at this fraction then upscales. Perf: ~quadratic |
| `SMOKE_RENDER_SCALE_MOBILE` | `0.7` | 0.5–1.0 | Same, mobile |
| `SMOKE_FLUID_OVERSCAN` | `0.2` | 0.0–0.6 | Smoke-domain margin beyond viewport. ↑ = smoke persists further off-screen but spreads the dye budget thinner (softer) |
| `smokeFluidObstacleW/H` | desktop `768×576`, mobile `320×240` | — | Obstacle-mask resolution — crispness of smoke-vs-terrain edges. grep `smokeFluidObstacleW` |
| `DISPLAY_FS` 5-tap reconstruction | on | fixed | v26.24: the display samples the dye centre plus four neighbours. The sim grid stays unchanged, but its square lobes are blended before compositing. WebGL and WebGPU use the same weights |
| obstacle filter + feather | on | fixed | The obstacle texture is linearly filtered and its visible cutout fades across the edge. Smoke physics still uses the hard alpha threshold |
| `SMOKE_WATER_OBSTACLE` | `1` | 0/1 | v26.120: reconstruct the CPU water mirror onto world-anchored 4 px samples with a quadratic density kernel and continuous coverage. Replaces the old 8 px rectangle stamps whose density and speed switches exposed dark blue squares beneath smoke. Dense pools still block smoke; spray and fast falls remain passable, with a smooth 55 to 75 px/s transition. Cached float counts avoid saturation under compression. This changes only the smoke obstacle mask, not water rendering or physics. Bath and mobile exclusions remain. Never read the WebGPU water canvas here: before render it is cleared, and after render it causes a GPU sync stall |
| `SMOKE_WATER_FLOW` | `1` | 0/1 | Master for water-to-smoke momentum. Falling water is aggregated into 16-px bins every four frames; five speed-ranked samples are kept at least one bin apart so coverage stays distributed along the fall. Valid prior samples remain anchored between readbacks. A single fast water particle keeps a bin eligible, while the 55 px/s speed gate rejects pools, preventing thin streams from blinking off or hopping between 8-px cell boundaries. gm `smoke.WATER_FLOW` |
| `SMOKE_WATER_FLOW_FORCE` | `0.16` | 0.05–0.6 | Fraction of mean water velocity handed to smoke. The horizontal impulse is capped at 65 and downward impulse at 80 so a waterfall visibly pulls a plume without pinning it. gm `smoke.WATER_FLOW_FORCE` |
| `SMOKE_WATER_FLOW_MIN_VY` | `55` | 20–180 | Minimum downward water speed in px/s before a bin entrains smoke. gm `smoke.WATER_FLOW_MIN_VY` |
| `SMOKE_WATER_FLOW_RADIUS` | `0.085` | 0.015–0.1 | Gaussian radius of each velocity-only impulse. The influence extends beyond the visible water column to model the sleeve of air a real fall entrains. gm `smoke.WATER_FLOW_RADIUS` |
| smoke idle hold | game `8s`, demo `15s` | fixed | v26.36/v3.24: keeps the solver and water coupling alive until the last visible dye has dissipated. The demo previously hard-cleared a still-visible plume at exactly five seconds |

## 1.3 `fireplaceTune` — station chimney smoke · tier `live`

`window.fireplaceTune` (grep `var fireplaceTune = {`). Independent source, same
fluid sim. 10 one-click looks via `FIREPLACE_PRESETS` + `applyFireplacePreset(idx)`.
| Lever | Now | Effect |
|---|---|---|
| `enabled` | `true` | Chimney smoke on/off |
| `color_r / _g / _b` | `0.0082 / 0.0078 / 0.0072` | Smoke colour (3 levers) |
| `color_jitter` | `0.0006` | Per-splat RGB jitter |
| `radius` | `0.021` | Main splat radius |
| `velY` | `1.00` | Upward velocity per splat |
| `sway_amp` | `0.18` | Horizontal sway amplitude |
| `sway_freq` | `0.55` | Sway frequency (Hz) |
| `pulse_rate` | `0.9` | Rate-breathing frequency |
| `pulse_depth` | `0.35` | Pulse depth |
| `bloom_enabled` | `true` | Secondary bloom splat on/off |
| `bloom_lift` | `7` | World-px above main splat |
| `bloom_radius` | `0.030` | Bloom splat radius |
| `bloom_amount` | `0.55` | Bloom colour multiplier |
| `bloom_velY` | `0.70` | Bloom upward velocity |
| `buoyancy_enabled` | `true` | Buoyancy splat on/off |
| `buoyancy_strength` | `0.55` | Extra upward push |
| `buoyancy_radius` | `0.060` | Buoyancy splat radius |

## 1.4 Surface wind state machine · tier `edit`

grep `WIND_CALM`. Continuously overwrites `smokeTune.wind_x` — the *real* wind control.
| Lever | Now | Range | Effect |
|---|---|---|---|
| `WIND_CALM` | `0.083` | 0–0.3 | Effective wind_x at the calm tier |
| `WIND_STRONG` | `0.45` | 0–1 | wind_x at the strong tier |
| `WIND_GUST` | `0.95` | 0–2 | wind_x at gust peaks |
| `WIND_VISUAL_MAX` | `0.45` | 0–1 | Windsock/banner full-deflect reference |
| `WIND_SPLAT_VEL` | `1.0` | 0–3 | Velocity of standalone wind splats |
| `WIND_SPLAT_RADIUS` | `0.045` | 0.01–0.2 | Radius of wind splats |
| `WIND_SPLAT_NX` | `9` | 1–20 | Number of wind splats across width |
| `WIND_FALLBACK` | `12` | — | Wind fallback constant |

## 1.5 Backend init configs (mostly dormant)

Both smoke backends carry an init config — `defaultConfig()` in `js/smoke-wgpu.js`,
and the `config` object + the `opts` passed to `SmokeFluid.init()` in
`sluice.js`. **At runtime `smokeFluidEmit()` overwrites the live sim
params from `smokeTune` every frame**, so these only matter pre-first-emit. Tune
via `smokeTune` §1.1, not here. One exception worth knowing: the WebGL `opts`
set `SHADING` (desktop off — the gradient kinks into a visible grid at large
texel size; mobile on). The WebGPU display path runs SHADING-off always.

---

# 2 · WATER

Particle water + oil sim (APIC / MLS-MPM). All `LIQUID_*` constants are in the
`sluice.js` constants block (grep `var LIQUID_CELL`); the algorithm
banner is `LIQUIDS: SURFACE WATER`. Tier `edit` unless marked `edit²`
(**duplicated in `js/liquid-wgpu.js` — change both**).

## 2.1 Grid / particle sizing
| Lever | Now | Range | Effect / cost |
|---|---|---|---|
| `LIQUID_CELL` `edit²` | `2.5` | 1.5–4.0 | Grid cell size (world px). Smaller = finer sim. Perf knob |
| `LIQUID_MAX_PARTICLES` | `120000` | 15k–120k | Hard particle cap (sizes every array). v24.149: 40k→120k for deep lakes at true rest density. Perf knob |
| `LIQUID_PDELTA` `edit²` | `0.5` | 0.4–0.7 | Particle spacing; rest density = 1/PDELTA² |
| `LIQUID_HASH_BITS` | `18` | 16–20 | Hash-grid table size. Perf knob |
| `LIQUID_DENSITY` / `LIQUID_INV_DENSITY` / `LIQUID_MAX_CELLS` | derived | — | Computed — don't set directly |
| `LIQUID_STENCIL_OX/OY` | fixed | — | B-spline stencil — structural, do not tune |

## 2.2 Water physics feel
| Lever | Now | Range | Effect |
|---|---|---|---|
| `LIQUID_PRESSURE_STIFF` `edit²` | `5` | 1.0–6.0 | Incompressibility stiffness — ↑ = springier/bouncier. v24.10 set saharan's exact 5; do NOT re-try 20 (splash chaos) |
| `LIQUID_DAMPING` `edit²` | `0.992` | 0.95–1.0 | Per-step velocity bleed. **LEGACY (RAW=0) path only** — with `LIQUID_RAW`=1 (the default since v24.169) the live damping is `LIQUID_DAMP_LIVE`/`MOTION_LIVE` blended by the calm ramp; this static value is bypassed |
| `LIQUID_WATER_MOTION_SCALE` | `0.97` | 0.8–1.0 | Global scale on water motion (liveliness). LEGACY (RAW=0) path; `MOTION_LIVE` is the live value under RAW |
| `LIQUID_GRAVITY` | `250` | 200–1000 | Downward accel (px/s²). **v24.169: 1000→250** — the old ~4x-saharan gravity was THE POPCORN driver (see §2.10). gm-LIVE |
| `LIQUID_FLOOR_FRICTION` | `0.97` | 0.85–1.0 | Horizontal drag over solid floor, PER SUBSTEP — lower = more drag. v25.44 HONEY FIX: was 0.92, tuned in the single-step era; at 186 substeps/s it compounded to a near-instant stop for floor-adjacent cells, which is why shallow water spread like tar. gm `water.FLOOR_FRICTION` |
| `LIQUID_LIP_FRICTION` `edit²` | `0.999` | 0.9–1.0 | v25.45 — LEDGE-LIP SPILL (the owner's "big blobs hanging at the edge" fix). A floor cell at an OPEN edge (passable horizontal neighbour with no floor under it) uses this nearly-slick friction instead of `LIQUID_FLOOR_FRICTION`, so a body pushed toward a lip pours over instead of damming; only bead-scale water can rest at an edge (the droplet pass renders it as small drops). Walled edges (stone-lined ponds) are NOT lips and keep full grip. Set equal to FLOOR_FRICTION for the old damming. gm `water.LIP_FRICTION` |
| `LIQUID_WALL_FRICTION` | `0.97` | 0.85–1.0 | Vertical drag against a side wall |
| `LIQUID_WALL_BOUNCE_IN` | `0.075` | 0.0–0.4 | Reflection for cells inside solids — lower = wetter |
| `LIQUID_WALL_BOUNCE_EDGE` | `0.095` | 0.0–0.4 | Reflection for cells adjacent to solids |

## 2.3 Oil physics feel (separate fluid)
| Lever | Now | (water counterpart) |
|---|---|---|
| `LIQUID_OIL_PRESSURE_STIFF` | `2.5` | (5) |
| `LIQUID_OIL_DAMPING` | `0.97` | (0.992) — oil more viscous |
| `LIQUID_OIL_GRAVITY` | `600` | (1000) — oil falls slower |
| `LIQUID_OIL_WALL_BOUNCE_IN` | `0.05` | (0.075) |
| `LIQUID_OIL_WALL_BOUNCE_EDGE` | `0.06` | (0.095) |
| `LIQUID_OIL_FLOOR_FRICTION` | `0.89` | (0.92) — oil sticks more |
| `LIQUID_OIL_WALL_FRICTION` | `0.94` | (0.97) |

## 2.4 Aeration / foam (white churn — water set + oil set)
| Lever (water `_` / oil `_OIL_`) | Water | Oil | Effect |
|---|---|---|---|
| `LIQUID_[OIL_]AERATION_THRESHOLD` | `0.55` | `0.5` | Density below which fluid reads aerated |
| `LIQUID_[OIL_]AERATION_COEFF` | `10.0` | `10.0` | How fast churn adds foam |
| `LIQUID_[OIL_]AERATION_BLUR` | `0.01` | `0.008` | Neighbour blend of the foam field |
| `LIQUID_[OIL_]AERATION_DAMP` | `0.988` | `0.988` | Per-step foam decay |

## 2.5 Rendering — colour / size / opacity
Water contact uses the cave's visual outline (`071-liquid-terrain-render.js`),
including its wobbled edges, rounded corners and surface mouths. A cached,
world-anchored bitmap masks the GPU surface, droplets and legacy discs, plus
the WebGL fallback. Canvas2D clips the same path. Tile edits refresh it on
the next draw; sub-tile camera motion reuses it. The GPU surface extends the
adjacent liquid field into exposed corner slivers, without changing particle
positions, collision, volume or flow tuning. Hosts without this optional mask
(the standalone water demo) keep their existing square obstacle clipping.
Regression: `node tools/sluice-water-contour-smoke.cjs` covers wet corners,
dry pockets, excavation, camera motion, resizing and both rendering backends.

v26.115 closes the remaining contact seams after particles settle against
the square collision boundary. The GPU surface checks for body-strength
water within five world pixels inward from the visible wall, on every side
and at corners. Reach is anchored at the wall so it cannot create a detached
strip near a distant free surface. The cached bitmap stores solid coverage
in red and a narrow contact band in green, limiting extra taps to the rim.
The regression now checks separated particle rows and a narrow cross-shaped
pocket before and after real simulation steps, plus an intact ceiling air gap.

v26.119 restores the fine density-based particle footprint. The v26.118
neighbour-count size floor merged loose groups too aggressively and made
free water look coarse. Loose clusters, moving spray and individual beads
now match the v26.115 renderer pixel for pixel in the regression fixtures;
dense bodies still pass the interior-gap check.

Wall contact now reaches 3.5 world pixels inward instead of five and requires
full body-strength water. The floor keeps its five-pixel seam correction.
Ceiling-facing searches are removed, so a receding surface leaves an air gap
instead of a painted film. The contour test distinguishes submerged banks
from ceilings and checks both contact and detachment. These are rendering
changes only; v26.118 compression performance and overlap recovery remain.

Drawn by `drawLiquidsWebGL` (CPU GL) / the WGSL render shader (GPU). All of
these are LIVE since v14.25 — the `water` gm group (L panel) pushes them via
`setRenderParam`, no reload needed. `edit²`.
| Lever | Now | Range | Effect |
|---|---|---|---|
| `LIQUID_DROPLETS` `edit²` | `1` | 0/1 | v26.16 field-coverage droplet pass (GPU surface renderer only): each water particle samples the completed density field at its post-step screen position. A centre already covered by the composite gets no extra draw. v26.17 renders uncovered water as a narrow velocity-aligned ellipse, about 2 world px wide and 2.2 to 8 px long, lightly foam-tinted and terrain-clipped. Fast marks overlap into thin directional strands instead of round confetti. Interior particles remain hidden beneath the fused surface. gm `water.DROPLETS`; boot A/B `?wdbg=DROPLETS:0`. The CPU/WebGL fallback already draws all particles |
| `LIQUID_SURF_BRIDGE` `edit²` | `0.9` | 0–2 | v26.57 gap bridge + contact wetting (composite edge only, no sim effect). A shallow sheet lives at the visibility threshold, so shimmer opened sub-threshold tears between particles and a flickering dark seam a few pixels above every floor. Near-threshold pixels now threshold on an effective field boosted by the strongest of eight neighbour taps; a tap landing inside solid terrain samples its REFLECTION (a Neumann mirror), which carries the field down to the contact line so resting water touches its floor. A gate zeroes the boost where the field is near zero: silhouettes do not swell and real spray stays separate. Foam, body and heat keep reading the raw field. Measured on a 10-row puddle: interior hole pixels 23 to 1-5, contact seam visually closed. 0 = the exact old edge. gm `water.SURF_BRIDGE` |
| `LIQUID_SURF_BRIDGE_R` `edit²` | `3` | 1–8 | v26.57 tap radius in device px for the bridge. Larger closes wider tears but rounds the silhouette more. Also sets the v26.58 contact reach (3 taps straight up = 3r). gm `water.SURF_BRIDGE_R` |
| (droplet coverage) | rides `SURF_BRIDGE` | | v26.60: the droplet pass's coverage test now evaluates the same BRIDGED effective field the composite paints (same taps, same gate), not the raw one. A calm surface's top particle row sits in the raw field's half-covered band, so every such particle wore a persistent light foam-tinted mark on top of already-painted body water (the owner's "light colored smaller particles" on calm ponds; measured through a settle window: pre-fix specks linger 6/5/6 per frame, fixed converges 2/1/0). Genuinely airborne spray has near-zero field, skips the bridged path by the same precondition, and keeps its marks unchanged |
| (contact invariant) | rides `SURF_BRIDGE` | | v26.58: the space between a body and the floor directly under it can never be air (the owner's cup argument: nothing could have let air in), yet a hard jiggle lifted the bottom particle row and flashed a dark line because mid-gap pixels carry near-zero field and the gated v26.57 taps never engaged there. A pixel with solid terrain just below and FULL BODY-STRENGTH field (>= `SURFACE_THRESH`) within `3 x SURF_BRIDGE_R` straight above now renders as water at that body's edge alpha, no own-field gate. A lone droplet peaks near half the threshold, so spray passing low cannot trigger it. Measured mid-slosh with alternating frames: levitation pixels 870-1490 per frame without it, ZERO with it (worst single-pixel flicker). **v26.58 also ends the Stage 5 boot flake at its root: the game's liquidStateTick now pushes sim params only after `liquidWGPU.ready` (the v26.53 contract: tests run at module defaults). Pushing mid-test raced the GPU dispatch against the reference's module-var reads; diffs sat at 90-99 percent of tolerance from v26.54 and failed world-dependently. Boot diffs are back to 0.001-0.004** |
| `LIQUID_WATER_R / _G / _B` | `0.365 / 0.780 / 0.933` | 0–1 | Water base colour |
| `LIQUID_WATER_FOAM_R / _G / _B` | `1.0 / 1.0 / 1.0` | 0–1 | Foam colour (water lerps base→foam by aeration) |
| `LIQUID_WATER_ALPHA` | `0.70` | 0.4–1.0 | Water particle opacity |
| `LIQUID_OIL_R / _G / _B` | `0.051 / 0.039 / 0.020` | 0–1 | Oil colour (near-black brown) |
| `LIQUID_OIL_ALPHA` | `0.920` | 0.5–1.0 | Oil particle opacity |
| `LIQUID_WATER_PARTICLE_SIZE` | `1.8` | 0.8–3.0 | Water render kernel radius (overdraw cost) |
| `LIQUID_OIL_PARTICLE_SIZE` | `2.5` | 0.8–3.5 | Oil render kernel radius |

**Surface render (v24.113, WebGPU renderer only).** Particles splat into an
offscreen rgba16float density field which is composited through a smoothstep
threshold, so water draws as ONE continuous body with a clean surface line
instead of visible balls. The CPU/WebGL fallback ignores these (always
discs). Live gm levers (`water` group):
| Lever | Now | Range | Effect |
|---|---|---|---|
| `LIQUID_SURFACE_RENDER` | `1` | 0/1 | 1 = field + threshold compositing, 0 = legacy per-particle discs |
| `LIQUID_SURFACE_THRESH` | `1.8` | 0.5–3 | Field value where fluid turns visible. A lone peak is about 1, while a supported body is several times higher |
| `LIQUID_SURFACE_SOFT` | `0.8` | 0.1–1.5 | Smoothstep half-width for edge anti-aliasing |
| `LIQUID_SURFACE_RSCALE` | `0.9` | 0.5–2 | v26.17 compact support radius vs disc size. Dense water bridges about two rest spacings without a wide painted halo |

Non-constant render math (tunable but hardcoded in function bodies): the
soft-disc falloff `a = clamp(1 - dot(uv,uv), 0, 1)`; the `0.85` size base
factor; the density-size scale (`≤1.5` clamp); the `1.15`px min point size.

## 2.6 Surface pools
| Lever | Now | Range | Effect |
|---|---|---|---|
| `LIQUID_SURFACE_PARTICLE_MAX` | `16000` | 4k–30k | Cap on surface-origin particles. Perf |
| `LIQUID_SURFACE_WATER_TARGET` | `1800` | 0–16000 | Desired surface water count |
| `LIQUID_SURFACE_OIL_TARGET` | `0` | 0–16000 | Desired surface oil count (oil is underground) |
| `LIQUID_SURFACE_WATER_PARTICLES_PER_TILE` | `400` | 150–1000 | Pond fill density per tile |

## 2.7 Miner interaction
| Lever | Now | Effect |
|---|---|---|
| `LIQUID_PLAYER_EJECT` `edit²` | `720` | Force pushing fluid out of the miner |
| `LIQUID_MINER_HULL_L/T/R/B` `edit²` | `3 / 6 / 20 / 20` | Cab silhouette rect (player-local px) |
| `LIQUID_MINER_TRACK_L/T/R/B` `edit²` | `1.5 / 18 / 20.5 / 25` | Track-bed silhouette rect |
| `LIQUID_MINER_CX / CY` `edit²` | `11 / 15.5` | Eject centre |

## 2.8 Active region / sleep / skip (perf mitigations)
| Lever | Now | Range | Effect |
|---|---|---|---|
| `LIQUID_ACTIVE_MARGIN` | `0.85` | 0.25–1.5 | Freeze margin around camera (screens). Wider = pools settle before you arrive |
| `LIQUID_SLEEP_FRAMES` `edit²` | `45` | 20–120 | Low-motion frames before a particle sleeps (v24.112: was 60) |
| `LIQUID_SLEEP_VSQ` `edit²` | `9.0` | 1–25 | Velocity² below which a particle is "still" (v24.112: was 1.0 — that strict gate + the standing pressure churn meant NOTHING ever slept) |
| `LIQUID_WAKE_CELL_VSQ` `edit²` | `0.002` | 0.0005–0.01 | Cell velocity² that re-wakes a sleeper (v24.112: was 0.0005, a hair-trigger that let ambient ripple re-wake everything) |
| `LIQUID_REST_BRAKE_VSQ` `edit²` | `625` | 100–2500 | v24.112 rest brake: gentle extra damping below this |v|² (25 px/s) |
| `LIQUID_REST_BRAKE` `edit²` | `0.92` | 0.85–0.98 | Gentle brake multiplier per substep |
| `LIQUID_REST_BRAKE_HARD_VSQ` `edit²` | `100` | 25–400 | Hard-brake stage below this |v|² (10 px/s) |
| `LIQUID_REST_BRAKE_HARD` `edit²` | `0.75` | 0.6–0.9 | Hard brake multiplier. CAUTION: 0.55 destabilised the pressure solver (churn went UP); do not crank. Also do NOT remove: an A/B with the brake off plateaued at ~14 px/s with zero sleep even under grid viscosity |
| `LIQUID_GRID_VISC` `edit²` | `0.45` | 0–0.6 | v24.115 — per-substep blend of each massy cell's velocity toward its massy 4-neighbour average (momentum diffusion). THE rest-calm lever: cancels the clamped-EOS limit-cycle standing waves; 0 disables, high = syrupy splashes. Live gm lever |
| `LIQUID_QUIET_VISC` | `0.026` | 0–0.12 | v26.53 local low-energy neighbour blend. Unlike `GRID_VISC`, it fades out with cell speed and local shear and never rides the whole-body calm ramp. It now accepts two massy cardinal neighbours so a one-cell-thick sheet is covered. gm `water.QUIET_VISC` |
| `LIQUID_QUIET_SPEED` | `43` | 8–80 px/s | v26.53 absolute-speed disengagement gate shared by the relative filter and tail brake. Both smoothly reach zero here, so deliberate impacts stay raw. gm `water.QUIET_SPEED` |
| `LIQUID_QUIET_SHEAR` | `11` | 3–30 px/s | v26.53 neighbour-difference disengagement gate for the grid blend. The filter is full below 30 percent of this value and smoothly reaches zero here. gm `water.QUIET_SHEAR` |
| `LIQUID_QUIET_DRAG` | `0.0032` | 0–0.02 | v26.53 per-substep low-speed tail brake. It shortens coherent body-water slosh only below `QUIET_SPEED`; a density gate fades it out below 0.55 and removes it by 0.30 so airborne spray keeps its arc. gm `water.QUIET_DRAG` |
| `LIQUID_TURB_VISC` | `0.4` | 0–0.95 | v26.54 eddy dissipation, the inverse of the quiet shear gate: each massy cell pair exchanges momentum scaled by the harmonic mass mean and a smoothstep on that pair's own disagreement. Momentum-conserving (a surge pays for the crest it entrains), strictly energy-removing, and zero for coherent translation at any speed. Kills the resting boil and the standing swirl that lived in the 15-100 px/s window no other mechanism touched. gm `water.TURB_VISC` |
| `LIQUID_TURB_REF` | `60` | 20–600 px/s | v26.54 pair disagreement where the eddy gate saturates; it engages from 8 percent of this value. Lower = the exchange reaches gentler churn. gm `water.TURB_REF` |
| `LIQUID_FLOOR_REACH` | `1.0` | 0–1 | v26.54 graded bottom boundary layer: the floor's lateral grip extends up to six cells above the touching row at a height-decaying fraction of `FLOOR_FRICTION` (0.60/0.42/0.28/0.18/0.11/0.06). The real reason a puddle stills in a second while a lake sloshes on; without it a drip's bore skated over its own gripped bottom row and crossed the whole puddle. v26.55 also grips vertical motion at 60 percent of the lateral weight (the shallow-band breathing orbit is vy-dominant). Purely local, no depth classification. gm `water.FLOOR_REACH` |
| `LIQUID_KNEE_W` | `0.12` | 0–0.5 | v26.55 EOS knee hinge width (density-ratio units; 0 = the exact legacy hard knee). The one-sided EOS rectifies density-aliasing noise at the free surface into outward kicks; a C1 quadratic hinge over `0 < x < w` makes near-knee kicks quadratically small while `x >= w` keeps the exact linear slope. Water only. gm `water.KNEE_W` |
| `LIQUID_TURB_LIVE` | `0.12` | 0–0.4 | v26.56 lively floor for the eddy exchange while calm is drained (water really flowing). The full static grip ground a pouring stream's landing churn to a 2.5 percent fast fraction (owner: honey); at rest the blend returns to the full `TURB_VISC`. Tier `edit` (020-state) |
| `LIQUID_REACH_LIVE` | `0.45` | 0–1 | v26.56 lively floor for the boundary-layer reach, same blend. Keeps a landing sheet's runout alive while flowing; full grip at rest. Tier `edit` (020-state) |
| `LIQUID_SIM_FORCE_EVERY` | `12` | 6–30 | Heartbeat — force a full sim step every N frames (legacy idle-skip path; the v24.145 freeze supersedes it while `FREEZE`=1) |
| `LIQUID_SIM_PLAYER_VEL_GATE` | `8` | 4–20 | Player speed below which "calm" skip is allowed |
| `LIQUID_FREEZE` | `1` | 0/1 | v24.145 WATER STATE MACHINE master: 1 = whole-body freeze when settled (stepping stops entirely; only a stimulus thaws), 0 = legacy idle-skip heartbeat. gm `water.FREEZE` |
| `LIQUID_FORCE_FREEZE_T` | `2.0` | 0.5–6 | v24.164 THE POPCORN KILLER: seconds of sustained calm (calm==1, no stimulus) before the body freezes REGARDLESS of awake/fast count. A deep lake's clamped-EOS limit cycle (clump→over-compress→pop→wave→repeat) keeps 30k/39k particles fast at rest forever, so the original awake-floor latch never engages; this forces it. Verified: lake reaches `state=frozen`, BURSTS→none. The churn is velocity (vibration in place), not displacement, so the frozen dense lake's positions stay ~uniform = flat still surface |
| `LIQUID_GRID_VISC` `edit²` | `0.7` | 0–0.9 | v24.164: 0.45→0.7. The SETTLED-state viscosity target (lively uses VISC_LIVE 0.10); raised to overdamp the limit cycle during the settle ramp before the force-freeze engages. Velocity smoothing, NOT the rest brake (the 0.55 hard-brake destabilisation doesn't apply) |
| `LIQUID_VISC_LIVE` | `0` | 0–0.6 | Grid viscosity while STIMULATED; blends to `LIQUID_GRID_VISC` as calm ramps. **v25.44 HONEY FIX: 0 = raw (was 0.10, the v24.157 floor — retired, see DAMP_LIVE)**. gm `water.VISC_LIVE` |
| `LIQUID_DAMP_LIVE` | `1.0` | 0.99–1.0 | THE SLOSH KNOB: per-substep damping while LIVELY (blends to `LIQUID_DAMPING` as calm ramps). gm `water.DAMP_LIVE`. **v25.44 HONEY FIX: 1.0 = pure saharan-raw. The v24.157 safety floor (0.9985 + MOTION 0.997 + VISC 0.10, "the lively state must out-dissipate the EOS pump") is RETIRED: the v25.42 SHOCK LIMITER (`LIQUID_PRESSURE_MAX_DV`, §2.10) bounds the pump at the source, and the floor — compounding 1.55x harder per wall second since the v25.29 timescale — kept only ~43%/s of velocity: bomb slosh died in ~1.5 s, every flow oozed like honey. Measured at raw: 3.6-5x bigger splash, living slosh 6+ s, drain 324 vs 209 particles/s, `?pondtest=4` STILL bounded (mean 2.2-3.5, max 27) and rest pop-free (fast avg 1.6). If the limiter is ever disabled, restore the floor before sustained-stim play** |
| `LIQUID_MOTION_LIVE` | `1.0` | — | Full APIC transfer while lively (blends to `LIQUID_WATER_MOTION_SCALE` 0.97 as calm ramps). v25.44: was 0.997 (the floor); 1.0 is safe now — the v24.156 explosion this once fed is killed by the shock limiter. gm `water.MOTION_LIVE` |
| (v24.152 palette) | — | — | Water base DARKENED (0.165/0.42/0.78, alpha 0.82) + foam is LIGHT BLUE (0.62/0.84/0.98), never white: turbulence reads as lighter blue like the reference demo, and the "white areas around particles" cannot exist. `WATER_R/G/B/ALPHA` + `WATER_FOAM_R/G/B` levers; edit² module twins. Orphan-wake bar 8→24 (catches 10-60 particle leftover blobs; puddles hold hundreds) |
| (v24.153 corner/hang pass) | — | — | Foam is SPEED-WEIGHTED in the field splat (aer × clamp((speed-12)/68)): clusters wedged in block corners micro-jitter ~10 px/s and regenerate aeration forever, but can no longer glow — static water is always base colour. Orphan HANG TEST: a sleeping particle with zero particles AND no solid tile in the 16px cell below wakes regardless of neighbour count, so sheets asleep under overhangs peel from their unsupported edges and drain level instead of fossilizing mid-air |
| (v24.156 stray endgame; supersedes the v24.154 attempt) | — | — | v24.154 shrank ALL splats (size 1.15, thresh 0.95) and the lake interior went "static TV" see-through — REVERTED (1.8 / 0.85 / 0.35 restored: the merged body field NEEDS fat overlapping splats). The real fixes: (1) SLEEPER SIZE CLAMP in the splat vs (a sleeping particle's aux density is stale, so a stray that once slept dense rendered fat forever; sleepers clamp to nominal d=1.0), (2) EVAPORATION in the orphan pass: a tiny stranded cluster (<24 in its 3x3 of 16px) that has SETTLED (sleeping = still 45+ frames) is removed — reads as soaking into the ground ~1.25s after landing; real puddles (hundreds) and mid-splash droplets (awake) are untouchable; removals ride REMOVE ops and are counted into the housekeeping seq-skip so they are never a stimulus |
| (v24.158 awake-stray endgame) | — | — | Perf panel on the owner's lake showed 44789 AWAKE / 24 sleeping — the accumulating fat discs + mid-air freezes were AWAKE strays (wedged on terrain, jittering ~4-5 px/s: too fast to ever sleep, too slow to fall), which the v24.156 SLEEP-GATED evaporation never touched. FIX: evaporation decoupled from sleep — any non-frozen particle with <24 neighbours AND speed²<36 (slow) evaporates regardless of sleep state (neighbour+velocity guards keep bodies/streams safe). Plus the splat size curve steepened: sub-rest-density (dn<1) falls off QUADRATICALLY (`0.2+1.3·dn²`) so a half-density stray is ~1.6 px not ~3, while body (dn≥1) stays at the 1.5 cap (no static-TV); pointSize floor 1.15→0.8 |
| `LIQUID_SURFACE_THRESH` `edit²` | `1.8` | 0.5–3 | v24.162 — was 0.85. Metaball visibility threshold: a lone particle splats a field peak of ~1.0, a real body stacks to 10-50, so THRESH−SOFT=1.0 makes SINGLE particles invisible (the proven "giant single particles" fix) while bodies stay fully solid. Keep size at 1.8 (do NOT shrink — that caused the v24.154 static-TV). Live gm lever |
| `LIQUID_SURFACE_SOFT` `edit²` | `0.8` | 0.1–1.5 | v24.162 — was 0.35. Smoothstep half-width; lower edge (THRESH−SOFT) = one-particle peak so singletons fully drop out |
| `water.DBG_PARTICLES` | `0` | 0/1 | v24.161 PARTICLE PROOF overlay (WebGPU render only): draws every particle as its own tiny hard dot (fixed 3.6px device, NO density scaling, NO metaball merge), coloured by a per-index hash, ON TOP of the water. Diagnostic for "is that giant thing one particle or a merged cluster" — a single particle = one lone dot, a cluster = the circle fills with a speckle of many colours. Separate `dbgDotsPipeline` (reuses the render bind group); a build failure leaves it null and never touches the live render. Toggle in the L panel water group |
| `LIQUID_CALM_RAMP` | `1.2` | 0.2–4 | Seconds for calm 0→1 (brake + viscosity fade-in) once quiet. gm `water.CALM_RAMP` |
| `LIQUID_CALM_MAX` | `0.45` | 0–1 | v25.39 — REST LIVELINESS CAP: the calm ramp parks here instead of 1.0. v25.41 parked it at 0 (water must never brake/settle/freeze on screen). **v26.55 — 0 -> 0.45, and calm no longer means "settled look": the blend targets (`DAMPING`/`MOTION`/`GRID_VISC` in 010) are neutralized to their live values, so the ramp now enables ONLY the v24.112 two-stage sub-25 px/s rest brake, parked under the 0.5 sleep latch. This is the one sink that drains the 5-25 cell shallow band's vertical breathing orbit (probe-measured: 8-10 px/s forever; brakes at tau 50 ms, a 3.75x tail drag, an eddy gate to 1.6 px/s, and a wide knee hinge each failed alone; brake + hinge halves it). A hard stimulus still snaps calm to 0 = fully raw.** 1 = the old full grind + freeze latch. gm `water.CALM_MAX` (live) |
| `LIQUID_STIM_HOLD` | `1.0` | 0.2–4 | Seconds of quiet before calm starts rising. gm `water.STIM_HOLD` |
| `LIQUID_STIM_MAX` | `6.0` | 2–15 | Hard cap: settle regardless of the fast-water hold (convergence guarantee). gm `water.STIM_MAX` |
| `LIQUID_FAST_VSQ` | `576` | — | "Still really flowing" metric (24 px/s squared): fast-count above ~0.4% of particles holds the body lively so flows are never braked mid-stream |
| (v24.150 wave/blob pass) | — | — | While LIVELY (calm < 0.5): sleep never latches + the wake bar drops ~8x, so swells recruit the whole body (big demo waves); ORPHAN WAKE (every ~30 frames, 070) wakes sleepers with <8 neighbours in a 3x3 of 16px cells so droplets can't freeze mid-air as water drains; composite foam is body-gated (smoothstep t..2.2t on the field) so spray/strays render water-blue, not white-rimmed |
| `WATER_RIG_DRAG` | `1.4` | 0–6 | Quadratic drag relative to local water flow; rate at 400 px/s with full hull contact. Density rejects spray. gm `water.RIG_DRAG` |
| `WATER_RIG_BUOY` | `0.14` | 0–0.95 | Fraction of gravity displaced in a standing lake. Falling water fades out lift. gm `water.RIG_BUOY` |

Rig water forces sample sixteen patches outside the hull, using particle volume
and velocity on both CPU and WebGPU. There is no separate water sink-speed limit:
the heavy rig retains entry momentum and approaches roughly 430 px/s in still
water. Waterfall drag follows the stream instead of braking toward rest. Sparse
spray has no movement effect. The existing water cushion still protects lakebed
landings. Verify with `node tools/test-rig-water.cjs` and
`node tools/sluice-rig-water-smoke.mjs`.

**v25.x LOW-END LAKE SIZING (free-forever relaunch, Phase C):** the carve loop in
030 was shrunk so the one streamed-live lake is light enough for low-end GPUs. The
WATER SIM IS UNTOUCHED and density stays FULL (655/tile, owner-locked); only the
geometry levers changed: width 9-14 -> **6-9**, depth 5-8 -> **3-4**, area clamp
100 -> **24 tiles** (so one live lake is ~15.7k particles, ~4x lighter than the old
~65k), and the inter-lake gap 96-150 -> **130-210** (fewer lakes, still > the
~81-tile active region so only one ever streams in at once). To go back to big
lakes, restore those four numbers. The geometry note below is the original design.

**v24.148-149 LAKE GEOMETRY (the fundamental fix):** surface ponds became
DEEP NARROW LAKES (9-14 wide x 5-8 deep, carve loop in 030; `pond.d`;
budget clamp area <= 100 tiles; `LIQUID_MAX_PARTICLES` 40k -> 120k;
`LIQUID_SURFACE_WATER_PARTICLES_PER_TILE` 400 -> 655 = TRUE rest density,
so the fill reaches the brim — 400 was 61% and parked the waterline ~2.5
tiles low on deep lakes). Owner-diagnosed
via saharan's reference demo (the codebase the solver is ported from): at
1 tile deep, every surface particle is also a floor-contact particle, so
boundary noise IS the surface ("too shakey") and nothing can absorb a
disturbance; 5-8 tiles of bulk under the surface line is what makes the
reference tank read calm. Depth-aware sites if you change geometry again:
fillSurfacePond + surfacePondNeed (070), BOTH region-extension copies
(getView 020 + liquidUpdateActiveRegion 070 — cutting a body vertically =
the v24.118 vacuum-wave bug), liquidWakeForDig lake expansion (030), probe
floor band + pondtest=3 breach (070), save round-trip of `d` (047).

Measured (`?pondtest=1` probe): a settled pond's standing churn is the
clamped-EOS limit cycle (gravity compresses, pressure over-corrects, the
p>=0 clamp removes the restoring half-cycle). v24.112 brake: 26→15 px/s
mean. v24.115 grid viscosity 0.45 + brake: 5–9 px/s mean, spikes 330→~80,
~half the pond under 3 px/s, partial sleep. NOT YET 100% sleep (the wake
gate still flaps near the threshold) — the idle-skip perf prize stays open.
ALSO v24.115: the sim REGION may never cut a filled pond (it is extended to
cover any filled pond it overlaps, getView in 020 + the CPU classifier in
070). Before that, a pond wider than the zoomed-in region (~38 tiles) had
both region edges INSIDE the water; beyond them particles do not splat
mass, so the live water saw vacuum at both cut lines and waves poured in
from both sides forever — the owner's "waves from both sides / pop rocks".
Dev: `?pondtest=1` spawns the rig at the nearest pond and logs a `POND:`
stat line (count/awake/sleeping/frozen/seq/ops + density bands + speed
mean/max/under-3) every ~5 s. `?pondtest=2` floats the rig mid-pond.
`?pondtest=3` (v24.143) = shore spawn + a timed BREACH at t=20 s (digs the
pond's right wall open into a 3x4 pit through the real dig path) — the
dig→drain→flow→re-settle gameplay loop, measured via the probe's
`PIT n=… pond=…` split. v24.145 STATE MACHINE (liquidStateTick, 070): the
brake/viscosity rest machinery is now gated by a calm ramp (stimulated =
no brake + `VISC_LIVE`; settling = the proven v24.112/115 grind; settled =
whole-body FREEZE where stepping stops entirely and only a stimulus thaws).
Probe carries `state=… calm=… fast=…`; the v24.143 baseline measured the
old always-on machinery freezing a breached pond mid-drain at ~1% drained
with wake-burst storms — keep that run in mind before re-tightening.

## 2.9 WebGPU water module · `js/liquid-wgpu.js` · tier `edit`
| Lever | Now | Effect |
|---|---|---|
| `LIQUID_SPARSE` | `1` | **v15.0 sparse active-block grid** (gm `water.SPARSE`, boot `?wdbg=SPARSE:0`). 1 = every cell-space pass runs indirect over the GPU-built 16×16-cell active-block list, so grid cost scales with WET AREA, not bbox (2^21-cell bbox measured 4.3ms vs 7.8ms dense on M-series; the gap is what rescues Mali). 0 = the legacy dense full-bbox chain (A/B baseline; also the automatic fallback on devices under 10 storage buffers/stage). Physics is bit-identical — the boot Stage 2-6 self-tests diff the sparse chain against the CPU references every boot |
| `LIQUID_SPARSE_MIN_CELLS` | `32768` | Hybrid gate (`setSimParam('SPARSE_MIN_CELLS')`): below this many bbox cells the dense chain is cheaper than the sparse bookkeeping (~0.35ms/frame fixed), so tight ponds keep the zero-overhead path; enter sparse at ≥ MIN, drop back under MIN/2 (hysteresis so a hovering bbox can't flap). 0 = always sparse. `LiquidWGPU.last.activeBlocks` + `LiquidWGPU.last.bench(120)` are the console probes |
| `RETAIN_SUBQUANTUM_REMAINDER` | Off | Per-instance opt-in for toy air-model slow motion. Retains at least one fixed quantum below timescale .5; the game never enables it. `getTimingState()` exposes timing and copied audit counters and declares the existing module-shared accumulator. No shader or GPU-resource changes. |
| `GRID_MARGIN` | `16` | Cell-padding halo on the sim grid bbox. Perf (minor) |
| `LIQUID_READBACK_EVERY` | `20` | GPU→CPU readback cadence. Lower = fresher mirror but breaks pipelining. Perf |
| `LIQUID_COLLIDE_RADIUS` | `≈1.06` | Particle terrain-collision probe radius |
| `LIQUID_BOUNCE_WATER` | `0.18` | Water restitution vs terrain tiles |
| `LIQUID_BOUNCE_OIL` | `0.05` | Oil restitution vs terrain tiles |
| `LIQUID_RENDER_SIZE_BASE` | `2.125` | GPU render point-diameter base |
| `GRID_MAX_CELLS` | `1<<21` | Hard cap on GPU grid cells (~25MB buffers). Perf |
| `TERRAIN_MAX_TILES` / `TERRAIN_HALO` | `1<<18` / `1` | Collision-bitmask region cap + halo. Perf |
| `WG` / `SCAN_BLOCKS` / `FIXED_SCALE` / `GS_MAX_*` | — | Workgroup size, prefix-sum, fixed-point scale, wake caps — **structural, do not tune casually** |

Hardcoded force literals (in `updateGrid` — adjustable but require editing
function bodies): rocket push `560×intensity`, explosion blast `1050`/`660`,
explosion uplift `90×k`.

**v24.111-113 architecture notes (not levers, but read before touching):**
the CPU mirror can no longer overwrite live GPU water — game mutations reach
the resident buffers as a replayed op stream (`liquidOps` in 020-state +
the Stage 8b kernel; CONTRACT: anything that bumps `liquidMutationSeq` must
also log an op). Stage 8 go-live now WAITS on the Stage 6 self-test's async
continuation (`stage6Done`) because that continuation re-seeds the live
buffers; flipping live first left a permanently frozen slice of the first
pond on every boot. The live upload path strips the CPU-era frozen bit
(`uploadParticles(instance, true)`); under the GPU the region box culls
off-screen water instead.

**v15.0 sparse-grid contract (read before touching any grid kernel):** the
sparse chain has NO full-grid clears — it relies on a global-zero invariant
(every cell buffer is zero outside the running sub-step). That only holds
because every grid-buffer WRITE provably lands inside a marked block: the
count kernel marks ±2 cells around the `x * invCell` stencil base (the same
float math P2G/pressure/G2P use — `flatCell`'s `x / CELL` floor can differ
by one, which was a real shipped bug), the declump move is capped at one
cell per sub-step, and out-of-grid strays skip their scatters entirely (the
kernel-side stray guards). If you add a kernel that writes any cell buffer,
it must either dispatch over the active-block list or its writes must stay
inside the marking window — otherwise dirt persists forever and reads as
ghost mass. Clears: `clearPrev` at the head of sub-steps 2..N (same frame,
same grid mapping) + `runSparseEndClear` once per frame, and
`denseClearAll` (plain `clearBuffer`s) on every full upload / lever flip.
Dawn validates buffer usage per compute pass, so the GPU-written dispatch
args live in `blockMeta` (storage) and are copied 16 bytes into
`blockDispatch` (INDIRECT-only, never bound as storage) between passes.

**v26.13 moving-boundary transport contract (read before touching guests,
G2P, or collision):** the host reports every guest centre and ring velocity in
world pixels per second. `cellVelX/Y`, including the values written by
`gridWake`, are grid-cell displacement for one fixed substep. The conversion at
that boundary is therefore `worldVelocity * stepDt / CELL`. Never assign a
guest's px/s velocity directly to a grid cell. With `CELL = 2.5` and a 1/120 s
step, doing so amplifies its displacement by 300x.

Three guards make that unit rule a complete transport invariant. First, G2P
applies `LIQUID_MAX_VEL * stepDt * invCell` to its gathered displacement BEFORE
adding it to particle position, and scales the APIC affine matrix with the same
factor. A cap after `npx/npy` is too late to stop the current step. Second, the
collision kernel sweeps the full particle ring from the previous position in
`aux.zw` to the candidate position at sub-radius spacing, stopping at the last
clear sample. An endpoint-only collision test accepts a particle that crosses a
thin wall and lands clear beyond it. Third, one immutable GameParams uniform is
written per possible water substep. Early slots rewind the latest guest centre
and each ring vertex by their world velocity, so a batched frame sees the body
move through time instead of seeing its final pose repeated. Rewriting one
uniform between command buffers does not work because every pass in the queued
submit can observe the last write.

Keep the CPU fallback and the Stage 5/6 CPU references bit-faithful to the
pre-advection cap and swept collision. Regression repro: in the standalone
`water-smoke-slime.html` falls scene, enable particle debug, hold POKE, and whip
the submerged slime across the pool. No particle may cross the box in one frame
or appear beyond a drawn wall, and the boot log must contain no Stage 5/6
`FAIL`.

**v26.15 live-flow contract:** `writeSimParams()` reads water damping and motion
scale from `LIQUID_MATS[0]`, but `setSimParam('DAMPING')` and
`setSimParam('WATER_MOTION_SCALE')` used to update only the older module
scalars. WebGPU therefore ignored every lively/raw push and stayed at its boot
values, `0.992 * 0.97`, while the CPU fallback obeyed the controls. At roughly
186 fixed substeps per wall second, that stack retained less than 0.1% of
carried momentum after one second. This was the foundational honey behavior.
The setters now update the material row that feeds the GPU uniform, matching
the already-correct live gravity setter and restoring CPU/GPU parity. The
public `readyPromise` also waits for both Stage 5 and Stage 6 async verification
before a host can retune uniforms. Stage 5 reports up to four particles as
`sleepTie` when the otherwise-within-tolerance GPU and CPU velocities land on
opposite sides of the hard 3 px/s sleep threshold; identity bits or any other
flag mismatch still fail the boot check.

The standalone v4.6 host uses `GRID_VISC = 0`, `DAMPING = 1.0`,
`WATER_MOTION_SCALE = 1.0`, and `AIR_DRAG = 0.996` across the entire water
control. It does not change `LIQUID_GRAVITY`, pressure, the fixed
1/120-second quantum, or the 1.55 playback timescale. Stability continues to
come from `LIQUID_PRESSURE_MAX_DV`, the density cap, min-separation pass,
pre-advection CFL cap, swept terrain collision, and the v26.14 guest-union
collision. The control changes only the v26.53 two-scale quiet filter described
below. The toolbar's **particles** button only switches the existing
`DBG_PARTICLES` proof-dot render pass; it never changes simulation state.

**v26.17 honest render footprint:** the old `SURFACE_RSCALE = 1.7` shared
default, and especially the standalone host's `2.1` override, painted a wide
circle around every supported particle. At a ledge those circles merged into a
swollen clump before the flow became fixed-size droplets, and near terrain the
paint could extend through a wall even though the particle centre collided
correctly. The shared scale is now `0.9`; `THRESH = 1.8` still rejects a lone
field peak, while the v26.16 coverage pass owns thin sheets and spray. The
field composite and droplet fragments also read the collision terrain bitmask
and discard solid-tile pixels. This is a rendering-only contract: no position,
collision radius, pressure, or flow value changed.

The standalone host now also runs the Sluice orphan-retirement guard every 30
frames. A non-frozen particle with fewer than 24 particles in its 3 by 3 set
of 16 px buckets is retired once it is slower than 6 px/s, or after eight
sweeps (four seconds) if it remains fast and isolated. Joining a supported
stream or pool resets the dwell. This cleanup is host-side because it uses the
async CPU mirror and REMOVE mutation ops; it is not part of the shared WebGPU
solver. The game keeps its fuller orphan wake, hang test, and housekeeping
accounting in `070-collision-liquids.js`.

**v26.53 calm-range water:** the v26.46 to v26.51 goopy experiments are
retired. The first tied the standalone slider to `GRID_VISC = 0.65`,
`DAMPING = 0.992`, `WATER_MOTION_SCALE = 0.97`, `AIR_DRAG = 0.99`, and a
25-sample field reconstruction. That endpoint separated particle packing into
a lattice, then hid it behind oversized blue lobes. The next experiment held
packing fixed and slowed the water clock to 45 percent; it looked like slow
motion because gravity and every splash played at the reduced rate.

The shared renderer is back to its compact one-sample surface path, with no
`SURFACE_BLUR` uniform or extra render lanes. Global water runs at full time,
`DAMPING = 1`, `WATER_MOTION_SCALE = 1`, and `GRID_VISC = 0` while lively.
The `quiet` SimParams vec4 adds branches inside the existing grid-update and
G2P dispatches, not another pass. The relative stage measures absolute cell
speed and disagreement with the massy cardinal-neighbour mean in world px/s.
It now accepts two massy neighbours, which includes a one-cell-thick horizontal
or vertical sheet that the v26.52 three-neighbour rule excluded.

The fourth quiet lane is now `QUIET_DRAG`, a separate smooth tail brake. It
removes shared momentum only below `QUIET_SPEED`, solving the other v26.52
blind spot: coherent slosh has no neighbour disagreement and therefore passed
the relative filter unchanged. A density smoothstep makes the brake full in
supported body water, fades it below density ratio 0.55, and removes it by
0.30. High-speed impacts and separated spray therefore stay raw. The extra
work is one uniform branch inside each existing dispatch, with no buffer, pass,
or render cost added. Wakes and terrain boundaries still run after the grid
filter. The pressure shock limiter continues to own one-substep popcorn.

The standalone control is **very calm to very lively** and opens at 42 percent,
the lower edge of the label `fluid`. Its quadratic calm response maps
`QUIET_VISC` 0.058 to 0.018,
`QUIET_SPEED` 70 to 36 px/s, `QUIET_SHEAR` 20 to 9 px/s, and `QUIET_DRAG`
0.011 to 0.0012. Very calm decisively settles a thin sheet after a disturbance;
very lively still loses its low-speed tail eventually. Time, gravity, pressure,
air drag, rendering, and particle footprint do not move, so both endpoints
retain intentional high-speed splash without replaying it in slow motion.

**v26.53.1 retained lower-fluid landing:** the game keeps the requested
`1.38366702` playback rate, about 11 percent gentler than the historical
v26.53 rate of 1.55. The standalone demo also opens at 42 percent, but
its slider changes the water stages while its material clock remains
1.55. At that point the quiet values are approximately `0.03146` viscosity,
`47.44` px/s speed, `12.70` px/s shear, and `0.00450` tail drag. Both surfaces
call the landing point `fluid`; neither changes particle size or rendering.
Since v4.7 the same slider also drives the v26.54 terms: at the landing point
`GRID_VISC` 0.021, `TURB_VISC` 0.40, `TURB_REF` 60, `FLOOR_REACH` 1.0
(matching the game's shipped constants); calm strengthens all of them, lively
relaxes them, and the material clock still never moves.

**v26.54, the dead band, the eddy exchange, and the floor's reach.** Measured
with one-boot-per-config probes on the standalone demo (harness in
`.claude/water-tools/`): the sim's entire dissipation stack was gated so that
NOTHING acted between the quiet ceiling (~43 px/s, and ~11 px/s of neighbour
disagreement) and the burst-damp floor (100 px/s). Every long-standing water
complaint lived in that window: a 4-row film boiled at 12 px/s forever and a
12-particle drip sent a bore across the full 500 px half-tank at 25-30 px
amplitude; a 400x110 px tank never rested (mean 22 px/s before stimulus, still
17 px/s with zero sleepers 45 s after a hard stir). Two mechanisms close the
window. (1) `TURB_VISC`/`TURB_REF`: a momentum-conserving pairwise eddy
exchange in gridUpdate whose gate GROWS with the pair's own disagreement,
standing in for the missing turbulent cascade. Two hard-won constraints: the
exchange must see the shock-limiter-CAPPED pressure impulse (`rawCellVelM`
mirrors `sp.feel.z`; the uncapped accumulators turned a resting film's 12 px/s
boil into 56 by transporting spikes around the limiter), and a plain blend
toward the neighbour average is NOT momentum-conserving (it let a bore entrain
its crest for free and threw the whole film across the tank; the harmonic-mass
pair form fixed both). (2) `FLOOR_REACH`: the graded bottom boundary layer in
gridBoundary. Attribution runs: the exchange alone cut the bore's far-field
amplitude ~60 percent but let it ring wall to wall for 6+ s; the reach alone
left amplitude near baseline but killed the wave DEAD after one traverse
(zero flags after 3.75 s); together a resting film measures 0.1 px/s (was 12)
with the source-adjacent splash bands unchanged. The demo's water slider and
the game push all three live; `?shallow=`-era depth classification stays
rejected (nothing classifies water; both terms are purely local).

**v26.55: the shallow-band breathing orbit (the last fizz).** The owner's clip
(a ~12 px puddle on a ledge, debug dots on) showed a constant-amplitude shimmer
that never decays; frame-by-frame extraction measured ~7-8k changed pixels per
frame, dead flat. Reproduced headless and cornered by elimination, all with
one-boot probes: it is DEPTH-BANDED (a 4-row film on the same slab is glassy at
0.14 px/s; 10-20 rows fizz at 8-10 px/s; a 110 px tank rests at 2.7), it
survives every velocity sink (a tau 50 ms rest brake moved the equilibrium
only 24 percent; a 3.75x tail drag, an eddy gate reaching 1.6 px/s, and a
pressure-cap halving did nearly nothing), it is VERTICAL-dominant (mean |vy|
6.8 vs |vx| 4.8), and the drain/lip current is irrelevant (sealed control
identical). Conclusion: a pressure-gravity breathing orbit intrinsic to the
discretization where the whole body sits near the EOS knee, continuously
re-driven, immune to disagreement-gated terms because it is spatially smooth.
Shipped counters: the `KNEE_W` hinge (cuts the rectifier's near-rest gain),
a vertical component on `FLOOR_REACH` (60 percent weight), and the re-armed
rest brake via `CALM_MAX` 0.45 with the settled-look targets neutralized (see
the table). Together the band drops to ~4 px/s in the demo's static-calm
mapping and lower in the game's state-machine mapping. Honest residual: ~4
px/s of sub-pixel shimmer remains in the band; the named next escalation, if
it still reads as noise, is a two-tap temporal filter on the resolved grid
velocity (kills substep-frequency oscillation regardless of speed, needs a
prev-velocity buffer in both pipelines).

**v26.56: the pour-honey fix (liveliness rides activity, not statistics).**
The owner: "the liveliness dies too fast, a stream lands like honey." Measured
with the pour probe (continuous 6 s stream onto bare floor): v4.6.1 runout
front 184 px with 17.9 percent of the landing disc above 30 px/s; the v4.8
static grip gave 81 px and 2.5 percent. Attribution: the eddy exchange owned
the churn deadness (disabling it alone restored fast to 13.3 percent), the
static demo CALM owned the largest runout share, the reach a mild slice of
both; airborne splash was identical throughout. Fix: TURB_VISC / FLOOR_REACH
now ride the calm ramp between lively floors (`TURB_LIVE`/`REACH_LIVE`) and
their full rest values, and calm itself is driven by ACTIVITY. HARD-WON
LESSON: the first attempt drove calm from global fast-water statistics and
LATCHED, because the shallow band's own lively-state boil (~4 percent above
24 px/s) and a modest stream are numerically inseparable; rest regressed
4 -> 10 px/s and a drip's splash burst tripped it. The game never needed a
stats rule: every pour a player can cause starts from a HARD stimulus (dig,
bomb, rig) which snaps calm to 0 and `fastHold` keeps it there for the life
of the flow, while streamed pond fills and rain are soft by design and SHOULD
land on calm water. The standalone host, whose pours are host-known input,
enters lively only from sustained input (pour/poke held > 0.3 s, so a drip
click stays fully calm and the drip-bore kill is intact), sustains it while
input continues or a genuine flood runs (> 5 percent fast, above the band's
~4 percent self-boil), and ramps the full rest grip back over ~1.4 s
(waterLivelinessTick). The fizz machinery is a REST behavior; nothing is lost
while water is visibly busy, and the v26.55 dam-toe arrest relaxes while
anything flows.

**v26.61: the shallow-energy study, two dead ends, and what the froth was.**
The owner filmed a 1-3 row film frothing "with zero energy loss". The study's
findings, all one-boot-measured: (1) on the current build a thin film AT REST
is stone dead (mean 0.00-0.01 px/s) at every slider position, uniform or
patchy; the complaint does not reproduce. (2) The falls scene's left shelf
runs 17-25 px/s forever, but it gains ~300 particles per second of waterfall
spray: that motion is bombardment, real physics, not failed calming. (3) The
clip was recorded four minutes after the v26.60 speck fix pushed, inside
deploy-plus-cache latency: the froth matches the pre-fix droplet-mark
signature, which amplified sub-pixel bobbing into visible dancing light.
Two mechanisms were built and MEASURED AS DEAD ENDS: `DV_FILTER` (temporal
blend of the pressure impulse; smoothing +0.5 took the shelf 17.7 to 43 px/s
and phase lead -0.3 to 55, because the limit cycle is phase-sensitive and any
impulse-timing tamper de-tunes the EOS's self-regulation; shipped 0 as a
documented danger lever until v26.67 DELETED the machinery outright, keep
this paragraph as the do-not-rebuild record) and the same round proved
`REACH_VY` (a
liveliness-independent floor for the boundary layer's vertical grip) null on
the fed shelf but pour-safe; it ships engaged at 1 as the physically correct
default (the bottom's impermeability should not relax with mood).

**v26.63: basin bottom drag + the PER-CELL CALM FIELD (calm becomes local).**
Two owner reports, both measured and closed. (1) Small pools sloshed forever:
a 170x44 basin seiche plateaued at 7-12 px/s for 26 s and never calmed,
because the lateral boundary grip relaxed to its lively floor during the very
slosh it should drain, and a small basin's slosh IS its own liveliness. Fix:
a cell with deep water above it (mass probes 4 and 7 rows up) is a basin's
bottom skin and takes FULL lateral grip regardless of liveliness; a pour's
runout sheet has air above and keeps the lively slickness. The seiche now
decays 17-12-10-7-rest along its envelope. (2) Agitating one pool excited a
calm pool across the map (measured 2x), because calm was ONE global scalar.
`CALM_LOCAL` mode (SimParams lane 56, 15th vec4): the cellState pass (the
former dv-filter pass, rebound with cellVX/VY/mass + the calmCell buffer)
evolves a per-cell calm each substep: falls in ~0.3 s while that cell's water
moves over 24 px/s (or a lateral neighbour over 32, so a runout toe creeping
under the bar stays slick behind its own flow), rises over ~6 s as it stills.
The rest brake (G2P, binding 9) and the lateral reach (gridBoundary, binding
8) read the LOCAL value; the pushed CALM lane is now a pure strength scale
(the demo pushes the slider's rest strength, the game pushes CALM_MAX).
Measured: pool A reads 0.9x its rest while pool B churns at 13; pour runout
120 px with live churn; simmer decays 32-26-18-8-3.6-1.2 with no cliff.
TUNING NOTE: the field's rise time is the runout's grace period; 2.6 s froze
the pour toe at 94 px, 6 s restored 120. Legacy global behaviour is byte
exact at flag 0 (boot self-tests unchanged); raw mode zeroes the flag.

**v26.64: the CONFINEMENT GATE (unconfined water never settles).** Owner
report: a wedge parked on a ledge with an open edge, barely dribbling over.
Kill test: with EVERY damper forced off (CALM, both quiet lanes, TURB,
GRID_VISC, FLOOR_REACH, KNEE, friction all zero) the wedge STILL parked,
so the fault was in the base physics: a 4-cell-deep wedge has no lateral
hydrostatic pressure gradient the MPM grid can resolve, and nothing pushes
it toward the lip. Three mechanisms, all local-mode only (flag 56):
(1) OPEN SEEDS: gridBoundary marks bed-contact cells whose row can reach
open air within 16 cells (calmCell sentinel -1). The walk reads a TWO-ROW
column sum against a 3-particle floor (a settled pool's contact row is
naturally patchy while the row above is full, and a single-row read seeded
mid-pool forever), needs two consecutive sub-floor cells (a B-spline
starved wall corner fakes one), and beyond those the next cell must not be
solid (a painted wall's edge column is phantom air: centre outside the
paint so not solid, particles pushed out so no mass).
(2) GRADIENT CONTAGION: the cellState pass spreads the mark through
connected water, one hop per substep, losing 0.004 per hop (about 125
cells of reach at the -0.5 consumer threshold). Equality spread latched: a
basin marked while FILLING held itself marked forever, each bed cell
vouching for its equally marked neighbour; with the gradient an orphaned
block collapses in under a second and mutual holding is arithmetically
impossible. Spread runs along the bed (no water beneath) plus a
bed-anchored vertical climb, so surface raggedness can never carry it.
(3) SHALLOW-WATER DRIVE: for columns whose BED cell is marked, gridBoundary
adds a = 2g x surface slope (from the neighbouring two-row column masses)
over the whole column, gated off above ~6 cells of depth (real EOS
hydrostatics take over) and below ~a monolayer (films do not self-spread).
Consumers of the mark: rest brake and quiet tail release entirely (G2P,
max() guards the sentinel), lateral reach capped at REACH_FLOOR (now the
OPEN-water cap, 0.15, not a blend endpoint; hosts push the shipped v26.63
FLOOR_REACH ramp again), lip-grade slick friction. Measured: the ledge
wedge drains 23.5 percent in 30 s and clears in about a minute; a walled
control basin decays 7.3-2.6 px/s in 20 s (baseline 3.6); smallpool,
twopools (0.9x), pour (front 182 px), fizz, simmer (no cliff), wave (12 px
radius) all hold; the guards dam-break front now runs 575-690 instead of
arresting at 574 (same disease, same cure). Boot self-tests byte-exact
(everything gated behind flag 56, zero during the stages).

**v26.65: WATER IS CONSERVED (orphan evaporation removed).** Owner rule:
zero particles may disappear. The v24.158/175 evaporation (isolated slow
strays soaked away immediately, fast ones past an 8-tick dwell; the
dwell array and the gm `water.ORPHAN_DWELL` lever are deleted) treated a
GLOBAL-calm artifact: any activity anywhere held the rest brake off a
wedged stray, so strays jittered forever as fat discs. The v26.63
per-cell calm field brakes a stray by its OWN cell's stillness, so lone
beads now rest, sleep, persist, and render through the droplet pass at
nominal size. The orphan pass (both hosts) is wake-only now: the v24.153
hang test for every sleeper, isolated ones included; a sleeping particle
with no particles and no solid below is woken so sheets peel from their
edges and strays fall and bead out instead of fossilizing mid-air.
Intended removals stay: pond streaming drain plus stray-surface janitor
(both off-camera by construction), oil intake suction, boot pre-settle
trims, and the NaN-coordinate backstop. Measured: violent splash scene
conserved 512/512 across 40 s (zero decreasing samples; a same-scene
spawn-shortfall red herring traced to spawnWaterJet's solid-tile skip);
three stranded beads persist at v 0.03 and render seated on the floor;
smallpool decay unchanged.

**v26.66: DBG_PARTICLES overlay draws every particle (degradation report).**
Owner: the particle-dot view "degrades" over 1-2 hours (patchwork, blue
holes, faint striping). Instrumented 14-minute run of the falls scene:
count, aeration, mean speed, and JS heap are all FLAT (the sim does not
drift), but two overlay behaviours aged the picture and one real
positional effect remains. (1) Frozen particles were CLIPPED from the
dot pass, so freeze/thaw geography read as growing dotless blue holes;
the overlay now draws ALL particles (sleeping dimmed 0.8, frozen 0.5),
which also matches its stated purpose of proving particles exist.
(2) Dot colour hashes the particle INDEX, and pre-v26.65 evaporation
swap-removes constantly reassigned indices, recolouring dots; the
conservation change already removed that churn. (3) The faint stripes
are REAL annealing: the measured lattice-order metric climbs 0.25 to
0.34 in 14 minutes (random pack is about 0.25) because the pool
micro-moves at ~0.85 px/s forever under a dripper and slowly settles
into the regular rest packing. That is the physics of a packed particle
bed, it is invisible with the dot overlay off, and it stops wherever
the body truly freezes.

**v26.67: OPTIMIZATION + CLEANUP PASS (owner: "water is perfect, now
optimize").** Measured baseline first (headless, settled tank): GPU
frame ~3.3 ms at 10k particles, ~7.4 ms at 40k (the 120 fps edge),
~16 ms at 90k; the whole calm-field machinery measured ~1.25 ms at 90k.
Changes, all behavior-preserving and re-verified by the full probe
battery: (1) the v26.61 temporal pressure filter, a measured dead end
that shipped permanently disabled, is DELETED end to end (kernel code,
the 16.8 MB prevDV buffer that was still read and written for every
active cell every substep, SimParams lane 46, the gm lever, and both
hosts' pushes); the pass it lived in survives as the cell-state pass
(the calm field) with three fewer bindings. The dead-end LESSON stays
in the v26.61 chapter: temporal tampering with the pressure impulse
de-tunes the EOS in both directions, do not re-arm. (2) Confinement
gate walks cut: the shallow-water drive's 10-cell bed walk is
pre-gated by the cell's own mark (the climb marks driven columns
within substeps, so an unmarked cell cannot be driven and the walk no
longer runs for every water cell to decide "no"); rowOpen's cap drops
16 to 8 (gradient contagion carries openness the long way, the walk
only needs to see NEARBY air) and skips the above-row load when the
contact row alone proves water. (3) Readback economy: a
readbackApplyGen counter on the engine lets hosts skip re-bucketing
identical mirrors (the toy's buildWaterCells over up to 100k
particles ran every frame; it now runs only when a new readback
lands), and the toy's desktop readback cadence goes 2 to 3 (the game
already ran 6). Comment archaeology in the confinement-gate shaders
compressed to pointers at this file.

**v26.14 guest-union contract (read before touching boundary ordering or guest
collision):** guest array order is bookkeeping, never physics. The standalone
host keeps each selected slime in a stable one-of-eight slot while wet-cell
rankings fluctuate, preserving holes as inactive GameParams entries. The banya
registry already follows stable `bathGuests` order.

At the grid boundary, all rings containing a cell are collected before writing
velocity. If a nearest face is hidden inside a touching neighbour, the kernel
selects the closest face on the combined exterior and writes exactly one
boundary condition. At particle collision, the same containment and geometric
tie-break choose one terrain-clear projection to that combined exterior. Never
restore a per-guest assignment or sequential projection loop. In an overlap,
the last slot would win again and a harmless ranking change could alternate
between two different cavities.

The common path stays cheap: a point whose nearest face already exits the union
uses the single-face fast path. The full edge search runs only where outlines
actually overlap or terrain blocks the nearest exit. `guestExitClear` still
sweeps the particle ring across the complete correction, so union projection
cannot cross a wall.

Regression: boot logs must report `LiquidWGPU guest union: OK, 6 slot
permutations agree.` This CPU reference projects one point through three
intersecting 20-gons under all six array permutations and gates GPU init on an
identical result outside every ring. For a live repro, load
`water-smoke-slime.html?guestoverlap=1`, open the spa scene, and watch the three
touching slimes for at least 20 seconds. Their cavities may move with the bodies
and incoming water, but must not fill and snap back periodically. Stage 4, 5,
and 6 boot tests must remain `OK` and WebGPU must reach Stage 8 live.

## 2.10 Stability — the giant-particle / runaway fix (v24.169-186) ✓ SOLVED

The months-long water saga ("popcorn", "infinite energetic mass", "giant
particles that never shrink and bounce off the ground forever") all traced to
ONE root: the clamped weakly-compressible EOS (`pressure = max(0, (density/rest
- 1)·stiff)`) is a limit-cycle oscillator far from rest — it only pushes when
OVER-packed, never pulls when under-packed. Under hard stress (jetting water at
terrain, deep hydrostatic columns) particles collapse into over-dense knots the
EOS turns into a self-sustaining bounce engine. **Velocity damping / viscosity
only MASK this** (slow the symptom, never remove the source). This layered fix
removes the source. Do NOT reach for more damping to fix a runaway — that path
was exhausted across ~15 versions.

| Lever | Now | Effect |
|---|---|---|
| `LIQUID_RAW` | `0` | v24.169 — run saharan's model: the RAW branch at the top of `liquidStateTick` forces damp/motion=1, visc=0, no sleep/freeze/brake, calm pinned 0. **v25.32 — DEFAULT OFF (the owner's shallow-popcorn call): raw's permanent limit-cycle simmer + periodic 30-100 px/s bursts read as endless boil on 1-2 tile water ("when only 1 tile deep, it should be calm"). The v24.145 state machine (live -> settling -> settled) is back: lively water keeps near-raw feel (DAMP_LIVE/MOTION_LIVE/VISC_LIVE floors), quiet water grinds still (measured: 1-tile pond settles ~13 s from boot to mean 1.2-2.2 px/s and holds; a bombed pond returns to settled ~10 s after the last blast; pondtest=4 permanent stim stays bounded 60 s at 120 fps; the drain leg never congeals mid-flow). Rare brief wake-blips (~3 per 47 s, snuffed <2.5 s by the settled brake) remain — the freeze latch (awake ≤2%) is unreachable at ~8-11k awake, so full whole-body freeze never engages; relax the converged latch if the blips still read as pops. Raw remains one flip away: gm water.RAW / ?wdbg=RAW:1 (the lever setter now also clears the kernel no-sleep bit on a live 1->0 flip). v25.39: the owner then vetoed the fully-settled look too — the calm ramp now parks at `LIQUID_CALM_MAX` (0.5, §2.8), so rest = the mid-settle shimmer and the freeze latch is structurally disarmed unless CALM_MAX is dialed back to 1** |
| `LIQUID_SUBSTEP_DT` `edit²` | `1/120` | v24.169 — was 1/240. Matched to saharan's cadence; 1/240 corrected pressure 2x as often against an over-strong gravity = the over-correction limit cycle |
| `LIQUID_GRAVITY` | `250` | v24.169 — was 1000 (~4x saharan). THE POPCORN FIX (with SUBSTEP_DT). gm-LIVE |
| `LIQUID_TIMESCALE` `edit²` | `1.38366702` | v25.29 introduced the stable material clock rather than raising gravity back into the over-driven EOS regime. v26.53.1 retains the requested 42 percent `fluid` landing rate: `1.55 * (1 - 0.55 * 0.58^3)`. Per-substep v26.53 physics and splash trajectories remain bit-identical; the trajectory simply plays about 11 percent more gently than the historical 1.55 default. Wall-clock effective gravity is about 479 px/s², and awake water averages about 2.77 substeps per 60 Hz frame rather than 3.10. Slow frames take every step their time needs, up to 0.15 s (owner rule, v29.12.0). gm `water.TIMESCALE` (live, resets the bank); boot A/B `?wdbg=TIMESCALE:1.55` restores the historical rate |
| `LIQUID_DENS_CAP` `edit²` | `6·LIQUID_DENSITY` (=24) | **v24.182** — clamp the density the pressure pass sees. A jet-formed knot blew to ~100x rest (dn 406 on the owner's overlay), which the EOS turned into a ~2000 impulse = the bounce engine. Normal water never exceeds ~4x, so the cap is invisible to real water but bounds the knot. Lockstep all 4 density-gather sites (CPU 070, WGSL pressure, both `fr()` refs) |
| `LIQUID_DECLUMP_ON` | `1` | **v24.185 — ANTI-CLUMP min-separation, the keystone.** The cap bounds the impulse; this stops the over-packing from PERSISTING. A per-substep PBD/FleX positional pass (`WGSL_DECLUMP`, run after buildGrid) gated to over-dense particles only (`LIQUID_DECLUMP_OVERDENSE` 1.6·rest = 6.4), pushing any neighbour closer than `LIQUID_DECLUMP_DMIN` (1.1px ≈ rest spacing) apart by `LIQUID_DECLUMP_STRENGTH` (0.4/substep). Dormant on a calm pond (floor ~6.2 < trigger). gm `water.DECLUMP` (1/0). GPU-only; CPU fallback keeps old behaviour |
| (v24.186 terrain clamp) | — | The declump push is clamped per-axis at the LEADING EDGE against the same terrain mask the collide kernel uses (`paramsBuf` already carries the terrain rect; `terrainMask` = declump binding 7), so a wall-packed knot spreads ALONG/away from the wall but never bleeds INTO solid dirt. RULE: any positional pass that moves particles MUST be terrain-aware (neighbour-only repulsion against a wall always points into it) |
| `LIQUID_MAX_VEL` | `600` | v24.173 — hard per-particle speed cap / CFL backstop (0 = off). gm `water.MAX_VEL` |
| `LIQUID_PRESSURE_MAX_DV` `edit²` | `10` | **v25.41 — THE SHALLOW-POPCORN ROOT FIX.** The pressure scatter is a per-step (dt=1) impulse, so ONE substep can kick a grid cell 50-200 px/s off a single-frame density blip (grid aliasing) — that one-substep spike IS the at-rest pop on 1-tile water. This caps the per-substep velocity change a cell may receive from pressure (px/s). Rest corrections (~2 px/s vs gravity) never touch it; sustained splash gradients re-earn the cap every substep (10 x 120+/s of correction), so geysers survive. Unconditionally stabilizing (only removes energy). Measured at rest with the calm machinery fully OFF: fast count 0 (old physics: 3-56 popping constantly), mean 1.5 px/s, bombs/drains/permanent-stim all intact at 120 fps. Raise toward 20-40 for wilder blast ejecta; 0 = the old unbounded impulse. gm `water.PRESSURE_MAX_DV` |
| `LIQUID_AIR_DRAG` `edit²` | `0.993` | v25.41 — per-substep velocity keep-factor for SEPARATED water (densityRatio < 0.55, full by 0.35): droplets decelerate in air instead of flying ballistic (the sim had zero air resistance). 1 = off. gm `water.AIR_DRAG` |
| `LIQUID_COHESION` `edit²` | `0` | v25.41 — detachment surface tension, **EXPERIMENTAL, KEEP 0**: both a flat negative-pressure floor and a dn<0.7-gated pull were measured EXPLOSIVE (the skin is permanently under-dense; any sustained attraction there pumps the surface limit cycle to the 600 px/s cap in seconds). The gated code remains for supervised A/B. gm `water.COHESION` |
| `LIQUID_BURST_DAMP` | `0.985` | v24.173 — speed-gated damping: bleeds energy ONLY from FAST water (gate `LIQUID_BURST_GATE_LO/HI` 100→300 px/s), resting water untouched. A SAFEGUARD, not the fix |
| `LIQUID_RAW_VISC` | `0` | v24.183 — optional grid viscosity in the RAW branch. **Leave at 0: >~0.2 destabilizes (dn goes negative). Anti-clump is the fix, not viscosity** |

**v26.118 compression cost and recovery:** the anti-clump walk now samples
at most 128 neighbours per bucket, weighted by the represented count and
spread across the whole bucket. Smaller buckets retain the full walk. This
bounds the work per particle when jets pack thousands into a tiny area;
the pressure solve, separation strength and terrain clamp retain their
values. Exact coincident pairs also receive opposite, stable separation
directions. The old zero-distance skip let a compressed stack gather the
same velocity indefinitely. A one-bucket overlap check below the density
gate also releases the small stacks left as the larger knot decompresses.
Non-coincident particles below that gate are never moved by this pass.

Regression: `node tools/perf/liquid-compression.cjs` compares the shipped
v26.115 solver with the current one on real WebGPU. It covers 18,000-particle
squeezes, initial burst speed and spread, ordinary water motion, a 20-second
two-nozzle hold and 10-second release, terrain containment, conservation,
1,024 exactly coincident particles, a stretched sheet and an isolated bead.
On the development GPU the extreme squeeze's median separation time fell
from about 9.5 ms to 2.4 ms. These are GPU pass timings, not a promise of
whole-game FPS. The ordinary-water motion and initial release checks pass;
all 6,000 particles in the held-water test survive and recover.

**The keystones are `DENS_CAP` + `DECLUMP` (+ the v24.186 terrain clamp).** RAW /
SUBSTEP / GRAVITY set the calm liveliness baseline; MAX_VEL / BURST_DAMP are
bounded safeguards. The harness CANNOT reproduce the dug-cavern runaway (every
pond is a dense body below the 6.4 declump trigger), so efficacy is owner-
verified via the dev `X` water overlay (the `dn MAX` and `v: mean` lines). To
A/B the fix live: `water.DECLUMP` 1/0, or boot `?wdbg=DECLUMP:0`.

## 2.11 Slime dissolve (v25.53) · tier `live` (the `jello` gm group)

Enough nearby water turns a slime INTO water (the owner's design; the
v25.50-52 collision/coupling generations — buoyancy, tile masks, seep valves,
expulsion — are fully reverted, history in git). Per active body, mirror
particles sitting in DENSE 16-px bins (>= `JELLO_DISSOLVE_DENSE` 80 — a
ground film or stray droplet measures 20-60 and never counts) within
`JELLO_DISSOLVE_R` of the bbox are summed; a sustained count
(`JELLO_DISSOLVE_DWELL` 0.35 s) starts the melt. Transition (v25.55, the
owner's third and final call — the v25.53/54 bottom-up bursts are gone):
~0.7 s colour telegraph (hue eases to water-teal, body keeps jiggling,
NOTHING pushes the water — every wake variant, even blast-45, read as an
explosion), then the POOF: the whole body converts in ONE frame, water
spawning across every lattice point so it fills the slime's exact live
silhouette, and then it simply falls as water. DENSITY-SCALED release is
the one physics guard kept from the burst era: the body interpenetrates
the pond, and releasing the full `JELLO_DISSOLVE_PPP` 62 where water
already stands doubled local density and the pressure solver blew the pond
apart — a pond-interior point releases ~15%, a dry edge the full count, so
a dry-shape spawn sits at rest density (equilibrium, no push).
`liquidWakeForDig` un-sleeps the receiving pond (zero velocity injected);
a few gel droplets are the only flourish. One body converts at a time;
spawn is clamped against `LIQUID_MAX_PARTICLES`. Dev probe `window.__jelloWater()` (per-body
near/dwell/melting + dissolved total). Headless suite: `dissolve-test.mjs`
(session scratchpad — pond dissolve both engine paths, lever A/B persists,
dry-land no-trigger REST-OR-QUIET; rebuild from this list if lost; NOTE dev
worlds boot with test-pen bodies, assert against the pre-drop baseline).

| Lever | Now | Range | Effect |
|---|---|---|---|
| `JELLO_DISSOLVE` | `1` | 0/1 | Master: slimes melt into a nearby body of water. 0 = slimes and water ignore each other |
| `JELLO_DISSOLVE_R` | `40` | 16–128 | px beyond the body bbox counted as "near" |
| `JELLO_DISSOLVE_N` | `500` | 100–3000 | Dense-bin particles within range required to trigger (films/sprays never count toward it) |

**v26.69 scope change:** NPC bodies (`b.npc`, set only while the slime-NPC
brains are enabled; they SHIP OFF since v26.73) skip the dissolve entirely, same skip as the banya's `b.guest`
customers: creatures swim, they do not melt. The system and its levers stay
live for any body without a brain (dev-pen fixtures, `__jello.spawn` blobs).

## 2.12 Slime NPCs (v26.69) · tier `live` (the `slime` gm group)

The wild-slime brain in `js/sluice/345-slime-npc.js` (states, seams, and the
water-sensing recipe are documented in the jello gotcha in AGENTS.md). All
levers are live; temperament (hue-seeded, per body) scales cadence and soak
lengths around these bases.

| Lever | Now | Range | Effect |
|---|---|---|---|
| `NPC` | `0` | 0/1 | Master (SHIPS OFF since v26.73, owner call): wild slimes think, wander, swim. Flipping to 0 sweeps intents/buoys/guest lanes once; `?npc=1` enables per boot |
| `HOP_VY` | `330` | 100–600 | Hop impulse, solver px/s (real = × `JELLO_TIMESCALE`). Obstacle hops ×1.35, startle ×1.25 |
| `HOP_VX` | `130` | 40–320 | Air-steer servo target while mid-hop, solver px/s |
| `HOP_CD` | `1.15` | 0.3–3 | Seconds between wander hops (playful slimes shave up to 0.45 s) |
| `SOAK_MIN` | `9` | 2–60 | Shortest deliberate soak, seconds (a stumble-in while the swim cooldown runs is a ~2-4 s token dip) |
| `SOAK_MAX` | `26` | 4–120 | Longest deliberate soak (most playful temperament) |
| `SPLASH_T` | `5.5` | 1–20 | Seconds per splashing-around bout before it settles into a float |
| `RELAX_T` | `11` | 2–40 | Seconds per relaxed float before it splashes again or paddles out |
| `BUOY_LIFT` | `1.75` | 1–3 | Relaxed-float `bathBuoy` lift (splash rides deeper at a fixed 1.35) |
| `WET_MIN` | `12` | 2–60 | Mirror particles inside the bbox that count as "in water" |

---

# 3 · RESOLUTION · tier `edit`

The 8 documented levers live in the `Resolution config` block (grep
`/* ---- Resolution config`). The pipeline: `nativeDPR` → capped by
`RES_PIXEL_BUDGET` → ×`RENDER_SCALE_*` = `dpr` → backing-store size.

| Lever | Now | Range | Effect / cost |
|---|---|---|---|
| `RES_PIXEL_BUDGET` | `3,000,000` | 1.0M–6M | Hard cap on main-canvas pixels/frame. ↑ = globally sharper. Perf: proportional |
| `RENDER_SCALE_DESKTOP` | `1.0` | 0.75–1.25 | Global dpr multiplier, desktop. <1 softens the whole frame. Perf: ~quadratic |
| `RENDER_SCALE_MOBILE` | `0.55` | 0.4–0.85 | Same, mobile (deliberately aggressive) |
| `TERRAIN_RES_FACTOR` | `0.62` | 0.5–1.0 | Terrain chunk bitmaps bake at this fraction of `ws`. Softens **blocks only**. (v13.18 tried 1.0 → −19fps; reverted) |
| `TERRAIN_CHUNK_RENDER_SCALE_MIN` | `1.5` | 1.0–2.0 | Floor on auto chunk scale |
| `TERRAIN_CHUNK_RENDER_SCALE_MAX` | `3` | 2–4 | Ceiling — caps how sharp zoomed-in terrain gets |
| `SMOKE_RENDER_SCALE_DESKTOP` | `0.6` | 0.4–1.0 | Smoke canvas fraction (see §1.2) |
| `SMOKE_RENDER_SCALE_MOBILE` | `0.7` | 0.4–1.0 | Same, mobile |

**5 more resolution levers outside that block:**
| Lever | Where | Now | Range | Effect |
|---|---|---|---|---|
| `SKY_GL_RES_SCALE` | `RENDER: Night sky` | `0.5` | 0.25–1.0 | The atmosphere (WebGPU, or its WebGL fallback) renders at this fraction then upscales. Perf: ~quadratic |
| `PRIMARY_STEPS` | sky fragment shader | `24` | 12–48 | Atmospheric raymarch primary steps. Perf |
| `LIGHT_STEPS` | sky fragment shader | `4` | 2–8 | Light-march steps per primary step. Perf |
| `nightSkyPixUnit()` floor | `RENDER: Night sky` | `2` | 1–4 | Min world-px size of stars (chunkier pixel-art sky) |
| `TERRAIN_CHUNK_TILES` | Game State | `4` | 3–8 | Tiles per terrain cache chunk (rebuild granularity) |

---

# 4 · TERRAIN · tier `edit`

| Lever | Where | Now | Effect |
|---|---|---|---|
| `TILE_MATERIALS` | `RENDER: Terrain materials` | palette table | **Master palette** — all dirt/stone/ore colour ramps |
| `USE_TILE_ATLAS` | `TILE DETAIL ATLAS` | `false` | Pre-render tile clod detail to an atlas vs live. Perf |
| `TILE_ATLAS_VARIANTS` | `TILE DETAIL ATLAS` | `16` | Distinct tile-detail variants (atlas on) |
| `TILE_ATLAS_SCALE` | `TILE DETAIL ATLAS` | `2` | Atlas supersampling. Perf |
| `USE_EARLY_ORE_ATLAS` | `TILE DETAIL ATLAS` | `true` | Pre-render early ore tiles to an atlas. Perf |
| `EARLY_ORE_ATLAS_VARIANTS` | `TILE DETAIL ATLAS` | `96` | Ore-tile variant count |
| `EARLY_ORE_ATLAS_SCALE` | `TILE DETAIL ATLAS` | `2` | Ore atlas supersampling. Perf |
| `TERRAIN_CHUNK_CACHE_LIMIT` | Game State | `180` | Max cached chunk bitmaps (LRU). Perf/memory |
| `TERRAIN_CHUNK_REBUILDS_PER_FRAME` | Game State | `1` | Chunk rebuilds/frame (smoothness vs pop-in). Perf |
| `TERRAIN_CHUNK_PAD` | Game State | `10` | Chunk bitmap bleed padding (seam prevention) |
| `BIOME_WALL_TILE_PX` | `Underground biome wall patterns` | `64` | Wall pattern source-canvas size (world px) |
| `BIOME_WALL_PARALLAX_X` | `Underground biome wall patterns` | `0.55` | Wall slides at 55% camera-X speed |
| `BIOME_WALL_PARALLAX_Y` | `Underground biome wall patterns` | `0.70` | Wall slides at 70% camera-Y speed |
| Wall speck counts | `buildSubtleWallPattern` | ~15 mortar + ~6 accent | Wall-noise speck density per biome |

---

# 5 · BACKGROUND · tier `edit`

## 5.1 Night sky · grep `RENDER: Night sky`
| Lever | Now | Effect |
|---|---|---|
| `NIGHT_SKY.intensity` (gm `sky.NIGHT_DIM`) | `0.6` | **Master dimmer** over the whole baked star+nebula layer AND the twinklers (0–1, 1 = pre-v25.34 strong look). The one knob to chill the night sky |
| `NIGHT_SKY.twinkle` (gm `sky.TWINKLE`) | `0.30` | Twinkle pulse DEPTH (was 0.45); lower = gentler breath, less eye-catching motion |
| Star tier 1 density | `(cols*rows)/28 ×0.30` | Dim background star count |
| Star tier 2 density | `(cols*rows)/220` | Medium star count |
| Star tier 3 density | `max(8,(cols*rows)/1800)` | Bright large-core star count |
| Twinkler count `n` | `50` | Animated twinkling stars/frame. Perf |
| Twinkler rate | `0.4–1.8 Hz` | Twinkle pulse frequency range |
| Twinkler baseA | `0.40–0.85` | Twinkler base-alpha range (before the master dimmer) |
| Nebula band density | formula | Faint nebula pixel-scatter density |
| Nebula band geometry | cx0.55w cy0.34h len1.05w thk0.18h ang-0.22 | Nebula position/size/tilt |
| 4×4 Bayer dither LUT | `nightSkyDitherLUT` | Sky-gradient banding hardness |

## 5.2 Mountains · grep `RENDER: Parallax mountain layers`
| Lever | Now | Effect |
|---|---|---|
| Layer count | `3` (FAR/MID/NEAR) | Number of parallax mountain layers |
| FAR layer config | parallax0.78 step96 h50-95 aerial0.55 | Far ridge silhouette/density/depth |
| MID layer config | parallax0.50 step150 h80-130 snow95 lights | Main ridge + snow + outpost lights |
| NEAR layer config | parallax0.22 step105 h48-80 snow65 rim1 | Nearest dark ridge + rim |
| Per-peak tilt | `±0.7` | Fault-block tilt amount |
| Sub-peak variance | `0.60–0.92` | Twin-peak vs shoulder variation |
| `MTN_CACHE_MARGIN` | `4` | Peaks cached each side of viewport. Perf |
| `MTN_TIME_BUCKETS` | `600` | Day/night quantization — strip-rebuild frequency. Perf |

## 5.3 Sky / atmosphere / day-night · grep `SUN`, `DAY_CYCLE_SECONDS`
| Lever | Now | Range | Effect |
|---|---|---|---|
| `DAY_CYCLE_SECONDS` | `480` | 120–900 | Full day/night cycle length (8 min) |
| `timeOfDay` start | `0.75 − 60/cycle` | 0–1 | Initial time of day (~60s before dusk) |
| `SUN.fovY_deg` | `88` | 60–110 | Sky-shader vertical FOV |
| `SUN.pitch_deg` | `16` | 0–40 | Camera pitch into the sky dome |
| `SUN.altitude_deg` | `48` | 20–80 | Sun-arc max altitude |
| `SUN.azimuth_deg` | `46` | 0–90 | Sun-arc azimuth swing |
| `SUN.intensity` | `26.5` | 10–40 | Sun brightness in the scattering math |
| `SUN.discSize` | `0.05` | 0.02–0.12 | Sun disc angular size |
| `SUN.mieG` | `0.758` | 0.6–0.9 | Mie phase asymmetry (corona tightness) |
| `SUN.paused` | `false` | bool | Freeze the day/night cycle |
| `SKY_BIOME_SURFACE_CEIL_ALT` | `1000` | 500–2000 | Altitude where surface→space sky blend starts |
| `SKY_BIOME_SPACE_FLOOR_ALT` | `3800` | 2500–6000 | Altitude fully into the deep-space palette |
| `SKY` palette | hex block | — | **Master palette** — sky stops, star tiers, nebula |
| `BG` palette | hex block | — | **Master palette** — mountain fills/rims/snow, biome bg + wall |
| `moonPhase` step | `1/8 per day` | — | Moon-phase progression |

## 5.4 Weather — clouds / precip / storms · grep `weatherTune` · tier `live` (the `weather` gm group)
Clouds + rain/snow + lightning (`js/sluice/155-weather.js`). A mood machine drives coverage, precipitation and wind; these are the appearance controls. The September 2026 cloud rebuild uses continuous depth fields, diffuse shading and a sparse bank composition. `CLOUD_CLASSES`, `CLOUD_VARIANTS`, `CLOUD_ROWS` and `VEIL_*` are source settings. A worker prepares the next pose for each visible cloud. The moving light and opacity blend independently of the current sky palette. Brightness and contrast controls respond even when the sun is paused. Dev **N** cycles moods. `PERF_DISABLE_WEATHER`, PERF ISO "no weather" and `weather.enabled` gate the system. See BACKGROUND_STYLE section 15. Screenshot boot controls: `?wmood=N` (0 clear to 5 storm), `?tod=` and `?alt=`.

**One-click presets (L panel).** The `L` panel's PRESETS section has two weather button groups (defined in `380-gm-presets-boot.js`): **`weather`** flips the sky TYPE (clear / fair / cloudy / overcast / rainfall / snowfall / thunderstorm / blizzard / dynamic) by setting `weather.MOOD` (+ precip), leaving the look dials alone; **`clouds`** are full cloud-LOOK swaps (puffy cumulus, wispy cirrus, dramatic sunset, moody overcast, soft & dreamy, fast front, golden hour, plus `cloud defaults` to reset). Pick a TYPE for cover, then a LOOK, then fine-tune the dials. All also reachable from the console via `gm.preset('name')` / `gm.presetList('weather'|'clouds')`.
| Lever | Now | Range | Effect |
|---|---|---|---|
| `weather.enabled` | `1` | 0/1 | Master on/off |
| `weather.MOOD` | `-1` | -1..5 | -1 auto; 0–5 lock clear/fair/cloudy/overcast/precip/storm |
| `weather.driftScale` | `1` | 0–4 | Cloud travel multiplier. Drift follows the prevailing wind with a 4.6 second time constant. |
| `weather.baseDrift` | `6` | 0–40 | px/s gentle cloud drift in dead calm |
| `weather.layerAlpha` | `1` | 0–1.5 | Global cloud opacity |
| `weather.highlight` | `1` | 0–2 | Sunlit cloud-face brightness |
| `weather.shadow` | `1` | 0–2 | Cloud-base brightness (lower = moodier) |
| `weather.contrast` | `1` | 0.2–2.5 | Cloud internal contrast |
| `weather.rimGlow` | `1` | 0–3 | Crown transmission and local scattering around the sun and moon. Changes queue new lighting maps. |
| `weather.softness` | `1` | 0.2–3 | Cloud-edge feather / puff hardness (baked; a move re-bakes like rimGlow) |
| `weather.morphSpeed` | `0.075` | 0–1 | Rate of billow growth, wind shear and evaporation. Zero holds the current shapes while they drift. |
| `weather.veil` | `1` | 0–1.5 | Overcast/storm stratus-sheet strength (eases in above ~0.7 coverage; fades out on a high climb) |
| `weather.deckDensity` | `1` | 0–1.5 | Cloud-instance density across every lane (deck-era NAME kept for preset compat) |
| `weather.deckAltScale` | `1` | 0.6–2.4 | Multiplies every lane altitude — the whole field rides higher / lower |
| `weather.deckThin` | `0.5` | 0–1.2 | High-lane alpha fade toward space (0 = solid to the top of the stack) |
| `weather.precipRate` | `1` | 0–3 | Precip particle-count multiplier |
| `weather.precipSpeed` | `1` | 0.2–3 | Precip fall-speed multiplier |
| `weather.precipMode` | `0` | 0/1/2 | 0 auto (snow in cold spawn biome) / 1 rain / 2 snow |
| `weather.lightning` | `1` | 0/1 | Storms throw full-screen lightning flashes |

## 5.5 Horizon atmosphere — haze veil + horizon limb · grep `HORIZON LIMB` · tier `live` (the `haze` gm group)
The ascent horizon treatment (`js/sluice/158-horizon-atmos.js`, BACKGROUND_STYLE §16). Two systems share the `haze` gm group: the original aerial-perspective **veil** (`haze.*`, parked OFF since v24.53 because it fogged the whole visible ground) and the **horizon limb** (`limb.*`, ON). The limb continues the sky's below-line slice during ascent. It draws immediately after the sky, before mountains, the recessed bank, terrain, and entities. Those layers occlude it normally; the former post-world placement painted a straight stripe across the irregular bank skyline. The slice starts opaque and fades downward as its band height grows. The sky shader's separate horizon edge was fixed with a spherical primary ray in v24.138. Boot levers for screenshot harnesses: `?tod=0.755` freezes the sunset and `?alt=N` spawns the rig N world pixels above the surface. Pair with `?nosave=1`.
| Lever | Now | Range | Effect |
|---|---|---|---|
| `limb.enabled` | `1` | 0/1 | Master on/off for the limb composite |
| `limb.startPad` | `0.03` | -0.2–0.4 | Activation pad below the resting framing (frac of screen h) |
| `limb.fullAt` | `0.85` | 0.5–1.05 | Surface-line screen fraction where the band reaches full height |
| `limb.band` | `0.13` | 0–0.35 | Max band height (frac of screen h) |
| `limb.shapePos` | `0.42` | 0.05–0.95 | Downward-fade mid-stop position within the band |
| `limb.shapeA` | `0.42` | 0–1 | Limb alpha remaining at the mid-stop (falloff shape) |
| `haze.enabled` | `0` | 0/1 | The parked v24.45 whole-ground veil (kept for preview/A-B only) |

## 5.6 Surface trees · grep `SURFACE TREES` · tier `live` (the `trees` gm group)

Bush art was loosened in v26.93 after the rounded v26.91 forms felt too bulky.
Four bush forms (low spreading, compact, flowering, upright) grow from
crooked woody forks with small, tapered leaf sprays and open gaps. Leaves use
the existing three greens, sparse highlights and green upper edges; dark
outlines belong to the undersides. The branching remains visible through the
canopy. Only the flowering variant has one tiny warm-white blossom
(`TREES_FLOWER_PETAL`, `#eee9d7`), with a birch-pale lower petal and muted gold
centre. The grove picker mixes it with the three plain forms. Placement,
sway, leaf shedding and removal keep their existing paths.

The September 2026 tree pass extends that leaf-spray vocabulary to spruce and
birch. Spruces have staggered woody boughs and uneven needle fans. Birches have
crooked pale trunks, exposed forks and smaller overlapping leaf groups. All
three living species use upper-left highlights, darker lower-right edges and
the existing flora/wood palette to sit beside the station's pixel art. Sprites
remain cached; silhouette detail adds no per-frame painting.

The woodland keeps 0.68 density and open gaps between trunks. Sway and leaf
shedding are quiet, with sparse bright foliage facets. The October 2026 variety
pass bakes 20 spruces, 16 birches, eight bushes and four snags. Living trees
range from about 50 to 172 world px tall before sprite padding. Height and
branch form are picked independently, so short young trees share groves with
tall mature crowns. Spruces vary in width, trunk bend, bough count, missing
branches and fan spacing; birches vary their forks, crown depth and leaf groups.
The existing flora palette and cached drawing remain unchanged.

The two shortest bands use separate juvenile builders. Young spruces retain
low branches with rising needle shoots, varied branch counts and uneven gaps.
Birch saplings have thin warm stems, optional low forks and small leaf pairs
along their side shoots; the older juvenile band adds a pale lower stem.
Needle and leaf clusters stay a few world pixels across. Mature spruces add
closely spaced boughs and fine hanging branchlets through a continuous crown.
Mature birches divide into more woody limbs with small leafy side shoots and
exposed pale forks. Taller trees gain branches and foliage groups while their
individual clusters stay small; canopy width grows more slowly than height.

`166-render-surface-boulders.js` adds sparse cached stones in clearings. Eight
angular profile families vary their dimensions, crown, shoulders and facets
by world column, about 24 to 54 world px wide and 11 to 30 px tall. A compressed
slice of the station's stone ramp keeps the face, flank and upper-left light
close in value. Short paired bedding seams, thin stepped fracture ledges,
connected mineral-grain clusters, narrow cleft lips and shallow crown and
shoulder chips add detail within that ramp. Occasional muted moss stays near
the roots. Each column's sprite is baked once and reused on rebuild. Boulders are scenery behind the rig, with
no collision. They avoid trees, ponds and the station compound. Excavating
any tile beneath a boulder starts a quiet 1.05-second collapse: a 0.16-second
lean toward the gap, then three cached stone fragments, four small chips and
three faint dust motes. Remaining soil occludes the falling pieces. The motion
pauses with the game and finishes offscreen without replaying on return.
Loading derives removed stones from the terrain, without extra save data.

Pixel-art flora across the whole wide surface (`js/sluice/165-render-trees.js`, v24.133): spruce/birch/bush groves in the towns, scorched snags in the No Man's Zones, nothing on oceans, ponds, or station compounds. DERIVED from the world grid, never saved: a tree stands where its ground tile at `(SKY_ROWS, c)` is still solid, so felling one (dig that tile out: tip-over, then a leaf + chip burst at ~77 degrees) persists through save/load for free. Sprites are baked once at world-px (BLD wood + the mandatory outline ring + 3 locked flora greens `#2e4420`/`#4a6631`/`#8f9c52` + birch bark `#d4c89f`; keep canopy greens under the grass speck `#9bb963`). Rig gusts are SPEED-GATED (an idle hover does nothing, the same discipline as the water player-coupling); the jet downwash shivers canopies it hovers over; a sonic boom whips every visible tree. Spruce/birch canopies hold perched birds that launch into the 205-birds boids (ambient timer, hard gust passes, and falls). Headless work: `?treeshot=COL` parks the rig at a surface column, `?treefell=COL` fells the nearest tree through the real dig path 1s in, the `[trees]` dev boot probe logs counts + the densest grove column, and `window.__trees` exposes rebuild/count/info/shoot. Pair with `?nopause=1` (020): it disables the focus auto-pause + boot pause, which otherwise freeze any headless/unfocused run a moment after boot. Gotcha: headless Chrome `--screenshot` of sluice.html directly captures a blank canvas; screenshot a same-origin wrapper page that iframes the game instead.

| Lever | Now | Range | Effect |
|---|---|---|---|
| `trees.enabled` | `1` | 0/1 | Master on/off (update + draw) |
| `trees.density` | `0.68` | 0-3 | Spawn multiplier; applies on the next rebuild (`window.__trees.rebuild()`) |
| `trees.swayAmp` | `0.75` | 0-4 | Ambient sway amplitude |
| `trees.windCouple` | `1.0` | 0-3 | How hard `surfaceWind` leans the canopies |
| `trees.gustR` | `96` | 20-240 | Rig flyby gust radius around a canopy, px |
| `trees.gustGain` | `1.0` | 0-4 | Flyby shove strength (gated above ~46 px/s rig speed) |
| `trees.leafRate` | `0.65` | 0-4 | Leaf/chip shed master (0 = no particles) |
| `trees.birdPeriod` | `11` | 2-60 | Mean seconds between ambient canopy bird launches |
| `trees.fallRate` | `1.0` | 0.2-3 | Tip-over torque (higher = faster timber) |

---

## 5.7 Surface grass contact (the `grass` gm group)

`140-render-maindraw.js` shares one spring field between wheel contact and jet
downwash. Driving brushes blades in the travel direction, including reverse;
parked wheels hold a small outward bend. Landing adds a brief splay. Blades
recover after the rig leaves, and both leaves of a split blade follow the push.
Contact fades within 14 world pixels above the surface and ends below it.
Excavated ground supports no grass. New worlds and disabled motion clear the
old field. `node tools/test-sluice-grass.cjs` checks these behavior boundaries.

| Lever | Now | Range | Effect |
|---|---|---|---|
| `grass.rigGain` | `1.3` | 0-3 | Wheel/landing bend strength; 0 leaves only jet and ambient motion |
| `grass.rigReach` | `14` | 1-32 | Wheel contact reach above the surface, world px |
| `grass.rigRadius` | `12` | 1-40 | Soft contact margin outside each side of the rig, world px |

## 5.8 Rare surface visitors

The turtle (`167-surface-turtle.js`) and solitary white heron (`206-rare-bird.js`) each
have a one-animal cap. Their encounter clocks count time with the surface in
view, so mining does not queue arrivals. The turtle enters beyond a camera
edge; the heron waits hidden in a living spruce or birch canopy. Both use
cached pixel poses in the existing flora, stone and sky palette.

The turtle first visits after 38 to 68 seconds of surface time, then waits
120 to 220 seconds between visits. It walks at 5 world px/s, pauses to graze,
turns before pits and pond banks, and tucks for a nearby moving rig. After
about 42 seconds it wanders back toward its entry edge. Removing its support
removes the visitor rather than leaving it suspended. It is scenery with no
collision or reward. `window.__surfaceTurtle.info()` reports its current state.

The heron waits 45 to 73 seconds before selecting a roost, with 90 to 180
seconds between encounters. It uses a living tall tree at least 150 px from
the rig, then launches away when a moving rig passes within about 125 px.
Felling that tree also releases it. Bushes, snags, missing terrain and rebuilt
trees cannot leave a floating roost. A parked rig does not repeatedly spook it.
The white profile is now 22.5 world px wide, drawn at 0.75 scale and 0.76 alpha
behind the trees and buildings. Eight continuous wingbeat poses use a quicker
power stroke and slower recovery, with gently varying pace and a stronger
launch. It accelerates to 32 to 44 world px/s, seeking changing altitudes with
bounded vertical speed for smooth climbs and dips. There is one heron at most,
separate from the tiny flocks and their existing perched-bird behavior.
It retires offscreen; following it keeps the current pass alive. Inspect it
with `window.__rareBird.info()`. Both systems reset on world replacement.

Tests: `node tools/test-sluice-turtle.cjs` and
`node tools/test-sluice-rare-bird.cjs`.

# 6 · PARTICLES & EFFECTS · tier `edit`

| Lever | Where | Now | Effect |
|---|---|---|---|
| Ember grid `step` | `drawEmbers` | `38` | Magma/mantle ember spacing (lower = denser). Perf |
| Ember drift/flicker | `drawEmbers` | speed 0.4-0.9, α0.7 | Ember rise speed + brightness |
| Impact `sparkCount` | collision | `min(28, speed/18)` | Wall-impact spark count |
| Bomb `sparkCount` | bomb code | `min(10, level+1)` | Bomb spark count |
| Explosion `emberCount` | explosions | `floor(velP2×8)` | Explosion ember count |
| Explosion glow/streaks | `drawExplosions` | radial glow + dust | Flash size + dust-streak look |

## 6.1 `rocketTune` — jetpack plume · grep `var rocketTune` · tier `edit`

The densest single object — 73 fields. Not yet on `window` (Phase 2 will
expose it). Procedural flame core + additive sparks + smoke wake + ground wash.

**Toggle / ramp:** `enabled` true · `ramp_up` 30 · `ramp_down` 20

**Flame core:** `core_length` 40 · `core_length_min` 37 · `core_width` 3 ·
`core_width_taper` 0.04 · `core_jitter` 2.3 · `core_pulse_amp` 0.28 ·
`core_pulse_freq` 26.5 · `core_inner_r/g/b` 1.67/0.22/1.71 ·
`core_mid_r/g/b` 0.68/0.89/1.9 · `core_outer_r/g/b` 1.92/1.94/1.22 ·
`core_alpha` 0.34

**Shock diamonds:** `shock_enabled` true · `shock_count` 5 *(perf cap)* ·
`shock_size` 1.5 · `shock_brightness` 0.17 · `shock_pulse_freq` 60

**Ground wash:** `wash_enabled` true · `wash_distance` 155 · `wash_rate` 840 ·
`wash_speed` 160 · `wash_speed_jitter` 0.4 · `wash_lift` 35 · `wash_life` 0.4 ·
`wash_size` 2.2 · `wash_growth` 10 · `wash_drag` 1.9 · `wash_lobes` 4 ·
`wash_lobe_spread` 0.55 · `wash_rot_speed` 1.8 · `wash_top_light` 0.45 ·
`wash_shadow` 0.35 · `wash_top_r/g/b` 1/0.85/0.55 · `wash_r/g/b` 0.67/0.7/0.7 ·
`wash_alpha` 0.29 · `wash_streak_enabled` true · `wash_streak_alpha` 0.35 ·
`wash_streak_length` 0.06 · `wash_impact_enabled` true · `wash_impact_size` 28 ·
`wash_impact_alpha` 0.85 · `wash_impact_r/g/b` 1/0.65/0.25 ·
`wash_impact_pulse_freq` 14

**Sparks:** `spark_rate` 0 · `spark_max` 510 *(perf cap)* · `spark_speed` 680 ·
`spark_speed_jitter` 0.3 · `spark_spread` 1.06 · `spark_life` 1.45 ·
`spark_size` 1.55 · `spark_drag` 2.85 · `spark_gravity` 240 ·
`spark_r/g/b` 0.07/0.55/0.56 · `spark_alpha` 0.61

**Smoke wake:** `wake_rate` 0 · `wake_max` 70 *(perf cap)* · `wake_speed` 40 ·
`wake_spread` 0.36 · `wake_life` 0.5 · `wake_size` 1.2 · `wake_growth` 0.2 ·
`wake_drag` 0.1 · `wake_buoyancy` 68 · `wake_r/g/b` 1.76/0.85/1.36 ·
`wake_alpha` 0.91

## 6.2 `flyTune` — the ONE flight model · grep `var flyTune` · tier `live` (the `fly` gm group)

v25.49 rebuild: the three sky modes (legacy "Today", full rotation, VTOL hover) and the
separate underground air envelope are GONE, along with the 3-block handoff band, the
pause-screen toggle, and the F hotkey. One integrator (080), one constant set, identical
above ground and underground. Upright rig, axis-aligned thrust, d-pad/keys everywhere
(mobile keeps the plain dig d-pad in every regime). The vertical model is the proven jet
stack (tap kick, spool, headroom envelope toward `climbTerm`, hover assist, gravity
relief, apex easing, hover settle; those shared constants live in 080) with ONE new
asymmetry:

**`catch`, the fall-arrest lever.** Thrust is multiplied by `catch` while FALLING
(vy > 0, smoothstepped in over `CATCH_BAND` 60 px/s so force is continuous across the
apex). A long fall still takes a visible inertia fight to arrest, just far less than the
old underground crawl. Feel math at defaults (booster tier 1, full spool): lit gravity
532 px/s² · net climb 348 px/s² (gentle launch, ~166 px/s sustained) · net arrest
832 px/s² (a full 740 px/s fall dies in ~0.9 s, eating ~330 px).

| Lever | Now | Range | Effect |
|---|---|---|---|
| `gravity` | `760` | 0–1500 | Fall pull (px/s²), everywhere |
| `gravRelief` | `0.30` | 0–0.9 | Fraction of gravity removed at full spool |
| `maxFall` | `740` | 200–1400 | Terminal fall (px/s) |
| `climbForce` | `880` | 0–4000 | Peak thrust (px/s²) at booster tier 1, full spool |
| `climbTerm` | `-420` | -900–-50 | Sustained-climb headroom anchor (an envelope, not a clamp) |
| `catch` | `1.55` | 1–3 | Thrust multiplier while falling: the arrest-time dial |
| `acc` | `950` | 0–3000 | Direct horizontal accel (px/s²), airborne |
| `speed` | `290` | 50–900 | Cruise cap (px/s); input never pushes past, earned overspeed kept |
| `fric` | `300` | 0–1200 | No-input horizontal bleed (px/s²) |
| `revBoost` | `1.9` | 1–4 | Accel multiplier while opposing your own vx (dodge flips) |
| `overBleed` | `0.55` | 0–3 | 1/s exp decay on speed past the cap, never a hard clamp |
| `tilt` | `0.34` | 0–0.56 | Visual bank while steering (a lean; physics stays axis-aligned) |

**`FLY_PRESETS`** (020): `Default` (= the flyTune literals; the strip's exact-match
highlight depends on it) · `Floaty` (light + hangy, long slides) · `Freight` (mass:
hard fall, strong engine, brutal catch) · `Miner` (the old tight underground horizontal:
cap 210, hard stops; the one-click retreat if the unified 290 cruise feels hot in
tunnels). Buttons live in the **FLY FEEL strip pinned at the top of the L panel**.

**No camera juice** (owner rule): the feel is PURE physics. A velocity look-ahead was
tried (v23.83) and fully removed (v23.86); do not re-add camera motion. Fuel is the only
limiter: no flight meter, no run-dry glide, full fall damage. The NMZ storm-shear cap
applies at `flyTune.speed * shear`.

Known feel deltas vs the old three-mode setup (all live levers): the underground
horizontal cap rose 185 to 290 px/s and air friction dropped 430 to 300 (tunnels faster
and slidier; `Miner` restores the old numbers); the sky launch is much gentler by design
(the old VTOL net was ~968 px/s²); sustained dig-out climb at booster tier 3+ runs a
touch slower than the old boosted `UG_VERT` pair.

## 6.3 Booster — 5-tier flight upgrade · grep `BOOST_THRUST_MULT` · tier `edit`

A `booster` Workshop upgrade, 5 tiers, **tier 1 = the designed baseline (1.0×)**: a
fresh run flies the intended default feel and every tier is a felt step up.
`BOOST_THRUST_MULT` (040) `[_, 1.00, 1.15, 1.35, 1.60, 1.90]` scales `flyTune.climbForce`
EVERYWHERE (sky + underground identically; the old v24.59 "sky is upgrade-independent"
rule retired with the modes). Each tier speeds the climb (sustained ladder ~166 / 199 /
232 / 261 / 286 px/s) and hardens the fall-catch (arrest ~0.9 s at tier 1 down to
~0.36 s at tier 5; lower `catch` if high tiers eat the inertia fight). The
fuel-to-surface marker computes LIVE from flyTune + the tier via
`getUndergroundClimbSpeed()` (040), so it tracks lever tuning too. Fresh runs start at
tier 1 (`upgrades.boosterLevel: 1` in 020 AND the `init()` reset in 040). Prices
`shop.booster` (020). Per-tier exhaust in 200: `BOOST_FLAME` per-tier core colours +
flame size, shock-diamond count, and a tier-4/5 additive halo. Shop icon `buildBooster`
(240). The Workshop row's stat label is `CLIMB` (270; the percentages are the multiplier
ladder).

Below Tier 5 the engine cutoff is separate from the top of the arc.
`lunarThinAir` in 082 blends over the last five metres of powered range.
At the cutoff, an unpowered rig retains 45% gravity, 38% steering acceleration
and 5% horizontal friction. Hover damping drops out. At ordinary climb
speeds, the time above cutoff ranges from 0.97 to 1.53 seconds.
Held thrust relights 0.75 m below cutoff, without the usual tap impulse.
The next powered climb can recover up to 22% of the braking energy from
the speed at ignition (capped at 500 px/s) over its final 3 m. Releasing
thrust clears that boost. A braking distance below 128 m bounds exceptional
impulses from water or blasts. Run `node tools/sluice-moon-check.mjs` to
check held bounces and deeper dives at 20, 60 and 120 Hz.

## 6.4 Bomb physics · grep `BOMB PHYSICS` · tier `live` (the `bombs` gm group)

A charge launches from the front of the cab even in flight. A short
sweep limits the release point in tight tunnels. At 240 Hz, the rotating
capsule resolves the deepest rock contact first. Projectiles lose energy
on dirt, snow and sand. They can skip across a pool, sink, rebound off a
resident or land on a moving bank. See `065-bombs.js`, `065-bomb-water.js`
and `065-bomb-residents.js`. The debug handle is `window.__bombs`.

The aimed tile sets the guaranteed cut. The physical position sets the
pressure origin. A small front crosses three tiles in 0.17 s and a large
front crosses five in 0.24 s. See `066-blast.js` for the terrain rays,
chain delay, chip lift and tray response. `BOMB_RAYS` matches `GS_RAYS` in
`js/liquid-wgpu.js`. Both liquid paths use `liquidChargeSpeed` in 070.
Keep the two lobes of `chargePush` and `liquidChargePush` in sync. The
return flow lasts 0.16 s past the arrival of the leading edge. The world
step and water clock stay independent of the effect lifetime.

| Lever | Now | Range | Effect |
|---|---|---|---|
| `bombs.GRAV` | `640` | 200–1200 | Gravity on live charges (px/s²) |
| `bombs.REST_SMALL` | `0.59` | 0–0.9 | Fraction of normal speed retained by a stick on rock |
| `bombs.REST_LARGE` | `0.54` | 0–0.9 | Fraction of normal speed retained by a bundle on rock |
| `bombs.FRICT` | `6.2` | 0–20 | Ground roll drag (1/s). Lower values let a charge roll farther |
| `bombs.DRAG` | `0.12` | 0–1 | Air drag on horizontal speed (1/s) |
| `bombs.INHERIT` | `0.80` | 0–1.5 | Rig velocity carried into the throw, bounded for braking and diving |
| `bombs.TOSS_X` | `148` | 0–300 | Forward speed (px/s), 90% for a bundle |
| `bombs.TOSS_UP` | `222` | 0–300 | Upward speed (px/s), 92% for a bundle |
| `bombs.FUSE_SMALL` | `2.0` | 0.5–6 | Small fuse (s) |
| `bombs.FUSE_LARGE` | `2.4` | 0.5–6 | Large fuse (s) |
| `bombs.IMPACT_V` | `430` | 0–1200 | Large-charge impact-detonation speed (px/s); `0` = fuse only |
| `bombs.CHAIN` | `1` | 0/1 | Blasts kick other live charges + crimp their fuses (staggered sympathetic booms) |
| `bombs.SHAKE` | `1` | 0–3 | Blast screen-shake trauma scale (gated by the player shake option) |
| `bombs.EMBERS` | `1` | 0/1 | Fuse ember spray off the burning tip |

---

# 7 · CAMERA & GLOBAL · tier `edit`

| Lever | Where | Now | Range | Effect |
|---|---|---|---|---|
| `CAMERA_SURFACE_FRAC` | Camera framing | `0.40` | 0.3–0.7 | Player vertical screen position at surface (lower = more ground) |
| `CAMERA_DEEP_FRAC` | Camera framing | `0.43` | 0.3–0.6 | Player vertical position 32+ tiles deep |
| `worldScale` default | constants | `2` | 1.5–3 | Base CSS-pixel world scale |
| `ZOOM_TILES` | constants | `{in:14, out:30}` | — | Tiles-across at each zoom level. Perf (more tiles = more chunks) |
| `damageFlashT` decay | game loop | `dt×1.4` | 1.0–2.5 | Red damage-flash fade speed |
| Damage flash intensity | hull damage | `0.4 + prox×0.6` | — | Red wash + edge vignette strength |
| Shop interior vignette | shop render | radius 0.25–0.75w, α0.45 | — | Shop-screen vignette darkness |
| Intro fade / warmup | boot | `terrainWarmupFrames` 3 | — | Black-overlay fade-in on load/restart |
| `TILE` | constants | `32` | 24–48 | World tile pixel size — global scale of everything (structural) |

---

# 8 · How to change a lever

**`live` levers** — open the browser console (dev mode, backtick), type e.g.
`window.smokeTune.sim_curl = 38`. Instant. Find the look you like, then bake the
value into `var smokeTune = { … }` in the source so it persists.

**`edit` levers** — edit `js/sluice.js`, change the value, **bump
`GAME_VERSION`**, reload.

**`edit²` levers** — the value is **duplicated in `js/liquid-wgpu.js`**. Change
**both** copies, or the GPU water sim drifts from the CPU reference (the
module self-tests will flag the drift in the console).

**Perf vs. look** — levers marked *Perf* cost frame time; the rest are free
look changes. The dev perf panel (backtick → `G` / `H`) shows where the cost
goes — "GPU/idle" is the whole-frame GPU signal, "WebGPU GPU" the sim cost.

---

# 9 · Recipes

**Sharpen the smoke** (you have FPS headroom — spend it):
1. `SMOKE_RENDER_SCALE_DESKTOP` 0.6 → 0.85 — biggest single deblur.
2. `smokeFluidScaledRes()` desktop `dye` — raise the `0.62` factor / `672` cap.
3. Tighten the plume: lower `smokeTune.sim_splat_radius` (0.255) and
   `diesel_bloom_radius` (0.078); raise `sim_curl` (28.5) for crisper swirls.

**Crank global sharpness:** raise `RES_PIXEL_BUDGET` and keep
`RENDER_SCALE_DESKTOP` at 1.0; raise `TERRAIN_RES_FACTOR` toward 0.8 (watch fps —
it cost ~19fps at 1.0 historically).

**Lower-end device:** drop `RENDER_SCALE_*`, `SMOKE_RENDER_SCALE_*`,
`smokeFluidScaledRes` grids, `LIQUID_MAX_PARTICLES`, `sim_pressure_iters`, and
the particle `*_max` caps. (Phase 4 will package these as low/med/high/ultra
presets with auto-detection.)
