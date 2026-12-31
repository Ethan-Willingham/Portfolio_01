# Particle rain

Pause > Options > World > Particle weather > Rain first, then start a new game
from the pause menu. Rain first and Snow first select the opening weather;
both worlds subsequently cycle through sunshine, clouds, rain and snow.
Changing the option only changes the next new game. Existing rain and snow
saves join the mixed cycle while preserving their current front. Existing
saves without particle weather stay dry. `?rain=1&nosave=1` starts a disposable
world with a sunny opening before its first rain front.

Each airborne drop represents one water particle, follows wind and terminal
velocity drag, and transfers exactly one particle into the existing water
solver when it strikes terrain, the rig, or a liquid surface. Drops pass
through open shafts and stop at solid roofs. The scoop can collect the
resulting water, and it can fill a bath or mix with mineral liquids.

Water in a rain or snow world touching dirt or town foundations soaks away gradually. Only a six-pixel contact film
drains, including along shaft walls and ceilings; water above it still falls
and spreads through the real solver. Dirt darkens from the contact point inward.
A block reaches its deepest shade at 56 absorbed particles. A full block
continues to drain water. Surface dirt needs six seconds of full sun to warm
up before it dries. Another 72 seconds of full sun dry a saturated block.
Low sun slows drying. Night, cloud cover, precipitation, roofs, tree shade
and settled snow interrupt it. Fresh water resets the warmup. Underground
dirt stays damp indefinitely, even in open shafts. Moisture and warmup
progress survive saving and clear when the block is dug out.

Dirt around ore absorbs water just like plain dirt. The ground visible behind
the mineral determines whether it can soak up water. Stone, including stone
around ore, holds water back. Foundations drain without a stain. The drill
cuts 25% faster at half saturation and 50% faster at full saturation. Water
reaching a cut speeds up the remaining work. Ore still takes the same number
of hits and requires the same tools.

Mineral liquids keep their usual behavior. Scooping, pouring or spilling water
from a pond does not make it waterproof. The actual stone lining retains lake
water; an old lake rectangle does not protect water touching exposed dirt.

Driving along the ground gathers a small bow wave. At speeds above 12 pixels
per second, the rig protects at most 96 rainwater particles within 48 pixels
ahead of the advancing track and 18 pixels above ground contact.
Excess water and water behind the rig keep soaking into dirt during driving.
Compressed water is protected even when briefly stationary. After stopping,
the pocket holds for 0.12 seconds; water still moving above 12 pixels per second
can finish its wake for up to 0.45 seconds. Then normal soaking resumes. Flying
does not renew the pocket, and distant dirt keeps absorbing throughout.
Reservoir recycling also skips this pocket; the overall rain cap stays the same.

The atmosphere uses ballistic particles until contact because isolated drops
do not need the dense liquid solver's pressure grid. The water solver handles
impacts, pooling and flow. The little impact crowns and expanding rings are
visual cues; they add no extra water. Droplet trails run behind their heads,
so the renderer does not paint a trail through the ground after a collision.

Rain first worlds open with 120 to 210 seconds of sunshine, then 35 to 65
seconds of gathering clouds. Rain fronts last 75 to 120 seconds, easing in
and out over seven seconds with smaller travelling gusts. Snow fronts last
90 to 150 seconds. Rain leaves 30 to 60 seconds of dry cloudy weather; snow
leaves 180 to 300 seconds before another sunny spell. The long break after snow
keeps it frozen and gives the player time to move it before the clouds part.

Later fronts choose rain or snow equally, with at most two consecutive fronts
of one kind. Rain has a 55% chance of becoming a thunderstorm, using the existing
lightning flashes, wind, storm ambience and thunder sounds. Snow fronts stay
quiet. Existing flash accessibility settings still apply. The cloud palette,
wind and ambience follow the current front. Pause freezes outdoor weather;
the banya pauses it too. Front kind, phase, duration, elapsed time and visible
sky state persist. Older clearing-phase saves receive the break for their
front kind. Saved v28.95 rain breaks shorten to at most 60 remaining seconds;
saved snow breaks keep their full duration.
The development override `?wmood=4` locks steady precipitation for testing.

The same front covers the entire outdoor map. Rain and snow sample one moving
world-space field inside a window padded 160 world pixels beyond the view.
Stable particle ranks select a consistent supply throughout the field. When
a front clears, new rain eases down by at most 0.12 intensity per second;
snow uses 0.02. Visible particles finish falling. Weather retirement stays at
least 96 world pixels beyond the view, so density never decreases by making
visible drops disappear. The eased source also feeds offscreen lake catchment. Waiting, moving sideways, climbing and returning all encounter the
current storm. New weather does not arrive as a line from the viewport edge,
and old offscreen weather is not cached. Existing particles keep their world
positions, and consumed source identities preserve the rig's wake.

Both particle systems keep updating through front changes. New precipitation
follows the current front; existing drops finish falling and deposited snow
retains its own physics during rain. Airborne powder stays snow beside the jet.
Legacy snow saves retire atmospheric water overhead and discard old cached sky
patches; local surface meltwater and player-owned water remain physical liquids.
Legacy rain saves preserve their water, including water above ground.

Rain worlds generate three small lakes, six to eight tiles wide and two deep.
Stone walls and floors retain water while neighboring dirt absorbs it. Each
starts at 16% of its nominal capacity, about ten pixels of water. The near-town
lakes sit outside the station and bathhouse approach. This layout replaces the
ordinary pond-style choice for rain worlds; non-rain worlds keep that choice.
Existing worlds retain their saved terrain and pond behavior.

These lakes are finite. Scooping lowers them, and streaming or reloading cannot
refill them. Stored lake water is excluded from rain recycling. Offscreen
basins collect the same shower using width and intensity accounting, placing
water at rest spacing without running fluid physics. Only the portion outside
the emitted rain strip receives this accounting, to avoid counting visible rain
twice. A broken stone wall or floor disables offscreen catchment until repaired;
visible water still uses the ordinary solver and can escape through the breach.
Full offscreen basins stop collecting at their brim. Visible rain can overflow
onto the absorbent soil. Poured liquid also counts toward available capacity.

On desktop WebGPU, an intact rain lake with a saved bed profile wakes
160 world pixels before its bank enters the view. It stays active until
the bank is more than 256 pixels away, so turning near the shore keeps the
same water in motion. A breach, other liquids or an older lake without a
bed profile keeps the wider solver window. Loose rain, mobile streaming
and the desktop CPU refill budget keep their existing margins and limits.
Approaching from above or below brings the bed and surface into the
streaming window together. When a whole, sealed lake of rainwater returns
in one scan, the deeper rows start closer together to account for the
weight of water above them. The stored count sets the waterline, including
after scooping. Live water, mixed liquids and breached lakes keep their
positions. No settling steps run during travel.
Run `node tools/perf/rain-lake-streaming.mjs` to check conservation on
approach, departure, scooping, pouring and mining through a bank.

## Limits of the experiment

This is a local, finite water cycle, not a planet-wide flood simulation.
Only nearby sky needs active drops to present that map-wide storm. Drops
leaving the padded view return to the atmosphere before newly exposed sky
uses the budget. Up to 1,800 drops can be airborne;
loose rain targets 6,000 particles on WebGPU, or 2,400 with the CPU
fallback. Lake water has a separate finite allowance within a 40,000-particle
hard storage cap for all settled rain and airborne drops. At capacity, offscreen rain is recycled first, followed by gradual
recycling of live rain. Ponds, mineral deposits, poured water and water already
collected into the scoop are never recycled by this system. The storm leaves
4,096 slots free in the shared solver for other liquids.

Rain outside the solver's camera window is parked at its actual coordinates.
Parked rain touching dirt still drains, so leaving the area cannot preserve
a puddle that should have soaked away.
Settled and parked rain are saved, with quarter-pixel position precision.
Airborne weather and short-lived impact graphics restart on loading. Water
collected and poured by the player enters the ordinary persistent liquid
system, so it leaves the rain reservoir. Buildings drawn behind the gameplay
plane are scenery; their painted roofs do not create new liquid colliders.

## Implementation and checks

`js/sluice/156-particle-weather.js` owns the shared rain/snow sky bounds and
moving field, density transitions and source identities. `157-particle-rain.js` owns the simulation, drawing, persistence,
residency and budget. `158-rain-lakes.js` owns the front schedule, lake generation
and offscreen catchment. Rain uses liquid origin 3; origin 0 is persistent world
and poured liquid, and origins 1 and 2 are streamed pond water and oil.
All adds and removals use the existing ordered CPU/GPU mutation journal.
`window.__particleRain.stats()` exposes counts without enabling cheats.

Dirt and foundation contact reuse the existing 160 ms occupancy scan and liquid readback.
Its removal probability is `1 - exp(-5.5 * elapsedSeconds)`, independent of
frame rate. It checks all ordinary water, using at most four tile probes per candidate.
A ready GPU mirror is consumed before the scan. Parked poured water uses the
same contact rule when its storage region is visited. Dry snow stays frozen
until the snow material changes into water.
Each damp block tracks its moisture and the average point of contact.
Only surface blocks need drying updates. Visible blocks share up to 512
small masks. Each covers twice the tile width so wet edges can blend into
nearby soil. The renderer combines them, cuts out the cave and stone contours,
then draws the ore on top. Changes in moisture require no new particles or
terrain rebuilds. The normal weather save includes moisture,
and earlier saves start with dry soil.
The plow pocket uses one shared rectangle and expiry times, checked in that
same scan. It adds no per-particle state or liquid readback.

Integration points: 040 initializes the new world's choice, 047 saves it,
052/053 expose it in Options, 155 supplies clouds and the precipitation draw
dispatch, 350 ticks rain after liquid readback and before the water solver,
and 046 warms the actual rain renderer under the loading cover.

Run `node tools/test-weather-cycle.cjs` to check absorption, mining speed,
backing changes and saved moisture. `node tools/sluice-water-contour-smoke.cjs`
checks the wet edges and ore seams in the browser on both liquid backends.

Run `node tools/sluice-rain-smoke.mjs`. It owns a disposable Chrome for Testing
process and saves visual checks under `/tmp/sluice-rain-qa`. It checks native
menu activation, fresh worlds, CPU and GPU paths, collision through an open
shaft versus a sealed roof, collection, persistence, budget pressure, pause,
desktop and mobile layouts, gradual dirt absorption, wall contact, protected
materials and liquids, parked drainage, wet-mark cleanup and budget, and
drainage at 30, 60 and 144 FPS. Screenshots do not belong in the repository.
Add `--plow` to drive through live GPU rain, measure the moving bow wave, and
capture driving and settled views. Controlled checks cover both directions,
stopping, flying, distant dirt, and reservoir recycling of other rain.
Add `--drain` to test a sleeping 2,000-particle puddle on dirt with new rainfall
stopped, checking that all its layers settle and soak away in the live solver.

Validation for v28.11: `node tools/sluice-rain-smoke.mjs --plow --drain`
passed with no runtime or shader errors. The live GPU drive retained a small
crest and left a thin wet surface after stopping. Both directions, the 96-particle
protection limit, drainage behind the rig, short expiry and reservoir cap passed.
A controlled 2,000-particle contact film had 17, 15 and 14 particles left after
one second at 30, 60 and 144 FPS. A deeper sleeping puddle had only 7 of its
2,000 particles left after two seconds, versus 135 with the old tuning, and
none after four seconds. Rain's CPU update measured 0.1 ms median and 0.3 ms
p95 in the final run, excluding GPU solver and rendering cost. These are local
measurements, not a performance guarantee for other devices.

Add `--lakes` for before/after/clearing lake screenshots and a live GPU check
that rainfall raises the water. The standard run also checks the dry opening,
front schedule, mid-shower persistence, offscreen filling, finite lake save/load,
scooping and revisiting, lining breaches, protected storage, and foundation
absorption. The v28.18 run passed with no runtime or shader errors; the original
plow and deep-puddle drainage checks also passed.

Snow uses the same weather and meltwater storage through a separate material
simulation. See [PARTICLE_SNOW.md](PARTICLE_SNOW.md). Existing rain saves retain
their water and front progress; Rain first or Snow first only changes the opening
of the next new world. The mixed cycle applies to both.

`node tools/sluice-weather-coverage.mjs` checks both modes across distant map
locations and high flight, evolving storm density, underground gating, legacy
save repair and rain/snow exclusivity.
Add `--cpu` for the fallback. `node tools/test-snow-coverage.cjs` also checks
continuous sideways rain and snow coverage with reversals and budget pressure.

`node tools/test-weather-cycle.cjs` checks the full front schedule and save
migration. `node tools/sluice-weather-cycle.mjs` verifies mixed material updates,
cloudy retention, live lightning and thunder ambience, and conserved sunny thaw.
Add `--cpu` for the fallback.
