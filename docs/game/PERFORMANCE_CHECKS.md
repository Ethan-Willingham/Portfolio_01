# Sluice performance checks

## Water keeps its speed (OWNER RULE, v29.12.0)

Water never runs slow, on any device, at any frame rate. Before v29.12.0 four
separate limits dropped simulated time on slow machines. Share of normal speed at
the lake, measured from the solver's own clock:

| Frames a second | v29.11.1 | v29.12.0 |
| ---: | ---: | ---: |
| 60 | 100% | 100% |
| 30 | 90%, or 54% on a phone held at 30 | 100% |
| 24 | 71%, or 14 to 43% on a slow phone | 100% |
| 15 | 45% | 100% |

- **The clock.** `simFrameStep` (350) simulates every frame's real time up to
  `LIQUID_LONGEST_FRAME` (0.15 s). The game runs long frames in slices of 0.05 s
  or less, and the water takes up to 25 steps in one go (`frameSteps`).
- **Lean steps** (`leanSteps` in `liquid-wgpu.js`, phones). One full step finds
  the wet blocks and the next five reuse them (v29.13.0, two before). Spacing
  runs once a frame. Six steps went from 263 GPU jobs to 124. Replayed from one
  frozen moment, lean
  steps land closer to full ones than full ones do to a second run of themselves.
- **Direct dispatches.** On grids of up to 512 blocks every block is dispatched
  and unused ones return at once. An indirect dispatch makes the browser add a
  checking pass of its own.
- **The ladder** (`PHONE_WATER` in 350). What a slow phone gives up is detail,
  never speed. See "Slow phones at a lake" below.
- **Getting unstuck.** Long frames owe more steps, which keeps frames long.
  After a second of that `simUnstick` lets go of the debt until the GPU has
  worked off its queue. The backlog gate now runs on phones too, so that queue
  stays short. On an imitation slow phone (processor 4x slower, every GPU job
  0.3 ms longer) v29.11.1 settled at 38 to 52 fps with water at 23 to 38% of
  its speed, v29.12.0 at 59 fps with water at 100%. Both take about six seconds
  to settle after arriving at a lake.
- **Phones stay on the GPU.** One whose programs miss the 6 s startup budget
  starts on the CPU solver and hands over when they are ready
  (`lateLoadingGPU`). A device lost while the phone was locked is asked for
  again (`retryLoadingGPU`). It used to stay on the CPU for the whole visit.
- **The exception.** A phone whose browser has no WebGPU cannot keep a lake at
  full speed: a step takes a budget phone's processor about 20 ms and a second
  of water needs 166. It gets 18 ms a frame.
- **Safari waits for the lake's picture.** `copyExternalImageToTexture` from a
  2D canvas reads it back there, and stops the game until the GPU has finished
  the physics: 3.5 ms a frame on an M1 Pro, 12 with slower physics, against 0.1
  in Chrome. When the call proves to wait, the lake uses the last frame's
  picture, shifted by the camera (`sendLakePicture`).

Anything that spends GPU or main-thread time at the lake should be tried in
Safari's engine too. A small WKWebView tool runs it without Xcode.

## Hitches (v29.14.0)

The owner's Galaxy A15 had passed 30 fps everywhere and still stuttered. An
average hides that. `tools/perf/hitches.mjs` plays a scripted trip on an
emulated phone with the processor slowed five times, which matches the A15 on an
M1 Pro, and reports each frame's gap beside the game's own timers. A hitch is a
gap at least one display refresh longer than the usual one.

```sh
node tools/perf/hitches.mjs surface                  # or flight, lake, dig
node tools/perf/hitches.mjs surface --ref=82c21e0f6  # the same trip on v29.13.0
node tools/perf/hitches.mjs lake --warm              # a second lap, code already compiled
```

Live and new side by side, processor slowed five times:

| Trip | v29.13.0 | v29.14.0 | Time lost to hitches, a second |
| --- | ---: | ---: | ---: |
| Town, flight and lake | 33 fps | 42 fps | 76 to 30 ms |
| Digging | 36 fps | 50 fps | 83 to 53 ms |
| Menus and tools | 44 fps | 51 fps | 73 to 40 ms |
| In and out of the baths | 30 fps | 46 fps | 313 to 54 ms |

What caused them, and what each fix must keep:

- **Autosave.** A whole save was one stall: 172 ms in a long-played world. It is
  now worked out in slices after the frame (`049-save-job.js`), 19 ms at most.
  Leaving the page still saves at once. With a menu open no frame runs, so a
  timer carries the save on. `test-save-job.cjs` digs between slices and compares
  the result with an instant save. The first measurements missed all of this,
  because test pages run with `nosave=1`.
- **Clouds.** Every cloud was blended pixel by pixel fifteen times a second, 79
  repaints a second for four clouds. Each shape is now coloured once and the
  canvas cross-fades the two pictures (at most 3 levels in 255 different). A
  moving cloud picks up new light with its next shape. Clouds out of sight are
  refreshed now and then, so surfacing does not repaint them all.
- **Dug ground.** A broken tile repainted four whole blocks. A block two tiles
  away changes only when stone was dug, so most tiles need two or three. Changed
  blocks are painted on a hidden canvas a turn at a time, and the block being
  drilled is painted as if the tile were already gone, so it is ready when the
  tile breaks. New blocks are painted ahead of the rig.
- **Stored snow, rain and falling flakes.** Scans went over the whole world and
  built text keys. They now use columns, numbered cells and flat arrays, with
  bit-identical results (`snow-flake-hull`, `weather-lattice` and
  `rain-drop-equivalence`).
- **Doors.** The bathhouse has its own zoom, so every trip through its door
  repeated the drawing warm-up. Finished warm-ups are remembered per zoom.
- **Sound.** Opening the sound device held the first touch for 160 ms. It opens
  behind the loading screen now. iOS only allows it on a touch, as before.
- **The hitch meter.** The timers filled a fresh object every frame. V8 reworked
  its hidden layout about a thousand times a minute. They are plain dictionaries.

Things worth knowing next time:

- V8 compiles against what it has seen. A field that has only held whole numbers
  changes the object's layout with its first decimal, and code compiled for the
  old layout is dropped. `steadyNumbers` lets shared objects hold a decimal once
  before play. Add new player fields to the literal in `040`.
- Loops over thousands of drops or cells belong in small functions that touch
  only typed arrays and numbers (`rainScanLive`, `snowAirExport`). One rare call
  inside made the whole loop eight times slower for a while.
- Chrome shows the losses with `--js-flags=--trace-deopt`, and the layout
  changes with `--trace-generalization`.
- A profiler exaggerates memory cleanup: 81 ms under one, 0.4 ms without.
- The first second of a new activity is slower while the browser compiles.
  A hidden practice flight during loading was tried and dropped. It took 5 ms a
  frame off that second and made loading a second longer.

## Slow phones at a lake (v29.13.0)

GPU time for one second of play at the same lake, emulated phone on an M1 Pro:

| | v29.12.0 | v29.13.0 |
| --- | ---: | ---: |
| Starting detail | 79 ms | 72 ms, nothing visible changed |
| Lightest | 51 ms | 36 ms |

- **Reflections are not the problem.** They were the first suspect, and cost
  about 6% of a lake frame here. The physics is nearly all of the rest, and at
  the starting detail snow costs more of it than water does.
- **Free savings, every phone.** Snow 90 px past the view is simulated instead
  of 180 (`SNOW_NEAR`), which was half of it on a phone's narrow view. How
  sheltered each grain lies is refreshed every fourth tick: over 7 piles the
  height, width and blown share matched to within 1%. `thrifty` runs the snow's
  air and the water's spacing pass 15 times a second: drops bunch up exactly as
  often as before.
- **Then the ladder.** Longer steps, fewer snow ticks, no reflections, a smaller
  water picture, less snowfall, in that order. At double steps a falling block
  is within 1 px of normal after 0.2, 0.35, 0.5 and 0.65 s, a collapsing pile
  spreads as fast, and nothing gets through rock. A lake lies about 4 px lower.
  An older note here said double steps fall late. That was splash noise.
- **When it moves.** Down when frames pass 25 ms and the GPU is the reason. A
  battery saver holding the browser at 30 fps, or slow script, changes nothing
  the player would miss. Lakes, dry ground and the bathhouse keep separate
  rungs, and the first lake starts from how busy the GPU was in town.
- **On an imitation slow phone** (processor 4x slower, every GPU job 0.35 ms
  longer) v29.12.0 sat at 15 fps for 9 seconds after reaching a lake. This one
  is at 42 fps within 4 seconds and holds 60, with water at full speed.
- `tools/test-phone-ladder.cjs` checks those rules without a browser.

**The furnace fire runs even when nobody is in the bathhouse.** It has to, since
it burns coal and heats the tub, but a lit furnace sent 2,000 GPU jobs a second
from anywhere in the world, a third of a lake. Away from the bathhouse it now
takes 30 steps a second with 6 pressure sweeps instead of 60 with 20
(`FAR_STEP` in `fire-wgpu.js`). That alone burned fuel a tenth faster, so its
clock runs a tenth slower. Beds of 1, 2, 4 and 10 pieces kept their fuel within
3% of the full fire over 90 to 120 s. A cold furnace also sleeps at once. It
used to run for the first 5 seconds of every game.

## Phones (v29.11.1)

v29.11.0 left phones on their old drawing path, and a Galaxy A15 (Mali-G57)
stayed at about 14 fps on the surface and 40 in the mine. Changing jobs is what
costs a phone GPU: each solver dispatch, each new render target and each
full-screen layer the page has to blend. The pixels matter much less.

**Ask the phone first.** Open `grand-motherload.html?phonetest=1` on it, held
sideways. `351-phone-test.js` plays a fresh unsaved world for about a minute,
drives back and forth, turns off one part at a time, then reloads once with
smoke, sky and mountains on the water's WebGPU device. The results are one
screen to photograph: frames per second, script time, and how long the GPU
takes to answer, for each row. "WATER, ms a second" is what one second of lake
water costs that phone's GPU at each level of detail. Above about 600 it cannot
also draw at 30 frames a second. An M1 Pro reads 167, 102, 65 and 74.

A phone frame measured on an M1 Pro (891x411 at 2.625, frames back to back, so
only the ratios carry over to a phone):

| Place | v29.11.0 | v29.11.1, 2 physics steps |
| --- | ---: | ---: |
| Town in snow | 3.39 ms | 1.28 ms |
| Lake | 5.05 ms | 2.39 ms |
| Mine | 1.29 ms | 0.74 ms |

- **No water, no water solver** (`SKIP_IDLE` in `liquid-wgpu.js`). With only
  snow nearby, 20 of 46 operations a step had nothing to work on. The grains
  land in exactly the same places without them.
- **Fewer smoke passes** (`FEWER_PASSES` in 190, phones only). The camera
  scroll and all of a frame's puffs share one pass per field, pressure takes
  two steps per pass, and curl is part of the vorticity pass. 34 passes became
  about 18. Anything new that reads `velocity` or `dye` must call `settle()`
  first.
- **Mountains slide** (`mtnStrips` in 162, phones only). Each range is a
  picture twice as wide as the view, repainted near its end or when the light
  changes. While zooming, they are drawn directly.
- **The sky is painted in six strips**, down to the horizon only, instead of
  all at once five times a second.
- **Empty layers leave the page** (`syncDomEffectLayerVisibility` in 070).
  The mine went from five blended layers to two or three.

## One GPU device, and lag that frame times hide (v29.11.0)

Two measurements to run together. Neither problem shows up in the other.

```sh
# Frame delivery on a fixed 120 Hz grid, and how far the picture trails the
# controls. Read gpuLag and the rows' dt in human-flyover.json.
env EXPERIMENT=tools/perf/valley-flight.js,tools/perf/gpu-lag-probe.js PACE=120 \
  QUERY=snow=1 EXHAUST=copperhead SCENES=human-flyover FLIGHT_ROUTE=town TOD=.2 CLOCK=1 \
  SECONDS=12 PROFILE=0 WIDTH=1512 HEIGHT=860 DPR=2 node tools/perf/audit-sluice.mjs

# GPU watts, clock and time per process beside it (Apple silicon, no sudo)
clang -fobjc-arc -framework Foundation -framework IOKit -o /tmp/gpu-power tools/perf/mac-gpu-power.m
/tmp/gpu-power 100 > /tmp/power.jsonl
```

Compare with v29.10.6 by adding `BUNDLE_REF=2f931e5e2 LIQUID_REF=2f931e5e2
SMOKE_REF=2f931e5e2`. M1 Pro, 3024x1720, headless Chrome 148, v29.10.6
against v29.11.0:

| Scene | Frames per second | Late frames in 9 s | Longest gap |
| --- | ---: | ---: | ---: |
| Lake flight at sunrise with snow, smoke, exhaust and reflections | 106.9 to 119.9 | 157 to 6 | 36.7 to 17.1 ms |
| Town, zoomed in | 89.0 to 120.0 | 84 to 0 | 100.0 to 11.9 ms |

What caused the stutter, in the order it was found:

- **WebGL beside WebGPU.** On macOS each WebGL context switch waited for the
  queued work. Smoke, sky and mountains now use the water's WebGPU device
  (`js/smoke-wgpu.js`, `163-backdrop-webgpu.js`). WebGL remains the fallback.
- **A GPU ten frames behind.** Chrome blocks once 64 command buffers are
  waiting. Snow runs seven combined passes per tick instead of 23, the
  collision and spacing passes read four neighbours at a time, and the water
  surface draws only the 32 px tiles that hold liquid.
- **Blurring the whole screen for a small sprite.** `ctx.filter` covers
  everything the clip allows. A falling visitor's wake blurred 5 megapixels
  twice a frame and took the GPU from 4 W to 18 W until it landed. Clip to the
  sprite before setting a canvas filter.
- **`imageSmoothingQuality = 'high'` when enlarging.** It runs 16 samples per
  pixel: 5 ms a frame for the zoomed-in ground, against 0.3 ms for `'low'` with
  no visible difference. When shrinking, `'high'` reads a mipmap and is cheap.
- **Work done all at once.** The star field, planet, clouds and the moon's art
  are now spread over frames, drawn at their own resolution, or made while
  loading.

If the GPU still cannot keep up, the backlog gate (350) lets one display slot
pass when about 26 ms of frames are unfinished. A machine that keeps up never
reaches it. Under an artificial overload it held the frame rate and cut the lag
from about 400 ms to 20 ms.

Switches for comparison, all from one build: `?gpusmoke=0`, `?gpusky=0` and
`?gpugate=0`, plus `?wdbg=SNOW_TICK:0` and `?wdbg=SURFACE_TILES:0`.

Traps met on the way: page focus pauses the game, so headless tools need
`Emulation.setFocusEmulationEnabled`. `cancelAnimationFrame(gameRafId)` no
longer stops the loop, use `demoActivity.cancelFrame`. A test killed on a
timeout can leave a browser running flat out, which ruins later timings. One
CDP message cannot carry more than a few thousand rows.

## Flying, swimming and drilling underground (v29.10.6)

Run the following from the repository root with WebGPU enabled.

```sh
env EXPERIMENT=tools/perf/mine-flight.js QUERY=snow=1 EXHAUST=copperhead \
  SCENES=human-flyover FLIGHT_ROUTE=mine SECONDS=24 PROFILE=0 \
  WIDTH=1440 HEIGHT=900 DPR=1.25 node tools/perf/audit-sluice.mjs
```

The fixture opens a shaft, fills a pool and places four slimes. Keyboard
events then fly the rig, enter the pool and drill the banks. Check
`mineFlight` in `human-flyover.json`. The `combined` count requires a moving
rig in discovered air, smoke and exhaust draws, an awake slime in view and
a fresh WebGPU reflection capture. Compare `immersed`, `cuts`, remaining
liquid and slime contacts too. Drilling different exits changes drainage.
Use the surface route below to test falling snow with all those effects.

For a stationary comparison, run
`env SCENES=cave SECONDS=14 PROFILE=0 WIDTH=1440 HEIGHT=900 DPR=1.25 node tools/perf/audit-sluice.mjs`.
The cave and deep tests now connect their chambers to the sky and rebuild
the discovery map. Older screenshots showing only the fog measured a
different workload. Inspect the screenshot with each new fixture.

To compare with v29.10.5, add `BUNDLE_REF=dc164ba89 AUDIO_REF=dc164ba89`
after `env` on each route. The two switches select the game and audio
scripts independently. Keep the same test harness and alternate build order.

## Snowy flight over both lakes (v29.10.4)

Run from the repository root on an otherwise idle GPU. The fixture places six
extra residents along the banks. After setup the route steers with keyboard
events and uses the rig's actual fuel, gravity and thrust.

```sh
env EXPERIMENT=tools/perf/valley-flight.js QUERY=snow=1 EXHAUST=copperhead \
  SCENES=human-flyover FLIGHT_ROUTE=town SECONDS=36 PROFILE=0 \
  WIDTH=1440 HEIGHT=900 DPR=1.25 node tools/perf/audit-sluice.mjs
```

For a comparison, add `BUNDLE_REF=80ac3a442` after `env` to serve the
v29.10.3 JavaScript with the same test page. Alternate the runs and compare
`cpu.avg` and `cpu.p95` in each output directory's `summary.json`. These
measure game-loop work in milliseconds. Display presentation can still
be limited by the GPU or refresh rate.

In `human-flyover.json`, `valleyFlight.combined` counts frames with horizontal
motion, thrust, smoke and exhaust draws, airborne and settled snow, a visible
moving resident and a fresh WebGPU reflection capture. The check requires
overlap and visits to both banks. A flight can clear the water entirely.
Test immersion separately. For a quieter comparison run
`env SCENES=spawn,town,cave QUERY=nosave=1 PROFILE=0 SECONDS=8 WIDTH=1440 HEIGHT=900 DPR=1.25 node tools/perf/audit-sluice.mjs`.
The spawn scene leaves the rig at its natural starting point.

## Flying across town (v27.3)

Flying up and down between the dev slime pen and the far end of the station
deck, two costs repeated every frame. Each refracting slime drew the game
canvas into itself, which copies the whole canvas and waits on the GPU, and the
sky's raymarch re-ran whenever the horizon moved on screen. The slimes now
magnify from one shared copy per frame, and the sky renders once per time step
and copies the rows above the horizon. In alternating 45-second uncapped
flights on an M1 Pro with Ganesh forced, frames per second rose from 167 and
166 to 198 and 195, and frame intervals over 25 ms fell from 270 and 266 to 83
and 78. Scenes render the same. Method, isolation runs and what remains are in
[PERFORMANCE_FLYOVER_2026-09-14.md](PERFORMANCE_FLYOVER_2026-09-14.md).

```sh
SCENES=human-flyover SECONDS=45 NOVSYNC=1 GANESH=1 WIDTH=2048 HEIGHT=1152 DPR=1.25 PROFILE=0 CLOCK=1 TOD=.5 EXPERIMENT=tools/perf/hitch-audit-probe.js node tools/perf/audit-sluice.mjs
DEV=1 node tools/perf/shader-warmup-equivalence.mjs
```

`EXPERIMENT=tools/perf/sync-audit-probe.js` times, per frame, each call that can
make the main thread wait on the GPU: a canvas drawn into itself, a canvas
uploaded to WebGL, a readback. In uncapped runs the GPU never catches up, so
its backlog lands on whichever of those calls comes first; the timers find the
calls, and frames per second across alternating runs measures what they cost.

## First-use shader warm-up (v27.2)

Chrome builds a GPU program the first time a page draws a new Canvas state,
and the frame waiting on it presents late. `046-shader-warm.js` draws
representative rig, digging, slime, terrain, scenery, underground, blast, HUD
and menu states into a hidden canvas while the game loads. On the scripted tour
in a fresh profile, programs built after the reveal fell from 40 to 1; loading
grew by about 0.27 s. Method, limits and the two remaining programs are in
[PERFORMANCE_SHADER_WARMUP_2026-09-13.md](PERFORMANCE_SHADER_WARMUP_2026-09-13.md).

```sh
node tools/perf/shader-warmup-trace.mjs
node tools/perf/shader-warmup-equivalence.mjs
```

A new visual effect needs a matching warm-up draw. `MAX_COMPILES=3` on the
trace tool fails when one is missed, and `SIGNATURES=1` names the draw.

## Diagnostic overhead and missing render spikes (v26.111)

A surface-driving screenshot showed 133 ms hitches with only 16 ms accounted
for by its largest listed bucket. Several render phases recorded only an EMA,
so they could not appear in raw hitch snapshots or peak values. All major
render phases now record raw, average and peak costs. The diagnostics panel
has its own `render.perfOverlay` bucket. Parent and child timings overlap.

The panel caches its text at 10 Hz in a bitmap limited to the panel column.
Game rendering, timing samples and hover continue every frame. Resize and
device-pixel-ratio changes refresh immediately. At the screenshot's exact
2248x1193 canvas resolution (DPR 1.25), a paired nine-second drive measured
3.36 ms average game-call time before and 2.91 ms after. The CPU profiler's
text drawing samples fell from about 412 ms to 70 ms across those runs.
Frame arrival intervals remained about 8.1 ms, so this does not resolve all
missed refreshes. The reproduction uses a fresh world, not the owner's save.

The panel now graphs frame arrival intervals, includes its build number and
distinguishes measured main-thread work from unmeasured frame delivery time.
WebGPU queue completion is labeled as async wait: its callback can be delayed
by JavaScript or browser scheduling, so it is not a GPU execution timer and
does not measure WebGL smoke. The G-key blocking probe remains opt-in.

`node tools/perf/scroll-smoothness.mjs` also runs 20 diagnostic checks: missing
render buckets and peaks, cautious attribution, bounded bitmap storage,
refresh cadence, live hover, desktop/mobile resize and DPR changes. Cached
panel pixels match a direct draw within two premultiplied channel levels.
The flight harness begins sampling after profiler startup and stops before
profile export, keeping that tooling overhead out of frame-arrival measurements.

## Repeated terrain and water work (v26.107)

The cave contour cache keeps twelve immutable paths. Each lookup compares the
actual tile occupancy and shape tuning, so direct mining, bomb, save/load and
dev mutations cannot leave a stale collision outline. Camera movement alone
reuses the path while retaining the original fractional raster transform.

Slime water-density lookups reuse an unchanged WebGPU mirror only when the
readback generation, particle mutation sequence, array identities and exact
query bounds also match. CPU water still rebuilds every frame. Dissolve dwell,
melting, density thresholds and the existing bin overflow order are preserved.

```sh
node tools/perf/frame-cache-equivalence.mjs
node tools/perf/scroll-smoothness.mjs
```

The first tool compares against `387a4cb`: 333 exact path-command comparisons
and 659 water-interaction frames, including edits, tuning, readbacks, mutations,
CPU fallback, guests, invalid positions and overflow. It checks bounded path
storage and confirms that repeated water queries actually skip rebuilds.
The second runs a real browser flight and reports raw frame arrival intervals
separately from whole-frame CPU time and rendering time. Its 25 checks cover
scroll direction, texture warming, incremental texture equivalence, timing
metrics and fractional terrain-chunk joins. `CHROME` overrides its browser;
`DUMP` retains reports outside the checkout. Windows uses Chrome with D3D11.

A nine-second 1920x1080 flight on the owner's NVIDIA Ampere adapter, using
WebGL smoke and WebGPU water, gave these paired samples against v26.102:

| Work | Before | After |
| --- | ---: | ---: |
| Cave outline CPU time, whole flight | 453.7 ms | 55.3 ms |
| Average whole-frame CPU work | 3.58 ms | 2.95 ms |
| 99th-percentile whole-frame CPU work | 11.1 ms | 8.4 ms |
| 99th-percentile frame arrival interval | 20.8 ms | 14.1 ms |

These samples ran during concurrent development. Average frame intervals were
about 7.8 ms in both paired runs, so this does not establish a locked 144 FPS
result. Shader cost, graphics compositing and browser scheduling remain areas
to measure. Moving the smoke obstacle canvas to CPU rasterization was also
tested: its upload cost rose to about 2.9 ms per frame, so that experiment was
discarded. No rendering resolution, particle count or physics rate was reduced.

## Earlier optimization passes

The v26.76 optimization preserves the existing water shaders, simulation passes,
substeps, particle counts, smoke resolutions, slime rendering and physics tuning.
The comparison baseline is commit `f392c72` (v26.73); the intervening v26.74
message changes are included in the release. The physics demo embeds the same
smoke/slime code and is synchronized at v4.31 with matching cache versions.

## Changes

- Water records its live simulation passes in one command encoder per frame.
  Pass boundaries, indirect-dispatch copies and substep ordering stay intact.
  Physics uniforms upload once per frame. Terrain is sampled every frame, but
  identical packed masks are not uploaded again. A failed encode clears the
  shared encoder so standalone calls and CPU fallback remain usable.
- The rig's water coverage scan returns once ten of sixteen cells are covered,
  when its existing cushioning/submersion result is already saturated at one.
- Smoke reuses sampler/viewport state within the pressure iterations, retains
  obstacle texture and vertex-buffer allocations, and uploads only drawn
  vertices. Resize and format probes release obsolete GPU resources.
- Small slime contact scenes count-sort occupied hash buckets while preserving
  the exact candidate order. Scenes above 256 points retain the dense index.

## Reproduce the equivalence checks

Run from the repository root with Node 22 or later:

```sh
node tools/perf/liquid-command-order.mjs
node tools/perf/smoke-equivalence.cjs
node tools/perf/slime-contact-equivalence.mjs
node tools/jello/jello-overlap.mjs
```

The three equivalence tools read the baseline through `git show`; `BASE_REF`
can override it. Smoke uses `~/.local/bin/agent-chrome-for-testing` (override
with `CHROME`), owns its browser process, and writes its report under the system
temporary directory unless `DUMP` is supplied. Slime accepts `BENCH=0` to omit
timing. There are no npm dependencies.

- Water: 16 dense/sparse, bath, declump and fixed-step combinations across 48
  live frames have identical command/pass/copy order and uniform bytes. Also
  tests terrain edits, shifted/resized masks, reseeding, tuning, failure cleanup,
  and all 65,536 water-coverage masks. This is a stub GPU test; actual shader
  execution still needs the browser boot and pond checks described in GAME.md.
- Smoke: every rendered byte matches at 28 checkpoints across WebGL2, WebGL1,
  manual filtering, shading, obstacle painting, scrolling, clearing and resize.
- Slime: 2,000 solves across 200 scenes have identical position/velocity bytes,
  contact counts, hit counters, sleep/wake flags and player-interaction stamps.
- Actual WebGPU runs passed dense/sparse five-substep frames with the bath
  heat path enabled and disabled, plus pond drainage. Desktop and mobile
  CPU-water fallback boots and smoke-driven flight completed without errors.
- The full overlap suite passed 29/30 checks. S7, which forcibly creates a
  slime entirely inside solid ground, also fails on the unchanged baseline
  (one embedded point there, two in the release run). This pre-existing rescue
  issue remains. Rams, crowding, walls, falling and water entry passed.

## Measured scope

Local samples on an Apple M1 Pro, Chrome for Testing 148, Metal WebGPU:

| Workload | Before | After |
| --- | ---: | ---: |
| Water command buffers, 480 sparse bench frames | 8,534 | 560 |
| Water buffer uploads, same run | 7,827 | 3,840 |
| Smoke sampler updates, 48 synthetic steps | 1,731 | 915 |
| Smoke viewport changes, same run | 1,395 | 627 |
| Live smoke textures after five resizes | 52 | 9 |
| Two small slime contact solves | 0.0206 ms | 0.0034 ms |
| Eight small slime contact solves | 0.0280 ms | 0.0116 ms |

The water counts include readbacks. The sparse solver's isolated wall time
improved about 10% in the initial sample; the dense pond measured about 4.17 ms
both before and after. Dense slime control scenes measured about 3% slower.
These are subsystem measurements, not whole-game FPS promises. Browser frame
scheduling, evolving water geometry and concurrent workloads affect timings.

## Moving slime smoke boundary (v26.94 / demo v4.34)

Slime rings now carry per-point surface velocity in a separate GPU texture.
The existing vorticity pass imposes that velocity before pressure projection;
advection carries dye through the moving boundary's ghost cells instead of
zeroing it. The display pass occludes the gel interior. This is an immersed
boundary approximation, not an exactly mass-conserving solver. Fast pointer
motion has a bounded air impulse to avoid numerical smoke compression. The
slime solver, water engine, smoke resolution and preset tuning are unchanged.
The game retains its existing exclusion of bath guests.

```sh
BASE_REF=2dcdc5e node tools/perf/smoke-equivalence.cjs
node tools/perf/smoke-moving-boundary.cjs
```

The first check remains byte-identical at all 28 static-obstacle checkpoints.
The second measures a finite cloud with emissions and dissipation disabled,
including dye hidden by the display mask. A two-second crossing retains 94%
(90% with manual filtering), compared with 39% under the old eraser mask, and
moves the cloud in the travel direction. Deformation retains 95% (91% manual);
repeated fast crossings retain 102% (99% manual). It also checks clear, body
removal, resize, shader errors, and one batched boundary draw per frame with
no added fullscreen passes. Desktop mouse and mobile touch drags, all four
scenes, and the existing 41-preset UI were checked in Chrome for Testing.
