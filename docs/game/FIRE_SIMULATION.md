# Reacting fire in Sluice

Version v28.63 replaces the boiler's decorative flame field with a bounded,
GPU-resident reacting-flow simulation. It shares the water solver's WebGPU
device. Coal motion still uses the polygon rigid-body solver from v28.61.
Ordinary play requires GPU water and fire since v28.127. Unavailable hardware,
failed compilation or device loss stops play with a loading report. The CPU
combustion and flame renderer remain available through the explicit diagnostic
switch `?cpufire=1` (or `?cpuwater=1` for the shared CPU comparison).

The implementation is original JavaScript and WGSL, with no added runtime
package or imported simulator source. The surveyed projects, papers, source
revisions and licensing checks are in
[FIRE_SIMULATION_RESEARCH.md](FIRE_SIMULATION_RESEARCH.md).

## What drives the fire

`js/fire-wgpu.js` owns gas species, sensible enthalpy, velocities and the
material reservoirs. The gas fields hold fuel, oxygen, inert gas/products,
soot and water vapor. Hot gas rises, pressure redirects it around fuel,
and vorticity confinement preserves rolling motion. The grate supplies
primary air, side ports admit secondary air above the pile, and the roof
opening vents the chamber. Bellows increase inlet velocities.

Each 60 Hz step performs velocity advection, buoyancy, an approximate pressure
projection with 20 warm-started Jacobi iterations, eight conservative transport
substeps, matched gas/solid surface exchanges, and finite-rate reactions.
Reaction expansion and a bounded density-relaxation term request outward flow;
they do not create or delete species. Velocity limits satisfy the transport
CFL bound. Both sides of each face use the same donor flux. Closed faces pass
neither species nor enthalpy.

Cold fuel/oxygen mixtures stay cold. Hot fuel cannot react without oxygen.
The gas reaction consumes both reactants and produces gas and soot with matching
mass. Soot retains chemical energy until it oxidizes. Brightness follows soot
temperature and reaction activity, using an approximate three-wavelength thermal
spectrum, a blue reaction contribution and a small spatial glow. Exposure affects
only rendering. There are no painted flame sources in the GPU path.

Since v28.67, a rear air manifold supplements the grate. This approximates air
entering from the depth direction that a strictly planar stack otherwise seals
off. It exchanges a bounded fraction of local gas with ambient air along two
rear bands and exposed fuel surfaces. The displaced gas vents through the open
front, carrying its mass and enthalpy out of the slice. Damper closure disables
this exchange. It is an explicit open boundary, not an oxygen source in sealed
tests. Bellows increase this supply as well as primary inlet velocity.

Repeated strokes also build pressure after the primary inlet reaches full
speed. A tap adds 0.24 and a full hand compression adds 0.41. Pressure
caps at 1 and decays on the fixed hearth clock with a 1.45 s time constant.
The square of pressure drives the blast, reduced by the draft wheel and ash.
Older saves start with zero pressure. The retired forge stays unchanged.

The blast sends air through the depth of each exposed fuel face at up to
0.85 m/s. The gas and solid passes use the same incoming oxygen when
calculating carbon oxidation. The outgoing stream carries its share of every
gas species and sensible heat out of the slice. A quarter of that heat
reaches the vessel exchange, along with heat swept from hot, burning carbon.
Both transfers still pay the normal capture loss. The CPU model uses the
same pressure curve and accounts for this flow in its gas and skin losses.
Run `node tools/test-bath-tending.cjs` for the 70 L comparison and
`node tools/hearth-materials-gpu-smoke.mjs` for GPU fuel and heat checks.

Finite reaction and soot-oxidation rates allow burning gas to travel farther
from a fuel face. Stronger gas/skin exchange carries heat back to nearby fuel.
Reciprocal radiation view factors are normalized, so adding cold neighbors cannot
multiply a hot lump's effective radiating area. A dense wet bed can still smolder;
fresh volatile flames eventually give way to coke and embers.

## Material and geometry feedback

The very same convex coal polygons used for drawing, picking and rigid-body
contacts become gas obstacles. Surface cells belong to one fuel body, and both
sides of an exchange gather from the same immutable snapshots. The CPU does not
independently spend fuel while the GPU owns the boiler.

A changed obstacle mask conservatively remaps displaced gas to the nearest
remaining fluid cells. Newly uncovered cells start empty and fill through
transport. A CPU breadth-first search builds bounded donor lists; a GPU gather
moves species and enthalpy without floating-point atomics. This also handles
inserting, dragging, shrinking and lifting coal. It is a conservative displacement
approximation, not a resolved moving-wall momentum boundary.

Bodies retain separate volatile, fixed-carbon and moisture reservoirs, surface
and core temperatures, and an ash coating. Heating spends energy on drying and
pyrolysis. Released gas can travel before burning. Carbon oxidation consumes
actual surface oxygen and divides its heat between solid and gas. The core and
skin exchange heat; nearby bodies exchange contact heat and approximate radiation.
Contact conduction uses polygon separation. Radiation uses bounded view factors
and approximate occlusion by intervening fuel.

The physical scale is a 1.04 by 0.8 metre chamber with a 0.04 metre slice depth.
A reference coal body starts with 0.018 kg of combustible material; new lumps
scale by polygon area and squared radius. Existing saved fuel keeps its mass. Temperatures are Kelvin and exchange amounts are kg
and kJ. Gas sensible heat uses a constant effective heat capacity. Water warming
uses 4.18 kJ/(kg K), vapor sensible heat uses 1.8, and evaporation costs
2260 kJ/kg. These are simplified material coefficients and game-time kinetics.
The flint interaction is an explicit finite ignition assist for a pocket of up
to three nearby pieces near the exposed crown. It does not model the energy of
an individual real flint spark. Subsequent spreading uses thermal exchange.

The material catalog in `077-hearth-materials.js` reuses six existing mine
materials. Coal holds a long carbon-rich ember phase. Methane ice releases a
short, strong blue flare; amber produces a quicker golden flame; sulfur supplies
a cooler blue burn. Their volatile fractions, release thresholds, lifetimes,
reference masses, carbon reaction heat and final residue fractions differ in both
solvers. These are game-time material adapters, not laboratory combustion data.
Copper and malachite are explicitly noncombustible additives. They contain no
volatile or carbon reservoir, generate no reaction heat, and retain their physical
hulls. Once heated by a real fire, they tint nearby existing emitted light green
or turquoise. Tinting never introduces fuel, heat or light into a cold cell.
GPU flame color follows actual warm body locations and local emitted radiance;
the CPU fallback applies the same bounded spatial tint to its flame field.

The fuel tray and cursor preview use the same deterministic next-body seed,
radius, polygon and angle as the piece created on click. Previewing costs nothing;
a valid drop spends exactly one ordinary inventory unit after the capacity check.
Only coal is automatically reserved on station sales. Valuable ores stay in cargo
until deliberately dropped, and shiny variants are excluded from boiler stock.
Material identity, remaining reservoirs and stock persist across reloads.
The translucent cursor piece is composited once from a cached complete sprite,
so overlapping facets cannot make parts of the ghost opaque.
Legacy coal, retired forge inventory and the developer-only wood adapter remain
compatible. No new mine ores or timber inventory source are introduced.

Spent fuel becomes pale, irregular mineral grains, with a small ember center
while hot. The residue mass follows the material instead of a universal coal
fraction. Additives remain larger mineral pieces and are never mislabeled ash.
`hearthIgniteAt(kind, x, y, impulse)` only lights the single nearby polygon hit by
a deliberate strike; the pointer passes the exact struck body, so a mineral
contact cannot ignite fuel behind it. It never ignites a starter group.
The earlier `hearthIgnite` helper remains for developer fixtures and legacy APIs.
`bed.thermalKW` exposes captured kJ/s to the bath thermal model, from GPU gas and
solid exchange or from bounded CPU skin/gas energy reservoirs, excluding held
material. CPU reaction energy first enters those reservoirs. The same 0.55/s
gas cooling, 65 percent capture, skin radiation coefficient, rear manifold
ventilation and 0.40 m/s plume exit bound determine capture. Vented energy is
removed before the bath receives heat. The fallback uses a residence-time
approximation instead of the GPU spatial transport; it does not deliver 65
percent of all consumed chemical energy directly to the bath. A conservation
test accounts for generated, stored, captured and vented kJ. A real-device
comparison catches large CPU/GPU differences in an identical coal fixture.

The internal `quench(body, kg)` command adds real water mass once, mixes its
sensible heat with the wet skin, and charges evaporation separately. It is
verified as a coupling interface. Pouring the game's water particles directly
onto fuel is not connected yet. Bath water remains owned by the existing
liquid and bath-service systems.

Heat lost from the gas and exposed fuel to the vessel supplies boiler power,
with a configured 65 percent capture factor. `078-fire-bridge.js` maps 2 kW
of slice transfer to full existing boiler power. The bath's existing normalized
heat/storage and gameplay heating rates remain in service; this is not a
calibrated model of the entire bath's water heat capacity. Held coal contributes
no direct radiation to the boiler. Shrinking fuel changes mass and support.

Contact impulses drive a carbon-dependent failure model. Convex fragments inherit
the current GPU body state in a compute pass, with dry reference mass divided by
area. A stale CPU readback cannot refill them. Sixteen reserved body slots allow
fracture beyond the thirty-two-piece loading limit, with two split generations.
At capacity a weakened piece continues burning until a slot opens. Exhausted
material becomes bounded mineral ash grains; they retain residue mass, cool,
settle and obstruct primary grate air until swept. Granular ash cooling is a
CPU approximation and is not coupled back into the gas enthalpy field.
See [COAL_FURNACE.md](COAL_FURNACE.md) for the failure and ash model.

## Ownership, saves and display

A single asynchronous readback of 4,096 bytes mirrors bodies and reductions.
Only one can be pending. Slot revisions, reset generations and ignition/quench
serials prevent removed bodies or earlier commands from overwriting current
state. Reservoirs, Kelvin temperatures and material identity persist in hearth
save version 4. Older saves migrate from normalized temperatures without adding
fuel. Saves use the latest acknowledged material snapshot. A saved, unacknowledged
manual ignition command is replayed once after restore and cleared only after
the GPU acknowledges it; saving immediately after a spark cannot lose ignition.
Transient chamber gas
vents on reload rather than being serialized.

Initialization, shader compilation, bind-group validation and a representative
GPU draw complete behind the loading cover. Timeout and reset generations cancel
late initialization. Device loss retires the fire instance and stops ordinary
play. Blocked physics also prevents unload, visibility and manual save writes,
so a failed boot cannot replace an existing save.

Since v28.127, each GPU startup gate allows sixty seconds after its dependency
settles. The former eight-second fire deadline canceled healthy first-use
GPU startup: the owner's Chrome report showed 13.2 seconds before CPU fallback,
and a separate ordinary browser boot took 19.7 seconds at that gate. Later
visits were much faster. The report now retains per-program compilation times
and lists pending programs while preparing fire. Fire becomes available only
after the representative GPU draw finishes. Cancellation during compilation
exits before binding disposed buffers. This does not eliminate driver
compilation time; it keeps valid GPU initialization from being discarded.

Since v28.66, the fire compilation deadline starts after the bounded water-device
gate settles. Previously the two eight-second timers ran together, so waiting
for water could cancel a healthy fire startup. A failed water device still
selects fallback immediately. The CPU flame field now uses smooth image
interpolation, scoped to the flame draw, instead of enlarging its cells with
nearest-neighbor sampling.

A transparent DOM canvas renders directly from resident GPU fields. It follows
the working firebox in the shared bath view, and hides on pause,
transitions and leaving the room. Display resolution is capped at 1.5 device
pixels per CSS pixel. No GPU canvas is copied through Canvas2D. Fully cold fire
sleeps after a five-second vent period, with no continuing compute submissions.

Since v28.80 the chamber is 896 world pixels wide and 256 high, from y = -46
through the original grate at 210. Display and pointer mapping preserve this
3.5 aspect ratio. The wider footprint is physical space, not stretched coal or
flames. The complete firebox stays interactive below the basin, with compact
controls alongside it or underneath on phones. Short landscape screens place
it beside the basin. There are no bars across its opening. Collision walls,
GPU masks and flame occlusion use the same dimensions.

Since v28.109, the lower slice remains the coordinate reference for saved fuel,
but fire extends across the complete curved chamber, including the upper side
pockets. The gas mask and display clip use the same sampled copper ceiling and
iron bowl as physical fuel. Hot gas meets that ceiling instead of disappearing
at the old horizontal slice boundary. Layout changes update the mask through
the existing conservative remap; they do not stretch or reset the gas domain.
The CPU fallback uses the same expanded bounds and curved display clip.

Saves record their chamber width. Restoring a 416-wide bed moves its coal and
ash right by 240 units once; legacy 320-wide beds move by 288. Relative contacts,
hulls, temperatures and fuel remain intact. Vertical coordinates keep the same
grate, and the retired forge retains its original coordinates.

The normal image reconstructs emitted radiance with positive cubic B-spline
weights, normalized over fluid cells. An emission compute pass evaluates the
thermal spectrum once per solver cell. Averaging gas temperature before this
nonlinear calculation used to erase thin hot flames. A display-only temperature
range stretch of 1.25 lifts dim red emission against the illustrated chamber;
it does not change stored Kelvin temperatures or thermal exchange. These
display samples do not modify simulation mass or heat.
Flame occlusion uses the fuel's actual convex edge planes with a subpixel transition,
instead of magnifying the simulation's square solid mask. A retained 12,288-byte edge
buffer updates with changed geometry. Diagnostic views retain the raw cell mask.
The fire canvas explicitly uses smooth browser scaling.

For inspection, `window.__fire.debug` selects 0 for the normal image, 1 for
heat, 2 for oxygen, 3 for fuel, 4 for velocity and 5 for reaction rate. An active
simulation updates the selection on its next step. `snapshot()` is a diagnostic
full-field readback, never used in the gameplay loop.

## Cost and verification

`BATH_FIRE=1 node tools/bathhouse-workshop-smoke.mjs` checks the full chamber's
GPU mask, exact display clip and canvas alignment at desktop, phone, landscape
and Retina sizes. It verifies visible light and real fuel/gas exchange above
the former cutoff, CPU fallback coverage, the bounded cell budget and live frame
rate, alongside the existing GPU conservation, material and rendering checks.

`node tools/test-fire-startup.cjs` checks slow shared-device startup, twenty-second
compilation, bounded failures, device loss and blocked save writes with a
deterministic clock. `node tools/test-fire-startup-browser.mjs` uses an owned,
visible Chrome for Testing process with ordinary graphics and native callbacks.
It delays one real fire pipeline for thirteen seconds, verifies GPU completion,
restores a saved mine, and checks compilation failure, missing hardware, runtime
loss, save preservation and the explicit CPU diagnostic switch.
`SLOW_FIRE_BOOT=1 QUICK=1 node
tools/fire-simulation-smoke.mjs` also boots the real browser with a delayed water
device and fire warm-up. The CPU browser test checks interpolation in actual
rendered pixels as well as preserving the surrounding canvas settings.

Desktop uses 266 by 144 cells; mobile uses 174 by 94. The complete chamber keeps
approximately the previous cell budget. CPU fallback uses a smoothly sampled
128 by 69 field across the full chamber. There are at most forty-eight
fuel bodies and four 60 Hz steps per game frame. A suspended tab does not catch
up its missed burn time. Buffers, pipelines and bind groups are retained, and
all steps in one game update share one queue submission. The desktop simulation
buffers occupy 5,711,296 bytes, excluding presentation textures and CPU geometry
arrays. The module requests no second GPU device.

On the development Apple M1 Pro, Chrome for Testing with Metal, v28.69 at 1280 by 900 (32 loaded pieces):

| Measurement | Result |
| --- | --- |
| Fire CPU geometry and submission, 120 frames with a burning full bed | 2.07 ms average, 2.20 ms p95 |
| Fire-room update/render plus a GPU queue fence | 10.44 ms average, 14.00 ms p95 |
| Full bath frame CPU time, about 55,000 liquid particles, steam and a guest | 12.69 ms average, 14.30 ms p99 |
| Full bath frame interval | 16.74 ms average, 16.80 ms p99 |

A v28.74 combined-view run with about 51,000 liquid particles, steam, a guest
and a 32-piece fire averaged 11.73 ms CPU time and a 16.67 ms frame interval.
The 99th-percentile interval was 16.80 ms. The same run verified zero water
penetration through the curved liner and aligned fire overlays on phones.

A wide-grate run with about 55,000 liquid particles and 32 fuel pieces averaged
8.45 ms full-frame CPU time and a 16.67 ms frame interval. Fire submissions
averaged 1.72 ms, with 1.90 ms at the 95th percentile. The wider field uses
5.76 MB of buffers. Water penetration through the curved liner remained zero.

The queue-fenced measurement includes browser/driver scheduling and room drawing;
it is not a GPU timestamp. These are local measurements, not guarantees for other
hardware. The production smoke backend in this test is WebGL; liquid and slime
physics and the new fire use WebGPU.

Run `node tools/fire-simulation-smoke.mjs` for actual GPU verification. It owns
its Chrome for Testing process and writes screenshots and `verification.json`
to `/tmp/sluice-fire-qa`. The supporting browser checks verify:

- Cold mixtures, oxygen starvation, reaction mass and CPU-reference reaction energy.
- Every transported species and enthalpy conserved in a sealed box, positivity,
  impermeable walls and reduced divergence after projection.
- Gas mass and enthalpy conserved when inserting, moving and lifting a polygon.
- GPU fracture inheritance, conserved gas/material mass during splitting,
  matched solid/gas mass transfer, one-shot quenching, wet-fuel drying, draft,
  bellows, coal/wood differences, exhausted carbon and residual ash heat.
- Identical fixed steps under different frame batching and no stale readback
  updating removed fuel.
- A lit eight-piece bed produces visible flame above the fuel; 32 bodies reach
  the GPU. The final body slot occludes correctly and thin hot filaments survive
  reconstruction while cold soot remains unlit.
- Neighbor ignition through heat exchange, exact material save round trips,
  mobile layout and real touch ignition, sleep/wake and CPU fallback.
- Full-game water/steam/guest operation and clean browser/shader execution.
- GPU pixel checks for opaque polygon interiors, continuous diagonal boundaries
  and subpixel coverage, plus 1920px Retina and short landscape layout checks.

`node tools/test-hearth-physics.cjs` covers the rigid bodies and fallback material
model. `node tools/test-bathhouse.cjs` covers service, resource conservation,
legacy saves and the retired forge. `node tools/coal-furnace-smoke.mjs` explicitly
selects `?cpufire=1` to retain browser coverage of fallback coal tending.

This is a two-dimensional game simulation, not validated engineering CFD.
Pressure is approximate; there is no multigrid solver, compressible shock model,
3D turbulence or spectral radiation transport. Coal failure uses bounded 2D
polygon splits, not a volumetric material stress solver.
Sub-cell air passages are unresolved. The body core/skin model and gray radiation
are deliberately bounded approximations. Those extensions require separate
quality and frame-cost evidence rather than treating a larger grid as sufficient.

`node tools/test-hearth-materials.cjs` verifies preview realization, atomic stock
spending, shiny-item protection, targeted ignition, noncombustible additives,
different fuel speeds and heat, residue mass, and material save migration.
`node tools/hearth-materials-gpu-smoke.mjs` runs the existing conservation kernels
and material suite plus all six catalog adapters on an actual WebGPU device in
an owned Chrome for Testing process. It requires hotter and cooler fuels to
produce measurably different captured energy, with finite fields and no shader
errors. The test also verifies additives cannot create combustible reservoirs.
